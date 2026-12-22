/* global api, icon, RG */
(function () {
  const { $, esc, S } = RG;
  const P = RG.pages.history = {};
  let query = '';
  let filter = 'all';

  P.render = (head, page) => {
    const q = query.toLowerCase();
    const items = S.history.filter((h) => (filter === 'all' || (filter === 'convert' ? h.kind === 'convert' : h.kind !== 'convert'))
      && (!q || `${h.title} ${h.channel} ${h.site} ${h.preset}`.toLowerCase().includes(q)));
    head.innerHTML = '';
    page.innerHTML = `<div class="scroll" id="histScroll">
      <div class="gsec top1"><h2>History</h2><span class="c">${S.history.length ? `${S.history.length} file${S.history.length > 1 ? 's' : ''}` : ''}</span><div class="grow"></div>
        <div class="filters">${[['all', 'All'], ['download', 'Downloads'], ['convert', 'Conversions']].map(([k, l]) => `<button class="chip-btn ${filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
        <div class="search">${icon('search', 14)}<input id="histSearch" placeholder="Search" value="${esc(query)}"/></div>
        ${S.history.length ? `<button class="btn ghost sm" id="histClear">${icon('trash', 13)}Clear</button>` : ''}</div>
      ${items.length ? `<div class="tgrid" id="histList">${items.map(card).join('')}</div>` : `<div class="empty"><div><div class="art">${icon('history', 24)}</div><h3>${S.history.length ? 'No matches' : 'Nothing here yet'}</h3><p>Finished downloads and conversions show up here, so you can find files fast and avoid grabbing the same video twice.</p></div></div>`}
    </div>`;
    const input = $('#histSearch');
    input.addEventListener('input', () => { query = input.value; const pos = input.selectionStart; RG.render(); const i = $('#histSearch'); i.focus(); i.setSelectionRange(pos, pos); });
    $('#histClear')?.addEventListener('click', () => { if (window.confirm('Clear all history? Files on disk stay.')) api.historyAction(null, 'clear'); });
    page.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; RG.render(); }));
    $('#histList')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.closest('.tile').dataset.id;
      const h = S.history.find((x) => x.id === id);
      const act = btn.dataset.act;
      if (act === 'again') { RG.go('download'); RG.pages.download.analyze(h.url); return; }
      if (act === 'link') { api.openExternal(h.url); return; }
      if (['open', 'reveal', 'toConvert'].includes(act) && !(await api.fileExists(h.filePath))) { RG.toast('File was moved or deleted', 'err'); return; }
      if (act === 'toConvert') { RG.pages.convert.addPaths([h.filePath]); return; }
      api.historyAction(id, act);
    });
    markMissing(items);
  };

  async function markMissing(items) {
    for (const h of items.slice(0, 150)) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await api.fileExists(h.filePath))) document.querySelector(`.tile[data-id="${h.id}"]`)?.classList.add('missing');
    }
  }

  function card(h) {
    const b = (act, ic, title, cls = '') => `<button class="ob ${cls}" data-act="${act}" title="${title}">${icon(ic, cls === 'p' ? 18 : 15)}</button>`;
    const isConv = h.kind === 'convert';
    const chips = isConv ? `<span class="chip">${icon('convert', 10)}${esc(h.preset || 'Converted')}</span>`
      : `${h.mode !== 'audio' ? `<span class="chip acc">${RG.resTag(h.res)}</span>` : ''}<span class="chip">${h.mode === 'audio' ? (h.audioFormat || 'audio').toUpperCase() : h.mode === 'editing' ? 'Editing MP4' : 'Original'}</span>`;
    return `<div class="tile" data-id="${h.id}" data-status="done">
      <div class="img" style="background-image:${RG.cssUrl(h.thumbnail)}">
        ${h.thumbnail ? '' : `<div class="ph">${icon(isConv ? 'convert' : h.mode === 'audio' ? 'music' : 'film', 26)}</div>`}
        <div class="tl">${chips}</div>
        ${h.duration ? `<span class="dur">${RG.fmtDur(h.duration)}</span>` : ''}
        <div class="hov">${b('reveal', 'folder', 'Show in folder')}${b('open', 'play', 'Open', 'p')}${b('toConvert', 'convert', 'Send to Convert')}</div>
        <div class="tr">${isConv ? '' : `<button class="rm2" data-act="again" title="Download again">${icon('refresh', 12)}</button><button class="rm2" data-act="link" title="Open original page">${icon('external', 12)}</button>`}<button class="rm2" data-act="remove" title="Remove from history">${icon('x', 12)}</button></div>
      </div>
      <h3 title="${esc(h.filePath)}">${esc(h.title)}</h3>
      <div class="m">${h.channel || h.site ? `<span>${esc(h.channel || h.site)}</span><span class="sepd">·</span>` : ''}<span>${RG.fmtDate(h.date)}</span>${h.size ? `<span class="sepd">·</span><span>${RG.fmtBytes(h.size)}</span>` : ''}</div>
    </div>`;
  }
}());
