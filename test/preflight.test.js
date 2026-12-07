'use strict';

// Milestone 4, feature 8: the offline preflight for Google's HTML5 validator.
// See docs/milestones/04-package-and-publish/08-html5-validator-run.md.
// The preflight is our own approximation of what the validator cares about, not Google's rules.
// Fake zips are written in memory with build/zip.js; nothing here touches the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipEntries } = require('../build/zip.js');

const ROOT = path.join(__dirname, '..');
const PREFLIGHT_FILE = path.join(ROOT, 'build', 'preflight.js');
const SIZES = ['300x250', '300x600', '728x90'];
const ENABLER = 'https://s0.2mdn.net/ads/studio/Enabler.js';
const NOTE = "This is our own approximation, not Google's validator. Upload each zip at " +
  'https://h5validator.appspot.com/dcm/asset and record the result in docs/validator.md.';

function load() {
  return require(PREFLIGHT_FILE);
}

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function html({ w = 300, h = 250, adSize = true, enabler = true, enablerLast = false, body = '' } = {}) {
  const meta = adSize ? `  <meta name="ad.size" content="width=${w},height=${h}">\n` : '';
  const enablerTag = enabler ? `  <script src="${ENABLER}"></script>\n` : '';
  const local = '  <script src="main.js"></script>\n';
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n' + meta +
    '  <title>t</title>\n  <link rel="stylesheet" href="banner.css">\n</head>\n<body>\n' +
    (enablerLast ? local + enablerTag : enablerTag + local) + body + '</body>\n</html>\n';
}

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>\n';

// A clean banner as a { name: string|Buffer } map.
function files(overrides = {}) {
  const base = {
    'index.html': html(),
    'banner.css': '.banner { background: url(images/bg.svg) no-repeat; }\n',
    'main.js': "Enabler.exitOverride('Exit', 'https://example.com/');\n",
    'images/bg.svg': SVG,
  };
  const out = { ...base, ...overrides };
  for (const key of Object.keys(out)) {
    if (out[key] === undefined) delete out[key];
  }
  return out;
}

function zip(map) {
  return zipEntries(Object.entries(map).map(([name, data]) => ({ name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) })));
}

function check(map, size = '300x250') {
  return load().checkZip(size, zip(map));
}

function rulesOf(problems) {
  return problems.map((p) => p.rule);
}

function assertOnly(problems, rule, mention) {
  assert.ok(problems.length >= 1, 'expected a ' + rule + ' problem, got none');
  assert.deepEqual([...new Set(rulesOf(problems))], [rule], JSON.stringify(problems));
  for (const p of problems) {
    assert.equal(typeof p.message, 'string');
    assert.ok(!p.message.includes('\n'), 'one line: ' + p.message);
  }
  if (mention) {
    assert.ok(problems.some((p) => p.message.includes(mention)), `a message names ${mention}: ${JSON.stringify(problems)}`);
  }
}

// --- exports and rules ---

test('exports the rules, constants and functions', () => {
  const mod = load();
  for (const name of ['readZipEntries', 'checkZip', 'main']) {
    assert.equal(typeof mod[name], 'function', name);
  }
  assert.equal(mod.MAX_FILES, 100);
  assert.equal(mod.ENABLER_URL, ENABLER);
  assert.equal(mod.VALIDATOR_URL, 'https://h5validator.appspot.com/dcm/asset');
  assert.equal(mod.PREFLIGHT_NOTE, NOTE);
});

test('RULES: ids, order and tags; frozen', () => {
  const { RULES } = load();
  assert.ok(Object.isFrozen(RULES));
  assert.deepEqual(RULES.map((r) => [r.id, r.tag]), [
    ['zip-readable', 'ours'],
    ['one-html', 'ours'],
    ['ad-size', 'ours'],
    ['file-count', 'unverified'],
    ['zip-bytes', 'unverified'],
    ['file-names', 'unverified'],
    ['no-junk', 'ours'],
    ['local-refs', 'ours'],
    ['no-local-paths', 'ours'],
    ['https-only', 'ours'],
    ['enabler', 'ours'],
    ['exits', 'ours'],
  ]);
  for (const r of RULES) {
    assert.equal(typeof r.text, 'string');
    assert.ok(r.text.length > 0, r.id + ' has text');
  }
});

test('the budget is imported from build.js, not written again', () => {
  const source = fs.readFileSync(PREFLIGHT_FILE, 'utf8');
  assert.ok(!/150[_ ]?000/.test(source), 'no literal 150000 in preflight.js');
  assert.match(source, /BUDGET_BYTES/);
});

test('preflight.js requires only node: built-ins and ./build.js', () => {
  const source = fs.readFileSync(PREFLIGHT_FILE, 'utf8');
  const required = [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
  assert.ok(required.length > 0);
  for (const name of required) {
    assert.ok(name.startsWith('node:') || name === './build.js', 'unexpected require ' + name);
  }
});

// --- readZipEntries ---

test('readZipEntries returns names and data of a build/zip.js archive', () => {
  const entries = load().readZipEntries(zip({ 'a.txt': 'hello', 'b/c.txt': 'x'.repeat(500) }));
  assert.deepEqual(entries.map((e) => e.name), ['a.txt', 'b/c.txt']);
  assert.equal(entries[0].data.toString(), 'hello');
  assert.equal(entries[1].data.toString(), 'x'.repeat(500));
});

test('readZipEntries throws on garbage', () => {
  const { readZipEntries } = load();
  assert.throws(() => readZipEntries(Buffer.from('not a zip at all, just text')), Error);
});

// --- checkZip ---

test('checkZip: argument errors', () => {
  const { checkZip } = load();
  const buf = zip(files());
  assert.throws(() => checkZip('300-250', buf), TypeError);
  assert.throws(() => checkZip(undefined, buf), TypeError);
  assert.throws(() => checkZip('300x250', 'buf'), TypeError);
});

test('checkZip: the clean fixture has no problems', () => {
  assert.deepEqual(check(files()), []);
});

test('checkZip: a deflated clean fixture has no problems either', () => {
  const big = '/* ' + 'padding '.repeat(400) + '*/\n';
  assert.deepEqual(check(files({ 'main.js': big + "Enabler.exitOverride('Exit', 'https://example.com/');\n" })), []);
});

test('zip-readable: garbage bytes give one problem and nothing else', () => {
  const problems = load().checkZip('300x250', crypto.randomBytes(200));
  assert.deepEqual(rulesOf(problems), ['zip-readable']);
});

test('zip-readable: a corrupted CRC is caught', () => {
  const buf = zip(files());
  // The first local header's CRC is at offset 14; flip one bit.
  buf[14] ^= 0x01;
  // Keep the central copy equal so only the data check can catch it.
  const cd = buf.readUInt32LE(buf.length - 22 + 16);
  buf[cd + 16] ^= 0x01;
  assertOnly(load().checkZip('300x250', buf), 'zip-readable');
});

test('one-html: no HTML file', () => {
  assertOnly(check(files({ 'index.html': undefined })), 'one-html');
});

test('one-html: two HTML files', () => {
  assertOnly(check(files({ 'other.htm': '<!DOCTYPE html><p>x</p>' })), 'one-html', 'other.htm');
});

test('one-html: wrong name or not at the root', () => {
  assertOnly(check(files({ 'index.html': undefined, 'Index.html': html() })), 'one-html', 'Index.html');
  const nested = check(files({ 'index.html': undefined, 'ad/index.html': html() }));
  assert.ok(rulesOf(nested).includes('one-html'), JSON.stringify(nested));
  assert.ok(nested.find((p) => p.rule === 'one-html').message.includes('ad/index.html'));
});

test('ad-size: missing meta', () => {
  assertOnly(check(files({ 'index.html': html({ adSize: false }) })), 'ad-size');
});

test('ad-size: dimensions differ from the zip name', () => {
  assertOnly(check(files({ 'index.html': html({ w: 300, h: 600 }) }), '300x250'), 'ad-size', '300x250');
  assert.deepEqual(check(files({ 'index.html': html({ w: 728, h: 90 }) }), '728x90'), []);
});

test('file-count: 100 entries pass, 101 fail', () => {
  const hundred = files();
  for (let i = 0; Object.keys(hundred).length < 100; i++) hundred[`images/f${i}.svg`] = SVG;
  assert.deepEqual(check(hundred), []);
  hundred['images/extra.svg'] = SVG;
  assertOnly(check(hundred), 'file-count', '101');
});

test('zip-bytes: a zip over 150 000 bytes fails', () => {
  const problems = check(files({ 'images/noise.bin': crypto.randomBytes(151000) }));
  assertOnly(problems, 'zip-bytes');
});

test('file-names: spaces and non-ASCII fail', () => {
  assertOnly(check(files({ 'images/my image.svg': SVG })), 'file-names', 'my image.svg');
  assertOnly(check(files({ 'images/café.svg': SVG })), 'file-names', 'café.svg');
  assert.deepEqual(check(files({ 'images/ok_name-1.v2.svg': SVG })), []);
});

test('no-junk: .DS_Store, __MACOSX and Thumbs.db', () => {
  assertOnly(check(files({ '.DS_Store': 'x' })), 'no-junk', '.DS_Store');
  assertOnly(check(files({ 'images/.DS_Store': 'x' })), 'no-junk', '.DS_Store');
  assertOnly(check(files({ '__MACOSX/images/bg.svg': 'x' })), 'no-junk', '__MACOSX');
  assertOnly(check(files({ 'Thumbs.db': 'x' })), 'no-junk', 'Thumbs.db');
});

test('local-refs: a script missing from the zip', () => {
  assertOnly(check(files({ 'index.html': html({ body: '<script src="gone.js"></script>\n' }) })), 'local-refs', 'gone.js');
});

test('local-refs: CSS url() resolves relative to the CSS file', () => {
  const nestedCss = {
    'index.html': html().replace('href="banner.css"', 'href="css/banner.css"'),
    'banner.css': undefined,
    'css/banner.css': ".banner { background: url('../images/bg.svg'); }\n.x { background: url(\"missing.png\"); }\n",
  };
  assertOnly(check(files(nestedCss)), 'local-refs', 'missing.png');
});

test('local-refs: query strings and fragments are stripped; https and data: are skipped', () => {
  const body = '<img src="images/bg.svg?v=2" alt="">\n<a href="#top">t</a>\n' +
    '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="">\n<link rel="preconnect" href="https://fonts.example.com">\n';
  assert.deepEqual(check(files({ 'index.html': html({ body }) })), []);
});

test('no-local-paths: root-absolute and file: references, and /Users/ strings', () => {
  const abs = check(files({ 'index.html': html({ body: '<script src="/abs.js"></script>\n' }) }));
  assertOnly(abs, 'no-local-paths', '/abs.js');
  assertOnly(check(files({ 'index.html': html({ body: '<img src="file:///tmp/a.png" alt="">\n' }) })), 'no-local-paths', 'file:');
  assertOnly(check(files({ 'main.js': "var p = '/Users/someone/a.png';\nEnabler.exit('Exit');\n" })), 'no-local-paths', 'main.js');
});

test('https-only: http:// in HTML or JS fails, in SVG it does not', () => {
  assertOnly(check(files({ 'index.html': html({ body: '<script src="http://cdn.example.com/x.js"></script>\n' }) })), 'https-only', 'index.html');
  assertOnly(check(files({ 'main.js': "fetch('HTTP://example.com');\nEnabler.exit('Exit');\n" })), 'https-only', 'main.js');
  assert.deepEqual(check(files()), [], 'the fixture SVG has an http:// xmlns and passes');
});

test('enabler: missing, or after a local script', () => {
  assertOnly(check(files({ 'index.html': html({ enabler: false }) })), 'enabler');
  assertOnly(check(files({ 'index.html': html({ enablerLast: true }) })), 'enabler');
});

test('exits: window.open, clickTag, getURL, or no Enabler exit', () => {
  assertOnly(check(files({ 'main.js': "window.open('https://example.com');\nEnabler.exit('Exit');\n" })), 'exits', 'main.js');
  assertOnly(check(files({ 'main.js': "var clickTAG = 'https://example.com';\nEnabler.exit('Exit');\n" })), 'exits', 'main.js');
  assertOnly(check(files({ 'main.js': "getURL('https://example.com');\nEnabler.exit('Exit');\n" })), 'exits', 'main.js');
  assertOnly(check(files({ 'main.js': 'var nothing = 1;\n' })), 'exits');
});

test('problems come in RULES order', () => {
  const problems = check(files({
    'index.html': html({ enabler: false, body: '<script src="http://x.example.com/a.js"></script>\n' }),
    'main.js': 'var nothing = 1;\n',
    '.DS_Store': 'x',
  }));
  const order = load().RULES.map((r) => r.id);
  const seen = rulesOf(problems).map((id) => order.indexOf(id));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b), JSON.stringify(problems));
  for (const rule of ['no-junk', 'https-only', 'enabler', 'exits']) assert.ok(rulesOf(problems).includes(rule), rule);
});

// --- main ---

function fakeRoot(sizes) {
  const root = tmpDir('preflight-root-');
  for (const size of sizes) fs.mkdirSync(path.join(root, 'src', 'sizes', size), { recursive: true });
  const zipsDir = path.join(root, 'out', 'zips');
  fs.mkdirSync(zipsDir, { recursive: true });
  return { root, zipsDir };
}

function cleanZipFor(size) {
  const [w, h] = size.split('x').map(Number);
  return zip(files({ 'index.html': html({ w, h }) }));
}

function runMain(options) {
  const out = [];
  const err = [];
  const code = load().main({ ...options, log: (l) => out.push(l), error: (l) => err.push(l) });
  return { code, out, err };
}

test('main: all clean → 0, one ok line per size, the pass line, the note last', () => {
  const { root, zipsDir } = fakeRoot(SIZES);
  const bytes = {};
  for (const size of SIZES) {
    const buf = cleanZipFor(size);
    bytes[size] = buf.length;
    fs.writeFileSync(path.join(zipsDir, size + '.zip'), buf);
  }
  const { code, out, err } = runMain({ root, zipsDir });
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(out, [
    ...SIZES.map((s) => `${s}.zip: ok (4 files, ${bytes[s]} bytes)`),
    'Preflight passed for 3 zips.',
    NOTE,
  ]);
});

test('main: a missing zip, a bad zip and an extra zip → 1, every size still checked', () => {
  const { root, zipsDir } = fakeRoot(SIZES);
  fs.writeFileSync(path.join(zipsDir, '300x250.zip'), zip(files({ 'index.html': html({ adSize: false }) })));
  const good = cleanZipFor('728x90');
  fs.writeFileSync(path.join(zipsDir, '728x90.zip'), good);
  fs.writeFileSync(path.join(zipsDir, '160x600.zip'), cleanZipFor('160x600'));
  const { code, out, err } = runMain({ root, zipsDir });
  assert.equal(code, 1);
  assert.equal(err.filter((l) => l.startsWith('300x250.zip: [ad-size] ')).length, 1, err.join('\n'));
  assert.ok(err.includes(`300x600.zip: missing in ${zipsDir}. Run npm run build first.`), err.join('\n'));
  assert.ok(err.includes('160x600.zip: not a size under src/sizes/.'), err.join('\n'));
  assert.equal(err[err.length - 1], 'Preflight failed.');
  assert.ok(out.includes(`728x90.zip: ok (4 files, ${good.length} bytes)`), out.join('\n'));
  assert.ok(!out.some((l) => l.startsWith('Preflight passed')));
  assert.equal(out[out.length - 1], NOTE);
});

test('main: no sizes → 1', () => {
  const { root, zipsDir } = fakeRoot([]);
  const { code, err } = runMain({ root, zipsDir });
  assert.equal(code, 1);
  assert.ok(err.includes('No sizes under src/sizes/: nothing to check.'), err.join('\n'));
});

test('main: zipsDir defaults to <root>/dist/zips', () => {
  const root = tmpDir('preflight-default-');
  fs.mkdirSync(path.join(root, 'src', 'sizes', '300x250'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'zips'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'zips', '300x250.zip'), cleanZipFor('300x250'));
  const { code, err } = runMain({ root });
  assert.equal(code, 0, err.join('\n'));
});

// --- the real build ---

test('the real build passes the preflight', () => {
  const { build } = require('../build/build.js');
  const outDir = tmpDir('preflight-real-');
  build({ root: ROOT, outDir });
  const { code, out, err } = runMain({ root: ROOT, zipsDir: path.join(outDir, 'zips') });
  assert.deepEqual(err, []);
  assert.equal(code, 0);
  for (const size of SIZES) assert.ok(out.some((l) => l.startsWith(`${size}.zip: ok (`)), size);
  assert.ok(out.includes('Preflight passed for 3 zips.'));
});

// --- package.json ---

test('package.json: preflight builds first; other scripts unchanged; no dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.preflight, 'node build/build.js && node build/preflight.js');
  assert.equal(pkg.scripts.build, 'node build/build.js');
  assert.equal(pkg.scripts.deploy, 'node build/deploy.js');
  assert.equal(pkg.scripts.test, 'node --test');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
