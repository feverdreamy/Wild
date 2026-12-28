// How sound is taken apart into beats, bass and treble. What the plants make of it is in ../ears.js.
// Listens to whatever the PC is playing. The listening itself happens in ear.js, on the audio thread;
// this file finds the sound, keeps hold of it, and hands the newest numbers to each frame.
import { ease, mix } from './util.js';
import { Ear, NB, FKEYS, EKEYS, bandOf } from './ear.js';
export { NB, bandOf };

const FADE = { kick: 0.2, snare: 0.15, hat: 0.08, hit: 0.22, pulse: 0.19 };

export class AudioEngine {
  constructor() {
    this.bands = new Float32Array(NB); this.slow = new Float32Array(NB); this.f = {}; for (const k of FKEYS) this.f[k] = 0; Object.assign(this.f, { centroid: 0.4, flat: 0.2, width: 0.2, idle: 1, pitch: 220 });
    this.events = {}; for (const k of EKEYS) this.events[k] = 0; this.inbox = []; this.sens = 1; this.status = 'starting'; this.onstatus = () => {};
  }

  async _graph() {
    if (this.ctx) return; const c = this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }); this.input = c.createGain();
    try {
      await c.audioWorklet.addModule(new URL('../ear-thread.js', import.meta.url)); const n = this.node = new AudioWorkletNode(c, 'ear', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
      n.port.onmessage = e => { this.inbox.push(e.data); if (this.inbox.length > 400) this.inbox.splice(0, 200); }; this.input.connect(n); n.connect(c.destination);       // it sends silence on, which keeps it running
    } catch (e) { console.log('listening on the page instead: ' + e.message); this._local(); }
  }
  _local() {                             // the same ear without its own thread: read back what has played since the last frame
    const c = this.ctx, s = c.createChannelSplitter(2), a = [0, 1].map(i => { const n = c.createAnalyser(); n.fftSize = 16384; s.connect(n, i); return n; }), buf = [new Float32Array(16384), new Float32Array(16384)], ear = new Ear(c.sampleRate); this.input.connect(s); let at = c.currentTime;
    this.poll = () => { const n = Math.min(16384, Math.round((c.currentTime - at) * c.sampleRate)); if (n < 64) return; at += n / c.sampleRate; ear.sens = this.sens; a.forEach((x, i) => x.getFloatTimeDomainData(buf[i])); ear.push(buf[0].subarray(16384 - n), buf[1].subarray(16384 - n), n, e => { const m = new Float32Array(FKEYS.length + EKEYS.length + 2 * NB); e.pack(m); this.inbox.push(m); }); };
  }

  _release() {
    if (this.stream) { this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = null; }
    if (this.src) { try { this.src.disconnect(); } catch { } this.src = null; }
  }
  async listen() {                       // system sound, through Windows loopback
    this._release();
    try {
      if (!this._watch) {                // headphones plugged in, output switched, and so on
        navigator.mediaDevices.addEventListener('devicechange', () => this._again(900));
        this._watch = true;
      }
      await this._graph();
      if (this.resting) return;
      const s = this.stream = await navigator.mediaDevices.getDisplayMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
        video: { width: 16, height: 16, frameRate: 1 },
      });
      if (this.resting) return this._release();     // Windows answered after sleep or Off
      s.getVideoTracks().forEach(t => t.stop());
      const a = s.getAudioTracks()[0];
      if (!a) throw new Error('Windows gave no audio track');
      a.onended = () => this._again(600);
      this.src = this.ctx.createMediaStreamSource(new MediaStream([a]));
      this.src.connect(this.input);
      await this.ctx.resume();
      if (!this.resting) this._say('listening');
    } catch (e) {
      this._release();
      if (!this.resting) { this._say('no sound: ' + e.message); this._again(4000); }
    }
  }
  _again(ms) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.listen(), ms);
  }
  _say(s) { this.status = s; this.onstatus(s); }

  update(dt) {
    const E = this.events, f = this.f; for (const k in E) E[k] = 0;
    this.poll?.(); if (this.node && this.told !== this.sens) this.node.port.postMessage({ sens: this.told = this.sens });
    const q = this.inbox; for (const k in FADE) f[k] *= Math.exp(-dt / FADE[k]);
    if (q.length) {
      const n = FKEYS.length, e = EKEYS.length, last = q[q.length - 1]; for (const m of q) for (let i = 0; i < e; i++) if (m[n + i] > E[EKEYS[i]]) E[EKEYS[i]] = m[n + i];
      for (let i = 0; i < n; i++) f[FKEYS[i]] = last[i]; for (const k of ['kick', 'snare', 'hat']) f[k] = Math.max(f[k], E[k]); this.bands.set(last.subarray(n + e, n + e + NB)); this.slow.set(last.subarray(n + e + NB)); q.length = 0; this.dry = 0; this.still = f.idle;
    } else if ((this.dry = (this.dry || 0) + dt) > 0.5) { this.still = mix(this.still ?? 1, 1, ease(dt, 1.2)); for (const k of ['level', 'energy', 'bass', 'mid', 'high', 'air']) f[k] = mix(f[k], 0, ease(dt, 0.3)); for (let b = 0; b < NB; b++) { this.bands[b] *= Math.exp(-dt / 0.2); this.slow[b] *= Math.exp(-dt / 0.5); } }
    f.idle = this.still ?? 1;
  }
}
