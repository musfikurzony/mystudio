// Audio: recitation enhancement chain, loudness, preview scheduling and offline mixing.
import { st } from './state.js';
import { audioTrFades, prevTouching } from './trans.js';
import { buildAfx, afxActive } from './fxchain.js';

export const ENH_PRESETS = {
  natural: { n: 'প্রাকৃতিক', s: { gate: 20, hp: 70, body: 0, mud: -1.5, pres: 1.5, air: 1, comp: 30, drive: 0, rev: 18, size: 1.6, pre: 20, echo: 0, etime: 300 } },
  studio: { n: 'স্টুডিও', s: { gate: 35, hp: 80, body: 0, mud: -2.5, pres: 2.5, air: 1.5, comp: 45, drive: 0, rev: 32, size: 2.2, pre: 30, echo: 0, etime: 300 } },
  tajweed: { n: 'তাজবিদ স্পষ্ট', d: 'প্রতিটা হরফ পরিষ্কার, হালকা প্রতিধ্বনি', s: { gate: 40, hp: 90, body: 1, mud: -3.5, pres: 4.5, air: 2.5, comp: 55, drive: 15, rev: 22, size: 1.5, pre: 20, echo: 0, etime: 300 } },
  mehrab: { n: 'মিহরাব (কাছের, উষ্ণ)', d: 'ইমামের পেছনে দাঁড়িয়ে শোনার মতো', s: { gate: 35, hp: 80, body: 2, mud: -2.5, pres: 2, air: 1, comp: 50, drive: 10, rev: 36, size: 1.9, pre: 25, echo: 0, etime: 300 } },
  masjid: { n: 'মসজিদ', s: { gate: 35, hp: 80, body: 0, mud: -2.5, pres: 2.5, air: 1.5, comp: 45, drive: 0, rev: 58, size: 3.6, pre: 40, echo: 0, etime: 320 } },
  bold: { n: 'ভরাট মাখরাজ (বোল্ড)', d: 'শক্ত, ভারী উচ্চারণ', s: { gate: 35, hp: 80, body: 3, mud: -2, pres: 4, air: 1.5, comp: 65, drive: 40, rev: 45, size: 3, pre: 40, echo: 0, etime: 320 } },
  taraweeh: { n: 'রাতের তারাবিহ', d: 'নরম, গভীর, শান্ত', s: { gate: 35, hp: 75, body: 2, mud: -2, pres: 1.5, air: .5, comp: 45, drive: 0, rev: 62, size: 4.4, pre: 55, echo: 0, etime: 300 } },
  dua: { n: 'কোমল দোয়া', d: 'আবেগময়, মোলায়েম', s: { gate: 30, hp: 70, body: 1.5, mud: -2, pres: 1, air: 2, comp: 40, drive: 0, rev: 50, size: 3.2, pre: 45, echo: 0, etime: 300 } },
  haram: { n: 'বড় গম্বুজ', s: { gate: 40, hp: 90, body: 0, mud: -3, pres: 3, air: 2, comp: 55, drive: 0, rev: 72, size: 5, pre: 60, echo: 8, etime: 380 } },
  grand: { n: 'হারামের মতো বিশাল', d: 'অনেক বড় গম্বুজ, লম্বা প্রতিধ্বনি', s: { gate: 40, hp: 95, body: .5, mud: -3, pres: 3, air: 2, comp: 60, drive: 0, rev: 85, size: 6, pre: 80, echo: 12, etime: 450 } },
  system: { n: 'সাউন্ড সিস্টেম ইকো', s: { gate: 35, hp: 90, body: 0, mud: -3, pres: 3, air: 1.5, comp: 55, drive: 0, rev: 40, size: 2.6, pre: 30, echo: 35, etime: 300 } },
  eidgah: { n: 'খোলা ময়দান (ঈদগাহ)', d: 'দূরের মাইকের মতো ইকো', s: { gate: 35, hp: 110, body: 0, mud: -3, pres: 3.5, air: 1, comp: 60, drive: 0, rev: 28, size: 2, pre: 20, echo: 45, etime: 520 } },
  roomfix: { n: 'ঘরের গমগমে ভাব কমানো', d: 'ছোট ঘরে রেকর্ড করলে', s: { gate: 60, hp: 100, body: 1, mud: -5, pres: 3, air: 1.5, comp: 50, drive: 0, rev: 28, size: 2, pre: 30, echo: 0, etime: 300 } },
  radio: { n: 'কুরআন রেডিও', d: 'সমান, শক্ত, রেডিওর মতো', s: { gate: 45, hp: 120, body: 2, mud: -3, pres: 4, air: .5, comp: 80, drive: 35, rev: 15, size: 1.2, pre: 10, echo: 0, etime: 300 } },
  podcast: { n: 'পডকাস্ট ক্লিয়ার', d: 'কথা ও ভয়েসওভার, প্রতিধ্বনি নেই', s: { gate: 50, hp: 100, body: 2, mud: -4, pres: 5, air: 3, comp: 75, drive: 25, rev: 0, size: 1.2, pre: 0, echo: 0, etime: 300 } },
};
export const ENH_CTL = [
  { k: 'gate', l: 'নয়েজ পরিষ্কার', min: 0, max: 100, step: 1, u: '%' },
  { k: 'hp', l: 'গুম গুম আওয়াজ কাটা', min: 40, max: 200, step: 5, u: ' Hz' },
  { k: 'mamt', l: 'রেফারেন্স ম্যাচ', min: 0, max: 100, step: 1, u: '%', only: 'match' },
  { k: 'body', l: 'ভরাট ভাব (বডি)', min: 0, max: 8, step: .5, u: ' dB' },
  { k: 'mud', l: 'ঘোলাটে ভাব কমানো', min: -8, max: 0, step: .5, u: ' dB' },
  { k: 'pres', l: 'কণ্ঠের উজ্জ্বলতা', min: 0, max: 8, step: .5, u: ' dB' },
  { k: 'air', l: 'ঝলমলে ভাব', min: 0, max: 6, step: .5, u: ' dB' },
  { k: 'comp', l: 'সমান ভলিউম', min: 0, max: 100, step: 1, u: '%' },
  { k: 'drive', l: 'শক্ত উচ্চারণ (বোল্ডনেস)', min: 0, max: 100, step: 1, u: '%' },
  { k: 'rev', l: 'প্রতিধ্বনি (Reverb)', min: 0, max: 100, step: 1, u: '%' },
  { k: 'size', l: 'হলের আকার', min: .8, max: 6, step: .1, u: ' সে' },
  { k: 'pre', l: 'প্রতিধ্বনির আগে বিরতি', min: 0, max: 120, step: 5, u: ' ms' },
  { k: 'echo', l: 'ইকো', min: 0, max: 100, step: 1, u: '%' },
  { k: 'etime', l: 'ইকোর দূরত্ব', min: 120, max: 700, step: 10, u: ' ms' },
];

import { buildMatch } from './refmatch.js';
const db2 = x => Math.pow(10, x / 20);

const GATE = `class G extends AudioWorkletProcessor{static get parameterDescriptors(){return[{name:'thr',defaultValue:-60},{name:'range',defaultValue:0}]}
constructor(){super();this.e=0;this.g=1;this.h=0}
process(i,o,p){const a=i[0],b=o[0];if(!a||!a.length)return true;
const n=a[0].length,T=Math.pow(10,p.thr[0]/20),rg=Math.pow(10,p.range[0]/20),ka=Math.exp(-1/(sampleRate*.004)),kr=Math.exp(-1/(sampleRate*.15)),gu=Math.exp(-1/(sampleRate*.006)),gd=Math.exp(-1/(sampleRate*.08)),hold=sampleRate*.12;
for(let s=0;s<n;s++){let m=0;for(let c=0;c<a.length;c++){const v=Math.abs(a[c][s]);if(v>m)m=v}
this.e=m>this.e?ka*this.e+(1-ka)*m:kr*this.e+(1-kr)*m;
if(this.e>=T)this.h=hold;else if(this.h>0)this.h--;
const tg=this.h>0?1:rg,k=tg>this.g?gu:gd;this.g=k*this.g+(1-k)*tg;
for(let c=0;c<b.length;c++)b[c][s]=(a[c]||a[0])[s]*this.g}return true}}
registerProcessor('tgate',G)`;
const gateURL = URL.createObjectURL(new Blob([GATE], { type: 'text/javascript' }));
const gateReady = new WeakMap();
export function prepareCtx(c) {
  if (!gateReady.has(c)) gateReady.set(c, c.audioWorklet ? c.audioWorklet.addModule(gateURL).then(() => true, () => false) : Promise.resolve(false));
  return gateReady.get(c);
}

const irCache = new WeakMap();
function makeIR(c, sec) {
  let m = irCache.get(c); if (!m) { m = new Map(); irCache.set(c, m); }
  const key = sec.toFixed(1); if (m.has(key)) return m.get(key);
  const sr = c.sampleRate, len = Math.max(1, Math.floor(sr * sec)), b = c.createBuffer(2, len, sr), k = 6.9 / sec;
  const er = [[.011, .5], [.019, .42], [.027, .35], [.037, .3], [.049, .24], [.063, .2]];
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff - 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) { const t = i / sr, damp = Math.min(.9, .15 + .7 * t / sec); lp = lp * damp + rnd() * (1 - damp); d[i] = lp * Math.exp(-k * t) * Math.min(1, t / .012) * 1.6; }
    for (const [t, a] of er) { const j = Math.floor((t + ch * .0037) * sr); if (j < len) d[j] += a * (ch ? .9 : 1); }
  }
  m.set(key, b); return b;
}
const wetGain = r => Math.pow(r / 100, 1.4) * 1.75;

// Build the enhancement chain. info = {lufs, noise, voice} of the source media.
export function buildEnh(c, S, info, gateOK) {
  const n = {}, bq = (type, f, q) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; if (q) x.Q.value = q; return x; };
  const lufs = info && isFinite(info.lufs) ? info.lufs : -20;
  n.in = c.createGain(); n.in.gain.value = Math.min(db2(24), db2(-20 - lufs));
  n.hp = bq('highpass', S.hp, .707); n.in.connect(n.hp); let last = n.hp;
  if (gateOK && S.gate > 0) {
    n.gate = new AudioWorkletNode(c, 'tgate', { outputChannelCount: [2] }); last.connect(n.gate); last = n.gate;
    const g = S.gate / 100, off = -20 - lufs, nf = ((info && info.noise) ?? -70) + off, vo = ((info && info.voice) ?? -20) + off;
    n.gate.parameters.get('thr').value = Math.min(nf + 4 + g * 6, vo - 26); n.gate.parameters.get('range').value = -(g * 18);
  }
  n.body = bq('peaking', 170, .9); n.body.gain.value = S.body || 0;
  last.connect(n.body); last = n.body;
  if (S.match && !S.mOff && (S.mamt ?? 100) > 0) { const m = buildMatch(c, S.match, (S.mamt ?? 100) / 100); last.connect(m.first); last = m.last; }
  n.mud = bq('peaking', 320, 1.2); n.mud.gain.value = S.mud;
  n.pres = bq('peaking', 3500, 1.4); n.pres.gain.value = S.pres;
  n.air = bq('highshelf', 9000); n.air.gain.value = S.air;
  last.connect(n.mud); n.mud.connect(n.pres); n.pres.connect(n.air);
  const cp = S.comp / 100;
  n.comp = c.createDynamicsCompressor(); n.comp.attack.value = .012; n.comp.release.value = .2; n.comp.knee.value = 8;
  n.comp.threshold.value = -6 - cp * 28; n.comp.ratio.value = 1 + cp * 4;
  n.mk = c.createGain(); n.mk.gain.value = db2(cp * 9);
  last = n.air;
  if (S.drive > 0) { // parallel harmonic saturation: denser, firmer consonants
    const d = S.drive / 100, k = 2 + d * 6, N = 2048, cv = new Float32Array(N);
    for (let i = 0; i < N; i++) { const x = i / (N - 1) * 2 - 1; cv[i] = Math.tanh(k * x) / Math.tanh(k); }
    n.sh = c.createWaveShaper(); n.sh.curve = cv; n.sh.oversample = '4x';
    n.shIn = bq('highpass', 250, .7); n.shG = c.createGain(); n.shG.gain.value = d * .45;
    n.sum = c.createGain(); last.connect(n.sum); last.connect(n.shIn); n.shIn.connect(n.sh); n.sh.connect(n.shG); n.shG.connect(n.sum); last = n.sum;
  }
  last.connect(n.comp); n.comp.connect(n.mk);
  n.out = c.createGain(); n.out.gain.value = db2(lufs + 20 - cp * 7); // back near the source's level
  n.mk.connect(n.out);
  if (S.rev > 0) {
    n.pd = c.createDelay(1); n.pd.delayTime.value = S.pre / 1000;
    n.conv = c.createConvolver(); n.conv.normalize = true; n.conv.buffer = makeIR(c, S.size);
    n.wet = c.createGain(); n.wet.gain.value = wetGain(S.rev);
    n.mk.connect(n.pd); n.pd.connect(n.conv); n.conv.connect(n.wet); n.wet.connect(n.out);
  }
  if (S.echo > 0) {
    n.ed = c.createDelay(2); n.ed.delayTime.value = S.etime / 1000;
    n.efb = c.createGain(); n.efb.gain.value = .18 + S.echo / 100 * .27;
    n.elp = bq('lowpass', 4200, .7); n.eg = c.createGain(); n.eg.gain.value = Math.pow(S.echo / 100, 1.2) * .55;
    n.mk.connect(n.ed); n.ed.connect(n.elp); n.elp.connect(n.efb); n.efb.connect(n.ed); n.elp.connect(n.eg); n.eg.connect(n.out);
    if (n.pd) n.eg.connect(n.pd);
  }
  return n;
}
export const enhTail = S => S ? Math.max(S.rev > 0 ? S.size + .1 : 0, S.echo > 0 ? S.etime / 1000 * 8 : 0) : 0;

// audio crossfades: an audio clip with c.xf overlaps the clip touching it on its left by c.xf seconds
// (each side plays on into the other, as far as its source allows)
export function xfadeExt(tr) {
  const ex = new Map(); if (tr.kind !== 'audio') return ex;
  for (const c of tr.clips) {
    if (!(c.xf > 0)) continue; const p = prevTouching(tr, c); if (!p) continue;
    const mp = st.p.media[p.media], spP = p.speed || 1, spC = c.speed || 1;
    const half = Math.min(c.xf / 2, c.dur / 2, p.dur / 2);
    const pre = Math.min(half, (c.in || 0) / spC), post = mp ? Math.min(half, Math.max(0, (mp.duration - (p.in || 0) - p.dur * spP) / spP)) : 0;
    const a = ex.get(c.id) || { pre: 0, post: 0, fi: 0, fo: 0 }, b = ex.get(p.id) || { pre: 0, post: 0, fi: 0, fo: 0 };
    a.pre = pre; a.fi = pre + half; b.post = post; b.fo = post + half; ex.set(c.id, a); ex.set(p.id, b);
  }
  return ex;
}
// Schedule every audible clip between timeline times [from, to) into dest. Returns a handle to stop.
// Ducking: while any other (not ducked, not muted) sound track has a clip playing, this track's
// gain goes down by tr.duck dB, with short ramps so the change is smooth.
export function duckIntervals(tr) {
  const iv = [];
  for (const o of st.p.tracks) {
    if (o === tr || o.muted || o.duck > 0 || (o.kind !== 'audio' && o.kind !== 'video')) continue;
    for (const c of o.clips) if ((c.vol ?? 1) > 0 && st.media[c.media]?.buffer) iv.push([c.start, c.start + c.dur]);
  }
  iv.sort((a, b) => a[0] - b[0]); const m = [];
  for (const x of iv) { const l = m[m.length - 1]; if (l && x[0] <= l[1] + .8) l[1] = Math.max(l[1], x[1]); else m.push([...x]); }
  return m;
}
function duckTrack(g, tr, from, to, when0) {
  const full = tr.vol ?? 1, low = full * Math.pow(10, -tr.duck / 20), dn = .35, up = .7, T = t => when0 + Math.max(0, t - from);
  const iv = duckIntervals(tr).filter(([a, b]) => b + up > from && a - dn < to);
  const inside = iv.some(([a, b]) => from >= a && from <= b);
  g.setValueAtTime(inside ? low : full, when0);
  for (const [a, b] of iv) {
    if (a - dn > from) { g.setValueAtTime(full, T(a - dn)); g.linearRampToValueAtTime(low, T(a)); }
    if (b > from) { g.setValueAtTime(low, T(b)); g.linearRampToValueAtTime(full, T(b + up)); }
  }
}
export function scheduleClips(c, dest, from, to, when0, gateOK, { live = false, solo = null } = {}) {
  const nodes = [], trackGains = {};
  for (const tr of st.p.tracks) {
    if (tr.kind !== 'audio' && tr.kind !== 'video') continue;
    if (solo && tr.id !== solo) continue;
    const tg = c.createGain(); tg.gain.value = (tr.muted && !solo) ? 0 : tr.vol; tg.connect(dest); trackGains[tr.id] = tg;
    if (tr.duck > 0 && !(tr.muted && !solo) && !solo) duckTrack(tg.gain, tr, from, to, when0);
    const tf = audioTrFades(tr), xe = xfadeExt(tr);
    for (const cl0 of tr.clips) {
      const e0 = xe.get(cl0.id), sp0 = cl0.speed || 1;
      const cl = e0 ? { ...cl0, start: cl0.start - e0.pre, dur: cl0.dur + e0.pre + e0.post, in: (cl0.in || 0) - e0.pre * sp0, fadeIn: Math.max(cl0.fadeIn || 0, e0.fi), fadeOut: Math.max(cl0.fadeOut || 0, e0.fo) } : cl0;
      const m = st.media[cl.media]; if (!m || !m.buffer) continue;
      const vol = cl.vol ?? 1; if (vol <= 0) continue;
      const a = Math.max(cl.start, from), b = Math.min(cl.start + cl.dur, to); if (b <= a + 1e-3) continue;
      const u0 = a - cl.start, when = when0 + (a - from), len = b - a;
      const g = c.createGain();
      const ai = (cl.ai || 0) / 100, srcs = [];
      if (ai > 0 && m.aiBuf) { // AI-cleaned copy mixed with the original by the clip's strength
        const s1 = c.createBufferSource(); s1.buffer = m.aiBuf; const g1 = c.createGain(); g1.gain.value = ai; s1.connect(g1); g1.connect(g); srcs.push(s1);
        if (ai < 1) { const s0 = c.createBufferSource(); s0.buffer = m.buffer; const g0 = c.createGain(); g0.gain.value = 1 - ai; s0.connect(g0); g0.connect(g); srcs.push(s0); }
      } else { const s0 = c.createBufferSource(); s0.buffer = m.buffer; s0.connect(g); srcs.push(s0); }
      const xf = tf.get(cl.id) || {}, fi = Math.max(cl.fadeIn || 0, xf.in || 0), fo = Math.max(cl.fadeOut || 0, xf.out || 0), D = cl.dur;
      const env = u => vol * Math.max(0, Math.min(1, fi > 0 ? u / fi : 1, fo > 0 ? (D - u) / fo : 1));
      g.gain.setValueAtTime(env(u0), when);
      if (fi > 0 && u0 < fi) g.gain.linearRampToValueAtTime(vol, when + (fi - u0));
      if (fo > 0) { const s = D - fo - u0; if (s > 0) g.gain.setValueAtTime(env(D - fo), when + s); g.gain.linearRampToValueAtTime(0, when + (D - u0)); }
      let out = g;
      if (cl.enh) { const pm = st.p.media[cl.media] || {}; const e = buildEnh(c, cl.enh, pm, gateOK); g.connect(e.in); out = e.out; }
      if (afxActive(cl.afx)) { const fx = buildAfx(c, cl.afx, out, gateOK); out = fx.out; for (const o of fx.osc) nodes.push(o); }
      out.connect(tg);
      const t0 = Math.max(when, live ? c.currentTime : 0);
      const sp = cl.speed || 1;
      for (const src of srcs) { if (sp !== 1) src.playbackRate.value = sp; src.start(t0, (cl.in || 0) + u0 * sp, len * sp); nodes.push(src); }
    }
  }
  return { nodes, trackGains, stop() { for (const s of nodes) { try { s.stop(); } catch (e) { } } for (const g of Object.values(trackGains)) try { g.disconnect(); } catch (e) { } } };
}

export function limiter(c) { const l = c.createDynamicsCompressor(); l.threshold.value = -1.5; l.knee.value = 0; l.ratio.value = 20; l.attack.value = .002; l.release.value = .08; return l; }

// Offline mix of the whole timeline segment. target: LUFS or null.
export async function mixOffline(from, to, { sr = 48000, target = null, onProgress, solo = null } = {}) {
  const render = async (gain, lim = true) => {
    const len = Math.max(1, Math.ceil((to - from) * sr)), c = new OfflineAudioContext(2, len, sr);
    const ok = await prepareCtx(c);
    const mg = c.createGain(); mg.gain.value = gain;
    if (lim) { const l = limiter(c); mg.connect(l); l.connect(c.destination); } else mg.connect(c.destination);
    scheduleClips(c, mg, from, to, 0, ok, { solo });
    return c.startRendering();
  };
  let r;
  if (target != null) {
    const raw = await render(1, false); onProgress && onProgress(.5); const L = loudness(raw);
    r = await render(L > -69 ? Math.min(db2(24), db2(target - L)) : 1);
    // exact final trim (the compressor node adds its own make-up gain); never push peaks above -1 dBFS
    const L2 = loudness(r);
    if (L2 > -69 && Math.abs(L2 - target) > .05) {
      let pk = 0; for (let ch = 0; ch < r.numberOfChannels; ch++) { const d = r.getChannelData(ch); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
      const g = Math.min(db2(target - L2), pk > 0 ? db2(-1) / pk : 1);
      for (let ch = 0; ch < r.numberOfChannels; ch++) { const d = r.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= g; }
    }
  } else r = await render(1);
  onProgress && onProgress(1);
  return r;
}

// ---------- analysis ----------
function kCoef(fs) {
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = .7071752369554196, K = Math.tan(Math.PI * f0 / fs), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, .4996667741545416), a0 = 1 + K / Q + K * K;
  const s1 = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  f0 = 38.13547087602444; Q = .5003270373238773; K = Math.tan(Math.PI * f0 / fs); const d = 1 + K / Q + K * K;
  return [s1, { b: [1, -2, 1], a: [2 * (K * K - 1) / d, (1 - K / Q + K * K) / d] }];
}
function filt(x, { b, a }) { const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], o = b[0] * v + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; } return y; }
export function loudness(buf) {
  const fs = buf.sampleRate, [s1, s2] = kCoef(fs), blk = Math.floor(fs * .4), hop = Math.floor(fs * .1);
  const chs = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chs.push(filt(filt(buf.getChannelData(c), s1), s2));
  const n = chs[0].length; if (n < blk) return -70;
  const cum = chs.map(x => { const s = new Float64Array(x.length + 1); for (let i = 0; i < x.length; i++) s[i + 1] = s[i] + x[i] * x[i]; return s; });
  const z = []; for (let i = 0; i + blk <= n; i += hop) { let m = 0; for (const s of cum) m += (s[i + blk] - s[i]) / blk; z.push(m); }
  const L = m => -.691 + 10 * Math.log10(m + 1e-20); let g = z.filter(m => L(m) > -70); if (!g.length) return -70;
  const rel = L(g.reduce((a, b) => a + b, 0) / g.length) - 10; g = g.filter(m => L(m) > rel);
  return g.length ? L(g.reduce((a, b) => a + b, 0) / g.length) : -70;
}
export function analyse(buf) {
  const sr = buf.sampleRate, d = buf.getChannelData(0), d2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d, fl = Math.floor(sr * .05), rms = [];
  for (let i = 0; i + fl <= d.length; i += fl) { let s = 0; for (let j = i; j < i + fl; j++) { const v = (d[j] + d2[j]) / 2; s += v * v; } rms.push(10 * Math.log10(s / fl + 1e-12)); }
  const so = rms.slice().sort((a, b) => a - b), pc = p => so[Math.min(so.length - 1, Math.floor(p * so.length))] ?? -90;
  return { lufs: +loudness(buf).toFixed(2), noise: +pc(.08).toFixed(2), voice: +pc(.9).toFixed(2) };
}
export function computePeaks(buf, perSec = 100) {
  const d = buf.getChannelData(0), d2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d, step = Math.max(1, Math.floor(buf.sampleRate / perSec)), n = Math.ceil(d.length / step), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = 0; const s = i * step, e = Math.min(d.length, s + step); for (let j = s; j < e; j += 2) { const v = Math.abs(d[j] + d2[j]) / 2; if (v > m) m = v; } p[i] = m; }
  return { perSec, p };
}

// ---------- encoders ----------
export function toWav(b, bits = 16) {
  const ch = b.numberOfChannels, sr = b.sampleRate, n = b.length, by = bits / 8, dl = n * ch * by, ab = new ArrayBuffer(44 + dl), v = new DataView(ab); let o = 0;
  const ws = s => { for (const c of s) v.setUint8(o++, c.charCodeAt(0)); };
  ws('RIFF'); v.setUint32(o, 36 + dl, true); o += 4; ws('WAVEfmt '); v.setUint32(o, 16, true); o += 4; v.setUint16(o, 1, true); o += 2; v.setUint16(o, ch, true); o += 2; v.setUint32(o, sr, true); o += 4; v.setUint32(o, sr * ch * by, true); o += 4; v.setUint16(o, ch * by, true); o += 2; v.setUint16(o, bits, true); o += 2; ws('data'); v.setUint32(o, dl, true); o += 4;
  const d = [...Array(ch)].map((_, i) => b.getChannelData(i));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, d[c][i]));
    if (bits === 16) { v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true); o += 2; }
    else { const x = Math.round(s < 0 ? s * 8388608 : s * 8388607); v.setUint8(o, x & 255); v.setUint8(o + 1, (x >> 8) & 255); v.setUint8(o + 2, (x >> 16) & 255); o += 3; }
  }
  return new Blob([ab], { type: 'audio/wav' });
}
export async function toMp3(b, kbps, onp, signal) {
  const L = window.lamejs; if (!L) throw new Error('mp3');
  const enc = new L.Mp3Encoder(2, b.sampleRate, kbps), l = b.getChannelData(0), r = b.numberOfChannels > 1 ? b.getChannelData(1) : l, out = [], blk = 1152 * 40;
  const cv = (x, s, e) => { const o = new Int16Array(e - s); for (let i = s; i < e; i++) { const v = Math.max(-1, Math.min(1, x[i])); o[i - s] = v < 0 ? v * 32768 : v * 32767; } return o; };
  for (let i = 0; i < l.length; i += blk) {
    if (signal && signal.aborted) throw new Error('cancel');
    const e = Math.min(l.length, i + blk); const m = enc.encodeBuffer(cv(l, i, e), cv(r, i, e)); if (m.length) out.push(new Uint8Array(m));
    if ((i / blk) % 20 === 0) { onp && onp(i / l.length); await new Promise(z => setTimeout(z)); }
  }
  const f = enc.flush(); if (f.length) out.push(new Uint8Array(f));
  return new Blob(out, { type: 'audio/mpeg' });
}
