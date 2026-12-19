import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
const t = new Track(TRACKS[0]); const P = t.p, N = t.n;
let ok = 0, bad = 0;
for (let i = 0; i < N; i++) {
  const p = P[i]; if (Math.abs(p.k) < 0.02) continue;
  const R = 1 / Math.abs(p.k), sgn = Math.sign(p.k);
  const cx = p.x + p.rx * R * sgn, cz = p.z + p.rz * R * sgn;
  const q = P[(i + 5) % N];
  const dq = Math.hypot(q.x - cx, q.z - cz);
  if (Math.abs(dq - R) < R * 0.3) ok++; else bad++;
}
console.log({ ok, bad });
