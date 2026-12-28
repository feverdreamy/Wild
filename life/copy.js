// A portable plant is a complete save, never instructions for choosing a file or changing a garden.
// Checksum for accidental damage. Check the contents independently, even when the checksum matches.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { VERSION, daysAfter } from './garden.js';
import { goodPot } from '../stage/potkinds.js';
import { GENES } from '../stage/genes.js';
import { SIGNALS, AXES } from '../stage/evolve.js';

export const MAX_COPY_BYTES = 8 * 1024 * 1024;
const MAX_DAYS = 100000;      // more than a hundred years at the quickest pace
function check(ok) { if (!ok) throw new Error('This is not a complete Wild plant.'); }
const num = (v, lo = -1e5, hi = 1e5) => Number.isFinite(v) && v >= lo && v <= hi;
const uint = (v, max = 0xffffffff) => Number.isInteger(v) && v >= 0 && v <= max;
const str = (v, n = 128) => typeof v === 'string' && v.length <= n;
const id = v => str(v) && /^[a-z0-9]{6,20}$/.test(v) && !['constructor', 'prototype'].includes(v);
const stamp = v => num(v, 0, 8640000000000000);
const list = (v, max, min = 0) => Array.isArray(v) && v.length >= min && v.length <= max;
const vector = (a, n) => list(a, n, n) && a.every(v => num(v));
const record = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function fields(o, keys) {
  const allowed = keys.split(' ');
  check(record(o) && Object.keys(o).every(k => allowed.includes(k)));
}
function numbers(o, required, except = []) {
  check(record(o) && Object.keys(o).length <= 180);
  for (const k of required.split(' ')) check(num(o[k]));
  for (const [k, v] of Object.entries(o)) check(str(k, 40) && (except.includes(k) || num(v)));
}

// The first garden has no network. A cutting or either pollen parent can still have that older shape.
function chemistry(p) {
  fields(p, 'name pig acid pat pollen stigma fil');
  check(vector(p.pig, 4) && vector(p.pollen, 4) && vector(p.stigma, 4) && num(p.acid) && num(p.fil) && str(p.name));
  numbers(p.pat, 'edge vein tip base spots stripes under');
}
function marking(m) {
  numbers(m, 'v size petal along bias mid rim tip foot', ['seed']);
  check(uint(m.seed));
}
function network({ net, alts, x }) {
  fields(net, 'b tau say W feel does');
  fields(x, 'amt pamt mark pmark young old heart fork wind coil lean temper');
  check(list(net.b, 32, 1) && list(alts, 5));
  const n = net.b.length;
  check(vector(net.b, n) && vector(net.tau, n) && vector(net.say, 3) && net.say.every(i => uint(i, n - 1)));
  for (const rows of [net.W, net.feel, net.does]) {
    check(list(rows, 512));
    for (const row of rows) {
      check(list(row, 3, 3));
      const [a, b, w] = row;
      check(uint(a, (rows === net.feel ? SIGNALS.length : n) - 1) && num(w));
      if (rows === net.does) check(str(b) && (Object.hasOwn(AXES, b) || alts.some((_, i) => b === 'alt' + i)));
      else check(uint(b, n - 1));
    }
  }
  for (const a of alts) {
    if (a.kind === 'mark') { fields(a, 'kind m'); marking(a.m); continue; }
    check(str(a.name));
    if (a.kind === 'chem') { fields(a, 'kind name p'); chemistry(a.p); }
    else {
      fields(a, 'kind name v t s');
      check(a.kind === 'skin' || (a.kind === 'leaf' && num(a.s) && num(a.t)));
      numbers(a.v, a.kind === 'skin' ? 'chl car ant bet acid' : 'ratio widest tip curl cup');
      check(Object.keys(a.v).every(k => Object.hasOwn(GENES, k)));
    }
  }
  for (const k of ['amt', 'pamt', 'fork', 'wind', 'coil']) check(num(x[k]));
  for (const k of ['young', 'old']) if (x[k] !== null) {
    fields(x[k], 'k t');
    check(str(x[k].k) && vector(x[k].t, 4));
  }
  for (const k of ['mark', 'pmark']) if (x[k] !== null) marking(x[k]);
  if (x.heart !== null) {
    fields(x.heart, 'kind name p way');
    check(x.heart.kind === 'chem' && str(x.heart.name) && [undefined, 'lip', 'turn', 'half'].includes(x.heart.way));
    chemistry(x.heart.p);
  }
  const families = 'colour leaf flower mark net body sense', stimuli = 'dry bass treble moon touch light';
  numbers(x.lean, families);
  fields(x.temper, stimuli);
  for (const k of stimuli.split(' ')) {
    numbers(x.temper[k], 'stretch stout frill tint', ['wake']);
    numbers(x.temper[k].wake, families);
  }
}
function flower(f) {
  numbers(f, 'n spiral np ns blur roll rec dome nod tpow life face veins tr size', ['o', 'i', 's', 'lo', 'st', 'ca', 'co', 'disc', 'spur']);
  check(num(f.life, 1) && num(f.n, 1, 100) && num(f.np, 0, 128) && num(f.ns, 0, 128));
  for (const k of ['o', 'i', 's', ...('lo' in f ? ['lo'] : [])]) {
    numbers(f[k], 'tilt L W widest tip base curl cup stalk ruffle teeth twist thick', ['k']);
    if ('k' in f[k]) check(str(f[k].k));
  }
  for (const k of ['st', 'ca', 'co', 'disc', 'spur']) {
    const part = f[k];
    // A missing stamen width (NaN in old seeds) is saved as null and can be inherited by hybrids.
    const missing = k === 'st' && (part.W === null || (part.n === 0 && Number.isNaN(part.W)));
    numbers(part, 'n', missing ? ['W'] : []);
    check(num(part.n, 0, 512));
  }
  if ('rings' in f.co) check(num(f.co.rings, 0, 32));
}
function genome(g) {
  fields(g, 'v angle hand W b hab skin ear divergence form style f chem p note sport fam alts net x');
  check(record(g.v) && num(g.angle) && [1, -1].includes(g.hand) && vector(g.W, 49) && vector(g.b, 7));
  check(Object.keys(g.v).every(k => Object.hasOwn(GENES, k)));
  for (const [k, [, , min, max]] of Object.entries(GENES)) check(num(g.v[k], min, max));
  check(list(g.hab, 3, 3) && str(g.hab[0]) && str(g.hab[1]) && num(g.hab[2]));
  for (const k of ['skin', 'ear', 'divergence', 'form', 'chem']) check(str(g[k]));
  for (const k of ['note', 'sport', 'fam', 'style']) if (g[k] != null) check(str(g[k], 4096));
  flower(g.f);
  chemistry(g.p);
  if ('net' in g || 'alts' in g || 'x' in g) network(g);
}

function validate(p) {
  fields(p, 'v id seed origin parents genome planted seen x lift name hours days moisture pace log today events notes pot met dyed clock');
  check(uint(p.v, VERSION) && p.v >= 1 && id(p.id) && uint(p.seed) && stamp(p.planted) && stamp(p.seen));
  check(num(p.x, 0, 1) && num(p.lift, 0, 1) && num(p.moisture, 0, 1) && [0.5, 1, 3, 12].includes(p.pace));
  check(p.name === null || str(p.name, 256));
  for (const k of ['dyed', 'met']) if (k in p) check(typeof p[k] === 'boolean');
  if ('clock' in p) check(stamp(p.clock));
  if (p.pot !== null) {
    fields(p.pot, 'kind form n');
    const pot = goodPot(p.pot);
    check(pot && pot.form === p.pot.form);
  }
  if (p.origin === 'seed' || p.origin === 'gift') check(p.parents === null && p.genome === null);
  else if (p.origin === 'cutting') {
    check(list(p.parents, 1, 1) && id(p.parents[0]));
    genome(p.genome);
  } else {
    check(p.origin === 'cross' && list(p.parents, 2, 2) && p.parents.every(id));
    fields(p.genome, 'mother father');
    genome(p.genome.mother);
    genome(p.genome.father);
  }

  check(num(p.days, 0, MAX_DAYS) && num(p.hours, 0, 1e8) && Math.abs(daysAfter(p.hours) - p.days) <= 1);
  check(list(p.log, MAX_DAYS) && p.log.length === Math.floor(p.days));
  for (const row of p.log) check(vector(row, 7) && row.every((v, i) => num(v, i === 2 ? -1 : 0, i >= 4 ? 1e5 : 1)));
  if (p.today !== null) {
    const keys = 'w m l s n b t h';
    fields(p.today, keys);
    for (const k of keys.split(' ')) check(num(p.today[k], k === 's' ? -10 : 0));
  }
  check(list(p.events, 10000) && list(p.notes, 10000));
  for (const e of p.events) {
    fields(e, 'type day at node');
    check(['pinch', 'cut', 'wake'].includes(e.type) && num(e.day, 0, p.days + (e.type === 'wake' ? 2 : 0)));
    if (e.type === 'cut' || 'node' in e) check(uint(e.node, 1e7));
    if ('at' in e) check(stamp(e.at));
  }
  for (const n of p.notes) {
    fields(n, 'text day at g');
    check(str(n.text, 4096));
    if ('day' in n) check(num(n.day, 0, p.days));
    if ('at' in n) check(stamp(n.at));
    if ('g' in n) check(uint(n.g, 1e7));
  }
}

export function encodePlant(p) {
  validate(p);
  // Refuse non-finite data before JSON can quietly replace it with null.
  const body = JSON.stringify(p, function (k, v) {
    check(!['__proto__', 'prototype', 'constructor'].includes(k));
    if (typeof v === 'number' && !Number.isFinite(v)) {
      check(k === 'W' && this.n === 0 && Number.isNaN(v));
      return null;
    }
    return v;
  });
  const sha256 = createHash('sha256').update(body, 'utf8').digest('hex');
  const text = '{"format":"Wild plant","version":1,"sha256":"' + sha256 + '","plant":' + body + '}';
  check(Buffer.byteLength(text) <= MAX_COPY_BYTES);
  return text;
}

export function decodePlant(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= MAX_COPY_BYTES);
  const file = JSON.parse(text);
  // Compare the complete wire format, including version, checksum, duplicate keys and any trailing data.
  check(record(file) && file.format === 'Wild plant' && file.version === 1 && encodePlant(file.plant) === text);
  return file.plant;
}
