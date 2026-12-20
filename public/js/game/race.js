/*
 * GiG-Race – Rennsitzung
 * Feste Physikschleife (240 Hz), Kollisionen, Runden/Sektoren, Boxenstopps, Startampel,
 * Windschatten, KI, Kameras, Splitscreen, Sound und Online-Synchronisation.
 */
import * as THREE from 'three';
import { RenderPose, pauseScale, normalBraking } from './presentation.js';
import { TimeTrial } from './timeTrial.js';
import { Vehicle } from '../physics/vehicle.js';
import { collideCars, collideWalls } from '../physics/collisions.js';
import { Post } from '../post.js';
import { TireFx } from './tireFx.js';
import { buildCarModel, setCarEnvMap } from '../cars/carModel.js';
import { getCar, CARS } from '../cars/specs.js';
import { buildTrackScene } from '../track/trackMesh.js';
import { BotDriver } from './ai.js';
import { PlayerHud, SharedHud, fmtTime } from './hud.js';
import { endInputFrame } from './input.js';
import { audio } from '../audio/engineAudio.js';
import { packState, RemoteBody } from '../net/net.js';
import { DEFAULT_SETTINGS } from '../settings.js';
import { simplifyMaterials } from '../gfxUtil.js';

const PHYS_DT = 1 / 240;
const MAX_STEPS = 24; // max. 0,1 s Physik pro Frame (verhindert Todesspirale)
const BOT_LEVELS = [0.55, 0.75, 0.9, 1.0];

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Race {
  /**
   * opts: {
   *  renderer, container, track (Track), settings, entries:[{eid,name,car,color,accent,number,kind:'local'|'bot'|'remote', input?}],
   *  net?, isHost?, startAt? (Serverzeit), quality, onEnd(results), onQuit()
   * }
   */
  constructor(opts) {
    this.opts = opts;
    this.renderer = opts.renderer;
    this.track = opts.track;
    this.settings = opts.settings;
    this.timeTrial = this.settings.mode === 'trial';
    this.net = opts.net || null;
    this.online = !!this.net;
    // Spieler-Einstellungen (Grafik, Ansicht, Ton); Verweis bleibt, damit Änderungen im Pausenmenü wirken
    this.prefs = opts.prefs || structuredClone(DEFAULT_SETTINGS);
    this.gfx = this.prefs.gfx;
    this.quality = this.gfx.shadows;
    this.container = opts.container;
    this.scene = new THREE.Scene();
    this.cars = [];
    this.locals = [];
    this.running = false;
    this.phase = 'pre';           // pre → countdown → race → done
    this.leaderFinished = false;
    this.firstFinishAt = 0;
    this.results = [];
    this.disposed = false;
    this.paused = false;
    this.acc = 0;
    this.sendAcc = 0;
    this.frameT = performance.now();
    // Offline: eigene Spielzeit, die in der Pause stehen bleibt (Zeitlupe bis Stillstand)
    this.simNow = performance.now(); this.timeScale = 1;
    this.fpsAcc = 0; this.fpsN = 0; this.fps = 60;
    this.unsub = [];

    this.buildWorld();
    this.buildCars(opts.entries);
    this.post = opts.post || new Post(this.renderer);
    const weak = this.gfx.preset === 'potato' || this.gfx.simpleMaterials;
    this.tireFx = new TireFx(this.scene, { marks: weak ? 1500 : 6000, smoke: !weak, night: this.settings.timeOfDay === 'night' });
    this.buildViews();
    if (this.timeTrial) this.trial = new TimeTrial(this, this.locals[0]);
    if (this.online) this.bindNet();

    audio.setMix({ gears: this.prefs.sound.gears ?? .8, engine: this.prefs.sound.engine, effects: this.prefs.sound.effects, ui: this.prefs.sound.ui });

    // Startzeit
    const now = this.clock();
    this.startTime = this.timeTrial ? now : opts.startAt ?? (now + 5200);
    if (this.timeTrial) { this.phase = 'race'; this.world.setStartLights(0); }
    this.loop = this.loop.bind(this);
  }

  clock() { return this.online ? this.net.serverNow() : this.simNow; }
  raceTime() { return this.clock() - this.startTime; }

  /* ---------------------------------------------------------------- Welt */
  buildWorld() {
    const r = this.renderer;
    const profileCar = CARS[0];
    this.world = buildTrackScene(this.track, { timeOfDay: this.settings.timeOfDay, gfx: this.gfx, profile: this.track.speedProfile(profileCar), assets: this.opts.assets });
    this.scene.add(this.world.group);
    this.scene.fog = this.world.fog;
    this.scene.background = new THREE.Color(this.world.background);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = this.world.exposure;
    r.shadowMap.enabled = this.gfx.shadows > 0;
    if (this.gfx.simpleMaterials) {
      // Extrem-Leistung: einfache Beleuchtung, Startampel auf die vereinfachten Materialien spiegeln
      simplifyMaterials(this.world.group);
      const setL = this.world.setStartLights;
      this.world.setStartLights = (n) => {
        setL(n);
        this.world.group.traverse(o => {
          const m = o.material;
          if (m && m.isMeshLambertMaterial && o.userData.srcMat) { m.color.copy(o.userData.srcMat.color); m.emissive.copy(o.userData.srcMat.emissive); m.emissiveIntensity = o.userData.srcMat.emissiveIntensity; }
        });
      };
    }
    this.buildRacingLine();
    if (!this.gfx.reflections || this.gfx.simpleMaterials) {
      // keine Spiegelungen: spart das Umgebungs-Rendering und Speicher
      setCarEnvMap(null, 1);
      this.world.setStartLights(0);
      return;
    }
    // Umgebungs-Map für Lack-Reflexionen aus dem Himmel
    const pm = new THREE.PMREMGenerator(r);
    const envScene = new THREE.Scene();
    const sky = this.world.sky.clone();
    envScene.add(sky);
    // Boden mitspiegeln, sonst leuchtet die untere Wagenhälfte wie der Himmel
    const floorK = { day: 1.1, evening: 0.45, night: 0.03 }[this.settings.timeOfDay] ?? 1.1;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(9000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1, 0.8).multiplyScalar(floorK), side: THREE.DoubleSide }));
    floor.position.y = -60; envScene.add(floor);
    this.envRT = pm.fromScene(envScene, 0, 1, 30000);
    // Nur der Lack spiegelt die Umgebung; die Strecke bekommt ihr Licht von Sonne/Himmel-Licht
    const envK = { day: 0.16, evening: 0.3, night: 0.8 }[this.settings.timeOfDay] ?? 0.16;
    setCarEnvMap(this.envRT.texture, envK); // HDR-Himmel ist viel heller als das Showroom-Licht
    pm.dispose();
    this.world.setStartLights(0);
  }

  /* ---------------------------------------------------------------- Autos */
  buildCars(entries) {
    const tr = this.track;
    const level = BOT_LEVELS[this.settings.botLevel ?? 1];
    const wear = this.timeTrial ? 0 : [0, 1, 2.5, 5][this.settings.tireWear ?? 1];
    entries.forEach((e, gridIdx) => {
      const spec = getCar(e.car);
      const g = this.gfx;
      const model = buildCarModel(spec, { color: e.color, accent: e.accent, number: e.number, name: e.name, livery: e.livery },
        { detail: g.carDetail, own: e.kind === 'local', simple: g.simpleMaterials, texture: g.simpleMaterials ? 512 : e.kind === 'local' ? 2048 : 1024 });
      model.root.traverse(o => { if (o.isMesh && o.castShadow) o.castShadow = g.shadows > 0; });
      model.setHeadlights(this.settings.timeOfDay !== 'day');
      this.scene.add(model.root);
      const car = {
        eid: e.eid, name: e.name, spec, kind: e.kind, color: e.color || spec.defaultColor, number: e.number,
        model, vehicle: null, remote: null, body: null, bot: null, input: e.input || null,
        lapsDone: 0, crossedStart: false, sectorMask: 0, lapStart: 0, lastLap: 0, bestLap: 0, lapTimes: [],
        progress: 0, trackS: 0, trackD: 0, speed: 0, prevS: 0,
        finished: false, finishTime: 0, finishOrder: 0, pitBox: tr.pit.boxes[gridIdx % tr.pit.boxes.length],
        pitStops: 0, inPit: false, service: 0, gridIdx, camMode: 0, flipT: 0, sound: null, gone: false,
        bestRef: null, curRef: [], hud: null, impactCooldown: 0
      };
      if (e.kind === 'remote') {
        car.remote = new RemoteBody(spec);
        const g = tr.gridSlot(gridIdx);
        car.remote.pos.set(g.x, g.y + spec.phys.cgHeight, g.z);
        car.remote.quat.setFromAxisAngle(_v1.set(0, 1, 0), g.heading);
        car.body = car.remote;
      } else {
        const v = new Vehicle(spec);
        const g = this.timeTrial ? tr.pointAt(tr.wrapS(tr.length - 250), 0) : tr.gridSlot(gridIdx);
        v.reset(g.x, g.z, g.heading, tr);
        if (this.timeTrial) car.prevS = v.trackS = tr.wrapS(tr.length - 250);
        v.wearRate = wear;
        v.gear = this.timeTrial ? 1 : 0; // Neutral bis zum Start
        car.vehicle = v; car.body = v; car.renderPose = new RenderPose(v);
        if (e.kind === 'bot') {
          v.assists = { abs: 2, tc: 2, esc: 1 };
          car.bot = new BotDriver(car, tr, Math.min(1, level + (Math.random() - 0.5) * 0.08));
        } else {
          // Verweis auf die Einstellungen: Änderungen im Pausenmenü wirken sofort
          car.assists = e.assists || { abs: 2, tc: 2, esc: 1, autoShift: true };
          v.assists = car.assists;
          v.autoShift = car.assists.autoShift ?? true;
          car.camMode = e.camMode ?? this.prefs.view.defaultCam ?? 0;
          this.locals.push(car);
        }
      }
      // Sound
      if (audio.ctx) {
        const isLocal = e.kind === 'local';
        car.sound = audio.createCarSound(spec.sound, { volume: isLocal ? 0.9 : 0 });
      }
      this.cars.push(car);
    });
  }

  /* ---------------------------------------------------------------- Ansichten / HUD */
  buildViews() {
    this.views = this.locals.map((car, i) => {
      const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
      const view = { car, cam, pos: new THREE.Vector3(), look: new THREE.Vector3(), vel: new THREE.Vector3(), init: false, shake: 0, idx: i };
      car.hud = new PlayerHud(this.container, { plain: this.gfx.simpleMaterials });
      return view;
    });
    if (!this.views.length) {
      // reiner Zuschauer (sollte nicht vorkommen) → erstes Auto verfolgen
      const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
      this.views.push({ car: this.cars[0], cam, pos: new THREE.Vector3(), look: new THREE.Vector3(), vel: new THREE.Vector3(), init: false, shake: 0, idx: 0 });
    }
    this.shared = new SharedHud(this.container, this.track);
    this.resize();
    this.applyHudPrefs();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.gfx.maxDpr) * this.gfx.renderScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const n = this.views.length;
    this.views.forEach((v, i) => {
      const vh = h / n;
      v.rect = { x: 0, y: i * vh, w, h: vh };
      v.cam.aspect = w / vh;
      v.cam.updateProjectionMatrix();
      if (v.car.hud) v.car.hud.setRect(0, i * vh, w, vh);
    });
    this.container.classList.toggle('split', n > 1);
  }

  /* ---------------------------------------------------------------- Netzwerk */
  bindNet() {
    const net = this.net;
    this.unsub.push(net.on('s', (m) => {
      for (const a of m.d) {
        const car = this.cars.find(c => c.eid === a[0]);
        if (car && car.remote) car.remote.push(a);
      }
    }));
    this.unsub.push(net.on('gone', (m) => {
      for (const c of this.cars) if (c.kind === 'remote' && (c.eid === m.owner || c.eid.startsWith(m.owner + ':'))) this.removeCar(c);
    }));
    this.unsub.push(net.on('left', (m) => {
      for (const c of this.cars) if (c.kind === 'remote' && (c.eid === m.id || c.eid.startsWith(m.id + ':'))) this.removeCar(c);
    }));
    this.unsub.push(net.on('fin', (m) => {
      const c = this.cars.find(x => x.eid === m.eid);
      if (c && c.kind === 'remote' && !c.finished) { c.finished = true; c.finishTime = m.time; this.onAnyFinish(c); }
    }));
    this.unsub.push(net.on('end', (m) => { this.finishRace(m.results); }));
  }

  removeCar(c) {
    if (c.gone) return;
    c.gone = true;
    this.scene.remove(c.model.root);
    if (c.sound) { c.sound.dispose(); c.sound = null; }
  }

  /* ---------------------------------------------------------------- Start / Schleife */
  start() {
    this.running = true;
    document.body.classList.add('in-race');
    this.resize(); // Container ist erst jetzt sichtbar
    requestAnimationFrame(this.loop);
  }

  loop(now) {
    if (this.disposed) return;
    requestAnimationFrame(this.loop);
    // Bildraten-Begrenzung (Bild auslassen, wenn zu früh); 1 ms Toleranz gegen Schwanken
    const cap = this.gfx.fpsCap;
    if (cap > 0 && now - this.frameT < 1000 / cap - 1) return;
    let dt = (now - this.frameT) / 1000;
    this.frameT = now;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.1);
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0;
      if (this.fpsEl) this.fpsEl.textContent = Math.round(this.fps) + ' FPS';
    }

    if (this.online) this.update(dt);
    else {
      // weich abbremsen bzw. anlaufen statt hartem Schnitt
      this.timeScale = pauseScale(this.timeScale, this.paused, dt);
      const sdt = dt * this.timeScale;
      if (sdt > 0) { this.simNow += sdt * 1000; this.update(sdt); }
    }
    this.render(dt);
    endInputFrame();
  }

  update(dt) {
    const rt = this.raceTime();
    // Phasen
    if (this.phase === 'pre' && rt > -5000) this.phase = 'countdown';
    if (this.phase === 'countdown') {
      const n = Math.max(0, Math.min(5, Math.floor((rt + 5000) / 1000) + 1));
      if (n !== this.lightsShown) {
        this.lightsShown = n;
        this.world.setStartLights(n);
        if (n > 0) audio.playUi('countdown');
      }
      if (rt >= 0) {
        this.phase = 'race';
        this.world.setStartLights(0);
        audio.playUi('go');
        for (const c of this.cars) if (c.vehicle) { c.vehicle.gear = 1; c.lapStart = 0; }
        for (const c of this.locals) c.hud.message('Los!', 1200, 'go');
      }
    }
    const racing = this.phase === 'race' || this.phase === 'done';

    // Eingaben
    for (const c of this.locals) {
      const v = c.vehicle;
      const inp = c.input;
      _q.copy(v.quat).invert();
      _v1.copy(v.vel).applyQuaternion(_q);
      const slip = Math.abs(_v1.z) > 3 ? Math.atan2(_v1.x, Math.abs(_v1.z)) : 0;
      // Physik: +Lenkung = links (lokales +X zeigt nach links). Eingabe: +1 = rechts → Vorzeichen tauschen
      inp.update(dt, v.speed, { slipAngle: -slip, vehicle: v });
      if (c.finished && c.bot) continue;
      let thr = inp.throttle, brk = inp.brake;
      const A = c.assists || {};
      v.autoShift = A.autoShift ?? true;
      // Bremshilfe: Bremsbedarf aus dem Geschwindigkeitsprofil der nächsten 160 m
      c.brakeWarn = false;
      if (A.brakeAssist && racing && !c.inPit && v.speed > 12) {
        const need = this.brakeNeed(c, v);
        if (need > 7.5) c.brakeWarn = true;
        if (A.brakeAssist === 2 && need > 6.5) { brk = Math.max(brk, Math.min(1, (need - 6.5) / 6)); thr = Math.min(thr, Math.max(0, 1 - (need - 6.5) / 2)); }
      }
      v.input.throttle = thr;
      v.input.brake = brk;
      v.input.steer = -inp.steer;
      v.input.handbrake = inp.handbrake;
      if (!racing) { v.input.brake = 1; v.input.handbrake = 1; }
      if (racing && !v.autoShift) {
        if (inp.events.shiftUp) v.shiftUp();
        if (inp.events.shiftDown) v.shiftDown();
      } else if (racing && inp.events.shiftDown && v.speed < 1) {
        v.gear = -1;
      }
      if (inp.events.cam) { c.camMode = (c.camMode + 1) % 5; if (c.camMode === 4 && !(c.model && c.model.hasCockpit)) c.camMode = 0; }
      if (inp.events.reset && racing && c.service <= 0) this.resetCar(c, true);
    }

    // KI
    const others = this.cars.filter(c => !c.gone).map(c => {
      c.trackS = c.vehicle ? c.vehicle.trackS : this.track.wrapS(c.remote.progress);
      c.trackD = c.vehicle ? c.vehicle.trackD : c.remote.trackD;
      c.speed = c.vehicle ? c.vehicle.speed : c.remote.speed;
      return c;
    });
    for (const c of this.cars) {
      if (c.bot && c.vehicle && !c.gone) {
        c.bot.update(dt, others, racing);
        if (c.bot.needsReset()) this.resetCar(c, false);
      }
    }

    // Entfernte Autos interpolieren (100 ms Puffer)
    if (this.online) {
      const tRender = this.net.serverNow() - 110;
      for (const c of this.cars) if (c.remote && !c.gone) c.remote.sample(tRender);
    }

    // Windschatten
    this.computeDraft();

    // Physik mit festem Zeitschritt
    this.acc += dt;
    let steps = 0;
    const simCars = this.cars.filter(c => c.vehicle && !c.gone);
    const remotes = this.cars.filter(c => c.remote && !c.gone && c.remote.hasData);
    const collide = this.settings.collisions !== false;
    while (this.acc >= PHYS_DT && steps < MAX_STEPS) {
      for (const c of simCars) {
        const v = c.vehicle;
        v.pitLimiter = this.track.inPitLimitZone(v.trackS, v.trackD);
        if (c.service > 0) { v.input.throttle = 0; v.input.brake = 0; v.input.handbrake = 1; }   // Dauerbremse würde den Rückwärtsgang einlegen
        c.renderPose.capture(v);
        v.step(PHYS_DT, this.track);
        if (this.trial) this.trial.validate();
      }
      // Kollisionen (jeden zweiten Schritt reicht für Stabilität und spart Zeit)
      if (steps % 2 === 0) {
        for (const c of simCars) {
          const imp = collideWalls(c.vehicle, this.track);
          if (imp > 0) c.vehicle.impact = Math.max(c.vehicle.impact, imp);
        }
        if (collide && racing) {
          for (let i = 0; i < simCars.length; i++) {
            for (let j = i + 1; j < simCars.length; j++) {
              const imp = collideCars(simCars[i].vehicle, simCars[j].vehicle, true, true);
              if (imp > 0.5) { simCars[i].vehicle.impact = Math.max(simCars[i].vehicle.impact, imp); simCars[j].vehicle.impact = Math.max(simCars[j].vehicle.impact, imp); }
            }
            for (const r of remotes) {
              const imp = collideCars(simCars[i].vehicle, r.remote, true, false);
              if (imp > 0.5) simCars[i].vehicle.impact = Math.max(simCars[i].vehicle.impact, imp);
            }
          }
        }
      }
      this.acc -= PHYS_DT;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;

    // Rennlogik pro Auto
    for (const c of this.cars) {
      if (c.gone) continue;
      if (c.vehicle) this.updateCarLogic(c, dt, racing, rt);
      else this.updateRemoteLogic(c);
    }

    // Online-Zustände senden (30 Hz)
    if (this.online) {
      this.sendAcc += dt;
      if (this.sendAcc >= 1 / 30) {
        this.sendAcc = 0;
        const t = this.net.serverNow();
        const d = this.cars.filter(c => c.vehicle && !c.gone).map(c => packState(c, t));
        if (d.length) this.net.send({ t: 's', d });
      }
    }

    // Rennende (offline)
    if (!this.online && !this.timeTrial && this.phase === 'race') {
      const active = this.cars.filter(c => !c.gone);
      const allDone = active.every(c => c.finished);
      const humansDone = this.locals.every(c => c.finished);
      const waited = this.firstFinishAt && (rt - this.firstFinishAt) > (this.settings.finishWait ?? 60) * 1000;
      if (allDone || (humansDone && waited) || (this.firstFinishAt && waited)) this.finishRace(null);
    }
    // Ende-Fallback online: alle eigenen fertig und Server antwortet nicht
  }

  computeDraft() {
    const cars = this.cars.filter(c => !c.gone);
    for (const a of cars) {
      if (!a.vehicle) continue;
      let draft = 0;
      const va = a.vehicle;
      const fwd = _v1.set(0, 0, 1).applyQuaternion(va.quat);
      for (const b of cars) {
        if (b === a) continue;
        const bp = b.body.pos;
        _v2.copy(bp).sub(va.pos);
        const ahead = _v2.dot(fwd);
        if (ahead < 3 || ahead > 40) continue;
        const lat = Math.sqrt(Math.max(0, _v2.lengthSq() - ahead * ahead));
        if (lat > 2.4) continue;
        draft = Math.max(draft, (1 - ahead / 40) * (1 - lat / 2.4));
      }
      va.draft = draft;
    }
  }

  updateCarLogic(c, dt, racing, rt) {
    const v = c.vehicle, tr = this.track, L = tr.length;
    const s = v.trackS;
    c.trackS = s; c.trackD = v.trackD; c.speed = v.speed;
    c.inPit = tr.isInPitLane(s, v.trackD);
    // Linie überquert?
    if (racing) {
      const prev = c.prevS;
      if (prev > L - 80 && s < 80) this.crossLine(c, rt);
      else if (prev < 80 && s > L - 80) { c.sectorMask = 0; this.trial?.invalidate(); } // rückwärts über die Linie
      if (s > L / 3 && s < L / 3 + 150) c.sectorMask |= 1;
      if (s > 2 * L / 3 && s < 2 * L / 3 + 150 && (c.sectorMask & 1)) c.sectorMask |= 2;
      // Referenz für Delta-Anzeige (Zeit an Streckenpunkten der aktuellen Runde)
      if (c.crossedStart && !c.finished) {
        const k = Math.floor(s / 20);
        if (c.curRef[k] === undefined) c.curRef[k] = rt - c.lapStart;
      }
    }
    c.prevS = s;
    if (this.trial) this.trial.record(rt);
    c.progress = c.crossedStart ? c.lapsDone * L + s : (s > L / 2 ? s - L : s);

    // Box: Service
    if (!this.timeTrial && racing && c.inPit && c.service <= 0) {
      const box = c.pitBox;
      let ds = tr.wrapS(s - box.s); if (ds > L / 2) ds -= L;
      if (Math.abs(ds) < 3.2 && Math.abs(v.trackD - box.d) < 2.6 && Math.abs(v.speed) < 0.8 && !c.serviced) {
        c.service = 4.5 + v.tireWear * 2;
        c.serviceTotal = c.service;
        if (c.hud) c.hud.message('Boxenstopp', 1500);
      }
    }
    if (c.service > 0) {
      c.service -= dt;
      if (c.hud) c.hud.sub(`Reifenwechsel … ${Math.max(0, c.service).toFixed(1)} s`);
      if (c.service <= 0) {
        v.tireWear = 0; c.pitStops++; c.serviced = true;
        if (c.bot) { c.bot.pitPhase = 3; }
        if (c.hud) { c.hud.sub(''); c.hud.message('Neue Reifen!', 1500, 'go'); }
      }
    }
    if (!c.inPit) c.serviced = false;
    if (c.hud && c.service <= 0) {
      if (v.pitLimiter) c.hud.sub('Boxengasse – Begrenzer 80 km/h' + (c.inPit && !c.serviced ? ' · An deinem Platz anhalten für neue Reifen' : ''));
      else if (this.settings.mandatoryPit && c.pitStops === 0 && racing && !c.finished) c.hud.sub(this.isLastLap(c) ? 'Pflicht-Boxenstopp fehlt! (+30 s)' : '');
      else c.hud.sub('');
    }
    // Bot-Boxenstrategie
    if (c.bot && !c.finished && c.bot.pitPhase === 0) {
      const lapsTotal = this.settings.mode === 'laps' ? this.settings.laps : 99;
      if ((this.settings.mandatoryPit && c.pitStops === 0 && c.lapsDone >= Math.max(1, Math.floor(lapsTotal / 2) - (c.gridIdx % 2)) && c.lapsDone < lapsTotal - 1)
        || (v.tireWear > 0.72 && c.lapsDone < lapsTotal - 1)) c.bot.wantPit = true;
    }
    if (c.bot && c.bot.pitPhase === 1 && c.service > 0) c.bot.pitPhase = 2;

    // Überschlag / aus der Welt gefallen → zurücksetzen
    const up = _v3.set(0, 1, 0).applyQuaternion(v.quat);
    if (up.y < 0.25 && Math.abs(v.speed) < 3) c.flipT += dt; else c.flipT = 0;
    const ground = tr.p[Math.floor(s / 2) % tr.n].y;
    if (c.flipT > 2.5 || v.pos.y < ground - 15 || v.nanReset) { v.nanReset = false; this.resetCar(c, false); }

    // Sound
    if (c.sound) {
      let slip = 0;
      for (const w of v.wheels) if (w.contact) slip = Math.max(slip, Math.min(1, Math.max(0, w.slipSpeed - 1.2) / 7));
      const st = {
        rpm: v.rpm, idleRpm: v.spec.phys.engine.idle, maxRpm: v.spec.phys.engine.limiter, throttle: v.effThrottle,
        load: v.effThrottle * (1 - v.clutchSlip * 0.3), speed: v.speed, slip, surface: v.wheels[2].surface,
        gear: v.gear, wheelOmega: (v.wheels[2].omega + v.wheels[3].omega) / 2, gearRatio: v.gearRatio(),
        inside: c.camMode === 4, local: c.kind === 'local',
        impact: v.impact, scrape: v.scrape, limiter: v.limiterTimer > 0, shift: c._lastGear !== v.gear
      };
      c.sound.update(st, dt);
      if (v.impact > 3) { for (const l of this.locals) if (l === c && l.input) l.input.vibrate(v.impact / 20); }
    }
    c._lastGear = v.gear;
    v.impact = 0;
    if (this.trial && c.crossedStart && !this.trial.valid) c.hud?.sub('Runde ungültig · Nächste Runde zählt wieder');
  }

  isLastLap(c) {
    return this.settings.mode === 'laps' ? c.lapsDone >= this.settings.laps - 1 : this.raceTime() > this.settings.minutes * 60000;
  }

  crossLine(c, rt) {
    if (this.trial) { this.trial.cross(rt); return; }
    if (!c.crossedStart) {
      c.crossedStart = true; c.sectorMask = 0; c.curRef = [];
      return;
    }
    if (c.sectorMask !== 3) { c.sectorMask = 0; return; } // Runde nicht vollständig gefahren
    c.sectorMask = 0;
    const lapTime = rt - c.lapStart;
    c.lapStart = rt;
    c.lapsDone++;
    c.lastLap = lapTime;
    c.lapTimes.push(lapTime);
    const isBest = !c.bestLap || lapTime < c.bestLap;
    if (isBest) { c.bestLap = lapTime; c.bestRef = c.curRef; }
    c.curRef = [];
    if (c.finished) return;
    const mode = this.settings.mode;
    let finish = false;
    if (mode === 'laps' && c.lapsDone >= this.settings.laps) finish = true;
    if (mode === 'time' && rt >= this.settings.minutes * 60000 && (this.leaderFinished || this.isLeader(c))) finish = true;
    if (this.leaderFinished) finish = true;
    if (finish) {
      c.finished = true; c.finishTime = rt;
      if (this.settings.mandatoryPit && c.pitStops === 0) { c.finishTime += 30000; c.penalty = 30000; }
      this.onAnyFinish(c);
      if (c.hud) { c.hud.message(this.positionOf(c) === 1 ? 'Sieg!' : 'Platz ' + this.positionOf(c), 4000, 'finish'); audio.playUi('finish'); }
      if (this.online && c.vehicle) this.net.send({ t: 'fin', eid: c.eid, time: c.finishTime, laps: c.lapsDone, best: c.bestLap });
      // Auslaufrunde von der KI fahren lassen
      if (!c.bot) c.bot = new BotDriver(c, this.track, 0.5);
    } else if (c.hud) {
      const lapsLeft = mode === 'laps' ? this.settings.laps - c.lapsDone : null;
      c.hud.message((isBest ? 'Beste Runde ' : 'Runde ') + fmtTime(lapTime), 2200, isBest ? 'best' : '');
      if (lapsLeft === 1 || (mode === 'time' && rt >= this.settings.minutes * 60000)) setTimeout(() => c.hud && c.hud.message('Letzte Runde', 2000), 2300);
      audio.playUi('lap');
    }
  }

  onAnyFinish(c) {
    if (!this.leaderFinished) { this.leaderFinished = true; this.firstFinishAt = this.raceTime(); }
    c.finishOrder = this.cars.filter(x => x.finished).length;
  }

  isLeader(c) { return this.order()[0] === c; }

  updateRemoteLogic(c) {
    const r = c.remote;
    c.progress = r.progress; c.lapsDone = r.lapsDone; c.speed = r.speed; c.trackD = r.trackD;
    c.trackS = this.track.wrapS(r.progress);
    c.pitStops = r.pitStops;
    if (r.flags & 4) c.finished = true;
  }

  order() {
    const list = this.cars.filter(c => !c.gone);
    return list.sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime || 0) - (b.finishTime || 0);
      if (a.finished !== b.finished) {
        // fertige Autos vor nicht fertigen mit gleicher/geringerer Rundenzahl
        return a.finished ? -1 : 1;
      }
      return b.progress - a.progress;
    });
  }
  positionOf(c) { return this.order().indexOf(c) + 1; }

  resetCar(c, manual) {
    this.trial?.invalidate();
    const v = c.vehicle, tr = this.track;
    for (const view of this.views) if (view.car === c) view.init = false;   // Kamera sofort hinter das Auto
    // Auf die Ideallinie etwas zurück setzen
    const s = tr.wrapS(v.trackS - (manual ? 0 : 10));
    const i = Math.floor(s / 2) % tr.n;
    const d = Math.max(-tr.roadHalf + 2, Math.min(tr.roadHalf - 2, tr.line[i].d));
    const p = tr.pointAt(s, d);
    // Platz frei? sonst etwas versetzen
    for (const o of this.cars) {
      if (o === c || o.gone) continue;
      if (o.body.pos.distanceTo(_v1.set(p.x, p.y, p.z)) < 6) { const p2 = tr.pointAt(s, -d * 0.6 + (d >= 0 ? -3 : 3)); p.x = p2.x; p.z = p2.z; break; }
    }
    v.hint.seg = -1;
    v.reset(p.x, p.z, p.heading, tr);
    c.renderPose.capture(v);
    v.tireWear = Math.min(1, v.tireWear);
    if (c.bot) { c.bot.offTrackT = 0; c.bot.stuckT = 0; c.bot.reverseT = 0; }
    c.prevS = v.trackS = tr.wrapS(s);
    if (c.hud && manual) c.hud.message('Zurückgesetzt', 900);
  }

  /* ---------------------------------------------------------------- Rendern */
  render(dt) {
    const r = this.renderer;
    // Modelle synchronisieren
    for (const c of this.cars) {
      if (c.gone) continue;
      if (c.vehicle) {
        c.renderBody = c.renderPose.sample(c.vehicle, this.acc / PHYS_DT);
        c.model.syncFromVehicle(c.renderBody);
        if (dt > 0 && (this.online || this.timeScale > 0)) this.tireFx.track(c);
      }
      else if (c.remote.hasData) c.model.syncSimple(c.remote.pos, c.remote.quat, c.remote.steer, c.remote.wheelAngle, c.remote.braking);
    }
    // Sound anderer Autos: Lautstärke nach Entfernung zur ersten Kamera
    const listener = this.views[0].cam.position;
    for (const c of this.cars) {
      if (!c.sound || c.kind === 'local' || c.gone) continue;
      const dist = c.body.pos.distanceTo(listener);
      const vol = Math.max(0, 1 - dist / 140) ** 2 * 0.55 * (this.prefs.sound.opponents ?? 1);
      c.sound.setVolume(vol);
      if (vol > 0.01) {
        const st = c.vehicle
          ? { rpm: c.vehicle.rpm, idleRpm: c.spec.phys.engine.idle, maxRpm: c.spec.phys.engine.limiter, throttle: c.vehicle.effThrottle, load: c.vehicle.effThrottle, speed: c.vehicle.speed, slip: 0, surface: 0 }
          : { rpm: c.remote.rpm, idleRpm: c.spec.phys.engine.idle, maxRpm: c.spec.phys.engine.limiter, throttle: 0.7, load: 0.7, speed: c.remote.speed, slip: 0, surface: 0 };
        if (c.remote) c.sound.update(st, dt);
        // relativ zur Kamera stereo positionieren
        _v1.copy(c.body.pos).sub(listener);
        const camRight = _v2.set(1, 0, 0).applyQuaternion(this.views[0].cam.quaternion);
        c.sound.setPan(Math.max(-0.9, Math.min(0.9, _v1.dot(camRight) / Math.max(10, dist))));
      }
    }

    // HUD-Daten
    const order = this.order();
    const rt = this.raceTime();
    this.trial?.render(rt);
    for (const view of this.views) {
      this.updateCamera(view, this.online ? dt : dt * this.timeScale);
      const c = view.car;
      if (c.hud && c.vehicle) {
        const v = c.vehicle;
        let delta = null;
        if (c.bestRef && c.crossedStart && !c.finished) {
          const k = Math.floor(v.trackS / 20);
          const cur = c.curRef[k], ref = c.bestRef[k];
          if (cur !== undefined && ref !== undefined) delta = cur - ref;
        }
        if (this.trial) delta = this.trial.delta(rt);
        c.hud.update(dt, {
          pos: order.indexOf(c) + 1, total: order.length,
          lap: c.lapsDone + 1, laps: this.settings.laps, mode: this.settings.mode,
          timeLeft: this.settings.minutes * 60000 - Math.max(0, rt),
          lapPart: c.crossedStart ? (v.trackS || 0) / this.track.length : 0,
          lapTime: this.timeTrial && !c.crossedStart ? 0 : this.phase === 'race' || this.phase === 'done' ? (c.finished ? c.lastLap : rt - c.lapStart) : 0,
          last: c.lastLap, best: c.bestLap, speed: v.speed, gear: v.gear, rpm: v.rpm,
          maxRpm: v.spec.phys.engine.limiter, shiftRpm: v.spec.phys.engine.shiftUp,
          tc: v.tcActive, abs: v.absActive, pit: v.pitLimiter, wear: v.tireWear, delta,
          throttle: v.input.throttle, brake: v.input.brake,
          esc: v.escActive, brakeWarn: c.brakeWarn, units: this.prefs.view.units
        });
      }
    }
    // gemeinsame Anzeigen (4×/s Rangliste)
    this.boardT = (this.boardT || 0) - dt;
    if (this.boardT <= 0) {
      this.boardT = 0.25;
      const leader = order[0];
      this.shared.updateBoard(order, this.locals.map(c => c.eid), (c, i) => {
        if (i === 0) return c.finished ? 'Ziel' : 'R' + Math.max(1, c.lapsDone + 1);
        if (c.finished) return fmtTime(c.finishTime - (leader.finishTime || 0)).replace(/^0:0?(?=\d)/, '+');
        const lapDiff = Math.floor((leader.progress - c.progress) / this.track.length);
        if (lapDiff >= 1) return '+' + lapDiff + ' R';
        const gap = (leader.progress - c.progress) / Math.max(20, c.speed || 40);
        return '+' + Math.max(0, gap).toFixed(1);
      });
    }
    this.shared.update(this.cars, this.views.map(v => v.car.eid));

    // Countdown-Anzeige
    if (this.phase === 'pre' || this.phase === 'countdown') {
      const secs = Math.ceil(-rt / 1000);
      for (const c of this.locals) c.hud.sub(secs > 5 ? 'Gleich geht es los' : secs > 0 ? 'Startampel beachten' : '');
    }

    // Szene rendern (pro Ansicht)
    const W = this.container.clientWidth, H = this.container.clientHeight;
    this.tireFx.update(dt, this.views[0].rect.h * r.getPixelRatio());
    this.post.render(this.views.map(view => ({
      scene: this.scene, camera: view.cam, rect: view.rect,
      before: () => {
        this.world.update(view.car.body.pos);
        if (this.lineMesh) {
          const c = view.car, u = this.lineMesh.material.uniforms;
          u.carS.value = c.trackS || 0; u.carV.value = Math.max(0, c.speed || 0);
          const wear = c.vehicle?.tireWear || 0, speed = u.carV.value, p = c.spec.phys;
          u.normalBrake.value = normalBraking(c.spec, speed, wear);
          u.accel.value = Math.max(0, Math.min(5, p.peakPower * .85 / (p.mass * Math.max(10, speed)) - .5 * 1.225 * p.aero.cdA * speed * speed / p.mass));
          const key = c.spec.id + ':' + Math.round(wear * 20);
          if (this.lineSpec !== key) {
            const prof = this.track.displaySpeedProfile(c.spec, wear), attr = this.lineMesh.geometry.attributes.info;
            for (let i = 0; i <= this.track.n; i++) {
              attr.array[i * 6 + 1] = attr.array[i * 6 + 4] = prof[i % this.track.n];
            }
            attr.needsUpdate = true; this.lineSpec = key;
          }
        }
      }
    })), W, H, { on: !!this.gfx.post, samples: this.gfx.antialias ? 4 : 0, bloom: this.world.isNight ? 1.4 : 0 /* Taghimmel ist so hell, dass sein Schein alles zudecken würde */ });
    this.tireFx.drawn();
  }

  /* ---------------------------------------------------------------- Einstellungen */
  /** Anzeige-Optionen (HUD-Größe, Karte, Rangliste, FPS) auf den Container anwenden */
  applyHudPrefs() {
    const v = this.prefs.view, ct = this.container;
    ct.style.setProperty('--hud-scale', v.hudScale || 1);
    ct.classList.toggle('no-map', !v.minimap);
    ct.classList.toggle('no-board', this.timeTrial || !v.leaderboard);
    if (this.gfx.showFps && !this.fpsEl) { this.fpsEl = document.createElement('div'); this.fpsEl.className = 'hud-fps'; ct.appendChild(this.fpsEl); }
    if (!this.gfx.showFps && this.fpsEl) { this.fpsEl.remove(); this.fpsEl = null; }
    if (this.lineMesh) {
      const mode = v.racingLine;
      this.lineMesh.visible = mode !== 'off';
      this.lineMesh.material.uniforms.brakeOnly.value = mode === 'brake' ? 1 : 0;
    }
  }

  /** Während des Rennens geänderte Einstellung sofort anwenden, soweit möglich (Rest gilt ab dem nächsten Rennen) */
  applySettings(cfg, path = '') {
    this.prefs = cfg; this.gfx = cfg.gfx;
    const g = this.gfx;
    if (path.startsWith('gfx.renderScale') || path.startsWith('gfx.maxDpr') || path === 'gfx.preset') this.resize();
    if (path === 'gfx.drawDist' || path === 'gfx.preset') { this.world.fog.far = g.drawDist; this.world.fog.near = Math.min(300, g.drawDist * 0.25); }
    if (path === 'gfx.sky' || path === 'gfx.preset') this.world.sky.visible = g.sky !== false;
    if (path === 'gfx.shadows' || path === 'gfx.preset') {
      const on = g.shadows > 0;
      if (this.renderer.shadowMap.enabled !== on) {
        this.renderer.shadowMap.enabled = on; this.world.sun.castShadow = on;
        this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
      }
    }
    if (path.startsWith('sound.') || path === 'volume') {
      audio.setMix({ gears: cfg.sound.gears ?? .8, engine: cfg.sound.engine, effects: cfg.sound.effects, ui: cfg.sound.ui });
      audio.setMasterVolume(cfg.volume);
    }
    this.applyHudPrefs();
  }

  /**
   * Ideallinie als Pfeilband vor dem Auto. Die Farbe vergleicht das eigene Tempo mit dem, was das Auto an jeder Stelle
   * verträgt (inklusive Bremsweg): grün = Gas, gelb = lupfen, rot = jetzt bremsen. Wer langsam genug ist, sieht Grün.
   */
  buildRacingLine() {
    const tr = this.track, N = tr.n, line = tr.line, P = tr.p;
    if (!line) return;
    const me = this.opts.entries.find(e => e.kind === 'local');
    const prof = tr.displaySpeedProfile(me ? getCar(me.car) : CARS[0]), ds = tr.length / N;
    const M = N + 1;                                   // letzte Reihe = erste, damit der Streckenmeter nicht zurückspringt
    const pos = new Float32Array(M * 6), info = new Float32Array(M * 6), idx = [];
    const w = 0.42;
    for (let n = 0; n < M; n++) {
      const i = n % N, p = P[i], d = line[i].d;
      // Fahrbahnebene mit Querneigung (Normale) statt nur Mittelhöhe
      const yAt = (dd) => p.y - (p.nx * p.rx * dd + p.nz * p.rz * dd) / p.ny + 0.03;
      pos.set([p.x + p.rx * (d - w), yAt(d - w), p.z + p.rz * (d - w), p.x + p.rx * (d + w), yAt(d + w), p.z + p.rz * (d + w)], n * 6);
      info.set([n * ds, prof[i], -1, n * ds, prof[i], 1], n * 6);
      if (n < N) idx.push(n * 2, n * 2 + 2, n * 2 + 1, n * 2 + 1, n * 2 + 2, n * 2 + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('info', new THREE.BufferAttribute(info, 3));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { normalBrake: { value: 9 }, accel: { value: 1.5 }, brakeOnly: { value: 0 }, carS: { value: 0 }, carV: { value: 0 }, len: { value: tr.length } },
      vertexShader: 'attribute vec3 info; varying vec3 vI; void main(){ vI = info; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float brakeOnly, carS, carV, len, normalBrake, accel; varying vec3 vI;
        void main(){
          float ahead = mod(vI.x - carS, len);
          float show = smoothstep(2., 9., ahead) * (1. - smoothstep(150., 230., ahead));
          if (show < .01) discard;
          float distance = max(4., ahead - carV * .15);
          float need = max(0., (carV * carV - vI.y * vI.y) / (2. * distance));
          float full = (carV * carV + 2. * accel * ahead - vI.y * vI.y) / (2. * distance);
          vec3 go = vec3(.03, .75, .16), lift = vec3(1., .55, .02), stop = vec3(1., .03, .02);
          vec3 c = mix(mix(go, lift, smoothstep(0., 2., full)), stop, smoothstep(.7, 1., need / normalBrake));
          if (brakeOnly > .5) show *= smoothstep(.3, 2., need);
          float arrow = fract((vI.x + abs(vI.z) * .9) / 3.);          // Pfeilspitzen in Fahrtrichtung, stehen fest auf der Straße
          float soft = fwidth(vI.x) / 3.;
          float a = mix(smoothstep(.0, .06, arrow) * (1. - smoothstep(.5, .56, arrow)), .5, clamp(soft * 3., 0., 1.));
          a *= 1. - smoothstep(.86, 1., abs(vI.z));
          gl_FragColor = vec4(c, a * show * .8);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
    this.lineMesh = new THREE.Mesh(geo, mat);
    this.lineMesh.renderOrder = 2;
    this.lineMesh.frustumCulled = false;
    this.scene.add(this.lineMesh);
  }

  /** Nötige Verzögerung (m/s²), um die Kurven der nächsten 160 m zu schaffen (Profil der Ideallinie, 6 % Reserve) */
  brakeNeed(c, v) {
    const tr = this.track, prof = tr.speedProfile(c.spec), N = tr.n, ds = tr.length / N;
    const i0 = Math.floor(tr.wrapS(v.trackS) / ds);
    const sp = Math.abs(v.speed);
    let need = 0;
    for (let j = 4; j * ds < 160; j += 2) {
      const vt = prof[(i0 + j) % N] * 0.94;
      if (vt >= sp) continue;
      need = Math.max(need, (sp * sp - vt * vt) / (2 * j * ds));
    }
    return need;
  }

  updateCamera(view, dt) {
    const c = view.car, b = c.renderBody || c.body, cam = view.cam;
    const fwd = _v1.set(0, 0, 1).applyQuaternion(b.quat);
    const flatF = _v2.set(fwd.x, 0, fwd.z);
    if (flatF.lengthSq() < 1e-4) flatF.set(0, 0, 1);
    flatF.normalize();
    const speed = Math.abs(c.speed || 0);
    const look = c.input && c.input.look;
    const mode = c.camMode;
    const switched = view.lastLook !== !!look || view.lastMode !== mode;
    view.lastLook = !!look; view.lastMode = mode;
    const up = _v3.set(0, 1, 0).applyQuaternion(b.quat);
    const fovAdd = this.prefs.view.fov || 0;
    if (c.model.setCockpit) c.model.setCockpit(mode === 4);
    if (mode !== 4 && cam.near !== 0.1) { cam.near = 0.1; cam.updateProjectionMatrix(); }
    if (mode <= 1) {
      // Verfolgerkamera: weich nachgeführt, leicht seitlich ausweichend bei Drift
      const dist = mode === 0 ? 6.2 : 9.5, height = mode === 0 ? 2.0 : 3.1;
      const dir = look ? flatF.clone().negate() : flatF;
      // Nur der Versatz zum Auto wird geglättet (Richtung schwenkt weich nach),
      // dadurch bleibt der Abstand bei jedem Tempo gleich und das Auto klebt nicht davon.
      const lg = c.vehicle ? c.vehicle.localG : null;
      const pull = lg ? Math.max(-0.8, Math.min(0.8, lg.z)) * 0.35 : 0;
      const targetOff = _v3.copy(dir).multiplyScalar(-(dist + speed * 0.012 + pull));
      targetOff.y = height;
      if (!view.init || switched || look) { view.pos.copy(targetOff); view.init = true; }
      const a = 1 - Math.exp(-dt * 7);
      view.pos.lerp(targetOff, a);
      // Länge des Versatzes konstant halten (lerp zwischen Richtungen verkürzt sonst)
      const flat = Math.hypot(view.pos.x, view.pos.z);
      const want = Math.hypot(targetOff.x, targetOff.z);
      if (flat > 1e-3) { view.pos.x *= want / flat; view.pos.z *= want / flat; }
      cam.position.copy(b.pos).add(view.pos);
      // nicht unter die Fahrbahn
      const gy = this.track.p[Math.floor(this.track.wrapS(c.trackS || 0) / 2) % this.track.n].y;
      if (cam.position.y < gy + 0.6) cam.position.y = gy + 0.6;
      view.look.copy(b.pos).addScaledVector(dir, 3).add(new THREE.Vector3(0, 0.9, 0));
      cam.up.set(0, 1, 0);
      cam.lookAt(view.look);
      const fov = 58 + fovAdd + Math.min(16, speed * 0.16);
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    } else if (mode === 4 && c.model && c.model.eye) {
      // Cockpit: Augenpunkt des Fahrers, Kopf leicht gegen Stöße stabilisiert
      cam.position.copy(c.model.eye).applyQuaternion(b.quat).add(b.pos);
      const lookDir = look ? fwd.clone().negate() : fwd;
      view.headUp = (view.headUp || new THREE.Vector3(0, 1, 0)).lerp(up, switched || look ? 1 : 1 - Math.exp(-dt * 6));
      cam.up.copy(view.headUp).normalize();
      cam.lookAt(cam.position.clone().addScaledVector(lookDir, 20).addScaledVector(up, -1.4));
      if (cam.near !== 0.03) { cam.near = 0.03; cam.updateProjectionMatrix(); }
      const fov = 70 + fovAdd + Math.min(6, speed * 0.06);
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    } else {
      // Motorhaube / Stoßstange
      cam.position.copy(mode === 2 ? c.model.bonnet : c.model.bumper).applyQuaternion(b.quat).add(b.pos);
      const lookDir = look ? fwd.clone().negate() : fwd;
      cam.up.copy(up);
      cam.lookAt(cam.position.clone().addScaledVector(lookDir, 20).addScaledVector(up, mode === 2 ? -0.6 : 0));
      const fov = 72 + fovAdd + Math.min(10, speed * 0.1);
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    }
    // Kerb-/Aufprall-Wackeln
    if (c.vehicle && this.prefs.view.shake) {
      const surf = c.vehicle.wheels[0].surface;
      const shake = (surf === 1 ? 0.012 : surf >= 2 && surf !== 4 ? 0.02 : 0) * Math.min(1, speed / 20);
      const t = this.clock() / 1000;
      if (shake) cam.position.add(_v3.set(Math.sin(t * 71) * shake * .5, Math.sin(t * 89) * shake * .5, 0).applyQuaternion(cam.quaternion));
    }
  }

  /* ---------------------------------------------------------------- Ende */
  finishRace(serverResults) {
    if (this.phase === 'done' && this.endSent) return;
    this.phase = 'done';
    this.endSent = true;
    let results;
    if (serverResults) {
      results = serverResults;
    } else {
      const ord = this.order();
      results = ord.map(c => ({
        eid: c.eid, name: c.name, car: c.spec.id, time: c.finished ? c.finishTime : 0, laps: c.lapsDone,
        best: c.bestLap, dnf: !c.finished, penalty: c.penalty || 0, color: c.color, pitStops: c.pitStops
      }));
    }
    // Bestzeiten lokaler Spieler ergänzen
    for (const r of results) {
      const c = this.cars.find(x => x.eid === r.eid);
      if (c) { r.color = c.color; r.pitStops = c.pitStops; if (!r.best) r.best = c.bestLap; r.local = c.kind === 'local'; }
    }
    setTimeout(() => { if (!this.disposed && this.opts.onEnd) this.opts.onEnd(results, this); }, serverResults ? 200 : 1500);
  }

  setPaused(p) { this.paused = p; audio.setPaused(p); }

  dispose() {
    this.disposed = true;
    this.trial?.dispose();
    audio.setPaused(false);
    document.body.classList.remove('in-race');
    window.removeEventListener('resize', this._onResize);
    for (const u of this.unsub) u();
    for (const c of this.cars) {
      if (c.sound) c.sound.dispose();
      if (c.hud) c.hud.dispose();
      c.model.dispose();
    }
    this.shared.dispose();
    if (this.fpsEl) this.fpsEl.remove();
    if (this.lineMesh) { this.lineMesh.geometry.dispose(); this.lineMesh.material.dispose(); }
    this.tireFx.dispose();
    this.world.dispose();
    if (this.envRT) this.envRT.dispose();
    this.scene.clear();
    this.container.classList.remove('split');
  }
}
