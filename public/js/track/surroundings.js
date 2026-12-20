/*
 * GiG-Race – echte Umgebung der Strecke: Gelände aus dem Höhenmodell, Wälder, Gebäude und Tribünen an ihren wirklichen Plätzen.
 * Reine Platzierung (planSurroundings) und Zeichnen (buildSurroundings) sind getrennt, damit Tests ohne Grafik auskommen.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { randomSeed, createClearance } from './sceneryPlan.js';
import { canvasTexture } from './textures.js';

/* ------------------------------------------------------------ Gelände lesen */
export function heightAt(d, x, z) {
  const fx = Math.max(0, Math.min(d.nx - 1.001, (x - d.x0) / d.cell)), fz = Math.max(0, Math.min(d.nz - 1.001, (z - d.z0) / d.cell));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h = d.height, k = j * d.nx + i;
  return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + d.nx] * (1 - u) + h[k + d.nx + 1] * u) * v;
}
export function landAt(d, x, z) {
  const i = Math.floor((x - d.x0) / d.lc), j = Math.floor((z - d.z0) / d.lc);
  return i < 0 || j < 0 || i >= d.w || j >= d.hh ? 0 : d.land[j * d.w + i];
}

/** Abstand jeder Bodenzelle zum Streckenrand (Mauer), bis 420 m. Einmal gerechnet, danach nur noch Nachschlagen. */
function distanceField(track, d) {
  const f = new Float32Array(d.w * d.hh).fill(1e4), R = 420, c = d.lc;
  for (let s = 0; s < track.n; s += 4) {
    const p = track.p[s], wall = Math.max(p.wallL, p.wallR);
    const i0 = Math.max(0, Math.floor((p.x - R - d.x0) / c)), i1 = Math.min(d.w - 1, Math.ceil((p.x + R - d.x0) / c));
    const j0 = Math.max(0, Math.floor((p.z - R - d.z0) / c)), j1 = Math.min(d.hh - 1, Math.ceil((p.z + R - d.z0) / c));
    for (let j = j0; j <= j1; j++) {
      const dz = d.z0 + (j + 0.5) * c - p.z, row = j * d.w;
      for (let i = i0; i <= i1; i++) {
        const dx = d.x0 + (i + 0.5) * c - p.x, q = dx * dx + dz * dz;
        if (q < R * R) { const v = Math.sqrt(q) - wall; if (v < f[row + i]) f[row + i] = v; }
      }
    }
  }
  return f;
}

// Anteil der Baumarten [Laub A, Laub B, Fichte, Kiefer] je Landschaft
const MIX = { eifel: [3, 3, 4, 1], ardennes: [2, 2, 6, 1], park: [5, 5, 0, 0], plain: [3, 2, 1, 5], alps: [1, 1, 8, 1], field: [5, 5, 0, 1], dunes: [1, 2, 0, 3] };

export function planSurroundings(track, place, gfx = {}) {
  const random = randomSeed(4711 + track.n), dist = distanceField(track, place), c = place.lc, amount = gfx.trees ?? 1;
  const at = (x, z) => { const i = Math.floor((x - place.x0) / c), j = Math.floor((z - place.z0) / c); return i < 0 || j < 0 || i >= place.w || j >= place.hh ? 1e4 : dist[j * place.w + i]; };
  const pit = track.pit, out = {}, hint = { seg: -1 };
  /** Boxengebäude und Fahrerlager freihalten */
  const paddock = (x, z, more) => {
    hint.seg = -1; track.project(x, z, hint, out);
    const a = out.d * pit.side;
    return a > 0 && a < pit.laneOut + 52 + more && track.inRange(out.s, pit.entryS - 10 - more, pit.exitS + 10 + more);
  };
  const buildings = [], stands = [];
  for (const b of place.b) {
    const pts = []; for (let i = 2; i < b.length; i += 2) pts.push([b[i], b[i + 1]]);
    let cx = 0, cz = 0, near = 1e9;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 8));
      cx += p[0] / pts.length; cz += p[1] / pts.length;
      for (let k = 0; k < n; k++) near = Math.min(near, at(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n));
    }
    near = Math.min(near, at(cx, cz));
    if (near < 9 || paddock(cx, cz, 12)) continue;
    (b[0] && near < 90 ? stands : buildings).push({ pts, x: cx, z: cz, h: b[1], near });
  }
  // Tribünen gegenüber der Box, falls die Karte dort keine kennt
  const made = [];
  for (let s = -150; s <= 150; s += 50) {
    const p = track.pointAt(s, 0), i = Math.floor(track.wrapS(s) / 2) % track.n, wall = pit.side > 0 ? track.p[i].wallL : track.p[i].wallR;
    const c0 = track.pointAt(s, -pit.side * (wall + 13));
    if (stands.some(q => Math.hypot(q.x - c0.x, q.z - c0.z) < 70) || Math.abs(track.p[i].k) > 0.004 || at(c0.x, c0.z) < 3) continue;
    made.push({ x: c0.x, z: c0.z, len: 46, deep: 13, face: Math.atan2(p.x - c0.x, p.z - c0.z), near: 5 });
  }
  for (const q of stands) {             // Umriss → Rechteck entlang der längsten Kante, Blick zur Strecke
    let best = 0, ux = 1, uz = 0;
    q.pts.forEach((p, i) => { const r = q.pts[(i + 1) % q.pts.length], l = Math.hypot(r[0] - p[0], r[1] - p[1]); if (l > best) { best = l; ux = (r[0] - p[0]) / l; uz = (r[1] - p[1]) / l; } });
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (const p of q.pts) { const a = p[0] * ux + p[1] * uz, b = -p[0] * uz + p[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const a = (a0 + a1) / 2, b = (b0 + b1) / 2, x = a * ux - b * uz, z = a * uz + b * ux;
    hint.seg = -1; track.project(x, z, hint, out);
    const p = track.pointAt(out.s, 0), side = (p.x - x) * -uz + (p.z - z) * ux > 0 ? 1 : -1;
    const len = Math.min(170, a1 - a0), deep = Math.min(32, b1 - b0);
    if (deep > 4 && len > 10) made.push({ x, z, len, deep, face: Math.atan2(-uz * side, ux * side), near: q.near });
  }
  // Bäume
  const trees = [], mix = MIX[track.def.theme] || MIX.field, sum = mix.reduce((a, b) => a + b, 0);
  const kind = () => { let r = random() * sum; for (let i = 0; i < 4; i++) { r -= mix[i]; if (r < 0) return i; } return 0; };
  const solid = [...buildings.map(b => [b.x, b.z, Math.max(...b.pts.map(p => Math.hypot(p[0] - b.x, p[1] - b.z)))]), ...made.map(m => [m.x, m.z, Math.max(m.len, m.deep) / 2])];
  const bins = new Map();
  for (const q of solid) for (let i = Math.floor((q[0] - q[2] - 6) / 60); i <= Math.floor((q[0] + q[2] + 6) / 60); i++) for (let j = Math.floor((q[1] - q[2] - 6) / 60); j <= Math.floor((q[1] + q[2] + 6) / 60); j++) { const k = i + ':' + j; if (!bins.has(k)) bins.set(k, []); bins.get(k).push(q); }
  const free = (x, z) => !(bins.get(Math.floor(x / 60) + ':' + Math.floor(z / 60)) || []).some(q => Math.hypot(x - q[0], z - q[1]) < q[2] + 4);
  if (amount > 0) for (let j = 0; j < place.hh; j++) for (let i = 0; i < place.w; i++) {
    const land = place.land[j * place.w + i], far = dist[j * place.w + i];
    if (land === 2 || land === 6 || far < 7) continue;
    let p = land === 1 ? (far < 70 ? 0.95 : far < 200 ? 0.5 : far < 420 ? 0.26 : 0.1) : land === 7 ? 0.2 : land === 4 ? 0.05 : land === 3 ? 0.002 : land === 5 ? 0 : 0.013;
    if (random() > p * Math.min(1.4, amount * (far < 70 ? 1.3 : 1))) continue;
    const x = place.x0 + (i + random()) * c, z = place.z0 + (j + random()) * c;
    if (at(x, z) < 6 || paddock(x, z, 0) || !free(x, z)) continue;
    const k = kind(), small = land === 7 || track.def.theme === 'dunes';
    // Weiter hinten stehen weniger, dafür breitere Bäume: der Wald bleibt dicht
    const size = (small ? 4 + random() * 4 : k >= 2 ? 14 + random() * 9 : 10 + random() * 7) * (land === 1 && far > 200 ? 1.25 : 1);
    trees.push({ x, z, kind: k, size, wide: land === 1 && far > 120 ? 1.35 : 1, tone: random(), turn: random() * Math.PI });
  }
  const grass = [];
  if (gfx.details !== false && amount > 0) {
    const safe = createClearance(track), rnd = randomSeed(8163 + track.n), edge = [];
    for (const t of trees) {
      if (landAt(place, t.x, t.z) !== 1 || at(t.x, t.z) > 180) continue;
      // Kleine, versetzte Gruppen verdichten nur den nahen Waldrand.
      for (let k = 0; k < 2; k++) {
        const x = t.x + (rnd() - 0.5) * 15, z = t.z + (rnd() - 0.5) * 15;
        const size = k ? 2.5 + rnd() * 2.5 : 8 + rnd() * 6;
        const wide = k ? 1.5 : 1.15, radius = size * wide * 0.5 + 0.4;
        if (landAt(place, x, z) !== 1 || paddock(x, z, size) || !free(x, z) || !safe(x, z, radius)) continue;
        edge.push({ x, z, kind: t.kind, size, wide, radius, tone: rnd(), turn: rnd() * Math.PI, undergrowth: !!k });
      }
    }
    trees.push(...edge);
    for (let j = 0; j < place.hh && grass.length < 900; j++) for (let i = 0; i < place.w && grass.length < 900; i++) {
      const land = place.land[j * place.w + i], far = dist[j * place.w + i];
      if ((land !== 0 && land !== 4 && land !== 7) || far < 8 || far > 65 || rnd() > 0.45 * amount) continue;
      const x = place.x0 + (i + rnd()) * c, z = place.z0 + (j + rnd()) * c;
      if (paddock(x, z, 2) || !free(x, z) || !safe(x, z, 1.5)) continue;
      grass.push({ x, z, size: 0.35 + rnd() * 0.45, turn: rnd() * Math.PI, tone: rnd(), radius: 1.5 });
    }
  }
  return { buildings, stands: made, trees, grass };
}

/* ------------------------------------------------------------ Bilder */
const crowd = () => canvasTexture(1024, 64, (g, w, h) => {
  const rnd = randomSeed(77), wear = ['#c9302c', '#e8e6df', '#24406e', '#2b2b2e', '#e0b12f', '#5c6b73', '#3f7d4e', '#d96f28', '#8d95a0', '#f2f2f0'];
  g.fillStyle = '#3a4048'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    const x = i * 25.6 + 12.8;
    g.fillStyle = i % 2 ? '#2c5a8c' : '#336499'; g.fillRect(x - 10, 26, 20, 30);      // Sitzschale
    if (rnd() < 0.2) continue;
    g.fillStyle = wear[(rnd() * wear.length) | 0]; g.beginPath(); g.roundRect?.(x - 9, 24 + rnd() * 5, 18, 36, 6); g.fill();
    g.fillStyle = ['#e2b594', '#c68e6a', '#8d5a3c', '#f0c9a8'][(rnd() * 4) | 0]; g.beginPath(); g.arc(x, 17 + rnd() * 4, 6, 0, 7); g.fill();
    if (rnd() < 0.45) { g.fillStyle = wear[(rnd() * wear.length) | 0]; g.fillRect(x - 6.5, 9 + rnd() * 3, 13, 5); }
  }
});
const facade = (kind = 0, simple = false) => canvasTexture(256, 256, (g, w, h) => {
  if (simple) {
    g.fillStyle = '#bcb8aa'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,.05)'; for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2);
    for (const x of [44, 172]) for (const y of [70, 198]) {
      g.fillStyle = '#8a8f93'; g.fillRect(x - 3, y - 43, 46, 70); g.fillStyle = '#39454f'; g.fillRect(x, y - 40, 40, 64);
      g.fillStyle = 'rgba(190,215,235,.35)'; g.fillRect(x, y - 40, 40, 24); g.fillStyle = '#c8ccce'; g.fillRect(x + 18, y - 40, 3, 64);
    }
    return;
  }
  const rnd = randomSeed(87 + kind);
  g.fillStyle = ['#bcb8aa', '#939c9e', '#a8adb0'][kind]; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 4) {
    g.fillStyle = `rgba(40,38,30,${0.015 + rnd() * 0.04})`; g.fillRect(0, y, w, 2);
  }
  if (kind === 1) {
    g.fillStyle = '#737d80'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 2, h);
    g.fillStyle = '#4c585e'; g.fillRect(26, 142, 128, 114);
    g.fillStyle = '#697479'; for (let y = 146; y < h; y += 12) g.fillRect(28, y, 124, 2);
    g.fillStyle = '#34474f'; g.fillRect(14, 38, 228, 28);
    g.fillStyle = '#a4adae'; for (let x = 16; x < w; x += 38) g.fillRect(x, 38, 3, 28);
  } else {
    const xs = kind === 2 ? [8, 70, 132, 194] : [32, 166];
    for (const x of xs) for (const y of [30, 158]) {
      const width = kind === 2 ? 52 : 42;
      g.fillStyle = '#737a7b'; g.fillRect(x - 3, y - 3, width + 6, 74);
      g.fillStyle = rnd() < 0.3 ? '#626b6b' : '#354851'; g.fillRect(x, y, width, 66);
      g.fillStyle = 'rgba(163,187,198,.26)'; g.fillRect(x, y, width, 22 + rnd() * 24);
      g.fillStyle = '#9b9f99'; g.fillRect(x + width / 2, y, 2, 66);
      g.fillStyle = '#777c78'; g.fillRect(x - 4, y + 68, width + 8, 4);
    }
  }
  g.fillStyle = 'rgba(38,35,29,.18)'; g.fillRect(0, 248, w, 8);
});

/* ------------------------------------------------------------ Zeichnen */
export function buildSurroundings(track, group, assets, gfx, terrainH, tod) {
  const place = assets.place, plan = planSurroundings(track, place, gfx), night = tod === 'night';
  /* Bäume: zwei gekreuzte Tafeln, blockweise gebündelt, damit nur Sichtbares gezeichnet wird */
  const quads = [0, 1, 2, 3].map(k => {
    const gs = [0, Math.PI / 2].map(a => {
      const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.48, 0); g.rotateY(a);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (k + 0.004 + uv.getX(i) * 0.992) / 4, uv.getY(i));
      const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);   // Licht wie von oben: Tafeln fallen nicht auf
      return g;
    });
    const m = mergeGeometries(gs); gs.forEach(g => g.dispose()); return m;
  });
  const leaf = new THREE.MeshLambertMaterial({ map: assets.trees, alphaTest: 0.42, side: THREE.DoubleSide });
  // Rückseiten nicht umdrehen: beide Seiten einer Tafel werden gleich beleuchtet
  leaf.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;'); };
  const blocks = new Map(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3(), tint = new THREE.Color();
  for (const t of plan.trees) { const k = t.kind + ':' + Math.floor(t.x / 500) + ':' + Math.floor(t.z / 500); if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(t); }
  for (const list of blocks.values()) {
    const mesh = new THREE.InstancedMesh(quads[list[0].kind], leaf, list.length);
    list.forEach((t, i) => {
      pos.set(t.x, terrainH(t.x, t.z).y - 0.2, t.z); scl.set(t.size * t.wide, t.size, t.size * t.wide);
      mesh.setMatrixAt(i, M.compose(pos, q.setFromAxisAngle(up, t.turn), scl));
      mesh.setColorAt(i, tint.setHSL(0.17 + t.tone * 0.1, t.undergrowth ? 0.3 : 0.22, t.undergrowth ? 0.37 + t.tone * 0.12 : 0.5 + t.tone * 0.2));
    });
    mesh.computeBoundingSphere(); mesh.castShadow = gfx.shadows > 0; mesh.name = 'wald'; group.add(mesh);
  }
  if (plan.grass.length) {
    const map = canvasTexture(128, 128, g => {
      const rnd = randomSeed(391);
      g.clearRect(0, 0, 128, 128);
      for (let i = 0; i < 65; i++) {
        const x = 12 + rnd() * 104, mid = Math.sin((x - 12) / 104 * Math.PI);   // zum Rand hin kürzer, sonst wirkt es wie ein Streifen
        g.strokeStyle = ['#7f9a4a', '#98a158', '#688a3c'][i % 3]; g.lineWidth = 1.5 + rnd() * 2;
        g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + rnd() * 18 - 9, 100, x + rnd() * 24 - 12, 120 - mid * (30 + rnd() * 80)); g.stroke();
      }
    });
    const planes = [0, Math.PI / 2].map(a => { const g = new THREE.PlaneGeometry(2.5, 1); g.translate(0, 0.5, 0); g.rotateY(a); return g; });
    const geo = mergeGeometries(planes); planes.forEach(g => g.dispose());
    // Licht wie auf dem Boden daneben, sonst stehen die Büschel als dunkle Flecken im Gras
    for (let i = 0, n = geo.attributes.normal; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    const mat = new THREE.MeshLambertMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, plan.grass.length);
    plan.grass.forEach((t, i) => {
      pos.set(t.x, terrainH(t.x, t.z).y - 0.03, t.z); scl.set(1, t.size, 1);
      mesh.setMatrixAt(i, M.compose(pos, q.setFromAxisAngle(up, t.turn), scl));
      mesh.setColorAt(i, tint.setHSL(0.2, 0.2, 0.82 + t.tone * 0.14));
    });
    mesh.computeBoundingSphere(); mesh.name = 'hohes-gras'; group.add(mesh);
  }

  /* Gebäude: Grundriss hochgezogen, kleine Häuser bekommen ein Satteldach */
  const walls = Array.from({ length: gfx.details ? 3 : 1 }, () => ({ p: [], n: [], u: [], c: [] })), roof = { p: [], n: [], u: [], c: [] };
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const tri = (o, A, B, C, col, uvs) => {
    a.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]); b.set(C[0] - A[0], C[1] - A[1], C[2] - A[2]); a.cross(b).normalize();
    [A, B, C].forEach((v, i) => { o.p.push(...v); o.n.push(a.x, a.y, a.z); o.u.push(...(uvs ? uvs[i] : [v[0] / 6, v[2] / 6])); o.c.push(...col); });
  };
  const plaster = [[0.86, 0.83, 0.76], [0.8, 0.8, 0.79], [0.9, 0.87, 0.8], [0.72, 0.62, 0.52], [0.78, 0.74, 0.68]], hall = [[0.62, 0.66, 0.69], [0.74, 0.75, 0.75], [0.5, 0.56, 0.6]];
  const near = gfx.details ? 1e9 : 160;
  plan.buildings.forEach((h, n) => {
    if (h.near > near) return;
    let pts = h.pts; if (THREE.ShapeUtils.area(pts.map(p => ({ x: p[0], y: p[1] }))) > 0) pts = [...pts].reverse();
    const y0 = Math.min(...pts.map(p => terrainH(p[0], p[1]).y)) - 0.5, y1 = Math.max(...pts.map(p => terrainH(p[0], p[1]).y)) + h.h;
    const size = Math.abs(THREE.ShapeUtils.area(pts.map(p => ({ x: p[0], y: p[1] })))), big = size > 450, col = big ? hall[n % 3] : plaster[n % 5];
    const kind = gfx.details ? (h.h > 11 ? 2 : big ? 1 : 0) : 0, wall = walls[kind];
    let u = 0;
    pts.forEach((p, i) => {
      const r = pts[(i + 1) % pts.length], l = Math.hypot(r[0] - p[0], r[1] - p[1]), v0 = 0, v1 = (y1 - y0) / 6.4, A = [p[0], y0, p[1]], B = [r[0], y0, r[1]], C = [r[0], y1, r[1]], D = [p[0], y1, p[1]];
      const ua = u / 8, ub = (u + l) / 8; u += l;
      tri(wall, A, C, B, col, [[ua, v0], [ub, v1], [ub, v0]]); tri(wall, A, D, C, col, [[ua, v0], [ua, v1], [ub, v1]]);
    });
    const tile = big ? [0.42, 0.44, 0.46] : n % 3 ? [0.46, 0.24, 0.17] : [0.27, 0.28, 0.3];
    if (pts.length === 4 && !big && (!gfx.details || h.h <= 11)) {
      const l0 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), l1 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
      const o = l0 > l1 ? pts : [pts[1], pts[2], pts[3], pts[0]], rise = Math.min(l0, l1) * 0.38;
      const e = (p, r) => [(p[0] + r[0]) / 2, y1 + rise, (p[1] + r[1]) / 2], P = o.map(p => [p[0], y1 - 0.15, p[1]]), g0 = e(o[0], o[3]), g1 = e(o[1], o[2]);
      tri(roof, P[0], g1, P[1], tile); tri(roof, P[0], g0, g1, tile); tri(roof, P[2], g0, P[3], tile); tri(roof, P[2], g1, g0, tile);
      tri(wall, P[3], g0, P[0], col, [[0, 0], [0, 0], [0, 0]]); tri(wall, P[1], g1, P[2], col, [[0, 0], [0, 0], [0, 0]]);
    } else {
      const v2 = pts.map(p => new THREE.Vector2(p[0], p[1]));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v2, [])) { const t = [i, j, k].map(m => [pts[m][0], y1, pts[m][1]]); a.set(t[1][0] - t[0][0], 0, t[1][2] - t[0][2]); b.set(t[2][0] - t[0][0], 0, t[2][2] - t[0][2]); a.cross(b).y > 0 ? tri(roof, t[0], t[1], t[2], tile) : tri(roof, t[0], t[2], t[1], tile); }
    }
  });

  /* Tribünen: Stufen mit Zuschauern, große mit Dach */
  const seats = { p: [], n: [], u: [], c: [] }, steel = { p: [], n: [], u: [], c: [] };
  for (const s of plan.stands) {
    const fx = Math.sin(s.face), fz = Math.cos(s.face), rx = fz, rz = -fx, rows = Math.min(gfx.details ? 18 : 6, Math.floor(s.deep / (gfx.details ? 0.9 : 2))), step = s.deep / rows, rise = step * 0.5;
    let g = -1e9; for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0.5]) g = Math.max(g, terrainH(s.x + rx * s.len * u + fx * s.deep * v, s.z + rz * s.len * u + fz * s.deep * v).y);
    const at = (u, y, v) => [s.x + rx * u + fx * v, g + y, s.z + rz * u + fz * v], L = s.len / 2, F = s.deep / 2, grey = [0.62, 0.64, 0.66];
    const quad = (o, A, B, C, D, col, uv) => { tri(o, A, B, C, col, uv && [uv[0], uv[1], uv[2]]); tri(o, A, C, D, col, uv && [uv[0], uv[2], uv[3]]); };
    const base = 1.6, k = s.len / 20;
    quad(steel, at(-L, -2, F), at(L, -2, F), at(L, base, F), at(-L, base, F), [0.3, 0.33, 0.38]);
    for (let r = 0; r < rows; r++) {
      const v = F - r * step, y = base + r * rise, o = (r * 0.37) % 1;
      quad(steel, at(-L, y, v), at(L, y, v), at(L, y, v - step), at(-L, y, v - step), grey);
      quad(seats, at(-L, y, v - step * 0.45), at(L, y, v - step * 0.45), at(L, y + 0.95 * Math.max(1, step / 1.2), v - step * 0.6), at(-L, y + 0.95 * Math.max(1, step / 1.2), v - step * 0.6), [1, 1, 1], [[o, 0], [o + k, 0], [o + k, 1], [o, 1]]);
      quad(steel, at(-L, y, v - step), at(L, y, v - step), at(L, y + rise, v - step), at(-L, y + rise, v - step), grey);
    }
    const top = base + rows * rise, dark = [0.2, 0.22, 0.25];
    quad(steel, at(L, -2, -F), at(-L, -2, -F), at(-L, top + 1, -F), at(L, top + 1, -F), dark);
    for (const e of [-1, 1]) { const P = [at(L * e, -2, F), at(L * e, -2, -F), at(L * e, top, -F), at(L * e, base, F)]; e > 0 ? quad(steel, P[0], P[1], P[2], P[3], dark) : quad(steel, P[1], P[0], P[3], P[2], dark); }
    if (s.deep > 9) {
      const y = top + 4.2, f = F * 0.55;
      quad(steel, at(-L, y, f), at(L, y, f), at(L, y - 0.9, -F), at(-L, y - 0.9, -F), [0.88, 0.9, 0.92]); quad(steel, at(L, y - 0.15, f), at(-L, y - 0.15, f), at(-L, y - 1.05, -F), at(L, y - 1.05, -F), [0.5, 0.52, 0.55]);
      quad(steel, at(-L, y - 0.35, f), at(L, y - 0.35, f), at(L, y + 0.25, f), at(-L, y + 0.25, f), [0.72, 0.12, 0.12]);
      for (let u = -L + 1; u <= L; u += 10) { quad(steel, at(u, top - 1, -F + 0.4), at(u + 0.35, top - 1, -F + 0.4), at(u + 0.35, y - 0.9, -F + 0.4), at(u, y - 0.9, -F + 0.4), dark); quad(steel, at(u, base + rows * rise * 0.45, 0), at(u + 0.2, base + rows * rise * 0.45, 0), at(u + 0.2, y - 0.4, 0), at(u, y - 0.4, 0), dark); }
    }
  }
  const add = (o, mat, cast) => {
    if (!o.p.length) return mat.dispose();
    const g = new THREE.BufferGeometry();
    for (const [n, k, s] of [['position', 'p', 3], ['normal', 'n', 3], ['uv', 'u', 2], ['color', 'c', 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(o[k], s));
    const m = new THREE.Mesh(g, mat); m.castShadow = cast && gfx.shadows > 0; m.receiveShadow = true; group.add(m);
  };
  const lit = (map, k) => night ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k } : {};
  const crowdTex = crowd();
  walls.forEach((wall, kind) => add(wall, new THREE.MeshStandardMaterial({ map: facade(kind, !gfx.details), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), true));
  add(roof, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), true);
  add(seats, new THREE.MeshStandardMaterial({ map: crowdTex, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, ...lit(crowdTex, 0.25) }), false);
  add(steel, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), true);
  return plan;
}
