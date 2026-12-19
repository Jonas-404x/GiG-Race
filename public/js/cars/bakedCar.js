/*
 * GiG-Race – Gebackene Karosserien (aus tools/bake-car.mjs) laden und Anbauteile als geschlossene Körper erzeugen.
 * Koordinaten wie beim Backen: x seitlich, y hoch (Boden 0), z vorwärts, z = 0 mittig zwischen den Achsen.
 */
import * as THREE from 'three';

const BAKED = new Map();

export function hasBaked(id) { return BAKED.has(id); }
export function getBaked(id) { return BAKED.get(id); }

/** Lädt Modelle (Browser: fetch). Fehlt eine Datei, bleibt das alte Modell aktiv. */
export async function preloadBaked(ids, base = '/models/') {
  await Promise.all(ids.map(async (id) => {
    try {
      const res = await fetch(base + id + '.bin', { cache: 'no-cache' });
      if (!res.ok) return;
      BAKED.set(id, parseBaked(await res.arrayBuffer()));
    } catch (e) { console.warn('Modell nicht geladen:', id, e); }
  }));
}

export function parseBaked(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'GT3M') throw new Error('Ungültige Modelldatei');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hlen)));
  const base = 8 + hlen + ((4 - ((8 + hlen) % 4)) % 4);
  const levels = header.levels.map(L => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, base + L.pos, L.nV * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(buf, base + L.nrm, L.nV * 3), 3, true));
    // Farbfaktor (Hohlräume dunkel) als Graustufe → Vertex-Farbe
    const f = new Uint8Array(buf, base + L.col, L.nV), col = new Uint8Array(L.nV * 3);
    for (let i = 0; i < L.nV; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f[i];
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, base + L.idx, L.nI), 1));
    g.computeBoundingSphere();
    return g;
  });
  const parts = header.parts.map(Pp => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, base + Pp.pos, Pp.nV * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(buf, base + Pp.nrm, Pp.nV * 3), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, base + Pp.uv, Pp.nV * 2), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, base + Pp.idx, Pp.nI), 1));
    g.computeBoundingSphere();
    return { mat: Pp.mat, geo: g };
  });
  return { header, levels, parts, meta: header.meta };
}

/* ================================================================ Anbauteile (alle geschlossen) */

/** Extrudiert eine 2D-Kontur (Punkte [a, b]) entlang einer Achse. plane: 'xz' (Draufsicht, Dicke in y), 'zy' (Seitenansicht, Dicke in x) */
function extrude(points, depth, plane, offset = 0, bevel = 0) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8, steps: 1
  });
  g.translate(0, 0, -depth / 2);
  if (plane === 'xz') { g.rotateX(Math.PI / 2); g.translate(0, offset, 0); }        // Kontur (x, z) → Dicke in y
  else if (plane === 'zy') { g.rotateY(-Math.PI / 2); g.translate(offset, 0, 0); }  // Kontur (z, y) → Dicke in x
  return g;
}
function boxAt(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
/** Flügelprofil (z, y) – Nase vorne (z+), dick 12 % */
function airfoil(chord, thick, n = 14) {
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, xc = (1 - Math.cos(t * Math.PI)) / 2;
    const yt = 5 * thick * (0.2969 * Math.sqrt(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ** 3 - 0.1036 * xc ** 4);
    const camber = 0.06 * Math.sin(Math.PI * xc) * chord; // Wölbung nach unten (Abtrieb)
    up.push([chord / 2 - xc * chord, -camber * 0.6 + yt * chord]);
    lo.push([chord / 2 - xc * chord, -camber * 0.6 - yt * chord]);
  }
  return [...up, ...lo.reverse().slice(1, -1)];
}

/** Teile der „Rosso Corsa“: { material: [Geometrien] } */
export function corsaParts() {
  const P = { carbon: [], trim: [], paint: [], chrome: [], tailGlow: [] };
  // --- Frontsplitter (Draufsicht-Kontur, 2,5 cm dick)
  const spl = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, x = -0.98 + t * 1.96;
    spl.push([x, 2.28 + 0.3 * Math.cos(x / 0.98 * Math.PI / 2) ** 0.6]);
  }
  spl.push([0.98, 2.0], [-0.98, 2.0]);
  P.carbon.push(extrude(spl, 0.025, 'xz', 0.085));
  // Splitter-Stützen
  for (const x of [-0.35, 0.35]) P.carbon.push(boxAt(0.02, 0.09, 0.18, x, 0.13, 2.38));
  // --- Canards (je Seite zwei)
  for (const s of [-1, 1]) {
    P.carbon.push(boxAt(0.2, 0.012, 0.13, s * 0.9, 0.30, 2.22, 0, s * 0.35, s * 0.12));
    P.carbon.push(boxAt(0.17, 0.012, 0.11, s * 0.9, 0.39, 2.16, 0, s * 0.35, s * 0.16));
  }
  // --- Seitenschweller-Blade
  for (const s of [-1, 1]) P.carbon.push(boxAt(0.07, 0.025, 1.6, s * 0.95, 0.1, 0.0));
  // --- Heckflügel: Hauptblatt + Gurney, Endplatten, Schwanenhals-Halter
  const span = 1.88, chord = 0.34;
  const main = extrude(airfoil(chord, 0.12), span, 'zy', 0);
  main.translate(0, 1.2, -2.05);
  P.carbon.push(main);
  P.carbon.push(boxAt(span, 0.03, 0.008, 0, 1.19, -2.225));         // Gurney
  for (const s of [-1, 1]) {
    const ep = extrude([[-1.86, 0.98], [-2.32, 0.98], [-2.32, 1.33], [-1.95, 1.33], [-1.82, 1.2]], 0.014, 'zy', s * (span / 2 + 0.007));
    P.carbon.push(ep);
    // Schwanenhals: greift von oben ans Blatt, Fuß auf dem Motordeckel
    const neck = extrude([
      [-1.72, 0.9], [-1.62, 0.9], [-1.86, 1.27], [-2.02, 1.31], [-2.12, 1.27], [-2.1, 1.22], [-1.98, 1.25], [-1.88, 1.22]
    ], 0.03, 'zy', s * 0.34);
    P.trim.push(neck);
  }
  // --- Diffusor-Finnen
  for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) P.carbon.push(boxAt(0.012, 0.2, 0.3, x, 0.18, -2.08));
  // --- Endrohre (geschlossene Zylinder)
  for (const x of [-0.13, 0.13]) {
    const g = new THREE.CylinderGeometry(0.055, 0.055, 0.14, 20); g.rotateX(Math.PI / 2); g.translate(x, 0.43, -2.2);
    P.chrome.push(g);
  }
  // --- Regenlicht
  P.tailGlow.push(boxAt(0.16, 0.03, 0.03, 0, 0.6, -2.205));
  // --- Antenne und Abschlepphaken
  P.trim.push(boxAt(0.01, 0.12, 0.01, 0, 1.22, -0.35));
  P.trim.push(boxAt(0.03, 0.05, 0.08, 0.5, 0.2, 2.42));
  return P;
}

/** Rohr zwischen zwei Punkten (geschlossener Zylinder) */
function tube(a, b, r, seg = 10) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  const m = A.add(B).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}
function capsule(a, b, r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = Math.max(0.001, A.distanceTo(B));
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  const m = A.add(B).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}
function sphereAt(r, x, y, z, ws = 18, hs = 12) { const g = new THREE.SphereGeometry(r, ws, hs); g.translate(x, y, z); return g; }

/**
 * Cockpit der „Rosso Corsa“ (Linkslenker: Fahrer auf +x).
 * Liefert feste Teile je Material, das Lenkrad (eigene Gruppe, dreht sich) und Punkte für Kamera und Arme.
 * Koordinaten wie die Karosserie: z = 0 mittig zwischen den Achsen, y = 0 am Boden.
 */
export function corsaInterior() {
  const D = 0.34;                                   // Fahrerposition seitlich
  const S = { alcantara: [], carbon: [], cage: [], screen: [], suit: [], helmet: [], visor: [], glove: [], red: [], trim: [] };
  // --- Schalensitz: Sitzfläche + Lehne (Seitenprofil) und hohe Seitenwangen
  const seat = [[-0.34, 0.2], [-0.33, 0.27], [-0.6, 0.3], [-0.7, 0.34], [-0.82, 0.78], [-0.86, 0.82], [-0.91, 0.8], [-0.8, 0.3], [-0.72, 0.2]];
  S.alcantara.push(extrude(seat, 0.4, 'zy', D, 0.015));
  for (const sx of [-1, 1]) {
    const wing = [[-0.36, 0.22], [-0.38, 0.38], [-0.62, 0.42], [-0.72, 0.5], [-0.8, 0.72], [-0.84, 0.8], [-0.92, 0.78], [-0.82, 0.3], [-0.72, 0.2]];
    S.carbon.push(extrude(wing, 0.03, 'zy', D + sx * 0.225, 0.006));
  }
  // Kopfstütze-Flügel (Halo-Schutz)
  S.carbon.push(boxAt(0.04, 0.14, 0.14, D + 0.16, 0.78, -0.8));
  // --- Fahrer: Helm, Visier, Rumpf, Oberarme, Beine
  S.helmet.push(sphereAt(0.13, D, 0.86, -0.7));
  const visor = new THREE.SphereGeometry(0.134, 18, 8, -0.95, 1.9, 1.15, 0.55); visor.rotateY(0); visor.translate(D, 0.86, -0.7);
  S.visor.push(visor);
  S.suit.push(capsule([D, 0.32, -0.55], [D, 0.68, -0.76], 0.15));             // Rumpf (angelehnt)
  S.suit.push(sphereAt(0.06, D, 0.76, -0.74));                               // Hals/Kragen (HANS)
  S.carbon.push(boxAt(0.3, 0.05, 0.14, D, 0.74, -0.78, -0.25));               // HANS-Bügel
  const shL = [D + 0.19, 0.66, -0.72], shR = [D - 0.19, 0.66, -0.72];
  const elL = [D + 0.24, 0.55, -0.42], elR = [D - 0.24, 0.55, -0.42];
  S.suit.push(capsule(shL, elL, 0.05), capsule(shR, elR, 0.05));
  for (const sx of [-1, 1]) {
    S.suit.push(capsule([D + sx * 0.1, 0.28, -0.45], [D + sx * 0.12, 0.42, 0.05], 0.075));   // Oberschenkel
    S.suit.push(capsule([D + sx * 0.12, 0.42, 0.05], [D + sx * 0.1, 0.24, 0.55], 0.055));    // Unterschenkel
    S.trim.push(boxAt(0.09, 0.1, 0.24, D + sx * 0.1, 0.22, 0.62, -0.5));                       // Schuhe
  }
  // --- Armaturenbrett, Instrumente, Mittelkonsole
  S.alcantara.push(boxAt(1.26, 0.11, 0.42, 0, 0.62, 0.66));
  S.carbon.push(boxAt(0.34, 0.14, 0.12, D, 0.71, 0.4, -0.35));               // Hutze über dem Display
  S.screen.push(boxAt(0.26, 0.1, 0.012, D, 0.7, 0.33, -0.35));                // Fahrerdisplay
  S.carbon.push(boxAt(0.2, 0.36, 0.5, 0.02, 0.38, 0.16));                    // Mittelkonsole
  S.screen.push(boxAt(0.13, 0.08, 0.01, 0.02, 0.58, 0.41, -0.6));
  for (let i = 0; i < 6; i++) S.red.push(boxAt(0.022, 0.012, 0.022, -0.04 + (i % 3) * 0.04, 0.565, 0.24 - Math.floor(i / 3) * 0.05));
  // Feuerlöscher auf der Beifahrerseite
  const ext = new THREE.CylinderGeometry(0.06, 0.06, 0.4, 14); ext.rotateX(Math.PI / 2); ext.translate(-0.36, 0.25, -0.2);
  S.red.push(ext);
  // --- Überrollkäfig (Hauptbügel, Dachrohre, A-Säulen, Türkreuz, Diagonale)
  const r = 0.019;
  const hoop = [[0.6, 0.2, -0.92], [0.52, 0.7, -0.92], [0.38, 0.9, -0.92], [-0.38, 0.9, -0.92], [-0.52, 0.7, -0.92], [-0.6, 0.2, -0.92]];
  for (let i = 0; i < hoop.length - 1; i++) S.cage.push(tube(hoop[i], hoop[i + 1], r));
  for (const sx of [-1, 1]) {
    const top0 = [sx * 0.38, 0.9, -0.92], top1 = [sx * 0.44, 1.0, -0.1], aBot = [sx * 0.6, 0.6, 0.62];
    S.cage.push(tube(top0, top1, r), tube(top1, aBot, r));
    S.cage.push(tube([sx * 0.6, 0.62, 0.6], [sx * 0.62, 0.2, 0.62], r));
    S.cage.push(tube([sx * 0.62, 0.35, -0.9], [sx * 0.64, 0.5, 0.55], r), tube([sx * 0.63, 0.55, -0.9], [sx * 0.64, 0.32, 0.55], r)); // Türkreuz
  }
  S.cage.push(tube([0.38, 0.9, -0.92], [-0.58, 0.25, -0.92], r));          // Diagonale im Hauptbügel
  S.cage.push(tube([0.44, 1.0, -0.1], [-0.44, 1.0, -0.1], r));             // Querrohr oben

  // --- Lenkrad (lokal: Radebene x/y, Achse z zum Fahrer = -z)
  const W = { carbon: [], trim: [], screen: [], red: [], glove: [] };
  for (const sx of [-1, 1]) {
    W.trim.push(capsule([sx * 0.13, -0.06, 0], [sx * 0.125, 0.07, 0], 0.022));         // Griffe
    W.carbon.push(boxAt(0.05, 0.03, 0.02, sx * 0.085, 0.085, 0));                       // oben
    W.carbon.push(boxAt(0.07, 0.03, 0.02, sx * 0.08, -0.075, 0));                       // unten
    W.carbon.push(boxAt(0.04, 0.09, 0.006, sx * 0.09, 0.0, 0.03));                      // Schaltwippen
    W.glove.push(sphereAt(0.04, sx * 0.135, 0.01, -0.01, 12, 8));                         // Handschuhe
  }
  W.carbon.push(boxAt(0.2, 0.13, 0.03, 0, 0, 0.004));
  W.screen.push(boxAt(0.09, 0.05, 0.008, 0, 0.02, -0.014));
  const btnCols = ['red', 'trim', 'red', 'trim'];
  for (let i = 0; i < 8; i++) W[btnCols[i % 4]].push(boxAt(0.016, 0.016, 0.012, (i % 2 ? 1 : -1) * (0.045 + Math.floor(i / 4) * 0.025), -0.03 - (i % 4 > 1 ? 0.02 : 0), -0.016));
  // Lenksäule bis zum Armaturenbrett
  S.cage.push(tube([D, 0.66, -0.25], [D, 0.6, 0.35], 0.022));

  return {
    parts: S, wheel: W,
    wheelPos: [D, 0.67, -0.27], wheelAxis: [0, 0.32, -1],   // Lenkradmitte und Blickrichtung zum Fahrer
    eye: [D, 0.88, -0.63], elbows: [elL, elR], handOffsets: [[0.135, 0.01, -0.01], [-0.135, 0.01, -0.01]]
  };
}

export const PARTS = { corsa: corsaParts };
export const INTERIORS = { corsa: corsaInterior };
