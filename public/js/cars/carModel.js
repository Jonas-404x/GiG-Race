/*
 * GiG-Race – Prozedurale Fahrzeugmodelle
 *
 * Karosserie = Loft aus Querschnitten (Keyframes entlang der Länge) mit
 * ausgeschnittenen Radhäusern, getönten Scheiben, Leuchten, Flügel, Splitter,
 * Diffusor, Spiegeln, Startnummern und Akzentstreifen. Keine echten Logos/Namen.
 */
import * as THREE from 'three';
import { simplifyMaterials, syncEmissive } from '../gfxUtil.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { hasBaked, getBaked, PARTS, INTERIORS } from './bakedCar.js';

/* ------------------------------------------------------------------ Stil-Daten */
// sec: [u (0 = Heck, 1 = Front), halbe Breite, Gürtellinie, Dachhöhe, halbe Dachbreite] (Meter über Boden)
const STYLES = {
  corsa: {
    overF: 1.08, sec: [
      [0.00, .90, .80, .86, .82, .02], [0.04, .98, .88, .93, .88, .03], [0.12, 1.03, .90, .98, .90, .07], [0.20, 1.05, .88, 1.00, .90, .10],
      [0.28, 1.0, .84, .97, .80, .08], [0.36, .96, .80, 1.02, .58, 0], [0.44, .93, .76, 1.15, .56, 0], [0.52, .93, .74, 1.17, .60, 0],
      [0.60, .94, .72, 1.08, .64, 0], [0.67, .96, .70, .86, .80, .02], [0.76, 1.01, .70, .78, .92, .08], [0.86, .99, .62, .68, .90, .07],
      [0.95, .92, .48, .52, .84, .04], [1.00, .84, .36, .38, .76, .02]],
    ws: [0.595, 0.665], side: [0.37, 0.62], rearWin: [0.35, 0.39],
    wing: { u: 0.035, y: 1.2, span: 0.92, chord: 0.36, mount: 'swan' }, splitter: true, diffuser: true, canards: true,
    head: 'slim', tail: 'twinRound', grille: 'hammer', sideIntake: true, hoodVents: true, cabinU: 0.5
  },
  furia: {
    overF: 1.05, angular: true, sec: [
      [0.00, .94, .84, .88, .88, 0], [0.05, 1.01, .90, .94, .92, 0], [0.13, 1.04, .90, .96, .88, .02], [0.20, 1.05, .87, .97, .84, .03],
      [0.28, 1.0, .82, 1.0, .62, 0], [0.38, .95, .76, 1.12, .54, 0], [0.48, .94, .72, 1.15, .56, 0], [0.56, .94, .69, 1.06, .60, 0],
      [0.64, .96, .65, .88, .72, 0], [0.72, .99, .62, .74, .86, .01], [0.78, 1.02, .60, .68, .92, .02], [0.88, .98, .50, .56, .88, .02],
      [0.96, .86, .38, .42, .78, .01], [1.00, .72, .30, .32, .62, 0]],
    ws: [0.55, 0.655], side: [0.37, 0.59], rearWin: null,
    wing: { u: 0.03, y: 1.22, span: 0.94, chord: 0.38, mount: 'pylon' }, splitter: true, diffuser: true, canards: true,
    head: 'y', tail: 'y', sideIntake: true, roofScoop: true, hoodVents: true, cabinU: 0.49
  },
  speer: {
    overF: 1.0, sec: [
      [0.00, .86, .74, .88, .80, .02], [0.06, .95, .80, .94, .86, .03], [0.14, 1.02, .82, .98, .88, .05], [0.24, 1.04, .82, 1.02, .80, .06],
      [0.32, .98, .80, 1.10, .62, 0], [0.40, .93, .78, 1.20, .58, 0], [0.50, .91, .76, 1.27, .60, 0], [0.58, .91, .75, 1.22, .62, 0],
      [0.65, .92, .74, 1.00, .70, 0], [0.70, .94, .74, .84, .78, .10], [0.78, .99, .76, .82, .92, .14], [0.88, .95, .70, .76, .90, .14],
      [0.95, .88, .58, .64, .82, .10], [1.00, .76, .44, .48, .68, .04]],
    ws: [0.575, 0.66], side: [0.37, 0.62], rearWin: [0.3, 0.41],
    wing: { u: 0.02, y: 1.28, span: 0.95, chord: 0.4, mount: 'swan' }, splitter: true, diffuser: true, canards: true,
    head: 'round', tail: 'bar', sideIntake: false, hoodVents: false, engineGrille: true, cabinU: 0.53
  },
  bavaria: {
    overF: 1.05, sec: [
      [0.00, .94, .86, .94, .88, -.01], [0.05, 1.0, .92, 1.0, .92, -.01], [0.12, 1.04, .92, 1.01, .92, 0], [0.20, 1.06, .90, 1.02, .90, 0],
      [0.27, 1.0, .88, 1.12, .74, 0], [0.34, .96, .86, 1.28, .66, 0], [0.46, .95, .84, 1.30, .68, 0], [0.54, .95, .82, 1.27, .70, 0],
      [0.60, .96, .80, 1.06, .78, 0], [0.65, .98, .80, .92, .88, -.03], [0.78, 1.05, .80, .88, .95, -.04], [0.90, 1.02, .78, .84, .94, -.03],
      [0.97, .98, .72, .78, .92, -.01], [1.00, .94, .62, .70, .88, 0]],
    ws: [0.54, 0.635], side: [0.29, 0.585], rearWin: [0.215, 0.33],
    wing: { u: 0.025, y: 1.3, span: 0.96, chord: 0.38, mount: 'swan' }, splitter: true, diffuser: true, canards: true,
    head: 'angular', tail: 'L', grille: 'twin', hoodVents: true, cabinU: 0.44
  },
  hyper: {
    overF: 1.12, sec: [
      [0.00, .92, .72, .78, .86, 0], [0.06, .99, .78, .85, .90, .02], [0.14, 1.02, .80, .88, .86, .05], [0.21, 1.03, .78, .90, .80, .06],
      [0.30, .98, .74, .98, .56, 0], [0.40, .94, .70, 1.10, .56, 0], [0.50, .92, .68, 1.13, .60, 0], [0.58, .93, .66, 1.05, .64, 0],
      [0.66, .95, .64, .82, .80, .03], [0.76, .99, .64, .72, .90, .07], [0.88, .94, .54, .60, .86, .06], [0.96, .84, .42, .46, .76, .03],
      [1.00, .74, .34, .36, .62, 0]],
    ws: [0.575, 0.655], side: [0.37, 0.6], rearWin: [0.31, 0.37],
    wing: null, ducktail: true, splitter: false, diffuser: true, canards: false,
    head: 'slim', tail: 'bar', sideIntake: true, hoodVents: false, cabinU: 0.49
  },
  classico: {
    overF: 1.12, sec: [
      [0.00, .74, .74, .82, .70, .02], [0.06, .81, .78, .88, .76, .03], [0.16, .86, .78, .90, .76, .05], [0.24, .85, .76, .92, .70, .04],
      [0.32, .80, .76, 1.12, .54, 0], [0.40, .77, .76, 1.22, .55, 0], [0.48, .77, .75, 1.21, .57, 0], [0.54, .78, .75, 1.04, .63, 0],
      [0.60, .80, .74, .84, .72, .03], [0.72, .85, .74, .82, .80, .07], [0.84, .83, .70, .76, .78, .07], [0.93, .74, .60, .64, .68, .05],
      [1.00, .58, .48, .50, .50, .02]],
    ws: [0.53, 0.6], side: [0.34, 0.56], rearWin: [0.3, 0.4],
    wing: null, splitter: false, diffuser: false, canards: false, chrome: true,
    head: 'coveredRound', tail: 'round', grille: 'oval', hoodScoop: true, cabinU: 0.47, wire: true
  }
};

/* ------------------------------------------------------------------ Materialien */
const matCache = new Map();
function mat(key, make) {
  if (!matCache.has(key)) matCache.set(key, make());
  return matCache.get(key);
}
let envMap = null, envScale = 1;
/**
 * Umgebungs-Map für Lack/Karbon/Chrom. `scale` gleicht die Helligkeit der Quelle aus:
 * Showroom (RoomEnvironment) 1, Rennstrecke (HDR-Himmel, sehr hell) deutlich kleiner.
 */
export function setCarEnvMap(tex, scale = 1) {
  envMap = tex; envScale = scale;
  for (const m of matCache.values()) if (m.envMap !== undefined && m.userData.useEnv) {
    m.envMap = tex; m.envMapIntensity = m.userData.ei * scale; m.needsUpdate = true;
  }
}
function physical(opts, useEnv = true) {
  const m = new THREE.MeshPhysicalMaterial(opts);
  m.userData.useEnv = useEnv;
  m.userData.ei = opts.envMapIntensity ?? 1;
  if (useEnv && envMap) { m.envMap = envMap; m.envMapIntensity = m.userData.ei * envScale; }
  return m;
}
/* ------------------------------------------------------------------ Oberflächen
 * Jede Oberfläche bekommt ihr eigenes Reflexionsverhalten, damit nichts nach einheitlichem Plastik aussieht:
 *  Lack      – farbige Basis + harte Klarlackschicht (Spiegelung nur über den Klarlack, Fresnel)
 *  Metallic  – zusätzlich feine Effektpigmente (Normal-Rauschen nur in der Basis, Klarlack bleibt glatt)
 *  Matt      – raue Basis ohne Klarlack
 *  Karbon    – Köperbindung (Farbe + Relief) unter Klarlack
 *  Gummi, Kunststoff, eloxiertes Aluminium, Titan, Glas – jeweils eigene Rauheit/Metallik
 */
function canvasTex(size, draw, srgb = false, rep = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** Normal-Map aus Zufallsrauschen (Effektpigmente, Kunststoffnarbung) */
function noiseNormal(size, amp, rep, seed = 1) {
  return canvasTex(size, (g, n) => {
    const img = g.createImageData(n, n);
    let x = seed * 9301 + 49297;
    const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < n * n; i++) {
      img.data[i * 4] = 128 + (rnd() - 0.5) * amp; img.data[i * 4 + 1] = 128 + (rnd() - 0.5) * amp;
      img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false, rep);
}
/** Karbon-Köper 2×2: Farbe und Relief */
function carbonMaps() {
  const draw = (normal) => (g, n) => {
    const cell = n / 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const warp = ((x + y) >> 1) % 2 === 0;       // Köperbindung: diagonal versetzt
      const grad = g.createLinearGradient(x * cell, y * cell, warp ? (x + 1) * cell : x * cell, warp ? y * cell : (y + 1) * cell);
      if (normal) {
        grad.addColorStop(0, warp ? 'rgb(90,128,230)' : 'rgb(128,90,230)');
        grad.addColorStop(1, warp ? 'rgb(166,128,230)' : 'rgb(128,166,230)');
      } else {
        const v = warp ? 30 : 18;
        grad.addColorStop(0, `rgb(${v - 8},${v - 6},${v - 3})`);
        grad.addColorStop(0.5, `rgb(${v + 14},${v + 16},${v + 20})`);
        grad.addColorStop(1, `rgb(${v - 8},${v - 6},${v - 3})`);
      }
      g.fillStyle = grad; g.fillRect(x * cell, y * cell, cell, cell);
    }
  };
  return { map: canvasTex(128, draw(false), true, 10), normalMap: canvasTex(128, draw(true), false, 10) };
}
let _flakes = null, _grain = null;
const flakes = () => (_flakes ||= noiseNormal(256, 120, 40, 3));
const grain = () => (_grain ||= noiseNormal(128, 60, 30, 7));

export const FINISHES = { gloss: 'Uni-Lack', metallic: 'Metallic', pearl: 'Perleffekt', matte: 'Matt' };
/** Lackmaterial je Oberflächenart */
export function paintMaterial(color, finish = 'gloss', vertexColors = false) {
  const base = { color, vertexColors, clearcoat: 1, clearcoatRoughness: 0.03 };
  if (finish === 'metallic') return physical({ ...base, metalness: 0.55, roughness: 0.38, normalMap: flakes(), normalScale: new THREE.Vector2(0.12, 0.12), envMapIntensity: 1 });
  if (finish === 'pearl') return physical({ ...base, metalness: 0.2, roughness: 0.3, iridescence: 0.6, iridescenceIOR: 1.4, normalMap: flakes(), normalScale: new THREE.Vector2(0.06, 0.06), envMapIntensity: 1 });
  if (finish === 'matte') return physical({ color, vertexColors, metalness: 0.05, roughness: 0.72, specularIntensity: 0.4, clearcoat: 0, envMapIntensity: 0.6 });
  // Uni-Lack: Glanz kommt nur vom Klarlack; die Basis selbst streut kaum Weißes (sonst wirkt Rot rosa/plastikhaft)
  return physical({ ...base, metalness: 0, roughness: 0.55, specularIntensity: 0.15, envMapIntensity: 1 });
}

const M = {
  carbon: () => mat('carbon', () => { const c = carbonMaps(); return physical({ color: 0xffffff, map: c.map, normalMap: c.normalMap, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.45, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }); }),
  black: () => mat('black', () => physical({ color: 0x0d0e10, roughness: 0.68, metalness: 0, normalMap: grain(), normalScale: new THREE.Vector2(0.3, 0.3), envMapIntensity: 0.5 })),
  glass: () => mat('glass', () => physical({ color: 0x0d1216, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.78, clearcoat: 1, side: THREE.DoubleSide })),
  tire: () => mat('tire', () => new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.94, metalness: 0, map: tireTexture() })),
  rim: () => mat('rim', () => physical({ color: 0x2a2d32, roughness: 0.34, metalness: 1, clearcoat: 0.4, clearcoatRoughness: 0.2 })),
  rimSilver: () => mat('rimSilver', () => physical({ color: 0xc9ccd0, roughness: 0.22, metalness: 1 })),
  chrome: () => mat('chrome', () => physical({ color: 0xd8d2c8, roughness: 0.18, metalness: 1 })),
  titanium: () => mat('titanium', () => physical({ color: 0x8c7a66, roughness: 0.28, metalness: 1, iridescence: 0.7, iridescenceIOR: 1.8, iridescenceThicknessRange: [200, 600] })),
  disc: () => mat('disc', () => new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.55, metalness: 0.7 })),
  headLens: () => mat('headLens', () => new THREE.MeshStandardMaterial({ color: 0xe8f2ff, emissive: 0xdfeeff, emissiveIntensity: 1.6, roughness: 0.2 })),
  drl: () => mat('drl', () => new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.2 })),
  helmet: () => mat('helmet', () => physical({ color: 0xf2f2f2, roughness: 0.25, clearcoat: 1 })),
  exhaust: () => mat('exhaust', () => new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.4, metalness: 0.9 })),
  interior: () => mat('interior', () => new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.9 })),
  // Innenraum
  alcantara: () => mat('alcantara', () => physical({ color: 0x111214, roughness: 0.97, metalness: 0, specularIntensity: 0.2, sheen: 1, sheenRoughness: 0.6, sheenColor: 0x2a2c30, envMapIntensity: 0.15 })),
  // Innenraum liegt im Schatten der Kabine: eigene, gedämpfte Varianten
  carbonInt: () => mat('carbonInt', () => { const c = carbonMaps(); return physical({ color: 0x9a9a9a, map: c.map, normalMap: c.normalMap, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.5, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.1, envMapIntensity: 0.25 }); }),
  blackInt: () => mat('blackInt', () => physical({ color: 0x0a0b0c, roughness: 0.8, metalness: 0, specularIntensity: 0.3, envMapIntensity: 0.15 })),
  cage: () => mat('cage', () => physical({ color: 0x24262a, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.3 })),
  dashScreen: () => mat('dashScreen', () => new THREE.MeshStandardMaterial({ color: 0x0a0c10, emissive: 0x1e5a8c, emissiveIntensity: 0.6, roughness: 0.3 })),
  tintGlass: () => mat('tintGlass', () => physical({ color: 0x1a2128, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.42, clearcoat: 1, clearcoatRoughness: 0, depthWrite: false, envMapIntensity: 1.3 }))
};

function tireTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, 256, 16);
  // Flanke mit Schrift-Andeutung (generisch)
  g.fillStyle = '#2a2a2a'; g.fillRect(0, 6, 256, 4);
  g.fillStyle = '#d9d9d9';
  for (let i = 0; i < 4; i++) g.fillRect(20 + i * 64, 7, 24, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function numberTexture(num, color, accent) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = accent; g.stroke();
  g.fillStyle = '#111111';
  g.font = 'italic 900 70px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/* ------------------------------------------------------------------ Hilfen */
function interpKeys(keys, u, col) {
  // kubische Hermite-Interpolation (Catmull-Rom) über ungleichmäßige Keyframes
  if (u <= keys[0][0]) return keys[0][col];
  const n = keys.length;
  if (u >= keys[n - 1][0]) return keys[n - 1][col];
  let i = 0;
  while (i < n - 2 && u > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const t = (u - k1[0]) / (k2[0] - k1[0]);
  const m1 = (k2[col] - k0[col]) / (k2[0] - k0[0] || 1) * (k2[0] - k1[0]);
  const m2 = (k3[col] - k1[col]) / (k3[0] - k1[0] || 1) * (k2[0] - k1[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * k1[col] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * k2[col] + (t3 - t2) * m2;
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

const Y0 = 0.1; // Unterkante Karosserie

function sectionControl(w, belt, top, roofW, nose, dip) {
  const y0 = Y0 + nose * 0.02;
  const lowSide = Math.max(y0 + 0.11, belt - 0.16);
  const gh = Math.max(0.005, top - belt);
  return [
    [0, y0],
    [w * 0.55, y0],
    [w * 0.93, y0 + 0.012],
    [w, y0 + 0.1],
    [w, lowSide],
    [w * 0.985, belt - 0.045],
    [w * 0.945, belt],                                   // 6 Schulter
    [w * 0.945 + (roofW - w * 0.945) * 0.55, belt + gh * 0.5], // 7 Seitenscheibe
    [roofW, top - Math.min(0.05, gh * 0.3)],             // 8 Dachkante / Kotflügelkuppe
    [roofW * 0.55, top - 0.004 - dip * 0.85],            // 9
    [0, top - dip]                                       // 10 (dip > 0: Haube liegt tiefer als die Kotflügel)
  ];
}
const SUB = 3;

/* ------------------------------------------------------------------ Karosserie */
function buildBody(spec, style, colors) {
  const p = spec.phys;
  const L = p.length;
  const a = p.wheelbase * (1 - p.weightFront);
  const zFront = a + style.overF;
  const zRear = zFront - L;
  const axleF = a, axleR = -(p.wheelbase - a);
  const arches = [
    { z: axleF, r: p.wheelRadiusF + 0.055, inner: p.trackF / 2 - 0.2 },
    { z: axleR, r: p.wheelRadiusR + 0.055, inner: p.trackR / 2 - 0.2 }
  ];
  const NS = 72;            // Stationen
  const CP = 11;            // Kontrollpunkte je Halbschnitt
  const H = (CP - 1) * SUB + 1;
  const R = 2 * H - 2;      // Ringgröße
  const pos = [], col = [], spanTag = [];
  const rings = [];
  const paint = new THREE.Color(1, 1, 1);
  const dark = new THREE.Color(0.02, 0.02, 0.025);

  for (let si = 0; si < NS; si++) {
    // dichtere Abtastung an den Enden
    const t = si / (NS - 1);
    const u = t;
    const z = zRear + u * L;
    const w = interpKeys(style.sec, u, 1), belt = interpKeys(style.sec, u, 2);
    const top = interpKeys(style.sec, u, 3), roofW = interpKeys(style.sec, u, 4);
    const nose = Math.max(0, (u - 0.93) / 0.07);
    const dip = interpKeys(style.sec, u, 5) || 0;
    const cps = sectionControl(w, belt, Math.max(top, belt + 0.005), Math.min(roofW, w * 0.95), nose, dip);
    const half = [];
    for (let c = 0; c < CP - 1; c++) {
      for (let s = 0; s < SUB; s++) {
        const tt = s / SUB;
        let x, y;
        if (style.angular) {
          x = cps[c][0] + (cps[c + 1][0] - cps[c][0]) * tt;
          y = cps[c][1] + (cps[c + 1][1] - cps[c][1]) * tt;
        } else {
          const q0 = cps[Math.max(0, c - 1)], q1 = cps[c], q2 = cps[c + 1], q3 = cps[Math.min(CP - 1, c + 2)];
          x = catmull(q0[0], q1[0], q2[0], q3[0], tt);
          y = catmull(q0[1], q1[1], q2[1], q3[1], tt);
        }
        half.push([x, y, c]);
      }
    }
    half.push([0, cps[CP - 1][1], CP - 1]);
    const ring = [];
    for (let k = 0; k < H; k++) ring.push([half[k][0], half[k][1], half[k][2]]);
    for (let k = H - 2; k >= 1; k--) ring.push([-half[k][0], half[k][1], half[k][2]]);
    // Radhäuser ausschneiden
    for (const v of ring) {
      let isDark = false;
      for (const ar of arches) {
        const dz = z - ar.z;
        if (Math.abs(dz) < ar.r && Math.abs(v[0]) > ar.inner) {
          const archTop = -0 + (ar.r - 0.055 + 0) + Math.sqrt(ar.r * ar.r - dz * dz) * 1.0 - (ar.r - 0.055) + (ar.r - 0.055);
          // Radmitte liegt bei Radius über dem Boden
          const centerY = ar.r - 0.055;
          const topY = centerY + Math.sqrt(ar.r * ar.r - dz * dz);
          void archTop;
          if (v[1] < topY) { v[1] = topY; isDark = true; }
        }
      }
      v[3] = isDark ? 1 : 0;
    }
    rings.push({ z, u, ring, w, belt, top });
    for (const v of ring) {
      pos.push(v[0], v[1], z);
      const c = v[3] ? dark : paint;
      col.push(c.r, c.g, c.b);
      spanTag.push(v[2]);
    }
  }
  const idx = [];
  for (let si = 0; si < NS - 1; si++) {
    for (let k = 0; k < R; k++) {
      const a0 = si * R + k, a1 = si * R + (k + 1) % R;
      const b0 = (si + 1) * R + k, b1 = (si + 1) * R + (k + 1) % R;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  }
  // Endkappen
  const capStart = pos.length / 3;
  for (const [si, flip] of [[0, true], [NS - 1, false]]) {
    const r = rings[si];
    let cy = 0; for (const v of r.ring) cy += v[1]; cy /= r.ring.length;
    const c = pos.length / 3;
    pos.push(0, cy, r.z); col.push(1, 1, 1); spanTag.push(-1);
    const base = pos.length / 3;
    for (const v of r.ring) { pos.push(v[0], v[1], r.z); col.push(1, 1, 1); spanTag.push(-1); }
    for (let k = 0; k < R; k++) {
      const i0 = base + k, i1 = base + (k + 1) % R;
      if (flip) idx.push(c, i0, i1); else idx.push(c, i1, i0);
    }
  }
  void capStart;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  // Glasflächen aus den Karosseriepunkten (leicht nach außen versetzt)
  const gpos = [], gidx = [];
  const P = g.attributes.position.array, N = g.attributes.normal.array;
  const isGlass = (si, k) => {
    const u = rings[si].u, tag = spanTag[si * R + k];
    const kk = k < H ? k : R - k; // Index auf der Halbseite
    void kk;
    if (u >= style.ws[0] && u <= style.ws[1] && tag >= 6) return true;            // Frontscheibe
    if (u >= style.side[0] && u <= style.side[1] && tag >= 6 && tag < 8) return true; // Seitenscheiben
    if (style.rearWin && u >= style.rearWin[0] && u <= style.rearWin[1] && tag >= 7) return true; // Heckscheibe
    return false;
  };
  const gmap = new Map();
  const gv = (vi) => {
    if (gmap.has(vi)) return gmap.get(vi);
    const n = gpos.length / 3;
    gpos.push(P[vi * 3] + N[vi * 3] * 0.006, P[vi * 3 + 1] + N[vi * 3 + 1] * 0.006, P[vi * 3 + 2] + N[vi * 3 + 2] * 0.006);
    gmap.set(vi, n);
    return n;
  };
  for (let si = 0; si < NS - 1; si++) {
    for (let k = 0; k < R; k++) {
      const k1 = (k + 1) % R;
      if (isGlass(si, k) && isGlass(si, k1) && isGlass(si + 1, k) && isGlass(si + 1, k1)) {
        const a0 = gv(si * R + k), a1 = gv(si * R + k1), b0 = gv((si + 1) * R + k), b1 = gv((si + 1) * R + k1);
        gidx.push(a0, a1, b0, a1, b1, b0);
      }
    }
  }
  // Karosserie unter dem Glas abdunkeln (getönte Scheiben)
  const C = g.attributes.color;
  for (let si = 0; si < NS; si++) for (let k = 0; k < R; k++) {
    if (isGlass(si, k)) C.setXYZ(si * R + k, 0.035, 0.04, 0.045);
  }
  C.needsUpdate = true;
  const glass = new THREE.BufferGeometry();
  glass.setAttribute('position', new THREE.Float32BufferAttribute(gpos, 3));
  glass.setIndex(gidx);
  glass.computeVertexNormals();

  return { geo: g, glass, rings, zFront, zRear, axleF, axleR, H, R, NS };
}

/* Oberflächen-Abtastung (für Leuchten, Nummern, Streifen) */
function stationAt(body, u) {
  const f = u * (body.NS - 1);
  const i = Math.max(0, Math.min(body.NS - 2, Math.floor(f)));
  return { a: body.rings[i], b: body.rings[i + 1], t: f - i };
}
function topY(ring, x, H) {
  // von der Mitte oben nach außen laufen (Indizes H-1 → 0 auf der rechten Seite)
  x = Math.abs(x);
  for (let k = H - 1; k > 0; k--) {
    const p0 = ring[k], p1 = ring[k - 1];
    if (p1[0] >= x && p0[0] <= x) {
      const t = (x - p0[0]) / ((p1[0] - p0[0]) || 1e-6);
      return p0[1] + (p1[1] - p0[1]) * t;
    }
  }
  return ring[0][1];
}
function sideX(ring, y, H) {
  // äußerste x-Position auf Höhe y (rechte Seite, untere Hälfte bis Schulter)
  let best = 0;
  for (let k = 0; k < H - 1; k++) {
    const p0 = ring[k], p1 = ring[k + 1];
    if ((p0[1] - y) * (p1[1] - y) <= 0 && p0[1] !== p1[1]) {
      const t = (y - p0[1]) / (p1[1] - p0[1]);
      best = Math.max(best, p0[0] + (p1[0] - p0[0]) * t);
    }
  }
  return best;
}
function samplePointTop(body, u, x) {
  const { a, b, t } = stationAt(body, u);
  const ya = topY(a.ring, x, body.H), yb = topY(b.ring, x, body.H);
  return new THREE.Vector3(x, ya + (yb - ya) * t, a.z + (b.z - a.z) * t);
}
function samplePointSide(body, u, y, side) {
  const { a, b, t } = stationAt(body, u);
  const xa = sideX(a.ring, y, body.H), xb = sideX(b.ring, y, body.H);
  return new THREE.Vector3((xa + (xb - xa) * t) * side, y, a.z + (b.z - a.z) * t);
}
/** Gitter-Patch auf der Oberfläche (Decal). fn(i, j) → Vector3; offset entlang der Normalen. */
function patch(fn, nu, nv, offset, uvFlip = false) {
  const P = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(fn(i / nu, j / nv));
  const pos = [], uv = [], idx = [];
  const at = (i, j) => P[j * (nu + 1) + i];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = at(i, j);
    const du = at(Math.min(nu, i + 1), j).clone().sub(at(Math.max(0, i - 1), j));
    const dv = at(i, Math.min(nv, j + 1)).clone().sub(at(i, Math.max(0, j - 1)));
    const n = new THREE.Vector3().crossVectors(du, dv).normalize();
    pos.push(p.x + n.x * offset, p.y + n.y * offset, p.z + n.z * offset);
    uv.push(uvFlip ? 1 - i / nu : i / nu, j / nv);
  }
  // Normalenrichtung prüfen: muss von der Fahrzeugachse weg zeigen
  const mid = P[Math.floor(P.length / 2)];
  const du0 = at(nu, nv >> 1).clone().sub(at(0, nv >> 1));
  const dv0 = at(nu >> 1, nv).clone().sub(at(nu >> 1, 0));
  const n0 = new THREE.Vector3().crossVectors(du0, dv0);
  const outward = new THREE.Vector3(mid.x, mid.y - 0.55, 0);
  const flip = n0.dot(outward) < 0;
  if (flip) {
    // Versatz wurde entlang der falschen Normalen angewendet → neu berechnen
    let k = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = at(i, j);
      const ox = pos[k * 3] - p.x, oy = pos[k * 3 + 1] - p.y, oz = pos[k * 3 + 2] - p.z;
      pos[k * 3] = p.x - ox; pos[k * 3 + 1] = p.y - oy; pos[k * 3 + 2] = p.z - oz;
      k++;
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ Räder */
function buildWheel(radius, width, style, accentColor) {
  const grp = new THREE.Group();
  // Reifen: Lathe-Profil um die Achse
  const pr = [];
  const rimR = radius * (style.wire ? 0.62 : 0.7);
  const hw = width / 2;
  const sh = Math.min(0.035, hw * 0.3);
  pr.push(new THREE.Vector2(rimR, -hw * 0.92));
  pr.push(new THREE.Vector2(radius - sh, -hw));
  for (let i = 0; i <= 4; i++) {
    const a = -Math.PI / 2 + (i / 4) * Math.PI / 2;
    pr.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, -hw + sh + Math.sin(a) * sh));
  }
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * Math.PI / 2;
    pr.push(new THREE.Vector2(radius - sh + Math.cos(a) * sh, hw - sh + Math.sin(a) * sh));
  }
  pr.push(new THREE.Vector2(radius - sh, hw));
  pr.push(new THREE.Vector2(rimR, hw * 0.92));
  pr.push(pr[0].clone()); // Profil schließen → geschlossener Reifenkörper
  const tireGeo = new THREE.LatheGeometry(pr, 40);
  tireGeo.rotateZ(Math.PI / 2); // Achse = X
  const tire = new THREE.Mesh(tireGeo, M.tire());
  tire.castShadow = true;
  grp.add(tire);

  // Felge
  const rimMat = style.chrome ? M.rimSilver() : M.rim();
  const outerSide = 1; // wird pro Seite gespiegelt
  const rimParts = [];
  // Felgenbett + Felgenhorn als geschlossener Drehkörper
  const bed = new THREE.LatheGeometry([
    new THREE.Vector2(rimR * 0.82, hw * 0.8), new THREE.Vector2(rimR * 0.82, hw * 0.74), new THREE.Vector2(rimR * 0.93, hw * 0.74),
    new THREE.Vector2(rimR * 0.93, -hw * 0.86), new THREE.Vector2(rimR, -hw * 0.86), new THREE.Vector2(rimR, hw * 0.8),
    new THREE.Vector2(rimR * 0.82, hw * 0.8)
  ], 40);
  bed.rotateZ(Math.PI / 2);
  rimParts.push(bed);
  // geschlossene Rückwand: durch die Speichen sieht man nie ins Leere
  const back = new THREE.CylinderGeometry(rimR * 0.94, rimR * 0.94, 0.012, 32);
  back.rotateZ(Math.PI / 2); back.translate(-hw * 0.8, 0, 0);
  rimParts.push(back);
  const nSpokes = style.wire ? 24 : 10;
  for (let i = 0; i < nSpokes; i++) {
    const ang = (i / nSpokes) * Math.PI * 2;
    const sp = style.wire
      ? new THREE.BoxGeometry(0.008, rimR * 0.95, 0.008)
      : new THREE.BoxGeometry(0.03, rimR * 0.92, i % 2 ? 0.026 : 0.04);
    sp.translate(0, rimR * 0.47, 0);
    if (style.wire) sp.rotateZ((i % 2 ? 0.25 : -0.25));
    sp.rotateX(ang);
    sp.translate(hw * (style.wire ? 0.5 : 0.7) * outerSide, 0, 0);
    rimParts.push(sp);
  }
  const hub = new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.24, 0.06, 12);
  hub.rotateZ(Math.PI / 2); hub.translate(hw * 0.74 * outerSide, 0, 0);
  rimParts.push(hub);
  const rim = new THREE.Mesh(mergeGeometries(rimParts.map(g => g.index ? g.toNonIndexed() : g)), rimMat);
  rim.castShadow = true;
  grp.add(rim);
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.09, rimR * 0.09, 0.08, 6).rotateZ(Math.PI / 2).translate(hw * 0.8, 0, 0),
    style.chrome ? M.chrome() : mat('nut' + accentColor, () => physical({ color: accentColor, metalness: 0.6, roughness: 0.3 })));
  grp.add(nut);
  return grp;
}

function buildBrake(radius, accentColor) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, 0.03, 28).rotateZ(Math.PI / 2), M.disc());
  g.add(disc);
  const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.12),
    mat('caliper' + accentColor, () => physical({ color: accentColor, roughness: 0.35, metalness: 0.2, clearcoat: 0.6 })));
  cal.position.set(0.035, radius * 0.42, -radius * 0.18);
  g.add(cal);
  return g;
}

/* ------------------------------------------------------------------ Flügel */
function wingProfile(chord, thick) {
  const s = new THREE.Shape();
  const n = 14;
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    const camber = 0.06 * Math.sin(Math.PI * x);
    const t = thick * (1.45 * Math.sqrt(x) - 0.6 * x - 1.7 * x * x + 1.4 * x * x * x - 0.5 * x ** 4);
    up.push([x * chord, (camber + t) * chord]);
    lo.push([x * chord, (camber - t) * chord]);
  }
  s.moveTo(up[0][0], up[0][1]);
  for (const p of up) s.lineTo(p[0], p[1]);
  for (let i = lo.length - 1; i >= 0; i--) s.lineTo(lo[i][0], lo[i][1]);
  return s;
}

/* ------------------------------------------------------------------ Hauptfunktion */
/**
 * Baut ein Fahrzeug. livery = { color, accent, number }.
 * Ursprung = Schwerpunkt (wie die Physik), +Z vorne.
 */
/**
 * opts: { detail 0–2 (0 = nur grobe Karosserie), interior (Innenraum/Cockpit), simple (Lambert statt PBR für schwache PCs) }
 */
export function buildCarModel(spec, livery = {}, opts = {}) {
  const model = hasBaked(spec.id) ? buildBakedCarModel(spec, livery, opts) : buildLegacyCarModel(spec, livery);
  if (opts.simple) {
    simplifyMaterials(model.root);
    // Brems- und Scheinwerferlicht auf die vereinfachten Materialien spiegeln
    const sync = () => { syncEmissive(model.brakeMat); syncEmissive(model.headMat); };
    for (const k of ['syncFromVehicle', 'syncSimple', 'setHeadlights']) {
      const f = model[k]; if (f) model[k] = function (...a) { const r = f.apply(this, a); sync(); return r; };
    }
  }
  return model;
}

function buildLegacyCarModel(spec, livery) {
  const style = STYLES[spec.style] || STYLES.corsa;
  const p = spec.phys;
  const color = livery.color || spec.defaultColor;
  const accent = livery.accent || spec.defaultAccent;
  const number = livery.number ?? 7;

  const root = new THREE.Group();
  root.name = 'car-' + spec.id;
  const body = buildBody(spec, style, { color, accent });
  const yShift = -p.cgHeight; // Modell ist in Bodenkoordinaten gebaut
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = yShift;
  root.add(bodyGroup);

  const paintMat = paintMaterial(color, livery.finish || 'gloss', true);
  const accentMat = paintMaterial(accent, 'gloss');
  const bodyMesh = new THREE.Mesh(body.geo, paintMat);
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);
  const glassMesh = new THREE.Mesh(body.glass, M.glass());
  bodyGroup.add(glassMesh);

  const L = p.length;
  const uOfZ = (z) => (z - body.zRear) / L;
  const parts = { carbon: [], black: [], accent: [], chrome: [], drl: [], tail: [], head: [] };

  // --- Innenraum (Fahrer sichtbar durch die Scheiben)
  const cabZ = body.zRear + style.cabinU * L;
  const seatX = -0.36; // Linkslenker-Position (Fahrer links)
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), M.helmet());
  const beltAtCab = interpKeys(style.sec, style.cabinU, 2);
  helmet.position.set(seatX, beltAtCab + 0.26, cabZ - 0.05);
  helmet.scale.set(1, 1.05, 1.1);
  bodyGroup.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.137, 16, 8, -0.9, 1.8, 1.2, 0.6), M.glass());
  visor.position.copy(helmet.position); visor.rotation.y = 0; visor.scale.copy(helmet.scale);
  bodyGroup.add(visor);
  const dash = new THREE.BoxGeometry(1.4, 0.12, 0.5);
  dash.translate(0, beltAtCab - 0.02, cabZ + 0.55);
  parts.black.push(dash);
  const seat = new THREE.BoxGeometry(0.5, 0.6, 0.12); seat.rotateX(-0.25); seat.translate(seatX, beltAtCab - 0.05, cabZ - 0.32);
  parts.black.push(seat);
  const cage = new THREE.TorusGeometry(0.42, 0.018, 6, 16, Math.PI); cage.translate(0, beltAtCab, cabZ - 0.42);
  parts.black.push(cage);

  // --- Akzentstreifen über das Dach (Livery)
  // Streifen nicht über die Scheiben legen
  const cuts = [0.02];
  if (style.rearWin) cuts.push(style.rearWin[0] - 0.004, style.rearWin[1] + 0.004);
  cuts.push(style.ws[0] - 0.004, style.ws[1] + 0.004, 0.985);
  for (let c = 0; c + 1 < cuts.length; c += 2) {
    const u0 = cuts[c], u1 = cuts[c + 1];
    if (u1 - u0 < 0.02) continue;
    parts.accent.push(patch((i, j) => samplePointTop(body, u0 + i * (u1 - u0), -0.11 + j * 0.22),
      Math.max(4, Math.round((u1 - u0) * 70)), 2, 0.004));
  }
  // seitlicher Akzent unten (Schweller)
  for (const side of [1, -1]) {
    parts.accent.push(patch((i, j) => {
      const u = 0.24 + i * 0.48;
      const y = Y0 + 0.12 + j * 0.1;
      return samplePointSide(body, u, y, side);
    }, 24, 2, 0.004, side < 0));
  }

  // --- Startnummern (Türen + Dach)
  const numTex = numberTexture(number, color, accent);
  const numMat = new THREE.MeshStandardMaterial({ map: numTex, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  const numMeshes = [];
  for (const side of [1, -1]) {
    const g = patch((i, j) => {
      const u = style.cabinU - 0.07 + (side > 0 ? i : 1 - i) * 0.14;
      const y = 0.3 + j * 0.34;
      return samplePointSide(body, u, y, side);
    }, 8, 8, 0.007);
    if (side > 0) {
      // UV spiegeln, damit die Zahl auf beiden Seiten lesbar ist
      const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
    }
    numMeshes.push(new THREE.Mesh(g, numMat));
  }
  numMeshes.forEach(m => bodyGroup.add(m));

  // --- Frontscheinwerfer
  const head = style.head;
  const uF = (z) => uOfZ(z);
  const nosePos = (u, x) => samplePointTop(body, u, x);
  if (head === 'round' || head === 'coveredRound') {
    for (const side of [1, -1]) {
      const g = patch((i, j) => {
        const a = i * Math.PI * 2, r = j * 0.12;
        const u = (style === STYLES.speer ? 0.935 : 0.95) + Math.cos(a) * r / L * 1.3;
        const x = side * (style === STYLES.speer ? 0.66 : 0.52) + Math.sin(a) * r;
        return nosePos(u, x);
      }, 20, 3, 0.012);
      parts.head.push(g);
      const ring = patch((i, j) => {
        const a = i * Math.PI * 2, r = 0.12 + j * 0.025;
        const u = (style === STYLES.speer ? 0.935 : 0.95) + Math.cos(a) * r / L * 1.3;
        const x = side * (style === STYLES.speer ? 0.66 : 0.52) + Math.sin(a) * r;
        return nosePos(u, x);
      }, 20, 1, 0.014);
      parts[style.chrome ? 'chrome' : 'black'].push(ring);
    }
  } else {
    // flache, gepfeilte Scheinwerfer
    for (const side of [1, -1]) {
      const shape = head;
      const g = patch((i, j) => {
        let u, x;
        if (shape === 'y') { u = 0.992 - i * 0.06 - j * 0.012; x = side * (0.36 + i * 0.4 + j * 0.05); }
        else if (shape === 'angular') { u = 0.995 - j * 0.03; x = side * (0.38 + i * 0.42); }
        else { u = 0.99 - i * 0.055 - j * 0.02; x = side * (0.34 + i * 0.42); }
        return nosePos(u, x);
      }, 10, 2, 0.008);
      parts.head.push(g);
      // Tagfahrlicht-Linie
      parts.drl.push(patch((i, j) => {
        const u = 0.996 - i * 0.06;
        const x = side * (0.34 + i * 0.42) + (j - 0.5) * 0.014;
        return nosePos(u, x);
      }, 10, 1, 0.011));
    }
  }

  // --- Kühlergrill / Lufteinlässe vorne
  const zF = body.zFront;
  const noseRing = body.rings[body.NS - 1];
  const noseTopY = noseRing.top;
  {
    const grilleType = style.grille || 'race';
    const shape = new THREE.Shape();
    if (grilleType === 'oval') {
      shape.absellipse(0, 0, 0.34, 0.11, 0, Math.PI * 2, false, 0);
    } else if (grilleType === 'twin') {
      // zwei hohe, abgerundete Grillöffnungen nebeneinander + breiter unterer Einlass
      const rr = (sh, cx, cy, w, h, r) => {
        sh.moveTo(cx - w / 2 + r, cy - h / 2); sh.lineTo(cx + w / 2 - r, cy - h / 2);
        sh.quadraticCurveTo(cx + w / 2, cy - h / 2, cx + w / 2, cy - h / 2 + r); sh.lineTo(cx + w / 2, cy + h / 2 - r);
        sh.quadraticCurveTo(cx + w / 2, cy + h / 2, cx + w / 2 - r, cy + h / 2); sh.lineTo(cx - w / 2 + r, cy + h / 2);
        sh.quadraticCurveTo(cx - w / 2, cy + h / 2, cx - w / 2, cy + h / 2 - r); sh.lineTo(cx - w / 2, cy - h / 2 + r);
        sh.quadraticCurveTo(cx - w / 2, cy - h / 2, cx - w / 2 + r, cy - h / 2);
      };
      rr(shape, -0.17, 0.06, 0.3, 0.34, 0.07);
      const s2 = new THREE.Shape(); rr(s2, 0.17, 0.06, 0.3, 0.34, 0.07);
      const s3 = new THREE.Shape(); rr(s3, 0, -0.2, 1.3, 0.12, 0.04);
      const ex = new THREE.ShapeGeometry([s2, s3], 8);
      ex.translate(0, (Y0 + noseTopY) / 2 - 0.02, zF + 0.004);
      parts.black.push(ex);
      // Chromrahmen um die Doppelöffnung
      for (const cx of [-0.17, 0.17]) {
        const fr = new THREE.Shape(); rr(fr, cx, 0.06, 0.34, 0.38, 0.09);
        const hole = new THREE.Path(); hole.absarc(cx, 0.06, 0.001, 0, Math.PI * 2, false);
        const fg = new THREE.ShapeGeometry(fr, 8); fg.translate(0, (Y0 + noseTopY) / 2 - 0.02, zF + 0.002);
        parts.chrome.push(fg);
      }
    } else if (grilleType === 'hammer') {
      // "Hammerhead": durchgehendes dunkles Band über die Nase + tiefer Einlass
      shape.moveTo(-0.72, 0.06); shape.lineTo(0.72, 0.06); shape.lineTo(0.66, -0.02); shape.lineTo(-0.66, -0.02); shape.closePath();
      const low = new THREE.Shape();
      low.moveTo(-0.5, -0.06); low.lineTo(0.5, -0.06); low.lineTo(0.4, -0.16); low.lineTo(-0.4, -0.16); low.closePath();
      const lg = new THREE.ShapeGeometry(low, 4); lg.translate(0, (Y0 + noseTopY) / 2 - 0.02, zF + 0.004);
      parts.black.push(lg);
    } else if (grilleType === 'wide') {
      // breiter Sechseck-Einlass (generisch)
      shape.moveTo(-0.55, 0.1); shape.lineTo(0.55, 0.1); shape.lineTo(0.62, -0.02); shape.lineTo(0.45, -0.14);
      shape.lineTo(-0.45, -0.14); shape.lineTo(-0.62, -0.02); shape.closePath();
    } else {
      shape.moveTo(-0.5, 0.05); shape.lineTo(0.5, 0.05); shape.lineTo(0.42, -0.08); shape.lineTo(-0.42, -0.08); shape.closePath();
    }
    const gg = new THREE.ShapeGeometry(shape, 8);
    gg.translate(0, (Y0 + noseTopY) / 2 - 0.02, zF + 0.004);
    parts.black.push(gg);
    if (style.chrome) {
      const rim = new THREE.TorusGeometry(0.34, 0.012, 6, 32); rim.scale(1, 0.33, 1);
      rim.translate(0, (Y0 + noseTopY) / 2 - 0.02, zF + 0.006);
      parts.chrome.push(rim);
    }
  }

  // --- Heckleuchten
  const rearRing = body.rings[0];
  const zR = body.zRear;
  const tailY = rearRing.belt - 0.02;
  const tailW = rearRing.w;
  {
    const tl = [];
    const tail = style.tail;
    if (tail === 'bar') {
      tl.push(new THREE.BoxGeometry(tailW * 1.7, 0.035, 0.02).translate(0, tailY, zR - 0.005));
    } else if (tail === 'twinRound' || tail === 'round') {
      for (const side of [1, -1]) for (const k of [0, 1]) {
        if (tail === 'round' && k === 1) continue;
        const c = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20); c.rotateX(Math.PI / 2);
        c.translate(side * (tailW * 0.55 + k * 0.17), tailY - 0.02, zR - 0.005);
        tl.push(c);
      }
    } else if (tail === 'y') {
      for (const side of [1, -1]) {
        const a = new THREE.BoxGeometry(0.32, 0.03, 0.02); a.rotateZ(side * 0.35); a.translate(side * tailW * 0.62, tailY, zR - 0.005);
        const b = new THREE.BoxGeometry(0.22, 0.03, 0.02); b.rotateZ(-side * 0.35); b.translate(side * tailW * 0.6, tailY - 0.07, zR - 0.005);
        tl.push(a, b);
      }
    } else { // 'L'
      for (const side of [1, -1]) {
        tl.push(new THREE.BoxGeometry(0.34, 0.04, 0.02).translate(side * tailW * 0.6, tailY, zR - 0.005));
        tl.push(new THREE.BoxGeometry(0.04, 0.14, 0.02).translate(side * tailW * 0.78, tailY - 0.07, zR - 0.005));
      }
    }
    parts.tail.push(...tl);
    // dunkles Heckpanel / Diffusor
    const rp = new THREE.BoxGeometry(tailW * 1.6, 0.2, 0.02); rp.translate(0, Y0 + 0.14, zR - 0.004);
    parts.black.push(rp);
  }

  // --- Auspuff
  {
    const ex = [];
    const n = style === STYLES.furia ? 2 : style === STYLES.classico ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const x = n === 4 ? (i < 2 ? -1 : 1) * (0.35 + (i % 2) * 0.12) : (i ? 1 : -1) * 0.22;
      const c = new THREE.CylinderGeometry(0.045, 0.05, 0.16, 14, 1, true); c.rotateX(Math.PI / 2);
      c.translate(x, Y0 + 0.2, zR - 0.02);
      ex.push(c);
    }
    bodyGroup.add(new THREE.Mesh(mergeGeometries(ex), M.exhaust()));
  }

  // --- Aero-Teile
  if (style.splitter) {
    const sp = new THREE.BoxGeometry(p.width * 0.98, 0.025, 0.28); sp.translate(0, Y0 - 0.01, zF - 0.06);
    parts.carbon.push(sp);
    for (const side of [1, -1]) {
      const e = new THREE.BoxGeometry(0.02, 0.1, 0.25); e.translate(side * p.width * 0.48, Y0 + 0.03, zF - 0.06);
      parts.carbon.push(e);
    }
  }
  if (style.canards) {
    for (const side of [1, -1]) for (const k of [0, 1]) {
      const c = new THREE.BoxGeometry(0.2, 0.012, 0.12);
      c.rotateZ(side * (0.15 + k * 0.1)); c.rotateY(side * 0.2);
      const y = Y0 + 0.16 + k * 0.1;
      c.translate(side * (sideX(body.rings[body.NS - 4].ring, y, body.H) + 0.06), y, zF - 0.22 - k * 0.04);
      parts.carbon.push(c);
    }
  }
  if (style.diffuser) {
    for (let i = -2; i <= 2; i++) {
      const f = new THREE.BoxGeometry(0.015, 0.16, 0.45); f.translate(i * 0.32, Y0 + 0.06, zR + 0.15);
      parts.carbon.push(f);
    }
  }
  if (style.wing) {
    const w = style.wing;
    const span = w.span * 2;
    const prof = wingProfile(w.chord, 0.13);
    const wg = new THREE.ExtrudeGeometry(prof, { depth: span, bevelEnabled: false, curveSegments: 4 });
    // Profil liegt in XY, extrudiert entlang Z → drehen: Sehne entlang -Z (Vorderkante vorne), Spannweite entlang X
    wg.translate(0, 0, -span / 2);
    wg.rotateY(Math.PI / 2);
    wg.rotateX(-0.08 + Math.PI * 0); // Anstellwinkel
    const wz = body.zRear + w.u * L;
    wg.translate(0, w.y, wz + w.chord * 0.85);
    // Ausrichtung prüfen: Profil x (Sehne) → nach Drehung entlang -Z
    parts.carbon.push(wg);
    for (const side of [1, -1]) {
      const ep = new THREE.BoxGeometry(0.012, 0.26, w.chord * 1.25);
      ep.translate(side * span / 2, w.y - 0.04, wz + w.chord * 0.4);
      parts.carbon.push(ep);
      // Halter
      const baseY = topY(body.rings[Math.round(w.u * (body.NS - 1)) + 2].ring, 0.3, body.H);
      const h = w.y - baseY;
      const m = new THREE.BoxGeometry(0.018, h + 0.06, 0.16);
      if (w.mount === 'swan') {
        m.translate(0, h / 2 - 0.03, 0);
        m.rotateX(-0.25);
        m.translate(side * 0.3, baseY, wz + w.chord * 0.75);
      } else {
        m.translate(side * 0.38, baseY + h / 2, wz + w.chord * 0.6);
      }
      parts.carbon.push(m);
    }
  }
  if (style.ducktail) {
    const d = new THREE.BoxGeometry(rearRing.w * 1.7, 0.03, 0.18); d.rotateX(0.25);
    d.translate(0, rearRing.top + 0.03, zR + 0.12);
    parts.black.push(d);
  }
  if (style.roofScoop) {
    const roofU = style.cabinU - 0.06;
    const ry = samplePointTop(body, roofU, 0).y;
    const sc = new THREE.BoxGeometry(0.34, 0.12, 0.42); sc.translate(0, ry + 0.05, body.zRear + roofU * L);
    parts.carbon.push(sc);
  }
  if (style.hoodScoop) {
    const u = 0.82;
    const y = samplePointTop(body, u, 0).y;
    const sc = new THREE.BoxGeometry(0.4, 0.06, 0.5); sc.translate(0, y + 0.015, body.zRear + u * L);
    bodyGroup.add(new THREE.Mesh(sc, paintMat));
  }
  if (style.engineGrille) {
    // Lamellen im Motordeckel (Heckmotor)
    for (let k = 0; k < 7; k++) {
      const u0 = 0.06 + k * 0.022;
      parts.black.push(patch((i, j) => samplePointTop(body, u0 + j * 0.01, -0.5 + i * 1.0), 8, 1, 0.005));
    }
  }
  if (style === STYLES.classico) {
    // drei Luftöffnungen in der Nase
    for (let k = -1; k <= 1; k++) {
      parts.black.push(patch((i, j) => {
        const a2 = i * Math.PI * 2, r = j * 0.055;
        return samplePointTop(body, 0.9 + Math.cos(a2) * r / L * 1.2, k * 0.16 + Math.sin(a2) * r * 0.8);
      }, 14, 2, 0.006));
    }
  }
  if (style.hoodVents) {
    for (const side of [1, -1]) {
      parts.black.push(patch((i, j) => samplePointTop(body, 0.84 + i * 0.08, side * (0.22 + j * 0.28)), 6, 3, 0.005));
    }
  }
  if (style.sideIntake) {
    for (const side of [1, -1]) {
      parts.black.push(patch((i, j) => {
        const u = uOfZ(body.axleR) + 0.08 + i * 0.1;
        const y = 0.36 + j * (0.26 - i * 0.08);
        return samplePointSide(body, u, y, side);
      }, 6, 4, 0.006));
    }
  }
  // Spiegel
  for (const side of [1, -1]) {
    const u = style.ws[1] - 0.01;
    const st = stationAt(body, u);
    const beltY = st.a.belt;
    const x = sideX(st.a.ring, beltY + 0.02, body.H) || st.a.w * 0.9;
    const housing = new THREE.SphereGeometry(0.09, 12, 8); housing.scale(1.3, 0.75, 0.9);
    housing.translate(side * (x + 0.12), beltY + 0.12, body.zRear + u * L);
    bodyGroup.add(new THREE.Mesh(housing, paintMat));
    const arm = new THREE.BoxGeometry(0.14, 0.025, 0.05); arm.translate(side * (x + 0.05), beltY + 0.07, body.zRear + u * L);
    parts.black.push(arm);
  }
  // Chrom-Stoßstangen (Klassiker)
  if (style.chrome) {
    const bf = new THREE.TorusGeometry(0.62, 0.02, 6, 24, Math.PI * 0.8); bf.rotateX(Math.PI / 2); bf.rotateY(Math.PI * 0.1 + Math.PI);
    bf.translate(0, Y0 + 0.16, zF - 0.5);
    parts.chrome.push(bf);
    const br = new THREE.BoxGeometry(1.2, 0.03, 0.04); br.translate(0, Y0 + 0.2, zR - 0.01);
    parts.chrome.push(br);
  }

  // Teile zusammenführen (wenige Draw Calls)
  const add = (list, material, shadow = true) => {
    if (!list.length) return null;
    const geos = list.map(g => (g.index ? g.toNonIndexed() : g));
    for (const g of geos) { if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); if (!g.attributes.normal) g.computeVertexNormals(); }
    const merged = mergeGeometries(geos.map(g => { const c = g.clone(); for (const k of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(k)) c.deleteAttribute(k); return c; }));
    const m = new THREE.Mesh(merged, material);
    m.castShadow = shadow;
    bodyGroup.add(m);
    return m;
  };
  add(parts.carbon, M.carbon());
  add(parts.black, M.black());
  add(parts.accent, accentMat, false);
  add(parts.chrome, M.chrome());
  const headMat = M.headLens().clone();
  add(parts.head, headMat, false);
  add(parts.drl, M.drl(), false);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a1a, emissiveIntensity: 0.6, roughness: 0.3 });
  add(parts.tail, tailMat, false);

  // --- Räder
  const wheels = [];
  const tireW = style === STYLES.classico ? 0.19 : style === STYLES.hyper ? 0.27 : 0.31;
  const wheelDefs = [
    [-p.trackF / 2, body.axleF, p.wheelRadiusF, true], [p.trackF / 2, body.axleF, p.wheelRadiusF, true],
    [-p.trackR / 2, body.axleR, p.wheelRadiusR, false], [p.trackR / 2, body.axleR, p.wheelRadiusR, false]
  ];
  const brakeColor = style.chrome ? '#555555' : accent === '#111111' ? '#c8102e' : accent;
  for (const [x, z, r, front] of wheelDefs) {
    const steer = new THREE.Group();
    steer.position.set(x, r - p.cgHeight, z);
    const spin = buildWheel(r, front ? tireW * 0.95 : tireW, style, accent);
    if (x < 0) spin.scale.x = -1; // Felgenseite nach außen
    const outer = new THREE.Group();
    outer.add(spin);
    const brake = buildBrake(r, brakeColor);
    brake.position.x = x < 0 ? 0.02 : -0.02;
    if (x < 0) brake.scale.x = -1;
    steer.add(brake);
    steer.add(outer);
    root.add(steer);
    wheels.push({ steer, spin: outer, baseY: r - p.cgHeight, front });
  }

  const api = {
    root, wheels, bodyGroup,
    brakeMat: tailMat, headMat,
    restY: [],
    /** Grafik an den Physikzustand anpassen */
    syncFromVehicle(v) {
      root.position.copy(v.pos);
      root.quaternion.copy(v.quat);
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i], vis = wheels[i];
        const travel = w.front ? v.travelF : v.travelR;
        const ext = w.contact ? travel - w.comp : travel;
        vis.steer.position.y = w.local.y - ext;
        vis.steer.rotation.y = w.steer;
        vis.spin.rotation.x = w.angle;
      }
      const braking = v.input.brake > 0.05 || (v.gear === -1 && v.input.throttle > 0.05);
      tailMat.emissiveIntensity = braking ? 4.5 : 0.7;
    },
    /** Für entfernte Autos ohne volle Physik */
    syncSimple(pos, quat, steerAngle, wheelAngle, braking) {
      root.position.copy(pos);
      root.quaternion.copy(quat);
      for (let i = 0; i < 4; i++) {
        const vis = wheels[i];
        vis.steer.position.y = vis.baseY;
        vis.steer.rotation.y = vis.front ? steerAngle : 0;
        vis.spin.rotation.x = wheelAngle;
      }
      tailMat.emissiveIntensity = braking ? 4.5 : 0.7;
    },
    setHeadlights(on) { headMat.emissiveIntensity = on ? 4 : 1.2; },
    dispose() {
      root.traverse(o => {
        if (o.isMesh) {
          o.geometry.dispose();
        }
      });
      paintMat.dispose(); accentMat.dispose(); numMat.dispose(); numTex.dispose(); tailMat.dispose(); headMat.dispose();
    }
  };
  return api;
}

export { STYLES };

/* ================================================================== Gebackene Modelle (geschlossene Hülle) */
function roundelTexture(num, accent) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
  g.lineWidth = 12; g.strokeStyle = accent;
  g.beginPath(); g.arc(128, 128, 116, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#101010';
  g.font = 'italic 900 140px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 128, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function buildBakedCarModel(spec, livery, opts = {}) {
  const detail = opts.detail ?? 1;
  const withInterior = opts.interior !== false && detail > 0;
  const p = spec.phys;
  const B = getBaked(spec.id);
  const style = STYLES[spec.style] || STYLES.corsa;
  const color = livery.color || spec.defaultColor;
  const accent = livery.accent || spec.defaultAccent;
  const number = livery.number ?? 7;
  const root = new THREE.Group();
  root.name = 'car-' + spec.id;
  // Backkoordinaten: z = 0 mittig zwischen den Achsen, y = 0 am Boden → auf den Schwerpunkt verschieben
  const a = p.wheelbase * (1 - p.weightFront);
  const zShift = a - p.wheelbase / 2;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, -p.cgHeight, zShift);
  root.add(bodyGroup);

  const finish = livery.finish || spec.finish || 'gloss';
  const paintMat = paintMaterial(color, finish);
  const accentMat = paintMaterial(accent, finish === 'matte' ? 'matte' : 'gloss');
  const glassMat = M.tintGlass();
  const trimMat = M.black();
  const cavityMat = mat('cavity', () => new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9, metalness: 0 }));
  const headMat = new THREE.MeshPhysicalMaterial({ color: 0xdfe8f2, emissive: 0xdfeeff, emissiveIntensity: 1.2, roughness: 0.05, metalness: 0.3, clearcoat: 1 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x3a0000, emissive: 0xff1a12, emissiveIntensity: 0.9, roughness: 0.25 });
  const numTex = roundelTexture(number, accent);
  const numMat = new THREE.MeshStandardMaterial({ map: numTex, roughness: 0.35 });
  const glassDarkMat = mat('glassOpaque', () => physical({ color: 0x07090b, roughness: 0.02, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.0 }));
  const byMat = { glassDark: glassDarkMat, paint: paintMat, glass: glassMat, trim: trimMat, cavity: cavityMat, carbon: M.carbon(), head: headMat, tail: tailMat, accent: accentMat, roundel: numMat, drl: M.drl() };
  // Karosserie: Lack mit Farbfaktor je Scheitel (Hohlräume, Unterboden dunkel)
  const bodyMat = paintMaterial(color, finish, true);

  // Detailstufen: nah fein, fern grob
  // Einlegeteile liegen nur 3–6 mm über dem Lack → Tiefen-Offset gegen Flimmern auf Distanz
  for (const k of ['glass', 'glassDark', 'head', 'tail', 'accent', 'roundel', 'drl', 'trim']) {
    const m = byMat[k]; if (!m) continue;
    m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
  }
  // Detailstufen: nah fein + alle Einlegeteile, fern grob ohne Lamellen/Kleinteile (trim)
  const lod = new THREE.LOD();
  B.levels.forEach((geo, i) => {
    if (detail === 0 && i === 0) return;   // Extrem-Leistung: nur grobe Stufe
    const lvl = new THREE.Group();
    const body = new THREE.Mesh(geo, bodyMat);
    body.castShadow = true; body.receiveShadow = i === 0;
    lvl.add(body);
    for (const part of B.parts) {
      if (i > 0 && part.mat === 'trim') continue;
      // aus der Ferne (ohne Innenraum) dunkles, undurchsichtiges Glas
      const pm = (i > 0 || !withInterior) && part.mat === 'glass' ? glassDarkMat : (byMat[part.mat] || trimMat);
      const m = new THREE.Mesh(part.geo, pm);
      m.castShadow = i === 0 && part.mat === 'paint';
      if (pm === glassMat) m.renderOrder = 2; // durchsichtiges Glas nach dem Innenraum zeichnen
      lvl.add(m);
    }
    lod.addLevel(lvl, i === 0 || detail === 0 ? 0 : detail >= 2 ? 70 : 40);
  });
  bodyGroup.add(lod);

  // Innenraum (nur in der nahen Detailstufe): Sitz, Fahrer, Armaturen, Käfig, drehendes Lenkrad
  const INT = withInterior && INTERIORS[spec.id] ? INTERIORS[spec.id]() : null;
  let wheelRot = null, eye = null;
  const forearms = [];
  const intMats = [];
  if (INT) {
    const suitMat = physical({ color: 0x161a22, roughness: 0.92, metalness: 0, specularIntensity: 0.2, sheen: 1, sheenRoughness: 0.5, sheenColor: 0x3a4050, envMapIntensity: 0.2 });
    const helmetMat = paintMaterial(color, 'gloss');
    const redMat = physical({ color: 0xa01414, roughness: 0.4, metalness: 0.1, clearcoat: 0.6, envMapIntensity: 0.3 });
    intMats.push(suitMat, helmetMat, redMat);
    const im = { alcantara: M.alcantara(), carbon: M.carbonInt(), cage: M.cage(), screen: M.dashScreen(), suit: suitMat, helmet: helmetMat, visor: glassDarkMat, glove: M.blackInt(), red: redMat, trim: M.blackInt() };
    const mergeTo = (group, sets) => {
      for (const [k, list] of Object.entries(sets)) {
        if (!list.length) continue;
        const geos = list.map(g => { const c = g.index ? g.toNonIndexed() : g.clone(); for (const n of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(n)) c.deleteAttribute(n); return c; });
        group.add(new THREE.Mesh(mergeGeometries(geos), im[k] || trimMat));
      }
    };
    const interior = new THREE.Group(); interior.name = 'interior';
    mergeTo(interior, INT.parts);
    const wheelMount = new THREE.Group();
    wheelMount.position.set(...INT.wheelPos);
    wheelMount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...INT.wheelAxis).negate().normalize());
    wheelRot = new THREE.Group();
    mergeTo(wheelRot, INT.wheel);
    wheelMount.add(wheelRot);
    interior.add(wheelMount);
    // Unterarme: Zylinder mit Länge 1 entlang y, werden jedes Bild vom Ellbogen zur Hand ausgerichtet
    const armGeo = new THREE.CapsuleGeometry(0.042, 1, 3, 8);
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(armGeo, suitMat);
      interior.add(m);
      forearms.push({ mesh: m, elbow: new THREE.Vector3(...INT.elbows[i]), hand: new THREE.Vector3(...INT.handOffsets[i]) });
    }
    lod.levels[0].object.add(interior);
    eye = new THREE.Vector3(...INT.eye).add(bodyGroup.position);   // im Fahrzeug-Ursprung (Schwerpunkt)
    wheelMount.updateMatrix();
  }
  const _h = new THREE.Vector3(), _d = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);
  /** Lenkrad drehen (Radeinschlag × Lenkübersetzung) und Unterarme nachführen */
  const setSteeringWheel = (frontSteer) => {
    if (!wheelRot) return;
    const a = Math.max(-2.6, Math.min(2.6, frontSteer * 10));
    wheelRot.rotation.z = -a;
    wheelRot.updateMatrix();
    const mount = wheelRot.parent;
    for (const f of forearms) {
      _h.copy(f.hand).applyMatrix4(wheelRot.matrix).applyMatrix4(mount.matrix);
      _d.copy(_h).sub(f.elbow);
      const len = _d.length();
      f.mesh.position.copy(f.elbow).addScaledVector(_d, 0.5);
      f.mesh.quaternion.setFromUnitVectors(_y, _d.normalize());
      f.mesh.scale.set(1, Math.max(0.05, len - 0.084), 1);
    }
  };
  setSteeringWheel(0);

  // Anbauteile
  const parts = (PARTS[spec.id] || (() => ({})))();
  const partMats = { carbon: M.carbon(), trim: trimMat, paint: paintMat, chrome: M.titanium(), tailGlow: tailMat };
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const geos = list.map(g => { const c = g.index ? g.toNonIndexed() : g.clone(); for (const n of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(n)) c.deleteAttribute(n); if (!c.attributes.uv) c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2)); return c; });
    const m = new THREE.Mesh(mergeGeometries(geos), partMats[k] || trimMat);
    m.castShadow = true;
    bodyGroup.add(m);
  }

  // Räder (Physik-Positionen)
  const wheels = [];
  const tireW = 0.31;
  const wheelDefs = [
    [-p.trackF / 2, a, p.wheelRadiusF, true], [p.trackF / 2, a, p.wheelRadiusF, true],
    [-p.trackR / 2, -(p.wheelbase - a), p.wheelRadiusR, false], [p.trackR / 2, -(p.wheelbase - a), p.wheelRadiusR, false]
  ];
  const brakeColor = accent === '#111111' ? '#c8102e' : accent;
  for (const [x, z, r, front] of wheelDefs) {
    const steer = new THREE.Group();
    steer.position.set(x, r - p.cgHeight, z);
    const spin = buildWheel(r, front ? tireW * 0.95 : tireW, style, accent);
    if (x < 0) spin.scale.x = -1;
    const outer = new THREE.Group(); outer.add(spin);
    const brake = buildBrake(r, brakeColor);
    brake.position.x = x < 0 ? 0.02 : -0.02; if (x < 0) brake.scale.x = -1;
    steer.add(brake); steer.add(outer);
    root.add(steer);
    wheels.push({ steer, spin: outer, baseY: r - p.cgHeight, front });
  }

  return {
    root, wheels, bodyGroup, brakeMat: tailMat, headMat, restY: [], eye, hasCockpit: !!INT,
    syncFromVehicle(v) {
      setSteeringWheel((v.wheels[0].steer + v.wheels[1].steer) / 2);
      root.position.copy(v.pos); root.quaternion.copy(v.quat);
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i], vis = wheels[i];
        const travel = w.front ? v.travelF : v.travelR;
        vis.steer.position.y = w.local.y - (w.contact ? travel - w.comp : travel);
        vis.steer.rotation.y = w.steer;
        vis.spin.rotation.x = w.angle;
      }
      const braking = v.input.brake > 0.05 || (v.gear === -1 && v.input.throttle > 0.05);
      tailMat.emissiveIntensity = braking ? 5 : 0.9;
    },
    syncSimple(pos, quat, steerAngle, wheelAngle, braking) {
      root.position.copy(pos); root.quaternion.copy(quat);
      for (const vis of wheels) { vis.steer.position.y = vis.baseY; vis.steer.rotation.y = vis.front ? steerAngle : 0; vis.spin.rotation.x = wheelAngle; }
      setSteeringWheel(steerAngle || 0);
      tailMat.emissiveIntensity = braking ? 5 : 0.9;
    },
    setHeadlights(on) { headMat.emissiveIntensity = on ? 4 : 1.2; },
    dispose() {
      for (const m of intMats) m.dispose();
      // Karosserie-Geometrie ist geteilt (nicht entsorgen), Anbauteile schon
      const shared = new Set([...B.levels, ...B.parts.map(q => q.geo)]);
      bodyGroup.traverse(o => { if (o.isMesh && !shared.has(o.geometry)) o.geometry.dispose(); });
      
      paintMat.dispose(); bodyMat.dispose(); accentMat.dispose(); numMat.dispose(); numTex.dispose(); tailMat.dispose(); headMat.dispose();
    }
  };
}
