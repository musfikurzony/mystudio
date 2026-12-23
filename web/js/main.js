// App wiring: panels, inspector, preview overlay, keyboard, export dialog.
import {
  st, scheduleSave, saveMediaBlob, beforeCommit, onChange, commit, emit, undo, redo, canUndo, canRedo, uid, findClip, removeClip, splitClip, addClip, mkTrack, insertTrack,
  projectDuration, contentDuration, newProject, resetHistory, loadSaved, clearSaved, saveNow, clipKind, accepts, freeStart, KIND_NAMES
} from './state.js';
import { importFile, restoreMedia, mediaDur, audioCtx, decodeAudio } from './media.js';
import { initTimeline, render as renderTL, setPlayhead, follow, zoom, fit, fmtTime, setRange } from './timeline.js';
import { AFX, afxDefaults, GEQ_F } from './fxchain.js';
import { reverse as dspReverse, stretch, pitchShift, slice, stats, silences, bpm as dspBpm, spectrum, drawSpectrogram, zip } from './dsp.js';
import { mixOffline, toWav } from './audio.js';
import * as pv from './preview.js';
import { FONTS, FX_NAMES, LOOKS, visualRect, fxRect, textLayout, activeAt, wmValid } from './render.js';
import { learnWatermark } from './wmlearn.js';
import { ltas, matchGains, drawCurve, describe } from './refmatch.js';
import { ENH_PRESETS, ENH_CTL } from './audio.js';
import { APP_VERSION, APP_DATE, APP_CREDIT, APP_COPY, VERSION_BN } from './version.js';
import { ensureAi } from './denoise.js';
import { parseLocal, askClaude, SURA_BN } from './command.js';
import { loadIndex, loadSurah, envelope, speechSegments, align, wrap, letters, arDigits, bnDigits, TAAWWUDH, TAAWWUDH_BN } from './ayah.js';
import { TRANS, TRANS_ICON, prevTouching } from './trans.js';
import { STICKERS, STICKER_CATS, SHAPES, ANIM_IN, ANIM_HOLD, ANIM_OUT, newGfx, gfxCorners, toLocal, tileSVG, gfxLabel, boxed } from './gfx.js';
import { VIZ, BACKS, vizTile } from './viz.js';
import { exportVideo, exportAudio, exportStill, saveBlob, capabilities, audioFormats, grabFrames } from './export.js';
import { THUMB_TPL, THUMB_SIZES, thumbDefaults, drawThumb, frameScore, thumbBlob } from './thumb.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT = 0;
function toast(t, ms = 3500) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms); }
function confirmBox(text) { return new Promise(res => { const d = $('confirmDlg'); $('confirmText').textContent = text; d.onclose = () => res(d.returnValue === 'yes'); d.showModal(); }); }

// ---------- time display ----------
let lastFollow = 0;
function onTime(t) {
  setPlayhead(t); $('time').textContent = `${fmtTime(t)} / ${fmtTime(projectDuration())}`;
  if (pv.isPlaying() && performance.now() - lastFollow > 300) { follow(t); lastFollow = performance.now(); }
  drawOverlay();
}
setInterval(() => { const m = pv.level(); $('meter').firstElementChild.style.width = Math.max(0, Math.min(100, (20 * Math.log10(m + 1e-9) + 48) / 48 * 100)) + '%'; }, 60);

// ---------- import ----------
async function importFiles(files) {
  const list = [...files]; if (!list.length) return;
  let added = 0;
  for (const f of list) {
    toast(`লোড হচ্ছে: ${f.name}`, 60000);
    try {
      const meta = await importFile(f); added++;
      const firstVisual = !st.p.tracks.some(t => (t.kind === 'video') && t.clips.length);
      if (meta.kind === 'video' && firstVisual && meta.w && meta.h) { st.p.w = Math.round(meta.w / 2) * 2; st.p.h = Math.round(meta.h / 2) * 2; pv.resize(); }
      addMediaToTimeline(meta.id, false);
    } catch (e) { toast(e.message === 'decode' ? `${f.name}: এই ফরম্যাটের শব্দ ব্রাউজার পড়তে পারছে না (যেমন WMA বা CAF)। রেকর্ডারে M4A বা MP3 বেছে নিন।` : `এই ফাইলটি খোলা গেল না: ${f.name}`, 7000); console.warn(e); }
  }
  if (added) { commit('all'); toast(`${added}টি ফাইল যোগ হয়েছে`); if (st.p.tracks.some(t => t.clips.length)) fit(); }
}
function addMediaToTimeline(id, doCommit = true) {
  const meta = st.p.media[id]; if (!meta) return;
  const kind = meta.kind === 'audio' ? 'audio' : 'video';
  let tr = st.p.tracks.find(t => t.kind === kind && !t.locked); if (!tr) { tr = mkTrack(kind); insertTrack(tr); }
  const dur = mediaDur(meta);
  const end = tr.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0);
  const start = tr.clips.length ? (st.t >= end - .01 || st.t === 0 ? end : freeStart(tr, st.t, dur)) : 0;
  const clip = { id: uid(), media: id, start, dur, in: 0, vol: 1, fadeIn: 0, fadeOut: 0 };
  if (kind === 'video') Object.assign(clip, { fit: 'contain', scale: 1, x: 0, y: 0, opacity: 1 });
  if (meta.kind === 'image') delete clip.in;
  addClip(tr, clip); st.sel = clip.id; st.selTrack = null;
  if (doCommit) { commit('all'); pv.refresh(); }
}
for (const id of ['fileIn', 'fileIn2']) $(id).addEventListener('change', e => { importFiles(e.target.files); e.target.value = ''; });
for (const el of [$('drop'), $('stage'), document.body]) {
  el.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('drop').classList.add('over'); } });
  el.addEventListener('dragleave', () => $('drop').classList.remove('over'));
  el.addEventListener('drop', e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); $('drop').classList.remove('over'); importFiles(e.dataTransfer.files); });
}

function renderMedia() {
  const items = Object.values(st.p.media);
  $('mediaList').innerHTML = items.map(m => {
    const rt = st.media[m.id], th = rt && rt.thumb ? `style="background-image:url('${rt.thumb}')"` : '';
    const kn = m.kind === 'video' ? 'ভিডিও' : m.kind === 'audio' ? 'অডিও' : 'ছবি';
    return `<li data-id="${m.id}"><div class="th" ${th}>${rt && rt.thumb ? '' : kn}</div>
      <div><div class="nm" title="${esc(m.name)}">${esc(m.name)}</div><div class="meta">${kn}${m.duration ? ' · ' + fmtTime(m.duration) : ''}${rt ? '' : ' · পাওয়া যায়নি'}</div></div>
      <div class="acts"><button data-a="add" title="টাইমলাইনে যোগ করুন"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
      <button data-a="del" title="মুছুন"><svg viewBox="0 0 24 24"><path d="M4 7h16M6 7l1 13h10l1-13"/></svg></button></div></li>`;
  }).join('');
}
$('mediaList').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const id = b.closest('li').dataset.id;
  if (b.dataset.a === 'add') addMediaToTimeline(id);
  else if (await confirmBox('এই ফাইল আর টাইমলাইনে এর সব ক্লিপ মুছে ফেলবেন?')) {
    for (const tr of st.p.tracks) tr.clips = tr.clips.filter(c => c.media !== id);
    delete st.p.media[id]; commit('all'); pv.refresh();
  }
});

// ---------- text, fx, sound presets ----------
const TEXT_PRESETS = [
  { n: 'আরবি আয়াত', d: 'بِسْمِ ٱللَّهِ', ar: true, c: { text: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', font: 'Amiri', size: 58, weight: 700, color: '#ffffff', y: .32, shadow: true } },
  { n: 'বাংলা অর্থ', d: 'আয়াতের অনুবাদ', c: { text: 'পরম করুণাময় অতি দয়ালু আল্লাহর নামে', font: 'Kalpurush', size: 34, weight: 600, color: '#ffffff', y: .47, shadow: true } },
  { n: 'আয়াত + অর্থ', d: 'দুটো একসাথে', both: true },
  { n: 'শিরোনাম', d: 'সূরার নাম', c: { text: 'সূরা আল-মু\'মিনূন', font: 'Kalpurush', size: 60, weight: 700, color: '#f2c14e', y: .14, shadow: true } },
  { n: 'নাম / চ্যানেল', d: 'নিচে ছোট লেখা', c: { text: 'তেলাওয়াত: আপনার নাম', font: 'Kalpurush', size: 26, weight: 600, color: '#ffffff', y: .9, bg: '#000000', bgA: .45 } },
  { n: 'সাধারণ লেখা', d: 'যা খুশি লিখুন', c: { text: 'আপনার লেখা', font: 'Kalpurush', size: 44, weight: 700, color: '#ffffff', y: .5, strokeW: 2, stroke: '#000000' } },
];
$('textPresets').innerHTML = TEXT_PRESETS.map((p, i) => `<button class="preset" data-i="${i}"><b>${p.n}</b><small class="${p.ar ? 'ar' : ''}">${p.d}</small></button>`).join('');
function placeOnFreeTrack(kind, clip) {
  let tr = st.p.tracks.find(t => t.kind === kind && !t.locked && !t.clips.some(c => c.start < clip.start + clip.dur && clip.start < c.start + c.dur));
  if (!tr) { tr = mkTrack(kind); insertTrack(tr); }
  addClip(tr, clip); return tr;
}
const baseText = () => ({ id: uid(), start: st.t, dur: 5, x: .5, y: .5, size: 44, font: 'Kalpurush', weight: 700, color: '#ffffff', strokeW: 0, stroke: '#000000', shadow: false, bg: '', bgA: .5, lineH: 1.35, fadeIn: .4, fadeOut: .4 });
$('textPresets').addEventListener('click', e => {
  const b = e.target.closest('.preset'); if (!b) return; const p = TEXT_PRESETS[+b.dataset.i];
  const list = p.both ? [TEXT_PRESETS[0].c, TEXT_PRESETS[1].c] : [p.c];
  let last = null; for (const c of list) { last = { ...baseText(), ...c }; placeOnFreeTrack('text', last); }
  st.sel = last.id; commit('all'); pv.draw(); showInspectorOnMobile();
});
const FX_PRESETS = [
  { fx: 'delogo', d: 'লোগো/লেখা মুছে আশপাশের রঙে ভরে দেয়', r: { x: .7, y: .85, w: .27, h: .11 }, amt: 20, whole: true },
  { fx: 'blur', d: 'মুখ, নম্বর বা কোনো জিনিস ঝাপসা', r: { x: .38, y: .32, w: .24, h: .3 }, amt: 50 },
  { fx: 'pixelate', d: 'চৌকো চৌকো মোজাইক', r: { x: .38, y: .32, w: .24, h: .3 }, amt: 50 },
  { fx: 'box', d: 'রঙ দিয়ে পুরো ঢেকে দিন', r: { x: .7, y: .85, w: .27, h: .11 }, amt: 100, color: '#000000' },
];
$('fxPresets').innerHTML = FX_PRESETS.map((p, i) => `<button class="preset" data-i="${i}"><b>${FX_NAMES[p.fx]}</b><small>${p.d}</small></button>`).join('');
$('fxPresets').addEventListener('click', e => {
  const b = e.target.closest('.preset'); if (!b) return; const p = FX_PRESETS[+b.dataset.i];
  const whole = p.whole && contentDuration() > 0;
  const clip = { id: uid(), fx: p.fx, ...p.r, amt: p.amt, color: p.color || '#000000', start: whole ? 0 : st.t, dur: whole ? contentDuration() : 5, fadeIn: 0, fadeOut: 0 };
  placeOnFreeTrack('fx', clip); st.sel = clip.id; commit('all'); pv.draw(); showInspectorOnMobile();
  if (p.fx === 'delogo') toast('প্রিভিউতে হলুদ বক্সটা টেনে ওয়াটারমার্কের উপর বসান, তারপর ডানে "ওয়াটারমার্ক মেপে পরিষ্কার মুছুন" চাপুন।', 6000);
});
// the user's own sound presets live in localStorage and join the built-in list
const SND_KEY = 'ts.sndp';
function loadMySounds() { let a = []; try { a = JSON.parse(localStorage.getItem(SND_KEY) || '[]'); } catch (e) { } for (const k of Object.keys(ENH_PRESETS)) if (k.startsWith('u_')) delete ENH_PRESETS[k]; for (const p of a) ENH_PRESETS[p.k] = { n: p.n, d: 'নিজের প্রিসেট', s: p.s, mine: true }; return a; }
function renderEnhPresets() {
  loadMySounds();
  $('enhPresets').innerHTML = Object.entries(ENH_PRESETS).map(([k, p]) => `<button class="preset${p.mine ? ' mine' : ''}" data-k="${k}"><b>${p.mine ? '⭐ ' : ''}${p.n}</b><small>${p.d || 'প্রতিধ্বনি ' + bnDigits(p.s.rev) + '%' + (p.s.echo ? ', ইকো ' + bnDigits(p.s.echo) + '%' : '')}</small>${p.mine ? '<span class="x" data-del="' + k + '" title="মুছুন">✕</span>' : ''}</button>`).join('');
}
renderEnhPresets();
$('sndSave').onclick = () => {
  const c = soundTargets().find(c => c.enh); if (!c) return toast('আগে কোনো ক্লিপে সাউন্ড প্রিসেট লাগান, স্লাইডার দিয়ে মনের মতো করুন, তারপর রাখুন।', 6000);
  const n = (prompt('প্রিসেটের নাম দিন:', 'আমার তেলাওয়াত') || '').trim(); if (!n) return;
  const sv = {}; for (const ct of ENH_CTL) if (ct.k in c.enh && !ct.only) sv[ct.k] = c.enh[ct.k];
  const a = loadMySounds(), k = 'u_' + Date.now().toString(36); a.push({ k, n, s: sv }); localStorage.setItem(SND_KEY, JSON.stringify(a));
  c.enh.preset = k; commit('clips'); renderEnhPresets(); toast(`"${n}" নিজের প্রিসেট হিসেবে রাখা হয়েছে`);
};
function soundTargets() {
  const f = st.sel && findClip(st.sel);
  if (f && (f.track.kind === 'audio' || f.track.kind === 'video') && f.clip.media && st.media[f.clip.media]?.buffer) return [f.clip];
  const all = []; for (const tr of st.p.tracks) if (tr.kind === 'audio' || tr.kind === 'video') for (const c of tr.clips) if (st.media[c.media]?.buffer) all.push(c);
  return all;
}
$('enhPresets').addEventListener('click', e => {
  const del = e.target.closest('[data-del]'); if (del) { e.stopPropagation(); const k = del.dataset.del; if (!confirm(`"${ENH_PRESETS[k]?.n}" প্রিসেট মুছবেন?`)) return; localStorage.setItem(SND_KEY, JSON.stringify(loadMySounds().filter(p => p.k !== k))); renderEnhPresets(); return; }
  const b = e.target.closest('.preset'); if (!b) return; const ts = soundTargets();
  if (!ts.length) return toast('শব্দসহ কোনো ক্লিপ নেই।');
  for (const c of ts) { const keep = c.enh && c.enh.match ? { match: c.enh.match, mamt: c.enh.mamt } : {}; c.enh = { preset: b.dataset.k, ...ENH_PRESETS[b.dataset.k].s, ...keep }; }
  commit('clips'); pv.refresh(); toast(`${ts.length}টি ক্লিপে "${ENH_PRESETS[b.dataset.k].n}" সাউন্ড লাগানো হয়েছে`);
});
$('refJump').onclick = () => { $('refSec').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('refSec').classList.add('flash'); setTimeout(() => $('refSec').classList.remove('flash'), 1500); };
$('enhOff').onclick = () => { const ts = soundTargets(); for (const c of ts) c.enh = null; commit('clips'); pv.refresh(); toast('সাউন্ড উন্নতি বন্ধ করা হয়েছে'); };

// ---------- reference match ----------
const bnum = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
let refBuf = null, refSrc = null; // the reference audio itself, kept only for this session
function refPanel(c) {
  const r = st.p.ref; $('refInfo').textContent = r ? `রেফারেন্স: ${r.name}` : 'কোনো রেফারেন্স দেওয়া হয়নি।'; $('refApply').disabled = !r;
  const ts = soundTargets(), mc = c && c.enh && c.enh.match ? c : ts.find(x => x.enh && x.enh.match);
  const m = mc && mc.enh.match;
  $('refCurve').hidden = $('refHow').hidden = $('refAB').hidden = $('refNow').hidden = !m;
  $('refSum').textContent = m ? 'আপনার কণ্ঠে বসানো EQ: ' + describe(m) : '';
  if (m) {
    drawCurve($('refCurve'), m, (mc.enh.mamt ?? 100) / 100);
    const off = !!mc.enh.mOff;
    $('refNow').textContent = off ? 'এখন শুনছেন: আসল কণ্ঠ (ম্যাচ বন্ধ)' : `এখন শুনছেন: রেফারেন্সের মতো মেলানো কণ্ঠ ✓ (${bnum(mc.enh.mamt ?? 100)}%)`;
    $('refNow').classList.toggle('off', off);
    $('refToggle').textContent = off ? '🔁 মেলানো কণ্ঠ শুনুন' : '🔁 আসল কণ্ঠ শুনুন';
  }
  $('refPlay').disabled = !refBuf; $('refPlay').title = refBuf ? '' : 'রেফারেন্স ফাইলটা আবার দিলে শোনা যাবে';
  $('refPlay').textContent = refSrc ? '⏹ রেফারেন্স থামান' : '▶ রেফারেন্স শুনুন';
}
$('refIn').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  toast('রেফারেন্স মাপা হচ্ছে…', 20000);
  const buf = await decodeAudio(file);
  const sp = buf && ltas(buf);
  if (!sp) return toast('এই ফাইল থেকে অডিও পড়া গেল না।');
  refBuf = buf;
  st.p.ref = { name: file.name, f: sp.f.map(v => Math.round(v)), db: sp.db.map(v => Math.round(v * 10) / 10) };
  commit('all'); refPanel(); toast('রেফারেন্স মাপা হয়েছে। এবার "আমার কণ্ঠ মেলান" চাপুন।');
};
// One measurement per recording (not per piece), so split pieces of the same recording sound the same,
// and pressing the button again gives exactly the same result.
function mediaSpectrum(id, useAi) {
  const m = st.media[id]; const buf = (useAi && m.aiBuf) || m.buffer; return ltas(buf);
}
$('refApply').onclick = () => {
  const r = st.p.ref; if (!r) return; const ts = soundTargets(); if (!ts.length) return toast('শব্দসহ কোনো ক্লিপ নেই।');
  const cache = {}; let done = 0, changed = 0;
  for (const c of ts) {
    const m = st.media[c.media]; if (!m || !m.buffer) continue;
    const key = c.media + (c.ai > 0 ? ':ai' : '');
    const mine = cache[key] || (cache[key] = mediaSpectrum(c.media, c.ai > 0)); if (!mine) continue;
    const match = matchGains(r, mine), base = c.enh || { ...ENH_PRESETS.masjid.s }; // no sound yet: start from the mosque reverb
    if (c.enh && c.enh.match && JSON.stringify(c.enh.match) === JSON.stringify(match) && !c.enh.mOff) { done++; continue; }
    // the match takes over the tone controls; noise, level, reverb and echo stay as they were
    c.enh = { ...base, preset: 'custom', body: 0, mud: 0, pres: 0, air: 0, drive: base.drive || 0, match, mamt: base.mamt ?? 100, mOff: false };
    done++; changed++;
  }
  if (!done) return toast('ক্লিপগুলো খুব ছোট বা নিঃশব্দ, মাপা গেল না।');
  if (!changed) { refPanel(); return toast('আগেই মেলানো আছে, আবার চাপলে কিছু বদলায় না। তুলনা করতে "আসল কণ্ঠ শুনুন" চাপুন।', 6000); }
  commit('clips'); pv.refresh(); refPanel(ts[0]);
  $('refCurve').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  toast(`${bnum(changed)}টি ক্লিপে রেফারেন্সের আওয়াজের ভারসাম্য বসানো হয়েছে। "আসল কণ্ঠ শুনুন" চেপে আগে-পরে তুলনা করুন।`, 6000);
};
$('refToggle').onclick = () => {
  const ts = soundTargets().filter(c => c.enh && c.enh.match); if (!ts.length) return;
  const off = !ts[0].enh.mOff; for (const c of ts) c.enh.mOff = off;
  commit('clips'); pv.refresh(); refPanel(ts[0]);
};
function stopRef() { if (refSrc) { try { refSrc.stop(); } catch (e) { } refSrc = null; } refPanel(); }
$('refPlay').onclick = () => {
  if (refSrc) return stopRef(); if (!refBuf) return;
  if (pv.isPlaying()) pv.pause();
  const c = audioCtx(); c.resume(); refSrc = c.createBufferSource(); refSrc.buffer = refBuf;
  const g = c.createGain(); g.gain.value = .8; refSrc.connect(g); g.connect(c.destination);
  refSrc.onended = () => { refSrc = null; refPanel(); }; refSrc.start(); refPanel();
};

// ---------- auto ayah subtitles ----------
let ayIdx = null;
loadIndex().then(ix => {
  ayIdx = ix;
  $('aySura').innerHTML = ix.map((x, i) => `<option value="${i + 1}">${bnDigits(i + 1)}. ${x.n} (${x.bn}) · ${bnDigits(x.v)} আয়াত</option>`).join('');
  $('aySura').value = '114'; $('aySura').onchange();
}).catch(() => { $('ayInfo').textContent = 'সূরার তালিকা লোড হয়নি।'; });
$('aySura').onchange = () => {
  const n = +$('aySura').value, v = ayIdx ? ayIdx[n - 1].v : 1;
  $('ayFrom').max = $('ayTo').max = v; $('ayFrom').value = 1; $('ayTo').value = '';
  $('ayBas').checked = n !== 9 && n !== 1; $('ayBas').disabled = n === 1;
};
// many reciters say bismillah even when starting mid-surah, so the box keeps the user's choice
$('ayFrom').onchange = () => { if (+$('aySura').value === 9 || +$('aySura').value === 1) $('ayBas').checked = false; };
const ayCtx = document.createElement('canvas').getContext('2d');
function ayLines(text, font, size, maxLines, minSize) {
  const W = st.p.w, H = st.p.h, maxW = W * .9;
  for (let sz = size; ; sz -= 2) {
    ayCtx.font = `700 ${sz * H / 720}px "${font}", "Noto Naskh Arabic", "Kalpurush", sans-serif`;
    const lines = wrap(ayCtx, text, maxW);
    if (lines.length <= maxLines || sz <= minSize) return { text: lines.join('\n'), size: sz, n: lines.length };
  }
}
async function ayItems({ sura, from, to, taw, bas }) {
  lastSura = sura;
  const verses = await loadSurah(sura); to = Math.min(to, verses.length); from = Math.max(1, Math.min(from, to));
  const items = [];
  if (taw) items.push({ ar: TAAWWUDH, bn: TAAWWUDH_BN });
  if (bas && sura !== 1 && sura !== 9) { const b = (await loadSurah(1))[0]; items.push({ ar: b[0], bn: b[1] }); }
  for (let k = from; k <= to; k++) items.push({ k, ar: verses[k - 1][0] + ' ﴿' + arDigits(k) + '﴾', bn: verses[k - 1][1] + ' (' + bnDigits(k) + ')', w0: verses[k - 1][0] });
  for (const it of items) it.w = letters(it.w0 || it.ar);
  return items;
}
// letters recited per second of sound: the user's own recordings measure 0.9 (very long madd)
// to 2.7 (murattal); faster than ~7 is not possible, so the chosen range must be too long
const RATE = 2.6, RATE_MAX = 7;
export async function autoAyat(opt) {
  const segs = speechSegments(envelope());
  if (!segs.length) throw new Error('nosound');
  const speech = segs.reduce((a, g) => a + g.e - g.s, 0);
  let items = await ayItems(opt), guessed = false, asked = opt.to;
  const tooMany = items.reduce((a, b) => a + b.w, 0) / speech > RATE_MAX || items.length > segs.length * 3;
  if (!opt.to || tooMany) { // find the last ayah from how long the recitation is
    const verses = await loadSurah(opt.sura), all = await ayItems({ ...opt, to: verses.length });
    let L = 0, k = 0; const want = speech * RATE;
    for (; k < all.length; k++) { if (L + all[k].w / 2 > want && k > 0) break; L += all[k].w; }
    items = all.slice(0, Math.max(1, k)); guessed = true;
  }
  const last = items[items.length - 1].k;
  const tm = align(items, segs); if (!tm) throw new Error('align');
  await placeAyat(items, tm, opt.bn);
  return { n: items.length, segs: segs.length, times: tm, rough: !!tm.rough, guessed, asked, last, tooMany };
}
async function placeAyat(items, tm, bn) {
  // remove earlier automatic subtitles
  for (const tr of st.p.tracks) tr.clips = tr.clips.filter(c => !c.auto);
  st.p.tracks = st.p.tracks.filter(tr => !(tr.auto && !tr.clips.length));
  const mk = (name, auto) => { let tr = st.p.tracks.find(t => t.auto === auto); if (!tr) { tr = mkTrack('text', name); tr.auto = auto; insertTrack(tr); } return tr; };
  const tAr = mk('আয়াত (আরবি)', 'ar'), tBn = bn ? mk('অর্থ (বাংলা)', 'bn') : null;
  tAr.name = 'আয়াত (আরবি)'; if (tBn) tBn.name = 'অর্থ (বাংলা)';
  await document.fonts.load('56px "Amiri Quran"').catch(() => { });
  const H = st.p.h;
  items.forEach((it, i) => {
    const s = Math.max(0, tm[i].s - .15), next = i + 1 < items.length ? tm[i + 1].s - .15 : tm[i].e + 1.2;
    const e = next - tm[i].e > 6 ? tm[i].e + 1.5 : next, dur = Math.max(.5, e - s);
    const A = ayLines(it.ar, 'Amiri Quran', 56, 3, 34), B = bn ? ayLines(it.bn, 'Kalpurush', 34, 3, 24) : null;
    const hA = A.n * A.size * 1.5 / 720, hB = B ? B.n * B.size * 1.35 / 720 : 0, gap = .04;
    const sty = st.p.style || {}, top = Math.max(.06, Math.min(.94 - (hA + gap + hB), (sty.ayY ?? .42) - (hA + gap + hB) / 2));
    const base = { start: s, dur, x: .5, weight: 700, color: '#ffffff', strokeW: 0, stroke: '#000000', shadow: true, bg: '', bgA: .5, fadeIn: .3, fadeOut: .3, auto: true };
    const sb = { bg: sty.bg || '', bgA: sty.bgA ?? .5 }, shl = sty.hl ? { hl: sty.hl, hlColor: sty.hlColor, hlBox: !!sty.hlBox } : {};
    const split = sty.bnY != null, cl = (v, h) => Math.max(.04 + h / 2, Math.min(.96 - h / 2, v));
    addClip(tAr, { ...base, ...sb, ...shl, color: sty.arColor || '#ffffff', ak: i, id: uid(), text: A.text, font: 'Amiri Quran', size: A.size, weight: 400, lineH: 1.6, y: split ? cl(sty.ayY, hA) : top + hA / 2 });
    if (B) addClip(tBn, { ...base, ...sb, color: sty.bnColor || '#ffffff', ak: i, id: uid(), text: B.text, font: 'Kalpurush', size: B.size, lineH: 1.35, y: split ? cl(sty.bnY, hB) : top + hA + gap + hB / 2 });
  });
  if (st.p.tpl && TEMPLATES[st.p.tpl]?.title) tplTitle(TEMPLATES[st.p.tpl]);
  commit('all'); pv.draw();
}
const ayOpt = () => ({ sura: +$('aySura').value, from: +$('ayFrom').value, to: +$('ayTo').value || 0, taw: $('ayTaw').checked, bas: $('ayBas').checked, bn: $('ayBn').checked });
$('ayGo').onclick = async () => {
  $('ayGo').disabled = true; $('ayInfo').textContent = 'শুনে মেলানো হচ্ছে…';
  try {
    const r = await autoAyat(ayOpt());
    if (r.guessed && r.last) $('ayTo').value = r.last;
    const g = !r.guessed ? '' : r.tooMany
      ? `আপনি ${bnDigits(r.asked)} পর্যন্ত বেছেছিলেন, কিন্তু এত আয়াত ${bnDigits(Math.round(contentDuration()))} সেকেন্ডে পড়া সম্ভব নয়। তেলাওয়াতের দৈর্ঘ্য দেখে মনে হচ্ছে আপনি ${bnDigits(r.last)} নম্বর আয়াত পর্যন্ত পড়েছেন, সেভাবে বসানো হয়েছে। ভুল হলে "শেষ আয়াত" ঠিক করে আবার চাপুন। `
      : `তেলাওয়াতের দৈর্ঘ্য দেখে শেষ আয়াত ধরা হয়েছে ${bnDigits(r.last)}। ভুল হলে "শেষ আয়াত" ঠিক করে আবার চাপুন। `;
    $('ayInfo').textContent = g + (r.rough
      ? `${bnDigits(r.n)}টি অংশ বসানো হয়েছে, তবে বিরতিগুলো আয়াতের সাথে পুরোপুরি মেলেনি, তাই সময় আন্দাজে ভাগ করা হয়েছে। সূরা ও আয়াতের সংখ্যা ঠিক আছে কিনা দেখুন, অথবা নিচের "ট্যাপ করে বসান" দিয়ে নিজে মিলিয়ে নিন।`
      : `${bnDigits(r.n)}টি অংশ বসানো হয়েছে (তেলাওয়াতে ${bnDigits(r.segs)}টি বিরতি-অংশ পাওয়া গেছে)। চালিয়ে দেখুন; কোথাও আগে-পরে হলে ক্লিপের কিনারা টেনে ঠিক করুন।`);
    toast(r.rough ? 'আয়াত আন্দাজে বসানো হয়েছে, একবার মিলিয়ে দেখুন' : 'আয়াত বসানো হয়েছে');
  } catch (e) {
    console.error(e);
    $('ayInfo').textContent = e.message === 'nosound' ? 'টাইমলাইনে তেলাওয়াতের অডিও পাওয়া যায়নি, অথবা অডিওটা মিউট করা। আগে অডিও বা ভিডিও যোগ করুন।' : 'মেলানো গেল না। নিচের "ট্যাপ করে বসান" দিয়ে নিজে মিলিয়ে নিন।';
  } finally { $('ayGo').disabled = false; }
};
// tap mode: the recitation plays and the user taps at the start of each ayah
let tap = null;
function tapLabel() { if (!tap) return; const it = tap.items[tap.i]; $('ayTap').textContent = it ? `👆 এখন শুরু: ${tap.i + 1}/${tap.items.length} (চাপুন বা N)` : 'শেষ করুন'; $('ayInfo').textContent = it ? 'পরের অংশ: ' + it.ar.slice(0, 60) : 'সব অংশ নেওয়া হয়েছে। "শেষ" চাপুন বা তেলাওয়াত শেষ হলে থামান।'; }
async function tapStart() {
  const items = await ayItems(ayOpt());
  tap = { items, t: [], i: 0, bn: $('ayBn').checked }; $('ayTapEnd').hidden = false;
  if (!pv.isPlaying()) { if (st.t >= contentDuration() - .5) pv.seek(0); pv.play(); }
  tapLabel(); toast('প্রতিটা আয়াত শুরু হওয়ার মুহূর্তে বোতাম বা N চাপুন।', 6000);
}
function tapMark() { if (!tap) return tapStart(); if (tap.i < tap.items.length) { tap.t.push(st.t); tap.i++; } tapLabel(); if (tap.i >= tap.items.length) $('ayTap').textContent = '✓ শেষ'; }
async function tapEnd() {
  if (!tap) return; const T = tap; tap = null; $('ayTapEnd').hidden = true; $('ayTap').textContent = '👆 ট্যাপ করে বসান'; pv.pause && pv.pause();
  if (!T.t.length) { $('ayInfo').textContent = 'কোনো ট্যাপ নেওয়া হয়নি।'; return; }
  const items = T.items.slice(0, T.t.length), end = Math.max(st.t, T.t[T.t.length - 1] + 2);
  const tm = items.map((_, i) => ({ s: T.t[i] + .15, e: (i + 1 < T.t.length ? T.t[i + 1] : end) }));
  await placeAyat(items, tm, T.bn);
  $('ayInfo').textContent = `${bnDigits(items.length)}টি অংশ আপনার ট্যাপ অনুযায়ী বসানো হয়েছে।`; toast('আয়াত বসানো হয়েছে');
}
$('ayTap').onclick = () => { if (!tap) tapStart(); else if (tap.i >= tap.items.length) tapEnd(); else tapMark(); };
$('ayTapEnd').onclick = () => tapEnd();
document.addEventListener('keydown', e => { if (tap && (e.key === 'n' || e.key === 'N') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); tapMark(); } });

// ---------- voice recording ----------
let rec = null;
$('recBtn').onclick = async () => {
  if (rec) { rec.mr.stop(); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
  catch (e) { $('recInfo').textContent = 'মাইক চালু করা গেল না। ব্রাউজারে মাইকের অনুমতি দিন। (Claude-এর ভেতরে খোলা অ্যাপে মাইক বন্ধ থাকে; mystudio-be6.pages.dev থেকে খুলুন।)'; return; }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [], at = st.t, t0 = performance.now();
  rec = { mr }; mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  const tick = setInterval(() => { $('recInfo').textContent = 'রেকর্ড হচ্ছে… ' + fmtTime((performance.now() - t0) / 1000); }, 250);
  mr.onstop = async () => {
    clearInterval(tick); stream.getTracks().forEach(t => t.stop()); rec = null;
    $('recBtn').classList.remove('on'); $('recBtn').textContent = '● রেকর্ড শুরু';
    if ($('recPlay').checked && pv.isPlaying()) pv.pause();
    const n = Object.values(st.p.media).filter(m => /^ভয়েস/.test(m.name)).length + 1;
    const ext = (mr.mimeType || type).includes('mp4') ? 'm4a' : (mr.mimeType || type).includes('ogg') ? 'ogg' : 'webm';
    const file = new File(chunks, `ভয়েস ${bnum(n)}.${ext}`, { type: mr.mimeType || type });
    $('recInfo').textContent = 'যোগ করা হচ্ছে…';
    try {
      const meta = await importFile(file);
      const tr = mkTrack('audio'); insertTrack(tr); tr.name = 'ভয়েস ' + bnum(n);
      const clip = { id: uid(), media: meta.id, start: at, dur: mediaDur(meta), in: 0, vol: 1, fadeIn: 0, fadeOut: 0 };
      addClip(tr, clip); st.sel = clip.id; commit('all'); pv.refresh();
      $('recInfo').textContent = `রেকর্ড যোগ হয়েছে (${fmtTime(clip.dur)})। সাউন্ড ট্যাব থেকে প্রিসেট দিন, যেমন "পডকাস্ট ক্লিয়ার" বা "মসজিদ"।`;
    } catch (e) { console.warn(e); $('recInfo').textContent = 'রেকর্ড পড়া গেল না।'; }
  };
  mr.start(500); $('recBtn').classList.add('on'); $('recBtn').textContent = '■ রেকর্ড থামান';
  if ($('recPlay').checked && !pv.isPlaying()) pv.play();
};

// ---------- shorten long pauses ----------
const silLbl = () => { $('silMinV').textContent = bnum(+$('silMin').value / 10) + ' সেকেন্ড'; $('silKeepV').textContent = bnum(+$('silKeep').value / 10) + ' সেকেন্ড'; };
$('silMin').oninput = $('silKeep').oninput = silLbl; silLbl();
export function trimPauses(c, tr, minGap, keep) {
  const segs = speechSegments(envelope(c.start, c.start + c.dur, c));
  if (segs.length < 2) return 0;
  const sp = c.speed || 1, cuts = [];
  for (let i = 0; i + 1 < segs.length; i++) {
    const a = segs[i].e, b = segs[i + 1].s;
    if (b - a > minGap) cuts.push([a + keep / 2, b - keep / 2]);
  }
  if (!cuts.length) return 0;
  const pieces = []; let from = c.start;
  for (const [a, b] of cuts) { pieces.push([from, a]); from = b; }
  pieces.push([from, c.start + c.dur]);
  const end0 = c.start + c.dur, i0 = tr.clips.indexOf(c); tr.clips.splice(i0, 1);
  let pos = c.start;
  pieces.forEach(([a, b], k) => {
    const n = { ...c, id: k ? uid() : c.id, start: pos, dur: b - a, in: (c.in || 0) + (a - c.start) * sp };
    if (k) delete n.tr; if (k) n.fadeIn = 0; if (k < pieces.length - 1) n.fadeOut = 0;
    tr.clips.push(n); pos += b - a;
  });
  const removed = end0 - pos;
  for (const x of tr.clips) if (x.start >= end0 - 1e-6) x.start -= removed;
  tr.clips.sort((x, y) => x.start - y.start);
  return removed;
}
$('silGo').onclick = () => {
  let f = st.sel && findClip(st.sel);
  if (!f || f.clip.in === undefined || (f.track.kind !== 'audio' && f.track.kind !== 'video')) {
    const tr = st.p.tracks.find(t => (t.kind === 'audio' || t.kind === 'video') && t.clips.some(c => c.in !== undefined));
    if (tr) f = { track: tr, clip: tr.clips.find(c => c.in !== undefined) };
  }
  if (!f) { $('silInfo').textContent = 'আগে একটা অডিও বা ভিডিও ক্লিপ যোগ করুন।'; return; }
  const r = trimPauses(f.clip, f.track, +$('silMin').value / 10, +$('silKeep').value / 10);
  if (!r) { $('silInfo').textContent = 'এর চেয়ে লম্বা কোনো বিরতি পাওয়া যায়নি।'; return; }
  commit('all'); pv.refresh();
  const auto = st.p.tracks.some(t => t.clips.some(c => c.auto));
  $('silInfo').textContent = `মোট ${bnum(Math.round(r * 10) / 10)} সেকেন্ড বিরতি বাদ গেছে।` + (auto ? ' আয়াতের লেখা আগে বসানো থাকলে "শুনে সময় মিলিয়ে বসান" আবার চাপুন।' : '') + ' পছন্দ না হলে "আগের মতো" চাপুন।';
};

// ---------- AI command box ----------
// cut [a,b] out of every track and close the gap
function removeRange(a, b) {
  const D = b - a; if (D <= 0) return 0;
  for (const tr of st.p.tracks) {
    const next = [];
    for (const c of tr.clips) {
      const s = c.start, e = c.start + c.dur, sp = c.speed || 1;
      if (e <= a + 1e-6) { next.push(c); continue; }
      if (s >= b - 1e-6) { c.start -= D; next.push(c); continue; }
      if (s < a) { const L = { ...c, dur: a - s }; if (e > b) { const R = { ...c, id: uid(), start: a, dur: e - b }; if (R.in !== undefined) R.in = (c.in || 0) + (b - s) * sp; delete R.tr; next.push(L, R); } else next.push(L); continue; }
      if (e > b) { const R = { ...c, start: a, dur: e - b }; if (R.in !== undefined) R.in = (c.in || 0) + (b - s) * sp; delete R.tr; next.push(R); }
    }
    tr.clips = next.filter(c => c.dur > .05);
  }
  return D;
}
const ASPECT = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const avClips = () => { const f = st.sel && findClip(st.sel); if (f && f.clip.in !== undefined) return [f.clip]; return st.p.tracks.filter(t => t.kind === 'video' || t.kind === 'audio').flatMap(t => t.clips).filter(c => c.in !== undefined); };
const vidClips = () => { const f = st.sel && findClip(st.sel); if (f && f.track.kind === 'video') return [f.clip]; return st.p.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips); };
const sec = x => bnum(Math.round(x * 10) / 10);
let lastSura = null;
async function runOp(name, a = {}) {
  const dur = projectDuration();
  switch (name) {
    case 'cut': { const s = Math.max(0, +a.start || 0), e = Math.min(dur, +a.end); if (!(e > s)) return 'কাটার মতো অংশ নেই'; removeRange(s, e); return `${sec(s)}–${sec(e)} সেকেন্ড কেটে বাদ দেওয়া হয়েছে`; }
    case 'keep': { const s = Math.max(0, +a.start || 0), e = Math.min(dur, +a.end); if (!(e > s)) return 'রাখার মতো অংশ নেই'; removeRange(e, dur); removeRange(0, s); return `শুধু ${sec(s)}–${sec(e)} সেকেন্ড রাখা হয়েছে`; }
    case 'speed': { const v = Math.max(.25, Math.min(4, +a.factor || 1)); const cs = avClips(); if (!cs.length) return 'গতি বদলানোর মতো ক্লিপ নেই';
      // keep clips back to back: shift what follows each clip by its change in length
      for (const tr of st.p.tracks) { const own = tr.clips.filter(c => cs.includes(c)).sort((x, y) => x.start - y.start); let shift = 0;
        for (const c of [...tr.clips].sort((x, y) => x.start - y.start)) { c.start += shift; if (own.includes(c)) { const old = c.speed || 1, nd = c.dur * old / v; shift += nd - c.dur; c.dur = nd; if (v === 1) delete c.speed; else c.speed = v; } } }
      return `গতি ${bnum(v)}× করা হয়েছে`; }
    case 'aspect': { const r = ASPECT[a.ratio]; if (!r) return 'এই মাপ চিনতে পারিনি'; st.p.w = r[0]; st.p.h = r[1]; if (a.ratio !== '16:9') for (const c of st.p.tracks.filter(t => t.kind === 'video').flatMap(t => t.clips)) c.fit = 'cover'; pv.resize(); return `ভিডিওর মাপ ${a.ratio.replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d])} করা হয়েছে`; }
    case 'title': { const y = a.position === 'top' ? .14 : a.position === 'bottom' ? .84 : .5, ar = /[\u0600-\u06FF]/.test(a.text);
      const c = { ...baseText(), text: String(a.text || '').slice(0, 300), start: Math.max(0, +a.start || 0), dur: Math.max(.5, +a.duration || 5), y, font: ar ? 'Amiri Quran' : 'Kalpurush', size: 52, shadow: true };
      placeOnFreeTrack('text', c); return `লেখা যোগ হয়েছে: "${c.text}"`; }
    case 'sound': { const ts = soundTargets(); if (!ts.length) return 'শব্দসহ কোনো ক্লিপ নেই';
      if (a.preset === 'off') { for (const c of ts) delete c.enh; return 'সাউন্ড ইফেক্ট সরানো হয়েছে'; }
      const P = ENH_PRESETS[a.preset]; if (!P) return 'এই সাউন্ড প্রিসেট নেই';
      for (const c of ts) { const keep = c.enh && c.enh.match ? { match: c.enh.match, mamt: c.enh.mamt } : {}; c.enh = { preset: a.preset, ...P.s, ...keep }; }
      return `"${P.n}" সাউন্ড লাগানো হয়েছে`; }
    case 'look': { const cs = vidClips(); if (!cs.length) return 'রঙ বদলানোর মতো ভিডিও নেই';
      for (const c of cs) { if (a.name) { if (a.name === 'none') delete c.look; else if (LOOKS[a.name]) c.look = a.name; }
        for (const [k, f] of [['brightness', 'bri'], ['contrast', 'con'], ['saturation', 'sat'], ['warmth', 'warm']]) if (a[k] !== undefined) c[f] = Math.max(-100, Math.min(100, (c[f] || 0) + +a[k])); }
      return a.name && LOOKS[a.name] ? `"${LOOKS[a.name].l}" লুক দেওয়া হয়েছে` : 'রঙ বদলানো হয়েছে'; }
    case 'denoise': { const cs = soundTargets(); if (!cs.length) return 'শব্দসহ কোনো ক্লিপ নেই'; await runAi(cs, Math.max(0, Math.min(100, a.amount ?? 80))); return 'AI দিয়ে নয়েজ পরিষ্কার করা হয়েছে'; }
    case 'pauses': { const cs = avClips(); if (!cs.length) return 'অডিও ক্লিপ নেই'; const c = cs[0], f = findClip(c.id); const r = trimPauses(c, f.track, a.min_gap ?? 1, a.keep ?? .5); return r ? `${sec(r)} সেকেন্ড বিরতি বাদ গেছে` : 'লম্বা কোনো বিরতি পাওয়া যায়নি'; }
    case 'transition': { if (!TRANS[a.type]) a.type = 'fade'; const old = st.sel; st.sel = null; const ts = trTargets(); st.sel = old; if (!ts.length) return 'দুটো ক্লিপের মাঝে কোনো কাট নেই, তাই ট্রানজিশন বসেনি';
      for (const c of ts) c.tr = { type: a.type, d: Math.max(.2, Math.min(3, a.seconds || .8)) }; return `${bnum(ts.length)}টি জায়গায় "${TRANS[a.type]}" ট্রানজিশন`; }
    case 'volume': { const v = Math.max(0, Math.min(2, (+a.percent || 100) / 100)); const cs = st.p.tracks.filter(t => t.kind === 'video' || t.kind === 'audio').flatMap(t => t.clips); for (const c of cs) c.vol = v; return `ভলিউম ${bnum(Math.round(v * 100))}%`; }
    case 'fade': { const vs = st.p.tracks.flatMap(t => t.clips.map(c => [t, c])).filter(([t]) => t.kind !== 'fx'); if (!vs.length) return 'কিছু নেই';
      const first = Math.min(...vs.map(([, c]) => c.start)), last = Math.max(...vs.map(([, c]) => c.start + c.dur));
      for (const [t, c] of vs) { if ((t.kind === 'video' || t.kind === 'audio') && a.in && Math.abs(c.start - first) < .05) c.fadeIn = Math.min(c.dur / 2, a.in); if ((t.kind === 'video' || t.kind === 'audio') && a.out && Math.abs(c.start + c.dur - last) < .05) c.fadeOut = Math.min(c.dur / 2, a.out); }
      return 'শুরু/শেষে ধীরে আসা-যাওয়া (ফেড) দেওয়া হয়েছে'; }
    case 'ayat': { if (!a.sura) return 'কোন সূরা বুঝতে পারিনি। লিখুন যেমন "সূরা নাস আয়াত বসাও" বা "সূরা ২৩ আয়াত ৮৬ থেকে ৯২"।'; const sura = Math.max(1, Math.min(114, Math.round(a.sura || 1))); lastSura = sura; const ix = await loadIndex(); const v = ix[sura - 1].v;
      const r = await autoAyat({ sura, from: Math.max(1, a.from || 1), to: Math.min(v, a.to || v), taw: !!a.taawwudh, bas: a.basmala !== false && (a.from || 1) === 1, bn: true });
      return `সূরা ${SURA_BN[sura - 1][0]}: ${bnum(r.n)}টি অংশের লেখা বসানো হয়েছে`; }
    case 'mute_video': { let n = 0; for (const t of st.p.tracks) if (t.kind === 'video') for (const c of t.clips) { c.vol = 0; n++; } return `${bnum(n)}টি ভিডিও ক্লিপের শব্দ বন্ধ`; }
    case 'undo': { undo(); return 'আগের অবস্থায় ফেরানো হয়েছে'; }
  }
  return 'এই কাজটা এখনো পারি না';
}
const AI_EXAMPLES = ['প্রথম ৫ সেকেন্ড কাটো', '৯:১৬ রিলস বানাও', 'মসজিদের মতো সাউন্ড', 'নয়েজ পরিষ্কার করো', 'সূরা নাস আয়াত বসাও', '"সূরা আল-মুমিনূন" শিরোনাম দাও', 'সিনেমাটিক লুক', 'লম্বা বিরতি ছোট করো', 'শুরু ও শেষে ফেড দাও', '১.৫x দ্রুত'];
$('aiChips').innerHTML = AI_EXAMPLES.map(x => `<button>${x}</button>`).join('');
$('aiChips').onclick = e => { const b = e.target.closest('button'); if (b) { $('aiCmd').value = b.textContent; $('aiCmd').focus(); } };
let sampleP = null; const getSample = () => sampleP || (sampleP = (window.claude?.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null)));
function aiLog(cls, text) { const l = $('aiLog'); l.hidden = false; const d = document.createElement('div'); d.className = cls; d.textContent = text; l.appendChild(d); l.scrollTop = l.scrollHeight; return d; }
export async function aiCommand(text) {
  text = text.trim(); if (!text) return [];
  const ctx = { duration: projectDuration(), w: st.p.w, h: st.p.h, t: st.t, clips: st.p.tracks.reduce((n, t) => n + t.clips.length, 0), surahs: ayIdx || await loadIndex().catch(() => []), lastSura, selected: (() => { const f = st.sel && findClip(st.sel); return f ? `${f.track.name} ${sec(f.clip.start)}–${sec(f.clip.start + f.clip.dur)} s` : ''; })() };
  aiLog('q', '› ' + text);
  const done = [], run = async (n, a) => { const r = await runOp(n, a); done.push(r); aiLog('ok', '✓ ' + r); return r; };
  const local = parseLocal(text, ctx);
  const keepSel = /এই ক্লিপ|নির্বাচিত|সিলেক্ট|selected|this clip/i.test(text), sel0 = st.sel; if (!keepSel) st.sel = null;
  if (!keepSel) ctx.selected = '';
  const sample = await Promise.race([getSample(), new Promise(r => setTimeout(() => r(null), 4000))]);
  const runLocal = async () => { if (local.length) { for (const [n, a] of local) await run(n, a); } else aiLog('no', 'বুঝতে পারিনি। উদাহরণগুলোর মতো করে লিখুন, যেমন "১০ থেকে ২০ সেকেন্ড কাটো"।'); };
  try {
    if (sample) {
      const live = aiLog('', 'ভাবছি…');
      try {
        const ans = await askClaude(sample, text, ctx, run, t => { live.textContent = t; });
        live.remove(); aiLog('', ans || (done.length ? '' : 'কিছু বদলানো হয়নি।'));
      } catch (e) {
        console.warn(e); live.remove();
        if (done.length) aiLog('no', 'Claude মাঝপথে থেমে গেছে; উপরের কাজগুলো হয়েছে।');
        else { if (e && e.code === 'not_granted') aiLog('no', 'Claude-এর অনুমতি দেওয়া হয়নি; নিজস্ব পদ্ধতিতে চেষ্টা করছি।'); await runLocal(); }
      }
    } else await runLocal();
  } catch (e) { console.warn(e); aiLog('no', 'কাজটা শেষ করা গেল না।'); }
  if (!keepSel) st.sel = sel0 && findClip(sel0) ? sel0 : null;
  if (done.length) { commit('all'); pv.refresh(); renderInspector(true); }
  return done;
}
$('aiSend').onclick = async () => { const v = $('aiCmd').value; if (!v.trim()) return; $('aiSend').disabled = true; try { await aiCommand(v); $('aiCmd').value = ''; } finally { $('aiSend').disabled = false; } };
$('aiCmd').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); $('aiSend').onclick(); } });

// ---------- transitions ----------
$('trPresets').innerHTML = Object.entries(TRANS).map(([k, n]) => `<button class="trbtn" data-k="${k}"><i>${TRANS_ICON[k]}</i>${n}</button>`).join('');
$('trDur').oninput = () => { $('trDurV').textContent = bnum((+$('trDur').value).toFixed(1)) + ' সে'; };
function trTargets() {
  const f = st.sel && findClip(st.sel);
  if (f && f.track.kind === 'video') return prevTouching(f.track, f.clip) ? [f.clip] : [];
  const out = []; for (const tr of st.p.tracks) if (tr.kind === 'video') for (const c of tr.clips) if (prevTouching(tr, c)) out.push(c);
  return out;
}
$('trPresets').addEventListener('click', e => {
  const b = e.target.closest('.trbtn'); if (!b) return; const ts = trTargets();
  if (!ts.length) return toast(st.sel ? 'এই ক্লিপের ঠিক আগে লেগে থাকা কোনো ক্লিপ নেই। দুটো ক্লিপ পাশাপাশি রাখুন বা "কাটুন" দিয়ে ভাগ করুন।' : 'ভিডিও লেয়ারে পাশাপাশি লেগে থাকা কোনো দুটো ক্লিপ নেই। আগে "কাটুন" দিয়ে ভাগ করুন বা দুটো ক্লিপ পাশাপাশি রাখুন।', 7000);
  for (const c of ts) c.tr = { type: b.dataset.k, d: +$('trDur').value };
  commit('clips'); renderInspector(true);
  const p = trPairsAt(ts[0]); if (p) { pv.seek(Math.max(0, p - .6)); }
  toast(`${bnum(ts.length)}টি জায়গায় "${TRANS[b.dataset.k]}" ট্রানজিশন বসানো হয়েছে। চালিয়ে দেখুন।`, 5000);
});
const trPairsAt = c => c ? c.start - (c.tr?.d || .8) / 2 : null;
$('trNone').onclick = () => { const ts = trTargets(); let n = 0; for (const c of ts) if (c.tr) { delete c.tr; n++; } commit('clips'); renderInspector(true); toast(n ? `${bnum(n)}টি ট্রানজিশন সরানো হয়েছে` : 'সরানোর মতো কোনো ট্রানজিশন নেই'); };

// ---------- AI noise removal ----------
$('aiAmt').oninput = () => { $('aiAmtV').textContent = bnum($('aiAmt').value) + '%'; };
let aiBusy = false;
async function runAi(clips, amt) {
  if (aiBusy) return; aiBusy = true;
  try {
    const ids = [...new Set(clips.map(c => c.media))];
    for (let i = 0; i < ids.length; i++) {
      const nm = st.p.media[ids[i]]?.name || '';
      toast(`AI নয়েজ পরিষ্কার হচ্ছে… ${nm}`, 120000);
      await ensureAi(ids[i], f => toast(`AI নয়েজ পরিষ্কার হচ্ছে… ${bnum(Math.round(f * 100))}%`, 120000));
    }
    for (const c of clips) c.ai = amt;
    commit('clips'); pv.refresh(); renderInspector(true);
    toast(amt > 0 ? `${bnum(clips.length)}টি ক্লিপে AI নয়েজ রিমুভার ${bnum(amt)}% লাগানো হয়েছে। ক্লিপ নির্বাচন করে ডানদিকে মাত্রা বদলাতে পারবেন।` : 'AI নয়েজ রিমুভার বন্ধ করা হয়েছে', 6000);
  } catch (e) { console.error(e); toast('AI নয়েজ রিমুভার চালানো গেল না।'); }
  finally { aiBusy = false; }
}
async function aiPrep(id) {
  try { await ensureAi(id, f => toast(`AI নয়েজ পরিষ্কার হচ্ছে… ${bnum(Math.round(f * 100))}%`, 120000)); toast('AI নয়েজ পরিষ্কার তৈরি'); pv.refresh(); }
  catch (e) { console.error(e); toast('AI নয়েজ রিমুভার চালানো গেল না।'); }
}
$('bPlay').addEventListener('click', () => { if (refSrc) stopRef(); }, true);
$('aiApply').onclick = () => { const ts = soundTargets(); if (!ts.length) return toast('শব্দসহ কোনো ক্লিপ নেই।'); runAi(ts, +$('aiAmt').value); };

// ---------- tabs ----------
document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  for (const x of document.querySelectorAll('.tabs button')) x.setAttribute('aria-selected', String(x === b));
  for (const p of document.querySelectorAll('.tabp')) p.hidden = p.id !== 'tab-' + b.dataset.tab;
  if (b.dataset.tab === 'project') renderProject();
  if (b.dataset.tab === 'thumb') openThumb();
});
function showInspectorOnMobile() { if (matchMedia('(max-width:760px)').matches) $('insp').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }

// ---------- generic form ----------
// field: {k, l, t:'range'|'num'|'color'|'sel'|'text'|'area'|'chk', min,max,step,u, o:[[v,l]], get, set}
function formHTML(fields, prefix) {
  return fields.map((f, i) => {
    const id = `${prefix}_${i}`;
    if (f.t === 'pair') return `<div class="pair">${formHTML(f.f, id)}</div>`;
    const v = f.get ? f.get() : null;
    if (f.t === 'chk') return `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${f.l}</label>`;
    if (f.t === 'btns') return `<div class="btnrow">${f.b.map((b, j) => `<button type="button" id="${id}_${j}">${b[0]}</button>`).join('')}</div>`;
    if (f.t === 'head') return `<div class="sec"><b>${f.l}</b></div>`;
    if (f.t === 'hint') return `<p class="hint">${f.l}</p>`;
    let inp = '';
    if (f.t === 'range') inp = `<input type="range" id="${id}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}">`;
    else if (f.t === 'num') inp = `<input type="number" id="${id}" min="${f.min ?? ''}" max="${f.max ?? ''}" step="${f.step ?? .1}" value="${+(+v).toFixed(3)}">`;
    else if (f.t === 'color') inp = `<input type="color" id="${id}" value="${v || '#000000'}">`;
    else if (f.t === 'sel') inp = `<select id="${id}">${f.o.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>`;
    else if (f.t === 'text') inp = `<input type="text" id="${id}" value="${esc(v)}">`;
    else if (f.t === 'area') inp = `<textarea id="${id}" dir="auto">${esc(v)}</textarea>`;
    const out = f.t === 'range' ? `<output id="${id}_o">${fmtVal(f, v)}</output>` : '';
    return `<label class="fld"><span>${f.l}${out}</span>${inp}</label>`;
  }).join('');
}
const fmtVal = (f, v) => String((f.fmt ? f.fmt(v) : (f.step < 1 ? (+v).toFixed(f.step < .1 ? 2 : 1) : Math.round(v))) + (f.u || '')).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
function bindForm(fields, prefix, after) {
  fields.forEach((f, i) => {
    const id = `${prefix}_${i}`;
    if (f.t === 'pair') return bindForm(f.f, id, after);
    if (f.t === 'btns') return f.b.forEach((b, j) => $(`${id}_${j}`).onclick = b[1]);
    if (f.t === 'head' || f.t === 'hint') return;
    const el = $(id); if (!el) return;
    const val = () => f.t === 'chk' ? el.checked : (f.t === 'range' || f.t === 'num') ? +el.value : el.value;
    el.addEventListener('input', () => { if (f.t === 'num' && el.value === '') return; f.set(val()); if (f.t === 'range') $(id + '_o').textContent = fmtVal(f, val()); after(false, f); });
    el.addEventListener('change', () => { f.set(val()); after(true, f); });
  });
}

// ---------- inspector ----------
let inspKey = '';
let learnBusy = false;
async function runLearn(c) {
  if (learnBusy) return; learnBusy = true; renderInspector(true);
  try {
    const wm = await learnWatermark(c, v => toast(`ওয়াটারমার্ক মাপা হচ্ছে… ${Math.round(v * 100)}%`));
    const f = findClip(c.id); if (f) { f.clip.wm = wm; f.clip.mode = undefined; }
    commit('clips'); pv.refresh(); toast(`${wm.n}টি ফ্রেম দেখে ওয়াটারমার্ক মাপা হয়েছে। এখন ছবি ঝাপসা না করে মুছবে।`);
  } catch (e) { toast(e.message === 'few' ? 'বক্সের নিচে যথেষ্ট ভিডিও পাওয়া যায়নি।' : e.message === 'none' ? 'বক্সে কোনো স্বচ্ছ ওয়াটারমার্ক খুঁজে পাওয়া যায়নি। শক্ত লোগো হলে সাধারণ পদ্ধতিই ভালো।' : 'মাপা গেল না। বক্সটা ওয়াটারমার্কের উপর ঠিকমতো বসান।'); }
  learnBusy = false; renderInspector(true);
}
function renderInspector(force) {
  const f = st.sel && findClip(st.sel);
  const tr = !f && st.selTrack && st.p.tracks.find(t => t.id === st.selTrack);
  const key = f ? 'c' + f.clip.id : tr ? 't' + tr.id : '';
  if (!force && key === inspKey && document.activeElement && $('insp').contains(document.activeElement)) return;
  inspKey = key;
  const body = $('inspBody');
  if (tr) return trackInspector(tr, body);
  if (!f) { body.innerHTML = emptyInspector(); return; }
  const c = f.clip, kind = f.track.kind, P = (k, d) => ({ get: () => c[k] ?? d, set: v => c[k] = v });
  const live = () => { pv.draw(); drawOverlay(); };
  const fields = [];
  let title = '';
  if (kind === 'text') {
    title = 'টেক্সট';
    fields.push({ t: 'area', l: 'লেখা (একাধিক লাইন দিতে Enter)', ...P('text', '') },
      { t: 'sel', l: 'ফন্ট', o: FONTS.map(x => [x.v, x.l]), ...P('font', 'Kalpurush') },
      { t: 'pair', f: [{ t: 'range', l: 'আকার', min: 10, max: 160, step: 1, ...P('size', 44) }, { t: 'color', l: 'রঙ', ...P('color', '#ffffff') }] },
      { t: 'pair', f: [{ t: 'chk', l: 'মোটা', get: () => (c.weight || 700) >= 600, set: v => c.weight = v ? 700 : 400 }, { t: 'chk', l: 'ছায়া', ...P('shadow', false) }] },
      { t: 'pair', f: [{ t: 'range', l: 'আউটলাইন', min: 0, max: 8, step: .5, ...P('strokeW', 0) }, { t: 'color', l: 'আউটলাইনের রঙ', ...P('stroke', '#000000') }] },
      { t: 'pair', f: [{ t: 'chk', l: 'পেছনে বক্স', get: () => !!c.bg, set: v => c.bg = v ? (c.bg || '#000000') : '' }, { t: 'color', l: 'বক্সের রঙ', get: () => c.bg || '#000000', set: v => c.bg = v }] },
      { t: 'range', l: 'বক্সের ঘনত্ব', min: 0, max: 1, step: .05, ...P('bgA', .5), fmt: v => Math.round(v * 100), u: '%' },
      { t: 'range', l: 'লাইনের ফাঁক', min: .8, max: 2.5, step: .05, ...P('lineH', 1.35) },
      { t: 'pair', f: [{ t: 'range', l: 'বাম-ডান', min: 0, max: 1, step: .005, ...P('x', .5), fmt: v => Math.round(v * 100), u: '%' }, { t: 'range', l: 'উপর-নিচ', min: 0, max: 1, step: .005, ...P('y', .5), fmt: v => Math.round(v * 100), u: '%' }] },
      { t: 'btns', b: [['মাঝখানে আনুন', () => { c.x = .5; c.y = .5; commit('clips'); renderInspector(true); live(); }], ['পুরো ভিডিও জুড়ে', () => { c.start = 0; c.dur = Math.max(1, contentDuration()); commit('clips'); renderInspector(true); live(); }]] });
  } else if (kind === 'gfx') {
    gfxFields(c, f.track, fields, live); title = esc((c.gfx === 'shape' ? 'শেপ: ' : 'স্টিকার: ') + gfxLabel(c));
  } else if (kind === 'fx') {
    title = 'ইফেক্ট';
    fields.push({ t: 'sel', l: 'ধরন', o: Object.entries(FX_NAMES), ...P('fx', 'blur') },
      { t: 'range', l: c.fx === 'box' ? 'ঘনত্ব' : c.fx === 'delogo' ? 'মসৃণতা' : 'মাত্রা', min: 0, max: 100, step: 1, u: '%', ...P('amt', 50) });
    if (c.fx === 'box') fields.push({ t: 'color', l: 'রঙ', ...P('color', '#000000') });
    if (c.fx === 'delogo') {
      const ok = wmValid(c, st.p.w, st.p.h);
      fields.push({ t: 'head', l: ok ? '✓ ওয়াটারমার্ক মাপা হয়েছে: ছবি ঝাপসা না করে মুছছে' : 'এখন সাধারণভাবে ঝাপসা করে ঢাকছে। বক্স বসিয়ে নিচের বোতাম চাপুন।' },
        { t: 'btns', b: [[learnBusy ? 'মাপা হচ্ছে…' : ok ? 'আবার মাপুন' : 'ওয়াটারমার্ক মেপে পরিষ্কার মুছুন', () => runLearn(c)]] });
      if (ok) fields.push({ t: 'sel', l: 'পদ্ধতি', o: [['', 'শুধু অক্ষরগুলো মুছুন (সবচেয়ে পরিষ্কার)'], ['classic', 'পুরো বক্স ঝাপসা করে ঢাকুন']], get: () => c.mode || '', set: v => c.mode = v || undefined });
    }
    const pct = { min: 0, max: 1, step: .002, fmt: v => Math.round(v * 100), u: '%' };
    fields.push({ t: 'pair', f: [{ t: 'range', l: 'বাম থেকে', ...pct, ...P('x', 0) }, { t: 'range', l: 'উপর থেকে', ...pct, ...P('y', 0) }] },
      { t: 'pair', f: [{ t: 'range', l: 'চওড়া', ...pct, ...P('w', .2) }, { t: 'range', l: 'উচ্চতা', ...pct, ...P('h', .2) }] },
      { t: 'btns', b: [['পুরো ভিডিও জুড়ে', () => { c.start = 0; c.dur = Math.max(1, contentDuration()); commit('clips'); renderInspector(true); live(); }]] });
  } else {
    const m = st.p.media[c.media] || {};
    title = esc(m.name || 'ক্লিপ');
    if (kind === 'video') {
      fields.push({ t: 'sel', l: 'ফ্রেমে বসানো', o: [['contain', 'পুরোটা দেখান'], ['blur', 'পুরোটা দেখান, ফাঁকা জায়গা ঝাপসা ছবিতে'], ['cover', 'ফ্রেম ভরে দিন'], ['stretch', 'টেনে মিলান']], ...P('fit', 'contain') },
        { t: 'pair', f: [{ t: 'range', l: 'আকার', min: .1, max: 4, step: .01, ...P('scale', 1), fmt: v => Math.round(v * 100), u: '%' }, { t: 'range', l: 'স্বচ্ছতা', min: 0, max: 1, step: .01, ...P('opacity', 1), fmt: v => Math.round(v * 100), u: '%' }] },
        { t: 'pair', f: [{ t: 'range', l: 'বাম-ডান', min: -1, max: 1, step: .005, ...P('x', 0), fmt: v => Math.round(v * 100), u: '%' }, { t: 'range', l: 'উপর-নিচ', min: -1, max: 1, step: .005, ...P('y', 0), fmt: v => Math.round(v * 100), u: '%' }] });
    }
    if (kind === 'video') {
      fields.push({ t: 'head', l: 'রঙ ও লুক' },
        { t: 'sel', l: 'লুক', o: Object.entries(LOOKS).map(([k, v]) => [k, v.l]), get: () => c.look || 'none', set: v => { if (v === 'none') delete c.look; else c.look = v; } },
        { t: 'pair', f: [{ t: 'range', l: 'উজ্জ্বলতা', min: -50, max: 50, step: 1, u: '', get: () => c.bri || 0, set: v => c.bri = v }, { t: 'range', l: 'কনট্রাস্ট', min: -50, max: 50, step: 1, u: '', get: () => c.con || 0, set: v => c.con = v }] },
        { t: 'pair', f: [{ t: 'range', l: 'রঙের গাঢ়তা', min: -100, max: 100, step: 1, u: '', get: () => c.sat || 0, set: v => c.sat = v }, { t: 'range', l: 'উষ্ণতা', min: -100, max: 100, step: 1, u: '', get: () => c.warm || 0, set: v => c.warm = v }] },
        { t: 'btns', b: [['রঙ আগের মতো করুন', () => { for (const k of ['look', 'bri', 'con', 'sat', 'warm']) delete c[k]; commit('clips'); renderInspector(true); pv.draw(); }]] });
      const K = side => ({ t: 'range', l: 'ক্রপ: ' + { l: 'বাম', r: 'ডান', t: 'উপর', b: 'নিচ' }[side], min: 0, max: 45, step: 1, u: '%', get: () => Math.round(((c.crop || {})[side] || 0) * 100), set: v => { c.crop = { ...(c.crop || {}), [side]: v / 100 }; if (!c.crop.l && !c.crop.r && !c.crop.t && !c.crop.b) delete c.crop; } });
      fields.push({ t: 'head', l: 'ক্রপ (ছবির কিনারা কাটুন)' }, { t: 'pair', f: [K('l'), K('r')] }, { t: 'pair', f: [K('t'), K('b')] },
        { t: 'btns', b: [['ক্রপ মুছুন', () => { delete c.crop; commit('clips'); renderInspector(true); pv.draw(); }], ['৯:১৬ শর্টস/রিলস বানান', () => makeVertical()]] });
      pipFields(c, f, fields); keyFields(c, fields);
    }
    if (c.in !== undefined) {
      const SPEEDS = [.25, .5, .75, 1, 1.25, 1.5, 2, 3, 4];
      fields.push({ t: 'sel', l: 'গতি (স্পিড)', o: SPEEDS.map(v => [String(v), bnum(v) + '×' + (v === 1 ? ' (স্বাভাবিক)' : v < 1 ? ' ধীর' : ' দ্রুত')]), get: () => String(c.speed || 1), set: v => setSpeed(c, +v) });
    }
    if (kind === 'video' && prevTouching(f.track, c)) {
      fields.push({ t: 'head', l: 'ট্রানজিশন (আগের ক্লিপ থেকে)' },
        { t: 'sel', l: 'ধরন', o: [['', 'নেই (সোজা কাট)'], ...Object.entries(TRANS)], get: () => c.tr?.type || '', set: v => { if (!v) delete c.tr; else c.tr = { type: v, d: c.tr?.d || .8 }; } });
      if (c.tr) fields.push({ t: 'range', l: 'ট্রানজিশনের সময়', min: .2, max: 2, step: .1, u: ' সে', get: () => c.tr.d || .8, set: v => { c.tr.d = v; } });
    }
    if (st.media[c.media]?.buffer) {
      fields.push({ t: 'range', l: 'ভলিউম', min: 0, max: 2, step: .01, ...P('vol', 1), fmt: v => Math.round(v * 100), u: '%' });
      if (kind === 'video') fields.push({ t: 'btns', b: [['অডিও আলাদা ট্র্যাকে নিন', () => detachAudio(c)]] });
      fields.push({ t: 'range', l: 'AI নয়েজ রিমুভার', min: 0, max: 100, step: 5, u: '%', get: () => c.ai || 0, set: v => { c.ai = v; if (v > 0 && !st.media[c.media].aiBuf) aiPrep(c.media); } });
      fields.push({ t: 'head', l: 'সাউন্ড উন্নতি' },
        { t: 'sel', l: 'প্রিসেট', o: [['', 'বন্ধ'], ...Object.entries(ENH_PRESETS).map(([k, p]) => [k, p.n]), ['custom', 'নিজের মতো']], get: () => c.enh ? (c.enh.preset || 'custom') : '', set: v => { c.enh = v === '' ? null : v === 'custom' ? { ...(c.enh || ENH_PRESETS.masjid.s), preset: 'custom' } : { preset: v, ...ENH_PRESETS[v].s }; } });
      if (c.enh) for (const k of ENH_CTL) if (!k.only || c.enh[k.only]) fields.push({ t: 'range', l: k.l, min: k.min, max: k.max, step: k.step, u: k.u, get: () => c.enh[k.k] ?? 0, set: v => { c.enh[k.k] = v; c.enh.preset = 'custom'; } });
      studioFields(c, f.track, fields);
    }
  }
  if (kind === 'text') wordFields(c, fields);
  if (kind === 'video' || kind === 'text' || kind === 'gfx') kfFields(c, fields);
  const timeF = [{ t: 'head', l: 'সময়' },
  { t: 'pair', f: [{ t: 'num', l: 'শুরু (সেকেন্ড)', min: 0, step: .1, ...P('start', 0) }, { t: 'num', l: 'দৈর্ঘ্য (সেকেন্ড)', min: .1, step: .1, get: () => c.dur, set: v => { const mx = c.in !== undefined ? ((st.p.media[c.media]?.duration ?? Infinity) - c.in) / (c.speed || 1) : Infinity; c.dur = Math.max(.1, Math.min(v, mx)); } }] },
  { t: 'pair', f: [{ t: 'num', l: 'ধীরে আসা (সে)', min: 0, step: .1, ...P('fadeIn', 0) }, { t: 'num', l: 'ধীরে যাওয়া (সে)', min: 0, step: .1, ...P('fadeOut', 0) }] },
  { t: 'btns', b: [['প্লেহেডে কাটুন', splitSel], ['ডুপ্লিকেট', duplicateSel], ['মুছুন', deleteSel]] }];
  const all = [...fields, ...timeF];
  body.innerHTML = `<h2>${title}</h2><p class="hint">${KIND_NAMES[kind]} লেয়ার · ${esc(f.track.name)}</p><div class="form">${formHTML(all, 'f')}</div>`;
  bindForm(all, 'f', (final, fld) => {
    const structural = fld && (fld.structural || fld.l === 'শব্দ ধরে হাইলাইট' || fld.l === 'আসার সময়' || fld.l === 'থাকার সময়' || fld.l === 'যাওয়ার সময়' || fld.l === 'প্রিসেট' || fld.l === 'ধরন' || fld.l === 'গতি (স্পিড)' || /^ক্রপ/.test(fld.l) || fld.l === 'পেছনে বক্স');
    if (final) { commit('clips'); if (kind === 'audio' || kind === 'video') pv.refresh(); if (structural) renderInspector(true); }
    else live();
    if (fld && /শুরু|দৈর্ঘ্য|ধীরে|লেখা/.test(fld.l)) renderTL();
  });
}
// whole-layer actions: the clips go, or the layer goes with them
async function clearTrack(tr) {
  if (!tr.clips.length) return toast('এই লেয়ারে কোনো ক্লিপ নেই।');
  if (tr.locked) return toast('লেয়ারটা লক করা। আগে আনলক করুন।');
  if (!await confirmBox(`"${tr.name}" লেয়ারের ${bnum(tr.clips.length)}টি ক্লিপ সব মুছবেন? লেয়ারটা থেকে যাবে।`)) return;
  tr.clips = []; st.sel = null; commit('all'); pv.refresh(); toast('লেয়ারের সব ক্লিপ মুছে ফেলা হয়েছে। ফেরাতে Ctrl+Z।');
}
async function deleteTrack(tr) {
  if (tr.locked) return toast('লেয়ারটা লক করা। আগে আনলক করুন।');
  if (tr.clips.length && !await confirmBox(`"${tr.name}" লেয়ার আর এর ${bnum(tr.clips.length)}টি ক্লিপ মুছবেন?`)) return;
  st.p.tracks.splice(st.p.tracks.indexOf(tr), 1); st.selTrack = null; st.sel = null; commit('all'); pv.refresh(); toast('লেয়ার মুছে ফেলা হয়েছে। ফেরাতে Ctrl+Z।');
}
function trackMenu(tr) {
  return [{ ic: 'fit', l: 'পুরো লেয়ার বাছাই করুন', run: () => { st.selTrack = tr.id; st.sel = null; emit('select'); renderTL(); } },
    { ic: 'del', l: `লেয়ারের সব ক্লিপ মুছুন (${bnum(tr.clips.length)}টি)`, bad: true, run: () => clearTrack(tr) },
    { ic: 'del', l: 'পুরো লেয়ার মুছে ফেলুন', bad: true, run: () => deleteTrack(tr) }, '-',
    { ic: 'text', l: tr.hidden ? 'লেয়ার দেখান' : 'লেয়ার লুকান', run: () => { tr.hidden = !tr.hidden; commit('tracks'); pv.draw(); } },
    { ic: 'lock', l: tr.locked ? 'আনলক করুন' : 'লক করুন', run: () => { tr.locked = !tr.locked; commit('tracks'); } },
    { ic: 'up', l: 'উপরে সরান', run: () => moveTrack(tr, -1) }, { ic: 'down', l: 'নিচে সরান', run: () => moveTrack(tr, 1) }];
}
function trackInspector(tr, body) {
  const fields = [{ t: 'text', l: 'নাম', get: () => tr.name, set: v => tr.name = v }];
  if (tr.kind === 'audio' || tr.kind === 'video') fields.push({ t: 'range', l: 'ট্র্যাকের ভলিউম', min: 0, max: 2, step: .01, get: () => tr.vol ?? 1, set: v => tr.vol = v, fmt: v => Math.round(v * 100), u: '%' });
  if (tr.kind === 'audio') fields.push({ t: 'range', l: 'ডাকিং: অন্য শব্দ চললে এই ট্র্যাক নিচু হবে', min: 0, max: 30, step: 1, u: ' dB', fmt: v => v ? '−' + v : 'বন্ধ', get: () => tr.duck || 0, set: v => tr.duck = v },
    { t: 'hint', l: 'ব্যাকগ্রাউন্ড শব্দ বা নাশিদের ট্র্যাকে ১২–১৮ dB দিন। তেলাওয়াত বা কথা চলার সময় এটা নিজে থেকে আস্তে হবে, থামলে আবার আগের মতো।' });
  if (tr.kind === 'audio' || tr.kind === 'video') fields.push({ t: 'btns', b: [['ফাঁক বন্ধ করে জোড়া দিন (জয়েন)', () => { const m = joinTrack(tr); commit('all'); pv.refresh(); toast(m ? `ফাঁক বন্ধ হয়েছে, ${bnum(m)}টি টুকরো জোড়া লেগেছে` : 'ফাঁক বন্ধ করা হয়েছে'); }]] });
  fields.push({ t: 'btns', b: [['উপরে', () => moveTrack(tr, -1)], ['নিচে', () => moveTrack(tr, 1)], [`নতুন ${KIND_NAMES[tr.kind]} ট্র্যাক`, () => { const n = mkTrack(tr.kind); insertTrack(n); commit('tracks'); }], ['ট্র্যাক মুছুন', async () => {
    if (tr.clips.length && !await confirmBox(`"${tr.name}" ট্র্যাক আর এর ${tr.clips.length}টি ক্লিপ মুছবেন?`)) return;
    st.p.tracks.splice(st.p.tracks.indexOf(tr), 1); st.selTrack = null; commit('all'); pv.refresh();
  }]] });
  fields.push({ t: 'head', l: '🗑 পুরো লেয়ার' }, { t: 'hint', l: 'Delete চাপলে এই লেয়ারের সব ক্লিপ মুছে যাবে। ভুল হলে Ctrl+Z।' }, { t: 'btns', b: [[`সব ক্লিপ মুছুন (${bnum(tr.clips.length)}টি)`, () => clearTrack(tr)], ['পুরো লেয়ার মুছে ফেলুন', () => deleteTrack(tr)]] });
  body.innerHTML = `<h2>ট্র্যাক</h2><p class="hint">${KIND_NAMES[tr.kind]} লেয়ার। উপরের লেয়ার নিচের লেয়ারের উপরে দেখা যায়।</p><div class="form">${formHTML(fields, 'tk')}</div>`;
  bindForm(fields, 'tk', (final, f) => { if (final) { commit('tracks'); if (f && f.l.startsWith('ডাকিং')) pv.refresh(); } else pv.trackVolume(tr); });
}
function moveTrack(tr, d) { const a = st.p.tracks, i = a.indexOf(tr), j = i + d; if (j < 0 || j >= a.length) return; a.splice(i, 1); a.splice(j, 0, tr); commit('all'); pv.draw(); }
// turn the project into a vertical 9:16 video: every picture fills the frame (sides are cut)
function makeVertical() {
  st.p.w = 1080; st.p.h = 1920; for (const tr of st.p.tracks) if (tr.kind === 'video') for (const c of tr.clips) c.fit = 'cover';
  pv.resize(); commit('all'); renderInspector(true); toast('ভিডিও এখন ৯:১৬ (১০৮০×১৯২০)। ছবি সরাতে ডানদিকে "বাম-ডান" স্লাইডার ব্যবহার করুন।', 6000);
}
// change a clip's speed keeping the same stretch of source (timeline length scales)
function setSpeed(c, v) {
  const old = c.speed || 1; if (v === old) return;
  c.dur = Math.max(.1, c.dur * old / v); if (v === 1) delete c.speed; else c.speed = v;
  renderTL(); toast(v === 1 ? 'স্বাভাবিক গতি' : `গতি ${bnum(v)}×। ${v !== 1 ? 'শব্দের সুরও সেই অনুযায়ী উঁচু-নিচু হবে; তেলাওয়াতের অডিওতে গতি না বদলানোই ভালো।' : ''}`, 6000);
}
function detachAudio(c, quiet) {
  let tr = st.p.tracks.find(t => t.kind === 'audio' && !t.locked && !t.clips.some(x => x.start < c.start + c.dur && c.start < x.start + x.dur));
  if (!tr) { tr = mkTrack('audio'); insertTrack(tr); }
  const n = { id: uid(), media: c.media, start: c.start, dur: c.dur, in: c.in || 0, speed: c.speed || 1, vol: c.vol ?? 1, fadeIn: 0, fadeOut: 0, enh: c.enh ? { ...c.enh } : null };
  if (c.afx) n.afx = JSON.parse(JSON.stringify(c.afx)); if (c.ai) n.ai = c.ai;
  addClip(tr, n); c.vol = 0; c.enh = null; delete c.afx;
  if (quiet) return n;
  commit('all'); pv.refresh(); toast('অডিও আলাদা ট্র্যাকে নেওয়া হয়েছে। এখন আলাদাভাবে কাটা, সরানো বা বন্ধ করা যাবে।');
  return n;
}

// ---------- edit commands ----------
function selTarget() { return st.sel && findClip(st.sel); }
function splitSel() {
  const t = pv.isPlaying() ? pv.now() : st.t;
  let f = selTarget(); let done = 0;
  if (f && t > f.clip.start && t < f.clip.start + f.clip.dur) { if (splitClip(f.clip.id, t)) done++; }
  else for (const tr of st.p.tracks) { if (tr.locked) continue; for (const c of tr.clips.slice()) if (t > c.start + .03 && t < c.start + c.dur - .03 && splitClip(c.id, t)) done++; }
  if (done) { commit('clips'); pv.refresh(); toast('কাটা হয়েছে'); } else toast('প্লেহেড কোনো ক্লিপের মাঝখানে রাখুন');
}
function deleteSel() { if (!st.sel && st.selTrack) { const tr = st.p.tracks.find(t => t.id === st.selTrack); if (tr) return clearTrack(tr); } const f = selTarget(); if (!f || f.track.locked) return; removeClip(f.clip.id); st.sel = null; commit('all'); pv.refresh(); }
function copySel() { const f = selTarget(); if (!f) return; st.clipboard = { kind: f.track.kind, clip: JSON.parse(JSON.stringify(f.clip)) }; toast('কপি হয়েছে, প্লেহেড সরিয়ে পেস্ট করুন'); }
function paste() {
  if (!st.clipboard) return toast('আগে কোনো ক্লিপ কপি করুন');
  const c = { ...JSON.parse(JSON.stringify(st.clipboard.clip)), id: uid(), start: st.t };
  placeOnFreeTrack(st.clipboard.kind, c); st.sel = c.id; commit('all'); pv.refresh();
}
function duplicateSel() { const f = selTarget(); if (!f) return; const c = { ...JSON.parse(JSON.stringify(f.clip)), id: uid(), start: f.clip.start + f.clip.dur }; addClip(f.track, c); st.sel = c.id; commit('all'); pv.refresh(); }
$('bUndo').onclick = () => { undo(); pv.refresh(); }; $('bRedo').onclick = () => { redo(); pv.refresh(); };
$('bSplit').onclick = splitSel; $('bDel').onclick = deleteSel; $('bCopy').onclick = copySel; $('bPaste').onclick = paste;
$('bPlay').onclick = () => pv.toggle(); $('bStart').onclick = () => pv.seek(0);
$('bBack').onclick = () => pv.seek(Math.max(0, pv.now() - 5)); $('bFwd').onclick = () => pv.seek(Math.min(projectDuration(), pv.now() + 5));
$('bStop').onclick = () => { pv.pause(); pv.seek(0); };
// keep the preview inside its box at any window size, so the controls stay visible
const stageEl = $('stage');
function fitStage() {
  const r = stageEl.getBoundingClientRect(), k = Math.max(.01, Math.min((r.width - 20) / st.p.w, (r.height - 20) / st.p.h));
  const w = Math.floor(st.p.w * k) + 'px', h = Math.floor(st.p.h * k) + 'px';
  for (const c of [$('view'), $('overlay')]) { c.style.width = w; c.style.height = h; }
}
new ResizeObserver(fitStage).observe(stageEl);
$('bZoomIn').onclick = () => zoom(1.4); $('bZoomOut').onclick = () => zoom(1 / 1.4); $('bFit').onclick = fit;
const playIco = { play: '<path d="M7 4l13 8-13 8z"/>', pause: '<path d="M7 4h4v16H7zM14 4h4v16h-4z"/>' };
setInterval(() => { const p = pv.isPlaying(); const ic = $('playIco'); if (ic.dataset.s !== String(p)) { ic.innerHTML = p ? playIco.pause : playIco.play; ic.dataset.s = String(p); $('playLbl').textContent = p ? 'বিরতি' : 'চালান'; $('bPlay').setAttribute('aria-label', p ? 'বিরতি' : 'চালান'); } }, 100);

addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select,[contenteditable]') || $('exportDlg').open) return;
  const k = e.key, mod = e.ctrlKey || e.metaKey;
  if (k === ' ') { e.preventDefault(); pv.toggle(); }
  else if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); pv.refresh(); }
  else if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); pv.refresh(); }
  else if (mod && k.toLowerCase() === 'c') copySel();
  else if (mod && k.toLowerCase() === 'v') paste();
  else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); }
  else if (k === 's' || k === 'S') splitSel();
  else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); }
  else if (k === 'j' || k === 'J') $('bBack').click();
  else if (k === 'l' || k === 'L') $('bFwd').click();
  else if (k === 'k' || k === 'K') pv.toggle();
  else if (k === 'Home') pv.seek(0);
  else if (k === 'End') pv.seek(projectDuration());
  else if (k === 'ArrowLeft') pv.seek(st.t - (e.shiftKey ? 1 : 1 / st.p.fps));
  else if (k === 'ArrowRight') pv.seek(st.t + (e.shiftKey ? 1 : 1 / st.p.fps));
  else if (k === '+' || k === '=') zoom(1.4); else if (k === '-') zoom(1 / 1.4);
});

// ---------- preview overlay: select, move, resize on the canvas ----------
const ov = $('overlay'), octx = ov.getContext('2d');
function selRect(c, kind) {
  const W = st.p.w, H = st.p.h;
  if (kind === 'fx') return fxRect(c, W, H);
  if (kind === 'text') { const L = textLayout(octx, c, W, H); return L.box; }
  if (kind === 'video') return visualRect(c, W, H);
  if (kind === 'gfx') return gfxCorners(c, W, H).rect;
  return null;
}
function drawOverlay() {
  if (ov.width !== st.p.w || ov.height !== st.p.h) { ov.width = st.p.w; ov.height = st.p.h; }
  octx.clearRect(0, 0, ov.width, ov.height);
  const f = selTarget(); if (!f || !activeAt(f.clip, st.t)) return;
  const s = st.p.h / 360;
  if (f.track.kind === 'gfx') { // rotated outline, corner handles and a rotate knob
    const g = gfxCorners(f.clip, st.p.w, st.p.h), k = rotKnob(f.clip);
    octx.strokeStyle = '#f2c14e'; octx.lineWidth = 1.5 * s; octx.setLineDash([6 * s, 4 * s]);
    octx.beginPath(); g.pts.forEach((p, i) => i ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y)); octx.closePath(); octx.stroke(); octx.setLineDash([]);
    octx.beginPath(); octx.moveTo(g.top.x, g.top.y); octx.lineTo(k.x, k.y); octx.stroke();
    octx.fillStyle = '#ffffff'; const hs = 7 * s; for (const p of g.pts) { octx.fillRect(p.x - hs / 2, p.y - hs / 2, hs, hs); octx.strokeRect(p.x - hs / 2, p.y - hs / 2, hs, hs); }
    octx.fillStyle = '#f2c14e'; octx.beginPath(); octx.arc(k.x, k.y, 5 * s, 0, Math.PI * 2); octx.fill();
    return;
  }
  const r = selRect(f.clip, f.track.kind); if (!r) return;
  octx.strokeStyle = '#f2c14e'; octx.lineWidth = 1.5 * s; octx.setLineDash([6 * s, 4 * s]); octx.strokeRect(r.x, r.y, r.w, r.h); octx.setLineDash([]);
  octx.fillStyle = '#f2c14e'; const hs = 7 * s;
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) octx.fillRect(x - hs / 2, y - hs / 2, hs, hs);
}
function rotKnob(c) { const g = gfxCorners(c, st.p.w, st.p.h), d = 22 * st.p.h / 360, a = g.b.rot; return { x: g.top.x + Math.sin(a) * d, y: g.top.y - Math.cos(a) * d }; }
function canvasPt(e) { const b = ov.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * st.p.w, y: (e.clientY - b.top) / b.height * st.p.h, k: st.p.w / b.width }; }
let od = null;
ov.addEventListener('pointerdown', e => {
  const p = canvasPt(e), tol = 14 * p.k;
  let f = selTarget(), r = f && activeAt(f.clip, st.t) ? selRect(f.clip, f.track.kind) : null, mode = null, corner = null;
  if (r && f.track.kind === 'gfx') {
    const g = gfxCorners(f.clip, st.p.w, st.p.h), k = rotKnob(f.clip);
    if (Math.hypot(p.x - k.x, p.y - k.y) < tol * 1.2) mode = 'rotate';
    else { for (const q of g.pts) if (Math.hypot(p.x - q.x, p.y - q.y) < tol) mode = 'resize'; corner = 'gfx'; }
    if (!mode) { const L = toLocal(f.clip, st.p.w, st.p.h, p.x, p.y); if (Math.abs(L.x) <= L.b.w / 2 && Math.abs(L.y) <= L.b.h / 2) mode = 'move'; }
  } else if (r) {
    for (const [cx, cy, n] of [[r.x, r.y, 'tl'], [r.x + r.w, r.y, 'tr'], [r.x, r.y + r.h, 'bl'], [r.x + r.w, r.y + r.h, 'br']]) if (Math.abs(p.x - cx) < tol && Math.abs(p.y - cy) < tol) { mode = 'resize'; corner = n; }
    if (!mode && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) mode = 'move';
  }
  if (!mode) { // pick the top-most visible clip under the pointer
    f = null;
    for (const tr of st.p.tracks) {
      if (tr.hidden || tr.kind === 'audio') continue;
      for (const c of tr.clips) { if (!activeAt(c, st.t)) continue; if (tr.kind === 'gfx') { const L = toLocal(c, st.p.w, st.p.h, p.x, p.y); if (Math.abs(L.x) <= L.b.w / 2 + 4 && Math.abs(L.y) <= L.b.h / 2 + 4) { f = { clip: c, track: tr }; break; } continue; } const rr = selRect(c, tr.kind); if (rr && p.x >= rr.x && p.x <= rr.x + rr.w && p.y >= rr.y && p.y <= rr.y + rr.h) { f = { clip: c, track: tr }; break; } }
      if (f) break;
    }
    if (!f) { if (st.sel) { st.sel = null; emit('select'); renderTL(); } drawOverlay(); return; }
    st.sel = f.clip.id; st.selTrack = null; emit('select'); renderTL(); r = selRect(f.clip, f.track.kind); mode = 'move';
  }
  if (f.track.locked) return;
  ov.setPointerCapture(e.pointerId);
  od = { f, mode, corner, p0: p, c0: JSON.parse(JSON.stringify(f.clip)), r0: r, moved: false };
});
ov.addEventListener('pointermove', e => {
  if (!od) { const f = selTarget(); ov.style.cursor = f ? 'move' : 'default'; return; }
  const p = canvasPt(e), dx = p.x - od.p0.x, dy = p.y - od.p0.y, W = st.p.w, H = st.p.h, c = od.f.clip, c0 = od.c0, kind = od.f.track.kind;
  if (Math.abs(dx) + Math.abs(dy) > 2) od.moved = true;
  if (kind === 'gfx') {
    const b = toLocal(c0, W, H, od.p0.x, od.p0.y).b;
    if (od.mode === 'move') { c.x = clamp(c0.x + dx / W, -.2, 1.2); c.y = clamp(c0.y + dy / H, -.2, 1.2); }
    else if (od.mode === 'rotate') { let a = Math.atan2(p.x - b.cx, -(p.y - b.cy)) * 180 / Math.PI; if (e.shiftKey) a = Math.round(a / 15) * 15; c.rot = Math.round(a); }
    else if (boxed(c)) { const L = toLocal(c0, W, H, p.x, p.y); c.w = clamp(2 * Math.abs(L.x) / W, .005, 2); c.h = clamp(2 * Math.abs(L.y) / H, .005, 2); }
    else { const d0 = Math.hypot(od.p0.x - b.cx, od.p0.y - b.cy), d1 = Math.hypot(p.x - b.cx, p.y - b.cy); c.size = clamp(c0.size * d1 / Math.max(1, d0), .02, 2); }
    pv.draw(); drawOverlay(); return;
  }
  if (od.mode === 'move') {
    if (kind === 'fx') { c.x = clamp(c0.x + dx / W, -c0.w + .01, .99); c.y = clamp(c0.y + dy / H, -c0.h + .01, .99); }
    else if (kind === 'text') { c.x = clamp(c0.x + dx / W, 0, 1); c.y = clamp(c0.y + dy / H, 0, 1); }
    else { c.x = c0.x + dx / W; c.y = c0.y + dy / H; }
  } else {
    const r = od.r0, sx = od.corner.includes('l') ? -1 : 1, sy = od.corner.includes('t') ? -1 : 1;
    if (kind === 'fx') {
      let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
      if (sx < 0) x0 += dx; else x1 += dx; if (sy < 0) y0 += dy; else y1 += dy;
      c.x = Math.min(x0, x1) / W; c.y = Math.min(y0, y1) / H; c.w = Math.max(4, Math.abs(x1 - x0)) / W; c.h = Math.max(4, Math.abs(y1 - y0)) / H;
    } else {
      const grow = (sx * dx / r.w + sy * dy / r.h) / 2 * 2, k = Math.max(.1, 1 + grow);
      if (kind === 'text') c.size = clamp(c0.size * k, 8, 300); else c.scale = clamp((c0.scale ?? 1) * k, .05, 8);
    }
  }
  pv.draw(); drawOverlay();
});
ov.addEventListener('pointerup', () => { if (od && od.moved) commit('clips'); od = null; });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- project panel ----------
const SIZES = [['1280x720', 'ইউটিউব 720p (১৬:৯)'], ['1920x1080', 'ইউটিউব 1080p (১৬:৯)'], ['1080x1920', 'শর্টস / রিলস (৯:১৬)'], ['720x1280', 'শর্টস 720p (৯:১৬)'], ['1080x1080', 'বর্গাকার (১:১)'], ['1080x1350', 'ফেসবুক পোস্ট (৪:৫)']];
function renderProject() {
  const p = st.p, cur = `${p.w}x${p.h}`, sizes = SIZES.some(s => s[0] === cur) ? SIZES : [[cur, `${p.w} × ${p.h} (ভিডিওর মাপে)`], ...SIZES];
  const fields = [{ t: 'text', l: 'প্রজেক্টের নাম', get: () => p.name, set: v => { p.name = v; $('pname').textContent = v; } },
  { t: 'sel', l: 'ভিডিওর মাপ', o: sizes, get: () => cur, set: v => { const [w, h] = v.split('x').map(Number); p.w = w; p.h = h; pv.resize(); } },
  { t: 'sel', l: 'ফ্রেম রেট', o: [[24, '24 fps'], [25, '25 fps'], [30, '30 fps'], [60, '60 fps']], get: () => p.fps, set: v => p.fps = +v },
  { t: 'color', l: 'পেছনের রঙ', get: () => p.bg, set: v => p.bg = v }];
  $('projForm').innerHTML = formHTML(fields, 'pj');
  bindForm(fields, 'pj', final => { pv.draw(); drawOverlay(); if (final) commit('project'); });
}
$('bNew').onclick = async () => {
  if (!await confirmBox('বর্তমান প্রজেক্ট আর সব ফাইল মুছে নতুন প্রজেক্ট শুরু করবেন?')) return;
  pv.pause(); pv.dropElements(); await clearSaved();
  for (const m of Object.values(st.media)) URL.revokeObjectURL(m.url);
  st.media = {}; st.p = newProject(); st.sel = null; st.selTrack = null; st.t = 0; resetHistory(); pv.resize(); emit('all'); renderProject();
};

// ---------- export dialog ----------
const dlg = $('exportDlg'); let abort = null;
$('bExport').onclick = async () => {
  if (projectDuration() <= 0) return toast('আগে কিছু ফাইল যোগ করুন');
  $('exName').value = (st.p.name && st.p.name !== 'নতুন প্রজেক্ট' ? st.p.name : 'tilawat').replace(/[\\/:*?"<>|]+/g, '_');
  $('exMsg').textContent = ''; $('exProg').hidden = true; $('exGo').disabled = false; dlg.showModal();
  const cap = await capabilities();
  $('exInfo').textContent = `${st.p.w}×${st.p.h} · ${st.p.fps} fps · ${fmtTime(projectDuration())}` + (cap.video ? ` · ভিডিও কোডেক ${cap.vcodec.toUpperCase()}, অডিও ${cap.acodec ? cap.acodec.toUpperCase() : 'নেই'}` : ' · এই ব্রাউজারে MP4 তৈরি সম্ভব নয়, Chrome ব্যবহার করুন');
};
$('exCancel').onclick = () => { if (abort) { abort.abort(); } else dlg.close(); };
$('exGo').onclick = async () => {
  const fmt = new FormData($('exportForm')).get('fmt'), name = ($('exName').value || 'tilawat').trim();
  const target = $('exLoud').checked ? -14 : null;
  pv.pause(); abort = new AbortController(); const signal = abort.signal;
  $('exGo').disabled = true; $('exProg').hidden = false; $('exProg').value = 0; $('exCancel').textContent = 'বাতিল';
  const prog = (v, m) => { $('exProg').value = v; if (m) $('exMsg').textContent = m; };
  try {
    await fontsReady();
    let r;
    if (fmt === 'mp4') r = await exportVideo({ quality: $('exQ').value, target, onProgress: prog, signal });
    else if (fmt === 'png') r = await exportStill(st.t);
    else { prog(0, 'অডিও তৈরি হচ্ছে…'); r = await exportAudio(fmt, { target, onProgress: v => prog(v), signal }); }
    prog(1, 'সেভ হচ্ছে…');
    const where = await saveBlob(r.blob, `${name}.${r.ext}`);
    $('exMsg').textContent = `সেভ হয়েছে: ${where} (${(r.blob.size / 1048576).toFixed(1)} MB)`;
  } catch (e) {
    const m = String(e && e.message || e);
    $('exMsg').textContent = m === 'cancel' ? 'বাতিল করা হয়েছে।' : m === 'venc' ? 'এই ব্রাউজারে ভিডিও এনকোড করা যাচ্ছে না। কম্পিউটার বা অ্যান্ড্রয়েডে Chrome-এর নতুন সংস্করণ ব্যবহার করুন।' : m === 'lib' ? 'প্রয়োজনীয় লাইব্রেরি লোড হয়নি, পেজটি আবার খুলুন।' : 'এক্সপোর্টে সমস্যা: ' + m;
    console.error(e);
  } finally { abort = null; $('exGo').disabled = false; $('exCancel').textContent = 'বন্ধ করুন'; }
};
async function fontsReady() {
  const fams = new Set(); for (const tr of st.p.tracks) if (tr.kind === 'text') for (const c of tr.clips) fams.add(c.font || 'Kalpurush');
  try { await Promise.all([...fams].map(f => document.fonts.load(`700 40px "${f}"`))); await document.fonts.ready; } catch (e) { }
}

// ---------- refresh on change ----------
onChange(what => {
  if (what !== 'select') renderTL();
  if (what === 'all' || what === 'select' || what === 'clips' || what === 'tracks') renderInspector(what !== 'clips');
  if (what === 'all') renderMedia();
  $('bUndo').disabled = !canUndo(); $('bRedo').disabled = !canRedo();
  $('bSplit').disabled = $('bCopy').disabled = $('bDel').disabled = false;
  $('empty').hidden = projectDuration() > 0;
  $('pname').textContent = st.p.name;
  fitStage(); pv.draw(); drawOverlay(); onTime(st.t);
  { const f = st.sel && findClip(st.sel); refPanel(f ? f.clip : soundTargets().find(c => c.enh && c.enh.match)); }
});

// ---------- boot ----------
initTimeline($('timeline'), {
  seek: t => pv.seek(t),
  live: () => { pv.draw(); drawOverlay(); },
  trackChanged: tr => { pv.trackVolume(tr); pv.draw(); },
  range: r => rangeInfo(r),
});
pv.initPreview($('view'), onTime);
document.fonts && document.fonts.ready.then(() => pv.draw());
document.addEventListener('pointerdown', () => { try { audioCtx().resume(); } catch (e) { } }, { once: true });

(async () => {
  const saved = await loadSaved();
  if (saved && saved.tracks) {
    st.p = saved; resetHistory(); pv.resize();
    if (Object.keys(saved.media || {}).length) {
      toast('আগের প্রজেক্ট খোলা হচ্ছে…', 60000);
      const missing = await restoreMedia();
      const aiIds = new Set(); for (const tr of st.p.tracks) for (const c of tr.clips) if (c.ai > 0 && st.media[c.media]?.buffer) aiIds.add(c.media);
      for (const id of aiIds) await ensureAi(id).catch(e => console.error(e));
      toast(missing.length ? `কিছু ফাইল পাওয়া যায়নি: ${missing.join(', ')}` : 'আগের প্রজেক্ট খোলা হয়েছে');
    }
  }
  emit('all'); fit();
})();
addEventListener('beforeunload', () => { saveNow(); });
addEventListener('resize', () => drawOverlay());

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !/claude|anthropic/.test(location.hostname) && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) {
  navigator.serviceWorker.register('sw.js').catch(() => { });
}
window.__app = { aiCommand, trimPauses, autoAyat, st, importFiles, exportVideo, exportAudio, splitSel, deleteSel, commit, pv, findClip };


// =====================================================================
// Studio tools (Audacity-style): effects per clip, rendered effects,
// time-range editing, analysis, extra export formats
// =====================================================================
const dB = x => (x >= 0 ? '' : '−') + bnum(Math.abs(Math.round(x * 10) / 10));
function studioFields(c, tr, fields) {
  const A = c.afx || {};
  fields.push({ t: 'head', l: 'স্টুডিও ইফেক্ট (প্রতিটির সেটিং নিজের মতো)' });
  const onList = AFX.filter(e => A[e.k]?.on), offList = AFX.filter(e => !A[e.k]?.on);
  if (offList.length) fields.push({ t: 'sel', l: 'ইফেক্ট যোগ করুন', structural: true, o: [['', '— বেছে নিন —'], ...offList.map(e => [e.k, e.l])], get: () => '', set: v => { if (!v) return; c.afx = c.afx || {}; c.afx[v] = { ...afxDefaults(v), ...(c.afx[v] || {}), on: true }; } });
  if (onList.length) fields.push({ t: 'btns', b: [[A.off ? '▶ ইফেক্টগুলো চালু করুন (তুলনা)' : '⏸ ইফেক্ট ছাড়া শুনুন (তুলনা)', () => { c.afx.off = !c.afx.off; commit('clips'); pv.refresh(); renderInspector(true); }]] });
  for (const e of onList) {
    const P = c.afx[e.k];
    fields.push({ t: 'head', l: '● ' + e.l });
    const params = e.p.map(p => p.log
      ? { t: 'range', l: p.l, min: 0, max: 1000, step: 1, u: '', get: () => Math.round(1000 * Math.log(P[p.k] / p.min) / Math.log(p.max / p.min)), set: v => P[p.k] = Math.round(p.min * Math.pow(p.max / p.min, v / 1000)), fmt: v => { const f = Math.round(p.min * Math.pow(p.max / p.min, v / 1000)); return f >= 1000 ? (f / 1000).toFixed(1) + ' kHz' : f + ' Hz'; } }
      : { t: 'range', l: p.l, min: p.min, max: p.max, step: p.step, u: p.u, get: () => P[p.k] ?? p.d, set: v => P[p.k] = v, ...(p.min < 0 ? { fmt: v => dB(v) } : {}) });
    if (e.k === 'geq') { for (let i = 0; i < params.length; i += 2) fields.push(params[i + 1] ? { t: 'pair', f: [params[i], params[i + 1]] } : params[i]); }
    else fields.push(...params);
    fields.push({ t: 'btns', b: [['ডিফল্ট', () => { c.afx[e.k] = { ...afxDefaults(e.k), on: true }; commit('clips'); pv.refresh(); renderInspector(true); }], ['এই ইফেক্ট সরান', () => { delete c.afx[e.k]; commit('clips'); pv.refresh(); renderInspector(true); }]] });
  }
  if (tr.kind === 'audio' && prevTouching(tr, c)) fields.push({ t: 'head', l: 'ক্রসফেড (আগের ক্লিপের সাথে মিশে যাওয়া)' }, { t: 'range', l: 'ক্রসফেডের সময়', min: 0, max: 4, step: .1, u: ' সে', get: () => c.xf || 0, set: v => { if (v > 0) c.xf = v; else delete c.xf; } });
  fields.push({ t: 'head', l: 'শব্দ বদলে নতুন করে তৈরি (আগের মতো দিয়ে ফেরানো যায়)' },
    { t: 'btns', b: [['উল্টো (রিভার্স)', () => renderFx(c, 'reverse')], ['নরমালাইজ (পিক −১ dB)', () => normalizeClip(c)], ['এই ক্লিপ নিঃশব্দ', () => { c.vol = 0; commit('clips'); pv.refresh(); renderInspector(true); }]] },
    { t: 'pair', f: [{ t: 'range', l: 'পিচ (সুর) বদল', min: -12, max: 12, step: .5, u: ' সেমিটোন', get: () => pendPitch, set: v => pendPitch = v, fmt: v => dB(v) }, { t: 'range', l: 'টেম্পো (সুর না বদলে গতি)', min: 50, max: 200, step: 5, u: '%', get: () => pendTempo, set: v => pendTempo = v }] },
    { t: 'btns', b: [['পিচ প্রয়োগ করুন', () => renderFx(c, 'pitch', pendPitch)], ['টেম্পো প্রয়োগ করুন', () => renderFx(c, 'tempo', pendTempo)]] },
    { t: 'hint', l: 'পিচ বদলালে তেলাওয়াতের মাদ ও গুন্নাহ অস্বাভাবিক শোনাতে পারে; তেলাওয়াতের আসল কণ্ঠে এটা ব্যবহার না করাই ভালো। ভয়েসওভার বা মিউজিক-ছাড়া সাউন্ডে কাজে লাগবে।' });
}
let pendPitch = 0, pendTempo = 100;
// the clip's sound (source part it plays), as an AudioBuffer
function clipSource(c) {
  const b = st.media[c.media]?.buffer; if (!b) return null;
  const sp = c.speed || 1, a = c.in || 0; return slice(b, a, Math.min(b.duration, a + c.dur * sp));
}
async function bufferToMedia(buf, name) {
  const file = new File([toWav(buf, 24)], name + '.wav', { type: 'audio/wav' });
  return importFile(file);
}
let fxBusy = false;
async function renderFx(c, kind, amount) {
  if (fxBusy) return; let f = findClip(c.id); if (!f) return;
  if (f.track.kind === 'video') { c = detachAudio(c, true); f = findClip(c.id); }
  const src = clipSource(c); if (!src) return toast('এই ক্লিপে শব্দ নেই');
  if (kind === 'pitch' && !amount) return toast('আগে পিচের মান বেছে নিন');
  if (kind === 'tempo' && amount === 100) return toast('আগে টেম্পোর মান বেছে নিন');
  fxBusy = true; pv.pause();
  const label = { reverse: 'উল্টো করা', pitch: 'পিচ বদল', tempo: 'টেম্পো বদল' }[kind];
  try {
    const prog = p => toast(`${label} হচ্ছে… ${bnum(Math.round(p * 100))}%`, 60000);
    prog(0);
    const out = kind === 'reverse' ? dspReverse(src) : kind === 'pitch' ? await pitchShift(src, amount, prog) : await stretch(src, 100 / amount, prog);
    const name = (st.p.media[c.media]?.name || 'sound').replace(/\.[^.]+$/, '') + ' (' + label + ')';
    const meta = await bufferToMedia(out, name);
    c.media = meta.id; c.in = 0; const sp = c.speed || 1; c.dur = out.duration / sp;
    if (c.ai) await ensureAi(meta.id).catch(() => { });
    commit('all'); pv.refresh(); renderInspector(true);
    toast(`${label} সম্পন্ন। পছন্দ না হলে "আগের মতো" চাপুন।`, 5000);
  } catch (e) { console.error(e); toast('করা গেল না: ' + e.message); }
  finally { fxBusy = false; }
}
function normalizeClip(c) {
  const src = clipSource(c); if (!src) return;
  const s = stats(src), pk = Math.pow(10, s.peak / 20); if (pk < 1e-5) return toast('ক্লিপটা প্রায় নিঃশব্দ');
  c.vol = Math.min(8, Math.pow(10, -1 / 20) / pk); commit('clips'); pv.refresh(); renderInspector(true);
  toast(`পিক ছিল ${dB(s.peak)} dB, এখন ভলিউম ${bnum(Math.round(c.vol * 100))}%`);
}
// join: close the gaps on a track and merge pieces that continue the same recording
function joinTrack(tr) {
  const cs = tr.clips.slice().sort((a, b) => a.start - b.start); if (!cs.length) return 0;
  let t = cs[0].start, merged = 0; const out = [];
  for (const c of cs) {
    c.start = t; const p = out[out.length - 1];
    if (p && p.media === c.media && p.in !== undefined && (p.speed || 1) === (c.speed || 1) && Math.abs((p.in || 0) + p.dur * (p.speed || 1) - (c.in || 0)) < .02 && JSON.stringify([p.enh, p.afx, p.vol]) === JSON.stringify([c.enh, c.afx, c.vol])) { p.dur += c.dur; p.fadeOut = c.fadeOut; merged++; }
    else out.push(c);
    t += c.dur;
  }
  tr.clips = out; return merged;
}

// ---------- time range (drag on an empty part of the timeline) ----------
const R = () => st.range;
function rangeInfo(r) {
  $('selBar').hidden = !r;
  if (r) $('selInfo').textContent = `নির্বাচিত: ${fmtTime(r.a)} – ${fmtTime(r.b)} (${bnum((r.b - r.a).toFixed(1))} সে)`;
}
function piecesIn(tr, a, b) { // copies of the parts of clips inside [a,b], start relative to a
  const out = [];
  for (const c of tr.clips) {
    const s = Math.max(a, c.start), e = Math.min(b, c.start + c.dur); if (e - s < .02) continue;
    const n = JSON.parse(JSON.stringify(c)); n.id = uid(); n.start = s - a; n.dur = e - s;
    if (n.in !== undefined) n.in = (c.in || 0) + (s - c.start) * (c.speed || 1);
    if (s > c.start) { delete n.tr; n.fadeIn = 0; } if (e < c.start + c.dur) n.fadeOut = 0;
    delete n.auto; delete n.ak; out.push(n);
  }
  return out;
}
function copyRange() {
  const r = R(); if (!r) return;
  st.clipboard = { range: true, dur: r.b - r.a, tracks: st.p.tracks.map(tr => ({ id: tr.id, kind: tr.kind, clips: piecesIn(tr, r.a, r.b) })).filter(x => x.clips.length) };
  toast('নির্বাচিত অংশ কপি হয়েছে। প্লেহেড সরিয়ে পেস্ট (Ctrl+V) করুন, তাতে ওই জায়গায় ঢুকে যাবে।', 5000);
}
function splitAllAt(t) { for (const tr of st.p.tracks) { if (tr.locked) continue; for (const c of tr.clips.slice()) if (t > c.start + .02 && t < c.start + c.dur - .02) splitClip(c.id, t); } }
function pasteRange() {
  const cb = st.clipboard, t = st.t, D = cb.dur;
  splitAllAt(t);
  for (const tr of st.p.tracks) if (!tr.locked) for (const c of tr.clips) if (c.start >= t - .01) c.start += D;
  for (const x of cb.tracks) {
    let tr = st.p.tracks.find(q => q.id === x.id && !q.locked) || st.p.tracks.find(q => q.kind === x.kind && !q.locked);
    if (!tr) { tr = mkTrack(x.kind); insertTrack(tr); }
    for (const c of x.clips) addClip(tr, { ...JSON.parse(JSON.stringify(c)), id: uid(), start: t + c.start });
  }
  setRange(t, t + D); commit('all'); pv.refresh(); toast(`${bnum(D.toFixed(1))} সেকেন্ড ঢোকানো হয়েছে`);
}
function rangeOp(op) {
  const r = R(); if (!r && op !== 'paste') return;
  const avIn = () => st.p.tracks.filter(t => (t.kind === 'audio' || t.kind === 'video') && !t.locked).flatMap(t => t.clips.map(c => ({ c, t }))).filter(({ c }) => c.in !== undefined && st.media[c.media]?.buffer && c.start >= r.a - .02 && c.start + c.dur <= r.b + .02);
  switch (op) {
    case 'copy': return copyRange();
    case 'cut': copyRange(); removeRange(r.a, r.b); setRange(null); pv.seek(r.a); break;
    case 'del': removeRange(r.a, r.b); setRange(null); pv.seek(r.a); toast('মুছে ফাঁক বন্ধ করা হয়েছে'); break;
    case 'trim': { const end = projectDuration(); removeRange(r.b, end); removeRange(0, r.a); setRange(null); pv.seek(0); toast('শুধু নির্বাচিত অংশ রাখা হয়েছে'); break; }
    case 'split': splitAllAt(r.a); splitAllAt(r.b); toast('দুই প্রান্তে ভাগ করা হয়েছে'); break;
    case 'silence': splitAllAt(r.a); splitAllAt(r.b); { const l = avIn(); for (const { c } of l) c.vol = 0; toast(l.length ? 'এই অংশ নিঃশব্দ করা হয়েছে (ছবি থাকবে)' : 'এই অংশে শব্দ নেই'); } break;
    case 'fi': case 'fo': splitAllAt(r.a); splitAllAt(r.b); { const l = avIn(); for (const { c } of l) { if (op === 'fi') c.fadeIn = c.dur; else c.fadeOut = c.dur; } toast(op === 'fi' ? 'এই অংশে শব্দ ধীরে বাড়বে' : 'এই অংশে শব্দ ধীরে কমবে'); } break;
    case 'reverse': splitAllAt(r.a); splitAllAt(r.b); commit('all'); { const l = avIn().filter(x => x.t.kind === 'audio'); if (!l.length) return toast('এই অংশে আলাদা অডিও ট্র্যাক নেই। ভিডিওর শব্দ উল্টাতে আগে "অডিও আলাদা ট্র্যাকে নিন" চাপুন।', 6000); (async () => { for (const x of l) await renderFx(x.c, 'reverse'); })(); } return;
    case 'loop': return toggleLoop();
    case 'export': $('bExport').click(); setTimeout(() => { $('exRange').value = 'sel'; syncExportOpts(); }, 50); return;
    case 'ana': document.querySelector('[data-tab="ana"]').click(); $('anaSrc').value = 'sel'; runAnalysis(); return;
    case 'clear': setRange(null); return;
  }
  commit('all'); pv.refresh();
}
let loopT = 0;
function toggleLoop() {
  if (loopT) { clearInterval(loopT); loopT = 0; pv.pause(); toast('লুপ বন্ধ'); return; }
  const r = R(); if (!r) return; pv.seek(r.a); pv.play();
  loopT = setInterval(() => { const q = R(); if (!q || !pv.isPlaying()) { clearInterval(loopT); loopT = 0; return; } if (pv.now() >= q.b) pv.seek(q.a); }, 30);
  toast('নির্বাচিত অংশ বারবার বাজছে। থামাতে আবার চাপুন।');
}
$('selBar').addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if (!b) return;
  if (b.dataset.r === 'fade') { const r = R(); const mid = (r.a + r.b) / 2; rangeOp(mid < projectDuration() / 2 ? 'fi' : 'fo'); return; }
  rangeOp(b.dataset.r);
});
// fade button: ask which way
$('selBar').querySelector('[data-r="fade"]').outerHTML = '<button data-r="fi" title="এই অংশে শব্দ শূন্য থেকে ধীরে বাড়বে">ফেড-ইন</button><button data-r="fo" title="এই অংশে শব্দ ধীরে কমে শূন্য হবে">ফেড-আউট</button>';
addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select,[contenteditable]') || $('exportDlg').open) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (st.range) {
    if (mod && k === 'x') { e.preventDefault(); e.stopImmediatePropagation(); rangeOp('cut'); }
    else if (mod && k === 'c') { e.stopImmediatePropagation(); rangeOp('copy'); }
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); e.stopImmediatePropagation(); rangeOp('del'); }
    else if (k === 'escape') rangeOp('clear');
  }
  if (mod && k === 'v' && st.clipboard?.range) { e.preventDefault(); e.stopImmediatePropagation(); pasteRange(); }
  if (mod && k === 'a') { e.preventDefault(); setRange(0, projectDuration()); }
}, true);
// toolbar paste also understands a copied range
{ const old = $('bPaste').onclick; $('bPaste').onclick = () => st.clipboard?.range ? pasteRange() : old(); }

// ---------- analysis tab ----------
let anaBusy = false;
async function runAnalysis() {
  if (anaBusy) return; const out = $('anaOut'), src = $('anaSrc').value;
  let buf = null, label = '';
  anaBusy = true; out.innerHTML = '<p class="hint">মাপা হচ্ছে…</p>';
  try {
    if (src === 'clip') { const f = st.sel && findClip(st.sel); if (!f || !(buf = clipSource(f.clip))) throw new Error('আগে টাইমলাইনে শব্দসহ একটা ক্লিপ নির্বাচন করুন'); label = 'ক্লিপের মূল রেকর্ডিং'; }
    else { const r = src === 'sel' ? R() : { a: 0, b: projectDuration() }; if (!r || r.b - r.a < .1) throw new Error(src === 'sel' ? 'আগে টাইমলাইনে ফাঁকা জায়গায় টেনে একটা অংশ নির্বাচন করুন' : 'প্রজেক্টে কিছু নেই'); buf = await mixOffline(r.a, r.b, {}); label = src === 'sel' ? `নির্বাচিত অংশ ${fmtTime(r.a)}–${fmtTime(r.b)}` : 'পুরো মিক্স'; }
    const off = src === 'sel' ? R().a : src === 'clip' ? (findClip(st.sel).clip.start) : 0;
    const s = stats(buf), sil = silences(buf, .5), tb = dspBpm(buf);
    const sp = spectrum(buf);
    const lufsNote = s.lufs > -11 ? 'খুব জোরে' : s.lufs < -20 ? 'আস্তে; এক্সপোর্টে −১৪ চালু রাখুন' : 'ইউটিউবের কাছাকাছি';
    out.innerHTML = `<h4>${esc(label)}</h4>
      <div class="stats">
        <div>দৈর্ঘ্য<b>${fmtTime(s.dur)}</b></div><div>লাউডনেস<b>${dB(s.lufs)} LUFS</b><small>${lufsNote}</small></div>
        <div>পিক লেভেল<b>${dB(s.peak)} dBFS</b></div><div>RMS (গড় জোর)<b>${dB(s.rms)} dBFS</b></div>
        <div>ক্লিপিং (ফেটে যাওয়া)<b>${s.clip ? bnum(s.clip) + 'টি স্যাম্পল' : 'নেই ✓'}</b></div><div>টেম্পো<b>${tb.confidence > 12 ? bnum(Math.round(tb.bpm)) + ' BPM' : 'নির্দিষ্ট তাল নেই'}</b></div>
        <div>স্যাম্পল রেট<b>${bnum(s.sr)} Hz</b></div><div>চ্যানেল<b>${s.ch > 1 ? 'স্টেরিও' : 'মনো'}</b></div>
      </div>
      ${s.clip ? `<h4>ক্লিপিং যেখানে</h4><div class="lst">${s.clipAt.map(t => `<button data-t="${t + off}">${fmtTime(t + off)}</button>`).join(' ')}</div>` : ''}
      <h4>নিঃশব্দ অংশ (½ সেকেন্ডের বেশি): ${bnum(sil.list.length)}টি</h4>
      <div class="lst">${sil.list.map(([a, b]) => `<button data-t="${a + off}">${fmtTime(a + off)}–${fmtTime(b + off)}</button>`).join(' ') || 'নেই'}</div>
      <h4>ফ্রিকোয়েন্সি স্পেকট্রাম</h4><canvas id="anaSpec" width="640" height="200"></canvas>
      <h4>স্পেকট্রোগ্রাম (সময়ের সাথে ফ্রিকোয়েন্সি)</h4><canvas id="anaSg" width="640" height="220"></canvas>
      <p class="hint">স্পেকট্রোগ্রামে নিচে ভারী শব্দ, উপরে তীক্ষ্ণ শব্দ; উজ্জ্বল রং মানে জোরে। পুরো চওড়ায় সমান রেখা দেখা গেলে সেটা সাধারণত ফ্যান বা এসির নয়েজ।</p>`;
    drawSpectrum($('anaSpec'), sp); drawSpectrogram($('anaSg'), buf);
  } catch (e) { out.innerHTML = `<p class="hint">${esc(e.message)}</p>`; console.warn(e); }
  finally { anaBusy = false; }
}
function drawSpectrum(cv, sp) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, fmin = 20, fmax = Math.min(20000, sp.sr / 2);
  g.fillStyle = '#0b0910'; g.fillRect(0, 0, W, H);
  const x = f => Math.log(f / fmin) / Math.log(fmax / fmin) * W, y = d => H - (d + 100) / 90 * H;
  g.strokeStyle = 'rgba(255,255,255,.1)'; g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '11px Kalpurush';
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { g.beginPath(); g.moveTo(x(f), 0); g.lineTo(x(f), H); g.stroke(); g.fillText(f >= 1000 ? bnum(f / 1000) + 'k' : bnum(f), x(f) + 2, H - 4); }
  for (const d of [-20, -40, -60, -80]) { g.beginPath(); g.moveTo(0, y(d)); g.lineTo(W, y(d)); g.stroke(); g.fillText(dB(d), 2, y(d) - 2); }
  g.beginPath(); g.strokeStyle = '#f2c14e'; g.lineWidth = 1.5; let first = true;
  for (let i = 1; i < sp.db.length; i++) { const f = i * sp.sr / sp.N; if (f < fmin || f > fmax) continue; const X = x(f), Y = y(sp.db[i]); first ? g.moveTo(X, Y) : g.lineTo(X, Y); first = false; }
  g.stroke();
}
$('anaGo').onclick = runAnalysis;
$('anaOut').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) pv.seek(+b.dataset.t); });

// ---------- export dialog: formats, range, single track, all tracks ----------
const AUD_FMTS = ['mp3', 'wav', 'flac', 'm4a', 'webm'];
function syncExportOpts() {
  const fmt = new FormData($('exportForm')).get('fmt'), aud = AUD_FMTS.includes(fmt);
  $('exAudioOpts').style.display = aud ? 'contents' : 'none';
  $('exQRow').hidden = fmt !== 'mp4';
  $('exBitsRow').hidden = !(fmt === 'wav' || fmt === 'flac');
  $('exKbpsRow').hidden = !(fmt === 'mp3' || fmt === 'm4a' || fmt === 'webm');
  const sel = $('exRange').querySelector('[value="sel"]'); sel.disabled = !st.range; if (!st.range && $('exRange').value === 'sel') $('exRange').value = 'all';
  sel.textContent = st.range ? `নির্বাচিত অংশ (${fmtTime(st.range.a)}–${fmtTime(st.range.b)})` : 'নির্বাচিত অংশ (আগে টাইমলাইনে টেনে বাছুন)';
}
$('exportForm').addEventListener('change', syncExportOpts);
$('bExport').addEventListener('click', async () => {
  const tr = st.p.tracks.filter(t => (t.kind === 'audio' || t.kind === 'video') && t.clips.some(c => st.media[c.media]?.buffer));
  $('exTrack').innerHTML = `<option value="">সব ট্র্যাক একসাথে (ফুল মিক্স)</option>${tr.map(t => `<option value="${t.id}">শুধু: ${esc(t.name)}</option>`).join('')}${tr.length > 1 ? '<option value="*">প্রতিটি ট্র্যাক আলাদা ফাইলে (ZIP)</option>' : ''}`;
  syncExportOpts();
  const f = await audioFormats(); $('fmtM4a').hidden = !f.m4a; $('fmtWebm').hidden = !f.webm;
});
{
  const orig = $('exGo').onclick;
  $('exGo').onclick = async () => {
    const fmt = new FormData($('exportForm')).get('fmt');
    if (!AUD_FMTS.includes(fmt)) return orig();
    const name = ($('exName').value || 'tilawat').trim(), target = $('exLoud').checked ? -14 : null;
    const r = $('exRange').value === 'sel' && st.range ? st.range : null, trk = $('exTrack').value;
    const opt = { target, from: r ? r.a : 0, to: r ? r.b : null, bits: +$('exBits').value, kbps: +$('exKbps').value };
    pv.pause(); abort = new AbortController(); opt.signal = abort.signal;
    $('exGo').disabled = true; $('exProg').hidden = false; $('exProg').value = 0; $('exCancel').textContent = 'বাতিল';
    const prog = (v, m) => { $('exProg').value = v; if (m) $('exMsg').textContent = m; };
    try {
      let blob, fname;
      if (trk === '*') {
        const list = st.p.tracks.filter(t => (t.kind === 'audio' || t.kind === 'video') && t.clips.some(c => st.media[c.media]?.buffer)), files = [];
        for (let i = 0; i < list.length; i++) { prog(i / list.length, `ট্র্যাক ${bnum(i + 1)}/${bnum(list.length)}: ${list[i].name}`); const x = await exportAudio(fmt, { ...opt, solo: list[i].id, onProgress: v => prog((i + v) / list.length) }); files.push({ name: `${bnum(i + 1)} ${list[i].name}.${x.ext}`.replace(/[\\/:*?"<>|]+/g, '_'), blob: x.blob }); }
        blob = await zip(files); fname = `${name} (আলাদা ট্র্যাক).zip`;
      } else {
        prog(0, 'অডিও তৈরি হচ্ছে…');
        const x = await exportAudio(fmt, { ...opt, solo: trk || null, onProgress: v => prog(v) });
        blob = x.blob; const tn = trk ? ' - ' + (st.p.tracks.find(t => t.id === trk)?.name || '') : '';
        fname = `${name}${tn}${r ? ' (অংশ)' : ''}.${x.ext}`.replace(/[\\/:*?"<>|]+/g, '_');
      }
      prog(1, 'সেভ হচ্ছে…');
      const where = await saveBlob(blob, fname);
      $('exMsg').textContent = `সেভ হয়েছে: ${where} (${bnum((blob.size / 1048576).toFixed(1))} MB)`;
      window.__lastExport = { blob, fname };
    } catch (e) {
      const m = String(e && e.message || e); $('exMsg').textContent = m === 'cancel' ? 'বাতিল করা হয়েছে।' : 'এক্সপোর্টে সমস্যা: ' + m; console.error(e);
    } finally { abort = null; $('exGo').disabled = false; $('exCancel').textContent = 'বন্ধ করুন'; }
  };
}
Object.assign(window.__app || (window.__app = {}), { rangeOp, setRange, pasteRange, joinTrack, renderFx, normalizeClip, runAnalysis, clipSource });


// ---------- stickers & shapes ----------
let gfxCat = 'all';
function renderGfxPanel() {
  $('gfxShapes').innerHTML = Object.entries(SHAPES).map(([k, s]) => `<button class="mt" data-k="${k}" data-g="shape" title="${s.l}">${tileSVG('shape', k)}<span>${s.l}</span></button>`).join('');
  $('gfxViz').innerHTML = Object.entries(VIZ).map(([k, s]) => `<button class="mt" data-k="${k}" data-g="viz" title="${s.l}">${vizTile('viz', k)}<span>${s.l}</span></button>`).join('');
  $('gfxBg').innerHTML = Object.entries(BACKS).map(([k, s]) => `<button class="mt" data-k="${k}" data-g="bg" title="${s.l}">${vizTile('bg', k)}<span>${s.l}</span></button>`).join('') + `<button class="mt" data-k="bar" data-g="prog" title="অগ্রগতি বার">${vizTile('prog')}<span>অগ্রগতি বার</span></button>`;
  $('gfxCats').innerHTML = Object.entries(STICKER_CATS).map(([k, l]) => `<button data-c="${k}" class="${k === gfxCat ? 'on' : ''}">${l}</button>`).join('');
  $('gfxStickers').innerHTML = Object.entries(STICKERS).filter(([, s]) => gfxCat === 'all' || s.cat === gfxCat).map(([k, s]) => `<button class="mt" data-k="${k}" data-g="sticker" title="${s.l}">${tileSVG('sticker', k)}<span>${s.l}</span></button>`).join('');
}
renderGfxPanel();
$('gfxCats').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { gfxCat = b.dataset.c; renderGfxPanel(); } });
function gfxTrack(sub, clip) {
  let tr = st.p.tracks.find(t => t.kind === 'gfx' && t.sub === sub && !t.locked && !t.clips.some(c => c.start < clip.start + clip.dur && clip.start < c.start + c.dur));
  if (!tr) {
    tr = mkTrack('gfx'); tr.sub = sub; insertTrack(tr);
    const nm = { shape: 'শেপ', sticker: 'স্টিকার', viz: 'ভিজ্যুয়ালাইজার', bg: 'পটভূমি', prog: 'অগ্রগতি' }[sub] || 'স্টিকার';
    tr.name = `${nm} ${bnum(st.p.tracks.filter(t => t.kind === 'gfx' && t.sub === sub).length)}`;
    if (sub === 'bg') { // a background sits under every picture: move its layer just above the sound layers
      const T = st.p.tracks; T.splice(T.indexOf(tr), 1); let i = T.findIndex(t => (t.kind === 'gfx' && t.sub === 'bg') || t.kind === 'audio'); if (i < 0) i = T.length; T.splice(i, 0, tr);
    }
  }
  return tr;
}
function addGfx(kind, key, extra = {}) {
  const whole = ((kind === 'shape' && (key === 'frame' || key === 'banner')) || kind === 'viz' || kind === 'bg' || kind === 'prog') && contentDuration() > 0;
  const start = whole ? 0 : st.t, dur = whole ? contentDuration() : 5;
  const clip = { id: uid(), start, dur, fadeIn: 0, fadeOut: 0, ...newGfx(kind, key, extra) };
  const tr = gfxTrack(['shape', 'viz', 'bg', 'prog'].includes(kind) ? kind : 'sticker', clip); addClip(tr, clip);
  if (kind === 'bg' && st.p.tracks.some(t => t.kind === 'video' && t.clips.length)) toast('পটভূমি ভিডিওর নিচে বসেছে, তাই ভিডিও থাকলে সেটাই দেখা যাবে। শুধু অডিও হলে পটভূমি পুরো পর্দায় দেখা যাবে।', 6000);
  if (kind === 'viz' && !st.p.tracks.some(t => (t.kind === 'audio' || t.kind === 'video') && t.clips.length)) toast('ভিজ্যুয়ালাইজার শব্দ শুনে নড়ে। আগে অডিও বা ভিডিও যোগ করুন।', 6000);
  if (kind === 'shape' && key === 'banner') { // a lower-third: two lines of text on top of the banner
    const name = st.p.name && st.p.name !== 'নতুন প্রজেক্ট' ? st.p.name : 'আপনার শিরোনাম';
    placeOnFreeTrack('text', { ...baseText(), start, dur, text: name, x: clip.x, y: clip.y - clip.h * .22, size: 36, fadeIn: .5, fadeOut: .5 });
    placeOnFreeTrack('text', { ...baseText(), start, dur, text: 'দ্বিতীয় লাইন (যেমন আয়াত নম্বর বা আপনার নাম)', x: clip.x, y: clip.y + clip.h * .24, size: 22, weight: 400, color: '#f2c14e', fadeIn: .5, fadeOut: .5 });
    toast('ব্যানারের উপর দুই লাইনের লেখা বসানো হয়েছে। লেখায় চাপ দিয়ে ডানদিকে বদলে নিন।', 6000);
  }
  st.sel = clip.id; st.selTrack = null; commit('all'); pv.draw(); drawOverlay(); showInspectorOnMobile();
  return clip;
}
document.querySelector('.gfxp').addEventListener('click', e => { const b = e.target.closest('.mt'); if (b) addGfx(b.dataset.g, b.dataset.k); });
$('gfxImg').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const meta = await importFile(f); if (meta.kind !== 'image') throw new Error('not image'); addGfx('image', null, { media: meta.id, shadow: 0, anim: { in: 'fade', hold: '', out: 'fade' } }); renderMedia(); toast('আপনার ছবি স্টিকার হিসেবে বসেছে। স্বচ্ছ পটভূমির PNG হলে সবচেয়ে সুন্দর দেখাবে।', 5000); }
  catch (err) { toast('এই ছবিটি খোলা গেল না। PNG বা JPG দিন।'); console.warn(err); }
});
function gfxFields(c, tr, fields, live) {
  const P = (k, d) => ({ get: () => c[k] ?? d, set: v => c[k] = v }), pct = { fmt: v => Math.round(v * 100), u: '%' };
  const shape = boxed(c) || c.gfx === 'bg', lineLike = shape && (c.key === 'line' || c.key === 'arrow' || c.key === 'frame' || c.key === 'octa' || c.key === 'arch');
  const second = c.gfx === 'image' ? 'বর্ডারের রং' : (shape && c.key === 'banner') ? 'পাশের দাগের রং' : (STICKERS[c.key]?.B || STICKERS[c.key]?.pill) ? 'দ্বিতীয় রং' : 'বর্ডারের রং';
  const radius = c.gfx === 'image' || (shape && ['rect', 'round', 'banner', 'frame'].includes(c.key));
  if (c.gfx === 'viz') fields.push({ t: 'head', l: '🎵 ভিজ্যুয়ালাইজার' }, { t: 'sel', l: 'ধরন', o: Object.entries(VIZ).map(([k, v]) => [k, v.l]), get: () => c.key, set: v => c.key = v },
    { t: 'pair', f: [{ t: 'range', l: 'সংবেদনশীলতা', min: .3, max: 3, step: .05, fmt: v => Math.round(v * 100), u: '%', get: () => c.gain ?? 1, set: v => c.gain = v }, { t: 'range', l: 'বারের সংখ্যা', min: 12, max: 128, step: 4, get: () => c.n || (c.key === 'circle' ? 64 : c.key === 'dots' ? 24 : 48), set: v => c.n = v }] },
    { t: 'hint', l: 'রং দুটো মিলে ঢাল (গ্রেডিয়েন্ট) হয়। তেলাওয়াত জোরে হলে বার বড় হয়; খুব ছোট দেখালে সংবেদনশীলতা বাড়ান।' });
  if (c.gfx === 'bg') fields.push({ t: 'head', l: '🌌 পটভূমি' }, { t: 'sel', l: 'ধরন', o: Object.entries(BACKS).map(([k, v]) => [k, v.l]), get: () => c.key, set: v => c.key = v },
    { t: 'pair', f: [{ t: 'range', l: 'গতি', min: 0, max: 4, step: .1, fmt: v => Math.round(v * 100), u: '%', get: () => c.speed ?? 1, set: v => c.speed = v }, { t: 'range', l: 'ঘনত্ব', min: .3, max: 3, step: .1, fmt: v => Math.round(v * 100), u: '%', get: () => c.dens ?? 1, set: v => c.dens = v }] },
    ...(c.key === 'night' ? [{ t: 'chk', l: 'চাঁদ দেখান', get: () => c.moon !== false, set: v => { if (v) delete c.moon; else c.moon = false; } }] : []));
  if (c.gfx === 'prog') fields.push({ t: 'head', l: '⏱ অগ্রগতি বার' }, { t: 'hint', l: 'ক্লিপের শুরু থেকে শেষ পর্যন্ত ভরে ওঠে। টাইমলাইনে কিনারা টেনে কোন অংশের অগ্রগতি দেখাবে ঠিক করুন।' });
  fields.push({ t: 'head', l: 'রং ও ধরন' });
  fields.push({ t: 'pair', f: [c.gfx === 'image' ? { t: 'hint', l: '' } : { t: 'color', l: lineLike ? 'রেখার রং' : 'মূল রং', ...P('fill', '#2ec4b6') }, { t: 'color', l: second, ...P('stroke', '#ffffff') }] });
  fields.push({ t: 'pair', f: [{ t: 'range', l: lineLike ? 'রেখার মোটা' : 'বর্ডার', min: 0, max: 40, step: 1, u: '', ...P('bw', 0) }, radius ? { t: 'range', l: 'গোল কোণ', min: 0, max: 100, step: 1, u: '%', ...P('radius', 0) } : { t: 'hint', l: '' }] });
  fields.push({ t: 'pair', f: [{ t: 'range', l: 'স্বচ্ছতা', min: 0, max: 1, step: .01, ...pct, ...P('opacity', 1) }, { t: 'range', l: 'ছায়া', min: 0, max: 100, step: 1, u: '%', ...P('shadow', 0) }] });
  fields.push({ t: 'head', l: 'অবস্থান ও আকার' });
  if (shape) fields.push({ t: 'pair', f: [{ t: 'range', l: 'চওড়া', min: .01, max: 1.2, step: .005, ...pct, ...P('w', .3) }, { t: 'range', l: 'উচ্চতা', min: .005, max: 1.2, step: .005, ...pct, ...P('h', .2) }] });
  fields.push({ t: 'pair', f: [shape ? { t: 'hint', l: '' } : { t: 'range', l: 'আকার', min: .02, max: 1.5, step: .005, ...pct, ...P('size', .2) }, { t: 'range', l: 'ঘোরানো', min: -180, max: 180, step: 1, u: '°', fmt: v => (v < 0 ? '−' : '') + Math.abs(v), ...P('rot', 0) }] });
  fields.push({ t: 'pair', f: [{ t: 'range', l: 'বাম-ডান', min: 0, max: 1, step: .005, ...pct, ...P('x', .5) }, { t: 'range', l: 'উপর-নিচ', min: 0, max: 1, step: .005, ...pct, ...P('y', .5) }] });
  fields.push({ t: 'btns', b: [['মাঝখানে আনুন', () => { c.x = .5; c.y = .5; commit('clips'); renderInspector(true); live(); }], ['পুরো ভিডিও জুড়ে', () => { c.start = 0; c.dur = Math.max(1, contentDuration()); commit('clips'); renderInspector(true); live(); }]] });
  const A = () => (c.anim = c.anim || {});
  fields.push({ t: 'head', l: 'অ্যানিমেশন' },
    { t: 'sel', l: 'আসার সময়', o: Object.entries(ANIM_IN), get: () => c.anim?.in || '', set: v => A().in = v },
    { t: 'sel', l: 'থাকার সময়', o: Object.entries(ANIM_HOLD), get: () => c.anim?.hold || '', set: v => A().hold = v },
    { t: 'sel', l: 'যাওয়ার সময়', o: Object.entries(ANIM_OUT), get: () => c.anim?.out || '', set: v => A().out = v },
    { t: 'btns', b: [['সামনে আনুন', () => moveTrack(tr, -1)], ['পেছনে পাঠান', () => moveTrack(tr, 1)]] },
    { t: 'hint', l: 'সামনে আনুন/পেছনে পাঠান পুরো লেয়ারটা উপরে-নিচে সরায়। উপরের লেয়ার নিচের লেয়ারের উপরে দেখা যায়।' });
}
Object.assign(window.__app, { addGfx });


// ---------- thumbnail maker ----------
let thBg = null, thBusy = false, thFrameList = [];
const thO = () => { if (!st.p.thumb) st.p.thumb = thumbDefaults(st.p); return st.p.thumb; };
function thFirstArabic() {
  const tr = st.p.tracks.find(t => t.auto === 'ar'); const c = tr && tr.clips[0]; if (!c) return '';
  return String(c.text || '').replace(/\s*[\u0660-\u0669\u06F0-\u06F9]+\s*$/u, '').split(/\s+/).slice(0, 6).join(' ');
}
function drawThumbPreview() {
  const o = thO(), cv = $('thCv'), [W, H] = o.size.split('x').map(Number);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  drawThumb(cv.getContext('2d'), o, thBg);
}
async function thSetFrame(t) {
  const o = thO(); o.t = t;
  try { const [c] = await grabFrames([t], { maxW: 1920, videoOnly: !o.layers }); thBg = c; } catch (e) { console.warn(e); thBg = null; }
  drawThumbPreview(); scheduleSave();
}
function renderThumbForm() {
  const o = thO();
  $('thTpl').innerHTML = Object.entries(THUMB_TPL).map(([k, t]) => `<button type="button" data-k="${k}" class="${o.tpl === k ? 'on' : ''}"><b>${t.l}</b><small>${t.d}</small></button>`).join('');
  const P = (k) => ({ get: () => o[k], set: v => o[k] = v });
  const fields = [
    { t: 'area', l: 'শিরোনাম (বড় লেখা)', ...P('title') },
    { t: 'text', l: 'দ্বিতীয় লাইন', ...P('sub') },
    { t: 'text', l: 'আরবি লাইন (ফাঁকা রাখলে দেখাবে না)', ...P('ar') },
    { t: 'btns', b: [['প্রথম আয়াত থেকে নিন', () => { const a = thFirstArabic(); if (!a) return toast('আগে "টেক্সট" ট্যাবে আয়াত বসান, তারপর এখানে চাপুন।'); o.ar = a; renderThumbForm(); drawThumbPreview(); }]] },
    { t: 'text', l: 'কোণের ব্যাজ (যেমন "নতুন", "পর্ব ১")', ...P('badge') },
    { t: 'sel', l: 'মাপ', o: THUMB_SIZES, ...P('size'), structural: true },
    { t: 'pair', f: [{ t: 'color', l: 'লেখার রং', ...P('color') }, { t: 'color', l: 'সাজের রং', ...P('accent') }] },
    { t: 'range', l: 'লেখার আকার', min: 60, max: 150, step: 1, u: '%', ...P('titleSize') },
    { t: 'pair', f: [{ t: 'range', l: 'ছবি গাঢ় করা', min: 0, max: 100, step: 1, u: '%', ...P('dark') }, { t: 'range', l: 'কিনারা অন্ধকার', min: 0, max: 100, step: 1, u: '%', ...P('vign') }] },
    { t: 'pair', f: [{ t: 'range', l: 'উজ্জ্বলতা', min: 60, max: 150, step: 1, u: '%', ...P('bright') }, { t: 'range', l: 'রঙের গাঢ়তা', min: 0, max: 200, step: 1, u: '%', ...P('sat') }] },
    { t: 'chk', l: 'ভিডিওর লেখা ও স্টিকারসহ ছবি নিন', ...P('layers'), structural: true },
  ];
  $('thForm').innerHTML = formHTML(fields, 'th');
  bindForm(fields, 'th', (done, f) => {
    if (f && f.l.startsWith('ভিডিওর লেখা') && done && o.t != null) thSetFrame(o.t);
    drawThumbPreview(); if (done) scheduleSave();
  });
}
async function openThumb() {
  thO(); renderThumbForm();
  if (!thBg && !thBusy) {
    const has = st.p.tracks.some(t => t.kind === 'video' && t.clips.length);
    if (has) { thBusy = true; await thSetFrame(thO().t ?? st.t); thBusy = false; } else drawThumbPreview();
  } else drawThumbPreview();
}
$('thTpl').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; thO().tpl = b.dataset.k; renderThumbForm(); drawThumbPreview(); scheduleSave(); });
$('thHere').onclick = () => { for (const b of $('thFrames').querySelectorAll('button')) b.classList.remove('on'); thSetFrame(st.t); };
$('thFind').onclick = async () => {
  if (thBusy) return; const D = contentDuration(); if (!D || !st.p.tracks.some(t => t.kind === 'video' && t.clips.length)) return toast('আগে একটা ভিডিও যোগ করুন।');
  thBusy = true; $('thFind').disabled = true; $('thFind').textContent = 'খোঁজা হচ্ছে…';
  try {
    const n = 8, times = Array.from({ length: n }, (_, i) => +(D * (i + .5) / n).toFixed(2));
    const cs = await grabFrames(times, { maxW: 320, videoOnly: !thO().layers });
    const sc = cs.map(frameScore), best = sc.indexOf(Math.max(...sc));
    thFrameList = times.map((t, i) => ({ t, url: cs[i].toDataURL('image/jpeg', .75), best: i === best }));
    $('thFrames').innerHTML = thFrameList.map((f, i) => `<button type="button" data-i="${i}" title="${fmtTime(f.t)}">${f.best ? '<i>সেরা</i>' : ''}<img src="${f.url}" alt=""><small>${fmtTime(f.t)}</small></button>`).join('');
    const bb = $('thFrames').children[best]; bb && bb.classList.add('on'); await thSetFrame(times[best]);
    toast('ভিডিওর ৮টা জায়গা থেকে ছবি নেওয়া হয়েছে। সবচেয়ে পরিষ্কার ছবিটা "সেরা" চিহ্ন দেওয়া। অন্যটা চাইলে চাপুন।', 5000);
  } catch (e) { console.warn(e); toast('ফ্রেম নেওয়া গেল না।'); }
  thBusy = false; $('thFind').disabled = false; $('thFind').textContent = '✨ ভালো ফ্রেম খুঁজুন';
};
$('thFrames').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; for (const x of $('thFrames').children) x.classList.toggle('on', x === b); thSetFrame(thFrameList[+b.dataset.i].t); });
$('thImg').addEventListener('change', e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); thBg = c; thO().t = null; drawThumbPreview(); URL.revokeObjectURL(img.src); };
  img.onerror = () => toast('এই ছবিটি খোলা গেল না।'); img.src = URL.createObjectURL(f);
});
$('thCv').onclick = () => { const d = $('thBig'), c = $('thBigCv'), s = $('thCv'); c.width = s.width; c.height = s.height; c.getContext('2d').drawImage(s, 0, 0); d.showModal(); };
async function saveThumb(type) {
  drawThumbPreview(); const b = await thumbBlob($('thCv'), type);
  const name = `${(st.p.name || 'thumbnail').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - থাম্বনেইল.${type === 'png' ? 'png' : 'jpg'}`;
  const where = await saveBlob(b, name); window.__lastThumb = b;
  toast(`থাম্বনেইল সেভ হয়েছে (${(b.size / 1024).toFixed(0).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d])} KB)${where ? ': ' + where : ''}`);
}
$('thJpg').onclick = () => saveThumb('jpg'); $('thPng').onclick = () => saveThumb('png');
Object.assign(window.__app, { openThumb, thSetFrame, drawThumbPreview, saveThumb });

// ===================== layout v2: rail, quick toolbar, menus, palette =====================
const SV = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
const UI_IC = {
  media: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  fx: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7" stroke-dasharray="2 3"/><circle cx="12" cy="12" r="10.5" stroke-dasharray="1 4"/>',
  gfx: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9.5L21 14.5V5a2 2 0 0 0-2-2z"/><path d="M15 21v-4a2 2 0 0 1 2-2h4"/>',
  thumb: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3z"/>',
  trans: '<rect x="2" y="6" width="9" height="12" rx="1"/><rect x="13" y="6" width="9" height="12" rx="1"/><path d="M9 12h6M13 10l2 2-2 2"/>',
  sound: '<path d="M2 12h2M6 8v8M10 4v16M14 7v10M18 10v4M22 12h0"/>',
  ana: '<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/>',
  project: '<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  split: '<path d="M12 3v18"/><path d="M5 8l-3 4 3 4M19 8l3 4-3 4"/>', copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
  paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  dup: '<rect x="3" y="3" width="12" height="12" rx="2"/><rect x="9" y="9" width="12" height="12" rx="2"/>', del: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
  fi: '<path d="M3 20L21 4v16z"/>', fo: '<path d="M3 4l18 16H3z"/>', mute: '<path d="M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  vol: '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>', up: '<path d="M12 19V5M5 12l7-7 7 7"/>', down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  marker: '<path d="M12 22s7-6.4 7-12a7 7 0 0 0-14 0c0 5.6 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  mosque: '<path d="M12 3c-3 2.5-5 4-5 7h10c0-3-2-4.5-5-7zM5 10h14v10H5zM10 20v-4a2 2 0 0 1 4 0v4"/>', blur: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="4"/>',
  detach: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
};
const TAB_INFO = { media: ['মিডিয়া', 'media'], text: ['লেখা ও আয়াত', 'text'], fx: ['ব্লার ও ওয়াটারমার্ক', 'fx'], gfx: ['স্টিকার ও শেপ', 'gfx'], thumb: ['থাম্বনেইল', 'thumb'], trans: ['ট্রানজিশন', 'trans'], sound: ['সাউন্ড', 'sound'], ana: ['বিশ্লেষণ', 'ana'], project: ['প্রজেক্ট', 'project'] };
const RAIL_LBL = { media: 'মিডিয়া', text: 'লেখা', fx: 'ব্লার', gfx: 'স্টিকার', thumb: 'থাম্বনেইল', trans: 'ট্রানজিশন', sound: 'সাউন্ড', ana: 'বিশ্লেষণ', project: 'প্রজেক্ট' };
for (const b of $('rail').querySelectorAll('[data-tab]')) { const k = b.dataset.tab; b.innerHTML = SV(UI_IC[TAB_INFO[k][1]]) + `<span>${RAIL_LBL[k]}</span>`; b.title = TAB_INFO[k][0]; }
const appEl = $('app');
function openTab(k, toggle) {
  const b = $('rail').querySelector(`[data-tab="${k}"]`); if (!b) return;
  const already = b.getAttribute('aria-selected') === 'true' && !appEl.classList.contains('nopanel');
  if (toggle && already) { appEl.classList.add('nopanel'); localStorage.setItem('ts.panel', '0'); return; }
  appEl.classList.remove('nopanel'); localStorage.setItem('ts.panel', '1');
  if (!already) b.click();
}
// clicking the selected rail icon again folds the panel away
$('rail').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  $('pTitle').textContent = TAB_INFO[b.dataset.tab][0];
  if (appEl.classList.contains('nopanel')) { appEl.classList.remove('nopanel'); localStorage.setItem('ts.panel', '1'); }
}, true);
$('rail').addEventListener('pointerdown', e => { const b = e.target.closest('[data-tab]'); if (b && b.getAttribute('aria-selected') === 'true' && !appEl.classList.contains('nopanel')) { e.preventDefault(); b.dataset.fold = '1'; } });
$('rail').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.fold) { delete b.dataset.fold; appEl.classList.add('nopanel'); localStorage.setItem('ts.panel', '0'); } });
$('pClose').onclick = () => { appEl.classList.add('nopanel'); localStorage.setItem('ts.panel', '0'); };
if (localStorage.getItem('ts.panel') === '0' && !matchMedia('(max-width:760px)').matches) appEl.classList.add('nopanel');

// ---------- quick toolbar ----------
function needSel() { const f = selTarget(); if (!f) toast('আগে টাইমলাইনে বা প্রিভিউতে একটা ক্লিপ বাছুন।'); return f; }
function setFade(which, f = needSel()) { if (!f) return; const c = f.clip, k = which === 'in' ? 'fadeIn' : 'fadeOut'; c[k] = c[k] > 0 ? 0 : Math.min(1, c.dur / 3); commit('clips'); pv.refresh(); toast(c[k] ? (which === 'in' ? 'ফেড-ইন দেওয়া হয়েছে' : 'ফেড-আউট দেওয়া হয়েছে') : 'ফেড সরানো হয়েছে'); }
function mosqueSound() { const ts = soundTargets(); if (!ts.length) return toast('শব্দসহ কোনো ক্লিপ নেই।'); for (const c of ts) { const keep = c.enh && c.enh.match ? { match: c.enh.match, mamt: c.enh.mamt } : {}; c.enh = { preset: 'masjid', ...ENH_PRESETS.masjid.s, ...keep }; } commit('clips'); pv.refresh(); toast(`${bnum(ts.length)}টি ক্লিপে "মসজিদ" সাউন্ড লাগানো হয়েছে`); }
function addTextAt(t) { const c = { ...baseText(), start: t, text: 'আপনার লেখা' }; placeOnFreeTrack('text', c); st.sel = c.id; commit('all'); pv.draw(); openTab('text'); }
$('qDup').onclick = () => needSel() && duplicateSel();
$('qFi').onclick = () => setFade('in'); $('qFo').onclick = () => setFade('out');
$('qMosque').onclick = mosqueSound;
$('qText').onclick = () => addTextAt(st.t);
$('qGfx').onclick = () => openTab('gfx');
$('qThumb').onclick = () => openTab('thumb');
$('qMark').onclick = () => addMarker(st.t);
const snapBtn = $('qSnap'); const syncSnap = () => snapBtn.setAttribute('aria-pressed', String(st.snap !== false)); st.snap = localStorage.getItem('ts.snap') !== '0'; syncSnap();
snapBtn.onclick = () => { st.snap = !st.snap; localStorage.setItem('ts.snap', st.snap ? '1' : '0'); syncSnap(); toast(st.snap ? 'চুম্বক চালু: ক্লিপ পাশের ক্লিপ, প্লেহেড আর মার্কারে লেগে যাবে' : 'চুম্বক বন্ধ'); };
function setTheme(light) { document.body.classList.toggle('light', light); localStorage.setItem('ts.theme', light ? 'light' : 'dark'); document.querySelector('meta[name=theme-color]').content = light ? '#ffffff' : '#15121c'; renderTL(); }
$('qTheme').onclick = () => setTheme(!document.body.classList.contains('light'));
if (localStorage.getItem('ts.theme') === 'light') setTheme(true);

// ---------- markers ----------
function addMarker(t) {
  const m = st.p.markers || (st.p.markers = []);
  if (m.some(x => Math.abs(x.t - t) < .05)) return toast('এখানে আগেই মার্কার আছে।');
  m.push({ t: +t.toFixed(3), label: `মার্কার ${bnum(m.length + 1)}` }); m.sort((a, b) => a.t - b.t); commit('all');
  toast('মার্কার দেওয়া হয়েছে। মার্কারে চাপলে সেখানে যাবে, ডান-ক্লিকে নাম বদলানো বা মোছা যায়।');
}

// ---------- context menu ----------
let cmenu = null;
function closeMenu() { if (cmenu) { cmenu.remove(); cmenu = null; } }
function showMenu(x, y, items) {
  closeMenu(); cmenu = document.createElement('div'); cmenu.className = 'cmenu'; cmenu.setAttribute('role', 'menu');
  cmenu.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button role="menuitem" data-i="${i}" class="${it.bad ? 'bad' : ''}">${it.ic ? SV(UI_IC[it.ic]) : '<svg></svg>'}${it.l}${it.k ? `<kbd>${it.k}</kbd>` : ''}</button>`).join('');
  document.body.appendChild(cmenu);
  const r = cmenu.getBoundingClientRect(); cmenu.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; cmenu.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  cmenu.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const it = items[+b.dataset.i]; closeMenu(); it.run(); };
  cmenu.querySelector('button')?.focus();
}
addEventListener('pointerdown', e => { if (cmenu && !cmenu.contains(e.target)) closeMenu(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
addEventListener('resize', closeMenu);
function clipMenu(f, t) {
  const c = f.clip, k = f.track.kind, inside = t > c.start + .03 && t < c.start + c.dur - .03, snd = k === 'audio' || k === 'video', vis = k !== 'audio';
  const it = [];
  if (inside) it.push({ ic: 'split', l: 'এখানে ভাগ করুন', k: 'S', run: () => { const b = splitClip(c.id, t); if (b) { commit('all'); pv.refresh(); } } });
  it.push({ ic: 'cut', l: 'কাটুন', k: 'Ctrl X', run: () => { copySel(); deleteSel(); } }, { ic: 'copy', l: 'কপি', k: 'Ctrl C', run: copySel }, { ic: 'dup', l: 'ডুপ্লিকেট', k: 'Ctrl D', run: duplicateSel }, '-',
    { ic: 'fi', l: c.fadeIn > 0 ? 'ফেড-ইন সরান' : 'ফেড-ইন দিন', run: () => setFade('in', f) }, { ic: 'fo', l: c.fadeOut > 0 ? 'ফেড-আউট সরান' : 'ফেড-আউট দিন', run: () => setFade('out', f) });
  if (snd) it.push({ ic: (c.vol ?? 1) > 0 ? 'mute' : 'vol', l: (c.vol ?? 1) > 0 ? 'নিঃশব্দ করুন' : 'শব্দ ফেরান', run: () => { c.vol = (c.vol ?? 1) > 0 ? 0 : 1; commit('clips'); pv.refresh(); } }, { ic: 'mosque', l: 'মসজিদের মতো সাউন্ড', run: mosqueSound });
  if (k === 'video') {
    it.push({ ic: 'fit', l: 'ছবির ভেতরে ছবি (PiP) বানান', run: () => makePip(f, 'br') }, { ic: 'blur', l: c.key ? 'সবুজ পর্দা বন্ধ' : 'সবুজ পর্দা সরান (ক্রোমা কি)', run: () => toggleKey(c) });
    if ((c.vol ?? 1) > 0) it.push({ ic: 'detach', l: 'শব্দ আলাদা ট্র্যাকে নিন', run: () => detachAudio(c) });
    it.push({ ic: 'blur', l: c.fit === 'blur' ? 'পটভূমি ঝাপসা বন্ধ' : 'ফাঁকা জায়গা ঝাপসা ছবিতে ভরান', run: () => { c.fit = c.fit === 'blur' ? 'contain' : 'blur'; commit('clips'); pv.draw(); } });
  }
  if (vis && k !== 'video') it.push('-', { ic: 'up', l: 'সামনে আনুন (উপরের লেয়ার)', run: () => moveTrack(f.track, -1) }, { ic: 'down', l: 'পেছনে পাঠান', run: () => moveTrack(f.track, 1) });
  it.push('-', { ic: 'del', l: 'মুছুন', k: 'Del', bad: true, run: deleteSel });
  return it;
}
function laneMenu(t) {
  return [{ ic: 'paste', l: 'এখানে পেস্ট করুন', k: 'Ctrl V', run: () => { pv.seek(t); $('bPaste').onclick(); } },
    { ic: 'marker', l: 'এখানে মার্কার দিন', k: 'M', run: () => addMarker(t) }, { ic: 'text', l: 'এখানে লেখা যোগ করুন', run: () => addTextAt(t) }, '-',
    { ic: 'fit', l: 'পুরো টাইমলাইন দেখুন', run: fit }];
}
const tlRoot = $('timeline');
tlRoot.addEventListener('contextmenu', e => {
  const tg = document.elementFromPoint(e.clientX, e.clientY) || e.target; // the drag code captures the pointer, so e.target can be the rows box
  const mk = tg.closest('.tl-mk');
  const sc = tlRoot.querySelector('#tlScroll'), r = sc.getBoundingClientRect(), t = Math.max(0, (e.clientX - r.left - 132 + sc.scrollLeft) / st.pps);
  e.preventDefault();
  if (mk) { const m = st.p.markers[+mk.dataset.i]; return showMenu(e.clientX, e.clientY, [
    { ic: 'text', l: 'নাম বদলান', run: () => { const v = prompt('মার্কারের নাম', m.label); if (v != null) { m.label = v; commit('all'); } } },
    { ic: 'del', l: 'মার্কার মুছুন', bad: true, run: () => { st.p.markers.splice(+mk.dataset.i, 1); commit('all'); } }]); }
  const hd = tg.closest('.tl-head[data-track]');
  if (hd) { const tr = st.p.tracks.find(x => x.id === hd.dataset.track); if (tr) { st.selTrack = tr.id; st.sel = null; emit('select'); renderTL(); return showMenu(e.clientX, e.clientY, trackMenu(tr)); } }
  const ce = tg.closest('.clip[data-clip]');
  if (ce) { st.sel = ce.dataset.clip; st.selTrack = null; emit('select'); renderTL(); const f = findClip(st.sel); if (f) return showMenu(e.clientX, e.clientY, clipMenu(f, t)); }
  const ln = tg.closest('.tl-lane[data-track]'), ltr = ln && st.p.tracks.find(x => x.id === ln.dataset.track);
  if (tg.closest('.tl-lane, .tl-ruler, #tlRows')) showMenu(e.clientX, e.clientY, ltr ? [...laneMenu(t), '-', ...trackMenu(ltr)] : laneMenu(t));
});
$('overlay').addEventListener('contextmenu', e => {
  e.preventDefault(); const f = selTarget(); if (f && activeAt(f.clip, st.t)) showMenu(e.clientX, e.clientY, clipMenu(f, st.t));
  else showMenu(e.clientX, e.clientY, [{ ic: 'text', l: 'এখানে লেখা যোগ করুন', run: () => addTextAt(st.t) }, { ic: 'gfx', l: 'স্টিকার যোগ করুন', run: () => openTab('gfx') }, { ic: 'marker', l: 'মার্কার দিন', run: () => addMarker(st.t) }]);
});

// ---------- floating toolbar over the selected clip ----------
const ftool = document.createElement('div'); ftool.id = 'ftool'; ftool.hidden = true;
ftool.innerHTML = [['split', 'প্লেহেডে ভাগ করুন (S)', () => splitSel()], ['dup', 'ডুপ্লিকেট', () => duplicateSel()], ['fi', 'ফেড-ইন', () => setFade('in')], ['fo', 'ফেড-আউট', () => setFade('out')], ['more', 'আরো (ডান-ক্লিক মেনু)', 'more'], ['del', 'মুছুন', () => deleteSel()]]
  .map(([i, t], n) => `<button data-n="${n}" data-tip="${t}" aria-label="${t}" class="${i === 'del' ? 'bad' : ''}">${SV(UI_IC[i])}</button>`).join('');
document.body.appendChild(ftool);
const FT = [() => splitSel(), () => duplicateSel(), () => setFade('in'), () => setFade('out'), null, () => deleteSel()];
ftool.onclick = e => { const b = e.target.closest('[data-n]'); if (!b) return; const n = +b.dataset.n; if (n === 4) { const f = selTarget(), r = b.getBoundingClientRect(); if (f) showMenu(r.left, r.bottom + 4, clipMenu(f, st.t)); return; } FT[n](); };
function placeFtool() {
  const el = st.sel && tlRoot.querySelector(`.clip[data-clip="${st.sel}"]`), sc = tlRoot.querySelector('#tlScroll');
  if (!el || !sc) { ftool.hidden = true; return; }
  const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
  const x = Math.max(s.left + 132, Math.min(r.left, s.right - 210)), y = r.top - 40;
  if (r.right < s.left + 132 || r.left > s.right || y < s.top - 10 || r.bottom > s.bottom + 4) { ftool.hidden = true; return; }
  ftool.hidden = false; ftool.style.left = x + 'px'; ftool.style.top = Math.max(s.top - 6, y) + 'px';
}
onChange(() => requestAnimationFrame(placeFtool));
tlRoot.addEventListener('scroll', () => requestAnimationFrame(placeFtool), true);
addEventListener('resize', () => requestAnimationFrame(placeFtool));
tlRoot.addEventListener('pointerup', () => requestAnimationFrame(placeFtool));

// ---------- command palette (Ctrl+K) ----------
function commands() {
  const L = [];
  const add = (g, l, run, k = '', kw = '') => L.push({ g, l, run, k, kw });
  for (const [k, [l]] of Object.entries(TAB_INFO)) add('প্যানেল', l, () => openTab(k));
  add('ফাইল', 'ফাইল যোগ করুন', () => $('fileIn').click(), '', 'import upload open video audio');
  add('ফাইল', 'প্রজেক্ট ফাইল সেভ করুন (.tilawat)', saveProjectFile, '', 'save backup');
  add('ফাইল', 'প্রজেক্ট ফাইল খুলুন', openProjectFile, '', 'open load');
  add('ফাইল', 'এক্সপোর্ট (ভিডিও/অডিও)', () => $('bExport').click(), '', 'export mp4 mp3 wav');
  add('সম্পাদনা', 'আগের মতো', () => $('bUndo').click(), 'Ctrl Z', 'undo'); add('সম্পাদনা', 'আবার', () => $('bRedo').click(), 'Ctrl Y', 'redo');
  add('সম্পাদনা', 'প্লেহেডে ভাগ করুন', splitSel, 'S', 'split cut'); add('সম্পাদনা', 'ডুপ্লিকেট', () => needSel() && duplicateSel(), 'Ctrl D', 'duplicate');
  add('সম্পাদনা', 'কপি', copySel, 'Ctrl C'); add('সম্পাদনা', 'পেস্ট', () => $('bPaste').onclick(), 'Ctrl V'); add('সম্পাদনা', 'মুছুন', deleteSel, 'Del', 'delete');
  add('সম্পাদনা', 'ফেড-ইন দিন', () => setFade('in'), '', 'fade'); add('সম্পাদনা', 'ফেড-আউট দিন', () => setFade('out'), '', 'fade');
  add('সম্পাদনা', 'মার্কার দিন', () => addMarker(st.t), 'M', 'marker');
  add('সম্পাদনা', 'চুম্বক চালু/বন্ধ', () => snapBtn.click(), '', 'snap magnet');
  add('যোগ করুন', 'লেখা যোগ করুন', () => addTextAt(st.t), '', 'text title');
  add('যোগ করুন', 'আয়াত বসান (স্বয়ংক্রিয় সাবটাইটেল)', () => openTab('text'), '', 'ayah subtitle quran');
  for (const [k, p] of Object.entries(ENH_PRESETS)) add('সাউন্ড', `সাউন্ড প্রিসেট: ${p.n}`, () => { const ts = soundTargets(); if (!ts.length) return toast('শব্দসহ কোনো ক্লিপ নেই।'); for (const c of ts) c.enh = { preset: k, ...p.s }; commit('clips'); pv.refresh(); toast(`"${p.n}" সাউন্ড লাগানো হয়েছে`); }, '', 'reverb sound preset');
  for (const [k, s] of Object.entries(STICKERS)) add('স্টিকার', s.l, () => addGfx('sticker', k), '', 'sticker');
  for (const [k, s] of Object.entries(SHAPES)) add('শেপ', s.l, () => addGfx('shape', k), '', 'shape');
  add('সাউন্ড', 'AI নয়েজ পরিষ্কার', () => openTab('sound'), '', 'noise ai'); add('সাউন্ড', 'রেফারেন্স কণ্ঠ মেলান', () => { openTab('sound'); $('refJump')?.click(); }, '', 'reference match');
  add('দেখুন', 'আলো/অন্ধকার থিম', () => $('qTheme').click(), '', 'theme light dark'); add('দেখুন', 'পুরো টাইমলাইন দেখুন', fit, '', 'zoom fit');
  add('ভিডিও', '৯:১৬ শর্টস বানান (ঝাপসা পটভূমিসহ)', () => { makeVertical(); for (const tr of st.p.tracks) if (tr.kind === 'video') for (const c of tr.clips) c.fit = 'blur'; commit('all'); pv.resize(); pv.draw(); }, '', 'shorts reels vertical');
  add('ভিডিও', '৯:১৬ শর্টস বানান (পাশ কেটে ফ্রেম ভরা)', () => makeVertical(), '', 'shorts reels vertical crop');
  add('ভিডিও', 'থাম্বনেইল বানান', () => openTab('thumb'), '', 'thumbnail');
  for (const [k, v] of Object.entries(VIZ)) add('যোগ করুন', `অডিও ভিজ্যুয়ালাইজার: ${v.l}`, () => addGfx('viz', k), '', 'visualizer audio bars wave');
  for (const [k, v] of Object.entries(BACKS)) add('যোগ করুন', `চলমান পটভূমি: ${v.l}`, () => addGfx('bg', k), '', 'background animated');
  add('যোগ করুন', 'অগ্রগতি বার', () => addGfx('prog', 'bar'), '', 'progress bar');
  add('ভিডিও', 'ছবির ভেতরে ছবি (PiP) বানান', () => { const f = needSel(); if (f && f.track.kind === 'video') makePip(f, 'br'); else if (f) toast('একটা ভিডিও বা ছবির ক্লিপ বাছুন।'); }, '', 'pip picture in picture');
  add('ভিডিও', 'সবুজ পর্দা সরান (ক্রোমা কি)', () => { const f = needSel(); if (f && f.track.kind === 'video') toggleKey(f.clip); else if (f) toast('একটা ভিডিও বা ছবির ক্লিপ বাছুন।'); }, '', 'green screen chroma key');
  for (const [k, t] of Object.entries(TEMPLATES)) add('টেমপ্লেট', `টেমপ্লেট: ${t.l}`, () => applyTemplate({ ...t, key: k }), '', 'template');
  for (const t of myTpls()) add('টেমপ্লেট', `টেমপ্লেট: ${t.l}`, () => applyTemplate(t), '', 'template');
  return L;
}
const askAi = async q => { try { await aiCommand(q); } catch (e) { console.warn(e); } };
let palEl = null;
function openPalette() {
  if (palEl) return; const all = commands();
  palEl = document.createElement('div'); palEl.id = 'pal';
  palEl.innerHTML = `<div class="box" role="dialog" aria-label="কমান্ড"><input placeholder="কী করতে চান? যেমন: ফেড, মসজিদ, স্টিকার, এক্সপোর্ট…" aria-label="কমান্ড খুঁজুন"><div class="list" role="listbox"></div><div class="foot">↑↓ বাছাই · Enter চালান · Esc বন্ধ · মিল না পেলে Enter চাপলে AI-কে পাঠাবে</div></div>`;
  document.body.appendChild(palEl);
  const inp = palEl.querySelector('input'), list = palEl.querySelector('.list'); let sel = 0, shown = [];
  const draw = () => {
    const q = inp.value.trim().toLowerCase();
    shown = q ? all.filter(c => (c.l + ' ' + c.g + ' ' + c.kw).toLowerCase().includes(q)) : all.slice(0, 40);
    if (q && !shown.length) shown = [{ g: 'AI', l: `AI-কে বলুন: "${inp.value.trim()}"`, run: () => askAi(inp.value.trim()) }];
    sel = Math.min(sel, shown.length - 1);
    list.innerHTML = shown.slice(0, 60).map((c, i) => `<div class="it ${i === sel ? 'on' : ''}" data-i="${i}" role="option"><span class="g">${c.g}</span>${esc(c.l)}${c.k ? `<small>${c.k}</small>` : ''}</div>`).join('');
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  };
  const go = i => { const c = shown[i]; closePalette(); c && c.run(); };
  inp.oninput = () => { sel = 0; draw(); };
  inp.onkeydown = e => { if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter') { e.preventDefault(); go(sel); } else if (e.key === 'Escape') closePalette(); e.stopPropagation(); };
  list.onclick = e => { const it = e.target.closest('[data-i]'); if (it) go(+it.dataset.i); };
  palEl.onpointerdown = e => { if (e.target === palEl) closePalette(); };
  draw(); inp.focus();
}
function closePalette() { if (palEl) { palEl.remove(); palEl = null; } }
$('qCmd').onclick = openPalette;
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'm' || e.key === 'M') { e.preventDefault(); addMarker(st.t); }
}, true);

// ---------- project file (.tilawat = zip of project.json + media) ----------
async function saveProjectFile() {
  const files = [{ name: 'project.json', blob: new Blob([JSON.stringify(st.p)], { type: 'application/json' }) }];
  for (const id of Object.keys(st.p.media || {})) { const f = st.media[id]?.file; if (f) files.push({ name: 'media/' + id, blob: f }); }
  toast('প্রজেক্ট ফাইল তৈরি হচ্ছে…', 30000);
  const blob = await zip(files), name = `${(st.p.name || 'project').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.tilawat`;
  const where = await saveBlob(blob, name); window.__lastProj = blob;
  toast(`প্রজেক্ট ফাইল সেভ হয়েছে (${bnum((blob.size / 1048576).toFixed(1))} MB)${where ? ': ' + where : ''}। অন্য ফোন বা কম্পিউটারে এই ফাইল খুললেই সব আগের মতো আসবে।`, 7000);
}
function unzip(buf) { // store-only zip as written by zip()
  const d = new DataView(buf), out = {}; let p = 0;
  while (p + 30 <= buf.byteLength && d.getUint32(p, true) === 0x04034b50) {
    const method = d.getUint16(p + 8, true), size = d.getUint32(p + 18, true), nl = d.getUint16(p + 26, true), xl = d.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 30, nl)), start = p + 30 + nl + xl;
    if (method !== 0) throw new Error('compressed');
    out[name] = new Uint8Array(buf, start, size); p = start + size;
  }
  return out;
}
async function loadProjectBlob(file) {
  const z = unzip(await file.arrayBuffer()); if (!z['project.json']) throw new Error('not a project');
  const p = JSON.parse(new TextDecoder().decode(z['project.json']));
  for (const [id, m] of Object.entries(p.media || {})) { const data = z['media/' + id]; if (data) await saveMediaBlob(id, new File([data], m.name || id, { type: m.type || '' })); }
  pv.pause && pv.pause(); pv.dropElements && pv.dropElements(); st.media = {}; st.p = p; st.sel = null; resetHistory(); pv.resize();
  const missing = await restoreMedia(); await saveNow(); emit('all'); fit(); $('pname').textContent = p.name || '';
  toast(missing.length ? `খোলা হয়েছে, তবে কিছু ফাইল পাওয়া যায়নি: ${missing.join(', ')}` : `"${p.name}" প্রজেক্ট খোলা হয়েছে`, 5000);
}
function openProjectFile() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.tilawat,application/zip';
  i.onchange = async () => { const f = i.files[0]; if (!f) return; try { toast('প্রজেক্ট খোলা হচ্ছে…', 60000); await loadProjectBlob(f); } catch (e) { console.warn(e); toast('এটা তেলাওয়াত স্টুডিওর প্রজেক্ট ফাইল নয়, বা ফাইলটা নষ্ট।'); } };
  i.click();
}
Object.assign(window.__app, { openPalette, showMenu, clipMenu, addMarker, saveProjectFile, loadProjectBlob, openTab, setTheme, placeFtool });

// ---------- inspector empty state: project summary + quick tips ----------
function emptyInspector() {
  const n = k => st.p.tracks.filter(t => t.kind === k).reduce((a, t) => a + t.clips.length, 0), d = projectDuration();
  const kb = (k, l) => `<div><kbd>${k}</kbd>${l}</div>`;
  return `<h2>প্রজেক্ট</h2><div class="tips">
    <div>⏱ দৈর্ঘ্য: <b>${fmtTime(d)}</b> · মাপ ${bnum(st.p.w)}×${bnum(st.p.h)}</div>
    <div>🎬 ভিডিও ${bnum(n('video'))} · 🎵 অডিও ${bnum(n('audio'))} · 🔤 লেখা ${bnum(n('text'))} · ⭐ স্টিকার ${bnum(n('gfx'))}</div>
    <p class="hint" style="margin:4px 0 0">কোনো ক্লিপে চাপলে এখানে তার সব সেটিং আসবে। ক্লিপে <b>ডান-ক্লিক</b> করলে কাজের মেনু আসবে।</p>
    <h4>দ্রুত কাজ</h4>${kb('Ctrl K', 'যেকোনো ফিচার খুঁজুন')}${kb('Space', 'চালান / থামান')}${kb('S', 'প্লেহেডে ভাগ করুন')}${kb('M', 'মার্কার দিন')}${kb('Ctrl D', 'ডুপ্লিকেট')}${kb('Ctrl Z', 'আগের মতো')}${kb('Del', 'মুছুন')}
  </div>`;
}

// ---------- audio-only projects: scrolling waveform instead of a black box ----------
const awave = $('awave');
function hasVisual() { return st.p.tracks.some(t => t.kind !== 'audio' && t.clips.length); }
function drawAudioView() {
  const show = !hasVisual() && st.p.tracks.some(t => t.kind === 'audio' && t.clips.length);
  awave.hidden = !show; if (!show) return;
  const r = awave.getBoundingClientRect(), dpr = devicePixelRatio || 1, W = Math.max(1, r.width), H = Math.max(1, r.height);
  if (awave.width !== Math.round(W * dpr) || awave.height !== Math.round(H * dpr)) { awave.width = Math.round(W * dpr); awave.height = Math.round(H * dpr); }
  const g = awave.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const light = document.body.classList.contains('light'), span = 12, t0 = st.t - span / 2, mid = H * .46, amp = H * .34;
  const cs = getComputedStyle(document.body), acc = cs.getPropertyValue('--acc').trim() || '#2ec4b6', acc2 = cs.getPropertyValue('--acc2').trim() || '#f2c14e';
  const val = t => { let v = 0; for (const tr of st.p.tracks) { if (tr.kind !== 'audio' || tr.muted) continue; for (const c of tr.clips) { if (t < c.start || t >= c.start + c.dur) continue; const pk = st.media[c.media]?.peaks; if (!pk) continue; const i = Math.floor(((c.in || 0) + (t - c.start) * (c.speed || 1)) * pk.perSec); v = Math.max(v, (pk.p[i] || 0) * (c.vol ?? 1) * (tr.vol ?? 1)); } } return Math.min(1, v); };
  const step = 3; let lvl = 0;
  for (let x = 0; x < W; x += step) {
    const t = t0 + x / W * span, v = val(t), h = Math.max(1, v * amp), past = x < W / 2;
    g.fillStyle = past ? acc : (light ? '#b9aecb' : '#5b5070'); g.globalAlpha = past ? .95 : .8;
    g.fillRect(x, mid - h, step - 1, h * 2);
    if (Math.abs(x - W / 2) < step * 2) lvl = Math.max(lvl, v);
  }
  g.globalAlpha = 1; g.fillStyle = acc2; g.fillRect(W / 2 - 1, mid - amp - 14, 2, amp * 2 + 28);
  // level meter + time
  const mw = Math.min(360, W * .5), mx = (W - mw) / 2, my = H * .86;
  g.fillStyle = light ? '#d6cfe0' : '#2d2638'; g.fillRect(mx, my, mw, 10);
  const lg = g.createLinearGradient(mx, 0, mx + mw, 0); lg.addColorStop(0, '#3ecf8e'); lg.addColorStop(.7, acc2); lg.addColorStop(1, '#ff5d5d');
  g.fillStyle = lg; g.fillRect(mx, my, mw * lvl, 10);
  g.fillStyle = light ? '#1e1828' : '#f1ecf6'; g.font = `${Math.round(Math.max(15, H * .055))}px Kalpurush, sans-serif`; g.textAlign = 'center';
  g.fillText(`${fmtTime(st.t)}  ·  ${st.p.name || 'অডিও প্রজেক্ট'}`, W / 2, H * .13);
}
awave.addEventListener('click', () => $('bPlay').click());
onChange(() => requestAnimationFrame(drawAudioView));
new ResizeObserver(() => drawAudioView()).observe($('stage'));
{ let last = -1; (function loop() { if (!awave.hidden && st.t !== last) { last = st.t; drawAudioView(); } requestAnimationFrame(loop); })(); }
Object.assign(window.__app, { drawAudioView });

// ===================== word-by-word captions & keyframes =====================
import { KF_PRESETS, kfSet, kfNear, kfValues, kfApplyPreset, kfKind, KF_PROPS, kfAt } from './kf.js';
const HL_MODES = [['', 'বন্ধ'], ['color', 'যে শব্দ পড়া হচ্ছে সেটা রঙিন'], ['sweep', 'কারাওকে: পড়া শব্দগুলো রঙিন হতে থাকে'], ['build', 'শব্দ একটা একটা করে আসে']];
function wordFields(c, fields) {
  const P = (k, d) => ({ get: () => c[k] ?? d, set: v => c[k] = v });
  fields.push({ t: 'range', l: 'স্বচ্ছতা', min: 0, max: 1, step: .01, ...P('opacity', 1), fmt: v => Math.round(v * 100), u: '%' },
    { t: 'head', l: '✨ শব্দ ধরে ক্যাপশন' },
    { t: 'sel', l: 'শব্দ ধরে হাইলাইট', o: HL_MODES, get: () => c.hl || '', set: v => { if (v) c.hl = v; else delete c.hl; } });
  if (!c.hl) { fields.push({ t: 'hint', l: 'তেলাওয়াতের সাথে সাথে আয়াতের শব্দগুলো একটা একটা করে রঙিন হবে। দর্শক বুঝতে পারবে এখন কোন শব্দ পড়া হচ্ছে।' }); return; }
  fields.push({ t: 'pair', f: [{ t: 'color', l: 'হাইলাইটের রং', ...P('hlColor', '#f2c14e') }, { t: 'chk', l: 'শব্দের পেছনে বক্স', ...P('hlBox', false) }] },
    { t: 'chk', l: 'শব্দের সময় তেলাওয়াত শুনে মেলান (বিরতিতে থামবে)', get: () => c.hlAudio !== false, set: v => { if (v) delete c.hlAudio; else c.hlAudio = false; } },
    { t: 'pair', f: [{ t: 'range', l: 'শুরুতে দেরি', min: 0, max: 3, step: .05, u: ' সে', ...P('hlLead', 0) }, { t: 'range', l: 'শেষের আগে থামা', min: 0, max: 3, step: .05, u: ' সে', ...P('hlTail', .3) }] },
    { t: 'btns', b: [['সব লেখায় একই হাইলাইট দিন', () => { let n = 0; for (const tr of st.p.tracks) if (tr.kind === 'text') for (const x of tr.clips) if (x !== c) { for (const k of ['hl', 'hlColor', 'hlBox', 'hlAudio', 'hlLead', 'hlTail']) { if (c[k] === undefined) delete x[k]; else x[k] = c[k]; } n++; } commit('clips'); pv.draw(); toast(`আরো ${bnum(n)}টি লেখায় একই হাইলাইট দেওয়া হয়েছে`); }]] },
    { t: 'hint', l: 'হাইলাইট আগে বা পরে চললে "শুরুতে দেরি" আর "শেষের আগে থামা" দিয়ে মিলিয়ে নিন। চালিয়ে দেখুন।' });
}
const kfLabel = t => bnum(t.toFixed(1)) + ' সে';
function kfFields(c, fields) {
  const rel = st.t - c.start, inside = rel >= -1e-3 && rel <= c.dur + 1e-3, here = inside && kfNear(c, rel), n = (c.kf || []).length;
  fields.push({ t: 'head', l: '◆ কিফ্রেম অ্যানিমেশন (নড়াচড়া)' });
  if (!n) fields.push({ t: 'hint', l: 'প্লেহেড এক জায়গায় রেখে "এখানে কিফ্রেম দিন" চাপুন। তারপর প্লেহেড সরিয়ে জায়গা, আকার বা স্বচ্ছতা বদলান। মাঝের সময়ে ক্লিপ নিজে থেকে ধীরে ধীরে বদলাবে। অথবা নিচের তৈরি নড়াচড়া থেকে একটা বেছে নিন।' });
  else fields.push({ t: 'hint', l: `${bnum(n)}টি কিফ্রেম আছে। প্লেহেড যেখানে থাকে, সেখানে কিছু বদলালে নিজে থেকে কিফ্রেম বসে বা বদলায়।` });
  fields.push({ t: 'btns', b: [
    [here ? '◆ এই কিফ্রেম মুছুন' : '◆ এখানে কিফ্রেম দিন', () => { if (!inside) return toast('প্লেহেড এই ক্লিপের ভেতরে আনুন।'); if (here) { c.kf.splice(c.kf.indexOf(here), 1); Object.assign(c, kfValues(c, rel)); } else kfSet(c, rel); if (c.kf && !c.kf.length) delete c.kf; commit('clips'); renderInspector(true); pv.draw(); renderTL(); }],
    ...(n ? [['সব কিফ্রেম মুছুন', () => { const v = kfValues(c, st.t - c.start); delete c.kf; Object.assign(c, v); commit('clips'); renderInspector(true); pv.draw(); renderTL(); }]] : [])] });
  if (n) {
    fields.push({ t: 'btns', b: c.kf.map((k, i) => [`${here === k ? '◆' : '◇'} ${kfLabel(k.t)}`, () => { pv.seek(c.start + k.t); }]) },
      { t: 'sel', l: 'বদলানোর ধরন', o: [['', 'নরম (ধীরে শুরু, ধীরে থামা)'], ['lin', 'সমান গতিতে']], get: () => c.kfEase || '', set: v => { if (v) c.kfEase = v; else delete c.kfEase; } });
  }
  fields.push({ t: 'sel', l: 'তৈরি নড়াচড়া', o: [['', 'বেছে নিন…'], ...Object.entries(KF_PRESETS).map(([k, p]) => [k, p.l])], get: () => '', set: v => { if (v) { kfApplyPreset(c, v); Object.assign(c, kfValues(c, Math.max(0, Math.min(c.dur, st.t - c.start)))); queueMicrotask(() => { renderInspector(true); renderTL(); pv.draw(); }); toast(`"${KF_PRESETS[v].l}" দেওয়া হয়েছে। চালিয়ে দেখুন।`); } }, structural: true });
}
// editing a keyframed clip writes the change into the keyframe at the playhead (or makes one)
let kfQuiet = false;
beforeCommit.push(() => {
  if (kfQuiet) return; const f = st.sel && findClip(st.sel); if (!f || !f.clip.kf || !f.clip.kf.length) return;
  const c = f.clip, rel = st.t - c.start; if (rel < -1e-3 || rel > c.dur + 1e-3) return;
  const props = KF_PROPS[kfKind(c)] || [], v = kfValues(c, rel);
  if (props.some(p => typeof c[p] === 'number' && Math.abs((c[p]) - (v[p] ?? c[p])) > 1e-6)) kfSet(c, rel);
});
// when the playhead moves, show the selected clip's values at that moment
function kfFollow() {
  if (pv.isPlaying()) return; const f = st.sel && findClip(st.sel); if (!f || !f.clip.kf || !f.clip.kf.length) return;
  const c = f.clip, rel = Math.max(0, Math.min(c.dur, st.t - c.start)), v = kfValues(c, rel);
  let ch = false; for (const [k, x] of Object.entries(v)) if (Math.abs((c[k] ?? 0) - x) > 1e-6) { c[k] = x; ch = true; }
  const key = c.id + ':' + rel.toFixed(2);
  if (ch || kfFollow.k !== key) { kfFollow.k = key; drawOverlay(); if (!$('insp').contains(document.activeElement)) renderInspector(true); }
}
{ let lt = -1; setInterval(() => { if (st.t !== lt) { lt = st.t; kfFollow(); } }, 120); }
Object.assign(window.__app, { kfApplyPreset, kfSet });

// ===================== project templates =====================
import { TEMPLATES, tplSVG } from './templates.js';
const myTpls = () => { try { return JSON.parse(localStorage.getItem('ts.tpls') || '[]'); } catch (e) { return []; } };
function soundClips() { return st.p.tracks.filter(t => t.kind === 'audio' || t.kind === 'video').flatMap(t => t.clips.map(c => ({ t, c }))).filter(x => st.media[x.c.media]?.buffer || st.p.media[x.c.media]?.kind !== 'image'); }
function applyTemplate(t) {
  const p = st.p, old = p.style || {};
  p.w = t.w; p.h = t.h; p.tpl = t.key;
  const vids = p.tracks.filter(tr => tr.kind === 'video').flatMap(tr => tr.clips);
  for (const c of vids) {
    if (t.fit) c.fit = t.fit;
    if (t.kf && !(c.kf && c.kf.length)) { kfApplyPreset(c, t.kf); Object.assign(c, kfValues(c, 0)); }
    if (!t.kf && c.kf) { const v = kfValues(c, 0); delete c.kf; Object.assign(c, v); }
  }
  if (vids.length && t.fade) { const s = [...vids].sort((a, b) => a.start - b.start); s[0].fadeIn = Math.max(s[0].fadeIn || 0, t.fade); const L = s[s.length - 1]; L.fadeOut = Math.max(L.fadeOut || 0, t.fade); }
  const sc = soundClips();
  if (t.enh) for (const { c } of sc) { const keep = c.enh && c.enh.match ? { match: c.enh.match, mamt: c.enh.mamt } : {}; c.enh = typeof t.enh === 'string' ? { preset: t.enh, ...ENH_PRESETS[t.enh].s, ...keep } : { ...JSON.parse(JSON.stringify(t.enh)), ...keep }; }
  if (t.audio && !vids.length) for (const { c } of sc) { c.fadeIn = Math.max(c.fadeIn || 0, t.fade); c.fadeOut = Math.max(c.fadeOut || 0, t.fade); }
  // ducking: every audio track except the one with the most sound gets lowered under speech
  const atr = p.tracks.filter(tr => tr.kind === 'audio' && tr.clips.length);
  if (t.duck && atr.length) {
    const vidVoice = vids.some(c => (c.vol ?? 1) > 0 && st.media[c.media]?.buffer);
    // speech has pauses, music does not: the track with the most quiet moments is the voice
    const quiet = tr => { let q = 0, n = 0; for (const c of tr.clips) { const pk = st.media[c.media]?.peaks; if (!pk) continue; const a = pk.p, i0 = Math.floor((c.in || 0) * pk.perSec), i1 = Math.min(a.length, i0 + Math.floor(c.dur * pk.perSec)); let mx = 0; for (let i = i0; i < i1; i++) if (a[i] > mx) mx = a[i]; for (let i = i0; i < i1; i++) { n++; if (a[i] < mx * .12) q++; } } return n ? q / n : 0; };
    let main = null; if (!vidVoice && atr.length > 1) { let best = -1; for (const tr of atr) { const q = quiet(tr); if (q > best + .02) { best = q; main = tr; } } }
    for (const tr of atr) if (vidVoice ? true : tr !== main) tr.duck = t.duck; else delete tr.duck;
  }
  // style for ayat: existing automatic ayat change now, later ones follow p.style
  p.style = t.style ? { ...t.style } : null;
  if (t.style) {
    const dy = (t.style.ayY ?? .42) - (old.ayY ?? .42);
    for (const tr of p.tracks) if (tr.kind === 'text') for (const c of tr.clips) {
      if (!c.auto) continue;
      const isAr = tr.auto === 'ar';
      c.color = isAr ? t.style.arColor : t.style.bnColor; c.bg = t.style.bg || ''; c.bgA = t.style.bgA ?? .5;
      if (t.style.bnY != null) c.y = isAr ? t.style.ayY : t.style.bnY; else if (old.bnY != null) c.y = (t.style.ayY ?? .42) + (isAr ? -.07 : .09); else c.y = Math.max(.05, Math.min(.95, c.y + dy));
      if (isAr) { if (t.style.hl) Object.assign(c, { hl: t.style.hl, hlColor: t.style.hlColor, hlBox: !!t.style.hlBox }); else delete c.hl; }
    }
  }
  if (t.title) tplTitle(t);
  pv.resize(); if (t.extras && contentDuration() > 0) for (const [k, key] of t.extras) {
    if (st.p.tracks.some(tr => tr.kind === 'gfx' && tr.clips.some(c => c.gfx === k))) continue;
    const clip = { id: uid(), start: 0, dur: contentDuration(), fadeIn: 0, fadeOut: 0, ...newGfx(k, key) }; addClip(gfxTrack(k, clip), clip);
  }
  commit('all'); pv.refresh(); pv.draw(); fit(); renderTplGrid();
  const tips = [];
  if (!vids.length && !t.audio && !t.extras) tips.push('এখন ভিডিও বা ছবি যোগ করুন');
  if (t.extras && contentDuration() <= 0) tips.push('আগে তেলাওয়াতের অডিও দিন, তারপর আবার এই টেমপ্লেট বাছুন, তাহলে পটভূমি ও ভিজ্যুয়ালাইজার পুরো দৈর্ঘ্যে বসবে');
  else if (t.extras) tips.push('পটভূমি, নড়া বৃত্ত আর অগ্রগতি বার বসানো হয়েছে');
  if (t.style && !p.tracks.some(tr => tr.auto)) tips.push('"লেখা" প্যানেল থেকে আয়াত বসালে এই ধরনেই বসবে');
  if (t.audio) tips.push('এক্সপোর্টে MP3 বা WAV বেছে নিন');
  toast(`"${t.l}" টেমপ্লেট বসানো হয়েছে।${tips.length ? ' ' + tips.join('। ') + '।' : ''}`, 6000);
}
function tplTitle(t) {
  const p = st.p, sa = lastSura && ayIdx && ayIdx[lastSura - 1], name = sa ? `سُورَةُ ${sa.ar}` : (p.name && p.name !== 'নতুন প্রজেক্ট' ? p.name : '');
  if (!name) return;
  const font = sa ? 'Amiri Quran' : 'Kalpurush', ex = p.tracks.flatMap(tr => tr.clips).find(c => c.tplTitle); if (ex) { ex.text = name; ex.font = font; return; }
  placeOnFreeTrack('text', { ...baseText(), start: 0, dur: Math.min(6, Math.max(2, projectDuration() || 6)), text: name, font, weight: sa ? 400 : 700, size: 64, color: t.style?.hlColor || '#f2c14e', y: .12, shadow: true, strokeW: 1.5, fadeIn: .8, fadeOut: .8, tplTitle: true });
}
function captureTemplate(name) {
  const p = st.p, v = p.tracks.filter(tr => tr.kind === 'video').flatMap(tr => tr.clips)[0], s = soundClips()[0]?.c;
  const ar = p.tracks.find(tr => tr.auto === 'ar')?.clips[0] || p.tracks.filter(tr => tr.kind === 'text').flatMap(tr => tr.clips).find(c => /[\u0600-\u06FF]/.test(c.text || ''));
  const bn = p.tracks.find(tr => tr.auto === 'bn')?.clips[0];
  const split = bn && Math.abs(bn.y - ar.y) > .35, style = ar ? { ayY: split ? ar.y : bn ? (ar.y + bn.y) / 2 : ar.y, ...(split ? { bnY: bn.y } : {}), arColor: ar.color || '#ffffff', bnColor: bn?.color || '#ffffff', hl: ar.hl || '', hlColor: ar.hlColor || '#f2c14e', hlBox: !!ar.hlBox, bg: ar.bg || '', bgA: ar.bgA ?? .5 } : (p.style || null);
  return { key: 'my' + Date.now().toString(36), mine: true, l: name, d: `${bnum(p.w)}×${bnum(p.h)} · নিজের`, w: p.w, h: p.h, fit: v?.fit, kf: v?.kf?.length ? 'zoomIn' : '', enh: s?.enh ? JSON.parse(JSON.stringify(s.enh)) : '', fade: v?.fadeIn || s?.fadeIn || 0, style, audio: !v };
}
function renderTplGrid() {
  const card = (t, i) => `<button class="tplc${st.p.tpl === t.key ? ' on' : ''}" data-k="${t.key}" title="${esc(t.d)}">${tplSVG(t)}<b>${esc(t.l)}</b><small>${esc(t.d)}</small>${t.mine ? `<span class="x" data-del="${t.key}" role="button" aria-label="মুছুন">✕</span>` : ''}</button>`;
  $('tplGrid').innerHTML = Object.entries(TEMPLATES).map(([k, t]) => card({ ...t, key: k })).join('');
  const mine = myTpls(); $('tplMine').innerHTML = mine.length ? `<b class="hint" style="display:block;margin:6px 0 0">নিজের টেমপ্লেট</b><div class="tplgrid">${mine.map(card).join('')}</div>` : '';
}
for (const el of ['tplGrid', 'tplMine']) $(el).onclick = async e => {
  const d = e.target.closest('[data-del]'); if (d) { e.stopPropagation(); const m = myTpls().filter(x => x.key !== d.dataset.del); localStorage.setItem('ts.tpls', JSON.stringify(m)); renderTplGrid(); return toast('টেমপ্লেট মুছে ফেলা হয়েছে'); }
  const b = e.target.closest('.tplc'); if (!b) return; const k = b.dataset.k;
  const t = TEMPLATES[k] ? { ...TEMPLATES[k], key: k } : myTpls().find(x => x.key === k); if (!t) return;
  if (st.p.tpl && st.p.tpl !== k && projectDuration() > 0 && !await confirmBox(`প্রজেক্টের মাপ আর সাউন্ড "${t.l}" অনুযায়ী বদলে যাবে। পছন্দ না হলে "আগের মতো" চাপলেই ফিরবে। বসাবেন?`)) return;
  applyTemplate(t);
};
$('tplSave').onclick = () => {
  const name = prompt('টেমপ্লেটের নাম দিন', `আমার স্টাইল ${bnum(myTpls().length + 1)}`); if (!name) return;
  const m = myTpls(); m.push(captureTemplate(name.slice(0, 40))); localStorage.setItem('ts.tpls', JSON.stringify(m)); renderTplGrid();
  toast(`"${name}" টেমপ্লেট রাখা হয়েছে। পরের প্রজেক্টে এক চাপে একই মাপ, সাউন্ড আর আয়াতের ধরন পাবেন।`, 5000);
};
$('emptyTpl').onclick = e => { e.stopPropagation(); openTab('project'); };
renderTplGrid();
Object.assign(window.__app, { applyTemplate: k => applyTemplate(TEMPLATES[k] ? { ...TEMPLATES[k], key: k } : myTpls().find(x => x.key === k)), captureTemplate, autoAyat, TEMPLATES });

// ===================== green screen & picture-in-picture =====================
import { guessKey } from './render.js';
const PIP_POS = { tl: 'উপরে বামে', tr: 'উপরে ডানে', bl: 'নিচে বামে', br: 'নিচে ডানে', c: 'মাঝখানে' };
function pipPlace(c, pos) {
  const W = st.p.w, H = st.p.h, r = visualRect({ ...c, x: 0, y: 0 }, W, H); if (!r) return;
  const m = Math.min(W, H) * .04, cx = pos === 'c' ? W / 2 : pos[1] === 'l' ? m + r.w / 2 : W - m - r.w / 2, cy = pos === 'c' ? H / 2 : pos[0] === 't' ? m + r.h / 2 : H - m - r.h / 2;
  c.x = (cx - W / 2) / W; c.y = (cy - H / 2) / H; c.pip = pos;
}
function makePip(f, pos) {
  const c = f.clip; let tr = f.track;
  // a PiP needs a picture under it: move the clip to its own video track on top
  const others = tr.clips.filter(x => x !== c);
  if (others.length || st.p.tracks.findIndex(t => t.kind === 'video') !== st.p.tracks.indexOf(tr)) {
    tr.clips = others; const n = mkTrack('video'); insertTrack(n); n.clips.push(c); tr = n;
  }
  if (c.fit === 'blur' || c.fit === 'cover' || c.fit === 'stretch') c.fit = 'contain';
  c.scale = .32; c.round = c.round ?? 10; c.border = c.border ?? 3; c.borderColor = c.borderColor || '#ffffff'; c.pipShadow = c.pipShadow ?? 30;
  pipPlace(c, pos); st.sel = c.id; commit('all'); pv.refresh(); pv.draw(); renderInspector(true);
  const under = st.p.tracks.filter(t => t.kind === 'video' && t !== tr).some(t => t.clips.some(x => x.start < c.start + c.dur && c.start < x.start + x.dur));
  toast(under ? 'ছবির ভেতরে ছবি বানানো হয়েছে। প্রিভিউতে টেনে জায়গা বদলান, কোণ টেনে বড়-ছোট করুন।' : 'PiP বানানো হয়েছে, তবে এর নিচে এখন কোনো ভিডিও নেই। পেছনের ভিডিও বা ছবি যোগ করুন।', 6000);
}
function pipFields(c, f, fields) {
  const P = (k, d) => ({ get: () => c[k] ?? d, set: v => c[k] = v }), on = c.pip || c.round > 0 || c.border > 0;
  fields.push({ t: 'head', l: '🖼 ছবির ভেতরে ছবি (PiP)' });
  if (!on) { fields.push({ t: 'hint', l: 'এই ক্লিপকে বড় ভিডিওর এক কোণে ছোট করে দেখান। যেমন তেলাওয়াতের সময় আপনার মুখ এক কোণে, পেছনে মসজিদের ভিডিও।' }, { t: 'btns', b: [['PiP বানান (নিচে ডানে)', () => makePip(f, 'br')]] }); return; }
  fields.push({ t: 'btns', b: Object.entries(PIP_POS).map(([k, l]) => [(c.pip === k ? '● ' : '') + l, () => { pipPlace(c, k); commit('clips'); pv.draw(); drawOverlay(); renderInspector(true); }]) },
    { t: 'range', l: 'PiP-এর আকার', min: .1, max: .9, step: .01, get: () => c.scale ?? 1, set: v => { c.scale = v; if (c.pip) pipPlace(c, c.pip); }, fmt: v => Math.round(v * 100), u: '%' },
    { t: 'pair', f: [{ t: 'range', l: 'গোল কোণ', min: 0, max: 100, step: 1, u: '%', ...P('round', 0) }, { t: 'range', l: 'ছায়া', min: 0, max: 80, step: 1, ...P('pipShadow', 0) }] },
    { t: 'pair', f: [{ t: 'range', l: 'বর্ডার', min: 0, max: 12, step: .5, ...P('border', 0) }, { t: 'color', l: 'বর্ডারের রং', ...P('borderColor', '#ffffff') }] },
    { t: 'btns', b: [['গোল (বৃত্ত)', () => { const m = st.p.media[c.media] || {}, w = m.w || 16, h = m.h || 9; c.crop = c.crop || {}; if (w > h) { const k = (1 - h / w) / 2; c.crop.l = c.crop.r = k; c.crop.t = c.crop.b = 0; } else if (h > w) { const k = (1 - w / h) / 2; c.crop.t = c.crop.b = k; c.crop.l = c.crop.r = 0; } c.round = 100; if (c.pip) pipPlace(c, c.pip); commit('clips'); pv.draw(); drawOverlay(); renderInspector(true); }], ['PiP বন্ধ (পুরো পর্দা)', () => { for (const k of ['pip', 'round', 'border', 'borderColor', 'pipShadow']) delete c[k]; c.scale = 1; c.x = 0; c.y = 0; commit('clips'); pv.draw(); renderInspector(true); }]] });
}
function toggleKey(c) {
  if (c.key) { delete c.key; commit('clips'); pv.draw(); renderInspector(true); return toast('সবুজ পর্দা সরানো বন্ধ'); }
  c.key = { color: '#00ff00', tol: 35, soft: 15, spill: 60 };
  autoKey(c, true); commit('clips'); pv.draw(); renderInspector(true);
}
function autoKey(c, quiet) {
  const src = pv.frameOf && pv.frameOf(c, Math.max(c.start, Math.min(c.start + c.dur - .05, st.t)));
  const col = src && guessKey(src);
  if (col) { c.key.color = col; if (!quiet) { commit('clips'); pv.draw(); renderInspector(true); } toast(`পর্দার রং পাওয়া গেছে (${col})। "সহনশীলতা" বাড়িয়ে-কমিয়ে কিনারা পরিষ্কার করুন।`, 5000); }
  else toast('পর্দার রং নিজে থেকে বোঝা যায়নি। নিচে রং বেছে দিন, অথবা প্রিভিউতে চেপে পর্দার রং তুলে নিন।', 6000);
}
let keyPick = null;
function keyFields(c, fields) {
  const K = (k, d) => ({ get: () => c.key[k] ?? d, set: v => c.key[k] = v });
  fields.push({ t: 'head', l: '🟩 সবুজ পর্দা (ক্রোমা কি)' });
  if (!c.key) { fields.push({ t: 'hint', l: 'সবুজ বা নীল কাপড়ের সামনে রেকর্ড করা ভিডিওর পর্দা সরিয়ে দেয়, পেছনে নিচের লেয়ারের ভিডিও বা ছবি দেখা যায়। যেমন আপনি তেলাওয়াত করছেন, পেছনে কাবা শরীফ বা মসজিদ।' }, { t: 'btns', b: [['সবুজ পর্দা সরান', () => toggleKey(c)]] }); return; }
  fields.push({ t: 'pair', f: [{ t: 'color', l: 'পর্দার রং', ...K('color', '#00ff00') }, { t: 'chk', l: 'চালু', get: () => c.key.on !== false, set: v => { if (v) delete c.key.on; else c.key.on = false; } }] },
    { t: 'btns', b: [['নিজে থেকে রং খুঁজুন', () => autoKey(c)], [keyPick === c.id ? 'প্রিভিউতে চাপুন…' : '🎯 প্রিভিউ থেকে রং তুলুন', () => { keyPick = c.id; renderInspector(true); toast('প্রিভিউতে পর্দার সবুজ জায়গায় একবার চাপুন।', 5000); }]] },
    { t: 'range', l: 'সহনশীলতা (কতটা রং সরবে)', min: 0, max: 100, step: 1, ...K('tol', 35) },
    { t: 'pair', f: [{ t: 'range', l: 'নরম কিনারা', min: 0, max: 60, step: 1, ...K('soft', 15) }, { t: 'range', l: 'সবুজ আভা কমানো', min: 0, max: 100, step: 1, u: '%', ...K('spill', 60) }] },
    { t: 'hint', l: 'মানুষের কিনারায় সবুজ থেকে গেলে "সহনশীলতা" একটু বাড়ান। শরীরের অংশ স্বচ্ছ হয়ে গেলে কমান। পর্দায় সমান আলো থাকলে সবচেয়ে ভালো হয়।' });
}
// colour picker: one click on the preview while picking takes the source pixel there
$('overlay').addEventListener('pointerdown', e => {
  if (!keyPick) return; const f = findClip(keyPick); if (!f || !f.clip.key) { keyPick = null; return; }
  e.stopImmediatePropagation(); e.preventDefault();
  const c = f.clip, ov = $('overlay').getBoundingClientRect(), W = st.p.w, H = st.p.h, px = (e.clientX - ov.left) / ov.width * W, py = (e.clientY - ov.top) / ov.height * H;
  const r = visualRect(kfAt(c, st.t), W, H), src = pv.frameOf(c, Math.max(c.start, Math.min(c.start + c.dur - .05, st.t)));
  keyPick = null;
  if (!src || !r || px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) { renderInspector(true); return toast('ক্লিপের ভেতরে পর্দার রঙের জায়গায় চাপুন।'); }
  const iw = src.videoWidth || src.displayWidth || src.naturalWidth || src.width, ih = src.videoHeight || src.displayHeight || src.naturalHeight || src.height, k = c.crop || {};
  const sx = iw * ((k.l || 0) + (px - r.x) / r.w * (1 - (k.l || 0) - (k.r || 0))), sy = ih * ((k.t || 0) + (py - r.y) / r.h * (1 - (k.t || 0) - (k.b || 0)));
  const cv = document.createElement('canvas'); cv.width = cv.height = 5; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(src, sx - 2, sy - 2, 5, 5, 0, 0, 5, 5);
  const d = g.getImageData(0, 0, 5, 5).data; let R = 0, G = 0, B = 0; for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
  c.key.color = '#' + [R, G, B].map(v => Math.round(v / 25).toString(16).padStart(2, '0')).join('');
  commit('clips'); pv.draw(); renderInspector(true); toast(`পর্দার রং তোলা হয়েছে (${c.key.color})`);
}, true);
Object.assign(window.__app, { makePip, toggleKey, autoKey, tapStart, tapMark, tapEnd });

// ---------- version & credit ----------
$('verBadge').textContent = VERSION_BN;
$('aboutVer').textContent = `সংস্করণ ${VERSION_BN} · ${APP_DATE}`; $('aboutCredit').textContent = APP_CREDIT; $('aboutCopy').textContent = APP_COPY + '। সর্বস্বত্ব সংরক্ষিত।';
$('verBadge').onclick = e => { e.stopPropagation(); $('about').showModal(); };
$('aboutClose').onclick = () => $('about').close();
for (const id of ['tab-project', 'tab-media']) { const el = $(id); if (el) el.insertAdjacentHTML('beforeend', `<p class="credit">তেলাওয়াত স্টুডিও ${VERSION_BN} · পরিকল্পনা ও স্বত্ব: ${APP_CREDIT}<br>${APP_COPY}। সর্বস্বত্ব সংরক্ষিত।</p>`); }
document.title = `তেলাওয়াত স্টুডিও ${VERSION_BN}`;
window.__app && (window.__app.version = APP_VERSION);
