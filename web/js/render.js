// Compositor: draws one frame of the timeline onto a 2D canvas.
// getVisual(clip, srcTime) -> CanvasImageSource | null (video element, VideoFrame or image)
import { st } from './state.js';

export const FONTS = [
  { v: 'Amiri', l: 'Amiri (আরবি)' },
  { v: 'Noto Naskh Arabic', l: 'Noto Naskh (আরবি)' },
  { v: 'Scheherazade New', l: 'Scheherazade (আরবি)' },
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
  const sw = m.w || W, sh = m.h || H;
  const base = c.fit === 'cover' ? Math.max(W / sw, H / sh) : c.fit === 'stretch' ? null : Math.min(W / sw, H / sh);
  const sc = c.scale ?? 1;
  const w = (base ? sw * base : W) * sc, h = (base ? sh * base : H) * sc;
  const cx = W / 2 + (c.x || 0) * W, cy = H / 2 + (c.y || 0) * H;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
export function fxRect(c, W, H) { return { x: c.x * W, y: c.y * H, w: c.w * W, h: c.h * H }; }

const isArabic = s => /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);

export function textLayout(ctx, c, W, H) {
  const scale = H / 720, size = (c.size || 48) * scale;
  ctx.font = `${c.weight || 700} ${size}px "${c.font || 'Hind Siliguri'}", "Noto Naskh Arabic", "Hind Siliguri", sans-serif`;
  const lines = String(c.text || '').split('\n');
  const lh = size * (c.lineH || 1.35);
  const widths = lines.map(l => ctx.measureText(l).width);
  const maxW = Math.max(1, ...widths), pad = c.bg ? size * .35 : 0;
  const cx = (c.x ?? .5) * W, cy = (c.y ?? .5) * H, totalH = lh * lines.length;
  return { size, lines, lh, widths, maxW, pad, cx, cy, totalH, box: { x: cx - maxW / 2 - pad, y: cy - totalH / 2 - pad, w: maxW + pad * 2, h: totalH + pad * 2 } };
}

function drawText(ctx, c, t, W, H) {
  const L = textLayout(ctx, c, W, H), a = fadeAlpha(c, t);
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  ctx.direction = isArabic(c.text || '') ? 'rtl' : 'ltr';
  if (c.bg) { ctx.fillStyle = c.bg; ctx.globalAlpha = a * (c.bgA ?? .5); const r = L.size * .25, b = L.box; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(b.x, b.y, b.w, b.h, r) : ctx.rect(b.x, b.y, b.w, b.h); ctx.fill(); ctx.globalAlpha = a; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (c.shadow) { ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = L.size * .25; ctx.shadowOffsetY = L.size * .06; }
  L.lines.forEach((ln, i) => {
    const y = L.cy - L.totalH / 2 + L.lh * (i + .5);
    if (c.strokeW > 0) { ctx.lineJoin = 'round'; ctx.strokeStyle = c.stroke || '#000'; ctx.lineWidth = c.strokeW * L.size / 24; ctx.strokeText(ln, L.cx, y); }
    ctx.fillStyle = c.color || '#fff'; ctx.fillText(ln, L.cx, y);
  });
  ctx.restore();
}

// ffmpeg-style delogo: interpolate the hidden area from its border pixels.
function delogo(ctx, r, W, H, amt) {
  const x0 = Math.max(1, Math.floor(r.x)), y0 = Math.max(1, Math.floor(r.y));
  const x1 = Math.min(W - 2, Math.ceil(r.x + r.w)), y1 = Math.min(H - 2, Math.ceil(r.y + r.h));
  const w = x1 - x0 + 1, h = y1 - y0 + 1; if (w < 2 || h < 2) return;
  const img = ctx.getImageData(x0 - 1, y0 - 1, w + 2, h + 2), d = img.data, S = w + 2;
  const px = (x, y, k) => d[(y * S + x) * 4 + k];
  const out = new Uint8ClampedArray(d);
  for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) {
    const wl = 1 / x, wr = 1 / (w + 1 - x), wt = 1 / y, wb = 1 / (h + 1 - y), sum = wl + wr + wt + wb, i = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) {
      out[i + k] = (px(0, y, k) * wl + px(w + 1, y, k) * wr + px(x, 0, k) * wt + px(x, h + 1, k) * wb) / sum;
    }
  }
  img.data.set(out); ctx.putImageData(img, x0 - 1, y0 - 1);
  // soften the patch so it blends with moving video
  const b = Math.max(0, (amt ?? 50) / 100 * 8);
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
  else if (c.fx === 'delogo') delogo(ctx, r, W, H, c.amt);
  else if (c.fx === 'box') { ctx.globalAlpha = a * (c.amt ?? 100) / 100; ctx.fillStyle = c.color || '#000'; ctx.fillRect(r.x, r.y, r.w, r.h); }
  ctx.restore();
}

export function drawFrame(ctx, t, getVisual) {
  const { w: W, h: H } = st.p;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = st.p.bg || '#000'; ctx.fillRect(0, 0, W, H);
  const tracks = st.p.tracks;
  for (let i = tracks.length - 1; i >= 0; i--) {
    const tr = tracks[i]; if (tr.hidden || tr.kind === 'audio') continue;
    for (const c of tr.clips) {
      if (!activeAt(c, t)) continue;
      if (tr.kind === 'video') {
        const src = getVisual(c, (c.in || 0) + (t - c.start)); if (!src) continue;
        const r = visualRect(c, W, H); if (!r) continue;
        ctx.globalAlpha = (c.opacity ?? 1) * fadeAlpha(c, t);
        try { ctx.drawImage(src, r.x, r.y, r.w, r.h); } catch (e) { }
        ctx.globalAlpha = 1;
      } else if (tr.kind === 'text') drawText(ctx, c, t, W, H);
      else if (tr.kind === 'fx') applyFx(ctx, c, t, W, H);
    }
  }
  ctx.restore();
}
