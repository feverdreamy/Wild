// What is painted on each kind of pot, and with what pen. The motifs are in potart.js; here they are put together, one kind after the other.
//   paint(dress) -> { p, q, v, w, idx } or null when nothing is painted
import { clamp, mix, smooth, plane } from './pot.js';
import { Ink, Room, borders, scroll, branch, sprig, leafStrip, petalStrip, rim, flowerOf, flowerParts, drawFlower, curve, places } from './potart.js';

const TAU = Math.PI * 2;

/** The end of a brush: quickly to its full width, slowly out of it. */
const brush = (w, a = .10, z = .5, least = .10) => b => w * mix(least, 1, smooth(0, a, b)) * mix(least, 1, smooth(1, 1 - z, b));

/** As many throws of the dice as the petal would have taken with a face: what is painted after it stays as it was */
const skip = (rnd, n) => { while (n-- > 0) rnd(); };
/** A petal seen from its edge is one stroke that swells and ends in a point: two outlines so close together would be a hairpin. Its line and how wide it is along it, or null for a petal with a face */
function edgeOn(p, least) { const a = p.rows[0][2], b = p.rows[p.rows.length - 1][2], max = Math.max(...p.hw); return p.thin && max < .055 * Math.hypot(b[0] - a[0], b[1] - a[1]) ? [p.rows.map(r => r[2]), brush(Math.max(max, least), .30, .60, .18)] : null; }

// ---------------------------------------------------------------- cobalt on porcelain
/** z: size of the strokes. F: its flower */
function cobaltPen(ink, z, rnd, F, white) {
  const W = .00105 * z, pat = F?.pat || {}, wob = (n = 1) => mix(1 - .22 * n, 1 + .22 * n, rnd()), wash = (d, x = {}) => ({ v: [d * wob(.5), 0, 0], op: 0, r: rnd(), ...x }), clear = { v: [0, 0, 0], op: 1 };
  // a line over a line is only a little darker: the second stroke takes most of the first with it
  const wet = (d, x = {}) => wash(d, { op: .62, ...x }), P1 = rnd() * 9;
  const pen = {
    lineW: 0,
    stem(p, a, b, i = {}) {
      const w = W * 1.25, k = rnd() * 9; if (i.stalk) { ink.stroke(p, t => w * mix(.35, .62, smooth(0, .5, t)), white ? clear : wet(1.5)); return; } if (white) { ink.stroke(p, t => w * 1.5 * mix(a, b, t), clear); ink.stroke(p, t => w * .35 * mix(a, b, t), wet(.5)); return; }
      ink.stroke(p, i.loop ? t => w * (1.05 + .22 * Math.sin(t * 38 + k) * Math.sin(t * 91 + k * 2)) : t => w * mix(a, b, t) * (1.12 - .30 * smooth(.02, .3, t) + .16 * Math.sin(t * 17 + k)) * (i.coil ? 1 - .7 * smooth(.55, 1, t) : 1), wet(i.wood ? 1.05 : 1.35, { pool: .18, op: i.wood ? .5 : .75 })); if (i.wood && i.d < 2) ink.stroke(p.map(([X, Y], n) => [X, Y + w * a * .42]), t => w * .34 * mix(a, b, t), wet(.9));
    },
    leaf(l, i) {
      const max = l.src.l.reduce((s, x) => Math.max(s, x), 0), thin = max < W * 2.4; ink.sheet(leafStrip(ink, l, 0, W * .9), clear);
      if (thin) { ink.sheet(leafStrip(ink, l, 0, W * .2), wash(1.25, { grad: -.18, pool: .25 })); return; }
      const deep = white ? .30 : i.small ? .85 : .74, line = Math.min(W * (l.small ? .8 : 1), max * .20); ink.sheet(leafStrip(ink, l, 1, -W * .2), wash(deep * .55, { grad: -.40, pool: .65 })); ink.sheet(leafStrip(ink, l, -1, -W * .2), wash(deep * 1.10, { grad: -.32, pool: .5 }));
      for (const e of l.edge) ink.stroke(e, brush(line * wob(.5), .06, .30, .35), wet(1.65, { pool: .15, soft: line * 1.5 }));
      if (l.small) { ink.stroke(l.mid.slice(0, -2), brush(line * .6, .05, .7), wet(1.1)); return; }
      ink.stroke(l.mid.slice(0, -1), brush(line * .85, .04, .8), wet(1.5));
      const n = clamp(Math.round(l.len / (.0105 * z)), 3, 7), par = l.src.par; for (let k = 1; k <= n; k++) for (const s of [1, -1]) { const t0 = mix(.06, .80, (k - .5) / n), p = []; for (let j = 0; j <= 5; j++) { const q = j / 5; p.push(l.at(t0 + q * mix(.17, .10, t0), s * q * .84)); } ink.stroke(p, brush(line * .46, .05, .8), wet(.95)); }
    },
    petal(p, i) {
      const slim = edgeOn(p, W * .75); if (slim) { ink.stroke(slim[0], b => slim[1](b) + W * .7, clear); ink.stroke(...slim, wash(1.2, { pool: .3 })); skip(rnd, rim(p).length * 3); return; }
      const bud = i.bud, max = Math.max(...p.hw), line = Math.min(W * .8, max * (F.many ? .16 : .20)), deep = p.sepal ? .85 : .24 + .30 * p.q + (p.front ? 0 : .24) + .25 * clamp(pat.base || 0) + (bud ? .15 : 0) - (white && !p.sepal ? .14 : 0); ink.sheet(petalStrip(ink, p, line * .8), clear);
      ink.sheet(petalStrip(ink, p, -line * .2), wash(deep, { grad: pat.tip > .4 || pat.edge > .5 ? .55 : -.85, pool: p.sepal ? .4 : .5 + .8 * clamp(pat.edge || 0) }));
      for (const q of rim(p)) ink.stroke(q, brush(line * wob(.4), .05, .10, .45), wet(1.55, { pool: .15, soft: line * 1.5 }));
      if (p.sepal || p.thin || max < .0030) return; const n = max < .006 ? 1 : 3 + Math.round(2 * clamp(pat.vein || 0)); for (let k = 0; k < n; k++) { const u = n === 1 ? 0 : mix(-.62, .62, k / (n - 1)), q = [], end = mix(.50, .82, rnd()) - Math.abs(u) * .15; for (let j = 0; j <= 5; j++) { const t = mix(.08, end, j / 5); q.push(p.at(t, u * mix(.45, 1, t))); } ink.stroke(q, brush(line * .5, .05, .8), wet(.95)); }
      if (pat.spots > .4) for (let k = 0; k < 5; k++) ink.dot(...p.at(mix(.3, .8, rnd()), mix(-.6, .6, rnd())), W * .7 * wob(), wet(1.3));
    },
    thread(p, w) { ink.stroke(p, brush(W * (white ? .6 : .42) * w, .05, .3, .5), white ? clear : wet(1.4)); }, dot(X, Y, r, p) { ink.dot(X, Y, Math.max(r, W * .7), white && !p.disc ? clear : wet(p.disc ? 1.1 : 1.8, { pool: .3 })); },
    disc(X, Y, r, s, R, i) { ink.dot(X, Y, r * 1.05, clear, s); ink.dot(X, Y, r, wash(i?.calyx ? 1.1 : .75, { pool: .9 }), s); },
    tendril(p) { ink.stroke(p, brush(W * (white ? 1.1 : .85), .05, .7, .25), white ? clear : wet(1.3)); ink.dot(...p[p.length - 1], W * 1.2, white ? clear : wet(1.3)); },
    // borders
    bar: () => ({ v: [1.45, 0, 0], op: 1 }), hair(p) { ink.stroke(p, brush(W * .55, .05, .2, .5), wet(1.15)); }, pip(X, Y, r) { ink.dot(X, Y, r * wob(.4), wash(1.4, { pool: .3 })); },
    wave(p, h) { ink.stroke(p, brush(h * .085, .10, .55, .10), wash(.75, { pool: .5 })); ink.stroke(p, brush(W * 1.1, .04, .4, .3), wet(1.5)); },
    panel(l, back) {
      const s = l.up; ink.sheet(leafStrip(ink, l, 0, W * .6), clear); if (back) { ink.sheet(leafStrip(ink, l, 0, -W), wash(.55, { grad: -.3, pool: .5 })); for (const e of l.edge) ink.stroke(e, W * .7, wet(1.3)); return; }
      ink.sheet(leafStrip(ink, l, 0, -l.w * .15), wash(.62, { grad: .45, pool: .9 })); for (const e of l.edge) ink.stroke(e, brush(W * 1.05, .02, .06, .5), wet(1.65)); const inner = [1, -1].map(q => l.rows.filter((r, i) => i && r.l > l.w * .085).map(r => [r.mid[0] + (r.l - l.w * .085) * q * ink.wide(r.mid[1]), r.mid[1]]));
      for (const e of inner) ink.stroke(e, W * .45, wet(1.1)); const y = l.y + s * l.h * .30, r = l.w * .15, P = []; for (let k = 0; k <= 22; k++) { const t = k / 22, a = -1.6 + t * 8.2, q = r * (1 - t * .78); P.push([l.X + Math.cos(a) * q * ink.wide(y), y + s * Math.sin(a) * q]); } ink.stroke(P, brush(W * .8, .1, .4), wet(1.5)); ink.dot(l.X, y + s * l.h * .26, W * 1.2, wet(1.5));
    },
    cloud(c, line) { if (!line) { ink.patch(c.ring, c.T, clear); ink.patch(c.ring, c.T, wash(.44, { grad: .55 })); ink.patch(c.core, c.t, wash(.85, { grad: -.35 })); return; } c.lines.forEach((p, i) => ink.stroke(p, i < 2 ? b => W * mix(1.0, .55, smooth(.4, 1, b)) : W * .95, wash(1.6, { op: 1, pool: .15 }))); ink.stroke(c.post.slice(1), W * .95, { v: [1.6, 0, 0], op: 1, pool: .15, r: .5 }); ink.stroke(c.edge, W * .5, wet(1.2)); for (const [X, Y] of c.curls) ink.dot(X, Y, W * 1.25, wet(1.5)); },
    line(Y, w, d = 1.35) { ink.ring(Y, t => w * (1 + .13 * Math.sin(t * 6.2831853 * 9 + Y * 900 + P1) + .08 * Math.sin(t * 6.2831853 * 23 + P1)), wash(d)); },
    band(y0, y1, d) { ink.ring((y0 + y1) / 2, (y1 - y0) / 2, { v: [d, 0, 0], op: 1, pool: .5 }); },
  };
  return pen;
}
/** A flat patch inside an outline, laid from its middle. */
function fan(ink, p, c, o) { p = [...p, p[0]]; const rows = p.map((q, i) => { const k = ink.wide(q[1]), x = (q[0] - c[0]) / k, y = q[1] - c[1], l = Math.hypot(x, y) || 1; return { at: [[c[0], c[1], 0], [q[0] + x / l * .0018 * k, q[1] + y / l * .0018, l + .0018]], hw: l, b: i / (p.length - 1) }; }); ink.sheet(rows, o); }

/** Shares the wall between a field and its borders. Small pots get few. Heights in metres up the wall. */
function layout(d, rnd, want) {
  const S = d.S, low = d.belly, top = d.neck, h = top - low, z = clamp(h / .22, .72, 1.45);
  const under = h > .10 ? h * want.under : 0, over = h > .10 ? h * want.over : h * .10; return { S, low, top, h, z, a: low + under, b: top - over, under, over };
}

/** The first place over `low` where the wall stands upright, at most `most` of the way up to top: a picture is painted there, not where the wall already turns under */
const upright = (d, low, top, most) => { const L = d.line, end = mix(low, top, most); for (let i = 0; i < L.n; i++) { const Y = i / (L.n - 1) * d.S; if (Y > low && L.at[i * 4 + 3] > .90) return Math.min(Y, end); } return end; };
/** Where the lowest petals start: a little way under the belly, but on a goblet nothing hangs down over the stem */
const under = (d, at, k) => at.low - (d.knop ? 0 : Math.min((at.low - d.footTop) * k, .022));

// ---------------------------------------------------------------- gold leaf and gold powder. v: how much gold, which of the two golds, loose powder
/** bare: petals are only drawn in line, as on porcelain. Else they are laid in gold as well, as in lacquer. */
function goldPen(ink, z, rnd, F, o) {
  const W = o.line * z, H = o.high, gold = (a, tone, x = {}) => ({ v: [a, tone, 0], op: 1, h: H, dome: .5, r: rnd(), ...x }), cut = { v: [0, 0, 0], op: 1, h: 0 }, many = F?.many;
  return {
    lineW: W * .9,
    stem(p, a, b, i = {}) { const k = rnd() * 9; ink.stroke(p, i.stalk ? t => W * mix(.5, .8, t) : t => W * (i.wood ? 1.35 : 1.15) * mix(a, b, t) * (1.06 + .14 * Math.sin(t * 23 + k)) * (i.coil ? 1 - .65 * smooth(.5, 1, t) : 1), gold(1, i.wood ? .12 : .25, { h: H * (i.wood ? 1.6 : 1.2), dome: .8 })); },
    leaf(l, i) {
      const max = l.src.l.reduce((s, x) => Math.max(s, x), 0), thin = max < W * 2.2, t = (i.k || 0) % 3 === 1 ? .55 : 0; ink.sheet(leafStrip(ink, l, 0, W * .5), cut); if (thin) { ink.sheet(leafStrip(ink, l, 0, W * .15), gold(1, t)); return; }
      const fade = o.bare ? 0 : -.55; ink.sheet(leafStrip(ink, l, 1, 0), gold(o.bare ? 1 : .80, t, { grad: fade })); ink.sheet(leafStrip(ink, l, -1, 0), gold(1, t + .35, { grad: fade * .35 }));
      const w = Math.min(W * .34, max * .09); if (o.bare) { ink.stroke(l.mid.slice(0, -1), brush(w * 1.5, .02, .8), cut); } else { for (const e of l.edge) ink.stroke(e, brush(w * 1.3, .05, .2, .5), gold(1, 0, { h: H * 1.7, soft: W })); ink.stroke(l.mid, brush(w * 1.6, .02, .8), gold(1, 0, { h: H * 1.9 })); }
      if (l.small && l.len < .03) return; const n = clamp(Math.round(l.len / (.0095 * z)), 3, 8), par = l.src.par; for (let k = 1; k <= n; k++) for (const s of [1, -1]) { const t0 = mix(.05, .82, (k - .5) / n), p = []; for (let j = 0; j <= 4; j++) { const q = j / 4; p.push(l.at(t0 + q * mix(.17, .10, t0), s * q * .86)); } ink.stroke(p, brush(w, .05, .7), o.bare ? cut : gold(1, 0, { h: H * 1.6 })); }
    },
    petal(p, i) {
      const slim = edgeOn(p, W * .8); if (slim) { ink.stroke(slim[0], b => slim[1](b) + W * .55, cut); ink.stroke(...slim, gold(1, .2, { h: H * 1.4, dome: .8 })); skip(rnd, rim(p).length - (o.bare && !p.sepal ? 1 : 0)); return; }
      const max = Math.max(...p.hw), w = Math.min(W * .62, max * .17); ink.sheet(petalStrip(ink, p, w * 1.2), cut);
      if (o.bare && !p.sepal) ink.sheet(petalStrip(ink, p, 0), { v: [0, 0, 0], op: 1, s: (p.front ? .46 : .62) + .20 * p.q, grad: -.70 });
      if (!o.bare || p.sepal) ink.sheet(petalStrip(ink, p, -w * .5), gold(p.sepal ? 1 : mix(.92, .5, p.front ? .3 : 1), p.sepal ? .5 : .75 - .5 * p.q, { grad: o.bare ? 0 : .75, pool: .3 }));
      for (const q of rim(p)) ink.stroke(q, brush(w, .05, .10, .5), gold(1, .1, { h: H * 1.5, soft: w * 1.5 })); if (p.thin || max < .0028) return;
      const n = max < .006 ? 1 : many ? 2 : 5; for (let k = 0; k < n; k++) { const u = n === 1 ? 0 : mix(-.7, .7, k / (n - 1)), q = [], end = mix(.42, .72, rnd()) - Math.abs(u) * .12; for (let j = 0; j <= 4; j++) { const t = mix(.06, end, j / 4); q.push(p.at(t, u * mix(.45, 1, t))); } ink.stroke(q, brush(w * .55, .03, .85), gold(1, .1)); }
    },
    thread(p, w) { ink.stroke(p, brush(W * .42 * w, .05, .3, .6), gold(1, 0, { h: H * 1.8 })); }, dot(X, Y, r) { ink.dot(X, Y, Math.max(r, W * .7), gold(1, 0, { h: H * 2.4, dome: 1 })); }, disc(X, Y, r, s) { ink.dot(X, Y, r * 1.1, cut, s); ink.dot(X, Y, r, gold(1, .5, { h: H * 2, dome: 1 }), s); },
    tendril(p) { ink.stroke(p, brush(W * .75, .05, .7, .3), gold(1, .1)); ink.dot(...p[p.length - 1], W * 1.15, gold(1, .1, { h: H * 2, dome: 1 })); },
    bar: () => gold(1, 0), hair(p) { ink.stroke(p, W * .42, gold(1, .1)); }, pip(X, Y, r) { ink.dot(X, Y, r, gold(1, 0, { h: H * 2.5, dome: 1 })); },
    wave(p, h) { ink.stroke(p, brush(h * .055, .10, .55, .10), gold(1, 0)); },
    panel(l, back) { ink.sheet(leafStrip(ink, l, 0, 0), cut); for (const e of l.edge) ink.stroke(e, W * (back ? .4 : .7), gold(1, back ? .5 : 0)); if (back) return; const n = 5; for (let k = 0; k < n; k++) { const u = (k - 2) / 2.6; ink.stroke([l.at_(.05, u * .6), l.at_(.4, u), l.at_(.70 - Math.abs(u) * .2, u * .9)], brush(W * .45, .02, .8), gold(1, .2)); } },
    line(Y, w) { ink.ring(Y, w, gold(1, 0)); }, band(y0, y1, tone = 0) { ink.ring((y0 + y1) / 2, (y1 - y0) / 2, gold(1, tone, { dome: .08 })); },
  };
}

// ---------------------------------------------------------------- white clay in relief, and cuts in the clay. v[0]: how much of the applied clay is there
function reliefPen(ink, z, rnd, F, o) {
  const W = o.line * z, H = o.high, up = (h, x = {}) => ({ v: [1, 0, 0], op: 1, h: H * h, dome: .75, r: rnd(), ...x }), groove = (h, x = {}) => ({ v: [0, 0, 0], op: 0, h: -H * h, dome: 1, ...x }), many = F?.many;
  const round_ = (strip, h, x) => ink.sheet(strip, up(h, { dome: .62, ...x }));
  return {
    lineW: W * .8,
    stem(p, a, b, i = {}) { const k = rnd() * 9; ink.stroke(p, i.stalk ? t => W * mix(.55, .85, t) : t => W * (i.wood ? 1.5 : 1.1) * mix(a, b, t) * (1.05 + .10 * Math.sin(t * 19 + k)) * (i.coil ? 1 - .6 * smooth(.5, 1, t) : 1), up(i.wood ? .95 : .7, { dome: 1 })); },
    leaf(l) {
      const max = l.src.l.reduce((s, x) => Math.max(s, x), 0), thin = max < W * 2; if (o.around) ink.sheet(leafStrip(ink, l, 0, W * 3), { v: [0, 0, 0], op: 0, h: -H * o.around, pool: -W * 3 });
      if (thin) { round_(leafStrip(ink, l, 0, W * .2), .85, { dome: 1 }); return; } round_(leafStrip(ink, l, 0, 0), .95); const w = Math.min(W * .55, max * .13);
      ink.stroke(l.mid.slice(0, -1), brush(w * 1.2, .02, .8), groove(.52)); if (l.small && l.len < .024) return;
      const n = clamp(Math.round(l.len / (.0100 * z)), 3, 7), par = l.src.par; for (let k = 1; k <= n; k++) for (const s of [1, -1]) { const t0 = mix(.05, .80, (k - .5) / n), p = []; for (let j = 0; j <= 4; j++) { const q = j / 4; p.push(l.at(t0 + q * mix(.17, .10, t0), s * mix(.06, .94, q))); } ink.stroke(p, brush(w * .72, .05, .7), groove(.30)); }
    },
    petal(p) {
      const max = Math.max(...p.hw), w = Math.min(W * .5, max * .2); if (o.around) ink.sheet(petalStrip(ink, p, W * 1.7), { v: [0, 0, 0], op: .35, h: -H * o.around * .75, pool: -W * 1.7 });
      round_(petalStrip(ink, p, 0), (p.sepal ? .55 : .72 + .40 * p.q) * (many ? .92 + .16 * rnd() : 1), { dome: .72, grad: 0 }); if (p.thin || max < .0026) return;
      const n = max < .0055 || many ? 1 : 3; for (let k = 0; k < n; k++) { const u = n === 1 ? 0 : mix(-.5, .5, k / (n - 1)), q = [], end = mix(.55, .8, rnd()); for (let j = 0; j <= 4; j++) { const t = mix(.05, end, j / 4); q.push(p.at(t, u * mix(.5, 1, t))); } ink.stroke(q, brush(w * .8, .03, .8), groove(.24)); }
    },
    thread(p, w) { ink.stroke(p, brush(W * .45 * w, .05, .3, .6), up(1.15, { dome: 1 })); }, dot(X, Y, r) { ink.dot(X, Y, Math.max(r, W * .65), up(1.35, { dome: 1 })); }, disc(X, Y, r, s) { ink.dot(X, Y, r, up(1.05, { dome: 1 }), s); },
    tendril(p) { ink.stroke(p, brush(W * .75, .05, .7, .35), up(.6, { dome: 1 })); ink.dot(...p[p.length - 1], W * 1.2, up(.8, { dome: 1 })); },
    bar: () => up(.75), hair(p) { ink.stroke(p, W * .5, up(.5, { dome: 1 })); }, pip(X, Y, r) { ink.dot(X, Y, r, up(r > .009 ? .7 : 1, { dome: 1 })); if (r > .009) ink.dot(X, Y, r * .70, up(1.7, { dome: 1 })); }, wave(p, h) { ink.stroke(p, brush(h * .075, .10, .55, .10), up(.8, { dome: 1 })); },
    panel(l, back) {
      ink.sheet(leafStrip(ink, l, 0, W * .6), { v: [0, 0, 0], op: 1, h: o.around ? -H * o.around : 0 }); round_(leafStrip(ink, l, 0, -W * .5), back ? .55 : .9, { dome: .7 });
      for (const u of back ? [0] : [0, .45, -.45]) ink.stroke([l.at_(.03, u * .7), l.at_(.45, u), l.at_(.82 - Math.abs(u) * .25, u * .8)], brush(W * .8, .02, .8), groove(.45));
    },
    line(Y, w, h = .7) { ink.ring(Y, w, up(h, { dome: 1 })); }, slit(Y, w, h = .7) { ink.ring(Y, w, groove(h)); },
  };
}

// ---------------------------------------------------------------- enamel between wires. v: the colour itself, m: wire
function enamelPen(ink, z, rnd, F, c) {
  const W = .00080 * z, wire = { v: [.6, .4, .1], op: 1, h: .00055, m: 1, dome: .6 }, fill = (q, x = {}) => ({ v: q, op: 1, h: 0, m: 0, ...x }), between = (a, b, t) => a.map((x, i) => mix(x, b[i], t)), vary = q => q.map(x => x * mix(.88, 1.12, rnd()));
  const pen = {
    lineW: W,
    stem(p, a, b, i = {}) { const w = i.stalk ? W * .30 : W * 2.1 * mix(a, b, .5) * (i.wood ? 1.2 : 1); ink.stroke(p, w + W * .75, wire); if (!i.stalk) ink.stroke(p, w - W * .35, fill(i.wood ? c.wood : vary(c.leaf[1]))); },
    leaf(l) {
      const max = l.src.l.reduce((s, x) => Math.max(s, x), 0), thin = max < W * 3; ink.sheet(leafStrip(ink, l, 0, W), wire); const a = vary(c.leaf[0]), b = vary(c.leaf[1]); if (thin) { ink.sheet(leafStrip(ink, l, 0, -W * .8), fill(a)); return; }
      ink.sheet(leafStrip(ink, l, 1, -W), fill(a, { grad: -.30 })); ink.sheet(leafStrip(ink, l, -1, -W), fill(b, { grad: .25 })); ink.stroke(l.mid, brush(W, .01, .5, .5), wire);
      if (l.small) return; const n = clamp(Math.round(l.len / (.020 * z)), 2, 4), par = l.src.par; for (let k = 1; k <= n; k++) for (const s of [1, -1]) { const t0 = mix(.06, .72, (k - .5) / n), p = []; for (let j = 0; j <= 4; j++) { const q = j / 4; p.push(l.at(t0 + q * .16, s * q * .97)); } ink.stroke(p, W * .5, wire); }
    },
    petal(p, i) {
      const slim = edgeOn(p, W * 1.1); if (slim) { ink.stroke(...slim, wire); vary(c.pip); return; }
      const max = Math.max(...p.hw), w = Math.min(W * .8, max * .22), q = p.sepal ? c.leaf[0] : between(c.petal[p.front ? 0 : 1], c.petal[1], .7 * p.q); ink.sheet(petalStrip(ink, p, w), wire); ink.sheet(petalStrip(ink, p, -w), fill(vary(q), { grad: i.bud ? 0 : .28 }));
      // the inner half in the second colour, as the enameller lays wet powder beside wet powder
      if (!p.sepal && !p.thin && max > .004) { const s = petalStrip(ink, p, -w).slice(0, Math.ceil(p.rows.length * .55)), n = s.length; s.forEach((r, k) => { r.e = (n - 1 - k) / (n - 1); }); ink.sheet(s, { ...fill(c.petal[2]), op: .85 }, -1); const q_ = []; for (let j = 0; j <= 4; j++) q_.push(p.at(mix(.06, .62, j / 4), 0)); if (max > .006) ink.stroke(q_, W * .42, wire); }
    },
    thread(p, w) { ink.stroke(p, W * .5 * w, wire); }, dot(X, Y, r, p) { ink.dot(X, Y, Math.max(r, W * 1.2), wire); if (!p.disc && r > W * 1.4) ink.dot(X, Y, r - W * .8, fill(c.heart)); }, disc(X, Y, r, s, R, i) { ink.dot(X, Y, r + W, wire, s); ink.dot(X, Y, r - W * .6, fill(i?.calyx ? c.leaf[1] : c.heart), s); },
    tendril(p) { ink.stroke(p, W * .8, wire); }, bar: () => ({ ...wire }), hair(p) { ink.stroke(p, W * .6, wire); }, pip(X, Y, r) { ink.dot(X, Y, r + W, wire); ink.dot(X, Y, r - W * .3, fill(vary(c.pip))); }, wave(p, h) { ink.stroke(p, brush(h * .09, .1, .5, .15), wire); ink.stroke(p, brush(h * .09 - W * 1.4, .12, .5, .02), fill(c.pip)); },
    cloud(q, line) { if (!line) { ink.patch(q.ring, q.T, fill(c.pip, { grad: .22 })); ink.patch(q.core, q.t, fill(c.petal[2], { grad: -.12 })); return; } for (const p of [...q.lines, q.post]) ink.stroke(p, W * .85, wire); ink.stroke(q.edge, W * .6, wire); },
    panel(l, back) { ink.sheet(leafStrip(ink, l, 0, W), wire); ink.sheet(leafStrip(ink, l, 0, -W), fill(back ? c.panel[1] : c.panel[0], { grad: .25 })); if (back) return; ink.sheet(leafStrip(ink, l, 0, -l.w * .13), wire); ink.sheet(leafStrip(ink, l, 0, -l.w * .13 - W * 1.6), fill(c.panel[2], { grad: -.25 })); },
    line(Y, w) { ink.ring(Y, w, wire); }, band(y0, y1, q) { ink.ring((y0 + y1) / 2, (y1 - y0) / 2, fill(q)); }, wire, fill, W,
  };
  return pen;
}
/** Small clouds of wire, as every enameller sets them: they hold the glass while it melts. Two curls that belong together where there is room for that, else one. room: where the plant already is.
 *  A wire has two free ends or none, it never runs in under another cell, so only whole ones are set. */
const CLOUD = (() => { const half = []; for (let j = 0; j <= 20; j++) { const q = j / 20, a = -Math.PI / 2 + q * 9.2, r = .215 * (1 - .74 * q ** .85); half.push([.275 + Math.cos(a) * r, Math.sin(a) * r]); } return [...half.slice().reverse().map(([x, y]) => [-x * .92, y * .92]), [-.13, -.160], [0, -.125], [.13, -.170], ...half]; })();
const CURL = (() => { const p = [[-.40, .14], [-.28, .02], [-.12, -.10]]; for (let j = 0; j <= 18; j++) { const q = j / 18, a = -2.0 + q * 8.2, r = .20 * (1 - .74 * q ** .85); p.push([.14 + Math.cos(a) * r, .04 + Math.sin(a) * r]); } return p; })();
function clouds(ink, pen, room, y0, y1, rnd, s) {
  const lines = [], area = ink.C * (y1 - y0);
  for (const [shape, size, tries, ways] of [[CLOUD, 1, 16, [0, Math.PI, .4, -.4, 2.7, -2.7]], [CLOUD, .74, 22, [0, Math.PI, .6, -.6, 1.57, -1.57, 2.5, -2.5]], [CURL, .92, 16, null], [CURL, .66, 26, null]]) for (let i = 0, n = Math.min(6000, area / (s * s * size * size) * tries); i < n; i++) {
    const X = rnd() * ink.C, Y = mix(y0, y1, rnd()), z = s * size * mix(.92, 1.08, rnd()), a = ways ? ways[Math.floor(rnd() * ways.length)] + (rnd() - .5) * .3 : rnd() * TAU, h = rnd() < .5 ? 1 : -1; if (!room.open(X, Y)) continue; const c = Math.cos(a) * z, t = Math.sin(a) * z, P = shape.map(([x, y]) => { const v = Y + x * t + y * h * c; return [X + (x * c - y * h * t) * ink.wide(v), v]; });
    if (!P.every((p, k) => k % 2 || room.free([[p[0], p[1], .0028]]))) continue; for (const p of P) room.mark(p[0], p[1], z * .10); ink.stroke(P, pen.W * .55, pen.wire); lines.push(P);
  }
  return lines;
}

// ---------------------------------------------------------------- how a pot breaks
/**
 * From the place where it was hit a few cracks run out, nearly straight, each to the rim or the foot, two of them far round the pot. Between them the wall gives way once or twice more: a crack that forks off
 * at a sharp angle and finds its own way to the edge, or one that runs across from crack to crack and meets both squarely. So the pieces are large, as in any broken pot, and none is a petal or a loop.
 * What came out badly is thrown again. -> { X0, Y0, lines: [{ pts, depth, ends: 'edge' | 'crack' }], bad }
 */
export function broken(ink, rnd) {
  const { C, S } = ink, wrap = x => x - C * Math.round(x / C); let best = null;
  // a line from A to B that sets out in direction a and arrives in direction b, with the small swerves of a real crack: angular, larger over long ways
  const run = (A, a, B, b) => {
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]), h = l * .36, P = [], n = Math.max(4, Math.round(l / .004)), knots = [3, 7, 16, 34].map(q => { const m = Math.max(2, Math.round(l / .30 * q)); return Array.from({ length: m + 1 }, () => rnd() - .5); }), amp = Math.min(.020, l * .075);
    for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], q = j => k[0] * A[j] + k[1] * (A[j] + h * (j ? Math.sin(a) : Math.cos(a))) + k[2] * (B[j] - h * (j ? Math.sin(b) : Math.cos(b))) + k[3] * B[j]; P.push([q(0), q(1)]); }
    return P.map(([x, y], i) => { const p = P[Math.max(0, i - 1)], q = P[Math.min(n, i + 1)], w = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, t = i / n; let off = 0; knots.forEach((K, o) => { const z = t * (K.length - 1), j = Math.min(K.length - 2, Math.floor(z)); off += mix(K[j], K[j + 1], z - j) * amp / 2.0 ** o; }); off *= smooth(0, .12, t) * smooth(1, .88, t); return [x - (q[1] - p[1]) / w * off, y + (q[0] - p[0]) / w * off]; });
  };
  for (let guard = 0; guard < 40; guard++) {
    const X0 = C * (.25 + (rnd() < .5 ? -1 : 1) * mix(.015, .075, rnd())), Y0 = S * mix(.46, .70, rnd()), O = [X0, Y0], lines = [], two = [rnd() < .5, rnd() < .5], add = (pts, depth, ends) => lines.push({ pts, depth, ends }), out = (up, lean) => { const h = up ? S - Y0 : Y0, x = X0 + h * Math.tan(lean), a = up ? Math.PI / 2 - lean : lean - Math.PI / 2; return run(O, a + (rnd() - .5) * .5, [x, up ? S + .002 : -.002], a + (rnd() - .5) * .6); };
    if (!two[0] && !two[1]) two[rnd() < .5 ? 0 : 1] = true; const some = [];
    for (const up of [1, 0]) { const s = rnd() < .5 ? 1 : -1; if (two[up]) { some.push([up, s * mix(.25, .60, rnd())], [up, -s * mix(.35, .85, rnd())]); } else some.push([up, s * mix(.02, .45, rnd())]); }
    // the ones to the side leave nearly level and bend to an edge a third of the way round
    const sides = [1, -1].filter(() => rnd() < .88).map(s => ({ s, up: rnd() < .55 ? 1 : 0, far: C * mix(.13, .34, rnd()) })), way = new Map();
    for (const [up, lean] of some) { const p = out(up, lean); add(p, 0, 'edge'); way.set(lines.at(-1), { up, x: p.at(-1)[0] - X0 }); }
    for (const { s, up, far } of sides) { const a = s > 0 ? 0 : Math.PI, tip = up ? mix(.7, 1.25, rnd()) : -mix(.7, 1.25, rnd()); add(run(O, a + s * (rnd() - .5) * .7, [X0 + s * far, up ? S + .002 : -.002], s > 0 ? tip : Math.PI - tip), 0, 'edge'); way.set(lines.at(-1), { up, x: s * far, side: s }); }
    // the wall gives way again
    const first = lines.length, more = 1 + Math.floor(rnd() * 2.6); for (let m = 0; m < more; m++) {
      const l = lines[Math.floor(rnd() * first)], i = Math.floor(mix(.38, .72, rnd()) * (l.pts.length - 1)), P = l.pts[i], Q = l.pts[Math.min(l.pts.length - 1, i + 5)], a = Math.atan2(Q[1] - P[1], Q[0] - P[0]), w = way.get(l), s = rnd() < .5 ? 1 : -1;
      if (rnd() < .62) { const b = a + s * mix(.45, .80, rnd()), edge = Math.abs(Math.sin(b)) < .35 ? w.up : Math.sin(b) > 0 ? 1 : 0, y = edge ? S + .002 : -.002, x = P[0] + clamp((y - P[1]) / (Math.tan(b) || 1e-3), -.30, .30) * mix(.8, 1.1, rnd()); if (Math.sign(x - P[0]) !== Math.sign(Math.cos(b))) continue; add(run(P, b, [x, y], Math.atan2(y - P[1], x - P[0]) + (rnd() - .5) * .5), 1, 'edge'); }
      else { const b = a + s * mix(1.25, 1.75, rnd()), dir = [Math.cos(b), Math.sin(b)]; let to = null, near = 1e9; for (const o of lines) if (o !== l) for (let j = 8; j < o.pts.length - 4; j++) { const q = o.pts[j], x = q[0] - P[0], y = q[1] - P[1], r = Math.hypot(x, y); if (r < .05 || r > .34 || (x * dir[0] + y * dir[1]) / r < .86) continue; const k = o.pts[j + 2], t = Math.atan2(k[1] - q[1], k[0] - q[0]), square = Math.abs(Math.sin(t - Math.atan2(y, x))); if (square < .78) continue; if (r < near) { near = r; to = [q, t]; } }
        if (!to) continue; const c = Math.atan2(to[0][1] - P[1], to[0][0] - P[0]), n1 = to[1] + Math.PI / 2, n2 = to[1] - Math.PI / 2, b2 = Math.cos(n1 - c) > Math.cos(n2 - c) ? n1 : n2; add(run(P, b, to[0], b2), 1, 'crack'); }
    }
    const bad = faults(ink, lines, O); if (!best || bad < best.bad) best = { X0, Y0, lines, bad }; if (!bad) break;
  }
  return best;
}
/** How many things a break should not have: cracks that cross or run side by side, and splinters. */
export function faults(ink, lines, O) {
  const { C, S } = ink; let bad = 0; const cell = .004, nx = Math.round(C / cell), ny = Math.ceil(S / cell), a = new Int32Array(nx * ny), far = (p, q) => Math.hypot(p[0] - q[0] - C * Math.round((p[0] - q[0]) / C), p[1] - q[1]);
  for (let i = 0; i < lines.length; i++) for (let j = 0; j < i; j++) {
    const A = lines[i].pts, B = lines[j].pts, joints = [A[0], B[0], A.at(-1)].filter(p => [A, B].every(L => L.some(q => far(p, q) < .0065))); let worst = 0;
    for (let k = 0; k < A.length; k += 2) { const room = Math.min(...joints.map(p => far(A[k], p)), .06) * .36; if (room < .003) continue; for (let m = 0; m < B.length; m += 2) if (far(A[k], B[m]) < room) { worst = 1; break; } if (worst) break; } bad += worst;
  }
  for (const { pts } of lines) for (let k = 1; k < pts.length; k++) for (const t of [0, .34, .67]) { const x = mix(pts[k - 1][0], pts[k][0], t), y = mix(pts[k - 1][1], pts[k][1], t), j = Math.floor(y / cell); if (j < 0 || j >= ny) continue; const i = ((Math.floor(x / cell) % nx) + nx) % nx; a[j * nx + i] = -1; const n = ((Math.floor(x / cell + .5) % nx) + nx) % nx; a[j * nx + n] = -1; }
  // every piece, by its area
  let id = 0; const pieces = []; for (let s = 0; s < a.length; s++) { if (a[s]) continue; id++; let n = 0, close = 1e9; const todo = [s]; a[s] = id; while (todo.length) { const c = todo.pop(), i = c % nx, j = (c - i) / nx; n++; close = Math.min(close, far([(i + .5) * cell, (j + .5) * cell], O)); for (const [x, y] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (y < 0 || y >= ny) continue; const q = y * nx + (x + nx) % nx; if (!a[q]) { a[q] = id; todo.push(q); } } } pieces.push(n * cell * cell); if (n > 1 && n * cell * cell < Math.min(.0016, C * S * .006) && close > .02) bad++; }
  return bad + (pieces.filter(p => p > .002).length < 4 ? 1 : 0);
}
/** The gold in the cracks, and the lacquer under it. v: gold, the lacquer beside it. Blended by the larger. */
function mend(ink, rnd) {
  const { C, S } = ink, w0 = .0017 * clamp(S / .28, .75, 1.3), { X0, Y0, lines } = broken(ink, rnd), seam = { v: [0, 1, 0], op: 0 }, chip = mix(.0055, .0085, rnd());
  // gold is laid by hand, a little more here, a little less there, and it gathers where two seams meet
  for (const l of lines) { const n = l.pts.length * .004, K = Array.from({ length: Math.max(4, Math.round(n / .022)) + 1 }, () => rnd()), end = l.ends === 'crack' ? .55 : 0, w = w0 * (l.depth ? .80 : 1) * mix(.9, 1.1, rnd()), f = b => { const z = b * (K.length - 1), j = Math.min(K.length - 2, Math.floor(z)), t = smooth(0, 1, z - j); return w * (mix(.76, 1.28, mix(K[j], K[j + 1], t)) + .55 * Math.exp(-b * n / .006) + end * Math.exp(-(1 - b) * n / .006)); }; ink.stroke(l.pts, b => f(b) + .0006, { ...seam, soft: .0011 }); ink.stroke(l.pts, f, { v: [1, 0, 0], op: 0, h: .0011 * (w / .0018), dome: 1, soft: .0011 }); }
  // pieces that were never found: gold instead. Where it was hit, and sometimes a bite out of the rim
  const patch = (X, Y, r, half) => { const m = half ? 7 : 8, P = []; for (let i = 0; i <= m; i++) { const a = half ? Math.PI * (1 + i / m) : i / m * TAU, q = r * (half && (i === 0 || i === m) ? 1.15 : mix(.74, 1.14, rnd())); P.push([X + Math.cos(a) * q * ink.wide(Math.min(Y, S)) * (half ? 1.35 : 1), Y + Math.sin(a) * q]); } if (!half) P[m] = P[0].slice(); const Q = curve(P, 5), c = [X, Y - (half ? r * .1 : 0)]; ink.stroke(Q, .0009, seam); fan(ink, Q, c, { v: [1, 0, 0], op: 0, h: .0014, dome: .55 }); };
  patch(X0, Y0, chip); const e = lines.filter(l => l.ends === 'edge' && l.pts.at(-1)[1] > S); if (e.length && rnd() < .6) patch(e[Math.floor(rnd() * e.length)].pts.at(-1)[0], S * 1.001, mix(.013, .022, rnd()), 1);
}

// ---------------------------------------------------------------- drops and blows
/** A map of the wall with hills of about `size` metres, 0..1, that closes round the pot. */
function hills(C, seed, size) { const K = plane(seed >>> 0), one = (X, Y) => (K(X / size, Y / size) + .5 * K(X / size * 2 + 7, Y / size * 2) + .25 * K(X / size * 4, Y / size * 4 + 3)) / 1.75; return (X, Y) => { X = ((X % C) + C) % C; return mix(one(X, Y), one(X - C, Y), smooth(C * .75, C, X)); }; }
/** Oil spots. Iron boils up through the glaze and spreads until it comes to its neighbour, so drops do not lie over each other: they keep a thin black line between them, and only here and there two have run into one. */
function drops(ink, d, rnd) {
  const { C, S } = ink, sky = hills(C, d.seed, .16), crowd = (X, Y) => sky(X + turn, Y), large = hills(C, d.seed + 77, .11), most = d.look.drop, cs = most * 3.1, nx = Math.max(4, Math.floor(C / cs)), cx = C / nx, grid = new Map(), low = d.footTop * .62 + .007, top = S - .012, all = [];
  // the finest cloud looks at us, not quite from the middle
  let turn = 0, best = -1; const side = mix(.21, .29, rnd()); for (let i = 0; i < 40; i++) { const t = i / 40 * C; let n = 0; for (const x of [-.09, -.045, 0, .045, .09]) for (const y of [.25, .4, .55, .7, .85]) n += smooth(.44, .74, sky((side + x) * C + t, mix(low, top, y))); if (n > best) { best = n; turn = t; } }
  const near = (X, Y) => { const out = [], i = Math.floor(X / cx), j = Math.floor(Y / cs); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = grid.get((((i + a) % nx) + nx) % nx + (j + b) * nx); if (l) out.push(...l); } return out; }, put = q => { const k = ((Math.floor(q[0] / cx) % nx) + nx) % nx + Math.floor(q[1] / cs) * nx; (grid.get(k) || grid.set(k, []).get(k)).push(q); all.push(q); };
  const long = Y => 1 + .30 * smooth(.62, .10, Y / S), apart = (X, Y, q) => { const dx = X - q[0], w = ink.wide((Y + q[1]) / 2); return Math.hypot((dx - C * Math.round(dx / C)) / w, (Y - q[1]) / long(Y)); };
  // they lie as stars do: great ones in the heart of a cloud, hardly any of middle size, dust round them, and between the clouds black with a point here and there
  for (const [r0, r1, tries, heart] of [[.95, 1.40, 1.6, .62], [.50, .82, 1.1, .50], [.17, .34, 1.5, .30], [.06, .15, 2.6, .12]]) {
    const mean = (r0 + r1) / 2 * most; for (let i = 0, n = Math.min(26000, C * S / (mean * mean * 6) * tries); i < n; i++) {
      let X = rnd() * C, Y = mix(low, top, rnd()), r = most * mix(r0, r1, rnd()) * mix(.75, 1.1, smooth(.25, .75, large(X, Y))); const c = smooth(.44, .74, crowd(X, Y)); if (rnd() > (r1 < .2 ? mix(.05, 1, c) : smooth(heart, 1, c))) continue;
      // two that touch: this one is born at the side of another
      const l = near(X, Y); let mate = null; if (r1 > .2 && c > .4 && rnd() < .09 && l.length) { mate = l[Math.floor(rnd() * l.length)]; const a = rnd() * TAU, w = (r + mate[2]) * mix(.97, 1.0, rnd()); X = mate[0] + Math.cos(a) * w * ink.wide(mate[1]); Y = mate[1] + Math.sin(a) * w * long(Y); }
      r = Math.min(r, (Y - low) * .75, (top - Y) * .75); if (r < .0005) continue; const gap = mix(.0040, .0012, c) + r * .22; let ok = true; for (const q of mate ? near(X, Y) : l) if (q !== mate && apart(X, Y, q) < q[2] + r + gap) { ok = false; break; } if (ok) put([((X % C) + C) % C, Y, r]);
    }
  }
  for (const [X, Y, r] of all) ink.spot(X, Y, r, r + .0070, { v: [r / most * .7, 0, 0], op: 0 }, 2, long(Y) * mix(.96, 1.06, rnd()));
  return all;
}
/** Beaten metal: round after round of blows with the same round hammer, never quite in line and never quite as hard. */
function blows(ink, d, rnd) {
  const { C, S } = ink, R = d.look.dent, low = d.footTop + .002, top = d.neck - .002, rows = Math.max(3, Math.round((top - low) / (R * .92)));
  const one = (X, Y) => { const r = R * mix(.84, 1.24, rnd()), K = mix(1.55, 2.25, rnd()); ink.spot(X, Y, r, r * Math.sqrt(K), { op: 0, h: r * .105 * d.look.deep * mix(1, .6, smooth(.45, .95, Y / S)), dome: K }, 3, mix(.92, 1.12, rnd())); };
  for (let j = 0; j <= rows; j++) { const Y = mix(low, top, j / rows), n = Math.max(8, Math.round(C / ink.wide(Y) / (R * 1.0))), at = rnd(); for (let i = 0; i < n; i++) one((i + at + (rnd() - .5) * .62) * C / n, Y + (rnd() - .5) * R * .62); }
}

const pickOf = rnd => l => l[Math.floor(rnd() * l.length) % l.length];
/** Sprigs standing round the pot, each leaning its own way, with room between them. The first looks at us: that is where u = .25 */
function standing(ink, pen, y0, y1, g, rnd, o = {}) {
  const h = y1 - y0, n = Math.max(2, Math.round(ink.C / (h * (o.apart || 1.25)))), room = new Room(ink, y0, y1), at = ink.C * mix(.225, .29, rnd()); for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, z = h * mix(.66, .74, rnd()); sprig(ink, pen, at + (i + (rnd() - .5) * .16) * ink.C / n - s * h * .16, y0 + h * .07, z, Math.PI / 2 - s * .30, g, rnd, { bend: -s * mix(.35, .75, rnd()), room, R: h * (o.R || .17), ...o.sprig }); }
}

/** A spray that lies along a low wall: one open flower that looks at us, and to each side of it a stem of leaves with a smaller flower where it ends */
function spray(ink, pen, y0, y1, g, rnd) {
  const from = ink.p.length, h = y1 - y0, n = Math.max(2, Math.round(ink.C / (h * 5.4))), F = flowerOf(g), at = ink.C * mix(.24, .27, rnd()), Y = y0 + h * .50, R = h * .35;
  for (let i = 0; i < n; i++) { const X = at + i * ink.C / n, k = ink.wide(Y), up = rnd() < .5 ? 1 : -1, room = new Room(ink, y0 - h * .1, y1 - h * .06); for (let a = 0; a < TAU; a += .3) for (const q of [.3, .7, 1]) room.mark(X + Math.cos(a) * R * q * k, Y + Math.sin(a) * R * q, .002);
    for (const s of [1, -1]) sprig(ink, pen, X + s * R * .55 * k, Y - h * .10 * s * up, h * mix(1.05, 1.25, rnd()), s > 0 ? .10 : Math.PI - .10, g, rnd, { bend: s * up * mix(.45, .70, rnd()), room, R: h * .15, leaf: h * .40, buds: 0, within: [y0 - h * .1, y1] });
    if (F) drawFlower(ink, pen, X, Y, flowerParts(F, R, .25, rnd() * TAU, 1, rnd), R, { main: 1 }); }
  ink.spray = { from, to: ink.p.length, y0, y1 };                          // where the spray may be
}

const PAINT = {
  china(d, ink) {
    const rnd = d.R, style = d.look.style, g = d.genome, F = flowerOf(g), tray = d.shape.tray > .5, tree = style === 'branch' && F, white = style === 'reserve', at = layout(d, rnd, { under: tree ? .13 : .25, over: .15 }), { z } = at, pen = cobaltPen(ink, z, rnd, F, white), w = .0011 * z, pick = pickOf(rnd), gap = .0042 * z;
    // foot: two lines
    pen.line(d.footTop * .42, w * 1.2); pen.line(d.footTop * .42 + gap, w * .55); if (d.knop) { pen.line(d.knop - gap * .8, w * .8); pen.line(d.knop, w * 2.2); pen.line(d.knop + gap * .8, w * .8); pen.line(d.footTop * 1.9, w * .6); }
    // under the belly
    let y0 = at.a, y1 = at.b; const b0 = pick(['lappets', 'lappets', 'waves']); if (white) pen.band(y0 - gap * .7, y1 + gap * .8, 1.5);
    if (at.under) { pen.line(at.low - gap * .6, w); borders[b0](ink, pen, at.low, y0 - gap * 2.2, g, rnd); pen.line(y0 - gap * 1.6, w * .6); pen.line(y0 - gap * .7, w * 1.15); } else pen.line(y0 - gap, w);
    // under the rim
    if (at.over > .012) { const b = pick(tray ? ['fret', 'wreath', 'pearls'] : white ? ['fret', 'diaper', 'wreath'] : ['fret', 'clouds', 'diaper', 'wreath']), t0 = y1 + gap * 1.5, t1 = at.top - gap * 1.1, plain = white ? cobaltPen(ink, z, rnd, F) : pen; if (b === 'clouds') borders.clouds(ink, plain, t0 - gap * .4, t1 + gap * .7, g, rnd); else { pen.line(y1 + gap * .8, w * .6); borders[b](ink, plain, t0, t1, g, rnd); } pen.line(t1 + gap * .7, w * 1.1); }
    pen.line(d.S - d.shape.lip * .55, w * 1.5, 1.2); y0 += gap * .8; y1 -= gap * .3;
    if (tree) branch(ink, pen, y0, y1, g, rnd); else scroll(ink, pen, y0, y1, g, rnd);
  },

  gilded(d, ink) {
    const rnd = d.R, g = d.genome, F = flowerOf(g), tray = d.shape.tray > .5, at = layout(d, rnd, { under: .02, over: d.look.band ? .15 : .10 }), { z } = at, pen = goldPen(ink, z, rnd, F, { line: .00092, high: .00022, bare: 1 }), w = .0008 * z, gap = .0044 * z, S = d.S, lip = d.shape.lip, colour = (y0, y1) => ink.ring((y0 + y1) / 2, (y1 - y0) / 2, { v: [0, 0, 1], op: 1 });
    // foot, rim and hairlines
    pen.band(-.01, d.footTop * .34); pen.line(d.footTop * .34 + gap * .7, w * .6); if (d.knop) { pen.band(d.knop - gap * .55, d.knop + gap * .55); pen.line(d.knop - gap * 1.2, w * .5); pen.line(d.knop + gap * 1.2, w * .5); } pen.line(d.footTop * 1.02, w * 1.3);
    pen.band(S - lip * .80, S + .02); let top = at.top;
    if (d.look.band) { const y1 = S - lip * 1.55, y0 = at.b; colour(y0, y1); pen.line(y1, w * 1.1); pen.line(y0, w * 1.1); borders[pickOf(rnd)(tray ? ['pearls', 'wreath'] : ['wreath', 'wreath', 'pearls', 'fret'])](ink, pen, y0 + gap * 1.1, y1 - gap * 1.1, g, rnd); top = y0 - gap; }
    else { const y1 = S - lip * 1.7; pen.line(y1, w * .7); top = y1 - gap; if (rnd() < .6) { borders.pearls(ink, pen, y1 - gap * 2.4, y1 - gap * .8); top = y1 - gap * 3; } }
    const low = upright(d, at.low, top, d.form === 'dish' ? .5 : .35);
    if (tray || d.knop || d.form === 'dish') spray(ink, pen, low, top, g, rnd); else standing(ink, pen, mix(low, top, .04), top, g, rnd, { apart: 1.30, R: .185 });
  },

  lacquer(d, ink) {
    const rnd = d.R, g = d.genome, F = flowerOf(g), at = layout(d, rnd, { under: 0, over: 0 }), { z, h, top } = at, pen = goldPen(ink, z * 1.1, rnd, F, { line: .00100, high: .00042 }), S = d.S, lip = d.shape.lip, dish = d.form === 'dish', low = dish ? upright(d, at.low, top, .5) : d.footTop * 1.1, H = top - low, tree = (g.v.wood ?? 0) > .55, room = new Room(ink, low, top), X0 = d.C * mix(.22, .34, rnd());
    // now and then a moon stands behind it all, in the paler gold
    if (d.look.moon && h > .1) { const X = X0 + d.C * mix(-.13, -.07, rnd()), r = H * .24; ink.dot(X, low + H * .64, r, { v: [0, .9, .85], op: 1, grad: .45 }); }
    // powder that lies like mist
    for (let i = 0; i < 7; i++) { const X = rnd() * d.C, Y = low + H * mix(.0, .55, rnd()), l = d.C * mix(.06, .16, rnd()), p = []; for (let k = 0; k <= 8; k++) p.push([X + (k / 8 - .5) * l, Y + H * .02 * Math.sin(k * 1.3 + i)]); ink.stroke(p, t => H * mix(.03, .075, (i % 3) / 2) * Math.sin(Math.PI * clamp(t, .02, .98)) ** .6, { v: [0, .3, .5], op: 0 }); }
    if (tree) branch(ink, pen, low + H * .06, top - H * .04, g, rnd, { n: Math.max(1, Math.round(d.C / (H * 4.4))), R: H * (H < .12 ? .19 : .16) });
    else { const n = Math.max(2, Math.round(d.C / (H * (dish ? 2.8 : 2.1)))); for (let i = 0; i < n; i++) { const X = X0 + i * d.C / n, m = 3 + Math.floor(rnd() * 2); for (let k = 0; k < m; k++) { const s = k % 2 ? 1 : -1; sprig(ink, pen, X + (k - (m - 1) / 2) * H * .13 + (rnd() - .5) * H * .1, low + H * .01, H * [.86, .66, .50, .40][k] * mix(.94, 1.06, rnd()) * (dish ? 1.32 : 1), Math.PI / 2 - s * (dish ? mix(.45, .8, rnd()) : mix(.10, .35, rnd())), g, rnd, { bend: -s * mix(.5, 1.2, rnd()) * (dish ? .7 : 1), room, R: H * [.155, .12, .10, .09][k] * (dish ? 1.38 : 1), buds: k < 2 ? 1 : 0, ...dish && { within: [low - H * .1, top] } }); } } }
    pen.band(S - lip * .42, S + .02, .2); pen.line(d.footTop * .5, .0011 * z); if (d.knop) { pen.band(d.knop - .0030 * z, d.knop + .0030 * z, .2); for (const s of [-1, 1]) pen.line(d.knop + s * .0062 * z, .0006 * z); pen.line(d.footTop * 1.9, .0006 * z); }
  },

  cloisonne(d, ink) {
    const rnd = d.R, g = d.genome, F = flowerOf(g), c = d.look.enamel, tray = d.shape.tray > .5, at = layout(d, rnd, { under: .24, over: .15 }), { z } = at, pen = enamelPen(ink, z, rnd, F, c), S = d.S, lip = d.shape.lip, gap = .0050 * z, W = pen.W, gilt = (y0, y1) => ink.ring((y0 + y1) / 2, (y1 - y0) / 2, { ...pen.wire, h: .0004, dome: 0 });
    pen.band(-.02, S + .02, c.ground); let y0 = at.a, y1 = at.b;
    if (at.under) { pen.band(d.footTop, y0 - gap, c.under); borders.lappets(ink, pen, under(d, at, .5), y0 - gap * 1.5, g, rnd, { wide: .66 }); pen.line(y0 - gap, W * 1.7); } else y0 = at.low;
    if (at.over > .012) { pen.band(y1 + gap, S - lip * 1.5, c.over); const b = tray ? 'pearls' : pickOf(rnd)(['clouds', 'pearls', 'wreath', 'waves']); borders[b](ink, pen, y1 + gap * (b === 'clouds' ? 1.5 : 2), S - lip * 1.5 - (b === 'clouds' ? 0 : gap), g, rnd); pen.line(y1 + gap, W * 1.7); }
    // first the plant, then small clouds in what is left of the field
    const from = ink.idx.length, f0 = y0 + gap * .4, f1 = y1 - gap * .4; scroll(ink, pen, f0, f1, g, rnd); const room = new Room(ink, f0, f1, .0022); room.fill(ink, from); const to = ink.idx.length; ink.curls = { from, to, lines: clouds(ink, pen, room, f0, f1, rnd, clamp((y1 - y0) * .22, .019, .036)) };
    gilt(S - lip * 1.52, S + .02); gilt(-.02, d.footTop * .40); if (d.knop) { gilt(d.knop - gap * .8, d.knop + gap * .8); pen.line(d.knop - gap * 1.8, W); pen.line(d.knop + gap * 1.8, W); pen.line(d.footTop * 2.2, W); } pen.line(d.footTop * 1.0, W * 1.6); for (const y of [.62, .80]) pen.line(d.footTop * y, W * .5);
  },

  carved(d, ink) {
    const rnd = d.R, g = d.genome, F = flowerOf(g), at = layout(d, rnd, { under: 0, over: .06 }), { z, h } = at, pen = reliefPen(ink, z, rnd, F, { line: .0014, high: .0017, around: .55 }), w = .0012 * z, low = d.footTop * 1.02;
    pen.slit(d.S - d.shape.lip * 1.75, w * 1.3, .6);
    if (d.look.style === 'petals') {                                         // rows of lotus petals, each standing behind the one below it, cut last to first
      const n = Math.max(6, Math.round(d.C / clamp(h * .62, .055, .15))), rows = h < .12 ? 2 : 3, top = at.b, w1 = d.C / n, half = b => mix(.80, 1, smooth(0, .4, b)) * (b < .5 ? 1 : Math.max(0, 1 - ((b - .5) / .5) ** 2.2) ** .70) * .4925;
      for (let r = 0; r < rows; r++) {
        const y1 = mix(top, low + (top - low) * .52, r / Math.max(1, rows - 1)), H = y1 - low, steps = places(half, w1 / H, 64); for (let i = 0; i < n; i++) {
          const X = (i + (r % 2) * .5) * w1, R = steps.map(b => { const Y = low + b * H, hw = w1 / ink.wide(Y) * half(b); return { mid: [X, Y], l: hw, r: hw, nx: 1, ny: 0, b }; }), at_ = (b, u) => [X + w1 * half(b) * u, low + b * H], edge = [...steps.map(b => at_(b, -1)), ...steps.slice(0, -1).reverse().map(b => at_(b, 1))];
          ink.sheet(leafStrip(ink, { rows: R }, 0, 0), { v: [0, 0, 0], op: 1, h: 0 }); ink.stroke(edge, .0014, { v: [0, 0, 0], op: 1, h: -.0016 }); ink.sheet(leafStrip(ink, { rows: R }, 0, 0), { v: [0, 0, 1], op: 1, h: .0030, dome: .62 });
          for (const u of [0, .34, -.34, .66, -.66]) { const p = []; for (let j = 0; j <= 9; j++) p.push(at_(mix(.03, .92 - Math.abs(u) * .18, j / 9), u * .92)); ink.stroke(p, brush(u ? .0011 * z : .0016 * z, .01, .5), { v: [0, 0, 0], op: 0, h: u ? -.0006 : -.0009, dome: 1 }); }
        } }
    } else { const y0 = at.low + (d.knop ? .032 : .004); pen.slit(y0 - .006, w, .6); scroll(ink, pen, y0, at.b, g, rnd, { wide: 1.0 }); }
  },

  jasper(d, ink) {
    const rnd = d.R, g = d.genome, F = flowerOf(g), tray = d.shape.tray > .5, at = layout(d, rnd, { under: .17, over: .14 }), { z } = at, pen = reliefPen(ink, z, rnd, F, { line: .00135, high: .0024 }), w = .0016 * z, gap = .0050 * z, pick = pickOf(rnd);
    pen.line(d.footTop * .30, w * 1.1); let y0 = at.a, y1 = at.b;
    if (at.under > .012) { borders.lappets(ink, pen, under(d, at, .45), y0 - gap * 1.2, g, rnd, { wide: .56 }); pen.line(y0 - gap * .4, w * .9); } else y0 = at.low;
    if (at.over > .012) { borders[pick(tray ? ['pearls', 'wreath'] : ['wreath', 'wreath', 'pearls', 'fret'])](ink, pen, y1 + gap * 1.1, at.top - gap * .9, g, rnd); pen.line(y1 + gap * .2, w * .8); pen.line(at.top, w * .8); }
    if (tray || rnd() < .35) scroll(ink, pen, y0 + gap * .5, y1 - gap * .4, g, rnd); else standing(ink, pen, y0, y1, g, rnd, { apart: 1.05, R: .19 });
  },

  kintsugi(d, ink) { mend(ink, d.R); },
  brass(d, ink) { blows(ink, d, d.R); },
  night(d, ink) { drops(ink, d, d.R); },
};
export const painted = kind => kind in PAINT;
/** The brush after its work, or null. paint() is what goes to the card. */
export function painting(d) { const f = PAINT[d.kind]; if (!f) return null; const ink = new Ink(d); f(d, ink); return ink; }
export const paint = d => painting(d)?.arrays() ?? null;
