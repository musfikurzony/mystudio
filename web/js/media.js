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

// Look at the first bytes: phones often save recordings without an extension or with a
// generic type. Returns { kind: 'audio'|'video'|'image'|'probe', fmt }.
export async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 64).arrayBuffer()), s = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
  if (s(0, 5) === '#!AMR') return { kind: 'audio', fmt: 'amr' };
  if (s(4, 4) === 'ftyp') {
    const br = s(8, 4);
    if (/^M4[ABP] /.test(br) || br === 'F4A ') return { kind: 'audio', fmt: 'mp4' };
    if (/^3g/.test(br)) return { kind: 'probe', fmt: '3gp' };
    return { kind: 'probe', fmt: 'mp4' };
  }
  if (s(0, 4) === 'RIFF') return s(8, 4) === 'WAVE' ? { kind: 'audio', fmt: 'wav' } : s(8, 4) === 'WEBP' ? { kind: 'image', fmt: 'webp' } : s(8, 4) === 'AVI ' ? { kind: 'video', fmt: 'avi' } : { kind: null };
  if (s(0, 4) === 'FORM' && /^AIF[FC]/.test(s(8, 4))) return { kind: 'audio', fmt: 'aiff' };
  if (s(0, 4) === 'caff') return { kind: 'audio', fmt: 'caf' };
  if (s(0, 4) === 'fLaC') return { kind: 'audio', fmt: 'flac' };
  if (s(0, 3) === 'ID3' || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0)) return { kind: 'audio', fmt: (b[1] & 0x06) === 0 ? 'aac' : 'mp3' };
  if (s(0, 4) === 'OggS') return { kind: 'probe', fmt: 'ogg' };
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return { kind: 'probe', fmt: 'webm' };
  if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xB2 && b[3] === 0x75) return { kind: 'probe', fmt: 'asf' };
  if (b[0] === 0x89 && s(1, 3) === 'PNG' || (b[0] === 0xFF && b[1] === 0xD8) || s(0, 4) === 'GIF8' || s(0, 2) === 'BM') return { kind: 'image', fmt: 'img' };
  if (s(4, 4) === 'moov' || s(4, 4) === 'mdat' || s(4, 4) === 'wide' || s(4, 4) === 'free') return { kind: 'probe', fmt: 'mov' };
  return { kind: null };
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
// Decode any audio we can: the browser first, then our own decoders for phone formats
// the browser cannot read (AMR voice notes, AMR inside 3GP, AIFF).
export async function decodeAudio(file) {
  const ab = await file.arrayBuffer();
  try { return await audioCtx().decodeAudioData(ab.slice(0)); } catch (e) { }
  const u8 = new Uint8Array(ab), tag = String.fromCharCode(...u8.subarray(0, 12));
  try {
    if (tag.startsWith('#!AMR')) return await amrToBuffer(u8);
    if (tag.startsWith('FORM')) return aiffToBuffer(u8);
    if (tag.slice(4, 8) === 'ftyp') { const amr = await amrFromMp4(ab); if (amr) return await amrToBuffer(amr); }
  } catch (e) { console.warn(e); }
  return null;
}
async function amrToBuffer(u8) {
  const { default: decode } = await import('../vendor/amr/decode-amr.js');
  const r = await decode(u8); if (!r.channelData.length || !r.channelData[0].length) return null;
  const b = audioCtx().createBuffer(1, r.channelData[0].length, r.sampleRate); b.copyToChannel(r.channelData[0], 0); return b;
}
// AMR track inside an MP4/3GP container -> plain .amr bytes
function amrFromMp4(ab) {
  return new Promise(res => {
    if (!window.MP4Box) return res(null);
    const f = window.MP4Box.createFile(); let tk = null, out = [], wb = false;
    f.onReady = info => {
      tk = info.tracks.find(t => /^(samr|sawb)/.test(t.codec)); if (!tk) return res(null);
      wb = tk.codec.startsWith('sawb'); f.setExtractionOptions(tk.id, null, { nbSamples: 1e9 }); f.start();
    };
    f.onSamples = (id, u, samples) => { for (const s of samples) out.push(s.data); };
    f.onError = () => res(null);
    const b = ab.slice(0); b.fileStart = 0; f.appendBuffer(b); f.flush();
    if (!tk) return res(null);
    const head = new TextEncoder().encode(wb ? '#!AMR-WB\n' : '#!AMR\n'), n = out.reduce((a, d) => a + d.length, head.length), r = new Uint8Array(n);
    r.set(head); let o = head.length; for (const d of out) { r.set(d, o); o += d.length; } res(r);
  });
}
// uncompressed AIFF (iPhone / Mac recorders)
function aiffToBuffer(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset), id = o => String.fromCharCode(...u8.subarray(o, o + 4));
  let o = 12, ch = 0, frames = 0, bits = 0, sr = 0, data = -1, le = id(8) === 'AIFC' ? false : false;
  while (o + 8 <= u8.length) {
    const ck = id(o), sz = dv.getUint32(o + 4);
    if (ck === 'COMM') {
      ch = dv.getUint16(o + 8); frames = dv.getUint32(o + 10); bits = dv.getUint16(o + 14);
      const e = dv.getUint16(o + 16) & 0x7fff, m = dv.getUint32(o + 18); sr = Math.round(m * Math.pow(2, e - 16383 - 31));
      if (id(8) === 'AIFC' && sz >= 22) { const c = id(o + 26); if (c === 'sowt') le = true; else if (c !== 'NONE' && c !== 'twos') return null; }
    } else if (ck === 'SSND') data = o + 16 + dv.getUint32(o + 8);
    o += 8 + sz + (sz & 1);
  }
  if (!ch || !sr || data < 0 || ![8, 16, 24, 32].includes(bits)) return null;
  const bps = bits / 8, n = Math.min(frames, Math.floor((u8.length - data) / (bps * ch))), b = audioCtx().createBuffer(ch, n, sr);
  for (let c = 0; c < ch; c++) {
    const a = b.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const p = data + (i * ch + c) * bps; let v;
      if (bits === 8) v = dv.getInt8(p) / 128; else if (bits === 16) v = dv.getInt16(p, le) / 32768;
      else if (bits === 24) { const x = le ? (u8[p] | u8[p + 1] << 8 | u8[p + 2] << 16) : (u8[p] << 16 | u8[p + 1] << 8 | u8[p + 2]); v = (x << 8 >> 8) / 8388608; }
      else v = dv.getInt32(p, le) / 2147483648;
      a[i] = v;
    }
  }
  return b;
}

// Prepare runtime data for one media item; meta is the saved description.
async function prepare(id, file, meta) {
  const url = URL.createObjectURL(file);
  const rt = { id, file, url, kind: meta.kind, buffer: null, peaks: null, thumb: null, img: null, isMp4: /\.(mp4|m4v|mov|3gp)$/i.test(meta.name) || /mp4|quicktime|3gpp/.test(file.type || '') || /^(mp4|mov|3gp)$/.test(meta.fmt || '') };
  st.media[id] = rt;
  if (meta.kind === 'probe') { // container that may hold video or only sound
    let vi = null; try { vi = await videoInfo(url); } catch (e) { }
    if (vi && vi.w > 0) { meta.kind = rt.kind = 'video'; rt.isMp4 = rt.isMp4 || /mp4|mov|3gp/.test(meta.fmt || ''); }
    else meta.kind = rt.kind = 'audio';
  }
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
  const sn = await sniff(file).catch(() => ({ kind: null }));
  // unknown bytes: images by name, everything else is tried as video, then as sound
  let kind = sn.kind || (kindOf(file) === 'image' ? 'image' : 'probe');
  const id = uid(), meta = { id, name: file.name || 'recording', kind, mime: file.type || '', fmt: sn.fmt || '' };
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
