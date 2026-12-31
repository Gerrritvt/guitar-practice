// Stemapparaat en losse metronoom.

import { $, $$, el, clamp, choices, holdRepeat } from './ui.js';
import { state, save, addTime } from './store.js';
import { Sequencer, TUNING, audio, click, keepAwake, midiHz, pluck, tapTempo, unlock } from './audio.js';
import { STRING_NAMES } from './chords.js';

// --- Toonhoogte bepalen (YIN) --------------------------------------------

/** Geeft de grondtoon in Hz, of null bij stilte of ruis. */
export function detectPitch(buf, sampleRate, lo = 60, hi = 420) {
  const size = buf.length >> 1;
  let energy = 0;
  for (let i = 0; i < buf.length; i++) energy += buf[i] * buf[i];
  if (Math.sqrt(energy / buf.length) < 0.004) return null;

  const maxTau = Math.min(size - 2, Math.ceil(sampleRate / lo));
  const minTau = Math.floor(sampleRate / hi);
  const d = new Float32Array(maxTau + 2);
  let sum = 0;
  d[0] = 1;
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let s = 0;
    for (let i = 0; i < size; i++) { const v = buf[i] - buf[i + tau]; s += v * v; }
    sum += s;
    d[tau] = sum ? (s * tau) / sum : 1;
  }
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (d[tau] >= 0.15) continue;
    while (tau < maxTau && d[tau + 1] < d[tau]) tau++;
    const [a, b, c] = [d[tau - 1], d[tau], d[tau + 1]];
    const shift = a + c - 2 * b ? (a - c) / (2 * (a + c - 2 * b)) : 0;
    return sampleRate / (tau + shift);
  }
  return null;
}

export function nearestString(hz) {
  const midi = 69 + 12 * Math.log2(hz / 440);
  let string = 0;
  TUNING.forEach((m, i) => { if (Math.abs(m - midi) < Math.abs(TUNING[string] - midi)) string = i; });
  return { string, cents: (midi - TUNING[string]) * 100 };
}

// --- Stemapparaat --------------------------------------------------------

let mic = null;
let readings = [];
let lastHeard = 0;

async function startTuner() {
  const ctx = await unlock();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    $('#tuneText').textContent = 'Geen toegang tot de microfoon. Sta die toe via het slotje naast het webadres.';
    return;
  }
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 4096;
  const src = ctx.createMediaStreamSource(stream);
  src.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  keepAwake(true);
  $('#tuneStart').textContent = 'Zet microfoon uit';
  $('#tuneText').textContent = 'Sla een snaar aan.';
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    showPitch(detectPitch(buf, ctx.sampleRate));
  }, 60);
  mic = () => { clearInterval(timer); src.disconnect(); stream.getTracks().forEach((t) => t.stop()); };
}

export function stopTuner() {
  if (!mic) return;
  mic();
  mic = null;
  readings = [];
  keepAwake(false);
  $('#tuner').className = 'tuner';
  $('#tuneNote').textContent = '–';
  $('#tuneStart').textContent = 'Zet microfoon aan';
  $('#tuneText').textContent = 'Zet de microfoon aan en sla een snaar aan.';
  $$('#strings button').forEach((b) => b.classList.remove('near'));
}

function showPitch(hz) {
  const t = performance.now();
  if (!hz) {
    if (t - lastHeard > 1500) { $('#tuner').classList.remove('live', 'good'); readings = []; }
    return;
  }
  // Een grote sprong betekent een andere snaar: begin opnieuw met middelen.
  if (readings.length && Math.abs(1200 * Math.log2(hz / readings.at(-1))) > 80) readings = [];
  lastHeard = t;
  readings = [...readings, hz].slice(-7);
  if (readings.length < 3) return;
  const median = [...readings].sort((a, b) => a - b)[readings.length >> 1];
  const { string, cents } = nearestString(median);
  const good = Math.abs(cents) <= 4;
  $('#tuner').classList.add('live');
  $('#tuner').classList.toggle('good', good);
  $('#tuneNote').textContent = STRING_NAMES[string];
  $('#tuneNeedle').style.left = `${50 + clamp(cents, -50, 50)}%`;
  $('#tuneText').textContent = good ? 'Zuiver' : cents < 0 ? 'Te laag: draai strakker' : 'Te hoog: draai losser';
  $$('#strings button').forEach((b, i) => b.classList.toggle('near', i === string));
}

// --- Metronoom -----------------------------------------------------------

const met = state.metronome;
const seq = new Sequencer({
  stepLength: () => 60 / met.bpm / met.sub,
  onStep(step, when) {
    const beat = Math.floor(step / met.sub) % met.beats;
    return step % met.sub ? click(when, false, 0.3) : click(when, beat === 0);
  },
  onVisual(step) {
    addTime('metronome', this.stepLength());
    if (step % met.sub) return;
    const beat = (step / met.sub) % met.beats;
    $$('#beats i').forEach((n, i) => n.classList.toggle('on', i === beat));
  },
});

export function stopMetronome() {
  if (!seq.running) return;
  seq.stop();
  keepAwake(false);
  $('#metStart').textContent = 'Start';
  $$('#beats i').forEach((n) => n.classList.remove('on'));
}

export function initTools() {
  $('#strings').replaceChildren(...STRING_NAMES.map((n, i) => el('button', {
    type: 'button', 'aria-label': `Hoor de ${n}-snaar, ${Math.round(midiHz(TUNING[i]))} hertz`,
    onclick: async () => { await unlock(); pluck(TUNING[i], audio().currentTime + 0.01, 0.8); },
  }, n)));
  $('#tuneStart').addEventListener('click', () => { if (mic) stopTuner(); else startTuner(); });

  const renderBeats = () => $('#beats').replaceChildren(...Array.from({ length: met.beats }, () => el('i')));
  const setBpm = (v) => { met.bpm = clamp(Math.round(v), 30, 260); $('#metBpm').textContent = met.bpm; save(); };
  holdRepeat($('#metMinus'), () => setBpm(met.bpm - 1));
  holdRepeat($('#metPlus'), () => setBpm(met.bpm + 1));
  const tap = tapTempo();
  $('#metTap').addEventListener('pointerdown', () => { const v = tap(); if (v) setBpm(v); });
  const restart = () => { if (seq.running) seq.start(); };
  choices($('#metBeats'), { get: () => met.beats, set: (v) => { met.beats = Number(v); save(); renderBeats(); restart(); } });
  choices($('#metSub'), { get: () => met.sub, set: (v) => { met.sub = Number(v); save(); restart(); } });
  $('#metStart').addEventListener('click', () => {
    if (seq.running) stopMetronome();
    else { seq.start(); keepAwake(true); $('#metStart').textContent = 'Stop'; }
  });
  renderBeats();
  setBpm(met.bpm);
}
