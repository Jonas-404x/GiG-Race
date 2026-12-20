import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Track } from '../public/js/track/track.js';
import { TRACKS } from '../public/js/track/trackData.js';
import { unpackPlace } from '../public/js/track/assets.js';
import { planScenery, createClearance } from '../public/js/track/sceneryPlan.js';
import { buildTrackScene } from '../public/js/track/trackMesh.js';
import { planSurroundings } from '../public/js/track/surroundings.js';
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
// Referenz vor der Umgebungsüberarbeitung: [Dreiecke, Meshes].
const baseline = {
  nuerburgring: { potato: [166140, 296], medium: [412857, 332] },
  spa: { potato: [210292, 351], medium: [556302, 416] },
  monza: { potato: [179526, 263], medium: [454923, 283] },
  hockenheim: { potato: [148088, 273], medium: [374608, 315] },
  spielberg: { potato: [137078, 209], medium: [333482, 261] },
  silverstone: { potato: [179390, 234], medium: [446210, 288] },
  zandvoort: { potato: [142365, 215], medium: [352094, 241] },
  brandshatch: { potato: [129306, 198], medium: [313340, 238] }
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
  const surroundings = planSurroundings(track, assets.place, GFX_PRESETS.medium);
  assert.deepEqual(surroundings, planSurroundings(track, assets.place, GFX_PRESETS.medium));
  const added = [...surroundings.trees.filter(t => t.radius), ...surroundings.grass];
  const safe = createClearance(track);
  for (const o of added) {
    assert.ok(safe(o.x, o.z, o.radius), 'Bewuchs im Auslauf');
    const projection = track.project(o.x, o.z, { seg: -1 }, {});
    assert.ok(!track.isInPitLane(projection.s, projection.d), 'Bewuchs in der Boxengasse');
  }
  // Stichprobe zusätzlich unabhängig vom Raster und vom Platzierer prüfen.
  for (let i = 0; i < added.length; i += Math.max(1, Math.floor(added.length / 24))) {
    const o = added[i]; assert.ok(room(track, o.x, o.z) > o.radius);
  }
  const potatoPlan = planSurroundings(track, assets.place, GFX_PRESETS.potato);
  assert.equal(potatoPlan.grass.length, 0);
  assert.ok(potatoPlan.trees.every(t => !t.radius));
  for (const [name, gfx] of Object.entries({ potato: GFX_PRESETS.potato, medium: GFX_PRESETS.medium })) {
    const scene = buildTrackScene(track, { timeOfDay: 'night', assets, gfx });
    let triangles = 0, meshes = 0;
    scene.group.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, pos = g.attributes.position;
      for (const n of pos.array) if (!Number.isFinite(n)) assert.fail(`${def.id}: ungültiger Punkt in ${o.name}`);
      for (const n of g.attributes.normal.array) assert.ok(Number.isFinite(n), 'Ungültige Normale');
      meshes++; triangles += (g.index ? g.index.count : pos.count) / 3 * (o.count ?? 1);
    });
    count[name] = triangles;
    const [beforeTriangles, beforeMeshes] = baseline[def.id][name];
    assert.ok(triangles <= beforeTriangles * (name === 'potato' ? 1 : 1.25), `${def.id}: Dreieckbudget ${name}`);
    assert.ok(meshes <= beforeMeshes + (name === 'potato' ? 0 : 40), `${def.id}: Meshbudget ${name}`);
    console.log(def.id, name, triangles + ' Dreiecke', meshes + ' Meshes');
    scene.setStartLights(5); scene.update({ x: 0, y: 0, z: 0 }); scene.dispose();
  }
  assert.ok(count.medium < 900e3, 'Szene zu schwer');
  assert.ok(count.potato < count.medium * 0.5, 'Potato spart zu wenig');
});

test('Tageszeiten behalten Geometrie, Materialfarben und endliche Lichtwerte', () => {
  const track = new Track(TRACKS[0]), assets = load(TRACKS[0].id), signatures = [];
  for (const timeOfDay of ['day', 'evening', 'night']) {
    const scene = buildTrackScene(track, { timeOfDay, assets, gfx: GFX_PRESETS.medium });
    const signature = [];
    scene.group.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material;
      assert.ok([m.color.r, m.color.g, m.color.b].every(Number.isFinite));
      signature.push([o.name, o.geometry.attributes.position.count, o.count ?? 1]);
    });
    assert.ok(Number.isFinite(scene.exposure) && scene.sun.intensity > 0);
    signatures.push(signature); scene.dispose();
  }
  assert.deepEqual(signatures[0], signatures[1]);
  assert.deepEqual(signatures[1], signatures[2]);
});
