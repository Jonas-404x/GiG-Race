import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { Vehicle } from '../public/js/physics/vehicle.js';
import { BotDriver } from '../public/js/game/ai.js';
import { CARS } from '../public/js/cars/specs.js';
import { DEFAULT_SETTINGS } from '../public/js/settings.js';
import { lineSignal, lineAcceleration } from '../public/js/game/presentation.js';

export function drive(tr, spec, display, skill = 1) {
  const v = new Vehicle(spec), ds=tr.length/tr.n;
  const start=tr.pointAt(0,tr.line[0].d);
  v.reset(start.x,start.z,start.heading,tr); v.assists=structuredClone(DEFAULT_SETTINGS.assists); v.wearRate=0;
  const car={vehicle:v}, bot=new BotDriver(car,tr,skill), profile=tr.brakingSpeedProfile(spec);
  bot.noise=0;
  let distance=0, previous=0, lap=0, lapStart=0, red=0, frames=0, off=0, spin=0, zones=[], active=false, lastRed=-100, offS=[];
  for(let frame=0;frame<60*600;frame++) {
    bot.update(1/60,[],true);
    const ahead=Math.max(0,v.speed)*.25;
    const index=Math.floor(tr.wrapS(v.trackS+ahead)/ds)%tr.n;
    const signal=lineSignal(Math.max(0,v.speed),profile[index],ahead,lineAcceleration(spec,v.speed),spec.phys.topSpeed);
    if(display) { v.input.throttle=signal===0?1:0; v.input.brake=signal===2?1:0; }
    for(let j=0;j<4;j++) v.step(1/240,tr);
    let delta=v.trackS-previous; if(delta < -tr.length/2)delta+=tr.length; if(delta>tr.length/2)delta-=tr.length;
    distance+=delta; previous=v.trackS;
    if(lap===1) {
      frames++; red+=signal===2;
      if (Math.abs(v.trackD)>tr.roadHalf) { off++; if(offS.length<3)offS.push(Math.round(v.trackS)); }
      const local=v.vel.clone().applyQuaternion(v.quat.clone().invert());
      spin+=v.speed>8 && Math.abs(Math.atan2(local.x,Math.abs(local.z)))>.5;
      if(signal===2 && frame/60-lastRed>1.5) {
        let j=0; while(j<tr.n && tr.line[(index+j)%tr.n].k<.006)j++;
        zones.push({s:Math.round(v.trackS),vorKurve:Math.round(j*ds)});
      }
      active=signal===2; if(active)lastRed=frame/60;
    }
    if(distance >= (lap+1)*tr.length) {
      lap++;
      if(lap===1)lapStart=frame/60;
      if(lap===2)return {time:+(frame/60-lapStart).toFixed(3),red:+(100*red/frames).toFixed(2),off,spin,zones,offS};
    }
  }
  return {time:Infinity,off,spin,zones,offS,endS:v.trackS};
}
export function acceptance() {
  const out=[];
  for(const [i,def] of TRACKS.entries()) {
    const tr=new Track(def);
    for(const id of i<3?['porsche992','ferrari296','amg']:['porsche992']) {
      const spec=CARS.find(c=>c.id===id);
      const bots=[.55,.75,.9,1].map(skill=>({skill,...drive(tr,spec,false,skill)}));
      const bot=bots.reduce((a,b)=>a.time<b.time?a:b);
      const driver=drive(tr,spec,true);
      const result={track:def.id,car:id,bot:bot.time,botSkill:bot.skill,botResults:bots.map(b=>({skill:b.skill,time:Number.isFinite(b.time)?b.time:null})),...driver};
      out.push(result); console.log(JSON.stringify({...result,zones:result.zones.length}));
    }
  }
  return out;
}
if(process.argv[1]?.endsWith('line-driver.mjs')) acceptance();
