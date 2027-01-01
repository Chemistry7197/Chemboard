// Mikrofon, Kopfhörer und der Weg zu den anderen (virtuelles Mikrofon)
import { VIRTUAL, LOOP_IN, STEREOMIX } from './audio.js';
import { chem, h, ok, guard, toast, dialog, dialogOpen, whenClosed, closeBtn, closeDialog, emit, redraw } from './ui.js';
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
  // Sonar von Hand gewählt: passendes Mikrofon dazu merken
  if (s.out && !s.out.mic && /sonar/i.test(s.out.label)) { const i = sonarMic(s.out.label); if (i) Object.assign(s.out, { mic: i.label, sonar: true }); }
  // Gerade eingerichtetes VB-CABLE übernehmen, auch wenn es erst nach dem Neustart auftaucht
  if (s.cable) { const c = real(D.outs).find(d => /cable input/i.test(d.label)); if (c) { s.out = { id: c.deviceId, label: c.label }; s.cable = false; save(); } }
  let o = find(D.outs, s.out);
  // „had“: Auswahl wurde getroffen, obwohl ein virtuelles Mikro da war, also absichtlich. Sonst hat das virtuelle Vorrang.
  if (!(s.out && (s.out.had || s.out.mic || /sonar/i.test(s.out.label))) && !(o && VIRTUAL.test(o.label) && !STEAM.test(o.label))) {
    const v = real(D.outs).find(d => CABLE.test(d.label)) || real(D.outs).find(d => VIRTUAL.test(d.label) && !STEAM.test(d.label)) || real(D.outs).find(d => VIRTUAL.test(d.label)); if (v) { o = v; s.out = { id: v.deviceId, label: v.label }; }
  }
  engine.outDev = o || null; await engine.setOut(o && o.deviceId);
  let m = find(D.outs, s.mon); const std = D.outs.find(x => x.deviceId === 'default');
  if (!m && std && VIRTUAL.test(std.label)) m = real(D.outs).find(x => !VIRTUAL.test(x.label) && !/sonar/i.test(x.label)); // Windows hat das virtuelle Gerät zum Standard gemacht: echte Kopfhörer nehmen
  await engine.setMon(m && m.deviceId); emit('mixer');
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
// SteelSeries Sonar: „Stream“ und „Microphone“ gibt es als Ausgabe und als Mikrofon. Was hineinläuft, kommt dort wieder heraus.
// „Aux“ und „Media“ landen nur über den Stream-Mix im Mikrofon „Stream“.
const WAYS = [/sonar.*stream/i, /sonar.*(micro|mikro)/i, /sonar.*aux/i, /sonar.*media/i];
function sonarMic(label) {
  const k = WAYS.findIndex(r => r.test(label)); if (k < 0) return null;
  return real(D.ins).find(d => WAYS[k === 1 ? 1 : 0].test(d.label)) || null;
}
const sonarFound = () => [...D.outs, ...D.ins].some(d => /sonar/i.test(d.label));
// Probiert die Sonar-Ausgaben mit einem Prüfton durch und behält die erste, die wirklich als Mikrofon ankommt
const useSonar = guard(async () => {
  Object.assign(D, await engine.devices()); let hit = null;
  dialog(h('h2', {}, 'Sonar wird geprüft'), h('p', {}, 'Chemboard spielt kurze Prüftöne und hört, wo sie ankommen. Das dauert ein paar Sekunden.'));
  for (const r of WAYS) {
    const o = real(D.outs).find(d => r.test(d.label)), i = o && sonarMic(o.label); if (!i) continue;
    try { await engine.setOut(o.deviceId); await new Promise(t => setTimeout(t, 300)); if ((await engine.testRoute(d => d.deviceId === i.deviceId)).length) { hit = { o, i }; break; } } catch (e) { console.warn('Sonar', o.label, e.message); }
  }
  if (!hit) { await devices(); setupDialog(); throw new Error('Kein Prüfton kam an. Starte SteelSeries GG, schalte Sonar ein und versuch es nochmal.'); }
  S.set.out = { id: hit.o.deviceId, label: hit.o.label, mic: hit.i.label, sonar: true };
  const m = find(D.ins, S.set.mic); if (m && LOOP_IN.test(m.label)) S.set.mic = null;
  save(); await devices(); await mic(); setupDialog(); toast('Sonar funktioniert: Der Prüfton ist angekommen');
});
// Nur VB-CABLE selbst zählt. Das „Steam Streaming Microphone“ bringt Steam oft mit, es ersetzt kein eigenes Mikrofon.
const CABLE = /cable input/i, STEAM = /steam streaming/i;
export const hasCable = () => D.outs.some(d => CABLE.test(d.label));
const hijacked = () => { const d = D.outs.find(x => x.deviceId === 'default'); return d && VIRTUAL.test(d.label); };
const STEPS = { laden: 'VB-CABLE wird von VB-Audio geladen', pruefen: 'Signatur wird geprüft', erlaubnis: 'Windows fragt dich um Erlaubnis', installieren: 'Treiber wird installiert', suchen: 'Chemboard sucht das neue Mikrofon' };
let stepList = null;
chem.cable.onStep(s => { if (!stepList) return; const k = Object.keys(STEPS), n = k.indexOf(s); [...stepList.children].forEach((li, i) => { li.className = i < n ? 'done' : i === n ? 'now' : ''; }); });
const credit = () => h('p', { class: 'muted' }, 'VB-CABLE kommt von www.vb-cable.com und läuft auf Spendenbasis. Jede Unterstützung ist dort willkommen.');
const again = () => h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => installCable() }, 'Nochmal versuchen'), h('button', { onclick: () => installCable(true) }, 'Mit Fenster installieren'), h('button', { onclick: () => chem.help('cable') }, 'VB-CABLE öffnen'));
export async function installCable(show = false) {
  show = show === true; stepList = h('ol', { class: 'steps' }, Object.values(STEPS).map(t => h('li', {}, t)));
  dialog(h('h2', {}, 'Virtuelles Mikrofon wird eingerichtet'), stepList,
    h('p', {}, 'Siehst du keine Abfrage von Windows? Dann blinkt unten in der Taskleiste ein blau-gelbes Schild. Klick darauf und bestätige mit „Ja“.'),
    show && h('p', {}, h('b', {}, 'Danach öffnet sich das Fenster von VB-CABLE: '), 'Klick dort auf „Install Driver“ und schließ es, wenn es fertig ist.'), credit());
  let r; try { r = ok(await chem.cable.install(show)); } catch (e) {
    stepList = null; return dialog(h('h2', {}, 'Das hat nicht geklappt'), h('p', {}, e.message), h('p', { class: 'muted' }, '„Mit Fenster installieren“ zeigt dir das Setup von VB-CABLE, dort klickst du selbst auf „Install Driver“.'), again(), h('div', { class: 'row' }, closeBtn('Schließen')));
  }
  stepList = null; S.set.cable = true; save(); await devices();
  for (let i = 0; i < 6 && S.set.cable; i++) { await new Promise(t => setTimeout(t, 500)); await devices(); }
  if (!S.set.cable) { await mic(); setupDialog(); redraw('settings'); return toast('Virtuelles Mikrofon eingerichtet'); }
  dialog(h('h2', {}, 'Starte jetzt deinen PC neu'), h('p', {}, 'Windows zeigt das neue Mikrofon noch nicht an, das klappt meist erst nach einem Neustart.'),
    h('p', {}, 'Öffne danach Chemboard, es verbindet sich von selbst. Wähle in Discord als Eingabegerät „CABLE Output“.'), h('div', { class: 'row' }, closeBtn()));
}
// Im Setup „Ja“ gewählt: immer sichtbar reagieren. Der Klick hier sorgt dafür, dass die Windows-Abfrage vorn aufgeht.
export function cableWanted() {
  if (hasCable()) {
    S.set.cable = true; devices().then(mic).then(() => { setupDialog(); toast('VB-CABLE ist auf diesem PC schon installiert und jetzt verbunden'); }); return;
  }
  dialog(h('h2', {}, 'Jetzt dein Mikrofon einrichten'), h('p', {}, 'Du hast im Setup „Ja“ gewählt. Klick auf den Knopf, dann fragt Windows nach deinen Admin-Rechten.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => installCable() }, 'Mikrofon einrichten'), h('button', { onclick: () => { S.set.seen = true; save(); closeDialog(); } }, 'Später')), credit());
}
// Nach dem Neustart immer noch kein Mikrofon: einmal nachfragen
export function cableMissing() {
  if (S.set.cable !== true || hasCable()) return false; S.set.cable = 'gefragt'; save();
  dialog(h('h2', {}, 'Das neue Mikrofon fehlt noch'), h('p', {}, 'Hast du den PC schon neu gestartet? Wenn nicht, mach das zuerst. Wenn doch, hat Windows den Treiber nicht installiert.'), again(), h('div', { class: 'row' }, closeBtn('Schließen'))); return true;
}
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
    res.textContent = f.length ? `Klappt. Wähle in Discord oder im Spiel dieses Mikrofon: ${f[0].label}` : 'Der Prüfton kam an keinem virtuellen Mikrofon an. ' + (S.set.out.sonar ? 'Klick auf „Sonar trennen“ und dann auf „Sonar verwenden“, Chemboard sucht dann selbst einen Weg.' : 'Dieses Gerät eignet sich nicht, nimm einen anderen Weg.');
    test.disabled = false;
  } }, 'Verbindung testen');
  return [h('p', {}, h('b', {}, `Chemboard spielt auf: ${o.label}`)), h('p', {}, 'Stell das jetzt noch in Discord um: Einstellungen, Sprache & Video, Eingabegerät. Wähle dort:'), h('p', { class: 'big' }, routeMic(o)),
    h('p', { class: 'muted' }, 'Dein echtes Mikrofon stellst du nur in Chemboard ein. Schalte in Discord die Rauschunterdrückung aus, sonst filtert sie Sounds weg.'),
    S.set.out.sonar && h('p', {}, WAYS[0].test(o.label) ? '„Sonar for Streamers“ kann in SteelSeries GG aus bleiben. Ist es an, schalte dort im Stream-Mix alle Kanäle stumm, sonst hören die anderen dich doppelt oder sich selbst.'
      : WAYS[1].test(o.label) ? 'Schalte in SteelSeries GG unter Sonar den Mic-Kanal stumm, sonst hören die anderen dich doppelt.'
        : 'In SteelSeries GG muss „Sonar for Streamers“ an sein. Stell im Stream-Mix nur den Kanal laut, auf dem Chemboard spielt, und im Personal-Mix denselben Kanal stumm.'),
    h('p', { class: 'muted' }, 'Du selbst hörst auf diesem Ausgang nichts, das ist richtig so. Deine Sounds hörst du über „Deine Kopfhörer“.'),
    hijacked() && h('p', {}, 'Windows spielt gerade allen Ton auf das virtuelle Gerät. Stell in den Toneinstellungen unter „Ausgabe“ wieder deine Kopfhörer ein, sonst hörst du nichts. ', h('button', { onclick: () => chem.help('sound') }, 'Toneinstellungen öffnen')),
    mixed && !S.set.out.sonar && h('p', {}, 'Stell Spiel und Discord auf deine Kopfhörer als Ausgabe. Alles, was über die Lautsprecher läuft, hören die anderen mit.'),
    h('div', { class: 'row' }, test, mixed && h('button', { onclick: async () => { S.set.out = null; save(); await devices(); setupDialog(); } }, S.set.out.sonar ? 'Sonar trennen' : 'Stereomix trennen')), res];
}
function missing() {
  const n = sonarFound(), sm = stereomix(), way = (title, open, ...kids) => h('details', { name: 'weg', open }, h('summary', {}, title), kids);
  return [h('p', {}, 'In Discord taucht Chemboard erst als Mikrofon auf, wenn es dafür ein virtuelles Mikrofon nutzen kann. Such dir einen Weg aus:'),
    way('SteelSeries Sonar', n, h('p', {}, 'Für alle, die SteelSeries GG schon haben. Mit Stimmeffekten, Sounds und Musik, ohne weitere Installation.'),
      n ? h('div', { class: 'row' }, h('button', { class: 'primary', onclick: useSonar }, 'Sonar verwenden'))
        : h('p', {}, 'Gerade nicht gefunden. Öffne SteelSeries GG, schalte Sonar ein und such dann nochmal.')),
    way('Discord-Bildschirmübertragung', !n, h('p', {}, 'Geht sofort und ohne Admin-Rechte. In Discord auf „Bildschirm teilen“ gehen, das Chemboard-Fenster wählen und den Ton mit übertragen. Die anderen hören Sounds und, mit „Für Bildschirmübertragung“ im Tab Musik, auch deine Musik. Deine Stimme läuft normal ohne Effekt über Discord.')),
    way('VB-CABLE', false, h('p', {}, 'Mit Stimmeffekten, ohne SteelSeries. Braucht einmal Admin-Rechte, Chemboard selbst nie. VB-CABLE kommt von www.vb-cable.com und läuft auf Spendenbasis, jede Unterstützung ist dort willkommen.'),
      h('div', { class: 'row' }, h('button', { onclick: () => installCable() }, 'Mit Admin-Rechten einrichten')), h('p', { class: 'muted' }, 'Oder von Hand:'),
      h('ol', {}, h('li', {}, 'Seite öffnen und das ZIP für Windows herunterladen.'), h('li', {}, 'ZIP entpacken, dann Rechtsklick auf VBCABLE_Setup_x64 und „Als Administrator ausführen“.'), h('li', {}, 'Treiber installieren und den PC neu starten.')),
      h('div', { class: 'row' }, h('button', { onclick: () => chem.help('cable') }, 'VB-CABLE öffnen'))),
    way('Stereomix', false, h('p', {}, 'Geht nur, wenn deine Soundkarte es anbietet und deine Kopfhörer per USB oder Bluetooth laufen.'),
      sm ? h('div', { class: 'row' }, h('button', { onclick: useMix }, 'Stereomix verwenden'))
        : [h('p', {}, 'Noch nicht aktiv. Öffne die Aufnahmegeräte, Rechtsklick in die Liste, „Deaktivierte Geräte anzeigen“, dann „Stereomix“ aktivieren. Steht es nicht da, kann dein PC es nicht.'),
          h('div', { class: 'row' }, h('button', { onclick: () => chem.recording() }, 'Aufnahmegeräte öffnen'))])];
}
