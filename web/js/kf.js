// Keyframe animation: a clip can store c.kf = [{ t, x, y, ... }] where t is seconds from the
// clip's start. Between two keyframes every property glides smoothly (or straight, kfEase 'lin').
export const KF_PROPS = { video: ['x', 'y', 'scale', 'opacity'], text: ['x', 'y', 'size', 'opacity'], gfx: ['x', 'y', 'size', 'w', 'h', 'rot', 'opacity'] };
export const KF_DEF = { x: 0, y: 0, scale: 1, opacity: 1, size: 48, w: .3, h: .2, rot: 0 };
export const kfKind = c => c.gfx ? 'gfx' : c.text !== undefined ? 'text' : (c.media && !c.fx ? 'video' : null);
const ease = (u, m) => m === 'lin' ? u : u * u * (3 - 2 * u);

export function kfValues(c, rel) {
  const k = c.kf, props = KF_PROPS[kfKind(c)] || [], out = {};
  if (!k || !k.length) return out;
  let i = 0; while (i < k.length && k[i].t <= rel) i++;
  const a = k[Math.max(0, i - 1)], b = k[Math.min(k.length - 1, i)];
  const u = a === b ? 0 : ease(Math.max(0, Math.min(1, (rel - a.t) / (b.t - a.t))), c.kfEase);
  for (const p of props) {
    const va = a[p] ?? c[p] ?? KF_DEF[p], vb = b[p] ?? c[p] ?? KF_DEF[p];
    if (typeof va === 'number' && typeof vb === 'number') out[p] = va + (vb - va) * (rel < a.t ? 0 : u);
  }
  return out;
}
// the clip as it looks at time t (a copy; the stored clip is not changed)
export function kfAt(c, t) { return c.kf && c.kf.length ? { ...c, ...kfValues(c, t - c.start) } : c; }

// write the clip's current values into a keyframe at relative time rel (new or replaced)
export function kfSet(c, rel) {
  const props = KF_PROPS[kfKind(c)]; if (!props) return null;
  rel = Math.max(0, Math.min(c.dur, +rel.toFixed(3)));
  const k = c.kf || (c.kf = []);
  let f = k.find(x => Math.abs(x.t - rel) < .05);
  if (!f) { f = { t: rel }; k.push(f); k.sort((a, b) => a.t - b.t); }
  for (const p of props) f[p] = c[p] ?? KF_DEF[p];
  return f;
}
export function kfNear(c, rel) { return (c.kf || []).find(x => Math.abs(x.t - rel) < .05) || null; }

// ready-made movements: each returns a keyframe list for the clip
export const KF_PRESETS = {
  zoomIn: { l: 'ধীরে জুম-ইন', run: c => [[0, { scale: base(c, 'scale') }], [c.dur, { scale: base(c, 'scale') * 1.18 }]] },
  zoomOut: { l: 'ধীরে জুম-আউট', run: c => [[0, { scale: base(c, 'scale') * 1.18 }], [c.dur, { scale: base(c, 'scale') }]] },
  panLR: { l: 'বাম থেকে ডানে সরে', run: c => kind(c) === 'video' ? [[0, { scale: 1.15, x: -.06 }], [c.dur, { scale: 1.15, x: .06 }]] : [[0, { x: base(c, 'x') - .12 }], [c.dur, { x: base(c, 'x') + .12 }]] },
  rise: { l: 'নিচ থেকে উঠে আসা', run: c => [[0, { y: base(c, 'y') + (kind(c) === 'video' ? .1 : .12), opacity: 0 }], [Math.min(1.2, c.dur * .4), { y: base(c, 'y'), opacity: 1 }]] },
  appear: { l: 'ধীরে ফুটে ওঠা', run: c => [[0, { opacity: 0 }], [Math.min(2, c.dur * .5), { opacity: base(c, 'opacity') }]] },
  pulse: { l: 'ধুকধুক (বড়-ছোট)', run: c => { const p = kind(c) === 'text' ? 'size' : kind(c) === 'gfx' ? (c.gfx === 'shape' ? 'w' : 'size') : 'scale', v = base(c, p), out = []; for (let t = 0, i = 0; t <= c.dur + 1e-6; t += .6, i++) out.push([Math.min(t, c.dur), { [p]: i % 2 ? v * 1.08 : v }]); return out; } },
};
const kind = kfKind, base = (c, p) => c[p] ?? KF_DEF[p];
export function kfApplyPreset(c, key) {
  const pr = KF_PRESETS[key]; if (!pr) return;
  const props = KF_PROPS[kfKind(c)];
  c.kf = pr.run(c).map(([t, v]) => { const f = { t: +Math.max(0, Math.min(c.dur, t)).toFixed(3) }; for (const p of props) f[p] = v[p] ?? c[p] ?? KF_DEF[p]; return f; });
}
