// De drie stijlen. De kleuren, letters en vormen zelf staan in css/app.css.

import { $, el } from './ui.js';
import { state, save } from './store.js';

const STYLES = {
  lake: { name: 'Lake Placid', text: 'Licht en rustig' },
  sunburst: { name: 'Sunburst', text: 'Donker en warm' },
  fiesta: { name: 'Fiesta', text: 'Kleurrijk en vrolijk' },
};
const PREVIEW = [5, 9, 15, 11, 20, 26, 17, 24, 13, 19, 9, 14, 7];

function apply(id) {
  const root = document.documentElement;
  root.dataset.style = id;
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--top').trim();
  $('#styleName').textContent = STYLES[id].name;
  for (const b of $('#styles').children) b.setAttribute('aria-pressed', String(b.dataset.style === id));
  dispatchEvent(new Event('stylechange'));
}

export function openStyles() { $('#styleDialog').showModal(); }

export function initStyle() {
  // Het script in de <head> heeft al een stijl gezet, zodat de app niet verkleurt bij het openen.
  const current = () => document.documentElement.dataset.style;
  const choose = (id) => { state.settings.style = id; save(); apply(id); };
  $('#styles').replaceChildren(...Object.entries(STYLES).map(([id, s]) => {
    // Elke kaart draagt zijn eigen data-style en is dus een echt voorbeeld.
    const card = el('button', { type: 'button', class: 'style-card', onclick: () => choose(id) },
      el('span', { class: 'style-name' }, s.name, el('small', {}, s.text)),
      el('span', { class: 'style-demo', 'aria-hidden': 'true' },
        PREVIEW.map((h, i) => { const bar = el('i', { class: i < 6 ? 'past' : '' }); bar.style.height = `${h}px`; return bar; }),
        el('b')));
    card.dataset.style = id;
    return card;
  }));
  apply(STYLES[current()] ? current() : 'lake');
  $('#styleDialog').addEventListener('close', () => { if (!state.settings.style) choose(current()); });
  if (!state.settings.style) openStyles();
}
