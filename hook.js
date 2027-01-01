// Tasten, die Chemboard nur mithört: Sie funktionieren in Spielen und beim Tippen ganz normal weiter.
// Gedrückte Tasten werden nur mit deinen Belegungen verglichen, nie gespeichert oder verschickt.
// Ohne solche Belegung läuft hier nichts mit.
const KEY = /^raw:(C?A?S?):(m?\d{1,5}):(.{1,30})$/, parse = k => { const m = KEY.exec(k); return m && { mods: m[1], code: m[2], label: m[3] }; };
const MODS = new Set(['29', '3613', '56', '3640', '42', '54', '3675', '3676']);

function createHook(fire, load = () => require('uiohook-napi').uIOhook) {
  let lib, running = false, binds = [], accels = new Set(), learning = false, last = null; const held = new Map();
  const down = (code, e) => {
    const now = Date.now(), old = held.get(code); held.set(code, now);
    if (old && now - old < 1000) return; // Taste wird gehalten
    if (learning) { last = code; return; }
    const mods = MODS.has(code) ? '' : (e.ctrlKey ? 'C' : '') + (e.altKey ? 'A' : '') + (e.shiftKey ? 'S' : '');
    const same = binds.filter(b => b.code === code); let hit = same.filter(b => b.mods === mods);
    // Umschalt oder Strg sind im Spiel oft ohnehin gedrückt (Rennen, Ducken): Die Belegung ohne Zusatztaste gilt dann auch
    if (!hit.length) hit = same.filter(b => !b.mods && !accels.has([e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', b.label].filter(Boolean).join('+')));
    for (const b of hit) fire(b.id);
  };
  const run = () => {
    const need = learning || binds.length > 0; if (need === running) return true;
    try {
      if (!lib) {
        lib = load();
        lib.on('keydown', e => down(String(e.keycode), e)); lib.on('keyup', e => held.delete(String(e.keycode)));
        lib.on('mousedown', e => { if (e.button > 2) down('m' + e.button, e); }); lib.on('mouseup', e => held.delete('m' + e.button));
      }
      if (need) lib.start(); else lib.stop(); running = need; held.clear(); return true;
    } catch (e) { console.warn('Tasten mithören:', e.message); return false; }
  };
  return {
    set(map, others) { learning = false; binds = Object.entries(map).map(([k, id]) => ({ ...parse(k), id })).filter(b => b.code); accels = new Set(others); return run(); },
    learn() { learning = true; last = null; return run(); },
    async last() { for (let i = 0; i < 20 && !last; i++) await new Promise(r => setTimeout(r, 15)); await new Promise(r => setTimeout(r, 15)); return last; },
    close() { learning = false; binds = []; run(); },
  };
}
module.exports = { createHook, parse };
