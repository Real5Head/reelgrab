// ReelGrab extension background: talks to the ReelGrab app on this PC (127.0.0.1 only).
const api = globalThis.browser || globalThis.chrome;
const PORT = 47815;
const BASE = `http://127.0.0.1:${PORT}`;
const VERSION = api.runtime.getManifest().version;

function browserName() {
  if (navigator.brave) return 'brave';
  if (typeof globalThis.browser !== 'undefined' && api.runtime.getBrowserInfo) return 'firefox';
  const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
  if (brands.some((b) => /Edge/i.test(b.brand))) return 'edge';
  if (brands.some((b) => /Opera/i.test(b.brand))) return 'opera';
  return 'chrome';
}

const newer = (a, b) => {
  const pa = String(a).split('.').map(Number); const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
};

async function call(path, body) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ReelGrab': '1' },
      body: JSON.stringify(body || {}),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Check in with the app: reports "connected", and picks up uninstall requests and updates.
async function hello() {
  try {
    const r = await call('/hello', { browser: browserName(), version: VERSION });
    if (r.uninstall) {
      api.management.uninstallSelf({ showConfirmDialog: true }).catch(() => {});
    } else if (r.extensionVersion && newer(r.extensionVersion, VERSION) && browserName() !== 'firefox') {
      // Brave/Chrome load us from ReelGrab's folder, which the app already refreshed: reload to pick it up.
      api.runtime.reload();
    }
    await api.storage.local.set({ lastOk: Date.now() });
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Hand a link to the app. mode: 'picker' opens the quality window, 'quick' downloads with your defaults.
async function send(url, mode, tabId) {
  if (!/^https?:/i.test(url || '')) return { ok: false, error: 'No video link here' };
  try {
    const r = await call('/add', { url, mode });
    return { ok: true, ...r };
  } catch {
    // App not running: start it through its reelgrab:// link (the browser asks the first time).
    const link = `reelgrab://add?mode=${encodeURIComponent(mode)}&url=${encodeURIComponent(url)}`;
    if (tabId) api.tabs.update(tabId, { url: link }); else api.tabs.create({ url: link });
    return { ok: true, launched: true };
  }
}

function setupMenus() {
  api.contextMenus.removeAll(() => {
    const contexts = ['link', 'video', 'audio', 'page'];
    api.contextMenus.create({ id: 'rg-picker', title: 'Download with ReelGrab…', contexts });
    api.contextMenus.create({ id: 'rg-quick', title: 'Quick download with ReelGrab', contexts });
  });
}

api.runtime.onInstalled.addListener(() => { setupMenus(); hello(); });
api.runtime.onStartup && api.runtime.onStartup.addListener(() => { setupMenus(); hello(); });
api.alarms.create('rg-ping', { periodInMinutes: 0.5 });
api.alarms.onAlarm.addListener((a) => { if (a.name === 'rg-ping') hello(); });

api.contextMenus.onClicked.addListener((info, tab) => {
  const src = info.srcUrl && /^https?:/.test(info.srcUrl) ? info.srcUrl : null;
  const url = info.linkUrl || src || info.pageUrl || (tab && tab.url);
  send(url, info.menuItemId === 'rg-quick' ? 'quick' : 'picker', tab && tab.id);
});

api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'send') { send(msg.url, msg.mode, sender.tab && sender.tab.id).then(reply); return true; }
  if (msg && msg.type === 'status') { hello().then(reply); return true; }
  return false;
});
