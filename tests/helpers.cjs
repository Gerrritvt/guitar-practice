// Testserver, nagebootste YouTube-speler en opname van het echte app-geluid.
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

exports.serve = () => new Promise((resolve) => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0, () => resolve({ url: `http://localhost:${server.address().port}/`, close: () => server.close() }));
});

/** Wav: elke halve seconde een korte pieptoon van 500 Hz; piep nr. n begint op n*0,5 s. */
exports.testSong = (seconds = 20, sr = 44100) => {
  const n = seconds * sr;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const p = t % 0.5;
    const env = p < 0.25 ? Math.min(1, p / 0.004) * Math.min(1, (0.25 - p) / 0.02) : 0;
    const v = Math.round(Math.sin(2 * Math.PI * 500 * t) * env * 16000);
    buf.writeInt16LE(v, 44 + i * 4); buf.writeInt16LE(v, 46 + i * 4);
  }
  return buf;
};

/** In de pagina: tap tikken en muziek apart af, met exacte audiotijd. */
exports.recorder = () => {
  window.__rec = { music: [], click: [] };
  const code = `registerProcessor('rec', class extends AudioWorkletProcessor {
    constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
    process([input]) {
      if (!this.n) this.t = currentTime;
      if (input[0]) this.buf.set(input[0], this.n); else this.buf.fill(0, this.n, this.n + 128);
      this.n += 128;
      if (this.n === 1024) { this.port.postMessage([this.t, this.buf.slice()]); this.n = 0; }
      return true;
    }
  });`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const ready = new WeakMap();
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (this instanceof AudioWorkletNode && dest instanceof GainNode) dest.__music = true;
    if (dest instanceof AudioDestinationNode && !this.__tap) {
      this.__tap = true;
      const kind = this.__music ? 'music' : 'click';
      const ctx = this.context;
      window.__rate = ctx.sampleRate;
      if (!ready.has(ctx)) ready.set(ctx, ctx.audioWorklet.addModule(url));
      // Losse snaartonen niet: alleen de tikbus en de muziek.
      if (kind === 'music' || !window.__bus) {
        if (kind === 'click') window.__bus = this;
        ready.get(ctx).then(() => {
          const node = new AudioWorkletNode(ctx, 'rec');
          node.port.onmessage = (e) => window.__rec[kind].push(e.data);
          connect.call(this, node);
          connect.call(node, ctx.destination);
        });
      }
    }
    return connect.call(this, dest, ...rest);
  };
};

/** In de pagina: begintijden (audiotijd) van elk geluid op een spoor, met frequentie. */
exports.onsets = (kind) => {
  const out = [];
  const chunks = window.__rec[kind];
  if (!chunks.length) return out;
  const rate = window.__rate;
  let quiet = 1;
  let cur = null;
  let prev = 0;
  for (const [t0, data] of chunks) {
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      const t = t0 + i / rate;
      if (Math.abs(v) > 0.05) {
        if (quiet > 0.04) { cur = { t, crossings: 0 }; out.push(cur); }
        quiet = 0;
        cur.last = t;
      } else quiet += 1 / rate;
      if (cur && prev <= 0 && v > 0 && quiet < 0.002) { cur.crossings++; cur.firstX ??= t; cur.lastX = t; }
      prev = v;
    }
  }
  return out.map((o) => ({ t: o.t, len: o.last - o.t, hz: (o.crossings - 1) / (o.lastX - o.firstX) }));
};

/** Nagebootste IFrame API. coarse: weigert tussenstappen; lag: starttijd in ms. */
exports.fakeYouTube = ({ coarse = false, lag = 220, adMs = 0, error = 0, duration = 482 } = {}) => `
(() => {
  const log = window.__yt = [];
  class Player {
    constructor(el, opts) {
      this.o = opts.events; this.pos = 0; this.rate = 1; this.state = 5; this.ad = ${adMs};
      const f = document.createElement('div'); f.style.cssText = 'height:100%;background:#333;color:#fff;display:grid;place-items:center'; f.textContent = 'YouTube ' + opts.videoId;
      el.replaceWith(f); this.el = f; window.__player = this;
      setTimeout(() => ${error} ? this.o.onError({ data: ${error} }) : this.o.onReady(), 80);
    }
    #set(s) { if (s !== this.state) { this.state = s; this.o.onStateChange({ data: s }); } }
    #now() { return this.state === 1 ? Math.min(${duration}, this.pos + (performance.now() - this.at) / 1000 * this.rate) : this.pos; }
    getCurrentTime() { return Math.floor(this.#now() * 4 * 1) / 4 > this.pos ? this.#tickPos() : this.pos; }
    // Meldt de tijd in sprongen van 250 ms echte tijd, zoals de echte speler.
    #tickPos() { const e = Math.floor((performance.now() - this.at) / 250) * 0.25; return Math.min(${duration}, this.pos + e * this.rate); }
    getDuration() { return ${duration}; }
    getVideoData() { return { title: 'Test' }; }
    getPlaybackRate() { return this.rate; }
    getAvailablePlaybackRates() { return [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]; }
    setPlaybackRate(r) {
      ${coarse ? 'r = [0.25,0.5,0.75,1].find((x) => x >= r - 0.001);' : ''}
      if (r === this.rate) return;
      this.pos = this.#now(); this.at = performance.now(); this.rate = r;
      setTimeout(() => this.o.onPlaybackRateChange({ data: r }), 30);
    }
    playVideo() {
      log.push({ ev: 'play', t: performance.now() }); clearTimeout(this.tm);
      this.#set(3);
      this.tm = setTimeout(() => { this.at = performance.now(); log.push({ ev: 'audible', t: this.at, pos: this.pos, rate: this.rate, muted: !!this.muted }); this.#set(1); }, ${lag} + this.ad);
      this.ad = 0;
    }
    pauseVideo() { clearTimeout(this.tm); if (this.state !== 5) { this.pos = this.#now(); log.push({ ev: 'pause', t: performance.now(), pos: this.pos }); this.#set(2); } }
    seekTo(t) { this.pos = t; this.at = performance.now(); log.push({ ev: 'seek', pos: t }); }
    mute() { this.muted = true; } unMute() { this.muted = false; }
    destroy() { clearTimeout(this.tm); this.el.remove(); }
  }
  window.YT = { Player };
  window.onYouTubeIframeAPIReady();
})();`;
