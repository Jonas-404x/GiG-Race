/*
 * GiG-Race – Reifenspuren und Qualm.
 * Spuren entstehen, sobald ein Rad über seinen Haftungshöhepunkt rutscht (blockiert, durchdreht oder quer schiebt).
 * Ringspeicher: die ältesten Spuren verschwinden zuerst.
 */
import * as THREE from 'three';

const STEP = 0.35;      // Abstand der Stützpunkte in m
const PUFFS = 160;

/** Echtes Rutschen: getrennte Einsatz- und Abfallschwellen, weicher Pegel. */
export function tireEffects(w, state, dt = 1 / 60) {
  const hard = w.contact && [0, 1, 4].includes(w.surface) && w.load > 100 && w.slipSpeed > 1.8;
  const sliding = hard && w.rho > (state.sliding ? 1.25 : 1.45);
  state.sliding = sliding;
  const target = sliding ? Math.min(1, Math.max(0, (w.rho - 1.25) / 1.5)) * Math.min(1, w.load / 3000) : 0;
  state.level = (state.level || 0) + (target - (state.level || 0)) * (1 - Math.exp(-dt / (sliding ? .06 : .04)));
  if (!sliding && state.level < .005) state.level = 0;
  return { marks: state.level > .04 ? state.level : 0, squeal: state.level > .01 ? state.level : 0 };
}

export class TireFx {
  constructor(scene, { marks = 6000, smoke = true, night = false } = {}) {
    this.scene = scene; this.max = marks; this.head = 0; this.state = new Map();
    const geo = this.geo = new THREE.BufferGeometry(), idx = new Uint32Array(marks * 6);
    for (let i = 0; i < marks; i++) idx.set([0, 1, 2, 1, 3, 2].map(k => k + i * 4), i * 6);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.pos = new THREE.BufferAttribute(new Float32Array(marks * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(marks * 16), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos); geo.setAttribute('color', this.col);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    if (smoke) this.buildSmoke(night);
  }

  buildSmoke(night) {
    const g = new THREE.BufferGeometry();
    this.sp = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3); this.sa = new THREE.BufferAttribute(new Float32Array(PUFFS * 2), 2);
    g.setAttribute('position', this.sp); g.setAttribute('look', this.sa);
    this.puffs = Array.from({ length: PUFFS }, () => ({ t: 9, life: 1, x: 0, y: 0, z: 0, vx: 0, vz: 0, a: 0 }));
    this.next = 0;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tint: { value: new THREE.Color(night ? 0x3a3f4a : 0xc9ccd0) }, px: { value: 700 } },
      vertexShader: 'attribute vec2 look; varying float vA; uniform float px; void main(){ vA = look.y; vec4 p = modelViewMatrix * vec4(position,1.); vec4 q = p; q.z = min(-.3, q.z + look.x * .6); gl_Position = projectionMatrix * p; gl_Position.z = (projectionMatrix * q).z / (projectionMatrix * q).w * gl_Position.w; gl_PointSize = min(420., look.x * px / max(.5, -p.z)); }',
      fragmentShader: 'uniform vec3 tint; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = vA * pow(max(0., 1. - d), 1.6); if (a < .004) discard; gl_FragColor = vec4(tint, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
    });
    this.smoke = new THREE.Points(g, m); this.smoke.frustumCulled = false; this.smoke.renderOrder = 4;
    this.scene.add(this.smoke);
  }

  /** Einmal pro Bild je Auto mit Physik */
  track(car) {
    const v = car.vehicle;
    let st = this.state.get(car);
    if (!st) this.state.set(car, st = v.wheels.map(() => ({ on: false, x: 0, y: 0, z: 0, l: null, a: 0 })));
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i], s = st[i], p = w.contactPoint;
      const force = tireEffects(w, s).marks;
      if (force < 0.04) { s.on = false; continue; }
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz);
      if (!s.on || d > 6) { Object.assign(s, { on: true, x: p.x, y: p.y, z: p.z, l: null, a: force }); continue; }
      if (d < STEP) continue;
      const half = w.front ? 0.12 : 0.145, nx = dz / d * half, nz = -dx / d * half, y = p.y + 0.012;
      const now = [p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz];
      const was = s.l || [s.x + nx, s.y + 0.012, s.z + nz, s.x - nx, s.y + 0.012, s.z - nz];
      const k = this.head; this.head = (k + 1) % this.max;
      this.pos.array.set(was, k * 12); this.pos.array.set(now, k * 12 + 6);
      const a0 = s.a * 0.75, a1 = force * 0.75;
      this.col.array.set([0.008, 0.008, 0.009, a0, 0.008, 0.008, 0.009, a0, 0.008, 0.008, 0.009, a1, 0.008, 0.008, 0.009, a1], k * 16);
      this.pos.addUpdateRange(k * 12, 12); this.col.addUpdateRange(k * 16, 16);
      this.pos.needsUpdate = this.col.needsUpdate = true;
      Object.assign(s, { x: p.x, y: p.y, z: p.z, l: now, a: force });
      if (this.smoke && force > 0.35 && w.slipSpeed > 5) {
        const q = this.puffs[this.next]; this.next = (this.next + 1) % PUFFS;
        Object.assign(q, { t: 0, life: 0.9 + Math.random() * 0.7, x: p.x, y: p.y + 0.3, z: p.z, vx: v.vel.x * 0.12 + Math.random() - 0.5, vz: v.vel.z * 0.12 + Math.random() - 0.5, a: Math.min(0.2, force * 0.2) });
      }
    }
  }

  update(dt, pixels) {
    if (!this.smoke) return;
    this.smoke.material.uniforms.px.value = pixels;
    this.puffs.forEach((q, i) => {
      q.t += dt;
      const k = q.t / q.life;
      if (k >= 1) { this.sa.setXY(i, 0, 0); return; }
      q.x += q.vx * dt; q.z += q.vz * dt; q.y += dt * 0.7;
      this.sp.setXYZ(i, q.x, q.y, q.z); this.sa.setXY(i, 0.6 + k * 2.6, q.a * Math.min(1, k * 8) * (1 - k));
    });
    this.sp.needsUpdate = this.sa.needsUpdate = true;
  }
  /** Nach dem Zeichnen: nur geänderte Teile wurden hochgeladen, Liste leeren */
  drawn() { this.pos.clearUpdateRanges(); this.col.clearUpdateRanges(); }

  dispose() {
    for (const m of [this.mesh, this.smoke]) if (m) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
  }
}
