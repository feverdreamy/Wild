// The mist that is sprayed, and drops in the air. Plain JS without three.js, so it runs in Node.
//
//   Targets   where the leaves of one plant are, as thin strips in a grid of cells: answers "what did this droplet meet?"
//             It also hands water.step() its organs, so there is one list for both.
//   Spray     every droplet, puff and falling drop in the air. emit() while spraying, fall() when a drop lets go, step() each frame.
//
// Lengths are plant units (a grown plant is about 1 tall), seconds, y up. Several plants can stand in one air: each has a place and a scale,
// or an eye that says how it is seen just now, turned or from very near.
import { UNDER, POT, organOf } from './water.js';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const turn = (q, x, y, z, o, i) => {                       // q * (x, y, z), written into o at i
  const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  o[i] = x + w * tx + b * tz - c * ty; o[i + 1] = y + w * ty + c * tx - a * tz; o[i + 2] = z + w * tz + a * ty - b * tx;
};

// ------------------------------------------------------------------------------------------------ where the leaves are

const TEX = 64, STEPS = 12, STRIPS = 4, CELL = 0.07;
// the same life curves as gl/leaf.js and gl/petal.js, only for the midrib and at rest: a droplet does not need the ruffles
function leafLine(d, k, day) {
  const slow = Math.max(d[k + 11], 0.01), a = day - d[k + 3], x = clamp(a / slow), fate = d[k + 40], st = d[k + 15];
  const size = Math.max(0.015, 1 - (1 - x) ** 2.2 * (1 + 1.2 * x)), pet = smooth(0.25, 0.8, fate) * (1 - smooth(1.3, 1.7, fate));
  const shut = mix((1 - x) ** 1.55, 1 - x * x * (3 - 2 * x), smooth(0.25, 0.8, fate)), sag = 1 - Math.exp(-Math.max(0, a - slow * 0.35) / (slow * 0.9));
  const c = d[k + 44] * shut, c1 = Math.min(c, 1.35), hug = shut * mix(0.45, 1.5, pet) * Math.min(1, d[k + 44] * 1.4), curl = d[k + 16], stalked = smooth(0.12, 0.3, st);
  return {
    size, width: d[k + 9] * mix(0.72, 1, size) * size,
    heading: s => c1 - d[k + 45] * sag * (1 + 0.4 * s) + (c - c1) * s * 1.6 + hug * (s - 0.32)
      + curl * (1 - 0.5 * shut) * mix(s ** 1.45, 0.1 * s + 0.62 * smooth(st - 0.1, st + 0.2, s) + 0.28 * s * s, stalked),
  };
}
function petalLine(d, k, day) {
  const slow = Math.max(d[k + 11], 0.01), a = day - d[k + 3], x = clamp(a / slow), fate = d[k + 40], flor = smooth(0.27, 0.38, fate), sta = smooth(1.3, 1.9, fate);
  const g = 1 - (1 - Math.min(x / mix(1, 0.92, flor), 1)) ** mix(2.2, 1.7, flor), size = Math.max(g * mix(1, 0.84 + 0.16 * x, flor), 0.015);
  const open = smooth(mix(0.02, 0.56, flor), 1, x), shut = 1 - open, life = Math.max(d[k + 10] - d[k + 3], 1), old = clamp((a - slow) / Math.max(Math.min(life, 200) - slow, 1));
  const kc = shut * 1.24 * mix(0.62, 1, flor) * (1 - sta * 0.4), curl = d[k + 16], kk = curl * mix(0.25 * (1 - flor * (1 - sta)), 1, open) * (1 + 0.12 * old);
  const p = mix(1, 1.9, smooth(0.15, -0.25, curl)), drop = d[k + 45] * old * 0.8, t0 = d[k + 44] * shut - drop * 0.55;
  return { size, width: d[k + 9] * size * mix(1, 0.8, shut * flor), heading: s => t0 + kk * s ** p + kc * s - drop * 0.5 * s * s };
}
/** Half width 0..1 along a blade: widest place, pointedness, breadth at the base. */
function halfAt(b, widest, tip, base) {
  const m = clamp(widest, 0.05, 0.95);
  if (b < m) return mix(base * base * 0.75, 1, Math.sin(1.5708 * b / m) ** mix(1.3, 0.6, base));
  const sharp = Math.max(tip, 0);
  return Math.max(0, 1 - ((b - m) / (1 - m)) ** mix(2.2, 1.05, sharp)) ** mix(0.5, 1.3, sharp);
}

export class Targets {
  /** built: what build.js returns. */
  constructor(built) {
    const { n, organs: d, day, id } = built;
    this.n = n; this.id = id; this.rowOf = new Map();
    this.organs = [];                                      // by organ number, for water.step()
    const S = this.strips = new Float32Array(n * STRIPS * 14);   // two places (xyz, half width), across (xyz), normal (xyz)
    this.owner = new Int32Array(n * STRIPS); this.m = 0;
    const P = new Float32Array(3), A = new Float32Array(3), N = new Float32Array(3), at = new Float32Array((STRIPS + 1) * 8);
    for (let row = 0; row < n; row++) {
      const k = row * TEX, kind = d[k + 51], q = [d[k + 4], d[k + 5], d[k + 6], d[k + 7]], fate = d[k + 40];
      const line = kind ? petalLine(d, k, day) : leafLine(d, k, day), L = d[k + 8] * line.size, st = clamp(d[k + 15], 0, 0.95), W = line.width;
      this.rowOf.set(id[row], row);
      if (day - d[k + 3] < 0 || L < 0.004) continue;
      this.organs[id[row]] = {
        q, length: L * (1 - st), width: W, curl: d[k + 16], bloom: d[k + 31], random: d[k + 41], fate, thick: d[k + 23], row,
        heading: [0, 1, 2, 3, 4].map(j => line.heading(st + (1 - st) * j / 4)),
      };
      if (fate > 1.3 || W < 0.004) continue;               // threads and stamens let the mist through
      // walk along the midrib, noting five stations of the blade
      let y = 0, z = 0, s = 0, j = 0;
      const note = () => { const b = j / STRIPS, h = line.heading(s); at.set([y, z, h, 0.5 * W * Math.max(0.06, halfAt(b, d[k + 12], d[k + 13], d[k + 14]))], j++ * 8); };
      const go = (to, m) => { for (let i = 0; i < m; i++) { const ds = (to - s) / (m - i), h = line.heading(s + ds / 2); y += Math.cos(h) * ds * L; z += Math.sin(h) * ds * L; s += ds; } };
      go(st, st > 0.01 ? 4 : 0); s = st; note();
      for (let i = 1; i <= STRIPS; i++) { go(st + (1 - st) * i / STRIPS, STEPS / STRIPS); note(); }
      turn(q, 1, 0, 0, A, 0);
      for (let i = 0; i < STRIPS; i++) {
        const o = this.m * 14, a = i * 8, c = a + 8, h = (at[a + 2] + at[c + 2]) / 2;
        turn(q, 0, at[a], at[a + 1], P, 0); S[o] = P[0] + d[k]; S[o + 1] = P[1] + d[k + 1]; S[o + 2] = P[2] + d[k + 2]; S[o + 3] = at[a + 3];
        turn(q, 0, at[c], at[c + 1], P, 0); S[o + 4] = P[0] + d[k]; S[o + 5] = P[1] + d[k + 1]; S[o + 6] = P[2] + d[k + 2]; S[o + 7] = at[c + 3];
        S.set(A, o + 8); turn(q, 0, -Math.sin(h), Math.cos(h), N, 0); S.set(N, o + 11);
        this.owner[this.m++] = row * STRIPS + i;
      }
    }
    this._grid();
  }

  /** Lists the strips that touch each cell of a coarse grid. */
  _grid() {
    const S = this.strips, lo = this.lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], box = new Float32Array(this.m * 6);
    for (let i = 0; i < this.m; i++) {
      const o = i * 14, w = Math.max(S[o + 3], S[o + 7]);
      for (let a = 0; a < 3; a++) {
        const r = w * Math.abs(S[o + 8 + a]) + 0.02, l = Math.min(S[o + a], S[o + 4 + a]) - r, h = Math.max(S[o + a], S[o + 4 + a]) + r;
        box[i * 6 + a] = l; box[i * 6 + 3 + a] = h; lo[a] = Math.min(lo[a], l); hi[a] = Math.max(hi[a], h);
      }
    }
    if (!this.m) lo.fill(0), hi.fill(0);
    const D = this.dim = lo.map((l, a) => clamp(Math.ceil((hi[a] - l) / CELL), 1, 48)), size = this.cell = lo.map((l, a) => Math.max((hi[a] - l) / D[a], 1e-3));
    const count = new Int32Array(D[0] * D[1] * D[2] + 1);
    const each = (i, f) => {
      const c = [0, 1, 2].map(a => [clamp(Math.floor((box[i * 6 + a] - lo[a]) / size[a]), 0, D[a] - 1), clamp(Math.floor((box[i * 6 + 3 + a] - lo[a]) / size[a]), 0, D[a] - 1)]);
      for (let z = c[2][0]; z <= c[2][1]; z++) for (let y = c[1][0]; y <= c[1][1]; y++) for (let x = c[0][0]; x <= c[0][1]; x++) f((z * D[1] + y) * D[0] + x);
    };
    for (let i = 0; i < this.m; i++) each(i, c => count[c + 1]++);
    for (let c = 0; c < count.length - 1; c++) count[c + 1] += count[c];
    this.start = count.slice(); this.list = new Int32Array(count[count.length - 1]);
    for (let i = 0; i < this.m; i++) each(i, c => { this.list[count[c]++] = i; });
  }

  /**
   * The first leaf that the short straight path from a to b crosses: { organ, face, u, v, t } or null. face: the side it came from, as water.js
   * numbers them. t: how far along the path. skip: an organ to ignore.
   * Coordinates are the plant's own.
   */
  hit(ax, ay, az, bx, by, bz, skip = -1) {
    const { lo, cell, dim: D, strips: S } = this;
    let best = null, near = 1.0001;
    if (!this.m) return null;
    const at = (p, q, k) => clamp(Math.floor(((p + q) / 2 - lo[k]) / cell[k]), -1, D[k]);
    const cx = at(ax, bx, 0), cy = at(ay, by, 1), cz = at(az, bz, 2);
    if (cx < 0 || cy < 0 || cz < 0 || cx >= D[0] || cy >= D[1] || cz >= D[2]) return null;
    const c = (cz * D[1] + cy) * D[0] + cx;
    for (let l = this.start[c]; l < this.start[c + 1]; l++) {
      const i = this.list[l], o = i * 14, nx = S[o + 11], ny = S[o + 12], nz = S[o + 13];
      const da = (ax - S[o]) * nx + (ay - S[o + 1]) * ny + (az - S[o + 2]) * nz, db = (bx - S[o]) * nx + (by - S[o + 1]) * ny + (bz - S[o + 2]) * nz;
      if (da * db > 0 || da === db) continue;
      const t = da / (da - db); if (t >= near) continue;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
      const lx = S[o + 4] - S[o], ly = S[o + 5] - S[o + 1], lz = S[o + 6] - S[o + 2], ll = lx * lx + ly * ly + lz * lz;
      const s = ((x - S[o]) * lx + (y - S[o + 1]) * ly + (z - S[o + 2]) * lz) / Math.max(ll, 1e-12);
      if (s < 0 || s > 1) continue;
      const w = Math.max(1e-4, S[o + 3] + (S[o + 7] - S[o + 3]) * s), u = ((x - S[o]) * S[o + 8] + (y - S[o + 1]) * S[o + 9] + (z - S[o + 2]) * S[o + 10]) / w;
      if (u < -1 || u > 1) continue;
      const own = this.owner[i], organ = this.id[(own / STRIPS) | 0]; if (organ === skip) continue;
      near = t; best = { organ, face: da < 0 ? organ + UNDER : organ, u, v: ((own % STRIPS) + s) / STRIPS, t };
    }
    return best;
  }

  /** Where (u, v) of a face is, at rest. Close enough to start a falling drop; Beads.placeOf() is exact when it has an answer. */
  placeOf(organ, u, v) {
    const row = this.rowOf.get(organOf(organ));
    for (let i = 0; i < this.m; i++) {
      if (((this.owner[i] / STRIPS) | 0) !== row) continue;
      const s = clamp(v) * STRIPS, j = Math.min(STRIPS - 1, Math.floor(s)), f = s - j, S = this.strips, o = (i + j) * 14, w = (S[o + 3] + (S[o + 7] - S[o + 3]) * f) * u;
      return { x: S[o] + (S[o + 4] - S[o]) * f + S[o + 8] * w, y: S[o + 1] + (S[o + 5] - S[o + 1]) * f + S[o + 9] * w, z: S[o + 2] + (S[o + 6] - S[o + 2]) * f + S[o + 10] * w };
    }
    return null;
  }
}

/**
 * The outside of a pot as a map of radii: once round it, and from just under the rim down to its foot. Drawn from the mesh that is seen, so a drop
 * stands on that and not on a simpler shape. organ: what water.step() needs to know of it.
 */
export class Wall {
  constructor(at, normal, index, { H, footH = 0, rim, lifted }, { raw = false, shine = 0.9 } = {}) {
    const top = this.top = -0.004, tall = this.tall = H - footH + top, W = Wall.W, h = Wall.H, m = this.map = new Float32Array(W * h), n = at.length / 3, X = new Float32Array(n), Y = new Float32Array(n), R = new Float32Array(n);
    this.raw = raw; this.shine = shine; this.rim = rim;     // bare clay drinks what falls on it
    this.organ = { q: [1, 0, 0, 0], length: tall, width: 2 * Math.PI * rim, bloom: 0, random: 0.5, thick: 0, fate: 0, hangs: !!lifted };
    // each corner as a place on the map; R stays 0 where the clay does not look outward
    for (let i = 0; i < n; i++) { const k = i * 3, x = at[k], z = at[k + 2], r = Math.hypot(x, z); Y[i] = (top - at[k + 1]) / tall * (h - 1); if (Y[i] > -4 && Y[i] < h + 3 && x * normal[k] + z * normal[k + 2] > 0.05 * r) { X[i] = (Math.atan2(z, x) / 6.2831853 + 0.5) * W; R[i] = r; } }
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i], b = index[i + 1], c = index[i + 2]; if (!R[a] || !R[b] || !R[c]) continue;
      const ax = X[a], ay = Y[a], bx = X[b] + Math.round((ax - X[b]) / W) * W, by = Y[b], cx = X[c] + Math.round((ax - X[c]) / W) * W, cy = Y[c];      // across the seam
      const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay), y1 = Math.min(h - 1, Math.max(ay, by, cy)), x1 = Math.max(ax, bx, cx); if (Math.abs(d) < 1e-9) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= y1; y++) for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= x1; x++) {
        const p = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / d, q = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / d;
        if (p > -1e-3 && q > -1e-3 && p + q < 1.001) { const k = y * W + ((x % W) + W) % W; m[k] = Math.max(m[k], R[a] + (R[b] - R[a]) * p + (R[c] - R[a]) * q); }
      }
    }
    for (let y = 1; y < h; y++) for (let x = 0; x < W; x++) if (!m[y * W + x]) m[y * W + x] = m[(y - 1) * W + x];      // under an overhang: as wide as just above
  }
  /** Did the short path from a to b come in through the wall? { organ, face, u, v, t } or null. */
  hit(ax, ay, az, bx, by, bz) {
    const v = (this.top - by) / this.tall; if (v < 0.01 || v > 0.985) return null;
    const r = Math.hypot(bx, bz); if (r > this.rim * 1.3) return null;
    const s = Math.atan2(bz, bx) / 3.14159265, R = this.map[Math.round(v * (Wall.H - 1)) * Wall.W + Math.round((s + 1) / 2 * Wall.W) % Wall.W];
    return r < R && Math.hypot(ax, az) >= R - 0.01 && Math.abs(s) < 0.96 ? { organ: POT, face: POT, u: s, v, t: 1 } : null;
  }
}
Wall.W = 256; Wall.H = 64;

// ------------------------------------------------------------------------------------------------ what is in the air

export const AIR = 1100, AIR_STRIDE = 12;                  // x y z, vx vy vz, radius, age, life, random, kind, scale (of a ring: 1 on the ground, 0 on a leaf)
export const MIST = 0, PUFF = 1, DROP = 2, CRUMB = 3, RING = 4, POLLEN = 5;
const GRAVITY = 2.7;                                       // slower than life: at this size real gravity is too quick to watch
const RATE = 520, PUFFS = 230, REACH = 2.7, CONE = 0.19;    // droplets a second, soft puffs a second, speed at the nozzle, half angle

export class Spray {
  constructor(random = Math.random) {
    this.a = new Float32Array(AIR * AIR_STRIDE); this.n = 0; this.r = random;
    this.from = new Map();                                 // falling drop's random -> organ it left, so it does not land where it started
    this.t = 0; this.owed = 0; this.puffs = 0; this.landed = []; this.caught = [];
    this.side = -1; this.swing = -1; this.at = [0, 0, 0]; this.scale = 1; this.p = [0, 0, 0]; this.q = [0, 0, 0];
  }
  get busy() { return this.n > 0; }

  _put(x, y, z, vx, vy, vz, r, life, kind, scale = 1) {
    if (this.n >= AIR) return -1;
    this.a.set([x, y, z, vx, vy, vz, r, 0, life, this.r(), kind, scale], this.n * AIR_STRIDE);
    return this.n++;
  }
  _gauss() { return Math.sqrt(-2 * Math.log(1 - this.r() * 0.999)) * Math.cos(this.r() * 6.2832); }

  /** Which way mist goes from x: -1 to the left, 1 to the right. The bottle in the hand (app.js) asks as well, so it always points the way it sprays. */
  lean(x, middle, scale) { if ((middle - x) * this.side < -0.12 * scale) this.side = -this.side; return this.side; }

  /**
   * Where the nozzle is and which way it points, for mist that comes down round (x, y, z). It stands before the plant and a little to one side, and
   * throws upward and across the picture, so its fan can be seen. middle: x of the plant, toward which it leans. It changes sides only well past
   * that, and swings over, so a hand that moves about over the plant never makes it jump.
   */
  aim(x, y, z, middle, scale, dt) {
    this.lean(x, middle, scale);
    this.swing += (this.side - this.swing) * (1 - Math.exp(-dt * 7));
    const w = this.swing * scale;
    return { from: [x - 0.05 * w, y + 0.03 * scale, z + 0.32 * scale], dir: [0.24 * w, 0.06 * scale, -0.32 * scale] };
  }

  /**
   * Spraying for dt seconds from a nozzle at x, y, z. dir: the way it points (any length). scale: how large the cone is, so it looks the same
   * against a small pot and from very near. push 0..1: how hard it is pressed.
   */
  emit(x, y, z, dir, dt, { scale = 1, push = 1 } = {}) {
    const l = Math.hypot(...dir) || 1, d = dir.map(v => v / l);
    // two directions square to it
    let e = Math.abs(d[2]) < 0.9 ? [d[1], -d[0], 0] : [0, d[2], -d[1]]; const el = Math.hypot(...e); e = e.map(v => v / el);
    const f = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    // a hand pump breathes: strong at first, then steady with a slight pulse
    const pulse = 0.86 + 0.14 * Math.sin(this.t * 19);
    const shoot = (spread, speed) => {
      const a = this._gauss() * spread, b = this._gauss() * spread;
      return [0, 1, 2].map(i => (d[i] + e[i] * a + f[i] * b) * speed * scale);
    };
    this.scale = scale;
    for (this.owed += RATE * push * pulse * dt; this.owed >= 1; this.owed--) {
      const big = this.r() < 0.09 ? 0.3 + 0.7 * this.r() ** 2 : 0, r = 0.0007 + 0.0011 * this.r() ** 2 + 0.0040 * big, late = this.r() * dt;
      const v = shoot(CONE * (big ? 0.6 : 0.75 + 0.5 * this.r()), REACH * (0.62 + 0.5 * this.r() - 0.30 * big));      // the heavy ones stay in the middle and drop soon
      const i = this._put(x + v[0] * late, y + v[1] * late, z + v[2] * late, ...v, r * scale, 0.9 + 1.5 * this.r() + 0.8 * big, MIST, scale);
      if (i < 0) break;
    }
    for (this.puffs += PUFFS * push * dt; this.puffs >= 1; this.puffs--) {
      const v = shoot(CONE * 0.75, REACH * (0.30 + 0.70 * this.r()));
      this._put(x + v[0] * 0.02, y + v[1] * 0.02, z + v[2] * 0.02, ...v, 0.016 * scale, 0.8 + 1.3 * this.r(), PUFF, scale);
    }
  }

  /** One grain of pollen, thrown up from a flower that was touched. Call it a few dozen times for a puff. */
  dust(x, y, z, scale = 1) {
    const a = this.r() * 6.2832, v = (0.10 + 0.55 * this.r() ** 2) * scale, w = 0.02 * scale;
    const up = (0.15 + 0.45 * this.r()) * scale, size = (0.0016 + 0.0016 * this.r()) * scale, g = () => this._gauss() * w;
    this._put(x + g(), y + g(), z + g(), Math.cos(a) * v, up, Math.sin(a) * v, size, 1.4 + 1.6 * this.r(), POLLEN, scale);
  }

  /** A drop lets go of a leaf. scale: of its plant. */
  fall(x, y, z, r, organ = -1, plant = null, scale = 1) {
    const i = this._put(x, y, z, 0, 0, 0, r * scale, 3, DROP, scale);
    if (i >= 0) this.from.set(this.a[i * AIR_STRIDE + 9], { organ: organOf(organ), plant });
  }

  /**
   * Moves everything on by dt.
   * plants: [{ targets, wall, water, scale, soil (height), rim (radius), floor (height) }], heights in the plant's own space. Where it stands: x, y, z,
   * or, seen through a camera of view.js, eye: that camera, px: pixels to a unit of the air, high: height of the screen in pixels.
   * Returns { landed: [{ size 0..1, x, on: 'leaf' | 'soil' | 'pot' | 'floor', plant, organ }], caught: Map plant -> water volume }.
   * landed is for the sound (pan comes from x) and for giving a struck leaf a nudge.
   */
  step(dt, plants) {
    const a = this.a; this.t += dt; this.landed.length = 0; this.caught = new Map();
    for (let i = this.n - 1; i >= 0; i--) {
      const o = i * AIR_STRIDE, kind = a[o + 10], x = a[o], y = a[o + 1], z = a[o + 2];
      const age = a[o + 7] += dt;
      if (age > a[o + 8]) { this._remove(i); continue; }
      if (kind === RING) continue;
      // air holds small droplets back at once and large ones hardly at all; the jet carries its own air along for a moment
      const size = a[o + 11], r = a[o + 6] / size, jet = Math.exp(-age * 5);
      const drag = kind === DROP ? 0.12 : kind === PUFF ? 3.4 * (1 - 0.55 * jet) : Math.min(11, 0.011 / Math.max(r, 3e-4)) * (1 - 0.6 * jet);
      // mist is as large as the picture and moves with it. A drop belongs to its plant: from very near it falls slower than it should, so that it can be seen
      const k = Math.exp(-drag * dt), fall = kind === PUFF ? 0.10 * size : kind === POLLEN ? 0.35 * size : kind === MIST ? 0.62 * GRAVITY * size : GRAVITY * Math.sqrt(size);
      a[o + 3] *= k; a[o + 5] *= k; a[o + 4] = a[o + 4] * k - fall * dt;
      if (kind === MIST || kind === PUFF || kind === POLLEN) {                // the room's slow air, the same for neighbours, so the cloud drifts as one
        const w = 0.20 * size * dt * (1 - jet), t = this.t, X = x / size, Y = y / size, Z = z / size;
        a[o + 3] += w * (Math.sin(Y * 5.1 + t * 0.9) + 0.6 * Math.sin(Z * 7 + X * 3.1 - t * 1.3));
        a[o + 4] += w * 0.8 * Math.sin(X * 6.3 - t * 0.7 + Z * 2);
        a[o + 5] += w * Math.sin(X * 4.7 + Y * 3.3 + t * 1.1);
      }
      const nx = a[o] = x + a[o + 3] * dt, ny = a[o + 1] = y + a[o + 4] * dt, nz = a[o + 2] = z + a[o + 5] * dt;
      if (kind === PUFF || kind === POLLEN) continue;
      if (this._meet(i, kind, x, y, z, nx, ny, nz, plants)) this._remove(i);
    }
    return { landed: this.landed, caught: this.caught };
  }

  /** A place in the air as the plant knows it. Through a camera it is found the way it is seen, however the plant is turned or held. */
  _into(p, x, y, z, o) {
    const s = p.scale || 1, e = p.eye;
    if (!e) { o[0] = (x - (p.x || 0)) / s; o[1] = (y - (p.y || 0)) / s; o[2] = (z - (p.z || 0)) / s; return o; }
    const w = e.D - z / s, a = (x * p.px - e.px) * w / e.f, b = (e.py - p.high + y * p.px) * w / e.f;
    for (let i = 0; i < 3; i++) o[i] = e.eye[i] + e.fwd[i] * w + e.right[i] * a + e.up[i] * b;
    return o;
  }

  /** True when the droplet is gone from the air. */
  _meet(i, kind, x, y, z, nx, ny, nz, plants) {
    const a = this.a, o = i * AIR_STRIDE, from = kind === DROP ? this.from.get(a[o + 9]) : null;
    for (const p of plants) {
      const [ax, ay, az] = this._into(p, x, y, z, this.p), [bx, by, bz] = this._into(p, nx, ny, nz, this.q);
      const h = p.targets && p.targets.hit(ax, ay, az, bx, by, bz, from && from.plant === p ? from.organ : -1);
      if (h && this._strike(h, kind, x + (nx - x) * h.t, y + (ny - y) * h.t, z + (nz - z) * h.t, o, p)) return true;
      const w = !h && p.wall && by < 0 && p.wall.hit(ax, ay, az, bx, by, bz); if (from && from.plant === p) from.hidden = this._hidden(p, bx, by, bz);
      if (w) { if (!p.wall.raw) this._strike(w, kind, nx, ny, nz, o, p); return true; }
      if (kind === CRUMB && a[o + 4] > 0) continue;
      const d = Math.hypot(bx, bz), rim = p.rim ?? 0.2;
      if (d < rim && by < (p.soil ?? -0.03)) { this._ground(kind, nx, ny, nz, o, p, 'soil'); return true; }
      if (d < rim * 2.2 && by < (p.floor ?? -0.5)) { this._ground(kind, nx, ny, nz, o, p, 'floor'); return true; }
    }
    return false;
  }

  _strike(h, kind, x, y, z, o, p) {
    const w = p.water, s = p.scale || 1, size = this.a[o + 11], r = this.a[o + 6] / (kind === MIST ? size : s);      // the finest cone still leaves dew of the right size
    if (kind === MIST) {
      if (this.r() < 0.16) return false;                   // some drift past
      if (this.r() > 1.6 * size / s) return true;          // from very near all of it comes down in one small place
      // what we draw as one droplet stands for a small cloud of them
      const g = h.organ === POT ? p.wall.organ : p.targets.organs[h.organ];
      if (!g) return true;
      let took = 0;
      const drop = r > 0.0023 ? r : this.r() < 0.07 ? 0.0022 + 0.0022 * this.r() ** 2 : 0;      // now and then the cloud has already gathered into a drop
      if (drop) { w.add(h.face, h.u, h.v, drop); took = drop ** 3; }
      for (let k = r > 0.0023 ? 3 : 9; k > 0; k--) {
        const du = this._gauss() * 0.022 / Math.max(g.width * 0.5, 1e-3), dv = this._gauss() * 0.022 / Math.max(g.length, 1e-3);
        if (Math.abs(h.u + du) < 0.97 && h.v + dv > 0.01 && h.v + dv < 0.985) took += w.haze(h.face, h.u + du, h.v + dv, 0.0005 + 0.0009 * this.r());
      }
      if (h.organ !== POT) this.caught.set(p, (this.caught.get(p) || 0) + took);
      return true;
    }
    if (kind === CRUMB) { w.haze(h.face, h.u, h.v, Math.min(r, 0.0016)); return true; }
    // a falling drop strikes a leaf: most of it stays and joins the water there, a few crumbs fly
    w.add(h.face, h.u, h.v, r * 0.93);
    if (!this._hidden(p, ...this._into(p, x, y, z, this.q))) this._crown(x, y, z, r * s, 5, s, 0);
    this.landed.push({ size: clamp((r - 0.004) / 0.0055), x, on: h.organ === POT ? 'pot' : 'leaf', plant: p, organ: h.organ, u: h.u, v: h.v });
    return true;
  }

  /** The air is laid over the plant, so what is behind a leaf or the wall of the pot has to know it: a walk from there towards the eye. */
  _hidden(p, x, y, z) {
    const e = p.eye?.eye, T = p.targets; if (!e || !T?.m) return false;
    const P = [x, y, z], l = Math.hypot(e[0] - x, e[1] - y, e[2] - z), D = P.map((q, n) => (e[n] - q) / l), d = Math.min(...T.cell) * 0.9, R = (p.rim ?? 0.2) * 1.3, [i, j, k] = D;
    let end = l; D.forEach((q, n) => { if (q) end = Math.min(end, ((q > 0 ? Math.max(R, T.lo[n] + T.dim[n] * T.cell[n]) : Math.min(-R, T.lo[n])) - P[n]) / q); });      // where the way leaves the plant and its pot
    for (let s = 0.014; s < end; s += d) { const t = s + d, X = x + i * s, Y = y + j * s, Z = z + k * s; if (T.hit(X, Y, Z, x + i * t, y + j * t, z + k * t) || Y < 0 && p.wall?.hit(x + i * t, y + j * t, z + k * t, X, Y, Z)) return true; }
    return false;
  }
  _ground(kind, x, y, z, o, p, on) {
    const s = p.scale || 1, r = this.a[o + 6] / (kind === MIST ? this.a[o + 11] : s);
    if (kind === MIST) { if (on === 'soil') this.caught.set(p, (this.caught.get(p) || 0) + r ** 3); return; }
    if (kind !== DROP) return;
    if (!this._hidden(p, ...this._into(p, x, y, z, this.q))) this._crown(x, y, z, r * s, on === 'floor' ? 7 : 3, s);
    this.landed.push({ size: clamp((r - 0.004) / 0.0055), x, on, plant: p, organ: -1 });
  }
  /** The small splash: a ring that opens and crumbs thrown up. */
  _crown(x, y, z, r, crumbs, scale, open = 1) {              // open: 1 on the ground, 0 on a leaf, where the ring ends with the leaf
    this._put(x, y + r * 0.3, z, 0, 0, 0, r, 0.34, RING, open);
    for (let k = 0; k < crumbs; k++) {
      const a = this.r() * 6.2832, t = scale ** 0.75, v = (0.22 + 0.25 * this.r()) * t;
      this._put(x + Math.cos(a) * r * 0.6, y + r * 0.6, z + Math.sin(a) * r * 0.6, Math.cos(a) * v, (0.45 + 0.45 * this.r()) * t, Math.sin(a) * v, r * (0.09 + 0.13 * this.r()), 0.7, CRUMB, scale);
    }
  }
  _remove(i) {
    const a = this.a, l = --this.n;
    if (a[i * AIR_STRIDE + 10] === DROP) this.from.delete(a[i * AIR_STRIDE + 9]);
    if (i !== l) a.copyWithin(i * AIR_STRIDE, l * AIR_STRIDE, (l + 1) * AIR_STRIDE);
  }
}
