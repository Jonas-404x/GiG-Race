import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import fs from 'fs';
const outDir = process.argv[2] || '.';
for (const def of TRACKS) {
  const t = new Track(def);
  let minC = Infinity, minAt = 0;
  t.clearance.forEach((c, i) => { if (c < minC) { minC = c; minAt = i * 2; } });
  console.log(def.id, 'len', t.length, 'closure', t.closureError.toFixed(2), 'minClear', minC.toFixed(1), '@s', minAt,
    'segs', t.solvedSegments.filter(s => s[0] === 'S').map(s => Math.round(s[1])).join(','));
  const b = t.bounds, pad = 60;
  const w = b.maxX - b.minX + 2 * pad, h = b.maxZ - b.minZ + 2 * pad;
  const X = x => x - b.minX + pad, Z = z => z - b.minZ + pad;
  let path = t.p.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Z(p.z).toFixed(1)).join(' ') + 'Z';
  const wl = t.p.map((p, i) => (i ? 'L' : 'M') + X(p.x - p.rx * p.wallL).toFixed(1) + ' ' + Z(p.z - p.rz * p.wallL).toFixed(1)).join(' ') + 'Z';
  const wr = t.p.map((p, i) => (i ? 'L' : 'M') + X(p.x + p.rx * p.wallR).toFixed(1) + ' ' + Z(p.z + p.rz * p.wallR).toFixed(1)).join(' ') + 'Z';
  const rl = t.line.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Z(p.z).toFixed(1)).join(' ') + 'Z';
  const s0 = t.p[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="width:100vw;height:100vh"><rect width="100%" height="100%" fill="#1a2a1a"/>
<path d="${path}" stroke="#555" stroke-width="${def.width}" fill="none"/>
<path d="${wl}" stroke="#f44" stroke-width="1.5" fill="none"/><path d="${wr}" stroke="#4af" stroke-width="1.5" fill="none"/>
<path d="${rl}" stroke="#ff0" stroke-width="1" fill="none"/>
<circle cx="${X(s0.x)}" cy="${Z(s0.z)}" r="10" fill="#fff"/></svg>`;
  fs.writeFileSync(`${outDir}/${def.id}.svg`, svg);
}
