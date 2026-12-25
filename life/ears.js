// How the garden hears. The listening itself is in listen/; this adds what an all-day desktop plant needs
// (rest when nothing plays) and turns sound into a short moving spectrogram. Each organ reads the band that matches its own
// natural pitch, delayed by how far up the stem it is, so a beat climbs the plant.
import { AudioEngine, NB } from './listen/audio.js';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (dt, tau) => 1 - Math.exp(-dt / tau);
export const BANDS = 24, ROWS = 96, RATE = 60;            // 1.6 seconds of memory
// This ear grades hits against the song's own, so in loud music it finds twice as many of them, and stronger ones. Measured over eleven songs,
// this brings the beats back to the strength the plants were made for.
const HIT = 0.77;

export class Ears extends AudioEngine {
  constructor() {
    super();
    this.tex = new Float32Array(BANDS * ROWS * 4);        // per band and moment: level, smoothed level, attack, running phase
    // the same moments as something with weight takes them (_sway): how far it has swung out, how loud its part of the sound is, the light of a beat, and which way everything leans
    this.sway = new Float32Array(BANDS * ROWS * 4); this.spring = new Float64Array(BANDS * 5); this.lean = { x: 0, v: 0, side: 1, wait: 9, low: 0 };
    this.head = 0; this.tick = 0; this.on = false; this.resting = true; this.away = 0; this.silentFor = 0; this.phase = new Float64Array(BANDS); this.prev = new Float32Array(BANDS);
    this.heard = { bass: 0, treble: 0, time: 0 };         // averaged into the plant's life record
    this.presence = 0;                                    // 0 silent room .. 1 music
    this.own = 0; this.mineFor = 0; this.before = false;                    // seconds left in which our own mister and drops may be sounding
    this.power = 0; this.full = 0;                        // how much is going on in the music: 0 a lone guitar .. 1 a whole band at full tilt
  }
  /** One start waits for the one before it, and lets go again if it was closed while Windows was still answering. */
  open() {
    this.on = true; if (!this.resting) return this.opening; this.resting = false;
    return this.opening = (this.opening || Promise.resolve()).then(() => this.resting ? 0 : this.listen()).then(() => { if (this.resting) this.rest(); });
  }
  /** Let go of the sound device completely, so the PC can sleep. */
  rest() {
    this.resting = true; clearTimeout(this._timer); this.presence = 0; this.power = 0; this.still = 1; this.inbox.length = 0; this.heard.bass = this.heard.treble = this.heard.time = 0;
    if (this.stream) { this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = null; }
    if (this.src) { try { this.src.disconnect(); } catch { } this.src = null; }
    this.ctx?.suspend(); this._say('resting');
  }
  close() { this.on = false; if (!this.resting || this.stream) this.rest(); }
  /** Asks for the sound again. It waits in the same line as open(): a second call while Windows is still answering the first would leave two streams open. */
  _again(ms) { clearTimeout(this._timer); if (!this.resting) this._timer = setTimeout(() => { this.opening = (this.opening || Promise.resolve()).then(() => this.resting ? 0 : this._go()).then(() => { if (this.resting) this.rest(); }, e => { this._say('no sound: ' + e.message); this._again(4000); }); }, ms); }
  /** The app is making a sound itself. The plants don't answer to that, unless music was playing already. */
  notMe(seconds) { if (this.own <= 0) this.before = this.presence > 0.3; this.own = Math.max(this.own, seconds); }
  setAway(seconds) {
    this.away = seconds;
    if (this.on && !this.resting && seconds > 300 && this.silentFor > 60) this.rest();
    else if (this.on && this.resting && seconds < 20) this.open();
  }
  update(dt) {
    dt = Math.min(dt, 0.1); const f = this.f, live = this.ctx && !this.resting;
    if (live) super.update(dt);
    else { for (const k in this.events) this.events[k] = 0; for (const k of ['kick', 'snare', 'hat', 'hit', 'pulse', 'level', 'energy']) f[k] *= Math.exp(-dt / 0.2); for (let b = 0; b < NB; b++) { this.bands[b] *= Math.exp(-dt / 0.15); this.slow[b] *= Math.exp(-dt / 0.4); } f.idle = 1; }
    this.own -= dt; const mine = this.own > 0 && !this.before && this.mineFor < 80; this.mineFor = this.own > 0 && !this.before ? this.mineFor + dt : 0;
    this.silentFor = f.idle > 0.9 || mine ? this.silentFor + dt : 0;
    const want = mine ? 0 : 1 - f.idle; this.presence += (want - this.presence) * (1 - Math.exp(-dt / (want > this.presence ? 0.5 : 1.5)));
    if (!mine) { this.heard.bass += f.bass * dt; this.heard.treble += (f.high + f.air) * 0.5 * dt; this.heard.time += dt; }
    let s = 0; for (let b = 0; b < NB; b++) s += this.slow[b]; const x = clamp((.5 * f.energy + s / NB - .28) / .42) * want; this.power = mix(this.power, x * x * (3 - 2 * x), ease(dt, x > this.power ? 1.2 : 2.5));
    if (this.presence < 0.01 && this.phase[0] > 1000) this.phase.fill(0);      // a number that only grows would stop moving after some days
    this.tick += dt * RATE; let n = Math.min(ROWS, Math.floor(this.tick)); this.tick -= Math.floor(this.tick);
    while (n-- > 0) this._row(1 / RATE);
  }
  _row(dt) {
    this.head = (this.head + 1) % ROWS; const o = this.head * BANDS * 4, per = NB / BANDS;
    for (let b = 0; b < BANDS; b++) {
      let v = 0, s = 0; for (let i = 0; i < per; i++) { v += this.bands[b * per + i]; s += this.slow[b * per + i]; } v /= per; s /= per;
      const hit = b < BANDS * 0.28 ? this.f.kick : b < BANDS * 0.68 ? this.f.snare : this.f.hat;
      this.phase[b] += dt * (0.6 + 2.2 * s);                                 // busier sound makes the sway quicker, never jumpy
      const i = o + b * 4; this.tex[i] = clamp(v, 0, 1.4) * this.presence; this.tex[i + 1] = clamp(s, 0, 1.4) * this.presence; this.tex[i + 2] = HIT * Math.max(hit * clamp(v * 1.3), Math.max(0, v - this.prev[b]) * 0.8) * this.presence; this.tex[i + 3] = this.phase[b];
      this.prev[b] = v;
    }
    this._sway(dt, o);
  }
  /**
   * What makes a plant dance instead of twitch. Every band has a spring: a beat throws it out, it comes back, goes a little past its rest and settles. Deep sounds move something heavy, high ones
   * something light. And the whole plant leans from one foot to the other, a beat to each side; where there is no beat it sways with the swell of the music.
   */
  _sway(dt, o) {
    const S = this.spring, L = this.lean, T = this.tex, W = this.sway, here = this.presence; let low = 0, mid = 0; for (let b = 0; b < 7; b++) low = Math.max(low, T[o + b * 4 + 2]); for (let b = 4; b < 18; b++) mid += T[o + b * 4 + 1] / 14;
    L.wait += dt; if (low - L.low > .14 && L.wait > .36) { L.side = -L.side; L.wait = 0; } L.low = low;
    const beat = clamp(2.4 - L.wait), to = here * (L.side * beat * (.55 + .45 * this.power) + (1 - beat) * Math.sin(this.phase[8] * 1.3) * clamp(mid * 2)), k = 7.6; L.v += ((to - L.x) * k * k - 2 * .52 * k * L.v) * dt; L.x += L.v * dt;
    for (let b = 0; b < BANDS; b++) {
      const i = b * 5, j = o + b * 4, a = T[j + 2], v = T[j], w = 6.2832 * (1.75 + 2.6 * (b / (BANDS - 1)) ** 1.4), up = a - S[i + 2]; S[i + 2] = a;
      if (up > .02) S[i + 1] += w * 1.55 * up; S[i + 1] -= (S[i] * w * w + 2 * .27 * w * S[i + 1]) * dt; S[i] += S[i + 1] * dt;
      S[i + 3] += (v - S[i + 3]) * ease(dt, v > S[i + 3] ? .07 : .38); S[i + 4] = a > S[i + 4] ? S[i + 4] + (a - S[i + 4]) * .6 : S[i + 4] * Math.exp(-dt / .19);
      const x = S[i]; W[j] = x / (1 + .3 * Math.abs(x)); W[j + 1] = S[i + 3]; W[j + 2] = S[i + 4]; W[j + 3] = L.x;
    }
  }
  /** Average bass and treble since the last call, for the plant's life record. */
  takeHeard() { const h = this.heard, t = h.time || 1, r = { bass: clamp(h.bass / t), treble: clamp(h.treble / t) }; h.bass = h.treble = h.time = 0; return r; }
}
