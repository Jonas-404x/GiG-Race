import { Track } from '../public/js/track/track.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
const DT = 1 / 240;
const flat = new Track({ id: 'flat', width: 400, startOffset: 600, pit: { side: 1, entry: 300, exit: 300 },
  segments: [['S', 3000], ['T', 180, 400], ['S', 3000], ['T', 180, 400]], elevation: [[0, 0], [1, 0]] });
const spec = CARS[+process.argv[2] || 0];
const v = new Vehicle(spec);
const p0 = flat.pointAt(-500, 0);
v.reset(p0.x, p0.z, p0.heading, flat);
for (let i = 0; i < 240; i++) v.step(DT, flat);
v.input.throttle = 1;
for (let i = 0; i < 240 * 4; i++) {
  v.step(DT, flat);
  if (i % 60 === 0) console.log((i/240).toFixed(2), 'spd', (v.speed*3.6).toFixed(1), 'g', v.gear, 'rpm', v.rpm.toFixed(0), 'thr', v.effThrottle.toFixed(2), 'slip',
    v.wheels.map(w => w.slipRatio.toFixed(2) + '/' + w.load.toFixed(0) + '/' + w.omega.toFixed(1) + '/' + w.driveTorque.toFixed(0)).join(' '));
}
