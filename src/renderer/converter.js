/* global api, icon, RG */
(function () {
  const { $, $$, esc, S } = RG;
  const P = RG.pages.convert = {};
  let openId = null;

  const KIND_ICON = { video: 'video', audio: 'music', image: 'image' };
  const GROUPS = [['video', 'Video', 'video'], ['animated', 'Animated', 'gif'], ['audio', 'Audio', 'music'], ['image', 'Image', 'image']];
  const preset = (id) => S.presets.find((p) => p.id === id) || S.presets[0];
  const presetsFor = (kind) => (kind === 'image' ? S.presets.filter((p) => p.group === 'image') : kind === 'audio' ? S.presets.filter((p) => p.group === 'audio') : S.presets.filter((p) => p.group !== 'image'));
  const fits = (kind, p) => presetsFor(kind).some((x) => x.id === p.id);
  const RESIZE = [[0, 'Original size'], [2160, '2160p (4K)'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p'], [240, '240p']];
  const FPS = [[0, 'Original'], [24, '24 fps'], [25, '25 fps'], [30, '30 fps'], [50, '50 fps'], [60, '60 fps'], [15, '15 fps'], [12, '12 fps']];
  const TARGETS = [8, 10, 20, 25, 50, 100];

  P.addPaths = async (paths) => {
    if (!RG.ensureEngine()) return;
    if (S.view !== 'convert') RG.go('convert');
    const ids = await api.convertAdd(paths);
    if (!ids.length) RG.toast('Nothing to convert there', 'err');
  };

  P.render = (head, page) => {
    const items = S.converts;
    const ready = items.filter((i) => ['ready', 'error', 'canceled'].includes(i.status) && i.opts).length;
    const busy = items.filter((i) => ['queued', 'converting'].includes(i.status)).length;
    const finished = items.filter((i) => ['done', 'canceled'].includes(i.status)).length;
    head.innerHTML = `<h1>Convert</h1><span class="sub">Videos, audio and images</span><div class="grow"></div>
      ${items.length ? `<button class="btn" id="addFiles">${icon('plus', 16)}Add files</button>` : ''}`;
    if (!items.length) {
      page.innerHTML = `<div class="drop-big" id="dropBig"><div>
        <div class="empty" style="padding:0"><div class="art" style="margin-bottom:22px">${icon('convert', 40)}</div></div>
        <h3>Drop files to convert</h3>
        <p>H.264, HEVC, ProRes, GIF, MP3 and more. Trim, crop, resize or shrink to a target size, with GPU encoding when your PC has it.</p>
        <button class="btn primary lg" id="pick">${icon('plus', 17)}Choose files</button>
        <div class="fmt-row">${['MP4', 'MOV', 'MKV', 'WebM', 'ProRes', 'DNxHR', 'GIF', 'MP3', 'WAV', 'FLAC', 'PNG', 'JPEG', 'WebP', 'HEIC'].map((f) => `<span class="chip line">${f}</span>`).join('')}</div>
      </div></div>`;
      $('#pick').addEventListener('click', pick);
      return;
    }
    const s = S.settings;
    const kinds = new Set(items.map((i) => i.info?.kind).filter(Boolean));
    const firstPreset = preset(items.find((i) => i.opts)?.opts.preset || s.convertPreset);
    page.innerHTML = `
      <div class="ctoolbar">
        <button class="preset-btn" id="allPreset" title="Choose a format for every file"><span class="pi">${icon('layers', 13)}</span>All files<small>${kinds.size > 1 ? 'mixed' : esc(firstPreset.name)}</small>${icon('chevron', 14)}</button>
        ${RG.sel('outMode', s.convertOutMode, [['source', 'Save next to originals'], ['folder', 'Save to a folder…']])}
        ${s.convertOutMode === 'folder' ? `<button class="btn ghost sm" id="outDir" title="${esc(s.convertOutDir)}">${icon('folder', 14)}${esc(RG.shortPath(s.convertOutDir || 'Choose…', 32))}</button>` : ''}
        <div class="grow"></div>
        ${finished ? `<button class="btn ghost sm" id="clearDone">${icon('trash', 14)}Clear finished</button>` : ''}
        ${busy ? `<button class="btn" id="stopAll">${icon('x', 15)}Stop</button>` : ''}
        <button class="btn primary" id="startAll" ${ready ? '' : 'disabled'}>${icon('play', 13)}Convert ${ready > 1 ? `all ${ready}` : ''}</button>
      </div>
      <div class="scroll" id="cList">${items.map(card).join('')}</div>`;
    $('#addFiles')?.addEventListener('click', pick);
    $('#allPreset').addEventListener('click', () => openPresetBrowser(null));
    $('select[name=outMode]').addEventListener('change', async (e) => {
      let patch = { convertOutMode: e.target.value };
      if (e.target.value === 'folder' && !s.convertOutDir) {
        const f = await api.chooseFolder(s.outDir);
        patch = f ? { convertOutMode: 'folder', convertOutDir: f } : { convertOutMode: 'source' };
      }
      S.settings = await api.setSettings(patch);
      RG.render();
    });
    $('#outDir')?.addEventListener('click', async () => { const f = await api.chooseFolder(s.convertOutDir || s.outDir); if (f) { S.settings = await api.setSettings({ convertOutDir: f }); RG.render(); } });
    $('#clearDone')?.addEventListener('click', () => api.convertClear('done'));
    $('#stopAll')?.addEventListener('click', () => S.converts.filter((i) => ['queued', 'converting'].includes(i.status)).forEach((i) => api.convertAction(i.id, 'cancel')));
    $('#startAll').addEventListener('click', () => { openId = null; api.convertStart(); });
    bindList($('#cList'));
  };

  async function pick() {
    const files = await api.convertPick();
    if (files.length) P.addPaths(files);
  }

  const CODEC_NAMES = { h264: 'H.264', hevc: 'HEVC', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', prores: 'ProRes', dnxhd: 'DNxHR', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', alac: 'ALAC', ac3: 'AC-3', eac3: 'E-AC-3', gif: 'GIF' };
  const codecName = (c) => CODEC_NAMES[c] || (/^pcm_/.test(c) ? `PCM ${c.replace(/^pcm_[su]?(\d+).*/, '$1')}-bit` : String(c).toUpperCase());

  // ---------- cards ----------
  function srcLine(it) {
    const i = it.info;
    if (!i) return `<span>${esc(RG.fmtBytes(it.size))}</span>`;
    const parts = [];
    if (i.width) parts.push(`${i.width}×${i.height}`);
    if (i.fps && i.kind === 'video') parts.push(`${Math.round(i.fps * 100) / 100} fps`);
    if (i.vcodec && i.kind !== 'image') parts.push(codecName(i.vcodec));
    else if (i.kind === 'audio' && i.acodec) parts.push(codecName(i.acodec));
    if (i.duration) parts.push(RG.fmtDur(i.duration));
    parts.push(RG.fmtBytes(it.size));
    return parts.map((p) => `<span class="tnum">${esc(p)}</span>`).join('<span class="dot"></span>');
  }

  function outLine(it) {
    if (!it.opts) return '';
    const p = preset(it.opts.preset);
    const bits = [p.name];
    if (it.opts.resize) bits.push(`${it.opts.resize}p`);
    if (it.opts.fps) bits.push(`${it.opts.fps} fps`);
    if (p.quality && !it.opts.targetMB) bits.push({ high: 'High', balanced: 'Balanced', small: 'Small' }[it.opts.quality]);
    if (it.status === 'done' && it.outSize) {
      const pct = Math.round((1 - it.outSize / it.size) * 100);
      bits.push(RG.fmtBytes(it.outSize));
      return `<span class="to">${esc(bits.join(' · '))}</span>${pct > 0 ? `<span class="saving">−${pct}%</span>` : pct < 0 ? `<span class="growing">+${-pct}%</span>` : ''}`;
    }
    if (it.estimate) bits.push(`~${RG.fmtBytes(it.estimate)}`);
    return `<span class="to">${esc(bits.join(' · '))}</span>`;
  }

  function edits(it) {
    const o = it.opts;
    if (!o) return '';
    const c = [];
    if (o.trim) c.push(`${icon('scissors', 12)}${RG.fmtTime(o.trim.start || 0)} – ${RG.fmtTime(o.trim.end || it.info.duration)}`);
    if (o.crop) {
      const w = Math.round(o.crop.w * it.info.width); const h = Math.round(o.crop.h * it.info.height);
      c.push(`${icon('crop', 12)}${w}×${h}`);
    }
    if (o.rotate) c.push(`${icon('rotateCw', 12)}${o.rotate}°`);
    if (o.flipH) c.push(`${icon('flipH', 12)}Flipped`);
    if (o.flipV) c.push(`${icon('flipV', 12)}Flipped`);
    if (o.targetMB) c.push(`${icon('gauge', 12)}Under ${o.targetMB} MB`);
    if (o.removeAudio) c.push(`${icon('music', 12)}No audio`);
    return c.length ? `<div class="edits">${c.map((x) => `<span class="chip acc">${x}</span>`).join('')}</div>` : '';
  }

  function statusBlock(it) {
    if (it.status === 'probing') return `<div class="bar indet"><i></i></div><div class="status"><span>Reading file…</span></div>`;
    if (it.status === 'queued') return `<div class="bar paused"><i style="width:0"></i></div><div class="status"><span>Waiting</span></div>`;
    if (it.status === 'converting') {
      const pct = Math.round((it.progress || 0) * 100);
      return `<div class="bar convert"><i style="width:${pct}%"></i></div><div class="status"><b class="tnum">${pct}%</b><span>${esc(it.stage || 'Converting')}</span>${it.speed ? `<span class="tnum">${esc(it.speed)}</span>` : ''}${it.eta ? `<span class="tnum">${RG.fmtEta(it.eta)}</span>` : ''}</div>`;
    }
    if (it.status === 'done') return `<div class="status"><span class="okc">${icon('check', 14)}Done${it.tookSec != null ? ` in ${it.tookSec < 60 ? `${it.tookSec}s` : RG.fmtDur(it.tookSec)}` : ''}</span><span style="overflow:hidden;text-overflow:ellipsis" title="${esc(it.output)}">${esc((it.output || '').split(/[\\/]/).pop())}</span></div>`;
    if (it.status === 'error') return `<div class="status"><span class="e">${esc(it.error)}</span></div>`;
    if (it.status === 'canceled') return '<div class="status"><span>Canceled</span></div>';
    return '';
  }

  function actions(it) {
    const b = (act, ic, title, hl) => `<button class="ibtn ${hl ? 'hl' : ''}" data-act="${act}" title="${title}">${icon(ic, ic === 'play' ? 14 : 17)}</button>`;
    const editable = it.info && it.info.kind !== 'audio' && preset(it.opts?.preset).filters !== false;
    switch (it.status) {
      case 'ready': return (editable ? b('edit', 'crop', 'Trim & crop') : (it.info && it.info.kind === 'audio' ? '' : '')) + b('opts', 'sliders', 'Options') + b('start', 'play', 'Convert this file', true) + b('remove', 'x', 'Remove');
      case 'queued': case 'converting': return b('cancel', 'x', 'Cancel');
      case 'done': return b('open', 'play', 'Open', true) + b('reveal', 'folder', 'Show in folder') + b('opts', 'sliders', 'Convert again with other settings') + b('remove', 'x', 'Remove');
      case 'error': case 'canceled': return (it.opts ? b('opts', 'sliders', 'Options') + b('start', 'refresh', 'Try again', true) : '') + b('remove', 'x', 'Remove');
      default: return b('remove', 'x', 'Remove');
    }
  }

  function card(it) {
    const kind = it.info?.kind || 'video';
    return `<div class="ccard ${openId === it.id ? 'open' : ''}" data-id="${it.id}" data-status="${it.status}">
      <div class="top">
        <div class="thumb" style="background-image:${RG.cssUrl(RG.media(it.thumb))}">${it.thumb ? '' : `<div class="ph">${icon(KIND_ICON[kind], 24)}</div>`}<span class="kind">${icon(KIND_ICON[kind], 12)}</span>${it.info?.duration ? `<span class="dur">${RG.fmtDur(it.info.duration)}</span>` : ''}</div>
        <div class="info">
          <div class="title" title="${esc(it.path)}">${esc(it.name)}</div>
          <div class="flow">${srcLine(it)}${it.opts ? `<span class="arrow">${icon('arrowRight', 14)}</span>${outLine(it)}` : ''}</div>
          ${edits(it)}
          ${statusBlock(it)}
        </div>
        <div class="actions">${actions(it)}</div>
      </div>
      ${openId === it.id && it.opts ? optsPanel(it) : ''}
    </div>`;
  }

  function optsPanel(it) {
    const o = it.opts;
    const p = preset(o.preset);
    const kind = it.info.kind;
    const groups = GROUPS.map(([g, label]) => {
      const list = presetsFor(kind).filter((x) => x.group === g);
      if (!list.length) return '';
      return `<div style="margin-bottom:8px"><div class="label" style="margin:0 0 6px;font-size:10.5px">${label}</div><div class="preset-chips">${list.map((x) => `<button class="pchip ${x.id === o.preset ? 'on' : ''}" data-preset="${x.id}" title="${esc(x.desc)}">${esc(x.name)}</button>`).join('')}</div></div>`;
    }).join('');
    const showResize = p.filters && kind !== 'audio';
    const showFps = p.filters && !p.image && kind === 'video';
    return `<div class="copts">
      <div class="copt full"><div class="label">${icon('layers', 13)}Format</div>${groups}<div style="color:var(--faint);font-size:12.5px;font-weight:550">${esc(p.desc)}</div></div>
      ${p.quality ? `<div class="copt"><div class="label">${icon('sparkle', 13)}Quality</div>${RG.seg('q', o.targetMB && p.target ? '' : o.quality, [['high', 'High'], ['balanced', 'Balanced'], ['small', 'Small file']])}</div>` : ''}
      ${showResize ? `<div class="copt"><div class="label">${icon('scale', 13)}Resize</div><div class="row2">${RG.sel('resize', o.resize, RESIZE.filter(([v]) => !v || v <= Math.max(it.info.width, it.info.height) * 2))}</div></div>` : ''}
      ${p.target ? `<div class="copt"><div class="label">${icon('gauge', 13)}Target size</div>
        <div class="row2 target">
          <button class="chip chip-btn ${!o.targetMB ? 'on' : ''}" data-target="0">Off</button>
          ${TARGETS.map((t) => `<button class="chip chip-btn ${o.targetMB === t ? 'on' : ''}" data-target="${t}">${t} MB</button>`).join('')}
        </div>
        <div class="row2 target" style="margin-top:8px">
          <div class="custom-mb ${o.targetMB && !TARGETS.includes(o.targetMB) ? 'on' : ''}"><input class="tnum" name="target" inputmode="decimal" placeholder="Custom" value="${o.targetMB && !TARGETS.includes(o.targetMB) ? o.targetMB : ''}"/><span>MB</span></div>
          <span style="color:var(--faint);font-size:12px;font-weight:550">Type any size, press Enter</span>
        </div></div>` : ''}
      ${showFps ? `<div class="copt"><div class="label">${icon('film', 13)}Frame rate</div>${RG.sel('fps', o.fps, FPS)}</div>` : ''}
      ${kind === 'video' && !p.noAudio && !p.audio && it.info.hasAudio ? `<div class="copt"><div class="label">${icon('music', 13)}Audio</div>${RG.chk('removeAudio', o.removeAudio, 'Remove audio track')}</div>` : ''}
      <div class="copt full" style="display:flex;gap:8px;align-items:center;border-top:1px solid var(--line);padding-top:14px">
        ${showResize ? `<button class="btn sm" data-act="edit">${icon('crop', 14)}Trim & crop…</button>` : ''}
        ${S.converts.length > 1 ? `<button class="btn sm ghost" data-act="applyAll">${icon('layers', 14)}Use these settings for all files</button>` : ''}
        <div style="flex:1"></div>
        <button class="btn sm primary" data-act="start">${icon('play', 12)}Convert</button>
      </div>
    </div>`;
  }

  function bindList(list) {
    list.addEventListener('click', async (e) => {
      const cardEl = e.target.closest('.ccard');
      if (!cardEl) return;
      const id = cardEl.dataset.id;
      const it = S.converts.find((x) => x.id === id);
      const btn = e.target.closest('[data-act]');
      if (btn) {
        const act = btn.dataset.act;
        if (act === 'opts') { openId = openId === id ? null : id; if (it.status === 'done') await api.convertOptions(id, {}); renderList(); return; }
        if (act === 'edit') { RG.editor.open(it); return; }
        if (act === 'start') { openId = null; api.convertStart([id]); return; }
        if (act === 'applyAll') {
          const o = it.opts;
          const p = preset(o.preset);
          const targets = S.converts.filter((x) => x.opts && x.id !== id && ['ready', 'error', 'canceled', 'done'].includes(x.status));
          for (const x of targets) {
            const patch = { quality: o.quality, resize: o.resize, fps: o.fps, targetMB: o.targetMB, removeAudio: o.removeAudio };
            if (fits(x.info.kind, p)) patch.preset = o.preset;
            // eslint-disable-next-line no-await-in-loop
            await api.convertOptions(x.id, patch);
          }
          RG.toast(`Applied to ${targets.length} file${targets.length === 1 ? '' : 's'}`);
          return;
        }
        if (['open', 'reveal'].includes(act) && it.output && !(await api.fileExists(it.output))) { RG.toast('File was moved or deleted', 'err'); return; }
        if (act === 'remove' && openId === id) openId = null;
        api.convertAction(id, act);
        return;
      }
      if (e.target.closest('.copts')) return;
      if (e.target.closest('.top') && it.opts && ['ready', 'error', 'canceled'].includes(it.status)) { openId = openId === id ? null : id; renderList(); }
    });
    list.addEventListener('click', (e) => {
      const pc = e.target.closest('[data-preset]');
      const tg = e.target.closest('[data-target]');
      const segb = e.target.closest('#q button');
      const id = e.target.closest('.ccard')?.dataset.id;
      if (!id) return;
      if (pc) api.convertOptions(id, { preset: pc.dataset.preset });
      if (tg) api.convertOptions(id, { targetMB: Number(tg.dataset.target) });
      if (segb) api.convertOptions(id, { quality: segb.dataset.v, targetMB: 0 });
    });
    list.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.name === 'target') { e.preventDefault(); e.target.blur(); }
    });
    list.addEventListener('change', (e) => {
      const id = e.target.closest('.ccard')?.dataset.id;
      if (!id) return;
      const n = e.target.name;
      if (n === 'resize' || n === 'fps') api.convertOptions(id, { [n]: Number(e.target.value) });
      if (n === 'removeAudio') api.convertOptions(id, { removeAudio: e.target.checked });
      if (n === 'target') applyTarget(id, e.target.value);
    });
  }

  function applyTarget(id, raw) {
    const v = parseFloat(String(raw).replace(',', '.'));
    if (String(raw).trim() && !(v > 0)) { RG.toast('Type a size in MB, like 15 or 7.5', 'err'); return; }
    api.convertOptions(id, { targetMB: v > 0 ? Math.round(v * 10) / 10 : 0 });
  }

  function renderList() {
    if (S.view !== 'convert') return;
    const list = $('#cList');
    if (!list) { RG.render(); return; }
    const y = list.scrollTop;
    RG.render();
    if ($('#cList')) $('#cList').scrollTop = y;
  }

  P.patchItem = (it) => {
    const idx = S.converts.findIndex((x) => x.id === it.id);
    const prev = idx === -1 ? null : S.converts[idx];
    if (idx === -1) S.converts.push(it); else S.converts[idx] = it;
    RG.updateBadges();
    if (S.view !== 'convert') return;
    const el = document.querySelector(`.ccard[data-id="${it.id}"]`);
    if (!el) { renderList(); return; }
    // Progress-only updates patch in place; anything else re-renders the list.
    if (prev && prev.status === 'converting' && it.status === 'converting' && JSON.stringify(prev.opts) === JSON.stringify(it.opts)) {
      const bar = el.querySelector('.bar > i');
      if (bar) bar.style.width = `${Math.round((it.progress || 0) * 100)}%`;
      const st = el.querySelector('.status');
      const tmp = document.createElement('div');
      tmp.innerHTML = statusBlock(it);
      if (st && tmp.querySelector('.status')) st.innerHTML = tmp.querySelector('.status').innerHTML;
      return;
    }
    renderList();
  };

  // ---------- preset browser (all files) ----------
  function openPresetBrowser() {
    const kinds = new Set(S.converts.map((i) => i.info?.kind).filter(Boolean));
    const current = S.converts.find((i) => i.opts)?.opts.preset;
    const html = `
      <div class="modal-head"><h3><span style="color:var(--accent);display:flex">${icon('layers', 18)}</span><span class="t">Format for all files</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
      <div style="padding:16px 24px 8px;overflow:auto">
        ${GROUPS.map(([g, label, ic]) => {
          const list = S.presets.filter((p) => p.group === g);
          const usable = [...kinds].some((k) => list.some((p) => fits(k, p)));
          return `<div class="pgrid-group"><div class="label" style="margin-top:4px">${icon(ic, 13)}${label}</div><div class="pgrid">${list.map((p) => `
            <button class="pcard ${p.id === current ? 'on' : ''} ${usable ? '' : 'off'}" data-p="${p.id}"><b>${esc(p.name)}<span class="ext">.${p.ext}</span></b><small>${esc(p.desc)}</small></button>`).join('')}</div></div>`;
        }).join('')}
      </div>
      <div class="modal-foot"><span style="color:var(--faint);font-weight:550;font-size:12.5px">Files that can't use a format keep their own (an MP3 can't become ProRes).</span><div class="grow"></div>${RG.chk('mkDefault', false, 'Make it the default')}<button class="btn ghost" data-close>Close</button></div>`;
    RG.modal.show('presets', {
      width: '820px',
      html,
      bind: (root) => {
        $$('.pcard', root).forEach((b) => b.addEventListener('click', async () => {
          const p = preset(b.dataset.p);
          const targets = S.converts.filter((x) => x.opts && fits(x.info.kind, p) && !['converting', 'queued'].includes(x.status));
          await api.convertOptions(targets.map((x) => x.id), { preset: p.id });
          if (root.querySelector('input[name=mkDefault]').checked) {
            const key = p.group === 'audio' ? 'convertAudioPreset' : p.group === 'image' ? 'convertImagePreset' : 'convertPreset';
            S.settings = await api.setSettings({ [key]: p.id });
          }
          RG.modal.close();
          RG.toast(`${p.name} for ${targets.length} file${targets.length === 1 ? '' : 's'}`);
        }));
      },
    });
  }
}());
