// Gespeicherter Zustand, Sound-Bibliothek und die Ton-Engine
import { Engine } from './audio.js';
import { chem, ok, guard, emit } from './ui.js';

export const COLORS = {
  Reaktion: '#ffd24a', Comedy: '#ff9d5c', Alarm: '#ff7d6e', Game: '#6fc0f5', 'Sci-Fi': '#5fdcd2', Labor: '#b5e05a',
  Natur: '#6fce7e', Horror: '#b99cf0', Musik: '#ff9ecb', Alltag: '#e0c48c', Eigene: '#f1fbe6',
};
export const CATS = Object.keys(COLORS);
export const engine = new Engine();
export const S = {}, lib = { builtin: [] };

const token = () => crypto.randomUUID() + crypto.randomUUID();
const DEFAULT = () => ({
  v: 3, over: {}, own: [], boards: [], mixes: [], uploads: {}, stats: {}, vkeys: {}, mods: {}, client: crypto.randomUUID(), admin: token(),
  voice: { id: 'p:Normal', p: {}, on: false },
  set: {
    mic: null, out: null, mon: null, noise: true, auto: false, clear: false, gate: -60, duck: false, single: false, again: 'neu', even: true,
    tray: false, muted: false, self: false, vVoice: 1, vMusic: 1, musicOn: true, musicDuck: false, musicEven: true, musicSelf: false, discord: true, vSounds: .8, vMon: .7,
    size: 112, sort: 'gruppe', keys: {}, by: '', server: '', host: false, hostOpen: false, seen: false,
  },
});
export async function loadState() {
  const d = await chem.load(), base = DEFAULT(), old = d && d.v ? d : {};
  Object.assign(S, base, old, { v: 3, set: { ...base.set, ...old.set } });
  if (old.v < 3) Object.assign(S.set, { vMusic: 1, musicDuck: false }); // vor 2.1 war Musik viel zu leise eingestellt
  for (const [id, u] of Object.entries(S.uploads)) if (typeof u === 'string') S.uploads[id] = { key: u, name: '' }; // Stand vor 2.0
  lib.builtin = await (await fetch('../assets/sounds/index.json')).json();
}
let saveT = 0;
export const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; chem.save(JSON.stringify(S)); }, 300); };
addEventListener('beforeunload', () => { if (saveT) chem.saveSync(JSON.stringify(S)); });

export const all = () => [...S.own, ...lib.builtin].map(s => ({ vol: 1, ...s, ...S.over[s.id] })).filter(s => !s.hidden);
export const get = id => all().find(s => s.id === id);
export const isOwn = id => S.own.some(o => o.id === id);
export const patch = (id, p) => { S.over[id] = { ...S.over[id], ...p }; save(); };
export const lengthOf = s => ((s.end > (s.start || 0) ? s.end : s.dur) - (s.start || 0)) / (s.rate || 1);

export const load = s => engine.buffer(s.id, async () => s.file
  ? new Uint8Array(ok(await chem.readFile(s.file))).slice().buffer
  : (await fetch(`../assets/sounds/${s.id}.ogg`)).arrayBuffer());

export const play = guard(async (id, toOut = true) => {
  const s = get(id); if (!s) return;
  if (engine.playing.has(id) && (s.loop || S.set.again === 'stopp')) return engine.stop(id);
  let b; try { b = await load(s); } catch { throw new Error(`„${s.name}“ lässt sich nicht abspielen. Die Datei fehlt oder ist beschädigt.`); }
  if (S.set.single) engine.stopAll();
  engine.play(id, b, { ...s, toOut });
  if (toOut) { const t = S.stats[id] || { n: 0 }; S.stats[id] = { n: t.n + 1, t: Date.now() }; save(); }
});

export async function addOwn(bytes, name, ext, extra = {}) {
  bytes = new Uint8Array(bytes); if (bytes.length > 50e6) throw new Error(`„${name}“ ist größer als 50 MB.`);
  let b; try { b = await engine.out.decodeAudioData(bytes.slice().buffer); } catch { throw new Error(`„${name}“ ist keine Audiodatei, die Chemboard lesen kann.`); }
  const file = ok(await chem.addFile(bytes, ext)), s = { id: 'o' + file.split('.')[0], name: name.trim().slice(0, 40) || 'Ohne Namen', cat: 'Eigene', file, dur: b.duration, ...extra };
  S.own.unshift(s); save(); return s;
}
export async function removeOwn(id) {
  const s = S.own.find(o => o.id === id); if (!s) return;
  engine.stop(id); engine.forget(id); ok(await chem.deleteFile(s.file));
  S.own = S.own.filter(o => o.id !== id); delete S.over[id]; delete S.stats[id];
  for (const b of S.boards) b.ids = b.ids.filter(i => i !== id);
  save(); emit('keys');
}
