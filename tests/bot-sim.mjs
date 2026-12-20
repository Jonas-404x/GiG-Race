// Headless-Rennen nur mit KI: prüft Rundenzeiten, Dreher, Rücksetzer und Unfälle.
// Aufruf: node tests/bot-sim.mjs [streckenId] [sekunden] [anzahl]
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { collideCars, collideWalls } from '../public/js/physics/collisions.js';
import { CARS } from '../public/js/cars/specs.js';
import { BotDriver } from '../public/js/game/ai.js';

const id = process.argv[2] || 'nuerburgring';
const SECS = +(process.argv[3] || 300);
const NCARS = +(process.argv[4] || 8);
const track = new Track(TRACKS.find(t => t.id === id));
const DT = 1 / 240;
const cars = [];
for (let i = 0; i < NCARS; i++) {
  const spec = process.env.CAR ? CARS.find(c => c.id === process.env.CAR) : CARS[i % CARS.length];
  const v = new Vehicle(spec);
  const g = track.gridSlot(i);
  v.reset(g.x, g.z, g.heading, track);
  const c = { eid: 'b' + i, name: spec.id + i, vehicle: v, body: v, pitBox: track.pit.boxes[i], gridIdx: i, lapsDone: 0, prevS: v.trackS, crossed: false, lapStart: 0, laps: [], resets: 0, wallHits: 0, carHits: 0, spins: 0, spinT: 0, trackS: 0, trackD: 0, speed: 0 };
  c.bot = new BotDriver(c, track, 0.9);
  cars.push(c);
}
let t = 0;
const L = track.length;
const t0 = Date.now();
while (t < SECS) {
  for (const c of cars) { c.trackS = c.vehicle.trackS; c.trackD = c.vehicle.trackD; c.speed = c.vehicle.speed; }
  for (const c of cars) { if (process.env.STILL && c === cars[0]) { c.vehicle.input.brake = 1; c.vehicle.input.throttle = 0; continue; } c.bot.update(DT, cars, true); }
  for (const c of cars) {
    const v = c.vehicle;
    v.pitLimiter = track.inPitLimitZone(v.trackS, v.trackD);
    v.step(DT, track);
  }
  for (const c of cars) if (collideWalls(c.vehicle, track) > 3) c.wallHits++;
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    if (collideCars(cars[i].vehicle, cars[j].vehicle) > 3) { cars[i].carHits++; cars[j].carHits++; }
  }
  for (const c of cars) {
    const v = c.vehicle, s = v.trackS;
    if (c.prevS > L - 80 && s < 80) {
      if (c.crossed) { c.laps.push(t - c.lapStart); c.lapsDone++; }
      c.crossed = true; c.lapStart = t;
    }
    c.prevS = s;
    // Dreher: Fahrtrichtung > 90° zur Strecke bei Tempo
    const i0 = Math.floor(s / 2) % track.n, p = track.p[i0];
    const fx = 2 * (v.quat.x * v.quat.z + v.quat.w * v.quat.y), fz = 1 - 2 * (v.quat.x * v.quat.x + v.quat.y * v.quat.y);
    const dot = fx * p.hx + fz * p.hz;
    if (dot < 0 && c.spinT <= 0) { c.spins++; c.spinT = 5; if (process.env.DEBUG && c.spins <= 6) console.log('SPIN', c.name, 's=' + s.toFixed(0), 'k=' + track.line[i0].k.toFixed(4), '\n  ' + c.hist.join('\n  ')); }
    c.hist = c.hist || [];
    if (Math.round(t * 240) % 24 === 0) { const b = c.bot; c.hist.push(`${(v.speed*3.6)|0}km/h thr${v.input.throttle.toFixed(1)} brk${v.input.brake.toFixed(1)} st${v.input.steer.toFixed(2)} s${s|0} d${v.trackD.toFixed(1)} yaw${v.angVel.y.toFixed(2)} tc${v.tcActive?1:0}`); if (c.hist.length > 14) c.hist.shift(); }
    c.spinT -= DT;
    if (c.bot.needsReset()) {
      c.resets++;
      const ss = track.wrapS(s - 10); const ii = Math.floor(ss / 2) % track.n;
      const pt = track.pointAt(ss, track.line[ii].d);
      v.hint.seg = -1; v.reset(pt.x, pt.z, pt.heading, track);
      c.bot.offTrackT = 0; c.bot.stuckT = 0; c.prevS = v.trackS;
    }
  }
  t += DT;
}
const fmt = (x) => `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, '0')}`;
console.log(`${track.name} ${(L / 1000).toFixed(2)} km, ${SECS}s Simulation in ${((Date.now() - t0) / 1000).toFixed(1)}s Rechenzeit`);
for (const c of cars) {
  console.log(`${c.name.padEnd(10)} Runden ${c.lapsDone}  Zeiten ${c.laps.map(fmt).join(' ')}  Dreher ${c.spins}  Reset ${c.resets}  Wand ${c.wallHits}  Autos ${c.carHits}`);
}
