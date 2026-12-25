// Turns a grown record and a day into flat arrays for the graphics card. Runs in the worker, so nothing here touches three.js.
import { pose, growth, quat, qmul } from './plant.js';
import { stemMesh, seatLeaf } from './stems.js';
import { clamp, mix, smooth } from './genes.js';
import { layMarks } from './marks.js';

export const TEXELS = 16, FLOATS = TEXELS * 4;
// texels 2 to 10 straight from the organ record, in the order of the table in DESIGN.md (Shared data format)
const PLAIN = ['len', 'wid', 'died', 'days', 'widest', 'tip', 'base', 'stalk', 'curl', 'cup', 'twist', 'ruffle', 'lobes', 'lobeD', 'teeth', 'thick', 'chl', 'car', 'ant', 'bet', 'acid', 'trans', 'gloss', 'wax', 'edge', 'vein', 'tipP', 'baseP', 'spots', 'stripes', 'sector', 'hairs', 'fate', 'rnd', 'irid', 'veins', 'closed', 'sag'];

/** How far each joint swings under a steady push, and which way it leans. Thin green stems give, old wood hardly does. */
export function limber(nodes, ps) {
  const n = nodes.length, flex = new Float32Array(n), side = new Float32Array(n * 2), bend = new Float32Array(n), raw = new Float32Array(n), root = new Int32Array(n), { P, r } = ps, MOST = .16;
  for (let i = 0; i < n; i++) {
    const a = nodes[i], p = a.parent; if (p < 0) { root[i] = i; continue; }
    const seg = Math.hypot(P[i * 3] - P[p * 3], P[i * 3 + 1] - P[p * 3 + 1], P[i * 3 + 2] - P[p * 3 + 2]);
    bend[i] = bend[p] + .0026 * seg / (r[i] + .002) * (1 - .55 * (a.wood || 0)); raw[i] = raw[p] + bend[i] * seg; root[i] = root[p];
    flex[i] = MOST * (1 - Math.exp(-raw[i] / MOST)); const o = root[i] * 3; side[i * 2] = P[i * 3] - P[o]; side[i * 2 + 1] = P[i * 3 + 2] - P[o + 2];
  }
  return { flex, side };
}

/** The pitch an organ answers to, from its own size and stiffness: long limp leaves are low, small stiff ones high. 0 to 1. */
function pitchOf(o, shift) {
  const f = o.kind ? (o.fate > 1.2 ? .88 - .1 * Math.min(1, o.place) : .62 - .17 * Math.log2(o.len / .07)) : .52 - .19 * Math.log2(o.len / .1) + .22 * o.thick;
  return clamp(f + shift + (o.rnd - .5) * .08);
}
function limpness(o) {
  if (!o.kind) return (1 - .86 * o.thick) * clamp(.35 + o.len * 1.6);
  if (o.fate > 2.5) return .18; if (o.fate >= 1.9) return o.lobes ? .06 : 1; if (o.fate > 1.2) return .95; return .75 * (1 - .8 * Math.min(1, o.thick));
}

/** The midrib of a grown leaf at rest, as gl/leaf.js bends it: six points in the leaf's own plane, along it and out of it. The leaf's row starts at d[k]. */
const S6 = 6, RIB = new Float32Array(S6 * 2);
function midrib(d, k, day) {
  const slow = Math.max(d[k + 11], .01), a = day - d[k + 3], x = clamp(a / slow), st = d[k + 15], c = d[k + 44] * (1 - x) ** 1.55, c1 = Math.min(c, 1.35), sag = 1 - Math.exp(-Math.max(0, a - slow * .35) / (slow * .9)), curl = d[k + 16], hug = (1 - x) ** 1.55 * .45 * Math.min(1, d[k + 44] * 1.4);
  const t = clamp((st - .12) / .18), stalked = t * t * (3 - 2 * t), bend = s => { const u = clamp((s - st + .1) / .3); return curl * mix(s ** 1.45, .1 * s + .62 * u * u * (3 - 2 * u) + .28 * s * s, stalked); };
  const e = d[k + 10] < 1e8 ? clamp(1 - (d[k + 10] - day) / (7 * (.7 + .6 * d[k + 41]))) : 0, dry = e * e * (3 - 2 * e), limp = dry * (1 - .6 * d[k + 23]);      // a leaf about to fall hangs
  const L = d[k + 8] * Math.max(.015, 1 - (1 - x) ** 2.2 * (1 + 1.2 * x)) * (1 - .5 * dry * dry); let y = 0, z = 0; for (let i = 0; i < S6; i++) { const s = (i + .5) / S6, h = c1 - d[k + 45] * sag * (1 + .4 * s) + (c - c1) * s * 1.6 + hug * (s - .32) + bend(s) - limp * (.35 + 1.5 * s); y += Math.cos(h) * L / S6; z += Math.sin(h) * L / S6; RIB[i * 2] = y; RIB[i * 2 + 1] = z; }
}
/** How far a leaf that starts inside the pot has to tip up, so that it goes over the rim and not through the wall. */
function overRim(d, k, pot, day) {
  const x = d[k], y = d[k + 1], z = d[k + 2], a = d[k + 4], b = d[k + 5], c = d[k + 6], w = d[k + 7], r0 = Math.hypot(x, z); if (r0 > pot.rim - pot.wall || y < -.12) return 0;
  const Yx = 2 * (a * b - w * c), Yy = 1 - 2 * (a * a + c * c), Yz = 2 * (b * c + w * a), Zx = 2 * (a * c + w * b), Zy = 2 * (b * c - w * a), Zz = 1 - 2 * (a * a + b * b); midrib(d, k, day);
  const clear = t => { const C = Math.cos(t), S = Math.sin(t); let pr = r0, py = y; for (let i = 0; i < S6; i++) { const p = RIB[i * 2] * C - RIB[i * 2 + 1] * S, q = RIB[i * 2] * S + RIB[i * 2 + 1] * C, X = x + Yx * p + Zx * q, Y = y + Yy * p + Zy * q, Z = z + Yz * p + Zz * q, r = Math.hypot(X, Z); if (pr < pot.rim && r > pot.rim - pot.wall) { const f = clamp((pot.rim - pr) / Math.max(1e-5, r - pr)); if (py + (Y - py) * f < .012) return false; } if (r > pot.rim - pot.wall && Y < .004 && Y > -pot.H && r < pot.outer(Y) + .004) return false; pr = r; py = Y; } return true; };
  if (clear(0)) return 0; const way = Zy >= 0 ? 1 : -1; let lo = 0, hi = .2; while (hi < 1.5 && !clear(way * hi)) { lo = hi; hi += .2; } if (hi >= 1.5) return NaN; for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (clear(way * m)) hi = m; else lo = m; } return way * hi;
}

/** The two faces of the pot's wall by height, 200 steps from the rim to the ground: outside, inside. A cut side stands further in. Read many thousand times for one picture, so it is a table. */
function wallOf(pot) {
  const T = new Float32Array(402), nip = pot.facets ? Math.cos(Math.PI / pot.facets) * 1.018 : 1; for (let i = 0; i <= 200; i++) { const y = -pot.H * i / 200, r = pot.outer(y); T[i * 2] = r; T[i * 2 + 1] = (Math.min(r, pot.body(y)) - pot.wall) * nip; }
  const at = y => y >= 0 ? 0 : Math.min(200, Math.round(-y / pot.H * 200)) * 2; return { H: pot.H, T, at, safe: T[at(-.05) + 1] - .004, mid: T[0] - pot.wall / 2, near: pot.rim * 1.4 };
}
/** A leaf of the second garden turns until its midrib and both margins are clear of the wall: one that starts outside, on a runner or a hanging branch, away from it, any other upward, so that it goes over the rim: about its own midst, or if that does not free it, the shortest way up. Below the rim it may lie on either side, and only change sides above it. A chosen pot stands inside the outline of the first one, its wall as thick, so what clears that clears them all. Its midrib lies ready in RIB. Gives back the axis and how far round it, or held: what it had turned before, from where it only goes on. */
const BROAD = [.35, .7, .85, 1, 1, 1, .95, .9, .75, .6, .3, 0];
function offWall(d, k, W, day, q, held) {
  const x = d[k], y = d[k + 1], z = d[k + 2], r0 = Math.hypot(x, z), len = d[k + 8], { T, at } = W, i0 = at(y), out = r0 > T[i0], safe = out ? 0 : W.safe, LOW = .006;
  if (y - len > LOW || (out ? r0 - len > W.near || y < -W.H * 1.5 : r0 + len < safe || y < -.12)) return held;
  const [a, b, c, w] = q, A = [1 - 2 * (b * b + c * c), 2 * (a * b + w * c), 2 * (a * c - w * b)], B = [2 * (a * b - w * c), 1 - 2 * (a * a + c * c), 2 * (b * c + w * a)], C = [2 * (a * c + w * b), 2 * (b * c - w * a), 1 - 2 * (a * a + b * b)], ox = x / r0, oz = z / r0, half = d[k + 9] * .5 * growth(day, d[k + 3], Math.max(1, d[k + 11]));
  let under = y, far = r0; for (let i = 0; i < S6 * 2; i += 2) { const p = RIB[i], g = RIB[i + 1]; under = Math.min(under, y + B[1] * p + C[1] * g); far = Math.max(far, Math.sqrt((x + B[0] * p + C[0] * g) ** 2 + (z + B[2] * p + C[2] * g) ** 2)); } if (under - half * Math.abs(A[1]) > LOW || !out && far + half < safe) return held;      // most leaves never come near
  const unit = u => { const l = Math.hypot(...u); return l > .02 ? u.map(e => e / l) : A; }, ways = held ? [held] : out ? [unit([B[1] * oz, B[2] * ox - B[0] * oz, -B[1] * ox])] : [C[1] < 0 ? A.map(e => -e) : A, unit([-B[2], 0, B[0]])]; let u = ways[0];
  const mid = W.mid, in0 = y < LOW ? T[i0 + 1] - r0 : 1, out0 = y < LOW ? r0 - T[i0] : 1, need = Math.min(.004 + .008 * len + .12 * d[k + 23] * half, Math.max(in0, out0) - .001), turn = (v, t) => { const s = Math.sin(t), e = Math.cos(t), f = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) * (1 - e); return [v[0] * e + (u[1] * v[2] - u[2] * v[1]) * s + u[0] * f, v[1] * e + (u[2] * v[0] - u[0] * v[2]) * s + u[1] * f, v[2] * e + (u[0] * v[1] - u[1] * v[0]) * s + u[2] * f]; };
  const room = t => { const a = t ? turn(A, t) : A, b = t ? turn(B, t) : B, c = t ? turn(C, t) : C; let least = 1; for (let m = -1; m < 2; m++) { let inn = in0, off = out0, r1 = r0, y1 = y; for (let i = 0; i < 12; i++) { const j = i >> 1, f = i & 1 ? 1 : .5, was = j ? j * 2 - 2 : -1, p = (was < 0 ? 0 : RIB[was]) * (1 - f) + RIB[j * 2] * f, g = (was < 0 ? 0 : RIB[was + 1]) * (1 - f) + RIB[j * 2 + 1] * f, h = m * half * BROAD[i];
    const Y = y + b[1] * p + c[1] * g + a[1] * h, r = Math.sqrt((x + b[0] * p + c[0] * g + a[0] * h) ** 2 + (z + b[2] * p + c[2] * g + a[2] * h) ** 2); if ((r1 < mid) !== (r < mid)) { const over = y1 + (Y - y1) * (mid - r1) / (r - r1); if (over > -W.H) least = Math.min(least, over - LOW + need); }
    if (Y < LOW) { if (r < safe && Y > -.08) off = -1; else { const e = at(Y); inn = Math.min(inn, T[e + 1] - r); off = Math.min(off, r - T[e]); } } else { least = Math.min(least, Math.max(inn, off)); inn = off = 1; } r1 = r; y1 = Y; } least = Math.min(least, Math.max(inn, off)); } return least - need; };
  const from = held ? held[3] : 0; let best = from, much = room(from), by = u; if (much >= 0) return held; for (const w of ways) { u = w; for (let t = from + .15; t < 2.5 && much < 0; t += .15) { const e = room(t); if (e > much) { much = e; best = t; by = u; } } } u = by;
  if (much >= 0) { let lo = best - .15; for (let i = 0; i < 5; i++) { const m = (lo + best) / 2; if (room(m) >= 0) best = m; else lo = m; } } return [u[0], u[1], u[2], best];
}
/** How a leaf lies beside the wall on this day. One that withers goes on from where it stood, half a day at a time: it shrinks, and would else spring back as soon as there is room again. */
function clearOf(d, k, W, day, q) {
  let held; for (let t = Math.min(day, d[k + 10] - 7 * (.7 + .6 * d[k + 41])); ; t = Math.min(day, t + .5)) { midrib(d, k, t); held = offWall(d, k, W, t, q, held); if (t >= day) break; }
  if (!held) return q; const s = Math.sin(held[3] / 2); return qmul([held[0] * s, held[1] * s, held[2] * s, Math.cos(held[3] / 2)], q);
}

const KP = [[2.45, 1.46, 3.10], [.02, .46, 2.7], [.12, 2.00, .82]], ANT = [[.10, 2.20, 1.45], [.58, 1.95, .52], [1.80, 1.05, .20]];
// what light may look like where the plant itself does not say: gold, coral, rose, lilac, ice, sea
const LIGHTS = [[1, .78, .36], [1, .50, .34], [1, .36, .64], [.68, .50, 1], [.38, .66, 1], [.30, .92, .78]], spin = c => Math.atan2(Math.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2]) * 180 / Math.PI;
/** The two colours of the light in its sap: that of its petals, or if they are pale one of LIGHTS, and beside it what its pigments could make or another of LIGHTS that goes with the first. The seed chooses, so a sport shines like the plant it stands on. Three bytes each in one number, for the shader. */
function tintsOf(g, seed) {
  const v = g.v, own = (p, acid) => { const s = smooth(0, .5, acid), t = smooth(.5, 1, acid), c = [0, 1, 2].map(i => Math.exp(-.8 * (p[0] * KP[0][i] + p[1] * KP[1][i] + p[2] * (acid < .5 ? mix(ANT[0][i], ANT[1][i], s) : mix(ANT[1][i], ANT[2][i], t)) + p[3] * KP[2][i]))), m = Math.max(...c, .02); return c.map(x => x / m); };
  const h = k => { const x = Math.sin(seed % 1e6 * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }, p = g.p?.pig, acid = g.p?.acid ?? v.acid, b = p ? own(p, acid) : [1, 1, 1], t = smooth(.10, .40, Math.max(...b) - Math.min(...b));
  const rich = c => { const top = Math.max(...c), lo = Math.min(...c) / top, k = lo > .42 ? .58 / Math.max(1 - lo, .02) : 1; return c.map(x => 1 - (1 - x / top) * k); }, one = rich(LIGHTS[Math.floor(h(1) * 6)].map((x, i) => mix(x, b[i], t))), pack = m => { const top = Math.max(...m), c = m.map(x => Math.round(255 * clamp(mix((x / top) ** 1.5, 1, .06)))); return c[0] + c[1] * 256 + c[2] * 65536; };
  const deep = own((p ? p[3] : v.bet) > .25 ? [0, 0, 0, .8] : [0, 0, .8, 0], acid), fits = [deep, ...LIGHTS].filter(c => { const d = Math.abs((spin(c) - spin(one) + 540) % 360 - 180); return d > 38 && d < 145; });      // neither the same again nor its opposite
  return [pack(one), pack(fits[Math.floor(h(2) * fits.length)])];
}

/**
 * Where each leaf stands in its rosette, so that a beat can start at the heart and run outward (after in motion.js). Into value 46: the whole part says how far its shoot is a rosette at all,
 * 0 (a long stem) .. 63 (all leaves from one spot), the rest where the leaf stands in it, 0 the youngest .. .99 the oldest.
 */
function nests(live, d, nodes) {
  const shoots = new Map(); live.forEach((o, r) => { if (!o.kind) { const s = nodes[o.at].sh; (shoots.get(s) || shoots.set(s, []).get(s)).push(r); } });
  for (const rows of shoots.values()) {
    if (rows.length < 4) continue; rows.sort((a, b) => live[b].born - live[a].born || a - b); const n = rows.length, mid = [0, 0, 0]; let len = 0, far = 0; for (const r of rows) { len += d[r * FLOATS + 8] / n; for (let q = 0; q < 3; q++) mid[q] += d[r * FLOATS + q] / n; }
    for (const r of rows) far += Math.hypot(d[r * FLOATS] - mid[0], d[r * FLOATS + 1] - mid[1], d[r * FLOATS + 2] - mid[2]) / n; const nest = Math.round(63 * clamp((.95 - far / Math.max(len, 1e-4)) / .5));
    rows.forEach((r, i) => { d[r * FLOATS + 46] = nest + .99 * i / (n - 1); });
  }
}

/** A leaf that made way for a flower stalk (standBy in plant.js) takes five days for it. */
function aside(o, day) {
  let p = o.moves[0]; o.moves.forEach(({ t }, i) => { const to = o.moves[i + 1] || o, s = smooth(t, t + 5, day), way = p.q.reduce((a, x, j) => a + x * to.q[j], 0) < 0 ? -1 : 1, q = p.q.map((x, j) => mix(x, way * to.q[j], s)), l = Math.hypot(...q); p = { q: q.map(x => x / l), curl: mix(p.curl, to.curl, s), len: mix(p.len, to.len, s), wid: mix(p.wid, to.wid, s) }; });
  return { ...o, ...p };
}

/** has: the key of the set of markings the other side already holds, so that it is not sent again */
export function build(rec, day = rec.age, has = '') {
  const ps = pose(rec, day), { P, Q, r, on } = ps, N = rec.nodes, organs = rec.organs.map(o => o.moves ? aside(o, day) : o); Object.assign(ps, limber(N, ps));
  const live = organs.filter(o => o.born <= day && o.died > day && on[o.at]), n = live.length, d = new Float32Array(Math.max(1, n) * FLOATS), id = new Uint32Array(n), node = new Int32Array(n), leaf = [], petal = [];
  let top = .05, low = -rec.pot.H, wide = rec.pot.rim + .02; const pot = rec.pot, wall = wallOf(pot), fresh = rec.genomes.map(({ g }) => !!g.net);          // fresh: genomes of the second garden. What is older keeps its shape to the last corner
  const stem = stemMesh(N, ps, day, { organs, pot, fresh, foot: rec.foot });
  live.forEach((o, row) => {
    const at = o.at, joint = N[at], k = row * FLOATS, q9 = at * 9, p3 = at * 3, e = growth(day, o.born, Math.max(1, o.days)); let dx = o.p[0] - joint.x, dy = o.p[1] - joint.y, dz = o.p[2] - joint.z;
    // a leaf is pushed outward as the stem under it thickens. Parts of a flower keep their places and spread as the bud swells
    const L = Math.hypot(dx, dy, dz); let s = growth(day, joint.born, joint.ext); if (o.kind) s = .4 + .6 * e; else if (!joint.fr && L > 1e-5 && L < .035) { const need = r[at] * .82; s = Math.max(need, Math.min(L, L * .3 + need)) / L; }
    dx *= s; dy *= s; dz *= s; let q = o.q;
    if (Q[q9] < .99999 || Q[q9 + 4] < .99999) { q = qmul(quat([Q[q9], Q[q9 + 3], Q[q9 + 6]], [Q[q9 + 1], Q[q9 + 4], Q[q9 + 7]], [Q[q9 + 2], Q[q9 + 5], Q[q9 + 8]]), q); }
    const x = P[p3] + Q[q9] * dx + Q[q9 + 1] * dy + Q[q9 + 2] * dz, y = P[p3 + 1] + Q[q9 + 3] * dx + Q[q9 + 4] * dy + Q[q9 + 5] * dz, z = P[p3 + 2] + Q[q9 + 6] * dx + Q[q9 + 7] * dy + Q[q9 + 8] * dz;
    d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = o.born; d[k + 4] = q[0]; d[k + 5] = q[1]; d[k + 6] = q[2]; d[k + 7] = q[3];
    for (let f = 0; f < PLAIN.length; f++) d[k + 8 + f] = o[PLAIN[f]] || 0; d[k + 46] = 0; d[k + 47] = o.gi;
    if (!o.kind && fresh[o.gi]) { seatLeaf(d, k, o, N, stem); q = clearOf(d, k, wall, day, q); d[k + 4] = q[0]; d[k + 5] = q[1]; d[k + 6] = q[2]; d[k + 7] = q[3]; }
    else if (!o.kind && y < .22) { const t = overRim(d, k, rec.pot, day); if (t) { const s = Math.sin((t || 0) / 2), c = Math.cos((t || 0) / 2), [a, b, g, w] = q; q = [a * c + w * s, b * c + g * s, g * c - b * s, w * c - a * s]; d[k + 4] = q[0]; d[k + 5] = q[1]; d[k + 6] = q[2]; d[k + 7] = q[3]; } }
    const v = rec.genomes[o.gi].g.v; d[k + 48] = o.path; d[k + 49] = ps.flex[at]; d[k + 50] = pitchOf(o, v.eShift); d[k + 51] = o.kind; d[k + 52] = ps.side[at * 2]; d[k + 53] = ps.side[at * 2 + 1]; d[k + 54] = limpness(o) * mix(.4, 1, e); d[k + 55] = o.place;
    id[row] = o.i; node[row] = joint.u; (o.kind ? petal : leaf).push(row); seatLeaf(d, k, o, N, stem);
    // how far it reaches in the picture: its base, its widest place with the breadth of the blade, and its tip, a little more when it comes toward us
    const yx = 2 * (q[0] * q[1] - q[3] * q[2]), yy = 1 - 2 * (q[0] * q[0] + q[2] * q[2]), yz = 2 * (q[1] * q[2] + q[3] * q[0]), zx = 2 * (q[0] * q[2] + q[3] * q[1]), zy = 2 * (q[1] * q[2] - q[3] * q[0]), zz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), hw = o.wid * e * .5, ax = Math.abs(1 - 2 * (q[1] * q[1] + q[2] * q[2])) * hw, ay = Math.abs(2 * (q[0] * q[1] + q[3] * q[2])) * hw;
    if (o.kind) { for (let i = 0; i < S6; i++) { RIB[i * 2] = o.len * e * (i + 1) / S6; RIB[i * 2 + 1] = 0; } } else if (!fresh[o.gi]) midrib(d, k, day);
    for (let i = 0; i < S6; i++) { const g = RIB[i * 2], h = RIB[i * 2 + 1], b = [.7, 1, 1, .9, .6, 0][i], near = 1 + Math.max(0, z + yz * g + zz * h) * .19, py = y + yy * g + zy * h; top = Math.max(top, py + ay * b); low = Math.min(low, py - ay * b); wide = Math.max(wide, (Math.abs(x + yx * g + zx * h) + ax * b) * near); }
  });
  for (let i = 0; i < N.length; i++) if (on[i]) { top = Math.max(top, P[i * 3 + 1]); wide = Math.max(wide, Math.abs(P[i * 3]) * (1 + Math.max(0, P[i * 3 + 2]) * .19)); }
  const G = rec.genomes, gen = new Float32Array(G.length * 12); G.forEach(({ g: { v } }, i) => { const [one, two] = tintsOf(G[i].g, rec.seed); gen.set([v.eLow, v.eKeen, two, v.eLag, v.sway, v.quiver, v.breathe, v.dance, v.glow, v.blush, v.shimmer, one], i * 12); });
  // for the gardener's hand: each living joint's lasting number, the joint it grows from, and its shoot
  const joints = []; for (let i = 0; i < N.length; i++) if (on[i]) joints.push(N[i].u, N[i].parent < 0 ? -1 : N[N[i].parent].u, N[i].sh);
  nests(live, d, N);
  return { marks: layMarks(live, d, FLOATS, has), day, n, organs: d, leaf: Float32Array.from(leaf), petal: Float32Array.from(petal), gen, genRows: G.length, stem, low, top, wide: wide * 2, id, node, joints: Int32Array.from(joints), joint: jointSpots(N, ps) };
}
/** Where each living joint is, for finding the stem under the pointer: number, x, y, z, radius, path. */
function jointSpots(N, { P, r, on }) { const o = []; for (let i = 0; i < N.length; i++) if (on[i]) o.push(N[i].u, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], r[i], N[i].path); return Float32Array.from(o); }
export const buffersOf = b => [b.organs.buffer, b.leaf.buffer, b.petal.buffer, b.gen.buffer, b.id.buffer, b.node.buffer, b.joints.buffer, b.joint.buffer, ...Object.values(b.stem).filter(a => a?.buffer).map(a => a.buffer), ...(b.marks?.data ? [b.marks.data.buffer] : [])];
