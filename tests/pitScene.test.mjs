import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildPitScene } from '../public/js/ui/pitScene.js';

function withCanvas(run) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document'), canvases = [];
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    const calls = [], gradient = { addColorStop() {} };
    const ctx = { calls, createLinearGradient: () => gradient };
    for (const method of ['fillRect', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'ellipse', 'closePath', 'fill', 'fillText']) {
      ctx[method] = (...args) => { if (method === 'fillText') calls.push(args[0]); };
    }
    const c = { width: 0, height: 0, getContext: type => { assert.equal(type, '2d'); return ctx; } };
    canvases.push(c); return c;
  } };
  try { return run(canvases); }
  finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else delete globalThis.document;
  }
}

const distanceToSegment = (a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz;
  const t = len ? Math.max(0, Math.min(1, -(a.x * dx + a.z * dz) / len)) : 0;
  return Math.hypot(a.x + t * dx, a.z + t * dz);
};
function triangleDistance(a, b, c) {
  const cross = (p, q) => p.x * q.z - p.z * q.x;
  const signs = [cross(a, b), cross(b, c), cross(c, a)];
  const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  if (Math.abs(area) > 1e-8 && (signs.every(n => n >= 0) || signs.every(n => n <= 0))) return 0;
  return Math.min(distanceToSegment(a, b), distanceToSegment(b, c), distanceToSegment(c, a));
}

for (const options of [
  { simple: true, quality: 'potato' }, { simple: true, quality: 'ultra', night: false },
  { quality: 'low' }, { quality: 'medium' }, { quality: 'ultra', night: false },
  { quality: { details: false, shadows: 0 } }
]) test(`Boxengarage: Budget und freier Drehkreis ${JSON.stringify(options)}`, () => withCanvas(canvases => {
  const pit = buildPitScene(THREE, options);
  let triangles = 0, calls = 0, envTriangles = 0, envCalls = 0;
  pit.group.updateMatrixWorld(true);
  for (const root of [pit.group, pit.env]) root.traverse(o => {
    assert.ok(o.matrix.elements.every(Number.isFinite));
    if (!o.isMesh) return;
    assert.ok(!Array.isArray(o.material), 'Ein Aufruf je zusammengefasstem Werkstoff');
    const g = o.geometry, p = g.attributes.position;
    for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite), 'Endliche Geometrie');
    const n = (g.index?.count ?? p.count) / 3;
    if (root === pit.group) { calls++; triangles += n; }
    else { envCalls++; envTriangles += n; assert.ok(o.material.isMeshBasicMaterial); return; }
    if (options.simple) assert.ok(o.material.isMeshLambertMaterial || o.material.isMeshBasicMaterial);
    for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
      const points = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i + j) : i + j).applyMatrix4(o.matrixWorld));
      // Boden/Markierungen und Decke dürfen den Kreis in der Draufsicht überdecken.
      if (Math.max(...points.map(p => p.y)) <= .02 || Math.min(...points.map(p => p.y)) >= 2.6) continue;
      assert.ok(triangleDistance(...points) >= 3 - 1e-5, `Drehkreis durch ${o.name} blockiert`);
    }
  });
  assert.ok(calls + envCalls <= 45, `${calls + envCalls} Zeichenaufrufe`);
  assert.ok(triangles + envTriangles < (options.simple ? 12000 : 60000), `${triangles + envTriangles} Dreiecke`);
  assert.ok(canvases.every(c => c.width <= 1024 && c.height <= 1024));
  assert.ok(canvases.some(c => c.getContext('2d').calls.includes('GiG-RACE')));
  assert.equal(pit.lights.length, 3);
  for (const l of pit.lights) {
    assert.ok(Number.isFinite(l.intensity) && l.intensity <= 3);
    assert.ok([l.color.r, l.color.g, l.color.b].every(Number.isFinite));
    if (options.simple) assert.equal(l.castShadow, false);
  }
  const key = pit.lights[0];
  assert.equal(key.shadow.camera.right - key.shadow.camera.left, 6.5);
  assert.equal(key.shadow.mapSize.x <= 1024, true);
  console.log('Boxengarage', options.simple ? 'einfach' : 'Standard', triangles + envTriangles, 'Dreiecke,', calls + envCalls, 'Aufrufe inkl. PMREM-Szene');
  pit.dispose();
}));

test('Monitor läuft sekundenweise; Ressourcen und Schatten werden genau einmal freigegeben', () => withCanvas(canvases => {
  const pit = buildPitScene(THREE), resources = new Set(), counts = new Map();
  const parent = new THREE.Scene(); parent.add(pit.group, ...pit.lights);
  for (const root of [pit.group, pit.env]) root.traverse(o => {
    if (!o.isMesh) return;
    resources.add(o.geometry); resources.add(o.material);
    for (const value of Object.values(o.material)) if (value?.isTexture) resources.add(value);
  });
  for (const l of pit.lights) resources.add(l);
  // Simuliertes GPU-Schattenziel muss ebenfalls aufgeräumt werden.
  let shadowDisposed = 0;
  pit.lights[0].shadow.map = { dispose() { shadowDisposed++; } };
  for (const r of resources) r.addEventListener('dispose', () => counts.set(r, (counts.get(r) ?? 0) + 1));
  const monitor = canvases.find(c => c.getContext('2d').calls.includes('BOX 07  /  BEREIT'));
  const ctx = monitor.getContext('2d');
  pit.update(61.2, 1 / 60); assert.ok(ctx.calls.includes('BOXZEIT 01:01'));
  const count = ctx.calls.length;
  pit.update(61.9, .7); pit.update(NaN, .1); pit.update(Infinity, .1); pit.update(62, NaN);
  assert.equal(ctx.calls.length, count);
  const positions = pit.group.children.map(o => o.position.toArray());
  pit.update(62, .1); assert.deepEqual(pit.group.children.map(o => o.position.toArray()), positions);
  pit.dispose(); pit.dispose(); pit.update(100, 1);
  for (const r of resources) assert.equal(counts.get(r), 1, `${r.type ?? 'Ressource'} freigegeben`);
  assert.equal(shadowDisposed, 1);
  assert.equal(parent.children.length, 0);
  assert.equal(pit.group.children.length, 0); assert.equal(pit.env.children.length, 0);
  assert.ok(ctx.calls.every(s => !s.includes('NaN')));
}));
