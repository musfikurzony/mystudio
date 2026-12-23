// Stickers and shapes: a small vector library drawn straight onto the canvas, so they stay sharp
// at any export size. A clip: { gfx: 'shape'|'sticker'|'image', key, x, y (centre, 0..1), w, h (shapes:
// fraction of width/height), size (stickers: height as a fraction of the frame), rot (degrees),
// fill, stroke, bw, radius, opacity, shadow, anim: { in, hold, out } }
import { st } from './state.js';

const G = '#f2c14e', T = '#2ec4b6';
// parts drawn in a 64×64 box; fill 'A' = the clip's main colour, 'B' = its second colour
const P = (d, fill = 'A', extra = {}) => ({ d, fill, ...extra });
export const STICKERS = {
  crescent: { l: 'চাঁদ-তারা', cat: 'islam', A: G, parts: [P('M40 8a24 24 0 1 0 16 38A20 20 0 1 1 40 8z'), P('M48 18l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5-3.7-3.4 5-.6z')] },
  mosque: { l: 'মসজিদ', cat: 'islam', A: G, parts: [P('M32 10c-8 6-14 10-14 18h28c0-8-6-12-14-18z'), P('M18 28h28v24H18z'), P('M8 20h5v32H8z'), P('M51 20h5v32h-5z'), P('M28 52v-10a4 4 0 0 1 8 0v10z', '#1e1a27'), P('M31 3h2v8h-2z')] },
  lantern: { l: 'ফানুস', cat: 'islam', A: G, B: '#fff3c4', parts: [P('M31 3h2v8h-2z'), P('M24 10h16l4 8H20z'), P('M20 18h24l-3 30H23z'), P('M27 24h10l-1.5 18h-7z', 'B'), P('M23 48h18l-4 8H27z')] },
  quran: { l: 'কুরআন', cat: 'islam', A: T, B: '#bff3ee', parts: [P('M8 16c8-4 16-4 24 2 8-6 16-6 24-2v34c-8-4-16-4-24 2-8-6-16-6-24-2z'), P('M31 18h2v34h-2z', '#1e1a27'), P('M14 25h12v2H14zM14 31h12v2H14zM38 25h12v2H38zM38 31h12v2H38z', 'B')] },
  dua: { l: 'দোয়ার হাত', cat: 'islam', A: G, parts: [P('M20 54c-4-8-6-18-4-28 1-4 5-4 6 0l2 10V14c0-3 5-3 5 0v16-20c0-3 5-3 5 0v20-16c0-3 5-3 5 0v18c3-6 8-6 7 0-2 10-6 18-12 22z')] },
  bismillah: { l: 'বিসমিল্লাহ', cat: 'islam', A: G, ar: 3, text: { s: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', font: 'Amiri Quran', fill: 'A' } },
  heart: { l: 'হার্ট', cat: 'deco', A: '#ff6b8a', parts: [P('M32 54S8 40 8 24a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 16-24 30-24 30z')] },
  sparkle: { l: 'ঝিলিক', cat: 'deco', A: '#fff3c4', parts: [P('M32 6l5 21 21 5-21 5-5 21-5-21-21-5 21-5z')] },
  subscribe: { l: 'সাবস্ক্রাইব', cat: 'yt', A: '#ff3b3b', B: '#ffffff', ar: 60 / 26, pill: { label: 'সাবস্ক্রাইব' } },
  bell: { l: 'বেল', cat: 'yt', A: G, parts: [P('M32 8a4 4 0 0 1 4 4c8 2 12 9 12 18v10l5 6H11l5-6V30c0-9 4-16 12-18a4 4 0 0 1 4-4z'), P('M27 52a5 5 0 0 0 10 0z')] },
  like: { l: 'লাইক', cat: 'yt', A: T, parts: [P('M10 28h10v26H10zM24 54V28l10-18c3-2 7 0 6 4l-3 12h14c4 0 6 4 5 7l-5 17c-1 3-3 4-6 4z')] },
  share: { l: 'শেয়ার', cat: 'yt', A: T, parts: [P('M46 14L18 32l28 18', 'none', { stroke: 'A', sw: 4 }), P('M38 14a8 8 0 1 0 16 0a8 8 0 1 0-16 0M10 32a8 8 0 1 0 16 0a8 8 0 1 0-16 0M38 50a8 8 0 1 0 16 0a8 8 0 1 0-16 0')] },
};
export const STICKER_CATS = { all: 'সব', islam: 'ইসলামি', yt: 'ইউটিউব', deco: 'সাজ' };
export const SHAPES = {
  rect: { l: 'চতুর্ভুজ', fill: T, w: .3, h: .25 },
  round: { l: 'গোল কোণ', fill: T, w: .3, h: .25, radius: 30 },
  circle: { l: 'বৃত্ত', fill: T, w: .2, h: .2 * 16 / 9 },
  line: { l: 'রেখা', fill: T, w: .3, h: .01, bw: 6 },
  arrow: { l: 'তীর', fill: T, w: .22, h: .12, bw: 8 },
  star: { l: 'তারা', fill: T, w: .16, h: .16 * 16 / 9 },
  frame: { l: 'ফ্রেম', fill: G, w: .92, h: .88, bw: 10, radius: 4 },
  banner: { l: 'ব্যানার', fill: '#14101e', stroke: G, w: .62, h: .17, radius: 20, opacity: .78, shadow: 40, x: .37, y: .78 },
  octa: { l: 'ইসলামি নকশা', fill: G, w: .12, h: .12 * 16 / 9, bw: 5 },
  arch: { l: 'মেহরাব', fill: G, w: .5, h: .8, bw: 8 },
};
export const ANIM_IN = { '': 'নেই', fade: 'ধীরে আসা', pop: 'লাফিয়ে আসা (পপ)', zoom: 'বড় হয়ে আসা', slideL: 'বাম থেকে আসা', slideR: 'ডান থেকে আসা', slideU: 'নিচ থেকে ওঠা' };
export const ANIM_HOLD = { '': 'স্থির', float: 'হালকা দোলা (ওঠানামা)', pulse: 'ধুকধুক (বড়-ছোট)', swing: 'দুলুনি (এপাশ-ওপাশ)', spin: 'ঘুরতে থাকা', glow: 'জ্বলা-নেভা' };
export const ANIM_OUT = { '': 'নেই', fade: 'ধীরে মিলিয়ে যাওয়া', shrink: 'ছোট হয়ে যাওয়া', slideD: 'নিচে নেমে যাওয়া', slideR: 'ডানে চলে যাওয়া' };

import { VIZ, BACKS, PROG, drawViz, drawBack, drawProg } from './viz.js';
export const boxed = c => c.gfx === 'shape' || c.gfx === 'viz' || c.gfx === 'prog';
export const gfxLabel = c => c.gfx === 'viz' ? (VIZ[c.key]?.l || 'ভিজ্যুয়ালাইজার') : c.gfx === 'bg' ? (BACKS[c.key]?.l || 'পটভূমি') : c.gfx === 'prog' ? 'অগ্রগতি বার' : c.gfx === 'image' ? (st.p.media[c.media]?.name || 'ছবি') : c.gfx === 'shape' ? (SHAPES[c.key]?.l || 'শেপ') : (STICKERS[c.key]?.l || 'স্টিকার');

// new clip for a library item
export function newGfx(kind, key, extra = {}) {
  if (kind === 'viz') { const v = VIZ[key]; return { gfx: 'viz', key, x: .5, y: v.y, w: v.w, h: v.h, rot: 0, fill: '#f2c14e', stroke: '#ffffff', opacity: .95, shadow: 20, gain: 1, anim: { in: 'fade', hold: '', out: 'fade' }, ...extra }; }
  if (kind === 'bg') { const v = BACKS[key]; return { gfx: 'bg', key, x: .5, y: .5, w: 1, h: 1, rot: 0, fill: v.fill, stroke: v.stroke, opacity: 1, shadow: 0, speed: 1, dens: 1, anim: { in: 'fade', hold: '', out: 'fade' }, ...extra }; }
  if (kind === 'prog') return { gfx: 'prog', key: 'bar', x: .5, y: .965, w: .9, h: .012, rot: 0, fill: '#f2c14e', stroke: '#ffffff', opacity: .9, shadow: 0, anim: { in: 'fade', hold: '', out: 'fade' }, ...extra };
  if (kind === 'shape') {
    const s = SHAPES[key];
    return { gfx: 'shape', key, x: s.x ?? .5, y: s.y ?? .5, w: s.w, h: s.h, rot: 0, fill: s.fill, stroke: s.stroke || '#ffffff', bw: s.bw ?? 0, radius: s.radius ?? 0, opacity: s.opacity ?? 1, shadow: s.shadow ?? 0, anim: { in: 'fade', hold: '', out: 'fade' }, ...extra };
  }
  const s = STICKERS[key] || {};
  return { gfx: kind, key, x: .5, y: .5, size: kind === 'image' ? .3 : s.ar > 2 ? .12 : .2, rot: 0, fill: s.A || G, stroke: s.B || '#ffffff', bw: 0, radius: 0, opacity: 1, shadow: 30, anim: { in: 'pop', hold: '', out: 'fade' }, ...extra };
}

function aspect(c) {
  if (c.gfx === 'image') { const m = st.p.media[c.media]; return m && m.w && m.h ? m.w / m.h : 1; }
  return STICKERS[c.key]?.ar || 1;
}
// base box in pixels (before animation): centre, width, height, rotation (radians)
export function gfxBox(c, W, H) {
  let w, h;
  if (c.gfx === 'bg') { w = W; h = H; }
  else if (boxed(c)) { w = (c.w || .2) * W; h = (c.h || .2) * H; }
  else { h = (c.size || .2) * H; w = h * aspect(c); }
  return { cx: (c.x ?? .5) * W, cy: (c.y ?? .5) * H, w: Math.max(2, w), h: Math.max(2, h), rot: (c.rot || 0) * Math.PI / 180 };
}
// the four corners of the (rotated) box, and an axis-aligned rect around them
export function gfxCorners(c, W, H) {
  const b = gfxBox(c, W, H), co = Math.cos(b.rot), si = Math.sin(b.rot);
  const pt = (x, y) => ({ x: b.cx + x * co - y * si, y: b.cy + x * si + y * co });
  const pts = [pt(-b.w / 2, -b.h / 2), pt(b.w / 2, -b.h / 2), pt(b.w / 2, b.h / 2), pt(-b.w / 2, b.h / 2)];
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return { b, pts, top: pt(0, -b.h / 2), rect: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } };
}
// pointer position in the clip's own (unrotated) frame, relative to its centre
export function toLocal(c, W, H, x, y) {
  const b = gfxBox(c, W, H), co = Math.cos(-b.rot), si = Math.sin(-b.rot), dx = x - b.cx, dy = y - b.cy;
  return { x: dx * co - dy * si, y: dx * si + dy * co, b };
}

// animation state at time t: alpha, scale, dx, dy (fractions of frame), extra rotation (rad)
const ease = x => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
function animAt(c, t) {
  const a = c.anim || {}, u = t - c.start, left = c.start + c.dur - t, D = Math.min(.6, c.dur / 3);
  const s = { alpha: 1, k: 1, dx: 0, dy: 0, rot: 0 };
  if (u < D && a.in) {
    const e = ease(u / D);
    if (a.in === 'fade') s.alpha = e;
    else if (a.in === 'pop') { const x = Math.min(1, u / D); s.k = x < .7 ? x / .7 * 1.12 : 1.12 - .12 * (x - .7) / .3; s.alpha = Math.min(1, x * 3); }
    else if (a.in === 'zoom') { s.k = .3 + .7 * e; s.alpha = e; }
    else if (a.in === 'slideL') { s.dx = -(1 - e) * .6; s.alpha = e; }
    else if (a.in === 'slideR') { s.dx = (1 - e) * .6; s.alpha = e; }
    else if (a.in === 'slideU') { s.dy = (1 - e) * .4; s.alpha = e; }
  }
  if (left < D && a.out) {
    const e = ease(1 - left / D);
    if (a.out === 'fade') s.alpha *= 1 - e;
    else if (a.out === 'shrink') { s.k *= 1 - e; }
    else if (a.out === 'slideD') { s.dy += e * .4; s.alpha *= 1 - e; }
    else if (a.out === 'slideR') { s.dx += e * .6; s.alpha *= 1 - e; }
  }
  const h = a.hold;
  if (h === 'float') s.dy += Math.sin(u * 2.2) * .012;
  else if (h === 'pulse') s.k *= 1 + .05 * Math.sin(u * 5);
  else if (h === 'swing') s.rot += Math.sin(u * 2.5) * .1;
  else if (h === 'spin') s.rot += u * 1.2;
  else if (h === 'glow') s.alpha *= .65 + .35 * (.5 + .5 * Math.sin(u * 4));
  // clip fades from the timeline too
  if (c.fadeIn && u < c.fadeIn) s.alpha *= u / c.fadeIn;
  if (c.fadeOut && left < c.fadeOut) s.alpha *= left / c.fadeOut;
  return s;
}

const pathCache = new Map();
const path = d => { let p = pathCache.get(d); if (!p) { p = new Path2D(d); pathCache.set(d, p); } return p; };
const col = (v, c, item) => v === 'A' ? c.fill : v === 'B' ? c.stroke : v;

function shapePath(ctx, key, w, h, c, S) {
  const x = -w / 2, y = -h / 2;
  ctx.beginPath();
  if (key === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (key === 'star') { for (let i = 0; i < 10; i++) { const r = i % 2 ? .4 : 1, a = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(Math.cos(a) * w / 2 * r, Math.sin(a) * h / 2 * r); } ctx.closePath(); }
  else if (key === 'octa') { for (let i = 0; i < 16; i++) { const r = i % 2 ? .78 : 1, a = -Math.PI / 2 + i * Math.PI / 8; ctx.lineTo(Math.cos(a) * w / 2 * r, Math.sin(a) * h / 2 * r); } ctx.closePath(); }
  else if (key === 'arch') { const r = w / 2; ctx.moveTo(x, h / 2); ctx.lineTo(x, y + r); ctx.arc(0, y + r, r, Math.PI, 0); ctx.lineTo(w / 2, h / 2); }
  else { const r = Math.min(w, h) / 2 * Math.min(1, (c.radius || 0) / 100); ctx.roundRect(x, y, w, h, r); }
}
function drawShape(ctx, c, w, h, S) {
  const key = c.key, bw = (c.bw || 0) * S;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (key === 'line') { ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.strokeStyle = c.fill; ctx.lineWidth = Math.max(1, bw || h); ctx.stroke(); return; }
  if (key === 'arrow') {
    const lw = Math.max(2, bw || 8 * S), hd = Math.min(h / 2, w / 3);
    ctx.beginPath(); ctx.moveTo(-w / 2 + lw / 2, 0); ctx.lineTo(w / 2 - lw, 0); ctx.moveTo(w / 2 - hd - lw / 2, -hd); ctx.lineTo(w / 2 - lw / 2, 0); ctx.lineTo(w / 2 - hd - lw / 2, hd);
    ctx.strokeStyle = c.fill; ctx.lineWidth = lw; ctx.stroke(); return;
  }
  if (key === 'frame' || key === 'octa' || key === 'arch') { shapePath(ctx, key, w - bw, h - bw, c, S); ctx.strokeStyle = c.fill; ctx.lineWidth = Math.max(1, bw || 6 * S); ctx.stroke(); return; }
  shapePath(ctx, key, w, h, c, S); ctx.fillStyle = c.fill; ctx.fill();
  if (key === 'banner') { // accent bar on the left, in the second colour
    ctx.save(); ctx.clip(); ctx.shadowColor = 'transparent'; ctx.fillStyle = c.stroke; ctx.fillRect(-w / 2, -h / 2, Math.max(3, 8 * S), h); ctx.restore();
    if (bw) { shapePath(ctx, key, w, h, c, S); ctx.shadowColor = 'transparent'; ctx.strokeStyle = c.stroke; ctx.lineWidth = bw; ctx.stroke(); }
    return;
  }
  if (bw) { ctx.shadowColor = 'transparent'; ctx.strokeStyle = c.stroke; ctx.lineWidth = bw; ctx.stroke(); }
}
function drawSticker(ctx, c, w, h, S) {
  const it = STICKERS[c.key]; if (!it) return;
  if (it.pill) { // a pill-shaped button with a play mark and a label
    const r = h * .22; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.fillStyle = c.fill; ctx.fill();
    if (c.bw) { ctx.shadowColor = 'transparent'; ctx.strokeStyle = c.stroke; ctx.lineWidth = c.bw * S; ctx.stroke(); }
    ctx.shadowColor = 'transparent'; const p = h * .26, x0 = -w / 2 + h * .32;
    ctx.beginPath(); ctx.moveTo(x0, -p); ctx.lineTo(x0 + p * 1.6, 0); ctx.lineTo(x0, p); ctx.closePath(); ctx.fillStyle = c.stroke; ctx.fill();
    ctx.font = `700 ${h * .42}px Kalpurush`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tx = x0 + p * 1.6 + (w / 2 - (x0 + p * 1.6)) / 2;
    ctx.fillText(it.pill.label, tx, h * .04, w / 2 - x0 - p * 1.6 - h * .15); return;
  }
  if (it.text) {
    ctx.font = `${h * .62}px "${it.text.font}"`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
    ctx.fillStyle = col(it.text.fill, c); ctx.fillText(it.text.s, 0, h * .05, w);
    if (c.bw) { ctx.shadowColor = 'transparent'; ctx.strokeStyle = c.stroke; ctx.lineWidth = c.bw * S * .5; ctx.strokeText(it.text.s, 0, h * .05, w); }
    return;
  }
  ctx.save(); ctx.scale(w / 64, h / 64); ctx.translate(-32, -32);
  for (const p of it.parts) {
    const pp = path(p.d);
    if (p.fill !== 'none') { ctx.fillStyle = col(p.fill, c); ctx.fill(pp); }
    if (p.stroke) { ctx.strokeStyle = col(p.stroke, c); ctx.lineWidth = p.sw || 2; ctx.stroke(pp); }
    ctx.shadowColor = 'transparent'; // shadow only under the first part
  }
  if (c.bw) { ctx.strokeStyle = c.stroke; ctx.lineWidth = c.bw * S * 64 / h; for (const p of it.parts) ctx.stroke(path(p.d)); }
  ctx.restore();
}
export function drawGfx(ctx, c, t, W, H) {
  const s = animAt(c, t), a = (c.opacity ?? 1) * s.alpha; if (a <= .001 || s.k <= .001) return;
  const b = gfxBox(c, W, H), S = H / 720;
  if (c.gfx === 'bg') { ctx.save(); ctx.globalAlpha = a; drawBack(ctx, c, t, W, H); ctx.restore(); return; }
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(b.cx + s.dx * W, b.cy + s.dy * H); ctx.rotate(b.rot + s.rot); ctx.scale(s.k, s.k);
  if (c.shadow) { ctx.shadowColor = `rgba(0,0,0,${Math.min(.85, c.shadow / 100)})`; ctx.shadowBlur = 18 * S * c.shadow / 50; ctx.shadowOffsetY = 5 * S; }
  if (c.gfx === 'shape') drawShape(ctx, c, b.w, b.h, S);
  else if (c.gfx === 'viz') drawViz(ctx, c, t, b.w, b.h, S);
  else if (c.gfx === 'prog') drawProg(ctx, c, t, b.w, b.h, S);
  else if (c.gfx === 'image') {
    const img = st.media[c.media]?.img;
    if (img) {
      if (c.radius) { ctx.beginPath(); ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, Math.min(b.w, b.h) / 2 * c.radius / 100); ctx.save(); ctx.clip(); ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h); ctx.restore(); }
      else ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
      if (c.bw) { ctx.shadowColor = 'transparent'; ctx.beginPath(); ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, Math.min(b.w, b.h) / 2 * (c.radius || 0) / 100); ctx.strokeStyle = c.stroke; ctx.lineWidth = c.bw * S; ctx.stroke(); }
    }
  } else drawSticker(ctx, c, b.w, b.h, S);
  ctx.restore();
}
// a small preview of a library item for the panel tiles (SVG text)
export function tileSVG(kind, key) {
  const svg = x => `<svg viewBox="0 0 64 64" aria-hidden="true">${x}</svg>`;
  if (kind === 'shape') {
    const s = SHAPES[key], f = s.fill === '#14101e' ? T : s.fill;
    const m = {
      rect: `<rect x="8" y="14" width="48" height="36" fill="${f}"/>`, round: `<rect x="8" y="14" width="48" height="36" rx="10" fill="${f}"/>`,
      circle: `<circle cx="32" cy="32" r="22" fill="${f}"/>`, line: `<line x1="8" y1="48" x2="56" y2="16" stroke="${f}" stroke-width="5" stroke-linecap="round"/>`,
      arrow: `<path d="M8 32h38M36 18l14 14-14 14" stroke="${f}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
      star: `<path d="M32 6l7.6 16.4 17.9 2.1-13.2 12.3 3.5 17.7L32 45.7 16.2 54.5l3.5-17.7L6.5 24.5l17.9-2.1z" fill="${f}"/>`,
      frame: `<rect x="7" y="11" width="50" height="42" rx="4" fill="none" stroke="${f}" stroke-width="5"/>`,
      banner: `<rect x="4" y="22" width="56" height="20" rx="6" fill="${T}"/><rect x="4" y="22" width="6" height="20" rx="2" fill="${G}"/>`,
      octa: `<path d="M32 6l7.3 10.3 12.4-2.1-2.1 12.4L60 32l-10.4 7.3 2.1 12.4-12.4-2.1L32 58l-7.3-10.4-12.4 2.1 2.1-12.4L4 32l10.4-7.3-2.1-12.4 12.4 2.1z" fill="none" stroke="${f}" stroke-width="4"/>`,
      arch: `<path d="M12 58V30a20 20 0 0 1 40 0v28" fill="none" stroke="${f}" stroke-width="5"/>`,
    };
    return svg(m[key]);
  }
  const it = STICKERS[key], c = k => k === 'A' ? it.A : k === 'B' ? (it.B || '#fff') : k;
  if (it.pill) return svg(`<rect x="2" y="19" width="60" height="26" rx="6" fill="${it.A}"/><path d="M9 26l9 6-9 6z" fill="#fff"/><rect x="24" y="29" width="32" height="2.5" rx="1" fill="#fff"/><rect x="24" y="34" width="22" height="2.5" rx="1" fill="#fff" opacity=".7"/>`);
  if (it.text) return svg(`<text x="32" y="40" font-size="15" fill="${it.A}" text-anchor="middle" font-family="Amiri Quran">بِسْمِ ٱللَّهِ</text>`);
  return svg(it.parts.map(p => `<path d="${p.d}" fill="${p.fill === 'none' ? 'none' : c(p.fill)}"${p.stroke ? ` stroke="${c(p.stroke)}" stroke-width="${p.sw || 2}"` : ''}/>`).join(''));
}
