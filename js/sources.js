// De twee muziekbronnen. Beide bieden dezelfde methodes aan de Looper:
//   duration, prepare(), startAt(when, {start,end,rate}), setRate(), setEnd(),
//   stop(), position(), endTime (audiotijd, of null als alleen pollen kan), destroy()

import SignalsmithStretch from '../vendor/signalsmith-stretch.mjs';
import { audio, now, toPerf } from './audio.js';
import { state, save } from './store.js';

// --- Eigen audiobestand --------------------------------------------------

const PEAKS_PER_SECOND = 50;

function computePeaks(buffer) {
  const size = Math.floor(buffer.sampleRate / PEAKS_PER_SECOND);
  const peaks = new Float32Array(Math.ceil(buffer.length / size));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < peaks.length; i++) {
      let max = peaks[i];
      const end = Math.min(data.length, (i + 1) * size);
      for (let j = i * size; j < end; j += 3) {
        const v = Math.abs(data[j]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
  }
  let top = 0.01;
  for (const p of peaks) if (p > top) top = p;
  for (let i = 0; i < peaks.length; i++) peaks[i] /= top;
  return peaks;
}

const FADE = 0.012;
const segEnd = (s) => s.t + (s.end - s.input) / s.rate;

export class FileSource {
  kind = 'file';
  exact = true;
  peaksPerSecond = PEAKS_PER_SECOND;
  segs = [];

  static async open(blob) {
    const self = new FileSource();
    const ctx = audio();
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    self.duration = decoded.duration;
    self.peaks = computePeaks(decoded);
    // De bibliotheek verwacht altijd één ingang, ook als er niets op is aangesloten.
    self.node = await SignalsmithStretch(ctx, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    });
    self.node.onprocessorerror = () => console.error('Geluidsverwerking is gestopt');
    await self.node.configure({ blockMs: 120, intervalMs: 30, splitComputation: true });
    const channels = [];
    for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) channels.push(decoded.getChannelData(c));
    // Verplaats in plaats van kopieer: een nummer van 8 minuten is zo'n 180 MB.
    await self.node.addBuffers(channels, channels.map((d) => d.buffer));
    self.gate = ctx.createGain();
    self.gate.gain.value = 0;
    self.node.connect(self.gate);
    self.gate.connect(ctx.destination);
    return self;
  }

  async prepare() {}

  startAt(when, { start, end, rate }) {
    const t = Math.max(when, now() + 0.02);
    // Wat nu klinkt mag tot zijn einde door; alles wat daarna gepland stond vervalt.
    const cur = this.#seg();
    const curEnd = cur ? segEnd(cur) : 0;
    if (curEnd < t) this.node.schedule({ output: Math.max(curEnd, now()), active: false });
    this.node.schedule({ output: t, active: true, input: start, rate });
    const seg = { t, input: start, end, rate };
    this.segs = cur ? [cur, seg] : [seg];
    this.endTime = segEnd(seg);
    this.node.schedule({ output: this.endTime, active: false });
    this.#planGate(curEnd < t ? Math.max(curEnd, now()) : t, t, curEnd < t);
  }

  /**
   * Het vertragen smeert elke noot een fractie uit in de tijd. Zonder poortje hoor
   * je aan het einde nog een flard van de volgende noot.
   */
  #planGate(from, t, closed) {
    const g = this.gate.gain;
    g.cancelScheduledValues(from);
    if (closed) {
      g.setValueAtTime(0, from);
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(1, t + 0.003);
    } else g.setValueAtTime(1, t);
    g.setValueAtTime(1, Math.max(t + 0.003, this.endTime - FADE));
    g.linearRampToValueAtTime(0, this.endTime);
  }

  /** Het segment dat nu klinkt (bij een vooruit geplande herhaling is dat het vorige). */
  #seg(t = now()) {
    return this.segs.findLast((s) => s.t <= t) ?? null;
  }

  /** Speel naadloos door vanaf de huidige plek, met een ander tempo of einde. */
  #retime({ rate, end }) {
    const cur = this.#seg();
    if (!cur) return;
    const t = now() + 0.05;
    const input = cur.input + (t - cur.t) * cur.rate;
    this.startAt(t, { start: input, end: Math.max(end ?? cur.end, input + 0.05), rate: rate ?? cur.rate });
  }
  setRate(rate) { this.#retime({ rate }); }
  setEnd(end) { this.#retime({ end }); }

  position() {
    const s = this.#seg();
    if (!s) return null;
    return Math.min(s.end, s.input + (now() - s.t) * s.rate);
  }

  stop() {
    const t = now();
    this.gate.gain.cancelScheduledValues(t);
    this.gate.gain.setTargetAtTime(0, t, 0.008);
    this.node.schedule({ output: t + 0.04, active: false });
    this.segs = [];
    this.endTime = null;
  }

  destroy() {
    this.stop();
    this.node.dropBuffers();
    this.node.disconnect();
    this.gate.disconnect();
  }
}

// --- YouTube -------------------------------------------------------------

let apiReady;
function loadApi() {
  return (apiReady ??= new Promise((resolve, reject) => {
    const fail = () => { apiReady = null; reject(new Error('YouTube is niet bereikbaar. Controleer je internetverbinding.')); };
    const t = setTimeout(fail, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(t); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(t); s.remove(); fail(); };
    document.head.append(s);
  }));
}

export function parseYouTube(text) {
  const m = String(text).trim().match(
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(text.trim()) ? text.trim() : null;
}

const YT_ERRORS = {
  2: 'Deze link klopt niet.',
  5: 'Deze video kan niet in de app worden afgespeeld.',
  100: 'Deze video bestaat niet meer of is privé.',
  101: 'De maker staat niet toe dat deze video buiten YouTube speelt. Probeer een andere upload van het nummer.',
  150: 'De maker staat niet toe dat deze video buiten YouTube speelt. Probeer een andere upload van het nummer.',
  153: 'YouTube weigert de video omdat het webadres van de app ontbreekt.',
};

export class YouTubeSource extends EventTarget {
  kind = 'yt';
  exact = false;
  endTime = null;
  coarse = false; // true zodra blijkt dat YouTube tussenstappen als 0,65x weigert
  primed = false;
  wantPlaying = false;
  stoppedAt = -Infinity;
  anchor = { raw: 0, at: 0 };

  static async open(videoId, mount) {
    const YT = await loadApi();
    const self = new YouTubeSource();
    const holder = document.createElement('div');
    mount.replaceChildren(holder);
    await new Promise((resolve, reject) => {
      self.player = new YT.Player(holder, {
        videoId, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: resolve,
          onError: (e) => {
            const err = new Error(YT_ERRORS[e.data] ?? 'YouTube kan deze video niet afspelen.');
            reject(err);
            self.dispatchEvent(new CustomEvent('error', { detail: err.message }));
          },
          onStateChange: (e) => self.#onState(e.data),
          onPlaybackRateChange: (e) => self.#onRate(e.data),
        },
      });
    });
    self.duration = self.player.getDuration() || 0;
    self.title = self.player.getVideoData?.().title ?? '';
    return self;
  }

  #onState(s) {
    this.state = s;
    if (s === 1) {
      this.anchor = { raw: this.player.getCurrentTime(), at: performance.now() };
      const d = this.player.getDuration();
      if (d) this.duration = d;
      this.onPlaying?.();
      if (!this.wantPlaying && !this.priming) {
        // Verspringen of een late melding kan de video vanzelf starten: dan weer stilzetten.
        if (this.settling || performance.now() - this.stoppedAt < 600) this.player.pauseVideo();
        else {
          this.wantPlaying = true;
          this.playedAt = performance.now();
          this.dispatchEvent(new Event('userplay'));
        }
      }
    }
    if (s === 2 && this.wantPlaying && performance.now() - this.playedAt > 700) {
      this.wantPlaying = false;
      this.dispatchEvent(new Event('userpause'));
    }
    if (s === 0) this.dispatchEvent(new Event('ended'));
  }

  #onRate(actual) {
    if (this.rate && Math.abs(actual - this.rate) > 0.005) this.coarse = true;
    this.rate = actual;
    this.dispatchEvent(new CustomEvent('rate', { detail: actual }));
  }

  /** Snelheden die deze video aankan, t/m normaal tempo. */
  rates() {
    if (!this.coarse) return null;
    const list = this.player.getAvailablePlaybackRates?.() ?? [0.25, 0.5, 0.75, 1];
    return list.filter((r) => r <= 1);
  }

  #applyRate(rate) {
    this.rate = rate;
    this.player.setPlaybackRate(rate);
    // Weigert YouTube de snelheid stilletjes, dan komt er geen event. Zelf nakijken.
    clearTimeout(this.rateCheck);
    this.rateCheck = setTimeout(() => {
      const actual = this.player.getPlaybackRate();
      if (this.state === 1 && Math.abs(actual - this.rate) > 0.005) this.#onRate(actual);
    }, 900);
  }

  /**
   * Laat de video één keer gedempt starten en zet hem klaar op het beginpunt.
   * Zo valt een eventuele reclame of laadtijd vóór het aftellen en niet erin.
   */
  async prepare({ start, rate }) {
    this.#applyRate(rate);
    if (this.primed) return;
    this.priming = true;
    this.player.mute();
    this.player.seekTo(start, true);
    this.player.playVideo();
    const slow = setTimeout(() => this.dispatchEvent(new Event('slow')), 4000);
    await new Promise((resolve) => {
      this.cancelPrime = resolve;
      const check = () => {
        // Tijdens reclame loopt de tijd van de video zelf niet.
        if (this.state === 1 && this.player.getCurrentTime() > start + 0.02) { this.primed = true; resolve(); }
        else if (this.priming) setTimeout(check, 50);
      };
      check();
    });
    clearTimeout(slow);
    this.priming = false;
    this.player.pauseVideo();
    this.player.seekTo(start, true);
    this.player.unMute();
  }

  startAt(when, { start, rate }) {
    const at = toPerf(when);
    this.start = start;
    if (Math.abs((this.rate ?? 1) - rate) > 0.005) this.#applyRate(rate);
    clearTimeout(this.startTimer);
    const go = () => {
      this.wantPlaying = true;
      this.playedAt = performance.now();
      this.settling = true;
      this.measure = true;
      this.player.playVideo();
    };
    const lead = state.settings.ytLatency + state.settings.ytOffset;
    if (at - performance.now() < 80) {
      this.player.seekTo(start, true);
      go();
    } else {
      this.wantPlaying = false;
      this.player.pauseVideo();
      this.player.seekTo(start, true);
      this.settling = true;
      this.startTimer = setTimeout(go, Math.max(0, at - performance.now() - lead));
    }
  }

  setRate(rate) { this.#applyRate(rate); }
  setEnd() {}

  position() {
    const t = performance.now();
    const raw = this.player.getCurrentTime();
    if (this.settling) {
      if (!this.wantPlaying) return this.start;
      const elapsed = (t - this.playedAt) / 1000;
      // Vlak na het verspringen meldt YouTube soms nog de oude plek.
      const plausible = raw > this.start + 0.02 && raw < this.start + elapsed * (this.rate ?? 1) + 0.8;
      if (!(this.state === 1 && (plausible || elapsed > 5))) return this.start;
      this.settling = false;
      this.anchor = { raw, at: t };
      if (this.measure && plausible) this.#learnLatency(raw, t);
      return raw;
    }
    if (this.state !== 1) return raw;
    if (raw !== this.anchor.raw) this.anchor = { raw, at: t };
    // Tussen twee meldingen (zo'n 4 per seconde) zelf doorrekenen.
    return this.anchor.raw + Math.min(0.6, (t - this.anchor.at) / 1000) * (this.rate ?? 1);
  }

  /** Onthoud hoelang YouTube nodig heeft om te starten, zodat de volgende inzet strakker valt. */
  #learnLatency(raw, t) {
    this.measure = false;
    const startedAt = t - ((raw - this.start) / (this.rate ?? 1)) * 1000;
    const latency = startedAt - this.playedAt;
    if (latency < 0 || latency > 900) return;
    const s = state.settings;
    s.ytLatency = Math.round(s.ytLatency * 0.6 + latency * 0.4);
    save();
  }

  stop() {
    clearTimeout(this.startTimer);
    this.wantPlaying = false;
    if (this.priming) {
      this.priming = false;
      this.cancelPrime?.();
      this.player.unMute();
    }
    this.settling = false;
    this.stoppedAt = performance.now();
    this.player.pauseVideo();
  }

  destroy() {
    clearTimeout(this.startTimer);
    clearTimeout(this.rateCheck);
    this.priming = false;
    this.player.destroy();
  }
}
