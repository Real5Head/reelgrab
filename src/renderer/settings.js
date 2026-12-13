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

  P.render = (head, page) => {
    const s = S.settings;
    const v = S.versions || {};
    const e = S.encoders;
    const tplKnown = TEMPLATES.some(([t]) => t === s.template);
    const vidPresets = S.presets.filter((p) => p.group !== 'image' && p.group !== 'audio').map((p) => [p.id, p.name]);
    const y = $('#setScroll')?.scrollTop || 0;
    head.innerHTML = '<h1>Settings</h1><div class="grow"></div>';
    page.innerHTML = `<div class="scroll" id="setScroll"><div class="settings">
      <div class="sect-h">${icon('sparkle', 16)}ReelGrab</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Version ${esc(S.version)}</b><small>${updLine()}</small></div>
          ${S.update?.status === 'available' ? `<button class="btn sm primary" id="updNotes">${icon('sparkle', 13)}See ${esc(S.update.info.version)}</button>` : S.update?.status === 'ready' ? `<button class="btn sm primary" id="updRestart">${icon('refresh', 13)}Restart to update</button>` : `<button class="btn sm" id="updCheck" ${S.update?.status === 'checking' || S.update?.status === 'downloading' ? 'disabled' : ''}>${icon('refresh', 14)}${S.update?.status === 'checking' ? 'Checking…' : 'Check for updates'}</button>`}</div>
        <div class="set"><div class="l"><b>Check for updates automatically</b><small>On launch and every 12 hours. Nothing downloads without asking you.</small></div>${RG.tog('autoCheckUpdates', s.autoCheckUpdates !== false)}</div>
        <div class="set"><div class="l"><b>Release notes</b><small>github.com/${esc(S.update?.repo || '')}/releases</small></div><button class="btn sm ghost" id="relNotes">${icon('external', 14)}Open</button></div>
        ${S.update?.bundle === 'update' ? `<div class="set"><div class="l"><b>Go back to version ${esc(S.update.builtin)}</b><small>Removes the downloaded update and restarts.</small></div><button class="btn sm" id="updRevert">Revert</button></div>` : ''}
      </div>

      <div class="sect-h">${icon('download', 16)}Downloads</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Download folder</b><small title="${esc(s.outDir)}">${esc(RG.shortPath(s.outDir, 64))}</small></div><button class="btn sm" id="setDir">Change</button></div>
        <div class="set"><div class="l"><b>Default format</b></div>${RG.sel('defaultMode', s.defaultMode, [['original', 'Original'], ['editing', 'Editing-ready MP4'], ['audio', 'Audio only']])}</div>
        <div class="set"><div class="l"><b>Max quality</b><small>Picks the closest size at or below this.</small></div>${RG.sel('defaultRes', s.defaultRes, [[0, 'Best available'], [4320, '8K'], [2160, '4K'], [1440, '2K'], [1080, '1080p'], [720, '720p'], [480, '480p']])}</div>
        <div class="set"><div class="l"><b>Audio format</b></div>${RG.sel('audioFormat', s.audioFormat, RG.pages.download.AUDIO.map(([k, l]) => [k, l]))}</div>
        <div class="set"><div class="l"><b>Simultaneous downloads</b></div><div class="stepper"><button data-step="maxConcurrent:-1">−</button><span>${s.maxConcurrent}</span><button data-step="maxConcurrent:1">+</button></div></div>
        <div class="set"><div class="l"><b>File names</b><small class="ver">${esc(s.template)}</small></div>${RG.sel('template', tplKnown ? s.template : '__custom', [...TEMPLATES, ...(tplKnown ? [] : [['__custom', 'Custom']])])}</div>
        <div class="set"><div class="l"><b>Custom template</b><small>yt-dlp output template, must end with %(ext)s</small></div><input class="text" name="templateText" value="${esc(s.template)}" style="width:230px"/></div>
        <div class="set"><div class="l"><b>Prefer SDR over HDR</b><small>HDR looks washed out in most editors and players.</small></div>${RG.tog('preferSdr', s.preferSdr)}</div>
        <div class="set"><div class="l"><b>Embed thumbnail in videos</b><small>Always on for audio files.</small></div>${RG.tog('embedThumb', s.embedThumb)}</div>
        <div class="set"><div class="l"><b>Warn about duplicates</b><small>Flags videos already in your history.</small></div>${RG.tog('warnDuplicates', s.warnDuplicates)}</div>
        <div class="set"><div class="l"><b>Watch clipboard for links</b><small>Offers to download when you copy a video link.</small></div>${RG.tog('clipboardWatch', s.clipboardWatch)}</div>
      </div>

      <div class="sect-h">${icon('captions', 16)}Subtitles</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Preferred languages</b><small>Comma separated codes: en, fr, ar…</small></div><input class="text" name="subLangs" value="${esc((s.subs.langs || []).join(', '))}" style="width:160px"/></div>
        <div class="set"><div class="l"><b>Use auto-generated captions</b><small>When no human-made track exists.</small></div>${RG.tog('subAuto', s.subs.auto)}</div>
        <div class="set"><div class="l"><b>Save .srt by default</b></div>${RG.tog('subSave', s.subs.save)}</div>
        <div class="set"><div class="l"><b>Embed by default</b></div>${RG.tog('subEmbed', s.subs.embed)}</div>
      </div>

      <div class="sect-h">${icon('convert', 16)}Converter</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Default video format</b></div>${RG.sel('convertPreset', s.convertPreset, vidPresets)}</div>
        <div class="set"><div class="l"><b>Default audio format</b></div>${RG.sel('convertAudioPreset', s.convertAudioPreset, S.presets.filter((p) => p.group === 'audio').map((p) => [p.id, p.name]))}</div>
        <div class="set"><div class="l"><b>Default image format</b></div>${RG.sel('convertImagePreset', s.convertImagePreset, S.presets.filter((p) => p.group === 'image').map((p) => [p.id, p.name]))}</div>
        <div class="set"><div class="l"><b>Default quality</b></div>${RG.sel('convertQuality', s.convertQuality, [['high', 'High'], ['balanced', 'Balanced'], ['small', 'Small file']])}</div>
        <div class="set"><div class="l"><b>Save converted files</b><small>${s.convertOutMode === 'folder' ? esc(RG.shortPath(s.convertOutDir, 60)) : 'Same folder as the original. Names never overwrite: “clip (1).mp4”.'}</small></div>${RG.sel('convertOutMode', s.convertOutMode, [['source', 'Next to originals'], ['folder', 'In a folder…']])}</div>
        <div class="set"><div class="l"><b>Simultaneous conversions</b><small>1 is fastest for GPU encoding.</small></div><div class="stepper"><button data-step="convertConcurrent:-1">−</button><span>${s.convertConcurrent}</span><button data-step="convertConcurrent:1">+</button></div></div>
      </div>

      <div class="sect-h">${icon('bolt', 16)}Hardware</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Video encoder</b><small>${e ? `Detected: H.264 ${ENC[e.h264]} · HEVC ${ENC[e.hevc]} · AV1 ${ENC[e.av1]}` : 'Auto picks your GPU when it can, and falls back to the CPU if the GPU refuses a file.'}</small></div>${RG.sel('encoder', s.encoder, [['auto', 'Auto'], ['nvenc', 'NVIDIA NVENC'], ['qsv', 'Intel Quick Sync'], ['amf', 'AMD AMF'], ['cpu', 'CPU (best quality, slow)']])}</div>
      </div>

      <div class="sect-h">${icon('cookie', 16)}YouTube access</div>
      <div class="sect">
        <div class="set"><div class="l"><b>Use cookies from browser</b><small>Fixes "not a bot", age-restricted and members-only videos. Chrome/Edge must be fully closed while reading; Firefox works while open.</small></div>${RG.sel('cookiesBrowser', s.cookiesBrowser, [['none', 'Off'], ['firefox', 'Firefox'], ['chrome', 'Chrome'], ['edge', 'Edge'], ['brave', 'Brave'], ['opera', 'Opera'], ['vivaldi', 'Vivaldi']])}</div>
      </div>

      <div class="sect-h">${icon('layers', 16)}Engine</div>
      <div class="sect">
        <div class="set"><div class="l"><b>yt-dlp</b><small class="ver">${esc(v.ytdlp || '…')}</small></div><button class="btn sm" id="updEngine">${icon('refresh', 14)}Update now</button></div>
        <div class="set"><div class="l"><b>FFmpeg · Deno</b><small class="ver">${esc(v.ffmpeg || '…')} · deno ${esc(v.deno || '…')}</small></div><button class="btn sm" id="reinstall">Reinstall all</button></div>
        <div class="set"><div class="l"><b>Auto-update yt-dlp</b><small>Checks once a day. YouTube changes often, keep this on.</small></div>${RG.tog('autoUpdate', s.autoUpdate)}</div>
        <div class="set"><div class="l"><b>Notify when done</b></div>${RG.tog('notify', s.notify)}</div>
      </div>

    </div></div>`;
    $('#setScroll').scrollTop = y;
    bind(page, s);
    if (!S.versions) api.engineVersions().then((x) => { S.versions = x; if (S.view === 'settings') RG.render(); });
    if (!S.encoders && S.engine.ready) api.engineEncoder().then((x) => { S.encoders = x; if (S.view === 'settings') RG.render(); });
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

  function bind(root, s) {
    $('#updCheck', root)?.addEventListener('click', () => api.updateCheck());
    $('#updNotes', root)?.addEventListener('click', () => RG.showNotes());
    $('#updRestart', root)?.addEventListener('click', () => RG.updateAction('restart'));
    $('#relNotes', root).addEventListener('click', () => api.openExternal(`https://github.com/${S.update.repo}/releases`));
    $('#updRevert', root)?.addEventListener('click', () => { if (window.confirm(`Go back to version ${S.update.builtin}? ReelGrab restarts.`)) api.updateRevert(); });
    const save = async (patch) => { S.settings = await api.setSettings(patch); RG.render(); };
    $('#setDir', root).addEventListener('click', async () => { const f = await api.chooseFolder(s.outDir); if (f) save({ outDir: f }); });
    $$('[data-step]', root).forEach((b) => b.addEventListener('click', () => {
      const [k, d] = b.dataset.step.split(':');
      save({ [k]: Math.min(6, Math.max(1, Number(s[k]) + Number(d))) });
    }));
    $$('select', root).forEach((x) => x.addEventListener('change', async () => {
      const n = x.name; let val = x.value;
      if (n === 'template' && val === '__custom') return;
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
    const tpl = root.querySelector('input[name=templateText]');
    tpl.addEventListener('change', () => { const t = tpl.value.trim(); if (t && /%\(ext\)s$/.test(t)) save({ template: t }); else RG.toast('Template must end with %(ext)s', 'err'); });
    const langs = root.querySelector('input[name=subLangs]');
    langs.addEventListener('change', () => save({ subs: { langs: langs.value.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean) } }));
    $$('.toggle input', root).forEach((t) => t.addEventListener('change', () => {
      if (t.name === 'subAuto') save({ subs: { auto: t.checked } });
      else if (t.name === 'subSave') save({ subs: { save: t.checked } });
      else if (t.name === 'subEmbed') save({ subs: { embed: t.checked } });
      else save({ [t.name]: t.checked });
    }));
    $('#updEngine', root).addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.innerHTML = `${icon('refresh', 14)}Updating…`;
      try { const msg = await api.engineUpdate(); RG.toast(msg || 'yt-dlp updated'); } catch (err) { RG.toast(err.message, 'err'); }
      S.versions = await api.engineVersions(); RG.render();
    });
    $('#reinstall', root).addEventListener('click', () => RG.showSetup(true));
  }
}());
