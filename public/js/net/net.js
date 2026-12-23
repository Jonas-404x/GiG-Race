/*
 * GiG-Race – Netzwerk-Client
 * WebSocket-Verbindung, Uhrabgleich mit dem Server, Lobby-Nachrichten,
 * kompakte Fahrzeugzustände und interpolierte Gegner (ohne Ruckeln).
 */
import * as THREE from 'three';

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.offset = 0;          // serverZeit - lokaleZeit
    this.rtt = 100;
    this.connected = false;
    this.id = null;
    this._pingTimer = null;
    this._samples = [];
  }

  connect() {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return this.ready;
    // Relativ zur Seite: läuft unter / und unter /race/ auf dem gemeinsamen GiG-Server
    const url = new URL('ws', location.href).href.replace(/^http/, 'ws');
    this.ws = new WebSocket(url);
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => { this.connected = true; this.ping(); this._pingTimer = setInterval(() => this.ping(), 2000); resolve(); };
      this.ws.onerror = () => reject(new Error('Verbindung zum Server fehlgeschlagen'));
    });
    this.ws.onclose = () => {
      this.connected = false;
      clearInterval(this._pingTimer);
      this.emit('close', {});
    };
    this.ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'pong') {
        const now = performance.now();
        const rtt = now - m.c;
        const off = m.s - (Date.now() - rtt / 2);
        this._samples.push({ rtt, off });
        if (this._samples.length > 10) this._samples.shift();
        // Messung mit kleinster Laufzeit ist am genauesten
        const best = this._samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        this.offset = best.off; this.rtt = best.rtt;
        return;
      }
      if (m.t === 'joined') { this.id = m.id; if (m.serverTime) this.offset = m.serverTime - Date.now(); }
      this.emit(m.t, m);
    };
    return this.ready;
  }

  ping() {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'ping', c: performance.now() }));
  }
  serverNow() { return Date.now() + this.offset; }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }
  emit(type, m) { const hs = this.handlers.get(type); if (hs) for (const h of [...hs]) h(m); }
  close() { if (this.ws) { this.ws.onclose = null; this.ws.close(); } this.ws = null; this.connected = false; clearInterval(this._pingTimer); }
}

/* ------------------------------------------------------------ Zustände packen */
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

export function packState(car, t) {
  const v = car.vehicle;
  const fl = (v.input.brake > 0.05 ? 1 : 0) | (car.inPit ? 2 : 0) | (car.finished ? 4 : 0) | (v.input.handbrake > 0 ? 8 : 0);
  return [
    car.eid, Math.round(t),
    r2(v.pos.x), r2(v.pos.y), r2(v.pos.z),
    r3(v.quat.x), r3(v.quat.y), r3(v.quat.z), r3(v.quat.w),
    r2(v.vel.x), r2(v.vel.y), r2(v.vel.z),
    r2(v.angVel.x), r2(v.angVel.y), r2(v.angVel.z),
    r2(v.wheels[0].steer), r2(v.wheels[2].angle), fl,
    Math.round(v.rpm), v.gear, car.lapsDone, r2(car.progress), r2(v.trackD), r2(v.speed), car.pitStops || 0
  ];
}

/* ------------------------------------------------------------ Entferntes Auto */
const _q1 = new THREE.Quaternion(), _ax = new THREE.Vector3();

export class RemoteBody {
  constructor(spec) {
    const p = spec.phys;
    this.mass = p.mass;
    this.inertia = new THREE.Vector3(
      p.mass * (p.height ** 2 + p.length ** 2) / 12 * 0.75,
      p.mass * (p.width ** 2 + p.length ** 2) / 12 * 0.8,
      p.mass * (p.width ** 2 + p.height ** 2) / 12 * 0.9);
    this.bodyHalf = new THREE.Vector3(p.width / 2, (p.height - 0.09) / 2, p.length / 2);
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3(); this.angVel = new THREE.Vector3();
    this.snaps = [];
    this.steer = 0; this.wheelAngle = 0; this.braking = false; this.rpm = 1000; this.gear = 1; this.speed = 0;
    this.lapsDone = 0; this.progress = 0; this.trackD = 0; this.flags = 0; this.pitStops = 0;
    this.lastRecv = 0;
    this.hasData = false;
  }

  push(a) {
    const s = {
      t: a[1], p: new THREE.Vector3(a[2], a[3], a[4]), q: new THREE.Quaternion(a[5], a[6], a[7], a[8]).normalize(),
      v: new THREE.Vector3(a[9], a[10], a[11]), w: new THREE.Vector3(a[12], a[13], a[14]),
      steer: a[15], wa: a[16], fl: a[17], rpm: a[18], gear: a[19], laps: a[20], prog: a[21], d: a[22], spd: a[23], pits: a[24] || 0
    };
    const arr = this.snaps;
    if (arr.length && s.t <= arr[arr.length - 1].t) return; // veraltet
    arr.push(s);
    if (arr.length > 30) arr.shift();
    this.lastRecv = performance.now();
    this.hasData = true;
  }

  /** Zustand zur Serverzeit t interpolieren (Hermite mit Geschwindigkeiten). */
  sample(t) {
    const arr = this.snaps;
    if (!arr.length) return;
    let a = null, b = null;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i].t <= t) { a = arr[i]; b = arr[i + 1] || null; break; }
    }
    if (!a) { a = arr[0]; b = null; t = a.t; }
    if (b) {
      const dt = (b.t - a.t) / 1000;
      const u = (t - a.t) / (b.t - a.t);
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      this.pos.set(
        h00 * a.p.x + h10 * dt * a.v.x + h01 * b.p.x + h11 * dt * b.v.x,
        h00 * a.p.y + h10 * dt * a.v.y + h01 * b.p.y + h11 * dt * b.v.y,
        h00 * a.p.z + h10 * dt * a.v.z + h01 * b.p.z + h11 * dt * b.v.z);
      this.quat.copy(a.q).slerp(b.q, u);
      this.vel.copy(a.v).lerp(b.v, u);
      this.angVel.copy(a.w).lerp(b.w, u);
      this.steer = a.steer + (b.steer - a.steer) * u;
      let dw = b.wa - a.wa; if (dw < -Math.PI) dw += Math.PI * 2; if (dw > Math.PI) dw -= Math.PI * 2;
      this.wheelAngle = a.wa + dw * u;
      this.speed = a.spd + (b.spd - a.spd) * u;
      this.progress = a.prog + (b.prog - a.prog) * u;
      this.trackD = a.d + (b.d - a.d) * u;
    } else {
      // Extrapolation (max. 0,35 s), danach einfrieren
      const ex = Math.min(0.35, Math.max(0, (t - a.t) / 1000));
      this.pos.copy(a.p).addScaledVector(a.v, ex);
      const wl = a.w.length();
      if (wl > 1e-4) { _q1.setFromAxisAngle(_ax.set(a.w.x / wl, a.w.y / wl, a.w.z / wl), wl * ex); this.quat.copy(_q1).multiply(a.q); }
      else this.quat.copy(a.q);
      this.vel.copy(a.v); this.angVel.copy(a.w);
      this.steer = a.steer; this.wheelAngle = a.wa + (a.spd / 0.35) * ex; this.speed = a.spd;
      this.progress = a.prog + a.spd * ex; this.trackD = a.d;
    }
    const last = arr[arr.length - 1];
    this.braking = !!(last.fl & 1); this.flags = last.fl; this.rpm = last.rpm; this.gear = last.gear;
    this.lapsDone = last.laps; this.pitStops = last.pits;
  }
}
