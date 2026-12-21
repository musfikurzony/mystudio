// Importing media files: metadata, thumbnails, decoded audio and waveform peaks.
import { st, uid, saveMediaBlob, loadMediaBlob } from './state.js';
import { analyse, computePeaks } from './audio.js';

let actx = null;
export const audioCtx = () => actx || (actx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));

const EXT_V = /\.(mp4|m4v|mov|webm|mkv|ogv|3gp|avi)$/i, EXT_A = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/i, EXT_I = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
export function kindOf(f) {
  const t = f.type || '';
  if (t.startsWith('video/') || EXT_V.test(f.name)) return 'video';
  if (t.startsWith('audio/') || EXT_A.test(f.name)) return 'audio';
  if (t.startsWith('image/') || EXT_I.test(f.name)) return 'image';
  return null;
}

function once(el, ev, errEv = 'error', ms = 15000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { cleanup(); rej(new Error('timeout')); }, ms);
    const ok = () => { cleanup(); res(); }, bad = () => { cleanup(); rej(new Error(errEv)); };
    const cleanup = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener(errEv, bad); };
    el.addEventListener(ev, ok); el.addEventListener(errEv, bad);
  });
}

async function videoInfo(url) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  await once(v, 'loadeddata');
  const info = { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
  try { v.currentTime = Math.min(1, v.duration / 3); await once(v, 'seeked', 'error', 5000); } catch (e) { }
  const c = document.createElement('canvas'), H = 72, W = Math.max(1, Math.round(H * info.w / Math.max(1, info.h)));
  c.width = W; c.height = H; try { c.getContext('2d').drawImage(v, 0, 0, W, H); info.thumb = c.toDataURL('image/jpeg', .7); } catch (e) { }
  v.removeAttribute('src'); v.load();
  return info;
}
async function imageInfo(url) {
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'), H = 72, W = Math.max(1, Math.round(H * img.naturalWidth / Math.max(1, img.naturalHeight)));
  c.width = W; c.height = H; c.getContext('2d').drawImage(img, 0, 0, W, H);
  return { img, w: img.naturalWidth, h: img.naturalHeight, duration: Infinity, thumb: c.toDataURL('image/jpeg', .7) };
}
async function decodeAudio(file) {
  try { const ab = await file.arrayBuffer(); return await audioCtx().decodeAudioData(ab); } catch (e) { return null; }
}

// Prepare runtime data for one media item; meta is the saved description.
async function prepare(id, file, meta) {
  const url = URL.createObjectURL(file);
  const rt = { id, file, url, kind: meta.kind, buffer: null, peaks: null, thumb: null, img: null, isMp4: /\.(mp4|m4v|mov)$/i.test(meta.name) || /mp4|quicktime/.test(file.type || '') };
  st.media[id] = rt;
  if (meta.kind === 'video') {
    const vi = await videoInfo(url); Object.assign(meta, { duration: vi.duration, w: vi.w, h: vi.h }); rt.thumb = vi.thumb;
    rt.buffer = await decodeAudio(file);
  } else if (meta.kind === 'audio') {
    rt.buffer = await decodeAudio(file); if (!rt.buffer) throw new Error('decode');
    meta.duration = rt.buffer.duration;
  } else {
    const ii = await imageInfo(url); rt.img = ii.img; rt.thumb = ii.thumb; Object.assign(meta, { w: ii.w, h: ii.h, duration: null });
  }
  if (rt.buffer) {
    rt.peaks = computePeaks(rt.buffer);
    if (meta.lufs === undefined) Object.assign(meta, analyse(rt.buffer));
  }
  return rt;
}

export async function importFile(file) {
  const kind = kindOf(file); if (!kind) throw new Error('type');
  const id = uid(), meta = { id, name: file.name || 'file', kind, mime: file.type || '' };
  await prepare(id, file, meta);
  st.p.media[id] = meta;
  saveMediaBlob(id, file);
  return meta;
}

export async function restoreMedia() {
  const missing = [];
  for (const [id, meta] of Object.entries(st.p.media)) {
    const blob = await loadMediaBlob(id);
    if (!blob) { missing.push(meta.name); continue; }
    try { await prepare(id, blob, meta); } catch (e) { missing.push(meta.name); }
  }
  return missing;
}

export function mediaDur(meta) { return meta.kind === 'image' ? 5 : meta.duration; }
