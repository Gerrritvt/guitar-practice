// Gedeelde geluidslaag: één AudioContext, tikken, getokkelde snaren en een
// metronoom die op de audioklok plant (en dus niet hapert als het scherm druk is).

let ctx;
let clickBus;

export function audio() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    clickBus = ctx.createGain();
    clickBus.connect(ctx.destination);
  }
  return ctx;
}

/** Moet vanuit een tik van de gebruiker worden aangeroepen. */
export async function unlock() {
  const c = audio();
  if (c.state !== 'running') await c.resume();
  return c;
}

export const now = () => audio().currentTime;

export function setClickVolume(v) {
  audio();
  clickBus.gain.value = v;
}

/** Wanneer (performance.now) is het geluid van audiotijd t te horen? */
export function toPerf(t) {
  const c = audio();
  const s = c.getOutputTimestamp?.();
  if (s?.performanceTime > 0 && s.contextTime > 0) {
    return s.performanceTime + (t - s.contextTime) * 1000;
  }
  return performance.now() + (t - c.currentTime + (c.outputLatency || c.baseLatency || 0)) * 1000;
}

// --- Tikgeluiden ---------------------------------------------------------
// Elk geluid is een stukje "aangeslagen materiaal": een paar uitstervende
// boventonen [verhouding, sterkte, uitsterftijd in s], een beetje aanslagruis
// en een kleine kamer eromheen. Vooraf berekend, dus altijd exact op tijd.

export const CLICK_SOUNDS = {
  hout: {
    name: 'Houtblok', tone: 660, accent: 880, attack: 0.0012,
    modes: [[1, 1, 0.038], [2.03, 0.32, 0.018], [2.94, 0.16, 0.011], [4.7, 0.06, 0.006]],
    noise: [0.16, 0.004, 0.25], room: 0.16,
  },
  stokken: {
    name: 'Drumstokjes', tone: 1750, accent: 2150, attack: 0.0006,
    modes: [[1, 1, 0.013], [1.52, 0.5, 0.01], [2.31, 0.28, 0.006]],
    noise: [0.3, 0.003, 0.6], room: 0.22,
  },
  marimba: {
    name: 'Marimba', tone: 440, accent: 659.26, attack: 0.002,
    modes: [[1, 1, 0.13], [3.93, 0.22, 0.03], [9.2, 0.05, 0.008]],
    noise: [0.05, 0.004, 0.2], room: 0.12,
  },
  shaker: {
    name: 'Shaker', tone: 1, accent: 1.0001, attack: 0.007,
    modes: [], noise: [1, 0.022, 0], band: 6200, room: 0.1,
  },
};

function bandpass(freq, sr, q = 1.4) {
  const w = (2 * Math.PI * freq) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  return (x) => {
    const y = (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

const clickBuffers = new Map();
let clickSound = 'hout';
export function setClickSound(id) {
  clickSound = CLICK_SOUNDS[id] ? id : 'hout';
  // Meteen berekenen: tijdens het spelen zou dat de eerste tik vertragen.
  for (const accent of [true, false]) clickBuffer(clickSound, accent);
}

function clickBuffer(id, accent) {
  const key = `${id}${accent}`;
  if (clickBuffers.has(key)) return clickBuffers.get(key);
  const c = audio();
  const sr = c.sampleRate;
  const { tone, accent: high, attack, modes, noise, room, band } = CLICK_SOUNDS[id];
  const f0 = accent ? high : tone;
  const [noiseLevel, noiseDecay, bright] = noise;
  const longest = Math.max(noiseDecay, ...modes.map((m) => m[2]));
  const buf = c.createBuffer(1, Math.ceil(sr * (longest * 7 + 0.05)), sr);
  const out = buf.getChannelData(0);
  let low = 0;
  // Resonantie voor geruis met een eigen kleur (de korrels in een shaker).
  const passes = band ? [bandpass(band, sr), bandpass(band, sr)] : null;
  for (let n = 0; n < out.length; n++) {
    const t = n / sr;
    let v = 0;
    for (const [ratio, level, decay] of modes) v += level * Math.exp(-t / decay) * Math.sin(2 * Math.PI * f0 * ratio * t);
    const white = Math.random() * 2 - 1;
    low += 0.3 * (white - low);
    let hiss = low * (1 - bright) * 3 + white * bright * 0.6;
    if (passes) hiss = passes[1](passes[0](white));
    v += noiseLevel * Math.exp(-t / noiseDecay) * hiss;
    out[n] = v * (t < attack ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack) : 1);
  }
  // Drie vroege weerkaatsingen: haalt het 'computerpiepje' eraf.
  for (const [delay, share] of [[0.0113, 1], [0.0177, 0.7], [0.0269, 0.45]]) {
    const d = Math.round(delay * sr);
    for (let n = out.length - 1; n >= d; n--) out[n] += room * share * out[n - d] * 0.8;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const fade = sr * 0.01;
  for (let n = 0; n < out.length; n++) out[n] *= ((accent ? 0.9 : 0.68) / peak) * Math.min(1, (out.length - n) / fade);
  clickBuffers.set(key, buf);
  return buf;
}

/** Een tik; accent (tel 1) klinkt hoger en iets luider. Geeft een functie om hem te annuleren. */
export function click(when, accent = false, level = 1) {
  const c = audio();
  const src = c.createBufferSource();
  const g = c.createGain();
  src.buffer = clickBuffer(clickSound, accent);
  g.gain.value = level;
  src.connect(g).connect(clickBus);
  src.start(when);
  return () => { g.disconnect(); };
}

const MAX_TICK = 0.6;

/**
 * Aftellen dat nooit lang duurt. Is een tel langer dan 0,6 s (traag nummer of
 * vertraagd), dan vallen de tikken op de halve of kwart tel: nog steeds in de maat,
 * maar je wacht niet. parts: in hoeveel stukjes een tel natuurlijk uiteenvalt.
 * accent(i, n): valt tik i van n op een hele tel?
 */
export function countIn(beat, parts = 2) {
  let div = beat > MAX_TICK ? parts : 1;
  while (beat / div > MAX_TICK) div *= 2;
  return { tick: beat / div, accent: (i, n) => (div > 1 ? (n - i) % div === 0 : i === 0) };
}

// --- Snaarklank (Karplus-Strong) -----------------------------------------

export const TUNING = [40, 45, 50, 55, 59, 64]; // MIDI: E A D G B e
export const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
const plucks = new Map();

function pluckBuffer(midi) {
  if (plucks.has(midi)) return plucks.get(midi);
  const c = audio();
  const sr = c.sampleRate;
  const f = midiHz(midi);
  const buf = c.createBuffer(1, Math.floor(sr * 1.8), sr);
  const out = buf.getChannelData(0);
  const period = sr / f - 0.5; // het middelingsfilter vertraagt een halve sample
  const n = Math.floor(period);
  const frac = period - n;
  const line = new Float32Array(n + 1);
  let lp = 0;
  for (let i = 0; i <= n; i++) {
    lp += 0.45 * ((Math.random() * 2 - 1) - lp); // zachte aanslag, als een vingertop
    line[i] = lp;
  }
  const decay = 0.9965 ** Math.max(0.35, 110 / f);
  let idx = 0;
  let prev = 0;
  for (let i = 0; i < out.length; i++) {
    const a = line[idx];
    const b = line[(idx + 1) % (n + 1)];
    const delayed = b + (a - b) * frac;
    out[i] = delayed;
    line[idx] = decay * 0.5 * (delayed + prev);
    prev = delayed;
    idx = (idx + 1) % (n + 1);
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const fade = sr * 0.2;
  for (let i = 0; i < out.length; i++) out[i] *= (0.8 / peak) * Math.min(1, (out.length - i) / fade);
  plucks.set(midi, buf);
  return buf;
}

export function pluck(midi, when = now(), level = 0.5) {
  const c = audio();
  const src = c.createBufferSource();
  const g = c.createGain();
  src.buffer = pluckBuffer(midi);
  g.gain.value = level;
  src.connect(g).connect(c.destination);
  src.start(when);
  return () => g.disconnect();
}

// --- Metronoom -----------------------------------------------------------

/**
 * Plant stappen vooruit op de audioklok.
 * onStep(step, when) speelt geluid; onVisual(step) komt op het moment dat je het hoort.
 * stepLength(step) geeft de duur van één stap, elke keer opnieuw zodat het tempo live kan wijzigen.
 * start(lead) begint bij stap -lead: de negatieve stappen zijn het aftellen.
 */
export class Sequencer {
  constructor({ onStep, onVisual, stepLength }) {
    Object.assign(this, { onStep, onVisual, stepLength });
    this.running = false;
  }

  async start(lead = 0) {
    await unlock();
    this.stop();
    this.running = true;
    this.step = -lead;
    this.next = now() + 0.15;
    this.queue = [];
    this.cancels = [];
    this.timer = setInterval(() => this.#plan(), 25);
    this.#plan();
    const draw = () => {
      if (!this.running) return;
      const t = performance.now();
      while (this.queue.length && this.queue[0].at <= t) this.onVisual?.(this.queue.shift().step);
      this.raf = requestAnimationFrame(draw);
    };
    draw();
  }

  #plan() {
    const horizon = now() + 0.2;
    // Na een lange onderbreking niet alle gemiste tikken inhalen.
    if (this.next < now() - 0.1) this.next = now() + 0.05;
    while (this.running && this.next < horizon) {
      const cancel = this.onStep(this.step, this.next);
      if (cancel) this.cancels.push(...[].concat(cancel).map((fn) => ({ at: this.next, fn })));
      this.queue.push({ step: this.step, at: toPerf(this.next) });
      this.next += this.stepLength(this.step);
      this.step += 1;
    }
    this.cancels = this.cancels.filter((c) => c.at > now() - 0.05);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    for (const c of this.cancels) if (c.at > now()) c.fn();
    this.cancels = [];
  }
}

/** Tik het tempo mee: geeft bpm terug vanaf de derde tik. */
export function tapTempo() {
  let taps = [];
  return () => {
    const t = performance.now();
    if (taps.length && t - taps.at(-1) > 2500) taps = [];
    taps.push(t);
    taps = taps.slice(-8);
    if (taps.length < 3) return null;
    return 60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1));
  };
}

// --- Scherm aanhouden ----------------------------------------------------

let lock = null;
let wantLock = false;
async function requestLock() {
  try {
    lock = await navigator.wakeLock?.request('screen');
    if (!wantLock) { lock?.release(); lock = null; }
  } catch { /* niet ondersteund of batterijbesparing */ }
}
export function keepAwake(on) {
  if (on === wantLock) return;
  wantLock = on;
  if (on) requestLock();
  else { lock?.release().catch(() => {}); lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && wantLock) requestLock();
});
