// Build and publish a ReelGrab release to GitHub.
//   node release.js            build + publish (needs `gh` logged in with access to the repo)
//   node release.js --dry      build the release files only (release/v<version>/)
//   node release.js --no-full  skip the 160 MB full zip (code-only update)
// Notes come from the "## <version>" section of CHANGELOG.md.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');

const REPO = 'Real5Head/reelgrab';
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const noFull = args.includes('--no-full');
const root = __dirname;
const pkg = require('./package.json');
const v = pkg.version;
const shell = Number((fs.readFileSync(path.join(root, 'src/boot.js'), 'utf8').match(/const SHELL = (\d+)/) || [])[1] || 1);

const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const m = log.match(new RegExp(`^## ${v.replace(/\./g, '\\.')}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
if (!m) { console.error(`CHANGELOG.md has no "## ${v}" section.`); process.exit(1); }
const notes = m[1].trim();

console.log(`Building ReelGrab ${v} (shell ${shell})…`);
execSync('node build-win.js', { cwd: root, stdio: 'inherit' });
const appDir = path.join(root, 'dist', 'ReelGrab-win32-x64');
fs.copyFileSync(path.join(root, 'README-app.txt'), path.join(appDir, 'README.txt'));

const out = path.join(root, 'release', `v${v}`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const asarName = `reelgrab-${v}.asar`;
// Plain Node fs sees app.asar as a normal file.
fs.copyFileSync(path.join(appDir, 'resources', 'app.asar'), path.join(out, asarName));
const buf = fs.readFileSync(path.join(out, asarName));
const manifest = { version: v, minShell: shell, date: new Date().toISOString(), asar: { name: asarName, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') } };
fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(out, 'notes.md'), notes);
const files = [path.join(out, 'update.json'), path.join(out, asarName)];
if (!noFull) {
  const zip = path.join(out, `ReelGrab-${v}-win-x64.zip`);
  const stage = path.join(root, 'dist', 'ReelGrab');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.renameSync(appDir, stage);
  try {
    // 7-Zip on Windows (GitHub's Windows runners have it), zip elsewhere.
    if (process.platform === 'win32') execFileSync('7z', ['a', '-tzip', '-mx=9', zip, 'ReelGrab'], { cwd: path.join(root, 'dist'), stdio: 'ignore' });
    else execFileSync('zip', ['-qr', '-9', zip, 'ReelGrab'], { cwd: path.join(root, 'dist') });
  } finally { fs.renameSync(stage, appDir); }
  files.push(zip);
}
console.log('Release files:', files.map((f) => `${path.basename(f)} (${(fs.statSync(f).size / 1e6).toFixed(2)} MB)`).join(', '));
if (dry) process.exit(0);

const gh = (a, opts = {}) => execFileSync('gh', a, { stdio: opts.quiet ? 'pipe' : 'inherit', encoding: 'utf8' });
try { gh(['repo', 'view', REPO], { quiet: true }); } catch {
  console.log(`Creating public repo ${REPO}…`);
  gh(['repo', 'create', REPO, '--public', '--description', 'ReelGrab: video downloader + converter for Windows (releases and updates)']);
}
gh(['release', 'create', `v${v}`, ...files, '--repo', REPO, '--title', `ReelGrab ${v}`, '--notes-file', path.join(out, 'notes.md'), '--latest']);
console.log(`Published https://github.com/${REPO}/releases/tag/v${v}`);
