// Akkoordwissels: één minuut, zo vaak mogelijk wisselen, score bijhouden.

import { $, el, stepper } from './ui.js';
import { state, save, addTime, dayKey } from './store.js';
import { unlock, now, click, keepAwake } from './audio.js';
import { CHORDS, diagram } from './chords.js';

const cfg = state.changes;
const LEAD = 3; // tikken vooraf
const TICK = 0.6;
const LENGTH = 60;
let timer = null;
let cancels = [];
let count = 30;
let renderCount;

export const pairKey = (a, b) => [a, b].sort().join(' ↔ ');
const scores = () => cfg.scores[pairKey(cfg.a, cfg.b)] ?? [];

function render() {
  $('#diagramA').replaceChildren(diagram(cfg.a));
  $('#diagramB').replaceChildren(diagram(cfg.b));
  $('#chordA').value = cfg.a;
  $('#chordB').value = cfg.b;
  const list = scores();
  const best = Math.max(0, ...list.map((s) => s.n));
  $('#changeHistory').replaceChildren(...(list.length ? [
    el('p', {}, el('strong', {}, `Beste score: ${best} wissels`)),
    el('table', {}, el('tbody', {}, list.slice(-5).reverse().map((s) => el('tr', {},
      el('td', {}, new Date(`${s.d}T12:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })),
      el('td', { class: 'num' }, String(s.n)))))),
  ] : [el('p', { class: 'hint' }, `Nog geen score voor ${pairKey(cfg.a, cfg.b)}.`)]));
}

async function start() {
  await unlock();
  stopChanges();
  keepAwake(true);
  $('#changeScore').hidden = true;
  $('#changeStart').textContent = 'Stop';
  const t0 = now() + 0.1;
  const go = t0 + LEAD * TICK;
  const end = go + LENGTH;
  for (let i = 0; i < LEAD; i++) cancels.push(click(t0 + i * TICK, false));
  cancels.push(click(go, true), click(end, true), click(end + 0.18, true));
  let last = now();
  timer = setInterval(() => {
    const t = now();
    if (t > go) addTime('changes', Math.min(1, t - Math.max(last, go)));
    last = t;
    if (t < go) $('#changeClock').textContent = String(Math.min(LEAD, Math.ceil((go - t) / TICK)));
    else if (t < end) {
      const left = Math.ceil(end - t);
      $('#changeClock').textContent = left === 60 ? '1:00' : `0:${String(left).padStart(2, '0')}`;
    } else finish();
  }, 100);
}

function finish() {
  cancels = [];
  stopChanges();
  count = scores().at(-1)?.n ?? 30;
  renderCount();
  $('#changeScore').hidden = false;
  $('#changeStart').textContent = 'Nog een minuut';
  $('#changeScore').scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function stopChanges() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  cancels.forEach((fn) => fn());
  cancels = [];
  keepAwake(false);
  $('#changeClock').textContent = '1:00';
  $('#changeStart').textContent = 'Start de minuut';
}

export function initChanges() {
  for (const [sel, key, other] of [['#chordA', 'a', 'b'], ['#chordB', 'b', 'a']]) {
    $(sel).replaceChildren(...Object.keys(CHORDS).map((n) => el('option', { value: n }, n)));
    $(sel).addEventListener('change', (e) => {
      stopChanges();
      // Twee keer hetzelfde akkoord kan niet: wissel ze dan om.
      if (e.target.value === cfg[other]) cfg[other] = cfg[key];
      cfg[key] = e.target.value;
      $('#changeScore').hidden = true;
      save();
      render();
    });
  }
  renderCount = stepper($('#changeCount'), { get: () => count, set: (v) => { count = v; }, step: 1, min: 0, max: 200 });
  $('#changeStart').addEventListener('click', () => { if (timer) stopChanges(); else start(); });
  $('#changeScore').addEventListener('submit', (e) => {
    e.preventDefault();
    (cfg.scores[pairKey(cfg.a, cfg.b)] ??= []).push({ d: dayKey(), n: count });
    save();
    $('#changeScore').hidden = true;
    render();
  });
  render();
}
