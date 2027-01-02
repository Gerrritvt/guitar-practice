// Het hart van de app: aftellen -> stuk spelen -> opnieuw, met de tempotrainer erbij.
//
// phase: idle | loading | countin | playing | listening
// Events: 'phase', 'rate', 'rep', 'slow'

import { now, unlock, click, countIn, keepAwake } from './audio.js';

export const MIN_LOOP = 0.5;

export class Looper extends EventTarget {
  phase = 'idle';
  reps = 0;        // herhalingen sinds de laatste druk op play
  stepReps = 0;    // herhalingen op het huidige tempo (voor de trainer)
  plan = null;
  run = 0;

  /** cfg() levert steeds de actuele instellingen: loop, rate, bpm, countBeats, countEvery, trainer */
  constructor(cfg) {
    super();
    this.cfg = cfg;
  }

  #emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  #setPhase(p) {
    if (p === this.phase) return;
    this.phase = p;
    keepAwake(p !== 'idle');
    this.#emit('phase', p);
  }

  setSource(source) {
    this.stop();
    this.source?.destroy();
    this.source = source;
    if (!source) return;
    source.addEventListener?.('userplay', () => {
      if (this.phase === 'idle') { this.#setPhase('listening'); this.#loopTimer(); }
    });
    source.addEventListener?.('userpause', () => this.stop());
    source.addEventListener?.('ended', () => { this.videoEnded = true; });
    source.addEventListener?.('rate', (e) => this.#emit('rate', e.detail));
    source.addEventListener?.('slow', () => this.#emit('slow'));
  }

  get active() { return this.phase !== 'idle'; }

  // --- Bediening -----------------------------------------------------------

  /** Oefenen: aftellen en het gekozen stuk blijven herhalen. */
  async play() {
    if (!this.source) return;
    this.#halt();
    const run = ++this.run;
    this.reps = 0;
    this.stepReps = 0;
    this.#setPhase('loading');
    await unlock();
    const { loop, rate } = this.cfg();
    await this.source.prepare({ start: loop.start, rate });
    if (run !== this.run) return;
    this.#begin(now() + (this.source.exact ? 0.12 : 0.35), true);
    this.#loopTimer();
  }

  /** Vrij luisteren vanaf een punt, zonder aftellen of herhalen. */
  async listen(from) {
    if (!this.source) return;
    this.#halt();
    const run = ++this.run;
    this.#setPhase('loading');
    await unlock();
    const { rate } = this.cfg();
    await this.source.prepare({ start: from, rate });
    if (run !== this.run) return;
    this.source.startAt(now() + 0.05, { start: from, end: this.source.duration, rate });
    this.#setPhase('listening');
    this.#loopTimer();
  }

  stop() {
    this.run++;
    const pos = this.source ? this.position() : null;
    this.#halt();
    this.#setPhase('idle');
    return pos;
  }

  #halt() {
    clearInterval(this.timer);
    this.#cancelClicks();
    this.plan = null;
    if (this.source && this.phase !== 'idle') this.source.stop();
  }

  #cancelClicks() {
    for (const c of this.clicks ?? []) if (c.at > now()) c.cancel();
    this.clicks = [];
  }

  position() {
    // Tijdens het aftellen staat de speelkop al klaar op het begin.
    if (this.phase === 'countin' && this.plan && now() >= this.plan.t0) return this.plan.start;
    return this.source?.position() ?? null;
  }

  // --- Eén herhaling -------------------------------------------------------

  #begin(t0, first) {
    const { loop, rate, bpm, countBeats, countEvery } = this.cfg();
    const n = first || countEvery ? countBeats : 0;
    const { tick, accent } = countIn(60 / (bpm * rate));
    this.#cancelClicks();
    for (let i = 0; i < n; i++) {
      const at = t0 + i * tick;
      if (at < now() - 0.01) continue; // al geklonken
      this.clicks.push({ at, cancel: click(at, accent(i, n)) });
    }
    this.plan = { t0, n, tick, startT: t0 + n * tick, start: loop.start, first };
    this.videoEnded = false;
    this.source.startAt(this.plan.startT, { start: loop.start, end: loop.end, rate });
    this.#updatePhase();
  }

  #updatePhase() {
    const t = now();
    if (!this.plan) return;
    if (t >= this.plan.startT) this.#setPhase('playing');
    else if (t >= this.plan.t0 || this.plan.first) this.#setPhase('countin');
  }

  /** Welke tik van het aftellen klinkt nu? 0 = nog niet begonnen, null = niet aan het aftellen. */
  countBeat() {
    const p = this.plan;
    if (!p || this.phase !== 'countin') return null;
    return Math.max(0, Math.min(p.n, Math.floor((now() - p.t0) / p.tick) + 1));
  }

  #loopTimer() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.#tick(), 20);
  }

  #tick() {
    if (this.phase === 'listening') {
      const pos = this.position();
      if (this.source.duration && pos >= this.source.duration - 0.05) this.stop();
      return;
    }
    if (!this.plan) return;
    this.#updatePhase();
    const t = now();
    if (t < this.plan.startT) return;

    if (this.source.exact) {
      // Net voor het einde de volgende ronde al inplannen: dan sluit die exact aan.
      if (t >= this.source.endTime - 0.2) this.#finish(this.source.endTime);
    } else {
      const { loop, countBeats, countEvery } = this.cfg();
      if (this.videoEnded || this.position() >= loop.end) {
        const counting = countEvery && countBeats > 0;
        if (counting) this.source.stop();
        this.#finish(counting ? now() + 0.25 : now());
      }
    }
  }

  #finish(nextT) {
    this.reps++;
    this.stepReps++;
    this.#emit('rep', { reps: this.reps });
    const next = this.#trainerRate();
    if (next) {
      this.stepReps = 0;
      this.#emit('rate', next);
    }
    this.#begin(Math.max(nextT, now() + (this.source.exact ? 0.02 : 0)), false);
  }

  #trainerRate() {
    const { trainer, rate } = this.cfg();
    if (!trainer.on || this.stepReps < trainer.every || rate >= trainer.goal - 0.001) return null;
    return nextRate(rate, trainer.step, trainer.goal, this.source.rates?.());
  }

  // --- Wijzigen terwijl het loopt -----------------------------------------

  rateChanged() {
    this.stepReps = 0;
    if (this.phase === 'countin') this.#begin(now() + 0.15, true);
    else if (this.phase === 'playing' || this.phase === 'listening') {
      // Klinkt het staartje van de vorige ronde nog, dan geldt het nieuwe tempo vanaf de volgende.
      if (this.plan && now() < this.plan.startT) this.#begin(this.plan.t0, false);
      else this.source.setRate(this.cfg().rate);
    }
  }

  loopChanged() {
    const { loop } = this.cfg();
    if (this.phase === 'countin' && this.plan.start !== loop.start) this.#begin(now() + 0.15, true);
    else if (this.phase === 'countin' && this.source.exact) this.#begin(this.plan.t0, this.plan.first);
    else if (this.phase === 'playing') {
      if (now() < this.plan.startT) this.#begin(this.plan.t0, false);
      else this.source.setEnd(loop.end);
    }
  }

  timingChanged() {
    if (this.phase === 'countin') this.#begin(now() + 0.15, true);
  }
}

/** Volgende tempostap; bij YouTube-video's met vaste standen de eerstvolgende stand. */
export function nextRate(rate, step, goal, allowed) {
  const want = Math.min(goal, Math.round((rate + step) * 100) / 100);
  if (!allowed) return want;
  return allowed.find((r) => r > rate + 0.001 && r <= goal + 0.001) ?? null;
}
