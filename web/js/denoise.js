// AI noise removal with RNNoise (a small recurrent neural network trained on speech + noise).
// Runs offline once per media file, at 48 kHz, 480-sample frames; the result is cached on the
// media runtime as aiBuf and mixed with the original by each clip's "ai" amount (0..100).
import { st } from './state.js';
const FS = 480, DELAY = 480; // RNNoise output lags its input by one frame
let modP = null;
const loadMod = () => modP || (modP = import('../vendor/rnnoise/rnnoise.js').then(m => m.default({ locateFile: f => new URL('../vendor/rnnoise/' + f, import.meta.url).href })));

async function to48k(buf) {
  if (buf.sampleRate === 48000) return buf;
  const oc = new OfflineAudioContext(buf.numberOfChannels, Math.ceil(buf.duration * 48000), 48000);
  const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(); return oc.startRendering();
}
async function from48k(buf, sr) {
  if (sr === 48000) return buf;
  const oc = new OfflineAudioContext(buf.numberOfChannels, Math.ceil(buf.duration * sr), sr);
  const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(); return oc.startRendering();
}

export async function denoiseBuffer(buf, onProgress = () => {}) {
  const M = await loadMod(), b48 = await to48k(buf), n = b48.length, chs = Math.min(2, b48.numberOfChannels);
  const out = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: n, sampleRate: 48000 });
  const ptr = M._malloc(FS * 4), heap = () => M.HEAPF32.subarray(ptr >> 2, (ptr >> 2) + FS);
  for (let ch = 0; ch < chs; ch++) {
    const st_ = M._rnnoise_create(0), x = b48.getChannelData(ch), y = new Float32Array(n);
    const frames = Math.ceil((n + DELAY) / FS), tmp = new Float32Array(FS);
    for (let f = 0; f < frames; f++) {
      const o = f * FS; tmp.fill(0);
      for (let i = 0; i < FS && o + i < n; i++) tmp[i] = x[o + i] * 32768;
      heap().set(tmp); M._rnnoise_process_frame(st_, ptr, ptr);
      const r = heap();
      for (let i = 0; i < FS; i++) { const j = o + i - DELAY; if (j >= 0 && j < n) y[j] = r[i] / 32768; }
      if ((f & 511) === 0) { onProgress((ch + f / frames) / chs); await new Promise(r => setTimeout(r, 0)); }
    }
    M._rnnoise_destroy(st_); out.copyToChannel(y, ch);
  }
  if (buf.numberOfChannels > chs) for (let ch = chs; ch < buf.numberOfChannels; ch++) out.copyToChannel(out.getChannelData(0), ch);
  M._free(ptr); onProgress(1);
  return from48k(out, buf.sampleRate);
}

const jobs = {};
// Make sure the cleaned copy of a media file exists (computed once per session).
export function ensureAi(id, onProgress) {
  const m = st.media[id]; if (!m || !m.buffer) return Promise.resolve(null);
  if (m.aiBuf) return Promise.resolve(m.aiBuf);
  return jobs[id] || (jobs[id] = denoiseBuffer(m.buffer, onProgress).then(b => (m.aiBuf = b), e => { delete jobs[id]; throw e; }));
}
