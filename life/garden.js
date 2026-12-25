// The garden's memory. Each pot stores its seed and a day-by-day record of what the plant lived through.
// The plant itself is regrown from that record, so the file stays small and the whole life can be replayed.
import { sky, place } from './sky.js';
import { goodPot } from '../stage/potkinds.js';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const VERSION = 2;                 // 1: the first garden. 2: born with the deeper evolution of stage/evolve.js

// Real hours of good care -> plant days. Quick at first so a new seed is worth watching, then slower for months.
const CURVE = [[0, 0], [0.004, 0.8], [0.03, 2], [0.12, 4], [0.5, 7.5], [2, 14], [6, 24], [24, 44], [72, 70], [168, 96], [336, 128], [1080, 230], [2160, 400], [8760, 900]];
export function daysAfter(h) {
  if (h <= 0) return 0;
  let i = 1; while (i < CURVE.length - 1 && CURVE[i][0] < h) i++;
  const [h0, d0] = CURVE[i - 1], [h1, d1] = CURVE[i];
  if (h0 === 0) return d1 * h / h1;
  const t = Math.log(h / h0) / Math.log(h1 / h0);
  return Math.exp(Math.log(d0) + (Math.log(d1) - Math.log(d0)) * t);
}

export const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');

export function newPot({ seed, x = 0.5, lift = 0, origin = 'seed', parents = null, genome = null, now = Date.now() }) {
  return {
    v: VERSION, id: newId(), seed: seed >>> 0, origin, parents, genome, planted: now, seen: now,
    x, lift, name: null, hours: 0, days: 0, moisture: 0.75, pace: 1,
    // one row per plant day: [moisture, light, side of light, moonlight, bass heard, treble heard, handled]
    log: [], today: null, events: [], notes: [],
    pot: null,                                              // the chosen pot, { kind, n }; null for the one it came in
  };
}

const row = () => ({ w: 0, m: 0, l: 0, s: 0, n: 0, b: 0, t: 0, h: 0 });
const pack = t => { const w = t.w || 1, r = x => Math.round(x / w * 100) / 100; return [r(t.m), r(t.l), r(t.s), r(t.n), r(t.b), r(t.t), r(t.h)]; };

/** How well it grows right now, 0.15 to 1.3. Thirst slows it; it never dies. */
export function vigour(p) {
  const m = p.moisture;
  return (0.15 + 1.05 * clamp(m / 0.45)) * (m > 0.97 ? 0.92 : 1) + 0.1 * clamp((m - 0.5) * 2);
}
/** Water lasts about four days in the pot. */
const DRY = 1 / 100;                       // moisture lost per hour

/** Live `ms` of real time. `heard` is {bass, treble} averaged over that time, or null. Returns days gained. */
export function live(p, ms, at, heard = null, where = place()) {
  const before = p.days; let left = Math.max(0, ms) / 3600000;
  let clock = at - left * 3600000;
  while (left > 1e-9) {
    // small steps while young, up to an hour once settled, never crossing more than about one plant day
    const step = Math.min(left, Math.max(0.0006, Math.min(1, p.hours * 0.03 + 0.0006)));
    const s = sky(new Date(clock + step * 1800000), where);
    p.moisture = clamp(p.moisture - step * DRY * (0.7 + 0.6 * s.noon));
    p.hours += step * vigour(p) * p.pace;
    const d1 = daysAfter(p.hours), gained = d1 - p.days;
    const t = p.today ||= row();
    t.w += gained; t.m += p.moisture * gained; t.l += (0.35 + 0.65 * s.day) * gained; t.s += s.side * s.day * gained;
    t.n += s.moon * s.moonUp * (1 - s.day) * gained; if (heard) { t.b += heard.bass * gained; t.t += heard.treble * gained; }
    if (Math.floor(d1) > p.log.length) { const done = pack(t); while (p.log.length < Math.floor(d1)) p.log.push(done); p.today = null; }
    p.days = d1; clock += step * 3600000; left -= step;
  }
  p.seen = Math.max(p.seen, at);                       // a clock that is behind never makes a plant live the same time twice
  return p.days - before;
}

/** A computer whose clock says it is before the day this was made has lost its clock. */
export const MADE = Date.parse('2026-12-24T00:00Z');
const MOST_AWAY = 60 * 86400000;
/** How much time a plant missed while the app was closed. A clock that jumped can cost it two months at the most, never years. */
export function missed(p, now) {
  if (now < MADE) return 0;
  if (p.seen > now) { p.seen = now; return 0; }          // the clock was ahead before and is right again
  const gap = now - p.seen; p.seen = now; return Math.min(gap, MOST_AWAY);
}
/** Real hours of good care that make a plant this many days old: daysAfter() the other way round. */
export function hoursFor(days) { let a = 0, b = 9000; while (daysAfter(b) < days) b *= 2; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (daysAfter(m) < days) a = m; else b = m; } return b; }
/** A rooted cutting: small, but not a seed. It has lived the last days of the plant it came from. */
export function asCutting(p, days, parent) { const n = Math.floor(days); p.days = n; p.hours = hoursFor(n) + 1e-6; p.log = parent.log.slice(-n); while (p.log.length < n) p.log.unshift(FIRST.slice()); p.moisture = Math.max(0.6, parent.moisture); return p; }

/** Everything grow() needs to know about this plant's life so far.
 *  The simulator steps in half days and asks at the end of each. Day d grows on the conditions of day d-1, which are already final. So the plant can be grown a little ahead of what is
 *  shown, and nothing that has been seen ever changes afterwards. */
const FIRST = [0.75, 0.8, 0, 0, 0, 0, 0];
export function envOf(p) {
  const rows = p.log;
  return { v: p.v, genome: p.genome, events: p.events, at(day) { const i = Math.ceil(day) - 2, r = (i < 0 || !rows.length ? FIRST : rows[Math.min(rows.length - 1, i)]); return { moisture: r[0], light: r[1], side: r[2], moon: r[3], bass: r[4], treble: r[5], handled: r[6] }; } };
}
/** The last day that can be grown without guessing. */
export const grownTo = p => p.log.length + 1;

export function mist(p, amount) { p.moisture = clamp(p.moisture + amount); if (p.today) p.today.h += amount * p.today.w; }
export function event(p, type, data = {}) { const e = { day: Math.floor(p.days * 1000) / 1000, type, at: Date.now(), ...data }; p.events.push(e); return e; }

/** A plant from the first garden gets the deeper evolution from the first day that has not been grown yet, so nothing that has been seen changes. */
export function waken(p) { if (p.v < 2 && !p.events.some(e => e.type === 'wake')) p.events.push({ day: grownTo(p) + 1, type: 'wake', at: Date.now() }); return p; }

/** Repair anything odd in a loaded file instead of losing the plant. null: this is no plant. */
export function revive(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isFinite(raw.seed)) return null;
  const now = Date.now(), p = { ...newPot({ seed: raw.seed, now }), ...raw }, num = (k, d) => { if (!Number.isFinite(p[k])) p[k] = d; };
  if (!(raw.v >= 1)) p.v = 1;                            // saved before plants wrote down which rules they grow by
  num('x', 0.5); num('lift', 0); num('moisture', 0.5); num('pace', 1); num('planted', now); num('seen', now);
  const thing = o => o && typeof o === 'object' && !Array.isArray(o), list = k => Array.isArray(p[k]) ? p[k] : [];
  // a damaged row takes the weather of the day before it, so every other day stays as it was
  let last = FIRST; p.log = list('log').map(r => last = Array.isArray(r) && r.length >= 7 && r.slice(0, 7).every(Number.isFinite) ? r : last);
  p.events = list('events').filter(e => thing(e) && Number.isFinite(e.day) && typeof e.type === 'string');
  p.notes = list('notes').filter(n => thing(n) && typeof n.text === 'string');
  if (!thing(p.today) || !Object.keys(row()).every(k => Number.isFinite(p.today[k]))) p.today = null;
  if (p.genome !== null && !thing(p.genome)) p.genome = null;
  if (p.name !== null && typeof p.name !== 'string') p.name = null;
  p.pot = goodPot(p.pot);
  // its age is written down three times: the log, the days and the hours. The log is what the plant is grown from.
  if (!Number.isFinite(p.days) || Math.floor(p.days) !== p.log.length) p.days = p.log.length;
  if (!Number.isFinite(p.hours) || Math.abs(daysAfter(p.hours) - p.days) > 1) p.hours = hoursFor(p.days);
  p.x = clamp(p.x); p.lift = clamp(p.lift); p.moisture = clamp(p.moisture);
  return p;
}
