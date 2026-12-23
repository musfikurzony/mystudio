// Audio visualizer, moving backgrounds and a progress bar, drawn as sticker-layer clips.
// The visualizer reads the project's own audio at the frame's time (same mix the export
// hears), so preview and exported video move the same way.
import { st } from './state.js';
import { fft } from './refmatch.js';

export const VIZ = {
  bars: { l: 'বার (নিচ থেকে)', w: .8, h: .16, y: .89 },
  mirror: { l: 'বার (মাঝ থেকে)', w: .8, h: .24, y: .8 },
  wave: { l: 'ঢেউ রেখা', w: .9, h: .18, y: .82 },
  circle: { l: 'গোল বৃত্ত', w: .36, h: .64, y: .5 },
  dots: { l: 'বিন্দু', w: .7, h: .16, y: .86 },
};
export const BACKS = {
  night: { l: 'তারাভরা রাত', fill: '#0b1230', stroke: '#f2c14e' },
  grad: { l: 'চলমান রং', fill: '#123a4a', stroke: '#3a1d4f' },
  pattern: { l: 'ইসলামি নকশা', fill: '#0f2a2a', stroke: '#d4af37' },
  bokeh: { l: 'নরম আলো', fill: '#1a1424', stroke: '#f2c14e' },
  sunset: { l: 'সন্ধ্যার আকাশ', fill: '#3b1f4a', stroke: '#e8834a' },
};
export const PROG = { bar: { l: 'অগ্রগতি বার' } };

// ---- audio at a moment: mono samples from every sounding clip ----
const N = 2048, win = new Float32Array(N).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
const cache = new Map(); // time key -> band levels (export renders each frame once; preview repeats)
let lastSr = 48000;
function samplesAt(t) {
  const out = new Float64Array(N); let any = false;
  for (const tr of st.p.tracks) {
    if ((tr.kind !== 'audio' && tr.kind !== 'video') || tr.muted) continue;
    for (const c of tr.clips) {
      if (t < c.start || t >= c.start + c.dur || (c.vol ?? 1) <= 0) continue;
      const b = st.media[c.media]?.buffer; if (!b) continue;
      const sr = b.sampleRate; lastSr = sr; const s0 = Math.floor(((c.in || 0) + (t - c.start) * (c.speed || 1)) * sr) - N / 2, g = (c.vol ?? 1) * (tr.vol ?? 1);
      const ch = [b.getChannelData(0), b.numberOfChannels > 1 ? b.getChannelData(1) : null];
      for (let i = 0; i < N; i++) { const k = s0 + i; if (k < 0 || k >= b.length) continue; out[i] += (ch[1] ? (ch[0][k] + ch[1][k]) / 2 : ch[0][k]) * g; }
      any = true;
    }
  }
  return any ? out : null;
}
// n bands, log-spaced 80 Hz – 8 kHz, 0..1
export function bandsAt(t, n, gain = 1) {
  const key = Math.round(t * 60) + ':' + n;
  if (cache.has(key)) return cache.get(key).map(v => Math.min(1, v * gain));
  const x = samplesAt(t), lv = new Array(n).fill(0);
  if (x) {
    const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[i] * win[i];
    fft(re, im); const sr = lastSr, f0 = 80, f1 = 8000;
    for (let b = 0; b < n; b++) {
      const a = Math.floor(f0 * Math.pow(f1 / f0, b / n) / sr * N), z = Math.max(a + 1, Math.floor(f0 * Math.pow(f1 / f0, (b + 1) / n) / sr * N));
      let p = 0; for (let i = a; i < z; i++) p += re[i] * re[i] + im[i] * im[i];
      const db = 10 * Math.log10(p / (z - a) + 1e-12); lv[b] = Math.max(0, Math.min(1, (db + 10) / 50));
    }
  }
  if (cache.size > 4000) cache.clear(); cache.set(key, lv);
  return lv.map(v => Math.min(1, v * gain));
}
export function levelAt(t) { const x = samplesAt(t); if (!x) return 0; let s = 0; for (let i = 0; i < N; i++) s += x[i] * x[i]; return Math.min(1, Math.sqrt(s / N) * 4); }
// smooth over a few neighbouring frames so bars glide instead of flicker (pure function of t)
function smooth(t, n, gain) { const a = bandsAt(t, n, gain), b = bandsAt(t - 1 / 30, n, gain), c = bandsAt(t - 2 / 30, n, gain); return a.map((v, i) => Math.max(v, b[i] * .8, c[i] * .6)); }

export function drawViz(ctx, c, t, w, h, S) {
  const n = c.n || (c.key === 'circle' ? 64 : c.key === 'dots' ? 24 : 48), L = smooth(t, n, c.gain ?? 1);
  const A = c.fill || '#f2c14e', B = c.stroke || '#ffffff';
  const gr = ctx.createLinearGradient(0, h / 2, 0, -h / 2); gr.addColorStop(0, A); gr.addColorStop(1, B);
  ctx.fillStyle = gr; ctx.strokeStyle = gr;
  const gap = .35, bw = w / n;
  if (c.key === 'bars' || c.key === 'mirror') {
    for (let i = 0; i < n; i++) {
      const v = Math.max(.02, L[i]), x = -w / 2 + i * bw + bw * gap / 2, ww = bw * (1 - gap), r = Math.min(ww / 2, 6 * S);
      if (c.key === 'bars') { const hh = v * h; ctx.beginPath(); ctx.roundRect(x, h / 2 - hh, ww, hh, r); ctx.fill(); }
      else { const hh = v * h; ctx.beginPath(); ctx.roundRect(x, -hh / 2, ww, hh, r); ctx.fill(); }
    }
  } else if (c.key === 'dots') {
    for (let i = 0; i < n; i++) { const v = L[i], x = -w / 2 + (i + .5) * bw, rows = 6; for (let k = 0; k < rows; k++) { if (v * rows < k + .3) break; ctx.beginPath(); ctx.arc(x, h / 2 - (k + .5) * h / rows, Math.min(bw, h / rows) * .32, 0, 7); ctx.fill(); } }
  } else if (c.key === 'wave') {
    ctx.lineWidth = Math.max(2, 4 * S); ctx.lineJoin = ctx.lineCap = 'round';
    for (const [sg, al] of [[1, 1], [-1, .45]]) {
      ctx.globalAlpha *= al; ctx.beginPath();
      for (let i = 0; i <= n; i++) { const v = L[Math.min(n - 1, i)], x = -w / 2 + i * w / n, y = sg * Math.sin(i * .9 + t * 6) * v * h / 2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.stroke(); ctx.globalAlpha /= al;
    }
  } else if (c.key === 'circle') {
    const R = Math.min(w, h) * .28, M = Math.min(w, h) * .2; ctx.lineWidth = Math.max(2, Math.PI * 2 * R / n * .55); ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 - Math.PI / 2 + t * .15, v = Math.max(.04, L[i < n / 2 ? i : n - 1 - i]); ctx.beginPath(); ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R); ctx.lineTo(Math.cos(a) * (R + v * M), Math.sin(a) * (R + v * M)); ctx.stroke(); }
    ctx.globalAlpha *= .35; ctx.lineWidth = 2 * S; ctx.beginPath(); ctx.arc(0, 0, R * (.92 + levelAt(t) * .1), 0, 7); ctx.stroke(); ctx.globalAlpha /= .35;
  }
}

// ---- moving backgrounds (whole frame, behind everything on lower layers) ----
const rnd = s => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export function drawBack(ctx, c, t, W, H) {
  const A = c.fill || BACKS[c.key]?.fill || '#0b1230', B = c.stroke || BACKS[c.key]?.stroke || '#f2c14e', sp = c.speed ?? 1, S = H / 720;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  const T = t * sp;
  if (c.key === 'night') {
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#02040f'); g.addColorStop(.6, A); g.addColorStop(1, '#1b2a55'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const n = Math.round(160 * (c.dens ?? 1));
    for (let i = 0; i < n; i++) { const x = rnd(i) * W, y = rnd(i + 99) * H * .85, tw = .55 + .45 * Math.sin(T * (1 + rnd(i + 7) * 2) + i); ctx.globalAlpha = (c.opacity ?? 1) * tw * (.4 + rnd(i + 3) * .6); ctx.fillStyle = i % 9 ? '#ffffff' : B; ctx.beginPath(); ctx.arc(x, y, (rnd(i + 5) * 1.6 + .4) * S, 0, 7); ctx.fill(); }
    if (c.moon !== false) { // crescent: the moon disc with a second disc cut away (even-odd clip, no hole to black)
      ctx.globalAlpha = c.opacity ?? 1; const mr = 30 * S, mx = W - mr * 2.2, my = mr * 2.1;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(mx + mr * .42 + mr * .86, my - mr * .18); ctx.arc(mx + mr * .42, my - mr * .18, mr * .86, 0, Math.PI * 2); ctx.clip('evenodd');
      ctx.fillStyle = B; ctx.shadowColor = B; ctx.shadowBlur = 24 * S; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fill(); ctx.restore();
    }
  } else if (c.key === 'grad' || c.key === 'sunset') {
    const a = T * .25, g = ctx.createLinearGradient(W / 2 + Math.cos(a) * W, H / 2 + Math.sin(a) * H, W / 2 - Math.cos(a) * W, H / 2 - Math.sin(a) * H);
    g.addColorStop(0, A); g.addColorStop(.5, c.key === 'sunset' ? '#b8486b' : '#0c1a2a'); g.addColorStop(1, B); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (c.key === 'sunset') { const s = ctx.createRadialGradient(W * .5, H * 1.05, 0, W * .5, H * 1.05, H * .7); s.addColorStop(0, 'rgba(255,200,120,.55)'); s.addColorStop(1, 'rgba(255,200,120,0)'); ctx.fillStyle = s; ctx.fillRect(0, 0, W, H); }
  } else if (c.key === 'pattern') {
    ctx.fillStyle = A; ctx.fillRect(0, 0, W, H);
    const cell = 120 * S * (c.dens ? 1 / c.dens : 1), off = (T * 12 * S) % cell; ctx.strokeStyle = B; ctx.lineWidth = 1.6 * S; ctx.globalAlpha = .28 * (c.opacity ?? 1);
    for (let y = -cell; y < H + cell; y += cell) for (let x = -cell; x < W + cell; x += cell) {
      const cx = x + off, cy = y + off * .5, r = cell * .42; ctx.beginPath();
      for (let k = 0; k < 16; k++) { const ang = k * Math.PI / 8, rr = k % 2 ? r * .62 : r; ctx.lineTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr); } ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.rect(cx - r * .45, cy - r * .45, r * .9, r * .9); ctx.stroke();
    }
    const v = ctx.createRadialGradient(W / 2, H / 2, H * .2, W / 2, H / 2, H); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.6)'); ctx.globalAlpha = 1; ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  } else if (c.key === 'bokeh') {
    ctx.fillStyle = A; ctx.fillRect(0, 0, W, H); const n = Math.round(26 * (c.dens ?? 1));
    for (let i = 0; i < n; i++) { const r = (30 + rnd(i) * 90) * S, x = ((rnd(i + 1) * W + T * (8 + rnd(i + 2) * 20) * S) % (W + 2 * r)) - r, y = rnd(i + 4) * H + Math.sin(T * .5 + i) * 20 * S;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, B); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.globalAlpha = (.12 + rnd(i + 6) * .2) * (c.opacity ?? 1); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}

export function drawProg(ctx, c, t, w, h, S) {
  const f = Math.max(0, Math.min(1, (t - c.start) / Math.max(.01, c.dur))), r = Math.min(h / 2, 8 * S);
  ctx.fillStyle = c.stroke || 'rgba(255,255,255,.25)'; ctx.globalAlpha *= .5; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r); ctx.fill(); ctx.globalAlpha /= .5;
  ctx.fillStyle = c.fill || '#f2c14e'; ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, Math.max(h, w * f), h, r); ctx.fill();
  ctx.beginPath(); ctx.arc(-w / 2 + Math.max(h / 2, w * f), 0, h * .9, 0, 7); ctx.fill();
}

export function vizTile(kind, key) {
  const svg = x => `<svg viewBox="0 0 64 64" aria-hidden="true">${x}</svg>`, G = '#f2c14e', T = '#2ec4b6';
  if (kind === 'viz') {
    const hs = [10, 22, 34, 18, 40, 28, 14, 30, 20, 12];
    if (key === 'bars') return svg(hs.map((h, i) => `<rect x="${5 + i * 5.5}" y="${52 - h}" width="3.6" height="${h}" rx="1.5" fill="${G}"/>`).join(''));
    if (key === 'mirror') return svg(hs.map((h, i) => `<rect x="${5 + i * 5.5}" y="${32 - h / 2}" width="3.6" height="${h}" rx="1.5" fill="${T}"/>`).join(''));
    if (key === 'wave') return svg(`<path d="M4 32 C12 10 18 54 26 32 S40 10 46 32 54 48 60 32" stroke="${G}" stroke-width="4" fill="none" stroke-linecap="round"/>`);
    if (key === 'circle') return svg(`<circle cx="32" cy="32" r="14" fill="none" stroke="${T}" stroke-width="2"/>` + [...Array(16)].map((_, i) => { const a = i / 16 * 6.283, l = 18 + (i % 3) * 5; return `<line x1="${32 + Math.cos(a) * 16}" y1="${32 + Math.sin(a) * 16}" x2="${32 + Math.cos(a) * l}" y2="${32 + Math.sin(a) * l}" stroke="${G}" stroke-width="2.5" stroke-linecap="round"/>`; }).join(''));
    return svg([0, 1, 2, 3, 4, 5, 6, 7].map(i => [...Array(1 + (i * 3) % 5)].map((_, k) => `<circle cx="${8 + i * 7}" cy="${52 - k * 8}" r="2.6" fill="${G}"/>`).join('')).join(''));
  }
  if (kind === 'bg') {
    const b = BACKS[key];
    if (key === 'night') return svg(`<rect width="64" height="64" rx="8" fill="${b.fill}"/><circle cx="46" cy="18" r="8" fill="${b.stroke}"/><circle cx="50" cy="16" r="7" fill="${b.fill}"/>` + [[10, 12], [22, 30], [34, 10], [14, 44], [40, 40], [54, 50], [28, 52]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.4" fill="#fff"/>`).join(''));
    if (key === 'pattern') return svg(`<rect width="64" height="64" rx="8" fill="${b.fill}"/><path d="M32 12l6 8 10-2-2 10 8 6-8 6 2 10-10-2-6 8-6-8-10 2 2-10-8-6 8-6-2-10 10 2z" fill="none" stroke="${b.stroke}" stroke-width="2"/>`);
    if (key === 'bokeh') return svg(`<rect width="64" height="64" rx="8" fill="${b.fill}"/><circle cx="20" cy="24" r="12" fill="${b.stroke}" opacity=".3"/><circle cx="44" cy="40" r="15" fill="${b.stroke}" opacity=".2"/><circle cx="46" cy="16" r="7" fill="#fff" opacity=".2"/>`);
    return svg(`<defs><linearGradient id="g${key}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${b.fill}"/><stop offset="1" stop-color="${b.stroke}"/></linearGradient></defs><rect width="64" height="64" rx="8" fill="url(#g${key})"/>`);
  }
  return svg(`<rect x="6" y="28" width="52" height="8" rx="4" fill="#fff" opacity=".3"/><rect x="6" y="28" width="32" height="8" rx="4" fill="${G}"/><circle cx="38" cy="32" r="6" fill="${G}"/>`);
}
