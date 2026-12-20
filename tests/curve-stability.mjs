import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { RenderPose } from '../public/js/game/presentation.js';
const flat = { query: () => ({s:0,d:0,y:0,nx:0,ny:1,nz:0,surface:0,inPit:false}) };
for (const spec of CARS) {
  const v = new Vehicle(spec); v.reset(0,0,0,flat); v.input.steer = .025; v.gear = 0;
  const samples = [], f = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
  for (let i=0; i<240*12; i++) {
    f.set(0,0,1).applyQuaternion(v.quat); v.vel.addScaledVector(f,55-v.vel.dot(f));
    v.step(1/240,flat);
    if (i>240*6) {
      up.set(0,1,0).applyQuaternion(v.quat); right.set(1,0,0).applyQuaternion(v.quat);
      samples.push([Math.atan2(right.y,up.y),v.angVel.y,v.pos.y]);
    }
  }
  // Hochfrequenzanteil ohne langsame Kurventransienten.
  const rms = [0,1,2].map(k=>Math.sqrt(samples.slice(1,-1).reduce((a,s,i)=>a+(s[k]-(samples[i][k]+samples[i+2][k])/2)**2,0)/(samples.length-2)));
  console.log(spec.id, rms.map(x=>x.toExponential(4)).join(' '));
  assert.ok(rms.every(x => x < 1e-8), 'Stationäre Physik schwingt nicht');
  const pose = new RenderPose(v), before = [], after = [];
  const frameDt = .17 / 144;
  let acc = 0, oldYaw = null, newYaw = null;
  const values = (b, last) => {
    up.set(0,1,0).applyQuaternion(b.quat); right.set(1,0,0).applyQuaternion(b.quat);
    f.set(0,0,1).applyQuaternion(b.quat);
    const yaw = Math.atan2(f.x, f.z);
    return { yaw, row: [Math.atan2(right.y,up.y), last === null ? 0 : Math.atan2(Math.sin(yaw-last),Math.cos(yaw-last))/frameDt, b.pos.y] };
  };
  for (let frame=0; frame<144*4; frame++) {
    acc += frameDt;
    while (acc >= 1/240) {
      f.set(0,0,1).applyQuaternion(v.quat); v.vel.addScaledVector(f,55-v.vel.dot(f));
      pose.capture(v); v.step(1/240,flat); acc -= 1/240;
    }
    const raw = values(v,oldYaw), smooth = values(pose.sample(v,acc*240),newYaw);
    oldYaw = raw.yaw; newYaw = smooth.yaw;
    if (frame > 10) { before.push(raw.row); after.push(smooth.row); }
  }
  const jitter = rows => [0,1,2].map(k=>Math.sqrt(rows.slice(1).reduce((a,s,i)=>a+(s[k]-rows[i][k])**2,0)/(rows.length-1)));
  const a = jitter(before), b = jitter(after);
  console.log('  Darstellung RMS Querlage/Gierrate/Höhe vorher',a.map(x=>x.toExponential(3)).join('/'),'nachher',b.map(x=>x.toExponential(3)).join('/'));
  assert.ok(b[1] < a[1] * .01, 'Interpolation beseitigt Gierratenruckeln');
  assert.ok(b[0] < 1e-8 && b[2] < 1e-8, 'Aufbau bleibt ruhig');
}
