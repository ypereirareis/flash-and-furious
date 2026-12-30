'use strict';

// Download module: its setting (off by default) and the journal entries of /admin.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'download-'));
process.env.CONFIG_DIR = tmp;
const { def, settings } = require('../../../../../tests/unit/modules');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
settings.load();

test('setting: off by default, a plain on/off', async () => {
  const d = def('download');
  assert.equal(settings.get().download, false);
  assert.deepEqual(d.settings.sanitize({ download: 'yes' }), { download: true });
  assert.deepEqual(d.settings.sanitize({}), { download: false });
  assert.deepEqual(d.settingsPatch({ download: 1 }), { patch: { download: true } });
  assert.deepEqual(d.settingsPatch({ other: true }), { patch: {} });
  assert.deepEqual(d.settingsDto({ download: true, theme: 'night' }), { download: true });
});

test('journal of the setting: on, off, unchanged', () => {
  const d = def('download');
  const keys = [];
  const add = (k) => keys.push(k);
  d.journalSettings({ download: false }, { download: true }, add);
  d.journalSettings({ download: true }, { download: false }, add);
  d.journalSettings({ download: true }, { download: true }, add);
  assert.deepEqual(keys, ['download.journal.on', 'download.journal.off']);
});

test('screens: its files exist', () => {
  for (const f of [...def('download').ui.css, ...def('download').ui.booth, ...def('download').ui.admin]) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'public', f)), f);
  }
});
