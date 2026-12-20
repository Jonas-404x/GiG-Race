/*
 * GiG-Race – Bilder und Geodaten einer Strecke laden.
 * Texturen und Himmel: Poly Haven (CC0). Gelände, Wälder, Gebäude: public/tracks/<id>.json (© OpenStreetMap-Mitwirkende, AWS Terrain Tiles).
 * Schwache Rechner bekommen kleine Fassungen aus img/tex/s.
 */
import * as THREE from 'three';

const kept = new Map();      // Adresse → Promise<Texture>, bleibt für die nächste Strecke liegen
const places = new Map();    // Strecken-ID → Promise<Geodaten>

function texture(url, srgb, wrap) {
  const key = url + srgb + wrap;
  if (!kept.has(key)) {
    kept.set(key, new THREE.TextureLoader().loadAsync(url).then(t => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.userData.keep = true;                 // dispose der Szene lässt gemeinsame Bilder in Ruhe
      return t;
    }).catch(e => { kept.delete(key); throw e; }));
  }
  return kept.get(key);
}

/** Feld der Bodenarten entpacken: 0 Wiese, 1 Wald, 2 Wasser, 3 Acker, 4 Siedlung, 5 Sand, 6 Straße, 7 Gebüsch */
export function unpackPlace(d) {
  const land = new Uint8Array(d.w * d.hh);
  let k = 0;
  for (let i = 0; i < d.rle.length; i += 2) { land.fill(d.rle[i], k, k + d.rle[i + 1]); k += d.rle[i + 1]; }
  return { ...d, rle: null, land, height: Float32Array.from(d.h, v => v / 10) };
}

export async function loadTrackAssets(id, gfx, tod) {
  const weak = !!gfx.simpleMaterials, dir = '/img/tex/' + (weak ? 's/' : '');
  if (!places.has(id)) places.set(id, fetch(`/tracks/${id}.json`).then(r => { if (!r.ok) throw new Error('Streckendaten fehlen: ' + id); return r.json(); }).then(unpackPlace).catch(e => { places.delete(id); throw e; }));
  const t = (n, srgb = true, wrap = true) => texture(dir + n + '.webp', srgb, wrap);
  const [place, asphalt, grass, gravel, concrete, trees, sky, asphaltN, grassN] = await Promise.all([
    places.get(id), t('asphalt'), t('grass'), t('gravel'), t('concrete'), t('trees', true, false), t('sky_' + tod, true, false),
    weak || !gfx.details ? null : t('asphalt_n', false), weak || !gfx.details ? null : t('grass_n', false)
  ]);
  return { place, asphalt, grass, gravel, concrete, trees, sky, asphaltN, grassN };
}
