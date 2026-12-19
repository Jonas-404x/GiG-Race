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
  const details = gfx.details !== false, trees = gfx.trees ?? 1, theme = track.def.theme;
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
    const side = track.pit.side;
    for (let s = -110; s <= 110; s += 28) beside('garage', s, side, 4, 18);
    for (let s = -220; s <= 180; s += 52) beside('stand', s, -side, 5, 24);
    beside('tower', 160, side, 10, 10);
    beside('screen', -170, -side, 15, 13);
    for (let s = -200; s < 200; s += 30) beside('truck', s, side, 65, 9);
    for (let s = -210; s < 210; s += 12) beside('car', s, side, 92, 4);
    for (let i = 0; i < track.n; i += 4) {
      const p = track.p[i];
      for (const side of [-1, 1]) {
        beside('post', p.s, side, 3, 0.3);
        if (i % 16 === 0 && (side > 0 ? p.gravelR : p.gravelL)) beside('tires', p.s, side, 3, 3.2);
      }
      if (i % 120 === 0) beside('light', p.s, -1, 4, 3);
      if (i % 240 === 0) {
        beside('marshal', p.s, 1, 4, 4);
        beside('advert', p.s + 25, -1, 3, 7);
      }
      if (i % 400 === 0) beside('crane', p.s, 1, 8, 12);
      if (Math.abs(p.k) > 0.014 && Math.abs(track.p[(i - 20 + track.n) % track.n].k) < 0.009) {
        for (const distance of [100, 200, 300]) beside('board', p.s - distance, p.k > 0 ? -1 : 1, 2, 1.2, { distance });
        i += 48;
      }
    }
  }
  const b = track.bounds, spanX = b.maxX - b.minX, spanZ = b.maxZ - b.minZ;
  if (trees > 0) {
    const count = Math.round((theme === 'forest' ? 3600 : 1800) * trees);
    for (let i = 0; i < count; i++) {
      const x = b.minX - 400 + random() * (spanX + 800), z = b.minZ - 400 + random() * (spanZ + 800);
      if (theme === 'coast' && z > b.maxZ + 50) continue;
      const size = 0.8 + random() * 0.9;
      add('tree', x, z, 5 * size, random() * Math.PI * 2, { size });
    }
    if (theme === 'valley' && details) {
      for (let row = 0; row < 20; row++) for (let col = 0; col < 35; col++) {
        add('vine', b.minX + col * 8, b.maxZ + 50 + row * 7, 3, 0);
      }
    }
  }
  if (details) {
    for (let i = 0; i < 36; i++) {
      const x = b.minX - 220 + random() * (spanX + 440), z = b.minZ - 220 + random() * (spanZ + 440);
      if (theme !== 'coast' || z < b.maxZ) add(theme === 'forest' ? 'rock' : 'house', x, z, 13, random() * 6.28);
    }
    if (theme === 'coast') for (let i = 0; i < 12; i++) {
      add('boat', b.minX + i * 22, b.maxZ + 180 + (i % 3) * 24, 10, 0);
      add('pier', b.minX + i * 22, b.maxZ + 135, 14, 0);
    }
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12, distance = Math.max(spanX, spanZ) * 0.7 + 950 + layer * 520;
      add('mountain', (b.minX + b.maxX) / 2 + Math.cos(angle) * distance,
        (b.minZ + b.maxZ) / 2 + Math.sin(angle) * distance, 260, angle, { layer });
    }
  }
  // Gehölze halten auch Zuschauerplätze und Fahrerlager frei.
  const buildings = items.filter(o => ['garage', 'stand', 'tower', 'screen', 'house', 'truck', 'car', 'marshal'].includes(o.kind));
  return items.filter(o => !['tree', 'vine'].includes(o.kind) || !buildings.some(b => Math.hypot(o.x - b.x, o.z - b.z) < o.radius + b.radius + 3));
}
