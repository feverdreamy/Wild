// Gene space. Every plant is one point in it. There are no plant types here: the tables below are only places where seeds
// tend to land, and a seed always lands somewhere between two or three of them.
import { FORMS, CHEM, mixForm } from './forms.js';

export function hash(...a) {
  let h = 2166136261 >>> 0;
  for (const s of a) {
    const t = String(s) + '|';
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995);
  }
  return (h ^ (h >>> 15)) >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.n = () => { let s = 0; for (let i = 0; i < 6; i++) s += f(); return (s - 3) * 1.414; };      // nearly a bell curve, sd 1, never extreme
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.pick = arr => arr[Math.min(arr.length - 1, Math.floor(f() * arr.length))];
  f.weigh = (arr, w) => { let t = 0; for (const x of arr) t += w(x); let r = f() * t; for (const x of arr) { r -= w(x); if (r <= 0) return x; } return arr[arr.length - 1]; };
  return f;
}
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// gene: [default, how much seeds differ, lowest, highest, 'l' ratio-like or 'n' plain, group]
// Groups: H habit, L leaf, C compound leaf, K leaf colour, I when and how it flowers, S stammer, M temper, E ears
export const GENES = {
  // how a tip moves
  whorl: [1, 0, 1, 4, 'n', 'H'], inter: [.03, .12, .0006, .12, 'l', 'H'], plasto: [1.6, .1, .5, 9, 'l', 'H'],
  keep: [40, .12, 3, 400, 'l', 'H'], juv: [.25, .04, .1, .9, 'n', 'H'], nJ: [16, .15, 3, 80, 'l', 'H'], hyp: [.05, .15, .01, .3, 'l', 'H'],
  upright: [.8, .06, -1, 1, 'n', 'H'], wander: [.15, .06, 0, 1, 'n', 'H'], gnarl: [.15, .08, 0, 1, 'n', 'H'], plagio: [.3, .08, 0, 1, 'n', 'H'],
  dom: [.8, .06, 0, 1, 'n', 'H'], domLen: [8, .15, 1, 40, 'l', 'H'], branch: [.3, .06, 0, 1, 'n', 'H'], brAng: [.8, .1, .2, 1.5, 'n', 'H'],
  brScale: [.8, .05, .35, 1, 'n', 'H'], clear: [.12, .04, 0, .5, 'n', 'H'], maxTips: [8, .15, 1, 130, 'l', 'H'],
  sucker: [1, .5, 0, 9, 'n', 'H'], stolon: [.06, .15, .015, .28, 'l', 'H'], Lmax: [.9, .1, .2, 2.4, 'l', 'H'],
  wood: [.1, .06, 0, 1, 'n', 'H'], stemR: [.008, .1, .0025, .05, 'l', 'H'], pipe: [2.4, .08, 1.9, 3, 'n', 'H'], lean: [.15, .1, 0, .8, 'n', 'H'], seek: [.3, .1, 0, 1, 'n', 'H'],
  weep: [0, .02, 0, 1, 'n', 'H'], fall: [0, 0, 0, 1, 'n', 'H'], limb: [.24, .06, 0, .6, 'n', 'H'], flush: [.16, .07, 0, .5, 'n', 'H'], stilt: [0, 0, 0, 1, 'n', 'H'],
  // the leaf
  len: [.2, .12, .02, 1, 'l', 'L'], ratio: [.4, .12, .025, 1.5, 'l', 'L'], widest: [.45, .05, .02, .9, 'n', 'L'], tip: [.35, .1, -.9, 1, 'n', 'L'],
  base: [.2, .08, 0, 1, 'n', 'L'], stalk: [.05, .03, 0, .75, 'n', 'L'], curl: [-.2, .12, -2.6, 1.6, 'n', 'L'], cup: [.3, .1, -.6, 1.5, 'n', 'L'],
  twist: [0, .08, -1.5, 1.5, 'n', 'L'], ruffle: [.06, .06, 0, 1, 'n', 'L'], lobes: [0, .4, 0, 26, 'n', 'L'], lobeD: [0, .03, 0, .9, 'n', 'L'],
  teeth: [0, .05, 0, 1, 'n', 'L'], thick: [.15, .06, .02, 1, 'n', 'L'], open: [1, .07, .15, 1.65, 'n', 'L'], closed: [.9, .05, .1, 2.2, 'n', 'L'],
  sag: [.25, .06, 0, .9, 'n', 'L'], ldays: [14, .12, 4, 80, 'l', 'L'], photo: [.35, .08, 0, .9, 'n', 'L'], vary: [.05, .015, .01, .16, 'n', 'L'],
  // a leaf can stammer into leaflets
  comp: [0, .05, 0, 1, 'n', 'C'], pairs: [9, .15, 2, 26, 'l', 'C'], frLen: [.55, .1, .12, 1, 'l', 'C'], pinL: [.28, .1, .08, .6, 'l', 'C'],
  frWide: [.4, .06, .1, .85, 'n', 'C'], arch: [.9, .12, 0, 2.4, 'n', 'C'], palm: [.05, .05, 0, 1, 'n', 'C'], frStalk: [.2, .05, .05, .6, 'n', 'C'],
  roll: [1.4, .15, 0, 2.6, 'n', 'C'], pinT: [.9, .1, .3, 1.5, 'n', 'C'],
  // leaf pigment and skin. The e.. genes say where pigment gathers: edge, vein, tip, base. Below zero that place goes pale instead
  chl: [1, .1, .1, 1.8, 'n', 'K'], car: [.15, .08, 0, 1.6, 'n', 'K'], ant: [.08, .06, 0, 2.2, 'n', 'K'], bet: [0, .02, 0, 1.4, 'n', 'K'], acid: [.35, .12, 0, 1, 'n', 'K'],
  trans: [.45, .06, 0, 1, 'n', 'K'], gloss: [.4, .08, 0, 1, 'n', 'K'], bloom: [.15, .08, 0, 1, 'n', 'K'],
  eEdge: [.2, .15, -1, 1, 'n', 'K'], eVein: [.15, .12, -1, 1, 'n', 'K'], eTip: [.2, .15, -1, 1, 'n', 'K'], eBase: [.1, .1, -1, 1, 'n', 'K'],
  spots: [0, .012, 0, 1, 'n', 'K'], stripes: [0, .02, 0, 1, 'n', 'K'], sector: [0, .02, 0, 1, 'n', 'K'], hairs: [.08, .06, 0, 1, 'n', 'K'],
  irid: [0, .02, 0, 1, 'n', 'K'], par: [.1, .06, 0, 1, 'n', 'K'], stemAnt: [.25, .15, 0, 1.4, 'n', 'K'],
  // when and where it flowers
  fday: [45, .12, 18, 900, 'l', 'I'], ripe: [14, .15, 4, 80, 'l', 'I'], rest: [28, .15, 8, 140, 'l', 'I'], terminal: [.2, .1, 0, 1, 'n', 'I'],
  scape: [.2, .12, .005, .95, 'l', 'I'], infN: [6, .15, 1, 60, 'l', 'I'], infInter: [.02, .12, .0004, .07, 'l', 'I'], ped: [.05, .12, .004, .3, 'l', 'I'],
  infAng: [.9, .08, .1, 1.7, 'n', 'I'], taper: [.4, .08, 0, 1, 'n', 'I'], infBr: [.05, .05, 0, 1, 'n', 'I'], infBow: [.25, .1, 0, 1.4, 'n', 'I'],
  bract: [.4, .1, 0, 1, 'n', 'I'], bractF: [.25, .1, 0, 1, 'n', 'I'], flR: [.1, .1, .03, .2, 'l', 'I'],
  stammer: [.06, .05, 0, 1, 'n', 'S'],
  // temper
  moody: [.5, .12, 0, 1, 'n', 'M'], restless: [.5, .12, 0, 1, 'n', 'M'], vigour: [1, .1, .5, 2, 'l', 'M'],
  // ears: where on the scale it listens, how keenly, how long sound takes to climb it, and what it does about it
  eLow: [.25, .1, 0, 1, 'n', 'E'], eKeen: [.8, .12, .25, 1.5, 'n', 'E'], eShift: [0, .1, -.4, .4, 'n', 'E'], eLag: [.55, .15, .15, 1.3, 'l', 'E'],
  sway: [.6, .1, 0, 1.6, 'n', 'E'], quiver: [.5, .1, 0, 1.6, 'n', 'E'], breathe: [.3, .1, 0, 1.6, 'n', 'E'], dance: [.2, .1, 0, 1.6, 'n', 'E'],
  glow: [.2, .07, .05, 1, 'n', 'E'], blush: [.35, .12, 0, 1.4, 'n', 'E'], shimmer: [.05, .05, 0, 1, 'n', 'E'],
};
export const NAMES = Object.keys(GENES);

// Places habits gather. d: turning angles it likes, s: leaf colours, f: flowers, R: how large the flowers are
export const HABITS = {
  rosette: { w: 1.25, d: { gold: 6, off: 2, a99: .6 }, s: { glauc: 3, flame: 2, coral: 2.6, mint: 1.6, black: 1.2, dusk: 1.6, sage: 1 }, f: { bell: 3, star: 3, waterlily: 1.4, fuchsia: .6 }, R: [.048, .07],
    inter: .0012, plasto: 1.25, keep: 58, juv: .3, nJ: 22, hyp: .016, upright: .9, wander: .04, gnarl: .02, plagio: 0, dom: .985, domLen: 40, branch: .1, brAng: .9, brScale: .62, maxTips: 7, sucker: 4.2, stolon: .19, Lmax: 1, wood: .3, stemR: .017, lean: .06, seek: 0,
    len: .30, ratio: .47, widest: .7, tip: .42, base: .35, stalk: 0, curl: .34, cup: .55, thick: .72, open: 1.16, closed: 1.06, sag: .34, ldays: 46, photo: .06, vary: .025,
    fday: 56, ripe: 36, rest: 44, terminal: .05, scape: .40, infN: 13, infInter: .022, ped: .035, infAng: .9, taper: .35, infBr: .06, infBow: .8, bract: .7, bractF: .3 },
  aloe: { w: .95, d: { arm5: 6, arm3: 1.5, off: 1 }, s: { glauc: 2.4, deep: 1.6, mint: 1.6, flame: 1.2, dusk: 1.2, black: 1 }, f: { bell: 5, star: 1.5, trumpet: 1 }, R: [.045, .062],
    inter: .0011, plasto: 1.45, keep: 62, juv: .3, nJ: 24, hyp: .016, upright: .9, wander: .02, gnarl: 0, plagio: 0, dom: .99, domLen: 40, branch: .05, brScale: .6, maxTips: 4, sucker: 2, stolon: .2, Lmax: 1, wood: .2, stemR: .02, lean: .06, seek: 0,
    len: .40, ratio: .3, widest: .08, tip: .82, base: .9, stalk: 0, curl: .42, cup: .5, thick: .85, teeth: .62, open: 1.15, closed: 1.02, sag: .34, ldays: 50, photo: .04, vary: .02,
    fday: 66, ripe: 42, rest: 54, terminal: .03, scape: .50, infN: 26, infInter: .011, ped: .03, infAng: 1.2, taper: .5, infBr: .05, infBow: .15, bract: .5, bractF: .3 },
  column: { w: .7, d: { cross: 6, gold: 1.6, tri: 2 }, s: { mint: 2, glauc: 2.4, flame: 2, coral: 2, dusk: 1.4, deep: 1 }, f: { star: 3, waterlily: 3, daisy: 1, cherry: .6 }, R: [.05, .085],
    whorl: 2, inter: .0165, plasto: 2.5, keep: 220, juv: .5, nJ: 9, hyp: .02, upright: .95, wander: .1, gnarl: .08, plagio: 0, dom: .84, domLen: 12, branch: .2, brAng: .6, brScale: .8, clear: 0, maxTips: 13, sucker: 4, stolon: .13, Lmax: .68, wood: .1, stemR: .010, lean: .14, seek: 0,
    len: .108, ratio: .92, widest: .42, tip: .38, base: .95, stalk: 0, curl: .55, cup: .55, thick: .8, open: .98, closed: .75, sag: .06, ldays: 22, photo: .02, vary: .05, moody: .85,
    fday: 52, ripe: 14, rest: 46, terminal: .4, scape: .03, infN: 9, infInter: .0008, ped: .035, infAng: 1.15, taper: .1, infBr: .1, bract: .3 },
  tree: { w: 1.55, d: { gold: 4, two: 2, off: 1 }, s: { deep: 2.6, lime: 2, wine: 1.8, bronze: 1.8, citron: 1, sage: .7 }, f: { cherry: 5, doubleCherry: 3, camellia: 1.2, hellebore: 1, star: .8, fuchsia: 1, anemone: .8, rose: 1, lotus: .6 }, R: [.045, .066],
    inter: .028, plasto: 1.5, keep: 17, juv: .5, nJ: 8, hyp: .05, upright: .55, wander: .42, gnarl: .75, plagio: .75, dom: .62, domLen: 3.5, branch: .75, brAng: .95, brScale: .8, clear: .17, maxTips: 110, sucker: .2, stolon: .03, Lmax: 1.05, wood: 1, stemR: .0052, pipe: 2.15, lean: .5, seek: .5,
    len: .1, ratio: .52, widest: .5, tip: .55, base: .2, stalk: .14, curl: -.35, cup: .35, thick: .08, open: .95, closed: .8, sag: .3, ldays: 10, photo: .6, vary: .08, teeth: .12,
    fday: 42, ripe: 8, rest: 42, terminal: 0, scape: .01, infN: 2, infInter: .004, ped: .03, infAng: .8, taper: 0, bract: .1 },
  spike: { w: 1.05, d: { gold: 5, cross: 2, off: 1 }, s: { deep: 2.4, lime: 2, wine: 1.6, sage: 1, bronze: 1, silver: 1.4, jewel: 1 }, f: { bell: 3, trumpet: 2, star: 1.6, columbine: 1.6, doubleCherry: 1, pink: 1.4, iris: .8, passion: .8, fuchsia: 1 }, R: [.055, .085],
    inter: .047, plasto: 2.5, keep: 26, juv: .4, nJ: 6, hyp: .03, upright: .95, wander: .12, gnarl: .08, plagio: 0, dom: .9, domLen: 12, branch: .3, brAng: .6, brScale: .7, clear: .04, maxTips: 9, sucker: 3.6, stolon: .07, Lmax: .62, wood: .06, stemR: .0085, lean: .28, seek: .3,
    len: .23, ratio: .34, widest: .42, tip: .72, base: .25, stalk: .08, curl: -.5, cup: .4, thick: .09, open: .8, closed: .7, sag: .26, ldays: 13, photo: .3, vary: .05, ruffle: .12, teeth: .15,
    fday: 40, ripe: 9, rest: 32, terminal: .95, scape: .07, infN: 20, infInter: .0145, ped: .02, infAng: 1.15, taper: .6, infBr: .03, infBow: .2, bract: .8, bractF: .2 },
  leafy: { w: 1.1, d: { gold: 5, off: 1.4, two: .5 }, s: { deep: 3, lime: 1.6, jewel: 1.6, wine: 1.6, bronze: 1.4, silver: 1 }, f: { rose: 2.4, camellia: 2, cactusDahlia: 2, clematis: 1.8, passion: 2, lotus: 1.4, daisy: 1.2, cone: 1.2, lily: 1.4, waterlily: 1, protea: 1, poppy: 1 }, R: [.098, .135],
    inter: .036, plasto: 2.2, keep: 24, juv: .4, nJ: 6, hyp: .03, upright: .9, wander: .2, gnarl: .15, plagio: .15, dom: .74, domLen: 6, branch: .45, brAng: .65, brScale: .82, clear: .05, maxTips: 11, sucker: 2.6, stolon: .06, Lmax: .62, wood: .2, stemR: .0075, lean: .22, seek: .5,
    len: .19, ratio: .52, widest: .42, tip: .62, base: .35, stalk: .12, curl: -.45, cup: .4, thick: .07, open: .95, closed: .8, sag: .32, ldays: 12, photo: .4, vary: .07, ruffle: .14, teeth: .3,
    fday: 40, ripe: 10, rest: 30, terminal: .85, scape: .05, infN: 1.4, infInter: .02, ped: .09, infAng: .6, taper: .1, infBr: .02, infBow: .2, bract: .4, bractF: .3 },
  umbel: { w: .9, d: { gold: 4, two: 1, off: 1 }, s: { deep: 3, glauc: 2, lime: 1.4, jewel: .8, mint: .8 }, f: { lily: 3, trumpet: 2, bell: 1.6, star: 3, cherry: 1, iris: 1.6, anemone: 1, pink: 1.4 }, R: [.06, .1],
    inter: .002, plasto: 3.2, keep: 17, juv: .35, nJ: 7, hyp: .012, upright: .85, wander: .06, gnarl: 0, plagio: 0, dom: .95, domLen: 30, branch: .1, brAng: .5, brScale: .85, maxTips: 6, sucker: 3, stolon: .085, Lmax: .9, wood: .05, stemR: .011, lean: .15, seek: .5,
    len: .5, ratio: .085, widest: .4, tip: .7, base: .5, stalk: 0, curl: -1.25, cup: .55, thick: .14, open: .42, closed: .35, sag: .35, ldays: 22, photo: .05, vary: .09, par: .85,
    fday: 40, ripe: 7, rest: 32, terminal: .05, scape: .52, infN: 13, infInter: .0005, ped: .12, infAng: 1.35, taper: .1, infBr: .05, infBow: .4, bract: .1 },
  fern: { w: .95, d: { gold: 5, off: 1 }, s: { lime: 3, deep: 3, bronze: 2, silver: 1.4, jewel: 1 }, f: { bell: 1, star: 1 }, R: [.05, .07],
    inter: .003, plasto: 4.1, keep: 19, juv: .45, nJ: 5, hyp: .02, upright: .85, wander: .06, gnarl: .02, plagio: 0, dom: .97, domLen: 30, branch: .08, brAng: .6, brScale: .75, maxTips: 4, sucker: 1.2, stolon: .1, Lmax: .9, wood: .5, stemR: .011, lean: .12, seek: .5,
    len: .16, ratio: .34, widest: .3, tip: .6, base: .5, stalk: .02, curl: -.35, cup: .2, thick: .05, open: .4, closed: .4, sag: .25, ldays: 24, photo: .1, vary: .1, lobes: 9, lobeD: .45,
    comp: .95, pairs: 19, frLen: .72, pinL: .2, frWide: .4, arch: 1.5, palm: 0, frStalk: .17, roll: 2, pinT: 1.35, fday: 800, bract: 0 },
  clump: { w: 1.0, d: { gold: 5, off: 1 }, s: { deep: 2.6, lime: 1.6, glauc: 1.4, bronze: 1.4, silver: 1, wine: 1 }, f: { hellebore: 3, anemone: 2.4, columbine: 3, poppy: 2.4, daisy: 1.4, iris: .8, clematis: 1, lotus: .8, pink: .8 }, R: [.098, .14],
    inter: .003, plasto: 3.6, keep: 15, juv: .4, nJ: 5, hyp: .02, upright: .85, wander: .06, gnarl: .02, plagio: 0, dom: .95, domLen: 26, branch: .1, brAng: .6, brScale: .8, maxTips: 6, sucker: 2.4, stolon: .08, Lmax: .9, wood: .15, stemR: .01, lean: .12, seek: .7,
    len: .16, ratio: .6, widest: .55, tip: .3, base: .4, stalk: .04, curl: -.25, cup: .25, thick: .05, open: .5, closed: .5, sag: .3, ldays: 16, photo: .15, vary: .1, ruffle: .16, lobes: 3, lobeD: .3, teeth: .3,
    comp: .8, pairs: 2.4, frLen: .42, pinL: .4, frWide: .5, arch: .7, palm: .85, frStalk: .55, roll: 1, pinT: 1.1,
    fday: 38, ripe: 8, rest: 24, terminal: 0, scape: .42, infN: 1.6, infInter: .05, ped: .1, infAng: .6, taper: .1, infBow: .35, bract: .5, bractF: .2 },
  trail: { w: 1, d: { gold: 3, two: 3, cross: 2 }, s: { glauc: 2, dusk: 1.6, wine: 1.6, mint: 1.8, lime: 1.6, coral: 1.6, flame: 1 }, f: { star: 3, bell: 2, fuchsia: 3, passion: 1.2, clematis: 1.4, cherry: 1 }, R: [.045, .08],
    inter: .031, plasto: 1.55, keep: 80, juv: .55, nJ: 7, hyp: .015, upright: -.8, wander: .3, gnarl: .12, plagio: 0, dom: .8, domLen: 10, branch: .3, brAng: .8, brScale: .9, clear: 0, maxTips: 14, sucker: 6, stolon: .13, Lmax: 1.05, wood: .04, stemR: .0042, lean: .1, seek: .3,
    len: .085, ratio: .62, widest: .36, tip: .5, base: .55, stalk: .1, curl: -.2, cup: .45, thick: .42, open: 1.05, closed: .7, sag: .1, ldays: 12, photo: .5, vary: .06,
    fday: 44, ripe: 12, rest: 32, terminal: .1, scape: .02, infN: 4, infInter: .001, ped: .05, infAng: 1, taper: .1, bract: .1 },
  roman: { w: .62, d: { gold: 1 }, s: { lime: 3, glauc: 2, wine: 1.4, citron: 1.6, dusk: 1 }, f: { cherry: 2, star: 1, rose: 1 }, R: [.06, .08],
    inter: .0032, plasto: 2.1, keep: 22, juv: .3, nJ: 9, hyp: .022, upright: 1, wander: .04, gnarl: 0, plagio: 0, dom: .98, domLen: 30, branch: .05, brScale: .65, maxTips: 4, sucker: 1.2, stolon: .17, Lmax: .9, wood: .2, stemR: .018, lean: .06, seek: .2,
    len: .33, ratio: .5, widest: .55, tip: .25, base: .3, stalk: .14, curl: -.35, cup: .45, thick: .14, open: 1, closed: .8, sag: .32, ldays: 26, photo: .05, vary: .05, ruffle: .34,
    fday: 36, ripe: 13, rest: 80, terminal: .8, scape: .03, infN: 24, infInter: .004, ped: .02, infAng: 1.1, taper: .85, stammer: .88, bract: 0 },
  petiole: { w: 1.1, d: { gold: 4, a99: 1, off: 1 }, s: { painted: 5, jewel: 4, silver: 3, rosy: 2, wine: 1.4, black: 1 }, f: { iris: 1.4, lotus: 1.4, lily: 1, hellebore: 1, columbine: 1, clematis: .8 }, R: [.075, .115],
    inter: .0035, plasto: 4.2, keep: 15, juv: .35, nJ: 6, hyp: .012, upright: .8, wander: .08, gnarl: .02, plagio: 0, dom: .95, domLen: 26, branch: .12, brAng: .6, brScale: .85, maxTips: 6, sucker: 2, stolon: .09, Lmax: .9, wood: .12, stemR: .01, lean: .12, seek: .9,
    len: .52, ratio: .56, widest: .3, tip: .5, base: .95, stalk: .56, curl: -1.0, cup: .22, thick: .06, open: .42, closed: .34, sag: .3, ldays: 18, photo: .08, vary: .1, ruffle: .12,
    fday: 48, ripe: 8, rest: 32, terminal: 0, scape: .46, infN: 2.4, infInter: .04, ped: .05, infAng: .7, taper: .3, infBow: .5, bract: .3 },
  fan: { w: .7, d: { two: 6 }, s: { glauc: 2.4, mint: 2, coral: 1.6, deep: 1, flame: 1.4 }, f: { iris: 3, lily: 2.4, trumpet: 1.6, star: 1.4, bell: 1.4, protea: 1 }, R: [.075, .11],
    inter: .0045, plasto: 2.5, keep: 19, juv: .3, nJ: 9, hyp: .04, upright: .9, wander: .05, gnarl: .1, plagio: 0, dom: .9, domLen: 16, branch: .3, brAng: .75, brScale: .85, clear: .05, maxTips: 7, sucker: 1.8, stolon: .12, Lmax: .9, wood: .55, stemR: .016, lean: .14, seek: 0,
    len: .42, ratio: .13, widest: .3, tip: .45, base: .8, stalk: 0, curl: -.28, cup: .3, thick: .42, open: 1.15, closed: 1.1, sag: .22, ldays: 34, photo: 0, vary: .05, par: .7,
    fday: 48, ripe: 11, rest: 36, terminal: .05, scape: .46, infN: 7, infInter: .03, ped: .035, infAng: .9, taper: .3, infBow: .4, bract: .5 },
  fountain: { w: .8, d: { gold: 4, off: 2 }, s: { silver: 2, glauc: 2, mint: 1.4, wine: 1.6, bronze: 1, sage: 2 }, f: { protea: 3, star: 1.6, bell: 2, iris: 1, waterlily: 1.2 }, R: [.06, .1],
    inter: .0016, plasto: 1.5, keep: 60, juv: .3, nJ: 20, hyp: .016, upright: .9, wander: .03, gnarl: 0, plagio: 0, dom: .97, domLen: 30, branch: .1, brScale: .6, maxTips: 5, sucker: 2.2, stolon: .17, Lmax: 1, wood: .3, stemR: .014, lean: .1, seek: .1,
    len: .52, ratio: .085, widest: .06, tip: .98, base: .85, stalk: 0, curl: -1.7, cup: .75, thick: .24, twist: .3, open: .7, closed: .62, sag: .5, ldays: 40, photo: .02, vary: .07, par: .75,
    fday: 52, ripe: 34, rest: 46, terminal: .15, scape: .34, infN: 7, infInter: .024, ped: .02, infAng: .7, taper: .5, bract: 1, bractF: .7 },
};

// Places leaf colour gathers, with the petal colours that sing against it
export const SKINS = {
  deep: { chl: 1.25, car: .1, ant: .05, gloss: .62, bloom: .04, eVein: .05, trans: .42, stemAnt: .35 },
  lime: { chl: .70, car: .34, ant: .03, gloss: .4, bloom: .06, trans: .72, stemAnt: .15, eEdge: .1 },
  citron: { chl: .42, car: .55, ant: .06, acid: .1, gloss: .45, bloom: .05, trans: .8, eEdge: .35, eVein: 0, stemAnt: .5 },
  glauc: { chl: .85, car: .04, ant: .2, acid: .6, gloss: .2, bloom: .85, eTip: .8, eEdge: .55, trans: .3, stemAnt: .3 },
  mint: { chl: .52, car: .06, ant: .34, acid: .16, gloss: .3, bloom: .5, eEdge: .95, eTip: .5, eVein: 0, trans: .55, stemAnt: .5 },
  sage: { chl: .72, car: .16, ant: .08, acid: .4, gloss: .12, bloom: .55, hairs: .6, eEdge: .3, trans: .35, stemAnt: .25 },
  coral: { chl: .5, car: .36, ant: .62, acid: .06, gloss: .35, bloom: .4, eEdge: .85, eTip: .8, trans: .45, stemAnt: .7 },
  flame: { chl: .62, car: .6, ant: .8, acid: .03, gloss: .42, bloom: .25, eEdge: .5, eTip: .98, eBase: 0, trans: .5, stemAnt: .8 },
  dusk: { chl: .6, car: .02, ant: .78, acid: .5, gloss: .22, bloom: .72, eEdge: .4, eTip: .45, trans: .35, stemAnt: .8 },
  wine: { chl: .5, car: .1, ant: 1.05, acid: .22, gloss: .62, bloom: .08, eVein: .1, eEdge: .1, eTip: 0, eBase: 0, trans: .6, stemAnt: 1 },
  black: { chl: .95, car: .12, ant: 1.9, acid: .3, gloss: .6, bloom: .16, eVein: 0, eEdge: .1, eTip: 0, eBase: 0, trans: .3, stemAnt: 1.2 },
  bronze: { chl: .68, car: .5, ant: .45, acid: .06, gloss: .52, bloom: .05, eTip: .6, eEdge: .4, trans: .52, stemAnt: .8 },
  jewel: { chl: 1.35, car: .08, ant: .06, gloss: .68, bloom: .04, eVein: -.85, eEdge: 0, eTip: 0, trans: .5, stemAnt: .4 },
  silver: { chl: 1.0, car: .05, ant: .12, acid: .5, gloss: .45, bloom: .2, eVein: .1, eEdge: 0, eTip: 0, spots: .4, sector: .15, trans: .45, stemAnt: .6, irid: .12 },
  rosy: { chl: .72, car: .04, ant: .62, acid: .2, gloss: .42, bloom: .06, eVein: .2, eBase: .2, eEdge: .3, sector: .75, trans: .7, stemAnt: 1 },
  painted: { chl: 1.0, car: .06, ant: .6, acid: .18, gloss: .45, bloom: .05, eVein: .8, eBase: .3, eEdge: .5, sector: .25, spots: .16, trans: .6, stemAnt: .8 },
};

// What a plant does when it hears something
export const EARS = {
  swayer: { w: 1.5, sway: 1.1, quiver: .35, breathe: .2, dance: .1, eLow: .15, eLag: .7 },
  shiverer: { w: 1.4, sway: .3, quiver: 1.15, breathe: .1, dance: .25, eShift: .12, eLag: .4 },
  breather: { w: 1.2, sway: .35, quiver: .2, breathe: 1.15, dance: .05, eShift: -.12, eLag: .85 },
  dancer: { w: 1, sway: .75, quiver: .4, breathe: .3, dance: 1.1, eLag: .55 },
  blusher: { w: 1, sway: .35, quiver: .3, breathe: .35, dance: .1, blush: 1.15 },
  lantern: { w: .7, sway: .3, quiver: .25, breathe: .4, dance: 0, glow: .9, blush: .3 },
};

// How a woody plant carries itself. Bonsai growers have names for these because wind, snow and cliffs keep making them.
export const STYLES = {
  informal: { w: 2.2 },
  slant: { w: 1.1, lean: .95, upright: .42, plagio: .8, clear: .24 },
  cascade: { w: .9, fall: 1, lean: .8, clear: .3, plagio: .7, Lmax: 1.0, weep: .3, maxTips: 80 },
  parasol: { w: 1, clear: .44, plagio: .95, dom: .45, brAng: 1.2, Lmax: 1.1, limb: .16, upright: .8 },
  weeping: { w: .9, weep: .85, clear: .36, plagio: .6, Lmax: 1.1, brAng: .85, maxTips: 80, upright: .85 },
  twin: { w: 1, sucker: 3, stolon: .055, clear: .2, brScale: .78, limb: .3, maxTips: 80 },
  literati: { w: .7, clear: .56, Lmax: 1.12, maxTips: 34, gnarl: .9, lean: .7, limb: .4, plagio: .85 },
  broom: { w: .7, clear: .2, plagio: .25, dom: .3, brAng: .62, gnarl: .4, limb: .1, upright: .9 },
};

export const ANGLES = {
  gold: R => 137.508 + (R() < .5 ? 0 : R.n() * .25), off: R => 137.508 + (R() < .5 ? -1 : 1) * R.r(.9, 3.2), a99: R => 99.502 + R.n() * .3, a151: R => 151.136 + R.n() * .4, a78: R => 77.955 + R.n() * .3,
  arm5: R => 144 + (R() < .5 ? -1 : 1) * R.r(1.6, 4.2), arm3: R => 120 + (R() < .5 ? -1 : 1) * R.r(2.5, 6), two: R => 180 + R.n() * 1.4, cross: R => 90 + (R() < .55 ? 0 : R.n() * 4), tri: R => 60 + R.n() * 3,
};

export const blendGene = (k, a, b, t) => GENES[k][4] === 'l' ? Math.exp(mix(Math.log(Math.max(a, 1e-5)), Math.log(Math.max(b, 1e-5)), t)) : mix(a, b, t);
export const val = (A, k) => A[k] === undefined ? GENES[k][0] : A[k];
export const limit = (k, x) => clamp(x, GENES[k][2], GENES[k][3]);
const jog = (k, x, R, amt = 1) => limit(k, GENES[k][4] === 'l' ? x * Math.exp(R.n() * GENES[k][1] * amt) : x + R.n() * GENES[k][1] * amt);

// ---------------------------------------------------------------- colour as the eye would see it, for judging contrast and for names
const kAnt = a => a < .5 ? [mix(.07, .4, a * 2), mix(2.1, 1.95, a * 2), mix(1.28, .48, a * 2)] : [mix(.4, 1.75, a * 2 - 1), mix(1.95, .92, a * 2 - 1), mix(.48, .1, a * 2 - 1)];
export function toneOf(pig, acid) {
  const A = kAnt(clamp(acid)), c = [1.42, .62, 2.05], y = [.015, .26, 2.3], b = [.05, 2.2, .52];
  return [0, 1, 2].map(i => .9 * Math.exp(-(pig[0] * c[i] + pig[1] * y[i] + pig[2] * A[i] + pig[3] * b[i])));
}
const lum = c => .3 * c[0] + .55 * c[1] + .15 * c[2];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + 1.2 * Math.abs(lum(a) - lum(b));
export const petalTone = p => toneOf(p.pig.map((x, i) => i > 1 ? x * (1 + .5 * Math.max(0, p.pat.vein)) + (i === 2 && p.pig[3] < .02 ? .25 * (Math.max(0, p.pat.edge) + Math.max(0, p.pat.tip)) : 0) : x), p.acid);
export const leafTone = v => toneOf([v.chl * 1.5, v.car, v.ant * 1.1, v.bet], v.acid);

// ---------------------------------------------------------------- the flower genes: a form and its chemistry
function makeForm(name, other, R, small) {
  let f = structuredCopy(FORMS[name]);
  if (other && other !== name) { const w = R.r(.08, .3), b = FORMS[other]; f.o = mixForm(f.o, b.o, w); f.i = mixForm(f.i, b.i, w); }
  const curl = R.n() * .16, wide = 1 + .16 * R.n(), tip = R.n() * .14, wid = R.n() * .05, tilt = R.n() * .07, cup = 1 + .2 * R.n(), ruf = R.r(.5, 1.7);
  for (const q of [f.o, f.i]) { q.W *= wide; q.curl += curl; q.cup *= cup; q.tip += tip; q.widest = clamp(q.widest + wid, .06, .92); q.ruffle *= ruf; q.tilt += tilt; }
  if (f.spiral) f.np = Math.round(f.np * R.r(.82, 1.2));
  else if (f.n > 4 && R() < .22) { const whorls = Math.round(f.np / f.n); f.n += R() < .5 ? 1 : 3; f.np = whorls * f.n; }
  if (!f.spiral && f.np <= 6 && !['columbine', 'pink', 'star', 'bell'].includes(name) && R() < .16) { f.np += f.n; f.i.tilt *= .82; f.i.L *= .9; }     // half double
  for (const k of ['L', 'a', 'b', 'W']) if (f.st[k]) f.st[k] *= 1 + .1 * R.n();
  if (f.st.n > 12) f.st.n = Math.round(f.st.n * R.r(.8, 1.2));
  if (R() < .1 && !f.o.teeth && f.np < 14) f.o.teeth = f.i.teeth = R.r(.25, .6);
  return small ? thinOut(f, small) : f;
}
/** Many small flowers cannot each carry ninety stamens. */
export function thinOut(f, small) {
  if (f.st.n > 12) f.st.n = Math.round(9 + (f.st.n - 9) * mix(1, .16, small)); f.st.W *= 1 + .3 * small;
  f.disc.n = Math.round(f.disc.n * mix(1, .4, small)); f.co.n = Math.round(f.co.n * mix(1, .5, small)); if (f.np > 28) f.np = Math.round(f.np * mix(1, .62, small)); return f;
}
/** What JSON would give back, without the way through text: what is no number becomes null there, and plants count on it. */
const structuredCopy = o => { if (typeof o !== 'object' || o === null) return typeof o === 'number' ? Number.isFinite(o) ? o + 0 : null : o; if (Array.isArray(o)) return o.map(x => structuredCopy(x) ?? null); const q = {}; for (const k in o) if (o[k] !== undefined) q[k] = structuredCopy(o[k]); return q; };

export function makeChem(ch, form, R) {
  const pat = {}; for (const k in ch.pat) pat[k] = ch.pat[k] * R.r(.7, 1.25);
  if (R() < .2 && ch.pig[2] + ch.pig[3] < .6) pat.vein += R.r(.2, .5);
  if (R() < .12 && !pat.spots) { const s = R.r(.35, .7); if (!(pat.stripes > .4)) pat.spots = s; }        // spots on stripes make a chequer, which belongs to the fritillary
  return { name: ch.n, pig: ch.pig.map(x => x * R.r(.75, 1.3)), acid: clamp(ch.acid + .05 * R.n()), pat, pollen: ch.pollen.slice(), stigma: ch.stigma.slice(), fil: ch.fil };
}
/** Petal colours are drawn by weight, but one that would vanish against this plant's own leaves is passed over. */
export function pickChem(form, leaf, R, not) {
  const list = CHEM.filter(c => c.n !== not && (!c.only || c.only.includes(form)));
  return R.weigh(list, c => { const d = apart(petalTone({ pig: c.pig, acid: c.acid, pat: c.pat }), leaf); return c.w * smooth(.28, .75, d) + .02; });
}

// ---------------------------------------------------------------- a seed
/** A genome: { v: {gene: value}, angle, hand, W, b (its gene network), f (flower form), p (petal chemistry), and the names of the places it came from }. */
export function seedGenome(seed) {
  const R = rng(hash('genome', seed)), v = {}, hk = Object.keys(HABITS);
  const h1 = R.weigh(hk, k => HABITS[k].w), h2 = R.weigh(hk.filter(k => k !== h1), k => HABITS[k].w), H1 = HABITS[h1], H2 = HABITS[h2];
  // most seeds sit near one place, a third stand well between two
  const t0 = R() < .34 ? R.r(.22, .46) : R() ** 1.7 * .22;
  const T = { H: clamp(t0 + R.n() * .05), L: clamp(t0 + R.n() * .16), C: clamp(t0 + R.n() * .1), I: clamp(t0 + R.n() * .16), S: t0 };
  const pickW = (tab, w1, w2, t) => R.weigh(Object.keys(tab), k => .1 + (w1[k] || 0) * (1 - t) + (w2[k] || 0) * t);
  const s1 = pickW(SKINS, H1.s, H2.s, t0), s2 = pickW(SKINS, H1.s, H2.s, t0), ts = R() ** 2 * .5;
  const e1 = R.weigh(Object.keys(EARS), k => EARS[k].w), e2 = R.weigh(Object.keys(EARS), k => k === 'lantern' ? .1 : EARS[k].w), te = R.r(0, .5);
  for (const k of NAMES) {
    const G = GENES[k], g = G[5];
    let x = g === 'K' ? blendGene(k, val(SKINS[s1], k), val(SKINS[s2], k), ts) : g === 'E' ? blendGene(k, val(EARS[e1], k), val(EARS[e2], k), te)
      : g === 'M' ? blendGene(k, val(H1, k), val(H2, k), t0) : blendGene(k, val(H1, k), val(H2, k), T[g] ?? t0);
    if (k === 'par') x = Math.max(x, blendGene(k, val(H1, k), val(H2, k), T.L));
    v[k] = jog(k, x, R);
  }
  // a leaf is whole or it is divided: half way is neither
  if (v.comp > .4) { v.comp = Math.max(v.comp, .72); v.inter = Math.min(v.inter, .03); v.keep = clamp(v.keep, 12, 26); v.thick = Math.min(v.thick, .2); } else v.comp = 0;
  if (h1 === 'petiole' || h1 === 'umbel') { v.plasto = Math.min(v.plasto, 3); v.len = Math.min(v.len, .40); v.keep = Math.max(v.keep, 18); }      // big leaves, but never so few and so large that they fold into one slab
  if (v.inter < .008 && R() < .13) v.stilt = 1;                                            // a few keep their old stem and stand up on it, like a small palm
  let style = null;
  if (v.wood > .55 && v.inter > .012) {
    style = R.weigh(Object.keys(STYLES), k => STYLES[k].w);
    for (const k in STYLES[style]) if (k !== 'w') v[k] = jog(k, STYLES[style][k], R, .7);
  }
  const dk = Object.keys(ANGLES), d0 = R.weigh(dk, k => (H1.d[k] || 0) * (1 - T.H) + (H2.d[k] || 0) * T.H + .05), dn = d0 === 'two' && v.comp > .4 ? 'gold' : d0;      // a fern in two flat rows has an empty middle
  if (dn === 'cross' || dn === 'tri') v.whorl = dn === 'tri' ? 3 : 2; else if (v.whorl > 1.5 && R() < .7) v.whorl = 1;
  if (R() < .13) v.stammer = clamp(v.stammer + R.r(.15, .5));                              // now and then a seed is born with a stammer
  const lead = t0 > .35 && R() < .4 ? H2 : H1;
  const f1 = R.weigh(Object.keys(FORMS), k => .01 + (lead.f[k] || 0)), f2 = R.weigh(Object.keys(FORMS), k => .01 + (H1.f[k] || 0) + (H2.f[k] || 0));
  v.flR = limit('flR', R.r(...lead.R) * FORMS[f1].size);
  const crowd = smooth(4, 14, v.infN) * .8 + smooth(20, 90, v.maxTips) * .8;
  const g = { v, angle: ANGLES[dn](R), hand: R() < .5 ? -1 : 1, W: [], b: [], hab: [h1, h2, +t0.toFixed(3)], skin: s1, ear: e1, divergence: dn, form: f1, style };
  g.f = makeForm(f1, R() < .35 ? f2 : null, R, clamp(crowd));
  const ch = pickChem(f1, leafTone(v), R); g.chem = ch.n; g.p = makeChem(ch, f1, R); tie(g, ch, R);
  for (let i = 0; i < 49; i++) g.W.push(R() < .55 ? R.n() * 1.35 : 0);
  for (let i = 0; i < 7; i++) { g.W[i * 8] += .75; g.b.push(R.n() * .35); }
  return g;
}
/** The same pathway colours petals, stems and young leaves, so a dark flower usually comes with dark stems. */
function tie(g, ch, R) {
  const v = g.v; v.stemAnt = clamp(v.stemAnt * .6 + ch.stemAnt * R.r(.2, .6), 0, 1.4); if (ch.stemBet) { v.bet = Math.max(v.bet, ch.stemBet * .18); v.stemAnt *= .4; }
}
export const cloneG = g => ({ ...g, v: { ...g.v }, W: g.W.slice(), b: g.b.slice(), f: structuredCopy(g.f), p: structuredCopy(g.p), ...(g.net ? { net: structuredCopy(g.net), alts: structuredCopy(g.alts), x: structuredCopy(g.x) } : null) });

// ---------------------------------------------------------------- copying mistakes
/** Small drift: happens at many buds, hard to see. */
export function drift(g, R, amt = .35) {
  const q = cloneG(g);
  for (let i = 0; i < 5; i++) { const k = R.pick(NAMES); if (GENES[k][1]) q.v[k] = jog(k, q.v[k], R, amt); }
  q.p.pig = q.p.pig.map(x => x * (1 + .05 * R.n())); q.sport = q.note = null; return q;
}
const SKIN_WORDS = { deep: 'deep green', lime: 'lime green', citron: 'lemon yellow', glauc: 'powder blue-green', mint: 'pale with pink edges', sage: 'soft and grey', coral: 'coral', flame: 'orange at the tips', dusk: 'smoky violet', wine: 'wine red', black: 'nearly black', bronze: 'bronze', jewel: 'dark with pale veins', silver: 'flecked with silver', rosy: 'splashed with pink', painted: 'painted along the veins' };
const CHEM_WORDS = { porcelain: 'white', blush: 'blush pink', inkedge: 'white with inked edges', ghosteye: 'pale with a dark eye', speckled: 'speckled', butter: 'butter yellow', butterEye: 'yellow with a dark eye', apricot: 'apricot', ember: 'ember orange', crimson: 'crimson', blackvelvet: 'nearly black', dustrose: 'dusty rose', lilac: 'lilac', violet: 'violet', sky: 'sky blue', gentian: 'deep blue', jade: 'jade green', chartreuse: 'yellow-green', bronze: 'bronze', magenta: 'magenta', shell: 'shell pink', smoke: 'smoky mauve', candy: 'striped', fritillary: 'chequered' };
const EAR_WORDS = { swayer: 'sways to low notes', shiverer: 'shivers at high notes', breather: 'opens and closes with the music', dancer: 'turns with the music', blusher: 'blushes when it hears music', lantern: 'glows when it hears music' };
export const chemWord = c => CHEM_WORDS[c] || c, skinWord = s => SKIN_WORDS[s] || s;

/** A sport: one coordinated jump to somewhere else in gene space. Rare, visible, and passed on to everything that grows from it. */
export function sport(g, R) {
  const q = cloneG(g), v = q.v, p = q.p, f = q.f;
  const pull = (tab, name, group, t) => { for (const k of NAMES) if (GENES[k][5] === group && tab[name][k] !== undefined) v[k] = limit(k, blendGene(k, v[k], tab[name][k], t)); };
  const kinds = { skin: 3, cream: 1.5, chem: 2.2, petals: 1.5, double: .8, leaf: 1.4, stammer: .55, size: .6, angle: .45, ears: .9 };
  if (g.v.fday > 300) kinds.chem = kinds.petals = kinds.double = 0;
  const kind = R.weigh(Object.keys(kinds), k => kinds[k]); let note = '';
  if (kind === 'skin') { const s = R.weigh(Object.keys(SKINS).filter(k => k !== g.skin), k => .1 + apart(leafTone({ ...v, ...SKINS[k] }), leafTone(v))); pull(SKINS, s, 'K', R.r(.75, 1)); q.skin = s; note = `leaves are ${skinWord(s)}`; }
  else if (kind === 'cream') { if (R() < .5) { v.sector = R.r(.55, 1); note = 'leaves are splashed with cream'; } else { v.eEdge = -R.r(.8, 1); v.chl *= 1.05; note = 'leaves have white edges'; } }
  else if (kind === 'chem') { const ch = pickChem(g.form, leafTone(v), R, g.chem); q.chem = ch.n; q.p = makeChem(ch, g.form, R); note = `flowers will be ${chemWord(ch.n)}`; }
  else if (kind === 'petals') {
    const w = R.weigh(['pale', 'deep', 'acid', 'edge', 'eye', 'vein', 'stripe', 'fringe', 'shape'], () => 1);
    if (w === 'pale') { p.pig = p.pig.map(x => x * .3); note = 'flowers will be much paler'; }
    if (w === 'deep') { p.pig[2] = p.pig[2] * 2 + (p.pig[3] > .02 ? 0 : .35); p.pig[3] *= 2; note = 'flowers will be much darker'; }
    if (w === 'acid') { p.acid = clamp(p.acid + (p.acid > .5 ? -1 : 1) * R.r(.3, .55)); if (p.pig[2] < .2) p.pig[2] += .3; note = p.acid > .5 ? 'flowers will lean to blue' : 'flowers will lean to red'; }
    if (w === 'edge') { p.pat.edge = p.pat.edge > .3 ? -1 : R.r(.7, 1.2); note = p.pat.edge < 0 ? 'petals will have pale edges' : 'petals will have drawn edges'; }
    if (w === 'eye') { p.pat.base = p.pat.base > .4 ? -1 : R.r(1, 1.7); note = p.pat.base < 0 ? 'flowers will have a pale heart' : 'flowers will have a dark eye'; }
    if (w === 'vein') { p.pat.vein = R.r(.6, 1); note = 'petals will show their veins'; }
    if (w === 'stripe') { p.pat.stripes = R.r(.5, .9); p.pat.spots = Math.min(p.pat.spots || 0, .5); note = 'petals will be striped'; }
    if (w === 'fringe') { f.o.teeth = f.i.teeth = R.r(.4, .9); note = 'petals will be fringed'; }
    if (w === 'shape') { f.o.tip += R.r(-.3, .4); f.o.curl += R.r(-.5, .5); f.o.W *= R.r(.7, 1.25); note = 'petals will have a new shape'; }
  } else if (kind === 'double') {
    if (f.np < 40 && !f.spur.n) { f.np = f.spiral ? Math.round(f.np * 1.7) : f.np + f.n * 2; f.i.L *= .78; f.i.W *= .85; f.i.tilt *= .5; f.st.n = Math.round((f.st.n || 0) * .4); note = 'flowers will be double'; } else { v.flR = limit('flR', v.flR * 1.3); note = 'flowers will be larger'; }
  } else if (kind === 'leaf') {
    const s = R.pick(Object.keys(HABITS).filter(k => k !== g.hab[0] && !HABITS[k].comp)); const L = v.len;
    for (const k of ['ratio', 'widest', 'tip', 'curl', 'cup', 'twist', 'ruffle', 'teeth', 'thick']) v[k] = limit(k, blendGene(k, v[k], val(HABITS[s], k), R.r(.3, .6))); v.len = L; if (R() < .4) v.ruffle = R.r(.35, .8); note = 'leaves have a new shape';
  } else if (kind === 'stammer') { v.stammer = clamp(v.stammer + R.r(.3, .6)); note = 'tips stammer, flowers trying again inside flowers'; }
  else if (kind === 'size') { const s = R() < .5 ? R.r(.5, .72) : R.r(1.15, 1.35); v.len = limit('len', v.len * s); v.frLen *= s; note = s < 1 ? 'leaves are small' : 'leaves are large'; }
  else if (kind === 'angle') { q.angle += (R() < .5 ? -1 : 1) * R.r(1.5, 6); note = 'leaves wind in a new spiral'; }
  else { const e = R.weigh(Object.keys(EARS).filter(k => k !== g.ear), k => k === 'lantern' ? .5 : 1); pull(EARS, e, 'E', 1); q.ear = e; note = EAR_WORDS[e]; }
  q.sport = kind; q.note = kind === 'ears' ? `A shoot that ${note}` : `A shoot whose ${note}`; return q;
}

// ---------------------------------------------------------------- two parents
/** A seed from two plants. Genes come from either side, some meet in the middle, and now and then one goes further than both. */
export function crossGenome(a, b, seed) {
  const R = rng(hash('cross', seed)), q = cloneG(R() < .5 ? a : b), other = q.form === a.form && q.angle === a.angle ? b : a;
  const side = {}; for (const g of 'HLCKISME') side[g] = R();                              // whole traits tend to travel together
  for (const k of NAMES) {
    const g = GENES[k][5], u = R(), t = u < .5 ? (side[g] < .5 ? 0 : 1) : u < .92 ? R() : R.r(-.35, 1.35);
    q.v[k] = jog(k, Math.max(GENES[k][2], blendGene(k, a.v[k], b.v[k], t)), R, .3);
  }
  if ((a.v.comp > .4) !== (b.v.comp > .4)) q.v.comp = R() < .5 ? .85 : 0;
  q.v.whorl = R() < .5 ? a.v.whorl : b.v.whorl; const from = side.H < .5 ? a : b; q.angle = R() < .8 ? from.angle : (a.angle + b.angle) / 2; q.divergence = from.divergence; q.hab = from.hab; q.hand = R() < .5 ? a.hand : b.hand;
  q.skin = side.K < .5 ? a.skin : b.skin; q.ear = side.E < .5 ? a.ear : b.ear;
  const lead = R() < .5 ? a : b, rest = lead === a ? b : a, w = R.r(0, .5); q.form = lead.form; q.f = mixPetals(lead.f, rest.f, w);
  const c = R() < .5 ? a : b, d = c === a ? b : a, wc = R() < .45 ? R.r(.3, .7) : R.r(0, .15); q.chem = c.chem; q.p = mixForm(c.p, d.p, wc);
  for (let i = 0; i < 49; i++) q.W[i] = R() < .5 ? a.W[i] : b.W[i]; for (let i = 0; i < 7; i++) q.b[i] = R() < .5 ? a.b[i] : b.b[i];
  q.sport = q.note = null; return q;
}
/** Petal shapes blend freely. Counts and special parts come whole from one parent. */
export function mixPetals(a, b, w) { const f = structuredCopy(a); f.o = mixForm(a.o, b.o, w); f.i = mixForm(a.i, b.i, w); f.st = { ...mixForm(a.st, b.st, w * .6), n: a.st.n }; f.face = mix(a.face, b.face, w); f.nod = mix(a.nod, b.nod, w * .7); if (!a.disc.n && b.disc.n && w > .35) f.st = f.st.L ? { ...f.st, n: Math.max(f.st.n || 0, 20) } : structuredCopy(FORMS.rose.st); return f; }

// ---------------------------------------------------------------- describing it
const HABIT_NAME = { rosette: 'rosette', aloe: 'spiral', column: 'column', tree: 'tree', spike: 'spike', leafy: 'herb', umbel: 'herb', fern: 'frond', clump: 'herb', trail: 'trail', roman: 'fractal', petiole: 'herb', fan: 'herb', fountain: 'spiral' };
const colourName = ([r, g, b]) => {
  const M = Math.max(r, g, b), m = Math.min(r, g, b), s = (M - m) / Math.max(M, .01); if (M < .16) return 'dark'; if (s < .2) return M > .55 ? 'white' : 'grey';
  let h = M === r ? (g - b) / (M - m) : M === g ? 2 + (b - r) / (M - m) : 4 + (r - g) / (M - m); h = (h * 60 + 360) % 360;
  return h < 14 ? (s < .55 ? 'pink' : 'red') : h < 42 ? 'orange' : h < 68 ? 'yellow' : h < 170 ? 'green' : h < 255 ? 'blue' : h < 312 ? 'purple' : s > .62 && M < .6 ? 'red' : 'pink';
};
/** For life/names.js: what is most striking about this plant. */
export function traitsOf(g) {
  const v = g.v, p = g.p.pat, blooms = v.fday < 300, leaf = colourName(leafTone(v)), petal = colourName(petalTone(g.p));
  const list = [['spots', Math.max(v.spots * 1.6, blooms ? p.spots * .9 : 0)], ['stripes', Math.max(v.stripes * 1.4, blooms ? p.stripes * .9 : 0)], ['edge', Math.max(Math.abs(v.eEdge) * .7, blooms ? Math.abs(p.edge) * .7 : 0)], ['vein', Math.max(Math.abs(v.eVein) * .85, blooms ? p.vein * .8 : 0)], ['sector', v.sector], ['ruffle', v.ruffle * 1.3], ['hairs', v.hairs * 1.1],
    ['fat', v.thick > .5 ? v.thick * .6 : 0], ['thin', v.ratio < .1 ? .6 : 0], ['iridescence', v.irid * 2.5], ['twist', Math.abs(v.twist) * .9], ['tiny', v.len < .07 ? .7 : 0], ['big', v.len > .55 ? .6 : 0]].filter(t => t[1] > .42).sort((a, b) => b[1] - a[1]);
  return { habit: HABIT_NAME[g.hab[0]] || 'herb', colour: blooms ? petal : leaf, strong: list.map(t => t[0]) };
}
