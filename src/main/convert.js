// Converter queue (the Permute side): probe files, thumbnails, run ffmpeg presets with progress.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { buildConvert, presetById, defaultPresetFor, estimateSize } = require('./presets');

const IS_WIN = process.platform === 'win32';
const IMAGE_CODECS = new Set(['png', 'mjpeg', 'jpegls', 'webp', 'bmp', 'tiff', 'gif', 'heif', 'hevc_image', 'av1_image', 'jpeg2000', 'jpegxl', 'targa', 'ppm', 'psd', 'exr', 'dpx']);
const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|tiff?|heic|heif|avif|jxl|tga|psd|exr|dpx)$/i;

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (IS_WIN) {
    try { execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch { /* */ }
  } else {
    try { child.kill('SIGKILL'); } catch { /* */ }
  }
}

function uniquePath(p, taken = new Set()) {
  const used = (c) => fs.existsSync(c) || taken.has(path.resolve(c));
  if (!used(p)) return p;
  const ext = path.extname(p);
  const base = p.slice(0, -ext.length || undefined);
  for (let i = 1; i < 1000; i++) {
    const c = `${base} (${i})${ext}`;
    if (!used(c)) return c;
  }
  return `${base} (${Date.now()})${ext}`;
}

function parseFps(r) {
  if (!r || r === '0/0') return 0;
  const [a, b] = String(r).split('/').map(Number);
  return b ? Math.round((a / b) * 100) / 100 : a;
}

class ConvertQueue extends EventEmitter {
  constructor({ engine, store, thumbDir }) {
    super();
    this.engine = engine;
    this.store = store;
    this.thumbDir = thumbDir;
    this.items = [];
    this.procs = new Map();
    this.reserved = new Set(); // output paths claimed by running conversions
    fs.mkdirSync(thumbDir, { recursive: true });
  }

  load(saved) {
    this.items = (saved || []).filter((i) => i && i.path).map((i) => (
      ['converting', 'queued', 'probing'].includes(i.status) ? { ...i, status: 'ready', progress: 0, stage: '' } : i));
  }

  list() { return this.items; }
  get(id) { return this.items.find((i) => i.id === id); }

  persist() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.store.saveConverts(this.items), 400);
  }

  update(item, patch, { quiet = false } = {}) {
    Object.assign(item, patch);
    if (item.info && item.opts) item.estimate = estimateSize({ ...item.info, path: item.path }, item.opts);
    if (!quiet) this.persist();
    this.emit('item', item);
  }

  // Paths the media:// protocol may serve (files the user added + our thumbnails).
  isAllowed(p) {
    const n = path.resolve(p);
    if (n.startsWith(path.resolve(this.thumbDir) + path.sep)) return true;
    return this.items.some((i) => path.resolve(i.path) === n || (i.output && path.resolve(i.output) === n));
  }

  async add(paths) {
    const s = this.store.settings;
    const added = [];
    for (const p of paths) {
      let stat;
      try { stat = fs.statSync(p); } catch { continue; }
      if (stat.isDirectory()) {
        // Folder dropped: take the media files directly inside it.
        const kids = fs.readdirSync(p).map((n) => path.join(p, n)).filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
        added.push(...await this.add(kids.filter((f) => /\.(mp4|mov|mkv|webm|avi|m4v|mts|m2ts|wmv|flv|mxf|3gp|ts|mp3|m4a|wav|flac|aac|ogg|opus|wma|aiff?|png|jpe?g|webp|bmp|tiff?|heic|heif|avif|gif)$/i.test(f))));
        continue;
      }
      const item = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        path: p,
        name: path.basename(p),
        dir: path.dirname(p),
        size: stat.size,
        status: 'probing',
        progress: 0,
        stage: 'Reading file',
        preset: '',
        opts: null,
        info: null,
        thumb: '',
        output: '',
        error: '',
        createdAt: Date.now(),
      };
      this.items.push(item);
      added.push(item);
      this.emit('list', this.items);
      // eslint-disable-next-line no-await-in-loop
      await this.inspect(item, s);
    }
    this.persist();
    return added;
  }

  async inspect(item, s) {
    try {
      const pr = await this.probe(item.path);
      const streams = pr.streams || [];
      const v = streams.find((x) => x.codec_type === 'video' && !(x.disposition && x.disposition.attached_pic));
      const a = streams.find((x) => x.codec_type === 'audio');
      const duration = Number(pr.format && pr.format.duration) || Number(v && v.duration) || 0;
      let kind = 'video';
      if (!v && a) kind = 'audio';
      else if (!v && !a) throw new Error('No audio or video found in this file.');
      else if (v && (IMAGE_EXT.test(item.path) || (IMAGE_CODECS.has(v.codec_name) && (!duration || Number(v.nb_frames) <= 1) && !a))) kind = 'image';
      if (/\.gif$/i.test(item.path)) kind = 'video'; // animated GIF in, video/GIF out
      let width = v ? v.width : 0;
      let height = v ? v.height : 0;
      const rotTag = v && ((v.tags && v.tags.rotate) || ((v.side_data_list || []).find((d) => d.rotation !== undefined) || {}).rotation);
      if (rotTag && Math.abs(Number(rotTag)) % 180 === 90) [width, height] = [height, width];
      const info = {
        kind,
        width,
        height,
        duration: kind === 'image' ? 0 : duration,
        fps: v ? parseFps(v.avg_frame_rate || v.r_frame_rate) : 0,
        vcodec: v ? v.codec_name : '',
        acodec: a ? a.codec_name : '',
        hasAudio: !!a,
        bitrate: Number(pr.format && pr.format.bit_rate) || 0,
        size: item.size,
        hdr: !!(v && /smpte2084|arib-std-b67/.test(v.color_transfer || '')),
        pixFmt: v ? v.pix_fmt : '',
      };
      const preset = defaultPresetFor(kind, kind === 'audio' ? s.convertAudioPreset : kind === 'image' ? s.convertImagePreset : s.convertPreset);
      const opts = {
        preset,
        rate: { ...(s.convertRate || { mode: 'crf' }) }, // crf left empty = the codec's own default
        audioKbps: 0,
        imgQuality: 0,
        bitDepth: 0,
        cropAspect: '',
        resize: 0,
        fps: 0,
        targetMB: 0,
        trim: null,
        crop: null,
        rotate: 0,
        flipH: false,
        flipV: false,
        removeAudio: false,
      };
      this.update(item, { info, opts, preset, status: 'ready', stage: '' });
      if (kind !== 'audio') {
        const thumb = path.join(this.thumbDir, `${item.id}.jpg`);
        await this.grab(item.path, kind === 'image' ? 0 : Math.min(duration * 0.1, 5), 360, thumb).catch(() => null);
        if (fs.existsSync(thumb)) this.update(item, { thumb });
      }
    } catch (e) {
      this.update(item, { status: 'error', error: e.message || 'Not a media file.', stage: '' });
    }
  }

  probe(file) {
    const { ffprobe } = this.engine.paths();
    return new Promise((resolve, reject) => {
      execFile(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file],
        { windowsHide: true, maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => {
          if (err) return reject(new Error('Not a media file ffmpeg can read.'));
          try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
        });
    });
  }

  // Grab one frame. With out=null returns a JPEG buffer.
  grab(file, t, width, out) {
    const { ffmpeg } = this.engine.paths();
    const args = ['-hide_banner', '-loglevel', 'error'];
    if (t > 0) args.push('-ss', Number(t).toFixed(3));
    args.push('-i', file, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-q:v', '4');
    if (out) args.push('-y', out); else args.push('-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1');
    return new Promise((resolve, reject) => {
      const c = spawn(ffmpeg, args, { windowsHide: true });
      const chunks = [];
      c.stdout.on('data', (d) => chunks.push(d));
      c.on('error', reject);
      c.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('frame grab failed'))));
    });
  }

  async frame(file, t, width = 960) {
    const buf = await this.grab(file, t, width, null);
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  }

  // Lightweight H.264 proxy for formats the built-in player can't decode (HEVC, ProRes, AVI, DNxHR...).
  // Keyframe every 10 frames so scrubbing is instant. Cached until the item is removed.
  preview(id, onProgress) {
    const item = this.get(id);
    if (!item) return Promise.reject(new Error('Unknown file'));
    this.previews = this.previews || new Map();
    if (this.previews.has(id)) return this.previews.get(id);
    const out = path.join(this.thumbDir, `p_${id}.mp4`);
    if (fs.existsSync(out)) return Promise.resolve(out);
    const tmp = path.join(this.thumbDir, `p_${id}.part.mp4`);
    const { ffmpeg } = this.engine.paths();
    const dur = (item.info && item.info.duration) || 0;
    const args = ['-hide_banner', '-y', '-nostdin', '-hwaccel', 'auto', '-i', item.path, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', 'scale=w=960:h=960:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'fastdecode', '-crf', '30', '-g', '10',
      '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', tmp];
    const job = new Promise((resolve, reject) => {
      const c = spawn(ffmpeg, args, { windowsHide: true });
      this.previewProcs = this.previewProcs || new Map();
      this.previewProcs.set(id, c);
      let err = '';
      c.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
      c.stdout.on('data', (d) => {
        const m = String(d).match(/out_time_us=(\d+)/g);
        if (m && dur && onProgress) onProgress(Math.min(1, Number(m[m.length - 1].split('=')[1]) / 1e6 / dur));
      });
      c.on('error', reject);
      c.on('close', (code) => {
        this.previewProcs.delete(id);
        if (code === 0) { fs.renameSync(tmp, out); resolve(out); return; }
        fs.rmSync(tmp, { force: true });
        reject(new Error(err.trim().split(/\r?\n/).pop() || 'Preview failed'));
      });
    });
    this.previews.set(id, job);
    job.catch(() => this.previews.delete(id));
    return job;
  }

  dropPreview(id) {
    const c = this.previewProcs && this.previewProcs.get(id);
    if (c) killTree(c);
    if (this.previews) this.previews.delete(id);
    fs.rmSync(path.join(this.thumbDir, `p_${id}.mp4`), { force: true });
  }

  setOptions(id, patch) {
    const item = this.get(id);
    if (!item || !item.opts) return null;
    const opts = { ...item.opts, ...patch };
    // A CRF number means different things per codec (H.264 18 ≈ AV1 30): reset it when the codec changes.
    if (patch.preset && patch.preset !== item.opts.preset && !patch.rate && opts.rate && opts.rate.mode === 'crf'
      && presetById(patch.preset).codec !== presetById(item.opts.preset).codec) opts.rate = { mode: 'crf', ...(opts.rate.step ? { step: opts.rate.step } : {}) };
    if (patch.preset && patch.preset !== item.opts.preset && !('audioKbps' in patch)) opts.audioKbps = 0;
    // Remux can't take filters.
    if (!presetById(opts.preset).filters) Object.assign(opts, { resize: 0, crop: null, rotate: 0, flipH: false, flipV: false, fps: 0 });
    this.update(item, { opts, preset: opts.preset, ...(item.status === 'done' || item.status === 'error' || item.status === 'canceled' ? { status: 'ready', progress: 0, error: '' } : {}) });
    return item;
  }

  start(ids) {
    const pick = ids && ids.length ? ids.map((id) => this.get(id)).filter(Boolean) : this.items;
    for (const it of pick) {
      if (['ready', 'error', 'canceled'].includes(it.status) && it.opts) this.update(it, { status: 'queued', progress: 0, error: '', stage: 'Waiting' });
    }
    this.pump();
  }

  running() { return this.items.filter((i) => i.status === 'converting').length; }

  pump() {
    const max = Math.max(1, Number(this.store.settings.convertConcurrent) || 1);
    for (const it of this.items.filter((i) => i.status === 'queued')) {
      if (this.running() >= max) break;
      this.run(it);
    }
  }

  outputPath(item) {
    const p = presetById(item.opts.preset);
    const s = this.store.settings;
    const dir = s.convertOutDir && s.convertOutMode === 'folder' ? s.convertOutDir : item.dir;
    const base = item.name.replace(/\.[^.]+$/, '');
    const out = uniquePath(path.join(dir, `${base}.${p.ext}`), this.reserved);
    this.reserved.add(path.resolve(out));
    return out;
  }

  async resolveEncoder(codec) {
    const pref = this.store.settings.encoder || 'auto';
    if (!['h264', 'hevc', 'av1'].includes(codec)) return 'cpu';
    if (pref === 'auto') return this.engine.detectEncoder(codec);
    return pref;
  }

  async run(item, forceCpu = false) {
    // Claim the item synchronously so a second pump() can't start it twice.
    this.update(item, { status: 'converting', progress: 0, stage: 'Starting', eta: null, error: '' }, { quiet: true });
    const out = this.outputPath(item);
    try { await this.runTo(item, out, forceCpu); } finally { this.reserved.delete(path.resolve(out)); }
  }

  async runTo(item, out, forceCpu) {
    const p = presetById(item.opts.preset);
    const tmp = out.replace(/(\.[^.]+)$/, '.reelgrab-tmp$1');
    const passlog = path.join(os.tmpdir(), `reelgrab-${item.id}`);
    const enc = forceCpu ? 'cpu' : await this.resolveEncoder(p.codec);
    let plan;
    try {
      plan = buildConvert({ path: item.path, ...item.info }, item.opts, { encoder: enc, output: tmp, passlog, nullDev: IS_WIN ? 'NUL' : '/dev/null' });
    } catch (e) {
      this.update(item, { status: 'error', error: e.message, stage: '' });
      this.pump();
      return;
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const encLabel = plan.encoder && plan.encoder !== 'cpu' ? ` · ${plan.encoder.toUpperCase()}` : '';
    this.update(item, { status: 'converting', progress: 0, stage: `${p.name}${encLabel}`, eta: null, error: '', speed: '' });
    const started = Date.now();
    const total = plan.passes.length;
    const { ffmpeg } = this.engine.paths();
    let errTail = '';
    try {
      for (let i = 0; i < total; i++) {
        if (total > 1) this.update(item, { stage: `${p.name}${encLabel} · pass ${i + 1} of ${total}` }, { quiet: true });
        // eslint-disable-next-line no-await-in-loop
        await new Promise((resolve, reject) => {
          const c = spawn(ffmpeg, plan.passes[i], { windowsHide: true, cwd: os.tmpdir() });
          this.procs.set(item.id, c);
          c.stderr.on('data', (d) => { errTail = (errTail + d).slice(-3000); });
          let buf = '';
          c.stdout.on('data', (d) => {
            buf += d;
            const lines = buf.split(/\r?\n/);
            buf = lines.pop();
            let us = null; let speed = null;
            for (const l of lines) {
              if (l.startsWith('out_time_us=')) us = Number(l.slice(12));
              if (l.startsWith('speed=')) speed = l.slice(6).trim();
            }
            if (us !== null && plan.duration) {
              const passP = Math.min(1, Math.max(0, us / 1e6 / plan.duration));
              const overall = (i + passP) / total;
              const elapsed = (Date.now() - started) / 1000;
              const eta = overall > 0.02 ? Math.round(elapsed / overall - elapsed) : null;
              this.update(item, { progress: overall, eta, speed: speed && speed !== 'N/A' ? speed : item.speed }, { quiet: true });
            }
          });
          c.on('error', reject);
          c.on('close', (code) => {
            this.procs.delete(item.id);
            if (item._stop) return reject(new Error('stopped'));
            if (code === 0) return resolve();
            const lines = errTail.trim().split(/\r?\n/).filter((l) => !/^\s*(frame=|size=)|Conversion failed|Qavg|muxing overhead/.test(l));
            const hit = lines.filter((l) => /error|invalid|unable|could not|not supported|no such|failed|too small|cannot/i.test(l));
            const last = (hit.length ? hit.slice(-2) : lines.slice(-2)).join(' ').replace(/\[[^\]]+ @ 0x[0-9a-f]+\]\s*/g, '');
            return reject(new Error(last || `ffmpeg exited with code ${code}`));
          });
        });
      }
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      if (item._stop) {
        const why = item._stop; delete item._stop;
        this.update(item, { status: why === 'remove' ? 'canceled' : 'canceled', stage: 'Canceled', progress: 0, eta: null });
        this.pump();
        return;
      }
      if (plan.encoder && plan.encoder !== 'cpu' && !forceCpu) {
        // Hardware encoder refused this file (size, profile, driver). Retry on the CPU.
        this.update(item, { stage: 'GPU encoder failed, retrying on CPU' }, { quiet: true });
        await this.runTo(item, out, true);
        return;
      }
      this.update(item, { status: 'error', error: e.message.slice(0, 300), stage: '', eta: null });
      this.pump();
      return;
    } finally {
      for (const ext of ['-0.log', '-0.log.mbtree', '-0.log.temp', '-0.log.mbtree.temp']) fs.rmSync(passlog + ext, { force: true });
    }
    fs.renameSync(tmp, out);
    let outSize = 0;
    try { outSize = fs.statSync(out).size; } catch { /* */ }
    // Download -> convert with "keep original" off: the downloaded file goes once the conversion worked.
    if (item.deleteSource && outSize > 0 && path.resolve(item.path) !== path.resolve(out)) fs.rmSync(item.path, { force: true });
    this.update(item, { status: 'done', progress: 1, output: out, outSize, stage: '', eta: null, finishedAt: Date.now(), tookSec: Math.round((Date.now() - started) / 1000) });
    this.emit('done', item);
    this.pump();
  }

  cancel(id) {
    const it = this.get(id);
    if (!it) return;
    const proc = this.procs.get(id);
    if (proc) { it._stop = 'cancel'; killTree(proc); } else if (it.status === 'queued') this.update(it, { status: 'ready', stage: '' });
  }

  remove(id) {
    const it = this.get(id);
    if (!it) return;
    if (this.procs.get(id)) { it._stop = 'remove'; killTree(this.procs.get(id)); }
    if (it.thumb) fs.rmSync(it.thumb, { force: true });
    this.dropPreview(id);
    this.items = this.items.filter((x) => x.id !== id);
    this.persist();
    this.emit('list', this.items);
  }

  clear(which) {
    const keep = (i) => (which === 'all' ? ['converting'].includes(i.status) : !['done', 'canceled'].includes(i.status));
    for (const i of this.items) if (!keep(i)) { if (i.thumb) fs.rmSync(i.thumb, { force: true }); this.dropPreview(i.id); }
    this.items = this.items.filter(keep);
    this.persist();
    this.emit('list', this.items);
  }

  stopAll() {
    for (const [id, proc] of this.procs) {
      const it = this.get(id);
      if (it) it._stop = 'cancel';
      killTree(proc);
    }
  }
}

module.exports = { ConvertQueue };
