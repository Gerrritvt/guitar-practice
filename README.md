# Gitaar oefenen

Een webapp voor op je telefoon om nummers stuk voor stuk in te studeren.

## Wat kan het

- **Nummer**: kies een stuk, druk op play, hoor vier tikken en speel mee. Het stuk
  herhaalt vanzelf, met opnieuw aftellen. Vertragen verandert de toonhoogte niet.
  Bron: een YouTube-link of een eigen audiobestand. Van YouTube hoor je alleen het
  geluid; de video komt alleen in beeld als hij op je wacht (reclame, niet starten)
  of als je hem aanzet bij de instellingen.
- **Kort aftellen**: een tik duurt nooit langer dan 0,6 seconde. In een traag tempo
  vallen de tikken op de halve of kwart tel, met een hogere tik op de hele tellen.
- **Stukken** bewaren met een naam, het tempo dat al lukt, en overgangen oefenen.
- **Tempotrainer**: na een paar rondes vanzelf een stapje sneller.
- **Oefeningen**: tokkelpatronen en akkoordwissels in een minuut.
- **Gereedschap**: stemapparaat en metronoom.
- **Voortgang**: oefentijd per dag, tempo per stuk en scores.
- **Drie stijlen**: Lake Placid (licht), Sunburst (donker) en Fiesta (kleurrijk).

Alles wat je invoert staat alleen in de browser van je eigen telefoon. Wis je de
browsergegevens van de site, dan ben je het kwijt.

## Online zetten met GitHub Pages

1. *Settings → General → Danger Zone → Change visibility*: maak de repository openbaar
   (niet nodig met GitHub Pro).
2. *Settings → Pages → Build and deployment*: kies *Deploy from a branch*, de branch met
   deze code en de map `/ (root)`.
3. Open na een paar minuten het adres dat daar verschijnt in Chrome op Android en kies
   in het menu *Toevoegen aan startscherm*.

Na het installeren staat de app ook in het deelmenu van Android: deel een video vanuit
de YouTube-app en hij opent meteen hier.

## Code

Gewone HTML, CSS en JavaScript-modules, zonder bouwstap.

| Bestand | Wat |
|---|---|
| `js/looper.js` | aftellen, herhalen, tempotrainer |
| `js/sources.js` | YouTube-speler en bestandspeler |
| `js/audio.js` | tikken, snaarklank, metronoom, scherm aanhouden |
| `js/song.js`, `js/timeline.js` | scherm Nummer |
| `js/picking.js`, `js/changes.js`, `js/tools.js`, `js/progress.js` | overige schermen |
| `js/style.js`, `css/app.css` | de drie stijlen |
| `js/store.js` | opslag |
| `vendor/` | [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) (MIT), licht aangepast |

Lokaal draaien: `python3 -m http.server` en open `http://localhost:8000`.

Testen: `node tests/e2e.cjs` (vereist [Playwright](https://playwright.dev)). De tests nemen
het geluid van de app op en meten of tikken, inzet, herhaling en toonhoogte kloppen.
YouTube is daarin nagebootst.
