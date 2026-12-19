import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { CARS } from '../public/js/cars/specs.js';
for (const def of TRACKS) {
  const t = new Track(def);
  const prof = t.speedProfile(CARS[0]);
  // corners = local minima of speed profile
  const mins = [];
  for (let i = 0; i < t.n; i++) {
    const a = prof[(i - 15 + t.n) % t.n], b = prof[i], c = prof[(i + 15) % t.n];
    if (b < a && b <= c && (!mins.length || i - mins[mins.length-1] > 20)) mins.push(i);
  }
  let time = 0; for (let i = 0; i < t.n; i++) time += 2 / Math.max(prof[i], 1);
  console.log(def.id, 'corners', mins.length, 'minSpeeds km/h', mins.map(i => Math.round(prof[i]*3.6)).join(','), 'lap est', (time/60|0)+':'+(time%60).toFixed(1));
}
