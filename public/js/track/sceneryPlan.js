// Reine Platzierungsdaten: dieselben Sicherheitskreise werden gerendert und getestet.
export function randomSeed(seed = 18731) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

export function createClearance(track) {
  const out = {}, hint = { seg: -1 };
  let maxWall = 0;
  for (const p of track.p) maxWall = Math.max(maxWall, p.wallL, p.wallR);
  return (x, z, radius = 0) => {
    const bounds = track.bounds, broad = maxWall + radius + 5;
    if (x < bounds.minX - broad || x > bounds.maxX + broad || z < bounds.minZ - broad || z > bounds.maxZ + broad) return true;
    hint.seg = -1;
    track.project(x, z, hint, out);
    const a = track.p[out.i0], b = track.p[out.i1];
    const cx = a.x + (b.x - a.x) * out.t, cz = a.z + (b.z - a.z) * out.t;
    if (Math.hypot(x - cx, z - cz) < Math.max(a.wallL, a.wallR, b.wallL, b.wallR) + radius + 2) return false;
    // Nicht nur die nächste Mittellinie prüfen: breite Außenkurven können näher liegen.
    const reach = maxWall + radius + 5, cell = track.cell;
    for (let gx = Math.floor((x - reach) / cell); gx <= Math.floor((x + reach) / cell); gx++) {
      for (let gz = Math.floor((z - reach) / cell); gz <= Math.floor((z + reach) / cell); gz++) {
        const list = track.grid.get(gx + ',' + gz);
        if (!list) continue;
        for (const i of list) {
          const p = track.p[i], q = track.p[(i + 1) % track.n];
          const dx = q.x - p.x, dz = q.z - p.z;
          const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));
          if (Math.hypot(x - p.x - t * dx, z - p.z - t * dz) <= Math.max(p.wallL, p.wallR, q.wallL, q.wallR) + radius + 2) return false;
        }
      }
    }
    return true;
  };
}

export function planScenery(track, gfx = {}) {
  const random = randomSeed(18731 + track.n), safe = createClearance(track), items = [];
  const details = gfx.details !== false;
  const add = (kind, x, z, radius, heading = 0, extra = {}) => {
    if (!safe(x, z, radius)) return;
    const item = { kind, x, z, radius, heading, variant: random(), ...extra };
    items.push(item); return item;
  };
  const beside = (kind, s, side, gap, radius, extra) => {
    const p = track.p[Math.floor(track.wrapS(s) / 2) % track.n];
    const wall = side > 0 ? p.wallR : p.wallL;
    for (let retry = 0; retry < 5; retry++) {
      const c = track.pointAt(s, side * (wall + gap + radius + retry * 6));
      const item = add(kind, c.x, c.z, radius, c.heading, { side, ...extra });
      if (item) return item;
    }
  };
  for (const side of [-1, 1]) beside('bridgeSupport', 0.5, side, 3, 0.7);
  if (details) {
    const side = track.pit.side, boxes = track.pit.boxes, from = boxes[0].s, span = track.wrapS(boxes[boxes.length - 1].s - from);
    beside('screen', -170, -side, 30, 11);
    for (let s = 0; s <= span; s += 12) beside('truck', from + s, side, 17, 7);
    for (let s = 0; s <= span; s += 5) if (random() < 0.7) beside('car', from + s, side, 36, 2.6);
    for (let i = 0; i < track.n; i += 4) {
      const p = track.p[i];
      for (const side of [-1, 1]) {
      }
      if (i % 120 === 0) beside('light', p.s, -1, 4, 3);
      if (i % 240 === 0) {
        beside('marshal', p.s, 1, 4, 4);
        beside('advert', p.s + 25, -1, 3, 7);
        beside('access', p.s + 16, 1, 7, 8.5);
      }
      if (i % 700 === 352) beside('camera', p.s, 1, 8, 4);
      if (i % 80 === 0 && Math.abs(p.k) > 0.009) beside('tyres', p.s, p.k > 0 ? -1 : 1, 2, 2.6);
      if (Math.abs(p.k) > 0.014 && Math.abs(track.p[(i - 20 + track.n) % track.n].k) < 0.009) {
        for (const distance of [100, 200, 300]) beside('board', p.s - distance, p.k > 0 ? -1 : 1, 2, 1.2, { distance });
        i += 48;
      }
    }
  }
  return items;
}
