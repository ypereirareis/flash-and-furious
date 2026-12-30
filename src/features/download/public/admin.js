'use strict';

/*
 * Download card of the admin page (module features/download/): allows the guests to download
 * the photos from the tablet's gallery.
 * Registered in ADMIN_PARTS: admin.js calls load() at start and render(settings) on every
 * settings change, and provides save().
 */
(function downloadCard() {
  const card = document.createElement('section');
  card.className = 'card';
  card.id = 'downloadCard';
  card.innerHTML = `
    <h2 data-i18n="download.admin.title"></h2>
    <label class="switch-row">
      <span>
        <strong data-i18n="download.admin.allow"></strong>
        <small data-i18n="download.admin.allowHint"></small>
      </span>
      <input type="checkbox" id="downloadToggle" class="switch" />
    </label>`;
  // with the small cards, before the wide ones (colour theme...)
  const main = document.querySelector('.admin-main');
  main.insertBefore(card, main.querySelector('.card.wide'));
  const toggle = card.querySelector('#downloadToggle');
  toggle.addEventListener('change', () => save({ download: toggle.checked }));

  (window.ADMIN_PARTS = window.ADMIN_PARTS || []).push({
    load: () => applyI18n(card),
    render(s) {
      if ('download' in s) toggle.checked = Boolean(s.download);
    },
  });
})();
