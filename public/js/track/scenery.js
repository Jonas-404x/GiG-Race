import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { planScenery } from './sceneryPlan.js';
import { signMaterial } from './textures.js';

// Alle Baukörper teilen ein Material; räumliche Blöcke bleiben einzeln ausblendbar.
export function buildScenery(track, group, gfx, terrainH, night) {
  const plan = planScenery(track, gfx), buckets = new Map();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.06 });
  const signs = gfx.details ? signMaterial(night) : null;
  const glow = gfx.details ? new THREE.MeshBasicMaterial({ color: night ? 0xffedb5 : 0xe7e6dc }) : null;
  const tint = new THREE.Color();
  const block = o => Math.floor(o.x / 1200) + ':' + Math.floor(o.z / 1200);
  const queue = (geo, mat, o) => {
    const key = block(o) + ':' + mat.id;
    if (!buckets.has(key)) buckets.set(key, { mat, geos: [] });
    buckets.get(key).geos.push(geo);
  };
  const part = (o, geo, color, x = 0, y = 0, z = 0, mat = material) => {
    geo.translate(x, y, z); geo.rotateY(o.heading); geo.translate(o.x, o.y, o.z);
    if (mat === material) {
      tint.set(color);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) { colors[i] = tint.r; colors[i + 1] = tint.g; colors[i + 2] = tint.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    queue(geo, mat, o);
  };
  const box = (o, w, h, d, x, y, z, color) => part(o, new THREE.BoxGeometry(w, h, d), color, x, y, z);
  const sign = (o, label, w, h, x, y, z) => {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + label % 2) / 2, (uv.getY(i) + 3 - Math.floor(label / 2)) / 4);
    part(o, g, 0xffffff, x, y, z, signs);
  };
  for (const o of plan) {
    o.y = terrainH(o.x, o.z).y;
    switch (o.kind) {
      case 'bridgeSupport': box(o, 0.8, 9, 0.8, 0, 4.5, 0, 0x303940); break;
      case 'marshal':
        box(o, 4, 2.8, 4, 0, 1.4, 0, 0xe0d4b8); box(o, 4.3, 0.25, 4.3, 0, 3.2, 0, 0xe6a13d);
        box(o, 3.8, 1, 0.15, 0, 2.2, 2.05, 0x304c58);
        box(o, 0.06, 3, 0.06, -1.6, 3.3, 1.5, 0x7d898a);
        box(o, 0.8, 0.5, 0.03, -1.2, 4.4, 1.5, 0x41945b); break;
      case 'access':
        box(o, 3, 0.04, 16, 0, 0.025, 0, 0x706b5d); break;
      case 'camera':
        for (const x of [-1, 1]) for (const z of [-1, 1]) box(o, 0.13, 7, 0.13, x, 3.5, z, 0x626e70);
        box(o, 2.7, 0.2, 2.7, 0, 7, 0, 0x515b5c);
        for (const z of [-1.25, 1.25]) box(o, 2.7, 0.08, 0.08, 0, 8, z, 0x87908d);
        box(o, 0.12, 1.1, 0.12, 0, 7.6, 0, 0x32383a);
        box(o, 0.45, 0.45, 0.9, 0, 8.3, 0, 0x242b2e); break;
      case 'tyres':
        for (const x of [-0.8, 0, 0.8]) for (let k = 0; k < 3; k++) part(o, new THREE.CylinderGeometry(0.39, 0.39, 0.29, 8), 0x242628, x, 0.17 + k * 0.3, 0);
        for (const z of [-0.4, 0.4]) box(o, 2.5, 0.4, 0.035, 0, 0.55, z, o.variant < 0.5 ? 0x85867d : 0x843d36); break;
      case 'board':
        box(o, 0.1, 2, 0.1, 0, 1, 0, 0x7d898c); sign(o, 2 + (o.distance / 100 - 1), 1.6, 1.6, 0, 2.3, 0); break;
      case 'advert': sign(o, o.variant > 0.5 ? 0 : 1, 12, 2, 0, 2, 0); break;
      case 'screen':
        box(o, 1, 9, 1, 0, 4.5, 0, 0x48545b); box(o, 20, 10, 0.8, 0, 12, 0, 0x17232e);
        sign(o, 6, 19, 9, 0, 12, 0.5); break;
      case 'light':
        box(o, 0.35, 22, 0.35, 0, 11, 0, 0x79878a);
        box(o, 4.5, 0.3, 1.5, 0, 22, 0, 0x3e484d);
        part(o, new THREE.BoxGeometry(4, 0.12, 1.3), 0xffffff, 0, 21.8, 0, glow); break;
      case 'crane': {
        box(o, 5, 1.5, 3, 0, 0.75, 0, 0xb9a14d); box(o, 0.5, 10, 0.5, 0, 5, 0, 0x9c973b);
        const arm = new THREE.BoxGeometry(15, 0.35, 0.4); arm.rotateZ(-0.2); part(o, arm, 0xc9bb60, 3, 10, 0);
        box(o, 0.7, 0.7, 1.1, 10, 8.5, 0, 0x222d35); break;
      }
      case 'truck':
        box(o, 4, 4, 13, 0, 2.6, 0, o.variant < 0.5 ? 0xd8dcd9 : 0x30566c);
        box(o, 4, 3, 3, 0, 2, 6, 0xd6cbb6); box(o, 3.7, 1.2, 0.1, 0, 2.6, 7.55, 0x294a5d); break;
      case 'car':
        box(o, 2.2, 0.9, 4.8, 0, 0.7, 0, o.variant < 0.5 ? 0x78838b : 0xb9b8a6);
        box(o, 1.9, 0.65, 2.5, 0, 1.35, 0, 0x304955); break;
    }
  }
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeGeometries(geos), mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true; mesh.castShadow = gfx.shadows > 0 && mat === material;
    group.add(mesh); geos.forEach(g => g.dispose());
  }
  // Für Inspektion und geometrische Tests; keine Arbeit in der Frame-Schleife.
  group.userData.scenery = plan;
}
