/* Klang aus der Physik, läuft im Audio-Thread.
   Jeder Zylinder stößt beim Öffnen des Auslasses einen Druckstoß aus. Die Stöße laufen durch Krümmer und Rohr,
   dazu kommt das Rauschen des strömenden Gases. Ausgang 0 ist dieser rohe Auspuff: engine-audio.js schickt ihn
   durch die aufgenommene Antwort eines echten Auspuffs (Faltung), erst das macht daraus ein Auto.
   Ausgang 1 ist alles, was nicht durch den Auspuff geht: Ansaugung, Ventiltrieb, Lader, Abblasen, Getriebe. */
const TAU = Math.PI * 2, FLUTTER = 3.2;

class Delay {
  constructor(n) {
    this.b = new Float32Array(n);
    this.i = 0;
  }
  push(v) {
    this.b[this.i] = v;
    if (++this.i === this.b.length) this.i = 0;
  }
  /* Für später ablegen (d Takte) und den fälligen Wert holen: so hat jeder Zylinder seine eigene Krümmerlänge */
  add(v, d) {
    this.b[(this.i + Math.floor(d)) % this.b.length] += v;
  }
  take() {
    const v = this.b[this.i];
    this.b[this.i] = 0;
    if (++this.i === this.b.length) this.i = 0;
    return v;
  }
  get(d) {
    const n = this.b.length, k = Math.floor(d), f = d - k;
    let a = this.i - 1 - k;
    if (a < 0) a += n;
    let b = a - 1;
    if (b < 0) b += n;
    return this.b[a] * (1 - f) + this.b[b] * f;
  }
}
/* Zustandsfilter: liefert Tief- und Bandpass zugleich */
class Svf {
  constructor() {
    this.l = this.b = 0;
  }
  run(x, f, q) {
    const g = Math.min(0.9, 2 * Math.sin((Math.PI * f) / sampleRate));
    this.l += g * this.b;
    const h = x - this.l - q * this.b;
    this.b += g * h;
    return this.b;
  }
}

class Motor extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const c = (this.c = o.processorOptions), sr = sampleRate;
    this.s = { rpm: c.idle, thr: 0, load: 0, boost: 0, cut: 0, lim: 0, run: 0, inside: 0, speed: 0, reverse: 0 }; // geglättet
    this.t = { ...this.s }; // Ziel
    this.port.onmessage = (e) => {
      const d = e.data;
      if (Number.isFinite(d.idle) && d.idle > 0) c.idle = d.idle;
      if (Number.isFinite(d.max) && d.max > c.idle) c.max = d.max;

      if (Number.isFinite(d.bov) && d.bov > 0) this.blow(Math.min(1, d.bov));
      if (Number.isFinite(d.pop) && d.pop > 0) this.bangs = Math.min(4, this.bangs + d.pop);
      if (d.dead) this.dead = true;
      for (const k in this.t) if (Number.isFinite(d[k])) this.t[k] = Math.max(0, Math.min(k === 'rpm' ? c.max * 1.6 : k === 'speed' ? 120 : 1, d[k]));
    };
    this.ph = 0;
    this.cyl = c.order.map((at, i) => ({ at, gain: c.gains[i % c.gains.length], bank: c.bank?.[i] || 0, del: c.header[i % c.header.length] * 0.001 * sr, amp: 1, x: 1 }));
    this.banks = [0, 1].map(() => ({ d: new Delay(4096), pipe: new Delay(8192), lp: 0, dc: 0 }));
    this.intake = new Svf();
    this.intake2 = new Svf();
    this.hiss = new Svf();
    this.flut = new Svf();
    this.flut2 = new Svf();
    this.tick = new Svf();
    this.crack = new Svf();
    this.w = [0, 0.3];
    this.idleLfo = this.drift = 0;
    this.bangs = this.bangNext = 0;
    this.bang = { v: 0, env: 0, snap: 0, low: 0, ph: 0 };
    this.f = { on: 0, t: 0, ph: 0, env: 0, hit: 0, tone: 0 };
    this.cut = 0;
    this.seed = 1 + Math.floor(Math.random() * 1e6);
    this.n1 = this.n2 = this.n3 = 0;
    this.revPh = 0;
    this.end = [0, 0];
    this.low = [0, 0, 0, 0, 0, 0];
    this.dc = [0, 0];
  }
  rnd() {
    // Schneller Zufall ohne Funktionsaufrufe nach außen
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x | 0;
    return (x >>> 0) / 4294967296;
  }
  blow(v) {
    this.f.on = v; this.f.t = this.f.ph = 0; this.f.env = 1;
  }
  process(_, outputs) {
    if (this.dead) return false;
    const out = outputs[0][0], side = outputs[1]?.[0], N = out.length, c = this.c, S = this.s, T = this.t, B = this.bang, sr = sampleRate, k = 1 - Math.exp(-1 / (sr * 0.016));
    for (let i = 0; i < N; i++) {
      for (const n in S) S[n] += (T[n] - S[n]) * k;
      const on = S.run;
      if (on < 0.002 && T.run === 0) {
        out[i] = this.end[0] *= 0.98;
        if (side) side[i] = this.end[1] *= 0.98;
        continue;
      }
      // Leerlauf: die Drehzahl schwankt, scharfe Nocken laufen unrund
      const low = Math.max(0, 1 - (S.rpm - c.idle) / 900) * (1 - S.thr);
      this.idleLfo += (this.rnd() - 0.5) * 0.02 - this.idleLfo * 0.0004;
      this.drift += (this.rnd() - 0.5) * 0.004 - this.drift * 0.0002;
      const rpm = Math.max(60, S.rpm * (1 + low * this.idleLfo * 0.2 * c.lope + this.drift * 0.006));
      this.ph += rpm / 120 / sr;
      if (this.ph >= 1) this.ph -= 1;
      const r = Math.min(1, Math.max(0, (rpm - c.idle) / (c.max - c.idle)));
      // Schub: Gas zu, Drehzahl hoch. Es brennt nur noch unregelmäßig, daher das Blubbern
      const coast = Math.max(0, 1 - S.thr * 9) * Math.min(1, r * 5), noise = this.rnd() * 2 - 1;
      // Strömungsrauschen in drei Stufen, unten dumpf
      this.n1 += (noise - this.n1) * 0.42;
      this.n2 += (this.n1 - this.n2) * 0.24;
      this.n3 += (noise - this.n3) * 0.02;
      const gas = this.n2 * 2.1 + this.n3 * 2.4, rise = c.rise * (0.55 + 0.45 * r);
      const push = (0.2 + 0.08 * low + 0.1 * r + (0.8 - 0.1 * r) * S.load) * (1 - S.cut * .95);
      let suck = 0, valve = 0;
      // Begrenzer: Zündung fällt in schnellen Schüben aus
      if (S.lim > 0.5) {
        this.cut += 1 / sr;
        if (this.cut > 0.078) (this.cut = 0), (this.bangs += this.rnd() < 0.22 ? 1 : 0);
      } else this.cut = 0;
      const dead = S.lim > 0.5 && this.cut > 0.036;
      for (let j = 0; j < this.cyl.length; j++) {
        const z = this.cyl[j];
        let x = this.ph - z.at;
        if (x < 0) x += 1;
        if (x < z.x) {
          // Neues Arbeitsspiel: keine Verbrennung gleicht der anderen, im Leerlauf setzt auch mal eine fast aus
          const miss = low > 0.3 && this.rnd() < c.miss ? 0.15 : 1, lumpy = 1 + coast * (this.rnd() < 0.34 ? 0.9 : -0.38);
          z.amp = dead ? 0.08 : miss * lumpy * (1 + (this.rnd() - 0.5) * (c.rough + low * c.lope * 0.6 + coast * 0.4));
        }
        z.x = x;
        if (x < c.open) {
          // Scharfer Stoß beim Öffnen, dann schiebt der Kolben den Rest nach
          const a = x / rise, p = a * Math.exp(1 - a), h = Math.sin((Math.PI * x) / c.open), flow = p + 0.16 * h * h;
          this.banks[z.bank].d.add(z.gain * z.amp * push * flow * (1 + gas * c.rasp * (0.5 + 0.5 * S.load)), z.del);
        }
        // Ansaugtakt eine halbe Umdrehung versetzt
        const y = x - 0.5;
        if (y > 0 && y < 0.25) suck += Math.sin(Math.PI * y * 4) * (1 + noise * 0.6);
        if (x < 0.012 || (y > 0 && y < 0.012)) valve += 1;
      }
      // Fehlzündungen im heißen Rohr: kurzes, dumpfes Plopp, das im Motorklang sitzt. Nie lauter als der Motor unter Last
      if (this.bangs > 0 && this.bangNext-- <= 0) {
        this.bangs = Math.min(4, this.bangs) - 1;
        const v = (0.35 + this.rnd() * 0.65) * c.pops;
        B.v = v;
        B.snap = v;
        B.low = v;
        B.ph = 0;
        this.bangNext = sr * (0.045 + this.rnd() * 0.14);
      }
      let shot = 0;
      if (B.low > 0.002) {
        B.env += (B.v - B.env) * 0.12;
        B.ph += (70 + 110 * B.snap) / sr;
        shot = this.crack.run(noise, 900, 0.9) * B.env * 0.42 + gas * B.env * 0.4 + Math.sin(B.ph * TAU) * B.low * 0.2;
        B.v *= 1 - 150 / sr;
        B.snap *= 1 - 60 / sr;
        B.low *= 1 - 55 / sr;
      }
      let ex = 0;
      for (let b = 0; b < (c.bank ? 2 : 1); b++) {
        const K = this.banks[b], m = K.d.take();
        // Rohr: am offenen Ende kommt der Stoß umgekehrt und dumpfer zurück
        const back = K.pipe.get((c.pipe + b * 0.35) * 0.001 * sr);
        K.lp += (back - K.lp) * 0.4;
        const p = m - K.lp * c.ring;
        K.pipe.push(p);
        K.dc += (p - K.dc) * 0.004;
        ex += p - K.dc;
      }
      const v = (ex * c.gain + shot) * on;
      this.end[0] += (Math.max(-6, Math.min(6, v)) - this.end[0]) * 0.8;
      out[i] = this.end[0];
      if (!side) continue;
      // Ansaugung: hohles Röhren, bei offenen Drosselklappen laut
      const air = this.intake.run(suck * S.thr, c.intakeHz * (0.8 + r * 0.7), 0.32) + this.intake2.run(suck * S.thr, c.intakeHz * 2.6, 0.5) * 0.4;
      let q = air * c.intake * (0.5 + r) * (1 + S.inside * 0.8);
      // Ventiltrieb und Einspritzung hört man vor allem im Stand
      q += this.tick.run(valve * noise, 3600, 0.7) * c.valve * (0.3 + 0.7 * low);
      if (c.turbo) {
        // Verdichter: gedämpftes Strömungsrauschen ohne isolierte Pfeiftöne.
        const w = S.boost;
        const load = w * w * (0.35 + 0.65 * S.thr);
        q += this.hiss.run(noise, 1700 + w * 1600, 0.8) * load * 0.06 * c.turbo;
        const F = this.f;
        if (F.on > 0.01) {
          F.t += 1 / sr;
          if (c.flutter > 0) {
            // Luft schlägt durch das Verdichterrad zurück: stu-tu-tu-tu. Jeder Schlag setzt hart ein, fällt in der
            // Tonhöhe ab und kommt etwas später und leiser als der vorige
            F.ph += ((19 - 9 * Math.min(1, F.t / 0.8)) * c.flutter) / sr;
            if (F.ph >= 1) (F.ph -= 1), (F.env = 1);
            F.env *= 1 - 42 / sr;
            F.hit += (F.env - F.hit) * 0.012;
            const e = Math.max(0, F.hit - 0.07) * Math.exp(-F.t * 2.1) * F.on, hz = 620 + 1500 * F.hit;
            F.tone = (F.tone + hz / sr) % 1;
            q += (this.flut.run(noise, hz, 0.28) * 1.5 + this.flut2.run(noise, hz * 2.3, 0.4) * 0.6) * e * FLUTTER;
          }
          if (c.vent > 0) {
            const e = Math.min(1, F.t * 90) * Math.exp(-F.t * 7.5) * F.on;
            q += this.hiss.run(noise, 2300 + 2600 * Math.exp(-F.t * 5), 0.5) * e * 0.34 * c.vent;
          }
          if (F.t > 1.5) F.on = 0;
        }
      }
      // Rückwärtsgang: gerade Verzahnung singt leise unter dem normalen Motor mit
      this.revPh = (this.revPh + (S.speed * 55) / sr) % 1;
      q += Math.min(1, S.speed / 15) * (0.001 + 0.002 * S.thr) * Math.sin(this.revPh * TAU);
      this.end[1] += (0.98 * Math.tanh((q * on) / 0.98) - this.end[1]) * 0.6;
      side[i] = this.end[1];
    }
    // Dreifache Höhenbremse und weicher Spitzenbegrenzer, auch ohne äußeren Audiographen.
    const a = 1 - Math.exp(-2 * Math.PI * 3200 / sampleRate);
    const dc = 1 - Math.exp(-2 * Math.PI * 25 / sampleRate);
    for (let b = 0; b < outputs.length; b++) {
      const channel = outputs[b][0];
      for (let i = 0; i < channel.length; i++) {
        const x = 0.92 * Math.tanh(channel[i] * (b ? 0.6 : 1.4));
        const j = b * 3;
        this.low[j] += a * (x - this.low[j]);
        this.low[j + 1] += a * (this.low[j] - this.low[j + 1]);
        this.low[j + 2] += a * (this.low[j + 1] - this.low[j + 2]);
        this.dc[b] += (this.low[j + 2] - this.dc[b]) * dc;
        const ceiling = b ? 0.15 : 0.75;
        channel[i] = ceiling * Math.tanh((this.low[j + 2] - this.dc[b]) / ceiling);
      }
    }
    return true;
  }
}
registerProcessor("motor", Motor);
