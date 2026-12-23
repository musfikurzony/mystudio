// Live preview: keeps video elements in sync with the playhead and plays the mixed audio.
import { st, projectDuration } from './state.js';
import { drawFrame, activeAt } from './render.js';
import { clipWindow, srcTime } from './trans.js';
import { audioCtx } from './media.js';
import { scheduleClips, prepareCtx, enhTail, limiter } from './audio.js';

const els = new Map(); // clip id -> video element
let canvas, ctx, playing = false, t0 = 0, a0 = 0, sched = null, master = null, raf = 0, onTime = () => { }, analyser = null;

export function initPreview(cv, timeCb) {
  canvas = cv; ctx = cv.getContext('2d'); onTime = timeCb;
  resize();
}
export function resize() { if (!canvas) return; if (canvas.width !== st.p.w || canvas.height !== st.p.h) { canvas.width = st.p.w; canvas.height = st.p.h; } draw(); }

function elFor(c) {
  let v = els.get(c.id); const m = st.media[c.media];
  if (!m) return null;
  if (v && v.dataset.media !== c.media) { v.pause(); v.removeAttribute('src'); els.delete(c.id); v = null; }
  if (!v) {
    v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.dataset.media = c.media; v.src = m.url;
    v.addEventListener('seeked', () => { if (!playing) draw(); });
    v.addEventListener('loadeddata', () => { if (!playing) draw(); });
    els.set(c.id, v);
  }
  return v;
}
function visual(c, srcT) {
  const m = st.media[c.media]; if (!m) return null;
  if (m.kind === 'image') return m.img;
  const v = elFor(c); if (!v || v.readyState < 2) return null; return v;
}

// Bring each element to the right moment
function syncVideos(t, go) {
  const live = new Set();
  for (const tr of st.p.tracks) {
    if (tr.kind !== 'video') continue;
    for (const c of tr.clips) {
      const m = st.media[c.media]; if (!m || m.kind !== 'video') continue;
      const [ws, we] = clipWindow(tr, c), on = t >= ws && t < we;
      const near = on || (go && t < ws && ws - t < 1.5);
      if (!near) continue;
      const v = elFor(c); live.add(c.id);
      const want = srcTime(c, t);
      if (!on) { if (!v.paused) v.pause(); const w0 = srcTime(c, ws); if (Math.abs(v.currentTime - w0) > .05) v.currentTime = w0; continue; }
      const sp = c.speed || 1; if (v.playbackRate !== sp) v.playbackRate = sp;
      const held = Math.abs(want - ((c.in || 0) + (t - c.start) * sp)) > 1e-6; // before the source starts / after it ends: hold the frame
      if (go && !held) {
        if (v.paused) { v.currentTime = want; v.play().catch(() => { }); }
        else if (Math.abs(v.currentTime - want) > .25) v.currentTime = want;
      } else {
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - want) > .02) v.currentTime = want;
      }
    }
  }
  for (const [id, v] of els) if (!live.has(id) && !v.paused) v.pause();
}

export function draw() { if (ctx) drawFrame(ctx, st.t, visual); }
export function frameOf(c, t) { return visual(c, srcTime(c, t)); }

export const now = () => playing ? t0 + (audioCtx().currentTime - a0) : st.t;

// state: 'stopped' | 'starting' | 'playing'. A generation number cancels a start that is
// still waiting when pause/seek/edit happens, so two audio schedules can never run at once.
let state = 'stopped', gen = 0;
const live = new Set();
function stopAllAudio() { for (const s of live) s.stop(); live.clear(); sched = null; }
export const isPlaying = () => state !== 'stopped';

export async function play() {
  if (state !== 'stopped') return;
  const end = projectDuration(); if (end <= 0) return;
  if (st.t >= end - .02) st.t = 0;
  state = 'starting'; const my = ++gen;
  const c = audioCtx(); await c.resume(); const ok = await prepareCtx(c);
  if (my !== gen || state !== 'starting') return;          // cancelled while starting
  if (!master) { master = c.createGain(); const lim = limiter(c); analyser = c.createAnalyser(); analyser.fftSize = 1024; master.connect(lim); lim.connect(analyser); analyser.connect(c.destination); }
  stopAllAudio();
  t0 = st.t; a0 = c.currentTime + .05;
  sched = scheduleClips(c, master, t0, end + 30, a0, ok, { live: true }); live.add(sched);
  state = 'playing'; playing = true; syncVideos(st.t, true); loop();
}
export function pause() {
  if (state === 'stopped') return;
  gen++;
  if (playing) st.t = Math.min(now(), projectDuration());
  state = 'stopped'; playing = false;
  stopAllAudio();
  syncVideos(st.t, false); cancelAnimationFrame(raf); draw(); onTime(st.t);
}
export function toggle() { state === 'stopped' ? play() : pause(); }
export function seek(t) {
  const was = state !== 'stopped'; if (was) pause();
  st.t = Math.max(0, t); syncVideos(st.t, false); draw(); onTime(st.t);
  if (was) play();
}
// Called after edits: reschedule the audio from the current moment so it follows the new cut
export function refresh() { if (state !== 'stopped') { pause(); play(); } else { syncVideos(st.t, false); draw(); } }
export function trackVolume(tr) { if (sched && sched.trackGains[tr.id]) sched.trackGains[tr.id].gain.setTargetAtTime(tr.muted ? 0 : tr.vol, audioCtx().currentTime, .02); }

const lvl = new Float32Array(1024);
export function level() { if (!analyser || !playing) return 0; analyser.getFloatTimeDomainData(lvl); let m = 0; for (const v of lvl) m = Math.max(m, Math.abs(v)); return m; }

function loop() {
  raf = requestAnimationFrame(() => {
    if (!playing) return;
    const t = now(), end = projectDuration();
    if (t >= end) { st.t = end; pause(); return; }
    st.t = Math.max(0, t); syncVideos(st.t, true); draw(); onTime(st.t); loop();
  });
}
export function dropElements() { for (const v of els.values()) { v.pause(); v.removeAttribute('src'); v.load(); } els.clear(); }
export { enhTail };
