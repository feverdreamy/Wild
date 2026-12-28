// Import one already checked plant. The two directories are on the same disk.
// Prepare every new file before taking anything off the desk. A single rename
// commits the whole exchange. Until that point the originals can go straight back.
const fs = require('node:fs'), path = require('node:path'), { randomBytes } = require('node:crypto');
const { okId } = require('./files.cjs');
const transaction = /^\.wild-intake-[a-f0-9]{24}(-done)?$/, signature = 'Wild-plant-exchange-v1';
const names = ['desk', 'shelf', 'arriving', 'leaving'];
const file = /^[a-z0-9]{6,20}\.json(?:\.bak)?$/;
const stat = f => fs.lstatSync(f, { throwIfNoEntry: false });
function list(d) {
  if (!stat(d)?.isDirectory()) throw Error('Missing folder');
  return fs.readdirSync(d);
}
function write(f, bytes) {
  const fd = fs.openSync(f, 'wx');
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function move(from, to) {
  if (stat(to)) throw Error('File already there');
  fs.renameSync(from, to);
}
function files(d) {
  return list(d).map(f => {
    if (!file.test(f) || !stat(path.join(d, f)).isFile()) throw Error('Unexpected file');
    return f;
  });
}
// The completed folder holds only duplicates. Never descend into a link or
// remove a file outside our staging folders, even if somebody changed them.
function clear(d) {
  if (!stat(d)) return;
  list(d);
  clearMarkers(d);
  for (const name of names) {
    const folder = path.join(d, name);
    if (!stat(folder)) continue;
    for (const f of files(folder)) fs.unlinkSync(path.join(folder, f));
    fs.rmdirSync(folder);
  }
  fs.rmdirSync(path.join(d, signature));
  fs.rmdirSync(d);
}

function recoverIntake(garden, retired) {
  list(retired);
  for (const name of list(garden)) {
    const match = transaction.exec(name);
    if (!match) continue;
    const d = path.join(garden, name);
    if (!stat(d)?.isDirectory() || !stat(path.join(d, signature))?.isDirectory()) continue;
    if (!match[1]) rollback(d, garden, retired);
    clear(d);
  }
}

function rollback(d, garden, retired) {
  const apply = path.join(d, 'apply');
  if (stat(apply)) {
    list(apply);
    // A publication is undone by moving the new file back into staging.
    // An existing source means its move never happened or was undone already.
    for (const [group, dest] of [['arriving', garden], ['leaving', retired]]) {
      const folder = path.join(d, group);
      list(folder);
      for (const f of files(path.join(apply, group))) {
        const src = path.join(folder, f);
        if (stat(src)) continue;
        const published = path.join(dest, f);
        if (!stat(published)?.isFile() || !fs.readFileSync(published).equals(fs.readFileSync(path.join(apply, group, f))))
          throw Error('A plant changed during recovery');
        move(published, src);
      }
    }
    move(apply, path.join(d, 'withdrawn'));
  }
  for (const [group, dest] of [['desk', garden], ['shelf', retired]]) {
    const folder = path.join(d, group);
    if (!stat(folder)) continue;
    for (const f of files(folder)) move(path.join(folder, f), path.join(dest, f));
  }
}

function clearMarkers(d) {
  for (const tag of ['withdrawn', 'plan', 'apply']) {
    const root = path.join(d, tag);
    if (!stat(root)) continue;
    list(root);
    for (const name of ['arriving', 'leaving']) {
      const folder = path.join(root, name);
      if (!stat(folder)) continue;
      for (const f of files(folder)) fs.unlinkSync(path.join(folder, f));
      fs.rmdirSync(folder);
    }
    fs.rmdirSync(root);
  }
}

function installPlant(garden, retired, record, one) {
  if (!record || !okId(record.id) || !Number.isFinite(record.seed)) throw Error('Unknown plant');
  recoverIntake(garden, retired);
  const id = record.id, active = list(garden), away = list(retired);
  const ids = new Set([id, ...active.concat(away).map(f => f.split('.')[0].toLowerCase())]);
  const next = () => {
    let value;
    do value = randomBytes(8).toString('hex'); while (ids.has(value));
    ids.add(value); return value;
  };
  const d = path.join(garden, '.wild-intake-' + randomBytes(12).toString('hex')), done = d + '-done';
  const displaced = [];
  function archive(from, group, old, key) {
    const pair = [old + '.json', old + '.json.bak'].map(f => {
      const src = path.join(from, f), s = stat(src);
      if (!s) return null;
      if (!s.isFile()) throw Error('Unexpected plant file');
      const bytes = fs.readFileSync(src);
      let p;
      try { p = JSON.parse(bytes); } catch { /* the other file may still be good */ }
      if (p?.id && p.id !== old) throw Error('Plant name and file disagree');
      const good = p?.id === old && Number.isFinite(p.seed);
      displaced.push([src, path.join(d, group, f)]);
      return { good, bytes: good && key !== old ? JSON.stringify({ ...p, id: key }) : bytes };
    });
    if (!pair[0] && !pair[1]) return;
    const best = pair.find(p => p?.good);
    if (!best) throw Error('A plant needs repair');
    const target = path.join(d, 'leaving', key + '.json');
    write(target, best.bytes);
    const previous = pair[0] === best ? pair[1] : pair[0];
    if (previous) write(target + '.bak', previous.bytes);
  }

  fs.mkdirSync(d);
  try {
    fs.mkdirSync(path.join(d, signature));
    for (const name of names) fs.mkdirSync(path.join(d, name));
    write(path.join(d, 'arriving', id + '.json'), JSON.stringify(record));
    // A matching id in the resting place would prevent Bring back from working.
    archive(retired, 'shelf', id, next());
    const oldIds = new Set();
    for (const f of active) {
      if (!/\.json(?:\.bak)?$/i.test(f)) continue;
      if (!one && f.toLowerCase().split('.')[0] !== id) continue;
      if (!file.test(f)) throw Error('A plant needs repair');
      oldIds.add(f.split('.')[0]);
    }
    for (const old of oldIds) {
      const taken = old === id || away.some(f => f.startsWith(old + '.json'));
      archive(garden, 'desk', old, taken ? next() : old);
    }
    const plan = path.join(d, 'plan');
    fs.mkdirSync(plan);
    for (const group of ['arriving', 'leaving']) {
      fs.mkdirSync(path.join(plan, group));
      for (const f of files(path.join(d, group)))
        write(path.join(plan, group, f), fs.readFileSync(path.join(d, group, f)));
    }
    for (const [src, dest] of displaced) move(src, dest);
    move(plan, path.join(d, 'apply'));
    for (const [group, dest] of [['leaving', retired], ['arriving', garden]]) {
      const folder = path.join(d, group);
      for (const f of files(folder)) move(path.join(folder, f), path.join(dest, f));
    }
    move(d, done);
  } catch (e) {
    if (stat(path.join(d, signature))) recoverIntake(garden, retired);
    else fs.rmdirSync(d);
    throw e;
  }
  try { clear(done); } catch { /* finish on the next start */ }
  return id;
}
module.exports = { installPlant, recoverIntake };
