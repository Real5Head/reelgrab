/* global api, icon */
// Shared state, helpers, shell and routing. Pages register themselves in RG.pages.
(function () {
  const RG = window.RG = {};
  const $ = RG.$ = (sel, root = document) => root.querySelector(sel);
  RG.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = RG.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Used inside style="..." attributes, so single quotes only.
  RG.cssUrl = (u) => (u ? `url('${String(u).replace(/'/g, '%27').replace(/"/g, '%22').replace(/[\n\r]/g, '')}')` : 'none');
  RG.media = (p) => (p ? `rgmedia://file/${encodeURIComponent(p)}` : '');

  const S = RG.S = {
    settings: {}, jobs: [], history: [], engine: {}, converts: [], presets: [], platform: 'win32',
    view: 'download', versions: null, encoders: null, setup: null,
  };
  RG.pages = {};

  // ---------- formatting ----------
  RG.fmtBytes = (b) => {
    if (!b) return '';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0; let n = b;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)} ${u[i]}`;
  };
  RG.fmtDur = (s) => {
    if (s == null || isNaN(s)) return '';
    s = Math.round(s);
    const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  };
  RG.fmtTime = (s) => { // 1:02.4
    if (s == null || isNaN(s)) return '0:00.0';
    const m = Math.floor(s / 60); const r = s - m * 60;
    return `${m}:${r.toFixed(1).padStart(4, '0')}`;
  };
  RG.parseTime = (t) => {
    const parts = String(t).trim().split(':').map(Number);
    if (parts.some(isNaN)) return null;
    return parts.reduce((a, v) => a * 60 + v, 0);
  };
  RG.fmtEta = (s) => {
    if (s == null || !isFinite(s)) return '';
    if (s < 60) return `${Math.max(1, Math.round(s))}s left`;
    if (s < 3600) return `${Math.round(s / 60)} min left`;
    return `${(s / 3600).toFixed(1)} h left`;
  };
  RG.fmtViews = (n) => (!n ? '' : n >= 1e9 ? `${(n / 1e9).toFixed(1)}B views` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M views` : n >= 1e3 ? `${Math.round(n / 1e3)}K views` : `${n} views`);
  RG.fmtDate = (ts) => {
    const d = new Date(ts); const now = new Date();
    const diff = (now - d) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
    if (d.toDateString() === now.toDateString()) return `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  RG.ymd = (s) => (s && s.length === 8 ? new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  RG.resTag = (r) => (!r ? 'Best' : r >= 4320 ? '8K' : r >= 2160 ? '4K' : r >= 1440 ? '2K' : `${r}p`);
  RG.shortPath = (p, n = 52) => { p = String(p || ''); return p.length > n ? `…${p.slice(-(n - 1))}` : p; };
  RG.extractUrls = (t) => (String(t || '').match(/https?:\/\/[^\s"'<>]+/gi) || []);
  RG.looksLikeUrl = (t) => /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(String(t || '').trim());
  RG.shortUrl = (u) => String(u).replace(/^https?:\/\/(www\.)?/, '').slice(0, 70);
  RG.sep = () => (S.platform === 'win32' ? '\\' : '/');

  // ---------- small UI builders ----------
  RG.sel = (name, value, options, cls = '') => `<div class="select ${cls}"><select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${icon('chevron', 14)}</div>`;
  RG.chk = (name, checked, label) => `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}/><span class="box">${icon('check', 12)}</span>${esc(label)}</label>`;
  RG.tog = (name, checked) => `<label class="toggle"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}/><i></i></label>`;
  RG.seg = (id, value, items) => `<div class="seg" id="${id}">${items.map(([v, l, ic, dis]) => `<button data-v="${esc(v)}" class="${String(v) === String(value) ? 'on' : ''}" ${dis ? 'disabled' : ''}>${ic ? icon(ic, 15) : ''}${esc(l)}</button>`).join('')}</div>`;
  RG.bindSeg = (root, id, cb) => RG.$$(`#${id} button`, root).forEach((b) => b.addEventListener('click', () => cb(b.dataset.v)));

  RG.toast = (msg, kind = 'ok') => {
    let box = $('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.innerHTML = `${icon(kind === 'err' ? 'alert' : 'check', 16)}<span>${esc(msg)}</span>`;
    box.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3200);
  };

  // ---------- modal ----------
  // RG.modal.show(key, { html, bind, width, cls, onClose }) re-renders in place when key is unchanged.
  RG.modal = {
    key: null,
    opts: null,
    show(key, opts) {
      let scrim = $('#scrim');
      if (!scrim) {
        scrim = document.createElement('div');
        scrim.id = 'scrim';
        scrim.className = 'scrim';
        scrim.addEventListener('mousedown', (e) => { if (e.target === scrim && !RG.modal.opts?.sticky) RG.modal.close(); });
        document.body.appendChild(scrim);
      }
      let m = scrim.firstElementChild;
      if (!m || this.key !== key) {
        scrim.innerHTML = `<div class="modal ${opts.cls || ''}"></div>`;
        m = scrim.firstElementChild;
      } else m.style.animation = 'none';
      this.key = key;
      this.opts = opts;
      m.style.width = opts.width || '';
      m.innerHTML = opts.html;
      RG.$$('[data-close]', m).forEach((b) => b.addEventListener('click', () => RG.modal.close()));
      if (opts.bind) opts.bind(m);
      return m;
    },
    close() {
      const o = this.opts;
      this.key = null; this.opts = null;
      $('#scrim')?.remove();
      if (o && o.onClose) o.onClose();
    },
    isOpen() { return !!this.key; },
  };

  // ---------- shell ----------
  RG.renderShell = () => {
    $('#app').innerHTML = `
      <aside class="side">
        <div class="side-top"><div class="mark">${icon('download', 17)}</div><div class="wordmark">ReelGrab</div></div>
        <div class="nav">
          <button data-view="download">${icon('download', 18)}Download<span class="badge" id="b-download" hidden></span></button>
          <button data-view="convert">${icon('convert', 18)}Convert<span class="badge" id="b-convert" hidden></span></button>
          <button data-view="history">${icon('history', 18)}History</button>
        </div>
        <div class="side-spacer"></div>
        <div class="nav" style="margin-bottom:10px"><button data-view="settings">${icon('settings', 18)}Settings</button></div>
        <div id="updateCard"></div>
        <div class="engine-card" id="engineCard"></div>
      </aside>
      <section class="main"><div class="head" id="head"></div><div class="page" id="page"></div></section>`;
    RG.$$('.nav button').forEach((b) => b.addEventListener('click', () => RG.go(b.dataset.view)));
  };

  RG.go = (view) => {
    S.view = view;
    RG.render();
  };

  RG.render = () => {
    RG.$$('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === S.view));
    RG.updateBadges();
    RG.renderEngineCard();
    RG.renderUpdateCard();
    const page = RG.pages[S.view];
    if (page) page.render($('#head'), $('#page'));
  };

  RG.updateBadges = () => {
    const dl = S.jobs.filter((j) => ['queued', 'starting', 'downloading', 'converting'].includes(j.status)).length;
    const cv = S.converts.filter((i) => ['queued', 'converting'].includes(i.status)).length;
    const cvReady = S.converts.filter((i) => i.status === 'ready').length;
    const b1 = $('#b-download'); const b2 = $('#b-convert');
    if (b1) { b1.hidden = !dl; b1.textContent = dl; b1.classList.toggle('live', !!dl); }
    if (b2) { b2.hidden = !(cv || cvReady); b2.textContent = cv || cvReady; b2.classList.toggle('live', !!cv); }
  };

  RG.renderEngineCard = () => {
    const el = $('#engineCard');
    if (!el) return;
    const v = S.versions;
    el.innerHTML = `<b><span class="led ${S.engine.ready ? '' : 'off'}"></span>${S.engine.ready ? 'Engine ready' : 'Engine not installed'}</b>
      ${v && v.ytdlp ? `<span class="ver">yt-dlp ${esc(v.ytdlp)}</span>` : ''}`;
  };

  // ---------- app updates ----------
  RG.renderUpdateCard = () => {
    const el = $('#updateCard');
    if (!el) return;
    const u = S.update || {};
    const i = u.info;
    let html = '';
    if (u.status === 'available' && i) {
      html = i.needsFull
        ? `<div class="upd"><b>${icon('sparkle', 14)}ReelGrab ${esc(i.version)}</b><small>This version needs a fresh install.</small><div class="upd-btns"><button class="btn sm primary" data-u="full">Get it</button><button class="btn sm ghost" data-u="notes">What's new</button></div></div>`
        : `<div class="upd"><b>${icon('sparkle', 14)}Update available</b><small>Version ${esc(i.version)}${i.size ? ` · ${RG.fmtBytes(i.size)}` : ''}</small>${u.error ? `<small class="err">${esc(u.error)}</small>` : ''}<div class="upd-btns"><button class="btn sm primary" data-u="download">Download</button><button class="btn sm ghost" data-u="notes">What's new</button></div></div>`;
    } else if (u.status === 'downloading') {
      html = `<div class="upd"><b>${icon('download', 14)}Downloading update</b><div class="bar active"><i style="width:${Math.round((u.progress || 0) * 100)}%"></i></div></div>`;
    } else if (u.status === 'ready' && i) {
      html = `<div class="upd"><b>${icon('check', 14)}Update ready</b><small>Restart to use ${esc(i.version)}.</small><div class="upd-btns"><button class="btn sm primary" data-u="restart">${icon('refresh', 13)}Restart now</button></div></div>`;
    }
    el.innerHTML = html;
    RG.$$('[data-u]', el).forEach((b) => b.addEventListener('click', () => RG.updateAction(b.dataset.u)));
  };

  RG.updateAction = async (a) => {
    const i = (S.update || {}).info;
    if (a === 'download') { await api.updateDownload(); return; }
    if (a === 'full' && i) { api.openExternal(i.url); return; }
    if (a === 'notes') { RG.showNotes(); return; }
    if (a === 'skip') { await api.updateSkip(); RG.modal.close(); return; }
    if (a === 'restart') {
      const busy = S.jobs.some((j) => ['starting', 'downloading', 'converting'].includes(j.status)) || S.converts.some((c) => c.status === 'converting');
      if (busy && !window.confirm('Downloads and conversions in progress will stop. Downloads resume after the restart, conversions start over. Restart now?')) return;
      api.updateRestart();
    }
  };

  // Minimal markdown for release notes: headings, bullets, bold, inline code.
  RG.mdLite = (md) => {
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    let out = ''; let inList = false;
    for (const raw of String(md || '').split(/\r?\n/)) {
      const line = raw.trim();
      const li = line.match(/^[-*]\s+(.*)/);
      if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${inline(li[1])}</li>`; continue; }
      if (inList) { out += '</ul>'; inList = false; }
      const h = line.match(/^#{1,4}\s+(.*)/);
      if (h) out += `<h5>${inline(h[1])}</h5>`;
      else if (line) out += `<p>${inline(line)}</p>`;
    }
    if (inList) out += '</ul>';
    return out || '<p>No notes for this release.</p>';
  };

  RG.showNotes = () => {
    const u = S.update || {};
    const i = u.info;
    if (!i) return;
    RG.modal.show('notes', {
      width: '560px',
      html: `<div class="modal-head"><h3><span style="color:var(--accent);display:flex">${icon('sparkle', 18)}</span><span class="t">What's new in ${esc(i.version)}</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
        <div class="notes">${RG.mdLite(i.notes)}<div class="notes-meta">${i.date ? new Date(i.date).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }) : ''}${i.size && !i.needsFull ? ` · ${RG.fmtBytes(i.size)} download, no reinstall` : ''}</div></div>
        <div class="modal-foot"><button class="btn ghost sm" data-u="skip">Skip this version</button><div class="grow"></div><button class="btn ghost" data-close>Later</button>
        ${u.status === 'available' ? (i.needsFull ? '<button class="btn primary" data-u="full">Get the new installer</button>' : `<button class="btn primary" data-u="download">${icon('download', 15)}Download update</button>`) : ''}
        ${u.status === 'ready' ? `<button class="btn primary" data-u="restart">${icon('refresh', 15)}Restart now</button>` : ''}</div>`,
      bind: (root) => RG.$$('[data-u]', root).forEach((b) => b.addEventListener('click', () => { if (b.dataset.u !== 'skip') RG.modal.close(); RG.updateAction(b.dataset.u); })),
    });
  };

  RG.ensureEngine = () => {
    if (S.engine.ready) return true;
    RG.showSetup();
    return false;
  };

  // ---------- engine setup ----------
  const COMPONENTS = [['ytdlp', 'yt-dlp', 'Downloads from 1,800+ sites'], ['ffmpeg', 'FFmpeg', 'Merging & converting'], ['deno', 'Deno', 'Solves YouTube\'s JS checks']];
  RG.showSetup = (force = false) => {
    S.setup = { force, state: {}, error: '', running: false };
    renderSetup();
    runSetup();
  };
  function renderSetup() {
    let el = $('#setup');
    if (!S.setup) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'setup'; el.className = 'setup'; document.body.appendChild(el); }
    const st = S.setup;
    el.innerHTML = `<div class="drag-strip"></div><div class="setup-card">
      <div class="mark">${icon('download', 30)}</div>
      <h2>${st.error ? 'Setup hit a snag' : 'Setting up the engine'}</h2>
      <p>${st.error ? esc(st.error) : 'One-time download of the tools ReelGrab runs on (about 160 MB). They keep themselves updated after this.'}</p>
      ${COMPONENTS.map(([k, name, sub]) => {
        const c = st.state[k] || {};
        const done = c.phase === 'done' || (!st.force && S.engine[k] && !c.phase);
        const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
        const label = done ? 'Ready' : c.phase === 'extract' ? 'Unpacking…' : c.phase === 'download' ? (c.total ? `${RG.fmtBytes(c.done)} / ${RG.fmtBytes(c.total)}` : 'Starting…') : 'Waiting';
        return `<div class="comp"><div><b>${name}</b><small>${sub}</small></div>
          <div class="bar ${done ? 'done' : c.phase === 'extract' ? 'indet' : c.phase ? 'active' : 'paused'}"><i style="width:${done ? 100 : pct}%"></i></div>
          <div class="st">${label}</div></div>`;
      }).join('')}
      ${st.error ? `<div style="margin-top:18px;display:flex;gap:10px;justify-content:center"><button class="btn primary" id="setupRetry">${icon('refresh', 15)}Try again</button>${S.engine.ready ? '<button class="btn ghost" id="setupClose">Close</button>' : ''}</div>` : ''}
    </div>`;
    $('#setupRetry')?.addEventListener('click', () => { st.error = ''; runSetup(); });
    $('#setupClose')?.addEventListener('click', () => { S.setup = null; renderSetup(); });
  }
  RG.setupProgress = (p) => { if (S.setup) { S.setup.state[p.key] = p; renderSetup(); } };
  async function runSetup() {
    const st = S.setup;
    if (!st || st.running) return;
    st.running = true;
    renderSetup();
    try {
      S.engine = await api.engineInstall({ force: st.force });
      st.running = false;
      if (!S.engine.ready) throw new Error('Some components are still missing.');
      COMPONENTS.forEach(([k]) => { st.state[k] = { phase: 'done' }; });
      renderSetup();
      setTimeout(() => { S.setup = null; renderSetup(); RG.toast('Engine ready'); }, 700);
      S.versions = await api.engineVersions();
      RG.renderEngineCard();
    } catch (e) {
      st.running = false;
      st.error = `${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}. Check your internet connection.`;
      renderSetup();
    }
  }

  // ---------- global input: Ctrl+V, drag & drop, clipboard ----------
  function bindGlobal() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (RG.modal.isOpen()) { if (!RG.modal.opts?.sticky) RG.modal.close(); }
      }
      const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && !inField && !RG.modal.isOpen() && !S.setup) {
        e.preventDefault();
        api.clipboard().then((t) => RG.pages.download.handleText(t, true));
      }
    });
    let depth = 0;
    const dz = () => $('#dropzone');
    const isFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      depth++;
      if (!dz() && !RG.modal.isOpen()) {
        const el = document.createElement('div');
        el.id = 'dropzone'; el.className = 'dropzone';
        el.innerHTML = isFiles(e)
          ? `<div>${icon('convert', 46)}Drop files to convert<small>Videos, audio and images</small></div>`
          : `<div>${icon('download', 46)}Drop the link to download<small>Any video page from YouTube and 1,800+ sites</small></div>`;
        document.body.appendChild(el);
      }
    });
    window.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dz()?.remove(); });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0; dz()?.remove();
      if (RG.modal.isOpen()) return;
      const files = Array.from(e.dataTransfer.files || []).map((f) => api.pathForFile(f)).filter(Boolean);
      if (files.length) { RG.pages.convert.addPaths(files); return; }
      const text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '';
      RG.pages.download.handleText(text, false);
    });
    window.addEventListener('focus', () => RG.pages.download.checkClipboard());
  }

  // ---------- boot ----------
  async function boot() {
    const st = await api.state();
    Object.assign(S, { settings: st.settings, jobs: st.jobs, history: st.history, engine: st.engine, platform: st.platform, converts: st.converts, presets: st.presets, version: st.version, update: st.update });
    RG.renderShell();
    RG.render();
    bindGlobal();
    api.onJob((j) => RG.pages.download.patchJob(j));
    api.onJobs((jobs) => { S.jobs = jobs; if (S.view === 'download') RG.render(); else RG.updateBadges(); });
    api.onHistory((h) => { S.history = h; if (S.view === 'history') RG.render(); });
    api.onConvertItem((it) => RG.pages.convert.patchItem(it));
    api.onConvertItems((items) => { S.converts = items; if (S.view === 'convert') RG.render(); else RG.updateBadges(); });
    api.onEngineProgress(RG.setupProgress);
    api.onPreviewProgress((m) => RG.editor.onPreviewProgress(m));
    api.onUpdateState((u) => {
      const was = S.update && S.update.status;
      S.update = u;
      RG.renderUpdateCard();
      if (S.view === 'settings' && !(u.status === 'downloading' && was === 'downloading')) RG.render();
      if (u.status === 'available' && was !== 'available' && u.info) RG.toast(`ReelGrab ${u.info.version} is available`);
    });
    if (S.update && S.update.rolledBack) RG.toast(`Update ${S.update.rolledBack} didn't start correctly, so ReelGrab went back to ${S.version}.`, 'err');
    api.onEngineLog(async () => { S.versions = await api.engineVersions(); RG.renderEngineCard(); });
    api.onOpenUrl((u) => { RG.go('download'); RG.pages.download.analyze(u); });
    if (!S.engine.ready) RG.showSetup();
    else {
      api.engineVersions().then((v) => { S.versions = v; RG.renderEngineCard(); });
      api.clipboard().then((t) => { const u = RG.extractUrls(t)[0]; if (u) RG.pages.download.seenClip(u); });
    }
  }
  window.addEventListener('DOMContentLoaded', boot);
}());
