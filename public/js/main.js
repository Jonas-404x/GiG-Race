/*
 * GiG-Race – Einstieg: Renderer, Showroom, Menüs, Garage, Rennsetup, Online-Lobby, Rennstart.
 */
import * as THREE from 'three';
import { Post } from './post.js';
import { CARS, getCar, PAINT_PRESETS } from './cars/specs.js';
import { buildCarModel, setCarEnvMap, preloadCar } from './cars/carModel.js';
import { TRACKS } from './track/trackData.js';
import { Track } from './track/track.js';
import { PlayerInput } from './game/input.js';
import { Race } from './game/race.js';
import { fmtTime, escapeHtml } from './game/hud.js';
import { audio } from './audio/engineAudio.js';
import { Net } from './net/net.js';
import { DEFAULT_SETTINGS, migrate } from './settings.js';
import { renderSettingsPanel } from './ui/settingsUi.js';

/* ================================================================ Zustand */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const STORE = 'gt3io.v1';
const BOT_NAMES = ['Marchetti', 'Okafor', 'Lindqvist', 'Tanaka', 'Duarte', 'Novak', 'Brennan', 'Haddad', 'Kowalski', 'Moreau', 'Silva', 'Varga', 'Whitfield', 'Castellano'];

const defaults = {
  name: 'Fahrer',
  choice: [{ car: 'lp770', color: '#2a2e33', accent: '#e0a800', number: 7 }, { car: 'm3', color: '#8c1216', accent: '#20242a', number: 21 }],
  race: { track: 'valle', mode: 'laps', laps: 5, minutes: 15, bots: 7, botLevel: 1, tireWear: 1, mandatoryPit: false, collisions: true, timeOfDay: 'day', finishWait: 60 },
  volume: 0.5
};
let cfg = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || '{}');
    // Alte Standardfarben einmalig gegen die neuen tauschen, selbst gewählte bleiben
    if (s.rev !== 2) for (const c of s.choice || []) if (c && ['#e8e8e4', '#1c69d4'].includes(c.color)) { delete c.color; delete c.accent; }
    return {
      ...defaults, ...s,
      choice: [{ ...defaults.choice[0], ...(s.choice?.[0] || {}) }, { ...defaults.choice[1], ...(s.choice?.[1] || {}) }],
      race: { ...defaults.race, ...(s.race || {}) },
      ...migrate(s)   // gfx, view, sound, assists (inkl. alter Speicherstände)
    };
  } catch { return { ...structuredClone(defaults), ...structuredClone(DEFAULT_SETTINGS) }; }
}
function save() { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch { /* privater Modus */ } }

const app = {
  mode: 'single',      // single | split | online
  garageSlot: 0,       // welcher Spieler gerade in der Garage ist
  garageReturn: null,  // Ziel nach der Garage
  history: [],
  race: null,
  lastRaceArgs: null,
  lobby: null,
  ready: false
};

/* ================================================================ Renderer & Showroom */
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: cfg.gfx.antialias, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
const post = new Post(renderer);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

/** Fotostudio zum Spiegeln: dunkler Raum mit großen Lichtflächen, so zeichnen sich die Linien des Autos ab */
function studio() {
  const s = new THREE.Scene();
  const add = (w, h, x, y, z, k, tint = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0.5, 0); s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.BoxGeometry(24, 12, 24), new THREE.MeshBasicMaterial({ color: 0x15171b, side: THREE.BackSide })));
  add(5, 12, 0, 5.6, 0.01, 5.5);                                 // große Lichtdecke
  add(1, 9, -6, 4, 4, 7, 0xfff0e0); add(1, 9, 6, 4, -4, 5, 0xdfe9ff);
  add(11, 1.1, 0, 2.2, 9.5, 5); add(11, 1.1, 0, 2.2, -9.5, 4, 0xe6eeff);
  add(1.1, 7, 10, 2.5, 3, 3.5); add(1.1, 7, -10, 2.5, -3, 3.5);
  add(22, 22, 0, -3, 0.01, 0.06);
  return s;
}

const show = {
  scene: new THREE.Scene(),
  cam: new THREE.PerspectiveCamera(32, 1, 0.1, 200),
  car: null, carKey: '', rot: -0.6, rotVel: 0.18, drag: false, lastX: 0, focusX: 0, focusTarget: 0
};
{
  const pm = new THREE.PMREMGenerator(renderer);
  show.env = pm.fromScene(studio(), 0.02).texture;
  pm.dispose();
  show.scene.environment = show.env;
  show.scene.background = new THREE.Color(0x0b0d10);
  show.scene.fog = new THREE.Fog(0x0b0d10, 14, 40);
  // Boden mit weichem Spot-Verlauf
  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(256, 256, 10, 256, 256, 256);
    gr.addColorStop(0, '#3a3f48'); gr.addColorStop(0.45, '#1a1d22'); gr.addColorStop(1, '#0b0d10');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(225,6,0,0.55)'; g.lineWidth = 3;
    g.beginPath(); g.arc(256, 256, 150, 0, Math.PI * 2); g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.1, envMap: show.env, envMapIntensity: 0.22 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  show.scene.add(floor);
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(4, 8, 5); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  key.shadow.radius = 4;
  show.scene.add(key);
  const rim = new THREE.DirectionalLight(0xff4030, 0.2); rim.position.set(-6, 3, -5); show.scene.add(rim);
  show.scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x101012, 0.35));
  show.turn = new THREE.Group(); show.scene.add(show.turn);
}

async function showroomCar(choice) {
  const key = `${choice.car}|${choice.color}|${choice.accent}|${choice.number}`;
  if (key === show.carKey) return;
  show.carKey = key;
  const spec = getCar(choice.car);
  try { await preloadCar(spec.id, true); } catch { show.carKey = ''; toast('Auto konnte nicht geladen werden. Internet prüfen und erneut wählen.', 4000); return; }
  if (show.carKey !== key || app.race) return;   // inzwischen anderes Auto gewählt oder Rennen gestartet
  if (show.car) { show.turn.remove(show.car.root); show.car.dispose(); }
  setCarEnvMap(show.env);
  const m = buildCarModel(spec, { color: choice.color, accent: choice.accent, number: choice.number });
  // Räder auf Boden stellen: syncSimple mit Ruheposition
  m.syncSimple(m.root.position, new THREE.Quaternion(), 0, 0, false);
  m.root.position.set(0, spec.phys.cgHeight + 0.02, 0);
  show.turn.add(m.root);
  show.car = m;
  show.carLen = spec.phys.length;
}

function resizeShowroom() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Math.min(1.5, cfg.gfx.maxDpr)) * Math.max(0.6, cfg.gfx.renderScale));
  renderer.setSize(w, h, false);
  show.cam.aspect = w / h;
  show.cam.updateProjectionMatrix();
}
addEventListener('resize', () => { if (!app.race) resizeShowroom(); });

/* Auto von Hand drehen: überall ziehen, wo kein Bedienelement liegt (die Menüs liegen über der Zeichenfläche) */
addEventListener('pointerdown', (e) => {
  if (app.race || e.button !== 0 || !['menu', 'garage'].includes(currentScreen())) return;
  if (e.target.closest('button, input, select, a, label, .car-list, .paint, .bar, .overlay')) return;
  show.drag = true; show.lastX = e.clientX; show.rotVel = 0; show.rest = 4;
  document.body.classList.add('turning');
});
addEventListener('pointermove', (e) => {
  if (!show.drag) return;
  const dx = e.clientX - show.lastX; show.lastX = e.clientX;
  show.rot += dx * 0.008; show.rotVel = Math.max(-5, Math.min(5, dx * 0.3));
});
for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, () => { show.drag = false; document.body.classList.remove('turning'); });

let showT = performance.now();
function showroomLoop(now) {
  if (app.race) return;
  requestAnimationFrame(showroomLoop);
  const dt = Math.min(0.05, (now - showT) / 1000); showT = now;
  // Nach dem Loslassen ausrollen und kurz stehen bleiben, erst dann dreht sich das Auto wieder von allein
  if (!show.drag) { show.rest = Math.max(0, (show.rest || 0) - dt); show.rotVel += ((show.rest > 0 ? 0 : 0.18) - show.rotVel) * Math.min(1, dt * 2.5); show.rot += show.rotVel * dt; }
  show.turn.rotation.y = show.rot;
  // Kamera-Ausschnitt je nach Screen (Menü: Auto rechts, Garage: Mitte)
  const scr = currentScreen();
  const wide = innerWidth / innerHeight;
  show.focusTarget = scr === 'menu' ? -Math.min(2.3, 1.1 * wide) : scr === 'garage' ? 0.0 : -0.8;
  show.focusX += (show.focusTarget - show.focusX) * Math.min(1, dt * 3);
  const dist = (show.carLen || 4.6) * (wide < 1.2 ? 2.4 : 1.75);
  show.cam.position.set(show.focusX + dist * 0.62, 1.55, dist * 0.78);
  show.cam.lookAt(show.focusX, 0.45, 0);
  post.render([{ scene: show.scene, camera: show.cam, rect: { x: 0, y: 0, w: innerWidth, h: innerHeight } }], innerWidth, innerHeight, { on: cfg.gfx.post, samples: cfg.gfx.antialias ? 4 : 0 });
}
function startShowroom() {
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  resizeShowroom();
  setCarEnvMap(show.env);
  show.carKey = '';
  showroomCar(cfg.choice[app.garageSlot] || cfg.choice[0]);
  showT = performance.now();
  requestAnimationFrame(showroomLoop);
}

/* ================================================================ Screens */
function currentScreen() { const a = $('.screen.active'); return a ? a.id.replace('scr-', '') : ''; }
function go(name, push = true) {
  const cur = currentScreen();
  if (push && cur && cur !== name) app.history.push(cur);
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-' + name));
  if (name === 'garage') renderGarage();
  if (name === 'setup') renderSetup();
  if (name === 'settings') renderSettings();
  if (name === 'menu') { app.history = []; showroomCar(cfg.choice[0]); }
}
function back() {
  const prev = app.history.pop();
  if (currentScreen() === 'garage' && app.mode === 'split' && app.garageSlot === 1) { app.garageSlot = 0; renderGarage(); return; }
  if (currentScreen() === 'lobby') return leaveLobby();
  go(prev || 'menu', false);
}
function overlay(id, on) { $('#' + id).classList.toggle('active', on); }
let toastT = 0;
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { audio.init(); audio.setMasterVolume(cfg.volume); audio.playUi('click'); }
  const goBtn = e.target.closest('[data-go]');
  if (goBtn) {
    const m = goBtn.dataset.go;
    if (m === 'settings') return go('settings');
    app.mode = m;
    app.garageSlot = 0;
    go('garage');
  }
  if (e.target.closest('[data-back]')) back();
});

/* ================================================================ Garage */
function statBars(spec) {
  const p = spec.phys;
  const hp = Math.round(p.peakPower / 745.7);
  const kmh = Math.round(p.topSpeed * 3.6);
  const ptw = p.peakPower / p.mass;
  const drive = p.drive === 'AWD' ? 'Allrad' : p.drive === 'FWD' ? 'Front' : 'Heck';
  const grip = p.tire.mu * (1 + p.aero.clA * 0.12);
  const S = (label, val, w) => `<div class="stat"><span>${label}</span><b>${val}</b><i style="--w:${Math.round(Math.max(0.08, Math.min(1, w)) * 100)}%"></i></div>`;
  return S('Leistung', hp + ' PS', hp / 1100) + S('Spitze', kmh + ' km/h', (kmh - 180) / 200) + S('Gewicht', p.mass + ' kg', 1 - (p.mass - 1100) / 700)
    + S('Grip', grip.toFixed(2), (grip - 1) / 1.0) + S('Antrieb', drive, ptw / 700);
}

function renderGarage() {
  const slot = app.garageSlot;
  const ch = cfg.choice[slot];
  $('#garage-title').textContent = app.mode === 'split' ? `Garage – Spieler ${slot + 1}` : 'Garage';
  $('#garage-next').textContent = app.garageReturn === 'lobby' ? 'Übernehmen ›' : (app.mode === 'split' && slot === 0) ? 'Spieler 2 ›' : app.mode === 'online' ? 'Weiter zu Online ›' : 'Weiter ›';
  $('#g-name').value = slot === 0 ? cfg.name : (cfg.name2 || 'Spieler 2');
  $('#g-number').value = ch.number;
  $('#car-list').innerHTML = CARS.map(c => `<button class="car-item${c.id === ch.car ? ' sel' : ''}" data-car="${c.id}"><b>${escapeHtml(c.name)}</b><em>${escapeHtml(c.category)}</em><small>${Math.round(c.phys.peakPower / 745.7)} PS · ${c.phys.mass} kg · ${c.phys.drive === 'AWD' ? 'Allrad' : 'Heck'}</small></button>`).join('');
  const spec = getCar(ch.car);
  $('#car-cat').textContent = spec.category;
  $('#car-name').textContent = spec.name;
  $('#car-desc').textContent = spec.desc;
  $('#car-stats').innerHTML = statBars(spec);
  const sw = (id, cur) => { $(id).innerHTML = PAINT_PRESETS.map(c => `<button data-c="${c}" style="background:${c}" class="${c.toLowerCase() === cur.toLowerCase() ? 'sel' : ''}" title="${c}"></button>`).join(''); };
  sw('#sw-color', ch.color); sw('#sw-accent', ch.accent);
  $('#c-color').value = ch.color; $('#c-accent').value = ch.accent;
  showroomCar(ch);
}

$('#car-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-car]'); if (!b) return;
  const ch = cfg.choice[app.garageSlot];
  const prevSpec = getCar(ch.car);
  ch.car = b.dataset.car;
  // Standardfarbe übernehmen, wenn die alte noch die Standardfarbe war
  const spec = getCar(ch.car);
  if (ch.color === prevSpec.defaultColor) { ch.color = spec.defaultColor; ch.accent = spec.defaultAccent; }
  save(); renderGarage();
});
$('#sw-color').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; cfg.choice[app.garageSlot].color = b.dataset.c; save(); renderGarage(); });
$('#sw-accent').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; cfg.choice[app.garageSlot].accent = b.dataset.c; save(); renderGarage(); });
$('#c-color').addEventListener('input', (e) => { cfg.choice[app.garageSlot].color = e.target.value; save(); showroomCar(cfg.choice[app.garageSlot]); });
$('#c-accent').addEventListener('input', (e) => { cfg.choice[app.garageSlot].accent = e.target.value; save(); showroomCar(cfg.choice[app.garageSlot]); });
$('#c-color').addEventListener('change', () => renderGarage());
$('#c-accent').addEventListener('change', () => renderGarage());
$('#g-name').addEventListener('input', (e) => {
  const v = e.target.value.trim().slice(0, 16);
  if (app.garageSlot === 0) cfg.name = v || 'Fahrer'; else cfg.name2 = v || 'Spieler 2';
  save();
});
$('#g-number').addEventListener('change', (e) => {
  const n = Math.max(0, Math.min(999, parseInt(e.target.value, 10) || 0));
  cfg.choice[app.garageSlot].number = n; e.target.value = n; save(); showroomCar(cfg.choice[app.garageSlot]);
});
$('#garage-next').addEventListener('click', () => {
  if (app.garageReturn === 'lobby') {
    app.garageReturn = null;
    sendMe();
    app.history.pop();
    go('lobby', false);
    return;
  }
  if (app.mode === 'split' && app.garageSlot === 0) { app.garageSlot = 1; renderGarage(); return; }
  app.garageSlot = 0;
  if (app.mode === 'online') return go('online');
  go('setup');
});

/* ================================================================ Strecken & Optionen */
const trackCache = new Map();
function getTrack(id) {
  if (!trackCache.has(id)) {
    const def = TRACKS.find(t => t.id === id) || TRACKS[0];
    trackCache.set(def.id, new Track(def));
  }
  return trackCache.get(id) || trackCache.get(TRACKS[0].id);
}

function drawTrackPreview(cv, track) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 260, H = cv.clientHeight || 170;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const b = track.bounds, pad = 14;
  const sc = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxZ - b.minZ));
  const ox = (W - (b.maxX - b.minX) * sc) / 2, oz = (H - (b.maxZ - b.minZ) * sc) / 2;
  const X = (x) => (x - b.minX) * sc + ox, Z = (z) => (z - b.minZ) * sc + oz;
  g.lineJoin = g.lineCap = 'round';
  const path = () => { g.beginPath(); track.p.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.closePath(); };
  path(); g.strokeStyle = 'rgba(225,6,0,.35)'; g.lineWidth = 9; g.stroke();
  path(); g.strokeStyle = '#f2f3f5'; g.lineWidth = 3; g.stroke();
  const p0 = track.p[0];
  g.fillStyle = '#e10600'; g.beginPath(); g.arc(X(p0.x), Z(p0.z), 4.5, 0, Math.PI * 2); g.fill();
}

const TOD = [['day', 'Tag'], ['evening', 'Abend'], ['night', 'Nacht']];
const LEVELS = ['Leicht', 'Mittel', 'Schwer', 'Profi'];
const WEAR = ['Aus', 'Normal', 'Hoch', 'Extrem'];

function seg(key, opts, cur, disabled) {
  return `<div class="seg" data-key="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}"${disabled ? ' disabled' : ''}>${l}</button>`).join('')}</div>`;
}
function optionsHtml(s, { online = false, editable = true, split = false } = {}) {
  const dis = !editable;
  const maxBots = online ? 11 : split ? 10 : 11;
  return `
  ${online ? `<div class="opt"><label>Strecke</label>${seg('track', TRACKS.map(t => [t.id, t.name]), s.track, dis)}</div>` : ''}
  <div class="opt"><label>Rennart</label>${seg('mode', [['laps', 'Runden'], ['time', 'Zeit']], s.mode, dis)}</div>
  <div class="opt${s.mode !== 'laps' ? ' disabled' : ''}"><label>Runden <b>${s.laps}</b></label><input type="range" data-key="laps" min="1" max="50" value="${s.laps}"${dis ? ' disabled' : ''}></div>
  <div class="opt${s.mode !== 'time' ? ' disabled' : ''}"><label>Renndauer <b>${s.minutes} min</b></label><input type="range" data-key="minutes" min="3" max="120" step="1" value="${s.minutes}"${dis ? ' disabled' : ''}></div>
  <div class="opt"><label>KI-Gegner <b>${s.bots}</b></label><input type="range" data-key="bots" min="0" max="${maxBots}" value="${Math.min(s.bots, maxBots)}"${dis ? ' disabled' : ''}></div>
  <div class="opt"><label>KI-Stärke</label>${seg('botLevel', LEVELS.map((l, i) => [i, l]), s.botLevel, dis)}</div>
  <div class="opt"><label>Reifenverschleiß</label>${seg('tireWear', WEAR.map((l, i) => [i, l]), s.tireWear, dis)}</div>
  <div class="opt"><label>Pflicht-Boxenstopp</label>${seg('mandatoryPit', [[false, 'Nein'], [true, 'Ja']], s.mandatoryPit, dis)}</div>
  <div class="opt"><label>Kollisionen</label>${seg('collisions', [[true, 'An'], [false, 'Aus']], s.collisions, dis)}</div>
  <div class="opt"><label>Tageszeit</label>${seg('timeOfDay', TOD, s.timeOfDay, dis)}</div>
  <p class="hint">Geschätzte Renndauer: ${estimate(s)}</p>`;
}
function estimate(s) {
  if (s.mode === 'time') return `${s.minutes} Minuten + Zielrunde`;
  const t = getTrack(s.track);
  const lap = t.length / 43; // grober Schnitt ~155 km/h
  return `ca. ${Math.max(1, Math.round(lap * s.laps / 60))} Minuten (${(t.length / 1000).toFixed(2)} km pro Runde)`;
}
function parseVal(v) { return v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? parseInt(v, 10) : v; }
function bindOptions(root, s, onChange) {
  root.onclick = (e) => {
    const b = e.target.closest('.seg button'); if (!b || b.disabled) return;
    s[b.parentElement.dataset.key] = parseVal(b.dataset.v); onChange(true);
  };
  root.oninput = (e) => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    s[r.dataset.key] = parseInt(r.value, 10);
    const lab = r.previousElementSibling?.querySelector('b');
    if (lab) lab.textContent = r.dataset.key === 'minutes' ? `${r.value} min` : r.value;
    onChange(false);
  };
  root.onchange = (e) => { if (e.target.matches('input[type=range]')) onChange(true); };
}

function renderSetup() {
  const s = cfg.race;
  $('#track-list').innerHTML = TRACKS.map(t => {
    const tr = getTrack(t.id);
    return `<button class="track-card${t.id === s.track ? ' sel' : ''}" data-track="${t.id}"><canvas></canvas><b>${escapeHtml(t.name)}</b><div class="meta"><span>${(tr.length / 1000).toFixed(2)} km</span><span>Breite ${t.width} m</span></div><small>${escapeHtml(t.desc)}</small></button>`;
  }).join('');
  $$('#track-list .track-card').forEach(card => drawTrackPreview(card.querySelector('canvas'), getTrack(card.dataset.track)));
  if (app.mode === 'split') s.bots = Math.min(s.bots, 10);
  $('#setup-opts').innerHTML = optionsHtml(s, { split: app.mode === 'split' });
  bindOptions($('#setup-opts'), s, (full) => { save(); if (full) $('#setup-opts').innerHTML = optionsHtml(s, { split: app.mode === 'split' }); });
}
$('#track-list').addEventListener('click', (e) => {
  const c = e.target.closest('[data-track]'); if (!c) return;
  cfg.race.track = c.dataset.track; save();
  $$('#track-list .track-card').forEach(x => x.classList.toggle('sel', x === c));
  $('#setup-opts').innerHTML = optionsHtml(cfg.race, { split: app.mode === 'split' });
});
$('#setup-start').addEventListener('click', () => startLocalRace());

/* ================================================================ Einstellungen */
function renderSettings() {
  renderSettingsPanel($('#settings-body'), cfg, { onChange: settingsChanged });
}
/** Nach jeder Einstellungsänderung: speichern und, wenn ein Rennen läuft, sofort anwenden */
function settingsChanged(path) {
  save();
  if (path === 'volume') { audio.init(); audio.setMasterVolume(cfg.volume); }
  if (path === 'gfx.antialias') toast('Kantenglättung gilt nach dem Neuladen der Seite.', 3500);
  if (app.race) app.race.applySettings(cfg, path);
  else if (path.startsWith('gfx.')) resizeShowroom();
}

/* ================================================================ Rennen */
function randomBots(n, takenNumbers) {
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const bots = [], off = Math.floor(Math.random() * CARS.length);
  for (let i = 0; i < n; i++) {
    const spec = CARS[(i + off) % CARS.length];
    let num; do { num = 2 + Math.floor(Math.random() * 98); } while (takenNumbers.has(num));
    takenNumbers.add(num);
    const color = Math.random() < 0.5 ? spec.defaultColor : PAINT_PRESETS[Math.floor(Math.random() * PAINT_PRESETS.length)];
    let accent = PAINT_PRESETS[Math.floor(Math.random() * PAINT_PRESETS.length)];
    if (accent === color) accent = '#111111';
    bots.push({ name: names[i % names.length], car: spec.id, color, accent, number: num });
  }
  return bots;
}

function showLoading(text, on) { $('#loading-text').textContent = text; overlay('ov-loading', on); }

function startLocalRace(again = false) {
  const s = { ...cfg.race };
  const players = app.mode === 'split' ? 2 : 1;
  const taken = new Set(cfg.choice.slice(0, players).map(c => c.number));
  const bots = again && app.lastRaceArgs ? app.lastRaceArgs.bots : randomBots(Math.min(s.bots, 12 - players), taken);
  const entries = [];
  const humans = [];
  for (let i = 0; i < players; i++) {
    const ch = cfg.choice[i];
    const input = new PlayerInput(players === 1 ? 'solo' : (i === 0 ? 'p1' : 'p2'), players === 1 ? -1 : i, cfg.assists);
    humans.push({ eid: 'p' + i, name: i === 0 ? cfg.name : (cfg.name2 || 'Spieler 2'), car: ch.car, color: ch.color, accent: ch.accent, number: ch.number, kind: 'local', input, assists: cfg.assists });
  }
  // Startaufstellung: Spieler ins Mittelfeld/hinten, KI davor gemischt
  const botEntries = bots.map((b, i) => ({ eid: 'b' + i, ...b, kind: 'bot' }));
  const order = [...botEntries];
  const startPos = Math.max(0, Math.floor(order.length * 0.55));
  order.splice(startPos, 0, ...humans);
  entries.push(...order);
  app.lastRaceArgs = { bots };
  launchRace({ settings: s, entries });
}

function launchRace({ settings, entries, net = null, startAt = undefined }) {
  showLoading('Strecke wird aufgebaut …', true);
  audio.init(); audio.setMasterVolume(cfg.volume);
  // einen Frame warten, damit die Ladeanzeige sichtbar ist
  requestAnimationFrame(() => setTimeout(async () => {
    try {
      await Promise.all(entries.map(e => preloadCar(getCar(e.car).id, e.kind === 'local' && !cfg.gfx.simpleMaterials)));
      if (show.car) { show.turn.remove(show.car.root); show.car.dispose(); show.car = null; show.carKey = ''; }
      const track = getTrack(settings.track);
      const race = new Race({ post,
        renderer, container: $('#race-ui'), track, settings, entries, net, startAt, prefs: cfg,
        onEnd: (results) => showResults(results)
      });
      app.race = race;
      race.start();
    } catch (err) {
      console.error(err);
      toast('Fehler beim Starten: ' + err.message, 5000);
      endRace();
    }
    showLoading('', false);
  }, 30));
}

function endRace() {
  if (app.race) { app.race.dispose(); app.race = null; }
  overlay('ov-pause', false); overlay('ov-results', false);
  startShowroom();
}

function showResults(results) {
  const r = app.race;
  if (!r) return;
  const tbody = $('#res-body');
  const mode = r.settings.mode;
  const winner = results.find(x => !x.dnf);
  tbody.innerHTML = results.map((x, i) => {
    const spec = getCar(x.car);
    let time;
    if (x.dnf) time = 'DNF';
    else if (i === 0 || !winner) time = fmtTime(x.time);
    else if (mode === 'time' && x.laps < winner.laps) time = `+${winner.laps - x.laps} R`;
    else time = '+' + ((x.time - winner.time) / 1000).toFixed(3);
    const pen = x.penalty ? ' <small>(+30 s Strafe)</small>' : '';
    const color = x.color || spec.defaultColor;
    return `<tr class="${x.local ? 'local' : ''}"><td class="p">${x.dnf ? '–' : i + 1}</td><td><i style="background:${color}"></i>${escapeHtml(x.name || '')}</td><td>${escapeHtml(spec.name)}</td><td>${time}${pen}</td><td>${fmtTime(x.best)}</td><td>${x.pitStops ?? '–'}</td></tr>`;
  }).join('');
  const me = results.findIndex(x => x.local);
  $('#res-title').textContent = me === 0 ? 'Sieg!' : me > 0 && !results[me].dnf ? `Platz ${me + 1}` : 'Ergebnis';
  $('#res-again').style.display = app.mode === 'online' ? 'none' : '';
  $('#res-menu').textContent = app.mode === 'online' ? 'Zurück zur Lobby' : 'Weiter';
  overlay('ov-results', true);
}
$('#res-menu').addEventListener('click', () => {
  endRace();
  if (app.mode === 'online' && app.lobby) { go('lobby', false); renderLobby(); }
  else go('setup', false);
});
$('#res-again').addEventListener('click', () => { endRace(); startLocalRace(true); });

/* ---------- Pause */
function setPause(on) {
  if (!app.race) return;
  app.race.setPaused(on);
  overlay('ov-pause', on);
  $('#p-restart').style.display = app.mode === 'online' ? 'none' : '';
  const a = cfg.assists;
  $('#p-assist').textContent = `· ABS ${a.abs || 'aus'} · TC ${a.tc || 'aus'} · ${a.autoShift ? 'Automatik' : 'Manuell'}`;
}
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && app.race && !$('#ov-results').classList.contains('active')) { setPause(!$('#ov-pause').classList.contains('active')); }
  // Pfeiltasten/Leertaste sollen im Rennen nicht scrollen
  if (app.race && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) e.preventDefault();
});
// Gamepad-Start-Taste = Pause
setInterval(() => {
  if (!app.race || !navigator.getGamepads) return;
  for (const p of navigator.getGamepads()) {
    if (!p) continue;
    const st = p.buttons[9]?.pressed;
    if (st && !p._st) setPause(!$('#ov-pause').classList.contains('active'));
    p._st = st;
  }
}, 50);
document.addEventListener('visibilitychange', () => { if (document.hidden && app.race && !app.race.online) setPause(true); });
$('#p-resume').addEventListener('click', () => setPause(false));
$('#p-restart').addEventListener('click', () => { endRace(); startLocalRace(true); });
$('#p-settings').addEventListener('click', () => {
  overlay('ov-pause', false);
  renderSettingsPanel($('#ovs-body'), cfg, { onChange: settingsChanged, inRace: true });
  overlay('ov-settings', true);
});
$('#ovs-close').addEventListener('click', () => { overlay('ov-settings', false); setPause(true); });
$('#p-quit').addEventListener('click', () => {
  const online = app.mode === 'online';
  if (online && net) net.send({ t: 'quit' });
  endRace();
  if (online && app.lobby) go('lobby', false); else go('menu', false);
});

/* ================================================================ Online */
let net = null;
function ensureNet() {
  if (!net) {
    net = new Net();
    net.on('error', (m) => { toast(m.msg || 'Fehler'); $('#ol-status').textContent = m.msg || ''; });
    net.on('joined', (m) => {
      app.lobby = { code: m.code, hostId: null, players: [], settings: { ...cfg.race } };
      app.ready = false;
      history.replaceState(null, '', '?join=' + m.code);
      go('lobby');
    });
    net.on('lobby', (m) => {
      if (!app.lobby) return;
      app.lobby = { ...app.lobby, ...m };
      if (!app.race) renderLobby();
    });
    net.on('start', (m) => onNetStart(m));
    net.on('close', () => {
      if (app.race && app.race.online) { endRace(); }
      if (app.lobby) { toast('Verbindung zum Server getrennt', 4000); app.lobby = null; go('menu', false); }
      net = null;
    });
  }
  return net.connect();
}

function myChoice() { return { ...cfg.choice[0] }; }

$('#ol-create').addEventListener('click', async () => {
  $('#ol-status').textContent = 'Verbinde …';
  try { await ensureNet(); net.send({ t: 'create', name: cfg.name, choice: myChoice(), settings: cfg.race }); }
  catch (e) { $('#ol-status').textContent = e.message; }
});
$('#ol-join').addEventListener('click', () => joinCode($('#ol-code').value));
$('#ol-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(e.target.value); });
$('#ol-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

async function joinCode(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) { $('#ol-status').textContent = 'Der Code hat 6 Zeichen.'; return; }
  $('#ol-status').textContent = 'Verbinde …';
  try { await ensureNet(); net.send({ t: 'join', code, name: cfg.name, choice: myChoice() }); }
  catch (e) { $('#ol-status').textContent = e.message; toast(e.message); }
}

function sendMe() { if (net && app.lobby) net.send({ t: 'me', name: cfg.name, choice: myChoice(), ready: app.ready }); }

function inviteLink() { return `${location.origin}/?join=${app.lobby.code}`; }

function renderLobby() {
  const L = app.lobby; if (!L) return;
  const isHost = L.hostId === net?.id;
  $('#lobby-code').textContent = L.code;
  $('#lobby-link').value = inviteLink();
  const players = L.players || [];
  $('#lobby-count').textContent = `${players.length}/10`;
  $('#lobby-players').innerHTML = players.map(p => {
    const spec = getCar(p.car);
    const tags = (p.id === L.hostId ? '<span class="tag host">HOST</span>' : '') + (p.inRace ? '<span class="tag">IM RENNEN</span>' : p.ready || p.id === L.hostId ? '<span class="tag ok">BEREIT</span>' : '<span class="tag">WARTET</span>');
    return `<div class="pl"><i style="background:${p.color}"></i><div><b>${escapeHtml(p.name)}${p.id === net?.id ? ' (du)' : ''}</b><br><small>#${p.number} · ${escapeHtml(spec.name)}</small></div><span></span><span>${tags}</span></div>`;
  }).join('');
  const s = { ...cfg.race, ...(L.settings || {}) };
  $('#lobby-hostnote').textContent = isHost ? '(du bist Host)' : '(legt der Host fest)';
  const box = $('#lobby-opts');
  box.innerHTML = optionsHtml(s, { online: true, editable: isHost });
  if (isHost) bindOptions(box, s, (full) => {
    cfg.race = { ...cfg.race, ...s }; save();
    net.send({ t: 'settings', settings: s });
    if (full) box.innerHTML = optionsHtml(s, { online: true, editable: true });
  });
  else { box.onclick = box.oninput = box.onchange = null; }
  const others = players.filter(p => p.id !== L.hostId);
  const allReady = others.every(p => p.ready);
  const racing = L.state === 'race';
  $('#lobby-start').style.display = isHost ? '' : 'none';
  $('#lobby-start').disabled = !allReady || racing;
  $('#lobby-start').textContent = racing ? 'Rennen läuft …' : allReady ? 'Rennen starten ›' : 'Warte auf Bereit …';
  $('#lobby-ready').style.display = isHost ? 'none' : '';
  $('#lobby-ready').classList.toggle('on', app.ready);
  $('#lobby-ready').textContent = app.ready ? 'Bereit ✓' : 'Bereit';
  const me = players.find(p => p.id === net?.id);
  if (me) showroomCar({ car: me.car, color: me.color, accent: me.accent, number: me.number });
}

$('#lobby-ready').addEventListener('click', () => { app.ready = !app.ready; sendMe(); renderLobby(); });
$('#lobby-car').addEventListener('click', () => { app.garageReturn = 'lobby'; app.garageSlot = 0; app.mode = 'online'; app.ready = false; go('garage'); });
$('#lobby-start').addEventListener('click', () => {
  const L = app.lobby; if (!L) return;
  const s = L.settings || cfg.race;
  const humans = (L.players || []).length;
  const taken = new Set((L.players || []).map(p => p.number));
  net.send({ t: 'start', bots: randomBots(Math.min(s.bots, 12 - humans), taken) });
});
$('#copy-link').addEventListener('click', () => copy(inviteLink(), 'Einladungslink kopiert'));
$('#copy-code').addEventListener('click', () => copy(app.lobby?.code || '', 'Code kopiert'));
$('#lobby-leave').addEventListener('click', () => leaveLobby());
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { const i = $('#lobby-link'); i.select(); document.execCommand('copy'); toast(msg); }
}
function leaveLobby() {
  if (net) { net.send({ t: 'leave' }); net.close(); net = null; }
  app.lobby = null; app.ready = false;
  history.replaceState(null, '', location.pathname);
  go('menu', false);
}

function onNetStart(m) {
  if (app.race) return;
  app.mode = 'online';
  const myId = net.id;
  const entries = m.grid.map(e => {
    const base = { eid: e.eid, name: e.name, car: e.car, color: e.color, accent: e.accent, number: e.number };
    if (e.owner === myId) {
      if (e.bot) return { ...base, kind: 'bot' };
      return { ...base, kind: 'local', input: new PlayerInput('solo', -1, cfg.assists), assists: cfg.assists };
    }
    return { ...base, kind: 'remote' };
  });
  app.ready = false;
  overlay('ov-results', false);
  launchRace({ settings: m.settings, entries, net, startAt: m.startAt });
}

/* ================================================================ Start */
go('menu', false);
startShowroom();
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam) {
  app.mode = 'online';
  go('online');
  $('#ol-code').value = joinParam.toUpperCase().slice(0, 6);
  toast('Einladung erkannt – Auto wählen und beitreten');
  joinCode(joinParam);
}
// Für Entwickler-Konsole (keine Funktion im Spiel)
window.__gt3 = app;
