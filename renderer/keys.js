// Globale Tasten: gelten auch, wenn ein Spiel im Vordergrund ist
import { chem, h, ok, toast, dialog, closeBtn, field, listen } from './ui.js';
import { S, all, patch, save } from './state.js';

const NAMES = {
  CommandOrControl: 'Strg', Alt: 'Alt', Shift: 'Umschalt', numadd: 'Num +', numsub: 'Num −', nummult: 'Num ×', numdiv: 'Num ÷', numdec: 'Num ,',
  PageUp: 'Bild ↑', PageDown: 'Bild ↓', Insert: 'Einfg', Delete: 'Entf', Home: 'Pos1', End: 'Ende',
};
const NUMPAD = { NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec' };
export const nice = a => a.split('+').map(p => NAMES[p] || p.replace(/^num(\d)$/, 'Num $1')).join('+');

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
  const v = Object.entries(S.vkeys).find(([, x]) => x === k); return v ? 'eine Stimme' : null;
}
function release(k) {
  for (const s of all()) if (s.hotkey === k) patch(s.id, { hotkey: null });
  for (const o of [S.set.keys, S.vkeys]) for (const [a, v] of Object.entries(o)) if (v === k) o[a] = null;
}
export function keyButton(cur, on) {
  let wait = false;
  const b = h('button', { class: 'key', title: 'Klicken und Taste drücken. Esc bricht ab, Rücktaste entfernt.' });
  const paint = () => { b.classList.toggle('wait', wait); b.textContent = wait ? 'Taste drücken …' : cur ? nice(cur) : 'Taste festlegen'; };
  const end = () => { wait = false; removeEventListener('keydown', key, true); paint(); };
  const set = k => { const was = k && k !== cur && owner(k); if (k) release(k); cur = k; end(); on(k); save(); applyKeys(); if (was) toast(`${nice(k)} gehörte vorher zu: ${was}`); };
  const key = e => {
    e.preventDefault(); e.stopPropagation();
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return;
    if (e.key === 'Escape') { end(); return applyKeys(); }
    if (e.key === 'Backspace') return set(null);
    const a = accel(e);
    if (a === false) return toast('Buchstaben und Zahlen brauchen Strg oder Alt dazu, sonst fehlen sie dir beim Tippen.', { bad: true });
    if (!a) return toast('Diese Taste geht nicht. Nimm F-Tasten, Nummernblock oder Strg/Alt + Taste.', { bad: true });
    set(a);
  };
  b.onclick = () => { if (wait) return; wait = true; paint(); chem.hotkeys({}); addEventListener('keydown', key, true); };
  b.addEventListener('blur', () => { if (wait) { end(); applyKeys(); } });
  paint(); return b;
}
export function keyDialog(title, cur, on) {
  const b = keyButton(cur, on);
  dialog(h('h2', {}, title), field('Taste', b, 'Geht auch im Spiel'), h('p', { class: 'muted' }, 'F-Tasten und Nummernblock gehen allein, Buchstaben und Zahlen mit Strg oder Alt. Rücktaste entfernt die Taste.'), h('div', { class: 'row' }, closeBtn()));
  b.focus(); b.click();
}
export async function applyKeys() {
  const m = {};
  for (const s of all()) if (s.hotkey) m[s.hotkey] = 's:' + s.id;
  for (const [a, k] of Object.entries(S.set.keys)) if (k) m[k] = a;
  for (const [id, k] of Object.entries(S.vkeys)) if (k) m[k] = 'v:' + id;
  const bad = ok(await chem.hotkeys(m)) || [];
  if (bad.length) toast(`${bad.map(nice).join(', ')}: schon von einem anderen Programm belegt`, { bad: true });
}
listen('keys', applyKeys);
