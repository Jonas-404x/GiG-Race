/*
 * Fahrverhalten mit Tastatur-Eingaben (0/1) auf ebener Fläche: Bricht das Auto ohne Vorwarnung aus?
 * Aufruf: node tests/handling.mjs
 */
globalThis.window = { addEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
const { Vehicle } = await import('../public/js/physics/vehicle.js');
const { PlayerInput } = await import('../public/js/game/input.js');
const { CARS } = await import('../public/js/cars/specs.js');
const { DEFAULT_SETTINGS } = await import('../public/js/settings.js');

const flat = { query: () => ({ s: 0, d: 0, y: 0, nx: 0, ny: 1, nz: 0, surface: 0, inPit: false }) };
const DT = 1 / 240;
const CASES = {
  // [Tempo km/h, Dauer s, Tasten(t) → gas, bremse, lenkung]
  'Vollbremsung gerade': [220, 3.5, () => [0, 1, 0]],
  'Bremsen + einlenken': [180, 2.5, t => [0, 1, t > 0.4 ? 1 : 0]],
  'Einlenken, Gas weg': [140, 3, t => [t < 0.8 ? 1 : 0, 0, 1]],
  'Vollgas aus 60er-Kurve': [60, 3, () => [1, 0, 1]],
  'Vollgas aus 110er-Kurve': [110, 3, () => [1, 0, 1]],
  'Spurwechsel': [160, 3, t => [0.5, 0, t < 0.5 ? 1 : t < 1.1 ? -1 : 0]]
};
let bad = 0;
for (const spec of CARS) {
  console.log('\n' + spec.short);
  for (const [name, [kmh, dur, keys]] of Object.entries(CASES)) {
    const v = new Vehicle(spec), a = structuredClone(DEFAULT_SETTINGS.assists);
    v.reset(0, 0, 0, flat); v.assists = a; v.autoShift = true;
    const v0 = kmh / 3.6; v.vel.z = v0; v._prevVel.copy(v.vel);
    for (const w of v.wheels) w.omega = v0 / w.radius;
    const g = spec.phys.gears; v.gear = 1;
    while (v.gear < g.length && v0 / spec.phys.wheelRadiusR * v.gearRatio() * 9.55 > spec.phys.engine.shiftUp * 0.9) v.gear++;
    const inp = new PlayerInput('solo', -1, a); let k = [0, 0, 0];
    inp.key = n => n === 'up' ? k[0] > 0 : n === 'down' ? k[1] > 0 : n === 'right' ? k[2] > 0 : n === 'left' ? k[2] < 0 : false;
    let maxBeta = 0, maxG = 0, stopD = 0, yaw = 0;
    for (let t = 0; t < dur; t += DT * 4) {
      k = keys(t);
      const q = v.quat.clone().invert(), l = v.vel.clone().applyQuaternion(q);
      const slip = Math.abs(l.z) > 3 ? Math.atan2(l.x, Math.abs(l.z)) : 0;
      inp.update(DT * 4, v.speed, { slipAngle: -slip, yawRate: -v.angVel.y, vehicle: v });
      v.input.throttle = inp.throttle; v.input.brake = inp.brake; v.input.steer = -inp.steer;
      for (let i = 0; i < 4; i++) v.step(DT, flat);
      if (v.speed > 8) maxBeta = Math.max(maxBeta, Math.abs(slip) * 57.3);
      if (t > 0.3 && v.speed > 8) maxG = Math.max(maxG, Math.hypot(v.localG.x, v.localG.z));
      yaw += v.angVel.y * DT * 4;
    }
    const out = maxBeta > 14; if (out) bad++;
    console.log(`  ${name.padEnd(24)} Schwimmwinkel ${maxBeta.toFixed(1).padStart(5)}°  max ${maxG.toFixed(2)} g  Ende ${(v.speed * 3.6).toFixed(0).padStart(4)} km/h  Drehung ${(yaw * 57.3).toFixed(0).padStart(4)}°${out ? '  <-- bricht aus' : ''}`);
  }
}
console.log(bad ? `\n${bad} Fälle brechen aus` : '\nalles beherrschbar');
process.exit(bad ? 1 : 0);
