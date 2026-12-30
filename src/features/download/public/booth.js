'use strict';

/*
 * Download of the photos from the tablet's gallery (module features/download/), when allowed
 * in /admin: "Select" in the gallery header, tap the photos, "Download"; and a "Download"
 * button in the viewer for the photo shown. One JPEG file per photo, one after the other.
 * Registered in BOOTH_PARTS: app.js calls render({ settings }) on every settings change, and
 * provides toast() and t(); the gallery buttons and the viewer carry the photo's name
 * (data-name).
 */
(function downloads() {
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
  const GAP_MS = 700; // between two files: the browser keeps up, and asks only once
  const grid = document.getElementById('grid');
  const head = document.querySelector('.gallery-head');
  const viewer = document.getElementById('viewer');

  let enabled = false;
  let selecting = false;
  let sending = false;
  const chosen = new Set();

  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };

  // gallery header: Select / Select all / Cancel
  const tools = el(`<div class="dl-tools" hidden>
    <button type="button" class="big-btn dl-select">${ICON}<span data-i18n="download.select"></span></button>
    <button type="button" class="big-btn dl-all" hidden><span data-i18n="download.selectAll"></span></button>
    <button type="button" class="big-btn dl-cancel" hidden><span data-i18n="download.cancel"></span></button>
  </div>`);
  head.appendChild(tools);
  const selectBtn = tools.querySelector('.dl-select');
  const allBtn = tools.querySelector('.dl-all');
  const cancelBtn = tools.querySelector('.dl-cancel');

  // bottom bar while selecting
  const bar = el(`<div class="dl-bar" hidden>
    <span class="dl-hint" data-i18n="download.hint"></span>
    <button type="button" class="big-btn dl-go" disabled>${ICON}<span></span></button>
  </div>`);
  document.getElementById('view-gallery').appendChild(bar);
  const goBtn = bar.querySelector('.dl-go');

  // viewer: the photo shown
  const one = el(`<button type="button" class="big-btn dl-one" hidden>${ICON}<span data-i18n="download.button"></span></button>`);
  viewer.querySelector('.viewer-bar').appendChild(one);

  applyI18n(tools);
  applyI18n(bar);
  applyI18n(one);

  const names = () => [...grid.querySelectorAll('button[data-name]')].map((b) => b.dataset.name);

  function render() {
    tools.hidden = !enabled;
    one.hidden = !enabled;
    selectBtn.hidden = selecting;
    allBtn.hidden = !selecting;
    cancelBtn.hidden = !selecting;
    bar.hidden = !selecting;
    document.body.classList.toggle('dl-selecting', selecting);
    // photos gone (deleted on the host) leave the selection
    const present = new Set(names());
    for (const n of chosen) if (!present.has(n)) chosen.delete(n);
    grid.querySelectorAll('button[data-name]').forEach((b) => {
      const on = selecting && chosen.has(b.dataset.name);
      b.classList.toggle('dl-chosen', on);
      if (selecting) b.setAttribute('aria-pressed', String(on));
      else b.removeAttribute('aria-pressed');
    });
    const all = present.size > 0 && chosen.size === present.size;
    allBtn.querySelector('span').textContent = t(all ? 'download.selectNone' : 'download.selectAll');
    goBtn.querySelector('span').textContent = chosen.size ? t('download.buttonCount', { count: chosen.size }) : t('download.button');
    goBtn.disabled = !chosen.size || sending;
    one.disabled = sending;
  }

  function stopSelecting() {
    selecting = false;
    chosen.clear();
    render();
  }

  selectBtn.addEventListener('click', () => { selecting = true; render(); });
  cancelBtn.addEventListener('click', stopSelecting);
  document.getElementById('backBtn').addEventListener('click', stopSelecting);
  allBtn.addEventListener('click', () => {
    const list = names();
    if (chosen.size === list.length) chosen.clear();
    else list.forEach((n) => chosen.add(n));
    render();
  });

  // while selecting, a tap on a photo picks it instead of opening it (capture: before app.js)
  grid.addEventListener('click', (e) => {
    if (!selecting) return;
    const b = e.target.closest('button[data-name]');
    if (!b) return;
    e.stopPropagation();
    e.preventDefault();
    if (chosen.has(b.dataset.name)) chosen.delete(b.dataset.name);
    else chosen.add(b.dataset.name);
    render();
  }, true);
  // gallery drawn again (new photo...): the selection is shown again
  new MutationObserver(() => render()).observe(grid, { childList: true });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** One file per photo, as computed (frame and decorations included, full quality). */
  function save(name) {
    const a = document.createElement('a');
    a.href = `/api/download/${encodeURIComponent(name)}`;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  async function send(list) {
    if (sending || !list.length) return;
    sending = true;
    render();
    try {
      for (let i = 0; i < list.length; i += 1) {
        if (!enabled) break; // switched off in /admin meanwhile
        if (list.length > 1) toast(t('download.progress', { done: i + 1, total: list.length }), 'ok');
        save(list[i]);
        if (i < list.length - 1) await sleep(GAP_MS);
      }
      if (list.length > 1) toast(t('download.done', { count: list.length }), 'ok');
    } finally {
      sending = false;
      render();
    }
  }

  goBtn.addEventListener('click', async () => {
    const order = names().filter((n) => chosen.has(n)); // gallery order, newest first
    await send(order);
    stopSelecting();
  });
  one.addEventListener('click', (e) => {
    e.stopPropagation();
    if (viewer.dataset.name) send([viewer.dataset.name]);
  });

  (window.BOOTH_PARTS = window.BOOTH_PARTS || []).push({
    render({ settings }) {
      if (!('download' in settings)) return; // settings not loaded yet
      enabled = Boolean(settings.download);
      if (!enabled) selecting = false;
      if (!enabled) chosen.clear();
      render();
    },
  });
})();
