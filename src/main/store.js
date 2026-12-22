// Tiny JSON persistence for settings, queue and history.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  outDir: '',
  defaultMode: 'original', // original | editing | audio
  defaultRes: 0, // 0 = best available
  audioFormat: 'mp3',
  subs: { langs: ['en'], auto: true, save: false, embed: false },
  maxConcurrent: 2,
  template: '%(title)s.%(ext)s',
  playlistSubfolder: true,
  cookiesBrowser: 'none',
  encoder: 'auto',
  preferSdr: true,
  embedThumb: false,
  autoUpdate: true,
  lastUpdateCheck: 0,
  notify: true,
  clipboardWatch: true,
  warnDuplicates: true,
  // Converter
  convertPreset: 'h264',
  convertAudioPreset: 'mp3',
  convertImagePreset: 'png',
  convertQuality: 'high',
  convertOutMode: 'source', // source | folder
  convertOutDir: '',
  convertConcurrent: 1,
  convertRate: { mode: 'crf' },
  userPresets: [], // [{ id, name, base, opts }]
  extension: { firefoxXpi: '' },
  // App updates
  autoCheckUpdates: true,
  skipVersion: '',
  lastUpdateCheckApp: 0,
};

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

class Store {
  constructor(dir, defaultOutDir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.files = {
      settings: path.join(dir, 'settings.json'),
      queue: path.join(dir, 'queue.json'),
      history: path.join(dir, 'history.json'),
      converts: path.join(dir, 'converts.json'),
    };
    const saved = readJson(this.files.settings, {});
    this.settings = { ...DEFAULTS, ...saved, subs: { ...DEFAULTS.subs, ...(saved.subs || {}) } };
    if (!this.settings.outDir) this.settings.outDir = defaultOutDir;
    this.history = readJson(this.files.history, []);
  }

  setSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    if (patch.subs) this.settings.subs = { ...this.settings.subs, ...patch.subs };
    writeJson(this.files.settings, this.settings);
    return this.settings;
  }

  loadQueue() { return readJson(this.files.queue, []); }
  saveQueue(jobs) {
    const clean = jobs.map(({ _stopReason, ...j }) => j);
    writeJson(this.files.queue, clean);
  }

  loadConverts() { return readJson(this.files.converts, []); }
  saveConverts(items) {
    writeJson(this.files.converts, items.map(({ _stop, ...i }) => i));
  }

  addHistory(job) {
    const entry = {
      id: job.id,
      url: job.url,
      videoId: job.videoId,
      title: job.title,
      channel: job.channel,
      site: job.site,
      thumbnail: job.thumbnail,
      duration: job.duration,
      mode: job.mode,
      res: job.res,
      audioFormat: job.audioFormat,
      filePath: job.filePath,
      size: job.size,
      kind: job.kind || 'download',
      preset: job.preset || '',
      date: Date.now(),
    };
    this.history = [entry, ...this.history.filter((h) => h.id !== job.id)].slice(0, 2000);
    writeJson(this.files.history, this.history);
    return entry;
  }

  removeHistory(id) {
    this.history = this.history.filter((h) => h.id !== id);
    writeJson(this.files.history, this.history);
  }

  clearHistory() {
    this.history = [];
    writeJson(this.files.history, this.history);
  }

  findDuplicate(url, videoId) {
    return this.history.find((h) => (videoId && h.videoId === videoId) || h.url === url) || null;
  }
}

module.exports = { Store, DEFAULTS };
