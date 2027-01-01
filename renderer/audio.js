// Zwei getrennte Wege: "out" geht ans virtuelle Mikrofon, "mon" auf die eigenen Kopfhörer.
export const VIRTUAL = /cable input|cable-[a-d] input|cable in |voicemeeter.*input|steam streaming microphone|virtual audio cable|line 1 \(virtual|wave link|vb-audio/i;
// Eingänge, die nur zurückspielen, was am PC läuft: nie als eigenes Mikrofon verwenden (Rückkopplung)
export const LOOP_IN = /cable output|cable-[a-d] output|voicemeeter out|steam streaming microphone|stereo ?mix|what u hear|sonar.*(stream|micro|mikro)/i;
export const STEREOMIX = /stereo ?mix|what u hear/i;
export const VOICE0 = {
  pitch: 0, formant: 0, robot: 0, whisper: 0, tune: 0, vibrato: 0, vibRate: 5, ring: 0, ringHz: 60, crush: 0, drive: 0,
  low: 20, high: 20000, chorus: 0, echo: 0, echoTime: 0.28, reverb: 0, room: 1.5,
};
const TARGET = -14;                    // Ziel-Lautheit für alle Sounds
const CACHE = 350e6;                   // höchstens so viel entpackter Ton im Speicher (Bytes)
const curve = v => v <= 0 ? 0 : v * v; // Regler gehörrichtig umrechnen
const peakOf = (an, buf) => { an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); return m; };

// Lautheit der lautesten 400 ms, gehörrichtig gefiltert (angelehnt an ITU-R BS.1770)
export function loudness(buffer) {
  const n = buffer.length, sr = buffer.sampleRate, win = Math.round(sr * .4), hop = Math.max(1, Math.round(sr * .05));
  const sums = new Float64Array(Math.ceil(n / hop) + 1); let peak = 0;
  const f = 1500 / sr * 2 * Math.PI, kHi = f / (f + 1), kLo = 1 - 2 * Math.PI * 40 / sr;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c); let lp = 0, hx = 0, hy = 0;
    for (let i = 0; i < n; i++) {
      const x = d[i]; if (x > peak) peak = x; else if (-x > peak) peak = -x;
      lp += kHi * (x - lp); const y = x + .58 * (x - lp);      // Höhen +4 dB
      hy = kLo * (hy + y - hx); hx = y;                        // Tiefbass weg
      sums[(i / hop) | 0] += hy * hy;
    }
  }
  const w = Math.max(1, Math.round(win / hop)); let s = 0, best = 0;
  for (let i = 0; i < sums.length; i++) { s += sums[i] - (i >= w ? sums[i - w] : 0); if (s > best) best = s; }
  return { lufs: -0.69 + 10 * Math.log10(best / (w * hop) / Math.max(1, buffer.numberOfChannels) + 1e-12), peak };
}

// Komplette Stimmkette. Läuft zweimal: für die anderen und für die Stimmprobe auf den Kopfhörern.
class VoiceChain {
  constructor(ctx) {
    const c = this.ctx = ctx, gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filter = (type, f, g = 0, q = .7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; b.Q.value = q; return b; };
    this.input = this.node = new AudioWorkletNode(c, 'chem-voice', { numberOfInputs: 1, outputChannelCount: [1] });
    this.node.port.onmessage = e => this.onlevel && this.onlevel(e.data);
    // Klarere Stimme: Rumpeln weg, Sprachbereich betonen, Lautstärke glätten
    this.plain = gain(1); this.clear = gain(0); const comp = c.createDynamicsCompressor();
    comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = .005; comp.release.value = .16;
    this.hp = filter('highpass', 20); this.lp = filter('lowpass', 20000);
    this.node.connect(this.plain).connect(this.hp);
    this.node.connect(filter('highpass', 85)).connect(filter('peaking', 300, -2, 1)).connect(filter('peaking', 3200, 3.5, .8)).connect(comp).connect(this.clear).connect(this.hp);
    this.bus = gain(1); this.hp.connect(this.lp).connect(this.bus);
    this.cho = gain(0);
    for (const [t, r, d] of [[.017, .7, .003], [.026, .9, .004], [.034, .53, .005]]) {
      const dl = c.createDelay(.1), l = c.createOscillator(), g = gain(d); dl.delayTime.value = t; l.frequency.value = r;
      l.connect(g).connect(dl.delayTime); l.start(); this.lp.connect(dl).connect(this.cho);
    }
    this.cho.connect(this.bus);
    this.echo = c.createDelay(1.5); this.echoSend = gain(0); this.echoFb = gain(0);
    this.bus.connect(this.echoSend).connect(this.echo).connect(this.echoFb).connect(this.echo);
    this.rev = c.createConvolver(); this.revSend = gain(0); this.bus.connect(this.revSend).connect(this.rev);
    this.output = gain(1); this.bus.connect(this.output); this.echo.connect(this.output); this.rev.connect(this.output);
  }
  set(params, on, gate = -60, clear = false) {
    const p = { ...VOICE0, ...params }, t = this.ctx.currentTime, to = (a, v) => a.setTargetAtTime(v, t, .02);
    const { low, high, chorus, echo, echoTime, reverb, room, ...dsp } = p;
    this.node.port.postMessage({ ...dsp, on, gate });
    to(this.plain.gain, clear ? 0 : 1); to(this.clear.gain, clear ? .8 : 0);
    to(this.hp.frequency, on ? low : 20); to(this.lp.frequency, on ? high : 20000); to(this.cho.gain, on ? chorus * .7 : 0);
    to(this.echo.delayTime, echoTime); to(this.echoSend.gain, on ? echo : 0); to(this.echoFb.gain, on ? Math.min(.75, echo * .8) : 0);
    to(this.revSend.gain, on ? reverb * 1.6 : 0);
    if (reverb && this.room !== room) { this.room = room; this.rev.buffer = this.hall(room); }
  }
  hall(sec) { // künstlicher Raum: abklingendes, nach hinten dumpfer werdendes Rauschen
    const n = Math.round(48000 * sec), b = this.ctx.createBuffer(2, n, 48000), pre = Math.min(960, n >> 3);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let z = 0;
      for (let i = pre; i < n; i++) { const x = (i - pre) / (n - pre); z += (.6 - .42 * x) * ((Math.random() * 2 - 1) - z); d[i] = z * Math.pow(1 - x, 2.6); }
    }
    return b;
  }
}

export class Engine extends EventTarget {
  async init() {
    const mk = () => new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }), o = this.out = mk(), m = this.mon = mk();
    await Promise.all([o, m].flatMap(c => [c.audioWorklet.addModule('voice-processor.js'), c.audioWorklet.addModule('limiter.js'), c.audioWorklet.addModule('leveler.js')]));
    const meter = c => { const a = c.createAnalyser(); a.fftSize = 1024; return a; };
    this.tmp = new Float32Array(1024);
    this.outMaster = o.createGain(); this.outMeter = meter(o); this.outMaster.connect(this.limiter(o)).connect(this.outMeter).connect(o.destination);
    this.monMaster = m.createGain(); this.monMeter = meter(m); this.monMaster.connect(this.limiter(m)).connect(this.monMeter).connect(m.destination);
    this.sndOut = o.createGain(); this.sndMeter = meter(o); this.sndOut.connect(this.sndMeter).connect(this.outMaster);
    this.sndMon = m.createGain(); this.sndMon.connect(this.monMaster);
    // Musik aus einem anderen Programm: erst auf feste Lautheit bringen, dann mischen.
    // Auf die eigenen Kopfhörer geht sie nur auf Wunsch (für die Bildschirmübertragung in Discord).
    this.musVol = o.createGain(); this.musDuck = o.createGain(); this.musMeter = meter(o); this.musVol.gain.value = 0;
    const leveler = c => new AudioWorkletNode(c, 'chem-level', { numberOfInputs: 1, outputChannelCount: [2] });
    this.musLev = leveler(o); this.musLev.port.onmessage = e => { this.musicInfo = e.data; };
    this.musLev.connect(this.musVol).connect(this.musDuck).connect(this.musMeter).connect(this.outMaster);
    this.musLevMon = leveler(m); this.musMon = m.createGain(); this.musMon.gain.value = 0; this.musLevMon.connect(this.musMon).connect(this.monMaster);
    // Stimme für die anderen
    this.voice = new VoiceChain(o); this.voiceVol = o.createGain(); this.duck = o.createGain();
    this.voice.onlevel = d => { this.mic = d; this.talkDuck(); };
    this.voice.output.connect(this.voiceVol).connect(this.duck).connect(this.outMaster);
    // Eigene Stimme mithören
    this.tap = o.createMediaStreamDestination(); this.voiceVol.connect(this.tap);
    this.selfGain = m.createGain(); this.selfGain.gain.value = 0; m.createMediaStreamSource(this.tap.stream).connect(this.selfGain).connect(this.monMaster);
    // Stimmprobe: aufgenommener Satz läuft in Schleife durch eine zweite Kette, nur auf den Kopfhörern
    this.probe = new VoiceChain(m); this.probe.output.connect(this.monMaster);
    this.playing = new Map(); this.buffers = new Map(); this.info = new WeakMap(); this.bytes = 0;
    o.resume(); m.resume();
  }
  limiter(c) { return new AudioWorkletNode(c, 'chem-limit', { numberOfInputs: 1, outputChannelCount: [2] }); }

  /* Geräte */
  async devices() {
    const l = await navigator.mediaDevices.enumerateDevices(), ok = d => d.deviceId && d.deviceId !== 'communications';
    return { ins: l.filter(d => d.kind === 'audioinput' && ok(d)), outs: l.filter(d => d.kind === 'audiooutput' && ok(d)) };
  }
  async setOut(id) { await this.out.setSinkId(id || { type: 'none' }); }
  async setMon(id) { await this.mon.setSinkId(!id || id === 'default' ? '' : id); }
  async setMic(id, { noise = true, auto = false } = {}) {
    const turn = this.micTurn = (this.micTurn || 0) + 1;
    this.stopMic();
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: id && id !== 'default' ? { exact: id } : undefined, noiseSuppression: noise, autoGainControl: auto, echoCancellation: false, channelCount: 1 },
    });
    if (turn !== this.micTurn) return s.getTracks().forEach(t => t.stop());
    this.stream = s; this.src = this.out.createMediaStreamSource(s); this.src.connect(this.voice.input);
  }
  stopMic() { if (this.src) this.src.disconnect(); if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.src = this.stream = null; }

  /* Stimme */
  setVoice(params, on, gate, clear) { this.voice.set(params, on, gate, clear); this.probe.set(params, on, -60, clear); }
  levels({ voice, sounds, monitor, self, muted, music, musicSelf, musicEven }) {
    this.micMuted = muted;
    const s = (g, v, c) => g.gain.setTargetAtTime(v, c.currentTime, .015);
    s(this.voiceVol, muted ? 0 : curve(voice), this.out); s(this.sndOut, curve(sounds), this.out); s(this.musVol, curve(music), this.out); s(this.musMon, musicSelf ? curve(music) : 0, this.mon);
    for (const l of [this.musLev, this.musLevMon]) l.port.postMessage({ on: musicEven });
    s(this.sndMon, curve(monitor), this.mon); s(this.selfGain, self ? 1 : 0, this.mon);
  }
  talkDuck() { // Musik leiser, solange du sprichst
    // Nur echte Stimme zählt: hat eine Tonhöhe und liegt deutlich über dem Grundrauschen
    const t = this.out.currentTime, l = this.mic.level, f = this.floor ?? l; this.floor = l < f ? l : Math.min(f * 1.004 + 1e-6, .2);
    if (this.mic.hz > 0 && l > Math.max(.04, this.floor * 4)) this.talkAt = t;
    const low = this.musicDuck && !this.micMuted && t - (this.talkAt ?? -9) < .7;
    if (low !== this.ducked) { this.ducked = low; this.musDuck.gain.setTargetAtTime(low ? .5 : 1, t, low ? .06 : .3); }
  }
  // Nimmt auf, bis stop() gerufen wird. processed: mit Stimmeffekt, sonst das rohe Mikrofon.
  record(processed = true) {
    const from = processed ? this.voice.output : this.src, dest = this.out.createMediaStreamDestination(); from.connect(dest);
    const r = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 }), chunks = [];
    r.ondataavailable = e => chunks.push(e.data); r.start();
    return () => new Promise(done => {
      r.onstop = async () => { try { from.disconnect(dest); } catch {} done(new Uint8Array(await new Blob(chunks).arrayBuffer())); }; r.stop();
    });
  }
  async setProbe(bytes) { this.probeBuf = await this.mon.decodeAudioData(bytes.slice().buffer); }
  playProbe() {
    this.stopProbe(); const n = this.mon.createBufferSource(); n.buffer = this.probeBuf; n.loop = true; n.connect(this.probe.input); n.start(); this.probeSrc = n;
  }
  stopProbe() { if (this.probeSrc) { this.probeSrc.stop(); this.probeSrc.disconnect(); this.probeSrc = null; } }

  /* Musik */
  async startMusic(onEnd) { // fragt den Ton an, den der Hauptprozess vorher ausgewählt hat
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
    this.stopMusic(); s.getVideoTracks().forEach(t => t.stop()); const a = s.getAudioTracks()[0]; if (!a) throw new Error('kein Ton');
    this.music = s; this.musicInfo = null;
    this.musSrc = this.out.createMediaStreamSource(new MediaStream([a])); this.musSrc.connect(this.musLev);
    this.musSrcMon = this.mon.createMediaStreamSource(new MediaStream([a])); this.musSrcMon.connect(this.musLevMon);
    a.onended = () => { if (this.music === s) { this.stopMusic(); onEnd(); } };
  }
  stopMusic() {
    for (const n of [this.musSrc, this.musSrcMon]) if (n) n.disconnect();
    if (this.music) this.music.getTracks().forEach(t => t.stop()); this.music = this.musSrc = this.musSrcMon = this.musicInfo = null;
  }

  /* Sounds */
  buffer(key, load) {
    let p = this.buffers.get(key); if (p) { this.buffers.delete(key); this.buffers.set(key, p); return p; } // zuletzt benutzte nach hinten
    p = load().then(a => this.out.decodeAudioData(a)).then(b => { p.size = b.length * b.numberOfChannels * 4; this.bytes += p.size; this.trim(); return b; });
    p.catch(() => this.buffers.delete(key)); this.buffers.set(key, p); return p;
  }
  trim() { for (const [k, p] of this.buffers) { if (this.bytes <= CACHE || this.buffers.size < 2) break; if (!p.size) continue; this.buffers.delete(k); this.bytes -= p.size; } }
  forget(key) { const p = this.buffers.get(key); if (p) { this.buffers.delete(key); this.bytes -= p.size || 0; } }
  evenGain(buf) { // alle Sounds gleich laut, ohne leise Dateien endlos hochzuziehen
    let g = this.info.get(buf);
    if (!g) { const { lufs, peak } = loudness(buf); g = Math.min(Math.pow(10, (TARGET - lufs) / 20), 6, 1.6 / Math.max(peak, .01)); this.info.set(buf, g); }
    return g;
  }
  play(key, buf, { vol = 1, loop = false, start = 0, end = 0, rate = 1, toOut = true, toMon = true } = {}) {
    this.stop(key);
    start = Math.max(0, Math.min(start, buf.duration - .02));
    const e = end > start ? Math.min(end, buf.duration) : buf.duration, len = Math.max(.02, e - start), even = this.even === false ? 1 : this.evenGain(buf);
    const h = { nodes: [], t0: this.mon.currentTime, len, loop, rate, duck: toOut, even };
    for (const [c, dest] of [...(toMon ? [[this.mon, this.sndMon]] : []), ...(toOut ? [[this.out, this.sndOut]] : [])]) {
      const n = c.createBufferSource(), g = c.createGain(), t = c.currentTime, v = curve(vol) * even; n.buffer = buf; n.playbackRate.value = rate; n.connect(g).connect(dest);
      if (start > 0) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .005); } else g.gain.value = v;
      if (loop) { n.loop = true; n.loopStart = start; n.loopEnd = e; n.start(0, start); } else {
        n.start(0, start, len); if (e < buf.duration - .01) { g.gain.setValueAtTime(v, t + Math.max(.006, len / rate - .008)); g.gain.linearRampToValueAtTime(0, t + len / rate); }
      }
      h.nodes.push([c, n, g]);
    }
    h.nodes[0][1].onended = () => { if (this.playing.get(key) === h) { this.playing.delete(key); this.changed(); } };
    this.playing.set(key, h); this.changed(); return h;
  }
  setVol(key, vol) { const h = this.playing.get(key); if (h) for (const [c, , g] of h.nodes) { g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(curve(vol) * h.even, c.currentTime, .01); } }
  progress(key) { const h = this.playing.get(key); if (!h) return 0; const t = (this.mon.currentTime - h.t0) * h.rate / h.len; return h.loop ? t % 1 : Math.min(1, t); }
  stop(key) {
    const h = this.playing.get(key); if (!h) return; this.playing.delete(key);
    for (const [c, n, g] of h.nodes) { n.onended = null; g.gain.cancelScheduledValues(0); g.gain.setTargetAtTime(0, c.currentTime, .012); n.stop(c.currentTime + .08); }
    this.changed();
  }
  stopAll() { for (const k of [...this.playing.keys()]) this.stop(k); }
  changed() {
    const loud = [...this.playing.values()].some(h => h.duck);
    this.duck.gain.setTargetAtTime(this.ducking && loud ? .25 : 1, this.out.currentTime, .05); this.dispatchEvent(new Event('change'));
  }
  level(which) { return peakOf(this[which + 'Meter'], this.tmp); }
  outLevel() { return this.level('out'); }
  musicLevel() { return this.level('mus'); }

  // Spielt einen Prüfton auf das gewählte Gerät und lauscht, an welchem Eingang er ankommt.
  async testRoute(only = () => true) {
    const ins = (await this.devices()).ins.filter(only), hz = 1234, found = [];
    const osc = this.out.createOscillator(), g = this.out.createGain(); osc.frequency.value = hz; g.gain.value = .25; osc.connect(g).connect(this.outMaster); osc.start();
    try {
      for (const d of ins.filter(i => i.deviceId !== 'default')) {
        let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch { continue; }
        const src = this.mon.createMediaStreamSource(s), an = this.mon.createAnalyser(); an.fftSize = 4096; src.connect(an); await new Promise(r => setTimeout(r, 500));
        const f = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(f); src.disconnect(); s.getTracks().forEach(t => t.stop());
        const bin = Math.round(hz / 48000 * 4096), peak = Math.max(...f.slice(bin - 2, bin + 3)), rest = [...f.slice(20, 400)].sort((a, b) => a - b)[190];
        if (peak > -70 && peak - rest > 25) found.push({ label: d.label, level: peak });
      }
    } finally { osc.stop(); }
    return found.sort((a, b) => b.level - a.level);
  }
}
