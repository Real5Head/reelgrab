// Manages the download engine: yt-dlp, ffmpeg/ffprobe and Deno (JS runtime YouTube needs).
// Binaries live in %APPDATA%/ReelGrab/engine so yt-dlp can update itself without admin rights.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const yauzl = require('yauzl');

const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';

const SOURCES = IS_WIN ? {
  ytdlp: { url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', label: 'yt-dlp' },
  ffmpeg: { url: 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip', label: 'FFmpeg', zip: true },
  deno: { url: 'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip', label: 'Deno', zip: true },
} : process.platform === 'darwin' ? {
  ytdlp: { url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos', label: 'yt-dlp' },
  ffmpeg: null,
  deno: { url: 'https://github.com/denoland/deno/releases/latest/download/deno-aarch64-apple-darwin.zip', label: 'Deno', zip: true },
} : {
  ytdlp: { url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux', label: 'yt-dlp' },
  ffmpeg: null, // use the system ffmpeg on Linux
  deno: { url: 'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip', label: 'Deno', zip: true },
};

function which(cmd) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const d of dirs) {
    const p = path.join(d, cmd + EXE);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* next */ }
  }
  return null;
}

class Engine {
  constructor(baseDir, fetchImpl) {
    this.dir = process.env.REELGRAB_ENGINE_DIR || baseDir;
    this.fetch = fetchImpl || globalThis.fetch;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  paths() {
    const ffDir = path.join(this.dir, 'ffmpeg');
    let ffmpeg = path.join(ffDir, 'ffmpeg' + EXE);
    let ffprobe = path.join(ffDir, 'ffprobe' + EXE);
    if (!fs.existsSync(ffmpeg) && !IS_WIN) {
      ffmpeg = which('ffmpeg') || ffmpeg;
      ffprobe = which('ffprobe') || ffprobe;
    }
    return {
      ytdlp: path.join(this.dir, 'yt-dlp' + EXE),
      deno: path.join(this.dir, 'deno' + EXE),
      ffmpeg,
      ffprobe,
      ffmpegDir: path.dirname(ffmpeg),
    };
  }

  status() {
    const p = this.paths();
    const has = (f) => { try { return fs.statSync(f).size > 0; } catch { return false; } };
    const s = { ytdlp: has(p.ytdlp), ffmpeg: has(p.ffmpeg) && has(p.ffprobe), deno: has(p.deno) };
    s.ready = s.ytdlp && s.ffmpeg && s.deno;
    s.dir = this.dir;
    return s;
  }

  async versions() {
    const p = this.paths();
    const run = (bin, args) => new Promise((resolve) => {
      if (!fs.existsSync(bin)) return resolve('');
      const c = spawn(bin, args, { windowsHide: true });
      let out = '';
      c.stdout.on('data', (d) => { out += d; });
      c.on('error', () => resolve(''));
      c.on('close', () => resolve(out.split(/\r?\n/)[0].trim()));
    });
    const [ytdlp, ffmpeg, deno] = await Promise.all([
      run(p.ytdlp, ['--version']),
      run(p.ffmpeg, ['-version']),
      run(p.deno, ['--version']),
    ]);
    return {
      ytdlp,
      ffmpeg: (ffmpeg.match(/version (\S+)/) || [])[1] || '',
      deno: (deno.match(/deno (\S+)/) || [])[1] || '',
    };
  }

  async download(url, dest, onProgress) {
    const res = await this.fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
    const total = Number(res.headers.get('content-length')) || 0;
    let done = 0;
    const tmp = dest + '.part';
    const body = Readable.fromWeb(res.body);
    body.on('data', (chunk) => {
      done += chunk.length;
      onProgress && onProgress(done, total);
    });
    await pipeline(body, fs.createWriteStream(tmp));
    fs.renameSync(tmp, dest);
  }

  extract(zipPath, destDir, pick) {
    // pick(entryName) -> output file name or null to skip
    return new Promise((resolve, reject) => {
      yauzl.open(zipPath, { lazyEntries: true }, (err, zip) => {
        if (err) return reject(err);
        const written = [];
        zip.on('entry', (entry) => {
          const outName = /\/$/.test(entry.fileName) ? null : pick(entry.fileName);
          if (!outName) return zip.readEntry();
          zip.openReadStream(entry, (e2, stream) => {
            if (e2) return reject(e2);
            const out = path.join(destDir, outName);
            fs.mkdirSync(path.dirname(out), { recursive: true });
            const ws = fs.createWriteStream(out, { mode: 0o755 });
            stream.pipe(ws);
            ws.on('close', () => { written.push(out); zip.readEntry(); });
            ws.on('error', reject);
          });
        });
        zip.on('end', () => resolve(written));
        zip.on('error', reject);
        zip.readEntry();
      });
    });
  }

  // Install whatever is missing. onProgress({ key, label, done, total, phase })
  async install(onProgress, { force = false } = {}) {
    const st = this.status();
    const p = this.paths();
    const tmpDir = path.join(this.dir, '_tmp');
    fs.mkdirSync(tmpDir, { recursive: true });
    const report = (key, label, phase, done = 0, total = 0) => onProgress && onProgress({ key, label, phase, done, total });

    const jobs = [];
    if ((force || !st.ytdlp) && SOURCES.ytdlp) jobs.push('ytdlp');
    if ((force || !st.ffmpeg) && SOURCES.ffmpeg) jobs.push('ffmpeg');
    if ((force || !st.deno) && SOURCES.deno) jobs.push('deno');

    for (const key of jobs) {
      const src = SOURCES[key];
      report(key, src.label, 'download');
      if (!src.zip) {
        await this.download(src.url, p.ytdlp, (d, t) => report(key, src.label, 'download', d, t));
        if (!IS_WIN) fs.chmodSync(p.ytdlp, 0o755);
      } else {
        const zipPath = path.join(tmpDir, `${key}.zip`);
        await this.download(src.url, zipPath, (d, t) => report(key, src.label, 'download', d, t));
        report(key, src.label, 'extract');
        if (key === 'ffmpeg') {
          const ffDir = path.join(this.dir, 'ffmpeg');
          fs.rmSync(ffDir, { recursive: true, force: true });
          await this.extract(zipPath, ffDir, (name) => {
            const m = name.match(/\/bin\/([^/]+\.(exe|dll))$/i);
            if (!m) return null;
            if (/^ffplay/i.test(m[1])) return null;
            return m[1];
          });
        } else if (key === 'deno') {
          await this.extract(zipPath, this.dir, (name) => (/^deno(\.exe)?$/i.test(path.basename(name)) ? path.basename(name) : null));
        }
        fs.rmSync(zipPath, { force: true });
      }
      report(key, src.label, 'done');
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return this.status();
  }

  // yt-dlp -U replaces its own binary in place. Falls back to a fresh download.
  async updateYtdlp(onLog) {
    const p = this.paths();
    const out = await new Promise((resolve) => {
      const c = spawn(p.ytdlp, ['-U'], { windowsHide: true });
      let buf = '';
      c.stdout.on('data', (d) => { buf += d; onLog && onLog(String(d)); });
      c.stderr.on('data', (d) => { buf += d; });
      c.on('error', () => resolve({ code: -1, buf }));
      c.on('close', (code) => resolve({ code, buf }));
    });
    if (out.code !== 0) {
      await this.download(SOURCES.ytdlp.url, p.ytdlp);
      if (!IS_WIN) fs.chmodSync(p.ytdlp, 0o755);
      return 'Reinstalled latest yt-dlp';
    }
    const m = out.buf.match(/Updated yt-dlp to\s+(\S+)/i) || out.buf.match(/yt-dlp is up to date \(([^)]+)\)/i);
    return m ? m[0] : out.buf.trim().split(/\r?\n/).pop();
  }

  // Pick the fastest working hardware encoder for a codec: NVIDIA, Intel Quick Sync, AMD, then CPU.
  async detectEncoder(codec = 'h264') {
    this._encoders = this._encoders || {};
    if (this._encoders[codec]) return this._encoders[codec];
    const { ffmpeg } = this.paths();
    const test = (enc) => new Promise((resolve) => {
      const c = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=1280x720:d=0.2',
        '-pix_fmt', /qsv|amf/.test(enc) ? 'nv12' : 'yuv420p', '-c:v', enc, '-f', 'null', '-'], { windowsHide: true });
      const t = setTimeout(() => { try { c.kill(); } catch { /* */ } resolve(false); }, 8000);
      c.on('error', () => { clearTimeout(t); resolve(false); });
      c.on('close', (code) => { clearTimeout(t); resolve(code === 0); });
    });
    const cands = [['nvenc', `${codec}_nvenc`], ['qsv', `${codec}_qsv`]];
    if (codec !== 'av1') cands.push(['amf', `${codec}_amf`]);
    for (const [key, enc] of cands) {
      // eslint-disable-next-line no-await-in-loop
      if (await test(enc)) { this._encoders[codec] = key; return key; }
    }
    this._encoders[codec] = 'cpu';
    return 'cpu';
  }
}

module.exports = { Engine, IS_WIN };
