'use strict';

// Password of the booth (APP_PASSWORD): required, asked on the tablet, /admin and the slideshow.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawn } = require('child_process');
const { ROOT, PASSWORD, fakeOnly, startServer } = require('./helpers');

test('without APP_PASSWORD the app does not start', async () => {
  const proc = spawn(process.execPath, [path.join(ROOT, 'src', 'server', 'index.js')], {
    cwd: ROOT, env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  proc.stderr.on('data', (d) => { err += d; });
  const code = await new Promise((resolve) => proc.on('exit', resolve));
  assert.equal(code, 1);
  assert.match(err, /APP_PASSWORD is required/);
});

test('password: nothing without it, everything with it', { skip: fakeOnly }, async () => {
  const server = await startServer('auth', { waitCamera: false });
  const anon = (p, opts = {}) => fetch(server.url + p, { redirect: 'manual', ...opts });
  try {
    // pages go to the login page, and come back after
    for (const page of ['/', '/admin', '/slideshow']) {
      const r = await anon(page, { headers: { accept: 'text/html' } });
      assert.equal(r.status, 302, page);
      assert.equal(r.headers.get('location'), `/login?next=${encodeURIComponent(page)}`);
    }
    // the API, the photos, live view, the events and the scripts answer 401
    for (const url of ['/api/status', '/api/settings', '/api/photos', '/api/journal', '/api/events', '/api/live.mjpeg', '/media/view/x.jpg', '/app.js', '/admin.js']) {
      assert.equal((await anon(url)).status, 401, url);
    }
    assert.equal((await anon('/api/shoot', { method: 'POST' })).status, 401);
    assert.equal((await anon('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"theme":"black"}' })).status, 401);

    // the login page and what it needs stay public
    for (const url of ['/login', '/login.js', '/style.css', '/themes.css', '/i18n.js', '/locales/fr.json']) assert.equal((await anon(url)).status, 200, url);
    const info = await (await anon('/api/session')).json();
    assert.equal(info.authenticated, false);
    assert.ok(info.lang && info.theme, 'language and colours of the login page');

    // wrong password: refused and written in the journal
    const wrong = await server.login('nope');
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('set-cookie'), null);

    // right password: a session of 12 h, sent back as an HttpOnly cookie
    const ok = await server.login(PASSWORD);
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie');
    assert.match(cookie, /^ff_session=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Max-Age=43200/);
    const body = await ok.json();
    assert.ok(Math.abs(body.expires - Date.now() - 12 * 3600 * 1000) < 60 * 1000);

    for (const page of ['/', '/admin', '/slideshow']) assert.equal((await server.api(page)).status, 200, page);
    assert.equal((await server.api('/api/settings')).status, 200);
    assert.equal((await server.json('/api/session')).authenticated, true);

    const journal = await server.json('/api/journal?limit=20');
    assert.ok(journal.entries.some((e) => /Wrong password/.test(e.message)), 'failed attempt in the journal');
    assert.ok(journal.entries.some((e) => /Logged in/.test(e.message)), 'login in the journal');

    // a forged or altered cookie is refused
    assert.equal((await anon('/api/settings', { headers: { cookie: `${server.cookie}x` } })).status, 401);
    assert.equal((await anon('/api/settings', { headers: { cookie: `ff_session=${Date.now() + 1e9}.${'a'.repeat(43)}` } })).status, 401);

    // log out: the browser drops the cookie, the journal tells it (not for a device that was not logged in)
    assert.equal((await anon('/api/logout', { method: 'POST' })).status, 200);
    assert.ok(!(await server.json('/api/journal?limit=20')).entries.some((e) => /Logged out/.test(e.message)));
    const out = await server.api('/api/logout', { method: 'POST' });
    assert.equal(out.status, 200);
    assert.match(out.headers.get('set-cookie') || '', /ff_session=;.*Expires=Thu, 01 Jan 1970/i);
    const after = await server.json('/api/journal?limit=20');
    assert.ok(after.entries.some((e) => /Logged out/.test(e.message)), 'logout in the journal');
  } finally {
    await server.stop();
  }
});

test('the session survives a restart, not a password change', { skip: fakeOnly }, async () => {
  const first = await startServer('auth-restart', { waitCamera: false });
  const { cookie } = first;
  await first.stop();
  const same = await startServer('auth-restart', { dirs: first.dirs, waitCamera: false });
  const ask = (s) => fetch(`${s.url}/api/settings`, { headers: { cookie } }).then((r) => r.status);
  try {
    assert.equal(await ask(same), 200, 'same password: still logged in');
  } finally {
    await same.stop();
  }
  const changed = await startServer('auth-restart', { dirs: first.dirs, waitCamera: false, env: { APP_PASSWORD: 'another-one' } });
  try {
    assert.equal(await ask(changed), 401, 'password changed: logged out');
    assert.equal((await changed.api('/api/settings')).status, 200, 'logged in again with the new password');
  } finally {
    await changed.stop();
  }
});

test('login attempts are limited per device', { skip: fakeOnly }, async () => {
  const server = await startServer('auth-limit', { waitCamera: false });
  try {
    let last;
    for (let i = 0; i < 11; i++) last = await server.login('nope');
    assert.equal(last.status, 429);
    assert.equal((await server.login(PASSWORD)).status, 429, 'even with the right password, for a while');
  } finally {
    await server.stop();
  }
});
