import * as THREE from 'three';
import { buildCarModel } from '../cars/carModel.js';
import { fmtTime } from './hud.js';
import { GhostStore, encodeGhost, decodeGhost, interpolateGhost, ghostTimeAt, lapValid } from './ghostData.js';

export class TimeTrial {
  constructor(race, car) {
    this.race = race; this.car = car; this.store = new GhostStore();
    this.samples = []; this.valid = false; this.best = null;
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.hints = car.vehicle.wheels.map(() => ({ seg: -1 })); this.projection = {};
    this.store.read(race.track.id, car.spec.id, race.track.length).then(best => {
      if (race.disposed || !best || (this.best && this.best.ms <= best.ms)) return;
      this.best = best; car.bestLap = best.ms;
    });
  }
  invalidate() {
    if (this.valid && this.car.crossedStart) this.car.hud?.message('Runde ungültig', 1800);
    this.valid = false;
  }
  validate() {
    const v = this.car.vehicle, tr = this.race.track;
    if (v.nanReset || !Number.isFinite(v.pos.lengthSq())) { this.invalidate(); return; }
    const distances = v.wheels.map((w, i) => {
      this.pos.copy(w.local).applyQuaternion(v.quat).add(v.pos);
      return tr.project(this.pos.x, this.pos.z, this.hints[i], this.projection).d;
    });
    if (!lapValid(this.valid, { pit: tr.isInPitLane(v.trackS,v.trackD), wheelDistances: distances, roadHalf: tr.roadHalf })) this.invalidate();
  }
  sample(t, s = this.car.vehicle.trackS) {
    const v=this.car.vehicle;
    return { t, p:v.pos.toArray(), q:v.quat.toArray(), steer:v.wheels[0].steer, s };
  }
  record(rt) {
    const c=this.car, t=rt-c.lapStart;
    if (!c.crossedStart || !this.valid) return;
    if (t > 1800000 || this.samples.length >= 27000) { this.invalidate(); return; }
    if (t - (this.samples.at(-1)?.t ?? -100) >= 1000/15) this.samples.push(this.sample(t));
  }
  cross(rt) {
    const c=this.car, tr=this.race.track, ms=Math.round(rt-c.lapStart);
    if (c.crossedStart) {
      c.lapsDone++; c.lastLap=ms;
      if (this.valid && c.sectorMask === 3 && ms > 10000) {
        c.lapTimes.push(ms);
        if (!this.best || ms < this.best.ms) {
          const samples=[...this.samples, this.sample(ms,tr.length)];
          try {
            const record=encodeGhost(tr.id,c.spec.id,tr.length,samples);
            this.best=decodeGhost(record,tr.id,c.spec.id,tr.length); c.bestLap=this.best.ms;
            this.store.write(record).then(ok => { if (!ok && !this.race.disposed) c.hud?.message('Geist nur für diese Sitzung verfügbar',3000); });
            this.race.opts.onBest?.(tr.id,c.spec.id,this.best.ms);
            c.hud?.message('Neue Bestzeit '+fmtTime(ms),2500,'best');
          } catch { c.hud?.message('Geist konnte nicht gespeichert werden',2200); }
        } else c.hud?.message('Runde '+fmtTime(ms),1800);
      } else c.hud?.message('Ungültige Runde',1800);
    }
    c.crossedStart=true; c.lapStart=rt; c.sectorMask=0; c.curRef=[];
    this.valid=true; this.samples=[this.sample(0,0)];
    this.validate();
  }
  delta(rt) {
    if (!this.best || !this.car.crossedStart || !this.valid) return null;
    const ref=ghostTimeAt(this.best.samples,this.car.vehicle.trackS);
    return ref === null ? null : rt-this.car.lapStart-ref;
  }
  render(rt) {
    const c=this.car;
    const pose=this.best && c.crossedStart ? interpolateGhost(this.best.samples,rt-c.lapStart) : null;
    if (!pose) { if (this.model) this.model.root.visible=false; return; }
    if (!this.model) {
      this.model=buildCarModel(c.spec,{color:'#83c8ed'},{own:false,detail:0,texture:256});
      this.material=new THREE.MeshBasicMaterial({color:0x83c8ed,transparent:true,opacity:.23,depthWrite:false});
      this.model.root.traverse(o=>{ if (o.isMesh) { o.material=this.material; o.castShadow=false; o.receiveShadow=false; } if (o.isLight) o.visible=false; });
      this.race.scene.add(this.model.root);
    }
    this.pos.fromArray(pose.p); this.quat.fromArray(pose.q);
    this.model.syncSimple(this.pos,this.quat,pose.steer,pose.s/c.spec.phys.wheelRadiusF,false);
    const distance=this.pos.distanceTo(c.renderBody?.pos || c.vehicle.pos);
    this.model.root.visible=distance >= 6;
    this.material.opacity=.23*Math.min(1,Math.max(0,(distance-6)/6));
  }
  dispose() {
    this.store.dispose(); this.samples=[]; this.best=null;
    if (this.model) { this.race.scene.remove(this.model.root); this.model.dispose(); this.material.dispose(); this.model=null; }
  }
}
