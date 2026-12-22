const api = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
let tab = null;

function say(text, kind) { const m = $('msg'); m.textContent = text; m.className = `msg ${kind || ''}`; }

async function init() {
  [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const ok = tab && /^https?:/i.test(tab.url || '');
  $('page').textContent = ok ? (tab.title || tab.url) : 'Open a video page to download it';
  $('picker').disabled = !ok; $('quick').disabled = !ok;
  const st = await api.runtime.sendMessage({ type: 'status' });
  const el = $('status');
  if (st && st.ok) {
    el.textContent = 'Connected'; el.className = 'st ok';
    if (st.quickLabel) $('quickInfo').textContent = st.quickLabel;
  } else { el.textContent = 'App closed'; el.className = 'st off'; say('ReelGrab opens when you pick an option.'); }
}

async function go(mode) {
  const r = await api.runtime.sendMessage({ type: 'send', url: tab.url, mode });
  if (r && r.ok) { say(r.launched ? 'Opening ReelGrab…' : mode === 'quick' ? 'Added to downloads' : 'Opened in ReelGrab', 'ok'); setTimeout(() => window.close(), 900); } else say((r && r.error) || 'Couldn\'t reach ReelGrab', 'err');
}

$('picker').addEventListener('click', () => go('picker'));
$('quick').addEventListener('click', () => go('quick'));
init();
