// Pure helpers: turn yt-dlp JSON into UI-friendly data and build yt-dlp arguments.
// No Electron imports here so it can be unit-tested with plain Node.

const RES_LABELS = {
  4320: '8K', 2880: '5K', 2160: '4K', 1440: '2K', 1080: 'Full HD', 720: 'HD',
  480: 'SD', 360: 'SD', 240: 'Low', 144: 'Low',
};

function resLabel(p) {
  if (RES_LABELS[p]) return RES_LABELS[p];
  if (p >= 4000) return '8K';
  if (p >= 2000) return '4K';
  if (p >= 1400) return '2K';
  if (p >= 1000) return 'Full HD';
  if (p >= 700) return 'HD';
  return 'SD';
}

// Snap odd heights (e.g. 1076, 2026) onto the standard ladder so rows stay clean.
const LADDER = [144, 240, 360, 480, 720, 1080, 1440, 2160, 2880, 4320];
function snapRes(p) {
  if (!p) return 0;
  let best = LADDER[0];
  for (const r of LADDER) if (Math.abs(r - p) < Math.abs(best - p)) best = r;
  return Math.abs(best - p) / best < 0.12 ? best : p;
}

function codecFamily(vcodec) {
  const v = (vcodec || '').toLowerCase();
  if (/^(avc|h264)/.test(v)) return 'H.264';
  if (/^(hev|hvc|h265)/.test(v)) return 'HEVC';
  if (/^av0?1/.test(v)) return 'AV1';
  if (/^vp0?9/.test(v)) return 'VP9';
  if (/^vp0?8/.test(v)) return 'VP8';
  return v ? v.split('.')[0].toUpperCase() : '';
}

function isVideo(f) {
  return f.vcodec !== 'none' && !!(f.height || f.width) && f.ext !== 'mhtml' && f.format_note !== 'storyboard';
}
function isAudioOnly(f) {
  if (f.vcodec === 'none') return !!f.acodec && f.acodec !== 'none';
  return !f.vcodec && !f.height && !f.width && !!f.acodec && f.acodec !== 'none';
}
function fsize(f, duration) {
  if (f.filesize) return f.filesize;
  if (f.filesize_approx) return f.filesize_approx;
  if (f.tbr && duration) return Math.round((f.tbr * 1000 / 8) * duration);
  return 0;
}

function bestThumb(info) {
  if (info.thumbnail) return info.thumbnail;
  const t = (info.thumbnails || []).filter((x) => x.url && !/\.webp/.test(x.url));
  const all = t.length ? t : (info.thumbnails || []);
  if (!all.length) return '';
  const sorted = [...all].sort((a, b) => ((a.width || 0) * (a.height || 0)) - ((b.width || 0) * (b.height || 0)));
  // Mid-size thumbnail keeps memory low but still looks sharp in cards.
  const mid = sorted.find((x) => (x.width || 0) >= 320) || sorted[sorted.length - 1];
  return mid.url;
}

// Build the list of quality rows for a single video.
function buildQualityRows(info) {
  const duration = info.duration || 0;
  const formats = info.formats || [];
  const videos = formats.filter(isVideo);
  const audios = formats.filter(isAudioOnly);
  const pickAudio = (preferAac) => {
    const stereo = audios.filter((a) => !a.audio_channels || a.audio_channels <= 2)
      .filter((a) => !/drc/i.test(a.format_id || '') && !/drc/i.test(a.format_note || ''));
    const pool = stereo.length ? stereo : audios;
    const aac = pool.filter((a) => /mp4a|aac/.test(a.acodec || ''));
    const use = preferAac && aac.length ? aac : pool;
    return use.reduce((b, a) => ((a.abr || a.tbr || 0) > (b?.abr || b?.tbr || 0) ? a : b), null);
  };
  const audioBest = pickAudio(false);
  const audioAac = pickAudio(true);

  const groups = new Map();
  for (const f of videos) {
    const p = snapRes(Math.min(f.width || f.height, f.height || f.width));
    if (!groups.has(p)) groups.set(p, []);
    groups.get(p).push(f);
  }

  const rows = [];
  for (const [p, list] of groups) {
    const fps = Math.max(...list.map((f) => Math.round(f.fps || 0)));
    const hdr = list.some((f) => f.dynamic_range && f.dynamic_range !== 'SDR');
    const codecs = [...new Set(list.map((f) => codecFamily(f.vcodec)).filter(Boolean))];
    const hasH264 = codecs.includes('H.264');
    // Same priority yt-dlp uses by default: fps, then codec (AV1 > VP9 > HEVC > H.264), then bitrate.
    const RANK = { AV1: 5, VP9: 4, HEVC: 3, 'H.264': 2, VP8: 1 };
    const pickBest = (arr) => arr.reduce((b, f) => {
      const score = (x) => (Math.round(x.fps || 0) * 1e7) + ((RANK[codecFamily(x.vcodec)] || 0) * 1e5) + (x.tbr || 0);
      return !b || score(f) > score(b) ? f : b;
    }, null);
    const pickEditSource = (arr) => arr.reduce((b, f) => {
      // With vcodec:h264 yt-dlp falls back to VP9 before AV1 when no H.264 exists.
      const R = { 'H.264': 5, VP9: 4, AV1: 3, HEVC: 2 };
      const score = (x) => (Math.round(x.fps || 0) * 1e7) + ((R[codecFamily(x.vcodec)] || 0) * 1e5) + (x.tbr || 0);
      return !b || score(f) > score(b) ? f : b;
    }, null);
    const direct = list.filter((f) => f.protocol !== 'm3u8_native' && f.protocol !== 'm3u8');
    const pool = direct.length ? direct : list;
    const origVideo = pickBest(pool);
    const editVideo = pickEditSource(pool);
    const muxed = (f) => f && f.acodec && f.acodec !== 'none';
    const origSize = fsize(origVideo, duration) + (muxed(origVideo) ? 0 : fsize(audioBest || {}, duration));
    const editSize = fsize(editVideo, duration) + (muxed(editVideo) ? 0 : fsize(audioAac || audioBest || {}, duration));
    rows.push({
      res: p,
      label: `${p}p`,
      tag: resLabel(p),
      fps,
      hdr,
      codecs,
      hasH264,
      sizeOriginal: origSize,
      sizeEditing: editSize,
      // When no H.264 stream exists at this height, editing mode must re-encode.
      needsConvert: !hasH264,
    });
  }
  rows.sort((a, b) => b.res - a.res);
  return rows;
}

function buildSubtitleLangs(info) {
  const out = [];
  const seen = new Set();
  const add = (code, name, auto) => {
    const key = `${auto ? 'a' : 'm'}:${code}`;
    if (seen.has(key) || code === 'live_chat') return;
    seen.add(key);
    out.push({ code, name: name || code, auto });
  };
  for (const [code, tracks] of Object.entries(info.subtitles || {})) add(code, tracks?.[0]?.name, false);
  // Auto captions: only the track in the video's own language. YouTube also lists 150+ machine
  // translations that often fail or stall (rate limited), so those are never offered.
  const auto = info.automatic_captions || {};
  const clean = (n) => String(n || '').replace(/\s*\(Original\)/i, '');
  const orig = Object.keys(auto).filter((c) => /-orig$/.test(c));
  for (const key of orig) {
    const base = key.replace(/-orig$/, '');
    // Request the "-orig" track itself: plain "en" can be a re-translation that YouTube rate-limits.
    add(key, `${clean(auto[key]?.[0]?.name) || base} (auto)`, true);
  }
  // Other sites rarely translate: list their few auto tracks as they are.
  const keys = Object.keys(auto);
  if (!orig.length && keys.length && keys.length <= 6) for (const k of keys) add(k, `${auto[k]?.[0]?.name || k} (auto)`, true);
  return out;
}

const SITE_NAMES = { youtube: 'YouTube', youtubetab: 'YouTube', vimeo: 'Vimeo', tiktok: 'TikTok', instagram: 'Instagram', twitter: 'X', facebook: 'Facebook', reddit: 'Reddit', twitch: 'Twitch', twitchvod: 'Twitch', soundcloud: 'SoundCloud', dailymotion: 'Dailymotion', generic: 'Web' };
function siteName(info) {
  const k = String(info.extractor_key || '').toLowerCase();
  return SITE_NAMES[k] || info.extractor_key || info.webpage_url_domain || '';
}

function summarizeVideo(info) {
  return {
    kind: 'video',
    id: info.id,
    url: info.webpage_url || info.original_url,
    title: info.title || info.id,
    channel: info.channel || info.uploader || info.creator || '',
    site: siteName(info),
    domain: info.webpage_url_domain || '',
    duration: info.duration || 0,
    views: info.view_count || 0,
    uploadDate: info.upload_date || '',
    thumbnail: bestThumb(info),
    rows: buildQualityRows(info),
    subtitles: buildSubtitleLangs(info),
    hasAudio: (info.formats || []).some((f) => f.acodec && f.acodec !== 'none'),
    isLive: !!info.is_live,
  };
}

function summarizePlaylist(info) {
  const entries = (info.entries || []).filter(Boolean).map((e, i) => ({
    index: i + 1,
    id: e.id,
    url: e.url && /^https?:/.test(e.url) ? e.url : (e.webpage_url || e.original_url || e.url),
    title: e.title || e.id || `Item ${i + 1}`,
    duration: e.duration || 0,
    channel: e.channel || e.uploader || '',
    thumbnail: bestThumb(e),
    isPlaylist: e._type === 'playlist' || /YoutubeTab/.test(e.ie_key || ''),
  }));
  return {
    kind: 'playlist',
    id: info.id,
    url: info.webpage_url || info.original_url,
    title: info.title || 'Playlist',
    channel: info.channel || info.uploader || '',
    site: siteName(info),
    thumbnail: bestThumb(info) || entries.find((e) => e.thumbnail)?.thumbnail || '',
    count: entries.length,
    entries,
  };
}

// YouTube channel root URLs return tabs, not videos. Point them at the Videos tab.
function normalizeUrl(raw) {
  let url = String(raw || '').trim();
  if (!url) return url;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtube.com') {
      const m = u.pathname.match(/^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/?$/);
      if (m) { u.pathname = `/${m[1]}/videos`; return u.toString(); }
    }
  } catch { /* leave as typed */ }
  return url;
}

function urlHasVideoAndList(url) {
  try {
    const u = new URL(url);
    return !!(u.searchParams.get('v') && u.searchParams.get('list'));
  } catch { return false; }
}

const AUDIO_FORMATS = {
  mp3: { label: 'MP3', note: 'Best VBR, plays everywhere', args: ['-x', '--audio-format', 'mp3', '--audio-quality', '0'] },
  m4a: { label: 'M4A (AAC)', note: 'No re-encode when possible', args: ['-x', '--audio-format', 'm4a'] },
  wav: { label: 'WAV', note: 'Uncompressed, for editing', args: ['-x', '--audio-format', 'wav'] },
  original: { label: 'Original', note: 'Opus/AAC as served, no conversion', args: ['-x'] },
};

/**
 * Build yt-dlp arguments for a job.
 * opts: { url, mode: 'original'|'editing'|'audio', res (number|0 = best), audioFormat,
 *         subs: { langs: [], auto: bool, save: bool, embed: bool },
 *         outDir, tempDir, template, preferSdr, embedThumb, cookiesBrowser,
 *         noPlaylist, playlistIndex }
 * engine: { ytdlp, ffmpegDir, deno }
 */
function buildArgs(opts, engine) {
  const a = [];
  a.push('--newline', '--progress', '--no-colors', '--encoding', 'utf-8');
  a.push('--progress-template',
    'download:@@P %(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.vcodec)s|%(info.acodec)s|%(progress.fragment_index)s|%(progress.fragment_count)s');
  a.push('--print', 'after_move:@@F %(filepath)s');
  if (engine.ffmpegDir) a.push('--ffmpeg-location', engine.ffmpegDir);
  if (engine.deno) a.push('--js-runtimes', `deno:${engine.deno}`);
  if (opts.cookiesBrowser && opts.cookiesBrowser !== 'none') a.push('--cookies-from-browser', opts.cookiesBrowser);
  a.push('--no-playlist');
  a.push('-P', `home:${opts.outDir}`);
  if (opts.tempDir) a.push('-P', `temp:${opts.tempDir}`);
  a.push('-o', opts.template || '%(title)s.%(ext)s');
  a.push('--windows-filenames', '--trim-filenames', '180');
  a.push('--concurrent-fragments', '4');
  a.push('--embed-metadata');
  if (opts.embedChapters !== false) a.push('--embed-chapters');

  const res = Number(opts.res) || 0;
  const resSort = res ? `res:${res}` : 'res';
  if (opts.mode === 'audio') {
    const af = AUDIO_FORMATS[opts.audioFormat] || AUDIO_FORMATS.mp3;
    const sel = opts.audioFormat === 'm4a' ? 'ba[ext=m4a]/ba/b' : 'ba/b';
    a.push('-f', sel, '-S', 'ach:2');
    a.push(...af.args);
    if (opts.embedThumb !== false && opts.audioFormat !== 'wav') a.push('--embed-thumbnail');
  } else if (opts.mode === 'editing') {
    a.push('-f', 'bv*+ba/b');
    a.push('-S', `${resSort},hdr:sdr,vcodec:h264,acodec:aac,ach:2`);
    a.push('--merge-output-format', 'mp4/mkv');
  } else {
    a.push('-f', 'bv*+ba/b');
    const sort = [resSort];
    if (opts.preferSdr) sort.push('hdr:sdr');
    sort.push('ach:2');
    a.push('-S', sort.join(','));
    a.push('--merge-output-format', 'mp4/mkv');
    if (opts.embedThumb) a.push('--embed-thumbnail');
  }

  const subs = opts.subs || {};
  if ((subs.save || subs.embed) && subs.langs && subs.langs.length) {
    const embed = subs.embed && opts.mode !== 'audio';
    // --write-subs together with --embed-subs keeps the .srt next to the video.
    if (subs.save) a.push('--write-subs');
    if (subs.auto) a.push('--write-auto-subs');
    a.push('--sub-langs', subs.langs.join(','));
    a.push('--convert-subs', 'srt');
    if (embed) a.push('--embed-subs');
  }

  // Only part of the video: yt-dlp asks ffmpeg for that time range. Keyframes are forced at the cuts so
  // the clip starts exactly where asked (costs a re-encode of the clip).
  if (opts.section && opts.section.end > opts.section.start) {
    a.push('--download-sections', `*${opts.section.start.toFixed(2)}-${opts.section.end.toFixed(2)}`);
    if (opts.section.precise !== false) a.push('--force-keyframes-at-cuts');
  }

  a.push('--', opts.url);
  return a;
}

module.exports = {
  resLabel, snapRes, codecFamily, buildQualityRows, buildSubtitleLangs,
  summarizeVideo, summarizePlaylist, normalizeUrl, urlHasVideoAndList,
  buildArgs, AUDIO_FORMATS,
};
