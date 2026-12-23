// Word-by-word captions: when each word of a text clip is spoken. Words are weighted by their
// letters; if there is sound under the clip, only the voiced moments count, so the highlight
// waits while the reciter breathes.
import { st } from './state.js';
const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
export const wordWeight = w => Math.max(1, w.replace(MARKS, '').replace(/[^\p{L}\p{N}]/gu, '').length);
const cache = new Map();

function voiceCurve(c) { // cumulative voiced time inside the clip, sampled at 25 Hz
  const N = Math.max(2, Math.round(c.dur * 25)), v = new Float32Array(N);
  let any = false;
  for (const tr of st.p.tracks) {
    if ((tr.kind !== 'audio' && tr.kind !== 'video') || tr.muted) continue;
    for (const a of tr.clips) {
      const pk = st.media[a.media]?.peaks; if (!pk || (a.vol ?? 1) <= 0) continue;
      for (let i = 0; i < N; i++) { const t = c.start + i / 25; if (t < a.start || t >= a.start + a.dur) continue; const j = Math.floor(((a.in || 0) + (t - a.start) * (a.speed || 1)) * pk.perSec); const x = pk.p[j] || 0; if (x > v[i]) v[i] = x; any = true; }
    }
  }
  if (!any) return null;
  const sorted = [...v].sort((a, b) => a - b), p90 = sorted[Math.floor(N * .9)] || 0; if (p90 <= 0) return null;
  const th = p90 * .22, cum = new Float32Array(N + 1);
  for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + (v[i] > th ? 1 : .08);
  return cum;
}

// [{ s, e }] start/end in project seconds for each word (words split on spaces, all lines)
export function wordTimes(c) {
  const words = String(c.text || '').split(/\s+/).filter(Boolean);
  const key = [c.id, c.start, c.dur, c.text, c.hlLead, c.hlTail, c.hlAudio, st.p.tracks.reduce((s, t) => s + t.clips.length, 0)].join('|');
  const hit = cache.get(key); if (hit) return hit;
  const lead = Math.min(c.dur * .5, c.hlLead ?? 0), tail = Math.min(c.dur * .4, c.hlTail ?? .3), t0 = c.start + lead, D = Math.max(.1, c.dur - lead - tail);
  const w = words.map(wordWeight), tot = w.reduce((a, b) => a + b, 0) || 1;
  const cum = c.hlAudio !== false ? voiceCurve(c) : null;
  const at = f => { // fraction of speaking -> project time
    if (!cum) return t0 + f * D;
    const i0 = Math.floor(lead * 25), i1 = Math.max(i0 + 1, Math.min(cum.length - 1, Math.round((c.dur - tail) * 25)));
    const target = cum[i0] + f * (cum[i1] - cum[i0]);
    let lo = i0, hi = i1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < target) lo = m; else hi = m; }
    const span = cum[hi] - cum[lo] || 1; return c.start + (lo + (target - cum[lo]) / span) / 25;
  };
  let acc = 0; const out = w.map(x => { const s = at(acc / tot); acc += x; return { s, e: at(acc / tot) }; });
  if (cache.size > 300) cache.clear(); cache.set(key, out); return out;
}
