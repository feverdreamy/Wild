// Wild, main process. One see-through window over the desktop, behind other windows, that lets clicks
// through everywhere except on a plant. Plants are saved as small files in "My garden".
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, shell, session, powerMonitor, dialog } = require('electron');
const path = require('node:path'), fs = require('node:fs'), { execFile } = require('node:child_process');
const { okId, readJson, writeSafe, jsonIn, readGarden, keepCopy, move, putAway } = require('./files.cjs');
const copies = require('./copies.cjs');
const { installPlant, recoverIntake } = require('./intake.cjs');
const SRC = path.join(__dirname, '..');
// Which Wild this is, from package.json: `one` has a single plant for life, `installed` keeps its plants in the user's own folder instead of beside the program.
// `code` is the page where its source is, for the questions page; without it nothing there leads anywhere.
const { one: ONE = false, installed = false, name: NAME = 'Wild', code: CODE = '' } = require('../package.json').wild || {};
app.setName(NAME); app.setAppUserModelId(ONE ? 'wild.one' : 'wild.garden');
const ROOT = installed ? app.getPath('userData') : path.join(SRC, '..');
const GARDEN = path.join(ROOT, 'My garden');
const DATA = path.join(ROOT, 'data'), RETIRED = path.join(GARDEN, 'retired'), PICTURES = installed ? path.join(app.getPath('pictures'), NAME) : path.join(ROOT, 'Pictures');
for (const d of [GARDEN, DATA, RETIRED]) fs.mkdirSync(d, { recursive: true });
app.setPath('userData', DATA);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.argv.includes('--at-startup')) app.setLoginItemSettings({ openAtLogin: true });      // chosen in the setup
if (!app.requestSingleInstanceLock() || process.argv.includes('--quit')) app.exit(0);      // the one that is open hears of it, see second-instance

const SETTINGS = path.join(DATA, 'settings.json');
const settings = { front: false, hear: true, sounds: true, screenId: null, size: 1, reaction: 1, pace: 1, ...readJson(SETTINGS) };
const saveSettings = () => { try { writeSafe(SETTINGS, JSON.stringify(settings, null, 1)); } catch (e) { console.error(e.message); } };

let asleep = false, locked = false, graphicsPrompt = false, lastRestore = -Infinity;
const onBattery = () => { try { return powerMonitor.isOnBatteryPower(); } catch { return false; } };
const awake = () => !hidden && !locked && !asleep;
let win, tray, close = false, ignoring = true, quitting = false, hidden = false, desktopHwnd = 0, shown = false, leftAt = 0;
const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
const placeOf = d => [d.bounds.x, d.bounds.y, d.size.width, d.size.height].join();
// a screen can come back from sleep with another id, so its place is remembered too
const display = () => { const all = screen.getAllDisplays(); return all.find(d => d.id === settings.screenId) || (settings.screenId != null && all.find(d => placeOf(d) === settings.screenAt)) || screen.getPrimaryDisplay(); };
const area = () => display().workArea;

// Ties the window to the desktop itself: it stays visible on Win+D and can be put back underneath other windows.
// If Windows doesn't answer (a busy sign-in, Explorer restarting) it is asked again, less and less often.
let asking = false, tries = 0, askAgain = 0;
function anchor(then) {
  if (asking) return; asking = true; clearTimeout(askAgain);
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE(0).toString();
  const cs = `[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindow(string a,string b);[DllImport("user32.dll",EntryPoint="SetWindowLongPtrW")]public static extern IntPtr Own(IntPtr h,int i,IntPtr v);[DllImport("user32.dll")]public static extern bool SetWindowPos(IntPtr h,IntPtr a,int x,int y,int c,int d,uint f);`;
  const ps = `Add-Type -Namespace W -Name U -MemberDefinition '${cs}'; $d=[W.U]::FindWindow('Progman',[NullString]::Value); $h=[IntPtr]${hwnd}; ${settings.front ? '' : '[void][W.U]::Own($h,-8,$d); [void][W.U]::SetWindowPos($h,[IntPtr]1,0,0,0,0,0x13);'} $d.ToInt64()`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
    asking = false; desktopHwnd = Number(String(out).trim()) || 0; if (err) console.error('anchor: ' + err.message);
    if (desktopHwnd) { tries = 0; sink(); } else if (!settings.front) askAgain = setTimeout(anchor, [2, 5, 15, 60][Math.min(3, tries++)] * 1000); then?.();
  });
}
function settle() {                                 // the right depth for the mode we are in
  if (!win || win.isDestroyed()) return;
  if (close) { win.setFocusable(true); win.setAlwaysOnTop(true, 'floating'); win.moveTop(); win.focus(); return; }
  win.setFocusable(false); win.setSkipTaskbar(true);
  if (settings.front) win.setAlwaysOnTop(true, 'floating');
  else { win.setAlwaysOnTop(false); if (desktopHwnd) { try { win.moveAbove(`window:${desktopHwnd}:0`); } catch { anchor(); } } else anchor(); }
}
// moveAbove also shows a window, so never for one that is hidden or not shown yet
function sink() { if (!win || win.isDestroyed() || !shown || hidden || close || settings.front || !desktopHwnd) return; try { win.moveAbove(`window:${desktopHwnd}:0`); } catch { desktopHwnd = 0; anchor(); } }
function setClose(on) { if (close === on) return; close = on; setIgnoring(!on); settle(); }
function setIgnoring(v) { if (ignoring === v || !win || win.isDestroyed()) return; ignoring = v; win.setIgnoreMouseEvents(v); }
function show() { hidden = false; win.showInactive(); if (!close) setIgnoring(true); settle(); send('awake', awake()); }
function hide() { hidden = true; if (close) { setClose(false); send('command', 'leave'); } win.hide(); send('awake', false); }
/** The page has gone or starts again: nothing is under the pointer and no close look is open. */
function calm() { setClose(false); setIgnoring(true); }
/** The flower by the clock. A close look that lies behind another window comes to the front first. */
function trayClick() { if (hidden) show(); else if (close && Date.now() - leftAt > 400) { win.show(); settle(); } else hide(); }

/** How strongly the plants answer to music. 0 turns the hearing off, 1 is how they come. */
const MUSIC = [['Off', 0], ['A little', .5], ['Standard', 1], ['Strong', 1.75], ['Full bloom', 2.5]];
const musicNow = () => settings.hear ? settings.reaction : 0;
settings.reaction = MUSIC.slice(1).reduce((a, b) => Math.abs(b[1] - settings.reaction) < Math.abs(a[1] - settings.reaction) ? b : a)[1];      // always one of them
if (![0.5, 1, 3, 12].includes(settings.pace)) settings.pace = 1;
function setMusic(v) { if (!MUSIC.some(m => m[1] === v)) return; settings.hear = v > 0; if (v) settings.reaction = v; saveSettings(); send('settings', settings); }

function menu() {
  const set = (k, v) => { settings[k] = v; saveSettings(); send('settings', settings); };
  const pick = (label, key, opts) => ({ label, submenu: opts.map(([l, v]) => ({ label: l, type: 'radio', checked: settings[key] === v, click: () => set(key, v) })) });
  const away = putAway(RETIRED), back = a => ({ label: a.name, click: () => bringBack(a.id) }), startup = app.isPackaged || /Wild[^\\/]*\.exe$/i.test(process.execPath), garden = ONE ? 'plant' : 'garden';
  return Menu.buildFromTemplate([
    ...(ONE ? [] : [{ label: 'Plant a new seed', click: () => { show(); send('command', 'seed'); } },
    { label: 'Bring back a plant', enabled: away.length > 0, submenu: away.length ? [...away.slice(0, 30).map(back), ...away.length > 30 ? [{ label: 'Older', submenu: away.slice(30).map(back) }] : []] : undefined }]),
    { label: `${hidden ? 'Show' : 'Hide'} the ${garden}`, click: () => hidden ? show() : hide() },
    { type: 'separator' },
    { label: 'Dancing to music', submenu: MUSIC.map(([l, v]) => ({ label: l, type: 'radio', checked: musicNow() === v, click: () => setMusic(v) })) },
    { label: 'Sounds', type: 'checkbox', checked: settings.sounds, click: i => set('sounds', i.checked) },
    { type: 'separator' },
    pick(ONE ? 'How fast it grows' : 'How fast they grow', 'pace', [['Slowly', 0.5], ['Normally', 1], ['Quickly', 3], ['Very quickly', 12]]),
    pick('Plant size', 'size', [['Small', 0.7], ['Medium', 1], ['Large', 1.4], ['Very large', 1.9]]),
    { label: 'Keep in front of other windows', type: 'checkbox', checked: settings.front, click: i => { set('front', i.checked); if (i.checked) settle(); else { win.setAlwaysOnTop(false); anchor(); } } },
    { label: 'Screen', submenu: screen.getAllDisplays().map((d, i) => ({ label: `${i + 1}: ${d.size.width} x ${d.size.height}${d.id === screen.getPrimaryDisplay().id ? ' (main)' : ''}`, type: 'radio', checked: display().id === d.id, click: () => { settings.screenAt = placeOf(d); set('screenId', d.id); win.setBounds(area()); } })) },
    ...(startup ? [{ label: 'Open when Windows starts', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) }] : []),
    { type: 'separator' },
    ...copies.copyMenu(GARDEN, command => { if (hidden) show(); send('command', command); }),
    { type: 'separator' },
    { label: 'Open the pictures folder', click: () => { fs.mkdirSync(PICTURES, { recursive: true }); shell.openPath(PICTURES); } },
    { label: `Open the ${garden} folder`, click: () => shell.openPath(GARDEN) },
    { type: 'separator' },
    { label: 'Questions and answers', click: questions },
    { label: `Quit ${NAME}`, click: () => app.quit() },
  ]);
}

let faq;
/** Questions and answers, in an ordinary window. The one link in it opens in the browser; Wild itself never goes online. */
function questions() {
  if (faq && !faq.isDestroyed()) { faq.show(); return faq.focus(); }
  faq = new BrowserWindow({ width: 640, height: 780, minWidth: 420, minHeight: 360, title: NAME, backgroundColor: '#1a1d1c', show: false, autoHideMenuBar: true, icon: path.join(SRC, 'icon.png'), webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  faq.setMenu(null); faq.webContents.setWindowOpenHandler(({ url }) => { if (CODE && url === CODE) shell.openExternal(CODE); return { action: 'deny' }; }); faq.webContents.on('will-navigate', e => e.preventDefault());
  faq.loadFile(path.join(SRC, 'questions.html'), { query: { ...(ONE ? { one: 1 } : {}), ...(CODE ? { code: CODE } : {}) } }); faq.once('ready-to-show', () => faq.show());
}

// A transparent page has nowhere to put an error when the graphics card gives up.
async function graphicsProblem(software = false) {
  if (graphicsPrompt || quitting || !win || win.isDestroyed()) return;
  graphicsPrompt = true;
  const retry = () => { graphicsPrompt = false; if (!quitting && !win.isDestroyed()) win.reload(); };
  try {
    calm();
    const answer = await dialog.showMessageBox({
      type: 'warning', title: NAME, buttons: ['Try again', 'Quit'], defaultId: 0, cancelId: 1,
      message: ONE ? 'Wild couldn’t draw your plant.' : 'Wild couldn’t draw the garden.',
      detail: software ? 'Windows isn’t using your graphics card. Check for a display update in Windows Update, then try again. Your saved files are still here.' : 'Your saved files are still here. If this keeps happening, look for a display update in Windows Update.'
    });
    if (answer.response === 0) return retry();
  } catch { dialog.showErrorBox(NAME, 'Wild couldn’t draw the garden. Check for a display update in Windows Update.'); }
  app.quit();
}

function create() {
  session.defaultSession.setPermissionRequestHandler((_w, perm, cb) => cb(['media', 'display-capture'].includes(perm)));
  session.defaultSession.setSpellCheckerEnabled(false);      // it would fetch its dictionary
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, cb) => cb({ cancel: true }));   // never goes online
  // System sound only comes attached to a picture. The picture is this app's own page, dropped at once: a picture of the screen keeps being taken even after it is dropped, and costs a whole processor core.
  session.defaultSession.setDisplayMediaRequestHandler((_r, cb) => cb({ video: win.webContents.mainFrame, audio: 'loopback' }));
  win = new BrowserWindow({
    ...area(), title: NAME, transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false, thickFrame: false, roundedCorners: false,
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, show: false, enableLargerThanScreen: true,
    icon: path.join(SRC, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.setMenu(null); win.setIgnoreMouseEvents(true); anchor();                      // where the pointer is comes from the slow poll below, so no hook sits on the mouse of the whole PC
  win.loadFile(path.join(SRC, 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  let crashes = 0;
  win.webContents.on('render-process-gone', (_e, d) => {
    console.error('page stopped: ' + d.reason); calm(); if (quitting) return;
    if (crashes++ < 3) { setTimeout(() => win.reload(), 1200); setTimeout(() => crashes = Math.max(0, crashes - 1), 3600000); }
    else { crashes = 0; graphicsProblem(); }
  });
  win.webContents.on('did-start-loading', calm);
  // another program was chosen: the close look waits at the back, and comes to the front when it is clicked
  win.on('blur', () => { leftAt = Date.now(); if (!close || hidden) return; win.setAlwaysOnTop(false); if (desktopHwnd) try { win.moveAbove(`window:${desktopHwnd}:0`); } catch { } }); win.on('focus', () => { if (close && !hidden) { win.setAlwaysOnTop(true, 'floating'); win.moveTop(); } });
  win.on('query-session-end', () => { win.webContents.executeJavaScript('window.saveAll && window.saveAll()').catch(() => {}); });
  win.on('close', e => { if (!quitting) { e.preventDefault(); hide(); } });
  // A slow poll of the pointer, so a plant swaying under a still cursor is noticed too.
  let lx = 0, ly = 0;
  setInterval(() => { if (hidden || win.isDestroyed() || !win.isVisible()) return; const p = screen.getCursorScreenPoint(), b = win.getBounds(); if (p.x === lx && p.y === ly) return; lx = p.x; ly = p.y; send('pointer', { x: p.x - b.x, y: p.y - b.y }); }, 40);
  screen.on('display-metrics-changed', () => win.setBounds(area()));
  screen.on('display-removed', () => win.setBounds(area())); screen.on('display-added', () => win.setBounds(area()));
  // Windows may wake while still locked. Keep both painting and listening asleep until the desk is back.
  powerMonitor.on('lock-screen', () => { locked = true; send('awake', false); });
  powerMonitor.on('unlock-screen', () => { locked = false; send('awake', awake()); });
  powerMonitor.on('suspend', () => { asleep = true; send('awake', false); });
  powerMonitor.on('resume', () => { asleep = false; send('power', onBattery()); send('awake', awake()); });
  powerMonitor.on('on-ac', () => send('power', false));
  powerMonitor.on('on-battery', () => send('power', true));
  setInterval(() => send('away', powerMonitor.getSystemIdleTime()), 5000);
  // "Show desktop" and back lifts everything the desktop owns above the other windows, so keep dropping back down
  setInterval(sink, 1000);
  tray = new Tray(nativeImage.createFromPath(path.join(SRC, 'tray.png'))); tray.setToolTip(NAME);
  tray.on('click', trayClick); tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

const mine = e => e.sender === win?.webContents; let newSeed = process.argv.includes('--new-seed');
let incoming = null, arriving = null, picking = false, recovering = false;
ipcMain.handle('keep-plant', async (e, p) => {
  if (!mine(e) || picking || arriving || recovering) return null;
  picking = true;
  try { return await copies.keep(dialog, win, p); }
  catch { return 'Wild couldn’t save a copy there. Your plant is still here.'; }
  finally { picking = false; }
});
ipcMain.handle('find-plant', async e => {
  if (!mine(e) || picking || arriving || recovering) return null;
  picking = true; incoming = null;
  try {
    const p = await copies.find(dialog, win, GARDEN, ONE);
    if (!p || quitting) return null;
    incoming = p;
    return { id: p.id, pot: p.pot, x: p.x, lift: p.lift };
  } catch { return { message: 'That file doesn’t look like a Wild plant copy. Nothing has changed.' }; }
  finally { picking = false; }
});
// A file is validated once. Only its place on a crowded desktop can come from the page.
ipcMain.handle('bring-plant', (e, id, x) => {
  if (!mine(e) || picking || arriving || recovering || quitting || !incoming) return false;
  const p = incoming; incoming = null;
  if (p.id !== id) return false;
  if (!ONE && Number.isFinite(x) && x > 0 && x < 1) p.x = x;
  if (ONE) p.met = true;
  p.seen = Date.now();          // time in the copy is a pause, not months without water
  try {
    keepCopy(GARDEN, DATA);
    arriving = installPlant(GARDEN, RETIRED, p, ONE);
  } catch {
    try { recoverIntake(GARDEN, RETIRED); } catch { recovering = true; }
    return false;
  }
  // The old page saves on the way out. Ignore those last writes until the new page has read the files.
  setImmediate(() => { if (!quitting && !win.isDestroyed()) win.reload(); });
  return true;
});
ipcMain.handle('load', e => {
  if (!mine(e)) return null;
  incoming = null; recovering = true;
  try { recoverIntake(GARDEN, RETIRED); } catch { throw Error('Wild couldn’t finish bringing a plant here. Please close it and try again.'); }
  const brought = arriving; arriving = null; recovering = false;
  keepCopy(GARDEN, DATA); let plants = readGarden(GARDEN), again = false;
  // the setup was asked to begin with a new seed: the plant that is here is put away, never thrown away
  if (ONE && newSeed) { newSeed = false; for (const p of plants) if (okId(p.tries[0]?.id)) try { move(p.tries[0].id, GARDEN, RETIRED); } catch (x) { console.error('away: ' + x.message); } plants = readGarden(GARDEN); again = !plants.length; }
  return { one: ONE, settings, music: MUSIC, plants, brought, fresh: !plants.length && (again || !jsonIn(RETIRED).length) };
});
ipcMain.handle('save', (e, p) => { if (!mine(e) || arriving || recovering || !p || !okId(p.id)) return false; keepCopy(GARDEN, DATA); writeSafe(path.join(GARDEN, p.id + '.json'), JSON.stringify(p)); return true; });
ipcMain.handle('retire', (e, id) => { if (!mine(e) || arriving || recovering || !okId(id)) return false; return move(id, GARDEN, RETIRED); });      // moved, never deleted
function bringBack(id) { if (arriving || recovering || picking) return; try { if (fs.existsSync(path.join(GARDEN, id + '.json'))) return show(); move(id, RETIRED, GARDEN); const full = path.join(GARDEN, id + '.json'); show(); send('command', { back: [readJson(full), readJson(full + '.bak')].filter(Boolean) }); } catch (e) { console.error('back: ' + e.message); } }
ipcMain.handle('picture', async (e, name, bytes) => {
  if (!mine(e)) return null; fs.mkdirSync(PICTURES, { recursive: true }); const d = new Date(), two = n => String(n).padStart(2, '0');
  const f = path.join(PICTURES, (String(name).replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 80) || 'Plant') + ` ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.png`);
  await fs.promises.writeFile(f, Buffer.from(bytes)); return f;
});
// Save only a finished, silent film. Never replace an earlier export.
ipcMain.handle('film', async (e, name, bytes) => {
  if (!mine(e) || !ArrayBuffer.isView(bytes) || bytes.byteLength < 32 || bytes.byteLength > 64 * 1024 * 1024) return null;
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.toString('ascii', 4, 8) !== 'ftyp') return null;
  const title = (String(name).replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 70).replace(/^[. ]+|[. ]+$/g, '') || 'Plant');
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const stamp = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-') + ' ' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join('.');
  await fs.promises.mkdir(PICTURES, { recursive: true });
  for (let i = 0; i < 100; i++) {
    const file = path.join(PICTURES, 'Wild - ' + title + ' ' + stamp + (i ? ' (' + i + ')' : '') + '.mp4');
    let handle;
    try {
      handle = await fs.promises.open(file, 'wx');
      await handle.writeFile(data);
      await handle.sync();
      await handle.close();
      return file;
    } catch (err) {
      if (!handle && err.code === 'EEXIST') continue;
      if (handle) { await handle.close().catch(() => {}); await fs.promises.unlink(file).catch(() => {}); }
      throw err;
    }
  }
  return null;
});
ipcMain.on('show-picture', (e, f) => { if (mine(e) && path.dirname(path.resolve(String(f))) === path.resolve(PICTURES)) shell.showItemInFolder(path.resolve(String(f))); });
ipcMain.on('battery', e => { e.returnValue = mine(e) && onBattery(); });
ipcMain.on('graphics-problem', (e, software) => { if (mine(e)) graphicsProblem(software === true); });
ipcMain.on('reload', e => {
  if (!mine(e) || graphicsPrompt || quitting) return;
  if (performance.now() - lastRestore < 60000) return graphicsProblem();
  lastRestore = performance.now();
  win.reload();
});
ipcMain.on('hit', (e, on) => { if (mine(e) && !close) setIgnoring(!on); });
ipcMain.on('close-look', (e, on) => { if (mine(e)) setClose(!!on); });
ipcMain.on('music', (e, v) => { if (mine(e)) setMusic(v); });
ipcMain.on('hide', e => { if (mine(e)) hide(); });
ipcMain.on('menu', e => { if (mine(e) && tray) tray.popUpContextMenu(menu()); });
// Shown once it is tied to the desktop, so it never flashes up over other windows; after three seconds it is shown anyway.
function reveal() { if (shown || hidden || win.isDestroyed()) return; shown = true; win.showInactive(); settle(); sink(); }
ipcMain.on('ready', e => { if (!mine(e)) return; if (!shown) { if (desktopHwnd || settings.front) reveal(); else { const t = setInterval(() => { if (desktopHwnd) { clearInterval(t); reveal(); } }, 60); setTimeout(() => { clearInterval(t); reveal(); }, 3000); } } });

// Graphics teardown can keep a closed app alive for 10 to 20 seconds, so hide, flush and end.
function end(code = 0) { try { app.releaseSingleInstanceLock(); if (win && !win.isDestroyed()) win.hide(); session.defaultSession.flushStorageData(); } catch {} process.exitCode = code; setTimeout(() => process.kill(process.pid, 'SIGKILL'), 150); }
app.on('second-instance', (_e, argv) => argv.includes('--quit') ? app.quit() : win && show());      // its shortcut brings it back; the setup asks it to close
// Give the page a moment to save every plant before going.
app.on('before-quit', e => { e.preventDefault(); if (quitting === 'now') return; quitting = 'now'; win?.hide(); Promise.race([win.webContents.executeJavaScript('window.saveAll && window.saveAll()').catch(() => {}), new Promise(r => setTimeout(r, 1500))]).then(() => end()); });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(create);
