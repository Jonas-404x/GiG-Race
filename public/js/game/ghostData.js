/* Lokales Geistformat: Millisekunden, Zentimeter und normierte Ganzzahlen. */
const VERSION = 1, STRIDE = 30, MAX = 27001;
const sum = bytes => { let n = 2166136261; for (const b of bytes) n = Math.imul(n ^ b, 16777619); return n >>> 0; };

export function encodeGhost(track, car, length, samples) {
  if (!Number.isFinite(length) || length <= 0 || !Array.isArray(samples) || samples.length < 2 || samples.length > MAX
    || samples.some(s => !s || s.p?.length !== 3 || s.q?.length !== 4
      || ![s.t,s.s,s.steer,...s.p,...s.q].every(Number.isFinite))) throw new Error('Ungültige Geistdaten');
  const bytes = new Uint8Array(samples.length * STRIDE), d = new DataView(bytes.buffer);
  samples.forEach((s, i) => {
    const o = i * STRIDE;
    d.setUint32(o, Math.round(s.t), true);
    s.p.forEach((v, k) => d.setInt32(o + 4 + k * 4, Math.round(v * 100), true));
    s.q.forEach((v, k) => d.setInt16(o + 16 + k * 2, Math.round(v * 32767), true));
    d.setInt16(o + 24, Math.round(s.steer * 10000), true);
    d.setUint32(o + 26, Math.round(s.s * 100), true);
  });
  let raw = ''; for (const b of bytes) raw += String.fromCharCode(b);
  const record = { v: VERSION, track, car, length: Math.round(length * 100), ms: Math.round(samples.at(-1)?.t), data: btoa(raw), sum: sum(bytes) };
  if (!decodeGhost(record, track, car, length)) throw new Error('Ungültige Geistdaten');
  return record;
}

export function decodeGhost(r, track, car, length) {
  try {
    if (!Number.isFinite(length) || length <= 0 || !r || r.v !== VERSION || r.track !== track || r.car !== car || r.length !== Math.round(length * 100)
      || !Number.isInteger(r.ms) || r.ms < 10000 || r.ms > 1800000 || typeof r.data !== 'string'
      || r.data.length > MAX * STRIDE * 4 / 3 || !/^[A-Za-z0-9+/]*={0,2}$/.test(r.data)) return null;
    const raw = atob(r.data), bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    if (btoa(raw) !== r.data || bytes.length % STRIDE || bytes.length < 2 * STRIDE || sum(bytes) !== r.sum) return null;
    const d = new DataView(bytes.buffer), samples = [];
    for (let o = 0; o < bytes.length; o += STRIDE) {
      const s = { t: d.getUint32(o, true), p: [4,8,12].map(k => d.getInt32(o+k,true)/100),
        q: [16,18,20,22].map(k => d.getInt16(o+k,true)/32767), steer: d.getInt16(o+24,true)/10000, s: d.getUint32(o+26,true)/100 };
      const norm = Math.hypot(...s.q), prev = samples.at(-1);
      if (s.p.some(v => Math.abs(v) > 100000) || norm < .98 || norm > 1.02 || Math.abs(s.steer) > 2
        || s.s > length + .02 || (prev && (s.t <= prev.t || s.t - prev.t > 250))) return null;
      s.q = s.q.map(v => v / norm); samples.push(s);
    }
    if (samples[0].t !== 0 || samples[0].s !== 0 || samples.at(-1).t !== r.ms || Math.abs(samples.at(-1).s - length) > .02) return null;
    return { ms: r.ms, samples };
  } catch { return null; }
}

export function interpolateGhost(samples, t) {
  if (!samples.length || t < 0 || t > samples.at(-1).t) return null;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (samples[m].t <= t) lo = m; else hi = m; }
  const a = samples[lo], b = samples[hi], f = b.t === a.t ? 0 : (t-a.t)/(b.t-a.t);
  const mix = (x,y) => x + (y-x)*f, dot = a.q.reduce((n,v,i) => n+v*b.q[i],0), sign = dot < 0 ? -1 : 1;
  const q = a.q.map((v,i) => mix(v,b.q[i]*sign)), n = Math.hypot(...q);
  return { p: a.p.map((v,i) => mix(v,b.p[i])), q: q.map(v=>v/n), steer: mix(a.steer,b.steer), s: mix(a.s,b.s) };
}

export function ghostTimeAt(samples, s) {
  for (let i=1;i<samples.length;i++) {
    const a=samples[i-1], b=samples[i];
    if (a.s <= s && b.s > s) return a.t + (b.t-a.t)*(s-a.s)/(b.s-a.s);
  }
  return null;
}

export function lapValid(valid, { reset = false, pit = false, wheelDistances = [], roadHalf }) {
  return valid && !reset && !pit && !(wheelDistances.length === 4 && wheelDistances.every(d => Math.abs(d) > roadHalf + 1));
}

export class GhostStore {
  constructor() { this.db = null; this.closed = false; }
  async open() {
    if (!globalThis.indexedDB || this.closed) return null;
    if (!this.pending) this.pending = new Promise(resolve => {
      const req = indexedDB.open('gig-race-geist', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('runden');
      req.onerror = req.onblocked = () => resolve(null);
      req.onsuccess = () => { if (this.closed) { req.result.close(); resolve(null); } else { this.db = req.result; this.db.onversionchange = () => this.db.close(); resolve(this.db); } };
    });
    return this.pending;
  }
  async read(track, car, length) {
    try { const db = await this.open(); if (!db || this.closed) return null;
      return await new Promise(resolve => { const r=db.transaction('runden').objectStore('runden').get([track,car]); r.onsuccess=()=>resolve(decodeGhost(r.result,track,car,length)); r.onerror=()=>resolve(null); });
    } catch { return null; }
  }
  async write(record) {
    try { const db=await this.open(); if (!db || this.closed) return false;
      return await new Promise(resolve => {
        const tx=db.transaction('runden','readwrite'), store=tx.objectStore('runden'), key=[record.track,record.car], req=store.get(key);
        req.onsuccess=()=>{ const old=decodeGhost(req.result,record.track,record.car,record.length/100); if (!old || record.ms < old.ms) store.put(record,key); };
        tx.oncomplete=()=>resolve(true); tx.onerror=tx.onabort=()=>resolve(false);
      });
    } catch { return false; }
  }
  dispose() { this.closed=true; this.db?.close(); }
}
