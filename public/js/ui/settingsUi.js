/*
 * GiG-Race – Einstellungs-Oberfläche (Hauptmenü und Pause teilen sich dieselbe Ansicht).
 * Reiter: Grafik · Ansicht · Ton · Fahrhilfen · Steuerung
 */
import { GFX_PRESETS, applyPreset, detectPreset } from '../settings.js';

const TABS = [['gfx', 'Grafik'], ['view', 'Ansicht'], ['sound', 'Ton'], ['assists', 'Fahrhilfen'], ['controls', 'Steuerung']];
let currentTab = 'gfx';

const get = (cfg, path) => path.split('.').reduce((o, k) => o?.[k], cfg);
function set(cfg, path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], cfg)[last] = v; }
const parse = (v) => v === 'true' ? true : v === 'false' ? false : (v !== '' && !isNaN(+v)) ? +v : v;

function seg(path, opts, cur) {
  return `<div class="seg" data-path="${path}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function onoff(path, cur) { return seg(path, [[true, 'An'], [false, 'Aus']], cur); }
function slider(path, cur, min, max, step, fmt) {
  return `<div class="slider"><input type="range" data-path="${path}" min="${min}" max="${max}" step="${step}" value="${cur}"><output>${fmt(cur)}</output></div>`;
}
const pct = (v) => Math.round(v * 100) + ' %';
function row(label, ctrl, hint = '') {
  return `<div class="opt"><label>${label}${hint ? `<small>${hint}</small>` : ''}</label>${ctrl}</div>`;
}

const FMT = {};
function body(cfg, inRace) {
  const g = cfg.gfx, v = cfg.view, s = cfg.sound, a = cfg.assists;
  FMT['gfx.renderScale'] = pct; FMT['gfx.trees'] = pct; FMT['gfx.drawDist'] = (x) => `${x} m`; FMT['gfx.maxDpr'] = (x) => `${x}×`;
  FMT['view.fov'] = (x) => (x > 0 ? '+' : '') + x + '°'; FMT['view.hudScale'] = pct;
  for (const k of ['engine', 'effects', 'ui', 'opponents']) FMT['sound.' + k] = pct;
  FMT.volume = pct;
  FMT['assists.steerAssist'] = (x) => x === 0 ? 'aus' : pct(x); FMT['assists.steerSens'] = pct; FMT['assists.steerSpeed'] = pct;
  FMT['assists.throttleRamp'] = pct; FMT['assists.padDeadzone'] = pct; FMT['assists.padCurve'] = (x) => x.toFixed(1);

  if (currentTab === 'gfx') {
    const preset = detectPreset(g);
    const presetHint = preset === 'custom' ? 'Einzelwerte angepasst.' : GFX_PRESETS[preset].hint;
    return `
    <div class="card"><h3>Grafikstufe</h3>
      ${seg('gfx.preset', [...Object.entries(GFX_PRESETS).map(([k, p]) => [k, p.label]), ...(preset === 'custom' ? [['custom', 'Eigene']] : [])], preset)}
      <p class="hint">${presetHint}${inRace ? ' Einige Änderungen gelten ab dem nächsten Rennen.' : ''}</p></div>
    <div class="card"><h3>Bild</h3>
      ${row('Renderauflösung', slider('gfx.renderScale', g.renderScale, 0.4, 1, 0.05, pct), 'Weniger = deutlich schneller')}
      ${row('Max. Pixeldichte', slider('gfx.maxDpr', g.maxDpr, 1, 3, 0.25, FMT['gfx.maxDpr']), 'Für hochauflösende Bildschirme')}
      ${row('Kantenglättung', onoff('gfx.antialias', g.antialias), 'Nach Änderung Seite neu laden')}
      ${row('Lichtschein &amp; Farbstimmung', onoff('gfx.post', g.post), 'Aus = schneller')}
      ${row('Bildrate begrenzen', seg('gfx.fpsCap', [[0, 'Frei'], [30, '30'], [60, '60'], [120, '120'], [144, '144']], g.fpsCap), 'Spart Strom und Wärme')}
      ${row('FPS anzeigen', onoff('gfx.showFps', g.showFps))}</div>
    <div class="card"><h3>Welt</h3>
      ${row('Schatten', seg('gfx.shadows', [[0, 'Aus'], [1, 'Normal'], [2, 'Scharf']], g.shadows))}
      ${row('Himmel', seg('gfx.sky', [[true, 'Atmosphäre'], [false, 'Einfach']], g.sky))}
      ${row('Sichtweite', slider('gfx.drawDist', g.drawDist, 600, 6000, 100, FMT['gfx.drawDist']))}
      ${row('Vegetation', slider('gfx.trees', g.trees, 0, 1.7, 0.05, pct))}
      ${row('Geländedetail', seg('gfx.terrain', [[24, 'Grob'], [12, 'Mittel'], [9, 'Fein'], [6, 'Sehr fein']], g.terrain))}
      ${row('Tribünen, Schilder, Banden', onoff('gfx.details', g.details))}</div>
    <div class="card"><h3>Fahrzeuge</h3>
      ${row('Fahrzeugdetail', seg('gfx.carDetail', [[0, 'Niedrig'], [1, 'Normal'], [2, 'Hoch']], g.carDetail), 'Niedrig: immer die einfache Karosserie')}
      ${row('Lackreflexionen', onoff('gfx.reflections', g.reflections))}
      ${row('Einfache Materialien', onoff('gfx.simpleMaterials', g.simpleMaterials), 'Für Onboard-Grafik')}</div>`;
  }
  if (currentTab === 'view') return `
    <div class="card"><h3>Kamera</h3>
      ${row('Startkamera', seg('view.defaultCam', [[0, 'Verfolger'], [1, 'Weit'], [4, 'Cockpit'], [2, 'Haube'], [3, 'Stoßstange']], v.defaultCam))}
      ${row('Sichtfeld', slider('view.fov', v.fov, -10, 20, 1, FMT['view.fov']))}
      ${row('Kamerawackeln', onoff('view.shake', v.shake))}</div>
    <div class="card"><h3>Anzeige</h3>
      ${row('Einheit', seg('view.units', [['kmh', 'km/h'], ['mph', 'mph']], v.units))}
      ${row('HUD-Größe', slider('view.hudScale', v.hudScale, 0.7, 1.4, 0.05, pct))}
      ${row('Streckenkarte', onoff('view.minimap', v.minimap))}
      ${row('Rangliste', onoff('view.leaderboard', v.leaderboard))}
      ${row('Ideallinie', seg('view.racingLine', [['off', 'Aus'], ['brake', 'Nur Bremszonen'], ['full', 'Komplett']], v.racingLine), 'Passt sich deinem Tempo an: Grün = Gas, Gelb = lupfen, Rot = bremsen')}</div>`;
  if (currentTab === 'sound') return `
    <div class="card"><h3>Lautstärke</h3>
      ${row('Gesamt', slider('volume', cfg.volume, 0, 1, 0.01, pct))}
      ${row('Motoren', slider('sound.engine', s.engine, 0, 1.5, 0.05, pct))}
      ${row('Gegner', slider('sound.opponents', s.opponents, 0, 1.5, 0.05, pct))}
      ${row('Reifen, Wind, Kerbs', slider('sound.effects', s.effects, 0, 1.5, 0.05, pct))}
      ${row('Menü und Ansagen', slider('sound.ui', s.ui, 0, 1.5, 0.05, pct))}</div>`;
  if (currentTab === 'assists') return `
    <div class="card"><h3>Schnellwahl</h3>
      ${seg('assists._preset', [['rookie', 'Einsteiger'], ['amateur', 'Fortgeschritten'], ['pro', 'Profi'], ['alien', 'Alles aus']], assistPresetOf(a))}
      <p class="hint">Setzt alle Fahrhilfen auf einmal. Darunter jede Hilfe einzeln.</p></div>
    <div class="card"><h3>Elektronik</h3>
      ${row('ABS', seg('assists.abs', [[0, 'Aus'], [1, 'Spät'], [2, 'Normal'], [3, 'Stark']], a.abs), 'Verhindert blockierende Räder')}
      ${row('Traktionskontrolle', seg('assists.tc', [[0, 'Aus'], [1, 'Wenig'], [2, 'Normal'], [3, 'Stark']], a.tc), 'Begrenzt durchdrehende Antriebsräder')}
      ${row('Stabilitätsprogramm', seg('assists.esc', [[0, 'Aus'], [1, 'Sport'], [2, 'Voll']], a.esc), 'Nimmt Gas weg und bremst, wenn das Heck kommt')}
      ${row('Bremshilfe', seg('assists.brakeAssist', [[0, 'Aus'], [1, 'Warnung'], [2, 'Automatisch']], a.brakeAssist), 'Bremst vor Kurven mit (Automatisch)')}
      ${row('Getriebe', seg('assists.autoShift', [[true, 'Automatik'], [false, 'Manuell']], a.autoShift))}
      ${row('Boxenbegrenzer automatisch', onoff('assists.autoPitLimiter', a.autoPitLimiter))}</div>
    <div class="card"><h3>Lenkung</h3>
      ${row('Gegenlenk-Hilfe', slider('assists.steerAssist', a.steerAssist, 0, 1, 0.05, FMT['assists.steerAssist']))}
      ${row('Lenkempfindlichkeit', slider('assists.steerSens', a.steerSens, 0.5, 1.5, 0.05, pct))}
      ${row('Lenkgeschwindigkeit (Tastatur)', slider('assists.steerSpeed', a.steerSpeed, 0.5, 2, 0.05, pct))}
      ${row('Gas-/Bremsrampe (Tastatur)', slider('assists.throttleRamp', a.throttleRamp, 0.5, 3, 0.1, pct), 'Höher = Pedale reagieren schneller')}</div>`;
  return `
    <div class="card"><h3>Gamepad</h3>
      ${row('Totzone', slider('assists.padDeadzone', a.padDeadzone, 0, 0.3, 0.01, pct))}
      ${row('Lenk-Kennlinie', slider('assists.padCurve', a.padCurve, 1, 3, 0.1, FMT['assists.padCurve']), '1 = linear, höher = feiner um die Mitte')}
      ${row('Vibration', onoff('assists.vibration', a.vibration))}</div>
    <div class="card"><h3>Tastenbelegung</h3>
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
      <p class="hint">Gamepad: RT Gas · LT Bremse · Stick Lenken · A Handbremse · RB/LB Schalten · Y Kamera · X Rückblick · Select Zurücksetzen · Start Pause.</p></div>`;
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
  const draw = () => {
    root.innerHTML = `<nav class="tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === currentTab ? 'on' : ''}">${l}</button>`).join('')}</nav>
      <div class="tab-body">${body(cfg, inRace)}</div>`;
  };
  draw();
  root.onclick = (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { currentTab = t.dataset.tab; draw(); return; }
    const b = e.target.closest('.seg button'); if (!b) return;
    const path = b.parentElement.dataset.path, v = parse(b.dataset.v);
    if (path === 'gfx.preset') { if (v !== 'custom') applyPreset(cfg.gfx, v); }
    else if (path === 'assists._preset') Object.assign(cfg.assists, ASSIST_PRESETS[v]);
    else set(cfg, path, v);
    onChange(path, cfg); draw();
  };
  root.oninput = (e) => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    const path = r.dataset.path, v = parse(r.value);
    set(cfg, path, v);
    const out = r.nextElementSibling; if (out && FMT[path]) out.textContent = FMT[path](v);
    onChange(path, cfg);
  };
  root.onchange = (e) => { if (e.target.closest('input[type=range]') && e.target.dataset.path.startsWith('gfx.')) draw(); };
}
