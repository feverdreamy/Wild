// Runs the ear on the audio thread and posts what it heard, one small message per 5 ms step.
// In a silent room it stops working after some seconds and only waits for the first sound, so a garden that hears nothing costs nothing.
import { Ear, NB, FKEYS, EKEYS } from './listen/ear.js';
registerProcessor('ear', class extends AudioWorkletProcessor {
  constructor() { super(); this.ear = new Ear(sampleRate); this.port.onmessage = e => { if (e.data.stop) this.over = true; }; this.say = ear => { const m = new Float32Array(FKEYS.length + EKEYS.length + 2 * NB); ear.pack(m); this.port.postMessage(m, [m.buffer]); }; }
  process(inputs) {
    const a = inputs[0]; if (this.over) return false; if (!a || !a[0]) return true;
    if (this.ear.quiet > 8) { let top = 0; for (const x of a[0]) top = Math.max(top, x, -x); if (a[1]) for (const x of a[1]) top = Math.max(top, x, -x); if (top < .0005) return true; }
    this.ear.push(a[0], a[1], a[0].length, this.say); return true;
  }
});
