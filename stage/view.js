// One pot on the stage: where it is on the screen, what is under the pointer, how it swings when touched, and the water on it.
// No drawing here, only what drawing needs.
import { Water } from './water.js';
import { Targets } from './spray.js';
import { potFor, genomeFor } from './plant.js';
import { Flow } from './flow.js';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;

/** A camera that puts the pot's foot at (x, y) on the screen with k pixels to a plant unit, turned by yaw and pitch. */
export class Eye {
  constructor() { this.view = new Float32Array(16); this.proj = new Float32Array(16); this.eye = [0, 0, 1]; this.right = [1, 0, 0]; this.up = [0, 1, 0]; this.fwd = [0, 0, -1]; }
  /** foot: height of the ground. aim: height it turns about. D: distance in units. rect: the part of the screen drawn, in pixels. */
  set({ x, y, k, yaw, pitch, foot, aim, D, rect }) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), back = [-sy * cp, sp, cy * cp], R = this.right = [cy, 0, sy], U = this.up = [sy * sp, cp, -cy * sp], T = [0, aim, 0], E = this.eye = T.map((t, i) => t + back[i] * D);
    this.fwd = back.map(b => -b); this.D = D; this.k = k; const f = this.f = k * D, V = this.view; for (let i = 0; i < 3; i++) { V[i * 4] = R[i]; V[i * 4 + 1] = U[i]; V[i * 4 + 2] = back[i]; V[i * 4 + 3] = 0; }
    const d = v => -(v[0] * E[0] + v[1] * E[1] + v[2] * E[2]); V[12] = d(R); V[13] = d(U); V[14] = d(back); V[15] = 1;
    // where the middle of the view falls, so that the foot lands exactly on (x, y)
    const h = foot - aim, z = D - back[1] * h; this.px = x - f * R[1] * h / z; this.py = y + f * U[1] * h / z; this.setRect(rect); return this;
  }
  setRect(r) {
    this.rect = r; const P = this.proj, near = Math.max(.05, this.D - 3.2), far = this.D + 4; P.fill(0);
    P[0] = 2 * this.f / r.w; P[5] = 2 * this.f / r.h; P[8] = 1 - 2 * (this.px - r.x) / r.w; P[9] = 2 * (this.py - r.y) / r.h - 1; P[10] = (far + near) / (near - far); P[11] = -1; P[14] = 2 * far * near / (near - far);
  }
  /** Plant space to screen: [x, y, distance in front of the eye]. */
  project(x, y, z, o = [0, 0, 0]) { const E = this.eye, a = x - E[0], b = y - E[1], c = z - E[2], R = this.right, U = this.up, F = this.fwd, w = a * F[0] + b * F[1] + c * F[2], s = this.f / w; o[0] = this.px + (a * R[0] + b * R[1] + c * R[2]) * s; o[1] = this.py - (a * U[0] + b * U[1] + c * U[2]) * s; o[2] = w; return o; }
  /** Screen to plant space, at this distance in front of the eye. */
  spot(x, y, w) { const a = (x - this.px) * w / this.f, b = (this.py - y) * w / this.f; return [0, 1, 2].map(i => this.eye[i] + this.fwd[i] * w + this.right[i] * a + this.up[i] * b); }
  /** Slide the picture so that plant point p lies on (x, y). w: 0 not at all .. 1 fully. */
  hold({ p, x, y, w }) { const q = this.project(...p); this.px += (x - q[0]) * w; this.py += (y - q[1]) * w; this.setRect(this.rect); }
  /** A move of (dx, dy) pixels at this distance, in plant space. */
  shove(dx, dy, w = this.D) { const s = w / this.f, R = this.right, U = this.up; return [0, 1, 2].map(i => (R[i] * dx - U[i] * dy) * s); }
}

const PUSHES = 4;
export class View {
  constructor(stage, id, seed, genome = null, age = 1) {
    this.stage = stage; this.id = id; this.seed = seed; this.genome = genomeFor(seed, genome, age); this.own = potFor(seed, this.genome); this.camera = new Eye(); this.water = new Water(); this.built = null; this.flow = new Flow(); this.next = null; this.asking = false; this.version = 0;
    this.push = Array.from({ length: PUSHES }, () => ({ p: [0, 0, 0], r: .12, x: [0, 0, 0], v: [0, 0, 0], t: -9 })); this.bump = { x: [0, 0, 0], v: [0, 0, 0] }; this.drunk = 0; this.gust = 0; this.at = null; this.drawn = -1; this.shape = { top: .1, low: -this.pot.H, wide: this.pot.rim * 2 };
  }
  /** The pot it stands in now. It grew against its own one, and the rim, the soil and all that touches the plant are the same in both. */
  get pot() { return this.model?.shape || this.own; }
  /** Another pot, at once: { kind, form, n } of potkinds.js and potsets.js, or null for the one it came in. Resolves to true when it stands there, null if something newer was asked for. */
  setPot(choice) { return this.stage.draw.setPot(this.model, choice).then(ok => { this.stage.fresh(this); return ok; }); }

  // ---------- growing ----------
  /** The worker has grown the record further. info: { days, traits, genomes }. */
  set(info) { this.info = info; this.stale = true; }
  /** Ask for the plant at a day, if what we have is not close enough. Young plants change fast, old ones hardly at all. */
  see(day, playing) {
    if (this.next && !this.flow.busy) this.take(this.next); const b = this.flow.b; if (!this.info || this.asking || this.next) return; const age = Math.max(day, .2), step = playing ? 0 : Math.min(.25, .012 + age * .0012); if (b && !this.stale && (Math.abs(b.day - day) <= step || this.stage.time - this.asked < (playing ? .06 : .16 * Math.max(1, (this.stage.going || 0) / 4)))) return;      // more often would only cost: what lies between is moved, not built
    this.asking = true; this.asked = this.stage.time; this.playing = playing; this.stale = false; this.stage.ask('build', { id: this.id, day, has: b?.marks?.key }).then(b => { this.asking = false; if (b && !this.gone) this.take(b); }, e => { this.asking = false; console.error('build ' + this.id + ': ' + e.message); });
  }
  take(b) {
    const f = this.flow, was = f.b, now = this.stage.time, gap = Math.min(3, now - (this.took ?? -9)); this.next = null; if (b.marks && !b.marks.data) b.marks.data = was.marks.data;                     // the same markings as before: they are not sent twice
    const left = f.calm && f.t < f.secs ? f.secs - f.t : 0; if (f.busy || left > .2 && Math.abs(was.day - f.old.day) > 6 && Math.abs(b.day - was.day) < 1) { this.next = b; return; }      // a piece that was cut off is still dropping, or a long time is still going by
    // It moves on for a little longer than the slowest of the last ones needed, so that it never has to stop and wait. After a pause, or over a long time, it is one soft movement by itself
    this.took = now; const far = was ? Math.abs(b.day - was.day) : 0, calm = gap > 2.6 || far > 6 && far > 25 * gap, each = Math.max(gap, .8 * (this.each || 0)); this.each = calm ? 0 : each;
    f.go(b, this.playing ? clamp(gap * 1.2, .14, .4 + Math.min(.8, far / 60)) : calm ? clamp(.5 * Math.log2(1 + far), 1.2, 4) : Math.max(left, clamp(each * 1.15, .2, 2)), calm && !this.playing, far / gap, this.pot, .35 / ((this.at?.k || 300) * this.stage.ratio)); this._new();
    if (this.version === 1) Object.assign(this.shape, { top: b.top, low: b.low, wide: b.wide });
  }
  _new() { this.built = this.flow.shown; this.targets = null; this.rows = null; this.version++; }
  /** Growth goes on by dt seconds: 0 nothing moved, 1 parts have moved, 2 the plant is made of other parts */
  grow(dt) { const f = this.flow; if (!f.on) return 0; const told = f.step(dt); if (told > 1) this._new(); else if (!f.on) this.targets = null; return told; }
  /** The size it is shown at follows the plant gently, so a new flower or a cut never makes the pot jump. */
  fit(dt) { const b = this.built, s = this.shape, k = 1 - Math.exp(-dt / .45); if (b) for (const n of ['top', 'low', 'wide']) { const to = n === 'low' ? Math.min(b.low < -this.own.H - .001 ? b.low : 0, -this.pot.H) : b[n]; s[n] = Math.abs(to - s[n]) < .001 ? to : mix(s[n], to, k); } }
  /** Where every blade is, for the pointer and the mist. Worked out only when somebody needs it. */
  get leaves() { return this.targets ||= this.built ? new Targets({ ...this.built, n: this.flow.b.n }) : null; }
  slotOf = organ => { if (!this.rows) { this.rows = new Map(); this.built.id.forEach((o, i) => this.rows.set(o, i)); } return this.rows.get(organ) ?? -1; };

  bounds() { return this.shape; }
  /** How far a young plant stands out of the soil, 0 while there is nothing to see of it, null when it is no longer a small one. */
  get sprout() { const b = this.built, d = b?.organs; if (!b || b.day > 10) return null; let h = 0; for (let r = 0; r < b.n; r++) { const k = r * 64, x = clamp((b.day - d[k + 3]) / Math.max(.01, d[k + 11])); h = Math.max(h, d[k + 1] - this.own.soil + .7 * d[k + 8] * x * (2 - x)); } return h < .006 ? 0 : h; }
  /** The plant's box on the screen. */
  box() { const c = this.camera, s = this.shape, a = c.project(0, s.top, 0), b = c.project(0, -this.pot.H, 0), w = s.wide * c.k; return { x: a[0] - w / 2, y: a[1], w, h: b[1] - a[1] }; }

  // ---------- what is under the pointer ----------
  pick(x, y) {
    const b = this.built, c = this.camera; if (!b || !c.rect || !this.at) return null; const box = this.box(), pad = 14; if (x < box.x - pad - box.w * .1 || x > box.x + box.w * 1.1 + pad || y < box.y - pad || y > box.y + box.h + pad) return null;
    const T = this.leaves, S = T.strips, p = [0, 0, 0], q = [0, 0, 0], e = [0, 0, 0]; let best = null, far = 1e9;
    for (let i = 0; i < T.m; i++) {
      const o = i * 14; c.project(S[o], S[o + 1], S[o + 2], p); if (Math.abs(p[0] - x) > 260 || Math.abs(p[1] - y) > 260) { if (Math.abs(p[0] - x) > c.k * .3 || Math.abs(p[1] - y) > c.k * .3) continue; }
      c.project(S[o + 4], S[o + 5], S[o + 6], q); const w = Math.max(S[o + 3], S[o + 7]); c.project(S[o] + S[o + 8] * w, S[o + 1] + S[o + 9] * w, S[o + 2] + S[o + 10] * w, e);
      const lx = q[0] - p[0], ly = q[1] - p[1], ax = e[0] - p[0], ay = e[1] - p[1], det = lx * ay - ly * ax, dx = x - p[0], dy = y - p[1]; let off;
      if (Math.abs(det) > 4) { const s = (dx * ay - dy * ax) / det, u = (lx * dy - ly * dx) / det; off = Math.max(0, -s, s - 1) * Math.hypot(lx, ly) + Math.max(0, Math.abs(u) - 1) * Math.hypot(ax, ay); }
      else { const l2 = lx * lx + ly * ly || 1, s = clamp((dx * lx + dy * ly) / l2); off = Math.hypot(dx - lx * s, dy - ly * s); }          // edge on
      if (off > 4) continue; const depth = (p[2] + q[2]) / 2 + off * .02; if (depth < far) { far = depth; best = { row: T.owner[i] >> 2, off, depth: (p[2] + q[2]) / 2 }; }
    }
    if (best) { const k = best.row * 64, d = b.organs; return { score: 1 / (1 + best.off), organ: b.id[best.row], row: best.row, flower: d[k + 51] === 1 && b.day - d[k + 3] > d[k + 11] * .75, node: b.node[best.row], point: [d[k], d[k + 1], d[k + 2]], depth: best.depth }; }
    const J = b.joint; let near = 7; for (let i = 0; i < J.length; i += 6) { c.project(J[i + 1], J[i + 2], J[i + 3], p); const off = Math.hypot(p[0] - x, p[1] - y) - J[i + 4] * c.k; if (off < near) { near = off; best = { score: 1 / (2 + Math.max(0, off)), organ: undefined, node: J[i], point: [J[i + 1], J[i + 2], J[i + 3]], depth: p[2], stem: true }; } }
    if (best) return best;
    c.project(0, 0, 0, p); c.project(0, -this.pot.H, 0, q); const h = clamp((y - p[1]) / Math.max(1, q[1] - p[1])); if (y > p[1] - this.pot.rim * c.k * Math.sin(this.at.pitch) && y < q[1] + 5 && Math.abs(x - p[0]) < this.pot.outer(-this.pot.H * h) * c.k + 2) return { score: .2, potBody: true, depth: p[2] - this.pot.rim };
    return null;
  }

  // ---------- scissors ----------
  /** What a cut at this hit would take: { node, organs, flowers, rows, gi }. Flower stems and offsets come off whole. */
  branchAt(hit) {
    const b = this.built; if (hit?.node === undefined) return null; const J = b.joints, parent = new Map(), shoot = new Map(); for (let i = 0; i < J.length; i += 3) { parent.set(J[i], J[i + 1]); shoot.set(J[i], J[i + 2]); }
    let n = hit.node; const up = () => parent.get(n) ?? -1, low = this.genome.v.inter < .008;
    if (shoot.get(n) === -2) while (shoot.get(n) === -2 && up() >= 0) n = up();                               // a leaflet: the stem its leaf stands on
    if (shoot.get(n) === -1) while (shoot.get(up()) === -1) n = up();                                          // a flower: its whole stem
    else if (low && shoot.get(n) > 0) { const s = shoot.get(n); while (shoot.get(up()) === s) n = up(); }      // an offset of a low plant: all of it
    if (up() < 0 && shoot.get(n) === 0) return null; const off = new Set([n]); for (let i = 0; i < J.length; i += 3) if (off.has(J[i + 1])) off.add(J[i]);
    const rows = []; let flowers = 0, organs = 0, gi = null; const heads = new Set(); b.node.forEach((u, r) => { if (!off.has(u)) return; rows.push(r); const k = r * 64; if (b.organs[k + 51]) heads.add(u); else { organs++; gi ??= b.organs[k + 47]; } });
    flowers = heads.size; if (hit.row !== undefined) gi = b.organs[hit.row * 64 + 47]; return { node: n, organs, flowers, rows, gi: gi ?? 0 };
  }
  /** Where the scissors would close, on the screen: middle, width in pixels and angle. */
  cutLine(node) {
    const J = this.built.joint, L = this.built.joints, c = this.camera; let i = -1, k = -1; for (let n = 0; n < J.length; n += 6) if (J[n] === node) i = n; if (i < 0) return null; for (let n = 0; n < L.length; n += 3) if (L[n] === node) k = L[n + 1]; let j = -1; for (let n = 0; n < J.length; n += 6) if (J[n] === k) j = n;
    const a = c.project(J[i + 1], J[i + 2], J[i + 3]), b = j < 0 ? [a[0], a[1] + 1] : c.project(J[j + 1], J[j + 2], J[j + 3]), w = Math.max(14, J[i + 4] * c.k * 2 + 12); return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, w, a: Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2 };
  }
  genomeAt(hit) { return this.stage.ask('genome', { id: this.id, gi: this.built.organs[hit.row * 64 + 47] }); }

  // ---------- being touched ----------
  /** The pointer brushed this leaf, moving (dx, dy) pixels. */
  touch(organ, dx, dy) {
    const r = this.slotOf(organ); if (r < 0) return; const d = this.built.organs, k = r * 64, P = [d[k], d[k + 1], d[k + 2]], now = this.stage.time; let s = null, old = 1e9;
    for (const q of this.push) { if (now - q.t < 1.2 && Math.hypot(q.p[0] - P[0], q.p[1] - P[1], q.p[2] - P[2]) < q.r) { s = q; break; } if (q.t < old && Math.hypot(...q.x) < .004) { old = q.t; s = q; } } if (!s) return;
    if (now - s.t > 1.2) s.p = P; s.t = now; s.r = clamp(60 / this.camera.k, .05, .22); const m = Math.min(1, 22 / Math.max(1, Math.hypot(dx, dy))), f = this.camera.shove(dx * m, dy * m); for (let i = 0; i < 3; i++) s.v[i] += f[i] * 5.5; this.lively = now;
  }
  jolt(a) { for (let i = 0; i < 3; i += 2) this.bump.v[i] += (Math.random() - .5) * 9 * a; this.lively = this.stage.time; }
  /** Springs, at a fixed small step so that they feel the same at any frame rate. */
  swing(dt) {
    let still = true; const go = (s, w, z, most) => { for (let i = 0; i < 3; i++) { s.v[i] += (-w * w * s.x[i] - 2 * z * w * s.v[i]) * H; s.x[i] = clamp(s.x[i] + s.v[i] * H, -most, most); if (Math.abs(s.x[i]) > 3e-4 || Math.abs(s.v[i]) > 3e-3) still = false; } }; const H = 1 / 240;
    for (let n = Math.min(40, Math.ceil(dt / H)); n > 0; n--) { for (const s of this.push) go(s, 10, .16, .11); go(this.bump, 8, .12, .5); } this.gust *= Math.exp(-dt / .8); return !still || this.gust > .01;
  }
  /** Water drunk since the last call, 0..1 of a full pot. */
  takeWater() { const w = this.drunk; this.drunk = 0; return w; }
}
