// Stimmen: Vorlagen, eigene Mischungen, Stimmprobe
import { VOICE0 } from './audio.js';
import { chem, $, $$, h, put, guard, toast, ctl, askName, menu, views, redraw, emit } from './ui.js';
import { S, engine, save } from './state.js';
import { D, levels } from './devices.js';
import { nice, keyDialog, applyKeys } from './keys.js';
import { tile } from './board.js';

const PRESETS = [
  ['Normal', 'Alltag', {}], ['Tief', 'Alltag', { pitch: -4, formant: -2 }], ['Hoch', 'Alltag', { pitch: 4, formant: 2 }],
  ['Weiblicher', 'Alltag', { pitch: 7, formant: 2.5 }], ['Männlicher', 'Alltag', { pitch: -7, formant: -2.5 }],
  ['Helium', 'Comedy', { pitch: 9, formant: 6 }], ['Maus', 'Comedy', { pitch: 14, formant: 9 }], ['Baby', 'Comedy', { pitch: 11, formant: 5, vibrato: .3, vibRate: 5 }],
  ['Kobold', 'Comedy', { pitch: 5, formant: 7.5, drive: .12 }], ['Riese', 'Comedy', { pitch: -8, formant: -6, reverb: .12 }],
  ['Beschwipst', 'Comedy', { pitch: -1, vibrato: 2.2, vibRate: .9 }], ['Meckerziege', 'Comedy', { pitch: 3, vibrato: 1.6, vibRate: 8 }],
  ['Roboter', 'Sci-Fi', { robot: 105, crush: .12 }], ['Roboter-Chor', 'Sci-Fi', { robot: 140, chorus: .9, reverb: .2 }],
  ['Cyborg', 'Sci-Fi', { pitch: -3, ring: .45, ringHz: 55, chorus: .3 }], ['Alien', 'Sci-Fi', { pitch: 5, formant: -3, ring: .6, ringHz: 180, chorus: .5 }], ['8-Bit', 'Game', { crush: .75 }],
  ['Funkgerät', 'Alarm', { low: 500, high: 2800, drive: .55, crush: .1 }], ['Telefon', 'Alarm', { low: 400, high: 3200, drive: .12 }],
  ['Megafon', 'Alarm', { low: 450, high: 4500, drive: .85, echo: .16, echoTime: .12 }], ['Stadionsprecher', 'Alarm', { pitch: -1, low: 180, echo: .34, echoTime: .42, reverb: .4, room: 3 }],
  ['Höhle', 'Natur', { echo: .45, echoTime: .34, reverb: .35, room: 2.5 }], ['Kathedrale', 'Natur', { reverb: .7, room: 4 }],
  ['Unter Wasser', 'Natur', { pitch: -1, high: 520, chorus: .8, vibrato: .4, vibRate: 3 }],
  ['Dämon', 'Horror', { pitch: -9, formant: -4, drive: .25, chorus: .5, reverb: .25, room: 2.5 }], ['Zombie', 'Horror', { pitch: -5, formant: -3, drive: .35, whisper: .25, vibrato: 1.4, vibRate: 3 }],
  ['Geist', 'Horror', { pitch: 3, whisper: .45, reverb: .7, room: 3.5, vibrato: .6, vibRate: 4 }], ['Flüstern', 'Horror', { whisper: 1, low: 200 }],
  ['Autotune', 'Musik', { tune: 1, chorus: .2, reverb: .15 }], ['Chor', 'Musik', { chorus: 1, reverb: .3, room: 2 }],
].map(([name, cat, p]) => ({ id: 'p:' + name, name, cat, p }));

const signed = v => (v > 0 ? '+' : '') + String(v).replace('.', ','), hz = v => v >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + ' kHz' : v + ' Hz';
const RECIPE = [
  ['Ton', ['pitch', 'Tonhöhe', -14, 14, .5, signed], ['formant', 'Klangfarbe', -9, 9, .5, signed], ['tune', 'Autotune', 0, 1, .05], ['robot', 'Monoton', 0, 220, 5, v => v ? v + ' Hz' : 'aus'],
    ['vibrato', 'Vibrato', 0, 3, .1, v => v ? v.toFixed(1).replace('.', ',') : 'aus'], ['vibRate', 'Vibratotempo', .5, 10, .5, v => String(v).replace('.', ',') + ' Hz']],
  ['Charakter', ['whisper', 'Flüstern', 0, 1, .05], ['ring', 'Metall', 0, 1, .05], ['drive', 'Verzerrung', 0, 1, .05], ['crush', 'Bitcrush', 0, 1, .05], ['chorus', 'Chor', 0, 1, .05]],
  ['Raum', ['reverb', 'Hall', 0, 1, .05], ['room', 'Raumgröße', .5, 4, .5, v => String(v).replace('.', ',') + ' s'], ['echo', 'Echo', 0, .8, .02], ['echoTime', 'Echo-Abstand', .08, .8, .02, v => Math.round(v * 1000) + ' ms']],
  ['Filter', ['low', 'Bass weg', 20, 1000, 10, v => v <= 20 ? 'aus' : hz(v)], ['high', 'Höhen weg', 400, 20000, 100, v => v >= 20000 ? 'aus' : hz(v)]],
];

const byId = id => [...PRESETS, ...S.mixes].find(m => m.id === id);
export const apply = () => engine.setVoice(S.voice.p, S.voice.on, S.set.gate, S.set.clear);
export function voiceChanged() { apply(); save(); emit('mixer'); redraw('voice'); }
export const toggleVoice = () => { S.voice.on = !S.voice.on; voiceChanged(); };
function choose(m) { S.voice = { id: m.id, p: { ...m.p }, on: m.id !== 'p:Normal' }; voiceChanged(); }
// Taste einer Stimme: einmal drücken schaltet sie ein, nochmal drücken wieder auf normal
export function voiceKey(id) { const m = byId(id); if (m) choose(S.voice.on && S.voice.id === id ? PRESETS[0] : m); }

function voiceMenu(e, m) {
  e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(), k = S.vkeys[m.id], own = m.id.startsWith('m:');
  menu(e.clientX || r.left, e.clientY || r.bottom, [
    { label: k ? 'Taste ändern' : 'Taste festlegen', key: k && nice(k), fn: () => keyDialog(m.name, k, x => { S.vkeys[m.id] = x; redraw('voice'); }) },
    own && { label: 'Umbenennen', fn: () => askName('Stimme umbenennen', m.name, 'Name', 'Umbenennen', n => { m.name = n; save(); redraw('voice'); }) },
    own && { label: 'Mit aktueller Mischung ersetzen', fn: () => { m.p = { ...S.voice.p }; S.voice.id = m.id; S.voice.on = true; voiceChanged(); toast(`„${m.name}“ aktualisiert`); } },
    own && null, own && { label: 'Löschen', danger: true, fn: () => { S.mixes = S.mixes.filter(x => x !== m); delete S.vkeys[m.id]; save(); applyKeys(); redraw('voice'); } },
  ].filter((x, i) => x !== false && !(x === null && !own)));
}

/* Stimmprobe: Satz aufnehmen, in Schleife hören und dabei Stimmen durchprobieren */
const P = { state: '', left: 0 }; let timer;
const probe = guard(async () => {
  if (!engine.src) throw new Error(D.micError || 'Es ist kein Mikrofon aktiv.');
  engine.stopProbe(); const end = engine.record(false); P.state = 'rec'; P.left = 4; redraw('voice');
  timer = setInterval(() => { P.left--; if (P.left > 0) return redraw('voice'); clearInterval(timer); finish(end); }, 1000);
});
const finish = guard(async end => { try { await engine.setProbe(await end()); engine.playProbe(); P.state = 'play'; } catch (e) { P.state = ''; throw new Error('Die Probe hat nicht geklappt. Versuch es nochmal.'); } finally { redraw('voice'); } });
export const endProbe = () => { if (P.state === 'play') { engine.stopProbe(); P.state = 'stop'; redraw('voice'); } };

views.voice = () => {
  const V = S.voice, cur = byId(V.id), top = $('#voice').scrollTop, active = m => m.id === 'p:Normal' ? !V.on : V.on && V.id === m.id;
  const cell = m => h('div', { class: 'cell', oncontextmenu: e => voiceMenu(e, m) }, tile({ cat: 'Eigene', ...m, hotkey: S.vkeys[m.id] }, () => choose(m), active(m)), h('button', { class: 'edit', 'aria-label': `Menü für ${m.name}`, onclick: e => voiceMenu(e, m) }, '…'));
  const row = ([k, l, a, b, st, f]) => ctl(l, a, b, st, { ...VOICE0, ...V.p }[k], f, v => {
    V.p[k] = v;
    if (!V.on || V.id) { V.on = true; V.id = null; $$('#voice .tile.live').forEach(t => t.classList.remove('live')); $('#voice h1').textContent = 'Eigene Mischung'; emit('mixer'); }
    apply(); save();
  }, VOICE0[k]);
  put($('#voice'), h('div', { class: 'voicewrap' }, h('div', {},
    h('div', { class: 'bar' }, h('h1', {}, V.on ? cur ? cur.name : 'Eigene Mischung' : 'Deine normale Stimme'), h('span', { class: 'grow' }),
      h('button', { class: S.set.clear ? 'on' : '', title: 'Weniger Rumpeln, mehr Sprache, gleichmäßiger laut', 'aria-pressed': String(S.set.clear), onclick: () => { S.set.clear = !S.set.clear; voiceChanged(); } }, 'Klarere Stimme'),
      h('button', { class: S.set.self ? 'on' : '', 'aria-pressed': String(S.set.self), onclick: () => { S.set.self = !S.set.self; levels(); redraw('voice'); } }, 'Mich selbst hören')),
    D.micError && h('div', { class: 'row' }, h('span', { class: 'warn' }, D.micError), h('button', { onclick: () => chem.help('mic') }, 'Windows-Einstellung öffnen')),
    h('div', { class: 'probe' }, h('div', {}, h('b', {}, P.state === 'rec' ? `Sprich jetzt, noch ${P.left} s` : P.state === 'play' ? 'Deine Probe läuft in Schleife' : 'Stimmen in Ruhe ausprobieren'),
      h('span', { class: 'muted' }, P.state === 'play' ? 'Klick dich durch die Stimmen. Die Probe hörst nur du.' : 'Nimm einen Satz auf und hör ihn mit jeder Stimme an.')),
    P.state === 'play' ? h('button', { onclick: endProbe }, 'Stoppen') : P.state === 'stop' && h('button', { onclick: () => { engine.playProbe(); P.state = 'play'; redraw('voice'); } }, 'Nochmal hören'),
    P.state !== 'play' && h('button', { class: P.state === 'rec' ? 'on' : 'primary', disabled: P.state === 'rec', onclick: probe }, P.state === 'rec' ? 'Nimmt auf …' : P.state === 'stop' ? 'Neue Probe' : 'Probe aufnehmen')),
    h('div', { class: 'grid voices' }, [...S.mixes, ...PRESETS].map(cell))),
  h('div', { class: 'recipe' }, h('div', { class: 'bar' }, h('h2', {}, 'Mischung'), h('span', { class: 'grow' }),
    h('button', { class: 'small', onclick: () => askName('Mischung speichern', '', 'Name der Stimme', 'Speichern', n => { const m = { id: 'm:' + crypto.randomUUID(), name: n, p: { ...V.p } }; S.mixes.unshift(m); S.voice = { id: m.id, p: { ...m.p }, on: true }; voiceChanged(); toast('Mischung gespeichert'); }) }, 'Speichern')),
  RECIPE.map(([t, ...rows]) => [h('h3', {}, t), rows.map(row)]))));
  $('#voice').scrollTop = top;
};
