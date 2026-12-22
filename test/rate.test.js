// New rate controls: measure real output bitrates. Usage: node test/rate.test.js /tmp/ct
const fs = require('fs'); const path = require('path'); const os = require('os');
const { execFileSync } = require('child_process');
const { buildConvert } = require('../src/main/presets');
const dir = process.argv[2] || '/tmp/ct';
const src = path.join(dir, 'land.mp4'); // 1920x1080, 6 s, test pattern
const out = path.join(dir, 'rate'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
const item = { path: src, kind: 'video', width: 1920, height: 1080, duration: 6, hasAudio: true, fps: 30 };
const cases = [
  ['h264 VBR 4 Mbps', { preset: 'h264', rate: { mode: 'bitrate', mbps: 4 } }, 4],
  ['h264 CBR 3 Mbps', { preset: 'h264', rate: { mode: 'bitrate', mbps: 3, cbr: true } }, 3],
  ['h264 2-pass 5 Mbps', { preset: 'h264', rate: { mode: 'bitrate', mbps: 5, twoPass: true } }, 5],
  ['hevc 2-pass 2 Mbps', { preset: 'hevc', rate: { mode: 'bitrate', mbps: 2, twoPass: true } }, 2],
  ['vp9 CBR 2 Mbps', { preset: 'vp9', rate: { mode: 'bitrate', mbps: 2, cbr: true }, resize: 720 }, 2],
  ['av1 3 Mbps', { preset: 'av1', rate: { mode: 'bitrate', mbps: 3 }, resize: 720 }, 3],
  ['h264 CRF 28', { preset: 'h264', rate: { mode: 'crf', crf: 28 } }, null],
  ['h264 CRF 12', { preset: 'h264', rate: { mode: 'crf', crf: 12 } }, null],
  ['h264 audio 96k', { preset: 'h264', rate: { mode: 'crf', crf: 23 }, audioKbps: 96 }, null],
  ['mp3 160k', { preset: 'mp3', audioKbps: 160 }, null],
  ['wav 24-bit', { preset: 'wav', bitDepth: 24 }, null],
];
let fail = 0;
cases.forEach(([name, opts, want], i) => {
  const ext = { mp3: 'mp3', wav: 'wav', vp9: 'webm' }[opts.preset] || 'mp4';
  const o = path.join(out, `${i}.${ext}`);
  const plan = buildConvert(item, opts, { encoder: 'cpu', output: o, passlog: path.join(os.tmpdir(), `rt${i}`), nullDev: '/dev/null' });
  for (const a of plan.passes) execFileSync('ffmpeg', a.map(String), { stdio: 'ignore', cwd: os.tmpdir() });
  const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', o]));
  const v = pr.streams.find((x) => x.codec_type === 'video'); const a = pr.streams.find((x) => x.codec_type === 'audio');
  const total = Number(pr.format.bit_rate) / 1e6;
  const ab = a ? (Number(a.bit_rate) || 0) / 1e6 : 0;
  const vb = v ? (Number(v.bit_rate) / 1e6 || (total - ab)) : 0;
  let ok = true;
  if (want) ok = Math.abs(vb - want) / want < 0.25;
  if (!ok) fail++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(20)} passes=${plan.passes.length} video=${vb.toFixed(2)} Mbps audio=${(ab * 1000).toFixed(0)} kbps ${a ? `${a.codec_name}${a.sample_fmt ? ' ' + a.sample_fmt : ''}${a.bits_per_sample ? ' ' + a.bits_per_sample + 'bit' : ''}` : ''} ${v ? v.codec_name + ' ' + v.width + 'x' + v.height : ''}`);
});
console.log(fail ? `${fail} failed` : 'ALL OK');
