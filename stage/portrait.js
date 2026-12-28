// A twelve-second portrait. The plant is a snapshot. Only the film's clock moves.
// The same drawing surface, lights and replay as the close look, at a fixed size.
import { Stage } from './stage.js';
import { Eye } from './view.js';
import { Sim } from './plant.js';
import { build } from './build.js';
import { Targets } from './spray.js';
import { envOf, grownTo } from '../life/garden.js';

const SIZE = 1080, FPS = 30, LAST = 300, FRAMES = FPS * 12;
const mix = (a, b, t) => a + (b - a) * t;
function ease(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }

class Portrait extends Stage {
  resize() {
    this.ratio = 1;
    this.W = this.H = SIZE;
    this.r.setSize(SIZE, SIZE, false);
  }
  release() {
    for (const v of this.views) this.draw.free(v.model);
    this.draw.dispose();
    this.quad.geometry.dispose(); this.lay.dispose(); this.ear.dispose(); this.sway.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
  }
}

// Project the living stems and both edges of each leaf and petal into a small
// camera centred on the rim. This works even for a very one-sided plant.
function outline(b, pot, yaw, pitch) {
  const cam = new Eye(), point = [0, 0, 0];
  cam.set({ x: 0, y: 0, k: 1, yaw, pitch, foot: -pot.H, aim: (b.top - pot.H) / 2,
    D: 6.4, rect: { x: 0, y: 0, w: 1, h: 1 } });
  cam.hold({ p: [0, 0, 0], x: 0, y: 0, w: 1 });
  const r = pot.rim * 1.14;
  let left = -r, right = r, top = -r * Math.sin(pitch), bottom = pot.H * Math.cos(pitch) - top * .8;
  function include(x, y, z) {
    const [u, v] = cam.project(x, y, z, point);
    left = Math.min(left, u); right = Math.max(right, u);
    top = Math.min(top, v); bottom = Math.max(bottom, v);
  }
  const j = b.joint;
  for (let i = 0; i < j.length; i += 6) include(j[i + 1], j[i + 2], j[i + 3]);
  const t = new Targets(b), s = t.strips;
  for (let i = 0; i < t.m * 14; i += 14) {
    for (let k = i; k <= i + 4; k += 4) {
      const w = s[k + 3], dx = w * s[i + 8], dy = w * s[i + 9], dz = w * s[i + 10];
      include(s[k] + dx, s[k + 1] + dy, s[k + 2] + dz);
      include(s[k] - dx, s[k + 1] - dy, s[k + 2] - dz);
    }
  }
  return { left, right, top, bottom };
}

// A gentle pull back from the soil. Look a little ahead and remember the last
// outline for a while, so the camera never jerks in pursuit of a falling flower.
function lens(samples, f) {
  let left = 0, right = 0, top = 0, bottom = 0;
  // Leave room for the largest outline near this moment. Then soften each
  // change of direction over a handful of frames, including the two ends.
  for (let i = -6; i <= 6; i++) {
    let l = 0, r = 0, t = 0, b = 0;
    for (const s of samples) {
      const d = s.f - Math.max(0, Math.min(LAST, f + i));
      const w = Math.exp(-.5 * (d / (d < 0 ? 49 : 33)) ** 2);
      l = Math.max(l, -s.left * w); r = Math.max(r, s.right * w);
      t = Math.max(t, -s.top * w); b = Math.max(b, s.bottom * w);
    }
    left += l / 13; right += r / 13; top += 1.045 * t / 13; bottom += b / 13;
  }
  const settling = ease(242, 315, f), open = ease(0, 91, f);
  const k = SIZE * Math.min(mix(.96, .845, open) / (left + right), (.82 - .13 * settling) / (top + bottom));
  const x = SIZE / 2 + .45 * (left - right) * k;
  const y = SIZE * (.49 - .083 * settling) + (top - bottom) * k / 2;
  return { k, x, y };
}

function inscription(g, p) {
  const name = p.name || 'Seedling';
  const age = p.days < 1 ? 'Just planted' : 'Day ' + Math.floor(p.days);
  const serif = size => size + 'px Georgia, serif';
  g.font = serif(71);
  const size = Math.min(71, 71 * 905 / g.measureText(name).width);
  let lines = [name];
  if (size < 34) {
    const letters = [...new Intl.Segmenter().segment(name)].map(s => s.segment);
    const mid = Math.floor(letters.length / 2);
    let split = mid;
    for (let i = 0; i <= mid / 4; i++) {
      if (letters[mid - i] === ' ') { split = mid - i; break; }
      if (letters[mid + i] === ' ') { split = mid + i; break; }
    }
    lines = [letters.slice(0, split).join('').trim(), letters.slice(split).join('').trim()];
  }
  const shade = g.createLinearGradient(0, 740, 0, SIZE);
  shade.addColorStop(0, 'rgba(4,14,21,0)'); shade.addColorStop(1, 'rgba(4,14,21,.76)');
  return f => {
    if (f < LAST) return;
    g.save();
    const a = ease(LAST, LAST + 20, f);
    g.globalAlpha = a;
    g.fillStyle = shade; g.fillRect(0, 740, SIZE, SIZE - 740);
    g.translate(SIZE / 2, 0); g.textAlign = 'center';
    g.fillStyle = '#fff9ed'; g.font = serif(lines.length > 1 ? 39 : size);
    lines.forEach((line, i) => g.fillText(line, 0, 946 - (lines.length - 1 - i) * 47 + 8 * (1 - a), 920));
    g.globalAlpha = ease(LAST + 5, LAST + 24, f);
    g.fillStyle = '#d8e9d5'; g.font = '500 33px "Segoe UI", sans-serif';
    g.fillText(age, 0, 1000);
    g.restore();
  };
}

export async function paintLife(p, { signal, add, progress }) {
  const check = () => signal?.throwIfAborted();
  const breathe = async () => { await new Promise(r => setTimeout(r, 0)); check(); };
  check();
  const sim = new Sim(p.seed, envOf(p)), end = Math.max(grownTo(p), p.days);
  for (let d = 48; d < end; d += 48) { sim.run(d); await breathe(); }
  const rec = sim.run(end).output(end);
  // Grow up to the same whole day as the live garden, then replay only to now.
  const power = Math.max(1, Math.log(Math.max(1, p.days / 5)) / Math.log(8));
  const day = f => {
    // Ease into today, without stopping between changes of growth.
    const u = Math.min(1, f / LAST), end = Math.max(0, (u - .86) / .14);
    return p.days * (u + .14 * end * end * (1 - end)) ** power;
  };
  const yaw = f => mix(-.28, .035, ease(-24, FRAMES, f));
  const pitch = f => mix(.52, .17, ease(0, 145, f));
  const plate = document.createElement('canvas');
  plate.width = plate.height = SIZE;
  const g = plate.getContext('2d', { alpha: false, willReadFrequently: true }), sign = inscription(g, p);
  const wall = g.createRadialGradient(390, 375, 0, 390, 375, 872);
  wall.addColorStop(0, '#566e70'); wall.addColorStop(.63, '#253f47'); wall.addColorStop(1, '#122430');
  const stage = new Portrait(document.createElement('canvas'), 'default');
  try {
    let failed = false;
    stage.r.debug.onShaderError = () => { failed = true; };
    const draw = stage.draw.render.bind(stage.draw);
    stage.draw.render = (model, o) => draw(model, { ...o, backdrop: 0, sharp: true, blur: Math.min(.22, o.blur) });
    const v = stage.add('portrait', p.seed, p.genome, p.v);
    v.fresh = false;
    if (p.pot) {
      stage.draw.update(v.model, build(rec, p.days));
      if (!await v.setPot(p.pot)) throw Error('Could not paint the pot');
    }
    const samples = [];
    for (let f = 0; f <= LAST; f += 6) {
      check();
      samples.push({ f, ...outline(build(rec, day(f)), v.pot, yaw(f), pitch(f)) });
      if (f % 30 === 0) await breathe();
    }
    const ears = { head: 0, tick: 0, presence: 0, power: 0, f: {} };
    const sky = { day: 1, golden: .06, noon: .76, side: -.62 };
    for (let f = 0; f < FRAMES; f++) {
      check();
      const { x, y, k } = lens(samples, Math.min(f, 315));
      if (f === 0) {
        v.flow.put(build(rec, 0)); v._new();
      } else if (f <= LAST && (f - 1) % 3 === 0) {
        const to = day(f + 2), b = build(rec, to, v.flow.b.marks?.key);
        if (b.marks && !b.marks.data) b.marks.data = v.flow.b.marks.data;
        v.flow.go(b, 3 / FPS - 1e-9, false, (to - v.flow.b.day) * FPS / 3, v.pot, .25 / k);
        v._new();
      }
      const hold = { p: [0, 0, 0], x, y, w: 1 };
      const shot = { view: v, day: day(f), x, y: y + v.pot.H * k, k, hold, yaw: yaw(f), pitch: pitch(f),
        near: 1, moisture: p.moisture, focus: [0, .5 * v.built.top, .08] };
      stage.render({ dt: 1 / FPS, time: 5 + f / FPS, sky, ears, reaction: 0, list: [shot], closeness: 1 });
      if (failed || !v.pic || stage.r.getContext().isContextLost()) throw Error('Could not paint this frame');
      g.fillStyle = wall; g.fillRect(0, 0, SIZE, SIZE);
      g.drawImage(stage.canvas, 0, 0);
      sign(f);
      await add(plate);
      progress?.((f + 1) / FRAMES);
      // Let the desktop and Cancel button run even on a fast graphics card.
      if (f % 2 === 0) { await new Promise(r => setTimeout(r, 12)); check(); }
    }
    check();
  } finally {
    stage.release();
    plate.width = plate.height = 1;
  }
}
