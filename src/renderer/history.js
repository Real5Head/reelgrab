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
    head.innerHTML = `<h1>History</h1><span class="sub">${S.history.length ? `${S.history.length} file${S.history.length > 1 ? 's' : ''}` : ''}</span><div class="grow"></div>
      <div class="search">${icon('search', 15)}<input id="histSearch" placeholder="Search" value="${esc(query)}"/></div>
      ${S.history.length ? `<button class="btn ghost sm" id="histClear">${icon('trash', 14)}Clear</button>` : ''}`;
    page.innerHTML = `
      <div class="ctoolbar"><div class="filters">${[['all', 'All'], ['download', 'Downloads'], ['convert', 'Conversions']].map(([k, l]) => `<button class="chip chip-btn ${filter === k ? 'on' : ''}" data-f="${k}" style="height:28px;padding:0 12px">${l}</button>`).join('')}</div></div>
      ${items.length ? `<div class="scroll hist" id="histList">${items.map(card).join('')}</div>` : `<div class="empty"><div><div class="art">${icon('history', 38)}</div><h3>${S.history.length ? 'No matches' : 'Nothing here yet'}</h3><p>Finished downloads and conversions show up here, so you can find files fast and avoid grabbing the same video twice.</p></div></div>`}`;
    const input = $('#histSearch');
    input.addEventListener('input', () => { query = input.value; const pos = input.selectionStart; RG.render(); const i = $('#histSearch'); i.focus(); i.setSelectionRange(pos, pos); });
    $('#histClear')?.addEventListener('click', () => { if (window.confirm('Clear all history? Files on disk stay.')) api.historyAction(null, 'clear'); });
    page.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; RG.render(); }));
    $('#histList')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.closest('.card').dataset.id;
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
      if (!(await api.fileExists(h.filePath))) document.querySelector(`.card[data-id="${h.id}"]`)?.classList.add('missing');
    }
  }

  function card(h) {
    const b = (act, ic, title, hl) => `<button class="ibtn ${hl ? 'hl' : ''}" data-act="${act}" title="${title}">${icon(ic, ic === 'play' ? 14 : 17)}</button>`;
    const isConv = h.kind === 'convert';
    const tag = isConv ? `<span class="chip">${icon('convert', 12)}${esc(h.preset || 'Converted')}</span>`
      : `${h.mode !== 'audio' ? `<span class="chip acc">${RG.resTag(h.res)}</span>` : ''}<span class="chip">${h.mode === 'audio' ? (h.audioFormat || 'audio').toUpperCase() : h.mode === 'editing' ? 'Editing MP4' : 'Original'}</span>`;
    return `<div class="card" data-id="${h.id}">
      <div class="thumb" style="background-image:${RG.cssUrl(h.thumbnail)}">${h.thumbnail ? '' : `<div class="ph">${icon(h.mode === 'audio' ? 'music' : 'film', 22)}</div>`}${h.duration ? `<span class="dur">${RG.fmtDur(h.duration)}</span>` : ''}</div>
      <div class="info">
        <div class="title" title="${esc(h.filePath)}">${esc(h.title)}</div>
        <div class="meta">${tag}${h.channel ? `<span>${esc(h.channel)}</span><span class="dot"></span>` : ''}<span>${RG.fmtDate(h.date)}</span>${h.size ? `<span class="dot"></span><span class="tnum">${RG.fmtBytes(h.size)}</span>` : ''}</div>
      </div>
      <div class="actions">${b('open', 'play', 'Open', true)}${b('reveal', 'folder', 'Show in folder')}${b('toConvert', 'convert', 'Send to Convert')}${isConv ? '' : b('again', 'refresh', 'Download again') + b('link', 'external', 'Open original page')}${b('remove', 'x', 'Remove from history')}</div>
    </div>`;
  }
}());
