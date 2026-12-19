import * as THREE from 'three';
import { corsaInterior } from 'file:///C:/Claude/Renn_Spiel/public/js/cars/bakedCar.js';
import * as C from 'file:///C:/Claude/Renn_Spiel/tools/sdf/corsa.mjs';
const I = corsaInterior();
const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...I.wheelAxis).negate().normalize());
const report = (name, g, xf) => {
  const p = g.attributes.position; let bad = 0, worst = 0, at = null; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); if (xf) xf(v);
    const d = C.sdf(v.x, v.y, v.z);   // < 0 → steckt in der Karosseriewand
    if (d < -0.002 && v.y > 0.21) { bad++; if (d < worst) { worst = d; at = v.toArray().map(n => n.toFixed(2)); } }
  }
  if (bad) console.log(name, 'Punkte in der Wand:', bad, 'tiefste', (worst * 1000).toFixed(0), 'mm bei', at?.join(' '));
};
for (const [k, list] of Object.entries(I.parts)) list.forEach((g, i) => report(`${k}#${i}`, g));
for (const [k, list] of Object.entries(I.wheel)) list.forEach((g, i) => report(`Lenkrad ${k}#${i}`, g, (v) => v.applyQuaternion(q).add(new THREE.Vector3(...I.wheelPos))));
console.log('Auge in der Kabine?', C.sdf(...I.eye) > 0, (C.skin(...I.eye) < 0));
