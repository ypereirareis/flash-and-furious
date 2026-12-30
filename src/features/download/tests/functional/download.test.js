'use strict';

// Download module: the final photo of the gallery, byte for byte, when allowed in /admin.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { startServer, shoot, waitFullSize, waitFor, fakeOnly } = require('../../../../../tests/functional/helpers');
const { JOURNAL_QUIET_MS } = require('../..');

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const get = async (server, name) => {
  const res = await server.api(`/api/download/${encodeURIComponent(name)}`);
  return { res, body: Buffer.from(await res.arrayBuffer()) };
};

let server;
test.before(async () => { server = await startServer('download'); });
test.after(() => server.stop());

test('off by default: refused, the tablet is told', async () => {
  const shot = await shoot(server);
  assert.deepEqual(shot.errors, []);
  assert.equal((await server.json('/api/settings')).download, false);
  const { res } = await get(server, shot.photo.name);
  assert.equal(res.status, 403);
});

test('allowed: the final photo, byte for byte, as an attachment; journaled once per device', async () => {
  assert.equal((await server.settings({ download: true })).download, true);
  const shot = await shoot(server, { bw: true });
  await waitFullSize(server, shot.photo.name);
  const { res, body } = await get(server, shot.photo.name);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /image\/jpeg/);
  assert.match(res.headers.get('content-disposition'), new RegExp(`attachment; filename="${shot.photo.name}"`));
  // the edited full-size photo (not the original, not a screen copy), not encoded again
  const final = fs.readFileSync(path.join(server.photosDir, shot.photo.name));
  assert.equal(sha(body), sha(final));
  assert.notEqual(sha(body), sha(fs.readFileSync(path.join(server.photosDir, 'originals', shot.photo.name))));

  // several photos in a row: one journal entry, after a quiet moment
  assert.equal((await get(server, shot.photo.name)).res.status, 200);
  await waitFor(async () => (await server.json('/api/journal?limit=5')).entries.some((e) => /^2 photos downloaded from the device/.test(e.message)), {
    timeout: JOURNAL_QUIET_MS + 5000, what: 'the journal entry',
  });
});

test('a photo still being computed: sent once its full size is done', { skip: fakeOnly }, async () => {
  await server.settings({ download: true });
  const shot = await shoot(server, { bw: true });
  // asked right away, before the full-size version may exist
  const { res, body } = await get(server, shot.photo.name);
  assert.equal(res.status, 200);
  await waitFullSize(server, shot.photo.name);
  assert.equal(sha(body), sha(fs.readFileSync(path.join(server.photosDir, shot.photo.name))));
});

test('only the photos of the gallery: no path, hidden file, original or other file', async () => {
  await server.settings({ download: true });
  for (const name of ['../settings.json', 'originals/x.jpg', '.hidden.jpg', 'notes.txt']) {
    assert.equal((await get(server, name)).res.status, 400, name);
  }
  assert.equal((await server.api('/api/download/..%2F..%2Fetc%2Fpasswd')).status, 400);
  assert.equal((await get(server, '20000101_000000_000.jpg')).res.status, 404);
});

test('without a session: refused', async () => {
  const res = await fetch(`${server.url}/api/download/x.jpg`);
  assert.equal(res.status, 401);
});

test('switched off (not in FEATURES): no route, no setting', { skip: fakeOnly }, async () => {
  const off = await startServer('download-off', { env: { FEATURES: 'bw' } });
  try {
    assert.equal((await off.api('/api/download/x.jpg')).status, 404);
    assert.ok(!('download' in (await off.settings({ download: true }))));
  } finally {
    await off.stop();
  }
});
