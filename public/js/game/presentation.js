/** Darstellung bleibt einen Physikschritt zurück; Physik und Netz bleiben unverändert. */
export class RenderPose {
  constructor(v) {
    this.previous = { pos: v.pos.clone(), quat: v.quat.clone(), wheels: v.wheels.map(w => ({ ...w })) };
    this.body = Object.assign(Object.create(v), { pos: v.pos.clone(), quat: v.quat.clone(), wheels: v.wheels.map(w => ({ ...w })) });
  }
  capture(v) {
    this.previous.pos.copy(v.pos); this.previous.quat.copy(v.quat);
    v.wheels.forEach((w, i) => Object.assign(this.previous.wheels[i], w));
  }
  sample(v, alpha) {
    if (this.previous.pos.distanceToSquared(v.pos) > 25) this.capture(v);
    const b = this.body, p = this.previous;
    b.pos.lerpVectors(p.pos, v.pos, alpha); b.quat.slerpQuaternions(p.quat, v.quat, alpha);
    v.wheels.forEach((w, i) => {
      const out = b.wheels[i], old = p.wheels[i]; Object.assign(out, w);
      for (const k of ['comp', 'steer']) out[k] = old[k] + (w[k] - old[k]) * alpha;
      const da = Math.atan2(Math.sin(w.angle - old.angle), Math.cos(w.angle - old.angle));
      out.angle = old.angle + da * alpha;
    });
    return b;
  }
}

export function pauseScale(scale, paused, dt) {
  const target = paused ? 0 : 1, step = dt / .15;
  const next = scale < target ? Math.min(target, scale + step) : Math.max(target, scale - step);
  return Math.abs(next - target) < 1e-9 ? target : next;
}

/** Benötigte Verzögerung bis zum Punkt, mit kurzer Reaktionsreserve. */
export function brakingDemand(speed, limit, ahead) {
  return Math.max(0, (speed * speed - limit * limit) / (2 * Math.max(4, ahead - speed * .3)));
}

/** Normale Bremsung mit Haftung und Abtrieb; Luftwiderstand hilft mit. */
export function normalBraking(spec, speed, wear = 0) {
  const p = spec.phys, aero = .5 * 1.225 * p.aero.clA * speed * speed / p.mass;
  const load = p.mass * (9.81 + aero) / 4;
  const sensitivity = Math.max(.6, Math.min(1.15, 1 - p.tire.loadSens * (load / p.tire.refLoad - 1)));
  return .85 * p.tire.mu * sensitivity * (1 - .14 * wear) * (9.81 + aero) + .5 * 1.225 * p.aero.cdA * speed * speed / p.mass;
}

export function lineAcceleration(spec, speed) {
  const p = spec.phys;
  return Math.max(0, Math.min(5, p.peakPower * .85 / (p.mass * Math.max(10, speed)) - .5 * 1.225 * p.aero.cdA * speed * speed / p.mass));
}

/** 0 grün, 1 gelb, 2 rot; dieselbe Vorhersage steht im Shader. */
export function lineSignal(speed, limit, ahead, accel = 0, topSpeed = Infinity) {
  const predicted = Math.min(topSpeed, Math.sqrt(Math.max(0, speed * speed + 2 * accel * Math.max(0, ahead))));
  const ratio = predicted / Math.max(1, limit);
  return ratio <= 1 ? 0 : ratio <= 1.05 ? 1 : 2;
}

export function lineVisibility(spec, speed, wear = 0) {
  let distance = 0;
  const step = speed / 32;
  for (let i = 0; i < 32; i++) {
    const v = (i + .5) * step;
    distance += v * step / normalBraking(spec, v, wear);
  }
  return Math.max(230, distance + speed * 1.8);
}
