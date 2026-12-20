/*
 * GiG-Race – Streckengeometrie (ohne Grafik, auch in Node testbar)
 *
 * Strecken werden als Folge von Geraden und Kurven beschrieben ("Turtle"),
 * die Krümmung wird geglättet (Übergangsbögen), die Schleife wird exakt geschlossen.
 * Daraus entstehen Abtastpunkte alle 2 m mit Höhe, Normalen, Randbreiten,
 * Auslaufzonen, Kerbs, Mauern und der Boxengasse.
 *
 * Streckenkoordinaten: s = Weg entlang der Mittellinie (0 = Start/Ziel), d = seitlicher Abstand (+ = rechts).
 */
import { SURF } from '../physics/vehicle.js';
import { normalBraking } from '../game/presentation.js';

const DS = 2; // Abstand der Abtastpunkte in m

function smoothstep(t) { return t * t * (3 - 2 * t); }

export class Track {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.roadHalf = def.width / 2;
    this.build();
  }

  /* ------------------------------------------------------------ Aufbau */

  build() {
    const def = this.def;
    let segs = def.spline || def.line ? [] : def.points ? Track.pointsToSegments(def.points) : def.segments.map(s => s.slice());
    // Schleife schließen: Geraden so anpassen, dass Endpunkt = Startpunkt (nur für reine Segment-Definitionen)
    for (let iter = 0; iter < (def.points || def.spline || def.line ? 0 : 4); iter++) {
      const path = this.integrate(segs);
      const ex = path.endX, ez = path.endZ;
      if (Math.hypot(ex, ez) < 0.05) break;
      // gewichtete kleinste Quadrate über alle Geraden
      let m00 = 0, m01 = 0, m11 = 0;
      for (const st of path.straights) {
        const L = segs[st.i][1];
        m00 += L * st.dx * st.dx; m01 += L * st.dx * st.dz; m11 += L * st.dz * st.dz;
      }
      const det = m00 * m11 - m01 * m01;
      if (Math.abs(det) < 1e-6) break;
      const l0 = -(m11 * ex - m01 * ez) / det;
      const l1 = -(-m01 * ex + m00 * ez) / det;
      for (const st of path.straights) {
        const L = segs[st.i][1];
        segs[st.i][1] = Math.max(30, L + L * (st.dx * l0 + st.dz * l1));
      }
    }
    this.solvedSegments = segs;
    const path = def.spline || def.line ? Track.splinePath(def.line || def.spline) : this.integrate(segs);
    // Restfehler linear verteilen
    const pts = path.pts;
    const n0 = pts.length;
    const ex = path.endX, ez = path.endZ;
    for (let i = 0; i < n0; i++) { pts[i].x -= ex * i / n0; pts[i].z -= ez * i / n0; }
    this.closureError = Math.hypot(ex, ez);

    // Start/Ziel-Linie: Versatz auf der ersten Geraden
    const startOffset = def.startOffset || 0;
    const total = pts.length * 1; // 1 m Schritte
    const shift = Math.round(startOffset);
    // auf 2-m-Abtastung umrechnen, beginnend an der Linie
    const N = Math.floor(total / DS);
    this.length = N * DS;
    this.n = N;
    const P = this.p = [];
    for (let i = 0; i < N; i++) {
      const src = pts[(shift + i * DS) % total];
      P.push({ x: src.x, z: src.z, y: 0, hx: 0, hz: 0, rx: 0, rz: 0, k: 0, s: i * DS,
        nx: 0, ny: 1, nz: 0, wallL: 0, wallR: 0, curbL: false, curbR: false, gravelL: false, gravelR: false,
        rl: 0 });
    }
    // Höhenprofil (Keyframes: [Anteil 0..1, Höhe])
    if (def.line) this.liftLine(def.line);
    const ek = def.elevation || [[0, 0], [1, 0]];
    if (!def.line) for (const p of P) {
      const f = p.s / this.length;
      let y = ek[0][1];
      for (let j = 1; j < ek.length; j++) {
        if (f <= ek[j][0]) {
          const a = ek[j - 1], b = ek[j];
          y = a[1] + (b[1] - a[1]) * smoothstep((f - a[0]) / (b[0] - a[0]));
          break;
        }
      }
      p.y = y;
    }
    // Richtungen, Krümmung, Normalen
    for (let i = 0; i < N; i++) {
      const a = P[(i - 1 + N) % N], b = P[(i + 1) % N], p = P[i];
      let hx = b.x - a.x, hz = b.z - a.z;
      const l = Math.hypot(hx, hz) || 1;
      hx /= l; hz /= l;
      p.hx = hx; p.hz = hz;
      p.rx = hz; p.rz = -hx; // rechts
      const dy = (b.y - a.y) / l;
      // Normale = T × R (R horizontal)
      const tx = hx, ty = dy, tz = hz;
      const tl = Math.hypot(tx, ty, tz);
      const Tx = tx / tl, Ty = ty / tl, Tz = tz / tl;
      const nx = Ty * 0 - Tz * 0, ny = Tz * p.rx - Tx * p.rz, nz = Tx * 0 - Ty * p.rx;
      // (T × R) mit R=(rx,0,rz): (Ty*rz - Tz*0, Tz*rx - Tx*rz, Tx*0 - Ty*rx)
      p.nx = Ty * p.rz; p.ny = Tz * p.rx - Tx * p.rz; p.nz = -Ty * p.rx;
      const nl = Math.hypot(p.nx, p.ny, p.nz);
      p.nx /= nl; p.ny /= nl; p.nz /= nl;
      if (p.ny < 0) { p.nx = -p.nx; p.ny = -p.ny; p.nz = -p.nz; }
      void nx; void ny; void nz;
    }
    for (let i = 0; i < N; i++) {
      const a = P[(i - 3 + N) % N], b = P[(i + 3) % N];
      let da = Math.atan2(b.hx, b.hz) - Math.atan2(a.hx, a.hz);
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      P[i].k = da / (6 * DS); // + = Rechtskurve
    }

    this.buildGrid();
    this.buildPit();
    this.buildRunoff();
    this.speedProfiles = new Map();
  }

  /** Echte Höhen: entlang der Mittellinie verteilt und geglättet (das Höhenmodell ist gröber als die Strecke) */
  liftLine(line) {
    const P = this.p, N = this.n, cum = [0];
    for (let i = 0; i < line.length; i++) { const a = line[i], b = line[(i + 1) % line.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const total = cum[line.length];
    let j = 0;
    for (const p of P) {
      const w = p.s / this.length * total;
      while (j < line.length - 1 && cum[j + 1] < w) j++;
      const t = (w - cum[j]) / (cum[j + 1] - cum[j] || 1);
      p.y = line[j][2] + (line[(j + 1) % line.length][2] - line[j][2]) * Math.min(1, t);
    }
    for (let pass = 0; pass < 3; pass++) {
      const W = 9, y = P.map(p => p.y);
      for (let i = 0; i < N; i++) { let a = 0; for (let k = -W; k <= W; k++) a += y[(i + k + N) % N]; P[i].y = a / (2 * W + 1); }
    }
  }

  /**
   * Geschlossener zentripetaler Catmull-Rom-Spline durch Kontrollpunkte [[x, z], …],
   * gleichmäßig in 1-m-Schritten abgetastet. Ergibt organische, fließende Kurven.
   */
  static splinePath(ctrl) {
    const n = ctrl.length;
    const dense = [];
    const P = (i) => ctrl[(i + n) % n];
    for (let i = 0; i < n; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const td = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || 1e-3;
      const t0 = 0, t1 = t0 + td(p0, p1), t2 = t1 + td(p1, p2), t3 = t2 + td(p2, p3);
      const steps = Math.max(8, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.5));
      for (let k = 0; k < steps; k++) {
        const t = t1 + (t2 - t1) * k / steps;
        const lerp = (a, b, ta, tb) => [
          ((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta),
          ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
        const A1 = lerp(p0, p1, t0, t1), A2 = lerp(p1, p2, t1, t2), A3 = lerp(p2, p3, t2, t3);
        const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
        dense.push(lerp(B1, B2, t1, t2));
      }
    }
    // gleichmäßig in 1-m-Schritten neu abtasten
    const pts = [{ x: dense[0][0], z: dense[0][1] }];
    let carry = 0;
    for (let i = 0; i < dense.length; i++) {
      const a = dense[i], b = dense[(i + 1) % dense.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let pos = 1 - carry;
      while (pos <= L) {
        const t = pos / L;
        pts.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t });
        pos += 1;
      }
      carry = L - (pos - 1);
    }
    if (pts.length > 1) {
      const l = pts[pts.length - 1];
      if (Math.hypot(l.x - pts[0].x, l.z - pts[0].z) < 0.5) pts.pop();
    }
    return { pts, endX: 0, endZ: 0, straights: [] };
  }

  /**
   * Wandelt ein geschlossenes Polygon mit Eckradien [[x, z, r], …] in Geraden/Kurven um.
   * Die erste Gerade beginnt hinter der Ecke 0 (Ecke 0 = letzte Kurve vor der Start-Ziel-Geraden).
   */
  static pointsToSegments(pts) {
    const n = pts.length;
    const head = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]);
    const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    const turn = [], tl = [], rad = [];
    for (let i = 0; i < n; i++) {
      const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
      const th = wrap(head(c, q) - head(p, c));
      turn.push(th);
      rad.push(c[2]);
      tl.push(c[2] * Math.tan(Math.abs(th) / 2));
    }
    // Radien verkleinern, falls die Bögen nicht auf die Kanten passen
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const e = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
        const need = tl[i] + tl[j];
        if (need > e - 2) {
          const f = (e - 2) / need;
          tl[i] *= f; tl[j] *= f;
          rad[i] = tl[i] / Math.tan(Math.abs(turn[i]) / 2 || 1e-6);
          rad[j] = tl[j] / Math.tan(Math.abs(turn[j]) / 2 || 1e-6);
        }
      }
    }
    const segs = [];
    for (let k = 0; k < n; k++) {
      const i = k, j = (k + 1) % n;
      const e = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
      segs.push(['S', Math.max(1, e - tl[i] - tl[j])]);
      if (Math.abs(turn[j]) > 1e-4) segs.push(['T', turn[j] * 180 / Math.PI, rad[j]]);
    }
    return segs;
  }

  /** Integriert die Turtle-Segmente mit geglätteter Krümmung (1-m-Schritte). */
  integrate(segs) {
    const kArr = [];
    const straights = [];
    for (let si = 0; si < segs.length; si++) {
      const s = segs[si];
      if (s[0] === 'S') {
        const L = Math.round(s[1]);
        straights.push({ i: si, start: kArr.length, len: L });
        for (let j = 0; j < L; j++) kArr.push(0);
      } else {
        const ang = s[1] * Math.PI / 180, r = s[2];
        const L = Math.max(1, Math.round(Math.abs(ang) * r));
        const k = ang / L;
        for (let j = 0; j < L; j++) kArr.push(k);
      }
    }
    // Krümmung glätten (Übergangsbögen); zyklischer Box-Filter, 2× angewendet
    const n = kArr.length;
    let k = kArr;
    const W = this.def.smooth || 5;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Array(n);
      let acc = 0;
      for (let j = -W; j <= W; j++) acc += k[(j + n) % n];
      for (let i = 0; i < n; i++) {
        out[i] = acc / (2 * W + 1);
        acc += k[(i + W + 1) % n] - k[(i - W + n) % n];
      }
      k = out;
    }
    // integrieren
    const pts = [];
    let x = 0, z = 0, h = 0;
    for (let i = 0; i < n; i++) {
      pts.push({ x, z });
      h += k[i];
      x += Math.sin(h); z += Math.cos(h);
    }
    // Richtung der Geraden (in der Mitte der Geraden gemessen)
    for (const st of straights) {
      let hh = 0;
      for (let i = 0; i <= st.start + (st.len >> 1); i++) hh += k[i];
      st.dx = Math.sin(hh); st.dz = Math.cos(hh);
    }
    return { pts, endX: x, endZ: z, straights };
  }

  buildGrid() {
    // Räumliches Raster für die globale Suche
    this.cell = 24;
    this.grid = new Map();
    this.p.forEach((p, i) => {
      const key = Math.floor(p.x / this.cell) + ',' + Math.floor(p.z / this.cell);
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    });
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of this.p) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    this.bounds = { minX, maxX, minZ, maxZ, minY, maxY };
  }

  buildPit() {
    const def = this.def.pit, rh = this.roadHalf, ramp = 80;
    const pit = this.pit = {
      side: def.side,                        // Vorzeichen von d auf der Boxenseite
      entryS: this.length - def.entry,       // Beginn der Boxeneinfahrt (s)
      exitS: def.exit,                       // Ende der Boxenausfahrt (s)
      ramp,                                  // Länge der Auffächerung an Ein- und Ausfahrt
      wallFrom: this.length - def.entry + ramp, wallTo: def.exit - ramp,
      laneIn: rh + 5,                        // Innenkante Boxengasse (|d|)
      laneOut: rh + 18,                      // Außenkante (Garagen)
      limitFrom: this.length - def.entry + ramp * 0.8, limitTo: def.exit - ramp * 0.8,
      spacing: 14, boxes: []
    };
    pit.fastD = pit.laneIn + 3;              // schnelle Spur
    pit.boxD = pit.laneOut - 3.6;            // Boxenplätze
    const n = def.boxes || 14, middle = (def.exit - def.entry) / 2;
    for (let i = 0; i < n; i++) pit.boxes.push({ s: this.wrapS(middle + (i - (n - 1) / 2) * pit.spacing), d: pit.boxD * pit.side });
  }

  /** Äußerer Rand des Boxen-Asphalts (|d|): fächert an der Einfahrt auf und an der Ausfahrt wieder zu */
  pitEdge(s) {
    const pit = this.pit, rh = this.roadHalf;
    const d = this.wrapS(s - pit.entryS), total = this.wrapS(pit.exitS - pit.entryS);
    const t = Math.max(0, Math.min(1, Math.min(d, total - d) / pit.ramp));
    return rh + 2.2 + (pit.laneOut - rh - 0.6) * smoothstep(t);
  }

  /** liegt s (zyklisch) im Bereich [a, b] (a kann > b sein, über die Linie hinweg) */
  inRange(s, a, b) {
    s = this.wrapS(s); a = this.wrapS(a); b = this.wrapS(b);
    return a <= b ? (s >= a && s <= b) : (s >= a || s <= b);
  }
  wrapS(s) { const L = this.length; return ((s % L) + L) % L; }

  buildRunoff() {
    const P = this.p, N = this.n, rh = this.roadHalf;
    const def = this.def;
    // Abstand zu anderen Streckenteilen → maximale Breite der Auslaufzone
    const clearance = new Float32Array(N).fill(200);
    const skip = Math.round(160 / DS);
    for (let i = 0; i < N; i++) {
      const p = P[i];
      const cx = Math.floor(p.x / this.cell), cz = Math.floor(p.z / this.cell);
      for (let gx = cx - 4; gx <= cx + 4; gx++) for (let gz = cz - 4; gz <= cz + 4; gz++) {
        const list = this.grid.get(gx + ',' + gz);
        if (!list) continue;
        for (const j of list) {
          let di = Math.abs(i - j); di = Math.min(di, N - di);
          if (di < skip) continue;
          const d = Math.hypot(P[j].x - p.x, P[j].z - p.z);
          if (d < clearance[i]) clearance[i] = d;
        }
      }
    }
    this.clearance = clearance;
    // Grundwerte aus der Krümmung
    const rawL = new Float32Array(N), rawR = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      // Außenseite der Kurve bekommt mehr Auslauf
      let kmax = 0, kSigned = 0;
      for (let j = -40; j <= 15; j++) {
        const k = P[(i + j + N) % N].k;
        if (Math.abs(k) > Math.abs(kmax)) kmax = k;
      }
      kSigned = kmax;
      const big = Math.min(30, 6 + Math.abs(kSigned) * 1400);
      const outsideRight = kSigned < 0; // Linkskurve → Außenseite rechts
      rawR[i] = outsideRight ? big : 7;
      rawL[i] = outsideRight ? 7 : big;
      if (Math.abs(kSigned) < 0.004) { rawL[i] = 8; rawR[i] = 8; }
    }
    // glätten
    const sm = (arr) => {
      const out = new Float32Array(N);
      const W = 12;
      for (let i = 0; i < N; i++) {
        let mx = 0;
        for (let j = -W; j <= W; j++) mx = Math.max(mx, arr[(i + j + N) % N]);
        out[i] = mx;
      }
      const o2 = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        let acc = 0;
        for (let j = -W; j <= W; j++) acc += out[(i + j + N) % N];
        o2[i] = acc / (2 * W + 1);
      }
      return o2;
    };
    const L = sm(rawL), R = sm(rawR);
    const pit = this.pit;
    for (let i = 0; i < N; i++) {
      const p = P[i];
      const r = Math.abs(p.k) > 1e-4 ? 1 / Math.abs(p.k) : 1e4;
      let wl = rh + L[i], wr = rh + R[i];
      // Innenseite enger Kurven: Mauer darf nicht über den Mittelpunkt hinaus
      if (p.k > 0) wr = Math.min(wr, Math.max(rh + 2.5, r * 0.85));
      if (p.k < 0) wl = Math.min(wl, Math.max(rh + 2.5, r * 0.85));
      // Abstand zu anderen Streckenteilen
      const lim = Math.max(rh + 2.5, clearance[i] / 2 - 1.5);
      wl = Math.min(wl, lim); wr = Math.min(wr, lim);
      // Boxengasse: Mauer weiter außen
      if (this.inRange(p.s, pit.entryS, pit.exitS)) {
        const edge = Math.min(this.pitEdge(p.s), pit.laneOut) + 0.6;
        if (pit.side > 0) wr = Math.max(wr, edge); else wl = Math.max(wl, edge);
      }
      p.wallL = wl; p.wallR = wr;
      // Kerbs an Kurven (Innen- und Außenseite)
      const kAbs = Math.abs(p.k);
      const curb = kAbs > 0.006;
      p.curbL = curb; p.curbR = curb;
      // Kies auf der Außenseite schneller Kurven
      p.gravelR = (R[i] > 14);
      p.gravelL = (L[i] > 14);
    }
    // Kerbs etwas verlängern (vor/nach der Kurve)
    const cl = P.map(p => p.curbL);
    for (let i = 0; i < N; i++) {
      let any = false;
      for (let j = -6; j <= 6; j++) if (cl[(i + j + N) % N]) { any = true; break; }
      P[i].curbL = any; P[i].curbR = any;
    }
    // Keine Kerbs/Kies im Bereich der Boxengasse auf der Boxenseite
    for (const p of P) {
      if (this.inRange(p.s, pit.entryS - 30, pit.exitS + 30)) {
        if (pit.side > 0) { p.curbR = false; p.gravelR = false; } else { p.curbL = false; p.gravelL = false; }
      }
    }
  }

  /* ------------------------------------------------------------ Abfragen */

  /**
   * Nächstgelegener Streckenpunkt. hint = { seg } wird aktualisiert (lokale Suche).
   * Rückgabe-Objekt wird wiederverwendet!
   */
  locate(x, z, hint) {
    const P = this.p, N = this.n;
    let i = hint ? hint.seg : -1;
    const d2 = (j) => { const p = P[j]; const dx = p.x - x, dz = p.z - z; return dx * dx + dz * dz; };
    if (i < 0 || i >= N || d2(i) > 80 * 80) {
      // globale Suche über das Raster
      const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
      let best = -1, bd = Infinity;
      for (let r = 0; r <= 6 && best < 0; r++) {
        for (let gx = cx - r; gx <= cx + r; gx++) for (let gz = cz - r; gz <= cz + r; gz++) {
          if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== r) continue;
          const list = this.grid.get(gx + ',' + gz);
          if (!list) continue;
          for (const j of list) { const dd = d2(j); if (dd < bd) { bd = dd; best = j; } }
        }
        if (best >= 0 && r < 6) {
          // eine Ringstufe weiter prüfen, um echte Nähe zu sichern
          const rr = r + 1;
          for (let gx = cx - rr; gx <= cx + rr; gx++) for (let gz = cz - rr; gz <= cz + rr; gz++) {
            if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== rr) continue;
            const list = this.grid.get(gx + ',' + gz);
            if (!list) continue;
            for (const j of list) { const dd = d2(j); if (dd < bd) { bd = dd; best = j; } }
          }
        }
      }
      if (best < 0) {
        for (let j = 0; j < N; j++) { const dd = d2(j); if (dd < bd) { bd = dd; best = j; } }
      }
      i = best;
    } else {
      // Bergsteigen entlang der Mittellinie
      let cur = d2(i);
      for (let step = 0; step < 60; step++) {
        const a = (i + 1) % N, b = (i - 1 + N) % N;
        const da = d2(a), db = d2(b);
        if (da < cur && da <= db) { i = a; cur = da; }
        else if (db < cur) { i = b; cur = db; }
        else break;
      }
    }
    if (hint) hint.seg = i;
    return i;
  }

  /** Projektion auf die Mittellinie → s, d, Interpolationsfaktoren. */
  project(x, z, hint, out) {
    const P = this.p, N = this.n;
    const i = this.locate(x, z, hint);
    const p = P[i];
    // Segment wählen: vorwärts oder rückwärts
    const along = (x - p.x) * p.hx + (z - p.z) * p.hz;
    let i0 = along >= 0 ? i : (i - 1 + N) % N;
    let i1 = (i0 + 1) % N;
    const a = P[i0], b = P[i1];
    const sx = b.x - a.x, sz = b.z - a.z;
    const sl2 = sx * sx + sz * sz || 1;
    let t = ((x - a.x) * sx + (z - a.z) * sz) / sl2;
    t = Math.max(0, Math.min(1, t));
    const cx = a.x + sx * t, cz = a.z + sz * t;
    const rx = a.rx + (b.rx - a.rx) * t, rz = a.rz + (b.rz - a.rz) * t;
    const d = (x - cx) * rx + (z - cz) * rz;
    out.i0 = i0; out.i1 = i1; out.t = t;
    out.s = this.wrapS(a.s + t * DS);
    out.d = d;
    return out;
  }

  /**
   * Bodenabfrage für die Physik: Höhe, Normale, Untergrund.
   * Rückgabe-Objekt wird wiederverwendet.
   */
  query(x, z, hint) {
    const q = this._q || (this._q = { y: 0, nx: 0, ny: 1, nz: 0, surface: 0, s: 0, d: 0, inPit: false, i0: 0, i1: 0, t: 0 });
    this.project(x, z, hint, q);
    const a = this.p[q.i0], b = this.p[q.i1], t = q.t;
    q.y = a.y + (b.y - a.y) * t;
    q.nx = a.nx + (b.nx - a.nx) * t; q.ny = a.ny + (b.ny - a.ny) * t; q.nz = a.nz + (b.nz - a.nz) * t;
    const nl = Math.hypot(q.nx, q.ny, q.nz); q.nx /= nl; q.ny /= nl; q.nz /= nl;
    q.surface = this.surfaceAt(q.s, q.d, a);
    q.inPit = this.isInPitLane(q.s, q.d);
    // Kerbs leicht erhöht
    if (q.surface === SURF.CURB) q.y += 0.035 * Math.min(1, (Math.abs(q.d) - this.roadHalf) / 0.4);
    return q;
  }

  isInPitLane(s, d) {
    const pit = this.pit;
    if (!this.inRange(s, pit.entryS, pit.exitS)) return false;
    const dd = d * pit.side;
    return dd > this.roadHalf + 2.2 && dd < pit.laneOut + 0.5;
  }

  inPitLimitZone(s, d) {
    const pit = this.pit;
    if (!this.inRange(s, pit.limitFrom, pit.limitTo)) return false;
    const dd = d * pit.side;
    return dd > pit.laneIn - 1 && dd < pit.laneOut + 0.5;
  }

  surfaceAt(s, d, p) {
    const rh = this.roadHalf;
    const ad = Math.abs(d);
    if (ad <= rh) return SURF.ASPHALT;
    const pit = this.pit;
    const pitSide = (d > 0 ? 1 : -1) === pit.side;
    if (pitSide && this.inRange(s, pit.entryS, pit.exitS) && ad <= this.pitEdge(s)) return SURF.PIT;
    const right = d > 0;
    if (ad <= rh + 1.3 && (right ? p.curbR : p.curbL)) return SURF.CURB;
    if (ad > rh + 3.5 && (right ? p.gravelR : p.gravelL)) return SURF.GRAVEL;
    if (ad <= rh + 2.2) return SURF.PIT; // asphaltierter Randstreifen
    return SURF.GRASS;
  }

  /**
   * Mauerkontakt für einen Punkt. refD = seitliche Position des Fahrzeugmittelpunkts
   * (bestimmt, auf welcher Seite der Boxenmauer das Auto ist).
   */
  wallContact(x, z, hint, refD) {
    const out = this._w || (this._w = { pen: 0, nx: 0, nz: 0 });
    const pr = this._pr || (this._pr = {});
    const h = this._wh || (this._wh = { seg: -1 });
    h.seg = hint ? hint.seg : -1;
    this.project(x, z, h, pr);
    const a = this.p[pr.i0], b = this.p[pr.i1], t = pr.t;
    const wl = a.wallL + (b.wallL - a.wallL) * t;
    const wr = a.wallR + (b.wallR - a.wallR) * t;
    const rx = a.rx + (b.rx - a.rx) * t, rz = a.rz + (b.rz - a.rz) * t;
    const d = pr.d;
    out.pen = 0;
    if (d > wr) { out.pen = d - wr; out.nx = -rx; out.nz = -rz; return out; }
    if (d < -wl) { out.pen = -wl - d; out.nx = rx; out.nz = rz; return out; }
    // Boxenmauer (dünn) zwischen Strecke und Boxengasse
    const pit = this.pit;
    if (this.inRange(pr.s, pit.wallFrom, pit.wallTo)) {
      const wd = (this.roadHalf + 2.6) * pit.side;
      const half = 0.35;
      const carSide = Math.sign(refD - wd) || 1;
      const rel = (d - wd) * carSide; // >0: auf der Seite des Autos
      if (rel < half) {
        out.pen = half - rel;
        out.nx = rx * carSide; out.nz = rz * carSide;
        return out;
      }
    }
    return out;
  }

  /** Weltposition aus (s, d) */
  pointAt(s, d, out = {}) {
    s = this.wrapS(s);
    const f = s / DS;
    const i0 = Math.floor(f) % this.n, i1 = (i0 + 1) % this.n, t = f - Math.floor(f);
    const a = this.p[i0], b = this.p[i1];
    const rx = a.rx + (b.rx - a.rx) * t, rz = a.rz + (b.rz - a.rz) * t;
    out.x = a.x + (b.x - a.x) * t + rx * d;
    out.z = a.z + (b.z - a.z) * t + rz * d;
    out.y = a.y + (b.y - a.y) * t;
    out.heading = Math.atan2(a.hx + (b.hx - a.hx) * t, a.hz + (b.hz - a.hz) * t);
    return out;
  }

  /** Startaufstellung: Platz k (0 = Pole) */
  gridSlot(k) {
    const row = Math.floor(k / 2), col = k % 2;
    const s = -14 - row * 9 - col * 4.5;
    const d = col === 0 ? -2.8 : 2.8;
    return this.pointAt(s, d);
  }

  /* ------------------------------------------------------------ Ideallinie */

  buildRacingLine() {
    const P = this.p, N = this.n;
    const margin = 2.2; // Radbreite und Spurreserve beim Anbremsen
    const lim = this.roadHalf - margin;
    const off = new Float32Array(N);
    const px = new Float32Array(N), pz = new Float32Array(N);
    const K = 4;
    for (let iter = 0; iter < 700; iter++) {
      for (let i = 0; i < N; i++) { px[i] = P[i].x + P[i].rx * off[i]; pz[i] = P[i].z + P[i].rz * off[i]; }
      for (let i = 0; i < N; i++) {
        const a = (i - K + N) % N, b = (i + K) % N;
        const mx = (px[a] + px[b]) / 2, mz = (pz[a] + pz[b]) / 2;
        const target = (mx - P[i].x) * P[i].rx + (mz - P[i].z) * P[i].rz;
        off[i] += (target - off[i]) * 0.5;
        if (off[i] > lim) off[i] = lim; else if (off[i] < -lim) off[i] = -lim;
      }
    }
    // leicht glätten
    const o2 = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let j = -3; j <= 3; j++) acc += off[(i + j + N) % N];
      o2[i] = Math.max(-lim, Math.min(lim, acc / 7));
    }
    // Krümmung der Linie
    const line = [];
    for (let i = 0; i < N; i++) line.push({ x: P[i].x + P[i].rx * o2[i], z: P[i].z + P[i].rz * o2[i], d: o2[i], k: 0 });
    for (let i = 0; i < N; i++) {
      const a = line[(i - 4 + N) % N], b = line[i], c = line[(i + 4) % N];
      // Krümmung aus drei Punkten (Umkreis)
      const abx = b.x - a.x, abz = b.z - a.z, bcx = c.x - b.x, bcz = c.z - b.z, cax = a.x - c.x, caz = a.z - c.z;
      const cross = abx * bcz - abz * bcx;
      const la = Math.hypot(abx, abz), lb = Math.hypot(bcx, bcz), lc = Math.hypot(cax, caz);
      b.k = Math.abs(2 * cross / (la * lb * lc || 1));
    }
    // Krümmung leicht glätten (robuster gegen Rauschen)
    const ks = line.map((_, i) => {
      let mx = 0;
      for (let j = -2; j <= 2; j++) mx = Math.max(mx, line[(i + j + N) % N].k);
      return mx;
    });
    line.forEach((l, i) => { l.k = ks[i]; });
    return line;
  }
  /** Ideallinie, erst beim ersten Zugriff gerechnet (das Menü braucht nur den Verlauf) */
  get line() { return (this._line ??= this.buildRacingLine()); }

  /** Kurvengrenze nur für die Anzeige, ohne KI-Reserven und Beschleunigungsprofil. */
  displaySpeedProfile(spec, wear = 0) {
    this.displayProfiles ??= new Map();
    const key = spec.id + ':' + Math.round(wear * 20);
    wear = Math.round(wear * 20) / 20;
    if (this.displayProfiles.has(key)) return this.displayProfiles.get(key);
    const p = spec.phys, tire = p.tire, out = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const k = this.line[i].k;
      let lo = 0, hi = p.topSpeed;
      for (let j = 0; j < 24; j++) {
        const v = (lo + hi) / 2, aero = .5 * 1.225 * p.aero.clA * v * v;
        const lateral = p.mass * v * v * k;
        let capacity = Infinity;
        for (const front of [true, false]) {
          const share = front ? p.weightFront : 1 - p.weightFront;
          const axle = p.mass * 9.81 * share + aero * (front ? p.aero.balance : 1 - p.aero.balance);
          const transfer = lateral * share * p.cgHeight / (front ? p.trackF : p.trackR);
          let axleCapacity = 0;
          for (const side of [-1, 1]) {
            const load = Math.max(0, Math.min(tire.maxLoad, axle / 2 + side * transfer));
            const sensitivity = Math.max(.6, Math.min(1.15, 1 - tire.loadSens * (load / tire.refLoad - 1)));
            axleCapacity += tire.mu * (1 - .14 * wear) * (front ? 1 : (p.rearGrip || 1)) * sensitivity * load;
          }
          capacity = Math.min(capacity, axleCapacity / share);
        }
        if (lateral <= capacity) lo = v; else hi = v;
      }
      out[i] = lo;
    }
    this.displayProfiles.set(key, out);
    return out;
  }

  /** Kurvengrenze mit rückwärts integriertem Bremsweg und Reaktionsreserve. */
  brakingSpeedProfile(spec, wear = 0) {
    this.brakingProfiles ??= new Map();
    const key = spec.id + ':' + Math.round(wear * 20);
    if (this.brakingProfiles.has(key)) return this.brakingProfiles.get(key);
    wear = Math.round(wear * 20) / 20;
    const curve = this.displaySpeedProfile(spec, wear);
    const v = Float32Array.from(curve, x => x >= spec.phys.topSpeed * .999 ? spec.phys.topSpeed : x * .94);
    for (let pass = 0; pass < 3; pass++) for (let i = this.n - 1; i >= 0; i--) {
      const next = (i + 1) % this.n;
      const slope = (this.p[next].y - this.p[i].y) / DS;
      const reserve = Math.sqrt(Math.max(.12, 1 - (v[next] / curve[i]) ** 4));
      const a = Math.max(2, normalBraking(spec, v[next], wear) * reserve + 9.81 * slope);
      v[i] = Math.min(v[i], Math.sqrt(v[next] ** 2 + 2 * a * DS));
    }
    const out = Float32Array.from(v);
    for (let i = 0; i < this.n; i++) {
      const steps = Math.ceil(v[i] * .3 / DS);
      for (let j = 1; j <= steps; j++) out[i] = Math.min(out[i], v[(i + j) % this.n]);
    }
    this.brakingProfiles.set(key, out);
    return out;
  }

  /** Geschwindigkeitsprofil der Ideallinie für ein bestimmtes Fahrzeug (zwischengespeichert). */
  speedProfile(spec) {
    if (this.speedProfiles.has(spec.id)) return this.speedProfiles.get(spec.id);
    const p = spec.phys;
    const N = this.n;
    const m = p.mass, g = 9.81, rho = 1.225;
    // Reifen verlieren unter Last relativ Grip (Lastempfindlichkeit) → Profil bewusst vorsichtig
    const mu = p.tire.mu * (p.profileGrip ?? 0.85);
    const aeroK = 0.5 * rho * p.aero.clA / m * 0.8;   // Abtrieb pro m/s² geteilt durch Masse
    const dragK = 0.5 * rho * p.aero.cdA / m;
    const vTop = p.topSpeed;
    const v = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const k = Math.max(this.line[i].k, 1e-5);
      const den = k - mu * aeroK;
      v[i] = den <= 0 ? vTop : Math.min(vTop, Math.sqrt(mu * g / den));
    }
    const peakPower = p.peakPower; // W
    // Rückwärts: Bremsen (zweimal wegen Zyklus)
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < N; j++) {
        const i = (N - 1 - j), nxt = (i + 1) % N;
        const vn = v[nxt];
        const aBrake = mu * (g + aeroK * vn * vn) * 0.92 + dragK * vn * vn;
        const vmax = Math.sqrt(vn * vn + 2 * aBrake * DS);
        if (v[i] > vmax) v[i] = vmax;
      }
    }
    // Vorwärts: Beschleunigung
    const vb = Float32Array.from(v);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < N; j++) {
        const i = (j + 1) % N, prv = j;
        const vp = Math.max(vb[prv], 2);
        const aTrac = Math.min(mu * g * (p.drive === 'AWD' ? 0.95 : 0.6), peakPower * 0.85 / (m * vp)) - dragK * vp * vp;
        const vmax = Math.sqrt(vp * vp + 2 * Math.max(0, aTrac) * DS);
        if (vb[i] > vmax) vb[i] = vmax;
      }
    }
    this.speedProfiles.set(spec.id, vb);
    return vb;
  }
}

export const TRACK_DS = DS;
