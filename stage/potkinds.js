// The fancy pots a plant can be given: porcelain, lacquer, brass and so on. Pure JS, runs in Node.
//
// Growth collides with the pot the seed decided (pot.js), so that shape can never change. A chosen pot is a dress over it:
// the same rim, the same inside, the same height, and never wider than the old outline. What may change is the line of the
// wall below the rim, the foot, and everything the eye sees of the material.
//
//   POTS                                 [{ kind, name, note }] in the order they should stand on a shelf
//   goodPot(choice) -> choice or null    { kind, n } cleaned up, null for the pot it came in or anything unknown
//   dressPot(shape, genome, choice)      what is drawn, or null. The shape is only read
//   dressMesh(dress)                     the body, in the same arrays as potMesh().pot, with aT = [place up the wall, radius, 0, 1]
import { hash, rng, clamp, mix, smooth, profile, potBody, facet, cut, lin, leafColour } from './pot.js';
import { petalTone } from './genes.js';
import { inForm, mendedLook, PICK, ONES } from './potsets.js';

export const POTS = [
  { kind: 'china', name: 'Blue and white china', note: 'Its own leaves and flowers, painted in cobalt under the glaze' },
  { kind: 'gilded', name: 'White and gold', note: 'Bone china with a gold rim and a sprig of its own leaf' },
  { kind: 'kintsugi', name: 'Mended with gold', note: 'The pot it came in, once broken' },
  { kind: 'lacquer', name: 'Gold on lacquer', note: 'Its own silhouette in two golds, under black or red lacquer' },
  { kind: 'cloisonne', name: 'Cloisonné', note: 'Enamel between gold wires' },
  { kind: 'crystal', name: 'Crystal glaze', note: 'Crystals that grew in the glaze as it cooled' },
  { kind: 'carved', name: 'Carved celadon', note: 'Green glaze, deep in the cuts' },
  { kind: 'jasper', name: 'Jasper', note: 'Matt stoneware with white relief' },
  { kind: 'brass', name: 'Hammered brass', note: 'Old and warm' },
  { kind: 'night', name: 'Star glaze', note: 'Black glaze with silver drops, like stars' },
];
const KINDS = new Set([...POTS, ...ONES].map(p => p.kind));
/** form: one of potsets.js, or none for the outline of the pot it came in */
export const goodPot = c => c && KINDS.has(c.kind) && Number.isInteger(c.n) && c.n >= 0 && c.n < 1e6 ? { kind: c.kind, n: c.n, ...(['pot', 'dish', 'tall'].includes(c.form) ? { form: c.form } : {}) } : null;

// How each kind is built. foot: radius of the foot against the old one, high: height of the foot against the old one, waist: how far it
// draws in above the foot, round: how far up the wall the belly turns under, slim: how much narrower the wall is
const BUILD = {
  china: { foot: .88, high: 1.0, waist: .95, round: .34, slim: .02, facets: 1 },
  gilded: { foot: .88, high: 1.5, waist: .86, round: .42, slim: .03, facets: 1, flutes: .6 },
  lacquer: { foot: .90, high: 1.05, waist: .97, round: .30, slim: .015, facets: 1 },
  cloisonne: { foot: .92, high: 1.35, waist: .90, round: .36, slim: .02 },
  crystal: { foot: .84, high: .95, waist: .96, round: .46, slim: .02 },
  carved: { foot: .88, high: 1.05, waist: .95, round: .40, slim: .015 },
  jasper: { foot: .95, high: 1.7, waist: .84, round: .30, slim: .03, bead: 1 },
  brass: { foot: .82, high: .75, waist: .95, round: .50, slim: .015 },
  night: { foot: .78, high: .9, waist: .97, round: .44, slim: .015 },
  ferro: { foot: .80, high: .62, waist: .96, round: .52, slim: .005 },
  aurora: { foot: .90, high: .9, waist: .97, round: .22, slim: .01 },
  earthrise: { foot: .84, high: .70, waist: .97, round: .46, slim: .01 },
  agate: { foot: .86, high: .9, waist: .97, round: .40, slim: .01 },
};

const FORMED = { pot: {}, dish: { round: .34, foot: .86, waist: .95 }, tall: { round: .10, foot: 1.12, waist: .88 } };
/** The line of a dressed pot: [radius, height, region] from under the foot over the wall and the lip to the soil. Region as in pot.js */
function line(p, b) {
  const old = profile(p), H = p.H, ground = p.outer(-H), fh = p.footH * b.high * (1 - .25 * p.tray), P = [];
  const rf = ground * mix(b.foot, 1, p.tray * .5), rw = rf * b.waist, hw = p.wall / 2, turn = H * b.round, keep = Math.max(p.lip * 2.6, .034);
  const add = (r, y, reg) => P.push([r, y, reg]);
  add(.0008, -H + fh * .55, 3); add(rf * .70, -H + fh * .55, 3); add(rf * .80, -H + fh * .46, 3); add(rf * .835, -H + fh * .12, 3);
  add(rf * .845, -H + .0010, 3); add(rf * .855, -H, 3); add(rf * .955, -H, 3);
  // up the outside: h is the height over the ground
  const wall = h => {
    const y = h - H, u = -y / H, O = p.outer(y), near = smooth(keep, keep * 2.6, -y);
    if (h < fh) { const t = h / fh; return mix(rf, rw, smooth(.18, 1, t)) - .0022 * (1 - smooth(0, .0032, h)) - rf * .012 * (1 - smooth(0, .22, t)); }
    const t = clamp((h - fh) / turn), body = O * (1 - b.slim * near * smooth(1, .45, u));
    let r = rw + (body - rw) * Math.sin(Math.PI / 2 * t) ** .92;
    if (b.bead) for (const [at, high, wide] of [[fh * 1.16, .0050, .0058], [fh * .30, .0030, .0045]]) r += high * Math.exp(-(((h - at) / wide) ** 2));
    return Math.min(r, O + .0045);
  };
  const y1 = -hw, top = H + y1, low = fh * 1.7, N1 = 30, N2 = 104;
  for (let i = 0; i < N1; i++) { const h = low * (i / N1) ** 1.12; if (h > .0002 || i === 0) add(i ? wall(h) : rf * .972, h - H, 0); }
  for (let i = 0; i <= N2; i++) { const t = i / N2, h = mix(low, top, mix(t, t * (2 - t), .55)); add(wall(h), h - H, 0); }      // closer toward the neck, where the wall turns fastest
  // the last steps run into the old rim exactly
  for (const [r, y, reg] of old) if (reg === 1 || reg === 2) add(r, y, reg);
  return P;
}

/** Lengths along the line: 0 where the pot stands, 1 on top of the lip, more than 1 inside. */
function measure(P) {
  let stand = 0, top = 0; P.forEach(([, y, reg], i) => { if (reg === 3 && P[i][1] <= P[stand][1]) stand = i; if (y > P[top][1]) top = i; });
  const s = new Float64Array(P.length); for (let i = stand + 1; i < P.length; i++) s[i] = s[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  const S = s[top], v = Array.from(s, x => x / S), n = 128, at = new Float32Array(n * 4);
  for (let k = 0, i = stand; k < n; k++) {                                  // radius, height and lean of the wall at even steps, for painter and shaders
    const want = k / (n - 1); while (i < top - 1 && v[i + 1] < want) i++; const t = clamp((want - v[i]) / Math.max(1e-9, v[i + 1] - v[i])), dr = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l = Math.hypot(dr, dy) || 1;
    at.set([mix(P[i][0], P[i + 1][0], t), mix(P[i][1], P[i + 1][1], t), dr / l, dy / l], k * 4);
  }
  return { S, v, at, n, stand, top };
}

export function dressPot(own, genome, choice, hang = false) {
  const c = goodPot(choice); if (!c) return null; let shape = c.form ? inForm(own, c.form, hang) : own; if (c.form && !BUILD[c.kind]) shape = { ...shape, look: mendedLook(shape.look, c.form) };
  const g = genome?.v ? genome : { v: genome || {} }, seed = hash('dress', c.kind, c.n, shape.seed), b = !BUILD[c.kind] ? undefined : shape.lifted ? { ...BUILD[c.kind], foot: 1, high: 1, waist: 1, round: .02, slim: 0, flutes: 0 } : c.form ? { ...BUILD[c.kind], ...FORMED[c.form] } : BUILD[c.kind];
  const P = b ? line(shape, b) : profile(shape), m = measure(P), last = m.n - 1;
  const pick = (v, k) => { const x = clamp(v) * last, i = Math.min(last - 1, Math.floor(x)), t = x - i; return mix(m.at[i * 4 + k], m.at[i * 4 + 4 + k], t); };
  const placeOf = y => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const q = (lo + hi) / 2; if (pick(q, 1) < y) lo = q; else hi = q; } return lo * m.S; };
  const fh = b ? shape.footH * b.high * (1 - .25 * shape.tray) : shape.footH * 1.2, mid = pick(.62, 0);
  const d = {
    kind: c.kind, n: c.n, form: c.form, seed, shape, genome: g, build: b || null, P, line: m, S: m.S,
    // the flat sheet the painter works on: C metres round at the height the eye rests on, S metres up
    ref: mid, C: Math.PI * 2 * mid, radius: s => pick(s / m.S, 0), height: s => pick(s / m.S, 1), placeOf,
    // belly: from here up the wall stands steep enough to be seen from the front
    footTop: placeOf(-shape.H + fh), belly: placeOf(-shape.H + fh) , neck: placeOf(-Math.max(shape.lip * 1.55, .021)), footR: b ? shape.outer(-shape.H) * mix(b.foot, 1, shape.tray * .5) : shape.outer(-shape.H),
    R: rng(seed),
  };
  for (let v = d.footTop / d.S; v < .5; v += .004) if (pick(v, 3) > .74) { d.belly = Math.max(d.footTop + .004, v * d.S); break; }
  d.knop = 0; if (shape.lifted) { d.belly = placeOf(shape.bowl); d.knop = placeOf(shape.knop); } d.look = look(d); return d;
}

/** All of a dress that the painter needs, without functions, so that it can be handed to the worker. unpack makes it whole again. */
export const pack = d => ({ kind: d.kind, n: d.n, form: d.form, seed: d.seed, S: d.S, C: d.C, ref: d.ref, footTop: d.footTop, belly: d.belly, neck: d.neck, knop: d.knop, look: d.look, genome: { v: d.genome.v, f: d.genome.f, p: d.genome.p }, shape: { H: d.shape.H, lip: d.shape.lip, tray: d.shape.tray }, line: { at: d.line.at, n: d.line.n } });
export const unpack = q => ({ ...q, R: rng(q.seed), radius: s => { const x = clamp(s / q.S) * (q.line.n - 1), i = Math.min(q.line.n - 2, Math.floor(x)); return mix(q.line.at[i * 4], q.line.at[i * 4 + 4], x - i); } });

export function dressMesh(d) {
  const p = d.shape, { v, top } = d.line, P = d.P, m = P.length;
  if (!d.build) {                                                          // its own pot, only with a scale up the wall for the cracks
    const q = potBody(p), w = q.aT.length / 4 / m; for (let i = 0; i < m; i++) for (let j = 0; j < w; j++) q.aT[(i * w + j) * 4 + 3] = v[i]; return q;
  }
  const b = d.build, fac = b.facets && p.facets ? 1 : 0, flu = b.flutes && p.flutes ? b.flutes : 0, seg = fac ? p.facets * 22 : flu ? p.flutes * 8 : 192, H = p.H;
  const r = rng(hash('body', p.seed)), wob = [r() * 6.28, r() * 6.28, r() * 6.28], w = seg + 1, n = m * w, rad = new Float64Array(n);
  const radius = (i, a) => {
    const [r0, y, reg] = P[i], q = -y / H; let R = r0;
    // inside it is the old pot to the hair, or the soil would not fit
    if (reg === 2) return R * mix(1, facet(p, a), cut(p.H0 ? -y / p.H0 : q)) * (1 + .003 * Math.sin(a * 2 + wob[1]) * (1 - q));
    const win = reg === 0 ? cut(q) : 0; if (flu) R -= p.fluteD * flu * win * (1 - Math.abs(Math.sin(a * p.flutes / 2)) ** .9); if (fac) R *= mix(1, facet(p, a), win);
    return R * (1 + (reg === 1 ? 1 : .35) * (.0032 * Math.sin(a * 2 + wob[1] + q) + .0018 * Math.sin(a * 3 + wob[2])));
  };
  for (let i = 0; i < m; i++) for (let j = 0; j <= seg; j++) rad[i * w + j] = radius(i, (j % seg) / seg * Math.PI * 2);
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), aS = new Float32Array(n * 4), aT = new Float32Array(n * 4);
  for (let i = 0; i < m; i++) for (let j = 0; j <= seg; j++) {
    const k = i * w + j, a = j / seg * Math.PI * 2, R = rad[k], c = Math.cos(a), s = Math.sin(a), up = Math.min(m - 1, i + 1), dn = Math.max(0, i - 1);
    position[k * 3] = c * R; position[k * 3 + 1] = P[i][1]; position[k * 3 + 2] = s * R;
    // steps are uneven, so each side counts by its own length and the light runs smoothly
    const side = (x, y) => { const e = rad[y * w + j] - rad[x * w + j], f = P[y][1] - P[x][1], l = Math.hypot(e, f) || 1; return [e / l, f / l, l]; };
    const A = i > dn ? side(dn, i) : null, B = up > i ? side(i, up) : null, ka = A ? 1 / A[2] : 0, kb = B ? 1 / B[2] : 0, dr = ((A?.[0] || 0) * ka + (B?.[0] || 0) * kb) / (ka + kb), dy = ((A?.[1] || 0) * ka + (B?.[1] || 0) * kb) / (ka + kb);
    const ra = (rad[i * w + (j + 1) % seg] - rad[i * w + (j + seg - 1) % seg]) / (4 * Math.PI / seg) / R, l = 1 / (Math.hypot(dy, dr, dy * ra) || 1), no = dy * l, nu = -dr * l, nt = -dy * ra * l;
    normal[k * 3] = c * no - s * nt; normal[k * 3 + 1] = nu; normal[k * 3 + 2] = s * no + c * nt;
    aS.set([j / seg, P[i][1], P[i][2], 0], k * 4); aT.set([v[i], P[i][0], 0, 1], k * 4);
  }
  const index = new Uint32Array((m - 1) * seg * 6); let t = 0;
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < seg; j++) { const o = i * w + j, u = o + w; for (const q of [o, u + 1, o + 1, o, u, u + 1]) index[t++] = q; }
  return { position, normal, aS, aT, index };
}

// ---------------------------------------------------------------- colours
/** Of several colours the one that lets the plant speak comes first; n walks on through the rest. */
function choose(d, list, main) {
  if (d.form) return list[PICK[d.kind]?.[d.form] ?? 0];
  const leaf = leafColour(d.genome.v), r = rng(hash('colours', d.kind, d.shape.seed)), lum = c => Math.sqrt(.3 * c[0] + .59 * c[1] + .11 * c[2]);
  const s = list.map(o => { const c = lin(o[main]); return [Math.min(.4, Math.hypot(c[0] - leaf[0], c[1] - leaf[1], c[2] - leaf[2]) * .7 + Math.abs(lum(c) - lum(leaf))) + r() * .28, o]; }).sort((a, b) => b[0] - a[0]);
  return s[d.n % s.length][1];
}
const GOLD = { bright: [1.00, .69, .245], pale: [.99, .80, .44], red: [.98, .57, .22], brass: [.92, .66, .25], silver: [.90, .90, .92] };
const BANDS = [{ name: 'white' }, { name: 'cobalt', c: '#1a2a63' }, { name: 'white' }, { name: 'celadon', c: '#7fa594' }, { name: 'rose', c: '#b8566b' }, { name: 'black', c: '#17171a' }, { name: 'turquoise', c: '#3f8f96' }, { name: 'maroon', c: '#5b1722' }];
const CRYSTALS = [
  { name: 'honey', g: '#b98246', g2: '#6d3a17', c: '#f4e7c4', edge: '#d9b271', lip: '#7a4a24', halo: '#d6a463' }, { name: 'ice', g: '#ece7da', g2: '#d8cdb4', c: '#a4c8f0', edge: '#123f9a', lip: '#b3946a', halo: '#f6f2e8', glass: .42 },
  { name: 'midnight', g: '#2a3b5e', g2: '#141d38', c: '#c4d6e6', edge: '#6e93bd', lip: '#6b4c33', halo: '#3e5684' }, { name: 'jade', g: '#2f6e58', g2: '#143c30', c: '#f8efb9', edge: '#93d08c', lip: '#8f7a52', halo: '#4f9277' },
  { name: 'snow', g: '#ddd6c6', g2: '#b9ab91', c: '#c5d5df', edge: '#8fabc4', lip: '#a98d66', halo: '#ebe6da' }, { name: 'plum', g: '#6b4457', g2: '#38202f', c: '#ead9dd', edge: '#bb93a8', lip: '#76503a', halo: '#835a6d' },
];
const JASPERS = [{ c: '#6f8dae' }, { c: '#8c9f88' }, { c: '#948aa3' }, { c: '#324b74' }, { c: '#51544d' }, { c: '#a98a84' }], // grey green, sky after rain, and the olive of the north: iron in the glaze, thin on the edges and deep in the cuts
  CELADONS = [{ c: '#dfe3d6', k: [1.20, .68, .98] }, { c: '#dfe6e4', k: [1.26, .74, .78] }, { c: '#d9d5c4', k: [1.00, .78, 1.30] }];
const ENAMELS = [
  { ground: '#2a9a9b', under: '#1c2f6e', over: '#1c2f6e' }, { ground: '#1b2c6c', under: '#0e6f74', over: '#9c2a22' }, { ground: '#131316', under: '#1b2c6c', over: '#1f8a8c' }, { ground: '#e2d6b8', under: '#1f8a8c', over: '#1b2c6c' }, { ground: '#7c1c1e', under: '#152252', over: '#152252' },
];
/** What the shaders and the painter want to know: colours in light, never in screen values. coat: glaze over it, follow: how much of the relief it follows. */
function look(d) {
  const p = d.shape, r = rng(d.form ? hash('look', d.kind, d.form) : hash('look', d.seed)), v = d.genome.v || {}, tree = (v.wood ?? 0) > .55 && d.genome.f?.o;
  switch (d.kind) {
    case 'china': return {
      cool: .7, style: d.n % 3 === 1 ? 'reserve' : d.n % 3 === 2 && tree ? 'branch' : 'scroll', span: .004, coat: 1, coatRough: .03, through: .10, inside: lin('#eceff0'),
      // body, where the glaze lies deep, what cobalt takes away, bare clay at the very foot
      col: [lin('#f3f7fa'), lin('#d6e5ec'), [2.25, 1.55, .62], lin('#c9ab86')],
    };
    case 'gilded': { const b = BANDS[d.form ? PICK.gilded[d.form] : (Math.floor(r() * 2) + d.n) % BANDS.length]; return { cool: .68, band: b.c, span: .004, coat: 1, coatRough: .035, metalRough: .16, through: .42, inside: lin('#fbf6ec'), runsIn: 0, metal: GOLD.bright, metal2: GOLD.pale, col: [lin('#faf7f1'), [0, 0, 0], lin(b.c || '#ffffff')] }; }
    case 'lacquer': { const red = d.n % 2 === 1; return { moon: r() < .5, span: .005, coat: 1, coatRough: .025, metalRough: .24, follow: .35, inside: red ? lin('#1a0d0b') : lin('#5e0f0c'), metal: GOLD.bright, metal2: r() < .5 ? GOLD.pale : GOLD.red, col: red ? [lin('#6a100c'), lin('#7c1a12'), lin('#3a0906')] : [lin('#060507'), lin('#0f0b0b'), lin('#2e120c')], knob: [[.55, 0, 0, 0]] }; }
    case 'cloisonne': {
      const o = choose(d, ENAMELS, 'ground'), pt = d.genome.p ? petalTone(d.genome.p) : [.7, .2, .15], leaf = leafColour(v), pure = c => { const m = Math.max(...c), l = Math.min(...c) * .75; return c.map(x => (x - l) * m / (m - l)); }, rich = (c, k) => { const m = Math.max(...c, .05); return c.map(x => clamp((x / m) ** k * Math.min(.80, m * 1.1), .012, .82)); }, a = rich(pt, 1.25), hot = c => c[0] > c[1] * 1.3, own = rich(pure(leaf), 1), red = hot(leaf) && !hot(lin(o.ground)), jade = rich(pure(leaf).map((x, i) => mix(x, lin('#3f8a5c')[i], hot(leaf) ? .85 : .45)), 1.15), pale = a.map(x => mix(x, .80, .62));
      const same = c => Math.hypot(...lin(o.ground).map((x, i) => x - c[i])) < .16, A = same(a) ? pale : a;
      // leaves that are red stay red, for green mixed into them would only be brown. Only on red ground they are green
      return { span: .005, coat: 1, coatRough: .06, metalRough: .20, inside: lin('#1d5f66'), runsIn: 0, metal: GOLD.bright, metal2: GOLD.brass,
        enamel: { ground: lin(o.ground), under: lin(o.under), over: lin(o.over), leaf: red ? [own, own.map((x, i) => mix(x, lin('#4a1020')[i], .62))] : [jade, jade.map((x, i) => mix(x, lin('#123d2e')[i], .62))], wood: lin('#5a3220'), petal: [A, A.map(x => x * .55), pale], heart: lin('#e3b23c'), pip: lin('#c8472f'), panel: [lin('#c8472f'), lin('#2a9a9b'), lin('#e2d6b8')] } };
    }
    case 'crystal': { const c = choose(d, CRYSTALS, 'g'); return { span: .003, coat: 1, coatRough: .035, follow: .12, silk: .85, inside: lin(c.g).map((x, i) => mix(x, lin(c.g2)[i], .25)), runsIn: 1, col: [c.g, c.g2, c.c, c.lip, c.halo, c.edge].map(lin), knob: [[mix(.066, .082, r()) * (p.tray > .5 ? .8 : 1), mix(.30, .44, r()), c.glass ?? 1, .0016]] }; }
    case 'carved': { const c = CELADONS[(Math.floor(r() * 3) + d.n) % 3]; return { style: (Math.floor(r() * 2) + d.n) % 2 ? 'leaves' : 'petals', span: .007, coat: 1, coatRough: .05, follow: .8, shadow: .25, inside: lin(c.c).map((x, i) => x * Math.exp(-c.k[i] * .5)), runsIn: 0, col: [lin(c.c), c.k, lin('#a9613a')] }; }
    case 'jasper': { const c = choose(d, JASPERS, 'c'); return { span: .009, coat: .22, coatRough: .48, follow: 1, shadow: .85, sheen: .3, inside: lin(c.c).map(x => x * .92), runsIn: 0, col: [lin(c.c), lin('#f3f0e8')] }; }
    case 'brass': { const dent = p.H * mix(.052, .072, r()) * (p.tray > .5 ? 1.5 : 1), deep = mix(.8, 1.15, r()); return { dent, deep, most: 1, span: .008, coat: 0, metalRough: .25, inside: lin('#5a4222'), runsIn: 1, metal: GOLD.brass, metal2: [.40, .235, .10], col: [lin('#6a4a22'), lin('#56614c'), lin('#8b957d')], knob: [[1 / (dent * .105 * deep), 0, 0, 0]] }; }
    case 'night': { const drop = .0095 * clamp(d.S / .30, .7, 1.25), c = [['#0f3f9c', [.74, .80, .90], [.26, .52, .98]], ['#8c3208', [.98, .67, .42], [.94, .42, .16]], ['#4a22a0', [.80, .78, .92], [.58, .36, .96]]][d.n % 3]; return { drop, span: .002, coat: 1, coatRough: .035, metalRough: .20, inside: lin('#0b0c10'), runsIn: 1, metal: c[1], metal2: c[2], col: [lin('#050507'), lin('#150d0b'), c[1], [0, 0, 0], lin(c[0]), lin('#5d3219')], knob: [[drop / .7, 0, 0, 0]] }; }
    case 'ferro': return { inside: lin('#d9d5cc') };
    case 'aurora': return { inside: lin('#0c1420') };
    case 'earthrise': return { inside: lin('#0d0e12') };
    case 'agate': return { inside: lin('#1d4c55') };
    case 'kintsugi': return { span: .006, metalRough: .20, metal: GOLD.bright, metal2: GOLD.bright, most: 1, col: [] };
  }
  return {};
}
