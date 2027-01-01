const { app, BrowserWindow, WebContentsView, ipcMain, globalShortcut, protocol, net, session, Tray, Menu, nativeImage, shell, dialog } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), { pathToFileURL } = require('url');
const { createServer } = require('./server/server.js'), apps = require('./apps.js'), cable = require('./cable.js'), { createHook, parse } = require('./hook.js'), { createPresence } = require('./presence.js');

if (process.env.CHEMBOARD_DATA) app.setPath('userData', process.env.CHEMBOARD_DATA);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('app.chemboard.desktop');
protocol.registerSchemesAsPrivileged([{ scheme: 'chem', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const DATA = app.getPath('userData'), OWN = path.join(DATA, 'sounds'), STATE = path.join(DATA, 'chemboard.json');
fs.mkdirSync(OWN, { recursive: true });
// Die portable EXE entpackt sich in einen Temp-Ordner. Für den Autostart zählt die Datei, die du angeklickt hast.
const LOGIN = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] };
let win, tray, quitting = false, toTray = false, host = null;

function writeState(json) { fs.writeFileSync(STATE + '.tmp', json); if (fs.existsSync(STATE)) fs.copyFileSync(STATE, STATE + '.bak'); fs.renameSync(STATE + '.tmp', STATE); }
function readState() { for (const f of [STATE, STATE + '.bak']) try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} return null; }
const ownFile = f => { if (!/^[a-z0-9]{8,40}\.[a-z0-9]{2,5}$/.test(f)) throw new Error('Ungültiger Dateiname'); return path.join(OWN, f); };
const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
const tell = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 940, minHeight: 620, backgroundColor: '#0f434d', title: 'Chemboard', icon: path.join(__dirname, 'assets/icon.png'), show: false,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b333c', symbolColor: '#f1fbe6', height: 52 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setMenu(null);
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); else win.minimize(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', e => { if (toTray && !quitting) { e.preventDefault(); win.hide(); } });
  win.loadURL('chem://app/renderer/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); hook.close(); presence.close(); if (host) host.srv.close(); });
  app.whenReady().then(() => {
    protocol.handle('chem', req => {
      const u = new URL(req.url), f = path.normalize(path.join(__dirname, decodeURIComponent(u.pathname)));
      if (u.host !== 'app' || !/^[\\/](renderer|assets)[\\/]/.test(f.slice(__dirname.length)) || !f.startsWith(__dirname)) return new Response('', { status: 404 });
      return net.fetch(pathToFileURL(f).toString());
    });
    const mine = wc => wc && wc.getURL().startsWith('chem://app/');
    session.defaultSession.setPermissionRequestHandler((wc, p, cb) => cb(mine(wc) && ['media', 'speaker-selection', 'display-capture'].includes(p)));
    session.defaultSession.setPermissionCheckHandler((wc, p) => (!wc || mine(wc)) && ['media', 'speaker-selection', 'display-capture'].includes(p));
    // Ton eines Programms abgreifen. Das Bild ist Pflicht, wird aber sofort verworfen: Es ist nur das eigene Fenster.
    session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
      const audio = musicTarget; musicTarget = null;
      if (!audio || !req.frame || !req.frame.url.startsWith('chem://app/')) { try { cb(null); } catch {} return; }
      cb({ video: req.frame, audio });
    });
    createWindow();
  });
}

const handle = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith('chem://app/')) return { error: 'Nicht erlaubt' };
  try { return await fn(...a); } catch (err) { return { error: err.message }; }
});
handle('state:load', () => readState());
handle('state:save', json => { JSON.parse(json); writeState(json); return true; });
ipcMain.on('state:saveSync', (e, json) => { if (e.senderFrame.url.startsWith('chem://app/')) try { JSON.parse(json); writeState(json); } catch {} e.returnValue = true; });
handle('own:add', (bytes, ext) => { const f = crypto.randomBytes(10).toString('hex') + '.' + (/^[a-z0-9]{2,5}$/.test(ext) ? ext : 'bin'); fs.writeFileSync(ownFile(f), Buffer.from(bytes)); return f; });
handle('own:read', f => fs.readFileSync(ownFile(f)));
handle('own:delete', f => { fs.rmSync(ownFile(f), { force: true }); return true; });
handle('app:info', () => ({ version: app.getVersion(), autostart: app.getLoginItemSettings(LOGIN).openAtLogin }));
handle('autostart', on => { app.setLoginItemSettings({ ...LOGIN, openAtLogin: !!on }); return true; });

// ---- Sicherung: eine Datei mit Kopf (JSON) und allen eigenen Sounds dahinter
handle('backup', async json => {
  const d = JSON.parse(json), day = new Date().toISOString().slice(0, 10);
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `Chemboard ${day}.chemboard`), filters: [{ name: 'Chemboard-Sicherung', extensions: ['chemboard'] }] });
  if (!filePath) return null;
  d.files = []; const list = d.own.filter(s => fs.existsSync(ownFile(s.file))); d.own = list;
  for (const s of list) d.files.push([s.file, fs.statSync(ownFile(s.file)).size]);
  const head = Buffer.from(JSON.stringify(d)), size = Buffer.alloc(4), fd = fs.openSync(filePath, 'w'); size.writeUInt32BE(head.length);
  try { fs.writeSync(fd, 'CHEMBRD1'); fs.writeSync(fd, size); fs.writeSync(fd, head); for (const s of list) fs.writeSync(fd, fs.readFileSync(ownFile(s.file))); } finally { fs.closeSync(fd); }
  return path.basename(filePath);
});
handle('restore', async () => {
  const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Chemboard-Sicherung', extensions: ['chemboard'] }] });
  if (!filePaths[0]) return null;
  const bad = new Error('Das ist keine Chemboard-Sicherung, oder die Datei ist beschädigt.'), fd = fs.openSync(filePaths[0], 'r'), total = fs.fstatSync(fd).size;
  const read = n => { const b = Buffer.alloc(n); if (fs.readSync(fd, b, 0, n) !== n) throw bad; return b; };
  try {
    if (read(8).toString() !== 'CHEMBRD1') throw bad; const n = read(4).readUInt32BE(); if (n > total) throw bad;
    let d; try { d = JSON.parse(read(n)); } catch { throw bad; }
    if (![d.own, d.boards, d.mixes, d.files].every(Array.isArray)) throw bad;
    for (const [f, len] of d.files) { if (!(len >= 0 && len <= total)) throw bad; const b = read(len), to = ownFile(f); if (!fs.existsSync(to)) fs.writeFileSync(to, b); }
    const names = new Set(d.files.map(x => x[0])), text = v => String(v || '').slice(0, 60);
    return { own: d.own.filter(s => names.has(s.file)).map(s => ({ ...s, id: text(s.id), name: text(s.name), cat: text(s.cat) })), boards: d.boards, mixes: d.mixes, over: d.over || {}, vkeys: d.vkeys || {}, keys: d.keys || {} };
  } finally { fs.closeSync(fd); }
});
handle('own:folder', () => shell.openPath(OWN));
handle('open:help', which => shell.openExternal({ mic: 'ms-settings:privacy-microphone', sound: 'ms-settings:sound' }[which] || 'https://vb-audio.com/Cable/'));
handle('open:recording', () => { // klassisches Fenster „Sound“, Reiter „Aufnahme“
  if (process.platform === 'win32') require('child_process').spawn('rundll32.exe', ['shell32.dll,Control_RunDLL', 'mmsys.cpl,,1'], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  return true;
});
handle('cable:install', shown => { show(); return cable.install({ get: (u, o) => net.fetch(u, o), show: shown === true, step: s => tell('cable', s) }); });
handle('cable:wanted', () => cable.wanted(path.dirname(process.execPath)));
const presence = createPresence(on => tell('presence', on));
handle('presence', text => { presence.set(typeof text === 'string' ? text.slice(0, 120) : null); return true; });

// ---- Musik aus anderen Programmen. „applicationLoopback:PID“ nimmt unter Windows nur dieses Programm auf.
let musicTarget = null;
handle('music:apps', () => apps.list());
handle('music:connect', async pid => {
  if (pid !== 'all' && !(Number.isInteger(pid) && pid > 4)) throw new Error('Dieses Programm gibt es nicht mehr.');
  musicTarget = pid === 'all' ? 'loopbackWithoutChrome' : 'applicationLoopback:' + pid;
  await win.webContents.executeJavaScript('window.dispatchEvent(new Event("chem-music"))', true); // als Nutzeraktion, sonst lehnt Chromium ab
  return true;
});
handle('music:alive', pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } });
// Zwei Wege: F-Tasten, Nummernblock und Strg/Alt-Kombis gehören Chemboard allein, alle anderen („raw:…“) werden nur mitgehört.
const hook = createHook(id => { if (!(mi && win && win.isFocused() && mi.webContents.isFocused())) tell('rawkey', id); }); // nicht beim Tippen auf MyInstants
handle('hotkeys:learn', () => { globalShortcut.unregisterAll(); return hook.learn(); });
handle('hotkeys:last', () => hook.last());
handle('hotkeys', map => { // { Taste: Aktion } → Liste belegter Tasten
  globalShortcut.unregisterAll(); const bad = [], all = Object.entries(map), raw = all.filter(([k]) => parse(k)), own = all.filter(([k]) => !parse(k));
  if (!hook.set(Object.fromEntries(raw), own.map(x => x[0]))) bad.push(...raw.map(x => x[0]));
  for (const [acc, id] of own) { let ok = false; try { ok = globalShortcut.register(acc, () => tell('hotkey', id)); } catch {} if (!ok) bad.push(acc); }
  return bad;
});
handle('tray', on => {
  toTray = !!on;
  if (on && !tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets/icon.png')).resize({ width: 16, height: 16 })); tray.setToolTip('Chemboard');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Chemboard öffnen', click: show }, { label: 'Mikro an/aus', click: () => tell('hotkey', 'mute') }, { label: 'Sounds stoppen', click: () => tell('hotkey', 'stop') }, { type: 'separator' }, { label: 'Beenden', click: () => app.quit() }])); tray.on('click', show);
  } else if (!on && tray) { tray.destroy(); tray = null; }
  return true;
});

// ---- MyInstants: die echte Seite läuft stumm in einem abgeschotteten Fenster,
//      jeder dort gestartete Sound wird an die Chemboard-Engine übergeben.
const MI = new URL(process.env.CHEMBOARD_MYINSTANTS || 'https://www.myinstants.com');
const miHost = h => h === MI.host || (MI.protocol === 'https:' && h === 'myinstants.com');
const miSound = u => { try { const x = new URL(u); return x.protocol === MI.protocol && miHost(x.host) && x.pathname.startsWith('/media/sounds/') ? x.href : null; } catch { return null; } };
let mi;
function miView() {
  if (mi) return mi;
  const ses = session.fromPartition('persist:myinstants');
  ses.setPermissionRequestHandler((_, __, cb) => cb(false)); ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', e => e.preventDefault());
  mi = new WebContentsView({ webPreferences: { session: ses, preload: path.join(__dirname, 'myinstants-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const wc = mi.webContents; wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const guard = e => { try { const u = new URL(e.url); if (u.protocol === MI.protocol && miHost(u.host)) return; } catch {} if (e.isMainFrame !== false) e.preventDefault(); };
  wc.on('will-navigate', guard); wc.on('will-redirect', guard);
  const nav = error => tell('web:nav', { back: wc.navigationHistory.canGoBack(), error: error || null });
  wc.on('did-navigate', () => nav()); wc.on('did-navigate-in-page', () => nav());
  wc.on('did-fail-load', (_, code, __, ___, main) => { if (main && code !== -3) nav('MyInstants ist gerade nicht erreichbar. Prüfe deine Internetverbindung.'); });
  win.contentView.addChildView(mi); mi.setVisible(false);
  return mi;
}
ipcMain.on('mi:play', (e, d) => { if (!mi || e.sender !== mi.webContents) return; const url = miSound(d && d.url); if (url) tell('web:play', { url, name: String((d && d.name) || '').slice(0, 60) }); });
ipcMain.on('mi:stop', (e, u) => { if (mi && e.sender === mi.webContents && miSound(u)) tell('web:stop', miSound(u)); });
handle('web:show', b => {
  if (!b) { if (mi) mi.setVisible(false); return true; }
  const v = miView(); v.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }); v.setVisible(true);
  if (!v.webContents.getURL()) v.webContents.loadURL(MI.origin + '/de/index/de/').catch(() => {});
  return true;
});
handle('web:go', (what, q) => {
  const wc = miView().webContents;
  if (what === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
  else if (what === 'reload') wc.reload();
  else wc.loadURL(MI.origin + (what === 'search' ? '/de/search/?name=' + encodeURIComponent(String(q)) : '/de/index/de/')).catch(() => {});
  return true;
});
handle('web:get', async url => {
  const u = miSound(url); if (!u) throw new Error('Dieser Sound kommt nicht von MyInstants.');
  let r; try { r = await miView().webContents.session.fetch(u, { signal: AbortSignal.timeout(20000) }); } catch { throw new Error('MyInstants antwortet nicht.'); }
  if (!r.ok || !miSound(r.url || u)) throw new Error('MyInstants liefert diesen Sound nicht aus.');
  const a = await r.arrayBuffer(); if (a.byteLength > 15e6) throw new Error('Die Datei ist zu groß.'); return new Uint8Array(a);
});

// ---- Community: Anfragen laufen über den Hauptprozess, die Oberfläche selbst schickt nichts ins Netz.
handle('community', async (base, method, p, headers, body) => {
  let b; try { b = new URL(base); } catch { throw new Error('Diese Server-Adresse ist ungültig.'); }
  if (!/^https?:$/.test(b.protocol)) throw new Error('Die Adresse muss mit http:// oder https:// beginnen.');
  if (!/^\/api(\/|$|\?)/.test(p)) throw new Error('Ungültige Anfrage');
  let r; try { r = await net.fetch(b.origin + b.pathname.replace(/\/+$/, '') + p, { method, headers, body: body ? Buffer.from(body) : undefined, signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error('Der Community-Server antwortet nicht. Prüfe Adresse und Verbindung.'); }
  if ((r.headers.get('content-type') || '').includes('json')) { const j = await r.json(); return r.ok ? j : { error: j.error || 'Fehler ' + r.status }; }
  if (!r.ok || !(r.headers.get('content-type') || '').startsWith('audio/')) throw new Error('Unter dieser Adresse läuft kein Chemboard-Server.');
  const a = await r.arrayBuffer(); if (a.byteLength > 5e6) throw new Error('Die Datei ist zu groß.'); return { audio: new Uint8Array(a) };
});
handle('host', async ({ on, open, port = 8787, token }) => {
  if (host) { host.srv.close(); host.srv.closeAllConnections(); host = null; }
  if (!on) return { running: false };
  const srv = createServer({ dir: path.join(DATA, 'community'), adminToken: token });
  await new Promise((ok, no) => { srv.once('error', e => no(new Error(e.code === 'EADDRINUSE' ? `Port ${port} ist schon belegt.` : e.message))); srv.listen(port, open ? '0.0.0.0' : '127.0.0.1', ok); });
  host = { srv };
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${port}`);
  return { running: true, local: `http://127.0.0.1:${port}`, lan: open ? ips : [] };
});
handle('confirm', async (message, detail, button) => (await dialog.showMessageBox(win, { type: 'question', message, detail, buttons: [button, 'Abbrechen'], defaultId: 1, cancelId: 1, noLink: true })).response === 0);
