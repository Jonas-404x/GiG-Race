'use strict';
/* Reicht Kontoanfragen an den Server von GiG Games weiter. Dort liegen Konten und Spielstände, hier nur eine feste Pfadliste. */
const PATHS = new Map([
  ['GET /config', '/api/config'], ['GET /me', '/api/me'],
  ['GET /username', '/api/username'], ['GET /race', '/api/race'],
  ['POST /register/start', '/api/register/start'], ['POST /register', '/api/register'],
  ['POST /race', '/api/race']
]);
const limits = new Map(), MAX = 160 * 1024;
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], done = false;
    const fail = (status, message) => {
      if (done) return;
      done = true; chunks = []; reject(Object.assign(Error(message), { status }));
    };
    if (Number(req.headers['content-length']) > MAX) fail(413, 'Die Kontodaten sind zu groß.');
    req.on('data', chunk => {
      if (done) return;
      size += Buffer.byteLength(chunk);
      if (size > MAX) return fail(413, 'Die Kontodaten sind zu groß.');
      chunks.push(Buffer.from(chunk));
    });
    req.on('end', () => {
      if (done) return;
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return fail(400, 'Bitte ein JSON-Objekt senden.');
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
        done = true; resolve(value);
      } catch { fail(400, 'Bitte ein gültiges JSON-Objekt senden.'); }
    });
    req.on('error', () => fail(400, 'Anfrage konnte nicht gelesen werden.'));
    req.on('aborted', () => fail(400, 'Anfrage wurde abgebrochen.'));
  });
}
// Die Übernahme ist synchron; der nackte HTTP-Server kann direkt auf true prüfen.
function handleAccount(req, res, { base = process.env.GIG_ACCOUNT_URL || 'https://gig-games.onrender.com', fetcher = globalThis.fetch } = {}) {
  const raw = (req.url || '').split('?')[0];
  if (!raw.startsWith('/api/account/')) return false;
  const fail = (status, error) => send(res, status, { ok: false, error });
  const now = Date.now();
  const ip = process.env.RENDER && typeof req.headers['x-forwarded-for'] === 'string'
    ? req.headers['x-forwarded-for'].split(',').at(-1).trim() || req.socket.remoteAddress : req.socket.remoteAddress;
  for (const [key, value] of limits) if (now - value.at >= 60000) limits.delete(key);
  let bucket = limits.get(ip);
  if (!bucket) limits.set(ip, bucket = { at: now, n: 0 });
  if (++bucket.n > 60) { fail(429, 'Zu viele Kontoanfragen. Bitte später erneut versuchen.'); return true; }
  const path = PATHS.get(req.method + ' ' + raw.slice('/api/account'.length));
  if (!path) { fail(404, 'Nicht gefunden.'); return true; }
  if (req.method === 'POST' && req.headers.origin) {
    try {
      const origin = new URL(req.headers.origin);
      if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== req.headers.host) throw Error();
    } catch { fail(403, 'Ungültiger Ursprung.'); return true; }
  }
  const token = req.headers.authorization;
  if ((token !== undefined || !['/api/config', '/api/username'].includes(path)) &&
      (typeof token !== 'string' || !/^Bearer [^\s]{1,8000}$/.test(token))) {
    fail(401, 'Bitte anmelden.'); return true;
  }
  (async () => {
    try {
      const origin = new URL(base);
      if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))) throw Error();
      const url = new URL(path, origin);
      if (path === '/api/username') url.searchParams.set('name', new URL(req.url, 'http://localhost').searchParams.get('name')?.slice(0, 40) || '');
      const data = req.method === 'POST' ? await body(req) : undefined;
      const response = await fetcher(url, {
        method: req.method, headers: { ...(token ? { Authorization: token } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
        body: data === undefined ? undefined : JSON.stringify(data), redirect: 'error', signal: AbortSignal.timeout(25000)
      });
      const result = await response.json();
      send(res, response.status, path === '/api/config' ? { enabled: result.enabled, firebase: result.firebase } : result);
    } catch (e) { fail(e.status || 503, e.status ? e.message : 'GiG-Kontodienst gerade nicht erreichbar. Bitte erneut versuchen.'); }
  })();
  return true;
}
module.exports = { handleAccount };
