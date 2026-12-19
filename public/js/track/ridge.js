/* Bergkette am Horizont: geschlossener Ring aus gezackten Graten in drei Ebenen, nach hinten blasser (Dunst ist eingerechnet). */
import * as THREE from 'three';

const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
/** Rauschen über den Winkel, nahtlos geschlossen nach `freq` Stützstellen */
function ring(t, freq, seed) {
  const x = t * freq, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
  return hash((i % freq) + seed) * (1 - s) + hash(((i + 1) % freq) + seed) * s;
}

export function buildRidge(track, theme, night) {
  const b = track.bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const inner = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 1250;
  const peak = theme === 'forest' ? 620 : theme === 'coast' ? 300 : 360;
  const SEG = 420, ROWS = 7, pos = [], col = [], idx = [];
  const meadow = new THREE.Color(theme === 'forest' ? 0x3e5a3c : 0x6d7a4c), rock = new THREE.Color(0x74797c), snow = new THREE.Color(0xe9eef2);
  const haze = new THREE.Color(night ? 0x2a3348 : 0xa9bccb), c = new THREE.Color();
  for (let layer = 0; layer < 3; layer++) {
    const start = pos.length / 3, R = inner + layer * 620, seed = 31 * layer + 7;
    for (let i = 0; i <= SEG; i++) {
      const t = (i % SEG) / SEG, a = t * Math.PI * 2;
      // Grat: große Gipfel, dazwischen Sättel, feine Zacken obendrauf
      const sharp = (f, s) => 1 - Math.abs(ring(t, f, s) * 2 - 1);
      let top = peak * (0.4 + layer * 0.3) * (0.25 + 0.5 * ring(t, 14, seed) + 0.38 * sharp(38, seed + 3) + 0.16 * sharp(95, seed + 5) + 0.06 * ring(t, 210, seed + 9));
      if (theme === 'coast') top *= THREE.MathUtils.smoothstep(-Math.sin(a), -0.25, 0.3);   // zum Meer hin offen
      for (let k = 0; k < ROWS; k++) {
        const h = k / (ROWS - 1), rough = k && k < ROWS - 1 ? (hash(i % SEG * 13.7 + k * 91 + seed) - 0.5) : 0;
        const r = R + h * 420 + rough * 110, y = -70 + (top + 70) * Math.pow(h, 0.85) * (1 + rough * 0.14);
        pos.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
        const up = y + rough * 90;
        c.copy(meadow).lerp(rock, THREE.MathUtils.smoothstep(up, 110, 230));
        if (theme === 'forest') c.lerp(snow, THREE.MathUtils.smoothstep(up, 330, 400));
        c.lerp(haze, 0.3 + layer * 0.2 + (1 - h) * 0.12);
        col.push(c.r, c.g, c.b);
        if (i < SEG && k < ROWS - 1) { const p = start + i * ROWS + k; idx.push(p, p + 1, p + ROWS, p + 1, p + ROWS + 1, p + ROWS); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  mesh.name = 'bergkette';
  return mesh;
}
