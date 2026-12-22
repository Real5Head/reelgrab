/* global api, icon, RG */
// Convert page: file list on the left, inspector on the right. The inspector edits every selected file.
(function () {
  const { $, $$, esc, S } = RG;
  const P = RG.pages.convert = {};
  const sel = new Set(); // selected item ids
  let anchor = null; // for shift-click ranges

  const KIND_ICON = { video: 'video', audio: 'music', image: 'image' };
  const GROUPS = [['video', 'Video'], ['animated', 'Animated'], ['audio', 'Audio'], ['image', 'Image']];
  const CRF = { h264: { def: 18, max: 51 }, hevc: { def: 22, max: 51 }, av1: { def: 30, max: 63 }, vp9: { def: 32, max: 63 } };
  const preset = (id) => S.presets.find((p) => p.id === id) || S.presets[0];
  const presetsFor = (kind) => (kind === 'image' ? S.presets.filter((p) => p.group === 'image') : kind === 'audio' ? S.presets.filter((p) => p.group === 'audio') : S.presets.filter((p) => p.group !== 'image'));
  const fits = (kind, p) => presetsFor(kind).some((x) => x.id === p.id);
  const userPresets = () => S.settings.userPresets || [];
  const RESIZE = [[0, 'Original'], [2160, '2160p · 4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']];
  const FPS = [[0, 'Original'], [24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60'], [15, '15'], [12, '12']];
  const ASPECT = [['', 'Off'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['4:3', '4:3']];
  const TARGETS = [8, 10, 20, 25, 50, 100];
  const AKBPS = [[0, 'Auto'], [96, '96 kbps'], [128, '128 kbps'], [160, '160 kbps'], [192, '192 kbps'], [256, '256 kbps'], [320, '320 kbps']];
  const CODEC_NAMES = { h264: 'H.264', hevc: 'HEVC', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', prores: 'ProRes', dnxhd: 'DNxHR', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', alac: 'ALAC', ac3: 'AC-3', eac3: 'E-AC-3', gif: 'GIF' };
  const codecName = (c) => CODEC_NAMES[c] || (/^pcm_/.test(c) ? `PCM ${c.replace(/^pcm_[su]?(\d+).*/, '$1')}-bit` : String(c).toUpperCase());

  P.addPaths = async (paths) => {
    if (!RG.ensureEngine()) return;
    if (S.view !== 'convert') RG.go('convert');
    const ids = await api.convertAdd(paths);
    if (!ids.length) { RG.toast('Nothing to convert there', 'err'); return; }
    sel.clear(); ids.forEach((id) => sel.add(id)); anchor = ids[0];
    renderAll();
  };

  const editable = (it) => it && it.opts && ['ready', 'error', 'canceled', 'done'].includes(it.status);
  const selected = () => S.converts.filter((i) => sel.has(i.id) && i.opts);

  // ---------- page ----------
  P.render = (head, page) => {
    const items = S.converts;
    for (const id of [...sel]) if (!items.some((i) => i.id === id)) sel.delete(id);
    if (!sel.size && items.length) { const first = items.find((i) => i.opts); if (first) sel.add(first.id); }
    head.innerHTML = '';
    if (!items.length) {
      page.innerHTML = `<div class="drop-big" id="dropBig"><div>
        <div class="art">${icon('convert', 34)}</div>
        <h3>Drop files to convert</h3>
        <p>H.264, HEVC, ProRes, GIF, MP3 and more. Set the bitrate, resize, trim, crop or hit a file size. Uses your GPU when it can.</p>
        <button class="btn primary lg" id="pick">${icon('plus', 16)}Choose files</button>
        <div class="fmt-row">${['MP4', 'MOV', 'MKV', 'WebM', 'ProRes', 'DNxHR', 'GIF', 'MP3', 'WAV', 'FLAC', 'PNG', 'JPEG', 'WebP', 'HEIC'].map((f) => `<span class="chip line">${f}</span>`).join('')}</div>
      </div></div>`;
      $('#pick').addEventListener('click', pick);
      return;
    }
    page.innerHTML = `<div class="cv">
      <div class="cv-main">
        <div class="cv-rows" id="cRows">
          <div class="gsec"><h2>Files</h2><span class="c" id="cCount"></span><div class="grow"></div><button class="btn ghost sm" id="addFiles">${icon('plus', 13)}Add files</button></div>
          <div class="tgrid cgrid" id="cGrid">${items.map(row).join('')}</div>
        </div>
        <div class="dock" id="cFoot"></div>
      </div>
      <aside class="insp" id="insp"></aside>
    </div>`;
    $('#addFiles').addEventListener('click', pick);
    bindRows($('#cGrid'));
    renderFoot();
    renderInspector();
  };

  function renderAll() {
    if (S.view !== 'convert') return;
    const rows = $('#cRows');
    const y = rows ? rows.scrollTop : 0;
    const iy = $('#insp') ? $('#insp').scrollTop : 0;
    RG.render();
    if ($('#cRows')) $('#cRows').scrollTop = y;
    if ($('#insp')) $('#insp').scrollTop = iy;
  }

  async function pick() {
    const files = await api.convertPick();
    if (files.length) P.addPaths(files);
  }

  // ---------- list ----------
  function srcParts(it) {
    const i = it.info;
    if (!i) return [RG.fmtBytes(it.size)];
    const parts = [];
    if (i.width) parts.push(`${i.width}×${i.height}`);
    if (i.fps && i.kind === 'video') parts.push(`${Math.round(i.fps * 100) / 100} fps`);
    if (i.vcodec && i.kind !== 'image') parts.push(codecName(i.vcodec));
    else if (i.kind === 'audio' && i.acodec) parts.push(codecName(i.acodec));
    if (i.duration) parts.push(RG.fmtDur(i.duration));
    parts.push(RG.fmtBytes(it.size));
    return parts;
  }
  const srcLine = (it) => srcParts(it).map((p) => `<span class="tnum">${esc(p)}</span>`).join('<span class="dot"></span>');

  function rateLabel(o, p) {
    if (o.targetMB && p.target) return `≤ ${o.targetMB} MB`;
    if (!CRF[p.codec]) {
      if (p.audio && (p.codec === 'mp3' || p.codec === 'aac')) return `${o.audioKbps || (p.codec === 'mp3' ? 320 : 256)} kbps`;
      if (p.codec === 'pcm') return `${o.bitDepth || 24}-bit`;
      return '';
    }
    const r = o.rate || {};
    if (r.mode === 'bitrate' && r.mbps) return `${r.mbps} Mbps${r.cbr ? ' CBR' : ''}${r.twoPass ? ' · 2-pass' : ''}`;
    if (r.crf !== undefined && r.crf !== null && r.crf !== '') return `CRF ${r.crf}`;
    if (o.quality && o.quality !== 'high') return o.quality === 'balanced' ? 'Balanced' : 'Small';
    return `CRF ${CRF[p.codec].def + (Number(r.step) || 0)}`;
  }

  function outLine(it) {
    if (!it.opts) return '';
    const o = it.opts;
    const p = preset(o.preset);
    const bits = [p.name];
    const rl = rateLabel(o, p);
    if (rl) bits.push(rl);
    if (o.resize) bits.push(`${o.resize}p`);
    if (o.fps) bits.push(`${o.fps} fps`);
    if (o.cropAspect && !o.crop) bits.push(o.cropAspect);
    if (it.status === 'done' && it.outSize) {
      const pct = Math.round((1 - it.outSize / it.size) * 100);
      bits.push(RG.fmtBytes(it.outSize));
      return `<span class="to">${esc(bits.join(' · '))}</span>${pct > 0 ? `<span class="saving">−${pct}%</span>` : pct < 0 ? `<span class="growing">+${-pct}%</span>` : ''}`;
    }
    if (it.estimate) bits.push(`~${RG.fmtBytes(it.estimate)}`);
    return `<span class="to">${esc(bits.join(' · '))}</span>`;
  }

  function editChips(it) {
    const o = it.opts;
    if (!o) return '';
    const c = [];
    if (o.trim) c.push(`${icon('scissors', 11)}${RG.fmtTime(o.trim.start || 0)}–${RG.fmtTime(o.trim.end || it.info.duration)}`);
    if (o.crop) c.push(`${icon('crop', 11)}Cropped`);
    if (o.rotate) c.push(`${icon('rotateCw', 11)}${o.rotate}°`);
    if (o.flipH || o.flipV) c.push(`${icon('flipH', 11)}Flipped`);
    if (o.removeAudio) c.push(`${icon('music', 11)}No audio`);
    return c.map((x) => `<span class="chip acc sm">${x}</span>`).join('');
  }

  function overlayState(it) {
    if (it.status === 'probing') return { bar: 'indet', pct: 30, big: '', side: 'Reading file' };
    if (it.status === 'queued') return { bar: '', pct: 0, big: '', side: 'Waiting' };
    if (it.status === 'converting') {
      const pct = Math.round((it.progress || 0) * 100);
      return { bar: 'convert', pct, big: `${pct}<small>%</small>`, side: [esc(it.stage || 'Converting'), it.speed ? esc(it.speed) : '', it.eta ? RG.fmtEta(it.eta) : ''].filter(Boolean).slice(0, 2).join('<br>') };
    }
    return { bar: '', pct: 0, big: '', side: '' };
  }

  function statusLine(it) {
    if (it.status === 'error') return `<div class="m"><span class="e" title="${esc(it.error)}">${esc(it.error)}</span></div>`;
    if (it.status === 'done') return `<div class="m"><span class="g">${icon('check', 11)}Done${it.tookSec != null ? ` in ${it.tookSec < 60 ? `${it.tookSec}s` : RG.fmtDur(it.tookSec)}` : ''}</span><span class="sepd">·</span><span class="ell" title="${esc(it.output)}">${esc((it.output || '').split(/[\\/]/).pop())}</span></div>`;
    if (it.status === 'canceled') return '<div class="m">Canceled</div>';
    return '';
  }

  function rowActions(it) {
    const b = (act, ic, title) => `<button class="ob sm" data-act="${act}" title="${title}">${icon(ic, 13)}</button>`;
    switch (it.status) {
      case 'ready': return b('start', 'play', 'Convert this file') + b('remove', 'x', 'Remove');
      case 'queued': case 'converting': return b('cancel', 'x', 'Cancel');
      case 'done': return b('open', 'play', 'Open') + b('reveal', 'folder', 'Show in folder') + b('remove', 'x', 'Remove');
      case 'error': case 'canceled': return (it.opts ? b('start', 'refresh', 'Try again') : '') + b('remove', 'x', 'Remove');
      default: return b('remove', 'x', 'Remove');
    }
  }

  function row(it) {
    const kind = it.info?.kind || 'video';
    const i = it.info || {};
    const ov = overlayState(it);
    const chips = [
      i.width ? `<span class="chip">${i.width}×${i.height}</span>` : '',
      i.vcodec && kind !== 'image' ? `<span class="chip">${esc(codecName(i.vcodec))}</span>` : kind === 'audio' && i.acodec ? `<span class="chip">${esc(codecName(i.acodec))}</span>` : '',
    ].join('');
    const ed = editChips(it);
    return `<div class="tile ctile ${sel.has(it.id) ? 'pk' : ''}" data-id="${it.id}" data-status="${it.status}">
      <div class="img ${it.thumb ? '' : `noth k-${kind}`}" style="background-image:${RG.cssUrl(RG.media(it.thumb))}">
        ${it.thumb ? '' : `<div class="ph">${icon(KIND_ICON[kind], 26)}</div>`}
        <div class="tl">${chips}</div>
        ${i.duration ? `<span class="dur">${RG.fmtDur(i.duration)}</span>` : ''}
        <div class="bot"><span class="pct">${ov.big}</span><span class="spd">${ov.side}</span></div>
        ${ov.bar ? `<div class="pbar ${ov.bar}"><i style="width:${ov.pct}%"></i></div>` : ''}
        ${it.status === 'done' ? `<div class="okb">${icon('check', 15)}</div>` : ''}
        ${it.status === 'error' ? `<div class="errb">${icon('alert', 15)}</div>` : ''}
        <div class="acts">${rowActions(it)}</div>
      </div>
      <h3 title="${esc(it.path)}">${esc(it.name)}</h3>
      ${it.opts ? `<div class="to">${icon('arrowRight', 12)}${outLine(it)}</div>` : ''}
      ${ed ? `<div class="edits">${ed}</div>` : ''}
      ${statusLine(it)}
    </div>`;
  }

  function bindRows(list) {
    list.addEventListener('click', async (e) => {
      const r = e.target.closest('.tile');
      if (!r) return;
      const id = r.dataset.id;
      const it = S.converts.find((x) => x.id === id);
      const btn = e.target.closest('[data-act]');
      if (btn) {
        const act = btn.dataset.act;
        if (act === 'start') { api.convertStart([id]); return; }
        if (['open', 'reveal'].includes(act) && it.output && !(await api.fileExists(it.output))) { RG.toast('File was moved or deleted', 'err'); return; }
        if (act === 'remove') sel.delete(id);
        api.convertAction(id, act);
        return;
      }
      // Selection: click = only this, Ctrl = toggle, Shift = range.
      const ids = S.converts.map((x) => x.id);
      if (e.shiftKey && anchor && ids.includes(anchor)) {
        const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
        if (!e.ctrlKey) sel.clear();
        ids.slice(a, b + 1).forEach((x) => sel.add(x));
      } else if (e.ctrlKey || e.metaKey) {
        if (sel.has(id)) sel.delete(id); else sel.add(id);
        anchor = id;
      } else { sel.clear(); sel.add(id); anchor = id; }
      $$('.tile', list).forEach((el) => el.classList.toggle('pk', sel.has(el.dataset.id)));
      renderInspector();
      renderFoot();
    });
    list.addEventListener('dblclick', (e) => {
      const r = e.target.closest('.tile');
      const it = r && S.converts.find((x) => x.id === r.dataset.id);
      if (it && it.info && it.info.kind !== 'audio' && editable(it)) RG.editor.open(it);
    });
  }

  function renderFoot() {
    const el = $('#cFoot');
    if (!el) return;
    const s = S.settings;
    const items = S.converts;
    const ready = items.filter((i) => ['ready', 'error', 'canceled'].includes(i.status) && i.opts).length;
    const busy = items.filter((i) => ['queued', 'converting'].includes(i.status)).length;
    const finished = items.filter((i) => ['done', 'canceled'].includes(i.status)).length;
    const est = items.filter((i) => i.status !== 'done').reduce((a, i) => a + (i.estimate || 0), 0);
    if ($('#cCount')) $('#cCount').textContent = `${items.length} file${items.length > 1 ? 's' : ''}${sel.size > 1 ? ` · ${sel.size} selected` : ''}`;
    el.innerHTML = `
      <span class="s"><b>${items.length}</b> file${items.length > 1 ? 's' : ''}${est ? ` · <b>~${RG.fmtBytes(est)}</b>` : ''}</span>
      <span class="vsep"></span>
      ${RG.sel('outMode', s.convertOutMode, [['source', 'Next to originals'], ['folder', 'In a folder…']], 'sm')}
      ${s.convertOutMode === 'folder' ? `<button class="btn ghost sm" id="outDir" title="${esc(s.convertOutDir)}">${icon('folder', 13)}${esc(RG.shortPath(s.convertOutDir || 'Choose…', 22))}</button>` : ''}
      ${finished ? `<button class="btn ghost sm" id="clearDone" title="Clear finished">${icon('trash', 13)}</button>` : ''}
      ${busy ? `<button class="btn sm" id="stopAll">${icon('x', 13)}Stop</button>` : ''}
      <button class="btn primary" id="startAll" ${ready ? '' : 'disabled'}>${icon('play', 12)}Convert${ready > 1 ? ` all ${ready}` : ''}</button>`;
    $('select[name=outMode]', el).addEventListener('change', async (e) => {
      let patch = { convertOutMode: e.target.value };
      if (e.target.value === 'folder' && !s.convertOutDir) {
        const f = await api.chooseFolder(s.outDir);
        patch = f ? { convertOutMode: 'folder', convertOutDir: f } : { convertOutMode: 'source' };
      }
      S.settings = await api.setSettings(patch);
      renderFoot();
    });
    $('#outDir', el)?.addEventListener('click', async () => { const f = await api.chooseFolder(s.convertOutDir || s.outDir); if (f) { S.settings = await api.setSettings({ convertOutDir: f }); renderFoot(); } });
    $('#clearDone', el)?.addEventListener('click', () => api.convertClear('done'));
    $('#stopAll', el)?.addEventListener('click', () => S.converts.filter((i) => ['queued', 'converting'].includes(i.status)).forEach((i) => api.convertAction(i.id, 'cancel')));
    $('#startAll', el).addEventListener('click', () => api.convertStart());
  }

  // ---------- inspector ----------
  const same = (list, f) => { const v = list.map(f); return v.every((x) => JSON.stringify(x) === JSON.stringify(v[0])) ? v[0] : undefined; };

  const QUICK = {
    video: [['h264', 'H.264', 'MP4'], ['hevc', 'HEVC', 'MP4'], ['prores', 'ProRes', 'MOV'], ['gif', 'GIF', 'loop'], ['mp3', 'MP3', 'audio']],
    audio: [['mp3', 'MP3', 'audio'], ['m4a', 'AAC', 'M4A'], ['wav', 'WAV', 'PCM'], ['flac', 'FLAC', 'lossless']],
    image: [['png', 'PNG', 'lossless'], ['jpg', 'JPEG', 'photo'], ['webp', 'WebP', 'small']],
  };
  let moreOpen = false;
  // Bitrate slider: log scale, 0.5 to 80 Mbps.
  const toMbps = (x) => Math.round(0.5 * 160 ** (x / 100) * 10) / 10;
  const toPos = (m) => Math.max(0, Math.min(100, (Math.log(m / 0.5) / Math.log(160)) * 100));

  function presetSelect(items) {
    const kinds = new Set(items.map((i) => i.info.kind));
    const cur = same(items, (i) => i.opts.preset);
    const usable = (p) => [...kinds].every((k) => fits(k, p));
    const ups = userPresets().filter((u) => usable(preset(u.base)));
    let h = `<div class="select full"><select name="preset">${cur === undefined ? '<option value="" selected>Mixed formats</option>' : ''}`;
    if (ups.length) h += `<optgroup label="My presets">${ups.map((u) => `<option value="u:${esc(u.id)}">${esc(u.name)}</option>`).join('')}</optgroup>`;
    for (const [g, label] of GROUPS) {
      const list = S.presets.filter((p) => p.group === g && usable(p));
      if (list.length) h += `<optgroup label="${label}">${list.map((p) => `<option value="${p.id}" ${p.id === cur ? 'selected' : ''}>${esc(p.name)}  (.${p.ext})</option>`).join('')}</optgroup>`;
    }
    return `${h}</select>${icon('chevron', 14)}</div>`;
  }

  function formatSection(items) {
    const kinds = [...new Set(items.map((i) => i.info.kind))];
    const cur = same(items, (i) => i.opts.preset);
    const quick = kinds.length === 1 ? (QUICK[kinds[0]] || []) : [];
    const usable = (id) => kinds.every((k) => fits(k, preset(id)));
    const q = quick.filter(([id]) => usable(id));
    const inQuick = q.some(([id]) => id === cur);
    const total = S.presets.filter((p) => kinds.every((k) => fits(k, p))).length;
    const showSelect = moreOpen || !q.length || (cur && !inQuick);
    const ups = userPresets().filter((u) => usable(u.base));
    return `<section><h6>Format</h6>
      ${q.length ? `<div class="fmts">${q.map(([id, n, sub]) => `<button class="fmt ${id === cur ? 'on' : ''}" data-fmt="${id}"><b>${n}</b><small>${sub}</small></button>`).join('')}
        <button class="fmt ${!inQuick && cur ? 'on' : ''} ${moreOpen ? 'open' : ''}" data-fmt="more"><b>${!inQuick && cur ? esc(preset(cur).name.replace(/ \(.*\)$/, '')) : 'More'}</b><small>${total} formats</small></button></div>` : ''}
      ${showSelect ? presetSelect(items) : ''}
      ${ups.length ? `<div class="ups"><span>${icon('star', 12)}</span>${ups.map((u) => `<button class="chip-btn" data-up="u:${esc(u.id)}" title="Apply your preset">${esc(u.name)}</button>`).join('')}</div>` : ''}
    </section>`;
  }

  function rateSection(items, p) {
    if (CRF[p.codec]) {
      const crfMeta = CRF[p.codec];
      const r = same(items, (i) => i.opts.rate) || {};
      const size = same(items, (i) => i.opts.targetMB);
      const mode = size ? 'size' : r.mode === 'bitrate' ? 'bitrate' : 'crf';
      const crf = r.crf !== undefined && r.crf !== null && r.crf !== '' ? Number(r.crf) : crfMeta.def + (Number(r.step) || 0);
      let body = '';
      if (mode === 'crf') {
        body = `<div class="vrow"><span>Constant quality</span><input class="vin" name="crfNum" value="${crf}"/><em>CRF</em></div>
          <input type="range" name="crf" min="0" max="${crfMeta.max}" step="1" value="${crf}" style="--p:${(crf / crfMeta.max) * 100}%"/>
          <div class="scale"><span>best</span><span>${crfMeta.def} ≈ original</span><span>smallest</span></div>`;
      } else if (mode === 'bitrate') {
        const m = Number(r.mbps) || 10;
        body = `<div class="vrow"><span>Video bitrate</span><input class="vin" name="mbps" value="${r.mbps || ''}" placeholder="10"/><em>Mbps</em></div>
          <input type="range" name="mbpsR" min="0" max="100" step="0.5" value="${toPos(m)}" style="--p:${toPos(m)}%"/>
          <div class="scale"><span>0.5</span><span>4</span><span>20</span><span>80</span></div>
          <div class="checks inl">${RG.chk('twoPass', !!r.twoPass, '2-pass')}${RG.chk('cbr', !!r.cbr, 'Constant (CBR)')}</div>
          ${r.cbr ? '' : `<div class="kv"><label>Peak</label><div class="unit"><input class="text num" name="maxMbps" value="${r.maxMbps || ''}" placeholder="${Math.round(m * 1.5 * 10) / 10} (auto)"/><span>Mbps</span></div></div>`}`;
      } else {
        const custom = size && !TARGETS.includes(size) ? size : '';
        body = `<div class="chips-row">${TARGETS.map((t) => `<button class="chip-btn ${size === t ? 'on' : ''}" data-target="${t}">${t} MB</button>`).join('')}</div>
          <div class="kv"><label>Custom</label><div class="unit"><input class="text num" name="target" value="${custom}" placeholder="e.g. 15"/><span>MB</span></div></div>`;
      }
      return `<section><h6>Video quality</h6>
        ${RG.seg('rateMode', mode, [['crf', 'Quality'], ['bitrate', 'Bitrate'], ['size', 'File size']])}
        <div class="sect-body">${body}</div></section>`;
    }
    if (p.codec === 'prores' || p.codec === 'dnxhr') {
      return `<section><h6>Video quality</h6><div class="hint">Fixed by ${esc(p.name)}, an editing codec with a set data rate.</div></section>`;
    }
    if ((p.image && p.codec !== 'png') || p.id === 'webp_anim') {
      const q = same(items, (i) => i.opts.imgQuality) || (p.codec === 'mjpeg' ? 90 : 80);
      return `<section><h6>Quality</h6><div class="vrow"><span>Image quality</span><input class="vin" name="imgQualityNum" value="${q}"/><em>/ 100</em></div><input type="range" name="imgQuality" min="1" max="100" value="${q}" style="--p:${q}%"/></section>`;
    }
    return '';
  }

  // Picture and audio controls share one two-column grid.
  function detailsSection(items, p) {
    const cells = [];
    const picture = p.filters && !items.some((i) => i.info.kind === 'audio');
    if (picture) {
      const isVideo = items.every((i) => i.info.kind === 'video') && !p.image;
      const r = same(items, (i) => i.opts.resize);
      const f = same(items, (i) => i.opts.fps);
      const a = same(items, (i) => i.opts.cropAspect || '');
      cells.push(`<div class="cell"><label>Size</label>${RG.sel('resize', r === undefined ? '' : r, [...(r === undefined ? [['', 'Mixed']] : []), ...RESIZE], 'sm')}</div>`);
      if (isVideo) cells.push(`<div class="cell"><label>Frame rate</label>${RG.sel('fps', f === undefined ? '' : f, [...(f === undefined ? [['', 'Mixed']] : []), ...FPS.map(([v, l]) => [v, v ? `${l} fps` : l])], 'sm')}</div>`);
      cells.push(`<div class="cell"><label>Crop to</label>${RG.sel('cropAspect', a === undefined ? '' : a, ASPECT, 'sm')}</div>`);
    }
    let removeAudio = '';
    const anyAudio = items.some((i) => i.info.hasAudio);
    if (p.audio) {
      if (p.codec === 'mp3' || p.codec === 'aac') {
        const k = same(items, (i) => i.opts.audioKbps) || 0;
        cells.push(`<div class="cell"><label>Audio bitrate</label>${RG.sel('audioKbps', k || (p.codec === 'mp3' ? 320 : 256), AKBPS.slice(1), 'sm')}</div>`);
      } else if (p.codec === 'pcm') {
        const d = same(items, (i) => i.opts.bitDepth) || 24;
        cells.push(`<div class="cell"><label>Bit depth</label>${RG.sel('bitDepth', d, [[16, '16-bit'], [24, '24-bit']], 'sm')}</div>`);
      }
    } else if (anyAudio && !p.noAudio && !p.image && p.codec !== 'copy') {
      const k = same(items, (i) => i.opts.audioKbps);
      if (p.codec !== 'prores' && p.codec !== 'dnxhr') cells.push(`<div class="cell"><label>Audio</label>${RG.sel('audioKbps', k === undefined ? 0 : k, AKBPS, 'sm')}</div>`);
      removeAudio = `<div class="checks">${RG.chk('removeAudio', !!same(items, (i) => i.opts.removeAudio), 'Remove audio track')}</div>`;
    }
    if (!cells.length && !removeAudio) return '';
    return `<section><h6>${picture ? 'Picture & sound' : 'Sound'}</h6><div class="cells">${cells.join('')}</div>${removeAudio}</section>`;
  }

  function renderInspector() {
    const el = $('#insp');
    if (!el) return;
    const items = selected();
    if (!items.length) {
      el.innerHTML = `<div class="insp-empty">${icon('sliders', 22)}<p>Select a file to set its format and quality. Ctrl or Shift selects several.</p></div>`;
      return;
    }
    const busy = items.some((i) => ['converting', 'queued', 'probing'].includes(i.status));
    const curPreset = same(items, (i) => i.opts.preset);
    const p = preset(curPreset || items[0].opts.preset);
    const one = items.length === 1 ? items[0] : null;
    const kind = one ? one.info.kind : '';
    const editable2 = one && kind !== 'audio' && p.filters;
    el.innerHTML = `
      <div class="insp-head">
        <div class="ith ${one && one.thumb ? '' : `noth k-${kind || 'video'}`}" style="background-image:${one ? RG.cssUrl(RG.media(one.thumb)) : 'none'}">${one && !one.thumb ? icon(KIND_ICON[kind] || 'video', 15) : ''}${one ? '' : `<b>${items.length}</b>`}</div>
        <div><b title="${one ? esc(one.path) : ''}">${one ? esc(one.name) : `${items.length} files selected`}</b><small>${one ? esc(srcParts(one).join(' · ')) : 'changes apply to all of them'}</small></div>
      </div>
      ${busy ? '<div class="hint pad">Converting now. Changes apply to the next run.</div>' : ''}
      ${formatSection(items)}
      ${curPreset ? rateSection(items, p) + detailsSection(items, p) : ''}
      <div class="insp-foot">
        ${editable2 ? `<button class="btn" id="openEditor">${icon('crop', 14)}${kind === 'video' ? 'Trim & crop' : 'Crop & rotate'}</button>` : ''}
        ${curPreset ? `<button class="btn" id="savePreset">${icon('star', 14)}Save preset</button>` : ''}
      </div>`;
    bindInspector(el, items, p);
  }

  function bindInspector(el, items, p) {
    const ids = items.map((i) => i.id);
    const apply = (patch) => api.convertOptions(ids, patch);
    const rate = () => ({ ...(same(items, (i) => i.opts.rate) || {}) });
    const usePreset = async (v) => {
      if (!v) return;
      if (v.startsWith('u:')) {
        const patch = await api.presetResolve(v);
        if (patch) { await apply({ ...patch, targetMB: patch.targetMB || 0 }); RG.toast(`Preset applied to ${ids.length} file${ids.length > 1 ? 's' : ''}`); }
        return;
      }
      apply({ preset: v });
    };
    $('select[name=preset]', el)?.addEventListener('change', (e) => { moreOpen = false; usePreset(e.target.value); });
    $$('[data-fmt]', el).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.fmt === 'more') { moreOpen = !moreOpen; renderInspector(); return; }
      moreOpen = false;
      usePreset(b.dataset.fmt);
    }));
    $$('[data-up]', el).forEach((b) => b.addEventListener('click', () => usePreset(b.dataset.up)));
    const mR = $('input[name=mbpsR]', el); const mN = $('input[name=mbps]', el);
    if (mR) {
      mR.addEventListener('input', () => { mN.value = toMbps(Number(mR.value)); mR.style.setProperty('--p', `${mR.value}%`); });
      mR.addEventListener('change', () => apply({ rate: { ...rate(), mode: 'bitrate', mbps: toMbps(Number(mR.value)) } }));
    }
    RG.bindSeg(el, 'rateMode', (m) => {
      if (m === 'size') apply({ targetMB: same(items, (i) => i.opts.targetMB) || 25 });
      else if (m === 'bitrate') apply({ targetMB: 0, rate: { ...rate(), mode: 'bitrate', mbps: rate().mbps || suggestMbps(items[0], p) } });
      else apply({ targetMB: 0, rate: { ...rate(), mode: 'crf' } });
    });
    const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return n > 0 ? Math.round(n * 100) / 100 : 0; };
    const crfR = $('input[name=crf]', el); const crfN = $('input[name=crfNum]', el);
    if (crfR) {
      crfR.addEventListener('input', () => { crfN.value = crfR.value; crfR.style.setProperty('--p', `${(crfR.value / crfR.max) * 100}%`); });
      crfR.addEventListener('change', () => apply({ rate: { ...rate(), mode: 'crf', crf: Number(crfR.value) } }));
      crfN.addEventListener('change', () => { const n = Math.round(Number(crfN.value)); if (n >= 0) apply({ rate: { ...rate(), mode: 'crf', crf: n } }); });
    }
    $('input[name=mbps]', el)?.addEventListener('change', (e) => { const n = num(e.target.value); if (n) apply({ rate: { ...rate(), mode: 'bitrate', mbps: n } }); else RG.toast('Type a bitrate in Mbps, like 12 or 3.5', 'err'); });
    $('input[name=maxMbps]', el)?.addEventListener('change', (e) => apply({ rate: { ...rate(), mode: 'bitrate', maxMbps: num(e.target.value) } }));
    $('input[name=cbr]', el)?.addEventListener('change', (e) => apply({ rate: { ...rate(), mode: 'bitrate', cbr: e.target.checked } }));
    $('input[name=twoPass]', el)?.addEventListener('change', (e) => apply({ rate: { ...rate(), mode: 'bitrate', twoPass: e.target.checked } }));
    $$('[data-target]', el).forEach((b) => b.addEventListener('click', () => apply({ targetMB: Number(b.dataset.target) })));
    $('input[name=target]', el)?.addEventListener('change', (e) => { const n = num(e.target.value); if (n) apply({ targetMB: n }); });
    $('input[name=imgQualityNum]', el)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    const iqR = $('input[name=imgQuality]', el); const iqN = $('input[name=imgQualityNum]', el);
    if (iqR) {
      iqR.addEventListener('input', () => { iqN.value = iqR.value; iqR.style.setProperty('--p', `${iqR.value}%`); });
      iqR.addEventListener('change', () => apply({ imgQuality: Number(iqR.value) }));
      iqN.addEventListener('change', () => { const n = Math.round(Number(iqN.value)); if (n >= 1 && n <= 100) apply({ imgQuality: n }); });
    }
    for (const n of ['resize', 'fps', 'audioKbps', 'bitDepth']) {
      $(`select[name=${n}]`, el)?.addEventListener('change', (e) => { if (e.target.value !== '') apply({ [n]: Number(e.target.value) }); });
    }
    $('select[name=cropAspect]', el)?.addEventListener('change', (e) => apply({ cropAspect: e.target.value, ...(e.target.value ? { crop: null } : {}) }));
    $('input[name=removeAudio]', el)?.addEventListener('change', (e) => apply({ removeAudio: e.target.checked }));
    $('#openEditor', el)?.addEventListener('click', () => RG.editor.open(items[0]));
    $('#savePreset', el)?.addEventListener('click', () => savePresetDialog(items[0]));
    $$('input.text, input.vin', el).forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } }));
  }

  // A sensible starting bitrate from the picture size (about YouTube's upload recommendations).
  function suggestMbps(it, p) {
    const h = Math.min(it.info.width || 1920, it.info.height || 1080);
    const base = h >= 2160 ? 45 : h >= 1440 ? 24 : h >= 1080 ? 12 : h >= 720 ? 7.5 : 4;
    return p.codec === 'hevc' || p.codec === 'av1' ? Math.round(base * 0.6) : base;
  }

  function savePresetDialog(it) {
    const p = preset(it.opts.preset);
    RG.modal.show('savePreset', {
      width: '440px',
      html: `<div class="modal-head"><h3>${icon('plus', 16)}<span class="t">Save as preset</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
        <div style="padding:16px 24px 6px">
          <label class="fl">Name<input class="text full" name="pname" placeholder="e.g. Client 1080p H.264 20 Mbps" maxlength="60" value="${esc(`${p.name} · ${rateLabel(it.opts, p)}`.replace(/ · $/, ''))}"/></label>
          <div class="hint" style="margin-top:10px">Saves the format, quality or bitrate, size, frame rate, crop ratio and audio settings. Trim and manual crop stay per file.</div>
        </div>
        <div class="modal-foot"><div class="grow"></div><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="pSave">${icon('check', 14)}Save</button></div>`,
      bind: (root) => {
        const inp = $('input[name=pname]', root);
        inp.focus(); inp.select();
        const go = async () => {
          const name = inp.value.trim();
          if (!name) { inp.focus(); return; }
          S.settings = await api.presetSave({ name, base: it.opts.preset, opts: it.opts });
          RG.modal.close();
          RG.toast(`Saved "${name}"`);
          renderInspector();
        };
        $('#pSave', root).addEventListener('click', go);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      },
    });
  }

  // ---------- live updates ----------
  P.patchItem = (it) => {
    const idx = S.converts.findIndex((x) => x.id === it.id);
    const prev = idx === -1 ? null : S.converts[idx];
    if (idx === -1) S.converts.push(it); else S.converts[idx] = it;
    RG.updateBadges();
    if (S.view !== 'convert') return;
    const el = document.querySelector(`.ctile[data-id="${it.id}"]`);
    if (!el) { renderAll(); return; }
    if (prev && prev.status === 'converting' && it.status === 'converting' && JSON.stringify(prev.opts) === JSON.stringify(it.opts)) {
      const ov = overlayState(it);
      const bar = el.querySelector('.pbar > i');
      if (bar) bar.style.width = `${ov.pct}%`;
      el.querySelector('.pct').innerHTML = ov.big;
      el.querySelector('.spd').innerHTML = ov.side;
      return;
    }
    const tmp = document.createElement('div');
    tmp.innerHTML = row(it);
    el.replaceWith(tmp.firstElementChild);
    renderFoot();
    // Don't rebuild the inspector under the cursor while a number field is being typed in.
    const active = document.activeElement;
    const typing = active && $('#insp') && $('#insp').contains(active) && active.tagName === 'INPUT' && active.type !== 'checkbox';
    if (sel.has(it.id) && !typing) renderInspector();
  };
}());
