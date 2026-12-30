'use strict';

/**
 * Face detection, without a neural network: pico (Markus et al., "Object detection with pixel
 * intensity comparisons organized in decision trees"), a cascade of small decision trees that
 * compare the brightness of two pixels; vendor/pico.js and vendor/facefinder (MIT).
 *
 * The cascade finds upright faces: the image is also scanned turned by a few angles, which finds
 * tilted heads and gives their tilt. Everything runs on a small grey copy of the photo, of a fixed
 * size, so the screen version and the full-size photo get the same faces.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// vendor/pico.js, as published (it defines a global "pico"): run in its own context
const pico = (() => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'vendor', 'pico.js'), 'utf8'), sandbox);
  return sandbox.pico;
})();
const classify = pico.unpack_cascade(new Int8Array(fs.readFileSync(path.join(__dirname, 'vendor', 'facefinder'))));

/** Longest side of the grey copy the faces are looked for in. */
const WORK_SIZE = 1024;
/** Tilts scanned (degrees): the cascade itself accepts about ±15°, so ±24° finds heads up to ~40°. */
const ANGLES = [-24, 0, 24];
/** Tilts tried around a face found, to measure its tilt. */
const FINE = [-36, -30, -24, -18, -12, -6, 0, 6, 12, 18, 24, 30, 36];
/** Confidence needed (sum of the scores of a face's detections; 5 in pico's examples). */
const MIN_SCORE = 20;

/** Grey copy (Uint8Array) turned by `deg` around its centre; outside the image: mid grey. */
function turn(grey, w, h, deg) {
  if (!deg) return grey;
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const cx = w / 2;
  const cy = h / 2;
  const out = new Uint8Array(w * h).fill(128);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      // pixel of the source that lands here (inverse rotation)
      const dx = x - cx;
      const dy = y - cy;
      const sx = Math.round(cx + dx * cos + dy * sin);
      const sy = Math.round(cy - dx * sin + dy * cos);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) out[y * w + x] = grey[sy * w + sx];
    }
  }
  return out;
}

/** Point (x, y) of the image turned by `deg`, back in the image as it is. */
function unturn(x, y, w, h, deg) {
  const a = (deg * Math.PI) / 180;
  const dx = x - w / 2;
  const dy = y - h / 2;
  return [w / 2 + dx * Math.cos(a) + dy * Math.sin(a), h / 2 - dx * Math.sin(a) + dy * Math.cos(a)];
}

/** Overlap of two square detections { x, y, size }: intersection over union. */
function iou(p, q) {
  const ox = Math.max(0, Math.min(p.x + p.size / 2, q.x + q.size / 2) - Math.max(p.x - p.size / 2, q.x - q.size / 2));
  const oy = Math.max(0, Math.min(p.y + p.size / 2, q.y + q.size / 2) - Math.max(p.y - p.size / 2, q.y - q.size / 2));
  const inter = ox * oy;
  return inter / (p.size * p.size + q.size * q.size - inter);
}

/**
 * Faces of a grey image (one byte per pixel, w × h).
 * @returns {{ x, y, size, angle, score }[]} centre and side of the face square in pixels, tilt
 *          in degrees (clockwise), best first
 */
function detectGrey(grey, w, h, { minScore = MIN_SCORE, angles = ANGLES } = {}) {
  const params = { shiftfactor: 0.1, scalefactor: 1.15, minsize: Math.max(20, Math.round(Math.min(w, h) * 0.04)), maxsize: Math.min(w, h) };
  const found = [];
  for (const deg of angles) {
    const image = { pixels: turn(grey, w, h, deg), nrows: h, ncols: w, ldim: w };
    // the detections of one angle are grouped first (the same face is found at several
    // positions and sizes), their scores added up
    const groups = pico.cluster_detections(pico.run_cascade(image, classify, params), 0.2);
    for (const [r, c, s, q] of groups) {
      const [x, y] = unturn(c, r, w, h, deg);
      found.push({ x, y, size: s, angle: deg, score: q });
    }
  }
  // the same face found at several angles: kept once, where it is found best
  found.sort((p, q) => q.score - p.score);
  const faces = [];
  for (const f of found) if (!faces.some((g) => iou(f, g) > 0.3)) faces.push(f);
  return faces.filter((f) => f.score >= minScore).map((f) => ({ ...f, angle: tilt(grey, w, h, f) }));
}

/**
 * Tilt of a face (degrees, clockwise): the cascade is tried on a small patch around it, turned
 * by each angle of FINE, at a few positions and sizes; the angles it answers best to, weighted
 * by its scores.
 */
function tilt(grey, w, h, face) {
  const half = Math.ceil(face.size * 0.9);
  const side = 2 * half + 1;
  const x0 = Math.round(face.x) - half;
  const y0 = Math.round(face.y) - half;
  const patch = new Uint8Array(side * side).fill(128);
  for (let y = 0; y < side; y += 1) {
    const sy = y0 + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < side; x += 1) {
      const sx = x0 + x;
      if (sx >= 0 && sx < w) patch[y * side + x] = grey[sy * w + sx];
    }
  }
  let sum = 0;
  let weight = 0;
  for (const deg of FINE) {
    const turned = turn(patch, side, side, deg);
    let best = 0;
    for (const k of [0.9, 1, 1.1]) {
      const s = face.size * k;
      const step = Math.max(1, face.size * 0.06);
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const r = half + dy * step;
          const c = half + dx * step;
          if (r - s / 2 < 1 || c - s / 2 < 1 || r + s / 2 > side - 2 || c + s / 2 > side - 2) continue;
          best = Math.max(best, classify(r, c, s, turned, side));
        }
      }
    }
    sum += best * deg;
    weight += best;
  }
  return weight ? -sum / weight : 0; // the patch is turned the other way to straighten the face
}

/**
 * Faces of a photo given as raw pixels ({ data, info } of sharp, any number of channels), in
 * proportions of the photo: { x, y, size } / width (y / height), angle in degrees.
 * @param {object} sharp the sharp module
 */
async function detect(sharp, { data, info }, opts) {
  const k = WORK_SIZE / Math.max(info.width, info.height);
  const w = Math.round(info.width * k);
  const h = Math.round(info.height * k);
  const grey = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .resize(w, h, { kernel: 'linear' })
    .greyscale()
    .raw()
    .toBuffer();
  return detectGrey(new Uint8Array(grey.buffer, grey.byteOffset, w * h), w, h, opts).map((f) => ({
    x: f.x / w, y: f.y / h, size: f.size / w, angle: Math.round(f.angle * 10) / 10, score: Math.round(f.score * 10) / 10,
  }));
}

module.exports = { detect, detectGrey, turn, WORK_SIZE, ANGLES, MIN_SCORE };
