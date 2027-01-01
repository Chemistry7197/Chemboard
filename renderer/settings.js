// Einstellungen
import { VIRTUAL } from './audio.js';
import { chem, $, h, put, ok, guard, toast, ctl, field, toggle, pick, askName, views, redraw, emit } from './ui.js';
import { S, engine, save, all, lib } from './state.js';
import { D, find, devices, mic, levels, setupDialog, installCable, hasCable } from './devices.js';
import { P, presence } from './presence.js';
import { keyButton } from './keys.js';
import { apply } from './voice.js';
import { H, claim, isMod, resetCommunity, request } from './community.js';

const app = { version: '', autostart: false }; let loaded = false;
export const setHost = guard(async on => {
  S.set.host = on;
  try { H.host = ok(await chem.host({ on, open: S.set.hostOpen, token: S.admin })); } catch (e) { S.set.host = false; H.host = null; throw e; } finally { save(); resetCommunity(); redraw('settings'); }
});
const backup = guard(async () => { const r = ok(await chem.backup(JSON.stringify({ over: S.over, own: S.own, boards: S.boards, mixes: S.mixes, vkeys: S.vkeys, keys: S.set.keys }))); if (r) toast(`Gesichert: ${r}`); });
// Einspielen ergänzt nur, was fehlt. Vorhandenes bleibt, wie es ist.
const restore = guard(async () => {
  const d = ok(await chem.restore()); if (!d) return; let n = 0;
  for (const s of d.own.slice().reverse()) if (!S.own.some(o => o.id === s.id)) { S.own.unshift(s); n++; }
  S.over = { ...d.over, ...S.over }; S.vkeys = { ...d.vkeys, ...S.vkeys }; for (const [a, k] of Object.entries(d.keys)) S.set.keys[a] ??= k;
  for (const b of d.boards) { const x = S.boards.find(y => y.id === b.id); if (x) x.ids = [...new Set([...x.ids, ...b.ids])]; else S.boards.push(b); }
  for (const m of d.mixes) if (!S.mixes.some(x => x.id === m.id)) S.mixes.push(m);
  save(); emit('keys'); redraw('settings'); toast(n ? `${n} Sounds, dazu Boards, Tasten und Stimmen ergänzt` : 'Boards, Tasten und Stimmen ergänzt');
});

views.settings = () => {
  if (!loaded) { loaded = true; chem.appInfo().then(i => { Object.assign(app, ok(i)); redraw('settings'); }).catch(() => {}); }
  const s = S.set, top = $('#settings').scrollTop, hidden = Object.values(S.over).filter(o => o.hidden).length;
  const dev = (list, cur, on, first, label) => { const c = find(list, cur); return pick([['', first], ...list.filter(d => d.deviceId !== 'default').map(d => [d.deviceId, d.label])], c ? c.deviceId : '', v => { const d = list.find(x => x.deviceId === v); on(d ? { id: d.deviceId, label: d.label } : null); save(); }, label); };
  const key = (a, l) => field(l, keyButton(s.keys[a], v => { s.keys[a] = v; })), flag = (label, k, then, hint) => toggle(label, s[k], v => { s[k] = v; save(); then && then(v); }, hint);
  put($('#settings'), h('div', { class: 'cols' },
    h('section', { class: 'card' }, h('h2', {}, 'Geräte'),
      field('Dein Mikrofon', dev(D.ins, s.mic, d => { s.mic = d; mic(); }, 'Standardmikrofon', 'Dein Mikrofon')),
      field('Deine Kopfhörer', dev(D.outs, s.mon, d => { s.mon = d; devices(); }, 'Standardausgabe', 'Deine Kopfhörer')),
      field('Ausgang für die anderen', dev(D.outs, s.out, d => { s.out = { ...(d || { id: 'none', label: 'none' }), had: D.outs.some(x => VIRTUAL.test(x.label)) }; devices(); }, 'Keiner', 'Ausgang für die anderen'), 'Das virtuelle Mikrofon'),
      h('div', { class: 'row' }, h('button', { onclick: setupDialog }, 'Verbindung prüfen'), !hasCable() && h('button', { onclick: () => installCable() }, 'Virtuelles Mikrofon einrichten (Admin)'), h('button', { onclick: () => chem.help('sound') }, 'Windows-Toneinstellungen'))),
    h('section', { class: 'card' }, h('h2', {}, 'Mikrofon'),
      flag('Rauschen entfernen', 'noise', mic), flag('Automatisch aussteuern', 'auto', mic, 'Hilft, wenn dein Mikro sehr leise ist'),
      ctl('Stille sperren', -60, -20, 1, s.gate, v => v <= -60 ? 'aus' : v + ' dB', v => { s.gate = v; apply(); save(); }, -60),
      h('p', { class: 'muted note' }, 'Das Mikro öffnet erst ab dieser Lautstärke. Gut gegen Tastaturgeräusche.')),
    h('section', { class: 'card' }, h('h2', {}, 'Sounds'),
      flag('Alle gleich laut', 'even', levels, 'Gleicht leise und laute Dateien an'), flag('Immer nur ein Sound', 'single'), flag('Stimme bei Sounds absenken', 'duck', levels),
      field('Nochmal drücken', pick([['neu', 'Spielt von vorn'], ['stopp', 'Stoppt den Sound']], s.again, v => { s.again = v; save(); }, 'Nochmal drücken'))),
    h('section', { class: 'card' }, h('h2', {}, 'Tasten'), h('p', { class: 'muted note' }, 'Gelten überall, auch im Spiel. Sounds und Stimmen bekommen ihre Taste per Rechtsklick.'),
      key('stop', 'Sounds stoppen'), key('mute', 'Mikro an/aus'), key('voice', 'Stimmeffekt an/aus'), key('music', 'Musik an/aus'), key('pause', 'Sound-Tasten an/aus'),
      flag('Sound-Tasten pausieren', 'keysOff', null, 'Praktisch beim Chatten, wenn Buchstaben belegt sind')),
    h('section', { class: 'card', id: 'srv' }, h('h2', {}, 'Community'),
      field('Moderator', isMod() ? h('span', {}, 'Du bist Moderator') : h('button', { onclick: () => askName('Moderator werden', '', 'Einmal-Code', 'Einlösen', guard(async c => { await claim(c); resetCommunity(); redraw('settings'); toast('Du bist jetzt Moderator. Neue Uploads findest du unter „Zu prüfen“.'); })) }, 'Code einlösen')),
      field('Eigener Server', h('input', { type: 'text', value: s.server, placeholder: 'leer: Chemboard-Community', disabled: s.host, 'aria-label': 'Eigener Server', onchange: guard(async e => {
        s.server = e.target.value.trim().replace(/\/+$/, ''); save(); resetCommunity(); redraw('settings'); if (s.server) { await request('GET', ''); toast('Verbunden'); }
      }) })),
      toggle('Server auf diesem PC', s.host, setHost, 'Nur für dich und dein Netzwerk'),
      s.host && toggle('Für andere im Netzwerk öffnen', s.hostOpen, v => { s.hostOpen = v; setHost(true); }, 'Windows fragt eventuell nach einer Firewall-Freigabe'),
      s.host && s.hostOpen && H.host && h('p', { class: 'muted note copy' }, 'Adresse für andere: ' + (H.host.lan.join(' oder ') || 'kein Netzwerk gefunden'))),
    h('section', { class: 'card' }, h('h2', {}, 'App'),
      flag('Beim Schließen weiterlaufen', 'tray', v => chem.tray(v), 'Bleibt unten rechts neben der Uhr'),
      flag('In Discord anzeigen', 'discord', () => { presence(); redraw('settings'); }, !s.discord ? 'Zeigt nur grob, was du machst' : P.on ? 'Verbunden. Zeigt nur grob, was du machst' : 'Wartet auf die Discord-App'),
      toggle('Mit Windows starten', app.autostart, guard(async v => { app.autostart = v; ok(await chem.autostart(v)); })),
      field('Sicherung', h('div', { class: 'chips' }, h('button', { onclick: backup }, 'Speichern'), h('button', { onclick: restore }, 'Einspielen')), 'Eigene Sounds, Boards, Tasten, Stimmen'),
      h('div', { class: 'row' }, h('button', { onclick: () => chem.openFolder() }, 'Ordner mit eigenen Sounds'), hidden > 0 && h('button', { onclick: () => { for (const o of Object.values(S.over)) delete o.hidden; save(); redraw('settings'); toast('Alle Sounds sind wieder da'); } }, `${hidden} ausgeblendete zurückholen`)),
      h('p', { class: 'muted note' }, `Chemboard ${app.version}, ${all().length} Sounds, davon ${lib.builtin.length} mitgeliefert`))));
  $('#settings').scrollTop = top;
};
