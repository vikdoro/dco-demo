'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const { readZip } = require('./read-zip.js');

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

// Milestone 3 feature 7: build.js may also require its own ./zip.js (itself built-ins only, see zip.test.js).
// Milestone 4 feature 6: and its own ./backup.js (built-ins only, see backup.test.js).
test('build.js uses only Node built-ins (and its own ./zip.js and ./backup.js)', () => {
  const source = fs.readFileSync(BUILD_FILE, 'utf8');
  for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (m[1] === './zip.js' || m[1] === './backup.js') continue;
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

// Milestone 3 feature 7: each line also names the size's zip and its exact weight in bytes.
// Milestone 4 feature 3 changed the output to a table of size and bytes (see test/budget.test.js);
// here each size has one "<size>  <bytes>" row.
test('CLI: node build/build.js <outDir> builds every size there and exits 0', () => {
  const outDir = tmpDir('dco-cli-');
  const run = spawnSync(process.execPath, [BUILD_FILE, outDir], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split('\n');
  for (const SIZE of SIZES) {
    const bytes = fs.statSync(path.join(outDir, 'zips', SIZE + '.zip')).size;
    assert.equal(lines.filter((l) => new RegExp('^' + SIZE + ' +' + bytes + '$').test(l)).length, 1, `one "${SIZE}  ${bytes}" row`);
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
  // Milestone 3 feature 7: zips/ is the only other top-level entry.
  assert.deepEqual(walk(outDir).map((f) => f.split('/')[0]).filter((d, i, all) => all.indexOf(d) === i), ['a', 'b', 'zips']);
  assert.deepEqual(walk(path.join(outDir, 'zips')), ['a.zip', 'b.zip']);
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

// --- the demo page (milestone 3, feature 1): demo/ is copied to the root of dist/ ---------

const DEMO_FILES = ['demo.css', 'demo.js', 'index.html'];
const DEMO_ROOT_FILES = ['demo.css', 'demo.js', 'index.html', 'manifest.js'];

// Fixture root plus a demo/ folder shaped like the real one.
function demoFixtureRoot() {
  const root = fixtureRoot();
  fs.rmSync(path.join(root, 'src', 'sizes', 'noindex'), { recursive: true });
  write(root, 'demo/index.html', 'demo index');
  write(root, 'demo/demo.js', 'demo script');
  write(root, 'demo/demo.css', 'demo style');
  write(root, 'demo/.DS_Store', 'junk');
  return root;
}

// Runs a manifest.js source as a classic script in a bare context and returns its DemoManifest.
function runManifest(source) {
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: 'manifest.js' });
  assert.deepEqual(Object.keys(context), ['DemoManifest'], 'manifest.js defines only DemoManifest');
  return JSON.parse(JSON.stringify(context.DemoManifest));
}

// Files directly in dir (no subfolders), sorted.
function rootFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
}

function rootDirs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

// The manifest entry a built size should have (milestone 3 feature 7): its zip's real size on disk.
function zipEntryOf(outDir, size) {
  return { size, bytes: fs.statSync(path.join(outDir, 'zips', size + '.zip')).size, zip: 'zips/' + size + '.zip' };
}

test('build.js exports buildDemo and manifestSource', () => {
  const mod = load();
  assert.equal(typeof mod.buildDemo, 'function');
  assert.equal(typeof mod.manifestSource, 'function');
});

test('manifestSource: a classic script defining DemoManifest with the given sizes, in order', () => {
  const { manifestSource } = load();
  const source = manifestSource(['300x250', '728x90', '300x600']);
  assert.equal(typeof source, 'string');
  assert.ok(source.endsWith('\n'));
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /=>|\b(let|const|class)\s|`|\bexport\b|\bimport\b/, 'ES5 classic script');
  assert.deepEqual(runManifest(source), { sizes: [{ size: '300x250' }, { size: '728x90' }, { size: '300x600' }] });
  assert.deepEqual(runManifest(manifestSource([])), { sizes: [] });
});

test('buildDemo copies demo/ flat to the root of outDir, byte for byte, and writes manifest.js for the given sizes', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-demo-out-');
  const result = load().buildDemo({ root, outDir, sizes: ['a', 'b'] });
  assert.equal(result.dir, path.resolve(outDir));
  assert.deepEqual(result.files, DEMO_ROOT_FILES);
  assert.deepEqual(walk(outDir), DEMO_ROOT_FILES, 'no dotfiles, nothing else');
  for (const name of DEMO_FILES) {
    assert.deepEqual(fs.readFileSync(path.join(outDir, name)), fs.readFileSync(path.join(root, 'demo', name)), `${name} copied unchanged`);
  }
  assert.equal(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'), load().manifestSource(['a', 'b']));
});

test('buildDemo leaves the size folders alone', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-demo-out-');
  load().buildSize({ root, size: 'a', outDir });
  load().buildDemo({ root, outDir, sizes: ['a'] });
  assert.deepEqual(walk(path.join(outDir, 'a')), A_FILES);
});

test('buildDemo: no demo/index.html, a demo/manifest.js or a subfolder in demo/ throws and writes nothing', () => {
  const cases = [
    ['no index', (root) => fs.rmSync(path.join(root, 'demo', 'index.html')), /index\.html/],
    ['manifest in demo/', (root) => write(root, 'demo/manifest.js', 'stale'), /manifest\.js/],
    ['subfolder', (root) => write(root, 'demo/images/x.svg', '<svg/>'), /images/],
  ];
  for (const [name, change, message] of cases) {
    const root = demoFixtureRoot();
    change(root);
    const outDir = tmpDir('dco-demo-out-');
    assert.throws(() => load().buildDemo({ root, outDir, sizes: ['a'] }), message, name);
    assert.deepEqual(walk(outDir), [], `${name}: nothing written`);
  }
});

test('build: with a demo/ folder, the demo sits at the root of outDir next to the size folders; the result is still one entry per size', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-demo-out-');
  const results = load().build({ root, outDir });
  assert.deepEqual(results.map((r) => r.size), ['a', 'b']);
  assert.deepEqual(rootFiles(outDir), DEMO_ROOT_FILES);
  // Milestone 3 feature 7: zips/ sits next to the size folders and each entry carries its weight.
  assert.deepEqual(rootDirs(outDir), ['a', 'b', 'zips']);
  assert.deepEqual(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')), { sizes: [zipEntryOf(outDir, 'a'), zipEntryOf(outDir, 'b')], budget: 150000 }); // + budget: M4 feature 3
});

test('build: the manifest lists exactly the sizes built', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-demo-out-');
  load().build({ root, outDir, sizes: ['b'] });
  assert.deepEqual(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')), { sizes: [zipEntryOf(outDir, 'b')], budget: 150000 }); // + budget: M4 feature 3
});

test('build: without a demo/ folder nothing is written at the root of outDir', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-demo-out-');
  load().build({ root, outDir, sizes: ['a', 'b'] });
  assert.deepEqual(rootFiles(outDir), []);
});

test('build: a size that fails to build stops the build before the demo is written', () => {
  const root = demoFixtureRoot();
  write(root, 'src/sizes/noindex/size.css', 'no index');
  const outDir = tmpDir('dco-demo-out-');
  assert.throws(() => load().build({ root, outDir }), /noindex/);
  assert.deepEqual(rootFiles(outDir), []);
  assert.ok(!fs.existsSync(path.join(outDir, 'zips')), 'no zips either');
});

test('real build: dist/ root holds exactly the demo files and manifest.js next to the size folders', () => {
  const outDir = tmpDir('dco-demo-real-');
  load().build({ root: ROOT, outDir });
  assert.deepEqual(rootFiles(outDir), DEMO_ROOT_FILES);
  // Milestone 3 feature 7: plus zips/, and every manifest entry carries its zip and weight.
  // Milestone 4 feature 6: plus backup/, and every manifest entry also carries its backup image.
  assert.deepEqual(rootDirs(outDir), [...SIZES, 'backup', 'zips'].sort());
  for (const name of DEMO_FILES) {
    assert.deepEqual(fs.readFileSync(path.join(outDir, name)), fs.readFileSync(path.join(ROOT, 'demo', name)), `${name} is demo/${name}`);
  }
  assert.deepEqual(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')), { sizes: [...SIZES].sort().map((size) => ({ ...zipEntryOf(outDir, size), backup: 'backup/' + size + '.png' })), budget: 150000 }); // + budget: M4 feature 3, backup: M4 feature 6
});

test('real build: nothing from src/ or dev/ is mixed into the demo files', () => {
  const outDir = tmpDir('dco-demo-real-');
  load().build({ root: ROOT, outDir });
  const others = [...walk(path.join(ROOT, 'src')).map((f) => path.join(ROOT, 'src', f)), ...walk(path.join(ROOT, 'dev')).map((f) => path.join(ROOT, 'dev', f))];
  assert.ok(others.length > 10);
  const otherNames = new Set(others.map((f) => path.basename(f)).filter((n) => n !== 'index.html'));
  for (const name of rootFiles(outDir)) {
    assert.ok(!otherNames.has(name), `${name} is not named like a src/ or dev/ file`);
    const body = fs.readFileSync(path.join(outDir, name));
    for (const other of others) {
      assert.notDeepEqual(body, fs.readFileSync(other), `${name} is not a copy of ${path.relative(ROOT, other)}`);
    }
  }
});

test('real build: the demo page holds no banner code and links only relatively', () => {
  const outDir = tmpDir('dco-demo-real-');
  load().build({ root: ROOT, outDir });
  const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script\b([^>]*)>/g)].map((m) => parseAttrs(m[1]).src);
  assert.deepEqual(scripts, ['manifest.js', 'demo.js'], 'only the manifest and the demo script, no inline scripts');
  const styles = [...html.matchAll(/<link\b([^>]*)>/g)].map((m) => parseAttrs(m[1])).filter((a) => a.rel === 'stylesheet').map((a) => a.href);
  assert.deepEqual(styles, ['demo.css']);
  assert.doesNotMatch(html, /<style\b/, 'no inline styles');
  const sharedNames = walk(path.join(ROOT, 'src', 'shared')).filter((f) => /\.(js|css)$/.test(f));
  assert.ok(sharedNames.includes('main.js') && sharedNames.includes('banner.css'));
  for (const ref of htmlRefs(html)) {
    assert.doesNotMatch(ref, /^[a-z][a-z0-9+.-]*:|^\/\/|^\//i, `${ref} is relative`);
    assert.ok(!sharedNames.includes(ref.split(/[?#]/)[0]), `${ref} is not a shared banner file`);
    assert.doesNotThrow(() => decodeURIComponent(ref), `${ref} has no malformed encoding`);
  }
  for (const name of rootFiles(outDir)) {
    const body = fs.readFileSync(path.join(outDir, name), 'utf8');
    assert.doesNotMatch(body, /Enabler\.js|2mdn\.net|gsap|TweenMax|TweenLite|setDevDynamicContent|devDynamicContent/i, `${name} holds no Enabler, GSAP or feed code`);
    assert.doesNotMatch(body, /\bvar\s+Banner\b|(^|[^.\w])Banner\s*=(?!=)|\bBanner\.\w+\s*=(?!=)/m, `${name} never defines Banner`);
  }
});

test('real build: the page shows the default banner (London, 300x250) in an iframe with a relative URL', () => {
  const outDir = tmpDir('dco-demo-real-');
  load().build({ root: ROOT, outDir });
  const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const frames = [...html.matchAll(/<iframe\b([^>]*)>/g)].map((m) => parseAttrs(m[1]));
  assert.equal(frames.length, 1, 'one banner iframe');
  const frame = frames[0];
  assert.equal(frame.src, '300x250/?row=en');
  assert.equal(frame.width, '300');
  assert.equal(frame.height, '250');
  assert.ok(frame.title && frame.title.trim().length > 0, 'the iframe has a title');
  assert.ok(fs.statSync(path.join(outDir, '300x250', 'index.html')).isFile(), 'the iframe points at a built size folder');
});

// --- zips and the weight manifest (milestone 3, feature 7) ----------------------------------
// See docs/milestones/03-demo-page/07-zips-and-weight-manifest.md.

// The zip's entries as { name -> Buffer }, checked by the independent reader.
function zipFiles(file) {
  return new Map(readZip(fs.readFileSync(file)).entries.map((e) => [e.name, e.data]));
}

// Asserts the zip holds exactly the files of dir, byte for byte, in sorted order.
function assertZipIsFolder(file, dir) {
  const files = zipFiles(file);
  assert.deepEqual([...files.keys()], walk(dir), `${path.basename(file)} lists exactly the folder's files, sorted`);
  for (const [name, data] of files) {
    assert.deepEqual(data, fs.readFileSync(path.join(dir, ...name.split('/'))), `${name} is the built file`);
  }
}

// Every path under dir, folders and files, as relative POSIX paths.
function allPaths(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    out.push(path.relative(base, full).split(path.sep).join('/'));
    if (entry.isDirectory()) out.push(...allPaths(full, base));
  }
  return out.sort();
}

function hasCommand(cmd, args) {
  return !spawnSync(cmd, args, { encoding: 'utf8' }).error;
}

test('build.js exports buildZip', () => {
  assert.equal(typeof load().buildZip, 'function');
});

test('manifestSource: entries may be { size, bytes, zip } objects; plain names still give { size }', () => {
  const { manifestSource } = load();
  const source = manifestSource([
    { size: '300x250', bytes: 18927, zip: 'zips/300x250.zip' },
    '728x90',
    { size: '300x600' },
  ]);
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /=>|\b(let|const|class)\s|`|\bexport\b|\bimport\b/, 'ES5 classic script');
  const manifest = runManifest(source);
  assert.deepEqual(manifest, { sizes: [{ size: '300x250', bytes: 18927, zip: 'zips/300x250.zip' }, { size: '728x90' }, { size: '300x600' }] });
  assert.deepEqual(Object.keys(manifest.sizes[0]), ['size', 'bytes', 'zip'], 'key order size, bytes, zip');
  assert.deepEqual(runManifest(manifestSource([{ size: 'a', bytes: 1, zip: 'zips/a.zip', dir: '/abs', files: ['x'] }])), { sizes: [{ size: 'a', bytes: 1, zip: 'zips/a.zip' }] }, 'other fields are not written');
  assert.equal(manifestSource(['a', 'b']), manifestSource([{ size: 'a' }, { size: 'b' }]), 'a name and { size } give the same text');
});

test('buildZip zips the built folder as it is on disk into <outDir>/zips/<size>.zip and reports its size', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  load().buildSize({ root, size: 'a', outDir });
  fs.appendFileSync(path.join(outDir, 'a', 'feed.js'), ' changed after the build');
  const result = load().buildZip({ outDir, size: 'a' });
  const file = path.join(path.resolve(outDir), 'zips', 'a.zip');
  assert.deepEqual(result, { size: 'a', path: file, zip: 'zips/a.zip', bytes: fs.statSync(file).size });
  assert.deepEqual([...zipFiles(file).keys()], A_FILES);
  assertZipIsFolder(file, path.join(outDir, 'a'));
  assert.match(zipFiles(file).get('feed.js').toString(), /changed after the build/, 'read back from disk, not from src/');
});

test('buildZip: a missing size folder throws', () => {
  const outDir = tmpDir('dco-zip-out-');
  assert.throws(() => load().buildZip({ outDir, size: 'a' }), (err) => err.code === 'ENOENT' && err.message.includes(path.join(outDir, 'a')));
  assert.ok(!fs.existsSync(path.join(outDir, 'zips', 'a.zip')), 'no zip written');
});

test('build: one zip per size in <outDir>/zips/, holding exactly the built folder, index.html at the zip root', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  load().build({ root, outDir, sizes: ['a', 'b'] });
  assert.deepEqual(walk(path.join(outDir, 'zips')), ['a.zip', 'b.zip']);
  for (const size of ['a', 'b']) {
    const file = path.join(outDir, 'zips', size + '.zip');
    assertZipIsFolder(file, path.join(outDir, size));
    assert.ok(zipFiles(file).has('index.html'), `${size}.zip has index.html at its root`);
    for (const name of zipFiles(file).keys()) {
      assert.ok(!name.startsWith(size + '/') && !name.startsWith('./') && !name.startsWith('/'), `${name}: no folder prefix`);
    }
  }
});

test('build: the result carries each zip path and weight, and the weight is the zip file size', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  const results = load().build({ root, outDir, sizes: ['a', 'b'] });
  for (const result of results) {
    const file = path.join(path.resolve(outDir), 'zips', result.size + '.zip');
    assert.equal(result.zip, file, `${result.size}: zip is the absolute zip path`);
    assert.equal(result.bytes, fs.statSync(file).size, `${result.size}: bytes is the file size`);
    assert.equal(result.dir, path.resolve(outDir, result.size), 'buildSize fields kept');
    assert.deepEqual(result.files, walk(result.dir), 'buildSize fields kept');
  }
});

test('build: zips are never inside a size folder, and a rebuild does not zip the previous zip', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  load().build({ root, outDir });
  const first = fs.readFileSync(path.join(outDir, 'zips', 'a.zip'));
  load().build({ root, outDir });
  for (const size of ['a', 'b']) {
    assert.deepEqual(allPaths(path.join(outDir, size)).filter((p) => /zip/i.test(p)), [], `nothing zip-like inside ${size}/`);
    for (const name of zipFiles(path.join(outDir, 'zips', size + '.zip')).keys()) {
      assert.doesNotMatch(name, /\.zip$|manifest\.js/, `${size}.zip holds no zip and no manifest`);
    }
  }
  assert.deepEqual(fs.readFileSync(path.join(outDir, 'zips', 'a.zip')), first, 'a rebuild gives the same bytes');
});

test('build: deterministic, two builds into different folders give byte-identical zips and manifests', () => {
  const root = demoFixtureRoot();
  const one = tmpDir('dco-zip-one-');
  const two = tmpDir('dco-zip-two-');
  load().build({ root, outDir: one });
  load().build({ root, outDir: two });
  for (const size of ['a', 'b']) {
    assert.deepEqual(fs.readFileSync(path.join(two, 'zips', size + '.zip')), fs.readFileSync(path.join(one, 'zips', size + '.zip')), `${size}.zip`);
  }
  assert.equal(fs.readFileSync(path.join(two, 'manifest.js'), 'utf8'), fs.readFileSync(path.join(one, 'manifest.js'), 'utf8'));
});

test('build: zips/ is rebuilt from scratch (stale zips go); nothing else in outDir is deleted', () => {
  const root = demoFixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  write(outDir, 'zips/old.zip', 'stale');
  write(outDir, 'zips/notes.txt', 'stale');
  write(outDir, 'keep.txt', 'not the build\'s');
  write(outDir, 'old-size/index.html', 'not the build\'s');
  load().build({ root, outDir, sizes: ['b'] });
  assert.deepEqual(walk(path.join(outDir, 'zips')), ['b.zip'], 'only the zips of the sizes built');
  assert.equal(fs.readFileSync(path.join(outDir, 'keep.txt'), 'utf8'), 'not the build\'s');
  assert.equal(fs.readFileSync(path.join(outDir, 'old-size', 'index.html'), 'utf8'), 'not the build\'s');
  assert.deepEqual(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')), { sizes: [zipEntryOf(outDir, 'b')], budget: 150000 }); // + budget: M4 feature 3
});

test('build: zips are written without a demo/ folder too (no manifest then)', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-zip-out-');
  load().build({ root, outDir, sizes: ['a', 'b'] });
  assert.deepEqual(rootDirs(outDir), ['a', 'b', 'zips']);
  assert.deepEqual(rootFiles(outDir), []);
});

test('build: a size named "zips" is refused before anything is written', () => {
  const root = demoFixtureRoot();
  write(root, 'src/sizes/zips/index.html', 'a size called zips');
  const outDir = tmpDir('dco-zip-out-');
  assert.throws(() => load().build({ root, outDir }), /zips/);
  assert.throws(() => load().build({ root, outDir, sizes: ['a', 'zips'] }), /zips/);
  assert.deepEqual(allPaths(outDir), []);
});

test('real build: each zip holds exactly dist/<size>/, index.html at its root, and no Google-hosted library', () => {
  const outDir = tmpDir('dco-zip-real-');
  const results = load().build({ root: ROOT, outDir });
  assert.deepEqual(results.map((r) => r.size), [...SIZES].sort());
  for (const SIZE of SIZES) {
    const file = path.join(outDir, 'zips', SIZE + '.zip');
    assertZipIsFolder(file, path.join(outDir, SIZE));
    const names = [...zipFiles(file).keys()];
    assert.deepEqual(names, [...load().sizeFiles(ROOT, SIZE).keys()], `${SIZE}.zip holds what buildSize writes`);
    assert.ok(names.includes('index.html'), 'index.html at the root of the zip (Studio needs it there)');
    for (const name of names) {
      assert.doesNotMatch(name, /gsap|tween|enabler|2mdn/i, `${name} is not a Google-hosted library`);
    }
    const html = zipFiles(file).get('index.html').toString('utf8');
    assert.ok(htmlRefs(html).includes(ENABLER_URL) && htmlRefs(html).includes(GSAP_URL), 'the libraries are loaded by URL, not shipped');
    const total = [...zipFiles(file).values()].reduce((sum, data) => sum + data.length, 0);
    const result = results.find((r) => r.size === SIZE);
    assert.equal(result.bytes, fs.statSync(file).size, 'the weight is the zip file size');
    assert.ok(result.bytes < total, `${SIZE}: the zip (${result.bytes} bytes) is smaller than its files (${total} bytes)`);
  }
});

test('real build: the manifest weight of each size equals its zip size on disk', () => {
  const outDir = tmpDir('dco-zip-real-');
  load().build({ root: ROOT, outDir });
  const manifest = runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
  assert.deepEqual(manifest.sizes.map((s) => s.size), [...SIZES].sort());
  for (const entry of manifest.sizes) {
    assert.equal(entry.zip, 'zips/' + entry.size + '.zip', 'relative zip path, usable as a link from index.html');
    assert.ok(Number.isInteger(entry.bytes) && entry.bytes > 0);
    assert.equal(entry.bytes, fs.statSync(path.join(outDir, ...entry.zip.split('/'))).size, `${entry.size}: bytes = zip size`);
  }
});

test('real build: standard unzip tests each zip and extracts it to the built folder, byte for byte', (t) => {
  if (!hasCommand('unzip', ['-v'])) {
    t.skip('unzip is not installed');
    return;
  }
  const outDir = tmpDir('dco-zip-real-');
  load().build({ root: ROOT, outDir });
  for (const SIZE of SIZES) {
    const file = path.join(outDir, 'zips', SIZE + '.zip');
    const check = spawnSync('unzip', ['-t', file], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stdout + check.stderr);
    const list = spawnSync('unzip', ['-Z1', file], { encoding: 'utf8' });
    assert.deepEqual(list.stdout.trim().split('\n').sort(), walk(path.join(outDir, SIZE)));
    const out = tmpDir('dco-unzip-');
    const extract = spawnSync('unzip', ['-q', file, '-d', out], { encoding: 'utf8' });
    assert.equal(extract.status, 0, extract.stderr);
    assert.deepEqual(walk(out), walk(path.join(outDir, SIZE)));
    for (const rel of walk(out)) {
      assert.deepEqual(fs.readFileSync(path.join(out, rel)), fs.readFileSync(path.join(outDir, SIZE, rel)), `${SIZE}/${rel}`);
    }
  }
});

// Milestone 4 feature 3: the weights are now the rows of a "size  bytes" table.
test('CLI: the printed weights are the zip sizes on disk (what ls -l shows)', () => {
  const outDir = tmpDir('dco-cli-');
  const run = spawnSync(process.execPath, [BUILD_FILE, outDir], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const rows = run.stdout.trim().split('\n').map((l) => /^(\d+x\d+) +(\d+)$/.exec(l)).filter(Boolean);
  for (const m of rows) {
    assert.equal(Number(m[2]), fs.statSync(path.join(outDir, 'zips', m[1] + '.zip')).size, `${m[1]}: printed bytes = file size`);
  }
  assert.deepEqual(rows.map((m) => m[1]), [...SIZES].sort());
});
