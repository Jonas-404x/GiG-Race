/*
 * GiG-Race – „Rosso Corsa 296“: italienischer Mittelmotor-GT3 (an den Ferrari 296 GT3 angelehnt, eigene Formen).
 * Koordinaten: x seitlich (symmetrisch), y hoch (Boden = 0), z vorwärts, z = 0 mittig zwischen den Achsen.
 * Radstand 2,66 m → Vorderachse z = +1,33, Hinterachse z = -1,33. Länge 4,65 m: Bug z ≈ +2,45, Heck z ≈ -2,22.
 *
 * Aufbau aus getrennten Volumen mit kleinen Übergangsradien (klare Linien statt weicher Masse):
 *   Rumpf · Kotflügel vorne (über die Haube erhaben) · Hüften hinten · Kabine (Tropfen) ·
 *   Ausschnitte: Radhäuser, Türmulde mit Seiteneinlass, Front-Einlässe, Haubenauslass, Kiemen, Lamellen, Diffusor.
 * Scheiben, Leuchten, Streifen und Startnummer sind eigene Einlegeteile (siehe parts()).
 */
import { curve, smin, smax, ssub, ellipsoid, box, clamp } from './lib.mjs';
import { slab, surfaceNets, fixOrientation } from './mesher.mjs';

export const meta = {
  id: 'corsa',
  bounds: { x: [-1.15, 1.15], y: [-0.05, 1.3], z: [-2.36, 2.6] },
  axleF: 1.33, axleR: -1.33, rF: 0.345, rR: 0.355
};
const AF = meta.axleF, AR = meta.axleR;
const WELL_F = meta.rF + 0.055, WELL_R = meta.rR + 0.06;
const sq = (v) => v * v;

/* ------------------------------------------------------------------ Rumpf */
const Wcore = curve([[-2.26, 0.86], [-2.05, 0.92], [-1.6, 0.945], [-1.0, 0.95], [-0.45, 0.93], [0.3, 0.92], [1.0, 0.92], [1.7, 0.91], [2.1, 0.85], [2.35, 0.74], [2.55, 0.6]]);
const Tc = curve([[-2.3, 0.9], [-2.18, 0.94], [-1.9, 0.93], [-1.5, 0.915], [-1.1, 0.9], [-0.6, 0.86], [0.2, 0.8], [0.9, 0.745], [1.3, 0.69], [1.7, 0.645], [2.05, 0.6], [2.3, 0.53], [2.45, 0.44]]);
const noseZ = curve([[0.07, 2.38], [0.14, 2.45], [0.26, 2.48], [0.38, 2.47], [0.46, 2.43], [0.56, 2.33], [0.68, 2.15]]);
const tailZ = curve([[0.07, -2.13], [0.3, -2.18], [0.55, -2.21], [0.85, -2.22], [0.97, -2.245], [1.05, -2.2]]);

function core(ax, y, z) {
  let W = Wcore(z);
  W -= 0.8 * sq(Math.max(0, 0.22 - y)) / 0.22;   // Schweller eingezogen
  W -= 0.5 * sq(Math.max(0, y - 0.62));          // Tumblehome
  const side = ax - W;
  const top = y - Tc(z);
  const bottom = 0.095 - y;
  const front = z - (noseZ(y) - 0.45 * Math.pow(Math.min(1.25, ax / 0.95), 2.4));
  const rear = (tailZ(y) + 0.09 * Math.pow(Math.min(1.25, ax / 0.97), 4)) - z;
  let d = smax(side, top, 0.06);
  d = smax(d, bottom, 0.03);
  d = smax(d, front, 0.08);
  d = smax(d, rear, 0.035);
  return d;
}

/* ------------------------------------------------------------------ Kotflügel vorne */
const WfO = curve([[0.4, 0.93], [0.7, 0.965], [1.0, 1.01], [1.33, 1.03], [1.65, 1.02], [2.0, 0.965], [2.25, 0.88], [2.42, 0.76]]);
const FfT = curve([[0.4, 0.68], [0.7, 0.745], [1.0, 0.8], [1.35, 0.825], [1.7, 0.81], [2.0, 0.76], [2.2, 0.69], [2.35, 0.6], [2.45, 0.5]]);
function fenderF(ax, y, z) {
  const outer = ax - (WfO(z) - 0.45 * sq(Math.max(0, y - 0.62)));
  // Kuppe quer: höchster Punkt bei x≈0,74, nach innen abfallend → Kante zur Haube
  const crown = FfT(z) - 0.9 * sq(Math.max(0, 0.7 - ax)) - 0.35 * sq(Math.max(0, ax - 0.8));
  const top = y - crown;
  const inner = 0.42 - ax;
  const bottom = 0.22 - y;
  const fr = z - 2.44, bk = 0.3 - z;
  let d = smax(outer, top, 0.05);
  d = smax(d, inner, 0.05);
  d = smax(d, bottom, 0.05);
  d = smax(d, fr, 0.12);
  d = smax(d, bk, 0.25);
  return d;
}

/* ------------------------------------------------------------------ Hüften hinten */
const WrO = curve([[-0.5, 0.93], [-0.85, 0.99], [-1.2, 1.035], [-1.6, 1.04], [-1.95, 1.0], [-2.2, 0.95]]);
const FrT = curve([[-0.45, 0.83], [-0.8, 0.93], [-1.2, 0.995], [-1.6, 1.0], [-1.95, 0.985], [-2.2, 0.965]]);
function haunch(ax, y, z) {
  const outer = ax - (WrO(z) - 0.42 * sq(Math.max(0, y - 0.66)));
  const crown = FrT(z) - 0.8 * sq(Math.max(0, 0.72 - ax)) - 0.3 * sq(Math.max(0, ax - 0.85));
  const top = y - crown;
  const inner = 0.44 - ax;
  const bottom = 0.25 - y;
  const fr = z + 0.42, bk = (tailZ(y) + 0.09 * Math.pow(Math.min(1.25, ax / 0.97), 4)) - z;
  let d = smax(outer, top, 0.05);
  d = smax(d, inner, 0.05);
  d = smax(d, bottom, 0.05);
  d = smax(d, fr, 0.3);
  d = smax(d, bk, 0.035);
  return d;
}

/* ------------------------------------------------------------------ Kabine */
export const Wc = curve([[-1.75, 0.0], [-1.5, 0.3], [-1.15, 0.5], [-0.75, 0.62], [-0.3, 0.68], [0.15, 0.69], [0.55, 0.66], [0.85, 0.6], [1.02, 0.52]]);
export const Hc = curve([[-1.75, 0.9], [-1.5, 0.95], [-1.15, 1.01], [-0.75, 1.085], [-0.35, 1.145], [0.0, 1.17], [0.25, 1.15], [0.5, 1.07], [0.75, 0.95], [1.0, 0.8]]);
const CAB_Y0 = 0.66, CAB_ZF = 1.02, CAB_ZB = -1.72;
function cabin(ax, y, z) {
  if (z > CAB_ZF + 0.3 || z < CAB_ZB - 0.3) return 1;
  const wc = Math.max(0.02, Wc(z)), hc = Math.max(CAB_Y0 + 0.02, Hc(z));
  const u = ax / wc, v = Math.max(0, y - CAB_Y0) / (hc - CAB_Y0);
  const n = 2.8;
  let d = (Math.pow(Math.pow(u, n) + Math.pow(v, n), 1 / n) - 1) * Math.min(wc, hc - CAB_Y0) * 0.9;
  d = smax(d, z - CAB_ZF, 0.05);
  d = smax(d, CAB_ZB - z, 0.2);
  return Math.max(d, 0.4 - y);
}

/* ------------------------------------------------------------------ Ausschnitte */
export function wells(ax, y, z) {
  const inner = 0.58;
  return Math.min(
    Math.max(Math.hypot(y - meta.rF, z - AF) - WELL_F, inner - ax),
    Math.max(Math.hypot(y - meta.rR, z - AR) - WELL_R, inner - ax));
}
const doorScoop = (ax, y, z) => ellipsoid(ax - 1.17, y - 0.49, z + 0.48, 0.29, 0.2, 0.7);
const sideIntake = (ax, y, z) => box(ax - 0.98, y - 0.5, z + 0.86, 0.16, 0.11, 0.13, 0.04);
function frontIntakes(ax, y, z) {
  const mouth = box(ax - 0.33, y - 0.235, z - 2.47, 0.24, 0.085, 0.22, 0.045); // zwei Öffnungen links/rechts des Mittelstegs
  const corner = box(ax - 0.80, y - 0.25, z - 2.30, 0.12, 0.07, 0.2, 0.035);
  return Math.min(mouth, corner);
}
const hoodVent = (ax, y, z) => box(ax, y - (Tc(z) + 0.0), z - 1.56, 0.27, 0.045, 0.22, 0.025);
const fenderGill = (ax, y, z) => box(ax - 0.76, y - (FfT(z) - 0.005), z - 0.84, 0.13, 0.035, 0.12, 0.02);
const deckLouvre = (ax, y, z) => box(ax - 0.5, y - (FrT(z) - 0.08), z + 1.7, 0.12, 0.05, 0.24, 0.02);
const diffuser = (ax, y, z) => box(ax, y - 0.13, z + 2.3, 0.78, 0.2, 0.3, 0.035);
const brakeDuct = (ax, y, z) => box(ax - 1.0, y - 0.47, z - 0.86, 0.07, 0.12, 0.1, 0.03); // Auslass hinter dem Vorderrad

/** Geschlossene Außenhaut (ohne Cockpit) – Grundlage für Einlegeteile wie Scheiben */
export function skin(x, y, z) {
  const ax = Math.abs(x);
  let d = core(ax, y, z);
  d = smin(d, fenderF(ax, y, z), 0.035);
  d = smin(d, haunch(ax, y, z), 0.035);
  d = smin(d, cabin(ax, y, z), 0.045);
  d = ssub(d, doorScoop(ax, y, z), 0.03);
  d = ssub(d, wells(ax, y, z), 0.035);
  d = ssub(d, sideIntake(ax, y, z), 0.028);
  d = ssub(d, frontIntakes(ax, y, z), 0.028);
  d = ssub(d, hoodVent(ax, y, z), 0.022);
  d = ssub(d, fenderGill(ax, y, z), 0.02);
  d = ssub(d, deckLouvre(ax, y, z), 0.02);
  d = ssub(d, diffuser(ax, y, z), 0.028);
  d = ssub(d, brakeDuct(ax, y, z), 0.022);
  return d;
}

/* ------------------------------------------------------------------ Cockpit
 * Hohlraum = Kabine + Wanne bis zum Boden, 4 cm Wandstärke zur Außenhaut.
 * Fensteröffnungen 3 cm kleiner als die Scheiben → die Scheiben liegen ringsum auf.
 */
export const COCKPIT = { zFront: 0.95, zRear: -0.95, floor: 0.16, wall: 0.04 };
function cockpit(ax, y, z) {
  const tub = box(ax, y - 0.5, z - (COCKPIT.zFront + COCKPIT.zRear) / 2, 0.72, 0.5 - COCKPIT.floor + 0.5, (COCKPIT.zFront - COCKPIT.zRear) / 2, 0.06);
  return Math.max(sdfOuter(ax, y, z) + COCKPIT.wall, tub, COCKPIT.floor - y);
}
function openings(ax, y, z) {
  const ins = 0.03;
  // Frontscheibe: senkrechtes Prisma unter dem Scheibenumriss
  const ws = Math.max(ax - (Wc(z) * 0.82 - ins), z - (0.94 - ins), (0.12 + ins) - z, 0.62 - y);
  // Seitenscheiben: waagerechtes Prisma (nur außen)
  const yb = 0.875 + ins, zf = -0.02 - ins;
  const sd = Math.max(yb - y, y - (Hc(z) - 0.075 - ins), (-0.86 + ins) - z, z - (zf - (y - 0.875) * 0.55), 0.3 - ax);
  return Math.min(ws, sd);
}
export function sdf(x, y, z) {
  const ax = Math.abs(x);
  let d = skin(x, y, z);
  d = smax(d, -cockpit(ax, y, z), 0.02);
  d = smax(d, -openings(ax, y, z), 0.025); // Fensteröffnungen durch die Wand (gerundete Kante)
  return d;
}

/** Farbfaktor je Scheitel (1 = Lack): Hohlräume und Unterboden abgedunkelt */
export function shade(x, y, z, nx, ny, nz) {
  const ax = Math.abs(x);
  // Tiefe unter der ungeschnittenen Außenhaut: Wände von Mulden/Radhäusern dunkel, weicher Verlauf über die Lippe
  // (Türmulde zählt zur Außenhaut und bleibt Lack)
  const depth = -ssub(sdfOuter(x, y, z), doorScoop(ax, y, z), 0.03);
  let f = clamp(1 - (depth - 0.006) / 0.014, 0, 1);
  if (ny < -0.6 || y < 0.11) f = Math.min(f, 0.06);  // Unterboden
  return f;
}

/* ------------------------------------------------------------------ Einlegeteile */
const DOWN = [0, -1, 0];
const roundRect = (len, r, s) => (s < r ? r - Math.sqrt(Math.max(0, r * r - (r - s) * (r - s))) : 0); // Einzug an runden Ecken

export function parts() {
  const out = { glassDark: [], glass: [], head: [], drl: [], tail: [], accent: [], roundel: [], trim: [], carbon: [], paint: [] };
  // ---------------- Frontscheibe (Draufsicht-Strahlen)
  {
    const z0 = 0.94, z1 = 0.12, rc = 0.08;
    out.glass.push(slab(skin, (u, v) => {
      const z = z0 + (z1 - z0) * v;
      const s = Math.min(z0 - z, z - z1);
      const hw = Wc(z) * 0.82 - roundRect(0, rc, s);
      return { o: [(u * 2 - 1) * hw, 2, z], d: DOWN };
    }, 24, 26));
  }
  // ---------------- Seitenscheiben (Strahlen von der Seite), D-Form
  for (const sg of [-1, 1]) {
    out.glass.push(slab(skin, (u, v) => {
      const zb = -0.86, zf = -0.02;
      const yb = 0.875;
      const yt = (z) => Hc(z) - 0.075;
      let z = zb + (zf - zb) * u;
      const top = yt(z) - 0.02 * Math.pow(Math.abs(u * 2 - 1), 4) * 2;
      const y = yb + (top - yb) * v;
      // vordere Kante folgt der A-Säule (schräg)
      z = Math.min(z, zf - (y - yb) * 0.55);
      return { o: [sg * 2, y, z], d: [-sg, 0, 0] };
    }, 26, 10));
  }
  // ---------------- Heckscheibe (klein, im Motordeckel)
  {
    const z0 = -0.92, z1 = -1.3, rc = 0.06;
    out.glassDark.push(slab(skin, (u, v) => {
      const z = z0 + (z1 - z0) * v, s = Math.min(z0 - z, z - z1);
      const hw = 0.26 - 0.08 * v - roundRect(0, rc, s);
      return { o: [(u * 2 - 1) * hw, 2, z], d: DOWN };
    }, 12, 12));
  }
  // ---------------- Scheinwerfer: schmal, nach hinten gezogen, auf der Kotflügelspitze
  for (const sg of [-1, 1]) {
    const A = [0.43, 2.31], Bp = [0.88, 2.03];
    const dir = [0, -0.62, -0.78];
    const map = (wid, lift) => (u, v) => {
      const x = A[0] + (Bp[0] - A[0]) * u, z = A[1] + (Bp[1] - A[1]) * u;
      const w = wid * (1 - 0.35 * u) * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * u)), 0.35);
      // quer zur Linie (Draufsicht)
      const lx = Bp[1] - A[1], lz = -(Bp[0] - A[0]), ll = Math.hypot(lx, lz);
      const off = (v * 2 - 1) * w;
      const px = x + lx / ll * off, pz = z + lz / ll * off;
      return { o: [sg * px, 0.66 + 0.62 * 1.5, pz + 0.78 * 1.5 + lift], d: dir };
    };
    out.trim.push(slab(skin, map(0.062, 0), 24, 6, 0.003, 0.006));
    out.head.push(slab(skin, map(0.045, 0), 24, 5, 0.006, 0.004));
    out.drl.push(slab(skin, (u, v) => map(0.045, 0)(0.05 + u * 0.9, 0.78 + v * 0.18), 24, 2, 0.008, 0.003));
  }
  // ---------------- Frontband („Hammerhai“) zwischen den Scheinwerfern
  out.trim.push(slab(skin, (u, v) => {
    const x = (u * 2 - 1) * 0.6;
    const yb = 0.37, yt = 0.43 - 0.03 * Math.pow(Math.abs(u * 2 - 1), 3);
    return { o: [x, yb + (yt - yb) * v, 4], d: [0, 0, -1] };
  }, 30, 4, 0.004, 0.006));
  // ---------------- Rückleuchten: je Seite zwei schmale Leisten
  for (const sg of [-1, 1]) {
    const bar = (x0, x1, y0, h) => slab(skin, (u, v) => {
      const x = x0 + (x1 - x0) * u;
      const end = Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * u)), 0.25);
      const y = y0 + (v - 0.5) * h * end;
      return { o: [sg * x, y, -4], d: [0, 0, 1] };
    }, 18, 3, 0.005, 0.006);
    out.tail.push(bar(0.42, 0.9, 0.82, 0.045));
    out.tail.push(bar(0.55, 0.86, 0.74, 0.03));
  }
  // ---------------- Rennstreifen (Draufsicht), unterbrochen an Haubenauslass, Scheiben und Lamellen
  const stripe = (xa, xb, za, zb, nz) => slab(skin, (u, v) => {
    const x = xa + (xb - xa) * u, z = za + (zb - za) * v;
    return { o: [x, 2, z], d: DOWN };
  }, 2, nz, 0.003, 0.005);
  for (const sg of [-1, 1]) {
    for (const [xa, xb] of [[0.075, 0.155], [0.175, 0.2]]) {
      const X0 = sg > 0 ? xa : -xb, X1 = sg > 0 ? xb : -xa;
      out.accent.push(stripe(X0, X1, 2.3, 1.82, 20));
      out.accent.push(stripe(X0, X1, 1.3, 0.955, 14));
      out.accent.push(stripe(X0, X1, 0.1, -0.9, 30));
      out.accent.push(stripe(X0, X1, -1.32, -2.2, 30));
    }
  }
  // ---------------- Seitenlinie in Akzentfarbe
  for (const sg of [-1, 1]) {
    out.accent.push(slab(skin, (u, v) => {
      const z = -0.88 + 1.78 * u, y = 0.27 + 0.025 * v;
      return { o: [sg * 2, y, z], d: [-sg, 0, 0] };
    }, 40, 2, 0.003, 0.005));
  }
  // ---------------- Startnummer (rund) an der Tür
  for (const sg of [-1, 1]) {
    const C = { z: 0.45, y: 0.52, r: 0.16 };
    out.roundel.push(slab(skin, (u, v) => {
      // Quadrat → Kreisscheibe (konzentrische Abbildung)
      const a = u * 2 - 1, b = v * 2 - 1;
      let r, phi;
      if (a === 0 && b === 0) { r = 0; phi = 0; }
      else if (Math.abs(a) > Math.abs(b)) { r = a; phi = (Math.PI / 4) * (b / a); }
      else { r = b; phi = Math.PI / 2 - (Math.PI / 4) * (a / b); }
      const dz = r * Math.cos(phi), dy = r * Math.sin(phi);
      // Ziffern auf beiden Seiten lesbar: Blickrichtung von außen
      const uu = 0.5 + (sg > 0 ? -dz : dz) * 0.5, vv = 0.5 + dy * 0.5;
      return { o: [sg * 2, C.y + dy * C.r, C.z + dz * C.r], d: [-sg, 0, 0], uv: [uu, vv] };
    }, 16, 16, 0.003, 0.005));
  }
  // ---------------- Lamellen in den Mulden: einzelne geschlossene Leisten (je 12 Dreiecke)
  const slats = (cx, hx, z0, z1, pitch, hh, tilt, depth) => {
    const list = [];
    for (let z = z0; z <= z1 + 1e-6; z += pitch) {
      let ys = Infinity;
      for (let t = -1; t <= 1; t += 0.25) ys = Math.min(ys, sdfSurfaceY(cx + t * hx, z));
      list.push(boxMesh([cx, ys - depth, z], [hx, hh, 0.005], tilt));
    }
    return list;
  };
  out.trim.push(...slats(0, 0.245, 1.38, 1.74, 0.045, 0.02, 0.35, 0.028));
  for (const sg of [-1, 1]) {
    out.trim.push(...slats(sg * 0.76, 0.105, 0.75, 0.93, 0.045, 0.014, 0.35, 0.022));
    out.trim.push(...slats(sg * 0.5, 0.1, -1.88, -1.52, 0.045, 0.02, -0.35, 0.03));
  }
  // ---------------- Spiegel (Gehäuse lackiert, Fuß dunkel) als Volumen
  const mirror = (x, y, z) => {
    const ax = Math.abs(x);
    const housing = smax(ellipsoid(ax - 0.99, y - 0.955, z - 0.56, 0.115, 0.06, 0.085), 0.535 - z, 0.012); // hinten flach (Glas)
    const foot = box(ax - 0.9, y - 0.9, z - 0.6, 0.09, 0.012, 0.03, 0.01);
    const stalk = box(ax - 0.95, y - 0.92, z - 0.6, 0.02, 0.035, 0.016, 0.008);
    return smin(smin(housing, stalk, 0.015), foot, 0.01);
  };
  for (const sg of [-1, 1]) {
    const m = surfaceNets((x, y, z) => mirror(x, y, z) + (sg * x < 0 ? 1 : 0), { x: sg > 0 ? [0.78, 1.15] : [-1.15, -0.78], y: [0.85, 1.04], z: [0.45, 0.68] }, 0.009);
    out.paint.push({ P: m.P, N: m.N, UV: new Float32Array(m.nV * 2), I: m.tris });
    // Spiegelglas hinten
    out.trim.push(slab(mirror, (u, v) => ({ o: [sg * (0.93 + u * 0.14), 0.93 + v * 0.05, 0.2], d: [0, 0, 1] }), 8, 4, 0.002, 0.004));
  }
  return out;
}

// Höhe der Außenhaut von oben (für Lamellen)
function sdfSurfaceY(x, z) {
  let lo = 0.3, hi = 1.3;
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; (sdfOuter(x, m, z) < 0 ? (lo = m) : (hi = m)); }
  return lo;
}
// Außenhaut ohne die Mulden
function sdfOuter(x, y, z) {
  const ax = Math.abs(x);
  let d = core(ax, y, z);
  d = smin(d, fenderF(ax, y, z), 0.035);
  d = smin(d, haunch(ax, y, z), 0.035);
  return smin(d, cabin(ax, y, z), 0.045);
}

/** Geschlossener Quader (flache Normalen), um die x-Achse um `tilt` geneigt */
function boxMesh(c, h, tilt) {
  const cs = Math.cos(tilt), sn = Math.sin(tilt);
  const rot = (x, y, z) => [x, y * cs - z * sn, y * sn + z * cs];
  const P = [], N = [], I = [];
  const faces = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]
  ];
  for (const [n, u, v] of faces) {
    const base = P.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const lx = (n[0] + u[0] * su + v[0] * sv) * h[0], ly = (n[1] + u[1] * su + v[1] * sv) * h[1], lz = (n[2] + u[2] * su + v[2] * sv) * h[2];
      const r = rot(lx, ly, lz);
      P.push(c[0] + r[0], c[1] + r[1], c[2] + r[2]);
      N.push(...rot(n[0], n[1], n[2]));
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const m = { P: new Float32Array(P), N: new Float32Array(N), UV: new Float32Array(P.length / 3 * 2), I };
  return fixOrientation(m);
}
