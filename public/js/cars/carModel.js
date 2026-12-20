/*
 * GiG-Race – Fahrzeugmodelle
 * Fertige 3D-Modelle (GLB, Quellen und Lizenzen: public/models/CREDITS.md), aufbereitet mit Blender.
 * Je Auto drei Fassungen: <id>.glb (eigenes Auto, Garage), <id>_low.glb (Gegner nah), <id>_far.glb (Gegner fern)
 * und <id>.json (Radmitten, Radius, Lenkrad). Knoten: body, door_*, hood, trunk, steer, wheel_f/r, brake_f/r.
 * Modellraum wie Physik: +Z vorn, +X links, y = 0 am Boden. Das Rad im GLB ist das linke, um die Nabe zentriert.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { simplifyMaterials, syncEmissive } from '../gfxUtil.js';
import { acquireLivery, wrapPaint, liveryPackage } from './livery.js';

let loader = null;
export function getLoader() {
  return (loader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/vendor/three/examples/jsm/libs/draco/gltf/')));
}

/* ------------------------------------------------------------------ Materialien */
const carMats = new Set();           // alle Auto-Materialien, die die Umgebung spiegeln
let envMap = null, envScale = 1;
function reg(m, ei = 1) {
  m.userData.ei = ei; m.envMap = envMap; m.envMapIntensity = ei * envScale;
  carMats.add(m);
  return m;
}
/** Umgebungs-Map für alle Autos; scale gleicht Showroom (1) und hellen HDR-Himmel (kleiner) aus. */
export function setCarEnvMap(tex, scale = 1) {
  envMap = tex; envScale = scale;
  for (const m of carMats) {
    if (!!m.envMap !== !!tex) m.needsUpdate = true;
    m.envMap = tex; m.envMapIntensity = m.userData.ei * scale;
  }
}

const DS = THREE.DoubleSide;
const std = (o, ei) => reg(new THREE.MeshStandardMaterial({ side: DS, ...o }), ei);
let shared = null;
/** Werkstoffe mit bekannter Rolle (Materialname im GLB = Rolle) */
function roleMats() {
  const glass = { transparent: true, depthWrite: false, roughness: 0.03, metalness: 0, side: DS };
  return (shared ??= {
    glass: reg(new THREE.MeshPhysicalMaterial({ ...glass, color: 0x0a0d10, opacity: 0.45, clearcoat: 1 }), 1.4),
    lens: reg(new THREE.MeshPhysicalMaterial({ ...glass, color: 0xdfe8f0, opacity: 0.18, clearcoat: 1 }), 1.2),
    tyre: std({ color: 0x121214, roughness: 0.88 }, 0.5),
    chrome: std({ color: 0xc9ccd2, roughness: 0.14, metalness: 1 }),
    mirror: std({ color: 0xd5dae0, roughness: 0.03, metalness: 1 }),
    disc: std({ color: 0x77797d, roughness: 0.32, metalness: 0.9 }),
    bolt: std({ color: 0x9a9da3, roughness: 0.3, metalness: 1 }),
    interior: std({ color: 0x17181b, roughness: 0.85 }, 0.4),
    seat: std({ color: 0x1b1c20, roughness: 0.9 }, 0.3),
    lamp_inner: std({ color: 0xa8adb5, roughness: 0.25, metalness: 0.8 }),
    lamp_side: std({ color: 0xe08a1e, roughness: 0.3 }),
    lamp_front: std({ color: 0xe9a23a, roughness: 0.3 }),
    lamp_reverse: std({ color: 0xdfe3e8, roughness: 0.25 }),
    lamp_fog: std({ color: 0x8a1410, roughness: 0.3 })
  });
}
const IS_TAIL = /lamp_tail|ligt_red|glass_?-?_?ext-?red|glass_-_red|taillight|rear_?light|brake_?light|^tail|^k_glow/i;
const IS_HEAD = /lamp_head|headlamp_bulb|headlight_(bulb|led)|^head$|^k_hglow/i;

/* ------------------------------------------------------------------ Laden */
const cache = new Map();             // "id|fassung" → Promise; fertige Daten in ready
const ready = new Map();
const infos = new Map();

const ACCENT_CARS = new Set(['lp770']);   // nur hier: bei den anderen sind orange Flächen Blinker
const _hsl = {};

/** Alle undurchsichtigen Flächen ohne Textur in ein Netz mit Farbe je Punkt zusammenfassen: spart sehr viele Zeichenaufrufe */
function pack(list, id) {
  const plain = { metal: [], matt: [] }, out = [];
  for (const { role, geo, mat } of list) {
    if (id === 'porsche992' && /^k_(EXT|INT)_BANNER$/i.test(role)) continue;                               // Schriftzug auf der Scheibe, nahm im Cockpit die Sicht
    if (id === 'ferrari296' && role === 'k_mat_73') continue;                                              // Startnummer 54 des Originals
    if (id === 'porsche992') {                                                                             // hintere Felge: weiße und graue Fläche lagen aufeinander und flimmerten
      if (/^k_EXT_RIM_BLUR/.test(role)) continue;                                                          // Bild einer drehenden Felge vor der echten
      if (role === 'k_EXT_RIM_1') { mat.color.set(0x505050); mat.metalness = 1; mat.roughness = 0.45; }
    }
    if (/^k_phong/.test(role)) { out.push({ role: 'paint', geo, mat: null }); continue; }   // Werksdekor des McLaren: in Wagenfarbe
    const free = role.startsWith('k_') && !mat.map && !mat.normalMap && !mat.transparent && !mat.emissiveMap
      && mat.emissive.getHex() === 0 && !IS_TAIL.test(role) && !IS_HEAD.test(role);
    if (!free) { out.push({ role, geo, mat }); continue; }
    // Gelbe Zierteile folgen der Akzentfarbe
    if (ACCENT_CARS.has(id) && mat.color.getHSL(_hsl).s > 0.8 && _hsl.h > 0.05 && _hsl.h < 0.17) { out.push({ role: 'accent', geo, mat: null }); continue; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', geo.attributes.position);
    g.setAttribute('normal', geo.attributes.normal);
    g.setIndex(geo.index);
    const n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    plain[mat.metalness > 0.5 && mat.roughness < 0.6 ? 'metal' : 'matt'].push(g);
  }
  for (const [k, gs] of Object.entries(plain)) if (gs.length) out.push({ role: 'pack_' + k, geo: mergeGeometries(gs), mat: null });
  // gleiche Rolle zusammenfassen (Türen, Hauben und Karosserie tragen dieselben Werkstoffe)
  const by = new Map();
  for (const e of out) { const k = e.role + '|' + (e.mat ? e.mat.uuid : ''); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  return [...by.values()].map(es => {
    if (es.length === 1) return es[0];
    const names = ['position', 'normal', 'uv'].filter(a => es.every(e => e.geo.attributes[a]));
    const gs = es.map(e => { const g = new THREE.BufferGeometry(); for (const a of names) g.setAttribute(a, e.geo.attributes[a]); if (e.geo.attributes.color) g.setAttribute('color', e.geo.attributes.color); g.setIndex(e.geo.index); return g; });
    const geo = mergeGeometries(gs);
    return geo ? { ...es[0], geo } : es;
  }).flat();
}

function digest(gltf, id) {
  const raw = { body: [], steer: [], wheel_f: [], wheel_r: [], brake_f: [], brake_r: [] };
  gltf.scene.updateMatrixWorld(true);
  for (const node of gltf.scene.children) {
    const key = raw[node.name] ? node.name : 'body';   // Türen, Hauben, Auspuff gehören im Rennen zur Karosserie
    node.traverse(o => {
      if (!o.isMesh) return;
      const geo = o.geometry.clone();
      if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
      if (!geo.attributes.normal) geo.computeVertexNormals();
      // Lenkrad bleibt um seinen Drehpunkt, alles andere in Modellkoordinaten
      geo.applyMatrix4(key === 'steer' ? o.matrix.clone().premultiply(o === node ? new THREE.Matrix4().copyPosition(node.matrix).invert() : new THREE.Matrix4()) : o.matrixWorld);
      raw[key].push({ role: (o.material.name || 'k_').replace(/\.\d+$/, ''), geo, mat: o.material });
    });
  }
  const parts = {};
  for (const [k, l] of Object.entries(raw)) parts[k] = pack(l, id);
  for (const l of Object.values(parts)) for (const e of l) if (e.mat) { e.mat.side = DS; reg(e.mat, 0.9); }
  return parts;
}

/** Freie Kameraplätze aus der Karosserie messen: Nase (Stoßstange) und höchster Punkt der Haube (Motorhaube) */
const spots = new Map();
function bodySpots(id, parts, info) {
  if (spots.has(id)) return spots.get(id);
  const from = info.wheels.f.z - 0.25; let nose = 0, top = 0.6;
  for (const e of parts.body) {
    const a = e.geo.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const z = a.getZ(i); if (z > nose) nose = z;
      if (z > from && Math.abs(a.getX(i)) < 0.55) top = Math.max(top, a.getY(i));
    }
  }
  const s = { nose, top, from }; spots.set(id, s); return s;
}

const FINISH = {                      // Lackarten: [Rauheit, Metall, Klarlack, Rauheit Klarlack, Spiegelung]
  gloss: [0.34, 0.05, 1, 0.055, 1], metallic: [0.38, 0.42, 1, 0.065, 1], satin: [0.46, 0.08, 0.65, 0.28, 0.85], matt: [0.78, 0.02, 0.15, 0.6, 0.55], chrome: [0.12, 1, 1, 0.045, 1.1]
};

function loadVariant(id, v) {
  const key = id + '|' + v;
  if (!cache.has(key)) {
    cache.set(key, getLoader().loadAsync(`/models/${id}${v ? '_' + v : ''}.glb`).then(g => { ready.set(key, digest(g, id)); })
      .catch(e => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}
/** Vor buildCarModel aufrufen. full = beste Fassung (eigenes Auto, Garage), sonst nur die leichte + ferne */
export async function preloadCar(id, full = false) {
  const jobs = [loadVariant(id, full ? '' : 'low')];
  if (!full) jobs.push(loadVariant(id, 'far'));
  if (!infos.has(id)) jobs.push(fetch(`/models/${id}.json`).then(r => r.json()).then(j => infos.set(id, j)));
  await Promise.all(jobs);
}

/* ------------------------------------------------------------------ Aufbau */
const _q = new THREE.Quaternion();

/**
 * opts: { detail 0–2, own (eigenes Auto: beste Fassung, Cockpit), simple (Lambert für schwache PCs) }
 * Rückgabe: root, syncFromVehicle, syncSimple, setHeadlights, dispose, eye, hasCockpit
 */
export function buildCarModel(spec, livery = {}, opts = {}) {
  const p = spec.phys, info = infos.get(spec.id);
  // Extrem-Leistung: eigenes Auto in der leichten, Gegner nur in der fernen Fassung
  const light = opts.simple && ready.get(spec.id + (opts.own === false ? '|far' : '|low'));
  const near = (opts.preview && ready.get(spec.id + '|low')) || light || (ready.get(spec.id + '|') && opts.own !== false ? ready.get(spec.id + '|') : ready.get(spec.id + '|low') || ready.get(spec.id + '|'));
  if (!near || !info) throw new Error('Automodell nicht geladen: ' + spec.id);
  const far = opts.own === false && !light ? ready.get(spec.id + '|far') : null;

  const root = new THREE.Group();
  root.name = 'car-' + spec.id;
  // Modellmitte → Schwerpunkt: Vorderachse des Modells liegt auf der Vorderachse der Physik
  const a = p.wheelbase * (1 - p.weightFront);
  const zShift = a - info.wheels.f.z;
  const drop = ['f', 'r'].reduce((s, k) => s + ((info.wheels[k].y - (info.wheels[k].was ?? info.wheels[k].y)) / 2 || 0), 0);

  const R = roleMats(), fin = FINISH[livery.livery?.fin] || FINISH.gloss;
  const own = {                                          // gehört nur diesem Auto
    paint: reg(new THREE.MeshPhysicalMaterial({ color: livery.color || spec.defaultColor, roughness: fin[0], metalness: fin[1], clearcoat: fin[2], clearcoatRoughness: fin[3], side: DS }), fin[4]),
    rim: std({ color: spec.rimColor || 0x2a2c30, roughness: 0.3, metalness: 0.85 }),
    accent: std({ color: livery.accent || spec.defaultAccent, roughness: 0.35, metalness: 0.1 }, 0.8),
    caliper: std({ color: livery.accent || spec.defaultAccent, roughness: 0.4 }, 0.6),
    tail: std({ color: 0x5a0604, emissive: new THREE.Color(1, 0.004, 0.002), emissiveIntensity: 0.1, roughness: 0.25 }),
    head: std({ color: 0xe6edf5, emissive: 0xdfeeff, emissiveIntensity: 0.5, roughness: 0.12 }),
    pack_matt: std({ vertexColors: true, roughness: 0.6, metalness: 0.1 }, 0.6),
    pack_metal: std({ vertexColors: true, roughness: 0.32, metalness: 0.85 })
  };
  own.bonnet = own.boot = own.paint;
  const tailY = Math.max(0.55, Math.min(0.95, info.wheels.r.r * 2 + 0.07));
  let tailZ = -Math.min(info.length || p.length, p.length) * 0.34;
  for (const e of near.body) if (/^(paint|livery|bonnet|boot)$/.test(e.role)) {
    const pos = e.geo.attributes.position, normal = e.geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < 0.5 && Math.abs(pos.getY(i) - tailY) < 0.10 && normal.getZ(i) < -0.85)
      tailZ = Math.min(tailZ, pos.getZ(i) + 0.12);
  }
  let wrap = null;
  const uniforms = { uLiv: { value: null }, uLivOn: { value: 0 }, uLivTailY: { value: tailY }, uLivTailZ: { value: tailZ } };
  const flakes = { value: 0 };
  own.paint.onBeforeCompile = shader => {
    shader.uniforms.uPaintFlakes = flakes;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaintPos; varying float vPaintDistance;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintPos = position; vPaintDistance = length((modelViewMatrix * vec4(position, 1.0)).xyz);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uPaintFlakes; varying vec3 vPaintPos; varying float vPaintDistance;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = min(diffuseColor.rgb, vec3(0.8));')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 cell = floor(vPaintPos * 1800.0);
        float grain = fract(dot(cell, vec3(0.1031, 0.11369, 0.13787)));
        float footprint = max(max(fwidth(vPaintPos.x), fwidth(vPaintPos.y)), fwidth(vPaintPos.z)) * 1800.0;
        float closeFlakes = (1.0 - smoothstep(0.7, 2.8, vPaintDistance)) * (1.0 - smoothstep(0.5, 1.5, footprint)) * uPaintFlakes;
        roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.055 * closeFlakes, 0.05, 1.0);`);
  };
  own.paint.customProgramCacheKey = () => 'gig-autolack-2';
  wrapPaint(own.paint, uniforms);
  const setLivery = choice => {
    const finish = FINISH[choice.livery?.fin] || FINISH.gloss;
    own.paint.color.set(choice.color || spec.defaultColor);
    own.paint.color.r = Math.min(0.8, own.paint.color.r); own.paint.color.g = Math.min(0.8, own.paint.color.g); own.paint.color.b = Math.min(0.8, own.paint.color.b);
    [own.paint.roughness, own.paint.metalness, own.paint.clearcoat, own.paint.clearcoatRoughness] = finish;
    own.paint.userData.ei = finish[4]; own.paint.envMapIntensity = finish[4] * envScale;
    flakes.value = choice.livery?.fin === 'metallic' ? 1 : 0;
    own.accent.color.set(choice.accent || spec.defaultAccent); own.caliper.color.copy(own.accent.color);
    const next = choice.livery && acquireLivery(THREE, choice.livery, { number: choice.number, driver: choice.name, wheels: info.wheels, tailY }, opts.texture || 2048);
    uniforms.uLiv.value = next?.texture || null; uniforms.uLivOn.value = next ? 1 : 0;
    wrap?.release(); wrap = next;
    for (const m of [own.paint, own.accent, own.caliper]) if (m._lambert) m._lambert.color.copy(m.color);
  };
  setLivery(livery);
  // Leuchten mit eigener Textur behalten ihr Bild und leuchten in dessen Muster
  const lamps = new Map();
  const lampOf = (e) => {
    const k = e.role + e.mat.uuid;
    if (!lamps.has(k)) {
      const m = reg(e.mat.clone(), 0.9), tail = e.role === 'tail_tex';
      m.alphaTest = 0; m.transparent = false;             // manche Lampenbilder haben Löcher im Alphakanal
      m.emissiveMap = m.map; m.emissive = tail ? new THREE.Color(1, 0.004, 0.002) : new THREE.Color(0xeaf2ff);
      // Lampenbilder sind ausgeschaltet gemalt und oft dunkel: Helligkeit als Maske, nicht als Farbe nehmen
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'vec4 lampTex = texture2D( emissiveMap, vEmissiveMapUv ); totalEmissiveRadiance *= ' + (tail ? 'max( .3, max( smoothstep( .004, .025, lampTex.r - max( lampTex.g, lampTex.b ) ), smoothstep( .02, .12, lampTex.r ) ) )' : 'smoothstep( .012, .08, max( lampTex.r, max( lampTex.g, lampTex.b ) ) )') + ';'); };
      m.customProgramCacheKey = () => 'lampe' + tail;
      if (tail) m.color.setRGB(0.6, 0.1, 0.09);
      m.emissiveIntensity = 0; m.userData.tail = tail;
      lamps.set(k, m); own['lamp' + lamps.size] = m;
    }
    return lamps.get(k);
  };
  const matOf = (e) => /_tex$/.test(e.role) && e.mat?.map ? lampOf(e) : e.role === 'tail_tex' ? own.tail : e.role === 'head_tex' ? own.head : e.role === 'livery' ? own.paint : IS_TAIL.test(e.role) ? own.tail : IS_HEAD.test(e.role) ? own.head : own[e.role] || R[e.role] || e.mat;
  const panes = []; let inside = false;
  const fill = (group, list = []) => {
    for (const e of list) {
      const m = new THREE.Mesh(e.geo, matOf(e));
      const clear = m.material.transparent;
      m.castShadow = !clear && /^(paint|livery|bonnet|boot|tyre|rim|pack_|k_)/.test(e.role);
      m.receiveShadow = !clear;
      if (clear) m.renderOrder = e.role === 'glass' ? 3 : 2;
      if (e.role === 'glass') panes.push(m);
      group.add(m);
    }
    return group;
  };
  const build = (parts) => {                             // eine Detailstufe
    const g = new THREE.Group();
    const body = fill(new THREE.Group(), parts.body);
    body.position.set(0, drop - p.cgHeight, zShift);
    g.add(body);
    let steer = null;
    if (parts.steer.length) { steer = fill(new THREE.Group(), parts.steer); steer.position.set(...info.pivots.steer); body.add(steer); }
    const wheels = [[-1, 'f'], [1, 'f'], [-1, 'r'], [1, 'r']].map(([side, k]) => {
      const W = info.wheels[k], hub = new THREE.Group(), spin = new THREE.Group(), wheel = new THREE.Group(), brake = new THREE.Group();
      hub.position.set(W.x * side, W.r - p.cgHeight, W.z + zShift);
      wheel.rotation.y = side > 0 ? 0 : Math.PI;          // Speichen zeigen nach außen
      fill(wheel, parts['wheel_' + k].length ? parts['wheel_' + k] : parts.wheel_r.length ? parts.wheel_r : parts.wheel_f);
      brake.scale.x = side;
      fill(brake, parts['brake_' + k].length ? parts['brake_' + k] : parts.brake_r.length ? parts.brake_r : parts.brake_f);
      spin.add(wheel); hub.add(spin, brake); g.add(hub);
      return { hub, spin };
    });
    return { g, steer, wheels };
  };

  const levels = [build(near)];
  if (far) {
    levels.push(build(far));
    const lod = new THREE.LOD();
    lod.addLevel(levels[0].g, 0);
    lod.addLevel(levels[1].g, [14, 32, 55][opts.detail ?? 1]);
    root.add(lod);
  } else root.add(levels[0].g);

  let eye = null;
  if (opts.own !== false && info.pivots.steer) {
    const s = info.pivots.steer, e = info.eye ? [s[0], info.eye[1], info.eye[2]] : spec.eye || [s[0], s[1] + 0.21, s[2] - 0.4];
    eye = new THREE.Vector3(e[0], e[1] + drop - p.cgHeight, e[2] + zShift);
  }
  const axis = info.steer ? new THREE.Vector3(...info.steer).normalize() : null;
  const pose = (i, y, steer, angle) => { for (const l of levels) { const w = l.wheels[i]; w.hub.position.y = y; w.hub.rotation.y = steer; w.spin.rotation.x = angle; } };
  const turnWheel = (s) => {
    if (!axis) return;
    _q.setFromAxisAngle(axis, Math.max(-2.6, Math.min(2.6, s * 10)));
    if (levels[0].steer) levels[0].steer.quaternion.copy(_q);
  };
  let lit = false, braking = null;
  const glow = () => {
    own.tail.emissiveIntensity = braking ? 1.7 : lit ? 0.7 : 0.08; own.head.emissiveIntensity = lit ? 4.5 : 0.35;
    for (const m of lamps.values()) m.emissiveIntensity = m.userData.tail ? (braking ? 1.9 : lit ? 0.7 : 0.06) : lit ? 5 : 0.25;
  };
  const brakeLight = (on) => { if (on !== braking) { braking = on; glow(); } };
  brakeLight(false);
  // Kameras auf Haube und Stoßstange: aus der Form gemessen, sonst steckt man bei manchen Autos in der Karosserie
  const spot = bodySpots(spec.id, near, info), lift = drop - p.cgHeight;
  const bonnet = new THREE.Vector3(0, spot.top + 0.16 + lift, spot.from + zShift), bumper = new THREE.Vector3(0, 0.5 + lift, spot.nose + 0.06 + zShift);
  const rest = [0, 1, 2, 3].map(i => info.wheels[i < 2 ? 'f' : 'r'].r - p.cgHeight);

  const model = {
    root, setLivery, brakeMat: own.tail, headMat: own.head, eye, bonnet, bumper, hasCockpit: !!eye,
    syncFromVehicle(v) {
      root.position.copy(v.pos); root.quaternion.copy(v.quat);
      for (let i = 0; i < 4; i++) {
        const w = v.wheels[i], travel = w.front ? v.travelF : v.travelR;
        pose(i, w.local.y - (w.contact ? travel - w.comp : travel), w.steer, w.angle);
      }
      turnWheel((v.wheels[0].steer + v.wheels[1].steer) / 2);
      brakeLight(v.input.brake > 0.05 || (v.gear === -1 && v.input.throttle > 0.05));
    },
    syncSimple(pos, quat, steer, wheelAngle, braking) {
      root.position.copy(pos); root.quaternion.copy(quat);
      for (let i = 0; i < 4; i++) pose(i, rest[i], i < 2 ? steer : 0, wheelAngle);
      turnWheel(steer);
      brakeLight(braking);
    },
    /** Cockpitkamera: Scheiben ausblenden, sonst liegt ihr Spiegelschleier über dem ganzen Bild */
    setCockpit(on) { if (on !== inside) { inside = on; for (const m of panes) m.visible = !on; } },
    setHeadlights(on) { if (on !== lit) { lit = on; glow(); } },
    dispose() { wrap?.release(); for (const m of new Set(Object.values(own))) { carMats.delete(m); m._lambert?.dispose(); m.dispose(); } }   // Netze und Texturen bleiben im Zwischenspeicher
  };
  if (opts.simple) {
    simplifyMaterials(root);
    if (own.paint._lambert) wrapPaint(own.paint._lambert, uniforms);
    const sync = () => { for (const m of [own.tail, own.head, ...lamps.values()]) syncEmissive(m); };
    for (const k of ['syncFromVehicle', 'syncSimple', 'setHeadlights']) { const f = model[k]; model[k] = (...x) => { f(...x); sync(); }; }
  }
  return model;
}

/** Vorschauen verwenden ausschließlich bereits geladene Modelle. render() liefert ein Promise. */
export function createLiveryThumbs(T, renderer, spec, environment) {
  const model = buildCarModel(spec, {}, { preview: true, own: true, texture: 1024 });
  const scene = new T.Scene(); scene.background = new T.Color('#2a3038'); scene.environment = environment || null;
  scene.add(model.root, new T.HemisphereLight(0xe4eeff, 0x38342e, 2));
  const keyLight = new T.DirectionalLight(0xfff2df, 3); keyLight.position.set(-3, 5, 4); scene.add(keyLight);
  // Gemeinsame Werkstoffe erhalten lokale Kopien, die Garage bleibt unverändert.
  const local = new Map();
  model.root.traverse(o => {
    if (!o.isMesh) return;
    const adapt = m => {
      if (!local.has(m)) {
        const copy = m.clone(); copy.onBeforeCompile = m.onBeforeCompile; copy.customProgramCacheKey = m.customProgramCacheKey;
        copy.envMap = environment || null; local.set(m, copy);
      }
      return local.get(m);
    };
    o.material = Array.isArray(o.material) ? o.material.map(adapt) : adapt(o.material);
  });
  // Maße aus den Fahrzeugdaten: unsichtbare Hilfsnetze würden den Ausschnitt sonst vergrößern
  const p = spec.phys, size = new T.Vector3(p.width, p.height, p.length), center = new T.Vector3(0, p.height / 2 - (model.root.position.y ? 0 : p.cgHeight) - 0.1, 0);
  const camera = new T.PerspectiveCamera(32, 2, 0.1, 100);
  const direction = new T.Vector3(-0.75, 0.44, 1).normalize();
  const right = new T.Vector3().crossVectors(camera.up, direction).normalize(), up = new T.Vector3().crossVectors(direction, right);
  const tangent = Math.tan(camera.fov * Math.PI / 360);
  let distance = 0;
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
    const corner = new T.Vector3(x * size.x, y * size.y, z * size.z);
    distance = Math.max(distance, corner.dot(direction) + Math.max(Math.abs(corner.dot(right)) / (tangent * camera.aspect), Math.abs(corner.dot(up)) / tangent));
  }
  camera.position.copy(center).addScaledVector(direction, distance * 0.88); camera.lookAt(center);
  const W = 512, H = 256;
  const target = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType });
  const output = new T.WebGLRenderTarget(W, H, { depthBuffer: false });
  const pixels = new Uint8Array(W * H * 4), flipped = new Uint8ClampedArray(pixels.length);
  const image = document.createElement('canvas'); image.width = W; image.height = H;
  const imageContext = image.getContext('2d');
  const mappings = new Map([[T.LinearToneMapping, 'Linear'], [T.ReinhardToneMapping, 'Reinhard'], [T.CineonToneMapping, 'Cineon'], [T.ACESFilmicToneMapping, 'ACESFilmic'], [T.AgXToneMapping, 'AgX'], [T.NeutralToneMapping, 'Neutral']]);
  const transfer = new T.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { source: { value: target.texture }, toneMappingExposure: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: '' });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), transfer), screen = new T.Scene(), screenCamera = new T.Camera(); screen.add(quad);
  const cache = new Map(), pending = new Map(), queue = [];
  let frame = 0, disposed = false, curve = null;
  function copy(canvas, source) {
    const g = canvas.getContext('2d'); g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  function draw(pack) {
    model.setLivery(liveryPackage(pack));
    for (const [source, dest] of local) {
      dest.color?.copy(source.color);
      for (const k of ['roughness', 'metalness', 'clearcoat', 'clearcoatRoughness', 'envMapIntensity']) if (k in source) dest[k] = source[k];
    }
    const state = { target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(),
      viewport: renderer.getViewport(new T.Vector4()), scissor: renderer.getScissor(new T.Vector4()), scissorTest: renderer.getScissorTest(),
      clear: renderer.getClearColor(new T.Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear,
      xr: renderer.xr.enabled, shadow: renderer.shadowMap.autoUpdate, shadowUpdate: renderer.shadowMap.needsUpdate };
    try {
      renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false; renderer.autoClear = true;
      renderer.setRenderTarget(target); renderer.setViewport(0, 0, W, H); renderer.setScissorTest(false);
      renderer.render(scene, camera);
      const mapping = mappings.get(renderer.toneMapping);
      if (curve !== renderer.toneMapping) {
        transfer.fragmentShader = '#include <tonemapping_pars_fragment>\nuniform sampler2D source; varying vec2 vUv; void main() { vec4 c = texture2D(source, vUv); c.rgb = ' + (mapping ? mapping + 'ToneMapping(c.rgb)' : 'c.rgb') + '; gl_FragColor = sRGBTransferOETF(c); }';
        transfer.needsUpdate = true; curve = renderer.toneMapping;
      }
      transfer.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;
      renderer.setRenderTarget(output); renderer.render(screen, screenCamera); renderer.readRenderTargetPixels(output, 0, 0, W, H, pixels);
      for (let y = 0; y < H; y++) flipped.set(pixels.subarray(y * W * 4, (y + 1) * W * 4), (H - y - 1) * W * 4);
      imageContext.putImageData(new ImageData(flipped, W, H), 0, 0);
      const saved = document.createElement('canvas'); saved.width = W; saved.height = H; saved.getContext('2d').drawImage(image, 0, 0);
      return saved;
    } finally {
      renderer.xr.enabled = state.xr; renderer.shadowMap.autoUpdate = state.shadow; renderer.shadowMap.needsUpdate = state.shadowUpdate; renderer.autoClear = state.autoClear;
      renderer.setRenderTarget(state.target, state.face, state.mip); renderer.setViewport(state.viewport);
      renderer.setScissor(state.scissor); renderer.setScissorTest(state.scissorTest); renderer.setClearColor(state.clear, state.alpha);
    }
  }
  function schedule() { if (!frame && queue.length && !disposed) frame = requestAnimationFrame(tick); }
  function tick() {
    frame = 0; const job = queue.shift(); if (!job || disposed) return;
    try {
      const result = draw(job.pack); cache.set(job.key, result);
      for (const waiter of job.waiters) { copy(waiter.canvas, result); waiter.resolve(); }
    } catch (error) { for (const waiter of job.waiters) waiter.reject(error); }
    finally { pending.delete(job.key); schedule(); }
  }
  return {
    render(pack, canvas) {
      if (disposed) return Promise.resolve();
      const key = JSON.stringify([spec.id, liveryPackage(pack), renderer.toneMapping, renderer.toneMappingExposure]);
      if (cache.has(key)) { copy(canvas, cache.get(key)); return Promise.resolve(); }
      return new Promise((resolve, reject) => {
        let job = pending.get(key);
        if (!job) { job = { key, pack: structuredClone(pack), waiters: [] }; pending.set(key, job); queue.push(job); }
        job.waiters.push({ canvas, resolve, reject }); schedule();
      });
    },
    dispose() {
      if (disposed) return; disposed = true; cancelAnimationFrame(frame);
      for (const job of queue) for (const waiter of job.waiters) waiter.resolve();
      queue.length = 0; pending.clear(); cache.clear(); model.dispose();
      for (const material of local.values()) material.dispose();
      target.dispose(); output.dispose(); quad.geometry.dispose(); transfer.dispose();
      scene.clear(); screen.clear(); image.width = image.height = 0;
    }
  };
}
