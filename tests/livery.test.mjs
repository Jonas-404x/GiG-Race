import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { CARS, getCar } from '../public/js/cars/specs.js';
import { renderLivery } from '../public/js/ui/liveryUi.js';
import { DESIGNS, SPONSORS, SLOTS, NUMBER_STYLES, DEFAULT_LIVERY,
  LIVERY_PACKS, liveryPackage, factoryLivery, migrateLivery,
  cleanLivery, drawLivery, acquireLivery, wrapPaint } from '../public/js/cars/livery.js';

test('Fertige Pakete und jedes Werksdesign haben gültige Nummern und Sponsoren', () => {
  assert.equal(LIVERY_PACKS.length, 8);
  const looks = new Set();
  for (const spec of CARS) {
    const p = factoryLivery(spec);
    assert.deepEqual(cleanLivery(p.livery), p.livery);
    assert.notEqual(p.livery.design, 'none'); assert.notEqual(p.livery.num, 'none');
    assert.ok(Object.keys(p.livery.st).length >= 1);
    if (spec.category !== 'GT3') assert.ok(Object.keys(p.livery.st).length <= 3);
    assert.ok(!looks.has(JSON.stringify(p))); looks.add(JSON.stringify(p));
  }
  for (const pack of LIVERY_PACKS) {
    const p = liveryPackage(pack), g = context();
    drawLivery(g, 512, p.livery, { number: p.number });
    assert.ok(g.calls.some(c => c.method === 'fillText' && c.args[0] === String(p.number)));
    assert.ok(g.calls.some(c => c.method === 'fillText' && c.args[0] === SPONSORS.find(s => s.id === p.livery.st.door).name));
    p.livery.st.door = 't:TEST'; assert.notEqual(pack.livery.st.door, 't:TEST');
  }
});

test('Migration ist einmalig und schützt alle bewussten Einstellungen', () => {
  const spec = getCar('porsche992');
  const old = { car: spec.id, color: spec.defaultColor, accent: spec.defaultAccent, number: 7, livery: cleanLivery() };
  migrateLivery(old, spec, spec, 7);
  assert.equal(old.liveryReady, 1); assert.notEqual(old.livery.design, 'none'); assert.equal(old.number, 7);
  old.livery = cleanLivery();
  const saved = JSON.parse(JSON.stringify(old));
  migrateLivery(saved, spec, spec, 7); assert.deepEqual(saved, old);
  for (const change of [{ color: '#123456' }, { accent: '#654321' }, { number: 87 },
    ...[{ design: 'center' }, { a: '#abcdef' }, { num: 'plain' }, { name: true }, { fin: 'matt' }, { st: { door: 't:TEST' } }].map(livery => ({ livery }))]) {
    const c = { car: spec.id, color: spec.defaultColor, accent: spec.defaultAccent, number: 7, ...change };
    const before = structuredClone(c); migrateLivery(c, spec, spec, 7);
    assert.deepEqual(c, { ...before, liveryReady: 1 });
  }
});

test('Kontostand ersetzt lokale Merker; leere Altstände und gespeicherte Autos werden migriert', () => {
  const source = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  const prepare = source.slice(source.indexOf('function prepareLiveries()'), source.indexOf('function load()'));
  const useSave = source.slice(source.indexOf('function useSave(d)'), source.indexOf('function mergeRecords(d)'));
  const defaults = { choice: [{ car: 'porsche992', color: '#c8ccd0', accent: '#d21f26', number: 7 }, { car: 'm4gt3', color: '#1b3f8f', accent: '#d21f26', number: 21 }] };
  const cfg = { choice: defaults.choice.map(c => ({ ...c, liveryReady: 1 })), paints: {}, race: {}, view: {}, sound: {}, assists: {} };
  const ctx = vm.createContext({ cfg, defaults, CARS, getCar, migrateLivery, TRACKS: [{ id: 'test' }] });
  vm.runInContext(prepare + useSave, ctx);
  ctx.data = { choice: defaults.choice.map(c => ({ ...c, livery: cleanLivery() })), paints: { r34: { color: getCar('r34').defaultColor, accent: getCar('r34').defaultAccent } } };
  vm.runInContext('useSave(data)', ctx);
  assert.notEqual(cfg.choice[0].livery.design, 'none'); assert.notEqual(cfg.paints.r34.livery.design, 'none');
  ctx.data = { choice: [{ ...defaults.choice[0], liveryReady: 1, livery: cleanLivery() }] };
  vm.runInContext('useSave(data)', ctx); assert.deepEqual(cfg.choice[0].livery, DEFAULT_LIVERY);
  const snapshot = source.slice(source.indexOf('const snapshot ='), source.indexOf('function useSave(d)'));
  vm.runInContext(snapshot + '; globalThis.saved = snapshot()', ctx);
  assert.equal(ctx.saved.choice[0].liveryReady, 1); assert.equal(ctx.saved.paints.r34.liveryReady, 1);
  let switchCar;
  ctx.$ = () => ({ addEventListener(event, fn) { switchCar = fn; } });
  ctx.app = { garageSlot: 0 }; ctx.save = () => {}; ctx.renderGarage = () => {};
  const start = source.indexOf("$('#car-list').addEventListener('click'");
  vm.runInContext(source.slice(start, source.indexOf('function leaveGarage()', start)), ctx);
  const select = car => switchCar({ target: { closest() { return { dataset: { car } }; } } });
  select('amg'); assert.equal(cfg.choice[0].number, factoryLivery(getCar('amg')).number);
  select('porsche992'); assert.deepEqual(cfg.choice[0].livery, DEFAULT_LIVERY); assert.equal(cfg.choice[0].liveryReady, 1);
});

test('Editor setzt Gesamtpakete sofort, merkt Ohne und bearbeitet einzelne Sponsorplätze', () => {
  const node = { scrollTop: 0, focus() {}, querySelectorAll() { return []; } };
  const root = { innerHTML: '', querySelector() { return node; } };
  const choice = { car: 'porsche992', ...factoryLivery(getCar('porsche992')) };
  let changes = 0;
  renderLivery(root, { choice, spec: getCar(choice.car), name: { get: () => 'Fahrer', set() {} }, onChange() { changes++; } });
  assert.match(root.innerHTML, /Fertige Designs/); assert.equal((root.innerHTML.match(/data-pack=/g) || []).length, 8);
  const click = (dataset, seg) => root.onclick({ target: { closest() { return { dataset, parentElement: { dataset: { seg } } }; } } });
  click({ pack: 'coast' }); assert.equal(choice.number, 44); assert.equal(choice.color, LIVERY_PACKS[3].color); assert.equal(changes, 1);
  click({ act: 'bare' }); assert.deepEqual(choice.livery, { ...DEFAULT_LIVERY, a: choice.color, b: choice.accent }); assert.equal(choice.liveryReady, 1);
  const cloud = { ...choice, livery: cleanLivery(choice.livery) }; delete cloud.liveryReady;
  migrateLivery(cloud, getCar(choice.car)); assert.equal(cloud.livery.design, 'none');
  click({ mode: 'custom' }); click({ lab: 'stickers' });
  click({ v: 'few' }, 'sponsors'); assert.equal(Object.keys(choice.livery.st).length, 3);
  click({ place: 'hood' }); assert.equal((root.innerHTML.match(/data-slot-id=/g) || []).length, 1);
  root.onchange({ target: { dataset: { slotId: 'hood' }, value: 'elqet', hasAttribute: () => false } });
  assert.equal(choice.livery.st.hood, 'elqet');
  root.oninput({ target: { dataset: { in: 'number' }, value: '82' } }); assert.equal(choice.number, 82);
  root.oninput({ target: { dataset: { text: 'hood' }, value: 'Team' } }); assert.equal(choice.livery.st.hood, 't:TEAM');
  click({ v: 'many' }, 'sponsors'); assert.equal(Object.keys(choice.livery.st).length, 7); assert.equal(choice.livery.st.hood, 't:TEAM');
  click({ v: 'none' }, 'sponsors'); assert.deepEqual(choice.livery.st, {});
  const count = changes; click({ act: 'random' }); assert.equal(changes, count + 1); assert.notEqual(choice.livery.design, 'none');
});

/* Aufzeichnender Canvas ohne DOM: unbekannte Methoden sind absichtlich Fehler.
   Die Matrix hilft, echte Leserichtung und Platzierung unabhängig zu prüfen. */
function context() {
  let matrix = [1, 0, 0, 1, 0, 0];
  const stack = [], calls = [];
  const record = (method, args) => {
    for (const n of args) if (typeof n === 'number') assert.ok(Number.isFinite(n), method);
    calls.push({ method, args, matrix: [...matrix] });
  };
  const multiply = ([a, b, c, d, e, f]) => {
    const [A, B, C, D, E, F] = matrix;
    matrix = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  };
  const g = {
    calls, get depth() { return stack.length; },
    save() { record('save', []); stack.push([...matrix]); },
    restore() { assert.ok(stack.length, 'restore ohne save'); matrix = stack.pop(); record('restore', []); },
    setTransform(...m) { matrix = m; record('setTransform', m); },
    translate(x, y) { multiply([1, 0, 0, 1, x, y]); record('translate', [x, y]); },
    scale(x, y) { multiply([x, 0, 0, y, 0, 0]); record('scale', [x, y]); },
    rotate(a) { multiply([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); record('rotate', [a]); },
    measureText(s) { return { width: s.length * 62 }; }
  };
  for (const method of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'bezierCurveTo', 'arc',
    'rect', 'clip', 'fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText']) {
    g[method] = (...args) => record(method, args);
  }
  return g;
}
const wheels = { f: { x: 0.87, z: 1.55, r: 0.36 }, r: { x: 0.86, z: -1.34, r: 0.38 } };
const opts = { number: 87, driver: 'M. KÜHN', wheels };

test('Standard ist vollständig leer, jede Bereinigung liefert frische Objekte', () => {
  assert.deepEqual(DEFAULT_LIVERY, { design: 'none', a: '', b: '', num: 'none', name: false, fin: 'gloss', st: {} });
  for (const input of [undefined, null, false, 1, NaN, 'center', [], Symbol(), () => {}, /x/]) {
    const l = cleanLivery(input);
    assert.deepEqual(l, DEFAULT_LIVERY);
    assert.notEqual(l, DEFAULT_LIVERY); assert.notEqual(l.st, DEFAULT_LIVERY.st);
  }
  const first = cleanLivery(); first.st.door = 't:TEST';
  assert.deepEqual(cleanLivery(), DEFAULT_LIVERY);
  const g = context(); drawLivery(g, 512, DEFAULT_LIVERY, opts);
  assert.equal(g.calls.filter(c => ['fill', 'fillRect', 'fillText', 'stroke', 'strokeText'].includes(c.method)).length, 0);
  assert.equal(g.depth, 0);
  assert.equal(acquireLivery({}, DEFAULT_LIVERY, opts), null); // funktioniert ohne document
});

test('IDs, Anzahl, Farben und Plätze entsprechen dem Vertrag', () => {
  for (const list of [DESIGNS, SPONSORS, SLOTS, NUMBER_STYLES]) {
    assert.equal(new Set(list.map(x => x.id)).size, list.length);
    for (const entry of list) assert.equal(typeof entry.name, 'string');
  }
  assert.equal(DESIGNS.length, 15); assert.equal(SPONSORS.length, 17);
  assert.deepEqual(SPONSORS[0], { id: '', name: 'Leer' });
  assert.deepEqual(SLOTS.map(x => x.id), ['door', 'front', 'rear', 'sill', 'hood', 'roof', 'tail']);
  assert.deepEqual(NUMBER_STYLES.map(x => x.id), ['none', 'plate', 'dark', 'plain', 'outline']);
  for (const d of DESIGNS) { assert.equal(d.colors.length, 2); d.colors.forEach(c => assert.match(c, /^#[0-9a-f]{6}$/i)); }
});

test('Bereinigung verwirft Müll, Fremdschlüssel, Prototypen und Getter', () => {
  const dirty = JSON.parse('{"design":"__proto__","num":"constructor","name":"true","a":"#fff","b":"red","extra":1,"__proto__":{"polluted":true},"st":{"__proto__":"t:HACK","constructor":"t:HACK","door":"constructor","roof":"t: äöü abc<>_🚗 123 .-&! sehr lang"}}');
  const l = cleanLivery(dirty);
  assert.deepEqual(l, { ...DEFAULT_LIVERY, st: { roof: 't:ÄÖÜ ABC 123 .-' } });
  assert.equal({}.polluted, undefined);
  const evil = Object.create({ design: 'center', st: { door: SPONSORS[1].id } });
  Object.defineProperty(evil, 'num', { get() { throw Error('Getter ausgeführt'); } });
  assert.deepEqual(cleanLivery(evil), DEFAULT_LIVERY);
  const st = Object.create({ door: SPONSORS[1].id });
  Object.defineProperty(st, 'roof', { get() { throw Error('Getter ausgeführt'); } });
  assert.deepEqual(cleanLivery({ st }), DEFAULT_LIVERY);
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  assert.deepEqual(cleanLivery(revoked.proxy), DEFAULT_LIVERY);
  assert.deepEqual(cleanLivery({ a: '#ABCDEF', b: '#001122', design: 'center', num: 'outline', name: true, fin: 'gloss', st: { door: SPONSORS[1].id, front: 't:!!!', sill: 't:🚗' } }),
    { a: '#abcdef', b: '#001122', design: 'center', num: 'outline', name: true, fin: 'gloss', st: { door: SPONSORS[1].id, front: 't:!!!' } });
  assert.deepEqual(cleanLivery(cleanLivery(dirty)), l);
});

test('Alle Designs, Logos, Plätze und Nummernstile zeichnen deterministisch und balanciert', () => {
  for (const d of DESIGNS) for (const size of [512, 2048]) {
    const a = context(), b = context();
    drawLivery(a, size, { design: d.id }, opts); drawLivery(b, size, { design: d.id }, opts);
    assert.equal(a.depth, 0, d.id); assert.deepEqual(a.calls, b.calls, d.id);
    if (d.id !== 'none') assert.ok(a.calls.some(c => c.method === 'fill' || c.method === 'stroke' || c.method === 'fillRect'), d.id);
  }
  for (const sponsor of [...SPONSORS.slice(1), { id: 't:TEAM ÄÖÜ 123!' }]) for (const slot of SLOTS) {
    const g = context(); drawLivery(g, 512, { st: { [slot.id]: sponsor.id } }, opts);
    assert.equal(g.depth, 0, sponsor.id + '/' + slot.id);
    assert.ok(g.calls.some(c => c.method === 'fillText'), sponsor.id);
  }
  for (const style of NUMBER_STYLES) {
    const g = context(); drawLivery(g, 512, { num: style.id, name: true }, opts);
    assert.equal(g.depth, 0);
    assert.equal(g.calls.filter(c => c.method === 'fillText' && c.args[0] === '87').length, style.id === 'none' ? 0 : 3);
  }
});

test('Schrift bleibt aufrecht, Türfeld zwischen Rädern und Kotflügellogos oberhalb', () => {
  const g = context(), d = (wheels.f.z + wheels.r.z) / 2;
  drawLivery(g, 2048, { num: 'plate', name: true, fin: 'gloss', st: Object.fromEntries(SLOTS.map(s => [s.id, 't:TEST'])) }, opts);
  const words = g.calls.filter(c => c.method === 'fillText');
  for (const c of words) {
    const [a, b, cc, dd] = c.matrix;
    assert.ok(a * dd - b * cc > 0, 'keine gespiegelte Schrift');
  }
  const nums = words.filter(c => c.args[0] === '87');
  assert.ok(nums[0].matrix[0] > 0 && nums[1].matrix[0] > 0, 'beide Seiten nach rechts lesbar');
  assert.ok(nums[2].matrix[1] < 0 && nums[2].matrix[2] > 0, 'Haube von vorn lesbar');
  const p = 2048 * (1 - 0.008) / 5.1;
  assert.ok(Math.abs((1024 - nums[0].matrix[4]) / p - d) < 1e-10);
  const clips = g.calls.filter(c => c.method === 'rect' && c.args[0] < 0);
  // Lokale Textboxen in den Seitenstreifen zurück in Modellmeter umrechnen.
  for (const c of clips) {
    const [a, , , dd, e, f] = c.matrix;
    if (dd <= 0 || f >= 2048 * 3 / 5.1) continue;
    const row = f >= 2048 * 1.5 / 5.1 ? 1 : 0;
    const sy = 2048 * (1.5 / 5.1 - 0.008) / 1.5;
    const z = (e - 1024) / (row ? p : -p), y = ((row + 1) * 2048 * 1.5 / 5.1 - 2048 * 0.004 - f) / sy;
    const w = Math.abs(a * c.args[2] / p), h = dd * c.args[3] / sy;
    for (const wheel of Object.values(wheels)) {
      assert.ok(z + w / 2 < wheel.z - wheel.r || z - w / 2 > wheel.z + wheel.r || y - h / 2 > wheel.r * 2,
        'Beschriftungsfeld berührt keinen Radausschnitt');
    }
  }
});

test('Texturcache teilt Inhalte, zählt Referenzen und hält maximal drei freie Texturen', () => {
  const previous = globalThis.document, made = [];
  globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); return { getContext: () => context() }; } };
  class CanvasTexture { constructor(image) { this.image = image; this.disposed = 0; made.push(this); } dispose() { this.disposed++; } }
  const THREE = { CanvasTexture, SRGBColorSpace: 'srgb', LinearMipmapLinearFilter: 'mipmap' };
  try {
    const a = acquireLivery(THREE, { design: 'center' }, opts, 512);
    const b = acquireLivery(THREE, { design: 'center', a: DESIGNS[1].colors[0] }, opts, 512);
    assert.equal(a.texture, b.texture);
    assert.equal(a.texture.image.width, 512); assert.equal(a.texture.colorSpace, 'srgb');
    assert.equal(a.texture.generateMipmaps, true); assert.equal(a.texture.minFilter, 'mipmap'); assert.equal(a.texture.anisotropy, 8);
    a.release(); a.release();
    for (const d of DESIGNS.slice(2)) acquireLivery(THREE, { design: d.id }, opts, 512).release();
    assert.equal(a.texture.disposed, 0, 'aktive Textur erhalten');
    assert.equal(made.filter(t => !t.disposed).length, 4);
    b.release(); assert.equal(made.filter(t => !t.disposed).length, 3);
    for (const t of made) assert.ok(t.disposed <= 1);
    const c = acquireLivery(THREE, { design: 'center', num: 'plain' }, { ...opts, number: 12 }, 512);
    const e = acquireLivery(THREE, { design: 'center', num: 'plain' }, { ...opts, number: 13 }, 512);
    assert.notEqual(c.texture, e.texture); c.release(); e.release();
  } finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
});

test('Shader erweitert alle drei Lackmaterialien ohne aOff und erhält vorhandene Hooks', () => {
  for (const type of ['MeshPhysicalMaterial', 'MeshStandardMaterial', 'MeshLambertMaterial']) {
    let called = 0;
    const m = { type, onBeforeCompile() { called++; }, customProgramCacheKey: () => 'existing' };
    const u = { uLiv: { value: {} }, uLivOn: { value: 0 } };
    wrapPaint(m, u, { x: 1, y: 2, z: 3 });
    const s = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
    m.onBeforeCompile(s);
    assert.equal(called, 1); assert.equal(s.uniforms.uLiv, u.uLiv); assert.equal(s.uniforms.uLivOn, u.uLivOn);
    assert.deepEqual(s.uniforms.uLivOffset.value, { x: 1, y: 2, z: 3 });
    assert.doesNotMatch(s.vertexShader, /aOff/); assert.match(s.vertexShader, /position \+ uLivOffset/);
    assert.equal((s.fragmentShader.match(/textureGrad\(/g) || []).length, 2);
    assert.match(s.fragmentShader, /clamp\(uLivOn/); assert.match(m.customProgramCacheKey(), /^existing\|gig-gt3/);
    assert.equal(m.needsUpdate, true);
  }
});
