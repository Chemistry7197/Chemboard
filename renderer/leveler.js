// Bringt Musik automatisch auf eine feste Lautheit, egal wie leise das Programm eingestellt ist.
// Windows liefert den Ton erst hinter dem Lautstärkeregler, deshalb muss hier stark verstärkt werden.
const TARGET = -16, MAX = 46, MIN = -14, SILENT = -75;   // dB

class Leveler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = true; this.gain = 0; this.cur = 1;         // gain in dB, cur linear
    this.ms = 0; this.n = 0; this.heard = 0;             // geglättete Energie, Fensterzähler, Sekunden mit Ton
    this.f = [[0, 0, 0], [0, 0, 0]]; this.blocks = 0; this.db = -120;
    this.kHi = (x => x / (x + 1))(2 * Math.PI * 1500 / sampleRate); this.kLo = 1 - 2 * Math.PI * 40 / sampleRate;
    this.port.onmessage = e => { if ('on' in e.data) this.on = e.data.on; };
  }
  process(inputs, outputs) {
    const a = inputs[0], o = outputs[0], n = o[0].length, dt = n / sampleRate; let e = 0;
    for (let c = 0; c < a.length && c < 2; c++) {        // gehörrichtig gewichtet messen
      const x = a[c], s = this.f[c];
      for (let i = 0; i < n; i++) { s[0] += this.kHi * (x[i] - s[0]); const y = x[i] + .58 * (x[i] - s[0]); s[2] = this.kLo * (s[2] + y - s[1]); s[1] = y; e += s[2] * s[2]; }
    }
    e /= n * Math.max(1, a.length);
    const loud = 10 * Math.log10(e + 1e-12) > SILENT;
    if (loud) {                                          // Pausen zählen nicht, sonst würde Stille hochgezogen
      this.n = Math.min(this.n + dt, 1.5); this.heard += dt; this.ms += (e - this.ms) * Math.min(1, dt / Math.max(dt, this.n)); this.quiet = 0;
    } else if ((this.quiet = (this.quiet || 0) + dt) > 1.5) { this.n = 0; this.heard = 0; } // neuer Titel: schnell neu einmessen
    this.db = loud || this.quiet < 1 ? 10 * Math.log10(this.ms + 1e-12) - .69 : -120;
    if (loud && this.heard > .05) {
      const want = Math.max(MIN, Math.min(MAX, TARGET - this.db)), d = want - this.gain;
      const rate = d < 0 ? (d < -6 ? 60 : 6) : this.heard < 1.5 ? 120 : d > 10 ? 12 : d > 2 ? 2 : 0; // dB pro Sekunde
      this.gain += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    }
    const to = this.on ? Math.pow(10, this.gain / 20) : 1, step = (to - this.cur) / n;
    for (let c = 0; c < o.length; c++) { const x = a[c] || a[0]; if (x) for (let i = 0; i < n; i++) o[c][i] = x[i] * (this.cur + step * (i + 1)); }
    this.cur = to;
    if (++this.blocks % 40 === 0) this.port.postMessage({ db: this.db, gain: this.on ? this.gain : 0 });
    return true;
  }
}
registerProcessor('chem-level', Leveler);
