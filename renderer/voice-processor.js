// Chemboard-Stimme: Echtzeit-PSOLA. Tonhöhe und Klangfarbe (Formanten) sind getrennt regelbar.
const RING = 16384, MASK = RING - 1, DELAY = 1800;

// Autotune: Abstand zur nächsten Note der C-Dur-Tonleiter in Halbtönen
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12];
function snap(note) { const o = Math.floor(note / 12) * 12, x = note - o; let b = 0; for (const s of SCALE) if (Math.abs(s - x) < Math.abs(b - x)) b = s; return b - x; }

class VoiceProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.inp = new Float32Array(RING);
    this.out = new Float32Array(RING);
    this.dec = new Float32Array(1024);          // vierfach reduziertes Signal zur Tonhöhenerkennung
    this.decPos = 0; this.decAcc = 0; this.decN = 0; this.lp = 0; this.lp2 = 0;
    this.W = RING;                              // absolute Schreibposition
    this.period = sampleRate / 150; this.voiced = false;
    this.marks = [RING]; this.next = RING + 256; this.sinceDetect = 0;
    this.wet = 0; this.env = 0; this.gateGain = 0; this.hold = 0;
    this.phRing = 0; this.phVib = 0; this.crushHold = 0; this.crushCount = 0; this.level = 0; this.blocks = 0;
    this.p = { on: false, pitch: 0, formant: 0, robot: 0, whisper: 0, tune: 0, vibrato: 0, vibRate: 5, ring: 0, ringHz: 60, crush: 0, drive: 0, gate: -60 };
    this.port.onmessage = e => Object.assign(this.p, e.data);
  }

  detect() {
    const d = this.dec, n = 1024, sr = sampleRate / 4, win = 360;
    const minL = Math.floor(sr / 500), maxL = Math.ceil(sr / 75), end = this.decPos;
    const at = i => d[(end - 1 - i + n * 2) & (n - 1)];
    const b = new Float32Array(win + maxL + 1);
    for (let i = 0; i < b.length; i++) b[i] = at(i);
    let e0 = 1e-9; for (let i = 0; i < win; i++) e0 += b[i] * b[i];
    if (e0 / win < 1e-7) { this.voiced = false; return; }
    const c = new Float32Array(maxL + 2); let best = 0;
    let e1 = 1e-9; for (let i = 0; i < win; i++) e1 += b[i + minL - 1] ** 2;
    for (let l = minL; l <= maxL; l++) {
      e1 += b[l + win - 1] ** 2 - b[l - 1] ** 2;
      let s = 0; for (let i = 0; i < win; i++) s += b[i] * b[i + l];
      c[l] = s / Math.sqrt(e0 * Math.max(e1, 1e-9)); if (c[l] > best) best = c[l];
    }
    this.voiced = best > 0.55;
    if (!this.voiced) return;
    for (let l = minL + 1; l < maxL; l++) {
      if (c[l] >= best * 0.88 && c[l] >= c[l - 1] && c[l] >= c[l + 1]) {
        const den = c[l - 1] - 2 * c[l] + c[l + 1], off = den ? 0.5 * (c[l - 1] - c[l + 1]) / den : 0;
        const P = (l + off) * 4;
        this.period = Math.abs(P / this.period - 1) < 0.25 ? this.period * 0.4 + P * 0.6 : P;
        return;
      }
    }
  }

  // Marken im Abstand einer Stimmperiode, per Kreuzkorrelation phasengleich ausgerichtet
  extendMarks() {
    const x = this.inp;
    for (;;) {
      const P = this.voiced ? this.period : sampleRate / 180, last = this.marks[this.marks.length - 1];
      if (last + 1.75 * P + 2 > this.W) break;
      let m = Math.round(last + P);
      if (this.voiced) {
        const r = Math.round(P * 0.2), h = Math.round(P / 2); let bs = -Infinity, bm = m;
        for (let o = -r; o <= r; o += 2) {
          let s = 0, e = 1e-9;
          for (let k = -h; k < h; k += 4) { const v = x[(m + o + k) & MASK]; s += v * x[(last + k) & MASK]; e += v * v; }
          s /= Math.sqrt(e); if (s > bs) { bs = s; bm = m + o; }
        }
        m = bm;
      }
      this.marks.push(m); if (this.marks.length > 128) this.marks.splice(0, 64);
    }
  }

  synth(blockStart) {
    const p = this.p, x = this.inp, y = this.out;
    const f = Math.pow(2, p.formant / 12);
    for (;;) {
      const P = Math.min(this.voiced ? this.period : sampleRate / 180, sampleRate / 75);
      let half = Math.min(P / f, 1050), Ps = P;
      if (p.robot > 0) Ps = sampleRate / p.robot;
      else if (this.voiced) {
        let st = p.pitch;
        if (p.tune) st += p.tune * snap(69 + 12 * Math.log2(sampleRate / P / 440) + st);
        if (p.vibrato) st += p.vibrato * Math.sin(this.phVib);
        Ps = P / Math.pow(2, st / 12);
      }
      const whisper = Math.random() < p.whisper;
      if (whisper) { Ps = sampleRate * (0.0015 + Math.random() * 0.002); half = Math.min(half, sampleRate * 0.006); }
      if (this.next - half >= this.W) break;
      const want = this.next - DELAY; let a = this.marks[this.marks.length - 1];
      for (let i = this.marks.length - 1; i >= 0; i--) { if (Math.abs(this.marks[i] - want) <= Math.abs(a - want)) a = this.marks[i]; else break; }
      if (whisper) a += (Math.random() - 0.5) * P;
      const o = half / Ps; let g = o > 1 ? Math.pow(o, -0.7) : Math.pow(o, -0.4); if (whisper && Math.random() < 0.5) g = -g;
      const c = this.next, s0 = Math.max(Math.ceil(c - half), blockStart), s1 = Math.floor(c + half);
      for (let n = s0; n <= s1; n++) {
        const r = n - c, pos = a + r * f, i = Math.floor(pos), t = pos - i;
        const v = x[i & MASK] * (1 - t) + x[(i + 1) & MASK] * t;
        y[n & MASK] += g * v * (0.5 + 0.5 * Math.cos(Math.PI * r / half));
      }
      this.phVib += 2 * Math.PI * p.vibRate * Ps / sampleRate;
      this.next += Math.max(Ps, 24);
    }
  }

  process(inputs, outputs) {
    const src = inputs[0] && inputs[0][0], dst = outputs[0][0], N = dst.length, p = this.p, start = this.W;
    const thr = Math.pow(10, p.gate / 20); let peak = 0;
    for (let i = 0; i < N; i++) {
      let s = src ? src[i] : 0; const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      this.env = Math.max(abs, this.env * 0.9995);
      if (this.env > thr) this.hold = sampleRate * 0.15; else if (this.hold > 0) this.hold--;
      this.gateGain += ((this.hold > 0 || p.gate <= -60 ? 1 : 0) - this.gateGain) * 0.004;
      s *= this.gateGain;
      this.inp[(start + i) & MASK] = s;
      this.lp += 0.22 * (s - this.lp); this.lp2 += 0.22 * (this.lp - this.lp2);
      if (++this.decN === 4) { this.dec[this.decPos] = this.lp2; this.decPos = (this.decPos + 1) & 1023; this.decN = 0; }
    }
    this.W += N;
    if ((this.sinceDetect += N) >= 512) { this.detect(); this.sinceDetect = 0; }
    this.extendMarks(); this.synth(start);

    const shift = p.on && (p.pitch || p.formant || p.robot || p.whisper || p.vibrato || p.tune) ? 1 : 0;
    for (let i = 0; i < N; i++) {
      const k = (start + i) & MASK;
      this.wet += (shift - this.wet) * 0.002;
      let s = this.inp[k] * (1 - this.wet) + this.out[k] * this.wet; this.out[k] = 0;
      if (p.on) {
        if (p.ring) { this.phRing += p.ringHz / sampleRate; if (this.phRing > 1) this.phRing--; s = s * (1 - p.ring) + s * Math.sin(2 * Math.PI * this.phRing) * p.ring * 1.4; }
        if (p.drive) { const g = 1 + p.drive * 24; s = Math.tanh(s * g) / Math.pow(g, 0.55); }
        if (p.crush) {
          if (--this.crushCount <= 0) { const q = Math.pow(2, 12 - p.crush * 9); this.crushHold = Math.round(s * q) / q; this.crushCount = 1 + Math.round(p.crush * 15); }
          s = this.crushHold;
        }
      }
      dst[i] = s;
    }
    this.level = Math.max(peak, this.level * 0.9);
    if (++this.blocks % 12 === 0) this.port.postMessage({ level: this.level, open: this.gateGain > 0.5, hz: this.voiced ? sampleRate / this.period : 0 });
    return true;
  }
}
registerProcessor('chem-voice', VoiceProcessor);
