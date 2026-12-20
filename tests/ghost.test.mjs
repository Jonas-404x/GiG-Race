import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { encodeGhost, decodeGhost, interpolateGhost, ghostTimeAt, lapValid, GhostStore } from '../public/js/game/ghostData.js';
import { TimeTrial } from '../public/js/game/timeTrial.js';
import { Race } from '../public/js/game/race.js';
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';

const samples = () => Array.from({length:181},(_,i)=>({t:i*1000/15,p:[i/3,1.123,-i/7],q:[0,0,0,1],steer:.1234,s:i*10}));
const encode = () => encodeGhost('strecke','auto',1800,samples());

test('Geistformat speichert Ganzzahlen kompakt und erhält Pose und Zeit',()=>{
  const record=encode(), best=decodeGhost(record,'strecke','auto',1800);
  assert.equal(record.v,1); assert.equal(best.ms,12000); assert.equal(best.samples.length,181);
  assert.equal(atob(record.data).length,181*30);
  assert.ok(Math.abs(best.samples[70].p[0]-samples()[70].p[0])<=.005);
  assert.equal(best.samples[70].steer,.1234);
  assert.ok(Math.abs(best.samples[70].t-samples()[70].t)<=.5);
});

test('Beschädigte, fremde und inkompatible Geister werden abgewiesen',()=>{
  const r=encode();
  for (const patch of [{v:2},{track:'fremd'},{car:'fremd'},{length:2},{ms:0},{ms:NaN},{data:'kaputt!'},{data:r.data.slice(4)},{sum:0}, {data:'B'+r.data.slice(1)}]) {
    assert.equal(decodeGhost({...r,...patch},'strecke','auto',1800),null);
  }
  for (const change of [s=>s[1].t=0,s=>s[1].q=[0,0,0,0],s=>s[1].s=2000,s=>s[1].steer=3,s=>s[0].s=10]) {
    const s=samples(); change(s); assert.throws(()=>encodeGhost('strecke','auto',1800,s));
  }
});

test('Interpolation behandelt Grenzen und Quaternion-Vorzeichen weich',()=>{
  const s=[{t:0,p:[0,0,0],q:[0,0,0,1],steer:0,s:0},{t:100,p:[10,2,4],q:[0,0,0,-1],steer:1,s:10}];
  const p=interpolateGhost(s,50);
  assert.deepEqual(p.p,[5,1,2]); assert.deepEqual(p.q,[0,0,0,1]); assert.equal(p.steer,.5);
  assert.deepEqual(interpolateGhost(s,100).p,[10,2,4]);
  assert.equal(interpolateGhost(s,-1),null); assert.equal(interpolateGhost(s,101),null);
  assert.equal(ghostTimeAt(s,5),50);
});

test('Gültigkeit bleibt nach Reset, Boxengasse oder vier Rädern außerhalb gesperrt',()=>{
  const state={roadHalf:6,wheelDistances:[7,7,7,7]};
  assert.equal(lapValid(true,state),true);
  assert.equal(lapValid(true,{...state,wheelDistances:[7.1,7.1,7.1,7.1]}),false);
  assert.equal(lapValid(true,{...state,wheelDistances:[7.1,7.1,6,7.1]}),true);
  assert.equal(lapValid(true,{...state,pit:true}),false);
  assert.equal(lapValid(true,{...state,reset:true}),false);
  assert.equal(lapValid(false,state),false);
});

function session() {
  const track=new Track(TRACKS[0]), vehicle=new Vehicle(CARS[0]), p=track.pointAt(0,0);
  vehicle.reset(p.x,p.z,p.heading,track);
  const car={vehicle,spec:CARS[0],crossedStart:false,sectorMask:0,lapsDone:0,lapStart:0,curRef:[],lapTimes:[],hud:{message(){}}};
  let saved=0, notified=0;
  const race={track,opts:{onBest(){notified++;}},disposed:false};
  const trial=Object.assign(Object.create(TimeTrial.prototype),{race,car,valid:false,samples:[],best:null,pos:new THREE.Vector3(),quat:new THREE.Quaternion(),hints:vehicle.wheels.map(()=>({seg:-1})),projection:{},store:{write(){saved++;return Promise.resolve(true);}}});
  return {trial,car,track,vehicle,counts:()=>[saved,notified]};
}

test('Erste Linie startet die Uhr; nur vollständige gültige Bestzeit wird gespeichert',()=>{
  const {trial,car,track,counts}=session();
  Race.prototype.crossLine.call({trial},car,5000);
  assert.equal(car.lapStart,5000); assert.equal(car.lapsDone,0); assert.equal(trial.valid,true);
  const complete=(rt)=>{ trial.samples=samples().slice(0,-1).map(s=>({...s,s:s.s/1800*track.length})); car.sectorMask=3; trial.cross(rt); };
  complete(17000);
  assert.equal(car.bestLap,12000); assert.deepEqual(counts(),[1,1]); assert.equal(car.lapStart,17000);
  trial.invalidate(); complete(29000); assert.deepEqual(counts(),[1,1]);
  car.sectorMask=0; trial.cross(41000); assert.deepEqual(counts(),[1,1]);
  assert.equal(trial.valid,true); assert.equal(car.lapStart,41000);
});

test('Radprüfung nutzt gedrehte Radpositionen statt nur Fahrzeugmitte',()=>{
  const {trial,vehicle,track}=session();
  const place=d=>{ const p=track.pointAt(track.length/4,d); vehicle.reset(p.x,p.z,p.heading,track); vehicle.trackS=track.length/4; vehicle.trackD=d; trial.valid=true; trial.validate(); return trial.valid; };
  assert.equal(place(0),true);
  assert.equal(place(track.roadHalf+5),false);
});

test('Geist bleibt getrennt von Autos, blendet Nähe aus und hält bei gleicher Spielzeit an',()=>{
  const {trial,car,vehicle}=session();
  car.crossedStart=true; car.lapStart=1000;
  trial.best={samples:[{t:0,p:[0,1,0],q:[0,0,0,1],steer:0,s:0},{t:100,p:[10,1,0],q:[0,0,0,1],steer:1,s:10}]};
  trial.model={root:new THREE.Group(),syncSimple(p,q){this.root.position.copy(p);this.root.quaternion.copy(q);}};
  trial.material={opacity:0}; vehicle.pos.set(5,1,0);
  trial.render(1050); assert.equal(trial.model.root.visible,false);
  vehicle.pos.set(20,1,0); trial.render(1050); assert.equal(trial.model.root.visible,true);
  const p=trial.model.root.position.clone(); trial.render(1050); assert.deepEqual(trial.model.root.position,p);
  trial.render(1101); assert.equal(trial.model.root.visible,false);
});

test('Fehlendes IndexedDB verhindert das Fahren nicht; dispose schließt die Datenbank',async()=>{
  const store=new GhostStore();
  assert.equal(await store.read('strecke','auto',1800),null);
  assert.equal(await store.write(encode()),false);
  let closed=0; store.db={close(){closed++;}}; store.dispose(); assert.equal(closed,1);
});

test('Start und Neustart lassen Rennkonfiguration unverändert und erzeugen nur einen Fahrer',()=>{
  const source=readFileSync(new URL('../public/js/main.js',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('function startLocalRace('),source.indexOf('function launchRace('));
  const cfg={race:{track:'spa',timeOfDay:'night',mode:'time',bots:8,tireWear:3,mandatoryPit:true,collisions:true},choice:[{car:'porsche992',number:7}],name:'Fahrer',assists:{}};
  const before=JSON.stringify(cfg.race), launches=[];
  const context={cfg,app:{mode:'trial',lastRaceArgs:{bots:[{car:'m4gt3'}]}},PlayerInput:class {},randomBots(){throw Error('Keine Gegner im Zeitfahren');},launchRace:args=>launches.push(args)};
  vm.runInNewContext(code+'startLocalRace(); startLocalRace(true);',context);
  assert.equal(JSON.stringify(cfg.race),before);
  for (const {settings,entries} of launches) {
    assert.equal(settings.mode,'trial'); assert.equal(settings.tireWear,0); assert.equal(settings.mandatoryPit,false);
    assert.equal(settings.track,'spa'); assert.equal(settings.timeOfDay,'night'); assert.equal(entries.length,1); assert.equal(entries[0].kind,'local');
  }
});

test('Zeitfahren aktualisiert Bestzeiten ohne Rennstatistik',()=>{
  const source=readFileSync(new URL('../public/js/main.js',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('function recordRace('),source.indexOf('function endRace('));
  const cfg={best:{},stats:{}}, race={timeTrial:true,locals:[{bestLap:12000,spec:{id:'auto'}}],track:{id:'strecke'}};
  vm.runInNewContext(code+'recordRace(race);',{cfg,race,save(){}});
  assert.equal(cfg.best.strecke.auto,12000); assert.deepEqual(cfg.stats,{});
});

test('IndexedDB hält je Strecke und Auto die schnellste gültige Version',async()=>{
  const original=globalThis.indexedDB, data=new Map(); let closed=0;
  const db={close(){closed++;},transaction(){
    const tx={objectStore(){return {
      get(key){const req={}; queueMicrotask(()=>{req.result=data.get(JSON.stringify(key));req.onsuccess();queueMicrotask(()=>tx.oncomplete?.());});return req;},
      put(record,key){data.set(JSON.stringify(key),record);}
    };}};return tx;
  }};
  globalThis.indexedDB={open(){const req={};queueMicrotask(()=>{req.result=db;req.onsuccess();});return req;}};
  try {
    const store=new GhostStore(), record=encode();
    assert.equal(await store.write(record),true);
    assert.equal((await store.read('strecke','auto',1800)).ms,12000);
    const slow=encodeGhost('strecke','auto',1800,samples().map(s=>({...s,t:s.t*1.1})));
    await store.write(slow); assert.equal((await store.read('strecke','auto',1800)).ms,12000);
    data.set(JSON.stringify(['strecke','auto']),{...record,v:99});
    assert.equal(await store.read('strecke','auto',1800),null);
    await store.write(record); assert.equal((await store.read('strecke','auto',1800)).ms,12000);
    store.dispose(); assert.equal(closed,1);
  } finally { if (original === undefined) delete globalThis.indexedDB; else globalThis.indexedDB=original; }
});
