// Fährt die KI auf jeder Strecke sauber in ihre Box und wieder hinaus?
// Aufruf: node tests/pit-check.mjs [streckenId]
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { collideWalls } from '../public/js/physics/collisions.js';
import { CARS } from '../public/js/cars/specs.js';
import { BotDriver } from '../public/js/game/ai.js';

const DT = 1 / 240;
let failed = 0;
for (const def of TRACKS.filter(t => !process.argv[2] || t.id === process.argv[2])) {
  const track = new Track(def), L = track.length;
  for (const b of [0, track.pit.boxes.length - 1]) {                    // erste und letzte Box
    const v = new Vehicle(CARS[2]), start = track.wrapS(track.pit.entryS - 700), p = track.pointAt(start, 0), box = track.pit.boxes[b];
    v.reset(p.x, p.z, p.heading, track);
    const c = { vehicle: v, body: v, pitBox: box, trackS: 0, trackD: 0, speed: 0 };
    c.bot = new BotDriver(c, track, 0.9); c.bot.wantPit = true;
    let t = 0, service = 0, done = false, out = 0, walls = 0, resets = 0, off = null;
    while (t < 180 && !out) {
      c.trackS = v.trackS; c.trackD = v.trackD; c.speed = v.speed;
      c.bot.update(DT, [c], true);
      v.pitLimiter = track.inPitLimitZone(v.trackS, v.trackD);
      if (service > 0) { v.input.throttle = 0; v.input.brake = 0; v.input.handbrake = 1; }
      v.step(DT, track);
      const hit = collideWalls(v, track); if (hit > 1) { walls++; if (process.env.DEBUG) console.log("  Mauer bei s", v.trackS.toFixed(0), "d", v.trackD.toFixed(1), "Phase", c.bot.pitPhase, hit.toFixed(1)); }
      if (c.bot.needsReset()) resets++;
      let ds = track.wrapS(v.trackS - box.s); if (ds > L / 2) ds -= L;
      if (!done && service <= 0 && track.isInPitLane(v.trackS, v.trackD) && Math.abs(ds) < 3.2 && Math.abs(v.trackD - box.d) < 2.6 && Math.abs(v.speed) < 0.8) { service = 4.5; c.bot.pitPhase = 2; off = [ds, v.trackD - box.d]; }
      if (service > 0 && (service -= DT) <= 0) { done = true; c.bot.pitPhase = 3; }
      if (done && c.bot.pitPhase === 0) out = t;
      t += DT;
    }
    const ok = done && out && !walls && !resets; if (!ok) failed++;
    console.log(`${ok ? 'ok    ' : 'FEHLER'} ${def.id.padEnd(13)} Box ${String(b + 1).padStart(2)}  ${done ? `Stopp ${off.map(x => x.toFixed(1)).join('/')} m daneben` : 'kein Stopp'}  zurück nach ${out ? out.toFixed(0) + ' s' : '–'}  Mauer ${walls}  Reset ${resets}`);
  }
}
process.exit(failed ? 1 : 0);
