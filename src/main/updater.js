// App updates from GitHub Releases. Each release carries:
//   update.json                 { version, minShell, asar: { name, size, sha256 } }
//   reelgrab-<version>.asar     the app bundle (a few hundred KB) that boot.js loads
//   ReelGrab-<version>-win-x64.zip  full app, only needed when minShell goes up
// Flow (asks before downloading): check -> 'available' -> download() -> 'ready' -> restart().
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { EventEmitter } = require('events');
const fs = require('original-fs'); // plain fs, so .asar files are treated as files

const REPO = 'Real5Head/reelgrab';
const API = process.env.REELGRAB_UPDATE_API || `https://api.github.com/repos/${REPO}`;

class Updater extends EventEmitter {
  constructor({ fetch, store }) {
    super();
    this.fetch = fetch;
    this.store = store;
    const g = global.REELGRAB || {};
    this.current = g.version || '0.0.0';
    this.shell = g.shell || 1;
    this.dir = g.updatesDir;
    this.cmp = g.cmp || ((a, b) => (a === b ? 0 : a > b ? 1 : -1));
    this.state = { status: 'idle', current: this.current, bundle: g.bundle || 'builtin', builtin: g.builtinVersion || this.current, rolledBack: g.rolledBack || null, repo: REPO };
    fs.mkdirSync(this.dir, { recursive: true });
  }

  set(patch) {
    Object.assign(this.state, patch);
    this.emit('state', this.state);
  }

  async json(url) {
    const r = await this.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ReelGrab' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(r.status === 403 ? 'GitHub rate limit, try again in a while' : `GitHub answered ${r.status}`);
    return r.json();
  }

  async check({ manual = false } = {}) {
    if (['checking', 'downloading'].includes(this.state.status)) return this.state;
    if (this.state.status === 'ready') return this.state;
    this.set({ status: 'checking', error: '' });
    try {
      const rel = await this.json(`${API}/releases/latest`);
      this.store.setSettings({ lastUpdateCheckApp: Date.now() });
      if (!rel) { this.set({ status: 'uptodate', note: 'No releases published yet' }); return this.state; }
      const version = String(rel.tag_name || '').replace(/^v/i, '');
      if (!version || this.cmp(version, this.current) <= 0) { this.set({ status: 'uptodate', note: '', latest: version }); return this.state; }
      const assets = rel.assets || [];
      const manifestAsset = assets.find((a) => a.name === 'update.json');
      let manifest = null;
      if (manifestAsset) {
        const r = await this.fetch(manifestAsset.browser_download_url, { headers: { 'User-Agent': 'ReelGrab' } });
        if (r.ok) manifest = await r.json();
      }
      const asarAsset = manifest && assets.find((a) => a.name === manifest.asar.name);
      const full = assets.find((a) => /win-x64\.zip$/i.test(a.name));
      const info = {
        version,
        notes: rel.body || '',
        date: rel.published_at,
        url: rel.html_url,
        size: asarAsset ? asarAsset.size : 0,
        asarUrl: asarAsset ? asarAsset.browser_download_url : '',
        sha256: manifest ? manifest.asar.sha256 : '',
        needsFull: !manifest || !asarAsset || (manifest.minShell || 1) > this.shell,
        fullUrl: full ? full.browser_download_url : rel.html_url,
        fullSize: full ? full.size : 0,
      };
      const skipped = !manual && this.store.settings.skipVersion === version;
      this.set({ status: skipped ? 'uptodate' : 'available', info, note: '' });
    } catch (e) {
      this.set({ status: manual ? 'error' : 'idle', error: e.message });
    }
    return this.state;
  }

  async download() {
    const info = this.state.info;
    if (!info || info.needsFull || this.state.status === 'downloading') return this.state;
    const name = `app-${info.version}.asar`;
    const dest = path.join(this.dir, name);
    const tmp = `${dest}.part`;
    this.set({ status: 'downloading', progress: 0, error: '' });
    try {
      const r = await this.fetch(info.asarUrl, { headers: { 'User-Agent': 'ReelGrab' } });
      if (!r.ok) throw new Error(`Download failed (${r.status})`);
      const total = Number(r.headers.get('content-length')) || info.size || 0;
      const hash = crypto.createHash('sha256');
      let done = 0;
      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(tmp);
        const body = Readable.fromWeb(r.body);
        body.on('data', (c) => {
          hash.update(c);
          done += c.length;
          if (total) this.set({ progress: done / total });
        });
        body.on('error', reject);
        ws.on('error', reject);
        ws.on('finish', resolve);
        body.pipe(ws);
      });
      const sum = hash.digest('hex');
      if (info.sha256 && sum !== info.sha256) { fs.rmSync(tmp, { force: true }); throw new Error('Downloaded file is damaged (checksum mismatch). Try again.'); }
      fs.renameSync(tmp, dest);
      // Keep only this version and the one currently running.
      const keep = new Set([name, this.state.bundle === 'update' ? `app-${this.current}.asar` : '']);
      for (const f of fs.readdirSync(this.dir)) if (/^app-.*\.asar(\.part)?$/.test(f) && !keep.has(f)) fs.rmSync(path.join(this.dir, f), { force: true });
      fs.writeFileSync(path.join(this.dir, 'active.json'), JSON.stringify({ version: info.version, file: name, minShell: 1, installedAt: Date.now() }, null, 2));
      this.set({ status: 'ready', progress: 1 });
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      this.set({ status: 'available', error: e.message, progress: 0 });
    }
    return this.state;
  }

  skip() {
    if (this.state.info) this.store.setSettings({ skipVersion: this.state.info.version });
    this.set({ status: 'uptodate' });
  }

  // Go back to the version that shipped with the app.
  revert() {
    fs.rmSync(path.join(this.dir, 'active.json'), { force: true });
  }
}

module.exports = { Updater, REPO };
