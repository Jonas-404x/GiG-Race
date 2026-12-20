import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLog, cleanLog, mergeLogs, migrateStats, summarize, Recorder } from '../public/js/stats.js';

const device = 'abcdefghij';
const log = (t = 1) => ({ dev: { [device]: { first: 10, last: 20, all: { t, top: 180 }, tracks: { spa: { t } }, cars: { gt3: { t } }, modes: { single: { t } }, days: { '2026-12-20': t } } }, races: [] });
test('Säubern begrenzt Werte, Geräte, Tage und weist Prototypnamen ab', () => {
  const raw = JSON.parse('{"dev":{"abcdefghij":{"all":{"t":-1,"km":1e99,"top":999,"n":"5","f":null,"fremd":1},"tracks":{"__proto__":{"t":1},"constructor":{"t":1}}}}}');
  const clean = cleanLog(raw);
  assert.deepEqual(clean.dev[device].all, { km: 1e12, top: 600 });
  assert.deepEqual(clean.dev[device].tracks, {});
  raw.dev[device].days = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10), i]));
  raw.dev[device].days['2026-02-31'] = 1;
  assert.equal(Object.keys(cleanLog(raw).dev[device].days).length, 60);
  assert.equal(cleanLog(raw).dev[device].days['2026-02-31'], undefined);
  raw.dev = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i.toString(36).padStart(10, '0'), {}]));
  assert.equal(Object.keys(cleanLog(raw).dev).length, 24);
});
test('Zusammenführen ist kommutativ, idempotent und assoziativ', () => {
  const a = log(5), b = log(10), c = log(20);
  b.dev[device].first = 5; b.dev[device].last = 30;
  b.dev[device].all.top = 120;
  assert.deepEqual(mergeLogs(a, b), mergeLogs(b, a));
  assert.deepEqual(mergeLogs(a, a), cleanLog(a));
  assert.deepEqual(mergeLogs(mergeLogs(a, b), c), mergeLogs(a, mergeLogs(b, c)));
  const d = mergeLogs(a, b).dev[device];
  assert.equal(d.first, 5); assert.equal(d.last, 30); assert.equal(d.all.t, 10); assert.equal(d.all.top, 180);
});
test('Migration bleibt einmalig und Summen nutzen Höchsttempo als Maximum', () => {
  const old = { [device]: { n: 5, t: 60 } };
  const migrated = migrateStats(emptyLog(), old);
  assert.deepEqual(migrateStats(migrated, old), migrated);
  const data = mergeLogs(log(30), { dev: { '0123456789': { all: { t: 10, top: 200 }, cars: { other: { t: 40 } } } } });
  const s = summarize(data);
  assert.equal(s.t, 40); assert.equal(s.top, 200); assert.equal(s.favoriteCar, 'other'); assert.equal(s.favoriteTrack, 'spa');
});
function fixture(mode = 'single') {
  const c = { eid: 'p1', spec: { id: 'gt3' }, vehicle: { speed: 40 }, lapsDone: 0, trackD: 0, pitStops: 0 };
  const p2 = { eid: 'p2', lapsDone: 0 };
  const race = { locals: [c, p2], cars: [c, p2], track: { id: 'spa', roadHalf: 6 }, phase: 'countdown', time: -1, raceTime() { return this.time; }, order: () => [c, p2] };
  const recorder = new Recorder(race, mode, device);
  const drive = seconds => { race.phase = 'race'; for (let i = 0; i < seconds * 4; i++) { race.time = Math.max(0, race.time) + 250; recorder.tick(); } };
  return { c, race, recorder, drive };
}
test('Recorder ignoriert Countdown/Pause, zählt nur Spieler 1 und sichert wiederholbar', () => {
  const { c, race, recorder, drive } = fixture('split');
  recorder.tick(); assert.deepEqual(recorder.values, {});
  drive(5); race.paused = true; drive(5); race.paused = false;
  assert.equal(recorder.values.t, 5);
  let saved = recorder.apply(emptyLog());
  assert.deepEqual(recorder.apply(saved), saved);
  drive(5); c.lapsDone = 1; c.pitStops = 1; recorder.tick();
  c.finished = true; recorder.finish();
  saved = recorder.apply(saved);
  const s = summarize(saved);
  assert.equal(s.n, 1); assert.equal(s.f, 1); assert.equal(s.w, 1); assert.equal(s.laps, 1); assert.equal(s.pit, 1);
  assert.ok(Math.abs(s.km - .4) < 1e-10); assert.equal(saved.races.length, 1);
  recorder.finish(); assert.deepEqual(recorder.apply(saved), saved);
});
test('Abbruch vor zehn Sekunden zählt kein Rennen; Zeitfahren zählt Fahrdaten', () => {
  for (const [seconds, expected] of [[9, 0], [10, 1]]) {
    const { recorder, drive } = fixture('trial'); drive(seconds); recorder.finish();
    const saved = recorder.apply(emptyLog());
    assert.equal(summarize(saved).n, expected); assert.equal(saved.races.length, expected);
    assert.equal(summarize(saved).t, seconds);
  }
});
test('Rennliste vereinigt IDs deterministisch und behält die neuesten 60', () => {
  const races = Array.from({ length: 80 }, (_, i) => ({ id: device + '-' + i.toString(36), at: i, mode: 'single', track: 'spa', car: 'gt3', ms: i, dnf: true }));
  const a = { races }, b = { races: [{ ...races[79], dnf: false, pos: 1 }] };
  const merged = mergeLogs(a, b);
  assert.deepEqual(merged, mergeLogs(b, a)); assert.equal(merged.races.length, 60);
  assert.equal(merged.races[0].dnf, false); assert.equal(summarize(merged).averagePosition, 1);
});
