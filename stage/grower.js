// Runs in the background: grows plants, keeps their records, and turns any day of a life into arrays for the graphics card.
// The records stay here because an old plant has tens of thousands of parts, far too many to hand across.
import { Sim } from './plant.js';
import { build, buffersOf } from './build.js';
import { stranger, gist } from './evolve.js';
import { envOf } from '../life/garden.js';
import { recall, keep, gave, drop, recallLook, keepLook } from './kept.js';
const records = new Map(), growing = new Map();

/** The plant as this life made it. If it has only lived on since it was last asked for, or was cut just now, it goes on from there. If its past is another one (a cut undone), it is grown again from the seed. */
function grown({ id, v, seed, days, log, events, genome }) {
  const env = envOf({ v, log, events, genome }), key = JSON.stringify([v, seed, genome]); let k = growing.get(id); const was = k?.events.length;
  if (!k || k.key !== key || k.days > days || !k.log.every((r, i) => i > k.days - 2 || r.join() === log[i]?.join()) || JSON.stringify(events.slice(0, was)) !== JSON.stringify(k.events) || !events.slice(was).every(e => k.sim.takes(e))) growing.set(id, k = { key, sim: new Sim(seed, env) });
  k.sim.dayOf = env.at; k.events = events.slice(); k.log = log; k.days = days; return k.sim.run(days).output(days);
}

/** What a picture of a plant depends on, besides its age */
const past = p => JSON.stringify([p.v, p.seed, p.genome, p.events]);

const jobs = {
  /** How it looked when the garden was closed */
  look(plant) { return recallLook(plant.id, past(plant)); },
  grow(plant) {
    const { id, days } = plant, r = grown(plant); r.past = past(plant); records.set(id, r);
    return { days, traits: r.traits, genomes: r.genomes.map(({ id, parent, born, note }) => ({ id, parent, born, note })) };
  },
  async build({ id, day, has }) { await recall(id); const r = records.get(id); if (!r) return null; const b = build(r, Math.min(day, r.age), gave(id, has) ? has : ''); if (b.marks?.data) keep(id, b.marks); if (day > r.age - 2.5) keepLook(id, r.past, b); return b; },
  genome({ id, gi }) { return records.get(id)?.genomes[gi]?.g || null; },
  /** What the plants kept here are like at heart. */
  hearts() { return [...records.values()].map(r => gist(r.genomes[0].g)); },
  /** Of these seeds, the one least like all of them. */
  stranger({ seeds, hearts }) { return stranger(seeds, hearts); },
  forget({ id }) { records.delete(id); growing.delete(id); drop(id); return true; },
};
onmessage = async ({ data }) => {
  try { const out = await jobs[data.job](data); postMessage({ n: data.n, out }, out?.organs ? buffersOf(out) : []); }
  catch (e) { postMessage({ n: data.n, error: e.stack || String(e) }); }
};
