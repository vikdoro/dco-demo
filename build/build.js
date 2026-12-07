'use strict';

// Build: writes <outDir>/<size>/ for each size, a flat self-contained folder made of
// src/shared/ overlaid by src/sizes/<size>/ (size file wins), the same overlay rule
// the dev server (serve.js) uses. Files are copied byte for byte.
// If <root>/demo/ exists it is copied to the root of <outDir>, next to the size folders, together
// with a generated manifest.js listing the sizes built (the demo page's size list).
// Each built folder is also zipped, deterministically, into <outDir>/zips/<size>.zip (build/zip.js);
// the zip's byte size is the size's weight, recorded in manifest.js and printed by the CLI.
// The weight budget (BUDGET_BYTES, the one place the limit is written) is checked by main(), the CLI's
// body: it prints a table of each size's weight and fails when a zip is over. The same number goes into
// manifest.js as "budget", which the demo page shows. build() itself never checks the budget.

const fs = require('node:fs');
const path = require('node:path');
const { zipDir } = require('./zip.js');

// The weight budget per size's zip: 150 KB of 1000 bytes. Google-hosted libraries are not in the zip.
const BUDGET_BYTES = 150000;

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (err) {
    return false;
  }
}

// Names of the directories directly under <root>/src/sizes/, sorted, dot-names excluded.
function listSizes(root) {
  const sizesDir = path.join(root, 'src', 'sizes');
  let entries;
  try {
    entries = fs.readdirSync(sizesDir, { withFileTypes: true });
  } catch (err) {
    return [];
  }
  return entries
    .filter((entry) => !entry.name.startsWith('.') && isDirectory(path.join(sizesDir, entry.name)))
    .map((entry) => entry.name)
    .sort();
}

// Adds every regular file under dir to files (relative POSIX path -> absolute path),
// skipping dotfiles, dot-directories and anything that is not a file or directory.
function collect(dir, prefix, files) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(full, prefix + entry.name + '/', files);
    } else if (entry.isFile()) {
      files.set(prefix + entry.name, full);
    }
  }
}

// Relative POSIX path in the built folder -> absolute source path, keys sorted.
function sizeFiles(root, size) {
  if (size === '' || size === '.' || size === '..' || size.includes('/') || size.includes('\\')) {
    throw new Error('Unknown size "' + size + '"');
  }
  const sizeDir = path.join(root, 'src', 'sizes', size);
  if (!isDirectory(sizeDir)) {
    throw new Error('Unknown size "' + size + '": no directory src/sizes/' + size);
  }

  const files = new Map();
  collect(path.join(root, 'src', 'shared'), '', files);
  collect(sizeDir, '', files);

  if (files.get('index.html') !== path.join(sizeDir, 'index.html')) {
    throw new Error('Size "' + size + '" has no index.html in src/sizes/' + size);
  }
  return new Map([...files].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

// Writes <outDir>/<size>/ from sizeFiles(root, size), removing that folder first.
function buildSize(options) {
  const { root, size } = options;
  const outDir = options.outDir || path.join(root, 'dist');
  const files = sizeFiles(root, size);
  const dir = path.resolve(outDir, size);

  fs.rmSync(dir, { recursive: true, force: true });
  for (const [rel, source] of files) {
    const target = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
  return { size, dir, files: [...files.keys()] };
}

// Zips the built folder <outDir>/<size>/ (read back from disk) into <outDir>/zips/<size>.zip.
function buildZip(options) {
  const { size } = options;
  const outDir = path.resolve(options.outDir);
  const data = zipDir(path.resolve(outDir, size));
  const file = path.join(outDir, 'zips', size + '.zip');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return { size, path: file, zip: 'zips/' + size + '.zip', bytes: fs.statSync(file).size };
}

// The text of manifest.js: a classic script defining DemoManifest, one entry per size.
// An item is a size name or { size, bytes?, zip? }; only those keys are written. A budget (not
// validated here) is written after the sizes; without one the manifest has no budget key.
function manifestSource(sizes, budget) {
  const entries = sizes.map((item) => {
    if (typeof item === 'string') {
      return { size: item };
    }
    const entry = { size: item.size };
    if (item.bytes !== undefined) {
      entry.bytes = item.bytes;
    }
    if (item.zip !== undefined) {
      entry.zip = item.zip;
    }
    return entry;
  });
  const manifest = { sizes: entries };
  if (budget !== undefined) {
    manifest.budget = budget;
  }
  return '// Written by build/build.js: the sizes built into this folder.\n' +
    'var DemoManifest = ' + JSON.stringify(manifest, null, 2) + ';\n';
}

// Copies the flat <root>/demo/ folder to <outDir> and writes <outDir>/manifest.js.
// Everything is checked before anything is written. options.budget goes into manifest.js.
function buildDemo(options) {
  const { root, sizes, budget } = options;
  const outDir = options.outDir || path.join(root, 'dist');
  const demoDir = path.join(root, 'demo');
  const dir = path.resolve(outDir);

  const names = [];
  for (const entry of fs.readdirSync(demoDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    if (!entry.isFile()) {
      throw new Error('demo/' + entry.name + ' is not a file: demo/ must be flat');
    }
    names.push(entry.name);
  }
  if (names.includes('manifest.js')) {
    throw new Error('demo/manifest.js is not allowed: the build writes manifest.js');
  }
  if (!names.includes('index.html')) {
    throw new Error('demo/ has no index.html');
  }

  fs.mkdirSync(dir, { recursive: true });
  for (const name of names) {
    fs.copyFileSync(path.join(demoDir, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, 'manifest.js'), manifestSource(sizes, budget));
  return { dir, files: names.concat('manifest.js').sort() };
}

function build(options) {
  const root = options.root;
  const outDir = options.outDir || path.join(root, 'dist');
  const sizes = options.sizes || listSizes(root);
  const budget = options.budget === undefined ? BUDGET_BYTES : options.budget;
  if (sizes.includes('zips')) {
    throw new Error('Size name "zips" is reserved for ' + path.join(outDir, 'zips') + '/');
  }
  const results = sizes.map((size) => buildSize({ root, size, outDir }));
  // zips/ is the one folder the build owns: rebuilt from scratch so no stale zip survives.
  fs.rmSync(path.resolve(outDir, 'zips'), { recursive: true, force: true });
  for (const result of results) {
    const zipped = buildZip({ outDir, size: result.size });
    result.zip = zipped.path;
    result.bytes = zipped.bytes;
  }
  if (isDirectory(path.join(root, 'demo'))) {
    buildDemo({
      root,
      outDir,
      sizes: results.map((r) => ({ size: r.size, bytes: r.bytes, zip: 'zips/' + r.size + '.zip' })),
      budget,
    });
  }
  return results;
}

// A limit must be a whole number from 1 to 2^53 - 1.
function checkLimit(limit) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('The weight limit must be a whole number of bytes above 0, got ' + String(limit));
  }
}

// The results whose weight is over the limit, as new { size, bytes, over } items in the results' order.
// Exactly the limit passes. A result without a usable byte count is an error, never a silent pass.
function overBudget(results, limit = BUDGET_BYTES) {
  checkLimit(limit);
  const over = [];
  for (const result of results) {
    if (!Number.isSafeInteger(result.bytes) || result.bytes < 0) {
      throw new Error('Size "' + result.size + '" has no usable zip weight: ' + String(result.bytes));
    }
    if (result.bytes > limit) {
      over.push({ size: result.size, bytes: result.bytes, over: result.bytes - limit });
    }
  }
  return over;
}

// Lines of the weight table: a header, then one row per result. The size is left-aligned, the bytes
// right-aligned, two spaces between; no trailing spaces.
function weightTable(results) {
  const sizeWidth = Math.max(4, ...results.map((r) => r.size.length));
  const bytesWidth = Math.max(5, ...results.map((r) => String(r.bytes).length));
  const row = (size, bytes) => size.padEnd(sizeWidth) + '  ' + bytes.padStart(bytesWidth);
  return [row('size', 'bytes'), ...results.map((r) => row(r.size, String(r.bytes)))];
}

// The CLI's body: builds, prints the weight table and checks the budget. Returns the exit code, 0 or 1.
// Every option is optional: root, outDir, cwd, limit, build (default: build above), log and error
// (one line each, no newline).
function main(options = {}) {
  const root = options.root || path.join(__dirname, '..');
  const outDir = options.outDir || path.join(root, 'dist');
  const cwd = options.cwd || process.cwd();
  const limit = options.limit === undefined ? BUDGET_BYTES : options.limit;
  const run = options.build || build;
  const log = options.log || console.log;
  const error = options.error || console.error;

  let results;
  let over;
  try {
    checkLimit(limit);
    results = run({ root, outDir, budget: limit });
    over = overBudget(results, limit);
  } catch (err) {
    error(err.message);
    return 1;
  }

  const relative = path.relative(cwd, outDir);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  log('Built into ' + (inside ? relative : path.resolve(outDir)));
  for (const line of weightTable(results)) {
    log(line);
  }
  if (over.length === 0) {
    log('All within the ' + limit + '-byte budget.');
    return 0;
  }
  for (const item of over) {
    error('Over budget: ' + item.size + ' is ' + item.bytes + ' bytes, ' + item.over + (item.over === 1 ? ' byte' : ' bytes') +
      ' over the ' + limit + '-byte budget.');
  }
  return 1;
}

module.exports = { listSizes, sizeFiles, buildSize, buildZip, buildDemo, manifestSource, build, BUDGET_BYTES, overBudget, weightTable, main };

if (require.main === module) {
  process.exitCode = main({ outDir: process.argv[2] ? path.resolve(process.argv[2]) : undefined });
}
