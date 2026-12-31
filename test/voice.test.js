// Prüft die Stimm-Engine ohne Browser: Tonhöhe, Formanten, Pegel, Rechenzeit.
const fs = require('fs'), path = require('path'), assert = require('assert');
const SR = 48000; let Proc;
new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', fs.readFileSync(path.join(__dirname, '../renderer/voice-processor.js'), 'utf8'))(
  class { constructor() { this.port = { postMessage() {} }; } }, (_, c) => { Proc = c; }, SR);
function vowel(f0, sec) { // Impulsfolge durch zwei Resonatoren (700/1200 Hz)
  const n = SR * sec, x = new Float32Array(n); let ph = 0;
  for (let i = 0; i < n; i++) { ph += f0 * (1 + 0.02 * Math.sin(i / SR * 9)) / SR; if (ph >= 1) { ph--; x[i] = 1; } }
  for (const [F, B] of [[700, 90], [1200, 110]]) {
    const r = Math.exp(-Math.PI * B / SR), a = 2 * r * Math.cos(2 * Math.PI * F / SR), b = -r * r; let y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) { const y = x[i] * (1 - r) + a * y1 + b * y2; y2 = y1; y1 = y; x[i] = y; }
  }
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); return x.map(v => v / m * 0.5);
}
function run(x, params) {
  const p = new Proc(); Object.assign(p.p, { on: true }, params); const y = new Float32Array(x.length);
  for (let i = 0; i + 128 <= x.length; i += 128) { const o = new Float32Array(128); p.process([[x.subarray(i, i + 128)]], [[o]]); y.set(o, i); }
  return y;
}
function f0(y) {
  const s = y.length >> 1, w = 4096; let best = 0; const c = [];
  for (let l = 60; l < 960; l++) { let a = 0, e = 1e-9, g = 1e-9; for (let i = 0; i < w; i++) { a += y[s + i] * y[s + i + l]; e += y[s + i] ** 2; g += y[s + i + l] ** 2; } c[l] = a / Math.sqrt(e * g); best = Math.max(best, c[l]); }
  for (let l = 61; l < 959; l++) if (c[l] > best * 0.93 && c[l] >= c[l - 1] && c[l] >= c[l + 1]) return SR / l;
}
const rms = y => Math.sqrt(y.slice(SR / 2).reduce((a, v) => a + v * v, 0) / (y.length - SR / 2));
function centroid(y) { let n = 0, d = 0; for (let f = 200; f < 4000; f += 25) { let r = 0, i = 0; for (let k = 0; k < 8192; k++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * k / 8192), v = y[SR + k] * w; r += v * Math.cos(2 * Math.PI * f * k / SR); i += v * Math.sin(2 * Math.PI * f * k / SR); } const m = r * r + i * i; n += f * m; d += m; } return n / d; }

for (const base of [95, 130, 220]) {
  const x = vowel(base, 2);
  for (const st of [-8, -4, 0.01, 4, 7, 12]) {
    const y = run(x, { pitch: st }), want = f0(x) * 2 ** (st / 12), got = f0(y), cents = 1200 * Math.log2(got / want), db = 20 * Math.log10(rms(y) / rms(x));
    console.log(`${base} Hz ${st >= 0 ? '+' : ''}${st} HT: ${got.toFixed(1)} Hz (Soll ${want.toFixed(1)}), Pegel ${db.toFixed(1)} dB, Klangschwerpunkt ${centroid(y).toFixed(0)}/${centroid(x).toFixed(0)}`);
    assert(Math.abs(cents) < 60, 'Tonhöhe daneben'); assert(Math.abs(db) < 6, 'Pegel daneben');
  }
}
const x = vowel(130, 2), c0 = centroid(run(x, { pitch: .01 }));
for (const f of [-5, 5]) { const y = run(x, { formant: f }); console.log(`Formant ${f}: Schwerpunkt x${(centroid(y) / c0).toFixed(2)} (Soll x${(2 ** (f / 12)).toFixed(2)}), Ton ${f0(y).toFixed(0)} Hz`); assert(Math.abs(Math.log2(centroid(y) / c0) * 12 - f) < 2.5); assert(Math.abs(f0(y) - f0(x)) < 6); }
const r = f0(run(vowel(170, 2), { robot: 100 })); console.log('Roboter 100 Hz:', r.toFixed(1)); assert(Math.abs(r - 100) < 2);
for (const p of [{ whisper: 1 }, { ring: 1 }, { crush: 1 }, { drive: 1 }, { pitch: 12, formant: 12 }, { pitch: -12, formant: -9 }]) { const y = run(x, p); assert(y.every(Number.isFinite)); console.log(JSON.stringify(p), 'Pegel', rms(y).toFixed(3)); }
for (const [base, want] of [[125, 123.47], [212, 220]]) { const g = f0(run(vowel(base, 2), { tune: 1 })); console.log(`Autotune ${base} Hz -> ${g.toFixed(1)} Hz (nächste Note ${want})`); assert(Math.abs(1200 * Math.log2(g / want)) < 25); }
// Limiter: lauter Mix bleibt unter -1 dB, leiser Ton bleibt unverändert
let Lim; new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', fs.readFileSync(path.join(__dirname, '../renderer/limiter.js'), 'utf8'))(class { constructor() { this.port = {}; } }, (_, c) => { Lim = c; }, SR);
const lim = (x) => { const p = new Lim(), y = new Float32Array(x.length); for (let i = 0; i + 128 <= x.length; i += 128) { const o = [new Float32Array(128), new Float32Array(128)]; p.process([[x.subarray(i, i + 128)]], [o]); y.set(o[0], i); } return y; };
const mk = (n, f) => Float32Array.from({ length: SR * 2 }, (_, i) => f(i / SR)), hot = lim(mk(0, t => Math.sin(2 * Math.PI * 90 * t) * (t > .5 ? 2.5 : .3) + (Math.random() - .5) * (t > 1 ? 3 : 0))), max = hot.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
const soft = mk(0, t => Math.sin(2 * Math.PI * 200 * t) * .5), out = lim(soft); let err = 0; for (let i = 200; i < SR; i++) err = Math.max(err, Math.abs(out[i + 96] - soft[i]));
console.log('Limiter: Spitze', max.toFixed(3), 'Abweichung bei leisem Ton', err.toExponential(1)); assert(max <= .8901); assert(err < 1e-3);
// Musik: jede Ausgangslautstärke landet auf derselben Lautheit, Pausen werden nicht hochgezogen
let Lev; new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', fs.readFileSync(path.join(__dirname, '../renderer/leveler.js'), 'utf8'))(class { constructor() { this.port = { postMessage() {} }; } }, (_, c) => { Lev = c; }, SR);
const song = (sec, vol) => Float32Array.from({ length: SR * sec }, (_, i) => { const t = i / SR, beat = Math.exp(-(t % .5) * 6); return vol * (.35 * beat * Math.sin(2 * Math.PI * 60 * t) + .12 * (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 660 * t)) + .05 * beat * (Math.random() - .5)); });
const level = (p, x) => { const y = new Float32Array(x.length); for (let i = 0; i + 128 <= x.length; i += 128) { const s = x.subarray(i, i + 128), o = [new Float32Array(128), new Float32Array(128)]; p.process([[s, s]], [o]); y.set(o[0], i); } return y; };
const tail = y => { const s = y.subarray(y.length - 2 * SR); return 20 * Math.log10(Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length)); }, outs = [];
for (const v of [1, .1, .02, .006]) { const x = song(6, v), y = level(new Lev(), x); outs.push(tail(y)); console.log(`Musik bei ${(20 * Math.log10(v)).toFixed(0)} dB: Eingang ${tail(x).toFixed(1)} dB, Ausgang ${tail(y).toFixed(1)} dB, nach 0,5 s ${tail(level(new Lev(), song(2.5, v)).subarray(0, 2.5 * SR)).toFixed(1)} dB`); }
assert(Math.max(...outs) - Math.min(...outs) < 3, 'Musik nicht gleich laut');
{ const p = new Lev(); level(p, song(5, .02)); const g = p.gain; level(p, new Float32Array(SR * 5)); assert(Math.abs(p.gain - g) < .1, 'Pause verändert Verstärkung'); const y = level(p, song(1, 1)); assert(p.gain < 6, 'Zu langsam leiser: ' + p.gain); console.log('Nach Lautstärkesprung', p.gain.toFixed(1), 'dB Verstärkung'); }
const t = Date.now(); run(vowel(110, 10), { pitch: -5, formant: -3 }); console.log(`Rechenlast: ${((Date.now() - t) / 100).toFixed(1)} % eines Kerns`);
