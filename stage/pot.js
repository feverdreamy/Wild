// The pot: its shape and glaze, decided by the seed, and the meshes of pot, soil, stones, moss and ground.
// Pure JS, runs in Node. Growth collides with this shape, the renderer draws it (gl/pot.js).
// Rim centre is the origin, +Y up, the outer rim radius is about .21 to .35.
//
// potShape(seed, genome) -> the shape, with body(y) (wall without lip) and look (glaze,
// line, soil dressing)
//   soilY(shape, r) -> y                the soil before moss and crumbs
//   potMesh(shape) -> { pot, soil, moss, ground, triangles }   arrays, made once per pot

export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// The same hash and generator as genes.js, repeated here so the pot has no imports and can never make a circle with
// the grower.
export function hash(...parts) {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const t = String(p) + '|';
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995);
  }
  return (h ^ (h >>> 15)) >>> 0;
}
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.pick = list => list[Math.min(list.length - 1, Math.floor(f() * list.length))];
  return f;
}

// The fields and the order in which chance is asked must stay, so that plants that grew against a pot still fit it.
export function potShape(seed, genome) {
  const R = rng(hash('pot', seed)), v = genome.v;
  const tray = smooth(.45, .9, v.wood) * smooth(.012, .02, v.inter);   // 1: a shallow wide tray for a tree
  const hang = smooth(.1, -.5, v.upright);                             // 1: a tall pot for a plant that trails
  const H = mix(mix(R.r(.25, .36), R.r(.115, .165), tray), R.r(.5, .64), hang);
  const rim = mix(R.r(.21, .25), R.r(.29, .35), tray);
  const foot = rim * mix(R.r(.58, .8), R.r(.74, .86), tray);
  const belly = (R() < .5 ? R.r(.02, .2) : R.r(-.08, .03)) * (1 - tray * .6), bellyAt = R.r(.4, .72);
  const lip = R.r(.011, .022), flare = R() < .4 ? R.r(.008, .024) : 0, ring = R() < .22 ? R.r(.003, .006) : 0;
  const footH = R.r(.016, .034) * mix(1, .7, tray), wall = R.r(.016, .022);
  const flutes = R() < .24 ? Math.round(R.r(18, 40)) : 0, fluteD = flutes ? R.r(.006, .014) : 0;
  const facets = !flutes && R() < .22 ? Math.round(R.r(7, 12)) : 0;
  const power = Math.log(.5) / Math.log(bellyAt);

  // outer radius at height y, from 0 (rim) down to -H (ground)
  const outer = y => {
    const u = clamp(-y / H);
    let r = mix(rim, foot, u ** 1.35) + rim * belly * Math.sin(Math.PI * u ** power);
    r += flare * Math.exp(-u * 14);
    return r + lip * .55 * Math.exp(-(((u * H - lip * .8) / (lip * 1.1)) ** 2));
  };
  // the wall as if there were no rolled lip: the inside of the pot follows this
  const body = y => {
    const u = clamp(-y / H);
    return mix(rim, foot, u ** 1.35) + rim * belly * Math.sin(Math.PI * u ** power);
  };
  const shape = {
    H, rim, foot, belly, lip, flare, ring, footH, wall, flutes, fluteD, facets, outer, soil: -mix(.045, .03, tray),
        tray,
    glaze: R(), glaze2: R(), g3: R(), g4: R(), g5: R(), seed: hash('glaze', seed), body,
    // not of the pot: tells stems.js whether the skin of the plant is hairy
    hairs: v.hairs ?? 0,
  };
  shape.look = potLook(shape, v);
  return shape;
}

// Height of the soil before moss and crumbs are laid on it. The grower stands its seedling on this.
export const soilY = (pot, r) => pot.soil + .038 * Math.max(0, 1 - (r / (pot.rim - .02)) ** 2);

// ---------------------------------------------------------------- glaze
export const lin = h => [1, 3, 5].map(i => {
  const c = parseInt(h.slice(i, i + 2), 16) / 255;
  return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
});

// Each glaze is one colour at four thicknesses: the bare clay, where it breaks thin on an edge, its body, where it
// pools.
// second: what a second dip or the runs from the rim turn to. runny 0..1, crackle and specks are how often and how
// strong.
const GLAZES = {
  celadon:    { clay: '#a9835f', thin: '#c4bd9b', main: '#a3bba5', pool: '#6c9586', second: '#bccab2', gloss: .92,
      runny: .5, speck: .10, crackle: .5 },
  chun:       { clay: '#8b664a', thin: '#a58a72', main: '#9db0bd', pool: '#6b8aa8', second: '#b5aab6', gloss: .85,
      runny: .8, speck: .08 },
  tenmoku:    { clay: '#93704f', thin: '#8c4d24', main: '#2b1b13', pool: '#150e0b', second: '#55290f', gloss: 1.,
      runny: .8, speck: 0 },
  oatmeal:    { clay: '#a57e5b', thin: '#b48e68', main: '#d8cdb8', pool: '#e6ded0', second: '#c8bca3', gloss: .34,
      runny: .1, speck: .95 },
  porcelain:  { clay: '#d9cebe', thin: '#f0ebe1', main: '#ebe7de', pool: '#dde3df', second: '#e2e4e0', gloss: .95,
      runny: .1, speck: .04, crackle: .25 },
  ink:        { clay: '#97836c', thin: '#7d7264', main: '#2c3c4e', pool: '#182430', second: '#48627a', gloss: .85,
      runny: .6, speck: .08 },
  sage:       { clay: '#b09576', thin: '#b8a888', main: '#96a188', pool: '#7b8a72', second: '#aab39c', gloss: .16,
      runny: .1, speck: .55 },
  blush:      { clay: '#bf987d', thin: '#ba8a6e', main: '#d7b8a7', pool: '#e4cdbf', second: '#e5d2c5', gloss: .28,
      runny: .1, speck: .5 },
  shino:      { clay: '#a87552', thin: '#c08660', main: '#e5d9c7', pool: '#f0e8da', second: '#eee4d5', gloss: .5,
      runny: .25, speck: .5 },
  persimmon:  { clay: '#84604a', thin: '#3c2419', main: '#874024', pool: '#a3522d', second: '#5e2c1a', gloss: .7,
      runny: .4, speck: .15 },
  oxblood:    { clay: '#b0977d', thin: '#cbb096', main: '#6a211c', pool: '#3b1010', second: '#8a3226', gloss: .96,
      runny: .7, speck: 0 },
  ash:        { clay: '#8a694c', thin: '#a5875e', main: '#aaa784', pool: '#7d8969', second: '#c3ba99', gloss: .7,
      runny: 1., speck: .15 },
  slate:      { clay: '#6d6057', thin: '#887a6c', main: '#5b656d', pool: '#444d55', second: '#6f7a82', gloss: .2,
      runny: .1, speck: .4 },
  amber:      { clay: '#75563f', thin: '#5d3d25', main: '#a37f49', pool: '#80592a', second: '#5d3a1e', gloss: .85,
      runny: .7, speck: .1 },
  lichen:     { clay: '#9b7d60', thin: '#8f7f60', main: '#a9a894', pool: '#c4c2b0', second: '#8d927d', gloss: .1,
      runny: .1, speck: .6 },
  terracotta: { clay: '#b26d4c', thin: '#c48663', main: '#b26d4c', pool: '#9f5d3e', second: '#c08a6b', gloss: 0,
      runny: 0, speck: .2, raw: 1 },
  basalt:     { clay: '#3d3936', thin: '#5b544d', main: '#3d3936', pool: '#2d2a28', second: '#4b4540', gloss: .04,
      runny: 0, speck: .3, raw: 1 },
  bisque:     { clay: '#c6b094', thin: '#d6c3a9', main: '#c6b094', pool: '#b59d80', second: '#a98f72', gloss: .02,
      runny: 0, speck: .85, raw: 1 },
  umber:      { clay: '#6b4a38', thin: '#8a6650', main: '#6b4a38', pool: '#553a2c', second: '#7d5a46', gloss: .05,
      runny: 0, speck: .3, raw: 1 },
};
const TREE_GLAZES = ['umber', 'celadon', 'ink', 'ash', 'terracotta', 'slate', 'oatmeal', 'basalt', 'chun', 'umber'];
const lum = c => .3 * c[0] + .59 * c[1] + .11 * c[2];

// the colour of the seed's own leaves, so the pot can set them off
export function leafColour(v) {
  const k = [2.4 * (v.chl ?? 1) + .3 * (v.ant ?? 0), 1.62 * (v.chl ?? 1) + .5 * (v.car ?? 0) + 2.4 * (v.ant ?? 0)
      + 2.5 * (v.bet ?? 0), 3 * (v.chl ?? 1) + 2.7 * (v.car ?? 0) + 1.2 * (v.ant ?? 0) + .6 * (v.bet ?? 0)];
  const bloom = v.bloom ?? 0; return k.map(x => .8 * Math.exp(-x * .92) * (1 - .5 * bloom) + .35 * bloom);
}

function potLook(p, v) {
  const r = rng(hash('look', p.seed)), leaf = leafColour(v);
  const names = p.tray > .5 ? TREE_GLAZES : Object.keys(GLAZES);
  let name = 'oatmeal', best = -1;
  for (let i = 0; i < 3; i++) {   // of three glazes take the one that lets the plant speak
    const n = r.pick(names), c = lin(GLAZES[n].main);
    const apart = Math.hypot(c[0] - leaf[0], c[1] - leaf[1], c[2] - leaf[2]) * .7
        + Math.abs(Math.sqrt(lum(c)) - Math.sqrt(lum(leaf)));
    const s = r() * .5 + Math.min(apart, .38);   // enough contrast is enough, or every pot would turn out white
    if (s > best) { best = s; name = n; }
  }
  const g = GLAZES[name], raw = !!g.raw, wet = g.runny;
  // where the glaze ends: near the foot, a level dip, a tilted dip, or a slow run with a few drips
  const kind = raw ? 'bare' : r() < wet * .55 ? 'run' : r.pick(['foot', 'foot', 'dip', 'tilt', 'dip']);
  const at = { bare: 0, foot: .02, dip: r.r(.10, .30), tilt: r.r(.14, .26), run: r.r(.10, .24) }[kind];
  const second = !raw && r() < (kind === 'foot' ? .32 : .16) ? r.r(.42, .72) : raw && r() < .22 ? r.r(.6, .8) : 0;
  const thick = v.thick ?? .2, grit = r();
  const top = p.tray > .4 ? (grit < .75 ? 'moss' : 'loam') : thick > .42
      ? (grit < .55 ? 'gravel' : grit < .85 ? 'pumice' : 'loam') : grit < .40 ? 'loam' : grit < .66 ? 'moss'
      : grit < .88 ? 'gravel' : 'pumice';
  return {
    name, raw, kind, at, second, clay: lin(g.clay), thin: lin(g.thin), main: lin(g.main), pool: lin(g.pool),
        secondC: lin(g.second),
    gloss: g.gloss, runny: wet, speck: g.speck * r.r(.6, 1.1), crackle: r() < (g.crackle || 0) * .5 ? r.r(.35, .8)
        : 0,
    rings: p.flutes || p.facets ? .15 : r() < .3 ? r.r(1.3, 2.1) : r.r(.15, .8), tilt: r() * 6.283, turn: r() * 100,
        top, moss: top === 'moss' ? r.r(.75, 1) : top === 'loam' ? r.r(.15, .6) : r.r(0, .35), bark: r(),
        rimThin: r() < .45 ? r.r(0, .35) : r.r(.7, 1),
  };
}

/** The same look under another glaze, run down to the foot. What lies on the soil stays. */
export function glazed(look, name) {
  const g = GLAZES[name]; return { ...look, name, raw: false, kind: 'foot', at: .02, second: 0, clay: lin(g.clay), thin: lin(g.thin), main: lin(g.main), pool: lin(g.pool), secondC: lin(g.second), gloss: g.gloss, runny: g.runny, speck: g.speck, crackle: 0, rings: .7, rimThin: .85 };
}

// ---------------------------------------------------------------- meshes
/** Smooth value noise in the plane, for JS side relief. */
export function plane(seed) {
  const h = (i, j) => {
    let a = Math.imul(i, 0x9E3779B1) ^ Math.imul(j, 0x85EBCA77) ^ seed;
    a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d);
    a = Math.imul(a ^ (a >>> 12), 0x297a2d39);
    return ((a ^ (a >>> 15)) >>> 0) / 4294967296;
  };
  const f = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
    return mix(mix(h(i, j), h(i + 1, j), u), mix(h(i, j + 1), h(i + 1, j + 1), u), v);
  };
  f.cell = (x, y) => {   // nearest cell middle: distance and a random number
    const i = Math.floor(x), j = Math.floor(y); let d = 9, id = 0;
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        const q = h(i + a, j + b), w = h(i + a + 57, j + b - 31);
        const e = Math.hypot(i + a + .15 + .7 * q - x, j + b + .15 + .7 * w - y);
        if (e < d) { d = e; id = q; }
      }
    return [d, id];
  };
  return f;
}
const f32 = a => new Float32Array(a);
/** How far a cut side pulls the wall in at an angle, 1 at a corner. The inside follows it, so the wall never gets thin. */
export function facet(p, a) {
  if (!p.facets) return 1;
  const step = Math.PI * 2 / p.facets, half = Math.cos(step / 2), t = ((a % step) + step) % step - step / 2;
  return half / Math.cos(t) * (1 - .012 * smooth(.72, 1, Math.abs(t) / (step / 2))) * 1.018;
}
// rim and foot stay round, only the wall between them is cut
export const cut = q => smooth(.05, .15, q) * smooth(1, .90, q);

export function potMesh(p) {
  const pot = potBody(p), { soil, moss } = potSoil(p);
  // one flat square under the foot for the shadow, large enough that it has faded out well inside
  const s = p.rim * 4, y = -p.H;
  const ground = { position: f32([-s, y, -s, s, y, -s, s, y, s, -s, y, s]),
      normal: f32([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), index: new Uint32Array([0, 2, 1, 0, 3, 2]) };
  return { pot, soil, moss, ground, triangles: (pot.index.length + soil.index.length
      + (moss ? moss.index.length : 0)) / 3 };
}

/** The line from the middle of the underside over the foot, up the wall, round the lip and down the inside. */
export function profile(p) {
  // reg: 0 wall, 1 lip, 2 inside, 3 foot
  const { H, wall, footH, outer, body } = p, P = [], add = (r, y, reg) => P.push([r, y, reg]);
  const f = outer(-H), hw = wall / 2;
  add(.0008, -H + footH * .62, 3);
  add(f * .66, -H + footH * .62, 3);
  add(f * .755, -H + footH * .55, 3);
  add(f * .785, -H + footH * .2, 3);
  add(f * .80, -H + .0012, 3);
  add(f * .815, -H, 3);
  add(f * .905, -H, 3);
  add(f * .925, -H + .0008, 3);
  add(f * .938, -H + .003, 3);
  add(f * .94, -H + footH * .45, 3);
  add(f * .945, -H + footH * .8, 3);
  add(f * .953, -H + footH * .95, 0);
  add(f * .968, -H + footH * 1.06, 0);
  const y0 = -H + footH * 1.18, y1 = -hw, n = 84;
  for (let i = 0; i <= n; i++) {
    const u = i / n, y = mix(y0, y1, u), ease = smooth(0, .07, u), ringY = H * .3 + y;
    add(mix(f * .985, outer(y), ease) + (p.ring ? p.flutes ? p.ring * .6 * Math.exp(-((ringY / .011) ** 2)) : p.ring * Math.exp(-((ringY / .007) ** 2)) : 0), y, 0);
  }
  const ro = outer(y1), rc = ro - hw;
  for (let i = 1; i <= 14; i++) {
    const a = i / 14 * Math.PI;
    add(rc + Math.cos(a) * hw, y1 + Math.sin(a) * hw, 1);
  }
  const ri = ro - wall;
  for (let i = 1; i <= 12; i++) {
    const u = i / 12, y = y1 - (Math.abs(p.soil) + .035) * u;
    add(mix(ri, Math.min(ri + .004, body(y) - wall), smooth(0, .5, u)), y, 2);
  }
  return P;
}

export function potBody(p) {
  const look = p.look, r = rng(hash('body', p.seed)), P = profile(p), m = P.length, H = p.H;
  const seg = p.flutes ? p.flutes * 8 : p.facets ? p.facets * 22 : 176, wob = [r() * 6.28, r() * 6.28, r() * 6.28];
  const K = plane(p.seed);
  // thrown on a wheel: ridges left by fingers, uneven in height and spacing, wandering a little round the pot
  const thrown = Float64Array.from(P, ([, y]) => {
    const q = -y / H, w = smooth(.02, .12, q) * smooth(1, .86, q);
    return w * look.rings * .00095 * (Math.sin(y * 300 + 3.2 * K(y * 30, 3)) * (.35 + K(y * 22, 9))
        + .5 * Math.sin(y * 131 + wob[0]));
  });
  const radius = (i, a) => {
    const [r0, y, reg] = P[i], q = -y / H;
    let R = r0;
    if (reg === 2) return R * mix(1, facet(p, a), cut(p.H0 ? -y / p.H0 : q)) * (1 + .003 * Math.sin(a * 2 + wob[1]) * (1 - q));
    const win = reg === 0 ? cut(q) : 0;
    R += thrown[i] * (1 + .5 * Math.sin(a + y * 14 + wob[2]));
    if (p.flutes) R -= p.fluteD * .8 * win * (1 - Math.abs(Math.sin(a * p.flutes / 2)) ** .75);
    if (p.facets) R *= mix(1, facet(p, a), win);
    return R * (1 + .0032 * Math.sin(a * 2 + wob[1] + q) + .0018 * Math.sin(a * 3 + wob[2]));
  };
  const w = seg + 1, n = m * w, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const aS = new Float32Array(n * 4), aT = new Float32Array(n * 4), rad = new Float64Array(n);
  for (let i = 0; i < m; i++)
    for (let j = 0; j <= seg; j++) rad[i * w + j] = radius(i, (j % seg) / seg * Math.PI * 2);
  const line = glazeLine(p, seg);
  for (let i = 0; i < m; i++) for (let j = 0; j <= seg; j++) {
    const k = i * w + j, a = j / seg * Math.PI * 2, R = rad[k], c = Math.cos(a), s = Math.sin(a);
    pos[k * 3] = c * R;
    pos[k * 3 + 1] = P[i][1];
    pos[k * 3 + 2] = s * R;
    const L = i * w + (j + seg - 1) % seg, Q = i * w + (j + 1) % seg, u = Math.min(m - 1, i + 1);
    const d = Math.max(0, i - 1), dr = rad[u * w + j] - rad[d * w + j], dy = P[u][1] - P[d][1];
    const ra = (rad[Q] - rad[L]) / (4 * Math.PI / seg) / R;
    // outward normal in the ring's own frame: out dy, up -dr, sideways -dy * ra
    const l = 1 / (Math.hypot(dy, dr, dy * ra) || 1), no = dy * l, nu = -dr * l, nt = -dy * ra * l;
    nor[k * 3] = c * no - s * nt;
    nor[k * 3 + 1] = nu;
    nor[k * 3 + 2] = s * no + c * nt;
    aS[k * 4] = j / seg; aS[k * 4 + 1] = P[i][1]; aS[k * 4 + 2] = P[i][2];
    aT[k * 4] = line[0][j]; aT[k * 4 + 1] = line[1][j]; aT[k * 4 + 2] = line[2][j]; aT[k * 4 + 3] = 1;
  }
  wallBend(pos, nor, aS, rad, P, seg);
  const idx = new Uint32Array((m - 1) * seg * 6); let t = 0;
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < seg; j++) {
    const o = i * w + j, u = o + w;
    for (const v of [o, u + 1, o + 1, o, u, u + 1]) idx[t++] = v;
  }
  return { position: pos, normal: nor, aS, aT, index: idx };
}

/** How sharply the wall bends: glaze breaks thin over ridges (above 0) and gathers in hollows (below 0). */
function wallBend(pos, nor, aS, rad, P, seg) {
  const m = P.length, w = seg + 1;
  const turn = (A, B) => {             // how much the normal turns on the way from one corner to another
    let s = 0, q = 0;
    for (let e = 0; e < 3; e++) {
      const x = pos[A * 3 + e] - pos[B * 3 + e];
      s += (nor[A * 3 + e] - nor[B * 3 + e]) * x; q += x * x;
    }
    return s / (q + 1e-9);
  };
  for (let i = 0; i < m; i++) for (let j = 0; j <= seg; j++) {
    const k = i * w + j, up = Math.min(m - 1, i + 1) * w + j, down = Math.max(0, i - 1) * w + j;
    const left = i * w + (j + seg - 1) % seg, right = i * w + (j + 1) % seg;
    const bend = turn(up, down) + turn(right, left);
    aS[k * 4 + 3] = P[i][2] === 1 ? 1 : clamp((bend - 1 / rad[k]) * .0042, -1, 1);
  }
}

/** Height of the glaze edge, of the second dip, and how thick the run is, for every step round the pot. */
function glazeLine(p, seg) {
  const { kind, at, second, tilt } = p.look, H = p.H, r = rng(hash('line', p.seed));
  const ph = [r(), r(), r(), r()].map(x => x * 6.283), out = [[], [], []];
  const drips = kind === 'run' ? Array.from({ length: 2 + Math.floor(r() * 4) }, () =>
      [r() * 6.283, r.r(.13, .28), r.r(.03, .11) * H]) : [];
  for (let j = 0; j <= seg; j++) {
    const a = (j % seg) / seg * Math.PI * 2; let y = -H + at * H, run = 0;
    if (kind === 'foot') y = -H + p.footH * 1.25;
    if (kind === 'dip') y += .0022 * Math.sin(a * 2 + ph[0]) + .0012 * Math.sin(a * 5 + ph[1]);
    if (kind === 'tilt') y += .10 * H * Math.cos(a - tilt) + .0015 * Math.sin(a * 5 + ph[1]);
    if (kind === 'run')
      y += H * (.035 * Math.sin(a * 2 + ph[0]) + .022 * Math.sin(a * 3 + ph[1]) + .010 * Math.sin(a * 7 + ph[2]));
    for (const [b, w, d] of drips) {
      let q = (a - b) % 6.2832;
      if (q > Math.PI) q -= 6.2832;
      if (q < -Math.PI) q += 6.2832;
      const e = Math.exp(-((q / w) ** 2));
      y -= d * e;
      run += e;
    }
    if (kind === 'bare') y = 1;
    const low = -H + p.footH * 1.2, w = .006;
    out[0].push(kind === 'bare' ? y : low + w * Math.log(1 + Math.exp(Math.min(40, (y - low) / w))));
    out[2].push(run);
    out[1].push(second ? -H + H * second + .004 * Math.sin(a * 2 + ph[2]) + .002 * Math.sin(a * 5 + ph[3]) : 9);
  }
  return out;
}

// ---------------------------------------------------------------- soil, stones, moss
// A square laid evenly over a disk, so there are no spokes or rings in the soil.
function disk(n, R, fn) {
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const a = i / n * 2 - 1, b = j / n * 2 - 1; let r, t;
    if (a === 0 && b === 0) {
      r = 0;
      t = 0;
    } else if (a * a > b * b) {
      r = a;
      t = Math.PI / 4 * (b / a);
    } else { r = b; t = Math.PI / 2 - Math.PI / 4 * (a / b); }
    fn(r * Math.cos(t) * R, r * Math.sin(t) * R, j * (n + 1) + i, Math.abs(r));
  }
}
function gridNormals(pos, n) {
  const nor = new Float32Array(pos.length), w = n + 1;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const A = (j * w + Math.min(n, i + 1)) * 3, B = (j * w + Math.max(0, i - 1)) * 3;
    const C = (Math.min(n, j + 1) * w + i) * 3, D = (Math.max(0, j - 1) * w + i) * 3;
    const ax = pos[A] - pos[B], ay = pos[A + 1] - pos[B + 1], az = pos[A + 2] - pos[B + 2], bx = pos[C] - pos[D];
    const by = pos[C + 1] - pos[D + 1], bz = pos[C + 2] - pos[D + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = 1 / (Math.hypot(nx, ny, nz) || 1), k = (j * w + i) * 3;
    nor[k] = nx * l;
    nor[k + 1] = ny * l;
    nor[k + 2] = nz * l;
  }
  return nor;
}

// a sphere made of triangles of even size: level 1 has 18 corners, level 2 has 66, level 3 has 258
const BALLS = [1, 2, 3].map(level => {
  let V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let F = [[0, 4, 2], [4, 1, 2], [1, 5, 2], [5, 0, 2], [4, 0, 3], [1, 4, 3], [5, 1, 3], [0, 5, 3]].map(f =>
      f.slice().reverse());
  for (let l = 0; l < level; l++) {
    const mid = new Map(), out = [], half = (a, b) => {
      const k = a < b ? a + ',' + b : b + ',' + a;
      if (!mid.has(k)) {
        const p = V[a].map((x, i) => x + V[b][i]), q = Math.hypot(...p);
        mid.set(k, V.push(p.map(x => x / q)) - 1);
      }
      return mid.get(k);
    };
    for (const [a, b, c] of F) {
      const x = half(a, b), y = half(b, c), z = half(c, a);
      out.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
    }
    F = out;
  }
  return { V, F };
});

// what lies on the soil: colours, how many, sizes, how angular
const DRESS = {
  loam: { tones: ['#6b5a48', '#8b7a66', '#4a4038', '#a39582'], n: 46, lo: .0035, hi: .011, chip: .35, crumbs: 2200,
      pits: .2 },
  gravel: { tones: ['#7d6a56', '#4b423a', '#a08a70', '#5d4a3a', '#8f8374', '#6e4f3a'], n: 900, lo: .0042, hi: .0115,
      chip: .5, crumbs: 160, pits: .15 },
  pumice: { tones: ['#c9bfae', '#d8d0c1', '#a99c89', '#9a6f50', '#4a4643', '#bdb2a0'], n: 950, lo: .0038, hi: .0098,
      chip: .8, crumbs: 160, pits: .9 },
  moss: { tones: ['#6f665a', '#8f877a', '#54504a'], n: 26, lo: .005, hi: .015, chip: .3, crumbs: 300, pits: .25 },
};

const CELL = .016;                            // stones are kept in a coarse grid, so neighbours are found at once
const cellOf = (x, z, i = 0, j = 0) => (Math.floor(x / CELL) + i) + ',' + (Math.floor(z / CELL) + j);

function potSoil(p) {
  const r = rng(hash('soil', p.seed)), land = landOf(p), dress = DRESS[p.look.top];
  const { stones, grid } = scatter(land, dress, r);         // stones first: the soil darkens round them
  // aS: kind 0 soil 1 stone 2 crumb, openness, moss near by, random
  const out = { pos: [], nor: [], aS: [], aC: [], idx: [] };
  soilSkin(out, land, grid);
  for (const s of stones) addStone(out, s, land, dress, r);
  const soil = {
    position: f32(out.pos), normal: f32(out.nor), aS: f32(out.aS), aC: f32(out.aC), index: new Uint32Array(out.idx),
  };
  return { soil, moss: mossSkin(land) };
}

/** The form of the ground in a pot: height of the soil, where moss grows and how high, how far the wall is. */
function landOf(p) {
  const { look } = p, K = plane(p.seed ^ 0x5bd1), inside = p.body(p.soil), bite = cut(-p.soil / p.H);
  const R = Math.min(inside - p.wall * .86, inside - p.fluteD * .8 - p.wall * .35);
  const lumps = (x, z) => .0052 * (K(x * 46, z * 46) - .5) + .0030 * (K(x * 118 + 9, z * 118) - .5);
  return {
    R, K,
    // where the wall stands in this direction
    reach: (x, z) => p.facets ? R * mix(1, facet(p, Math.atan2(z, x)), bite) : R,
    ground(x, z) {
      const q = Math.hypot(x, z);
      return soilY(p, q) - .004 * smooth(R * .9, R, q) + lumps(x, z);
    },
    // moss grows in cushions: thick near the trunk, thin at its edges, none where it is dry
    cover(x, z) {
      const q = Math.hypot(x, z) / R, a = K(x * 13 + 40, z * 13) * .62 + K(x * 31, z * 31 + 20) * .38;
      const dry = .30 * smooth(.80, 1, q) * (1 - p.tray * .6), shade = .10 * smooth(.4, .1, q);
      return smooth(.0, .16, a - 1.02 + look.moss * .98 - dry + shade);
    },
    mound(x, z) {
      const [d] = K.cell(x * 27 + 7, z * 27), [e] = K.cell(x * 62, z * 62 + 11), q = Math.hypot(x, z);
      const big = Math.sqrt(Math.max(0, 1 - d * d * 1.05)) * (.45 + 1.0 * K(x * 9, z * 9));
      return .0030 + .0125 * big + .0022 * Math.sqrt(Math.max(0, 1 - e * e)) + .007 * Math.exp(-((q / .075) ** 2));
    },
  };
}

/** Finds places for stones that do not lie in each other, large ones first, and for crumbs, which may. */
function scatter({ R, reach, cover }, dress, r) {
  const stones = [], grid = new Map();
  const free = (x, z, s) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const o of grid.get(cellOf(x, z, i, j)) || []) if (Math.hypot(o.x - x, o.z - z) < (o.s + s) * .80) return false;
    return true;
  };
  const place = s => {
    for (let t = 0; t < 7; t++) {
      const a = r() * 6.2832, q = (R - s * .7) * Math.sqrt(r()), far = reach(Math.cos(a), Math.sin(a)) / R;
      const x = Math.cos(a) * q * far, z = Math.sin(a) * q * far;
      if (cover(x, z) > .35 || Math.hypot(x, z) < s * 1.1 + .009 || !free(x, z, s)) continue;      // none on the seedling itself
      const k = cellOf(x, z);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push({ x, z, s });
      return { x, z, s };
    }
    return null;
  };
  const sizes = Array.from({ length: dress.n }, () => mix(dress.lo, dress.hi, r() ** 2.6)).sort((a, b) => b - a);
  const tones = dress.tones.map(lin), count = Math.round(dress.n * (R / .2) ** 2 / dress.n * dress.n);
  for (let i = 0; i < Math.min(count, 1400); i++) {
    const o = place(sizes[i % sizes.length]);
    if (o) stones.push({ ...o, tone: r.pick(tones), v: r.r(.72, 1.15), kind: 1 });
  }
  for (let i = 0; i < dress.crumbs; i++) {
    const s = .0015 + .0044 * r() ** 2.4, a = r() * 6.2832;
    const q = (reach(Math.cos(a), Math.sin(a)) - s) * Math.sqrt(r()), x = Math.cos(a) * q, z = Math.sin(a) * q;
    if (cover(x, z) < .5) stones.push({ x, z, s, tone: null, v: r.r(.7, 1.2), kind: 2 });
  }
  return { stones, grid };
}

function soilSkin({ pos, nor, aS, aC, idx }, { reach, ground, cover }, grid) {
  const n = 92, w = n + 1;
  disk(n, 1, (x, z, k, q) => {
    const far = reach(x, z); x *= far; z *= far;
    let shut = 0;                                                 // darker close to a stone
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get(cellOf(x, z, i, j)) || [])
      shut = Math.max(shut, smooth(1.9, .7, Math.hypot(o.x - x, o.z - z) / o.s));
    pos.push(x, ground(x, z), z);
    aS.push(0, 1 - .62 * shut - .25 * smooth(.93, 1, q), cover(x, z), 0);
    aC.push(0, 0, 0, 0);
  });
  nor.push(...gridNormals(f32(pos), n));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const o = j * w + i, u = o + w;
    idx.push(o, u, u + 1, o, u + 1, o + 1);
  }
}

/** A ball with a few flat broken faces, squashed, turned and pressed a little into the soil. */
function addStone({ pos, nor, aS, aC, idx }, s, land, dress, r) {
  const stone = s.kind === 1, size = s.s, first = pos.length / 3, chip = stone ? dress.chip : 1;
  const ball = BALLS[stone ? (size > .0080 ? 2 : size > .0030 ? 1 : 0) : size > .0040 ? 1 : 0];
  const ca = Math.cos(r() * 6.28), sa = Math.sqrt(1 - ca * ca) * (r() < .5 ? -1 : 1);
  const sx = r.r(.85, 1.25), sy = stone ? r.r(.55, .82) : r.r(.65, 1.05), sz = r.r(.8, 1.1);
  const y = land.ground(s.x, s.z) + size * (stone ? r.r(.12, .42) : .12), planes = [];
  for (let k = 0; k < 9; k++) {
    const u = r() * 2 - 1, t = r() * 6.283, q = Math.sqrt(1 - u * u);
    planes.push([Math.cos(t) * q, u, Math.sin(t) * q, r.r(.72, 1)]);
  }
  const w1 = r() * 6.28, w2 = r() * 6.28;
  const local = ball.V.map(v => {
    let h = 1 + .10 * Math.sin(v[0] * 3 + w1) * Math.sin(v[2] * 3 + w2) + .07 * Math.sin(v[1] * 5 + w1);
    for (const q of planes) {
      const d = v[0] * q[0] + v[1] * q[1] + v[2] * q[2];
      if (d > .2) h = mix(h, Math.min(h, q[3] / d), chip);
    }
    const x = v[0] * h * sx, z = v[2] * h * sz;
    return [x * ca - z * sa, v[1] * h * sy, x * sa + z * ca];
  });
  const N = ballNormals(local, ball.F);
  for (const f of ball.F) idx.push(first + f[0], first + f[1], first + f[2]);
  const crowd = stone && dress.n > 300 ? .5 : .62, rnd = r(), c = s.tone || [0, 0, 0];
  local.forEach((v, i) => {
    const l = Math.hypot(...N[i]) || 1;
    pos.push(s.x + v[0] * size, y + v[1] * size, s.z + v[2] * size);
    nor.push(N[i][0] / l, N[i][1] / l, N[i][2] / l);
    aS.push(s.kind, mix(1 - crowd, 1, smooth(-.55, .5, v[1])), 0, rnd);
    aC.push(c[0] * s.v, c[1] * s.v, c[2] * s.v, dress.pits);
  });
}
function ballNormals(P, faces) {
  const N = P.map(() => [0, 0, 0]);
  for (const face of faces) {
    const [A, B, C] = face.map(i => P[i]);
    const e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], f = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const q = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    for (const i of face) for (let c = 0; c < 3; c++) N[i][c] += q[c];
  }
  return N;
}

/** Moss is a skin of cushions of its own over the soil, only where there is some. aS: cover, height, random, openness */
function mossSkin({ R, K, reach, ground, cover, mound }) {
  const n = Math.round(150 * R / .2), w = n + 1, pos = new Float32Array(w * w * 3), aS = new Float32Array(w * w * 4);
  let any = false;
  disk(n, .995, (x, z, k, q) => {
    const far = reach(x, z); x *= far; z *= far;
    const c = cover(x, z), h = c > 0 ? mound(x, z) * Math.sqrt(c) * mix(1, .55, smooth(.86, 1, q)) : 0;
    if (c > .02) any = true;
    pos[k * 3] = x; pos[k * 3 + 1] = ground(x, z) + h - .0025 * (1 - smooth(0, .12, c)); pos[k * 3 + 2] = z;
    aS[k * 4] = c; aS[k * 4 + 1] = h;
    aS[k * 4 + 2] = K.cell(x * 27 + 7, z * 27)[1] * .7 + .3 * K(x * 17 + 3, z * 17);
  });
  if (!any) return null;
  const at = (i, j) => pos[(clamp(j, 0, n) * w + clamp(i, 0, n)) * 3 + 1], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {                 // hollows between cushions are darker
    const k = j * w + i, around = (at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4;
    aS[k * 4 + 3] = clamp(.86 + (pos[k * 3 + 1] - around) * 210, .30, 1);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const o = j * w + i, u = o + w;
    if (aS[o * 4] + aS[(o + 1) * 4] + aS[u * 4] + aS[(u + 1) * 4] > .02) idx.push(o, u, u + 1, o, u + 1, o + 1);
  }
  return { position: pos, normal: gridNormals(pos, n), aS, index: new Uint32Array(idx) };
}
