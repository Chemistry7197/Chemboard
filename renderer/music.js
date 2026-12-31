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

// Zeigt laufend, ob Ton ankommt. Sagt klar, woran es liegt, wenn nicht.
let silent = 0;
function state() {
  const i = engine.musicInfo, el = $('#mstate'); if (!M.now || M.wait) { silent = 0; return; }
  silent = i && i.db > -80 ? 0 : silent + .5; if (!el) return;
  const bad = silent > 3; el.className = bad ? 'warn' : 'muted'; $('#mretry').hidden = !bad;
  el.textContent = bad ? `Aus ${M.now.name} kommt kein Ton. Läuft die Musik auf diesem PC? Der Regler im Programm und im Windows-Lautstärkemixer darf leise stehen, aber nicht auf null.`
    : !i || silent ? 'Hört hinein …' : i.gain > 1 ? `Ton kommt an und wird automatisch um ${Math.round(i.gain)} dB lauter gemacht.` : 'Ton kommt an.';
}
setInterval(state, 500);

views.music = fresh => {
  if (fresh && !M.busy) return fetchApps();
  const n = M.now, on = S.set.musicOn, live = n && !M.wait;
  const row = a => h('div', { class: 'item app' }, h('div', {}, h('b', {}, a.name), h('span', { class: 'muted' }, a.title || (a.music ? 'Läuft im Hintergrund' : ''))),
    live && n.pid === a.pid ? h('button', { class: 'btn', onclick: disconnect }, 'Trennen') : h('button', { class: 'btn', onclick: guard(() => connect(a)) }, 'Verbinden'));
  put($('#music'), h('div', { class: 'set' },
    h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h1', {}, !n ? 'Musik über dein Mikro' : M.wait ? `Warte auf ${n.name}` : on ? `${n.name} läuft über dein Mikro` : `${n.name} ist stumm für die anderen`), h('span', { class: 'grow' }),
      live && h('button', { class: on ? 'on' : '', onclick: toggleMusic }, on ? 'Musik an' : 'Musik aus'), n && h('button', { onclick: disconnect }, 'Trennen')),
    !n ? h('p', { class: 'muted' }, 'Starte die Musik wie gewohnt und verbinde hier das Programm. Die anderen hören nur dieses Programm, nicht dein Spiel und nicht Discord.')
      : [M.wait ? h('p', { class: 'muted' }, 'Das Programm ist zu. Sobald du es wieder öffnest, verbindet sich Chemboard von selbst.') : [h('div', { class: 'meter' }, h('i', { 'data-m': 'mus' })),
        h('div', { class: 'row' }, h('span', { id: 'mstate', class: 'muted' }, 'Hört hinein …'), h('button', { id: 'mretry', hidden: true, onclick: guard(async () => { silent = 0; await connect(n); }) }, 'Neu verbinden'))],
        field('Lautstärke für die anderen', slider(0, 1.4, .02, S.set.vMusic, v => { S.set.vMusic = v; levels(); emit('mixer'); }, 'Lautstärke für die anderen'), 'Unabhängig davon, wie laut du selbst hörst'),
        toggle('Automatisch laut genug', S.set.musicEven, v => { S.set.musicEven = v; levels(); }, 'Auch wenn das Programm ganz leise steht'),
        toggle('Leiser, wenn du sprichst', S.set.musicDuck, v => { S.set.musicDuck = v; levels(); }),
        toggle('Für Bildschirmübertragung', S.set.musicSelf, v => { S.set.musicSelf = v; levels(); redraw('music'); }, 'Spielt die Musik auch über Chemboard ab'),
        S.set.musicSelf && h('p', { class: 'muted note' }, `Du hörst die Musik jetzt über Chemboard. Stell ${n.name} selbst fast ganz leise, sonst hörst du sie doppelt.`)],
    !route() && [h('p', { class: 'warn' }, 'Über das Mikrofon hört dich noch niemand, dafür fehlt ein virtuelles Mikrofon.'),
      h('p', {}, 'Am schnellsten geht es so: „Für Bildschirmübertragung“ einschalten, in Discord auf „Bildschirm teilen“ gehen, das Chemboard-Fenster wählen und den Ton mit übertragen.'),
      h('div', { class: 'row' }, h('button', { onclick: setupDialog }, 'Andere Wege, z. B. SteelSeries Sonar'))],
    h('p', { class: 'muted' }, 'Schalte in Discord unter „Sprache & Video“ die Rauschunterdrückung und Echounterdrückung aus, sonst klingt Musik zerhackt.')),
    h('section', { class: 'card' }, h('div', { class: 'bar' }, h('h2', {}, 'Laufende Programme'), h('span', { class: 'grow' }), h('button', { disabled: M.busy, onclick: fetchApps }, M.busy ? 'Sucht …' : 'Neu suchen')),
      M.err ? h('p', {}, M.err) : !M.apps ? h('p', { class: 'muted' }, 'Sucht nach Programmen …') : h('div', { class: 'list' },
        !M.apps.some(a => a.music) && h('div', { class: 'item app' }, h('span', { class: 'muted' }, 'Kein Musikprogramm offen. Öffne zum Beispiel Spotify und such dann neu.')), M.apps.map(row),
        row({ pid: 'all', key: 'all', name: 'Alles, was am PC läuft', title: 'Auch Spiel und Discord: Die anderen hören sich dann selbst' })))));
};
