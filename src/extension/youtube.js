// Adds a ReelGrab button under YouTube videos (and next to Shorts actions).
(() => {
  const api = globalThis.browser || globalThis.chrome;
  // Icons built with DOM calls (no innerHTML) so the add-on passes Mozilla's review checks.
  const NS = 'http://www.w3.org/2000/svg';
  function svg(size, paths, filled) {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('width', size); el.setAttribute('height', size);
    el.setAttribute('fill', filled ? 'currentColor' : 'none');
    if (!filled) { el.setAttribute('stroke', 'currentColor'); el.setAttribute('stroke-width', '2.2'); el.setAttribute('stroke-linecap', 'round'); el.setAttribute('stroke-linejoin', 'round'); }
    for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); el.appendChild(p); }
    return el;
  }

  function toast(text) {
    let t = document.getElementById('rg-toast');
    if (!t) { t = document.createElement('div'); t.id = 'rg-toast'; document.body.appendChild(t); }
    t.textContent = text; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200);
  }

  async function send(mode) {
    const url = location.href;
    try {
      const r = await api.runtime.sendMessage({ type: 'send', url, mode });
      toast(r && r.ok ? (r.launched ? 'Opening ReelGrab…' : mode === 'quick' ? 'ReelGrab: added to downloads' : 'Opened in ReelGrab') : 'Couldn\'t reach ReelGrab');
    } catch { toast('Couldn\'t reach ReelGrab'); }
  }

  function build() {
    const wrap = document.createElement('div');
    wrap.className = 'rg-wrap';
    const main = document.createElement('button');
    main.className = 'rg-btn'; main.title = 'Download with ReelGrab (choose quality)';
    const label = document.createElement('span'); label.textContent = 'ReelGrab';
    main.append(svg(20, ['M12 4v11', 'm7 10 5 5 5-5', 'M5 20h14']), label);
    const quick = document.createElement('button');
    quick.className = 'rg-quick'; quick.title = 'Quick download with your default settings';
    quick.append(svg(16, ['M13 2 4 14h7l-1 8 9-12h-7l1-8z'], true));
    main.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); send(e.shiftKey ? 'quick' : 'picker'); });
    quick.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); send('quick'); });
    wrap.append(main, quick);
    return wrap;
  }

  function place() {
    const isWatch = location.pathname === '/watch';
    const isShort = location.pathname.startsWith('/shorts/');
    document.querySelectorAll('.rg-wrap').forEach((w) => { if (!isWatch && !isShort) w.remove(); });
    if (isWatch) {
      const host = document.querySelector('ytd-watch-metadata #top-level-buttons-computed')
        || document.querySelector('ytd-watch-metadata #actions-inner #menu')
        || document.querySelector('#top-level-buttons-computed');
      if (host && !host.parentElement.querySelector('.rg-wrap')) host.insertAdjacentElement('beforebegin', build());
    }
    if (isShort) {
      const active = document.querySelector('ytd-reel-video-renderer[is-active] #actions, ytd-reel-video-renderer[is-active] reel-action-bar-view-model');
      if (active && !active.querySelector('.rg-wrap')) { const w = build(); w.classList.add('rg-short'); active.prepend(w); }
    }
  }

  // YouTube is a single-page app: re-place the button after each navigation and as the page fills in.
  document.addEventListener('yt-navigate-finish', () => setTimeout(place, 300));
  new MutationObserver(() => { clearTimeout(place._t); place._t = setTimeout(place, 400); }).observe(document.documentElement, { childList: true, subtree: true });
  place();
})();
