// Tokkelpatronen met metronoom, voorbeeldklank en oplopend tempo.

import { $, el, svg, stepper, toast } from './ui.js';
import { state, save, addTime } from './store.js';
import { Sequencer, click, countIn, pluck } from './audio.js';
import { CHORDS, STRING_NAMES, diagram, noteOn } from './chords.js';

// D = duim op de basnoot, d = duim op de tweede bassnaar, W/M/R = wijs-, middel-, ringvinger.
const PATTERNS = {
  omhoog: { name: '1. Omhoog', beats: 4, steps: ['D', 'W', 'M', 'R', 'D', 'W', 'M', 'R'], tip: 'Laat alle tonen doorklinken. De duim valt op tel 1 en 3.' },
  opneer: { name: '2. Op en neer (6/8)', beats: 2, steps: ['D', 'W', 'M', 'R', 'M', 'W'], tip: 'Als een golf: omhoog en weer terug. Let op dat de weg terug even gelijkmatig is.' },
  heen: { name: '3. Heen en weer', beats: 4, steps: ['D', 'W', 'M', 'W', 'R', 'W', 'M', 'W'], tip: 'De wijsvinger speelt elke tweede noot. Houd hem ontspannen en dicht bij de snaar.' },
  knijpen: { name: '4. Knijpen en uitrollen', beats: 4, steps: ['DR', 'W', 'M', 'W', 'dR', 'W', 'M', 'W'], tip: 'Duim en ringvinger knijpen tegelijk: bas en melodie samen. Dit heb je nodig voor het intro van Stairway.' },
  travis: { name: '5. Travis picking', beats: 4, steps: ['DR', '', 'd', 'M', 'D', 'W', 'd', 'M'], tip: 'De duim blijft als een klok op elke tel heen en weer gaan. Oefen eerst alleen de duim.' },
};
const PROGRESSIONS = {
  am: ['Am'],
  dalend: ['Am', 'Am/G', 'D/F#', 'Fmaj7'],
  amfcg: ['Am', 'Fmaj7', 'C', 'G'],
  gdemc: ['G', 'D', 'Em', 'C'],
};
const NAMES = {
  am: 'Alleen Am', dalend: 'Dalende bas vanaf Am',
  amfcg: 'Am, Fmaj7, C, G', gdemc: 'G, D, Em, C',
};
const FINGER_STRING = { W: 3, M: 4, R: 5 };
const MAX_BPM = 200;

const cfg = state.picking;
let columns = [];
let renderBpm;

const pattern = () => PATTERNS[cfg.pattern] ?? PATTERNS.omhoog;
const chords = () => PROGRESSIONS[cfg.progression] ?? PROGRESSIONS.am;
const chordAt = (bar) => chords()[((bar % chords().length) + chords().length) % chords().length];

function stringFor(ch, chord) {
  if (ch === 'D') return CHORDS[chord].bass;
  if (ch === 'd') return CHORDS[chord].alt;
  return FINGER_STRING[ch];
}

const perBeat = () => pattern().steps.length / pattern().beats;
const lead = () => countIn(60 / cfg.bpm, perBeat());
let leadTicks = 4;

function start() {
  const { tick } = lead();
  // In zesachtsten tellen we een halve of hele maat af, anders vier tikken.
  const sixEight = perBeat() === 3 && tick < 60 / cfg.bpm;
  leadTicks = sixEight ? (tick > 0.4 ? 3 : 6) : 4;
  seq.start(leadTicks);
}

const seq = new Sequencer({
  stepLength: (step) => (step < 0 ? lead().tick : 60 / cfg.bpm / perBeat()),
  onStep(step, when) {
    if (step < 0) return click(when, lead().accent(step + leadTicks, leadTicks));
    const { steps } = pattern();
    const i = step % steps.length;
    const bar = Math.floor(step / steps.length);
    const cancels = [];
    if (i % perBeat() === 0) cancels.push(click(when, i === 0, 0.5));
    if (cfg.ramp && i === 0 && bar > 0 && bar % cfg.rampEvery === 0) cfg.bpm = Math.min(MAX_BPM, cfg.bpm + cfg.rampStep);
    if (cfg.sound) {
      const chord = chordAt(bar);
      for (const ch of steps[i]) cancels.push(pluck(noteOn(chord, stringFor(ch, chord)), when, ch.toUpperCase() === 'D' ? 0.55 : 0.42));
    }
    return cancels;
  },
  onVisual(step) {
    addTime('picking', this.stepLength(step));
    if (step < 0) {
      $('#pickStart').textContent = `Tel ${step + leadTicks + 1}…`;
      return;
    }
    const i = step % pattern().steps.length;
    if (i === 0) {
      showChord(Math.floor(step / pattern().steps.length));
      renderBpm();
      $('#pickStart').textContent = 'Stop';
    }
    columns.forEach((c, k) => c.classList.toggle('on', k === i));
  },
});

function showChord(bar) {
  const cur = chordAt(bar);
  if ($('#pickChord').dataset.chord !== cur) {
    $('#pickChord').dataset.chord = cur;
    $('#pickChord').replaceChildren(diagram(cur));
    drawGrid(cur);
  }
  const next = chords().length > 1 ? chordAt(bar + 1) : '';
  if ($('#pickNext').dataset.chord !== next) {
    $('#pickNext').dataset.chord = next;
    $('#pickNext').replaceChildren(...(next ? [diagram(next)] : []));
  }
}

function drawGrid(chord) {
  const { steps } = pattern();
  const left = 26;
  const w = (360 - left - 6) / steps.length;
  const y = (s) => 20 + (5 - s) * 22;
  const lines = STRING_NAMES.flatMap((n, s) => [
    svg('text', { class: 'side', x: 12, y: y(s) + 4 }, n),
    svg('line', { class: 'line', x1: left, x2: 356, y1: y(s), y2: y(s) }),
  ]);
  columns = steps.map((step, i) => {
    const cx = left + w * (i + 0.5);
    return svg('g', { class: 'col' },
      svg('rect', { x: left + w * i, y: 4, width: w, height: 142, rx: 6 }),
      [...step].map((ch) => {
        const s = stringFor(ch, chord);
        return [svg('circle', { cx, cy: y(s), r: 10.5 }), svg('text', { class: 'f', x: cx, y: y(s) + 4.5 }, ch.toUpperCase())];
      }),
      svg('text', { class: 'beat', x: cx, y: 162 }, i % perBeat() === 0 ? String(i / perBeat() + 1) : '·'));
  });
  $('#pickGrid').replaceChildren(svg('svg', { viewBox: '0 0 360 170', role: 'img', 'aria-label': `Patroon ${pattern().name}` }, lines, columns));
}

function render() {
  $('#pickTip').textContent = pattern().tip;
  delete $('#pickChord').dataset.chord;
  delete $('#pickNext').dataset.chord;
  showChord(0);
  renderBest();
  $('#rampText').textContent = `Elke ${cfg.rampEvery} maten ${cfg.rampStep} bpm erbij`;
}

function renderBest() {
  const best = cfg.best[cfg.pattern];
  $('#pickBest').textContent = best ? `Dit patroon lukt op ${best} bpm.` : 'Nog geen tempo genoteerd voor dit patroon.';
}

export function stopPicking() {
  seq.stop();
  columns.forEach((c) => c.classList.remove('on'));
  $('#pickStart').textContent = 'Start';
  save();
}

export const patternName = (id) => PATTERNS[id]?.name.replace(/^\d+\. /, '') ?? id;

export function initPicking() {
  const fill = (sel, map, label, key) => {
    $(sel).replaceChildren(...Object.keys(map).map((k) => el('option', { value: k }, label(k))));
    $(sel).value = cfg[key];
    $(sel).addEventListener('change', (e) => {
      const was = seq.running;
      stopPicking();
      cfg[key] = e.target.value;
      save();
      render();
      if (was) start();
    });
  };
  fill('#pickPattern', PATTERNS, (k) => PATTERNS[k].name, 'pattern');
  fill('#pickProgression', PROGRESSIONS, (k) => NAMES[k], 'progression');
  renderBpm = stepper($('#pickBpm'), {
    get: () => cfg.bpm, set: (v) => { cfg.bpm = v; save(); }, step: 2, min: 30, max: MAX_BPM, format: (v) => `${v} bpm`,
  });
  for (const [sel, key] of [['#pickSound', 'sound'], ['#pickRamp', 'ramp']]) {
    $(sel).checked = cfg[key];
    $(sel).addEventListener('change', (e) => { cfg[key] = e.target.checked; save(); });
  }
  $('#pickStart').addEventListener('click', () => { if (seq.running) stopPicking(); else start(); });
  $('#pickDone').addEventListener('click', () => {
    cfg.best[cfg.pattern] = Math.max(cfg.best[cfg.pattern] ?? 0, cfg.bpm);
    save();
    renderBest();
    toast(`Genoteerd: ‘${patternName(cfg.pattern)}’ op ${cfg.bpm} bpm.`);
  });
  render();
}
