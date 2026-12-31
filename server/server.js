// Chemboard-Community-Server. Keine Abhängigkeiten, läuft mit Node 18+ oder direkt in der App.
// Start:  ADMIN_TOKEN=geheim PORT=8080 node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const MAX = 4 * 1024 * 1024, REPORTS_HIDE = 3, UPLOADS_PER_HOUR = 20, MAX_SOUNDS = 5000;
const CATS = ['Reaktion', 'Comedy', 'Alarm', 'Game', 'Sci-Fi', 'Labor', 'Natur', 'Horror', 'Musik', 'Alltag', 'Eigene'];
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', webm: 'audio/webm' };

function sniff(b) {
  const s = (a, e) => b.toString('latin1', a, e);
  if (b.length < 16) return null;
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'wav';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(4, 8) === 'ftyp') return 'm4a';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  return null;
}
const same = (a, b) => { const h = x => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);

function createServer({ dir, adminToken, moderation = true, trustProxy = false }) {
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  const dbFile = path.join(dir, 'sounds.json');
  let db = fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : { sounds: [] };
  const save = () => { fs.writeFileSync(dbFile + '.tmp', JSON.stringify(db)); fs.renameSync(dbFile + '.tmp', dbFile); };
  const file = s => path.join(dir, 'files', s.id + '.' + s.ext);
  const uploads = new Map();
  const view = (s, me, admin) => ({ id: s.id, name: s.name, cat: s.cat, by: s.by, dur: s.dur, ext: s.ext, size: s.size, at: s.at, likes: s.likes.length, liked: s.likes.includes(me), gets: s.gets, status: s.status, ...(admin ? { reports: s.reports.length } : {}) });

  return http.createServer((req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(body)); };
    const fail = (code, error) => send(code, { error });
    let url; try { url = new URL(req.url, 'http://x'); } catch { return fail(400, 'Ungültige Adresse'); }
    const ip = (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
    const me = clean(req.headers['x-client'], 64), admin = !!adminToken && !!req.headers['x-admin'] && same(req.headers['x-admin'], adminToken);
    const m = url.pathname.match(/^\/api\/sounds(?:\/([a-f0-9]{16})(?:\/(audio|like|report|approve))?)?$/);
    if (url.pathname === '/' || url.pathname === '/api') return send(200, { app: 'chemboard', sounds: db.sounds.filter(s => s.status === 'ok').length, moderation, admin });
    if (!m) return fail(404, 'Nicht gefunden');
    const [, id, act] = m;

    if (!id && req.method === 'GET') {
      const q = (url.searchParams.get('q') || '').toLowerCase(), cat = url.searchParams.get('cat'), sort = url.searchParams.get('sort'), page = Math.max(0, parseInt(url.searchParams.get('page')) || 0);
      const pending = url.searchParams.get('pending') === '1'; if (pending && !admin) return fail(403, 'Nur für Moderatoren');
      const l = db.sounds.filter(s => (pending ? s.status !== 'ok' : s.status === 'ok') && (!q || (s.name + ' ' + s.by).toLowerCase().includes(q)) && (!cat || s.cat === cat));
      l.sort(sort === 'top' ? (a, b) => b.likes.length * 3 + b.gets - a.likes.length * 3 - a.gets || b.at - a.at : (a, b) => b.at - a.at);
      return send(200, { total: l.length, sounds: l.slice(page * 60, page * 60 + 60).map(s => view(s, me, admin)) });
    }

    if (!id && req.method === 'POST') {
      const now = Date.now(), rec = (uploads.get(ip) || []).filter(t => now - t < 36e5);
      if (rec.length >= UPLOADS_PER_HOUR) return fail(429, 'Zu viele Uploads. Versuch es in einer Stunde wieder.');
      if (db.sounds.length >= MAX_SOUNDS) return fail(507, 'Die Bibliothek dieses Servers ist voll.');
      if (+req.headers['content-length'] > MAX) { req.resume(); return fail(413, 'Die Datei ist größer als 4 MB.'); }
      const chunks = []; let size = 0, dead = false;
      req.on('data', c => { if (dead) return; if ((size += c.length) > MAX) { dead = true; chunks.length = 0; fail(413, 'Die Datei ist größer als 4 MB.'); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (dead) return;
        const buf = Buffer.concat(chunks), ext = sniff(buf);
        if (!ext) return fail(415, 'Das ist keine unterstützte Audiodatei (MP3, WAV, OGG, FLAC, M4A, WebM).');
        const name = clean(url.searchParams.get('name'), 40); if (!name) return fail(400, 'Der Sound braucht einen Namen.');
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        if (db.sounds.some(s => s.hash === hash)) return fail(409, 'Diesen Sound gibt es hier schon.');
        const cat = url.searchParams.get('cat'), key = crypto.randomBytes(18).toString('hex');
        const s = { id: crypto.randomBytes(8).toString('hex'), name, cat: CATS.includes(cat) ? cat : 'Eigene', by: clean(url.searchParams.get('by'), 24) || 'Anonym', dur: Math.min(600, Math.max(0, +url.searchParams.get('dur') || 0)), ext, size, hash, at: now, likes: [], reports: [], gets: 0, status: moderation && !admin ? 'wartet' : 'ok', key: crypto.createHash('sha256').update(key).digest('hex') };
        fs.writeFileSync(file(s), buf); db.sounds.push(s); save(); rec.push(now); uploads.set(ip, rec);
        send(201, { ...view(s, me), key });
      });
      return;
    }

    const s = db.sounds.find(x => x.id === id); if (!s) return fail(404, 'Diesen Sound gibt es nicht mehr.');
    const owner = req.headers['x-key'] && same(crypto.createHash('sha256').update(String(req.headers['x-key'])).digest('hex'), s.key);
    if (s.status !== 'ok' && !admin && !owner) return fail(404, 'Diesen Sound gibt es nicht mehr.');
    if (!act && req.method === 'GET') return send(200, view(s, me, admin));
    if (act === 'audio' && req.method === 'GET') {
      if (url.searchParams.get('get') === '1') { s.gets++; save(); }
      if (!fs.existsSync(file(s))) return fail(404, 'Die Datei fehlt auf dem Server.');
      res.writeHead(200, { 'content-type': TYPES[s.ext], 'content-length': s.size, 'x-content-type-options': 'nosniff', 'content-disposition': 'attachment' });
      return fs.createReadStream(file(s)).on('error', () => res.destroy()).pipe(res);
    }
    if (act === 'like' && req.method === 'POST') {
      if (!me) return fail(400, 'Kennung fehlt'); const i = s.likes.indexOf(me);
      i < 0 ? s.likes.push(me) : s.likes.splice(i, 1); save(); return send(200, view(s, me));
    }
    if (act === 'report' && req.method === 'POST') { // eine Meldung pro Anschluss, damit niemand allein Sounds ausblendet
      const who = crypto.createHash('sha256').update(id + ip).digest('hex').slice(0, 16);
      if (!s.reports.includes(who)) s.reports.push(who);
      if (s.reports.length >= REPORTS_HIDE) s.status = 'gemeldet'; save(); return send(200, { ok: true });
    }
    if (act === 'approve' && req.method === 'POST') { if (!admin) return fail(403, 'Nur für Moderatoren'); s.status = 'ok'; s.reports = []; save(); return send(200, view(s, me, true)); }
    if (!act && req.method === 'DELETE') {
      if (!admin && !owner) return fail(403, 'Nur wer den Sound hochgeladen hat, kann ihn löschen.');
      fs.rmSync(file(s), { force: true }); db.sounds = db.sounds.filter(x => x !== s); save(); return send(200, { ok: true });
    }
    fail(405, 'Nicht erlaubt');
  });
}
module.exports = { createServer };

if (require.main === module) {
  const token = process.env.ADMIN_TOKEN || crypto.randomBytes(12).toString('hex'), port = +process.env.PORT || 8080;
  createServer({ dir: process.env.DATA_DIR || path.join(__dirname, 'data'), adminToken: token, moderation: process.env.MODERATION !== 'off', trustProxy: process.env.TRUST_PROXY === '1' })
    .listen(port, () => { console.log(`Chemboard-Community läuft auf Port ${port}`); if (!process.env.ADMIN_TOKEN) console.log('Moderator-Schlüssel (nur für diesen Start):', token); });
}
