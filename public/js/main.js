/*
 * GiG-Race – Einstieg: Renderer, Showroom, Menüs, Garage, Rennsetup, Online-Lobby, Rennstart.
 */
import { loadTrackAssets } from './track/assets.js';
import * as THREE from 'three';
import { Post } from './post.js';
import { CARS, getCar, PAINT_PRESETS } from './cars/specs.js';
import { buildCarModel, createLiveryThumbs, getLoader, setCarEnvMap, preloadCar } from './cars/carModel.js';
import { TRACKS } from './track/trackData.js';
import { Track } from './track/track.js';
import { PlayerInput } from './game/input.js';
import { Race } from './game/race.js';
import { fmtTime, escapeHtml } from './game/hud.js';
import { audio } from './audio/engineAudio.js';
import { Net } from './net/net.js';
import { DEFAULT_SETTINGS, GFX_PRESETS, applyPreset, detectPreset, guessPreset, migrate } from './settings.js';
import { renderSettingsPanel } from './ui/settingsUi.js';
import { renderLivery, randomLivery } from './ui/liveryUi.js';
import { buildPitScene } from './ui/pitScene.js';
import { loadGarage } from './ui/garageScene.js';
import { cleanLivery, migrateLivery } from './cars/livery.js';
import { Account } from './account.js';
import { emptyLog, cleanLog, mergeLogs, migrateStats, Recorder } from './stats.js';
import { row, stepper, slider, toggle, bindControls } from './ui/controls.js';

/* ================================================================ Zustand */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const STORE = 'gt3io.v1';
const BOT_NAMES = ['Marchetti', 'Okafor', 'Lindqvist', 'Tanaka', 'Duarte', 'Novak', 'Brennan', 'Haddad', 'Kowalski', 'Moreau', 'Silva', 'Varga', 'Whitfield', 'Castellano'];

const defaults = {
  name: 'Fahrer',
  choice: [{ car: 'porsche992', color: '#c8ccd0', accent: '#d21f26', number: 7 }, { car: 'm4gt3', color: '#1b3f8f', accent: '#d21f26', number: 21 }],
  race: { track: 'nuerburgring', mode: 'laps', laps: 5, minutes: 15, bots: 7, botLevel: 1, tireWear: 1, mandatoryPit: false, collisions: true, timeOfDay: 'day', finishWait: 60 },
  volume: 0.5,
  best: {},            // Strecke → Auto → beste Runde in ms
  stats: {},           // Gerät → bisherige Zähler
  log: emptyLog(),
  at: 0, uid: ''       // letzte Änderung und Konto, zu dem dieser Stand gehört
};
let cfg = load();
prepareLiveries(); store();
function prepareLiveries() {
  cfg.choice.forEach((c, i) => {
    const spec = getCar(c.car), base = defaults.choice[i];
    const stock = c.car === base.car ? { defaultColor: base.color, defaultAccent: base.accent } : spec;
    // Frühere Startfarben und Fahrzeugfarben gelten beide als Werkseinstellung.
    const colors = c.color === spec.defaultColor && c.accent === spec.defaultAccent ? spec : stock;
    migrateLivery(c, spec, colors, base.number);
  });
  for (const [id, paint] of Object.entries(cfg.paints || {})) if (paint && CARS.some(c => c.id === id)) migrateLivery(paint, getCar(id));
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || '{}');
    // Alte Standardfarben einmalig gegen die neuen tauschen, selbst gewählte bleiben
    if (s.rev !== 2) for (const c of s.choice || []) if (c && ['#e8e8e4', '#1c69d4'].includes(c.color)) { delete c.color; delete c.accent; }
    return {
      ...defaults, ...s,
      choice: [{ ...defaults.choice[0], ...(s.choice?.[0] || {}) }, { ...defaults.choice[1], ...(s.choice?.[1] || {}) }],
      race: { ...defaults.race, ...(s.race || {}), track: TRACKS.some(t => t.id === s.race?.track) ? s.race.track : defaults.race.track },
      ...migrate(s)   // gfx, view, sound, assists (inkl. alter Speicherstände)
    };
  } catch { return { ...structuredClone(defaults), ...structuredClone(DEFAULT_SETTINGS) }; }
}
function store() { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch { /* privater Modus */ } }
function save() { cfg.at = Date.now(); store(); if (account?.profile) account.queue(); }

/* ================================================================ GiG-Konto */
const DEVICE = (() => {
  try {
    let d = localStorage.getItem('gig-race-geraet');
    if (!/^[a-z0-9]{10}$/.test(d || '')) localStorage.setItem('gig-race-geraet', d = [...crypto.getRandomValues(new Uint8Array(10))].map(b => (b % 36).toString(36)).join(''));
    return d;
  } catch { return Math.random().toString(36).slice(2, 12).padEnd(10, '0'); }
})();
cfg.log = migrateStats(cfg.log, cfg.stats);
/** Was in die Cloud geht. Grafik bleibt auf dem Gerät: Schul-PC und Spiele-PC brauchen verschiedene Einstellungen. */
const snapshot = () => ({ v: 1, at: cfg.at, name: cfg.name, name2: cfg.name2 || 'Spieler 2', choice: cfg.choice, paints: cfg.paints || {}, race: { ...cfg.race, designs: 1 },   // designs: leere Autos sind Absicht, nicht nachträglich gestalten
  settings: { view: cfg.view, sound: cfg.sound, assists: cfg.assists, volume: cfg.volume }, best: cfg.best, stats: cfg.stats, log: cfg.log });
function useSave(d) {
  const known = (c) => CARS.some(x => x.id === c?.car);
  if (d.name) cfg.name = d.name;
  if (d.name2) cfg.name2 = d.name2;
  if (Array.isArray(d.choice)) d.choice.slice(0, 2).forEach((c, i) => { if (known(c)) cfg.choice[i] = { ...cfg.choice[i], livery: undefined, liveryReady: undefined, ...c }; });
  cfg.paints = { ...cfg.paints, ...d.paints };
  if (d.race?.designs) for (const c of [...cfg.choice, ...Object.values(cfg.paints)]) if (c?.livery) c.liveryReady = 1;
  prepareLiveries();
  cfg.race = { ...cfg.race, ...d.race, track: TRACKS.some(t => t.id === d.race?.track) ? d.race.track : cfg.race.track };
  for (const k of ['view', 'sound', 'assists']) Object.assign(cfg[k], d.settings?.[k]);
  if (Number.isFinite(d.settings?.volume)) cfg.volume = d.settings.volume;
}
function mergeRecords(d) {
  cfg.log = mergeLogs(migrateStats(cfg.log, cfg.stats), migrateStats(d?.log, d?.stats));
  const best = structuredClone(d?.best || {}), stats = structuredClone(d?.stats || {});
  for (const [t, cars] of Object.entries(cfg.best || {})) for (const [c, ms] of Object.entries(cars)) (best[t] ??= {})[c] = Math.min(ms, best[t][c] || Infinity);
  for (const [g, s] of Object.entries(cfg.stats || {})) for (const [k, v] of Object.entries(s)) (stats[g] ??= {})[k] = Math.max(v, stats[g][k] || 0);
  Object.assign(cfg, { best, stats });
}
const GUEST = STORE + '.gast';
let account = null;
account = new Account({
  snapshot,
  beforeProfile: () => { if (app.race) endRace(); },
  notify: (t) => toast(t, 4000),
  onstatus: () => accountButton(),
  onProfile(profile, data, first) {
    if (profile) {
      const mine = cfg.uid === profile.uid;
      if (!mine) {
        try { if (!cfg.uid) localStorage.setItem(GUEST, JSON.stringify(cfg)); } catch { /* privater Modus */ }
        // Nur ein neues Konto übernimmt den Stand des Gastes; ein bestehendes oder anderes bringt seinen eigenen mit
        if (!first || cfg.uid) Object.assign(cfg, { best: {}, stats: {}, log: emptyLog(), paints: {} });
      }
      if (data && !(mine && cfg.at > data.at)) { useSave(data); cfg.at = data.at; }
      mergeRecords(data); cfg.uid = profile.uid; store();
      if (first && cfg.name === 'Fahrer') cfg.name = profile.username.slice(0, 16);
      if (mine && data && cfg.at > data.at) setTimeout(() => account.queue(), 0);
    } else if (cfg.uid) {                                   // abgemeldet: Stand des Gastes zurückholen, nichts vom Konto liegen lassen
      let guest = null; try { guest = localStorage.getItem(GUEST); if (guest) localStorage.setItem(STORE, guest); else localStorage.removeItem(STORE); } catch { /* privater Modus */ }
      const gfx = cfg.gfx; cfg = load(); prepareLiveries(); cfg.gfx = gfx; cfg.uid = ''; cfg.log = migrateStats(cfg.log, cfg.stats); store();
    }
    accountButton();
    if (!app.race && currentScreen()) { show.carKey = ''; go(currentScreen(), false); }
  }
});
function accountButton() {
  const b = document.querySelector('#acc-open'); if (!b || !account) return;
  b.className = 'soft acc-btn ' + (account.profile ? account.state : '');
  b.lastElementChild.textContent = account.profile?.username || 'GiG-Konto';
}

const app = {
  mode: 'single',      // single | trial | split | online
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
if (!cfg.gfxSeen) {                                       // allererster Start: passende Grafikstufe wählen, danach gilt die Wahl des Spielers
  if (detectPreset(cfg.gfx) === 'medium') applyPreset(cfg.gfx, guessPreset(renderer.getContext()));
  cfg.gfxSeen = true; store();
}
const post = new Post(renderer);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const show = {
  scene: new THREE.Scene(),
  cam: new THREE.PerspectiveCamera(32, 1, 0.1, 200),
  car: null, carKey: '', rot: -0.6, rotVel: 0.18, drag: false, lastX: 0, focusX: 0, focusTarget: 0
};
/** Boxengarage hinter dem Auto. Die eingerichtete Garage lädt nach; schwache Rechner bekommen die einfache. */
let garage = null;                                                     // Promise, bleibt nach dem ersten Laden im Speicher
function useStage(group, env) {
  show.stage?.removeFromParent();
  // So steht die offene Seite zur Boxengasse aus Sicht der Kamera hinter dem Auto
  show.stage = new THREE.Group(); show.stage.add(...group); show.stage.rotation.y = 0.95; show.scene.add(show.stage);
  show.scene.environment = show.env = env;
}
function buildStage() {
  const simple = !!cfg.gfx.simpleMaterials;
  if (show.pit && show.simple === simple) return;
  show.simple = simple;
  if (!show.plain || simple) {                                         // einfache Garage; sonst nur ihr Licht, bis die richtige da ist
    show.plain?.pit.dispose(); show.plain?.env.dispose();
    const pit = buildPitScene(THREE, { simple, quality: cfg.gfx.preset }), pm = new THREE.PMREMGenerator(renderer);
    show.plain = { pit, env: pm.fromScene(pit.env, 0.02) }; pm.dispose();
  }
  show.scene.background = new THREE.Color(0x0b0d10);
  show.pit = show.plain.pit; useStage(simple ? [show.pit.group, ...show.pit.lights] : show.pit.lights, show.plain.env.texture);
  if (simple) return;
  garage ??= loadGarage(getLoader(), renderer, { people: cfg.gfx.details !== false, shadows: cfg.gfx.shadows !== 0 });
  garage.then(g => {
    if (show.simple) return;
    show.pit = g; useStage([g.group], g.env.texture);
    if (!app.race) { setCarEnvMap(show.env); if (currentScreen() === 'garage') renderGarage(); }
  }, (e) => {                                                          // Laden gescheitert: einfache Garage zeigen, beim nächsten Mal neu versuchen
    console.warn('Garage nicht geladen', e); garage = null;
    if (!show.simple) useStage([show.plain.pit.group, ...show.plain.pit.lights], show.plain.env.texture);
  });
}
show.turn = new THREE.Group(); show.scene.add(show.turn);
buildStage();

let loadMark = 0;
/** Ladeanzeige in der Garage: erscheint erst, wenn es spürbar dauert */
function carLoading(text) {
  clearTimeout(loadMark);
  const el = $('#car-load');
  if (!text) return el.classList.remove('on');
  el.querySelector('span').textContent = text;
  loadMark = setTimeout(() => el.classList.add('on'), 90);
}
const modelReady = new Set();
async function showroomCar(choice) {
  const driver = choice === cfg.choice[1] ? cfg.name2 : cfg.name;
  const key = JSON.stringify([choice.car, choice.color, choice.accent, choice.number, choice.livery, choice.livery?.name ? driver : '']);
  if (key === show.carKey) return;
  show.carKey = key;
  const spec = getCar(choice.car), weak = cfg.gfx.simpleMaterials;
  const place = () => {
    if (show.carKey !== key || app.race) return false;   // inzwischen anderes Auto gewählt oder Rennen gestartet
    if (show.car) { show.turn.remove(show.car.root); show.car.dispose(); }
    setCarEnvMap(show.env);
    const m = buildCarModel(spec, { color: choice.color, accent: choice.accent, number: choice.number, name: driver, livery: choice.livery }, { texture: weak ? 1024 : 2048 });
    // Räder auf Boden stellen: syncSimple mit Ruheposition
    m.syncSimple(m.root.position, new THREE.Quaternion(), 0, 0, false);
    m.root.position.set(0, spec.phys.cgHeight + 0.02, 0);
    m.setHeadlights(true);
    show.turn.add(m.root);
    show.car = m;
    show.carLen = spec.phys.length;
    return true;
  };
  try {
    if (!modelReady.has(spec.id)) {
      carLoading(spec.short);
      // Andere Autos verschwinden sofort, damit nie das falsche Auto zum Namen steht
      if (show.car && show.carId !== spec.id) { show.turn.remove(show.car.root); show.car.dispose(); show.car = null; }
      if (weak) await preloadCar(spec.id);
      else {
        const full = preloadCar(spec.id, true);
        await Promise.race([full, preloadCar(spec.id).then(() => new Promise(r => setTimeout(r, 120)))]);   // leichte Fassung zeigen, bis die volle da ist
        place(); show.carId = spec.id;
        await full;
      }
      modelReady.add(spec.id);
    }
  } catch { if (show.carKey === key) { show.carKey = ''; carLoading(''); toast('Auto konnte nicht geladen werden. Internet prüfen und erneut wählen.', 4000); } return; }
  if (!place()) return;
  show.carId = spec.id; carLoading('');
  if (currentScreen() === 'garage') preloadNeighbours(spec.id);
}
/** Die Nachbarn in der Autoliste im Leerlauf vorladen, dann ist der nächste Klick sofort da */
function preloadNeighbours(id) {
  const ids = $$('#car-list [data-car]').map(b => b.dataset.car), at = ids.indexOf(id);
  for (const n of [ids[at + 1], ids[at - 1]]) if (n && !modelReady.has(n)) preloadCar(n, !cfg.gfx.simpleMaterials).then(() => modelReady.add(n), () => {});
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
  if (e.target.closest('button, input, select, a, label, .car-list, .lab, .deck, .bar, .overlay, dialog')) return;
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
  if (['setup', 'lobby', 'settings'].includes(currentScreen())) return;   // dort ist das Auto verdeckt: Rechenzeit sparen
  // Das Auto steht immer im freien Bereich neben bzw. über der Bedienung und passt beim Drehen ganz hinein
  const scr = currentScreen(), wide = innerWidth / innerHeight, tall = innerWidth <= 820;
  const left = tall ? 0 : scr === 'menu' ? Math.min(0.5, 420 / innerWidth) : scr === 'garage' ? 270 / innerWidth : 0, right = tall || scr !== 'garage' ? 0 : 350 / innerWidth;
  const room = 1 - left - right, half = (show.carLen || 4.6) * 0.56;
  const dist = Math.max(6.6, half / (Math.tan(16 * Math.PI / 180) * wide * room * 0.95));
  const ease = show.dist ? Math.min(1, dt * 4) : 1;
  show.dist = (show.dist || dist) + (dist - (show.dist || dist)) * ease;
  show.shift = (show.shift || 0) + ((left - right) / 2 - (show.shift || 0)) * ease;
  show.cam.position.set(show.dist * 0.61, 1.5, show.dist * 0.78);
  show.cam.lookAt(0, 0.62, 0);
  show.cam.setViewOffset(innerWidth, innerHeight, -show.shift * innerWidth, innerHeight * (wide < 1 ? (scr === 'garage' ? 0.25 : 0.27) : 0.02), innerWidth, innerHeight);
  show.pit.update(now / 1000, dt);
  post.render([{ scene: show.scene, camera: show.cam, rect: { x: 0, y: 0, w: innerWidth, h: innerHeight } }], innerWidth, innerHeight, { on: cfg.gfx.post, samples: cfg.gfx.antialias ? 4 : 0 });
}
function startShowroom() {
  buildStage();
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
  if (name === 'menu' || name === 'garage') {                            // Grafikstufe geändert: passende Garage zeigen
    const was = show.stage; buildStage(); if (show.stage !== was) setCarEnvMap(show.env);
  }
  if (name === 'menu') { app.history = []; app.garageSlot = 0; renderDeck(); showroomCar(cfg.choice[0]); }
  if (name === 'online') { $('#ol-status').textContent = ''; showroomCar(cfg.choice[0]); setTimeout(() => $('#ol-code').focus(), 50); }
}
function back() {
  if (currentScreen() === 'garage' && app.garageReturn === 'lobby') return leaveGarage();
  const prev = app.history.pop();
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
    app.garageSlot = 0; app.garageReturn = null;
    if (m === 'garage') { app.mode = 'single'; return go('garage'); }
    app.mode = m;
    go(m === 'online' ? 'online' : 'setup');
  }
  if (e.target.closest('[data-back]')) back();
});

/* ================================================================ Hauptmenü */
/** Untere Datenleiste: Auto, Strecke, Bestzeit und Rennen, jeweils anklickbar */
function renderDeck() {
  const spec = getCar(cfg.choice[0].car), tr = TRACKS.find(t => t.id === cfg.race.track) || TRACKS[0], r = cfg.race, best = cfg.best?.[tr.id]?.[spec.id];
  const cell = (go, label, main, sub, extra = '') => `<button type="button" data-go="${go}">${extra}<div><small>${label}</small><b>${escapeHtml(main)}</b><span>${sub}</span></div></button>`;
  $('#menu-deck').innerHTML = cell('garage', 'Auto und Design', spec.short, `${Math.round(spec.phys.peakPower / 735.5)} PS · ${spec.phys.mass} kg`)
    + cell('single', 'Strecke', tr.name, `${km(tr.id)} km · ${escapeHtml(tr.place || '')}`, trackSvg(getTrack(tr.id)))
    + cell('single', 'Persönliche Bestzeit', best ? fmtTime(best) : '-:--.---', best ? escapeHtml(spec.short) : 'Noch keine Runde')
    + cell('single', 'Rennen', r.mode === 'laps' ? `${r.laps} ${r.laps === 1 ? 'Runde' : 'Runden'}` : `${r.minutes} Minuten`, `${r.bots} Gegner · ${LEVELS[r.botLevel]}`);
  $('#menu-gfx').textContent = { custom: 'Eigene Grafik' }[detectPreset(cfg.gfx)] || 'Grafik: ' + GFX_PRESETS[detectPreset(cfg.gfx)].label;
}

/* ================================================================ Garage */
function statBars(spec) {
  const p = spec.phys;
  const hp = Math.round(p.peakPower / 735.5);
  const kmh = Math.round(p.topSpeed * 3.6);
  const ptw = p.peakPower / p.mass;
  const grip = p.tire.mu * (1 + p.aero.clA * 0.12);
  const S = (label, val, w) => `<div><dt>${label}</dt><dd>${val}</dd><i style="--w:${Math.max(0.08, Math.min(1, w)).toFixed(2)}"></i></div>`;
  return S('Leistung', hp + ' PS', hp / 800) + S('Spitze', kmh + ' km/h', (kmh - 180) / 200) + S('Beschleunigung', (p.mass / hp).toFixed(1) + ' kg/PS', (ptw - 150) / 250)
    + S('Grip', grip.toFixed(2), (grip - 1) / 1.0) + S('Gewicht', p.mass + ' kg', (p.mass - 900) / 800);
}
/** Vorschaubild eines Autos (mit tools/thumbs.mjs erzeugt) */
const thumb = (id) => `<img src="img/cars/${id}.webp" alt="" width="400" height="200" draggable="false">`;

function renderGarage() {
  const slot = app.garageSlot;
  const ch = cfg.choice[slot];
  $('#garage-title').textContent = app.mode === 'split' ? `Garage, Spieler ${slot + 1}` : 'Garage';
  const list = $('#car-list');
  if (!list.children.length) {
    list.innerHTML = [...CARS].sort((a, b) => (b.category === 'GT3') - (a.category === 'GT3')).map(c => `<button type="button" class="car-item" data-car="${c.id}" title="${escapeHtml(c.name)}">${thumb(c.id)}<b>${escapeHtml(c.short)}</b><small>${escapeHtml(c.category)}</small></button>`).join('');
  }
  list.querySelectorAll('[data-car]').forEach(b => {
    const on = b.dataset.car === ch.car;
    if (on && b.getAttribute('aria-pressed') !== 'true') b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    b.setAttribute('aria-pressed', String(on));
  });
  const spec = getCar(ch.car);
  $('#car-name').textContent = spec.name.replace('-', '\u2011');
  $('#car-desc').textContent = spec.desc;
  $('#car-stats').innerHTML = statBars(spec);
  $('#car-class').textContent = `${spec.category} · ${{ RWD: 'Heckantrieb', AWD: 'Allrad' }[spec.phys.drive] || spec.phys.drive}`;
  renderLivery($('#lab'), {
    thumb: liveryThumb(spec), choice: ch, spec, onChange: () => { ch.liveryReady = 1; save(); showroomCar(ch); },
    name: { get: () => slot === 0 ? cfg.name : (cfg.name2 || 'Spieler 2'), set: (v) => { if (slot === 0) cfg.name = v || 'Fahrer'; else cfg.name2 = v || 'Spieler 2'; save(); } }
  });
  showroomCar(ch);
}

$('#car-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-car]'); if (!b) return;
  const ch = cfg.choice[app.garageSlot];
  if (ch.car === b.dataset.car) return;
  // Jedes Auto merkt sich seine Farben
  const spec = getCar(b.dataset.car), mine = (cfg.paints ??= {});
  mine[ch.car] = { color: ch.color, accent: ch.accent, number: ch.number, livery: ch.livery, liveryReady: ch.liveryReady };
  Object.assign(ch, { color: spec.defaultColor, accent: spec.defaultAccent, number: mine[spec.id] ? ch.number : undefined, livery: undefined, liveryReady: undefined }, mine[spec.id], { car: spec.id });
  migrateLivery(ch, spec);
  save(); renderGarage();
});
/** Vorschaubilder der Designs: ein Dienst je Auto, entsteht erst, wenn das Modell geladen ist */
let thumbs = null;
const dropThumbs = () => { thumbs?.service?.dispose(); thumbs = null; };
function liveryThumb(spec) {
  if (thumbs?.id !== spec.id || thumbs.env !== show.env) {
    dropThumbs();
    const mine = thumbs = { id: spec.id, env: show.env, service: null };
    mine.ready = preloadCar(spec.id).then(() => { if (thumbs === mine) mine.service = createLiveryThumbs(THREE, renderer, spec, show.env); });
  }
  const t = thumbs;
  return (pack, canvas) => t.ready.then(() => t.service?.render(pack, canvas));
}
function leaveGarage() {
  dropThumbs();
  if (app.garageReturn === 'lobby') { app.garageReturn = null; sendMe(); app.history.pop(); return go('lobby', false); }
  back();
}
$('#garage-next').addEventListener('click', leaveGarage);

/* ================================================================ Strecken & Optionen */
const trackCache = new Map();
function getTrack(id) {
  if (!trackCache.has(id)) {
    const def = TRACKS.find(t => t.id === id) || TRACKS[0];
    trackCache.set(def.id, new Track(def));
  }
  return trackCache.get(id) || trackCache.get(TRACKS[0].id);
}

/** Streckenverlauf als SVG, skaliert sich selbst */
function trackSvg(track) {
  const b = track.bounds, w = b.maxX - b.minX, h = b.maxZ - b.minZ, pad = Math.max(w, h) * 0.05;
  const n = track.p.length, st = Math.max(1, Math.floor(n / 360));
  let d = '';
  for (let i = 0; i < n; i += st) d += `${i ? 'L' : 'M'}${(track.p[i].x - b.minX).toFixed(1)} ${(track.p[i].z - b.minZ).toFixed(1)}`;
  const p = track.p[0], k = Math.max(w, h) * 0.028, x = p.x - b.minX, z = p.z - b.minZ;
  return `<svg class="map" viewBox="${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}" aria-hidden="true"><path class="edge" d="${d}Z"/><path class="road" d="${d}Z"/><path class="start" d="M${x - p.rx * k} ${z - p.rz * k}L${x + p.rx * k} ${z + p.rz * k}"/></svg>`;
}

const TOD = [['day', 'Tag'], ['evening', 'Abend'], ['night', 'Nacht']];
const LEVELS = ['Leicht', 'Mittel', 'Schwer', 'Profi'];
const WEAR = ['Aus', 'Normal', 'Hoch', 'Extrem'];

/** Rennoptionen in root aufbauen. onChange(fertig) nach jeder Änderung. */
function raceOptions(root, s, { online = false, locked = false, split = false, onChange = () => {} } = {}) {
  const pick = (label, key, opts, hint) => row(label, stepper(key, opts, label), hint);
  const num = (label, key, min, max, f = String) => row(label, slider(key, min, max, 1, f, label));
  const sw = (label, key, hint) => row(label, toggle(key, label), hint);
  const maxBots = split ? 10 : 11;
  root.innerHTML = (online ? `<div class="lobby-map" data-map></div>` + pick('Strecke', 'track', TRACKS.map(t => [t.id, t.name])) : '')
    + pick('Rennart', 'mode', [['laps', 'Runden'], ['time', 'Zeit']])
    + num('Runden', 'laps', 1, 50) + num('Dauer', 'minutes', 3, 120, v => v + ' min')
    + num('Gegner', 'bots', 0, maxBots) + pick('Stärke', 'botLevel', LEVELS.map((l, i) => [i, l]))
    + pick('Tageszeit', 'timeOfDay', TOD) + pick('Reifenverschleiß', 'tireWear', WEAR.map((l, i) => [i, l]))
    + sw('Pflicht-Boxenstopp', 'mandatoryPit', 'Ohne Stopp: 30 s Strafe') + sw('Kollisionen', 'collisions');
  const rowOf = (k) => root.querySelector(`[data-path="${k}"]`).closest('.row-set');
  const depend = () => {
    rowOf('laps').hidden = s.mode !== 'laps'; rowOf('minutes').hidden = s.mode !== 'time'; rowOf('botLevel').hidden = !s.bots;
    const m = root.querySelector('[data-map]');
    if (m && m.dataset.map !== s.track) { m.dataset.map = s.track; m.innerHTML = trackSvg(getTrack(s.track)); }
  };
  bindControls(root, { locked, read: k => s[k], write(k, v, done) { s[k] = v; depend(); onChange(done); } });
  depend();
}
function estimate(s) {
  if (s.mode === 'time') return `${s.minutes} min`;
  const t = getTrack(s.track);
  const lap = t.length / 43; // grober Schnitt ~155 km/h
  return `ca. ${Math.max(1, Math.round(lap * s.laps / 60))} min`;
}
function renderSetup() {
  const s = cfg.race, split = app.mode === 'split', trial = app.mode === 'trial';
  if (split) s.bots = Math.min(s.bots, 10);
  $('#setup-title').textContent = trial ? 'Zeitfahren' : split ? 'Splitscreen' : 'Rennen';
  $('#setup-start b').textContent = trial ? 'Losfahren' : 'Rennen starten';
  $('#setup-cars').innerHTML = cfg.choice.slice(0, split ? 2 : 1).map((c, i) => `<button type="button" class="my-car" data-slot="${i}">${thumb(c.car)}<div><b>${escapeHtml(getCar(c.car).name)}</b><small>${split ? `Spieler ${i + 1}, ` : ''}Auto und Design</small></div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg></button>`).join('');
  $('#track-list').innerHTML = TRACKS.map(t => `<button type="button" class="track-card" data-track="${t.id}">${trackSvg(getTrack(t.id))}<div><b>${escapeHtml(t.name)}</b><small>${km(t.id)} km</small></div></button>`).join('');
  const time = () => { $('#setup-time').textContent = trial ? 'Endlose Runden' : estimate(s); };
  if (trial) {
    const root = $('#setup-opts');
    root.innerHTML = row('Tageszeit', stepper('timeOfDay', TOD, 'Tageszeit'));
    bindControls(root, { read: k => s[k], write(k,v) { if (k === 'timeOfDay') { s.timeOfDay = v; save(); } } });
  } else raceOptions($('#setup-opts'), s, { split, onChange: () => { save(); time(); } });
  showTrack(); time();
}
const km = (id) => (getTrack(id).length / 1000).toFixed(1).replace('.', ',');
function showTrack() {
  const def = TRACKS.find(t => t.id === cfg.race.track) || TRACKS[0], t = getTrack(def.id);
  $$('#track-list .track-card').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.track === def.id)));
  $('#stage-name').textContent = def.name; $('#stage-desc').textContent = def.desc;
  const ys = t.p.map(p => p.y);
  $('#stage-facts').innerHTML = [['Länge', km(def.id) + ' km'], ['Breite', def.width + ' m'], ['Höhe', Math.round(Math.max(...ys) - Math.min(...ys)) + ' m']].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('#stage-map').innerHTML = trackSvg(t);
}
$('#track-list').addEventListener('click', (e) => {
  const c = e.target.closest('[data-track]'); if (!c || c.dataset.track === cfg.race.track) return;
  cfg.race.track = c.dataset.track; save(); showTrack(); if (app.mode !== 'trial') $('#setup-time').textContent = estimate(cfg.race);
});
$('#setup-cars').addEventListener('click', (e) => {
  const b = e.target.closest('[data-slot]'); if (!b) return;
  app.garageSlot = +b.dataset.slot; go('garage');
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
    bots.push({ name: names[i % names.length], car: spec.id, color, accent, number: num, livery: randomLivery() });
  }
  return bots;
}

function showLoading(on, track) { if (track) { $('#loading-map').innerHTML = trackSvg(track); $('#loading-name').textContent = track.def?.name || TRACKS.find(t => t.id === track.id)?.name || ''; } overlay('ov-loading', on); }

function startLocalRace(again = false) {
  const s = { ...cfg.race };
  if (app.mode === 'trial') Object.assign(s, { mode: 'trial', bots: 0, tireWear: 0, mandatoryPit: false, collisions: false });
  const players = app.mode === 'split' ? 2 : 1;
  const taken = new Set(cfg.choice.slice(0, players).map(c => c.number));
  const bots = app.mode === 'trial' ? [] : again && app.lastRaceArgs ? app.lastRaceArgs.bots : randomBots(Math.min(s.bots, 12 - players), taken);
  const entries = [];
  const humans = [];
  for (let i = 0; i < players; i++) {
    const ch = cfg.choice[i];
    const input = new PlayerInput(players === 1 ? 'solo' : (i === 0 ? 'p1' : 'p2'), players === 1 ? -1 : i, cfg.assists);
    humans.push({ eid: 'p' + i, name: i === 0 ? cfg.name : (cfg.name2 || 'Spieler 2'), car: ch.car, color: ch.color, accent: ch.accent, number: ch.number, livery: ch.livery, kind: 'local', input, assists: cfg.assists });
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
  showLoading(true, getTrack(settings.track));
  audio.init(); audio.setMasterVolume(cfg.volume);
  // einen Frame warten, damit die Ladeanzeige sichtbar ist
  // (im Hintergrund-Tab gibt es keine Bilder, dort sofort laden)
  const next = document.hidden ? (f) => f() : requestAnimationFrame;
  next(() => setTimeout(async () => {
    try {
      const track = getTrack(settings.track);
      const [assets] = await Promise.all([loadTrackAssets(track.id, cfg.gfx, settings.timeOfDay),
        ...(settings.mode === 'trial' ? [preloadCar(getCar(entries[0].car).id)] : []),
        ...entries.map(e => preloadCar(getCar(e.car).id, e.kind === 'local' && !cfg.gfx.simpleMaterials))]);
      if (show.car) { show.turn.remove(show.car.root); show.car.dispose(); show.car = null; show.carKey = ''; }
      const race = new Race({ post, assets,
        renderer, container: $('#race-ui'), track, settings, entries, net, startAt, prefs: cfg,
        onBest: (trackId, carId, ms) => { const best = cfg.best[trackId] ??= {}; best[carId] = Math.min(ms, best[carId] || Infinity); save(); },
        onEnd: (results) => showResults(results)
      });
      app.race = race;
      app.recorder = new Recorder(race, app.mode, DEVICE);
      app.recorder.bestReference = cfg.best[track.id]?.[race.locals[0]?.spec.id] || 0;
      race.start();
    } catch (err) {
      console.error(err);
      toast('Fehler beim Starten: ' + err.message, 5000);
      endRace();
    }
    showLoading(false);
  }, 30));
}

function checkpoint() {
  if (!app.recorder) return;
  app.recorder.tick(); cfg.log = app.recorder.apply(cfg.log);
  const c = app.race?.locals?.[0];
  if (c?.bestLap > 10000) {
    const best = cfg.best[app.race.track.id] ??= {};
    best[c.spec.id] = Math.min(Math.round(c.bestLap), best[c.spec.id] || Infinity);
  }
  for (const [id, d] of Object.entries(cfg.log.dev)) {
    const s = cfg.stats[id] ??= {};
    for (const k of ['n', 'w', 'p', 'km', 't']) s[k] = Math.max(s[k] || 0, d.all[k] || 0);
  }
}
setInterval(() => app.recorder?.tick(), 250);
setInterval(() => { if (app.recorder) { checkpoint(); save(); } }, 30000);
// Vor dem Kontodienst sichern, damit dessen pagehide die aktuelle Outbox sendet.
window.addEventListener('pagehide', () => { if (app.recorder) { app.recorder.finish(); checkpoint(); save(); } }, { capture: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && app.recorder) { checkpoint(); save(); } }, { capture: true });
window.addEventListener('pageshow', e => {
  if (e.persisted && app.recorder) { app.recorder.done = false; app.recorder.previous = Math.max(0, app.race.raceTime()); }
});
document.addEventListener('contextmenu', e => {
  if (!e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) e.preventDefault();
});
document.addEventListener('dragstart', e => { if (e.target.closest('img, svg, canvas')) e.preventDefault(); });
/** Bestzeiten und Statistik des ersten Spielers festhalten, auch wenn das Rennen abgebrochen wird */
function recordRace(r, recorder = null) {
  const c = r.locals?.[0]; if (!c) return;
  for (const l of [c]) if (l.bestLap > 10000) {
    const t = cfg.best[r.track.id] ??= {};
    t[l.spec.id] = Math.min(Math.round(l.bestLap), t[l.spec.id] || Infinity);
  }
  if (recorder) {
    recorder.finish(); cfg.log = recorder.apply(cfg.log);
    for (const [id, d] of Object.entries(cfg.log.dev)) {
      const s = cfg.stats[id] ??= {};
      for (const k of ['n', 'w', 'p', 'km', 't']) s[k] = Math.max(s[k] || 0, d.all[k] || 0);
    }
  }
  save();
}
function endRace() {
  if (app.race) { try { recordRace(app.race, app.recorder); } catch (e) { console.error(e); } }
  app.place = undefined;
  app.recorder = null;
  if (app.race) { app.race.dispose(); app.race = null; }
  overlay('ov-pause', false); overlay('ov-results', false);
  startShowroom();
}

function showResults(results) {
  const r = app.race;
  if (!r) return;
  recordRace(r, app.recorder);
  const tbody = $('#res-body');
  const mode = r.settings.mode;
  const winner = results.find(x => !x.dnf);
  tbody.innerHTML = results.map((x, i) => {
    const spec = getCar(x.car);
    let time;
    if (x.dnf) time = 'Ausgefallen';
    else if (i === 0 || !winner) time = fmtTime(x.time);
    else if (mode === 'time' && x.laps < winner.laps) time = `+${winner.laps - x.laps} R`;
    else time = '+' + ((x.time - winner.time) / 1000).toFixed(3);
    const pen = x.penalty ? ' <small>(+30 s Strafe)</small>' : '';
    const color = x.color || spec.defaultColor;
    return `<tr class="${x.local ? 'local' : ''}"><td class="p">${x.dnf ? '–' : i + 1}</td><td><i style="background:${color}"></i>${escapeHtml(x.name || '')}</td><td>${escapeHtml(spec.short)}</td><td class="n">${time}${pen}</td><td class="n">${fmtTime(x.best)}</td><td class="n">${x.pitStops ?? '–'}</td></tr>`;
  }).join('');
  const me = results.findIndex(x => x.local); app.place = me;
  $('#res-title').textContent = me === 0 ? 'Sieg!' : me > 0 && !results[me].dnf ? `Platz ${me + 1}` : 'Ergebnis';
  $('#res-again').style.display = app.mode === 'online' ? 'none' : '';
  $('#res-menu').textContent = app.mode === 'online' ? 'Zurück zur Lobby' : 'Fertig';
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
  $('#p-quit').textContent = app.mode === 'trial' ? 'Zeitfahren verlassen' : 'Rennen verlassen';
  if (on) $('#p-resume').focus({ preventScroll: true });
}
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !app.race && currentScreen() !== 'menu') return currentScreen() === 'lobby' ? undefined : back();
  if (e.code === 'Escape' && $('#ov-settings').classList.contains('active')) return $('#ovs-close').click();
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
    net.on('error', (m) => { if (currentScreen() === 'online') codeError(m.msg || 'Das hat nicht geklappt.'); else toast(m.msg || 'Das hat nicht geklappt.'); });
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
$('#ol-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(e.target.value); });
// Sechstes Zeichen getippt oder Code eingefügt: gleich beitreten
$('#ol-code').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  e.target.classList.remove('shake');
  if (e.target.value.length === 6) joinCode(e.target.value);
});
function codeError(msg) {
  $('#ol-status').textContent = msg;
  const i = $('#ol-code'); i.classList.remove('shake'); void i.offsetWidth; i.classList.add('shake');
}

async function joinCode(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return codeError('Der Code hat 6 Zeichen.');
  $('#ol-status').textContent = 'Verbinde …';
  try { await ensureNet(); net.send({ t: 'join', code, name: cfg.name, choice: myChoice() }); }
  catch (e) { $('#ol-status').textContent = e.message; toast(e.message); }
}

function sendMe() { if (net && app.lobby) net.send({ t: 'me', name: cfg.name, choice: myChoice(), ready: app.ready }); }

function inviteLink() { return new URL(`?join=${app.lobby.code}`, location.href.split(/[?#]/)[0]).href; }

function renderLobby() {
  const L = app.lobby; if (!L) return;
  const isHost = L.hostId === net?.id;
  $('#lobby-code').textContent = L.code;
  $('#lobby-link').value = inviteLink();
  const players = L.players || [];
  $('#lobby-count').textContent = `${players.length} von 10`;
  $('#lobby-players').innerHTML = players.map(p => {
    const spec = getCar(p.car);
    const [cls, state] = p.inRace ? ['', 'Im Rennen'] : p.id === L.hostId ? ['', 'Host'] : p.ready ? ['ok', 'Bereit'] : ['', 'Wartet'];
    return `<div class="pl">${thumb(spec.id)}<div><b>${escapeHtml(p.name)}${p.id === net?.id ? ' (du)' : ''}</b><small>#${p.number}, ${escapeHtml(spec.short)}</small></div><em class="${cls}">${state}</em></div>`;
  }).join('');
  const s = { ...cfg.race, ...(L.settings || {}) };
  $('#lobby-hostnote').textContent = isHost ? '' : 'legt der Host fest';
  const box = $('#lobby-opts'), key = isHost ? 'host' : JSON.stringify(s);
  if (box.dataset.key !== L.code + key) {      // als Host nicht neu aufbauen, sonst springt der Regler beim Ziehen
    box.dataset.key = L.code + key;
    raceOptions(box, s, { online: true, locked: !isHost, onChange: (done) => { if (!done) return; cfg.race = { ...cfg.race, ...s }; save(); net.send({ t: 'settings', settings: s }); } });
  }
  const others = players.filter(p => p.id !== L.hostId);
  const allReady = others.every(p => p.ready);
  const racing = L.state === 'race';
  $('#lobby-start').style.display = isHost ? '' : 'none';
  $('#lobby-start').disabled = !allReady || racing;
  $('#lobby-start').textContent = racing ? 'Rennen läuft' : allReady ? 'Rennen starten' : 'Noch nicht alle bereit';
  $('#lobby-ready').style.display = isHost ? 'none' : '';
  $('#lobby-ready').classList.toggle('on', app.ready);
  $('#lobby-ready').textContent = app.ready ? 'Du bist bereit' : 'Bereit';
  const me = players.find(p => p.id === net?.id);
  if (me) showroomCar(cfg.choice[0]);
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
    const base = { eid: e.eid, name: e.name, car: e.car, color: e.color, accent: e.accent, number: e.number, livery: cleanLivery(e.livery) };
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
$('#acc-open').addEventListener('click', () => account.open());
accountButton();
account.init().catch((e) => console.warn('GiG-Konto:', e.message));   // meldet nur an, wer hier schon angemeldet war
go('menu', false);
startShowroom();
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam) {
  app.mode = 'online';
  go('online');
  $('#ol-code').value = joinParam.toUpperCase().slice(0, 6);
  joinCode(joinParam);
}
// Für Entwickler-Konsole (keine Funktion im Spiel)
window.__gt3 = app;
