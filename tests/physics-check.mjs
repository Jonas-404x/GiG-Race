import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
import { collideWalls } from '../public/js/physics/collisions.js';
const DT = 1 / 240;
const flat = new Track({ id: 'flat', width: 400, startOffset: 600, pit: { side: 1, entry: 300, exit: 300 },
  segments: [['S', 3000], ['T', 180, 400], ['S', 3000], ['T', 180, 400]], elevation: [[0, 0], [1, 0]] });
for (const spec of CARS) {
  const v = new Vehicle(spec);
  const p0 = flat.pointAt(-500, 0);
  v.reset(p0.x, p0.z, p0.heading, flat);
  // settle
  for (let i = 0; i < 240; i++) v.step(DT, flat);
  const settleY = v.pos.y;
  v.input.throttle = 1;
  let t = 0, t100 = 0, t200 = 0;
  while (t < 40) { v.step(DT, flat); t += DT; const kmh = v.speed * 3.6; if (!t100 && kmh >= 100) t100 = t; if (!t200 && kmh >= 200) t200 = t; }
  const vmax = v.speed * 3.6;
  // braking from current to 0 – start at ~200
  const v2 = new Vehicle(spec); v2.reset(p0.x, p0.z, p0.heading, flat);
  for (let i = 0; i < 240; i++) v2.step(DT, flat);
  v2.vel.copy(v2.forward).multiplyScalar(200 / 3.6); for (const w of v2.wheels) w.omega = 200/3.6/w.radius; v2.gear = 5; v2.step(DT, flat);
  const start = v2.pos.clone(); v2.input.brake = 1;
  let tb = 0; while (v2.speed > 0.5 && tb < 20) { v2.step(DT, flat); tb += DT; }
  const bd = v2.pos.distanceTo(start);
  // skidpad: constant steer at ~ speed; measure max lateral g in a steady circle by ramping speed
  const v3 = new Vehicle(spec); v3.reset(p0.x, p0.z, p0.heading, flat);
  for (let i = 0; i < 240; i++) v3.step(DT, flat);
  let maxLat = 0, spun = false;
  v3.input.steer = 0.25; v3.input.throttle = 0.35;
  for (let i = 0; i < 240 * 25; i++) { v3.step(DT, flat); if (i > 240*3) maxLat = Math.max(maxLat, Math.abs(v3.localG.x)); }
  console.log(spec.id.padEnd(9), 'settleY', settleY.toFixed(3), '0-100', t100.toFixed(2), '0-200', t200.toFixed(2), 'vmax', vmax.toFixed(0),
    'brake200', bd.toFixed(1) + 'm', 'latG', maxLat.toFixed(2), 'spd', (v3.speed*3.6).toFixed(0), 'gear', v.gear, 'wear', v.tireWear.toFixed(3));
}
// Track query speed
const tr = new Track(TRACKS[0]);
let h = { seg: -1 }; const t0 = performance.now();
for (let i = 0; i < 200000; i++) { const p = tr.p[(i >> 3) % tr.n]; tr.query(p.x + 3, p.z - 2, h); }
console.log('200k queries ms', (performance.now() - t0).toFixed(0));
