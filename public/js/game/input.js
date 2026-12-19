/*
 * GiG-Race – Eingabe: Tastatur (zwei Belegungen für Splitscreen) und Gamepads.
 * Liefert pro Spieler geglättete Werte: throttle, brake, steer, handbrake + Ereignisse (Schalten, Kamera, Reset).
 */

import * as THREE from 'three';

const _q = new THREE.Quaternion(), _l = new THREE.Vector3();

export const KEYMAPS = {
  // Einzelspieler: beide Belegungen gleichzeitig
  solo: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    hand: ['Space'], shiftUp: ['KeyE', 'ShiftLeft'], shiftDown: ['KeyQ', 'ControlLeft'], cam: ['KeyC'], reset: ['KeyR'], look: ['KeyX']
  },
  p1: {
    up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    hand: ['Space'], shiftUp: ['KeyE'], shiftDown: ['KeyQ'], cam: ['KeyC'], reset: ['KeyR'], look: ['KeyX']
  },
  p2: {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    hand: ['ShiftRight', 'Numpad0'], shiftUp: ['Period', 'Numpad3'], shiftDown: ['Comma', 'Numpad1'], cam: ['KeyM', 'Numpad5'], reset: ['Backspace', 'Numpad9'], look: ['Minus', 'Numpad2']
  }
};

const down = new Set();
const pressed = new Set();
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace'].includes(e.code) && document.body.classList.contains('in-race')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { down.delete(e.code); });
  window.addEventListener('blur', () => { down.clear(); });
}

export class PlayerInput {
  /**
   * map: 'solo' | 'p1' | 'p2'; gamepadIndex: Index des Gamepads oder -1 (= erstes freies im Solo-Modus)
   */
  constructor(map = 'solo', gamepadIndex = -1, settings = {}) {
    listen();
    this.map = KEYMAPS[map];
    this.gamepadIndex = gamepadIndex;
    // Verweis behalten: Änderungen im Einstellungsmenü wirken sofort (auch mitten im Rennen)
    for (const [k, v] of Object.entries({ steerAssist: 0.5, steerSpeed: 1, steerSens: 1, throttleRamp: 1, padDeadzone: 0.08, padCurve: 1.4, vibration: true })) if (settings[k] === undefined) settings[k] = v;
    if (settings.steerAssist === true) settings.steerAssist = 0.5; else if (settings.steerAssist === false) settings.steerAssist = 0;
    this.settings = settings;
    this.throttle = 0; this.brake = 0; this.steer = 0; this.handbrake = 0; this.hold = 0;
    this.events = { shiftUp: false, shiftDown: false, cam: false, reset: false };
    this.look = false;
    this.usingPad = false;
    this._padPrev = {};
  }

  key(name) { return this.map[name].some(c => down.has(c)); }
  hit(name) { return this.map[name].some(c => pressed.has(c)); }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (this.gamepadIndex >= 0) return pads[this.gamepadIndex] || null;
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /**
   * dt in s, speed (m/s) für geschwindigkeitsabhängige Lenkung,
   * assistInfo.vehicle optional für die Lenkhilfe (Nachlauf: Räder richten sich nach der Fahrtrichtung aus).
   */
  update(dt, speed = 0, assistInfo = null) {
    const ev = this.events;
    ev.shiftUp = this.hit('shiftUp'); ev.shiftDown = this.hit('shiftDown');
    ev.cam = this.hit('cam'); ev.reset = this.hit('reset');
    this.look = this.key('look');

    let kThrottle = this.key('up') ? 1 : 0;
    let kBrake = this.key('down') ? 1 : 0;
    let kSteer = (this.key('right') ? 1 : 0) - (this.key('left') ? 1 : 0);
    let kHand = this.key('hand') ? 1 : 0;

    // Gamepad (Standard-Layout): RT Gas, LT Bremse, linker Stick lenken, A Handbremse, RB/LB schalten, Y Kamera, Select Reset
    const p = this.pad();
    let padSteer = 0, padThr = 0, padBrk = 0, padHand = 0, padActive = false;
    if (p) {
      const ax = p.axes[0] || 0;
      const dz = this.settings.padDeadzone;
      padSteer = Math.abs(ax) < dz ? 0 : Math.sign(ax) * Math.pow((Math.abs(ax) - dz) / (1 - dz), this.settings.padCurve);
      const bt = (i) => (p.buttons[i] ? (p.buttons[i].value ?? (p.buttons[i].pressed ? 1 : 0)) : 0);
      padThr = bt(7); padBrk = bt(6); padHand = bt(0) > 0.5 ? 1 : 0;
      const edge = (i) => { const v = bt(i) > 0.5; const was = this._padPrev[i]; this._padPrev[i] = v; return v && !was; };
      if (edge(5)) ev.shiftUp = true;
      if (edge(4)) ev.shiftDown = true;
      if (edge(3)) ev.cam = true;
      if (edge(8)) ev.reset = true;
      if (bt(2) > 0.5) this.look = true;
      padActive = Math.abs(padSteer) > 0.02 || padThr > 0.02 || padBrk > 0.02;
      if (padActive) this.usingPad = true;
    }
    if (kThrottle || kBrake || kSteer || kHand) this.usingPad = false;

    // Pedale: Tastatur mit Rampen (weicher), Gamepad direkt
    const ramp = this.settings.throttleRamp, rampUp = 6.5 * ramp, rampDown = 9 * ramp;
    const targetThr = Math.max(kThrottle, padThr), targetBrk = Math.max(kBrake, padBrk);
    if (this.usingPad) { this.throttle = targetThr; this.brake = targetBrk; }
    else {
      this.throttle += Math.sign(targetThr - this.throttle) * Math.min(Math.abs(targetThr - this.throttle), (targetThr > this.throttle ? rampUp : rampDown) * dt);
      this.brake += Math.sign(targetBrk - this.brake) * Math.min(Math.abs(targetBrk - this.brake), (targetBrk > this.brake ? 7 : 10) * ramp * dt);
    }
    this.handbrake = Math.max(kHand, padHand);

    // Lenkung
    const v = Math.abs(speed);
    const help = Math.min(1, 2 * (+this.settings.steerAssist || 0)) * (assistInfo?.vehicle ? Math.min(1, Math.max(0, (v - 5) / 6)) : 0);
    const want = this.usingPad ? Math.max(-1, Math.min(1, padSteer * this.settings.steerSens)) : kSteer;
    // Tastendruck wird zur weichen Lenkbewegung, zurück und in die Gegenrichtung geht es schneller
    const held = this.usingPad ? 14 : (want === 0 || want * this.hold < 0 ? 6.5 : 4) * this.settings.steerSpeed;
    this.hold += Math.sign(want - this.hold) * Math.min(Math.abs(want - this.hold), held * dt);
    const before = this.steer;
    if (this.usingPad && Math.abs(padSteer) > 0) {
      // Analog: Lenkbereich bei hoher Geschwindigkeit leicht reduzieren
      const lim = 1 / (1 + v * v / 2600);
      const target = Math.max(-1, Math.min(1, padSteer * Math.max(0.35, lim) * this.settings.steerSens));
      this.steer += (target - this.steer) * Math.min(1, dt * 18);
    } else {
      // Tastatur: Lenkgeschwindigkeit + Lenkwinkel geschwindigkeitsabhängig begrenzt
      const lim = Math.min(1, Math.max(0.16, 1 / (1 + v * v / 900)) * this.settings.steerSens);
      let target = kSteer * lim;
      // Lenkhilfe: beim Ausbrechen automatisch leicht gegenlenken
      const sa = +this.settings.steerAssist || 0;
      if (sa > 0 && assistInfo && v > 6 && kSteer === 0) {
        target += Math.max(-0.5, Math.min(0.5, assistInfo.slipAngle * 2.2 * sa * 2));
      }
      const rate = (kSteer !== 0 && Math.sign(kSteer) !== Math.sign(this.steer) ? 6.5 : 3.2) * this.settings.steerSpeed;
      const diff = target - this.steer;
      this.steer += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt * (kSteer === 0 ? 1.6 : 1));
    }
    if (help > 0) {
      /* Wie der Nachlauf am echten Auto: ohne Lenkbefehl zeigen die Räder dorthin, wohin die Vorderachse rollt (fängt das Heck ab).
         Mit Lenkbefehl kommt höchstens der Schräglauf dazu, bei dem der Reifen am meisten Seitenkraft aufbaut. */
      const car = assistInfo.vehicle, p = car.spec.phys;
      _q.copy(car.quat).invert(); _l.copy(car.vel).applyQuaternion(_q);
      const roll = Math.atan2(_l.x + car.angVel.y * car.axleF, Math.max(3, Math.abs(_l.z)));
      const sens = this.usingPad ? 1 : 0.85 + 0.15 * this.settings.steerSens;
      const angle = -roll + this.hold * p.tire.peakAngle * 0.95 * sens;
      const goal = Math.max(-1, Math.min(1, angle / p.maxSteer)), diff = goal - before;
      const soft = before + Math.sign(diff) * Math.min(Math.abs(diff), 5 * dt);
      this.steer += (soft - this.steer) * help;
    }
    this.steer = Math.max(-1, Math.min(1, this.steer));
  }

  vibrate(strength, ms = 120) {
    const p = this.pad();
    if (p && p.vibrationActuator && strength > 0.05 && this.settings.vibration) {
      p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => {});
    }
  }
}

/** Am Ende jedes Frames aufrufen, damit "gedrückt"-Ereignisse nur einmal zählen. */
export function endInputFrame() { pressed.clear(); }
export function isDown(code) { return down.has(code); }
export function wasPressed(code) { return pressed.has(code); }
