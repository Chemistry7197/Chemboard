// Soundboard: Boards, Gruppen, Suche, Sortierung, Kontextmenü, Bearbeiten
import { $, $$, h, put, guard, toast, slider, ctl, field, toggle, pick, dialog, whenClosed, closeDialog, closeBtn, askName, menu, views, redraw, go, nav, chem, secs } from './ui.js';
import { S, CATS, COLORS, engine, all, get, isOwn, patch, save, play, load, addOwn, removeOwn, lengthOf } from './state.js';
import { nice, keyButton, keyDialog, applyKeys } from './keys.js';
import { uploadDialog } from './community.js';

const f = { board: 'alle', cat: '', q: '' }; let dragged = null;
const board = () => S.boards.find(b => 'b:' + b.id === f.board);
export const showBoard = (b, cat = '') => { f.board = b; f.cat = cat; f.q = $('#q').value = ''; };

export function tile(s, onclick, live) {
  const note = s.hotkey ? h('kbd', {}, nice(s.hotkey)) : s.fav ? h('span', { class: 'star' }, '★') : null;
  return h('button', { class: 'tile' + (live ? ' live' : ''), style: `--c:${COLORS[s.cat] || COLORS.Eigene}`, onclick, 'data-id': s.id, title: s.name, 'aria-label': s.name },
    h('span', { class: 'body' }, h('span', { class: 'fill' }), h('span', { class: 'nm' }, s.name),
      (s.dur || note) && h('span', { class: 'low' }, s.dur && h('span', {}, secs(lengthOf(s))), s.loop && '∞', note)));
}

const inBoard = (s, b) => f.board === 'alle' || (f.board === 'fav' ? s.fav : f.board === 'neu' ? S.stats[s.id] : b && b.ids.includes(s.id));
const SORT = {
  gruppe: (x, y) => CATS.indexOf(x.cat) - CATS.indexOf(y.cat),
  name: (x, y) => x.name.localeCompare(y.name, 'de'),
  oft: (x, y) => ((S.stats[y.id] || {}).n || 0) - ((S.stats[x.id] || {}).n || 0),
  kurz: (x, y) => lengthOf(x) - lengthOf(y),
};
function draw() {
  const list = all(), b = board(), q = f.q.toLowerCase(), here = list.filter(s => inBoard(s, b));
  const chip = (id, label, extra = {}) => h('button', { class: 'chip', 'aria-pressed': String(f.board === id), onclick: () => { f.board = id; f.cat = ''; draw(); }, ...extra }, label);
  const drop = fn => ({ // Sound per Ziehen einsortieren
    ondragover: e => { if (dragged) { e.preventDefault(); e.currentTarget.classList.add('over'); } }, ondragleave: e => e.currentTarget.classList.remove('over'),
    ondrop: e => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('over'); const id = dragged; dragged = null; fn(id); },
  });
  put($('#boards'), chip('alle', 'Alle'), chip('fav', '★ Favoriten', drop(id => { patch(id, { fav: true }); toast('Als Favorit gemerkt'); draw(); })), chip('neu', 'Zuletzt gespielt'),
    S.boards.map(x => chip('b:' + x.id, x.name, {
      oncontextmenu: e => { e.preventDefault(); boardMenu(e, x); },
      ...drop(id => { if (!x.ids.includes(id)) x.ids.push(id); save(); toast(`„${get(id).name}“ liegt auf „${x.name}“`); draw(); }),
    })), h('button', { class: 'chip add', onclick: () => newBoard() }, '+ Neues Board'));
  const cats = CATS.filter(c => here.some(s => s.cat === c)); if (f.cat && !cats.includes(f.cat)) f.cat = '';
  put($('#legend'), cats.length > 1 && cats.map(c => h('button', {
    class: 'leg', 'aria-pressed': String(f.cat === c), style: `--c:${COLORS[c]}`, onclick: () => { f.cat = f.cat === c ? '' : c; draw(); },
    ...drop(id => { patch(id, { cat: c }); toast(`„${get(id).name}“ ist jetzt in „${c}“`); draw(); }),
  }, h('i'), c)));
  let sel = here.filter(s => (!f.cat || s.cat === f.cat) && (!q || (s.name + ' ' + s.cat).toLowerCase().includes(q)));
  if (f.board === 'neu') sel.sort((x, y) => S.stats[y.id].t - S.stats[x.id].t);
  else if (b) sel.sort((x, y) => b.ids.indexOf(x.id) - b.ids.indexOf(y.id)); // eigene Boards: eigene Reihenfolge
  else sel.sort(SORT[S.set.sort] || SORT.gruppe);
  $('#sort').disabled = !!b || f.board === 'neu';
  $('#grid').style.setProperty('--w', S.set.size + 'px');
  put($('#grid'), sel.length ? sel.map(s => cell(s, b && !q && !f.cat ? b : null)) : empty(b));
}
function cell(s, b) {
  const open = e => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); soundMenu(s.id, e.clientX || r.left, e.clientY || r.bottom); };
  return h('div', {
    class: 'cell', draggable: true, oncontextmenu: open,
    ondragstart: e => { dragged = s.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.name); }, ondragend: () => { dragged = null; $$('.over').forEach(x => x.classList.remove('over')); },
    ondragover: b && (e => { if (dragged && dragged !== s.id) { e.preventDefault(); e.currentTarget.classList.add('over'); } }), ondragleave: b && (e => e.currentTarget.classList.remove('over')),
    ondrop: b && (e => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); const id = dragged; dragged = null; move(b, id, s.id); }),
  }, tile(s, () => play(s.id), engine.playing.has(s.id)), h('button', { class: 'edit', 'aria-label': `Menü für ${s.name}`, onclick: open }, '…'));
}
function move(b, id, to) {
  const from = b.ids.indexOf(id), target = b.ids.indexOf(to); if (from < 0 || target < 0) return;
  b.ids.splice(from, 1); b.ids.splice(target, 0, id); save(); draw();
}
function empty(b) {
  const [t, d] = f.q ? ['Kein Treffer', `Zu „${f.q}“ gibt es hier nichts. Such auch bei MyInstants oder in der Community.`]
    : f.board === 'fav' ? ['Noch keine Favoriten', 'Rechtsklick auf einen Sound, dann „Zu Favoriten“.']
      : f.board === 'neu' ? ['Noch nichts gespielt', 'Hier sammeln sich die Sounds, die du zuletzt benutzt hast.']
        : ['Dieses Board ist leer', 'Zieh Sounds aus „Alle“ auf den Namen dieses Boards, oder leg sie per Rechtsklick ab.'];
  return h('div', { class: 'empty' }, h('h2', {}, t), h('p', {}, d), f.q && h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => import('./web.js').then(w => w.search(f.q)) }, `„${f.q}“ bei MyInstants suchen`)),
    b && h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { f.board = 'alle'; draw(); } }, 'Zu allen Sounds')));
}
views.board = draw;

/* Boards */
const newBoard = id => askName('Neues Board', '', 'z. B. Raid-Abend', 'Board anlegen', n => {
  const b = { id: crypto.randomUUID(), name: n, ids: id ? [id] : [] }; S.boards.push(b); if (!id) f.board = 'b:' + b.id; save(); redraw('board'); if (id) toast(`„${get(id).name}“ liegt auf „${n}“`);
});
const boardMenu = (e, b) => {
  const i = S.boards.indexOf(b), swap = d => { S.boards.splice(i, 1); S.boards.splice(i + d, 0, b); save(); draw(); };
  menu(e.clientX, e.clientY, [
    { label: 'Umbenennen', fn: () => askName('Board umbenennen', b.name, 'Name', 'Umbenennen', n => { b.name = n; save(); draw(); }) },
    i > 0 && { label: 'Nach links', fn: () => swap(-1) }, i < S.boards.length - 1 && { label: 'Nach rechts', fn: () => swap(1) }, null,
    { label: 'Board löschen', danger: true, fn: guard(async () => { if (b.ids.length && !await chem.confirm(`Board „${b.name}“ löschen?`, 'Die Sounds selbst bleiben erhalten.', 'Löschen')) return; S.boards = S.boards.filter(x => x !== b); f.board = 'alle'; save(); draw(); }) },
  ]);
};

/* Sound-Menü */
function soundMenu(id, x, y) {
  const s = get(id), own = isOwn(id), b = board();
  menu(x, y, [
    { label: 'Nur für mich anhören', fn: () => play(id, false) },
    { label: s.hotkey ? 'Taste ändern' : 'Taste festlegen', key: s.hotkey && nice(s.hotkey), fn: () => keyDialog(s.name, s.hotkey, k => { patch(id, { hotkey: k }); redraw('board'); }) },
    { label: 'Bearbeiten', fn: () => editDialog(id) }, null,
    { label: 'Favorit', on: s.fav, fn: () => { patch(id, { fav: !s.fav }); draw(); } },
    S.boards.map(z => ({ label: `Auf „${z.name}“`, on: z.ids.includes(id), fn: () => { z.ids = z.ids.includes(id) ? z.ids.filter(i => i !== id) : [...z.ids, id]; save(); draw(); } })),
    { label: 'Auf neues Board …', fn: () => newBoard(id) }, null,
    own && !S.own.find(o => o.id === id).from && { label: 'In der Community teilen', fn: () => uploadDialog(id) },
    b && { label: 'Von diesem Board nehmen', fn: () => { b.ids = b.ids.filter(i => i !== id); save(); draw(); } },
    { label: own ? 'Löschen' : 'Ausblenden', danger: true, fn: () => remove(id) },
  ]);
}
const remove = guard(async id => {
  const s = get(id);
  if (isOwn(id)) { if (!await chem.confirm(`„${s.name}“ löschen?`, 'Die Datei wird endgültig aus Chemboard gelöscht.', 'Löschen')) return; await removeOwn(id); toast('Sound gelöscht'); } else {
    patch(id, { hidden: true, hotkey: null }); applyKeys(); toast('Sound ausgeblendet', { label: 'Rückgängig', fn: () => { patch(id, { hidden: false }); redraw('board'); } });
  }
  closeDialog(); redraw('board');
});

/* Bearbeiten: Griffe liegen direkt auf der Wellenform */
export async function editDialog(id) {
  const s = get(id), own = isOwn(id), set = p => { patch(id, p); Object.assign(s, p); };
  const name = h('input', { type: 'text', value: s.name, maxLength: 40, onchange: e => e.target.value.trim() && set({ name: e.target.value.trim() }) });
  const canvas = h('canvas', { width: 1100, height: 200 }), head = h('div', { class: 'playhead' }), info = h('p', { class: 'muted trimtext' }, 'Wird geladen …'), wave = h('div', { class: 'wave' }, canvas, head);
  const hear = h('button', { onclick: () => engine.playing.has(id) ? engine.stop(id) : play(id, false) }, 'Anhören');
  let raf, dur = 0; const tick = () => {
    raf = requestAnimationFrame(tick); const on = engine.playing.has(id); hear.textContent = on ? 'Stoppen' : 'Anhören'; head.hidden = !on;
    if (on && dur) { const a = s.start || 0, e = s.end || dur; head.style.left = (a + (e - a) * engine.progress(id)) / dur * 100 + '%'; }
  };
  whenClosed(() => { cancelAnimationFrame(raf); engine.stop(id); redraw('board'); });
  dialog(h('h2', {}, s.name), wave, info,
    field('Name', name), field('Gruppe', pick(CATS.map(c => [c, c]), s.cat, v => { set({ cat: v }); paint(); }, 'Gruppe')),
    field('Taste', keyButton(s.hotkey, k => set({ hotkey: k })), 'Geht auch im Spiel'),
    ctl('Lautstärke', 0, 1.5, .05, s.vol, null, v => { set({ vol: v }); engine.setVol(id, v); }, 1),
    ctl('Tempo', .5, 2, .05, s.rate || 1, v => v.toFixed(2).replace('.', ',') + '×', v => { set({ rate: v }); if (engine.playing.has(id)) { engine.stop(id); play(id, false); } }, 1),
    h('div', { class: 'pair' }, toggle('Favorit', s.fav, v => set({ fav: v })), toggle('Endlosschleife', s.loop, v => set({ loop: v }))),
    h('div', { class: 'row' }, closeBtn(), hear, h('span', { class: 'grow' }), h('button', { class: 'danger', onclick: () => remove(id) }, own ? 'Löschen' : 'Ausblenden')));
  tick(); let peaks = [];
  function paint() {
    const g = canvas.getContext('2d'), a = (s.start || 0) / dur * 1100, e = (s.end || dur) / dur * 1100; g.clearRect(0, 0, 1100, 200);
    peaks.forEach((m, i) => { const x = i * 4; g.fillStyle = x >= a && x <= e ? COLORS[s.cat] || COLORS.Eigene : '#3a7680'; g.fillRect(x, 100 - m * 92, 2.5, Math.max(2, m * 184)); });
    info.textContent = `${secs((s.end || dur) - (s.start || 0))} von ${secs(dur)}. Zieh die Griffe, um den Sound zu kürzen.`;
  }
  try {
    const b = await load(s), d = b.getChannelData(0), step = d.length / 275; dur = b.duration;
    for (let i = 0; i < 275; i++) { let m = 0; for (let k = Math.floor(i * step); k < (i + 1) * step; k += Math.max(1, Math.floor(step / 400))) m = Math.max(m, Math.abs(d[k] || 0)); peaks.push(m); }
    const top = Math.max(...peaks, .01); peaks = peaks.map(m => m / top);
    const grip = (label, val, on) => { const i = h('input', { type: 'range', class: 'grip', min: 0, max: dur, step: .01, 'aria-label': label, 'aria-valuetext': secs(val), oninput: () => { i.value = on(+i.value); i.setAttribute('aria-valuetext', secs(+i.value)); paint(); } }); i.value = val; return i; };
    wave.append(grip('Anfang', s.start || 0, v => { v = Math.max(0, Math.min(v, (s.end || dur) - .05)); set({ start: v }); return v; }), grip('Ende', s.end || dur, v => { v = Math.min(dur, Math.max(v, (s.start || 0) + .05)); set({ end: v >= dur - .005 ? 0 : v }); return v; }));
    paint();
  } catch { info.textContent = 'Die Datei fehlt oder ist beschädigt.'; }
}

/* Dateien und Aufnahme */
export async function importFiles(files) {
  let n = 0, last; const b = board();
  for (const file of files) try {
    last = await addOwn(await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), (file.name.split('.').pop() || '').toLowerCase()); n++; if (b) { b.ids.push(last.id); save(); }
  } catch (e) { toast(e.message, { bad: true }); }
  if (!n) return; showBoard(b ? f.board : 'alle', b ? '' : 'Eigene'); go('board');
  if (n === files.length) toast(n === 1 ? `„${last.name}“ liegt auf dem Board` : `${n} Sounds liegen auf dem Board`, n === 1 ? { label: 'Taste festlegen', fn: () => keyDialog(last.name, null, k => { patch(last.id, { hotkey: k }); redraw('board'); }) } : {});
}
let stop = null, clock;
const record = guard(async () => {
  const b = $('#rec');
  if (stop) {
    const end = stop; stop = null; clearInterval(clock); b.textContent = 'Aufnehmen'; b.classList.remove('on');
    const s = await addOwn(await end(), 'Aufnahme ' + new Date().toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' }), 'webm'); redraw('board'); return editDialog(s.id);
  }
  if (!engine.src) throw new Error('Es ist kein Mikrofon aktiv. Wähl eins in den Einstellungen.');
  stop = engine.record(); const t0 = Date.now(), show = () => { b.textContent = `Beenden (${Math.floor((Date.now() - t0) / 1000)} s)`; }; show(); clock = setInterval(show, 250); b.classList.add('on');
});

export function initBoard() {
  $('#q').oninput = e => { f.q = e.target.value.trim(); if (f.q) f.cat = ''; draw(); }; // Suche geht immer durch das ganze Board
  $('#q').onkeydown = e => { if (e.key === 'Enter') { const t = $('#grid .tile'); if (t) t.click(); } if (e.key === 'Escape') { e.target.value = f.q = ''; draw(); } };
  $('#add').onclick = () => $('#file').click(); $('#file').onchange = async e => { await importFiles([...e.target.files]); e.target.value = ''; };
  $('#rec').onclick = record;
  $('#sort').replaceWith(Object.assign(pick([['gruppe', 'Nach Gruppe'], ['name', 'A bis Z'], ['oft', 'Meistgespielt'], ['kurz', 'Kürzeste zuerst']], S.set.sort, v => { S.set.sort = v; save(); draw(); }, 'Sortierung'), { id: 'sort' }));
  $('#size').replaceWith(Object.assign(slider(84, 180, 4, S.set.size, v => { S.set.size = v; $('#grid').style.setProperty('--w', v + 'px'); save(); }, 'Größe der Knöpfe'), { id: 'size', title: 'Größe der Knöpfe' }));
  engine.addEventListener('change', () => $$('#grid .tile').forEach(t => { const on = engine.playing.has(t.dataset.id); t.classList.toggle('live', on); if (!on) t.querySelector('.fill').style.transform = ''; }));
  addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'f' && nav.now === 'board') { e.preventDefault(); $('#q').focus(); } });
}
