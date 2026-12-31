'use strict';

// What only shows in the browser: the tablet page and the login page, in headless Chromium
// (tests/browser/browser.js), against a server with the fake camera (tests/functional/helpers.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { WORK, PASSWORD, startServer, waitFor } = require('../functional/helpers');
const { launch } = require('./browser');

let server;
let browser;
let page;
test.before(async () => {
  server = await startServer('browser');
  browser = await launch();
});
// a new tab for each test (the session cookie is shared by the tabs)
test.beforeEach(async () => {
  page = await browser.page({ width: 1280, height: 800 });
});
test.after(async () => {
  if (browser) await browser.close();
  if (server) await server.stop();
});
// on a failure, what the page looked like (kept with --keep); then the tab is closed
test.afterEach(async (t) => {
  if (!page) return;
  if (!t.passed) {
    fs.mkdirSync(path.join(WORK, 'screens'), { recursive: true });
    await page.screenshot(path.join(WORK, 'screens', `${t.name.replace(/[^\w]+/g, '-')}.png`)).catch(() => {});
  }
  await page.close();
  page = null;
});

const lastPhotoEntry = async () => (await server.json('/api/journal?limit=10')).entries.find((e) => e.message.startsWith('Photo taken'));
/** Logs in on the login page the browser was sent to. */
async function logIn() {
  await page.waitFor('document.getElementById("loginForm")', { what: 'the login page' });
  await page.call((password) => { document.getElementById('password').value = password; }, PASSWORD);
  await page.leave(() => page.evaluate("document.getElementById('loginForm').requestSubmit()"));
}
/** Tablet page loaded, camera seen; { fresh: true }: choices of the earlier tests forgotten. */
async function booth({ fresh = false } = {}) {
  await page.goto(`${server.url}/`);
  if (fresh) {
    await page.evaluate('localStorage.clear()');
    await page.reload();
  }
  await page.waitFor('!document.getElementById("shootBtn").disabled', { what: 'the shutter to be ready' });
}
/** Presses the shutter; the photo's journal entry, once the tablet is free again. */
async function shoot() {
  const before = (await lastPhotoEntry())?.id || 0;
  await page.click('#shootBtn');
  const entry = await waitFor(async () => {
    const e = await lastPhotoEntry();
    return e && e.id > before && e;
  }, { timeout: 60000, what: 'the photo in the journal' });
  await page.waitFor('!busy && !document.getElementById("shootBtn").disabled', { timeout: 30000, what: 'the tablet to be free' });
  return entry;
}

test('login: back to the page asked for, its #gallery included', async () => {
  await page.goto(`${server.url}/admin`);
  assert.equal(await page.path(), '/login?next=%2Fadmin');
  await logIn();
  assert.equal(await page.path(), '/admin');

  // logged out, from a blank page (the admin page would go to the login page by itself)
  await page.goto('about:blank');
  await page.clearCookies();
  await page.goto(`${server.url}/#gallery`);
  await logIn();
  assert.equal(await page.path(), '/#gallery');
  await page.waitFor('document.getElementById("view-gallery").classList.contains("active")', { what: 'the gallery' });
});

test('black & white: easy to see when on, sent with the photo, kept on the tablet', async () => {
  await booth({ fresh: true });
  const look = () => page.evaluate(`({
    active: document.getElementById('bwBtn').classList.contains('active'),
    pressed: document.getElementById('bwBtn').getAttribute('aria-pressed'),
    label: document.getElementById('bwBtn').textContent.trim(),
    badge: !document.querySelector('.bw-badge').hidden,
    live: document.body.classList.contains('bw'),
  })`);
  await page.waitFor("document.getElementById('bwBtn').textContent.trim() === 'Black & white'", { what: 'the texts' });
  assert.deepEqual(await look(), { active: false, pressed: 'false', label: 'Black & white', badge: false, live: false });
  await page.click('#bwBtn');
  assert.deepEqual(await look(), { active: true, pressed: 'true', label: 'B&W on', badge: true, live: true });
  // the tick in the corner and the white button
  assert.equal(await page.evaluate("getComputedStyle(document.getElementById('bwBtn'), '::after').content"), '"✓"');
  await page.waitFor("getComputedStyle(document.getElementById('bwBtn')).backgroundColor === 'rgb(255, 255, 255)'", { timeout: 2000, what: 'a white button' });

  assert.equal((await shoot()).message, 'Photo taken: black & white');
  await page.reload();
  await page.waitFor('document.getElementById("bwBtn").classList.contains("active")', { what: 'the choice kept' });
  await page.click('#bwBtn');
  assert.deepEqual(await look(), { active: false, pressed: 'false', label: 'Black & white', badge: false, live: false });
  assert.equal((await shoot()).message, 'Photo taken');
});

test('accessories: chosen for the next photo only, kept if the shot cannot start; kept with the option off', async () => {
  await server.settings({ accessories: true, accessoryGroups: ['hats', 'pirates'], accessoryReset: true });
  await booth({ fresh: true });
  await page.waitFor('!document.getElementById("accBtn").hidden', { what: 'the accessories button' });
  const label = () => page.text('#accBtn .acc-label');
  const pick = async (name) => {
    await page.click('#accBtn');
    const tile = (n) => [...document.querySelectorAll('.acc-tile')].some((b) => b.textContent.includes(n));
    await page.waitFor(tile, { args: [name], what: `the ${name} tile` });
    assert.equal(await page.evaluate("document.querySelectorAll('.acc-tile').length"), 4, 'None, the 2 groups, Mix');
    await page.call((n) => [...document.querySelectorAll('.acc-tile')].find((b) => b.textContent.includes(n)).click(), name);
    await page.waitFor((n) => document.querySelector('#accBtn .acc-label').textContent === n, { args: [name], what: `${name} chosen` });
  };

  // reset after each photo (the default)
  await pick('Hats');
  assert.equal(await page.evaluate("document.getElementById('accBtn').classList.contains('active')"), true);
  assert.match((await shoot()).message, /^Photo taken: Hats accessories/);
  assert.equal(await label(), 'Accessories', 'back to none');
  assert.equal((await shoot()).message, 'Photo taken', 'the next photo without');

  // the shot cannot start: the choice is kept for the next try
  await pick('Pirates');
  await page.evaluate(`(() => {
    const real = window.fetch;
    window.fetch = (url, o) => (String(url).includes('/api/shoot')
      ? Promise.resolve(new Response('{"error":"No camera"}', { status: 503, headers: { 'content-type': 'application/json' } }))
      : real(url, o));
  })()`);
  await page.click('#shootBtn');
  await page.waitFor('!busy');
  assert.equal(await label(), 'Pirates', 'kept');

  // option off in /admin: the choice stays from one photo to the next, also after a reload
  await server.settings({ accessoryReset: false });
  await page.reload();
  await page.waitFor('!document.getElementById("shootBtn").disabled');
  await pick('Hats');
  assert.match((await shoot()).message, /^Photo taken: Hats accessories/);
  assert.equal(await label(), 'Hats', 'kept after the photo');
  await page.reload();
  await page.waitFor('document.querySelector("#accBtn .acc-label").textContent === "Hats"', { what: 'the choice kept after a reload' });
  assert.match((await shoot()).message, /^Photo taken: Hats accessories/);
  await server.settings({ accessories: false, accessoryReset: true });
});

test('photo dated by the tablet: its clock is sent with the shot', async () => {
  await booth({ fresh: true });
  // the tablet is 3 days ahead of the server
  await page.evaluate(`(() => { const real = Date.now; const gap = 3 * 24 * 3600 * 1000; Date.now = () => real() + gap; })()`);
  await shoot();
  const [photo] = await server.json('/api/photos');
  const expected = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  const day = `${expected.getFullYear()}${String(expected.getMonth() + 1).padStart(2, '0')}${String(expected.getDate()).padStart(2, '0')}`;
  assert.ok(photo.name.startsWith(`flash-and-furious_${day}`), photo.name);
});

test('log out: confirmed, then back to the login page of this page', async () => {
  await page.addInitScript('window.confirm = () => true;');
  await booth();
  await page.leave(() => page.click('[data-logout]'));
  assert.equal(await page.path(), '/login?next=%2F');
  const status = await page.evaluate("fetch('/api/status').then((r) => r.status)");
  assert.equal(status, 401, 'session closed');
});
