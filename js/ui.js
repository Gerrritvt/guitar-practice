// Kleine hulpjes voor de schermen.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null));
  return node;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.flat(Infinity).filter((c) => c != null));
  return node;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const pct = (r) => `${Math.round(r * 100)}%`;

/** 83.42 -> "1:23,4" */
export function fmtTime(t, tenths = true) {
  const total = tenths ? Math.round(t * 10) / 10 : Math.floor(t);
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${m}:${(tenths ? s.toFixed(1) : String(Math.floor(s))).padStart(tenths ? 4 : 2, '0').replace('.', ',')}`;
}

/** 4520 seconden -> "1 u 15 min" */
export function fmtDuration(sec) {
  const min = Math.round(sec / 60);
  if (sec > 0 && min === 0) return 'minder dan 1 min';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} u ${min % 60} min`;
}

/** Tik = één stap, vasthouden = blijven stappen. Scrollen over de knop telt niet als tik. */
export function holdRepeat(btn, fn, done) {
  let delay;
  let every;
  let held = false;
  const stop = () => {
    clearTimeout(delay);
    if (!every) return;
    clearInterval(every);
    every = null;
    done?.();
  };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    held = false;
    clearTimeout(delay);
    delay = setTimeout(() => { held = true; every = setInterval(fn, 70); }, 400);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', () => {
    if (!held) { fn(); done?.(); }
    held = false;
  });
}

/** Vul een <div class="stepper" data-label> met − waarde +. */
export function stepper(root, { get, set, step, min, max, format = String }) {
  const label = root.dataset.label;
  const minus = el('button', { type: 'button', class: 'step', 'aria-label': `${label} lager` }, '−');
  const plus = el('button', { type: 'button', class: 'step', 'aria-label': `${label} hoger` }, '+');
  const out = el('output', { class: 'num' });
  const render = () => {
    out.textContent = format(get());
    minus.disabled = get() <= min;
    plus.disabled = get() >= max;
  };
  const move = (dir) => {
    const v = clamp(Math.round((get() + dir * step) * 1000) / 1000, min, max);
    if (v !== get()) set(v);
    render();
  };
  holdRepeat(minus, () => move(-1));
  holdRepeat(plus, () => move(1));
  root.replaceChildren(minus, out, plus);
  render();
  return render;
}

/** Keuzerij: knoppen met data-value, precies één gekozen. */
export function choices(root, { get, set }) {
  const render = () => {
    for (const b of $$('button', root)) b.setAttribute('aria-pressed', String(b.dataset.value === String(get())));
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    set(b.dataset.value);
    render();
  });
  render();
  return render;
}

let toastTimer;
export function toast(message, ms = 3500) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/** Vraag om een korte tekst in een eigen venster. Geeft null bij annuleren. */
export function ask(title, value = '', ok = 'Bewaar') {
  const dlg = $('#ask');
  $('h2', dlg).textContent = title;
  const input = $('input', dlg);
  input.value = value;
  $('[value=ok]', dlg).textContent = ok;
  dlg.returnValue = '';
  dlg.showModal();
  input.select();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok' && input.value.trim() ? input.value.trim() : null);
    }, { once: true });
  });
}

export function confirmBox(title, text, ok) {
  const dlg = $('#confirm');
  $('h2', dlg).textContent = title;
  $('p', dlg).textContent = text;
  $('[value=ok]', dlg).textContent = ok;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

// Tik naast een venster sluit het.
document.addEventListener('click', (e) => {
  if (e.target instanceof HTMLDialogElement && e.target.open) {
    const r = e.target.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) e.target.close();
  }
});
