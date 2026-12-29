'use strict';

/* Login page: the password of the booth, then back to the page that was asked for. */
(async () => {
  // back to the page asked for: a path of this server only (not "//other.site" nor "javascript:")
  let next = '/';
  try {
    const asked = new URL(new URLSearchParams(location.search).get('next') || '/', location.origin);
    // the #… of the page (/#gallery) is not sent to the server: the browser keeps it on /login after the redirect
    if (asked.origin === location.origin) next = asked.pathname + asked.search + (asked.hash || location.hash);
  } catch (_) { /* not a URL: home page */ }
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
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) return location.replace(next);
      error.textContent = body.error || t('auth.wrong');
    } catch (_) {
      error.textContent = t('auth.unreachable');
    }
    error.hidden = false;
    btn.disabled = false;
    input.select();
  });
})();
