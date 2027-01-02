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

/** Een korte houten tik; accent klinkt hoger. Geeft een functie om hem te annuleren. */
export function click(when, accent = false, level = 1) {
  const c = audio();
  const osc = c.createOscillator();
  const env = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 2100 : 1400, when);
  osc.frequency.exponentialRampToValueAtTime(accent ? 1500 : 950, when + 0.03);
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(0.9 * level, when + 0.001);
  env.gain.exponentialRampToValueAtTime(0.0008, when + 0.07);
  osc.connect(env).connect(clickBus);
  osc.start(when);
  osc.stop(when + 0.08);
  return () => { env.disconnect(); };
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
