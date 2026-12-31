// Limiter mit Vorausschau: Nichts übersteuert, auch wenn Airhorn, Musik und Stimme zusammenkommen.
class Limiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = Math.round(sampleRate * 0.002);             // 2 ms Vorausschau
    this.ceil = 0.89;                                    // -1 dB
    this.buf = [new Float32Array(this.L), new Float32Array(this.L)];
    this.need = new Float32Array(this.L).fill(1);        // nötige Absenkung der letzten L Samples
    this.smooth = new Float32Array(this.L).fill(1); this.sum = this.L;
    this.i = 0; this.env = 1; this.min = 1; this.release = 1 - Math.exp(-1 / (sampleRate * 0.12));
  }
  process(inputs, outputs) {
    const a = inputs[0], o = outputs[0], n = o[0].length, L = this.L;
    const l = a[0], r = a[1] || a[0];
    for (let k = 0; k < n; k++) {
      const x = l ? l[k] : 0, y = r ? r[k] : 0, peak = Math.max(Math.abs(x), Math.abs(y)), i = this.i;
      const g = peak > this.ceil ? this.ceil / peak : 1, old = this.need[i];
      this.need[i] = g;
      if (g <= this.min) this.min = g; else if (old <= this.min) { let m = 1; for (let q = 0; q < L; q++) if (this.need[q] < m) m = this.need[q]; this.min = m; }
      this.env = Math.min(this.min, this.env + (1 - this.env) * this.release);
      this.sum += this.env - this.smooth[i]; this.smooth[i] = this.env;   // gleitender Mittelwert über das Fenster
      const gain = Math.min(1, this.sum / L);
      o[0][k] = this.buf[0][i] * gain; if (o[1]) o[1][k] = this.buf[1][i] * gain;
      this.buf[0][i] = x; this.buf[1][i] = y; this.i = i + 1 === L ? 0 : i + 1;
      if (this.i === 0) { let s = 0; for (let q = 0; q < L; q++) s += this.smooth[q]; this.sum = s; } // Rundungsfehler abbauen
    }
    return true;
  }
}
registerProcessor('chem-limit', Limiter);
