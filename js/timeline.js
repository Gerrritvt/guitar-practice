// Twee stroken: het hele nummer (overzicht) en ingezoomd op het gekozen stuk,
// met sleepbare grepen voor begin en einde.

import { clamp } from './ui.js';
import { MIN_LOOP } from './looper.js';

const GRAB = 28; // px rond een greep die je vinger mag raken
const STEP = 5; // px per staafje in de geluidsgolf

export class Timeline {
  /** model(): {duration, loop, pos, sections, peaks, peaksPerSecond, beat} */
  constructor({ overview, zoom, model, onSeek, onDrag, onDrop }) {
    Object.assign(this, { model, onSeek, onDrag, onDrop });
    this.o = this.#surface(overview);
    this.z = this.#surface(zoom);
    this.#bindOverview();
    this.#bindZoom();
    new ResizeObserver(() => this.draw()).observe(zoom);
    addEventListener('stylechange', () => { this.colors = null; this.draw(); });
  }

  #surface(canvas) { return { canvas, ctx: canvas.getContext('2d') }; }

  #fit(s) {
    const dpr = devicePixelRatio || 1;
    const w = s.canvas.clientWidth;
    const h = s.canvas.clientHeight;
    if (s.canvas.width !== Math.round(w * dpr) || s.canvas.height !== Math.round(h * dpr)) {
      s.canvas.width = Math.round(w * dpr);
      s.canvas.height = Math.round(h * dpr);
    }
    s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    s.ctx.clearRect(0, 0, w, h);
    return { ctx: s.ctx, w, h };
  }

  #colors() {
    if (!this.colors) {
      const css = getComputedStyle(document.documentElement);
      const get = (n) => css.getPropertyValue(n).trim();
      this.colors = {
        wave: get('--wave'), waveIn: get('--wave-in'), region: get('--region'), accent: get('--accent'),
        ink: get('--ink'), line: get('--line'), muted: get('--muted'), onAccent: get('--on-accent'),
      };
    }
    return this.colors;
  }

  /** Venster van de zoomstrook; blijft staan tijdens slepen zodat de greep niet wegloopt. */
  window() {
    if (this.frozen) return this.frozen;
    const { loop } = this.model();
    const len = loop.end - loop.start;
    const pad = Math.max(1.2, len * 0.16);
    return { a: loop.start - pad, b: loop.end + pad }; // mag buiten het nummer vallen, zodat de grepen altijd zichtbaar zijn
  }

  draw() {
    const m = this.model();
    this.#drawOverview(m);
    this.#drawZoom(m);
  }

  /** Rij staafjes met de geluidssterkte; wat al geklonken heeft is voller van kleur. */
  #wave(ctx, c, m, { w, mid, height, at }) {
    const perBar = Math.max(1, (at(STEP) - at(0)) * m.peaksPerSecond);
    for (let px = 0; px < w; px += STEP) {
      const t = at(px);
      if (t < 0 || t > m.duration) continue;
      const i0 = Math.floor(t * m.peaksPerSecond);
      let p = 0;
      for (let i = i0; i < i0 + perBar; i++) p = Math.max(p, m.peaks[i] ?? 0);
      this.#pill(ctx, this.#tint(c, m, t), px, mid, 3, Math.max(3, p * height));
    }
  }

  #tint(c, m, t) {
    if (t < m.loop.start || t > m.loop.end) return c.wave;
    return t < m.pos ? c.accent : c.waveIn;
  }

  #pill(ctx, color, x, mid, w, h) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, mid - h / 2, w, h, Math.min(w, h) / 2);
    ctx.fill();
  }

  #playhead(ctx, c, x, w, h) {
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.roundRect(clamp(x - 1.25, 0, w - 2.5), 0, 2.5, h, 1.25);
    ctx.fill();
  }

  #drawOverview(m) {
    const { ctx, w, h } = this.#fit(this.o);
    if (!w) return;
    const c = this.#colors();
    const dur = m.duration || 1;
    const x = (t) => (t / dur) * w;
    const mid = h / 2;
    const x1 = x(m.loop.start);
    const len = Math.max(4, x(m.loop.end) - x1);
    if (m.peaks) {
      ctx.fillStyle = c.region;
      ctx.beginPath();
      ctx.roundRect(x1, 0, len, h, 5);
      ctx.fill();
      this.#wave(ctx, c, m, { w, mid, height: h - 8, at: (px) => (px / w) * dur });
    } else {
      this.#pill(ctx, c.line, 0, mid, w, 8);
      for (const s of m.sections) this.#pill(ctx, c.wave, x(s.start) + 1, mid, Math.max(3, x(s.end) - x(s.start) - 2), 8);
      this.#pill(ctx, c.accent, x1, mid, len, 14);
    }
    if (m.pos != null) this.#playhead(ctx, c, x(m.pos), w, h);
  }

  #drawZoom(m) {
    const { ctx, w, h } = this.#fit(this.z);
    if (!w) return;
    const c = this.#colors();
    const win = this.window();
    const at = (px) => win.a + (px / w) * (win.b - win.a);
    const x = (t) => ((t - win.a) / (win.b - win.a)) * w;
    const x1 = x(m.loop.start);
    const x2 = x(m.loop.end);
    ctx.fillStyle = c.region;
    ctx.fillRect(x1, 0, x2 - x1, h);

    // Tellen vanaf het begin van het stuk; elke vierde is een maatstreep.
    const beatPx = (m.beat / (win.b - win.a)) * w;
    const every = beatPx >= 7 ? 1 : beatPx * 4 >= 7 ? 4 : 0;
    const beats = [];
    if (every) for (let i = 0; m.loop.start + i * m.beat <= m.loop.end - 0.05; i += every) beats.push({ t: m.loop.start + i * m.beat, bar: i % 4 === 0 });
    if (m.peaks) {
      for (const b of beats) {
        ctx.fillStyle = b.bar ? c.muted : c.waveIn;
        ctx.fillRect(x(b.t), h - (b.bar ? 11 : 6), 1.5, b.bar ? 11 : 6);
      }
      this.#wave(ctx, c, m, { w, mid: (h - 12) / 2, height: h - 34, at });
    } else {
      // Van YouTube is de geluidsgolf niet bekend: teken dan de maten en tellen zelf.
      const bar = clamp(beatPx * every * 0.45, 2.5, 7);
      for (const b of beats) {
        const px = x(b.t) + (beatPx * every - bar) / 2;
        if (px + bar < x2 - 3) this.#pill(ctx, this.#tint(c, m, b.t), px, h / 2, bar, h * (b.bar ? 0.6 : 0.26));
      }
    }
    if (m.pos != null && m.pos >= win.a && m.pos <= win.b) this.#playhead(ctx, c, x(m.pos), w, h);
    this.#handle(ctx, c, x1, h, 1);
    this.#handle(ctx, c, x2, h, -1);
  }

  #handle(ctx, c, x, h, dir) {
    ctx.fillStyle = c.accent;
    ctx.fillRect(dir > 0 ? x : x - 3, 0, 3, h);
    ctx.beginPath();
    ctx.roundRect(dir > 0 ? x - 15 : x - 3, h / 2 - 22, 18, 44, dir > 0 ? [9, 0, 0, 9] : [0, 9, 9, 0]);
    ctx.fill();
    for (const o of [4, 8]) this.#pill(ctx, c.onAccent, dir > 0 ? x - o : x + o - 2, h / 2, 2, 14);
  }

  #bindOverview() {
    const cv = this.o.canvas;
    const seek = (e) => {
      const r = cv.getBoundingClientRect();
      this.onSeek(clamp((e.clientX - r.left) / r.width, 0, 1) * this.model().duration);
    };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); this.seeking = true; seek(e); });
    cv.addEventListener('pointermove', (e) => { if (this.seeking) seek(e); });
    for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, () => { this.seeking = false; });
  }

  #bindZoom() {
    const cv = this.z.canvas;
    let drag = null;
    const at = (e) => {
      const r = cv.getBoundingClientRect();
      const win = this.window();
      return { px: e.clientX - r.left, t: win.a + ((e.clientX - r.left) / r.width) * (win.b - win.a), w: r.width, win };
    };
    cv.addEventListener('pointerdown', (e) => {
      const { px, t, w, win } = at(e);
      const { loop } = this.model();
      const x = (v) => ((v - win.a) / (win.b - win.a)) * w;
      const d1 = Math.abs(px - x(loop.start));
      const d2 = Math.abs(px - x(loop.end));
      cv.setPointerCapture(e.pointerId);
      if (Math.min(d1, d2) <= GRAB) {
        const edge = d1 <= d2 ? 'start' : 'end';
        drag = { edge, offset: loop[edge] - t };
        this.frozen = win;
      } else this.onSeek(clamp(t, 0, this.model().duration));
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const { t } = at(e);
      const { loop, duration } = this.model();
      const v = t + drag.offset;
      if (drag.edge === 'start') this.onDrag({ start: clamp(v, 0, loop.end - MIN_LOOP), end: loop.end });
      else this.onDrag({ start: loop.start, end: clamp(v, loop.start + MIN_LOOP, duration) });
    });
    for (const ev of ['pointerup', 'pointercancel']) {
      cv.addEventListener(ev, () => {
        if (!drag) return;
        drag = null;
        this.frozen = null;
        this.onDrop();
      });
    }
  }
}
