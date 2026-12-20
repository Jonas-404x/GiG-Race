import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createServer } from 'node:http';
import { handleAccount } from '../account-proxy.js';
import { Account, leavingSave } from '../public/js/account.js';

let nextIP = 0;
const response = (data = { ok: true }, status = 200) => ({ status, ok: status < 400, json: async () => data });
function proxy({ url = '/api/account/config', method = 'GET', headers = {}, body, chunks, ip = 'test-' + ++nextIP, fetcher = async () => response(), base = 'https://konto.example' } = {}) {
  const req = Readable.from(chunks || (body === undefined ? [] : [Buffer.from(body)]));
  Object.assign(req, { url, method, headers: { host: 'race.example', ...headers }, socket: { remoteAddress: ip } });
  let handled;
  const result = new Promise(resolve => {
    const res = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(text) { resolve({ status: this.status, headers: this.headers, data: JSON.parse(text) }); } };
    handled = handleAccount(req, res, { fetcher, base });
    if (!handled) resolve(null);
  });
  return { handled, result };
}
const auth = { authorization: 'Bearer test-token', 'content-type': 'application/json' };

test('Übernahme ist synchron und auf /api/account/ begrenzt', async () => {
  for (const url of ['/', '/api/account', '/api/accounts/config']) {
    const call = proxy({ url }); assert.equal(call.handled, false); assert.equal(await call.result, null);
  }
  const call = proxy(); assert.equal(call.handled, true); assert.equal((await call.result).status, 200);
});

test('Feste Pfadliste und vollständige Weitergabe', async () => {
  for (const [method, path] of [['GET', '/config'], ['GET', '/me'], ['GET', '/username'], ['GET', '/race'], ['POST', '/register/start'], ['POST', '/register'], ['POST', '/race']]) {
    let seen;
    const reply = await proxy({ url: '/api/account' + path + '?name=Fahrer&fremd=1', method, headers: auth,
      body: method === 'POST' ? '{"race":{"v":1}}' : undefined,
      fetcher: async (url, options) => { seen = { url, options }; return response({ ok: true, profile: { username: 'Fahrer' } }, 201); }
    }).result;
    assert.equal(reply.status, 201); assert.equal(reply.headers['Cache-Control'], 'no-store');
    assert.equal(seen.url.origin, 'https://konto.example'); assert.equal(seen.url.pathname, '/api' + path);
    assert.equal(seen.url.search, path === '/username' ? '?name=Fahrer' : '');
    assert.equal(seen.options.method, method); assert.equal(seen.options.headers.Authorization, auth.authorization);
    assert.equal(seen.options.redirect, 'error'); assert.ok(seen.options.signal instanceof AbortSignal);
    assert.equal(seen.options.body, method === 'POST' ? '{"race":{"v":1}}' : undefined);
    if (path !== '/config') assert.deepEqual(reply.data, { ok: true, profile: { username: 'Fahrer' } });
  }
  for (const [method, path] of [['GET', '/register'], ['DELETE', '/race'], ['GET', '/drift'], ['GET', '/race/'], ['POST', '/config'], ['GET', '/%72ace'], ['GET', '/race/../me']]) {
    const r = await proxy({ method, url: '/api/account' + path, fetcher: () => assert.fail('Darf nicht weiterleiten') }).result;
    assert.equal(r.status, 404);
  }
});

test('Bearer-Prüfung: 401 und öffentliche Pfade', async () => {
  for (const path of ['/me', '/race', '/register', '/register/start']) {
    const method = path.startsWith('/register') ? 'POST' : 'GET';
    for (const authorization of [undefined, 'Basic abc', 'Bearer ', 'Bearer a b', 'Bearer ' + 'x'.repeat(8001)]) {
      assert.equal((await proxy({ url: '/api/account' + path, method, headers: { authorization } }).result).status, 401);
    }
  }
  for (const path of ['/config', '/username']) assert.equal((await proxy({ url: '/api/account' + path }).result).status, 200);
});

test('POST prüft Ursprung, GET bleibt lesbar', async () => {
  for (const origin of ['https://fremd.example', 'null', 'https://race.example.fremd.example', 'file://race.example']) {
    assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: { ...auth, origin }, body: '{}' }).result).status, 403);
  }
  for (const origin of [undefined, 'https://race.example']) {
    assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: { ...auth, origin }, body: '{}' }).result).status, 200);
  }
});

test('Nur JSON-Objekte, maximal 160 KB einschließlich gestückelter Übertragung', async () => {
  for (const body of ['null', '[]', '1', '"Text"', '{', '']) {
    assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: auth, body }).result).status, 400);
  }
  assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: { authorization: auth.authorization }, body: '{}' }).result).status, 400);
  const exact = '{"x":"' + 'x'.repeat(160 * 1024 - 8) + '"}';
  assert.equal(Buffer.byteLength(exact), 160 * 1024);
  assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: auth, body: exact }).result).status, 200);
  for (const extra of [{ body: exact + ' ' }, { chunks: [Buffer.alloc(90000), Buffer.alloc(90000)] }, { headers: { ...auth, 'content-length': 170000 }, body: '{}' }]) {
    assert.equal((await proxy({ url: '/api/account/race', method: 'POST', headers: auth, ...extra, fetcher: () => assert.fail('Zu großer Body') }).result).status, 413);
  }
});

test('Config lässt nur enabled und firebase durch, auch bei Fehlerstatus', async () => {
  for (const status of [200, 503]) {
    const r = await proxy({ fetcher: async () => response({ enabled: true, firebase: { apiKey: 'öffentlich' }, intern: 'verwerfen' }, status) }).result;
    assert.deepEqual(r.data, { enabled: true, firebase: { apiKey: 'öffentlich' } }); assert.equal(r.status, status);
  }
  const r = await proxy({ url: '/api/account/username?name=' + 'a'.repeat(80) + '&ziel=evil', fetcher: async url => {
    assert.equal(url.searchParams.get('name').length, 40); assert.equal(url.searchParams.size, 1); return response({ available: false }, 409);
  } }).result;
  assert.equal(r.status, 409); assert.deepEqual(r.data, { available: false });
});

test('Dienstfehler werden deutsch und ohne fremde Fehlerdetails gemeldet', async () => {
  for (const fetcher of [async () => { throw Error('vertraulich'); }, async () => ({ json: async () => { throw Error('vertraulich'); } })]) {
    const r = await proxy({ fetcher }).result;
    assert.equal(r.status, 503); assert.match(r.data.error, /nicht erreichbar/); assert.doesNotMatch(r.data.error, /vertraulich/);
  }
  assert.equal((await proxy({ base: 'http://konto.example' }).result).status, 503);
});

test('60 Anfragen pro Minute: Socketadresse, unter Render letzter Proxy-Eintrag', async t => {
  const previous = process.env.RENDER;
  t.after(() => { if (previous === undefined) delete process.env.RENDER; else process.env.RENDER = previous; });
  delete process.env.RENDER;
  for (let i = 0; i < 60; i++) assert.equal((await proxy({ ip: 'limit-socket', headers: { 'x-forwarded-for': 'wechsel-' + i } }).result).status, 200);
  assert.equal((await proxy({ ip: 'limit-socket' }).result).status, 429);
  process.env.RENDER = 'true';
  for (let i = 0; i < 60; i++) assert.equal((await proxy({ ip: 'render-' + i, headers: { 'x-forwarded-for': 'wechsel-' + i + ', vertrauenswürdig' } }).result).status, 200);
  assert.equal((await proxy({ ip: 'anderer-socket', headers: { 'x-forwarded-for': 'neu, vertrauenswürdig' } }).result).status, 429);
  assert.equal((await proxy({ headers: { 'x-forwarded-for': 'neu, anderer-proxy' } }).result).status, 200);
});

test('Läuft an einem nackten Node-HTTP-Server', async t => {
  const server = createServer((req, res) => {
    if (handleAccount(req, res, { fetcher: async () => response({ race: { v: 1 } }) })) return;
    res.writeHead(404); res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/account/race`, { method: 'POST', headers: auth, body: '{"race":{"v":1}}' });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { race: { v: 1 } });
});

function browser(t) {
  const saved = new Map(), timers = new Map(), values = new Map(), listeners = {};
  const replace = (key, value) => { saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); };
  const dialog = { open: false, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [], showModal() { this.open = true; }, close() { this.open = false; } };
  replace('window', { GiGFirebase: { getIdToken: async user => 'token-' + user.uid }, addEventListener(name, fn) { listeners[name] = fn; } });
  replace('document', { createElement: () => ({ ...dialog }), body: { append() {} }, addEventListener(name, fn) { listeners[name] = fn; } });
  replace('localStorage', { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) });
  replace('setTimeout', (fn, ms) => { const id = {}; timers.set(id, { fn, ms }); return id; });
  replace('clearTimeout', id => timers.delete(id));
  replace('fetch', async () => response());
  t.after(() => { for (const [key, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  let snapshot = { v: 1, at: 1, name: 'Fahrer', stats: { races: 1 } };
  const events = [];
  const account = new Account({ snapshot: () => snapshot, onProfile: (...args) => events.push(args) });
  const login = uid => { account.setUser({ uid, emailVerified: true }); account.adopt({ uid, username: uid }, { v: 1, at: 0 }, false); };
  return { account, timers, values, events, listeners, login, snapshot: value => { snapshot = value; }, next: async () => {
    const [id, timer] = timers.entries().next().value; timers.delete(id); await timer.fn(); return timer.ms;
  } };
}

test('Firebase bleibt ohne Merker und open() ungeladen', async t => {
  const { account } = browser(t);
  globalThis.fetch = () => assert.fail('Kein Laden vor Einwilligung');
  await account.init(); assert.equal(account.initPromise, undefined);
});

test('Queue bündelt vollständige Kopien, wiederholt und räumt erst nach Erfolg auf', async t => {
  const b = browser(t), a = b.account; b.login('a');
  let calls = 0;
  a.request = async (path, method, body) => { calls++; assert.equal(path, '/race'); assert.equal(body.race.at, 2); if (calls <= 7) throw Error(); return {}; };
  a.queue(); b.snapshot({ v: 1, at: 2, stats: { races: 2 } }); a.queue();
  assert.equal(b.timers.size, 1); assert.equal(a.state, 'wait');
  assert.equal(await b.next(), 1500);
  assert.equal(a.state, 'bad');
  for (const delay of [4000, 12000, 30000, 60000, 180000, 600000, 600000]) assert.equal(await b.next(), delay);
  assert.equal(calls, 8); assert.equal(a.state, 'ok'); assert.equal(b.values.has('gig-race-outbox:a'), false);
});

test('Neue Änderungen während einer Anfrage bleiben in der Outbox', async t => {
  const b = browser(t), a = b.account; b.login('a');
  let finish;
  a.request = () => new Promise(resolve => { finish = resolve; });
  a.queue(); const sending = a.flush();
  b.snapshot({ v: 1, at: 3 }); a.queue(); finish({}); await sending;
  assert.equal(JSON.parse(b.values.get('gig-race-outbox:a')).at, 3); assert.equal(a.state, 'wait');
  a.request = async () => ({}); await b.next(); assert.equal(a.state, 'ok');
});

test('Kontowechsel isoliert laufende Anfragen bei Erfolg und Fehler', async t => {
  const b = browser(t), a = b.account;
  for (const fail of [false, true]) {
    b.login('a'); a.queue();
    let finish;
    a.request = (path, method, body, user) => { assert.equal(user.uid, 'a'); return new Promise((ok, no) => { finish = () => fail ? no(Error()) : ok({}); }); };
    const sending = a.flush(); b.login('b'); b.snapshot({ v: 1, at: 10 }); a.queue();
    const before = b.values.get('gig-race-outbox:b'); finish(); await sending;
    assert.equal(b.values.get('gig-race-outbox:b'), before); assert.equal(a.profile.uid, 'b'); assert.equal(a.state, 'wait');
    assert.ok(b.values.has('gig-race-outbox:a'));
  }
});

test('Auch beim Zurückwechseln zum selben Konto bleibt die neue Sitzung geschützt', async t => {
  const b = browser(t), a = b.account; b.login('a'); a.queue();
  let finish; a.request = () => new Promise(ok => { finish = ok; });
  const sending = a.flush(); b.login('b'); b.login('a'); b.snapshot({ v: 1, at: 20 }); a.queue();
  finish({}); await sending;
  assert.equal(JSON.parse(b.values.get('gig-race-outbox:a')).at, 20);
});

test('Erneuertes Firebase-Nutzerobjekt desselben Kontos kann weiter speichern', async t => {
  const b = browser(t), a = b.account; b.login('a');
  const user = { uid: 'a', emailVerified: true };
  a.setUser(user); a.queue();
  let sent;
  a.request = async (path, method, body, captured) => { sent = captured; return {}; };
  await a.flush(); assert.equal(sent, user); assert.equal(a.state, 'ok');
});

test('Outbox einer früheren Sitzung wird verworfen, wenn die Cloud neuer ist', t => {
  const b = browser(t), a = b.account;
  b.values.set('gig-race-outbox:a', JSON.stringify({ v: 1, at: 2 }));
  a.setUser({ uid: 'a', emailVerified: true });
  a.adopt({ uid: 'a', username: 'A' }, { v: 1, at: 3 }, false);
  assert.equal(b.events.at(-1)[1].at, 3); assert.equal(b.values.has('gig-race-outbox:a'), false);
});

test('Anmeldung lädt Cloud oder neuere Outbox; first löst sofort queue aus', async t => {
  const b = browser(t), a = b.account;
  b.values.set('gig-race-outbox:a', JSON.stringify({ v: 1, at: 30 }));
  a.setUser({ uid: 'a', emailVerified: true });
  a.request = async path => path === '/me' ? { profile: { uid: 'a', username: 'A' } } : { race: { v: 1, at: 20 } };
  await a.refresh(); assert.equal(b.events.at(-1)[1].at, 30); assert.equal(b.events.at(-1)[2], false);
  a.setUser(null); assert.deepEqual(b.events.at(-1), [null, null, false]); assert.equal(b.values.has('gig-race-konto'), false);
  a.setUser({ uid: 'b', emailVerified: true });
  a.request = async path => path === '/me' ? { profile: { uid: 'b', username: 'B' } } : { race: null };
  await a.refresh(); assert.deepEqual(b.events.at(-1), [{ uid: 'b', username: 'B' }, null, true]);
  assert.ok(b.values.has('gig-race-outbox:b')); assert.equal(b.values.get('gig-race-konto'), '1');
});

test('Veraltete Cloud-Antwort wird nach Kontowechsel verworfen', async t => {
  const b = browser(t), a = b.account;
  a.setUser({ uid: 'a', emailVerified: true });
  let finish;
  a.request = async path => path === '/me' ? { profile: { uid: 'a', username: 'A' } } : new Promise(ok => { finish = ok; });
  const loading = a.refresh(); await Promise.resolve();
  b.login('b'); finish({ race: { v: 1, at: 100 } }); await loading;
  assert.equal(a.profile.uid, 'b'); assert.equal(b.events.at(-1)[0].uid, 'b');
});

test('Online holt Outbox nach; leave nutzt keepalive bis 64 KB', async t => {
  const b = browser(t), a = b.account; b.login('a'); a.queue();
  let calls = [];
  globalThis.fetch = async (url, options) => { calls.push(options); return response(); };
  await a.leave(); assert.equal(calls[0].keepalive, true); assert.equal(calls[0].headers.Authorization, 'Bearer token-a');
  b.snapshot({ v: 1, at: 2, name: 'ä'.repeat(31000) }); a.queue(); await a.leave();
  assert.equal(calls[1].keepalive, true);
  b.snapshot({ v: 1, at: 3 }); a.queue(); b.listeners.online();
  await new Promise(resolve => queueMicrotask(resolve)); await new Promise(resolve => queueMicrotask(resolve));
  assert.equal(calls.length, 3);
});

test('Fremde Profil- und Fehlermeldungen werden escaped; Formulare haben Labels', t => {
  const b = browser(t), a = b.account; b.login('<img src=x>'); a.mode = 'profile'; a.error = '<script>&"'; a.render();
  assert.ok(!a.dialog.innerHTML.includes('<img')); assert.ok(!a.dialog.innerHTML.includes('<script>')); assert.match(a.dialog.innerHTML, /&#60;/);
  a.mode = 'register'; a.render();
  assert.match(a.dialog.innerHTML, /<label/); assert.match(a.dialog.innerHTML, /autocomplete="new-password"/); assert.match(a.dialog.innerHTML, /autocomplete="email"/);
});

test('Gekürzte Seitenschluss-Sendung bleibt klein und behält die vollständige Outbox', async t => {
  const b = browser(t), a = b.account; b.login('a');
  const dev = {};
  for (let i = 0; i < 24; i++) dev[i.toString(36).padStart(10, '0')] = { all: { t: 120, n: 2 }, cars: Object.fromEntries(Array.from({ length: 32 }, (_, j) => ['auto' + j, { t: 1e10, km: 1e10 }])), days: {} };
  const data = { v: 1, at: 5, paints: { farbe: 'x'.repeat(65000) }, log: { dev, races: [] } };
  const before = JSON.stringify(data), cut = leavingSave(data);
  assert.ok(Buffer.byteLength(JSON.stringify({ race: cut })) <= 64000);
  assert.equal(JSON.stringify(data), before);
  b.snapshot(data); a.queue();
  let sent;
  a.request = async (path, method, body, user, leaving) => { sent = body; assert.equal(leaving, true); };
  await a.leave();
  assert.ok(Buffer.byteLength(JSON.stringify(sent)) <= 64000);
  assert.deepEqual(a.session.pending, data);
  assert.ok(b.values.has('gig-race-outbox:a'));
});

test('Gleiche Konto-Outbox vereinigt Gerätezähler auch mit neuerer Cloud', t => {
  const b = browser(t), a = b.account;
  b.values.set('gig-race-outbox:a', JSON.stringify({ v: 1, at: 2, log: { dev: { abcdefghij: { all: { n: 5 } } } } }));
  a.setUser({ uid: 'a', emailVerified: true });
  a.adopt({ uid: 'a', username: 'A' }, { v: 1, at: 3, log: { dev: { '0123456789': { all: { n: 7 } } } } });
  const saved = b.events.at(-1)[1];
  assert.equal(saved.log.dev.abcdefghij.all.n, 5);
  assert.equal(saved.log.dev['0123456789'].all.n, 7);
});
