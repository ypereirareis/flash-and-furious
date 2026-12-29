'use strict';

/**
 * Password of the booth: a minimal access protection for the tablet, /admin and the slideshow
 * (the same password for all of them), set with APP_PASSWORD, which is required.
 *
 * Once the password is typed on a device, it gets a session cookie valid for SESSION_HOURS
 * (12 h by default): then the password is asked again. The cookie holds its expiry time and a
 * signature (HMAC) made with a key derived from the password: it cannot be extended or forged
 * without the password, and changing the password logs every device out. Nothing is kept on
 * the server, so a restart does not log the devices out.
 *
 * Without a valid session: pages redirect to /login, everything else answers 401.
 * The login page and what it needs (styles, translations, theme colours) stay public.
 */

const crypto = require('crypto');

const COOKIE = 'ff_session';
const DEFAULT_HOURS = 12;

// What the login page needs, without a session
const PUBLIC_PATHS = new Set([
  '/login', '/login.html', '/login.js', '/login.css', '/style.css', '/themes.css', '/i18n.js',
  '/api/login', '/api/session',
]);
const PUBLIC_PREFIXES = ['/locales/', '/flags/'];

/** Password and session length from the environment; throws when APP_PASSWORD is missing. */
function configFromEnv(env = process.env) {
  const password = env.APP_PASSWORD || '';
  if (!password.trim()) {
    throw new Error('APP_PASSWORD is required: set the password of the tablet, /admin and the slideshow in .env');
  }
  const hours = Number(env.SESSION_HOURS);
  return { password, hours: Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24 * 30) : DEFAULT_HOURS };
}

// scrypt: a slow key derivation, so that a password cannot be found by trying many quickly
const scrypt = (value, salt) => crypto.scryptSync(String(value), salt, 32);

/**
 * Password check: (given) => true when it is the password. The password is only kept derived
 * (random salt); the attempt is derived the same way and compared in constant time.
 */
function passwordChecker(password) {
  const salt = crypto.randomBytes(16);
  const expected = scrypt(password, salt);
  return (given) => typeof given === 'string' && given.length <= 1024 && crypto.timingSafeEqual(scrypt(given, salt), expected);
}

/** Signing key of the sessions, derived from the password: the same after a restart. */
function keyOf(password) {
  return scrypt(password, 'flash-and-furious-session');
}

function sign(key, expires) {
  return crypto.createHmac('sha256', key).update(String(expires)).digest('base64url');
}

/** Session token: "<expiry in ms>.<signature>". */
function token(key, expires) {
  return `${expires}.${sign(key, expires)}`;
}

/** Expiry time of a valid, unexpired token, or null. */
function verify(key, value, now = Date.now()) {
  const m = /^(\d{10,16})\.([\w-]{43})$/.exec(value || '');
  if (!m) return null;
  const expected = Buffer.from(sign(key, m[1]));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  const expires = Number(m[1]);
  return expires > now ? expires : null;
}

function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const isPublic = (p) => PUBLIC_PATHS.has(p) || PUBLIC_PREFIXES.some((prefix) => p.startsWith(prefix));

/**
 * @param {object} o
 * @param {string} o.password
 * @param {number} o.hours        session length
 * @param {function} o.onLogin    (req) called after a successful login (journal)
 * @param {function} o.onFailure  (req) called after a wrong password (journal)
 * @param {function} o.onLogout   (req) called after a logout (journal)
 * @param {function} o.message    (key) translated message for the JSON answers
 * @param {function} o.publicInfo () what the login page shows before the login: { lang, theme }
 */
function create({ password, hours, onLogin = () => {}, onFailure = () => {}, onLogout = () => {}, message = (k) => k, publicInfo = () => ({}), express, rateLimit }) {
  const key = keyOf(password);
  const passwordMatches = passwordChecker(password);
  const maxAge = Math.round(hours * 3600 * 1000);

  const session = (req) => verify(key, readCookie(req.headers.cookie, COOKIE));

  function middleware(req, res, next) {
    if (isPublic(req.path) || session(req)) return next();
    // a page (/, /admin, /slideshow…): no file extension, outside of the API and the images
    const page = req.method === 'GET' && !/^\/(api|media|features)\//.test(req.path) && /^[^.]*(\.html)?$/.test(req.path.split('/').pop());
    if (page) return res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`);
    return res.status(401).json({ error: message('auth.required'), auth: 'required' });
  }

  function router() {
    const r = express.Router();
    // a few attempts per device: the password cannot be guessed by trying
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) => res.status(429).json({ error: message('auth.tooMany') }),
    });

    r.post('/api/login', limiter, (req, res) => {
      if (!passwordMatches(req.body && req.body.password)) {
        onFailure(req);
        return res.status(401).json({ error: message('auth.wrong') });
      }
      const expires = Date.now() + maxAge;
      res.cookie(COOKIE, token(key, expires), { httpOnly: true, sameSite: 'strict', path: '/', maxAge });
      onLogin(req);
      res.json({ ok: true, expires });
    });

    r.post('/api/logout', (req, res) => {
      if (session(req)) onLogout(req); // a device not logged in has nothing to log out of: not journaled
      res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', path: '/' });
      res.json({ ok: true });
    });

    // public: is this device logged in, until when, and the login page's language and colours
    r.get('/api/session', (req, res) => {
      const expires = session(req);
      res.json({ authenticated: Boolean(expires), expires: expires || null, ...publicInfo() });
    });

    return r;
  }

  return { middleware, router, session };
}

module.exports = { create, configFromEnv, passwordChecker, keyOf, token, verify, readCookie, isPublic, COOKIE, DEFAULT_HOURS };
