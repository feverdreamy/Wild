// The hand that paints the pots. Pure JS: it lays strokes, washes and reliefs as strips of triangles on the flat sheet of a pot, and gl/potskin.js
// draws them at any size, so a stroke is as clean in a macro picture as on the desk.
//
// The sheet: X metres round the pot (at the radius dress.ref), Y metres up the wall. A motif is given in its own metres and stays true to its shape
// wherever it is put, although the pot is narrower at the foot.
//
//   Ink                 the strips
//   leafOf(genome), flowerOf(genome)     what a painter has to know about this plant: outlines, veins, petals, all from its genes
//   Room                keeps track of what is taken, so things grow only where there is space, like the plant itself
//   scroll, branch, sprig, sweep         how a stem runs over the pot; borders: rows of small things
import { clamp, mix, smooth } from './pot.js';

const TAU = Math.PI * 2, PAD = .0018, fract = x => x - Math.floor(x);

export class Ink {
  constructor(dress) {
    this.C = dress.C; this.S = dress.S; const N = 256, k = this.k = new Float64Array(N + 1); for (let i = 0; i <= N; i++) k[i] = dress.ref / Math.max(.02, dress.radius(i / N * dress.S)); this.N = N;
    this.p = []; this.q = []; this.i = []; this.how = []; this.idx = []; this.n = 0; this.m = 0;
  }
  /** Sheet metres to one real metre round the pot, at this height. */
  wide(Y) { return this.k[clamp(Math.round(Y / this.S * this.N), 0, this.N)]; }
  /**
   * A sheet of rows. Each row: { at: [[X, Y, x], ...], hw, b, e } with x the way across in metres (the edge is at +-hw), b 0..1 along, e metres to the nearest end.
   * o: v three values, op how much it hides what is below (0: only adds), h height, m metal, s spare, pool: darker at the edge, grad: change along it, dome: roundness, r: a random number.
   */
  sheet(rows, o, round = 0) {
    const cols = rows[0].at.length, { v = [0, 0, 0], op = 1, h = 0, m = 0, s = 0, pool = 0, grad = 0, dome = 0, r = 0 } = o; let lo = 1e9, hi = -1e9;
    for (const w of rows) for (const a of w.at) { if (a[0] < lo) lo = a[0]; if (a[0] > hi) hi = a[0]; }
    this.how.push(v[0], v[1], v[2], op, h, m, s, r, pool, grad, dome, round);
    // what crosses the seam is laid twice, right away, so that what lies on top stays on top
    for (const off of [0, lo < .004 ? this.C : null, hi > this.C - .004 ? -this.C : null]) {
      if (off === null) continue; const first = this.n;
      for (const w of rows) for (const [X, Y, x] of w.at) { this.p.push((X + off) / this.C, Y / this.S); this.q.push(x, w.hw, w.b, w.e ?? 1); this.i.push(this.m); this.n++; }
      for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < cols - 1; j++) { const a = first + i * cols + j, b = a + cols; this.idx.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    this.m++;
  }
  /** A flat patch: corners [X, Y, b] and the triangles between them (tiles()). Its edge is hard, so a line always goes over it. b: 0..1 for what changes along it */
  patch(P, T, o) {
    const { v = [0, 0, 0], op = 1, h = 0, m = 0, s = 0, grad = 0, r = 0 } = o; this.how.push(v[0], v[1], v[2], op, h, m, s, r, 0, grad, 0, 0); let lo = 1e9, hi = -1e9; for (const a of P) { if (a[0] < lo) lo = a[0]; if (a[0] > hi) hi = a[0]; }
    for (const off of [0, lo < .004 ? this.C : null, hi > this.C - .004 ? -this.C : null]) { if (off === null) continue; const first = this.n; for (const [X, Y, b] of P) { this.p.push((X + off) / this.C, Y / this.S); this.q.push(0, 1, b, 1); this.i.push(this.m); this.n++; } for (const t of T) this.idx.push(first + t); } this.m++;
  }
  /**
   * One stroke along points [X, Y]. hw: half width, a number or f(0..1). It bends smoothly through the points and ends round, as a brush does.
   * o.soft: the hand rounds off corners that are finer than the brush.
   */
  stroke(pts, hw, o) {
    if (pts.length < 2) return; const f = typeof hw === 'function' ? hw : () => hw, rows = [], put = (...r) => rows.push(r);
    let P = pts; if (o.soft) P = this._even(P, o.soft); const L = this._way(P), n = P.length, all = L[n - 1] || 1e-6;
    // points that say nothing new are left out, and where the line turns more are put in between
    const K = [0], dir = (i, j) => Math.atan2(P[j][1] - P[i][1], (P[j][0] - P[i][0]) / this.wide(P[i][1])), turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); let last = dir(0, 1), sum = 0; const far = all / 9;
    for (let i = 1; i < n - 1; i++) { const a = dir(i, i + 1); sum += turn(a, last); last = a; if (sum > .16 || L[i + 1] - L[K[K.length - 1]] > far) { K.push(i); sum = 0; } } K.push(n - 1);
    const m = K.length, seg = []; for (let i = 0; i < m - 1; i++) seg.push(dir(K[i], K[i + 1])); const T = K.map((_, i) => { if (i === 0) return m > 2 ? seg[0] - .5 * Math.atan2(Math.sin(seg[1] - seg[0]), Math.cos(seg[1] - seg[0])) : seg[0]; if (i === m - 1) return m > 2 ? seg[m - 2] + .5 * Math.atan2(Math.sin(seg[m - 2] - seg[m - 3]), Math.cos(seg[m - 2] - seg[m - 3])) : seg[m - 2]; const a = seg[i - 1], d = Math.atan2(Math.sin(seg[i] - a), Math.cos(seg[i] - a)), la = L[K[i]] - L[K[i - 1]], lb = L[K[i + 1]] - L[K[i]]; return a + d * la / (la + lb || 1); });
    const at = (i, t) => { const [x0, y0] = P[K[i]], [x1, y1] = P[K[i + 1]], k = this.wide((y0 + y1) / 2), l = Math.hypot((x1 - x0) / k, y1 - y0), a = T[i], b = T[i + 1], h1 = t * (1 - t) * (1 - t) * l, h2 = -t * t * (1 - t) * l, s = t * t * (3 - 2 * t), g1 = (1 - t) * (1 - 3 * t), g2 = t * (3 * t - 2), g0 = 6 * t * (1 - t); const X = x0 + (x1 - x0) * s + (Math.cos(a) * h1 + Math.cos(b) * h2) * k, Y = y0 + (y1 - y0) * s + Math.sin(a) * h1 + Math.sin(b) * h2; let tx = (x1 - x0) / k * g0 + (Math.cos(a) * g1 + Math.cos(b) * g2) * l, ty = (y1 - y0) * g0 + (Math.sin(a) * g1 + Math.sin(b) * g2) * l; const q = Math.hypot(tx, ty) || 1; return [X, Y, tx / q, ty / q]; };
    { const w = f(0), [X, Y, tx, ty] = at(0, 0), e = w + PAD, k = this.wide(Y); put(X - tx * e * k, Y - ty * e, tx, ty, w, 0, -e); }
    for (let i = 0; i < m - 1; i++) { const c = Math.min(20, Math.max(1, Math.ceil(Math.max(turn(T[i], seg[i]), turn(T[i + 1], seg[i])) * 2 / .06))); for (let j = 0; j < c; j++) { const t = j / c, [X, Y, tx, ty] = at(i, t), l = mix(L[K[i]], L[K[i + 1]], t); put(X, Y, tx, ty, f(l / all), l / all, Math.min(l, all - l)); } }
    { const w = f(1), [X, Y, tx, ty] = at(m - 2, 1), e = w + PAD, k = this.wide(Y); put(X, Y, tx, ty, w, 1, 0); put(X + tx * e * k, Y + ty * e, tx, ty, w, 1, -e); }
    // on the inner side of a tight bend the edge ends where the bend has its middle, or the stroke would fold over itself there
    this.sheet(rows.map(([X, Y, tx, ty, w, b, e], i) => { const k = this.wide(Y), a = w + PAD, A = rows[Math.max(0, i - 1)], B = rows[Math.min(rows.length - 1, i + 1)], c = Math.atan2(A[2] * B[3] - A[3] * B[2], A[2] * B[2] + A[3] * B[3]), r = Math.hypot((B[0] - A[0]) / k, B[1] - A[1]) / Math.max(Math.abs(c), 1e-6) * .96, l = c > 0 ? Math.min(a, r) : a, g = c < 0 ? Math.min(a, r) : a; return { at: [[X + ty * g * k, Y - tx * g, -g], [X - ty * l * k, Y + tx * l, l]], hw: w, b, e }; }), o, 1);
  }
  _way(P) { const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot((P[i][0] - P[i - 1][0]) / this.wide(P[i][1]), P[i][1] - P[i - 1][1])); return L; }
  /** The same line in even steps, with everything finer than r metres smoothed away. */
  _even(P, r) {
    const L = this._way(P), all = L[L.length - 1], n = clamp(Math.ceil(all / (r * .8)), 4, 160), Q = []; for (let i = 0, j = 0; i <= n; i++) { const w = all * i / n; while (j < P.length - 2 && L[j + 1] < w) j++; const t = clamp((w - L[j]) / (L[j + 1] - L[j] || 1)); Q.push([mix(P[j][0], P[j + 1][0], t), mix(P[j][1], P[j + 1][1], t)]); }
    for (let k = 0; k < 3; k++) { let a = Q[0]; for (let i = 1; i < n; i++) { const b = Q[i]; Q[i] = [(a[0] + 2 * b[0] + Q[i + 1][0]) / 4, (a[1] + 2 * b[1] + Q[i + 1][1]) / 4]; a = b; } } return Q;
  }
  /** One bar with square corners, as in a key fret, cut to a mitre at each of them. It grows out of the middle of the bar it starts from, and its end is closed like a hip roof, so a relief of it is one piece. */
  bars(pts, hw, o) {
    const a = hw + PAD, n = pts.length - 1, rows = [], way = pts.slice(1).map(([X, Y], i) => { const [x, y] = pts[i], u = (X - x) / this.wide((Y + y) / 2), v = Y - y, l = Math.hypot(u, v) || 1; return [u / l, v / l]; });
    const put = (i, x, y, s, q = s) => { const k = this.wide(pts[i][1]); rows.push({ at: [-q, q].map(e => [pts[i][0] + (x[0] * a * s + y[0] * a * e) * k, pts[i][1] + x[1] * a * s + y[1] * a * e, a * e]), hw, b: i / n }); }, up = ([x, y]) => [-y, x];
    put(0, way[0], up(way[0]), 0); put(0, way[0], up(way[0]), 1);
    for (let i = 1; i < n; i++) { const A = way[i - 1], B = way[i], m = [up(A)[0] + up(B)[0], up(A)[1] + up(B)[1]], c = 2 / (m[0] * m[0] + m[1] * m[1]); put(i, A, [m[0] * c, m[1] * c], 0, 1); }
    const e = way[n - 1]; put(n, e, up(e), .92 * hw / a, 1); put(n, e, up(e), 0); put(n, e, up(e), 1); const l = rows.at(-1); l.at = l.at.map(([X, Y]) => [X, Y, a]); this.sheet(rows, o);
  }
  /** A round dot: a stroke without length, only its two round ends. */
  dot(X, Y, r, o, squash = 1) { const a = r + PAD, k = this.wide(Y); this.sheet([-a, 0, a].map(y => ({ at: [[X - a * k, Y + y * squash, -a], [X + a * k, Y + y * squash, a]], hw: r, b: .5 + y / a / 2, e: -Math.abs(y) })), o, 1); }
  /** A plain square that the brush fills with a round thing of radius r: how 2 a drop, 3 a blow (see PAINT_FS in gl/potbake.js). long: how much higher than wide */
  spot(X, Y, r, reach, o, how, long = 1) { const k = this.wide(Y); this.sheet([-reach, reach].map(y => ({ at: [[X - reach * k, Y + y * long, -reach], [X + reach * k, Y + y * long, reach]], hw: r, b: .5, e: y })), o, how); }
  /** Once round the pot. */
  ring(Y, hw, o) { const f = typeof hw === 'function' ? hw : () => hw, rows = [], n = typeof hw === 'function' ? 320 : 4; for (let i = 0; i <= n; i++) { const w = f(i / n), X = this.C * i / n; rows.push({ at: [[X, Y - w - PAD, -w - PAD], [X, Y + w + PAD, w + PAD]], hw: w, b: i / n }); } this._once(rows, o); }
  _once(rows, o) { const p = this.C; this.C = 1e9; const n = this.p.length; this.sheet(rows, o); this.C = p; for (let i = n; i < this.p.length; i += 2) this.p[i] *= 1e9 / p; }
  /** Vertices: p place 0..1, q as above, i which entry of how. how: 12 numbers for each thing painted. */
  arrays() { return { p: new Float32Array(this.p), q: new Float32Array(this.q), i: new Float32Array(this.i), how: new Float32Array(this.how), idx: new Uint32Array(this.idx) }; }
}

/** A smooth line through a few points. */
export function curve(P, per = 8) {
  const out = [], at = i => P[clamp(i, 0, P.length - 1)]; for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < per; k++) { const t = k / per, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), h = q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3); out.push([h(0), h(1)]); }
  out.push(P[P.length - 1].slice(0, 2)); return out;
}
/** Cuts the inside of an outline into triangles, corner by corner -> numbers of its points. The outline may bulge and turn back, as a cloud does. */
export function tiles(P) {
  const x = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]), I = P.map((_, i) => i), T = []; let sum = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; sum += p[0] * q[1] - q[0] * p[1]; }); if (sum < 0) I.reverse();
  for (let miss = 0, i = 0; I.length > 2 && miss < I.length;) { const n = I.length, a = I[i % n], b = I[(i + 1) % n], c = I[(i + 2) % n], ear = x(a, b, c) > 0 && I.every(q => q === a || q === b || q === c || x(a, b, q) < 0 || x(b, c, q) < 0 || x(c, a, q) < 0); if (ear || Math.abs(x(a, b, c)) < 1e-12) { if (ear) T.push(a, b, c); I.splice((i + 1) % n, 1); miss = 0; } else { miss++; i++; } } return T;
}
/** Where the rows of a shape should lie, given how wide it is along its length 0..1: n + 1 places that stand closer the more its outline turns, so no curve has corners and a point stays a point. wide: its half width against its length */
export function places(half, wide, n) {
  const N = 480, at = i => { const b = i / N; return [b, half(b) * wide]; }, S = [0]; for (let i = 0, was = null; i < N; i++) { const [a, c] = at(i), [b, d] = at(i + 1), dir = Math.atan2(d - c, b - a); S.push(S[i] + Math.hypot(b - a, d - c) * .9 + Math.min(was === null ? 0 : Math.abs(dir - was), .5) * .55); was = dir; }
  const out = []; for (let k = 0, i = 0; k <= n; k++) { const w = S[N] * k / n; while (i < N - 1 && S[i + 1] < w) i++; out.push(clamp((i + (w - S[i]) / (S[i + 1] - S[i] || 1)) / N)); } return out;
}

// ---------------------------------------------------------------- what the plant looks like
export function leafOf(g) {
  const v = g.v, q = (k, d) => Number.isFinite(v[k]) ? v[k] : d, w = clamp(q('widest', .45), .05, .93), tip = Math.max(0, q('tip', .4)), base = clamp(q('base', .2)), lobes = Math.round(q('lobes', 0)), lobeD = lobes ? q('lobeD', 0) : 0, comp = q('comp', 0) > .4, thick = q('thick', .15);
  // the same outline as gl/leaf.js, but where the leaf sits broad on its twig it is drawn round there, as a painter would
  const ratio = clamp(q('ratio', .4), .13, 1.0), foot = clamp(base * base * .8 * ratio * .95, 0, .28);
  const half = b => {
    let f; if (b < w) f = mix(base * base * .8, 1, Math.sin(1.5708 * b / w) ** mix(1.35, .6, base)); else f = Math.max(0, 1 - ((b - w) / (1 - w)) ** mix(2.3, 1.02, tip)) ** mix(.5, 1.3, tip);
    if (lobeD > .05) { const c = Math.abs(fract(b * lobes) - .5) * 2; f *= 1 - lobeD * .96 * smooth(.3, 1, c) * smooth(1.02, .8, b); } return b < foot ? f * Math.sqrt(1 - (1 - b / foot) ** 2) : f;
  };
  // a blade of grass is still a stroke one can see, and a round leaf stays a leaf
  return { half, ratio, foot, lobes: lobeD > .05 ? lobes : 0, teeth: q('teeth', 0) > .22 && lobeD <= .05 && thick < .5 ? q('teeth', 0) : 0, thorn: thick >= .5 && q('teeth', 0) > .3, stalk: clamp(q('stalk', .05), 0, .4), par: q('par', .1), thick, curl: q('curl', -.2), ruffle: q('ruffle', .05), notch: Math.max(0, -q('tip', 0)),
    comp, palm: q('palm', 0) > .5, pairs: clamp(Math.round(q('pairs', 6)), 2, 11), pinT: q('pinT', .9), frWide: q('frWide', .4), eVein: q('eVein', .1), eEdge: q('eEdge', .1), spots: q('spots', 0), stripes: q('stripes', 0), pairsOf: q('whorl', 1) >= 1.6 };
}

/** One blade from (0, 0), in metres: the midrib, and how wide each side is. bend turns it, side -1 .. 1 shows more of one half. b: how far along each row lies */
export function blade(L, len, dir, bend, turn = 0) {
  const cut = L.teeth && len > .034 ? 6 : 0, n0 = clamp(Math.round(len / .0010 / 8) * 8, L.lobes ? Math.max(48, L.lobes * 10) : 16, L.lobes ? 104 : 56), P = (L.rows ||= new Map()), mid = []; let x = 0, y = 0;
  let b = P.get(n0 + cut); if (!b) { b = places(L.half, L.ratio * .5, n0); if (cut) b = [...b, ...Array.from({ length: cut * 2 - 1 }, (_, i) => (i % 2 ? (i + 1) / 2 : i / 2 + .8) / cut)].sort((p, q) => p - q); P.set(n0 + cut, b); }
  const n = b.length - 1; b.forEach((t, i) => { const a = dir + bend * (t ** 1.4), step = i < n ? b[i + 1] - t : 0, c = dir + bend * ((t + step / 2) ** 1.4); mid.push([x, y, a]); x += Math.cos(c) * step * len; y += Math.sin(c) * step * len; });
  const W = len * L.ratio * .5, saw = b => { if (!cut) return 1; const f = fract(b * cut + .001); return 1 + .20 * L.teeth * ((f < .8 ? f / .8 : (1 - f) / .2) - .5) * smooth(.02, .15, b) * smooth(1, .88, b); };
  const side = s => b.map(b => Math.max(0, W * L.half(b) * saw(b) * (1 + s * turn) * (1 + .16 * L.ruffle * Math.sin(b * 13 + s * 2))));
  return { mid, l: side(1), r: side(-1), len, n, b };
}
/** The row, in fractions of one, where a blade is t along */
const rowAt = (B, t) => { t = clamp(t); let lo = 0, hi = B.n; while (hi - lo > 1) { const m = lo + hi >> 1; if (B.b[m] > t) hi = m; else lo = m; } return lo + clamp((t - B.b[lo]) / (B.b[hi] - B.b[lo] || 1)); };
/** Everything one leaf is made of: stalks, and blades each with a place. Compound leaves are many blades on a stalk of their own. */
export function leafParts(L, len, dir, bend) {
  const out = { stalks: [], blades: [], reach: len };
  if (!L.comp) {
    const st = L.stalk * len, a = dir; if (st > .003) out.stalks.push([[0, 0], [Math.cos(a) * st * .5, Math.sin(a) * st * .5], [Math.cos(a) * st, Math.sin(a) * st]]);
    out.blades.push({ x: Math.cos(a) * st, y: Math.sin(a) * st, ...blade(L, len - st, dir, bend) }); return out;
  }
  const one = L.one ||= { ...L, comp: false, lobes: 0, teeth: 0, rows: new Map(), ratio: clamp(L.ratio * (L.palm ? 1 : .95), .22, .8) };
  if (L.palm) {
    const n = Math.min(7, 3 + 2 * Math.round(L.pairs / 3)), st = len * .34; out.stalks.push([[0, 0], [Math.cos(dir) * st * .5, Math.sin(dir) * st * .5], [Math.cos(dir) * st, Math.sin(dir) * st]]);
    const order = Array.from({ length: n }, (_, i) => i - (n - 1) / 2).sort((a, b) => Math.abs(b) - Math.abs(a)); for (const i of order) { const a = dir + i * mix(.62, .42, n / 9); out.blades.push({ x: Math.cos(dir) * st, y: Math.sin(dir) * st, ...blade({ ...one, ratio: clamp(L.ratio, .3, .7) }, len * .66 * (1 - .10 * Math.abs(i)), a, bend * .4 + i * .10) }); }
    return out;
  }
  const n = L.pairs, spine = []; let x = 0, y = 0; for (let i = 0; i <= 20; i++) { const a = dir + bend * 1.3 * (i / 20) ** 1.3; spine.push([x, y, a]); x += Math.cos(a) * len / 20; y += Math.sin(a) * len / 20; } out.stalks.push(spine.map(p => p.slice(0, 2)));
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const b = .14 + .82 * (i + (s > 0 ? .18 : 0)) / n, p = spine[Math.min(20, Math.round(b * 20))], z = len * .36 * Math.sin(Math.PI * clamp(b * (1.02 - L.frWide * .3) + .12)) ** .8 * 1.0, l = Math.max(.12 * len * (1 - b) + .02 * len, z * Math.min(1, 7 / n + .35)); out.blades.push({ x: p[0], y: p[1], small: 1, ...blade(one, l, p[2] + s * mix(1.15, .5, b), -s * .35) });
  }
  const e = spine[20]; out.blades.push({ x: e[0], y: e[1], small: 1, ...blade(one, len * .13, e[2], 0) }); return out;
}

export function flowerOf(g) {
  const f = g.f, p = g.p; if (!f?.o) return null; const pat = p?.pat || {}, many = f.np > 24;
  return { f, pat, many, inkedge: pat.edge > .5, nod: f.nod || 0, petals: Math.min(f.np, 30) };
}
/** A petal seen from the side folds over itself. The painter wants only its outline: every row goes from one side of what is seen to the other. */
function unfold(rows) {
  const n = rows.length, side = rows[Math.floor(n / 2)], turn = Math.sign((side[4][0] - side[0][0]) * -(rows[n - 1][2][1] - rows[0][2][1]) + (side[4][1] - side[0][1]) * (rows[n - 1][2][0] - rows[0][2][0])) || 1;
  const way = rows.map((_, i) => { const a = rows[Math.max(0, i - 1)][2], b = rows[Math.min(n - 1, i + 1)][2], x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; });
  let bad = 0; rows.forEach((r, i) => {
    const [tx, ty] = way[i], c = r[2], s = r.map(p => ((p[0] - c[0]) * -ty + (p[1] - c[1]) * tx) * turn); let ok = 1; for (let j = 0; j < 4; j++) if (s[j + 1] < s[j]) ok = 0; if (ok) return; bad++;
    let lo = 0, hi = 0; for (let j = 1; j < 5; j++) { if (s[j] < s[lo]) lo = j; if (s[j] > s[hi]) hi = j; } const A = r[lo].slice(), B = r[hi].slice(); for (let j = 0; j < 5; j++) r[j] = [mix(A[0], B[0], j / 4), mix(A[1], B[1], j / 4)];
  }); return bad / n;
}
/**
 * A petal that curls over, or is seen from its edge, has corners and creases where it folds, and the middle of a broad cupped one stands out like a gable. A painter lays it down as one clean shape: the outline of the
 * same petal if it were flat, as long and as wide as it looks from here, cut straight across into rows. half: its half width along its length.
 */
function flatten(rows, half) {
  const n = rows.length - 1, c0 = rows[0][2]; let far = 0, L = 0, wide = 0, w = [0, 0]; rows.forEach((r, i) => { const l = Math.hypot(r[2][0] - c0[0], r[2][1] - c0[1]), k = Math.hypot(r[4][0] - r[0][0], r[4][1] - r[0][1]); if (l > L) { L = l; far = i; } if (k > wide) { wide = k; w = [(r[4][0] - r[0][0]) / 2, (r[4][1] - r[0][1]) / 2]; } });
  let d = [rows[far][2][0] - c0[0], rows[far][2][1] - c0[1]]; const W = wide / 2 || 1e-9, nx = -w[1] / W, ny = w[0] / W, up = d[0] * nx + d[1] * ny, least = W * .62; if (Math.abs(up) < least && L < W * 2) { const more = (up < 0 ? -least : least) - up; d = [d[0] + nx * more, d[1] + ny * more]; }
  const l = Math.hypot(...d) || 1e-9, ax = d[0] / l, ay = d[1] / l, side = [[], []]; for (let i = 0; i <= 40; i++) { const t = (1 - Math.cos(Math.PI * i / 40)) / 2, f = half(t) * Math.sqrt(1 - (1 - Math.min(1, t / .07)) ** 2), g = mix(-.05, 1, t); [-1, 1].forEach((s, q) => { const x = d[0] * g + w[0] * s * f, y = d[1] * g + w[1] * s * f; side[q].push([x * ax + y * ay, y * ax - x * ay]); }); }
  const ring = [...side[0], ...side[1].reverse()]; let a = 1e9, b = -1e9; for (const q of ring) { a = Math.min(a, q[0]); b = Math.max(b, q[0]); } const out = []; let most = 0;
  for (let i = 0; i <= n; i++) {
    const t = mix(a, b, mix(.0005, .9995, (1 - Math.cos(Math.PI * i / n)) / 2)); let lo = 1e9, hi = -1e9; for (let j = 0; j < ring.length; j++) { const A = ring[j], B = ring[(j + 1) % ring.length]; if ((A[0] - t) * (B[0] - t) > 0 || A[0] === B[0]) continue; const y = mix(A[1], B[1], (t - A[0]) / (B[0] - A[0])); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (lo > hi) lo = hi = 0; if (i === 0 || i === n) lo = hi = (lo + hi) / 2; most = Math.max(most, hi - lo); out.push([0, 1, 2, 3, 4].map(j => { const y = mix(lo, hi, j / 4); return [c0[0] + t * ax - y * ay, c0[1] + t * ay + y * ax]; }));
  }
  return { rows: out, thin: Math.min(most, b - a) < Math.max(most, b - a) * .48 };
}
/** Half width of a petal, as gl/petal.js has it. */
function petalHalf(o, t) {
  const m = clamp(o.widest, .06, .94); let f;
  if (t < m) { const x = t / m, claw = mix(.05, .72, o.base * o.base) * (o.stalk > .001 ? .15 : 1); f = mix(claw, 1, Math.max(x * (2 - x), 0) ** mix(1.5, .5, o.base)); }
  else { const x = (1 - t) / (1 - m); f = Math.max(x * (2 - x), 0) ** (o.tip < 0 ? .5 + .12 * o.tip : mix(.5, 1.7, Math.min(1, o.tip))); } return f;
}
/**
 * A flower as flat parts, from the back to the front, radius R, seen `lean` radians off its face and turned by `roll`. open 0..1.
 * { kind: 'petal', rows: [[x, y] x 5], hw, front, i, q } { kind: 'thread', pts } { kind: 'dot', x, y, r } { kind: 'disc', x, y, r, squash }
 */
export function flowerParts(F, R, lean, roll, open, rnd, foot = false) {
  const { f } = F, parts = [], cl = Math.cos(lean), sl = Math.sin(lean), cr = Math.cos(roll), sr = Math.sin(roll), shut = 1 - open;
  // axis of the flower: toward us, tipped up by lean. Three dimensions in, sheet and depth out
  const flat = (x, y, z) => { const Y = y * cl + z * sl, Z = -y * sl + z * cl; return [x * cr - Y * sr, x * sr + Y * cr, Z]; };
  const petal = (o, a, tilt, scale, q, layer, i, sepal) => {
    // the point of a broad petal curls out of sight on the plant. Painted flat it would only be a corner, so there broad petals are round
    if (o.tip > 0) o = { ...o, tip: o.tip * (1 - smooth(.5, .9, o.W / o.L)) };
    const ca = Math.cos(a), sa = Math.sin(a), len = R * o.L * scale * mix(.78, 1, open), W = R * o.W * .5 * scale, n = clamp(Math.round(len / .0010), F.many ? 10 : 18, F.many ? 24 : 52), rows = [], blunt = o.tip < 0 ? 1 : clamp(1 - o.tip * 1.6), at = k => { const s = k / n; return mix(s, 1 - (1 - s) ** 2, blunt); }; let u = R * (f.rec || .07) * (1 - .6 * q) * open, z = R * (f.dome || 0) * q;
    let far = 0; const st = o.stalk || 0;                                            // the rows stand closer toward a broad tip, or it would have corners
    for (let k = 0; k <= n; k++) {
      const t = at(k), step = len * (at(k + 1) - t), th = mix(.62 - 1.24 * t, tilt - o.curl * t ** 1.3, open), hw = Math.max(mix(Math.max(.3 * len * Math.sin(Math.PI * clamp(t * .92 + .04)) ** .9, Math.min(W * .9, len * .34) * petalHalf(o, t)), W * petalHalf(o, clamp((t - st) / (1 - st))), open), 0), cup = mix(1.25, o.cup * .9, open), row = [];
      for (let j = -2; j <= 2; j++) { const x = j / 2, an = x * cup, sx = Math.abs(cup) > .02 ? Math.sin(an) / cup * hw : x * hw, up = Math.abs(cup) > .02 ? (1 - Math.cos(an)) / cup * hw : 0, notch = o.tip < 0 ? 1 + o.tip * .19 * (1 - Math.min(1, Math.abs(x) * 2)) * smooth(.6, 1, t) : 1, U = (u - Math.cos(th) * up) * notch, Z = z * notch + Math.sin(th) * up; const [X, Y, D] = flat(ca * U - sa * sx, sa * U + ca * sx, Z); row.push([X, Y]); if (j === 0) far += D; }
      rows.push(row); u += Math.sin(th) * step; z += Math.cos(th) * step;
    }
    let thin = false, flat_ = false; { const bad = unfold(rows), c = rows[0][2], way = rows.map(r => Math.hypot(r[2][0] - c[0], r[2][1] - c[1])); if (bad > (F.many ? .15 : .04) || way[n] < Math.max(...way) * .985 || !F.many && o.W > o.L * .52) { const q = flatten(rows, t => petalHalf(o, clamp((t - st) / (1 - st)))); rows.splice(0, n + 1, ...q.rows); thin = q.thin; flat_ = true; } }
    const hw = rows.map(r => .5 * Math.hypot(r[4][0] - r[0][0], r[4][1] - r[0][1])), away = Math.sin(tilt) * sa * sl;     // which face of it do we see
    parts.push({ kind: 'petal', rows, hw, q, i, sepal, thin, flat: flat_, front: Math.cos(tilt) * cl - away > -.12, depth: far / (n + 1) + layer * R * .02 + (sepal ? -R * .5 : 0) });
  };
  const steps = f.spiral ? Math.max(f.np - 1, 1) : Math.max(Math.round(f.np / f.n) - 1, 1), np = F.petals, az = rnd() * TAU;
  if (f.ns) for (let i = 0; i < Math.min(f.ns, 6); i++) petal(f.s, (i + .5) / Math.min(f.ns, 6) * TAU + az, f.s.tilt, 1, 0, -9, i, 1);
  for (let k = 0; k < np; k++) {
    const kk = F.many ? k * (f.np - 1) / (np - 1) : k, layer = f.spiral ? kk : Math.floor(k / f.n), q0 = layer / steps, q = q0 ** (f.tpow || 1), S = {}; for (const n in f.o) S[n] = mix(f.o[n], f.i[n], q);
    if (F.many && f.np > 40) S.W *= 1.25; const a = az + (f.spiral ? k * 2.399963 : (k % f.n) / f.n * TAU + (layer % 2) * Math.PI / f.n); petal(S, a, S.tilt, mix(.97, 1.03, rnd()), q0, F.many ? k : layer * 2 + (k % f.n) * .01, k, 0);
  }
  // the heart of it
  if (open > .5) {
    const at = (a, tilt, L, r0 = 0, lift = 0) => flat(Math.cos(a) * (r0 + Math.sin(tilt) * L), Math.sin(a) * (r0 + Math.sin(tilt) * L), lift + Math.cos(tilt) * L), st = f.st || {}, front = R * 3;
    if (f.disc?.n) { const D = f.disc, c = flat(0, 0, R * D.r * D.dome * .6); parts.push({ kind: 'disc', x: c[0], y: c[1], r: R * D.r * 1.02, squash: Math.max(.45, cl), roll, depth: R * .3 }); for (let k = 0; k < 46; k++) { const q = Math.sqrt((k + .5) / 46), a = k * 2.399963, d = flat(Math.cos(a) * R * D.r * q, Math.sin(a) * R * D.r * q, R * D.r * D.dome * (1 - q * q)); parts.push({ kind: 'dot', x: d[0], y: d[1], r: R * D.r * .085, depth: front + k * 1e-4, disc: 1 }); } }
    if (f.co?.n) { const c = f.co, n = c.dome ? 34 : 40; for (let k = 0; k < n; k++) { const a = c.dome ? k * 2.399963 : k / n * TAU, q = c.dome ? Math.sqrt((k + .5) / n) : 1, tilt = c.dome ? .05 + q * c.tilt : c.tilt; parts.push({ kind: 'thread', pts: [at(a, tilt, R * .1), at(a, tilt, R * c.L * .5, 0, 0), at(a, tilt - c.curl * .3, R * c.L)].map(p => [p[0], p[1]]), w: .55, depth: R * .32 }); } }
    const n = Math.min(st.n || 0, f.disc?.n ? 0 : 15); for (let k = 0; k < n; k++) { const crowd = st.n > 7, q = crowd ? Math.sqrt((k + .5) / n) : 1, a = crowd ? k * 2.399963 + .2 : (k + .5) / n * TAU + az, tilt = mix(st.b, st.a, q * q), L = R * st.L * mix(.75, 1, q), e = at(a, tilt, L, R * st.r * q), m = at(a, tilt * .8, L * .5, R * st.r * q), s = at(a, 0, 0, R * st.r * q); parts.push({ kind: 'thread', pts: [s, m, e].map(p => [p[0], p[1]]), w: .7, depth: R * .35 }, { kind: 'dot', x: e[0], y: e[1], r: clamp(R * st.W * .75, R * .022, R * .06), depth: R * .36, sac: 1 }); }
    if (f.ca?.n && f.ca.pod) { const c = flat(0, 0, R * f.ca.L * .8); parts.push({ kind: 'disc', x: c[0], y: c[1], r: R * f.ca.W * .6, squash: Math.max(.5, cl), roll, depth: R * .4 }); }
    else if (f.ca?.n) { const e = at(az, f.ca.a || 0, R * f.ca.L); parts.push({ kind: 'thread', pts: [[0, 0], [e[0] * .5, e[1] * .5], [e[0], e[1]]], w: 1.1, depth: R * .37 }, { kind: 'dot', x: e[0], y: e[1], r: R * .04, depth: R * .38 }); }
  }
  if (lean > 1.1) { const c = flat(0, 0, R * .03); parts.push({ kind: 'disc', x: c[0], y: c[1], r: R * (open > .5 ? .125 : .085), squash: .8, roll, depth: R * 9, calyx: 1 }); }
  // every flower fills the same circle, whether it lies open or hangs like a bell. foot: it is held where its stalk ends, else by its middle
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9; const see = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }; for (const p of parts) if (p.kind === 'petal') for (const r of p.rows) for (const q of r) see(q[0], q[1]);
  const k = 2 * R / Math.max(x1 - x0, y1 - y0, 1e-6), mx = foot ? 0 : (x0 + x1) / 2, my = foot ? 0 : (y0 + y1) / 2, fit = q => { q[0] = (q[0] - mx) * k; q[1] = (q[1] - my) * k; };
  for (const p of parts) if (p.kind === 'petal') { for (const r of p.rows) for (const q of r) fit(q); p.hw = p.hw.map(w => w * k); } else if (p.kind === 'thread') p.pts.forEach(fit); else { const q = [p.x, p.y]; fit(q); [p.x, p.y] = q; p.r *= k; }
  return parts.sort((a, b) => a.depth - b.depth);
}

// ---------------------------------------------------------------- room to grow
export class Room {
  constructor(ink, y0, y1, cell = .0045) { this.ink = ink; this.y0 = y0; this.y1 = y1; this.nx = Math.round(ink.C / cell); this.cx = ink.C / this.nx; this.ny = Math.max(1, Math.ceil((y1 - y0) / cell)); this.cy = (y1 - y0) / this.ny; this.a = new Uint8Array(this.nx * this.ny); }
  _each(X, Y, r, f) { const k = this.ink.wide(Y), i0 = Math.floor((X - r * k) / this.cx), i1 = Math.floor((X + r * k) / this.cx), j0 = Math.floor((Y - r - this.y0) / this.cy), j1 = Math.floor((Y + r - this.y0) / this.cy); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (f(((i % this.nx) + this.nx) % this.nx, j) === false) return false; return true; }
  mark(X, Y, r = 0) { this._each(X, Y, r, (i, j) => { if (j >= 0 && j < this.ny) this.a[j * this.nx + i] = 1; }); }
  open(X, Y) { const j = Math.floor((Y - this.y0) / this.cy); if (j < 0 || j >= this.ny) return false; const i = Math.floor(X / this.cx); return !this.a[j * this.nx + ((i % this.nx) + this.nx) % this.nx]; }
  /** Marks all that the ink has laid since its triangle number `from`. */
  fill(ink, from = 0) {
    const { p, idx } = ink, { cx, cy, nx, ny } = this; for (let t = from; t < idx.length; t += 3) {
      const P = [0, 1, 2].map(k => [p[idx[t + k] * 2] * ink.C / cx - .5, (p[idx[t + k] * 2 + 1] * ink.S - this.y0) / cy - .5]), [a, b, c] = P, s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(s) < 1e-9) continue;
      const i0 = Math.floor(Math.min(a[0], b[0], c[0])), i1 = Math.ceil(Math.max(a[0], b[0], c[0])), j0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), j1 = Math.min(ny - 1, Math.ceil(Math.max(a[1], b[1], c[1]))), e = Math.min(1, .6 * Math.hypot(1, 1) * Math.max(...P.map((q, k) => Math.hypot(P[(k + 1) % 3][0] - q[0], P[(k + 1) % 3][1] - q[1]))) / Math.abs(s));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { let in_ = true; for (let k = 0; k < 3 && in_; k++) { const [x0, y0] = P[k], [x1, y1] = P[(k + 1) % 3]; if (((x1 - x0) * (j - y0) - (y1 - y0) * (i - x0)) / s < -e) in_ = false; } if (in_) this.a[j * nx + ((i % nx) + nx) % nx] = 1; }
    }
  }
  /** How much of these places [X, Y, r] is free, 0..1. Outside the field counts as taken. */
  free(places) { let n = 0; for (const [X, Y, r] of places) if (this._each(X, Y, r || 0, (i, j) => j >= 0 && j < this.ny && !this.a[j * this.nx + i])) n++; return n / Math.max(1, places.length); }
}
/** Some places on a leaf that lies along x, in its own metres, by which one can tell whether it fits. */
const spots = parts => { const out = [], some = parts.blades.length > 5 ? 2 : 8; for (const b of parts.blades) for (let k = 0; k <= some; k++) { const i = Math.round(rowAt(b, mix(.04, .98, k / some))), [x, y, a] = b.mid[i], nx = -Math.sin(a), ny = Math.cos(a); for (const w of [-b.r[i], 0, b.l[i]]) out.push([b.x + x + nx * w, b.y + y + ny * w]); } return out; };

// ---------------------------------------------------------------- putting motifs on the sheet, with whatever pen the pot is done in
/** Moves a motif from its own metres to the sheet. */
export const put = (ink, X, Y) => ([x, y]) => [X + x * ink.wide(Y + y), Y + y];
export function drawLeaf(ink, pen, X, Y, parts, info = {}) {
  const to = put(ink, X, Y); for (const s of parts.stalks) pen.stem(s.map(to), .8, .5, { ...info, stalk: 1 });
  for (const b of parts.blades) {
    const at = put(ink, X, Y), rows = [], edge = [[], []], mid = b.mid.map(([x, y]) => at([b.x + x, b.y + y]));
    b.mid.forEach(([x, y, a], i) => { const nx = -Math.sin(a), ny = Math.cos(a), P = w => at([b.x + x + nx * w, b.y + y + ny * w]); edge[0].push(P(b.l[i])); edge[1].push(P(-b.r[i])); rows.push({ mid: mid[i], l: b.l[i], r: b.r[i], nx, ny, b: b.b[i] }); });
    pen.leaf({ rows, edge, mid, len: b.len, small: b.small || b.len < .022, src: b, at: (t, w) => { const i = rowAt(b, t), j = Math.min(b.n - 1, Math.floor(i)), k = i - j, p = b.mid[j], q = b.mid[j + 1], a = p[2], h = w > 0 ? mix(b.l[j], b.l[j + 1], k) : mix(b.r[j], b.r[j + 1], k); return at([b.x + mix(p[0], q[0], k) - Math.sin(a) * h * w, b.y + mix(p[1], q[1], k) + Math.cos(a) * h * w]); } }, info);
  }
}
export function drawFlower(ink, pen, X, Y, parts, R, info = {}) {
  const at = put(ink, X, Y);
  for (const p of parts) {
    if (p.kind === 'petal') { const rows = p.rows.map(r => r.map(at)); pen.petal({ rows, hw: p.hw, q: p.q, i: p.i, sepal: p.sepal, thin: p.thin, flat: p.flat, front: p.front, R, at: (t, u) => { const n = rows.length - 1, i = clamp(t) * n, j = Math.min(n - 1, Math.floor(i)), k = i - j, c = (clamp(u, -1, 1) + 1) * 2, d = Math.min(3, Math.floor(c)), e = c - d, P = (r, h) => [mix(rows[r][d][h], rows[r][d + 1][h], e)][0]; return [mix(P(j, 0), P(j + 1, 0), k), mix(P(j, 1), P(j + 1, 1), k)]; } }, info); }
    else if (p.kind === 'thread') pen.thread(curve(p.pts.map(at), 4), p.w, R, info); else if (p.kind === 'dot') pen.dot(...at([p.x, p.y]), p.r, p, R, info); else pen.disc(...at([p.x, p.y]), p.r, p.squash, R, p.calyx ? { ...info, calyx: 1 } : info);
  }
}
/** Turns the rows of a leaf into a strip of the ink: across from one edge to the other. half: only that side of the midrib. grow: metres wider. */
export function leafStrip(ink, l, half = 0, grow = 0) {
  let rows = l.rows; if (grow > 0) {                                          // what stands out all round has to go round the two ends as well
    const n = rows.length, cap = (i, j) => { const e = rows[i], k = ink.wide(e.mid[1]), x = (e.mid[0] - rows[j].mid[0]) / k, y = e.mid[1] - rows[j].mid[1], q = Math.hypot(x, y) || 1; return [.35, .65, .87, 1].map(t => { const w = grow * (1 - Math.sqrt(1 - t * t)), s = 1 - t; return { ...e, l: e.l * s - w, r: e.r * s - w, mid: [e.mid[0] + x / q * grow * t * k, e.mid[1] + y / q * grow * t] }; }); }; rows = [...cap(0, 1).reverse(), ...rows, ...cap(n - 1, n - 2)]; }
  return rows.map(({ mid: [X, Y], l: a, r: c, nx, ny, b }) => { const k = ink.wide(Y), hi = half < 0 ? 0 : a + grow, lo = half > 0 ? 0 : -c - grow, m = (hi + lo) / 2, hw = Math.max(0, (hi - lo) / 2), P = w => [X + nx * (m + w) * k, Y + ny * (m + w), w]; return { at: [P(-hw - PAD), P(hw + PAD)], hw, b }; });
}
/** The same for a petal, which is curved, so it has five places across. */
export function petalStrip(ink, p, grow = 0) {
  const n = p.rows.length, edge = (i, s) => {                               // outward from this edge, at a right angle to it
    const at = q => p.rows[q][s], A = at(Math.max(0, i - 1)), B = at(Math.min(n - 1, i + 1)), c = p.rows[i][2], e = at(i), k = ink.wide(e[1]); let x = -(B[1] - A[1]), y = (B[0] - A[0]) / k; const l = Math.hypot(x, y) || 1; x /= l; y /= l;
    let side = x * (e[0] - c[0]) / k + y * (e[1] - c[1]); if (Math.abs(side) < 1e-6) side = s ? -1 : 1; const d = (PAD + Math.max(grow, 0)) * Math.sign(side); return [e[0] + x * d * k, e[1] + y * d];
  };
  const out = p.rows.map((r, i) => { const w = p.hw[i], hw = Math.max(0, w + grow), far = w + PAD + Math.max(grow, 0); return { at: [[...edge(i, 0), -far], [...r[0], -w], [...r[1], -w / 2], [...r[2], 0], [...r[3], w / 2], [...r[4], w], [...edge(i, 4), far]], hw, b: i / (n - 1) }; });
  // a round end is closed: between what stands out to the left of its last point and what stands out to the right there is a gap
  if (p.flat) for (const i of [0, n - 1]) { const r = out[i], a = p.rows[i][2], c = p.rows[n - 1 - i][2], k = ink.wide(a[1]), x = (a[0] - c[0]) / k, y = a[1] - c[1], l = (PAD + Math.max(grow, 0)) / (Math.hypot(x, y) || 1), M = [a[0] + x * l * k, a[1] + y * l], cap = { ...r, at: [[...M, r.at[0][2]], ...r.at.slice(1, 6), [...M, r.at[6][2]]] }; if (i) out.push(cap); else out.unshift(cap); }
  return out;
}
/** The outline of a petal as lines for a pen: one round it, or if it ends in a point one up each side. */
export const rim = p => p.flat ? [[...p.rows.map(r => r[0]), ...p.rows.slice(0, -1).reverse().map(r => r[4])]] : [0, 4].map(s => p.rows.map(r => r[s]));

// ---------------------------------------------------------------- how a stem runs over the pot
/** Leaves wherever there is room beside a stem, the largest that fits. pts: the stem. */
function leaves(ink, pen, room, L, pts, rnd, o) {
  const { big, small = big * .4, step, lean = .85, from = 0, info = {}, bendy = .5, need = 1 } = o, sides = L.pairsOf ? [1, -1] : [1]; let walk = step * from, hand = o.hand || 1, done = 0; const D = [];
  // what fits is tried with the outline of one leaf, turned and made smaller, because growing each one anew takes far longer
  const R0 = big, trial = [-1, 1].map(side => [.6, 1.0].map(q => { const bend = -side * bendy * q; return { bend, at: spots(leafParts(L, R0, 0, bend)) }; }));
  const fits = (P, X, Y, k, c, s, z, lay) => { const near = Math.max(.008, z * R0 * .20); let miss = 0; for (const [x, y] of P) { const u = (x * c - y * s) * z, v = (x * s + y * c) * z; if (u * u + v * v < near * near) continue; const px = X + u * ink.wide(Y + v), py = Y + v; if (lay) room.mark(px, py, .003); else if (!room.open(px, py) && (need >= 1 || ++miss > P.length * (1 - need))) return false; } return true; };
  for (let i = 1; i < pts.length; i++) {
    const [X, Y] = pts[i], k = ink.wide(Y), dx = (X - pts[i - 1][0]) / k, dy = Y - pts[i - 1][1], l = Math.hypot(dx, dy); walk += l; if (walk < step) continue; walk -= step; const dir = Math.atan2(dy, dx);
    for (const s of sides) {
      let best = null; const side = hand * s, t = trial[side > 0 ? 1 : 0][rnd() < .5 ? 0 : 1], size = mix(.92, 1.08, rnd());
      for (const turn of [lean, lean * .65, lean * 1.35, lean * 1.7]) { const a = dir + side * turn, c = Math.cos(a), q = Math.sin(a); for (let z = big; z >= small && !(best && best.z >= z); z *= .86) if (fits(t.at, X, Y, k, c, q, z * size / R0)) { best = { z, a, c, q }; break; } }
      if (best) { D.push([X, Y, leafParts(L, best.z * size, best.a, t.bend), { ...info, side, k: done }]); fits(t.at, X, Y, k, best.c, best.q, best.z * size / R0, 1); done++; }
    }
    hand = -hand;
  }
  return () => { for (const [X, Y, p, i] of D) drawLeaf(ink, pen, X, Y, p, i); };
}
const track = (room, pts, r) => { for (let i = 0; i < pts.length; i++) { room.mark(pts[i][0], pts[i][1], r); if (i) room.mark((pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2, r); } };

/** The great scroll: one stem that waves round the whole pot, a flower in every hollow with a tendril coiled about it, and leaves in all the room that is left. */
export function scroll(ink, pen, y0, y1, g, rnd, o = {}) {
  const h = y1 - y0, C = ink.C, L = leafOf(g), F = flowerOf(g), n = Math.max(2, Math.round(C / (h * (o.wide || 1.08)) / 2)) * 2, w = C / n, amp = h * .37, mid = (y0 + y1) / 2, shift = rnd() * C, room = new Room(ink, y0, y1), Rf = Math.min(h * .235, w * .27), hand = rnd() < .5 ? 1 : -1;
  const X = x => shift + x * hand, wave = x => mid + amp * Math.cos(Math.PI * x / w) * (1 + .10 * Math.cos(2 * Math.PI * x / w)), vine = [], coils = [], blooms = [];
  for (let i = 0; i <= n * 26; i++) { const x = i / 26 * w; vine.push([X(x), wave(x)]); }
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? -1 : 1, cx = i * w, cy = mid - s * amp * .30, x0 = cx + w * .40, dx = x0 - cx, dy = (wave(x0) - cy) * s, a0 = Math.atan2(dy, dx), r0 = Math.hypot(dx, dy), pts = [];
    for (let k = 0; k <= 34; k++) { const t = k / 34, a = a0 - t * 3.75, r = mix(r0, Rf * .92, smooth(0, 1, t) ** .8); pts.push([X(cx + Math.cos(a) * r), cy + Math.sin(a) * r * s * mix(1, .97, t)]); } coils.push(pts);
    const face = i % 2 && F?.nod > .5 ? 1.0 : i % 2 ? .62 : 0; blooms.push({ X: X(cx), Y: cy, lean: F?.nod > .7 ? 1.35 : face, s });
  }
  track(room, vine, .0015); for (const c of coils) track(room, c, .0015); for (const b of blooms) for (let a = 0; a < TAU; a += .35) for (const q of [.2, .5, .8, 1.02]) room.mark(b.X + Math.cos(a) * Rf * q * ink.wide(b.Y), b.Y + Math.sin(a) * Rf * q, .002);
  const thin = L.ratio < .26, big = h * (thin ? .52 : mix(.40, .27, clamp((L.ratio - .3) / .7))) * (L.comp ? 1.25 : 1), step = h * (thin ? .13 : .17) * (L.comp ? 1.3 : 1);
  const jobs = [leaves(ink, pen, room, L, vine, rnd, { big, small: big * .42, step, lean: thin ? .5 : .85, info: { on: 'vine' } }), ...coils.map((c, i) => leaves(ink, pen, room, L, c, rnd, { big: big * .85, small: big * .34, step: step * .9, from: .5, hand: i % 2 ? 1 : -1, lean: .8, info: { on: 'coil' } }))];
  // buds and little curls where the leaves left a gap
  const late = []; for (const c of [vine, ...coils]) for (let i = 6; i < c.length - 4; i += 7) for (const s of [1, -1]) {
    const dir = Math.atan2(c[i][1] - c[i - 1][1], (c[i][0] - c[i - 1][0]) / ink.wide(c[i][1])) + s * .9, l = h * mix(.11, .17, rnd()), pts = []; let x = 0, y = 0; for (let k = 0; k <= 14; k++) { const t = k / 14, a = dir - s * (t * t) * 4.6; pts.push([x, y]); x += Math.cos(a) * l / 14 * (1 - .55 * t); y += Math.sin(a) * l / 14 * (1 - .55 * t); }
    const P = pts.map(put(ink, ...c[i])); if (room.free(P.slice(3).map(p => [p[0], p[1], .004])) < 1) continue; track(room, P.slice(2), .005); late.push(() => pen.tendril(P));
  }
  pen.stem([...vine], 1, 1, { main: 1, loop: 1 }); for (const c of coils) pen.stem(c, .95, .7, { coil: 1 }); for (const f of late) f(); for (const j of jobs) j();
  blooms.forEach((b, i) => { if (!F) { const p = leafParts(L, Rf * 1.7, Math.PI / 2, 0); return drawLeaf(ink, pen, b.X, b.Y - Rf * .85, p, { main: 1 }); } const roll = b.lean ? (b.s > 0 ? Math.PI : 0) + (F.nod > .7 ? Math.PI : 0) + (rnd() - .5) * .3 : rnd() * TAU, parts = flowerParts(F, Rf * 1.02, b.lean, F.nod > .7 ? Math.PI + (rnd() - .5) * .3 : roll, 1, rnd), cup = parts.find(p => p.calyx);
    if (cup && F.nod > .7) {                                                      // a bell hangs by a short stalk from whatever runs above it
      const E = put(ink, b.X, b.Y)([cup.x, cup.y]), k = ink.wide(E[1]); let S = null, near = 1e9; for (const c of [vine, coils[i]]) for (const [x, y] of c) for (const off of [0, C, -C]) { const l = Math.hypot((x + off - E[0]) / k, y - E[1] - Rf * .3); if (y > E[1] + Rf * .05 && l < near) { near = l; S = [x + off, y]; } }
      if (S) { const T = [mix(S[0], E[0], .75), Math.max(S[1], E[1] + Rf * .30)], P = []; for (let j = 0; j <= 8; j++) { const t = j / 8, u = 1 - t; P.push([u * u * S[0] + 2 * u * t * T[0] + t * t * E[0], u * u * S[1] + 2 * u * t * T[1] + t * t * E[1]]); } pen.stem(P, .8, .75, {}); }
    }
    drawFlower(ink, pen, b.X, b.Y, parts, Rf, { main: 1, i });
  });
  return { n, w, Rf, room };
}

/** A flowering twig as trees have it: it goes on in short straight steps, forks, and carries flowers on short spurs. */
export function branch(ink, pen, y0, y1, g, rnd, o = {}) {
  const h = y1 - y0, C = ink.C, L = leafOf(g), F = flowerOf(g), room = new Room(ink, y0, y1), n = o.n || Math.max(1, Math.round(C / (h * 3.1))), hand = rnd() < .5 ? 1 : -1, wood = [], shoots = [], shift = C * .25 + (mix(-.12, .12, rnd()) - hand * .36) * C / n, Rf = o.R || h * .15;      // u = .25 looks at us, so a branch crosses there
  const grow = (X, Y, dir, len, w, depth) => {
    const pts = [[X, Y]]; let a = dir, x = X, y = Y, since = 0; const steps = Math.max(3, Math.round(len / Math.max(h * .13, .015))), forks = [], most = h < .12 ? 1 : 3, apart = h * [.30, .24, .20][Math.min(depth, 2)];
    for (let i = 0; i < steps; i++) {
      const l = len / steps * mix(.75, 1.25, rnd()); a += (rnd() - .5) * mix(1.05, .6, depth / 3) + (i % 2 ? .22 : -.22) * hand; const want = hand > 0 ? .22 : Math.PI - .22, off = Math.atan2(Math.sin(want - a), Math.cos(want - a)); a += off * .22;
      const q = (y - y0) / h; if (q > .80 && Math.sin(a) > 0) a -= Math.cos(a) * .7; if (q < .20 && Math.sin(a) < 0) a = Math.atan2(Math.abs(Math.sin(a)) * .6 + .1, Math.cos(a)); x += Math.cos(a) * l * ink.wide(y); y = clamp(y + Math.sin(a) * l, y0 + h * .05, y1 - h * .06); pts.push([x, y]); since += l; if (i > 0 && depth < most && since > apart) { forks.push([x, y, a, i / steps]); since = 0; }
    }
    const line = curve(pts, 5); if (depth && room.free(line.slice(6).map(p => [p[0], p[1], .004])) < .86) return; track(room, line, .0035); wood.push([line, w, depth]); shoots.push([line, depth]); forks.forEach(([x, y, a, q], i) => { if (rnd() < [.95, .8, .5][depth]) { const s = (i % 2 ? 1 : -1) * ((y - y0) / h > .7 ? -hand : (y - y0) / h < .3 ? hand : 1); grow(x, y, a + s * mix(.55, 1.05, rnd()), len * mix(.34, .56, rnd()) * (1 - q * .35), w * mix(.62, .5, q), depth + 1); } });
  };
  for (let i = 0; i < n; i++) grow(shift + i * C / n, y0 + h * mix(.10, .22, rnd()), hand > 0 ? .55 : Math.PI - .55, C / n * .74, 1, 0);
  const fl = [], buds = []; for (const [line, depth] of shoots) for (let i = depth ? 4 : 12; i < line.length; i += 3) {
    const s = rnd() < .5 ? 1 : -1, a = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0]) + s * mix(.7, 1.5, rnd()), bud = rnd() < .30, R = Rf * (bud ? .42 : mix(.82, 1.08, rnd())), l = R * (bud ? 1.4 : 1.05), X = line[i][0] + Math.cos(a) * l * ink.wide(line[i][1]), Y = line[i][1] + Math.sin(a) * l, ring = []; for (let t = 0; t < TAU; t += .5) ring.push([X + Math.cos(t) * R * .92 * ink.wide(Y), Y + Math.sin(t) * R * .92, .002]); if (room.free(ring) < (bud ? .8 : h < .12 ? .62 : .74)) continue; for (const q of [0, .5, 1]) for (const r of ring) room.mark(mix(X, r[0], q), mix(Y, r[1], q), .003); (bud ? buds : fl).push([X, Y, R, a, line[i]]);
  }
  const thin = L.ratio < .26, jobs = shoots.map(([l, d]) => leaves(ink, pen, room, L, l, rnd, { big: h * (thin ? .34 : .20) * (L.comp ? 1.5 : 1), small: h * .09, step: h * .10, from: rnd(), info: { on: 'twig' } }));
  for (const [l, w, d] of wood.reverse()) pen.stem(l, 2.6 * w, .8 * w, { wood: 1, d }); for (const j of jobs) j();
  for (const [X, Y, R, a, s] of buds) { pen.stem([s, [X - Math.cos(a) * R * .8 * ink.wide(Y), Y - Math.sin(a) * R * .8]], .7, .7, {}); if (F) drawFlower(ink, pen, X - Math.cos(a) * R * .9 * ink.wide(Y), Y - Math.sin(a) * R * .9, flowerParts(F, R * 1.2, 1.45, a - Math.PI / 2, 0, rnd, true), R, { bud: 1 }); }
  for (const [X, Y, R, a, s] of fl) { pen.stem([s, [X, Y]], .6, .6, {}); if (F) drawFlower(ink, pen, X, Y, flowerParts(F, R, rnd() < .45 ? 0 : mix(.4, 1.1, rnd()), a - Math.PI / 2, 1, rnd), R, {}); }
  return { n };
}

/** One sprig standing by itself: a stem with leaves that get smaller upward, and a flower where it ends. (X, Y) is its foot. within: [lowest, highest] place its flower may reach */
export function sprig(ink, pen, X, Y, len, dir, g, rnd, o = {}) {
  const L = leafOf(g), F = flowerOf(g), N = 26, room = o.room || new Room(ink, Y - len * .3, Y + len * 1.6); let bend = o.bend ?? (rnd() - .5) * .9, pts;
  const walk = () => { let x = 0, y = 0; pts = []; for (let i = 0; i <= N; i++) { const t = i / N, a = dir + bend * (t - .25) * 1.6 + .12 * Math.sin(t * 7); pts.push([x, y]); x += Math.cos(a) * len / N; y += Math.sin(a) * len / N; } }; walk();
  // it bends less, and if that is not enough it stays shorter, until its flower has room. One that hangs needs some over its crook too
  if (o.within) { const R = F ? o.R || len * .23 : 0, [up, down] = F?.nod > .7 ? [1.6, 1.4] : [1.08, 1.08], level = Math.sin(dir) > .7 ? 1 : .86, out = () => { const y = Y + pts[N][1]; return y + R * up > o.within[1] || y - R * down < o.within[0]; }; for (let i = 0; i < 30 && out(); i++) { if (i < 12) bend *= level; else len *= .94; walk(); } }
  const line = pts.map(put(ink, X, Y)), thin = L.ratio < .26, big = (o.leaf || len * (thin ? .62 : mix(.46, .30, clamp((L.ratio - .3) / .7)))) * (L.comp ? 1.3 : 1), end = line[N], a = Math.atan2(end[1] - line[N - 2][1], (end[0] - line[N - 2][0]) / ink.wide(end[1])), Rf = o.R || len * .23, bloom = F && o.flower !== 0, nods = bloom && F.nod > .7, over = Math.cos(a) < 0 ? -1 : 1;
  // a flower that nods hangs from a crook: up, over and down again
  if (nods) { const k = ink.wide(end[1]), hook = curve([[0, 0], [.16, .42], [.52, .66], [.90, .52]].map(([x, y]) => [end[0] + over * x * Rf * k, end[1] + y * Rf]), 5); line.push(...hook.slice(1)); }
  const hang = line[line.length - 1], cx = nods ? hang[0] : end[0], cy = nods ? hang[1] - Rf * .9 : end[1];
  if (bloom) for (let t = 0; t < TAU; t += .4) for (const q of [.3, .7, 1]) room.mark(cx + Math.cos(t) * Rf * q * ink.wide(cy), cy + Math.sin(t) * Rf * q, .003);
  track(room, line, .0015);
  const job = leaves(ink, pen, room, L, line, rnd, { big, small: big * .35, step: len * (L.pairsOf ? .17 : .115), from: .35, lean: thin ? .42 : .82, hand: rnd() < .5 ? 1 : -1, info: { on: 'sprig' }, need: .93 });
  const twigs = []; if (bloom && o.buds !== 0) for (const s of [1, -1]) { const i = Math.round(N * mix(.55, .8, rnd())), b = a + s * mix(.6, .95, rnd()), l = len * mix(.18, .30, rnd()), R = Rf * .5, E = [line[i][0] + Math.cos(b) * l * ink.wide(line[i][1]), line[i][1] + Math.sin(b) * l], ring = []; for (let t = 0; t < TAU; t += .7) ring.push([E[0] + Math.cos(t) * R * .8 * ink.wide(E[1]), E[1] + Math.sin(t) * R * .8, .001]); if (room.free(ring) < .9) continue; for (const r of ring) room.mark(r[0], r[1], .004); twigs.push([line[i], E, b, R]); }
  pen.stem(line, 1, .7, {}); for (const [s, E, b] of twigs) pen.stem(curve([s, [mix(s[0], E[0], .5), mix(s[1], E[1], .5) - len * .012], E], 6), .7, .6, {}); job();
  for (const [, E, b, R] of twigs) drawFlower(ink, pen, E[0] - Math.cos(b) * R * .85 * ink.wide(E[1]), E[1] - Math.sin(b) * R * .85, flowerParts(F, R * 1.15, 1.45, b - Math.PI / 2, 0, rnd, true), R, { bud: 1 });
  if (nods) drawFlower(ink, pen, hang[0], hang[1], flowerParts(F, Rf, 1.35, Math.PI + over * .12 + (rnd() - .5) * .2, 1, rnd, true), Rf, { main: 1 });
  else if (bloom) drawFlower(ink, pen, end[0], end[1], flowerParts(F, Rf, o.lean ?? mix(.15, .75, rnd()), a - Math.PI / 2, 1, rnd), Rf, { main: 1 });
  return { end, room };
}

// ---------------------------------------------------------------- borders. n is always a whole number, so they close
const count = (ink, Y, w) => Math.max(3, Math.round(ink.C / ink.wide(Y) / w));
export const borders = {
  /** The Greek and Chinese key: a square spiral that runs into the next. */
  fret(ink, pen, y0, y1) {
    const h = y1 - y0, n = count(ink, (y0 + y1) / 2, h * 1.55), w = ink.C / n, u = h / 5.4, X = q => q * w, t = pen.lineW ? Math.max(pen.lineW, u * .24) : u * .24;
    ink.ring(y0 + .2 * u, t, pen.bar()); for (let i = 0; i < n; i++) ink.bars([[6, 0], [6, 5], [1.4, 5], [1.4, 1.9], [4.4, 1.9], [4.4, 3.5], [3, 3.5]].map(([p, q]) => [X(i + p / 7), y0 + (.2 + q) * u]), t, pen.bar());
  },
  /** Waves that break one behind the other. */
  waves(ink, pen, y0, y1) {
    const h = y1 - y0, n = count(ink, (y0 + y1) / 2, h * 1.35), w = ink.C / n;
    for (let i = 0; i < n; i++) { const x0 = i * w, at = (a, r) => [x0 + w * .56 + Math.cos(a) * r * h * ink.wide(y0) * .95, y0 + h * .50 + Math.sin(a) * r * h]; const main = curve([[x0 - w * .35, y0 + h * .06], [x0 + w * .02, y0 + h * .28], at(2.5, .38), at(1.5, .40), at(.55, .36), at(-.4, .27), at(-1.4, .19), at(-2.5, .15), at(-3.6, .10)], 6); pen.wave(main, h); for (const k of [.34, .62]) pen.hair(curve([[x0 - w * .30 + w * k * .35, y0 + h * .04], [x0 + w * (.05 + k * .25), y0 + h * (.24 - k * .04)], at(2.6 - k * .2, .38 - k * .20), at(1.7 - k * .2, .37 - k * .2)], 5)); }
  },
  /** Upright lotus panels, one row before the other. */
  lappets(ink, pen, y0, y1, g, rnd, o = {}) {
    const h = y1 - y0, n = count(ink, (y0 + y1) / 2, h * (o.wide || .62)), w = ink.C / n, down = o.down, half = b => b < .55 ? mix(.86, 1, smooth(0, .4, b)) : Math.max(0, 1 - ((b - .55) / .45) ** 2.0) ** .62, steps = places(half, w / ink.wide(y0) * .475 / h, 40);
    for (const back of [1, 0]) for (let i = 0; i < n; i++) { const X = (i + (back ? .5 : 0)) * w, H = h * (back ? 1 : .90), rows = []; for (const b of steps) { const Y = down ? y1 - b * H : y0 + b * H, hw = w / ink.wide(Y) * .475 * half(b); rows.push({ mid: [X, Y], l: hw, r: hw, nx: 1, ny: 0, b }); } pen.panel({ rows, mid: rows.map(r => r.mid), edge: [rows.map(r => [r.mid[0] + r.l * ink.wide(r.mid[1]), r.mid[1]]), rows.map(r => [r.mid[0] - r.r * ink.wide(r.mid[1]), r.mid[1]])], len: H, X, w: w / ink.wide(y0), y: down ? y1 : y0, up: down ? -1 : 1, h: H, at_: (t, u) => [X + w * .475 * half(clamp(t)) * u, down ? y1 - clamp(t) * H : y0 + clamp(t) * H] }, back); }
  },
  /** Cloud heads hanging from the line y1: each side rolls itself in, and between the two hangs a pointed drop with a smaller one inside. Neighbours share the line they part from. */
  clouds(ink, pen, y0, y1) {
    const h = y1 - y0, n = count(ink, y1, h * 1.12), w = ink.C / n, roll = [], at = q => { const a = q * 7.4, r = .165 * (1 - .70 * smooth(.30, 1, q)); return [.335 + Math.cos(a) * r, .20 + Math.sin(a) * r * 1.12]; }; for (let k = 0; k <= 60; k++) roll.push(at(k / 60));
    const hang = [[0, 1], [.070, .872], [.178, .752], [.252, .620], [.262, .500], [.222, .400]], drop = curve([...hang, at(.345)], 7), into = curve([...hang, at(.36), at(.385), at(.41)], 7), small = curve([[0, .820], [.050, .735], [.118, .640], [.150, .535], [.118, .430], [.045, .385], [0, .380]], 6), flip = P => P.map(([x, y]) => [-x, y]), both = P => [...P, ...flip(P).reverse().slice(1)];
    const outer = [[.5, 0], ...roll.slice(0, 21), ...drop.slice(0, -1).reverse()], ring = both(outer), core = both(small).slice(0, -1), T = tiles(ring), t = tiles(core), lines = [roll, flip(roll), into, flip(into)], post = [[.5, 0], [.5, .05], [.5, .12], roll[0]];     // the line of the drop runs on into the roll, with no end to see
    // first all the colour, then all the lines: they lie on the border to the next one, which would paint over half of them
    for (const line of [0, 1]) for (let i = 0; i < n; i++) { const X = (i + .5) * w, to = P => P.map(([x, y]) => [X + x * w, y1 - y * h, 1 - y]); pen.cloud({ ring: to(ring), T, lines: lines.map(to), post: to(post), core: to(core), t, edge: to([...core, core[0]]), curls: [roll[60], [-roll[60][0], roll[60][1]]].map(p => to([p])[0]) }, line); }
  },
  /** A net of lozenges with a small flower in each. */
  diaper(ink, pen, y0, y1) {
    const h = y1 - y0, n = count(ink, (y0 + y1) / 2, h * .62), w = ink.C / n, rows = Math.max(1, Math.round(h / .019)), dy = h / rows, m = Math.max(1, Math.round(w / ink.wide(y0) / dy / .95)), dx = w / m;
    for (let i = 0; i < n * m; i++) for (let r = 0; r < rows; r++) { const X = i * dx, Y = y0 + r * dy; pen.hair([[X, Y], [X + dx / 2, Y + dy / 2], [X + dx, Y + dy]]); pen.hair([[X, Y + dy], [X + dx / 2, Y + dy / 2], [X + dx, Y]]); for (const [a, b, q] of [[.5, .14, 0], [.0, .5, 1]]) if (q) pen.pip(X + dx * a, Y + dy * b, dy * .13); }
  },
  /** Its own leaves, one behind the other, all the way round. */
  wreath(ink, pen, y0, y1, g, rnd) {
    const h = y1 - y0, mid = (y0 + y1) / 2, L = leafOf(g), one = L.comp ? { ...L, comp: false, ratio: clamp(L.ratio, .3, .6) } : { ...L, ratio: clamp(L.ratio, .2, .75), stalk: 0 }, lean = mix(.30, .56, smooth(.22, .55, one.ratio)), want = h * (L.ratio < .3 ? 1.7 : L.ratio < .6 ? 1.15 : .85);
    // it stays between its two lines, tip and all
    const B = leafParts(one, want, lean, -.45).blades[0], tall = B.mid.reduce((m, [, y, a], i) => Math.max(m, B.y + y + Math.cos(a) * B.l[i], Math.cos(a) * B.r[i] - y - B.y), 0), len = want * Math.min(1, .455 * h / tall), n = count(ink, mid, len * Math.max(.62, Math.min(L.ratio, .75) * 1.05)), w = ink.C / n;
    const line = []; for (let i = 0; i <= 120; i++) line.push([ink.C * i / 120, mid]); pen.stem(line, .55, .55, { loop: 1 });
    for (let i = 0; i < n; i++) for (const s of L.pairsOf ? [1, -1] : [i % 2 ? 1 : -1]) drawLeaf(ink, pen, i * w, mid, leafParts(one, len, s * lean, -s * .45), { small: 1, side: s });
  },
  /** Pearls in a row; where there is room, two small ones between each two, as on an old frame. */
  pearls(ink, pen, y0, y1) { const h = y1 - y0, Y = (y0 + y1) / 2, two = h > .016, n = count(ink, Y, h * (two ? 1.02 : 1.5)), w = ink.C / n; for (let i = 0; i < n; i++) { pen.pip((i + .5) * w, Y, h * (two ? .29 : .36)); if (two) for (const s of [-.19, .19]) pen.pip(i * w, Y + s * h, h * .095); } },
};
