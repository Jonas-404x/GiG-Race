/*
 * GiG-Race – HUD pro Spieler (DOM-Overlay) + gemeinsame Rangliste und Minimap.
 */

export function fmtTime(ms, withMs = true) {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--.---';
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), x = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}${withMs ? '.' + String(x).padStart(3, '0') : ''}`;
}
export function fmtDelta(ms) {
  const sgn = ms < 0 ? '−' : '+';
  const a = Math.abs(ms) / 1000;
  return sgn + a.toFixed(3);
}

const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
};

export class PlayerHud {
  constructor(root, opts = {}) {
    this.root = el('div', 'hud-player', root);
    this.color = opts.color || '#f0723a';
    // oben: Position + Runde
    const top = el('div', 'hud-top', this.root);
    this.posEl = el('div', 'hud-pos', top, '<b>1</b><span>/1</span>');
    const lapBox = el('div', 'hud-lap', top);
    this.lapEl = el('div', 'hud-lapnum', lapBox, 'Runde 1/5');
    this.timeEl = el('div', 'hud-laptime', lapBox, '0:00.000');
    this.lastEl = el('div', 'hud-lapsmall', lapBox, 'Letzte --:--.---');
    this.bestEl = el('div', 'hud-lapsmall', lapBox, 'Beste --:--.---');
    // unten rechts: Tacho
    const dash = el('div', 'hud-dash', this.root);
    // Drehzahl als Bogen über 270°, Ganganzeige und Tempo in der Mitte
    dash.insertAdjacentHTML('beforeend', `<svg class="hud-arc" viewBox="0 0 236 236"><circle class="bg" cx="118" cy="118" r="104" pathLength="360" stroke-dasharray="270 360"/><circle class="red" cx="118" cy="118" r="104" pathLength="360"/><circle class="rpm" cx="118" cy="118" r="104" pathLength="360" stroke-dasharray="0 360"/></svg>`);
    this.dash = dash;
    this.redArc = dash.querySelector('.red'); this.rpmArc = dash.querySelector('.rpm');
    this.gearEl = el('div', 'hud-gear', dash, 'N');
    this.speedEl = el('div', 'hud-speed', dash, '0');
    this.unitEl = el('div', 'hud-unit', dash, 'km/h');
    const ped = el('div', 'hud-pedals', dash);
    this.brakeEl = el('i', '', ped); this.gasEl = el('i', '', ped);
    const flags = el('div', 'hud-flags', dash);
    this.tcEl = el('span', 'hud-flag', flags, 'TC');
    this.absEl = el('span', 'hud-flag', flags, 'ABS');
    this.escEl = el('span', 'hud-flag', flags, 'ESC');
    this.brkEl = el('span', 'hud-flag brk', flags, 'Bremsen');
    this.limEl = el('span', 'hud-flag lim', flags, 'Box');
    this.wearEl = el('span', 'hud-flag wear', flags, 'Reifen 100 %');
    // Mitte: Meldungen
    this.msgEl = el('div', 'hud-msg', this.root);
    this.subEl = el('div', 'hud-sub', this.root);
    this.deltaEl = el('div', 'hud-delta', this.root);
    this.msgTimer = 0;
    this.last = {};
  }

  message(text, ms = 1800, cls = '') {
    this.msgEl.textContent = text;
    this.msgEl.className = 'hud-msg show ' + cls;
    this.msgTimer = ms;
  }
  sub(text) { if (this.last.sub !== text) { this.subEl.textContent = text || ''; this.subEl.classList.toggle('show', !!text); this.last.sub = text; } }

  set(key, elm, val, isHtml) {
    if (this.last[key] === val) return;
    this.last[key] = val;
    if (isHtml) elm.innerHTML = val; else elm.textContent = val;
  }

  update(dt, d) {
    // d: { pos, total, lap, laps, mode, lapTime, last, best, speed, gear, rpm, maxRpm, shiftRpm, tc, abs, pit, wear, delta, timeLeft }
    this.set('pos', this.posEl, `<b>${d.pos}</b><span>/${d.total}</span>`, true);
    const lapTxt = d.mode === 'time'
      ? (d.timeLeft > 0 ? `Noch ${fmtTime(d.timeLeft, false)}, Runde ${d.lap}` : `Letzte Runde (${d.lap})`)
      : `Runde ${Math.min(d.lap, d.laps)}/${d.laps}`;
    this.set('lap', this.lapEl, lapTxt);
    this.set('time', this.timeEl, fmtTime(d.lapTime));
    this.set('lastl', this.lastEl, 'Letzte ' + fmtTime(d.last));
    this.set('best', this.bestEl, 'Beste ' + fmtTime(d.best));
    const mph = d.units === 'mph';
    this.set('unit', this.unitEl, mph ? 'mph' : 'km/h');
    this.set('spd', this.speedEl, String(Math.round(Math.abs(d.speed) * (mph ? 2.23694 : 3.6))));
    this.set('gear', this.gearEl, d.gear === -1 ? 'R' : d.gear === 0 ? 'N' : String(d.gear));
    const r = Math.max(0, Math.min(1, d.rpm / d.maxRpm));
    const rr = Math.round(r * 200) / 200;
    if (this.last.rpm !== rr) { this.rpmArc.setAttribute('stroke-dasharray', `${(rr * 270).toFixed(1)} 360`); this.last.rpm = rr; }
    const red = Math.round(Math.min(1, d.shiftRpm / d.maxRpm) * 270);
    if (this.last.red !== red) { this.redArc.setAttribute('stroke-dasharray', `0 ${red} ${270 - red} 360`); this.last.red = red; }
    // Schaltpunkt: Bogen färbt sich, am Begrenzer blinkt er
    const near = d.rpm >= d.shiftRpm * 0.93, flash = d.rpm >= d.shiftRpm * 0.995 && performance.now() % 160 < 80;
    this.dash.classList.toggle('shift', near); this.dash.classList.toggle('flash', flash);
    for (const [k, e, v] of [['gas', this.gasEl, d.throttle], ['brk', this.brakeEl, d.brake]]) {
      const q = Math.round((v || 0) * 20) / 20;
      if (this.last[k] !== q) { e.style.setProperty('--v', q); this.last[k] = q; }
    }
    this.tcEl.classList.toggle('on', !!d.tc);
    this.absEl.classList.toggle('on', !!d.abs);
    this.escEl.classList.toggle('on', !!d.esc);
    this.brkEl.classList.toggle('on', !!d.brakeWarn);
    this.limEl.classList.toggle('on', !!d.pit);
    const wear = Math.round((1 - d.wear) * 100);
    this.set('wear', this.wearEl, 'Reifen ' + wear + ' %');
    this.wearEl.classList.toggle('bad', wear < 45);
    if (d.delta !== null && d.delta !== undefined && Number.isFinite(d.delta)) {
      this.set('delta', this.deltaEl, fmtDelta(d.delta));
      this.deltaEl.className = 'hud-delta show ' + (d.delta <= 0 ? 'good' : 'bad');
    } else if (this.last.delta !== '') { this.deltaEl.className = 'hud-delta'; this.last.delta = ''; }
    if (this.msgTimer > 0) { this.msgTimer -= dt * 1000; if (this.msgTimer <= 0) this.msgEl.className = 'hud-msg'; }
  }

  setRect(x, y, w, h) {
    Object.assign(this.root.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
  dispose() { this.root.remove(); }
}

/** Rangliste + Minimap (einmal pro Bildschirm) */
export class SharedHud {
  constructor(root, track) {
    this.root = el('div', 'hud-shared', root);
    this.board = el('div', 'hud-board', this.root);
    this.mapWrap = el('div', 'hud-map', this.root);
    this.canvas = el('canvas', '', this.mapWrap);
    this.track = track;
    this.drawBase();
    this.boardKey = '';
  }

  drawBase() {
    const t = this.track, b = t.bounds;
    const size = 220, pad = 12;
    const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
    const sc = (size - pad * 2) / Math.max(w, h);
    this.canvas.width = Math.ceil(w * sc + pad * 2);
    this.canvas.height = Math.ceil(h * sc + pad * 2);
    this.sc = sc; this.pad = pad;
    const g = this.canvas.getContext('2d');
    const base = document.createElement('canvas');
    base.width = this.canvas.width; base.height = this.canvas.height;
    const bg = base.getContext('2d');
    const X = (x) => (x - b.minX) * sc + pad, Z = (z) => (z - b.minZ) * sc + pad;
    bg.lineJoin = 'round'; bg.lineCap = 'round';
    const path = () => { bg.beginPath(); t.p.forEach((p, i) => (i ? bg.lineTo(X(p.x), Z(p.z)) : bg.moveTo(X(p.x), Z(p.z)))); bg.closePath(); };
    path(); bg.strokeStyle = 'rgba(0,0,0,0.55)'; bg.lineWidth = 7; bg.stroke();
    path(); bg.strokeStyle = 'rgba(255,255,255,0.9)'; bg.lineWidth = 3.2; bg.stroke();
    // Start/Ziel
    const s0 = t.p[0];
    bg.strokeStyle = '#f0723a'; bg.lineWidth = 3;
    bg.beginPath(); bg.moveTo(X(s0.x - s0.rx * 9), Z(s0.z - s0.rz * 9)); bg.lineTo(X(s0.x + s0.rx * 9), Z(s0.z + s0.rz * 9)); bg.stroke();
    this.base = base;
    this.X = X; this.Z = Z;
    void g;
  }

  update(cars, focusEids) {
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    for (const c of cars) {
      const b = c.body; if (!b || c.gone) continue;
      const focus = focusEids.includes(c.eid);
      g.beginPath();
      g.arc(this.X(b.pos.x), this.Z(b.pos.z), focus ? 5 : 3.6, 0, Math.PI * 2);
      g.fillStyle = c.color;
      g.fill();
      g.lineWidth = focus ? 2 : 1;
      g.strokeStyle = focus ? '#fff' : 'rgba(0,0,0,0.7)';
      g.stroke();
    }
  }

  updateBoard(order, focusEids, gapFn) {
    const rows = order.slice(0, 12).map((c, i) => {
      const gap = gapFn(c, i);
      return `<div class="row${focusEids.includes(c.eid) ? ' me' : ''}${c.finished ? ' fin' : ''}"><b>${i + 1}</b><i style="background:${c.color}"></i><span>${escapeHtml(c.name)}</span><em>${gap}</em></div>`;
    }).join('');
    if (rows !== this.boardKey) { this.board.innerHTML = rows; this.boardKey = rows; }
  }
  dispose() { this.root.remove(); }
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
