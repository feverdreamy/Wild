// Growth. A plant is a set of growing tips. Each tip carries its own copy of the genome and a small gene network, lays one organ
// at a time where there is room, competes for light, branches from resting buds, turns to flowering, and may stammer.
// There is no plant type anywhere in this file, only genes read as numbers. Same seed, same life: same plant.
import { makeRoom, bladeOf, placeOf, through } from './room.js';
import { hash, rng, clamp, mix, smooth, seedGenome, drift, sport, crossGenome, traitsOf } from './genes.js';
import { add, dot, cross, len, norm, comb, perp, rotTo, rotAx, quat, qmul } from './vec.js';
import { buildFlower, costOf, lifeOf, faceDir } from './flower.js';
import { potShape, soilY } from './pot.js';
import { think, express, evolve, drift2, lift, wild, cross2, fit, moods, thinned, SIGNALS } from './evolve.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2, DT = .5, ALIVE = 1e9, MAX_LIVING = 3900, CAM = Math.PI / 2;       // CAM: the side of the pot that faces the room
const STILL = [0, 0, 0], FALL = Array.from({ length: 60 }, (_, i) => .93 ** i), EASY = { moisture: .75, light: .8, side: 0, moon: 0, bass: 0, treble: 0, handled: 0 };       // a day nobody recorded

// ---------------------------------------------------------------- shade: a coarse grid of how much leaf is where
const GN = 64, GC = .052, GO = [-GN * GC / 2, -1.15, -GN * GC / 2];
const DIRS = [[0, 1, 0], [-.42, .8, .42], [.5, .84, .15], [.1, .82, -.55], [-.55, .8, -.2]].map(norm), SIDES = [[0, .25, 1], [-.8, .25, .5], [.8, .25, .5], [0, .3, -1]].map(norm);
class Shade {
  constructor() { this.d = new Float32Array(GN * GN * GN); }
  cell(x, y, z) { const i = Math.floor((x - GO[0]) / GC), j = Math.floor((y - GO[1]) / GC), k = Math.floor((z - GO[2]) / GC); return i < 0 || j < 0 || k < 0 || i >= GN || j >= GN || k >= GN ? -1 : i + GN * (j + GN * k); }
  at(x, y, z) { const c = this.cell(x, y, z); return c < 0 ? 0 : this.d[c]; }
  put(x, y, z, a) { const c = this.cell(x, y, z); if (c >= 0) this.d[c] = Math.max(0, this.d[c] + a); }
  /** A leaf's shadow falls where the leaf was laid and is taken from the same place when it goes, however far the leaf has moved by then. Otherwise shadows of nothing pile up over the years, and the plant starves in the dark. */
  cast(o) { const [a, b] = [.4, .75].map(f => { const p = add(o.p, o.Y, o.len * f), c = this.cell(p[0], p[1], p[2]); if (c < 0) return 0; this.d[c] += o.sh; return c + 1; }); o.sc = a * 2 ** 19 + b; }
  lift(o) { for (const c of [Math.floor(o.sc / 2 ** 19), o.sc % 2 ** 19]) if (c) this.d[c - 1] = Math.max(0, this.d[c - 1] - o.sh); }
  /** How much sky a point sees, 0 to 1. */
  light(p) {
    let s = 0;
    for (const d of DIRS) { let o = 0; for (let k = 1; k <= 8; k++) { const h = .05 + k * .055; o += this.at(p[0] + d[0] * h, p[1] + d[1] * h, p[2] + d[2] * h); } s += Math.exp(-o * .75); }
    return s / DIRS.length;
  }
  /** How well a point can be seen from one side or another, 0 to 1. */
  seen(p) { let s = 0; for (const d of SIDES) { let o = 0; for (let k = 1; k <= 8; k++) { const h = .03 + k * .05; o += this.at(p[0] + d[0] * h, p[1] + d[1] * h, p[2] + d[2] * h); } s = Math.max(s, Math.exp(-o * .75)); } return s; }
}

/** A cascading tree needs a deeper pot than an upright one. */
export const potFor = (seed, g) => potShape(seed, g.v.fall > .3 ? { ...g, v: { ...g.v, wood: .3, upright: -.25 } } : g);
/** age: the v of the saved plant. Plants of the first garden (v 1) keep the genome they were born with. */
export const genomeFor = (seed, given, age = 1) => age < 2 ? !given ? seedGenome(seed) : given.mother ? crossGenome(given.mother, given.father, seed) : given : !given ? wild(seed) : given.mother ? cross2(given.mother, given.father, seed) : lift(given, seed, true);

export class Sim {
  constructor(seed, env = {}) {
    const g = this.g0 = genomeFor(seed, env.genome, env.v), R = this.R = rng(hash('sim', seed)); this.seed = seed;
    this.nodes = []; this.organs = []; this.genomes = []; this.tips = []; this.live = []; this.green = []; this.nLive = 0; this.shade = new Shade(); this.heads = []; this.press = 0; this.share = 1e9; this.tops = g.v.maxTips;
    this.dayOf = env.at ? d => env.at(d) : () => EASY; this.cuts = (env.events || []).filter(e => e.type === 'cut' || e.type === 'pinch').sort((a, b) => a.day - b.day); this.ci = 0;
    this.woke = g.net ? -1 : (env.events || []).find(e => e.type === 'wake')?.day ?? Infinity; this.sense = null; this.sap = [0, 0, 0];
    this.pot = potFor(seed, g); this.com = [0, 0, 0]; this.mass = 1e-6; this.size = .1; this.lastSport = 0; this.suckers = 0; this.nextSucker = Math.max(2, g.v.ldays * .85 - 6);
    this.weather(0); this.beat = R.r(.7, 1.3);
    const a = Math.atan2(this.sun[2], this.sun[0]) + R.n() * 1.1; this.leanDir = [Math.cos(a), 0, Math.sin(a) * .6];
    if (g.v.fall > .3 || g.style === 'slant') this.leanDir = norm([R() < .5 ? -1 : 1, 0, R.r(.1, .5)]);
    this.sprout(g);
  }
  /** Today's conditions, already in the plant's own terms. */
  weather(t) {
    const e = this.e = this.dayOf(t), dry = 1 - smooth(.08, .5, e.moisture), hear = x => clamp(x * 1.6);
    this.sun = norm([-.28 + (e.side || 0) * .6, .8, .5]); this.dry = dry;
    this.big = mix(1, .7, dry); this.stretch = (1.13 - .16 * e.light) * (1 - .3 * hear(e.bass)) * (1 - .2 * clamp(e.handled)); this.stout = 1 + .35 * hear(e.bass) + .15 * clamp(e.handled); this.frill = .4 * hear(e.treble); this.tan = (e.light - .7) * .3 + dry * .45;
    this.odd = 1 + 1.6 * (e.moon || 0);                                                   // strange things happen under a full moon
    if (this.woke <= t || this.g0.net) {                                                   // what the last few days were like, as the gene networks feel it
      const now = { dry, bass: hear(e.bass), treble: hear(e.treble), moon: clamp(e.moon || 0), touch: clamp(e.handled * 1.5), light: clamp((e.light - .65) * 2, -1, 1) }; if (!this.sense) this.sense = now; else for (const k in now) this.sense[k] += (now[k] - this.sense[k]) * .12; this.moods = new Map();
    }
  }
  /** Weather and music move each line in its own way: see moods in evolve.js. */
  adopt(g) { let m = this.moods.get(g.x); if (!m) this.moods.set(g.x, m = moods(g, this.sense, this.e)); this.stretch = m.stretch; this.stout = m.stout; this.frill = m.frill; this.tan = m.tan; this.big = m.big; }
  /** One step of a tip's network, and the genome this organ will read. */
  read(k, t) {
    const s = this.sense, up = k.par === undefined ? null : this.tips[k.par], g = k.g, y = k.y = fit(k.y, g.net), sap = up?.g.net ? g.net.say.map((_, i) => up.y[up.g.net.say[i]] || 0) : k.order ? this.sap : g.net.say.map(r => y[r]), sig = [1 - 2 * Math.exp(-k.n / 9), Math.min(1, k.order * .6), clamp((k.L - .5) * 1.6, -1, 1), 0, ...sap, s.dry, s.bass, s.treble, s.moon, s.touch];
    // young shoots and young plants keep to their everyday look. The rest comes with age
    k.sig = sig; k.amp = this.freely(t) * smooth(0, 6, k.n); k.y = think(g.net, y, sig); k.e = express(g, k.y, k.amp); if (!k.order) this.sap = g.net.say.map(r => k.y[r]);
    const h = k.half; if (h) { h.y = think(h.g.net, fit(h.y, h.g.net), sig); h.e = express(h.g, h.y, k.amp); }
  }
  /** How freely the networks speak on this day. */
  freely(t) { return mix(.62, 1.12, smooth(5, 150, t)) * (this.woke > 0 ? smooth(this.woke, this.woke + 14, t) : 1); }
  /** Which genome the side of the stem at angle az has. A sport often takes only a part of the growing point, and then only that side of the stem carries it. */
  sideOf(k, az) { const h = k.half; return h && Math.cos(az - h.az) > h.cut ? { ...k, g: h.e, gi: h.gi } : k.e ? { ...k, g: k.e } : k; }
  /** A flower on a stem reads the network one step further on, so a spike may change colour as it climbs. */
  bloom(k, u) { const g = k.g.of || k.g; if (!g.net) return k; const sig = k.sig ? k.sig.slice() : SIGNALS.map(() => 0); sig[3] = u; const y = think(g.net, fit(k.y, g.net), sig); return { ...k, y, sig, g: express(g, y, k.amp ?? 1) }; }
  regGenome(g, parent, t) { this.genomes.push({ id: this.genomes.length, parent, born: t, note: g.note || null, g }); return this.genomes.length - 1; }

  // ---------------------------------------------------------- records
  node(parent, p, t, o) {
    const up = this.nodes[parent]; if (up) t = Math.max(t, up.born);                       // nothing stands on a joint that is not there yet
    const v = o.g.v, fl = o.fate || 0, n = { parent, x: p[0], y: p[1], z: p[2], born: t, slow: 10, order: o.order || 0, ext: o.ext || 3, load: o.load || 0, wood: v.wood, gi: o.gi || 0, sh: o.sh ?? -1, path: o.path ?? (up ? up.path + Math.hypot(p[0] - up.x, p[1] - up.y, p[2] - up.z) : 0) };
    n.lt = n.load * t; n.pig = o.pig || [mix(.62 * Math.min(1.1, v.chl + .15), .5, fl), v.car * .7 + .06, clamp(v.stemAnt * .55 * (.65 + v.ant) + v.ant * .35 + .2 * this.dry, 0, 1.4), v.bet * .6];
    if (o.roll) { n.roll = o.roll; n.ax = o.ax; n.rd = o.rd; }
    if (o.fr) n.fr = o.fr; if (o.pw !== undefined) n.pw = o.pw; if (o.died) n.died = o.died;
    this.nodes.push(n); return this.nodes.length - 1;
  }
  organ(o, shades) {
    if (o.node >= 0) o.born = Math.max(o.born, this.nodes[o.node].born);
    o.i = this.organs.length; this.organs.push(o); this.live.push(o); if (!o.kind && !o.fate) this.green.push(o); this.nLive++;      // green: the leaves among them, for flowers that look for room
    if (shades !== false) {
      const a = o.len * o.wid * .55 / (GC * GC) * .5, w = o.len * o.wid; o.sh = a;
      if (this.g0.net) this.shade.cast(o); else for (const f of [.4, .75]) { const p = add(o.p, o.Y, o.len * f); this.shade.put(p[0], p[1], p[2], a); }
      this.com = add(this.com, add(o.p, o.Y, o.len * .5), w); this.mass += w;
      const tip = add(o.p, o.Y, o.len); this.size = Math.max(this.size, Math.hypot(tip[0], tip[2]) * .85, Math.abs(tip[1]) * .7);
    }
    return o;
  }
  drop(o, t, slow = 7) {
    if (o.died < ALIVE) return; o.died = t + slow * (.7 + .6 * o.rnd);
    this.unshade(o);
  }
  unshade(o) { if (o.sc) this.shade.lift(o); else if (o.sh) for (const f of [.4, .75]) { const p = add(o.p, o.Y, o.len * f); this.shade.put(p[0], p[1], p[2], -o.sh); } }

  // ---------------------------------------------------------- one leaf, or anything on the way from leaf to petal
  make(node, p, T, d, g, gi, R, t, o) {
    const v = g.v, xt = g.x, own = xt && xt.fate !== undefined && !o.pig, fate = own && !o.fate ? xt.fate : o.fate || 0, k = Math.min(1, clamp(fate) * 1.25), L = o.len * (1 + R.n() * v.vary) * (own && !o.fate ? 1 - .42 * smooth(.12, .7, fate) * smooth(.10, .34, o.len) : 1), S = o.shape || {}, open = o.open ?? v.open, pet = g.p, of = g.f.o;
    let Y = norm(comb(T, Math.cos(open), d, Math.sin(open))), Z = norm(comb(T, Math.sin(open), d, -Math.cos(open)));
    if (o.photo) {                                                                         // blades turn their face to the light
      const up = norm([this.sun[0] * .45, 1, this.sun[2] * 1.6]), Z2 = rotTo(Z, up, Math.acos(clamp(dot(Z, up), -1, 1)) * o.photo), ax = cross(Z, Z2), s = len(ax);
      if (s > 1e-4) { Y = norm(rotAx(Y, norm(ax), Math.asin(clamp(s, 0, 1)))); Z = Z2; }
    }
    if (o.rollY) Z = rotAx(Z, Y, o.rollY);
    const X = norm(cross(Y, Z)); Z = cross(X, Y);
    const G = (leaf, petal, name) => S[name] !== undefined ? S[name] : mix(v[leaf], petal, k), pig = o.pig || [0, 1, 2, 3].map(i => mix(v[['chl', 'car', 'ant', 'bet'][i]], pet.pig[i], k));
    let red = (o.dAnt || 0) + (k < .5 && !o.pig ? this.tan * (.12 + v.ant * .5) : 0);
    if (own && k < .5) {                                                                   // dark leaves stay dark but never turn black, least of all where they stand close
      const f = thinned(pig[0], pig[1], Math.max(0, pig[2] + red), pig[3], v.acid, o.shaded || 0); if (f < 1) { for (let i = 0; i < 4; i++) pig[i] *= f; red *= f; }
    }
    return this.organ({
      kind: 0, node, p, q: quat(X, Y, Z), Y, born: t, len: L, wid: L * (o.ratio ?? mix(v.ratio, of.W / of.L, k)), died: o.died || ALIVE, days: o.days || v.ldays, gi, place: 0, path: this.nodes[node].path,
      widest: G('widest', of.widest, 'widest'), tip: G('tip', of.tip, 'tip'), base: S.base ?? mix(v.base, .25, k), stalk: G('stalk', of.stalk, 'stalk'), curl: G('curl', of.curl, 'curl') + R.n() * .06 + (o.dCurl || 0), cup: G('cup', of.cup, 'cup'), twist: G('twist', 0, 'twist') + R.n() * v.vary * 1.6, ruffle: clamp(G('ruffle', of.ruffle, 'ruffle') + (k ? 0 : this.frill * (1 - v.thick))),
      lobes: S.lobes ?? (k < .6 ? Math.round(v.lobes) : 0), lobeD: S.lobeD ?? v.lobeD * (1 - k), teeth: S.teeth ?? v.teeth * (1 - k), thick: S.thick ?? mix(v.thick, .03 + v.thick * .08, Math.min(1, k * 1.5)),
      chl: Math.max(0, pig[0] * (1 + R.n() * .05) * (1 - .22 * this.dry * (1 - k))), car: Math.max(0, pig[1] * (1 + R.n() * .05)), ant: Math.max(0, pig[2] * (1 + R.n() * .05) + red), bet: Math.max(0, pig[3] * (1 + R.n() * .05)),
      acid: mix(v.acid, pet.acid, k), trans: mix(v.trans, g.f.tr, k), gloss: mix(v.gloss, .28, k), wax: mix(clamp(v.bloom + .2 * this.dry), .05, k),
      edge: mix(v.eEdge, pet.pat.edge, k), vein: mix(v.eVein, pet.pat.vein, k), tipP: mix(v.eTip, pet.pat.tip, k), baseP: mix(v.eBase, pet.pat.base, k), spots: mix(v.spots, pet.pat.spots, k), stripes: mix(v.stripes, pet.pat.stripes, k), sector: v.sector * (1 - k * .6), hairs: mix(v.hairs, .04, k),
      fate, rnd: R(), irid: v.irid, veins: mix(v.par, .25 + v.par * .3, k), closed: o.closed ?? v.closed, sag: o.sag ?? v.sag, ...(own ? { mk: xt.mk || undefined, mark: xt.mk ? xt.mark * (1 - k) : 0, turn: k < .4 && xt.young ? xt.young.t : undefined } : null),
    }, o.shade);
  }

  // ---------------------------------------------------------- the start: a seedling with two seed leaves
  sprout(g) {
    const R = this.R, v = g.v, gi = this.regGenome(g, -1, 0), y0 = soilY(this.pot, 0) - .012, a = R() * TAU, L = this.leanDir;
    const two = Math.abs(Math.abs(g.angle % 360) - 180) < 12, N0 = two ? norm([1, 0, (R() - .5) * .5]) : norm([Math.cos(a), 0, Math.sin(a)]), B = cross([0, 1, 0], N0);   // two-ranked plants face the room
    let id = this.node(-1, [0, y0, 0], 0, { g, gi, path: 0, sh: 0 }), p = [0, y0, 0]; const low = v.inter < .008 && !v.stilt, h = low ? .012 + v.hyp * .3 : v.hyp + .018;
    for (let i = 1; i <= 3; i++) { p = [L[0] * v.lean * h * .1 * i, y0 + h * i / 3, L[2] * v.lean * h * .1 * i]; id = this.node(id, p, 0, { g, gi, ext: 4, sh: 0 }); }
    const size = clamp(.045 + v.len * .08, .05, .078);
    for (const s of [-1, 1]) this.make(id, p, [0, 1, 0], add([0, 0, 0], B, s), g, gi, R, .15, { len: size, ratio: .62, open: 1.15, closed: .9, days: 4, sag: .3, died: 30 + R() * 14, shape: { widest: .58, tip: -.02, base: .2, stalk: .24, curl: -.2, cup: .2, ruffle: 0, lobes: 0, lobeD: 0, teeth: 0, thick: .3 } });
    if (low) for (let i = 1; i <= 3; i++) { this.nodes[i].sink = 5 + 2 * i; this.nodes[i].tuck = .85; this.sinks = true; }
    const tl = smooth(.05, -.6, v.upright), T = norm([L[0] * tl * 1.1, 1, (L[2] + .25) * tl * 1.1]), N = perp(N0, T);
    this.tip({ g, gi, node: id, p, T, N, order: 0, size: 1, t: .4, path: h, trail: tl > .3 ? norm([T[0], 0, T[2]]) : null }).sunk = low ? h * .85 : 0; if (low) this.tips[0].drew = p.map((x, i) => (x - (i === 1 ? y0 : 0)) * .85);
  }
  tip(o) {
    const id = this.tips.length, R = rng(hash(this.seed, 'tip', id)), k = { id, R, alive: true, n: 0, acc: .6, v: .8, L: 1, w: [0, 0], x: null, phase: o.phase ?? 0, buds: [], leaves: [], born: o.t, low: 0, nextF: 0, kink: o.order ? R.r(3, 8) : R.r(1, 3.5), ax0: o.path, pow: 1, ...o };
    k.B = cross(k.T, k.N); k.x = Array.from({ length: 7 }, () => R.n() * .4); k.fday = o.order === 0 && o.t < 1 ? o.g.v.fday * R.r(.88, 1.12) : 0; k.swell = 8 + 11 * Math.abs(o.g.angle * 7.3 % 1);
    k.tuck = o.g.v.inter < .008 ? 1 - o.g.v.stilt : 0; k.sunk = 0; this.tips.push(k); if (o.g.net) k.y = o.y0 || (o.y ? o.y.map(x => x * .8 + R.n() * .15) : o.g.net.b.map(() => R.n() * .3)); return k;
  }
  /** One step of the tip's gene network. */
  think(k) {
    const { W, b } = k.g, x = k.x;
    k.x = x.map((xi, i) => { let s = b[i] + (i === 5 ? (k.L - .5) * .6 : 0); for (let j = 0; j < 7; j++) s += W[i * 7 + j] * x[j]; return .62 * xi + .38 * Math.tanh(s * 1.25); });
  }

  // ---------------------------------------------------------- where the tip points next
  steer(k, d) {
    const v = k.g.v, R = k.R, along = k.path - k.ax0, zero = [0, 0, 0]; let T = k.T;
    k.w = [k.w[0] * .82 + R.n() * .5, k.w[1] * .82 + R.n() * .5]; const wa = v.wander * Math.sqrt(d) * 1.25; T = norm(add(add(T, k.N, k.w[0] * wa), k.B, k.w[1] * wa));
    if (v.gnarl > .1 && --k.kink < 0 && d > .008) { k.kink = R.r(3.5, 9); const a = R() * TAU, s = v.gnarl * R.r(.25, .85); T = norm(add(add(T, k.N, Math.cos(a) * s), k.B, Math.sin(a) * s)); }
    const w = k.g.x; if (w && (w.wind || k.e?.x.bow)) {                                    // a stem that winds, and one that bends back and forth with its network
      const a = w.coil * along + k.id * 2.4, s = w.wind * smooth(.01, .06, along) * d; if (s) T = norm(add(add(T, k.U ||= perp([1, 0, 0], T), Math.cos(a) * s), cross(T, k.U), Math.sin(a) * s * k.g.hand)); if (k.e?.x.bow) T = norm(add(T, k.B, k.e.x.bow * 6 * d));
    }
    const main = k.order === 0 && !k.out, lift = main ? mix(v.upright, Math.max(v.upright, .6), smooth(.3, .65, v.wood)) : v.upright;
    if (lift > -.12) {
      const com = comb(this.com, 1 / this.mass, zero, 0); let L = this.leanDir, goal, rate = .8 + 6.5 * Math.max(0, lift) ** 2 + (k.order ? 5 * Math.max(0, .42 - lift) : 0);
      const own = k.main && this.g0.net; if (own) L = [k.out[0], 0, k.out[2]];               // a second trunk leans its own way, clear of the first
      if (k.order === 0) {                                                                 // the trunk balances the weight it carries
        const bal = 1.1 * smooth(.1, .5, along) * (1 - v.fall); goal = [L[0] * v.lean - (com[0] + k.p[0] * .5) * bal, 1, L[2] * v.lean - (com[2] + k.p[2] * .5) * bal];
        if (v.fall > .05 && !own) { const f = v.fall * smooth(.1, .3, along); goal = comb(goal, 1 - f, [L[0], -.85, L[2]], f); rate = mix(rate, 11, f); }
        goal = norm(goal);
      } else {
        const hx = norm([T[0] + k.out[0] * 1.1, 0, T[2] + k.out[2] * 1.1]), pl = v.plagio;
        goal = norm([hx[0] * pl + this.sun[0] * .25, (1 - pl) * 1.3 + .22 - Math.max(0, .42 - lift) * 7 * Math.min(.45, along), hx[2] * pl + this.sun[2] * .25]);
        if (v.weep > .05) { const f = v.weep * smooth(.05, .26, along); goal = norm(comb(goal, 1 - f, [hx[0] * .22, -1, hx[2] * .22], f)); rate += 9 * f; }
      }
      T = rotTo(T, goal, rate * d);
    } else {                                                                               // trailing stems go over the edge and down
      const down = -v.upright, o = k.out || k.trail || zero; T = rotTo(T, norm([o[0] * .12, -1, o[2] * .12]), down * (1.1 + 12 * Math.min(.5, along)) * d);
    }
    // coming down to the ground, a stem swings outward and lifts its tip, in a curve
    const r = Math.hypot(k.p[0], k.p[2]), near = r > this.pot.rim ? smooth(.26, .04, k.p[1] - this.floorY()) : 0; if (near > 0 && T[1] < .3) T = rotTo(T, norm([k.p[0] / r, .34, k.p[2] / r]), 17 * near * d);
    k.T = T;
  }
  /** How low a stem may hang: there has to be room for what hangs from it. */
  floorY() { return -this.pot.H + Math.min(.12, this.pot.H * .2 + .02); }
  /** Keep stems out of the pot and off the ground. */
  settle(k, p) {
    const pot = this.pot, r = Math.hypot(p[0], p[2]), m = .022, ro = pot.outer(Math.min(0, p[1])), s = r > 1e-5 ? [p[0] / r, 0, p[2] / r] : [1, 0, 0]; let q = p, hit = false;
    if (this.g0.net) { q = this.keepOut(k.p, p, this.deep(k), clamp(1.1 * k.g.v.stemR, m, .04)); hit = q !== p; }
    else if (r < pot.rim - pot.wall) { const y = soilY(pot, r) + m * .5; if (p[1] < y) { q = [p[0], y, p[2]]; hit = true; } }
    else if (p[1] < m && r < ro + m) { q = k.p[1] > -.02 || p[1] > -.03 ? [p[0], m, p[2]] : [s[0] * (ro + m), p[1], s[2] * (ro + m)]; hit = true; }
    const floor = this.floorY(); if (q[1] < floor) { q = [q[0] + s[0] * (floor - q[1]) * .6, floor + .004 * k.R(), q[2] + s[2] * (floor - q[1]) * .6]; hit = true; }
    if (hit) { const T = norm(add(q, k.p, -1)); if (dot(T, k.T) > -.2) k.T = norm(add(T, k.T, .35)); }
    return q;
  }
  /** Low plants are drawn down into the pot (pullDown), and back to its middle with it. Which way and how far this joint will have come, and the tip of a shoot. */
  drawn(i) { const s = [0, 0, 0], N = this.nodes; if (this.sinks) for (; i >= 0; i = N[i].parent) if (N[i].sink) { const a = N[i], b = N[a.parent]; s[0] += (a.x - b.x) * a.tuck; s[1] += (a.y - b.y) * a.tuck; s[2] += (a.z - b.z) * a.tuck; } return s; }
  deep(k) { return k.drew ? k.base ? add(k.drew, k.base) : k.drew : k.base || STILL; }
  /** Draws in a joint of shoot k from day t on. */
  draw(k, n, up, most, t) { const d = [n.x - up.x, n.y - up.y, n.z - up.z]; n.tuck = this.g0.net ? this.drawIn(k, n, d[1], most) : most; n.sink = t; this.sinks = true; if (this.g0.net) k.drew = add(k.drew || STILL, d, n.tuck); return n.tuck; }
  /** What a stem of a deeper plant rests on, r from the middle: the soil, and near the wall a slope that leads over the rim. */
  ground(r, m = .022) { const pot = this.pot, inner = pot.rim - pot.wall; return r < inner ? mix(soilY(pot, r) + m * .5, m, smooth(inner - .07, inner, r)) : m; }
  /** The next joint of a stem, where the pot lets it stand. deep: which way it is drawn there. floor: what it has to stay above, or else the ground. */
  keepOut(was, p, deep, m, floor) {
    const pot = this.pot, x = p[0] - deep[0], y = p[1] - deep[1], z = p[2] - deep[2]; if (y >= m) return p; const r = Math.hypot(x, z), out = pot.outer(Math.min(0, y)) + m; if (r >= out) return p;
    const low = was[1] - deep[1]; if (low < m * .5 && Math.hypot(was[0] - deep[0], was[2] - deep[2]) > Math.min(pot.rim, pot.outer(Math.min(0, low)) + m * .5)) return [x / r * out + deep[0], p[1], z / r * out + deep[2]]; const g = floor ?? this.ground(r, m); return y < g ? [p[0], g + deep[1], p[2]] : p;
  }
  /** How high the tip of a low plant stands over the ground: further down it can't be drawn. */
  above(k) { const [x, y, z] = add(k.p, this.deep(k), -1); return Math.max(0, y - this.ground(Math.hypot(x, z))); }
  /** Which share of a joint of this height may be drawn in, so that neither the tip nor a shoot that stands on it goes under. */
  drawIn(k, n, dy, most) { if (dy <= 0) return most; let free = this.above(k); for (const q of this.tips) if (q.par === k.id && !q.gone && this.nodes[q.at].path >= n.path) free = Math.min(free, this.above(q)); return Math.min(most, free / dy); }
  /** How low what flowers on this joint will stand before it has faded: the leaves below it will go, and draw it down. */
  sinking(k, i) { if (!this.sinks) return STILL; const N = this.nodes, s = this.drawn(i), more = [0, 0, 0]; for (; i >= 0 && N[i].sh === k.id && N[i].parent >= 0; i = N[i].parent) if (!N[i].sink) { const a = N[i], b = N[a.parent]; more[0] += a.x - b.x; more[1] += a.y - b.y; more[2] += a.z - b.z; } return add(s, more, more[1] > 0 ? Math.min(.92 * k.tuck, this.above(k) / more[1]) : 0); }
  /** 1 while a shoot may still lengthen, 0 once it is as long as its genes and its limb allow. Old limbs keep creeping outward. */
  reach(k, t) { if (k.short) return 1 - smooth(.6 * k.short, k.short, k.path - k.ax0); if (this.farOn !== t) { this.farOn = t; this.far = .58 + .42 * (1 - Math.exp(-t / 130)) + .05 * Math.log1p(t / 260); } const v = k.g.v, m = v.Lmax * this.far * FALL[k.order] * clamp(k.pow, .55, 1.3); return 1 - smooth(.7 * m, m, k.path); }

  // ---------------------------------------------------------- lay the next leaf, or whorl of leaves
  lay(k, t) {
    if (k.g.net) { this.adopt(k.g); this.read(k, t); if (this.sinks) k.base = this.drawn(k.at ?? k.foot?.[0] ?? -1); }
    const g = k.e || k.g, v = g.v, R = k.R; this.think(k); k.n++; const x = k.x, m = v.moody; if (k.foot && k.n === 8) this.root(...k.foot, k.out, g, k.gi, t);
    const jv = 1 - (1 - v.juv) * Math.exp(-k.n / v.nJ), lim = k.lim, wave = 1 + v.flush * Math.sin(TAU * k.n / k.swell + k.id), size = k.size * jv * (.78 + .22 * k.v) * (1 + .2 * m * x[0]) * wave * this.big;
    const inter = v.inter * this.stretch * mix(.9, .7, v.wood) ** k.order * (.5 + .5 * k.v) * (1 + .55 * m * x[1]) * (.25 + .75 * Math.min(1, jv * 1.3)) * mix(k.spur ? .06 : .55, 1, lim);
    this.steer(k, inter); if (this.heads.length) k.T = this.dodge(k.p, k.T, t); const p = this.settle(k, add(k.p, k.T, inter)); k.N = perp(k.N, k.T); k.B = cross(k.T, k.N); k.path += len(add(p, k.p, -1));
    k.node = this.node(k.node, p, t, { g, gi: k.gi, ext: clamp(v.plasto * 3.2, 3, 16), order: k.order, path: k.path, sh: k.id }); k.p = p;
    const w = Math.max(1, Math.round(v.whorl)), rad = clamp(v.stemR * (.45 + .5 * jv) * k.size, .002, .03);
    if (k.tuck && k.n < v.nJ * 1.5) { const n = this.nodes[k.node]; k.sunk += inter * k.T[1] * this.draw(k, n, this.nodes[n.parent], .84 * k.tuck, t + 9); }      // the small first leaves lie on the soil
    k.phase += (w > 1 ? Math.PI / w + (g.angle - Math.round(g.angle / (180 / w)) * (180 / w)) * D2R : g.angle * D2R) * g.hand;
    for (let j = 0; j < w; j++) {
      let az = k.phase + TAU * j / w; if (v.seek > .05 && w === 1) az = this.seekGap(k, p, az, v.len * size);
      const d = comb(k.N, Math.cos(az), k.B, Math.sin(az)), at = add(p, d, rad);
      const q = k.g.net ? this.sideOf(k, az) : k;
      if (q.g.v.comp > .42 + R.n() * .06) this.frond(q, at, d, size, t); else this.leaf(q, at, d, size, t);
      if (j < 2) k.buds.push(k.g.net ? { node: k.node, d, T: k.T, n: k.n, t, g: q.g.of, gi: q.gi, y: q === k ? k.y : k.half && q.gi === k.half.gi ? k.half.y : k.y, push: q.g.x.bud } : { node: k.node, d, T: k.T, n: k.n, t });
    }
    if (k.buds.length > 90) k.buds.shift();
    const load = (v.stemR * .42 * size * this.stout) ** v.pipe * w, n = this.nodes[k.node]; n.load += load; n.lt += load * t;
    let keep = v.keep * (k.order === 0 ? 1 : .85) * w * (!this.g0.net && this.nLive > 3000 ? .8 : 1); if (this.press && !this.nodes[k.node].fr) keep = mix(keep, Math.min(keep, this.share), this.press); while (k.leaves.length > keep && !(k.g.net && v.wood < .5 && v.inter > .008 && this.leggy(k))) { const old = k.leaves.shift(); this.shed(old, t, v.thick > .4 ? 18 : 8); this.pullDown(k, old.crown ?? old[0].node, t); }
    if (k.g.x?.fork && k.n > 6 && k.order < 5 && v.inter > .008 && R() < k.g.x.fork) this.fork(k, t);
  }
  /** A green stem that would stand bare for more than half its length keeps its lowest leaves a while longer. */
  leggy(k) { const own = k.path - k.ax0, o = k.leaves[0]; return own > .16 && k.leaves.length < 3 * k.g.v.keep + 20 && this.press < .9 && this.nodes[o.crown ?? o[0].node].path - k.ax0 > .5 * own; }
  /** The growing point divides into two equal ones. */
  fork(k, t) {
    const most = (this.g0.net ? this.tops : this.g0.v.maxTips) * 1.1, R = k.R; if ((this.g0.net ? this.press >= 1 : this.nLive > MAX_LIVING - 900) || this.tips.reduce((s, q) => s + (q.alive ? 1 : 0), 0) > most) return;
    const a = R() * TAU, d = norm(comb(k.N, Math.cos(a), k.B, Math.sin(a))), w = R.r(.32, .5), T = norm(comb(k.T, Math.cos(w), d, Math.sin(w))); k.T = norm(comb(k.T, Math.cos(w), d, -Math.sin(w)));
    const q = this.tip({ g: k.g, gi: k.gi, node: k.node, p: k.p, T, N: perp(k.N, T), order: k.order + (k.order ? 0 : 1), size: k.size * .94, t, path: k.path, out: norm([d[0], .001, d[2]]), phase: R() * TAU, par: k.id, at: k.node, y: k.y }); q.n = Math.min(k.n, 12); q.pow = k.pow; q.nextF = k.nextF; q.twin = 1; q.short = k.short; k.size *= .94; this.nodes[k.node].kid = (this.nodes[k.node].kid || 0) + 1; k.kids = (k.kids || 0) + 1;
  }
  /** Low plants have roots that shorten and draw the bare part of the stem down into the soil, so the crown stays put for years. */
  pullDown(k, node, t) { const n = this.nodes[node], up = this.nodes[n.parent]; if (!k.tuck || !up || n.sink) return; k.sunk += (n.y - up.y) * this.draw(k, n, up, .92 * k.tuck, t + 8); }
  /** Leaves on long stalks swing a little to whichever side is emptier. */
  seekGap(k, p, az, L) {
    const v = k.g.v; let best = 1e9, to = az;
    for (const o of [0, .22, -.22, .45, -.45]) {
      const a = az + o * v.seek, d = comb(k.N, Math.cos(a), k.B, Math.sin(a)), Y = norm(comb(k.T, Math.cos(v.open), d, Math.sin(v.open))), q = add(p, Y, L * .75), h = add(p, Y, L * .45);
      const s = this.shade.at(...q) + .7 * this.shade.at(...h) + Math.abs(o) * .25; if (s < best) { best = s; to = a; }
    }
    if (v.seek > .3) k.phase += (to - az) * .5; return to;
  }
  /** Outer leaves of a low plant rest on the rim instead of going through it. */
  rest(p, d, L, sunk) {
    p = add(p, sunk, -1); if (p[1] > .3 || p[1] < -.06) return 9; const r = Math.hypot(p[0], p[2]), need = this.pot.rim + .02 - r * (p[0] * d[0] + p[2] * d[2] > 0 ? 1 : -1);
    return L < need * .7 ? Math.max(.6, Math.atan2(Math.max(.08, need), soilY(this.pot, .2) + .045 - p[1] + .001)) : Math.atan2(need, .035 - p[1]);
  }
  leaf(k, at, d, size, t) {
    const g = k.g, v = g.v, x = k.x, m = v.moody; let L = v.len * size, open = v.open * (.9 + .1 * smooth(0, v.nJ, k.n)), sag = v.sag; if (g.of && v.inter < .008) L = this.within(L, Math.sin(Math.min(open, 1.5)), k);
    if (k.T[1] > .6 && v.curl > -.9 && v.stalk < .3) { const most = this.rest(at, d, L, g.net ? this.deep(k) : [0, k.sunk, 0]); if (open > most) open = Math.max(.5, most); sag = clamp(most - open, .02, sag); }
    const o = this.make(k.node, at, k.T, d, g, k.gi, k.R, t, { len: L, open, sag, photo: v.photo, dCurl: .28 * m * x[2], dAnt: .22 * m * x[3] * (v.ant + .25), closed: Math.min(v.closed, open + .1), days: v.ldays * (.38 + .62 * Math.min(1, size)), shaded: 1 - smooth(.06, .5, k.L) });
    if (g.x?.fate !== undefined && o.wid > .03 && o.len > .10 && o.lobeD < .3 && !this.settleIn(k, o, t)) { this.drop(o, t, 0); o.died = o.born; return; }
    if (this.heads.some(h => h.end > t + 4 && (g.net ? this.inside(h, o) : this.inFront(h, o.p, o.Y, o.len)))) { this.drop(o, t, 0); o.died = o.born; return; }      // no leaf where a flower stands
    k.leaves.push([o]);
  }
  /** A low plant spreads about twice as wide as its pot, not wider, and its young that hang over the rim stay smaller than the pot. */
  within(L, flat, k) { const most = (2.1 * this.pot.rim + .05) * (k.main && k.order ? .62 : 1), x = L * flat / most; return x > .7 ? L * (.7 + .3 * (1 - Math.exp((.7 - x) / .3))) / x : L; }
  /** Finds a place for a broad leaf among those around it (room.js). Where a tip has leaves enough and there is no room for another, there is none. Only plants of the deeper evolution do this. */
  settleIn(k, o, t) {
    const all = this.blades ||= []; if (this.swept !== t >> 1) { this.swept = t >> 1; let n = 0; for (const b of all) if (b.o.died > t + 6 && !(this.nodes[b.o.node].died <= t)) all[n++] = b; all.length = n; } const enough = k.leaves.reduce((n, l) => n + (l[0].died > t + 6 ? 1 : 0), 0) > 4, most = 1.5 + 7 * o.thick; if (enough && k.full > k.n) return false;
    const b = makeRoom(o, add(o.p, this.deep(k), -1), all, this.pot, enough ? most * 1.7 : 1e9); if (enough && b.crowd > most) { k.fails = Math.min(9, (k.fails || 0) + 1); k.full = k.n + 2 + 2 * k.fails; return false; } k.fails = 0; all.push(b); return true;
  }
  /** A flower stalk comes up: leaves in its way swing or lift aside, and later ones feel it as they feel each other. How each stood until then is kept (moves), so build.js can let it go there slowly. */
  standBy(node, was, T, N, B, len, stem, k, t) {
    const all = this.blades ||= [], p = add(was, this.deep(k), -1), mine = [N, B].map(Z => ({ ...bladeOf({ node, p, q: quat(cross(T, Z), T, Z), Y: T, len, wid: Math.max(.012, 2.8 * stem), widest: .5, tip: -.5, base: 1, stalk: 0, curl: 0, cup: 0, twist: 0, ruffle: 0, thick: 1, sag: 0, died: ALIVE }), from: 0, stem: 1 }));
    for (let i = 0; i < all.length; i++) { const b = all[i]; if (b.stem || b.o.died < ALIVE || !mine.some(m => through(m, b, 0) >= 1)) continue; const o = b.o, was = { t, q: o.q, curl: o.curl, len: o.len, wid: o.wid }; all[i] = makeRoom(o, b.p, [...all.filter(q => q !== b && q.o.node !== o.node), ...mine], this.pot); if (o.q !== was.q && o.moves?.at(-1).t !== t) { o.at ??= -1; (o.moves ||= []).push(was); } }
    all.push(...mine);
  }
  /** A leaf that stammers: a midrib laying leaflets in one plane, unrolling from its base like a crozier. */
  frond(k, at, d, size, t) {
    const g = k.g, v = g.v, R = k.R, L0 = v.frLen * size * (1 + R.n() * v.vary), L = g.of && v.inter < .008 ? this.within(L0, Math.sin(Math.min(1.5, v.open + .5 * v.arch)), k) : L0, cc = smooth(.4, .8, v.comp), palm = smooth(.35, .8, v.palm), life = v.ldays, stalkN = 3;
    const np = Math.max(1, Math.round(mix(2.2, v.pairs, cc) * (.45 + .55 * size))), pinL = mix(.36, v.pinL, cc), seg = stalkN + np + 1, dl = L * (1 - v.frStalk) * (1 - palm * .9) / np;
    let T = norm(comb(k.T, Math.cos(v.open), d, Math.sin(v.open))), p = at, X = norm(cross(T, comb(k.T, Math.sin(v.open), d, -Math.cos(v.open)))), par = k.node;
    const before = [this.nodes.length, this.organs.length, this.com, this.mass, this.size], deep = g.net ? this.sinking(k, k.node) : STILL, swing = R.n() * .25, turn = R.n() * .12, bow = v.arch * (1 + R.n() * .12), roll = v.roll * TAU * cc / seg, joints = [], out = [];
    for (let i = 1; i <= seg; i++) {
      const u = (i - .5) / seg, s = i <= stalkN ? L * v.frStalk / stalkN : dl;
      T = norm(rotAx(T, X, -bow / seg * (.35 + 1.5 * u) * (1 - .35 * palm))); T = norm(add(T, X, swing / seg)); X = perp(rotAx(X, T, turn / seg), T); const was = p; p = add(p, T, s);   // its own weight bends it more toward the tip
      if (g.net) { const q = this.keepOut(was, p, deep, .03, .03); if (q !== p) { p = q; T = norm([T[0], Math.max(0, T[1]), T[2]]); } }
      else if (p[1] < .03 && Math.hypot(p[0], p[2]) < this.pot.rim + .03) { p = [p[0], .03, p[2]]; T = norm([T[0], Math.max(0, T[1]), T[2]]); }
      par = this.node(par, p, t + u * 1.5, { g, gi: k.gi, ext: life * (.35 + .75 * u), order: k.order + 1, roll, ax: X, rd: life * (.45 + .95 * u), pw: 1, load: (v.stemR * .1) ** v.pipe, sh: -2 }); joints.push([par, p, T, X, cross(X, T), i, u]); out.push(par);
    }
    const pins = []; pins.nodes = out; pins.crown = k.node;
    for (const [nd, q, T1, X1, Z1, i, u] of joints) {
      const j = i - stalkN - 1; if (j < 0 || j >= np) continue;
      const w = np > 1 ? j / np : .5, a = v.frWide, prof = w < a ? .42 + .58 * Math.sin(Math.PI / 2 * w / a) : Math.max(.08, Math.cos(Math.PI / 2 * (w - a) / (1.04 - a)) ** .85);
      const pl = mix(L * pinL * mix(1, prof, .4 + .6 * cc), L * .5 * (1 - .4 * w), palm) * (1 + .1 * v.moody * k.x[j % 7]), ang = mix(1.32 - .55 * w, 2.3 - 1.9 * w, palm), wid = mix(Math.min(.62, dl * 1.12 * v.pinT / Math.max(.02, pl)), clamp(v.ratio, .3, .6), palm);
      for (const s of [-1, 1]) {
        const dir = norm(comb(T1, Math.cos(ang), X1, s * Math.sin(ang))), ahead = comb(T1, Math.sin(ang), X1, -s * Math.cos(ang));
        // on plants of the deeper evolution they lie like roof tiles: each a little rolled about its own midrib, its forward edge over the next one, and all on the same bow
        const tile = g.net ? { cup: Math.min(v.cup, .4), twist: v.twist * .3, curl: v.curl * .7 * Math.min(1, pl / mix(L * pinL, L * .5, palm)) } : null, up = tile ? add(add(Z1, dir, .16), ahead, -.3) : add(Z1, dir, .16);
        const o = this.make(nd, q, dir, norm(up), g, k.gi, R, t + .5 + u * life * .4, { len: pl, ratio: clamp(wid, .05, .9), open: 0, closed: .9, sag: .08, days: life * .55, shade: j % 3 === 0, shape: { stalk: .02, base: .5, widest: v.widest, thick: v.thick, curl: v.curl * .7, ...tile }, rollY: Math.PI });
        if (tile) { o.curl = mix(tile.curl, o.curl, .3); o.twist = mix(tile.twist, o.twist, .3); } pins.push(o);
      }
    }
    const [nd, q, T1, , Z1] = joints[joints.length - 1];
    pins.push(this.make(nd, q, T1, norm(add(Z1, T1, .05)), g, k.gi, R, t + life * .55, { len: mix(L * pinL * mix(1.1, .5, cc), L * .55, palm), ratio: clamp(v.ratio, .3, .6), open: 0, closed: .9, sag: .05, days: life * .5, shape: { stalk: .02 }, rollY: Math.PI }));
    if (g.x && !this.fits(k, pins, t)) return this.unmake(before);
    k.leaves.push(pins);
  }
  /** Takes back the last parts, as if they had never been tried: a fern tries four leaves for every one it makes, and would carry the others with it for life. */
  unmake([nodes, organs, com, mass, size]) { for (const o of this.organs.splice(organs)) this.unshade(o); for (const L of [this.live, this.green]) while (L.length && L[L.length - 1].i >= organs) L.pop(); this.nLive = this.live.length; this.nodes.length = nodes; this.com = com; this.mass = mass; this.size = size; }
  /** Is there room for a whole compound leaf? Where a tip has leaves enough, one whose leaflets would go through its neighbours is not made. */
  fits(k, pins, t) {
    const all = this.leaflets ||= []; if (this.sweptL !== t >> 1) { this.sweptL = t >> 1; let n = 0; for (const b of all) if (b.o.died > t + 6 && !(this.nodes[b.o.node].died <= t)) all[n++] = b; all.length = n; }
    const mine = pins.filter(o => o.wid > .03).map(o => bladeOf(o)); if (mine.length && k.leaves.length > 3) { let bad = 0; for (const b of mine) { let c = 0; for (const q of all) if ((c += through(b, q, 0, 3)) >= 3) break; if (c >= 3) bad++; } if (bad > .3 * mine.length) return false; }
    all.push(...mine); return true;
  }

  // ---------------------------------------------------------- flowering: a tip whose steps shrink, so it closes on itself
  /** Lays a flowering stem with everything on it. Returns the day the last of it has gone, or 0 if there was no room. */
  inflor(k, node, p, T, N, t, scale, depth, o = {}) {
    if (k.g.net) { k = this.bloom(k, depth ? .3 : 0); this.adopt(k.g.of); k.down = o.down ?? this.sinking(k, node); k.now = this.sinks ? o.now ?? this.drawn(node) : null; }
    const g = k.g, v = g.v, R = k.R, f = g.f, gi = k.gi, first = this.nodes.length, firstOrgan = this.organs.length; if (this.nLive > MAX_LIVING - 450) return 0;
    const st = clamp(v.stammer + .12 * v.moody * k.x[6]), tight = smooth(.5, .82, st), room = clamp((MAX_LIVING - 300 - this.nLive) / 1500, .15, 1);
    if (tight > .35) {                                                                     // a strong stammer never reaches a flower at all: a living fractal
      const size = .165 * (.75 + .5 * tight) * scale * (.8 + .4 * R()) * Math.sqrt(room), h = v.scape * .4 * scale + .015, end = t + (this.g0.net ? 130 + 90 * R() : mix(120, 1500, tight) * (1 + R() * .4));      // one of the first garden stands for years. Later ones wither after a good life and make way for others
      for (let i = 0; i < 2; i++) { p = add(p, T, h / 2); node = this.node(node, p, t, { g, gi, ext: 14, order: k.order, load: (v.stemR * .5) ** v.pipe }); }
      this.head(node, p, T, N, g, gi, R, t, size, 0, end); return end;
    }
    const each = costOf(f), budget = o.budget || Math.min(780, MAX_LIVING - 200 - this.nLive), sun = this.sun, bow = o.bow || [sun[0], 0, sun[2]]; let B = cross(T, N), ph = R() * TAU, end = t;
    // no flower larger than the plant can carry
    const Rf = Math.min(v.flR * scale * (.9 + .1 * this.big), .30 * this.size + .03), stem = (.0040 + .024 * Rf) * (depth ? .72 : 1);
    const lift = (dir, u) => { const b = v.infBow * u * u * 1.3; return rotTo(dir, norm([bow[0] * Math.sin(b) * 1.2, Math.cos(b) * (v.upright < -.3 ? .55 : 1), bow[2] * Math.sin(b) * 1.2]), .28); };
    const tall = Math.max(v.scape * scale * (depth ? .4 : 1) * (1 + R.n() * .12), depth || v.inter < .008 ? 0 : v.len * scale * .5 * smooth(.03, .015, v.inter)), ns = Math.max(1, Math.round(tall / .045)), slow = 9 + 14 * Math.min(1, tall / .5);
    for (let i = 0; i < ns; i++) {
      const u = (i + 1) / ns, was = p; T = this.dodge(p, norm(add(add(lift(T, u * .8), N, R.n() * .03), B, R.n() * .03)), t); if (g.net) [p, T] = this.clearOf(p, T, tall / ns, k); else p = add(p, T, tall / ns); N = perp(N, T); B = cross(T, N);
      node = this.node(node, p, t + i * .4, { g, gi, ext: slow, order: k.order + 1, fr: stem * mix(1.12, .86, u), fate: .3 }); if (g.net) this.standBy(node, was, T, N, B, tall / ns, stem, k, t);
      if (v.bract > .35 && i % 2 === 1 && i < ns - 1 && tall > .1) {
        ph += g.angle * D2R; const d = comb(N, Math.cos(ph), B, Math.sin(ph));
        this.make(node, p, T, d, g, gi, R, t + i * .5, { len: Math.min(.09, v.len * .3) * v.bract, fate: v.bractF * .5, open: .65, closed: .5, days: 12, shape: { stalk: 0, lobes: 0, lobeD: 0, base: .5 }, shade: false });
      }
    }
    const many = clamp(R.r(.6, 1.05) * (depth ? .45 : 1) * room * (o.few || 1), .1, 2), umbel = 1 - smooth(.002, .012, v.infInter), again = depth < 2 ? clamp(v.infBr + smooth(.16, .55, st) * .75) : 0, t1 = t + slow * .1;
    let nF = clamp(Math.round(v.infN * many), 1, Math.max(1, Math.floor(budget / each))); const step = Rf * mix(.95, .52, smooth(6, 26, v.infN));
    if (umbel < .5) nF = Math.min(nF, Math.max(1, Math.round(.46 * scale / Math.max(v.infInter * scale, step))));
    if (nF === 1) end = this.stalk(this.bloom(k, 1), node, p, T, faceDir(T, f, R, sun), Rf * .5 + v.ped * .5 + Math.min(.05, v.len * k.size * .22), t1, stem * .8, Math.min(Rf * 1.12, .31 * this.size + .03), depth);
    else {
      const nb = Math.round(5 * v.bract + 1);
      if (umbel > .5) for (let j = 0; j < nb; j++) { const a = TAU * j / nb; this.make(node, p, T, comb(N, Math.cos(a), B, Math.sin(a)), g, gi, R, t + 4, { len: v.ped * .55 * scale, fate: v.bractF * .4, open: 1.3, closed: 1.2, days: 10, shape: { stalk: 0, lobes: 0, lobeD: 0 }, shade: false }); }
      const gap = Math.min(1.1, 22 / nF) * (1 - .75 * umbel);
      for (let i = 0; i < nF; i++) {
        const u = i / Math.max(1, nF - 1), s = 1 - v.taper * .72 * u, di = Math.max(v.infInter * scale, umbel > .5 ? 0 : step) * (1 - .55 * v.taper * u), born = t1 + i * gap;
        T = this.dodge(p, norm(add(add(lift(T, .8 + .5 * u), N, R.n() * .035), B, R.n() * .035)), born); N = perp(N, T); B = cross(T, N);
        if (di > .002 || i === 0) { if (g.net) [p, T] = this.clearOf(p, T, di, k); else p = add(p, T, di); node = this.node(node, p, Math.max(t + ns * .4, born - 4), { g, gi, ext: slow * .8, order: k.order + 1, fr: stem * mix(.84, .4, umbel > .5 ? 0 : u), fate: .4 }); }
        ph += (umbel > .5 || g.divergence === 'two' ? 137.508 : g.angle) * D2R; const th = v.infAng * mix(1, Math.sqrt(1 - .94 * u), umbel), d = comb(N, Math.cos(ph), B, Math.sin(ph)), D = norm(comb(T, Math.cos(th), d, Math.sin(th)));
        if (v.bract > .15 && umbel < .5) this.make(node, p, T, d, g, gi, R, born - 1, { len: clamp(Rf * 1.1, .015, .12) * v.bract * s, ratio: .42, fate: v.bractF, open: Math.min(1.3, th + .15), closed: .7, days: 9, shape: { stalk: 0, lobes: 0, lobeD: 0, base: .6, curl: -.3 }, shade: false });
        const side = R() < again && i < nF - 1 && scale * s > .3, ped = (v.ped * scale * s + Rf * (f.nod > .6 ? .55 : .3)) * (1 + .15 * R.n());
        end = Math.max(end, side ? this.inflor(k, node, p, D, perp(N, D), born - 1, scale * .58 * s, depth + 1, { down: k.down, now: k.now, bow: [D[0], 0, D[2]], few: .8, budget: Math.max(each, budget / nF * 1.2) })
          : this.stalk(g.of ? k = this.bloom(k, u) : k, node, p, D, faceDir(D, f, R, sun, mix(.75, .42, umbel)), ped, born, stem * .5, Rf * mix(1, s, .5) * (g.of ? k.g.v.flR / g.v.flR : 1), depth));
      }
    }
    for (let i = first; i < this.nodes.length; i++) this.nodes[i].died ??= end + 4; for (let i = firstOrgan; i < this.organs.length; i++) if (this.organs[i].kind === 0 && this.organs[i].died === ALIVE) this.organs[i].died = end + 3;
    return end + 4;
  }
  /** One step of a flowering stem, over the soil and the rim or beside the pot, where it stands now and where it will have been drawn (k.now, k.down). */
  clearOf(p, T, d, k) { const to = add(p, T, d); let q = this.keepOut(p, to, k.down, .012); if (k.now) q = this.keepOut(p, q, k.now, .012); return [q, q === to || d < 1e-5 ? T : norm(add(T, norm(add(q, p, -1))))]; }
  /** A flower's own stalk, curving from its axil to where the flower wants to look, and the flower on the end of it. */
  stalk(k, node, p, D, face, L, t, r, Rf, depth) {
    if (Rf < .012) return t;                                                               // too small to open at all
    const g = k.g, K = L > .03 ? 6 : 4, first = this.nodes.length, way = (D, face, l = L) => {
      const hook = dot(D, face) < -.2, over = norm([face[0], .45, face[2]]), out = []; let Q = D, q = p;
      for (let j = 1; j <= K; j++) { const s = j / K; Q = hook ? (s < .55 ? norm(comb(D, 1 - smooth(.1, .55, s), over, smooth(.1, .55, s))) : norm(comb(over, 1 - smooth(.5, .98, s), face, smooth(.5, .98, s)))) : norm(comb(D, 1 - s ** 1.5, face, s ** 1.5)); q = add(q, Q, l / K); out.push([q, Q]); } return out;
    };
    // if a stem already stands where the flower would open, it leans to whichever side is freer
    let path = way(D, face), near = Rf > .02 && !g.net ? this.near(p, L + Rf * 1.31, t, node) : null, least = near ? this.crowd(path[K - 1], Rf, near) : 0; if (least > 0) for (const a of [.45, -.45, .9, -.9, 1.4, -1.4]) { const c = way(rotAx(D, [0, 1, 0], a), rotAx(face, [0, 1, 0], a * .55)), n = this.crowd(c[K - 1], Rf, near) + Math.abs(a) * .5; if (n < least) { least = n; path = c; } }
    if (g.net) { path = this.freeAir(p, D, face, L, Rf, t, node, way, k); Rf *= path.small ?? 1; if (Rf < .012) return t; }
    let Q = D;
    for (let j = 1; j <= K; j++) {
      const s = j / K; [p, Q] = path[j - 1]; node = this.node(node, p, t - 2, { g, gi: k.gi, ext: 12, order: k.order + 2, fr: r * (j === K ? 1.3 : 1.05 - .22 * s), fate: .5 });
    }
    const last = this.nodes.length, end = this.flower(k, node, p, Q, t, Rf, depth); if (L < .2) for (let i = first; i < last; i++) this.nodes[i].died = end + 1.5 + i - first;   // a spent flower takes its little stem with it
    return end;
  }
  /** On plants of the deeper evolution a flower opens in free air: out of the bark it grows from, and clear of stems, leaves and the pot. Its stalk leans, rises or grows longer until it is. */
  freeAir(p, D, face, L, R, t, node, way, k) {
    if (t - (this.girthOn ?? -9) >= 8) {                                                   // how thick the stems are by now, much as output() has it
      const N = this.nodes, W = this.girth = new Float64Array(N.length), e = 1 / this.g0.v.pipe; this.girthOn = t; for (let i = N.length - 1; i >= 0; i--) { W[i] += N[i].load; if (N[i].parent >= 0) W[N[i].parent] += W[i]; W[i] = Math.min(W[i] ** e, .08); }
    }
    const thick = this.girth, bark = thick[node] || 0; L += bark; let stems, leaves, open;
    const look = (p, far) => {                                                             // what stands within reach of here
      stems = this.near(p, far + .08, t, node, true); open = this.heads.filter(h => h.end > t && len(add(p, h.at, -1)) < far + h.R); leaves = [];
      for (const o of this.green) { if (o.node === node || !(o.died > t + 17)) continue; const x = o.p[0] - p[0], y = o.p[1] - p[1], z = o.p[2] - p[2]; if (x * x + y * y + z * z < (far + o.len) ** 2) leaves.push(o); }
    }, cost = (c, most) => {
      const [at, A] = c[c.length - 1]; let n = 0;
      for (const { at: b, A: B, R: r } of open) {                                          // not among the petals of another flower, and its stalk not through them
        const d = Math.hypot(at[0] - b[0], at[1] - b[1], at[2] - b[2]) / (.6 * (R + r)); if (d < 1) n += 4 * (1 - d);
        for (const [e] of c) { const x = e[0] - b[0], y = e[1] - b[1], z = e[2] - b[2], q = x * x + y * y + z * z; if (q > 2.1 * r * r) continue; const a = x * B[0] + y * B[1] + z * B[2]; if (a > -.1 * r && a < 1.2 * r && q - a * a < .64 * r * r) n++; } if (n > most) return n;
      }
      for (const i of stems) { const m = this.nodes[i], w = thick[i] || 0, x = m.x - at[0], y = m.y - at[1], z = m.z - at[2], q = x * x + y * y + z * z; if (q > (1.3 * R + w) ** 2) continue; const a = x * A[0] + y * A[1] + z * A[2]; if (a > -.02 * R - .7 * w && Math.sqrt(Math.max(0, q - a * a)) < .7 * R + w && ++n > most) return n; }
      const mx = at[0] + .6 * R * A[0], my = at[1] + .6 * R * A[1], mz = at[2] + .6 * R * A[2];
      for (const o of leaves) { const h = o.len * .5, x = o.p[0] + o.Y[0] * h - mx, y = o.p[1] + o.Y[1] * h - my, z = o.p[2] + o.Y[2] * h - mz; if (x * x + y * y + z * z > (1.3 * h + 1.03 * R) ** 2) continue; n += .35 * within(this.bladeOf(o), at, A, R); if (n > most) return n; } return n;
    };
    const wall = (c, r = R) => 1.5 * (k.now ? Math.max(this.inWall(c, r, k, k.down), this.inWall(c, r, k, k.now)) : this.inWall(c, r, k, k.down)); let best = way(D, face, L); look(best[best.length - 1][0], R * 1.4); let hit = wall(best), least = hit + cost(best, 1e9); if (least < .3) return best; look(p, L * 1.8 + R * 1.4); least = hit + cost(best, 1e9);
    const near = hit > 0, down = k.down, far = Math.hypot(p[0] - down[0], p[2] - down[2]), up = far > this.pot.rim ? norm([(p[0] - down[0]) / far, .4, (p[2] - down[2]) / far]) : [0, 1, 0];
    for (const [l, a, h = 0] of near ? RISES : LEANS) {
      const own = Math.abs(a) * .5 + (l - 1) * .9 + h * .4; if (own + .15 >= least) { if (near) continue; break; } const c = way(rotTo(rotAx(D, [0, 1, 0], a), up, h), face[1] < -.5 ? face : rotTo(rotAx(face, [0, 1, 0], a * .55), up, h * .8), L * l + h * .4 * R), w = wall(c), n = own + w + (own + w < least ? cost(c, least - own - w) : 0); if (n < least) { least = n; best = c; hit = w; }
    }
    if (hit > .6) best.small = [.75, .55, .4].find(s => wall(best, R * s) < .6) || 0; return best;      // where there is no way at all, it does not open
  }
  /** How much of a flower that opens at the end of path c, or of its stalk, would be in the wall of the pot or in the soil. */
  inWall(c, R, k, down) {
    const pot = this.pot, [at, A] = c[c.length - 1], y0 = at[1] - down[1], r = Math.hypot(at[0] - down[0], at[2] - down[2]); if (y0 > 1.15 * R + .01 || r > pot.rim + pot.rim * Math.max(0, pot.belly) + 1.2 * R + .03) return 0; let n = 0, was = 0;
    const step = (x, y, z) => { const s = placeOf(pot, x - down[0], y - down[1], z - down[2], .009), bad = s > 1 || s && was && s !== was; if (s) was = s; return bad; };
    for (let j = c.length >> 1; j < c.length; j++) if (step(...c[j][0])) n++;
    const { o, i, st } = k.g.f, U = perp([1, 0, 0], A), V = cross(A, U), foot = was, P = [o, i].flatMap(({ tilt, curl, L }) => [[.5, tilt - .1 * curl], [1, tilt - .4 * curl]].map(([l, a]) => [l * L * R * Math.cos(a), l * L * R * Math.sin(a)])); if (A[1] < -.3 && st.n) P.push([st.L * R, .1 * R]);
    for (let i = 0; i < 10; i++) { const a = TAU * i / 10, d = comb(U, Math.cos(a), V, Math.sin(a)); was = foot; if (P.some(([h, w]) => step(at[0] + A[0] * h + d[0] * w, at[1] + A[1] * h + d[1] * w, at[2] + A[2] * h + d[2] * w))) n += .4; } return n;
  }
  bladeOf(o) { const B = this.sheets ||= new WeakMap(); let b = B.get(o); if (!b) B.set(o, b = bladeOf(o)); return b; }
  /** Does this leaf reach into the room of a flower? */
  inside(h, o) { return (o.p[0] - h.at[0]) ** 2 + (o.p[1] - h.at[1]) ** 2 + (o.p[2] - h.at[2]) ** 2 < (o.len * 1.1 + h.R * 1.5) ** 2 && within(this.bladeOf(o), h.at, h.A, h.R) > 0; }
  /** Stem joints within reach of here. */
  near(p, far, t, own, asId) { const S = this.standing(), out = [], f = far * far + 1e-9; let G = this.spots ||= new Float64Array(3072), n = this.spot || 0;
    if (n < S.length) { if (G.length < 3 * S.length) { G = this.spots = new Float64Array(6 * S.length); n = 0; } for (; n < S.length; n++) { const m = this.nodes[S[n]]; G[3 * n] = m.x; G[3 * n + 1] = m.y; G[3 * n + 2] = m.z; } this.spot = n; }
    for (let j = 0, k = 0; j < n; j++, k += 3) { const x = G[k] - p[0], y = G[k + 1] - p[1], z = G[k + 2] - p[2]; if (x * x + y * y + z * z > f) continue; const m = this.nodes[S[j]]; if (!(m.died <= t) && S[j] !== own) out.push(asId ? S[j] : m); } return out; }
  /** How many stem joints stand in the way of a flower of radius R opening here. */
  crowd([at, A], R, near) {
    let n = 0; for (const m of near) { const x = m.x - at[0], y = m.y - at[1], z = m.z - at[2]; if (x * x + y * y + z * z > R * R * 1.7) continue; const a = x * A[0] + y * A[1] + z * A[2]; if (a > -.02 * R && Math.sqrt(Math.max(0, x * x + y * y + z * z - a * a)) < .7 * R) n++; } return n;
  }
  /** A flowering stem on its way up bends round the open flowers it meets. */
  dodge(p, T, t) {
    for (const h of this.heads) { if (h.end <= t || Math.abs(p[1] - h.at[1]) > h.R * 2) continue; const d = add(add(p, T, h.R * .7), h.at, -1), a = dot(d, h.A); if (Math.abs(a) > h.R * 1.1) continue; const r = add(d, h.A, -a), l = len(r); if (l < h.R * .95) T = norm(add(T, l > 1e-4 ? [r[0] / l, r[1] / l, r[2] / l] : perp([1, 0, 0], h.A), .75 * (1 - l / h.R) + .12)); } return T;
  }
  /** Would a blade from p along Y pass through this flower, or hang in front of its face? */
  inFront(h, p, Y, L) {
    for (const s of [.2, .4, .6, .8, 1]) { const d = add(add(p, Y, L * s), h.at, -1), a = dot(d, h.A); if (a > -.12 * h.R && a < 1.5 * h.R && len(add(d, h.A, -a)) < h.R * (.6 + .35 * clamp(a / (.4 * h.R)))) return true; } return false;
  }
  flower(k, node, p, A, t, Rf, depth) {
    const g = k.g, f = g.f, R = k.R, gi = k.gi; if (Rf < .012) return t; const here = add(p, A, Rf * .12), open = t + 17, life = lifeOf(f, R);
    this.heads = this.heads.filter(h => h.end > t); for (const h of this.heads) { const d = len(add(here, h.at, -1)), want = .62 * (Rf + h.R); if (h.end > open && d < want) Rf *= Math.max(.66, d / want); }
    {                                                                                      // leaves that would stand in front of an open flower are let go
      this.heads.push({ at: here, A, R: Rf, end: open + life });
      const me = this.heads[this.heads.length - 1]; if (Rf > (g.net ? .018 : .03)) for (const o of this.green) if (o.died >= ALIVE && o.node !== node && (g.net ? this.inside(me, o) : this.inFront(me, o.p, o.Y, o.len))) this.drop(o, t + 5);
    }
    const put = (Y, Z, off, x) => { Y = norm(Y); Z = perp(Z, Y); const { place, days, ...rest } = x; this.organ({ ...rest, kind: 1, node, p: add(p, off), q: quat(cross(Y, Z), Y, Z), Y, days, place: place ?? 0, gi, path: this.nodes[node].path }, false); };
    const again = depth < 3 && Rf > .03 && R() < smooth(.1, .5, g.v.stammer) * .95;          // stammer: it forgets to finish and starts again inside itself
    const end = buildFlower(put, A, [0, -1, 0].map((c, i) => c - A[i] * -A[1] + (Math.abs(A[1]) > .97 ? k.N[i] : 0)), g, R, t, Rf, { life, open: again }); if (!again) return end;
    const q = add(p, A, Rf * .26), nd = this.node(node, q, t + 1, { g, gi, ext: 14, order: k.order + 2, fr: .002 + .012 * Rf, fate: .6 }); this.heads.pop(); this.flower(g.of ? this.bloom(k, 1) : k, nd, q, norm(add(A, k.N, R.n() * .1)), t + 6, Rf * .62, depth + 1); return end + 6;
  }
  /** The living fractal: every bud of the cone is the cone again. */
  head(node, p, T, N, g, gi, R, t, size, depth, end, tone = 0) {
    const v = g.v, k = mix(1.05, 1.6, clamp(v.taper)), c = depth ? .35 : .38, q = 1 - c * c / (1.6 * Math.hypot(1, k)), B = cross(T, N), H = size * k, min = depth ? Math.max(.0033, size * .062) : size * .05, ext = 34, order = 1 + depth;
    // young buds near the tip are pale and yellow, the oldest at the skirt are greener or flushed
    const hue = s => { const y = depth ? tone : 1 - s; return [v.chl * mix(.78, .30, y), v.car * .5 + mix(.16, .42, y), v.ant * mix(.95, .15, y) + .06 * (1 - y), v.bet * .5]; };
    const ang = (Math.abs(g.angle - 137.5) < 12 || Math.abs(g.angle - 144) < 5 ? g.angle : 137.508) * D2R * g.hand, bead = { widest: .42, tip: .42, base: .85, stalk: 0, curl: .2, cup: .1, twist: 0, ruffle: 0, lobes: 0, lobeD: 0, teeth: 0, thick: 1 };
    let core = node, ph = R() * TAU; const nn = depth ? 3 : 9, cores = [];
    for (let i = 1; i <= nn; i++) { const s = 1 - (i / nn) ** .8, y = H * (1 - s) * .9; core = this.node(core, add(p, T, y), t, { g, gi, ext, order, died: end + 10, fr: Math.max(.0008, size * s * .5), pig: hue(.4) }); cores.push([y, core]); }
    const at = y => { for (const [h, n] of cores) if (h >= y) return n; return core; };
    for (let i = 0, s = 1; s * size * c > min * .8 && i < 90; i++, s *= q) {
      ph += ang; const d = comb(N, Math.cos(ph), B, Math.sin(ph)), y = H * (1 - s), P = add(add(p, T, y - size * s * .1), d, size * s * .52), D = norm(comb(T, .7 + .25 * (1 - s), d, .8)), r = size * s * c;
      if (depth === 0 && r > Math.max(.0042, size * .032)) this.head(at(y), P, D, perp(N, D), g, gi, R, t, r, 1, end, 1 - s);
      else this.make(at(y), P, D, d, g, gi, R, t, { len: r * 2.5, ratio: 1, fate: .12, open: .05, closed: 0, sag: 0, days: ext, died: end + R() * 8, shade: depth === 0, pig: hue(s), shape: bead });
    }
    this.make(core, add(p, T, H * (depth ? .76 : .85)), T, N, g, gi, R, t, { len: H * (depth ? .24 : .10), ratio: .95, fate: .12, open: 0, closed: 0, sag: 0, days: ext, died: end + 4, shade: false, pig: hue(0), shape: { ...bead, widest: .35, tip: .5, base: .9, curl: 0, cup: 0 } });
  }

  // ---------------------------------------------------------- buds, sports, offsets
  /** A bud copies the genome, with mistakes. The longer it has been since the last big one, the likelier the next. */
  bud(g, gi, R, t, at = null, bold = 1) {
    if (g.net) {
      const p = bold * (t > 9 ? clamp((.05 + (.47 + 1.2 * g.v.restless) * (1 - Math.exp(-Math.max(0, t - this.lastSport - 3) / 24))) * this.odd, 0, .95) : 0);
      if (R() < p) return this.mutate(g, gi, R, t, false, at); if (R() < .55) { const q = drift2(g, R); return [q, this.regGenome(q, gi, t)]; } return [g, gi];
    }
    const p = t > 14 ? clamp((.03 + (.3 + 1.1 * g.v.restless) * (1 - Math.exp(-Math.max(0, t - this.lastSport - 9) / 62))) * this.odd, 0, .95) : 0;
    if (R() < p) { this.lastSport = t; const q = sport(g, R); return [q, this.regGenome(q, gi, t)]; }
    if (R() < .3) { const q = drift(g, R); return [q, this.regGenome(q, gi, t)]; } return [g, gi];
  }
  /** The big mistakes, see evolve.js. A shoot may also fall back to what the plant was at the start. */
  mutate(g, gi, R, t, side = false, at = null) {
    this.lastSport = t; const first = this.g0; let q;
    if (g !== first && gi !== (this.gi0 || 0) && R() < .05 && !this.genomes.some(o => o.g.sport === 'back')) { q = { ...first, sport: 'back', note: 'A shoot that has gone back to its first form' }; return [q, this.regGenome(q, this.gi0 || 0, t)]; }
    const near = [...new Set(this.tips.filter(k => k.alive && k.g !== g).slice(-6).map(k => k.g))].slice(-3).filter(o => o.net); q = evolve(g, R, { known: new Set(this.genomes.map(o => o.g.skin)), told: new Set(this.genomes.map(o => (o.g.note || '').replace(/^(One side of a|A) shoot /, ''))), feel: this.sense, near, side, at: at?.() }); return [q, this.regGenome(q, gi, t)];
  }
  /** What a shoot will feel from now on: a mistake is put into words by what it will do there. The shoot is the growing point k itself, or one side of it, or a young one in bud b on it. */
  feels(k, t, b = null, side = false, size = k.size) {
    if (!k.sig) return null; const n = b && this.nodes[b.node];
    return { n: b ? 0 : k.n, y: b ? (b.y || k.y).map(x => x * .8 + k.R.n() * .15) : k.y, order: Math.min(1, (b ? k.order + 1 : k.order) * .6), L: b ? this.shade.light([n.x + b.d[0] * .05, n.y + .03, n.z + b.d[2] * .05]) : k.L, own: !b && !side && !k.order, scale: Math.log(size / k.size), up: b || side && !k.order ? this.stem(k) : this.stem(this.below(k)), sap: this.sap, ...this.air(t) };
  }
  /** The same for a young plant from the base. One in the soil is a trunk of its own, one on a runner feels the trunk it came from. */
  starts(t, y, hangs, out, from) {
    const r = hangs ? this.pot.rim + .1 : this.pot.rim * .5, up = this.stem(from || this.tips[0]);
    return { n: 0, y, order: hangs ? .6 : 0, scale: 0, L: this.shade.light([out[0] * r, .03, out[2] * r]), own: !hangs, up, sap: this.sap, ...this.air(t) };
  }
  /** The weather in the head, and how freely networks speak now, much later and in between. */
  air(t) { return { amp: [t, t + 70, t + 30].map(d => this.freely(d)), sense: this.sense, sky: this.e }; }
  /** The stem whose sap a tip feels. */
  below(k) { return k.par !== undefined ? this.tips[k.par] : this.tips.findLast(q => q.alive && !q.order && q.sig); }
  stem(k) { return k?.sig ? { net: k.g.net, y: k.y, sig: k.sig, n: k.n, own: !k.order, still: !k.alive || k.idle } : null; }
  branch(k, b, t, short = 0) {
    let at; const R = k.R, v = k.g.v, was = b.g || k.g, size = Math.max(k.size * v.brScale * (v.stammer > .6 && k.flowered ? .72 : 1), short ? .72 : was.net ? .6 : 0), feel = () => at = this.feels(k, t, b, false, size), [g, gi] = was.net && k.flowered && v.stammer > .6 && R() < .6 ? this.mutate(was, b.gi ?? k.gi, R, t, false, feel) : this.bud(was, b.gi ?? k.gi, R, t, feel, short ? .3 : 1), a = v.brAng * (1 + R.n() * .18), n = this.nodes[b.node], T = norm(comb(b.T, Math.cos(a), b.d, Math.sin(a)));
    const q = this.tip({ g, gi, node: b.node, p: [n.x, n.y, n.z], T, N: perp(b.d, T), order: was.net ? Math.min(4, k.order + 1) : k.order + 1, size, t, path: n.path, out: norm([b.d[0], .001, b.d[2]]), phase: R() * TAU, par: k.id, at: b.node, y: b.y, y0: at?.y });
    q.pow = clamp(k.pow * Math.exp(R.n() * v.limb * (k.order ? .6 : 1.5)), .4, 1.7);          // a few limbs come to dominate, most stay small
    q.nextF = t + v.rest * R.r(.4, 1.1) * (v.stammer > .6 ? .3 : 1); if (short) q.short = short;      // from old wood: it stays small, and mostly true to its limb
    if (k.alive && k.n - b.n < 9) k.T = norm(add(k.T, b.d, -.42 * (v.gnarl * .8 + .15) * (v.inter > .008 ? 1 : 0)));   // the stem kicks away from its new branch
    return q;
  }
  /** The young plants round the first one that still live, in themselves or in a shoot of theirs. */
  young() { const S = new Set(); for (let k of this.tips) if (k.alive || (k.main && k.leaves.length)) { while (k.par !== undefined) k = this.tips[k.par]; if (k.main) S.add(k); } return [...S]; }
  angleOf(i) { return i * 137.508 * D2R + .7 + Math.atan2(this.sun[2], this.sun[0]); }
  /** Where the next offset has room and light: how many turns on from here. Those that hang over the rim leave the front of the pot in view. null: nowhere. */
  seat(hangs) {
    const L = (hangs ? this.young() : this.tips.filter(k => k.main && (k.alive || k.leaves.length))).map(k => ({ a: Math.atan2(k.out[2], k.out[0]), hung: k.order > 0 })), off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))), r = Math.min(this.pot.rim - .06, this.g0.v.stolon), side = L.some(o => o.hung && off(o.a, CAM) < 1.35); if (hangs && L.filter(o => o.hung).length > 4) return null; let best = null, top = -1;
    for (let j = 0; j < 8; j++) { const a = this.angleOf(this.suckers + j), near = Math.min(9, ...L.map(o => off(o.a, a))); if (hangs && off(a, CAM) < (side ? 1.35 : .95) || near < .5) continue; const s = this.shade.light([Math.cos(a) * r, this.pot.soil + .06, Math.sin(a) * r]) + .15 * Math.min(near, 1.5) - .02 * j; if (s > top) { top = s; best = j; } }
    return best;
  }
  /** A new shoot from the base. Rosettes send out runners that carry a young plant clear of their own leaves, over the rim. When the first one is gone, the next takes its place in the pot. */
  suck(t) {
    const R = this.R, v = this.g0.v, pot = this.pot, rosy = v.inter < .008 && v.len > .12 && v.stalk < .3 && v.comp < .4 && v.curl > -.9, span = v.len * .8 * Math.min(1, t / 40), heir = this.g0.net && rosy && !this.young().some(k => !k.order), hangs = rosy && !heir && span > pot.rim * .55, at = this.g0.net ? this.seat(hangs) : 0; if (at === null) return; const from = this.g0.net && R() < .7 ? this.tips.find(k => k.alive && !k.order && k.gi) : null, old = this.g0.net ? null : this.bud(this.g0, this.gi0 || 0, R, t), i = this.suckers++, a = this.angleOf(i + at) + R.n() * .25, out = [Math.cos(a), 0, Math.sin(a)]; let y0; const feel = () => this.starts(t, y0 = this.g0.net.b.map(() => R.n() * .3), hangs, out, from), [g, gi] = old || (from ? this.bud(from.g, from.gi, R, t, feel) : this.bud(this.g0, this.gi0 || 0, R, t, feel));
    const size = rosy && !heir ? v.brScale * R.r(.6, .95) : R.r(.82, 1); if (hangs) return this.runner(t, g, gi, out, span, size, y0);
    const r0 = Math.min(pot.rim - .07, heir ? .08 : rosy ? span + v.len * size * .5 : v.stolon * R.r(.6, 1.3)), p = [out[0] * r0, soilY(pot, r0) - .008, out[2] * r0], tilt = v.brAng * (v.upright < 0 ? 1.15 : .5) * R.r(.8, 1.15), T = norm([out[0] * Math.sin(tilt), Math.cos(tilt), out[2] * Math.sin(tilt)]);
    const q = this.tip({ g, gi, node: this.node(-1, p, t, { g, gi, path: r0 * .3, sh: this.tips.length }), p, T, N: perp(out, T), order: 0, size, t, path: r0 * .3, out, phase: R() * TAU, main: true, y0 }); q.pow = clamp(Math.exp(R.n() * v.limb), .5, 1.2); q.nextF = t + v.rest * R.r(.3, 1); q.fday = v.fday * .85;
  }
  runner(t, g, gi, out, span, size, y0) {
    const R = this.R, v = this.g0.v, pot = this.pot, r1 = Math.max(pot.rim + (this.g0.net ? .1 : .075), span * R.r(.95, 1.15)), drop = R.r(.05, .16), base = this.nodes[Math.min(3, this.nodes.length - 1)], deep = this.g0.net ? this.drawn(Math.min(3, this.nodes.length - 1)) : STILL, side = [-out[2], 0, out[0]], sway = R.n() * .035, K = 8, [late, ext] = this.g0.net ? [9, 4] : [3, 9]; let node = Math.min(3, this.nodes.length - 1), p = [base.x, base.y, base.z], T = out;
    for (let j = 1; j <= K; j++) {
      const u = j / K, r = r1 * u, over = Math.exp(-(((r - pot.rim) / .06) ** 2)), y = mix(base.y + .012, .014 + deep[1], smooth(.35, 1, u)) - drop * smooth(pot.rim / r1, 1, u) + .02 * over; let q = add([out[0] * r, y, out[2] * r], side, sway * Math.sin(u * 3)); if (this.g0.net) q = this.keepOut(p, q, deep, .012); T = norm(add(q, p, -1)); const was = p; p = q;
      node = this.node(node, p, t + u * late, { g, gi, ext, order: 1, fr: mix(.0062, .0048, u), sh: this.tips.length, pig: [.3, .2, .25 + v.stemAnt * .6, v.bet] });
      if (this.g0.net && j > 4) for (const Z of [perp([0, 1, 0], T), perp(side, T)]) (this.blades ||= []).push({ ...bladeOf({ node, p: was, q: quat(cross(T, Z), T, Z), Y: T, len: len(add(p, was, -1)), wid: .014, widest: .5, tip: -.5, base: 1, stalk: 0, curl: 0, cup: 0, twist: 0, ruffle: 0, thick: 1, sag: 0, died: ALIVE }), from: 0 });      // leaves feel it, as they feel each other
      if (j > 3 && j < K && j % 2) this.make(node, p, T, norm(add([0, 1, 0], side, j % 4 === 1 ? .8 : -.8)), g, gi, R, t + u * late, { len: v.len * .13, open: .5, closed: .4, days: 8, shade: false, shape: { stalk: 0, base: .8 } });
    }
    const up = norm([out[0] * R.r(.35, .8), 1, out[2] * R.r(.35, .8)]), q = this.tip({ g, gi, node, p, T: up, N: perp(out, up), order: 1, size, t: t + late, path: this.nodes[node].path, out, phase: R() * TAU, main: true, y0 }); q.acc = -.5; q.nextF = t + v.rest * R.r(.5, 1.4); q.fday = v.fday; if (this.g0.net) q.foot = [node, p];
  }
  /** A young plant that hangs in the air ends in a tuft of pale roots, once it has its first leaves. */
  root(node, p, out, g, gi, t) {
    const R = this.R, n = 5 + Math.floor(R() * 3), a0 = R() * TAU; for (let i = 0; i < n; i++) { const a = a0 + TAU * i / n, L = R.r(.018, .045); let q = p, D = norm([Math.cos(a) + out[0] * .5, -.5, Math.sin(a) + out[2] * .5]), at = node; for (let j = 0; j < 4; j++) { D = norm(add(D, [R.n() * .16, -.45, R.n() * .16])); q = add(q, D, L / 4); at = this.node(at, q, t + i * 1.3 + j, { g, gi, ext: 12, order: 2, fr: .0017 * (1 - .22 * j), pig: [.03, .10, .04 + g.v.stemAnt * .12, 0] }); this.nodes[at].root = 1; } }
  }

  // ---------------------------------------------------------- half a day
  step(t) {
    this.weather(t); const g0 = this.g0.v, alive = this.tips.filter(k => k.alive), cap = (2.2 + 24 * (1 - Math.exp(-((t / 120) ** 1.25)))) * g0.vigour; let dem = 0;
    for (const k of alive) { if ((t * 2 | 0) % 3 === k.id % 3 || t - k.born < 1) k.L = this.shade.light(add(k.p, k.T, .02)); k.want = smooth(.03, .5, k.L) * k.pow; dem += k.want * Math.round(k.g.v.whorl) / k.g.v.plasto; }
    const give = Math.min(1, cap / Math.max(dem, 1e-6)), deep = !!this.g0.net, full = this.nLive > MAX_LIVING - (deep ? 0 : 250);
    for (const k of alive) {
      if (deep && t < k.born) continue;                                                    // its runner is still on the way
      const v = k.g.v; k.v += (Math.min(1, k.want) * give - k.v) * .08; k.lim = this.reach(k, t); k.spur = v.keep < 30 && v.inter > .008;
      if (k.v < .1 && t - k.born > 14 && (k.order > 0 || deep && k.main && k.born > this.woke)) { k.low += DT; if (k.low > (k.order ? 12 : 25) && !(deep && this.blooms(k, t))) { this.die(k, t, true); continue; } } else k.low = Math.max(0, Math.min(k.low, 14) - .2);
      // slower with little light, and a tip that has reached its height only replaces what it drops
      const rate = (.2 + .8 * k.v) / v.plasto * (1 + .9 * Math.exp(-(t - k.born) / 14)) * (k.spur ? mix(.45, 1, k.lim) : v.inter > .008 ? smooth(0, .3, k.lim) : 1 / (1 + Math.max(0, t - k.born) / 420) / (deep ? Math.max(1, Math.round(v.whorl)) : 1)) * (1 - .55 * this.press);
      k.idle = rate < .03 || k.v < .1; const was = k.acc; k.acc += rate * DT; let j = 1;
      while (k.acc >= 1 && k.alive) { const at = t - DT + DT * clamp((j - was) / Math.max(1e-6, k.acc - was + (j - 1))); k.acc -= 1; j++; if (!full || k.spur || v.keep < 70) this.lay(k, clamp(at, t - DT + .001, t)); }
      this.maybeFlower(k, t);
    }
    if (Number.isInteger(t)) { if (deep) this.thin(t); this.wake(t); if (!deep || t % 2 === 0) this.tidy(t); if (t % (deep ? 8 : 4) === 0) this.dieback(t); if (deep && t % 8 === 5) this.letGo(t, alive); }
    const lone = this.g0.net && alive.length < 1.5 + 6.5 * (1 - Math.exp(-Math.max(0, t - 35) / 190));      // a plant that has stayed a single shoot fills its pot with young ones as it ages, and each may be something new
    if (t >= this.nextSucker && (lone || (deep ? this.tips.reduce((n, k) => n + (k.main && k.alive ? 1 : 0), 0) : this.suckers) < Math.floor(g0.sucker * (.72 + .5 * smooth(90, 330, t)) + .25) || deep && g0.inter < .008 && !this.young().some(k => !k.order)) && !full) { this.suck(t); this.nextSucker = t + Math.max(1.5, g0.ldays * .42 - 2.5) * this.R.r(.7, 1.4) * (1 + (deep ? Math.min(6, this.suckers) : this.suckers) * .12); }
    // now and then the growing point itself mutates, and everything after it is different
    if (this.g0.net) { if (t > 24 && Number.isInteger(t)) this.unrest(t, alive); }
    else if (t > 70 && Number.isInteger(t)) for (const k of alive) if (k.alive && k.order === 0 && k.R() < (.0016 + .0022 * g0.restless * (alive.length < 6 ? 1 : .3)) * this.odd && t - this.lastSport > 40) {
      this.lastSport = t; const s = sport(k.g, k.R); if (s.sport !== 'angle') { k.g = s; k.gi = this.regGenome(s, k.gi, t); }
    }
    this.trim(t);                                                                          // last, so nothing already seen is changed
    if (this.woke <= t && !this.g0.net) this.awaken(t);
  }
  /** Leaves have their share of all that may live, and flowers have theirs. Room is made before there is none: leaves hidden deep inside go first, more of them the fuller it gets, and no shoot is stripped bare. */
  thin(t) {
    const most = t > this.g0.v.fday - 30 ? 2350 : 3050; let n = 0, shoots = 0, all = 0; for (const k of this.tips) if (k.leaves.length) { shoots++; all += k.leaves.length; for (const l of k.leaves) n += l.length; } const press = this.press = smooth(.7 * most, 1.05 * most, n); this.share = Math.max(4, .9 * most * all / Math.max(1, n) / Math.max(1, shoots));
    for (const k of this.tips) {
      const L = k.leaves; if (k.id % 6 !== t % 6 || L.length < 6) continue; const low = k.g.v.inter < .008; let can = Math.min(Math.ceil(L.length * .1), L.length - Math.max(5, Math.ceil(mix(.6 * L.length, Math.min(.6 * L.length, .7 * this.share), press)))); const old = Math.floor(L.length * .6);
      for (let i = 0; i < old && can > 0; i++) { const o = L[i][L[i].length >> 1]; if (o.born <= this.woke || t - o.born < o.days) continue; const p = add(o.p, o.Y, o.len * .6); if (Math.max(this.shade.light(p), low ? 0 : this.shade.seen(p)) > (low ? .025 : .01) + .5 * press * press) continue; this.shed(L[i], t, 10); this.pullDown(k, L[i].crown ?? o.node, t); L[i] = null; can--; }
      k.leaves = L.filter(Boolean);
    }
  }
  /** An old plant keeps its balance because it lets go: of a limb that has grown long and bare, back to the last shoot that stands on it, of a stem that is as long as it will ever be, and of the oldest of many offsets. What grew before it woke stays: such a limb goes back to there and sprouts anew. */
  letGo(t, alive) {
    const N = this.nodes, live = alive.filter(k => k.alive), mains = live.filter(k => k.main).length; let left = live.length, most = 1 + (left >> 5);
    for (const k of live) {
      if (!most || left < 4) return; const v = k.g.v, before = k.born <= this.woke, age = t - (before ? this.woke : k.born); if ((!k.order && !k.main) || (before && !k.order) || age < 50 || (k.n < 12 && !k.idle)) continue; let p = 0;
      if (v.inter > .008) {
        let n = k.node, from = k.ax0; while (n >= 0 && N[n].path > k.ax0 + .001) { if (N[n].kid && n !== k.node) { from = N[n].path; break; } n = N[n].parent; }
        const o = k.leaves[0], bare = (o ? N[o.crown ?? o[0].node].path : k.path) - from; p = .15 * smooth(.06, .26, bare) * (from > k.ax0 ? 1 : .75) + .03 * smooth(120, 420, age); if (k.idle) p = Math.max(p, .06);
      } else if (k.main && mains > 3) p = .05 * smooth(180, 420, age);
      if (k.leaving || k.R() < p) { k.leaving = true; if (this.blooms(k, t)) continue; this.die(k, t, true); most--; left--; }
    }
  }
  /** Does something still flower on this shoot, or stand in full leaf? One that is to be given up makes no more flowers, and goes when the last of these is over. */
  blooms(k, t) { const N = this.nodes; return this.live.some(o => { if (o.died >= ALIVE || o.died < t + (o.kind ? 12 : 16)) return false; let n = o.node; while (n >= 0 && N[n].sh < 0) n = N[n].parent; return n >= 0 && N[n].sh === k.id; }); }
  /** Old bare wood sprouts again: short shoots all along it, where some light falls in. */
  resprout(k, t) {
    const v = k.g.v, N = this.nodes, bare = k.n - k.leaves.length / Math.max(1, Math.round(v.whorl)) - 2, S = k.sprouts = (k.sprouts || []).filter(q => q.alive), fit = b => b.n < bare && t - b.t > 25 && !N[b.node].kid && N[b.node].died === undefined && (k.order || N[b.node].path > v.clear) && !S.some(q => Math.abs(q.from - b.n) * v.inter < .045), first = k.buds[0]; let b;
    if (first.n > 6 && k.R() * bare < first.n) { let i = first.node, m = 1 + Math.floor(k.R() * (first.n - 5)), a; for (let j = m; j--;) i = N[i].parent; if (!(N[i]?.sh === k.id) || !(a = N[N[i].parent])) return; const T = norm(add([N[i].x, N[i].y, N[i].z], [a.x, a.y, a.z], -1)); b = { node: i, d: perp([k.R.n(), k.R.n() + .4, k.R.n()], T), T, n: first.n - m, t: 0, y: k.y }; if (!fit(b)) return; }      // wood whose buds are long gone can still make a new one
    else { const L = k.buds.filter(fit); if (!L.length) return; b = L[Math.floor(k.R() * L.length)]; }
    const n = N[b.node]; if (k.R() > smooth(.02, .3, this.shade.light([n.x + b.d[0] * .05, n.y + .03, n.z + b.d[2] * .05]))) return;
    n.kid = (n.kid || 0) + 1; k.kids = (k.kids || 0) + 1; const q = this.branch(k, b, t, k.R.r(.03, .13) * (.5 + .5 * v.Lmax)); S.push(q); q.from = b.n; const at = k.buds.indexOf(b); if (at >= 0) k.buds.splice(at, 1);
  }
  /** Growing points that mutate where they stand. Half of the time only one side of the point changes, and the stem is two plants grown as one. */
  unrest(t, alive) {
    const few = alive.length < 6 ? 1 : .35, r = this.g0.v.restless;
    for (const k of alive) {
      if (!k.alive || k.idle || k.order > 1 || k.n < 10 || t - this.lastSport < 16 || t - (k.turned || k.born) < 22) continue; const R = k.R, rate = (.010 + .012 * r) * few * (k.order ? .5 : 1) * this.odd; if (R() > rate) continue;
      k.turned = t; const h = k.half;
      if (h && R() < .6) { if (R() < .5) { k.g = h.g; k.gi = h.gi; k.y = h.y; } k.half = null; k.e = null; continue; }      // one side wins the whole point
      const side = R() < .5 && Math.round(k.g.v.whorl) < 3, [g, gi] = this.mutate(k.g, k.gi, R, t, side, () => this.feels(k, t, null, side)); if (side) { const w = R.r(.75, 1.7); k.half = { g, gi, az: R() * TAU, cut: Math.cos(w), y: k.y.slice() }; } else { k.g = g; k.gi = gi; k.half = null; } k.e = null;
    }
  }
  /** A plant of the first garden wakes to the deeper evolution. What has grown stays as it is, and its everyday look too. */
  awaken(t) {
    this.weather(t); const was = this.output(t).nodes, now = new Map(), up = (g, gi) => { if (g.net) return [g, gi]; if (!now.has(g)) { const q = lift(g, hash(this.seed, 'wake', gi), true); q.sport = q.note = null; now.set(g, [q, this.regGenome(q, gi, t)]); } return now.get(g); };
    [this.g0, this.gi0] = up(this.g0, 0); for (const k of this.tips) { if (k.gone && !k.buds.length) continue; [k.g, k.gi] = up(k.g, k.gi); const R = rng(hash(this.seed, 'woke', k.id)); k.y = k.g.net.b.map(() => R.n() * .3); }
    this.shade = new Shade(); for (const o of this.live) if (o.sh && o.died >= ALIVE) this.shade.cast(o);
    this.output(t).nodes.forEach((n, i) => { const o = this.nodes[n.u]; o.r1 = n.r; o.r0 = was[i].r; });      // no limb is ever thinner than on this day, and it goes on from there
  }
  maybeFlower(k, t) {
    const v = k.g.v, R = k.R; if (t < (k.fday || v.fday * .9) || t < k.nextF || k.leaving || k.low > 12 || k.n < v.ripe * (k.order && !k.main ? .7 : 1) || k.L < .16 || !k.alive) return;
    const year = (t - v.fday) / (v.rest * 1.9 * this.beat) % 1, season = year < .4 ? 1.7 : .3;     // most flowers come together, a few whenever they like
    if (R() > .12 * season) return; k.nextF = t + v.rest * R.r(.65, 1.4);
    if (R() < v.terminal) {
      const sc = clamp(k.size * (k.order && !k.main ? .8 : 1), .35, 1.1);
      const end = this.inflor(k, k.node, k.p, k.T, k.N, t, sc, 0); if (end) { k.flowered = true; this.die(k, t, false); if (this.g0.net) k.fade = Math.max(t + 66 + 20 * R(), end - 12); else if (v.wood < .45 && v.stammer < .5 && v.inter > .008 && v.thick < .6) k.fade = t + 66 + 20 * R(); }
      return;
    }
    const back = Math.min(k.buds.length, 1 + Math.floor(R() * Math.min(6, 1 + .22 * v.keep))), b = k.buds[k.buds.length - back]; if (!b) return; const n = this.nodes[b.node], low = v.inter < .008; let d = b.d;
    if (low) { const a = R() < .6 ? Math.atan2(this.sun[2], this.sun[0]) + R.n() * 1.3 : R() * TAU; d = perp([Math.cos(a), 0, Math.sin(a)], b.T); }   // low plants send it up between the leaves on the bright side
    const a = low ? .3 + .25 * R() : .7 * v.brAng, T = norm(comb(b.T, Math.cos(a), d, Math.sin(a)));
    this.inflor(k, b.node, [n.x, n.y, n.z], T, perp(b.T, T), t, clamp(k.size * (low ? 1 : .95), .35, 1.05), 0, { bow: [d[0], 0, d[2]] });
  }
  /** Resting buds feel the tip above them, and the light. */
  wake(t) {
    const g0 = this.g0.v, deep = !!this.g0.net, n = this.tips.reduce((s, k) => s + (k.alive ? 1 : 0), 0), tops = this.tops = deep ? Math.max(mix(g0.maxTips, Math.min(g0.maxTips, 60), smooth(0, .6, this.press)), 34 * smooth(.45, .7, g0.wood) * smooth(60, 260, t) * (g0.inter > .008 ? 1 : 0)) : g0.maxTips, most = tops * (.3 + .7 * smooth(10, 130, t) + .25 * smooth(150, 400, t)), crowd = clamp(1.15 - n / Math.max(1, most)); if (deep ? this.press >= 1 : this.nLive > MAX_LIVING - 900) return;
    for (const k of this.tips) if (k.fade && k.fade <= t && !k.gone) { if (k.leaves.length) this.shed(k.leaves.pop(), t); else if (!deep || !this.blooms(k, t)) { k.gone = true; k.buds = []; this.cutBack(k, t); } }
    const hung = deep ? this.young().filter(k => k.order).length : 0;
    for (const k of this.tips.slice()) {
      const v = k.g.v; if (hung > 3 && !k.alive && k.main && k.order) continue; if (!k.buds.length || (!k.alive && !k.flowered && !k.pinched && (!deep || k.gone)) || (k.alive && v.inter < .008)) continue;      // a living rosette never splits its own heart
      if (deep && v.inter > .008 && n < (k.order < 2 ? Math.max(1.35 * most, Math.min(3 * most, 130)) + (k.order ? 0 : 16) : 1.35 * most) && k.R() < (k.order < 2 ? .1 : .06)) this.resprout(k, t);
      if (k.alive && !crowd) continue;
      const room = Math.max(crowd, k.alive ? 0 : deep && k.kids ? .12 * smooth(1.6, 1.1, n / most) : .12), rank = .75 ** k.order; if (!room) continue;
      for (let i = k.buds.length - 1; i >= 0; i--) {
        const b = k.buds[i], nd = this.nodes[b.node]; if (t - b.t < 5) continue;
        const hold = k.alive ? v.dom * Math.exp(-(k.n - b.n - 1) / v.domLen / 2.5) : v.dom * .55 * (k.kids || 0) / 3, herb = v.stammer > .6 && k.flowered ? .3 : k.fade && !(deep && v.wood >= .45) ? smooth(.62, .15, (b.n + 1) / (k.n + 1)) : 1;
        const h = .26 * herb * (b.push ?? 1) * v.branch * Math.max(0, 1 - hold) ** 2 * (k.alive ? 1 : k.pinched ? 5 : deep && !k.flowered ? 1 : 3.2) * room * rank; if (h < .0004 || k.R() > h) continue;
        if ((nd.path < v.clear && k.order === 0 && k.alive) || (nd.kid && (k.alive || nd.kid > 1)) || (Math.abs(b.node - (k.lastWake || -99)) < 2 && k.alive)) continue;
        if (k.R() > smooth(.04, .45, this.shade.light([nd.x + b.d[0] * .05, nd.y + .03, nd.z + b.d[2] * .05]))) continue;
        nd.kid = (nd.kid || 0) + 1; k.kids = (k.kids || 0) + 1; k.lastWake = b.node; this.branch(k, b, t); k.buds.splice(i, 1); break;
      }
    }
  }
  shed(o, t, slow) { for (const q of o) this.drop(q, t, slow); if (o.nodes) for (const n of o.nodes) this.nodes[n].died ??= t + 9; }
  /** Wood that stood on the day the plant woke stays for good. */
  old(i) { const n = this.nodes[i]; return this.g0.net && n.born <= this.woke && !n.fr; }
  /** Cut a spent axis back to its last living side shoot, and on down through spent parents. */
  cutBack(k, t) {
    let n = k.node; while (n >= 0 && !this.nodes[n].kid && !this.old(n) && this.nodes[n].path > k.ax0 + .001) { this.nodes[n].died ??= t + 10; n = this.nodes[n].parent; } k.node = n; if (n >= 0 && (this.nodes[n].kid || this.old(n))) return;
    const p = k.par === undefined ? null : this.tips[k.par]; if (!p || k.freed) return;
    k.freed = true; const a = this.nodes[k.at]; a.kid = Math.max(0, (a.kid || 0) - 1); p.kids = Math.max(0, (p.kids || 1) - 1); if (p.gone) this.cutBack(p, t);
  }
  /** A twig with nothing living beyond it for two weeks dries, thins and drops, back to the last part that lives. Wood from before the plant woke sprouts again at its end instead. */
  dieback(t) {
    const N = this.nodes, on = new Uint8Array(N.length), up = n => { while (n >= 0 && !on[n]) { on[n] = 1; n = N[n].parent; } };
    const spent = o => { const q = this.g0.net && this.tips[N[o.node].sh]; return q && q.gone && q.main && N[o.node].path < q.ax0; };      // a runner whose young plant is gone goes too
    for (const o of this.live) if (spent(o)) this.drop(o, t); else up(o.node); for (const k of this.tips) if (k.alive) up(k.node); for (let i = N.length - 1; i >= 0 && i > N.length - 400; i--) if (N[i].born > t - 6) up(i);
    if (!this.live.length && !on.includes(1)) return; let any = false; const old = [], more = new Set();
    for (const i of this.standing()) { const n = N[i]; if (on[i]) { n.bare = 0; continue; } if (n.root) n.died ??= N[n.parent].died; if (n.died !== undefined || n.root) continue; n.bare ||= t; if (this.old(i)) { more.add(n.parent); if (t - n.bare >= 4) old.push(i); continue; } if (t - n.bare >= (this.g0.net ? 6 : 14)) { n.died = t + (this.g0.net ? 4 : 10); any = true; } }
    let room = 160 - (old.length && this.tips.reduce((s, k) => s + k.alive, 0));
    for (const i of old) { const k = this.tips[N[i].sh], a = N[N[i].parent]; if (more.has(i) || !k || !a || room < 1 || this.R() > .8) continue; room--; N[i].bare = 0; N[i].kid = (N[i].kid || 0) + 1; const T = norm(add([N[i].x, N[i].y, N[i].z], [a.x, a.y, a.z], -1)); this.branch(k, { node: i, d: perp([k.R.n(), k.R.n() + .6, k.R.n()], T), T, n: 0, t, y: k.y }, t); }
    if (any) for (const k of this.tips) { if (k.alive || k.gone) continue; k.buds = k.buds.filter(b => N[b.node].died === undefined); if (!k.buds.length && !k.leaves.length) k.gone = true; }
  }
  die(k, t, shed) { k.alive = false; if (!shed) return; for (const o of k.leaves) this.shed(o, t, 12); k.leaves = [];
    if (!this.g0.net) { if (!k.kids) { k.gone = true; this.cutBack(k, t + 22); } return; }
    // the wood goes with its last leaf, back to the last shoot that stands on it. Where wood has to stay it sprouts at once
    if (!k.kids) k.gone = true; this.cutBack(k, t + 2); const N = this.nodes, n = k.node; k.buds = k.buds.filter(b => N[b.node].died === undefined);
    if (n >= 0 && !N[n].kid && this.old(n) && N[N[n].parent]) { const a = N[N[n].parent], q = N[n], T = norm(add([q.x, q.y, q.z], [a.x, a.y, a.z], -1)); q.kid = 1; k.kids = (k.kids || 0) + 1; this.branch(k, { node: n, d: perp([k.R.n(), k.R.n() + .6, k.R.n()], T), T, n: 0, t, y: k.y }, t); }
  }
  /** The day that is cut is grown already, so a cut waits until that day is done. Then the plant that is kept can take a new cut and go on (grower.js), and grown from the seed it is the same plant.
   *  In the first garden a cut came in the middle of its day, and there it stays so. */
  trim(t) { for (let e; (e = this.cuts[this.ci]) && (e.day < this.woke ? e.day : Math.floor(e.day) + 1) <= t; this.ci++) this.cut(e); }
  /** Can what happened just now be done to the plant as it stands? */
  takes(e) { const last = this.cuts[this.cuts.length - 1]; if ((e.type !== 'cut' && e.type !== 'pinch') || e.day < this.woke || Math.floor(e.day) + 1 < this.steps * DT || last?.day > e.day) return false; this.cuts.push(e); return true; }
  /** The gardener's scissors. Everything beyond the node is gone that moment, and the buds below it wake. */
  cut(e) {
    if (e.type === 'pinch') { const k = this.tips.filter(k => k.alive).sort((a, b) => b.p[1] - a.p[1])[0]; if (k) { k.pinched = true; k.alive = false; } return; }
    if (!this.nodes[e.node]) return; const off = new Uint8Array(this.nodes.length); off[e.node] = 1; const end = o => { o.died = Math.min(o.died ?? ALIVE, e.day); };
    for (let i = e.node + 1; i < off.length; i++) if (this.nodes[i].parent >= 0 && off[this.nodes[i].parent]) off[i] = 1;
    for (let i = 0; i < off.length; i++) if (off[i]) end(this.nodes[i]);
    for (const o of this.live) if (off[o.node]) { if (o.died >= ALIVE) this.unshade(o); end(o); }
    for (const k of this.tips) {
      if (!off[k.node]) continue; k.alive = false; k.buds = k.buds.filter(b => !off[b.node]); k.leaves = k.leaves.filter(l => !off[l[0].node]); let n = k.node; while (n >= 0 && off[n]) n = this.nodes[n].parent; k.node = n;
      if (k.buds.length) { k.pinched = true; k.fade = 0; } else k.gone = true;
    }
    this.heads = []; if (this.blades) this.blades = this.blades.filter(b => !off[b.o.node]); if (!this.tips.some(k => k.alive || (!k.gone && k.buds.length))) this.again(e.day);
  }
  /** Cut to nothing, it starts again from the root with the genes it was born with. */
  again(t) {
    let n = 0; for (let i = 0; i < this.nodes.length; i++) if (this.nodes[i].sh === 0 && !(this.nodes[i].died <= t)) n = i; if (this.nodes[n].died <= t) n = this.node(-1, [0, soilY(this.pot, 0) - .01, 0], t, { g: this.g0, gi: this.gi0 || 0, path: 0, sh: this.tips.length });
    const p = this.nodes[n], a = this.R() * TAU; for (const s of [0, 2.4]) { const out = [Math.cos(a + s), 0, Math.sin(a + s)], T = norm(add([0, 1, 0], out, s ? .7 : .25)); this.tip({ g: this.g0, gi: this.gi0 || 0, node: n, p: [p.x, p.y, p.z], T, N: perp(out, T), order: 0, size: s ? .8 : 1, t: t + 1 + s, path: p.path, out, phase: a, main: true }).acc = -1 - s; }
  }
  /** Joints that may still be there, so that an old plant doesn't look through every joint it ever had. */
  standing() { const L = this.joints ||= []; for (let i = this.seen || 0; i < this.nodes.length; i++) L.push(i); this.seen = this.nodes.length; return L; }
  tidy(t) { if (t % 8 === 0) { this.joints = this.standing().filter(i => !(this.nodes[i].died <= t)); this.spot = 0; } for (const L of [this.green, this.live]) { let n = 0; for (let i = 0; i < L.length; i++) if (L[i].died > t) L[n++] = L[i]; L.length = n; } this.nLive = this.live.length; }
  /** Grows on to this day from where it is. In one go or a day at a time, the plant is the same. */
  /** Grow on to this day. A cut made since the last time comes first, on the day where it belongs. */
  run(days) { const n = Math.ceil(days / DT - 1e-9); if (this.steps) this.trim(this.steps * DT); while ((this.steps || 0) < n) { this.steps = (this.steps || 0) + 1; this.step(this.steps * DT); } this.trim(n * DT); return this; }

  // ---------------------------------------------------------- records out
  output(days) {
    const N = this.nodes, v0 = this.g0.v, p = v0.pipe, load = new Float64Array(N.length), lt = new Float64Array(N.length), old = Math.log1p(days / 180);
    for (const k of this.tips) if (k.node >= 0) { const v = k.g.v, w = (v.stemR * .8 * k.size * (.25 + .75 * (1 - Math.exp(-k.n / v.nJ)))) ** p; load[k.node] += w; lt[k.node] += w * k.born; }
    const deep = this.g0.net, ever = deep ? new Float64Array(N.length) : load;              // ever: all a stem carried in its life. A trunk remembers it, a side branch forgets, so limbs stay slimmer than what they stand on
    if (deep) for (const k of this.tips) if (k.node >= 0) ever[k.node] = load[k.node];
    for (let i = N.length - 1; i >= 0; i--) {                                              // a stem is as thick as what it carries, and wood remembers what it used to carry. One that lost its branch grows slim over weeks, not that moment
      const n = N[i]; if (n.born > days) continue; const young = clamp((days - n.born + 1) / 6, .15, 1); if (deep) ever[i] += n.load * young; const now = young * (deep && n.pw === undefined ? mix(1, .1, smooth(40, 280, days - n.born)) : 1); load[i] += n.load * now; lt[i] += n.lt * now; if (n.parent < 0) continue;
      const own = n.pw === undefined ? 1 : n.pw * .5, w = own * (n.died <= days ? deep ? Math.max(.5 * n.wood * (1 - smooth(0, 70, days - n.died)), n.died > this.woke ? Math.exp((n.died - days) / 20) : 0) : .55 * n.wood : 1); load[n.parent] += load[i] * w; lt[n.parent] += lt[i] * w; if (deep) ever[n.parent] += ever[i] * own * (n.died <= days ? n.wood : 1);
    }
    const hang = new Uint8Array(N.length); if (this.woke < 0) for (let i = 0; i < N.length; i++) hang[i] = N[i].fr || (N[i].parent >= 0 && hang[N[i].parent]) ? 1 : 0;      // a young plant on a runner hangs free: its stem stays slender and green
    const order = N.map((_, i) => i).filter(i => N[i].born <= days).sort((a, b) => N[a].born - N[b].born || a - b), map = new Int32Array(N.length).fill(-1), nodes = [], y0 = this.pot.soil, most = this.pot.rim * .30, R = new Float64Array(N.length); order.forEach((i, j) => map[i] = j);
    for (const i of order) {
      const n = N[i], wood = n.wood, L = deep && !n.order ? ever[i] : load[i]; let r = n.fr;
      if (!r) {
        r = Math.min(Math.max(.0011, L ** (1 / p)), .010 + .07 * wood + v0.stemR * 1.25) * (1 + .3 * wood * old * smooth(.008, .02, L ** (1 / p)));
        if (n.path < .35) r *= 1 + (.15 + .6 * wood) * Math.exp(-Math.max(0, n.y - y0) / (.03 + r * 1.2)); r = Math.min(r, deep && this.tips[n.sh]?.main ? most * .62 : most); if (hang[i]) r = .0125 * (1 - Math.exp(-r / .0125));
        if (deep && n.parent >= 0 && N[n.parent].sh >= 0 && !N[n.parent].fr) r = Math.min(r, Math.max(.75 * v0.stemR, R[n.parent] * (N[n.parent].sh === n.sh ? 1 : this.tips[n.sh]?.twin ? .9 : .62)));      // but never thinner than a young stem, however many shoots it stands on
        if (deep && !n.order && n.sh >= 0) r = Math.min(r, .0045 + .6 * v0.stemR + .15 * Math.max(0, this.tips[n.sh].path - n.path)); if (n.r0) r = n.r0 + Math.max(0, r - n.r1);
      }
      R[i] = r; const mean = load[i] > 0 ? lt[i] / load[i] : n.born, thin = n.fr || n.pw !== undefined;
      const o = { u: i, parent: n.parent < 0 ? -1 : map[n.parent], x: n.x, y: n.y, z: n.z, born: n.born, r, slow: Math.max(5, (mean - n.born) * 1.1 + 5), wood: thin ? 0 : (hang[i] ? .2 : v0.inter < .008 && !v0.stilt ? .25 : 1) * Math.max(wood * smooth(9, 60, days - n.born) * smooth(.004, .009, r + wood * .0025), .6 * smooth(.009, .02, r) * smooth(70, 170, days - n.born)), pig: n.pig, order: n.order, ext: n.ext, path: n.path, gi: n.gi, sh: n.sh };
      if (n.died !== undefined) o.died = n.died; if (n.roll) { o.roll = n.roll; o.ax = n.ax; o.rd = n.rd; } if (n.fr) o.fr = 1; if (n.sink) { o.sink = n.sink; o.tuck = n.tuck; } nodes.push(o);
    }
    const organs = this.organs.filter(o => o.born <= days).sort((a, b) => a.born - b.born || a.i - b.i); for (const o of organs) o.at = map[o.node];
    return { seed: this.seed, age: days, nodes, organs, genomes: this.genomes.filter(g => g.born <= days), traits: traitsOf(this.g0), pot: this.pot, foot: this.woke < 0 ? 7 : this.woke < Infinity ? this.nodes.filter(n => n.born <= this.woke - 1).length : undefined, stats: { tips: this.tips.filter(k => k.alive).length, offsets: this.suckers, living: this.nLive } };
  }
}
/** Grow a plant to a given day. env is what garden.js envOf() gives: { genome, events, at(day) }. */
export function grow(seed, days, env = {}) { return new Sim(seed, env).run(days).output(days); }

// ---------------------------------------------------------------- pose: where every joint is at time t
// Pure function of (record, t). Stems lengthen over `ext` days, croziers unroll by `roll` over `rd` days.
// what a flower stalk may do to reach free air: [length, turn], the least trouble first
const LEANS = [[1, .45], [1, -.45], [1.5, 0], [1, .9], [1, -.9], [1.5, .45], [1.5, -.45], [1, 1.4], [1, -1.4], [1.8, 0], [1.5, .9], [1.5, -.9], [1.8, .9], [1.8, -.9]];
// and where the pot is in its way, [length, turn, rise]
const RISES = [[1, 0, .35], [1, .45, .35], [1, -.45, .35], [1.3, 0, .6], [1.3, .7, .5], [1.3, -.7, .5], [1, 0, 1], [1, 0, 1.9], [1, 0, 2.8], [1.6, 0, .9], [1.6, .9, .8], [1.6, -.9, .8], [2.2, 0, 1.1], [2.2, 1.2, .9], [2.2, -1.2, .9], [2.2, 2.2, 1], [2.2, -2.2, 1], [3, 0, 1.3]];
/** How many places of a blade (room.js) lie in the room of a flower of radius R that looks along A: among its petals, or close before its face. */
function within(b, at, A, R) {
  const m = .6 * R; if ((b.C[0] - at[0] - m * A[0]) ** 2 + (b.C[1] - at[1] - m * A[1]) ** 2 + (b.C[2] - at[2] - m * A[2]) ** 2 > (b.R + 1.03 * R) ** 2) return 0; let n = 0;      // the room of a flower fits in this ball
  for (let i = 0; i < b.P.length; i += 3) { const x = b.P[i] - at[0], y = b.P[i + 1] - at[1], z = b.P[i + 2] - at[2], a = x * A[0] + y * A[1] + z * A[2]; if (a > -.06 * R && a < 1.3 * R && Math.sqrt(Math.max(0, x * x + y * y + z * z - a * a)) < R * (a < .45 * R ? .78 : .55)) n++; } return n;
}
const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
export const growth = (t, born, days) => { const x = clamp((t - born) / days); return 1 - (1 - x) ** 2.2 * (1 + 1.2 * x); };
export function pose(plant, t = plant.age) {
  const N = plant.nodes, n = N.length, P = new Float32Array(n * 3), Q = new Float32Array(n * 9), r = new Float32Array(n), on = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = N[i], pi = a.parent, i3 = i * 3, i9 = i * 9; on[i] = a.born > t || a.died <= t || (pi >= 0 && !on[pi]) ? 0 : 1; const e = Math.max(.02, growth(t, a.born, a.ext)) * (a.sink ? 1 - a.tuck * ease((t - a.sink) / 26) : 1);
    if (pi < 0) { P[i3] = a.x; P[i3 + 1] = a.y; P[i3 + 2] = a.z; Q[i9] = Q[i9 + 4] = Q[i9 + 8] = 1; }
    else {
      const b = N[pi], p3 = pi * 3, p9 = pi * 9, dx = (a.x - b.x) * e, dy = (a.y - b.y) * e, dz = (a.z - b.z) * e;
      if (a.roll) {
        const [x, y, z] = a.ax, th = a.roll * (1 - ease((t - a.born) / a.rd)), c = Math.cos(th), s = Math.sin(th), w = 1 - c, m = [x * x * w + c, x * y * w - z * s, x * z * w + y * s, y * x * w + z * s, y * y * w + c, y * z * w - x * s, z * x * w - y * s, z * y * w + x * s, z * z * w + c];
        for (let u = 0; u < 3; u++) for (let v = 0; v < 3; v++) Q[i9 + u * 3 + v] = Q[p9 + u * 3] * m[v] + Q[p9 + u * 3 + 1] * m[3 + v] + Q[p9 + u * 3 + 2] * m[6 + v];
      } else for (let u = 0; u < 9; u++) Q[i9 + u] = Q[p9 + u];
      for (let u = 0; u < 3; u++) P[i3 + u] = P[p3 + u] + Q[i9 + u * 3] * dx + Q[i9 + u * 3 + 1] * dy + Q[i9 + u * 3 + 2] * dz;
    }
    const sl = a.slow || 8, thickened = (1 - Math.exp(-(t - a.born + 1.2) / sl)) / (1 - Math.exp(-(Math.max(t, plant.age) - a.born + 1.2) / sl));
    const eR = growth(t, a.born, a.ext); r[i] = a.r * (a.fr ? mix(.55, 1, eR) : clamp(thickened) * mix(.45, 1, eR) * (a.died ? mix(.25, 1, clamp((a.died - t) / 10)) : 1)) * (a.roll ? 1 + 1.6 * (1 - ease((t - a.born) / a.rd)) : 1);
  }
  return { P, Q, r, on };
}
export { quat, qmul, seedGenome, hash, rng };
