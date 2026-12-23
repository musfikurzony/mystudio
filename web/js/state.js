// Project model, undo/redo and autosave.
import * as idb from './idb.js';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const KIND_NAMES = { video: 'ভিডিও', audio: 'অডিও', text: 'টেক্সট', fx: 'ইফেক্ট', gfx: 'স্টিকার' };

export function mkTrack(kind, name) {
  return { id: uid(), kind, name: name || KIND_NAMES[kind], muted: false, hidden: false, locked: false, vol: 1, clips: [] };
}

export function newProject() {
  return {
    v: 1, name: 'নতুন প্রজেক্ট', w: 1280, h: 720, fps: 30, bg: '#000000',
    tracks: [mkTrack('fx', 'ইফেক্ট ১'), mkTrack('text', 'টেক্সট ১'), mkTrack('video', 'ভিডিও ১'), mkTrack('audio', 'অডিও ১')],
    media: {}
  };
}

// The live project and runtime media (blobs, decoded audio, element cache)
export const st = {
  p: newProject(),
  media: {},          // id -> {id, file, url, kind, name, duration, w, h, buffer, peaks, thumb}
  sel: null,          // selected clip id
  t: 0,               // playhead seconds
  pps: 60,            // timeline zoom: pixels per second
  clipboard: null,
};

const listeners = new Set();
export const onChange = fn => listeners.add(fn);
export function emit(what = 'all') { for (const fn of listeners) fn(what); }

// ---------- undo / redo ----------
const undoStack = [], redoStack = [];
let lastSnap = JSON.stringify(st.p);
export const beforeCommit = [];
export function commit(what = 'all') {
  for (const f of beforeCommit) try { f(what); } catch (e) { console.warn(e); }
  const now = JSON.stringify(st.p);
  if (now !== lastSnap) {
    undoStack.push(lastSnap); if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0; lastSnap = now; scheduleSave();
  }
  emit(what);
}
export function undo() { if (!undoStack.length) return; redoStack.push(lastSnap); lastSnap = undoStack.pop(); st.p = JSON.parse(lastSnap); fixSel(); scheduleSave(); emit('all'); }
export function redo() { if (!redoStack.length) return; undoStack.push(lastSnap); lastSnap = redoStack.pop(); st.p = JSON.parse(lastSnap); fixSel(); scheduleSave(); emit('all'); }
export const canUndo = () => undoStack.length > 0, canRedo = () => redoStack.length > 0;
export function resetHistory() { undoStack.length = 0; redoStack.length = 0; lastSnap = JSON.stringify(st.p); }
function fixSel() { if (st.sel && !findClip(st.sel)) st.sel = null; }

// ---------- queries ----------
export function findClip(id) {
  for (const tr of st.p.tracks) { const c = tr.clips.find(c => c.id === id); if (c) return { clip: c, track: tr }; }
  return null;
}
export function projectDuration() {
  let d = 0; for (const tr of st.p.tracks) for (const c of tr.clips) d = Math.max(d, c.start + c.dur); return d;
}
export function contentDuration() {
  let d = 0; for (const tr of st.p.tracks) if (tr.kind === 'video' || tr.kind === 'audio') for (const c of tr.clips) d = Math.max(d, c.start + c.dur);
  return d || projectDuration();
}
export function accepts(track, clip) {
  const k = clipKind(clip); return track.kind === k;
}
export function clipKind(c) {
  if (c.text !== undefined) return 'text';
  if (c.fx) return 'fx';
  if (c.gfx) return 'gfx';
  const m = st.p.media[c.media]; if (!m) return 'video';
  return m.kind === 'audio' ? 'audio' : 'video';
}
export function mediaMaxDur(c) {
  const m = st.p.media[c.media];
  if (!m || m.kind === 'image') return Infinity;
  return m.duration;
}

// ---------- editing helpers ----------
export function addClip(track, clip) { track.clips.push(clip); track.clips.sort((a, b) => a.start - b.start); }
export function removeClip(id) {
  for (const tr of st.p.tracks) { const i = tr.clips.findIndex(c => c.id === id); if (i >= 0) { tr.clips.splice(i, 1); return true; } }
  return false;
}
export function splitClip(id, t) {
  const f = findClip(id); if (!f) return null; const { clip: c, track } = f;
  if (t <= c.start + 0.03 || t >= c.start + c.dur - 0.03) return null;
  const left = t - c.start;
  const b = JSON.parse(JSON.stringify(c)); b.id = uid();
  b.start = t; b.dur = c.dur - left; if (b.in !== undefined) b.in = c.in + left * (c.speed || 1);
  c.dur = left; c.fadeOut = 0; b.fadeIn = 0;
  addClip(track, b); return b;
}
export function firstTrack(kind) {
  let tr = st.p.tracks.find(t => t.kind === kind);
  if (!tr) { tr = mkTrack(kind); insertTrack(tr); }
  return tr;
}
export function insertTrack(tr) {
  // keep visual layers above video, audio at bottom
  const order = { fx: 0, text: 1, gfx: 2, video: 3, audio: 4 };
  const tracks = st.p.tracks;
  let i = tracks.length;
  if (tr.kind !== 'audio') { i = tracks.findIndex(t => order[t.kind] >= order[tr.kind]); if (i < 0) i = tracks.length; }
  tracks.splice(i, 0, tr);
  const same = tracks.filter(t => t.kind === tr.kind).length;
  tr.name = `${KIND_NAMES[tr.kind]} ${String(same).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d])}`;
}
// free slot on a track starting near t
export function freeStart(track, t, dur) {
  const cs = track.clips.slice().sort((a, b) => a.start - b.start);
  let s = Math.max(0, t);
  for (const c of cs) { if (s + dur <= c.start + 1e-6) break; if (s < c.start + c.dur) s = c.start + c.dur; }
  return s;
}

// ---------- autosave ----------
let saveT = 0;
export function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(saveNow, 800); }
export async function saveNow() {
  try { await idb.put('kv', 'project', JSON.stringify(st.p)); } catch (e) { /* storage unavailable */ }
}
export async function saveMediaBlob(id, file) { try { await idb.put('media', id, file); } catch (e) { } }
export async function loadSaved() {
  try { const s = await idb.get('kv', 'project'); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export async function loadMediaBlob(id) { try { return await idb.get('media', id); } catch (e) { return null; } }
export async function clearSaved() { try { await idb.clear('kv'); await idb.clear('media'); } catch (e) { } }
