// Discord-Präsenz über die lokale Schnittstelle der Discord-App. Braucht weder Anmeldung noch Token.
const net = require('net'), path = require('path'), crypto = require('crypto');
const APP = '1588267505804382331', REPO = 'https://github.com/Chemistry7197/Chemboard'; // öffentliche Anwendungs-ID
const HELLO = 0, FRAME = 1, CLOSE = 2, PING = 3, PONG = 4, RETRY = 20000, GAP = 5000;     // Discord erlaubt nur wenige Änderungen pro Minute

const pipe = i => process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', `discord-ipc-${i}`);
const pack = (op, data) => { const b = Buffer.from(JSON.stringify(data)), h = Buffer.alloc(8); h.writeUInt32LE(op, 0); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };

function createPresence(onState = () => {}) {
  const since = Date.now(); let sock = null, ready = false, text = null, sent = null, last = 0, timer = null, retry = null, trying = false;
  const state = on => { if (ready !== on) { ready = on; onState(on); } };
  const activity = () => text && { details: text, timestamps: { start: since }, assets: { large_image: 'https://raw.githubusercontent.com/Chemistry7197/Chemboard/main/assets/icon.png', large_text: 'Chemboard' }, buttons: [{ label: 'Chemboard ansehen', url: REPO }] };

  function push() {
    clearTimeout(timer); timer = null; if (!ready || text === sent) return;
    const wait = last + GAP - Date.now(); if (wait > 0) { timer = setTimeout(push, wait); return; }
    last = Date.now(); sent = text;
    sock.write(pack(FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: activity() || undefined }, nonce: crypto.randomUUID() }));
  }
  function lost() { if (sock) { sock.removeAllListeners(); sock.on('error', () => {}); sock.destroy(); } sock = null; sent = null; clearTimeout(timer); timer = null; state(false); again(); }
  function again() { clearTimeout(retry); if (text) retry = setTimeout(connect, RETRY); }
  function connect() {
    if (sock || trying || !text) return; trying = true; clearTimeout(retry);
    const next = i => {
      if (i > 9) { trying = false; return again(); }                 // Discord ist nicht offen, später nochmal
      const s = net.connect(pipe(i)); s.once('error', () => { s.destroy(); next(i + 1); });
      s.once('connect', () => {
        trying = false; sock = s; s.removeAllListeners('error'); s.on('error', lost); s.on('close', lost); let buf = Buffer.alloc(0);
        s.on('data', d => {
          buf = Buffer.concat([buf, d]);
          while (sock === s && buf.length >= 8) {
            const op = buf.readUInt32LE(0), n = buf.readUInt32LE(4); if (n > 1e6) return lost(); if (buf.length < 8 + n) return;
            let m = {}; try { m = JSON.parse(buf.subarray(8, 8 + n)); } catch {} buf = buf.subarray(8 + n);
            if (op === PING) s.write(pack(PONG, m)); else if (op === CLOSE) return lost(); else if (m.evt === 'READY') { state(true); push(); }
          }
        });
        s.write(pack(HELLO, { v: 1, client_id: APP }));
      });
    };
    next(0);
  }
  return {
    set(t) { text = t || null; if (sock) push(); else connect(); if (!text) clearTimeout(retry); },
    get ready() { return ready; },
    close() { text = null; clearTimeout(retry); clearTimeout(timer); if (sock) { const s = sock; sock = null; s.removeAllListeners(); s.on('error', () => {}); s.end(); } ready = false; },
  };
}
module.exports = { createPresence, pack };
