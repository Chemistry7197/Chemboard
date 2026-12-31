// Community: Sounds suchen, anhören, laden, teilen und moderieren
import { chem, $, h, put, ok, guard, toast, field, pick, dialog, closeDialog, closeBtn, whenClosed, views, redraw, go, nav, check, secs } from './ui.js';
import { S, CATS, COLORS, engine, get, load, addOwn, save } from './state.js';
import { tile } from './board.js';

const ONLINE = 'https://avysqgezyzopczzwodjo.supabase.co/functions/v1/community'; // öffentliche Chemboard-Community
const C = { tab: 'alle', sort: 'neu', cat: '', q: '', data: null, err: '', page: 0, open: 0 };
export const H = { host: null };
export const server = () => S.set.host && H.host && H.host.running ? H.host.local : S.set.server || ONLINE;
const local = () => server() !== (S.set.server || ONLINE);
export const isMod = () => local() || !!S.mods[server()];
const modKey = () => local() ? S.admin : S.mods[server()];
export const request = async (method, path, body, extra) => ok(await chem.community(server(), method, '/api' + path, { 'x-client': S.client, ...(modKey() ? { 'x-admin': modKey() } : {}), ...extra }, body));
const api = (m, p, b, x) => request(m, '/sounds' + p, b, x);

// Einmal-Code einlösen: Danach ist dieses Chemboard Moderator auf dem Server
export async function claim(code) {
  const key = crypto.randomUUID() + crypto.randomUUID();
  await request('POST', '/claim', new TextEncoder().encode(code), { 'x-admin': key }); S.mods[server()] = key; save();
}

async function fetchList(more) {
  C.err = ''; C.page = more ? C.page + 1 : 0; const want = JSON.stringify([C.tab, C.q, C.cat, C.sort, server()]);
  try {
    let d;
    if (C.tab === 'meine') {
      const mine = Object.entries(S.uploads).filter(([, u]) => (u.server || server()) === server()).slice(-60).reverse();
      const got = await Promise.all(mine.map(async ([id, u]) => { try { return await api('GET', '/' + id, null, { 'x-key': u.key }); } catch (e) { if (/gibt es nicht mehr/.test(e.message)) return { id, name: u.name || 'Sound', gone: true }; throw e; } }));
      d = { total: got.length, sounds: got };
    } else {
      d = await api('GET', `?q=${encodeURIComponent(C.q)}&cat=${encodeURIComponent(C.cat)}&sort=${C.sort}&page=${C.page}${C.tab === 'offen' ? '&pending=1' : ''}`);
      if (!d.sounds) throw new Error('Unter dieser Adresse läuft kein Chemboard-Server.');
      if (more && C.data) d.sounds = [...C.data.sounds, ...d.sounds];
      if (C.tab === 'offen') C.open = d.total; else if (isMod() && !more) api('GET', '?pending=1').then(p => { C.open = p.total; redraw('community'); }).catch(() => {});
    }
    if (want !== JSON.stringify([C.tab, C.q, C.cat, C.sort, server()])) return; C.data = d;
  } catch (e) { C.err = e.message; C.data = null; }
  redraw('community');
}
export const resetCommunity = () => { C.data = null; C.err = ''; C.open = 0; C.tab = 'alle'; };

const listen = guard(async s => {
  const k = 'c:' + s.id; if (engine.playing.has(k)) return engine.stop(k);
  const u = S.uploads[s.id], b = await engine.buffer(k, async () => (await api('GET', `/${s.id}/audio`, null, u ? { 'x-key': u.key } : {})).audio.slice().buffer);
  for (const p of [...engine.playing.keys()]) if (p.startsWith('c:')) engine.stop(p); engine.play(k, b, { toOut: false });
});
const take = guard(async s => {
  const a = (await api('GET', `/${s.id}/audio?get=1`)).audio, n = await addOwn(a, s.name, s.ext, { cid: s.id, cat: s.cat, from: 'community' }); toast(`„${n.name}“ liegt auf dem Board`); redraw('community');
});
const like = guard(async s => { Object.assign(s, await api('POST', `/${s.id}/like`)); redraw('community'); });
const approve = guard(async s => { await api('POST', `/${s.id}/approve`); toast(`„${s.name}“ ist jetzt für alle sichtbar`); fetchList(); });
const report = guard(async s => {
  if (!await chem.confirm(`„${s.name}“ melden?`, 'Zum Beispiel wegen Beleidigung, Hass oder geklautem Material. Nach drei Meldungen verschwindet der Sound, bis ein Moderator ihn prüft.', 'Melden')) return;
  await api('POST', `/${s.id}/report`); toast('Danke, ist gemeldet');
});
const drop = guard(async s => {
  if (!await chem.confirm(`„${s.name}“ aus der Community löschen?`, 'Danach kann ihn niemand mehr laden.', 'Löschen')) return;
  const u = S.uploads[s.id]; await api('DELETE', '/' + s.id, null, u ? { 'x-key': u.key } : {}); delete S.uploads[s.id]; save(); toast('Aus der Community gelöscht'); fetchList();
});

function row(s) {
  if (s.gone) return h('div', { class: 'item' }, h('span', { class: 'dot' }), h('div', {}, h('b', {}, s.name), h('span', { class: 'muted' }, 'Wurde nicht freigegeben oder gelöscht')), h('button', { class: 'btn', onclick: () => { delete S.uploads[s.id]; save(); fetchList(); } }, 'Aus Liste nehmen'));
  const got = S.own.some(o => o.cid === s.id), own = !!S.uploads[s.id], mod = isMod(), wait = s.status !== 'ok';
  const state = s.status === 'gemeldet' ? `, ${s.reports ? s.reports + ' Meldungen' : 'gemeldet'}` : wait ? ', wartet auf Freigabe' : '';
  return h('div', { class: 'item' }, tile({ id: 'c:' + s.id, name: `${s.name} anhören`, cat: s.cat }, () => listen(s), engine.playing.has('c:' + s.id)),
    h('div', {}, h('b', {}, s.name), h('span', { class: wait ? 'warn' : 'muted' }, `von ${s.by}, ${s.cat}, ${secs(s.dur)}${state}`)),
    h('div', { class: 'row' }, wait ? mod && h('button', { class: 'primary', onclick: () => approve(s) }, 'Freigeben') : [
      h('button', { class: s.liked ? 'on' : '', 'aria-label': `Gefällt mir, ${s.likes}`, 'aria-pressed': String(!!s.liked), onclick: () => like(s) }, '♥ ' + s.likes),
      !own && h('button', { class: got ? '' : 'primary', disabled: got, onclick: () => take(s) }, got ? 'Auf dem Board' : 'Aufs Board legen')],
    own || mod ? h('button', { class: 'danger', onclick: () => drop(s) }, 'Löschen') : h('button', { onclick: () => report(s) }, 'Melden')));
}
let typing;
views.community = fresh => {
  if (fresh) { fetchList(); if (C.data) return; }
  const focus = document.activeElement && document.activeElement.id === 'cq', all = C.tab === 'alle';
  const tab = (id, label) => h('button', { class: 'chip', 'aria-pressed': String(C.tab === id), onclick: () => { C.tab = id; C.data = null; redraw('community'); fetchList(); } }, label);
  const empty = (t, d, ...b) => h('div', { class: 'empty' }, h('h2', {}, t), h('p', {}, d), b.length > 0 && h('div', { class: 'row' }, b));
  put($('#community'), h('div', { class: 'bar' },
    h('div', { class: 'chips' }, tab('alle', 'Entdecken'), tab('meine', 'Meine Uploads'), isMod() && tab('offen', C.open ? `Zu prüfen (${C.open})` : 'Zu prüfen')), h('span', { class: 'grow' }), h('button', { class: 'primary', onclick: () => uploadDialog() }, 'Sound hochladen')),
  all && h('div', { class: 'bar sub' }, h('input', { id: 'cq', type: 'search', placeholder: 'Community durchsuchen', value: C.q, oninput: e => { C.q = e.target.value; clearTimeout(typing); typing = setTimeout(fetchList, 250); } }),
    pick([['', 'Alle Gruppen'], ...CATS.map(c => [c, c])], C.cat, v => { C.cat = v; fetchList(); }, 'Gruppe'), pick([['neu', 'Neueste'], ['top', 'Beliebteste']], C.sort, v => { C.sort = v; fetchList(); }, 'Sortierung')),
  C.err ? empty('Keine Verbindung', C.err, h('button', { onclick: () => { C.err = ''; redraw('community'); fetchList(); } }, 'Nochmal versuchen'), S.set.server && h('button', { onclick: () => go('settings', 'srv') }, 'Server ändern'))
    : !C.data ? h('p', { class: 'muted load' }, 'Wird geladen …')
      : C.data.sounds.length ? [h('div', { class: 'list' }, C.data.sounds.map(row)), all && C.data.sounds.length < C.data.total && h('div', { class: 'row' }, h('button', { onclick: () => fetchList(true) }, 'Mehr laden'))]
        : C.tab === 'offen' ? empty('Nichts zu prüfen', 'Alle Uploads sind bearbeitet.') : C.tab === 'meine' ? empty('Noch nichts geteilt', 'Hier siehst du deine Uploads und ob sie schon freigegeben sind.')
          : C.q || C.cat ? empty('Kein Treffer', 'Such nach etwas anderem oder nimm alle Gruppen.') : empty('Noch keine Sounds', 'Sei die erste Person, die hier etwas teilt.', h('button', { onclick: () => uploadDialog() }, 'Sound hochladen')));
  if (focus && all) { const q = $('#cq'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
};

/* Hochladen */
export function wav(buf, start, end) { // zugeschnittener Teil als 16-Bit-WAV
  const sr = buf.sampleRate, a = Math.round(start * sr), n = Math.max(1, Math.round((end || buf.duration) * sr) - a), ch = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c));
  const out = new DataView(new ArrayBuffer(44 + n * ch.length * 2)), str = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch.length * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch.length, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch.length * 2, true); out.setUint16(32, ch.length * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch.length * 2, true);
  for (let i = 0, o = 44; i < n; i++) for (const d of ch) { out.setInt16(o, Math.max(-1, Math.min(1, d[a + i] || 0)) * 32767, true); o += 2; }
  return new Uint8Array(out.buffer);
}
const fileOf = async s => s.start || s.end ? wav(await load(s), s.start || 0, s.end) : new Uint8Array(ok(await chem.readFile(s.file)));

export function uploadDialog(id) {
  const mine = S.own.filter(o => !o.from).map(o => get(o.id)).filter(Boolean);
  if (!mine.length) return dialog(h('h2', {}, 'Sound hochladen'), h('p', {}, 'Leg zuerst einen eigenen Sound aufs Board: Datei ins Fenster ziehen oder selbst aufnehmen. Sounds von MyInstants und aus der Community lassen sich nicht weiterverteilen.'), h('div', { class: 'row' }, closeBtn('Verstanden')));
  const name = h('input', { type: 'text', maxLength: 40 }), by = h('input', { type: 'text', maxLength: 24, value: S.set.by, placeholder: 'Anonym' }), cat = h('select', {}, CATS.map(c => h('option', { value: c }, c)));
  const sel = h('select', { onchange: () => fill() }, mine.map(s => h('option', { value: s.id, selected: s.id === id }, s.name))), fill = () => { const s = get(sel.value); name.value = s.name; cat.value = s.cat; }; fill();
  const send = h('button', { class: 'primary', disabled: true, onclick: guard(async () => {
    const s = get(sel.value), title = name.value.trim(); if (!title) return name.focus(); send.disabled = true; send.textContent = 'Lädt hoch …';
    try {
      const f = await fileOf(s); if (f.length > 4 * 1024 * 1024) throw new Error('Die Datei ist größer als 4 MB. Kürze den Sound oder nimm eine MP3.');
      S.set.by = by.value.trim(); const len = (s.end || s.dur) - (s.start || 0);
      const r = await api('POST', `?name=${encodeURIComponent(title)}&by=${encodeURIComponent(S.set.by)}&cat=${encodeURIComponent(cat.value)}&dur=${len.toFixed(2)}`, f);
      S.uploads[r.id] = { key: r.key, name: title, server: server() }; save(); closeDialog(); C.tab = r.status === 'ok' ? 'alle' : 'meine'; C.data = null;
      toast(r.status === 'ok' ? 'Hochgeladen' : 'Hochgeladen. Sichtbar wird er, sobald ein Moderator ihn freigibt.'); go('community');
    } finally { send.disabled = false; send.textContent = 'Hochladen'; }
  }) }, 'Hochladen');
  dialog(h('h2', {}, 'Sound hochladen'), field('Sound', sel), field('Titel', name), field('Gruppe', cat), field('Dein Name', by, 'Für alle sichtbar'),
    h('label', { class: 'agree' }, check(false, v => { send.disabled = !v; }, 'Rechte bestätigt'), h('span', {}, 'Der Sound ist von mir oder ich darf ihn teilen.')), h('div', { class: 'row' }, send, h('button', { onclick: closeDialog }, 'Abbrechen')));
}
