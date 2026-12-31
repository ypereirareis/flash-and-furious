'use strict';

// The photos take the time of the tablet that shoots them (a Raspberry Pi without internet
// has a wrong clock): file names, gallery dates, journal. See server/clock.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fakeOnly, startServer, shoot, waitFullSize } = require('./helpers');

const DAY = 24 * 3600 * 1000;
const day = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

let server;
test.before(async () => {
  server = await startServer('clock');
});
test.after(() => server.stop());

test('no tablet time: the server clock', { skip: fakeOnly }, async () => {
  const shot = await shoot(server, { clientTime: 'not a time' });
  assert.deepEqual(shot.errors, []);
  assert.ok(shot.photo.name.startsWith(`flash-and-furious_${day(Date.now())}`), shot.photo.name);
  assert.ok(Math.abs(Date.parse(shot.photo.date) - Date.now()) < 60000);
});

test('the time of the tablet that shoots: name, gallery date, journal, also once edited', { skip: fakeOnly }, async () => {
  const tablet = Date.now() + 3 * DAY; // the server is 3 days late
  const shot = await shoot(server, { clientTime: tablet });
  assert.deepEqual(shot.errors, []);
  assert.ok(shot.photo.name.startsWith(`flash-and-furious_${day(tablet)}`), shot.photo.name);
  assert.ok(Math.abs(Date.parse(shot.photo.date) - tablet) < 60000, 'gallery date');
  // the last two entries: the gap, then the photo, both at the tablet time
  const entries = (await server.json('/api/journal?limit=2')).entries;
  assert.deepEqual(entries.map((e) => e.message).sort(), ['Photo taken', 'Server clock off by 3 days: the time of the tablet taking the photo is used']);
  assert.ok(entries.every((e) => Math.abs(e.at - tablet) < 60000), 'journal at the tablet time');

  // edited (black & white): screen version, then full size, both dated by the tablet
  const bw = await shoot(server, { clientTime: Date.now() + 3 * DAY, bw: true });
  assert.ok(bw.photo.name.startsWith(`flash-and-furious_${day(tablet)}`), bw.photo.name);
  await waitFullSize(server, bw.photo.name);
  const mtime = fs.statSync(path.join(server.photosDir, bw.photo.name)).mtimeMs;
  assert.ok(Math.abs(mtime - tablet) < 60000, 'full-size file dated by the tablet');
  const listed = (await server.json('/api/photos')).find((p) => p.name === bw.photo.name);
  assert.ok(Math.abs(Date.parse(listed.date) - tablet) < 60000, 'gallery after the full size');

  // a page without its time (old page): the last tablet time is kept
  const old = await shoot(server, {});
  assert.ok(old.photo.name.startsWith(`flash-and-furious_${day(tablet)}`), old.photo.name);
});
