/*
 * GiG-Race – Prozeduraler Sound (Web Audio, keine Audiodateien)
 * Motor: eigene Wellenform je Motortyp (Harmonische eines 4-Takt-Arbeitsspiels, betont an der Zündfolge),
 * zwei Schichten (Auspuff + Ansaugung), weiche Sättigung, Formantfilter für den Charakter,
 * Höhenbremse gegen schrilles Klirren. Dazu Turbo, Schubknallen, Begrenzer, Reifen, Wind, Kerbs, Aufprall.
 */

/**
 * Motorcharakter je Typ.
 *  order: Zündungen pro Arbeitsspiel (= Zylinder/2) – Hauptharmonische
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
const waveCache = new Map();
function engineWave(c, ch, layer) {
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

export class AudioSystem {
  constructor() { this._ctx = null; this.master = null; this.noise = null; this.cars = new Set(); this.mix = { engine: 1, effects: 1, ui: 1 }; }
  /** Lautstärke-Gruppen (aus den Einstellungen); gilt auch für bereits laufende Autos */
  setMix(m) {
    Object.assign(this.mix, m);
    for (const cs of this.cars) if (cs.setMix) cs.setMix(this.mix.engine, this.mix.effects);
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
      const shelf = c.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 4000; shelf.gain.value = -7;
      const top = c.createBiquadFilter(); top.type = 'lowpass'; top.frequency.value = 9000; top.Q.value = 0.5;
      this.master.connect(shelf).connect(top).connect(comp).connect(c.destination);
      // Rauschpuffer (2 s)
      const len = c.sampleRate * 2;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this._ctx.state === 'suspended') this._ctx.resume();
  }

  setMasterVolume(v) {
    if (!this._ctx) return;
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), this._ctx.currentTime, 0.05);
  }
  suspend() { if (this._ctx) this._ctx.suspend(); }
  resume() { if (this._ctx) this._ctx.resume(); }

  createCarSound(spec, opts = {}) {
    if (!this._ctx) return null;
    const cs = new CarSound(this, spec, opts);
    this.cars.add(cs);
    return cs;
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
      o.start(t + start); o.stop(t + start + dur + 0.05);
    };
    if (type === 'click') beep(1800, 0, 0.04, 0.06, 'triangle');
    else if (type === 'countdown') beep(600, 0, 0.25, 0.3);
    else if (type === 'go') beep(1200, 0, 0.7, 0.35);
    else if (type === 'lap') { beep(880, 0, 0.18, 0.2); beep(1320, 0.12, 0.3, 0.2); }
    else if (type === 'finish') { beep(660, 0, 0.25, 0.22); beep(880, 0.15, 0.25, 0.22); beep(1320, 0.3, 0.6, 0.25); }
  }
}

export class CarSound {
  constructor(sys, spec = {}, opts = {}) {
    this.sys = sys;
    const c = sys.ctx;
    this.c = c;
    this.spec = { cyl: 6, type: 'v6turbo', pitch: 1, ...spec };
    this.ch = CHARACTER[this.spec.type] || CHARACTER.v6turbo;
    this.nodes = [];
    const keep = (n) => { this.nodes.push(n); return n; };

    this.out = keep(c.createGain()); this.out.gain.value = opts.volume ?? 1;
    this.pan = keep(c.createStereoPanner()); this.pan.pan.value = opts.pan ?? 0;
    this.out.connect(this.pan).connect(sys.master);
    // Mischpult: Motor (inkl. Turbo, Fehlzündungen) und Effekte (Reifen, Wind, Kerbs, Stöße) getrennt regelbar
    this.engMix = keep(c.createGain()); this.engMix.gain.value = sys.mix.engine;
    this.fxMix = keep(c.createGain()); this.fxMix.gain.value = sys.mix.effects;
    this.engMix.connect(this.out); this.fxMix.connect(this.out);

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
    // Rauheit: Rauschen im Bereich des Auspuffformanten, mit der Last
    this.raspN = null;

    // ---- Turbo: leises Säuseln statt Pfeifton
    if (ch.turbo) {
      this.turbo = keep(c.createOscillator()); this.turbo.type = 'sine'; this.turbo.frequency.value = 1500;
      this.turboGain = keep(c.createGain()); this.turboGain.gain.value = 0;
      this.turbo.connect(this.turboGain).connect(this.engMix); this.turbo.start();
    }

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
    this.squeal = noiseSrc('bandpass', 700, 2.2);
    this.rasp = noiseSrc('bandpass', this.ch.formant, 1.2, this.engMix);
    this.rumble = noiseSrc('lowpass', 260, 0.8);
    this.wind = noiseSrc('lowpass', 600, 0.5);
    this.scrapeN = noiseSrc('bandpass', 2600, 3);
    this.pops = noiseSrc('bandpass', 320, 2.5, this.engMix);

    // ---- Kerb-Rumpeln
    this.curbOsc = keep(c.createOscillator()); this.curbOsc.type = 'square'; this.curbOsc.frequency.value = 45;
    this.curbGain = keep(c.createGain()); this.curbGain.gain.value = 0;
    const curbLp = keep(c.createBiquadFilter()); curbLp.type = 'lowpass'; curbLp.frequency.value = 180;
    this.curbOsc.connect(curbLp).connect(this.curbGain).connect(this.fxMix); this.curbOsc.start();

    this.prevThrottle = 0; this.prevRpm = 0; this.t = 0; this.limPhase = 0; this.popTimer = 0;
    this.squealMod = 0;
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
    if (thr < 0.1) eg *= 0.6;
    if (st.shift) { this.engGain.gain.cancelScheduledValues(this.c.currentTime); this.engGain.gain.setValueAtTime(eg * 0.35, this.c.currentTime); }
    this.set(this.engGain.gain, eg, 0.04);
    this.set(this.rasp.f.frequency, ch.formant * (0.6 + r * 0.5), 0.05);
    this.set(this.rasp.g.gain, ch.rasp * (0.2 + load) * (0.3 + r) * 0.5, 0.06);

    // Begrenzer: schnelles Stottern
    if (st.limiter) { this.limPhase += dt * 22; this.set(this.limGain.gain, (Math.sin(this.limPhase * Math.PI * 2) > 0 ? 1 : 0.4), 0.004); }
    else this.set(this.limGain.gain, 1, 0.01);

    // Turbo
    if (this.turbo) {
      this.set(this.turbo.frequency, 900 + rpm * 0.28, 0.08);
      this.set(this.turboGain.gain, 0.0035 * thr * r * r, 0.1);
      if (this.prevThrottle > 0.6 && thr < 0.2 && r > 0.5) this.burst(this.pops, 900, 0.18, 0.05); // Abblasen
    }
    // Schubknallen (tieffrequent, kein Knacken)
    this.popTimer -= dt;
    if (ch.pops && thr < 0.1 && r > 0.45 && this.popTimer <= 0 && Math.random() < dt * 7 * r * ch.pops) {
      this.burst(this.pops, 160 + Math.random() * 160, 0.06 + Math.random() * 0.05, 0.07 * ch.pops);
      this.popTimer = 0.05 + Math.random() * 0.06;
    }

    // Reifen
    const onTarmac = surface === 0 || surface === 1 || surface === 4;
    this.squealMod += dt * 3;
    this.set(this.squeal.f.frequency, 620 + Math.sin(this.squealMod) * 60 + slip * 90, 0.05);
    this.set(this.squeal.g.gain, onTarmac ? Math.pow(slip, 1.8) * 0.08 * Math.min(1, speed / 4) : 0, 0.06);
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

    this.prevThrottle = thr; this.prevRpm = rpm;
  }

  burst(n, freq, dur, vol) {
    const t = this.c.currentTime;
    n.f.frequency.setValueAtTime(freq, t);
    n.g.gain.cancelScheduledValues(t);
    n.g.gain.setValueAtTime(vol, t);
    n.g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  }

  thump(strength) {
    const c = this.c, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(0.6 * strength, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.3);
    o.connect(g).connect(this.fxMix); o.start(t); o.stop(t + 0.35);
    const src = c.createBufferSource(); src.buffer = this.sys.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.5 * strength, t); g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.25);
    src.connect(f).connect(g2).connect(this.fxMix); src.start(t, Math.random()); src.stop(t + 0.3);
  }

  setVolume(v) { this.set(this.out.gain, Math.max(0, v), 0.05); }
  setMix(engine, effects) { this.set(this.engMix.gain, Math.max(0, engine), 0.05); this.set(this.fxMix.gain, Math.max(0, effects), 0.05); }
  setPan(p) { this.set(this.pan.pan, Math.max(-1, Math.min(1, p)), 0.05); }

  dispose() {
    for (const n of this.nodes) {
      try { if (n.stop) n.stop(); } catch { /* bereits gestoppt */ }
      try { n.disconnect(); } catch { /* ignorieren */ }
    }
    this.nodes = [];
    this.sys.cars.delete(this);
  }
}

export const audio = new AudioSystem();
