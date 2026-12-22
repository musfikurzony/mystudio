// Learn a semi-transparent watermark (like "clideo.com") from many frames, so it can be
// subtracted exactly instead of painted over. obs = a*255 + (1-a)*bg  =>  bg = (obs - a*255) / (1-a)
import { st } from './state.js';
import { drawFrame, activeAt, wmBox, pullPush } from './render.js';
import { SeekSource } from './framesrc.js';

export async function learnWatermark(fx, onProgress = () => { }) {
  const W = st.p.w, H = st.p.h, B = wmBox(fx, W, H); if (!B) throw new Error('box');
  const { x0, y0, w, h } = B, S = w + 2, R = h + 2;
  // sample times where some video is visible under the box
  const vids = st.p.tracks.filter(t => t.kind === 'video' && !t.hidden).flatMap(t => t.clips);
  const K = 40, times = [];
  for (let i = 0; i < K * 3 && times.length < K; i++) {
    const t = fx.start + (i + .5) / (K * 3) * fx.dur;
    if (i % 3 === 1 && vids.some(c => activeAt(c, t))) times.push(t);
  }
  if (times.length < 6) throw new Error('few');
  const srcs = new Map(), cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d', { willReadFrequently: true });
  const saved = st.p.tracks.map(t => t.hidden);
  const frames = [];
  try {
    st.p.tracks.forEach(t => { if (t.kind !== 'video') t.hidden = true; });
    for (let k = 0; k < times.length; k++) {
      const t = times[k], vis = new Map();
      for (const c of vids) {
        if (!activeAt(c, t)) continue; const m = st.media[c.media]; if (!m) continue;
        if (m.kind === 'image') { vis.set(c.id, m.img); continue; }
        let s = srcs.get(c.media); if (!s) { s = await SeekSource.create(m.url); srcs.set(c.media, s); }
        vis.set(c.id, await s.frameAt((c.in || 0) + (t - c.start) * (c.speed || 1)));
      }
      if (!vis.size) continue;
      drawFrame(ctx, t, cl => vis.get(cl.id) || null);
      frames.push(ctx.getImageData(x0 - 1, y0 - 1, S, R).data.slice());
      onProgress((k + 1) / times.length);
    }
  } finally {
    st.p.tracks.forEach((t, i) => t.hidden = saved[i]);
    for (const s of srcs.values()) try { s.close(); } catch (e) { }
  }
  // per frame and channel: smooth background guess from the box border; alpha sample = (obs-est)/(255-est).
  // A white watermark raises R, G and B by the same fraction; coloured lights do not.
  const N = w * h, F = frames.length, sa = new Float32Array(F * N).fill(NaN), sp = new Float32Array(F * N).fill(NaN);
  frames.forEach((d, f) => {
    const est = new Float32Array(3);
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
      const wl = 1 / x, wr = 1 / (w + 1 - x), wt = 1 / y, wb = 1 / (h + 1 - y), sum = wl + wr + wt + wb;
      let lo = 1e9, hi = -1e9, tot = 0, ok = true;
      for (let k = 0; k < 3; k++) {
        const e = (d[(y * S) * 4 + k] * wl + d[(y * S + w + 1) * 4 + k] * wr + d[x * 4 + k] * wt + d[((h + 1) * S + x) * 4 + k] * wb) / sum;
        if (255 - e < 30) { ok = false; break; }
        const v = (d[(y * S + x) * 4 + k] - e) / (255 - e); lo = Math.min(lo, v); hi = Math.max(hi, v); tot += v;
      }
      if (!ok) continue; const i = f * N + (y - 1) * w + (x - 1); sa[i] = tot / 3; sp[i] = hi - lo;
    }
  });
  const alpha = new Float32Array(N), spread = new Float32Array(N), tmp = [], tmp2 = [];
  for (let i = 0; i < N; i++) {
    tmp.length = 0; tmp2.length = 0;
    for (let f = 0; f < F; f++) { const v = sa[f * N + i]; if (v === v) { tmp.push(v); tmp2.push(sp[f * N + i]); } }
    if (tmp.length < 4) continue; tmp.sort((p, q) => p - q); tmp2.sort((p, q) => p - q);
    alpha[i] = tmp[tmp.length >> 1]; spread[i] = tmp2[tmp2.length >> 1];
  }
  // the watermark's own opacity: the typical value among clearly-raised pixels
  const strong = []; for (let i = 0; i < N; i++) if (alpha[i] > .25 && spread[i] < .12) strong.push(alpha[i]);
  if (strong.length < 30) throw new Error('none');
  strong.sort((p, q) => p - q); const a0 = strong[Math.floor(strong.length * .6)];
  let mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (alpha[i] > a0 * .4 && alpha[i] < a0 * 1.45 && spread[i] < Math.max(.1, a0 * .3)) mask[i] = 1;
  // drop isolated specks, then grow to cover anti-aliased edges and compression halos
  const nb = (m, x, y) => { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h && m[yy * w + xx]) n++; } return n; };
  { const o = mask.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] && nb(mask, x, y) < 3) o[y * w + x] = 0; mask = o; }
  const grow = Math.max(1, Math.round(2 * H / 720));
  for (let g = 0; g < grow; g++) { const o = mask.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!mask[y * w + x] && nb(mask, x, y)) o[y * w + x] = 1; mask = o; }
  // second pass: grow the region a little more, rebuild the background of every sampled frame from the
  // clean pixels around it, and measure each pixel's own opacity against that (soft edges included).
  for (let g = 0; g < 2; g++) { const o = mask.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!mask[y * w + x] && nb(mask, x, y)) o[y * w + x] = 1; mask = o; }
  let cnt = 0; for (let i = 0; i < N; i++) cnt += mask[i];
  if (cnt > N * .8) throw new Error('none');
  // per sampled frame: background guess from the clean pixels around the region (8 directions)
  const hole = new Uint8Array(S * R);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) hole[(y + 1) * S + x + 1] = 1;
  const BG = new Float32Array(F * N * 3);
  frames.forEach((d, f) => {
    const fl = pullPush(d, hole, S, R);
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
      const q0 = y * S + x; if (!hole[q0]) continue;
      const o = (f * N + (y - 1) * w + (x - 1)) * 3; BG[o] = fl[q0 * 3]; BG[o + 1] = fl[q0 * 3 + 1]; BG[o + 2] = fl[q0 * 3 + 2];
    }
  });
  // fit every pixel as  observed = s * background + b  across the frames (any overlay colour,
  // white fill or dark outline). Undo:  background = (observed - b) / s
  const SA = new Uint8Array(N), BA = new Uint8Array(N * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!mask[i]) continue; const q0 = ((y + 1) * S + x + 1) * 4;
    let mb = 0, mo = 0; const n = F * 3;
    for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) { mb += BG[(f * N + i) * 3 + k]; mo += frames[f][q0 + k]; }
    mb /= n; mo /= n; let cov = 0, vb = 0;
    for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) { const db = BG[(f * N + i) * 3 + k] - mb; cov += db * (frames[f][q0 + k] - mo); vb += db * db; }
    vb /= n; cov /= n;
    // little variation behind this pixel: fall back to a pure shift (s = 1)
    const wgt = Math.min(1, vb / 400); let sl = vb > 1 ? cov / vb : 1; sl = Math.max(.25, Math.min(1.05, sl)); sl = 1 + (sl - 1) * wgt;
    SA[i] = Math.round(sl * 200);
    for (let k = 0; k < 3; k++) {
      // robust offset: median over frames of observed - s * background
      tmp.length = 0; for (let f = 0; f < F; f++) tmp.push(frames[f][q0 + k] - sl * BG[(f * N + i) * 3 + k]);
      tmp.sort((p, q) => p - q); const bk = tmp[tmp.length >> 1];
      BA[i * 3 + k] = Math.max(0, Math.min(255, Math.round((bk + 255) / 2)));
    }
  }
  let bin = ''; for (let i = 0; i < N; i++) bin += mask[i] ? '1' : '0';
  const enc = u => { let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); };
  return { x0, y0, w, h, W, H, m: rle(bin), s: enc(SA), b: enc(BA), a0: +a0.toFixed(3), n: F, v: 3 };
}
// run-length encode a 0/1 string: "count,count,..." alternating starting with 0s
function rle(s) { const out = []; let c = '0', n = 0; for (const ch of s) { if (ch === c) n++; else { out.push(n); c = ch; n = 1; } } out.push(n); return out.join(','); }
