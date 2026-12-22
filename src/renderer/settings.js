/* global api, icon, RG */
(function () {
  const { $, $$, esc, S } = RG;
  const P = RG.pages.settings = {};
  const TEMPLATES = [
    ['%(title)s.%(ext)s', 'Title'],
    ['%(title)s [%(id)s].%(ext)s', 'Title [video id]'],
    ['%(uploader)s - %(title)s.%(ext)s', 'Channel - Title'],
    ['%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s', 'Upload date + Title'],
    ['%(uploader)s/%(title)s.%(ext)s', 'Channel folder / Title'],
  ];
  const ENC = { nvenc: 'NVIDIA NVENC', qsv: 'Intel Quick Sync', amf: 'AMD AMF', cpu: 'CPU' };
  const SECTIONS = [
    ['general', 'ReelGrab', 'sparkle'],
    ['downloads', 'Downloads', 'download'],
    ['subtitles', 'Subtitles', 'captions'],
    ['converter', 'Converter', 'convert'],
    ['extension', 'Browser extension', 'puzzle'],
    ['hardware', 'Hardware', 'bolt'],
    ['youtube', 'YouTube access', 'cookie'],
    ['engine', 'Engine', 'layers'],
  ];
  const BROWSER_ORDER = ['brave', 'firefox', 'chrome', 'edge'];
  let section = 'general';
  P.open = (id) => { section = id; RG.go('settings'); };
  Object.defineProperty(P, 'section', { get: () => section });

  api.onExtStatus((st) => { S.ext = st; if (S.view === 'settings' && section === 'extension' && !RG.modal.isOpen()) RG.render(); refreshGuide(); });

  P.render = (head, page) => {
    const y = $('#setBody')?.scrollTop || 0;
    const keepY = page.dataset.section === section;
    page.dataset.section = section;
    head.innerHTML = '<h1>Settings</h1><div class="grow"></div>';
    const anyExt = S.ext && Object.values(S.ext.browsers).some((b) => b.connected);
    page.innerHTML = `<div class="set-wrap">
      <nav class="set-nav"><div class="set-title">Settings</div>${SECTIONS.map(([id, l, ic]) => `<button data-sec="${id}" class="${id === section ? 'on' : ''}">${icon(ic, 16)}${l}${id === 'extension' && anyExt ? '<i class="dotlive" title="Connected"></i>' : ''}</button>`).join('')}</nav>
      <div class="set-body" id="setBody"><div class="settings">${BODY[section]()}</div></div>
    </div>`;
    if (keepY) $('#setBody').scrollTop = y;
    $$('.set-nav button', page).forEach((b) => b.addEventListener('click', () => { section = b.dataset.sec; RG.render(); }));
    bind(page, S.settings);
    if (!S.versions) api.engineVersions().then((x) => { S.versions = x; if (S.view === 'settings') RG.render(); });
    if (!S.encoders && S.engine.ready && section === 'hardware') api.engineEncoder().then((x) => { S.encoders = x; if (S.view === 'settings') RG.render(); });
    if (section === 'extension' && !S.ext) api.extStatus().then((x) => { S.ext = x; if (S.view === 'settings') RG.render(); });
  };

  const sect = (title, ic, rows) => `<div class="sect-h">${icon(ic, 15)}${title}</div><div class="sect">${rows}</div>`;
  const row = (title, small, ctrl) => `<div class="set"><div class="l"><b>${title}</b>${small ? `<small>${small}</small>` : ''}</div>${ctrl || ''}</div>`;

  const BODY = {
    general() {
      const u = S.update || {};
      const btn = u.status === 'available' ? `<button class="btn sm primary" id="updNotes">${icon('sparkle', 13)}See ${esc(u.info.version)}</button>`
        : u.status === 'ready' ? `<button class="btn sm primary" id="updRestart">${icon('refresh', 13)}Restart to update</button>`
          : `<button class="btn sm" id="updCheck" ${u.status === 'checking' || u.status === 'downloading' ? 'disabled' : ''}>${icon('refresh', 14)}${u.status === 'checking' ? 'Checking…' : 'Check for updates'}</button>`;
      return sect('Updates', 'sparkle', [
        row(`Version ${esc(S.version)}`, updLine(), btn),
        row('Check for updates automatically', 'On launch and every 12 hours. Nothing downloads without asking you.', RG.tog('autoCheckUpdates', S.settings.autoCheckUpdates !== false)),
        row('Release notes', `github.com/${esc(u.repo || '')}/releases`, `<button class="btn sm ghost" id="relNotes">${icon('external', 14)}Open</button>`),
        u.bundle === 'update' ? row(`Go back to version ${esc(u.builtin)}`, 'Removes the downloaded update and restarts.', '<button class="btn sm" id="updRevert">Revert</button>') : '',
      ].join('')) + sect('Notifications', 'check', row('Notify when done', 'A Windows notification when a download or conversion finishes in the background.', RG.tog('notify', S.settings.notify)));
    },

    downloads() {
      const s = S.settings;
      const tplKnown = TEMPLATES.some(([t]) => t === s.template);
      return sect('Where and how', 'download', [
        row('Download folder', `<span title="${esc(s.outDir)}">${esc(RG.shortPath(s.outDir, 64))}</span>`, '<button class="btn sm" id="setDir">Change</button>'),
        row('Default format', '', RG.sel('defaultMode', s.defaultMode, [['original', 'Original'], ['editing', 'Editing-ready MP4'], ['audio', 'Audio only']], 'sm')),
        row('Max quality', 'Picks the closest size at or below this.', RG.sel('defaultRes', s.defaultRes, [[0, 'Best available'], [4320, '8K'], [2160, '4K'], [1440, '2K'], [1080, '1080p'], [720, '720p'], [480, '480p']], 'sm')),
        row('Audio format', '', RG.sel('audioFormat', s.audioFormat, RG.pages.download.AUDIO.map(([k, l]) => [k, l]), 'sm')),
        row('Simultaneous downloads', '', `<div class="stepper"><button data-step="maxConcurrent:-1">−</button><span>${s.maxConcurrent}</span><button data-step="maxConcurrent:1">+</button></div>`),
      ].join('')) + sect('File names', 'list', [
        row('Name files by', `<span class="ver">${esc(s.template)}</span>`, RG.sel('template', tplKnown ? s.template : '__custom', [...TEMPLATES, ...(tplKnown ? [] : [['__custom', 'Custom']])], 'sm')),
        row('Custom template', 'yt-dlp output template, must end with %(ext)s', `<input class="text" name="templateText" value="${esc(s.template)}" style="width:240px;height:32px"/>`),
      ].join('')) + sect('Behaviour', 'sliders', [
        row('Prefer SDR over HDR', 'HDR looks washed out in most editors and players.', RG.tog('preferSdr', s.preferSdr)),
        row('Embed thumbnail in videos', 'Always on for audio files.', RG.tog('embedThumb', s.embedThumb)),
        row('Warn about duplicates', 'Flags videos already in your history.', RG.tog('warnDuplicates', s.warnDuplicates)),
        row('Watch clipboard for links', 'Offers to download when you copy a video link.', RG.tog('clipboardWatch', s.clipboardWatch)),
      ].join(''));
    },

    subtitles() {
      const s = S.settings;
      return sect('Subtitles', 'captions', [
        row('Preferred languages', 'Comma separated codes: en, fr, ar… They go first in the list.', `<input class="text" name="subLangs" value="${esc((s.subs.langs || []).join(', '))}" style="width:170px;height:32px"/>`),
        row('Use auto-generated captions', 'For playlists, when no human-made track exists.', RG.tog('subAuto', s.subs.auto)),
        row('Save .srt by default', '', RG.tog('subSave', s.subs.save)),
        row('Embed by default', '', RG.tog('subEmbed', s.subs.embed)),
      ].join(''));
    },

    converter() {
      const s = S.settings;
      const r = s.convertRate || { mode: 'crf' };
      const vidPresets = S.presets.filter((p) => p.group !== 'image' && p.group !== 'audio').map((p) => [p.id, p.name]);
      const qVal = r.mode === 'bitrate' ? 'bitrate' : String(Number(r.step) || 0);
      const ups = s.userPresets || [];
      const preset = (id) => S.presets.find((p) => p.id === id);
      return sect('New files start with', 'convert', [
        row('Video format', '', RG.sel('convertPreset', s.convertPreset, vidPresets, 'sm')),
        row('Video quality', qVal === 'bitrate' ? 'A fixed bitrate for every new file. You can still change each file.' : 'Constant quality (CRF). Each codec uses its own scale.', RG.sel('rateDefault', qVal, [['0', 'Looks like the original'], ['4', 'Balanced'], ['8', 'Small file'], ['bitrate', 'Fixed bitrate…']], 'sm')),
        r.mode === 'bitrate' ? row('Default bitrate', '2-pass is sharper on the CPU, slower.', `<div style="display:flex;gap:10px;align-items:center"><div class="unit" style="width:110px"><input class="text num" name="rateMbps" value="${esc(r.mbps || 12)}"/><span>Mbps</span></div>${RG.chk('rateTwoPass', !!r.twoPass, '2-pass')}</div>`) : '',
        row('Audio format', '', RG.sel('convertAudioPreset', s.convertAudioPreset, S.presets.filter((p) => p.group === 'audio').map((p) => [p.id, p.name]), 'sm')),
        row('Image format', '', RG.sel('convertImagePreset', s.convertImagePreset, S.presets.filter((p) => p.group === 'image').map((p) => [p.id, p.name]), 'sm')),
      ].join('')) + sect('Output', 'folder', [
        row('Save converted files', s.convertOutMode === 'folder' ? esc(RG.shortPath(s.convertOutDir, 60)) : 'Same folder as the original. Names never overwrite: “clip (1).mp4”.', RG.sel('convertOutMode', s.convertOutMode, [['source', 'Next to originals'], ['folder', 'In a folder…']], 'sm')),
        row('Simultaneous conversions', '1 is fastest for GPU encoding.', `<div class="stepper"><button data-step="convertConcurrent:-1">−</button><span>${s.convertConcurrent}</span><button data-step="convertConcurrent:1">+</button></div>`),
      ].join('')) + sect('My presets', 'star', ups.length ? `<div class="ubox">${ups.map((u) => {
        const p = preset(u.base);
        const o = u.opts || {};
        const bits = [p ? p.name : u.base];
        if (o.targetMB) bits.push(`≤ ${o.targetMB} MB`);
        else if (o.rate && o.rate.mode === 'bitrate') bits.push(`${o.rate.mbps} Mbps${o.rate.cbr ? ' CBR' : ''}${o.rate.twoPass ? ' 2-pass' : ''}`);
        else if (o.rate && o.rate.crf != null && o.rate.crf !== '') bits.push(`CRF ${o.rate.crf}`);
        if (o.resize) bits.push(`${o.resize}p`);
        if (o.fps) bits.push(`${o.fps} fps`);
        if (o.cropAspect) bits.push(o.cropAspect);
        if (o.audioKbps) bits.push(`${o.audioKbps} kbps`);
        if (o.removeAudio) bits.push('no audio');
        return `<div class="uprow" data-up="${esc(u.id)}"><div><b>${esc(u.name)}</b><small>${esc(bits.join(' · '))}</small></div><button class="btn sm ghost" data-uact="rename">Rename</button><button class="ibtn sm" data-uact="delete" title="Delete">${icon('trash', 14)}</button></div>`;
      }).join('')}</div>` : `<div class="set"><div class="l"><b>No presets yet</b><small>Set up a file on the Convert page the way you like it, then press “Save as preset”. Your presets show in the format list there and in the download window.</small></div></div>`);
    },

    extension() {
      const st = S.ext;
      if (!st) return sect('Browser extension', 'puzzle', '<div class="set"><div class="l"><small>Checking…</small></div></div>');
      const rows = BROWSER_ORDER.map((id) => {
        const b = st.browsers[id];
        let line; let acts;
        if (b.uninstallPending) {
          line = `<span style="color:var(--warn)">Confirm the removal in ${b.name}. It asks within 30 seconds while ${b.name} is open.</span>`;
          acts = `<button class="btn sm ghost" data-ext="cancel" data-b="${id}">Keep it</button>`;
        } else if (b.connected || b.everSeen) {
          const old = b.extVersion && b.extVersion !== st.latest && id === 'firefox';
          line = `${b.connected ? '<span class="okc" style="color:var(--ok)">Connected</span>' : `Installed · last seen ${esc(RG.fmtDate(b.lastSeen).toLowerCase())}`}${b.extVersion ? ` · v${esc(b.extVersion)}` : ''}${old ? ` · <span style="color:var(--warn)">v${esc(st.latest)} available</span>` : ''}`;
          acts = `${old ? `<button class="btn sm" data-ext="install" data-b="${id}">Update</button>` : ''}<button class="btn sm ghost" data-ext="uninstall" data-b="${id}">Uninstall</button>`;
        } else {
          line = b.installed ? 'Not installed' : `${b.name} wasn't found on this PC`;
          acts = `<button class="btn sm ${id === 'brave' || id === 'firefox' ? 'primary' : ''}" data-ext="install" data-b="${id}">${icon('plus', 13)}Install</button>`;
        }
        return `<div class="brow"><span class="bico ${id}">${icon('globe', 17)}</span><div><b>${b.name}</b><small>${line}</small></div><div class="acts">${acts}</div></div>`;
      }).join('');
      return sect('Browser extension', 'puzzle', `${rows}`)
        + sect('What it adds', 'info', [
          row('A ReelGrab button under YouTube videos and Shorts', 'Opens the download window with that video, like pasting the link.'),
          row('Right-click any link or page', '“Download with ReelGrab…” or “Quick download” with your default settings.'),
          row('Toolbar button', 'Pin it from the puzzle menu. Works on any site ReelGrab supports.'),
          row('If ReelGrab is closed', 'The browser opens it. Nothing leaves your PC: the extension talks only to ReelGrab on this computer.'),
        ].join(''))
        + (st.listening ? '' : `<div class="notice warn">${icon('alert', 16)}<div>ReelGrab couldn't open its local port ${st.port}. Another program may be using it. Restart ReelGrab.</div></div>`);
    },

    hardware() {
      const s = S.settings; const e = S.encoders;
      return sect('Hardware', 'bolt', row('Video encoder', e ? `Detected: H.264 ${ENC[e.h264]} · HEVC ${ENC[e.hevc]} · AV1 ${ENC[e.av1]}` : 'Auto picks your GPU when it can, and falls back to the CPU if the GPU refuses a file.', RG.sel('encoder', s.encoder, [['auto', 'Auto'], ['nvenc', 'NVIDIA NVENC'], ['qsv', 'Intel Quick Sync'], ['amf', 'AMD AMF'], ['cpu', 'CPU (best quality, slow)']], 'sm')));
    },

    youtube() {
      return sect('YouTube access', 'cookie', row('Use cookies from browser', 'Fixes “not a bot”, age-restricted and members-only videos. Chrome, Edge and Brave must be fully closed while reading. Firefox works while open.', RG.sel('cookiesBrowser', S.settings.cookiesBrowser, [['none', 'Off'], ['firefox', 'Firefox'], ['chrome', 'Chrome'], ['edge', 'Edge'], ['brave', 'Brave'], ['opera', 'Opera'], ['vivaldi', 'Vivaldi']], 'sm')));
    },

    engine() {
      const v = S.versions || {};
      return sect('Engine', 'layers', [
        row('yt-dlp', `<span class="ver">${esc(v.ytdlp || '…')}</span>`, `<button class="btn sm" id="updEngine">${icon('refresh', 14)}Update now</button>`),
        row('FFmpeg · Deno', `<span class="ver">${esc(v.ffmpeg || '…')} · deno ${esc(v.deno || '…')}</span>`, '<button class="btn sm" id="reinstall">Reinstall all</button>'),
        row('Auto-update yt-dlp', 'Checks once a day. YouTube changes often, keep this on.', RG.tog('autoUpdate', S.settings.autoUpdate)),
      ].join(''));
    },
  };

  function updLine() {
    const u = S.update || {};
    const base = u.bundle === 'update' ? `Updated from ${u.builtin}.` : 'Original install.';
    if (u.status === 'checking') return `${base} Checking for updates…`;
    if (u.status === 'uptodate') return `${base} ${u.note ? esc(u.note) : 'You have the latest version.'}`;
    if (u.status === 'error') return `${base} <span style="color:#f87171">${esc(u.error)}</span>`;
    if (u.status === 'downloading') return `${base} Downloading ${Math.round((u.progress || 0) * 100)}%…`;
    if (u.status === 'available') return `${base} Version ${esc(u.info.version)} is available.`;
    if (u.status === 'ready') return `${base} Version ${esc(u.info.version)} is downloaded.`;
    return base;
  }

  // ---------- extension install guides ----------
  let guide = null; // { id, step }
  function refreshGuide() { if (guide && RG.modal.isOpen()) showGuide(guide.id, guide.res); }

  async function install(id) {
    const res = await api.extInstall(id);
    showGuide(id, res);
  }

  function showGuide(id, res) {
    guide = { id, res };
    const st = S.ext && S.ext.browsers[id];
    const name = st ? st.name : id;
    const done = st && st.connected;
    let body;
    if (res.step === 'unpacked') {
      body = `<ol class="steps">
        <li><div>Open <code>${esc(res.page)}</code> in ${name}.${res.opened ? ' ReelGrab just opened it for you.' : ''} <button class="btn sm ghost" id="gCopyPage" style="height:24px;margin-left:4px">${icon('copy', 12)}Copy</button></div></li>
        <li><div>Turn on <b>Developer mode</b> (top right of that page).</div></li>
        <li><div>Click <b>Load unpacked</b> and pick this folder. Its path is already copied, paste it in the folder box.
          <div class="pathbox"><span title="${esc(res.folder)}">${esc(res.folder)}</span><button class="btn sm ghost" id="gCopy" style="height:26px">${icon('copy', 12)}Copy</button><button class="btn sm ghost" id="gOpen" style="height:26px">${icon('folder', 12)}Open</button></div></div></li>
        <li><div>Pin ReelGrab from ${name}'s puzzle menu. This window turns green when it connects.</div></li>
      </ol>
      <div class="hint" style="margin-top:12px">Keep that folder where it is. ReelGrab updates the extension inside it by itself. ${name} may remind you about developer-mode extensions at startup, that's normal for extensions outside the store.</div>`;
    } else if (res.step === 'xpi') {
      body = `<ol class="steps">
        <li><div>${res.opened ? 'Firefox is opening the add-on.' : 'Open Firefox and drag the add-on file into it.'} Click <b>Add</b> when it asks.</div></li>
        <li><div>Pin ReelGrab from the puzzle menu. This window turns green when it connects.</div></li>
      </ol>`;
    } else {
      body = `<p style="margin:0 0 12px;color:var(--muted)">Firefox only installs add-ons signed by Mozilla. Signing is free and you do it once (and again only when the extension itself changes). It stays private: “On your own” add-ons never appear in Mozilla's store.</p>
      <ol class="steps">
        <li><div>Make the add-on package. <button class="btn sm" id="gZip" style="margin-left:6px">${icon('box', 13)}Make package</button></div></li>
        <li><div>Sign in at addons.mozilla.org (free account), choose <b>Submit a new add-on</b>, then <b>On your own</b>, and upload that zip. <button class="btn sm ghost" id="gAmo">${icon('external', 13)}Open</button></div></li>
        <li><div>Mozilla checks it automatically, usually within minutes. Download the signed <b>.xpi</b> it gives you.</div></li>
        <li><div>Give it to ReelGrab. <button class="btn sm primary" id="gPick" style="margin-left:6px">${icon('upload', 13)}Choose signed .xpi</button></div></li>
      </ol>`;
    }
    RG.modal.show('extGuide', {
      width: '600px',
      onClose: () => { guide = null; },
      html: `<div class="modal-head"><h3><span class="bico ${id}" style="width:28px;height:28px;border-radius:8px;display:grid;place-items:center">${icon('globe', 15)}</span><span class="t">Install in ${esc(name)}</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
        <div style="padding:16px 20px 8px">${done ? `<div class="notice good" style="margin:0 0 14px">${icon('check', 16)}<div>Connected. ReelGrab is ready in ${esc(name)}.</div></div>` : ''}${body}</div>
        <div class="modal-foot"><div class="grow"></div><button class="btn ${done ? 'primary' : 'ghost'}" data-close>${done ? 'Done' : 'Close'}</button></div>`,
      bind: (root) => {
        $('#gCopy', root)?.addEventListener('click', async () => { await api.extCopyFolder(); RG.toast('Folder path copied'); });
        $('#gCopyPage', root)?.addEventListener('click', () => { navigator.clipboard.writeText(res.page); RG.toast('Address copied'); });
        $('#gOpen', root)?.addEventListener('click', () => api.extOpenFolder());
        $('#gZip', root)?.addEventListener('click', async () => { await api.extFirefoxZip(); RG.toast('Package ready, shown in its folder'); });
        $('#gAmo', root)?.addEventListener('click', () => api.openExternal('https://addons.mozilla.org/developers/addon/submit/distribution'));
        $('#gPick', root)?.addEventListener('click', async () => {
          S.ext = await api.extPickXpi();
          if (S.ext.browsers.firefox.signedXpi) install('firefox');
        });
      },
    });
    if (res.step === 'unpacked' && !done) api.extCopyFolder();
  }

  function bind(root, s) {
    const save = async (patch) => { S.settings = await api.setSettings(patch); RG.render(); };
    $('#updCheck', root)?.addEventListener('click', () => api.updateCheck());
    $('#updNotes', root)?.addEventListener('click', () => RG.showNotes());
    $('#updRestart', root)?.addEventListener('click', () => RG.updateAction('restart'));
    $('#relNotes', root)?.addEventListener('click', () => api.openExternal(`https://github.com/${S.update.repo}/releases`));
    $('#updRevert', root)?.addEventListener('click', () => { if (window.confirm(`Go back to version ${S.update.builtin}? ReelGrab restarts.`)) api.updateRevert(); });
    $('#setDir', root)?.addEventListener('click', async () => { const f = await api.chooseFolder(s.outDir); if (f) save({ outDir: f }); });
    $$('[data-step]', root).forEach((b) => b.addEventListener('click', () => {
      const [k, d] = b.dataset.step.split(':');
      save({ [k]: Math.min(6, Math.max(1, Number(s[k]) + Number(d))) });
    }));
    $$('select', root).forEach((x) => x.addEventListener('change', async () => {
      const n = x.name; let val = x.value;
      if (n === 'template' && val === '__custom') return;
      if (n === 'rateDefault') {
        save({ convertRate: val === 'bitrate' ? { mode: 'bitrate', mbps: (s.convertRate && s.convertRate.mbps) || 12, twoPass: !!(s.convertRate && s.convertRate.twoPass) } : { mode: 'crf', ...(Number(val) ? { step: Number(val) } : {}) } });
        return;
      }
      if (n === 'defaultRes') val = Number(val);
      if (n === 'encoder') S.encoders = null;
      if (n === 'convertOutMode' && val === 'folder') {
        const f = await api.chooseFolder(s.convertOutDir || s.outDir);
        if (!f) { RG.render(); return; }
        save({ convertOutMode: 'folder', convertOutDir: f });
        return;
      }
      save({ [n]: val });
    }));
    const mbps = root.querySelector('input[name=rateMbps]');
    mbps?.addEventListener('change', () => { const n = parseFloat(mbps.value.replace(',', '.')); if (n > 0) save({ convertRate: { ...s.convertRate, mode: 'bitrate', mbps: Math.round(n * 100) / 100 } }); else RG.toast('Type a bitrate in Mbps', 'err'); });
    root.querySelector('input[name=rateTwoPass]')?.addEventListener('change', (e) => save({ convertRate: { ...s.convertRate, twoPass: e.target.checked } }));
    const tpl = root.querySelector('input[name=templateText]');
    tpl?.addEventListener('change', () => { const t = tpl.value.trim(); if (t && /%\(ext\)s$/.test(t)) save({ template: t }); else RG.toast('Template must end with %(ext)s', 'err'); });
    const langs = root.querySelector('input[name=subLangs]');
    langs?.addEventListener('change', () => save({ subs: { langs: langs.value.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean) } }));
    $$('.toggle input', root).forEach((t) => t.addEventListener('change', () => {
      if (t.name === 'subAuto') save({ subs: { auto: t.checked } });
      else if (t.name === 'subSave') save({ subs: { save: t.checked } });
      else if (t.name === 'subEmbed') save({ subs: { embed: t.checked } });
      else save({ [t.name]: t.checked });
    }));
    $('#updEngine', root)?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.innerHTML = `${icon('refresh', 14)}Updating…`;
      try { const msg = await api.engineUpdate(); RG.toast(msg || 'yt-dlp updated'); } catch (err) { RG.toast(err.message, 'err'); }
      S.versions = await api.engineVersions(); RG.render();
    });
    $('#reinstall', root)?.addEventListener('click', () => RG.showSetup(true));
    // my presets
    $$('[data-uact]', root).forEach((b) => b.addEventListener('click', async () => {
      const id = b.closest('[data-up]').dataset.up;
      const u = (s.userPresets || []).find((x) => x.id === id);
      if (b.dataset.uact === 'delete') { S.settings = await api.presetDelete(id); RG.render(); RG.toast(`Deleted "${u.name}"`); return; }
      renameDialog(u);
    }));
    // extension
    $$('[data-ext]', root).forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.b;
      if (b.dataset.ext === 'install') install(id);
      else if (b.dataset.ext === 'uninstall') { S.ext = await api.extUninstall(id); RG.render(); }
      else if (b.dataset.ext === 'cancel') { S.ext = await api.extCancelUninstall(id); RG.render(); }
    }));
  }

  function renameDialog(u) {
    RG.modal.show('renamePreset', {
      width: '420px',
      html: `<div class="modal-head"><h3><span class="t">Rename preset</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
        <div style="padding:16px 20px 6px"><input class="text full" name="pname" maxlength="60" value="${esc(u.name)}"/></div>
        <div class="modal-foot"><div class="grow"></div><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="rSave">Save</button></div>`,
      bind: (root) => {
        const inp = $('input[name=pname]', root); inp.focus(); inp.select();
        const go = async () => { const name = inp.value.trim(); if (!name) return; S.settings = await api.presetSave({ ...u, name, opts: u.opts }); RG.modal.close(); RG.render(); };
        $('#rSave', root).addEventListener('click', go);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      },
    });
  }
}());
