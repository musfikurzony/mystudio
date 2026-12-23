import { TRANS, TRANS_ICON, prevTouching } from './trans.js';
// Multi-track timeline: tracks, clips, drag to move / trim, snapping, ruler and playhead.
import { gfxLabel } from './gfx.js';
import { st, commit, findClip, accepts, mediaMaxDur, projectDuration, emit } from './state.js';
import { FX_NAMES } from './render.js';

const ROW = 56, HEAD = 132;
let root, scroller, inner, ruler, rowsEl, playhead, cb = {};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bd = v => String(v).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
const fmt = s => { s = Math.max(0, s); const m = Math.floor(s / 60), x = s - m * 60; return bd(m + ':' + x.toFixed(1).padStart(4, '0')); };

export function initTimeline(el, callbacks) {
  root = el; cb = callbacks;
  root.innerHTML = `<div class="tl-scroll" id="tlScroll"><div class="tl-inner" id="tlInner">
    <div class="tl-ruler" id="tlRuler"><div class="tl-corner">ট্র্যাক</div><canvas id="tlRulerCv"></canvas></div>
    <div id="tlRows"></div><div class="tl-playhead" id="tlPh"><i></i></div></div></div>`;
  scroller = root.querySelector('#tlScroll'); inner = root.querySelector('#tlInner'); ruler = root.querySelector('#tlRulerCv'); rowsEl = root.querySelector('#tlRows'); playhead = root.querySelector('#tlPh');
  // seek by clicking / dragging the ruler
  ruler.addEventListener('pointerdown', e => { ruler.setPointerCapture(e.pointerId); const mv = ev => cb.seek(xToT(ev.clientX)); mv(e); ruler.onpointermove = mv; ruler.onpointerup = () => { ruler.onpointermove = null; }; });
  rowsEl.addEventListener('pointerdown', onDown);
  inner.addEventListener('click', e => { const mk = e.target.closest('.tl-mk'); if (mk) cb.seek(st.p.markers[+mk.dataset.i].t); });
  rowsEl.addEventListener('click', onHeadClick);
  scroller.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX); } }, { passive: false });
  scroller.addEventListener('scroll', drawRuler);
  new ResizeObserver(() => { drawRuler(); }).observe(scroller);
}

export function zoom(f, clientX) {
  const r = scroller.getBoundingClientRect(), x = (clientX ?? r.left + r.width / 2) - r.left - HEAD, t = (scroller.scrollLeft + x) / st.pps;
  st.pps = Math.max(4, Math.min(600, st.pps * f)); render(); scroller.scrollLeft = t * st.pps - x;
}
export function fit() { const w = scroller.clientWidth - HEAD - 40; st.pps = Math.max(4, Math.min(600, w / Math.max(5, projectDuration()))); render(); scroller.scrollLeft = 0; }

function xToT(clientX) { const r = scroller.getBoundingClientRect(); return Math.max(0, (clientX - r.left - HEAD + scroller.scrollLeft) / st.pps); }

const ICON = {
  eye: '<svg viewBox="0 0 24 24"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c7 0 11 7 11 7a18 18 0 0 1-3.2 4M6.6 6.6A18 18 0 0 0 1 12s4 7 11 7a10 10 0 0 0 5.4-1.6"/></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>',
};

export function render() {
  if (!root) return;
  const dur = Math.max(projectDuration() + 20, (scroller.clientWidth - HEAD) / st.pps + 5);
  const width = HEAD + dur * st.pps;
  inner.style.width = width + 'px';
  rowsEl.innerHTML = st.p.tracks.map(tr => {
    const vis = tr.kind !== 'audio', aud = tr.kind === 'audio' || tr.kind === 'video';
    return `<div class="tl-row k-${tr.kind}${tr.locked ? ' locked' : ''}${st.selTrack === tr.id ? ' tsel' : ''}" data-track="${tr.id}">
      <div class="tl-head${st.selTrack === tr.id ? ' sel' : ''}" data-track="${tr.id}">
        <button class="tl-name" data-act="track" title="ট্র্যাক সেটিং">${esc(tr.name)}</button>
        <div class="tl-btns">
          ${vis ? `<button data-act="hide" aria-pressed="${tr.hidden}" title="${tr.hidden ? 'দেখান' : 'লুকান'}">${tr.hidden ? ICON.eyeOff : ICON.eye}</button>` : ''}
          ${aud ? `<button data-act="mute" aria-pressed="${tr.muted}" title="${tr.muted ? 'শব্দ চালু' : 'শব্দ বন্ধ'}">${tr.muted ? ICON.mute : ICON.vol}</button>` : ''}
          <button data-act="lock" aria-pressed="${tr.locked}" title="${tr.locked ? 'আনলক' : 'লক'}">${tr.locked ? ICON.lock : ICON.unlock}</button>
        </div>
      </div>
      <div class="tl-lane" data-track="${tr.id}">${tr.clips.map(c => clipHTML(tr, c)).join('')}</div>
    </div>`;
  }).join('');
  for (const cv of rowsEl.querySelectorAll('canvas.wf')) drawWave(cv);
  drawRuler(); setPlayhead(st.t);
  for (const el of inner.querySelectorAll('.tl-mk,.tl-mkline')) el.remove();
  (st.p.markers || []).forEach((m, i) => {
    const x = HEAD + m.t * st.pps, d = document.createElement('div'), l = document.createElement('div');
    d.className = 'tl-mk'; d.dataset.i = i; d.style.left = x + 'px'; d.style.top = '7px'; d.title = m.label;
    l.className = 'tl-mkline'; l.style.left = x + 'px'; l.style.top = '26px'; inner.append(l, d);
  });
  if (st.range) setRange(st.range.a, st.range.b);
}

function clipHTML(tr, c) {
  const left = HEAD + c.start * st.pps, w = Math.max(6, c.dur * st.pps), sel = st.sel === c.id ? ' sel' : '';
  let label = '', body = '', style = '';
  if (tr.kind === 'text') label = esc((c.text || '').split('\n')[0] || 'টেক্সট');
  else if (tr.kind === 'fx') label = FX_NAMES[c.fx] || c.fx;
  else if (tr.kind === 'gfx') { label = esc(gfxLabel(c)); style = `background:${c.gfx === 'shape' ? '#20786f' : c.gfx === 'viz' ? '#7a3f8f' : c.gfx === 'bg' ? '#2c3f7a' : c.gfx === 'prog' ? '#6f6a20' : '#8a6a1f'}`; }
  else {
    const m = st.p.media[c.media], rt = st.media[c.media]; label = esc(m ? m.name : 'মিডিয়া নেই');
    if (tr.kind === 'video' && rt && rt.thumb) style = `background-image:url('${rt.thumb}')`;
    if (rt && rt.peaks && (tr.kind === 'audio' || (c.vol ?? 1) > 0)) body = `<canvas class="wf" data-clip="${c.id}" width="${Math.min(4000, Math.ceil(w))}" height="${tr.kind === 'audio' ? 34 : 16}"></canvas>`;
  }
  const fades = (c.fadeIn ? `<i class="fi" style="width:${Math.min(w, c.fadeIn * st.pps)}px"></i>` : '') + (c.fadeOut ? `<i class="fo" style="width:${Math.min(w, c.fadeOut * st.pps)}px"></i>` : '');
  const xfb = tr.kind === 'audio' && c.xf > 0 && prevTouching(tr, c) ? `<i class="xfb" title="ক্রসফেড">⤫</i>` : '';
  const trb = tr.kind === 'video' && c.tr && TRANS[c.tr.type] && prevTouching(tr, c) ? `<i class="trb" title="${TRANS[c.tr.type]}">${TRANS_ICON[c.tr.type]}</i>` : '';
  return `<div class="clip k-${tr.kind}${sel}" data-clip="${c.id}" style="left:${left}px;width:${w}px;${style}" title="${label}">
    ${trb}${xfb}${body}${fades}${(c.kf || []).map(k => `<i class="kfd" style="left:${k.t * st.pps}px"></i>`).join('')}<span class="lbl">${label}</span><b class="h l" data-h="l"></b><b class="h r" data-h="r"></b></div>`;
}

function drawWave(cv) {
  const f = findClip(cv.dataset.clip); if (!f) return; const c = f.clip, rt = st.media[c.media]; if (!rt || !rt.peaks) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, { perSec, p } = rt.peaks;
  g.clearRect(0, 0, W, H); g.fillStyle = f.track.kind === 'audio' ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.4)';
  for (let x = 0; x < W; x++) {
    const sp = c.speed || 1, t0 = (c.in || 0) + x / W * c.dur * sp, t1 = (c.in || 0) + (x + 1) / W * c.dur * sp;
    let m = 0; for (let i = Math.floor(t0 * perSec); i <= Math.ceil(t1 * perSec) && i < p.length; i++) m = Math.max(m, p[i] || 0);
    const h = Math.max(1, Math.min(1, m * 1.6) * H * (c.vol ?? 1)); g.fillRect(x, (H - h) / 2, 1, h);
  }
}

function drawRuler() {
  if (!ruler) return;
  const W = scroller.clientWidth - HEAD, dpr = devicePixelRatio || 1;
  ruler.style.width = W + 'px'; ruler.style.left = (HEAD + scroller.scrollLeft) + 'px';
  ruler.width = Math.max(1, W * dpr); ruler.height = 26 * dpr;
  const g = ruler.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, W, 26);
  const t0 = scroller.scrollLeft / st.pps, steps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60, 120, 300], step = steps.find(s => s * st.pps >= 70) || 600;
  g.fillStyle = getComputedStyle(root).getPropertyValue('--mute') || '#aaa'; g.strokeStyle = g.fillStyle; g.font = '12px Kalpurush, "Hind Siliguri", sans-serif';
  for (let t = Math.floor(t0 / step) * step; t < t0 + W / st.pps + step; t += step) {
    const x = (t - t0) * st.pps; if (x < -40) continue;
    g.beginPath(); g.moveTo(x + .5, 14); g.lineTo(x + .5, 26); g.stroke();
    const m = Math.floor(t / 60), s = t - m * 60; g.fillText(bd(`${m}:${(step < 1 ? s.toFixed(1) : String(Math.round(s))).padStart(step < 1 ? 4 : 2, '0')}`), x + 3, 11);
    for (let k = 1; k < 5; k++) { const xx = x + k * step * st.pps / 5; g.beginPath(); g.moveTo(xx + .5, 21); g.lineTo(xx + .5, 26); g.stroke(); }
  }
}

// time selection band
export function setRange(a, b) {
  if (a == null || b - a < .02) st.range = null; else st.range = { a: Math.max(0, a), b };
  let el = inner && inner.querySelector('.tl-range');
  if (!st.range) { if (el) el.remove(); cb.range && cb.range(null); return; }
  if (!el) { el = document.createElement('div'); el.className = 'tl-range'; inner.appendChild(el); }
  el.style.left = (HEAD + st.range.a * st.pps) + 'px'; el.style.width = Math.max(2, (st.range.b - st.range.a) * st.pps) + 'px';
  cb.range && cb.range(st.range);
}
export function setPlayhead(t) {
  if (!playhead) return;
  playhead.style.transform = `translateX(${HEAD + t * st.pps}px)`;
}
export function follow(t) { // keep playhead visible while playing
  const x = t * st.pps, W = scroller.clientWidth - HEAD;
  if (x < scroller.scrollLeft || x > scroller.scrollLeft + W - 30) scroller.scrollLeft = Math.max(0, x - W * .2);
}

function onHeadClick(e) {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const tr = st.p.tracks.find(t => t.id === b.closest('[data-track]').dataset.track); if (!tr) return;
  const a = b.dataset.act;
  if (a === 'hide') tr.hidden = !tr.hidden;
  else if (a === 'mute') tr.muted = !tr.muted;
  else if (a === 'lock') tr.locked = !tr.locked;
  else if (a === 'track') { st.selTrack = tr.id; st.sel = null; emit('select'); render(); return; }
  commit('tracks'); cb.trackChanged && cb.trackChanged(tr);
}

// ---------- drag ----------
let drag = null;
function snapPoints(exceptId) {
  const pts = [0, st.t, ...(st.p.markers || []).map(m => m.t)];
  for (const tr of st.p.tracks) for (const c of tr.clips) if (c.id !== exceptId) pts.push(c.start, c.start + c.dur);
  return pts;
}
function snap(v, pts) { if (st.snap === false) return v; const tol = 8 / st.pps; let best = v, d = tol; for (const p of pts) { const k = Math.abs(p - v); if (k < d) { d = k; best = p; } } return best; }

function onDown(e) {
  const clipEl = e.target.closest('.clip');
  if (!clipEl) {
    if (e.target.closest('.tl-lane')) {
      // click: move the playhead; drag: select a stretch of time (Audacity-style)
      st.sel = null; st.selTrack = null; rowsEl.querySelectorAll('.clip.sel').forEach(x => x.classList.remove('sel'));
      const t0 = xToT(e.clientX), x0 = e.clientX; let moved = false;
      if (e.shiftKey && st.range) { const r = st.range; setRange(Math.min(r.a, t0), Math.max(r.b, t0)); emit('select'); return; }
      rowsEl.setPointerCapture(e.pointerId);
      rowsEl.onpointermove = ev => { if (!moved && Math.abs(ev.clientX - x0) < 4) return; moved = true; const t1 = xToT(ev.clientX); setRange(Math.min(t0, t1), Math.max(t0, t1)); };
      rowsEl.onpointerup = rowsEl.onpointercancel = () => {
        rowsEl.onpointermove = rowsEl.onpointerup = rowsEl.onpointercancel = null;
        if (!moved) { setRange(null); cb.seek(t0); } else cb.seek(st.range.a);
        emit('select');
      };
    }
    return;
  }
  const f = findClip(clipEl.dataset.clip); if (!f) return;
  if (st.sel !== f.clip.id) { st.sel = f.clip.id; st.selTrack = null; rowsEl.querySelectorAll('.clip.sel').forEach(x => x.classList.remove('sel')); clipEl.classList.add('sel'); emit('select'); }
  if (f.track.locked) return;
  e.preventDefault();
  const h = e.target.dataset.h || null, c = f.clip;
  drag = { id: c.id, el: clipEl, mode: h ? 'trim-' + h : 'move', x0: e.clientX, y0: e.clientY, s0: c.start, d0: c.dur, i0: c.in || 0, track: f.track, pts: snapPoints(c.id), moved: false };
  rowsEl.setPointerCapture(e.pointerId);
  rowsEl.onpointermove = onMove; rowsEl.onpointerup = rowsEl.onpointercancel = onUp;
}
function onMove(e) {
  if (!drag) return;
  const dx = (e.clientX - drag.x0) / st.pps; if (!drag.moved && Math.abs(e.clientX - drag.x0) < 3 && Math.abs(e.clientY - drag.y0) < 3) return;
  drag.moved = true;
  const f = findClip(drag.id); if (!f) return; const c = f.clip, max = mediaMaxDur(c), hasIn = c.in !== undefined;
  if (drag.mode === 'move') {
    let s = Math.max(0, drag.s0 + dx); const s1 = snap(s, drag.pts), s2 = snap(s + c.dur, drag.pts) - c.dur;
    s = Math.abs(s1 - s) <= Math.abs(s2 - s) ? s1 : s2; c.start = Math.max(0, s);
    // change track if hovering a compatible one
    const lane = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.tl-lane');
    if (lane && lane.dataset.track !== f.track.id) {
      const tr = st.p.tracks.find(t => t.id === lane.dataset.track);
      if (tr && !tr.locked && accepts(tr, c)) { f.track.clips.splice(f.track.clips.indexOf(c), 1); tr.clips.push(c); lane.appendChild(drag.el); }
    }
  } else if (drag.mode === 'trim-l') {
    let s = snap(drag.s0 + dx, drag.pts);
    const sp = c.speed || 1, minS = hasIn ? drag.s0 - drag.i0 / sp : -Infinity;
    s = Math.max(0, minS, Math.min(s, drag.s0 + drag.d0 - .1));
    c.start = s; c.dur = drag.d0 - (s - drag.s0); if (hasIn) c.in = drag.i0 + (s - drag.s0) * sp;
  } else {
    let end = snap(drag.s0 + drag.d0 + dx, drag.pts);
    const maxEnd = hasIn ? drag.s0 + (max - drag.i0) / (c.speed || 1) : Infinity;
    end = Math.max(drag.s0 + .1, Math.min(end, maxEnd)); c.dur = end - drag.s0;
  }
  drag.el.style.left = (HEAD + c.start * st.pps) + 'px'; drag.el.style.width = Math.max(6, c.dur * st.pps) + 'px';
  cb.live && cb.live();
}
// automatic ayah subtitles: Arabic and Bengali move together, and the neighbouring ayah follows the edge
function linkAuto(c, mode) {
  const all = st.p.tracks.flatMap(t => t.clips).filter(x => x.auto && x.ak !== undefined), S = c.start, E = c.start + c.dur;
  for (const x of all) {
    if (x === c) continue;
    if (x.ak === c.ak) { x.start = S; x.dur = c.dur; }
    else if (x.ak === c.ak - 1 && mode !== 'trim-r') x.dur = Math.max(.3, S - x.start);
    else if (x.ak === c.ak + 1 && mode !== 'trim-l') { const e = x.start + x.dur; x.start = E; x.dur = Math.max(.3, e - E); }
  }
}
function onUp() {
  rowsEl.onpointermove = rowsEl.onpointerup = rowsEl.onpointercancel = null;
  if (drag && drag.moved) {
    const f = findClip(drag.id); if (f && f.clip.auto && f.clip.ak !== undefined) linkAuto(f.clip, drag.mode);
    for (const tr of st.p.tracks) tr.clips.sort((a, b) => a.start - b.start); commit('clips');
  }
  drag = null;
}
export { fmt as fmtTime, HEAD };
