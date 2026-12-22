/* global api, icon, RG */
// Trim & crop editor for one converter item.
(function () {
  const { $, $$, esc, S } = RG;
  const E = RG.editor = {};
  const strips = new Map(); // item id -> [dataURL]
  const ASPECTS = [['free', 'Free'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['4:3', '4:3'], ['21:9', '21:9'], ['reset', 'Reset']];
  let ed = null;

  E.open = (item) => {
    const info = item.info;
    const o = item.opts;
    ed = {
      item,
      isImage: info.kind === 'image',
      dur: info.duration || 0,
      W: info.width, H: info.height,
      trim: { start: o.trim?.start || 0, end: o.trim?.end || info.duration || 0 },
      crop: o.crop ? { ...o.crop } : null,
      aspect: 'free',
      rotate: o.rotate || 0, flipH: !!o.flipH, flipV: !!o.flipV,
      t: o.trim?.start || 0,
      mode: info.kind === 'image' ? 'image' : 'probe',
      src: item.path, // switches to a proxy MP4 when the player can't decode the original
      prep: null,
      applyAll: false,
      frameReq: 0,
    };
    render();
  };

  function cropPx() {
    if (!ed.crop) return null;
    return { w: Math.round(ed.crop.w * outW()), h: Math.round(ed.crop.h * outH()) };
  }

  function render() {
    const it = ed.item;
    const multi = S.converts.filter((x) => x.opts && x.info && x.info.kind !== 'audio').length > 1;
    const cp = cropPx();
    RG.modal.show('editor', {
      cls: 'editor',
      sticky: true,
      html: `
      <div class="modal-head"><h3><span style="color:var(--accent);display:flex">${icon('crop', 18)}</span><span class="t">${esc(it.name)}</span></h3><button class="ibtn" data-close>${icon('x', 18)}</button></div>
      <div class="ed-body">
        <div class="ed-left">
          <div class="viewer" id="viewer">
            <div class="media-box" id="mbox">
              <div class="media-rot" id="mrot">${ed.isImage ? `<img class="frame" id="frm" src="${RG.media(it.path)}"/>` : `<video id="vid" preload="auto" muted playsinline src="${RG.media(ed.src)}"></video><img class="frame" id="frm" hidden/>`}</div>
              <div class="crop" id="crop" ${ed.crop ? '' : 'hidden'}>
                ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => `<span class="h ${h}" data-h="${h}"></span>`).join('')}
                <span class="dim" id="cropDim">${cp ? `${cp.w} × ${cp.h}` : ''}</span>
              </div>
            </div>
            <div class="vbadge" id="orientBadge" hidden></div>
            <div class="vbadge" id="prepBadge" style="left:auto;right:10px" ${ed.mode === 'proxy' ? '' : 'hidden'}><span class="spinner" style="width:12px;height:12px;border-width:2px;margin:0"></span><span id="prepText">Preparing preview${ed.prep ? ` ${Math.round(ed.prep * 100)}%` : '…'}</span></div>
          </div>
          ${ed.isImage ? '' : `
          <div class="transport">
            <button class="ibtn hl" id="play" title="Play / pause (Space)">${icon('play', 14)}</button>
            <div class="time" id="time"></div>
            <div style="flex:1"></div>
            <button class="btn sm" id="setIn" title="Set start here (I)">${icon('scissors', 13)}Start here <span class="kbd">I</span></button>
            <button class="btn sm" id="setOut" title="Set end here (O)">End here <span class="kbd">O</span></button>
          </div>
          <div class="timeline" id="tl">
            <div class="strip" id="strip"></div>
            <div class="dimL" id="dimL"></div><div class="dimR" id="dimR"></div>
            <div class="sel" id="sel"></div>
            <div class="hd in" id="hIn" data-hd="in"><i></i></div><div class="hd out" id="hOut" data-hd="out"><i></i></div>
            <div class="ph" id="ph"></div>
          </div>`}
        </div>
        <div class="ed-right">
          ${ed.isImage ? '' : `
          <div class="label">${icon('scissors', 13)}Trim</div>
          <div class="tin">
            <label>Start<input class="text" name="tStart" value="${RG.fmtTime(ed.trim.start)}"/></label>
            <label>End<input class="text" name="tEnd" value="${RG.fmtTime(ed.trim.end)}"/></label>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px;color:var(--muted);font-weight:600;font-size:12.5px">
            <span class="tnum" id="selLen">Length ${RG.fmtTime(ed.trim.end - ed.trim.start)}</span>
            <button class="btn ghost sm" id="trimReset">Reset</button>
          </div>`}
          <div class="label">${icon('crop', 13)}Crop</div>
          <div class="aspects">${ASPECTS.map(([k, l]) => `<button class="pchip ${ed.crop && ed.aspect === k ? 'on' : ''}" data-aspect="${k}">${l}</button>`).join('')}</div>
          <div style="color:var(--faint);font-size:12px;margin-top:8px;font-weight:550">${ed.crop ? 'Drag the box or its handles.' : 'Pick a ratio to start cropping.'}</div>
          <div class="label">${icon('rotateCw', 13)}Rotate & flip</div>
          <div class="btnrow">
            <button class="ibtn" data-rot="-90" title="Rotate left" style="background:var(--raise)">${icon('rotateCcw', 17)}</button>
            <button class="ibtn" data-rot="90" title="Rotate right" style="background:var(--raise)">${icon('rotateCw', 17)}</button>
            <button class="ibtn ${ed.flipH ? 'hl' : ''}" id="flipH" title="Mirror" style="${ed.flipH ? '' : 'background:var(--raise)'}">${icon('flipH', 17)}</button>
            <button class="ibtn ${ed.flipV ? 'hl' : ''}" id="flipV" title="Flip vertically" style="${ed.flipV ? '' : 'background:var(--raise)'}">${icon('flipV', 17)}</button>
          </div>
          ${multi ? `<div class="label">${icon('layers', 13)}Batch</div>${RG.chk('applyAll', ed.applyAll, 'Apply to all files in the list')}<div style="color:var(--faint);font-size:12px;margin-top:6px;font-weight:550">Crop uses the same position on every file. Trim is skipped where a file is too short.</div>` : ''}
        </div>
      </div>
      <div class="modal-foot">
        <span style="color:var(--faint);font-size:12.5px;font-weight:550">${ed.isImage ? '' : 'Space plays, I and O set start and end.'}</span>
        <div class="grow"></div>
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn primary" id="edSave">${icon('check', 15)}Save edits</button>
      </div>`,
      bind,
      onClose: () => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', layout); ed = null; },
    });
  }

  function bind(root) {
    document.removeEventListener('keydown', onKey);
    document.addEventListener('keydown', onKey);
    window.removeEventListener('resize', layout);
    window.addEventListener('resize', layout);
    const vid = $('#vid', root);
    const frm = $('#frm', root);
    if (ed.isImage) {
      frm.addEventListener('load', layout);
      frm.addEventListener('error', async () => { frm.src = await api.convertFrame(ed.item.path, 0, 1280) || ''; });
      layout();
    } else {
      if (ed.mode === 'frame' || ed.mode === 'proxy') useFrames();
      else {
        // The built-in player decodes H.264 / VP9 / AV1 only. HEVC and ProRes load with no picture, AVI errors out.
        const fallback = setTimeout(() => { if (ed && ed.mode === 'probe') useProxy(); }, 8000);
        vid.addEventListener('loadedmetadata', () => {
          clearTimeout(fallback);
          if (!ed || ed.mode === 'proxy') return;
          if (!vid.videoWidth) { useProxy(); return; }
          ed.mode = 'video';
          vid.currentTime = ed.t;
          layout();
        });
        vid.addEventListener('error', () => { clearTimeout(fallback); if (ed && ed.mode !== 'frame') useProxy(); });
        vid.addEventListener('timeupdate', () => {
          if (!ed || ed.mode !== 'video') return;
          ed.t = vid.currentTime;
          if (!vid.paused && ed.t >= ed.trim.end - 0.03) { vid.pause(); vid.currentTime = ed.trim.end; }
          drawTimeline();
        });
        vid.addEventListener('play', () => { $('#play').innerHTML = icon('pause', 15); tick(); });
        vid.addEventListener('pause', () => { if ($('#play')) $('#play').innerHTML = icon('play', 14); });
        if (ed.mode === 'video') { vid.currentTime = ed.t; layout(); }
      }
      $('#play', root).addEventListener('click', togglePlay);
      $('#setIn', root).addEventListener('click', () => setTrim('start', ed.t));
      $('#setOut', root).addEventListener('click', () => setTrim('end', ed.t));
      $('#trimReset', root).addEventListener('click', () => { ed.trim = { start: 0, end: ed.dur }; drawTimeline(); syncTrimInputs(); });
      root.querySelector('input[name=tStart]').addEventListener('change', (e) => { const v = RG.parseTime(e.target.value); if (v != null) setTrim('start', v); else syncTrimInputs(); });
      root.querySelector('input[name=tEnd]').addEventListener('change', (e) => { const v = RG.parseTime(e.target.value); if (v != null) setTrim('end', v); else syncTrimInputs(); });
      bindTimeline($('#tl', root));
      loadStrip();
      drawTimeline();
    }
    bindCrop(root);
    $$('[data-aspect]', root).forEach((b) => b.addEventListener('click', () => setAspect(b.dataset.aspect)));
    $$('[data-rot]', root).forEach((b) => b.addEventListener('click', () => { ed.rotate = ((ed.rotate + Number(b.dataset.rot)) % 360 + 360) % 360; applyOrient(true); }));
    $('#flipH', root).addEventListener('click', () => { ed.flipH = !ed.flipH; applyOrient(); });
    $('#flipV', root).addEventListener('click', () => { ed.flipV = !ed.flipV; applyOrient(); });
    root.querySelector('input[name=applyAll]')?.addEventListener('change', (e) => { ed.applyAll = e.target.checked; });
    $('#edSave', root).addEventListener('click', save);
  }

  // Re-render the modal but keep the playback mode and position.
  function rerender() {
    const vid = $('#vid');
    if (vid && ed.mode === 'video') ed.t = vid.currentTime;
    render();
  }

  // Show still frames right away, build a fast H.264 proxy in the background, then switch to real playback.
  async function useProxy() {
    if (!ed || ed.mode === 'proxy') return;
    const id = ed.item.id;
    ed.mode = 'proxy';
    useFrames(true);
    const badge = $('#prepBadge');
    if (badge) badge.hidden = false;
    const r = await api.convertPreview(id);
    if (!ed || ed.item.id !== id) return;
    if (!r.ok) {
      ed.mode = 'frame';
      if ($('#prepBadge')) $('#prepBadge').hidden = true;
      RG.toast('Couldn\'t build a playable preview. Scrubbing still works.', 'err');
      return;
    }
    ed.src = r.path;
    ed.mode = 'video';
    ed.prep = null;
    const t = ed.t;
    render();
    ed.t = t;
    const v = $('#vid');
    if (v) v.currentTime = t;
  }

  E.onPreviewProgress = (m) => {
    if (!ed || ed.item.id !== m.id || ed.mode !== 'proxy') return;
    ed.prep = m.p;
    const el = $('#prepText');
    if (el) el.textContent = `Preparing preview ${Math.round(m.p * 100)}%`;
  };

  function useFrames(keepMode) {
    if (!ed) return;
    if (!keepMode && ed.mode !== 'proxy') ed.mode = 'frame';
    const vid = $('#vid'); const frm = $('#frm');
    if (vid) { vid.removeAttribute('src'); vid.hidden = true; }
    frm.onload = () => { frm.hidden = false; layout(); };
    layout();
    showFrame(ed.t);
  }

  async function showFrame(t) {
    const req = ++ed.frameReq;
    const url = await api.convertFrame(ed.item.path, t, 1280);
    if (!ed || req !== ed.frameReq || !url) return;
    $('#frm').src = url;
  }

  // Fit the media box to the viewer keeping the source aspect ratio.
  // The preview shows the output: rotated, then flipped (same order as ffmpeg). The crop box lives in that
  // output frame too, which is what the converter expects (crop happens after rotate/flip).
  const rot90 = () => ed.rotate % 180 === 90;
  const sxsy = () => [ed.flipH ? -1 : 1, ed.flipV ? -1 : 1];
  const outW = () => (rot90() ? ed.H : ed.W);
  const outH = () => (rot90() ? ed.W : ed.H);

  function layout() {
    if (!ed) return;
    const viewer = $('#viewer'); const box = $('#mbox'); const rotEl = $('#mrot');
    if (!viewer || !box || !rotEl) return;
    const vw = viewer.clientWidth - 24; const vh = viewer.clientHeight - 24;
    const ar = outW() / outH() || 16 / 9;
    let w = vw; let h = vw / ar;
    if (h > vh) { h = vh; w = vh * ar; }
    Object.assign(box.style, { width: `${w}px`, height: `${h}px`, left: `${(viewer.clientWidth - w) / 2}px`, top: `${(viewer.clientHeight - h) / 2}px` });
    const bw = rot90() ? h : w; const bh = rot90() ? w : h; // media keeps the source orientation, then gets turned
    const [sx, sy] = sxsy();
    Object.assign(rotEl.style, { width: `${bw}px`, height: `${bh}px`, left: `${(w - bw) / 2}px`, top: `${(h - bh) / 2}px`, transform: `scale(${sx}, ${sy}) rotate(${ed.rotate}deg)` });
    $$('video, img.frame', rotEl).forEach((m) => Object.assign(m.style, { width: '100%', height: '100%', maxWidth: 'none', maxHeight: 'none', objectFit: 'fill' }));
    const badge = $('#orientBadge');
    if (badge) {
      const parts = [ed.rotate ? `Rotated ${ed.rotate}°` : '', ed.flipH ? 'Mirrored' : '', ed.flipV ? 'Flipped vertically' : ''].filter(Boolean);
      badge.hidden = !parts.length;
      badge.innerHTML = `${icon('rotateCw', 13)}${esc(parts.join(' · '))}`;
    }
    drawCrop();
  }

  function applyOrient(turned) {
    if (ed.crop && turned) {
      // A quarter turn swaps the frame's sides: keep the chosen ratio, or turn a free box with the picture.
      if (ed.aspect !== 'free') setAspect(ed.aspect, true);
      else { const c = ed.crop; ed.crop = { x: c.y, y: c.x, w: c.h, h: c.w }; }
    }
    layout();
    const fh = $('#flipH'); const fv = $('#flipV');
    if (fh) { fh.classList.toggle('hl', ed.flipH); fh.style.background = ed.flipH ? '' : 'var(--raise)'; }
    if (fv) { fv.classList.toggle('hl', ed.flipV); fv.style.background = ed.flipV ? '' : 'var(--raise)'; }
  }

  function drawCrop() {
    const c = $('#crop');
    if (!c) return;
    if (!ed.crop) { c.hidden = true; return; }
    c.hidden = false;
    Object.assign(c.style, { left: `${ed.crop.x * 100}%`, top: `${ed.crop.y * 100}%`, width: `${ed.crop.w * 100}%`, height: `${ed.crop.h * 100}%` });
    const cp = cropPx();
    $('#cropDim').textContent = `${cp.w} × ${cp.h}`;
  }

  function ratioOf(a) { if (a === 'free' || a === 'reset') return 0; const [x, y] = a.split(':').map(Number); return x / y; }

  function setAspect(a, quiet) {
    if (a === 'reset') { ed.crop = null; ed.aspect = 'free'; rerender(); return; }
    ed.aspect = a;
    const r = ratioOf(a);
    if (!r) { ed.crop = ed.crop || { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }; if (!quiet) rerender(); return; }
    // Largest centered box with this ratio (in pixels), then normalize.
    let w = outW(); let h = w / r;
    if (h > outH()) { h = outH(); w = h * r; }
    ed.crop = { x: (1 - w / outW()) / 2, y: (1 - h / outH()) / 2, w: w / outW(), h: h / outH() };
    if (!quiet) rerender();
  }

  function bindCrop(root) {
    const c = $('#crop', root);
    const box = $('#mbox', root);
    if (!c) return;
    c.addEventListener('pointerdown', (e) => {
      if (!ed.crop) return;
      e.preventDefault();
      const handle = e.target.dataset.h || 'move';
      const start = { ...ed.crop };
      const sx = e.clientX; const sy = e.clientY;
      const bw = box.clientWidth; const bh = box.clientHeight;
      const r = ratioOf(ed.aspect);
      const rn = r ? r * outH() / outW() : 0; // ratio in normalized units (w/h)
      const MIN = 0.04;
      c.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = (ev.clientX - sx) / bw; const dy = (ev.clientY - sy) / bh;
        let { x, y, w, h } = start;
        if (handle === 'move') {
          x = Math.min(1 - w, Math.max(0, x + dx)); y = Math.min(1 - h, Math.max(0, y + dy));
        } else {
          if (handle.includes('e')) w = Math.max(MIN, Math.min(1 - x, start.w + dx));
          if (handle.includes('w')) { const nx = Math.max(0, Math.min(start.x + start.w - MIN, start.x + dx)); w = start.w + (start.x - nx); x = nx; }
          if (handle.includes('s')) h = Math.max(MIN, Math.min(1 - y, start.h + dy));
          if (handle.includes('n')) { const ny = Math.max(0, Math.min(start.y + start.h - MIN, start.y + dy)); h = start.h + (start.y - ny); y = ny; }
          if (rn) {
            // Keep the ratio: drive from the dimension that moved, anchor the opposite side.
            const horizontal = handle === 'e' || handle === 'w' || (handle.length === 2 && Math.abs(dx) >= Math.abs(dy));
            if (horizontal) h = w / rn; else w = h * rn;
            if (handle.includes('n')) y = start.y + start.h - h; else if (handle === 'e' || handle === 'w') y = start.y + (start.h - h) / 2;
            if (handle.includes('w')) x = start.x + start.w - w; else if (handle === 'n' || handle === 's') x = start.x + (start.w - w) / 2;
            // Shrink back inside the frame if needed.
            const fx = x < 0 ? (w + x) / w : x + w > 1 ? (1 - x) / w : 1;
            const fy = y < 0 ? (h + y) / h : y + h > 1 ? (1 - y) / h : 1;
            const f = Math.min(fx, fy, 1);
            if (f < 1) {
              const nw = w * f; const nh = h * f;
              if (handle.includes('w')) x += w - nw; if (handle.includes('n')) y += h - nh;
              w = nw; h = nh;
            }
            x = Math.max(0, x); y = Math.max(0, y);
          }
        }
        ed.crop = { x, y, w, h };
        drawCrop();
      };
      const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); };
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
    });
  }

  // ---------- timeline ----------
  const pct = (t) => (ed.dur ? Math.max(0, Math.min(100, (t / ed.dur) * 100)) : 0);

  function drawTimeline() {
    if (!ed || ed.isImage || !$('#tl')) return;
    const a = pct(ed.trim.start); const b = pct(ed.trim.end);
    $('#dimL').style.width = `${a}%`;
    $('#dimR').style.width = `${100 - b}%`;
    Object.assign($('#sel').style, { left: `${a}%`, right: `${100 - b}%` });
    $('#hIn').style.left = `${a}%`;
    $('#hOut').style.left = `${b}%`;
    $('#ph').style.left = `${pct(ed.t)}%`;
    $('#time').innerHTML = `${RG.fmtTime(ed.t)} <span>/ ${RG.fmtTime(ed.dur)}</span>`;
    const sl = $('#selLen');
    if (sl) sl.textContent = `Length ${RG.fmtTime(ed.trim.end - ed.trim.start)}`;
  }

  function syncTrimInputs() {
    const a = $('input[name=tStart]'); const b = $('input[name=tEnd]');
    if (a) a.value = RG.fmtTime(ed.trim.start);
    if (b) b.value = RG.fmtTime(ed.trim.end);
  }

  function setTrim(which, t) {
    t = Math.max(0, Math.min(ed.dur, t));
    if (which === 'start') ed.trim.start = Math.min(t, ed.trim.end - 0.1);
    else ed.trim.end = Math.max(t, ed.trim.start + 0.1);
    seek(which === 'start' ? ed.trim.start : ed.trim.end);
    syncTrimInputs();
  }

  function seek(t) {
    ed.t = Math.max(0, Math.min(ed.dur, t));
    const vid = $('#vid');
    if (ed.mode === 'video' && vid) vid.currentTime = ed.t;
    else if (ed.mode === 'frame' || ed.mode === 'proxy') showFrame(ed.t);
    drawTimeline();
  }

  function bindTimeline(tl) {
    tl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const hd = e.target.closest('[data-hd]')?.dataset.hd;
      const rect = tl.getBoundingClientRect();
      const at = (ev) => ((ev.clientX - rect.left) / rect.width) * ed.dur;
      tl.setPointerCapture(e.pointerId);
      const move = (ev) => { if (hd) setTrim(hd === 'in' ? 'start' : 'end', at(ev)); else seek(at(ev)); };
      move(e);
      const up = () => { tl.removeEventListener('pointermove', move); tl.removeEventListener('pointerup', up); };
      tl.addEventListener('pointermove', move);
      tl.addEventListener('pointerup', up);
    });
  }

  async function loadStrip() {
    const id = ed.item.id;
    const el = $('#strip');
    const draw = (list) => { if ($('#strip') && ed && ed.item.id === id) $('#strip').innerHTML = list.map((u) => (u ? `<img src="${u}"/>` : '<i class="sk"></i>')).join(''); };
    if (strips.has(id)) { draw(strips.get(id)); return; }
    const n = 10;
    const list = new Array(n).fill('');
    draw(list);
    for (let i = 0; i < n; i++) {
      if (!ed || ed.item.id !== id) return;
      // eslint-disable-next-line no-await-in-loop
      list[i] = await api.convertFrame(ed.item.path, (ed.dur * (i + 0.5)) / n, 200) || '';
      draw(list);
    }
    strips.set(id, list);
    if (!el) return;
  }

  function togglePlay() {
    const vid = $('#vid');
    if (ed.mode === 'proxy') { RG.toast('Preview is almost ready. You can scrub the timeline meanwhile.'); return; }
    if (ed.mode !== 'video' || !vid) { RG.toast('Playback isn\'t available for this file. Scrub the timeline instead.', 'err'); return; }
    if (vid.paused) {
      if (vid.currentTime < ed.trim.start || vid.currentTime >= ed.trim.end - 0.05) vid.currentTime = ed.trim.start;
      vid.muted = false;
      vid.play();
    } else vid.pause();
  }

  function tick() {
    const vid = $('#vid');
    if (!ed || !vid || vid.paused) return;
    ed.t = vid.currentTime;
    if (ed.t >= ed.trim.end - 0.03) { vid.pause(); vid.currentTime = ed.trim.end; }
    drawTimeline();
    requestAnimationFrame(tick);
  }

  function onKey(e) {
    if (!ed || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') || ed.isImage) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    if (e.key.toLowerCase() === 'i') setTrim('start', ed.t);
    if (e.key.toLowerCase() === 'o') setTrim('end', ed.t);
    if (e.key === 'ArrowLeft') seek(ed.t - (e.shiftKey ? 1 : 1 / 30));
    if (e.key === 'ArrowRight') seek(ed.t + (e.shiftKey ? 1 : 1 / 30));
  }

  async function save() {
    const trimOn = !ed.isImage && (ed.trim.start > 0.05 || ed.trim.end < ed.dur - 0.05);
    const crop = ed.crop && (ed.crop.w < 0.995 || ed.crop.h < 0.995) ? ed.crop : null;
    const patch = { trim: trimOn ? { start: ed.trim.start, end: ed.trim.end } : null, crop, rotate: ed.rotate, flipH: ed.flipH, flipV: ed.flipV, ...(crop ? { cropAspect: '' } : {}) };
    await api.convertOptions(ed.item.id, patch);
    if (ed.applyAll) {
      const others = S.converts.filter((x) => x.id !== ed.item.id && x.opts && x.info && x.info.kind !== 'audio' && !['converting', 'queued'].includes(x.status));
      for (const x of others) {
        const p = { crop, rotate: ed.rotate, flipH: ed.flipH, flipV: ed.flipV };
        if (x.info.kind !== 'image') p.trim = trimOn && x.info.duration > patch.trim.start + 0.1 ? { start: patch.trim.start, end: Math.min(patch.trim.end, x.info.duration) } : x.opts.trim;
        // eslint-disable-next-line no-await-in-loop
        await api.convertOptions(x.id, p);
      }
      RG.toast(`Edits applied to ${others.length + 1} files`);
    }
    RG.modal.close();
  }
}());
