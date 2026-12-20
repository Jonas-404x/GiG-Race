import * as THREE from 'three';
import { randomSeed } from './sceneryPlan.js';

export function canvasTexture(w, h, draw, data = false) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function fenceMaterial() {
  const map = canvasTexture(128, 128, g => {
    g.clearRect(0, 0, 128, 128); g.strokeStyle = '#b7c3c6'; g.lineWidth = 1.3;
    for (let i = -128; i < 256; i += 16) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i - 128, 128); g.stroke();
    }
  });
  // Basic bleibt auch beim Lambert-Ersatz transparent; keine Shader-Anpassung nötig.
  return new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide, depthWrite: false, color: 0x8d9092, opacity: 0.75 });
}

export function signMaterial(night) {
  const map = canvasTexture(1024, 512, g => {
    g.fillStyle = '#101d2c'; g.fillRect(0, 0, 1024, 512);
    const labels = ['VELORA', 'APEXORA', '100', '200', '300', 'RACE CONTROL', 'GiG LIVE', 'PIT LANE'];
    labels.forEach((text, i) => {
      const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
      g.fillStyle = i === 0 ? '#e95126' : i < 2 ? '#0a6573' : '#e8e9df'; g.fillRect(x + 4, y + 4, 504, 120);
      g.fillStyle = i < 2 ? '#fff5cb' : '#142332'; g.font = 'bold 52px sans-serif'; g.textAlign = 'center';
      g.fillText(text, x + 256, y + 82);
    });
  });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: night ? 0.8 : 0.08, roughness: 0.65, side: THREE.DoubleSide });
  // Rückseite: Schrift innerhalb ihres Feldes umdrehen, damit sie von beiden Seiten lesbar ist
  mat.onBeforeCompile = (sh) => {
    const flip = 'vec2 signUv = vMapUv; if ( ! gl_FrontFacing ) signUv.x = floor( vMapUv.x * 2. ) * .5 + .5 - fract( vMapUv.x * 2. ) * .5;\n';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', flip + THREE.ShaderChunk.map_fragment.replaceAll('vMapUv', 'signUv'))
      .replace('#include <emissivemap_fragment>', THREE.ShaderChunk.emissivemap_fragment.replaceAll('vEmissiveMapUv', 'signUv'));
  };
  return mat;
}

