'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BUILD_FILE = path.join(ROOT, 'build', 'build.js');
// Every size under test (as in layout.test.js).
const SIZES = ['300x250', '728x90', '300x600'];
const ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js';
const GSAP_URL = 'https://s0.2mdn.net/ads/studio/cached_libs/gsap_3.14.2_min.js';

function load() {
  return require(BUILD_FILE);
}

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(root, rel, body) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

// Every regular file under dir, as sorted relative POSIX paths (dotfiles included, so tests can see them).
function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

function visible(files) {
  return files.filter((f) => !f.split('/').some((part) => part.startsWith('.')));
}

// A throwaway repo-shaped root.
function fixtureRoot() {
  const root = tmpDir('dco-build-');
  write(root, 'package.json', '{}');
  write(root, 'secret.txt', 'secret');
  write(root, 'src/shared/feed.js', 'feed');
  write(root, 'src/shared/same.js', 'shared loses');
  write(root, 'src/shared/images/scene.svg', '<svg/>');
  write(root, 'src/shared/images/.DS_Store', 'junk');
  write(root, 'src/shared/.gitkeep', '');
  write(root, 'src/shared/.hidden/x.js', 'hidden');
  fs.mkdirSync(path.join(root, 'src', 'shared', 'empty'), { recursive: true });
  write(root, 'src/sizes/a/index.html', 'a index');
  write(root, 'src/sizes/a/size.css', 'a size');
  write(root, 'src/sizes/a/same.js', 'size wins');
  write(root, 'src/sizes/a/.gitkeep', '');
  write(root, 'src/sizes/b/index.html', 'b index');
  write(root, 'src/sizes/.hidden/index.html', 'hidden size');
  write(root, 'src/sizes/noindex/size.css', 'no index');
  return root;
}

const A_FILES = ['feed.js', 'images/scene.svg', 'index.html', 'same.js', 'size.css'];
const B_FILES = ['feed.js', 'images/scene.svg', 'index.html', 'same.js'];

// --- Reference checker for a built folder -------------------------------------------------

function parseAttrs(text) {
  const attrs = {};
  for (const m of text.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  }
  return attrs;
}

function htmlRefs(html) {
  const refs = [];
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)) {
    const attrs = parseAttrs(m[2]);
    for (const name of ['src', 'href']) {
      if (attrs[name] !== undefined) refs.push(attrs[name]);
    }
  }
  return refs;
}

function cssRefs(css) {
  return [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*?))\s*\)/gi)].map((m) =>
    (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).trim(),
  );
}

function isAllowedExternal(ref) {
  if (ref === ENABLER_URL) return true;
  // Room for Google-hosted GSAP (feature 8): Google's ad CDN, scripts only.
  return /^https:\/\/s0\.2mdn\.net\/[^\s?#]+\.js$/.test(ref);
}

// Returns a list of problems; [] means every reference stays inside dir.
function referenceProblems(dir, refs, from = '') {
  const problems = [];
  for (const raw of refs) {
    const ref = raw.trim();
    if (ref === '') {
      problems.push(`${from}: empty reference`);
      continue;
    }
    if (ref.startsWith('#') || /^data:/i.test(ref)) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) {
      if (!isAllowedExternal(ref)) problems.push(`${from}: external reference ${ref}`);
      continue;
    }
    if (ref.startsWith('/') || ref.startsWith('\\')) {
      problems.push(`${from}: root-absolute reference ${ref}`);
      continue;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(ref.split(/[?#]/)[0]);
    } catch (err) {
      problems.push(`${from}: bad encoding ${ref}`);
      continue;
    }
    const target = path.resolve(dir, path.dirname(from), decoded);
    const relative = path.relative(dir, target);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
      problems.push(`${from}: ${ref} points outside the folder`);
      continue;
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      problems.push(`${from}: ${ref} is missing`);
    }
  }
  return problems;
}

// Row 0's image as the built page serves it with no query: row.js (if built) then feed.js.
function feedImageUrl(dir) {
  const context = vm.createContext({ Enabler: { setDevDynamicContent() {} }, location: { search: '' } });
  context.window = context;
  for (const name of ['row.js', 'feed.js']) {
    const file = path.join(dir, name);
    if (name === 'row.js' && !fs.existsSync(file)) continue;
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  const feeds = context.devDynamicContent;
  const name = Object.keys(feeds)[0];
  return feeds[name][0].Destination_Image.Url;
}

// Every reference the built banner makes: index.html src/href, url() in every .css, the feed image.
function bannerProblems(dir) {
  const problems = [];
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  problems.push(...referenceProblems(dir, htmlRefs(html), 'index.html'));
  for (const rel of walk(dir).filter((f) => f.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(dir, rel), 'utf8');
    problems.push(...referenceProblems(dir, cssRefs(css), rel));
  }
  if (fs.existsSync(path.join(dir, 'feed.js'))) {
    problems.push(...referenceProblems(dir, [feedImageUrl(dir)], 'feed.js'));
  }
  return problems;
}

// --- package.json and module shape -------------------------------------------------------

test('package.json has a build script; dev and test scripts unchanged', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.build, 'node build/build.js');
  assert.equal(pkg.scripts.dev, 'node build/serve.js');
  assert.equal(pkg.scripts.test, 'node --test');
});

test('build.js exports listSizes, sizeFiles, buildSize and build', () => {
  const mod = load();
  for (const name of ['listSizes', 'sizeFiles', 'buildSize', 'build']) {
    assert.equal(typeof mod[name], 'function', `${name} is a function`);
  }
});

test('build.js uses only Node built-ins', () => {
  const source = fs.readFileSync(BUILD_FILE, 'utf8');
  for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    assert.match(m[1], /^node:/, `require('${m[1]}') is a node: built-in`);
  }
});

// --- Fixture root --------------------------------------------------------------------------

test('listSizes: sorted size folders, dot-names excluded', () => {
  const root = fixtureRoot();
  assert.deepEqual(load().listSizes(root), ['a', 'b', 'noindex']);
  assert.deepEqual(load().listSizes(tmpDir('dco-empty-')), []);
});

test('sizeFiles: shared overlaid by the size, dotfiles skipped, keys sorted', () => {
  const root = fixtureRoot();
  const { sizeFiles } = load();

  const a = sizeFiles(root, 'a');
  assert.ok(a instanceof Map);
  assert.deepEqual([...a.keys()], A_FILES);
  for (const value of a.values()) assert.ok(path.isAbsolute(value));
  const src = (rel) => path.join(root, ...rel.split('/'));
  assert.equal(a.get('same.js'), src('src/sizes/a/same.js'), 'size file wins');
  assert.equal(a.get('feed.js'), src('src/shared/feed.js'));
  assert.equal(a.get('images/scene.svg'), src('src/shared/images/scene.svg'));
  assert.equal(a.get('index.html'), src('src/sizes/a/index.html'));

  const b = sizeFiles(root, 'b');
  assert.deepEqual([...b.keys()], B_FILES);
  assert.equal(b.get('same.js'), src('src/shared/same.js'), 'shared file used when the size has none');
});

test('sizeFiles writes nothing', () => {
  const root = fixtureRoot();
  const before = walk(root);
  load().sizeFiles(root, 'a');
  assert.deepEqual(walk(root), before);
});

test('sizeFiles: unknown or unsafe size names throw with the name', () => {
  const root = fixtureRoot();
  const { sizeFiles } = load();
  for (const size of ['c', '..', '.', 'a/../b', 'a\\b', '']) {
    assert.throws(() => sizeFiles(root, size), (err) => err instanceof Error && err.message.includes(size), `size "${size}"`);
  }
});

test('sizeFiles: a size without index.html throws', () => {
  const root = fixtureRoot();
  assert.throws(
    () => load().sizeFiles(root, 'noindex'),
    (err) => err instanceof Error && err.message.includes('noindex') && err.message.includes('index.html'),
  );
});

test('sizeFiles: missing src/shared is not an error', () => {
  const root = tmpDir('dco-noshared-');
  write(root, 'src/sizes/a/index.html', 'a');
  assert.deepEqual([...load().sizeFiles(root, 'a').keys()], ['index.html']);
});

test('buildSize writes exactly the overlay, byte for byte, and returns the file list', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-out-');
  const result = load().buildSize({ root, size: 'a', outDir });
  const dir = path.join(outDir, 'a');
  assert.deepEqual(result, { size: 'a', dir, files: A_FILES });
  assert.deepEqual(walk(dir), A_FILES, 'no dotfiles, nothing extra');
  assert.equal(fs.readFileSync(path.join(dir, 'same.js'), 'utf8'), 'size wins');
  assert.equal(fs.readFileSync(path.join(dir, 'feed.js'), 'utf8'), 'feed');
  assert.equal(fs.readFileSync(path.join(dir, 'images/scene.svg'), 'utf8'), '<svg/>');
  assert.equal(fs.existsSync(path.join(dir, 'empty')), false, 'no empty directories');
});

test('buildSize cleans its own folder and leaves the rest of outDir alone', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-out-');
  write(outDir, 'a/stale.txt', 'old');
  write(outDir, 'a/images/old.svg', 'old');
  write(outDir, 'b/keep.txt', 'other size');
  write(outDir, 'index.html', 'demo page');
  load().buildSize({ root, size: 'a', outDir });
  assert.deepEqual(walk(path.join(outDir, 'a')), A_FILES);
  assert.equal(fs.readFileSync(path.join(outDir, 'b/keep.txt'), 'utf8'), 'other size');
  assert.equal(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'), 'demo page');
});

test('buildSize writes nothing for a size without index.html', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-out-');
  assert.throws(() => load().buildSize({ root, size: 'noindex', outDir }), /index\.html/);
  assert.equal(fs.existsSync(path.join(outDir, 'noindex')), false);
});

test('build: given sizes into outDir, defaulting outDir to <root>/dist', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-out-');
  const results = load().build({ root, outDir, sizes: ['a', 'b'] });
  assert.deepEqual(results.map((r) => r.size), ['a', 'b']);
  assert.deepEqual(walk(path.join(outDir, 'a')), A_FILES);
  assert.deepEqual(walk(path.join(outDir, 'b')), B_FILES);

  load().build({ root, sizes: ['b'] });
  assert.deepEqual(walk(path.join(root, 'dist', 'b')), B_FILES);
});

test('build: sizes default to every size folder (fails here on noindex)', () => {
  const root = fixtureRoot();
  assert.throws(() => load().build({ root, outDir: tmpDir('dco-out-') }), /noindex/);
  fs.rmSync(path.join(root, 'src', 'sizes', 'noindex'), { recursive: true });
  const results = load().build({ root, outDir: tmpDir('dco-out-') });
  assert.deepEqual(results.map((r) => r.size), ['a', 'b']);
});

// --- The reference checker itself --------------------------------------------------------

test('reference checker: catches missing, escaping, absolute and external references', () => {
  const dir = tmpDir('dco-refs-');
  write(dir, 'ok.js', '');
  write(dir, 'images/a.svg', '');
  write(path.dirname(dir), 'outside.js', '');
  const good = [ENABLER_URL, GSAP_URL, 'ok.js', './ok.js', 'images/a.svg', 'images/../ok.js', '#x', 'data:image/png;base64,AA=='];
  assert.deepEqual(referenceProblems(dir, good, 'index.html'), []);
  assert.deepEqual(referenceProblems(dir, ['../ok.js'], 'images/x.css'), []);
  const bad = ['missing.js', '../outside.js', '/ok.js', '//cdn.example.com/x.js', 'https://example.com/x.js', 'http://s0.2mdn.net/x.js', 'https://s0.2mdn.net/x.css', 'images', '', '../../x.svg'];
  for (const ref of bad) {
    assert.equal(referenceProblems(dir, [ref], 'index.html').length, 1, `"${ref}" is flagged`);
  }
});

test('reference checker: reads html src/href and css url() forms', () => {
  assert.deepEqual(
    htmlRefs('<link rel="stylesheet" href="a.css"><img src=\'b.svg\'><script src="c.js"></script><a href="#x">'),
    ['a.css', 'b.svg', 'c.js', '#x'],
  );
  assert.deepEqual(cssRefs('a{background:url(x.svg)} b{background:url( "y.png" )} c{src:url(\'z.woff2\')}'), ['x.svg', 'y.png', 'z.woff2']);
});

// --- The real sizes -------------------------------------------------------------------------

test('real repo: listSizes finds exactly the sizes under test', () => {
  assert.deepEqual(load().listSizes(ROOT), [...SIZES].sort());
});

function buildReal(size) {
  const outDir = tmpDir('dco-dist-');
  const result = load().buildSize({ root: ROOT, size, outDir });
  return { outDir, dir: path.join(outDir, size), result };
}

for (const SIZE of SIZES) {
  test(`real build ${SIZE}: index.html is byte-identical to the source`, () => {
    const { dir } = buildReal(SIZE);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'index.html')), fs.readFileSync(path.join(ROOT, 'src', 'sizes', SIZE, 'index.html')));
  });

  test(`real build ${SIZE}: every shared and size file is copied, size wins, no dotfiles`, () => {
    const { dir, result } = buildReal(SIZE);
    const sharedDir = path.join(ROOT, 'src', 'shared');
    const sizeDir = path.join(ROOT, 'src', 'sizes', SIZE);
    const shared = visible(walk(sharedDir));
    const own = visible(walk(sizeDir));
    const expected = [...new Set([...shared, ...own])].sort();
    assert.deepEqual(walk(dir), expected);
    assert.deepEqual(result.files, expected);
    for (const rel of expected) {
      const source = own.includes(rel) ? path.join(sizeDir, rel) : path.join(sharedDir, rel);
      assert.deepEqual(fs.readFileSync(path.join(dir, rel)), fs.readFileSync(source), `${rel} copied unchanged`);
    }
    for (const rel of ['index.html', 'size.css', 'banner.css', 'row.js', 'feed.js', 'fit.js', 'main.js', 'images/rome.svg', 'images/barcelona.svg', 'images/lisbon.svg']) {
      assert.ok(expected.includes(rel), `${rel} is in the build`);
    }
  });

  test(`real build ${SIZE}: the overlay agrees with the dev server for every file`, () => {
    const { resolveFile } = require(path.join(ROOT, 'build', 'serve.js'));
    const files = load().sizeFiles(ROOT, SIZE);
    for (const [rel, source] of files) {
      assert.equal(resolveFile(ROOT, `/${SIZE}/${rel}`), source, `/${SIZE}/${rel}`);
    }
  });

  test(`real build ${SIZE}: every reference stays inside dist/${SIZE} (Google-hosted scripts excepted)`, () => {
    const { dir } = buildReal(SIZE);
    assert.deepEqual(bannerProblems(dir), []);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    assert.ok(htmlRefs(html).includes(ENABLER_URL), 'the Enabler is still loaded');
    assert.ok(htmlRefs(html).includes(GSAP_URL), 'Google-hosted GSAP is loaded');
    assert.ok(htmlRefs(html).length >= 7, 'scripts and stylesheets were found by the checker');
  });
}

test('real build: a size has only index.html and size.css of its own; every other file is the shared one, byte for byte', () => {
  const built = SIZES.map((size) => buildReal(size).dir);
  const base = walk(built[0]);
  for (let i = 1; i < built.length; i++) {
    assert.deepEqual(walk(built[i]), base, `${SIZES[i]} has the same file list as ${SIZES[0]}`);
  }
  for (const rel of base.filter((r) => r !== 'index.html' && r !== 'size.css')) {
    const shared = fs.readFileSync(path.join(ROOT, 'src', 'shared', ...rel.split('/')));
    for (let i = 0; i < built.length; i++) {
      assert.deepEqual(fs.readFileSync(path.join(built[i], ...rel.split('/'))), shared, `${SIZES[i]}/${rel} is the shared file`);
    }
  }
});

test('real build: a broken reference in the built folder is caught', () => {
  const { dir } = buildReal('300x250');
  fs.rmSync(path.join(dir, 'images', 'rome.svg'));
  fs.appendFileSync(path.join(dir, 'banner.css'), '\n.x{background:url(../outside.png)}\n');
  const problems = bannerProblems(dir);
  assert.ok(problems.some((p) => p.includes('rome.svg')), 'missing feed image caught');
  assert.ok(problems.some((p) => p.includes('outside.png')), 'css url() escaping caught');
});

test('CLI: node build/build.js <outDir> builds every size there and exits 0', () => {
  const outDir = tmpDir('dco-cli-');
  const run = spawnSync(process.execPath, [BUILD_FILE, outDir], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split('\n');
  assert.equal(lines.length, SIZES.length, 'one line per size');
  for (const SIZE of SIZES) {
    const count = load().sizeFiles(ROOT, SIZE).size;
    assert.ok(lines.some((l) => l.endsWith(SIZE + ': ' + count + ' files')), `a "${SIZE}: ${count} files" line`);
    assert.ok(fs.statSync(path.join(outDir, SIZE, 'index.html')).isFile());
    assert.deepEqual(walk(path.join(outDir, SIZE)), [...load().sizeFiles(ROOT, SIZE).keys()]);
  }
});

// --- the dev-only check (feature 8) never reaches dist/ ---

test('build: files in a top-level dev/ folder are never copied', () => {
  const root = fixtureRoot();
  write(root, 'dev/check.html', 'check page');
  write(root, 'dev/overflow-check.js', 'check script');
  const outDir = tmpDir('dco-build-out-');
  load().build({ root, outDir, sizes: ['a', 'b'] });
  assert.deepEqual(walk(outDir).map((f) => f.split('/')[0]).filter((d, i, all) => all.indexOf(d) === i), ['a', 'b']);
  assert.deepEqual(walk(path.join(outDir, 'a')), A_FILES);
  assert.deepEqual(walk(path.join(outDir, 'b')), B_FILES);
  assert.deepEqual(walk(outDir).filter((f) => /check/.test(f)), []);
});

test('build: the real dist/ holds no dev file and no reference to the check', () => {
  const outDir = tmpDir('dco-build-real-');
  load().build({ root: ROOT, outDir });
  const devNames = fs.readdirSync(path.join(ROOT, 'dev'));
  assert.ok(devNames.includes('overflow-check.js') && devNames.includes('check.html'), 'dev/ holds the check files');
  const files = walk(outDir);
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.ok(!devNames.includes(path.posix.basename(file)), `${file} is not a dev file`);
    assert.ok(!file.split('/').includes('dev'), `${file} is not under a dev folder`);
    const body = fs.readFileSync(path.join(outDir, file), 'utf8');
    assert.doesNotMatch(body, /DevCheck|overflow-check|\/dev\//, `${file} does not mention the dev check`);
  }
});
