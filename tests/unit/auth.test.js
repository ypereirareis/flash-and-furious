'use strict';

// Password of the booth (server/auth.js): configuration, session tokens, public paths.
const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../../src/server/auth');

test('APP_PASSWORD is required; session length 12 h by default', () => {
  assert.throws(() => auth.configFromEnv({}), /APP_PASSWORD is required/);
  assert.throws(() => auth.configFromEnv({ APP_PASSWORD: '   ' }), /APP_PASSWORD is required/);
  assert.deepEqual(auth.configFromEnv({ APP_PASSWORD: 'secret' }), { password: 'secret', hours: 12 });
  assert.equal(auth.configFromEnv({ APP_PASSWORD: 'secret', SESSION_HOURS: '2' }).hours, 2);
  assert.equal(auth.configFromEnv({ APP_PASSWORD: 'secret', SESSION_HOURS: 'nope' }).hours, 12);
  assert.equal(auth.configFromEnv({ APP_PASSWORD: 'secret', SESSION_HOURS: '-1' }).hours, 12);
});

test('password: exact match only', () => {
  assert.ok(auth.passwordMatches('secret', 'secret'));
  assert.ok(!auth.passwordMatches('Secret', 'secret'));
  assert.ok(!auth.passwordMatches('', 'secret'));
  assert.ok(!auth.passwordMatches(undefined, 'secret'));
  assert.ok(!auth.passwordMatches({ length: 6 }, 'secret'));
});

test('session token: valid until it expires, cannot be extended or forged', () => {
  const key = auth.keyOf('secret');
  const now = Date.now();
  const expires = now + 12 * 3600 * 1000;
  const t = auth.token(key, expires);
  assert.equal(auth.verify(key, t, now), expires);
  assert.equal(auth.verify(key, t, expires + 1), null, 'expired');
  // later expiry with the old signature
  const [, sig] = t.split('.');
  assert.equal(auth.verify(key, `${expires + 3600 * 1000}.${sig}`, now), null, 'extended');
  // another password: every session is lost
  assert.equal(auth.verify(auth.keyOf('other'), t, now), null, 'password changed');
  for (const bad of [null, '', 'x', `${expires}`, `${expires}.`, `abc.${sig}`, `${t}x`]) assert.equal(auth.verify(key, bad, now), null, String(bad));
});

test('cookie header parsing', () => {
  assert.equal(auth.readCookie('a=1; ff_session=abc.def; b=2', 'ff_session'), 'abc.def');
  assert.equal(auth.readCookie('xff_session=1', 'ff_session'), null);
  assert.equal(auth.readCookie(undefined, 'ff_session'), null);
});

test('public paths: the login page and what it needs, nothing else', () => {
  for (const p of ['/login', '/api/login', '/api/session', '/style.css', '/themes.css', '/i18n.js', '/login.js', '/locales/fr.json']) assert.ok(auth.isPublic(p), p);
  for (const p of ['/', '/admin', '/slideshow', '/api/photos', '/api/settings', '/media/view/a.jpg', '/api/live.mjpeg', '/session.js', '/app.js']) {
    assert.ok(!auth.isPublic(p), p);
  }
});

test('back to the page asked for after login, on this server only', () => {
  assert.equal(auth.safeNext('/admin'), '/admin');
  assert.equal(auth.safeNext('/#gallery'), '/#gallery');
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '', undefined, 42]) assert.equal(auth.safeNext(bad), '/', String(bad));
});
