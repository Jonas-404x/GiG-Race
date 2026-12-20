/*
 * GiG-Race – Einstellungen: Grafik-Voreinstellungen (bis „Schul-PC“), Ansicht, Ton, Fahrhilfen, Eingabe.
 * Alles wird lokal gespeichert. Die Werte werden beim Rennstart an Strecke, Autos, Physik und Eingabe weitergegeben.
 */

/** Grafikstufen. potato = läuft auch auf sehr alten Schul-PCs (Onboard-Grafik). */
export const GFX_PRESETS = {
  potato: {
    label: 'Potato', hint: 'Für alte Schul-PCs: halbe Auflösung, kleine Texturen, leichte Autos, keine Schatten, wenig Bäume.',
    renderScale: 0.5, maxDpr: 1, antialias: false, shadows: 0, trees: 0.12, terrain: 24, details: false,
    carDetail: 0, interior: false, reflections: false, simpleMaterials: true, sky: false, post: false, drawDist: 900, fpsCap: 60
  },
  low: {
    label: 'Leistung', hint: 'Für schwache Laptops: weniger Auflösung, keine Schatten, wenige Bäume.',
    renderScale: 0.75, maxDpr: 1, antialias: false, shadows: 0, trees: 0.35, terrain: 12, details: true,
    carDetail: 1, interior: false, reflections: true, simpleMaterials: false, sky: true, post: false, drawDist: 1600, fpsCap: 0
  },
  medium: {
    label: 'Ausgewogen', hint: 'Guter Kompromiss für die meisten PCs.',
    renderScale: 1, maxDpr: 1.25, antialias: true, shadows: 1, trees: 1, terrain: 9, details: true,
    carDetail: 1, interior: true, reflections: true, simpleMaterials: false, sky: true, post: true, drawDist: 2600, fpsCap: 0
  },
  high: {
    label: 'Hoch', hint: 'Scharfe Schatten, volle Auflösung, mehr Vegetation.',
    renderScale: 1, maxDpr: 2, antialias: true, shadows: 2, trees: 1.3, terrain: 6, details: true,
    carDetail: 2, interior: true, reflections: true, simpleMaterials: false, sky: true, post: true, drawDist: 4000, fpsCap: 0
  },
  ultra: {
    label: 'Ultra', hint: 'Für starke Grafikkarten: maximale Sichtweite und Dichte.',
    renderScale: 1, maxDpr: 2.5, antialias: true, shadows: 2, trees: 1.7, terrain: 6, details: true,
    carDetail: 2, interior: true, reflections: true, simpleMaterials: false, sky: true, post: true, drawDist: 6000, fpsCap: 0
  }
};
export const GFX_KEYS = Object.keys(GFX_PRESETS.medium).filter(k => k !== 'label' && k !== 'hint');

export const DEFAULT_SETTINGS = {
  rev: 2,
  gfx: { preset: 'medium', ...strip(GFX_PRESETS.medium), showFps: false },
  view: { fov: 0, shake: true, hudScale: 1, units: 'kmh', minimap: true, leaderboard: true, defaultCam: 0, racingLine: 'full', mirror: true },
  sound: { engine: 1, effects: 1, ui: 1, opponents: 1, gears: 1, gearMixRev: 1 },
  assists: {
    abs: 2,            // 0 aus · 1 spät · 2 normal · 3 früh/stark
    tc: 2,             // 0 aus · 1 wenig · 2 normal · 3 stark
    esc: 1,            // Stabilitätsprogramm: 0 aus · 1 sportlich · 2 voll
    brakeAssist: 0,    // 0 aus · 1 Warnung · 2 automatisch bremsen
    autoShift: true,
    steerAssist: 0.5,  // Gegenlenk-Hilfe 0…1
    steerSens: 1,      // Lenkempfindlichkeit
    steerSpeed: 1,     // Lenkgeschwindigkeit (Tastatur)
    throttleRamp: 1,   // Gas-Rampe (Tastatur)
    padDeadzone: 0.08,
    padCurve: 1.4,     // Lenk-Kennlinie Gamepad (1 = linear)
    vibration: true,
    autoPitLimiter: true
  }
};

function strip(p) { const o = { ...p }; delete o.label; delete o.hint; return o; }

/** Alte Speicherstände (boolesche Fahrhilfen, quality 0–2) übernehmen */
export function migrate(s) {
  const out = structuredClone(DEFAULT_SETTINGS);
  if (s.gfx) { Object.assign(out.gfx, s.gfx); if (s.gfx.post === undefined) out.gfx.post = GFX_PRESETS[s.gfx.preset]?.post ?? false; }
  else if (typeof s.quality === 'number') Object.assign(out.gfx, { preset: ['low', 'medium', 'high'][s.quality] || 'medium', ...strip(GFX_PRESETS[['low', 'medium', 'high'][s.quality] || 'medium']) });
  if (s.view) Object.assign(out.view, s.view);
  if (s.sound) Object.assign(out.sound, s.sound);
  // Alte Getriebepegel einmalig auf den neu abgestimmten Standard setzen; stumm bleibt stumm.
  if ((s.sound?.gearMixRev ?? 0) < 1 && out.sound.gears > 0) out.sound.gears = 1;
  out.sound.gearMixRev = 1;
  const a = { ...s.assists };
  // Neues Fahrverhalten: einmalig Stabilitätsprogramm und Ideallinie einschalten, danach gilt die Wahl des Spielers
  if (s.rev !== 2) { out.view.racingLine = 'full'; if (!a.esc) delete a.esc; }
  out.rev = 2;
  for (const k of Object.keys(out.assists)) if (a[k] !== undefined) out.assists[k] = a[k];
  if (typeof a.abs === 'boolean') out.assists.abs = a.abs ? 2 : 0;
  if (typeof a.tc === 'boolean') out.assists.tc = a.tc ? 2 : 0;
  if (typeof a.steerAssist === 'boolean') out.assists.steerAssist = a.steerAssist ? 0.5 : 0;
  return out;
}

/** Grafikstufe setzen (überschreibt alle Einzelwerte) */
export function applyPreset(gfx, name) {
  const p = GFX_PRESETS[name]; if (!p) return gfx;
  Object.assign(gfx, strip(p), { preset: name });
  return gfx;
}
/** Hat der Spieler Einzelwerte verändert? → „Benutzerdefiniert“ */
export function detectPreset(gfx) {
  for (const [name, p] of Object.entries(GFX_PRESETS)) if (GFX_KEYS.every(k => p[k] === gfx[k])) return name;
  return 'custom';
}
/** Erster Start: schwache Grafik am Namen erkennen (Software-Grafik, alte Onboard-Chips) */
export function guessPreset(gl) {
  let name = '';
  try { const x = gl.getExtension('WEBGL_debug_renderer_info'); name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* verborgen */ }
  const cores = navigator.hardwareConcurrency || 4, ram = navigator.deviceMemory || 8;
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'potato';
  if (/intel.*(hd graphics|gma)|mali-[t4]|adreno.*[345]\d\d\b|radeon.*r[2-5]\b/i.test(name)) return ram <= 4 || cores <= 4 ? 'potato' : 'low';
  if (/intel/i.test(name) || ram <= 4) return 'low';
  return 'medium';
}
/** Grober Qualitätsindex für ältere Stellen im Code (0 niedrig … 2 hoch) */
export function qualityIndex(gfx) {
  return gfx.shadows >= 2 ? 2 : gfx.shadows === 1 ? 1 : 0;
}
