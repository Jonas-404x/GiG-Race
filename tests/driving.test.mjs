import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CARS } from '../public/js/cars/specs.js';
import { tireEffects } from '../public/js/game/tireFx.js';
import { measure } from './traction-measure.mjs';
import { acceptance } from './line-driver.mjs';
import { lineSignal, lineVisibility, normalBraking } from '../public/js/game/presentation.js';
import { migrate, DEFAULT_SETTINGS } from '../public/js/settings.js';

const before=JSON.parse(readFileSync(new URL('./traction-before.json',import.meta.url),'utf8'));
test('Alle Autos: Standardhilfen bleiben gerade lautlos und verlieren höchstens 3 % Leistung',()=>{
  const after=CARS.flatMap(spec=>measure(spec,tireEffects));
  for(const row of after) {
    const old=before.find(x=>x.car===row.car && x.name===row.name);
    if(row.name==='Vollgas') {
      assert.ok(row.to100<=old.to100*1.03,row.car+' Beschleunigung');
      assert.ok(row.to200<=old.to200*1.03,row.car+' Beschleunigung bis 200');
      assert.ok(row.maxGear>=old.maxGear,row.car+' Schaltautomatik');
    }
    if(row.name==='Bremsen')assert.ok(row.distance<=old.distance*1.03,row.car+' Bremsweg');
    if(row.name!=='Kurvenausgang')for(const wheel of row.wheels) {
      assert.equal(wheel.marks,0,row.car+' '+row.name+' Spuren');
      assert.equal(wheel.squeal,0,row.car+' '+row.name+' Quietschen');
    }
  }
});

test('Ohne Hilfen bleiben Blockieren und Durchdrehen sichtbar und hörbar',()=>{
  for(const spec of CARS) {
    const rows=measure(spec,tireEffects,false);
    for(const name of ['Kurvenausgang','Bremsen']) {
      const row=rows.find(x=>x.name===name);
      assert.ok(row.wheels.some(w=>w.marks>0 && w.squeal>0),spec.id+' '+name);
    }
  }
});

test('Reifeneffekte: Haftgrenze bleibt still, Hysterese setzt weich ein',()=>{
  const w={contact:true,surface:0,load:3000,slipSpeed:8,rho:1},s={};
  assert.deepEqual(tireEffects(w,s),{marks:0,squeal:0});
  w.rho=1.6; const first=tireEffects(w,s); assert.ok(first.squeal>0 && first.squeal<.2);
  w.rho=1.3; tireEffects(w,s); assert.equal(s.sliding,true);
  w.rho=1.2; for(let i=0;i<60;i++)tireEffects(w,s);
  assert.equal(s.sliding,false); assert.equal(s.level,0);
});

test('Bremsfarben, Sichtweite und alte Getriebeeinstellungen',()=>{
  assert.equal(lineSignal(40,40,0),0); assert.equal(lineSignal(41,40,0),1); assert.equal(lineSignal(43,40,0),2);
  assert.equal(lineSignal(39,40,60,3),2);
  assert.equal(lineSignal(80,80,400,5,80),0,'Gerade bei Höchsttempo bleibt grün');
  for(const spec of CARS) {
    const v=spec.phys.topSpeed;
    assert.ok(lineVisibility(spec,v)>=v*v/(2*normalBraking(spec,v))+v*1.5);
  }
  assert.equal(migrate({sound:{gears:.1}}).sound.gears,1);
  assert.equal(migrate({sound:{gears:0}}).sound.gears,0);
  assert.equal(migrate({...DEFAULT_SETTINGS,sound:{gears:.2,gearMixRev:1}}).sound.gears,.2);
});

test('Anzeigefahrer: acht Strecken, drei Autos auf drei Strecken, ohne Ausritt und innerhalb 8 %',()=>{
  const rows=acceptance();
  for(const row of rows) {
    assert.ok(Number.isFinite(row.time) && Number.isFinite(row.bot),row.track+' vollständige Runde');
    assert.equal(row.off,0,row.track+' '+row.car+' Ausritte');
    assert.equal(row.spin,0,row.track+' '+row.car+' Dreher');
    assert.ok(row.time<=row.bot*1.08,row.track+' '+row.car+' Rundenzeit');
  }
});
