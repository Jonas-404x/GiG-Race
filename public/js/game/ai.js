/*
 * GiG-Race – KI-Fahrer
 * Fährt mit derselben Physik wie Spieler: folgt der Ideallinie (Pure-Pursuit-Lenkung),
 * bremst nach dem Geschwindigkeitsprofil des eigenen Autos, weicht Gegnern aus,
 * überholt, befreit sich bei Drehern und fährt bei Bedarf an die Box.
 */
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _qi = new THREE.Quaternion();

export class BotDriver {
  constructor(car, track, skill = 0.8) {
    this.car = car;              // Race-Car-Eintrag (car.vehicle, car.pitBox, …)
    this.track = track;
    this.skill = skill;          // 0..1
    this.profile = track.speedProfile(car.vehicle.spec);
    this.steer = 0;
    this.stuckT = 0;
    this.reverseT = 0;
    this.offTrackT = 0;
    this.latOffset = 0;          // seitliche Abweichung von der Ideallinie (Überholen)
    this.latTarget = 0;
    this.noise = Math.random() * 100;
    this.wantPit = false;
    this.pitPhase = 0;           // 0 = Strecke, 1 = Boxengasse rein, 2 = Service, 3 = raus
  }

  update(dt, cars, raceRunning) {
    const v = this.car.vehicle;
    const tr = this.track;
    const inp = v.input;
    if (!raceRunning) { inp.throttle = 0; inp.brake = 1; inp.steer = 0; return; }
    const speed = v.speed;
    const s = v.trackS;
    const N = tr.n;

    // ---------------- Box-Entscheidung
    if (this.wantPit && this.pitPhase === 0) {
      const dEntry = tr.wrapS(tr.pit.entryS - s);
      if (dEntry < 250 && dEntry > 5) this.pitPhase = 1;
    }

    // ---------------- Zielpunkt
    const look = 7 + Math.abs(speed) * 0.42;
    const sAhead = s + look;
    let tx, tz;
    let targetSpeed;
    const idx = Math.floor(tr.wrapS(sAhead) / 2) % N;
    const idxNow = Math.floor(tr.wrapS(s + Math.abs(speed) * 0.25) / 2) % N;
    const skillF = 0.84 + 0.16 * this.skill;
    if (this.pitPhase > 0) {
      const pit = tr.pit;
      const box = this.car.pitBox;
      const inLane = tr.inRange(s, pit.entryS + 60, pit.exitS - 60);
      // Der Ein- und Ausfahrt folgen: so weit außen, wie der Asphalt dort schon reicht
      const near = tr.inRange(tr.wrapS(sAhead), pit.entryS, pit.exitS);
      const lane = pit.side * (near ? Math.min(pit.fastD, tr.pitEdge(tr.wrapS(sAhead)) - 1.6) : tr.roadHalf * 0.4);
      let d = lane;
      // zum Boxenplatz abbiegen
      const toBox = tr.wrapS(box.s - s);
      if (this.pitPhase === 1 && toBox < 45) d = box.d;
      const p = tr.pointAt(sAhead, d);
      tx = p.x; tz = p.z;
      targetSpeed = Math.min(this.profile[idxNow] * skillF, inLane || tr.inRange(s, pit.entryS, pit.exitS) ? 21 : 40);
      if (this.pitPhase === 1 && toBox < 40) targetSpeed = Math.min(targetSpeed, Math.max(0, (toBox - 1.5) * 0.7));
      if (this.pitPhase === 2) targetSpeed = 0;
      if (this.pitPhase === 3 && !tr.inRange(s, pit.entryS, pit.exitS + 30)) { this.pitPhase = 0; this.wantPit = false; }
    } else {
      const ln = tr.line[idx];
      const p = tr.p[idx];
      // Überholen / Ausweichen
      this.latTarget = 0;
      let slowFor = Infinity;
      for (const o of cars) {
        if (o === this.car || o.finished && o !== this.car && false) continue;
        const ov = o.body;
        if (!ov) continue;
        let ds = tr.wrapS(o.trackS - s);
        if (ds > tr.length / 2) ds -= tr.length;
        if (ds < -6 || ds > 35) continue;
        const dl = o.trackD - (ln.d + this.latOffset);
        if (Math.abs(dl) < 2.6 && ds > 0) {
          // Auto vor uns auf unserer Linie → zur Seite mit mehr Platz
          const side = (o.trackD > 0 ? -1 : 1);
          this.latTarget = (o.trackD + side * 3.4) - ln.d; // Ziel: 3,4 m neben dem anderen Auto
          const closing = speed - o.speed;
          if (ds < 10 + closing * 1.2 && closing > 0) slowFor = Math.min(slowFor, Math.max(o.speed - 0.5, 7)); // nie anhalten, sondern vorbeifahren
        }
        if (Math.abs(ds) < 5 && Math.abs(o.trackD - v.trackD) < 3) {
          // nebeneinander: etwas Abstand halten
          this.latTarget = (o.trackD + (v.trackD > o.trackD ? 1 : -1) * 3.0) - ln.d;
        }
      }
      this.latOffset += (this.latTarget - this.latOffset) * Math.min(1, dt * 1.2);
      const lim = tr.roadHalf - 1.2;
      const d = Math.max(-lim, Math.min(lim, ln.d + this.latOffset + Math.sin(this.noise + s * 0.01) * (1 - this.skill) * 0.6));
      tx = p.x + p.rx * d; tz = p.z + p.rz * d;
      targetSpeed = this.profile[idxNow] * skillF;
      // In Kurven mit seitlichem Versatz etwas langsamer
      targetSpeed *= 1 - Math.min(0.12, Math.abs(this.latOffset) * tr.line[idxNow].k * 6);
      targetSpeed = Math.min(targetSpeed, slowFor);
    }

    // ---------------- Lenkung (Pure Pursuit)
    _qi.copy(v.quat).invert();
    _v.set(tx - v.pos.x, 0, tz - v.pos.z).applyQuaternion(_qi);
    const alpha = Math.atan2(_v.x, _v.z);
    const Ld = Math.max(4, Math.hypot(_v.x, _v.z));
    const wb = v.spec.phys.wheelbase;
    let steer = Math.atan(2 * wb * Math.sin(alpha) / Ld) / v.spec.phys.maxSteer;
    // Gegenlenken bei Übersteuern
    const fwdSpeed = Math.max(1, Math.abs(speed));
    _v.copy(v.vel).applyQuaternion(_qi);
    const beta = Math.atan2(_v.x, Math.abs(_v.z) + 0.5);
    if (fwdSpeed > 8) steer += beta * 1.4;
    steer = Math.max(-1, Math.min(1, steer));
    this.steer += (steer - this.steer) * Math.min(1, dt * 14);

    // ---------------- Gas / Bremse
    const err = targetSpeed - speed;
    let thr = 0, brk = 0;
    if (err > 0) thr = Math.min(1, 0.35 + err * 0.35);
    else if (err < -0.8) brk = Math.min(1, -err * 0.22);
    else thr = 0.25;
    // Bremsen bei hoher Querlast dosieren (sonst bricht das Heck beim Anbremsen aus)
    const latG = Math.abs(v.localG.x);
    if (brk > 0) brk *= Math.max(0.3, 1 - Math.max(0, latG - 0.5) * 0.9);
    // Rutschen: früh und kräftig vom Gas, sonst schaukelt sich das Heck auf
    const slide = Math.abs(beta);
    if (slide > 0.06 && fwdSpeed > 6) thr *= Math.max(0, 1 - (slide - 0.06) * 7);
    // Gierrate deutlich über dem, was die Lenkung verlangt → Übersteuern → Gas weg
    const yawWant = fwdSpeed * Math.tan(this.steer * v.spec.phys.maxSteer) / wb;
    const yawExcess = Math.abs(v.angVel.y) - Math.abs(yawWant);
    if (yawExcess > 0.15 && fwdSpeed > 8) { thr *= Math.max(0, 1 - (yawExcess - 0.15) * 3); brk *= 0.5; }

    // ---------------- Festgefahren / Dreher
    if (Math.abs(speed) < 1.5 && this.pitPhase !== 2) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    if (this.stuckT > 2.5 && this.reverseT <= 0) { this.reverseT = 1.6; this.stuckT = 0; }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      thr = 0; brk = 1;          // Automatik: Bremse im Stand = rückwärts
      this.steer = -Math.sign(alpha || 1) * 0.8;
    }
    const surf = v.surfaceCenter;
    if (surf === 2 || surf === 3 || this.pitPhase === 0 && Math.abs(v.trackD) > tr.roadHalf + 6) this.offTrackT += dt; else this.offTrackT = 0;

    inp.throttle = thr;
    inp.brake = brk;
    inp.steer = this.steer;
    inp.handbrake = 0;
  }

  /** true, wenn der Bot zurückgesetzt werden möchte */
  needsReset() {
    return this.offTrackT > 9 || this.car.vehicle.nanReset;
  }
}
