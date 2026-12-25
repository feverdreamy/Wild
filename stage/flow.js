// Growing as one movement. A plant is built anew for a later day again and again (build.js). Between two of those, everything here moves from where it was shown to where
// it belongs now while the day runs on, so growth never steps, at any speed. And nothing vanishes: a dry leaf comes loose, drifts down and lies there for a while, and what the scissors took off drops.
// Only for the eye. The record of the plant knows nothing of it. No three.js in here: `shown` looks like a build, and draw.js takes it for one.
import { soilY } from './pot.js';

const F = 64, ALIVE = 1e8, MOST_LOOSE = 48;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const sizeAt = (day, born, days) => { const x = clamp((day - born) / Math.max(days, .01)); return 1 - (1 - x) ** 2.2 * (1 + 1.2 * x); };
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const round = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; }, turned = (q, x, y, z) => { const a = 2 * (q[1] * z - q[2] * y), b = 2 * (q[2] * x - q[0] * z), c = 2 * (q[0] * y - q[1] * x); return [x + q[3] * a + q[1] * c - q[2] * b, y + q[3] * b + q[2] * a - q[0] * c, z + q[3] * c + q[0] * b - q[1] * a]; };
/** From one attitude to another, the short way round */
function between(a, b, t) { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = [0, 1, 2, 3].map(i => a[i] + (b[i] * s - a[i]) * t), l = Math.hypot(...q) || 1; return q.map(x => x / l); }

/** Which joint every ring of a stem mesh hangs on: rings share one length of stem (aS.y), and the two joints it lies between are found from there, starting with those of the ring before. Kept with the build. */
function holdOf(b) {
  if (b.hold) return b.hold; const P = b.stem.position, S = b.stem.aS, V = P.length / 3, J = b.joint, N = J.length / 6, row = new Map(), up = new Int32Array(N), first = new Int32Array(N).fill(-1), next = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) { row.set(b.joints[i * 3], i); up[i] = row.get(b.joints[i * 3 + 1]) ?? -1; if (up[i] >= 0) { next[i] = first[up[i]]; first[up[i]] = i; } }
  const from = [], at = [], share = [], mid = []; let j = 0, t = 0, sorted = null; const off = (i, x, y, z) => {
    const a = i * 6; let dx = x - J[a + 1], dy = y - J[a + 2], dz = z - J[a + 3]; t = 1; if (up[i] >= 0) { const p = up[i] * 6, ux = J[p + 1] - J[a + 1], uy = J[p + 2] - J[a + 2], uz = J[p + 3] - J[a + 3], l = ux * ux + uy * uy + uz * uz, s = l > 1e-12 ? clamp((dx * ux + dy * uy + dz * uz) / l) : 0; dx -= ux * s; dy -= uy * s; dz -= uz * s; t = 1 - s; } return dx * dx + dy * dy + dz * dz; };
  for (let v = 0; v < V && N;) {
    const path = S[v * 4 + 1]; let e = v + 1; while (e < V && e < v + 300 && S[e * 4 + 1] === path) e++; const a = v * 3, o = (v + ((e - v) >> 1)) * 3, x = (P[a] + P[o]) / 2, y = (P[a + 1] + P[o + 1]) / 2, z = (P[a + 2] + P[o + 2]) / 2;      // its middle lies between two points across from each other
    let d = off(j, x, y, z); for (let on = true, go = 0; on && go < 24; go++) { on = false; const look = i => { const q = off(i, x, y, z); if (q < d - 1e-12) { d = q; j = i; on = true; } }; const u = up[j], f = first[j]; if (u >= 0) look(u); for (let k = f; k >= 0; k = next[k]) look(k); }
    const near = J[j * 6 + 4] * 1.6 + .004; if (d > near * near) { sorted ||= Array.from({ length: N }, (_, i) => i).sort((a, b) => J[a * 6 + 5] - J[b * 6 + 5]); let lo = 0, hi = N; while (lo < hi) { const m = (lo + hi) >> 1; if (J[sorted[m] * 6 + 5] < path - .07) lo = m + 1; else hi = m; } for (; lo < N && J[sorted[lo] * 6 + 5] < path + .12; lo++) { const q = off(sorted[lo], x, y, z); if (q < d) { d = q; j = sorted[lo]; } } }
    off(j, x, y, z); from.push(v); at.push(j); share.push(t); mid.push(x, y, z); v = e;
  }
  from.push(V); return b.hold = { from, at, share, mid, up, row, N };
}

export class Flow {
  constructor() { this.shown = null; this.t = this.secs = 1; this.loose = []; this.speed = 0; this.pot = null; this.piece = null; }
  /** Something still moves */
  get on() { return this.t < this.secs || this.loose.length > 0; }
  /** While a piece that was cut off drops, the next build has to wait */
  get busy() { return !!this.piece && this.t < this.secs; }
  /** Plant units a second: how fast the quickest part of it moves */
  get pace() { return Math.max(this.t < this.secs ? this.speed : 0, this.air ? .4 : 0); }

  /** At once, without a way there */
  put(b) { this.shown = { ...b }; this.b = this.mesh = b; this.t = this.secs = 1; this.loose = []; this.piece = this.ghost = null; this.speed = 0; this._joints(b, null); return this.shown; }

  /** The plant has been built for another day: how everything gets from what is shown now to there, in so many seconds. calm: one step by itself, that starts and ends softly. rate: days a second. fine: a way shorter than this cannot be seen, then it is just put there */
  go(b, secs, calm, rate = 0, pot = null, fine = 0) {
    const s = this.shown; if (!s || !(secs > 0)) return this.put(b); this.pot = pot; this.rate = rate;
    const back = b.day < s.day - 1e-4, has = new Map(), D = s.organs, E = b.organs, old = new Int32Array(b.n), known = new Uint8Array(s.n); for (let i = 0; i < s.n; i++) if (s.id[i] >= 0) has.set(s.id[i], i);
    for (let i = 0; i < b.n; i++) { const j = old[i] = has.get(b.id[i]) ?? -1; if (j >= 0) known[j] = 1; }
    // what is shown now and is no part of the new build
    const stay = [], cut = [], lost = [], due = this.due = new Map(); let off = this.snip != null && this.joints.row.has(this.snip) && !holdOf(b).row.has(this.snip); if (off) this.snip = null; for (let i = 0; i < s.n; i++) { const k = i * F; if (known[i] || s.id[i] < 0 || D[k + 3] > s.day) continue; if (back ? D[k + 3] >= b.day : D[k + 10] <= b.day) stay.push(i); else if (!back) lost.push(i); }
    off ||= b.day - s.day < .5 && lost.some(i => D[i * F + 10] >= ALIVE); for (const i of lost) if (off) cut.push(i); else { const end = mix(s.day, b.day, .2 + .8 * D[i * F + 41]); if (b.day - s.day < .5) due.set(b.n + stay.length, end); else D[i * F + 10] = end; stay.push(i); }      // cut off, or it died on the way there: the petals of a spent flower whose stalk is gone fall one by one, as dry as they are
    const p = this.piece = cut.length && !cut.every(i => holdOf(b).row.has(s.node[i])) ? this._piece(s, b, cut, pot) : null, undo = cut.length > 0 && !p; if (undo) stay.push(...cut);      // parts that are gone although their stem still stands: the plant was given back another past
    const M = back ? this.mesh : b, H = holdOf(M), rows = p ? [...stay, ...cut] : stay, keep = back ? [] : this.loose.slice(0, MOST_LOOSE * 5), n = b.n + rows.length + keep.length;
    // joints: from where they were shown, to where they belong. One that is new comes out of the last one below it that was there, one that is gone goes back into it
    const was = this.joints, new_ = holdOf(b), N = H.N, A = new Float32Array(N * 4), B = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const u = M.joints[i * 3], p = H.up[i], w = was.row.get(u), q = new_.row.get(u), thin = M.joint[i * 6 + 4] * .1;
      for (let e = 0; e < 4; e++) { const own = M.joint[i * 6 + 1 + e]; A[i * 4 + e] = w !== undefined ? was.now[w * 4 + e] : e > 2 ? thin : p < 0 ? own : A[p * 4 + e]; B[i * 4 + e] = q !== undefined ? b.joint[q * 6 + 1 + e] : !back || p < 0 ? A[i * 4 + e] : e > 2 ? thin : B[p * 4 + e]; }
    }
    this.ghost = back || p ? null : this._ghost(s, b, stay);
    const organs = new Float32Array(Math.max(1, n) * F), id = new Float64Array(n), node = new Int32Array(n), from = new Float32Array(n * 7), to = new Float32Array(n * 7), way = new Uint8Array(n), leaf = Array.from(b.leaf), petal = Array.from(b.petal); organs.set(E.subarray(0, b.n * F)); let far = 0;
    for (let i = 0; i < b.n; i++) {
      const j = old[i], k = i * F, a = i * 7, x = to[a] = E[k], y = to[a + 1] = E[k + 1], z = to[a + 2] = E[k + 2]; id[i] = b.id[i]; node[i] = b.node[i]; to[a + 3] = E[k + 4]; to[a + 4] = E[k + 5]; to[a + 5] = E[k + 6]; to[a + 6] = E[k + 7];
      if (j >= 0) { const o = j * F; from[a] = D[o]; from[a + 1] = D[o + 1]; from[a + 2] = D[o + 2]; from[a + 3] = D[o + 4]; from[a + 4] = D[o + 5]; from[a + 5] = D[o + 6]; from[a + 6] = D[o + 7]; if (from[a + 3] * to[a + 3] + from[a + 4] * to[a + 4] + from[a + 5] * to[a + 5] + from[a + 6] * to[a + 6] < 0) for (let e = 3; e < 7; e++) from[a + e] *= -1; }
      else { const q = H.row.get(b.node[i]); for (let e = 0; e < 7; e++) from[a + e] = to[a + e] + (e < 3 && q !== undefined ? A[q * 4 + e] - B[q * 4 + e] : 0); if (E[k + 3] < Math.min(s.day, b.day) - .3) way[i] = 1; }      // it was there all the time and we had not seen it: it grows out quickly
      const born = E[k + 3], days = E[k + 11], grown = b.day - born > days && s.day - born > days && !way[i] ? 0 : E[k + 8] * Math.abs(sizeAt(b.day, born, days) - (way[i] ? 0 : sizeAt(s.day, born, days))), dx = x - from[a], dy = y - from[a + 1], dz = z - from[a + 2]; far = Math.max(far, Math.sqrt(dx * dx + dy * dy + dz * dz) + grown);
    }
    if (far < fine && !rows.length && !keep.length) return this.put(b);
    // the markings of what is no longer in the build: the same ones under their new numbers
    const key = L => (L?.marks?.key || '').split('/'), mine = key(s), theirs = new Map(key(b).map((k, i) => [k, i])), same = (s.marks?.key || '') === (b.marks?.key || ''), remark = k => { if (same || !(organs[k + 56] > 0)) return; const p = organs[k + 58], x = theirs.get(mine[p % 256]), y = theirs.get(mine[Math.floor(p / 256)]); if (x === undefined && y === undefined) organs[k + 56] = 0; else organs[k + 58] = (x ?? y) + 256 * (y ?? x); };
    rows.forEach((i, r) => {
      r += b.n; const k = r * F, a = r * 7; organs.set(D.subarray(i * F, i * F + F), k); remark(k); id[r] = s.id[i]; node[r] = s.node[i]; (organs[k + 51] ? petal : leaf).push(r); const q = H.row.get(s.node[i]);
      for (let e = 0; e < 7; e++) { from[a + e] = organs[k + (e < 3 ? e : e + 1)]; to[a + e] = from[a + e] + (e < 3 && q !== undefined ? B[q * 4 + e] - A[q * 4 + e] : 0); } way[r] = r - b.n >= stay.length ? 4 : back || undo ? undo ? 2 : 0 : 3;
    });
    this.loose = keep; keep.forEach((l, i) => { const r = b.n + rows.length + i, k = r * F; organs.set(D.subarray(l.row * F, l.row * F + F), k); remark(k); id[r] = -1; node[r] = -1; way[r] = 5; (organs[k + 51] ? petal : leaf).push(r); l.row = r; });
    if (p) { secs = p.land + .85; calm = false; }
    this.old = { day: s.day, top: s.top, low: s.low, wide: s.wide }; this.b = b; this.mesh = M; this.way = way; this.from = from; this.to = to; this.A = A; this.B = B; this.t = 0; this.whole = this.age = null; this.secs = secs; this.calm = calm; this.n = b.n; this.back = back; this.speed = this.piece ? 1 : far / secs;
    const gen = !s.gen || b.genRows >= s.genRows ? b : s; this.still = far < 1e-4 && !this.piece && !this.ghost && M === b;
    this.shown = { ...b, gen: gen.gen, genRows: gen.genRows, late: Math.max(s.day, b.day), n, organs, id, node, leaf: Float32Array.from(leaf), petal: Float32Array.from(petal), stem: this._mesh(M) }; this.joints = { row: H.row, now: new Float32Array(A) }; this.step(0); return this.shown;
  }
  _joints(b, now) { const H = holdOf(b); if (!now) { now = new Float32Array(H.N * 4); for (let i = 0; i < H.N; i++) for (let e = 0; e < 4; e++) now[i * 4 + e] = b.joint[i * 6 + 1 + e]; } this.joints = { row: H.row, now }; }
  /** What was cut off: its part of the stem, the point it hung on, and how it will come down: it drops, tips over, lies there on its leaves for a moment and is gone. */
  _piece(s, b, cut, pot) {
    const M = this.mesh, H = holdOf(M), now = this.joints.now, kept = holdOf(b).row, off = Uint8Array.from({ length: H.N }, (_, i) => kept.has(M.joints[i * 3]) ? 0 : 1), D = s.organs; let c = -1; for (let i = 0; i < H.N; i++) if (off[i] && (c < 0 || M.joint[i * 6 + 5] < M.joint[c * 6 + 5])) c = i; if (c < 0) return null;
    const at = [now[c * 4], now[c * 4 + 1], now[c * 4 + 2]], no = new Int32Array(s.stem.position.length / 3).fill(-1), verts = [], tris = [], I = s.stem.index; for (let g = 0; g < H.at.length; g++) if (off[H.at[g]]) for (let v = H.from[g]; v < H.from[g + 1]; v++) { no[v] = verts.length; verts.push(v); } for (let i = 0; i < I.length; i += 3) if (no[I[i]] >= 0 && no[I[i + 1]] >= 0 && no[I[i + 2]] >= 0) tris.push(no[I[i]], no[I[i + 1]], no[I[i + 2]]);
    let mx = 0, mz = 0, thick = 0; for (const i of cut) { mx += D[i * F] - at[0]; mz += D[i * F + 2] - at[2]; } const l = Math.hypot(mx, mz) || 1; for (const i of cut) thick += (Math.abs((D[i * F] - at[0]) * mx + (D[i * F + 2] - at[2]) * mz) / l + .3 * D[i * F + 8]) / cut.length;
    const R = Math.hypot(at[0], at[2]), bed = pot ? R > pot.rim || at[1] < pot.soil ? -pot.H : soilY(pot, R) : 0, h = Math.max(0, at[1] - bed - .6 * thick); return { at, lean: [mz / l, 0, -mx / l], h, land: Math.max(.42, Math.sqrt(h / 1.6)), stem: s.stem, verts, tris, was: new Float32Array(s.stem.position) };
  }
  /** Stems that died on the way to this day: they stay in the picture until what they carried has let go, and thin away. */
  _ghost(s, b, stay) {
    const H = holdOf(this.mesh), ids = this.mesh.joints, kept = holdOf(b).row, D = s.organs, till = new Float64Array(H.N).fill(s.day), rings = [], S = s.stem, V = S.position.length / 3, no = new Int32Array(V).fill(-1), verts = [], tris = [];
    for (const i of stay) { const j = H.row.get(s.node[i]); if (j !== undefined) till[j] = Math.max(till[j], Math.min(D[i * F + 10], b.day)); } for (let j = H.N - 1; j >= 0; j--) if (H.up[j] >= 0) till[H.up[j]] = Math.max(till[H.up[j]], till[j]);
    const add = (from, to, end) => { const P = S.position, a = from * 3, o = (from + ((to - from) >> 1)) * 3; rings.push({ from: verts.length, to: verts.length + to - from, mid: [0, 1, 2].map(e => (P[a + e] + P[o + e]) / 2), end }); for (let v = from; v < to; v++) { no[v] = verts.length; verts.push(v); } };
    for (let g = 0; g < H.at.length; g++) if (!kept.has(ids[H.at[g] * 3])) add(H.from[g], H.from[g + 1], till[H.at[g]]);
    if (this.t < this.secs && this.ghost) for (const r of this.ghost.rings) add(this.ghost.first + r.from, this.ghost.first + r.to, r.end);
    if (!rings.length) return null; const I = S.index, L = b.day - s.day; for (let i = 0; i < I.length; i += 3) if (no[I[i]] >= 0 && no[I[i + 1]] >= 0 && no[I[i + 2]] >= 0) tris.push(no[I[i]], no[I[i + 1]], no[I[i + 2]]);
    for (const r of rings) { r.a = Math.min(r.end, b.day - .12 * L); r.z = r.a + .12 * L; } return { rings, verts, tris, stem: S, was: new Float32Array(S.position) };
  }
  /** The stem mesh with places of its own that can move, and behind it that of a piece that was cut off. */
  _mesh(M) {
    const s = M.stem, p = this.piece || this.ghost; if (!p) return { ...s, position: this.still ? s.position : new Float32Array(s.position) }; const V = p.first = s.position.length / 3, out = {};
    for (const [k, n] of [['position', 3], ['normal', 3], ['aS', 4], ['aC', 4], ['aM', 4], ['aB', 4]]) { const a = out[k] = new Float32Array((V + p.verts.length) * n), from = p.stem[k]; a.set(s[k]); p.verts.forEach((v, i) => { for (let e = 0; e < n; e++) a[(V + i) * n + e] = from[v * n + e]; }); }
    out.index = new Uint32Array(s.index.length + p.tris.length); out.index.set(s.index); p.tris.forEach((v, i) => out.index[s.index.length + i] = V + v); return out;
  }

  /** Time goes by. 0: nothing has moved, 1: places have, 2: the plant is made of other parts now, take `shown` anew. */
  step(dt) {
    const S = this.shown; if (!S || !this.on) return 0; const O = S.organs; let told = 1; S.bent = false;
    if (this.t < this.secs) {
      this.t = Math.min(this.secs, this.t + dt); const x = this.t / this.secs, k = this.calm ? x * x * (3 - 2 * x) : x, b = this.b, { from, to, way, A, B, piece } = this, day = S.day = mix(this.old.day, b.day, k); for (const f of ['top', 'low', 'wide']) S[f] = mix(this.old[f], b[f], k);
      const T = this.t, tip = piece && Math.min(1, T / piece.land), turn = piece && round(...piece.lean, 1.45 * tip * tip * (1 - .06 * Math.sin(Math.PI * clamp((T - piece.land) / .25)))), drop = piece ? piece.h * tip * tip : 0, small = piece ? 1 - smooth(piece.land + .35, piece.land + .82, T) : 1, carry = (x, y, z) => { const c = piece.at, q = turned(turn, (x - c[0]) * small, (y - c[1]) * small, (z - c[2]) * small); return [c[0] + q[0], c[1] + q[1] - drop, c[2] + q[2]]; };
      for (let i = 0; i < S.n; i++) {
        const w = way[i], a = i * 7, o = i * F; if (w === 5) continue;
        if (w === 4) { const p = carry(from[a], from[a + 1], from[a + 2]), q = qmul(turn, from.subarray(a + 3, a + 7)), D = this.whole ||= new Map(); let d = D.get(i); if (!d) D.set(i, d = [O[o + 8], O[o + 9]]); O[o] = p[0]; O[o + 1] = p[1]; O[o + 2] = p[2]; O[o + 4] = q[0]; O[o + 5] = q[1]; O[o + 6] = q[2]; O[o + 7] = q[3]; O[o + 8] = d[0] * small; O[o + 9] = d[1] * small; continue; }
        O[o] = from[a] + (to[a] - from[a]) * k; O[o + 1] = from[a + 1] + (to[a + 1] - from[a + 1]) * k; O[o + 2] = from[a + 2] + (to[a + 2] - from[a + 2]) * k;
        let q0 = from[a + 3] + (to[a + 3] - from[a + 3]) * k, q1 = from[a + 4] + (to[a + 4] - from[a + 4]) * k, q2 = from[a + 5] + (to[a + 5] - from[a + 5]) * k, q3 = from[a + 6] + (to[a + 6] - from[a + 6]) * k; const l = 1 / Math.sqrt(q0 * q0 + q1 * q1 + q2 * q2 + q3 * q3); O[o + 4] = q0 * l; O[o + 5] = q1 * l; O[o + 6] = q2 * l; O[o + 7] = q3 * l;
        if (w === 1) O[o + 3] = k < 1 ? day - (day - b.organs[o + 3]) * smooth(0, 1, k) : b.organs[o + 3]; else if (w === 2) { const d = this.age ||= new Map(); let g = d.get(i); if (g === undefined) d.set(i, g = Math.min(O[o + 11], this.old.day - O[o + 3])); O[o + 3] = day - g * (1 - smooth(0, 1, k)); if (k >= 1) { O[o + 8] = O[o + 9] = 0; S.id[i] = -1; } }
        else if (w === 3 && day >= (this.due.get(i) ?? O[o + 10])) { way[i] = 5; S.id[i] = -1; if (!this._letGo(i)) { if (O[o + 8] * O[o + 9] > 2.5e-4) this.loose.push({ row: i, t: 0, fade: .25, len: O[o + 8], wid: O[o + 9] }); else O[o + 8] = O[o + 9] = 0; } }
      }
      const now = this.joints.now; for (let i = 0; i < now.length; i++) now[i] = A[i] + (B[i] - A[i]) * k;
      if (!this.still) { this._bend(S.stem.position, carry); S.bent = true; }
      if (this.t >= this.secs) { this.speed = 0; this.whole = this.age = null; told = this._settle(); }
    }
    else told = 0; const fell = this.loose.length ? this._drift(dt) : 0; this.air = this.loose.length ? fell : 0; return Math.max(told, fell);
  }
  /** The way there went over a mesh of another day, or with leaves that are no more: from here on it is just the plant, and what still falls */
  _settle() {
    const S = this.shown, b = this.b, n = b.n + this.loose.length; if (this.mesh === b && !this.piece && !this.ghost && n === S.n) return 1; this.piece = this.ghost = null; this.mesh = b;
    const own = i => i < b.n, leaf = Array.from(S.leaf).filter(own), petal = Array.from(S.petal).filter(own), P = new Set(S.petal); this.loose.sort((a, b) => a.row - b.row).forEach((l, j) => { const to = b.n + j; (P.has(l.row) ? petal : leaf).push(to); if (l.row !== to) S.organs.copyWithin(to * F, l.row * F, l.row * F + F); l.row = to; S.id[to] = -1; });
    this.shown = { ...S, n, gen: b.gen, genRows: b.genRows, stem: b.stem, leaf: Float32Array.from(leaf), petal: Float32Array.from(petal) }; this._joints(b, null); return 2;
  }

  /** Every ring goes where its joints went, and is as thick as they are now. */
  _bend(P, carry) {
    const M = this.mesh, Q = M.stem.position, { from, at, share, mid, up } = holdOf(M), J = M.joint, now = this.joints.now, p = this.piece;
    if (p) p.verts.forEach((v, i) => { const q = carry(p.was[v * 3], p.was[v * 3 + 1], p.was[v * 3 + 2]); for (let e = 0; e < 3; e++) P[(p.first + i) * 3 + e] = q[e]; });
    if (this.ghost) { const { rings, verts, was, first } = this.ghost, day = this.shown.day; for (const { from, to, mid, a, z } of rings) { const w = 1 - smooth(a, z, day); for (let i = from; i < to; i++) for (let e = 0; e < 3; e++) P[(first + i) * 3 + e] = mid[e] + (was[verts[i] * 3 + e] - mid[e]) * w; } }
    for (let g = 0; g < at.length; g++) {
      const j = at[g], u = up[j], a = j * 4, d = j * 6 + 1, end = from[g + 1] * 3, s = u < 0 ? 0 : 1 - share[g], t = 1 - s;
      let x = now[a] - J[d], y = now[a + 1] - J[d + 1], z = now[a + 2] - J[d + 2], w = now[a + 3] / J[d + 3]; if (s > 0) { const c = u * 4, e = u * 6 + 1; x = x * t + (now[c] - J[e]) * s; y = y * t + (now[c + 1] - J[e + 1]) * s; z = z * t + (now[c + 2] - J[e + 2]) * s; w = w * t + now[c + 3] / J[e + 3] * s; }
      x += mid[g * 3] * (1 - w); y += mid[g * 3 + 1] * (1 - w); z += mid[g * 3 + 2] * (1 - w); for (let v = from[g] * 3; v < end; v += 3) { P[v] = Q[v] * w + x; P[v + 1] = Q[v + 1] * w + y; P[v + 2] = Q[v + 2] * w + z; }
    }
  }

  // ---------- what comes loose
  /** A dry leaf or a spent petal lets go. False if it is too small to be seen falling, or too much is in the air. */
  _letGo(i) {
    const O = this.shown.organs, k = i * F, pot = this.pot, L = O[k + 8], r = O[k + 41], petal = O[k + 51] > 0, thick = O[k + 23]; if (!pot || Math.sqrt(L * Math.max(O[k + 9], L * .1)) < .016 || this.loose.reduce((n, l) => n + !l.fade, 0) >= (this.rate > 2 ? 20 : MOST_LOOSE)) return false;
    // the bow a dry leaf makes (gl/leaf.js bends it like this), in its own plane: where its middle is, how it has to lie so that both ends are level, and how deep the bow hangs under them
    let y = 0, z = 0; const line = [[0, 0]], long = L * (petal ? .8 : .5); if (petal) line.push([y = long, 0]); else for (let j = 0; j < 6; j++) { const s = (j + .5) / 6, h = O[k + 16] * s ** 1.45 - O[k + 45] * (1 + .4 * s) - (.35 + 1.5 * s) * (1 - .6 * thick); line.push([y += Math.cos(h) * long / 6, z += Math.sin(h) * long / 6]); }
    const lie = Math.atan2(z, y), half = [0, y / 2, z / 2], deep = Math.max(...line.map(([a, b]) => Math.abs(a * Math.sin(lie) - b * Math.cos(lie)))), q = [O[k + 4], O[k + 5], O[k + 6], O[k + 7]], h = turned(q, ...half), p = [O[k] + h[0], O[k + 1] + h[1], O[k + 2] + h[2]];
    // over the edge it falls past the pot, inside it stays on the soil
    const R = Math.hypot(p[0], p[2]), a = R > .01 ? Math.atan2(p[2], p[0]) + .6 * (r - .5) : r * 6.283, inner = pot.rim - pot.wall, reach = Math.hypot(y, z) / 2, over = R > inner * .97, end = over ? Math.max(R, pot.rim + pot.lip) + .03 + .06 * r + reach * .4 : Math.max(.02, Math.min(inner - .02 - reach * .5, R + .05 + .07 * r + reach * .4));
    const ground = Math.min(p[1], (over || p[1] < pot.soil - .05 ? -pot.H : soilY(pot, end) + .004) + deep + .003), v = (petal ? .22 : .30) * (1 - .25 * r) * (1 + .5 * thick) * Math.min(3, 1 + .25 * this.rate), way = p[1] - ground, side = (((r * 57.3) % 1) - .5) * (over ? 1 : 2.4);
    this.loose.push({ row: i, t: 0, T: way / v + .28, p, q, half, flat: qmul(round(0, 1, 0, -a - side), round(1, 0, 0, (petal ? -1.57 : 1.57) - lie)), a, out: end - R, ground, v, sway: Math.min(.07, .02 + .12 * way) * (over ? 1 : .35), beat: 3.1 + 1.6 * r, phase: r * 40, rock: Math.min(1, way * 3) * (.45 + .3 * r), flex: O[k + 49], len: L, wid: O[k + 9], rest: this.rate > 2 ? .3 : this.rate > .3 ? 1.2 : 40, rot: this.rate > 2 ? .7 : 2.4 }); O[k + 46] = -1; O[k + 54] = 0; return true;
  }
  _drift(dt) {
    const O = this.shown.organs; let told = 0, gone = false;
    for (const l of this.loose) {
      const k = l.row * F, was = l.t; l.t += dt; if (l.fade) { const m = 1 - clamp(l.t / l.fade); O[k + 8] = l.len * m; O[k + 9] = l.wid * m; told = 1; if (m <= 0) l.gone = gone = true; continue; } const t = Math.min(l.t, l.T), late = l.t - l.T - l.rest; if (was > l.T + .3 && late < 0) continue; told = 1;
      const e = 1 - Math.exp(-t / .28), down = Math.min(l.p[1] - l.ground, l.v * (t - .28 * e)), g = 1 - (1 - clamp(t / (l.T * .7))) ** 2, calm = 1 - smooth(l.T - .45, l.T + .12, l.t), s = l.sway * Math.sin(l.beat * t + l.phase) * e * calm, c = Math.cos(l.a), n = Math.sin(l.a), o = l.out * g;
      const q = qmul(round(c, 0, n, l.rock * Math.cos(l.beat * t + l.phase) * e * calm), between(l.q, l.flat, smooth(0, Math.max(.4, l.T * .8), t))); const h = turned(q, ...l.half); O[k] = l.p[0] + c * o - n * s - h[0]; O[k + 1] = l.p[1] - down + Math.abs(s) * .25 * calm - h[1]; O[k + 2] = l.p[2] + n * o + c * s - h[2]; O[k + 4] = q[0]; O[k + 5] = q[1]; O[k + 6] = q[2]; O[k + 7] = q[3]; O[k + 49] = l.flex * Math.exp(-t * 7);
      // it lies there for a while and then crumbles
      if (late > 0) { const m = 1 - smooth(0, l.rot, late); O[k + 8] = l.len * m; O[k + 9] = l.wid * m; if (m <= 0) { l.gone = gone = true; } }
    }
    if (gone) this.loose = this.loose.filter(l => !l.gone); return told;
  }
}
