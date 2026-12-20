/*
 * GiG-Race – Lackierwerkstatt in der Garage: Lack, Design, Startnummer und Aufkleber.
 * Arbeitet direkt auf choice (Auto, Farben, Nummer, livery) und meldet jede Änderung über onChange.
 */
import { PAINT_PRESETS } from '../cars/specs.js';
import { DESIGNS, SPONSORS, SLOTS, NUMBER_STYLES, FINISHES, LIVERY_PACKS, liveryPackage, cleanLivery, drawLivery } from '../cars/livery.js';
import { escapeHtml } from '../game/hud.js';

const TABS = [['paint', 'Farben'], ['design', 'Muster'], ['number', 'Nummer'], ['stickers', 'Sponsoren']];
const WHEELS = { f: { x: 0.8, z: 1.3, r: 0.34 }, r: { x: 0.8, z: -1.35, r: 0.35 } };

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const swatches = (key, label, cur, stock) => {
  const list = [stock, ...PAINT_PRESETS.filter(c => !same(c, stock))].slice(0, 5);
  return `<div class="field"><span>${label}</span><div class="swatches" data-key="${key}">${list.map((c, i) =>
    `<button type="button" data-c="${c}" class="${same(c, cur) ? 'sel' : ''}${i ? '' : ' stock'}" style="background:${c}" aria-label="${i ? 'Farbe ' + c : 'Grundfarbe'}" aria-pressed="${same(c, cur)}"></button>`).join('')
  }<label title="Eigene Farbe" class="${list.some(c => same(c, cur)) ? '' : 'sel'}"><input type="color" value="${cur}" aria-label="${label}: eigene Farbe"></label></div></div>`;
};
const choices = (key, opts, cur, label) => `<div class="field"><span>${label}</span><div class="seg" role="group" aria-label="${label}" data-seg="${key}">${opts.map(o =>
  `<button type="button" data-v="${o.id}" aria-pressed="${o.id === cur}">${o.name}</button>`).join('')}</div></div>`;

/** Kleines Bild eines Designs: linke Wagenseite auf der aktuellen Lackfarbe */
function preview(canvas, paint, livery, number = 7) {
  const S = 768, strip = Math.round(S * 1.5 / 5.1), c = document.createElement('canvas'), g = canvas.getContext('2d');
  c.width = c.height = S;
  drawLivery(c.getContext('2d'), S, livery, { number, driver: 'FAHRER', wheels: WHEELS });
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.save(); g.scale(canvas.width / 384, canvas.height / 113);
  g.beginPath(); g.moveTo(6, 90); g.lineTo(6, 48); g.lineTo(90, 43); g.lineTo(125, 8);
  g.lineTo(235, 8); g.lineTo(276, 43); g.lineTo(365, 53); g.lineTo(378, 90); g.closePath(); g.clip();
  g.scale(384 / canvas.width, 113 / canvas.height);
  g.fillStyle = paint; g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(c, 0, 0, S, strip, 0, 0, canvas.width, canvas.height);
  g.restore(); g.save(); g.scale(canvas.width / 384, canvas.height / 113);
  g.fillStyle = '#111820';
  for (const x of [90, 290]) { g.beginPath(); g.arc(x, 89, 22, 0, Math.PI * 2); g.fill(); }
  g.fillRect(130, 16, 99, 23); g.restore();
}

export function renderLivery(root, { choice, spec, name, onChange }) {
  let mode = 'packs', tab = 'paint', slot = 'door';
  const L = choice.livery = cleanLivery(choice.livery), D = () => DESIGNS.find(d => d.id === L.design) || DESIGNS[0];
  const done = (redraw = true) => { choice.livery = L; choice.liveryReady = 1; onChange(); if (redraw) draw(); };
  const apply = pack => { const p = liveryPackage(pack); Object.assign(L, p.livery); Object.assign(choice, p, { livery: L }); done(); };

  const page = {
    paint: () => swatches('color', 'Wagenfarbe', choice.color, spec.defaultColor) + swatches('accent', 'Bremssättel und Zierteile', choice.accent, spec.defaultAccent)
      + choices('fin', FINISHES, L.fin, 'Lackart'),
    design: () => `<label class="field"><span>Muster</span><select data-pattern>${DESIGNS.map(d => `<option value="${d.id}"${d.id === L.design ? ' selected' : ''}>${d.name}</option>`).join('')}</select></label>`
      + (L.design === 'none' ? '' : swatches('a', 'Farbe 1', L.a || D().colors[0], D().colors[0]) + swatches('b', 'Farbe 2', L.b || D().colors[1], D().colors[1])),
    number: () => `<div class="field-pair"><label class="field"><span>Fahrername</span><input data-in="name" maxlength="16" autocomplete="off" value="${escapeHtml(name.get())}"></label>
      <label class="field"><span>Nummer</span><input data-in="number" type="number" min="0" max="999" value="${choice.number}"></label></div>`
      + choices('num', NUMBER_STYLES, L.num, 'Startnummer auf dem Auto')
      + choices('name', [{ id: 'nein', name: 'Ohne' }, { id: 'ja', name: 'Anzeigen' }], L.name ? 'ja' : 'nein', 'Fahrername auf der Tür'),
    stickers: () => choices('sponsors', [{ id: 'none', name: 'Keine' }, { id: 'few', name: 'Wenige' }, { id: 'many', name: 'Viele' }], Object.keys(L.st).length === 0 ? 'none' : Object.keys(L.st).length <= 3 ? 'few' : 'many', 'Sponsoren')
      + `<div class="sponsor-slots" role="group" aria-label="Platz ändern">${SLOTS.map(s => `<button type="button" data-place="${s.id}" aria-pressed="${slot === s.id}"><b>${s.name}</b><small>${escapeHtml(SPONSORS.find(p => p.id === L.st[s.id])?.name || (L.st[s.id]?.slice(2)) || 'Leer')}</small></button>`).join('')}</div>`
      + SLOTS.filter(s => s.id === slot).map(s => {
      const cur = L.st[s.id] || '', own = cur.startsWith('t:');
      return `<div class="slot"><label class="field"><span>${s.name}</span><select data-slot-id="${s.id}">${SPONSORS.map(p => `<option value="${p.id}"${p.id === cur ? ' selected' : ''}>${p.name}</option>`).join('')}<option value="t:"${own ? ' selected' : ''}>Eigener Text</option></select></label>${
        own ? `<input data-text="${s.id}" maxlength="14" autocomplete="off" aria-label="Text: ${s.name}" value="${escapeHtml(cur.slice(2))}">` : ''}</div>`;
    }).join('')
  };

  function draw() {
    const keep = root.querySelector('.lab-body')?.scrollTop || 0;
    const active = pack => choice.color === pack.color && choice.accent === pack.accent && choice.number === pack.number && JSON.stringify(L) === JSON.stringify(pack.livery);
    root.innerHTML = `<div class="lab-tabs lab-modes" role="group" aria-label="Design wählen"><button type="button" data-mode="packs" aria-pressed="${mode === 'packs'}">Fertige Designs</button><button type="button" data-mode="custom" aria-pressed="${mode === 'custom'}">Selbst anpassen</button></div>`
      + (mode === 'custom' ? `<div class="lab-tabs" role="group" aria-label="Bereich">${TABS.map(([k, l]) => `<button type="button" data-lab="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div>` : '')
      + `<div class="lab-body">${mode === 'packs' ? `<p class="lab-hint">Farben, Nummer und Sponsoren mit einem Klick.</p><div class="row-btn"><button type="button" class="soft" data-act="random">Zufall</button><button type="button" class="soft" data-act="bare">Ohne alles</button></div><div class="designs packages">${LIVERY_PACKS.map(p => `<button type="button" data-pack="${p.id}" aria-pressed="${active(p)}"><canvas width="384" height="113" aria-hidden="true"></canvas><span>${p.name}</span><small>Nr. ${p.number} · ${SPONSORS.find(s => s.id === p.livery.st.door).name}</small></button>`).join('')}</div>` : page[tab]()}</div>`;
    const body = root.querySelector('.lab-body'); body.scrollTop = keep;
    body.querySelectorAll('[data-pack]').forEach(b => { const p = LIVERY_PACKS.find(p => p.id === b.dataset.pack); preview(b.firstChild, p.color, p.livery, p.number); });
  }
  const setColor = (key, c, redraw) => { if (key === 'a' || key === 'b') L[key] = c; else choice[key] = c; done(redraw); };

  root.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.mode) { mode = d.mode; draw(); root.querySelector(`[data-mode="${mode}"]`).focus(); return; }
    if (d.place) { slot = d.place; draw(); root.querySelector(`[data-place="${slot}"]`).focus(); return; }
    if (d.pack) return apply(LIVERY_PACKS.find(p => p.id === d.pack));
    if (d.lab) { tab = d.lab; draw(); root.querySelector('.lab-body').scrollTop = 0; root.querySelector(`[data-lab="${tab}"]`).focus(); return; }
    if (d.c) setColor(b.parentElement.dataset.key, d.c, true);
    else if (d.v) {
      const k = b.parentElement.dataset.seg;
      if (k === 'sponsors') {
        const stock = factorySponsors(), previous = L.st; L.st = {};
        for (const id of (d.v === 'none' ? [] : d.v === 'few' ? ['door', 'hood', 'rear'] : SLOTS.map(s => s.id))) L.st[id] = previous[id] || stock[id];
      } else L[k] = k === 'name' ? d.v === 'ja' : d.v;
      done();
    }
    else if (d.act === 'random') apply(LIVERY_PACKS[Math.floor(Math.random() * LIVERY_PACKS.length)]);
    else if (d.act === 'bare') {
      // Farben bleiben gültig gespeichert, auch wenn die Cloud Zusatzmerker entfernt.
      Object.assign(L, cleanLivery({ a: choice.color, b: choice.accent })); done();
    }
  };
  function factorySponsors() { return LIVERY_PACKS.find(p => p.livery.design === L.design)?.livery.st || LIVERY_PACKS[0].livery.st; }
  root.oninput = (e) => {
    const t = e.target;
    if (t.type === 'color') setColor(t.closest('[data-key]').dataset.key, t.value, false);
    else if (t.dataset.in === 'number') { choice.number = Math.max(0, Math.min(999, parseInt(t.value, 10) || 0)); done(false); }
    else if (t.dataset.text) {
      const v = t.value.trim();
      if (v) L.st[t.dataset.text] = 't:' + v; else delete L.st[t.dataset.text];
      Object.assign(L, cleanLivery(L)); done(false);
    }
    else if (t.dataset.in === 'name') { name.set(t.value.trim().slice(0, 16)); if (L.name) done(false); }
  };
  root.onchange = (e) => {
    const t = e.target;
    if (t.type === 'color') return draw();
    if (t.hasAttribute('data-pattern')) { L.design = t.value; L.a = L.b = ''; done(); }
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
