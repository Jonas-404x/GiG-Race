/* Werbung für den Nivo-Client im Hauptmenü, nach dem eigenen Stream-Overlay: erst das Zeichen allein, dann fährt die
   Box auf und der Schriftzug kommt dazu. Abwechselnd gewischt und Buchstabe für Buchstabe. Zeiger darauf = offen. */
const NIVO = {"w":69.6,"h":100,"p":["M69.7 0.1L69.8 20.8L69.2 23.5L68.8 24.7L68 26.2L66.3 28.7L64.8 30.2L62.8 31.7L60.1 33.4L56.5 35.2L52.8 36.8L45 39.6L17.6 48.7L11.1 51.4L6.4 53.9L3.9 55.7L2 57.5L0.1 59.9L0 38.6L0.4 36.5L1.4 34.1L2.7 32.2L3.9 31L7.6 28.5L9.7 27.5L12.3 26.4L18.6 24.2L30.3 20.5L51 13.3L56.3 11.2L60.8 8.8L64.5 6.1L65.7 5.1L67.6 3z","M69.7 37.2L69.8 37.4L69.8 58.8L69.6 59.8L69.1 62L68.3 63.8L66.6 66.4L64.3 68.7L59.9 71.6L56.6 73.3L52.2 75.1L46.5 77.2L18.2 86.6L13.5 88.5L10.3 90.2L8.4 91.4L4.7 94.2L2.4 96.6L0.1 100.1L0 99.8L0 76.5L0.6 74L1.4 71.8L3 69.5L4.4 68.2L5.7 67.1L9 65.1L14.7 62.5L19.1 60.9L53.3 49.5L56.5 48.2L60.7 45.9L64.2 43.4L67.2 40.6z"]};
const clamp = (x) => Math.min(1, Math.max(0, x)), seg = (p, a, b) => clamp((p - a) / (b - a));
const eIO = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2), eOut = (t) => 1 - (1 - t) ** 3;
const eBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const H = 52, PACE = 1.5; // Höhe der Box, Dauer eines Übergangs in Sekunden
const REST = 1.5, SHOW = 8.5; // so lange zu, so lange offen

const logo = `<svg viewBox="0 0 ${NIVO.w} ${NIVO.h}"><defs><linearGradient id="nv" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#c9ccd2"/><stop offset="1" stop-color="#fff"/></linearGradient><linearGradient id="ns" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="40" y2="12"><stop offset="0" stop-color="#7cc8ff" stop-opacity="0"/><stop offset=".5" stop-color="#7cc8ff"/><stop offset="1" stop-color="#7cc8ff" stop-opacity="0"/></linearGradient><clipPath id="nc">${NIVO.p.map((d) => `<path d="${d}"/>`).join("")}</clipPath></defs>${NIVO.p.map((d) => `<path class="band" d="${d}" fill="url(#nv)"/>`).join("")}<g clip-path="url(#nc)"><rect class="shine" x="-50" y="-20" width="40" height="150" fill="url(#ns)"/></g></svg>`;
const letters = (t, c) => [...t].map((e) => `<span class="${c}">${e}</span>`).join("");

export class NivoAd {
  constructor(root) {
    root.innerHTML = `<a class="nivo" href="https://nivo-client.de" target="_blank" rel="noopener" aria-label="Nivo Client, kostenloser Minecraft-Launcher. Öffnet nivo-client.de">
      <i class="nv-box"></i><i class="nv-ring"></i><span class="nv-logo" aria-hidden="true">${logo}</span>
      <span class="nv-text" aria-hidden="true"><b class="nv-word">${letters("NIVO", "b")}<span class="sp"></span>${letters("CLIENT", "l")}</b><small>nivo-client.de</small></span><i class="nv-edge"></i>
      <span class="nv-dl" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg></span></a>`;
    const $ = (q) => root.querySelector(q);
    this.root = root;
    this.a = $(".nivo");
    Object.assign(this, { box: $(".nv-box"), ring: $(".nv-ring"), logo: $(".nv-logo"), word: $(".nv-word"), sub: $("small"), edge: $(".nv-edge"), dl: $(".nv-dl"), shine: $(".shine"), bands: [...root.querySelectorAll(".band")] });
    this.letters = [...this.word.querySelectorAll(".b,.l")];
    this.p = 0; // 0 nur Zeichen … 1 offen
    this.t = 0;
    this.kind = 0;
    this.over = false;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    for (const [n, v] of [["pointerenter", true], ["pointerleave", false], ["focus", true], ["blur", false]]) this.a.addEventListener(n, () => (this.over = v));
    document.fonts?.ready.then(() => (this.w = 0));
  }
  measure() {
    this.w = this.a.clientWidth;
    this.wordW = this.word.offsetWidth;
    this.textX = this.word.parentElement.offsetLeft;
  }
  /* Läuft aus der Menüschleife, also nur, solange das Menü zu sehen ist */
  frame(dt) {
    if (this.root.hidden) return;
    if (!this.w || this.w !== this.a.clientWidth) this.measure();
    this.t += dt;
    const still = this.still.matches;
    if (still) this.p = 1;
    else if (this.p >= 1 || this.p <= 0) {
      // Ruhe: zu oder offen. Liegt der Zeiger darauf, bleibt es offen
      this.hold = (this.hold ?? 0) + dt;
      if (this.p >= 1 ? !this.over && this.hold > SHOW : this.over || this.hold > REST) {
        this.go = this.p >= 1 ? -1 : 1;
        this.hold = 0;
        if (this.go > 0) this.kind ^= 1;
        this.p = clamp(this.p + (this.go * dt) / PACE);
      }
    } else {
      if (this.over) this.go = 1;
      this.p = clamp(this.p + (this.go * dt) / PACE);
    }
    this.draw(still ? 0 : this.t);
  }
  draw(t) {
    const { p, w, kind } = this, mv = eIO(seg(p, 0, 0.6)), put = (e, s) => (e.style.transform = s);
    this.box.style.width = H + (w - H) * mv + "px";
    const turn = kind ? `rotateY(${eIO(seg(p, 0, 0.6)) * 360}deg)` : "";
    put(this.logo, `translateY(${Math.sin(t * 1.05) * 0.9}px) scale(${1.1 - 0.1 * mv}) ${turn}`);
    this.bands.forEach((b, i) => (b.style.transform = `translateX(${Math.sin(t * 1.6 + i * 0.9) * 1.7}px) skewY(${Math.sin(t * 1.6 + i * 0.9 + 0.6) * 1.6}deg)`));
    this.shine.style.transform = `translateX(${seg(t % 5.5, 0.4, 1.7) * 150}px)`;
    if (kind) {
      this.word.style.clipPath = "none";
      this.edge.style.opacity = 0;
      this.letters.forEach((s, i) => {
        const k = seg(p, 0.36 + i * 0.033, 0.66 + i * 0.033), e = eBack(k);
        s.style.opacity = clamp(k * 1.6);
        put(s, `translateY(${(1 - e) * -12}px) rotateX(${(1 - e) * 85}deg)`);
      });
      const r = seg(p, 0.4, 0.85);
      put(this.ring, `scale(${0.5 + eOut(r) * 0.8})`);
      this.ring.style.opacity = r > 0 && r < 1 ? (1 - r) * 0.9 : 0;
    } else {
      const k = eOut(seg(p, 0.38, 0.8));
      this.word.style.clipPath = `inset(-10px ${k < 1 ? (1 - k) * 100 + "%" : "-10px"} -10px 0)`;
      this.letters.forEach((s) => ((s.style.opacity = 1), put(s, `translateX(${(1 - k) * -6}px)`)));
      put(this.edge, `translateX(${this.textX + k * this.wordW}px)`);
      this.edge.style.opacity = Math.sin(Math.PI * k);
      this.ring.style.opacity = 0;
    }
    // Zu heißt: von der Schrift ist nichts da, auch kein Rand eines Buchstabens
    this.word.parentElement.style.visibility = p > 0.36 ? "visible" : "hidden";
    this.dl.style.visibility = p > 0.7 ? "visible" : "hidden";
    const a = eOut(seg(p, 0.6, 0.9)), b = eOut(seg(p, 0.7, 1));
    this.sub.style.opacity = a;
    put(this.sub, `translateY(${(1 - a) * 7}px)`);
    this.dl.style.opacity = b;
    put(this.dl, `translateX(${(1 - b) * 16}px)`);
  }
}

/* Läuft nur, solange das Hauptmenü zu sehen ist */
const root = document.querySelector("#nivo"), menu = document.querySelector("#scr-menu");
if (root && menu) {
  const ad = new NivoAd(root);
  let last = performance.now(), id = 0;
  const loop = (now) => { id = requestAnimationFrame(loop); ad.frame(Math.min(0.05, (now - last) / 1000)); last = now; };
  const check = () => { const on = menu.classList.contains("active"); if (on && !id) { last = performance.now(); id = requestAnimationFrame(loop); } else if (!on && id) { cancelAnimationFrame(id); id = 0; } };
  new MutationObserver(check).observe(menu, { attributes: true, attributeFilter: ["class"] }); check();
}
