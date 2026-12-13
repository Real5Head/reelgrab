// Boot loader. Runs the newest downloaded app bundle (userData/updates/*.asar) if there is one,
// otherwise the bundle that shipped with the app. Keep this file tiny and stable: it only changes
// with a full reinstall (bump SHELL when it does).
const { app } = require('electron');
const path = require('path');
const fs = require('original-fs');

const SHELL = 1;
const BUILTIN = require('../package.json').version;

if (process.env.REELGRAB_USERDATA) app.setPath('userData', process.env.REELGRAB_USERDATA);

function cmp(a, b) {
  const pa = String(a).split('.').map(Number); const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}

const updDir = path.join(app.getPath('userData'), 'updates');
const activeFile = path.join(updDir, 'active.json');
const readActive = () => { try { return JSON.parse(fs.readFileSync(activeFile, 'utf8')); } catch { return null; } };
const writeActive = (st) => { try { fs.writeFileSync(activeFile, JSON.stringify(st, null, 2)); } catch { /* */ } };

global.REELGRAB = {
  shell: SHELL,
  builtinVersion: BUILTIN,
  version: BUILTIN,
  bundle: 'builtin',
  updatesDir: updDir,
  cmp,
  // Called by the app once its window loaded fine, so the update is kept.
  confirm() {
    const st = readActive();
    if (st && st.trying) { delete st.trying; writeActive(st); }
  },
};

function tryUpdate() {
  const st = readActive();
  if (!st || st.bad || !st.version || !st.file) return false;
  if (cmp(st.version, BUILTIN) <= 0 || (st.minShell || 1) > SHELL) return false;
  const file = path.join(updDir, st.file);
  if (!fs.existsSync(file)) return false;
  if (st.trying) {
    // Last launch of this version never finished loading: roll back to the built-in bundle.
    st.bad = true;
    delete st.trying;
    writeActive(st);
    global.REELGRAB.rolledBack = st.version;
    return false;
  }
  st.trying = true;
  writeActive(st);
  Object.assign(global.REELGRAB, { version: st.version, bundle: 'update', bundlePath: file });
  require(path.join(file, 'src', 'main', 'main.js'));
  return true;
}

let loaded = false;
try { loaded = tryUpdate(); } catch (e) {
  const st = readActive();
  if (st) { st.bad = true; delete st.trying; writeActive(st); }
  Object.assign(global.REELGRAB, { version: BUILTIN, bundle: 'builtin', rolledBack: st && st.version });
  loaded = false;
}
if (!loaded) require('./main/main.js');
