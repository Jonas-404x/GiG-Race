/*
 * GiG-Race – GiG-Konto: anmelden, registrieren, Spielstand in der Cloud. Dasselbe Konto wie bei GiG Games und GiG-Drift.
 * Firebase wird erst geladen, wenn sich jemand anmeldet oder schon angemeldet war.
 */
const sdk = () => window.GiGFirebase;
let sdkPromise;
const loadSdk = () => {
  if (sdk()) return Promise.resolve();
  if (!sdkPromise) sdkPromise = new Promise((ok, no) => {
    const script = document.createElement('script');
    script.src = '/vendor/firebase-auth.js';
    script.onload = ok;
    script.onerror = () => { script.remove(); sdkPromise = null; no(Error('Kontodienst konnte nicht geladen werden.')); };
    document.head.append(script);
  });
  return sdkPromise;
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} }
};
const RETRY = [4000, 12000, 30000, 60000, 180000, 600000];
const statusText = { ok: 'Synchronisiert', busy: 'Wird gespeichert', wait: 'Speicherung vorgemerkt', bad: 'Synchronisierung fehlgeschlagen' };
const errors = {
  'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
  'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht.',
  'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
  'auth/email-already-in-use': 'Diese E-Mail hat bereits ein GiG-Konto.',
  'auth/weak-password': 'Bitte ein stärkeres Passwort wählen.',
  'auth/invalid-email': 'Bitte eine gültige E-Mail angeben.',
  'auth/network-request-failed': 'Keine Verbindung zum Kontodienst.',
  'auth/too-many-requests': 'Zu viele Versuche. Bitte später erneut versuchen.'
};
export class Account {
  constructor({ onProfile, snapshot, notify = () => {}, onstatus = () => {} }) {
    Object.assign(this, { onProfile, snapshot, notify, onstatus });
    this.profile = null; this.state = 'ok'; this.mode = 'login'; this.user = null;
    this.session = null; this.revision = 0;
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'acc'; this.dialog.setAttribute('aria-label', 'GiG-Konto');
    document.body.append(this.dialog);
    this.dialog.addEventListener('click', e => {
      const action = e.target.closest('[data-account]')?.dataset.account;
      if (action) this.action(action);
    });
    this.dialog.addEventListener('submit', e => { e.preventDefault(); this.submit(new FormData(e.target)); });
    window.addEventListener('online', () => { if (this.session?.pending) this.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.leave(); });
    window.addEventListener('pagehide', () => this.leave());
  }
  status(state) { this.state = state; this.onstatus(state); if (this.dialog.open) this.render(); }
  async request(path, method = 'GET', body, user = this.user, leaving = false) {
    const headers = {}, text = body === undefined ? undefined : JSON.stringify(body);
    if (user) headers.Authorization = 'Bearer ' + await sdk().getIdToken(user);
    if (text !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/account' + path, {
      method, headers, body: text, signal: AbortSignal.timeout(25000),
      keepalive: !!(leaving && text && new TextEncoder().encode(text).length < 60000)
    });
    const data = await response.json();
    if (!response.ok || data.ok === false) throw Error(data.error || 'Kontodienst nicht erreichbar.');
    return data;
  }
  async init() {
    if (!this.opened && storage.get('gig-race-konto') !== '1') return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const config = await this.request('/config', 'GET', undefined, null);
      if (!config.enabled) throw Error('Der GiG-Kontodienst ist noch nicht eingerichtet.');
      await loadSdk();
      const f = sdk();
      this.auth = f.getAuth(f.initializeApp(config.firebase)); this.auth.languageCode = 'de';
      await f.setPersistence(this.auth, f.browserLocalPersistence);
      f.onAuthStateChanged(this.auth, user => {
        this.setUser(user);
        if (!this.working) this.refresh().catch(e => this.fail(e));
      });
    })().catch(e => { this.initPromise = null; throw e; });
    return this.initPromise;
  }
  setUser(user) {
    if (this.user !== user) {
      this.revision++; this.user = user;
      if (this.profile && this.profile.uid !== user?.uid) this.adopt(null, null, false);
      else if (this.session && this.session.uid === user?.uid) this.session.user = user;
    }
    storage.set('gig-race-konto', user ? '1' : null);
  }
  async refresh() {
    const user = this.user, revision = ++this.revision;
    const current = () => this.user === user && this.revision === revision;
    if (!user || !user.emailVerified) {
      this.adopt(null, null, false); this.mode = user ? 'verify' : 'login';
    } else {
      const me = await this.request('/me', 'GET', undefined, user);
      if (!current()) return;
      if (!me.profile) { this.adopt(null, null, false); this.mode = 'finish'; }
      else if (this.profile?.uid !== user.uid) {
        const cloud = await this.request('/race', 'GET', undefined, user);
        if (!current()) return;
        this.adopt({ uid: me.profile.uid, username: me.profile.username }, cloud.race ?? null, cloud.race == null);
        this.mode = 'profile';
      } else this.mode = 'profile';
    }
    if (this.dialog.open) this.render();
  }
  adopt(profile, data, first = false) {
    if (this.profile?.uid === profile?.uid) return;
    clearTimeout(this.timer);
    this.session = null; this.profile = profile;
    if (!profile) { this.onProfile(null, null, false); this.status('ok'); return; }
    let pending = null;
    try { pending = JSON.parse(storage.get('gig-race-outbox:' + profile.uid) || 'null'); } catch {}
    if (!pending || typeof pending !== 'object' || Array.isArray(pending) || pending.v !== 1) pending = null;
    // Ein vollständiger neuerer Spielstand ersetzt den älteren, ohne Felder zu vermischen.
    if (pending && data && Number(data.at) > Number(pending.at)) pending = null;
    const session = this.session = { uid: profile.uid, user: this.user, pending, retry: 0, sending: false };
    this.onProfile(profile, pending || data, first);
    this.remember(session);
    if (first) this.queue();
    else if (pending) { this.status('wait'); this.schedule(1500); }
    else this.status('ok');
  }
  remember(session) {
    storage.set('gig-race-outbox:' + session.uid, session.pending ? JSON.stringify(session.pending) : null);
  }
  schedule(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), ms); }
  queue() {
    const session = this.session;
    if (!session || session.user !== this.user) return;
    session.pending = JSON.parse(JSON.stringify(this.snapshot()));
    this.remember(session); this.status('wait'); this.schedule(1500);
  }
  async flush(leaving = false) {
    clearTimeout(this.timer);
    const session = this.session;
    if (!session?.pending || session.sending || session.user !== this.user) return;
    const data = session.pending;
    session.sending = true; this.status('busy');
    let failed = false;
    try {
      await this.request('/race', 'POST', { race: data }, session.user, leaving);
      if (this.session !== session) return;
      if (session.pending === data) session.pending = null;
      session.retry = 0; this.error = ''; this.remember(session);
      this.status(session.pending ? 'wait' : 'ok');
    } catch {
      if (this.session !== session) return;
      failed = true; this.remember(session);
      this.error = 'Cloud-Speichern fehlgeschlagen. Dein Spielstand bleibt lokal vorgemerkt.';
      this.status('bad');
      if (session.retry === 0) this.notify(this.error);
    } finally {
      session.sending = false;
      if (this.session === session && session.pending) this.schedule(failed ? RETRY[Math.min(session.retry++, RETRY.length - 1)] : 1500);
    }
  }
  leave() { return this.flush(true); }
  close() { this.dialog.close(); }
  fail(e) { this.error = errors[e.code] || e.message || 'Anmeldung fehlgeschlagen.'; if (this.dialog.open) this.render(); }
  async open() {
    this.opened = true; this.error = '';
    if (!this.dialog.open) this.dialog.showModal();
    this.render();
    try { await this.init(); await this.refresh(); } catch (e) { this.fail(e); }
  }
  render() {
    const m = this.mode, p = this.profile;
    const field = (name, title, type, auto) => `<label class="acc-field"><span>${title}</span><input name="${name}" type="${type}" autocomplete="${auto}" required${name === 'username' ? ' minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}"' : ''}></label>`;
    const button = (action, text) => `<button type="button" data-account="${action}">${text}</button>`;
    let body;
    if (m === 'profile' && p) {
      // Zähler aller Geräte zusammenrechnen
      const sum = { n: 0, w: 0, p: 0, km: 0, t: 0 };
      for (const d of Object.values(this.snapshot()?.stats || {})) for (const k in sum) sum[k] += Number.isFinite(d?.[k]) ? d[k] : 0;
      const one = (v) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
      const rows = [['Rennen', sum.n], ['Siege', sum.w], ['Podien', sum.p], ['Kilometer', one(sum.km)], ['Fahrzeit', one(sum.t / 3600) + ' h']];
      body = `<p class="acc-name">${esc(p.username)}</p><p class="acc-sync" data-state="${this.state}" role="status">${statusText[this.state]}</p><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${button('save', 'Jetzt synchronisieren')}${button('logout', 'Abmelden')}`;
    } else if (m === 'verify') body = `<p>Bestätige deine E-Mail, um dein Konto freizuschalten.</p><p>${esc(this.user?.email)}</p>${button('verified', 'E-Mail bestätigt')}${button('resend', 'E-Mail erneut senden')}${button('logout', 'Abmelden')}`;
    else {
      const reg = m === 'register', finish = m === 'finish', reset = m === 'reset';
      body = `<h2>${finish ? 'Profil vervollständigen' : reset ? 'Passwort vergessen' : reg ? 'Registrieren' : 'Anmelden'}</h2><p>${finish ? 'Wähle deinen GiG-Benutzernamen.' : 'Ein Konto für GiG Games, GiG-Drift und GiG-Race.'}</p><form>${reg || finish ? field('username', 'Benutzername', 'text', 'username') : ''}${!finish ? field('email', 'E-Mail', 'email', 'email') : ''}${!finish && !reset ? field('password', 'Passwort', 'password', reg ? 'new-password' : 'current-password') : ''}<button class="acc-main" type="submit">${finish ? 'Profil speichern' : reset ? 'Link anfordern' : reg ? 'Konto erstellen' : 'Anmelden'}</button></form>`;
      if (!finish) body += `<nav>${button(reg || reset ? 'login' : 'register', reg || reset ? 'Zur Anmeldung' : 'GiG-Konto erstellen')}${!reg && !reset ? button('reset', 'Passwort vergessen') : ''}</nav>`;
      else body += button('logout', 'Abmelden');
    }
    this.dialog.innerHTML = `<header><div><p class="acc-kicker">GIG-RACE</p><h1>GiG-Konto</h1></div>${button('close', 'Schließen')}</header>${body}<p class="acc-error" role="status">${esc(this.error || '')}</p>`;
    for (const el of this.dialog.querySelectorAll('button,input')) el.disabled = !!this.working && el.dataset.account !== 'close';
  }
  async run(fn) {
    if (this.working) return;
    this.working = true; this.error = ''; this.render();
    try { await this.init(); await fn(); } catch (e) { this.fail(e); }
    finally { this.working = false; if (this.dialog.open) this.render(); }
  }
  submit(data) {
    const mode = this.mode, email = String(data.get('email') || '').trim(), password = String(data.get('password') || ''), username = String(data.get('username') || '').trim();
    return this.run(async () => {
      const f = sdk();
      if (mode === 'reset') {
        await f.sendPasswordResetEmail(this.auth, email, { url: location.origin });
        this.error = 'Falls das Konto existiert, wurde eine E-Mail gesendet.';
      } else if (mode === 'register') {
        const check = await this.request('/username?name=' + encodeURIComponent(username), 'GET', undefined, null);
        if (!check.available) throw Error('Dieser Benutzername ist bereits vergeben.');
        const { user } = await f.createUserWithEmailAndPassword(this.auth, email, password);
        this.setUser(user); this.mode = 'verify';
        await this.request('/register/start', 'POST', { username }, user);
        await f.sendEmailVerification(user, { url: location.origin });
      } else if (mode === 'finish') {
        await this.request('/register', 'POST', { username }); await this.refresh();
      } else {
        this.setUser((await f.signInWithEmailAndPassword(this.auth, email, password)).user);
        await f.reload(this.user); await f.getIdToken(this.user, true); await this.refresh();
      }
    });
  }
  action(action) {
    if (action === 'close') return this.close();
    if (['login', 'register', 'reset'].includes(action)) {
      if (this.working) return;
      this.mode = action; this.error = ''; this.render(); return;
    }
    return this.run(async () => {
      const f = sdk();
      if (action === 'resend') { await f.sendEmailVerification(this.user, { url: location.origin }); this.error = 'E-Mail gesendet.'; }
      if (action === 'verified') {
        await f.reload(this.user); await f.getIdToken(this.user, true); await this.refresh();
        if (!this.user.emailVerified) throw Error('E-Mail noch nicht bestätigt.');
      }
      if (action === 'save') await this.flush();
      if (action === 'logout') {
        // Die Outbox bleibt erhalten, auch wenn gerade keine Verbindung besteht.
        await f.signOut(this.auth); this.setUser(null); this.adopt(null, null, false); this.mode = 'login';
      }
    });
  }
}
