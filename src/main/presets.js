// Converter presets and the ffmpeg argument builder. Pure module (no Electron), unit-testable.

const PRESETS = [
  // Video
  { id: 'h264', group: 'video', name: 'H.264 MP4', desc: 'Editing-ready, plays everywhere', ext: 'mp4', codec: 'h264', quality: true, target: true, filters: true },
  { id: 'hevc', group: 'video', name: 'HEVC MP4', desc: 'H.265, about half the size of H.264', ext: 'mp4', codec: 'hevc', quality: true, target: true, filters: true },
  { id: 'av1', group: 'video', name: 'AV1 MP4', desc: 'Smallest files, modern players', ext: 'mp4', codec: 'av1', quality: true, target: true, filters: true },
  { id: 'vp9', group: 'video', name: 'WebM (VP9)', desc: 'For the web, transparent-friendly', ext: 'webm', codec: 'vp9', quality: true, target: true, filters: true },
  { id: 'prores', group: 'video', name: 'ProRes 422', desc: 'Smooth editing, large files', ext: 'mov', codec: 'prores', profile: 2, filters: true },
  { id: 'prores_hq', group: 'video', name: 'ProRes 422 HQ', desc: 'Mastering / grading intermediate', ext: 'mov', codec: 'prores', profile: 3, filters: true },
  { id: 'prores_proxy', group: 'video', name: 'ProRes Proxy', desc: 'Light proxies for heavy footage', ext: 'mov', codec: 'prores', profile: 0, filters: true },
  { id: 'dnxhr', group: 'video', name: 'DNxHR HQ', desc: 'Avid / Resolve intermediate', ext: 'mov', codec: 'dnxhr', filters: true },
  { id: 'remux', group: 'video', name: 'Remux to MP4', desc: 'Change the container only. Instant, lossless', ext: 'mp4', codec: 'copy', filters: false },
  // Animated
  { id: 'gif', group: 'animated', name: 'GIF', desc: 'High-quality palette GIF', ext: 'gif', codec: 'gif', quality: false, filters: true, noAudio: true },
  { id: 'webp_anim', group: 'animated', name: 'Animated WebP', desc: 'Smaller than GIF, full color', ext: 'webp', codec: 'webp_anim', quality: true, filters: true, noAudio: true },
  // Audio
  { id: 'mp3', group: 'audio', name: 'MP3', desc: 'Plays everywhere', ext: 'mp3', codec: 'mp3', quality: true, audio: true },
  { id: 'm4a', group: 'audio', name: 'M4A (AAC)', desc: 'Better than MP3 at the same size', ext: 'm4a', codec: 'aac', quality: true, audio: true },
  { id: 'wav', group: 'audio', name: 'WAV', desc: 'Uncompressed, for editing', ext: 'wav', codec: 'pcm', quality: true, audio: true },
  { id: 'flac', group: 'audio', name: 'FLAC', desc: 'Lossless and compressed', ext: 'flac', codec: 'flac', audio: true },
  // Image
  { id: 'png', group: 'image', name: 'PNG', desc: 'Lossless', ext: 'png', codec: 'png', image: true, filters: true },
  { id: 'jpg', group: 'image', name: 'JPEG', desc: 'Small photos', ext: 'jpg', codec: 'mjpeg', quality: true, image: true, filters: true },
  { id: 'webp', group: 'image', name: 'WebP', desc: 'Smaller than JPEG', ext: 'webp', codec: 'webp', quality: true, image: true, filters: true },
];

const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];

// Which presets make sense for an input kind.
function presetsFor(kind) {
  if (kind === 'image') return PRESETS.filter((p) => p.group === 'image');
  if (kind === 'audio') return PRESETS.filter((p) => p.group === 'audio');
  return PRESETS.filter((p) => p.group !== 'image');
}

function defaultPresetFor(kind, wanted) {
  const list = presetsFor(kind);
  return (list.find((p) => p.id === wanted) || list[0]).id;
}

const Q = { high: 0, balanced: 1, small: 2 };
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

const VIDEO_ENC = {
  h264: {
    cpu: (q) => ['-c:v', 'libx264', '-preset', 'medium', '-crf', [18, 22, 26][q], '-pix_fmt', 'yuv420p'],
    nvenc: (q) => ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', [19, 23, 28][q], '-b:v', '0', '-pix_fmt', 'yuv420p'],
    qsv: (q) => ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', [20, 24, 29][q], '-pix_fmt', 'nv12'],
    amf: (q) => ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', [18, 22, 27][q], '-qp_p', [20, 24, 29][q], '-pix_fmt', 'nv12'],
    br: {
      cpu: ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'],
      nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-pix_fmt', 'yuv420p'],
      qsv: ['-c:v', 'h264_qsv', '-preset', 'medium', '-pix_fmt', 'nv12'],
      amf: ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-pix_fmt', 'nv12'],
    },
    maxWidthGpu: 4096,
  },
  hevc: {
    cpu: (q) => ['-c:v', 'libx265', '-preset', 'medium', '-crf', [20, 24, 28][q], '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
    nvenc: (q) => ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', [21, 25, 30][q], '-b:v', '0', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
    qsv: (q) => ['-c:v', 'hevc_qsv', '-preset', 'medium', '-global_quality', [21, 25, 30][q], '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    amf: (q) => ['-c:v', 'hevc_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', [20, 24, 28][q], '-qp_p', [22, 26, 30][q], '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    br: {
      cpu: ['-c:v', 'libx265', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
      nvenc: ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
      qsv: ['-c:v', 'hevc_qsv', '-preset', 'medium', '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
      amf: ['-c:v', 'hevc_amf', '-quality', 'quality', '-rc', 'vbr_peak', '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    },
    maxWidthGpu: 8192,
  },
  av1: {
    cpu: (q) => ['-c:v', 'libsvtav1', '-preset', '8', '-crf', [28, 34, 40][q], '-pix_fmt', 'yuv420p'],
    nvenc: (q) => ['-c:v', 'av1_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', [24, 30, 36][q], '-b:v', '0', '-pix_fmt', 'yuv420p'],
    qsv: (q) => ['-c:v', 'av1_qsv', '-preset', 'medium', '-global_quality', [24, 30, 36][q], '-pix_fmt', 'nv12'],
    br: {
      cpu: ['-c:v', 'libsvtav1', '-preset', '8', '-pix_fmt', 'yuv420p'],
      nvenc: ['-c:v', 'av1_nvenc', '-preset', 'p5', '-rc', 'vbr', '-pix_fmt', 'yuv420p'],
      qsv: ['-c:v', 'av1_qsv', '-preset', 'medium', '-pix_fmt', 'nv12'],
    },
    maxWidthGpu: 8192,
  },
};

function fmtSec(s) { return Number(s).toFixed(3); }

/**
 * Build ffmpeg passes for one conversion.
 * item: { path, kind, width, height, duration, hasAudio, acodec }
 * opts: { preset, quality, resize, fps, targetMB, trim:{start,end}, crop:{x,y,w,h} (0..1), rotate, flipH, flipV, removeAudio }
 * ctx:  { encoder: 'cpu'|'nvenc'|'qsv'|'amf' (already resolved for this codec), output, passlog, nullDev }
 * Returns { passes: [[...args]], duration }
 */
function buildConvert(item, opts, ctx) {
  const p = presetById(opts.preset);
  const q = Q[opts.quality] ?? 0;
  const pre = ['-hide_banner', '-y', '-nostdin'];
  const start = opts.trim && opts.trim.start > 0 ? opts.trim.start : 0;
  const end = opts.trim && opts.trim.end > 0 && opts.trim.end < (item.duration || Infinity) ? opts.trim.end : (item.duration || 0);
  const dur = Math.max(0, end - start);
  const inArgs = [];
  if (start > 0 && !p.image) inArgs.push('-ss', fmtSec(start));
  inArgs.push('-i', item.path);
  if (opts.trim && dur > 0 && !p.image && end < (item.duration || Infinity) - 0.01) inArgs.push('-t', fmtSec(dur));

  // ---- audio-only outputs
  if (p.audio) {
    const a = ['-map', '0:a:0', '-vn'];
    if (p.codec === 'mp3') a.push('-c:a', 'libmp3lame', ...[['-b:a', '320k'], ['-q:a', '2'], ['-b:a', '128k']][q]);
    if (p.codec === 'aac') a.push('-c:a', 'aac', '-b:a', ['256k', '192k', '128k'][q]);
    if (p.codec === 'pcm') a.push('-c:a', q === 0 ? 'pcm_s24le' : 'pcm_s16le');
    if (p.codec === 'flac') a.push('-c:a', 'flac', '-compression_level', '5');
    if (p.codec !== 'pcm') a.push('-map_metadata', '0');
    return { passes: [[...pre, ...inArgs, ...a, '-progress', 'pipe:1', '-nostats', ctx.output]], duration: dur || item.duration };
  }

  // ---- remux
  if (p.codec === 'copy') {
    const a = ['-map', '0:v:0?', '-map', '0:a?', '-c', 'copy', '-dn', '-sn', '-movflags', '+faststart'];
    if (opts.removeAudio) a.splice(2, 2);
    return { passes: [[...pre, ...inArgs, ...a, '-progress', 'pipe:1', '-nostats', ctx.output]], duration: dur || item.duration };
  }

  // ---- video filter chain (rotate -> flip -> crop -> scale -> fps)
  // Crop coordinates are in the rotated/flipped frame, exactly what the editor preview shows.
  let W = item.width || 0;
  let H = item.height || 0;
  const vf = [];
  const rot = ((Number(opts.rotate) || 0) % 360 + 360) % 360;
  if (rot === 90) { vf.push('transpose=1'); [W, H] = [H, W]; }
  if (rot === 270) { vf.push('transpose=2'); [W, H] = [H, W]; }
  if (rot === 180) vf.push('hflip', 'vflip');
  if (opts.flipH) vf.push('hflip');
  if (opts.flipV) vf.push('vflip');
  if (opts.crop && W && H && (opts.crop.w < 0.999 || opts.crop.h < 0.999)) {
    const cw = even(opts.crop.w * W);
    const ch = even(opts.crop.h * H);
    const cx = Math.max(0, Math.min(W - cw, Math.round(opts.crop.x * W)));
    const cy = Math.max(0, Math.min(H - ch, Math.round(opts.crop.y * H)));
    vf.push(`crop=${cw}:${ch}:${cx}:${cy}`);
    W = cw; H = ch;
  }
  let target = Number(opts.resize) || 0;
  if (!target && p.id === 'gif' && W > 480 && H > 0) target = Math.min(W, H) * (480 / Math.max(W, H)); // GIF default: 480 px long side
  if (target && W && H && Math.round(target) !== Math.min(W, H)) {
    const t = even(target);
    if (W >= H) { vf.push(`scale=-2:${t}:flags=lanczos`); W = even(W * t / H); H = t; } else { vf.push(`scale=${t}:-2:flags=lanczos`); H = even(H * t / W); W = t; }
  } else if (W % 2 || H % 2) {
    vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }
  let fps = Number(opts.fps) || 0;
  if (!fps && p.id === 'gif') fps = 15;
  if (!fps && p.id === 'webp_anim') fps = 20;
  if (fps) vf.push(`fps=${fps}`);

  // ---- images
  if (p.image) {
    const a = [];
    if (vf.length) a.push('-vf', vf.join(','));
    a.push('-frames:v', '1');
    if (p.codec === 'png') a.push('-c:v', 'png');
    if (p.codec === 'mjpeg') a.push('-c:v', 'mjpeg', '-q:v', [2, 4, 7][q], '-pix_fmt', 'yuvj420p');
    if (p.codec === 'webp') a.push('-c:v', 'libwebp', '-quality', [90, 80, 65][q]);
    a.push('-update', '1');
    return { passes: [[...pre, ...inArgs, ...a, ctx.output]], duration: 0 };
  }

  // ---- animated
  if (p.id === 'gif') {
    const chain = vf.length ? `${vf.join(',')},` : '';
    const fc = `[0:v]${chain}split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
    return { passes: [[...pre, ...inArgs, '-filter_complex', fc, '-an', '-loop', '0', '-progress', 'pipe:1', '-nostats', ctx.output]], duration: dur || item.duration };
  }
  if (p.id === 'webp_anim') {
    const a = [];
    if (vf.length) a.push('-vf', vf.join(','));
    a.push('-an', '-c:v', 'libwebp_anim', '-loop', '0', '-quality', [80, 70, 55][q], '-compression_level', '4', '-lossless', '0');
    return { passes: [[...pre, ...inArgs, ...a, '-progress', 'pipe:1', '-nostats', ctx.output]], duration: dur || item.duration };
  }

  // ---- regular video
  const effDur = dur || item.duration || 0;
  const audioOn = item.hasAudio && !opts.removeAudio;
  let aArgs = [];
  let audioBps = 0;
  if (!audioOn) aArgs = ['-an'];
  else if (p.codec === 'prores' || p.codec === 'dnxhr') aArgs = ['-c:a', 'pcm_s16le'];
  else if (p.codec === 'vp9') { aArgs = ['-c:a', 'libopus', '-b:a', opts.targetMB ? '96k' : '160k']; audioBps = opts.targetMB ? 96000 : 160000; }
  else { aArgs = ['-c:a', 'aac', '-b:a', opts.targetMB ? '128k' : '192k']; audioBps = opts.targetMB ? 128000 : 192000; }

  const maps = ['-map', '0:v:0', ...(audioOn ? ['-map', '0:a:0?'] : [])];
  const vfArgs = vf.length ? ['-vf', vf.join(',')] : [];
  const tail = ['-map_metadata', '0', '-progress', 'pipe:1', '-nostats'];
  if (p.ext === 'mp4' || p.ext === 'mov') tail.unshift('-movflags', '+faststart');

  if (p.codec === 'prores') {
    const v = ['-c:v', 'prores_ks', '-profile:v', String(p.profile), '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le'];
    return { passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...v, ...aArgs, ...tail, ctx.output]], duration: effDur };
  }
  if (p.codec === 'dnxhr') {
    const v = ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_hq', '-pix_fmt', 'yuv422p'];
    return { passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...v, ...aArgs, ...tail, ctx.output]], duration: effDur };
  }

  // Target size: bitrate from the size budget (4% safety margin for container overhead).
  let vbps = 0;
  if (opts.targetMB) {
    if (!effDur) throw new Error('Unknown duration, can\'t aim for a file size.');
    vbps = Math.floor((opts.targetMB * 1024 * 1024 * 8 * 0.96) / effDur - audioBps);
    if (vbps < 120000) throw new Error(`${opts.targetMB} MB is too small for ${Math.round(effDur)} s of video. Try a larger size or trim it.`);
  }

  if (p.codec === 'vp9') {
    const base = ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p'];
    if (!vbps) {
      const v = [...base, '-crf', [30, 34, 38][q], '-b:v', '0'];
      return { passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...v, ...aArgs, ...tail, ctx.output]], duration: effDur };
    }
    const v = [...base, '-b:v', String(vbps)];
    return {
      passes: [
        [...pre, ...inArgs, '-map', '0:v:0', ...vfArgs, ...v, '-pass', '1', '-passlogfile', ctx.passlog, '-an', '-f', 'null', '-progress', 'pipe:1', '-nostats', ctx.nullDev],
        [...pre, ...inArgs, ...maps, ...vfArgs, ...v, '-pass', '2', '-passlogfile', ctx.passlog, ...aArgs, ...tail, ctx.output],
      ],
      duration: effDur,
    };
  }

  const table = VIDEO_ENC[p.codec];
  let enc = ctx.encoder || 'cpu';
  if (!table[enc]) enc = 'cpu';
  if (enc !== 'cpu' && W > table.maxWidthGpu) enc = 'cpu';
  if (!vbps) {
    const v = table[enc](q).map(String);
    return { passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...v, ...aArgs, ...tail, ctx.output]], duration: effDur, encoder: enc };
  }
  const brArgs = (table.br[enc] || table.br.cpu).slice();
  brArgs.push('-b:v', String(vbps));
  if (enc !== 'cpu') brArgs.push('-maxrate', String(vbps), '-bufsize', String(vbps * 2));
  if (enc === 'cpu' && p.codec === 'h264') {
    // Two passes with x264 hit the size accurately.
    return {
      passes: [
        [...pre, ...inArgs, '-map', '0:v:0', ...vfArgs, ...brArgs, '-pass', '1', '-passlogfile', ctx.passlog, '-an', '-f', 'null', '-progress', 'pipe:1', '-nostats', ctx.nullDev],
        [...pre, ...inArgs, ...maps, ...vfArgs, ...brArgs, '-pass', '2', '-passlogfile', ctx.passlog, ...aArgs, ...tail, ctx.output],
      ],
      duration: effDur,
      encoder: enc,
    };
  }
  if (enc === 'cpu') brArgs.push('-maxrate', String(Math.round(vbps * 1.15)), '-bufsize', String(vbps * 2));
  return { passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...brArgs, ...aArgs, ...tail, ctx.output]], duration: effDur, encoder: enc };
}

// Estimated output size in bytes (rough, for the UI).
function estimateSize(item, opts) {
  const p = presetById(opts.preset);
  const start = opts.trim?.start || 0;
  const end = opts.trim?.end || item.duration || 0;
  const dur = Math.max(0, end - start) || item.duration || 0;
  if (opts.targetMB && p.target) return opts.targetMB * 1024 * 1024;
  if (p.codec === 'copy') return item.size && item.duration ? item.size * (dur / item.duration) : 0;
  if (p.audio) {
    const kbps = { mp3: [320, 190, 128], aac: [256, 192, 128] }[p.codec];
    if (kbps) return (kbps[Q[opts.quality] ?? 0] * 1000 / 8) * dur;
    if (p.codec === 'pcm') return (Q[opts.quality] === 0 ? 3 : 2) * 2 * 48000 * dur;
    return 0.6 * 2 * 2 * 48000 * dur;
  }
  if (p.image || !dur) return 0;
  let w = item.width || 1920; let h = item.height || 1080;
  if (opts.rotate === 90 || opts.rotate === 270) [w, h] = [h, w];
  if (opts.crop) { w *= opts.crop.w; h *= opts.crop.h; }
  const t = Number(opts.resize) || 0;
  if (t) { const s = t / Math.min(w, h); w *= s; h *= s; }
  const px = w * h;
  const fps = Number(opts.fps) || item.fps || 30;
  const q = Q[opts.quality] ?? 0;
  const bpp = { h264: [0.11, 0.07, 0.04], hevc: [0.065, 0.04, 0.024], av1: [0.05, 0.03, 0.018], vp9: [0.06, 0.038, 0.022], webp_anim: [0.08, 0.06, 0.04] }[p.codec];
  if (p.codec === 'prores') return ({ 0: 45e6, 2: 147e6, 3: 220e6 }[p.profile] * (px / 2073600) * (fps / 30) / 8) * dur;
  if (p.codec === 'dnxhr') return (220e6 * (px / 2073600) * (fps / 30) / 8) * dur;
  if (p.id === 'gif') return px * (Number(opts.fps) || 15) * dur * 0.05;
  const v = bpp ? px * fps * bpp[q] / 8 * dur : 0;
  const a = item.hasAudio && !opts.removeAudio ? 24000 * dur : 0;
  return v + a;
}

module.exports = { PRESETS, presetById, presetsFor, defaultPresetFor, buildConvert, estimateSize };
