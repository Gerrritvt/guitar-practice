// Scherm "Nummer": bron kiezen, stuk kiezen, vertragen, herhalen.

import { $, $$, el, svg, clamp, pct, fmtTime, stepper, choices, holdRepeat, toast, ask, confirmBox } from './ui.js';
import { state, save, currentSong, newSong, uid, addTime, addRep, dayKey, putFile, getFile, deleteFile } from './store.js';
import { CLICK_SOUNDS, click, now, setClickSound, setClickVolume, tapTempo, unlock } from './audio.js';
import { FileSource, YouTubeSource, parseYouTube } from './sources.js';
import { Looper, MIN_LOOP, nextRate } from './looper.js';
import { Timeline } from './timeline.js';
import { openStyles } from './style.js';

let song = currentSong();
let source = null;
let cursor = null; // speelkop als er niets speelt
let opening = 0;
let refreshers = [];
let needVideo = false; // YouTube laadt te lang of toont reclame: laat de video even zien

const section = () => song.sections.find((s) => s.id === song.activeSection) ?? null;
const bpm = () => section()?.bpm ?? song.bpm;
const duration = () => source?.duration || song.duration || song.loop.end;

const looper = new Looper(() => ({
  loop: song.loop, rate: song.rate, bpm: bpm(),
  countBeats: state.settings.countBeats, countEvery: state.settings.countEvery, trainer: song.trainer,
}));

const timeline = new Timeline({
  overview: $('#overview'), zoom: $('#zoom'),
  model: () => ({
    duration: duration(), loop: song.loop, sections: song.sections, pos: position(),
    peaks: source?.peaks, peaksPerSecond: source?.peaksPerSecond, beat: 60 / bpm(),
  }),
  onSeek: (t) => {
    if (looper.phase === 'countin' || looper.phase === 'playing') return;
    cursor = t;
    if (looper.phase === 'listening') looper.listen(t);
    draw();
  },
  onDrag: (loop) => { song.loop = loop; renderLoop(); },
  onDrop: () => loopEdited(),
});

function position() {
  const p = looper.active ? looper.position() : null;
  return p ?? cursor ?? song.loop.start;
}

// --- Nummer en bron openen -----------------------------------------------

export function openSong(id) {
  looper.setSource(null);
  source = null;
  state.currentSong = id;
  song = currentSong();
  cursor = null;
  save();
  renderTabs();
  renderAll();
  if (song.source) openSource();
  else showChooser();
}

function show({ chooser = false, video = false, player = false, loading = '' }) {
  $('#chooser').hidden = !chooser;
  $('#video').hidden = !video;
  $('#player').hidden = !player;
  $('#transport').hidden = !player;
  $('#view-nummer').classList.toggle('has-transport', player);
  $('#loading').hidden = !loading;
  $('#loading').textContent = loading;
  if (!video) $('#video').replaceChildren();
  needVideo = false;
  renderVideo();
}

/**
 * De video speelt alleen het geluid en blijft uit beeld. Hij moet wel bestaan en
 * binnen het scherm liggen, anders knijpt de browser hem af; vandaar niet `hidden`.
 */
function renderVideo() {
  const tucked = !state.settings.showVideo && !needVideo;
  $('#video').classList.toggle('tucked', tucked);
  $('#video').inert = tucked;
}

function showChooser(error = '') {
  show({ chooser: true });
  $('#ytLink').value = song.source?.type === 'yt' ? `https://youtu.be/${song.source.videoId}` : '';
  $('#chooserError').hidden = !error;
  $('#chooserError').textContent = error;
  $('#chooserCancel').hidden = !song.source || !!error;
  $('#ytSearch').href = `https://www.youtube.com/results?search_query=${encodeURIComponent(song.title)}`;
}

async function openSource() {
  const mine = ++opening;
  const src = song.source;
  looper.setSource(null);
  source = null;
  try {
    let opened;
    if (src.type === 'yt') {
      show({ video: true, loading: 'Nummer wordt geladen…' });
      opened = await YouTubeSource.open(src.videoId, $('#video'));
    } else {
      show({ loading: 'Nummer wordt ingelezen…' });
      const blob = await getFile(src.fileId);
      if (!blob) throw new Error(`Het bestand ‘${src.name}’ staat niet meer op je telefoon. Kies het opnieuw.`);
      try { opened = await FileSource.open(blob); } catch (e) {
        console.error(e);
        throw new Error(`‘${src.name}’ kan niet worden afgespeeld. Probeer een mp3, m4a of wav.`);
      }
    }
    if (mine !== opening) { opened.destroy(); return; }
    source = opened;
  } catch (e) {
    if (mine === opening) showChooser(e.message);
    return;
  }
  source.addEventListener?.('error', (e) => { looper.setSource(null); source = null; showChooser(e.detail); });
  looper.setSource(source);
  if (source.duration) {
    song.duration = source.duration;
    // Een loop die buiten het nummer valt (kortere versie) terugbrengen.
    const max = source.duration - (source.exact ? 0 : 0.3);
    if (song.loop.start > max - MIN_LOOP) song.loop = { start: 0, end: Math.min(15, max) };
    song.loop.end = Math.min(song.loop.end, max);
  }
  save();
  show({ video: src.type === 'yt', player: true });
  renderAll();
}

async function useYouTube(text) {
  const videoId = parseYouTube(text);
  if (!videoId) return showChooser('Dit is geen YouTube-link. Kopieer hem via ‘Delen’ in YouTube.');
  await dropOldFile();
  song.source = { type: 'yt', videoId };
  save();
  return openSource();
}

async function useFile(file) {
  const fileId = uid();
  try { await putFile(fileId, file); } catch { return showChooser('Er is te weinig ruimte op je telefoon voor dit bestand.'); }
  await dropOldFile();
  song.source = { type: 'file', name: file.name, fileId };
  save();
  return openSource();
}

async function dropOldFile() {
  if (song.source?.type === 'file') await deleteFile(song.source.fileId).catch(() => {});
}

/** Een link die vanuit de YouTube-app met deze app is gedeeld. */
export function receiveShare(params) {
  const text = [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).join(' ');
  const videoId = parseYouTube(text);
  if (!videoId) return false;
  if (currentSong().source) {
    const s = newSong(params.get('title')?.trim() || 'Nieuw nummer');
    state.songs.push(s);
    state.currentSong = s.id;
  }
  currentSong().source = { type: 'yt', videoId };
  save();
  return true;
}

// --- Tekenen -------------------------------------------------------------

function draw() { if (!$('#player').hidden) timeline.draw(); }

function renderLoop() {
  $('#startTime').textContent = fmtTime(song.loop.start);
  $('#endTime').textContent = fmtTime(song.loop.end);
  const s = section();
  const edited = s && (Math.abs(s.start - song.loop.start) > 0.04 || Math.abs(s.end - song.loop.end) > 0.04);
  $('#updateSection').hidden = !edited;
  if (edited) $('#updateSection').textContent = `‘${s.name}’ bijwerken naar dit begin en einde`;
  draw();
}

function renderRate() {
  $('#rateOut').textContent = pct(song.rate);
  $('#rateMinus').disabled = song.rate <= 0.251;
  $('#ratePlus').disabled = song.rate >= 0.999;
  for (const b of $$('#ratePresets button')) b.setAttribute('aria-pressed', String(Math.abs(b.dataset.rate - song.rate) < 0.005));
  $('#masterButton span').textContent = `Lukt op ${pct(song.rate)}`;
}

function renderSections() {
  $('#sections').replaceChildren(...song.sections.map((s) => el('li', {},
    el('button', { type: 'button', class: 'load', 'aria-current': String(s.id === song.activeSection), onclick: () => loadSection(s) },
      el('span', {}, s.name),
      el('span', { class: 'best' }, s.best ? `lukt op ${pct(s.best)}` : ''),
      el('small', {}, `${s.approx ? '≈ ' : ''}${fmtTime(s.start, !s.approx)} – ${fmtTime(s.end, !s.approx)}`)),
    el('button', { type: 'button', class: 'more', 'aria-label': `Meer over ${s.name}`, onclick: () => openSectionMenu(s) }, '⋯'))));
  $('#approxHint').hidden = !song.sections.some((s) => s.approx);
}

function renderStatus() {
  const box = $('#status');
  const beat = looper.countBeat();
  if (beat != null) {
    const n = looper.plan.n;
    if (box.dataset.n !== String(n)) {
      box.dataset.n = n;
      box.replaceChildren(...Array.from({ length: n }, (_, i) => el('span', { class: 'count' }, String(i + 1))));
    }
    [...box.children].forEach((c, i) => { c.className = `count${i + 1 === beat ? ' on' : i + 1 < beat ? ' done' : ''}`; });
    return;
  }
  delete box.dataset.n;
  const t = song.trainer;
  let text = `${section()?.name ?? 'Eigen stuk'}, ${fmtTime(song.loop.end - song.loop.start)}`;
  if (looper.phase === 'loading') text = 'Even laden…';
  if (looper.phase === 'listening') text = fmtTime(position());
  if (looper.phase === 'playing') {
    text = `Ronde ${looper.reps + 1}`;
    const next = t.on && nextRate(song.rate, t.step, t.goal, source.rates?.());
    if (next && song.rate < t.goal - 0.001) {
      const left = t.every - looper.stepReps;
      text += left <= 1 ? `, hierna ${pct(next)}` : `, over ${left} rondes ${pct(next)}`;
    } else if (t.on) text += ', doeltempo bereikt';
  }
  if (box.textContent !== text || box.children.length) box.textContent = text;
}

function renderPhase() {
  const practising = ['loading', 'countin', 'playing'].includes(looper.phase);
  $('#playButton').classList.toggle('running', practising);
  $('#playButton').setAttribute('aria-label', practising ? 'Stop' : 'Speel');
  $('#listenButton').setAttribute('aria-pressed', String(looper.phase === 'listening'));
  $('#listenButton span').textContent = looper.phase === 'listening' ? 'Stop' : 'Luister';
}

function renderAll() {
  renderLoop();
  renderRate();
  renderSections();
  renderStatus();
  renderPhase();
  for (const r of refreshers) r();
}

// --- Handelingen ---------------------------------------------------------

function loopEdited() {
  song.loop = { start: Math.round(song.loop.start * 100) / 100, end: Math.round(song.loop.end * 100) / 100 };
  if (!looper.active) cursor = null;
  looper.loopChanged();
  renderLoop();
  renderStatus();
  save();
}

function setEdge(edge, t) {
  const max = duration();
  const len = song.loop.end - song.loop.start;
  const loop = { ...song.loop, [edge]: clamp(t, 0, max) };
  // Begin voorbij het einde gezet (of andersom)? Schuif het hele stuk mee.
  if (loop.end - loop.start < MIN_LOOP) {
    if (edge === 'start') {
      loop.start = Math.min(loop.start, max - MIN_LOOP);
      loop.end = Math.min(max, loop.start + len);
    } else {
      loop.end = Math.max(loop.end, MIN_LOOP);
      loop.start = Math.max(0, loop.end - len);
    }
  }
  song.loop = loop;
  renderLoop();
}

function setRate(r, fromLooper = false) {
  if (Math.abs(r - song.rate) < 0.001) return;
  song.rate = r;
  if (!fromLooper) looper.rateChanged();
  renderRate();
  renderStatus();
  save();
}

function stepRate(dir) {
  const allowed = source?.rates?.();
  if (allowed) {
    const next = dir > 0 ? allowed.find((r) => r > song.rate + 0.001) : allowed.findLast((r) => r < song.rate - 0.001);
    if (next) setRate(next);
  } else setRate(clamp(Math.round((song.rate + dir * 0.05) * 20) / 20, 0.25, 1));
}

function loadSection(s) {
  song.activeSection = s.id;
  song.loop = { start: s.start, end: Math.min(s.end, duration()) };
  if (song.loop.end - song.loop.start < MIN_LOOP) song.loop = { start: 0, end: Math.min(15, duration()) };
  cursor = null;
  renderAll();
  save();
  if (['countin', 'playing', 'loading'].includes(looper.phase)) looper.play();
}

async function saveSection() {
  const name = await ask('Hoe heet dit stuk?', `Stuk ${song.sections.length + 1}`);
  if (!name) return null;
  const s = { id: uid(), name, start: song.loop.start, end: song.loop.end, bpm: bpm(), best: 0, history: [] };
  song.sections.push(s);
  song.sections.sort((a, b) => a.start - b.start);
  song.activeSection = s.id;
  save();
  renderAll();
  return s;
}

async function markMastered() {
  const rate = song.rate;
  const s = section() ?? await saveSection();
  if (!s) return;
  const better = rate > s.best + 0.001;
  s.history.push({ d: dayKey(), r: rate });
  s.best = Math.max(s.best, rate);
  save();
  renderSections();
  toast(better ? `Genoteerd: ‘${s.name}’ lukt op ${pct(rate)}.` : `Genoteerd. Je beste tempo voor ‘${s.name}’ blijft ${pct(s.best)}.`);
}

let menuSection;
function openSectionMenu(s) {
  menuSection = s;
  $('#sectionHead').textContent = s.name;
  $('#sectionInfo').textContent = `${fmtTime(s.start)} – ${fmtTime(s.end)}${s.best ? `, lukt op ${pct(s.best)}` : ''}`;
  $('#sectionDialog').showModal();
}

/** Eén tabblad per nummer. Tik op het open tabblad voor het menu van dat nummer. */
function renderTabs() {
  $('#songTabs').replaceChildren(...state.songs.map((s) => {
    const active = s.id === song.id;
    return el('button', {
      type: 'button', 'aria-current': String(active), ...(active ? { 'aria-haspopup': 'dialog' } : {}),
      onclick: () => (active ? openSongMenu() : openSong(s.id)),
    }, el('span', {}, s.title), active ? svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: 'M4 6l4 4 4-4' })) : null);
  }));
  const strip = $('#songTabs');
  const tab = $('[aria-current=true]', strip);
  strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2 });
}

function openSongMenu() {
  $('#songHead').textContent = song.title;
  $('#songInfo').textContent = !song.source ? 'Nog geen muziek gekozen' : song.source.type === 'yt' ? 'Speelt van YouTube' : `Speelt van je telefoon: ${song.source.name}`;
  $('#songDialog').showModal();
}

export function stopSong() {
  if (looper.active) cursor = looper.stop();
}

// --- Eenmalig koppelen ---------------------------------------------------

export function initSong() {
  const on = (sel, fn, ev = 'click') => $(sel).addEventListener(ev, fn);

  looper.addEventListener('phase', () => {
    if (needVideo && looper.phase !== 'loading') { needVideo = false; renderVideo(); }
    renderPhase();
    renderStatus();
    draw();
  });
  looper.addEventListener('rate', (e) => setRate(e.detail, true));
  looper.addEventListener('rep', addRep);
  looper.addEventListener('slow', () => {
    if (looper.phase !== 'loading') return;
    needVideo = true;
    renderVideo();
    scrollTo({ top: 0, behavior: 'smooth' });
    toast('YouTube laadt nog of toont reclame. Gebeurt er niets? Tik één keer op de video.', 6000);
  });

  // Tijdens het spelen elke beeldverversing tekenen en de oefentijd bijhouden.
  let last = performance.now();
  let unsaved = 0;
  const frame = (t) => {
    if (looper.active) {
      if (looper.phase === 'countin' || looper.phase === 'playing') unsaved += Math.min(1, (t - last) / 1000);
      if (unsaved >= 1) { addTime('song', unsaved); unsaved = 0; }
      renderStatus();
      draw();
    }
    last = t;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  on('#chooser', (e) => { e.preventDefault(); useYouTube($('#ytLink').value); }, 'submit');
  on('#fileInput', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) useFile(f); }, 'change');
  on('#chooserCancel', openSource);

  on('#playButton', () => {
    if (['loading', 'countin', 'playing'].includes(looper.phase)) stopSong();
    else looper.play();
  });
  on('#listenButton', () => {
    if (looper.phase === 'listening') stopSong();
    else looper.listen(position());
  });
  on('#masterButton', markMastered);

  for (const [edge, key] of [['start', 'start'], ['end', 'end']]) {
    holdRepeat($(`#${key}Minus`), () => setEdge(edge, song.loop[edge] - 0.1), loopEdited);
    holdRepeat($(`#${key}Plus`), () => setEdge(edge, song.loop[edge] + 0.1), loopEdited);
    on(`#${key}Here`, () => { setEdge(edge, position()); loopEdited(); });
  }
  holdRepeat($('#rateMinus'), () => stepRate(-1));
  holdRepeat($('#ratePlus'), () => stepRate(1));
  on('#ratePresets', (e) => { const r = e.target.closest('button')?.dataset.rate; if (r) setRate(Number(r)); });

  on('#saveSection', saveSection);
  on('#updateSection', () => {
    Object.assign(section(), { start: song.loop.start, end: song.loop.end, approx: false });
    song.sections.sort((a, b) => a.start - b.start);
    save();
    renderAll();
  });

  on('#sectionTransition', () => {
    $('#sectionDialog').close();
    // Twee maten voor en twee maten na de overgang.
    const span = 8 * 60 / (menuSection.bpm ?? song.bpm);
    song.activeSection = null;
    song.loop = { start: Math.max(0, menuSection.end - span), end: Math.min(duration(), menuSection.end + span) };
    cursor = null;
    renderAll();
    save();
    toast(`Je oefent nu de overgang na ‘${menuSection.name}’.`);
    if (['countin', 'playing'].includes(looper.phase)) looper.play();
  });
  on('#sectionRename', async () => {
    $('#sectionDialog').close();
    const name = await ask('Naam van dit stuk', menuSection.name);
    if (name) { menuSection.name = name; save(); renderAll(); }
  });
  on('#sectionDelete', async () => {
    $('#sectionDialog').close();
    if (!await confirmBox(`‘${menuSection.name}’ verwijderen?`, 'Ook het genoteerde tempo van dit stuk verdwijnt.', 'Verwijder')) return;
    song.sections = song.sections.filter((s) => s !== menuSection);
    if (song.activeSection === menuSection.id) song.activeSection = null;
    save();
    renderAll();
  });

  // Tempotrainer (per nummer)
  const renderTrainer = () => { $('#trainerOn').checked = song.trainer.on; $('#trainerFields').hidden = !song.trainer.on; };
  refreshers.push(renderTrainer);
  on('#trainerOn', (e) => {
    song.trainer.on = e.target.checked;
    if (song.trainer.on) setRate(song.trainer.from);
    looper.stepReps = 0;
    renderTrainer();
    renderStatus();
    save();
  }, 'change');
  const trField = (sel, key, step, min, max, format, after) => refreshers.push(stepper($(sel), {
    step, min, max, format, get: () => song.trainer[key], set: (v) => { song.trainer[key] = v; after?.(v); renderStatus(); save(); },
  }));
  trField('#trFrom', 'from', 0.05, 0.25, 0.95, pct, (v) => setRate(v));
  trField('#trStep', 'step', 0.05, 0.05, 0.25, (v) => `+${pct(v)}`);
  trField('#trEvery', 'every', 1, 1, 20, (v) => (v === 1 ? '1 ronde' : `${v} rondes`));
  trField('#trGoal', 'goal', 0.05, 0.3, 1, pct);

  // Tempo van het stuk
  const setBpm = (v) => {
    if (section()) section().bpm = v; else song.bpm = v;
    looper.timingChanged();
    draw();
    save();
  };
  const renderBpm = stepper($('#bpm'), { get: () => Math.round(bpm()), set: setBpm, step: 1, min: 30, max: 260, format: (v) => `${v} bpm` });
  refreshers.push(renderBpm);
  const tap = tapTempo();
  $('#tapSong').addEventListener('pointerdown', () => {
    const v = tap();
    if (!v) return;
    // Speelt de muziek vertraagd, reken dan terug naar het echte tempo.
    const real = looper.phase === 'listening' || looper.phase === 'playing' ? v / song.rate : v;
    setBpm(clamp(Math.round(real), 30, 260));
    renderBpm();
  });

  // Nummers
  on('#newSong', async () => {
    stopSong();
    const title = await ask('Welk nummer wil je oefenen?', '', 'Voeg toe');
    if (!title) return;
    const s = newSong(title);
    state.songs.push(s);
    openSong(s.id);
  });
  on('#renameSong', async () => {
    $('#songDialog').close();
    const title = await ask('Naam van het nummer', song.title);
    if (title) { song.title = title; renderTabs(); save(); }
  });
  on('#changeSource', () => { $('#songDialog').close(); looper.setSource(null); source = null; showChooser(); });
  on('#deleteSong', async () => {
    $('#songDialog').close();
    if (!await confirmBox(`‘${song.title}’ verwijderen?`, 'Ook de stukken en genoteerde tempo’s van dit nummer verdwijnen.', 'Verwijder')) return;
    await dropOldFile();
    const at = state.songs.indexOf(song);
    state.songs = state.songs.filter((s) => s !== song);
    if (!state.songs.length) state.songs.push(newSong('Nieuw nummer'));
    openSong(state.songs[Math.max(0, at - 1)].id);
  });

  // Instellingen
  const st = state.settings;
  on('#settingsButton', () => { $('#setYouTube').hidden = song.source?.type !== 'yt'; $('#settingsDialog').showModal(); });
  on('#styleButton', () => { $('#settingsDialog').close(); openStyles(); });
  $('#setVideo').checked = st.showVideo;
  on('#setVideo', (e) => { st.showVideo = e.target.checked; renderVideo(); save(); }, 'change');
  choices($('#setCount'), { get: () => st.countBeats, set: (v) => { st.countBeats = Number(v); looper.timingChanged(); save(); } });
  $('#setEvery').checked = st.countEvery;
  on('#setEvery', (e) => { st.countEvery = e.target.checked; save(); }, 'change');
  $('#setVolume').value = st.clickVolume;
  on('#setVolume', (e) => { st.clickVolume = Number(e.target.value); setClickVolume(st.clickVolume); save(); }, 'input');
  setClickVolume(st.clickVolume);
  setClickSound(st.clickSound);
  $('#setSound').replaceChildren(...Object.entries(CLICK_SOUNDS).map(([id, s]) => el('button', { type: 'button', 'data-value': id }, s.name)));
  let preview = [];
  choices($('#setSound'), {
    get: () => st.clickSound,
    set: async (v) => {
      st.clickSound = v;
      setClickSound(v);
      save();
      // Laat meteen horen hoe het aftellen klinkt.
      if (looper.active) return;
      preview.forEach((cancel) => cancel());
      await unlock();
      const t0 = now() + 0.05;
      preview = [0, 1, 2, 3].map((i) => click(t0 + i * 0.45, i === 0));
    },
  });
  stepper($('#setOffset'), {
    get: () => st.ytOffset, set: (v) => { st.ytOffset = v; save(); }, step: 20, min: -400, max: 400,
    format: (v) => (v === 0 ? 'normaal' : `${Math.abs(v)} ms ${v > 0 ? 'eerder' : 'later'}`),
  });

  openSong(state.currentSong);
}
