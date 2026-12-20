import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Race } from '../public/js/game/race.js';
import { RenderPose, pauseScale, brakingDemand, normalBraking } from '../public/js/game/presentation.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';

test('Pause und Fortsetzen dauern jeweils 150 ms', () => {
  let scale = 1;
  for (let i=0;i<9;i++) scale = pauseScale(scale,true,1/60);
  assert.ok(scale < 1e-12);
  for (let i=0;i<9;i++) scale = pauseScale(scale,false,1/60);
  assert.ok(Math.abs(scale-1) < 1e-12);
});

test('Online-Pause verändert weder Serveruhr noch Simulationsschritt', () => {
  const saved = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => {};
  try {
    let updated = 0;
    const race = {online:true,paused:true,timeScale:.1,net:{serverNow:()=>123456},disposed:false,
      gfx:{fpsCap:0},frameT:100,fpsAcc:0,fpsN:0,loop(){},update(dt){updated=dt;},render(){}};
    Race.prototype.loop.call(race,120);
    assert.equal(updated,.02);
    assert.equal(Race.prototype.clock.call(race),123456);
    assert.equal(race.timeScale,.1);
  } finally { globalThis.requestAnimationFrame = saved; }
});

test('Darstellung interpoliert Position, Quaternion und Radwinkel ohne Physikänderung', () => {
  const v = new Vehicle(CARS[0]), pose = new RenderPose(v);
  pose.capture(v); v.pos.x = 2; v.quat.setFromAxisAngle(new THREE.Vector3(0,1,0),1);
  v.wheels[0].angle = Math.PI*2-.1;
  const b = pose.sample(v,.5);
  assert.equal(b.pos.x,1); assert.equal(v.pos.x,2);
  assert.ok(Math.abs(b.quat.angleTo(v.quat)-.5)<1e-10);
  assert.ok(Math.abs(b.wheels[0].angle+.05)<1e-10);
});

test('X springt in jeder Kamera sofort hin und zurück, auch ohne verstrichene Zeit', () => {
  const body = new Vehicle(CARS[0]); body.pos.y = 1;
  for (let mode=0;mode<5;mode++) {
    const car = { body, speed:55, camMode:mode, input:{look:false}, model:{eye:new THREE.Vector3(0,1,0),bonnet:new THREE.Vector3(0,1,2),bumper:new THREE.Vector3(0,.5,2)} };
    const view = {car,cam:new THREE.PerspectiveCamera(),pos:new THREE.Vector3(),look:new THREE.Vector3()};
    const race = {prefs:{view:{shake:false}},track:{n:1,p:[{y:0}],wrapS:()=>0}};
    const update = () => Race.prototype.updateCamera.call(race,view,0);
    update(); const normal = view.cam.quaternion.clone(), pos = view.cam.position.clone(), fov = view.cam.fov;
    car.input.look = true; update();
    const direction = new THREE.Vector3(); view.cam.getWorldDirection(direction);
    assert.ok(direction.z < -.9, `Kamera ${mode} blickt sofort zurück`);
    assert.equal(view.cam.fov,fov);
    car.input.look = false; update();
    assert.ok(view.cam.quaternion.angleTo(normal)<1e-7);
    assert.ok(view.cam.position.distanceTo(pos)<1e-9);
  }
});

test('Anzeigeprofil stimmt mit stationärer Haftgrenze des Fahrzeugmodells überein', () => {
  const flat = { query: () => ({s:0,d:0,y:0,nx:0,ny:1,nz:0,surface:0,inPit:false}) };
  const f = new THREE.Vector3();
  for (const spec of CARS) {
    let maxCurvature = 0;
    for (const steer of [.025,.05,.075,.1]) {
      const v = new Vehicle(spec); v.reset(0,0,0,flat); v.input.steer=steer; v.gear=0;
      for(let i=0;i<240*8;i++) {
        f.set(0,0,1).applyQuaternion(v.quat); v.vel.addScaledVector(f,55-v.vel.dot(f));
        v.step(1/240,flat);
      }
      maxCurvature = Math.max(maxCurvature,Math.abs(v.angVel.y)/55);
    }
    const tr = Object.create(Track.prototype); tr.n=1; tr._line=[{k:maxCurvature}];
    const limit = tr.displaySpeedProfile(spec)[0];
    console.log(spec.id,`stationär 198 km/h, Anzeige ${(limit*3.6).toFixed(1)} km/h`);
    assert.ok(limit>55*.94 && limit<55*1.06,'Haftgrenze innerhalb 6 % der stationären Messung');
  }
});

for (const def of TRACKS) test(`${def.id}: Bremsfarben folgen Tempo und Bremsweg`, () => {
  const tr = new Track(def), spec = CARS[0], safe = tr.speedProfile(spec), limits = tr.displaySpeedProfile(spec), ds=tr.length/tr.n;
  let red=0, total=0, slowRed=0;
  for (let i=0;i<tr.n;i+=8) {
    for(let j=8;j*ds<230;j+=8) {
      const vt=limits[(i+j)%tr.n];
      if(brakingDemand(safe[i],vt,j*ds)>normalBraking(spec,safe[i])*.85) red++;
      if(brakingDemand(60/3.6,vt,j*ds)>normalBraking(spec,60/3.6)*.85) slowRed++;
      total++;
    }
  }
  console.log(def.id,`rote Punkte bei Referenzfahrt ${(red/total*100).toFixed(2)} %, bei 60 km/h ${slowRed}`);
  assert.ok(red/total<.15); assert.equal(slowRed,0);
  assert.ok(limits.every((v,i)=>v>=safe[i]-.01),'Anzeige übernimmt keine KI-Beschleunigungsreserve');
});
