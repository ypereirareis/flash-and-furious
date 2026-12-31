'use strict';

/*
 * Black & white button of the tablet (module features/bw/): the guests' choice, remembered on
 * this tablet. While it is on, the button turns white with a tick, says so, a "B&W" label is
 * shown on the photo area and live view is in black & white too.
 * Registered in BOOTH_PARTS: app.js adds shootOptions() to the shot request, and provides
 * busy, toast() and t().
 */
(function blackAndWhite() {
  const KEY = 'flash-and-furious.bw';
  let bw = false;
  try { bw = localStorage.getItem(KEY) === '1'; } catch (_) { /* storage unavailable */ }

  const btn = document.createElement('button');
  btn.id = 'bwBtn';
  btn.className = 'big-btn bw-btn';
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>';
  btn.innerHTML = `${ICON}<span class="bw-label"></span>`;
  const shutter = document.getElementById('shootBtn');
  shutter.parentNode.insertBefore(btn, shutter);

  const badge = document.createElement('span');
  badge.className = 'bw-badge';
  badge.hidden = true;
  badge.innerHTML = `${ICON}<span data-i18n="bw.badge"></span>`;
  document.getElementById('stage').appendChild(badge);
  applyI18n(badge);

  function render() {
    btn.classList.toggle('active', bw);
    btn.setAttribute('aria-pressed', String(bw));
    // data-i18n kept in step: a change of language (applyI18n) shows the right text
    const label = btn.querySelector('.bw-label');
    label.dataset.i18n = bw ? 'bw.buttonOn' : 'bw.button';
    label.textContent = t(label.dataset.i18n);
    badge.hidden = !bw;
    document.body.classList.toggle('bw', bw); // live view shown in black & white
  }
  btn.addEventListener('click', () => {
    if (busy) return;
    bw = !bw;
    try { localStorage.setItem(KEY, bw ? '1' : '0'); } catch (_) { /* ignored */ }
    render();
    toast(t(bw ? 'bw.on' : 'bw.off'), 'ok');
  });
  render();

  (window.BOOTH_PARTS = window.BOOTH_PARTS || []).push({ shootOptions: () => ({ bw }) });
})();
