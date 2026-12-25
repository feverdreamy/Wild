// The shelf of pots. Every pot on it exists once: while one plant stands in it, no other plant can. So no two plants of a garden wear the same pot,
// and a style that is liked still goes round, because most pots belong to a set of three: a classic one, a dish and a tall one. Pure JS, runs in Node.
//
//   SHELF                       every single pot, { key, kind, form, n, name, set, note }, in the order they stand
//   potOf(key) -> { kind, form, n } or null          keyOf(choice) -> key or null
//   inForm(shape, form, hangs)  the same rim, the same soil, another body below it. hangs: leaves of this plant hang over the rim, so the wall
//                               stays inside the outline they grew against, and a dish is lifted on a foot to where the old pot stood
import { clamp, mix, smooth, glazed } from './pot.js';

export const SETS = [
  { kind: 'china', name: 'Blue and white china', note: 'Its own leaves and flowers, painted in cobalt under the glaze', n: { pot: 0, dish: 1, tall: 3 } },
  { kind: 'gilded', name: 'White and gold', note: 'Bone china with a gold rim and a sprig of its own leaf', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'lacquer', name: 'Gold on lacquer', note: 'Its own silhouette in two golds, laid into lacquer', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'cloisonne', name: 'Cloisonné', note: 'Its own flowers in enamel, between gold wires', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'kintsugi', name: 'Mended with gold', note: 'Broken once, and more beautiful since', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'jasper', name: 'Jasper', note: 'Matt stoneware with its own leaves in white relief', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'carved', name: 'Carved celadon', note: 'Green glaze, deep in the cuts', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'crystal', name: 'Crystal glaze', note: 'Crystals that grew in the glaze as it cooled', n: { pot: 0, dish: 1, tall: 2 } },
  { kind: 'night', name: 'Star glaze', note: 'Black glaze with drops of silver, each in a halo of colour', n: { pot: 0, dish: 2, tall: 1 } },
  { kind: 'brass', name: 'Hammered brass', note: 'Old and warm', n: { pot: 0, dish: 1, tall: 2 } },
];
/** There is only one of each of these. as: the form its body takes */
export const ONES = [
  { kind: 'ferro', as: 'pot', name: 'Ferrofluid', note: 'White porcelain. The black liquid on its rim stands up when there is music' },
  { kind: 'aurora', as: 'tall', name: 'Northern lights', note: 'Dark glass. The lights in it climb with the music' },
  { kind: 'earthrise', as: 'pot', name: 'Earthrise', note: 'The moon in bare clay, and one small Earth. 24 December 1968' },
  { kind: 'agate', as: 'dish', name: 'Agate', note: 'Cut from one stone, with crystals where it was hollow' },
];
export const FORMS = { pot: 'classic', dish: 'dish', tall: 'tall' };
export const SHELF = [...ONES.map(o => ({ key: o.kind, kind: o.kind, form: o.as, n: 0, name: o.name, set: null, note: o.note })),
  ...SETS.flatMap(s => Object.keys(FORMS).map(form => ({ key: s.kind + '-' + form, kind: s.kind, form, n: s.n[form], name: `${s.name}, ${FORMS[form]}`, set: s.kind, note: s.note })))];
const BY = new Map(SHELF.map(p => [p.key, p]));
export const potOf = key => { const p = BY.get(key); return p ? { kind: p.kind, form: p.form, n: p.n } : null; };
export const keyOf = c => c ? BY.has(c.kind) ? c.kind : BY.has(c.kind + '-' + c.form) ? c.kind + '-' + c.form : null : null;
export const shelfPot = key => BY.get(key) || null;

// Radius against the rim, from the rim down to the ground
const least = (a, b, k) => { const h = clamp(.5 + .5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); };
const BODY = {
  pot: { high: 1.44, tray: 1.16, at: u => mix(1, .70, u ** 1.7) + .055 * Math.sin(Math.PI * Math.min(1, u ** .82)) },
  dish: { high: .80, tray: .56, at: u => mix(1, .60, u ** 3.4) + .045 * Math.sin(Math.PI * u ** .85) },
  tall: { high: 2.34, tray: 1.80, at: u => 1 + .115 * Math.sin(Math.PI * u) * (1 - u) ** 1.6 - .48 * smooth(.12, 1, u) ** 1.15 },
};
/** Does this plant have, or will it have, leaves that hang beside its pot? low: its lowest leaf so far */
export function hangs(genome, low = 0) { const v = genome?.v || {}; return low < -.055 || v.upright < .1 || v.fall > .25 || (v.weep > .35 && v.wood < .5); }

/** Do leaves of the plant, as it was built, stand inside the wall of this pot or reach under its ground? */
export function pierces(p, b) {
  const d = b.organs; let n = 0;
  for (let r = 0; r < b.n; r++) { const k = r * 64; if (d[k + 10] < b.day || d[k + 1] > .5) continue; const [x, y, z, w] = [d[k + 4], d[k + 5], d[k + 6], d[k + 7]], slow = Math.max(.01, d[k + 11]), age = b.day - d[k + 3], size = clamp(age / slow), step = d[k + 8] * .94 * size / 4, sag = d[k + 45] * (1 - Math.exp(-Math.max(0, age - slow * .35) / (slow * .9)));
    let u = 0, v = 0, deep = 0; for (let i = 0; i <= 4; i++) { const Y = d[k + 1] + (1 - 2 * (x * x + z * z)) * u + 2 * (y * z - w * x) * v; if (Y < -.045) { const X = d[k] + 2 * (x * y - w * z) * u + 2 * (x * z + w * y) * v, Z = d[k + 2] + 2 * (y * z + w * x) * u + (1 - 2 * (x * x + y * y)) * v; if (Y < -p.H - .004) deep = 1; else if (Math.hypot(X, Z) < p.outer(Y) - .003) deep ||= .5; } const s = (i + .5) / 4, h = d[k + 16] * s ** 1.45 - sag * (1 + .4 * s); u += Math.cos(h) * step; v += Math.sin(h) * step; }
    n += deep; if (n >= 1) return true; }
  return false;
}

export function inForm(p, form, hang) {
  const B = BODY[form]; if (!B) return p; const R = p.rim, tree = p.tray, O = p.outer, H0 = p.H, lifted = form === 'dish' && hang; let H = R * mix(B.high, B.tray, tree);
  if (hang) H = form === 'tall' ? Math.max(H, H0 * 1.12) : Math.max(H, H0);
  // on a foot: a bowl, a slender stem, a round base
  const deep = R * .74, foot = lifted ? .60 * R : R * B.at(1), line = lifted
    ? y => { const d = -y; if (d < deep) return R * mix(1, .30, (d / deep) ** 3.0) + .02 * R * Math.sin(Math.PI * d / deep); const s = (d - deep) / Math.max(.02, H - deep); return R * (mix(.30, .19, smooth(0, .30, s)) + .41 * smooth(.42, 1, s) ** 2.2 + .035 * Math.exp(-(((s - .30) / .07) ** 2))); }
    : y => R * B.at(clamp(-y / H));
  // under hanging leaves a tall pot narrows in one long curve down to its foot, as full as the old outline lets it be
  const taper = a => y => foot + (R - foot) * (1 - clamp(-y / H) ** a) ** 1.5, fits = f => { for (let y = -.11; y > -H0; y -= .01) if (f(y) > O(y) - .001) return false; return f(-H0) < O(-H0) - .001; }; let full = 3; if (hang && form === 'tall') while (full > .4 && !fits(taper(full))) full *= .95;
  const old = y => O(Math.max(y, -H0)), edge = !hang ? line : form === 'tall' ? taper(full) : y => least(line(y), old(y) - .001, .012);
  // the wall leaves the old rim without a bend: its curve is even at both ends
  const near = y => { const t = clamp((-y - .016) / .094); return t * t * t * (t * (t * 6 - 15) + 10); }, outer = y => mix(O(y), edge(y), near(y)), body = y => mix(p.body(y), edge(y), near(y));
  return { ...p, H, H0, foot, outer, body, form, lifted, bowl: lifted ? -deep * .93 : 0, knop: lifted ? -(deep + .30 * (H - deep)) : 0, belly: 0, ring: 0, footH: lifted ? .011 : form === 'dish' ? .017 : form === 'tall' ? .030 : .025, tray: form === 'dish' ? 1 : 0, flutes: 0, look: p.look };
}
// What each form of a set is coloured like. A set keeps one hand, but no two pots of it are the same
const GLAZE = { pot: 'ink', dish: 'shino', tall: 'oxblood' };
export const mendedLook = (look, form) => glazed(look, GLAZE[form]);
export const PICK = { crystal: { pot: 1, dish: 3, tall: 2 }, jasper: { pot: 0, dish: 1, tall: 2 }, cloisonne: { pot: 0, dish: 1, tall: 4 }, gilded: { pot: 1, dish: 0, tall: 1 }, carved: { pot: 0, dish: 1, tall: 2 } };
