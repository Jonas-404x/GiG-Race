// GiG-Race – Werkzeuge für Distanzfelder (SDF) der Karosserien
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** weiches Minimum (Vereinigung mit Verrundung k) */
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}
/** weiches Maximum (Schnitt mit Verrundung k) */
export function smax(a, b, k) { return -smin(-a, -b, k); }
/** Abziehen von b aus a mit Verrundung */
export function ssub(a, b, k) { return smax(a, -b, k); }

/** Monotone kubische Kurve durch Stützpunkte [[t, v], …] (kein Überschwingen) */
export function curve(keys) {
  keys = keys.slice().sort((a, b) => a[0] - b[0]); // Reihenfolge der Stützpunkte egal
  const n = keys.length;
  const t = keys.map(k => k[0]), v = keys.map(k => k[1]);
  const d = new Array(n - 1), m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (v[i + 1] - v[i]) / (t[i + 1] - t[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const tau = 3 / Math.sqrt(s); m[i] = tau * a * d[i]; m[i + 1] = tau * b * d[i]; }
  }
  return (x) => {
    if (x <= t[0]) return v[0];
    if (x >= t[n - 1]) return v[n - 1];
    let i = 0;
    while (x > t[i + 1]) i++;
    const h = t[i + 1] - t[i], s = (x - t[i]) / h;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * v[i + 1] + (s3 - s2) * h * m[i + 1];
  };
}

/** Ellipsoid (Näherung) */
export function ellipsoid(px, py, pz, rx, ry, rz) {
  const k0 = Math.hypot(px / rx, py / ry, pz / rz);
  return (k0 - 1) * Math.min(rx, ry, rz);
}
/** abgerundeter Quader, Halbmaße hx/hy/hz, Radius r */
export function box(px, py, pz, hx, hy, hz, r = 0) {
  const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r, qz = Math.abs(pz) - hz + r;
  const o = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  return o + Math.min(Math.max(qx, qy, qz), 0) - r;
}
/** Zylinder entlang X, Radius r, Halbbreite hx */
export function cylX(py, pz, px, r, hx) {
  const dr = Math.hypot(py, pz) - r, dx = Math.abs(px) - hx;
  return Math.min(Math.max(dr, dx), 0) + Math.hypot(Math.max(dr, 0), Math.max(dx, 0));
}
