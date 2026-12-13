/* global api, icon, RG */
(function () {
  const { $, $$, esc, S } = RG;
  const P = RG.pages.download = {};
  let heroError = '';
  let clip = null;
  const clipSeen = new Set();
  P.seenClip = (u) => clipSeen.add(u);

  const ACTIVE = ['queued', 'starting', 'downloading', 'converting'];
  const modeLabel = (j) => (j.mode === 'audio' ? (j.audioFormat || 'mp3').toUpperCase() : j.mode === 'editing' ? 'Editing MP4' : 'Original');

  P.render = (head, page) => {
    const jobs = S.jobs;
    const active = jobs.filter((j) => ACTIVE.includes(j.status)).length;
    const paused = jobs.filter((j) => j.status === 'paused').length;
    const finished = jobs.filter((j) => ['done', 'canceled'].includes(j.status)).length;
    head.innerHTML = `<h1>Download</h1><span class="sub">YouTube up to 8K and 1,800+ sites</span><div class="grow"></div>`;
    page.innerHTML = `
      <div class="omni-wrap">
        <div class="omni">
          ${icon('link', 18)}
          <input id="urlInput" placeholder="Paste a video, playlist or channel link" spellcheck="false" autocomplete="off"/>
          <span class="kbd">Ctrl V</span>
          <button class="btn" id="pasteBtn">${icon('clipboard', 16)}Paste</button>
          <button class="btn primary" id="goBtn">${icon('download', 16)}Download</button>
        </div>
        <div class="hero-note" id="heroNote"></div>
      </div>
      ${jobs.length ? `
      <div class="section-h">
        <h2>Queue</h2><span class="sub">${jobs.length} item${jobs.length > 1 ? 's' : ''}${active ? ` · ${active} active` : ''}</span>
        <div class="grow"></div>
        ${active ? `<button class="btn ghost sm" id="pauseAll">${icon('pause', 14)}Pause all</button>` : ''}
        ${paused ? `<button class="btn ghost sm" id="resumeAll">${icon('play', 12)}Resume all</button>` : ''}
        ${finished ? `<button class="btn ghost sm" id="clearDone">${icon('trash', 14)}Clear finished</button>` : ''}
      </div>
      <div class="scroll" id="jobList">${jobs.map(jobCard).join('')}</div>` : emptyState()}`;
    $('#pasteBtn').addEventListener('click', async () => { const t = await api.clipboard(); $('#urlInput').value = t.trim(); submit(); });
    $('#goBtn').addEventListener('click', submit);
    $('#urlInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    $('#urlInput').addEventListener('input', () => { if (heroError) { heroError = ''; renderNote(); } });
    $('#pauseAll')?.addEventListener('click', () => api.pauseAll());
    $('#resumeAll')?.addEventListener('click', () => api.resumeAll());
    $('#clearDone')?.addEventListener('click', () => api.clearFinished());
    $('#jobList')?.addEventListener('click', onJobClick);
    renderNote();
    if (!RG.modal.isOpen()) $('#urlInput').focus();
  };

  function emptyState() {
    return `<div class="empty"><div>
      <div class="art">${icon('download', 40)}</div>
      <h3>Paste a link to start</h3>
      <p>Press <span class="kbd">Ctrl V</span> anywhere, or drag a link from your browser onto this window. Pick the quality, and get an editing-ready MP4 if you need one.</p>
      <div class="sites" style="margin-left:auto;margin-right:auto">${['YouTube', 'Instagram', 'TikTok', 'X / Twitter', 'Vimeo', 'Facebook', 'Reddit', 'Twitch', 'Dailymotion', 'SoundCloud', '+1,800 more'].map((s) => `<span>${s}</span>`).join('')}</div>
    </div></div>`;
  }

  function renderNote() {
    const el = $('#heroNote');
    if (!el) return;
    if (heroError) el.innerHTML = `<div class="hero-err">${icon('alert', 16)}<span>${esc(heroError)}</span></div>`;
    else if (clip) {
      el.innerHTML = `<div class="clipchip">${icon('clipboard', 15)}<span style="font-weight:650">Link in clipboard</span><span class="u">${esc(RG.shortUrl(clip))}</span>
        <button class="btn sm primary" id="clipGo">Get it</button><button class="ibtn sm" id="clipX">${icon('x', 14)}</button></div>`;
      $('#clipGo').addEventListener('click', () => { const u = clip; clip = null; renderNote(); P.analyze(u); });
      $('#clipX').addEventListener('click', () => { clip = null; renderNote(); });
    } else el.innerHTML = '';
  }

  P.checkClipboard = async () => {
    if (!S.settings.clipboardWatch || RG.modal.isOpen() || S.setup) return;
    const t = (await api.clipboard() || '').trim();
    const u = RG.extractUrls(t)[0];
    if (!u || t.length > 2000 || clipSeen.has(u)) return;
    clipSeen.add(u);
    if (S.jobs.some((j) => j.url === u)) return;
    clip = u;
    if (S.view === 'download' && !heroError) renderNote();
  };

  // ---------- job cards ----------
  function jobState(j) {
    const pct = Math.round((j.status === 'converting' ? (j.convertProgress || 0) : (j.progress || 0)) * 100);
    let barCls = ''; let width = j.status === 'done' ? 100 : pct; let line = '';
    if (j.status === 'queued') { barCls = 'paused'; line = '<span>Waiting in queue</span>'; }
    else if (j.status === 'starting') { barCls = 'indet'; line = `<span>${esc(j.stage || 'Fetching video info')}…</span>`; }
    else if (j.status === 'downloading') {
      barCls = 'active';
      line = `<b class="tnum">${pct}%</b><span>${esc(j.stage || 'Downloading')}</span>${j.speed ? `<span class="tnum">${RG.fmtBytes(j.speed)}/s</span>` : ''}${j.eta ? `<span class="tnum">${RG.fmtEta(j.eta)}</span>` : ''}${j.size ? `<span class="tnum">${RG.fmtBytes(j.size)}</span>` : ''}`;
    } else if (j.status === 'converting') {
      barCls = 'convert';
      line = `<b class="tnum">${pct}%</b><span>${esc(j.stage)}</span>${j.eta ? `<span class="tnum">${RG.fmtEta(j.eta)}</span>` : ''}`;
    } else if (j.status === 'paused') { barCls = 'paused'; line = `<span>${esc(j.stage || 'Paused')}</span>${pct ? `<span class="tnum">${pct}%</span>` : ''}`; }
    else if (j.status === 'done') { barCls = 'done'; line = `<span class="okc">${icon('check', 14)}Saved</span>${j.warning ? `<span class="chip warn" title="${esc(j.warning)}">${icon('captions', 12)}${esc(j.warning.length > 48 ? `${j.warning.slice(0, 46)}…` : j.warning)}</span>` : ''}${j.size ? `<span class="tnum">${RG.fmtBytes(j.size)}</span>` : ''}<span title="${esc(j.filePath)}" style="overflow:hidden;text-overflow:ellipsis">${esc((j.filePath || '').split(/[\\/]/).pop())}</span>`; }
    else if (j.status === 'error') { barCls = 'err'; width = 100; line = `<span class="e">${esc(j.error || 'Failed')}</span>`; }
    else if (j.status === 'canceled') { barCls = 'paused'; width = 0; line = '<span>Canceled</span>'; }
    return { barCls, width, line };
  }

  function jobActions(j) {
    const b = (act, ic, title, hl) => `<button class="ibtn ${hl ? 'hl' : ''}" data-act="${act}" title="${title}">${icon(ic, ic === 'play' ? 14 : 17)}</button>`;
    switch (j.status) {
      case 'queued': case 'starting': case 'downloading': return b('pause', 'pause', 'Pause') + b('cancel', 'x', 'Cancel');
      case 'converting': return b('cancel', 'x', 'Cancel');
      case 'paused': return b('resume', 'play', 'Resume', true) + b('cancel', 'x', 'Cancel');
      case 'done': return b('open', 'play', 'Play', true) + b('toConvert', 'convert', 'Send to Convert') + b('reveal', 'folder', 'Show in folder') + b('remove', 'x', 'Remove from list');
      case 'error': return b('retry', 'refresh', 'Retry', true) + b('copyErr', 'copy', 'Copy error details') + b('remove', 'x', 'Remove');
      case 'canceled': return b('retry', 'refresh', 'Start again') + b('remove', 'x', 'Remove');
      default: return '';
    }
  }

  function jobCard(j) {
    const st = jobState(j);
    const q = j.mode === 'audio' ? '' : `<span class="chip acc">${RG.resTag(j.res)}</span>`;
    const subs = j.subs && j.subs.langs && j.subs.langs.length && (j.subs.save || j.subs.embed) ? `<span class="chip">${icon('captions', 12)}${esc(j.subs.langs.join(', ').toUpperCase())}</span>` : '';
    return `<div class="card" data-id="${j.id}" data-status="${j.status}">
      <div class="thumb" style="background-image:${RG.cssUrl(j.thumbnail)}">${j.thumbnail ? '' : `<div class="ph">${icon(j.mode === 'audio' ? 'music' : 'film', 26)}</div>`}${j.duration ? `<span class="dur">${RG.fmtDur(j.duration)}</span>` : ''}</div>
      <div class="info">
        <div class="title" title="${esc(j.title)}">${esc(j.title)}</div>
        <div class="meta">${q}<span class="chip">${j.mode === 'audio' ? icon('music', 12) : j.mode === 'editing' ? icon('scissors', 12) : icon('film', 12)}${modeLabel(j)}</span>${subs}
          ${j.channel ? `<span>${esc(j.channel)}</span>` : ''}${j.site ? `<span class="dot"></span><span>${esc(j.site)}</span>` : ''}${j.playlistTitle ? `<span class="dot"></span><span>${esc(j.playlistTitle)}</span>` : ''}</div>
        <div class="bar ${st.barCls}"><i style="width:${st.width}%"></i></div>
        <div class="status">${st.line}</div>
      </div>
      <div class="actions">${jobActions(j)}</div>
    </div>`;
  }

  P.patchJob = (j) => {
    const idx = S.jobs.findIndex((x) => x.id === j.id);
    if (idx === -1) S.jobs.unshift(j); else S.jobs[idx] = j;
    RG.updateBadges();
    if (S.view !== 'download') return;
    const el = document.querySelector(`.card[data-id="${j.id}"]`);
    if (!el) { RG.render(); return; }
    const st = jobState(j);
    const bar = el.querySelector('.bar');
    bar.className = `bar ${st.barCls}`;
    bar.firstElementChild.style.width = `${st.width}%`;
    el.querySelector('.status').innerHTML = st.line;
    if (el.dataset.status !== j.status) {
      const list = $('#jobList');
      const y = list ? list.scrollTop : 0;
      const input = $('#urlInput')?.value;
      RG.render();
      if ($('#jobList')) $('#jobList').scrollTop = y;
      if (input && $('#urlInput')) $('#urlInput').value = input;
    }
  };

  async function onJobClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const act = btn.dataset.act;
    const j = S.jobs.find((x) => x.id === id);
    if (act === 'copyErr') { navigator.clipboard.writeText(`${j.url}\n${j.rawError || j.error}`); RG.toast('Error details copied'); return; }
    if (['open', 'reveal', 'toConvert'].includes(act) && j && j.filePath && !(await api.fileExists(j.filePath))) { RG.toast('File was moved or deleted', 'err'); return; }
    if (act === 'toConvert') { RG.pages.convert.addPaths([j.filePath]); return; }
    api.jobAction(id, act);
  }

  // ---------- input ----------
  function submit() {
    const raw = $('#urlInput').value.trim();
    if (!raw) { $('#urlInput').focus(); return; }
    P.handleText(raw, false, true);
  }

  P.handleText = (t, fromShortcut, fromInput) => {
    const urls = RG.extractUrls(t);
    if (urls.length > 1) { addBatch(urls); if ($('#urlInput')) $('#urlInput').value = ''; return; }
    const u = urls[0] || (RG.looksLikeUrl(t) ? String(t).trim() : null);
    if (!u) {
      if (fromInput) { heroError = 'That doesn\'t look like a link.'; renderNote(); } else if (fromShortcut) RG.toast('No link in the clipboard', 'err');
      return;
    }
    if (S.view !== 'download') RG.go('download');
    P.analyze(u);
  };

  function addBatch(urls) {
    if (!RG.ensureEngine()) return;
    const s = S.settings;
    api.addJobs(urls.map((url) => ({
      url, title: RG.shortUrl(url), mode: s.defaultMode, res: s.defaultRes, audioFormat: s.audioFormat,
      subs: s.subs && (s.subs.save || s.subs.embed) ? s.subs : null, outDir: s.outDir,
    })));
    RG.go('download');
    RG.toast(`Added ${urls.length} links with your default settings`);
  }

  P.analyze = async (url, opts = {}) => {
    if (!RG.ensureEngine()) return;
    heroError = '';
    renderNote();
    clipSeen.add(url);
    const token = {};
    P.token = token;
    RG.modal.show('loading', {
      width: '460px',
      html: `<div class="loading"><div class="spinner"></div><div>Reading link…</div><div class="u">${esc(url)}</div><button class="btn ghost sm" data-close style="margin-top:18px">Cancel</button></div>`,
      onClose: () => { if (P.token === token) P.token = null; },
    });
    const r = await api.analyze(url, opts);
    if (P.token !== token) return;
    P.token = null;
    if (!r.ok) {
      RG.modal.close();
      heroError = r.error;
      if ($('#urlInput')) $('#urlInput').value = url;
      renderNote();
      return;
    }
    if ($('#urlInput')) $('#urlInput').value = '';
    if (r.data.kind === 'playlist') openPlaylist(r.data); else openVideo(r.data);
  };

  // ---------- video modal ----------
  const MODE_HINT = {
    original: 'Best quality exactly as the site serves it. MP4 when possible, MKV for VP9/AV1 streams.',
    editing: 'H.264 + AAC MP4 that opens cleanly in Premiere, Resolve and any player. Converts after download when needed.',
    audio: 'Just the sound. Pick a format below.',
  };
  const AUDIO = [['mp3', 'MP3', 'Best VBR, plays everywhere'], ['m4a', 'M4A (AAC)', 'No quality loss on YouTube'], ['wav', 'WAV', 'Uncompressed, for editing'], ['original', 'Original', 'Opus or AAC as served, no conversion']];
  P.AUDIO = AUDIO;

  function openVideo(d) {
    const s = S.settings;
    const rows = d.rows || [];
    let res = rows.length ? rows[0].res : 0;
    if (s.defaultRes && rows.length) { const fit = rows.find((r) => r.res <= s.defaultRes); res = fit ? fit.res : rows[rows.length - 1].res; }
    // Subtitles start off; the list only holds tracks this video really has (preferred languages first).
    const wanted = (s.subs.langs || []).map((x) => x.toLowerCase());
    const rank = (l) => { const i = wanted.indexOf(l.code.toLowerCase().replace(/-orig$/, '').split('-')[0]); return (i === -1 ? 99 : i) * 2 + (l.auto ? 1 : 0); };
    d.subtitles = (d.subtitles || []).slice().sort((a, b) => rank(a) - rank(b));
    const m = {
      d, mode: rows.length ? s.defaultMode : 'audio', res, audioFormat: s.audioFormat, outDir: s.outDir,
      sub: '', subSave: !!s.subs.save || !s.subs.embed, subEmbed: !!s.subs.embed, remember: false,
    };
    renderVideo(m);
  }

  function renderVideo(m) {
    const d = m.d;
    const rows = d.rows || [];
    const rowHtml = m.mode === 'audio'
      ? AUDIO.map(([k, l, n]) => `<div class="row ${m.audioFormat === k ? 'on' : ''}" data-audio="${k}"><span class="radio"></span><span class="res">${l}</span><span class="sub">${n}</span><span></span></div>`).join('')
      : rows.map((r) => {
        const size = m.mode === 'editing' ? r.sizeEditing : r.sizeOriginal;
        const tags = [
          `<span class="chip ${r.res >= 2160 ? 'acc' : ''}">${esc(r.tag)}</span>`,
          r.fps > 30 ? `<span class="chip">${r.fps} fps</span>` : '',
          r.hdr ? '<span class="chip warn">HDR</span>' : '',
          m.mode === 'editing' && r.needsConvert ? `<span class="chip line" title="No H.264 stream at this size. ReelGrab converts it after downloading, on your GPU when available.">${icon('cpu', 12)}converts</span>` : '',
          m.mode === 'original' ? `<span class="chip line">${esc(r.codecs.filter((c) => c !== 'VP8').join(' · '))}</span>` : '',
        ].join('');
        return `<div class="row ${m.res === r.res ? 'on' : ''}" data-res="${r.res}"><span class="radio"></span><span class="res">${r.label}</span><span class="tags">${tags}</span><span class="sz">${size ? `~${RG.fmtBytes(size)}` : ''}</span></div>`;
      }).join('');
    const subs = d.subtitles || [];
    const subsHtml = !subs.length ? `<div class="label">${icon('captions', 14)}Subtitles</div><div class="sub" style="color:var(--faint);font-weight:550;font-size:12.5px">This video has no subtitles.</div>` : `
      <div class="label">${icon('captions', 14)}Subtitles</div>
      <div class="field">
        ${RG.sel('sub', m.sub, [['', 'Off'], ...subs.map((l) => [`${l.auto ? 'a' : 'm'}:${l.code}`, l.name])])}
        ${m.sub ? RG.chk('subSave', m.subSave, 'Save .srt file') : ''}
        ${m.sub && m.mode !== 'audio' ? RG.chk('subEmbed', m.subEmbed, 'Embed in video') : ''}
      </div>`;
    const dup = d.duplicate ? `<div class="notice warn">${icon('alert', 16)}<div>You downloaded this ${RG.fmtDate(d.duplicate.date).toLowerCase()}.${d.duplicate.exists ? '<br/><button class="btn sm" id="dupShow">Show file</button>' : ' The file is no longer there.'}</div></div>` : '';
    const pl = d.alsoPlaylist ? `<div class="notice info">${icon('list', 16)}<div>This link is part of a playlist.<br/><button class="btn sm" id="asPlaylist">Open the whole playlist</button></div></div>` : '';
    const live = d.isLive ? `<div class="notice warn">${icon('alert', 16)}<div>This is a live stream. It records from now until the stream ends.</div></div>` : '';
    const label = m.mode === 'audio' ? `Download ${AUDIO.find((a) => a[0] === m.audioFormat)[1]}` : `Download ${RG.resTag(m.res)}${m.mode === 'editing' ? ' MP4' : ''}`;
    RG.modal.show('video', {
      html: `
      <div class="modal-head"><h3><span class="t">${esc(d.site || 'Video')}</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
      <div class="modal-body">
        <div class="preview">
          <div class="big" style="background-image:${RG.cssUrl(d.thumbnail)}">${d.duration ? `<span class="dur">${RG.fmtDur(d.duration)}</span>` : ''}</div>
          <div>
            <h4>${esc(d.title)}</h4>
            <div class="m">${d.channel ? `<span>${esc(d.channel)}</span>` : ''}${d.views ? `<span>${RG.fmtViews(d.views)}</span>` : ''}${d.uploadDate ? `<span>${RG.ymd(d.uploadDate)}</span>` : ''}</div>
            ${dup}${pl}${live}
          </div>
        </div>
        <div>
          ${RG.seg('modeSeg', m.mode, [['original', 'Original', 'film', !rows.length], ['editing', 'Editing MP4', 'scissors', !rows.length], ['audio', 'Audio only', 'music']])}
          <div class="seg-hint">${MODE_HINT[m.mode]}</div>
          <div class="rows" id="qRows">${rowHtml || '<div class="sub" style="padding:10px">No video streams found.</div>'}</div>
          ${subsHtml}
          <div class="label">${icon('folder', 14)}Save to</div>
          <div class="dest">${icon('folder', 16)}<span title="${esc(m.outDir)}">${esc(RG.shortPath(m.outDir))}</span><button class="btn sm" id="chDest">Change</button></div>
        </div>
      </div>
      <div class="modal-foot">
        ${RG.chk('remember', m.remember, 'Make these my defaults')}
        <div class="grow"></div>
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn primary lg" id="dlBtn">${icon('download', 17)}${esc(label)}</button>
      </div>`,
      bind: (root) => {
        root.querySelector('#modeSeg').style.width = '100%';
        RG.bindSeg(root, 'modeSeg', (v) => { m.mode = v; if (v === 'audio') m.subEmbed = false; renderVideo(m); });
        $$('#qRows .row', root).forEach((r) => r.addEventListener('click', () => { if (r.dataset.res) m.res = Number(r.dataset.res); else m.audioFormat = r.dataset.audio; renderVideo(m); }));
        root.querySelector('select[name=sub]')?.addEventListener('change', (e) => { m.sub = e.target.value; if (m.sub && !m.subSave && !m.subEmbed) m.subSave = true; renderVideo(m); });
        root.querySelector('input[name=subSave]')?.addEventListener('change', (e) => { m.subSave = e.target.checked; });
        root.querySelector('input[name=subEmbed]')?.addEventListener('change', (e) => { m.subEmbed = e.target.checked; });
        root.querySelector('input[name=remember]')?.addEventListener('change', (e) => { m.remember = e.target.checked; });
        root.querySelector('#chDest').addEventListener('click', async () => { const f = await api.chooseFolder(m.outDir); if (f) { m.outDir = f; renderVideo(m); } });
        root.querySelector('#asPlaylist')?.addEventListener('click', () => P.analyze(m.d.inputUrl, { playlist: true }));
        root.querySelector('#dupShow')?.addEventListener('click', () => api.openPath(m.d.duplicate.filePath.replace(/[\\/][^\\/]+$/, '')));
        root.querySelector('#dlBtn').addEventListener('click', async () => {
          let subs = null;
          if (m.sub && (m.subSave || m.subEmbed)) {
            const kind = m.sub.slice(0, 1); const code = m.sub.slice(2);
            subs = { langs: [code], auto: kind === 'a', save: m.subSave, embed: m.mode !== 'audio' && m.subEmbed };
          }
          await api.addJobs([{ url: d.url || d.inputUrl, videoId: d.id, title: d.title, channel: d.channel, site: d.site, thumbnail: d.thumbnail, duration: d.duration, mode: m.mode, res: m.res, audioFormat: m.audioFormat, subs, outDir: m.outDir }]);
          if (m.remember) {
            const patch = { defaultMode: m.mode, audioFormat: m.audioFormat, outDir: m.outDir };
            if (m.mode !== 'audio') patch.defaultRes = m.res === (d.rows[0] || {}).res ? 0 : m.res;
            if (subs) patch.subs = { langs: subs.langs.map((c) => c.split('-')[0]), auto: subs.auto, save: subs.save, embed: subs.embed };
            S.settings = await api.setSettings(patch);
          }
          RG.modal.close();
          RG.go('download');
        });
      },
    });
  }

  // ---------- playlist modal ----------
  function openPlaylist(d) {
    const s = S.settings;
    renderPlaylist({
      d, picked: new Set(d.entries.filter((e) => !e.isPlaylist).map((e) => e.index)),
      mode: s.defaultMode, res: s.defaultRes || 0, audioFormat: s.audioFormat,
      subs: false, subfolder: s.playlistSubfolder, numbered: true, outDir: s.outDir, filter: '',
    });
  }

  function renderPlaylist(m) {
    const d = m.d;
    const f = m.filter.toLowerCase();
    const entries = d.entries.filter((e) => !f || e.title.toLowerCase().includes(f));
    const total = d.entries.reduce((a, e) => a + (m.picked.has(e.index) ? e.duration || 0 : 0), 0);
    const allOn = d.entries.every((e) => e.isPlaylist || m.picked.has(e.index));
    const qOpts = m.mode === 'audio'
      ? RG.sel('plAudio', m.audioFormat, AUDIO.map(([k, l]) => [k, l]))
      : RG.sel('plRes', m.res, [[0, 'Best available'], [4320, '8K (4320p)'], [2160, '4K (2160p)'], [1440, '2K (1440p)'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']]);
    const listY = $('#plList')?.scrollTop || 0;
    RG.modal.show('playlist', {
      html: `
      <div class="modal-head"><h3><span style="color:var(--accent);display:flex">${icon('list', 18)}</span><span class="t">${esc(d.title)}</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
      <div class="pl-body">
        <div class="pl-tools">
          <span style="color:var(--muted);font-weight:600">${d.channel ? `${esc(d.channel)} · ` : ''}${d.truncated ? `First ${d.count}` : d.count} items</span>
          <div style="flex:1"></div>
          <div class="search">${icon('search', 15)}<input id="plFilter" placeholder="Filter" value="${esc(m.filter)}"/></div>
          ${RG.chk('plAll', allOn, 'Select all')}
        </div>
        <div class="pl-list" id="plList">${entries.map((e) => `
          <div class="pl-item ${m.picked.has(e.index) ? '' : 'off'}" data-i="${e.index}">
            <label class="check" style="pointer-events:none"><input type="checkbox" ${m.picked.has(e.index) ? 'checked' : ''} ${e.isPlaylist ? 'disabled' : ''}/><span class="box">${icon('check', 12)}</span></label>
            <span class="n">${e.index}</span>
            <span class="t" style="background-image:${RG.cssUrl(e.thumbnail)}"></span>
            <span class="tt" title="${esc(e.title)}">${esc(e.title)}${e.isPlaylist ? ' <span class="chip">playlist</span>' : ''}</span>
            <span class="d">${e.duration ? RG.fmtDur(e.duration) : ''}</span>
          </div>`).join('') || '<div style="padding:20px;color:var(--faint)">No items match.</div>'}</div>
        <div class="pl-opts">
          <div><div class="label" style="margin-top:0">Format</div>${RG.seg('plMode', m.mode, [['original', 'Original', 'film'], ['editing', 'Editing', 'scissors'], ['audio', 'Audio', 'music']])}</div>
          <div><div class="label" style="margin-top:0">${m.mode === 'audio' ? 'Audio format' : 'Max quality'}</div>${qOpts}</div>
          <div style="display:flex;flex-direction:column;gap:9px;padding-bottom:4px">
            ${RG.chk('plSubs', m.subs, `Subtitles when available (${(S.settings.subs.langs || []).join(', ') || 'none set'})`)}
            ${RG.chk('plSub', m.subfolder, 'Save in a playlist folder')}
            ${RG.chk('plNum', m.numbered, 'Number the files')}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <div class="dest" style="flex:1;max-width:420px">${icon('folder', 16)}<span title="${esc(m.outDir)}">${esc(RG.shortPath(m.outDir, 40))}</span><button class="btn sm" id="chDest">Change</button></div>
        <div class="grow"></div>
        <span style="color:var(--muted);font-weight:600" class="tnum">${m.picked.size} selected${total ? ` · ${RG.fmtDur(total)}` : ''}</span>
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn primary lg" id="plGo" ${m.picked.size ? '' : 'disabled'}>${icon('download', 17)}Download ${m.picked.size}</button>
      </div>`,
      bind: (root) => {
        root.querySelector('#plList').scrollTop = listY;
        root.querySelector('#plList').addEventListener('click', (e) => {
          const it = e.target.closest('.pl-item');
          if (!it) return;
          const i = Number(it.dataset.i);
          if (d.entries.find((x) => x.index === i).isPlaylist) return;
          if (m.picked.has(i)) m.picked.delete(i); else m.picked.add(i);
          renderPlaylist(m);
        });
        root.querySelector('input[name=plAll]').addEventListener('change', (e) => { m.picked = e.target.checked ? new Set(d.entries.filter((x) => !x.isPlaylist).map((x) => x.index)) : new Set(); renderPlaylist(m); });
        const filt = root.querySelector('#plFilter');
        filt.addEventListener('input', () => { m.filter = filt.value; const p = filt.selectionStart; renderPlaylist(m); const n = $('#plFilter'); n.focus(); n.setSelectionRange(p, p); });
        RG.bindSeg(root, 'plMode', (v) => { m.mode = v; renderPlaylist(m); });
        root.querySelector('select[name=plRes]')?.addEventListener('change', (e) => { m.res = Number(e.target.value); });
        root.querySelector('select[name=plAudio]')?.addEventListener('change', (e) => { m.audioFormat = e.target.value; });
        root.querySelector('input[name=plSubs]').addEventListener('change', (e) => { m.subs = e.target.checked; });
        root.querySelector('input[name=plSub]').addEventListener('change', (e) => { m.subfolder = e.target.checked; });
        root.querySelector('input[name=plNum]').addEventListener('change', (e) => { m.numbered = e.target.checked; });
        root.querySelector('#chDest').addEventListener('click', async () => { const f2 = await api.chooseFolder(m.outDir); if (f2) { m.outDir = f2; renderPlaylist(m); } });
        root.querySelector('#plGo').addEventListener('click', async () => {
          const s = S.settings;
          const folder = m.subfolder ? `${m.outDir.replace(/[\\/]+$/, '')}${RG.sep()}${d.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 120) || 'Playlist'}` : m.outDir;
          const pad = String(d.entries.length).length < 3 ? 2 : 3;
          const langs = (s.subs.langs || []).flatMap((l) => (s.subs.auto ? [l, `${l}-orig`] : [l]));
          const subs = m.subs && langs.length ? { langs, auto: s.subs.auto, save: s.subs.save || !s.subs.embed, embed: m.mode !== 'audio' && s.subs.embed } : null;
          const specs = d.entries.filter((e) => m.picked.has(e.index)).map((e) => ({
            url: e.url, videoId: e.id, title: e.title, channel: e.channel || d.channel, site: d.site,
            thumbnail: e.thumbnail, duration: e.duration, mode: m.mode, res: m.res, audioFormat: m.audioFormat, subs,
            outDir: folder, playlistTitle: d.title,
            template: m.numbered ? `${String(e.index).padStart(pad, '0')} - ${s.template || '%(title)s.%(ext)s'}` : undefined,
          }));
          await api.addJobs(specs);
          RG.modal.close();
          RG.go('download');
          RG.toast(`Queued ${specs.length} videos`);
        });
      },
    });
  }
}());
