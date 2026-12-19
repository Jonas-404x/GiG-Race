import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { planScenery } from './sceneryPlan.js';
import { signMaterial } from './textures.js';

// Alle Baukörper teilen ein Material; räumliche Blöcke bleiben einzeln ausblendbar.
export function buildScenery(track, group, gfx, terrainH, night) {
  const plan = planScenery(track, gfx), buckets = new Map(), instances = new Map();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.06 });
  const signs = gfx.details ? signMaterial(night) : null;
  const glow = gfx.details ? new THREE.MeshBasicMaterial({ color: night ? 0xffedb5 : 0xe7e6dc }) : null;
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3(), scale = new THREE.Vector3(), tint = new THREE.Color();
  const theme = track.def.theme, prototypes = new Map();
  const block = o => o.kind === 'mountain' ? 'horizon' : Math.floor(o.x / 1200) + ':' + Math.floor(o.z / 1200);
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
  const prototype = (kind, variant) => {
    const key = kind + variant;
    if (prototypes.has(key)) return prototypes.get(key);
    const pieces = [];
    const piece = (g, color, x, y, z) => {
      g.translate(x, y, z); tint.set(color);
      const c = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < c.length; i += 3) { c[i] = tint.r; c[i + 1] = tint.g; c[i + 2] = tint.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); pieces.push(g.index ? g.toNonIndexed() : g);
      if (g.index) g.dispose();
    };
    if (kind === 'tree') {
      const palm = theme === 'coast', cypress = theme === 'valley' && variant === 0;
      piece(new THREE.CylinderGeometry(0.18, 0.38, palm ? 8 : 5, 5), 0x66513b, 0, palm ? 4 : 2.5, 0);
      if (palm) {
        for (let i = 0; i < 7; i++) {
          const a = i * Math.PI * 2 / 7, g = new THREE.SphereGeometry(1, 5, 3);
          g.scale(2.5, 0.18, 0.65); g.rotateZ(0.2); g.rotateY(-a);
          piece(g, i % 2 ? 0x627b35 : 0x405e29, Math.cos(a) * 1.8, 8, Math.sin(a) * 1.8);
        }
      } else if (theme === 'forest' || cypress) {
        // Versetzte, unregelmäßige Astetagen statt eines einzigen Kegels.
        for (let i = 0; i < 5; i++) {
          const g = new THREE.IcosahedronGeometry(1, 0), r = cypress ? 0.9 : 2.5 - i * 0.35;
          g.scale(r, cypress ? 2 : 1.7, r); g.rotateY(i * 1.7 + variant);
          piece(g, i % 2 ? 0x34563a : 0x254532, Math.sin(i * 3) * 0.3, 3 + i * 1.3, Math.cos(i * 2) * 0.3);
        }
      } else {
        for (let i = 0; i < 4; i++) {
          const g = new THREE.IcosahedronGeometry(1, 1); g.scale(2, 2.3, 1.9);
          piece(g, i % 2 ? 0x5c773b : 0x426a32, Math.sin(i * 2) * 1.8, 4.5 + i * 0.5, Math.cos(i * 2) * 1.8);
        }
      }
    } else if (kind === 'vine') {
      piece(new THREE.BoxGeometry(0.16, 1.8, 0.16), 0x877051, 0, 0.9, 0);
      const g = new THREE.IcosahedronGeometry(1, 0); g.scale(2.8, 0.7, 0.9); piece(g, 0x50672e, 0, 1.5, 0);
    } else if (kind === 'mountain') {
      const g = new THREE.IcosahedronGeometry(1, 1); g.scale(250, (theme === 'forest' ? 350 : 180) * (1 + variant * 0.2), 230);
      piece(g, [0x627d82, 0x80969e, 0xa2b4be][variant], 0, -30, 0);
    } else {
      const g = new THREE.IcosahedronGeometry(1, 1); g.scale(6, 4, 5); piece(g, 0x777e78, 0, 1, 0);
    }
    const merged = mergeGeometries(pieces); pieces.forEach(g => g.dispose()); prototypes.set(key, merged); return merged;
  };
  for (const o of plan) {
    o.y = terrainH(o.x, o.z).y;
    if (o.kind === 'garage' || o.kind === 'stand') o.heading += o.side * Math.PI / 2;
    if (o.kind === 'tree' || o.kind === 'vine' || o.kind === 'mountain' || o.kind === 'rock') {
      const variant = o.kind === 'mountain' ? o.layer : Math.floor(o.variant * 3);
      const key = block(o) + o.kind + variant;
      if (!instances.has(key)) instances.set(key, { geo: prototype(o.kind, variant), items: [] });
      instances.get(key).items.push(o); continue;
    }
    switch (o.kind) {
      case 'bridgeSupport': box(o, 0.8, 9, 0.8, 0, 4.5, 0, 0x303940); break;
      case 'garage':
        box(o, 23, 12, 16, 0, 6, 0, 0xc8c9bc);
        box(o, 24, 0.6, 17, 0, 12.3, 0, 0xe4e7df);
        for (const side of [-1, 1]) {
          box(o, 23.2, 3.2, 0.12, 0, 9.3, side * 8.06, 0x385d6d);
          for (let x = -8; x <= 8; x += 8) {
            box(o, 6.3, 4.7, 0.15, x, 2.4, side * 8.1, 0x343e45);
            for (let y = 1; y < 5; y++) box(o, 6.3, 0.08, 0.18, x, y, side * 8.15, 0x69757a);
          }
        }
        break;
      case 'stand':
        for (let row = 0; row < 7; row++) {
          box(o, 38, 0.6, 1.5, 0, 0.5 + row * 0.65, -4.5 + row * 1.5, 0x9ca6a6);
          for (let col = 0; col < 25; col++) box(o, 0.45, 0.8, 0.5, -17 + col * 1.4, 1.2 + row * 0.65, -4.5 + row * 1.5, [0xc74331, 0x2d6692, 0xe6c98a, 0x333e48][(col * 7 + row * 3) % 4]);
        }
        box(o, 41, 0.45, 15, 0, 9, 0, 0xe0e3db);
        for (const x of [-18, 18]) box(o, 0.4, 9, 0.4, x, 4.5, 5, 0x4c5d66);
        break;
      case 'tower':
        box(o, 8, 22, 8, 0, 11, 0, 0xbfc4bf); box(o, 11, 5, 11, 0, 21, 0, 0x365966);
        box(o, 12, 0.6, 12, 0, 24, 0, 0xe5e6db); sign(o, 5, 8, 2, 0, 16, 4.1); break;
      case 'post': box(o, 0.18, 3.4, 0.18, 0, 1.7, 0, 0x7d898c); break;
      case 'tires':
        for (let x = -2; x <= 2; x += 1.2) for (let y = 0; y < 3; y++) part(o, new THREE.CylinderGeometry(0.57, 0.57, 0.32, 8), 0x242a2c, x, 0.2 + y * 0.34, 0);
        box(o, 5.3, 0.75, 0.1, 0, 0.6, 0.58, 0x303636); break;
      case 'marshal':
        box(o, 4, 2.8, 4, 0, 1.4, 0, 0xe0d4b8); box(o, 4.3, 0.25, 4.3, 0, 3.2, 0, 0xe6a13d);
        box(o, 3.8, 1, 0.15, 0, 2.2, 2.05, 0x304c58); break;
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
      case 'house': {
        box(o, 12, 8, 10, 0, 4, 0, 0xdac6a0);
        const roof = new THREE.CylinderGeometry(0, 10, 4, 4); roof.rotateY(Math.PI / 4); roof.scale(1, 1, 0.8);
        part(o, roof, 0x9e5941, 0, 10, 0);
        for (const x of [-4, 0, 4]) box(o, 1.5, 2, 0.1, x, 5, 5.1, 0x436062); break;
      }
      case 'boat':
        o.y = (track.bounds.minY + track.bounds.maxY) / 2 - 13.6;
        box(o, 4, 1.3, 13, 0, 0.4, 0, 0xf1eddd); box(o, 2.8, 2, 5, 0, 1.7, 0, 0x5c8896);
        box(o, 0.12, 13, 0.12, 0, 7, 0, 0xc1c5bf); break;
      case 'pier':
        o.y = (track.bounds.minY + track.bounds.maxY) / 2 - 12;
        box(o, 4, 0.7, 26, 0, 0, 0, 0x97856d); break;
    }
  }
  for (const { mat, geos } of buckets.values()) {
    const merged = mergeGeometries(geos), mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true; mesh.castShadow = gfx.shadows > 0 && mat === material;
    group.add(mesh); geos.forEach(g => g.dispose());
  }
  for (const { geo, items } of instances.values()) {
    const mesh = new THREE.InstancedMesh(geo, material, items.length);
    items.forEach((o, i) => {
      const size = o.size || 1;
      position.set(o.x, o.y, o.z); scale.set(size, size * (0.85 + o.variant * 0.3), size);
      quaternion.setFromAxisAngle(axis, o.heading); matrix.compose(position, quaternion, scale); mesh.setMatrixAt(i, matrix);
      tint.setHSL(0.26, 0.12, 0.75 + o.variant * 0.2); mesh.setColorAt(i, tint);
    });
    mesh.computeBoundingSphere(); mesh.castShadow = gfx.shadows >= 2; group.add(mesh);
  }
  // Für Inspektion und geometrische Tests; keine Arbeit in der Frame-Schleife.
  group.userData.scenery = plan;
}
