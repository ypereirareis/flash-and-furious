'use strict';

// Accessories module: chosen on the tablet, an accessory on each face of the photo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { fakeOnly, startServer, shoot, waitFullSize } = require('../../../../../tests/functional/helpers');
const faces = require('../../faces');

const PHOTO = path.join(__dirname, '..', 'fixtures', 'three-faces.jpg');
// mean difference of two images (grey, same small size), 0..255
async function difference(a, b) {
  const grey = (f) => sharp(f).rotate().resize(240, 160, { fit: 'fill' }).greyscale().raw().toBuffer();
  const [x, y] = await Promise.all([grey(a), grey(b)]);
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) sum += Math.abs(x[i] - y[i]);
  return sum / x.length;
}

let server;
test.before(async () => {
  server = await startServer('accessories');
  server.camera.photo(PHOTO);
});
test.after(() => server.stop());

test('off by default: the choice of an old tablet page is ignored', { skip: fakeOnly }, async () => {
  const s = await server.json('/api/settings');
  assert.equal(s.accessories, false);
  assert.equal(s.accessoryReset, true, 'the choice of the tablet is reset after each photo by default');
  const shot = await shoot(server, { accessories: 'hats' });
  assert.deepEqual(shot.errors, []);
  assert.ok(!shot.events.some((e) => e.type === 'phase' && e.phase === 'editing'), 'no processing');
});

test('chosen on the tablet: an accessory on each face, the same on the screen and full-size versions', { skip: fakeOnly }, async () => {
  await server.settings({ accessories: true, accessoryGroups: ['hats', 'beards'] });
  const shot = await shoot(server, { accessories: 'hats', label: 'Accessories (3 faces)' });
  assert.deepEqual(shot.errors, []);
  assert.ok(shot.events.some((e) => e.type === 'phase' && e.phase === 'editing' && e.message === 'Adding the accessories…'), 'tablet told');
  await waitFullSize(server, shot.photo.name);
  const final = path.join(server.photosDir, shot.photo.name);
  const original = path.join(server.originalsDir, shot.photo.name);
  assert.ok(fs.existsSync(original), 'original kept');
  assert.ok(await difference(final, original) > 1, 'accessories drawn');
  // the hats are where the heads are: above each face, the photo changed
  const found = await faces.detect(sharp, await sharp(original).raw().toBuffer({ resolveWithObject: true }));
  const { width, height } = await sharp(final).metadata();
  for (const f of found) {
    const box = { left: Math.round((f.x - f.size * 0.3) * width), top: Math.round((f.y - f.size * 0.45) * height), width: Math.round(f.size * 0.6 * width), height: Math.round(f.size * 0.2 * width) };
    const [a, b] = await Promise.all([final, original].map((p) => sharp(p).extract(box).raw().toBuffer()));
    let d = 0;
    for (let i = 0; i < a.length; i += 1) d += Math.abs(a[i] - b[i]);
    assert.ok(d / a.length > 20, `hat over the face at ${f.x.toFixed(2)}`);
  }
  // screen version and full size: the same accessories at the same places
  const view = await server.api(shot.photo.view);
  assert.ok(await difference(Buffer.from(await view.arrayBuffer()), final) < 4);
  const [last] = (await server.json('/api/journal?limit=1')).entries;
  assert.equal(last.message, 'Photo taken: Hats accessories (3 faces)');
});

test('mix and refused choices', { skip: fakeOnly }, async () => {
  await server.settings({ accessories: true, accessoryGroups: ['hats', 'beards'] });
  const mix = await shoot(server, { accessories: 'mix' });
  assert.ok(mix.events.some((e) => e.type === 'phase' && e.phase === 'editing'), 'mix applied');
  const [last] = (await server.json('/api/journal?limit=1')).entries;
  assert.equal(last.message, 'Photo taken: Mix accessories (3 faces)');
  const other = await shoot(server, { accessories: 'pirates' }); // not allowed in /admin
  assert.ok(!other.events.some((e) => e.type === 'phase' && e.phase === 'editing'), 'ignored');
  const next = await shoot(server, {}); // the next photo, the tablet back to "none"
  assert.ok(!next.events.some((e) => e.type === 'phase' && e.phase === 'editing'), 'nothing kept on the server');
  const kept = await server.settings({ accessoryReset: false });
  assert.equal(kept.accessoryReset, false);
  assert.equal((await server.json('/api/settings')).accessoryReset, false);
  assert.ok((await server.json('/api/journal?limit=5')).entries.some((e) => e.message === 'Accessories: reset after each photo off'));
  const bad = await server.api('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"accessoryGroups":["nope"]}' });
  assert.equal(bad.status, 400);
  assert.equal((await server.api('/api/accessories/hats/top-hat.svg')).status, 200);
  assert.equal((await server.api('/api/accessories/hats/nope.svg')).status, 404);
  // the drawings too ask for the password
  const anon = await fetch(`${server.url}/api/accessories/hats/top-hat.svg`);
  assert.equal(anon.status, 401);
});

test('switched off (not in FEATURES): no route, no setting, never applied', { skip: fakeOnly }, async () => {
  const off = await startServer('accessories-off', { env: { FEATURES: 'bw' } });
  try {
    off.camera.photo(PHOTO);
    assert.equal((await off.api('/api/accessories/hats/top-hat.svg')).status, 404);
    const s = await off.settings({ accessories: true });
    assert.ok(!('accessories' in s));
    const shot = await shoot(off, { accessories: 'hats' });
    assert.ok(!shot.events.some((e) => e.type === 'phase' && e.phase === 'editing'), 'no processing');
  } finally {
    await off.stop();
  }
});
