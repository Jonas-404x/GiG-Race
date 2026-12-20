/* Vorschaubilder der Autos (public/img/cars/<id>.webp) neu erzeugen:
   1. node server.js   2. node tools/thumbs.mjs
   3. Spiel im Browser öffnen und in der Konsole: await import('http://localhost:8099/page.js')
   Das Skript nimmt nur Bilder von localhost an und beendet sich nach zehn Minuten von allein. */
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
const root = new URL('../public/img/', import.meta.url);
const page = `
import * as THREE from 'three';
const { CARS } = await import(location.origin + '/js/cars/specs.js');
const { buildCarModel, setCarEnvMap, preloadCar } = await import(location.origin + '/js/cars/carModel.js');
const W = 800, H = 400, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
const env = new THREE.Scene(); env.add(new THREE.Mesh(new THREE.BoxGeometry(24, 12, 24), new THREE.MeshBasicMaterial({ color: 0x2a2826, side: THREE.BackSide })));
const lamp = (w, h, x, y, z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, .5, 0); env.add(m); };
lamp(6, 12, 0, 5.6, .01, 6); lamp(11, 1.4, 0, 2.4, 9.5, 5); lamp(11, 1.4, 0, 2.4, -9.5, 4); lamp(1.4, 8, 10, 2.6, 3, 4); lamp(1.4, 8, -10, 2.6, -3, 4);
const map = new THREE.PMREMGenerator(r).fromScene(env, .02).texture; setCarEnvMap(map);
const out = document.createElement('canvas'); out.width = 400; out.height = 200;
const sheet = document.createElement('canvas'); sheet.width = 1600; sheet.height = CARS.length * 270; const sg = sheet.getContext('2d'); sg.fillStyle = '#33261e'; sg.fillRect(0, 0, 1600, sheet.height);
const save = async (c, name) => { const b = await new Promise(ok => c.toBlob(ok, 'image/webp', .86)); await fetch('http://localhost:8099/' + name, { method: 'POST', body: await b.arrayBuffer() }); };
for (const [i, spec] of CARS.entries()) {
  await preloadCar(spec.id, true);
  const m = buildCarModel(spec, { color: spec.defaultColor, accent: spec.defaultAccent, number: 7 });
  m.syncSimple(m.root.position, new THREE.Quaternion(), 0, 0, false); m.root.position.set(0, spec.phys.cgHeight + .02, 0);
  const s = new THREE.Scene(); s.environment = map; s.add(m.root);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(4, 8, 5); s.add(sun);
  const cam = new THREE.PerspectiveCamera(13, 2, .1, 60);
  for (const [j, [x, y, z]] of [[7.5, 1.9, 9.5], [-7.5, 2.6, -9.5], [4.6, .62, 1.25]].entries()) {
    cam.position.set(x, y, z); cam.fov = j === 2 ? 15 : 11.4; cam.updateProjectionMatrix(); cam.lookAt(0, j === 2 ? .4 : .55, j === 2 ? 1.25 : 0); r.setClearColor(0, 0); r.render(s, cam);
    if (!j) { const g = out.getContext('2d'); g.clearRect(0, 0, 400, 200); g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, 400, 200); await save(out, 'cars/' + spec.id); }
    sg.drawImage(r.domElement, j * 533, i * 270, 533, 266);
  }
  m.dispose();
}
await save(sheet, 'sheet'); r.dispose();
`;
const srv = http.createServer(async (q, a) => {
  a.setHeader('Access-Control-Allow-Origin', '*');
  if (q.url.startsWith('/page.js')) { a.setHeader('Content-Type', 'text/javascript'); return a.end(page); }
  const name = q.url.slice(1);
  if (q.method !== 'POST' || !/^(cars\/[a-z0-9]+|sheet)$/.test(name)) { a.statusCode = 404; return a.end(); }
  const parts = []; for await (const c of q) parts.push(c);
  const file = name === 'sheet' ? new URL('../tools/preview-sheet.webp', import.meta.url) : new URL(name + '.webp', root);
  await mkdir(new URL('cars/', root), { recursive: true }); await writeFile(file, Buffer.concat(parts));
  console.log(name); a.end('ok');
}).listen(8099, '127.0.0.1');
setTimeout(() => srv.close(() => process.exit(0)), 600000).unref?.();
