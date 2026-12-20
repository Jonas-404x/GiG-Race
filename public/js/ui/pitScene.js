/* GiG-Race – Menügarage, Maße in Metern. */
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** group und lights ins Menü übernehmen; env separat mit PMREMGenerator.fromScene backen.
 * quality akzeptiert den Namen einer Grafikstufe oder deren Einstellungsobjekt.
 * PMREM-RenderTarget gehört dem Aufrufer; vor pit.dispose() selbst freigeben.
 */
export function buildPitScene(THREE, { simple = false, quality = 'medium', night = true } = {}) {
  const group = new THREE.Group(), env = new THREE.Scene();
  group.name = 'Boxengarage'; env.name = 'Garagenreflexion';
  const low = simple || quality === 'low' || quality === 'potato' || quality?.details === false;
  const segments = low ? 8 : 16, bag = new Map(), textures = new Set(), materials = new Set();
  let disposed = false, lastSecond = -1;
  const material = (color, roughness = .65, metalness = 0) => {
    const m = simple ? new THREE.MeshLambertMaterial({ color }) :
      new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: .7 });
    materials.add(m); return m;
  };
  const basic = (color, map = null) => {
    const m = new THREE.MeshBasicMaterial({ color, map, side: THREE.DoubleSide });
    materials.add(m); return m;
  };
  const canvas = (w, h, draw, color = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    if (color) tex.colorSpace = THREE.SRGBColorSpace;
    textures.add(tex); return tex;
  };
  const put = (mat, geo, x, y, z, rx = 0, ry = 0, rz = 0, name = 'Einrichtung') => {
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    if (!bag.has(mat)) bag.set(mat, { geometries: [], name });
    bag.get(mat).geometries.push(geo);
  };
  // Abgerundete Stirnflächen statt scharfkantiger Möbelklötze.
  const rounded = (w, h, d, r = .025) => {
    r = Math.min(r, w / 4, h / 4, d / 4);
    const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r, a = w / 2 - r, b = h / 2 - r;
    s.moveTo(x, y); s.lineTo(a, y); s.lineTo(a, b); s.lineTo(x, b); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true,
      bevelThickness: r, bevelSize: r, bevelSegments: 1, steps: 1, curveSegments: 1 });
    g.translate(0, 0, -d / 2 + r); return g;
  };
  const box = (m, w, h, d, x, y, z, name, ry = 0) => put(m, rounded(w, h, d), x, y, z, 0, ry, 0, name);
  const plane = (m, w, h, x, y, z, rx = 0, ry = 0, name) => put(m, new THREE.PlaneGeometry(w, h), x, y, z, rx, ry, 0, name);
  const cylinder = (m, r, h, x, y, z, rz = 0) =>
    put(m, new THREE.CylinderGeometry(r, r, h, segments, 1), x, y, z, 0, 0, rz);
  const dark = material(0x20252b, .65, .25), metal = material(0x899096, .36, .65);
  const panel = material(0x565d63), orange = material(0xff6a1a, .5), rubber = material(0x15181c, .94);
  const blanket = material(0x303943, .84), white = material(0xb7bbb9, .65), road = material(0x252b35, .97);
  const led = basic(0xf2f6fa), warm = basic(night ? 0x9a7757 : 0xb9a68c);

  const floorTex = canvas(1024, 1024, (g, w, h) => {
    g.fillStyle = '#aaaead'; g.fillRect(0, 0, w, h);
    // Deterministisches Betonkorn, ohne Zufall beim erneuten Öffnen.
    for (let i = 0; i < 7000; i++) {
      g.fillStyle = i % 2 ? '#a4a8a7' : '#b0b4b2';
      g.fillRect((i * 197) % w, (i * 433 + Math.floor(i / w) * 47) % h, 2, 1);
    }
    g.strokeStyle = '#858b8c'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * 256); g.lineTo(w, i * 256); g.stroke(); }
    g.strokeStyle = 'rgba(25,29,30,.09)'; g.lineWidth = 7;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(510 + i * 2, 545, 115 + i * 6, 185, -.2, .4, 2.8); g.stroke(); }
  });
  const roughness = canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = i % 2 ? '#dcdcdc' : '#f0f0f0'; g.fillRect(i * 137 % w, i * 239 % h, 4, 2);
    }
  }, false);
  const floor = material(0x8f969b, .92); floor.map = floorTex;
  if (!simple) floor.roughnessMap = roughness;
  plane(floor, 12, 14, 0, 0, 1, -Math.PI / 2, 0, 'Betonboden');
  // Markierungen bleiben außerhalb des drei Meter großen Drehkreises.
  for (const x of [-3.15, 3.15]) plane(orange, .09, 6.6, x, .006, 0, -Math.PI / 2, 0, 'Stellplatz');
  for (const z of [-3.3, 3.3]) plane(orange, 6.4, .09, 0, .006, z, -Math.PI / 2);
  plane(white, 1, .08, 0, .007, -3.1, -Math.PI / 2);

  // Linke Bildhälfte bleibt ruhig; Tor rechts in der Rückwand.
  for (let i = 0; i < 8; i++) box(panel, .95, 4.2, .12, -5.5 + i, 2.1, -6, 'Rückwand');
  box(dark, 12, .48, .18, 0, 3.98, -6, 'Torsturz');
  box(dark, .16, 3.5, .2, 2.15, 1.75, -6, 'Torrahmen');
  box(dark, .16, 4.2, .2, 5.95, 2.1, -6, 'Torrahmen');
  box(dark, .12, 4.2, 12, -6, 2.1, 0, 'Seitenwand');
  box(panel, 12, .1, 12, 0, 4.25, 0, 'Decke');
  box(orange, 7.6, .08, .03, -1.7, 2.95, -5.92, 'Teamstreifen');
  const sign = canvas(1024, 256, g => {
    g.fillStyle = '#24292e'; g.fillRect(0, 0, 1024, 256);
    g.fillStyle = '#d7dbdc'; g.font = 'bold 116px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('GiG-RACE', 512, 151);
    g.fillStyle = '#ff6a1a'; g.fillRect(228, 194, 568, 8);
  });
  const signMat = material(0xaaaaaa); signMat.map = sign;
  plane(signMat, 3.2, .8, -.3, 3.44, -5.88, 0, 0, 'Teamschriftzug');

  // Werkstattwagen, Schubladen und Rollen.
  box(orange, 1.35, .84, .68, -3.9, .55, -3.9, 'Werkzeugwagen');
  box(dark, 1.45, .08, .76, -3.9, 1.02, -3.9);
  for (let i = 0; i < 5; i++) box(metal, 1.1, .024, .035, -3.9, .28 + i * .135, -3.54);
  for (const x of [-4.4, -3.4]) for (const z of [-4.12, -3.68]) cylinder(rubber, .095, .08, x, .1, z, Math.PI / 2);
  box(metal, .06, .3, .48, -4.64, .83, -3.9);

  // Reifen mit Heizdecken, sichtbaren Flanken und Verschlussgurten.
  for (const x of [3.8, 4.65]) for (let i = 0; i < 3; i++) {
    const y = .18 + i * .34;
    cylinder(rubber, .35, .32, x, y, -3.95);
    cylinder(blanket, .358, .23, x, y, -3.95);
    cylinder(orange, .361, .025, x, y + .09, -3.95);
    put(rubber, new THREE.TorusGeometry(.24, .085, low ? 4 : 6, segments), x, y + .165, -3.95, -Math.PI / 2);
  }
  // Felgenregal mit offenen Speichen.
  for (const x of [-5.5, -3.1]) box(metal, .045, 2.35, .6, x, 1.175, -5.38, 'Felgenregal');
  for (const y of [.15, 1.15, 2.25]) box(metal, 2.5, .06, .65, -4.3, y, -5.38);
  for (const x of [-5.05, -4.3, -3.55]) for (const y of [.62, 1.64]) {
    put(metal, new THREE.TorusGeometry(.27, .035, 4, segments), x, y, -5.16);
    put(metal, new THREE.CylinderGeometry(.075, .075, .14, segments, 1), x, y, -5.16, Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5;
      put(metal, rounded(.035, .24, .04, .008), x - Math.sin(a) * .15, y + Math.cos(a) * .15, -5.16, 0, 0, a);
    }
  }
  // Flaschen mit Schultern, Ventilen und Sicherungsband.
  for (const x of [-5.25, -4.85]) {
    cylinder(metal, .14, 1.05, x, .59, -2.35);
    put(metal, new THREE.SphereGeometry(.14, segments, low ? 4 : 8), x, 1.11, -2.35);
    cylinder(dark, .045, .12, x, 1.27, -2.35);
    box(orange, .13, .025, .04, x, 1.35, -2.35);
    cylinder(dark, .145, .09, x, .82, -2.35);
  }
  // Absperrband an der linken Raumkante.
  for (const z of [-.6, 2.8]) { cylinder(metal, .035, .95, -4.7, .5, z); cylinder(dark, .18, .05, -4.7, .03, z); }
  box(orange, .025, .075, 3.4, -4.7, .9, 1.1, 'Absperrband');
  // Versorgungsarm bleibt über Kopfhöhe, außerhalb der Karosserie.
  box(metal, .12, .15, 4.8, 2.8, 3.8, -2.6, 'Versorgungsarm');
  for (let i = 0; i < 12; i++) put(rubber, new THREE.TorusGeometry(.09, .018, 4, 8), 3.6, 3.6 - i * .09, -3.6, Math.PI / 2);

  const monitorTex = canvas(512, 256, () => {}), monitorMat = basic(0xffffff, monitorTex);
  const drawMonitor = second => {
    const g = monitorTex.image.getContext('2d');
    g.fillStyle = '#0c141c'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#b4c6ca'; g.font = 'bold 21px monospace'; g.fillText('BOX 07  /  BEREIT', 18, 35);
    g.font = '18px monospace'; g.fillText('RUNDE   01:48.327', 18, 88);
    g.fillStyle = '#ff8b49'; g.fillText('BOXZEIT ' + String(Math.floor(second / 60) % 100).padStart(2, '0') + ':' + String(second % 60).padStart(2, '0'), 18, 128);
    g.strokeStyle = '#7b9b9e'; g.lineWidth = 4; g.beginPath();
    g.moveTo(340, 70); g.lineTo(450, 62); g.lineTo(479, 138); g.lineTo(418, 195); g.lineTo(329, 163); g.lineTo(367, 122); g.closePath(); g.stroke();
    g.fillStyle = '#6e8589'; g.font = '15px monospace'; g.fillText('SEKTOR 1   32.104', 18, 197);
    monitorTex.needsUpdate = true;
  };
  for (const x of [-.7, .8]) {
    box(dark, 1.4, .78, .09, x, 1.95, -5.73, 'Zeitmonitore');
    plane(monitorMat, 1.29, .65, x, 1.95, -5.675);
    box(metal, .08, .45, .08, x, 1.42, -5.76);
  }
  box(dark, 3.1, .09, .65, .05, 1.14, -5.43, 'Kommandotisch');
  for (const x of [-1.25, 1.35]) box(metal, .06, 1.1, .5, x, .55, -5.43);
  drawMonitor(0); lastSecond = 0;

  // Schmale LED-Bänder spiegeln sich im Lack; keine großen weißen Lichtflächen.
  for (const x of [-2.7, 1.8, 4.6]) {
    box(dark, .22, .08, 4.4, x, 4.12, -1, 'LED-Gehäuse');
    plane(led, .12, 4.2, x, 4.07, -1, Math.PI / 2, 0, 'LED-Streifen');
  }
  // Blick durchs offene Tor: Fahrbahn, Mauer und weiche Tribünenkulisse.
  plane(road, 25, 12, 3, -.012, -12, -Math.PI / 2, 0, 'Boxengasse');
  box(white, 24, .9, .35, 3, .45, -16.5, 'Boxenmauer');
  plane(white, 22, .1, 3, .008, -10.3, -Math.PI / 2);
  const dusk = canvas(512, 256, g => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, night ? '#131d32' : '#526578'); sky.addColorStop(1, '#a17a65');
    g.fillStyle = sky; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#242d3a'; g.fillRect(0, 142, 512, 114);
    g.fillStyle = '#303d4b'; g.beginPath(); g.moveTo(0, 150); g.lineTo(512, 120); g.lineTo(512, 203); g.lineTo(0, 224); g.fill();
    g.shadowColor = '#e0b37c'; g.shadowBlur = 12;
    for (let i = 0; i < 24; i++) { g.fillStyle = 'rgba(212,177,128,.35)'; g.fillRect(i * 23, 154 + i % 3 * 8, 8, 3); }
  });
  plane(basic(0x9b9b9b, dusk), 32, 12, 3, 4, -25, 0, 0, 'Abendtribüne');
  for (const x of [-2, 9]) {
    cylinder(dark, .06, 6, x, 3, -18);
    box(dark, 1.4, .23, .18, x, 6, -18);
    plane(warm, 1.25, .12, x, 6, -17.9);
  }
  for (const [mat, { geometries, name }] of bag) {
    const clean = geometries.map(g => { const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); return n; });
    const geo = mergeGeometries(clean); clean.forEach(g => g.dispose());
    const mesh = new THREE.Mesh(geo, mat); mesh.name = name;
    mesh.receiveShadow = !simple && mat === floor; group.add(mesh);
  }

  const key = new THREE.DirectionalLight(0xfff3e5, 2.3); key.name = 'Weiches Hauptlicht';
  key.position.set(1, 7, 3); key.target.position.set(0, .5, 0);
  key.castShadow = !simple && quality !== 'potato' && quality !== 'low' && quality?.shadows !== 0;
  key.shadow.mapSize.set(low ? 512 : 1024, low ? 512 : 1024);
  Object.assign(key.shadow.camera, { left: -3.25, right: 3.25, top: 3.25, bottom: -3.25, near: 2, far: 12 });
  key.shadow.camera.updateProjectionMatrix(); key.shadow.bias = -.0002; key.shadow.normalBias = .025; key.shadow.radius = 3;
  const fill = new THREE.HemisphereLight(0xc3d0de, 0x4a4641, 1.15);
  const gate = new THREE.DirectionalLight(0xe4b18b, night ? .5 : .6); gate.position.set(4, 3, -8);
  const lights = [key, fill, gate]; group.add(key.target);

  // Nur unbeleuchtete Flächen für PMREM; geringe Raumhelligkeit verhindert milchige Reflexe.
  env.background = new THREE.Color(0x080a0e);
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 8.5, 14), basic(0x2b3038));
  room.material.side = THREE.BackSide; room.position.y = 2; env.add(room);
  const envPlane = (w, h, x, y, z, color, rx = 0, power = 1) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic(color)); mesh.material.color.multiplyScalar(power);
    mesh.position.set(x, y, z); mesh.rotation.x = rx; env.add(mesh);
  };
  for (const x of [-2.7, 1.8, 4.6]) envPlane(.3, 6.2, x, 4.07, 0, 0xe4ecf2, Math.PI / 2, 9);
  envPlane(3.6, 3.4, 4.05, 1.8, -5.9, night ? 0x8a6a50 : 0x9a8672, 0, 1.6);

  return {
    group, lights, env,
    update(t, dt) {
      if (disposed || !Number.isFinite(t) || !Number.isFinite(dt)) return;
      const second = Math.floor(Math.max(0, t));
      if (second !== lastSecond) { drawMonitor(second); lastSecond = second; }
    },
    dispose() {
      if (disposed) return; disposed = true;
      for (const root of [group, env]) root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      for (const l of lights) { l.removeFromParent(); l.dispose(); }
      group.removeFromParent(); env.removeFromParent(); group.clear(); env.clear();
      bag.clear(); materials.clear(); textures.clear();
    }
  };
}
