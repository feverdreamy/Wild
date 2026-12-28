// Plant files on disk. Nothing here ever deletes a plant: files are moved, or renamed beside where they were.
const path = require('node:path'), fs = require('node:fs');
const okId = id => typeof id === 'string' && /^[a-z0-9]{6,20}$/.test(id);
const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
/** Write beside, then swap, keeping the last good copy, so a crash or power cut can't lose a plant. */
function writeSafe(file, text) {
  const tmp = file + '.new', fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (fs.existsSync(file)) {
    // If this plant was recovered from its backup, never replace the good copy
    // with the torn one. Windows may still refuse the final rename.
    const backup = file + '.bak', current = readJson(file);
    if (!fs.existsSync(backup) || current && (Number.isFinite(current.seed) || !Number.isFinite(readJson(backup)?.seed)))
      fs.copyFileSync(file, backup);
  }
  fs.renameSync(tmp, file);
}
const jsonIn = dir => { try { return fs.readdirSync(dir).filter(f => /\.json$/i.test(f)); } catch { return []; } };
/**
 * Every plant file as { f, tries: [as saved, the copy before it] }. The page decides which of the two can be used.
 * A plant is saved under its own id. A renamed file gets its proper name back, and a second file of the same plant becomes a twin with an id of its own.
 */
function readGarden(dir) {
  const names = new Set(fs.readdirSync(dir).filter(f => /\.json(\.bak)?$/i.test(f)).map(f => f.replace(/\.bak$/i, ''))), plants = [], taken = new Set(), at = f => path.join(dir, f);
  for (const f of names) {
    const all = [readJson(at(f)), readJson(at(f) + '.bak')].filter(a => a && okId(a.id)); if (!all.length && !fs.existsSync(at(f))) continue;
    const tries = all.filter(a => a.id === all[0].id); plants.push({ f, tries, id: tries[0]?.id, seen: Number(tries[0]?.seen) || 0 });
  }
  plants.sort((p, q) => q.seen - p.seen || (q.f === q.id + '.json') - (p.f === p.id + '.json'));
  for (const p of plants) if (p.id) { if (taken.has(p.id)) { do p.id = newId(); while (taken.has(p.id)); p.tries = p.tries.map(t => ({ ...t, id: p.id })); } taken.add(p.id); }
  const wrong = plants.filter(p => p.id && p.f !== p.id + '.json');
  if (wrong.length) try {
    for (const p of wrong) writeSafe(at(p.id + '.moving'), JSON.stringify(p.tries[0]));
    for (const p of wrong) for (const x of ['', '.bak']) if (fs.existsSync(at(p.f) + x)) fs.renameSync(at(p.f) + x, at(p.f) + '.renamed' + x);
    for (const p of wrong) { fs.renameSync(at(p.id + '.moving'), at(p.id + '.json')); p.f = p.id + '.json'; }
  } catch (e) { console.error('names: ' + e.message); }
  return plants.map(({ f, tries }) => ({ f, tries }));
}
/** One copy of the whole garden for each day it was open, the last ten kept, in data/copies. */
let copied = '';
function keepCopy(garden, data, now = new Date()) {
  const day = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); if (copied === day) return; copied = day;
  try {
    const top = path.join(data, 'copies'), dir = path.join(top, day), files = jsonIn(garden); if (fs.existsSync(dir) || !files.length) return; fs.mkdirSync(dir, { recursive: true });
    for (const f of files) fs.copyFileSync(path.join(garden, f), path.join(dir, f));
    for (const x of fs.readdirSync(top).filter(x => /^\d{4}-\d\d-\d\d$/.test(x)).sort().slice(0, -10)) fs.rmSync(path.join(top, x), { recursive: true, force: true });
  } catch (e) { console.error('copy: ' + e.message); }
}
/** True when the plant is there afterwards. A file that is in the way is set aside, never written over. */
function move(id, from, to) {
  for (const x of ['.json', '.json.bak']) {
    const f = path.join(from, id + x), t = path.join(to, id + x); if (!fs.existsSync(f)) continue;
    if (fs.existsSync(t)) { let n = 1; while (fs.existsSync(t + '.older' + n)) n++; fs.renameSync(t, t + '.older' + n); } fs.renameSync(f, t);
  }
  return fs.existsSync(path.join(to, id + '.json')) || fs.existsSync(path.join(to, id + '.json.bak'));
}
/** Plants that were put away, the latest first, with a name to know them by. */
function putAway(dir) {
  const L = []; for (const f of jsonIn(dir)) { const full = path.join(dir, f), p = readJson(full) || readJson(full + '.bak'); if (p && okId(p.id) && f === p.id + '.json') L.push({ id: p.id, at: fs.statSync(full).mtimeMs, name: `${typeof p.name === 'string' && p.name || 'Seedling'}, day ${Math.floor(p.days) || 0}` }); }
  return L.sort((a, b) => b.at - a.at);
}
module.exports = { okId, readJson, writeSafe, jsonIn, readGarden, keepCopy, move, putAway };
