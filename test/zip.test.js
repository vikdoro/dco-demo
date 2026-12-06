'use strict';

// Milestone 3, feature 7: build/zip.js, a minimal deterministic ZIP writer on Node built-ins.
// See docs/milestones/03-demo-page/07-zips-and-weight-manifest.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const { readZip } = require('./read-zip.js');

const ROOT = path.join(__dirname, '..');
const ZIP_FILE = path.join(ROOT, 'build', 'zip.js');

function load() {
  return require(ZIP_FILE);
}

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(root, rel, body) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

// Every regular file under dir as sorted relative POSIX paths.
function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

// True when `cmd args` runs (exit status 0 not required, only that the program exists).
function hasCommand(cmd, args) {
  const run = spawnSync(cmd, args, { encoding: 'utf8' });
  return !run.error;
}

const COMPRESSIBLE = Buffer.from('<svg>' + 'abcabcabc '.repeat(500) + '</svg>');
const INCOMPRESSIBLE = crypto.createHash('sha512').update('seed').digest(); // 64 bytes that deflate cannot shrink

function sample() {
  return [
    { name: 'index.html', data: Buffer.from('<!DOCTYPE html><title>x</title>') },
    { name: 'images/scene.svg', data: COMPRESSIBLE },
    { name: 'empty.txt', data: Buffer.alloc(0) },
    { name: 'noise.bin', data: INCOMPRESSIBLE },
    { name: 'képek/ő.txt', data: Buffer.from('árvíztűrő tükörfúrógép') },
  ];
}

const SORTED_NAMES = ['empty.txt', 'images/scene.svg', 'index.html', 'képek/ő.txt', 'noise.bin'];

test('zip.js exports crc32, zipEntries and zipDir', () => {
  const mod = load();
  for (const name of ['crc32', 'zipEntries', 'zipDir']) {
    assert.equal(typeof mod[name], 'function', `${name} is a function`);
  }
});

test('zip.js uses only Node built-ins', () => {
  const source = fs.readFileSync(ZIP_FILE, 'utf8');
  const requires = [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
  assert.ok(requires.includes('node:zlib'), 'uses node:zlib');
  for (const name of requires) {
    assert.match(name, /^node:/, `require('${name}') is a node: built-in`);
  }
});

test('crc32: the standard CRC-32 (IEEE), as an unsigned 32-bit number', () => {
  const { crc32 } = load();
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
  assert.equal(crc32(Buffer.from('The quick brown fox jumps over the lazy dog')), 0x414fa339);
  for (const data of [COMPRESSIBLE, INCOMPRESSIBLE, Buffer.from([0xff, 0xff, 0xff, 0xff])]) {
    const value = crc32(data);
    assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffffff, 'unsigned 32-bit');
    if (typeof zlib.crc32 === 'function') assert.equal(value, zlib.crc32(data), 'agrees with zlib.crc32');
  }
});

test('zipEntries: returns a Buffer that an independent reader parses back to the same files', () => {
  const buf = load().zipEntries(sample());
  assert.ok(Buffer.isBuffer(buf));
  const { entries } = readZip(buf);
  assert.deepEqual(entries.map((e) => e.name), SORTED_NAMES);
  for (const { name, data } of sample()) {
    assert.deepEqual(entries.find((e) => e.name === name).data, data, `${name} round-trips byte for byte`);
  }
});

test('zipEntries: entries sorted by name; no directory entries; no extra fields', () => {
  const { entries } = readZip(load().zipEntries(sample()));
  assert.deepEqual(entries.map((e) => e.name), SORTED_NAMES);
  for (const e of entries) {
    assert.ok(!e.name.endsWith('/'), `${e.name} is not a directory entry`);
    assert.equal(e.extraLength, 0, `${e.name} has no extra field`);
  }
});

test('zipEntries: deflate when it shrinks the file, store otherwise (empty files are stored)', () => {
  const { entries } = readZip(load().zipEntries(sample()));
  const byName = Object.fromEntries(entries.map((e) => [e.name, e]));
  assert.equal(byName['images/scene.svg'].method, 8, 'compressible file deflated');
  assert.ok(byName['images/scene.svg'].compressedSize < COMPRESSIBLE.length);
  assert.equal(byName['images/scene.svg'].compressedSize, zlib.deflateRawSync(COMPRESSIBLE, { level: 9 }).length, 'deflate level 9');
  assert.equal(byName['empty.txt'].method, 0, 'empty file stored');
  assert.equal(byName['empty.txt'].compressedSize, 0);
  assert.equal(byName['noise.bin'].method, 0, 'incompressible file stored');
});

test('zipEntries: fixed 1980-01-01 00:00 timestamp, UTF-8 name flag, Unix rw-r--r-- regular files', () => {
  const { entries } = readZip(load().zipEntries(sample()));
  for (const e of entries) {
    assert.equal(e.time, 0, `${e.name}: DOS time 00:00:00`);
    assert.equal(e.date, (0 << 9) | (1 << 5) | 1, `${e.name}: DOS date 1980-01-01`);
    assert.equal(e.flags, 0x0800, `${e.name}: only the UTF-8 flag`);
    assert.equal(e.madeBy >> 8, 3, `${e.name}: made by Unix`);
    assert.equal(e.externalAttrs >>> 16, 0o100644, `${e.name}: regular file, mode 644`);
  }
});

test('zipEntries: deterministic, the same files in any order give byte-identical zips', () => {
  const { zipEntries } = load();
  const a = zipEntries(sample());
  const b = zipEntries(sample().reverse());
  const c = zipEntries([sample()[3], sample()[0], sample()[4], sample()[2], sample()[1]]);
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
  assert.deepEqual(zipEntries(sample()), a, 'again');
});

test('zipEntries: does not change its input', () => {
  const entries = sample();
  const before = entries.map((e) => ({ name: e.name, data: Buffer.from(e.data) }));
  load().zipEntries(entries);
  assert.deepEqual(entries.map((e) => e.name), before.map((e) => e.name), 'order kept');
  entries.forEach((e, i) => assert.deepEqual(e.data, before[i].data));
});

test('zipEntries: no entries gives a valid empty zip (22 bytes)', () => {
  const buf = load().zipEntries([]);
  assert.equal(buf.length, 22);
  assert.deepEqual(readZip(buf).entries, []);
});

test('zipEntries: refuses unsafe or malformed names, naming them', () => {
  const { zipEntries } = load();
  for (const name of ['', '/abs.txt', '../up.txt', 'a/../b.txt', './a.txt', 'a/./b.txt', 'a//b.txt', 'dir/', 'a\\b.txt', 'C:/x.txt', 'c:x.txt', 'a\0b.txt', '..']) {
    assert.throws(() => zipEntries([{ name, data: Buffer.from('x') }]), (err) => err instanceof Error && err.message.includes(JSON.stringify(name)), `${JSON.stringify(name)} refused`);
  }
  for (const name of [undefined, null, 1, {}]) {
    assert.throws(() => zipEntries([{ name, data: Buffer.from('x') }]), Error, `${String(name)} refused`);
  }
});

test('zipEntries: refuses duplicate names and non-Buffer data', () => {
  const { zipEntries } = load();
  assert.throws(() => zipEntries([{ name: 'a.txt', data: Buffer.from('1') }, { name: 'a.txt', data: Buffer.from('2') }]), /a\.txt/);
  assert.throws(() => zipEntries([{ name: 'a.txt', data: 'text' }]), /a\.txt/);
  assert.throws(() => zipEntries('nope'), TypeError);
});

test('zipEntries: more than 65535 entries is refused with a clear error (no zip64)', () => {
  const entries = [];
  for (let i = 0; i < 65536; i++) entries.push({ name: 'f' + i, data: Buffer.alloc(0) });
  assert.throws(() => load().zipEntries(entries), /65535|zip64/i);
});

test('zipDir: zips every regular file under a folder, nested paths with forward slashes, read from disk', () => {
  const dir = tmpDir('dco-zipdir-');
  write(dir, 'index.html', 'index');
  write(dir, 'images/a/b.svg', '<svg/>');
  write(dir, '.hidden', 'kept: zipDir zips exactly what is in the folder');
  fs.mkdirSync(path.join(dir, 'empty'));
  const { entries } = readZip(load().zipDir(dir));
  assert.deepEqual(entries.map((e) => e.name), ['.hidden', 'images/a/b.svg', 'index.html']);
  for (const e of entries) {
    assert.deepEqual(e.data, fs.readFileSync(path.join(dir, ...e.name.split('/'))));
  }
  assert.deepEqual(load().zipDir(dir), load().zipEntries(entries.map((e) => ({ name: e.name, data: e.data }))), 'same bytes as zipEntries of the same files');
});

test('zipDir: refuses a symlink instead of following it', (t) => {
  const dir = tmpDir('dco-zipdir-');
  const outside = tmpDir('dco-zipdir-outside-');
  write(outside, 'secret.txt', 'secret');
  write(dir, 'index.html', 'index');
  try {
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'link.txt'));
  } catch (err) {
    t.skip('symlinks not available here: ' + err.code);
    return;
  }
  assert.throws(() => load().zipDir(dir), /link\.txt/);
});

test('zipDir: a missing folder throws', () => {
  assert.throws(() => load().zipDir(path.join(tmpDir('dco-zipdir-'), 'missing')), (err) => err.code === 'ENOENT' && /missing/.test(err.message));
});

// --- standard tools: skipped (not failed) when the tool is not installed -------------------

function sampleZipFile() {
  const dir = tmpDir('dco-ziptool-');
  const file = path.join(dir, 'sample.zip');
  fs.writeFileSync(file, load().zipEntries(sample()));
  return { dir, file };
}

test('standard unzip: tests, lists and extracts the zip byte for byte', (t) => {
  if (!hasCommand('unzip', ['-v'])) {
    t.skip('unzip is not installed');
    return;
  }
  const { dir, file } = sampleZipFile();
  const check = spawnSync('unzip', ['-t', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /No errors detected/);
  const list = spawnSync('unzip', ['-Z1', file], { encoding: 'utf8' });
  assert.equal(list.status, 0, list.stderr);
  // Apple's unzip prints names outside Latin-1 with '?' in listings (extraction is right), so the
  // listing is compared on the ASCII names; extraction below checks every name, UTF-8 included.
  const ascii = (names) => names.filter((n) => /^[\x20-\x7e]+$/.test(n)).sort();
  assert.deepEqual(ascii(list.stdout.trim().split('\n')), ascii(SORTED_NAMES));
  assert.equal(list.stdout.trim().split('\n').length, SORTED_NAMES.length);
  const out = path.join(dir, 'out');
  const extract = spawnSync('unzip', ['-q', file, '-d', out], { encoding: 'utf8' });
  assert.equal(extract.status, 0, extract.stderr);
  assert.deepEqual(walk(out), [...SORTED_NAMES].sort());
  for (const { name, data } of sample()) {
    assert.deepEqual(fs.readFileSync(path.join(out, ...name.split('/'))), data, `${name} extracted unchanged`);
  }
});

test('python zipfile: tests and extracts the zip byte for byte', (t) => {
  if (!hasCommand('python3', ['--version'])) {
    t.skip('python3 is not installed');
    return;
  }
  const { dir, file } = sampleZipFile();
  const check = spawnSync('python3', ['-I', '-m', 'zipfile', '-t', file], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const out = path.join(dir, 'py');
  const extract = spawnSync('python3', ['-I', '-m', 'zipfile', '-e', file, out], { encoding: 'utf8' });
  assert.equal(extract.status, 0, extract.stderr);
  for (const { name, data } of sample()) {
    assert.deepEqual(fs.readFileSync(path.join(out, ...name.split('/'))), data, `${name} extracted unchanged`);
  }
});
