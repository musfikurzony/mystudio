// Frame sources for export. MP4/MOV use WebCodecs (fast, frame-exact);
// anything else falls back to seeking a <video> element.

export function demux(ab) {
  return new Promise((res, rej) => {
    const MB = window.MP4Box; if (!MB) return rej(new Error('lib'));
    const f = MB.createFile(); let vt = null, desc = null; const samples = [];
    f.onError = e => rej(new Error(String(e)));
    f.onReady = info => {
      vt = info.videoTracks && info.videoTracks[0]; if (!vt) return;
      const tr = f.getTrackById(vt.id), en = tr.mdia.minf.stbl.stsd.entries[0], box = en.avcC || en.hvcC || en.vpcC || en.av1C;
      if (box) { const ds = new DataStream(undefined, 0, DataStream.BIG_ENDIAN); box.write(ds); desc = new Uint8Array(ds.buffer, 8); }
      f.setExtractionOptions(vt.id, null, { nbSamples: 1e9 }); f.start();
    };
    f.onSamples = (id, u, ss) => { for (const x of ss) samples.push(x); };
    ab.fileStart = 0; f.appendBuffer(ab); f.flush();
    setTimeout(() => vt ? res({ vt, desc, samples }) : rej(new Error('novideo')), 0);
  });
}

export class CodecSource {
  static async create(file) {
    const s = new CodecSource(); await s.init(await file.arrayBuffer()); return s;
  }
  async init(ab) {
    const { vt, desc, samples } = await demux(ab);
    this.ts = vt.timescale;
    this.samples = samples.sort((a, b) => a.dts - b.dts);
    this.cfg = { codec: vt.codec, codedWidth: vt.video?.width || vt.track_width, codedHeight: vt.video?.height || vt.track_height };
    if (desc) this.cfg.description = desc;
    const sup = await VideoDecoder.isConfigSupported(this.cfg); if (!sup.supported) throw new Error('vdec');
    this.queue = []; this.cur = null; this.waiters = [];
    this.dec = new VideoDecoder({ output: f => { this.queue.push(f); this.wake(); }, error: e => { this.err = e; this.wake(); } });
    this.reset(0);
  }
  wake() { const w = this.waiters; this.waiters = []; w.forEach(r => r()); }
  reset(tu) {
    // restart decoding from the last keyframe at or before tu (presentation time, µs)
    if (this.dec.state === 'configured') this.dec.reset();
    this.dec.configure(this.cfg);
    for (const f of this.queue) f.close(); this.queue = []; if (this.cur) { this.cur.close(); this.cur = null; }
    let k = 0;
    for (let i = 0; i < this.samples.length; i++) { const s = this.samples[i]; if (s.is_sync && s.cts / this.ts * 1e6 <= tu + 1) k = i; }
    this.feed = k; this.flushed = false; this.last = tu;
  }
  chunk(s) { return new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: s.cts / this.ts * 1e6, duration: s.duration / this.ts * 1e6, data: s.data }); }
  async frameAt(t) {
    const tu = t * 1e6;
    if (this.err) throw this.err;
    if (!this.used) { this.used = true; if (tu > 1e6) this.reset(tu); } // start at the nearest keyframe, not the file's start
    else if (tu < this.last - 1000 || (this.cur && tu - this.cur.timestamp > 3e6 && this.queue.length === 0 && !this.hasAhead(tu))) this.reset(tu);
    this.last = tu;
    for (let guard = 0; guard < 100000; guard++) {
      // take every decoded frame at or before tu; keep the newest as current
      this.queue.sort((a, b) => a.timestamp - b.timestamp);
      while (this.queue.length && this.queue[0].timestamp <= tu + 500) { if (this.cur) this.cur.close(); this.cur = this.queue.shift(); }
      if (this.queue.length || (this.flushed && this.dec.decodeQueueSize === 0)) return this.cur || this.queue[0] || null;
      if (this.err) throw this.err;
      if (this.feed < this.samples.length) {
        for (let k = 0; k < 6 && this.feed < this.samples.length; k++) this.dec.decode(this.chunk(this.samples[this.feed++]));
        if (this.dec.decodeQueueSize > 12) await this.waitOut();
        else await new Promise(r => setTimeout(r, 0));
      } else if (!this.flushed) { await this.dec.flush(); this.flushed = true; }
      else await this.waitOut();
    }
    return this.cur;
  }
  hasAhead(tu) { // is a keyframe between current and tu? then a reset is faster
    return this.samples.some(s => s.is_sync && s.cts / this.ts * 1e6 > (this.cur ? this.cur.timestamp : 0) && s.cts / this.ts * 1e6 <= tu);
  }
  waitOut() { return new Promise(r => { this.waiters.push(r); setTimeout(r, 30); }); }
  close() { try { this.dec.close(); } catch (e) { } for (const f of this.queue) f.close(); if (this.cur) this.cur.close(); this.queue = []; this.cur = null; }
}

export class SeekSource {
  static async create(url) {
    const s = new SeekSource(); const v = s.v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video')); });
    return s;
  }
  async frameAt(t) {
    const v = this.v; t = Math.min(Math.max(0, t), Math.max(0, v.duration - .001));
    if (Math.abs(v.currentTime - t) > .0005) { v.currentTime = t; await new Promise(r => { const d = () => { v.removeEventListener('seeked', d); r(); }; v.addEventListener('seeked', d); setTimeout(d, 3000); }); }
    return v;
  }
  close() { this.v.removeAttribute('src'); this.v.load(); }
}
