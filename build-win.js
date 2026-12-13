// Builds a portable Windows x64 app folder + zip. Run: node build-win.js
const { packager } = require('@electron/packager');
const fs = require('fs');
const path = require('path');
const ResEdit = require('resedit');

(async () => {
  const pkg = require('./package.json');
  const [appPath] = await packager({
    dir: __dirname,
    out: path.join(__dirname, 'dist'),
    name: 'ReelGrab',
    executableName: 'ReelGrab',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    ignore: [/^\/assets\/icon-1024\.png$/, /^\/\.github/, /^\/\.gitignore$/, /^\/README/, /^\/dist/, /^\/test/, /^\/release/, /^\/build-win\.js$/, /^\/release\.js$/, /^\/CHANGELOG\.md$/, /^\/\.git/],
    appVersion: pkg.version,
    appCopyright: 'Faiz VFX',
    extraResource: [path.join(__dirname, 'assets', 'icon.ico')],
  });
  console.log('packaged to', appPath);

  // Set the .exe icon and version info without Wine.
  const exePath = path.join(appPath, 'ReelGrab.exe');
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'assets', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, iconFile.icons.map((i) => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const v = pkg.version.split('.').map(Number);
  vi.setFileVersion(v[0], v[1], v[2], 0, 1033);
  vi.setProductVersion(v[0], v[1], v[2], 0, 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: 'ReelGrab', ProductName: 'ReelGrab', CompanyName: 'Faiz VFX',
    OriginalFilename: 'ReelGrab.exe', InternalName: 'ReelGrab', LegalCopyright: 'Faiz VFX',
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('icon + version info set');
})().catch((e) => { console.error(e); process.exit(1); });
