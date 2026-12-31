// Spielt Discord nach und prüft Handschlag, Anzeige, Ping, Drosselung und Neuverbindung.
const net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
if (process.platform === 'win32') process.exit(0);
const dir = process.env.XDG_RUNTIME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'chem-rpc-')), { createPresence, pack } = require('../presence.js');
const wait = ms => new Promise(r => setTimeout(r, ms)), got = []; let peer;
const srv = net.createServer(s => { peer = s; s.on('error', () => {}); let b = Buffer.alloc(0); s.on('data', d => { b = Buffer.concat([b, d]); while (b.length >= 8 && b.length >= 8 + b.readUInt32LE(4)) { const op = b.readUInt32LE(0), n = b.readUInt32LE(4), m = JSON.parse(b.subarray(8, 8 + n)); b = b.subarray(8 + n); got.push([op, m]); if (op === 0) { const r = pack(1, { evt: 'READY' }); s.write(r.subarray(0, 5)); setTimeout(() => s.write(r.subarray(5)), 30); } } }); });
(async () => {
  await new Promise(r => srv.listen(path.join(dir, 'discord-ipc-1'), r)); const states = [], p = createPresence(x => states.push(x));
  p.set('Nutzt das Soundboard'); await wait(300);
  assert.deepEqual(got[0], [0, { v: 1, client_id: '1588267505804382331' }]); const a = got[1][1].args.activity;
  assert.equal(a.details, 'Nutzt das Soundboard'); assert(a.details.length >= 2 && a.buttons[0].label.length <= 32); assert.equal(got[1][1].args.pid, process.pid); assert(p.ready);
  peer.write(pack(3, { x: 1 })); p.set('Spielt Musik ab'); p.set('Nutzt den Voice Changer'); await wait(300); assert.deepEqual(got[2], [4, { x: 1 }]); assert.equal(got.length, 3, 'nicht gedrosselt');
  await wait(5000); assert.equal(got.length, 4); assert.equal(got[3][1].args.activity.details, 'Nutzt den Voice Changer');
  p.set(null); await wait(5200); assert.equal(got[4][1].args.activity, undefined); peer.destroy(); await wait(200); assert.deepEqual(states, [true, false]);
  p.close(); srv.close(); fs.rmSync(dir, { recursive: true }); console.log('Discord-Präsenz: alle Prüfungen bestanden');
})().catch(e => { console.error(e); process.exit(1); });
