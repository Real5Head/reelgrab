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

const Q = { high: 0, balanced: 1, small: 2 }; // legacy quality names (items saved before 1.3)
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

// Constant-quality scale per codec (lower = better). Defaults are "visually lossless" for editing.
const CRF = {
  h264: { def: 18, min: 0, max: 51 },
  hevc: { def: 22, min: 0, max: 51 },
  av1: { def: 30, min: 0, max: 63 },
  vp9: { def: 32, min: 0, max: 63 },
};
const AUDIO_KBPS = { mp3: 320, aac: 256, video_aac: 192, video_opus: 160 };

/**
 * Rate control for an item: { mode: 'crf', crf } | { mode: 'bitrate', mbps, maxMbps, cbr, twoPass } | { mode: 'size' }.
 * Older items only carry quality: high | balanced | small, which maps to CRF steps of 4.
 */
function rateOf(opts, p) {
  if (opts.targetMB && p.target) return { mode: 'size' };
  const r = opts.rate || {};
  if (r.mode === 'bitrate' && Number(r.mbps) > 0) {
    return { mode: 'bitrate', mbps: Number(r.mbps), maxMbps: Number(r.maxMbps) || 0, cbr: !!r.cbr, twoPass: !!r.twoPass };
  }
  const c = CRF[p.codec] || CRF.h264;
  let crf = Number(r.crf);
  if (!(r.crf !== undefined && r.crf !== null && r.crf !== '' && crf >= 0)) crf = c.def + (Number(r.step) || [0, 4, 8][Q[opts.quality] ?? 0]);
  return { mode: 'crf', crf: clamp(crf, c.min, c.max) };
}

// Constant quality, per encoder. GPU encoders get the nearest equivalent of the CRF number.
const VIDEO_ENC = {
  h264: {
    cpu: (crf) => ['-c:v', 'libx264', '-preset', 'medium', '-crf', crf, '-pix_fmt', 'yuv420p'],
    nvenc: (crf) => ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', clamp(crf + 1, 0, 51), '-b:v', '0', '-pix_fmt', 'yuv420p'],
    qsv: (crf) => ['-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', clamp(crf + 2, 1, 51), '-pix_fmt', 'nv12'],
    amf: (crf) => ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', clamp(crf, 0, 51), '-qp_p', clamp(crf + 2, 0, 51), '-pix_fmt', 'nv12'],
    base: {
      cpu: ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'],
      nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-pix_fmt', 'yuv420p'],
      qsv: ['-c:v', 'h264_qsv', '-preset', 'medium', '-pix_fmt', 'nv12'],
      amf: ['-c:v', 'h264_amf', '-quality', 'quality', '-pix_fmt', 'nv12'],
    },
    maxWidthGpu: 4096,
  },
  hevc: {
    cpu: (crf) => ['-c:v', 'libx265', '-preset', 'medium', '-crf', crf, '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
    nvenc: (crf) => ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', clamp(crf, 0, 51), '-b:v', '0', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
    qsv: (crf) => ['-c:v', 'hevc_qsv', '-preset', 'medium', '-global_quality', clamp(crf, 1, 51), '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    amf: (crf) => ['-c:v', 'hevc_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', clamp(crf - 2, 0, 51), '-qp_p', clamp(crf, 0, 51), '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    base: {
      cpu: ['-c:v', 'libx265', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
      nvenc: ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'],
      qsv: ['-c:v', 'hevc_qsv', '-preset', 'medium', '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
      amf: ['-c:v', 'hevc_amf', '-quality', 'quality', '-pix_fmt', 'nv12', '-tag:v', 'hvc1'],
    },
    maxWidthGpu: 8192,
  },
  av1: {
    cpu: (crf) => ['-c:v', 'libsvtav1', '-preset', '8', '-crf', crf, '-pix_fmt', 'yuv420p'],
    nvenc: (crf) => ['-c:v', 'av1_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', clamp(crf - 6, 1, 51), '-b:v', '0', '-pix_fmt', 'yuv420p'],
    qsv: (crf) => ['-c:v', 'av1_qsv', '-preset', 'medium', '-global_quality', clamp(crf - 6, 1, 51), '-pix_fmt', 'nv12'],
    base: {
      cpu: ['-c:v', 'libsvtav1', '-preset', '8', '-pix_fmt', 'yuv420p'],
      nvenc: ['-c:v', 'av1_nvenc', '-preset', 'p5', '-pix_fmt', 'yuv420p'],
      qsv: ['-c:v', 'av1_qsv', '-preset', 'medium', '-pix_fmt', 'nv12'],
    },
    maxWidthGpu: 8192,
  },
};

// Bitrate-mode args for one encoder. Returns { args, passable } where passable = supports -pass 1/2.
function bitrateArgs(codec, enc, base, r) {
  const vb = Math.round(r.mbps * 1e6);
  const max = r.cbr ? vb : Math.round((r.maxMbps > r.mbps ? r.maxMbps : r.mbps * 1.5) * 1e6);
  const buf = r.cbr ? vb : max * 2;
  const a = base.slice();
  if (enc === 'nvenc') {
    a.push('-rc', r.cbr ? 'cbr' : 'vbr', '-b:v', vb, '-maxrate', max, '-bufsize', buf);
    if (r.twoPass) a.push('-multipass', 'fullres');
    return { args: a, passable: false };
  }
  if (enc === 'amf') { a.push('-rc', r.cbr ? 'cbr' : 'vbr_peak', '-b:v', vb, '-maxrate', max, '-bufsize', buf); return { args: a, passable: false }; }
  if (enc === 'qsv') { a.push('-b:v', vb, '-maxrate', max, ...(r.cbr ? ['-minrate', vb] : []), '-bufsize', buf); return { args: a, passable: false }; }
  // CPU
  if (codec === 'av1') { a.push('-b:v', vb); return { args: a, passable: false }; }
  a.push('-b:v', vb, '-maxrate', max, '-bufsize', buf);
  if (r.cbr && codec === 'h264') a.push('-minrate', vb, '-x264-params', 'nal-hrd=cbr');
  return { args: a, passable: codec === 'h264' || codec === 'hevc' };
}

function fmtSec(s) { return Number(s).toFixed(3); }

/**
 * Build ffmpeg passes for one conversion.
 * item: { path, kind, width, height, duration, hasAudio, acodec }
 * opts: { preset, quality, resize, fps, targetMB, trim:{start,end}, crop:{x,y,w,h} (0..1), rotate, flipH, flipV, removeAudio }
 * ctx:  { encoder: 'cpu'|'nvenc'|'qsv'|'amf' (already resolved for this codec), output, passlog, nullDev }
 * Returns { passes: [[...args]], duration }
 */
function buildConvert(item, opts, ctx) { // eslint-disable-line no-param-reassign
  const p = presetById(opts.preset);
  const q = Q[opts.quality] ?? 0;
  const iq = clamp(Number(opts.imgQuality) || [90, 80, 65][q], 1, 100); // image / animated WebP quality 1-100
  const akbps = Number(opts.audioKbps) || 0;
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
    if (p.codec === 'mp3') a.push('-c:a', 'libmp3lame', '-b:a', `${akbps || [320, 192, 128][q]}k`);
    if (p.codec === 'aac') a.push('-c:a', 'aac', '-b:a', `${akbps || [256, 192, 128][q]}k`);
    if (p.codec === 'pcm') a.push('-c:a', (Number(opts.bitDepth) || (q === 0 ? 24 : 16)) === 24 ? 'pcm_s24le' : 'pcm_s16le');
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
  let crop = opts.crop;
  if (!crop && opts.cropAspect && W && H) {
    // Preset-style "crop to 9:16" etc: largest centered box of that ratio.
    const [ax, ay] = String(opts.cropAspect).split(':').map(Number);
    if (ax > 0 && ay > 0) {
      let cw = W; let ch = (W * ay) / ax;
      if (ch > H) { ch = H; cw = (H * ax) / ay; }
      crop = { x: (1 - cw / W) / 2, y: (1 - ch / H) / 2, w: cw / W, h: ch / H };
    }
  }
  if (crop && W && H && (crop.w < 0.999 || crop.h < 0.999)) {
    opts = { ...opts, crop };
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
    if (p.codec === 'mjpeg') a.push('-c:v', 'mjpeg', '-q:v', clamp(2 + (100 - iq) * 0.29, 2, 31), '-pix_fmt', 'yuvj420p');
    if (p.codec === 'webp') a.push('-c:v', 'libwebp', '-quality', iq);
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
    a.push('-an', '-c:v', 'libwebp_anim', '-loop', '0', '-quality', Number(opts.imgQuality) ? iq : [80, 70, 55][q], '-compression_level', '4', '-lossless', '0');
    return { passes: [[...pre, ...inArgs, ...a, '-progress', 'pipe:1', '-nostats', ctx.output]], duration: dur || item.duration };
  }

  // ---- regular video
  const effDur = dur || item.duration || 0;
  const audioOn = item.hasAudio && !opts.removeAudio;
  let aArgs = [];
  let audioBps = 0;
  if (!audioOn) aArgs = ['-an'];
  else if (p.codec === 'prores' || p.codec === 'dnxhr') aArgs = ['-c:a', 'pcm_s16le'];
  else if (p.codec === 'vp9') { const k = akbps || (opts.targetMB ? 96 : 160); aArgs = ['-c:a', 'libopus', '-b:a', `${k}k`]; audioBps = k * 1000; }
  else { const k = akbps || (opts.targetMB ? 128 : 192); aArgs = ['-c:a', 'aac', '-b:a', `${k}k`]; audioBps = k * 1000; }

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

  // Rate control: constant quality, bitrate, or a size budget (bitrate worked out from size and length).
  const rate = rateOf(opts, p);
  let br = rate.mode === 'bitrate' ? rate : null;
  if (rate.mode === 'size') {
    if (!effDur) throw new Error('Unknown duration, can\'t aim for a file size.');
    const vbps = Math.floor((opts.targetMB * 1024 * 1024 * 8 * 0.96) / effDur - audioBps); // 4% for container overhead
    if (vbps < 120000) throw new Error(`${opts.targetMB} MB is too small for ${Math.round(effDur)} s of video. Try a larger size or trim it.`);
    br = { mode: 'bitrate', mbps: vbps / 1e6, maxMbps: vbps / 1e6, cbr: false, twoPass: true, size: true };
  }
  const twoPassRun = (vArgs, extra = {}) => ({
    passes: [
      [...pre, ...inArgs, '-map', '0:v:0', ...vfArgs, ...vArgs, '-pass', '1', '-passlogfile', ctx.passlog, '-an', '-f', 'null', '-progress', 'pipe:1', '-nostats', ctx.nullDev],
      [...pre, ...inArgs, ...maps, ...vfArgs, ...vArgs, '-pass', '2', '-passlogfile', ctx.passlog, ...aArgs, ...tail, ctx.output],
    ],
    duration: effDur,
    ...extra,
  });
  const onePass = (vArgs, extra = {}) => ({ passes: [[...pre, ...inArgs, ...maps, ...vfArgs, ...vArgs.map(String), ...aArgs, ...tail, ctx.output]], duration: effDur, ...extra });

  if (p.codec === 'vp9') {
    const base = ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p'];
    if (!br) return onePass([...base, '-crf', String(rate.crf), '-b:v', '0']);
    const vb = Math.round(br.mbps * 1e6);
    const v = [...base, '-b:v', String(vb)];
    if (br.cbr) v.push('-minrate', String(vb), '-maxrate', String(vb));
    else if (!br.size) v.push('-maxrate', String(Math.round((br.maxMbps > br.mbps ? br.maxMbps : br.mbps * 1.5) * 1e6)));
    return br.twoPass ? twoPassRun(v) : onePass(v);
  }

  const table = VIDEO_ENC[p.codec];
  let enc = ctx.encoder || 'cpu';
  if (!table[enc]) enc = 'cpu';
  if (enc !== 'cpu' && W > table.maxWidthGpu) enc = 'cpu';
  if (!br) return onePass(table[enc](rate.crf), { encoder: enc });
  const { args, passable } = bitrateArgs(p.codec, enc, table.base[enc] || table.base.cpu, br);
  const v = args.map(String);
  if (br.twoPass && passable) {
    if (p.codec === 'hevc') {
      // x265 takes its pass settings through -x265-params.
      const stats = `${ctx.passlog}-x265.log`.replace(/\\/g, '/').replace(/:/g, '\\:');
      return {
        passes: [
          [...pre, ...inArgs, '-map', '0:v:0', ...vfArgs, ...v, '-x265-params', `pass=1:stats=${stats}`, '-an', '-f', 'null', '-progress', 'pipe:1', '-nostats', ctx.nullDev],
          [...pre, ...inArgs, ...maps, ...vfArgs, ...v, '-x265-params', `pass=2:stats=${stats}`, ...aArgs, ...tail, ctx.output],
        ],
        duration: effDur,
        encoder: enc,
      };
    }
    return twoPassRun(v, { encoder: enc });
  }
  return onePass(v, { encoder: enc });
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
    const kbps = { mp3: [320, 192, 128], aac: [256, 192, 128] }[p.codec];
    if (kbps) return ((Number(opts.audioKbps) || kbps[Q[opts.quality] ?? 0]) * 1000 / 8) * dur;
    if (p.codec === 'pcm') return ((Number(opts.bitDepth) || (Q[opts.quality] === 0 ? 24 : 16)) / 8) * 2 * 48000 * dur;
    return 0.6 * 2 * 2 * 48000 * dur;
  }
  if (p.image || !dur) return 0;
  let w = item.width || 1920; let h = item.height || 1080;
  if (opts.rotate === 90 || opts.rotate === 270) [w, h] = [h, w];
  if (opts.crop) { w *= opts.crop.w; h *= opts.crop.h; } else if (opts.cropAspect) {
    const [ax, ay] = String(opts.cropAspect).split(':').map(Number);
    if (ax && ay) { if (w / h > ax / ay) w = (h * ax) / ay; else h = (w * ay) / ax; }
  }
  const t = Number(opts.resize) || 0;
  if (t) { const s = t / Math.min(w, h); w *= s; h *= s; }
  const px = w * h;
  const fps = Number(opts.fps) || item.fps || 30;
  const q = Q[opts.quality] ?? 0;
  const aBps = item.hasAudio && !opts.removeAudio ? (Number(opts.audioKbps) || 192) * 1000 : 0;
  const rate = CRF[p.codec] ? rateOf(opts, p) : null;
  if (rate && rate.mode === 'bitrate') return ((rate.mbps * 1e6 + aBps) / 8) * dur;
  // Constant quality: bits per pixel at the default CRF, halving every +6 CRF.
  const base = { h264: 0.11, hevc: 0.065, av1: 0.05, vp9: 0.06 }[p.codec];
  const bpp = base ? [0, 1, 2].map(() => base * 2 ** (-(rate.crf - CRF[p.codec].def) / 6)) : { webp_anim: [0.08, 0.06, 0.04] }[p.codec];
  if (p.codec === 'prores') return ({ 0: 45e6, 2: 147e6, 3: 220e6 }[p.profile] * (px / 2073600) * (fps / 30) / 8) * dur;
  if (p.codec === 'dnxhr') return (220e6 * (px / 2073600) * (fps / 30) / 8) * dur;
  if (p.id === 'gif') return px * (Number(opts.fps) || 15) * dur * 0.05;
  const v = bpp ? px * fps * bpp[base ? 0 : q] / 8 * dur : 0;
  return v + (aBps / 8) * dur;
}

module.exports = { PRESETS, presetById, presetsFor, defaultPresetFor, buildConvert, estimateSize, rateOf, CRF, AUDIO_KBPS };
