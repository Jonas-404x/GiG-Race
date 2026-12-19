/*
 * GiG-Race – Grafischer Aufbau einer Strecke
 * Gelände, Asphalt mit Gummiabrieb auf der Ideallinie, Kerbs, Auslaufzonen, Kies,
 * Leitplanken/Reifenstapel, Boxengasse mit Garagen, Start-Ziel mit Startampel,
 * Tribünen, Bremsschilder, Werbebanden, Bäume, Himmel und Licht.
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { randomSeed } from './sceneryPlan.js';
import { surfaceMaps, fenceMaterial, waveNormal } from './textures.js';
import { buildScenery } from './scenery.js';
import { addSurfaceDetails } from './surfaceDetails.js';

let random = randomSeed();
const DS = 2;

/* ------------------------------------------------------------ Texturen */
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function noise(g, w, h, base, amp, n, size = 1) {
  for (let i = 0; i < n; i++) {
    const v = base + (random() - 0.5) * amp;
    g.fillStyle = `rgb(${v | 0},${v | 0},${(v + 2) | 0})`;
    g.fillRect(random() * w, random() * h, size, size);
  }
}
const asphaltTex = () => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#5a5c60'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 92, 60, 60000, 1);
  noise(g, w, h, 70, 30, 6000, 2);
  // feine Risse
  g.strokeStyle = 'rgba(30,30,32,0.35)'; g.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    g.beginPath(); let x = random() * w, y = random() * h; g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (random() - 0.5) * 40; y += random() * 30; g.lineTo(x, y); }
    g.stroke();
  }
});
const grassTex = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#66754a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) {
    const r = 78 + random() * 46, gg = 98 + random() * 44, b = 48 + random() * 30;
    g.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
    g.fillRect(random() * w, random() * h, 1, 2);
  }
});
const gravelTex = (detailed) => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#b9a98a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < (detailed ? 6500 : 20000); i++) {
    const v = 140 + random() * 90;
    const x = random() * w, y = random() * h;
    if (detailed) {
      const radius = 0.6 + random() * 1.4;
      g.fillStyle = '#6f6859'; g.beginPath(); g.ellipse(x + 0.5, y + 0.7, radius, radius * 0.7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgb(${v | 0},${(v * 0.92) | 0},${(v * 0.78) | 0})`;
      g.beginPath(); g.ellipse(x, y, radius, radius * 0.7, 0, 0, Math.PI * 2); g.fill();
      continue;
    }
    g.fillStyle = `rgb(${v | 0},${(v * 0.92) | 0},${(v * 0.78) | 0})`;
    g.fillRect(x, y, 2, 2);
  }
});
const crowdTex = () => canvasTex(256, 64, (g, w, h) => {
  g.fillStyle = '#2b2f36'; g.fillRect(0, 0, w, h);
  const cols = ['#d33', '#36c', '#fd3', '#eee', '#3a3', '#f80', '#c3c', '#222'];
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = cols[(random() * cols.length) | 0];
    g.fillRect(random() * w, random() * h, 2, 3);
  }
});
function bannerTex(text, bg, fg) {
  return canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = 'italic 900 44px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 2; i++) g.fillText(text, w * (0.25 + i * 0.5), h / 2 + 2);
  });
}
const checkerTex = () => canvasTex(64, 64, (g) => {
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 16, y * 16, 16, 16);
  }
});
function boardTex(text) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c8102e'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#111'; g.font = '900 58px "Segoe UI", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 3);
  }, false);
}

/* ------------------------------------------------------------ Bänder entlang der Strecke */
/**
 * Erzeugt ein Band zwischen dInner(i) und dOuter(i) (seitliche Abstände) über einen Bereich von Abtastpunkten.
 * heightFn(i, d, t) liefert Höhenversatz; colorFn(i, t) liefert [r,g,b] oder null.
 */
function ribbon(track, { from = 0, to = track.n, dA, dB, lat = 1, heightFn, colorFn, flatColors = false, vScale = 0.1, uvFn, closed = true, include }) {
  const P = track.p, N = track.n;
  const pos = [], col = [], uv = [], idx = [];
  const count = to - from + (closed && to - from === N ? 1 : 0);
  let rowStart = -1, rows = 0;
  const pushRow = (ii) => {
    const i = ((ii % N) + N) % N;
    const p = P[i];
    const a = dA(i), b = dB(i);
    for (let k = 0; k <= lat; k++) {
      const t = k / lat;
      const d = a + (b - a) * t;
      const y = p.y + (heightFn ? heightFn(i, d, t) : 0);
      pos.push(p.x + p.rx * d, y, p.z + p.rz * d);
      if (colorFn) { const c = colorFn(i, t, d); col.push(c[0], c[1], c[2]); }
      if (uvFn) { const u = uvFn(i, t, d); uv.push(u[0], u[1]); } else uv.push(t, (ii * DS) * vScale);
    }
  };
  let prevIncluded = false;
  const i0 = ((from % N) + N) % N;
  const flip = dB(i0) < dA(i0); // Band läuft nach links → Dreiecke umdrehen, damit die Oberseite sichtbar ist
  for (let j = 0; j < count; j++) {
    const ii = from + j;
    const inc = include ? include(((ii % N) + N) % N) : true;
    if (inc) {
      pushRow(ii);
      if (prevIncluded) {
        const r1 = rows - 1, r2 = rows;
        for (let k = 0; k < lat; k++) {
          const a0 = r1 * (lat + 1) + k, a1 = a0 + 1, b0 = r2 * (lat + 1) + k, b1 = b0 + 1;
          if (flip) idx.push(a0, a1, b0, a1, b1, b0); else idx.push(a0, b0, a1, a1, b0, b1);
        }
      }
      rows++;
    }
    prevIncluded = inc;
    void rowStart;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colorFn) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (flatColors && colorFn) {
    const flat = g.toNonIndexed(), colors = flat.attributes.color;
    for (let i = 0; i < colors.count; i += 3) {
      for (let j = 1; j < 3; j++) colors.setXYZ(i + j, colors.getX(i), colors.getY(i), colors.getZ(i));
    }
    g.dispose(); return flat;
  }
  return g;
}

/** senkrechte Wand entlang dFn(i) mit Höhe h */
function wallStrip(track, dFn, h, { from = 0, to = track.n, include, colorFn, base = -0.2, uScale = 0.25 } = {}) {
  const P = track.p, N = track.n;
  const pos = [], idx = [], col = [], uv = [];
  let rows = 0, prev = false;
  for (let ii = from; ii <= to; ii++) {
    const i = ((ii % N) + N) % N;
    const inc = include ? include(i) : true;
    if (inc) {
      const p = P[i], d = dFn(i);
      const x = p.x + p.rx * d, z = p.z + p.rz * d;
      pos.push(x, p.y + base, z, x, p.y + h, z);
      uv.push(ii * DS * uScale, 0, ii * DS * uScale, 1);
      const c = colorFn ? colorFn(i) : [1, 1, 1];
      col.push(...c, ...c);
      if (prev) {
        const a = (rows - 1) * 2, b = rows * 2;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
      rows++;
    }
    prev = inc;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function hash(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const h = (a, b) => hash(a * 57 + b * 131);
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return (h(xi, zi) * (1 - u) + h(xi + 1, zi) * u) * (1 - v) + (h(xi, zi + 1) * (1 - u) + h(xi + 1, zi + 1) * u) * v;
}
function smoothstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/* ------------------------------------------------------------ Hauptfunktion */
export function buildTrackScene(track, opts = {}) {
  random = randomSeed(18731);
  const theme = track.def.theme || 'valley';
  const tod = opts.timeOfDay || 'day';
  // Grafik: gfx aus den Einstellungen (Voreinstellung „Ausgewogen“, falls nicht angegeben)
  const gfx = Object.assign({ shadows: 1, trees: 1, terrain: 9, details: true, sky: true, drawDist: 2600, simpleMaterials: false }, opts.gfx || {});
  const quality = gfx.shadows; // 0 aus, 1 normal, 2 scharf
  const group = new THREE.Group();
  const P = track.p, N = track.n, rh = track.roadHalf;
  const pit = track.pit;
  const statics = new Map(); // material -> [geometries]
  const addStatic = (material, geo) => { if (!statics.has(material)) statics.set(material, []); statics.get(material).push(geo); };

  /* --------------------------- Himmel & Licht */
  const sky = new Sky();
  sky.scale.setScalar(20000);
  const su = sky.material.uniforms;
  const sunDir = new THREE.Vector3();
  let elev = 38, azim = 140;
  if (tod === 'evening') { elev = 6; azim = 250; }
  if (tod === 'night') { elev = -8; azim = 250; }
  su.turbidity.value = tod === 'evening' ? 6 : 3;
  su.rayleigh.value = tod === 'evening' ? 2.6 : tod === 'night' ? 0.3 : 1.2;
  su.mieCoefficient.value = 0.004;
  su.mieDirectionalG.value = 0.85;
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
  su.sunPosition.value.copy(sunDir);
  group.add(sky);

  const hemi = new THREE.HemisphereLight(
    tod === 'night' ? 0x8fa3cc : 0xcfe3ff,
    tod === 'night' ? 0x4c5260 : 0x8a8c78,
    tod === 'night' ? 2.2 : tod === 'evening' ? 2.7 : 2.6);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(tod === 'evening' ? 0xffb070 : tod === 'night' ? 0xe6edff : 0xfff4e0,
    tod === 'night' ? 2.6 /* Flutlicht */ : tod === 'evening' ? 3.2 : 4.2);
  const lightDir = tod === 'night' ? new THREE.Vector3(0.3, 0.8, 0.4).normalize() : sunDir.clone();
  if (lightDir.y < 0.15) { lightDir.y = 0.15; lightDir.normalize(); }
  sun.castShadow = quality > 0;
  const sm = quality >= 2 ? 4096 : 2048;
  sky.visible = gfx.sky !== false;
  sun.shadow.mapSize.set(sm, sm);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  group.add(sun); group.add(sun.target);

  const fogColor = tod === 'night' ? 0x0b1020 : tod === 'evening' ? 0xd8a080 : 0xbfd4e6;
  const fogFar = Math.min(gfx.drawDist, tod === 'night' ? 1400 : 1e9);
  const fog = new THREE.Fog(fogColor, Math.min(300, fogFar * 0.25), fogFar);

  /* --------------------------- Materialien */
  const asphaltMat = new THREE.MeshStandardMaterial({ ...(gfx.details ? surfaceMaps() : { map: asphaltTex() }), roughness: 0.92, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  asphaltMat.map.repeat.set(1, 1);
  if (asphaltMat.normalMap) asphaltMat.normalScale.set(0.35, 0.35);
  const fenceMat = gfx.details ? fenceMaterial() : new THREE.MeshBasicMaterial({ color: 0x30383c, wireframe: true });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7 });
  const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const groundMat = new THREE.MeshStandardMaterial({ map: grassTex(), vertexColors: true, roughness: 1 });
  groundMat.map.repeat.set(1, 1);
  const runoffMat = new THREE.MeshStandardMaterial({ map: grassTex(), vertexColors: true, roughness: 0.95 });
  const gravelMat = new THREE.MeshStandardMaterial({ map: gravelTex(gfx.details), roughness: 1 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.75, roughness: 0.35, vertexColors: true, side: THREE.DoubleSide });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc9c9c4, roughness: 0.9, side: THREE.DoubleSide });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.8, side: THREE.DoubleSide });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.5 });

  /* --------------------------- Asphalt (mit Gummiabrieb auf der Ideallinie) */
  const line = track.line;
  const road = ribbon(track, {
    dA: () => -rh, dB: () => rh, lat: gfx.details ? 24 : 10, vScale: 0.05,
    uvFn: (i, t) => [t * 2, i * DS * 0.05],
    colorFn: (i, t, d) => {
      const dl = Math.abs(d - line[i].d);
      const rubber = Math.exp(-dl * dl / 3.2) * 0.48;
      const edge = Math.abs(d) > rh - 0.6 ? 0.06 : 0;
      const macro = gfx.details ? (vnoise(i * 0.019, t * 5) - 0.5) * 0.16 : 0;
      const v = 1 - rubber + edge * 0.5 + macro;
      return [v, v, v * 1.01];
    }
  });
  addStatic(asphaltMat, road);
  if (gfx.details) addSurfaceDetails(track, ribbon, addStatic, opts.profile);
  // Randlinien
  for (const side of [-1, 1]) {
    addStatic(lineMat, ribbon(track, {
      dA: () => side * (rh - 0.45), dB: () => side * (rh - 0.2), lat: 1, heightFn: () => 0.006,
      include: (i) => !(side === pit.side && track.inRange(P[i].s, pit.entryS + 40, pit.entryS + 160)) &&
        !(side === pit.side && track.inRange(P[i].s, pit.exitS - 160, pit.exitS - 40))
    }));
  }

  /* --------------------------- Kerbs (rot/weiß), leicht erhöht wie in der Physik */
  for (const side of [-1, 1]) {
    addStatic(curbMat, ribbon(track, {
      dA: () => side * rh, dB: i => side * (rh + 1.3 + (gfx.details && i % 2 ? 0.14 : 0)), lat: gfx.details ? 10 : 3, flatColors: true,
      include: (i) => side > 0 ? P[i].curbR : P[i].curbL,
      heightFn: (i, d, t) => 0.035 * Math.min(1, (Math.abs(d) - rh) / 0.4) * (t > 0.9 ? (1 - t) / 0.1 : 1) + 0.004,
      colorFn: (i) => (Math.floor(P[i].s / 4) % 2) ? [0.78, 0.06, 0.08] : [0.95, 0.95, 0.95]
    }));
  }

  /* --------------------------- Auslauf: Asphaltstreifen, Gras/Kies bis zur Mauer */
  const gravelRanges = [];
  // Innenseite enger Kurven: Bänder dürfen nicht über den Kurvenmittelpunkt hinausragen (sonst klappen sie
  // um und liegen auf dem Asphalt). Maximal 80 % des Radius, über ±12 Stützpunkte geglättet.
  const innerLim = { '-1': new Float32Array(N), '1': new Float32Array(N) };
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      let kmax = 0;
      for (let j = -12; j <= 12; j++) kmax = Math.max(kmax, P[(i + j + N) % N].k * side);
      innerLim[side][i] = kmax > 1e-4 ? Math.max(rh + 2.4, 0.8 / kmax) : 1e9;
    }
  }
  for (const side of [-1, 1]) {
    const wall = (i) => Math.min(side > 0 ? P[i].wallR : P[i].wallL, innerLim[side][i] - 1.5);
    // asphaltierter Randstreifen
    addStatic(asphaltMat, ribbon(track, {
      dA: (i) => side * ((side > 0 ? P[i].curbR : P[i].curbL) ? rh + 1.3 : rh), dB: () => side * (rh + 2.2), lat: 1,
      heightFn: () => 0.002, uvFn: (i, t) => [t * 0.3, i * DS * 0.05], colorFn: () => [0.9, 0.9, 0.9]
    }));
    // Gras (bzw. Asphalt in der Boxengasse) bis zur Mauer
    addStatic(runoffMat, ribbon(track, {
      dA: () => side * (rh + 2.2), dB: (i) => side * (wall(i) + 1.5), lat: 2, heightFn: (i, d, t) => -0.03 - t * 0.03,
      uvFn: (i, t, d) => [d * 0.12, i * DS * 0.12],
      colorFn: (i) => {
        const inPit = side === pit.side && track.inRange(P[i].s, pit.entryS - 10, pit.exitS + 10);
        const stripe = gfx.details && Math.floor(P[i].s / 8) % 2 ? 0.88 : 1;
        return inPit ? [0.42, 0.42, 0.44] : [stripe, stripe, stripe];
      }
    }));
    // Kiesbetten
    gravelRanges.push(side);
    addStatic(gravelMat, ribbon(track, {
      dA: () => side * (rh + 3.5), dB: (i) => side * (wall(i) - 0.6), lat: 2, heightFn: () => 0.008,
      uvFn: (i, t, d) => [d * 0.15, i * DS * 0.15],
      include: (i) => (side > 0 ? P[i].gravelR : P[i].gravelL) && wall(i) - 0.6 > rh + 4
    }));
  }

  /* --------------------------- Leitplanken / Reifenstapel */
  for (const side of [-1, 1]) {
    const wd = (i) => side * (side > 0 ? P[i].wallR : P[i].wallL);
    const isTire = (i) => side > 0 ? P[i].gravelR : P[i].gravelL;
    addStatic(railMat, wallStrip(track, wd, 1.05, {
      colorFn: (i) => isTire(i)
        ? ((Math.floor(P[i].s / 2) % 3 === 0) ? [0.75, 0.08, 0.08] : (Math.floor(P[i].s / 2) % 3 === 1) ? [0.95, 0.95, 0.95] : [0.12, 0.12, 0.12])
        : [1, 1, 1]
    }));
    // Pfosten / Fangzaun-Andeutung oben
    addStatic(fenceMat, wallStrip(track, (i) => wd(i) + side * 0.25, 3.2, { base: 1.05 }));
  }

  /* --------------------------- Boxengasse */
  const sideP = pit.side;
  const pitIdx = [];
  for (let i = 0; i < N; i++) if (track.inRange(P[i].s, pit.entryS, pit.exitS)) pitIdx.push(i);
  // Boxenmauer
  {
    const inc = (i) => track.inRange(P[i].s, pit.wallFrom, pit.wallTo);
    const d0 = (rh + 2.6) * sideP;
    const geoA = wallStrip(track, () => d0 - 0.25 * sideP, 1.15, { include: inc, base: -0.1 });
    const geoB = wallStrip(track, () => d0 + 0.25 * sideP, 1.15, { include: inc, base: -0.1 });
    const top = ribbon(track, { dA: () => d0 - 0.25 * sideP, dB: () => d0 + 0.25 * sideP, lat: 1, heightFn: () => 1.15, include: inc, closed: false });
    addStatic(concreteMat, geoA); addStatic(concreteMat, geoB); addStatic(concreteMat, top);
    // Fangzaun auf der Boxenmauer
    addStatic(fenceMat, wallStrip(track, () => d0, 4, { include: inc, base: 1.15 }));
  }
  // Markierungen: Linie der schnellen Spur, Boxenplätze
  addStatic(lineMat, ribbon(track, {
    dA: () => sideP * (pit.laneIn + 5.9), dB: () => sideP * (pit.laneIn + 6.1), lat: 1, heightFn: () => 0.012,
    include: (i) => track.inRange(P[i].s, pit.limitFrom, pit.limitTo)
  }));
  const pitBoxMarks = [];
  for (const b of pit.boxes) {
    const c = track.pointAt(b.s, b.d);
    const g = new THREE.PlaneGeometry(4.2, 7.4); g.rotateX(-Math.PI / 2);
    const frame = new THREE.EdgesGeometry(g);
    void frame;
    // Rahmen aus 4 Streifen
    const strips = [];
    for (const [w, l, ox, oz] of [[4.4, 0.15, 0, 3.7], [4.4, 0.15, 0, -3.7], [0.15, 7.4, 2.2, 0], [0.15, 7.4, -2.2, 0]]) {
      const s = new THREE.PlaneGeometry(w, l); s.rotateX(-Math.PI / 2); s.translate(ox, 0, oz); strips.push(s);
    }
    const mg = mergeGeometries(strips);
    mg.rotateY(c.heading + Math.PI / 2);
    mg.translate(c.x, c.y + 0.015, c.z);
    pitBoxMarks.push(mg);
  }
  addStatic(lineMat, mergeGeometries(pitBoxMarks));
  /* --------------------------- Start/Ziel: Linie, Brücke, Startampel, Startplätze */
  const startLights = [];
  {
    const c0 = track.pointAt(0, 0);
    const chk = new THREE.PlaneGeometry(rh * 2, 1.2); chk.rotateX(-Math.PI / 2);
    const uvs = chk.attributes.uv; for (let k = 0; k < uvs.count; k++) uvs.setXY(k, uvs.getX(k) * rh, uvs.getY(k) * 0.6);
    chk.rotateY(c0.heading); chk.translate(c0.x, c0.y + 0.013, c0.z);
    const ct = checkerTex(); ct.repeat.set(1, 1);
    group.add(new THREE.Mesh(chk, new THREE.MeshStandardMaterial({ map: ct, roughness: 0.7 })));
    // Brücke über die Strecke
    const span = (P[0].wallL + P[0].wallR) + 8;
    const gantry = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 1.6, 1.4), darkMat);
    beam.position.y = 8.2; gantry.add(beam);
    const bannerT = bannerTex('GiG-Race', '#c8102e', '#ffffff');
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.7, 1.3), new THREE.MeshStandardMaterial({ map: bannerT, emissive: 0xffffff, emissiveMap: bannerT, emissiveIntensity: 0.25 }));
    banner.position.set((P[0].wallR - P[0].wallL) / 2 * 0, 8.2, -0.72); banner.rotation.y = Math.PI;
    gantry.add(banner);
    const banner2 = banner.clone(); banner2.position.z = 0.72; banner2.rotation.y = 0; gantry.add(banner2);
    // Die Stützen kommen aus der global geprüften Kulissenplanung.
    // Startampel: 5 Lampenpaare, Blick gegen die Fahrtrichtung
    const lampOff = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0x000000, roughness: 0.3 });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.2, 0.5), darkMat);
    housing.position.set(0, 6.6, -0.6); gantry.add(housing);
    for (let k = 0; k < 5; k++) {
      const m = lampOff.clone();
      for (const row of [0, 1]) {
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), m);
        lamp.position.set(-1.8 + k * 0.9, 6.35 + row * 0.5, -0.86); lamp.rotation.y = Math.PI;
        gantry.add(lamp);
      }
      startLights.push(m);
    }
    // Position: die Brücke steht 0,5 m hinter der Linie; lokal +Z = Fahrtrichtung
    const off = (P[0].wallR - P[0].wallL) / 2;
    const cc = track.pointAt(0.5, off);
    gantry.position.set(cc.x, cc.y, cc.z);
    gantry.rotation.y = cc.heading;
    gantry.traverse(o => { if (o.isMesh) o.castShadow = true; });
    group.add(gantry);
    // Startplätze (weiße Winkel)
    const marks = [];
    for (let k = 0; k < 12; k++) {
      const g = track.gridSlot(k);
      const a = new THREE.PlaneGeometry(2.6, 0.18); a.rotateX(-Math.PI / 2); a.translate(0, 0, 1.9);
      const b = new THREE.PlaneGeometry(0.18, 0.9); b.rotateX(-Math.PI / 2); b.translate(-1.2, 0, 1.5);
      const c = new THREE.PlaneGeometry(0.18, 0.9); c.rotateX(-Math.PI / 2); c.translate(1.2, 0, 1.5);
      const m = mergeGeometries([a, b, c]);
      m.rotateY(g.heading); m.translate(g.x, g.y + 0.012, g.z);
      marks.push(m);
    }
    addStatic(lineMat, mergeGeometries(marks));
  }

  /* --------------------------- Gelände */
  const b = track.bounds;
  const margin = 700;
  const gx0 = b.minX - margin, gx1 = b.maxX + margin, gz0 = b.minZ - margin, gz1 = b.maxZ + margin;
  const cell = gfx.terrain;
  const nx = Math.ceil((gx1 - gx0) / cell), nz = Math.ceil((gz1 - gz0) / cell);
  const baseY = (b.minY + b.maxY) / 2;
  const hint = { seg: -1 };
  const proj = {};
  const tpos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const tcol = new Float32Array((nx + 1) * (nz + 1) * 3);
  const tuv = new Float32Array((nx + 1) * (nz + 1) * 2);
  let terrainReach = 140;
  for (const p of P) terrainReach = Math.max(terrainReach, Math.max(p.wallL, p.wallR) + 140);
  const terrainH = (x, z) => {
    let hills = (vnoise(x * 0.004, z * 0.004) - 0.5) * 60 + (vnoise(x * 0.015, z * 0.015) - 0.5) * 10;
    if (theme === 'forest') hills *= 1.5;
    if (theme === 'coast') {
      // Meer auf einer Seite: Gelände fällt nach Süden (z groß) ab
        hills = hills * 0.5 + Math.min(0, -(z - b.maxZ - 80) * 0.12);
        const sea = smoothstep(b.maxZ + 60, b.maxZ + 150, z);
        hills = hills * (1 - sea) - 18 * sea;
    }
    const far = baseY + hills;
    // Außerhalb dieser Hülle ist die Abblendung garantiert vollständig.
    if (x < b.minX - terrainReach || x > b.maxX + terrainReach || z < b.minZ - terrainReach || z > b.maxZ + terrainReach) return { y: far, nearTrack: false };
    track.project(x, z, hint, proj);
    const a = P[proj.i0], c = P[proj.i1];
    const ty = a.y + (c.y - a.y) * proj.t;
    const wall = proj.d > 0 ? Math.max(a.wallR, c.wallR) : Math.max(a.wallL, c.wallL);
    const ad = Math.abs(proj.d);
    const t = smoothstep(wall + 4, wall + 140, ad);
    return { y: (ty - 0.35) * (1 - t) + far * t, nearTrack: ad < wall + 6 };
  };
  let k = 0;
  for (let j = 0; j <= nz; j++) {
    hint.seg = -1;
    for (let i = 0; i <= nx; i++) {
      const x = gx0 + i * cell, z = gz0 + j * cell;
      const h = terrainH(x, z);
      tpos[k * 3] = x; tpos[k * 3 + 1] = h.y; tpos[k * 3 + 2] = z;
      const n = vnoise(x * 0.02, z * 0.02);
      const mowing = h.nearTrack && Math.floor(x * 0.12 + z * 0.04) % 2 === 0 ? 0.92 : 1;
      let r = (0.85 + n * 0.25) * mowing, g2 = (0.9 + n * 0.2) * mowing, bl = (0.8 + n * 0.2) * mowing;
      if (theme === 'valley' && vnoise(x * 0.006 + 50, z * 0.006) > 0.62) { r *= 1.25; g2 *= 1.05; bl *= 0.7; } // Felder
      if (theme === 'coast') {
        if (h.y < baseY - 8) { r = 1.6; g2 = 1.45; bl = 1.0; } // Sand
      }
      tcol[k * 3] = r; tcol[k * 3 + 1] = g2; tcol[k * 3 + 2] = bl;
      tuv[k * 2] = x * 0.08; tuv[k * 2 + 1] = z * 0.08;
      k++;
    }
  }
  // Gelände unter Fahrbahn/Auslauf sicher absenken: jede Gitterzelle, in der Straße liegt,
  // bekommt an allen vier Ecken höchstens (tiefste Straßenhöhe in der Zelle − 0,15 m).
  // So kann die lineare Interpolation über 6–9-m-Zellen nie Gras durch den Asphalt drücken.
  {
    const nS = P.length;
    for (let s = 0; s < nS; s++) {
      const a = P[s], c = P[(s + 1) % nS];
      const segLen = Math.hypot(c.x - a.x, c.z - a.z);
      const steps = Math.max(1, Math.ceil(segLen / 1.0));
      for (let q = 0; q < steps; q++) {
        const f = q / steps;
        const px = a.x + (c.x - a.x) * f, pz = a.z + (c.z - a.z) * f, py = a.y + (c.y - a.y) * f;
        const rx = a.rx + (c.rx - a.rx) * f, rz = a.rz + (c.rz - a.rz) * f;
        const nxv = a.nx + (c.nx - a.nx) * f, nyv = a.ny + (c.ny - a.ny) * f, nzv = a.nz + (c.nz - a.nz) * f;
        const dL = -Math.min(a.wallL, track.roadHalf + 6), dR = Math.min(a.wallR, track.roadHalf + 6);
        for (let d = dL; d <= dR + 1e-6; d += 0.75) {
          const x = px + rx * d, z = pz + rz * d;
          const yr = py - (nxv * rx * d + nzv * rz * d) / nyv - 0.15;
          const ci = Math.floor((x - gx0) / cell), cj = Math.floor((z - gz0) / cell);
          if (ci < 0 || cj < 0 || ci >= nx || cj >= nz) continue;
          for (const [oi, oj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const v = ((cj + oj) * (nx + 1) + ci + oi) * 3 + 1;
            if (tpos[v] > yr) tpos[v] = yr;
          }
        }
      }
    }
  }
  const tidx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b2 = a + 1, c = a + nx + 1, d = c + 1;
    tidx.push(a, c, b2, b2, c, d);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
  tg.setAttribute('uv', new THREE.BufferAttribute(tuv, 2));
  tg.setIndex(tidx);
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, groundMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  let waves = null;
  if (theme === 'coast' || theme === 'valley') {
    if (gfx.details) { waves = waveNormal(); waves.repeat.set(800, 800); }
    const water = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000),
      new THREE.MeshStandardMaterial({ color: theme === 'coast' ? 0x1d6e91 : 0x2e5d73, roughness: 0.18, metalness: 0.25, normalMap: waves }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = baseY - (theme === 'coast' ? 14 : 26);
    group.add(water);
  }

  buildScenery(track, group, gfx, terrainH, tod === 'night');

  /* --------------------------- statische Geometrie zusammenführen */
  for (const [material, geos] of statics) {
    const clean = geos.filter(Boolean).map(g => {
      const ng = g.index ? g.toNonIndexed() : g;
      for (const key of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) ng.deleteAttribute(key);
      if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
      if (!ng.attributes.normal) ng.computeVertexNormals();
      return ng;
    });
    // Farbattribut vereinheitlichen
    const needColor = clean.some(g => g.attributes.color);
    for (const g of clean) if (needColor && !g.attributes.color) {
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    } else if (!needColor && g.attributes.color) g.deleteAttribute('color');
    const merged = mergeGeometries(clean);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.receiveShadow = true;
    mesh.castShadow = material === concreteMat || material === roofMat || material === railMat;
    group.add(mesh);
  }

  /* --------------------------- API */
  const tmp = new THREE.Vector3();
  return {
    group, sun, fog, sky,
    background: fogColor,
    isNight: tod === 'night',
    exposure: tod === 'night' ? 0.95 : tod === 'evening' ? 0.75 : 0.62,
    /** Schatten-Kamera folgt dem Fokuspunkt */
    update(focus) {
      if (waves) waves.offset.x = (performance.now() * 0.000002) % 1;
      tmp.copy(lightDir).multiplyScalar(150);
      sun.position.copy(focus).add(tmp);
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
    },
    /** n = Anzahl roter Lampenpaare (0–5) */
    setStartLights(n) {
      startLights.forEach((m, i) => {
        const on = i < n;
        m.emissive.setHex(on ? 0xff1010 : 0x000000);
        m.emissiveIntensity = on ? 3 : 0;
        m.color.setHex(on ? 0xff2020 : 0x220000);
      });
    },
    dispose() {
      const geometries = new Set(), materials = new Set(), textures = new Set();
      group.traverse(o => {
        if (o.geometry) geometries.add(o.geometry);
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) materials.add(m);
          if (o.userData.srcMat) materials.add(o.userData.srcMat);
        }
      });
      for (const m of materials) for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
      for (const texture of textures) texture.dispose();
      for (const material of materials) material.dispose();
      for (const geometry of geometries) geometry.dispose();
    }
  };
}
