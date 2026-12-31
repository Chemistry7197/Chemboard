// Musik: Ton eines laufenden Programms mit ins Mikrofon mischen
import { chem, $, h, put, ok, guard, toast, slider, field, toggle, views, redraw, emit } from './ui.js';
import { S, engine } from './state.js';
import { levels, route, setupDialog } from './devices.js';

export const M = { now: null, wait: false, apps: null, err: '', busy: false };
const changed = () => { emit('mixer'); redraw('music'); };
export const toggleMusic = () => { if (!M.now) return toast('Verbinde zuerst ein Programm im Tab Musik'); S.set.musicOn = !S.set.musicOn; levels(); changed(); };
async function fetchApps() { M.busy = true; M.err = ''; redraw('music'); try { M.apps = ok(await chem.music.apps()); } catch (e) { M.err = e.message; } M.busy = false; redraw('music'); }

let waiting = null;
addEventListener('chem-music', async () => {
  const w = waiting; waiting = null; if (!w) return;
  try { await engine.startMusic(() => { if (M.now) M.wait = true; changed(); }); w.done(); } catch (e) {
    console.warn('Musik:', e.name, e.message); w.fail(new Error(`Der Ton von ${w.app.name} lässt sich nicht abgreifen. Dafür braucht es Windows 11 oder ein aktuelles Windows 10.`));
  }
});
async function connect(app) {
  await new Promise((done, fail) => { waiting = { app, done, fail }; chem.music.connect(app.pid).then(ok).catch(fail); });
  M.now = app; M.wait = false; S.set.musicOn = true; levels(); changed();
}
const disconnect = () => { M.now = null; M.wait = false; engine.stopMusic(); changed(); };

// Programm neu gestartet? Dann von selbst wieder verbinden.
let checking = false;
setInterval(async () => {
  if (!M.now || M.now.pid === 'all' || checking) return; checking = true;
  try {
    if (!M.wait && await chem.music.alive(M.now.pid) === false) { M.wait = true; engine.stopMusic(); changed(); }
    if (M.wait) { const key = M.now.key, a = ok(await chem.music.apps()).find(x => x.key === key); if (a && M.now && M.now.key === key) await connect(a); }
  } catch {} finally { checking = false; }
}, 5000);

views.music = fresh => {
  if (fresh && !M.busy) return fetchApps();
  const n = M.now, on = S.set.musicOn, live = n && !M.wait;
  const row = a => h('div', { class: 'item app' }, h('div', {}, h('b', {}, a.name), h('span', { class: 'muted' }, a.title || (a.music ? 'Läuft im Hintergrund' : ''))),
    live && n.pid === a.pid ? h('button', { class: 'btn', onclick: disconnect }, 'Trennen') : h('button', { class: 'btn', onclick: guard(() => connect(a)) }, 'Verbinden'));
  put($('#music'), h('div', { class: 'set' },
    h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h1', {}, !n ? 'Musik über dein Mikro' : M.wait ? `Warte auf ${n.name}` : on ? `${n.name} läuft über dein Mikro` : `${n.name} ist stumm für die anderen`), h('span', { class: 'grow' }),
      live && h('button', { class: on ? 'on' : '', onclick: toggleMusic }, on ? 'Musik an' : 'Musik aus'), n && h('button', { onclick: disconnect }, 'Trennen')),
    !n ? h('p', { class: 'muted' }, 'Starte die Musik wie gewohnt und verbinde hier das Programm. Die anderen hören nur dieses Programm, nicht dein Spiel und nicht Discord.')
      : [M.wait ? h('p', { class: 'muted' }, 'Das Programm ist zu. Sobald du es wieder öffnest, verbindet sich Chemboard von selbst.') : h('div', { class: 'meter' }, h('i', { 'data-m': 'mus' })),
        field('Lautstärke für die anderen', slider(0, 1.4, .02, S.set.vMusic, v => { S.set.vMusic = v; levels(); emit('mixer'); }, 'Lautstärke für die anderen'), 'Deine eigene stellst du im Programm ein'),
        toggle('Leiser, wenn du sprichst', S.set.musicDuck, v => { S.set.musicDuck = v; levels(); }),
        n.pid !== 'all' && h('p', { class: 'muted' }, 'Bewegt sich der Balken nicht? Dann spielt gerade nichts, oder die Musik läuft auf einem anderen Gerät, zum Beispiel deinem Handy.')],
    !route() && h('div', { class: 'row' }, h('span', { class: 'warn' }, 'Noch hören dich die anderen nicht, es fehlt ein virtuelles Mikrofon.'), h('button', { onclick: setupDialog }, 'Einrichten')),
    h('p', { class: 'muted' }, 'Schalte in Discord unter „Sprache & Video“ die Rauschunterdrückung und Echounterdrückung aus, sonst klingt Musik zerhackt.')),
    h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h2', {}, 'Laufende Programme'), h('span', { class: 'grow' }), h('button', { disabled: M.busy, onclick: fetchApps }, M.busy ? 'Sucht …' : 'Neu suchen')),
      M.err ? h('p', {}, M.err) : !M.apps ? h('p', { class: 'muted' }, 'Sucht nach Programmen …') : h('div', { class: 'list' },
        !M.apps.some(a => a.music) && h('div', { class: 'item app' }, h('span', { class: 'muted' }, 'Kein Musikprogramm offen. Öffne zum Beispiel Spotify und such dann neu.')), M.apps.map(row),
        row({ pid: 'all', key: 'all', name: 'Alles, was am PC läuft', title: 'Auch Spiel und Discord: Die anderen hören sich dann selbst' })))));
};
