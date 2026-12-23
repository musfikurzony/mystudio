// Export: MP4 video (WebCodecs + mp4-muxer), MP3/WAV audio, PNG still.
import { st, projectDuration } from './state.js';
import { drawFrame, activeAt } from './render.js';
import { clipWindow, srcTime } from './trans.js';
import { mixOffline, toWav, toMp3 } from './audio.js';
import { toFlac } from './dsp.js';
import { CodecSource, SeekSource } from './framesrc.js';


async function pickVideo(w, h, fps, bitrate) {
  const E = window.VideoEncoder; if (!E) return null;
  const tries = [['avc1.640033', 'avc'], ['avc1.4d0033', 'avc'], ['avc1.42003e', 'avc'], ['avc1.42001f', 'avc'], ['vp09.00.40.08', 'vp9'], ['vp09.00.10.08', 'vp9'], ['av01.0.08M.08', 'av1']];
  for (const [codec, m] of tries) {
    for (const hw of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: w, height: h, bitrate, framerate: fps, hardwareAcceleration: hw, latencyMode: 'quality' };
      if (m === 'avc') cfg.avc = { format: 'avc' };
      try { const r = await E.isConfigSupported(cfg); if (r && r.supported) return { cfg, m }; } catch (e) { }
    }
  }
  return null;
}
async function pickAudio() {
  const E = window.AudioEncoder; if (!E) return null;
  for (const [codec, m, sr] of [['mp4a.40.2', 'aac', 48000], ['mp4a.40.2', 'aac', 44100], ['opus', 'opus', 48000]]) {
    const cfg = { codec, sampleRate: sr, numberOfChannels: 2, bitrate: m === 'aac' ? 256000 : 192000 };
    try { const r = await E.isConfigSupported(cfg); if (r && r.supported) return { cfg, m }; } catch (e) { }
  }
  return null;
}
export async function capabilities() {
  const v = await pickVideo(1280, 720, 30, 5e6), a = await pickAudio();
  return { video: !!v, audio: !!a, vcodec: v && v.m, acodec: a && a.m };
}

function check(signal) { if (signal && signal.aborted) throw new Error('cancel'); }

// which compressed audio formats this browser can write
export async function audioFormats() {
  const E = window.AudioEncoder, ok = async cfg => { try { return !!(E && (await E.isConfigSupported(cfg)).supported); } catch (e) { return false; } };
  return { webm: !!window.WebMMuxer && await ok({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 }), m4a: !!window.Mp4Muxer && await ok({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }) };
}
async function encodeCompressed(buf, fmt, kbps, onp, signal) {
  const sr = 48000, isWebm = fmt === 'webm', cfg = { codec: isWebm ? 'opus' : 'mp4a.40.2', sampleRate: sr, numberOfChannels: 2, bitrate: kbps * 1000 };
  let mux, tgt;
  if (isWebm) { const W = window.WebMMuxer; tgt = new W.ArrayBufferTarget(); mux = new W.Muxer({ target: tgt, audio: { codec: 'A_OPUS', sampleRate: sr, numberOfChannels: 2 }, firstTimestampBehavior: 'offset' }); }
  else { const M = window.Mp4Muxer; tgt = new M.ArrayBufferTarget(); mux = new M.Muxer({ target: tgt, fastStart: 'in-memory', firstTimestampBehavior: 'offset', audio: { codec: 'aac', sampleRate: sr, numberOfChannels: 2 } }); }
  let err = null; const enc = new AudioEncoder({ output: (ch, meta) => mux.addAudioChunk(ch, meta), error: e => err = e }); enc.configure(cfg);
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L, N = buf.length, F = 4800;
  for (let i = 0; i < N; i += F) {
    check(signal); if (err) throw err;
    const k = Math.min(F, N - i), d = new Float32Array(k * 2); d.set(L.subarray(i, i + k), 0); d.set(R.subarray(i, i + k), k);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / sr * 1e6), data: d });
    enc.encode(ad); ad.close();
    if (enc.encodeQueueSize > 40) await new Promise(r => setTimeout(r, 5));
    if ((i / F) % 50 === 0) onp && onp(i / N);
  }
  await enc.flush(); enc.close(); if (err) throw err; mux.finalize();
  return new Blob([tgt.buffer], { type: isWebm ? 'audio/webm' : 'audio/mp4' });
}
// fmt: wav | mp3 | flac | webm | m4a. from/to: part of the timeline. solo: one track id. bits: 16/24. kbps: lossy bitrate
export async function exportAudio(fmt, { target, onProgress = () => { }, signal, from = 0, to = null, solo = null, bits = 24, kbps = 256 } = {}) {
  const end = to ?? projectDuration();
  const buf = await mixOffline(from, end, { target, solo, onProgress: p => onProgress(p * .6) });
  check(signal);
  const rest = p => onProgress(.6 + p * .4);
  if (fmt === 'wav') return { blob: toWav(buf, bits === 16 ? 16 : 24), ext: 'wav' };
  if (fmt === 'flac') return { blob: await toFlac(buf, bits === 16 ? 16 : 24, rest), ext: 'flac' };
  if (fmt === 'webm' || fmt === 'm4a') return { blob: await encodeCompressed(buf, fmt, kbps, rest, signal), ext: fmt };
  const blob = await toMp3(buf, kbps, rest, signal);
  return { blob, ext: 'mp3' };
}

export async function exportStill(t) {
  const c = document.createElement('canvas'); c.width = st.p.w; c.height = st.p.h;
  const srcs = new Map();
  try {
    await prepareSources(srcs);
    const vis = await gather(srcs, t);
    drawFrame(c.getContext('2d'), t, cl => vis.get(cl.id) || null);
  } finally { for (const s of srcs.values()) s.close && s.close(); }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return { blob, ext: 'png' };
}

// one source per video clip (clips may share media at different times). Sources are opened when a
// clip first needs a frame and closed once it is over, so only a few decoders run at a time.
async function prepareSources(srcs) { srcs.clear(); }
async function openSource(c) {
  const m = st.media[c.media];
  if (m.isMp4 && window.VideoDecoder) { try { return await CodecSource.create(m.file); } catch (e) { } }
  return SeekSource.create(m.url);
}
async function gather(srcs, t) {
  const vis = new Map();
  for (const tr of st.p.tracks) {
    if (tr.kind !== 'video' || tr.hidden) continue;
    for (const c of tr.clips) {
      const m = st.media[c.media]; if (!m) continue;
      const [ws, we] = clipWindow(tr, c);
      if (t >= we) { const s = srcs.get(c.id); if (s && s !== 'done') { try { s.close(); } catch (e) { } srcs.set(c.id, 'done'); } continue; }
      if (t < ws) continue;
      if (m.kind === 'image') { vis.set(c.id, m.img); continue; }
      if (m.kind !== 'video') continue;
      let s = srcs.get(c.id); if (s === 'done') continue;
      if (!s) { s = await openSource(c); srcs.set(c.id, s); }
      let f = null;
      try { f = await s.frameAt(srcTime(c, t)); }
      catch (e) { // a hardware/software decoder gave up: carry on with the slower seeking source
        console.warn('decoder failed, falling back', e); try { s.close(); } catch (x) { }
        s = await SeekSource.create(m.url); srcs.set(c.id, s); f = await s.frameAt(srcTime(c, t));
      }
      if (f) vis.set(c.id, f);
    }
  }
  return vis;
}

export async function exportVideo({ quality = 'high', target, onProgress, signal }) {
  const M = window.Mp4Muxer; if (!M) throw new Error('lib');
  const W = st.p.w, H = st.p.h, fps = st.p.fps || 30, end = projectDuration();
  if (end <= 0) throw new Error('empty');
  const px = W * H, bitrate = Math.round((quality === 'high' ? 6 : 3.5) * 1e6 * Math.max(.6, px / (1920 * 1080)) * (fps > 40 ? 1.5 : 1));
  const vp = await pickVideo(W, H, fps, bitrate); if (!vp) throw new Error('venc');
  const ap = await pickAudio();
  onProgress(.01, 'অডিও মিক্স হচ্ছে…');
  const audio = ap ? await mixOffline(0, end, { sr: ap.cfg.sampleRate, target }) : null;
  check(signal);
  const target_ = new M.ArrayBufferTarget();
  const mux = new M.Muxer({
    target: target_, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: vp.m, width: W, height: H, frameRate: fps },
    ...(ap ? { audio: { codec: ap.m, sampleRate: ap.cfg.sampleRate, numberOfChannels: 2 } } : {})
  });
  let err = null;
  const venc = new VideoEncoder({ output: (ch, meta) => mux.addVideoChunk(ch, meta), error: e => err = e });
  venc.configure(vp.cfg);
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { willReadFrequently: false });
  const srcs = new Map();
  try {
    await prepareSources(srcs);
    const n = Math.max(1, Math.round(end * fps)), dur = 1e6 / fps;
    for (let i = 0; i < n; i++) {
      check(signal); if (err) throw err;
      const t = i / fps;
      const vis = await gather(srcs, t);
      drawFrame(ctx, t, c => vis.get(c.id) || null);
      const vf = new VideoFrame(canvas, { timestamp: Math.round(i * dur), duration: Math.round(dur) });
      venc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close();
      while (venc.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 2));
      if (i % 5 === 0) { onProgress(.05 + .85 * i / n, `ভিডিও তৈরি হচ্ছে… ${Math.round(100 * i / n)}%`); await new Promise(r => setTimeout(r, 0)); }
    }
    await venc.flush(); venc.close();
    if (err) throw err;
    if (audio) {
      onProgress(.92, 'অডিও যোগ হচ্ছে…');
      const aenc = new AudioEncoder({ output: (ch, meta) => mux.addAudioChunk(ch, meta), error: e => err = e });
      aenc.configure(ap.cfg);
      const sr = audio.sampleRate, L = audio.getChannelData(0), R = audio.getChannelData(1), N = Math.min(audio.length, Math.round(end * sr)), F = 4096;
      for (let i = 0; i < N; i += F) {
        const k = Math.min(F, N - i), d = new Float32Array(k * 2); d.set(L.subarray(i, i + k), 0); d.set(R.subarray(i, i + k), k);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / sr * 1e6), data: d });
        aenc.encode(ad); ad.close();
        if (aenc.encodeQueueSize > 40) await new Promise(r => setTimeout(r, 5));
      }
      await aenc.flush(); aenc.close(); if (err) throw err;
    }
    mux.finalize();
  } finally { for (const s of srcs.values()) s.close && s.close(); }
  onProgress(1, 'সম্পন্ন');
  return { blob: new Blob([target_.buffer], { type: 'video/mp4' }), ext: 'mp4', info: { vcodec: vp.m, acodec: ap && ap.m } };
}

// ---------- saving ----------
let dl = null; const dlReady = (async () => { try { dl = await window.claude?.use?.('downloads'); } catch (e) { dl = null; } })();
const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
export async function saveBlob(blob, name) {
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
    const FS = cap.Plugins.Filesystem, SH = cap.Plugins.Share, data = await blobToB64(blob);
    let r, where;
    try { r = await FS.writeFile({ path: 'TilawatStudio/' + name, data, directory: 'DOCUMENTS', recursive: true }); where = 'Documents/TilawatStudio/' + name; }
    catch (e) { r = await FS.writeFile({ path: name, data, directory: 'CACHE' }); where = name; }
    // open the share sheet so the file can go straight to YouTube, Drive, WhatsApp or Files
    try { await SH.share({ title: name, url: r.uri, dialogTitle: 'ফাইলটি কোথায় পাঠাবেন?' }); } catch (e) { }
    return where;
  }
  await Promise.race([dlReady, new Promise(r => setTimeout(r, 300))]);
  if (dl) { await dl.save({ filename: name, data: blob }); return name; }
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
  return name;
}

// Frames for the thumbnail maker: a canvas per time, at most maxW wide. With videoOnly, text,
// stickers and effects are left out so the thumbnail starts from a clean picture.
export async function grabFrames(times, { maxW = 1920, videoOnly = true } = {}) {
  const hide = videoOnly ? st.p.tracks.filter(tr => (tr.kind === 'text' || tr.kind === 'gfx') && !tr.hidden) : []; // keep watermark/blur effects
  for (const tr of hide) tr.hidden = true;
  const out = [];
  try {
    for (const t of times) {
      const srcs = new Map();
      try {
        const k = Math.min(1, maxW / st.p.w), c = document.createElement('canvas');
        c.width = Math.round(st.p.w * k); c.height = Math.round(st.p.h * k);
        const full = document.createElement('canvas'); full.width = st.p.w; full.height = st.p.h;
        const vis = await gather(srcs, t);
        drawFrame(full.getContext('2d'), t, cl => vis.get(cl.id) || null);
        c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
        out.push(c);
      } finally { for (const s of srcs.values()) s && s.close && s.close(); }
    }
  } finally { for (const tr of hide) tr.hidden = false; }
  return out;
}
