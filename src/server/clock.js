'use strict';

/*
 * Time of the app: the server's clock, corrected by the time of the device that takes a photo.
 *
 * A Raspberry Pi has no battery-backed clock: without internet (e.g. as a Wi-Fi access point)
 * it starts again at the time it was switched off, or earlier. The tablet's clock is right, so
 * the page sends its time with each shot (clientTime, ms since 1970 UTC) and the gap is kept:
 * photo names, gallery dates, the date on the frames and the journal follow the tablet.
 * The system clock is never changed (it would need rights on the host).
 */

// times outside of these are a clock as wrong as the server's: ignored
const MIN_TIME = Date.UTC(2024, 0, 1);
const MAX_TIME = Date.UTC(2100, 0, 1);
// gap worth a line in the journal, at most once an hour
const WARN_GAP_MS = 2 * 60 * 1000;
const WARN_EVERY_MS = 60 * 60 * 1000;

let offset = 0; // client time − server time, ms
let warnedAt = -Infinity;

/** Time of the app, in ms since 1970 UTC. */
function now() {
  return Date.now() + offset;
}

/** A time sent by a page, or null when it cannot be trusted. */
function valid(clientTime) {
  const t = typeof clientTime === 'string' && clientTime.trim() !== '' ? Number(clientTime) : clientTime;
  return typeof t === 'number' && Number.isFinite(t) && t >= MIN_TIME && t < MAX_TIME ? Math.round(t) : null;
}

/**
 * Time of the device that takes a photo: the app's clock follows it.
 * @returns {{ used: boolean, gap: number, warn: boolean }} gap: client − server clock (ms);
 *   warn: a gap worth telling (the first time in an hour)
 */
function learn(clientTime) {
  const t = valid(clientTime);
  if (t === null) return { used: false, gap: offset, warn: false };
  offset = t - Date.now();
  const big = Math.abs(offset) >= WARN_GAP_MS;
  const warn = big && Date.now() - warnedAt >= WARN_EVERY_MS;
  if (warn) warnedAt = Date.now();
  return { used: true, gap: offset, warn };
}

/** Gap as a message for the journal: { key, vars } in minutes, hours or days. */
function gapText(ms) {
  const minutes = Math.round(Math.abs(ms) / 60000);
  if (minutes < 120) return { key: 'clock.minutes', vars: { n: minutes } };
  const hours = Math.round(minutes / 60);
  if (hours < 48) return { key: 'clock.hours', vars: { n: hours } };
  return { key: 'clock.days', vars: { n: Math.round(hours / 24) } };
}

/** Back to the server's clock (tests). */
function reset() {
  offset = 0;
  warnedAt = -Infinity;
}

module.exports = { now, learn, valid, gapText, reset, MIN_TIME, WARN_GAP_MS };
