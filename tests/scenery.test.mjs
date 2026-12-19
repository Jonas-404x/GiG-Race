import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { planScenery, createClearance } from '../public/js/track/sceneryPlan.js';
import { buildTrackScene } from '../public/js/track/trackMesh.js';
import { simplifyMaterials } from '../public/js/gfxUtil.js';

// Kein DOM/GPU: Canvas zeichnet für diesen Geometrie- und Aufbauvertrag nicht.
const context = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (o, key) => o[key] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => context }) };

for (const def of TRACKS) test(def.id + ': globale Freihaltung, Determinismus und Szenenvertrag', () => {
  const track = new Track(def), items = planScenery(track);
  assert.deepEqual(items, planScenery(track));
  for (const kind of ['garage', 'stand', 'tree', 'board', 'tires', 'mountain', 'bridgeSupport']) {
    assert.ok(items.some(o => o.kind === kind), kind + ' fehlt');
  }
  // Unabhängige Vollsuche über ALLE Segmente, ohne das Raster des Platzierers.
  for (const o of items) {
    for (let i = 0; i < track.n; i++) {
      const p = track.p[i], q = track.p[(i + 1) % track.n], dx = q.x - p.x, dz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((o.x - p.x) * dx + (o.z - p.z) * dz) / (dx * dx + dz * dz)));
      const distance = Math.hypot(o.x - p.x - t * dx, o.z - p.z - t * dz);
      const wall = Math.max(p.wallL, p.wallR, q.wallL, q.wallR);
      assert.ok(distance > wall + o.radius, `${def.id}: ${o.kind} bei Segment ${i}`);
    }
  }
  const safe = createClearance(track), p = track.p[10];
  assert.equal(safe(p.x, p.z, 1), false);
  assert.equal(planScenery(track, { details: false, trees: 0 }).length, 2);
  for (const simple of [false, true]) {
    const start = performance.now();
    const scene = buildTrackScene(track, { timeOfDay: 'night', gfx: { details: !simple, trees: simple ? 0 : 1, terrain: simple ? 18 : 9, shadows: 0, simpleMaterials: simple } });
    const buildMs = performance.now() - start;
    let meshes = 0;
    scene.group.traverse(o => {
      if (!o.isMesh) return;
      meshes++;
      const pos = o.geometry.attributes.position;
      if (pos) for (const n of pos.array) assert.ok(Number.isFinite(n));
      if (o.isInstancedMesh) assert.ok(o.boundingSphere && Number.isFinite(o.boundingSphere.radius));
    });
    console.log(def.id, simple ? 'extrem' : 'ausgewogen', Math.round(buildMs) + ' ms Aufbau', meshes + ' Meshes');
    if (simple) simplifyMaterials(scene.group);
    assert.equal(scene.group.userData.scenery.length, simple ? 2 : items.length);
    scene.setStartLights(5); scene.update({ x: 0, y: 0, z: 0 }); scene.dispose();
  }
});
