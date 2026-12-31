// Akkoorden: per snaar E A D G B e de fret (-1 = niet aanslaan) en de vinger.
// bass/alt: de snaren die de duim afwisselend speelt.

import { svg } from './ui.js';
import { TUNING } from './audio.js';

const c = (frets, fingers, bass, alt, barre) => ({ frets, fingers, bass, alt, barre });
const x = -1;

export const CHORDS = {
  Am: c([x, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0], 1, 2),
  A: c([x, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0], 1, 2),
  B7: c([x, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4], 1, 2),
  Bm: c([x, 2, 4, 4, 3, 2], [0, 1, 3, 4, 2, 1], 1, 2, [2, 1, 5]),
  C: c([x, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0], 1, 2),
  D: c([x, x, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2], 2, 2),
  Dm: c([x, x, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1], 2, 2),
  E: c([0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0], 0, 2),
  Em: c([0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0], 0, 2),
  F: c([1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1], 0, 2, [1, 0, 5]),
  Fmaj7: c([x, x, 3, 2, 1, 0], [0, 0, 3, 2, 1, 0], 2, 2),
  G: c([3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3], 0, 2),
  'Am/G': c([3, x, 2, 2, 1, 0], [4, 0, 2, 3, 1, 0], 0, 2),
  'D/F#': c([2, x, 0, 2, 3, 2], [1, 0, 0, 2, 4, 3], 0, 2),
};

export const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

/** Welke toon (MIDI) klinkt op deze snaar bij dit akkoord? */
export const noteOn = (name, string) => TUNING[string] + Math.max(0, CHORDS[name].frets[string]);

export function diagram(name) {
  const { frets, fingers, barre } = CHORDS[name];
  const sx = (s) => 18 + s * 16;
  const fy = (f) => 44 + f * 22;
  const parts = [svg('text', { class: 'name', x: 58, y: 16 }, name)];
  for (let f = 0; f <= 4; f++) parts.push(svg('line', { class: f ? 'fret' : 'nut', x1: sx(0), x2: sx(5), y1: fy(f), y2: fy(f) }));
  for (let s = 0; s < 6; s++) {
    parts.push(svg('line', { class: 'string', x1: sx(s), x2: sx(s), y1: fy(0), y2: fy(4) }));
    if (frets[s] < 0) parts.push(svg('text', { x: sx(s), y: 36 }, '×'));
    if (frets[s] === 0) parts.push(svg('circle', { class: 'open', cx: sx(s), cy: 32, r: 4 }));
  }
  if (barre) {
    const [f, from, to] = barre;
    parts.push(svg('rect', { class: 'dot', x: sx(from) - 8, y: fy(f) - 19, width: sx(to) - sx(from) + 16, height: 16, rx: 8 }));
  }
  frets.forEach((f, s) => {
    if (f <= 0) return;
    if (!barre || f !== barre[0]) parts.push(svg('circle', { class: 'dot', cx: sx(s), cy: fy(f) - 11, r: 8 }));
    if (!barre || f !== barre[0] || s === barre[1]) parts.push(svg('text', { class: 'finger', x: sx(s), y: fy(f) - 7.5 }, String(fingers[s])));
  });
  return svg('svg', { class: 'diagram', viewBox: '0 0 116 138', role: 'img', 'aria-label': `Greep voor ${name}` }, parts);
}
