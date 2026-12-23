// Compositor: draws one frame of the timeline onto a 2D canvas.
// getVisual(clip, srcTime) -> CanvasImageSource | null (video element, VideoFrame or image)
import { drawGfx } from './gfx.js';
import { trPairs, srcTime } from './trans.js';
import { st } from './state.js';

export const FONTS = [
  { v: 'Amiri Quran', l: 'Amiri Quran (কুরআনের লেখা)' },
  { v: 'Amiri', l: 'Amiri (আরবি)' },
  { v: 'Noto Naskh Arabic', l: 'Noto Naskh (আরবি)' },
  { v: 'Scheherazade New', l: 'Scheherazade (আরবি)' },
  { v: 'Kalpurush', l: 'কালপুরুষ (বাংলা)' },
  { v: 'Hind Siliguri', l: 'Hind Siliguri (বাংলা)' },
  { v: 'Noto Serif Bengali', l: 'Noto Serif (বাংলা)' },
  { v: 'Inter', l: 'Inter (ইংরেজি)' },
];
export const FX_NAMES = { blur: 'ব্লার', delogo: 'ওয়াটারমার্ক মুছুন', pixelate: 'পিক্সেলেট', box: 'রঙিন বক্স' };

let tmp = null;
const tmpCanvas = (w, h) => { if (!tmp) tmp = document.createElement('canvas'); if (tmp.width !== w || tmp.height !== h) { tmp.width = w; tmp.height = h; } return tmp; };

export function fadeAlpha(c, t) {
  const u = t - c.start, fi = c.fadeIn || 0, fo = c.fadeOut || 0;
  return Math.max(0, Math.min(1, fi > 0 ? u / fi : 1, fo > 0 ? (c.dur - u) / fo : 1));
}
export const activeAt = (c, t) => t >= c.start && t < c.start + c.dur;

// Where a visual clip lands on the canvas (also used for on-canvas handles)
export function visualRect(c, W, H) {
  const m = st.p.media[c.media]; if (!m) return null;
  const k = c.crop || {}, sw = (m.w || W) * (1 - (k.l || 0) - (k.r || 0)), sh = (m.h || H) * (1 - (k.t || 0) - (k.b || 0));
  const base = c.fit === 'cover' ? Math.max(W / sw, H / sh) : c.fit === 'stretch' ? null : Math.min(W / sw, H / sh);
  const sc = c.scale ?? 1;
  const w = (base ? sw * base : W) * sc, h = (base ? sh * base : H) * sc;
  const cx = W / 2 + (c.x || 0) * W, cy = H / 2 + (c.y || 0) * H;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
export function fxRect(c, W, H) { return { x: c.x * W, y: c.y * H, w: c.w * W, h: c.h * H }; }

import { kfAt } from './kf.js';
import { wordTimes } from './words.js';
const isArabic = s => /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);

export function textLayout(ctx, c, W, H) {
  const scale = H / 720, size = (c.size || 48) * scale;
  ctx.font = `${c.weight || 700} ${size}px "${c.font || 'Kalpurush'}", "Noto Naskh Arabic", "Kalpurush", sans-serif`;
  const lines = String(c.text || '').split('\n');
  const lh = size * (c.lineH || 1.35);
  const widths = lines.map(l => ctx.measureText(l).width);
  const maxW = Math.max(1, ...widths), pad = c.bg ? size * .35 : 0;
  const cx = (c.x ?? .5) * W, cy = (c.y ?? .5) * H, totalH = lh * lines.length;
  return { size, lines, lh, widths, maxW, pad, cx, cy, totalH, box: { x: cx - maxW / 2 - pad, y: cy - totalH / 2 - pad, w: maxW + pad * 2, h: totalH + pad * 2 } };
}

function drawText(ctx, c, t, W, H) {
  const L = textLayout(ctx, c, W, H), a = fadeAlpha(c, t) * (c.opacity ?? 1);
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const rtl = isArabic(c.text || ''); ctx.direction = rtl ? 'rtl' : 'ltr';
  if (c.bg) { ctx.fillStyle = c.bg; ctx.globalAlpha = a * (c.bgA ?? .5); const r = L.size * .25, b = L.box; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(b.x, b.y, b.w, b.h, r) : ctx.rect(b.x, b.y, b.w, b.h); ctx.fill(); ctx.globalAlpha = a; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const shadow = () => { if (c.shadow) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = L.size * .25; ctx.shadowOffsetY = L.size * .06; } };
  shadow();
  const put = (str, x, y, col) => {
    if (c.strokeW > 0) { ctx.lineJoin = 'round'; ctx.strokeStyle = c.stroke || '#000'; ctx.lineWidth = c.strokeW * L.size / 24; ctx.strokeText(str, x, y); }
    ctx.fillStyle = col; ctx.fillText(str, x, y);
  };
  if (!c.hl) { L.lines.forEach((ln, i) => put(ln, L.cx, L.cy - L.totalH / 2 + L.lh * (i + .5), c.color || '#fff')); ctx.restore(); return; }
  // word by word: 'color' = the spoken word lights up, 'sweep' = karaoke fill, 'build' = words appear
  const wt = wordTimes(c), hc = c.hlColor || '#f2c14e', sp = ctx.measureText(' ').width; let wi = 0;
  L.lines.forEach((ln, i) => {
    const y = L.cy - L.totalH / 2 + L.lh * (i + .5), ws = ln.split(/\s+/).filter(Boolean), wd = ws.map(w => ctx.measureText(w).width);
    const tot = wd.reduce((x, v) => x + v, 0) + sp * Math.max(0, ws.length - 1);
    let x = rtl ? L.cx + tot / 2 : L.cx - tot / 2;
    ctx.textAlign = rtl ? 'right' : 'left';
    ws.forEach((w, j) => {
      const T = wt[wi++] || { s: 0, e: 0 }, now = t >= T.s && t < T.e, past = t >= T.e;
      let col = c.color || '#fff', al = 1;
      if (c.hl === 'color') col = now ? hc : col;
      else if (c.hl === 'sweep') col = now || past ? hc : col;
      else if (c.hl === 'build') { al = t < T.s ? 0 : Math.min(1, (t - T.s) / .18); col = now ? hc : col; }
      if (al > 0) {
        if (now && c.hlBox) { ctx.save(); ctx.shadowColor = 'transparent'; ctx.globalAlpha = a * .85; ctx.fillStyle = c.hlBoxColor || 'rgba(0,0,0,.55)'; const bx = rtl ? x - wd[j] : x, pd = L.size * .14; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx - pd, y - L.size * .62, wd[j] + pd * 2, L.size * 1.24, L.size * .2) : ctx.rect(bx - pd, y - L.size * .62, wd[j] + pd * 2, L.size * 1.24); ctx.fill(); ctx.restore(); shadow(); }
        ctx.globalAlpha = a * al; put(w, x, y, col);
      }
      x += (rtl ? -1 : 1) * (wd[j] + sp);
    });
  });
  ctx.restore();
}

// Watermark removal.
// Learned mode: the watermark's transparency was measured from many frames (wmlearn.js), so it is
// subtracted exactly and the picture underneath stays sharp. Otherwise: ffmpeg-style interpolation
// of the whole box from its border pixels, softened by "smoothness".
export function wmBox(c, W, H) {
  const r = fxRect(c, W, H);
  const x0 = Math.max(1, Math.floor(r.x)), y0 = Math.max(1, Math.floor(r.y));
  const x1 = Math.min(W - 2, Math.ceil(r.x + r.w)), y1 = Math.min(H - 2, Math.ceil(r.y + r.h));
  const w = x1 - x0 + 1, h = y1 - y0 + 1; return w < 2 || h < 2 ? null : { x0, y0, w, h };
}
const wmCache = new Map();
function wmMask(m) {
  let a = wmCache.get(m.m); if (a) return a;
  a = new Uint8Array(m.w * m.h); let i = 0, v = 0; for (const n of m.m.split(',')) { a.fill(v, i, i + +n); i += +n; v ^= 1; }
  if (wmCache.size > 20) wmCache.clear(); wmCache.set(m.m, a); return a;
}
// smooth hole filling: average down a pyramid using only known pixels, then fill back up
export function pullPush(src, hole, W, H) {
  const lv = []; let w = W, h = H, c = new Float32Array(W * H * 3), a = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) if (!hole[i]) { a[i] = 1; c[i * 3] = src[i * 4]; c[i * 3 + 1] = src[i * 4 + 1]; c[i * 3 + 2] = src[i * 4 + 2]; }
  lv.push({ w, h, c, a });
  while (w > 1 || h > 1) {
    const nw = Math.max(1, (w + 1) >> 1), nh = Math.max(1, (h + 1) >> 1), nc = new Float32Array(nw * nh * 3), na = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let s0 = 0, s1 = 0, s2 = 0, sa = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const xx = 2 * x + dx, yy = 2 * y + dy; if (xx >= w || yy >= h) continue; const j = yy * w + xx, wa = a[j]; s0 += c[j * 3] * wa; s1 += c[j * 3 + 1] * wa; s2 += c[j * 3 + 2] * wa; sa += wa; }
      const k = y * nw + x; if (sa > 0) { nc[k * 3] = s0 / sa; nc[k * 3 + 1] = s1 / sa; nc[k * 3 + 2] = s2 / sa; } na[k] = Math.min(1, sa);
    }
    w = nw; h = nh; c = nc; a = na; lv.push({ w, h, c, a });
  }
  for (let l = lv.length - 2; l >= 0; l--) {
    const L = lv[l], U = lv[l + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const j = y * L.w + x, al = L.a[j]; if (al >= 1) continue;
      // bilinear sample of the coarser level
      const fx = Math.min(U.w - 1, Math.max(0, (x - .5) / 2)), fy = Math.min(U.h - 1, Math.max(0, (y - .5) / 2));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(U.w - 1, x0 + 1), y1 = Math.min(U.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let k = 0; k < 3; k++) {
        const v = (U.c[(y0 * U.w + x0) * 3 + k] * (1 - tx) + U.c[(y0 * U.w + x1) * 3 + k] * tx) * (1 - ty) + (U.c[(y1 * U.w + x0) * 3 + k] * (1 - tx) + U.c[(y1 * U.w + x1) * 3 + k] * tx) * ty;
        L.c[j * 3 + k] = L.c[j * 3 + k] * al + v * (1 - al);
      }
      L.a[j] = 1;
    }
  }
  return lv[0].c;
}
function wmOverlay(m) {
  const key = 'o' + m.s.slice(0, 64) + m.b.slice(-64) + m.b.length; let o = wmCache.get(key); if (o) return o;
  const dec = t => { const z = atob(t), u = new Uint8Array(z.length); for (let i = 0; i < z.length; i++) u[i] = z.charCodeAt(i); return u; };
  o = { s: dec(m.s), b: dec(m.b) }; wmCache.set(key, o); return o;
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const grain = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
export const wmValid = (c, W, H) => { const m = c.wm, B = wmBox(c, W, H); return !!(m && m.m && B && m.W === W && m.H === H && m.x0 === B.x0 && m.y0 === B.y0 && m.w === B.w && m.h === B.h); };
function delogo(ctx, c, W, H) {
  const B = wmBox(c, W, H); if (!B) return; const { x0, y0, w, h } = B;
  const img = ctx.getImageData(x0 - 1, y0 - 1, w + 2, h + 2), d = img.data, S = w + 2;
  if (c.mode !== 'classic' && wmValid(c, W, H)) {
    // rebuild only the measured letter strokes: each pixel is interpolated from the nearest
    // clean pixels to its left, right, top and bottom (weighted by closeness)
    const M = wmMask(c.wm), N = S * (h + 2), hole = new Uint8Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (M[y * w + x]) hole[(y + 1) * S + x + 1] = 1;
    const src = new Uint8ClampedArray(d), OV = c.wm.s ? wmOverlay(c.wm) : null, trust = new Float32Array(N);
    const fill = pullPush(src, hole, S, h + 2);
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
      const i = y * S + x; if (!hole[i]) continue;
      const p0 = fill[i * 3], p1 = fill[i * 3 + 1], p2 = fill[i * 3 + 2];
      let o0 = p0, o1 = p1, o2 = p2;
      if (OV) { // undo the overlay measured for this pixel: background = (observed - b) / s
        const j = (y - 1) * w + (x - 1), sl = OV.s[j] / 200, q = i * 4;
        const r0 = (src[q] - (OV.b[j * 3] * 2 - 255)) / sl, r1 = (src[q + 1] - (OV.b[j * 3 + 1] * 2 - 255)) / sl, r2 = (src[q + 2] - (OV.b[j * 3 + 2] * 2 - 255)) / sl;
        const diff = (Math.abs(r0 - p0) + Math.abs(r1 - p1) + Math.abs(r2 - p2)) / 3;
        const t = Math.max(0, Math.min(1, (sl - .35) / .25)) * Math.max(0, Math.min(1, 1 - (diff - 90) / 60));
        o0 = p0 + (r0 - p0) * t; o1 = p1 + (r1 - p1) * t; o2 = p2 + (r2 - p2) * t; trust[i] = t;
      }
      d[i * 4] = o0; d[i * 4 + 1] = o1; d[i * 4 + 2] = o2;
    }
    const passes = 1 + Math.round((c.amt ?? 20) / 100 * 5);
    for (let p = 0; p < passes; p++) for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
      const i = y * S + x; if (!hole[i] || trust[i] > .6) continue;
      for (let k = 0; k < 3; k++) d[i * 4 + k] = (d[i * 4 + k] * 2 + d[(i - 1) * 4 + k] + d[(i + 1) * 4 + k] + d[(i - S) * 4 + k] + d[(i + S) * 4 + k]) / 6;
    }
    for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) { const i = y * S + x; if (!hole[i] || trust[i] > .6) continue; const n = (grain(x0 + x, y0 + y) - .5) * 6 * (1 - trust[i]); for (let k = 0; k < 3; k++) d[i * 4 + k] += n; }
    ctx.putImageData(img, x0 - 1, y0 - 1); return;
  }
  const px = (x, y, k) => d[(y * S + x) * 4 + k], out = new Uint8ClampedArray(d);
  for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
    const wl = 1 / x, wr = 1 / (w + 1 - x), wt = 1 / y, wb = 1 / (h + 1 - y), sum = wl + wr + wt + wb, i = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) out[i + k] = (px(0, y, k) * wl + px(w + 1, y, k) * wr + px(x, 0, k) * wt + px(x, h + 1, k) * wb) / sum;
  }
  img.data.set(out); ctx.putImageData(img, x0 - 1, y0 - 1);
  const b = Math.max(0, (c.amt ?? 50) / 100 * 8);
  if (b > .5) blurRegion(ctx, { x: x0, y: y0, w, h }, W, H, b);
}
function blurRegion(ctx, r, W, H, px) {
  const pad = Math.ceil(px * 2), sx = Math.max(0, Math.floor(r.x - pad)), sy = Math.max(0, Math.floor(r.y - pad));
  const sw = Math.min(W, Math.ceil(r.x + r.w + pad)) - sx, sh = Math.min(H, Math.ceil(r.y + r.h + pad)) - sy; if (sw < 1 || sh < 1) return;
  const tc = tmpCanvas(sw, sh), tx = tc.getContext('2d'); tx.clearRect(0, 0, sw, sh); tx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip(); ctx.filter = `blur(${px}px)`; ctx.drawImage(tc, sx, sy); ctx.restore();
}
function pixelate(ctx, r, W, H, amt) {
  const cell = Math.max(2, Math.round(4 + (amt ?? 50) / 100 * 36) * H / 720);
  const w = Math.max(1, Math.round(r.w / cell)), h = Math.max(1, Math.round(r.h / cell));
  const tc = tmpCanvas(w, h), tx = tc.getContext('2d'); tx.imageSmoothingEnabled = true; tx.drawImage(ctx.canvas, r.x, r.y, r.w, r.h, 0, 0, w, h);
  ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(tc, 0, 0, w, h, r.x, r.y, r.w, r.h); ctx.restore();
}
function applyFx(ctx, c, t, W, H) {
  const r = fxRect(c, W, H); if (r.w < 1 || r.h < 1) return;
  const a = fadeAlpha(c, t); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = 1;
  if (c.fx === 'blur') blurRegion(ctx, r, W, H, Math.max(1, (c.amt ?? 50) / 100 * 40 * H / 720));
  else if (c.fx === 'pixelate') pixelate(ctx, r, W, H, c.amt);
  else if (c.fx === 'delogo') delogo(ctx, c, W, H);
  else if (c.fx === 'box') { ctx.globalAlpha = a * (c.amt ?? 100) / 100; ctx.fillStyle = c.color || '#000'; ctx.fillRect(r.x, r.y, r.w, r.h); }
  ctx.restore();
}

// colour looks: named presets plus fine sliders (brightness, contrast, saturation, warmth)
export const LOOKS = {
  none: { l: 'কোনোটা নয়', f: '' },
  vivid: { l: 'উজ্জ্বল রঙিন', f: 'saturate(1.35) contrast(1.08)' },
  warm: { l: 'উষ্ণ (সোনালি)', f: 'sepia(.25) saturate(1.2) brightness(1.03)' },
  cool: { l: 'শীতল (নীলাভ)', f: 'hue-rotate(-12deg) saturate(.95) brightness(1.02)' },
  cinema: { l: 'সিনেমাটিক', f: 'contrast(1.18) saturate(.85) brightness(.95)' },
  fade: { l: 'নরম ফিকে', f: 'contrast(.85) brightness(1.08) saturate(.8)' },
  night: { l: 'রাতের আবহ', f: 'brightness(.8) contrast(1.15) saturate(.7) hue-rotate(-8deg)' },
  bw: { l: 'সাদাকালো', f: 'grayscale(1) contrast(1.1)' },
  vintage: { l: 'পুরনো দিনের', f: 'sepia(.55) contrast(.95) brightness(1.02) saturate(.9)' },
};
export function lookFilter(c) {
  const a = [];
  if (c.look && LOOKS[c.look]) a.push(LOOKS[c.look].f);
  if (c.bri) a.push(`brightness(${1 + c.bri / 100})`);
  if (c.con) a.push(`contrast(${1 + c.con / 100})`);
  if (c.sat) a.push(`saturate(${1 + c.sat / 100})`);
  if (c.warm > 0) a.push(`sepia(${c.warm / 200}) saturate(${1 + c.warm / 250})`);
  if (c.warm < 0) a.push(`hue-rotate(${c.warm / 6}deg)`);
  return a.filter(Boolean).join(' ');
}
function drawVid(ctx, c, t, gv, W, H, o = {}) {
  c = kfAt(c, t);
  const src = gv(c, srcTime(c, t)); if (!src) return;
  const r = visualRect(c, W, H); if (!r) return;
  const tt = Math.max(c.start, Math.min(c.start + c.dur - 1e-3, t));
  ctx.save();
  if (o.clip) { ctx.beginPath(); ctx.rect(...o.clip); ctx.clip(); }
  if (o.circle !== undefined) { ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.max(.1, o.circle), 0, Math.PI * 2); ctx.clip(); }
  if (o.dx || o.dy) ctx.translate(o.dx || 0, o.dy || 0);
  if (o.scale || o.rot) { ctx.translate(W / 2, H / 2); if (o.rot) ctx.rotate(o.rot); if (o.scale) ctx.scale(o.scale, o.scale); ctx.translate(-W / 2, -H / 2); }
  const lf = lookFilter(c); if (o.filter || lf) ctx.filter = [lf, o.filter].filter(Boolean).join(' ');
  ctx.globalAlpha = (c.opacity ?? 1) * fadeAlpha(c, tt) * (o.alpha ?? 1);
  try {
    const k = c.crop || {}, iw = src.videoWidth || src.displayWidth || src.naturalWidth || src.width, ih = src.videoHeight || src.displayHeight || src.naturalHeight || src.height;
    if (c.fit === 'blur') { // fill the empty bars with a blurred, darker copy of the same picture
      const s = Math.max(W / iw, H / ih) * 1.08, f0 = ctx.filter;
      ctx.filter = [f0 !== 'none' ? f0 : '', `blur(${Math.round(26 * H / 720)}px) brightness(.62) saturate(1.15)`].filter(Boolean).join(' ');
      ctx.drawImage(src, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s); ctx.filter = f0;
    }
    const sx = iw * (k.l || 0), sy = ih * (k.t || 0), sw = iw * (1 - (k.l || 0) - (k.r || 0)), sh = ih * (1 - (k.t || 0) - (k.b || 0));
    const img = c.key && c.key.on !== false ? chromaKey(src, sx, sy, sw, sh, r.w, r.h, c.key) : null;
    const frame = (c.round > 0 || c.border > 0 || c.pipShadow > 0) && !img;
    const rad = Math.min(r.w, r.h) * (c.round || 0) / 200;
    const path = () => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(r.x, r.y, r.w, r.h, rad) : ctx.rect(r.x, r.y, r.w, r.h); };
    if (frame && c.pipShadow > 0) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = c.pipShadow * H / 720; ctx.shadowOffsetY = c.pipShadow * H / 2400; ctx.fillStyle = '#000'; path(); ctx.fill(); ctx.restore(); }
    if (frame && rad > 0) { ctx.save(); path(); ctx.clip(); }
    if (img) ctx.drawImage(img, r.x, r.y, r.w, r.h);
    else ctx.drawImage(src, sx, sy, sw, sh, r.x, r.y, r.w, r.h);
    if (frame && rad > 0) ctx.restore();
    if (frame && c.border > 0) { ctx.save(); ctx.filter = 'none'; ctx.lineWidth = c.border * H / 720; ctx.strokeStyle = c.borderColor || '#ffffff'; path(); ctx.stroke(); ctx.restore(); }
  } catch (e) { }
  ctx.restore();
}

// Green/blue screen: pixels close to the key colour (measured on colour only, not brightness)
// become transparent; soft edges fade; "spill" removes the coloured glow left on the person.
let keyCv = null, keyG = null;
function rgb2cbcr(r, g, b) { return [128 - .168736 * r - .331264 * g + .5 * b, 128 + .5 * r - .418688 * g - .081312 * b]; }
export function hexRgb(h) { const n = parseInt(String(h || '#00ff00').slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
export function chromaKey(src, sx, sy, sw, sh, dw, dh, key) {
  const w = Math.max(1, Math.min(1920, Math.round(dw))), h = Math.max(1, Math.round(dh * w / Math.max(1, dw)));
  if (!keyCv) { keyCv = document.createElement('canvas'); keyG = keyCv.getContext('2d', { willReadFrequently: true }); }
  if (keyCv.width !== w || keyCv.height !== h) { keyCv.width = w; keyCv.height = h; }
  keyG.clearRect(0, 0, w, h); keyG.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const im = keyG.getImageData(0, 0, w, h), d = im.data;
  const [kr, kg, kb] = hexRgb(key.color), [kcb, kcr] = rgb2cbcr(kr, kg, kb);
  const t0 = (key.tol ?? 35) * 1.1, t1 = t0 + (key.soft ?? 15) * 1.1 + 1, sp = (key.spill ?? 60) / 100;
  const gScr = kg >= kr && kg >= kb, bScr = !gScr && kb >= kr && kb >= kg;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const cb = 128 - .168736 * r - .331264 * g + .5 * b, cr = 128 + .5 * r - .418688 * g - .081312 * b;
    const dist = Math.hypot(cb - kcb, cr - kcr), a = dist <= t0 ? 0 : dist >= t1 ? 1 : (dist - t0) / (t1 - t0);
    if (a <= 0) { d[i + 3] = 0; continue; }
    if (sp > 0) {
      if (gScr) { const m = Math.max(r, b); if (g > m) d[i + 1] = g - (g - m) * sp; }
      else if (bScr) { const m = Math.max(r, g); if (b > m) d[i + 2] = b - (b - m) * sp; }
    }
    d[i + 3] = d[i + 3] * a;
  }
  keyG.putImageData(im, 0, 0); return keyCv;
}
// the colour of the screen: the commonest strongly coloured shade around the picture's edge
export function guessKey(src) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d', { willReadFrequently: true });
  try { g.drawImage(src, 0, 0, 64, 36); } catch (e) { return null; }
  const d = g.getImageData(0, 0, 64, 36).data, bins = new Map();
  for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
    if (x > 6 && x < 57 && y > 4 && y < 31) continue;
    const i = (y * 64 + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    if (mx < 40 || mx - mn < 40) continue;
    const k = (gg >= r && gg >= b ? 'g' : b >= r ? 'b' : 'r') + Math.round(mx / 64);
    const v = bins.get(k) || [0, 0, 0, 0]; v[0] += r; v[1] += gg; v[2] += b; v[3]++; bins.set(k, v);
  }
  let best = null; for (const v of bins.values()) if (!best || v[3] > best[3]) best = v;
  if (!best || best[3] < 20) return null;
  return '#' + [0, 1, 2].map(j => Math.round(best[j] / best[3]).toString(16).padStart(2, '0')).join('');
}

function drawTransition(ctx, p, t, gv, W, H) {
  const x = Math.max(0, Math.min(1, (t - p.t0) / p.d)), e = x * x * (3 - 2 * x), A = p.a, B = p.b;
  const d = (c, o) => drawVid(ctx, c, t, gv, W, H, o), tri = 1 - Math.abs(e * 2 - 1);
  switch (p.type) {
    case 'black': case 'white':
      d(e < .5 ? A : B); ctx.save(); ctx.globalAlpha = tri; ctx.fillStyle = p.type === 'black' ? '#000' : '#fff'; ctx.fillRect(0, 0, W, H); ctx.restore(); break;
    case 'blur': { const b = tri * 28 * H / 720; d(A, { filter: `blur(${b}px)` }); d(B, { alpha: e, filter: `blur(${b}px)` }); break; }
    case 'zoom': d(A, { scale: 1 + e * .6, alpha: 1 - e * .3 }); d(B, { scale: 1.25 - .25 * e, alpha: e }); break;
    case 'zoomOut': d(A, { scale: 1 - e * .35, alpha: 1 - e * .3 }); d(B, { scale: .8 + .2 * e, alpha: e }); break;
    case 'spin': d(A, { rot: e * Math.PI * .5, scale: 1 - e * .5, alpha: 1 - e }); d(B, { rot: (e - 1) * Math.PI * .5, scale: .5 + e * .5, alpha: e }); break;
    case 'circle': d(A); d(B, { circle: e * Math.hypot(W, H) / 2 }); break;
    case 'wipeL': d(A); d(B, { clip: [0, 0, W * e, H] }); break;
    case 'wipeR': d(A); d(B, { clip: [W * (1 - e), 0, W * e, H] }); break;
    case 'wipeU': d(A); d(B, { clip: [0, H * (1 - e), W, H * e] }); break;
    case 'wipeD': d(A); d(B, { clip: [0, 0, W, H * e] }); break;
    case 'slideL': d(A, { dx: -W * e }); d(B, { dx: W * (1 - e) }); break;
    case 'slideR': d(A, { dx: W * e }); d(B, { dx: -W * (1 - e) }); break;
    case 'slideU': d(A, { dy: -H * e }); d(B, { dy: H * (1 - e) }); break;
    case 'slideD': d(A, { dy: H * e }); d(B, { dy: -H * (1 - e) }); break;
    default: d(A); d(B, { alpha: e }); // fade
  }
}
export function drawFrame(ctx, t, getVisual) {
  const { w: W, h: H } = st.p;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = st.p.bg || '#000'; ctx.fillRect(0, 0, W, H);
  const tracks = st.p.tracks;
  for (let i = tracks.length - 1; i >= 0; i--) {
    const tr = tracks[i]; if (tr.hidden || tr.kind === 'audio') continue;
    const busy = new Set();
    if (tr.kind === 'video') for (const p of trPairs(tr)) if (t >= p.t0 && t < p.t1) { drawTransition(ctx, p, t, getVisual, W, H); busy.add(p.a.id); busy.add(p.b.id); }
    for (const c of tr.clips) {
      if (!activeAt(c, t)) continue;
      if (tr.kind === 'video') {
        if (busy.has(c.id)) continue;
        drawVid(ctx, c, t, getVisual, W, H);
      } else if (tr.kind === 'text') drawText(ctx, kfAt(c, t), t, W, H);
      else if (tr.kind === 'fx') applyFx(ctx, c, t, W, H);
      else if (tr.kind === 'gfx') drawGfx(ctx, kfAt(c, t), t, W, H);
    }
  }
  ctx.restore();
}
