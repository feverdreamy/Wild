// Small, quiet, made on the spot: the hiss of the mister, drops landing, a snip, a pot set down. No recordings.
const NOTES = [0, 2, 4, 7, 9];                                    // drops land on a pentatonic scale, so a shower is a soft chord
export class Sounds {
  constructor() { this.on = true; this.root = 0; this.last = 0; this.onplay = () => { }; }
  _open() {
    if (this.c) { if (this.c.state === 'suspended') this.c.resume(); return true; }
    try { this.c = new AudioContext({ latencyHint: 'interactive' }); } catch { return false; }
    const c = this.c; this.out = c.createGain(); this.out.gain.value = 0.5; this.out.connect(c.destination);
    const n = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  /** Close the sound device when nothing has played for a while, so the PC can sleep. */
  rest() { if (this.c && this.c.state === 'running' && !this.hiss) this.c.suspend(); }
  spray(on) {
    if (on && !this.on) return; if (on && !this._open()) return; this.onplay(3);
    const c = this.c; if (!c) return;
    if (on && !this.hiss) {
      const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3800; const bp = c.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 7200; bp.gain.value = 7; bp.Q.value = 0.7;
      const g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(0.055, c.currentTime + 0.05); g.gain.linearRampToValueAtTime(0.035, c.currentTime + 0.35);
      s.connect(hp).connect(bp).connect(g).connect(this.out); s.start(0, Math.random()); this.hiss = { s, g };
    } else if (!on && this.hiss) { const { s, g } = this.hiss; this.hiss = null; g.gain.cancelAndHoldAtTime(c.currentTime); g.gain.setTargetAtTime(0, c.currentTime, 0.05); s.stop(c.currentTime + 0.4); }
  }
  /** size 0..1, big drops are lower. pan -1..1 */
  drop(size = 0.5, pan = 0) {
    // a leafy plant can drip hundreds of drops a second: about twenty of them are enough to hear it
    if (!this.on || performance.now() - this.last < 50 || !this._open()) return; this.last = performance.now(); this.onplay(3); const c = this.c, t = c.currentTime + Math.random() * 0.02;
    const step = Math.round((1 - size) * 9 + Math.random() * 2), f = 523.25 * Math.pow(2, (this.root + NOTES[step % 5] + 12 * Math.floor(step / 5)) / 12);
    const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); p.pan.value = pan * 0.6; o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.82, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.028); const v = 0.018 + 0.04 * size;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0004, t + 0.16 + 0.32 * size); o.connect(g).connect(p).connect(this.out); o.start(t); o.stop(t + 0.6);
  }
  _burst(freq, q, gain, len, at = 0) { this.onplay(2.5); const c = this.c, t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = freq; b.Q.value = q; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0003, t + len); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len + 0.02); }
  snip() { if (!this.on || !this._open()) return; this._burst(4200, 3, 0.16, 0.035); this._burst(2600, 4, 0.22, 0.05, 0.07); }
  pot() { if (!this.on || !this._open()) return; this._burst(310, 9, 0.3, 0.09); this._burst(1450, 14, 0.09, 0.12, 0.004); }
  rustle(v = 0.5) { if (!this.on || !this._open()) return; this._burst(3000 + Math.random() * 2000, 0.8, 0.02 + 0.03 * v, 0.14); }
}
