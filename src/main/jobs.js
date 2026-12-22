// Download queue: runs yt-dlp per job, parses progress, converts to editing-ready MP4 when asked.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { buildArgs } = require('./formats');

const IS_WIN = process.platform === 'win32';
const num = (v) => (v === undefined || v === null || v === 'NA' || v === 'None' || v === '' ? null : Number(v));

function friendlyError(raw) {
  const s = String(raw || '');
  if (/not a bot|Sign in to confirm/i.test(s)) return 'YouTube wants to confirm you\'re not a bot. Turn on "Use cookies from browser" in Settings, then retry.';
  if (/only works when logged.in|login required|requires? (a )?log.?in|account credentials/i.test(s)) return 'This site needs you to be signed in. Turn on "Use cookies from browser" in Settings (a browser where you\'re logged in), then retry.';
  if (/age.?restricted|confirm your age|inappropriate for some users/i.test(s)) return 'Age-restricted video. Turn on "Use cookies from browser" in Settings (signed-in browser), then retry.';
  if (/members.only|available to this channel's members/i.test(s)) return 'Members-only video. Needs cookies from a browser signed in with a member account.';
  if (/Private video/i.test(s)) return 'This video is private.';
  if (/Video unavailable|This video is no longer available|has been removed/i.test(s)) return 'Video unavailable (removed, private or blocked in your country).';
  if (/Unsupported URL/i.test(s)) return 'This site or link isn\'t supported.';
  if (/HTTP Error 403|403: Forbidden/i.test(s)) return 'The site refused the download (403). Update the engine in Settings and retry.';
  if (/HTTP Error 429|Too Many Requests/i.test(s)) return 'Too many requests. Wait a few minutes, or use browser cookies, then retry.';
  if (/Requested format is not available/i.test(s)) return 'That quality isn\'t available any more. Pick another one.';
  if (/could not find .* cookies database|Could not copy .* cookie database/i.test(s)) return 'Couldn\'t read browser cookies. Close that browser completely, or pick Firefox in Settings.';
  if (/No space left/i.test(s)) return 'Disk is full.';
  if (/getaddrinfo|Unable to download webpage|timed out|Connection reset/i.test(s)) return 'Network problem. Check your connection and retry.';
  return s.replace(/^ERROR:\s*/i, '').replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '').slice(0, 300) || 'Download failed.';
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (IS_WIN) {
    try { execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch { /* */ }
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* */ } }
  }
}

function uniquePath(p) {
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(p);
  const base = p.slice(0, -ext.length || undefined);
  for (let i = 1; i < 1000; i++) {
    const c = `${base} (${i})${ext}`;
    if (!fs.existsSync(c)) return c;
  }
  return `${base} (${Date.now()})${ext}`;
}

function moveFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try { fs.renameSync(src, dst); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(src, dst);
    fs.rmSync(src, { force: true });
  }
}

// Move everything yt-dlp produced (video + .srt sidecars) into the real folder.
// Name clashes get " (1)", and sidecars follow the main file's new name.
function moveResults(srcRoot, dstRoot, mainFile) {
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const full = path.join(d, e.name);
    if (e.isDirectory()) walk(full); else if (!/\.(part|ytdl|temp)$/i.test(e.name)) files.push(full);
  });
  walk(srcRoot);
  const mainRel = path.relative(srcRoot, mainFile);
  const mainDst = uniquePath(path.join(dstRoot, mainRel));
  const oldStem = mainFile.slice(0, -path.extname(mainFile).length);
  const newStem = path.join(dstRoot, mainRel).slice(0, -path.extname(mainFile).length);
  const renamedStem = mainDst.slice(0, -path.extname(mainDst).length);
  moveFile(mainFile, mainDst);
  for (const f of files) {
    if (f === mainFile) continue;
    let dst = path.join(dstRoot, path.relative(srcRoot, f));
    if (f.startsWith(`${oldStem}.`) && renamedStem !== newStem) dst = renamedStem + f.slice(oldStem.length);
    moveFile(f, uniquePath(dst));
  }
  return mainDst;
}

const clock = (t) => { t = Math.round(t); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const sec = t % 60; return `${h ? `${h}h` : ''}${String(m).padStart(h ? 2 : 1, '0')}m${String(sec).padStart(2, '0')}s`; };
// "Title.mp4" -> "Title (clip 1m05s-2m30s).mp4" when only part of the video is downloaded.
function clipTemplate(tpl, section) {
  if (!section || !(section.end > section.start)) return tpl;
  const tag = ` (clip ${clock(section.start)}-${clock(section.end)})`;
  return /\.%\(ext\)s$/.test(tpl) ? tpl.replace(/\.%\(ext\)s$/, `${tag}.%(ext)s`) : `${tpl}${tag}`;
}

const STAGE_MAP = [
  [/^\[Merger\]/, 'Merging video and audio'],
  [/^\[ExtractAudio\]/, 'Extracting audio'],
  [/^\[EmbedSubtitle\]/, 'Embedding subtitles'],
  [/^\[EmbedThumbnail\]/, 'Embedding thumbnail'],
  [/^\[Metadata\]/, 'Writing metadata'],
  [/^\[SubtitlesConvertor\]/, 'Converting subtitles'],
  [/^\[VideoRemuxer\]|^\[FixupM3u8\]|^\[Fixup/, 'Fixing container'],
  [/^\[info\] .*Writing video subtitles|Downloading subtitles/, 'Downloading subtitles'],
  [/^\[(youtube|generic|[a-z:]+)\] .*(Downloading|Extracting)/i, 'Fetching video info'],
];

class Queue extends EventEmitter {
  constructor({ engine, store, tempRoot }) {
    super();
    this.engine = engine;
    this.store = store;
    this.tempRoot = tempRoot;
    this.jobs = [];
    this.procs = new Map();
    fs.mkdirSync(tempRoot, { recursive: true });
  }

  load(saved) {
    this.jobs = (saved || []).map((j) => {
      if (['downloading', 'converting', 'queued', 'starting'].includes(j.status)) {
        return { ...j, status: 'paused', stage: 'Paused (app was closed)', speed: 0, eta: null };
      }
      return j;
    });
  }

  list() { return this.jobs; }

  persist() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.store.saveQueue(this.jobs), 400);
  }

  update(job, patch, { quiet = false } = {}) {
    Object.assign(job, patch);
    if (!quiet) this.persist();
    this.emit('job', job);
  }

  add(specs) {
    const added = [];
    for (const s of specs) {
      const job = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        url: s.url,
        videoId: s.videoId || '',
        title: s.title || s.url,
        channel: s.channel || '',
        site: s.site || '',
        thumbnail: s.thumbnail || '',
        duration: s.duration || 0,
        mode: s.mode || 'original',
        res: s.res || 0,
        audioFormat: s.audioFormat || 'mp3',
        subs: s.subs || null,
        outDir: s.outDir,
        template: s.template,
        playlistTitle: s.playlistTitle || '',
        section: s.section || null,
        convertAfter: s.convertAfter || null,
        status: 'queued',
        stage: 'Waiting',
        progress: 0,
        convertProgress: null,
        speed: 0,
        eta: null,
        size: 0,
        filePath: '',
        error: '',
        createdAt: Date.now(),
      };
      this.jobs.unshift(job);
      added.push(job);
    }
    this.persist();
    this.emit('list', this.jobs);
    this.pump();
    return added;
  }

  running() { return this.jobs.filter((j) => ['starting', 'downloading', 'converting'].includes(j.status)).length; }

  pump() {
    const max = Math.max(1, Number(this.store.settings.maxConcurrent) || 2);
    // Oldest queued first.
    const queued = this.jobs.filter((j) => j.status === 'queued').sort((a, b) => a.createdAt - b.createdAt);
    for (const job of queued) {
      if (this.running() >= max) break;
      this.start(job);
    }
  }

  start(job) {
    const st = this.engine.status();
    if (!st.ready) { this.update(job, { status: 'error', error: 'Engine not installed yet.' }); return; }
    const p = this.engine.paths();
    const s = this.store.settings;
    // Work inside a hidden folder on the same drive as the destination: resumable .part files,
    // no clashes with files already there, and a fast rename at the end.
    const workDir = this.workDir(job);
    const workOut = path.join(workDir, 'out');
    const tempDir = path.join(workDir, 'tmp');
    fs.mkdirSync(workOut, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });
    if (IS_WIN) { try { execFile('attrib', ['+h', path.dirname(workDir)], { windowsHide: true }); } catch { /* */ } }
    const args = buildArgs({
      url: job.url,
      mode: job.mode,
      res: job.res,
      audioFormat: job.audioFormat,
      subs: null, // subtitles are fetched in their own step after the video, so they can't block it
      outDir: workOut,
      tempDir,
      template: clipTemplate(job.template || s.template, job.section),
      section: job.section,
      preferSdr: s.preferSdr,
      embedThumb: job.mode === 'audio' ? true : s.embedThumb,
      cookiesBrowser: s.cookiesBrowser,
    }, { ffmpegDir: p.ffmpegDir, deno: p.deno });

    this.update(job, { status: 'starting', stage: 'Fetching video info', error: '', speed: 0, eta: null, convertProgress: null });
    const child = spawn(p.ytdlp, args, {
      windowsHide: true,
      detached: !IS_WIN,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    });
    this.procs.set(job.id, child);
    const state = { lastErr: '', filePath: '', parts: 0, lastPartKey: '', logs: [], last: Date.now() };
    // Watchdog: subtitle and info requests can hang on rate limits. Give up after 90 s of silence.
    const dog = setInterval(() => {
      if (!/subtitle|Fetching/i.test(job.stage || '') || Date.now() - state.last < 90000) return;
      clearInterval(dog);
      job._stopReason = 'stall';
      killTree(child);
    }, 5000);

    // Watchdog: yt-dlp can sit in silent retry loops (rate-limited subtitles, dead servers).
    // No output for 2 minutes before the download starts, or 4 minutes during it, stops the job.
    state.last = Date.now();
    const watchdog = setInterval(() => {
      if (job.status === 'converting') return;
      const limit = job.status === 'downloading' ? 240000 : 120000;
      if (Date.now() - state.last > limit) {
        state.stalled = true;
        killTree(child);
      }
    }, 10000);
    child.on('close', () => clearInterval(watchdog));
    const onLine = (line) => {
      if (!line) return;
      state.last = Date.now();
      state.last = Date.now();
      state.logs.push(line);
      if (state.logs.length > 80) state.logs.shift();
      if (line.startsWith('@@F ')) { state.filePath = line.slice(4).trim(); return; }
      if (line.startsWith('@@P ')) { this.onProgress(job, line.slice(4), state); return; }
      // Clip downloads go through ffmpeg, which reports time= instead of bytes.
      if (job.section && /time=\s*\d+:\d+:\d+/.test(line)) {
        const m = line.match(/time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
        const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        const len = job.section.end - job.section.start;
        const sp = line.match(/speed=\s*([\d.]+)x/);
        this.update(job, { status: 'downloading', stage: 'Downloading clip', progress: Math.min(0.97, Math.max(job.progress || 0, t / len)), eta: sp && Number(sp[1]) > 0 ? Math.round((len - t) / Number(sp[1])) : null }, { quiet: true });
        return;
      }
      if (/^ERROR:/.test(line)) { state.lastErr = line; return; }
      for (const [re, label] of STAGE_MAP) {
        if (re.test(line)) {
          if (job.status !== 'downloading' || /Merg|Extract|Embed|Metadata|Fix|Convert/.test(label)) {
            const prog = /Merg|Extract|Embed|Metadata|Fix|Convert/.test(label) ? Math.max(job.progress, 0.97) : job.progress;
            this.update(job, { stage: label, progress: prog }, { quiet: true });
          }
          break;
        }
      }
    };
    const splitter = () => {
      let buf = '';
      return (chunk) => {
        buf += chunk.toString('utf8');
        const lines = buf.split(/\r?\n|\r/);
        buf = lines.pop();
        lines.forEach((l) => onLine(l.trim()));
      };
    };
    child.stdout.on('data', splitter());
    child.stderr.on('data', splitter());
    child.on('error', (e) => { state.lastErr = e.message; });
    child.on('close', async (code) => {
      clearInterval(dog);
      this.procs.delete(job.id);
      if (job._stopReason === 'stall') {
        delete job._stopReason;
        const subs = /subtitle/i.test(job.stage || '');
        this.update(job, { status: 'error', stage: 'Failed', speed: 0, eta: null,
          error: subs ? 'The site stopped answering while fetching subtitles. Retry, or download without subtitles.' : 'The site stopped answering. Retry in a minute.' });
        this.pump();
        return;
      }
      if (job._stopReason) {
        const reason = job._stopReason;
        delete job._stopReason;
        if (reason === 'cancel') this.cleanWork(job);
        this.pump();
        return;
      }
      if (state.stalled) {
        const subsOn = job.subs && (job.subs.save || job.subs.embed);
        this.update(job, { status: 'error', error: subsOn ? 'Stopped responding while getting subtitles. Retry with subtitles off.' : 'Stopped responding for 2 minutes. Check your connection and retry.', stage: 'Failed', speed: 0, eta: null });
        this.pump();
        return;
      }
      if (code !== 0 || !state.filePath) {
        const raw = state.lastErr || state.logs.slice(-3).join(' ') || `yt-dlp exited with code ${code}`;
        this.update(job, { status: 'error', error: friendlyError(raw), rawError: raw, stage: 'Failed', speed: 0, eta: null });
        this.pump();
        return;
      }
      let finalPath = state.filePath;
      try {
        if (job.mode === 'editing') finalPath = await this.ensureEditingMp4(job, finalPath);
      } catch (e) {
        if (job._stopReason) { delete job._stopReason; this.pump(); return; }
        this.update(job, { status: 'error', error: `Conversion failed: ${e.message}`.slice(0, 300), stage: 'Failed' });
        this.pump();
        return;
      }
      let warning = '';
      const wantSubs = job.subs && job.subs.langs && job.subs.langs.length && (job.subs.save || job.subs.embed);
      if (wantSubs) {
        try {
          warning = await this.addSubtitles(job, finalPath, workOut, tempDir);
        } catch (e) {
          if (job._stopReason) { delete job._stopReason; this.pump(); return; }
          warning = `Subtitles skipped: ${friendlyError(e.message)}`;
        }
      }
      try {
        finalPath = moveResults(workOut, job.outDir, finalPath);
      } catch (e) {
        this.update(job, { status: 'error', error: `Couldn't move the file into place: ${e.message}`.slice(0, 300), stage: 'Failed' });
        this.pump();
        return;
      }
      this.cleanWork(job);
      let size = 0;
      try { size = fs.statSync(finalPath).size; } catch { /* */ }
      this.update(job, { status: 'done', progress: 1, convertProgress: null, stage: 'Done', filePath: finalPath, size, speed: 0, eta: null, finishedAt: Date.now(), warning });
      this.emit('done', job);
      this.pump();
    });
  }

  onProgress(job, payload, state) {
    const [status, dl, total, est, speed, eta, vcodec, acodec, fragI, fragN] = payload.split('|');
    const isVideoPart = vcodec && vcodec !== 'none' && vcodec !== 'NA';
    const isAudioPart = !isVideoPart && acodec && acodec !== 'none' && acodec !== 'NA';
    const hasBoth = isVideoPart && acodec && acodec !== 'none' && acodec !== 'NA';
    const T = num(total) || num(est) || 0;
    let p = T ? (num(dl) || 0) / T : 0;
    if (!T && num(fragN)) p = (num(fragI) || 0) / num(fragN);
    p = Math.max(0, Math.min(1, p));
    let overall;
    let stage;
    if (job.mode === 'audio') { overall = p * 0.95; stage = 'Downloading audio'; }
    else if (hasBoth) { overall = p * 0.97; stage = 'Downloading'; }
    else if (isVideoPart) { overall = p * 0.88; stage = 'Downloading video'; }
    else if (isAudioPart) { overall = 0.88 + p * 0.09; stage = 'Downloading audio'; }
    else { overall = p * 0.95; stage = 'Downloading'; }
    if (status === 'finished') overall = Math.max(overall, job.progress);
    this.update(job, {
      status: 'downloading',
      stage,
      progress: Math.max(job.progress || 0, overall),
      speed: num(speed) || 0,
      eta: num(eta),
      size: isVideoPart || hasBoth ? T : job.size,
    }, { quiet: true });
  }

  // Run yt-dlp once more for subtitles only, next to the finished video. Short timeouts and a pause
  // between requests (YouTube rate-limits caption downloads). A failure here never costs the video.
  runYtdlp(job, args, timeoutMs) {
    const p = this.engine.paths();
    return new Promise((resolve, reject) => {
      const c = spawn(p.ytdlp, args, { windowsHide: true, detached: !IS_WIN, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      this.procs.set(job.id, c);
      let out = ''; let last = Date.now();
      const onData = (d) => { out = (out + d).slice(-6000); last = Date.now(); };
      c.stdout.on('data', onData);
      c.stderr.on('data', onData);
      const dog = setInterval(() => { if (Date.now() - last > timeoutMs) { out += '\nERROR: timed out'; killTree(c); } }, 5000);
      c.on('error', (e) => { clearInterval(dog); reject(e); });
      c.on('close', (code) => {
        clearInterval(dog);
        this.procs.delete(job.id);
        if (job._stopReason) return reject(new Error('stopped'));
        if (code === 0) return resolve(out);
        const err = out.split(/\r?\n/).filter((l) => /ERROR/.test(l)).pop() || out.trim().split(/\r?\n/).pop() || `exit ${code}`;
        return reject(new Error(err));
      });
    });
  }

  async addSubtitles(job, videoPath, workOut, tempDir) {
    const p = this.engine.paths();
    const s = this.store.settings;
    const subs = job.subs;
    this.update(job, { stage: 'Getting subtitles', progress: Math.max(job.progress, 0.97) });
    const rel = path.relative(workOut, videoPath);
    const base = rel.slice(0, -path.extname(rel).length).replace(/%/g, '%%');
    const args = ['--skip-download', '--no-playlist', '--no-warnings', '--encoding', 'utf-8',
      '--ffmpeg-location', p.ffmpegDir, '--js-runtimes', `deno:${p.deno}`,
      '--sub-langs', subs.langs.join(','), '--convert-subs', 'srt', '--sleep-subtitles', '2',
      '--retries', '3', '--extractor-retries', '2', '--socket-timeout', '20',
      '-P', `home:${workOut}`, '-P', `temp:${tempDir}`, '-o', `${base}.%(ext)s`];
    args.push('--write-subs');
    if (subs.auto) args.push('--write-auto-subs');
    if (s.cookiesBrowser && s.cookiesBrowser !== 'none') args.push('--cookies-from-browser', s.cookiesBrowser);
    args.push('--', job.url);
    await this.runYtdlp(job, args, 60000);

    // Collect the .srt files yt-dlp wrote for this video. "Title.en-orig.srt" becomes "Title.en.srt".
    const dir = path.dirname(videoPath);
    const stem = path.basename(videoPath, path.extname(videoPath));
    const srts = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.startsWith(`${stem}.`) || !/\.srt$/i.test(f)) continue;
      let full = path.join(dir, f);
      const lang = f.slice(stem.length + 1, -4);
      const clean = lang.replace(/-orig$/, '');
      if (clean !== lang && !fs.existsSync(path.join(dir, `${stem}.${clean}.srt`))) {
        const to = path.join(dir, `${stem}.${clean}.srt`);
        fs.renameSync(full, to);
        full = to;
      }
      srts.push({ file: full, lang: clean });
    }
    if (!srts.length) return 'No subtitles in that language for this video';
    if (subs.embed && job.mode !== 'audio') {
      this.update(job, { stage: 'Embedding subtitles' });
      await this.embedSubs(job, videoPath, srts);
      if (!subs.save) srts.forEach((x) => fs.rmSync(x.file, { force: true }));
    }
    return '';
  }

  embedSubs(job, videoPath, srts) {
    const { ffmpeg } = this.engine.paths();
    const ISO3 = { en: 'eng', fr: 'fra', ar: 'ara', es: 'spa', de: 'deu', it: 'ita', pt: 'por', ru: 'rus', ja: 'jpn', ko: 'kor', zh: 'zho', tr: 'tur', nl: 'nld', hi: 'hin', pl: 'pol', sv: 'swe', id: 'ind' };
    const isMp4 = /\.(mp4|m4v|mov)$/i.test(videoPath);
    const tmp = videoPath.replace(/(\.[^.]+)$/, '.subs$1');
    const args = ['-hide_banner', '-y', '-nostdin', '-i', videoPath];
    srts.forEach((x) => args.push('-i', x.file));
    args.push('-map', '0:v?', '-map', '0:a?');
    srts.forEach((_, i) => args.push('-map', `${i + 1}:0`));
    args.push('-c', 'copy', '-c:s', isMp4 ? 'mov_text' : 'srt');
    srts.forEach((x, i) => args.push(`-metadata:s:s:${i}`, `language=${ISO3[x.lang.split('-')[0]] || x.lang}`));
    if (isMp4) args.push('-movflags', '+faststart');
    args.push(tmp);
    return new Promise((resolve, reject) => {
      const c = spawn(ffmpeg, args, { windowsHide: true });
      this.procs.set(job.id, c);
      let err = '';
      c.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
      c.on('error', reject);
      c.on('close', (code) => {
        this.procs.delete(job.id);
        if (code !== 0) { fs.rmSync(tmp, { force: true }); return reject(new Error(err.trim().split(/\r?\n/).pop() || 'embedding failed')); }
        fs.rmSync(videoPath, { force: true });
        fs.renameSync(tmp, videoPath);
        return resolve();
      });
    });
  }

  probe(file) {
    const { ffprobe } = this.engine.paths();
    return new Promise((resolve, reject) => {
      execFile(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
        { windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
          if (err) return reject(err);
          try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
        });
    });
  }

  async ensureEditingMp4(job, file) {
    const info = await this.probe(file);
    const v = (info.streams || []).find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    const a = (info.streams || []).find((s) => s.codec_type === 'audio');
    const isMp4 = /\.mp4$/i.test(file);
    const vOk = !v || (v.codec_name === 'h264' && (!v.pix_fmt || v.pix_fmt === 'yuv420p'));
    const aOk = !a || a.codec_name === 'aac';
    if (isMp4 && vOk && aOk) return file;

    const duration = Number(info.format && info.format.duration) || job.duration || 0;
    const width = v ? v.width : 0;
    let enc = this.store.settings.encoder || 'auto';
    if (enc === 'auto') enc = await this.engine.detectEncoder();
    if (width > 4096 && enc !== 'cpu') enc = 'cpu'; // GPU H.264 encoders stop at 4096 px wide

    const base = file.replace(/\.[^.\\/]+$/, '');
    const out = isMp4 ? `${base}.converting.mp4` : `${base}.mp4`;
    const vArgs = vOk ? ['-c:v', 'copy'] : ({
      nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '19', '-b:v', '0', '-pix_fmt', 'yuv420p'],
      qsv: ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', '20', '-pix_fmt', 'nv12'],
      amf: ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', '18', '-qp_p', '20', '-pix_fmt', 'nv12'],
      cpu: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p'],
    }[enc] || ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p']);
    const aArgs = !a ? [] : (aOk ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k']);
    const hasSubs = (info.streams || []).some((s) => s.codec_type === 'subtitle');
    const args = ['-hide_banner', '-y', '-i', file,
      '-map', '0:v:0', ...(a ? ['-map', '0:a'] : []), ...(hasSubs ? ['-map', '0:s?', '-c:s', 'mov_text'] : []),
      ...vArgs, ...aArgs, '-map_metadata', '0', '-movflags', '+faststart',
      '-progress', 'pipe:1', '-nostats', out];

    const label = vOk ? 'Remuxing to MP4' : `Converting to H.264 MP4${enc !== 'cpu' ? ` (${enc.toUpperCase()})` : ''}`;
    this.update(job, { status: 'converting', stage: label, convertProgress: 0, speed: 0, eta: null });
    const { ffmpeg } = this.engine.paths();
    const started = Date.now();
    await new Promise((resolve, reject) => {
      const c = spawn(ffmpeg, args, { windowsHide: true, detached: !IS_WIN });
      this.procs.set(job.id, c);
      let errTail = '';
      c.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
      c.stdout.on('data', (d) => {
        const m = String(d).match(/out_time_us=(\d+)/g);
        if (m && duration) {
          const us = Number(m[m.length - 1].split('=')[1]);
          const cp = Math.min(1, us / 1e6 / duration);
          const elapsed = (Date.now() - started) / 1000;
          const eta = cp > 0.02 ? Math.round(elapsed / cp - elapsed) : null;
          this.update(job, { convertProgress: cp, eta }, { quiet: true });
        }
      });
      c.on('error', reject);
      c.on('close', (code) => {
        this.procs.delete(job.id);
        if (job._stopReason) { fs.rmSync(out, { force: true }); return reject(new Error('stopped')); }
        if (code === 0) return resolve();
        fs.rmSync(out, { force: true });
        const last = errTail.trim().split(/\r?\n/).slice(-2).join(' ');
        return reject(new Error(last || `ffmpeg exited with ${code}`));
      });
    });
    if (isMp4) {
      fs.rmSync(file, { force: true });
      fs.renameSync(out, file);
      return file;
    }
    fs.rmSync(file, { force: true });
    return out;
  }

  workDir(job) { return path.join(job.outDir, '.reelgrab-parts', job.id); }

  cleanWork(job) {
    const dir = this.workDir(job);
    fs.rmSync(dir, { recursive: true, force: true });
    try { fs.rmdirSync(path.dirname(dir)); } catch { /* not empty or gone */ }
  }

  get(id) { return this.jobs.find((j) => j.id === id); }

  pause(id) {
    const job = this.get(id);
    if (!job) return;
    const proc = this.procs.get(id);
    if (job.status === 'converting') return; // conversion can't resume, let it finish
    if (proc) { job._stopReason = 'pause'; killTree(proc); }
    this.update(job, { status: 'paused', stage: 'Paused', speed: 0, eta: null });
  }

  resume(id) {
    const job = this.get(id);
    if (!job || !['paused', 'error', 'canceled'].includes(job.status)) return;
    this.update(job, { status: 'queued', stage: 'Waiting', error: '', createdAt: job.status === 'paused' ? job.createdAt : Date.now() });
    this.pump();
  }

  retry(id) {
    const job = this.get(id);
    if (!job) return;
    this.update(job, { progress: 0, convertProgress: null });
    this.resume(id);
  }

  cancel(id) {
    const job = this.get(id);
    if (!job) return;
    const proc = this.procs.get(id);
    if (proc) { job._stopReason = 'cancel'; killTree(proc); } else this.cleanWork(job);
    this.update(job, { status: 'canceled', stage: 'Canceled', speed: 0, eta: null });
    this.pump();
  }

  remove(id) {
    const job = this.get(id);
    if (!job) return;
    if (this.procs.get(id)) this.cancel(id);
    else if (job.status !== 'done') this.cleanWork(job);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.persist();
    this.emit('list', this.jobs);
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => !['done', 'canceled'].includes(j.status));
    this.persist();
    this.emit('list', this.jobs);
  }

  pauseAll() { this.jobs.filter((j) => ['queued', 'starting', 'downloading'].includes(j.status)).forEach((j) => this.pause(j.id)); }
  resumeAll() { this.jobs.filter((j) => j.status === 'paused').forEach((j) => this.resume(j.id)); }

  stopAllForQuit() {
    for (const [id, proc] of this.procs) {
      const job = this.get(id);
      if (job) job._stopReason = 'pause';
      killTree(proc);
    }
  }
}

module.exports = { Queue, friendlyError, moveResults };
