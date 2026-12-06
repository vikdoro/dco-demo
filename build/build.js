'use strict';

// Build: writes <outDir>/<size>/ for each size, a flat self-contained folder made of
// src/shared/ overlaid by src/sizes/<size>/ (size file wins), the same overlay rule
// the dev server (serve.js) uses. Files are copied byte for byte.

const fs = require('node:fs');
const path = require('node:path');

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

function build(options) {
  const root = options.root;
  const outDir = options.outDir || path.join(root, 'dist');
  const sizes = options.sizes || listSizes(root);
  return sizes.map((size) => buildSize({ root, size, outDir }));
}

module.exports = { listSizes, sizeFiles, buildSize, build };

if (require.main === module) {
  try {
    const root = path.join(__dirname, '..');
    const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'dist');
    for (const result of build({ root, outDir })) {
      const relative = path.relative(process.cwd(), result.dir);
      const shown = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : result.dir;
      console.log(shown + ': ' + result.files.length + ' files');
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
