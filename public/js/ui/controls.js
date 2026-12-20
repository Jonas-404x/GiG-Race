/*
 * GiG-Race – Bedienelemente, die sich Einstellungen, Rennsetup und Lobby teilen:
 * Schalter (An/Aus), Auswahl mit Pfeilen und Schieberegler.
 * Jedes Element trägt data-path. bindControls() hält Anzeige und Werte zusammen, ohne die Seite neu aufzubauen.
 */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ICON = {
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>'
};
const FORMAT = new Map();

/** An/Aus */
export function toggle(path, label) {
  return `<button type="button" class="switch" role="switch" data-path="${path}" aria-checked="false" aria-label="${esc(label)}"><i><svg viewBox="0 0 12 12" aria-hidden="true"><path class="yes" d="m2.8 6.3 2.2 2.2 4.2-4.8"/><path class="no" d="m3.5 3.5 5 5m0-5-5 5"/></svg></i></button>`;
}
/** Auswahl aus einer kurzen Liste: options = [[wert, text], …] */
export function stepper(path, options, label) {
  return `<div class="step" role="group" aria-label="${esc(label)}" data-path="${path}" data-options="${esc(JSON.stringify(options))}">
    <button type="button" data-d="-1" aria-label="${esc(label)}: zurück">${ICON.left}</button>
    <span><output></output><em>${options.map(() => '<i></i>').join('')}</em></span>
    <button type="button" data-d="1" aria-label="${esc(label)}: weiter">${ICON.right}</button></div>`;
}
export function slider(path, min, max, step, format, label) {
  FORMAT.set(path, format);
  return `<div class="slider"><input type="range" data-path="${path}" min="${min}" max="${max}" step="${step}" aria-label="${esc(label)}"><output></output></div>`;
}
export function row(label, control, hint = '') {
  return `<div class="row-set"><div class="row-label">${label}${hint ? `<small>${hint}</small>` : ''}</div>${control}</div>`;
}

function paint(el, value) {
  if (el.matches('.switch')) el.setAttribute('aria-checked', String(!!value));
  else if (el.matches('.step')) {
    const opts = JSON.parse(el.dataset.options), at = opts.findIndex(([v]) => String(v) === String(value));
    const text = at < 0 ? 'Eigene' : opts[at][1], out = el.querySelector('output');
    if (out.textContent !== text) out.textContent = text;
    el.querySelectorAll('em i').forEach((p, i) => p.classList.toggle('on', i === at));
    const off = el.classList.contains('locked');
    el.querySelector('[data-d="-1"]').disabled = off || at === 0;
    el.querySelector('[data-d="1"]').disabled = off || at === opts.length - 1;
  } else if (el.matches('input[type=range]')) {
    if (+el.value !== +value) el.value = value;
    el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min || 1));
    const out = el.nextElementSibling, f = FORMAT.get(el.dataset.path);
    if (out) out.textContent = f ? f(+el.value) : el.value;
  }
}

/**
 * Ereignisse für alle Bedienelemente in root.
 * read(path) liefert den aktuellen Wert, write(path, wert, fertig) speichert ihn (fertig = false, solange am Regler gezogen wird).
 */
export function bindControls(root, { read, write, locked = false }) {
  const sync = () => root.querySelectorAll('[data-path]').forEach((el) => {
    el.classList.toggle('locked', locked);
    if ('disabled' in el) el.disabled = locked;
    paint(el, read(el.dataset.path));
  });
  const move = (el, d) => {
    const opts = JSON.parse(el.dataset.options);
    const at = opts.findIndex(([v]) => String(v) === String(read(el.dataset.path)));
    const next = at < 0 ? 0 : Math.max(0, Math.min(opts.length - 1, at + d));
    if (next === at) return;
    el.style.setProperty('--dir', d);
    const out = el.querySelector('output');
    out.classList.remove('slide'); void out.offsetWidth; out.classList.add('slide');
    write(el.dataset.path, opts[next][0], true); sync();
  };
  root.onclick = (e) => {
    if (locked) return;
    const sw = e.target.closest('.switch');
    if (sw) { write(sw.dataset.path, !read(sw.dataset.path), true); sync(); return; }
    const b = e.target.closest('.step [data-d]');
    if (b) move(b.closest('.step'), +b.dataset.d);
  };
  root.onkeydown = (e) => {
    const st = e.target.closest('.step');
    if (!st || locked || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); move(st, e.key === 'ArrowLeft' ? -1 : 1);
  };
  root.oninput = (e) => {
    if (!e.target.matches('input[type=range]')) return;
    write(e.target.dataset.path, +e.target.value, false); paint(e.target, +e.target.value);
  };
  root.onchange = (e) => { if (e.target.matches('input[type=range]')) { write(e.target.dataset.path, +e.target.value, true); sync(); } };
  sync();
  return sync;
}
