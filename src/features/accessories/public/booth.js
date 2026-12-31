'use strict';

/*
 * Accessories button of the tablet (module features/accessories/): the guests choose a group of
 * accessories (or none) for their photos; every face found on the photo gets one of the group.
 * By default (accessoryReset, in /admin) the choice is only for the next photo: back to "none" once
 * the shot is accepted. Otherwise it stays, and is remembered on this tablet.
 * Registered in BOOTH_PARTS: app.js calls render({ settings }) when the settings change, adds
 * shootOptions() to the shot request and calls shotStarted() once the shot is accepted; it
 * provides busy, toast() and t().
 */
(function accessoriesButton() {
  const KEY = 'flash-and-furious.accessories';
  let choice = '';
  try { choice = localStorage.getItem(KEY) || ''; } catch (_) { /* storage unavailable */ }
  let offered = []; // [{ id, icon, label, previews }], allowed in /admin (and the mix)
  let reset = true; // the choice is only for the next photo

  const btn = document.createElement('button');
  btn.id = 'accBtn';
  btn.className = 'big-btn acc-btn';
  btn.hidden = true;
  btn.innerHTML = '<span class="acc-icon" aria-hidden="true">🎩</span><span class="acc-label"></span>';
  const shutter = document.getElementById('shootBtn');
  shutter.parentNode.insertBefore(btn, shutter);

  const panel = document.createElement('div');
  panel.className = 'acc-panel';
  panel.hidden = true;
  panel.innerHTML = `<div class="acc-box" role="dialog" aria-modal="true" aria-labelledby="accTitle">
      <div class="acc-head">
        <div><h2 id="accTitle" data-i18n="accessories.choose"></h2><p data-i18n="accessories.chooseHint"></p></div>
        <button type="button" class="icon-btn acc-close" data-i18n-attr="aria-label:accessories.close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>
      <div class="acc-grid"></div>
    </div>`;
  document.body.appendChild(panel);
  applyI18n(panel);
  const grid = panel.querySelector('.acc-grid');

  const current = () => offered.find((g) => g.id === choice);

  function render() {
    btn.hidden = !offered.length;
    const g = current();
    btn.classList.toggle('active', Boolean(g));
    btn.querySelector('.acc-icon').textContent = g ? g.icon : '🎩';
    btn.querySelector('.acc-label').textContent = g ? g.label : t('accessories.button');
    btn.setAttribute('aria-pressed', String(Boolean(g)));
  }

  function tile(g) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'acc-tile';
    b.classList.toggle('selected', (g ? g.id : '') === choice);
    const previews = g && g.previews ? g.previews.slice(0, 4).map((src) => `<img src="${src}" alt="" loading="lazy">`).join('') : '';
    b.innerHTML = `<span class="acc-tile-icon" aria-hidden="true">${g ? g.icon : '🚫'}</span>
      <strong></strong><span class="acc-previews">${previews}</span>`;
    b.querySelector('strong').textContent = g ? g.label : t('accessories.none');
    b.addEventListener('click', () => pick(g ? g.id : ''));
    return b;
  }

  function open() {
    if (busy) return;
    grid.replaceChildren(tile(null), ...offered.map(tile));
    panel.hidden = false;
  }
  function close() { panel.hidden = true; }

  // remembered on the tablet only when it stays from one photo to the next
  function remember() {
    try {
      if (reset || !choice) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
    } catch (_) { /* ignored */ }
  }

  function pick(id) {
    choice = id;
    remember();
    close();
    render();
    const g = current();
    toast(g ? t('accessories.chosen', { group: g.label }) : t('accessories.off'), 'ok');
  }

  btn.addEventListener('click', open);
  panel.querySelector('.acc-close').addEventListener('click', close);
  panel.addEventListener('click', (e) => { if (e.target === panel) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(); });

  (window.BOOTH_PARTS = window.BOOTH_PARTS || []).push({
    render({ settings }) {
      if (!('accessories' in settings)) return; // settings not loaded yet
      // the storage is shared by the tabs of the tablet: only touched when the option changes
      const nextReset = settings.accessoryReset !== false;
      if (nextReset !== reset) {
        reset = nextReset;
        remember();
      }
      const allowed = settings.accessories ? (settings.accessoryChoices || []).filter((g) => (settings.accessoryGroups || []).includes(g.id)) : [];
      offered = allowed.length > 1 && settings.accessoryMix ? [...allowed, { ...settings.accessoryMix, previews: allowed.map((g) => g.previews[0]) }] : allowed;
      if (!offered.length) close();
      render();
    },
    // a group no longer offered (changed in /admin) is not sent: the server would ignore it anyway
    shootOptions: () => (current() ? { accessories: choice } : {}),
    // the shot was accepted (with the choice sent above): back to "none" for the next one
    shotStarted() {
      if (!reset || !choice) return;
      choice = '';
      remember();
      render();
    },
  });
})();
