// Draait de app in Chromium en meet wat er echt te horen is.
// Gebruik: node tests/e2e.cjs [deel van de naam | 1/2]   (vereist Playwright; 1/2 = eerste helft)
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const path = require('path');
const { serve, testSong, recorder, onsets, fakeYouTube } = require('./helpers.cjs');

const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: ${a?.toFixed?.(3)} i.p.v. ${b.toFixed(3)} (±${tol})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

(async () => {
  const server = await serve();
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const [, part, parts] = process.argv[2]?.match(/^(\d+)\/(\d+)$/) ?? [];
  const only = part ? null : process.argv[2];
  let nr = 0;

  // Tests draaien met een paar tegelijk; ze wachten vooral op muziek in echte tijd.
  const queue = [];
  const test = (name, opts, fn) => { if (part ? nr++ % parts === part - 1 : !only || name.includes(only)) queue.push(() => run(name, opts, fn)); };
  async function run(name, opts, fn) {
    if (opts.own) { // regelt zelf een browser
      try { await fn(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FOUT  ${name}\n      ${e.message}`); }
      return;
    }
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', permissions: ['microphone'] });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(recorder);
    await page.addInitScript((s) => { if (!localStorage.getItem('gitaar-oefenen')) localStorage.setItem('gitaar-oefenen', JSON.stringify(s)); }, opts.state ?? song());
    await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: fakeYouTube(opts.yt) }));
    await page.goto(server.url + (opts.query ?? ''));
    try {
      await fn(page);
      assert.deepEqual(errors, [], 'fouten in de console');
      console.log(`ok    ${name}`);
    } catch (e) {
      failed++;
      console.log(`FOUT  ${name}\n      ${e.message.split('\n').join('\n      ')}`);
    }
    await ctx.close();
  }

  const song = (extra = {}, rest = {}) => ({
    v: 1, currentSong: 's', log: {},
    songs: [{ id: 's', title: 'Test', source: null, bpm: 120, duration: 0, loop: { start: 2, end: 4 }, rate: 1, sections: [], activeSection: null, ...extra }],
    ...rest,
    settings: { style: 'lake', ...rest.settings },
  });
  const loadFile = async (page) => {
    await page.setInputFiles('#fileInput', { name: 'test.wav', mimeType: 'audio/wav', buffer: testSong() });
    await page.waitForSelector('#player:not([hidden])');
  };
  const heard = async (page, kind) => page.evaluate(onsets, kind);
  const text = (page, sel) => page.textContent(sel);

  test('bestand 100%: 4 tikken, dan exact het stuk, elke ronde opnieuw', { state: song() }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(9000); // 4 tikken (2 s) + 2 s muziek, ruim twee keer
    const clicks = await heard(page, 'click');
    const music = await heard(page, 'music');
    for (let i = 1; i < 4; i++) near(clicks[i].t - clicks[i - 1].t, 0.5, 0.005, `afstand tik ${i}`);
    near(music[0].t - clicks[3].t, 0.5, 0.02, 'muziek begint één tel na de laatste tik');
    assert(music.length >= 8, `te weinig piepen: ${music.length}`);
    for (let i = 1; i < 4; i++) near(music[i].t - music[0].t, i * 0.5, 0.015, `piep ${i}`);
    near(clicks[4].t - clicks[0].t, 4, 0.01, 'tweede aftelling volgt direct op het einde');
    near(music[4].t - music[0].t, 4, 0.01, 'tweede ronde');
    const between = music.filter((m) => m.t > clicks[4].t - 0.03 && m.t < clicks[7].t + 0.4);
    assert.equal(between.length, 0, 'muziek klinkt door tijdens het aftellen');
    near(music[1].hz, 500, 5, 'toonhoogte');
  });

  test('bestand 50%: half tempo, zelfde toonhoogte, tikken op de halve tel', { state: song({ rate: 0.5 }) }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(9000);
    const clicks = await heard(page, 'click');
    const music = await heard(page, 'music');
    for (let i = 1; i < 4; i++) near(clicks[i].t - clicks[i - 1].t, 0.5, 0.005, `afstand tik ${i}`);
    near(music[0].t - clicks[3].t, 0.5, 0.03, 'inzet na de laatste tik');
    assert.deepEqual(clicks.slice(0, 4).map((c) => c.hz > 770), [true, false, true, false], 'hoge tik op de hele tellen');
    near(music[1].t - music[0].t, 1, 0.03, 'afstand piepen');
    near(music[1].hz, 500, 5, 'toonhoogte');
    near(music[1].len, 0.5, 0.08, 'lengte piep');
  });

  test('traag nummer op half tempo: aftellen blijft kort', { state: song({ bpm: 72, rate: 0.5 }) }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(3500);
    const clicks = await heard(page, 'click');
    const music = await heard(page, 'music');
    assert.equal(clicks.length, 4);
    near(music[0].t - clicks[0].t, 4 * 60 / 72 / 0.5 / 4, 0.03, 'vier kwart tellen (was 6,7 s)');
  });

  test('zonder aftellen per ronde sluit de herhaling naadloos aan', { state: song({}, { settings: { countEvery: false } }) }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(8500);
    const clicks = await heard(page, 'click');
    const music = await heard(page, 'music');
    assert.equal(clicks.length, 4, 'alleen vooraf aftellen');
    assert(music.length >= 11, `piepen: ${music.length}`);
    for (let i = 1; i < 11; i++) near(music[i].t - music[0].t, i * 0.5, 0.02, `piep ${i}`);
  });

  test('einde en snelheid wijzigen tijdens het spelen', { state: song({ loop: { start: 2, end: 6 } }) }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(2700);
    await page.click('#ratePresets [data-rate="0.5"]');
    await sleep(3500);
    let music = await heard(page, 'music');
    near(music.at(-1).t - music.at(-2).t, 1, 0.04, 'piepen op half tempo');
    assert.equal(await text(page, '#rateOut'), '50%');
    await page.click('#playButton');
    await sleep(300);
    const before = (await heard(page, 'music')).length;
    await sleep(1500);
    assert.equal((await heard(page, 'music')).length, before, 'stop is stil');
  });

  test('snelheid wijzigen in het staartje: oude planning vervalt', { state: song() }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Ronde 2') || document.querySelectorAll('.count').length === 0 && window.__rec.music.length, null, { timeout: 5000 });
    await sleep(1880);
    await page.click('#ratePresets [data-rate="0.5"]');
    await sleep(7000);
    const music = await heard(page, 'music');
    const gaps = music.slice(-3).map((m, i, a) => (i ? m.t - a[i - 1].t : 0)).slice(1);
    for (const g of gaps) near(g, 1, 0.05, 'afstand na wijziging');
  });

  test('tempotrainer gaat na 2 rondes sneller en stopt op het doel', {
    state: song({ loop: { start: 2, end: 3 }, rate: 0.9 }, { trainer: { on: true, from: 0.9, step: 0.05, every: 2, goal: 0.95 }, settings: { countBeats: 2 } }),
  }, async (page) => {
    await loadFile(page);
    await page.click('#playButton');
    await sleep(3500);
    assert.match(await text(page, '#status'), /1|2|Ronde/);
    await page.waitForFunction(() => document.querySelector('#rateOut').textContent === '95%', null, { timeout: 4000 });
    await sleep(6000);
    assert.equal(await text(page, '#rateOut'), '95%');
  });

  test('begin hier / einde hier en een stuk bewaren, ook na herladen', { state: song() }, async (page) => {
    await loadFile(page);
    const box = await page.locator('#overview').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + 10); // 10 s
    await page.click('#startHere');
    assert.match(await text(page, '#startTime'), /^0:(09,9|10,0|10,1)$/);
    assert.match(await text(page, '#endTime'), /^0:1[12],\d$/, 'einde schuift mee');
    await page.click('#startMinus');
    assert.match(await text(page, '#startTime'), /^0:(09,8|09,9|10,0)$/);
    await page.click('#saveSection');
    await page.fill('#ask input', 'Brug');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.sections .load');
    await page.click('#ratePresets [data-rate="0.75"]');
    await page.click('#masterButton');
    assert.match(await text(page, '.sections .best'), /75%/);
    await sleep(400);
    await page.reload();
    await page.waitForSelector('#player:not([hidden])');
    assert.match(await text(page, '#sections'), /Brug.*75%/);
    assert.equal(await text(page, '#rateOut'), '75%');
    await page.click('#playButton');
    await sleep(3500);
    assert((await heard(page, 'music')).length > 0, 'speelt na herladen');
  });

  test('greep verslepen verandert het begin', { state: song() }, async (page) => {
    await loadFile(page);
    const box = await page.locator('#zoom').boundingBox();
    // venster 0,8–5,2 s; begin op 2 s
    const x = (t) => box.x + ((t - 0.8) / 4.4) * box.width;
    await page.mouse.move(x(2), box.y + 38);
    await page.mouse.down();
    await page.mouse.move(x(2.5), box.y + 38, { steps: 5 });
    await page.mouse.move(x(3), box.y + 38, { steps: 5 });
    await page.mouse.up();
    assert.equal(await text(page, '#startTime'), '0:03,0');
  });


  test('YouTube: reclame valt vóór het aftellen, inzet leert zich in', { state: song(), yt: { lag: 400, adMs: 1500 } }, async (page) => {
    await page.fill('#ytLink', 'https://www.youtube.com/watch?v=abcdefghijk&t=3');
    await page.click('#chooser .primary');
    await page.waitForSelector('#player:not([hidden])');
    await page.click('#playButton');
    await sleep(1200);
    assert.equal((await heard(page, 'click')).length, 0, 'niet aftellen tijdens reclame');
    await sleep(24000);
    const starts = await page.evaluate(() => window.__yt.filter((e) => e.ev === 'audible' && !e.muted));
    const muted = await page.evaluate(() => window.__yt.filter((e) => e.ev === 'audible' && e.muted));
    assert.equal(muted.length, 1, 'één gedempte aanloop');
    assert(starts.length >= 4, `rondes: ${starts.length}`);
    for (const s of starts) near(s.pos, 2, 0.001, 'elke ronde vanaf het begin');
    const gaps = starts.slice(1).map((s, i) => s.t - starts[i].t);
    const pauses = await page.evaluate(() => window.__yt.filter((e) => e.ev === 'pause' && e.pos > 3).map((e) => e.pos));
    for (const p of pauses) near(p, 4, 0.12, 'stopt op het einde');
    const latency = await page.evaluate(() => JSON.parse(localStorage.getItem('gitaar-oefenen')).settings.ytLatency);
    near(latency, 400, 60, 'geleerde starttijd');
    near(gaps.at(-1), 4000 + 250, 120, 'laatste ronde: 2 s muziek + 2 s tikken');
  });

  test('YouTube: video blijft uit beeld en komt alleen tevoorschijn als hij op je wacht', { state: song({ source: { type: 'yt', videoId: 'abcdefghijk' } }), yt: { adMs: 5000 } }, async (page) => {
    await page.waitForSelector('#player:not([hidden])');
    const look = () => page.evaluate(() => {
      const v = document.querySelector('#video');
      const r = v.getBoundingClientRect();
      return { opacity: getComputedStyle(v).opacity, w: r.width, h: r.height, inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, inert: v.inert, deck: document.querySelector('.deck').getBoundingClientRect().top };
    });
    const hidden = await look();
    assert.equal(hidden.opacity, '0');
    assert(hidden.inert && hidden.inView && hidden.w >= 200 && hidden.h >= 200, 'speler bestaat nog, op ware grootte binnen het scherm');
    assert(hidden.deck < 80, 'video neemt geen plek in');
    await page.click('#playButton');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#video')).opacity === '1', null, { timeout: 5000 });
    assert.equal((await look()).inert, false, 'aan te tikken');
    await page.waitForFunction(() => document.querySelector('.count'), null, { timeout: 4000 });
    assert.equal((await look()).opacity, '0', 'weer weg zodra het aftellen begint');
    await page.click('#playButton');
    await page.click('#settingsButton');
    await page.click('#setVideo');
    await page.click('#settingsDialog .primary');
    assert.equal((await look()).opacity, '1', 'aan te zetten bij de instellingen');
  });

  test('stijl: eerste keer kiezen, blijft bewaard, later te wisselen', { state: song({}, { settings: { style: null } }) }, async (page) => {
    const bg = () => page.evaluate(() => [document.documentElement.dataset.style, getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), document.querySelector('meta[name=theme-color]').content].join());
    await page.waitForSelector('#styleDialog[open]');
    const seen = new Set();
    for (const s of ['lake', 'sunburst', 'fiesta']) {
      await page.click(`.style-card[data-style=${s}]`);
      assert.equal(await page.locator('.style-card[aria-pressed=true]').count(), 1);
      seen.add(await bg());
    }
    assert.equal(seen.size, 3);
    await page.click('#styleDialog .primary');
    await sleep(400);
    await page.reload();
    await page.waitForSelector('#chooser:not([hidden])');
    assert.match(await bg(), /^fiesta/);
    assert.equal(await page.locator('#styleDialog[open]').count(), 0, 'niet opnieuw vragen');
    await page.click('#settingsButton');
    assert.equal(await text(page, '#styleName'), 'Fiesta');
    await page.click('#styleButton');
    await page.click('.style-card[data-style=sunburst]');
    assert.match(await bg(), /^sunburst/);
  });

  test('YouTube die 0,85x weigert valt terug op vaste standen', { state: song({ source: { type: 'yt', videoId: 'abcdefghijk' } }), yt: { coarse: true } }, async (page) => {
    await page.waitForSelector('#player:not([hidden])');
    await page.click('#playButton');
    await sleep(3200);
    await page.click('#ratePresets [data-rate="0.5"]');
    await sleep(300);
    await page.click('#ratePlus'); // vraagt 0,55
    await sleep(1500);
    assert.equal(await text(page, '#rateOut'), '75%');
    await page.click('#rateMinus');
    await sleep(300);
    assert.equal(await text(page, '#rateOut'), '50%');
  });

  test('YouTube: stoppen in de video zelf stopt ook de app', { state: song({ source: { type: 'yt', videoId: 'abcdefghijk' }, loop: { start: 2, end: 30 } }) }, async (page) => {
    await page.waitForSelector('#player:not([hidden])');
    await page.click('#playButton');
    await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Ronde'), null, { timeout: 8000 });
    await sleep(1500);
    await page.evaluate(() => window.__player.pauseVideo());
    await sleep(100);
    assert.equal(await page.getAttribute('#playButton', 'aria-label'), 'Speel');
    await sleep(700);
    await page.evaluate(() => window.__player.playVideo());
    await sleep(600);
    assert.equal(await page.getAttribute('#listenButton', 'aria-pressed'), 'true');
  });

  test('YouTube: video die niet ingesloten mag worden geeft uitleg', { state: song(), yt: { error: 150 } }, async (page) => {
    await page.fill('#ytLink', 'https://youtu.be/abcdefghijk');
    await page.click('#chooser .primary');
    await page.waitForSelector('#chooserError:not([hidden])');
    assert.match(await text(page, '#chooserError'), /andere upload/);
  });

  test('link delen vanuit de YouTube-app', { query: '?title=Blackbird&text=https%3A%2F%2Fyoutu.be%2Fabcdefghijk%3Fsi%3Dx', state: song({ source: { type: 'yt', videoId: 'zzzzzzzzzzz' } }) }, async (page) => {
    await page.waitForSelector('#player:not([hidden])');
    assert.match(await text(page, '#songTabs [aria-current=true]'), /Blackbird/);
    assert.equal(await page.locator('#songTabs button').count(), 2, 'het oude nummer blijft als tabblad staan');
  });

  test('tabbladen: elk nummer houdt zijn eigen stuk, snelheid en trainer', { state: song({ sections: [{ id: 'x', name: 'Intro', start: 2, end: 4, bpm: 100, best: 0, history: [] }], activeSection: 'x' }, { trainer: { on: true, from: 0.5, step: 0.05, every: 5, goal: 1 } }) }, async (page) => {
    await loadFile(page);
    assert.equal(await page.isChecked('#trainerOn'), true, 'oude trainerinstelling blijft behouden');
    await page.click('#ratePresets [data-rate="0.75"]');
    await page.click('#newSong');
    await page.fill('#ask input', 'Blackbird');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#chooser:not([hidden])');
    await loadFile(page);
    assert.equal(await text(page, '#rateOut'), '100%');
    assert.equal(await page.isChecked('#trainerOn'), false);
    assert.equal(await page.locator('#sections li').count(), 0);
    await page.click('#songTabs button:first-child');
    await page.waitForSelector('#player:not([hidden])');
    assert.equal(await text(page, '#rateOut'), '75%');
    assert.equal(await page.isChecked('#trainerOn'), true);
    assert.match(await text(page, '#sections'), /Intro/);
    await page.click('#songTabs [aria-current=true]');
    assert.match(await text(page, '#songInfo'), /test\.wav/);
    await page.click('#renameSong');
    await page.fill('#ask input', 'Stairway');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#songTabs :text("Stairway")');
    assert.match(await text(page, '#songTabs'), /Stairway.*Blackbird/);
    // Wisselen tijdens het spelen stopt de muziek.
    await page.click('#playButton');
    await sleep(500);
    await page.click('#songTabs button:last-child');
    await page.waitForSelector('#player:not([hidden])');
    assert.equal(await page.getAttribute('#playButton', 'aria-label'), 'Speel');
  });

  test('tikgeluiden: kiesbaar, met voorbeeld, scherp op tijd', {}, async (page) => {
    await page.click('#settingsButton');
    for (const id of ['stokken', 'marimba', 'shaker', 'hout']) {
      await page.evaluate(() => { window.__rec.click.length = 0; });
      await page.click(`#setSound [data-value=${id}]`);
      await sleep(2300);
      const clicks = await heard(page, 'click');
      assert.equal(clicks.length, 4, `${id}: ${clicks.length} tikken`);
      near(clicks[3].t - clicks[1].t, 0.9, id === 'shaker' ? 0.012 : 0.004, id);
    }
  });

  test('telefoon uit en weer aan: nummers, stukken, tempo en bestand zijn er nog', { own: true }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitaar-'));
    const opts = { viewport: { width: 412, height: 780 }, hasTouch: true, isMobile: true };
    let ctx = await chromium.launchPersistentContext(dir, opts);
    let page = ctx.pages()[0];
    await page.goto(server.url);
    await page.click('.style-card[data-style=fiesta]');
    await page.click('#styleDialog .primary');
    await page.click('#newSong');
    await page.fill('#ask input', 'Blackbird');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#chooser:not([hidden])');
    await loadFile(page);
    await page.click('#endMinus');
    await page.click('#saveSection');
    await page.fill('#ask input', 'Couplet');
    await page.keyboard.press('Enter');
    await page.click('#ratePresets [data-rate="0.75"]');
    await page.click('#masterButton');
    // Hard afsluiten, zoals een lege accu: de app krijgt geen kans om nog iets op te slaan.
    // Chrome schrijft zelf om de paar seconden naar schijf, dus wat ouder is dan dat moet er nog zijn.
    await sleep(Number(process.env.WACHT ?? 7000));
    spawnSync('pkill', ['-9', '-f', dir]);
    await sleep(500);
    ctx = await chromium.launchPersistentContext(dir, opts);
    page = ctx.pages()[0];
    await page.goto(server.url);
    await page.waitForSelector('#player:not([hidden])');
    assert.equal(await page.getAttribute('html', 'data-style'), 'fiesta');
    assert.equal(await page.locator('#styleDialog[open]').count(), 0);
    assert.match(await text(page, '#songTabs'), /Stairway to Heaven.*Blackbird/);
    assert.match(await text(page, '#songTabs [aria-current=true]'), /Blackbird/);
    assert.match(await text(page, '#sections'), /Couplet.*75%/);
    assert.equal(await text(page, '#endTime'), '0:14,9');
    await page.click('#songTabs button:first-child');
    assert.equal(await page.locator('#sections li').count(), 5);
    await ctx.close();
    fs.rmSync(dir, { recursive: true });
  });

  test('tokkelen: aftelmaat, daarna het patroon, sneller na 4 maten', { state: song({}, { picking: { bpm: 200, ramp: true, rampEvery: 1, rampStep: 0, sound: true, pattern: 'knijpen', progression: 'dalend' } }) }, async (page) => {
    await page.click('.tabs a[href="#oefeningen"]');
    await page.click('#pickStart');
    await sleep(700);
    assert.match(await text(page, '#pickStart'), /Tel/);
    await sleep(1800);
    assert.equal(await text(page, '#pickStart'), 'Stop');
    assert.equal(await page.locator('#pickGrid .col.on').count(), 1);
    await page.click('#pickStart');
    await page.click('#pickDone');
    assert.match(await text(page, '#pickBest'), /200 bpm/);
  });

  test('tokkelen in traag tempo: kort aftellen', { state: song({}, { picking: { bpm: 40, sound: false, pattern: 'omhoog' } }) }, async (page) => {
    await page.click('.tabs a[href="#oefeningen"]');
    await page.click('#pickStart');
    await sleep(3600);
    assert.equal(await text(page, '#pickStart'), 'Stop');
    const clicks = await heard(page, 'click');
    for (let i = 1; i < 5; i++) near(clicks[i].t - clicks[i - 1].t, 0.375, 0.005, `tik ${i}`);
    near(clicks[5].t - clicks[4].t, 1.5, 0.005, 'daarna het echte tempo');
  });

  test('tokkelen in zesachtsten: aftellen op de achtsten', { state: song({}, { picking: { bpm: 60, sound: false, pattern: 'opneer' } }) }, async (page) => {
    await page.click('.tabs a[href="#oefeningen"]');
    await page.click('#pickStart');
    await sleep(3600);
    const clicks = await heard(page, 'click');
    for (let i = 1; i < 7; i++) near(clicks[i].t - clicks[i - 1].t, 1 / 3, 0.005, `tik ${i}`);
    near(clicks[7].t - clicks[6].t, 1, 0.005, 'daarna het echte tempo');
  });

  test('akkoordwissels: drie vlotte tikken vooraf', {}, async (page) => {
    await page.click('.tabs a[href="#oefeningen"]');
    await page.click('[data-pane="wissels"]');
    await page.click('#changeStart');
    await sleep(700);
    assert.match(await text(page, '#changeClock'), /^[23]$/);
    await sleep(1700);
    assert.match(await text(page, '#changeClock'), /^(1:00|0:59)$/);
    const clicks = await heard(page, 'click');
    assert.equal(clicks.length, 4);
    for (let i = 1; i < 4; i++) near(clicks[i].t - clicks[i - 1].t, 0.6, 0.005, `tik ${i}`);
  });

  test('metronoom loopt gelijkmatig', { state: song({}, { metronome: { bpm: 120, beats: 3, sub: 1 } }) }, async (page) => {
    await page.click('.tabs a[href="#gereedschap"]');
    await page.click('[data-pane="metronoom"]');
    await page.click('#metStart');
    await sleep(4000);
    const clicks = await heard(page, 'click');
    assert(clicks.length >= 7, `tikken: ${clicks.length}`);
    for (let i = 1; i < clicks.length; i++) near(clicks[i].t - clicks[i - 1].t, 0.5, 0.004, `tik ${i}`);
    await page.click('.tabs a[href="#voortgang"]');
    await page.waitForSelector('#progress .hero');
    assert.match(await text(page, '#progress'), /min/);
  });

  test('stemapparaat: toonherkenning op alle snaren', {}, async (page) => {
    const res = await page.evaluate(async () => {
      const { detectPitch, nearestString } = await import('./js/tools.js');
      const out = [];
      const sr = 48000;
      for (const [i, hz] of [82.41, 110, 146.83, 196, 246.94, 329.63].entries()) {
        for (const off of [-20, 0, 15]) {
          const f = hz * 2 ** (off / 1200);
          // Zwakke grondtoon en sterke boventonen, zoals een telefoonmicrofoon de lage E hoort.
          const buf = Float32Array.from({ length: 4096 }, (_, n) => {
            const p = (2 * Math.PI * f * n) / sr;
            return 0.03 * Math.sin(p) + 0.09 * Math.sin(2 * p + 1) + 0.06 * Math.sin(3 * p + 2) + 0.004 * (Math.random() - 0.5);
          });
          const got = detectPitch(buf, sr);
          out.push({ i, off, got, ...(got ? nearestString(got) : {}) });
        }
      }
      return { out, silence: detectPitch(new Float32Array(4096), sr) };
    });
    for (const r of res.out) {
      assert.equal(r.string, r.i, `snaar ${r.i} (${r.off} cent) herkend als ${r.string}, ${r.got} Hz`);
      near(r.cents, r.off, 2.5, `cent op snaar ${r.i}`);
    }
    assert.equal(res.silence, null);
  });

  test('stemapparaat start en stopt met de microfoon', {}, async (page) => {
    await page.click('.tabs a[href="#gereedschap"]');
    await page.click('#tuneStart');
    await sleep(1500);
    assert.equal(await text(page, '#tuneStart'), 'Zet microfoon uit', await text(page, '#tuneText'));
    await page.click('.tabs a[href="#nummer"]');
    await page.waitForSelector('#view-nummer:not([hidden])');
    assert.equal(await text(page, '#tuneStart'), 'Zet microfoon aan');
  });

  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await queue.shift()(); }));

  await browser.close();
  server.close();
  console.log(failed ? `\n${failed} test(s) mislukt` : '\nAlles goed');
  process.exit(failed ? 1 : 0);
})();
