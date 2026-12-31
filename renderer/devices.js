// Mikrofon, Kopfhörer und der Weg zu den anderen (virtuelles Mikrofon)
import { VIRTUAL, LOOP_IN, STEREOMIX } from './audio.js';
import { chem, h, guard, toast, dialog, dialogOpen, whenClosed, closeBtn, emit, redraw } from './ui.js';
import { S, engine, save } from './state.js';

export const D = { ins: [], outs: [], micError: '' };
const real = l => l.filter(d => d.deviceId !== 'default');
export const find = (list, d) => d && (list.find(x => x.deviceId === d.id) || list.find(x => x.label === d.label));
const partner = l => /cable input|cable in /i.test(l) ? 'CABLE Output' : /steam streaming microphone/i.test(l) ? 'Mikrofon (Steam Streaming Microphone)'
  : /voicemeeter/i.test(l) ? 'Voicemeeter Out B1' : 'das Mikrofon mit demselben Namen';
// Ausgang, über den andere dich wirklich hören. Normale Lautsprecher zählen nicht.
export const route = () => { const o = engine.outDev; return o && (VIRTUAL.test(o.label) || (S.set.out && S.set.out.mic)) ? o : null; };
export const routeMic = o => (S.set.out && S.set.out.mic) || partner(o.label);

export const devices = guard(async () => {
  Object.assign(D, await engine.devices()); const s = S.set;
  if (s.out && !s.out.mic && !s.out.had && /sonar/i.test(s.out.label)) s.out = null; // bis 2.1 galt „Sonar - Chat“ fälschlich als Mikrofon
  let o = find(D.outs, s.out);
  // „had“: Auswahl wurde getroffen, obwohl ein virtuelles Mikro da war, also absichtlich. Sonst hat das virtuelle Vorrang.
  if (!(s.out && (s.out.had || s.out.mic)) && !(o && VIRTUAL.test(o.label))) {
    const v = D.outs.find(d => VIRTUAL.test(d.label)); if (v) { o = v; s.out = { id: v.deviceId, label: v.label }; }
  }
  engine.outDev = o || null; await engine.setOut(o && o.deviceId);
  const m = find(D.outs, s.mon); await engine.setMon(m && m.deviceId); emit('mixer');
});
export async function mic() {
  D.micError = '';
  try {
    let d = find(D.ins, S.set.mic); const std = D.ins.find(x => x.deviceId === 'default');
    if (!d && std && LOOP_IN.test(std.label)) d = real(D.ins).find(x => !LOOP_IN.test(x.label)); // Standard ist das virtuelle Mikro: echtes nehmen
    await engine.setMic(d ? d.deviceId : 'default', { noise: S.set.noise, auto: S.set.auto });
  } catch (e) {
    D.micError = e.name === 'NotAllowedError' ? 'Windows lässt Chemboard nicht ans Mikrofon.' : e.name === 'NotFoundError' ? 'Kein Mikrofon gefunden. Steck eins an.'
      : 'Das Mikrofon lässt sich nicht öffnen. Vielleicht nutzt es ein anderes Programm allein.';
  }
  emit('mixer'); redraw('voice');
}
export function levels() {
  const s = S.set;
  engine.levels({ voice: s.vVoice, sounds: s.vSounds, monitor: s.vMon, self: s.self, muted: s.muted, music: s.musicOn ? s.vMusic : 0, musicSelf: s.musicSelf, musicEven: s.musicEven });
  engine.ducking = s.duck; engine.musicDuck = s.musicDuck; engine.even = s.even; engine.changed(); save();
}

let timer; const plugged = async () => {
  const had = !!route(); await devices();
  if (!had && route()) { toast('Virtuelles Mikrofon gefunden und verbunden'); if (setupOpen) setupDialog(); } else if (setupOpen && !route()) setupDialog();
  if (!engine.stream || engine.stream.getTracks().some(t => t.readyState === 'ended')) await mic();
  if (!dialogOpen()) redraw('settings');
};
navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(timer); timer = setTimeout(plugged, 500); });

/* Einrichtung */
let setupOpen = false;
function stereomix() { // Stereomix nimmt auf, was aus derselben Soundkarte kommt: passenden Ausgang dazu suchen
  const i = real(D.ins).find(d => STEREOMIX.test(d.label)); if (!i) return null;
  const card = (i.label.match(/\((.+)\)\s*$/) || [])[1], outs = real(D.outs).filter(d => card && d.label.includes(card));
  const o = outs.find(d => /lautsprecher|speaker/i.test(d.label)) || outs[0]; return o ? { in: i, out: o } : null;
}
// SteelSeries Sonar: Was auf „Aux“ läuft, landet im Stream-Mix, und den gibt es in Windows als Mikrofon „Sonar - Stream“
function sonar() {
  const has = /sonar/i, i = real(D.ins).find(d => /sonar.*stream/i.test(d.label)), outs = real(D.outs).filter(d => has.test(d.label));
  const o = outs.find(d => /aux/i.test(d.label)) || outs.find(d => /media/i.test(d.label));
  return { found: outs.length > 0 || D.ins.some(d => has.test(d.label)), in: i, out: o, ready: !!(i && o) };
}
const useSonar = guard(async () => {
  const n = sonar(); S.set.out = { id: n.out.deviceId, label: n.out.label, mic: n.in.label, sonar: true };
  const m = find(D.ins, S.set.mic); if (m && LOOP_IN.test(m.label)) S.set.mic = null;
  save(); await devices(); await mic(); setupDialog();
});
const useMix = guard(async () => {
  const sm = stereomix(), others = real(D.outs).filter(d => d.deviceId !== sm.out.deviceId && !VIRTUAL.test(d.label));
  if (!others.length) throw new Error('Dafür brauchst du Kopfhörer an einem anderen Anschluss, zum Beispiel USB oder Bluetooth. Sonst hören die anderen sich selbst.');
  S.set.out = { id: sm.out.deviceId, label: sm.out.label, mic: sm.in.label };
  if (!find(others, S.set.mon)) S.set.mon = { id: others[0].deviceId, label: others[0].label };
  save(); await devices(); setupDialog();
});
export function setupDialog() {
  const o = route(), mixed = o && S.set.out && S.set.out.mic; S.set.seen = true; save();
  dialog(h('h2', {}, 'So hören dich die anderen'), o ? connected(o, mixed) : missing(),
    h('div', { class: 'row' }, closeBtn(), !o && h('button', { onclick: async () => { await devices(); setupDialog(); if (!route()) toast('Noch kein virtuelles Mikrofon da'); } }, 'Nochmal suchen')));
  setupOpen = true; whenClosed(() => { setupOpen = false; });
}
function connected(o, mixed) {
  const res = h('p', { class: 'muted' }), test = h('button', { onclick: async () => {
    test.disabled = true; res.textContent = 'Prüfton läuft …';
    const f = (await engine.testRoute()).filter(x => LOOP_IN.test(x.label) || VIRTUAL.test(x.label));
    res.textContent = f.length ? `Klappt. Wähle in Discord oder im Spiel dieses Mikrofon: ${f[0].label}` : 'Der Prüfton kam an keinem virtuellen Mikrofon an. ' + (S.set.out.sonar ? 'Prüf in Sonar, ob „Sonar for Streamers“ an ist und der Kanal, auf dem Chemboard läuft, im Stream-Mix laut steht.' : 'Dieses Gerät eignet sich nicht, nimm einen anderen Weg.');
    test.disabled = false;
  } }, 'Verbindung testen');
  return [h('p', {}, h('b', {}, `Chemboard spielt auf: ${o.label}`)), h('p', {}, 'Stell das jetzt noch in Discord um: Einstellungen, Sprache & Video, Eingabegerät. Wähle dort:'), h('p', { class: 'big' }, routeMic(o)),
    h('p', { class: 'muted' }, 'Dein echtes Mikrofon stellst du nur in Chemboard ein. Schalte in Discord die Rauschunterdrückung aus, sonst filtert sie Sounds weg.'),
    S.set.out.sonar && [h('p', {}, 'Stell in SteelSeries GG unter Sonar einmal den Stream-Mix so ein:'), h('ol', {},
      h('li', {}, '„Sonar for Streamers“ einschalten und als Stream-Mix „SteelSeries Sonar - Stream“ wählen.'),
      h('li', {}, `Kanal „${/aux/i.test(o.label) ? 'Aux' : 'Media'}“: im Stream-Mix laut, im Personal-Mix stumm. Dich selbst hörst du schon über Chemboard.`),
      h('li', {}, 'Alle anderen Kanäle im Stream-Mix stumm, auch Mic und Chat. Sonst hören die anderen dich doppelt oder sich selbst.'))],
    mixed && !S.set.out.sonar && h('p', {}, 'Stell Spiel und Discord auf deine Kopfhörer als Ausgabe. Alles, was über die Lautsprecher läuft, hören die anderen mit.'),
    h('div', { class: 'row' }, test, mixed && h('button', { onclick: async () => { S.set.out = null; save(); await devices(); setupDialog(); } }, S.set.out.sonar ? 'Sonar trennen' : 'Stereomix trennen')), res];
}
function missing() {
  const n = sonar(), sm = stereomix(), way = (title, open, ...kids) => h('details', { name: 'weg', open }, h('summary', {}, title), kids);
  return [h('p', {}, 'In Discord taucht Chemboard erst als Mikrofon auf, wenn es dafür ein virtuelles Mikrofon nutzen kann. Such dir einen Weg aus:'),
    way('SteelSeries Sonar', n.found, h('p', {}, 'Für alle, die SteelSeries GG schon haben. Mit Stimmeffekten, Sounds und Musik, ohne weitere Installation.'),
      n.ready ? h('div', { class: 'row' }, h('button', { class: 'primary', onclick: useSonar }, 'Sonar verwenden'))
        : h('p', {}, n.found ? 'Sonar läuft, aber „Sonar - Stream“ fehlt noch. Schalte in SteelSeries GG unter Sonar „Sonar for Streamers“ ein und such dann nochmal.' : 'Gerade nicht gefunden. Öffne SteelSeries GG, schalte Sonar und dort „Sonar for Streamers“ ein, dann such nochmal.')),
    way('Discord-Bildschirmübertragung', !n.found, h('p', {}, 'Geht sofort und ohne Admin-Rechte. In Discord auf „Bildschirm teilen“ gehen, das Chemboard-Fenster wählen und den Ton mit übertragen. Die anderen hören Sounds und, mit „Für Bildschirmübertragung“ im Tab Musik, auch deine Musik. Deine Stimme läuft normal ohne Effekt über Discord.')),
    way('VB-CABLE', false, h('p', {}, 'Mit Stimmeffekten, läuft auf Spendenbasis. Die Installation braucht einmal Admin-Rechte, Chemboard selbst nie. Danach verbindet es sich von selbst.'),
      h('ol', {}, h('li', {}, 'Seite öffnen und das ZIP für Windows herunterladen.'), h('li', {}, 'ZIP entpacken, dann Rechtsklick auf VBCABLE_Setup_x64 und „Als Administrator ausführen“.'), h('li', {}, 'Treiber installieren und den PC neu starten.')),
      h('div', { class: 'row' }, h('button', { onclick: () => chem.help('cable') }, 'VB-CABLE öffnen'))),
    way('Stereomix', false, h('p', {}, 'Geht nur, wenn deine Soundkarte es anbietet und deine Kopfhörer per USB oder Bluetooth laufen.'),
      sm ? h('div', { class: 'row' }, h('button', { onclick: useMix }, 'Stereomix verwenden'))
        : [h('p', {}, 'Noch nicht aktiv. Öffne die Aufnahmegeräte, Rechtsklick in die Liste, „Deaktivierte Geräte anzeigen“, dann „Stereomix“ aktivieren. Steht es nicht da, kann dein PC es nicht.'),
          h('div', { class: 'row' }, h('button', { onclick: () => chem.recording() }, 'Aufnahmegeräte öffnen'))])];
}
