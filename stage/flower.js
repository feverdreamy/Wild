// One flower: a growing tip whose steps have shrunk to nothing, so its organs are laid in rings or a golden spiral, reading
// outward to inward as sepal, petal, thread, stamen, seed leaf. Every part is an ordinary organ record of kind 1.
import { clamp, mix, smooth } from './genes.js';
import { suit } from './marks.js';

const TAU = Math.PI * 2, GOLD = 2.399963229728653;
const BETA = .62;                                   // how far a petal still leans out when the bud is shut. Same number as in gl/petal.js
const BUD = 17;                                     // days from first swelling to open

const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const blend3 = (a, x, b, y) => [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1e-9; return [a[0] / l, a[1] / l, a[2] / l]; };

/** How many organs a flower of this form is made of. */
export const costOf = f => f.ns + f.np + f.spur.n + (f.nect || 0) + (f.st.n || 0) + (f.ca.n || 0) + f.disc.n + (f.co.n ? f.co.n * (f.co.dome ? 1 : 1.7) : 0) + (f.gyn ? 1 : 0);

/** Days a flower lasts once open. Long, because on this desk a plant day is a few hours. */
export const lifeOf = (f, R) => f.life * 1.55 * R.r(.85, 1.2);

/** Which way a flower on a stalk pointing along D wants to look: toward the light and the room, or down if it nods. */
export function faceDir(D, f, R, sun, keen = 1) {
  const out = norm([D[0] * 1.2 + sun[0] * .4 + R.n() * .4, 0, D[2] * 1.2 + .75 + R.n() * .25]);
  if (f.nod > .7) return norm([out[0] * .55, -1, out[2] * .55]);
  const bright = norm([sun[0] * .55 + R.n() * .3, .5 + R.n() * .15, .78]), w = clamp(f.face * keen), T = norm(blend3(D, 1 - w, bright, w));
  if (f.nod < .05) return T;
  const N = norm(blend3(T, 1 - f.nod, out, f.nod)); return norm([N[0], N[1] - f.nod * .35, N[2]]);
}

const EMPTY = { widest: .5, tip: 0, base: .5, stalk: 0, curl: 0, cup: 0, twist: 0, ruffle: 0, lobes: 0, lobeD: 0, teeth: 0, thick: 0, chl: 0, car: 0, ant: 0, bet: 0, acid: .3, trans: .5, gloss: .35, wax: 0, edge: 0, vein: 0, tipP: 0, baseP: 0, spots: 0, stripes: 0, sector: 0, hairs: 0, irid: 0, veins: 1, closed: 0, sag: 0 };

/**
 * Lay one flower.
 * put(Y, Z, off, organ) stores an organ whose length runs along Y and whose upper face is Z, `off` from the end of the stalk.
 * A is the axis of the flower, N any direction across it, R its radius, t0 the day the bud starts. Returns the day it falls.
 */
export function buildFlower(put, A, N, g, rand, t0, R, o = {}) {
  const f = g.f, p = g.p, v = g.v, U = norm(add(N, A, -dot(N, A))), V = cross(A, U);
  const X = g.x || {}, extra = p => ({ mk: X.pmark ? suit(X.pmark, p) : undefined, mark: X.pmark ? X.pamt : 0, turn: X.old ? X.old.t : undefined }), own = extra(g.p), has = own.mk || own.turn, heart = has && X.heart ? extra(X.heart.p) : own;
  const end = t0 + BUD + (o.life ?? lifeOf(f, rand)), hand = g.hand, spin = rand() * TAU, nearly = (lo, hi) => rand.r(lo, hi);
  // A flower with a lip has one petal unlike the others, always the lowest: a landing place, as in orchids. One of two colours may be split into a lower and an upper part. Both have to know where down is
  const lip = f.lip || 0, way = X.heart?.way, lowest = (Math.ceil(f.np / f.n) - 1) * f.n, az = !f.spiral && (lip || way === 'half') ? -(lowest / f.n % 2) * Math.PI / f.n : spin;
  const leafPig = [v.chl, v.car * .8, v.ant * .4 + v.stemAnt * .3, v.bet];
  // direction at angle a around the axis, leaning out by tilt
  const place = (a, tilt) => { const c = Math.cos(a), s = Math.sin(a), out = blend3(U, c, V, s), ct = Math.cos(tilt), st = Math.sin(tilt); return { out, Y: blend3(A, ct, out, st), Z: blend3(A, st, out, -ct) }; };
  const lay = (Y, Z, off, x) => {
    if (x.roll) { const X = cross(Y, Z); Z = blend3(Z, Math.cos(x.roll), X, Math.sin(x.roll)); }
    put(Y, Z, off, { ...EMPTY, acid: p.acid, rnd: rand(), ...x });
  };

  // ---- sepals: leaves on their way to being petals
  for (let i = 0; i < f.ns; i++) {
    const s = f.s, fate = f.sFate ?? .42, m = smooth(.15, .85, fate), at = place((i + .5) / f.ns * TAU + az, s.tilt);
    const pig = p.pig.map((c, k) => mix(leafPig[k] * (k === 0 ? 1.2 : .9), c, m)), showy = fate > .8;
    lay(at.Y, at.Z, add(blend3(at.out, R * f.rec * .75, A, -R * .015), A, 0), {
      len: R * s.L * nearly(.94, 1.05), wid: R * s.W, born: t0, days: BUD * (showy ? 1.25 : 1.42), died: end + (showy ? rand() * 4 : 5), widest: s.widest, tip: s.tip, base: s.base, curl: s.curl, cup: s.cup, ruffle: .05, thick: showy ? 0 : .1,
      chl: pig[0], car: pig[1], ant: pig[2], bet: pig[3], trans: mix(.4, f.tr, m), wax: .1, edge: p.pat.edge * m, vein: p.pat.vein * m, tipP: p.pat.tip * m, sector: -p.pat.under * m, hairs: .3, fate, veins: .6, closed: s.tilt - BETA * .95, sag: .15, roll: hand * .1, place: 0,
    });
  }

  // ---- petals, outermost first
  const steps = f.spiral ? Math.max(f.np - 1, 1) : Math.max(Math.round(f.np / f.n) - 1, 1), many = f.np > 14;
  for (let k = 0; k < f.np; k++) {
    const layer = f.spiral ? k : Math.floor(k / f.n), q0 = layer / steps, q = q0 ** f.tpow, S = {}; for (const n in f.o) S[n] = mix(f.o[n], f.i[n], q);
    if (f.spiral && many) {                                                                // the heart of a rose: a petal bends no further than the axis, and is no wider than the room there, so it wraps instead of cutting through
      const at = f.rec * (1 - .62 * q0) / S.L; S.curl = Math.min(S.curl, 1.7 * (S.tilt + at)); const away = Math.max(.02, S.L * (at + .5 * S.tilt - .125 * S.curl)); S.W = Math.min(S.W, 4.2 * away); S.cup = Math.max(S.cup, Math.min(2.1, .5 * S.W / away));
    }
    let a = az + (f.spiral ? k * GOLD * hand : (k % f.n) / f.n * TAU + (layer % 2) * Math.PI / f.n + .06 * rand.n() * (f.n > 5 ? .4 : 1)); const low = lip && k === lowest;
    if (low) Object.assign(S, f.lo); else if (lip) { a += .24 * lip * Math.sin(a); S.W *= f.np > f.n && !layer ? .82 : mix(1.12, .92, smooth(.5, .9, S.W)); S.curl *= .6; S.tilt += .085 * hand * (k % f.n - f.n / 2); }
    const tilt = S.tilt + rand.n() * .045, at = place(a, tilt);
    const c2 = X.heart && !f.twoTone && (way === 'lip' ? low : way === 'turn' ? (f.spiral || f.np === f.n ? k : layer) % 2 : way === 'half' ? Math.cos(a) > -.2 : q0 > .45) ? X.heart.p : null, p = c2 || g.p;                     // the inner petals may keep to another colour
    const fate = f.blur && k < f.blur ? Math.min(1, mix(.36, 1, (k + rand() * .8) / f.blur)) : 1, m = smooth(.15, .85, fate), depth = many ? q0 : q0 * .3;
    let pig = p.pig.map((c, i) => mix(leafPig[i], c, m)); const inner = f.twoTone && q > .5; if (inner) pig = [pig[0] * .5, pig[1] * .4, pig[2] * .35 + .05, pig[3] * .25];
    lay(at.Y, at.Z, blend3(at.out, R * f.rec * (1 - .62 * q0), A, R * (f.dome * q0 + .012 * (k % f.n) / f.n)), {
      len: R * S.L * nearly(.95, 1.05), wid: R * S.W, born: t0 + 1 + depth * 2, days: BUD * (1.18 + .55 * depth) + rand() * 1.2, died: end + rand() * 7 - (many ? 0 : 2),
      widest: S.widest, tip: mix(.7, S.tip, m), base: S.base, stalk: S.stalk, curl: S.curl + rand.n() * .06, cup: S.cup, twist: S.twist + rand.n() * .06, ruffle: S.ruffle, teeth: S.teeth, thick: S.thick + (1 - m) * .04,
      chl: pig[0], car: pig[1], ant: pig[2], bet: pig[3], acid: mix(v.acid, p.acid, m), trans: mix(.45, f.tr, m), gloss: .28, wax: .04, edge: p.pat.edge * m, vein: p.pat.vein * m, tipP: p.pat.tip * m, baseP: p.pat.base * m * (inner ? .3 : 1), spots: p.pat.spots * m, stripes: p.pat.stripes * m, sector: -p.pat.under,
      hairs: .1, fate, veins: f.veins, irid: v.irid * .5, closed: tilt - BETA * (1 - .62 * (f.np > 8 ? q0 : q0 * .25)), sag: f.nod > .6 ? 0 : f.np > 20 ? .1 : .24, roll: f.spiral ? rand.n() * .05 : hand * f.roll, place: .15 + .35 * q0, ...(has && fate > .8 ? c2 ? heart : own : null), ...(lip ? low ? { baseP: 1.1 } : { mark: own.mark * .3 } : null),
    });
    if (f.spur.n && f.spurOnPetals && k < f.spur.n) {                                  // the petal goes on behind the flower as a nectar tube
      const back = place(a, Math.PI - .42);
      lay(back.Y, blend3(back.Z, -1, A, 0), blend3(at.out, R * .1, A, R * .03), { len: R * f.spur.L, wid: R * f.spur.W, born: t0 + 2, days: BUD * 1.2, died: end + rand() * 5, widest: .06, tip: .75, base: 1, curl: -f.spur.curl, thick: 1, chl: .06, car: p.pig[1] * .7, ant: p.pig[2] * 1.1 + p.pat.tip * .3 + p.pat.vein * .4 + .04, bet: p.pig[3], gloss: .4, wax: .05, tipP: .5, fate: 1, closed: -.25, place: .3 });
    }
  }
  if (o.open) return end;                                                               // a stammering flower stops here and starts again inside

  // ---- threads: nectaries, corona, brush
  const thread = (at, off, x) => lay(at.Y, at.Z, off, { born: t0 + 4, days: BUD * 1.25, died: end - 1, widest: .3, tip: .35, base: .8, curl: .2, thick: 1, chl: .02, car: .02, trans: .7, fate: 1.55, closed: .8, sag: .1, place: .6, ...x });
  for (let i = 0; i < (f.nect || 0); i++) {
    const at = place(i / f.nect * TAU, 1.02);
    thread(at, blend3(at.out, R * .1, A, 0), { len: R * .17, wid: R * .06, chl: .75, car: .35, ant: p.pig[2] * .12, widest: .72, tip: -.6, base: .3, thick: .75, curl: .9, gloss: .6, fate: 1.4, closed: .5 });
  }
  if (f.co.n) corona(f.co);
  function corona(c) {
    const red = p.pig[2] + p.pig[3] + p.pat.vein * .4 + p.pat.base * .3, beet = p.pig[3] > .05;
    for (let j = 0; j < c.rings; j++) {
      const n = Math.round(c.n / (c.dome ? c.rings : 1) * (j === 0 || c.dome ? 1 : .55)), qj = c.rings > 1 ? j / (c.rings - 1) : 0;
      for (let i = 0; i < n; i++) {
        if (c.dome) {                                                                   // a brush of styles, as in a protea
          const k = j * n + i, q = Math.sqrt((k + .5) / (n * c.rings)), at = place(k * GOLD, .05 + q * c.tilt);
          thread(at, blend3(at.out, R * .19 * q, A, 0), { len: R * c.L * (1.02 - .15 * (1 - q)) * nearly(.94, 1.06), wid: R * c.W * 1.4, ant: p.pig[2] * .6 + .15 * (1 - q), bet: p.pig[3] * .6, car: .25 + p.pig[1] * .5, tipP: .8, curl: c.curl * q, closed: .25 * q, days: BUD * (1.1 + .5 * (1 - q)), place: 1 - q * .4 });
          continue;
        }
        const tilt = mix(c.tilt, .55, qj) + rand.n() * .05, at = place((i + .5 * j) / n * TAU, tilt);
        thread(at, blend3(at.out, R * (.115 - .02 * j), A, R * ((c.lift ?? 0) + .02 * j)), {
          len: R * c.L * [1, .6, .2][Math.min(j, 2)] * nearly(.95, 1.05), wid: R * c.W * (j === 2 ? .9 : 1), ant: beet ? 0 : c.band ? .05 : p.pig[2] * .5 + .2, bet: beet ? .1 : 0, car: c.band ? 0 : p.pollen[1] * .4,
          stripes: c.band ? Math.min(Math.max(red, .5) * .7 + .5, 1.5) * (j === 2 ? 1.6 : 1) : 0, baseP: c.band ? 1.4 : .4, acid: !beet && c.band ? mix(p.acid, .75, .6) : p.acid, curl: c.curl * (j ? 1.2 : 1) + rand.n() * .12, closed: tilt - .15, place: .5 + .2 * qj,
        });
      }
    }
  }

  // ---- a disc of tiny flowers: the golden angle made visible
  if (f.disc.n) {
    const D = f.disc, n = D.n, Rd = R * D.r;
    lay(A, U, blend3(A, -R * .03, A, 0), { len: Rd * D.dome * 1.02 + R * .03, wid: Rd * 2, born: t0 + 1, days: BUD, died: end + 8, widest: .12, base: 1, chl: .75, car: .5, ant: p.pollen[2] * .5, acid: .2, trans: .2, gloss: .1, fate: 3, place: 1 });
    for (let k = 0; k < n; k++) {
      const q = Math.sqrt((k + .5) / n), at = place(k * GOLD * hand, .06 + 1.15 * q * Math.min(D.dome * 1.4, 1)), ripe = smooth(.25, .95, q);
      thread(at, blend3(at.out, Rd * q, A, Rd * D.dome * (1 - q * q) - R * .03), {
        len: R * D.L * mix(.5, 1, ripe), wid: Rd * 2 / Math.sqrt(n) * (D.spike ? .8 : 1), fate: 2, stalk: .38, widest: D.spike ? .28 : .62, tip: D.spike ? .8 : .1, base: 0, lobes: 5, chl: mix(.62, .05, ripe) + (p.pollen[2] > 1 ? .2 : 0), car: p.pollen[1] * mix(.6, 1, ripe),
        ant: p.pollen[2] * mix(.6, 1, ripe) + (D.spike ? .7 * ripe + p.pig[2] * .2 : 0), acid: .12, curl: 0, closed: 0, sag: 0, days: BUD * (1 + .9 * (1 - q)), gloss: .3, trans: .2, died: end + 8, place: 1 - .3 * q,
      });
    }
  }

  // ---- stamens
  const S = f.st;
  for (let k = 0; k < (S.n || 0); k++) {
    const crowd = S.n > 7, q = crowd ? Math.sqrt((k + .5) / S.n) : 1, a = crowd ? k * GOLD * hand + .2 : (k + (f.n === S.n ? .5 : 0)) / S.n * TAU + az, tilt = mix(S.b, S.a, q * q) + rand.n() * .07, at = place(a, tilt);
    lay(at.Y, at.Z, blend3(at.out, R * S.r * mix(.35, 1, q), A, R * (f.dome * .7 + (S.lift ?? 0) + .02)), {
      len: R * S.L * mix(.72, 1, q) * nearly(.92, 1.06), wid: R * S.W * (S.n > 30 ? .8 : 1) * nearly(.9, 1.1), born: t0 + 5, days: BUD * mix(1.45, 1.15, q) + rand() * 3, died: end + rand() * 5 - 3, tip: .05, base: S.hinge, stalk: 1 - S.aL, curl: S.curl * nearly(.6, 1.4), cup: S.bend * nearly(.75, 1.2) + rand.n() * .22, twist: rand.n() * .9,
      thick: S.th, chl: .05, car: p.pollen[1] * nearly(.85, 1.15), ant: Math.max(p.pollen[2], p.fil), acid: .3, fate: 2, closed: tilt * .85, sag: .12, place: .75 + .15 * (1 - q),
    });
  }

  // ---- the seed leaves at the centre
  const C = f.ca;
  for (let k = 0; k < (C.n || 0); k++) {
    const at = place(k / C.n * TAU + az + .3, C.a + rand.n() * .03);
    lay(at.Y, at.Z, blend3(at.out, R * C.r, A, R * (f.dome * .8 + (C.lift ?? 0) + .02)), {
      len: R * C.L, wid: R * C.W, born: t0 + 5, days: BUD * 1.5, died: end + 5, widest: C.pod ? .55 : .6, tip: C.pod ? -.4 : 0, base: C.pod ? .6 : .1, stalk: C.petaloid ? 0 : C.stalk, curl: C.curl ?? .1, lobes: C.lobes, lobeD: C.lobeD, thick: C.petaloid ? .1 : C.ov,
      chl: p.stigma[0] + .12, car: p.stigma[1], ant: p.stigma[2] + (C.pod ? .05 : p.pig[2] * .18), bet: p.pig[3] * .1, trans: .4, gloss: .7, wax: C.pod ? .2 : 0, fate: C.petaloid ? 1.1 : 3, closed: C.a * .8, place: 1,
    });
  }
  if (f.gyn) lay(A, U, [0, 0, 0], { len: R * f.gyn, wid: R * .06, born: t0 + 4, days: BUD * 1.4, died: end + 14, base: 0, stalk: .72, thick: .1, chl: .5, car: .2, trans: .4, gloss: .7, fate: 3, place: 1 });
  return end;
}
