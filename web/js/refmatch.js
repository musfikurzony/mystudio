// Reference match: measure the long-term tonal balance (average spectrum) of a reference
// recitation and of the user's clip, then build a gentle EQ that moves the user's tone towards
// the reference. Only the tonal balance is copied: the voice, melody and words stay the user's own.
export const MATCH_F = [100, 140, 200, 280, 400, 560, 800, 1130, 1600, 2260, 3200, 4500, 6400, 9000, 12700];
const MATCH_Q = 1.6, N = 4096;

export function fft(re, im) { // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]];[im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) {
      const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
      re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
}

// Average spectrum of the louder (voiced) part of [t0, t1), on a 1/6-octave grid, in dB.
export function ltas(buf, t0 = 0, t1 = buf.duration) {
  const sr = buf.sampleRate, chs = [...Array(buf.numberOfChannels)].map((_, i) => buf.getChannelData(i));
  const s0 = Math.max(0, Math.floor(t0 * sr)), s1 = Math.min(buf.length, Math.floor(t1 * sr)) - N;
  if (s1 <= s0) return null;
  const count = Math.min(700, Math.floor((s1 - s0) / (N / 2)) + 1), starts = [];
  for (let k = 0; k < count; k++) starts.push(s0 + Math.floor((s1 - s0) * k / Math.max(1, count - 1)));
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (N - 1));
  const rms = starts.map(s => { let e = 0; for (let i = 0; i < N; i += 4) { let v = 0; for (const c of chs) v += c[s + i]; e += v * v; } return e; });
  const sorted = [...rms].sort((a, b) => a - b), thr = Math.max(1e-9, sorted[Math.floor(sorted.length * .4)]);
  const pow = new Float64Array(N / 2); let used = 0;
  const re = new Float32Array(N), im = new Float32Array(N);
  starts.forEach((s, k) => {
    if (rms[k] < thr) return;
    for (let i = 0; i < N; i++) { let v = 0; for (const c of chs) v += c[s + i]; re[i] = v / chs.length * win[i]; im[i] = 0; }
    fft(re, im); for (let i = 1; i < N / 2; i++) pow[i] += re[i] * re[i] + im[i] * im[i]; used++;
  });
  if (!used) return null;
  const grid = [], db = [];
  for (let f = 63; f <= 16000; f *= Math.pow(2, 1 / 6)) {
    const lo = Math.max(1, Math.floor(f / Math.pow(2, 1 / 12) * N / sr)), hi = Math.min(N / 2 - 1, Math.ceil(f * Math.pow(2, 1 / 12) * N / sr));
    let e = 0, n = 0; for (let i = lo; i <= hi; i++) { e += pow[i]; n++; }
    grid.push(f); db.push(10 * Math.log10(e / Math.max(1, n) / used + 1e-20));
  }
  return { f: grid, db };
}

// dB magnitude of an RBJ peaking filter
function peakDb(f, f0, gain, q, sr = 48000) {
  const A = Math.pow(10, gain / 40), w0 = 2 * Math.PI * f0 / sr, al = Math.sin(w0) / (2 * q), cw = Math.cos(w0);
  const b0 = 1 + al * A, b1 = -2 * cw, b2 = 1 - al * A, a0 = 1 + al / A, a1 = -2 * cw, a2 = 1 - al / A;
  const w = 2 * Math.PI * f / sr, c1 = Math.cos(w), c2 = Math.cos(2 * w), s1 = Math.sin(w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}
export const bankDb = (f, gains) => gains.reduce((s, g, j) => s + (g ? peakDb(f, MATCH_F[j], g, MATCH_Q) : 0), 0);

// EQ gains (dB) for MATCH_F that move `mine` towards `ref`. Limited to ±6 dB, no overall level change.
export function matchGains(ref, mine) {
  const n = Math.min(ref.db.length, mine.db.length), f = ref.f.slice(0, n);
  let d = f.map((_, i) => ref.db[i] - mine.db[i]);
  // ignore bands where the reference has almost nothing (outside its useful range)
  const peak = Math.max(...ref.db); d = d.map((v, i) => ref.db[i] < peak - 80 || mine.db[i] < Math.max(...mine.db) - 80 ? 0 : v);
  const mid = f.map((x, i) => x >= 250 && x <= 4000 ? d[i] : null).filter(v => v !== null), off = mid.reduce((a, b) => a + b, 0) / mid.length;
  d = d.map(v => v - off);
  // broad smoothing (about 2/3 octave each side): follow the overall tone, not single harmonics
  // or codec artefacts of a heavily compressed reference
  const sm = d.map((_, i) => { let a = 0, wsum = 0; for (let k = -4; k <= 4; k++) { const j = i + k; if (j < 0 || j >= n) continue; const wk = 5 - Math.abs(k); a += d[j] * wk; wsum += wk; } return a / wsum; });
  d = sm.map((v, i) => f[i] > 8000 ? Math.max(-3, Math.min(3, v)) : v); // highs are least reliable
  const at = x => { let k = 0; while (k < n - 1 && f[k + 1] <= x) k++; const t = k < n - 1 ? (Math.log(x) - Math.log(f[k])) / (Math.log(f[k + 1]) - Math.log(f[k])) : 0; return d[k] + (d[Math.min(n - 1, k + 1)] - d[k]) * Math.max(0, Math.min(1, t)); };
  const T = MATCH_F.map(x => Math.max(-6, Math.min(6, at(x))));
  const g = T.slice();
  for (let it = 0; it < 8; it++) MATCH_F.forEach((x, j) => { g[j] = Math.max(-10, Math.min(10, g[j] + .6 * (T[j] - bankDb(x, g)))); });
  return g.map(v => Math.round(v * 10) / 10);
}

export function buildMatch(c, gains, amt) {
  const nodes = gains.map((g, j) => { const b = c.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = MATCH_F[j]; b.Q.value = MATCH_Q; b.gain.value = g * amt; return b; });
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  return { first: nodes[0], last: nodes[nodes.length - 1] };
}

// Small picture of the EQ curve for the panel
export function drawCurve(cv, gains, amt = 1) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, lx = x => (Math.log(x / 63) / Math.log(16000 / 63)) * W, y = db => H / 2 - db / 10 * (H / 2 - 8);
  g.clearRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1;
  for (const db of [-6, 0, 6]) { g.beginPath(); g.moveTo(0, y(db)); g.lineTo(W, y(db)); g.stroke(); }
  for (const x of [100, 1000, 10000]) { g.beginPath(); g.moveTo(lx(x), 0); g.lineTo(lx(x), H); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,.45)'; g.font = `${Math.round(H / 9)}px Kalpurush, sans-serif`;
  g.fillText('ভারী', 4, H - 6); g.textAlign = 'right'; g.fillText('উজ্জ্বল', W - 4, H - 6); g.textAlign = 'left';
  g.fillText('+৬', 4, y(6) - 3); g.fillText('−৬', 4, y(-6) - 3);
  g.strokeStyle = '#2ec4b6'; g.lineWidth = 3; g.beginPath();
  for (let i = 0; i <= 200; i++) { const x = 63 * Math.pow(16000 / 63, i / 200), v = bankDb(x, gains.map(v => v * amt)); i ? g.lineTo(lx(x), y(v)) : g.moveTo(lx(x), y(v)); }
  g.stroke();
}

// Plain-language summary in Bengali
export function describe(gains) {
  const avg = (a, b) => { const v = MATCH_F.map((f, j) => f >= a && f <= b ? gains[j] : null).filter(x => x !== null); return v.reduce((s, x) => s + x, 0) / v.length; };
  const parts = [['নিচের ভারী অংশ', 90, 250], ['মাঝের অংশ', 300, 1200], ['স্পষ্টতা', 1500, 5000], ['ঝলমলে ভাব', 6000, 13000]];
  const bn = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
  return parts.map(([l, a, b]) => { const v = Math.round(avg(a, b) * 2) / 2; return `${l} ${v > 0 ? '+' + bn(v) : v < 0 ? '−' + bn(-v) : '০'} dB`; }).join(', ');
}
