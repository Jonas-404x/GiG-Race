/*
 * GiG-Race – eingerichtete Boxengarage hinter dem Auto in Menü und Garage.
 * Raum, Werkzeug und Licht entstehen in Blender (tools/garage); das Licht ist eingebacken:
 *   Raum  → Lichtkarte (zweite UV), Dinge → Licht je Punkt (COLOR_0), beide als Wurzel(Licht / LMAX).
 * Im Spiel kommen nur Spiegelungen, Autoschatten und die bewegten Mechaniker dazu.
 */
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const LMAX = 6;

/** Diffuses Licht kommt fertig aus dem Backen; Szenenlichter wirken nur auf Auto und Menschen. */
function baked(source, lightMap) {
  const m = source.clone();
  m.vertexColors = !lightMap;
  if (lightMap) { m.lightMap = lightMap; m.lightMapIntensity = 1; }
  m.onBeforeCompile = s => {
    const light = lightMap ? 'texture2D(lightMap, vLightMapUv).rgb' : 'vColor.rgb';
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <lights_fragment_maps>', `#ifdef USE_ENVMAP
        radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
      #endif`)
      .replace('#include <aomap_fragment>', `
        vec3 bake = ${light}; bake *= bake * ${(LMAX * 1.35).toFixed(1)};   // etwas heller als in Blender, das Spiel zeichnet härtere Kontraste
        reflectedLight.directDiffuse = vec3(0.0); reflectedLight.directSpecular = vec3(0.0);
        reflectedLight.indirectDiffuse = diffuseColor.rgb * (1.0 - metalnessFactor) * bake;
        reflectedLight.indirectSpecular *= clamp(dot(bake, vec3(0.5)), 0.04, 1.0);   // dunkle Ecken spiegeln nicht`);
  };
  m.customProgramCacheKey = () => 'garage-' + (lightMap ? 'raum' : 'ding');
  return m;
}

/** Lädt die Garage; loader ist der GLTF-Lader der Autos (mit Draco). */
export async function loadGarage(loader, renderer, { people = true, shadows = true } = {}) {
  const url = '/models/garage';
  const [room, crew, hdr, light] = await Promise.all([
    loader.loadAsync(url + '.glb'),
    people ? loader.loadAsync(url + '_leute.glb').catch(() => null) : null,
    new HDRLoader().loadAsync(url + '.hdr'),
    new THREE.TextureLoader().loadAsync(url + '_licht.webp')
  ]);
  light.flipY = false; light.channel = 1; light.colorSpace = THREE.NoColorSpace; light.anisotropy = 4;
  const group = new THREE.Group(), made = new Map();
  group.add(room.scene);
  room.scene.traverse(o => {
    if (!o.isMesh) return;
    let part = ''; for (let p = o; p && !part; p = p.parent) part = /^(shell|props|emit)/.exec(p.name)?.[1] || '';
    const key = part + o.material.uuid;
    if (!made.has(key)) {
      const s = o.material;
      for (const t of [s.map, s.emissiveMap, s.normalMap]) if (t) t.anisotropy = 8;
      if (part === 'emit') { const m = s.clone(); m.vertexColors = false; m.emissiveIntensity = Math.min(1.5, s.emissiveIntensity); m.envMapIntensity = 0; made.set(key, m); }
      else made.set(key, baked(s, part === 'shell' ? light : null));
    }
    o.material = made.get(key);
  });
  // Autoschatten: das Auto steht nicht im gebackenen Licht
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: 0.55, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0.007; ground.receiveShadow = true; ground.visible = shadows; group.add(ground);

  const key = new THREE.DirectionalLight(0xfff6ea, 1.5);
  key.position.set(0.6, 7, 0.8); key.castShadow = shadows; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 2, far: 9 });
  key.shadow.camera.updateProjectionMatrix(); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.03; key.shadow.radius = 9;
  const gate = new THREE.DirectionalLight(0xffb27a, 0.9); gate.position.set(8, 3.2, -2);
  group.add(key, key.target, gate);

  let mixer = null;
  if (crew) {
    group.add(crew.scene); mixer = new THREE.AnimationMixer(crew.scene);
    crew.scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false; if (o.material.map) o.material.map.anisotropy = 4; } });
    for (const clip of crew.animations) mixer.clipAction(clip).play();
  }
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromEquirectangular(hdr); pm.dispose(); hdr.dispose();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    group, env,
    update(t, dt) { if (!still) mixer?.update(dt); }
  };
}
