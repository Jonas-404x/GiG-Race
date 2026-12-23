'use strict';
/*
 * GiG-Race – Server
 * - liefert die statischen Spieldateien aus (public/ + three.js aus node_modules)
 * - verwaltet Lobbys mit Einladungscode
 * - leitet Fahrzeugzustände zwischen den Spielern weiter (Relay, keine Server-Physik → sehr wenig CPU-Last)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { handleAccount } = require('./account-proxy.js');

// Prüft Designs aus dem Netz mit derselben Regel wie das Spiel (ES-Modul, daher nachgeladen)
let cleanLivery = () => undefined;
import('./public/js/cars/livery.js').then(m => { cleanLivery = m.cleanLivery; }, e => console.error('Designs werden nicht übertragen:', e.message));

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, 'public');
const THREE_ROOT = path.join(__dirname, 'node_modules', 'three');

const MAX_CARS = 12;
const MAX_HUMANS = 10;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.hdr': 'image/vnd.radiance',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.webmanifest': 'application/manifest+json'
};

/* ------------------------------------------------------------------ HTTP */

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  if (p !== base && !p.startsWith(base + path.sep)) return null;
  return p;
}

function sendFile(req, res, file, cacheable) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 – nicht gefunden');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    // Vorkomprimierte Variante (z. B. Automodelle .bin.gz), wenn der Browser gzip annimmt
    const gz = file + '.gz';
    const wantsGz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    fs.stat(gz, (gErr, gSt) => {
      const useGz = wantsGz && !gErr && gSt.isFile() && gSt.mtimeMs >= st.mtimeMs;
      const src = useGz ? gSt : st;
      const etag = `"${src.size.toString(36)}-${Math.floor(src.mtimeMs).toString(36)}${useGz ? '-gz' : ''}"`;
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': cacheable ? 'public, max-age=86400' : 'no-cache',
        'ETag': etag,
        'Vary': 'Accept-Encoding',
        'X-Content-Type-Options': 'nosniff'
      };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
      if (useGz) headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = src.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(useGz ? gz : file).pipe(res);
    });
  });
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400); res.end(); return;
  }
  if (handleAccount(req, res)) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405); res.end(); return;
  }
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }));
    return;
  }
  if (urlPath.startsWith('/vendor/three/')) {
    const rel = urlPath.slice('/vendor/three/'.length);
    if (!rel.startsWith('build/') && !rel.startsWith('examples/jsm/')) {
      res.writeHead(404); res.end(); return;
    }
    const f = safeJoin(THREE_ROOT, rel);
    if (!f) { res.writeHead(403); res.end(); return; }
    return sendFile(req, res, f, true);
  }
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';
  const f = safeJoin(ROOT, urlPath);
  if (!f) { res.writeHead(403); res.end(); return; }
  // Immer kurz nachfragen (ETag, 304): sonst sehen Spieler nach einem Update alte Automodelle
  sendFile(req, res, f, false);
});

/* ------------------------------------------------------------- Lobbys */

const rooms = new Map();   // code -> room
const clients = new Map(); // ws -> client
let nextId = 1;

function makeCode() {
  for (let tries = 0; tries < 1000; tries++) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('Kein freier Code');
}

function cleanStr(s, max) {
  if (typeof s !== 'string') return '';
  return s.replace(/[<>&"'`\u0000-\u001f]/g, '').trim().slice(0, max);
}
function clampNum(v, lo, hi, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(hi, Math.max(lo, n));
}
function cleanColor(c, def) {
  return (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) ? c : def;
}

const DEFAULT_SETTINGS = {
  track: 'nuerburgring', mode: 'laps', laps: 5, minutes: 10, bots: 5, botLevel: 1,
  tireWear: 1, mandatoryPit: false, collisions: true, timeOfDay: 'day', finishWait: 60
};

function cleanSettings(s, prev) {
  const o = Object.assign({}, prev || DEFAULT_SETTINGS);
  if (!s || typeof s !== 'object') return o;
  if (typeof s.track === 'string') o.track = cleanStr(s.track, 24) || o.track;
  if (s.mode === 'laps' || s.mode === 'time') o.mode = s.mode;
  if (s.laps !== undefined) o.laps = Math.round(clampNum(s.laps, 1, 99, o.laps));
  if (s.minutes !== undefined) o.minutes = Math.round(clampNum(s.minutes, 1, 180, o.minutes));
  if (s.bots !== undefined) o.bots = Math.round(clampNum(s.bots, 0, MAX_CARS - 1, o.bots));
  if (s.botLevel !== undefined) o.botLevel = Math.round(clampNum(s.botLevel, 0, 3, o.botLevel));
  if (s.tireWear !== undefined) o.tireWear = Math.round(clampNum(s.tireWear, 0, 3, o.tireWear));
  if (s.mandatoryPit !== undefined) o.mandatoryPit = !!s.mandatoryPit;
  if (s.collisions !== undefined) o.collisions = !!s.collisions;
  if (['day', 'evening', 'night'].includes(s.timeOfDay)) o.timeOfDay = s.timeOfDay;
  if (s.finishWait !== undefined) o.finishWait = Math.round(clampNum(s.finishWait, 15, 300, o.finishWait));
  return o;
}

function cleanCarChoice(c, prev) {
  const o = Object.assign({ car: 'lp770', color: '#c8102e', accent: '#111111', number: 7 }, prev || {});
  if (!c || typeof c !== 'object') return o;
  if (typeof c.car === 'string') o.car = cleanStr(c.car, 24) || o.car;
  o.color = cleanColor(c.color, o.color);
  o.accent = cleanColor(c.accent, o.accent);
  if (c.livery !== undefined) o.livery = cleanLivery(c.livery);
  if (c.number !== undefined) o.number = Math.round(clampNum(c.number, 0, 999, o.number));
  return o;
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
function broadcast(room, obj, exceptId) {
  const msg = typeof obj === 'string' ? obj : JSON.stringify(obj);
  for (const p of room.players.values()) if (p.id !== exceptId) send(p.ws, msg);
}

function lobbyView(room) {
  return {
    t: 'lobby',
    code: room.code,
    hostId: room.hostId,
    state: room.state,
    settings: room.settings,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, ready: p.ready, inRace: p.inRace,
      car: p.choice.car, color: p.choice.color, accent: p.choice.accent, number: p.choice.number, livery: p.choice.livery
    }))
  };
}
function pushLobby(room) { broadcast(room, lobbyView(room)); }

function leaveRoom(client) {
  const room = client.room;
  if (!room) return;
  room.players.delete(client.id);
  client.room = null;
  if (room.players.size === 0) {
    if (room.raceTimer) clearTimeout(room.raceTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === client.id) room.hostId = room.players.keys().next().value;
  broadcast(room, { t: 'left', id: client.id, hostId: room.hostId });
  if (room.state === 'race') {
    room.race.entities = room.race.entities.filter(e => e.owner !== client.id);
    maybeEndRace(room);
  }
  pushLobby(room);
}

function joinRoom(client, room) {
  if (room.players.size >= MAX_HUMANS) return send(client.ws, { t: 'error', msg: 'Die Lobby ist voll.' });
  client.room = room;
  client.ready = false;
  client.inRace = false;
  room.players.set(client.id, client);
  send(client.ws, { t: 'joined', id: client.id, code: room.code, serverTime: Date.now() });
  pushLobby(room);
}

function startRace(room, bots) {
  const humans = [...room.players.values()];
  // Startaufstellung: Menschen zufällig, Bots dahinter
  for (let i = humans.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [humans[i], humans[j]] = [humans[j], humans[i]];
  }
  const entities = humans.map(p => ({
    eid: p.id, owner: p.id, name: p.name, bot: false,
    car: p.choice.car, color: p.choice.color, accent: p.choice.accent, number: p.choice.number, livery: p.choice.livery
  }));
  const maxBots = Math.min(room.settings.bots, MAX_CARS - entities.length);
  const botList = Array.isArray(bots) ? bots.slice(0, maxBots) : [];
  botList.forEach((b, i) => {
    const c = cleanCarChoice(b);
    entities.push({
      eid: room.hostId + ':b' + i, owner: room.hostId, bot: true,
      name: cleanStr(b && b.name, 16) || ('Bot ' + (i + 1)),
      car: c.car, color: c.color, accent: c.accent, number: c.number, livery: c.livery
    });
  });
  room.state = 'race';
  room.race = { entities, finishes: [], firstFinishAt: 0, startAt: Date.now() + 6000, ended: false };
  for (const p of room.players.values()) { p.inRace = true; p.ready = false; }
  broadcast(room, { t: 'start', grid: entities, settings: room.settings, startAt: room.race.startAt, serverTime: Date.now() });
  pushLobby(room);
}

function maybeEndRace(room) {
  if (room.state !== 'race' || room.race.ended) return;
  const race = room.race;
  const finishedIds = new Set(race.finishes.map(f => f.eid));
  const allDone = race.entities.every(e => finishedIds.has(e.eid));
  if (allDone || race.entities.length === 0) endRace(room);
}

function endRace(room) {
  if (room.state !== 'race' || room.race.ended) return;
  const race = room.race;
  race.ended = true;
  if (room.raceTimer) { clearTimeout(room.raceTimer); room.raceTimer = null; }
  const mode = room.settings.mode;
  const fin = race.finishes.slice().sort((a, b) =>
    mode === 'time' ? (b.laps - a.laps) || (a.time - b.time) : (a.time - b.time));
  const finishedIds = new Set(fin.map(f => f.eid));
  const results = fin.map(f => ({ ...f, dnf: false }));
  for (const e of race.entities) {
    if (!finishedIds.has(e.eid)) results.push({ eid: e.eid, name: e.name, car: e.car, time: 0, laps: 0, best: 0, dnf: true });
  }
  broadcast(room, { t: 'end', results });
  room.state = 'lobby';
  for (const p of room.players.values()) { p.inRace = false; p.ready = false; }
  pushLobby(room);
}

/* ----------------------------------------------------------- WebSocket */

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024 });

wss.on('connection', (ws) => {
  const client = {
    id: 'p' + (nextId++).toString(36),
    ws, room: null, name: 'Fahrer', ready: false, inRace: false,
    choice: cleanCarChoice(null), alive: true, msgBudget: 0, budgetTs: Date.now()
  };
  clients.set(ws, client);
  ws.on('pong', () => { client.alive = true; });

  ws.on('message', (raw) => {
    // einfache Flutbremse: max. ~120 Nachrichten pro Sekunde
    const now = Date.now();
    if (now - client.budgetTs > 1000) { client.budgetTs = now; client.msgBudget = 0; }
    if (++client.msgBudget > 120) return;

    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    const room = client.room;

    switch (m.t) {
      case 'ping':
        send(ws, { t: 'pong', c: m.c, s: Date.now() });
        break;

      case 'create': {
        if (room) leaveRoom(client);
        client.name = cleanStr(m.name, 16) || 'Fahrer';
        client.choice = cleanCarChoice(m.choice, client.choice);
        const code = makeCode();
        const r = { code, hostId: client.id, players: new Map(), settings: cleanSettings(m.settings), state: 'lobby', race: null, raceTimer: null };
        rooms.set(code, r);
        joinRoom(client, r);
        break;
      }

      case 'join': {
        const code = cleanStr(m.code, 8).toUpperCase();
        const r = rooms.get(code);
        if (!r) { send(ws, { t: 'error', msg: 'Lobby „' + code + '“ nicht gefunden.' }); break; }
        if (room === r) { pushLobby(r); break; }
        if (room) leaveRoom(client);
        client.name = cleanStr(m.name, 16) || 'Fahrer';
        client.choice = cleanCarChoice(m.choice, client.choice);
        joinRoom(client, r);
        break;
      }

      case 'leave':
        leaveRoom(client);
        break;

      case 'me': // Name / Auto / Farbe / Bereit
        if (!room) break;
        if (m.name !== undefined) client.name = cleanStr(m.name, 16) || client.name;
        if (m.choice) client.choice = cleanCarChoice(m.choice, client.choice);
        if (m.ready !== undefined) client.ready = !!m.ready;
        pushLobby(room);
        break;

      case 'settings':
        if (!room || room.hostId !== client.id || room.state !== 'lobby') break;
        room.settings = cleanSettings(m.settings, room.settings);
        pushLobby(room);
        break;

      case 'start': {
        if (!room || room.hostId !== client.id || room.state !== 'lobby') break;
        const notReady = [...room.players.values()].filter(p => p.id !== client.id && !p.ready);
        if (notReady.length) {
          send(ws, { t: 'error', msg: 'Noch nicht bereit: ' + notReady.map(p => p.name).join(', ') });
          break;
        }
        startRace(room, m.bots);
        break;
      }

      case 's': { // Fahrzeugzustände weiterleiten
        if (!room || room.state !== 'race' || !Array.isArray(m.d) || m.d.length > MAX_CARS) break;
        const ownEids = new Set(room.race.entities.filter(e => e.owner === client.id).map(e => e.eid));
        const d = m.d.filter(e => Array.isArray(e) && e.length <= 40 && ownEids.has(e[0]));
        if (!d.length) break;
        broadcast(room, '{"t":"s","d":' + JSON.stringify(d) + '}', client.id);
        break;
      }

      case 'ev': { // kurzlebige Ereignisse (z. B. Kollision), nur weiterleiten
        if (!room || room.state !== 'race' || !m.e || typeof m.e !== 'object') break;
        const s = JSON.stringify(m.e);
        if (s.length > 512) break;
        broadcast(room, '{"t":"ev","f":"' + client.id + '","e":' + s + '}', client.id);
        break;
      }

      case 'fin': {
        if (!room || room.state !== 'race') break;
        const ent = room.race.entities.find(e => e.eid === m.eid && e.owner === client.id);
        if (!ent || room.race.finishes.some(f => f.eid === ent.eid)) break;
        room.race.finishes.push({
          eid: ent.eid, name: ent.name, car: ent.car,
          time: clampNum(m.time, 0, 1e9, 0), laps: Math.round(clampNum(m.laps, 0, 9999, 0)),
          best: clampNum(m.best, 0, 1e7, 0)
        });
        broadcast(room, { t: 'fin', eid: ent.eid, time: m.time, laps: m.laps });
        if (!room.race.firstFinishAt) {
          room.race.firstFinishAt = Date.now();
          room.raceTimer = setTimeout(() => endRace(room), room.settings.finishWait * 1000);
          broadcast(room, { t: 'firstFin', wait: room.settings.finishWait });
        }
        maybeEndRace(room);
        break;
      }

      case 'quit': // Spieler gibt das Rennen auf
        if (!room || room.state !== 'race') break;
        room.race.entities = room.race.entities.filter(e => e.owner !== client.id);
        client.inRace = false;
        broadcast(room, { t: 'gone', owner: client.id });
        maybeEndRace(room);
        pushLobby(room);
        break;
    }
  });

  ws.on('close', () => {
    leaveRoom(client);
    clients.delete(ws);
  });
  ws.on('error', () => {});
});

const heartbeat = setInterval(() => {
  for (const [ws, c] of clients) {
    if (!c.alive) { ws.terminate(); continue; }
    c.alive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
}, 15000);
wss.on('close', () => clearInterval(heartbeat));

// Allein gestartet lauscht der Server selbst, im gemeinsamen GiG-Server hängt er unter /race
if (require.main === module) server.listen(PORT, HOST, () => {
  console.log(`GiG-Race läuft auf http://localhost:${PORT}`);
});
module.exports = { server };
