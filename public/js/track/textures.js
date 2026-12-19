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

export function surfaceMaps() {
  const random = randomSeed(7163), size = 512;
  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i++) heights[i] = random();
  const image = (kind) => canvasTexture(size, size, g => {
    const data = g.createImageData(size, size), pixels = data.data;
    for (let i = 0; i < heights.length; i++) {
      const v = heights[i], k = i * 4;
      if (kind === 'normal') {
        pixels[k] = 128 + (v - heights[(i + 1) % heights.length]) * 32;
        pixels[k + 1] = 128 + (v - heights[(i + size) % heights.length]) * 32;
        pixels[k + 2] = 252;
      } else {
        const c = kind === 'rough' ? 202 + v * 48 : 67 + v * 28;
        pixels[k] = c; pixels[k + 1] = c + (kind === 'color' ? 1 : 0); pixels[k + 2] = c + (kind === 'color' ? 3 : 0);
      }
      pixels[k + 3] = 255;
    }
    g.putImageData(data, 0, 0);
  }, kind !== 'color');
  return { map: image('color'), normalMap: image('normal'), roughnessMap: image('rough') };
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

export function waveNormal() {
  return canvasTexture(256, 256, g => {
    const image = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const k = (y * 256 + x) * 4;
      image.data[k] = 128 + Math.cos(x * Math.PI / 32 + Math.sin(y * Math.PI / 32)) * 30;
      image.data[k + 1] = 128 + Math.sin(y * Math.PI / 16 + x * Math.PI / 64) * 35;
      image.data[k + 2] = 245; image.data[k + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  }, true);
}
