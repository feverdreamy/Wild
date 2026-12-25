// The deeper evolution, for plants saved with v 2 and up, and for older plants from the day they wake to it (see plant.js).
//
// A plant of genes.js is one look with small moods. Here a genome also carries other looks it could have (alts), and a gene network that decides
// where on the plant and when each of them shows. The network is not fixed: its wiring drifts, whole genes are copied and take on new work, new
// links form and old ones break. So a small mistake in copying can change a whole way of growing, and the next one builds on that.
// Nothing here lists what a plant may become. It is also where beauty is guarded: see lively, grace and mend.
import { rng, hash, clamp, mix, smooth, GENES, NAMES, SKINS, HABITS, blendGene, limit, val, leafTone, petalTone, sport, crossGenome, seedGenome, thinOut, cloneG, pickChem, makeChem, skinWord, chemWord } from './genes.js';
import { FORMS, mixForm } from './forms.js';
import { newMark, bendMark, mixMark, markWord, toneWord, sit } from './marks.js';

const pos = x => x > 0 ? x : 0, r2 = x => Math.round(x * 1000) / 1000;
const MOST = 14;                                                                           // genes a network may grow to

// ---------------------------------------------------------------- what a growing tip can feel
export const SIGNALS = ['age', 'order', 'light', 'bloom', 'sap0', 'sap1', 'sap2', 'dry', 'bass', 'treble', 'moon', 'touch'];
const SI = Object.fromEntries(SIGNALS.map((s, i) => [s, i])), OUTSIDE = ['dry', 'bass', 'treble', 'moon', 'touch', 'light'];
const FEEL = { age: 2, order: 1.4, light: 1.1, bloom: 1.2, sap0: .9, sap1: .9, sap2: .9, dry: .8, bass: .8, treble: .8, moon: .6, touch: .5 };

// ---------------------------------------------------------------- what the network can do to an organ
// Every axis is a direction in which a plant may go and still be beautiful. a is about -1 to 1. v: the genes of this one organ. x: extras
// w: how often a new link finds it. up, down: what it looks like, for the notes. fl: only seen in flowers
export const AXES = {
  size: { w: 1, up: 'leaves swell', down: 'leaves shrink', do: (v, a) => { const s = Math.exp(.42 * a); v.len *= s; v.frLen *= s; } },
  slim: { w: .8, up: 'leaves narrow', down: 'leaves broaden', do: (v, a) => { v.ratio *= Math.exp(-.45 * a); v.pinT *= Math.exp(-.2 * a); } },
  curl: { w: .8, up: 'leaves curl inward', down: 'leaves arch back', do: (v, a) => { v.curl += (a > 0 ? .5 : .7 * (1 - .6 * v.thick)) * a; v.arch -= .5 * a; } },
  cup: { w: .4, up: 'leaves fold', down: 'leaves open flat', do: (v, a) => { v.cup += .32 * a; } },
  wave: { w: .7, up: 'leaves ruffle', down: null, do: (v, a) => { v.ruffle += .5 * pos(a) * (1 - v.thick); } },
  twist: { w: .5, up: 'leaves twist', down: 'leaves twist the other way', do: (v, a) => { v.twist += .75 * a * (1 - .5 * v.thick); } },
  tooth: { w: .4, up: 'leaves grow teeth', down: null, do: (v, a) => { v.teeth += .5 * pos(a); if (v.lobes >= 1) v.lobeD += .22 * a; } },
  step: { w: 1.1, up: 'it stretches', down: 'it bunches up', do: (v, a) => { v.inter *= Math.exp(.6 * a); } },
  lift: { w: .6, up: 'leaves stand up', down: 'leaves lie back', do: (v, a) => { v.open -= .26 * a; } },
  red: { w: 1.4, up: 'leaves redden', down: null, do: (v, a) => { const p = pos(a); v.ant += .85 * p; v.chl *= 1 - .32 * p; } },
  gold: { w: 1, up: 'leaves turn gold', down: null, do: (v, a) => { const p = pos(a); v.car += .5 * p; v.chl *= 1 - .52 * p; } },
  pale: { w: .8, up: 'leaves go pale', down: 'leaves darken', do: (v, a) => { v.chl *= a > 0 ? 1 - .5 * a : 1 - .45 * a; } },
  frost: { w: .7, up: 'leaves frost over', down: 'leaves shine', do: (v, a) => { v.bloom += .5 * a; v.gloss -= .25 * a; } },
  edge: { w: .8, up: 'leaf edges fill with colour', down: 'leaf edges pale', do: (v, a) => { v.eEdge += .8 * a; v.ant += .16 * pos(a); } },
  rib: { w: .8, up: 'leaf veins fill with colour', down: 'leaf veins pale', do: (v, a) => { v.eVein += .8 * a; v.ant += .14 * pos(a); } },
  dip: { w: .7, up: 'leaf tips colour', down: null, do: (v, a) => { v.eTip += .9 * pos(a); v.ant += .22 * pos(a); } },
  showy: { w: .45, up: 'leaves turn into petals', down: null, blooms: 1, do: (v, a, x) => { x.fate = Math.max(x.fate, .55 * smooth(.3, .95, a)); } },
  mark: { w: 1.1, up: 'markings deepen', down: 'markings fade', do: (v, a, x) => { x.mark += .55 * a; } },
  bud: { w: .7, up: 'side shoots come freely', down: 'side shoots wait', do: (v, a, x) => { x.bud *= Math.exp(1.3 * a); } },
  bow: { w: .5, up: 'its stem bends', down: 'its stem bends back', do: (v, a, x) => { x.bow += a; } },
  fsize: { w: .5, fl: 1, up: 'flowers grow larger', down: 'flowers grow smaller', do: (v, a) => { v.flR *= Math.exp(.24 * a); } },
  fdeep: { w: .9, fl: 1, up: 'flowers darken', down: 'flowers pale', do: (v, a, x) => { x.deep += a; } },
  fblue: { w: .8, fl: 1, up: 'flowers turn bluer', down: 'flowers turn redder', do: (v, a, x) => { x.acid += .38 * a; } },
  fmark: { w: .8, fl: 1, up: 'petals come more marked', down: 'petals come plain', do: (v, a, x) => { x.pamt = clamp(x.pamt + .6 * a); } },
  fform: { w: .5, fl: 1, up: 'petals broaden', down: 'petals narrow', do: (v, a, x) => { x.wide += a; } },
};
const AXIS = Object.keys(AXES), SKIN = NAMES.filter(k => GENES[k][5] === 'K'), BLADE = ['ratio', 'widest', 'tip', 'curl', 'cup', 'twist', 'ruffle', 'teeth', 'base', 'open'];
const blooms = g => g.v.fday < 300;

// ---------------------------------------------------------------- one step of the network, and what comes of it
export function think(net, y, sig) {
  const n = net.b.length, s = net.b.slice(), { feel, W } = net; for (let i = 0; i < feel.length; i++) { const f = feel[i]; s[f[1]] += f[2] * sig[f[0]]; }
  for (let i = 0; i < W.length; i++) { const w = W[i]; s[w[1]] += w[2] * y[w[0]]; }
  const o = new Array(n); for (let i = 0; i < n; i++) o[i] = y[i] + net.tau[i] * (Math.tanh(1.35 * s[i]) - y[i]); return o;
}
/** How far each axis is pushed: { axis: amount }. Other looks are axes too, named alt0, alt1 .. */
export function pushes(net, y, amp = 1) { const a = {}, D = net.does; for (let i = 0; i < D.length; i++) { const d = D[i]; a[d[1]] = (a[d[1]] || 0) + d[2] * y[d[0]]; } for (const k in a) a[k] = Math.tanh(a[k]) * amp * 1.25; return a; }

/** The genome as one organ reads it: its own genes, moved by the network. Other looks switch over softly but fully, so two palettes never hang half way for long. */
export function express(g, y, amp = 1, a = pushes(g.net, y, amp)) {
  const v = { ...g.v }, x = { ...g.x, fate: 0, mark: g.x.amt, bud: 1, bow: 0, deep: 0, acid: 0, wide: 0, look: null }, e = { ...g, v, x, of: g };
  g.alts.forEach((alt, i) => {
    const t = smooth(.12, .72, a['alt' + i] || 0); if (t < .001) return;
    if (alt.kind === 'skin') { for (const k of SKIN) v[k] = blendGene(k, v[k], alt.v[k], t); if (t > .5) x.look = alt; }
    else if (alt.kind === 'leaf') { for (const k of BLADE) v[k] = blendGene(k, v[k], alt.v[k], t * alt.t); v.len *= mix(1, alt.s, t); }
    else if (alt.kind === 'chem') e.p = mixForm(e.p, alt.p, t);
    else if (alt.kind === 'mark') { x.mark0 = alt.m; x.markT = t; }
  });
  for (const k in a) if (AXES[k]) AXES[k].do(v, a[k], x);
  for (let i = 0; i < TOUCHED.length; i++) { const [k, lo, hi] = TOUCHED[i], y = v[k]; if (y < lo) v[k] = lo; else if (y > hi) v[k] = hi; }
  if (x.markT > .5) { x.mk = x.mark0; x.mark = Math.max(x.mark, .7) * smooth(.5, .8, x.markT); } else { x.mk = g.x.mark; x.mark *= 1 - smooth(.2, .5, x.markT || 0); }
  x.mark = x.mk ? clamp(x.mark) : 0; x.wears = x.mk; if (x.mark > .02 && !(x.mk = sit(x.mk, v))) x.mark = 0;
  if (x.deep || x.acid) { const p = e.p === g.p ? e.p = { ...g.p } : e.p, s = Math.exp(.75 * x.deep); p.pig = p.pig.map((c, i) => i > 1 ? c * s + (i === 2 && p.pig[3] < .02 ? .10 * pos(x.deep) : 0) : c); p.acid = clamp(p.acid + x.acid); }
  if (x.wide) { const s = Math.exp(.2 * x.wide), f = e.f = { ...g.f }; f.o = { ...f.o, W: f.o.W * s }; f.i = { ...f.i, W: f.i.W * s }; }
  return e;
}
const TOUCHED = ['len', 'frLen', 'ratio', 'curl', 'cup', 'ruffle', 'twist', 'teeth', 'lobeD', 'inter', 'open', 'ant', 'chl', 'car', 'bloom', 'gloss', 'eEdge', 'eVein', 'eTip', 'flR', 'arch', 'pinT', 'widest', 'tip'].map(k => [k, GENES[k][2], GENES[k][3]]);

/** The state of a network that has just gained a gene, or lost one. */
export const fit = (y, net) => { const n = net.b.length; if (y.length === n) return y; const q = y.slice(0, n); while (q.length < n) q.push(0); return q; };
/** How this line takes the weather and the music: what makes one stretch makes another stand stout, frill or flush. */
export function moods(g, s, e) {
  const T = g.x.temper, sum = k => { let a = 0; for (const o in T) a += (s[o] || 0) * T[o][k]; return Math.tanh(a * .8); };
  return { stretch: (1.13 - .16 * e.light) * Math.exp(.34 * sum('stretch')), stout: Math.exp(.3 * sum('stout')), frill: .55 * pos(sum('frill')), tan: (e.light - .7) * .25 + s.dry * .15 + .6 * sum('tint'), big: mix(1, .8, s.dry) * Math.exp(.12 * sum('stout')) };
}

// ---------------------------------------------------------------- a shoot grown in the head: what a genome would do, without growing it
/** Forty organs of an imaginary shoot. set: signals that differ from an ordinary day. n0: how far it has grown already. amp: how freely its network speaks. y0: the state it starts from. from: the first organ wanted. saps: the sap it feels at each organ, or OWN: a trunk feels its own. */
export function rehearse(g, set = null, n = 40, n0 = 0, amp = 1, y0 = null, from = 0, saps = null) {
  const sig = new Array(SIGNALS.length).fill(0), R = rng(77), out = [], say = g.net.say; let y = y0 ? fit(y0, g.net) : g.net.b.map(() => R.n() * .3); sig[2] = .4; if (set) for (const k in set) sig[SI[k]] = set[k];
  for (let i = 0; i < n; i++) { sig[0] = 1 - 2 * Math.exp(-(i + n0) / 9); if (saps) for (let j = 0; j < 3; j++) sig[4 + j] = saps === OWN ? y[say[j]] : saps[i][j]; y = think(g.net, y, sig); if (i < from) continue; const a = pushes(g.net, y, amp * smooth(0, 6, i + n0)), e = express(g, y, 1, a); out.push(e); e.y = y; e.a = a; }
  out.sig = sig; return out;
}
const OWN = [];
const faceOf = e => { if (e.face) return e.face; const t = leafTone(e.v); return e.face = [t[0] * 3, t[1] * 3, t[2] * 3, Math.log(e.v.len) * 1.4, Math.log(e.v.ratio) * 1.1, e.v.curl * .8, e.v.ruffle * 1.6, e.x.fate * 3, e.x.mark * 1.4, e.v.eEdge * .5, e.v.eVein * .5, Math.log(e.v.inter) * .7, e.v.twist * .7, e.v.bloom]; };
const gap = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); };

/** 0 to 1: does this network do something, in an order the eye can follow? Frozen ones are dull, trembling ones are noise. The best live between. */
export function lively(net) {
  const run = eps => { const sig = new Array(SIGNALS.length).fill(0), Y = []; let y = net.b.map((_, i) => .3 * Math.sin(i * 2.4 + 1) + eps * Math.cos(i * 5)); for (let i = 0; i < 90; i++) { sig[0] = 1 - 2 * Math.exp(-i / 9); sig[2] = .4; y = think(net, y, sig); Y.push(y); } return Y; };
  const A = run(0), B = run(.02), n = net.b.length; let move = 0, shake = 0, part = 0;
  for (let r = 0; r < n; r++) { let lo = 9, hi = -9, d = 0; for (let i = 8; i < 90; i++) { lo = Math.min(lo, A[i][r]); hi = Math.max(hi, A[i][r]); d += Math.abs(A[i][r] - A[i - 1][r]); } const range = hi - lo; move += Math.min(range, 1.2); shake += range > .1 ? Math.max(0, d / 82 / range - .16) : 0; part += Math.abs(A[89][r] - B[89][r]); }
  return clamp(move / n / .8) * Math.exp(-shake / n * 9) * Math.exp(-part / n * 1.2);
}
/** Grey-brown and too dark to read: pigments that cancel each other out. */
function mud(t) { const M = Math.max(...t), m = Math.min(...t), s = (M - m) / Math.max(M, .02); return smooth(.34, .12, s) * smooth(.52, .30, M) * smooth(.03, .09, M); }
/** 0 to 1: would the shoot be good to look at? Clear colours, changes in an order, flowers that stand out from the leaves. */
export function grace(g, show = rehearse(g)) {
  let dirt = 0, jump = 0, lo = null, hi = null, was = null; const F = show.map(faceOf);
  for (const [i, e] of show.entries()) { dirt += mud(leafTone(e.v)); if (i > 4) { if (was) jump += gap(F[i], was); was = F[i]; lo = lo ? lo.map((x, k) => Math.min(x, F[i][k])) : F[i].slice(); hi = hi ? hi.map((x, k) => Math.max(x, F[i][k])) : F[i].slice(); } }
  const range = gap(lo, hi), rough = range > .3 ? jump / (F.length - 6) / range : 0, last = show[show.length - 1], T = leafTone(last.v), P = petalTone(last.p);
  const stands = blooms(g) ? smooth(.10, .34, Math.hypot(P[0] - T[0], P[1] - T[1], P[2] - T[2])) : 1;
  return Math.exp(-2.4 * dirt / show.length) * Math.exp(-7 * pos(rough - .2)) * mix(.45, 1, stands) * Math.exp(-pos(range - 7) * .2);
}
/** What a shoot of this genome looks like, remembered: the same few are looked at over and over */
const glances = new WeakMap(), glance = (g, L) => { let s = glances.get(g); if (!s) { L ||= rehearse(g); glances.set(g, s = [L.filter((_, i) => i > 3 && i % 2 === 0).map(faceOf), petalTone(L[L.length - 1].p)]); } return s; };
const firsts = new WeakMap(), first = g => { let s = firsts.get(g); if (s === undefined) { const L = rehearse(g); glance(g, L); firsts.set(g, s = grace(g, L)); } return s; };
/** How different two genomes look, shoot against shoot and flower against flower. A, B: their rehearsals, if there are any. */
export function unlike(a, b, A, B) {
  const [F, P] = glance(a, A), [G, Q] = glance(b, B); let s = 0; for (let i = 0; i < F.length; i++) s += gap(F[i], G[i]); s /= F.length; const fl = blooms(a) || blooms(b) ? 2.2 * Math.hypot(P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]) + (a.form !== b.form || !a.f.lip !== !b.f.lip ? .8 : 0) + (a.x.heart?.name !== b.x.heart?.name || a.x.heart?.way !== b.x.heart?.way ? .5 : 0) + Math.abs(Math.log(a.f.np / b.f.np)) : 0;
  return s + fl + .5 * Math.abs(Math.log(a.v.flR / b.v.flR)) + (a.v.whorl !== b.v.whorl ? .8 : 0) + Math.abs(a.x.wind - b.x.wind) * .06 + (a.x.fork > 0) * (b.x.fork > 0 ? 0 : .6);
}

// ---------------------------------------------------------------- the first network of a line
function wire(R, n) {
  const W = []; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i === j) W.push([i, i, R.r(.35, 1.25)]); else if (R() < 2.4 / n) W.push([j, i, (R() < .5 ? -1 : 1) * R.r(.5, 1.7)]);
  // one pair that chases itself round: the seed of a rhythm
  const a = Math.floor(R() * n), b = (a + 1 + Math.floor(R() * (n - 1))) % n, k = R.r(.8, 1.6); W.push([a, b, k], [b, a, -k]);
  const feel = [], used = new Set(); for (let i = 0; i < 6; i++) { const s = R.weigh(SIGNALS.filter(q => !used.has(q)), q => FEEL[q]); used.add(s); feel.push([SI[s], Math.floor(R() * n), (R() < .5 ? -1 : 1) * R.r(.6, 1.5)]); }
  return { b: Array.from({ length: n }, () => r2(R.n() * .3)), tau: Array.from({ length: n }, () => r2(R() < .3 ? R.r(.04, .10) : R.r(.14, .5))), W: tidy(W), feel: feel.map(f => [f[0], f[1], r2(f[2])]), does: [], say: [0, 1, 2].map(() => Math.floor(R() * n)) };
}
const tidy = W => { const m = new Map(); for (const [a, b, w] of W) m.set(a + ',' + b, clamp((m.get(a + ',' + b) || 0) + w, -2.2, 2.2)); return [...m].filter(([, w]) => Math.abs(w) > .06).map(([k, w]) => [...k.split(',').map(Number), r2(w)]); };
const busiest = (net, R) => { const w = net.b.map(() => .25); for (const [, to, x] of net.W) w[to] += Math.abs(x) * .3; return R.weigh(net.b.map((_, i) => i), i => w[i]); };
const link = (g, ax, R, k = 1) => { g.net.does.push([busiest(g.net, R), ax, r2((R() < .5 ? -1 : 1) * R.r(.75, 1.35) * k)]); };
const pickAxis = (g, R, only = () => true) => R.weigh(AXIS.filter(a => only(a) && (!(AXES[a].fl || AXES[a].blooms) || blooms(g)) && (a !== 'mark' || g.x.mark) && (a !== 'fmark' || g.x.pmark) && !(a === 'wave' && g.v.thick > .5)), a => AXES[a].w / (1 + g.net.does.filter(d => d[1] === a).length * 1.6));

// ---------------------------------------------------------------- other looks
/** A second palette. Not just any: one that is clearly another colour, and that stays clean on the way there. */
export function otherSkin(g, R, known = null) {
  const T = leafTone(g.v), fit = s => { const v = { ...g.v }; for (const k of SKIN) if (SKINS[s][k] !== undefined) v[k] = SKINS[s][k]; const half = {}; for (const k of SKIN) half[k] = blendGene(k, g.v[k], v[k], .5); const Q = leafTone({ ...g.v, ...v }), d = Math.hypot(Q[0] - T[0], Q[1] - T[1], Q[2] - T[2]); return smooth(.06, .22, d) * (1 - .9 * mud(leafTone({ ...g.v, ...half }))) * (1 - .8 * mud(Q)) * (known?.has(s) ? 2.2 : known?.size > 3 ? .12 : 1) + .003; };
  const s = R.weigh(Object.keys(SKINS).filter(k => k !== g.skin && !g.alts?.some(a => a.name === k)), fit), v = {}; for (const k of SKIN) v[k] = limit(k, (SKINS[s][k] ?? GENES[k][0]) + R.n() * GENES[k][1] * .5);
  for (const k of ['chl', 'ant', 'car']) v[k] *= R.r(.88, 1.12); return { kind: 'skin', name: s, v };
}
function otherLeaf(g, R) {
  const s = R.pick(Object.keys(HABITS).filter(k => k !== g.hab[0] && !HABITS[k].comp)), v = {}; for (const k of BLADE) v[k] = limit(k, val(HABITS[s], k) + R.n() * GENES[k][1]);
  if (g.v.thick < .45 && R() < .3) v.ruffle = R.r(.3, .7); return { kind: 'leaf', name: s, v, t: r2(R.r(.5, .85)), s: r2(R.r(.7, 1.2)) };
}
function otherChem(g, R) { const c = pickChem(g.form, leafTone(g.v), R, g.chem); return { kind: 'chem', name: c.n, p: makeChem(c, g.form, R) }; }
/** Another colour for the inner petals, or for whichever petals keep to it (way, see flower.js): one that sings against the outer ones, and is no murky one itself. */
function heartOf(g, R) { let c; for (let i = 0; i < 5; i++) { c = pickChem(g.form, petalTone(g.p), R, g.chem); const t = petalTone(c), M = Math.max(...t) ** .4545; if (M > .78 || 1 - (Math.min(...t) / Math.max(...t)) ** .4545 > .5) break; } return { kind: 'chem', name: c.n, p: makeChem(c, g.form, R) }; }
/** What is plainest about a leaf of shape v beside one of shape w. Null: nothing is. */
function shapeWord(v, w) {
  const r = Math.log(v.ratio / w.ratio), d = k => v[k] - w[k], L = [[-r / .4, v.ratio < .16 ? 'grow narrow as ribbons' : 'grow narrow'], [r / .4, v.ratio > .62 ? 'grow round' : 'grow broad'], [v.ruffle > .2 ? d('ruffle') / .2 : 0, 'come ruffled'], [v.twist > .2 ? d('twist') / .35 : 0, 'come twisted'],
    [v.curl > .1 ? d('curl') / .4 : 0, 'curl inward'], [v.curl < -.1 ? -d('curl') / .4 : 0, 'arch back'], [v.cup > .3 ? d('cup') / .3 : 0, 'fold like boats'], [v.widest > .58 ? d('widest') / .16 : 0, 'grow like spoons'], [v.widest < .36 ? -d('widest') / .16 : 0, 'grow broad at the foot'], [v.teeth > .2 ? d('teeth') / .25 : 0, 'grow teeth']].sort((a, b) => b[0] - a[0]);
  return L[0][0] > .8 ? 'leaves ' + L[0][1] : null;
}
const reshaped = (a, w) => { const v = {}; for (const k of BLADE) v[k] = blendGene(k, w[k], a.v[k], a.t); return v; };
/** Flowers that could have a lip: a few free petals round an open middle. */
const lippable = f => !f.spiral && f.n < 7 && f.np < 9 && f.nod < .5 && !f.spur.n && !f.twoTone && !f.ca.petaloid;
// how often, and what it changes on that petal
const LIPS = {
  wide: [3, { L: 1.12, W: 1.0, widest: .7, tip: -.25, base: .3, curl: -1.05, cup: .75, ruffle: .55 }], fringed: [1.4, { L: 1.05, W: .95, widest: .74, tip: -.1, base: .3, curl: -.8, cup: .7, ruffle: .4, teeth: 1 }],
  slipper: [1.6, { L: .92, W: .86, widest: .62, tip: -.35, base: .45, curl: 1.15, cup: 2.1, ruffle: .04, tilt: 1.35 }], ribbon: [1, { L: 1.75, W: .36, widest: .5, tip: .35, base: .4, curl: -.95, cup: .5, ruffle: .3, twist: .7 }], pointed: [1.4, { L: 1.2, W: .74, widest: .42, tip: .75, base: .35, curl: -1.2, cup: .8, ruffle: .35 }],
};
/** The gift of orchids: one petal grown into a lip, the threads into a short column, and the markings gathered on the lip. */
function giveLip(g, R) {
  const f = g.f, x = g.x, k = R.weigh(Object.keys(LIPS).filter(k => k !== f.lo?.k), k => LIPS[k][0]); f.lip = r2(R.r(.7, 1)); f.lo = { ...f.i, tilt: 1, twist: 0, ...LIPS[k][1], k }; for (const q of ['L', 'W', 'widest', 'cup', 'ruffle']) f.lo[q] = r2(f.lo[q] * R.r(.86, 1.16)); f.nect = f.co.n = 0; f.nod = Math.min(f.nod, .1); f.face = .95; f.st = { ...f.st, n: 3, L: .2, W: .08, a: .32, b: .28, aL: .6, hinge: 0, bend: 0, curl: .3, th: .8, r: .02 }; f.ca = { ...f.ca, n: 1, L: .22, W: .10, a: .15, ov: .6, lobes: 0, lobeD: 0, r: 0, stalk: .1, curl: .8, pod: 0 };
  x.pmark ||= newMark(R, markOn(g, true)); x.pamt = Math.max(x.pamt, r2(R.r(.8, 1))); if (R() < .7) x.heart = { ...heartOf(g, R), way: 'lip' };
}
// what a shoot is told to bloom like, when its flowers change kind
const LIKE = { hellebore: 'hellebores', lotus: 'lotuses', rose: 'roses', camellia: 'camellias', cactusDahlia: 'dahlias', waterlily: 'water lilies', clematis: 'clematis', lily: 'lilies', trumpet: 'trumpets', bell: 'bells', columbine: 'columbines', passion: 'passion flowers', daisy: 'daisies', cone: 'coneflowers', poppy: 'poppies', anemone: 'anemones', cherry: 'cherry blossom', doubleCherry: 'double cherry blossom', pink: 'pinks', iris: 'irises', fuchsia: 'fuchsias', star: 'stars' };
export const altWord = (a, g) => a.kind === 'skin' ? `leaves ${/ with | along |flecked|splashed/.test(skinWord(a.name)) ? 'come' : 'turn'} ${skinWord(a.name)}` : a.kind === 'leaf' ? shapeWord(reshaped(a, g.v), g.v) || 'leaves take another shape' : a.kind === 'chem' ? `flowers turn ${chemWord(a.name)}` : `leaves come ${markSaid({ ...g, x: { mark: a.m } }, false)}`;
const markOn = (g, petal) => ({ fat: petal ? .06 : g.v.thick, petal, tone: petal ? petalTone(g.p) : leafTone(g.v), size: petal ? (g.f.lo || g.f.o).W * g.v.flR / 2 : g.v.len * g.v.ratio / 2, full: petal && g.f.np > 14 && g.f.o.W > .45 });
/** What its marking looks like on a leaf or petal of its own shape and colour. */
function markSaid(g, petal) {
  const v = g.v, o = g.f?.o, p = g.p; return markWord(petal ? g.x.pmark : sit(g.x.mark, v) || g.x.mark, petal && o ? { len: o.L, wid: o.W, stalk: o.stalk, widest: o.widest, tip: o.tip, base: .25, thick: .06, chl: p.pig[0], car: p.pig[1], ant: p.pig[2], bet: p.pig[3], acid: p.acid, edge: p.pat.edge, vein: p.pat.vein, tipP: p.pat.tip, baseP: p.pat.base }
    : { len: v.len, wid: v.len * v.ratio, stalk: v.stalk, widest: v.widest, tip: v.tip, base: v.base, thick: v.thick, chl: v.chl, car: v.car, ant: v.ant, bet: v.bet, acid: v.acid, edge: v.eEdge, vein: v.eVein, tipP: v.eTip, baseP: v.eBase });
}

/** Colour that changes with age. Leaves [red, yellow, green withheld, how long]; petals [red, yellow, share lost, acidity]. */
const youngLeaf = R => { const k = R.weigh(['coral', 'wine', 'gold', 'milk'], x => ({ coral: 3, wine: 2, gold: 1.6, milk: 1 })[x]); return { k, t: { coral: [R.r(.45, .9), R.r(.15, .4), R.r(.6, .9)], wine: [R.r(.9, 1.6), .05, R.r(.35, .7)], gold: [R.r(0, .12), R.r(.3, .6), R.r(.55, .85)], milk: [R.r(.02, .15), .02, R.r(.93, .97)] }[k].concat(R.r(1.4, 4)).map(r2) }; };
const oldPetal = R => { const k = R.weigh(['blush', 'fade', 'blue', 'gild'], x => ({ blush: 2.4, fade: 1.6, blue: 1.4, gild: 1 })[x]); return { k, t: { blush: [R.r(.35, .9), 0, 0, R.r(-.15, .1)], fade: [0, 0, R.r(.55, .85), 0], blue: [R.r(.05, .25), 0, 0, R.r(.3, .6)], gild: [0, R.r(.3, .6), R.r(.2, .5), 0] }[k].map(r2) }; };
const YOUNG = { coral: 'coral', wine: 'wine red', gold: 'golden', milk: 'milk white' }, OLD = { blush: 'blush as they age', fade: 'fade to white', blue: 'turn blue as they age', gild: 'turn gold as they age' };

// ---------------------------------------------------------------- kinds of change. Every line has its own leanings, and its own way of being moved by the world
const FAMILIES = ['colour', 'leaf', 'flower', 'mark', 'net', 'body', 'sense'];
const leanings = R => Object.fromEntries(FAMILIES.map(f => [f, r2(R.n() * .55)]));
/** What each thing from outside does to the size and build of this line, and which kinds of change it wakes. One line's tonic is another's brake. */
const temperOf = R => { const o = {}; for (const s of OUTSIDE) o[s] = { stretch: r2(R.n()), stout: r2(R.n()), frill: r2(R.n()), tint: r2(R.n()), wake: Object.fromEntries(FAMILIES.map(f => [f, r2(R.n() * .9)])) }; return o; };

/** Give a genome of the old kind a network, other looks and the rest. Same genome and seed, same result. gentle: what it already looks like stays its ordinary look. */
export function lift(g0, seed, gentle = false) {
  if (g0.net) return g0; const R = rng(hash('lift', seed)), g = cloneG(g0);
  g.alts = []; g.x = { amt: 0, pamt: 0, mark: null, pmark: null, young: null, old: null, heart: null, fork: 0, wind: 0, coil: 0, lean: leanings(R), temper: temperOf(R) };
  let best = null, top = -1; const n = 7 + Math.floor(R() * 3); for (let i = 0; i < 12; i++) { const net = wire(R, n), s = lively(net) + .04 * R(); if (s > top) { top = s; best = net; } } g.net = best;
  g.alts.push(otherSkin(g, R)); if (R() < .4) g.alts.push(otherSkin(g, R)); if (R() < .55 && g.v.comp < .4) g.alts.push(otherLeaf(g, R)); if (blooms(g) && R() < .8) g.alts.push(otherChem(g, R));
  g.alts.forEach((_, i) => link(g, 'alt' + i, R, 1.1));
  if (R() < (gentle ? .3 : .55)) { g.x.mark = newMark(R, markOn(g, false)); g.x.amt = gentle ? 0 : r2(R.r(.35, 1)); if (gentle || R() < .6) link(g, 'mark', R, 1.2); }
  if (blooms(g) && R() < (gentle ? 0 : .38)) { g.x.pmark = newMark(R, markOn(g, true)); g.x.pamt = r2(R.r(.5, 1)); }
  if (R() < (gentle ? .2 : .55)) g.x.young = youngLeaf(R); if (blooms(g) && R() < .4) g.x.old = oldPetal(R); if (!gentle && g.f.np > 12 && R() < .4) g.x.heart = heartOf(g, R);
  if (!gentle && blooms(g)) { const r = R(); if (r < .3 && lippable(g.f)) giveLip(g, R); else if (r > .87 && !g.f.twoTone) g.x.heart = { ...heartOf(g, R), way: R() < .5 ? 'half' : 'turn' }; }
  if (!gentle) { if (g.v.inter > .012 && R() < .1) g.x.fork = r2(R.r(.03, .09)); if (R() < .16) { g.x.wind = r2(R.r(3, 11) * (g.v.wood > .5 ? .8 : 1)); g.x.coil = r2(R.r(9, 24)); } }
  for (let i = 0, m = 3 + Math.floor(R() * 4); i < m; i++) link(g, pickAxis(g, R), R);
  return settle(g, R);
}
/** The look of a first network is tried out, and calmed or swapped until the shoot it would grow has grace. */
function settle(g, R) {
  mend(g); let s = grace(g), best = g; for (let i = 0; i < 6 && s < .72; i++) { const q = cloneG(g); if (i < 3) { q.net.does = q.net.does.map(([r, a, w]) => [Math.floor(R() * q.net.b.length), a, R() < .5 ? w : -w]); } else { q.net.does = best.net.does.map(([r, a, w]) => [r, a, r2(w * .7)]); } mend(q); const z = grace(q); if (z > s) { s = z; best = q; } }
  return best;
}
/** Things that spoil a plant are put right, whatever mutation did. */
export function mend(g) {
  const v = g.v, x = g.x; for (const k of NAMES) v[k] = limit(k, v[k]);
  if (v.thick > .45) { v.ruffle = Math.min(v.ruffle, .3); v.lobeD = Math.min(v.lobeD, .1); }                // fat leaves do not frill
  if (v.inter > .008 && v.comp < .4) v.len = Math.min(v.len, 26 * v.inter / Math.max(.12, Math.min(1, v.whorl > 1 ? .5 : 1)) + .16);      // a stem carries leaves it has room for
  if (mud(leafTone(v)) > .35) { if (v.ant > .5) v.chl *= .62; else { v.car *= .7; v.chl = Math.max(v.chl, .75); } }
  const T = leafTone(v), P = petalTone(g.p); if (blooms(g) && Math.hypot(P[0] - T[0], P[1] - T[1], P[2] - T[2]) < .12) { if (T[0] + T[1] + T[2] > 1) { g.p.pig[2] += g.p.pig[3] > .05 ? 0 : .8; g.p.pig[3] *= 1.8; } else g.p.pig = g.p.pig.map(c => c * .25); }
  if (g.f.st.n > 60) g.f.st.n = 60; if (g.f.np > 90) g.f.np = 90; x.amt = clamp(x.amt); x.pamt = clamp(x.pamt); x.fork = clamp(x.fork, 0, .14); x.wind = clamp(x.wind, 0, 13);
  if (g.f.lip && !lippable(g.f)) { g.f.lip = 0; delete g.f.lo; } if (x.heart?.way === 'lip' && !g.f.lip) x.heart = null;
  if (x.wind && v.inter < .008) x.wind = Math.min(x.wind, 3); return g;
}

// ---------------------------------------------------------------- copying mistakes
/** Small ones, in many buds: genes a little off, the network a little rewired, a marking a little changed. */
export function drift2(g, R, amt = .4) {
  const q = cloneG(g), net = q.net; q.sport = q.note = null;
  for (let i = 0; i < 6; i++) { const k = R.pick(NAMES); if (GENES[k][1]) q.v[k] = limit(k, GENES[k][4] === 'l' ? q.v[k] * Math.exp(R.n() * GENES[k][1] * amt) : q.v[k] + R.n() * GENES[k][1] * amt); }
  for (let i = 0; i < 3; i++) { const w = R.pick(net.W); w[2] = r2(clamp(w[2] + R.n() * .22, -2.2, 2.2)); } const d = R.pick(net.does); d[2] = r2(clamp(d[2] + R.n() * .2, -1.8, 1.8)); const j = Math.floor(R() * net.tau.length); net.tau[j] = r2(clamp(net.tau[j] * Math.exp(R.n() * .2), .03, .6));
  q.p.pig = q.p.pig.map(x => x * (1 + .06 * R.n())); if (q.x.mark && R() < .5) q.x.mark = bendMark(q.x.mark, R, .15, markOn(q, false)); const f = R.pick(FAMILIES); q.x.lean[f] = r2(clamp(q.x.lean[f] + R.n() * .3, -1.5, 1.5)); return mend(q);
}

const HOW = {
  /** Its everyday colours move to another palette. */
  skin(q, R, c) { const a = otherSkin(q, R, c.known); for (const k of SKIN) q.v[k] = blendGene(k, q.v[k], a.v[k], R.r(.8, 1)); q.skin = a.name; return `whose leaves are ${skinWord(a.name)}`; },
  /** The look it kept hidden becomes the everyday one, and the other way round. */
  swap(q, R) { const L = q.alts.filter(a => a.kind === 'skin'); if (!L.length) return null; const a = R.pick(L), was = {}; for (const k of SKIN) { was[k] = q.v[k]; q.v[k] = a.v[k]; } a.v = was; const n = a.name; a.name = q.skin; q.skin = n; return `whose leaves are ${skinWord(n)}`; },
  cream(q, R) { if (R() < .5) { q.v.sector = R.r(.5, .95); return 'whose leaves are splashed with cream'; } q.v.eEdge = -R.r(.8, 1); q.v.chl *= 1.05; return 'whose leaves have white edges'; },
  young(q, R) { if (q.x.young && R() < .3) { q.x.young = null; return 'whose new leaves come green'; } q.x.young = youngLeaf(R); return `whose new leaves come ${YOUNG[q.x.young.k]}`; },
  hidden(q, R, c) { const k = R.weigh(['skin', 'leaf', 'chem', 'mark'], x => ({ skin: 2, leaf: q.v.comp > .4 ? 0 : 1.2, chem: blooms(q) ? 1.4 : 0, mark: .9 })[x]), a = k === 'skin' ? otherSkin(q, R, c.known) : k === 'leaf' ? otherLeaf(q, R) : k === 'chem' ? otherChem(q, R) : { kind: 'mark', m: newMark(R, markOn(q, false)) };
    let i = q.alts.length; if (i >= 5) { const same = q.alts.map((b, j) => [b, j]).filter(([b]) => b.kind === k); i = same.length ? R.pick(same)[1] : Math.floor(R() * 5); q.net.does = q.net.does.filter(d => d[1] !== 'alt' + i); } q.alts[i] = a; link(q, 'alt' + i, R, 1.25); return ['alt' + i]; },
  /** A gene of the network learns to move something new. */
  link(q, R) { const a = pickAxis(q, R); if (q.net.does.length > 13) q.net.does.splice(Math.floor(R() * q.net.does.length), 1); link(q, a, R, 1.25); return [a]; },
  /** The network keeps other time: some links stronger, one new, one gone. */
  rhythm(q, R) { const net = q.net, n = net.b.length; for (let i = 0; i < 4; i++) { const w = R.pick(net.W); w[2] = r2(clamp(w[2] * R.r(.2, 1.7) + R.n() * .5, -2.2, 2.2)); } net.W.push([Math.floor(R() * n), Math.floor(R() * n), r2((R() < .5 ? -1 : 1) * R.r(.6, 1.6))]); net.W = tidy(net.W); const j = Math.floor(R() * n); net.tau[j] = r2(clamp(net.tau[j] * (R() < .5 ? R.r(.3, .6) : R.r(1.6, 2.6)), .03, .6)); return ['*']; },
  /** A gene is copied. Both do the old work for a while, then the copy, free to change, finds its own. This is how living things grew complicated. */
  copy(q, R) {
    const net = q.net, n = net.b.length; if (n >= MOST) return HOW.rhythm(q, R); const o = busiest(net, R); net.b.push(r2(net.b[o] + R.n() * .25)); net.tau.push(r2(clamp(net.tau[o] * R.r(.5, 1.8), .03, .6)));
    for (const [a, b, w] of net.W.slice()) { if (b === o) net.W.push([a === o ? n : a, n, r2(w * R.r(.6, 1.3))]); else if (a === o && R() < .6) net.W.push([n, b, r2(w * R.r(-.6, 1.1))]); } net.W.push([o, n, r2(R.r(-1.5, 1.2))]); net.W = tidy(net.W);
    for (const [s, r, w] of net.feel.slice()) if (r === o && R() < .7) net.feel.push([s, n, r2(w * R.r(-1, 1.2))]); const a = pickAxis(q, R); net.does.push([n, a, r2((R() < .5 ? -1 : 1) * R.r(.9, 1.4))]); if (R() < .5) net.does.push([n, pickAxis(q, R), r2((R() < .5 ? -1 : 1) * R.r(.6, 1.2))]); return [a]; },
  /** It begins to answer something outside. */
  sense(q, R) { const s = R.weigh(OUTSIDE, x => FEEL[x]), d = R.weigh(q.net.does, d => d[1].startsWith('alt') ? 2 : AXES[d[1]]?.fl ? .3 : 1), i = q.net.feel.findIndex(f => f[0] === SI[s]); if (i >= 0) q.net.feel.splice(i, 1); q.net.feel.push([SI[s], d[0], r2((R() < .5 ? -1 : 1) * R.r(1.4, 2.4))]); q.x.temper[s] = temperOf(R)[s]; return [d[1], s]; },
  mark(q, R) { const x = q.x; if (!x.mark) { x.mark = newMark(R, markOn(q, false)); x.amt = r2(R.r(.6, 1)); } else if (R() < .07) { x.mark = null; x.amt = 0; return 'whose leaves have lost their markings'; } else { x.mark = bendMark(x.mark, R, R.r(.5, 1), markOn(q, false)); x.amt = r2(Math.max(x.amt, R.r(.5, 1))); } return '@leaves'; },
  pmark(q, R) { const x = q.x; if (!blooms(q)) return null; x.pmark = x.pmark ? bendMark(x.pmark, R, R.r(.5, 1), markOn(q, true)) : newMark(R, markOn(q, true)); x.pamt = r2(R.r(.6, 1)); return '@petals'; },
  heart(q, R) {
    if (!blooms(q) || q.f.twoTone) return null; const way = q.f.lip ? 'lip' : q.f.np > 8 && R() < .6 ? undefined : R() < .5 ? 'half' : 'turn', h = q.x.heart = { ...heartOf(q, R), way }, w = chemWord(h.name).replace(/ with a dark eye/, ''), a = /^[aeiou]/.test(w) ? 'an' : 'a';
    return way === 'half' ? `whose flowers will be one half ${w}` : way === 'turn' ? `whose petals will take turns, every other one ${w}` : `whose flowers will have ${a} ${w} ${way || 'heart'}`; },
  lip(q, R) { if (!blooms(q) || !lippable(q.f)) return null; giveLip(q, R); const k = q.f.lo.k; return `whose flowers will grow ${k === 'slipper' || k === 'ribbon' ? `a lip like a ${k}` : `a ${k} lip, like orchids`}`; },
  /** Its flowers become another kind of flower. */
  kind(q, R) { if (!blooms(q)) return null; const k = R.pick(Object.keys(LIKE).filter(k => k !== q.form)), f = q.f = thinOut(JSON.parse(JSON.stringify(FORMS[k])), .8 * smooth(4, 14, q.v.infN)), wide = Math.exp(.14 * R.n()), ruf = R.r(.5, 1.6), curl = .15 * R.n(); for (const o of [f.o, f.i]) { o.W *= wide; o.ruffle *= ruf; o.curl += curl; } q.form = k; return `whose flowers will be like ${LIKE[k]}`; },
  old(q, R) { if (!blooms(q)) return null; q.x.old = oldPetal(R); return `whose flowers ${OLD[q.x.old.k]}`; },
  chem(q, R) { if (!blooms(q)) return null; const a = otherChem(q, R); q.p = a.p; q.chem = a.name; return `whose flowers will be ${chemWord(a.name)}`; },
  /** One of the plain jumps of genes.js, or the mistakes named there. */
  plain(q, R) { const s = sport(q, R); Object.assign(q, s); return s.note.replace(/^A shoot /, ''); },
  /** Its build changes: how leaves stand round the stem, whether it forks, winds, climbs or bunches, whether its leaves are whole. */
  body(q, R) {
    const v = q.v, x = q.x, low = v.inter < .008, k = R.weigh(['whorl', 'fork', 'wind', 'bunch', 'climb', 'divide', 'angle', 'weep'], k => ({ whorl: 1.4, fork: low || x.fork ? 0 : 1, wind: low ? .1 : 1.1, bunch: low || v.comp > .4 ? 0 : .9, climb: low ? 1.1 : 0, divide: v.thick > .4 ? 0 : .7, angle: .8, weep: v.wood > .4 && v.weep < .3 ? .5 : 0 })[k]);
    if (k === 'whorl') { const w = Math.round(v.whorl), to = w > 1 ? (R() < .6 ? 1 : w === 2 ? 3 : 2) : R() < .75 ? 2 : 3; v.whorl = to; v.plasto *= to > w ? 1.35 : .78; q.angle = to === 1 ? 137.508 : 180 / to; q.divergence = to === 1 ? 'gold' : to === 2 ? 'cross' : 'tri'; return to === 1 ? 'whose leaves come one at a time, in a spiral' : to === 2 ? 'whose leaves come in crossed pairs' : 'whose leaves come in threes'; }
    if (k === 'fork') { x.fork = r2(R.r(.04, .10)); return 'that forks as it grows'; }
    if (k === 'wind') { if (x.wind > 2 && R() < .4) { x.wind = 0; return 'that grows straight again'; } x.wind = r2(R.r(4, 11)); x.coil = r2(R.r(9, 26)); return 'that winds like a corkscrew'; }
    if (k === 'bunch') { v.inter = R.r(.0045, .0075); v.stilt = 1; v.keep = Math.min(v.keep, 40); v.nJ = Math.min(v.nJ, 8); return 'that ends in rosettes'; }
    if (k === 'climb') { v.inter = R.r(.011, .02); v.len = limit('len', v.len * .62); v.keep = Math.min(v.keep, 40); v.stemR = limit('stemR', v.stemR * .7); return 'that has begun to climb'; }
    if (k === 'divide') { if (v.comp > .4) { v.comp = 0; v.len = clamp(v.frLen * .42, .08, .3); v.lobeD = Math.min(v.lobeD, .3); return 'whose leaves are whole again'; } v.comp = R.r(.75, .95); v.pairs = R.r(3, 14); v.frLen = limit('frLen', v.len * R.r(1.3, 1.8)); v.pinL = R.r(.16, .4); v.palm = R() < .25 ? .8 : .05; v.keep = clamp(v.keep, 8, v.wood > .5 ? 10 : 20); v.thick = Math.min(v.thick, .2); v.frStalk = R.r(.12, .3); v.arch = R.r(.3, 1.3); v.roll = R.r(.4, 2); v.pinT = 1.05; return 'whose leaves divide like a fern'; }
    if (k === 'weep') { v.weep = R.r(.5, .9); return 'that weeps'; }
    q.angle += (R() < .5 ? -1 : 1) * R.r(1.5, 7); return 'whose leaves wind in a new spiral';
  },
};
const IN = { colour: { skin: 2.4, swap: 1.1, cream: .8, young: 1.2, hidden: 1.4 }, leaf: { plain: 1.6, link: 1.2, hidden: .6 }, flower: { chem: 1.4, heart: 1, old: .7, pmark: 1.2, plain: 1, link: .7, lip: .7, kind: .9 }, mark: { mark: 1 }, net: { link: 1.4, rhythm: 1.1, copy: 1.3, hidden: .8 }, body: { body: 1 }, sense: { sense: 1 } };
const OFTEN = { colour: 1.5, leaf: 1.1, flower: 1.3, mark: .9, net: 1.6, body: .7, sense: .6 }, SIDE = new Set(['skin', 'swap', 'cream', 'young', 'hidden', 'link', 'mark', 'rhythm', 'copy']);

/**
 * A sport of the new kind. Four are tried in the bud and the one that is most itself, and still has grace, is the one that grows.
 * c: { known: palettes already on this plant, told: what its other sports are already known for, feel: today's signals by name, side: only half a stem will carry it, at: how the shoot feels now, near: other genomes on the plant }
 */
export function evolve(g, R, c = {}) {
  const base = first(g), beside = c.near || [], fam = FAMILIES.filter(f => f !== 'flower' || blooms(g)), was = {};
  for (let round = 0; round < 2; round++) {                                                             // and four more, should there be nothing to see on any of them
   const tried = []; for (let i = 0, tries = 0; i < 4 && tries < 14; tries++) {
    const F = R.weigh(fam, f => { let s = g.x.lean[f]; for (const k in c.feel || {}) s += c.feel[k] * (g.x.temper[k]?.wake[f] || 0); return OFTEN[f] * Math.exp(clamp(s, -2.2, 2.2)); }), kinds = Object.keys(IN[F]).filter(k => !c.side || SIDE.has(k)); if (!kinds.length) continue;
    const kind = R.weigh(kinds, k => IN[F][k]), q = cloneG(g); q.sport = q.note = null; const said = HOW[kind](q, R, c); if (!said) continue; if (R() < .3) q.x.lean[F] = r2(clamp(q.x.lean[F] + R.r(-.2, .5), -1.5, 1.5)); mend(q); const again = typeof said === 'string' && c.told?.has(said); if (!again) i++;      // what this plant has done before counts only if nothing else comes
    const show = rehearse(q), far = unlike(g, q, null, show), good = grace(q, show), near = beside.reduce((m, o) => Math.min(m, unlike(o, q, null, show)), 9);
    const s = (again ? .1 : 1) * Math.min(far, 3) ** .6 * Math.min(1, .35 + near * .5) * Math.min(1, good / Math.max(.3, Math.min(base, .8))) ** 2 * R.r(.8, 1.2); if (typeof said === 'string' || said[1] || far > .25) { q.sport = kind; q.fam = F; tried.push([s, q, said]); }
   }
   // the best of them on which there is something to see that this plant has not shown before
   for (const [, q, said] of tried.sort((a, b) => b[0] - a[0])) if ((q.note = tell(g, q, said, { ...c, was })) && !c.told?.has(q.note.replace(/^(One side of a|A) shoot /, ''))) { glances.delete(q); return q; }      // telling may have changed it
  }
  return drift2(g, R, .8);                                                                 // a mistake nobody could see is only a small one
}

// ---------------------------------------------------------------- putting it into words
// What is said of a shoot has to be seen on it. So a saying is not read off the gene that changed. The shoot is grown in the head, as a branch, as a main stem and as one that
// goes on from where it is, each beside the shoot it came from. What is plain to see in all three is told, and of that the plainest.
/** Three kinds of days. set: signals, n: how many leaves it lays, n0: how many it has, amp: how freely its network speaks, y0: its state, saps: see rehearse, close: how near others stand. felt: weather that it and the stem below it feel all the time. at: where the shoot stands now, if that is known (feels in plant.js). */
const daysOf = (at, n0 = 0, felt = null) => at ? [[0, 1, 38], [.35, .6, 38], [-.3, 1.6, 22]].map(([l, pace, n], i) => { const s = clamp((at.L - .5) * 1.6 + l, -1, 1), set = { order: at.order, light: s }; for (const k in at.sense) if (k !== 'light') set[k] = at.sense[k] * (i ? .5 : 1); Object.assign(set, felt); return { set, n, n0: at.n, amp: at.amp[i], y0: at.y, saps: at.own ? OWN : sapsOf(at, n, pace, l, felt), close: nearBy(s), scale: at.scale }; })
  : [[{ order: .6 }, .8], [{ light: -.3, sap0: .6, sap1: -.6, sap2: .5 }, 1.05], [{ light: .4, sap0: -.6, sap1: .5, sap2: -.5 }, 1]].map(([set, amp]) => ({ set: { ...set, ...felt }, n: 38, n0, amp, y0: null, saps: null, close: 0, scale: 0 }));
const nearBy = light => 1 - smooth(.06, .5, light / 1.6 + .5);
/** The stem a young shoot grows from, as it goes on: whatever is said of the shoot has to be news beside it too. */
const homeOf = (at, g) => { const u = at?.n === 0 && at.up; return u ? { set: { ...at.sense, order: u.sig[1], light: u.sig[2] }, n: 16, n0: u.n, amp: at.amp[0], y0: u.net === g.net ? u.y : at.y, saps: u.own ? OWN : Array(16).fill(u.sig.slice(4, 7)), close: nearBy(u.sig[2]), scale: 0 } : null; };
/** What rises from the stem below: its network goes on while the shoot grows, pace steps to every leaf of the shoot. */
function sapsOf({ up, sap }, n, pace, l, felt) {
  if (!up) return Array(n).fill(sap); const { net } = up, sig = up.sig.slice(), out = []; let y = fit(up.y, net), at = up.n, due = 0; sig[2] = clamp(sig[2] + l, -1, 1); for (const k in felt) sig[SI[k]] = felt[k];
  for (let i = 0; i < n; i++) { out.push(net.say.map(r => y[r])); if (!up.still) for (due += pace; due >= 1; due--) { if (up.own) net.say.forEach((r, j) => sig[4 + j] = y[r]); sig[0] = 1 - 2 * Math.exp(-at++ / 9); y = think(net, y, sig); } } return out;
}
/** By how much all the pigments of a leaf are thinned: dark leaves stay dark but never turn black, least of all where they stand close. */
export function thinned(chl, car, ant, bet, acid, close) { const T = Math.max(...leafTone({ chl, car, ant, bet, acid })), least = mix(.19, .30, close); return T < least ? Math.log(least / .9) / Math.log(T / .9) : 1; }
/** A leaf of the head as it would come out of make() in plant.js: on its way to a petal it takes on what petals have, the weather tans and frills it, and none is black. */
function leafOf(e) {
  if (e.leaf) return e.leaf; const { v, x, p, f: { o } } = e, { tan, frill, close, scale } = e.day, k = Math.min(1, 1.25 * clamp(x.fate)), at = (a, b) => k ? mix(a, b, k) : a, L = e.leaf = { len: Math.log((v.comp > .4 ? v.frLen : v.len) * (1 - .42 * smooth(.12, .7, x.fate) * smooth(.10, .34, v.len))) + scale, ratio: at(v.ratio, o.W / o.L), curl: at(v.curl, o.curl), cup: at(v.cup, o.cup), twist: at(v.twist, 0), teeth: v.teeth * (1 - k), ruffle: clamp(at(v.ruffle, o.ruffle) + (k ? 0 : frill * (1 - v.thick))),
    widest: at(v.widest, o.widest), tip: v.tip, base: v.base, open: v.open, wax: at(v.bloom, .05), edge: at(v.eEdge, p.pat.edge), vein: at(v.eVein, p.pat.vein), tipP: at(v.eTip, p.pat.tip), mark: x.mk ? x.mark * (1 - k) : 0, fate: x.fate };
  let chl = at(v.chl, p.pig[0]), car = at(v.car, p.pig[1]), ant = at(v.ant, p.pig[2]), bet = at(v.bet, p.pig[3]); const acid = at(v.acid, p.acid); if (k < .5) { ant = Math.max(0, ant + tan * (.12 + v.ant * .5)); const s = thinned(chl, car, ant, bet, acid, close); chl *= s; car *= s; ant *= s; bet *= s; }
  L.car = car; L.ant = ant; L.tone = leafTone({ chl: chl * at(1, .67), car, ant: ant * at(1, .91), bet, acid }); return L;
}
const CALM = { tan: 0, frill: 0, close: 0, scale: 0 }, light = t => (t[0] + t[1] + t[2]) / 3, warm = t => (t[0] - t[2]) / (light(t) + .05);
/** Of every axis: what to look at on a finished leaf, how much of it the eye notices, how far it must have gone at that end to deserve its word, and whether the first leaves of any shoot are small in it. */
const LOOK = {
  size: [e => leafOf(e).len, .22, 0, 1], slim: [e => -Math.log(leafOf(e).ratio), .22], curl: [e => leafOf(e).curl, .32, .1], cup: [e => leafOf(e).cup, .2, .1], wave: [e => leafOf(e).ruffle, .16, .2], twist: [e => leafOf(e).twist, .3, .15], tooth: [e => leafOf(e).teeth, .16, .15],
  step: [e => e.v.inter > .008 ? Math.log(e.v.inter) : 0, .3], lift: [e => -e.v.open, .2], red: [e => leafOf(e).ant, .32, .3], gold: [e => leafOf(e).car, .2, .2], pale: [e => 1.6 * light(leafOf(e).tone), .2], frost: [e => leafOf(e).wax, .22, .15], edge: [e => leafOf(e).edge, .32, .15], rib: [e => leafOf(e).vein, .32, .15],
  dip: [e => leafOf(e).tipP, .32, .2], showy: [e => e.x.fate, .2, .15], mark: [e => leafOf(e).mark, .35], bud: [e => Math.log(e.x.bud), .6], bow: [e => Math.abs(e.x.bow), .4],
};
/** The same for flowers. The last words are for flowers that are all alike. */
const BLOOM = {
  fsize: [g => Math.log(g.v.flR), .16, 'larger', 'smaller'], fdeep: [g => -1.4 * light(petalTone(g.p)), .14, 'darker', 'paler'], fblue: [g => -.5 * warm(petalTone(g.p)), .16, 'bluer', 'redder'], fform: [g => Math.log(g.f.o.W), .15, 'broader', 'narrower'],
  fmark: [g => g.x.pmark ? g.x.pamt : 0, .4, 'more marked', 'plainer'],
};
/** How many flowers stand together on a stem, by and large, as inflor() in plant.js counts them. */
const spray = v => { const n = Math.max(1, Math.round(.82 * v.infN)); return v.infInter < .007 ? n : Math.min(n, Math.max(1, Math.round(.44 / Math.max(v.infInter, v.flR * mix(.95, .52, smooth(6, 26, v.infN)))))); };
/** A spike in the head: at most six of its flowers from the first to the last, as bloom() in plant.js reads them, each one step after the one before it. */
function spike(g, { set, n0, amp, y0, saps, n }) {
  const m = Math.min(n, Math.max(8, Math.round(g.v.ripe * n / 30) - n0)), L = rehearse(g, set, m, n0, amp, y0, m - 1, saps), sig = L.sig, out = [], many = spray(g.v), at = new Set(many > 1 ? [0, .2, .4, .6, .8, 1].map(u => Math.round(u * (many - 1))) : [1]); let y = L[0].y;
  sig[3] = 0; y = think(g.net, y, sig); for (let i = many > 1 ? 0 : 1; i < Math.max(2, many); i++) { sig[3] = i / Math.max(1, many - 1); y = think(g.net, y, sig); if (!at.has(i)) continue; const a = pushes(g.net, y, amp), e = express(g, y, amp, a); e.a = a; out.push(e); } return out;
}
const avg = L => L.reduce((a, b) => a + b, 0) / L.length, robust = L => L.every(x => x > 0) ? Math.min(...L) : L.every(x => x < 0) ? Math.max(...L) : 0;
/** What of one look is plain in every kind of day. [strength, 1 or -1, where] */
function plain(A, B, H, [see, eye, enough = 0, young]) {
  const a = A.map(L => L.map(see)), b = B.map(L => L.map(see)), lo = L => avg(L.slice(0, L.length / 3 | 0)), hi = L => avg(L.slice(-(L.length / 3 | 0))), rise = robust(b.map(L => hi(L) - lo(L))), old = avg(a.map(L => hi(L) - lo(L))), h = H && avg(H.map(see)), all = robust(b.flatMap((L, i) => H ? [avg(L) - avg(a[i]) - (young ? B[i][0].day.scale : 0), avg(L) - h] : avg(L) - avg(a[i]))), out = [];
  const fits = (x, up) => !enough || x * up > enough, S = b[0], waves = b.map(course);
  // the end that is no longer like the parent's is the one to name
  if (rise) { const news = Math.min(1, Math.abs(rise - old) / Math.abs(rise) * 1.4), T = avg(b.map(hi)), F = avg(b.map(lo)), up = Math.sign(rise), tip = Math.abs(T - avg(a.map(hi))) >= Math.abs(F - avg(a.map(lo))), s = Math.abs(rise) / eye * news; out.push([fits(T, up) && !(young && up < 0) ? s * (tip ? 1 : .8) : 0, up, ' toward the tip'], [fits(F, -up) && !(young && up < 0) ? s * (tip ? .8 : 1) : 0, -up, ' near its base']); }
  if (waves.every(w => w.wave < 13)) out.push([Math.min(...b.map(L => Math.max(...L) - Math.min(...L))) / eye * .8, 1, `, in waves of about ${Math.round(avg(waves.map(w => w.wave)))} leaves`]);
  if (all) out.push([fits(avg(S), Math.sign(all)) ? Math.abs(all) / eye * .9 : 0, Math.sign(all), '']); return out;
}
/** Does a row come in waves, and how long are they? */
function course(S) {
  const m = avg(S), d = S.map(x => x - m); if (avg(d.map(x => x * x)) < 1e-4) return {}; let last = 0; const L = []; d.forEach((x, i) => { const s = Math.sign(x); if (s && last && s !== last) L.push(i); if (s) last = s; });
  return L.length < 3 ? {} : { wave: Math.max(2, Math.round(2 * (L[L.length - 1] - L[0]) / (L.length - 1))) };
}
const WHEN = { dry: 'when it is dry', bass: 'when it hears deep sound', treble: 'when it hears bright sound', moon: 'under a full moon', touch: 'where it is often misted', light: 'in strong light' };
const wordFor = (g, ax, up) => ax.startsWith('alt') ? up > 0 ? altWord(g.alts[+ax.slice(3)], g) : null : (up > 0 ? AXES[ax].up : AXES[ax].down) || null;
const said1 = (w, rest) => (/^it /.test(w) ? `that ${w.slice(3)}` : /^its /.test(w) ? `whose ${w.slice(4)}` : `whose ${w}`) + (/tips$/.test(w) && rest === ' near its base' ? ', low on the shoot' : rest);
/** Could a promised change of the flowers, or of the colour of young leaves, be seen on this shoot? Where a hidden colour rules, or there is much red already, it could not. */
function shows(g, from, said, Q, P) {
  const x = g.x, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), aged = (p, [red, gold, lost, acid]) => petalTone({ ...p, pig: p.pig.map((c, i) => c * (1 - lost) + [0, gold, red, 0][i]), acid: clamp(p.acid + acid) }), every = see => Q().every(L => avg(L.map(see)) > .16);
  if (g.sport === 'heart') return every(e => far(petalTone(e.p), petalTone(x.heart.p))); if (g.sport === 'pmark') return every(e => e.x.pamt - .3); if (g.sport === 'old') return every(e => far(petalTone(e.p), aged(e.p, x.old.t)));
  if (g.sport === 'young') { const v = g.v, [red, gold, held] = (x.young || from.x.young).t; return far(leafTone(v), leafTone({ ...v, chl: v.chl * (1 - held), car: v.car + gold, ant: v.ant + red })) > .16; }
  if (/^whose flowers will (be much|lean)/.test(said)) return Q().every((L, i) => far(petalTone(L[0].p), petalTone(P()[i][0].p)) > .12); return true;
}
/** The saying for a sport, or null when there is nothing on it that could be seen. from: the genome it came from. said: words the change brought along, or [the axis it touched, what it now feels]. */
function tell(from, g, said, { side, told, at, was = {} }) {
  const who = side ? 'One side of a shoot' : 'A shoot', days = daysOf(at, side ? 12 : 0), live = (q, days) => { const m = at ? moods(q, at.sense, at.sky) : CALM; return days.map(d => { const L = rehearse(q, d.set, d.n, d.n0, d.amp, d.y0, 3, d.saps); for (const e of L) e.day = { tan: m.tan, frill: m.frill, close: d.close, scale: d.scale }; return L; }); }, T = leafTone(g.v), like = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < .2, avgTone = L => [0, 1, 2].map(i => avg(L.map(e => leafOf(e).tone[i])));
  const home = homeOf(at, from); let A, B, H, Q0; const spikes = () => Q0 ||= days.map(d => spike(g, d)), before = () => was.spikes ||= days.map(d => spike(from, d)), look = () => { A = was.shoots ||= live(from, days); B = live(g, days); if (home) [H] = was.home ||= live(from, [home]); }; 
  // the colour that is really there: other genes may have a hand in it
  const named = (T, word, want) => { const t = [0, 1, 2].map(i => avg(T.map(x => x[i]))); return !T.every(x => like(x, t)) ? null : like(t, want) ? word : toneWord(t); };      // none, if it would be another one on every kind of day
  const seen = (word, want, at) => named(B.flatMap(L => at ? [at === ' toward the tip' ? L.slice(-8) : L.slice(3, 11)] : [L.slice(3, L.length >> 1), L.slice(L.length >> 1)]).map(avgTone), word, want);
  const colour = (a, q) => !q || q === altWord(a, g) ? q : `leaves turn ${q}`, seenAs = (a, at) => colour(a, seen(altWord(a, g), leafTone(a.v), at));
  const toneIn = L => [0, 1, 2].map(i => avg(L.map(e => petalTone(e.p)[i]))), petals = (word, p, Q) => named(Q.map(toneIn), word, petalTone(p));
  // where a look shows: on all of the shoot, toward its tip, near its base, or nowhere
  const where = see => { const a = B.map(L => avg(L.slice(0, 8).map(e => +see(e)))), b = B.map(L => avg(L.slice(-8).map(e => +see(e)))), all = (L, x) => L.every(y => y > x), none = L => L.every(y => y < .4); return all(a, .6) && all(b, .6) ? '' : all(b, .8) && none(a) ? ' toward the tip' : all(a, .8) && none(b) ? ' near its base' : null; };
  if (typeof said === 'string') {
    // where a hidden colour rules the flowers, a new everyday one would never be seen: then it no longer does
    if (g.chem !== from.chem) for (const L of spikes()) g.alts.forEach((a, i) => { if (a.kind === 'chem' && L.some(e => (e.a['alt' + i] || 0) > .3)) { g.net.does = g.net.does.filter(d => d[1] !== 'alt' + i); Q0 = null; } });
    if (/^whose flowers will be /.test(said) && g.chem !== from.chem) { const w = petals(chemWord(g.chem), g.p, spikes()); if (!w) return null; said = 'whose flowers will be ' + w; }
    if (!shows(g, from, said, spikes, before)) return null;
    const see = g.sport === 'mark' && g.x.mark ? e => e.x.wears === g.x.mark && e.x.mark > .35 && e.x.fate < .4 : g.sport === 'cream' ? e => e.v.sector > .4 || e.v.eEdge < -.4 : /^whose leaves are (?!small|large)/.test(said) ? e => like(leafOf(e).tone, T) && e.x.fate < .3 : null; if (see) look(); const at = see ? where(see) : ''; if (at === null && g.skin !== from.skin) { const q = seen('', [9, 9, 9], ''), w = `whose leaves are ${q}`; return !q || told?.has(w) || like(avgTone(A.flat()), avgTone(B.flat())) ? null : `${who} ${w}`; } if (at === null) return null; if (said[0] === '@') said = `whose ${said === '@petals' && g.f.lip ? 'flowers have a lip' : said.slice(1) + ' are'} ${markSaid(g, said === '@petals')}`; return `${who} ${/tips$/.test(said) && at === ' near its base' ? said + ', low on the shoot' : said + at}`;
  }
  const [ax, sense] = said, keys = Object.keys(LOOK).filter(k => (k !== 'mark' || g.x.mark) && (k !== 'step' || g.v.inter > .008)), found = [], add = (s, k, words) => { if (s > 1.25 && words) found.push([s * (k === ax ? 2 : 1) * (told?.has(words) ? .15 : 1), words]); };
  if (sense) {                                                                             // two shoots in two kinds of weather
    const [a0, b] = [0, 1].map(x => live(g, daysOf(at, side ? 12 : 0, { [sense]: x })).map(L => L.slice(12))), diff = see => robust(b.map((L, i) => avg(L.map(see)) - avg(a0[i].map(see))));
    for (const k of keys) { const d = diff(LOOK[k][0]), w = wordFor(g, k, d); if (w) add(Math.abs(d) / LOOK[k][1], k, said1(w.replace(/^it(s)? /, (_, s) => s ? 'its ' : 'its growth '), ' ' + WHEN[sense])); }
    g.alts.forEach((a, i) => { if (a.kind === 'chem') return; const d = diff(e => e.a['alt' + i] > .56 ? 1 : 0); if (!(Math.abs(d) > .5)) return; const [t, q] = [a0, b].map(x => avgTone(x.flat())), w = d > 0 && a.kind === 'skin' ? colour(a, named(b.map(avgTone), altWord(a, g), leafTone(a.v))) : altWord(a, g); if (w) add(Math.abs(d) * 3 * (a.kind === 'skin' ? Math.min(1, Math.hypot(t[0] - q[0], t[1] - q[1], t[2] - q[2]) / .22) : 1), 'alt' + i, d > 0 ? said1(w, ' ' + WHEN[sense]) : `whose leaves lose their ${a.kind === 'skin' ? 'second colour' : 'other look'} ${WHEN[sense]}`); });
  }
  if (!found.length) {
    look(); for (const k of keys) for (const [s, up, at] of plain(A, B, H, LOOK[k])) { const w = wordFor(g, k, up); if (w) add(s, k, said1(w, at)); }
    g.alts.forEach((a, i) => {
      const k = 'alt' + i, on = L => L.map(e => (e.a?.[k] || 0) > .56 && !(a.kind === 'skin' && e.x.look !== a) && !(a.kind === 'mark' && (e.x.wears !== a.m || e.x.mark < .35))); if (a.kind === 'chem') return; const at = where(e => on([e])[0]), old = from.alts[i] === a ? avg(A.map(L => avg(L.slice(-8).map(e => +((e.a?.[k] || 0) > .56))))) : 0, old0 = from.alts[i] === a ? avg(A.map(L => avg(L.slice(0, 8).map(e => +((e.a?.[k] || 0) > .56))))) : 0;
      if (at !== null) { const news = at === ' near its base' ? 1 - old0 : at ? 1 - old : 1 - Math.max(Math.min(old, old0), H && from.alts[i] === a ? avg(on(H)) : 0); if (news < .39) return; const part = L => at === ' toward the tip' ? L.slice(-8) : at ? L.slice(3, 11) : L.slice(4), t = avgTone(A.flatMap(part)), q = avgTone(B.flatMap(part)), far = a.kind === 'skin' ? Math.min(1, Math.hypot(t[0] - q[0], t[1] - q[1], t[2] - q[2]) / .22) : 1; const mean = L => Object.fromEntries(BLADE.map(k => [k, avg(L.flatMap(part).map(e => leafOf(e)[k]))])), w = a.kind === 'leaf' ? shapeWord(mean(B), mean(A)) : a.kind === 'skin' ? seenAs(a, at) : altWord(a, g);
        if (w) add(3.2 * news * far, k, said1(w, at)); }
    });
    if (blooms(g)) {
      const P = before(), P0 = home && (was.first ||= spike(from, home)), Q = spikes(), many = spray(g.v) > 2, ends = (L, see) => see(L[L.length - 1]) - see(L[0]);
      for (const k in BLOOM) { const [see, eye, more, less] = BLOOM[k], rise = robust(Q.map(L => ends(L, see))), old = avg(P.map(L => ends(L, see))), all = robust(Q.flatMap((L, i) => (P0 ? [P[i], P0] : [P[i]]).map(p => avg(L.map(see)) - avg(p.map(see))))); if (many && rise) add(Math.abs(rise) / eye * Math.min(1, Math.abs(rise - old) / Math.abs(rise) * 1.4), k, `whose ${wordFor(g, k, rise)}, from one to the next`); if (all) add(Math.abs(all) / eye * .9, k, `whose ${k === 'fform' || k === 'fmark' ? 'petals' : 'flowers'} will be ${all > 0 ? more : less}`); }
      g.alts.forEach((a, i) => { if (a.kind !== 'chem') return; const k = 'alt' + i, on = Q.map(L => L.map(e => (e.a[k] || 0) > .5)), was = from.alts[i] === a && P.every(L => (L[L.length - 1].a[k] || 0) > .5); if (was) return; if (on.every(L => L.every(x => x))) { const w = petals(chemWord(a.name), a.p, Q); if (w) add(3, k, `whose flowers will be ${w}`); } else if (many && on.every(L => L[L.length - 1] && !L[0])) add(3.4, k, said1(altWord(a, g), ', from one to the next')); });
    }
  }
  if (!found.length) return null; found.sort((a, b) => b[0] - a[0]); return `${who} ${found[0][1]}`;
}

// ---------------------------------------------------------------- two parents
/** A seed from two plants of any kind. Beside its mixed genes it may keep its father's look and its mother's look whole, and show each where the network says. */
export function cross2(a0, b0, seed) {
  const a = lift(a0, hash(seed, 'a'), true), b = lift(b0, hash(seed, 'b'), true), R = rng(hash('cross2', seed)), q = cloneG(crossGenome(a, b, seed)), net = q.net, A = R() < .5 ? a : b, B = A === a ? b : a; q.sport = q.note = null;
  // the network comes from one side, with a piece of the other's spliced in: genes that work together stay together
  q.net = cloneG(A).net; const n = q.net.b.length, take = B.net.b.map((_, i) => i).filter(() => R() < .45).slice(0, MOST - n), at = new Map(take.map((o, i) => [o, n + i]));
  for (const o of take) { q.net.b.push(B.net.b[o]); q.net.tau.push(B.net.tau[o]); } for (const [i, j, w] of B.net.W) if (at.has(i) && at.has(j)) q.net.W.push([at.get(i), at.get(j), w]); else if (at.has(j) && i < n && R() < .3) q.net.W.push([i, at.get(j), r2(w * .7)]); for (const [s, r, w] of B.net.feel) if (at.has(r)) q.net.feel.push([s, at.get(r), w]);
  q.alts = []; q.net.does = []; const bring = (P, d, map) => { let ax = d[1]; if (ax.startsWith('alt')) { const alt = P.alts[+ax.slice(3)]; if (!alt || q.alts.length >= 5) return; let i = q.alts.findIndex(o => o.from === alt); if (i < 0) i = q.alts.push({ ...JSON.parse(JSON.stringify(alt)), from: alt }) - 1; ax = 'alt' + i; } q.net.does.push([map(d[0]), ax, d[2]]); };
  for (const d of A.net.does) if (R() < .8) bring(A, d, r => r); for (const d of B.net.does) if (at.has(d[0])) bring(B, d, r => at.get(r)); for (const alt of q.alts) delete alt.from;
  // the everyday palette of the parent that did not win, kept as a hidden look
  const other = q.skin === a.skin ? b : a; if (other.skin !== q.skin && q.alts.length < 5) { const v = {}; for (const k of SKIN) v[k] = other.v[k]; q.alts.push({ kind: 'skin', name: other.skin, v }); link(q, 'alt' + (q.alts.length - 1), R, 1.2); }
  const oc = q.chem === a.chem ? b : a; if (oc.chem !== q.chem && blooms(q) && q.alts.length < 5) { q.alts.push({ kind: 'chem', name: oc.chem, p: JSON.parse(JSON.stringify(oc.p)) }); link(q, 'alt' + (q.alts.length - 1), R, 1.1); }
  if (!q.net.does.length) link(q, pickAxis(q, R), R); q.net.W = tidy(q.net.W);
  const one = k => (R() < .5 ? a : b).x[k], x = q.x = JSON.parse(JSON.stringify(A.x)); x.mark = mixMark(a.x.mark, b.x.mark, R); x.amt = x.mark ? r2(clamp(Math.max(a.x.amt, b.x.amt) * R.r(.6, 1.1), .3, 1)) : 0; x.pmark = blooms(q) ? mixMark(a.x.pmark, b.x.pmark, R) : null; x.pamt = x.pmark ? Math.max(a.x.pamt, b.x.pamt, .4) : 0;
  for (const k of ['young', 'old', 'heart', 'fork']) x[k] = one(k); const w = R() < .5 ? a.x : b.x; x.wind = w.wind; x.coil = w.coil; for (const f of FAMILIES) x.lean[f] = R() < .5 ? a.x.lean[f] : b.x.lean[f]; for (const s of OUTSIDE) x.temper[s] = JSON.parse(JSON.stringify((R() < .5 ? a : b).x.temper[s]));
  return settle(JSON.parse(JSON.stringify(q)), R);
}
/** A seed bought from nowhere. A quarter of them are already the child of two wild plants. */
export function wild(seed) { const R = rng(hash('wild', seed)), g = seedGenome(seed); return lift(R() < .27 ? crossGenome(g, seedGenome(hash('wild', seed, 'b')), seed) : g, seed); }

// ---------------------------------------------------------------- a garden where no two are alike
const HAB = Object.keys(HABITS);
/** What a stranger would notice first about a plant, as numbers. */
export function gist(g) {
  const v = g.v, T = leafTone(v), P = blooms(g) ? petalTone(g.p) : T, h = HAB.map(k => (k === g.hab[0] ? 1 - g.hab[2] : 0) + (k === g.hab[1] ? g.hab[2] : 0));
  return [...h.map(x => x * 1.5), ...T.map(x => x * 1.6), ...P.map(x => x * 1.3), Math.log(v.len) * .5, Math.log(v.ratio) * .5, v.thick, Math.log(v.inter) * .35, v.comp, v.wood, v.weep + v.fall, v.stammer, (g.x?.amt || 0) * .7, (g.x?.wind || 0) * .06];
}
/** Of these seeds, the one least like the plants that are already there. H: the gist of each. */
export function stranger(seeds, H) {
  if (!H.length) return seeds[0]; let best = seeds[0], top = -1;
  for (const s of seeds) { const q = gist(wild(s)), d = Math.min(...H.map(h => gap(h, q))); if (d > top) { top = d; best = s; } } return best;
}
