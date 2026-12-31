'use strict';

// Time of the app: the server's clock, corrected by the tablet's (server/clock.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const clock = require('../../src/server/clock');
const { timestamp } = require('../../src/server/photos');
const { today } = require('../../src/features/frames/render');

test.afterEach(() => clock.reset());

test('without a tablet time: the server clock', () => {
  assert.ok(Math.abs(clock.now() - Date.now()) < 50);
  for (const bad of [undefined, null, 'abc', '', NaN, Infinity, 0, Date.UTC(1970, 0, 2), Date.UTC(2023, 11, 31), Date.UTC(2101, 0, 1), {}]) {
    assert.equal(clock.learn(bad).used, false, String(bad));
  }
  assert.ok(Math.abs(clock.now() - Date.now()) < 50, 'refused times change nothing');
});

test('the tablet time is followed, also by photo names and frame dates', () => {
  const tablet = Date.now() + 3 * 24 * 3600 * 1000; // the server is 3 days late
  const r = clock.learn(tablet);
  assert.equal(r.used, true);
  assert.ok(Math.abs(r.gap - 3 * 24 * 3600 * 1000) < 50);
  assert.ok(Math.abs(clock.now() - tablet) < 50);
  assert.equal(timestamp().slice(0, 8), timestamp(new Date(tablet)).slice(0, 8));
  assert.equal(today('en-GB'), today('en-GB', tablet));
  assert.equal(today('fr-FR', new Date(2025, 5, 15, 12).getTime()), '15 juin 2025');
  assert.equal(clock.learn(String(tablet)).used, true, 'a number as text');
});

test('a big gap is told once an hour, a small one never', () => {
  assert.equal(clock.learn(Date.now() + 30 * 1000).warn, false, '30 s');
  assert.equal(clock.learn(Date.now() - 5 * 60 * 1000).warn, true, '5 min');
  assert.equal(clock.learn(Date.now() - 5 * 60 * 1000).warn, false, 'already told');
});

test('gap written out in minutes, hours or days', () => {
  assert.deepEqual(clock.gapText(-5 * 60000), { key: 'clock.minutes', vars: { n: 5 } });
  assert.deepEqual(clock.gapText(3 * 3600000), { key: 'clock.hours', vars: { n: 3 } });
  assert.deepEqual(clock.gapText(-400 * 24 * 3600000), { key: 'clock.days', vars: { n: 400 } });
});
