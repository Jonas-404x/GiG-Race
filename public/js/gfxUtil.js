/*
 * GiG-Race – Grafik-Hilfen für schwache Rechner.
 * simplifyMaterials: ersetzt physikalische Materialien durch Lambert (pro Pixel nur einfache Beleuchtung).
 */
import * as THREE from 'three';

const cache = new WeakMap();
function toLambert(m) {
  if (!m || m.isMeshLambertMaterial || m.isMeshBasicMaterial || m.isShaderMaterial || m.isRawShaderMaterial) return m;
  if (!(m.isMeshStandardMaterial || m.isMeshPhongMaterial)) return m;
  if (cache.has(m)) return cache.get(m);
  const l = new THREE.MeshLambertMaterial({
    color: m.color ? m.color.clone() : 0xffffff,
    map: m.map || null,
    emissive: m.emissive ? m.emissive.clone() : 0x000000,
    emissiveMap: m.emissiveMap || null,
    emissiveIntensity: m.emissiveIntensity ?? 1,
    vertexColors: m.vertexColors,
    transparent: m.transparent, opacity: m.opacity, side: m.side,
    depthWrite: m.depthWrite,
    polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits
  });
  // Metall wirkt ohne Spiegelung zu hell → etwas abdunkeln
  if (m.metalness > 0.5) l.color.multiplyScalar(0.6);
  // Emissive-Stärke weiter steuerbar halten (Bremslicht, Scheinwerfer)
  Object.defineProperty(m, '_lambert', { value: l, configurable: true });
  cache.set(m, l);
  return l;
}

/** Alle Materialien eines Objektbaums vereinfachen. Gibt eine Funktion zurück, die Emissive-Änderungen spiegelt. */
export function simplifyMaterials(root) {
  root.traverse(o => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    if (!Array.isArray(o.material)) o.userData.srcMat = o.material;
    o.material = Array.isArray(o.material) ? o.material.map(toLambert) : toLambert(o.material);
    o.castShadow = false; o.receiveShadow = false;
  });
}
/** Für Materialien, deren Emission zur Laufzeit wechselt (Bremslicht): Lambert-Kopie nachziehen */
export function syncEmissive(m) {
  if (m && m._lambert) m._lambert.emissiveIntensity = m.emissiveIntensity;
}
