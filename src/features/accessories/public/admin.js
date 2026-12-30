'use strict';

/*
 * Accessories card of the admin page (module features/accessories/): offered to the guests or
 * not, which groups, and whether the choice of the tablet is reset after each photo.
 * Registered in ADMIN_PARTS: admin.js calls load() at start and render(settings) on every
 * settings change, and provides save().
 */
(function accessoriesCard() {
  const card = document.createElement('section');
  card.className = 'card wide';
  card.id = 'accessoriesCard';
  card.innerHTML = `
    <h2 data-i18n="accessories.admin.title"></h2>
    <label class="switch-row">
      <span>
        <strong data-i18n="accessories.admin.allow"></strong>
        <small data-i18n="accessories.admin.allowHint"></small>
      </span>
      <input type="checkbox" id="accessoriesToggle" class="switch" />
    </label>
    <label class="switch-row" id="accessoryResetRow">
      <span>
        <strong data-i18n="accessories.admin.reset"></strong>
        <small data-i18n="accessories.admin.resetHint"></small>
      </span>
      <input type="checkbox" id="accessoryResetToggle" class="switch" />
    </label>
    <p class="acc-admin-sub" data-i18n="accessories.admin.groups"></p>
    <div class="acc-admin-groups" id="accessoryGroups"></div>`;
  const main = document.querySelector('.admin-main');
  main.appendChild(card);
  const toggle = card.querySelector('#accessoriesToggle');
  const box = card.querySelector('#accessoryGroups');
  const reset = card.querySelector('#accessoryResetToggle');
  const resetRow = card.querySelector('#accessoryResetRow');
  toggle.addEventListener('change', () => save({ accessories: toggle.checked }));
  reset.addEventListener('change', () => save({ accessoryReset: reset.checked }));

  let shown = '';
  function render(s) {
    if (!('accessories' in s)) return;
    toggle.checked = Boolean(s.accessories);
    box.classList.toggle('off', !s.accessories);
    reset.checked = s.accessoryReset !== false;
    resetRow.classList.toggle('off', !s.accessories);
    const groups = s.accessoryGroups || [];
    const key = JSON.stringify(s.accessoryChoices.map((g) => g.id));
    if (key !== shown) {
      shown = key;
      box.replaceChildren(...s.accessoryChoices.map((g) => {
        const label = document.createElement('label');
        label.className = 'acc-admin-group';
        label.innerHTML = `<input type="checkbox" value="${g.id}"><span class="acc-admin-icon" aria-hidden="true">${g.icon}</span>
          <span class="acc-admin-name"></span><span class="acc-previews">${g.previews.slice(0, 3).map((src) => `<img src="${src}" alt="" loading="lazy">`).join('')}</span>`;
        label.querySelector('.acc-admin-name').textContent = g.label;
        label.querySelector('input').addEventListener('change', () => {
          const chosen = [...box.querySelectorAll('input:checked')].map((i) => i.value);
          save({ accessoryGroups: chosen });
        });
        return label;
      }));
    }
    box.querySelectorAll('input').forEach((i) => { i.checked = groups.includes(i.value); });
  }

  (window.ADMIN_PARTS = window.ADMIN_PARTS || []).push({ load: () => applyI18n(card), render });
})();
