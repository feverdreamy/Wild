// Living markings. Every lineage carries its own small chemistry: one substance that wakes its neighbours, another that spreads
// further and calms them. Left to run on the blade, that settles into spots, bands, mazes, nets, or a small pattern inside a large
// one (Turing patterns, as in Calathea, Haworthia, Begonia, orchids). Nothing here is a picture of a marking: a few numbers are
// inherited, and what they grow into has to be seen.
// Pure numbers, no three.js. Runs in the worker and in Node.
//
//   newMark(R, { fat, petal, tone, size, full })   a random marking (R: the generator of genes.js). fat: thickness of the leaf, tone: its colour from toneOf(), size: half its width in metres, full: a petal of a crowded flower
//   bendMark(m, R, amount, { fat, tone })    a copy with mistakes. .2: a relative, 1: a leap into another regime
//   mixMark(a, b, R)                         the marking of a child, either may be null
//   bakeMark(m, shape, count)                lets it grow on a blade, in a few ways: { w, h, tiles, cover, words }
//   suit(m, p)                               the same marking as it shows on petals of this chemistry { pig, acid }: a mark that would only be a stain there is none
//   sit(m, o)                                the same on the leaf o, or null where it would not be seen
//   markWord(m, organ)                       what it looks like on this organ, in words that follow "A shoot whose leaves are"
//   layMarks(organs, rows, floats, has)      for build.js: texels 14 and 15 of every organ, and the tiles for the graphics card

const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const dice = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ---------------------------------------------------------------- the genes of a marking: [lowest, highest, how far a mistake carries it]
export const MARK = {
  size: [.038, .24, .22],                        // reach of the waking substance, in half widths of the blade. A spot is about 1.6 of these across
  along: [-2, 2, .5],                           // it spreads further along the ribs (+) or along the blade (-)
  bias: [-1.8, 1.8, .28],                     // few islands .. a maze .. all but a few holes
  sweep: [0, 1, .25],                           // whether it was laid down along the ribs or straight across
  fade: [-1, 1, .3],                            // finer toward margin and tip (+) or toward the midrib (-)
  mid: [-1, 1, .3], rim: [-1, 1, .3], tip: [-1, 1, .3], foot: [-1, 1, .3], belt: [-1, 1, .3], at: [.2, .85, .12],      // where it is drawn to (+) or kept from (-). belt: a zone that follows the outline
  inner: [0, 1, .25], finer: [2.4, 5, .5], fill: [-1.2, 1.2, .35], lace: [-1.2, 1.2, .35], cross: [-2, 2, .5],            // a second, finer chemistry: how much of it, how much finer, how it lives inside the first and along its shores, which way it runs (as along)
  rib: [-1, 1, .3], twin: [0, 1, .2], soft: [0, 1, .18], seam: [-1, 1, .3], raise: [0, 1, .2],           // between the ribs (+) or on them (-), on a petal: strongest at its base (+) or its margin (-); likeness of the two halves; airbrushed or crisp; a line along its shore; stands up like warts
  heart: [-1, 1, .35],                           // strongest at its core (+) or along its shore (-)
  green: [-1, 1.2, .25], red: [0, 1.4, .2], air: [0, 1, .2], gold: [0, .8, .15],                            // what it does to the tissue
};
export const FAT = .27;                         // a leaf thicker than this shows no ribs, and is marked as a succulent is
const KEYS = Object.keys(MARK), limit = (k, x) => clamp(x, MARK[k][0], MARK[k][1]);

// Places markings gather. Each is a set of ranges; a marking always lands between two of them. fat: likes succulents (+) or thin leaves (-)
const n = (lo, hi) => [lo, hi];
const PLANS = {
  //              the first chemistry                                                                  where                                                     the second
  bands:   { w: 1.4, fat: .1, size: n(.06, .12), along: n(.9, 2), bias: n(-1.0, .3), sweep: n(.7, 1), mid: n(-.7, .3), rim: n(-.9, -.2), foot: n(-.6, 0), soft: n(0, .4), rib: n(0, .5), twin: n(.7, .92) },
  maze:    { w: 1.0, fat: .5, size: n(.045, .075), along: n(-.4, .5), bias: n(-.6, .4), sweep: n(0, .8), mid: n(-.8, .1), rim: n(-1, -.3), foot: n(-.9, -.2), fade: n(0, .7), soft: n(0, .3), twin: n(.3, .7) },
  spots:   { w: 1.6, fat: .4, size: n(.05, .10), along: n(-.4, .3), bias: n(-1.7, -1.15), sweep: n(0, .3), mid: n(-.9, -.1), rim: n(-.6, .1), foot: n(-.5, .4), tip: n(-.2, .4), fade: n(0, .9), soft: n(0, .3), raise: n(.1, .8), twin: n(.2, .6) },
  net:     { w: 1.1, fat: .6, size: n(.05, .095), along: n(-.4, .6), bias: n(.8, 1.7), sweep: n(0, 1), mid: n(-.2, .5), rim: n(-1, -.4), foot: n(-.6, 0), fade: n(0, .8), soft: n(0, .35), twin: n(.3, .7) },
  belt:    { w: .6, fat: .1, size: n(.05, .10), along: n(-.3, 1.2), bias: n(-1.1, -.3), sweep: n(.3, 1), belt: n(.6, 1), at: n(.35, .7), mid: n(-1, -.3), rim: n(-1, -.5), foot: n(-.6, 0), soft: n(.1, .7), rib: n(-.1, .6), twin: n(.5, .85) },
  flames:  { w: .8, fat: .2, size: n(.055, .10), along: n(-2, -1), bias: n(-1.0, .2), sweep: n(.2, .9), mid: n(-.3, .8), rim: n(-.8, 0), tip: n(-.6, .1), soft: n(0, .5), twin: n(.4, .8) },
  rings:   { w: 1.1, fat: .3, size: n(.12, .18), along: n(-.3, .5), bias: n(-1.5, -.8), sweep: n(0, .6), inner: n(.8, 1), finer: n(2.4, 3), fill: n(-1.0, -.3), lace: n(.9, 1.2), rim: n(-.6, 0), mid: n(-.4, .1), soft: n(0, .25), twin: n(.3, .7) },
  coast:   { w: 1.2, fat: .3, size: n(.11, .20), along: n(-.4, 1), bias: n(-1.0, .3), sweep: n(0, 1), inner: n(.5, .75), finer: n(2.8, 4.2), fill: n(.2, .8), lace: n(-.3, .6), rim: n(-.9, -.2), mid: n(-.6, .5), foot: n(-.6, 0), soft: n(0, .3), twin: n(.3, .75) },
  dust:    { w: 1.0, fat: .4, size: n(.12, .22), along: n(-.4, 1.2), bias: n(-.6, .3), sweep: n(.2, 1), inner: n(.85, 1), finer: n(2.6, 3.8), fill: n(.7, 1.2), lace: n(-.6, 0), rim: n(-.8, -.3), soft: n(0, .25), twin: n(.3, .7) },
  heart:   { w: .8, fat: -.2, size: n(.06, .12), along: n(-1.2, 1), bias: n(-1.3, -.5), sweep: n(.5, 1), mid: n(.7, 1), rim: n(-1, -.6), tip: n(-.7, -.1), soft: n(.05, .5), rib: n(-.5, .3), twin: n(.6, .9) },
  windows: { w: 1.1, fat: -.6, size: n(.09, .15), along: n(.5, 1.6), bias: n(.2, 1.2), sweep: n(.85, 1), rib: n(.4, 1), mid: n(-1, -.3), rim: n(-1, -.5), foot: n(-.5, 0), soft: n(0, .4), twin: n(.6, .9) },
  // the habits of succulents: threads of pearls right across, dashes gathered into belts, freckles thickest at the tip, glass between long lines
  zebra:   { w: .9, fat: 3.2, size: n(.042, .068), along: n(1.3, 2), bias: n(-1.1, -.2), mid: n(-.2, .2), rim: n(-.3, .3), fade: n(-.1, .4), tip: n(-.4, .2), soft: n(0, .3), raise: n(.4, 1), heart: n(0, 1), twin: n(.3, .6) },
  aloe:    { w: 1.1, fat: 3.4, size: n(.11, .17), along: n(1.1, 2), bias: n(-.8, .1), inner: n(.85, 1), finer: n(2.6, 3.9), fill: n(.7, 1.2), lace: n(-.8, -.2), cross: n(-2, -.4), mid: n(-.2, .2), rim: n(-.5, .2), fade: n(0, .4), soft: n(0, .3), raise: n(0, .7), heart: n(0, 1), twin: n(.1, .4) },
  pearls:  { w: .8, fat: 2.8, size: n(.040, .056), along: n(-.3, .7), bias: n(-1.75, -1.25), mid: n(-.5, .3), rim: n(-.2, .5), tip: n(-.2, .6), foot: n(-.6, .2), fade: n(.2, 1), soft: n(0, .3), raise: n(.5, 1), heart: n(.2, 1), twin: n(.1, .4) },
  blush:   { w: .8, fat: 2.6, size: n(.042, .07), along: n(-1.2, .1), bias: n(-1.5, -.7), tip: n(.5, 1), foot: n(-1, -.4), rim: n(.1, .7), mid: n(-.6, 0), fade: n(.3, 1), soft: n(.1, .6), raise: n(0, .3), heart: n(-.2, 1), twin: n(.1, .5) },
  glass:   { w: .7, fat: 2.4, size: n(.05, .085), along: n(-2, -1.4), bias: n(-.3, .9), tip: n(.2, .9), foot: n(-1, -.5), rim: n(-.8, -.2), mid: n(-.4, .4), soft: n(.1, .5), raise: n(0, .3), heart: n(-.8, .4), twin: n(.3, .7) },
};
// Petals have habits of their own: freckles in the throat, streaks that follow the veins, a flame up the middle, a painted margin
const BLOOMS = {
  freckle: { rib: n(.2, 1), w: 2, size: n(.045, .08), along: n(-.9, 0), bias: n(-1.75, -1.2), foot: n(.2, .9), tip: n(-1, -.3), rim: n(-1, -.4), mid: n(-.2, .5), fade: n(0, .8), twin: n(0, .45), raise: n(0, .5) },
  veined:  { rib: n(-.2, .9), w: 1.5, size: n(.05, .08), along: n(-2, -1.2), bias: n(-.9, .1), foot: n(0, .8), tip: n(-1, -.2), rim: n(-.8, 0), twin: n(.1, .6), soft: n(0, .35) },
  tiger:   { rib: n(-.3, .7), w: .5, size: n(.05, .09), along: n(1, 2), bias: n(-1, 0), rim: n(-1, -.2), mid: n(-.4, .5), foot: n(0, .8), tip: n(-.6, .3), twin: n(.2, .7), soft: n(0, .3) },
  throat:  { rib: n(.4, 1), w: 1.1, size: n(.07, .13), along: n(-1.4, -.2), bias: n(-1.6, -1.1), foot: n(.9, 1), tip: n(-1, -.5), rim: n(-.7, 0), mid: n(0, .6), twin: n(.2, .7), soft: n(.1, .8) },
  flame:   { rib: n(-.3, .7), w: 1.0, size: n(.06, .11), along: n(-2, -1), bias: n(-1.3, -.6), mid: n(.7, 1), rim: n(-1, -.4), foot: n(0, .6), tip: n(-.6, .2), twin: n(.3, .8), soft: n(.1, .7) },
  hem:     { rib: n(-1, -.3), w: 1.0, size: n(.055, .10), along: n(-.2, 1.2), bias: n(-1.6, -1.0), rim: n(.7, 1), mid: n(-1, -.3), foot: n(-1, -.3), twin: n(.1, .6), soft: n(0, .5) },
  net:     { rib: n(-.6, .8), w: .9, size: n(.05, .085), along: n(-1.5, 0), bias: n(.7, 1.5), rim: n(-.8, .2), foot: n(-.4, .6), twin: n(.1, .5), soft: n(0, .3) },
  maze:    { rib: n(-.6, .8), w: .5, size: n(.045, .07), along: n(-1.5, 0), bias: n(-.7, .3), rim: n(-1, -.2), foot: n(-.6, .6), fade: n(0, .7), twin: n(.1, .5), soft: n(0, .25) },
  coast:   { rib: n(-.3, .9), w: .8, size: n(.11, .18), along: n(-1.4, .2), bias: n(-1.0, .1), inner: n(.5, .8), finer: n(2.8, 4), fill: n(.2, .9), lace: n(-.4, .6), foot: n(0, .8), rim: n(-1, 0), twin: n(.1, .5), soft: n(0, .25) },
  rings:   { rib: n(-.3, .6), w: .6, size: n(.11, .16), along: n(-.4, .8), bias: n(-1.5, -.8), inner: n(.8, 1), finer: n(2.4, 3), fill: n(-1, -.3), lace: n(.9, 1.2), rim: n(-1, 0), twin: n(.1, .6), soft: n(0, .2) },
};
const REST = { size: n(.065, .115), along: n(-.4, .8), bias: n(-1.2, .5), sweep: n(0, 1), fade: n(-.2, .6), mid: n(-.4, .2), rim: n(-.6, 0), tip: n(-.3, .2), foot: n(-.4, .1), belt: n(-.1, .1), at: n(.35, .7), inner: n(0, 0), finer: n(2.6, 4), fill: n(-.8, .8), lace: n(-.6, .8), cross: n(-.5, .5),
  rib: n(-.1, .3), twin: n(.4, .8), soft: n(0, .5), seam: n(-.2, .2), raise: n(0, .3), heart: n(-.5, .5) };

// What a marking is made of. need: for which leaves it shows, by their lightness (0 dark .. 1 pale)
const SKINS = {
  cream:  { w: 1.3, light: n(.12, .62), green: n(-1, -.82), red: n(0, .03), air: n(0, 0), gold: n(0, .12) },
  lime:   { w: 1.1, light: n(.05, .42), green: n(-.78, -.55), red: n(0, .02), air: n(0, 0), gold: n(.05, .3) },
  silver: { w: 1.7, light: n(.05, .50), green: n(-.45, -.1), red: n(0, .05), air: n(.6, 1), gold: n(0, 0) },
  forest: { w: 1.2, light: n(.36, 1), green: n(.7, 1.2), red: n(0, .25), air: n(0, 0), gold: n(0, .05) },
  maroon: { w: 1.3, light: n(.28, 1), green: n(-.4, .3), red: n(.8, 1.4), air: n(0, 0), gold: n(0, .1) },
  red:    { w: .9, light: n(.18, 1), green: n(-.95, -.65), red: n(.75, 1.4), air: n(0, 0), gold: n(0, .15) },
  rose:   { w: .7, light: n(.05, .6), green: n(-.95, -.8), red: n(.18, .42), air: n(0, .3), gold: n(0, 0) },
};
// Deep tissue is never painted over. On a succulent the body of the leaf always speaks along: pearl, clear glass, a breath of shade, wine
const FLESH = {
  pearl:  { w: 1.9, light: n(.05, .66), green: n(-.95, -.7), red: n(0, .03), air: n(.25, .6), gold: n(0, .05) },
  glass:  { w: 1.3, light: n(.05, .62), green: n(-.72, -.45), red: n(0, .02), air: n(0, .05), gold: n(0, .12) },
  shade:  { w: .9, light: n(.42, 1), green: n(.22, .48), red: n(0, .12), air: n(0, 0), gold: n(0, .05) },
  wine:   { w: 1.5, light: n(.26, 1), green: n(-.5, -.15), red: n(.85, 1.4), air: n(0, 0), gold: n(0, .05) },
  coral:  { w: .8, light: n(.55, 1), green: n(-.7, -.4), red: n(.4, .9), air: n(0, 0), gold: n(0, .2) },
  rose:   { w: .6, light: n(.05, .6), green: n(-.9, -.75), red: n(.12, .3), air: n(.1, .4), gold: n(0, 0) },
};
const PETALS = { deep: { w: 1.5, light: n(.3, 1), green: n(0, 0), red: n(.6, 1.3) }, soft: { w: .9, light: n(.35, 1), green: n(0, 0), red: n(.28, .6) }, pale: { w: 1, light: n(0, .5), green: n(-1, -.8), red: n(0, 0) } };

const lum = t => t ? .3 * t[0] + .55 * t[1] + .15 * t[2] : .35;
/** Which substance shows on a blade of this tone, as four numbers */
function skinFor(R, tone, tab) {
  const L = Math.sqrt(clamp(lum(tone))), k = R.weigh(Object.keys(tab), k => { const [a, b] = tab[k].light; return .004 + tab[k].w * smooth(a - .12, a + .06, L) * (b >= 1 ? 1 : 1 - smooth(b - .06, b + .12, L)); }), S = tab[k], o = {};
  for (const q of ['green', 'red', 'air', 'gold']) o[q] = S[q] ? R.r(...S[q]) : 0; return o;
}
// how much there is to see inside a large shape: nothing, if the finer chemistry fills it to the brim
const small = m => smooth(.45, .75, m.inner) * (1 - .7 * smooth(.7, 1.1, m.fill));
/** What gives a pattern an order the eye can follow: a direction, the ribs, a place it gathers, a small world inside */
const order = m => (Math.abs(m.along) / 1.5 + .7 * Math.abs(m.rib) + .5 * m.sweep + .5 * Math.max(0, Math.abs(m.belt) - .3) + .4 * Math.max(0, m.mid - .4) + small(m));
/** Not every point of the space is a beautiful one: these keep a marking clear of salt and pepper, of camouflage, and of a blade that is all marking */
function tidy(m) {
  for (const k of KEYS) m[k] = +limit(k, m[k]).toFixed(4);
  // a finer pattern needs a coarse one to live in
  m.size = Math.max(m.size, mix(.038, .11, smooth(.1, .5, m.inner)));
  // large shapes without any order are a soldier's jacket. The ribs give them one: they run with them, stop at them, and lie across the blade or along it
  if (!m.petal) { const big = smooth(.07, .12, m.size) * (1 - small(m)); m.sweep = Math.max(m.sweep, .9 * big); if (Math.abs(m.rib) < .5 * big) m.rib = (m.rib < 0 ? -.5 : .5) * big; if (Math.abs(m.along) < 1.1 * big) m.along = (m.along < -.4 ? -1.1 : 1.1) * big; if (m.green > .1 || m.red > .5) m.size *= 1 - .2 * big; }
  // on a petal what runs together runs together along the veins, or it looks like writing
  if (m.petal && m.along < .8) m.along = Math.min(m.along, -.35 - .5 * smooth(-.6, -1.6, m.bias));
  // and what is still without has to be small, then it is freckles
  m.size = Math.min(m.size, m.petal ? mix(.048, .15, Math.max(smooth(.4, 1.8, -m.along), .3 * clamp(m.along / 1.7), smooth(.3, .7, m.inner))) : mix(.066, .17, smooth(.45, 1.5, order(m))));
  // two halves that mirror each other are lovely where ribs lead the marking. Where nothing does, they make masks and faces
  m.twin = Math.min(m.twin, m.petal ? .62 : mix(.38, 1, smooth(.6, .95, m.sweep) * (1 - .8 * small(m))));
  // a net or a maze calms down toward the margin, or it looks cut off
  if (m.bias > .3) m.rim = Math.min(m.rim, -.25); return m;
}

const liking = (P, fat) => Math.max(.06, 1 + (fat - .3) * (P.fat - .5) * 1.9);
export function newMark(R, o = {}) {
  const fat = o.fat ?? .1, P = o.petal ? BLOOMS : PLANS, names = Object.keys(P), like = k => P[k].w * (o.petal ? o.full && (P[k].foot?.[0] > .1 || k === 'coast') ? .1 : 1 : liking(P[k], fat)), a = R.weigh(names, like), b = R.weigh(names, like), t = R() < .55 ? R.r(0, .15) : R.r(.2, .5);
  const m = { v: 1, seed: Math.floor(R() * 4294967295), petal: o.petal ? 1 : 0 }, from = (Q, k) => R.r(...(Q[k] || REST[k]));
  for (const k of KEYS) if (REST[k]) m[k] = mix(from(P[a], k), from(P[b], k), t);
  if (!o.petal) { if (fat > FAT) { m.sweep *= .25; m.rib *= .2; } else m.raise *= .35; }
  // on a small leaf a small pattern would only be dirt
  if (o.size) m.size *= mix(1.3, 1, smooth(.008, .03, o.size));
  if (o.petal) { m.sweep = 0; m.raise *= .5; m.size *= m.inner < .2 ? .72 : .85; }
  // of the petals of a rose only the outer part is ever seen, so it is painted there
  if (o.full) { m.foot = Math.min(m.foot, 0); m.tip = Math.max(m.tip, 0); m.rib = -Math.abs(m.rib); m.rim = Math.max(m.rim, -.3); }
  Object.assign(m, skinFor(R, o.tone, o.petal ? PETALS : fat > FAT ? FLESH : SKINS));
  // around dark tissue the green often draws back and leaves a pale line; a pale marking sometimes has a dark one
  if (m.petal && m.red > .5 && R() < .3) m.seam = -R.r(.7, 1);                            // the pale ring round every spot of a foxglove
  else if (R() < .6) m.seam = m.green < 0 && !(m.red > .5) ? R.r(0, .45) : -(m.red > .5 ? R.r(0, .3) : R.r(.1, .9)); return tidy(m);
}
/** amount .2: a relative. 1: a leap. A leap keeps some of what it was, so that it can be seen where it came from. o: { fat, tone } of the organ, if they are known */
export function bendMark(m, R, amount = .2, o = {}) {
  const q = { ...m }, leap = smooth(.35, 1, amount);
  for (const k of KEYS) if (R() < .35 + .5 * amount) { const [lo, hi, s] = MARK[k]; q[k] += k === 'size' ? q[k] * (Math.exp(R.n() * s * (.35 + amount)) - 1) : R.n() * s * (.12 + 1.1 * amount) * (hi - lo > 1.5 ? 1 : .8); }
  if (R() < .06 + .9 * leap) {                                                             // into another regime
    const all = m.petal ? BLOOMS : PLANS, k = R.weigh(Object.keys(all), k => all[k].w * (m.petal ? 1 : liking(all[k], o.fat ?? .3))), P = all[k], t = mix(.35, .95, leap); for (const g of KEYS) if (P[g]) q[g] = mix(q[g], R.r(...P[g]), t); if (!P.inner && R() < .6) q.inner *= .3;
  }
  if (R() < .5 * leap) Object.assign(q, skinFor(R, o.tone, m.petal ? PETALS : (o.fat ?? R() * .6) > FAT ? FLESH : SKINS));
  if (R() < .10 + amount) q.seed = Math.floor(R() * 4294967295); return tidy(q);
}
export function mixMark(a, b, R) {
  if (!a || !b) { const m = a || b; return m && R() < .6 ? bendMark(m, R, .15) : null; }
  const lead = R() < .5 ? a : b, rest = lead === a ? b : a, side = R(), q = { ...lead }, t = R() < .5 ? R.r(0, .2) : R.r(.35, .65), skin = R() < .7 ? lead : rest;
  for (const k of KEYS) q[k] = ['green', 'red', 'air', 'gold'].includes(k) ? skin[k] : R() < .7 ? mix(lead[k], rest[k], t) : side < .5 ? lead[k] : rest[k];
  if (R() < .4) q.seed = Math.floor(R() * 4294967295); return tidy(q);
}

// ---------------------------------------------------------------- on a petal of another colour
const suited = new WeakMap();
/** One marking is worn by petals of many colours: the everyday one, a hidden one, the heart. On each it has to be seen as clearly as on the first, or it reads as damp or rust.
 *  So the red is laid on until the eye sees it, and where a petal is too dark for that the marking leaves pigment out instead. That needs a petal whose colour is all red or blue: under yellow or green it would bare something grey */
export function suit(m, p) {
  const near = [...p.pig, p.acid].map(x => Math.round(x * 25) / 25), [chl, car, ant, bet, acid] = near, beet = bet > ant + .001, P = Math.max(ant, bet), k = .6, key = near.join(); let all = suited.get(m); if (!all) suited.set(m, all = new Map()); if (all.has(key)) return all.get(key);
  const tone = (red, less) => seen([chl * .6, car * (.15 + .85 * less), beet ? 0 : P * less + red * 1.25 * k, beet ? P * less + red * k : 0], acid), T = tone(0, 1), gap = (red, less) => Math.hypot(...tone(red, less).map((x, i) => x - T[i]));
  const want = mix(.27, .36, smooth(.05, .09, m.size)), clear = P > .35 && chl < .28 && car < .3; let { red, green } = m;
  if (green < -.4 && !(clear && gap(0, 1 + green * k) > want)) { green = 0; red = Math.max(red, .9); }
  if (green > -.4) { if (car > .25 || chl > .25) red = Math.max(red, .95); while (red < 1.4 && gap(red, 1) < want) red += .1; if (gap(red, 1) < .8 * want && P > .35) { green = -.95; red = 0; } }
  const q = { ...m, red: +clamp(red, 0, 1.4).toFixed(2), green }; all.set(key, q); return q;
}

/** The same for a leaf o. Red over green is brown, and brown on a leaf is a leaf that dies: there the green goes, and burgundy is left. A pale marking on a leaf that is pale already becomes a green one.
 *  What still cannot be told from the leaf would be a smear: then there is none (null) */
export function sit(m, o) {
  let key = 1; const near = [o.chl, o.car, o.ant, o.bet, o.acid, o.thick, o.sector].map(x => { const n = clamp(Math.round((x || 0) * 12), 0, 63); key = key * 64 + n; return n / 12; }); let all = suited.get(m); if (!all) suited.set(m, all = new Map()); if (all.has(key)) return all.get(key);
  const [chl, car, ant, bet, acid, thick, sector] = near, q = { chl, car, ant, bet, acid, thick }, T = tissue({ ...m, green: 0, red: 0, air: 0, gold: 0 }, q), gap = n => Math.hypot(...tissue(n, q).map((x, i) => x - T[i])), dead = n => { const [r, g, b] = tissue(n, q), lo = Math.min(g, b); return r > g && r < .72 && ((g - b) / (r - lo) > .1 || r - lo < .56 * r); };
  let n = m; for (let i = 0; i < 6 && n.red > .3 && dead(n); i++) n = { ...n, green: Math.max(-.95, n.green - .2), red: Math.min(1.4, n.red + .08), gold: 0 };
  for (let i = 0; i < 6 && n.red > .3 && gap(n) < .2; i++) n = { ...n, red: Math.min(1.4, n.red + .1) };
  if (n.green < -.4 && n.red < .3 && sector > .4) n = null; else if (gap(n) < .14 && n.red <= .3) n = { ...n, green: .95, air: 0, gold: 0 }; if (n && gap(n) < .12) n = null;
  all.set(key, n); return n;
}

// ---------------------------------------------------------------- the blade it grows on
export const TILE_W = 128, TILE_H = 256, REACH = .3;         // the finished tile: from margin to margin, from base to tip. REACH: how far from a shore it still knows the distance, in half widths
const LEVELS = [[32, 64], [64, 128], [TILE_W, TILE_H]];
/** Half width of the blade, 0..1, as gl/leaf.js draws it. Read from a table: it is asked for very often */
function half(S, b) { const t = S.half ||= Float32Array.from({ length: 514 }, (_, i) => halfAt(S, i / 512)), x = clamp(b) * 512, i = x | 0; return t[i] + (t[i + 1] - t[i]) * (x - i); }
function halfAt(S, b) {
  const m = clamp(S.widest, .03, .95), t = Math.max(S.tip, 0); b = clamp(b);
  return b < m ? mix(S.base * S.base * .8, 1, Math.sin(1.5708 * b / m) ** mix(1.35, .6, S.base)) : Math.max(0, 1 - ((b - m) / (1 - m)) ** mix(2.3, 1.02, t)) ** mix(.5, 1.3, t);
}
// how far a rib has run toward the tip when it is X half widths from the midrib. The shader knows the same numbers
export const LEAN = [.73, .26]; const lean = X => X * LEAN[0] + X * X * LEAN[1];
/**
 * The blade as a grid. Columns run from margin to margin however wide it is there, rows follow the ribs, and every cell knows its true size:
 * so a spot stays round where the blade narrows, and nothing is cut off at the edge as wallpaper would be.
 */
function sheet([w, h], S, sweep) {
  const n = w * h, q = sweep * lean(1) / S.asp, G = { w, h, n, S, sweep, q, sx: w / 2, sy: h / (S.asp * (1 + q)), x: new Float32Array(n), b: new Float32Array(n), hw: new Float32Array(n), on: new Uint8Array(n) };
  for (let y = 0, i = 0; y < h; y++) for (let c = 0; c < w; c++, i++) {
    const x = (c + .5) / w * 2 - 1, t = (y + .5) / h * (1 + q) - q; let b = t, H = 1; for (let k = 0; k < (sweep ? 4 : 1); k++) { H = half(S, b); b = t + sweep * lean(Math.abs(x) * H) / S.asp; }
    G.x[i] = x; G.b[i] = b; G.hw[i] = Math.max(H, .10); G.on[i] = b >= 0 && b <= 1 ? 1 : 0;
  }
  return G;
}
/** The window every cell looks through, worked out once: from .. to across the blade, from .. to along it, with fractions so that nothing snaps to the grid */
function reach({ w, h, n, on, hw, sx, sy }, rx, ry, grow) {
  const I = () => new Int32Array(n), F = () => new Float32Array(n), P = { a: I(), af: F(), b: I(), bf: F(), k: F(), c: I(), cf: F(), d: I(), df: F(), j: F() }, M = new Float32Array(Math.max(w, h) + 1);
  const span = (at, r, len, i, l, lf, m, mf, inv, step, off) => { const lo = Math.max(0, at + .5 - r), hi = Math.min(len - 1e-3, at + .5 + r), p = lo | 0, q = hi | 0; l[i] = p * step + off; lf[i] = lo - p; m[i] = q * step + off; mf[i] = hi - q; inv[i] = 1 / Math.max(.5, M[q] + (M[q + 1] - M[q]) * (hi - q) - M[p] - (M[p + 1] - M[p]) * (lo - p)); };
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) M[x + 1] = M[x] + on[y * w + x]; for (let x = 0; x < w; x++) { const i = y * w + x; span(x, Math.max(.5, rx * grow[i] * sx / hw[i]), w, i, P.a, P.af, P.b, P.bf, P.k, 1, 0); } }
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) M[y + 1] = M[y] + on[y * w + x]; for (let y = 0; y < h; y++) { const i = y * w + x; span(y, Math.max(.5, ry * grow[i] * sy), h, i, P.c, P.cf, P.d, P.df, P.j, w, x); } }
  return P;
}
/** Every cell takes the mean of its window: one running sum along the rows, one along the columns, whatever the size of the window */
const SUM = new Float64Array(TILE_W * TILE_H + TILE_W + TILE_H), HALF = new Float64Array(TILE_W * TILE_H);
function spread({ w, h, n, on }, u, o, P) {
  for (let y = 0; y < h; y++) { const q = y * w; let s = 0; SUM[0] = 0; for (let x = 0; x < w; x++) { s += u[q + x] * on[q + x]; SUM[x + 1] = s; } for (let i = q; i < q + w; i++) { const l = P.a[i], m = P.b[i], a = SUM[l], b = SUM[m]; HALF[i] = (b + (SUM[m + 1] - b) * P.bf[i] - a - (SUM[l + 1] - a) * P.af[i]) * P.k[i]; } }
  for (let x = 0; x < w; x++) SUM[x] = 0; for (let i = 0; i < n; i++) SUM[i + w] = SUM[i] + HALF[i] * on[i];
  for (let i = 0; i < n; i++) { const l = P.c[i], m = P.d[i], a = SUM[l], b = SUM[m]; o[i] = (b + (SUM[m + w] - b) * P.df[i] - a - (SUM[l + w] - a) * P.cf[i]) * P.j[i]; }
}
/** How far the waking substance goes, across and along. On a strap everything is drawn out with the blade */
const stretch = (r, along, S) => [r * 2 ** (.8 * Math.max(0, along)), r * 2 ** (.8 * Math.max(0, -along)) * Math.max(1, (S.asp / 4) ** .55)];
/** One substance wakes what is near, the other calms what is a little further off. push: what the place itself wants. It never lets the whole blade fill or empty */
function react(G, u, r, along, push, grow, steps, least) {
  const [rx, ry] = stretch(r, along, G.S), A = new Float32Array(G.n), I = new Float32Array(G.n), P = reach(G, rx * .74, ry * .74, grow), Q = reach(G, rx * 1.7, ry * 1.7, grow), T = new Float32Array(G.n); let hold = 0;
  for (let k = 0; k < steps; k++) {
    spread(G, u, T, P); spread(G, T, A, P); spread(G, A, T, Q); spread(G, T, I, Q); let on = 0, all = 0;
    for (let i = 0; i < G.n; i++) { const t = 7.5 * (A[i] - I[i]) + push[i] + hold; u[i] += .75 * (t / Math.sqrt(1 + t * t) - u[i]); if (G.on[i]) { all += G.hw[i]; if (u[i] > 0) on += G.hw[i]; } }
    on /= all; hold = hold * .8 + (on > .62 ? -2 * (on - .62) : on < least ? 2 * (least - on) : 0);
  }
  return u;
}
/** The same field on another grid */
function carry(G, u, H) {
  const o = new Float32Array(H.n), { w, h } = G; for (let y = 0, i = 0; y < H.h; y++) for (let x = 0; x < H.w; x++, i++) { const fx = clamp((x + .5) * w / H.w - .5, 0, w - 1.001), fy = clamp((y + .5) * h / H.h - .5, 0, h - 1.001), c = fx | 0, r = fy | 0, a = fx - c, b = fy - r, k = r * w + c; o[i] = (u[k] * (1 - a) + u[k + 1] * a) * (1 - b) + (u[k + w] * (1 - a) + u[k + w + 1] * a) * b; }
  return o;
}
/** What each place on the blade wants, before any neighbour has a say. mood: no two places are quite alike (6 by 9 numbers, drawn out over the blade) */
function wishes(G, m, mood) {
  const p = new Float32Array(G.n), { asp } = G.S, rim = m.rim * (m.rim < 0 ? 1.0 : 1.4);
  for (let i = 0; i < G.n; i++) {
    const x = Math.abs(G.x[i]), b = clamp(G.b[i]), X = x * G.hw[i], ed = Math.min((1 - x) * G.hw[i], (1 - b) * asp * .6);
    const u = (G.x[i] + 1) * 2.4999, v = b * 7.9999, c = u | 0, r = v | 0, e = u - c, f = v - r, k = r * 6 + c, A = e * e * (3 - 2 * e), B = f * f * (3 - 2 * f); let w = ((mood[k] * (1 - A) + mood[k + 1] * A) * (1 - B) + (mood[k + 6] * (1 - A) + mood[k + 7] * A) * B) * .75;
    if (ed < .26) w += rim * (1 - smooth(0, .26, ed)); if (X < .5) w += 1.2 * m.mid * Math.exp(-X * X / .035); if (b > .5) w += m.tip * smooth(.5, 1, b); if (b < .4) w += 1.1 * m.foot * (1 - smooth(0, .4, b));
    if (Math.abs(m.belt) > .12) { const z = ((1 - x * x) * Math.sin(Math.PI * b ** .85) ** .7 - m.at) / .2; w += m.belt * (1.7 * Math.exp(-z * z) - .75); } p[i] = w;
  }
  return p;
}
const finerAt = (G, m) => { const g = new Float32Array(G.n), k = Math.abs(m.fade) * 1.0; for (let i = 0; i < G.n; i++) { const x = Math.abs(G.x[i]); g[i] = 2 ** (-k * (m.fade > 0 ? Math.max(x * x, smooth(.45, 1, G.b[i])) : 1 - x) + k * .35); } return g; };
// the coarsest grid on which that reach is still so many cells wide
const level = (S, r, along, from, cells) => { const [rx, ry] = stretch(r, along, S); for (let k = from; k < 2; k++) if (Math.min(rx * LEVELS[k][0] / 2, ry * LEVELS[k][1] / S.asp) > cells) return k; return 2; };

/** In a succulent there are no ribs to lead a marking, and its two halves know little of each other. Whatever was inherited, large loose shapes stay away: they would look printed on. Red bars across it look like cuts, so red runs with the leaf */
const fleshy = (m, S) => ({ ...m, sweep: 0, twin: Math.min(m.twin, .45), mid: m.mid * .4, along: m.red > .35 && m.bias < 0 ? Math.min(m.along, -1.2) : m.along, size: Math.min(m.size, mix(.048, mix(.078, .105, smooth(.4, .8, m.inner)), clamp((m.along > 0 ? m.along : -m.along * smooth(2.5, 7, S.asp)) / 1.7) ** 1.4) * (m.air < .3 && (m.red > .35 || m.green > .1) ? .8 : 1)) });
/** The finest thing in it, in half widths: how ragged a shore may be */
const finest = m => mix(m.size, Math.max(.034, m.size / m.finer), smooth(.4, .8, m.inner));

/** How much of the blade it covers at least. Freckles in a throat are few: made to be more, they run together into letters */
const leastOf = m => m.petal ? .10 : .16;
/** Two chemistries, the finer one living inside the first and along its shores. Returns the grid and the field, above 0 where the blade is marked */
function growOne(m, S, seed) {
  // a short broad blade has room for less, so everything on it is a little finer
  const R = dice(seed), size = m.size * clamp((S.asp / 3.2) ** .5, .72, 1), grids = [], at = k => grids[k] ||= sheet(LEVELS[k], S, m.sweep), least = leastOf(m);
  // it settles on a coarse grid, where that costs little, and is finished on a finer one
  const settle = (u, k, r, along, want, steps, from) => { let G = at(k); react(G, u, r, along, want(G), finerAt(G, m), steps, least); const q = level(S, r, along, from, 1.7); if (q > k) { u = carry(G, u, at(q)); G = at(q); react(G, u, r, along, want(G), finerAt(G, m), 2, least); } return [G, u]; };
  const k1 = level(S, size, m.along, 0, 1.15), G0 = at(k1), { w, h } = G0, u0 = new Float32Array(G0.n);
  // both halves start nearly alike, as they do in a bud
  for (let y = 0; y < h; y++) for (let x = 0; x < w / 2; x++) { const a = R() - .5, b = R() - .5; u0[y * w + x] = a; u0[y * w + w - 1 - x] = a * m.twin + b * (1 - m.twin) * 2; }
  const mood = new Float32Array(54); for (let r = 0; r < 9; r++) for (let c = 0; c < 3; c++) { const a = R() * 2 - 1, b = R() * 2 - 1; mood[r * 6 + c] = a; mood[r * 6 + 5 - c] = mix(b, a, m.twin); }
  const [G, u] = settle(u0, k1, size, m.along, g => { const p = wishes(g, m, mood); for (let i = 0; i < g.n; i++) p[i] += m.bias; return p; }, 20, 1); if (m.inner < .06) return { G, u };
  const r2 = Math.max(.034, size / m.finer), k2 = Math.max(k1, level(S, r2, m.cross, 0, 1.15)), H = at(k2), f = new Float32Array(H.n), c = carry(G, u, H);
  for (let i = 0; i < H.n; i++) f[i] = c[i] * .3 + (R() - .5) * .8; for (let y = 0; y < H.h; y++) for (let x = 0; x < H.w / 2; x++) { const a = y * H.w + x, b = y * H.w + H.w - 1 - x; f[b] = mix(f[b], f[a], m.twin); }
  const want = g => { const c = carry(G, u, g), q = wishes(g, m, mood); for (let i = 0; i < g.n; i++) q[i] = q[i] * .45 + m.fill * c[i] + m.lace * (1 - c[i] * c[i]) * 1.2 - .25; return q; };
  const [I, v] = settle(f, k2, r2, m.cross, want, 12, 1), e = carry(G, u, I); for (let i = 0; i < I.n; i++) v[i] = mix(e[i] * .85, v[i], m.inner); return { G: I, u: v };
}

// ---------------------------------------------------------------- from the field to a tile
/** Lay the field on the plain blade (rows straight across), throw out crumbs, and turn it into the distance from the nearest shore */
function finish(G, u, S) {
  const W = TILE_W, H = TILE_H, N = W * H, f = new Float32Array(N), wide = new Float32Array(H), dy = S.asp / H;
  for (let y = 0, i = 0; y < H; y++) { const b = (y + .5) / H, hw = Math.max(half(S, b), .10); wide[y] = hw; for (let x = 0; x < W; x++, i++) {
    const X = (x + .5) / W * 2 - 1, t = (b + G.q - G.sweep * lean(Math.abs(X) * hw) / S.asp) / (1 + G.q), fx = clamp((X + 1) * G.w / 2 - .5, 0, G.w - 1.001), fy = clamp(t * G.h - .5, 0, G.h - 1.001), c = fx | 0, r = fy | 0, a = fx - c, e = fy - r, k = r * G.w + c;
    f[i] = (u[k] * (1 - a) + u[k + 1] * a) * (1 - e) + (u[k + G.w] * (1 - a) + u[k + G.w + 1] * a) * e; } }
  let parts = label(f, wide, dy), small = 0; for (const p of parts.list) if (p.area < (p.on ? .020 : .012)) small++;
  if (small) { for (let i = 0; i < N; i++) { const p = parts.list[parts.of[i]]; if (p.area < (p.on ? .020 : .012)) f[i] = -f[i] || (p.on ? -.1 : .1); } parts = label(f, wide, dy); }
  // distance: exact next to a shore, then handed on from cell to cell with the true size of each step
  const d = new Float32Array(N).fill(9), sgn = i => f[i] > 0;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const dx = wide[y] * 2 / W; let gx = 0, gy = 0, shore = false; const v = f[i]; if (x > 0) { gx = v - f[i - 1]; shore ||= sgn(i) !== sgn(i - 1); } if (x < W - 1) { const g = f[i + 1] - v; if (Math.abs(g) > Math.abs(gx)) gx = g; shore ||= sgn(i) !== sgn(i + 1); } if (y > 0) { gy = v - f[i - W]; shore ||= sgn(i) !== sgn(i - W); } if (y < H - 1) { const g = f[i + W] - v; if (Math.abs(g) > Math.abs(gy)) gy = g; shore ||= sgn(i) !== sgn(i + W); } if (shore) d[i] = Math.min(Math.abs(v) / (Math.hypot(gx / dx, gy / dy) + 1e-6), Math.max(dx, dy)); }
  for (const way of [1, -1]) for (let k = 0; k < N; k++) { const i = way > 0 ? k : N - 1 - k, x = i % W, y = (i - x) / W, dx = wide[y] * 2 / W, dg = Math.hypot(dx, dy), py = y - way, px = x - way; let v = d[i]; if (px >= 0 && px < W) v = Math.min(v, d[i - way] + dx); if (py >= 0 && py < H) { const j = i - way * W; v = Math.min(v, d[j] + dy); if (x > 0) v = Math.min(v, d[j - 1] + dg); if (x < W - 1) v = Math.min(v, d[j + 1] + dg); } d[i] = v; }
  for (let i = 0; i < N; i++) if (f[i] <= 0) d[i] = -d[i];
  return { d, wide, dy, parts };
}
/** Which cells hang together */
function label(f, wide, dy) {
  const W = TILE_W, N = f.length, of = new Int32Array(N).fill(-1), list = [], stack = new Int32Array(N); for (let s = 0; s < N; s++) { if (of[s] >= 0) continue; const id = list.length, on = f[s] > 0, p = { on, area: 0, edge: false, near: -1 }; let top = 0; stack[top++] = s; of[s] = id;
    while (top) { const i = stack[--top], x = i % W, y = (i - x) / W, a = wide[y] * 2 / W * dy; p.area += a; if (x === 0 || x === W - 1 || y === 0 || i + W >= N) p.edge = true; for (let e = 0; e < 4; e++) { const j = e === 0 ? (x > 0 ? i - 1 : -1) : e === 1 ? (x < W - 1 ? i + 1 : -1) : e === 2 ? i - W : i + W; if (j < 0 || j >= N) continue; if ((f[j] > 0) === on) { if (of[j] < 0) { of[j] = id; stack[top++] = j; } } else p.near = Math.max(p.near, of[j]); } }
    list.push(p); }
  return { of, list };
}
export const SHAPE = { asp: 3.6, widest: .42, tip: .5, base: .35, fat: 0 };
/** Where each piece lies (x, y in half widths from the middle of the base), how deep it is, how much longer than wide, and how far it lies along the blade (-1) or across it (+1) */
function measure({ d, wide, dy, parts }) {
  const L = parts.list, W = TILE_W; for (const p of L) Object.assign(p, { deep: 1e-3, x: 0, y: 0, xx: 0, yy: 0, xy: 0 });
  for (let y = 0, i = 0; y < TILE_H; y++) for (let x = 0; x < W; x++, i++) { const p = L[parts.of[i]], a = wide[y] * 2 / W * dy, X = ((x + .5) / W * 2 - 1) * wide[y], Y = (y + .5) * dy, v = Math.abs(d[i]); p.x += a * X; p.y += a * Y; p.xx += a * X * X; p.yy += a * Y * Y; p.xy += a * X * Y; if (v > p.deep && v < 1) p.deep = v; }
  for (const p of L) { const a = p.area || 1e-9; p.x /= a; p.y /= a; p.xx = p.xx / a - p.x * p.x; p.yy = p.yy / a - p.y * p.y; p.xy = p.xy / a - p.x * p.y; const h = Math.hypot((p.xx - p.yy) / 2, p.xy), t = (p.xx + p.yy) / 2; p.lie = (p.xx - p.yy) / (2 * t + 1e-9); p.slim = Math.sqrt((t + h) / Math.max(1e-6, t - h)); }
}
/** Two like shapes side by side with something across below or above them: once an eye has seen a face it sees nothing else */
function face({ parts }, asp) {
  for (const on of [true, false]) {
    const L = parts.list.filter(p => p.on === on && p.area > .012), eyes = L.filter(p => p.area < .5 && p.slim < 2.6 && Math.abs(p.x) > .1 && Math.abs(p.x) < .62), pairs = [];
    for (const a of eyes) if (a.x < 0) for (const b of eyes) if (b.x > 0 && Math.abs(a.x + b.x) < .16 && Math.abs(a.y - b.y) < .16 && Math.min(a.area, b.area) > .45 * Math.max(a.area, b.area)) pairs.push([a, b]);
    // rows of pairs are a pattern, one or two are a stare
    if (pairs.length && pairs.length < 3) for (const [a, b] of pairs) if (L.some(p => p !== a && p !== b && Math.abs(p.x) < .14 && p.xx > .012 && p.area < 1.2 && Math.abs(p.y - (a.y + b.y) / 2) > .12 && Math.abs(p.y - (a.y + b.y) / 2) < Math.min(1.5, asp * .6))) return true;
  }
  return false;
}
/** One way it can turn out. No two leaves of a plant start from quite the same speckle, so each marking has a few of these (v) */
function bakeOne(m, S, v) {
  if (S.fat) m = fleshy(m, S); let grown; for (let k = 0; k < 4; k++) { const { G, u } = growOne(m, S, (m.seed + v * 7919 + k * 104729) >>> 0); grown = { G, u, ...finish(G, u, S) }; measure(grown); if (!face(grown, S.asp)) break; }
  const { G, u, d, wide, parts } = grown, N = TILE_W * TILE_H, tile = new Uint8Array(N * 2); let on = 0, all = 0;
  // never too little of it, never too much: let the shores creep
  const share = s => { let a = 0, b = 0; for (let i = 0; i < N; i += 3) { const w = wide[i / TILE_W | 0]; b += w; if (d[i] > s) a += w; } return a / b; }; let creep = 0; const c0 = share(0), least = leastOf(m);
  if (c0 > .62 || c0 < least) { let lo = -.25, hi = .25; for (let k = 0; k < 9; k++) { const s = (lo + hi) / 2; if (share(s) > (c0 > .62 ? .60 : least + .02)) lo = s; else hi = s; } creep = (lo + hi) / 2; }
  for (let y = 0, i = 0; y < TILE_H; y++) for (let x = 0; x < TILE_W; x++, i++) {
    const l = x > 0 ? i - 1 : i, r = x < TILE_W - 1 ? i + 1 : i, a = y > 0 ? i - TILE_W : i, b = y < TILE_H - 1 ? i + TILE_W : i, e = (d[i] * 4 + d[l] + d[r] + d[a] + d[b]) / 8 - creep;
    tile[i * 2] = Math.round(clamp(.5 + e / (2 * REACH)) * 255); tile[i * 2 + 1] = Math.round(clamp(.5 + e / .03) * 255); all += wide[y]; on += wide[y] * tile[i * 2 + 1] / 255;
  }
  return { m, tile, cover: on / all, G, u, d, wide, parts };
}
/**
 * Let a marking grow. shape: the blade it grows on, { asp: length in half widths, widest, tip, base, fat: 1 for a succulent }. Always the same for the same numbers.
 * Two numbers to a place: r how far from the nearest shore (.5 is the shore, more is inside), g whether it is marked at all. A smooth distance
 * keeps a crisp edge however close you look, and the mipmaps of g melt the marking into its average from afar.
 */
export function bakeMark(m, shape = SHAPE, count = waysOf(m)) {
  const S = { ...SHAPE, ...shape, half: null }, all = Array.from({ length: count }, (_, v) => bakeOne(m, S, v)), cover = all.reduce((s, q) => s + q.cover, 0) / count;
  return { w: TILE_W, h: TILE_H, tiles: all.map(q => q.tile), cover, words: words(all[0], cover) };
}

// ---------------------------------------------------------------- in words
/** The colour of tissue as the eye takes it, 0..1, from its green, yellow, red and betalain. The same numbers as toneOf() in genes.js, which cannot be called from here: genes.js may come to need this file */
const seen = ([c, y, r, b], a = .1) => { const A = a < .5 ? [mix(.07, .4, a * 2), mix(2.1, 1.95, a * 2), mix(1.28, .48, a * 2)] : [mix(.4, 1.75, a * 2 - 1), mix(1.95, .92, a * 2 - 1), mix(.48, .1, a * 2 - 1)];
  return [0, 1, 2].map(i => (.9 * Math.exp(-(c * [1.42, .62, 2.05][i] + y * [.015, .26, 2.3][i] + r * A[i] + b * [.05, 2.2, .52][i]))) ** .4545); };
const HUES = [[12, 'crimson', 'rose'], [29, 'coral', 'salmon'], [42, 'orange', 'peach'], [66, 'gold', 'cream'], [100, 'lime', 'pale lime'], [170, 'green', 'pale green'], [255, 'blue', 'pale blue'], [304, 'violet', 'lilac'], [335, 'magenta', 'pink'], [361, 'crimson', 'rose']];
function hueWord([r, g, b], dyed) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, sat = d / hi, h = ((hi === r ? (g - b) / d % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  if (hi < .26) return 'black'; if (sat < .10 && !dyed) return hi > .74 ? 'white' : 'grey'; if (sat < .20 && hi > .70 && !dyed) return h < 100 ? 'cream' : h < 200 ? 'pale green' : 'white'; if (sat < .36 && hi > .76 && h > 29 && h < 72) return 'cream'; const [, deep, pale] = HUES.find(q => h < q[0]);
  if (hi < .60 && (h < 42 || h > 300)) return sat < .22 ? 'brown' : 'maroon'; if (hi < .62 && h < 74) return 'bronze'; if (hi < .78 && h < 29 && sat > .45) return 'dark red'; if (hi < .58 && h > 66 && h < 200) return 'dark green'; return sat < .42 && hi > .62 ? pale : deep;
}
/** The name of a colour from toneOf() */
export const toneWord = t => hueWord(t.map(x => x ** .4545));
const PLAIN = { white: 'pale', cream: 'pale', 'pale lime': 'pale', 'pale green': 'pale', lime: 'lime', peach: 'pale', salmon: 'pale', maroon: 'dark', brown: 'dark', bronze: 'dark', black: 'dark', 'dark green': 'dark', crimson: 'red', 'dark red': 'dark', rose: 'rosy' };
/** What the marked tissue is called: worked out from the pigments of the organ it lies on, as strong as it is drawn */
function colours(m, like) {
  const P = m.petal; if (P && !like) return m.green < -.4 ? ['white', 'pale'] : m.red > .6 ? ['a darker colour', 'dark'] : ['a deeper colour', 'deep'];
  const q = like || { chl: .5, car: .12, ant: 0, bet: 0, acid: .1 }, more = P ? 0 : Math.max(0, m.green) * K * (1 - .5 * (P ? 0 : smooth(.16, .42, like?.thick || 0)));
  if (more > .08 && m.red < .5) return more < .3 ? ['darker green', 'dark'] : ['dark green', 'dark'];
  let c = tissue(m, q); if (m.air > Math.max(.45, -m.green) && c[2] > Math.max(...c) * .55 && c[1] > c[0] * .92) return ['silver', 'silver'];   // silver is air under the skin. Where more green is lost than air gained it is cream
  if (!P) c = c.map(x => mix(x, .72, .3 * (q.wax || 0)));                                   // powder on the skin pales everything
  const w = hueWord(c, P && m.red > .2); return [w, PLAIN[w] || w];
}
/** The colour of marked tissue on this organ, as the eye takes it */
const K = .86;
export function tissue(m, q) {
  const P = m.petal, fat = P ? 0 : smooth(.16, .42, q.thick || 0), less = Math.min(0, m.green) * K, more = P ? 0 : Math.max(0, m.green) * K * (1 - .5 * fat), red = m.red * K * (P ? 1.2 : 1 - .3 * fat), bet = (q.bet || 0) > (q.ant || 0);
  // where the pattern of the older genes gathers the red, there is less of it on the open blade
  const gather = P ? 1 + less : 1 - .8 * Math.min(1, ['edge', 'vein', 'tipP', 'baseP'].reduce((s, g) => s + Math.max(0, q[g] || 0), 0));
  // red is seen first: it lies in the skin, above the green
  let c = seen([q.chl * (P ? .4 : mix(1.6, .8, smooth(.2, .6, red))) * (1 + less) + more, q.car * (1 + (P ? .85 : .6) * less) + m.gold * K, (q.ant || 0) * gather + (bet ? 0 : red), (q.bet || 0) * gather + (bet ? red * .7 : 0)], q.acid);
  if (m.air > .05) { const t = m.air * K * (.55 - .13 * fat); c = c.map((x, i) => mix(x ** 2.2, [.60, .69, .67][i] * mix(1, x ** 1.2, .6), t) ** .4545); }
  return c;
}
const a_ = w => (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w;
/** Looks at what has grown, never at the genes: how many pieces, how long and how wide they are, which way they run, where they lie */
function words({ m, G, u, d, wide, parts }, cover, like) {
  const [name, plain] = colours(m, like), fat = like?.thick > FAT, W = TILE_W, H = TILE_H; let edge = 0, edgeOn = 0, core = 0, coreOn = 0, up = 0, all = 0, mid = 0;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const X = Math.abs((x + .5) / W * 2 - 1), a = wide[y], on = d[i] > 0; if ((1 - X) * a < .10) { edge += a; if (on) edgeOn += a; } else if ((1 - X) * a > .3) { core += a; if (on) coreOn += a; } if (on) { all += a; up += a * y / H; mid += X * a * a; } }
  const on = parts.list.filter(p => p.on), sum = on.reduce((s, p) => s + p.area, 0) || 1e-6, share = f => on.reduce((s, p) => s + (f(p) ? p.area : 0), 0) / sum, count = on.length, most = Math.max(0, ...on.map(p => p.area)) / sum;
  const holes = parts.list.filter(p => !p.on && !p.edge && p.area > .012), own = new Map(); for (const h of holes) own.set(h.near, (own.get(h.near) || 0) + 1); const ringed = p => { const n = own.get(parts.list.indexOf(p)); return n && n < 3 && p.slim < 3.2; };
  const thick = on.reduce((s, p) => s + p.area * p.deep, 0) / sum, long = on.reduce((s, p) => s + p.area * Math.min(14, p.area / (Math.PI * p.deep * p.deep)), 0) / sum; up /= all || 1; mid /= all || 1;
  // which way the shores run, seen along the ribs: above 0 across the blade, below 0 along it
  let ex = 0, ey = 0; for (let y = 1; y < G.h; y++) for (let x = 1; x < G.w; x++) { const i = y * G.w + x; if (!G.on[i]) continue; ex += ((u[i] - u[i - 1]) * G.sx / G.hw[i]) ** 2 * G.hw[i]; ey += ((u[i] - u[i - G.w]) * G.sy) ** 2 * G.hw[i]; }
  const lie = Math.log2((ey + 1e-6) / (ex + 1e-6)), across = lie > .8, lengthwise = lie < -.8;
  if (edgeOn / edge > .72 && coreOn / core < .12) return `edged with ${name}`;
  if (m.petal && up < .27) return `flushed at the heart with ${name}`;
  const slim = way => share(p => p.slim > 2 && p.lie * way > .3), few = share(p => p.slim < 2.6 && p.area / (Math.PI * p.deep * p.deep) < 5);
  if (on.filter(ringed).length >= 3 && share(ringed) > .5) return `ringed with ${name}`;
  // ribs cut a marking after it has grown, on the blade itself
  if (!m.petal && (like?.veins ?? 0) < .5 && (like?.thick ?? 0) < FAT && Math.abs(m.rib) > .45) return m.rib > 0 ? `feathered with ${name}` : `veined with ${name}`;
  if (most > .55 && holes.length >= 5) return `netted with ${name}`;
  if (count >= 7 && few > .55) return thick > .12 ? `patched with ${name}` : `${m.petal ? 'freckled' : thick < .055 ? 'flecked' : 'spotted'} with ${name}`;
  if (count <= 2 && mid < .2 && coreOn / core < .75) return `painted down the middle in ${name}`;
  if (across && count >= 3 && thick > .09) return m.sweep > .5 && !fat ? `feathered with ${name}` : `banded with ${name}`;
  if (across && count >= 3 && (slim(1) > .4 || lie > 1.8)) return m.sweep > .5 && !fat ? `feathered with ${name}` : `${thick < .045 ? 'finely ' : ''}striped across in ${name}`;
  if (lengthwise && count >= 3 && (slim(-1) > .5 || lie < -2)) return `streaked with ${name}`;
  if (count <= 3 && thick > .085) return cover > .5 ? `washed with ${name}` : lie < 0 ? `marked with a broad flame of ${name}` : `marked with broad patches of ${name}`;
  if (thick > .105) return `patched with ${name}`;
  if (count >= 8 && long < 3.6) return `${thick < .055 ? 'flecked' : 'spotted'} with ${name}`;
  if (long > 6 || most > .4) return `covered in ${a_(thick < .055 ? 'fine ' + plain : plain)} maze`;
  return `marbled with ${name}`;
}
const told = new Map();
/** What the marking looks like, to follow "A shoot whose leaves are" (or "petals are"). like: an organ that carries it (its pigments and its shape), so that the words fit this very plant */
export function markWord(m, like = null) {
  const S = like ? bladeOf(like) : SHAPE, k = keyOf(m) + (like ? [...Object.values(S), ...['chl', 'car', 'ant', 'bet', 'acid', 'wax', 'edge', 'vein', 'tipP', 'baseP', 'veins', 'thick'].map(q => (like[q] || 0).toFixed(2))] : '');
  if (!told.has(k)) { if (told.size > 400) told.clear(); const q = bakeOne(m, S, 0); told.set(k, words(q, q.cover, like)); } return told.get(k);
}
export const keyOf = m => KEYS.map(k => m[k]).join() + m.seed + m.petal;
// a tile does not know how it will be coloured, so petals of many colours share theirs. Only on a succulent the colour has a say in the size, see fleshy
const DRAWN = ['rib', 'soft', 'seam', 'raise', 'heart', 'gold'], SKIN = ['green', 'red', 'air'], grownOf = (m, fat) => KEYS.map(k => DRAWN.includes(k) || !fat && SKIN.includes(k) ? '' : m[k]).join() + m.seed + m.petal;

// ---------------------------------------------------------------- for the graphics card
const six = (a, b, c, d) => { const q = x => Math.round(clamp(x) * 63); return q(a) + 64 * q(b) + 4096 * q(c) + 262144 * q(d); };
/** What a marking does to the tissue (four numbers of six bits), and how it is drawn (seven smaller ones), each a whole number that a float holds exactly. MARKED in gl/tissue.js takes them apart again */
export const packMark = m => [six((m.green + 1) / 2.2, m.red / 1.4, m.air, m.gold / .8),
  [[(m.rib + 1) / 2, 5], [m.soft, 3], [(finest(m) - .034) / .112, 3], [(m.seam + 1) / 2, 5], [m.raise, 3], [m.sweep, 2], [(m.heart + 1) / 2, 3]].reduce(([v, at], [x, bits]) => [v + Math.round(clamp(x) * (2 ** bits - 1)) * 2 ** at, at + bits], [0, 0])[0]];

const near = (list, x) => list.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a);
/** The blade of an organ, in a few steps, so that leaves of one kind share their tiles. It never changes in the life of an organ */
export const bladeOf = o => ({ asp: +(2 ** (clamp(Math.round(Math.log2(2 * o.len * (1 - (o.stalk || 0)) / Math.max(o.wid, 1e-5)) * 1.5), 1, 7) / 1.5)).toFixed(3), widest: near([.12, .42, .7], o.widest), tip: near([.05, .5, .9], o.tip), base: near([.25, .8], o.base), fat: o.thick > FAT ? 1 : 0 });
/** In how many ways one marking grows on one plant. Every organ wears two of them, see markPlace() in gl/tissue.js. Large shapes are remembered by the eye, so there are more of those */
export const PAINT = 1;      // raise it whenever markings are painted in another way: the tiles kept on disk are then painted again
export const waysOf = m => m.size > .085 ? 6 : 4; export const MOST = 120;
const baked = new Map(), codes = new Map(); let turn = 0;
function tileOf(key, m, S, v) {
  let t = baked.get(key); if (!t) { if (baked.size > 400) for (const [k, q] of baked) if (q.used < turn - 40) baked.delete(k); baked.set(key, t = { tile: bakeOne(m, S, v).tile, used: 0 }); } t.used = turn; return t.tile;
}
/** Tiles that were painted in an earlier life of the app, as layMarks() gave them out */
export function knowTiles(key, data) { const L = key.split('/'), size = TILE_W * TILE_H * 2; if (data.length === L.length * size) L.forEach((k, i) => { if (!baked.has(k)) baked.set(k, { tile: data.subarray(i * size, (i + 1) * size), used: turn }); }); }
/**
 * Give every marking on living organs its layers and write texel 14 (how strong, what it does, which layer, how it is drawn) and texel 15 (colour
 * that changes with age) of each organ. organs[i] stands in row i of d. has: the key of the set the other side already holds. null: no markings.
 */
export function layMarks(organs, d, FLOATS, has) {
  const use = new Map(), rows = []; turn++;
  organs.forEach((o, i) => {
    const k = i * FLOATS; if (o.turn) for (let j = 0; j < 4; j++) d[k + 60 + j] = o.turn[j] || 0;
    if (!o.mk || !(o.mark > 0) || o.kind && o.fate > 1.3) return; let id = codes.get(o.mk); if (id === undefined) { if (codes.size > 600) codes.clear(); codes.set(o.mk, id = { key: [grownOf(o.mk, 0), grownOf(o.mk, 1)], pack: packMark(o.mk) }); }
    // two ways on every organ. Along a shoot that grows alone the next, third, fifth and eighth leaf, which are the ones that touch, mostly start with another
    const S = bladeOf(o), n = o.i ?? i, V = waysOf(o.mk), v = (n + (n >> 3)) % V, own = id.key[S.fat] + '|' + Object.values(S).join('|') + '|';
    rows.push([k, o, id.pack, ...[v, (v + 1 + (n * 7 + (n >> 2)) % (V - 1)) % V].map(v => { const key = own + v; let u = use.get(key); if (!u) use.set(key, u = { key, m: o.mk, S, v, gi: o.gi }); return u; })]);
  });
  if (!use.size) return null; let list = [...use.values()];
  // too many at once (an old plant with very many sports): the latest borrow from the most alike of the others
  if (list.length > MOST) { list.sort((a, b) => a.gi - b.gi); const keep = list.slice(0, MOST); for (const u of list.slice(MOST)) u.as = keep.reduce((a, b) => unlike(u, b) < unlike(u, a) ? b : a); list = keep; }
  list.sort((a, b) => a.key < b.key ? -1 : 1).forEach((u, i) => u.layer = i); const key = list.map(u => u.key).join('/'), size = TILE_W * TILE_H * 2;
  for (const [k, o, p, a, b] of rows) { d[k + 56] = clamp(o.mark); d[k + 57] = p[0]; d[k + 58] = (a.as || a).layer + 256 * (b.as || b).layer; d[k + 59] = p[1];
    // one voice at a time: the older splashes, spots and stripes step back where a marking speaks
    for (const j of [36, 37, 38]) d[k + j] *= 1 - .8 * d[k + 56]; }
  let data = null; if (key !== has) { data = new Uint8Array(size * list.length); for (const u of list) data.set(tileOf(u.key, u.m, u.S, u.v), u.layer * size); }
  return { key, w: TILE_W, h: TILE_H, layers: list.length, data };
}
const unlike = (a, b) => { let s = Math.abs(Math.log(a.S.asp / b.S.asp)) + Math.abs(a.S.fat - b.S.fat) + (a.v === b.v ? 0 : .02) + (a.m.petal === b.m.petal ? 0 : 5); for (const k of KEYS) s += ((a.m[k] - b.m[k]) / (MARK[k][1] - MARK[k][0])) ** 2; return s; };
