'use strict';

// Dev-only: checks the deployed demo site, `npm run live-check -- <url>`. Never built into dist/.
// It loads the landing page, the 9 location x size banners, the broken row, the failing image and the phone
// layout in headless Chrome (clean profile, cache off, the real Enabler and GSAP from Google), and fetches the
// 6 downloads. It reports console errors, uncaught exceptions, unexpected 404s and failed requests, banners that
// never reach is-ready, overflow and box-size mismatches, and bad downloads. It prints one summary line and
// exits 0 only with 0 problems (1 problems, 2 bad arguments, 3 the check could not run). On a clean https run it
// also prints a line for the README; the script never edits the README or any other repo file.
// Needs Node 22 or later (global WebSocket), Chrome (CHROME_PATH, or the macOS app) and the network; about
// 2 minutes. Talks to Chrome over the DevTools protocol: no npm packages. One tab, one page at a time.
// Privacy: it prints the base URL it was given and the URLs the site itself requested, to stdout only. It sends
// nothing anywhere except the pages and downloads at that URL and what those pages load themselves in Chrome.
// An error about a bad URL never echoes the input, so credentials typed by mistake are not printed.
// One console message is expected and ignored: Chrome logs "unload is not allowed in this document" (a permissions
// policy violation) on every page that loads the banner, from the unload listener in Google's Enabler.js, which we
// cannot change. It is ignored only when it comes from the Enabler URL or has no url; anything else still counts.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { findChrome } = require('./render-backup.js');

const EXIT = { OK: 0, PROBLEMS: 1, USAGE: 2, ERROR: 3 };
const USAGE = 'Usage: npm run live-check -- <url>';
const SIZES = ['300x250', '300x600', '728x90']; // manifest order
const LOCATIONS = [{ key: 'london', row: 'en' }, { key: 'berlin', row: 'de' }, { key: 'budapest', row: 'hu' }];
const DESKTOP = { width: 1280, height: 900, mobile: false };
const PHONE = { width: 375, height: 800, mobile: true };
// Copies of the demo page's own strings (Demo.NO_PROBLEMS_TEXT, Demo.SIMULATED_IMAGE_TEXT); a test pins them.
const TEXTS = {
  noProblems: 'No problems: the row is complete, the image loaded and every text fits.',
  simulatedImage: 'The image did not load because the demo made it fail on purpose (simulated), so the banner is shown without it.',
  budget: 'Budget: 150.0 KB per zip.',
};
// The one console entry that is ignored (see the header). The url is the Enabler URL every src/sizes/*/index.html loads.
const EXPECTED_CONSOLE = [{
  source: 'violation', text: 'unload is not allowed in this document', url: 'https://s0.2mdn.net/ads/studio/Enabler.js',
}];
const BROKEN_IMAGE = '/300x250/images/paris.svg'; // row 3's Destination_Image.Url in src/shared/feed.js
const FAIL_IMAGE = '/300x250/images/simulated-failure.svg'; // Banner.SIMULATED_IMAGES.fail in src/shared/row.js
const ZIP_HEAD = [0x50, 0x4b, 0x03, 0x04];
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const READY_TIMEOUT_MS = 20000;
const SEND_TIMEOUT_MS = 15000;
const FETCH_TIMEOUT_MS = 15000;
const POLL_MS = 100;

// The base URL to check, normalised: scheme and host lowercased, default port dropped, no trailing slash. https
// for any host; http only for 127.0.0.1 and localhost. Throws an Error that never contains the input.
function parseBaseUrl(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new Error("Give the site's URL.");
  }
  const text = input.trim();
  if (/%(?![0-9a-fA-F]{2})/.test(text)) {
    throw new Error('The URL has malformed percent-encoding (Enabler.js breaks on it).');
  }
  let url;
  try {
    url = new URL(text);
  } catch (err) {
    throw new Error('Not a URL.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('The URL must not contain credentials.');
  }
  if (/[?#]/.test(text) || url.search !== '' || url.hash !== '') {
    throw new Error('The URL must not have a query or a fragment.');
  }
  if (url.protocol === 'http:') {
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      throw new Error('The URL must be https (http works only for 127.0.0.1 and localhost).');
    }
  } else if (url.protocol !== 'https:') {
    throw new Error('The URL must be https (http works only for 127.0.0.1 and localhost).');
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}

// The base URL from the command line arguments: exactly one, not an option.
function parseArgs(argv) {
  if (!Array.isArray(argv) || argv.length !== 1 || typeof argv[0] !== 'string' || argv[0].startsWith('-')) {
    throw new Error(USAGE);
  }
  return parseBaseUrl(argv[0]);
}

// The 13 pages to load, in order: landing, 9 banners (size by location), broken row, failing image, phone.
function pagePlan(base) {
  const origin = new URL(base).origin;
  const favicon = origin + '/favicon.ico'; // the site has none; Chrome's own request for it is not a problem
  const plan = [{
    id: 'landing', kind: 'landing', label: 'landing page', url: base + '/', viewport: DESKTOP, expected404: [favicon],
  }];
  for (const size of SIZES) {
    const [width, height] = size.split('x').map(Number);
    for (const location of LOCATIONS) {
      plan.push({
        id: size + '-' + location.key, kind: 'banner', label: size + ' ' + location.key,
        url: base + '/' + size + '/?row=' + location.row, viewport: { width, height, mobile: false },
        expected404: [favicon], size, location: location.key, row: location.row,
      });
    }
  }
  plan.push({
    id: 'broken', kind: 'broken', label: 'broken row', url: base + '/?broken=1', viewport: DESKTOP,
    expected404: [favicon, base + BROKEN_IMAGE],
  });
  plan.push({
    id: 'image-fail', kind: 'image-fail', label: 'failing image', url: base + '/?image=fail', viewport: DESKTOP,
    expected404: [favicon, base + FAIL_IMAGE],
  });
  plan.push({
    id: 'phone', kind: 'phone', label: 'phone 375x800', url: base + '/', viewport: PHONE, expected404: [favicon],
  });
  return plan;
}

// The 6 downloads, per size: the zip, then the backup image.
function downloadPlan(base) {
  const plan = [];
  for (const size of SIZES) {
    plan.push({ url: base + '/zips/' + size + '.zip', type: 'application/zip' });
    plan.push({ url: base + '/backup/' + size + '.png', type: 'image/png' });
  }
  return plan;
}

// The problems in the events one page produced, in event order. The events are normalised by the CDP part:
// { type: 'response', url, status }, { type: 'failed', url, errorText, canceled },
// { type: 'console', level, source, text }, { type: 'exception', text }.
function classifyEvents(events, page) {
  const problems = [];
  const add = (text) => problems.push({ page: page.label, text });
  for (const event of events) {
    if (event.type === 'response') {
      if (!/^https?:/i.test(event.url) || event.status < 400) {
        continue;
      }
      if (event.status === 404 && page.expected404.includes(event.url.split('#')[0])) {
        continue;
      }
      add('HTTP ' + event.status + ' ' + event.url);
    } else if (event.type === 'failed') {
      // The demo controller replaces its first iframe and navigation cancels requests; a visitor sees neither.
      if (event.canceled || event.errorText === 'net::ERR_ABORTED') {
        continue;
      }
      add('request failed (' + event.errorText + ') ' + event.url);
    } else if (event.type === 'console') {
      // The network events report each failed request once, with the expected 404s applied.
      if (event.level !== 'error' || event.source === 'network') {
        continue;
      }
      const expected = EXPECTED_CONSOLE.some((item) => event.source === item.source &&
        String(event.text).includes(item.text) && (!event.url || event.url === item.url));
      if (expected) {
        continue;
      }
      add('console error: ' + event.text);
    } else if (event.type === 'exception') {
      add('uncaught exception: ' + event.text);
    }
  }
  return problems;
}

// The problems in one page's snapshot (what the CDP part read from the page after its waits).
function stateProblems(page, snapshot) {
  const problems = [];
  const add = (text) => problems.push({ page: page.label, text });
  if (snapshot === null) {
    add('the page could not be read');
    return problems;
  }
  if (page.kind === 'banner' || page.kind === 'broken' || page.kind === 'image-fail') {
    const size = page.kind === 'banner' ? page.size : '300x250';
    const [width, height] = size.split('x').map(Number);
    if (!snapshot.ready) {
      add('the banner never reached is-ready');
      return problems;
    }
    if (snapshot.box.width !== width || snapshot.box.height !== height) {
      add('the banner box is ' + snapshot.box.width + 'x' + snapshot.box.height + ', not ' + size);
    }
    if (snapshot.scroll.width > width || snapshot.scroll.height > height) {
      add('the page scrolls: ' + snapshot.scroll.width + 'x' + snapshot.scroll.height + ' content in a ' + size + ' viewport');
    }
    if (snapshot.overflow !== null && snapshot.overflow.length > 0) {
      add('overflow: ' + JSON.stringify(snapshot.overflow));
    }
    if (snapshot.fitProblems === null) {
      add('fit problems: Banner.fitProblems is missing');
    } else if (snapshot.fitProblems.length > 0) {
      add('fit problems: ' + JSON.stringify(snapshot.fitProblems));
    }
    if (page.kind === 'banner') {
      if (snapshot.noImage) {
        add('the destination scene did not load');
      }
    } else {
      if (!snapshot.noImage) {
        add('the image did not fail (expected a 404 for ' + page.expected404[1] + ')');
      }
      const lines = snapshot.problemLines || [];
      if (page.kind === 'broken' && (lines.length === 0 || (lines.length === 1 && lines[0] === TEXTS.noProblems))) {
        add("the problem list does not list the broken row's problems");
      }
      if (page.kind === 'image-fail' && !lines.includes(TEXTS.simulatedImage)) {
        add('the problem list does not show the simulated-image line');
      }
    }
  } else if (page.kind === 'landing') {
    if (!snapshot.ready) {
      add('the banner never reached is-ready');
    } else {
      if (!snapshot.controlsShown) {
        add('the controls are hidden');
      }
      if (snapshot.feedCells !== 10) {
        add('the feed row table has ' + snapshot.feedCells + ' cells, not 10');
      }
    }
    const want = downloadPlan(page.url.replace(/\/+$/, '')).map((d) => d.url);
    if (JSON.stringify(snapshot.downloads) !== JSON.stringify(want)) {
      add('the download links are ' + JSON.stringify(snapshot.downloads) + ', not ' + JSON.stringify(want));
    }
    if (snapshot.budget !== TEXTS.budget) {
      add('the budget line is "' + snapshot.budget + '", not "' + TEXTS.budget + '"');
    }
  } else if (page.kind === 'phone') {
    if (!snapshot.ready) {
      add('the banner never reached is-ready');
      return problems;
    }
    if (snapshot.frameTop < 0 || snapshot.frameTop >= snapshot.viewportHeight) {
      add('the banner starts at ' + Math.round(snapshot.frameTop) + ' px, below the first screen (' + snapshot.viewportHeight + ' px)');
    }
    if (snapshot.scrollWidth > snapshot.clientWidth) {
      add('the page scrolls sideways (' + snapshot.scrollWidth + ' px content in ' + snapshot.clientWidth + ' px)');
    }
  }
  return problems;
}

function startsWith(bytes, signature) {
  return bytes !== undefined && bytes !== null && bytes.length >= signature.length &&
    signature.every((value, index) => bytes[index] === value);
}

// The problems in the download results, which come in downloadPlan order: { url, status, contentType, head } or
// { url, error }. The expected type comes from the extension.
function downloadProblems(results) {
  const problems = [];
  for (const result of results) {
    const add = (text) => problems.push({ page: 'downloads', text });
    const isZip = result.url.endsWith('.zip');
    const type = isZip ? 'application/zip' : 'image/png';
    if (result.error !== undefined) {
      add(result.url + ' could not be fetched (' + result.error + ')');
      continue;
    }
    if (result.status !== 200) {
      add('HTTP ' + result.status + ' ' + result.url);
      continue;
    }
    const served = String(result.contentType || '').split(';')[0].trim().toLowerCase();
    if (served !== type) {
      add(result.url + ' is served as "' + served + '", not ' + type);
      continue;
    }
    if (!startsWith(result.head, isZip ? ZIP_HEAD : PNG_HEAD)) {
      add(result.url + (isZip ? ' is not a zip file' : ' is not a PNG file'));
    }
  }
  return problems;
}

function formatProblem(problem) {
  return problem.page + ': ' + problem.text;
}

function formatSummary({ base, pages, downloads, problems }) {
  return 'Live check of ' + base + ': ' + pages + ' pages, ' + downloads + ' downloads, ' + problems.length +
    (problems.length === 1 ? ' problem.' : ' problems.');
}

// The line to paste into the README after a clean run; null for anything but an https base. date is YYYY-MM-DD.
function readmeLine({ base, date, pages, downloads }) {
  if (!base.startsWith('https:')) {
    return null;
  }
  return '- Live check, ' + date + ': `npm run live-check` against <' + base + '> loaded ' + pages + ' pages and ' +
    downloads + ' downloads in headless Chrome with the real Enabler: 0 problems.';
}

function exitCodeFor(problems) {
  return problems.length === 0 ? EXIT.OK : EXIT.PROBLEMS;
}

module.exports = {
  EXIT, SIZES, LOCATIONS, DESKTOP, PHONE, TEXTS, EXPECTED_CONSOLE, parseBaseUrl, parseArgs, pagePlan, downloadPlan, classifyEvents,
  stateProblems, downloadProblems, formatProblem, formatSummary, readmeLine, exitCodeFor,
};

// --- the run (by hand; not unit-tested) ---

function isRegularFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (err) {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Starts Chrome and resolves { child, wsUrl, exited } once it prints its DevTools address on stderr. The extra
// flags keep headless Chrome from talking to anything but the site and what the site loads.
function launchChrome(chrome, profile) {
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-domain-reliability', '--no-pings', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const ready = new Promise((resolve, reject) => {
    let text = '';
    child.stderr.on('data', (chunk) => {
      text += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
      if (match) {
        resolve(match[1]);
      }
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Chrome exited before it was ready')));
  });
  return ready.then((wsUrl) => ({ child, wsUrl, exited }));
}

// A minimal DevTools client over one WebSocket: send(method, params, sessionId) resolves with the result or
// rejects after 15 s. onEvent(fn) gets every message without an id. isClosed() says whether Chrome hung up.
function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = [];
    let nextId = 1;
    let closed = false;
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id === undefined) {
        for (const listener of listeners) {
          listener(message);
        }
        return;
      }
      const waiting = pending.get(message.id);
      if (!waiting) {
        return;
      }
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error) {
        waiting.reject(new Error(waiting.method + ': ' + message.error.message));
      } else {
        waiting.resolve(message.result);
      }
    });
    ws.addEventListener('error', () => reject(new Error('Could not connect to Chrome at ' + wsUrl)));
    ws.addEventListener('close', () => {
      closed = true;
      for (const waiting of pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error(waiting.method + ': Chrome closed the connection'));
      }
      pending.clear();
    });
    ws.addEventListener('open', () => {
      resolve({
        send(method, params, sessionId) {
          const id = nextId++;
          const body = { id, method, params: params || {} };
          if (sessionId) {
            body.sessionId = sessionId;
          }
          return new Promise((res, rej) => {
            if (closed) {
              rej(new Error(method + ': Chrome closed the connection'));
              return;
            }
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(method + ' timed out after 15 s'));
            }, SEND_TIMEOUT_MS);
            pending.set(id, { resolve: res, reject: rej, method, timer });
            ws.send(JSON.stringify(body));
          });
        },
        onEvent(listener) {
          listeners.push(listener);
        },
        isClosed() {
          return closed;
        },
        close() {
          ws.close();
        },
      });
    });
  });
}

// --- code that runs inside the page: each function is sent as text, so it must not use anything outside itself ---

// Whether the banner (the page itself, or the demo page's banner iframe) has is-ready; on the demo page also
// whether the feed row table has its 10 cells when feed is true.
function readyInPage(top, feed) {
  try {
    const win = top ? window : Demo.controller.getFrame().contentWindow;
    const banner = win.document.getElementById('banner');
    let ready = !!banner && banner.classList.contains('is-ready');
    if (ready && feed) {
      ready = document.querySelectorAll('#feed-row-cells td').length === 10;
    }
    return ready;
  } catch (err) {
    return false;
  }
}

// How long the banner's whole timeline takes, plus half a second: the same wait as DevCheck.runAll.
function timelineInPage(top) {
  const win = top ? window : Demo.controller.getFrame().contentWindow;
  return win.Banner.timelineDuration(win.Banner.FRAMES) * 1000 + 500;
}

// The snapshot of a banner window (the page itself, or the demo page's banner iframe) after the timeline. Runs the
// source of dev/overflow-check.js in that window first.
function bannerSnapshotInPage(top, source) {
  const win = top ? window : Demo.controller.getFrame().contentWindow;
  win.eval(source);
  const check = win.DevCheck.checkBanner(win);
  const banner = win.document.getElementById('banner');
  const rect = banner ? banner.getBoundingClientRect() : { width: 0, height: 0 };
  const root = win.document.documentElement;
  return JSON.stringify({
    ready: check.ready,
    box: { width: Math.round(rect.width), height: Math.round(rect.height) },
    scroll: { width: root.scrollWidth, height: root.scrollHeight },
    overflow: check.overflow,
    fitProblems: check.fitProblems,
    noImage: !!banner && banner.classList.contains('no-image'),
    problemLines: Array.from(document.querySelectorAll('#problems-list li')).map((li) => li.textContent),
  });
}

function landingSnapshotInPage(ready) {
  const budget = document.getElementById('size-budget');
  return JSON.stringify({
    ready,
    controlsShown: !document.getElementById('demo-controls').hidden,
    feedCells: document.querySelectorAll('#feed-row-cells td').length,
    downloads: Array.from(document.querySelectorAll('#download-links a.download-link')).map((a) => a.href),
    budget: budget ? budget.textContent.trim() : '',
  });
}

function phoneSnapshotInPage(ready) {
  const root = document.documentElement;
  return JSON.stringify({
    ready,
    frameTop: Demo.controller.getFrame().getBoundingClientRect().top,
    viewportHeight: window.innerHeight,
    scrollWidth: root.scrollWidth,
    clientWidth: root.clientWidth,
  });
}

// The expression that calls fn in the page with the given (JSON) arguments.
function inPage(fn, ...args) {
  return '(' + fn.toString() + ').apply(null, ' + JSON.stringify(args) + ')';
}

// The normalised event for one DevTools message, or null for the ones we do not use. urls maps request ids to urls.
function normaliseEvent(message, urls) {
  const params = message.params || {};
  if (message.method === 'Network.requestWillBeSent') {
    urls.set(params.requestId, params.request.url);
  } else if (message.method === 'Network.responseReceived') {
    return { type: 'response', url: params.response.url, status: params.response.status };
  } else if (message.method === 'Network.loadingFailed') {
    return { type: 'failed', url: urls.get(params.requestId) || '', errorText: params.errorText, canceled: !!params.canceled };
  } else if (message.method === 'Runtime.consoleAPICalled') {
    const text = params.args.map((arg) => (arg.value !== undefined ? String(arg.value) : arg.description || '')).join(' ');
    const level = params.type === 'error' || params.type === 'assert' ? 'error' : params.type;
    return { type: 'console', level, source: 'console-api', text };
  } else if (message.method === 'Log.entryAdded') {
    const entry = params.entry;
    return { type: 'console', level: entry.level, source: entry.source, text: entry.text, url: entry.url };
  } else if (message.method === 'Runtime.exceptionThrown') {
    const details = params.exceptionDetails;
    return { type: 'exception', text: (details.exception && details.exception.description) || details.text };
  }
  return null;
}

// Loads one page in the open tab and resolves its snapshot (see stateProblems). Rejects with a message that
// becomes the page's problem. events is cleared before the page loads.
async function loadPage(cdp, sessionId, events, page, source) {
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, timeout: SEND_TIMEOUT_MS });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      throw new Error('The page threw: ' + ((details.exception && details.exception.description) || details.text));
    }
    return result.result.value;
  };
  const waitFor = async (expression) => {
    const started = Date.now();
    for (;;) {
      let done = false;
      try {
        done = (await evaluate(expression)) === true;
      } catch (err) {
        if (cdp.isClosed()) {
          throw err;
        }
        done = false; // the page is still loading
      }
      if (done) {
        return true;
      }
      if (Date.now() - started > READY_TIMEOUT_MS) {
        return false;
      }
      await sleep(POLL_MS);
    }
  };

  await send('Page.navigate', { url: 'about:blank' });
  await waitFor("location.href === 'about:blank'");
  events.length = 0; // a page gets no events of the one before
  await send('Emulation.setDeviceMetricsOverride', {
    width: page.viewport.width, height: page.viewport.height, deviceScaleFactor: 1, mobile: page.viewport.mobile,
  });
  const navigated = await send('Page.navigate', { url: page.url });
  if (navigated.errorText) {
    throw new Error('navigation failed (' + navigated.errorText + ')');
  }

  const top = page.kind === 'banner';
  const feed = page.kind === 'landing' || page.kind === 'phone';
  const ready = await waitFor(inPage(readyInPage, top, feed));
  let expression;
  if (page.kind === 'landing') {
    expression = inPage(landingSnapshotInPage, ready);
  } else if (page.kind === 'phone') {
    expression = inPage(phoneSnapshotInPage, ready);
  } else {
    if (ready) {
      await sleep(await evaluate(inPage(timelineInPage, top)));
    }
    expression = inPage(bannerSnapshotInPage, top, source);
  }
  const value = await evaluate(expression);
  return typeof value === 'string' ? JSON.parse(value) : null;
}

// Fetches every download from Node, one at a time: { url, status, contentType, head } or { url, error }.
async function fetchDownloads(plan) {
  const results = [];
  for (const item of plan) {
    try {
      const response = await fetch(item.url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      const bytes = Buffer.from(await response.arrayBuffer());
      results.push({ url: item.url, status: response.status, contentType: response.headers.get('content-type'), head: bytes.subarray(0, 8) });
    } catch (err) {
      results.push({ url: item.url, error: err.message });
    }
  }
  return results;
}

function localDate() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
}

function seconds(started) {
  return ((Date.now() - started) / 1000).toFixed(1) + ' s';
}

async function run() {
  let base;
  try {
    base = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    if (err.message !== USAGE) {
      console.error(USAGE);
    }
    return EXIT.USAGE;
  }
  if (typeof WebSocket !== 'function') {
    console.error('Needs Node 22 or later (global WebSocket).');
    return EXIT.ERROR;
  }
  const chrome = findChrome(process.env, isRegularFile);
  const source = fs.readFileSync(path.join(__dirname, 'overflow-check.js'), 'utf8');
  const plan = pagePlan(base);
  const downloads = downloadPlan(base);

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-live-check-chrome-'));
  let browser = null;
  let cdp = null;
  const problems = [];
  try {
    browser = await launchChrome(chrome, profile);
    cdp = await connect(browser.wsUrl);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const events = [];
    const urls = new Map();
    cdp.onEvent((message) => {
      if (message.sessionId !== sessionId) {
        return;
      }
      const event = normaliseEvent(message, urls);
      if (event !== null) {
        events.push(event);
      }
    });
    for (const domain of ['Page', 'Runtime', 'Log', 'Network']) {
      await cdp.send(domain + '.enable', {}, sessionId);
    }
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);

    console.log('Checking ' + base + ' (' + plan.length + ' pages, ' + downloads.length + ' downloads, about 2 minutes)');
    for (let i = 0; i < plan.length; i++) {
      const page = plan[i];
      const started = Date.now();
      let snapshot = null;
      let failure = null;
      try {
        snapshot = await loadPage(cdp, sessionId, events, page, source);
      } catch (err) {
        if (cdp.isClosed()) {
          throw err;
        }
        failure = err;
      }
      const found = classifyEvents(events, page).concat(failure !== null
        ? [{ page: page.label, text: failure.message }] : stateProblems(page, snapshot));
      problems.push(...found);
      console.log('[' + (i + 1) + '/' + plan.length + '] ' + page.label + '  ' +
        (found.length === 0 ? 'ok' : found.length + (found.length === 1 ? ' problem' : ' problems')) + '  ' + seconds(started));
    }

    const started = Date.now();
    const found = downloadProblems(await fetchDownloads(downloads));
    problems.push(...found);
    console.log('downloads  ' + (found.length === 0 ? 'ok' : found.length + (found.length === 1 ? ' problem' : ' problems')) +
      '  ' + seconds(started));
  } finally {
    if (cdp !== null) {
      cdp.close();
    }
    if (browser !== null) {
      browser.child.kill();
      await browser.exited; // the profile folder is busy until Chrome has exited
    }
    fs.rmSync(profile, { recursive: true, force: true });
  }

  for (const problem of problems) {
    console.log(formatProblem(problem));
  }
  console.log(formatSummary({ base, pages: plan.length, downloads: downloads.length, problems }));
  if (problems.length === 0) {
    const line = readmeLine({ base, date: localDate(), pages: plan.length, downloads: downloads.length });
    if (line === null) {
      console.log('(No README line for a local URL.)');
    } else {
      console.log('Paste this into README.md ("What was tested"):');
      console.log(line);
    }
  }
  return exitCodeFor(problems);
}

if (require.main === module) {
  run().then((code) => {
    process.exitCode = code;
  }, (err) => {
    console.error(err.message);
    process.exitCode = EXIT.ERROR;
  });
}
