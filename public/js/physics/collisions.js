/*
 * GiG-Race – Kollisionen
 * - Fahrzeug ↔ Fahrzeug: orientierte Boxen (SAT in der Draufsicht) + Impulsantwort mit Drehimpuls,
 *   dadurch wird man bei Berührungen realistisch weggeschoben oder angedreht.
 * - Fahrzeug ↔ Streckenbegrenzung (Leitplanken, Reifenstapel, Boxenmauer).
 *
 * "Körper" brauchen: pos, quat, vel, angVel, mass, inertia (lokal), bodyHalf.
 */
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _n = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3();
const _r = new THREE.Vector3(), _va = new THREE.Vector3(), _vb = new THREE.Vector3();
const _qi = new THREE.Quaternion();
const _imp = new THREE.Vector3();

export function invMassAt(body, point, n) {
  if (body.mass === Infinity) return 0;
  _r.copy(point).sub(body.pos);
  _a.crossVectors(_r, n);
  _qi.copy(body.quat).invert();
  _a.applyQuaternion(_qi);
  _b.set(_a.x / body.inertia.x, _a.y / body.inertia.y, _a.z / body.inertia.z);
  _b.applyQuaternion(body.quat);
  _c.crossVectors(_b, _r);
  return 1 / body.mass + _c.dot(n);
}

export function pointVel(body, point, out) {
  _r.copy(point).sub(body.pos);
  return out.crossVectors(body.angVel, _r).add(body.vel);
}

export function applyImpulse(body, imp, point) {
  body.vel.addScaledVector(imp, 1 / body.mass);
  _r.copy(point).sub(body.pos);
  _a.crossVectors(_r, imp);
  _qi.copy(body.quat).invert();
  _a.applyQuaternion(_qi);
  _a.set(_a.x / body.inertia.x, _a.y / body.inertia.y, _a.z / body.inertia.z);
  _a.applyQuaternion(body.quat);
  body.angVel.add(_a);
}

/* ---------------------------------------------------------------- Box-Hilfen (2D) */

function boxAxes(body, out) {
  // Vorwärts- und Rechtsvektor in XZ, normiert
  const q = body.quat;
  // lokal +Z
  let fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  let l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
  out.fx = fx; out.fz = fz;
  out.rx = fz; out.rz = -fx; // rechts = (fz, -fx)
  out.cx = body.pos.x; out.cz = body.pos.z;
  out.hw = body.bodyHalf.x; out.hl = body.bodyHalf.z;
  return out;
}

function corners(b, out) {
  let k = 0;
  for (const sl of [1, -1]) for (const sw of [1, -1]) {
    out[k++] = b.cx + b.fx * b.hl * sl + b.rx * b.hw * sw;
    out[k++] = b.cz + b.fz * b.hl * sl + b.rz * b.hw * sw;
  }
  return out;
}

function project(cs, ax, az) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < 8; i += 2) {
    const d = cs[i] * ax + cs[i + 1] * az;
    if (d < mn) mn = d; if (d > mx) mx = d;
  }
  return [mn, mx];
}

function pointInBox(px, pz, b) {
  const dx = px - b.cx, dz = pz - b.cz;
  const lf = dx * b.fx + dz * b.fz, lr = dx * b.rx + dz * b.rz;
  return Math.abs(lf) <= b.hl && Math.abs(lr) <= b.hw;
}

const A = {}, B = {};
const ca = new Array(8), cb = new Array(8);

/**
 * Prüft und löst eine Kollision zwischen zwei Fahrzeugen.
 * applyA/applyB: ob der Impuls auf A bzw. B angewendet wird (entfernte Autos werden nur gelesen).
 * Rückgabe: Aufprallgeschwindigkeit (0 = keine Kollision).
 */
export function collideCars(a, b, applyA = true, applyB = true) {
  if (Math.abs(a.pos.y - b.pos.y) > 1.6) return 0;
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const reach = a.bodyHalf.z + b.bodyHalf.z + 0.5;
  if (dx * dx + dz * dz > reach * reach) return 0;

  boxAxes(a, A); boxAxes(b, B);
  corners(A, ca); corners(B, cb);
  const axes = [[A.fx, A.fz], [A.rx, A.rz], [B.fx, B.fz], [B.rx, B.rz]];
  let minPen = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of axes) {
    const [a0, a1] = project(ca, ax, az);
    const [b0, b1] = project(cb, ax, az);
    const pen = Math.min(a1 - b0, b1 - a0);
    if (pen <= 0) return 0;
    if (pen < minPen) { minPen = pen; nx = ax; nz = az; }
  }
  // Normale von A nach B ausrichten
  if (nx * dx + nz * dz < 0) { nx = -nx; nz = -nz; }

  // Kontaktpunkt: Ecken, die in der jeweils anderen Box liegen
  let px = 0, pz = 0, cnt = 0;
  for (let i = 0; i < 8; i += 2) {
    if (pointInBox(cb[i], cb[i + 1], A)) { px += cb[i]; pz += cb[i + 1]; cnt++; }
    if (pointInBox(ca[i], ca[i + 1], B)) { px += ca[i]; pz += ca[i + 1]; cnt++; }
  }
  if (cnt) { px /= cnt; pz /= cnt; } else { px = (a.pos.x + b.pos.x) / 2; pz = (a.pos.z + b.pos.z) / 2; }
  const py = (a.pos.y + b.pos.y) / 2;
  _p.set(px, py, pz);
  _n.set(nx, 0, nz);

  // Positionskorrektur (nach inverser Masse aufgeteilt)
  const ima = 1 / a.mass, imb = 1 / b.mass;
  const corr = Math.max(0, minPen - 0.005) * 0.8;
  const sumIm = ima + imb;
  if (applyA) a.pos.addScaledVector(_n, -corr * ima / sumIm);
  if (applyB) b.pos.addScaledVector(_n, corr * imb / sumIm);

  // Relativgeschwindigkeit
  pointVel(a, _p, _va); pointVel(b, _p, _vb);
  const rvx = _vb.x - _va.x, rvz = _vb.z - _va.z;
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return 0.0001; // trennen sich bereits

  const e = 0.18;
  const k = invMassAt(a, _p, _n) + invMassAt(b, _p, _n);
  const j = -(1 + e) * vn / k;
  _imp.copy(_n).multiplyScalar(j);
  if (applyA) applyImpulse(a, _imp.clone().negate(), _p);
  if (applyB) applyImpulse(b, _imp, _p);

  // Reibung (Blech an Blech)
  _t.set(rvx - vn * nx, 0, rvz - vn * nz);
  const vt = _t.length();
  if (vt > 0.01) {
    _t.divideScalar(vt);
    const kt = invMassAt(a, _p, _t) + invMassAt(b, _p, _t);
    const jt = Math.min(vt / kt, 0.35 * j);
    _imp.copy(_t).multiplyScalar(jt);
    if (applyA) applyImpulse(a, _imp, _p);
    if (applyB) applyImpulse(b, _imp.clone().negate(), _p);
  }
  return -vn;
}

/* --------------------------------------------------------------- Streckenbegrenzung */

const WALL_PTS = [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1], [0.5, 1], [0.5, -1], [-0.5, 1], [-0.5, -1]];

/** Kollision mit Leitplanken/Mauern. Rückgabe: Aufprallgeschwindigkeit. */
export function collideWalls(car, track) {
  boxAxes(car, A);
  let maxImpact = 0;
  for (const [sl, sw] of WALL_PTS) {
    const px = A.cx + A.fx * A.hl * sl + A.rx * A.hw * sw;
    const pz = A.cz + A.fz * A.hl * sl + A.rz * A.hw * sw;
    const wc = track.wallContact(px, pz, car.hint, car.trackD);
    if (!wc || wc.pen <= 0) continue;
    _n.set(wc.nx, 0, wc.nz);
    _p.set(px, car.pos.y, pz);
    car.pos.addScaledVector(_n, wc.pen);
    pointVel(car, _p, _va);
    const vn = _va.dot(_n);
    if (vn >= 0) continue;
    const e = 0.25;
    const k = invMassAt(car, _p, _n);
    const j = -(1 + e) * vn / k;
    _imp.copy(_n).multiplyScalar(j);
    applyImpulse(car, _imp, _p);
    // Reibung entlang der Wand
    _t.copy(_va).addScaledVector(_n, -vn); _t.y = 0;
    const vt = _t.length();
    if (vt > 0.01) {
      _t.divideScalar(vt);
      const kt = invMassAt(car, _p, _t);
      const jt = Math.min(vt / kt, 0.3 * j);
      _imp.copy(_t).multiplyScalar(-jt);
      applyImpulse(car, _imp, _p);
    }
    maxImpact = Math.max(maxImpact, -vn);
  }
  return maxImpact;
}
