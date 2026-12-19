import * as THREE from 'three';
import { randomSeed } from './sceneryPlan.js';

export function addSurfaceDetails(track, ribbon, addStatic, profile) {
  const p = track.p, rh = track.roadHalf, random = randomSeed(9031);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x202225, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const patches = new THREE.MeshStandardMaterial({ color: 0x45484b, roughness: 0.83, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  for (let i = 0; i < track.n - 8; i += 29) {
    const d = (random() - 0.5) * rh, length = 2 + Math.floor(random() * 5), width = 0.5 + random() * 1.4;
    if (random() > 0.5) addStatic(patches, ribbon(track, { from: i, to: i + length, closed: false,
      dA: () => d - width, dB: () => d + width, heightFn: () => 0.008 }));
    // Teernähte verlaufen unregelmäßig und wiederholen sich nicht als Texturkachel.
    addStatic(rubber, ribbon(track, { from: i, to: i + 7, closed: false,
      dA: j => d + Math.sin(j * 0.9) * 0.12, dB: j => d + 0.035 + Math.sin(j * 0.9) * 0.12, heightFn: () => 0.01 }));
    const braking = profile ? profile[i] - profile[(i + 45) % track.n] > 9 : Math.abs(p[(i + 35) % track.n].k) > 0.018;
    if (braking) for (const offset of [-0.8, 0.8]) addStatic(rubber, ribbon(track, {
      from: i, to: Math.min(i + 24, track.n - 1), closed: false,
      dA: j => Math.max(-rh + 0.2, Math.min(rh - 0.4, track.line[j].d + offset)),
      dB: j => Math.max(-rh + 0.4, Math.min(rh - 0.2, track.line[j].d + offset + 0.13)), heightFn: () => 0.011
    }));
  }
  for (const side of [-1, 1]) {
    const pitSide = i => side === track.pit.side && track.inRange(p[i].s, track.pit.entryS - 30, track.pit.exitS + 30);
    addStatic(paint, ribbon(track, {
      dA: () => side * (rh + 1.35), dB: () => side * (rh + 2.15), heightFn: () => 0.012,
      include: i => !pitSide(i) && (side > 0 ? p[i].curbR : p[i].curbL), colorFn: () => [0.08, 0.38, 0.21]
    }));
    // Schnelle Außenkurven: asphaltierter Auslauf mit farbigen diagonalen Streifen.
    addStatic(paint, ribbon(track, {
      dA: () => side * (rh + 2.2), dB: i => side * Math.min(rh + 9, (side > 0 ? p[i].wallR : p[i].wallL) - 1),
      lat: 4, heightFn: () => 0.014,
      include: i => !pitSide(i) && p[i].k * side < -0.006 && Math.abs(p[i].k) < 0.014 && !(side > 0 ? p[i].gravelR : p[i].gravelL),
      colorFn: (i, t) => (Math.floor(i / 2 + t * 3) % 4 === 0) ? [0.16, 0.4, 0.65] : [0.17, 0.18, 0.19]
    }));
  }
  // Lose Gummimurmel: kleine Dreiecke am Rand, ein gemeinsamer Draw Call.
  const vertices = [];
  for (let i = 0; i < track.n; i += 2) for (const side of [-1, 1]) {
    if (side === track.pit.side && track.inRange(p[i].s, track.pit.entryS, track.pit.exitS)) continue;
    for (let j = 0; j < 3; j++) {
      const d = side * (rh - random() * 0.8), c = track.pointAt(p[i].s + random() * 2, d), size = 0.025 + random() * 0.035;
      vertices.push(c.x - size, c.y + 0.014, c.z, c.x + size, c.y + 0.014, c.z, c.x, c.y + 0.014, c.z - size);
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); geo.computeVertexNormals(); addStatic(rubber, geo);
}
