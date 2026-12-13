// Runs real conversions with the local ffmpeg. Usage: node test/convert.test.js <dir with samples>
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ConvertQueue } = require('../src/main/convert');
const { Engine } = require('../src/main/engine');
const { DEFAULTS } = require('../src/main/store');

const dir = process.argv[2] || '/tmp/ct';
const out = path.join(dir, 'out');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
process.env.REELGRAB_ENGINE_DIR = '/home/claude/devbin';
const engine = new Engine('/tmp/x');
const settings = { ...DEFAULTS, encoder: 'cpu', convertOutMode: 'folder', convertOutDir: out, convertConcurrent: 2 };
const store = { settings, saveConverts() {} };
const q = new ConvertQueue({ engine, store, thumbDir: path.join(out, '.thumbs') });

const cases = [
  ['land.mp4', 'h264', { resize: 720, quality: 'balanced' }],
  ['land.mp4', 'hevc', { quality: 'small', trim: { start: 1, end: 4 } }],
  ['land.mp4', 'av1', { resize: 480 }],
  ['land.mp4', 'h264', { targetMB: 1, trim: { start: 0, end: 5 } }],
  ['land.mp4', 'vp9', { targetMB: 1, resize: 480 }],
  ['land.mp4', 'prores', { crop: { x: 0.25, y: 0, w: 0.3164, h: 1 } }],
  ['land.mp4', 'dnxhr', { resize: 720 }],
  ['land.mp4', 'remux', { trim: { start: 2, end: 4 } }],
  ['land.mp4', 'gif', { trim: { start: 0, end: 2 } }],
  ['vert.webm', 'webp_anim', { trim: { start: 0, end: 1.5 }, resize: 360 }],
  ['vert.webm', 'h264', { rotate: 90, flipH: true }],
  ['vert.webm', 'm4a', {}],
  ['tone.wav', 'mp3', { quality: 'balanced' }],
  ['tone.wav', 'flac', {}],
  ['pic.png', 'jpg', { resize: 450, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }],
  ['pic.png', 'webp', {}],
];

(async () => {
  const items = [];
  for (const [f, preset, o] of cases) {
    // eslint-disable-next-line no-await-in-loop
    const [it] = await q.add([path.join(dir, f)]);
    q.setOptions(it.id, { preset, ...o });
    items.push(it);
  }
  const t0 = Date.now();
  q.start();
  await new Promise((res) => {
    const iv = setInterval(() => { if (q.items.every((i) => ['done', 'error'].includes(i.status))) { clearInterval(iv); res(); } }, 300);
  });
  let fails = 0;
  for (const it of items) {
    if (it.status !== 'done') { fails++; console.log('FAIL', it.name, it.opts.preset, it.error); continue; }
    const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', it.output]));
    const v = pr.streams.find((s) => s.codec_type === 'video');
    const a = pr.streams.find((s) => s.codec_type === 'audio');
    console.log(`OK ${it.opts.preset.padEnd(10)} ${path.basename(it.output).padEnd(22)} ${v ? `${v.codec_name} ${v.width}x${v.height}` : '-'.padEnd(10)} ${a ? a.codec_name : '-'} dur=${Number(pr.format.duration || 0).toFixed(2)} size=${(it.outSize / 1e6).toFixed(2)}MB est=${(it.estimate / 1e6).toFixed(2)}MB`);
  }
  console.log(`${items.length - fails}/${items.length} passed in ${((Date.now() - t0) / 1000).toFixed(1)}s; thumbs:`, fs.readdirSync(path.join(out, '.thumbs')).length);
  const f = await q.frame(path.join(dir, 'land.mp4'), 2.5, 320);
  console.log('frame dataURL length', f.length);
})();
