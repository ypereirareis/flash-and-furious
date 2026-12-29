'use strict';

/* Login page: the password of the booth, then back to the page that was asked for. */
(async () => {
  const next = new URLSearchParams(location.search).get('next') || '/';
  let info = {};
  try { info = await fetch('/api/session').then((r) => r.json()); } catch (_) { /* defaults */ }
  if (info.theme) document.documentElement.dataset.theme = info.theme;
  await loadLang(info.lang || 'en');
  if (info.authenticated) return location.replace(next);

  const form = document.getElementById('loginForm');
  const input = document.getElementById('password');
  const btn = document.getElementById('loginBtn');
  const error = document.getElementById('loginError');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    error.hidden = true;
    try {
      const r = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value, next }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) return location.replace(body.next || '/');
      error.textContent = body.error || t('auth.wrong');
    } catch (_) {
      error.textContent = t('auth.unreachable');
    }
    error.hidden = false;
    btn.disabled = false;
    input.select();
  });
})();
