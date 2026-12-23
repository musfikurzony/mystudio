// YouTube thumbnail maker: a frame from the video as background, then one of a few layouts with a
// big title, a second line and an optional Arabic line. Drawn on its own canvas at 1280×720 (or the
// chosen size) and saved as JPG under YouTube's 2 MB limit, or as PNG.

export const THUMB_TPL = {
  bold: { l: 'বড় শিরোনাম', d: 'বামে বড় লেখা, পাশে গাঢ় ছায়া' },
  center: { l: 'মাঝখানে আয়াত', d: 'উপরে আরবি, মাঝে শিরোনাম' },
  banner: { l: 'নিচে ব্যানার', d: 'নিচে রঙিন পট্টিতে লেখা' },
  frame: { l: 'সোনালি ফ্রেম', d: 'চারপাশে নকশা করা ফ্রেম' },
  split: { l: 'অর্ধেক রঙ', d: 'একপাশে রঙিন প্যানেলে লেখা' },
};
export const THUMB_SIZES = [['1280x720', 'ইউটিউব ভিডিও (১২৮০×৭২০)'], ['1080x1920', 'শর্টস / রিলস (১০৮০×১৯২০)'], ['1080x1080', 'বর্গাকার পোস্ট (১০৮০×১০৮০)']];

export function thumbDefaults(p) {
  return { size: '1280x720', tpl: 'bold', t: null, title: p.name && p.name !== 'নতুন প্রজেক্ট' ? p.name : 'সূরা আল-মু’মিনূন', sub: 'হৃদয় ছোঁয়া তেলাওয়াত', ar: '',
    color: '#ffffff', accent: '#f2c14e', dark: 65, bright: 105, sat: 115, vign: 50, titleSize: 100, layers: false, badge: '' };
}

const BN = s => String(s).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
// break text into lines that fit maxW, shrinking the font until it fits in maxLines
function fit(ctx, text, font, size, maxW, maxLines, minSize) {
  const paras = String(text || '').split('\n');
  for (let s = size; s >= minSize; s = Math.floor(s * .92)) {
    ctx.font = font(s); const lines = [];
    for (const p of paras) {
      let cur = '';
      for (const w of p.split(/\s+/).filter(Boolean)) {
        const t = cur ? cur + ' ' + w : w;
        if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
      }
      lines.push(cur);
    }
    if (lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= maxW)) return { lines, size: s };
    if (s === minSize) return { lines: lines.slice(0, maxLines), size: s };
  }
  ctx.font = font(minSize); return { lines: paras.slice(0, maxLines), size: minSize };
}
function strokeText(ctx, text, x, y, fill, sw, maxW) {
  ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  if (sw) { ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.lineWidth = sw; ctx.strokeText(text, x, y, maxW); }
  ctx.fillStyle = fill; ctx.fillText(text, x, y, maxW);
}
function cover(ctx, img, x, y, w, h) {
  const iw = img.width, ih = img.height, k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}
function octagram(ctx, cx, cy, r) {
  ctx.beginPath(); for (let i = 0; i < 16; i++) { const rr = i % 2 ? r * .78 : r, a = -Math.PI / 2 + i * Math.PI / 8; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } ctx.closePath();
}

export function drawThumb(ctx, o, bg) {
  const [W, H] = o.size.split('x').map(Number), S = Math.min(W, H) / 720, tall = H > W;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = 'none'; ctx.globalAlpha = 1;
  ctx.fillStyle = '#14101e'; ctx.fillRect(0, 0, W, H);
  const split = o.tpl === 'split', panelW = split ? (tall ? W : W * .46) : 0, panelH = split && tall ? H * .42 : H;
  if (bg) {
    ctx.filter = `brightness(${o.bright}%) saturate(${o.sat}%) contrast(108%)`;
    if (split && !tall) cover(ctx, bg, panelW, 0, W - panelW, H);
    else if (split && tall) cover(ctx, bg, 0, panelH, W, H - panelH);
    else cover(ctx, bg, 0, 0, W, H);
    ctx.filter = 'none';
  }
  const d = o.dark / 100;
  // darkening that keeps the face of the picture and makes room for the text
  let g;
  if (o.tpl === 'bold') { g = tall ? ctx.createLinearGradient(0, H, 0, 0) : ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, `rgba(0,0,0,${.85 * d})`); g.addColorStop(.55, `rgba(0,0,0,${.45 * d})`); g.addColorStop(1, 'rgba(0,0,0,0)'); }
  else if (o.tpl === 'banner') { g = ctx.createLinearGradient(0, H, 0, 0); g.addColorStop(0, `rgba(0,0,0,${.8 * d})`); g.addColorStop(.5, `rgba(0,0,0,${.2 * d})`); g.addColorStop(1, 'rgba(0,0,0,0)'); }
  else if (!split) { g = `rgba(0,0,0,${.55 * d})`; }
  if (g) { ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  if (o.vign) {
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .6);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${.75 * o.vign / 100})`); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }
  const ts = o.titleSize / 100, K = (s) => `700 ${s}px Kalpurush`, KR = (s) => `400 ${s}px Kalpurush`, AR = (s) => `${s}px "Amiri Quran"`;
  ctx.textBaseline = 'middle'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14 * S; ctx.shadowOffsetY = 4 * S;
  const pad = 56 * S;
  const pill = (text, x, y, align, size) => { // the second line on a coloured pill
    ctx.font = K(size); const w = Math.min(ctx.measureText(text).width, W - 2 * pad) + size * 1.1, h = size * 1.55;
    const x0 = align === 'center' ? x - w / 2 : x; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)';
    ctx.fillStyle = o.accent; ctx.beginPath(); ctx.roundRect(x0, y - h / 2, w, h, h * .28); ctx.fill(); ctx.restore();
    ctx.save(); ctx.shadowColor = 'transparent'; ctx.textAlign = 'center'; ctx.fillStyle = '#16121f'; ctx.fillText(text, x0 + w / 2, y + size * .05, w - size * 1.1); ctx.restore(); return h;
  };
  // the Arabic line: measured first so the layouts can leave room for it
  const arFit = maxW => o.ar ? fit(ctx, o.ar, AR, 60 * S, maxW, 2, 28 * S) : null;
  const arH = f => f ? f.lines.length * f.size * 1.55 + 10 * S : 0;
  const arDraw = (f, x, y, maxW, align) => {
    if (!f) return; ctx.font = AR(f.size); ctx.textAlign = align; ctx.direction = 'rtl';
    f.lines.forEach((l, i) => strokeText(ctx, l, x, y + i * f.size * 1.55 + f.size * .78, o.accent, 0, maxW)); ctx.direction = 'ltr';
  };
  if (o.tpl === 'bold' || o.tpl === 'split') {
    const x = split && !tall ? pad * .9 : pad, maxW = split ? (tall ? W - 2 * pad : panelW - 1.8 * pad) : (tall ? W - 2 * pad : W * .62);
    if (split) { ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillStyle = o.accent === '#f2c14e' ? '#1d4f4a' : '#14101e'; ctx.fillRect(0, 0, panelW, panelH); ctx.fillStyle = o.accent; if (tall) ctx.fillRect(0, panelH - 10 * S, W, 10 * S); else ctx.fillRect(panelW - 10 * S, 0, 10 * S, H); ctx.restore(); }
    const T = fit(ctx, o.title, K, 120 * S * ts, maxW, 3, 40 * S), lh = T.size * 1.18, A = arFit(maxW), ah = arH(A);
    const subH = o.sub ? 80 * S : 0, total = ah + T.lines.length * lh + subH;
    let y = Math.max(pad * .6, (split && tall ? panelH : H) / 2 - total / 2 + (tall && !split ? H * .18 : 0));
    if (A) { arDraw(A, x, y, maxW, 'left'); y += ah; }
    ctx.textAlign = 'left'; ctx.font = K(T.size);
    T.lines.forEach((l, i) => strokeText(ctx, l, x, y + i * lh + lh / 2, o.color, split ? 0 : T.size * .12, maxW));
    y += T.lines.length * lh;
    if (o.sub) pill(o.sub, x, y + 40 * S, 'left', 36 * S);
  } else if (o.tpl === 'center' || o.tpl === 'frame') {
    if (o.tpl === 'frame') {
      ctx.save(); ctx.shadowColor = 'transparent'; ctx.strokeStyle = o.accent; ctx.lineWidth = 8 * S; const m = 28 * S;
      ctx.strokeRect(m, m, W - 2 * m, H - 2 * m); ctx.lineWidth = 2.5 * S; ctx.strokeRect(m + 16 * S, m + 16 * S, W - 2 * m - 32 * S, H - 2 * m - 32 * S);
      for (const [cx, cy] of [[m, m], [W - m, m], [m, H - m], [W - m, H - m]]) { octagram(ctx, cx, cy, 30 * S); ctx.fillStyle = '#14101e'; ctx.fill(); ctx.lineWidth = 4 * S; ctx.stroke(); }
      ctx.restore();
    }
    const maxW = W - 4 * pad, T = fit(ctx, o.title, K, 116 * S * ts, maxW, 3, 40 * S), lh = T.size * 1.18;
    const A = arFit(maxW), ah = arH(A), subH = o.sub ? 90 * S : 0, total = ah + T.lines.length * lh + subH; let y = H / 2 - total / 2;
    if (A) { arDraw(A, W / 2, y, maxW, 'center'); y += ah; }
    ctx.textAlign = 'center'; ctx.font = K(T.size);
    T.lines.forEach((l, i) => strokeText(ctx, l, W / 2, y + i * lh + lh / 2, o.color, T.size * .1, maxW)); y += T.lines.length * lh;
    if (o.sub) pill(o.sub, W / 2, y + 44 * S, 'center', 36 * S);
  } else if (o.tpl === 'banner') {
    const bh = (o.sub ? 210 : 170) * S * Math.max(.8, ts), by = H - bh - (tall ? H * .12 : 40 * S), bx = tall ? 30 * S : 40 * S, bw = W - 2 * bx;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.fillStyle = 'rgba(20,16,30,.86)'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18 * S); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.fillStyle = o.accent; ctx.beginPath(); ctx.roundRect(bx, by, 14 * S, bh, [18 * S, 0, 0, 18 * S]); ctx.fill(); ctx.restore();
    { const A = arFit(W - 2 * pad); if (A) arDraw(A, W / 2, by - arH(A) - 6 * S, W - 2 * pad, 'center'); }
    const maxW = bw - 80 * S, T = fit(ctx, o.title, K, 92 * S * ts, maxW, 2, 36 * S), lh = T.size * 1.15;
    const tot = T.lines.length * lh + (o.sub ? 54 * S : 0); let y = by + bh / 2 - tot / 2;
    ctx.textAlign = 'left'; ctx.font = K(T.size); T.lines.forEach((l, i) => strokeText(ctx, l, bx + 44 * S, y + i * lh + lh / 2, o.color, 0, maxW)); y += T.lines.length * lh;
    if (o.sub) { ctx.font = KR(38 * S); ctx.fillStyle = o.accent; ctx.fillText(o.sub, bx + 44 * S, y + 28 * S, maxW); }
  }
  if (o.badge) { // a corner badge, e.g. "নতুন" or a part number
    ctx.font = K(40 * S); const w = ctx.measureText(o.badge).width + 50 * S, h = 66 * S, x = W - w - 34 * S, y = 34 * S;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.fillStyle = '#e63946'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 12 * S); ctx.fill(); ctx.restore();
    ctx.textAlign = 'center'; ctx.shadowColor = 'transparent'; ctx.fillStyle = '#fff'; ctx.fillText(o.badge, x + w / 2, y + h / 2 + 2 * S);
  }
  ctx.restore();
  return { W, H };
}
// sharpness (edge energy) and how well exposed a small canvas is; higher is better
export function frameScore(c) {
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let edge = 0, sum = 0, n = 0;
  for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
    const i = (y * w + x) * 4, L = (j) => d[j] * .3 + d[j + 1] * .59 + d[j + 2] * .11, l = L(i);
    edge += Math.abs(4 * l - L(i - 4) - L(i + 4) - L(i - w * 4) - L(i + w * 4)); sum += l; n++;
  }
  const mean = sum / n; return edge / n * (1 - Math.abs(mean - 120) / 160);
}
export async function thumbBlob(canvas, type) {
  if (type === 'png') return new Promise(r => canvas.toBlob(r, 'image/png'));
  for (const q of [.92, .85, .78, .7, .6]) { const b = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q)); if (b.size < 1.95e6) return b; }
  return new Promise(r => canvas.toBlob(r, 'image/jpeg', .5));
}
export { BN };
