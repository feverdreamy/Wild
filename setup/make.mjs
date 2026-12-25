// Makes the two setup files for Windows, each one file that needs nothing else:
//   Wild-Setup.exe       the whole garden
//   Wild-One-Setup.exe   a single plant, for life
// node setup/make.mjs [folder with Electron] [where to]      It uses only what comes with Windows and Node.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, '..'), [runtime = path.join(SRC, 'node_modules/electron/dist'), out = path.join(SRC, 'dist')] = process.argv.slice(2).map(p => path.resolve(p));
const pack = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8')), NET = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319'), csc = (...a) => execFileSync(path.join(NET, 'csc.exe'), ['/nologo', '/optimize+', '/platform:x64', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
const fetch = path.join(SRC, 'node_modules/electron/install.js'), find = () => ['electron.exe', 'Wild.exe'].map(f => path.join(runtime, f)).find(f => fs.existsSync(f));
if (!find() && !process.argv[2] && fs.existsSync(fetch)) execFileSync(process.execPath, [fetch], { stdio: 'inherit' });      // newer Electrons bring their program only when it is first needed
const exe = find(); if (!exe) throw new Error('no Electron in ' + runtime + '. Run npm install first.');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wild-setup-')); fs.mkdirSync(out, { recursive: true });
const own = ['app.js', 'index.html', 'questions.html', 'ui.css', 'icon.ico', 'icon.png', 'tray.png', 'LICENSE', 'electron', 'life', 'stage', 'vendor'];
const about = (f, name, what) => { fs.writeFileSync(f, `using System.Reflection;[assembly:AssemblyTitle("${what}")][assembly:AssemblyProduct("${name}")][assembly:AssemblyCompany("Wild")][assembly:AssemblyCopyright("MIT License")][assembly:AssemblyVersion("${pack.version}.0")][assembly:AssemblyFileVersion("${pack.version}.0")]`); return f; };
try {
  const dress = path.join(work, 'Dress.exe'); csc('/out:' + dress, path.join(HERE, 'Dress.cs'));
  for (const [name, file, one] of [['Wild', 'Wild-Setup.exe', false], ['Wild One', 'Wild-One-Setup.exe', true]]) {
    const dir = path.join(work, one ? 'one' : 'all'), app = path.join(dir, 'resources/app'), at = f => path.join(work, (one ? 'one-' : 'all-') + f);
    // Electron without what is never used here: other languages, its sample program, the drawing of web pages without a graphics card
    fs.cpSync(runtime, dir, { recursive: true, filter: f => { const r = path.relative(runtime, f).replaceAll('\\', '/'); return !/^resources\/(app|default_app\.asar)/.test(r) && !(r.startsWith('locales/') && r !== 'locales/en-US.pak'); } });
    fs.renameSync(path.join(dir, path.basename(exe)), path.join(dir, name + '.exe')); fs.mkdirSync(app, { recursive: true });
    for (const f of own) fs.cpSync(path.join(SRC, f), path.join(app, f), { recursive: true });
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: one ? 'wild-one' : 'wild', version: pack.version, type: 'module', main: 'electron/main.cjs', wild: { installed: true, name, one, ...(pack.wild?.code ? { code: pack.wild.code } : {}) } }, null, 2));
    // the program wears its own name and flower
    const face = at('face.exe'), empty = at('empty.cs'); fs.writeFileSync(empty, 'static class P{static void Main(){}}'); csc('/out:' + face, '/win32icon:' + path.join(SRC, 'icon.ico'), empty, about(at('face.cs'), name, name)); execFileSync(dress, [face, path.join(dir, name + '.exe')], { stdio: 'inherit' });
    const zip = at('app.zip'); execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${dir}','${zip}','Optimal',$false,(New-Object Text.UTF8Encoding))`], { stdio: 'inherit' });
    const info = at('info.txt'), stub = at('setup.exe'), refs = ['System.dll', 'System.Core.dll', 'System.Xaml.dll', 'System.Windows.Forms.dll', 'System.IO.Compression.dll', 'WPF/WindowsBase.dll', 'WPF/PresentationCore.dll', 'WPF/PresentationFramework.dll', 'WPF/UIAutomationTypes.dll', 'WPF/UIAutomationProvider.dll']; fs.writeFileSync(info, `${name}|${pack.version}|${one ? 1 : 0}`);
    csc('/target:winexe', '/out:' + stub, '/win32icon:' + path.join(SRC, 'icon.ico'), '/win32manifest:' + path.join(HERE, 'setup.manifest'), ...refs.map(r => '/r:' + path.join(NET, r)), `/resource:${info},info`, `/resource:${path.join(HERE, one ? 'one.jpg' : 'garden.jpg')},picture`, `/resource:${path.join(SRC, 'icon.png')},face`, path.join(HERE, 'Setup.cs'), about(at('about.cs'), name, name + ' Setup'));
    // the setup, then the packed program, then how long that is, what it adds up to, and a mark
    const body = fs.readFileSync(zip), size = Buffer.alloc(8), to = path.join(out, file); size.writeBigInt64LE(BigInt(body.length)); fs.writeFileSync(to, Buffer.concat([fs.readFileSync(stub), body, size, createHash('sha256').update(body).digest(), Buffer.from('WILD-PACKED-HERE')]));
    console.log(`${to}  ${(fs.statSync(to).size / 1048576).toFixed(0)} MB`);
  }
} finally { fs.rmSync(work, { recursive: true, force: true }); }
