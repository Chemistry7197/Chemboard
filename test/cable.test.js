const { install, wanted } = require('../cable.js'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const zip = Buffer.alloc(2e5); zip.writeUInt32BE(0x504b0304);
const res = (ok, b = zip) => ({ ok, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) });
const go = (code, get = async () => res(true)) => { let dir; return install({ platform: 'win32', get, run: async e => { dir = path.dirname(e.CHEM_ZIP); assert.equal(fs.statSync(e.CHEM_ZIP).size, zip.length); return code; } }).finally(() => { if (dir) assert(!fs.existsSync(dir)); }); };
(async () => {
  assert.deepEqual(await go(0), { restart: false }); assert.deepEqual(await go(10), { restart: true });
  await assert.rejects(go(20), /Signatur/); await assert.rejects(go(21), /abgelehnt/); await assert.rejects(go(22), /nicht/); await assert.rejects(go(1), /nicht/);
  const st = []; await install({ platform: 'win32', get: async () => res(true), show: true, step: x => st.push(x), run: async (e, line) => { assert.equal(e.CHEM_SHOW, '1'); line('schritt:pruefen'); line('schritt:erlaubnis'); return 0; } }); assert.equal(st.join(), 'laden,pruefen,erlaubnis');
  await assert.rejects(install({ platform: 'win32', get: async () => res(true), run: async (e, line) => { line('fehler:Zugriff verweigert'); return 23; } }), /Zugriff verweigert, Code 23/);
  const urls = []; await go(0, async u => { urls.push(u); return res(urls.length > 1); }); assert.equal(urls.length, 2); assert(urls.every(u => u.startsWith('https://download.vb-audio.com/')));
  await assert.rejects(go(0, async () => { throw new Error('x'); }), /herunterladen/); await assert.rejects(go(0, async () => res(true, Buffer.alloc(2e5))), /herunterladen/);
  await assert.rejects(install({ platform: 'linux' }), /Windows/);
  let free; const first = install({ platform: 'win32', get: async () => res(true), run: () => new Promise(r => { free = r; }) }); await assert.rejects(go(0), /läuft schon/); while (!free) await new Promise(r => setTimeout(r, 5)); free(0); await first;
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w-')); assert.equal(wanted(d), false); fs.writeFileSync(path.join(d, 'mikrofon-einrichten.txt'), ''); assert.equal(wanted(d), true); assert.equal(wanted(d), false);
  console.log('Virtuelles Mikrofon: alle Prüfungen bestanden');
})().catch(e => { console.error(e); process.exit(1); });
