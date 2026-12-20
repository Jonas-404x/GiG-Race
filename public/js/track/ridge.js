/*
 * GiG-Race – Horizont: geschlossener Ring aus Höhenzügen rund um das Gelände, nach hinten blasser (Dunst ist eingerechnet).
 * Höhe und Form richten sich nach der Landschaft; im Flachland bleibt nur eine Baumkante.
 */
import * as THREE from 'three';

const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
/** Rauschen über den Winkel, nahtlos geschlossen nach `freq` Stützstellen */
function ring(t, freq, seed) {
  const x = t * freq, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
  return hash((i % freq) + seed) * (1 - s) + hash(((i + 1) % freq) + seed) * s;
}
// [Gipfelhöhe, Zackigkeit, Fels ab]
const LAND = { alps: [820, 0.5, 380], ardennes: [150, 0.06, 1e4], eifel: [130, 0.06, 1e4], park: [34, 0, 1e4], plain: [60, 0.02, 1e4], field: [46, 0.02, 1e4], dunes: [16, 0, 1e4] };
const HAZE = { day: 0xa3b4c4, evening: 0xa8938f, night: 0x161e2b };

export function buildRidge(track, theme, tod, place) {
  const x1 = place.x0 + (place.nx - 1) * place.cell, z1 = place.z0 + (place.nz - 1) * place.cell, cx = (place.x0 + x1) / 2, cz = (place.z0 + z1) / 2;
  const [peak, jag, cliff] = LAND[theme] || LAND.field, inner = Math.hypot(x1 - place.x0, z1 - place.z0) / 2 - 60;
  const SEG = 360, ROWS = 7, pos = [], col = [], idx = [], dark = tod === 'night' ? 0.3 : 1;
  let edge = 0, n = 0; for (let i = 0; i < place.nx; i += 4) { edge += place.height[i] + place.height[(place.nz - 1) * place.nx + i]; n += 2; }
  edge = Math.min(0, edge / n);
  const wood = new THREE.Color(0x2c3d26).multiplyScalar(dark), rock = new THREE.Color(0x777b7e).multiplyScalar(dark), snow = new THREE.Color(0xe4eaef).multiplyScalar(dark), haze = new THREE.Color(HAZE[tod]), c = new THREE.Color();
  for (let layer = 0; layer < 3; layer++) {
    const start = pos.length / 3, R = inner + layer * 520, seed = 31 * layer + 7;
    for (let i = 0; i <= SEG; i++) {
      const t = (i % SEG) / SEG, a = t * Math.PI * 2, sharp = (f, s) => 1 - Math.abs(ring(t, f, s) * 2 - 1);
      const top = peak * (0.45 + layer * 0.3) * (0.3 + 0.6 * ring(t, 11, seed) + jag * (0.6 * sharp(34, seed + 3) + 0.25 * sharp(90, seed + 5))) + 9 * ring(t, 180, seed + 9);
      for (let k = 0; k < ROWS; k++) {
        const h = k / (ROWS - 1), rough = k && k < ROWS - 1 ? hash(i % SEG * 13.7 + k * 91 + seed) - 0.5 : 0;
        const r = R + h * 380 + rough * 80, y = edge - 60 + (top + 60) * Math.pow(h, 0.85) * (1 + rough * 0.12);
        pos.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
        c.copy(wood).lerp(rock, THREE.MathUtils.smoothstep(y + rough * 90, cliff, cliff * 1.5)).lerp(snow, THREE.MathUtils.smoothstep(y + rough * 80, cliff * 1.7, cliff * 2));
        c.lerp(haze, 0.42 + layer * 0.17 + (1 - h) * 0.12); col.push(c.r, c.g, c.b);
        if (i < SEG && k < ROWS - 1) { const p = start + i * ROWS + k; idx.push(p, p + 1, p + ROWS, p + 1, p + ROWS + 1, p + ROWS); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  mesh.name = 'horizont'; return mesh;
}
