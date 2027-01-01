// Start und Zusammenspiel der Bereiche
import { chem, $, $$, go, toast, redraw, emit, nav, listen } from './ui.js';
import { S, engine, loadState, all, load, play, addOwn } from './state.js';
import { accel, applyKeys, binding } from './keys.js';
import { initBoard, importFiles } from './board.js';
import { apply, toggleVoice, voiceKey, endProbe } from './voice.js';
import { initWeb } from './web.js';
import { toggleMusic } from './music.js';
import { D, devices, mic, levels, route, setupDialog, cableWanted, cableMissing } from './devices.js';
import { toggleMute, meters } from './mixer.js';
import { setHost } from './settings.js';
import { initPresence } from './presence.js';

const ACTIONS = { stop: () => engine.stopAll(), mute: toggleMute, voice: toggleVoice, music: toggleMusic,
  pause: () => { S.set.keysOff = !S.set.keysOff; save(); redraw('settings'); toast(S.set.keysOff ? 'Tasten für Sounds und Stimmen sind aus' : 'Tasten für Sounds und Stimmen sind an'); } };
const typing = () => document.hasFocus() && document.activeElement.matches('input:not([type]),input[type=text],input[type=search],textarea');
chem.onRawkey(a => { if (!binding() && !typing()) hotkey(a); }); chem.onHotkey(a => hotkey(a));
function hotkey(a) { if (S.set.keysOff && /^[sv]:/.test(a)) return; if (a.startsWith('s:')) play(a.slice(2)); else if (a.startsWith('v:')) voiceKey(a.slice(2)); else if (ACTIONS[a]) ACTIONS[a](); }

const tabs = $$('nav button');
tabs.forEach((b, i) => {
  b.onclick = () => { if (nav.now === 'voice' && b.dataset.view !== 'voice') endProbe(); go(b.dataset.view); };
  b.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); n.click(); } };
});

// Dateien ins Fenster ziehen
let depth = 0; const isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (isFiles(e)) { depth++; $('#drop').hidden = false; } });
addEventListener('dragleave', e => { if (isFiles(e) && --depth <= 0) { depth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });

function frame() {
  requestAnimationFrame(frame); meters();
  for (const k of engine.playing.keys()) for (const t of $$(`.view.on .tile[data-id="${CSS.escape(k)}"]`)) t.querySelector('.fill').style.transform = `scaleX(${engine.progress(k)})`;
}
engine.addEventListener('change', () => { if (nav.now === 'community') $$('#community .tile').forEach(t => { const on = engine.playing.has(t.dataset.id); t.classList.toggle('live', on); if (!on) t.querySelector('.fill').style.transform = ''; }); });

const ready = (async () => {
  await loadState(); await engine.init(); initBoard(); initWeb();
  emit('mixer'); go('board'); frame();
  Object.assign(D, await engine.devices()); const wanted = await chem.cable.wanted() === true; if (wanted) cableWanted(); // vor allem anderen, damit nichts die Einrichtung aufhält
  await mic(); await devices(); levels(); apply();
  S.set.keysOff = false; await applyKeys(); chem.tray(S.set.tray); initPresence(); if (S.set.host) await setHost(true);
  for (const s of all().filter(s => s.hotkey || s.fav)) load(s).catch(() => {}); // sofort bereit, wenn die Taste kommt
  if (!wanted && !cableMissing() && !route() && !S.set.seen) setupDialog();
  return true;
})().catch(e => { console.error(e); toast('Chemboard konnte nicht starten: ' + e.message, { bad: true }); });

export { ready, engine, S, go, accel, play, addOwn, redraw, listen };
