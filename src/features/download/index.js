'use strict';

/**
 * Download module: when allowed in /admin (off by default), the photos of the gallery can be
 * downloaded, one or several (chosen on the gallery), one JPEG file per photo.
 * The file sent is the photo's final file, byte for byte: the full-size version with its frame,
 * decorations, black & white or background, as computed after the shot (never the screen copy,
 * nor the untouched original of photos/originals/).
 * See server/features.js for how modules plug in.
 */

const fs = require('fs');

// the downloads of a device in a row make one journal entry, once it stops for this long
const JOURNAL_QUIET_MS = 5000;

module.exports = function download(core) {
  /** Downloads in progress per device: ip -> { count, timer }. */
  const batches = new Map();
  function journal(ip) {
    const b = batches.get(ip) || { count: 0, timer: null };
    b.count += 1;
    clearTimeout(b.timer);
    b.timer = setTimeout(() => {
      batches.delete(ip);
      core.journal.add('info', 'photo', b.count === 1 ? 'download.journal.one' : 'download.journal.many', { count: b.count, ip });
    }, JOURNAL_QUIET_MS);
    b.timer.unref();
    batches.set(ip, b);
  }

  function router() {
    const r = core.express.Router();
    r.get('/api/download/:name', async (req, res, next) => {
      try {
        if (!core.settings.get().download) return res.status(403).json({ error: core.tr('download.off') });
        const file = await core.finalPhoto(req.params.name);
        if (!file) return res.sendStatus(400);
        if (!fs.existsSync(file)) return res.sendStatus(404);
        // as is: no resizing, no new encoding
        res.download(file, req.params.name, { headers: { 'Cache-Control': 'no-store' }, dotfiles: 'deny' }, (err) => {
          if (!err) journal(req.ip);
          else if (!res.headersSent) res.sendStatus(err.code === 'ENOENT' ? 404 : 500);
        });
      } catch (e) {
        next(e);
      }
    });
    return r;
  }

  return {
    settings: {
      defaults: { download: false }, // photos downloadable from the gallery
      sanitize: (s) => ({ download: Boolean(s.download) }),
    },
    settingsDto: (conf) => ({ download: conf.download }),
    settingsPatch: (body) => ('download' in body ? { patch: { download: Boolean(body.download) } } : { patch: {} }),
    journalSettings(old, now, add) {
      if (now.download !== old.download) add(now.download ? 'download.journal.on' : 'download.journal.off');
    },

    router,

    ui: { css: ['download.css'], booth: ['booth.js'], admin: ['admin.js'] },
  };
};

module.exports.JOURNAL_QUIET_MS = JOURNAL_QUIET_MS;
