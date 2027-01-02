// Alles wat bewaard moet blijven: instellingen, nummers en voortgang in
// localStorage, audiobestanden (te groot daarvoor) in IndexedDB.

const KEY = 'gitaar-oefenen';

export const uid = () => Math.random().toString(36).slice(2, 10);

// Tijden bij benadering, voor de albumversie (8:02). De gebruiker schuift ze zelf goed.
const STAIRWAY_SECTIONS = [
  ['Intro (tokkel)', 0, 53],
  ['Eerste coupletten', 53, 134],
  ['Drums vallen in', 258, 334],
  ['Solo', 356, 404],
  ['Slot', 404, 465],
];

export function newSong(title) {
  return {
    id: uid(), title, source: null, bpm: 80, duration: 0,
    loop: { start: 0, end: 15 }, rate: 1, sections: [], activeSection: null,
    trainer: { on: false, from: 0.5, step: 0.05, every: 3, goal: 1 },
  };
}

function seed() {
  const song = newSong('Stairway to Heaven');
  song.bpm = 72;
  song.sections = STAIRWAY_SECTIONS.map(([name, start, end]) =>
    ({ id: uid(), name, start, end, bpm: null, approx: true, best: 0, history: [] }));
  song.loop = { start: 0, end: 53 };
  song.activeSection = song.sections[0].id;
  return {
    v: 1,
    songs: [song],
    currentSong: song.id,
    settings: {
      countBeats: 4, countEvery: true, clickVolume: 0.7, clickSound: 'hout',
      ytLatency: 180, ytOffset: 0, showVideo: false,
      style: null, // null = nog niet gekozen
    },
    picking: { pattern: 'omhoog', progression: 'am', bpm: 60, sound: true, ramp: false, rampEvery: 4, rampStep: 2, best: {} },
    changes: { a: 'Am', b: 'C', scores: {} },
    metronome: { bpm: 80, beats: 4, sub: 1 },
    log: {},
  };
}

function load() {
  const base = seed();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.v === 1 && saved.songs?.length) {
      // Vul nieuwe instellingen aan die er bij een oudere versie nog niet waren.
      for (const k of ['settings', 'picking', 'changes', 'metronome']) {
        saved[k] = { ...base[k], ...saved[k] };
      }
      // De tempotrainer gold eerst voor alles, nu per nummer.
      for (const s of saved.songs) s.trainer = { ...newSong('').trainer, ...saved.trainer, ...s.trainer };
      delete saved.trainer;
      return saved;
    }
  } catch { /* onleesbaar: begin opnieuw */ }
  return base;
}

export const state = load();

let timer = 0;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 300);
}
export function flush() {
  clearTimeout(timer);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* opslag vol of geblokkeerd */ }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

export const currentSong = () => state.songs.find((s) => s.id === state.currentSong) ?? state.songs[0];

// --- Voortgang -----------------------------------------------------------

export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Tel oefentijd (seconden) op bij vandaag. kind: song | picking | changes | metronome */
export function addTime(kind, seconds) {
  const day = (state.log[dayKey()] ??= {});
  day[kind] = (day[kind] ?? 0) + seconds;
  save();
}

export function addRep() {
  const day = (state.log[dayKey()] ??= {});
  day.reps = (day.reps ?? 0) + 1;
  save();
}

export const daySeconds = (day) =>
  day ? (day.song ?? 0) + (day.picking ?? 0) + (day.changes ?? 0) + (day.metronome ?? 0) : 0;

// --- Audiobestanden ------------------------------------------------------

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('gitaar-oefenen', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const t = d.transaction('files', mode);
      const req = fn(t.objectStore('files'));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally { d.close(); }
}

export const putFile = (id, blob) => tx('readwrite', (s) => s.put(blob, id));

/** Vraag de browser onze gegevens niet op te ruimen als de telefoon vol raakt. */
export const keepStorage = () => navigator.storage?.persist?.().catch(() => {});
export const getFile = (id) => tx('readonly', (s) => s.get(id));
export const deleteFile = (id) => tx('readwrite', (s) => s.delete(id));
