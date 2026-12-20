import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../public/js/audio/', import.meta.url);
const { MOTORS, motorSpec, Boost } = await import('data:text/javascript;base64,' + Buffer.from(await readFile(new URL('motors.js', root))).toString('base64'));
const { CARS } = await import('../public/js/cars/specs.js');
const referenceRoot = new URL('../gig-drift/public/js/', import.meta.url);
const { MOTORS: originals } = await import(new URL('motors.js', referenceRoot));
const referenceSource = await readFile(new URL('motor-worklet.js', referenceRoot), 'utf8');
const source = await readFile(new URL('motor-worklet.js', root), 'utf8');
function processor(config, sr = 48000, code = source) {
  let Motor;
  const context = vm.createContext({ sampleRate: sr, Float32Array, Math,
    AudioWorkletProcessor: class { constructor() { this.port = {}; } },
    registerProcessor: (_, ctor) => { Motor = ctor; } });
  vm.runInContext(code, context);
  const motor = new Motor({ processorOptions: structuredClone(config) });
  motor.seed = 123456;
  return motor;
}
function render(motor, frames, state) {
  if (state) motor.port.onmessage({ data: state });
  const out = new Float64Array(frames);
  for (let offset = 0; offset < frames; offset += 128) {
    const n = Math.min(128, frames - offset), a = new Float32Array(n), b = new Float32Array(n);
    motor.process([], [[a], [b]]);
    for (let i = 0; i < n; i++) out[offset + i] = a[i] + b[i];
  }
  return out;
}
// Radix-2-FFT ohne Fremdpakete; Hann-Fenster unterdrückt Leckenergie.
function spectrum(signal) {
  const n = signal.length, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = signal[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / (n - 1)));
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= n; len *= 2) {
    for (let at = 0; at < n; at += len) for (let j = 0; j < len / 2; j++) {
      const angle = -2 * Math.PI * j / len, c = Math.cos(angle), s = Math.sin(angle);
      const a = at + j, b = a + len / 2, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  return Float64Array.from(re.subarray(0, n / 2), (v, i) => v * v + im[i] * im[i]);
}
const fingerprints = new Map();
for (const [type, config] of Object.entries(MOTORS)) {
  for (const rpm of [3000, 6000, config.max]) test(`${type}: ${rpm} U/min`, () => {
    const motor = processor(config);
    render(motor, 24000, { rpm, thr: 1, load: 1, run: 1, boost: config.turbo ? .7 : 0 });
    const signal = render(motor, 32768);
    assert.ok(signal.every(Number.isFinite), 'Alle Samples endlich');
    const peak = signal.reduce((p, x) => Math.max(p, Math.abs(x)), 0);
    const rms = Math.sqrt(signal.reduce((e, x) => e + x * x, 0) / signal.length);
    assert.ok(peak < 8, `Rohausgang vor Faltung/EQ/Kompressor: ${peak}`);
    assert.ok(rms > .02, `RMS ${rms}`);
    const energy = spectrum(signal), hz = 48000 / signal.length;
    const total = energy.reduce((a, b) => a + b, 0);
    const high = energy.slice(Math.ceil(5000 / hz)).reduce((a, b) => a + b, 0) / total;
    assert.ok(Number.isFinite(high));
    // Crossplane-Bänke haben ungleiche Zündabstände: ihre kräftige Halbordnung ist gewollt.
    const crossplane = ['amg', 'vantage'].includes(type);
    const firing = rpm / 120 * config.order.length / (crossplane ? 2 : 1);
    const from = Math.floor(firing * .94 / hz), to = Math.ceil(firing * 1.06 / hz);
    let best = from;
    for (let i = from; i <= to; i++) if (energy[i] > energy[best]) best = i;
    assert.ok(Math.abs(best * hz - firing) < Math.max(4, firing * .025), `Zündfrequenz ${best * hz}, erwartet ${firing}`);
    assert.ok(energy[best] > Math.max(...energy) * .03, 'Zündfolge trägt hörbare Energie');
    if (rpm === 6000) {
      const bands = [0, 200, 400, 800, 1400, 2400, 5000, 24000];
      fingerprints.set(type, bands.slice(1).map((end, i) => energy.slice(Math.ceil(bands[i] / hz), Math.ceil(end / hz)).reduce((a, b) => a + b, 0) / total));
    }
  });
}
test('Unterschiedliche Bauarten haben unterschiedliche Spektren', () => {
  for (const [a, b] of [['m3', 'r34'], ['lp770', 'huracan'], ['m3', 'porsche992'], ['amg', 'mclaren720']]) {
    const distance = fingerprints.get(a).reduce((d, x, k) => d + Math.abs(x - fingerprints.get(b)[k]), 0);
    assert.ok(distance > .04, `${a} / ${b}: ${distance}`);
  }
});
test('Last, Schub, Stopp und ungültige Nachrichten bleiben stabil', () => {
  const motor = processor(MOTORS.vantage, 44100);
  render(motor, 16000, { rpm: 6000, thr: 1, load: 1, run: 1 });
  const loaded = render(motor, 8192);
  render(motor, 16000, { thr: 0, load: 0, rpm: NaN, boost: Infinity });
  const coast = render(motor, 8192);
  const rms = s => Math.sqrt(s.reduce((a, b) => a + b * b, 0) / s.length);
  assert.ok(rms(loaded) > rms(coast) * 1.1);
  render(motor, 8000, { thr: 1, load: 1, cut: 1 });
  assert.ok(rms(render(motor, 4096)) < rms(loaded) * .65, 'Zündunterbrechung wird hörbar');
  render(motor, 22050, { run: 0 });
  assert.ok(rms(render(motor, 4096)) < .001);
  motor.port.onmessage({ data: { dead: true } });
  assert.equal(motor.process([], [[new Float32Array(128)]]), false);
});

const engineSource = await readFile(new URL('engineAudio.js', root), 'utf8');
function webAudio({ rejectWorklet = false, noWorklet = false, meters = false } = {}) {
  const timers = [], nodes = [], worklets = [];
  class Param {
    value = 0;
    setTargetAtTime(v) { assert.ok(Number.isFinite(v)); this.value = v; }
    setValueAtTime(v) { this.setTargetAtTime(v); }
    linearRampToValueAtTime(v, time) { this.rampTime = time; this.setTargetAtTime(v); }
    exponentialRampToValueAtTime(v) { this.setTargetAtTime(v); }
    cancelScheduledValues() {}
    cancelAndHoldAtTime() {}
  }
  class Node {
    constructor() {
      nodes.push(this);
      for (const key of ['gain', 'frequency', 'Q', 'pan', 'detune', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) this[key] = new Param();
    }
    connect(node, output = 0) { (this.connections ||= []).push({ node, output }); return node; }
    disconnect() { this.disconnected = true; }
    setPeriodicWave() {}
    start() { this.started = true; }
    stop() { this.stopped = true; }
  }
  class Context {
    sampleRate = 48000; currentTime = 0; state = 'running'; destination = new Node();
    constructor() {
      if (!noWorklet) this.audioWorklet = { addModule: async () => { if (rejectWorklet) throw new Error('Worklet gesperrt'); } };
      if (meters) this.createAnalyser = () => {
        const n = new Node(); n.rms = 0;
        n.getFloatTimeDomainData = data => data.fill(n.rms);
        return n;
      };
    }
    createGain() { return new Node(); }
    createStereoPanner() { return new Node(); }
    createDynamicsCompressor() { const n = new Node(); n.kind = 'compressor'; return n; }
    createBiquadFilter() { return new Node(); }
    createWaveShaper() { const n = new Node(); n.kind = 'shaper'; return n; }
    createOscillator() { return new Node(); }
    createBufferSource() { return new Node(); }
    createConvolver() { return new Node(); }
    createPeriodicWave() { return {}; }
    createBuffer(channels, length) { const data = new Float32Array(length).fill(.01); return { length, getChannelData: () => data }; }
    async decodeAudioData() { return this.createBuffer(1, 48000); }
    suspend() { this.state = 'suspended'; }
    resume() { this.state = 'running'; }
  }
  class Worklet extends Node {
    constructor(_, __, opts) {
      super(); this.config = opts.processorOptions; worklets.push(this);
      this.port = { postMessage: state => { this.last = state; }, close: () => { this.closed = true; } };
    }
  }
  const context = vm.createContext({ URL, Float32Array, Math, Map, Set, WeakMap, Number,
    window: { AudioContext: Context }, AudioWorkletNode: Worklet,
    motorSpec, Boost, CARS,
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) }),
    setTimeout: fn => { timers.push(fn); return fn; },
  });
  vm.runInContext(engineSource.replace(/^import .*?;\r?\n/gm, '').replaceAll('export ', '').replaceAll('import.meta.url', JSON.stringify(new URL('engineAudio.js', root).href)) + '\nglobalThis.API = { AudioSystem, CarSound };', context);
  const system = new context.API.AudioSystem(); system.init();
  return { system, worklets, nodes, tick: () => { system.ctx.currentTime += .2; const batch = timers.splice(0); for (const fn of batch) fn(); } };
}
test('Synchroner Start, spätes Nachrüsten, 12 Autos und höchstens vier Worklets', async () => {
  const { system, worklets, nodes, tick } = webAudio();
  const own = system.createCarSound({ type: 'flat6', pitch: 1.12 }, { volume: .9 });
  assert.ok(own.voice && !own.voice.motor, 'Ersatz sofort verfügbar');
  const opponents = Array.from({ length: 11 }, () => system.createCarSound({ type: 'v10' }, { volume: 0 }));
  assert.ok(opponents.every(car => !car.voice), 'Stumme Autos ohne Audiograph');
  own.update({ rpm: 6000, idleRpm: 1000, maxRpm: 9000, throttle: 1, load: 1 });
  await system.ready;
  assert.ok(own.voice.motor, 'Laufendes Auto erhält Worklet');
  own.update({ rpm: 6000, idleRpm: 1000, maxRpm: 9000, throttle: 1, load: 1 });
  assert.ok(Math.abs(own.voice.motor.last.rpm - 6720) < .001, 'Tonhöhe berücksichtigt');
  opponents.forEach((car, i) => car.setVolume(.5 - i * .025));
  tick(); system.rebalance();
  assert.equal(worklets.filter(w => !w.closed).length, 4);
  assert.ok(own.voice.motor, 'Eigenes Auto behält volle Synthese');
  assert.ok(opponents.slice(0, 3).every(car => car.voice.motor));
  assert.ok(opponents.slice(3).every(car => !car.voice.motor));
  opponents[10].setVolume(.8); tick(); system.rebalance(); tick();
  assert.equal(worklets.filter(w => !w.closed).length, 4, 'Auch Rangwechsel überschreitet das Budget nicht');
  assert.ok(opponents[10].voice.motor);
  const tyres = own.voice.nodes.length;
  system.refreshTyres(); system.refreshTyres();
  assert.equal(own.voice.nodes.length, tyres, 'Spätes Laden dupliziert keine Schleifen');
  assert.notEqual(own.voice.ty.a, own.voice.ty.b, 'Zwei versetzte Reifenstimmen');
  own.update({ rpm: 6000, speed: 30, slip: .8, lock: true, surface: 0 });
  assert.ok(own.voice.ty.lock.g.gain.value > 0);
  own.voice.grip.lock = 0;
  own.update({ rpm: 5000, speed: 25, slip: .9, throttle: 0 });
  assert.ok(own.voice.grip.lock > 0, 'Race-Zustände erlauben eine Näherung für blockierende Räder');
  own.update({ rpm: 5000, speed: 3, slip: .9, throttle: 1 });
  assert.ok(own.voice.grip.burn > 0, 'Durchdrehen bei niedriger Geschwindigkeit nutzt die Aufnahme');
  system.setMix({ engine: .3, effects: .2 });
  assert.equal(own.voice.engMix.gain.value, .3);
  assert.equal(own.voice.tyMix.gain.value, .2);
  own.thump(.6);
  for (const car of [own, ...opponents]) { car.setVolume(0); car.dispose(); car.dispose(); }
  tick(); tick();
  assert.equal(system.cars.size, 0);
  assert.equal(worklets.filter(w => !w.closed).length, 0);
  assert.ok(nodes.filter(n => n.started).every(n => n.stopped && n.disconnected), 'Alle Quellen beendet und getrennt');
});
test('Pause blendet in 80 ms ohne Drehzahländerung; Getriebe folgt Rädern, Gang, Last und Ansicht', async () => {
  const { system, tick } = webAudio();
  await system.ready;
  const car = system.createCarSound(CARS[0].sound, {volume:.9});
  const state = {rpm:6000,gear:3,wheelOmega:150,gearRatio:5,local:true,load:1,throttle:1};
  car.update(state);
  const voice = car.voice, frequency = voice.gearOsc.frequency.value, outside = voice.gearGain.gain.value;
  assert.ok(frequency > 1000 && outside > .08);
  car.update({...state,inside:true}); assert.ok(voice.gearGain.gain.value > outside*1.4);
  const inside = voice.gearGain.gain.value;
  car.update({...state,inside:true,load:0,throttle:0}); assert.ok(voice.gearGain.gain.value < inside*.4);
  assert.equal(voice.gearFilter.frequency.value,3600);
  car.update({...state,wheelOmega:75}); assert.equal(voice.gearOsc.frequency.value,frequency/2);
  car.update({...state,gear:4,gearRatio:4}); assert.notEqual(voice.gearOsc.frequency.value,frequency);
  car.update({...state,shift:true}); assert.equal(voice.shiftGain.gain.rampTime,.045);
  system.setMix({gears:.2}); assert.equal(voice.gearBus.gain.value,.2);
  system.setPaused(true); assert.equal(system.veil.gain.value,0); assert.equal(system.veil.gain.rampTime,.08);
  assert.equal(voice.motor.last.rpm,6000*CARS[0].sound.pitch);
  system.setPaused(false); assert.equal(system.veil.gain.value,1); assert.equal(system.ctx.state,'running');
  car.update({...state,local:false}); assert.equal(voice.gearGain.gain.value,0);
  const road = system.createCarSound(CARS.find(c=>c.id==='m3').sound);
  road.update(state); assert.ok(road.voice.gearGain.gain.value < outside*.05);
  for (const c of [car,road]) c.dispose(); tick();
});

test('Getriebe gleicht gemessenen Filterverlust auf -10,5/-13,5 dB aus', async () => {
  const {system,tick}=webAudio({meters:true}); await system.ready;
  const car=system.createCarSound(CARS[0].sound), v=car.voice;
  const st={rpm:6000,gear:3,wheelOmega:150,gearRatio:5,local:true,load:1,throttle:1};
  for(const inside of [true,false]) {
    v.gearCalibration=1; v.gearGain.gain.value=.2;
    v.engineMeter.rms=.5; v.gearMeter.rms=.08;
    car.update({...st,inside});
    const result=.08*v.gearGain.gain.value/.2;
    const db=20*Math.log10(result/.5);
    assert.ok(Math.abs(db-(inside?-10.5:-13.5))<1e-5);
  }
  assert.ok(v.engMix.connections.some(c=>c.node===v.engineMeter));
  assert.equal(v.gearBus.connections[0].node,v.out);
  car.dispose(); tick();
});

for (const options of [{ noWorklet: true }, { rejectWorklet: true }]) test(`Ersatzklang und Pause: ${JSON.stringify(options)}`, async () => {
  const { system, tick } = webAudio(options);
  const car = system.createCarSound({ type: 'i6turbo' });
  await system.ready;
  assert.ok(car.voice.oscA && !car.voice.motor);
  car.update({ rpm: 5000, throttle: .9, load: .8, speed: 40 });
  car.update({ rpm: 4000, throttle: .8, load: .8, shift: true });
  assert.ok(car.gap > 0, 'Hochschalten unterbricht Zündung');
  car.update({ rpm: 4000, throttle: .2 });
  car.update({ rpm: 5500, throttle: .2, shift: true });
  assert.ok(car.blip > 0, 'Runterschalten gibt Zwischengas');
  system.suspend(); assert.equal(system.ctx.state, 'suspended');
  car.dispose(); tick();
  assert.equal(system.cars.size, 0);
  assert.equal(car.voice, null);
  system.resume(); assert.equal(system.ctx.state, 'running');
});

for (const id of ['m3', 'r34', 'lp770']) {
  test(`${id}: Originaldaten und samplegenaue Original-DSP`, () => {
    assert.deepEqual(MOTORS[id], originals[id]);
    for (const sr of [44100, 48000, 96000]) {
      const a = processor(MOTORS[id], sr), b = processor(originals[id], sr, referenceSource);
      for (const state of [
        { rpm: 1200, run: 1, thr: 0, load: 0 },
        { rpm: 6000, thr: 1, load: 1, boost: .8 },
        { thr: 0, load: 0, bov: .9, pop: 2 },
        { rpm: MOTORS[id].max, lim: 1, reverse: 1, speed: 12, inside: 1 },
        { run: 0 },
      ]) assert.deepEqual(render(a, 8192, state), render(b, 8192, state));
    }
  });
}
test('ID hat Vorrang; GT3-Bauarten und offene Höhen', () => {
  for (const [id, model] of Object.entries(MOTORS)) {
    assert.deepEqual(motorSpec({ id, type: 'v6turbo' }), model);
    assert.ok(model.top >= 5500);
  }
  assert.equal(MOTORS.amg.turbo, 0);
  assert.equal(MOTORS.porsche992.turbo, 0);
  assert.equal(MOTORS.huracan.order.length, 10);
  assert.equal(MOTORS.r8.order.length, 10);
  assert.notDeepEqual(MOTORS.mclaren720.bank, MOTORS.vantage.bank);
});
test('Race-sound-Objekte erhalten ihre ID; Original-Pitch gilt nur im Ersatzklang', async () => {
  const { system, tick } = webAudio();
  await system.ready;
  for (const spec of CARS) {
    const car = system.createCarSound(spec.sound);
    assert.equal(car.spec.id, spec.id);
    assert.deepEqual(car.voice.M, MOTORS[spec.id]);
    car.update({ rpm: 6000, throttle: 1, load: 1, inside: true, reverse: true });
    const voice = car.voice;
    if (['m3', 'r34', 'lp770'].includes(spec.id)) assert.equal(voice.motor.last.rpm, 6000);
    assert.equal(voice.motor.last.inside, 1);
    assert.equal(voice.motor.last.reverse, 1);
    assert.equal(voice.wall.frequency.value, 2600);
    assert.ok(Math.abs(voice.drive.gain.value - MOTORS[spec.id].drive * 1.15 / 6) < 1e-12);
    car.dispose(); tick();
  }
});
test('Originaler Master-EQ und Raum; Summenbegrenzung per Kompressor', () => {
  const { system, nodes } = webAudio();
  const shelf = system.master.connections[0].node;
  assert.equal(shelf.type, 'highshelf');
  assert.equal(shelf.frequency.value, 5000); assert.equal(shelf.gain.value, -4);
  const top = shelf.connections[0].node;
  assert.equal(top.frequency.value, 12500);
  const comp = top.connections[0].node;
  assert.equal(comp.kind, 'compressor'); assert.equal(comp.threshold.value, -16);
  assert.equal(comp.ratio.value, 4);
  assert.ok(system.room.buffer);
  assert.equal(system.ceiling.kind, 'compressor');
  assert.equal(system.ceiling.attack.value, 0);
  assert.ok(system.headroom.gain.value < 1);
  assert.equal(nodes.filter(n => n.kind === 'shaper').length, 0);
});
test('Originaler Auspuffpfad und identische Auspuffaufnahmen', async () => {
  for (const name of ['offen', 'voll', 'hart']) {
    assert.deepEqual(await readFile(new URL(`../public/audio/auspuff-${name}.wav`, import.meta.url)),
      await readFile(new URL(`../gig-drift/public/audio/auspuff-${name}.wav`, import.meta.url)));
  }
  const { system } = webAudio();
  await system.ready;
  const car = system.createCarSound({ id: 'm3' }), v = car.voice, M = MOTORS.m3;
  const exhaust = v.motor.connections.find(c => c.output === 0).node;
  assert.equal(exhaust.normalize, false);
  assert.equal(exhaust.buffer, system.exhaust(M));
  const bass = exhaust.connections[0].node;
  assert.equal(bass.type, 'lowshelf'); assert.equal(bass.frequency.value, 140);
  assert.equal(bass.gain.value, M.bass);
  assert.equal(bass.connections[0].node, v.drive);
  const clip = v.drive.connections[0].node;
  assert.equal(clip.kind, 'shaper'); assert.equal(clip.oversample, '2x');
  assert.equal(clip.curve.length, 2048);
  const mid = clip.connections[0].node;
  assert.equal(mid.type, 'peaking'); assert.equal(mid.frequency.value, M.mid[0]);
  assert.equal(mid.gain.value, M.mid[1]); assert.equal(mid.Q.value, 1.1);
  const top = mid.connections[0].node;
  assert.equal(top.type, 'lowpass'); assert.equal(top.frequency.value, M.top);
  assert.equal(top.connections[0].node, v.exGain);
  assert.equal(v.exGain.gain.value, .62 * M.level);
  assert.equal(v.exGain.connections[0].node, v.engMix);
  const side = v.motor.connections.find(c => c.output === 1).node;
  assert.equal(side.gain.value, .75); assert.equal(side.connections[0].node, v.engMix);
});
test('Drehzahlgrenzen bleiben auch bei ungültigen Paaren konsistent', () => {
  const m = processor(MOTORS.m3);
  m.port.onmessage({ data: { idle: 1200, max: 9400, rpm: 1e9, cut: 2, speed: 1e6 } });
  assert.equal(m.c.idle, 1200); assert.equal(m.c.max, 9400);
  assert.equal(m.t.rpm, 9400 * 1.6); assert.equal(m.t.cut, 1); assert.equal(m.t.speed, 120);
  m.port.onmessage({ data: { idle: 20000, max: 10, rpm: NaN, cut: Infinity } });
  assert.equal(m.c.idle, 1200); assert.equal(m.c.max, 9400);
  assert.ok(render(m, 1024, { run: 1 }).every(Number.isFinite));
});
