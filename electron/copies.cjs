// All paths come from the system picker. Only this process reads the chosen file.
// Keep the copy in a single file, including its check for accidental damage.
const fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto');
const { okId, readJson } = require('./files.cjs');
const filters = [{ name: 'Wild plant', extensions: ['wildplant'] }];

function files(garden) {
  return new Set(fs.readdirSync(garden).filter(f => /\.json(?:\.bak)?$/i.test(f)).map(f => f.replace(/\.bak$/i, '')));
}
function residents(garden) {
  const rows = [];
  for (const file of files(garden)) {
    const f = path.join(garden, file);
    const p = [readJson(f), readJson(f + '.bak')].find(r => r && okId(r.id) && file === r.id + '.json');
    if (p && okId(p.id) && file === p.id + '.json') rows.push(p);
  }
  return rows.sort((a, b) => a.x - b.x);
}

function copyMenu(garden, command) {
  let list = [];
  try { list = residents(garden); } catch { /* Keep Quit available even if the disk has been unplugged. */ }
  const choose = p => () => command({ copy: p.id });
  const keep = { label: 'Keep a copy of my plant', enabled: !!list.length };
  if (list.length === 1) keep.click = choose(list[0]);
  if (list.length > 1) keep.submenu = list.map((p, i) => ({
    label: (i + 1) + '. ' + (typeof p.name === 'string' && p.name || 'Seedling').replace(/&/g, '&&') + ', day ' + Math.floor(p.days || 0),
    click: choose(p)
  }));
  return [keep, { label: 'Bring my plant here', click: () => command('bring') }];
}

function writeCopy(file, text) {
  if (path.extname(file).toLowerCase() !== '.wildplant') throw Error('Choose a Wild plant file.');
  const tmp = path.join(path.dirname(file), '.' + randomUUID() + '.new');
  const fd = fs.openSync(tmp, 'wx');
  try {
    try { fs.writeFileSync(fd, text, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

async function keep(dialog, win, p) {
  const { encodePlant } = await import('../life/copy.js');
  const text = encodePlant(p);
  const title = (typeof p.name === 'string' && p.name.trim() || 'Seedling').replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 65);
  const picked = await dialog.showSaveDialog(win, {
    title: 'Keep a copy of my plant', defaultPath: 'Wild - ' + title + '.wildplant', filters
  });
  if (picked.canceled || !picked.filePath) return null;
  writeCopy(picked.filePath, text);
  return 'Your plant’s copy is saved.';
}

function readCopy(file, limit) {
  const fd = fs.openSync(file, 'r');
  try {
    const s = fs.fstatSync(fd);
    if (!s.isFile() || !s.size || s.size > limit) throw Error('Invalid size');
    const bytes = Buffer.alloc(s.size);
    let at = 0;
    while (at < bytes.length) {
      const got = fs.readSync(fd, bytes, at, bytes.length - at, null);
      if (!got) throw Error('Incomplete copy');
      at += got;
    }
    if (fs.fstatSync(fd).size !== bytes.length) throw Error('Changing file');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally { fs.closeSync(fd); }
}

async function find(dialog, win, garden, one) {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Bring my plant here', properties: ['openFile'], filters
  });
  if (picked.canceled || !picked.filePaths.length) return null;
  const { decodePlant, MAX_COPY_BYTES } = await import('../life/copy.js');
  const p = decodePlant(readCopy(picked.filePaths[0], MAX_COPY_BYTES));
  const existing = files(garden);
  const replacing = one ? existing.size > 0 : existing.has(p.id + '.json');
  if (replacing) {
    const answer = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Bring it here', 'Cancel'], defaultId: 0, cancelId: 1,
      message: 'Bring ' + (p.name || 'this seedling') + ' here?',
      detail: one ? 'The plant here now will be kept in the resting place.' : 'The version here now will be kept in the resting place. Your other plants will stay where they are.'
    });
    if (answer.response !== 0) return null;
  }
  return p;
}
module.exports = { copyMenu, keep, find, readCopy, writeCopy };
