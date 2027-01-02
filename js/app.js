// Opstarten en wisselen tussen de onderdelen.

import { $, $$ } from './ui.js';
import { initSong, receiveShare, stopSong } from './song.js';
import { initPicking, stopPicking } from './picking.js';
import { initChanges, stopChanges } from './changes.js';
import { initTools, stopMetronome, stopTuner } from './tools.js';
import { renderProgress } from './progress.js';
import { initStyle } from './style.js';
import { keepStorage } from './store.js';

const TABS = ['nummer', 'oefeningen', 'gereedschap', 'voortgang'];

function stopExercises() {
  stopPicking();
  stopChanges();
  stopMetronome();
  stopTuner();
}

function showTab() {
  const tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'nummer';
  stopExercises();
  if (tab !== 'nummer') stopSong();
  if (tab === 'voortgang') renderProgress();
  for (const t of TABS) $(`#view-${t}`).hidden = t !== tab;
  for (const a of $$('.tabs a')) {
    if (a.hash === `#${tab}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  scrollTo(0, 0);
}

for (const seg of $$('.segmented')) {
  const buttons = $$('button', seg);
  const pick = (name) => {
    stopExercises();
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(b.dataset.pane === name));
      $(`#pane-${b.dataset.pane}`).hidden = b.dataset.pane !== name;
    }
  };
  for (const b of buttons) b.addEventListener('click', () => pick(b.dataset.pane));
  buttons[0].setAttribute('aria-pressed', 'true');
}

initPicking();
initChanges();
initTools();

const params = new URLSearchParams(location.search);
if (params.size) {
  receiveShare(params);
  history.replaceState(null, '', location.pathname + location.hash);
}
initSong();
showTab();
initStyle();
keepStorage();
addEventListener('hashchange', showTab);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
