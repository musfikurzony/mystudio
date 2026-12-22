// Auto subtitles for a recitation: find where the reciter speaks and pauses, then line up the
// chosen ayat (plus optional ta'awwudh / basmala) with those stretches of speech.
// No speech recognition: the order of the ayat is known, so only their timing has to be found.
import { st } from './state.js';

const BASE = new URL('../vendor/quran/', import.meta.url).href;
let idxP = null; const surahP = {};
export const loadIndex = () => idxP || (idxP = fetch(BASE + 'index.json').then(r => r.json()));
export const loadSurah = n => surahP[n] || (surahP[n] = fetch(BASE + n + '.json').then(r => r.json()));
export const TAAWWUDH = 'أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيۡطَٰنِ ٱلرَّجِيمِ';
export const TAAWWUDH_BN = 'আমি বিতাড়িত শয়তান থেকে আল্লাহর কাছে আশ্রয় চাই।';
export const arDigits = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
export const bnDigits = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
// how long an ayah takes ~ its number of letters (diacritics and marks ignored)
export const letters = s => (s.match(/[\u0621-\u064A\u0671-\u06D3]/g) || []).length || 1;

const HOP = .02;
// loudness of everything audible on the timeline, every 20 ms (raw sound, before reverb)
export function envelope(t0 = 0, t1 = Infinity, only = null) {
  let end = 0; for (const tr of st.p.tracks) if (tr.kind === 'audio' || tr.kind === 'video') for (const c of tr.clips) end = Math.max(end, c.start + c.dur);
  end = Math.min(end, t1); const n = Math.max(0, Math.ceil((end - t0) / HOP)), e = new Float64Array(n);
  for (const tr of st.p.tracks) {
    if ((tr.kind !== 'audio' && tr.kind !== 'video') || (tr.muted && !only)) continue;
    for (const c of tr.clips) {
      if (only && c !== only) continue;
      const m = st.media[c.media]; if (!m || !m.buffer || ((c.vol ?? 1) <= 0 && !only)) continue;
      const b = m.buffer, sr = b.sampleRate, ch = [...Array(Math.min(2, b.numberOfChannels))].map((_, i) => b.getChannelData(i)), sp = c.speed || 1;
      const g = only ? 1 : (c.vol ?? 1) * (tr.vol ?? 1);
      for (let k = Math.max(0, Math.floor((c.start - t0) / HOP)); k < n; k++) {
        const t = t0 + k * HOP; if (t >= c.start + c.dur) break; if (t < c.start) continue;
        const s0 = Math.floor(((c.in || 0) + (t - c.start) * sp) * sr), len = Math.floor(HOP * sp * sr); let acc = 0, cnt = 0;
        for (let i = s0; i < s0 + len && i < b.length; i += 2) { let v = 0; for (const x of ch) v += x[i]; v /= ch.length; acc += v * v; cnt++; }
        if (cnt) e[k] += acc / cnt * g * g;
      }
    }
  }
  return { t0, db: Array.from(e, v => 10 * Math.log10(v + 1e-12)) };
}
// stretches of speech: [{s, e}] in timeline seconds
export function speechSegments(env) {
  const db = env.db, n = db.length; if (!n) return [];
  const sm = db.map((_, i) => { const w = db.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b); return w[w.length >> 1]; });
  const srt = [...sm].sort((a, b) => a - b), lo = srt[Math.floor(n * .1)], hi = srt[Math.floor(n * .95)];
  const thr = Math.max(lo + 6, lo + (hi - lo) * .35);
  let segs = [], on = -1;
  for (let i = 0; i <= n; i++) { const sp = i < n && sm[i] > thr; if (sp && on < 0) on = i; if (!sp && on >= 0) { segs.push({ s: on, e: i }); on = -1; } }
  const merged = []; for (const g of segs) { const l = merged[merged.length - 1]; if (l && (g.s - l.e) * HOP < .12) l.e = g.e; else merged.push({ ...g }); }
  return merged.filter(g => (g.e - g.s) * HOP >= .25).map(g => ({ s: env.t0 + g.s * HOP, e: env.t0 + g.e * HOP }));
}
// Dynamic programming: each item takes one or more whole segments, or several short items share
// one segment. Cost: how far the time taken is from what the letter count predicts.
export function align(items, segs) {
  const n = items.length, m = segs.length; if (!n || !m) return null;
  const w = items.map(x => x.w), sd = segs.map(g => g.e - g.s);
  const run = rate => {
    const INF = 1e18, C = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(INF)), B = Array.from({ length: n + 1 }, () => new Array(m + 1));
    C[0][0] = 0;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const c0 = C[i][j]; if (c0 >= INF) continue;
      if (j < m && (i === 0 || i === n)) { const v = c0 + 1.2; if (v < C[i][j + 1]) { C[i][j + 1] = v; B[i][j + 1] = [i, j, 0, 1]; } } // extra sound before/after
      for (let l = 1; l <= 12 && j + l <= m; l++) { // one item over l segments
        if (i >= n) break; let dur = 0, pen = 0;
        for (let q = j; q < j + l; q++) { dur += sd[q]; if (q > j) { const p = segs[q].s - segs[q - 1].e; pen += .12 + .3 * Math.min(p, 4); } }
        const v = c0 + Math.log(dur / (rate * w[i])) ** 2 + pen;
        if (v < C[i + 1][j + l]) { C[i + 1][j + l] = v; B[i + 1][j + l] = [i, j, 1, l]; }
      }
      for (let k = 2; k <= 4 && i + k <= n && j < m; k++) { // k short items in one segment
        let ww = 0; for (let q = i; q < i + k; q++) ww += w[q];
        const v = c0 + Math.log(sd[j] / (rate * ww)) ** 2 + .9 * (k - 1);
        if (v < C[i + k][j + 1]) { C[i + k][j + 1] = v; B[i + k][j + 1] = [i, j, k, 1]; }
      }
    }
    if (C[n][m] >= INF) return null;
    const out = new Array(n); let i = n, j = m;
    while (i > 0 || j > 0) {
      const [pi, pj, k, l] = B[i][j];
      if (k === 1) out[pi] = { s: segs[pj].s, e: segs[pj + l - 1].e, sp: sd.slice(pj, pj + l).reduce((a, b) => a + b, 0) };
      else if (k > 1) { // split the shared segment by letters
        const g = segs[pj]; let ww = 0; for (let q = pi; q < pi + k; q++) ww += w[q]; let t = g.s;
        for (let q = pi; q < pi + k; q++) { const d = (g.e - g.s) * w[q] / ww; out[q] = { s: t, e: t + d, sp: d }; t += d; }
      }
      i = pi; j = pj;
    }
    return { out, cost: C[n][m] };
  };
  const tot = sd.reduce((a, b) => a + b, 0), tw = w.reduce((a, b) => a + b, 0);
  let r = run(tot / tw); if (!r) return null;
  const ratios = r.out.map((o, i) => o.sp / w[i]).sort((a, b) => a - b);
  const r2 = run(ratios[ratios.length >> 1]); if (r2 && r2.cost <= r.cost * 1.5) r = r2;
  return r.out;
}
// break text into lines no wider than maxW
export function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = wd; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
