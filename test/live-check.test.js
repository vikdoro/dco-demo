'use strict';

// Milestone 4, feature 10: live link check.
// See docs/milestones/04-package-and-publish/10-live-link-check.md.
//   dev/live-check.js   npm run live-check -- <url>: loads the deployed site in headless Chrome and reports problems.
// Only its pure parts are tested here: URL checks, the page and download plans, the event and state
// classifiers, the summary and README lines, the exit codes. The Chrome run is the by-hand acceptance check
// (against a locally served dist/, and against a copy with injected faults). No test here starts Chrome,
// opens a socket or touches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CHECK_FILE = path.join(ROOT, 'dev', 'live-check.js');
const BASE = 'https://dco-demo.vela.workers.dev';
const LOCAL = 'http://127.0.0.1:51234';
const ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function mod() {
  return require(CHECK_FILE);
}

function demo() {
  const context = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'demo', 'demo.js')), context);
  return context.Demo;
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function page(id, base = BASE) {
  const found = mod().pagePlan(base).find((p) => p.id === id);
  assert.ok(found, 'the plan has a page with id ' + id);
  return found;
}

function texts(problems) {
  return problems.map((p) => mod().formatProblem(p));
}

// --- the module, the npm script, the README row ---------------------------------------------------

test('package.json: npm run live-check runs dev/live-check.js; still no dependencies', () => {
  const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
  assert.equal(pkg.scripts['live-check'], 'node dev/live-check.js');
  for (const key of ['dependencies', 'devDependencies']) {
    assert.ok(pkg[key] === undefined || Object.keys(pkg[key]).length === 0, 'no ' + key);
  }
});

test('dev/live-check.js: CommonJS, Node built-ins and ./render-backup.js only, nothing runs on require', () => {
  assert.ok(fs.existsSync(CHECK_FILE), 'dev/live-check.js exists');
  const source = read(CHECK_FILE);
  assert.match(source, /require\.main === module/, 'the run is guarded');
  for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    assert.ok(/^node:/.test(m[1]) || m[1] === './render-backup.js', `require('${m[1]}')`);
  }
  assert.doesNotMatch(source, /\b(8000|8081)\b/, 'never ports 8000 or 8081');
  assert.doesNotMatch(source, /puppeteer|playwright|chrome-remote-interface|\bws\b['"]/, 'no npm packages');
  // Privacy: the only URLs written in the source are the local ones it accepts. It never names another host.
  // One exception: the exact Enabler URL, a comparison string for the expected console entry (Decision 7), never fetched.
  for (const m of source.matchAll(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`)<>]*/gi)) {
    if (m[0] === ENABLER_URL) {
      continue;
    }
    assert.match(m[0], /^(https?:\/\/(127\.0\.0\.1|localhost)\b|ws:\/\/$|ws:\/\/\\S)/, 'no hard-coded host: ' + m[0]);
  }
  const run = spawnSync(process.execPath, ['-e', `const m = require(${JSON.stringify(CHECK_FILE)}); console.log(Object.keys(m).sort().join(','))`],
    { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr);
  const keys = run.stdout.trim().split(',');
  for (const name of ['EXIT', 'SIZES', 'LOCATIONS', 'DESKTOP', 'PHONE', 'TEXTS', 'parseBaseUrl', 'parseArgs', 'pagePlan',
    'downloadPlan', 'classifyEvents', 'stateProblems', 'downloadProblems', 'formatProblem', 'formatSummary', 'readmeLine',
    'exitCodeFor', 'EXPECTED_CONSOLE']) {
    assert.ok(keys.includes(name), 'exports ' + name);
  }
});

test('README "How to run" documents npm run live-check with what it needs', () => {
  const text = read(path.join(ROOT, 'README.md'));
  const start = text.indexOf('## How to run');
  const end = text.indexOf('\n## ', start + 1);
  const run = text.slice(start, end);
  const row = run.split('\n').find((l) => l.includes('npm run live-check -- <url>'));
  assert.ok(row, '"How to run" has a line with `npm run live-check -- <url>`');
  assert.match(row, /Node 22/, 'it needs Node 22 or later');
  assert.match(row, /Chrome/, 'it needs Chrome');
  assert.match(row, /network/i, 'it needs the network');
});

test('EXIT codes: 0 clean, 1 problems, 2 usage, 3 could not run; exitCodeFor counts problems', () => {
  const { EXIT, exitCodeFor } = mod();
  assert.deepEqual(plain(EXIT), { OK: 0, PROBLEMS: 1, USAGE: 2, ERROR: 3 });
  assert.equal(exitCodeFor([]), 0);
  assert.equal(exitCodeFor([{ page: 'landing page', text: 'x' }]), 1);
  assert.equal(exitCodeFor([{ page: 'a', text: 'x' }, { page: 'b', text: 'y' }]), 1);
});

// --- the URL argument -----------------------------------------------------------------------------

test('parseBaseUrl: an https URL, normalised, with no trailing slash', () => {
  const { parseBaseUrl } = mod();
  assert.equal(parseBaseUrl(BASE), BASE);
  assert.equal(parseBaseUrl(BASE + '/'), BASE);
  assert.equal(parseBaseUrl(BASE + '///'), BASE);
  assert.equal(parseBaseUrl('HTTPS://Dco-Demo.Vela.Workers.Dev/'), BASE, 'scheme and host are lowercased');
  assert.equal(parseBaseUrl('https://dco-demo.vela.workers.dev:443/'), BASE, 'the default port is dropped');
  assert.equal(parseBaseUrl('https://host.dev/demo/'), 'https://host.dev/demo', 'a path prefix is kept');
  assert.equal(parseBaseUrl('https://host.dev/a%20b/'), 'https://host.dev/a%20b', 'valid percent-encoding is fine');
});

test('parseBaseUrl: http only for 127.0.0.1 and localhost, so a local dist/ can be checked', () => {
  const { parseBaseUrl } = mod();
  assert.equal(parseBaseUrl(LOCAL + '/'), LOCAL);
  assert.equal(parseBaseUrl('http://localhost:51234'), 'http://localhost:51234');
  for (const bad of ['http://dco-demo.vela.workers.dev', 'http://127.0.0.2:51234', 'http://10.0.0.5/']) {
    assert.throws(() => parseBaseUrl(bad), /https/, bad);
  }
});

test('parseBaseUrl: rejects other schemes, non-URLs and empty input', () => {
  const { parseBaseUrl } = mod();
  for (const bad of ['ftp://host.dev/', 'file:///tmp/dist', 'javascript:alert(1)', 'dco-demo.vela.workers.dev', 'https://',
    '', '   ', 'not a url']) {
    assert.throws(() => parseBaseUrl(bad), Error, JSON.stringify(bad));
  }
  for (const bad of [undefined, null, 42, {}]) {
    assert.throws(() => parseBaseUrl(bad), Error, String(bad));
  }
});

test('parseBaseUrl: refuses credentials, a query or a fragment', () => {
  const { parseBaseUrl } = mod();
  assert.throws(() => parseBaseUrl('https://user:pass@host.dev/'), /credentials/i);
  assert.throws(() => parseBaseUrl('https://user@host.dev/'), /credentials/i);
  for (const bad of ['https://host.dev/?a=1', 'https://host.dev/?', 'https://host.dev/#x', 'https://host.dev/#']) {
    assert.throws(() => parseBaseUrl(bad), /query|fragment/i, bad);
  }
});

test('parseBaseUrl: refuses malformed percent-encoding (Enabler.js breaks on it)', () => {
  const { parseBaseUrl } = mod();
  for (const bad of ['https://host.dev/%zz/', 'https://host.dev/a%2', 'https://host.dev/%', 'https://host.dev/%g1']) {
    assert.throws(() => parseBaseUrl(bad), /percent/i, bad);
  }
});

test('parseBaseUrl: an error message never echoes credentials', () => {
  const { parseBaseUrl } = mod();
  try {
    parseBaseUrl('https://alice:s3cret@host.dev/');
    assert.fail('should throw');
  } catch (err) {
    assert.doesNotMatch(err.message, /s3cret|alice/);
  }
});

test('parseArgs: exactly one URL argument, else a usage error', () => {
  const { parseArgs } = mod();
  assert.equal(parseArgs([BASE + '/']), BASE);
  assert.throws(() => parseArgs([]), /Usage: npm run live-check -- <url>/);
  assert.throws(() => parseArgs([BASE, LOCAL]), /Usage: npm run live-check -- <url>/);
  assert.throws(() => parseArgs(['--help']), /Usage: npm run live-check -- <url>/);
  assert.throws(() => parseArgs(['http://example.invalid/']), /https/);
});

// --- the plan -------------------------------------------------------------------------------------

test('SIZES and LOCATIONS match the built sizes and the demo page', () => {
  const { SIZES, LOCATIONS } = mod();
  const built = fs.readdirSync(path.join(ROOT, 'src', 'sizes')).filter((n) => /^\d+x\d+$/.test(n)).sort();
  assert.deepEqual([...SIZES].sort(), built);
  assert.deepEqual(plain(SIZES), ['300x250', '300x600', '728x90'], 'manifest order');
  const D = demo();
  assert.deepEqual(plain(LOCATIONS), plain(D.LOCATIONS.map((l) => ({ key: l.key, row: l.row }))));
});

test('pagePlan: 13 pages in order: landing, 9 banners (size by location), broken row, failing image, phone', () => {
  const { pagePlan } = mod();
  const plan = pagePlan(BASE);
  assert.equal(plan.length, 13);
  assert.deepEqual(plan.map((p) => p.id), [
    'landing',
    '300x250-london', '300x250-berlin', '300x250-budapest',
    '300x600-london', '300x600-berlin', '300x600-budapest',
    '728x90-london', '728x90-berlin', '728x90-budapest',
    'broken', 'image-fail', 'phone'
  ]);
  assert.deepEqual(plan.map((p) => p.kind), ['landing'].concat(Array(9).fill('banner'), ['broken', 'image-fail', 'phone']));
  assert.deepEqual(plan.map((p) => p.label), [
    'landing page',
    '300x250 london', '300x250 berlin', '300x250 budapest',
    '300x600 london', '300x600 berlin', '300x600 budapest',
    '728x90 london', '728x90 berlin', '728x90 budapest',
    'broken row', 'failing image', 'phone 375x800'
  ]);
  assert.notEqual(pagePlan(BASE), pagePlan(BASE), 'a new array on each call');
});

test('pagePlan: URLs and viewports', () => {
  const { pagePlan, DESKTOP, PHONE } = mod();
  assert.deepEqual(plain(DESKTOP), { width: 1280, height: 900, mobile: false });
  assert.deepEqual(plain(PHONE), { width: 375, height: 800, mobile: true });
  const byId = Object.fromEntries(pagePlan(BASE).map((p) => [p.id, p]));
  assert.equal(byId.landing.url, BASE + '/');
  assert.deepEqual(plain(byId.landing.viewport), plain(DESKTOP));
  assert.equal(byId['300x250-london'].url, BASE + '/300x250/?row=en');
  assert.equal(byId['300x600-berlin'].url, BASE + '/300x600/?row=de');
  assert.equal(byId['728x90-budapest'].url, BASE + '/728x90/?row=hu');
  assert.deepEqual(plain(byId['728x90-budapest'].viewport), { width: 728, height: 90, mobile: false });
  assert.deepEqual(plain(byId['300x600-london'].viewport), { width: 300, height: 600, mobile: false });
  assert.equal(byId['300x600-berlin'].size, '300x600');
  assert.equal(byId['300x600-berlin'].row, 'de');
  assert.equal(byId.broken.url, BASE + '/?broken=1');
  assert.deepEqual(plain(byId.broken.viewport), plain(DESKTOP));
  assert.equal(byId['image-fail'].url, BASE + '/?image=fail');
  assert.equal(byId.phone.url, BASE + '/');
  assert.deepEqual(plain(byId.phone.viewport), plain(PHONE));
  const prefixed = pagePlan('https://host.dev/demo');
  assert.equal(prefixed[0].url, 'https://host.dev/demo/');
  assert.equal(prefixed[1].url, 'https://host.dev/demo/300x250/?row=en');
});

test('pagePlan: the demo page URLs are the states the demo page parses them to', () => {
  const D = demo();
  const sizes = ['300x250', '300x600', '728x90'];
  const broken = D.parseState('?broken=1', sizes);
  assert.equal(D.bannerUrl(broken, sizes), '300x250/?row=broken');
  const fail = D.parseState('?image=fail', sizes);
  assert.equal(D.bannerUrl(fail, sizes), '300x250/?row=en&image=fail');
  assert.equal(D.bannerUrl(D.parseState('', sizes), sizes), '300x250/?row=en');
});

test('pagePlan: the exact expected 404s, each only on its own page', () => {
  const { pagePlan } = mod();
  const favicon = BASE + '/favicon.ico';
  for (const p of pagePlan(BASE)) {
    const want = [favicon];
    if (p.id === 'broken') want.push(BASE + '/300x250/images/paris.svg');
    if (p.id === 'image-fail') want.push(BASE + '/300x250/images/simulated-failure.svg');
    assert.deepEqual(plain(p.expected404), want, p.id);
  }
  const prefixed = pagePlan('https://host.dev/demo').find((p) => p.id === 'broken');
  assert.deepEqual(plain(prefixed.expected404), ['https://host.dev/favicon.ico', 'https://host.dev/demo/300x250/images/paris.svg'],
    'the favicon is at the origin root, the rest under the base path');
});

test('the expected 404 paths are the files the banner really asks for, and none of them is in dist', () => {
  const feed = read(path.join(ROOT, 'src', 'shared', 'feed.js'));
  assert.match(feed, /Vela_Air_Offers\[3\]\.Destination_Image\.Url = "images\/paris\.svg";/, 'the broken row asks for images/paris.svg');
  const context = vm.createContext({});
  vm.runInContext(read(path.join(ROOT, 'src', 'shared', 'row.js')), context);
  assert.equal(context.Banner.SIMULATED_IMAGES.fail, 'images/simulated-failure.svg');
  for (const rel of ['src/shared/images/paris.svg', 'src/shared/images/simulated-failure.svg', 'demo/favicon.ico',
    'src/shared/favicon.ico']) {
    assert.ok(!fs.existsSync(path.join(ROOT, rel)), rel + ' does not exist (its 404 is expected)');
  }
});

test('downloadPlan: six downloads, zip then png per size, with their content types', () => {
  const { downloadPlan } = mod();
  assert.deepEqual(plain(downloadPlan(BASE)), [
    { url: BASE + '/zips/300x250.zip', type: 'application/zip' },
    { url: BASE + '/backup/300x250.png', type: 'image/png' },
    { url: BASE + '/zips/300x600.zip', type: 'application/zip' },
    { url: BASE + '/backup/300x600.png', type: 'image/png' },
    { url: BASE + '/zips/728x90.zip', type: 'application/zip' },
    { url: BASE + '/backup/728x90.png', type: 'image/png' }
  ]);
});

test('TEXTS are the demo page\'s own strings', () => {
  const { TEXTS } = mod();
  const D = demo();
  assert.equal(TEXTS.noProblems, D.NO_PROBLEMS_TEXT);
  assert.equal(TEXTS.simulatedImage, D.SIMULATED_IMAGE_TEXT);
  assert.equal(TEXTS.budget, 'Budget: ' + D.formatWeight(150000) + ' per zip.');
  assert.equal(TEXTS.budget, 'Budget: 150.0 KB per zip.');
});

// --- events: console, exceptions, requests ---------------------------------------------------------

test('classifyEvents: expected 404s pass only on their own page, favicon everywhere', () => {
  const { classifyEvents } = mod();
  const paris = { type: 'response', url: BASE + '/300x250/images/paris.svg', status: 404 };
  const sim = { type: 'response', url: BASE + '/300x250/images/simulated-failure.svg', status: 404 };
  const fav = { type: 'response', url: BASE + '/favicon.ico', status: 404 };
  assert.deepEqual(classifyEvents([paris, fav], page('broken')), []);
  assert.deepEqual(classifyEvents([sim, fav], page('image-fail')), []);
  assert.deepEqual(classifyEvents([fav], page('300x600-berlin')), []);
  assert.deepEqual(texts(classifyEvents([paris], page('landing'))), ['landing page: HTTP 404 ' + paris.url]);
  assert.deepEqual(texts(classifyEvents([sim], page('broken'))), ['broken row: HTTP 404 ' + sim.url]);
  assert.deepEqual(texts(classifyEvents([paris], page('300x250-london'))), ['300x250 london: HTTP 404 ' + paris.url]);
});

test('classifyEvents: any other 4xx or 5xx is a problem, an expected URL with another status too', () => {
  const { classifyEvents } = mod();
  const css = { type: 'response', url: BASE + '/300x600/size.css', status: 404 };
  const demoCss = { type: 'response', url: BASE + '/demo.css', status: 403 };
  const paris500 = { type: 'response', url: BASE + '/300x250/images/paris.svg', status: 500 };
  const enabler = { type: 'response', url: 'https://s0.2mdn.net/ads/studio/Enabler.js', status: 503 };
  assert.deepEqual(texts(classifyEvents([css, demoCss, paris500, enabler], page('broken'))), [
    'broken row: HTTP 404 ' + css.url,
    'broken row: HTTP 403 ' + demoCss.url,
    'broken row: HTTP 500 ' + paris500.url,
    'broken row: HTTP 503 ' + enabler.url
  ]);
});

test('classifyEvents: 2xx and 3xx responses and non-http URLs are fine', () => {
  const { classifyEvents } = mod();
  const events = [200, 204, 301, 304, 399].map((status) => ({ type: 'response', url: BASE + '/demo.js', status }))
    .concat([{ type: 'response', url: 'data:image/svg+xml,<svg/>', status: 404 }, { type: 'response', url: 'about:blank', status: 0 }]);
  assert.deepEqual(classifyEvents(events, page('landing')), []);
});

test('classifyEvents: failed requests are problems, except canceled and aborted ones', () => {
  const { classifyEvents } = mod();
  const dns = { type: 'failed', url: 'https://s0.2mdn.net/ads/studio/Enabler.js', errorText: 'net::ERR_NAME_NOT_RESOLVED', canceled: false };
  const canceled = { type: 'failed', url: BASE + '/300x250/?row=en', errorText: 'net::ERR_ABORTED', canceled: true };
  const aborted = { type: 'failed', url: BASE + '/300x250/?row=en', errorText: 'net::ERR_ABORTED', canceled: false };
  assert.deepEqual(texts(classifyEvents([dns, canceled, aborted], page('landing'))),
    ['landing page: request failed (net::ERR_NAME_NOT_RESOLVED) ' + dns.url]);
});

test('classifyEvents: console errors and uncaught exceptions are problems; warnings, logs and network echoes are not', () => {
  const { classifyEvents } = mod();
  const events = [
    { type: 'console', level: 'error', source: 'console-api', text: 'boom' },
    { type: 'console', level: 'warning', source: 'console-api', text: 'Vela Air banner: feed problems' },
    { type: 'console', level: 'info', source: 'console-api', text: 'info' },
    { type: 'console', level: 'log', source: 'console-api', text: 'log' },
    { type: 'console', level: 'debug', source: 'console-api', text: 'debug' },
    { type: 'console', level: 'error', source: 'network', text: 'Failed to load resource: the server responded with a status of 404 ()',
      url: BASE + '/300x250/images/paris.svg' },
    { type: 'console', level: 'error', source: 'javascript', text: 'Refused to execute script' },
    { type: 'exception', text: 'Uncaught TypeError: x is not a function' }
  ];
  assert.deepEqual(texts(classifyEvents(events, page('broken'))), [
    'broken row: console error: boom',
    'broken row: console error: Refused to execute script',
    'broken row: uncaught exception: Uncaught TypeError: x is not a function'
  ]);
});

// Chrome 158 logs this for Enabler.js's own unload listener on every page (Log.entryAdded, real shape):
// { source: 'violation', level: 'error', text: 'Permissions policy violation: unload is not allowed in this document.',
//   url: 'https://s0.2mdn.net/ads/studio/Enabler.js', lineNumber: 157, stackTrace: {...} }
const UNLOAD_TEXT = 'Permissions policy violation: unload is not allowed in this document.';
function unloadEntry(extra) {
  return Object.assign({ type: 'console', level: 'error', source: 'violation', text: UNLOAD_TEXT, url: ENABLER_URL }, extra);
}

test('EXPECTED_CONSOLE: exactly one entry, the Enabler unload violation, at the Enabler URL the banners load', () => {
  const { EXPECTED_CONSOLE } = mod();
  assert.deepEqual(plain(EXPECTED_CONSOLE), [
    { source: 'violation', text: 'unload is not allowed in this document', url: ENABLER_URL }
  ]);
  for (const size of fs.readdirSync(path.join(ROOT, 'src', 'sizes'))) {
    const html = read(path.join(ROOT, 'src', 'sizes', size, 'index.html'));
    assert.ok(html.includes('<script src="' + ENABLER_URL + '"></script>'), size + ' loads Enabler.js from ' + ENABLER_URL);
  }
  assert.match(read(path.join(ROOT, 'build', 'preflight.js')), new RegExp("ENABLER_URL = '" + ENABLER_URL.replace(/[.\/]/g, '\\$&') + "'"));
});

test('dev/live-check.js header comment names the expected Enabler unload violation', () => {
  const source = read(CHECK_FILE);
  const header = source.slice(0, source.search(/^const /m));
  assert.match(header, /unload is not allowed in this document/, 'the header quotes the ignored message');
  assert.match(header, /Enabler/, 'the header says it comes from Enabler.js');
});

test('classifyEvents: the Enabler unload violation is expected, with its URL or without one, on every page', () => {
  const { classifyEvents, pagePlan } = mod();
  const entries = [unloadEntry(), unloadEntry({ url: undefined }), unloadEntry({ url: '' }), unloadEntry({ url: ENABLER_URL + '#x' })];
  delete entries[1].url;
  for (const p of pagePlan(BASE)) {
    assert.deepEqual(classifyEvents(entries.slice(0, 3), p), [], p.label);
  }
  // A fragment is not the Enabler URL: exact comparison only.
  assert.equal(classifyEvents([entries[3]], page('landing')).length, 1);
});

test('classifyEvents: only that exact entry is expected; other violations, other Enabler errors and other URLs are problems', () => {
  const { classifyEvents } = mod();
  const otherViolation = unloadEntry({ text: 'Permissions policy violation: camera is not allowed in this document.' });
  const otherEnabler = unloadEntry({ source: 'javascript', text: 'Uncaught Error from Enabler' });
  const otherEnablerViolation = unloadEntry({ text: 'Some other violation from Enabler.js' });
  const sameTextOtherUrl = unloadEntry({ url: BASE + '/300x250/main.js' });
  const sameTextOtherGoogleUrl = unloadEntry({ url: 'https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js' });
  const sameTextOtherSource = unloadEntry({ source: 'javascript' });
  const sameTextConsoleApi = unloadEntry({ source: 'console-api', url: undefined });
  const caseChanged = unloadEntry({ text: 'Permissions policy violation: Unload is not allowed in this document.' });
  const events = [otherViolation, otherEnabler, otherEnablerViolation, sameTextOtherUrl, sameTextOtherGoogleUrl,
    sameTextOtherSource, sameTextConsoleApi, caseChanged];
  assert.deepEqual(texts(classifyEvents(events, page('300x250-london'))), [
    '300x250 london: console error: ' + otherViolation.text,
    '300x250 london: console error: ' + otherEnabler.text,
    '300x250 london: console error: ' + otherEnablerViolation.text,
    '300x250 london: console error: ' + UNLOAD_TEXT,
    '300x250 london: console error: ' + UNLOAD_TEXT,
    '300x250 london: console error: ' + UNLOAD_TEXT,
    '300x250 london: console error: ' + UNLOAD_TEXT,
    '300x250 london: console error: ' + caseChanged.text
  ]);
});

test('a clean run with the expected Enabler entries on all 13 pages is 0 problems: nothing printed, a README line', () => {
  const { classifyEvents, pagePlan, formatSummary, readmeLine, exitCodeFor } = mod();
  const problems = [];
  for (const p of pagePlan(BASE)) {
    problems.push(...classifyEvents([unloadEntry(), unloadEntry(), { type: 'response', url: BASE + '/favicon.ico', status: 404 }], p));
  }
  assert.deepEqual(problems, []);
  assert.equal(exitCodeFor(problems), 0);
  assert.equal(formatSummary({ base: BASE, pages: 13, downloads: 6, problems }),
    'Live check of ' + BASE + ': 13 pages, 6 downloads, 0 problems.');
  assert.notEqual(readmeLine({ base: BASE, date: '2026-12-08', pages: 13, downloads: 6 }), null);
});

test('classifyEvents: no events, no problems; problems keep the event order', () => {
  const { classifyEvents } = mod();
  assert.deepEqual(classifyEvents([], page('phone')), []);
  const out = classifyEvents([
    { type: 'exception', text: 'a' },
    { type: 'response', url: BASE + '/x', status: 404 },
    { type: 'console', level: 'error', source: 'console-api', text: 'b' }
  ], page('phone'));
  assert.deepEqual(plain(out), [
    { page: 'phone 375x800', text: 'uncaught exception: a' },
    { page: 'phone 375x800', text: 'HTTP 404 ' + BASE + '/x' },
    { page: 'phone 375x800', text: 'console error: b' }
  ]);
});

// --- page state -----------------------------------------------------------------------------------

function cleanBanner(size) {
  const [width, height] = size.split('x').map(Number);
  return { ready: true, box: { width, height }, scroll: { width, height }, overflow: [], fitProblems: [], noImage: false };
}

test('stateProblems: a clean banner page has none', () => {
  const { stateProblems } = mod();
  for (const id of ['300x250-london', '300x600-berlin', '728x90-budapest']) {
    const p = page(id);
    assert.deepEqual(stateProblems(p, cleanBanner(p.size)), [], id);
  }
});

test('stateProblems: no snapshot or a banner that never reaches is-ready is one problem', () => {
  const { stateProblems } = mod();
  const p = page('300x250-london');
  assert.deepEqual(texts(stateProblems(p, null)), ['300x250 london: the page could not be read']);
  const notReady = { ...cleanBanner('300x250'), ready: false, overflow: null, fitProblems: null };
  assert.deepEqual(texts(stateProblems(p, notReady)), ['300x250 london: the banner never reached is-ready']);
});

test('stateProblems: box size mismatch, scrolling, overflow, fit problems and a missing scene', () => {
  const { stateProblems } = mod();
  const p = page('728x90-berlin');
  const snap = cleanBanner('728x90');
  assert.match(texts(stateProblems(p, { ...snap, box: { width: 728, height: 250 } }))[0], /^728x90 berlin: the banner box is 728x250, not 728x90$/);
  assert.match(texts(stateProblems(p, { ...snap, scroll: { width: 760, height: 90 } }))[0], /^728x90 berlin: the page scrolls: 760x90 content in a 728x90 viewport$/);
  const overflow = [{ element: '.headline', reason: 'text-overflow', detail: {} }];
  assert.match(texts(stateProblems(p, { ...snap, overflow }))[0], /^728x90 berlin: overflow: .*\.headline.*text-overflow/);
  assert.match(texts(stateProblems(p, { ...snap, fitProblems: [{ key: 'headline' }] }))[0], /^728x90 berlin: fit problems: .*headline/);
  assert.match(texts(stateProblems(p, { ...snap, fitProblems: null }))[0], /^728x90 berlin: fit problems: Banner\.fitProblems is missing$/);
  assert.deepEqual(texts(stateProblems(p, { ...snap, noImage: true })), ['728x90 berlin: the destination scene did not load']);
  assert.equal(stateProblems(p, { ...snap, box: { width: 1, height: 1 }, noImage: true, overflow }).length, 3, 'one problem per failed check');
});

function cleanLanding() {
  const { downloadPlan, TEXTS } = mod();
  return { ready: true, controlsShown: true, feedCells: 10, downloads: downloadPlan(BASE).map((d) => d.url), budget: TEXTS.budget };
}

test('stateProblems: the landing page needs the banner ready, the controls, a 10-cell feed row, 6 downloads and the budget line', () => {
  const { stateProblems } = mod();
  const p = page('landing');
  assert.deepEqual(stateProblems(p, cleanLanding()), []);
  assert.deepEqual(texts(stateProblems(p, { ...cleanLanding(), controlsShown: false })), ['landing page: the controls are hidden']);
  assert.deepEqual(texts(stateProblems(p, { ...cleanLanding(), feedCells: 0 })), ['landing page: the feed row table has 0 cells, not 10']);
  const five = cleanLanding().downloads.slice(0, 5);
  assert.match(texts(stateProblems(p, { ...cleanLanding(), downloads: five }))[0], /^landing page: the download links are .*, not .*728x90\.png/);
  const swapped = cleanLanding().downloads.slice();
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  assert.equal(stateProblems(p, { ...cleanLanding(), downloads: swapped }).length, 1, 'order matters');
  assert.deepEqual(texts(stateProblems(p, { ...cleanLanding(), budget: '' })), ['landing page: the budget line is "", not "Budget: 150.0 KB per zip."']);
});

test('stateProblems: a landing page whose banner never gets ready still has its downloads and budget checked', () => {
  const { stateProblems } = mod();
  const p = page('landing');
  const out = texts(stateProblems(p, { ...cleanLanding(), ready: false, feedCells: 0, budget: 'x' }));
  assert.deepEqual(out, ['landing page: the banner never reached is-ready', 'landing page: the budget line is "x", not "Budget: 150.0 KB per zip."']);
});

test('stateProblems: the broken row must fail its image and list its problems', () => {
  const { stateProblems, TEXTS } = mod();
  const p = page('broken');
  const clean = { ...cleanBanner('300x250'), noImage: true, problemLines: ['Price: "#N/A" is not a price, so no price is shown.'] };
  assert.deepEqual(stateProblems(p, clean), []);
  assert.match(texts(stateProblems(p, { ...clean, noImage: false }))[0], /^broken row: the image did not fail/);
  assert.match(texts(stateProblems(p, { ...clean, problemLines: [] }))[0], /^broken row: the problem list/);
  assert.match(texts(stateProblems(p, { ...clean, problemLines: [TEXTS.noProblems] }))[0], /^broken row: the problem list/);
  assert.match(texts(stateProblems(p, { ...clean, overflow: [{ element: '.cta', reason: 'overlap', detail: {} }] }))[0], /^broken row: overflow:/);
});

test('stateProblems: the failing image must show the no-image fallback and the simulated line', () => {
  const { stateProblems, TEXTS } = mod();
  const p = page('image-fail');
  const clean = { ...cleanBanner('300x250'), noImage: true, problemLines: [TEXTS.simulatedImage] };
  assert.deepEqual(stateProblems(p, clean), []);
  assert.match(texts(stateProblems(p, { ...clean, noImage: false }))[0], /^failing image: the image did not fail/);
  assert.match(texts(stateProblems(p, { ...clean, problemLines: [TEXTS.noProblems] }))[0], /^failing image: the problem list/);
});

test('stateProblems: on the phone the banner starts within the first screen and nothing scrolls sideways', () => {
  const { stateProblems } = mod();
  const p = page('phone');
  const clean = { ready: true, frameTop: 243, viewportHeight: 800, scrollWidth: 375, clientWidth: 375 };
  assert.deepEqual(stateProblems(p, clean), []);
  assert.deepEqual(stateProblems(p, { ...clean, frameTop: 0 }), []);
  assert.deepEqual(texts(stateProblems(p, { ...clean, frameTop: 884 })),
    ['phone 375x800: the banner starts at 884 px, below the first screen (800 px)']);
  assert.equal(stateProblems(p, { ...clean, frameTop: 800 }).length, 1, 'exactly at the fold is below it');
  assert.deepEqual(texts(stateProblems(p, { ...clean, scrollWidth: 412 })),
    ['phone 375x800: the page scrolls sideways (412 px content in 375 px)']);
  assert.deepEqual(texts(stateProblems(p, { ...clean, ready: false })), ['phone 375x800: the banner never reached is-ready']);
});

// --- downloads ------------------------------------------------------------------------------------

const ZIP_HEAD = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function cleanDownloads() {
  return mod().downloadPlan(BASE).map((d) => ({
    url: d.url, status: 200, contentType: d.type, head: d.type === 'image/png' ? PNG_HEAD : ZIP_HEAD
  }));
}

test('downloadProblems: 200 with the right type and signature is fine; type parameters and case are ignored', () => {
  const { downloadProblems } = mod();
  assert.deepEqual(downloadProblems(cleanDownloads()), []);
  const loose = cleanDownloads().map((r) => ({ ...r, contentType: r.contentType.toUpperCase() + '; charset=binary' }));
  assert.deepEqual(downloadProblems(loose), []);
});

test('downloadProblems: wrong status, wrong type, wrong bytes, fetch error', () => {
  const { downloadProblems } = mod();
  const results = cleanDownloads();
  results[0] = { ...results[0], status: 404, contentType: 'text/plain', head: Buffer.from('Not Found') };
  results[1] = { ...results[1], contentType: 'text/html' };
  results[2] = { ...results[2], head: PNG_HEAD };
  results[3] = { ...results[3], head: ZIP_HEAD };
  results[4] = { url: results[4].url, error: 'fetch failed' };
  assert.deepEqual(texts(downloadProblems(results)), [
    'downloads: HTTP 404 ' + BASE + '/zips/300x250.zip',
    'downloads: ' + BASE + '/backup/300x250.png is served as "text/html", not image/png',
    'downloads: ' + BASE + '/zips/300x600.zip is not a zip file',
    'downloads: ' + BASE + '/backup/300x600.png is not a PNG file',
    'downloads: ' + BASE + '/zips/728x90.zip could not be fetched (fetch failed)'
  ]);
});

test('downloadProblems: a missing content type is a problem', () => {
  const { downloadProblems } = mod();
  const results = cleanDownloads();
  results[5] = { ...results[5], contentType: null };
  assert.deepEqual(texts(downloadProblems(results)), ['downloads: ' + BASE + '/backup/728x90.png is served as "", not image/png']);
});

// --- output ---------------------------------------------------------------------------------------

test('formatProblem: "<page>: <text>"', () => {
  assert.equal(mod().formatProblem({ page: 'broken row', text: 'HTTP 404 x' }), 'broken row: HTTP 404 x');
});

test('formatSummary: one line with pages, downloads and problems (singular for one)', () => {
  const { formatSummary } = mod();
  assert.equal(formatSummary({ base: BASE, pages: 13, downloads: 6, problems: [] }),
    'Live check of ' + BASE + ': 13 pages, 6 downloads, 0 problems.');
  assert.equal(formatSummary({ base: LOCAL, pages: 13, downloads: 6, problems: [{ page: 'a', text: 'b' }] }),
    'Live check of ' + LOCAL + ': 13 pages, 6 downloads, 1 problem.');
  assert.equal(formatSummary({ base: BASE, pages: 13, downloads: 6, problems: [{}, {}, {}] }),
    'Live check of ' + BASE + ': 13 pages, 6 downloads, 3 problems.');
});

test('readmeLine: a ready-to-paste line for an https URL, nothing for a local one', () => {
  const { readmeLine } = mod();
  assert.equal(readmeLine({ base: BASE, date: '2026-12-08', pages: 13, downloads: 6 }),
    '- Live check, 2026-12-08: `npm run live-check` against <' + BASE + '> loaded 13 pages and 6 downloads in headless Chrome with the real Enabler: 0 problems.');
  assert.equal(readmeLine({ base: LOCAL, date: '2026-12-08', pages: 13, downloads: 6 }), null);
  assert.equal(readmeLine({ base: 'http://localhost:51234', date: '2026-12-08', pages: 13, downloads: 6 }), null);
  const line = readmeLine({ base: BASE, date: '2026-12-08', pages: 13, downloads: 6 });
  assert.doesNotMatch(line, /\b\d{2,}\s+(unit |automated )?tests\b/i, 'passes the README "no test count" rule');
});
