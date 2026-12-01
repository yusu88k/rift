// Web Audio: CC0 weapon recordings (public/audio) + procedural UI/movement
// sounds. Remote sounds are positional. Voices are capped.

const FILES = {
  'pistol-1': 'audio/pistol-1.wav', 'pistol-2': 'audio/pistol-2.wav',
  'smg-1': 'audio/smg-1.wav', 'smg-2': 'audio/smg-2.wav', 'smg-3': 'audio/smg-3.wav',
  'sniper-1': 'audio/sniper-1.wav', 'sniper-2': 'audio/sniper-2.wav',
  'reload-pistol': 'audio/reload-pistol.wav', 'reload-rifle': 'audio/reload-rifle.wav',
};

const SHOT = {
  rifle: { files: ['smg-1', 'smg-2', 'smg-3'], rate: 0.82, gain: 0.85, low: 0.5 },
  smg: { files: ['smg-1', 'smg-2', 'smg-3'], rate: 1.12, gain: 0.7, low: 0.15 },
  shotgun: { files: ['sniper-1', 'sniper-2'], rate: 0.72, gain: 1.0, low: 0.9 },
  sniper: { files: ['sniper-1', 'sniper-2'], rate: 0.95, gain: 1.0, low: 0.7 },
  pistol: { files: ['pistol-1', 'pistol-2'], rate: 1.05, gain: 0.75, low: 0.2 },
  burst: { files: ['smg-1', 'smg-2', 'smg-3'], rate: 0.74, gain: 0.85, low: 0.55 },
  akimbo: { files: ['pistol-1', 'pistol-2'], rate: 1.18, gain: 0.62, low: 0.15 },
};

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.volume = 0.7;
    this.voices = 0;
    this.maxVoices = 36;
    this.loaded = false;
  }

  async init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    // Gentle compression keeps bursts of gunfire from clipping.
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.15;
    this.master.connect(this.comp).connect(this.ctx.destination);
    this.noise = this._makeNoise();
    await Promise.all(Object.entries(FILES).map(async ([k, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.arrayBuffer();
        if (data.byteLength < 64) return;
        this.buffers.set(k, await this.ctx.decodeAudioData(data));
      } catch { /* procedural fallback */ }
    }));
    this.loaded = true;
  }

  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume(); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setListener(pos, fwd) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(pos.x, t); l.positionY.setValueAtTime(pos.y, t); l.positionZ.setValueAtTime(pos.z, t);
      l.forwardX.setValueAtTime(fwd.x, t); l.forwardY.setValueAtTime(fwd.y, t); l.forwardZ.setValueAtTime(fwd.z, t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  _makeNoise() {
    const len = this.ctx.sampleRate;
    const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _out(pos) {
    if (!pos) return this.master;
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 4;
    p.maxDistance = 200;
    p.rolloffFactor = 1.1;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(this.master);
    return p;
  }

  _voice(fn) {
    if (!this.ctx || this.voices >= this.maxVoices) return;
    this.voices++;
    const end = fn();
    const done = () => { this.voices--; };
    if (end) end.onended = done; else setTimeout(done, 400);
  }

  _buffer(name, { rate = 1, gain = 1, pos = null, delay = 0, lowpass = 0 } = {}) {
    const buf = this.buffers.get(name);
    if (!buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let node = src;
    if (lowpass) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = lowpass;
      node.connect(f); node = f;
    }
    node.connect(g).connect(this._out(pos));
    src.start(this.ctx.currentTime + delay);
    return src;
  }

  _noise({ dur = 0.1, gain = 0.3, type = 'bandpass', freq = 1000, q = 1, pos = null, attack = 0.002, freqEnd = null }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const t = this.ctx.currentTime;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this._out(pos));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    return src;
  }

  _tone({ freq = 440, dur = 0.1, gain = 0.2, type = 'sine', freqEnd = null, delay = 0, pos = null }) {
    const o = this.ctx.createOscillator();
    o.type = type;
    const t = this.ctx.currentTime + delay;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this._out(pos));
    o.start(t);
    o.stop(t + dur + 0.02);
    return o;
  }

  shot(weapon, pos = null) {
    if (!this.ctx) return;
    if (weapon === 'knife') { this._voice(() => this._noise({ dur: 0.18, gain: 0.25, freq: 2400, freqEnd: 600, q: 0.8, pos })); return; }
    if (weapon === 'katana') {
      // Long airy swish + a thin metallic ring.
      this._voice(() => this._noise({ dur: 0.26, gain: 0.32, freq: 3800, freqEnd: 700, q: 0.9, pos }));
      this._voice(() => this._tone({ freq: 2900, freqEnd: 2500, dur: 0.22, gain: 0.05, type: 'sine', pos, delay: 0.03 }));
      return;
    }
    if (weapon === 'rocket') {
      // Launch: low cough + hissing motor.
      this._voice(() => this._tone({ freq: 120, freqEnd: 50, dur: 0.3, gain: pos ? 0.5 : 0.7, type: 'sine', pos }));
      this._voice(() => this._noise({ dur: 0.55, gain: pos ? 0.4 : 0.5, freq: 1800, freqEnd: 600, q: 0.5, pos, attack: 0.002 }));
      if (!pos) this._voice(() => this._noise({ dur: 0.06, gain: 0.4, freq: 300, q: 0.6, type: 'lowpass' }));
      return;
    }
    const s = SHOT[weapon] || SHOT.rifle;
    const file = s.files[Math.floor(Math.random() * s.files.length)];
    const rate = s.rate * (0.95 + Math.random() * 0.1);
    const far = pos ? 1 : 0;
    this._voice(() => this._buffer(file, { rate, gain: s.gain * (pos ? 1.25 : 1), pos, lowpass: far ? 9000 : 0 }) ||
      this._noise({ dur: 0.18, gain: 0.5, freq: 900, q: 0.6, pos }));
    // Local player: low-end thump + mechanical click transient + short room tail.
    if (!pos) {
      this._voice(() => this._tone({ freq: 140, freqEnd: 42, dur: 0.14, gain: 0.45 * (0.5 + s.low), type: 'sine' }));
      this._voice(() => this._noise({ dur: 0.03, gain: 0.35, freq: 4200, q: 1.2, attack: 0.0005 }));
      this._voice(() => this._noise({ dur: 0.35 + s.low * 0.3, gain: 0.12 + s.low * 0.1, freq: 700, freqEnd: 180, q: 0.6, type: 'lowpass', attack: 0.004 }));
    }
    if (!pos && weapon === 'shotgun') this._voice(() => this._noise({ dur: 0.25, gain: 0.35, freq: 400, q: 0.5, type: 'lowpass' }));
  }

  reload(weapon) {
    if (!this.ctx || weapon === 'knife' || weapon === 'katana') return;
    const name = weapon === 'pistol' || weapon === 'akimbo' ? 'reload-pistol' : 'reload-rifle';
    const rate = weapon === 'smg' ? 1.15 : weapon === 'sniper' ? 0.9 : weapon === 'shotgun' ? 0.85 : weapon === 'rocket' ? 0.7 : weapon === 'akimbo' ? 0.9 : 1;
    this._voice(() => this._buffer(name, { rate, gain: 0.55 }));
  }

  pump(delay = 0.2) {
    if (!this.ctx) return;
    this._voice(() => this._noise({ dur: 0.07, gain: 0.25, freq: 1800, q: 2, attack: 0.001 }));
    setTimeout(() => this._voice(() => this._noise({ dur: 0.08, gain: 0.28, freq: 1300, q: 2 })), delay * 1000 + 120);
  }

  hit(head) {
    if (!this.ctx) return;
    // Body thwack under every hit, then the confirm tone.
    this._voice(() => this._noise({ dur: 0.06, gain: 0.3, freq: 900, q: 1.5, attack: 0.001 }));
    if (head) {
      this._voice(() => this._tone({ freq: 1750, dur: 0.16, gain: 0.22, type: 'triangle' }));
      this._voice(() => this._tone({ freq: 2620, dur: 0.12, gain: 0.12, type: 'sine', delay: 0.01 }));
    } else {
      this._voice(() => this._tone({ freq: 1100, freqEnd: 900, dur: 0.06, gain: 0.18, type: 'square' }));
    }
  }

  kill(streak = 1) {
    if (!this.ctx) return;
    const base = 660 * Math.pow(1.06, Math.min(streak - 1, 6));
    this._voice(() => this._tone({ freq: base, dur: 0.14, gain: 0.2, type: 'triangle' }));
    this._voice(() => this._tone({ freq: base * 1.5, dur: 0.22, gain: 0.18, type: 'triangle', delay: 0.07 }));
  }

  hurt() {
    if (!this.ctx) return;
    this._voice(() => this._tone({ freq: 140, freqEnd: 60, dur: 0.18, gain: 0.4, type: 'sine' }));
    this._voice(() => this._noise({ dur: 0.12, gain: 0.25, freq: 500, q: 0.7 }));
  }

  step(pos = null, gain = 0.12) {
    if (!this.ctx) return;
    this._voice(() => this._noise({ dur: 0.07, gain, freq: 300 + Math.random() * 200, q: 0.9, pos, type: 'lowpass' }));
  }

  jump() { if (this.ctx) this._voice(() => this._noise({ dur: 0.1, gain: 0.1, freq: 700, q: 0.8 })); }
  land(impact) {
    if (!this.ctx) return;
    const g = Math.min(0.45, 0.1 + impact * 0.025);
    this._voice(() => this._noise({ dur: 0.12, gain: g, freq: 220, q: 0.7, type: 'lowpass' }));
  }
  slide() { if (this.ctx) this._voice(() => this._noise({ dur: 0.55, gain: 0.18, freq: 1400, freqEnd: 500, q: 0.5 })); }
  pad(pos = null) { if (this.ctx) this._voice(() => this._tone({ freq: 220, freqEnd: 880, dur: 0.35, gain: 0.22, type: 'sawtooth', pos })); }
  boom(pos = null) {
    if (!this.ctx) return;
    this._voice(() => this._tone({ freq: 90, freqEnd: 28, dur: 0.9, gain: 0.9, type: 'sine', pos }));
    this._voice(() => this._noise({ dur: 1.1, gain: 0.8, freq: 900, freqEnd: 120, q: 0.4, type: 'lowpass', pos, attack: 0.004 }));
    this._voice(() => this._noise({ dur: 0.25, gain: 0.5, freq: 2500, q: 0.6, pos }));
  }
  throwNade() { if (this.ctx) this._voice(() => this._noise({ dur: 0.2, gain: 0.16, freq: 1600, freqEnd: 500, q: 0.7 })); }
  bounce(pos) { if (this.ctx) this._voice(() => this._tone({ freq: 900 + Math.random() * 300, dur: 0.05, gain: 0.12, type: 'square', pos })); }
  dry() { if (this.ctx) this._voice(() => this._noise({ dur: 0.04, gain: 0.2, freq: 3000, q: 3 })); }
  swap() { if (this.ctx) this._voice(() => this._noise({ dur: 0.06, gain: 0.15, freq: 2200, q: 2 })); }
  ui() { if (this.ctx) this._voice(() => this._tone({ freq: 880, dur: 0.05, gain: 0.08, type: 'triangle' })); }
  spawn() { if (this.ctx) this._voice(() => this._tone({ freq: 330, freqEnd: 660, dur: 0.25, gain: 0.12, type: 'triangle' })); }
}

export const audio = new AudioManager();
