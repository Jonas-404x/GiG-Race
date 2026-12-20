/*
 * GiG-Race – Fahrzeugphysik
 *
 * Starrkörper mit 6 Freiheitsgraden, vier Raycast-Radaufhängungen,
 * kombiniertes Reifenmodell (Magic-Formula-Kurve auf Reibungsellipse),
 * Lastabhängigkeit, Radlastverlagerung, Stabilisatoren, Raddrehdynamik,
 * Motor mit Drehmomentkurve, Getriebe (auto/manuell), Sperrdifferenzial,
 * Bremsen mit Bremsbalance, ABS/TC, Aerodynamik (Abtrieb + Luftwiderstand + Windschatten),
 * Reifenverschleiß und Untergrund (Asphalt, Kerbs, Gras, Kies).
 *
 * Koordinaten: Welt Y nach oben. Fahrzeug lokal: +X rechts, +Y oben, +Z vorne.
 */
import * as THREE from 'three';

const G = 9.81;
const AIR = 1.225;

// Untergrundtypen
export const SURF = { ASPHALT: 0, CURB: 1, GRASS: 2, GRAVEL: 3, PIT: 4 };
const SURF_GRIP = [1.0, 0.94, 0.58, 0.48, 1.0];
const SURF_ROLL = [0.012, 0.016, 0.07, 0.22, 0.012];
const SURF_BUMP = [0.0, 0.006, 0.012, 0.02, 0.0];

/** Normierte Reifenkraftkurve, Maximum = 1 bei rho = 1, fällt auf ~0.8 ab. */
function tireCurve(rho) {
  return Math.sin(1.4 * Math.atan(2.07 * rho));
}

function lerpCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const a = curve[i - 1], b = curve[i];
      const t = (x - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return curve[curve.length - 1][1];
}

// temporäre Vektoren (keine Allokation im Physikschritt)
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _n = new THREE.Vector3();
const _up = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
const _hp = new THREE.Vector3(), _cp = new THREE.Vector3(), _vc = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _wl = new THREE.Vector3(), _tl = new THREE.Vector3();
const _iw = new THREE.Vector3();

class Wheel {
  constructor(i, x, y, z, radius, front, driven) {
    this.i = i;
    this.local = new THREE.Vector3(x, y, z); // Federbein-Aufnahmepunkt (relativ zum Schwerpunkt)
    this.radius = radius;
    this.front = front;
    this.side = x > 0 ? 1 : -1;
    this.driven = driven;
    this.omega = 0;          // Raddrehzahl rad/s
    this.angle = 0;          // Rotationswinkel für die Grafik
    this.steer = 0;          // Lenkwinkel rad
    this.comp = 0;           // Einfederung m
    this.compPrev = 0;
    this.ext = 0;            // Ausfederung (für Grafik)
    this.contact = false;
    this.load = 0;           // Radlast N
    this.slipRatio = 0;
    this.slipAngle = 0;
    this.rho = 0;            // Ausnutzung: 1 = Haftungshöhepunkt, darüber rutscht der Reifen
    this.slipSpeed = 0;      // Rutschgeschwindigkeit m/s (für Sound/Effekte)
    this.fx = 0; this.fy = 0;
    this.surface = 0;
    this.driveTorque = 0;
    this.brakeTorque = 0;
    this.hint = { seg: -1 };
    this.contactPoint = new THREE.Vector3();
  }
}

export class Vehicle {
  constructor(spec) {
    this.spec = spec;
    const p = spec.phys;
    this.mass = p.mass;
    const l = p.length, w = p.width, h = p.height;
    // Trägheitstensor (Diagonal, lokal) – angenähert über Quader, leicht reduziert (Masse konzentriert)
    this.inertia = new THREE.Vector3(
      this.mass * (h * h + l * l) / 12 * 0.75, // Nicken (um X)
      this.mass * (w * w + l * l) / 12 * 0.8,  // Gieren (um Y)
      this.mass * (w * w + h * h) / 12 * 0.9   // Rollen (um Z)
    );

    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3();
    this.force = new THREE.Vector3();
    this.torque = new THREE.Vector3();

    // Geometrie
    const a = p.wheelbase * (1 - p.weightFront); // Abstand Schwerpunkt → Vorderachse
    const b = p.wheelbase * p.weightFront;       // Abstand Schwerpunkt → Hinterachse
    this.axleF = a; this.axleR = -b;
    const cornerF = this.mass * G * p.weightFront / 2;
    const cornerR = this.mass * G * (1 - p.weightFront) / 2;
    const sF = p.susp.front, sR = p.susp.rear;
    this.staticCompF = cornerF / sF.spring;
    this.staticCompR = cornerR / sR.spring;
    this.travelF = this.staticCompF + sF.droop;
    this.travelR = this.staticCompR + sR.droop;
    const wcF = -(p.cgHeight - p.wheelRadiusF); // Radmitte bei statischer Einfederung
    const wcR = -(p.cgHeight - p.wheelRadiusR);
    const hpF = wcF + (this.travelF - this.staticCompF);
    const hpR = wcR + (this.travelR - this.staticCompR);
    const driveF = p.drive === 'AWD' || p.drive === 'FWD';
    const driveR = p.drive === 'AWD' || p.drive === 'RWD';
    this.wheels = [
      new Wheel(0, -p.trackF / 2, hpF, a, p.wheelRadiusF, true, driveF),  // vorne links
      new Wheel(1, p.trackF / 2, hpF, a, p.wheelRadiusF, true, driveF),   // vorne rechts
      new Wheel(2, -p.trackR / 2, hpR, -b, p.wheelRadiusR, false, driveR),// hinten links
      new Wheel(3, p.trackR / 2, hpR, -b, p.wheelRadiusR, false, driveR)  // hinten rechts
    ];
    this.wheelInertiaF = p.wheelInertia || 1.2;
    this.wheelInertiaR = (p.wheelInertia || 1.2) * 1.1;

    // Antrieb
    this.gear = 1;
    this.rpm = p.engine.idle;
    this.shiftTimer = 0;
    this.limiterTimer = 0;
    this.autoShift = true;
    this.reverseTimer = 0;
    this.clutchSlip = 0;

    // Eingaben (bereits geglättet)
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.effThrottle = 0;  // nach TC/Limiter
    this.tcActive = false; this.absActive = false;
    this.assists = { abs: true, tc: true };
    this.pitLimiter = false;
    this.pitLimitSpeed = 80 / 3.6;
    this.engineOn = true;

    // Aero
    this.draft = 0; // 0..1 Windschatten

    // Zustand / Telemetrie
    this.tireWear = 0;       // 0..1
    this.wearRate = 1;       // Multiplikator aus den Renneinstellungen
    this.speed = 0;          // m/s Vorwärts
    this.hint = { seg: -1 };
    this.trackS = 0; this.trackD = 0; this.surfaceCenter = 0;
    this.bodyHalf = new THREE.Vector3(p.width / 2, p.height / 2, p.length / 2);
    // Mittelpunkt der Karosserie-Box relativ zum Schwerpunkt (Bodenfreiheit ~9 cm)
    this.bodyOffsetY = (0.09 + p.height) / 2 - p.cgHeight;
    this.bodyHalf.y = (p.height - 0.09) / 2;
    this.impact = 0;         // letzte Aufprallstärke (Sound)
    this.scrape = 0;
    this.localG = new THREE.Vector3();
    this._prevVel = new THREE.Vector3();
  }

  get forward() { return _fwd.set(0, 0, 1).applyQuaternion(this.quat); }

  /** Fahrzeug auf die Strecke setzen. heading = Winkel um Y (0 = +Z). */
  reset(x, z, heading, track) {
    const q = track.query(x, z, this.hint);
    this.pos.set(x, q.y + this.spec.phys.cgHeight + 0.02, z);
    // Ausrichtung nach Fahrbahnnormale
    const yaw = new THREE.Quaternion().setFromAxisAngle(_v1.set(0, 1, 0), heading);
    const tilt = new THREE.Quaternion().setFromUnitVectors(_v2.set(0, 1, 0), _v3.set(q.nx, q.ny, q.nz));
    this.quat.copy(tilt).multiply(yaw);
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    for (const w of this.wheels) {
      w.omega = 0; w.slipRatio = w.slipAngle = w.rho = w.slipSpeed = 0; w.comp = w.front ? this.staticCompF : this.staticCompR; w.compPrev = w.comp;
      w.hint.seg = -1;
    }
    this.gear = 1; this.rpm = this.spec.phys.engine.idle; this.shiftTimer = 0;
  }

  shiftUp() {
    const n = this.spec.phys.gears.length;
    if (this.shiftTimer > 0) return;
    if (this.gear < n) { this.gear = this.gear === -1 ? 0 : this.gear + 1; this.shiftTimer = this.spec.phys.shiftTime; }
  }
  shiftDown() {
    if (this.shiftTimer > 0) return;
    if (this.gear > -1) {
      // Schutz vor Überdrehen beim Runterschalten
      if (this.gear > 1) {
        const p = this.spec.phys;
        const newRpm = this.rpm * p.gears[this.gear - 2] / p.gears[this.gear - 1];
        if (newRpm > p.engine.limiter * 1.02) return;
      }
      if (this.gear === 0 && Math.abs(this.speed) > 2) return;
      this.gear = this.gear - 1; this.shiftTimer = this.spec.phys.shiftTime;
    }
  }

  gearRatio(g = this.gear) {
    const p = this.spec.phys;
    if (g === 0) return 0;
    if (g === -1) return -p.reverse * p.finalDrive;
    return p.gears[g - 1] * p.finalDrive;
  }

  engineTorque(rpm) {
    return lerpCurve(this.spec.phys.engine.curve, rpm);
  }

  /** Ein Physikschritt (dt ≈ 1/240 s). */
  step(dt, track) {
    const p = this.spec.phys;
    const inp = this.input;
    this.force.set(0, -this.mass * G, 0);
    this.torque.set(0, 0, 0);

    const up = _up.set(0, 1, 0).applyQuaternion(this.quat);
    const fwdB = _fwd.set(0, 0, 1).applyQuaternion(this.quat);
    const rightB = _right.set(1, 0, 0).applyQuaternion(this.quat);
    this.speed = this.vel.dot(fwdB);
    const speedAbs = Math.abs(this.speed);

    // ------------------------------------------------ Streckenposition
    const qc = track.query(this.pos.x, this.pos.z, this.hint);
    this.trackS = qc.s; this.trackD = qc.d; this.surfaceCenter = qc.surface;
    this.inPit = qc.inPit;

    // ------------------------------------------------ Fahrtrichtungslogik (Auto-Rückwärtsgang)
    let throttle = inp.throttle, brake = inp.brake;
    if (this.autoShift && this.gear !== 0) { // Neutral (vor dem Start) bleibt Neutral
      if (this.gear === -1) {
        // im Rückwärtsgang: Bremse = Gas, Gas = Bremse
        const t = throttle; throttle = brake; brake = t;
        if (inp.throttle > 0.1 && this.speed > -1.0) { this.gear = 1; this.shiftTimer = 0.1; }
      } else {
        if (inp.brake > 0.3 && inp.throttle < 0.05 && speedAbs < 0.8) {
          this.reverseTimer += dt;
          if (this.reverseTimer > 0.35) { this.gear = -1; this.reverseTimer = 0; }
        } else this.reverseTimer = 0;
      }
    }

    // Boxengassen-Begrenzer
    if (this.pitLimiter && this.speed > this.pitLimitSpeed - 1.5) {
      const over = this.speed - (this.pitLimitSpeed - 1.5);
      throttle *= Math.max(0, 1 - over / 1.5);
      if (this.speed > this.pitLimitSpeed + 1) brake = Math.max(brake, Math.min(1, (this.speed - this.pitLimitSpeed) * 0.2));
    }
    if (!this.engineOn) throttle = 0;

    // ------------------------------------------------ Lenkung (Ackermann)
    const steerAngle = inp.steer * p.maxSteer;
    if (Math.abs(steerAngle) > 1e-4) {
      const R = p.wheelbase / Math.tan(steerAngle);
      this.wheels[0].steer = Math.atan(p.wheelbase / (R - this.wheels[0].local.x));
      this.wheels[1].steer = Math.atan(p.wheelbase / (R - this.wheels[1].local.x));
      // Ackermann teilweise (0.6) → mischen mit parallel
      this.wheels[0].steer = steerAngle + (this.wheels[0].steer - steerAngle) * 0.6;
      this.wheels[1].steer = steerAngle + (this.wheels[1].steer - steerAngle) * 0.6;
    } else { this.wheels[0].steer = 0; this.wheels[1].steer = 0; }
    this.wheels[2].steer = 0; this.wheels[3].steer = 0;

    // ------------------------------------------------ Motor & Getriebe
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const ratio = this.gearRatio();
    let wheelRpm = 0;
    {
      let sum = 0, n = 0;
      for (const w of this.wheels) if (w.driven) { sum += w.omega; n++; }
      const avgOmega = n ? sum / n : 0;
      wheelRpm = avgOmega * ratio * 60 / (2 * Math.PI);
      // Raddrehzahl aus der Fahrgeschwindigkeit (für die Schaltautomatik, unabhängig von Schlupf)
      this.roadRpm = Math.abs(this.speed) / ((p.wheelRadiusR + p.wheelRadiusF) / 2) * Math.abs(ratio) * 60 / (2 * Math.PI);
      let ms = 0, mneg = 0;
      for (const w of this.wheels) if (w.driven && w.contact) { ms = Math.max(ms, Math.abs(w.slipRatio)); mneg = Math.min(mneg, w.slipRatio); }
      this.drivenSlip = ms;
      this.drivenSlipNeg = mneg;
    }
    const eng = p.engine;
    // Kupplung: unterhalb einer Drehzahl schleift sie (Anfahren)
    let targetRpm;
    const clutchRpm = eng.idle + 900 + throttle * (eng.launch - eng.idle - 900);
    if (this.gear === 0) {
      targetRpm = eng.idle + throttle * (eng.limiter - eng.idle);
      this.clutchSlip = 1;
    } else if (wheelRpm < clutchRpm) {
      targetRpm = Math.max(wheelRpm, eng.idle + throttle * (clutchRpm - eng.idle));
      this.clutchSlip = 1 - Math.max(0, wheelRpm) / clutchRpm;
    } else {
      targetRpm = wheelRpm;
      this.clutchSlip = 0;
    }
    // Drehzahl folgt schnell, aber nicht sprunghaft (Massenträgheit des Motors)
    const rpmRate = this.clutchSlip > 0 ? 9 : 40;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, rpmRate * dt);
    this.rpm = Math.max(eng.idle * 0.9, Math.min(eng.limiter + 150, this.rpm));

    // Begrenzer
    if (this.rpm >= eng.limiter) this.limiterTimer = 0.06;
    if (this.limiterTimer > 0) { this.limiterTimer -= dt; throttle = 0; }
    if (this.shiftTimer > 0) throttle *= 0.1;

    // Traktionskontrolle (anhand Schlupf der angetriebenen Räder)
    this.tcActive = false;
    // Stufen: 0 aus · 1 wenig · 2 normal · 3 stark (true/false aus alten Speicherständen = 2/0)
    const tcLvl = this.assists.tc === true ? 2 : (+this.assists.tc || 0);
    const thr = throttle * (this.escActive ? this.escCut : 1);
    this.effThrottle = thr;

    let driveTorque = 0;
    if (this.gear !== 0) {
      const torqueRpm = Math.max(this.rpm, eng.idle);
      const engT = this.engineTorque(torqueRpm) * thr;
      // Motorbremsregelung (wie im GT3): Motorbremse nimmt ab, sobald die Antriebsräder blockieren wollen
      const lockLim = p.tire.peakSlip * 0.5;
      const ebs = Math.max(0, Math.min(1, 1 - (-(this.drivenSlipNeg || 0) - lockLim) / lockLim));
      this.ebsSmooth = (this.ebsSmooth ?? 1) + (ebs - (this.ebsSmooth ?? 1)) * Math.min(1, dt * 60);
      const engBrake = (this.clutchSlip > 0.5 ? 0 : 1) * eng.brakeTorque * (this.rpm / eng.limiter) * (1 - thr) * this.ebsSmooth;
      driveTorque = (engT - engBrake) * ratio * p.drivetrainEff;
    }

    // Drehmomentverteilung (Mitte, dann Achsen mit Sperrdifferenzial)
    this.distributeTorque(driveTorque);

    // ------------------------------------------------ Bremsen
    const bt = p.brake.torque * brake;
    this.absActive = false;
    const absLvl = this.assists.abs === true ? 2 : (+this.assists.abs || 0);
    for (const w of this.wheels) {
      let t = w.front ? bt * p.brake.bias : bt * (1 - p.brake.bias);
      if (!w.front && inp.handbrake > 0) t = Math.max(t, p.brake.torque * 0.9 * inp.handbrake);
      w.brakeTorque = t;
    }
    this.stabilise(p);

    // ------------------------------------------------ Räder: Federung + Reifen
    const down = _v1.copy(up).negate();
    let contacts = 0;
    for (const w of this.wheels) {
      const hp = _hp.copy(w.local).applyQuaternion(this.quat).add(this.pos);
      const gq = track.query(hp.x, hp.z, w.hint);
      w.surface = gq.surface;
      w.gnx = gq.nx; w.gny = gq.ny; w.gnz = gq.nz;
      let bump = 0;
      const bumpAmp = SURF_BUMP[gq.surface];
      if (bumpAmp > 0) bump = bumpAmp * (Math.sin(hp.x * 3.1 + hp.z * 1.7) * 0.6 + Math.sin(hp.x * 7.3 - hp.z * 5.9) * 0.4);
      _n.set(gq.nx, gq.ny, gq.nz);
      const groundY = gq.y + bump;
      // Strahl-Ebenen-Schnitt
      const denom = -down.dot(_n);
      const travel = w.front ? this.travelF : this.travelR;
      let t = Infinity;
      if (denom > 0.2) t = ((hp.y - groundY) * _n.y + 0 /* Ebene durch (hp.x, groundY, hp.z) */) / denom;
      const ext = t - w.radius;
      w.compPrev = w.comp;
      if (ext < travel && Number.isFinite(t)) {
        w.contact = true; contacts++;
        w.comp = Math.min(travel - ext, travel + 0.12);
        w.ext = Math.max(0, ext);
      } else {
        w.contact = false;
        w.comp = 0;
        w.ext = travel;
      }
    }

    // Stabilisatoren
    const arbF = (this.wheels[0].comp - this.wheels[1].comp) * p.susp.front.arb;
    const arbR = (this.wheels[2].comp - this.wheels[3].comp) * p.susp.rear.arb;

    for (const w of this.wheels) {
      const s = w.front ? p.susp.front : p.susp.rear;
      const I = w.front ? this.wheelInertiaF : this.wheelInertiaR;
      if (!w.contact) {
        // freies Rad: Antrieb/Bremse wirken nur auf Raddrehung
        w.omega += w.driveTorque / I * dt;
        const bd = w.brakeTorque / I * dt + 0.5 * dt;
        if (Math.abs(w.omega) <= bd) w.omega = 0; else w.omega -= Math.sign(w.omega) * bd;
        w.load = 0; w.fx = w.fy = 0; w.slipSpeed = w.rho = 0;
        w.slipRatio = 0; w.slipAngle = 0;
        continue;
      }
      const compVel = (w.comp - w.compPrev) / dt;
      const damp = compVel > 0 ? s.bump : s.rebound;
      const bumpStopStart = (w.front ? this.staticCompF : this.staticCompR) + s.bumpTravel;
      let fs = s.spring * w.comp + damp * compVel;
      if (w.comp > bumpStopStart) fs += (w.comp - bumpStopStart) * s.spring * 12;
      const arb = w.front ? arbF : arbR;
      fs += (w.side < 0 ? arb : -arb);
      if (fs < 0) fs = 0;
      w.load = fs;

      const hp = _hp.copy(w.local).applyQuaternion(this.quat).add(this.pos);
      const travel = w.front ? this.travelF : this.travelR;
      const extNow = travel - w.comp;
      // Kontaktpunkt
      _cp.copy(down).multiplyScalar(extNow + w.radius).add(hp);
      w.contactPoint.copy(_cp);

      // Federkraft entlang der Fahrzeughochachse
      _f.copy(up).multiplyScalar(fs);
      this.addForceAt(_f, _cp);

      // Reifenachsen in der Fahrbahnebene
      const surf = w.surface;
      _n.set(w.gnx, w.gny, w.gnz);
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      _wl.set(sn, 0, cs).applyQuaternion(this.quat); // Radvorwärts in Welt
      _wl.addScaledVector(_n, -_wl.dot(_n)).normalize();
      _tl.crossVectors(_n, _wl).normalize();          // Rad-rechts

      // Geschwindigkeit am Kontaktpunkt
      _r.copy(_cp).sub(this.pos);
      _vc.crossVectors(this.angVel, _r).add(this.vel);
      const vx = _vc.dot(_wl);
      const vy = _vc.dot(_tl);

      const denomX = Math.max(Math.abs(vx), 3.0);
      const denomY = Math.max(Math.abs(vx), 4.0);
      const tire = p.tire;
      const sy = (vy / denomY) / Math.tan(tire.peakAngle);
      const fz = Math.min(fs, tire.maxLoad);
      const loadFactor = 1 - tire.loadSens * (fz / tire.refLoad - 1);
      const mu = tire.mu * (w.front ? 1 : (p.rearGrip || 1)) * Math.max(.6, Math.min(1.15, loadFactor)) * SURF_GRIP[surf] * (1 - .14 * this.tireWear);
      const forceAt = omega => {
        const sx = (omega * w.radius - vx) / denomX / tire.peakSlip;
        const rho = Math.hypot(sx, sy);
        return rho > 1e-6 ? mu * fz * tireCurve(rho) * sx / rho : 0;
      };
      let drive = w.driveTorque, braking = w.brakeTorque;
      const direction = Math.sign(vx || ratio || 1);
      const cap = (level, rear = 1) => tire.peakSlip * Math.sqrt(Math.max(.0025, [0, 1.15, .95, .82][level] ** 2 - Math.min(.95, sy * sy))) * rear;
      // Vorsteuerung aus Radlast und Reifenkraft; Korrektur innerhalb eines Zeitschritts.
      if (tcLvl > 0 && w.driven && drive * direction > 0) {
        const target = (vx + direction * denomX * cap(tcLvl)) / w.radius;
        const torque = forceAt(target) * w.radius + I * (target - w.omega) / dt;
        if (drive * direction > torque * direction) { drive = direction * Math.max(0, torque * direction); this.tcActive = true; }
      }
      if (absLvl > 0 && brake > 0 && speedAbs > 1 && !(inp.handbrake > 0 && !w.front)) {
        const target = (vx - direction * denomX * cap(absLvl, w.front ? 1 : .8)) / w.radius;
        const torque = (drive - forceAt(target) * w.radius - I * (target - w.omega) / dt) * direction;
        if (braking > torque) { braking = Math.max(0, torque); this.absActive = true; }
      }
      // Implizite Radreaktion verhindert numerisches Pendeln bei kleinen Geschwindigkeiten.
      const free = w.omega + drive / I * dt;
      const bd = braking / I * dt;
      const unloaded = Math.sign(free) * Math.max(0, Math.abs(free) - bd);
      let lo = Math.min(unloaded, vx / w.radius), hi = Math.max(unloaded, vx / w.radius);
      for (let j = 0; j < 16; j++) {
        const mid = (lo + hi) / 2;
        const reaction = free - forceAt(mid) * w.radius / I * dt;
        const next = Math.sign(reaction) * Math.max(0, Math.abs(reaction) - bd);
        if (mid > next) hi = mid; else lo = mid;
      }
      w.omega = (lo + hi) / 2;
      const slipRatio = (w.omega * w.radius - vx) / denomX;
      const sx = slipRatio / tire.peakSlip, rho = Math.hypot(sx, sy);
      w.slipRatio = slipRatio; w.slipAngle = Math.atan(vy / denomY); w.rho = rho;
      let fx = forceAt(w.omega) - SURF_ROLL[surf] * fz * Math.tanh(vx * 2);
      let fy = rho > 1e-6 ? -mu * fz * tireCurve(rho) * sy / rho : 0;
      w.fx = fx; w.fy = fy;
      w.slipSpeed = Math.hypot(w.omega * w.radius - vx, vy);
      _f.copy(_wl).multiplyScalar(fx).addScaledVector(_tl, fy);
      this.addForceAt(_f, _cp);

      // Reifenverschleiß
      if (this.wearRate > 0) {
        const work = Math.abs(fx) * Math.abs(w.omega * w.radius - vx) + Math.abs(fy) * Math.abs(vy);
        this.tireWear = Math.min(1, this.tireWear + work * dt * 2.2e-9 * this.wearRate);
      }
    }
    this.grounded = contacts > 0;

    // ------------------------------------------------ Aerodynamik
    const v2 = this.speed * this.speed;
    const downforce = 0.5 * AIR * p.aero.clA * v2 * (this.grounded ? 1 : 0.5);
    if (downforce > 0) {
      _f.copy(up).multiplyScalar(-downforce * p.aero.balance);
      _v2.set(0, 0, this.axleF).applyQuaternion(this.quat).add(this.pos);
      this.addForceAt(_f, _v2);
      _f.copy(up).multiplyScalar(-downforce * (1 - p.aero.balance));
      _v2.set(0, 0, this.axleR).applyQuaternion(this.quat).add(this.pos);
      this.addForceAt(_f, _v2);
    }
    const vmag = this.vel.length();
    if (vmag > 0.01) {
      const dragCoef = 0.5 * AIR * p.aero.cdA * (1 - 0.35 * this.draft);
      this.force.addScaledVector(this.vel, -dragCoef * vmag);
    }

    // ------------------------------------------------ Karosserie-Bodenkontakt (Aufsetzen / Überschlag)
    this.bodyGroundContact(track);

    // ------------------------------------------------ Integration
    this.integrate(dt);

    // Rad-Grafikwinkel
    for (const w of this.wheels) w.angle = (w.angle + w.omega * dt) % (Math.PI * 2);

    // Drehmoment-/Drehzahl-Automatik
    if (this.autoShift) this.autoGearbox();

    // Längs-/Querbeschleunigung (für Kamera/HUD)
    _v3.copy(this.vel).sub(this._prevVel).divideScalar(dt);
    this._prevVel.copy(this.vel);
    _qi.copy(this.quat).invert();
    _v3.applyQuaternion(_qi);
    this.localG.lerp(_v3.divideScalar(G), Math.min(1, dt * 8));
  }

  /** Stabilitätsprogramm: bricht das Heck aus, bremst es nur das kurvenäußere Vorderrad und dreht das Auto so zurück. 0 aus · 1 sportlich · 2 voll */
  stabilise(p) {
    this.escActive = false;
    const lvl = +this.assists.esc || 0;
    if (!lvl || this.speed < 8) return;
    _qi.copy(this.quat).invert();
    _v3.copy(this.vel).applyQuaternion(_qi);
    const beta = Math.atan2(_v3.x, Math.abs(_v3.z)), yaw = this.angVel.y;
    const ex = Math.abs(beta) - (lvl === 2 ? 0.05 : 0.09);
    if (ex <= 0 || beta * yaw >= 0) return;               // Heck wandert nicht (mehr) nach außen
    const w = this.wheels[yaw > 0 ? 0 : 1];               // +X ist links: bei Linksdrehung liegt Rad 0 außen
    w.brakeTorque += Math.min(1, ex * (lvl === 2 ? 14 : 8)) * p.brake.torque * 0.3;
    this.escCut = Math.max(0.15, 1 - ex * (lvl === 2 ? 10 : 6));
    this.escActive = true;
  }

  distributeTorque(T) {
    const p = this.spec.phys;
    const w = this.wheels;
    for (const x of w) x.driveTorque = 0;
    if (T === 0) return;
    let tf = 0, tr = 0;
    if (p.drive === 'RWD') tr = T;
    else if (p.drive === 'FWD') tf = T;
    else {
      // AWD: Grundverteilung + Ausgleich bei Schlupf der Hinterachse
      const split = p.awdFront || 0.35;
      const wf = (w[0].omega + w[1].omega) / 2, wr = (w[2].omega + w[3].omega) / 2;
      let shift = Math.max(-0.2, Math.min(0.25, (wr - wf) * 0.02 * Math.sign(T)));
      tf = T * (split + shift); tr = T - tf;
    }
    const lsd = p.lsd;
    const axle = (l, r, t) => {
      const lock = t >= 0 ? lsd.power : lsd.coast;
      const lim = lsd.preload + lock * Math.abs(t) / 2;
      let x = (l.omega - r.omega) * 120;
      x = Math.max(-lim, Math.min(lim, x));
      l.driveTorque = t / 2 - x;
      r.driveTorque = t / 2 + x;
    };
    if (tf !== 0) axle(w[0], w[1], tf);
    if (tr !== 0) axle(w[2], w[3], tr);
  }

  autoGearbox() {
    const p = this.spec.phys, e = p.engine;
    if (this.shiftTimer > 0 || this.gear <= 0) return;
    const n = p.gears.length;
    const rpm = this.roadRpm || 0; // Drehzahl passend zur Fahrgeschwindigkeit
    // Hochschalten nur bei Haftung (nicht bei durchdrehenden Rädern)
    if (this.gear < n && ((this.rpm > e.shiftUp && this.drivenSlip < 0.3) || rpm > e.shiftUp)) {
      this.gear++; this.shiftTimer = p.shiftTime;
      return;
    }
    if (this.gear > 1) {
      const lowerRpm = rpm * p.gears[this.gear - 2] / p.gears[this.gear - 1];
      const braking = this.input.brake > 0.2;
      const threshold = braking ? e.shiftUp * 0.8 : e.shiftUp * 0.66;
      if (lowerRpm < threshold) {
        this.gear--; this.shiftTimer = p.shiftTime * 0.8;
      }
    }
  }

  addForceAt(f, point) {
    this.force.add(f);
    _iw.copy(point).sub(this.pos);
    _v3.crossVectors(_iw, f);
    this.torque.add(_v3);
  }

  bodyGroundContact(track) {
    const hx = this.bodyHalf.x * 0.95, hy = this.bodyHalf.y, hz = this.bodyHalf.z * 0.95;
    const oy = this.bodyOffsetY;
    this.scrape = 0;
    for (let i = 0; i < 8; i++) {
      const x = (i & 1) ? hx : -hx;
      const y = ((i & 2) ? hy : -hy) + oy;
      const z = (i & 4) ? hz : -hz;
      _cp.set(x, y, z).applyQuaternion(this.quat).add(this.pos);
      const gq = track.query(_cp.x, _cp.z, this.hint);
      const pen = gq.y - _cp.y;
      if (pen <= 0) continue;
      _n.set(gq.nx, gq.ny, gq.nz);
      _r.copy(_cp).sub(this.pos);
      _vc.crossVectors(this.angVel, _r).add(this.vel);
      const vn = _vc.dot(_n);
      const fn = Math.max(0, pen * 250000 - vn * 22000);
      _f.copy(_n).multiplyScalar(fn);
      // Reibung
      _v2.copy(_vc).addScaledVector(_n, -vn);
      const vt = _v2.length();
      if (vt > 0.01) _f.addScaledVector(_v2, -Math.min(fn * 0.7, vt * this.mass * 2) / vt);
      this.addForceAt(_f, _cp);
      this.scrape = Math.max(this.scrape, Math.min(1, vt / 20));
    }
  }

  integrate(dt) {
    // linear
    this.vel.addScaledVector(this.force, dt / this.mass);
    this.pos.addScaledVector(this.vel, dt);
    // rotatorisch (im lokalen System, inkl. Kreiselterm)
    _qi.copy(this.quat).invert();
    const tl = _v1.copy(this.torque).applyQuaternion(_qi);
    const wl = _v2.copy(this.angVel).applyQuaternion(_qi);
    const I = this.inertia;
    const Iw = _v3.set(wl.x * I.x, wl.y * I.y, wl.z * I.z);
    const gyro = _n.crossVectors(wl, Iw);
    wl.x += (tl.x - gyro.x) / I.x * dt;
    wl.y += (tl.y - gyro.y) / I.y * dt;
    wl.z += (tl.z - gyro.z) / I.z * dt;
    // leichte Dämpfung gegen numerisches Aufschaukeln
    wl.multiplyScalar(1 - 0.02 * dt);
    this.angVel.copy(wl).applyQuaternion(this.quat);
    // Quaternion
    const w = this.angVel;
    _q.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(this.quat);
    this.quat.x += _q.x; this.quat.y += _q.y; this.quat.z += _q.z; this.quat.w += _q.w;
    this.quat.normalize();
    // Sicherheitsnetz gegen NaN
    if (!Number.isFinite(this.pos.x) || !Number.isFinite(this.vel.x) || !Number.isFinite(this.quat.w)) {
      this.vel.set(0, 0, 0); this.angVel.set(0, 0, 0); this.quat.set(0, 0, 0, 1);
      this.pos.set(0, 5, 0);
      this.nanReset = true;
    }
  }

  /** Impuls an einem Weltpunkt (für Kollisionen). */
  applyImpulse(imp, point) {
    this.vel.addScaledVector(imp, 1 / this.mass);
    _r.copy(point).sub(this.pos);
    _v3.crossVectors(_r, imp);
    _qi.copy(this.quat).invert();
    _v3.applyQuaternion(_qi);
    _v3.set(_v3.x / this.inertia.x, _v3.y / this.inertia.y, _v3.z / this.inertia.z);
    _v3.applyQuaternion(this.quat);
    this.angVel.add(_v3);
  }

  /** Effektive inverse Masse an einem Punkt in Richtung n (für Impulsberechnung). */
  invMassAt(point, n) {
    _r.copy(point).sub(this.pos);
    _v1.crossVectors(_r, n);
    _qi.copy(this.quat).invert();
    _v1.applyQuaternion(_qi);
    _v2.set(_v1.x / this.inertia.x, _v1.y / this.inertia.y, _v1.z / this.inertia.z);
    _v2.applyQuaternion(this.quat);
    _v3.crossVectors(_v2, _r);
    return 1 / this.mass + _v3.dot(n);
  }

  pointVelocity(point, out) {
    _r.copy(point).sub(this.pos);
    return out.crossVectors(this.angVel, _r).add(this.vel);
  }
}
