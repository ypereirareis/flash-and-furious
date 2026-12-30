'use strict';

// Accessories module: faces found without a neural network, one accessory per face, the setting.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'accessories-'));
process.env.CONFIG_DIR = tmp;
const { def, settings } = require('../../../../../tests/unit/modules');
const acc = require('../..');
const faces = require('../../faces');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
settings.load();

const FIX = path.join(__dirname, '..', 'fixtures');
const raw = (img) => img.raw().toBuffer({ resolveWithObject: true });

test('faces: every face of a group photo, none on a plain picture', async () => {
  const three = await faces.detect(sharp, await raw(sharp(path.join(FIX, 'three-faces.jpg'))));
  assert.equal(three.length, 3);
  // three people side by side, upright, faces about a tenth of the photo wide
  const xs = three.map((f) => f.x).sort();
  assert.ok(xs[0] < 0.35 && xs[1] > 0.4 && xs[1] < 0.6 && xs[2] > 0.65, `x: ${xs}`);
  for (const f of three) {
    assert.ok(f.y > 0.1 && f.y < 0.35, `y ${f.y}`);
    assert.ok(f.size > 0.06 && f.size < 0.2, `size ${f.size}`);
    assert.ok(Math.abs(f.angle) < 10, `angle ${f.angle}`);
  }
  const eight = await faces.detect(sharp, await raw(sharp(path.join(FIX, 'eight-faces.jpg'))));
  assert.equal(eight.length, 8);
  const plain = await faces.detect(sharp, await raw(sharp({ create: { width: 1200, height: 800, channels: 3, background: '#6a8fb0' } })));
  assert.deepEqual(plain, []);
});

test('faces: the tilt of the heads (clockwise, in degrees)', async () => {
  for (const deg of [20, -20]) {
    const turned = await sharp(path.join(FIX, 'three-faces.jpg')).rotate(deg, { background: '#808080' }).toBuffer();
    const found = await faces.detect(sharp, await raw(sharp(turned)));
    assert.equal(found.length, 3, `${deg}°`);
    for (const f of found) assert.ok(Math.abs(f.angle - deg) < 10, `${deg}°: ${f.angle}`);
  }
});

test('faces: the same result whatever the size of the photo (screen version, full size)', async () => {
  const small = await faces.detect(sharp, await raw(sharp(path.join(FIX, 'three-faces.jpg')).resize(800)));
  const big = await faces.detect(sharp, await raw(sharp(path.join(FIX, 'three-faces.jpg')).resize(2400)));
  assert.equal(small.length, big.length);
  small.forEach((f, i) => assert.ok(Math.abs(f.x - big[i].x) < 0.01 && Math.abs(f.y - big[i].y) < 0.01, `face ${i}`));
});

test('drawings: every group has accessories, each one renders', async () => {
  for (const { id } of acc.GROUPS) {
    const list = acc.items(id);
    assert.ok(list.length >= 4, `${id}: ${list.length}`);
    for (const it of list) {
      const svg = fs.readFileSync(it.file, 'utf8');
      assert.match(svg, /viewBox="[-\d. ]+"/, it.id);
      const png = await sharp(Buffer.from(svg), { density: 72 }).png().toBuffer();
      assert.ok(png.length > 200, it.id);
    }
  }
  assert.deepEqual(acc.items('../etc'), []);
  assert.deepEqual(acc.items('nope'), []);
});

test('one accessory per face: shuffled, no repeat while there are enough, the same for a seed', () => {
  const n = acc.items('hats').length;
  const a = acc.assign(['hats'], n, 42);
  assert.equal(new Set(a).size, n, 'all different');
  assert.ok(a.every((id) => id.startsWith('hats/')));
  assert.deepEqual(acc.assign(['hats'], n, 42), a, 'same seed, same draw');
  assert.notDeepEqual(acc.assign(['hats'], n, 43), a);
  assert.equal(acc.assign(['hats'], n + 2, 1).length, n + 2, 'more faces than accessories: some again');
  // mix: one group after the other
  const mix = acc.assign(['hats', 'beards', 'animals'], 3, 5).map((id) => id.split('/')[0]);
  assert.equal(new Set(mix).size, 3);
  assert.deepEqual(acc.assign([], 3, 1), []);
});

test('overlay: each face its accessory, drawings made unique', () => {
  const list = [{ x: 0.3, y: 0.3, size: 0.1, angle: 10 }, { x: 0.7, y: 0.3, size: 0.2, angle: 0 }];
  const svg = acc.overlay(list, ['party/party-hat', 'party/party-hat'], 1000, 600);
  assert.equal((svg.match(/rotate\(-?[\d.]+ [\d.]+ [\d.]+\) translate/g) || []).length, 2, 'one per face');
  // the bigger face (nearer) drawn last
  assert.ok(svg.indexOf('rotate(0.00 700.0 180.0)') > svg.indexOf('rotate(10.00 300.0 180.0)'));
  const ids = [...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(acc.overlay(list, ['nope/x', null], 1000, 600).includes('rotate'), false);
});

test('photo step: faces found once, kept with the photo; nothing found, photo unchanged', async () => {
  const d = def('accessories');
  const img = await raw(sharp(path.join(FIX, 'three-faces.jpg')).removeAlpha());
  const data = { groups: ['hats'], seed: 3 };
  const out = await d.edit.make(data)(img);
  assert.equal(out.length, img.data.length);
  assert.equal(data.faces.length, 3, 'kept in the edit');
  assert.ok(!out.equals(img.data), 'hats drawn');
  // full size: the faces kept are used, not looked for again
  const kept = { groups: ['hats'], seed: 3, faces: [] };
  assert.ok((await d.edit.make(kept)(img)).equals(img.data));
});

test('settings: off by default, groups checked against the list, reset after each photo by default', async () => {
  const d = def('accessories');
  assert.equal(settings.get().accessories, false);
  assert.deepEqual(settings.get().accessoryGroups, acc.GROUPS.map((g) => g.id));
  assert.equal(settings.get().accessoryReset, true);
  assert.deepEqual(d.settings.sanitize({ accessories: 1, accessoryGroups: ['hats', 'nope', 'party'] }), { accessories: true, accessoryGroups: ['party', 'hats'], accessoryReset: true });
  assert.equal(d.settings.sanitize({ accessoryReset: 0 }).accessoryReset, false);
  assert.deepEqual(d.settingsPatch({ accessoryReset: false }), { patch: { accessoryReset: false } });
  assert.equal(d.settingsDto(settings.get()).accessoryReset, true);
  const added = [];
  const add = (k) => added.push(k);
  d.journalSettings({ accessories: true, accessoryGroups: ['hats'], accessoryReset: true }, { accessories: true, accessoryGroups: ['hats'], accessoryReset: false }, add);
  d.journalSettings({ accessories: true, accessoryGroups: ['hats'], accessoryReset: false }, { accessories: true, accessoryGroups: ['hats'], accessoryReset: true }, add);
  assert.deepEqual(added, ['accessories.journal.resetOff', 'accessories.journal.resetOn']);
  assert.ok(d.settingsPatch({ accessoryGroups: ['nope'] }).error);
  assert.ok(d.settingsPatch({ accessoryGroups: 'hats' }).error);
  assert.deepEqual(d.settingsPatch({ accessories: true, accessoryGroups: ['hats'] }), { patch: { accessories: true, accessoryGroups: ['hats'] } });
  const dto = d.settingsDto(settings.get());
  assert.equal(dto.accessoryChoices.length, acc.GROUPS.length);
  assert.ok(dto.accessoryChoices.every((g) => g.label && g.icon && g.previews.length));
});

test('photo taken now: the group chosen on the tablet, if allowed', () => {
  const d = def('accessories');
  const conf = { accessories: true, accessoryGroups: ['hats', 'pirates'], lang: 'en' };
  assert.equal(d.forShot({ ...conf, accessories: false }, { accessories: 'hats' }), null, 'off');
  assert.equal(d.forShot(conf, {}), null, 'none chosen');
  assert.equal(d.forShot(conf, { accessories: 'animals' }), null, 'not allowed');
  const hats = d.forShot(conf, { accessories: 'hats' });
  assert.deepEqual(hats.groups, ['hats']);
  assert.equal(typeof hats.seed, 'number');
  assert.deepEqual(d.forShot(conf, { accessories: 'mix' }).groups, ['hats', 'pirates']);
  assert.equal(d.journalDetail({ label: 'Hats', faces: [{}, {}] }).key, 'accessories.journal.many');
  assert.equal(d.journalDetail({ label: 'Hats', faces: [] }).key, 'accessories.journal.noFace');
});
