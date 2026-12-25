// The stem mesh: smooth tapered tubes along the node tree, with swollen joints, branch collars, roots that go into
// the
// soil, dry leaf bases on old rosette stems and leaf scars on long ones. Pure JS, no three.js, fast enough for
// time-lapse.
//
// stemMesh(nodes, pose, day, plant?) -> { position, normal, aS, aC, aM, aB, index }
//   nodes  the grower's records; pose { P, r, on, flex?, side? } where everything stands today
// plant optional: { organs, pot, detail }. detail 1 is right for the desk; left out, small plants get smoother
// stems than large ones.
//           Organs tell where leaves sat (cushions, scars, dry bases), the pot how far roots may reach.
// aS: around 0..1, path from the pot, wood 0..1 (+2 dry leaf base, +4 leaf scar, 6 earth drawn up round the foot),
// radius
//   aC: chlorophyll, carotenoid, anthocyanin, betalain      aM: flex, side x, side z, genome
// aB: ribs around (whole number, 0 none), bark v (one unit per turn, so bark never stretches), distance to the
// nearest joint in radii, openness 0..1
//       on dry bases and scars: random 0..1, place along 0..1, days since the leaf fell, openness
import { soilY } from './pot.js';

const TAU = Math.PI * 2, FAR = 9, MAX_HUSK = 420, MAX_SCAR = 260;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const mix = (a, b, t) => a + (b - a) * t;
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);        // Math.hypot is ten times slower
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// organ records come in two forms
const jointOf = o => o.at ?? o.node, spot = (o, k) => o.p ? o.p[k] : k ? k > 1 ? o.z : o.y : o.x;
const noise = i => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------- where the triangles go
// New arrays for every mesh, because they are handed to another thread. They are made a little larger than last
// time,
// so they seldom have to grow, and the caller gets a view of the part that was filled.
const FIELDS = [['pos', 3], ['nor', 3], ['s', 4], ['c', 4], ['m', 4], ['b', 4]];
const V = { n: 0, room: 0, pos: null, nor: null, s: null, c: null, m: null, b: null };
const I = { n: 0, room: 0, a: null };
function begin(verts, index) {
  V.n = 0; V.room = verts; for (const [f, w] of FIELDS) V[f] = new Float32Array(verts * w);
  I.n = 0; I.room = index; I.a = new Uint32Array(index);
}
function moreVerts(k) {
  if (V.n + k <= V.room) return;
  V.room = Math.ceil((V.n + k) * 1.5);
  for (const [f, w] of FIELDS) { const a = new Float32Array(V.room * w); a.set(V[f]); V[f] = a; }
}
function moreIndex(k) {
  if (I.n + k <= I.room) return;
  I.room = Math.ceil((I.n + k) * 1.5);
  const a = new Uint32Array(I.room); a.set(I.a); I.a = a;
}
let usual = 12, usualIndex = 60;             // vertices and indices per joint, as the last plants needed them

// cos and sin around a ring, for the first five overtones, so no sine is worked out per vertex
const rings = new Map();
function ringTable(seg) {
  let t = rings.get(seg); if (t) return t;
  t = { c: [], s: [] };
  for (let k = 0; k <= 5; k++) {
    t.c.push(Float64Array.from({ length: seg + 1 }, (_, i) => Math.cos(i / seg * TAU * k)));
    t.s.push(Float64Array.from({ length: seg + 1 }, (_, i) => Math.sin(i / seg * TAU * k)));
  }
  rings.set(seg, t); return t;
}

// ---------------------------------------------------------------- one stem from end to end
// A list of points to sweep a ring through.
const LINE = ['x', 'y', 'z', 'r', 'w', 'c0', 'c1', 'c2', 'c3', 'fx', 'sx', 'sz', 'path', 'lx', 'ly', 'lz', 'joint',
    'id', 'show', 'tx', 'ty', 'tz', 'ln', 'late'];
let chain = new Int32Array(4096);
const START = [0, 0, 0];
const L = { n: 0, room: 0, g: 0, hold: -1 };
// Records that are filled and read for every ring, so that nothing has to be made anew thousands of times.
// S: the stem being laid. G: the ring to lay. F: the direction and colours carried along the stem.
const S = { base: null, foot: null, end: null, seg: 0, ribs: 0, rings: 0, T: null, hangs: false };
const G = {
  px: .1, py: .1, pz: .1, ux: .1, uy: .1, uz: .1, R: .1, dr: .1, wood: .1, i: 0, f: .1,
  joint: 0, jd: .1, open: .1, cushion: .1,
};
const F = {
  have: false, along: .1, bark: .1, lastR: .1, nx: .1, ny: .1, nz: .1, bx: .1, by: .1, bz: .1, ox: .1, oy: .1, oz: .1,
  c0: .1, c1: .1, c2: .1, c3: .1, fx: .1, sx: .1, sz: .1, path: .1,
};
const N3 = new Float64Array(3), WELD = { open: .1, own: .1 };
// rings that close a stem, in radii: how far on, how wide, how its side leans
const SEAT = [[0, 1.22, .1], [.25, 1.28, 0], [.55, 1.08, -.6], [.78, .62, -1.6], [.87, .004, -9]];
// the same, but its brim falls away at once: the petals rise from it, and it would cut them to teeth. The inner ones stand on the column in the middle
const CUP = [[0, 1.22, .15], [.10, 1.16, -.7], [.22, .98, -1.2], [.42, .80, -.7], [.66, .64, -.9], [.82, .40, -2], [.88, .004, -9]];
const BUD = [[0, 1, -.1], [.7, .9, -.25], [1.6, .55, -.5], [2.3, .2, -.6], [2.6, .02, -.6]];

function roomFor(n) {
  if (n <= L.room) return;
  L.room = n * 2;
  for (const f of LINE) L[f] = new Float64Array(L.room);
}

export function stemMesh(nodes, pose, day, plant = {}) {
  const N = nodes.length, { P, on } = pose, flex = pose.flex, side = pose.side, organs = plant.organs;
  const pot = plant.pot, fresh = plant.fresh || [];           // fresh: which genomes are of the second garden. What was grown before keeps its mesh to the last corner
  roomFor(N + 24);

  // children of every node, as linked lists
  const first = new Int32Array(N).fill(-1), next = new Int32Array(N).fill(-1), roots = [];
  const parent = new Int32Array(N);           // kept here because reading thousands of scattered records is slow
  for (let i = N - 1; i >= 0; i--) {
    if (!on[i]) continue;
    const p = parent[i] = nodes[i].parent;
    if (p < 0) roots.push(i); else { next[i] = first[p]; first[p] = i; }
  }
  const { leafOf, gone, stalked, feet } = readOrgans(organs, nodes, day);
  let alive = 0; for (let i = 0; i < N; i++) alive += on[i] ? 1 : 0;
  const detail = plant.detail || clamp(Math.sqrt(2600 / (alive + 1)), .85, 1.7);
  begin(Math.ceil(alive * usual * 1.08) + 600, Math.ceil(alive * usualIndex * 1.08) + 3000);
  // a trunk's foot spans at most a third of the pot
  const inner = pot ? pot.outer(pot.soil) - pot.wall : .2, maxFoot = inner * .34;
  // How far from the middle of the pot a root may reach at the level of the soil.
  const inWall = pot && pot.body ? (pot.body(pot.soil - .012) - pot.wall - pot.fluteD * .8)
      * (pot.facets ? Math.cos(Math.PI / pot.facets) : 1) : 1e9;
  // the same soft limit for every joint, so a branch is never thicker than the trunk that bears it
  const rad = new Float32Array(N); for (let i = 0; i < N; i++) rad[i] = softMin(pose.r[i], maxFoot * .8);

  // for every joint: which way its ring starts, and its place along the bark, so a fork can carry the pattern on
  const skin = new Float32Array(N * 4);
  const stood = new Float32Array(N * 4);     // where the finished skin really is at each joint: middle and radius
  // on a hanging plant: how much body there is below a joint to hide the start of a branch in (0: enough)
  const room = new Float32Array(N);
  const stack = [];
  for (const q of roots) {
    stack.push(q, -1);
    while (stack.length) { const from = stack.pop(), start = stack.pop(); follow(start, from); }
  }
  // joints too close to their neighbours have no ring of their own: they lie on the same skin as the joint below
  // them
  for (let i = 0; i < N; i++) {
    const p = parent[i], a = i * 4, b = p * 4;
    if (!on[i] || stood[a + 3] > 0 || p < 0 || !(stood[b + 3] > 0)) continue;
    for (let e = 0; e < 3; e++) stood[a + e] = P[i * 3 + e] + stood[b + e] - P[p * 3 + e];
    stood[a + 3] = Math.min(rad[i], stood[b + 3]);
  }
  if (organs && stalked <= (plant.detail > 1 ? MAX_BASES * 4 : MAX_BASES))
    leafBases(nodes, pose, day, organs, stood, detail);
  if (organs) leftovers(nodes, { ...pose, r: rad }, day, organs, gone, stood, detail);

  if (pot && pot.hairs > .28) hairs(smooth(.28, .7, pot.hairs));

  const v = V.n, out = {
    // copies, so that the spare room of the working arrays is not kept with the plant
    position: V.pos.slice(0, v * 3), normal: V.nor.slice(0, v * 3), aS: V.s.slice(0, v * 4), aC: V.c.slice(0, v * 4),
    aM: V.m.slice(0, v * 4), aB: V.b.slice(0, v * 4), index: I.a.slice(0, I.n),
    // per joint: the middle of the finished stem there and its radius (0: no joint of its own)
    stood,
  };
  usual = Math.max(4, v / (alive + 1));
  usualIndex = Math.max(20, I.n / (alive + 1));
  for (const [f] of FIELDS) V[f] = null;
  I.a = null;
  return out;

  // Walk one axis from its first node to its tip, always taking the child that carries it on; the others wait on
  // the stack.
  function follow(start, from) {
    L.n = 0; L.hold = -1; L.g = nodes[start].gi || 0;
    let cur = start, tip = start, base = null, hung = -1;
    if (from >= 0) base = beginBranch(start, from); else beginAtSoil(start);
    let m = 0; if (chain.length < N) chain = new Int32Array(N * 2);
    while (cur >= 0) {
      let best = first[cur];
      if (best >= 0 && next[best] >= 0) {
        let score = -1; const order = nodes[cur].order; best = -1;
        for (let k = first[cur]; k >= 0; k = next[k]) {
          const s = rad[k] * (nodes[k].order === order ? 1.35 : 1);
          if (s > score) { score = s; best = k; }
        }
        for (let k = first[cur]; k >= 0; k = next[k]) if (k !== best) stack.push(k, cur);
      }
      chain[m++] = tip = cur; cur = best;
      if (cur >= 0 && runs(tip) && !runs(cur)) hung = cur;                    // the young plant at the end of a runner: the runner turns up and swells into it
    }
    if (hung >= 0) for (let i = chain.indexOf(hung); i < m; i++) {
      const a = chain[i] * 3, b = hung * 3, d = len3(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
      if (d > rad[hung] * 3) break;
      room[chain[i]] = d + rad[hung] * .30;
    }
    if (detail < 1.05) m = thin(m);
    for (let i = 0; i < m; i++) { addPoint(chain[i], i === m - 1); if (runs(chain[i])) L.hold = L.n - 1; }
    if (hung >= 0) L.r[L.hold] = Math.max(L.r[L.hold], rad[hung] * .85);
    if (L.n < 2) return;
    soften();
    const foot = from === -1 ? standInSoil(start) : null;
    sweep(base, foot, endOf(tip));
    if (foot && foot.roots) growRoots(start, foot);
    if (foot && pot && (!pot.look || pot.look.top === 'loam')) earth(foot, start);
  }

  function put(x, y, z, r, w, i, path) {
    const k = L.n++, g = nodes[i].pig;
    L.x[k] = x; L.y[k] = y; L.z[k] = z; L.r[k] = r; L.w[k] = w; L.path[k] = path;
    if (g) {
      L.c0[k] = g[0];
      L.c1[k] = g[1];
      L.c2[k] = g[2];
      L.c3[k] = g[3];
    } else { L.c0[k] = .5; L.c1[k] = .1; L.c2[k] = .1; L.c3[k] = 0; }
    L.fx[k] = flex ? flex[i] : 0; L.sx[k] = side ? side[i * 2] : 0; L.sz[k] = side ? side[i * 2 + 1] : 0;
    L.lx[k] = L.ly[k] = L.lz[k] = 0; L.joint[k] = 0; L.id[k] = -1; L.late[k] = fresh[nodes[i].gi] ? 1 : 0;
  }
  // points closer together than a third of the radius only make noise, so they are left out
  function addPoint(i, last) {
    const i3 = i * 3, x = P[i3], y = P[i3 + 1], z = P[i3 + 2], r = rad[i], k = L.n - 1;
    if (k >= 0) {
      const d = len3(x - L.x[k], y - L.y[k], z - L.z[k]);
      if (d < 1e-5 || (!last && d < Math.max(.0032, r * .34))) return;
      if (last && d < r * .3 && k > 0) L.n--;
    }
    const n = nodes[i]; put(x, y, z, r, n.wood || 0, i, n.path || 0);
    // which side the leaf sits on, for its cushion. Old bark has none, and looking it up costs a slow read per joint
    const o = leafOf && r > .0016 && !(n.wood > .9) ? leafOf[i] : -1;
    if (o >= 0) {
      const q = organs[o], dx = spot(q, 0) - n.x, dy = spot(q, 1) - n.y, dz = spot(q, 2) - n.z;
      const l = len3(dx, dy, dz);
      if (l > 1e-5) { L.lx[L.n - 1] = dx / l; L.ly[L.n - 1] = dy / l; L.lz[L.n - 1] = dz / l; }
    }
    L.joint[L.n - 1] = 1; L.id[L.n - 1] = i;
  }

  // A branch starts inside the stem that bears it, a little below the joint, and leans out of it.
  function beginBranch(start, from) {
    const f3 = from * 3, up = nodes[from].parent, rp = rad[from]; let ax = 0, ay = 1, az = 0;
    if (up >= 0) {
      ax = P[f3] - P[up * 3];
      ay = P[f3 + 1] - P[up * 3 + 1];
      az = P[f3 + 2] - P[up * 3 + 2];
      const l = len3(ax, ay, az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      if (l < 1e-6) { ax = 0; ay = 1; az = 0; }
    }
    const rb = Math.min(rad[start], rp * .96), s3 = start * 3, dx = P[s3] - P[f3], dy = P[s3 + 1] - P[f3 + 1];
    const dz = P[s3 + 2] - P[f3 + 2];
    // A bud that stands on the skin and grows straight up would leave its stem as a pipe elbow. Starting further
    // down makes it part from the stem slowly.
    const rise = dx * ax + dy * ay + dz * az;
    const out = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - rise * rise));
    const full = clamp(out * 2.1 - rise, Math.min(rp * .7, rb * 1.2), rp * 3.2);
    const tight = room[from] > 0 && room[from] < full, drop = tight ? room[from] : full;
    const from3 = downStem(from, drop);
    if (!from3) {
      START[0] = P[f3] - ax * Math.min(drop, rp);
      START[1] = P[f3 + 1] - ay * Math.min(drop, rp);
      START[2] = P[f3 + 2] - az * Math.min(drop, rp);
    }
    put(START[0], START[1], START[2], tight ? rb * .5 : rb, nodes[start].wood || 0, from, nodes[from].path || 0);
    L.c0[0] = nodes[start].pig ? nodes[start].pig[0] : .5;
    return { x: P[f3], y: P[f3 + 1], z: P[f3 + 2], ax, ay, az, r: rp, rb, wood: nodes[start].wood || 0,
        skin: from * 4, drop, old: nodes[from].wood || 0, pig: nodes[from].pig || null };
  }
  // The point a little way down a stem from a joint, measured along its bends. Says no when the stem ends or gets
  // much thinner before that.
  function downStem(i, way) {
    for (let t = 0; t < 40; t++) {
      const p = nodes[i].parent; if (p < 0 || rad[p] < rad[i] * .6) return false;
      const a = i * 3, b = p * 3, x = P[b] - P[a], y = P[b + 1] - P[a + 1], z = P[b + 2] - P[a + 2];
      const l = len3(x, y, z);
      if (l >= way) {
        const f = way / l;
        START[0] = P[a] + x * f;
        START[1] = P[a + 1] + y * f;
        START[2] = P[a + 2] + z * f;
        return true;
      }
      way -= l; i = p;
    }
    return false;
  }
  // A stem that comes out of the soil starts well under it, so its cut end can never be seen.
  function beginAtSoil(i) {
    const r = rad[i], y = P[i * 3 + 1], deep = Math.max(.012, r * 1.1);
    put(P[i * 3], y - deep, P[i * 3 + 2], r, nodes[i].wood || 0, i, nodes[i].path || 0);
  }
  function runs(i) { return nodes[i].fr && nodes[i].sh >= 0; }              // a joint of a runner: thin like a flower stalk, but of a shoot

  function endOf(i) {
    const o = leafOf ? leafOf[i] : -1, flower = o >= 0 && organs[o].fate > .45;
    // as wide as the ring its outer petals stand on
    const seat = flower ? Math.max(.0012, Math.max(organs[o].len, organs[o].wid) * .045, feet[i] * .82) : 0;
    const dying = nodes[i].died !== undefined;
    return { flower, seat, dying };
  }
  function standInSoil(i) {
    const y = P[i * 3 + 1], w = nodes[i].wood || 0, r0 = Math.min(rad[i], maxFoot);
    const up = Math.max(.35, L.ty[1]), lean = [L.tx[1] / up, L.tz[1] / up];
    return { x: P[i * 3], y, z: P[i * 3 + 2], lean, r: r0, wood: w, seed: noise(i + (plant.foot ?? N) * .37) * 40, roots: w > .5
        && r0 > .013 ? 4 + Math.floor(noise(i + 3) * 3.99) : 0, limit: maxFoot };
  }

  // Runners creep over the soil and then over the rim. Their joints are far apart, so the line between two of them
  // can cut through the wall:
  // such a stem is lifted over the lip. Returns how far along the stem it crosses, or -1.
  function crossing() {
    if (!pot || !pot.body) return -1; const { x, y, z, n, ln } = L, mid = pot.rim - pot.wall * .4; let s = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = Math.hypot(x[i], z[i]), b = Math.hypot(x[i + 1], z[i + 1]);
      if (a < mid && b >= mid) {
        const f = (mid - a) / (b - a), h = y[i] + (y[i + 1] - y[i]) * f;
        if (h < L.r[i] + .004 && h > -pot.H * .6) return s + ln[i] * f;
      }
      s += ln[i];
    }
    return -1;
  }
  // how much higher the stem has to run here; s: distance from the place where it crosses
  function overLip(px, py, pz, R, s) {
    const top = R + .003, out = Math.hypot(px, pz) - pot.outer(-.004) - .002;
    const low = s < 0 ? top - (s / .035) ** 2 * .05 : top - Math.max(0, out) * 2.6, d = low - py;
    return .5 * (d + Math.sqrt(d * d + 4e-6));
  }

  // On a large plant a twig is a few pixels wide: joints that lie on the line between their neighbours are left
  // out.
  function thin(m) {
    let k = 0;
    for (let i = 1; i < m; i++) {
      const c = chain[i], r = rad[c];
      if (i < m - 1 && r < .0032) {
        const a3 = chain[k] * 3, b3 = c * 3, c3 = chain[i + 1] * 3, ax = P[c3] - P[a3], ay = P[c3 + 1] - P[a3 + 1];
        const az = P[c3 + 2] - P[a3 + 2], bx = P[b3] - P[a3], by = P[b3 + 1] - P[a3 + 1];
        const bz = P[b3 + 2] - P[a3 + 2];
        const q = ax * ax + ay * ay + az * az, t = (ax * bx + ay * by + az * bz) / (q + 1e-12);
        const off = len3(bx - ax * t, by - ay * t, bz - az * t);
        if (off < .0003 + r * .22 && q < (r * 26 + .004) ** 2) continue;
      }
      chain[++k] = c;
    }
    return k + 1;
  }

  // round off corners where joints crowd: the skin of a thick stem cannot follow every small step
  function soften() {
    const { x, y, z, r, n } = L;
    for (let pass = 0; pass < (L.hold > 0 ? 7 : 2); pass++) {
      for (let i = 1; i < (pass > 1 ? L.hold : n - 1); i++) {
        if (i === L.hold) continue;
        const a = len3(x[i] - x[i - 1], y[i] - y[i - 1], z[i] - z[i - 1]);
        const b = len3(x[i + 1] - x[i], y[i + 1] - y[i], z[i + 1] - z[i]);
        const k = i <= L.hold ? i > 2 && i < L.hold ? .3 : 0 : .25 * smooth(4, 1.2, (a + b) * .5 / r[i]); if (k <= 0) continue;            // a runner hangs in one bow
        x[i] += (x[i - 1] + x[i + 1] - 2 * x[i]) * k;
        y[i] += (y[i - 1] + y[i + 1] - 2 * y[i]) * k;
        z[i] += (z[i - 1] + z[i + 1] - 2 * z[i]) * k;
        r[i] += (r[i - 1] + r[i + 1] - 2 * r[i]) * k * .8;
      }
    }
    if (pot && L.hold > 3) arch();
    // directions at the points, leaning to the shorter side so long and short pieces meet without overshoot
    for (let i = 0; i < n - 1; i++) L.ln[i] = len3(x[i + 1] - x[i], y[i + 1] - y[i], z[i + 1] - z[i]) || 1e-9;
    // a joint swells and colours when there is room on both sides of it. Crowded joints melt into one smooth stem
    for (let i = 0; i < n; i++)
      L.show[i] = L.joint[i] ? smooth(1.3, 3.2, Math.min(i ? L.ln[i - 1] : 1e9, i < n - 1 ? L.ln[i] : 1e9) / r[i])
          : 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), la = L.ln[a], lb = L.ln[Math.min(i, n - 2)];
      let tx, ty, tz;
      if (i === 0 || i === n - 1) {
        const j = i ? n - 2 : 0;
        tx = x[j + 1] - x[j];
        ty = y[j + 1] - y[j];
        tz = z[j + 1] - z[j];
      }
      else {
        const p = lb / la, q = la / lb;
        tx = (x[i] - x[a]) * p + (x[b] - x[i]) * q;
        ty = (y[i] - y[a]) * p + (y[b] - y[i]) * q;
        tz = (z[i] - z[a]) * p + (z[b] - z[i]) * q;
      }
      const l = len3(tx, ty, tz) || 1; L.tx[i] = tx / l; L.ty[i] = ty / l; L.tz[i] = tz / l;
    }
  }

  // A runner passes over the lip of the pot in one wide bow: all of it is lifted, most at the rim, until it is clear there.
  function arch() {
    const { x, y, z, r } = L, away = i => Math.hypot(x[i], z[i]) - pot.rim; let need = 0;
    for (let i = 1; i <= L.hold; i++) for (let t = 0; t < 1; t += .25)
      if (Math.abs(away(i - 1) + (away(i) - away(i - 1)) * t) < .022) need = Math.max(need, r[i] + .006 - y[i - 1] - (y[i] - y[i - 1]) * t);
    for (let i = 3; i < L.hold; i++) y[i] += need * Math.exp(-((away(i) / .065) ** 2));
  }

  // How many corners a stem has, from its thickness: enough that its outline is round where it is seen closely.
  function cornersOf(rMax, foot, end) {
    const wanted = Math.round((4.6 + Math.min(rMax * 850, 5 + rMax * 420)) * detail);
    const least = detail < 1 && rMax < .0016 ? 4 : end.flower && rMax > .0016 ? L.late[L.n - 1] && end.seat > .002 ? 13 : 8 : 5;
    return clamp(wanted, least, foot && foot.roots ? 34 : 26);
  }

  // Lay rings along the line and join them up.
  function sweep(base, foot, end) {
    const { x, y, z, r, w, n, ln, tx, ty, tz } = L;
    let rMax = 0, total = 0;
    for (let i = 0; i < n; i++) { if (r[i] > rMax) rMax = r[i]; if (i < n - 1) total += ln[i]; }
    if (foot) rMax = Math.min(rMax, foot.limit);
    const seg = cornersOf(rMax, foot, end), firstVert = V.n;
    S.base = base; S.foot = foot; S.end = end; S.seg = seg; S.T = ringTable(seg); S.rings = 0;
    S.ribs = clamp(Math.round(5 + rMax * 900 + noise(n + rMax * 1e4) * 4), 5, 18);
    F.have = false; F.along = 0; F.bark = noise(rMax * 1e5 + n) * 3;

    const cross = base && base.root ? -1 : crossing();
    let gone = 0; S.hangs = false;               // a trunk that bows over the rim and hangs lower than its own foot is no foot again down there
    if (foot && foot.roots) for (let i = 1, s = 0; i < n; i++) { s += ln[i - 1]; if (s > .2 && y[i] < foot.y + foot.r * 1.5) S.hangs = true; }
    for (let i = 0; i < n - 1; i++) {
      const len = ln[i], j = i + 1, ra = r[i], rb = r[j], rm = (ra + rb) * .5;
      const long = len > rm * 2.6 && L.joint[j] && !(i === 0 && (base || foot)), jointed = long && rm > .0016;
      const cuts = cutsOf(i, len, rm, jointed);
      for (let c = 0; c < cuts; c++) {
        const at = jointed ? crowded(c, cuts, len, rm) : c / cuts * len, f = jointed ? at / len : c / cuts;
        curveAt(i, f, len);
        // bark climbs up from the roots
        G.wood = w[i] * (1 - f) + w[j] * f;
        if (foot && foot.roots)
          G.wood = Math.max(G.wood, .95 * Math.exp(-Math.max(0, G.py - foot.y) / (foot.r * 1.6)) * footing(gone + at));
        G.i = i; G.f = f; G.open = 1; G.R = ra + (rb - ra) * (f * f * (3 - 2 * f));
        swellAtJoints(i, at / rm, (len - at) / rm, rm);
        if (base && !base.root) collar(base, gone + at);
        G.R *= taper(total - gone - at);
        if (cross >= 0 && Math.abs(gone + at - cross) < .12)
          G.py += overLip(G.px, G.py, G.pz, G.R, gone + at - cross);
        G.dr = clamp(((rb - ra) * 6 * f * (1 - f)) / len, -.6, .6);
        ring();
      }
      gone += len;
    }
    closeTip(n - 1, r[n - 1] * taper(0));
    join(firstVert, S.rings, seg);
  }

  // How much of a hanging trunk is still foot, so far along it.
  function footing(along) { return S.hangs ? smooth(.25, .12, along) : 1; }

  // How many rings a piece between two joints gets.
  function cutsOf(i, len, rm, jointed) {
    const { tx, ty, tz } = L, j = i + 1, bend = 1 - (tx[i] * tx[j] + ty[i] * ty[j] + tz[i] * tz[j]);
    if (i === 0 && S.base && !S.base.root) return 7;
    let cuts;
    if (jointed)
      cuts = (detail > 1 && rm > .003 ? 7 : 5) + clamp(Math.ceil(len / (rm * 9 + .012)) - 1, 0, 3) + (bend > .05 ? 1 : 0);
    else cuts = clamp(Math.ceil(Math.max(Math.sqrt(bend) * 3.2, len / (rm * 5 + .01))), 1, 5);
    // one ring for every six degrees, or a runner that arches over the rim and a nodding flower have knees like a pipe
    if (L.late[j] && bend > .02) cuts += Math.ceil((Math.sqrt(2 * bend) - .2) * 9);
    return i === 0 && S.foot ? Math.max(cuts, 2) : cuts;
  }
  // Rings crowd at both joints, where the shape changes, and thin out between them.
  function crowded(c, cuts, len, rm) {
    const e = Math.min(rm * .5, len * .1);
    if (cuts >= 7 && detail > 1) return spread7(c, cuts, e, len);
    if (c === 0) return 0;
    if (c === 1) return e;
    if (c === 2) return e * 2.3;
    if (c === cuts - 1) return len - e;
    if (c === cuts - 2) return len - e * 2.6;
    return e * 2.3 + (len - e * 4.9) * (c - 2) / (cuts - 4);
  }

  // The middle of the ring and its direction, on a smooth curve through the joints.
  function curveAt(i, f, len) {
    const { x, y, z, tx, ty, tz } = L, j = i + 1, f2 = f * f, f3 = f2 * f;
    const h0 = 2 * f3 - 3 * f2 + 1, h1 = f3 - 2 * f2 + f, h2 = 1 - h0, h3 = f3 - f2;
    G.px = h0 * x[i] + h1 * tx[i] * len + h2 * x[j] + h3 * tx[j] * len;
    G.py = h0 * y[i] + h1 * ty[i] * len + h2 * y[j] + h3 * ty[j] * len;
    G.pz = h0 * z[i] + h1 * tz[i] * len + h2 * z[j] + h3 * tz[j] * len;
    const d0 = 6 * f2 - 6 * f, d1 = 3 * f2 - 4 * f + 1, d3 = 3 * f2 - 2 * f;
    const ux = d0 * (x[i] - x[j]) / len + d1 * tx[i] + d3 * tx[j];
    const uy = d0 * (y[i] - y[j]) / len + d1 * ty[i] + d3 * ty[j];
    const uz = d0 * (z[i] - z[j]) / len + d1 * tz[i] + d3 * tz[j];
    const l = 1 / (len3(ux, uy, uz) || 1);
    G.ux = ux * l; G.uy = uy * l; G.uz = uz * l;
  }

  // Fuller just below a joint than above it. up, down: distance to the joints on both sides, in radii.
  function swellAtJoints(i, up, down, rm) {
    const si = L.show[i], sj = L.show[i + 1], du = up + 6 * (1 - si), dd = down + 6 * (1 - sj);
    G.jd = Math.min(du, dd); G.joint = du < dd ? i : i + 1; G.cushion = 0;
    if (G.jd >= 4) return;
    if (rm > .0016) G.R *= 1 + swell(up, G.wood) * si + swell(-down, G.wood) * sj;
    const near = Math.min(up, down);
    G.cushion = .24 * (1 - G.wood) * (du < dd ? si : sj) * Math.exp(-(near * near) * 1.6);
  }

  // A branch widens where it leaves its stem, but never comes round the far side of it.
  function collar(base, along) {
    const qx = G.px - base.x, qy = G.py - base.y, qz = G.pz - base.z;
    const t = qx * base.ax + qy * base.ay + qz * base.az;
    const off = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - t * t));
    // a thin one comes out of a thick stem far from its own beginning: there its foot spreads over the skin, or it stands in it like a pipe
    const thin = L.late[1] ? smooth(.6, .3, base.rb / base.r) : 0, past = mix(along - base.r * .75, off - base.r, thin);
    const wide = ((base.wood > .4 ? .55 : .34) + .5 * thin) * Math.exp(-Math.max(0, past) / (base.rb * 1.5 + 1e-5));
    G.R = Math.min(Math.min(G.R * (1 + wide), base.r * .98), off + base.r * .94);
  }

  // Green tips end slender, stalks widen again under a flower. left: how far it still is to the end
  function taper(left) {
    const last = L.r[L.n - 1], q = left / (last * 2.5 + .002), { flower, seat } = S.end;
    if (!flower) return .80 + .20 * smooth(0, 5, q);         // no thinner, or the youngest leaves would hang in the air
    return mix(seat / last, 1, smooth(0, seat < last ? 7 : 3, q));     // a stout twig narrows to the size of its flower, a thin one swells
  }

  // The tip: a small closed bud, or the swollen seat of a flower.
  function closeTip(t, R) {
    const { flower } = S.end, X = L.x[t], Y = L.y[t], Z = L.z[t];
    G.ux = L.tx[t]; G.uy = L.ty[t]; G.uz = L.tz[t];
    G.wood = flower ? 0 : L.w[t]; G.i = t; G.f = 0; G.joint = t; G.jd = FAR; G.open = 1; G.cushion = 0;
    for (const [up, wide, slope] of flower ? L.late[t] ? CUP : SEAT : BUD) {
      G.px = X + G.ux * R * up; G.py = Y + G.uy * R * up; G.pz = Z + G.uz * R * up;
      G.R = R * wide; G.dr = slope;
      ring();
    }
  }

  // ---- one ring, from what lies ready in G
  function ring() {
    const { base, foot, seg } = S, { i, f, R } = G;
    carryFrame(base);
    if (f === 0 && L.id[i] >= 0) remember(L.id[i] * 4, i);
    mixColours(i, f);
    // old wood is never round: slow lobes that wander along it. A foot in the soil spreads toward its roots.
    const lob = G.wood * .075 * smooth(.004, .02, R);
    const flare = foot && foot.roots ? Math.exp(-Math.max(0, G.py - foot.y) / (foot.r * .85)) * footing(F.along) : 0;
    const nearFork = base && F.along < base.r * 3 + base.rb * 2 + base.drop;
    moreVerts(seg + 1);
    if (lob === 0 && flare < .02 && G.cushion < .004 && !nearFork) plainRing();
    else shapedRing(lob, flare);
    V.n += seg + 1; S.rings++;
  }

  // Carry the direction the ring starts in along the stem without twisting it, and count the bark that has gone by.
  function carryFrame(base) {
    const { px, py, pz, ux, uy, uz, R } = G; let { nx, ny, nz } = F;
    const b = base ? base.skin : -1;
    if (F.have) {
      const step = len3(px - F.ox, py - F.oy, pz - F.oz);
      F.along += step; F.bark += step / (TAU * Math.max(.5 * (R + F.lastR), 1e-4));
    } else if (b >= 0 && base.rb > base.r * .55 && skin[b] ** 2 + skin[b + 1] ** 2 + skin[b + 2] ** 2 > .5) {
      // a thick branch takes the pattern of its stem with it
      nx = skin[b]; ny = skin[b + 1]; nz = skin[b + 2]; F.bark = skin[b + 3] - base.drop / (TAU * base.r);
    } else if (Math.abs(uy) > .9) { nx = 1; ny = 0; nz = 0; } else { nx = 0; ny = 1; nz = 0; }
    F.have = true;
    const d = nx * ux + ny * uy + nz * uz; nx -= ux * d; ny -= uy * d; nz -= uz * d;
    const l = 1 / (len3(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    F.nx = nx; F.ny = ny; F.nz = nz;
    F.bx = uy * nz - uz * ny; F.by = uz * nx - ux * nz; F.bz = ux * ny - uy * nx;
    F.ox = px; F.oy = py; F.oz = pz; F.lastR = R;
  }
  function remember(k, i) {
    skin[k] = F.nx; skin[k + 1] = F.ny; skin[k + 2] = F.nz; skin[k + 3] = F.bark;
    stood[k] = G.px; stood[k + 1] = G.py; stood[k + 2] = G.pz; stood[k + 3] = G.R;
    L.id[i] = -1;
  }
  function mixColours(i, f) {
    const j = Math.min(i + 1, L.n - 1), e = 1 - f;
    F.c0 = L.c0[i] * e + L.c0[j] * f; F.c1 = L.c1[i] * e + L.c1[j] * f;
    F.c2 = L.c2[i] * e + L.c2[j] * f; F.c3 = L.c3[i] * e + L.c3[j] * f;
    F.fx = L.fx[i] * e + L.fx[j] * f; F.sx = L.sx[i] * e + L.sx[j] * f; F.sz = L.sz[i] * e + L.sz[j] * f;
    F.path = L.path[i] * e + L.path[j] * f;
  }

  // Most rings are plain circles.
  function plainRing() {
    const { px, py, pz, ux, uy, uz, R, dr, wood, jd, open } = G, { nx, ny, nz, bx, by, bz, bark } = F;
    const { c0, c1, c2, c3, fx, sx, sz, path } = F, { seg, ribs } = S, C1 = S.T.c[1], S1 = S.T.s[1], g = L.g;
    const { pos, nor, s: vs, c: vc, m: vm, b: vb } = V, l = 1 / Math.sqrt(1 + dr * dr), k = -dr * l;
    for (let q = 0, v = V.n; q <= seg; q++, v++) {
      const cs = C1[q], sn = S1[q], dx = nx * cs + bx * sn, dy = ny * cs + by * sn, dz = nz * cs + bz * sn;
      const v3 = v * 3, v4 = v * 4;
      pos[v3] = px + dx * R; pos[v3 + 1] = py + dy * R; pos[v3 + 2] = pz + dz * R;
      nor[v3] = dx * l + ux * k; nor[v3 + 1] = dy * l + uy * k; nor[v3 + 2] = dz * l + uz * k;
      vs[v4] = q / seg; vs[v4 + 1] = path; vs[v4 + 2] = wood; vs[v4 + 3] = R;
      vc[v4] = c0; vc[v4 + 1] = c1; vc[v4 + 2] = c2; vc[v4 + 3] = c3;
      vm[v4] = fx; vm[v4 + 1] = sx; vm[v4 + 2] = sz; vm[v4 + 3] = g;
      vb[v4] = ribs; vb[v4 + 1] = bark; vb[v4 + 2] = jd; vb[v4 + 3] = open;
    }
  }

  // Rings of old wood, of a trunk's foot, under a leaf and near a fork.
  function shapedRing(lob, flare) {
    const { px, py, pz, ux, uy, uz, R, dr, wood, joint, jd, open, cushion } = G, { nx, ny, nz, bx, by, bz, bark } = F;
    const { c0, c1, c2, c3, fx, sx, sz, path } = F, { seg, ribs, base, foot } = S, { c: C, s: Z } = S.T, g = L.g;
    const { pos, nor, s: vs, c: vc, m: vm, b: vb } = V;
    const weld = base ? smooth(base.r * 3 + base.rb * 2 + base.drop, base.r * 1.2 + base.drop * .7, F.along) : 0;
    // three waves round the stem that drift as it goes
    const a2 = py * 21 + R * 40 + 1, a3 = pz * 27 - py * 25, a5 = px * 19 + py * 17;
    const s2 = Math.sin(a2) * (lob * .55), q2 = Math.cos(a2) * (lob * .55);
    const s3 = Math.sin(a3) * (lob * .4), q3 = Math.cos(a3) * (lob * .4);
    const s5 = Math.sin(a5) * (lob * .22), q5 = Math.cos(a5) * (lob * .22);
    for (let q = 0, v = V.n; q <= seg; q++, v++) {
      const cs = C[1][q], sn = Z[1][q], dx = nx * cs + bx * sn, dy = ny * cs + by * sn, dz = nz * cs + bz * sn;
      // h: how much further out the skin lies here than a circle, hd: how fast that changes around
      let h = 1 + Z[2][q] * q2 + C[2][q] * s2 + Z[3][q] * q3 + C[3][q] * s3 + Z[5][q] * q5 + C[5][q] * s5;
      let hd = 2 * (C[2][q] * q2 - Z[2][q] * s2) + 3 * (C[3][q] * q3 - Z[3][q] * s3) + 5 * (C[5][q] * q5 - Z[5][q] * s5);
      if (flare > .02) {
        const lobe = rootLobe(foot, Math.atan2(dz, dx));
        h *= 1 + flare * lobe[0]; hd += flare * lobe[1];
      }
      if (cushion > 0) {
        const a = dx * L.lx[joint] + dy * L.ly[joint] + dz * L.lz[joint];
        if (a > 0) h += cushion * a * a;
      }
      const RR = R * h, v3 = v * 3, v4 = v * 4;
      let X = px + dx * RR; const Y = py + dy * RR; let zz = pz + dz * RR;
      if (flare > .02 && Y < 0) {                                       // the foot of a trunk stops at the wall
        const far = Math.hypot(X, zz);
        if (far > inWall) { X *= inWall / far; zz *= inWall / far; }
      }
      // the surface turns with the lobes (around) and the taper (along)
      const ex = bx * cs - nx * sn, ey = by * cs - ny * sn, ez = bz * cs - nz * sn, k = hd / h;
      const down = dr - (flare > .02 ? R * flare * LOBE[0] / (foot.r * .85) * uy : 0);
      N3[0] = dx - ex * k - ux * down; N3[1] = dy - ey * k - uy * down; N3[2] = dz - ez * k - uz * down;
      WELD.open = open; WELD.own = 1;
      if (base && (weld > 0 || !base.root)) weldTo(base, weld, X, Y, zz);
      const l = 1 / (len3(N3[0], N3[1], N3[2]) || 1), own = WELD.own;
      pos[v3] = X; pos[v3 + 1] = Y; pos[v3 + 2] = zz;
      nor[v3] = N3[0] * l; nor[v3 + 1] = N3[1] * l; nor[v3 + 2] = N3[2] * l;
      vs[v4] = q / seg; vs[v4 + 1] = path; vs[v4 + 2] = wood; vs[v4 + 3] = flare > .02 ? R : RR;
      vc[v4] = c0; vc[v4 + 1] = c1; vc[v4 + 2] = c2; vc[v4 + 3] = c3;
      if (own < 1) {
        vs[v4 + 2] = mix(base.old, wood, own);
        if (base.pig) for (let e = 0; e < 4; e++) vc[v4 + e] = mix(base.pig[e], vc[v4 + e], own);
      }
      vm[v4] = fx; vm[v4 + 1] = sx; vm[v4 + 2] = sz; vm[v4 + 3] = g;
      vb[v4] = ribs; vb[v4 + 1] = bark; vb[v4 + 2] = jd; vb[v4 + 3] = WELD.open;
    }
  }

  // A little earth drawn up round every stem where it leaves the soil, so it stands in it instead of on it.
  function earth(foot, i) {
    const R = foot.r * (foot.roots ? 1.25 : 1), seg = clamp(Math.round(7 + R * 420), 8, 22);
    const rise = Math.min(.0045, .0016 + R * .16), wide = .0035 + R * .55, b = V.n, g = nodes[i].gi || 0;
    moreVerts(4 * (seg + 1)); const { pos, nor, s: vs, c: vc, m: vm, b: vb } = V;
    for (let k = 0; k < 4; k++) for (let q = 0; q <= seg; q++) {
      const a = (q % seg) / seg * TAU, n1 = noise(foot.seed + q % seg * 1.7);
      const n2 = noise(foot.seed * 1.3 + q % seg * 3.1 + k), f = k / 3, d = R * .9 + (wide * (.6 + .8 * n1)) * f;
      let X = foot.x + Math.cos(a) * d, Z = foot.z + Math.sin(a) * d;
      const far = Math.hypot(X, Z);
      if (far > inWall) { X *= inWall / far; Z *= inWall / far; }
      const h = rise * (.45 + 1.1 * n1) * (1 - f) ** 1.5 * (1 + .25 * f) - .0022 * f * f + .0012 * (n2 - .5);
      const v = V.n++, v3 = v * 3, v4 = v * 4, l = 1 / len3(rise * 1.2, wide, 0);
      pos[v3] = X;
      pos[v3 + 1] = soilY(pot, len3(X, 0, Z)) + h;
      pos[v3 + 2] = Z;
      nor[v3] = Math.cos(a) * rise * 1.2 * l;
      nor[v3 + 1] = wide * l;
      nor[v3 + 2] = Math.sin(a) * rise * 1.2 * l;
      vs[v4] = q / seg;
      vs[v4 + 1] = 0;
      vs[v4 + 2] = 6;
      vs[v4 + 3] = R;
      vc[v4] = vc[v4 + 1] = vc[v4 + 2] = vc[v4 + 3] = 0;
      vm[v4] = vm[v4 + 1] = vm[v4 + 2] = 0;
      vm[v4 + 3] = g;
      vb[v4] = n1; vb[v4 + 1] = f; vb[v4 + 2] = FAR; vb[v4 + 3] = .45 + .55 * f;
    }
    join(b, 4, seg);
  }

  // Surface roots: each leaves the foot, crawls outward and goes under.
  function growRoots(i, foot) {
    const r0 = foot.r, wood = Math.max(foot.wood, .9); L.g = nodes[i].gi || 0;
    const trunk = { x: foot.x, y: foot.y, z: foot.z, ax: 0, ay: 1, az: 0, r: r0 * 1.12, rb: r0 * .5, wood,
        root: true, drop: r0 };
    // roots that meet the wall of the pot follow it, they never come out through it
    for (let k = 0; k < foot.roots; k++) {
      const a = rootAngle(foot, k), big = .7 + .55 * noise(foot.seed + k * 7);
      const reach = Math.min(foot.limit * 1.6, r0 * (2.3 + 1.2 * noise(foot.seed + k * 3 + 5))) * (.75 + .35 * big);
      const bow = (noise(foot.seed + k * 5 + 2) - .5) * 1.3;
      L.n = 0; const steps = 9, pad = pot && pot.look && pot.look.top === 'moss' ? .011 : .001;
      for (let s = 0; s <= steps; s++) {
        // it leaves the trunk high and steep, bends outward, and sinks into the soil as it thins
        const f = s / steps, d = r0 * .08 + (reach - r0 * .08) * f ** .9;
        const b = a + bow * f * f + .20 * Math.sin(f * 6 + k * 2 + foot.seed) * f;
        const rr = r0 * big * (.50 * (1 - f) ** .9 + .07) * mix(.25, 1, smooth(0, .38, f));
        let X = foot.x + Math.cos(b) * d, Z = foot.z + Math.sin(b) * d;
        const far = Math.hypot(X, Z), most = Math.max(.02, inWall - rr * 1.1);
        if (far > most * .7) { const c = softMin(far, most) / far; X *= c; Z *= c; }
        const soil = pot ? soilY(pot, Math.hypot(X, Z)) : foot.y, q = Math.max(0, 1 - d / (r0 * 2.1));
        const lift = r0 * 1.25 * q ** 1.7;
        put(X + foot.lean[0] * lift, soil + pad * (1 - f) + lift - rr * mix(.35, 1.25, smooth(.35, 1, f)), Z
            + foot.lean[1] * lift, rr, wood, i, nodes[i].path || 0);
      }
      soften(); sweep(trunk, null, { flower: false });
    }
  }
}

// How much fuller a stem is at a distance d (in radii, + above) from a joint. Old wood hardly swells.
const swell = (d, wood) => (d < 0 ? .15 * Math.exp(-d * d * .9) : .15 * Math.exp(-d * d * 3.2)) * (1 - .72 * wood);

// Where a branch leaves its stem the two skins run into each other: turns the normal in N3 toward the skin of the stem,
// darkens the crease, and says how much of the branch's own bark shows here. The bark of the old stem runs a little way
// up the new one, so the seam lies inside one colour.
function weldTo(base, weld, X, Y, Z) {
  const qx = X - base.x, qy = Y - base.y, qz = Z - base.z, t = qx * base.ax + qy * base.ay + qz * base.az;
  const rx = qx - base.ax * t, ry = qy - base.ay * t, rz = qz - base.az * t, d = len3(rx, ry, rz) / base.r;
  if (d >= 2.4) return;                                                     // well clear of the stem
  if (weld > 0) {
    const ax = N3[0], ay = N3[1], az = N3[2], l = 1 / len3(ax, ay, az), u = 1 / (d * base.r + 1e-9);
    const m = (base.root ? .92 * smooth(2.1, 1.1, d) : .8 * smooth(1.75, 1.0, d)) * weld;
    const turned = 1 - (ax * rx + ay * ry + az * rz) * l * u, cr = (d - 1.04) / .22;
    N3[0] = ax * l * (1 - m) + rx * u * m;
    N3[1] = ay * l * (1 - m) + ry * u * m;
    N3[2] = az * l * (1 - m) + rz * u * m;
    if (!base.root) WELD.open *= 1 - .5 * Math.exp(-cr * cr) * smooth(.08, .6, turned);
  }
  if (!base.root) WELD.own = smooth(1.04, 1.04 + clamp(1.5 * base.rb / base.r, .15, .9), d);
}

// Fine hairs on green skin, one thin triangle each, spread evenly by area. The shader gives them their length and
// width,
// and leaves them out when a pixel is larger than they are.
const MAX_HAIRS = 9000;
function hairs(much) {
  const { pos, nor, s } = V, idx = I.a, tris = I.n / 3; let area = 0; const size = new Float32Array(tris);
  for (let t = 0; t < tris; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    if (s[a * 4 + 2] > .4 || s[a * 4 + 3] < .0008 || s[a * 4 + 3] > .011) continue;
    const A = a * 3, B = b * 3, C = c * 3, ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1];
    const uz = pos[B + 2] - pos[A + 2], vx = pos[C] - pos[A], vy = pos[C + 1] - pos[A + 1];
    const vz = pos[C + 2] - pos[A + 2];
    area += size[t] = .5 * len3(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  // a few hairs far apart look like dust
  const full = area * 7e5 * mix(.35, 1, much), want = Math.min(MAX_HAIRS, full); if (want < full * .08) return;
  const each = want / (area || 1); let due = 0;
  moreVerts(Math.ceil(want) * 3 + 3); moreIndex(Math.ceil(want) * 3 + 3);
  for (let t = 0; t < tris; t++) {
    if (!size[t]) continue; due += size[t] * each;
    while (due >= 1) {
      due--;
      hair(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2], noise(t * 1.31 + due * 7), noise(t * 2.17 + due * 13 + 5),
          noise(t * 3.71 + due * 3 + 9), much);
    }
  }
}
function hair(a, b, c, f, g, h, much) {
  if (f + g > 1) { f = 1 - f; g = 1 - g; }
  const e = 1 - f - g, base = V.n, long = (.0009 + .0016 * h * h) * mix(.7, 1.2, much);
  for (let q = 0; q < 3; q++) {
    const v = V.n++;
    for (const [key, w] of FIELDS) {
      const A = V[key];
      for (let k = 0; k < w; k++) A[v * w + k] = A[a * w + k] * e + A[b * w + k] * f + A[c * w + k] * g;
    }
    // no two point the same way
    V.nor[v * 3] += (h - .5) * .9; V.nor[v * 3 + 1] += (f - .4) * .8; V.nor[v * 3 + 2] += (g - .4) * .9;
    V.s[v * 4] = q === 2 ? 0 : q * 2 - 1; V.s[v * 4 + 2] = 8; V.b[v * 4] = q === 2 ? 1 : 0; V.b[v * 4 + 1] = long;
    I.a[I.n++] = base + q;
  }
}

/**
 * Sets the foot of every leaf into the finished stem, so the open end of its stalk is never seen beside or in front of it.
 * organs, floats: the organ rows of build.js (64 numbers each, x y z first). live: the organs in the same order.
 * nodes: the grower's. stem: what stemMesh gave back.
 */
export function seatLeaf(organs, k, o, nodes, stem) {
  const s = stem.stood, j = jointOf(o) * 4, R = s[j + 3]; if (o.kind || !(R > 0) || nodes[j / 4].fr) return;
  const x = organs[k] - s[j], y = organs[k + 1] - s[j + 1], z = organs[k + 2] - s[j + 2], far = len3(x, y, z), most = R * (o.stalk > .03 ? .45 : .80); if (far <= most) return;
  const f = most / far; organs[k] = s[j] + x * f; organs[k + 1] = s[j + 1] + y * f; organs[k + 2] = s[j + 2] + z * f;
}

// places of rings between two joints when there are at least seven: close together where the stem swells
const spread7 = (c, cuts, e, len) => c === 0 ? 0 : c === 1 ? e * .42 : c === 2 ? e * 1.05 : c === 3 ? e * 2.4
    : c === cuts - 1 ? len - e * .55 : c === cuts - 2 ? len - e * 1.35 : c === cuts - 3 ? len - e * 2.8 : e * 2.4
    + (len - e * 5.2) * (c - 3) / (cuts - 6);
const softMin = (a, m) => a < m * .7 ? a : m * (.7 + .3 * (1 - Math.exp(-(a / m - .7) / .3)));
const rootAngle = (foot, k) => foot.seed + k / foot.roots * TAU + (noise(foot.seed + k) - .5) * .7;
const LOBE = [0, 0];
// how far the foot spreads toward its roots at an angle, and how fast that changes around it
function rootLobe(foot, a) {
  let h = 0, d = 0;
  for (let k = 0; k < foot.roots; k++) {
    let q = (a - rootAngle(foot, k)) % TAU; if (q > Math.PI) q -= TAU; if (q < -Math.PI) q += TAU;
    const e = Math.exp(-q * q * 7); h += e; d -= 14 * q * e;
  }
  LOBE[0] = .92 * h; LOBE[1] = .92 * d; return LOBE;
}

// triangles between rings that lie one after another
function join(first, ringN, seg) {
  moreIndex((ringN - 1) * seg * 6); const a = I.a, w = seg + 1; let k = I.n;
  for (let i = 0; i < ringN - 1; i++)
    for (let q = 0, o = first + i * w; q < seg; q++, o++) {
      const u = o + w;
      a[k++] = o;
      a[k++] = o + 1;
      a[k++] = u + 1;
      a[k++] = o;
      a[k++] = u + 1;
      a[k++] = u;
    }
  I.n = k;
}

// One walk over the organs: the largest leaf that stands or stood at each joint, and which leaves have left
// something behind.
function readOrgans(organs, nodes, day) {
  const N = nodes.length, feet = new Float32Array(N); if (!organs) return { leafOf: null, gone: null, stalked: 0, feet };
  const leafOf = new Int32Array(N).fill(-1), best = new Float32Array(N), gone = []; let stalked = 0;
  for (let i = 0; i < organs.length; i++) {
    const o = organs[i], k = jointOf(o); if (k === undefined || k < 0 || k >= N || o.born > day) continue;
    const a = o.len * o.wid; if (a > best[k]) { best[k] = a; leafOf[k] = i; }
    if (o.kind && o.fate < 1.3 && o.place < .3 && o.died > day) {                    // how wide the ring is that the outer petals stand on
      const n = nodes[k], e = clamp((day - o.born) / Math.max(1, o.days), 0, 1);
      const far = len3(spot(o, 0) - n.x, spot(o, 1) - n.y, spot(o, 2) - n.z) * (.4 + .6 * e * e * (3 - 2 * e));
      if (far > feet[k]) feet[k] = far;
    }
    if (o.died > day && o.stalk > .03 && !o.kind) stalked++;
    if (o.died <= day && o.wid >= .006 && !((o.fate || 0) > .5)) gone.push(i);
  }
  return { leafOf, gone, stalked, feet };
}

// ---------------------------------------------------------------- where living leaves join
// The skin of the stem draws up a little round the foot of every stalk, or the stalk would look like a pipe pushed
// into it.
// Left out on plants with very many leaves: those are small in the picture.
// Which way a leaf leaves its stem at this age, before the joint is turned: gl/leaf.js bends it by the same rule.
function stalkWay(o, day) {
  const slow = Math.max(o.days || 1, .01), age = day - o.born, shut = (1 - clamp(age / slow, 0, 1)) ** 1.55;
  const closed = o.closed || 0;
  const sag = (o.sag || 0) * (1 - Math.exp(-Math.max(0, age - slow * .35) / (slow * .9)));
  const h = Math.min(closed * shut, 1.35) - sag - .32 * shut * .45 * Math.min(1, closed * 1.4), C = Math.cos(h);
  const S = Math.sin(h);
  const [x, y, z, w] = o.q;
  return [2 * (x * y - w * z) * C + 2 * (x * z + w * y) * S, (1 - 2 * (x * x + z * z)) * C
      + 2 * (y * z - w * x) * S, 2 * (y * z + w * x) * C + (1 - 2 * (x * x + y * y)) * S];
}
const MAX_BASES = 600, BASE_SEG = 11;
// From the skin of the stem up the stalk, all in half widths of the stalk: how wide the ring is, how high it
// stands,
// how much it belongs to the stalk rather than to the skin, how far its face looks up the stalk, how open it lies.
const BASE = [
  { wide: 2.35, high: 0, own: 0, face: 0, open: 1 },
  { wide: 1.65, high: .20, own: .30, face: .9, open: .94 },
  { wide: 1.28, high: .62, own: .80, face: .55, open: .90 },
  { wide: 1.12, high: 1.25, own: 1, face: .20, open: .96 },
  { wide: 1.05, high: 1.90, own: 1, face: .10, open: 1 },
  { wide: .90, high: 2.05, own: 1, face: .8, open: .8 },
];
function leafBases(nodes, pose, day, organs, stood, detail) {
  if (!pose.Q) return;
  for (const o of organs) {
    if (o.kind || !(o.stalk > .03) || o.born > day || o.died <= day) continue;
    const k = jointOf(o), n = nodes[k];
    if (!pose.on[k] || n.fr || !(stood[k * 4 + 3] > .001) || n.parent < 0) continue;
    const grown = smooth(0, 1, (day - o.born) / Math.max(1, o.days || 1));
    const half = Math.min(o.wid * .3, o.len * .006 + o.wid * .032) * grown;      // as gl/leaf.js draws the stalk
    if (half < .0004) continue;
    const way = stalkExit(o, k, nodes, pose, day, stood[k * 4 + 3]);
    if (way) leafBase(k, n, half, way, pose, stood, detail < 1 ? 7 : BASE_SEG);
  }
}

// Where the stalk of a leaf comes out of the skin. u: along the stem, d: out to that place, e: across, g: along the
// stalk,
// up: how far along the stem from the joint. Null when it never comes out near its joint.
const EXIT = { ux: 0, uy: 0, uz: 0, dx: 0, dy: 0, dz: 0, ex: 0, ey: 0, ez: 0, gx: 0, gy: 0, gz: 0, up: 0 };
function stalkExit(o, k, nodes, { P, Q }, day, R) {
  const n = nodes[k], a = k * 3, p = n.parent * 3, q = k * 9, w = EXIT;
  w.ux = P[a] - P[p]; w.uy = P[a + 1] - P[p + 1]; w.uz = P[a + 2] - P[p + 2];
  let l = len3(w.ux, w.uy, w.uz);
  if (l < 1e-6) { w.ux = 0; w.uy = 1; w.uz = 0; } else { w.ux /= l; w.uy /= l; w.uz /= l; }
  const { ux, uy, uz } = w, turn = (i, x, y, z) => Q[q + i * 3] * x + Q[q + i * 3 + 1] * y + Q[q + i * 3 + 2] * z;
  // the foot, where seatLeaf puts it, and the way the stalk goes from there
  const lx = spot(o, 0) - n.x, ly = spot(o, 1) - n.y, lz = spot(o, 2) - n.z, [vx, vy, vz] = stalkWay(o, day);
  let fx = turn(0, lx, ly, lz), fy = turn(1, lx, ly, lz), fz = turn(2, lx, ly, lz);
  l = len3(fx, fy, fz) || 1;
  const deep = Math.min(l, R * .45) / l; fx *= deep; fy *= deep; fz *= deep;
  const gx = w.gx = turn(0, vx, vy, vz), gy = w.gy = turn(1, vx, vy, vz), gz = w.gz = turn(2, vx, vy, vz);
  // a line and a cylinder, both seen along the stem
  const fu = fx * ux + fy * uy + fz * uz, gu = gx * ux + gy * uy + gz * uz;
  const ax = fx - ux * fu, ay = fy - uy * fu, az = fz - uz * fu, bx = gx - ux * gu, by = gy - uy * gu;
  const bz = gz - uz * gu;
  const A = bx * bx + by * by + bz * bz, B = ax * bx + ay * by + az * bz, C = ax * ax + ay * ay + az * az - R * R;
  const D = B * B - A * C;
  if (A < .02 || D <= 0) return null;
  const t = (Math.sqrt(D) - B) / A; w.up = fu + gu * t;
  if (Math.abs(w.up) > R * 3) return null;
  const dx = ax + bx * t, dy = ay + by * t, dz = az + bz * t; l = 1 / len3(dx, dy, dz);
  w.dx = dx * l; w.dy = dy * l; w.dz = dz * l;
  w.ex = uy * w.dz - uz * w.dy; w.ey = uz * w.dx - ux * w.dz; w.ez = ux * w.dy - uy * w.dx;
  return w;
}

function leafBase(k, n, half, w, { flex, side }, stood, seg) {
  const rows = BASE.length; moreVerts(rows * (seg + 1)); moreIndex((rows - 1) * seg * 6);
  const { pos, nor, s, c, m, b } = V, first = V.n, T = ringTable(seg), g = n.pig || [.5, .1, .1, 0], k4 = k * 4;
  const R = stood[k4 + 3];
  const { ux, uy, uz, dx, dy, dz, ex, ey, ez, gx, gy, gz } = w;
  // two directions across the stalk, the second one up along the stem
  const eg = ex * gx + ey * gy + ez * gz; let ax = ex - gx * eg, ay = ey - gy * eg, az = ez - gz * eg;
  const l = 1 / (len3(ax, ay, az) || 1); ax *= l; ay *= l; az *= l;
  let bx = gy * az - gz * ay, by = gz * ax - gx * az, bz = gx * ay - gy * ax;
  if (bx * ux + by * uy + bz * uz < 0) { bx = -bx; by = -by; bz = -bz; }
  const X0 = stood[k4], Y0 = stood[k4 + 1], Z0 = stood[k4 + 2];
  const px = X0 + dx * R + ux * w.up, py = Y0 + dy * R + uy * w.up, pz = Z0 + dz * R + uz * w.up;
  for (const ring of BASE) for (let q = 0; q <= seg; q++) {
    const wide = half * ring.wide, high = half * ring.high, own = ring.own, ce = T.c[1][q], su = T.s[1][q];
    // once as a patch lying on the skin, once as a ring round the stalk, and the two mixed
    const ang = Math.min(1.2, wide / R) * ce, ca = Math.cos(ang), sa = Math.sin(ang), up = w.up + wide * 1.2 * su;
    // the stem is fullest at the joint, so the skin falls away from there on both sides
    const out = R * ((own ? 1 : .97) - .13 * (1 - Math.exp(-1.5 * (up / R) ** 2))) + high;
    const rx = dx * ca + ex * sa, ry = dy * ca + ey * sa, rz = dz * ca + ez * sa;
    const ox = ax * ce + bx * su, oy = ay * ce + by * su, oz = az * ce + bz * su;
    const v = V.n++, v3 = v * 3, v4 = v * 4;
    pos[v3] = mix(X0 + rx * out + ux * up, px + gx * high + ox * wide, own);
    pos[v3 + 1] = mix(Y0 + ry * out + uy * up, py + gy * high + oy * wide, own);
    pos[v3 + 2] = mix(Z0 + rz * out + uz * up, pz + gz * high + oz * wide, own);
    const f = ring.face, nx = mix(rx, ox + gx * f, own), ny = mix(ry, oy + gy * f, own);
    const nz = mix(rz, oz + gz * f, own), d = 1 / (len3(nx, ny, nz) || 1);
    nor[v3] = nx * d; nor[v3 + 1] = ny * d; nor[v3 + 2] = nz * d;
    s[v4] = .2; s[v4 + 1] = n.path || 0; s[v4 + 2] = n.wood || 0; s[v4 + 3] = R;
    // stalks are paler than stems
    c[v4] = g[0] * (1 - .2 * own); c[v4 + 1] = g[1]; c[v4 + 2] = g[2]; c[v4 + 3] = g[3];
    m[v4] = flex ? flex[k] : 0;
    m[v4 + 1] = side ? side[k * 2] : 0;
    m[v4 + 2] = side ? side[k * 2 + 1] : 0;
    m[v4 + 3] = n.gi || 0;
    b[v4] = 0; b[v4 + 1] = 0; b[v4 + 2] = 1.3; b[v4 + 3] = ring.open;
  }
  join(first, rows, seg);
}

// ---------------------------------------------------------------- what fallen leaves leave behind
// On crowded stems a dry base stays for months and overlaps the one above. On long stems only a scar is left.
function leftovers(nodes, pose, day, organs, gone, stood, detail) {
  let husks = 0, scars = 0; const rank = new Int32Array(nodes.length); for (let i = 0; i < rank.length; i++) if (nodes[i].parent >= 0) rank[i] = rank[nodes[i].parent] + 1;
  for (let j = gone.length - 1; j >= 0 && (husks < MAX_HUSK || scars < MAX_SCAR); j--) {
    const i = gone[j], o = organs[i], k = jointOf(o), n = nodes[k], R = pose.r[k];
    if (!pose.on[k] || R < .0022 || n.parent < 0 || n.fr || n.wood >= .8) continue;       // old bark has shed them
    const at = seatOf(o, k, nodes, pose, stood); if (!at) continue;
    const wood = n.wood || 0, age = day - o.died, crowded = at.gap < R * 1.3, stalked = o.stalk > .07;
    at.seed = i; at.age = age;
    if (crowded && !stalked) {
      const hold = o.wid * (.2 + .3 * (o.base || 0)) / at.R, half = clamp(hold, .5, 1.3), high = Math.min(o.len * .2, R * 1.1 + .003, half * at.R * 1.4);
      if (husks >= MAX_HUSK || age > 160 || wood > .5 || hold < .45 || half * high < 3 * at.gap) continue;              // a stem that grows long, thick or woody sheds them
      // three lie over each other at most, the rest have weathered away. An odd step, so a stem with two rows keeps both
      if (rank[k] % (2 * Math.floor(half * high / (28 * at.gap + 1e-5)) + 1)) continue;
      husk(at, half, high, detail < 1 ? 5 : R > .02 ? 12 : 8); husks++;
    } else if (scars < MAX_SCAR) {
      scar(at, clamp(o.wid * .16, R * .32, R * .85), detail < 1 ? 4 : 6, detail < 1 ? 4 : 5);
      scars++;
    }
  }
}

// Where a leaf sat: x y z and R the middle and radius of the skin there, u along the stem, d out to the leaf, e across.
function seatOf(o, k, nodes, { P, r, flex, side }, stood) {
  const n = nodes[k], a = k * 3, b = n.parent * 3;
  let ux = P[a] - P[b], uy = P[a + 1] - P[b + 1], uz = P[a + 2] - P[b + 2];
  const gap = len3(ux, uy, uz);
  if (gap < 1e-6) { ux = 0; uy = 1; uz = 0; } else { ux /= gap; uy /= gap; uz /= gap; }
  let dx = spot(o, 0) - n.x, dy = spot(o, 1) - n.y, dz = spot(o, 2) - n.z;
  const t = dx * ux + dy * uy + dz * uz; dx -= ux * t; dy -= uy * t; dz -= uz * t;
  const l = len3(dx, dy, dz); if (l < 1e-6) return null;
  dx /= l; dy /= l; dz /= l;
  // the nearest joint the skin was laid over
  let q = k; for (let i = 0; i < 12 && !(stood[q * 4 + 3] > 0) && nodes[q].parent >= 0; i++) q = nodes[q].parent;
  const has = stood[q * 4 + 3] > 0, near = e => P[a + e] + (has ? stood[q * 4 + e] - P[q * 3 + e] : 0);
  return {
    x: near(0), y: near(1), z: near(2), R: has ? Math.min(r[k], stood[q * 4 + 3]) : r[k], gap, seed: 0, age: 0,
    ux, uy, uz, dx, dy, dz, ex: uy * dz - uz * dy, ey: uz * dx - ux * dz, ez: ux * dy - uy * dx,
    path: n.path || 0, wood: n.wood || 0, r: r[k], pig: n.pig || [.5, .1, .1, 0],
    move: [flex ? flex[k] : 0, side ? side[k * 2] : 0, side ? side[k * 2 + 1] : 0, n.gi || 0],
  };
}

// The dry base of a leaf: a low broad scale of paper that still clasps the stem (W: how far to each side, in radians) and wears shorter with time. Below it lies flat on the skin.
// All of them lean out by the same angle, so they lie over each other like tiles and never cut through one another. Only their soft tips part.
function husk(at, W, H, cells) {
  const q = noise(at.seed * 3.1), h = H * (1 - .5 * smooth(20, 160, at.age) - .16 * q), curl = .04 + .22 * noise(at.seed * 1.7) ** 2, R = at.R;
  patch(at, cells, cells - 2, 2, (u, v, O) => {
    const a = (u - .5) * 2; v = 1 - (1 - v) ** 1.5;                             // rows crowd at the tip, where it turns round
    const up = h * Math.max(0, v - .2) * 1.25, tip = smooth(.5, 1, v);          // it begins with a small step, the thickness of the leaf
    O.around = W * a * Math.max(.03, (1 - v ** 2.4) ** .7) + .10 * W * (q - .5) * v * v;
    O.out = R * mix(.93, 1.035 - .015 * a * a, smooth(0, .2, v)) + .15 * up + h * curl * tip * tip; O.up = up - .10 * h; O.open = .35 + .65 * v; O.v = v;
  });
}
// A narrow shield lying across the stem, its lower lip a little proud. Its border sinks under the skin, so no edge shows.
function scar(at, W, cols, rows) {
  const h = W * .40, R = at.R;
  patch(at, cols, rows, 4, (u, v, O) => {
    const p = (u - .5) * 2, b = (v - .5) * 2, inside = Math.max(0, 1 - p * p * p * p) * Math.max(0, 1 - b * b * b * b);
    O.around = p * W / R; O.out = R * (.95 + .10 * Math.sqrt(inside)); O.open = 1;
    O.up = h * (b * Math.sqrt(1 - .75 * p * p) - .55 * p * p);
  });
  layFlat(at, V.n - (cols + 1) * (rows + 1), V.n);
}

// A small grid of skin bent round the stem. shape(u, v, O) says how far around, out and up each corner lies.
function patch(at, cols, rows, code, shape) {
  const w = cols + 1, first = V.n, O = { around: 0, out: 0, up: 0, open: 1, v: -1 };
  moreVerts(w * (rows + 1)); moreIndex(cols * rows * 6);
  const { pos, s, c, m, b } = V, { pig, move } = at, random = noise(at.seed);
  for (let j = 0; j <= rows; j++) for (let q = 0; q <= cols; q++) {
    const u = q / cols, v = j / rows, n = V.n++, n3 = n * 3, n4 = n * 4; shape(u, v, O);
    const ca = Math.cos(O.around), sa = Math.sin(O.around);
    pos[n3] = at.x + (at.dx * ca + at.ex * sa) * O.out + at.ux * O.up;
    pos[n3 + 1] = at.y + (at.dy * ca + at.ey * sa) * O.out + at.uy * O.up;
    pos[n3 + 2] = at.z + (at.dz * ca + at.ez * sa) * O.out + at.uz * O.up;
    s[n4] = u; s[n4 + 1] = at.path; s[n4 + 2] = code + at.wood; s[n4 + 3] = at.r;
    for (let e = 0; e < 4; e++) { c[n4 + e] = pig[e]; m[n4 + e] = move[e]; }
    b[n4] = random; b[n4 + 1] = O.v < 0 ? v : O.v; b[n4 + 2] = at.age; b[n4 + 3] = O.open;
  }
  patchNormals(first, cols, rows);
  for (let j = 0; j < rows; j++) for (let q = 0; q < cols; q++) {
    const o = first + j * w + q;
    for (const v of [o, o + 1, o + w + 1, o, o + w + 1, o + w]) I.a[I.n++] = v;
  }
}
function patchNormals(first, cols, rows) {
  const { pos, nor } = V, at = (q, j) => (first + clamp(j, 0, rows) * (cols + 1) + clamp(q, 0, cols)) * 3;
  for (let j = 0; j <= rows; j++) for (let q = 0; q <= cols; q++) {
    const A = at(q + 1, j), B = at(q - 1, j), C = at(q, j + 1), D = at(q, j - 1), n = at(q, j);
    const ax = pos[A] - pos[B], ay = pos[A + 1] - pos[B + 1], az = pos[A + 2] - pos[B + 2];
    const bx = pos[C] - pos[D], by = pos[C + 1] - pos[D + 1], bz = pos[C + 2] - pos[D + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = 1 / (len3(nx, ny, nz) || 1);
    nor[n] = nx * l; nor[n + 1] = ny * l; nor[n + 2] = nz * l;
  }
}
// A scar is lit mostly like the skin under it, so it does not look like a pebble stuck on.
function layFlat(at, from, to) {
  const { pos, nor } = V, { ux, uy, uz } = at;
  for (let n = from * 3; n < to * 3; n += 3) {
    const X = pos[n] - at.x, Y = pos[n + 1] - at.y, Z = pos[n + 2] - at.z, up = X * ux + Y * uy + Z * uz;
    const sx = X - ux * up, sy = Y - uy * up, sz = Z - uz * up, m = .72 / (len3(sx, sy, sz) || 1);
    const gx = nor[n] * .28 + sx * m, gy = nor[n + 1] * .28 + sy * m, gz = nor[n + 2] * .28 + sz * m;
    const l = 1 / (len3(gx, gy, gz) || 1);
    nor[n] = gx * l; nor[n + 1] = gy * l; nor[n + 2] = gz * l;
  }
}
