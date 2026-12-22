const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Notification, nativeTheme, net, Menu, protocol } = require('electron');
const path = require('path');
const { Readable } = require('stream');
const fs = require('fs');
const { spawn } = require('child_process');
const { Engine } = require('./engine');
const { Store } = require('./store');
const { Queue, friendlyError } = require('./jobs');
const { ConvertQueue } = require('./convert');
const { PRESETS } = require('./presets');
const { Updater } = require('./updater');
const { Bridge } = require('./bridge');

const RG = global.REELGRAB || { version: app.getVersion(), bundle: 'builtin', confirm() {} };
const { summarizeVideo, summarizePlaylist, normalizeUrl, urlHasVideoAndList } = require('./formats');

const APP_NAME = 'ReelGrab';
const PLAYLIST_LIMIT = 1000;
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.faizvfx.reelgrab');
if (process.env.REELGRAB_USERDATA) app.setPath('userData', process.env.REELGRAB_USERDATA);

// rgmedia://file/<encoded path> serves local media to the preview player (only files in the converter).
protocol.registerSchemesAsPrivileged([{ scheme: 'rgmedia', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); }

let win = null;
let engine;
let store;
let queue;
let converter;
let updater;
let bridge;

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// A link from the command line: a plain URL, or reelgrab://add?url=...&mode=quick from the extension.
function linkFromArgv(argv) {
  for (const a of argv || []) {
    if (/^https?:\/\//i.test(a)) return { url: a, mode: 'picker' };
    if (/^reelgrab:/i.test(a)) {
      try {
        const u = new URL(a);
        const url = u.searchParams.get('url');
        if (url && /^https?:\/\//i.test(url)) return { url, mode: u.searchParams.get('mode') === 'quick' ? 'quick' : 'picker' };
      } catch { /* ignore */ }
    }
  }
  return null;
}

function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  // Windows only flashes the taskbar for background apps unless the window is briefly on top.
  win.setAlwaysOnTop(true);
  win.focus();
  setTimeout(() => { try { win.setAlwaysOnTop(false); } catch { /* */ } }, 300);
}

// A link from the browser extension (or the reelgrab:// fallback).
function addFromBrowser(url, mode) {
  if (mode === 'quick') {
    const s = store.settings;
    queue.add([{ url, title: url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70), mode: s.defaultMode, res: s.defaultRes, audioFormat: s.audioFormat, subs: null, outDir: s.outDir }]);
    send('toast', { kind: 'ok', msg: 'Added from your browser' });
    if (Notification.isSupported() && !(win && win.isFocused()) && store.settings.notify) new Notification({ title: 'ReelGrab', body: 'Download started' }).show();
    return;
  }
  focusWindow();
  send('open-url', url);
}

// Windows draws the taskbar/title icon best from a real .ico that sits outside the asar.
function windowIcon() {
  const ico = path.join(process.resourcesPath || '', 'icon.ico');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  return path.join(__dirname, '..', '..', 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

// Start menu entry with our AppUserModelID: gives the app its name and icon in the taskbar,
// Windows search and notifications (instead of "Electron" or a blank icon).
function ensureStartMenuShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'ReelGrab.lnk');
    const want = { target: process.execPath, cwd: path.dirname(process.execPath), appUserModelId: 'com.faizvfx.reelgrab', icon: windowIcon(), iconIndex: 0, description: 'Video downloader and converter' };
    let current = null;
    try { current = shell.readShortcutLink(lnk); } catch { /* none yet */ }
    if (!current || current.target !== want.target || current.appUserModelId !== want.appUserModelId || current.icon !== want.icon) {
      shell.writeShortcutLink(lnk, current ? 'replace' : 'create', want);
    }
  } catch { /* not critical */ }
}

function createWindow() {
  nativeTheme.themeSource = 'dark';
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#09090b',
    title: APP_NAME,
    icon: windowIcon(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#09090b', symbolColor: '#a1a1aa', height: 60 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32') {
    try {
      // Point the taskbar at the .ico file, not the .exe: Windows caches exe icons by path, so an
      // exe updated in place keeps showing its old icon. A different file path skips that cache.
      win.setAppDetails({ appId: 'com.faizvfx.reelgrab', appIconPath: windowIcon(), appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'ReelGrab' });
    } catch { /* older Windows */ }
  }
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Dropped links must never navigate the app window away.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function runYtdlpJson(url, { playlist }) {
  const p = engine.paths();
  const s = store.settings;
  const args = ['-J', '--flat-playlist', '--no-warnings', '--encoding', 'utf-8', playlist ? '--yes-playlist' : '--no-playlist',
    '--playlist-end', String(PLAYLIST_LIMIT), '--ffmpeg-location', p.ffmpegDir, '--js-runtimes', `deno:${p.deno}`];
  if (s.cookiesBrowser && s.cookiesBrowser !== 'none') args.push('--cookies-from-browser', s.cookiesBrowser);
  args.push('--', url);
  return new Promise((resolve, reject) => {
    const c = spawn(p.ytdlp, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    const out = [];
    let err = '';
    const timer = setTimeout(() => { try { c.kill(); } catch { /* */ } reject(new Error('Timed out while reading the link.')); }, 180000);
    c.stdout.on('data', (d) => out.push(d));
    c.stderr.on('data', (d) => { err += d; });
    c.on('error', (e) => { clearTimeout(timer); reject(e); });
    c.on('close', (code) => {
      clearTimeout(timer);
      const txt = Buffer.concat(out).toString('utf8').trim();
      if (code !== 0 || !txt) {
        const line = err.split(/\r?\n/).filter((l) => /ERROR/.test(l)).pop() || err.trim().split(/\r?\n/).pop() || 'Could not read this link.';
        return reject(new Error(friendlyError(line)));
      }
      try { resolve(JSON.parse(txt.split(/\r?\n/).pop())); } catch (e) { reject(new Error('Could not parse the response from yt-dlp.')); }
    });
  });
}

async function analyze(rawUrl, opts = {}) {
  const url = normalizeUrl(rawUrl);
  const info = await runYtdlpJson(url, { playlist: !!opts.playlist });
  let summary;
  if (info._type === 'playlist' || info._type === 'multi_video') {
    summary = summarizePlaylist(info);
    summary.truncated = summary.count >= PLAYLIST_LIMIT;
  }
  else summary = summarizeVideo(info);
  summary.inputUrl = url;
  if (summary.kind === 'video') {
    summary.alsoPlaylist = urlHasVideoAndList(url);
    const dup = store.settings.warnDuplicates ? store.findDuplicate(summary.url, summary.id) : null;
    summary.duplicate = dup ? { date: dup.date, filePath: dup.filePath, exists: !!(dup.filePath && fs.existsSync(dup.filePath)) } : null;
  }
  return summary;
}

async function maybeAutoUpdate() {
  const s = store.settings;
  if (!s.autoUpdate || !engine.status().ready) return;
  if (Date.now() - (s.lastUpdateCheck || 0) < 20 * 3600 * 1000) return;
  try {
    const msg = await engine.updateYtdlp();
    store.setSettings({ lastUpdateCheck: Date.now() });
    send('engine:log', msg);
  } catch (e) { send('engine:log', `Update check failed: ${e.message}`); }
}

// Built-in preset id, or a saved user preset ("u:<id>"), to converter options.
function resolvePreset(ref) {
  if (!ref) return null;
  if (String(ref).startsWith('u:')) {
    const up = (store.settings.userPresets || []).find((x) => `u:${x.id}` === ref);
    return up ? { preset: up.base, ...up.opts } : null;
  }
  return PRESETS.some((p) => p.id === ref) ? { preset: ref } : null;
}

// Download finished with "then convert": hand the file to the converter and start it.
async function autoConvert(job) {
  const patch = resolvePreset(job.convertAfter.preset);
  if (!patch) return;
  const [item] = await converter.add([job.filePath]);
  if (!item || !item.opts) return;
  const target = PRESETS.find((p) => p.id === patch.preset);
  const kind = item.info.kind;
  const fits = target && (kind === 'audio' ? target.group === 'audio' : kind === 'image' ? target.group === 'image' : target.group !== 'image');
  if (!fits) return;
  converter.setOptions(item.id, patch);
  item.deleteSource = job.convertAfter.keepOriginal === false;
  item.fromDownload = job.id;
  converter.start([item.id]);
}

function wireIpc() {
  ipcMain.handle('state', async () => ({
    settings: store.settings,
    jobs: queue.list(),
    history: store.history,
    engine: engine.status(),
    converts: converter.list(),
    presets: PRESETS,
    platform: process.platform,
    version: RG.version,
    update: updater.state,
  }));
  ipcMain.handle('engine:versions', () => engine.versions());
  ipcMain.handle('engine:install', async (_e, opts) => {
    const st = await engine.install((p) => send('engine:progress', p), opts || {});
    if (st.ready) { store.setSettings({ lastUpdateCheck: Date.now() }); queue.pump(); }
    return st;
  });
  ipcMain.handle('engine:update', async () => {
    const msg = await engine.updateYtdlp();
    store.setSettings({ lastUpdateCheck: Date.now() });
    return msg;
  });
  ipcMain.handle('engine:encoder', async () => ({ h264: await engine.detectEncoder('h264'), hevc: await engine.detectEncoder('hevc'), av1: await engine.detectEncoder('av1') }));
  ipcMain.handle('analyze', async (_e, url, opts) => {
    try { return { ok: true, data: await analyze(url, opts) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('jobs:add', (_e, specs) => queue.add(specs).map((j) => j.id));
  ipcMain.handle('jobs:action', (_e, id, action) => {
    const job = queue.get(id);
    switch (action) {
      case 'pause': queue.pause(id); break;
      case 'resume': queue.resume(id); break;
      case 'retry': queue.retry(id); break;
      case 'cancel': queue.cancel(id); break;
      case 'remove': queue.remove(id); break;
      case 'open': if (job && job.filePath) shell.openPath(job.filePath); break;
      case 'reveal': if (job && job.filePath) shell.showItemInFolder(job.filePath); else if (job) shell.openPath(job.outDir); break;
      default: break;
    }
    return true;
  });
  ipcMain.handle('jobs:clear', () => queue.clearFinished());
  ipcMain.handle('jobs:pauseAll', () => queue.pauseAll());
  ipcMain.handle('jobs:resumeAll', () => queue.resumeAll());
  ipcMain.handle('history:action', (_e, id, action) => {
    const h = store.history.find((x) => x.id === id);
    if (action === 'open' && h) shell.openPath(h.filePath);
    if (action === 'reveal' && h) shell.showItemInFolder(h.filePath);
    if (action === 'remove') store.removeHistory(id);
    if (action === 'clear') store.clearHistory();
    send('history', store.history);
    return true;
  });
  ipcMain.handle('convert:add', async (_e, paths) => {
    if (!engine.status().ready) return [];
    return (await converter.add(paths || [])).map((i) => i.id);
  });
  ipcMain.handle('convert:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'mts', 'm2ts', 'wmv', 'flv', 'mxf', '3gp', 'ts', 'gif', 'mp3', 'm4a', 'wav', 'flac', 'aac', 'ogg', 'opus', 'wma', 'aif', 'aiff', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'avif'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('convert:options', (_e, ids, patch) => { (Array.isArray(ids) ? ids : [ids]).forEach((id) => converter.setOptions(id, patch)); return true; });
  ipcMain.handle('convert:start', (_e, ids) => converter.start(ids));
  ipcMain.handle('convert:action', (_e, id, action) => {
    const it = converter.get(id);
    if (action === 'cancel') converter.cancel(id);
    if (action === 'remove') converter.remove(id);
    if (action === 'open' && it && it.output) shell.openPath(it.output);
    if (action === 'reveal' && it) shell.showItemInFolder(it.output || it.path);
    if (action === 'source' && it) shell.showItemInFolder(it.path);
    return true;
  });
  // Browser extension
  ipcMain.handle('ext:status', () => bridge.status());
  ipcMain.handle('ext:install', (_e, id) => bridge.install(id));
  ipcMain.handle('ext:uninstall', (_e, id) => bridge.uninstall(id));
  ipcMain.handle('ext:cancelUninstall', (_e, id) => bridge.cancelUninstall(id));
  ipcMain.handle('ext:openFolder', () => shell.openPath(bridge.chromiumDir));
  ipcMain.handle('ext:copyFolder', () => { clipboard.writeText(bridge.chromiumDir); return bridge.chromiumDir; });
  ipcMain.handle('ext:firefoxZip', () => { const f = bridge.unsignedFirefoxZip(); shell.showItemInFolder(f); return f; });
  ipcMain.handle('ext:pickXpi', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Signed Firefox add-on', extensions: ['xpi'] }] });
    if (r.canceled) return bridge.status();
    bridge.setFirefoxXpi(r.filePaths[0]);
    return bridge.status();
  });

  // Saved presets
  ipcMain.handle('presets:save', (_e, { name, base, opts, id }) => {
    const keep = ['rate', 'audioKbps', 'imgQuality', 'bitDepth', 'resize', 'fps', 'targetMB', 'removeAudio', 'cropAspect'];
    const clean = Object.fromEntries(Object.entries(opts || {}).filter(([k]) => keep.includes(k)));
    const list = (store.settings.userPresets || []).slice();
    const entry = { id: id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: String(name || 'My preset').slice(0, 60), base, opts: clean };
    const i = list.findIndex((x) => x.id === entry.id);
    if (i >= 0) list[i] = entry; else list.push(entry);
    return store.setSettings({ userPresets: list });
  });
  ipcMain.handle('presets:delete', (_e, id) => store.setSettings({ userPresets: (store.settings.userPresets || []).filter((x) => x.id !== id) }));
  ipcMain.handle('presets:resolve', (_e, ref) => resolvePreset(ref));
  ipcMain.handle('convert:clear', (_e, which) => converter.clear(which));
  ipcMain.handle('convert:preview', async (_e, id) => {
    try { return { ok: true, path: await converter.preview(id, (p) => send('convert:previewProgress', { id, p })) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('convert:frame', async (_e, file, t, width) => {
    if (!converter.isAllowed(file)) return null;
    try { return await converter.frame(file, t, width); } catch { return null; }
  });
  ipcMain.handle('update:check', () => updater.check({ manual: true }));
  ipcMain.handle('update:download', () => updater.download());
  ipcMain.handle('update:skip', () => updater.skip());
  ipcMain.handle('update:restart', () => { app.relaunch(); app.quit(); });
  ipcMain.handle('update:revert', () => { updater.revert(); app.relaunch(); app.quit(); });
  ipcMain.handle('fileExists', (_e, p) => !!(p && fs.existsSync(p)));
  ipcMain.handle('settings:set', (_e, patch) => {
    const s = store.setSettings(patch);
    if ('maxConcurrent' in patch) queue.pump();
    return s;
  });
  ipcMain.handle('chooseFolder', async (_e, current) => {
    const r = await dialog.showOpenDialog(win, { defaultPath: current, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('openPath', (_e, p) => shell.openPath(p));
  ipcMain.handle('openExternal', (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('clipboard', () => clipboard.readText());
}

app.on('second-instance', (_e, argv) => {
  const link = linkFromArgv(argv);
  if (link && queue) addFromBrowser(link.url, link.mode);
  else focusWindow();
});

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  engine = new Engine(path.join(userData, 'engine'), (url, opts) => net.fetch(url, opts));
  store = new Store(userData, app.getPath('downloads'));
  queue = new Queue({ engine, store, tempRoot: path.join(userData, 'temp') });
  queue.load(store.loadQueue());
  converter = new ConvertQueue({ engine, store, thumbDir: path.join(userData, 'thumbs') });
  converter.load(store.loadConverts());

  // Serves local media with HTTP range support so the preview player can seek.
  const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg' };
  protocol.handle('rgmedia', async (req) => {
    const u = new URL(req.url);
    const file = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!converter.isAllowed(file)) return new Response('Forbidden', { status: 403 });
    let size;
    try { size = (await fs.promises.stat(file)).size; } catch { return new Response('Not found', { status: 404 }); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
    if (m && size) {
      let start = m[1] ? Number(m[1]) : 0;
      let end = m[2] ? Number(m[2]) : size - 1;
      if (!m[1] && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
      end = Math.min(end, size - 1);
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
        status: 206,
        headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  });

  updater = new Updater({ fetch: (url, opts) => net.fetch(url, opts), store });
  updater.on('state', (st) => send('update:state', st));

  converter.on('item', (it) => send('convert:item', it));
  converter.on('list', (items) => send('convert:items', items));
  converter.on('done', (it) => {
    let thumb = '';
    if (it.thumb) {
      thumb = path.join(path.dirname(it.thumb), `h_${it.id}.jpg`);
      try { fs.copyFileSync(it.thumb, thumb); } catch { thumb = ''; }
    }
    const preset = PRESETS.find((p) => p.id === it.opts.preset);
    store.addHistory({
      id: it.id, url: '', videoId: '', title: path.basename(it.output), channel: '', site: '',
      thumbnail: thumb ? `rgmedia://file/${encodeURIComponent(thumb)}` : '', duration: it.info.duration,
      mode: preset && preset.group === 'audio' ? 'audio' : 'convert', res: 0, audioFormat: '', filePath: it.output, size: it.outSize,
      kind: 'convert', preset: preset ? preset.name : '',
    });
    send('history', store.history);
    if (store.settings.notify && Notification.isSupported() && !(win && win.isFocused())) {
      const n = new Notification({ title: 'Conversion complete', body: path.basename(it.output) });
      n.on('click', () => shell.showItemInFolder(it.output));
      n.show();
    }
  });

  queue.on('job', (job) => send('job', job));
  queue.on('list', (jobs) => send('jobs', jobs));
  queue.on('done', async (job) => {
    store.addHistory(job);
    if (job.convertAfter && job.filePath) autoConvert(job).catch((e) => send('toast', { kind: 'err', msg: `Couldn't start the conversion: ${e.message}` }));
    send('history', store.history);
    if (store.settings.notify && Notification.isSupported() && !(win && win.isFocused())) {
      const n = new Notification({ title: 'Download complete', body: job.title, silent: false });
      n.on('click', () => { if (job.filePath) shell.showItemInFolder(job.filePath); });
      n.show();
    }
  });

  // Browser extension link + reelgrab:// protocol (so the extension can start the app).
  bridge = new Bridge({ store, userData, version: RG.version, onAdd: async (url, mode) => addFromBrowser(url, mode) });
  bridge.on('status', (st) => send('ext:status', st));
  bridge.start();
  if (app.isPackaged) app.setAsDefaultProtocolClient('reelgrab');
  else if (process.platform === 'win32') app.setAsDefaultProtocolClient('reelgrab', process.execPath, [path.resolve(process.argv[1] || '.')]);

  wireIpc();
  ensureStartMenuShortcut();
  createWindow();
  win.webContents.once('did-finish-load', () => {
    const link = linkFromArgv(process.argv);
    if (link) addFromBrowser(link.url, link.mode);
    if (RG.confirm) RG.confirm(); // this bundle loads fine, keep it
    setTimeout(maybeAutoUpdate, 4000);
    const autoCheck = () => { if (store.settings.autoCheckUpdates !== false) updater.check(); };
    setTimeout(autoCheck, 6000);
    setInterval(autoCheck, 12 * 3600 * 1000);
  });
});

app.on('before-quit', () => {
  if (bridge) bridge.stop();
  if (converter) converter.stopAll();
  if (queue) { queue.stopAllForQuit(); store.saveQueue(queue.list().map((j) => (['downloading', 'converting', 'starting', 'queued'].includes(j.status) ? { ...j, status: 'paused', stage: 'Paused (app was closed)' } : j))); }
});
app.on('window-all-closed', () => app.quit());
