// Globale Tasten: gelten auch, wenn ein Spiel im Vordergrund ist
import { chem, h, ok, toast, dialog, closeBtn, field, listen } from './ui.js';
import { S, all, patch, save } from './state.js';

const NAMES = {
  CommandOrControl: 'Strg', Alt: 'Alt', Shift: 'Umschalt', numadd: 'Num +', numsub: 'Num −', nummult: 'Num ×', numdiv: 'Num ÷', numdec: 'Num ,',
  PageUp: 'Bild ↑', PageDown: 'Bild ↓', Insert: 'Einfg', Delete: 'Entf', Home: 'Pos1', End: 'Ende',
};
const NUMPAD = { NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec' };
const RAW = {
  Space: 'Leertaste', Enter: 'Enter', NumpadEnter: 'Num Enter', Tab: 'Tab', Escape: 'Esc', Backspace: 'Rücktaste', CapsLock: 'Feststelltaste', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  ControlLeft: 'Strg links', ControlRight: 'Strg rechts', ShiftLeft: 'Umschalt links', ShiftRight: 'Umschalt rechts', AltLeft: 'Alt links', AltRight: 'AltGr', MetaLeft: 'Windows links', MetaRight: 'Windows rechts',
  ContextMenu: 'Menü', PrintScreen: 'Druck', Pause: 'Pause', ScrollLock: 'Rollen', NumLock: 'Num', Backquote: '^', Equal: '´',
  MediaPlayPause: 'Wiedergabe', MediaTrackNext: 'Nächster Titel', MediaTrackPrevious: 'Voriger Titel', MediaStop: 'Medien-Stopp', AudioVolumeUp: 'Lauter', AudioVolumeDown: 'Leiser', AudioVolumeMute: 'Ton aus',
};
const raw = k => /^raw:(C?A?S?):(m?\d+):(.+)$/.exec(k);
const label = e => RAW[e.code] || (/^Digit/.test(e.code) ? e.code[5] : e.key && e.key.length === 1 ? e.key.toUpperCase() : e.code || 'Sondertaste');
// Gleiche Taste, auch wenn die Beschriftung anders erfasst wurde
const id = k => { const m = k && raw(k); return m ? `raw:${m[1]}:${m[2]}` : k; };
export const nice = a => raw(a) ? [...raw(a)[1]].map(c => ({ C: 'Strg+', A: 'Alt+', S: 'Umschalt+' })[c]).join('') + raw(a)[3] : a.split('+').map(p => NAMES[p] || p.replace(/^num(\d)$/, 'Num $1')).join('+');

// Tastendruck → Electron-Kürzel. null: geht nicht, false: braucht Strg oder Alt
export function accel(e) {
  const c = e.code; let k = null, free = true;
  if (/^F\d+$/.test(c)) k = c;
  else if (/^Numpad\d$/.test(c)) k = 'num' + c[6];
  else if (NUMPAD[c]) k = NUMPAD[c];
  else if (['PageUp', 'PageDown', 'Insert', 'Delete', 'Home', 'End'].includes(c)) k = c;
  else if (/^Key/.test(c)) { free = false; k = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : c[3]; }
  else if (/^Digit/.test(c)) { free = false; k = c[5]; }
  if (!k) return null;
  if (!free && !(e.ctrlKey || e.altKey)) return false;
  return [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}

// Wem gehört eine Taste gerade?
function owner(k) {
  const s = all().find(x => x.hotkey === k); if (s) return s.name;
  if (Object.values(S.set.keys).includes(k)) return 'eine Grundfunktion';
  const v = Object.entries(S.vkeys).find(([, x]) => x && id(x) === id(k)); return v ? 'eine Stimme' : null;
}
function release(k) {
  for (const s of all()) if (s.hotkey && id(s.hotkey) === id(k)) patch(s.id, { hotkey: null });
  for (const o of [S.set.keys, S.vkeys]) for (const [a, v] of Object.entries(o)) if (v && id(v) === id(k)) o[a] = null;
}
let learning = 0; export const binding = () => learning > 0;
export function keyButton(cur, on) {
  let wait = false, mod = null, busy = false;
  const b = h('button', { class: 'key', title: 'Klicken und Taste drücken. Nochmal klicken bricht ab.' }), x = h('button', { class: 'nokey', title: 'Taste entfernen', 'aria-label': 'Taste entfernen', onclick: () => set(null) }, '×');
  const evs = [['keydown', e => key(e)], ['keyup', e => up(e)], ['mousedown', e => mouse(e)], ['mouseup', e => { if (e.button > 2) e.preventDefault(); }]];
  const paint = () => { b.classList.toggle('wait', wait); b.textContent = wait ? 'Taste drücken …' : cur ? nice(cur) : 'Taste festlegen'; x.hidden = wait || !cur; };
  const end = () => { if (wait) learning--; wait = false; mod = null; for (const [n, f] of evs) removeEventListener(n, f, true); paint(); };
  const set = k => { const was = k && !(cur && id(k) === id(cur)) && owner(k); if (k) release(k); cur = k; end(); on(k); save(); applyKeys(); if (was) toast(`${nice(k)} gehörte vorher zu: ${was}`); };
  const learn = async (mods, name, code) => { // Nummer der Taste kommt vom Mithören, der Name von hier
    if (busy) return; busy = true;
    try { code ||= ok(await chem.lastKey()); } catch { code = null; } busy = false;
    if (!wait) return; if (!code) return toast('Diese Taste meldet Windows nicht. Nimm eine andere.', { bad: true });
    set(`raw:${mods}:${code}:${name}`);
  };
  const mods = e => (e.ctrlKey ? 'C' : '') + (e.altKey ? 'A' : '') + (e.shiftKey ? 'S' : '');
  const key = e => {
    e.preventDefault(); e.stopPropagation(); if (e.repeat) return;
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) { mod = e.code; return; }
    mod = null; const a = accel(e); if (a) set(a); else learn(mods(e), label(e));
  };
  const up = e => { e.preventDefault(); if (mod && mod === e.code || e.code === 'PrintScreen') learn('', label(e)); }; // Umschalt, Strg und Co. allein
  const mouse = e => { if (e.button === 0 || e.button === 2) return; e.preventDefault(); e.stopPropagation(); const n = e.button === 1 ? 3 : e.button + 1; learn(mods(e), n === 3 ? 'Mittlere Maustaste' : 'Maustaste ' + n, 'm' + n); };
  b.onclick = () => { if (wait) { end(); return applyKeys(); } wait = true; learning++; paint(); b.focus(); chem.learnKey(); for (const [n, f] of evs) addEventListener(n, f, true); };
  b.addEventListener('blur', () => { if (wait) { end(); applyKeys(); } });
  paint(); return h('span', { class: 'keys' }, b, x);
}
export function keyDialog(title, cur, on) {
  const b = keyButton(cur, on);
  dialog(h('h2', {}, title), field('Taste', b, 'Geht auch im Spiel'), h('p', { class: 'muted' }, 'Jede Taste geht, auch Buchstaben und die Seitentasten der Maus. Solche Tasten lösen auch aus, wenn du sie beim Schreiben drückst. F-Tasten, Nummernblock und Kombinationen mit Strg oder Alt gehören dagegen Chemboard allein.'), h('div', { class: 'row' }, closeBtn()));
  b.firstChild.focus(); b.firstChild.click();
}
export async function applyKeys() {
  const m = {};
  for (const s of all()) if (s.hotkey) m[s.hotkey] = 's:' + s.id;
  for (const [a, k] of Object.entries(S.set.keys)) if (k) m[k] = a;
  for (const [id, k] of Object.entries(S.vkeys)) if (k) m[k] = 'v:' + id;
  const bad = ok(await chem.hotkeys(m)) || [];
  if (bad.length) toast(`${bad.map(nice).join(', ')}: ${bad.some(raw) ? 'lässt sich gerade nicht nutzen' : 'schon von einem anderen Programm belegt'}`, { bad: true });
}
listen('keys', applyKeys);
