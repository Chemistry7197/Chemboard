// MyInstants: Die Seite läuft stumm in einem eigenen Fenster, ihre Sounds spielt Chemboard ab
import { chem, $, ok, guard, toast, views, nav, go, listen, dialogOpen, menuOpen } from './ui.js';
import { S, engine, addOwn, patch } from './state.js';
import { keyDialog } from './keys.js';

let last = null, err = '';
function place() {
  if (nav.now !== 'web' || dialogOpen() || menuOpen() || err) return chem.web.show(null);
  const r = $('#wslot').getBoundingClientRect(); chem.web.show({ x: r.x, y: r.y, width: r.width, height: r.height });
}
views.web = () => {};
export function search(q) { err = ''; go('web'); $('#wq').value = q; chem.web.go('search', q); place(); }

export function initWeb() {
  listen('layout', place); new ResizeObserver(place).observe($('#wslot'));
  const title = d => d.name || decodeURIComponent(d.url.split('/').pop()).replace(/\.\w+$/, '').replace(/[_-]+/g, ' ');
  chem.web.onPlay(guard(async d => {
    last = { ...d, name: title(d) }; $('#wnow').textContent = `Läuft: ${last.name}`; $('#wadd').disabled = false;
    const b = await engine.buffer('w:' + d.url, async () => new Uint8Array(ok(await chem.web.get(d.url))).slice().buffer);
    if (S.set.single) engine.stopAll();
    for (const k of [...engine.playing.keys()]) if (k.startsWith('w:')) engine.stop(k);
    engine.play('w:' + d.url, b, { toOut: !$('#wme').checked });
  }));
  chem.web.onStop(u => engine.stop('w:' + u));
  chem.web.onNav(n => { $('#wback').disabled = !n.back; err = n.error || ''; $('#wmsg').textContent = err || 'MyInstants wird geladen …'; place(); });
  $('#wback').onclick = () => chem.web.go('back');
  $('#whome').onclick = () => { err = ''; chem.web.go('home'); place(); };
  $('#wq').onkeydown = e => { if (e.key === 'Enter' && e.target.value.trim()) search(e.target.value.trim()); };
  $('#wadd').onclick = guard(async () => {
    const w = last; if (S.own.some(o => o.url === w.url)) return toast('Dieser Sound liegt schon auf deinem Board');
    const s = await addOwn(ok(await chem.web.get(w.url)), w.name, (w.url.split('.').pop() || 'mp3').toLowerCase(), { url: w.url, from: 'myinstants' });
    toast(`„${s.name}“ liegt auf dem Board`, { label: 'Taste festlegen', fn: () => keyDialog(s.name, null, k => patch(s.id, { hotkey: k })) });
  });
}
