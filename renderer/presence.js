// Was Discord anzeigt: nur grob, was du machst. Nie, welcher Sound, welche Stimme oder welches Lied.
import { chem, listen, redraw } from './ui.js';
import { S, engine } from './state.js';
import { M } from './music.js';

export const P = { on: false }; let sound = 0, last;
function now() {
  if (!S.set.discord) return null;
  if (Date.now() - sound < 60000) return 'Nutzt das Soundboard';
  if (M.now && !M.wait && S.set.musicOn) return 'Spielt Musik ab';
  if (S.voice.on) return 'Nutzt den Voice Changer';
  return 'Hat das Soundboard bereit';
}
export function presence() { const t = now(); if (t !== last) { last = t; chem.presence(t); } }
export function initPresence() {
  chem.onPresence(on => { P.on = on; redraw('settings'); });
  engine.addEventListener('change', () => { if ([...engine.playing.values()].some(h => h.duck)) sound = Date.now(); presence(); }); // nur Sounds, die andere hören
  listen('mixer', presence); setInterval(presence, 15000); presence();
}
