/*
 * Bereitet heruntergeladene Automodelle auf und meldet sie im Spiel an.
 * 1. GLB-Dateien laden (Links: tools/cars.json), Ablage: Downloads-Ordner.
 * 2. node tools/import-cars.mjs            alle gefundenen, noch fehlenden Autos
 *    node tools/import-cars.mjs amg r8     nur diese, auch erneut
 * Schreibt public/models/<id>*.glb/json, public/js/cars/models.js und public/models/CREDITS.md.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public/models');
const cars = JSON.parse(fs.readFileSync(path.join(root, 'tools/cars.json'), 'utf8'));
const downloads = process.env.CARS_DIR || path.join(os.homedir(), 'Downloads');
const blender = process.env.BLENDER || ['C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe'].find(f => fs.existsSync(f)) || 'blender';
const only = process.argv.slice(2);
let bad = 0;
const files = fs.existsSync(downloads) ? fs.readdirSync(downloads).filter(f => /\.glb$/i.test(f)) : [];
for (const [id, c] of Object.entries(cars)) {
  if (only.length ? !only.includes(id) : fs.existsSync(path.join(out, id + '.json'))) continue;
  const f = files.find(x => new RegExp(c.file, 'i').test(x.replace(/[-\s]/g, '_')));
  if (!f) { console.log(`fehlt    ${id.padEnd(12)} ${c.url}`); continue; }
  console.log(`bereite  ${id.padEnd(12)} ${f}`);
  const r = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(root, 'tools/prepare_gt3.py'), '--', id, path.join(downloads, f), out], { encoding: 'utf8', maxBuffer: 1 << 28 });
  console.log((r.stdout || '').split('\n').filter(l => /^(RÄDER|OK|WERKSTOFFE)/.test(l)).join('\n'));
  if (r.status !== 0) { bad++; console.log('FEHLER   ' + id + '\n' + ((r.stderr || '') + (r.error || '')).split('\n').slice(-6).join('\n')); }
}
// Anmeldung im Spiel: Radmaße je Auto
const models = {};
for (const f of fs.readdirSync(out).filter(f => f.endsWith('.json')).sort()) {
  const w = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')).wheels, pick = ({ x, z, r }) => ({ x, z, r });
  models[f.slice(0, -5)] = { f: pick(w.f), r: pick(w.r) };
}
fs.writeFileSync(path.join(root, 'public/js/cars/models.js'), '/* Erzeugt von tools/import-cars.mjs, nicht von Hand ändern: Radmitten und -radien der vorhandenen Modelle */\nexport const MODELS = ' + JSON.stringify(models, null, 2) + ';\n');
const fixed = {
  lp770: { title: 'Lamborghini Centenario LP-770 Interior SDC', author: 'Lambo_SC04', url: 'https://sketchfab.com/3d-models/none-d679af35b5694301a185c7454a700c73' },
  m3: { title: 'BMW M3 E46', author: 'mmcworks', url: 'https://sketchfab.com/3d-models/none-f1b00ff37d504629b10031da32bc7497' },
  r34: { title: 'GTR-r34', author: 'ARjun.JS', url: 'https://sketchfab.com/3d-models/gtr-r34-f040d64eefbb41fc9766aef2fd1f0f0a' }
};
fs.writeFileSync(path.join(out, 'CREDITS.md'), `# Automodelle

Alle Modelle stammen von Sketchfab und stehen dort unter [CC Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

| Datei | Titel | Autor | Quelle |
|---|---|---|---|
${Object.keys(models).map(id => { const c = cars[id] || fixed[id]; return `| \`${id}\` | ${c.title} | ${c.author} | ${c.url} |`; }).join('\n')}

Änderungen: Netze ausgedünnt, Räder getrennt, Texturen verkleinert, mit Draco und WebP komprimiert. Bei \`lp770\`, \`m3\` und \`r34\` sind außerdem Lack und Felgen umfärbbar und Logos entfernt.

Marken- und Modellnamen gehören ihren Inhabern. Das Spiel steht in keiner Verbindung zu den Herstellern.
`);
console.log('Im Spiel:', Object.keys(models).join(', '));
process.exit(bad ? 1 : 0);
