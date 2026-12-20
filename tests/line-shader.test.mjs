import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lineSignal} from '../public/js/game/presentation.js';
import {Vehicle} from '../public/js/physics/vehicle.js';
import {CARS} from '../public/js/cars/specs.js';
import {tireEffects} from '../public/js/game/tireFx.js';

test('Shader und JS liefern dieselben Bremsfarben einschließlich Höchsttempo',()=>{
  const source=readFileSync(new URL('../public/js/game/race.js',import.meta.url),'utf8');
  const expression=name=>source.match(new RegExp(`float ${name} = ([^;]+);`))[1]
    .replaceAll('carV','speed').replaceAll('vI.y','limit').replace(/\b(min|max|sqrt)\(/g,'Math.$1(');
  const colour=source.match(/vec3 c = ([^;]+);/)[1].replace(/\bgo\b/g,'0').replace(/\blift\b/g,'1').replace(/\bstop\b/g,'2');
  const shader=new Function('speed','limit','ahead','accel','topSpeed',`const predicted=${expression('predicted')}; const ratio=${expression('ratio')}; return ${colour};`);
  for(const speed of [0,20,40,70,90])for(const limit of [20,40,60,90])for(const ahead of [0,5,50,400])for(const accel of [0,2,5]) {
    assert.equal(shader(speed,limit,ahead,accel,90),lineSignal(speed,limit,ahead,accel,90));
  }
});

test('Stationäre Kurvenfahrt nahe der Haftgrenze zeichnet keine Spuren',()=>{
  const flat={query:()=>({s:0,d:0,y:0,nx:0,ny:1,nz:0,surface:0,inPit:false})};
  for(const spec of CARS) {
    const v=new Vehicle(spec); v.reset(0,0,0,flat); v.assists={abs:2,tc:2,esc:1}; v.gear=0; v.input.steer=.15;
    const states=v.wheels.map(()=>({})); let marks=0, sound=0;
    for(let i=0;i<240*8;i++) {
      const f=v.forward.clone(); v.vel.addScaledVector(f,55-v.vel.dot(f)); v.step(1/240,flat);
      if(i>240*4)v.wheels.forEach((w,j)=>{
        const fx=tireEffects(w,states[j],1/240); marks+=fx.marks>0; sound=Math.max(sound,fx.squeal);
      });
    }
    assert.equal(marks,0,spec.id); assert.ok(sound<.15,spec.id+' nur leises Geräusch');
  }
});
