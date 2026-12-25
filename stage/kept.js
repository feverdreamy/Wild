// What takes long is kept on disk (IndexedDB), so that the garden opens quickly the next time: the finished tiles of every plant's markings, and how each plant
// looked last. Only copies of what can be made again: when anything is missing, fails or takes too long, it is simply made again.
import { knowTiles, PAINT } from './marks.js';
const asked = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
let db = null; const box = async (mode, of = 'plants') => (await (db ||= (async () => { const r = indexedDB.open('markings', 2); r.onupgradeneeded = () => { for (const n of ['plants', 'looks']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); }; return asked(r); })())).transaction(of, mode).objectStore(of);
/** The garden never waits long for a copy. */
const soon = p => Promise.race([p, new Promise(ok => setTimeout(ok, 3000))]);
const known = new Set(), later = new Map();

/** Before a plant is built for the first time: hand over what was painted for it. */
export async function recall(id) { if (known.has(id)) return; known.add(id); await soon((async () => { try { const k = await asked((await box('readonly')).get(id)); if (k?.paint === PAINT) knowTiles(k.key, k.data); } catch { } })()); }
/** Is this the set that was handed out last? Not after an undone cut: the page then shows the plant as it was before. */
export const gave = (id, key) => tiles.get(id)?.key === key;
/** Its set of markings has changed. It is written once the plant has been quiet for a while. */
export function keep(id, { key, data }) { clearTimeout(later.get(id)); const copy = data.slice(); tiles.set(id, { key, data: copy }); later.set(id, setTimeout(() => { later.delete(id); box('readwrite').then(b => asked(b.put({ paint: PAINT, key, data: copy }, id))).catch(() => { }); }, 5000)); }

const LOOK = 2, EVERY = 20 * 60000, tiles = new Map(), kept = new Map();      // raise LOOK when build() gives something else
/** How a plant looked last (what build() made of it, with its own tiles). how: its seed, genes, cuts and crosses, so that a picture of another past is never shown. Its tiles are remembered as well: they are not handed out again while they stay the same, and the next picture needs them. */
export async function recallLook(id, how) { return await soon((async () => { try { const k = await asked((await box('readonly', 'looks')).get(id)); if (k?.look !== LOOK || k.how !== how) return null; const m = k.b.marks; if (m && !tiles.has(id)) tiles.set(id, { key: m.key, data: m.data.slice() }); return k.b; } catch { return null; } })()) || null; }
/** Written at once when its past has changed, otherwise now and then. */
export function keepLook(id, how, b) {
  const l = kept.get(id), t = tiles.get(id), m = b.marks; if (l?.how === how && performance.now() - l.at < EVERY || m && t?.key !== m.key) return; kept.set(id, { how, at: performance.now() });
  const copy = structuredClone({ ...b, marks: m && { ...m, data: t.data } }); box('readwrite', 'looks').then(x => asked(x.put({ look: LOOK, how, b: copy }, id))).catch(() => { });
}
export function drop(id) { clearTimeout(later.get(id)); for (const m of [later, known, tiles, kept]) m.delete(id); for (const of of ['plants', 'looks']) box('readwrite', of).then(b => asked(b.delete(id))).catch(() => { }); }
