/*
 * GiG-Race – grafischer Aufbau einer Strecke: Fahrbahn mit Gummiabrieb, Kerbs, Auslauf, Kies, Leitplanken, Reifenstapel,
 * Banden, Boxenanlage, Startbrücke, echtes Gelände in Kacheln, Himmel und Licht.
 * Bilder und Geodaten kommen fertig geladen herein (assets.js), damit der Aufbau selbst ohne Warten läuft.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { randomSeed } from './sceneryPlan.js';
import { fenceMaterial, canvasTexture } from './textures.js';
import { buildScenery } from './scenery.js';
import { addSurfaceDetails } from './surfaceDetails.js';
import { buildSurroundings, heightAt, landAt } from './surroundings.js';
import { buildPit, pitSpan } from './pitBuilding.js';
import { buildRidge } from './ridge.js';

const DS = 2;

/* ------------------------------------------------------------ Gezeichnete Bilder */
const canvasTex = (w, h, draw) => canvasTexture(w, h, draw);
/** Schutzplanke mit drei Wellen und Pfosten (ein Bild = 4 m) */
const railTex = () => canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#4d5256'; g.fillRect(0, 0, w, h);
  for (let b = 0; b < 3; b++) {
    const y = 4 + b * 41, s = g.createLinearGradient(0, y, 0, y + 37);
    [[0, '#8f979c'], [0.18, '#dfe3e5'], [0.36, '#9aa2a7'], [0.5, '#6f777c'], [0.64, '#a9b1b5'], [0.82, '#e4e8ea'], [1, '#7b8388']].forEach(([o, c]) => s.addColorStop(o, c));
    g.fillStyle = s; g.fillRect(0, y, w, 37);
    g.fillStyle = 'rgba(30,34,38,.55)'; for (const x of [12, 140]) g.fillRect(x, y + 16, 5, 5);
  }
  g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, 0, 3, h);
});
/** Reifenstapel hinter einem Förderband (ein Bild = 4 m) */
const tyreTex = () => canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) {
    const s = g.createLinearGradient(x * 32, 0, x * 32 + 32, 0); s.addColorStop(0, '#101112'); s.addColorStop(0.5, '#3a3c3f'); s.addColorStop(1, '#0e0f10');
    g.fillStyle = s; g.fillRect(x * 32 + 1, y * 26 + 2, 30, 22);
  }
  for (let x = 0; x < 4; x++) { g.fillStyle = x % 2 ? '#d8d8d4' : '#b3202a'; g.fillRect(x * 64, 34, 64, 60); }
  g.fillStyle = 'rgba(0,0,0,.25)'; for (let x = 0; x < 4; x++) g.fillRect(x * 64, 34, 2, 60);
});
/** Werbebanden erfundener Marken, acht Felder zu je 8 m */
const BOARDS = [['NORDWERK', '#14181d', '#f2f3f1'], ['VELORA', '#1d56a8', '#ffffff'], ['APEXORA', '#f2f2ee', '#c8202a'], ['GiG-Race', '#c8202a', '#ffffff'], ['HALCYON OIL', '#e6a51c', '#17191c'], ['STRATOS', '#eef1f2', '#17456b'], ['KESTREL', '#0f5a3e', '#f4f4ee'], ['MERIDIAN', '#22262c', '#e9b93a']];
const boardTex = () => canvasTex(2048, 64, (g, w, h) => {
  BOARDS.forEach(([name, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(i * 256, 0, 256, h); g.fillStyle = fg; g.font = 'italic 700 40px "IBM Plex Sans", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, i * 256 + 128, h / 2 + 2, 236);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * 256, 0, 2, h);
  });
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
function wallStrip(track, dFn, h, { from = 0, to = track.n, include, colorFn, base = -0.2, uScale = 0.25, flip = 1 } = {}) {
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
      uv.push(ii * DS * uScale * flip, 0, ii * DS * uScale * flip, 1);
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

/* ------------------------------------------------------------ Licht und Stimmung je Tageszeit */
// sun: [Azimut im Himmelsbild, Höhe] in Grad; sky = Helligkeit des Himmelsbilds vor der Tonwertkurve
const MOOD = {
  day: { sun: [214, 46], color: 0xfff1dc, power: 4.6, hemi: [0xd3e2f4, 0x84816c, 2.3], fog: 0xb4c2cf, sky: 1.5, exposure: 0.86 },
  evening: { sun: [218, 9], color: 0xffa564, power: 4.4, hemi: [0xc9c2dc, 0x86725f, 3.2], fog: 0xb19a96, sky: 1.35, exposure: 0.88 },
  night: { sun: [216, 60], color: 0xdfe8ff, power: 2.3, hemi: [0x8496c0, 0x444a56, 1.5], fog: 0x1b2433, sky: 0.75, exposure: 0.95 }
};
/** Farbton des Bodens je Bodenart, multipliziert mit der Grastextur */
const GROUND = [[1, 1, 1], [0.62, 0.66, 0.6], [0.16, 0.3, 0.75], [1.45, 1.22, 0.95], [1.02, 1, 1.08], [2.1, 1.65, 2.3], [1.15, 1.02, 1.9], [0.86, 0.86, 0.8]];
const THEME = { dunes: [1.25, 1.08, 1.15], park: [1.02, 1, 0.9], field: [0.95, 1.02, 0.9], alps: [0.92, 1.06, 0.9], ardennes: [0.88, 0.98, 0.88], eifel: [0.92, 0.98, 0.9], plain: [1.05, 1, 0.92] };

/* ------------------------------------------------------------ Gelände */
/** Höhe des Bodens: echtes Höhenmodell, neben der Strecke auf deren Höhe gezogen */
export function terrainSampler(track, place) {
  const P = track.p, pit = track.pit, b = track.bounds, hint = { seg: -1 }, proj = {};
  const reach = 110;
  return (x, z, room = 4) => {
    const far = heightAt(place, x, z);
    if (x < b.minX - reach * 2 || x > b.maxX + reach * 2 || z < b.minZ - reach * 2 || z > b.maxZ + reach * 2) return { y: far, nearTrack: false, dist: 999 };
    track.project(x, z, hint, proj);
    if (Math.abs(proj.d) < 220) { hint.seg = -1; track.project(x, z, hint, proj); }     // nahe Streckenteile nicht verwechseln
    const a = P[proj.i0], c = P[proj.i1], ty = a.y + (c.y - a.y) * proj.t, ad = Math.hypot(x - a.x - (c.x - a.x) * proj.t, z - a.z - (c.z - a.z) * proj.t);
    let wall = proj.d > 0 ? Math.max(a.wallR, c.wallR) : Math.max(a.wallL, c.wallL);
    if (proj.d * pit.side > 0 && track.inRange(proj.s, pit.wallFrom, pit.wallTo)) wall = pit.laneOut + 46;   // ebenes Fahrerlager
    const t = smoothstep(wall + room, wall + room + 60, ad);
    return { y: (ty - 0.35) * (1 - t) + far * t, nearTrack: ad < wall + 5, dist: ad - wall };
  };
}

/** Boden in Kacheln: fein an der Strecke, grob in der Ferne; Schürzen verdecken die Nähte */
function buildTerrain(track, place, gfx, group, mat, theme) {
  const fine = gfx.terrain, TILE = 288, coarse = 36, room = 2 + fine * 1.5, sample = terrainSampler(track, place), tone = THEME[theme] || [1, 1, 1];
  const x1 = place.x0 + (place.nx - 1) * place.cell, z1 = place.z0 + (place.nz - 1) * place.cell;
  // In Haarnadeln reicht die Auslaufzone bis an einen höher liegenden Streckenteil heran:
  // der Boden muss unter jeder Auslaufzone bleiben, nicht nur unter der nächstgelegenen.
  const reach = fine * 1.1, verge = new Map(), cellOf = (x, z) => Math.floor(x / reach) * 100003 + Math.floor(z / reach);
  for (let i = 0; i < track.n; i += 2) {
    const p = track.p[i];
    for (const side of [-1, 1]) for (let d = track.roadHalf, end = (side > 0 ? p.wallR : p.wallL) + 1.5; ; d = Math.min(end, d + 4)) {
      const x = p.x + p.rx * side * d, z = p.z + p.rz * side * d, key = cellOf(x, z);
      if (!verge.has(key)) verge.set(key, []);
      verge.get(key).push(x, z, p.y - 0.35);
      if (d >= end) break;
    }
  }
  const under = (x, z, y) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = verge.get(cellOf(x + a * reach, z + b * reach)); if (!list) continue;
      for (let k = 0; k < list.length; k += 3) if (list[k + 2] < y && (list[k] - x) ** 2 + (list[k + 1] - z) ** 2 < reach * reach) y = list[k + 2];
    }
    return y;
  };
  const busy = new Set(), R = 90;
  for (let i = 0; i < track.n; i += 8) { const p = track.p[i]; for (const dx of [-R, 0, R]) for (const dz of [-R, 0, R]) busy.add(Math.floor((p.x + dx - place.x0) / TILE) + ':' + Math.floor((p.z + dz - place.z0) / TILE)); }
  for (let tz = 0; place.z0 + tz * TILE < z1; tz++) for (let tx = 0; place.x0 + tx * TILE < x1; tx++) {
    const near = busy.has(tx + ':' + tz), n = Math.max(2, Math.round(TILE / (near ? fine : coarse))), c = TILE / n, w = n + 3;
    const pos = new Float32Array(w * w * 3), col = new Float32Array(w * w * 3), uv = new Float32Array(w * w * 2), idx = [];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const u = Math.min(n, Math.max(0, i - 1)), v = Math.min(n, Math.max(0, j - 1)), skirt = u !== i - 1 || v !== j - 1;
      const x = place.x0 + tx * TILE + u * c, z = place.z0 + tz * TILE + v * c, h = sample(x, z, room), k = j * w + i;
      pos[k * 3] = x; pos[k * 3 + 1] = under(x, z, h.y) - (skirt ? 5 : 0); pos[k * 3 + 2] = z; uv[k * 2] = x * 0.11; uv[k * 2 + 1] = z * 0.11;
      let r = 0, g = 0, b = 0;                                    // Bodenart über fünf Punkte gemittelt, sonst sieht man Klötzchen
      for (const [ox, oz] of [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]]) { const q = GROUND[h.nearTrack || h.dist < 14 ? 0 : landAt(place, x + ox, z + oz)]; r += q[0] / 5; g += q[1] / 5; b += q[2] / 5; }
      const m = 0.82 + vnoise(x * 0.02, z * 0.02) * 0.2 + vnoise(x * 0.11, z * 0.11) * 0.16 + (gfx.details ? (vnoise(x * 0.003, z * 0.003) - 0.5) * 0.32 : 0), dry = vnoise(x * 0.007 + 40, z * 0.007) * 0.22;
      col[k * 3] = r * (m + dry) * tone[0]; col[k * 3 + 1] = g * m * tone[1]; col[k * 3 + 2] = b * (m - dry * 0.4) * tone[2];
      if (i < w - 1 && j < w - 1) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    // Normalen der Schürze wie am Rand, sonst zeichnen sich die Kacheln ab
    const N = geo.attributes.normal; for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const a = Math.min(w - 3, Math.max(2, i)), b = Math.min(w - 3, Math.max(2, j)); if (a !== i || b !== j) N.copyAt(j * w + i, N, b * w + a); }
    const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = 'gelaende'; group.add(mesh);
  }
  return sample;
}

/* ------------------------------------------------------------ Hauptfunktion */
export function buildTrackScene(track, opts = {}) {
  const tod = MOOD[opts.timeOfDay] ? opts.timeOfDay : 'day', mood = MOOD[tod], night = tod === 'night', assets = opts.assets, theme = track.def.theme;
  const gfx = Object.assign({ shadows: 1, trees: 1, terrain: 9, details: true, sky: true, drawDist: 2600, simpleMaterials: false }, opts.gfx || {});
  const group = new THREE.Group(), P = track.p, N = track.n, rh = track.roadHalf, pit = track.pit, sideP = pit.side, line = track.line, rich = gfx.details;
  const statics = new Map();
  const addStatic = (material, geo) => { if (!statics.has(material)) statics.set(material, []); statics.get(material).push(geo); };

  /* --------------------------- Himmel & Licht */
  const az = THREE.MathUtils.degToRad(mood.sun[0]), el = THREE.MathUtils.degToRad(mood.sun[1]);
  const lightDir = new THREE.Vector3(-Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  // Das Himmelsbild reicht vom Scheitel bis gut 6° unter den Horizont
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24, 0, Math.PI * 2, 0, Math.PI * 548 / 1024),
    new THREE.MeshBasicMaterial({ map: assets.sky, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false, color: new THREE.Color().setScalar(mood.sky) }));
  sky.renderOrder = -10; sky.frustumCulled = false;
  sky.onBeforeRender = (r, s, cam) => { sky.position.setFromMatrixPosition(cam.matrixWorld); sky.updateMatrixWorld(); };   // je Ansicht mittig, auch im Splitscreen
  sky.name = 'himmel'; sky.visible = gfx.sky !== false; group.add(sky);
  const hemi = new THREE.HemisphereLight(...mood.hemi); group.add(hemi);
  const sun = new THREE.DirectionalLight(mood.color, mood.power);
  sun.castShadow = gfx.shadows > 0;
  const sm = gfx.shadows >= 2 ? 4096 : 2048, sc = sun.shadow.camera;
  sun.shadow.mapSize.set(sm, sm);
  sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 420;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  group.add(sun); group.add(sun.target);
  const fog = new THREE.Fog(mood.fog, gfx.drawDist * 0.12, gfx.drawDist * (night ? 0.8 : 1.25));

  /* --------------------------- Materialien */
  const std = (o) => new THREE.MeshStandardMaterial(o), off = (k) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k });
  const asphalt = { map: assets.asphalt, normalMap: assets.asphaltN || null, normalScale: new THREE.Vector2(0.6, 0.6), vertexColors: true, metalness: 0 };
  const asphaltMat = std({ ...asphalt, roughness: 0.88, ...off(2) });
  const laneMat = std({ ...asphalt, roughness: 0.8, ...off(2) });
  const lineMat = std({ color: 0xe9e9e4, roughness: 0.65, ...off(3) }), yellowMat = std({ color: 0xe0b21e, roughness: 0.65, ...off(3) });
  const curbMat = std({ vertexColors: true, roughness: 0.55, ...off(2) });
  const grassMat = std({ map: assets.grass, normalMap: assets.grassN || null, vertexColors: true, roughness: 1 });
  const gravelMat = std({ map: assets.gravel, roughness: 1, vertexColors: true, ...off(1) });
  const railMat = std({ map: railTex(), metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide });
  const tyreMat = std({ map: tyreTex(), roughness: 0.9, side: THREE.DoubleSide });
  const boards = boardTex(), boardMat = std({ map: boards, roughness: 0.6, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: boards, emissiveIntensity: night ? 0.45 : 0.04 });
  const concreteMat = std({ map: assets.concrete, color: 0xe2e2de, roughness: 0.9, side: THREE.DoubleSide });
  const darkMat = std({ color: 0x202226, roughness: 0.8, side: THREE.DoubleSide });
  const poleMat = std({ color: 0x8a9296, metalness: 0.5, roughness: 0.5 });
  const fenceMat = rich ? fenceMaterial() : null;

  /* --------------------------- Fahrbahn: zwei Maßstäbe Helligkeit, Gummi auf der Ideallinie, heller Rand */
  const inPit = (i, more = 0) => track.inRange(P[i].s, pit.entryS - more, pit.exitS + more);
  addStatic(asphaltMat, ribbon(track, {
    dA: () => -rh, dB: () => rh, lat: rich ? 24 : 8, uvFn: (i, t, d) => [d * 0.22, i * DS * 0.22],
    colorFn: (i, t, d) => {
      const dl = Math.abs(d - line[i].d), braking = opts.profile ? Math.max(0, opts.profile[i] - opts.profile[(i + 30) % N]) / 30 : 0;
      // breit und weich: schmalere Verläufe als zwei Punktabstände ergeben harte Kanten
      const rubber = Math.exp(-dl * dl / 7) * (0.24 + Math.min(0.16, braking)), groove = Math.exp(-Math.pow((dl - 0.9) / 0.8, 2)) * 0.05;
      const macro = rich ? (vnoise(i * 0.021, d * 0.4) - 0.5) * 0.2 + (vnoise(i * 0.004 + 9, d * 0.1) - 0.5) * 0.22 : 0;
      const section = rich ? (hash(Math.floor(P[i].s / 180)) - 0.5) * 0.16 : 0;
      const v = 1.02 - rubber - groove + macro + section + smoothstep(rh - 1.6, rh, Math.abs(d)) * 0.16;
      return [v, v * 0.995, v * 0.985];
    }
  }));
  if (rich) addSurfaceDetails(track, ribbon, addStatic, opts.profile);
  for (const side of [-1, 1]) addStatic(lineMat, ribbon(track, {
    dA: () => side * (rh - 0.4), dB: () => side * (rh - 0.22), heightFn: () => 0.006,
    include: (i) => !(side === sideP && (track.inRange(P[i].s, pit.entryS + 10, pit.wallFrom) || track.inRange(P[i].s, pit.wallTo, pit.exitS - 10)))
  }));

  /* --------------------------- Kerbs in den Farben der Strecke, zum Rand hin gewölbt */
  const curbCols = (track.def.curbs || ['#c8202a', '#eeeeea']).map(c => new THREE.Color(c));
  for (const side of [-1, 1]) addStatic(curbMat, ribbon(track, {
    dA: () => side * rh, dB: () => side * (rh + 1.3), lat: rich ? 6 : 2, flatColors: true, include: (i) => side > 0 ? P[i].curbR : P[i].curbL,
    heightFn: (i, d) => 0.045 * Math.sin(Math.PI * Math.min(1, Math.max(0, (Math.abs(d) - rh) / 1.3)) ** 0.7) + 0.004,
    colorFn: (i, t) => {
      const c = curbCols[i % curbCols.length], v = 0.86 + vnoise(i * 0.7, side) * 0.14;
      const wear = rich ? (1 - t) * (0.12 + vnoise(i * 0.37, side) * 0.25) : 0;
      return [c.r * v * (1 - wear) + wear * 0.19, c.g * v * (1 - wear) + wear * 0.18, c.b * v * (1 - wear) + wear * 0.16];
    }
  }));

  /* --------------------------- Auslauf: Randstreifen, Gras, Kies */
  // Innenseite enger Kurven: Bänder enden vor dem Kurvenmittelpunkt, sonst klappen sie um
  const innerLim = { '-1': new Float32Array(N), '1': new Float32Array(N) };
  for (const side of [-1, 1]) for (let i = 0; i < N; i++) {
    let k = 0; for (let j = -12; j <= 12; j++) k = Math.max(k, P[(i + j + N) % N].k * side);
    innerLim[side][i] = k > 1e-4 ? Math.max(rh + 2.4, 0.8 / k) : 1e9;
  }
  const tone = THEME[theme] || [1, 1, 1];
  for (const side of [-1, 1]) {
    const wall = (i) => Math.min(side > 0 ? P[i].wallR : P[i].wallL, innerLim[side][i] - 1.5), curb = (i) => side > 0 ? P[i].curbR : P[i].curbL;
    const verge = i => rh + 2.2 + (rich ? (vnoise(i * 0.31, side) - 0.5) * 0.22 : 0);
    addStatic(asphaltMat, ribbon(track, { dA: (i) => side * (curb(i) ? rh + 1.3 : rh), dB: i => side * verge(i), heightFn: () => 0.002, uvFn: (i, t, d) => [d * 0.22, i * DS * 0.22],
      colorFn: (i, t) => { const v = 1.12 - t * 0.12; const dust = rich ? t * t * 0.13 : 0; return [v + dust, v + dust * 0.6, v * 0.97]; } }));
    addStatic(grassMat, ribbon(track, { dA: i => side * verge(i), dB: (i) => side * (wall(i) + 1.5), lat: rich ? 4 : 2, heightFn: (i, d, t) => -0.02 - t * 0.04,
      uvFn: (i, t, d) => { const p = P[i]; return [(p.x + p.rx * d) * 0.11, (p.z + p.rz * d) * 0.11]; },
      colorFn: (i, t, d) => {
        const x = P[i].x + P[i].rx * d, z = P[i].z + P[i].rz * d;
        const macro = rich ? (vnoise(x * 0.009, z * 0.009) - 0.5) * 0.5 : 0;
        const cut = rich ? (Math.floor((Math.abs(d) - rh) / 2.5) % 2 ? 0.07 : -0.04) * (1 - t) : (Math.floor(P[i].s / 9) % 2 ? 0.05 : 0);
        const m = 0.95 + vnoise(i * 0.06, t * 3 + side * 7) * 0.26 + cut + macro, worn = t < 0.1 ? 0.12 : 0;
        return [(m + worn) * tone[0], m * tone[1], (m - (rich ? worn * 0.5 : 0)) * tone[2]];
      } }));
    // Kiesbett läuft an beiden Enden schräg aus
    const bed = (i) => side > 0 ? P[i].gravelR : P[i].gravelL, taper = (i) => { for (let k = 1; k < 14; k++) if (!bed((i + k) % N) || !bed((i - k + N) % N)) return smoothstep(0, 14, k); return 1; };
    addStatic(gravelMat, ribbon(track, { dA: () => side * (rh + 3.5), dB: (i) => side * (rh + 3.6 + (wall(i) - rh - 4.8) * taper(i)), lat: rich ? 4 : 2, heightFn: (i, d, t) => 0.012 + (rich ? (vnoise(i * 0.5, t * 9) - 0.5) * 0.03 : 0),
      uvFn: (i, t, d) => { const p = P[i]; return [(p.x + p.rx * d) * 0.3, (p.z + p.rz * d) * 0.3]; }, colorFn: (i, t) => { const v = 0.86 + vnoise(i * 0.12, t * 4) * 0.2; const rake = rich ? Math.cos(t * 70) * 0.035 + (vnoise(i * 0.009, t) - 0.5) * 0.18 : 0; return [v + rake, (v + rake) * 0.97, (v + rake) * 0.9]; },
      include: (i) => (side > 0 ? P[i].gravelR : P[i].gravelL) && wall(i) - 1.2 > rh + 4 }));
  }

  /* --------------------------- Umgebung aus Geodaten */
  const terrainH = buildTerrain(track, assets.place, gfx, group, grassMat, theme);
  const plan = buildSurroundings(track, group, assets, gfx, terrainH, tod);
  group.add(buildRidge(track, theme, tod, assets.place));

  /* --------------------------- Schutzplanken, Reifenstapel, Banden, Fangzaun */
  const house = pitSpan(track), standNear = new Uint8Array(N);
  for (const s of plan.stands) for (let i = 0; i < N; i++) if (Math.hypot(P[i].x - s.x, P[i].z - s.z) < s.len / 2 + 45) standNear[i] = 1;
  for (const side of [-1, 1]) {
    const wall = (i) => side > 0 ? P[i].wallR : P[i].wallL, gravel = (i) => side > 0 ? P[i].gravelR : P[i].gravelL;
    const closed = (i) => side === sideP && track.inRange(P[i].s, house.from - 2, house.to + 22);                          // dort steht das Boxengebäude
    const post = (i) => wall(i) < innerLim[side][i];
    addStatic(railMat, wallStrip(track, (i) => side * wall(i), 1.0, { base: 0.02, include: (i) => !closed(i) && !gravel(i) }));
    addStatic(tyreMat, wallStrip(track, (i) => side * (wall(i) - 0.1), 1.15, { base: -0.05, include: (i) => gravel(i) && !closed(i) }));
    if (rich) addStatic(tyreMat, ribbon(track, { dA: (i) => side * (wall(i) - 0.1), dB: (i) => side * (wall(i) + 1), heightFn: () => 1.14, uvFn: (i, t) => [i * 0.5, 0.02 + t * 0.2], include: (i) => gravel(i) && !closed(i) && post(i) }));
    const advert = (i) => !closed(i) && !gravel(i) && !(side === sideP && inPit(i)) && Math.abs(P[i].k) < 0.02 && (standNear[i] || Math.floor(P[i].s / 64) % 5 < 2);
    addStatic(boardMat, wallStrip(track, (i) => side * (wall(i) - 0.14), 1.0, { base: 0.08, uScale: 1 / 64, include: advert, flip: side }));
    const fenced = (i) => !closed(i) && post(i) && (standNear[i] || gravel(i) || track.inRange(P[i].s, -260, 260));
    if (fenceMat) {
      addStatic(fenceMat, wallStrip(track, (i) => side * (wall(i) + 0.35), 3.6, { base: 0.9, include: fenced }));
      for (let i = 0; i < N; i += 3) if (fenced(i)) { const c = track.pointAt(P[i].s, side * (wall(i) + 0.42)), g = new THREE.BoxGeometry(0.09, 3.7, 0.09); g.translate(c.x, c.y + 1.8, c.z); addStatic(poleMat, g); }
    }
  }

  /* --------------------------- Boxenmauer und Boxenanlage */
  {
    const inc = (i) => track.inRange(P[i].s, pit.wallFrom, pit.wallTo), d0 = (rh + 2.6) * sideP;
    for (const e of [-0.25, 0.25]) addStatic(concreteMat, wallStrip(track, () => d0 + e, 1.1, { include: inc, base: -0.1 }));
    addStatic(concreteMat, ribbon(track, { dA: () => d0 - 0.25, dB: () => d0 + 0.25, heightFn: () => 1.1, include: inc, closed: false }));
    addStatic(boardMat, wallStrip(track, () => d0 - 0.27 * sideP, 0.95, { include: inc, base: 0.15, uScale: 1 / 64, flip: sideP }));
    if (fenceMat) addStatic(fenceMat, wallStrip(track, () => d0, 2.6, { include: inc, base: 1.1 }));
  }
  buildPit(track, group, assets, gfx, tod, addStatic, { lane: laneMat, line: lineMat, yellow: yellowMat }, ribbon, wallStrip);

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

  buildScenery(track, group, gfx, terrainH, night);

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
    mesh.castShadow = gfx.shadows > 0 && (material === concreteMat || material === railMat || material === tyreMat);
    group.add(mesh);
  }

  /* --------------------------- API */
  const tmp = new THREE.Vector3();
  return {
    group, sun, fog, sky, background: mood.fog, isNight: night, exposure: mood.exposure,
    /** Himmel und Schatten-Kamera folgen dem Fokuspunkt */
    update(focus) {
      sun.position.copy(focus).add(tmp.copy(lightDir).multiplyScalar(170));
      sun.target.position.copy(focus); sun.target.updateMatrixWorld();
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
      for (const texture of textures) if (!texture.userData.keep) texture.dispose();   // gemeinsame Bilder bleiben geladen
      for (const material of materials) material.dispose();
      for (const geometry of geometries) geometry.dispose();
    }
  };
}
