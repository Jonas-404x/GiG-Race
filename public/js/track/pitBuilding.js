/*
 * GiG-Race – Boxenanlage: Boxengasse mit Ein- und Ausfahrt, offene Garagen mit Einrichtung, Glasetage, Boxenmauer mit Teamständen.
 * Alles folgt der Streckenlinie: lokale Achsen je Box sind u = in Fahrtrichtung, v = weg von der Strecke, y = hoch.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture } from './textures.js';

const TEAMS = [['APEXORA', '#c8202a'], ['VELORA GP', '#1f5fbf'], ['NORDWERK', '#1d1f23'], ['HALCYON', '#e08a1e'], ['TRIDENT', '#1f8a6a'], ['KESTREL', '#7a2fb0'], ['OBERON', '#d9b51c'],
  ['STRATOS', '#2aa3c4'], ['MERIDIAN', '#b5361f'], ['POLARIS', '#3f4c5c'], ['ARGENTUM', '#8d949c'], ['VIRIDIS', '#4f9a2e'], ['CRIMSON', '#8c1230'], ['AZIMUT', '#274b9a']];

/** Schilder aller Teams in einem Bild: Spalte 0 Blende über der Garage, Spalte 1 Rückwand */
const signs = () => canvasTexture(1024, 1792, g => {
  g.textBaseline = 'middle';
  TEAMS.forEach(([name, col], i) => {
    const y = i * 128;
    g.fillStyle = '#16191d'; g.fillRect(0, y, 512, 128); g.fillStyle = col; g.fillRect(0, y, 96, 128); g.fillRect(96, y + 118, 416, 10);
    g.fillStyle = '#fff'; g.font = '700 74px "IBM Plex Sans", Arial, sans-serif'; g.textAlign = 'center'; g.fillText(i + 1, 48, y + 66);
    g.font = '700 58px "IBM Plex Sans", Arial, sans-serif'; g.textAlign = 'left'; g.fillText(name, 124, y + 64);
    g.fillStyle = col; g.fillRect(512, y, 512, 128); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(512, y + 84, 512, 44);
    g.fillStyle = 'rgba(255,255,255,.92)'; g.textAlign = 'center'; g.font = '700 50px "IBM Plex Sans", Arial, sans-serif'; g.fillText(name, 768, y + 44);
  });
});
const glassTex = (night) => canvasTexture(512, 128, g => {
  const s = g.createLinearGradient(0, 0, 0, 128); s.addColorStop(0, night ? '#ffe2a8' : '#9fc0d6'); s.addColorStop(1, night ? '#c98f4a' : '#2b3e4c');
  g.fillStyle = s; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#15181c'; for (let x = 0; x < 512; x += 64) g.fillRect(x, 0, 5, 128); g.fillRect(0, 0, 512, 5); g.fillRect(0, 88, 512, 4);
});
const number = () => canvasTexture(1024, 256, g => {                 // Boxnummern am Boden
  g.clearRect(0, 0, 1024, 256); g.fillStyle = '#fff'; g.font = '700 108px "IBM Plex Sans", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 16; i++) g.fillText(i + 1, (i % 8) * 128 + 64, Math.floor(i / 8) * 128 + 68);
});

/** Wo entlang der Strecke steht das Gebäude? (auch für Leitplanken und Kulissen) */
export function pitSpan(track) {
  const b = track.pit.boxes, gap = track.pit.spacing;
  return { from: track.wrapS(b[0].s - gap / 2), to: track.wrapS(b[b.length - 1].s + gap / 2) };
}

export function buildPit(track, group, assets, gfx, tod, addStatic, mats, ribbon, wallStrip) {
  const pit = track.pit, side = pit.side, rh = track.roadHalf, P = track.p, night = tod === 'night', rich = gfx.details;
  const inS = i => track.inRange(P[i].s, pit.entryS, pit.exitS);
  const along = s => { let d = track.wrapS(s - pit.entryS); return d; }, total = track.wrapS(pit.exitS - pit.entryS);
  const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  /** Anteil der Auffächerung: 0 an Ein-/Ausfahrt, 1 neben den Garagen */
  const open = i => { const d = along(P[i].s); return ease(Math.min(d, total - d) / pit.ramp); };

  /* ---------- Fahrbahn der Boxengasse */
  addStatic(mats.lane, ribbon(track, { dA: () => side * (rh + 0.02), dB: i => side * track.pitEdge(P[i].s), lat: 6, include: inS, heightFn: () => 0.012,
    uvFn: (i, t, d) => [d * 0.25, i * 0.5], colorFn: (i, t, d) => { const a = Math.abs(d), v = a > pit.laneOut - 7.2 && open(i) > 0.98 ? 1.5 : 1.16; return [v, v, v]; } }));
  const inLane = i => track.inRange(P[i].s, pit.limitFrom, pit.limitTo);
  const line = (d, w, inc, mat = mats.line) => addStatic(mat, ribbon(track, { dA: i => side * (d(i) - w / 2), dB: i => side * (d(i) + w / 2), heightFn: () => 0.022, include: inc }));
  line(() => pit.laneIn + 0.2, 0.15, inLane);                                          // schnelle Spur
  line(() => pit.laneOut - 7.4, 0.15, inLane);
  line(i => rh + 0.9 + 1.6 * open(i), 0.25, i => inS(i) && !track.inRange(P[i].s, pit.wallFrom, pit.wallTo));   // Trennlinie zu Ein- und Ausfahrt
  line(i => rh + 2.4 + (pit.laneOut - rh - 1.8) * open(i), 0.15, i => inS(i) && !inLane(i), mats.yellow);

  /* ---------- Werkzeug zum Platzieren */
  const tint = new THREE.Color(), bag = new Map();
  const put = (mat, geo, s, u, v, y, color) => {
    const c = track.pointAt(s, side * v), f = c.heading;
    geo.translate(u, y, 0);
    // lokal x → Fahrtrichtung, z → zur Strecke
    const hx = Math.sin(f), hz = Math.cos(f), ox = side * hz, oz = side * -hx;       // weg von der Strecke
    const m = new THREE.Matrix4().set(hx, 0, -ox, c.x, 0, 1, 0, c.y, hz, 0, -oz, c.z, 0, 0, 0, 1);
    geo.applyMatrix4(m);
    if (m.determinant() < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
    if (color !== undefined) { tint.set(color); const n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([tint.r, tint.g, tint.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
    if (!bag.has(mat)) bag.set(mat, []); bag.get(mat).push(geo);
  };
  // ob = Versatz weg von der Strecke (Meter hinter laneOut)
  const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.08 });
  const box = (s, w, h, t, u, y, ob, color) => put(body, new THREE.BoxGeometry(w, h, t), s, u, pit.laneOut + ob, y, color);
  const signTex = signs(), signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: night ? 0.7 : 0.12 });
  const panel = (mat, s, w, h, u, y, ob, uv, flip) => { const g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv; if ((side < 0) !== !!flip) for (let i = 0; i < a.count; i++) a.setX(i, 1 - a.getX(i)); for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * uv[2], uv[1] + a.getY(i) * uv[3]); put(mat, g, s, u, pit.laneOut + ob, y); };
  const glassMap = glassTex(night), glass = new THREE.MeshStandardMaterial({ map: glassMap, roughness: 0.12, metalness: 0.55, emissive: 0xffffff, emissiveMap: glassMap, emissiveIntensity: night ? 0.9 : 0.1 });
  const lamp = new THREE.MeshBasicMaterial({ color: night ? 0xfff0cf : 0xf4f6f4 });
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x3f7fa8, side: THREE.DoubleSide });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, side: THREE.DoubleSide });
  const L = pit.spacing, deep = 13, low = 4.6, up = 3.8, front = 1.4;       // Garagenfront 1,4 m hinter der Gasse

  /* ---------- Garagen */
  pit.boxes.forEach((b, i) => {
    const s = b.s, [, col] = TEAMS[i % TEAMS.length], row = (i % TEAMS.length), uv = [0, 1 - (row + 1) / 14, 0.5, 1 / 14];
    box(s, 0.6, low, deep, -L / 2, low / 2, front + deep / 2, 0xd4d6d6);                                  // Trennwand
    box(s, L, low, 0.3, 0, low / 2, front + deep, 0x8f9699);                                              // Rückwand
    box(s, L, 0.5, deep + 2.6, 0, low + 0.25, front + deep / 2 - 1.3, 0xe3e5e4);                          // Decke mit Vordach
    const f = new THREE.PlaneGeometry(L, deep); f.rotateX(-Math.PI / 2); put(floorMat, f, s, 0, pit.laneOut + front + deep / 2, 0.05);
    panel(signMat, s, L * 0.97, 1.15, 0, low + 0.72, front - 2.64, uv);                                    // Teamblende
    if (rich) {
      panel(signMat, s, L * 0.9, 2.6, 0, 2.1, front + deep - 0.2, [0.5, uv[1], 0.5, uv[3]]);
      box(s, 0.35, low, 0.5, 0, low / 2, front + 0.3, 0xc3c7c8);
      for (const u of [-L / 4, L / 4]) {
        const g = new THREE.BoxGeometry(L * 0.36, 0.08, 0.35); for (const q of [3, 7, 10.5]) { const h = g.clone(); put(lamp, h, s, u, pit.laneOut + front + q, low - 0.1); } g.dispose();
        box(s, L * 0.42, 0.45, 0.25, u, low - 0.25, front + 0.35, 0x5b6267);                               // aufgerolltes Tor
      }
      box(s, 3.2, 1.05, 0.8, -L / 4 - 0.9, 0.55, front + deep - 1, col); box(s, 2.2, 1.05, 0.8, L / 4 + 1, 0.55, front + deep - 1, 0x2a2e33);
      box(s, 1.5, 0.9, 0.12, -L / 4 - 0.9, 1.65, front + deep - 1, 0x0c0f12);                              // Werkbank, Bildschirm
      // Reifenwagen bleibt vollständig hinter der Garagenfront.
      box(s, 1.6, 0.13, 1.2, L / 4, 0.25, front + 2.5, 0x777e7b);
      for (const u of [-0.65, 0.65]) for (const v of [-0.45, 0.45]) {
        const wheel = new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8); wheel.rotateZ(Math.PI / 2);
        put(body, wheel, s, L / 4 + u, pit.laneOut + front + 2.5 + v, 0.15, 0x25282a);
      }
      box(s, 0.06, 1.1, 1.1, L / 4 + 0.74, 0.75, front + 2.5, 0x626c6e);
      for (let k = 0; k < 3; k++) put(body, new THREE.CylinderGeometry(0.48, 0.48, 0.3, 10), s, L / 4 - 0.1, pit.laneOut + front + 2.5, 0.48 + k * 0.31, 0x202326);
      for (let k = 0; k < 3; k++) for (let q = 0; q < 4; q++) put(body, new THREE.CylinderGeometry(0.34, 0.34, 0.29, 12), s, L / 2 - 1.1, pit.laneOut + front + 1.4 + k * 0.8, 0.2 + q * 0.31, q % 2 ? 0x1b1c1e : 0x232427);
    }
    /* Glasetage, Balkon, Dach */
    panel(glass, s, L, up - 0.4, 0, low + 0.5 + up / 2, front + 1.2, [0, 0, 2, 1]);
    box(s, L, 0.4, deep + 4, 0, low + up + 0.5, front + deep / 2 - 1.2, 0xf0f1ef);
    if (rich) {
      box(s, L, 0.06, 0.06, 0, low + 1.95, front - 2.3, 0xc8cdd0); for (let u = -L / 2; u < L / 2; u += 2) box(s, 0.05, 0.75, 0.05, u, low + 1.6, front - 2.3, 0xc8cdd0);
      box(s, 2.4, 1, 2, L / 4, low + up + 1.2, front + deep - 3, 0xa9afb1);                                 // Lüftung
    }
    box(s, L, up + 0.6, 0.3, 0, low + up / 2 + 0.4, front + deep, 0xb9bfc1);
    /* Teamstand an der Boxenmauer */
    const wallD = rh + 3.5 - pit.laneOut;
    if (i % 2 === 0 || rich) {
      box(s, 3.6, 0.12, 1.3, 0, 0.35, wallD, 0x5a6066); box(s, 3.6, 0.12, 1.7, 0, 2.75, wallD, col);
      for (const u of [-1.7, 1.7]) box(s, 0.08, 2.5, 0.08, u, 1.45, wallD + 0.5, 0x2b3035);
      box(s, 3.3, 0.7, 0.1, 0, 1.75, wallD - 0.45, 0x0d1114); if (rich) for (const u of [-1.1, 0, 1.1]) { const g = new THREE.PlaneGeometry(0.9, 0.5); put(screenMat, g, s, u, pit.laneOut + wallD - 0.38, 1.75); box(s, 0.45, 0.5, 0.4, u, 0.65, wallD + 0.25, 0x1e2226); }
    }
  });
  const last = pit.boxes[pit.boxes.length - 1].s;
  box(last, 0.6, low, deep, L / 2, low / 2, front + deep / 2, 0xd4d6d6);

  /* Rennleitung als Turm am Ende der Garagen */
  const ts = last + L / 2 + 6.5;
  for (let f = 0; f < 4; f++) {
    box(ts, 11, 0.5, 13, 0, 0.25 + f * 4, front + 6, 0xeceeec); box(ts, 9.6, 3.6, 11.4, 0, 2.2 + f * 4, front + 6.2, 0x39444c);
    panel(glass, ts, 10, 3.4, 0, 2.2 + f * 4, front + 0.35, [0, 0, 1.4, 1]);
  }
  box(ts, 12, 0.6, 14, 0, 16.3, front + 6, 0xf4f5f3); box(ts, 0.2, 7, 0.2, 2, 20, front + 6, 0x7d868b);

  /* Markierungen: Boxenplätze mit Nummer, Tempolimit, Ampel an der Ausfahrt */
  const num = new THREE.MeshStandardMaterial({ map: number(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  pit.boxes.forEach((b, i) => {
    for (const [w, l, u, v] of [[7.4, 0.15, 0, -2.1], [7.4, 0.15, 0, 2.1], [0.15, 4.2, -3.7, 0], [0.15, 4.2, 3.7, 0]]) { const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); put(mats.line, g, b.s, u, pit.boxD + v, 0.03); }
    const g = new THREE.PlaneGeometry(1.5, 1.5), a = g.attributes.uv; for (let k = 0; k < a.count; k++) a.setXY(k, ((i % 8) + a.getX(k)) / 8, 1 - (Math.floor(i / 8) + 1 - a.getY(k)) / 2); g.rotateX(-Math.PI / 2); put(num, g, b.s, -5, pit.boxD, 0.034);
  });
  const limit = canvasTexture(128, 128, g => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.strokeStyle = '#c8102e'; g.lineWidth = 14; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke(); g.fillStyle = '#111'; g.font = '700 58px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('80', 64, 68); });
  const limitMat = new THREE.MeshStandardMaterial({ map: limit, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 });
  for (const d of [rh + 3.6, pit.laneOut + 0.2]) {
    const c = track.pointAt(pit.limitFrom, side * d), g = new THREE.CircleGeometry(0.55, 20); g.rotateY(c.heading + Math.PI); g.translate(c.x, c.y + 2.3, c.z); (bag.get(limitMat) || bag.set(limitMat, []).get(limitMat)).push(g);
    const m = new THREE.CylinderGeometry(0.05, 0.05, 2, 6); m.translate(c.x, c.y + 1, c.z); m.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.attributes.position.count * 3).fill(0.5), 3)); bag.get(body).push(m);
  }

  for (const [mat, gs] of bag) {
    const g = mergeGeometries(gs.map(x => { const n = x.index ? x.toNonIndexed() : x; if (x !== n) x.dispose(); return n; }));
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'box'; mesh.receiveShadow = mat !== lamp; mesh.castShadow = gfx.shadows > 0 && mat === body; group.add(mesh);
  }
}
