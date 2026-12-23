// Sample-level audio tools: reverse, time stretch (WSOLA), pitch shift, analysis, FLAC and ZIP writers.
import { fft } from './refmatch.js';
import { loudness } from './audio.js';

const chans = b => [...Array(b.numberOfChannels)].map((_, i) => b.getChannelData(i));
function mk(nCh, len, sr) { return new AudioBuffer({ numberOfChannels: nCh, length: Math.max(1, len), sampleRate: sr }); }
export function slice(b, t0, t1) {
  const sr = b.sampleRate, s = Math.max(0, Math.floor(t0 * sr)), e = Math.min(b.length, Math.ceil(t1 * sr)), o = mk(b.numberOfChannels, e - s, sr);
  chans(b).forEach((d, i) => o.getChannelData(i).set(d.subarray(s, e))); return o;
}
export function reverse(b) { const o = mk(b.numberOfChannels, b.length, b.sampleRate); chans(b).forEach((d, i) => { const x = o.getChannelData(i); for (let k = 0, n = d.length; k < n; k++) x[k] = d[n - 1 - k]; }); return o; }

// WSOLA time stretch: factor > 1 makes it longer (slower), pitch unchanged.
export async function stretch(b, factor, onp) {
  const sr = b.sampleRate, N = Math.round(sr * .04) & ~1, H = N / 2, tol = Math.round(sr * .012), inLen = b.length;
  const outLen = Math.round(inLen * factor), src = chans(b), out = mk(b.numberOfChannels, outLen, sr), dst = chans(out);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const norm = new Float32Array(outLen + N), mono = new Float32Array(inLen);
  for (const d of src) for (let i = 0; i < inLen; i++) mono[i] += d[i] / src.length;
  let prev = 0; // where the previous frame was taken from
  for (let k = 0, op = 0; op < outLen; k++, op += H) {
    const ideal = Math.round(op / factor); let best = Math.max(0, Math.min(inLen - N, ideal));
    if (k > 0) { // choose the input position whose start best continues the previous frame's natural next part
      const nat = prev + H; let bc = -Infinity;
      const lo = Math.max(0, ideal - tol), hi = Math.min(inLen - N, ideal + tol);
      for (let p = lo; p <= hi; p += 2) { let s = 0; for (let j = 0; j < H; j += 4) s += mono[nat + j] * mono[p + j] || 0; if (s > bc) { bc = s; best = p; } }
    }
    for (let c = 0; c < src.length; c++) { const s = src[c], d = dst[c]; for (let j = 0; j < N && op + j < outLen; j++) d[op + j] += (s[best + j] || 0) * win[j]; }
    for (let j = 0; j < N && op + j < outLen; j++) norm[op + j] += win[j];
    prev = best;
    if (k % 400 === 0) { onp && onp(op / outLen); await new Promise(r => setTimeout(r)); }
  }
  for (const d of dst) for (let i = 0; i < outLen; i++) if (norm[i] > 1e-3) d[i] /= norm[i];
  return out;
}
function resample(b, ratio) { // play `ratio` times faster (cubic interpolation)
  const n = Math.floor(b.length / ratio), o = mk(b.numberOfChannels, n, b.sampleRate);
  chans(b).forEach((d, ch) => { const x = o.getChannelData(ch), L = d.length;
    for (let i = 0; i < n; i++) { const p = i * ratio, k = Math.floor(p), t = p - k, y0 = d[Math.max(0, k - 1)], y1 = d[k] || 0, y2 = d[Math.min(L - 1, k + 1)] || 0, y3 = d[Math.min(L - 1, k + 2)] || 0;
      x[i] = y1 + .5 * t * (y2 - y0 + t * (2 * y0 - 5 * y1 + 4 * y2 - y3 + t * (3 * (y1 - y2) + y3 - y0))); } });
  return o;
}
// shift pitch by semitones, keep the length
export async function pitchShift(b, semis, onp) { const r = Math.pow(2, semis / 12); const s = await stretch(b, r, onp); return resample(s, r); }

// ---------- analysis ----------
export function stats(b) {
  const ch = chans(b), n = b.length; let pk = 0, sum = 0, clip = 0; const clipAt = [];
  for (const d of ch) for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; sum += d[i] * d[i]; if (v >= .999) { clip++; if (clipAt.length < 50 && (!clipAt.length || i / b.sampleRate - clipAt[clipAt.length - 1] > .5)) clipAt.push(i / b.sampleRate); } }
  const rms = Math.sqrt(sum / (n * ch.length));
  return { dur: b.duration, peak: 20 * Math.log10(pk + 1e-12), rms: 20 * Math.log10(rms + 1e-12), lufs: loudness(b), clip, clipAt, sr: b.sampleRate, ch: ch.length };
}
// short-time loudness every 20 ms, silences longer than minDur below (noise floor + 6 dB)
export function silences(b, minDur = .5) {
  const sr = b.sampleRate, hop = Math.round(sr * .02), ch = chans(b), db = [];
  for (let i = 0; i + hop <= b.length; i += hop) { let s = 0; for (const d of ch) for (let j = i; j < i + hop; j++) s += d[j] * d[j]; db.push(10 * Math.log10(s / (hop * ch.length) + 1e-12)); }
  const so = [...db].sort((a, c) => a - c), floor = so[Math.floor(so.length * .1)] ?? -90, hi = so[Math.floor(so.length * .95)] ?? -20, thr = Math.max(floor + 6, floor + (hi - floor) * .2);
  const out = []; let s0 = -1;
  for (let k = 0; k <= db.length; k++) { const q = k < db.length && db[k] < thr; if (q && s0 < 0) s0 = k; if (!q && s0 >= 0) { if ((k - s0) * .02 >= minDur) out.push([s0 * .02, k * .02]); s0 = -1; } }
  return { list: out, thr };
}
// tempo estimate from the onset envelope (autocorrelation between 60 and 180 BPM)
export function bpm(b) {
  const sr = b.sampleRate, hop = Math.round(sr * .01), ch = chans(b), e = [];
  for (let i = 0; i + hop <= b.length; i += hop) { let s = 0; for (const d of ch) for (let j = i; j < i + hop; j++) s += d[j] * d[j]; e.push(Math.log10(s + 1e-9)); }
  const on = e.map((v, i) => Math.max(0, v - (e[i - 1] ?? v))); const m = on.reduce((a, c) => a + c, 0) / (on.length || 1);
  for (let i = 0; i < on.length; i++) on[i] -= m;
  let best = 0, bl = 0, total = 0; const scores = [];
  for (let lag = Math.round(6000 / 180); lag <= Math.round(6000 / 60); lag++) { let s = 0; for (let i = lag; i < on.length; i++) s += on[i] * on[i - lag]; scores.push(s); total += Math.max(0, s); if (s > best) { best = s; bl = lag; } }
  const conf = total > 0 ? best / (total / scores.length) : 0;
  return { bpm: bl ? 6000 / bl : 0, confidence: conf };
}
const N_FFT = 2048;
export function spectrum(b) {
  const ch = chans(b), N = N_FFT, w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const pow = new Float64Array(N / 2); let used = 0; const hop = Math.max(N, Math.floor(b.length / 400));
  for (let s = 0; s + N <= b.length; s += hop) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) { let v = 0; for (const d of ch) v += d[s + i]; re[i] = v / ch.length * w[i]; } fft(re, im); for (let i = 0; i < N / 2; i++) pow[i] += re[i] * re[i] + im[i] * im[i]; used++; }
  return { sr: b.sampleRate, N, db: Array.from(pow, p => 10 * Math.log10(p / Math.max(1, used) / (N * N / 4) + 1e-14)) };
}
// spectrogram image: columns over time, log-frequency rows, dB colour
export function drawSpectrogram(cv, b) {
  const W = cv.width, H = cv.height, g = cv.getContext('2d'), img = g.createImageData(W, H), N = 1024, ch = chans(b), sr = b.sampleRate;
  const w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const fmin = 40, fmax = Math.min(16000, sr / 2), rowBin = []; for (let y = 0; y < H; y++) { const f = fmin * Math.pow(fmax / fmin, 1 - y / (H - 1)); rowBin.push(Math.min(N / 2 - 1, Math.round(f / sr * N))); }
  const col = v => { const t = Math.max(0, Math.min(1, (v + 100) / 80)); return [Math.round(255 * Math.min(1, t * 1.8)), Math.round(255 * Math.max(0, t * 1.6 - .55)), Math.round(255 * Math.max(0, Math.min(1, .55 - Math.abs(t - .3) * 1.4 + Math.max(0, t - .85) * 4)))]; };
  for (let x = 0; x < W; x++) {
    const s = Math.floor(x / W * Math.max(0, b.length - N)), re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) { let v = 0; for (const d of ch) v += d[s + i] || 0; re[i] = v / ch.length * w[i]; }
    fft(re, im);
    for (let y = 0; y < H; y++) { const k = rowBin[y], p = (re[k] * re[k] + im[k] * im[k]) / (N * N / 4), [r, gg, bb] = col(10 * Math.log10(p + 1e-14)), o = (y * W + x) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = bb; img.data[o + 3] = 255; }
  }
  g.putImageData(img, 0, 0);
  return { fmin, fmax };
}

// ---------- FLAC encoder (lossless; fixed predictors + Rice coding, 16 or 24 bit) ----------
class BW { constructor() { this.buf = new Uint8Array(1 << 20); this.len = 0; this.acc = 0; this.n = 0; }
  grow() { if (this.len + 8 > this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; } }
  bits(v, n) { // write n bits (n <= 32) of v, MSB first
    v = v >>> 0; for (let i = n - 1; i >= 0; i--) { this.acc = (this.acc << 1) | ((v >>> i) & 1); if (++this.n === 8) { if (this.len + 8 > this.buf.length) this.grow(); this.buf[this.len++] = this.acc; this.acc = 0; this.n = 0; } } }
  unary(q) { while (q >= 16) { this.bits(0, 16); q -= 16; } this.bits(1, q + 1); }
  align() { if (this.n) this.bits(0, 8 - this.n); }
  bytes() { return this.buf.subarray(0, this.len); } }
const CRC8 = (() => { const t = new Uint8Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 128 ? ((c << 1) ^ 7) & 255 : (c << 1) & 255; t[i] = c; } return t; })();
const CRC16 = (() => { const t = new Uint16Array(256); for (let i = 0; i < 256; i++) { let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff; t[i] = c; } return t; })();
function utf8num(v) { if (v < 0x80) return [v]; const out = []; let n = v < 0x800 ? 2 : v < 0x10000 ? 3 : v < 0x200000 ? 4 : v < 0x4000000 ? 5 : 6; for (let i = n - 1; i > 0; i--) { out.unshift(0x80 | (v & 0x3f)); v = Math.floor(v / 64); } out.unshift(((0xff00 >> n) & 0xff) | v); return out; }
export async function toFlac(b, bits = 16, onp) {
  const ch = chans(b), nCh = Math.min(8, ch.length), n = b.length, sr = b.sampleRate, BS = 4096, scale = Math.pow(2, bits - 1) - 1;
  const parts = [];
  const head = new BW(); for (const c of 'fLaC') head.bits(c.charCodeAt(0), 8);
  head.bits(1, 1); head.bits(0, 7); head.bits(34, 24); // last block, STREAMINFO
  head.bits(BS, 16); head.bits(BS, 16); head.bits(0, 24); head.bits(0, 24); head.bits(sr, 20); head.bits(nCh - 1, 3); head.bits(bits - 1, 5);
  head.bits(Math.floor(n / 4294967296), 4); head.bits(n % 4294967296 >>> 0, 32); for (let i = 0; i < 16; i++) head.bits(0, 8); // md5 unknown
  parts.push(head.bytes().slice());
  const srCode = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 }[sr];
  const bsCode = { 8: 1, 12: 2, 16: 4, 20: 5, 24: 6, 32: 7 }[bits] || 0;
  const res = new Int32Array(BS), q = new Int32Array(BS);
  for (let f = 0, s0 = 0; s0 < n; f++, s0 += BS) {
    const len = Math.min(BS, n - s0), w = new BW();
    w.bits(0b11111111111110, 14); w.bits(0, 1); w.bits(0, 1); // fixed blocksize
    w.bits(len === BS ? 12 : 7, 4); w.bits(srCode || 0, 4); w.bits(nCh - 1, 4); w.bits(bsCode, 3); w.bits(0, 1);
    for (const x of utf8num(f)) w.bits(x, 8);
    if (len !== BS) w.bits(len - 1, 16);
    if (!srCode) { /* sample rate given in STREAMINFO */ }
    let crc = 0; const hb = w.bytes(); for (let i = 0; i < hb.length; i++) crc = CRC8[crc ^ hb[i]]; w.bits(crc, 8);
    for (let c = 0; c < nCh; c++) {
      const d = ch[c]; for (let i = 0; i < len; i++) { const v = Math.max(-1, Math.min(1, d[s0 + i])); q[i] = Math.round(v * scale); }
      // pick the fixed predictor order (0..2) with the smallest total residual
      let bestO = 0, bestS = Infinity;
      for (let o = 0; o <= 2; o++) { let s = 0; for (let i = o; i < len; i++) { const r = o === 0 ? q[i] : o === 1 ? q[i] - q[i - 1] : q[i] - 2 * q[i - 1] + q[i - 2]; s += Math.abs(r); } if (s < bestS) { bestS = s; bestO = o; } }
      const o = len > 2 ? bestO : 0;
      w.bits(0, 1); w.bits(0b001000 | o, 6); w.bits(0, 1); // FIXED subframe, order o
      for (let i = 0; i < o; i++) { const v = q[i]; w.bits(v < 0 ? v + Math.pow(2, bits) : v, bits); }
      let sum = 0; for (let i = o; i < len; i++) { const r = o === 0 ? q[i] : o === 1 ? q[i] - q[i - 1] : q[i] - 2 * q[i - 1] + q[i - 2]; res[i] = r; sum += Math.abs(r); }
      const mean = sum / Math.max(1, len - o); let k = 0; while (k < 30 && Math.pow(2, k + 1) <= mean) k++;
      const big = k > 14; w.bits(big ? 1 : 0, 2); w.bits(0, 4); w.bits(k, big ? 5 : 4); // Rice(2) if needed, partition order 0
      const pk = Math.pow(2, k);
      for (let i = o; i < len; i++) { const r = res[i], u = r >= 0 ? 2 * r : -2 * r - 1; w.unary(Math.floor(u / pk)); if (k) w.bits(u % pk, k); }
    }
    w.align(); const fb = w.bytes(); let c16 = 0; for (let i = 0; i < fb.length; i++) c16 = ((c16 << 8) ^ CRC16[(c16 >> 8) ^ fb[i]]) & 0xffff;
    w.bits(c16, 16); parts.push(w.bytes().slice());
    if (f % 50 === 0) { onp && onp(s0 / n); await new Promise(r => setTimeout(r)); }
  }
  return new Blob(parts, { type: 'audio/flac' });
}

// ---------- ZIP (stored, no compression) ----------
const CRC32 = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
export async function zip(files) { // [{name, blob}]
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), nm = enc.encode(f.name); let c = 0xffffffff; for (let i = 0; i < data.length; i++) c = CRC32[(c ^ data[i]) & 255] ^ (c >>> 8); c = (c ^ 0xffffffff) >>> 0;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    parts.push(h.buffer, nm, data);
    const e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint32(16, c, true); e.setUint32(20, data.length, true); e.setUint32(24, data.length, true); e.setUint16(28, nm.length, true); e.setUint32(42, off, true);
    cen.push(e.buffer, nm); off += 30 + nm.length + data.length;
  }
  const csz = cen.reduce((a, x) => a + x.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csz, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, end.buffer], { type: 'application/zip' });
}
