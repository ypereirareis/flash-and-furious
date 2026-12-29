'use strict';

/**
 * Session of the booth (password, see server/auth.js), on every page but /login: when the
 * session has expired (12 h by default) or the password has changed, back to the login page.
 * Checked on every API answer (401), and every 30 s for what does not go through fetch
 * (event stream, live view, images).
 */
(() => {
  const toLogin = () => location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`);
  const fetch0 = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const r = await fetch0(...args);
    if (r.status === 401) toLogin();
    return r;
  };
  const check = () => fetch0('/api/session')
    .then((r) => r.json())
    .then((s) => { if (!s.authenticated) toLogin(); })
    .catch(() => { /* server unreachable: the page shows it */ });
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
