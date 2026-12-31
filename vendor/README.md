# signalsmith-stretch 1.3.2

Time-stretching in een AudioWorklet, van Geraint Luff / Signalsmith Audio (MIT).
Bron: https://www.npmjs.com/package/signalsmith-stretch

`signalsmith-stretch.mjs` is op drie plekken aangepast (gemarkeerd met `PATCHED`):

1. `schedule()` gebruikt de opgegeven `output`-tijd om te bepalen welke geplande
   wijzigingen vervallen. In het origineel wist elke aanroep alles wat nog moest
   komen, waardoor een start én een stop vooruit plannen niet kon.
2. `schedule()` ruimt alleen segmenten op die echt voorbij zijn, niet segmenten
   die nog moeten beginnen.
3. Het lezen over de grens van twee aangrenzende buffers telt de positie goed door.

## Licentie (MIT)

Copyright (c) 2022 Geraint Luff / Signalsmith Audio Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in the
Software without restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies of the Software,
and to permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE
OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
