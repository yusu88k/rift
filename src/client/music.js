// Procedural soundtrack (no downloads): a synthwave loop for the lobby and a
// quiet per-theme ambience bed in matches. Notes are scheduled slightly ahead
// on the AudioContext clock (lookahead scheduler), so timing never depends on
// the frame rate. Everything routes through its own gain -> audio.master.

const BPM = 104;
const STEP = 60 / BPM / 4;           // 16th note
const LOOKAHEAD = 0.12;
// Am - F - C - G, one bar each (MIDI roots and chord tones).
const PROG = [
  { root: 45, chord: [57, 60, 64] },
  { root: 41, chord: [53, 57, 60] },
  { root: 48, chord: [55, 60, 64] },
  { root: 43, chord: [55, 59, 62] },
];
const ARP = [0, 1, 2, 1, 0, 2, 1, 2];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

const AMBIENCE = {
  day: { freq: 500, q: 0.4, gain: 0.05 },        // light wind
  sunset: { freq: 380, q: 0.5, gain: 0.06 },
  desert: { freq: 900, q: 0.3, gain: 0.07, gust: true },
  night: { freq: 160, q: 0.8, gain: 0.08, hum: 55 }, // city hum below
};

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.musicVol = 0.5;
    this.mode = 'off';           // 'menu' | 'match' | 'off'
    this.theme = 'day';
    this.timer = null;
  }

  _ensure() {
    const a = this.audio;
    if (!a.ctx || this.out) return !!a.ctx;
    const ctx = a.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(a.master);
    // Gentle echo for the arpeggio.
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = STEP * 3;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(wet).connect(this.out);
    this.amb = ctx.createGain();
    this.amb.gain.value = 0;
    this.amb.connect(a.master);
    return true;
  }

  setVolume(v) {
    this.musicVol = v;
    if (this.out && this.mode === 'menu') this.out.gain.setTargetAtTime(v * 0.55, this.audio.ctx.currentTime, 0.2);
  }

  // Lobby music on, ambience off (or the reverse in a match).
  play(mode, theme = this.theme) {
    if (!this._ensure()) { this.mode = mode; this.theme = theme; return; }
    const ctx = this.audio.ctx, t = ctx.currentTime;
    this.mode = mode;
    if (mode === 'menu') {
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setTargetAtTime(this.musicVol * 0.55, t, 0.6);
      if (!this.timer) { this.next = t + 0.1; this.step = 0; this.timer = setInterval(() => this._tick(), 40); }
      this._ambience(null);
    } else {
      this.out.gain.setTargetAtTime(0, t, 0.25);
      setTimeout(() => { if (this.mode !== 'menu') { clearInterval(this.timer); this.timer = null; } }, 1200);
      this._ambience(mode === 'match' ? theme : null);
    }
  }

  _ambience(theme) {
    const ctx = this.audio.ctx, t = ctx.currentTime;
    if (this.ambSrc) {
      const old = this.ambSrc;
      this.amb.gain.setTargetAtTime(0, t, 0.3);
      setTimeout(() => old.forEach(n => { try { n.stop(); } catch { /* already stopped */ } }), 1500);
      this.ambSrc = null;
    }
    if (!theme) return;
    this.theme = theme;
    const p = AMBIENCE[theme] || AMBIENCE.day;
    const src = ctx.createBufferSource();
    src.buffer = this.audio.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = p.freq; f.Q.value = p.q;
    const g = ctx.createGain(); g.gain.value = 1;
    src.connect(f).connect(g).connect(this.amb);
    const nodes = [src];
    // Slow gusts: an LFO on the filter cutoff.
    const lfo = ctx.createOscillator(); lfo.frequency.value = p.gust ? 0.11 : 0.05;
    const lg = ctx.createGain(); lg.gain.value = p.freq * (p.gust ? 0.7 : 0.35);
    lfo.connect(lg).connect(f.frequency);
    nodes.push(lfo);
    if (p.hum) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = p.hum;
      const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 140;
      const og = ctx.createGain(); og.gain.value = 0.25;
      o.connect(of).connect(og).connect(this.amb);
      nodes.push(o);
    }
    for (const n of nodes) n.start();
    this.ambSrc = nodes;
    this.amb.gain.setTargetAtTime(p.gain, t, 1.2);
  }

  _tick() {
    const ctx = this.audio.ctx;
    if (!ctx || ctx.state !== 'running') return;
    while (this.next < ctx.currentTime + LOOKAHEAD) {
      this._note(this.step, this.next);
      this.next += STEP;
      this.step = (this.step + 1) % (16 * PROG.length);
    }
  }

  _note(step, t) {
    const ctx = this.audio.ctx;
    const bar = PROG[Math.floor(step / 16)], s = step % 16;
    const env = (node, peak, a, d) => {
      node.gain.setValueAtTime(0.0001, t);
      node.gain.linearRampToValueAtTime(peak, t + a);
      node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    };
    // Kick on quarters, soft clap on 2 and 4, hats on off-16ths.
    if (s % 4 === 0) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      env(g, 0.55, 0.003, 0.22); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.3);
    }
    if (s === 4 || s === 12) this._noiseHit(t, 1800, 0.12, 0.18, 'bandpass');
    if (s % 2 === 1) this._noiseHit(t, 7000, 0.035, 0.05, 'highpass');
    // Bass: 8ths on the root, octave jump on the "and" of 4.
    if (s % 2 === 0) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = hz(bar.root + (s === 14 ? 12 : 0));
      f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 4;
      env(g, 0.2, 0.005, STEP * 1.8); o.connect(f).connect(g).connect(this.out); o.start(t); o.stop(t + STEP * 2.2);
    }
    // Arpeggio (with echo).
    const n = bar.chord[ARP[s % 8]] + (s >= 8 ? 12 : 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = hz(n);
    env(g, 0.07, 0.004, STEP * 1.6);
    o.connect(g); g.connect(this.out); g.connect(this.delay);
    o.start(t); o.stop(t + STEP * 2);
    // Pad: once per bar, detuned saws through a slow filter.
    if (s === 0) {
      for (const [i, m] of bar.chord.entries()) {
        for (const det of [-7, 7]) {
          const p = ctx.createOscillator(), pg = ctx.createGain(), pf = ctx.createBiquadFilter();
          p.type = 'sawtooth'; p.frequency.value = hz(m - 12); p.detune.value = det + i;
          pf.type = 'lowpass'; pf.frequency.setValueAtTime(500, t); pf.frequency.linearRampToValueAtTime(1300, t + STEP * 8); pf.frequency.linearRampToValueAtTime(600, t + STEP * 16);
          pg.gain.setValueAtTime(0.0001, t); pg.gain.linearRampToValueAtTime(0.022, t + 0.4); pg.gain.setValueAtTime(0.022, t + STEP * 14); pg.gain.linearRampToValueAtTime(0.0001, t + STEP * 16);
          p.connect(pf).connect(pg).connect(this.out); p.start(t); p.stop(t + STEP * 16 + 0.05);
        }
      }
    }
  }

  _noiseHit(t, freq, gain, dur, type) {
    const ctx = this.audio.ctx;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.audio.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }
}
