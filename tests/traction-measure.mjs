import { Vehicle } from '../public/js/physics/vehicle.js';
import { CARS } from '../public/js/cars/specs.js';
import { DEFAULT_SETTINGS } from '../public/js/settings.js';
globalThis.window ??= { addEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
const { PlayerInput } = await import('../public/js/game/input.js');
const flat = { query: () => ({s:0,d:0,y:0,nx:0,ny:1,nz:0,surface:0,inPit:false}) };
export function measure(spec, effect, aids = true, Model = Vehicle) {
  return ['Anfahren', 'Vollgas', 'Bremsen', 'Kurvenausgang'].map(name => {
    const v = new Model(spec), a = structuredClone(DEFAULT_SETTINGS.assists);
    if (!aids) a.abs = a.tc = a.esc = 0;
    v.assists = a; v.reset(0,0,0,flat);
    const speed = name === 'Bremsen' ? 220/3.6 : name === 'Kurvenausgang' ? 60/3.6 : 0;
    v.vel.z = speed; v._prevVel.copy(v.vel);
    for (const w of v.wheels) w.omega = speed/w.radius;
    while (v.gear < spec.phys.gears.length && speed/spec.phys.wheelRadiusR*v.gearRatio()*9.55 > spec.phys.engine.shiftUp*.9) v.gear++;
    const input = new PlayerInput('solo',-1,a);
    input.key = k => k === (name === 'Bremsen' ? 'down' : 'up') || (name === 'Kurvenausgang' && k === 'right');
    const counts = v.wheels.map(()=>({marks:0,squeal:0,rho:0})), states = v.wheels.map(()=>({}));
    let frames=0, elapsed=0, distance=0, to100=null, to200=null, maxGear=1;
    const duration = name === 'Vollgas' ? 55 : name === 'Bremsen' ? 10 : 4;
    for (let t=0;t<duration;t+=1/60) {
      input.update(1/60,v.speed,{vehicle:v});
      Object.assign(v.input,{throttle:input.throttle,brake:input.brake,steer:-input.steer});
      for(let j=0;j<4;j++) v.step(1/240,flat);
      frames++; elapsed+=1/60; distance+=Math.max(0,v.speed)/60;
      if (to100 === null && v.speed >= 100/3.6) to100=elapsed;
      if (to200 === null && v.speed >= 200/3.6) to200=elapsed;
      maxGear=Math.max(maxGear,v.gear);
      v.wheels.forEach((w,i)=>{
        const fx=effect ? effect(w,states[i],1/60) : {marks:w.contact && w.slipSpeed>1.2 && (w.rho-.95)*.9*Math.min(1,w.load/3000)>=.04, squeal:w.contact && Math.max(0,w.slipSpeed-1.2)/7>.1};
        counts[i].marks+=fx.marks>0; counts[i].squeal+=fx.squeal>0; counts[i].rho+=w.rho>1;
      });
      if(name==='Bremsen' && v.speed<.5) break;
    }
    return {car:spec.id,name,elapsed,distance,to100,to200,maxGear,wheels:counts.map(c=>Object.fromEntries(Object.entries(c).map(([k,n])=>[k,+(100*n/frames).toFixed(2)])))};
  });
}
if (process.argv[1]?.endsWith('traction-measure.mjs')) {
  console.log(JSON.stringify(CARS.flatMap(s=>measure(s)),null,2));
}
