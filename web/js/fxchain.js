// Studio effects per clip (Audacity-style), all live: they play in the preview and render in the export.
// c.afx = { amp: {on, db}, geq: {on, g:[10]}, ... } — each effect has its own switch and parameters.
const db2 = x => Math.pow(10, x / 20);
export const GEQ_F = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const hz = v => v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : String(Math.round(v));
// p: parameter list {k, l, min, max, step, u, d, log}
export const AFX = [
  { k: 'amp', l: 'অ্যামপ্লিফাই (জোর বাড়ানো/কমানো)', p: [{ k: 'db', l: 'গেইন', min: -24, max: 24, step: .5, u: ' dB', d: 3 }] },
  { k: 'hp', l: 'হাই-পাস ফিল্টার (নিচের আওয়াজ কাটা)', p: [{ k: 'f', l: 'কাট-অফ', min: 20, max: 1000, step: 5, u: ' Hz', d: 80 }, { k: 'slope', l: 'ঢাল', min: 12, max: 48, step: 12, u: ' dB/অক্টেভ', d: 24 }] },
  { k: 'lp', l: 'লো-পাস ফিল্টার (উপরের আওয়াজ কাটা)', p: [{ k: 'f', l: 'কাট-অফ', min: 1000, max: 20000, step: 100, u: ' Hz', d: 12000 }, { k: 'slope', l: 'ঢাল', min: 12, max: 48, step: 12, u: ' dB/অক্টেভ', d: 24 }] },
  { k: 'geq', l: 'গ্রাফিক EQ (১০ ব্যান্ড)', p: GEQ_F.map((f, i) => ({ k: 'g' + i, l: hz(f) + ' Hz', min: -12, max: 12, step: .5, u: ' dB', d: 0 })) },
  { k: 'peq', l: 'প্যারামেট্রিক EQ (৩ ব্যান্ড)', p: [1, 2, 3].flatMap((b, i) => [
    { k: 'f' + b, l: `ব্যান্ড ${'১২৩'[i]}: ফ্রিকোয়েন্সি`, min: 20, max: 20000, step: 1, u: ' Hz', d: [200, 1500, 6000][i], log: true },
    { k: 'g' + b, l: `ব্যান্ড ${'১২৩'[i]}: গেইন`, min: -18, max: 18, step: .5, u: ' dB', d: 0 },
    { k: 'q' + b, l: `ব্যান্ড ${'১২৩'[i]}: Q (চওড়া/সরু)`, min: .1, max: 10, step: .1, u: '', d: 1 }]) },
  { k: 'gate', l: 'নয়েজ গেট', p: [{ k: 'thr', l: 'থ্রেশহোল্ড', min: -80, max: -10, step: 1, u: ' dB', d: -45 }, { k: 'range', l: 'কতটা কমাবে', min: 0, max: 60, step: 1, u: ' dB', d: 25 }], gate: true },
  { k: 'comp', l: 'কম্প্রেসর', p: [{ k: 'thr', l: 'থ্রেশহোল্ড', min: -60, max: 0, step: 1, u: ' dB', d: -20 }, { k: 'ratio', l: 'রেশিও', min: 1, max: 20, step: .5, u: ':১', d: 3 }, { k: 'att', l: 'অ্যাটাক', min: 0, max: 200, step: 1, u: ' ms', d: 10 }, { k: 'rel', l: 'রিলিজ', min: 10, max: 1000, step: 10, u: ' ms', d: 200 }, { k: 'knee', l: 'নী', min: 0, max: 40, step: 1, u: ' dB', d: 6 }, { k: 'mk', l: 'মেকআপ গেইন', min: 0, max: 24, step: .5, u: ' dB', d: 4 }] },
  { k: 'chorus', l: 'কোরাস', p: [{ k: 'rate', l: 'গতি', min: .1, max: 5, step: .1, u: ' Hz', d: 1.2 }, { k: 'depth', l: 'গভীরতা', min: .5, max: 15, step: .5, u: ' ms', d: 4 }, { k: 'mix', l: 'মিশ্রণ', min: 0, max: 100, step: 1, u: '%', d: 40 }] },
  { k: 'flanger', l: 'ফ্লেঞ্জার', p: [{ k: 'rate', l: 'গতি', min: .05, max: 3, step: .05, u: ' Hz', d: .3 }, { k: 'depth', l: 'গভীরতা', min: .2, max: 6, step: .1, u: ' ms', d: 2.5 }, { k: 'fb', l: 'ফিডব্যাক', min: 0, max: 90, step: 1, u: '%', d: 50 }, { k: 'mix', l: 'মিশ্রণ', min: 0, max: 100, step: 1, u: '%', d: 50 }] },
  { k: 'delay', l: 'ডিলে / ইকো', p: [{ k: 'ms', l: 'সময়', min: 20, max: 1500, step: 10, u: ' ms', d: 350 }, { k: 'fb', l: 'ফিডব্যাক (কতবার ফেরে)', min: 0, max: 90, step: 1, u: '%', d: 35 }, { k: 'mix', l: 'মিশ্রণ', min: 0, max: 100, step: 1, u: '%', d: 30 }] },
  { k: 'reverb', l: 'রিভার্ব', p: [{ k: 'size', l: 'ঘরের আকার', min: .3, max: 8, step: .1, u: ' সে', d: 2.5 }, { k: 'pre', l: 'প্রি-ডিলে', min: 0, max: 200, step: 5, u: ' ms', d: 30 }, { k: 'mix', l: 'মিশ্রণ', min: 0, max: 100, step: 1, u: '%', d: 30 }] },
  { k: 'width', l: 'স্টেরিও চওড়া করা (স্টেরিও রেকর্ডিংয়ে)', p: [{ k: 'w', l: 'চওড়া', min: 0, max: 200, step: 5, u: '%', d: 150 }] },
  { k: 'pan', l: 'প্যান (বাম-ডান)', p: [{ k: 'v', l: 'অবস্থান', min: -100, max: 100, step: 1, u: '', d: 0 }] },
  { k: 'lim', l: 'লিমিটার', p: [{ k: 'ceil', l: 'সর্বোচ্চ সীমা', min: -12, max: 0, step: .5, u: ' dB', d: -1 }, { k: 'rel', l: 'রিলিজ', min: 10, max: 500, step: 5, u: ' ms', d: 60 }] },
];
export const afxDefaults = k => Object.fromEntries(AFX.find(x => x.k === k).p.map(p => [p.k, p.d]));
export const afxActive = A => !!A && !A.off && AFX.some(e => A[e.k] && A[e.k].on);
export const afxTail = A => !A ? 0 : Math.max(A.reverb?.on ? (A.reverb.size || 2.5) + .2 : 0, A.delay?.on ? (A.delay.ms || 350) / 1000 * (1 + 10 * (A.delay.fb || 0) / 100) : 0);

// the browser's compressor adds its own make-up gain (spec: 0.6 × the gain lost at full scale); undo it
const autoMakeup = (thr, ratio) => .6 * thr * (1 - 1 / ratio);
const irs = new WeakMap();
function ir(c, sec) {
  let m = irs.get(c); if (!m) { m = new Map(); irs.set(c, m); }
  const key = sec.toFixed(1); if (m.has(key)) return m.get(key);
  const sr = c.sampleRate, len = Math.max(1, Math.floor(sr * sec)), b = c.createBuffer(2, len, sr), k = 6.9 / sec;
  let seed = 777; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff - 1;
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const t = i / sr, damp = Math.min(.9, .2 + .6 * t / sec); lp = lp * damp + rnd() * (1 - damp); d[i] = lp * Math.exp(-k * t) * 1.6; } }
  m.set(key, b); return b;
}

// Connect `input` through the active effects; returns { out, osc } (osc: LFOs to stop with the clip)
export function buildAfx(c, A, input, gateOK) {
  const osc = [], bq = (type, f, q = .707, g = 0) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.gain.value = g; return x; };
  let last = input;
  const on = k => A[k] && A[k].on, P = k => ({ ...afxDefaults(k), ...A[k] });
  const chain = n => { last.connect(n); last = n; };
  const wetDry = (wetIn, wetOut, mix) => { // returns node mixing dry `last` with wet path
    const sum = c.createGain(), dry = c.createGain(), wet = c.createGain(); dry.gain.value = 1 - mix * .5; wet.gain.value = mix;
    last.connect(dry); dry.connect(sum); last.connect(wetIn); wetOut.connect(wet); wet.connect(sum); last = sum;
  };
  // stereo from here on, so width/pan work on mono recordings too
  const st2 = c.createGain(); st2.channelCount = 2; st2.channelCountMode = 'explicit'; st2.channelInterpretation = 'speakers'; chain(st2);
  if (on('amp')) { const g = c.createGain(); g.gain.value = db2(P('amp').db); chain(g); }
  if (on('hp')) { const p = P('hp'); for (let i = 0; i < p.slope / 12; i++) chain(bq('highpass', p.f)); }
  if (on('lp')) { const p = P('lp'); for (let i = 0; i < p.slope / 12; i++) chain(bq('lowpass', p.f)); }
  if (on('geq')) { const p = P('geq'); GEQ_F.forEach((f, i) => { if (p['g' + i]) chain(bq(i === 0 ? 'lowshelf' : i === 9 ? 'highshelf' : 'peaking', f, 1.4, p['g' + i])); }); }
  if (on('peq')) { const p = P('peq'); for (const b of [1, 2, 3]) if (p['g' + b]) chain(bq('peaking', p['f' + b], p['q' + b], p['g' + b])); }
  if (on('gate') && gateOK) { const p = P('gate'), g = new AudioWorkletNode(c, 'tgate', { outputChannelCount: [2] }); g.parameters.get('thr').value = p.thr; g.parameters.get('range').value = -p.range; chain(g); }
  if (on('comp')) { const p = P('comp'), k = c.createDynamicsCompressor(); k.threshold.value = p.thr; k.ratio.value = p.ratio; k.attack.value = p.att / 1000; k.release.value = p.rel / 1000; k.knee.value = p.knee; chain(k); const g = c.createGain(); g.gain.value = db2(p.mk + autoMakeup(p.thr, p.ratio)); chain(g); }
  const lfo = (rate, depthSec, target) => { const o = c.createOscillator(); o.frequency.value = rate; const g = c.createGain(); g.gain.value = depthSec; o.connect(g); g.connect(target); o.start(); osc.push(o); };
  if (on('chorus')) { const p = P('chorus'), inG = c.createGain(), sum = c.createGain(); sum.gain.value = .6;
    for (const [base, ph] of [[.018, 1], [.026, 1.37]]) { const d = c.createDelay(.1); d.delayTime.value = base; lfo(p.rate * ph, p.depth / 1000, d.delayTime); inG.connect(d); d.connect(sum); }
    wetDry(inG, sum, p.mix / 100); }
  if (on('flanger')) { const p = P('flanger'), d = c.createDelay(.05), fb = c.createGain(), inG = c.createGain(); d.delayTime.value = .001 + p.depth / 2000; fb.gain.value = p.fb / 100 * .95;
    lfo(p.rate, p.depth / 2000, d.delayTime); inG.connect(d); d.connect(fb); fb.connect(d); wetDry(inG, d, p.mix / 100); }
  if (on('delay')) { const p = P('delay'), d = c.createDelay(2), fb = c.createGain(), inG = c.createGain(), o = c.createGain(); d.delayTime.value = p.ms / 1000; fb.gain.value = p.fb / 100 * .95;
    inG.connect(d); d.connect(fb); fb.connect(d); d.connect(o); wetDry(inG, o, p.mix / 100); }
  if (on('reverb')) { const p = P('reverb'), pd = c.createDelay(1), cv = c.createConvolver(); pd.delayTime.value = p.pre / 1000; cv.normalize = true; cv.buffer = ir(c, p.size); pd.connect(cv); wetDry(pd, cv, p.mix / 100 * 1.2); }
  if (on('width')) { const p = P('width'), w = p.w / 100, sp = c.createChannelSplitter(2), mg = c.createChannelMerger(2);
    // mid/side: L' = M + wS, R' = M - wS
    last.connect(sp);
    const mk = (src, ch, gain, dst, i) => { const g = c.createGain(); g.gain.value = gain; sp.connect(g, ch); g.connect(dst, 0, i); };
    mk(sp, 0, (1 + w) / 2, mg, 0); mk(sp, 1, (1 - w) / 2, mg, 0); mk(sp, 1, (1 + w) / 2, mg, 1); mk(sp, 0, (1 - w) / 2, mg, 1);
    last = mg; }
  if (on('pan')) { const p = c.createStereoPanner(); p.pan.value = P('pan').v / 100; chain(p); }
  if (on('lim')) { const p = P('lim'), k = c.createDynamicsCompressor(); k.threshold.value = p.ceil; k.knee.value = 0; k.ratio.value = 20; k.attack.value = .001; k.release.value = p.rel / 1000; chain(k); const g = c.createGain(); g.gain.value = db2(autoMakeup(p.ceil, 20)); chain(g); }
  return { out: last, osc };
}
