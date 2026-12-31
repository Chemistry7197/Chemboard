const { createServer } = require('../server/server.js'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chem-')), srv = createServer({ dir, adminToken: 'geheim' });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, p, { body, ...h } = {}) => { const r = await fetch(base + p, { method, body, headers: { 'x-client': 'a', ...h } }); return [r.status, r.headers.get('content-type').includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())]; };
  const ogg = fs.readFileSync(path.join(__dirname, '../assets/sounds/s001.ogg')), adm = { 'x-admin': 'geheim' };
  let [c, s] = await call('POST', '/sounds?name=<b>Test&cat=Game&by=Mia', { body: ogg }); assert.equal(c, 201); assert.equal(s.status, 'wartet'); assert.equal(s.name, 'bTest'); assert(s.key);
  assert.equal((await call('GET', '/sounds'))[1].total, 0);
  assert.equal((await call('GET', `/sounds/${s.id}/audio`))[0], 404);
  assert.equal((await call('GET', `/sounds/${s.id}`))[0], 404); assert.equal((await call('GET', `/sounds/${s.id}`, { 'x-key': s.key }))[1].status, 'wartet');
  assert.equal((await call('GET', '/sounds?pending=1'))[0], 403);
  assert.equal((await call('POST', `/sounds/${s.id}/approve`, { 'x-admin': 'falsch' }))[0], 404);
  assert.equal((await call('POST', `/sounds/${s.id}/approve`, adm))[0], 200);
  assert.equal((await call('GET', '/sounds?q=mia&sort=top'))[1].total, 1);
  assert(ogg.equals((await call('GET', `/sounds/${s.id}/audio`))[1]));
  assert.equal((await call('POST', `/sounds/${s.id}/like`))[1].likes, 1); assert.equal((await call('POST', `/sounds/${s.id}/like`))[1].likes, 0);
  assert.equal((await call('POST', '/sounds?name=x', { body: ogg }))[0], 409);
  assert.equal((await call('POST', '/sounds?name=x', { body: Buffer.from('MZ kein Audio, sondern Programm') }))[0], 415);
  assert.equal((await call('POST', '/sounds?name=x', { body: Buffer.alloc(5e6) }))[0], 413);
  for (let i = 0; i < 4; i++) await call('POST', `/sounds/${s.id}/report`); assert.equal((await call('GET', '/sounds'))[1].total, 1); // gleicher Anschluss zählt einmal
  assert.equal((await call('GET', '/../../etc/passwd'))[0], 404);
  assert.equal((await call('DELETE', `/sounds/${s.id}`, { 'x-key': 'falsch' }))[0], 403);
  assert.equal((await call('DELETE', `/sounds/${s.id}`, { 'x-key': s.key }))[0], 200); assert.equal(fs.readdirSync(path.join(dir, 'files')).length, 0);
  srv.close(); srv.closeAllConnections(); fs.rmSync(dir, { recursive: true }); console.log('Community-Server: alle Prüfungen bestanden');
})().catch(e => { console.error(e); process.exit(1); });
