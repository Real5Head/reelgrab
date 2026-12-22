// Link between ReelGrab and its browser extension.
// - A tiny HTTP server on 127.0.0.1:47815. Only browser extensions may call it: web pages can't fake the
//   Origin header, so a site can't trigger downloads. The Host header is checked against DNS rebinding.
// - Installs the extension: Brave/Chrome/Edge load it from a folder ReelGrab keeps up to date,
//   Firefox installs a signed .xpi.
// - Uninstall is a request the extension picks up on its next check-in (every 30 s) and confirms in the browser.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const zlib = require('zlib');

const PORT = 47815;
const EXT_SRC = path.join(__dirname, '..', 'extension');
const EXT_FILES = ['bg.js', 'popup.html', 'popup.css', 'popup.js', 'youtube.js', 'youtube.css', 'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png'];
const FIREFOX_ID = 'reelgrab@faizvfx.com';
// The extension has its own version, bumped only when its code changes, so Firefox users re-sign only then.
const EXT_VERSION = '1.0.0';

function manifestFor(target, version) {
  const m = JSON.parse(fs.readFileSync(path.join(EXT_SRC, 'manifest.base.json'), 'utf8'));
  m.version = version;
  if (target === 'firefox') {
    m.background = { scripts: ['bg.js'] };
    m.browser_specific_settings = { gecko: { id: FIREFOX_ID, strict_min_version: '142.0', data_collection_permissions: { required: ['none'] } } };
  } else {
    m.background = { service_worker: 'bg.js' };
  }
  return m;
}

// Write the unpacked extension for a target into dir (used for Brave/Chrome and by the release script).
function writeExtension(dir, target, version) {
  fs.mkdirSync(path.join(dir, 'icons'), { recursive: true });
  for (const f of EXT_FILES) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(EXT_SRC, f)));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifestFor(target, version), null, 2));
  return dir;
}

// Minimal zip writer (deflate), enough for an add-on package.
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function zipFiles(entries) { // [{ name, data }]
  const parts = []; const central = []; let off = 0;
  for (const { name, data } of entries) {
    const nm = Buffer.from(name.replace(/\\/g, '/'));
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0x00210000, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0x00210000, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nm);
    off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
// The Firefox package to sign on addons.mozilla.org.
function firefoxZip(file, version) {
  const entries = EXT_FILES.map((f) => ({ name: f, data: fs.readFileSync(path.join(EXT_SRC, f)) }));
  entries.unshift({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifestFor('firefox', version), null, 2)) });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, zipFiles(entries));
  return file;
}

const env = (k) => process.env[k] || '';
const BROWSERS = {
  brave: { name: 'Brave', kind: 'chromium', page: 'brave://extensions/', exe: [
    [env('LOCALAPPDATA'), 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
    [env('PROGRAMFILES'), 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
    [env('PROGRAMFILES(X86)'), 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe']] },
  firefox: { name: 'Firefox', kind: 'firefox', exe: [
    [env('PROGRAMFILES'), 'Mozilla Firefox', 'firefox.exe'],
    [env('PROGRAMFILES(X86)'), 'Mozilla Firefox', 'firefox.exe'],
    [env('LOCALAPPDATA'), 'Mozilla Firefox', 'firefox.exe']] },
  chrome: { name: 'Chrome', kind: 'chromium', page: 'chrome://extensions/', exe: [
    [env('PROGRAMFILES'), 'Google', 'Chrome', 'Application', 'chrome.exe'],
    [env('PROGRAMFILES(X86)'), 'Google', 'Chrome', 'Application', 'chrome.exe'],
    [env('LOCALAPPDATA'), 'Google', 'Chrome', 'Application', 'chrome.exe']] },
  edge: { name: 'Edge', kind: 'chromium', page: 'edge://extensions/', exe: [
    [env('PROGRAMFILES(X86)'), 'Microsoft', 'Edge', 'Application', 'msedge.exe'],
    [env('PROGRAMFILES'), 'Microsoft', 'Edge', 'Application', 'msedge.exe']] },
};

function findExe(id) {
  const b = BROWSERS[id];
  if (process.platform !== 'win32') return null;
  for (const parts of b.exe) {
    if (!parts[0]) continue;
    const p = path.join(...parts);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

class Bridge extends EventEmitter {
  constructor({ store, userData, version, onAdd }) {
    super();
    this.store = store;
    this.version = version;
    this.onAdd = onAdd;
    this.dir = path.join(userData, 'extension');
    this.chromiumDir = path.join(this.dir, 'chromium');
    this.seen = { ...((store.settings.extension && store.settings.extension.seen) || {}) };
    this.pendingUninstall = new Set();
    this.listening = false;
  }

  // Keep the Brave/Chrome folder in sync with this app version (the extension reloads itself when it notices).
  syncFolder() {
    try {
      const mf = path.join(this.chromiumDir, 'manifest.json');
      const cur = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')).version : '';
      if (cur !== EXT_VERSION) writeExtension(this.chromiumDir, 'chromium', EXT_VERSION);
    } catch (e) { this.emit('log', `extension folder: ${e.message}`); }
  }

  start() {
    this.syncFolder();
    this.server = http.createServer((req, res) => this.handle(req, res));
    this.server.on('error', (e) => { this.listening = false; this.emit('log', `bridge: ${e.code || e.message}`); });
    this.server.listen(PORT, '127.0.0.1', () => { this.listening = true; });
  }

  stop() { try { this.server && this.server.close(); } catch { /* */ } }

  allowed(req) {
    const origin = req.headers.origin || '';
    const host = req.headers.host || '';
    return /^(chrome|moz)-extension:\/\//.test(origin) && (host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`);
  }

  handle(req, res) {
    if (!this.allowed(req)) { res.writeHead(403); res.end(); return; }
    const cors = {
      'Access-Control-Allow-Origin': req.headers.origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-ReelGrab',
      'Access-Control-Max-Age': '600',
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.method !== 'POST') { res.writeHead(405, cors); res.end(); return; }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 20000) req.destroy(); });
    req.on('end', async () => {
      let data = {};
      try { data = JSON.parse(body || '{}'); } catch { /* */ }
      const reply = (code, obj) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      try {
        if (req.url === '/hello') return reply(200, this.hello(data));
        if (req.url === '/add') {
          if (!/^https?:\/\//i.test(String(data.url || ''))) return reply(400, { ok: false, error: 'Not a link' });
          await this.onAdd(String(data.url), data.mode === 'quick' ? 'quick' : 'picker');
          return reply(200, { ok: true });
        }
        return reply(404, { ok: false });
      } catch (e) { return reply(500, { ok: false, error: e.message }); }
    });
  }

  hello({ browser, version }) {
    const id = BROWSERS[browser] ? browser : 'chrome';
    this.seen[id] = { version: String(version || ''), at: Date.now() };
    this.saveSeen();
    const uninstall = this.pendingUninstall.has(id);
    if (uninstall) { this.pendingUninstall.delete(id); delete this.seen[id]; this.saveSeen(true); }
    this.emit('status', this.status());
    const s = this.store.settings;
    const mode = { original: 'Original', editing: 'Editing MP4', audio: (s.audioFormat || 'mp3').toUpperCase() }[s.defaultMode] || 'Original';
    const res = s.defaultMode === 'audio' ? '' : ` · ${s.defaultRes ? `${s.defaultRes}p max` : 'best quality'}`;
    return { app: 'ReelGrab', version: this.version, extensionVersion: EXT_VERSION, uninstall, quickLabel: `${mode}${res}` };
  }

  saveSeen(now) {
    clearTimeout(this._t);
    const write = () => this.store.setSettings({ extension: { ...(this.store.settings.extension || {}), seen: this.seen } });
    if (now) write(); else this._t = setTimeout(write, 2000);
  }

  firefoxXpi() {
    const user = path.join(this.dir, 'reelgrab-firefox.xpi');
    if (fs.existsSync(user)) return user;
    const bundled = path.join(EXT_SRC, '..', 'extension-signed', 'reelgrab-firefox.xpi');
    if (fs.existsSync(bundled)) {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(user, fs.readFileSync(bundled)); // out of the asar so Firefox can open it
      return user;
    }
    return null;
  }

  setFirefoxXpi(file) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.copyFileSync(file, path.join(this.dir, 'reelgrab-firefox.xpi'));
  }

  status() {
    const out = {};
    for (const [id, b] of Object.entries(BROWSERS)) {
      const seen = this.seen[id];
      out[id] = {
        id,
        name: b.name,
        kind: b.kind,
        installed: !!findExe(id) || !!seen,
        connected: !!(seen && Date.now() - seen.at < 90 * 1000),
        everSeen: !!seen,
        lastSeen: seen ? seen.at : 0,
        extVersion: seen ? seen.version : '',
        uninstallPending: this.pendingUninstall.has(id),
        signedXpi: b.kind === 'firefox' ? !!this.firefoxXpi() : undefined,
      };
    }
    return { listening: this.listening, port: PORT, folder: this.chromiumDir, latest: EXT_VERSION, browsers: out };
  }

  // Returns what the UI should show next.
  install(id) {
    const b = BROWSERS[id];
    const exe = findExe(id);
    if (b.kind === 'chromium') {
      writeExtension(this.chromiumDir, 'chromium', EXT_VERSION);
      if (exe) spawn(exe, [b.page], { detached: true, stdio: 'ignore' }).unref();
      return { step: 'unpacked', folder: this.chromiumDir, opened: !!exe, page: b.page };
    }
    const xpi = this.firefoxXpi();
    if (!xpi) return { step: 'needs-signed' };
    if (exe) spawn(exe, [xpi], { detached: true, stdio: 'ignore' }).unref();
    return { step: 'xpi', opened: !!exe, xpi };
  }

  uninstall(id) {
    this.pendingUninstall.add(id);
    this.emit('status', this.status());
    return this.status();
  }

  cancelUninstall(id) { this.pendingUninstall.delete(id); return this.status(); }

  unsignedFirefoxZip() { return firefoxZip(path.join(this.dir, `reelgrab-firefox-${EXT_VERSION}-unsigned.zip`), EXT_VERSION); }
}

module.exports = { Bridge, writeExtension, manifestFor, firefoxZip, PORT, FIREFOX_ID, EXT_VERSION };
