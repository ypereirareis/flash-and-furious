'use strict';

/**
 * Accessories module: hats, beards, glasses… on the faces of the photo. The guests choose a group
 * of accessories on the tablet (among those allowed in /admin); every face found on the photo gets
 * one accessory of the group, drawn at its size and tilt.
 *
 * Faces are found without a neural network (see faces.js). The accessories are SVG drawings of
 * art/<group>/<name>.svg, in "face units": the square the face is found in goes from (0, 0) to
 * (100, 100), eyes at about (30, 41) and (70, 41), mouth at y 79, chin at y 105, top of the skull
 * at y -15 (see README.md). Adding one = dropping a file in a group's folder.
 * See server/features.js for how modules plug in.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const faces = require('./faces');

const ART_DIR = path.join(__dirname, 'art');
/** Groups, in the order of the tablet, with their icon. A folder of art/ not listed: not shown. */
const GROUPS = [
  { id: 'party', icon: '🎉' },
  { id: 'heroes', icon: '🦸' },
  { id: 'beards', icon: '🧔' },
  { id: 'glasses', icon: '🤓' },
  { id: 'hats', icon: '🎩' },
  { id: 'animals', icon: '🐱' },
  { id: 'pirates', icon: '🏴‍☠️' },
  { id: 'royal', icon: '👑' },
  { id: 'christmas', icon: '🎄' },
  { id: 'halloween', icon: '🎃' },
  { id: 'newyear', icon: '🥂' },
];
/** A bit of every allowed group. */
const MIX = 'mix';
const MIX_ICON = '🎲';

/** Accessories of a group: [{ id: "group/name", file }], by name. */
function items(group) {
  if (!GROUPS.some((g) => g.id === group)) return [];
  let names = [];
  try {
    names = fs.readdirSync(path.join(ART_DIR, group)).filter((f) => /^[\w-]+\.svg$/.test(f)).sort();
  } catch (_) {
    return [];
  }
  return names.map((f) => ({ id: `${group}/${f.slice(0, -4)}`, file: path.join(ART_DIR, group, f) }));
}

/** Groups with at least one accessory. */
const groupIds = () => GROUPS.map((g) => g.id).filter((id) => items(id).length);

/** Drawing of an accessory: { viewBox, inner } (inner: what is inside its <svg>). */
const drawings = new Map();
function drawing(file) {
  if (!drawings.has(file)) {
    const src = fs.readFileSync(file, 'utf8');
    const vb = src.match(/viewBox="([^"]+)"/);
    drawings.set(file, { viewBox: vb ? vb[1] : '0 0 100 100', inner: src.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '') });
  }
  return drawings.get(file);
}

/** Pseudo-random numbers from a seed (mulberry32): the same photo always gets the same draw. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Accessory of each face: the accessories of the groups, shuffled, one after the other (no
 * accessory twice while there are enough). Mix: one group after the other, so the faces get
 * different kinds of accessories.
 * @returns {string[]} accessory ids, one per face
 */
function assign(groups, count, seed) {
  const rnd = random(seed);
  const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  let pool;
  if (groups.length === 1) pool = shuffle(items(groups[0]).map((it) => it.id));
  else {
    // mix: a shuffled accessory of each group in turn, the groups in a shuffled order
    const lists = shuffle(groups).map((g) => shuffle(items(g).map((it) => it.id)));
    pool = [];
    for (let i = 0; lists.some((l) => i < l.length); i += 1) for (const l of lists) if (i < l.length) pool.push(l[i]);
  }
  if (!pool.length) return [];
  return Array.from({ length: count }, (_, i) => pool[i % pool.length]);
}

/** File of an accessory id ("group/name"), or null. */
function fileOf(id) {
  const [group] = String(id).split('/');
  const found = items(group).find((it) => it.id === id);
  return found ? found.file : null;
}

/**
 * SVG laid over a photo of width × height: each face's accessory, at its place, size and tilt.
 * The smallest faces first: the nearest people (bigger faces) are drawn over the others.
 * @param {{ x, y, size, angle }[]} list faces in proportions of the photo (see faces.detect)
 * @param {string[]} ids accessory of each face
 */
function overlay(list, ids, width, height) {
  const order = list.map((f, i) => ({ f, id: ids[i] })).filter((o) => o.id).sort((a, b) => a.f.size - b.f.size);
  const parts = order.map(({ f, id }, n) => {
    const file = fileOf(id);
    if (!file) return '';
    const k = (f.size * width) / 100; // pixels per face unit
    const cx = f.x * width;
    const cy = f.y * height;
    // ids of the drawing made unique: the same accessory may be on several faces
    const inner = drawing(file).inner.replace(/id="([\w-]+)"/g, `id="a${n}-$1"`).replace(/url\(#([\w-]+)\)/g, `url(#a${n}-$1)`);
    return `<g transform="rotate(${f.angle.toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)}) translate(${(cx - 50 * k).toFixed(1)} ${(cy - 50 * k).toFixed(1)}) scale(${k.toFixed(4)})">${inner}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`;
}

/**
 * Step of photo.process ("pixels" stage): finds the faces, then lays the accessories on them.
 * The faces found the first time (screen version) are kept in the photo's edit (`data.faces`),
 * saved with it: the full-size version gets the same accessories at the same places, without
 * looking for the faces again.
 */
function step(data) {
  return async ({ data: pixels, info }) => {
    if (!Array.isArray(data.faces)) data.faces = await faces.detect(sharp, { data: pixels, info });
    const ids = assign(data.groups, data.faces.length, data.seed);
    if (!ids.length) return pixels;
    const svg = overlay(data.faces, ids, info.width, info.height);
    return sharp(pixels, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .composite([{ input: Buffer.from(svg) }])
      .removeAlpha()
      .raw()
      .toBuffer();
  };
}

module.exports = function accessories(core) {
  const label = (id) => core.tr(id === MIX ? 'accessories.mix' : `accessories.groups.${id}`);
  /** Groups the guests may choose from: allowed in /admin and present. */
  const allowed = (conf) => groupIds().filter((id) => (conf.accessoryGroups || []).includes(id));

  function router() {
    const r = core.express.Router();
    // drawing of an accessory, for the choice on the tablet
    r.get('/api/accessories/:group/:name.svg', (req, res) => {
      const file = fileOf(`${req.params.group}/${req.params.name}`);
      if (!file) return res.sendStatus(404);
      res.type('svg').sendFile(file);
    });
    return r;
  }

  return {
    settings: {
      defaults: {
        accessories: false, // the guests may add accessories to the faces
        accessoryGroups: GROUPS.map((g) => g.id), // the groups they choose from
        accessoryReset: true, // the choice of the tablet is only for the next photo
      },
      sanitize: (s) => ({
        accessories: Boolean(s.accessories),
        accessoryGroups: Array.isArray(s.accessoryGroups)
          ? GROUPS.map((g) => g.id).filter((id) => s.accessoryGroups.includes(id))
          : GROUPS.map((g) => g.id),
        accessoryReset: s.accessoryReset === undefined ? true : Boolean(s.accessoryReset),
      }),
    },
    settingsDto: (conf) => ({
      accessories: conf.accessories,
      accessoryGroups: conf.accessoryGroups,
      accessoryReset: conf.accessoryReset,
      // every group, for /admin; the tablet shows the allowed ones
      accessoryChoices: groupIds().map((id) => ({
        id,
        icon: GROUPS.find((g) => g.id === id).icon,
        label: label(id),
        previews: items(id).map((it) => `/api/accessories/${it.id}.svg`),
      })),
      accessoryMix: { id: MIX, icon: MIX_ICON, label: label(MIX) },
    }),
    settingsPatch(body) {
      const patch = {};
      if ('accessories' in body) patch.accessories = Boolean(body.accessories);
      if ('accessoryReset' in body) patch.accessoryReset = Boolean(body.accessoryReset);
      if ('accessoryGroups' in body) {
        if (!Array.isArray(body.accessoryGroups) || body.accessoryGroups.some((id) => !groupIds().includes(id))) {
          return { error: core.tr('accessories.unknownGroup') };
        }
        patch.accessoryGroups = body.accessoryGroups;
      }
      return { patch };
    },
    journalSettings(old, now, add) {
      if (now.accessories !== old.accessories) add(now.accessories ? 'accessories.journal.on' : 'accessories.journal.off');
      if (now.accessoryReset !== old.accessoryReset) add(now.accessoryReset ? 'accessories.journal.resetOn' : 'accessories.journal.resetOff');
      if (String(now.accessoryGroups) !== String(old.accessoryGroups)) {
        add('accessories.journal.groups', { groups: now.accessoryGroups.map(label).join(', ') || '—' });
      }
    },

    router,

    // the group chosen on the tablet: { accessories: "pirates" | "mix" } in the shot request
    forShot(conf, request) {
      if (!conf.accessories || !request || typeof request.accessories !== 'string') return null;
      const ok = allowed(conf);
      const choice = request.accessories;
      const groups = choice === MIX ? ok : ok.filter((id) => id === choice);
      if (!groups.length) return null;
      return { choice, label: label(choice), groups, seed: Math.floor(Math.random() * 2 ** 31) };
    },
    // on the people: before the frame and the decorations, after the green screen (same stage)
    edit: { stage: 'pixels', make: step },
    order: 10,
    step: { icon: '🎩', key: 'accessories.applying', priority: 30 },
    journalDetail(data) {
      const n = Array.isArray(data.faces) ? data.faces.length : null;
      const key = n === null ? 'withGroup' : n === 0 ? 'noFace' : n === 1 ? 'one' : 'many';
      return { key: `accessories.journal.${key}`, vars: { group: data.label, count: n } };
    },

    ui: { css: ['accessories.css'], booth: ['booth.js'], admin: ['admin.js'] },
  };
};

module.exports.GROUPS = GROUPS; // for the tests
module.exports.items = items;
module.exports.assign = assign;
module.exports.overlay = overlay;
module.exports.MIX = MIX;
