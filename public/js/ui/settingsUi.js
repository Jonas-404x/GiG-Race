/*
 * GiG-Race – Einstellungs-Oberfläche (Hauptmenü und Pause teilen sich dieselbe Ansicht).
 * Reiter: Grafik · Ansicht · Ton · Fahrhilfen · Steuerung
 */
import { GFX_PRESETS, applyPreset, detectPreset } from '../settings.js';
import { row as line, stepper, slider as range, toggle, bindControls } from './controls.js';

const TABS = [['gfx', 'Grafik'], ['view', 'Ansicht'], ['sound', 'Ton'], ['assists', 'Fahrhilfen'], ['controls', 'Steuerung']];
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const TAB_ICON = {
  gfx: svg('<rect x="3" y="4.5" width="18" height="12.5" rx="2.5"/><path d="M8.5 20.5h7"/>'),
  view: svg('<path d="M2.5 12S6 5.5 12 5.5 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.8"/>'),
  sound: svg('<path d="M4 9.500v5h3.500l5 4v-13l-5 4Z"/><path d="M16 9a4.200 4.200 0 0 1 0 6M18.700 6.500a8 8 0 0 1 0 11"/>'),
  assists: svg('<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="2"/><path d="M3.800 10.500 10 11.500M20.200 10.500 14 11.500M12 14v6.500"/>'),
  controls: svg('<rect x="2.500" y="6.500" width="19" height="11" rx="5.500"/><path d="M7.500 10v4M5.500 12h4M15 13.500h.01M18 10.800h.01"/>')
};
let currentTab = 'gfx';

const get = (cfg, path) => path.split('.').reduce((o, k) => o?.[k], cfg);
function set(cfg, path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], cfg)[last] = v; }
const pct = (v) => Math.round(v * 100) + ' %';
// Kurzschreibweisen: erst beim Zusammensetzen der Zeile ist der Name des Elements bekannt
const seg = (path, opts) => (label) => stepper(path, opts, label);
const onoff = (path) => (label) => toggle(path, label);
const slider = (path, _cur, min, max, step, fmt) => (label) => range(path, min, max, step, fmt, label);
const row = (label, make, hint) => line(label, make(label), hint);

const FMT = {};
function body(cfg, inRace) {
  const g = cfg.gfx, v = cfg.view, s = cfg.sound, a = cfg.assists;
  FMT['gfx.renderScale'] = pct; FMT['gfx.trees'] = pct; FMT['gfx.drawDist'] = (x) => `${x} m`; FMT['gfx.maxDpr'] = (x) => `${x}×`;
  FMT['view.fov'] = (x) => (x > 0 ? '+' : '') + x + '°'; FMT['view.hudScale'] = pct;
  for (const k of ['engine', 'effects', 'ui', 'opponents', 'gears']) FMT['sound.' + k] = pct;
  FMT.volume = pct;
  FMT['assists.steerAssist'] = (x) => x === 0 ? 'aus' : pct(x); FMT['assists.steerSens'] = pct; FMT['assists.steerSpeed'] = pct;
  FMT['assists.throttleRamp'] = pct; FMT['assists.padDeadzone'] = pct; FMT['assists.padCurve'] = (x) => x.toFixed(1);

  if (currentTab === 'gfx') {
    return `
    <div class="group"><h3>Grafikstufe</h3>
      ${row('Potato-Modus', onoff('gfx._potato'), 'Für alte Schul-PCs. Alles Schwere aus, ein Klick')}
      ${row('Voreinstellung', seg('gfx.preset', Object.entries(GFX_PRESETS).map(([k, p]) => [k, p.label])))}
      <p class="hint" data-gfx-hint></p>${inRace ? '<p class="hint">Einige Änderungen gelten ab dem nächsten Rennen.</p>' : ''}</div>
    <div class="group"><h3>Bild</h3>
      ${row('Renderauflösung', slider('gfx.renderScale', g.renderScale, 0.4, 1, 0.05, pct), 'Weniger = deutlich schneller')}
      ${row('Max. Pixeldichte', slider('gfx.maxDpr', g.maxDpr, 1, 3, 0.25, FMT['gfx.maxDpr']), 'Für hochauflösende Bildschirme')}
      ${row('Kantenglättung', onoff('gfx.antialias', g.antialias), 'Nach Änderung Seite neu laden')}
      ${row('Lichtschein &amp; Farbstimmung', onoff('gfx.post', g.post), 'Aus = schneller')}
      ${row('Bildrate begrenzen', seg('gfx.fpsCap', [[0, 'Frei'], [30, '30'], [60, '60'], [120, '120'], [144, '144']], g.fpsCap), 'Spart Strom und Wärme')}
      ${row('FPS anzeigen', onoff('gfx.showFps', g.showFps))}</div>
    <div class="group"><h3>Welt</h3>
      ${row('Schatten', seg('gfx.shadows', [[0, 'Aus'], [1, 'Normal'], [2, 'Scharf']], g.shadows))}
      ${row('Himmel', seg('gfx.sky', [[true, 'Atmosphäre'], [false, 'Einfach']], g.sky))}
      ${row('Sichtweite', slider('gfx.drawDist', g.drawDist, 600, 6000, 100, FMT['gfx.drawDist']))}
      ${row('Vegetation', slider('gfx.trees', g.trees, 0, 1.7, 0.05, pct))}
      ${row('Geländedetail', seg('gfx.terrain', [[24, 'Grob'], [12, 'Mittel'], [9, 'Fein'], [6, 'Sehr fein']], g.terrain))}
      ${row('Tribünen, Schilder, Banden', onoff('gfx.details', g.details))}</div>
    <div class="group"><h3>Fahrzeuge</h3>
      ${row('Fahrzeugdetail', seg('gfx.carDetail', [[0, 'Niedrig'], [1, 'Normal'], [2, 'Hoch']], g.carDetail), 'Niedrig: immer die einfache Karosserie')}
      ${row('Lackreflexionen', onoff('gfx.reflections', g.reflections))}
      ${row('Einfache Materialien', onoff('gfx.simpleMaterials', g.simpleMaterials), 'Für Onboard-Grafik')}</div>`;
  }
  if (currentTab === 'view') return `
    <div class="group"><h3>Kamera</h3>
      ${row('Startkamera', seg('view.defaultCam', [[0, 'Verfolger'], [1, 'Weit'], [4, 'Cockpit'], [2, 'Haube'], [3, 'Stoßstange']], v.defaultCam))}
      ${row('Sichtfeld', slider('view.fov', v.fov, -10, 20, 1, FMT['view.fov']))}
      ${row('Kamerawackeln', onoff('view.shake', v.shake))}</div>
    <div class="group"><h3>Anzeige</h3>
      ${row('Einheit', seg('view.units', [['kmh', 'km/h'], ['mph', 'mph']], v.units))}
      ${row('HUD-Größe', slider('view.hudScale', v.hudScale, 0.7, 1.4, 0.05, pct))}
      ${row('Streckenkarte', onoff('view.minimap', v.minimap))}
      ${row('Rangliste', onoff('view.leaderboard', v.leaderboard))}
      ${row('Ideallinie', seg('view.racingLine', [['off', 'Aus'], ['brake', 'Nur Bremszonen'], ['full', 'Komplett']], v.racingLine), 'Passt sich deinem Tempo an: Grün = Gas, Gelb = lupfen, Rot = bremsen')}</div>`;
  if (currentTab === 'sound') return `
    <div class="group"><h3>Lautstärke</h3>
      ${row('Gesamt', slider('volume', cfg.volume, 0, 1, 0.01, pct))}
      ${row('Motoren', slider('sound.engine', s.engine, 0, 1.5, 0.05, pct))}
      ${row('Getriebe', slider('sound.gears', s.gears ?? .8, 0, 1.5, 0.05, pct))}
      ${row('Gegner', slider('sound.opponents', s.opponents, 0, 1.5, 0.05, pct))}
      ${row('Reifen, Wind, Kerbs', slider('sound.effects', s.effects, 0, 1.5, 0.05, pct))}
      ${row('Menü und Ansagen', slider('sound.ui', s.ui, 0, 1.5, 0.05, pct))}</div>`;
  if (currentTab === 'assists') return `
    <div class="group"><h3>Schnellwahl</h3>
      ${row('Können', seg('assists._preset', [['rookie', 'Einsteiger'], ['amateur', 'Fortgeschritten'], ['pro', 'Profi'], ['alien', 'Alles aus']]), 'Setzt alle Fahrhilfen auf einmal')}</div>
    <div class="group"><h3>Elektronik</h3>
      ${row('ABS', seg('assists.abs', [[0, 'Aus'], [1, 'Spät'], [2, 'Normal'], [3, 'Stark']], a.abs), 'Verhindert blockierende Räder')}
      ${row('Traktionskontrolle', seg('assists.tc', [[0, 'Aus'], [1, 'Wenig'], [2, 'Normal'], [3, 'Stark']], a.tc), 'Begrenzt durchdrehende Antriebsräder')}
      ${row('Stabilitätsprogramm', seg('assists.esc', [[0, 'Aus'], [1, 'Sport'], [2, 'Voll']], a.esc), 'Nimmt Gas weg und bremst, wenn das Heck kommt')}
      ${row('Bremshilfe', seg('assists.brakeAssist', [[0, 'Aus'], [1, 'Warnung'], [2, 'Automatisch']], a.brakeAssist), 'Bremst vor Kurven mit (Automatisch)')}
      ${row('Getriebe', seg('assists.autoShift', [[true, 'Automatik'], [false, 'Manuell']], a.autoShift))}
      ${row('Boxenbegrenzer automatisch', onoff('assists.autoPitLimiter', a.autoPitLimiter))}</div>
    <div class="group"><h3>Lenkung</h3>
      ${row('Gegenlenk-Hilfe', slider('assists.steerAssist', a.steerAssist, 0, 1, 0.05, FMT['assists.steerAssist']))}
      ${row('Lenkempfindlichkeit', slider('assists.steerSens', a.steerSens, 0.5, 1.5, 0.05, pct))}
      ${row('Lenkgeschwindigkeit (Tastatur)', slider('assists.steerSpeed', a.steerSpeed, 0.5, 2, 0.05, pct))}
      ${row('Gas-/Bremsrampe (Tastatur)', slider('assists.throttleRamp', a.throttleRamp, 0.5, 3, 0.1, pct), 'Höher = Pedale reagieren schneller')}</div>`;
  return `
    <div class="group"><h3>Gamepad</h3>
      ${row('Totzone', slider('assists.padDeadzone', a.padDeadzone, 0, 0.3, 0.01, pct))}
      ${row('Lenk-Kennlinie', slider('assists.padCurve', a.padCurve, 1, 3, 0.1, FMT['assists.padCurve']), '1 = linear, höher = feiner um die Mitte')}
      ${row('Vibration', onoff('assists.vibration', a.vibration))}</div>
    <div class="group"><h3>Tastenbelegung</h3>
      <div class="keys">
        <b></b><b>Solo / Spieler 1</b><b>Spieler 2</b>
        <span>Gas</span><span><kbd>W</kbd> / <kbd>↑</kbd></span><span><kbd>↑</kbd></span>
        <span>Bremse</span><span><kbd>S</kbd> / <kbd>↓</kbd></span><span><kbd>↓</kbd></span>
        <span>Lenken</span><span><kbd>A</kbd> <kbd>D</kbd></span><span><kbd>←</kbd> <kbd>→</kbd></span>
        <span>Handbremse</span><span><kbd>Leertaste</kbd></span><span><kbd>Shift rechts</kbd></span>
        <span>Hoch / Runter</span><span><kbd>E</kbd> <kbd>Q</kbd></span><span><kbd>.</kbd> <kbd>,</kbd></span>
        <span>Kamera (inkl. Cockpit)</span><span><kbd>C</kbd></span><span><kbd>M</kbd></span>
        <span>Rückblick</span><span><kbd>X</kbd></span><span><kbd>-</kbd></span>
        <span>Zurücksetzen</span><span><kbd>R</kbd></span><span><kbd>Rücktaste</kbd></span>
        <span>Pause</span><span><kbd>Esc</kbd></span><span><kbd>Esc</kbd></span>
      </div>
      <p class="hint">Gamepad: RT Gas · LT Bremse · Stick Lenken · A Handbremse · RB/LB Schalten · Y Kamera · X Rückblick · Select Zurücksetzen · Start Pause.</p></div>
    <p class="credits">Streckenverläufe: TUMFTM racetrack-database (LGPL-3.0). Umgebung: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL). Höhen: Terrain Tiles (AWS). Oberflächen und Himmel: Poly Haven (CC0). Alle Sponsoren auf den Autos sind erfunden.</p>`;
}

const ASSIST_PRESETS = {
  rookie: { abs: 3, tc: 3, esc: 2, brakeAssist: 2, autoShift: true, steerAssist: 0.8 },
  amateur: { abs: 2, tc: 2, esc: 1, brakeAssist: 1, autoShift: true, steerAssist: 0.5 },
  pro: { abs: 1, tc: 1, esc: 0, brakeAssist: 0, autoShift: false, steerAssist: 0.15 },
  alien: { abs: 0, tc: 0, esc: 0, brakeAssist: 0, autoShift: false, steerAssist: 0 }
};
function assistPresetOf(a) {
  for (const [k, p] of Object.entries(ASSIST_PRESETS)) if (Object.entries(p).every(([kk, vv]) => a[kk] === vv)) return k;
  return '';
}

/**
 * Einstellungen in root darstellen.
 * onChange(path, cfg) wird nach jeder Änderung aufgerufen (speichern, live anwenden).
 */
export function renderSettingsPanel(root, cfg, { onChange = () => {}, inRace = false } = {}) {
  root.innerHTML = `<nav class="tabs" aria-label="Bereiche">${TABS.map(([k, l]) => `<button type="button" data-tab="${k}">${TAB_ICON[k]}<span>${l}</span></button>`).join('')}</nav><div class="tab-body"></div>`;
  const box = root.querySelector('.tab-body');
  const read = (path) => path === 'gfx.preset' ? detectPreset(cfg.gfx) : path === 'gfx._potato' ? detectPreset(cfg.gfx) === 'potato' : path === 'assists._preset' ? assistPresetOf(cfg.assists) : get(cfg, path);
  const hint = () => {
    const p = detectPreset(cfg.gfx), el = box.querySelector('[data-gfx-hint]');
    if (el) el.textContent = p === 'custom' ? 'Einzelwerte angepasst.' : GFX_PRESETS[p].hint;
  };
  const draw = () => {
    root.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === currentTab)));
    box.innerHTML = body(cfg, inRace);
    box.scrollTop = 0;
    bindControls(box, {
      read,
      write(path, v) {
        if (path === 'gfx.preset') applyPreset(cfg.gfx, v);
        else if (path === 'gfx._potato') applyPreset(cfg.gfx, v ? 'potato' : 'medium');
        else if (path === 'assists._preset') Object.assign(cfg.assists, ASSIST_PRESETS[v]);
        else set(cfg, path, v);
        onChange(path, cfg); hint();
      }
    });
    hint();
  };
  root.querySelector('.tabs').onclick = (e) => {
    const t = e.target.closest('[data-tab]');
    if (t && t.dataset.tab !== currentTab) { currentTab = t.dataset.tab; draw(); }
  };
  draw();
}
