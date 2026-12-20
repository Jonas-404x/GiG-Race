/* GT3-Folien: ein Atlas mit linker Seite, rechter Seite und Draufsicht.
   Alle Maße in Metern, durchsichtige Stellen zeigen den Lack. Kein DOM beim Import. */
const LEN = 5.1, HIGH = 1.5, WIDE = 2.1, PAD = 0.004;
const FONT = '"IBM Plex Sans", Arial, sans-serif';
export const DESIGNS = [
  ['none', 'Ohne', '#ffffff', '#111820'],
  ['center', 'Mittelstreifen', '#f4f3ec', '#e63838'],
  ['offset', 'Doppelspur', '#ffc936', '#192c54'],
  ['wedges', 'Keile', '#ed482b', '#fcce36'],
  ['shards', 'Splitter', '#14b9ba', '#172642'],
  ['dots', 'Punktraster', '#704ae8', '#c5f646'],
  ['half', 'Halbseite', '#113eb6', '#f4eee1'],
  ['hex', 'Waben', '#e8b937', '#222b3b'],
  ['edges', 'Kanten', '#42e5d0', '#f4f3ec'],
  ['wave', 'Welle', '#087fbf', '#c7eff4'],
  ['digital', 'Digital', '#45534b', '#b9c9a0'],
  ['retro', 'Siebziger', '#e85e24', '#f1bf53'],
  ['arrow', 'Pfeilschwung', '#c72b54', '#efefdb'],
  ['blocks', 'Blockfarben', '#2447be', '#f2c740'],
  ['carbon', 'Carbonkante', '#18222d', '#677481']
].map(([id, name, a, b]) => ({ id, name, colors: [a, b] }));

/* Erfundene Namen. Kategorie und Bildmarke gehören zusammen, keine fremden Logos oder Schriftdateien. */
const BRANDS = [
  ['trevaxo', 'TREVAXO', 'REIFEN', '#ffc936'],
  ['zelora', 'ZELORA', 'RENNÖL', '#4ad3bd'],
  ['draxent', 'DRAXENT', 'BREMSEN', '#f16a50'],
  ['orqua', 'ORQUA', 'TELEMETRIE', '#72cafa'],
  ['vantory', 'VANTORY', 'ZEITMESSUNG', '#e6c980'],
  ['axelon', 'AXELON', 'ENERGIE', '#d2f054'],
  ['zyntra', 'ZYNTRA', 'WERKZEUG', '#ee9253'],
  ['elqet', 'ELQET', 'ELEKTRONIK', '#79dce8'],
  ['fyntra', 'FYNTRA', 'VERSICHERUNG', '#9dcbf4'],
  ['velqor', 'VELQOR', 'FAHRWERK', '#df9ee6'],
  ['nexuli', 'NEXULI', 'KÜHLUNG', '#85d0f0'],
  ['kelvor', 'KELVOR', 'VERBUNDSTOFF', '#bbc9d3'],
  ['torqevo', 'TORQEVO', 'GETRIEBE', '#ffc06c'],
  ['rovexa', 'ROVEXA', 'LOGISTIK', '#b2db75'],
  ['bravory', 'BRAVORY', 'SICHERHEIT', '#efb0a7'],
  ['quorvel', 'QUORVEL', 'SIMULATION', '#b2acf4']
];
export const SPONSORS = [{ id: '', name: 'Leer' }, ...BRANDS.map(([id, name]) => ({ id, name }))];
export const SLOTS = [
  ['door', 'Tür'], ['front', 'Vorderer Kotflügel'], ['rear', 'Hinterer Kotflügel'],
  ['sill', 'Schweller'], ['hood', 'Haube'], ['roof', 'Dach'], ['tail', 'Heck oben']
].map(([id, name]) => ({ id, name }));
export const NUMBER_STYLES = [
  ['none', 'Ohne'], ['plate', 'Weißes Feld'], ['dark', 'Schwarzes Feld'],
  ['plain', 'Nur Ziffern'], ['outline', 'Mit Kontur']
].map(([id, name]) => ({ id, name }));
export const FINISHES = [
  ['gloss', 'Glanz'], ['metallic', 'Metallic'], ['satin', 'Seidenmatt'], ['matt', 'Matt'], ['chrome', 'Chrom']
].map(([id, name]) => ({ id, name }));
export const DEFAULT_LIVERY = Object.freeze({ design: 'none', a: '', b: '', num: 'none', name: false, fin: 'gloss', st: Object.freeze({}) });
const designs = new Map(DESIGNS.map(d => [d.id, d]));
const brands = new Map(BRANDS.map((b, i) => [b[0], i]));
const numbers = new Set(NUMBER_STYLES.map(n => n.id));
/* Nur eigene Datenfelder lesen: weder Prototypen noch Getter ausführen. */
function own(o, key) {
  try {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined;
    return Object.getOwnPropertyDescriptor(o, key)?.value;
  } catch { return undefined; }
}
const text = (s, max = 14) => typeof s === 'string'
  ? s.slice(0, 256).normalize('NFC').toUpperCase().replace(/[^A-Z0-9ÄÖÜ .\-&!]/g, '').replace(/ +/g, ' ').trim().slice(0, max) : '';
export function cleanLivery(input) {
  const design = own(input, 'design'), num = own(input, 'num');
  const out = { design: designs.has(design) ? design : 'none', a: '', b: '',
    num: numbers.has(num) ? num : 'none', name: own(input, 'name') === true, fin: FINISHES.some(f => f.id === own(input, 'fin')) ? own(input, 'fin') : 'gloss', st: {} };
  for (const k of ['a', 'b']) {
    const c = own(input, k);
    if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) out[k] = c.toLowerCase();
  }
  const st = own(input, 'st');
  for (const { id } of SLOTS) {
    const s = own(st, id);
    if (typeof s !== 'string') continue;
    if (brands.has(s)) out.st[id] = s;
    else if (s.startsWith('t:')) { const t = text(s.slice(2)); if (t) out.st[id] = 't:' + t; }
  }
  return out;
}

/* Gesamtpakete verwenden ausschließlich vorhandene Muster und Marken. */
export const LIVERY_PACKS = [
  ['sprint', 'Sprint', 'wedges', '#20242a', 27, 'draxent', 'trevaxo'],
  ['classic', 'Klassik', 'center', '#192c54', 7, 'vantory', 'zelora'],
  ['endurance', 'Langstrecke', 'offset', '#f4f3ec', 21, 'trevaxo', 'torqevo'],
  ['coast', 'Küste', 'shards', '#f4f3ec', 44, 'orqua', 'nexuli'],
  ['heritage', 'Tradition', 'retro', '#20242a', 73, 'zyntra', 'velqor'],
  ['night', 'Nacht', 'edges', '#18222d', 12, 'elqet', 'kelvor'],
  ['works', 'Werksteam', 'blocks', '#f4f3ec', 61, 'quorvel', 'bravory'],
  ['forest', 'Wald', 'hex', '#16392e', 88, 'rovexa', 'axelon']
].map(([id, name, design, color, number, lead, partner]) => ({ id, name, color, accent: designs.get(design).colors[1], number,
  livery: cleanLivery({ design, a: designs.get(design).colors[0], b: designs.get(design).colors[1], num: 'plate',
    st: { door: lead, hood: lead, front: partner, rear: partner, sill: 'zelora', roof: 'vantory', tail: lead } }) }));

export function liveryPackage(pack) {
  return { color: pack.color, accent: pack.accent, number: pack.number, livery: cleanLivery(pack.livery), liveryReady: 1 };
}

export function factoryLivery(spec) {
  const ids = ['ferrari296', 'huracan', 'porsche992', 'm4gt3', 'amg', 'r8', 'mclaren720', 'vantage', 'lp770', 'm3', 'r34'];
  const index = Math.max(0, ids.indexOf(spec.id));
  const out = liveryPackage(LIVERY_PACKS[index % LIVERY_PACKS.length]);
  if (spec.category !== 'GT3') {
    out.color = spec.defaultColor; out.accent = spec.defaultAccent;
    out.livery = cleanLivery({ design: ['edges', 'center', 'retro'][index % 3], num: 'plain',
      st: { rear: SPONSORS[index + 1].id } });
  }
  return out;
}

/** Einmal pro Auto; gewählte Farben, Nummern und Folien bleiben erhalten. */
export function migrateLivery(choice, spec, stock = spec, stockNumber) {
  if (choice.liveryReady === 1) return choice;
  const l = cleanLivery(choice.livery);
  const empty = l.design === 'none' && !l.a && !l.b && l.num === 'none' && !l.name && l.fin === 'gloss' && !Object.keys(l.st).length;
  const original = (!choice.color || choice.color.toLowerCase() === stock.defaultColor?.toLowerCase())
    && (!choice.accent || choice.accent.toLowerCase() === stock.defaultAccent?.toLowerCase())
    && (stockNumber === undefined || choice.number === undefined || choice.number === stockNumber);
  if (empty && original) {
    const number = choice.number;
    Object.assign(choice, factoryLivery(spec));
    if (number !== undefined) choice.number = number;
  }
  choice.liveryReady = 1;
  return choice;
}

const poly = (g, color, points) => {
  g.fillStyle = color; g.beginPath();
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  g.closePath(); g.fill();
};
const rect = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
function line(g, c, w, points) {
  g.strokeStyle = c; g.lineWidth = w; g.beginPath();
  points.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
}
/* Gemeinsame Zeichnung: x = Länge (+ vorn), y = Höhe bzw. Breite. */
function art(g, id, A, B, top) {
  const lo = top ? -WIDE / 2 : 0, h = top ? WIDE : HIGH;
  const band = (c, y, w) => rect(g, c, -LEN / 2, y, LEN, w);
  switch (id) {
    case 'center':
      band(B, top ? -0.22 : 0.23, top ? 0.44 : 0.15);
      band(A, top ? -0.17 : 0.26, top ? 0.34 : 0.09); break;
    case 'offset':
      for (const y of top ? [-0.48, -0.12] : [0.23, 0.43]) {
        band(B, y - 0.025, top ? 0.27 : 0.14); band(A, y, top ? 0.22 : 0.09);
      } break;
    case 'wedges':
      poly(g, B, [[-2.55, lo], [2.55, lo], [-1.4, lo + h]]);
      poly(g, A, [[-2.55, lo], [1.9, lo], [-2.55, lo + h * 0.82]]); break;
    case 'shards':
      poly(g, A, [[-2.55, lo], [-0.6, lo], [1.1, lo + h * 0.86], [-1.6, lo + h]]);
      poly(g, B, [[-1.6, lo], [0.3, lo + h * 0.73], [2.55, lo + h], [0.8, lo + h * 0.18]]); break;
    case 'dots':
      for (let i = 0; i < 38; i++) for (let j = 0; j < 15; j++) {
        const r = 0.052 * (1 - i / 39);
        g.fillStyle = j < 5 ? B : A; g.beginPath();
        g.arc(-2.5 + i * 0.135, lo + (j + 0.5) * h / 15, r, 0, Math.PI * 2); g.fill();
      } break;
    case 'half':
      if (top) { band(A, 0, WIDE / 2); band(B, -0.025, 0.05); }
      else { band(A, 0, HIGH); band(B, 0.2, 0.045); } break;
    case 'hex':
      for (let i = 0; i < 25; i++) for (let j = 0; j < 10; j++) {
        const x = -2.55 + i * 0.22, y = lo + j * 0.254 + (i % 2) * 0.127;
        const p = Array.from({ length: 7 }, (_, k) => [x + Math.cos(k * Math.PI / 3) * 0.139, y + Math.sin(k * Math.PI / 3) * 0.139]);
        line(g, i < 8 ? A : B, 0.012, p);
      } break;
    case 'edges':
      for (const [o, c] of [[0, A], [0.055, B]]) {
        line(g, c, 0.018, [[-2.55, lo + 0.19 + o], [-1.3, lo + 0.22 + o], [0.7, lo + 0.31 + o], [2.55, lo + 0.24 + o]]);
        if (top) band(c, 0.78 - o, 0.018);
      } break;
    case 'wave':
      for (const [o, c] of [[0, B], [-0.12, A]]) {
        g.fillStyle = c; g.beginPath(); g.moveTo(-2.55, lo);
        g.lineTo(-2.55, lo + h * 0.8 + o);
        g.bezierCurveTo(-0.3, lo + h * 1.12 + o, 0, lo + h * 0.06 + o, 2.55, lo + h * 0.48 + o);
        g.lineTo(2.55, lo); g.closePath(); g.fill();
      } break;
    case 'digital': {
      // Feste Startfolge, ausschließlich rastergebundene Felder.
      let seed = 7411;
      for (let i = 0; i < 34; i++) for (let j = 0; j < 14; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        if ((seed >>> 28) < 10) rect(g, seed & 256 ? A : B, -2.55 + i * 0.15, lo + j * h / 14, 0.151, h / 14 + 0.001);
      } break;
    }
    case 'retro':
      for (const [y, w, c] of [[0.12, 0.21, A], [0.35, 0.12, B], [0.49, 0.045, A]]) {
        band(c, lo + y, w);
        if (top) band(c, -lo - y - w, w);
      } break;
    case 'arrow':
      for (const [o, c] of [[0, B], [0.16, A]]) poly(g, c, [[2.55, lo + h * 0.7 + o], [-0.6, lo + h * 0.5 + o], [-2.55, lo + 0.12 + o], [-1.1, lo + h * 0.69 + o], [2.55, lo + h * 0.9 + o]]);
      break;
    case 'blocks':
      rect(g, A, -2.55, lo, 1.65, h); rect(g, B, 1.05, lo, 1.5, h);
      rect(g, B, -0.82, lo, 0.08, h); break;
    case 'carbon':
      band(A, lo, top ? 0.48 : 0.42);
      for (let i = 0; i < 104; i++) for (let j = 0; j < 8; j++) {
        const x = -2.55 + i * 0.05, y = lo + j * 0.05;
        poly(g, (i + j) % 4 < 2 ? B : A, [[x, y], [x + 0.043, y], [x + 0.067, y + 0.043], [x + 0.024, y + 0.043]]);
      }
      band(B, lo + 0.43, 0.018); break;
  }
}

/* Lokale Schriftfläche: x nach rechts, y nach unten. Immer positiv skaliert. */
function label(g, s, w, h, fill = '#ffffff', outline = '#111820') {
  g.font = `800 100px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const k = Math.min(h / 100, w / Math.max(1, g.measureText(s).width));
  g.save(); g.scale(k, k);
  if (outline) { g.strokeStyle = outline; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeText(s, 0, 0); }
  g.fillStyle = fill; g.fillText(s, 0, 0); g.restore();
}
function logo(g, id, w, h) {
  if (id.startsWith('t:')) { label(g, id.slice(2), w, h * 0.68); return; }
  const i = brands.get(id), [, name, sub, ink] = BRANDS[i];
  g.save(); g.scale(w / 3.6, h / 0.8);
  rect(g, '#111820', -1.8, -0.4, 3.6, 0.8);
  g.save(); g.translate(-1.36, 0); g.strokeStyle = ink; g.lineWidth = 0.055;
  // 16 eigenständige Bildmarken: Reifen, Tropfen, Scheibe, Signal, Uhr, Blitz …
  const shapes = [
    () => { for (const r of [0.28, 0.16]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); } line(g, ink, 0.04, [[-0.2, -0.2], [0.2, 0.2]]); },
    () => { g.beginPath(); g.moveTo(0, -0.3); g.bezierCurveTo(0.5, 0.35, -0.5, 0.35, 0, -0.3); g.fillStyle = ink; g.fill(); },
    () => { g.beginPath(); g.arc(0, 0, 0.27, 0.5, 5.8); g.stroke(); rect(g, ink, 0.16, -0.18, 0.12, 0.36); },
    () => line(g, ink, 0.05, [[-0.3, 0.18], [-0.16, 0.18], [-0.06, -0.22], [0.06, 0.22], [0.16, -0.1], [0.3, -0.1]]),
    () => { g.beginPath(); g.arc(0, 0, 0.27, 0, 7); g.stroke(); line(g, ink, 0.05, [[0, -0.2], [0, 0], [0.15, 0.08]]); },
    () => poly(g, ink, [[0.08, -0.32], [-0.24, 0.05], [-0.02, 0.05], [-0.08, 0.32], [0.25, -0.06], [0.03, -0.06]]),
    () => { line(g, ink, 0.12, [[-0.2, 0.25], [0.16, -0.17]]); line(g, ink, 0.07, [[-0.06, -0.3], [0.22, -0.3], [0.3, -0.08]]); },
    () => { g.strokeRect(-0.19, -0.19, 0.38, 0.38); for (const p of [-0.12, 0.12]) { line(g, ink, 0.04, [[p, -0.31], [p, 0.31]]); line(g, ink, 0.04, [[-0.31, p], [0.31, p]]); } },
    () => { poly(g, ink, [[-0.28, -0.24], [0.28, -0.24], [0.21, 0.14], [0, 0.32], [-0.21, 0.14]]); },
    () => line(g, ink, 0.05, [[-0.2, 0.3], [-0.2, 0.2], [0.2, 0.1], [-0.2, 0], [0.2, -0.1], [-0.2, -0.2], [0.2, -0.3]]),
    () => { for (let k = 0; k < 6; k++) { g.rotate(Math.PI / 3); line(g, ink, 0.045, [[0, 0], [0, -0.3], [-0.1, -0.2]]); } },
    () => { for (const y of [-0.2, 0, 0.2]) poly(g, ink, [[-0.3, y], [0, y - 0.12], [0.3, y], [0, y + 0.1]]); },
    () => { for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); rect(g, ink, -0.04, -0.3, 0.08, 0.16); } },
    () => { for (const x of [-0.22, 0]) poly(g, ink, [[x, -0.25], [x + 0.25, 0], [x, 0.25], [x + 0.1, 0], [x, -0.25]]); },
    () => { g.strokeRect(-0.25, -0.25, 0.5, 0.5); line(g, ink, 0.065, [[-0.16, 0], [-0.03, 0.15], [0.19, -0.15]]); },
    () => { g.strokeRect(-0.29, -0.21, 0.58, 0.42); line(g, ink, 0.04, [[-0.2, 0.1], [0, -0.12], [0.2, 0.1], [-0.2, 0.1]]); }
  ];
  shapes[i](); g.restore();
  g.save(); g.translate(0.35, -0.1); label(g, name, 2.65, 0.32, ink, null); g.restore();
  g.save(); g.translate(0.35, 0.2); label(g, sub, 2.5, 0.13, ink, null); g.restore();
  g.restore();
}

function options(opts = {}) {
  const wheel = (w, z) => ({ x: Number.isFinite(w?.x) ? w.x : 0.86,
    z: Number.isFinite(w?.z) ? Math.max(-2.1, Math.min(2.1, w.z)) : z,
    r: Number.isFinite(w?.r) ? Math.max(0.15, Math.min(0.65, w.r)) : 0.36 });
  const f = wheel(opts.wheels?.f, 1.4), r = wheel(opts.wheels?.r, -1.35);
  return { number: typeof opts.number === 'number' && Number.isFinite(opts.number) || typeof opts.number === 'string'
    ? String(opts.number).replace(/[^0-9]/g, '').slice(0, 3) : '', driver: text(opts.driver, 24), wheels: { f, r } };
}
/* Immer in einer begrenzten Fläche zeichnen, damit auch lange Namen Räder meiden. */
function placed(g, x, y, w, h, side, draw) {
  if (w < 0.05 || h < 0.025) return;
  g.save(); g.translate(x, y);
  if (side) g.scale(side, -1); else g.rotate(Math.PI / 2), g.scale(1, -1);
  g.beginPath(); g.rect(-w / 2, -h / 2, w, h); g.clip(); draw(w, h); g.restore();
}
function number(g, style, n, w, h) {
  if (style === 'plate' || style === 'dark') rect(g, style === 'dark' ? '#111820' : '#ffffff', -w / 2, -h / 2, w, h);
  label(g, n, w * 0.86, h * 0.72, style === 'plate' ? '#111820' : '#ffffff', style === 'outline' ? '#111820' : null);
}
export function drawLivery(g, size, input, opts = {}) {
  const l = cleanLivery(input), o = options(opts), D = designs.get(l.design), A = l.a || D.colors[0], B = l.b || D.colors[1];
  const { f, r } = o.wheels, d = (f.z + r.z) / 2;
  const gap = Math.max(0, Math.min(d - (r.z + r.r + 0.09), f.z - f.r - 0.09 - d) * 2);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, size, size);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  for (let row = 0; row < 3; row++) {
    const top = row === 2, start = row * HIGH / LEN, span = (top ? WIDE : HIGH) / LEN;
    const sx = size * (1 - PAD * 2) / LEN, sy = size * (span - PAD * 2) / (top ? WIDE : HIGH);
    const side = row === 0 ? -1 : 1;
    g.save(); g.beginPath(); g.rect(0, start * size, size, span * size); g.clip();
    g.translate(size / 2, size * (top ? start + span / 2 : start + span - PAD));
    g.scale(top ? sx : sx * side, -sy);
    // Halbseite: eine Flanke bleibt Lack, die andere trägt Farbe A.
    if (!(l.design === 'half' && row === 1)) art(g, l.design, A, B, top);
    const put = (x, y, w, h, fn) => placed(g, x, y, w, h, top ? 0 : side, fn);
    if (l.num !== 'none' && o.number) put(top ? -0.2 : d, top ? 0 : 0.64, top ? 0.58 : Math.min(0.62, gap), 0.42,
      (w, h) => number(g, l.num, o.number, w, h));
    if (!top && l.name && o.driver) put(d, 1.23, Math.min(1.05, gap), 0.085, (w, h) => label(g, o.driver, w, h * 0.7));
    const slots = top ? {
      hood: [1.55, 0, 1.05, 0.23], roof: [-0.65, 0, 0.95, 0.21], tail: [-2.06, 0, 0.95, 0.2]
    } : {
      door: [d, 0.96, Math.min(1.0, gap), 0.19], sill: [d, 0.24, Math.min(1.3, gap), 0.12],
      front: [f.z, Math.min(HIGH - 0.1, 2 * f.r + 0.19), 0.67, 0.16],
      rear: [r.z, Math.min(HIGH - 0.1, 2 * r.r + 0.19), 0.67, 0.16]
    };
    for (const [id, [x, y, w, h]] of Object.entries(slots)) if (l.st[id]) put(x, y, w, h, (a, b) => { if (id === 'tail') g.rotate(Math.PI); logo(g, l.st[id], a, b); });   // Heck: von hinten lesbar
    g.restore();
  }
  g.restore();
}

const cache = new Map(), threeIds = new WeakMap();
let nextThreeId = 0;
/* Schlüssel enthält alles Sichtbare; unbenutzte Einträge werden nach Abgabe verdrängt. */
export function acquireLivery(THREE, input, opts = {}, size = 2048) {
  const l = cleanLivery(input), o = options(opts);
  if (l.design === 'none' && (l.num === 'none' || !o.number) && (!l.name || !o.driver) && !Object.keys(l.st).length) return null;
  size = Number.isFinite(size) ? Math.max(64, Math.min(4096, Math.round(size))) : 2048;
  const D = designs.get(l.design);
  if (!threeIds.has(THREE)) threeIds.set(THREE, ++nextThreeId);
  const key = JSON.stringify([threeIds.get(THREE), l.design, l.a || D.colors[0], l.b || D.colors[1], l.num,
    l.num === 'none' ? '' : o.number, l.name ? o.driver : '', l.st, o.wheels, size]);
  let e = cache.get(key);
  if (!e) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    drawLivery(c.getContext('2d'), size, l, o);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.anisotropy = 8;
    e = { texture, refs: 0 };
  }
  cache.delete(key); cache.set(key, e); e.refs++;
  let released = false;
  return { texture: e.texture, release() {
    if (released) return; released = true; e.refs--;
    for (const [k, v] of cache) if (v === e) { cache.delete(k); cache.set(k, v); break; }
    const idle = [...cache].filter(([, v]) => v.refs === 0);
    for (const [k, v] of idle.slice(0, Math.max(0, idle.length - 3))) {
      cache.delete(k); v.texture.dispose(); v.texture.image.width = v.texture.image.height = 0;
    }
  } };
}

/* offset addiert Modellkoordinaten, z.B. zum Rückgängigmachen eines Mesh-Versatzes.
   Ohne aOff: die zusammengefassten Geometrien liegen bereits im Modellraum. */
export function wrapPaint(material, uniforms, offset = {}) {
  const previous = material.onBeforeCompile, oldKey = material.customProgramCacheKey?.call(material) || '';
  const coord = k => Number.isFinite(offset?.[k]) ? offset[k] : 0;
  const shift = { value: { x: coord('x'), y: coord('y'), z: typeof offset === 'number' && Number.isFinite(offset) ? offset : coord('z') } };
  material.onBeforeCompile = function (s, renderer) {
    previous?.call(this, s, renderer);
    Object.assign(s.uniforms, uniforms, { uLivOffset: shift });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uLivOffset; varying vec3 vLP, vLN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position + uLivOffset; vLN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uLiv; uniform float uLivOn; varying vec3 vLP, vLN;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 n = abs(normalize(vLN));
        float strip = ${HIGH / LEN}, pad = ${PAD};
        float z = vLP.z / ${LEN}, y = vLP.y / ${HIGH};
        float top = ${WIDE / LEN};
        vec2 a = vec2(0.5 + (vLP.x > 0.0 ? -z : z) * (1.0 - 2.0 * pad),
          1.0 - (vLP.x > 0.0 ? strip : 2.0 * strip) + pad + y * (strip - 2.0 * pad));
        vec2 b = vec2(0.5 + z * (1.0 - 2.0 * pad),
          top * 0.5 + vLP.x / ${WIDE} * (top - 2.0 * pad));
        // Ableitungen vor Auswahl und Klammerung: keine verschmierten Projektionskanten.
        vec2 ax = dFdx(a), ay = dFdy(a), bx = dFdx(b), by = dFdy(b);
        float base = vLP.x > 0.0 ? 1.0 - strip : 1.0 - 2.0 * strip;
        a = clamp(a, vec2(pad, base + pad), vec2(1.0 - pad, base + strip - pad));
        b = clamp(b, vec2(pad), vec2(1.0 - pad, top - pad));
        vec4 sideInk = textureGrad(uLiv, a, ax, ay);
        vec4 topInk = textureGrad(uLiv, b, bx, by);
        // Nase und Heck führen die Draufsicht fort; obere Seitenkante weich überblenden.
        float side = smoothstep(0.48, 0.72, n.x) * (1.0 - smoothstep(0.8, 1.0, n.z / max(n.x, 0.001)));
        vec4 ink = mix(vec4(topInk.rgb * topInk.a, topInk.a), vec4(sideInk.rgb * sideInk.a, sideInk.a), side);
        float enabled = clamp(uLivOn, 0.0, 1.0);
        diffuseColor.rgb = diffuseColor.rgb * (1.0 - ink.a * enabled) + ink.rgb * enabled;
      }`);
  };
  material.customProgramCacheKey = () => oldKey + '|gig-gt3-livery-1';
  material.needsUpdate = true;
  return material;
}
