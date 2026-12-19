import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
import { BotDriver } from '../public/js/game/ai.js';
const track = new Track(TRACKS[0]);
const spec = CARS.find(c=>c.id===(process.env.CAR||'corsa'));
const v = new Vehicle(spec); const g = track.gridSlot(0); v.reset(g.x,g.z,g.heading,track);
const c = { vehicle:v, body:v, pitBox:track.pit.boxes[0], gridIdx:0, trackS:0, trackD:0, speed:0 };
c.bot = new BotDriver(c, track, 0.9);
const prof = track.speedProfile(spec);
let t=0, last=-1;
while (t < +(process.env.T||90)) {
  c.trackS=v.trackS; c.trackD=v.trackD; c.speed=v.speed;
  c.bot.update(1/240,[c],true); v.step(1/240,track); t+=1/240;
  const s=v.trackS; const i=Math.floor(s/2)%track.n;
  if (s>(+process.env.S0||2380) && s<(+process.env.S1||2480) && Math.floor(s/5)!==last) { last=Math.floor(s/5);
    console.log(`s${s|0} v${(v.speed*3.6)|0} prof${(prof[i]*3.6)|0} d${v.trackD.toFixed(1)} line${track.line[i].d.toFixed(1)} k${track.line[i].k.toFixed(4)} thr${v.input.throttle.toFixed(2)} brk${v.input.brake.toFixed(2)} st${v.input.steer.toFixed(2)} g${v.gear} yaw${v.angVel.y.toFixed(2)} abs${v.absActive?1:0}`); }
}
