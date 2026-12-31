// Twee stroken: het hele nummer (overzicht) en ingezoomd op het gekozen stuk,
// met sleepbare grepen voor begin en einde.

import { clamp } from './ui.js';
import { MIN_LOOP } from './looper.js';

const GRAB = 28; // px rond een greep die je vinger mag raken

export class Timeline {
  /** model(): {duration, loop, pos, sections, peaks, peaksPerSecond, beat} */
  constructor({ overview, zoom, model, onSeek, onDrag, onDrop }) {
    Object.assign(this, { model, onSeek, onDrag, onDrop });
    this.o = this.#surface(overview);
    this.z = this.#surface(zoom);
    this.#bindOverview();
    this.#bindZoom();
    new ResizeObserver(() => this.draw()).observe(zoom);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.colors = null; this.draw(); });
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
        wave: get('--wave'), waveIn: get('--accent'), region: get('--region'), accent: get('--accent'),
        ink: get('--ink'), line: get('--line'), muted: get('--muted'), panel: get('--panel'), onAccent: get('--on-accent'),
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

  #drawOverview(m) {
    const { ctx, w, h } = this.#fit(this.o);
    if (!w) return;
    const c = this.#colors();
    const x = (t) => (t / (m.duration || 1)) * w;
    const mid = h / 2;
    ctx.fillStyle = c.region;
    ctx.fillRect(x(m.loop.start), 0, Math.max(3, x(m.loop.end) - x(m.loop.start)), h);
    if (m.peaks) {
      const per = m.peaks.length / w;
      for (let px = 0; px < w; px += 3) {
        let p = 0;
        for (let i = Math.floor(px * per); i < (px + 3) * per; i++) p = Math.max(p, m.peaks[i] ?? 0);
        const t = (px / w) * m.duration;
        ctx.fillStyle = t >= m.loop.start && t <= m.loop.end ? c.waveIn : c.wave;
        const bar = Math.max(2, p * (h - 8));
        ctx.fillRect(px, mid - bar / 2, 2, bar);
      }
    } else {
      ctx.fillStyle = c.line;
      ctx.fillRect(0, mid - 2, w, 4);
      for (const s of m.sections) {
        ctx.fillStyle = c.wave;
        ctx.fillRect(x(s.start) + 1, mid - 5, Math.max(2, x(s.end) - x(s.start) - 2), 10);
      }
      ctx.fillStyle = c.accent;
      ctx.fillRect(x(m.loop.start), mid - 5, Math.max(3, x(m.loop.end) - x(m.loop.start)), 10);
    }
    if (m.pos != null) {
      ctx.fillStyle = c.ink;
      ctx.fillRect(clamp(x(m.pos) - 1, 0, w - 2), 0, 2, h);
    }
  }

  #drawZoom(m) {
    const { ctx, w, h } = this.#fit(this.z);
    if (!w) return;
    const c = this.#colors();
    const win = this.window();
    const x = (t) => ((t - win.a) / (win.b - win.a)) * w;
    const x1 = x(m.loop.start);
    const x2 = x(m.loop.end);
    ctx.fillStyle = c.region;
    ctx.fillRect(x1, 0, x2 - x1, h);

    // Tellen vanaf het begin van het stuk; elke vierde is een maatstreep.
    const beatPx = (m.beat / (win.b - win.a)) * w;
    const every = beatPx >= 7 ? 1 : beatPx * 4 >= 7 ? 4 : 0;
    if (every) {
      for (let i = 0; m.loop.start + i * m.beat <= m.loop.end + 0.01; i += every) {
        const bar = i % 4 === 0;
        ctx.fillStyle = bar ? c.muted : c.line;
        const height = m.peaks ? (bar ? 10 : 6) : (bar ? h * 0.42 : h * 0.22);
        ctx.fillRect(x(m.loop.start + i * m.beat), h - height, 1, height);
      }
    }
    if (m.peaks) {
      const mid = (h - 6) / 2;
      const perPx = ((win.b - win.a) / w) * m.peaksPerSecond;
      for (let px = 0; px < w; px += 3) {
        const t = win.a + (px / w) * (win.b - win.a);
        if (t < 0 || t > m.duration) continue;
        const i0 = Math.floor(t * m.peaksPerSecond);
        let p = 0;
        for (let i = i0; i < i0 + Math.max(1, perPx * 3); i++) p = Math.max(p, m.peaks[i] ?? 0);
        ctx.fillStyle = t >= m.loop.start && t <= m.loop.end ? c.waveIn : c.wave;
        const bar = Math.max(2, p * (h - 22));
        ctx.fillRect(px, mid - bar / 2, 2, bar);
      }
    }
    this.#handle(ctx, c, x1, h, 1);
    this.#handle(ctx, c, x2, h, -1);
    if (m.pos != null && m.pos >= win.a && m.pos <= win.b) {
      ctx.fillStyle = c.ink;
      ctx.fillRect(clamp(x(m.pos) - 1, 0, w - 2), 0, 2, h);
    }
  }

  #handle(ctx, c, x, h, dir) {
    ctx.fillStyle = c.accent;
    ctx.fillRect(dir > 0 ? x : x - 3, 0, 3, h);
    ctx.beginPath();
    ctx.roundRect(dir > 0 ? x - 11 : x - 3, h / 2 - 16, 14, 32, dir > 0 ? [7, 0, 0, 7] : [0, 7, 7, 0]);
    ctx.fill();
    ctx.fillStyle = c.onAccent;
    ctx.fillRect(dir > 0 ? x - 6 : x + 2, h / 2 - 6, 1.5, 12);
    ctx.fillRect(dir > 0 ? x - 3 : x + 5, h / 2 - 6, 1.5, 12);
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
