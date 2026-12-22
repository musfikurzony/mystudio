// Transitions between two clips that touch on the same video track. A transition is stored on the
// clip it leads into (c.tr = {type, d}). Around the cut both clips are shown for d seconds:
// the outgoing clip runs on past its end and the incoming one starts early, using extra footage
// from the source when it has it, otherwise holding the edge frame.
import { st } from './state.js';

export const TRANS = {
  fade: 'ক্রস ডিজলভ', black: 'কালো হয়ে', white: 'সাদা হয়ে', blur: 'ঝাপসা হয়ে',
  zoom: 'জুম ইন', zoomOut: 'জুম আউট', circle: 'বৃত্ত খোলা', spin: 'ঘুরে আসা',
  wipeL: 'ওয়াইপ: বাম থেকে', wipeR: 'ওয়াইপ: ডান থেকে', wipeU: 'ওয়াইপ: নিচ থেকে', wipeD: 'ওয়াইপ: উপর থেকে',
  slideL: 'ধাক্কা: বামে', slideR: 'ধাক্কা: ডানে', slideU: 'ধাক্কা: উপরে', slideD: 'ধাক্কা: নিচে',
};
export const TRANS_ICON = { fade: '◐', black: '●', white: '○', blur: '◌', zoom: '⊕', zoomOut: '⊖', circle: '◎', spin: '↻', wipeL: '▶', wipeR: '◀', wipeU: '▲', wipeD: '▼', slideL: '⇇', slideR: '⇉', slideU: '⇈', slideD: '⇊' };
const GAP = .05;

// the clip that ends where c starts, on the same track
export function prevTouching(tr, c) {
  let best = null; for (const o of tr.clips) if (o !== c && Math.abs(o.start + o.dur - c.start) < GAP && (!best || o.start > best.start)) best = o; return best;
}
export const trDur = (a, b) => Math.max(.1, Math.min(b.tr.d || .8, a.dur * .9, b.dur * .9));
// all transitions on a track: {a, b, type, d, t0, t1}
export function trPairs(tr) {
  if (tr.kind !== 'video') return [];
  const out = [];
  for (const b of tr.clips) {
    if (!b.tr || !b.tr.type || !TRANS[b.tr.type]) continue; const a = prevTouching(tr, b); if (!a) continue;
    const d = trDur(a, b), cut = b.start; out.push({ a, b, type: b.tr.type, d, t0: cut - d / 2, t1: cut + d / 2 });
  }
  return out;
}
// time window in which a clip must be shown (its own span plus transition overlaps)
export function clipWindow(tr, c) {
  let s = c.start, e = c.start + c.dur;
  for (const p of trPairs(tr)) { if (p.b === c) s = Math.min(s, p.t0); if (p.a === c) e = Math.max(e, p.t1); }
  return [s, e];
}
export function srcTime(c, t) {
  const m = st.p.media[c.media], md = m && m.duration ? m.duration - .04 : Infinity;
  return Math.max(0, Math.min(md, (c.in || 0) + (t - c.start) * (c.speed || 1)));
}
// short audio fades at cuts that have a transition (no extra audio is played)
export function audioTrFades(tr) {
  const f = new Map(); const set = (c, k, v) => { const o = f.get(c.id) || {}; o[k] = Math.max(o[k] || 0, v); f.set(c.id, o); };
  for (const p of trPairs(tr)) { const v = Math.min(.15, p.d / 2); set(p.a, 'out', v); set(p.b, 'in', v); }
  return f;
}
