/*
 * GiG-Race – Karosserie aus Distanzfeld backen
 * Aufruf: node tools/bake-car.mjs corsa
 * Ergebnis: public/models/<id>.bin – Karosserie in zwei Detailstufen (mit Farbfaktor je Scheitel)
 * plus Einlegeteile (Scheiben, Leuchten, Streifen, Startnummer, Lamellen, Spiegel) je Material.
 * Bricht ab, wenn irgendein Teil offene Kanten hat oder nach innen zeigt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { surfaceNets, closedStats } from './sdf/mesher.mjs';

const id = process.argv[2] || 'corsa';
const car = await import(`./sdf/${id}.mjs`);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const t0 = Date.now();
let failed = false;

function report(name, P, I) {
  const s = closedStats(P, I);
  const ok = s.boundary === 0 && s.vol > 0;
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'FEHLER'} ${name.padEnd(18)} Dreiecke ${String(I.length / 3).padStart(7)}  offen ${s.boundary}  mehrfach ${s.multi}  Vol ${(s.vol * 1000).toFixed(2)} l`);
}

// ---------------- Karosserie
const levels = [];
// Hülle leicht nach innen versetzen, damit die Einlegeteile (3–6 mm über der Fläche) nie verdeckt werden:
// die grobe Stufe ragt an Kanten bis ~19 mm über die echte Fläche hinaus.
// Stufe 0 mit Cockpit-Hohlraum, Stufe 1 (aus der Ferne) als geschlossene Haut ohne Innenraum
for (const [h, inset, fn] of [[0.018, 0.0015, car.sdf], [0.05, 0.012, car.skin || car.sdf]]) {
  const m = surfaceNets(fn, car.meta.bounds, h);
  for (let v = 0; v < m.nV * 3; v++) m.P[v] -= m.N[v] * inset;
  report(`Karosserie h=${h}`, m.P, m.tris);
  const col = new Uint8Array(m.nV);
  for (let v = 0; v < m.nV; v++) col[v] = Math.round(255 * car.shade(m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2], m.N[v * 3], m.N[v * 3 + 1], m.N[v * 3 + 2]));
  levels.push({ P: m.P, N: m.N, I: Uint32Array.from(m.tris), col, nV: m.nV });
}

// ---------------- Einlegeteile, je Material zusammengeführt
const partsRaw = car.parts();
const parts = [];
for (const [mat, list] of Object.entries(partsRaw)) {
  if (!list.length) continue;
  list.forEach((p, i) => report(`${mat}#${i}`, p.P, p.I));
  let nV = 0, nI = 0;
  for (const p of list) { nV += p.P.length / 3; nI += p.I.length; }
  const P = new Float32Array(nV * 3), N = new Float32Array(nV * 3), UV = new Float32Array(nV * 2), I = new Uint32Array(nI);
  let ov = 0, oi = 0;
  for (const p of list) {
    P.set(p.P, ov * 3); N.set(p.N, ov * 3); UV.set(p.UV, ov * 2);
    for (let k = 0; k < p.I.length; k++) I[oi + k] = p.I[k] + ov;
    ov += p.P.length / 3; oi += p.I.length;
  }
  parts.push({ mat, P, N, UV, I, nV });
}

// ---------------- Datei schreiben
const chunks = [];
let offset = 0;
const push = (arr) => {
  const o = offset; const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  chunks.push(buf); offset += buf.byteLength;
  const pad = (4 - (offset % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
  return o;
};
const q16 = (f) => { const a = new Int16Array(f.length); for (let i = 0; i < f.length; i++) a[i] = Math.round(Math.max(-1, Math.min(1, f[i])) * 32767); return a; };
const header = { id, meta: car.meta, levels: [], parts: [] };
for (const L of levels) header.levels.push({ nV: L.nV, nI: L.I.length, pos: push(L.P), nrm: push(q16(L.N)), col: push(L.col), idx: push(L.I) });
for (const p of parts) header.parts.push({ mat: p.mat, nV: p.nV, nI: p.I.length, pos: push(p.P), nrm: push(q16(p.N)), uv: push(p.UV), idx: push(p.I) });
const hj = Buffer.from(JSON.stringify(header));
const head = Buffer.alloc(8); head.write('GT3M', 0); head.writeUInt32LE(hj.length, 4);
const hpad = Buffer.alloc((4 - ((8 + hj.length) % 4)) % 4, 32);
const out = join(root, 'public', 'models', `${id}.bin`);
mkdirSync(dirname(out), { recursive: true });
const buf = Buffer.concat([head, hj, hpad, ...chunks]);
writeFileSync(out, buf);
const gz = gzipSync(buf, { level: 9 });
writeFileSync(out + '.gz', gz); // vom Server bevorzugt ausgeliefert
console.log(`→ ${out} (${(buf.length / 1024).toFixed(0)} KB, gzip ${(gz.length / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (failed) { console.error('Mindestens ein Teil ist nicht geschlossen.'); process.exitCode = 1; }
