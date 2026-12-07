'use strict';

// Milestone 4, feature 4: build hardening.
// See docs/milestones/04-package-and-publish/04-build-hardening.md.
// Symlinked size folders skipped, case-only name clashes refused (sizeFiles and zipEntries), no sizes is
// a failure, weightTable/main and non-text size names, and the all-or-nothing multi-size build.
// Every test works in temp folders; none touches the real src/ or dist/.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BUILD_FILE = path.join(ROOT, 'build', 'build.js');
const ZIP_FILE = path.join(ROOT, 'build', 'zip.js');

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

// Every path under dir (files with their bytes, folders as null), dot-names included, sorted.
// Two snapshots are equal only when the tree is byte-for-byte the same.
function snapshot(dir) {
  if (!fs.existsSync(dir)) return null;
  const out = {};
  (function walk(d, base) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      const rel = path.relative(base, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        out[rel + '/'] = null;
        walk(full, base);
      } else {
        out[rel] = fs.readFileSync(full).toString('base64');
      }
    }
  })(dir, dir);
  return Object.fromEntries(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

function stagingLeftovers(outDir) {
  if (!fs.existsSync(outDir)) return [];
  return fs.readdirSync(outDir).filter((name) => name.startsWith('.build-'));
}

// A repo-shaped root: shared files, sizes a, b and c (all good), and a demo/ folder.
function goodRoot() {
  const root = tmpDir('dco-hard-');
  write(root, 'src/shared/feed.js', 'feed '.repeat(20));
  write(root, 'src/shared/images/scene.svg', '<svg/>');
  write(root, 'src/sizes/a/index.html', 'a index');
  write(root, 'src/sizes/a/size.css', 'a size');
  write(root, 'src/sizes/b/index.html', 'b index');
  write(root, 'src/sizes/c/index.html', 'c index');
  write(root, 'demo/index.html', '<!DOCTYPE html><title>demo</title>');
  write(root, 'demo/demo.js', 'demo script');
  return root;
}

// Makes size b bad (no index.html) and size c bad (case-only clash with the shared feed.js).
function breakBandC(root) {
  fs.rmSync(path.join(root, 'src', 'sizes', 'b', 'index.html'));
  write(root, 'src/sizes/b/size.css', 'b, no index');
  write(root, 'src/sizes/c/Feed.js', 'clashes with shared feed.js');
}

function trySymlink(t, target, link) {
  try {
    fs.symlinkSync(target, link, 'dir');
    return true;
  } catch (err) {
    t.skip('symlinks not available here: ' + err.code);
    return false;
  }
}

function captureThrow(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  assert.fail('expected a throw');
}

// main() with captured output; options may carry a fake build.
function runMain(options) {
  const out = [];
  const err = [];
  const code = load().main({
    cwd: options.root || '/repo',
    ...options,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  });
  return { code, out, err };
}

// --- 1. symlinked size folders -----------------------------------------------------------

test('listSizes: a symlinked folder under src/sizes/ is skipped (outside target and sibling size)', (t) => {
  const root = goodRoot();
  const outside = tmpDir('dco-hard-outside-');
  write(outside, 'index.html', 'outside the repo');
  if (!trySymlink(t, outside, path.join(root, 'src', 'sizes', 'link'))) return;
  fs.symlinkSync(path.join(root, 'src', 'sizes', 'a'), path.join(root, 'src', 'sizes', 'alias'), 'dir');
  assert.deepEqual(load().listSizes(root), ['a', 'b', 'c']);
});

test('build: default sizes never build a symlinked size folder', (t) => {
  const root = goodRoot();
  const outside = tmpDir('dco-hard-outside-');
  write(outside, 'index.html', 'outside the repo');
  if (!trySymlink(t, outside, path.join(root, 'src', 'sizes', 'link'))) return;
  const outDir = tmpDir('dco-hard-out-');
  const results = load().build({ root, outDir });
  assert.deepEqual(results.map((r) => r.size), ['a', 'b', 'c']);
  assert.equal(fs.existsSync(path.join(outDir, 'link')), false, 'no link/ folder');
  assert.equal(fs.existsSync(path.join(outDir, 'zips', 'link.zip')), false, 'no link.zip');
});

test('sizeFiles and build: naming a symlinked size explicitly throws with its name', (t) => {
  const root = goodRoot();
  const outside = tmpDir('dco-hard-outside-');
  write(outside, 'index.html', 'outside the repo');
  if (!trySymlink(t, outside, path.join(root, 'src', 'sizes', 'link'))) return;
  assert.throws(() => load().sizeFiles(root, 'link'), (err) => err instanceof Error && err.message.includes('"link"'));
  const outDir = path.join(tmpDir('dco-hard-out-'), 'dist');
  assert.throws(() => load().build({ root, outDir, sizes: ['a', 'link'] }), /"link"/);
  assert.equal(fs.existsSync(outDir), false, 'nothing written');
});

// --- 2. case-only name clashes ------------------------------------------------------------

test('sizeFiles: a size file that differs from a shared file only by case throws, naming the size and both names', () => {
  const root = goodRoot();
  write(root, 'src/sizes/a/Feed.js', 'clash');
  const err = captureThrow(() => load().sizeFiles(root, 'a'));
  assert.ok(err instanceof Error);
  assert.match(err.message, /"a"/);
  assert.ok(err.message.includes('Feed.js') && err.message.includes('feed.js'), err.message);
});

test('sizeFiles: nested case-only clashes are found too; the exact same path still overlays', () => {
  const root = goodRoot();
  write(root, 'src/sizes/b/images/Scene.svg', 'clash');
  const err = captureThrow(() => load().sizeFiles(root, 'b'));
  assert.ok(err.message.includes('images/Scene.svg') && err.message.includes('images/scene.svg'), err.message);
  write(root, 'src/sizes/c/images/scene.svg', 'size wins');
  assert.equal(load().sizeFiles(root, 'c').get('images/scene.svg'), path.join(root, 'src', 'sizes', 'c', 'images', 'scene.svg'));
});

test('zipEntries: names that differ only by case are refused, naming both', () => {
  const { zipEntries } = require(ZIP_FILE);
  const data = Buffer.from('x');
  const cases = [
    ['a.txt', 'A.txt'],
    ['images/scene.svg', 'Images/Scene.svg'],
    ['képek/ő.txt', 'képek/Ő.txt'],
  ];
  for (const [one, two] of cases) {
    assert.throws(
      () => zipEntries([{ name: one, data }, { name: two, data }]),
      (err) => err instanceof Error && err.message.includes(JSON.stringify(one)) && err.message.includes(JSON.stringify(two)),
      `${one} / ${two}`,
    );
  }
});

test('zipEntries: exact duplicates keep the duplicate message; names that differ beyond case still zip', () => {
  const { zipEntries } = require(ZIP_FILE);
  const data = Buffer.from('x');
  assert.throws(() => zipEntries([{ name: 'a.txt', data }, { name: 'a.txt', data }]), /Duplicate zip entry "a\.txt"/);
  assert.ok(Buffer.isBuffer(zipEntries([{ name: 'a.txt', data }, { name: 'b.TXT', data }, { name: 'Images/a.svg', data }, { name: 'images/b.svg', data }])));
});

// --- 3. no sizes ----------------------------------------------------------------------------

test('build: no sizes at all throws /no sizes/ and does not create outDir', () => {
  const empty = tmpDir('dco-hard-');
  fs.mkdirSync(path.join(empty, 'src', 'sizes'), { recursive: true });
  write(empty, 'demo/index.html', 'demo');
  const missing = tmpDir('dco-hard-'); // no src/sizes/ at all
  for (const [name, root, sizes] of [['empty src/sizes', empty, undefined], ['missing src/sizes', missing, undefined], ['sizes: []', goodRoot(), []]]) {
    const outDir = path.join(tmpDir('dco-hard-out-'), 'dist');
    assert.throws(() => load().build({ root, outDir, sizes }), /no sizes/i, name);
    assert.equal(fs.existsSync(outDir), false, `${name}: outDir not created`);
  }
});

test('main: a build that returns no results fails with a clear message and logs nothing', () => {
  const run = runMain({ root: '/repo', outDir: '/repo/dist', build: () => [] });
  assert.equal(run.code, 1);
  assert.deepEqual(run.out, []);
  assert.equal(run.err.length, 1);
  assert.match(run.err[0], /no sizes/i);
});

test('main: the real build over a root with no sizes fails (exit 1), never an empty passing table', () => {
  const root = tmpDir('dco-hard-');
  fs.mkdirSync(path.join(root, 'src', 'sizes'), { recursive: true });
  const outDir = path.join(tmpDir('dco-hard-out-'), 'dist');
  const run = runMain({ root, outDir });
  assert.equal(run.code, 1);
  assert.deepEqual(run.out, []);
  assert.ok(run.err.some((line) => /no sizes/i.test(line)), run.err.join('\n'));
  assert.equal(fs.existsSync(outDir), false);
});

// --- 4. non-text size names --------------------------------------------------------------

test('weightTable: a size that is not text does not throw', () => {
  const { weightTable } = load();
  const lines = weightTable([{ size: 300, bytes: 1 }, { size: undefined, bytes: 22 }]);
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^300\s+1$/);
  assert.match(lines[2], /^undefined\s+22$/);
});

test('main: a result whose size is not a non-empty string goes through the error path (1, named, nothing logged)', () => {
  for (const size of [300, undefined, '']) {
    const run = runMain({ root: '/repo', outDir: '/repo/dist', build: () => [{ size: 'a', bytes: 1 }, { size, bytes: 2 }] });
    assert.equal(run.code, 1, String(size));
    assert.deepEqual(run.out, [], String(size));
    assert.equal(run.err.length, 1, String(size));
    if (size !== '') assert.ok(run.err[0].includes(String(size)), run.err[0]);
  }
});

// --- 5. all-or-nothing multi-size build --------------------------------------------------

test('build: two bad sizes are both reported, in order, in one Error with a problems list; a fresh outDir is not created', () => {
  const root = goodRoot();
  breakBandC(root);
  const outDir = path.join(tmpDir('dco-hard-out-'), 'dist');
  const err = captureThrow(() => load().build({ root, outDir }));
  assert.ok(err instanceof Error);
  assert.ok(Array.isArray(err.problems), 'err.problems is an array');
  assert.equal(err.problems.length, 2, err.message);
  assert.match(err.problems[0], /"b"/);
  assert.match(err.problems[0], /index\.html/);
  assert.match(err.problems[1], /"c"/);
  assert.ok(err.problems[1].includes('Feed.js') && err.problems[1].includes('feed.js'), err.problems[1]);
  assert.equal(err.message, err.problems.join('\n'));
  assert.equal(fs.existsSync(outDir), false, 'outDir not left behind');
});

test('build: a failed rebuild leaves the previous good outDir byte for byte as it was, with no staging leftovers', () => {
  const root = goodRoot();
  const outDir = tmpDir('dco-hard-out-');
  write(outDir, 'keep.txt', 'not the build\'s');
  load().build({ root, outDir });
  const before = snapshot(outDir);
  assert.ok(before['a/index.html'] && before['zips/c.zip'] && before['manifest.js'], 'first build complete');

  // Change a good size too, so a partial write would show.
  write(root, 'src/sizes/a/index.html', 'a index, changed');
  breakBandC(root);
  assert.throws(() => load().build({ root, outDir }), /"b"[\s\S]*"c"/);
  assert.deepEqual(snapshot(outDir), before, 'outDir unchanged');
  assert.deepEqual(stagingLeftovers(outDir), []);
});

test('build: a write-phase failure (unreadable file) and a rule failure are both reported; outDir unchanged', (t) => {
  if (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) {
    t.skip('file permissions cannot make a file unreadable here');
    return;
  }
  const root = goodRoot();
  const outDir = tmpDir('dco-hard-out-');
  load().build({ root, outDir });
  const before = snapshot(outDir);

  const locked = path.join(root, 'src', 'sizes', 'a', 'size.css');
  fs.chmodSync(locked, 0o000);
  t.after(() => fs.chmodSync(locked, 0o644));
  fs.rmSync(path.join(root, 'src', 'sizes', 'c', 'index.html'));

  const err = captureThrow(() => load().build({ root, outDir }));
  assert.ok(Array.isArray(err.problems), 'err.problems is an array');
  assert.equal(err.problems.length, 2, err.message);
  assert.match(err.problems[0], /"a"/, 'the unreadable file is reported under its size');
  assert.match(err.problems[1], /"c"/);
  assert.deepEqual(snapshot(outDir), before, 'outDir unchanged');
  assert.deepEqual(stagingLeftovers(outDir), []);
});

test('build: a bad demo/ and a bad size are both reported, demo first; nothing is written', () => {
  const root = goodRoot();
  write(root, 'demo/manifest.js', 'stale');
  fs.rmSync(path.join(root, 'src', 'sizes', 'b', 'index.html'));
  write(root, 'src/sizes/b/size.css', 'b, no index');
  const outDir = path.join(tmpDir('dco-hard-out-'), 'dist');
  const err = captureThrow(() => load().build({ root, outDir }));
  assert.ok(Array.isArray(err.problems), 'err.problems is an array');
  assert.equal(err.problems.length, 2, err.message);
  assert.match(err.problems[0], /manifest\.js/);
  assert.match(err.problems[1], /"b"/);
  assert.equal(fs.existsSync(outDir), false);
});

test('main: the real build with two bad sizes prints one error line per bad size, logs nothing, returns 1', () => {
  const root = goodRoot();
  breakBandC(root);
  const outDir = tmpDir('dco-hard-out-');
  const run = runMain({ root, outDir });
  assert.equal(run.code, 1);
  assert.deepEqual(run.out, []);
  assert.equal(run.err.length, 2, run.err.join('\n'));
  assert.match(run.err[0], /"b"/);
  assert.match(run.err[1], /"c"/);
  for (const line of run.err) assert.ok(!line.includes('\n'));
  assert.deepEqual(fs.readdirSync(outDir), [], 'nothing written into the existing empty outDir');
});

test('build: success leaves no staging folder; results point at the final folders and zips; rebuilds are identical', () => {
  const root = goodRoot();
  const outDir = tmpDir('dco-hard-out-');
  const results = load().build({ root, outDir });
  assert.deepEqual(stagingLeftovers(outDir), []);
  for (const r of results) {
    assert.equal(r.dir, path.resolve(outDir, r.size));
    assert.equal(r.zip, path.join(path.resolve(outDir), 'zips', r.size + '.zip'));
    assert.equal(r.bytes, fs.statSync(r.zip).size);
  }
  const first = snapshot(outDir);
  load().build({ root, outDir });
  assert.deepEqual(snapshot(outDir), first);
});

test('build: over budget still writes everything (feature 3 unchanged)', () => {
  const root = goodRoot();
  const outDir = tmpDir('dco-hard-out-');
  const run = runMain({ root, outDir, limit: 1 });
  assert.equal(run.code, 1);
  assert.ok(run.err.every((line) => line.startsWith('Over budget: ')), run.err.join('\n'));
  assert.ok(fs.existsSync(path.join(outDir, 'zips', 'a.zip')) && fs.existsSync(path.join(outDir, 'manifest.js')));
  assert.deepEqual(stagingLeftovers(outDir), []);
});
