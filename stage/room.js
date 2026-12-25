// Leaves make room for each other. A new leaf feels where the grown leaves around it lie, and lifts, flattens or turns a little until it lies
// over or beside them and not through them, as leaves in a rosette do. Pure numbers, no three.js.
//
//   bladeOf(o, at)            the middle surface of a leaf when it is fully grown, as the shader (gl/leaf.js) will draw it. at: where its base ends up
//   through(a, b)            how much of one goes through the other. 0: they lie clear of each other
//   placeOf(pot, x, y, z)     where a point is: free, beside the pot, in its wall, in the soil, inside
//   makeRoom(o, at, near, pot) changes o as little as it can so that it goes through nothing near it. Returns its blade, with crowd: how much still goes through
import { clamp, mix, smooth } from './genes.js';
import { cross, dot, norm, quat } from './vec.js';
import { soilY } from './pot.js';

const N = 10, U = [-.97, -.55, 0, .55, .97];               // stations along the midrib, and places across
/** Half width 0..1 along the blade: bladeHalf() of gl/leaf.js, without lobes. */
function halfAt(o, b) {
  const m = clamp(o.widest, .03, .95), t = Math.max(o.tip, 0); if (b < m) return mix(o.base * o.base * .8, 1, Math.sin(1.5708 * b / m) ** mix(1.35, .6, o.base));
  return Math.max(0, 1 - ((b - m) / (1 - m)) ** mix(2.3, 1.02, t)) ** mix(.5, 1.3, t);
}
/** Its form alone, in its own frame: the midrib (y along, z out of the plane), which way it heads there, its half widths, and all its places. */
function formOf(o) {
  const st = o.stalk, L = o.len, stalked = smooth(.12, .3, st), M = U.length, y = [], z = [], hw = [], sn = [], cs = [], tw = [], at = new Float64Array(N * M * 3); let cy = 0, cz = 0, s = 0;
  const head = s => -o.sag * (1 + .4 * s) + o.curl * mix(s ** 1.45, .1 * s + .62 * smooth(st - .1, st + .2, s) + .28 * s * s, stalked);
  for (let i = 0; i < N; i++) {
    const to = i ? st + (1 - st) * i / (N - 1) : st, m = i ? 2 : st > .01 ? 4 : 0, ds = m ? (to - s) / m : 0; for (let j = 0; j < m; j++) { const h = head(s + ds * (j + .5)); cy += Math.cos(h) * ds * L; cz += Math.sin(h) * ds * L; } s = to;
    const f = i / (N - 1), th = head(Math.min(s, .999)), w = .5 * o.wid * halfAt(o, Math.min(f, .97)), t = o.twist * f * f, ct = Math.cos(t), sT = Math.sin(t), sh = Math.sin(th), ch = Math.cos(th), cup = o.cup * mix(1, clamp(2 * w / o.wid), .92); y.push(cy); z.push(cz); hw.push(w); tw.push(t); sn.push(sh); cs.push(ch);
    for (let j = 0; j < M; j++) { const u = U[j], a = cup * u, ox = (Math.abs(cup) > .02 ? Math.sin(a) / cup : u) * w, oz = (Math.abs(cup) > .02 ? (1 - Math.cos(a)) / cup : 0) * w, rz = ox * sT + oz * ct, k = (i * M + j) * 3; at[k] = ox * ct - oz * sT; at[k + 1] = cy - sh * rz; at[k + 2] = cz + ch * rz; }
  }
  const mid = (((N - 1) >> 1) * M + 2) * 3; let R = 0; for (let k = 0; k < at.length; k += 3) R = Math.max(R, (at[k] - at[mid]) ** 2 + (at[k + 1] - at[mid + 1]) ** 2 + (at[k + 2] - at[mid + 2]) ** 2);
  const lift = .5 * o.wid * Math.min(1, Math.abs(o.cup) * .5 + Math.abs(o.twist) + .05); return { y, z, hw, sn, cs, tw, at, mid, R: Math.sqrt(R), box: [.5 * o.wid, Math.min(...y) - lift, Math.max(...y) + lift, Math.min(...z) - lift, Math.max(...z) + lift] };
}
/** The same form, smaller. */
const sized = (f, s) => { if (s === 1) return f; const by = a => a.map(x => x * s); return { ...f, y: by(f.y), z: by(f.z), hw: by(f.hw), at: by(f.at), R: f.R * s, box: by(f.box) }; };
export function bladeOf(o, at0 = o.p, form = formOf(o)) {
  const Y = o.Y, [a, b, c, w] = o.q, Z = [2 * (a * c + w * b), 2 * (b * c - w * a), 1 - 2 * (a * a + b * b)], X = cross(Y, Z), { at, mid } = form, P = new Float64Array(at.length), [X0, X1, X2] = X, [Y0, Y1, Y2] = Y, [Z0, Z1, Z2] = Z, [x0, y0, z0] = at0;
  for (let k = 0; k < P.length; k += 3) { const x = at[k], y = at[k + 1], z = at[k + 2]; P[k] = x0 + X0 * x + Y0 * y + Z0 * z; P[k + 1] = y0 + X1 * x + Y1 * y + Z1 * z; P[k + 2] = z0 + X2 * x + Y2 * y + Z2 * z; }
  // where a blade starts to count: at the base of a rosette they all meet. How far apart two must lie: half their thickness, and their waves. step: from one of its places to the next
  return { o, form, box: form.box, hits: 0, from: mix(.28, .04, smooth(.08, .24, o.stalk)), wave: o.wid * o.ruffle * .075 * (1 - .75 * smooth(.2, .55, o.thick)), step: Math.max(o.len / (N - 1), .24 * o.wid), p: [x0, y0, z0], X, Y, Z, y: form.y, z: form.z, sn: form.sn, cs: form.cs, hw: form.hw, tw: form.tw, cup: o.cup, P, C: [P[mid], P[mid + 1], P[mid + 2]], R: form.R, fat: .5 * o.wid * (.18 * o.thick + .27 * o.thick ** 6) };
}
const H = new Float64Array(N * U.length); let gap = 0, over = 0;                        // of the last pair looked at: how near they came, and at how many places
/** The places of a, as heights over the blade of b (NaN beside it). Where the height changes its sign from one place to the next, a goes through b. */
function cuts(a, b, touch = .16, most = 1e9) {
  const { P, step } = a, { y: by, z: bz, hw, sn, cs, tw } = b, { X, Y, Z, p, C, box } = b, X0 = X[0], X1 = X[1], X2 = X[2], Y0 = Y[0], Y1 = Y[1], Y2 = Y[2], Z0 = Z[0], Z1 = Z[1], Z2 = Z[2], p0 = p[0], p1 = p[1], p2 = p[2], half = box[0], y0 = box[1] - step, y1 = box[2] + step, z0 = box[3] - step, z1 = box[4] + step, first = Math.ceil(a.from * (N - 1)), M = U.length, clear = (a.fat + b.fat) * .8 + .0015, waves = a.wave + b.wave; let n = 0, near = N >> 1; gap = 1e9; over = 0;
  for (let row = first; row < N; row++) {
   const c0 = (row * M + 2) * 3, w0 = a.hw[row] + 1e-9, far = b.R + step + w0, a0 = P[c0] - p0, a1 = P[c0 + 1] - p1, a2 = P[c0 + 2] - p2, u0 = a0 * X0 + a1 * X1 + a2 * X2, v0 = a0 * Y0 + a1 * Y1 + a2 * Y2, q0 = a0 * Z0 + a1 * Z1 + a2 * Z2; if ((P[c0] - C[0]) ** 2 + (P[c0 + 1] - C[1]) ** 2 + (P[c0 + 2] - C[2]) ** 2 > far * far || u0 > half + w0 || u0 < -half - w0 || v0 > y1 + w0 || v0 < y0 - w0 || q0 > z1 + w0 || q0 < z0 - w0) { for (let i = row * M, to = i + M; i < to; i++) H[i] = NaN; continue; }      // this part of it is nowhere near
   for (let i = row * M, to = i + M; i < to; i++) {
    H[i] = NaN; const dx = P[i * 3] - p0, dy = P[i * 3 + 1] - p1, dz = P[i * 3 + 2] - p2, x = dx * X0 + dy * X1 + dz * X2; if (x > half || x < -half) continue;
    const y = dx * Y0 + dy * Y1 + dz * Y2, z = dx * Z0 + dy * Z1 + dz * Z2; if (y < y0 || y > y1 || z < z0 || z > z1) continue; let best = 1e9, at = 1, f = 0;
    for (let j = Math.max(1, near - 2), to = Math.min(N - 1, near + 2); j <= to; j++) { const ey = by[j] - by[j - 1], ez = bz[j] - bz[j - 1], t = ((y - by[j - 1]) * ey + (z - bz[j - 1]) * ez) / (ey * ey + ez * ez + 1e-12), u = t < 0 ? 0 : t > 1 ? 1 : t, q = (y - by[j - 1] - ey * u) ** 2 + (z - bz[j - 1] - ez * u) ** 2; if (q < best) { best = q; at = j; f = t; } if (j === to && at === j && to < N - 1) to++; } near = at;
    if (at === N - 1 && f > 1 || at === 1 && f < 0) continue; const c = at - 1, g = f < 0 ? 0 : f > 1 ? 1 : f, w = hw[c] + (hw[at] - hw[c]) * g; if ((c + g) / (N - 1) < b.from * .7) continue;
    const r = (z - bz[c] - (bz[at] - bz[c]) * g) * (cs[c] + (cs[at] - cs[c]) * g) - (y - by[c] - (by[at] - by[c]) * g) * (sn[c] + (sn[at] - sn[c]) * g), t = tw[c] + (tw[at] - tw[c]) * g, rx = x + r * t, rz = r - x * t; if (rx > w * .97 || rx < -w * .97) continue;
    const u = rx / (w + 1e-6), a2 = b.cup * (.08 + .92 * Math.min(1, w / half)) * u, h = H[i] = rz - .5 * a2 * u * (1 - a2 * a2 / 12) * w; const off = Math.abs(h); over++; if (off < gap) gap = off; if (off < clear + waves * Math.max(U[i % M] ** 2, u * u)) n += touch;
  }
   for (let j = 0; j < M; j++) { const h = H[row * M + j]; if (h !== h) continue; if (j + 1 < M && h * H[row * M + j + 1] < 0) n++; if (row > first && h * H[row * M - M + j] < 0) n++; }
   if (n >= most) return n;
  }
  return n;
}
/** Could they touch at all? First as balls, then the ball of one against the box of the other. */
const nearBox = (a, b) => { const x = a.C[0] - b.p[0], y = a.C[1] - b.p[1], z = a.C[2] - b.p[2], { X, Y, Z, box } = b, u = x * X[0] + y * X[1] + z * X[2], v = x * Y[0] + y * Y[1] + z * Y[2], w = x * Z[0] + y * Z[1] + z * Z[2], R = a.R; return u < box[0] + R && u > -box[0] - R && v < box[2] + R && v > box[1] - R && w < box[4] + R && w > box[3] - R; };
const meet = (a, b) => { const x = a.C[0] - b.C[0], y = a.C[1] - b.C[1], z = a.C[2] - b.C[2], R = a.R + b.R; return x * x + y * y + z * z < R * R && nearBox(a, b) && nearBox(b, a); };
/** touch: what a place counts where they only touch. Two that lie well apart, one over the other, need not be asked twice */
export function through(a, b, touch, most = 1e9) { if (!meet(a, b)) return 0; const n = cuts(a, b, touch, most); return n >= most || !n && over > 5 && gap > .35 * b.step ? n : n + cuts(b, a, touch, most - n); }
/** How much of it goes through the wall of the pot or into the soil. */
function inPot(a, pot) {
  const { P } = a, M = U.length; let n = 0, was = 0;
  for (let j = 0; j < M; j++) { was = 0; for (let i = 1; i < N; i++) { const k = (i * M + j) * 3, y = P[k + 1], r = Math.hypot(P[k], P[k + 2]); if (y < -pot.H + .004) n += .5; if (y > -.004) { was = 0; continue; } const side = r < pot.outer(Math.max(y, -pot.H)) + .003 ? -1 : 1; if (side < 0 && y < pot.soil - .004) n += .6; if (was && side !== was) n++; was = side; } }
  return n;
}
/** Where a point is, m: with that much to spare. 0: free above the rim, 1: beside the pot, 2: in its wall or rim, 3: in the soil or under the pot, -1: inside, over the soil. */
export function placeOf(pot, x, y, z, m = 0) { if (y > m) return 0; if (y < -pot.H) return 3; const r = Math.hypot(x, z), out = pot.outer(Math.min(y, 0)); return r > out + m ? 1 : r > out - pot.wall - m ? 2 : y < soilY(pot, r) ? 3 : -1; }
// what a leaf may do to get out of the way: [lift, more curl inward, roll about its own length, length, swing round the stem]
const WAYS = [[.08, 0, 0, 1, 0], [.16, 0, 0, 1, 0], [-.08, 0, 0, 1, 0], [.08, .22, 0, 1, 0], [0, 0, 0, 1, .16], [0, 0, 0, 1, -.16], [.26, 0, 0, 1, 0], [.18, .3, 0, 1, 0], [.12, 0, .2, 1, 0], [.12, 0, -.2, 1, 0], [.1, 0, 0, 1, .3], [.1, 0, 0, 1, -.3], [-.16, 0, 0, 1, 0], [.38, 0, 0, 1, 0],
  [.32, .35, 0, .94, 0], [.3, 0, .32, .95, 0], [.3, 0, -.32, .95, 0], [.52, .2, 0, .9, 0], [.2, .5, 0, .85, 0], [.7, .3, 0, .8, 0], [-.3, 0, 0, .9, 0], [.4, .6, 0, .7, 0], [0, 0, 0, .8, 0]];
function moved(o, [lift, curl, roll, size, swing]) {
  const [a, b, c, w] = o.q, Z0 = [2 * (a * c + w * b), 2 * (b * c - w * a), 1 - 2 * (a * a + b * b)], X0 = cross(o.Y, Z0), cl = Math.cos(lift), sl = Math.sin(lift), Y = norm([0, 1, 2].map(i => o.Y[i] * cl + Z0[i] * sl)); let Z = [0, 1, 2].map(i => Z0[i] * cl - o.Y[i] * sl);
  if (roll) { const cr = Math.cos(roll), sr = Math.sin(roll); Z = [0, 1, 2].map(i => Z[i] * cr + X0[i] * sr); } if (swing) { const c = Math.cos(swing), s = Math.sin(swing); for (const v of [Y, Z]) { const x = v[0]; v[0] = x * c + v[2] * s; v[2] = v[2] * c - x * s; } } const X = norm(cross(Y, Z)); Z = cross(X, Y); return { ...o, Y, q: quat(X, Y, Z), curl: o.curl + curl, len: o.len * size, wid: o.wid * size };
}
const price = w => .9 * Math.abs(w[0]) + .4 * w[1] + .6 * Math.abs(w[2]) + 2.4 * (1 - w[3]) + .5 * Math.abs(w[4]);
/** hopeless: when so much is left after the first move, it does not try another, and where it is far worse to begin with, none at all */
export function makeRoom(o, at, near, pot, hopeless = 1e9) {
  let best = bladeOf(o, at); const wide = best.R + .75 * o.len, far = Math.hypot(o.len, .5 * o.wid), [x0, y0, z0] = best.p, list = near.filter(q => (q.C[0] - x0) ** 2 + (q.C[1] - y0) ** 2 + (q.C[2] - z0) ** 2 < (far + q.R) ** 2 && (q.C[0] - best.C[0]) ** 2 + (q.C[1] - best.C[1]) ** 2 + (q.C[2] - best.C[2]) ** 2 < (wide + q.R) ** 2);
  const cost = (b, most) => { let c = inPot(b, pot); for (let i = 0; i < list.length; i++) { const q = list[i], h = through(b, q, undefined, most - c); if (!h) continue; c += h; q.hits += h; if (i > 2) { const j = i >> 1; list[i] = list[j]; list[j] = q; } if (c >= most) break; } return c; };      // whatever is in the way comes forward, so a hopeless move is known sooner
  for (const q of list) q.hits = 0; let least = cost(best, 5 * hopeless), paid = 0; if (least >= 5 * hopeless) { best.crowd = least; return best; }
  for (let round = 0; round < 2 && least - paid > .5; round++) {      // one move, and if that was not enough, another one from there
    const { o: from, form } = best, before = paid; let better = null; list.sort((a, b) => b.hits - a.hits); if (round && least > hopeless) break;
    for (const w of WAYS) { const p = before + price(w); if (p >= least) continue; const m = moved(from, w), b = bladeOf(m, at, w[1] ? undefined : sized(form, w[3])), c = cost(b, least - p) + p; if (c < least) { least = c; better = b; paid = p; } }
    if (!better) break; best = better;
  }
  if (best.o !== o) { const { Y, q, curl, len, wid } = best.o; Object.assign(o, { Y, q, curl, len, wid }); best.o = o; } best.crowd = least - paid; return best;
}
