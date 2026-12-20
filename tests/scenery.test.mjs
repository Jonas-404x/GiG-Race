import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { unpackPlace } from '../public/js/track/assets.js';
import { planScenery, createClearance } from '../public/js/track/sceneryPlan.js';
import { buildTrackScene } from '../public/js/track/trackMesh.js';
import { GFX_PRESETS } from '../public/js/settings.js';

// Kein DOM/GPU: Canvas zeichnet für diesen Geometrie- und Aufbauvertrag nicht.
const context = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (o, key) => o[key] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => context }) };

const load = (id) => {
  const assets = { place: unpackPlace(JSON.parse(fs.readFileSync(new URL(`../public/tracks/${id}.json`, import.meta.url)))) };
  for (const k of ['asphalt', 'grass', 'gravel', 'concrete', 'trees', 'sky']) assets[k] = new THREE.Texture();
  return assets;
};
/** Abstand eines Punkts zur Mitte des nächsten Streckenstücks, abzüglich Mauer. Vollsuche ohne das Raster des Platzierers. */
const room = (track, x, z) => {
  let best = Infinity;
  for (let i = 0; i < track.n; i++) {
    const p = track.p[i], q = track.p[(i + 1) % track.n], dx = q.x - p.x, dz = q.z - p.z;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - p.x - t * dx, z - p.z - t * dz) - Math.max(p.wallL, p.wallR, q.wallL, q.wallR));
  }
  return best;
};

for (const def of TRACKS) test(def.id + ': freie Strecke, gleicher Aufbau bei jedem Laden, kaputte Punkte', () => {
  const track = new Track(def), items = planScenery(track);
  assert.deepEqual(items, planScenery(track));
  for (const kind of ['bridgeSupport', 'light', 'board', 'marshal']) assert.ok(items.some(o => o.kind === kind), kind + ' fehlt');
  for (const o of items) assert.ok(room(track, o.x, o.z) > o.radius, `${def.id}: ${o.kind} steht in der Strecke`);
  assert.equal(createClearance(track)(track.p[10].x, track.p[10].z, 1), false);

  const assets = load(def.id), count = {};
  for (const [name, gfx] of Object.entries({ potato: GFX_PRESETS.potato, medium: GFX_PRESETS.medium })) {
    const scene = buildTrackScene(track, { timeOfDay: 'night', assets, gfx });
    let triangles = 0, meshes = 0;
    scene.group.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position;
      for (const n of pos.array) if (!Number.isFinite(n)) assert.fail(`${def.id}: ungültiger Punkt in ${o.name}`);
      meshes++; triangles += (g.index ? g.index.count : pos.count) / 3 * (o.count ?? 1);
    });
    count[name] = triangles;
    console.log(def.id, name, Math.round(triangles / 1000) + 'k Dreiecke', meshes + ' Meshes');
    scene.setStartLights(5); scene.update({ x: 0, y: 0, z: 0 }); scene.dispose();
  }
  assert.ok(count.medium < 900e3, 'Szene zu schwer');
  assert.ok(count.potato < count.medium * 0.5, 'Potato spart zu wenig');
});
