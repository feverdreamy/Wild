// Water on leaves. Each drop lives at (u, v) on one face of an organ, so it rides along when the leaf moves.
// A face is the number of the organ, and half a number more for its underside. Water on the two sides of a leaf never meets.
// Small drops cling. Drops that touch become one. When a drop is too heavy for its slope it runs down the leaf, swallowing
// others and leaving a fine trail, then hangs from the lowest point until it falls. All of it slowly dries.
// While music plays, a leaf trembles most between its still lines, and drops are shaken along until they reach one.
//
// Three layers, coarse to fine:
//   a      the drops: they move, join, run and fall. This is the layer other code may read.
//   fine   the silver mist: thousands of specks that never move. They dry, or are swallowed by a drop that touches them.
//   trail  the thin film a running drop leaves behind it.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const MAX = 1400, STRIDE = 8;                       // face, u, v, radius, birth, random, stretch, hang
export const FINE = 9000, FINE_STRIDE = 8;                 // face, u, v, radius at birth, birth, random, 0, 0
export const TRAIL = 512, TRAIL_STRIDE = 8;                // face, u, v, half width, birth, slot of the point before (-1 none), 0, 0

export const DRYING = 0.0000085;                           // radius lost a second by the smallest specks
const SPECK = 0.0019;                                      // a speck that grows past this becomes a drop
const TRAIL_LIFE = 26;                                     // seconds until a trail has dried
const FATTEST = 0.0130;                                    // more than this cannot stay together
const FOOT = 1.42, FOOT_WAXY = 1.12;                       // how far a drop spreads on the leaf, in its own radii: they join when their feet touch

export const UNDER = .5, organOf = Math.floor;
export const POT = -2;                                     // the wall of the pot is one more face: u once round it, v from the rim down to the foot. See Wall in spray.js

export class Water {
  constructor() {
    this.a = new Float32Array(MAX * STRIDE); this.n = 0;
    this.vel = new Float32Array(MAX);
    this.last = new Int32Array(MAX).fill(-1);              // the newest trail point of each drop
    this.fine = new Float32Array(FINE * FINE_STRIDE); this.nFine = 0;
    this.trail = new Float32Array(TRAIL * TRAIL_STRIDE); this.nTrail = 0;
    this.ripe = false;                                     // is a drop about to fall? Only then must somebody know where exactly it hangs
    this.fallen = []; this.byOrgan = new Map(); this.fineOf = new Map(); this.next = new Int32Array(FINE);
    this.wet = new Map();                                  // face -> 0 dry .. 1 soaked
    this.film = new Map();                                 // face -> fine water that still wants to creep to the tip, same scale
    this.organs = null; this.t = 0; this.tick = 0;
    this.dirty = true; this.fineFrom = 0; this.fineTo = 0;
  }

  clear() {
    this.n = this.nFine = this.nTrail = 0;
    this.trail.fill(0); this.fineOf.clear(); this.byOrgan.clear(); this.wet.clear(); this.film.clear(); this.last.fill(-1);
    this.dirty = true;
  }

  add(organ, u, v, r) {
    if (this.n >= MAX) this._drop(this._smallest());       // the smallest makes room
    const i = this.n++;
    this.a.set([organ, clamp(u, -0.96, 0.96), clamp(v, 0.02, 0.985), r, this.t, Math.random(), 0, 0], i * STRIDE);
    this.vel[i] = 0; this.last[i] = -1; this.dirty = true;
    this._soak(organ, 14 * r * r, r < 0.006);
    return i;
  }

  /** One speck of mist. It feeds the drop or speck it lands on, or stays where it is. Gives the volume it brought. */
  haze(organ, u, v, r) {
    const g = this.organs?.[organOf(organ)], volume = 5 * r ** 3;                      // a speck is drawn with a crowd of smaller ones round it
    this._soak(organ, 16 * r * r, true);
    if (g) {
      const L = g.length || 1e-3, W = Math.max(1e-4, g.width) * 0.5, a = this.a, f = this.fine;
      for (const i of this.byOrgan.get(organ) || []) {
        const o = i * STRIDE;
        if (i >= this.n || a[o] !== organ) continue;
        if (Math.hypot((a[o + 1] - u) * W, (a[o + 2] - v) * L) < a[o + 3] * 1.25 + 0.002) {
          a[o + 3] = Math.min(FATTEST, Math.cbrt(a[o + 3] ** 3 + volume)); this.dirty = true;
          return volume;
        }
      }
      for (let k = this.fineOf.get(organ) ?? -1; k >= 0; k = this.next[k]) {
        const o = k * FINE_STRIDE, now = this.fineNow(k);
        if (now <= 0 || Math.hypot((f[o + 1] - u) * W, (f[o + 2] - v) * L) > (now + r) * 1.2) continue;
        const grown = Math.cbrt(now ** 3 + volume);
        if (grown > SPECK) { f[o + 3] = 0; this._touchFine(k); this.add(organ, f[o + 1], f[o + 2], grown); }
        else { f[o + 3] = grown; f[o + 4] = Math.min(f[o + 4], this.t - 1); f[o + 3] += (this.t - f[o + 4]) * DRYING; this._touchFine(k); }
        return volume;
      }
    }
    if (this.nFine >= FINE) return 0;
    const k = this.nFine++;
    this.fine.set([organ, clamp(u, -0.97, 0.97), clamp(v, 0.015, 0.985), r, this.t, Math.random(), 0, 0], k * FINE_STRIDE);
    this.next[k] = this.fineOf.get(organ) ?? -1; this.fineOf.set(organ, k);
    this._touchFine(k);
    return volume;
  }

  /** Radius of a speck now. */
  fineNow(k) { const o = k * FINE_STRIDE, r = this.fine[o + 3]; return r > 0 ? r - (this.t - this.fine[o + 4]) * DRYING : 0; }
  /**
   * organs: the plant's organs in drawing order. up: world up in plant space. alive(i): is the organ still there.
   * shake(organ): 0..1, how hard this leaf is trembling to sound now.
   * An organ needs { q, length, width, curl, bloom, random }; `heading` (5 angles from base to tip) replaces curl when it is there.
   */
  step(dt, organs, alive, shake) {
    this.t += dt; this.fallen.length = 0; this.organs = organs; this.ripe = false;
    if ((this.tick += dt) > 0.5) { this._housekeep(this.tick, alive); this.tick = 0; }
    if (!this.n) return this.fallen;

    const a = this.a, map = this.byOrgan, gone = [];
    map.clear();
    for (let i = 0; i < this.n; i++) { const id = a[i * STRIDE]; let l = map.get(id); if (!l) map.set(id, l = []); l.push(i); }
    for (const [id, list] of map) {
      const g = organs[organOf(id)];
      if (!g || !alive(organOf(id))) { gone.push(...list); continue; }
      const leaf = frameOf(g, id % 1 > 0), tremble = shake ? shake(organOf(id)) : 0;
      for (const i of list) if (!this._move(i, id, g, leaf, tremble, dt)) { gone.push(i); a[i * STRIDE + 3] = 0; }
      if (list.length > 1) this._join(list, leaf, gone);
    }
    if (gone.length) for (const i of [...new Set(gone)].sort((p, q) => q - p)) this._drop(i);
    this.dirty = true;
    return this.fallen;
  }

  /** One drop for one moment. False when it has gone. */
  _move(i, id, g, leaf, tremble, dt) {
    const a = this.a, o = i * STRIDE, { L, W } = leaf;
    let u = a[o + 1], v = a[o + 2], r = a[o + 3];
    // drying: a fine mist goes in a minute or two, fat drops last about twenty
    r -= dt * (DRYING + r * 0.001);
    if (r < 0.0011) return false;
    const down = leaf.down(v), side = leaf.side;                                   // + means toward the tip / toward +u
    const slope = Math.hypot(down, side), heavy = r * r * slope * (1 + 3 * Math.max(0, r / (W * 0.16) - 1));   // a small leaf cannot hold a fat drop
    const hold = 0.000050 * (1 + (g.bloom || 0) * -0.35) * (1 - 0.8 * smooth(this.film.get(id) || 0, 0.25, 0.8));      // waxy leaves let go sooner, and water slides on wet
    const atTip = v > 0.955 && down > 0.1, atBase = v < 0.05 && down < -0.1, atEdge = Math.abs(u) > 0.94 && side * u > 0.35;
    const over = leaf.over(v), full = 0.0070 + 0.0018 * a[o + 5];                  // about as large as a real drop gets before it falls
    const most = k => { if (r > k * 0.88) this.ripe = true; return r > k; };
    const fall = () => { this.fallen.push({ organ: id, u, v, r: Math.min(r, 0.0092), birth: a[o + 4], random: a[o + 5] }); return false; };

    if (atTip && id === POT && !g.hangs) return false;                             // runs out under the foot
    if (atTip || atEdge) {
      a[o + 7] = Math.min(1, a[o + 7] + dt * 1.4);
      this.vel[i] *= Math.exp(-dt * 8);
      const small = Math.min(1, Math.max(0.6, W / 0.075));                         // a small leaf has a fine tip and holds less
      if (most(full * small)) return fall();
    } else if (atBase) {
      r -= dt * 0.004;                                                             // runs away down the stem
      if (r < 0.0015) return false;
    } else {
      const want = heavy > hold ? Math.min(0.36, (heavy - hold) * 1100 + 0.02) : 0;
      this.vel[i] += (want - this.vel[i]) * (1 - Math.exp(-dt * (want ? 2.2 : 7)));
      const s = this.vel[i] * dt;
      if (s > 1e-6) {
        const v0 = v, steep = Math.max(slope, 0.2);
        v += s * down / steep / L;
        if (id !== POT) u += (s * side / steep - u * s * 0.9) / W * 0.6;            // runs follow the midrib groove
        if (this.vel[i] > 0.05) r = this._leave(i, id, u, v, v0, r, leaf, dt);
        r = this._swallow(id, u, v, r, leaf);
      }
      // under a face that looks at the ground a fat drop hangs, and lets go when it is too heavy
      if (over > 0.4 && most(full * 1.15 / over)) return fall();
      a[o + 7] += clamp((over > 0.4 ? 0.8 * over * smooth(r, 0.0040, 0.0075) : 0) - a[o + 7], -dt * 3, dt * 1.4);
    }
    if (tremble > 0.02 && a[o + 7] < 0.1) [u, v] = shaken(g, L, u, v, tremble, dt);
    a[o + 1] = clamp(u, -0.97, 0.97); a[o + 2] = clamp(v, 0.02, 0.985); a[o + 3] = r;
    a[o + 6] += (clamp(this.vel[i] * 3.2, 0, 1) - a[o + 6]) * (1 - Math.exp(-dt * 6));
    return true;
  }

  /** What a running drop leaves behind: now and then a small bead, and a film along its path. */
  _leave(i, id, u, v, v0, r, leaf, dt) {
    if (r > 0.006 && Math.random() < dt * 9 && this.n < MAX - 8) {
      const back = (v - v0) * 2 + Math.sign(v - v0) * 0.02;
      this.add(id, u + (Math.random() - 0.5) * 0.05, v - back, 0.0016 + Math.random() * 0.0016);
      r *= 0.996;
    }
    const f = this.trail, p = this.last[i], q = p * TRAIL_STRIDE;
    const mine = p >= 0 && f[q] === id && f[q + 4] > this.t - 1.5;
    if (!mine || Math.hypot((f[q + 1] - u) * leaf.W, (f[q + 2] - v) * leaf.L) > Math.max(0.004, r * 0.9)) {
      const k = this.nTrail++ % TRAIL;
      f.set([id, u, v, r * 0.72, this.t, mine ? p : -1, 0, 0], k * TRAIL_STRIDE);
      // the point this one overwrites may still be named as someone's neighbour
      for (let j = 0; j < TRAIL; j++) if (f[j * TRAIL_STRIDE + 5] === k && j !== k) f[j * TRAIL_STRIDE + 5] = -1;
      this.last[i] = k;
      this._soak(id, 6 * r * r);
    }
    return r;
  }

  /** A moving drop wipes up the mist in its way. */
  _swallow(id, u, v, r, { L, W }) {
    const f = this.fine;
    let volume = r ** 3;
    for (let k = this.fineOf.get(id) ?? -1; k >= 0; k = this.next[k]) {
      const o = k * FINE_STRIDE;
      if (!(f[o + 3] > 0) || Math.hypot((f[o + 1] - u) * W, (f[o + 2] - v) * L) > r * 1.12) continue;
      volume += Math.max(0, this.fineNow(k)) ** 3; f[o + 3] = 0; this._touchFine(k);
    }
    return Math.min(FATTEST, Math.cbrt(volume));
  }

  /** Touching drops join, keeping their volume. */
  _join(list, { L, W, foot }, gone) {
    const a = this.a;
    for (let p = 0; p < list.length; p++) {
      const i = list[p], o = i * STRIDE;
      if (!a[o + 3]) continue;
      for (let q = p + 1; q < list.length; q++) {
        const j = list[q], s = j * STRIDE;
        if (!a[s + 3]) continue;
        const dx = (a[o + 1] - a[s + 1]) * W, dy = (a[o + 2] - a[s + 2]) * L, reach = (a[o + 3] + a[s + 3]) * foot;
        if (dx * dx + dy * dy >= reach * reach) continue;
        const vi = a[o + 3] ** 3, vj = a[s + 3] ** 3, t = vj / (vi + vj);
        a[o + 1] += (a[s + 1] - a[o + 1]) * t; a[o + 2] += (a[s + 2] - a[o + 2]) * t;
        a[o + 3] = Math.min(FATTEST, Math.cbrt(vi + vj));
        if (t > 0.5) { this.last[i] = this.last[j]; a[o + 6] = a[s + 6]; a[o + 7] = a[s + 7]; }     // the bigger one sets the shape
        this.vel[i] = Math.max(this.vel[i], this.vel[j]);
        a[s + 3] = 0; gone.push(j);
      }
    }
  }

  /** Twice a second: forget dried mist and trails, let leaves dry. */
  _housekeep(dt, alive) {
    const f = this.fine;
    let dead = 0;
    for (let k = 0; k < this.nFine; k++) if (this.fineNow(k) <= 0.00012 || !alive(organOf(f[k * FINE_STRIDE]))) dead++;
    if (dead > Math.max(24, this.nFine * 0.04) || (dead && dead === this.nFine)) {
      let m = 0;
      this.fineOf.clear();
      for (let k = 0; k < this.nFine; k++) {
        if (this.fineNow(k) <= 0.00012 || !alive(organOf(f[k * FINE_STRIDE]))) continue;
        if (m !== k) f.copyWithin(m * FINE_STRIDE, k * FINE_STRIDE, (k + 1) * FINE_STRIDE);
        const id = f[m * FINE_STRIDE];
        this.next[m] = this.fineOf.get(id) ?? -1; this.fineOf.set(id, m++);
      }
      this.nFine = m; this.fineFrom = 0; this.fineTo = m;
    }
    const trail = this.trail;
    for (let q = 0; q < trail.length; q += TRAIL_STRIDE) {
      if (trail[q + 3] && this.t - trail[q + 4] > TRAIL_LIFE) { trail[q + 3] = 0; }
    }
    this._drain(dt, alive);
    const dry = Math.exp(-dt / 75);
    for (const m of [this.wet, this.film]) for (const [id, w] of m) if (w * dry < 0.004) m.delete(id); else m.set(id, w * dry);
  }

  /** The film on a soaked leaf creeps to its tip and gathers there, so a leaf that was sprayed well goes on dripping for a while. */
  _drain(dt, alive) {
    for (const [id, w] of this.film) {
      const g = this.organs?.[organOf(id)];
      if (w < 0.22 || !g || !alive(organOf(id)) || g.width < 0.02) continue;
      const down = frameOf(g).down(1);
      if (down < 0.3) continue;
      const give = Math.min(1, (w - 0.2) * 2) * down * dt, a = this.a;
      const tip = (this.byOrgan.get(id) || []).find(i => i < this.n && a[i * STRIDE] === id && a[i * STRIDE + 2] > 0.955);
      if (tip !== undefined) a[tip * STRIDE + 3] += give * 0.0013;
      else if (Math.random() < give * 0.9) this.add(id, 0, 0.985, 0.0034);
      this.film.set(id, w - give * 0.06);
    }
  }

  /** area: the leaf area this water covers. creeps: it came as fine drops, so it goes on moving as a film. */
  _soak(organ, area, creeps = false) {
    const g = this.organs?.[organOf(organ)], size = g ? Math.max(1e-4, g.length * g.width * 0.6) : 0.02;
    const add = (m, k) => m.set(organ, Math.min(1, (m.get(organ) || 0) + k * area / size));
    add(this.wet, creeps ? 2.4 : 1); if (creeps) add(this.film, 1);                  // the shine of the leaf shows long before there is enough to run
  }
  _touchFine(k) {
    const none = this.fineTo <= this.fineFrom;
    this.fineFrom = none ? k : Math.min(this.fineFrom, k);
    this.fineTo = none ? k + 1 : Math.max(this.fineTo, k + 1);
  }
  _smallest() {
    let s = 0;
    for (let i = 1; i < 24; i++) { const j = Math.floor(Math.random() * this.n); if (this.a[j * STRIDE + 3] < this.a[s * STRIDE + 3]) s = j; }
    return s;
  }
  _drop(i) {
    const l = --this.n;
    if (i !== l) { this.a.copyWithin(i * STRIDE, l * STRIDE, (l + 1) * STRIDE); this.vel[i] = this.vel[l]; this.last[i] = this.last[l]; }
    this.dirty = true;
  }
}

/** How a face of a leaf lies: its size, how steeply it falls toward the tip at v and toward +u, and how much it looks at the ground. */
function frameOf(g, under) {
  const [x, y, z, w] = g.q;
  const Yy = 1 - 2 * (x * x + z * z), Zy = 2 * (y * z - w * x), Xy = 2 * (x * y + w * z);      // world height of the leaf's own axes
  const h = g.heading, curl = g.curl || 0;
  const angle = h ? v => { const s = clamp(v) * 4, k = Math.min(3, Math.floor(s)); return h[k] + (h[k + 1] - h[k]) * (s - k); } : v => curl * v;
  return {
    foot: FOOT + (FOOT_WAXY - FOOT) * clamp(g.bloom || 0), L: g.length || 1e-3, W: Math.max(1e-4, g.width) * 0.5, side: -Xy,
    down(v) { const c = angle(v); return -(Yy * Math.cos(c) + Zy * Math.sin(c)); },
    over(v) { const c = angle(v), up = Zy * Math.cos(c) - Yy * Math.sin(c); return clamp(under ? up : -up); },
  };
}

/** Creep to the still lines of a trembling leaf. */
function shaken(g, L, u, v, tremble, dt) {
  const m = 2 + Math.round(clamp(L * 6, 0, 3)), n = 1 + (g.width > 0.12 ? 1 : 0), A = m * Math.PI, B = n * Math.PI / 2, ph = g.random * 0.6;
  const f = Math.cos(A * v + ph) * Math.cos(B * u), k = tremble * dt * 0.055;
  const dv = -A * Math.sin(A * v + ph) * Math.cos(B * u), du = -B * Math.cos(A * v + ph) * Math.sin(B * u);
  return [u - clamp(f * du, -4, 4) * k * 0.7, v - clamp(f * dv, -4, 4) * k * 0.5];
}
