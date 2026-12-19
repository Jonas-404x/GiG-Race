/*
 * GiG-Race – Flächenerzeugung für Distanzfelder
 *  - surfaceNets(sdf, bounds, h): geschlossene Hülle eines Volumens
 *  - raycast(sdf, o, d): Strahl auf die Fläche
 *  - slab(...): passgenaues Einlegeteil (Scheibe, Leuchte, Streifen) als geschlossener dünner Körper
 */

export function surfaceNets(sdf, b, h, project = true) {
  const nx = Math.ceil((b.x[1] - b.x[0]) / h) + 1;
  const ny = Math.ceil((b.y[1] - b.y[0]) / h) + 1;
  const nz = Math.ceil((b.z[1] - b.z[0]) / h) + 1;
  const X = (i) => b.x[0] + i * h, Y = (j) => b.y[0] + j * h, Z = (k) => b.z[0] + k * h;
  const at = (i, j, k) => (k * ny + j) * nx + i;
  const F = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[at(i, j, k)] = sdf(X(i), Y(j), Z(k));
  let edgeInside = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if ((i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) && F[at(i, j, k)] <= 0) edgeInside++;
  }
  if (edgeInside) throw new Error(`Volumen berührt die Gittergrenze (${edgeInside})`);
  const cat = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i;
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0;
    for (let c = 0; c < 8; c++) { const v = F[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; cv[c] = v; if (v <= 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, c2] of EDGES) {
      const va = cv[a], vb = cv[c2];
      if ((va <= 0) === (vb <= 0)) continue;
      const t = va / (va - vb);
      sx += (a & 1) + t * ((c2 & 1) - (a & 1));
      sy += ((a >> 1) & 1) + t * (((c2 >> 1) & 1) - ((a >> 1) & 1));
      sz += ((a >> 2) & 1) + t * (((c2 >> 2) & 1) - ((a >> 2) & 1));
      n++;
    }
    cellVert[cat(i, j, k)] = pos.length / 3;
    pos.push(X(i) + sx / n * h, Y(j) + sy / n * h, Z(k) + sz / n * h);
  }
  const nV = pos.length / 3;
  const P = new Float32Array(pos), N = new Float32Array(nV * 3);
  const g = [0, 0, 0];
  for (let v = 0; v < nV; v++) {
    const x0 = P[v * 3], y0 = P[v * 3 + 1], z0 = P[v * 3 + 2];
    let x = x0, y = y0, z = z0;
    if (project) {
      for (let it = 0; it < 4; it++) {
        const d = sdf(x, y, z);
        const gl = gradient(sdf, x, y, z, h * 0.2, g);
        const st = d / Math.max(0.3, gl);
        x -= g[0] * st; y -= g[1] * st; z -= g[2] * st;
      }
      const dx = x - x0, dy = y - y0, dz = z - z0, dl = Math.hypot(dx, dy, dz), lim = h * 0.6;
      if (dl > lim) { x = x0 + dx * lim / dl; y = y0 + dy * lim / dl; z = z0 + dz * lim / dl; }
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    gradient(sdf, x, y, z, h * 0.25, g);
    N[v * 3] = g[0]; N[v * 3 + 1] = g[1]; N[v * 3 + 2] = g[2];
  }
  const tris = [];
  const d2 = (a, c) => (P[a * 3] - P[c * 3]) ** 2 + (P[a * 3 + 1] - P[c * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[c * 3 + 2]) ** 2;
  const quad = (a, b2, c, d, flip) => {
    let t = d2(a, c) < d2(b2, d) ? [a, b2, c, a, c, d] : [a, b2, d, b2, c, d];
    if (flip) t = [t[0], t[2], t[1], t[3], t[5], t[4]];
    tris.push(...t);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const in0 = F[at(i, j, k)] <= 0;
    if (in0 !== (F[at(i + 1, j, k)] <= 0)) quad(cellVert[cat(i, j - 1, k - 1)], cellVert[cat(i, j, k - 1)], cellVert[cat(i, j, k)], cellVert[cat(i, j - 1, k)], !in0);
    if (in0 !== (F[at(i, j + 1, k)] <= 0)) quad(cellVert[cat(i - 1, j, k - 1)], cellVert[cat(i - 1, j, k)], cellVert[cat(i, j, k)], cellVert[cat(i, j, k - 1)], !in0);
    if (in0 !== (F[at(i, j, k + 1)] <= 0)) quad(cellVert[cat(i - 1, j - 1, k)], cellVert[cat(i, j - 1, k)], cellVert[cat(i, j, k)], cellVert[cat(i - 1, j, k)], !in0);
  }
  orient(P, N, tris);
  return { P, N, tris, nV };
}

export function gradient(sdf, x, y, z, e, out) {
  out[0] = sdf(x + e, y, z) - sdf(x - e, y, z);
  out[1] = sdf(x, y + e, z) - sdf(x, y - e, z);
  out[2] = sdf(x, y, z + e) - sdf(x, y, z - e);
  const l = Math.hypot(out[0], out[1], out[2]) || 1;
  out[0] /= l; out[1] /= l; out[2] /= l;
  return l / (2 * e);
}

/** Dreiecke so drehen, dass sie zur Feldnormale zeigen (falls mehrheitlich falsch) */
function orient(P, N, tris) {
  let agree = 0, dis = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * N[a * 3] + cy * N[a * 3 + 1] + cz * N[a * 3 + 2] >= 0) agree++; else dis++;
  }
  if (dis > agree) for (let t = 0; t < tris.length; t += 3) { const s = tris[t + 1]; tris[t + 1] = tris[t + 2]; tris[t + 2] = s; }
}

/** Strahl gegen die Fläche (Sphere Tracing). Liefert Treffer + Normale oder null. */
export function raycast(sdf, o, d, maxT = 4) {
  let t = 0;
  const g = [0, 0, 0];
  for (let i = 0; i < 4000; i++) {
    const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
    const s = sdf(x, y, z);
    if (s < 2e-4) {
      // feinjustieren
      let lo = Math.max(0, t - 0.01), hi = t;
      for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; (sdf(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) > 0 ? (lo = m) : (hi = m)); }
      const tt = (lo + hi) / 2;
      const p = [o[0] + d[0] * tt, o[1] + d[1] * tt, o[2] + d[2] * tt];
      gradient(sdf, p[0], p[1], p[2], 0.002, g);
      return { p, n: [g[0], g[1], g[2]] };
    }
    t += Math.max(s * 0.6, 8e-4);
    if (t > maxT) return null;
  }
  return null;
}

/**
 * Einlegeteil: map(u, v) → { o:[x,y,z], d:[dx,dy,dz], uv?:[a,b] } für u,v ∈ [0,1].
 * Oberseite liegt `lift` über der Karosserie, Unterseite `sink` darunter → geschlossener dünner Körper.
 */
export function slab(sdf, map, nu, nv, lift = 0.004, sink = 0.006) {
  const top = [], bot = [], uvs = [], ntop = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const m = map(i / nu, j / nv);
    const hit = raycast(sdf, m.o, m.d);
    if (!hit) throw new Error(`Einlegeteil verfehlt die Karosserie bei u=${(i / nu).toFixed(2)} v=${(j / nv).toFixed(2)}`);
    const [px, py, pz] = hit.p, [nx, ny, nz] = hit.n;
    top.push(px + nx * lift, py + ny * lift, pz + nz * lift);
    bot.push(px - nx * sink, py - ny * sink, pz - nz * sink);
    ntop.push(nx, ny, nz);
    uvs.push(...(m.uv || [i / nu, j / nv]));
  }
  const W = nu + 1, nG = W * (nv + 1);
  const P = [], N = [], UV = [], I = [];
  // Oberseite
  for (let k = 0; k < nG; k++) { P.push(top[k * 3], top[k * 3 + 1], top[k * 3 + 2]); N.push(ntop[k * 3], ntop[k * 3 + 1], ntop[k * 3 + 2]); UV.push(uvs[k * 2], uvs[k * 2 + 1]); }
  // Unterseite
  for (let k = 0; k < nG; k++) { P.push(bot[k * 3], bot[k * 3 + 1], bot[k * 3 + 2]); N.push(-ntop[k * 3], -ntop[k * 3 + 1], -ntop[k * 3 + 2]); UV.push(uvs[k * 2], uvs[k * 2 + 1]); }
  const T = (i, j) => j * W + i, Bt = (i, j) => nG + j * W + i;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    I.push(T(i, j), T(i + 1, j), T(i + 1, j + 1), T(i, j), T(i + 1, j + 1), T(i, j + 1));
    I.push(Bt(i, j), Bt(i + 1, j + 1), Bt(i + 1, j), Bt(i, j), Bt(i, j + 1), Bt(i + 1, j + 1));
  }
  // Rand: Umlauf (gemeinsame Scheitel mit Ober-/Unterseite → geschlossen)
  const ring = [];
  for (let i = 0; i < nu; i++) ring.push([i, 0]);
  for (let j = 0; j < nv; j++) ring.push([nu, j]);
  for (let i = nu; i > 0; i--) ring.push([i, nv]);
  for (let j = nv; j > 0; j--) ring.push([0, j]);
  for (let r = 0; r < ring.length; r++) {
    const [i0, j0] = ring[r], [i1, j1] = ring[(r + 1) % ring.length];
    I.push(T(i0, j0), Bt(i0, j0), Bt(i1, j1), T(i0, j0), Bt(i1, j1), T(i1, j1));
  }
  const res = { P: new Float32Array(P), N: new Float32Array(N), UV: new Float32Array(UV), I };
  fixOrientation(res);
  return res;
}

/** Ausrichtung eines geschlossenen Körpers über das Volumenvorzeichen korrigieren */
export function fixOrientation(m) {
  const P = m.P, I = m.I;
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  if (v < 0) for (let t = 0; t < I.length; t += 3) { const s = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = s; }
  return m;
}

/** Offene und mehrfach belegte Kanten zählen (Scheitel nach Position verschweißt) */
export function closedStats(P, I) {
  const key = new Map(), id = new Int32Array(P.length / 3);
  let next = 0;
  for (let v = 0; v < P.length / 3; v++) {
    const k = `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`;
    if (!key.has(k)) key.set(k, next++);
    id[v] = key.get(k);
  }
  const m = new Map();
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = id[I[t + e]], b = id[I[t + (e + 1) % 3]];
    if (a === b) continue;
    const k = a < b ? a * 4194304 + b : b * 4194304 + a;
    m.set(k, (m.get(k) || 0) + 1);
  }
  let boundary = 0, multi = 0;
  for (const c of m.values()) { if (c === 1) boundary++; else if (c > 2) multi++; }
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    vol += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  return { boundary, multi, vol };
}
