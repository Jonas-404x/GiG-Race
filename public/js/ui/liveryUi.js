/*
 * GiG-Race – Lackierwerkstatt in der Garage: Lack, Design, Startnummer und Aufkleber.
 * Arbeitet direkt auf choice (Auto, Farben, Nummer, livery) und meldet jede Änderung über onChange.
 */
import { PAINT_PRESETS } from '../cars/specs.js';
import { DESIGNS, SPONSORS, SLOTS, NUMBER_STYLES, FINISHES, cleanLivery, drawLivery } from '../cars/livery.js';
import { escapeHtml } from '../game/hud.js';

const TABS = [['paint', 'Lack'], ['design', 'Design'], ['number', 'Nummer'], ['stickers', 'Aufkleber']];
const WHEELS = { f: { x: 0.8, z: 1.3, r: 0.34 }, r: { x: 0.8, z: -1.35, r: 0.35 } };
let tab = 'paint';

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const swatches = (key, label, cur, stock, short = false) => {
  const list = [stock, ...PAINT_PRESETS.filter(c => !same(c, stock))].slice(0, short ? 11 : 23);
  return `<div class="field"><span>${label}</span><div class="swatches" data-key="${key}">${list.map((c, i) =>
    `<button type="button" data-c="${c}" class="${same(c, cur) ? 'sel' : ''}${i ? '' : ' stock'}" style="background:${c}" aria-label="${i ? 'Farbe ' + c : 'Grundfarbe'}" aria-pressed="${same(c, cur)}"></button>`).join('')
  }<label title="Eigene Farbe" class="${list.some(c => same(c, cur)) ? '' : 'sel'}"><input type="color" value="${cur}" aria-label="${label}: eigene Farbe"></label></div></div>`;
};
const choices = (key, opts, cur, label) => `<div class="field"><span>${label}</span><div class="seg" role="group" aria-label="${label}" data-seg="${key}">${opts.map(o =>
  `<button type="button" data-v="${o.id}" aria-pressed="${o.id === cur}">${o.name}</button>`).join('')}</div></div>`;

/** Kleines Bild eines Designs: linke Wagenseite auf der aktuellen Lackfarbe */
function preview(canvas, paint, livery) {
  const S = 256, strip = Math.round(S * 1.5 / 5.1), c = document.createElement('canvas'), g = canvas.getContext('2d');
  c.width = c.height = S;
  drawLivery(c.getContext('2d'), S, { ...livery, num: 'none', name: false, st: {} }, { number: 0, driver: '', wheels: WHEELS });
  g.fillStyle = paint; g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(c, 0, 0, S, strip, 0, 0, canvas.width, canvas.height);
}

export function renderLivery(root, { choice, spec, name, onChange }) {
  const L = choice.livery = cleanLivery(choice.livery), D = () => DESIGNS.find(d => d.id === L.design) || DESIGNS[0];
  const done = (redraw = true) => { choice.livery = L; onChange(); if (redraw) draw(); };

  const page = {
    paint: () => swatches('color', 'Wagenfarbe', choice.color, spec.defaultColor) + swatches('accent', 'Bremssättel und Zierteile', choice.accent, spec.defaultAccent, true)
      + choices('fin', FINISHES, L.fin, 'Lackart'),
    design: () => `<div class="designs">${DESIGNS.map(d => `<button type="button" data-design="${d.id}" aria-pressed="${d.id === L.design}"><canvas width="128" height="38"></canvas><span>${d.name}</span></button>`).join('')}</div>`
      + (L.design === 'none' ? '' : swatches('a', 'Farbe 1', L.a || D().colors[0], D().colors[0], true) + swatches('b', 'Farbe 2', L.b || D().colors[1], D().colors[1], true)),
    number: () => `<div class="field-pair"><label class="field"><span>Fahrername</span><input data-in="name" maxlength="16" autocomplete="off" value="${escapeHtml(name.get())}"></label>
      <label class="field"><span>Nummer</span><input data-in="number" type="number" min="0" max="999" value="${choice.number}"></label></div>`
      + choices('num', NUMBER_STYLES, L.num, 'Startnummer auf dem Auto')
      + choices('name', [{ id: 'nein', name: 'Ohne' }, { id: 'ja', name: 'Anzeigen' }], L.name ? 'ja' : 'nein', 'Fahrername auf der Tür'),
    stickers: () => SLOTS.map(s => {
      const cur = L.st[s.id] || '', own = cur.startsWith('t:');
      return `<div class="slot"><label class="field"><span>${s.name}</span><select data-slot-id="${s.id}">${SPONSORS.map(p => `<option value="${p.id}"${p.id === cur ? ' selected' : ''}>${p.name}</option>`).join('')}<option value="t:"${own ? ' selected' : ''}>Eigener Text</option></select></label>${
        own ? `<input data-text="${s.id}" maxlength="14" autocomplete="off" aria-label="Text: ${s.name}" value="${escapeHtml(cur.slice(2))}">` : ''}</div>`;
    }).join('') + `<div class="row-btn"><button type="button" class="soft" data-act="fill">Alle Plätze füllen</button><button type="button" class="soft" data-act="clear"${Object.keys(L.st).length ? '' : ' disabled'}>Alle entfernen</button></div>`
  };

  function draw() {
    const keep = root.querySelector('.lab-body')?.scrollTop || 0;
    root.innerHTML = `<div class="lab-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-lab="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}</div><div class="lab-body">${page[tab]()}</div>`;
    const body = root.querySelector('.lab-body'); body.scrollTop = keep;
    body.querySelectorAll('[data-design]').forEach(b => preview(b.firstChild, choice.color, { ...L, design: b.dataset.design, ...(b.dataset.design === L.design ? {} : { a: '', b: '' }) }));
  }
  const setColor = (key, c, redraw) => { if (key === 'a' || key === 'b') L[key] = c; else choice[key] = c; done(redraw); };

  root.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.lab) { tab = d.lab; draw(); root.querySelector('.lab-body').scrollTop = 0; root.querySelector(`[data-lab="${tab}"]`).focus(); return; }
    if (d.c) setColor(b.parentElement.dataset.key, d.c, true);
    else if (d.design) { if (d.design !== L.design) { L.design = d.design; L.a = L.b = ''; done(); } }
    else if (d.v) { const k = b.parentElement.dataset.seg; L[k] = k === 'name' ? d.v === 'ja' : d.v; done(); }
    else if (d.act === 'clear') { L.st = {}; done(); }
    else if (d.act === 'fill') {
      const ids = SPONSORS.filter(s => s.id).map(s => s.id).sort(() => Math.random() - 0.5);
      SLOTS.forEach((s, i) => { L.st[s.id] = ids[i % ids.length]; }); done();
    }
  };
  root.oninput = (e) => {
    const t = e.target;
    if (t.type === 'color') setColor(t.closest('[data-key]').dataset.key, t.value, false);
    else if (t.dataset.in === 'name') { name.set(t.value.trim().slice(0, 16)); if (L.name) done(false); }
  };
  root.onchange = (e) => {
    const t = e.target;
    if (t.type === 'color') return draw();
    if (t.dataset.in === 'number') { choice.number = Math.max(0, Math.min(999, parseInt(t.value, 10) || 0)); done(); }
    if (t.dataset.slotId) {
      const id = t.dataset.slotId;
      if (t.value === 't:') L.st[id] = 't:TEXT'; else if (t.value) L.st[id] = t.value; else delete L.st[id];
      done();
      if (t.value === 't:') root.querySelector(`[data-text="${id}"]`)?.select();
    }
    if (t.dataset.text) { const v = t.value.trim(); if (v) L.st[t.dataset.text] = 't:' + v; else delete L.st[t.dataset.text]; Object.assign(L, cleanLivery(L)); done(); }
  };
  draw();
}

/** Zufälliges Design für KI-Fahrer */
export function randomLivery() {
  const any = (l) => l[Math.floor(Math.random() * l.length)], st = {};
  const ids = SPONSORS.filter(s => s.id).map(s => s.id).sort(() => Math.random() - 0.5);
  for (const s of ['door', 'sill', 'hood', 'rear']) if (Math.random() < 0.7) st[s] = ids.pop();
  return cleanLivery({ design: any(DESIGNS.slice(1)).id, num: any(['plate', 'dark', 'plate', 'outline']), fin: any(['gloss', 'gloss', 'metallic', 'satin', 'matt']), name: false, st });
}
