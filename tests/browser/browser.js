'use strict';

/**
 * Headless Chromium driven over its DevTools protocol (WebSocket, built into Node 22): just what
 * the browser tests need, without a test framework or an npm package.
 *
 *   const browser = await launch();
 *   const page = await browser.page({ width: 1280, height: 800 });
 *   await page.goto(url); await page.click('#bwBtn'); await page.waitFor('document.title');
 *   await page.leave(() => page.click('#submit'));   // and waits for the page it leads to
 *   await browser.close();
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BINARIES = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A DevTools connection: send(method, params) -> result. */
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)), { once: true });
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (!m.id || !pending.has(m.id)) return;
    const { resolve, reject, method } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(`${method}: ${m.error.message}`));
    else resolve(m.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    id += 1;
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { send, close: () => ws.close() };
}

/** A tab: navigation, JavaScript in the page, clicks. */
function makePage(cdp) {
  /** Value of a JavaScript expression in the page (promises awaited). */
  async function evaluate(expression) {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  }
  /** Waits until the expression is truthy; returns its value. */
  async function waitFor(expression, { timeout = 15000, what = expression } = {}) {
    const end = Date.now() + timeout;
    let last;
    for (;;) {
      try {
        last = await evaluate(expression);
        if (last) return last;
      } catch (err) {
        last = err.message; // page being loaded
      }
      if (Date.now() > end) throw new Error(`timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
      await sleep(100);
    }
  }
  // a mark on the current document: gone once the next one (after redirects) has loaded
  const mark = () => evaluate('window.__leaving = true').catch(() => {});
  const loaded = (what) => waitFor('!window.__leaving && document.readyState === "complete"', { what });
  const page = {
    evaluate,
    waitFor,
    async goto(url) {
      await mark();
      await cdp.send('Page.navigate', { url });
      await loaded(`${url} to load`);
    },
    async reload() {
      await mark();
      await cdp.send('Page.reload', { ignoreCache: true });
      await loaded('the page to reload');
    },
    /** Waits for the page that an action of the current one leads to (form, link, redirect). */
    async leave(action) {
      await mark();
      await action();
      await loaded('the next page');
    },
    /** Clicks the element, once it is shown and enabled. */
    async click(selector) {
      const sel = JSON.stringify(selector);
      await waitFor(`(() => { const el = document.querySelector(${sel}); return el && !el.disabled && el.offsetParent !== null; })()`, { what: `${selector} to be clickable` });
      await evaluate(`document.querySelector(${sel}).click()`);
    },
    text: (selector) => evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent?.trim()`),
    path: () => evaluate('location.pathname + location.search + location.hash'),
    /** Script run in every page before its own (e.g. window.confirm answered). */
    addInitScript: (source) => cdp.send('Page.addScriptToEvaluateOnNewDocument', { source }),
    clearCookies: () => cdp.send('Network.clearBrowserCookies'),
    async screenshot(file) {
      const { data } = await cdp.send('Page.captureScreenshot');
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
  };
  return page;
}

/** Starts Chromium (headless, its own empty profile). */
async function launch() {
  const bin = BINARIES.find((b) => fs.existsSync(b));
  if (!bin) throw new Error(`Chromium not found (${BINARIES.join(', ')})`);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chromium-'));
  const proc = spawn(bin, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  // the DevTools address is printed on stderr
  const endpoint = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Chromium did not start: ${out.slice(-500)}`)), 30000);
    proc.stderr.on('data', (d) => {
      out += d;
      const m = out.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chromium exited (${code}): ${out.slice(-500)}`)); });
  });
  const http = endpoint.replace(/^ws:\/\/([^/]+)\/.*$/, 'http://$1');
  const control = await connect(endpoint); // the browser itself
  const pages = [];
  return {
    /** A new tab of this size, its page and network events enabled. */
    async page({ width = 1280, height = 800 } = {}) {
      const target = await (await fetch(`${http}/json/new?about:blank`, { method: 'PUT' })).json();
      const cdp = await connect(target.webSocketDebuggerUrl);
      pages.push(cdp);
      await cdp.send('Page.enable');
      await cdp.send('Network.enable');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const page = makePage(cdp);
      /** Closes the tab (its page stops listening to the server). */
      page.close = async () => {
        await control.send('Target.closeTarget', { targetId: target.id }).catch(() => {});
        cdp.close();
        pages.splice(pages.indexOf(cdp), 1);
      };
      return page;
    },
    /** Closes Chromium cleanly (all its processes), killed if it takes more than 5 s. */
    async close() {
      pages.forEach((p) => p.close());
      const exited = new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
      control.send('Browser.close').catch(() => {});
      const timer = setTimeout(() => proc.kill('SIGKILL'), 5000);
      await exited;
      clearTimeout(timer);
      control.close();
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

module.exports = { launch };
