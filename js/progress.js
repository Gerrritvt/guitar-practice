// Voortgang: oefentijd per dag, tempo per stuk en scores van de oefeningen.

import { $, el, svg, fmtDuration, pct } from './ui.js';
import { state, dayKey, daySeconds } from './store.js';
import { patternName } from './picking.js';

const DAYS = 14;

function recentDays(n) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - (n - 1 - i));
    return { date: d, min: daySeconds(state.log[dayKey(d)]) / 60, reps: state.log[dayKey(d)]?.reps ?? 0 };
  });
}

function niceMax(v) {
  return [10, 20, 30, 40, 60, 80, 120, 160, 240, 320, 480].find((n) => n >= v) ?? Math.ceil(v / 120) * 120;
}

const longDate = (d) => d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const describe = (d) => `${longDate(d.date)}: ${d.min ? fmtDuration(d.min * 60) : 'niet geoefend'}${d.reps ? `, ${d.reps} rondes` : ''}`;

function chart(days) {
  const W = 360; const H = 150; const left = 28; const base = 124;
  const max = niceMax(Math.max(...days.map((d) => d.min)));
  const band = (W - left) / days.length;
  const y = (m) => base - (m / max) * 108;
  const readout = el('p', { class: 'readout' }, describe(days.at(-1)));
  const axis = [0, max / 2, max].flatMap((v) => [
    svg('line', { class: 'axis', x1: left, x2: W, y1: y(v), y2: y(v) }),
    svg('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)),
  ]);
  const bars = days.map((d, i) => {
    const w = Math.min(24, band - 6);
    const x = left + band * i + (band - w) / 2;
    const h = base - y(d.min);
    const r = Math.min(4, h);
    const g = svg('g', { tabindex: 0, role: 'option', 'aria-label': describe(d), 'aria-selected': String(i === days.length - 1) },
      h > 0 ? svg('path', { class: 'bar', d: `M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }) : null,
      svg('rect', { class: 'hit', x: left + band * i, y: 10, width: band, height: H - 10 }),
      (days.length - 1 - i) % 2 === 0 ? svg('text', { x: x + w / 2, y: base + 18, 'text-anchor': 'middle' }, String(d.date.getDate())) : null);
    const select = () => {
      for (const b of bars) b.setAttribute('aria-selected', String(b === g));
      readout.textContent = describe(d);
    };
    for (const ev of ['pointerenter', 'click', 'focus']) g.addEventListener(ev, select);
    return g;
  });
  return el('div', { class: 'block chart' },
    el('h2', {}, 'Minuten per dag'),
    readout,
    svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'listbox', 'aria-label': 'Geoefende minuten per dag, laatste twee weken' }, axis, bars),
    el('details', {}, el('summary', {}, 'Bekijk als tabel'),
      el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Dag'), el('th', {}, 'Minuten'))),
        el('tbody', {}, [...days].reverse().map((d) => el('tr', {}, el('td', {}, longDate(d.date)), el('td', { class: 'num' }, String(Math.round(d.min)))))))));
}

function tempo(song) {
  const done = song.sections.filter((s) => s.best);
  if (!done.length) return null;
  return el('div', { class: 'block' }, el('h2', {}, song.title), done.map((s) => {
    const first = s.history[0];
    const from = first && first.r < s.best ? `, begonnen op ${pct(first.r)}` : '';
    const bar = el('i');
    bar.style.width = pct(s.best);
    return el('div', { class: 'meter-row' },
      el('span', {}, s.name, el('small', {}, `Laatst genoteerd op ${new Date(`${s.history.at(-1).d}T12:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}${from}`)),
      el('span', { class: 'num' }, pct(s.best)),
      el('div', { class: 'meter' }, bar));
  }));
}

function table(title, rows) {
  if (!rows.length) return null;
  return el('div', { class: 'block' }, el('h2', {}, title),
    el('table', {}, el('tbody', {}, rows.map(([a, b]) => el('tr', {}, el('td', {}, a), el('td', { class: 'num' }, b))))));
}

export function renderProgress() {
  const days = recentDays(DAYS);
  const week = days.slice(-7);
  const total = week.reduce((s, d) => s + d.min * 60, 0);
  const active = week.filter((d) => d.min > 0).length;
  const songs = state.songs.map(tempo).filter(Boolean);
  $('#progress').replaceChildren(...[
    el('div', { class: 'hero' }, el('span', {}, 'Afgelopen 7 dagen'), el('b', {}, total ? fmtDuration(total) : '0 min'),
      el('span', { class: 'hint' }, active ? `op ${active} ${active === 1 ? 'dag' : 'dagen'}` : 'Oefen iets en je ziet het hier terug.')),
    chart(days),
    ...(songs.length ? songs : [el('div', { class: 'block' }, el('h2', {}, 'Tempo per stuk'),
      el('p', { class: 'hint' }, 'Tik bij een nummer op ‘Lukt op …’ als een stuk goed gaat. Dan zie je hier hoe je tempo groeit.'))]),
    table('Tokkelpatronen', Object.entries(state.picking.best).map(([k, v]) => [patternName(k), `${v} bpm`])),
    table('Akkoordwissels, beste minuut', Object.entries(state.changes.scores).map(([k, l]) => [k, `${Math.max(...l.map((s) => s.n))} wissels`])),
  ].filter(Boolean));
}
