'use strict';

// Milestone 4, feature 3: the weight budget check.
// See docs/milestones/04-package-and-publish/03-weight-budget-check.md.
// Build side: BUDGET_BYTES, overBudget, weightTable, main (the CLI's body, injectable), the budget in
// manifest.js, the real CLI, and that the limit is written once. The page side is in demo.test.js.
// No test needs a real 150 KB zip: over-budget cases use a fake build() or a small limit.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BUILD_FILE = path.join(ROOT, 'build', 'build.js');
const SIZES = ['300x250', '300x600', '728x90']; // sorted: the build order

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

function runManifest(source) {
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: 'manifest.js' });
  return JSON.parse(JSON.stringify(context.DemoManifest));
}

// A result as build() returns it: { size, dir, files, zip, bytes } (only size and bytes matter here).
function result(size, bytes, outDir = '/out') {
  return { size, dir: path.join(outDir, size), files: ['index.html'], zip: path.join(outDir, 'zips', size + '.zip'), bytes };
}

// main() with a fake build and captured output. fakeResults: what the fake build returns, or a function.
function runMain(fakeResults, options = {}) {
  const calls = [];
  const out = [];
  const err = [];
  const code = load().main({
    root: '/repo',
    outDir: '/repo/dist',
    cwd: '/repo',
    ...options,
    build(opts) {
      calls.push(opts);
      return typeof fakeResults === 'function' ? fakeResults(opts) : fakeResults;
    },
    log(line) {
      out.push(line);
    },
    error(line) {
      err.push(line);
    },
  });
  return { code, calls, out, err };
}

// A tiny repo-shaped root with two sizes, a and b, and a demo/ folder.
function fixtureRoot() {
  const root = tmpDir('dco-budget-');
  write(root, 'src/shared/feed.js', 'feed '.repeat(50));
  write(root, 'src/sizes/a/index.html', 'a index');
  write(root, 'src/sizes/b/index.html', 'b index, a little longer than a');
  write(root, 'demo/index.html', '<!DOCTYPE html><title>demo</title>');
  return root;
}

// --- module shape and the constant --------------------------------------------------------

test('build.js exports BUDGET_BYTES = 150000 (150 KB of 1000 bytes), overBudget, weightTable and main', () => {
  const mod = load();
  assert.equal(mod.BUDGET_BYTES, 150000);
  assert.equal(typeof mod.overBudget, 'function');
  assert.equal(typeof mod.weightTable, 'function');
  assert.equal(typeof mod.main, 'function');
});

// Comments stripped, so prose such as "150 KB budget" does not count.
function codeOf(file) {
  return fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
}

const LIMIT_LITERAL = /\b150(?:000|_000)\b|\b150e3\b|\b1\.5e5\b|\b150\s*\*/g;

function codeFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...codeFiles(full));
    else if (/\.(js|html|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('the limit is written once: one 150000 in build/build.js, none in the rest of build/, demo/, dev/ or src/', () => {
  assert.equal((codeOf(BUILD_FILE).match(LIMIT_LITERAL) || []).length, 1, 'build.js defines BUDGET_BYTES once');
  const others = ['build', 'demo', 'dev', 'src'].flatMap((d) => codeFiles(path.join(ROOT, d))).filter((f) => f !== BUILD_FILE);
  assert.ok(others.some((f) => f.endsWith(path.join('demo', 'demo.js'))), 'demo.js is checked');
  for (const file of others) {
    const text = file.endsWith('.html') ? fs.readFileSync(file, 'utf8') : codeOf(file);
    assert.deepEqual(text.match(LIMIT_LITERAL), null, `${path.relative(ROOT, file)} has no copy of the limit`);
  }
  // The page's static text does not state the budget either: demo.js writes it from the manifest.
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'demo', 'index.html'), 'utf8'), /\b150\b/);
});

// --- overBudget ----------------------------------------------------------------------------

test('overBudget: exactly the limit passes, one byte more is over by 1; default limit is BUDGET_BYTES', () => {
  const { overBudget, BUDGET_BYTES } = load();
  assert.deepEqual(overBudget([result('a', 150000)]), []);
  assert.deepEqual(overBudget([result('a', 0)]), []);
  assert.deepEqual(overBudget([result('a', 150001)]), [{ size: 'a', bytes: 150001, over: 1 }]);
  assert.deepEqual(overBudget([result('a', BUDGET_BYTES)], BUDGET_BYTES), []);
  assert.deepEqual(overBudget([]), []);
});

test('overBudget: every size over the limit, in the results\' order, with its overage; input unchanged', () => {
  const { overBudget } = load();
  const results = [result('c', 200000), result('a', 18927), result('b', 150000), result('d', 150002)];
  const before = JSON.stringify(results);
  assert.deepEqual(overBudget(results), [{ size: 'c', bytes: 200000, over: 50000 }, { size: 'd', bytes: 150002, over: 2 }]);
  assert.equal(JSON.stringify(results), before);
  for (const item of overBudget(results)) {
    assert.deepEqual(Object.keys(item), ['size', 'bytes', 'over']);
  }
});

test('overBudget: a given limit replaces the default', () => {
  const { overBudget } = load();
  assert.deepEqual(overBudget([result('a', 1000), result('b', 1001)], 1000), [{ size: 'b', bytes: 1001, over: 1 }]);
  assert.deepEqual(overBudget([result('a', 18927)], 18926), [{ size: 'a', bytes: 18927, over: 1 }]);
});

test('overBudget: a limit that is not a whole number above 0 is a TypeError', () => {
  const { overBudget } = load();
  for (const limit of [0, -1, 1.5, NaN, Infinity, '150000', null, 2 ** 53]) {
    assert.throws(() => overBudget([result('a', 1)], limit), TypeError, String(limit));
  }
});

test('overBudget: a result without a usable byte count is an Error naming its size (never a silent pass)', () => {
  const { overBudget } = load();
  for (const bytes of [undefined, null, '18927', -1, 1.5, NaN, Infinity]) {
    assert.throws(() => overBudget([result('a', 1), result('300x600', bytes)]), (err) => err instanceof Error && err.message.includes('300x600'), String(bytes));
  }
});

// --- weightTable ---------------------------------------------------------------------------

test('weightTable: a header, then one row per result: size left-aligned, bytes right-aligned, two spaces between', () => {
  const { weightTable } = load();
  assert.deepEqual(weightTable([result('300x250', 18927), result('300x600', 18971), result('728x90', 18981)]), [
    'size     bytes',
    '300x250  18927',
    '300x600  18971',
    '728x90   18981',
  ]);
});

test('weightTable: columns widen for long names and big numbers; never a trailing space; input order kept', () => {
  const { weightTable } = load();
  assert.deepEqual(weightTable([result('b', 150001), result('a', 7)]), [
    'size   bytes',
    'b     150001',
    'a          7',
  ]);
  assert.deepEqual(weightTable([result('1000x1000', 12)]), [
    'size       bytes',
    '1000x1000     12',
  ]);
  assert.deepEqual(weightTable([]), ['size  bytes']);
  for (const line of weightTable([result('a', 1), result('long-name', 123456789)])) {
    assert.equal(line, line.trimEnd());
  }
});

// --- main: the CLI's body, with a fake build ---------------------------------------------

test('main: within budget, logs where it built, the table and the verdict, and returns 0', () => {
  const run = runMain([result('300x250', 18927), result('300x600', 18971), result('728x90', 18981)]);
  assert.equal(run.code, 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(run.out, [
    'Built into dist',
    'size     bytes',
    '300x250  18927',
    '300x600  18971',
    '728x90   18981',
    'All within the 150000-byte budget.',
  ]);
});

test('main: builds once with root, outDir and the budget (the limit), so the manifest gets the same number', () => {
  const run = runMain([result('a', 1)]);
  assert.deepEqual(run.calls, [{ root: '/repo', outDir: '/repo/dist', budget: 150000 }]);
  const custom = runMain([result('a', 1)], { limit: 2000 });
  assert.deepEqual(custom.calls, [{ root: '/repo', outDir: '/repo/dist', budget: 2000 }]);
});

test('main: exactly 150000 bytes passes', () => {
  const run = runMain([result('300x250', 150000)]);
  assert.equal(run.code, 0);
  assert.deepEqual(run.err, []);
  assert.equal(run.out[run.out.length - 1], 'All within the 150000-byte budget.');
});

test('main: one byte over returns 1 and names the size and the overage; the table is still printed', () => {
  const run = runMain([result('300x250', 18927), result('300x600', 150001), result('728x90', 18981)]);
  assert.equal(run.code, 1);
  assert.deepEqual(run.out, [
    'Built into dist',
    'size      bytes',
    '300x250   18927',
    '300x600  150001',
    '728x90    18981',
  ]);
  assert.deepEqual(run.err, ['Over budget: 300x600 is 150001 bytes, 1 byte over the 150000-byte budget.']);
  assert.ok(!run.out.some((l) => l.startsWith('All within')), 'no "within budget" line');
});

test('main: every size over budget gets its own line, in build order, with "bytes" for more than one', () => {
  const run = runMain([result('300x250', 160000), result('300x600', 18971), result('728x90', 150002)]);
  assert.equal(run.code, 1);
  assert.deepEqual(run.err, [
    'Over budget: 300x250 is 160000 bytes, 10000 bytes over the 150000-byte budget.',
    'Over budget: 728x90 is 150002 bytes, 2 bytes over the 150000-byte budget.',
  ]);
});

test('main: a given limit is used for the check and named in the messages', () => {
  const over = runMain([result('a', 1500)], { limit: 1000 });
  assert.equal(over.code, 1);
  assert.deepEqual(over.err, ['Over budget: a is 1500 bytes, 500 bytes over the 1000-byte budget.']);
  const within = runMain([result('a', 1000)], { limit: 1000 });
  assert.equal(within.code, 0);
  assert.equal(within.out[within.out.length - 1], 'All within the 1000-byte budget.');
});

test('main: a limit that is not a whole number above 0 fails before anything is built', () => {
  const run = runMain([result('a', 1)], { limit: 0 });
  assert.equal(run.code, 1);
  assert.deepEqual(run.calls, [], 'build is not called');
  assert.deepEqual(run.out, []);
  assert.equal(run.err.length, 1);
});

test('main: a failing build prints its message, nothing else, and returns 1', () => {
  const run = runMain(() => {
    throw new Error('Size "noindex" has no index.html in src/sizes/noindex');
  });
  assert.equal(run.code, 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, ['Size "noindex" has no index.html in src/sizes/noindex']);
});

test('main: a result without a usable byte count fails (returns 1, names the size) instead of passing', () => {
  const run = runMain([result('300x250', 18927), result('300x600', undefined)]);
  assert.equal(run.code, 1);
  assert.equal(run.err.length, 1);
  assert.match(run.err[0], /300x600/);
});

test('main: the outDir is shown relative to cwd when inside it, absolute otherwise', () => {
  assert.equal(runMain([result('a', 1)], { outDir: '/repo/dist', cwd: '/repo' }).out[0], 'Built into dist');
  assert.equal(runMain([result('a', 1)], { outDir: '/repo/out/site', cwd: '/repo' }).out[0], 'Built into ' + path.join('out', 'site'));
  assert.equal(runMain([result('a', 1)], { outDir: '/elsewhere/dist', cwd: '/repo' }).out[0], 'Built into ' + path.resolve('/elsewhere/dist'));
  assert.equal(runMain([result('a', 1)], { outDir: '/repo', cwd: '/repo' }).out[0], 'Built into ' + path.resolve('/repo'));
});

test('main: with the real build over a fixture and a limit one byte under a zip, that zip fails by 1', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-budget-out-');
  const bytesOf = (size) => fs.statSync(path.join(outDir, 'zips', size + '.zip')).size;
  // First a pass with a generous limit, to learn the real weights.
  const out = [];
  assert.equal(load().main({ root, outDir, cwd: root, limit: 10 ** 6, log: (l) => out.push(l), error: (l) => assert.fail(l) }), 0);
  const a = bytesOf('a');
  const b = bytesOf('b');
  assert.ok(b > a, 'b is the heavier zip');
  const err = [];
  const code = load().main({ root, outDir, cwd: root, limit: b - 1, log() {}, error: (l) => err.push(l) });
  assert.equal(code, 1);
  assert.deepEqual(err, [`Over budget: b is ${b} bytes, 1 byte over the ${b - 1}-byte budget.`]);
  // The build is complete even when over budget, and its manifest names the limit that was checked.
  const manifest = runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
  assert.deepEqual(manifest.sizes.map((s) => s.bytes), [a, b]);
  assert.equal(manifest.budget, b - 1);
});

// --- the budget in manifest.js -------------------------------------------------------------

test('manifestSource: a budget is written after the sizes; without one the text is unchanged (the dev manifest)', () => {
  const { manifestSource } = load();
  const withBudget = runManifest(manifestSource([{ size: 'a', bytes: 1, zip: 'zips/a.zip' }], 150000));
  assert.deepEqual(withBudget, { sizes: [{ size: 'a', bytes: 1, zip: 'zips/a.zip' }], budget: 150000 });
  assert.deepEqual(Object.keys(withBudget), ['sizes', 'budget']);
  assert.deepEqual(runManifest(manifestSource(['a'])), { sizes: [{ size: 'a' }] }, 'no budget key without one');
  assert.equal(manifestSource(['a'], undefined), manifestSource(['a']));
  assert.doesNotMatch(manifestSource(['a'], 150000).replace(/\/\/.*$/gm, ''), /=>|\b(let|const|class)\s|`|\bexport\b|\bimport\b/, 'ES5 classic script');
});

test('build: the manifest carries BUDGET_BYTES by default, or the budget it was given', () => {
  const { build, BUDGET_BYTES } = load();
  const root = fixtureRoot();
  const outDir = tmpDir('dco-budget-out-');
  build({ root, outDir });
  assert.equal(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')).budget, BUDGET_BYTES);
  build({ root, outDir, budget: 2000 });
  assert.equal(runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8')).budget, 2000);
});

test('build: does not check the budget itself; it returns the results and leaves the check to main', () => {
  const root = fixtureRoot();
  const outDir = tmpDir('dco-budget-out-');
  const results = load().build({ root, outDir, budget: 1 });
  assert.deepEqual(results.map((r) => r.size), ['a', 'b']);
  assert.ok(results.every((r) => r.bytes > 1));
});

// --- the real CLI --------------------------------------------------------------------------

test('CLI: npm run build\'s command passes, prints three weights that match the manifest and the zips', () => {
  const outDir = tmpDir('dco-budget-cli-');
  const run = spawnSync(process.execPath, [BUILD_FILE, outDir], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  const lines = run.stdout.trimEnd().split('\n');
  assert.equal(lines[0], 'Built into ' + outDir, 'a tmp outDir is outside the cwd, so absolute');
  assert.equal(lines[1], 'size     bytes');
  assert.equal(lines[lines.length - 1], 'All within the 150000-byte budget.');
  const rows = lines.slice(2, -1).map((l) => /^(\S+) +(\d+)$/.exec(l));
  assert.equal(rows.length, 3, 'three weights');
  assert.ok(rows.every(Boolean), 'each row is "<size>  <bytes>"');
  const manifest = runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
  assert.deepEqual(rows.map((m) => m[1]), SIZES);
  assert.deepEqual(rows.map((m) => Number(m[2])), manifest.sizes.map((s) => s.bytes), 'printed weights = manifest weights');
  for (const m of rows) {
    assert.equal(Number(m[2]), fs.statSync(path.join(outDir, 'zips', m[1] + '.zip')).size, `${m[1]}: printed = file size`);
  }
  assert.equal(manifest.budget, load().BUDGET_BYTES);
  assert.deepEqual(lines.slice(1, -1), load().weightTable(manifest.sizes), 'the table is weightTable of the results');
});

test('CLI: the dist build is still deterministic (two builds, identical zips and manifest)', () => {
  const one = tmpDir('dco-budget-det-');
  const two = tmpDir('dco-budget-det-');
  for (const outDir of [one, two]) {
    const run = spawnSync(process.execPath, [BUILD_FILE, outDir], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
  }
  for (const rel of ['manifest.js', ...SIZES.map((s) => path.join('zips', s + '.zip'))]) {
    assert.deepEqual(fs.readFileSync(path.join(one, rel)), fs.readFileSync(path.join(two, rel)), rel);
  }
});
