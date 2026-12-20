import { CARS } from "../cars/specs.js";
import { motorSpec, Boost } from "./motors.js";
/*
 * GiG-Race – Zündfolgensynthese und aufgenommene Reifengeräusche
 * Motor: Zylinderdruckstöße im Worklet, Auspufffaltung und Ansaugung.
 * Ersatzklang ohne Worklet: zwei Wellenformen, Sättigung und Formantfilter.
 * Originaler Auspuffgraph aus GiG-Drift. Dazu Turbo, Schubknallen, Begrenzer, Reifen, Wind, Kerbs, Aufprall.
 */

/**
 * Motorcharakter je Typ.
 *  order: Zündungen pro Arbeitsspiel (720°) – Hauptharmonische
 *  half:  Anteil „unrunder“ Zwischenharmonischer (Rauheit, z. B. Boxer/V6)
 *  tilt:  Abfall der Obertöne (größer = dunkler)
 *  formant/fq/fg: Resonanz des Auspuffs (Hz, Güte, dB) – macht den „Schrei“ oder das „Brummen“
 *  body:  Tiefton-Resonanz (Hz)  · open: maximale Helligkeit (Tiefpass-Hz bei Volllast/Höchstdrehzahl)
 *  intake: Lautstärke der Ansaugschicht · rasp: Rauschrauheit · turbo: Lader vorhanden · pops: Schubknallen
 */
const CHARACTER = {
  // Italienischer V6-Turbo: hoch, sägend-singend – „kleiner V12“
  v6turbo: { order: 3, half: 0.22, tilt: 0.7, formant: 1850, fq: 2.2, fg: 7, body: 140, open: 4800, intake: 0.35, rasp: 0.05, turbo: 1, pops: 0.6 },
  // Bayerischer Reihensechser-Turbo: rund, satt, tiefer
  i6turbo: { order: 3, half: 0.06, tilt: 1.25, formant: 820, fq: 1.4, fg: 4, body: 110, open: 2600, intake: 0.2, rasp: 0.03, turbo: 1, pops: 0.4 },
  // Flachbau-V8-Turbo (Hyper): kernig, druckvoll
  v8turbo: { order: 4, half: 0.14, tilt: 1.05, formant: 1100, fq: 1.6, fg: 4, body: 95, open: 3200, intake: 0.3, rasp: 0.06, turbo: 1, pops: 0.8 },
  // Saugender V10: heller Kreischer mit Knallen
  v10: { order: 5, half: 0.1, tilt: 0.85, formant: 2100, fq: 2.4, fg: 5.5, body: 160, open: 4400, intake: 0.45, rasp: 0.05, turbo: 0, pops: 1 },
  // Boxer-Sechser: metallisch, mechanisch, rau
  flat6: { order: 3, half: 0.35, tilt: 1.0, formant: 1300, fq: 3, fg: 5, body: 130, open: 3600, intake: 0.5, rasp: 0.08, turbo: 0, pops: 0.7 },
  // V12: seidig, singend
  v12: { order: 6, half: 0.04, tilt: 0.9, formant: 2400, fq: 1.8, fg: 4, body: 150, open: 4200, intake: 0.3, rasp: 0.02, turbo: 0, pops: 0.3 }
};

/** Wellenform eines Arbeitsspiels: Harmonische n·f_Zyklus, betont bei Vielfachen der Zündfolge */
for (const ch of Object.values(CHARACTER)) ch.order *= 2;
const contextWaves = new WeakMap();
function engineWave(c, ch, layer) {
  if (!contextWaves.has(c)) contextWaves.set(c, new Map());
  const waveCache = contextWaves.get(c);
  const key = `${ch.order}|${ch.half}|${ch.tilt}|${layer}`;
  if (waveCache.has(key)) return waveCache.get(key);
  const N = 64, re = new Float32Array(N + 1), im = new Float32Array(N + 1);
  for (let n = 1; n <= N; n++) {
    const onOrder = n % ch.order === 0;
    const m = n / ch.order;
    let amp = onOrder ? Math.pow(m, -ch.tilt) : ch.half * Math.pow(n / ch.order + 0.5, -ch.tilt - 0.3);
    if (layer === 'intake') amp *= onOrder ? Math.min(1, m / 2) : 0.4; // Ansaugung: weniger Grundton, mehr Mitten
    // feste, pseudozufällige Phasen → keine scharfe Impulsspitze (weniger Klirren)
    const ph = (n * 2.399963 + ch.order) % (Math.PI * 2);
    re[n] = amp * Math.cos(ph); im[n] = amp * Math.sin(ph);
  }
  const w = c.createPeriodicWave(re, im);
  waveCache.set(key, w);
  return w;
}

function satCurve(k = 2.2) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}

/** Aufnahmen. Schleifen sind vorn und hinten gepolstert, weil MP3 Stille anhängt: gespielt wird [von, bis] in Sekunden */
const LOOPS = { quietschen: [0.14, 7.74], burnout: [0.14, 2.19], blockiert: [0.14, 2.19] };
const PIPES = ["auspuff-offen", "auspuff-voll", "auspuff-hart"];

const DRIVE = 6, CLIP = Float32Array.from({ length: 2048 }, (_, i) => Math.tanh(((i / 2047) * 2 - 1) * DRIVE));
export class AudioSystem {
  constructor() { this._ctx = null; this.master = null; this.noise = null; this.cars = new Set(); this.mix = { engine: 1, effects: 1, ui: 1 }; this.loops = {}; this.pipes = null; this.irs = new Map(); this.worklet = false; }
  /** Lautstärke-Gruppen (aus den Einstellungen); gilt auch für bereits laufende Autos */
  setMix(m) {
    Object.assign(this.mix, m);
    for (const cs of this.cars) if (cs.setMix) cs.setMix(this.mix.engine, this.mix.effects, this.mix.gears ?? .8);
  }
  get ctx() { return this._ctx; }

  init() {
    if (!this._ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this._ctx = new AC();
      const c = this._ctx;
      this.master = c.createGain();
      this.master.gain.value = 0.35;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
      // Höhenbremse: alles über ~4 kHz sanft absenken, über 9 kHz weg → nichts sticht in den Ohren
      const shelf = c.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 5000; shelf.gain.value = -4;
      const top = c.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 12500; top.Q.value = 0.5;
      this.master.connect(shelf).connect(top).connect(comp).connect(this.veil = c.createGain()).connect(this.ceiling = c.createDynamicsCompressor()).connect(this.headroom = c.createGain()).connect(c.destination);
      // Raum: kurzer, dumpfer Nachhall von Asphalt und Wänden
      const ir = c.createBuffer(2, c.sampleRate * 0.8, c.sampleRate);
      for (let k = 0; k < 2; k++) {
        const b = ir.getChannelData(k);
        let low = 0;
        for (let i = 0; i < b.length; i++) {
          const t = i / c.sampleRate;
          low += ((Math.random() * 2 - 1) - low) * (0.5 * Math.exp(-t * 4) + 0.06);
          b[i] = t < 0.011 + k * 0.004 ? 0 : low * Math.exp(-t * 8);
        }
      }
      this.room = c.createConvolver(); this.room.buffer = ir;
      const wet = c.createGain(); wet.gain.value = 0.55;
      this.room.connect(wet).connect(shelf);
      this.master.connect(this.room);
      // Zusätzliches Headroom für das Starterfeld; Begrenzung ausschließlich im Graph.
      this.ceiling.threshold.value = -6; this.ceiling.knee.value = 0;
      this.ceiling.ratio.value = 20; this.ceiling.attack.value = 0;
      this.ceiling.release.value = 0.1; this.headroom.gain.value = 0.8;
      const load = async (file) => {
        const r = await fetch(new URL("../../audio/" + file, import.meta.url));
        if (!r.ok) throw new Error(file);
        return c.decodeAudioData(await r.arrayBuffer());
      };
      const jobs = [
        ...Object.keys(LOOPS).map((n) => load(n + ".mp3").then((b) => (this.loops[n] = b, this.refreshTyres()))),
        Promise.all(PIPES.map((n) => load(n + ".wav"))).then((b) => (this.pipes = b)),
      ];
      if (c.audioWorklet) jobs.push(c.audioWorklet.addModule(new URL("./motor-worklet.js", import.meta.url)).then(() => { this.worklet = true; this.rebalance(); }));
      this.ready = Promise.allSettled(jobs).then(() => { this.assetsReady = true; this.rebalance(); });
      // Rauschpuffer (2 s)
      const len = c.sampleRate * 2;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this._ctx.state === 'suspended') this._ctx.resume();
  }

  /** Auspuff eines Autos: gemischte Aufnahmen, auf gleiche Energie gebracht */
  exhaust(M) {
    if (!this.pipes) return null;
    const key = M.ir.join();
    if (!this.irs.has(key)) {
      const out = this._ctx.createBuffer(1, Math.max(...this.pipes.map((b) => b.length)), this._ctx.sampleRate), d = out.getChannelData(0);
      this.pipes.forEach((b, k) => {
        const s = b.getChannelData(0);
        let e = 0;
        for (const v of s) e += v * v;
        e = M.ir[k] / Math.sqrt(e);
        for (let i = 0; i < s.length; i++) d[i] += s[i] * e;
      });
      let e = 0;
      for (const v of d) e += v * v;
      e = 1 / Math.sqrt(e);
      for (let i = 0; i < d.length; i++) d[i] *= e;
      this.irs.set(key, out);
    }
    return this.irs.get(key);
  }

  setMasterVolume(v) {
    if (!this._ctx) return;
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), this._ctx.currentTime, 0.05);
  }
  suspend() { if (this._ctx) this._ctx.suspend(); }
  resume() { if (this._ctx) this._ctx.resume(); }

  /** Kurze Blende ohne Drehzahländerung; schnelle Richtungswechsel bleiben stetig. */
  setPaused(paused) {
    if (!this.veil) return;
    const t = this._ctx.currentTime, gain = this.veil.gain;
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(t);
    else { gain.cancelScheduledValues(t); gain.setValueAtTime(gain.value, t); }
    gain.linearRampToValueAtTime(paused ? 0 : 1, t + .08);
  }

  createCarSound(spec, opts = {}) {
    if (!this._ctx) return null;
    // Race übergibt das originale sound-Objekt statt der Fahrzeug-ID.
    const car = CARS.find(car => car.sound === spec);
    const cs = new CarSound(this, car ? { ...spec, id: car.id } : spec, opts);
    this.cars.add(cs);
    this.rebalance();
    return cs;
  }

  refreshTyres() { for (const cs of this.cars) cs.voice?.addTyres(); }
  rebalance() {
    const audible = [...this.cars].filter(cs => !cs.dead && cs.volume > 0.004);
    // Race legt eigene Autos mit positiver, Gegner mit null Lautstärke an.
    audible.sort((a, b) => Number(b.local) - Number(a.local) || b.volume - a.volume);
    const full = new Set(this.worklet && this.assetsReady ? audible.slice(0, 4) : []);
    // Zuerst bisherige Worklets freigeben, dann neue Stimmen vergeben.
    for (const cs of this.cars) if (cs.voice?.motor && !full.has(cs)) cs.choose(false);
    for (const cs of this.cars) cs.choose(full.has(cs));
  }

  playUi(type) {
    const c = this._ctx; if (!c) return;
    const t = c.currentTime;
    const beep = (f, start, dur, vol = 0.25, wave = 'sine') => {
      vol *= this.mix.ui; if (vol <= 0.0009) return;
      const o = c.createOscillator(), g = c.createGain();
      o.type = wave; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + start);
      g.gain.linearRampToValueAtTime(vol, t + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + start + dur);
      o.connect(g).connect(this.master);
      o.onended = () => { o.disconnect(); g.disconnect(); };
      o.start(t + start); o.stop(t + start + dur + 0.05);
    };
    if (type === 'click') beep(1800, 0, 0.04, 0.06, 'triangle');
    else if (type === 'countdown') beep(600, 0, 0.25, 0.3);
    else if (type === 'go') beep(1200, 0, 0.7, 0.35);
    else if (type === 'lap') { beep(880, 0, 0.18, 0.2); beep(1320, 0.12, 0.3, 0.2); }
    else if (type === 'finish') { beep(660, 0, 0.25, 0.22); beep(880, 0.15, 0.25, 0.22); beep(1320, 0.3, 0.6, 0.25); }
  }
}

/** Die synchrone Hülle überlebt das Laden und den Wechsel der Detailstufe. */
export class CarSound {
  constructor(sys, spec = {}, opts = {}) {
    this.sys = sys; this.c = sys.ctx;
    const model = motorSpec(spec);
    this.spec = { ...spec, pitch: Number.isFinite(spec.pitch) ? Math.max(.5, Math.min(1.5, spec.pitch)) : 1 };
    if (['m3', 'r34', 'lp770'].includes(spec.id)) this.spec.pitch = model.pitch;
    this.volume = opts.volume ?? 1; this.panValue = opts.pan ?? 0;
    this.local = this.volume > 0;
    this.mix = { ...sys.mix }; this.state = {}; this.scale = 1;
    this.gap = 0; this.blip = 0;
  }
  choose(full) {
    if (this.dead) return;
    this.sys.fullVoices ??= 0;
    full = full && (!!this.voice?.motor || this.sys.fullVoices < 4);
    const audible = this.volume > .004;
    if (this.voice && (!audible || !!this.voice.motor !== full)) this.retire();
    if (!audible || this.voice) return;
    try { this.voice = new Voice(this.sys, this.spec, { volume: this.volume, pan: this.panValue, full }); }
    catch (error) {
      // Ein abgelehnter Worklet-Konstruktor darf den Rennstart nicht verhindern.
      if (!full) throw error;
      this.sys.worklet = false;
      this.voice = new Voice(this.sys, this.spec, { volume: this.volume, pan: this.panValue, full: false });
    }
    if (this.voice.motor) this.sys.fullVoices++;
    this.voice.setMix(this.mix.engine, this.mix.effects, this.mix.effects, this.mix.gears ?? .8);
    this.voice.update(this.state, .016);
  }
  retire() {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    const gain = voice.out.gain, now = voice.c.currentTime;
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
    else { gain.cancelScheduledValues(now); gain.setValueAtTime(gain.value, now); }
    gain.linearRampToValueAtTime(0, now + .1);
    // Audiozeit statt Wanduhr: auch bei suspend() erst nach der Blende abräumen.
    const end = voice.c.currentTime + .12;
    const finish = () => {
      if (voice.c.state === 'running' && voice.c.currentTime < end) {
        this.sys.cleanupTimers ??= new Set();
        const timer = setTimeout(() => { this.sys.cleanupTimers.delete(timer); finish(); }, 40);
        this.sys.cleanupTimers.add(timer);
        return;
      }
      voice.dispose();
      if (voice.motor) this.sys.fullVoices--;
      this.sys.rebalance();
    };
    finish();
  }
  update(st = {}, dt = .016) {
    if (this.dead) return;
    dt = Number.isFinite(dt) ? Math.max(0, Math.min(.1, dt)) : .016;
    const previous = this.state.rpm ?? st.rpm;
    const speed = Math.abs(st.speed ?? 0), previousSpeed = Math.abs(this.state.speed ?? speed);
    const deceleration = dt > 0 ? (previousSpeed - speed) / dt : 0;
    // Race meldet keine Einzelraddrehzahlen: Blockieren nur bei starkem Bremsen
    // mit hohem Schlupf annähern; ein explizites lock hat stets Vorrang.
    const lock = st.lock ?? (speed > 8 && (st.slip ?? 0) > .75 && (st.throttle ?? 0) < .08 && deceleration > 4);
    const burn = st.burn ?? (speed < 8 && (st.throttle ?? 0) > .65 ? st.slip ?? 0 : 0);
    this.gap = Math.max(0, this.gap - dt);
    this.blip = Math.max(0, this.blip - dt);
    if (st.shift && !this.state.shift) {
      if (st.rpm > previous * 1.03) this.blip = .11;
      else this.gap = .075;
    }
    const shift = !!st.shift && !this.state.shift;
    this.state = { ...st };
    if (!this.voice) return;
    const cut = this.gap > 0 ? .08 : 1;
    const thr = Math.max(st.throttle ?? 0, this.blip > 0 ? .7 : 0) * cut;
    this.voice.update({ ...st, lock, burn, shift, cut: this.gap > 0 ? 1 : 0, rpm: (st.rpm ?? 1000) * this.scale,
      throttle: thr, load: Math.max(st.load ?? thr, this.blip > 0 ? .65 : 0) * cut }, dt);
  }
  setVolume(v) {
    if (!Number.isFinite(v) || this.dead) return;
    const before = this.volume; this.volume = Math.max(0, v);
    this.voice?.setVolume(this.volume);
    // Höchstens zehn Rangwechsel pro Sekunde, um Pendeln an der Hörgrenze zu vermeiden.
    const now = this.c.currentTime;
    if ((before > .004) !== (this.volume > .004) || now >= (this.sys.nextRank ?? 0)) {
      this.sys.nextRank = now + .1; this.sys.rebalance();
    }
  }
  setMix(engine, effects, gears = .8) {
    this.mix.engine = engine; this.mix.effects = effects;
    this.mix.gears = gears;
    this.voice?.setMix(engine, effects, effects, gears);
  }
  setPan(p) { if (Number.isFinite(p)) { this.panValue = Math.max(-1, Math.min(1, p)); this.voice?.setPan(this.panValue); } }
  setPlaybackScale(scale) { if (Number.isFinite(scale)) this.scale = Math.max(.05, Math.min(2, scale)); }
  thump(strength) { if (!this.dead) this.voice?.thump(strength); }
  dispose() {
    if (this.dead) return;
    this.dead = true; this.retire(); this.sys.cars.delete(this); this.sys.rebalance();
  }
}

export const audio = new AudioSystem();

class Voice {
  constructor(sys, spec = {}, opts = {}) {
    this.sys = sys;
    const c = sys.ctx;
    this.c = c;
    this.spec = { cyl: 6, type: 'v6turbo', pitch: 1, ...spec };
    this.ch = this.spec.id === 'amg' ? { ...CHARACTER.v8turbo, turbo: 0 }
      : CHARACTER[this.spec.type] || CHARACTER.v6turbo;
    this.nodes = [];
    const keep = (n) => { this.nodes.push(n); return n; };

    this.out = keep(c.createGain()); this.out.gain.value = 0; this.out.gain.setTargetAtTime(opts.volume ?? 1, c.currentTime, 0.025);
    this.pan = keep(c.createStereoPanner()); this.pan.pan.value = opts.pan ?? 0;
    this.out.connect(this.pan).connect(sys.master);
    // Mischpult: Motor (inkl. Turbo, Fehlzündungen) und Effekte (Reifen, Wind, Kerbs, Stöße) getrennt regelbar
    this.engMix = keep(c.createGain()); this.engMix.gain.value = sys.mix.engine;
    this.fxMix = keep(c.createGain()); this.fxMix.gain.value = sys.mix.effects;
    this.tyMix = keep(c.createGain()); this.tyMix.gain.value = sys.mix.effects;
    // Im Cockpit kommt alles von draußen gedämpft an
    this.wall = keep(c.createBiquadFilter()); this.wall.type = 'lowpass'; this.wall.frequency.value = 20000; this.wall.Q.value = 0.4;
    for (const g of [this.engMix, this.fxMix, this.tyMix]) g.connect(this.wall);
    this.wall.connect(this.out);
    this.M = opts.full ? motorSpec(this.spec) : null;
    if (this.M) {
      try {
        this.motor = keep(new AudioWorkletNode(c, "motor", { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [1, 1], processorOptions: this.M }));
      } catch { this.M = null; sys.worklet = false; }
    }
    if (this.M) {
      this.boost = new Boost();
      const M = this.M, biq = (type, f, gain = 0, Q = 0.7) => { const b = keep(c.createBiquadFilter()); b.type = type; b.frequency.value = f; b.gain.value = gain; b.Q.value = Q; return b; };
      const ir = sys.exhaust(M);
      let x = this.motor;
      if (ir) {
        const conv = keep(c.createConvolver());
        conv.normalize = false;
        conv.buffer = ir;
        x.connect(conv, 0);
        x = conv;
      }
      this.drive = keep(c.createGain()); this.drive.gain.value = M.drive / DRIVE;
      const clip = keep(c.createWaveShaper()); clip.curve = CLIP; clip.oversample = "2x";
      this.exGain = keep(c.createGain()); this.exGain.gain.value = 0.62 * M.level;
      x.connect(biq("lowshelf", 140, M.bass)).connect(this.drive).connect(clip).connect(biq("peaking", M.mid[0], M.mid[1], 1.1)).connect(biq("lowpass", M.top, 0)).connect(this.exGain).connect(this.engMix);
      const side = keep(c.createGain()); side.gain.value = 0.75;
      this.motor.connect(side, 1).connect(this.engMix);
      this.prevThrottle = 0; this.t = 0;
    } else this.simple(sys, c, keep);
    this.common(sys, c, keep);
  }

  /** Ersatzklang aus Wellenformen */
  simple(sys, c, keep) {

    // ---- Motor: zwei Schichten mit eigener Wellenform
    const ch = this.ch;
    this.engGain = keep(c.createGain()); this.engGain.gain.value = 0;
    this.limGain = keep(c.createGain()); this.limGain.gain.value = 1;
    this.drive = keep(c.createGain()); this.drive.gain.value = 0.5;       // Last → leichte Sättigung
    const shaper = keep(c.createWaveShaper()); shaper.curve = satCurve(1.25); shaper.oversample = '2x';
    this.lp = keep(c.createBiquadFilter()); this.lp.type = 'lowpass'; this.lp.frequency.value = 800; this.lp.Q.value = 0.5;
    this.lp2 = keep(c.createBiquadFilter()); this.lp2.type = 'lowpass'; this.lp2.frequency.value = 1600; this.lp2.Q.value = 0.5;
    this.peak = keep(c.createBiquadFilter()); this.peak.type = 'peaking'; this.peak.frequency.value = ch.formant; this.peak.Q.value = ch.fq; this.peak.gain.value = ch.fg;
    const body = keep(c.createBiquadFilter()); body.type = 'peaking'; body.frequency.value = ch.body; body.Q.value = 1; body.gain.value = 4;
    const hp = keep(c.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 35;
    this.oscA = keep(c.createOscillator()); this.oscA.setPeriodicWave(engineWave(c, ch, 'exhaust'));
    this.oscB = keep(c.createOscillator()); this.oscB.setPeriodicWave(engineWave(c, ch, 'intake'));
    this.oscB.detune.value = 4;
    const gA = keep(c.createGain()); gA.gain.value = 0.8;
    this.gB = keep(c.createGain()); this.gB.gain.value = ch.intake * 0.5;
    const intakeBp = keep(c.createBiquadFilter()); intakeBp.type = 'bandpass'; intakeBp.frequency.value = ch.formant * 0.7; intakeBp.Q.value = 0.8;
    this.oscA.connect(gA).connect(this.drive);
    this.oscB.connect(intakeBp).connect(this.gB).connect(this.drive);
    this.drive.connect(shaper).connect(hp).connect(this.lp).connect(this.lp2).connect(body).connect(this.peak).connect(this.limGain).connect(this.engGain).connect(this.engMix);
    // Unruhe: leichtes Zittern der Drehzahl (Verbrennung ist nie ganz gleichmäßig)
    const jit = keep(c.createBufferSource()); jit.buffer = sys.noise; jit.loop = true; jit.playbackRate.value = 0.05;
    const jitLp = keep(c.createBiquadFilter()); jitLp.type = 'lowpass'; jitLp.frequency.value = 25;
    const jitG = keep(c.createGain()); jitG.gain.value = 6; // Cent
    jit.connect(jitLp).connect(jitG); jitG.connect(this.oscA.detune); jitG.connect(this.oscB.detune);
    jit.start();
    this.oscA.start(); this.oscB.start();
    this.raspN = null;
    this.prevThrottle = 0; this.prevRpm = 0; this.t = 0; this.limPhase = 0; this.popTimer = 0;
  }

  common(sys, c, keep) {
    // Zahneingriff: wenige feste Obertöne, oberhalb 5 kHz stark bedämpft.
    this.gearBus = keep(c.createGain()); this.gearBus.gain.value = sys.mix.gears ?? .8;
    this.gearBus.connect(this.out);
    this.gearGain = keep(c.createGain()); this.gearGain.gain.value = 0;
    this.gearFilter = keep(c.createBiquadFilter()); this.gearFilter.type = 'lowpass'; this.gearFilter.frequency.value = 6500; this.gearFilter.Q.value = .5;
    const top = keep(c.createBiquadFilter()); top.type = 'lowpass'; top.frequency.value = 7000; top.Q.value = .5;
    this.gearGain.connect(this.gearFilter).connect(top).connect(this.gearBus);
    // Pegel hinter Filtern und Motorbus messen; beide laufen danach durch denselben Master.
    if (c.createAnalyser) {
      this.engineMeter = keep(c.createAnalyser()); this.engineMeter.fftSize = 1024;
      this.gearMeter = keep(c.createAnalyser()); this.gearMeter.fftSize = 1024;
      this.engMix.connect(this.engineMeter); top.connect(this.gearMeter);
      this.meterSamples = new Float32Array(1024);
    }
    this.gearOsc = keep(c.createOscillator());
    this.gearOsc.setPeriodicWave(c.createPeriodicWave(new Float32Array(5), new Float32Array([0, 1, .44, .23, .12])));
    this.gearOsc.connect(this.gearGain); this.gearOsc.start();
    this.gearMod = keep(c.createOscillator()); this.gearMod.frequency.value = 11;
    const mod = keep(c.createGain()); mod.gain.value = 8;
    this.gearMod.connect(mod).connect(this.gearOsc.detune); this.gearMod.start();
    this.shiftOsc = keep(c.createOscillator()); this.shiftOsc.frequency.value = 175;
    this.shiftGain = keep(c.createGain()); this.shiftGain.gain.value = 0;
    this.shiftOsc.connect(this.shiftGain).connect(this.gearBus); this.shiftOsc.start();
    // ---- Rauschquellen
    const noiseSrc = (filterType, freq, q, bus = this.fxMix) => {
      const src = keep(c.createBufferSource()); src.buffer = sys.noise; src.loop = true;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = keep(c.createBiquadFilter()); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = keep(c.createGain()); g.gain.value = 0;
      src.connect(f).connect(g).connect(bus);
      src.start(0, Math.random() * 1.5);
      return { f, g };
    };
    if (!this.M) {
      this.rasp = noiseSrc('bandpass', this.ch.formant, 1.2, this.engMix);
      this.turboAir = noiseSrc('bandpass', 1900, .7, this.engMix);
    }
    this.tyreNoise = noiseSrc('bandpass', 700, 1.2);
    this.addTyres();
    this.pads = noiseSrc('lowpass', 240, 0.6);
    this.rumble = noiseSrc('lowpass', 260, 0.8);
    this.wind = noiseSrc('lowpass', 600, 0.5);
    this.scrapeN = noiseSrc('bandpass', 2600, 3);
    this.pops = noiseSrc('bandpass', 320, 2.5, this.engMix);

    // ---- Kerb-Rumpeln
    this.curbOsc = keep(c.createOscillator()); this.curbOsc.type = 'square'; this.curbOsc.frequency.value = 45;
    this.curbGain = keep(c.createGain()); this.curbGain.gain.value = 0;
    const curbLp = keep(c.createBiquadFilter()); curbLp.type = 'lowpass'; curbLp.frequency.value = 180;
    this.curbOsc.connect(curbLp).connect(this.curbGain).connect(this.fxMix); this.curbOsc.start();
  }

  addTyres() {
    const sys = this.sys, c = this.c, keep = n => (this.nodes.push(n), n);
    this.loadedTyres ||= new Map();
    // ---- Reifen: zwei versetzte Stimmen quietschen, dazu durchdrehende und blockierte Räder
    const loop = (name, rate, at = 0, key = name) => {
      const b = sys.loops[name];
      if (this.loadedTyres?.has(key)) return this.loadedTyres.get(key);
      if (!b) return null;
      const src = keep(c.createBufferSource()), g = keep(c.createGain()), [from, to] = LOOPS[name];
      src.buffer = b; src.loop = true; src.loopStart = from; src.loopEnd = to; src.playbackRate.value = rate;
      g.gain.value = 0;
      src.connect(g).connect(this.tyMix);
      src.start(0, from + (to - from) * at);
      const track = { rate, p: src.playbackRate, g };
      this.loadedTyres.set(key, track);
      return track;
    };
    const at = Math.random() * 0.5;
    this.ty ||= {};
    Object.assign(this.ty, { a: loop("quietschen", 0.98, at, 'a'), b: loop("quietschen", 0.8, at + 0.45, 'b'), burn: loop("burnout", 0.9, at), lock: loop("blockiert", 1, at) });
    this.grip ||= { slip: 0, burn: 0, lock: 0 };

  }

  set(param, value, tc = 0.03) {
    if (!Number.isFinite(value)) return;
    param.setTargetAtTime(value, this.c.currentTime, tc);
  }

  update(st = {}, dt = 0.016) {
    if (!this.c) return;
    const rpm = st.rpm ?? 1000, idle = st.idleRpm ?? 900, maxRpm = st.maxRpm ?? 8000;
    const thr = Math.max(0, Math.min(1, st.throttle ?? 0));
    const load = Math.max(0, Math.min(1, st.load ?? thr));
    const speed = Math.abs(st.speed ?? 0);
    const slip = Math.max(0, Math.min(1, st.slip ?? 0));
    const surface = st.surface ?? 0;
    this.t += dt;
    if (this.M) this.power(st, dt, rpm, thr, load, slip);
    else this.driveSimple(st, dt, rpm, idle, maxRpm, thr, load, speed, slip, surface);
    this.rubber(st, dt, speed, slip, surface);
    this.around(st, speed, surface);
    this.gearSound(st, load);
    this.prevThrottle = thr;
  }

  gearSound(st, load) {
    const street = ['lp770', 'm3', 'r34'].includes(this.spec.id);
    const level = st.local && st.gear ? (street ? .005 : .30) * (st.inside ? 1 : .708) : 0;
    const omega = Math.abs(st.wheelOmega ?? 0), ratio = Math.abs(st.gearRatio ?? 0);
    const teeth = 18 + Math.max(1, Math.abs(st.gear ?? 1)) * 3;
    this.set(this.gearOsc.frequency, Math.max(20, omega / (2 * Math.PI) * ratio * teeth), .018);
    let gain = level * Math.min(1, omega / 25) * (.35 + .65 * load);
    if (this.engineMeter && level && load > .5) {
      const rms = meter => {
        meter.getFloatTimeDomainData(this.meterSamples);
        return Math.sqrt(this.meterSamples.reduce((sum, x) => sum + x * x, 0) / this.meterSamples.length);
      };
      const engine = rms(this.engineMeter), gear = rms(this.gearMeter);
      // 20 log10(Surren/Motor): innen -10,5 dB, außen -13,5 dB bei vollem Getrieberegler.
      if (engine > .01 && gear > .001) {
        const target = engine * 10 ** ((st.inside ? -10.5 : -13.5) / 20);
        const corrected = this.gearGain.gain.value * target / gear;
        this.gearCalibration = Math.max(.25, Math.min(4, corrected / Math.max(.001, gain)));
      }
    }
    gain *= this.gearCalibration ?? 1;
    this.set(this.gearGain.gain, gain, .08);
    this.set(this.gearFilter.frequency, load > .1 ? 6500 : 3600, .04);
    if (st.shift && level) {
      const t = this.c.currentTime, g = this.shiftGain.gain;
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
      else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
      g.linearRampToValueAtTime(level * .8, t + .004);
      g.linearRampToValueAtTime(0, t + .045);
    }
  }

  /** Motor aus dem Worklet */
  power(st, dt, rpm, thr, load) {
    const M = this.M, r = (rpm - M.idle) / (M.max - M.idle), bov = M.turbo ? this.boost.step(dt, rpm, thr, M, st.shift) : 0;
    /* Schubknallen: nur wenn der Auspuff heiß ist, also nach längerem Vollgas bei hoher Drehzahl, und auch dann nicht jedes Mal.
       Dazwischen blubbert nur der Motor selbst. */
    let pop = 0;
    this.heat = Math.max(0, Math.min(1, (this.heat || 0) + dt * (thr > 0.7 && r > 0.45 ? 0.5 : -0.22)));
    const hot = this.heat * this.heat * Math.min(1, M.pops);
    if (st.shift && r > 0.6 && Math.random() < 0.3 * hot) pop = 1;
    if (this.prevThrottle > 0.5 && thr < 0.2 && r > 0.5 && Math.random() < 0.55 * hot) pop += 1 + Math.round(Math.random() * 2);
    if (thr < 0.08 && r > 0.45 && Math.random() < dt * 0.45 * hot) pop += 1;
    this.motor.port.postMessage({ rpm: ['m3', 'r34', 'lp770'].includes(this.spec.id) ? rpm : rpm * this.spec.pitch, thr, load, cut: st.cut ?? 0, idle: st.idleRpm, max: st.maxRpm, boost: this.boost.v, lim: st.limiter ? 1 : 0, run: st.off ? 0 : 1, inside: st.inside ? 1 : 0, speed: Math.abs(st.speed ?? 0), reverse: st.reverse ? 1 : 0, bov, pop });
    this.set(this.drive.gain, (M.drive * (0.85 + 0.3 * load)) / DRIVE, 0.05);
    this.set(this.wall.frequency, st.inside ? 2600 : 20000, 0.08);
  }

  /** Reifen und Bremsen. Gummi greift schnell und lässt langsamer los, deshalb zwei Zeiten */
  rubber(st, dt, speed, slip, surface) {
    const dry = surface === 2 || surface === 3 ? 0 : 1, G = this.grip, T = this.ty,
      to = { slip: dry * Math.max(0, slip - 0.1) / 0.9, burn: dry * (st.burn ?? 0), lock: dry * (st.lock ? 1 : 0) };
    for (const k in G) G[k] += (to[k] - G[k]) * (1 - Math.exp(-dt * (to[k] > G[k] ? 14 : 6)));
    const s = G.slip, fast = Math.min(1, speed / 30), rate = 0.86 + s * 0.2 + fast * 0.08,
      v = Math.pow(s, 0.8) * (1 - G.burn * 0.7) * (1 - G.lock * 0.5);
    const put = (l, gain, p) => { if (l) this.set(l.g.gain, gain * 1.7, 0.03), this.set(l.p, l.rate * p, 0.06); };
    put(T.a, v * 0.95, rate);
    put(T.b, v * s * 0.6, rate * (0.97 + 0.06 * fast));
    put(T.burn, G.burn * 0.9, 0.82 + G.burn * 0.22);
    put(T.lock, G.lock * 0.75, 0.88 + fast * 0.16);
    this.set(this.tyreNoise.g.gain, T.a ? 0 : v * .06 * Math.min(1, speed / 4));
    // Bremse: nur ein leises, tiefes Schaben der Beläge
    this.set(this.pads.g.gain, Math.min(1, st.brake ?? 0) * Math.min(1, speed / 10) * 0.07, 0.06);
  }

  driveSimple(st, dt, rpm, idle, maxRpm, thr, load, speed, slip, surface) {
    const r = Math.max(0, Math.min(1.1, (rpm - idle) / (maxRpm - idle)));
    const ch = this.ch;
    // Grundfrequenz = ein Arbeitsspiel (2 Umdrehungen); die Wellenform enthält die Zündharmonischen
    const fc = Math.max(4, rpm / 120 * this.spec.pitch);
    this.set(this.oscA.frequency, fc, 0.012);
    this.set(this.oscB.frequency, fc, 0.012);
    this.set(this.drive.gain, 0.45 + load * 0.55, 0.05);
    // Helligkeit: im Leerlauf dumpf, unter Last und hoher Drehzahl offen – aber nie über ch.open
    const open = 260 + (ch.open - 260) * Math.min(1, 0.15 + r * 0.55 + load * 0.3 * (0.3 + r));
    this.set(this.lp.frequency, open, 0.05);
    this.set(this.lp2.frequency, open * 1.6, 0.05);
    this.set(this.peak.gain, ch.fg * (0.4 + 0.6 * Math.min(1, r * 1.2)), 0.08);
    this.set(this.gB.gain, ch.intake * (0.25 + 0.5 * load) * (0.4 + r), 0.06);
    let eg = 0.13 + load * 0.15 + r * 0.05;
    if (thr < 0.1) eg = 0.09 + 0.16 * r;
    if (st.shift) { this.engGain.gain.cancelScheduledValues(this.c.currentTime); this.engGain.gain.setValueAtTime(eg * 0.35, this.c.currentTime); }
    this.set(this.engGain.gain, st.off ? 0 : eg * (st.cut ? .12 : 1), st.cut ? .008 : .03);
    this.set(this.rasp.f.frequency, ch.formant * (0.6 + r * 0.5), 0.05);
    this.set(this.rasp.g.gain, ch.rasp * (0.2 + load) * (0.3 + r) * 0.5, 0.06);

    // Begrenzer: schnelles Stottern
    if (st.limiter) { this.limPhase += dt * 22; this.set(this.limGain.gain, (Math.sin(this.limPhase * Math.PI * 2) > 0 ? 1 : 0.4), 0.004); }
    else this.set(this.limGain.gain, 1, 0.01);

    // Lader rauscht breitbandig und bläst beim Lupfen kurz ab.
    this.set(this.turboAir.g.gain, ch.turbo * thr * r * .025, .1);
    if (ch.turbo && this.prevThrottle > .6 && thr < .2 && r > .4) this.flutter(.025);
    // Schubknallen (tieffrequent, kein Knacken)
    this.popTimer -= dt;
    if (ch.pops && thr < 0.1 && r > 0.45 && this.popTimer <= 0 && Math.random() < dt * 7 * r * ch.pops) {
      this.burst(this.pops, 160 + Math.random() * 160, 0.06 + Math.random() * 0.05, 0.07 * ch.pops);
      this.popTimer = 0.05 + Math.random() * 0.06;
    }

    this.prevRpm = rpm;
  }

  /** Fahrtwind, Untergrund, Schleifen, Stöße */
  around(st, speed, surface) {
    const onTarmac = surface === 0 || surface === 1 || surface === 4;
    this.set(this.rumble.g.gain, onTarmac ? 0 : Math.min(0.28, speed / 40 * 0.28), 0.08);
    // Wind
    this.set(this.wind.f.frequency, 400 + Math.min(1100, speed * 14), 0.1);
    this.set(this.wind.g.gain, Math.min(0.1, Math.pow(speed / 80, 2) * 0.1), 0.1);
    // Kerbs
    this.set(this.curbOsc.frequency, 35 + speed * 0.6, 0.05);
    this.set(this.curbGain.gain, surface === 1 ? Math.min(0.16, speed / 30 * 0.16) : 0, 0.03);
    // Schleifen
    this.set(this.scrapeN.g.gain, (st.scrape ?? 0) * 0.08, 0.03);
    // Aufprall
    if ((st.impact ?? 0) > 2) this.thump(Math.min(1, st.impact / 25));

  }

  /** Abblasgeräusch: kurzes, langsamer werdendes Flattern */
  flutter(vol) {
    const c = this.c, t = c.currentTime, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.sys.noise; f.type = 'bandpass'; f.frequency.value = 2100; f.Q.value = 1.4;
    g.gain.setValueAtTime(0, t);
    let at = t;
    for (let i = 0; i < 6; i++) {
      g.gain.linearRampToValueAtTime(vol * (1 - i * 0.14), at + 0.008);
      at += 0.034 + i * 0.006;
      g.gain.linearRampToValueAtTime(0.001, at);
    }
    src.connect(f).connect(g).connect(this.engMix);
    this.track(src, f, g);
    src.start(t, Math.random()); src.stop(at + 0.05);
  }

  burst(n, freq, dur, vol) {
    const t = this.c.currentTime;
    n.f.frequency.setValueAtTime(freq, t);
    n.g.gain.cancelScheduledValues(t);
    n.g.gain.setValueAtTime(0, t);
    n.g.gain.linearRampToValueAtTime(vol, t + .004);
    n.g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  }

  thump(strength) {
    if (!Number.isFinite(strength) || this.dead) return;
    strength = Math.max(0, Math.min(1, strength));
    const c = this.c, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.6 * strength, t + .004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.3);
    this.track(o, g);
    o.connect(g).connect(this.fxMix); o.start(t); o.stop(t + 0.35);
    const src = c.createBufferSource(); src.buffer = this.sys.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g2 = c.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(0.5 * strength, t + .004); g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.25);
    this.track(src, f, g2);
    src.connect(f).connect(g2).connect(this.fxMix); src.start(t, Math.random()); src.stop(t + 0.3);
  }

  setVolume(v) { this.set(this.out.gain, Math.max(0, v), 0.05); }
  setMix(engine, effects, tyres = effects, gears = .8) { this.set(this.gearBus.gain, Math.max(0, gears), .05); this.set(this.tyMix.gain, Math.max(0, tyres), 0.05); this.set(this.engMix.gain, Math.max(0, engine), 0.05); this.set(this.fxMix.gain, Math.max(0, effects), 0.05); }
  setPan(p) { this.set(this.pan.pan, Math.max(-1, Math.min(1, p)), 0.05); }

  track(source, ...nodes) {
    const group = [source, ...nodes];
    this.nodes.push(...group);
    source.onended = () => {
      for (const n of group) n.disconnect();
      this.nodes = this.nodes.filter(n => !group.includes(n));
    };
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.motor?.port.postMessage({ dead: true });
    this.motor?.port.close();
    for (const n of this.nodes) {
      try { n.stop?.(); } catch { /* Bereits beendet. */ }
      n.disconnect();
    }
    this.nodes = [];
  }
}
