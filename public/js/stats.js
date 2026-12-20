/* Gerätezähler wachsen nur; Anzeigen werden daraus berechnet. */
export const FIELDS = ['t', 'km', 'n', 'f', 'w', 'p', 'laps', 'clean', 'top', 'pit', 'resets', 'over', 'off', 'best'];
const modes = ['single', 'trial', 'split', 'online'];
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const entries = v => Object.entries(obj(v));
const key = k => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k);
const num = (v, max = 1e12) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0;
const stamp = v => Math.floor(num(v, 8640000000000000));
const z = v => Object.fromEntries(FIELDS.filter(k => num(obj(v)[k]) > 0).map(k => [k, num(v[k], k === 'top' ? 600 : 1e12)]));
const maxZ = (a, b) => z(Object.fromEntries(FIELDS.map(k => [k, Math.max(a?.[k] || 0, b?.[k] || 0)])));
export const emptyLog = () => ({ dev: {}, races: [] });
function map(v, limit, valid = key, clean = z) {
  return Object.fromEntries(entries(v).filter(([k]) => valid(k)).sort(([a], [b]) => a.localeCompare(b, 'en')).slice(-limit).map(([k, x]) => [k, clean(x)]));
}
const day = k => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(Date.parse(k)) && new Date(k).toISOString().slice(0, 10) === k;
export function cleanLog(value) {
  const out = emptyLog();
  out.dev = map(obj(value).dev, 24, k => /^[a-z0-9]{10}$/.test(k), d => ({
    first: stamp(obj(d).first), last: stamp(obj(d).last), all: z(obj(d).all),
    tracks: map(obj(d).tracks, 24), cars: map(obj(d).cars, 32),
    modes: map(obj(d).modes, 4, k => modes.includes(k)), days: map(obj(d).days, 60, day, v => num(v))
  }));
  const races = new Map();
  for (const r of Array.isArray(obj(value).races) ? value.races : []) {
    if (!r || typeof r.id !== 'string' || !/^[a-z0-9]{10}-[a-z0-9]{1,11}$/.test(r.id) || !key(r.track) || !key(r.car) || !modes.includes(r.mode)) continue;
    const x = { id: r.id, at: stamp(r.at), mode: r.mode, track: r.track, car: r.car,
      pos: Math.floor(num(r.pos, 100)), of: Math.floor(num(r.of, 100)), laps: Math.floor(num(r.laps, 100000)),
      ms: num(r.ms), best: num(r.best), km: num(r.km), dnf: r.dnf === true };
    const old = races.get(x.id);
    if (!old || Number(!x.dnf) > Number(!old.dnf) || (x.dnf === old.dnf && (x.ms > old.ms || (x.ms === old.ms && JSON.stringify(x) > JSON.stringify(old))))) races.set(x.id, x);
  }
  out.races = [...races.values()].sort((a, b) => b.at - a.at || b.id.localeCompare(a.id, 'en')).slice(0, 60);
  return out;
}
export function mergeLogs(a, b) {
  a = cleanLog(a); b = cleanLog(b);
  const out = { dev: { ...a.dev }, races: [...a.races, ...b.races] };
  for (const [id, d] of entries(b.dev)) {
    const old = out.dev[id];
    if (!old) { out.dev[id] = d; continue; }
    const x = out.dev[id] = { first: Math.min(old.first, d.first), last: Math.max(old.last, d.last), all: maxZ(old.all, d.all) };
    for (const k of ['tracks', 'cars', 'modes', 'days']) {
      x[k] = { ...old[k] };
      for (const [name, v] of entries(d[k])) x[k][name] = k === 'days' ? Math.max(x[k][name] || 0, v) : maxZ(x[k][name], v);
    }
  }
  return cleanLog(out);
}
export function migrateStats(log, stats) {
  const out = cleanLog(log);
  for (const [id, values] of entries(stats)) if (/^[a-z0-9]{10}$/.test(id) && !out.dev[id]) {
    out.dev[id] = { first: 0, last: 0, all: z(values), tracks: {}, cars: {}, modes: {}, days: {} };
  }
  return cleanLog(out);
}
export function summarize(log) {
  log = cleanLog(log);
  const all = Object.fromEntries(FIELDS.map(k => [k, 0])), cars = {}, tracks = {};
  for (const d of Object.values(log.dev)) {
    for (const k of FIELDS) all[k] = k === 'top' ? Math.max(all[k], d.all[k] || 0) : all[k] + (d.all[k] || 0);
    for (const [kind, target] of [['cars', cars], ['tracks', tracks]]) for (const [id, v] of entries(d[kind])) target[id] = (target[id] || 0) + (v.t || 0);
  }
  const favorite = values => Object.keys(values).filter(k => values[k] > 0).sort((a, b) => values[b] - values[a] || a.localeCompare(b, 'en'))[0] || '';
  const placed = log.races.filter(r => !r.dnf && r.pos > 0);
  return { ...all, favoriteCar: favorite(cars), favoriteTrack: favorite(tracks), averagePosition: placed.length ? placed.reduce((s, r) => s + r.pos, 0) / placed.length : 0 };
}

export class Recorder {
  constructor(race, mode, device) {
    this.race = race; this.mode = modes.includes(mode) ? mode : 'single'; this.device = device;
    this.at = Date.now(); this.id = device + '-' + this.at.toString(36);
    this.values = {}; this.days = {}; this.previous = 0; this.dirty = false; this.done = false;
    this.laps = 0; this.pits = 0; this.resets = 0; this.best = 0; this.ahead = null;
  }
  tick() {
    if (this.done) return;
    const r = this.race, c = r.locals?.[0];
    if (!c) return;
    if (this.finished) { if (r.phase === 'done') this.finish(false); return; }
    const time = Math.max(0, num(r.raceTime?.()));
    const dt = Math.max(0, Math.min(1, (time - this.previous) / 1000)); this.previous = time;
    if (r.paused || !['race', 'done'].includes(r.phase) || !time) return;
    this.last = Date.now();
    const add = (k, n = 1) => { this.values[k] = (this.values[k] || 0) + n; };
    add('t', dt); add('km', Math.abs(c.vehicle?.speed || 0) * dt / 1000);
    this.values.top = Math.max(this.values.top || 0, Math.abs(c.vehicle?.speed || 0) * 3.6);
    const today = new Date().toISOString().slice(0, 10); this.days[today] = (this.days[today] || 0) + dt;
    const off = !c.inPit && Math.abs(c.trackD || 0) > (r.track.roadHalf || r.track.def?.width / 2 || 6);
    if (off && !this.off) add('off');
    this.off = off; this.dirty ||= off || r.trial?.valid === false;
    if (c.lapsDone > this.laps) {
      add('laps', c.lapsDone - this.laps);
      if (!this.dirty) add('clean');
      this.laps = c.lapsDone; this.dirty = off;
    }
    if (c.resets > this.resets) { add('resets', c.resets - this.resets); this.resets = c.resets; }
    if (c.pitStops > this.pits) { add('pit', c.pitStops - this.pits); this.pits = c.pitStops; }
    if (c.bestLap > 0 && c.lapsDone > 0 && (!this.best || c.bestLap < this.best)) {
      if (!this.bestReference || c.bestLap < this.bestReference) { add('best'); this.bestReference = c.bestLap; }
      this.best = c.bestLap;
    }
    const order = r.order?.() || [];
    const ahead = new Set(order.slice(0, order.indexOf(c)).map(x => x.eid));
    if (this.ahead) for (const id of this.ahead) if (!ahead.has(id) && r.cars?.some(x => x.eid === id && !x.gone && x.lapsDone === c.lapsDone)) add('over');
    this.ahead = ahead;
    if ((this.values.t || 0) >= 10 || c.finished) this.values.n = 1;
    this.finished = c.finished;
    if (r.phase === 'done') this.finish(false);
  }
  finish(sample = true) {
    if (sample) this.tick();
    if (this.done) return;
    const c = this.race.locals?.[0];
    if (!c) return;
    this.done = true;
    if (c.finished) { this.values.n = 1; this.values.f = 1; }
    const order = this.race.order?.() || [];
    this.pos = order.indexOf(c) + 1; this.of = order.length;
    if (c.finished && this.mode !== 'trial') { this.values.w = this.pos === 1 ? 1 : 0; this.values.p = this.pos > 0 && this.pos <= 3 ? 1 : 0; }
  }
  apply(log) {
    const r = this.race, c = r.locals?.[0];
    if (!c || !/^[a-z0-9]{10}$/.test(this.device)) return cleanLog(log);
    if (!this.base) this.base = structuredClone(cleanLog(log).dev[this.device] || { first: this.at, last: this.at, all: {}, tracks: {}, cars: {}, modes: {}, days: {} });
    const d = structuredClone(this.base), track = r.track.id, car = c.spec.id;
    d.first = d.first || this.at; d.last = this.last || this.at;
    const plus = base => Object.fromEntries(FIELDS.map(k => [k, k === 'top' ? Math.max(base?.[k] || 0, this.values[k] || 0) : (base?.[k] || 0) + (this.values[k] || 0)]));
    d.all = plus(d.all);
    for (const [kind, id] of [['tracks', track], ['cars', car], ['modes', this.mode]]) if (key(id)) d[kind][id] = plus(d[kind][id]);
    for (const [day, t] of entries(this.days)) d.days[day] = (d.days[day] || 0) + t;
    const races = this.done && this.values.n ? [{ id: this.id, at: this.at, mode: this.mode, track, car, pos: c.finished ? this.pos : 0, of: this.of, laps: this.laps, ms: (this.values.t || 0) * 1000, best: this.best, km: this.values.km, dnf: !c.finished }] : [];
    return mergeLogs(log, { dev: { [this.device]: d }, races });
  }
}
