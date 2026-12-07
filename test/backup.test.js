'use strict';

// Milestone 4, feature 6: static backup images.
// See docs/milestones/04-package-and-publish/06-static-backup-images.md.
//   build/backup.js        pure helpers: naming, PNG header, the 40 KB check (shared by the build and the render script)
//   build/build.js         copies <root>/backup/<size>.png into <outDir>/backup/, all-or-nothing, and lists it in manifest.js
//   dev/render-backup.js   renders the images in headless Chrome (npm run backup); only its pure parts are tested here
//   backup/<size>.png      the committed images
// The demo page's links are tested in demo.test.js ("backup image links").

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const { readZip } = require('./read-zip.js');

const ROOT = path.join(__dirname, '..');
const BACKUP_FILE = path.join(ROOT, 'build', 'backup.js');
const BUILD_FILE = path.join(ROOT, 'build', 'build.js');
const RENDER_FILE = path.join(ROOT, 'dev', 'render-backup.js');
const SIZES = ['300x250', '728x90', '300x600'];

function backupMod() {
  return require(BACKUP_FILE);
}

function buildMod() {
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

// --- a real PNG, built the way an encoder writes one (what Chrome's Page.captureScreenshot returns) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// An 8-bit RGB PNG (colour type 2, as Chrome writes at 1x) of one flat colour. With bytes, a tEXt chunk pads
// the file to exactly that many bytes (an ancillary chunk any decoder skips).
function png(width, height, options = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x40)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const parts = [SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))];
  let file = Buffer.concat(parts);
  if (options.bytes !== undefined) {
    const pad = options.bytes - file.length - 12; // a chunk costs 12 bytes around its data
    assert.ok(pad >= 'pad\0'.length, `cannot pad a ${file.length}-byte PNG to ${options.bytes}`);
    const text = Buffer.concat([Buffer.from('pad\0', 'latin1'), Buffer.alloc(pad - 4, 0x61)]);
    file = Buffer.concat([parts[0], parts[1], chunk('tEXt', text), parts[2], parts[3]]);
    assert.equal(file.length, options.bytes);
  }
  return file;
}

// --- build/backup.js: the pure helpers ---

test('build/backup.js exports the limit, the folder name and the helpers, and uses only Node built-ins', () => {
  const mod = backupMod();
  assert.equal(mod.BACKUP_LIMIT_BYTES, 40000, '40 KB of 1000 bytes');
  assert.equal(mod.BACKUP_DIR, 'backup');
  for (const name of ['backupPath', 'sizeDimensions', 'pngDimensions', 'backupProblems']) {
    assert.equal(typeof mod[name], 'function', name);
  }
  const source = fs.readFileSync(BACKUP_FILE, 'utf8');
  for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    assert.match(m[1], /^node:/, `require('${m[1]}') is a node: built-in`);
  }
});

test('the 40 KB limit is written once: one 40000 in build/backup.js, none in the rest of build/, demo/, dev/ or src/', () => {
  const literal = /(?<![\d.])40(?:_?000)(?![\d.])/g;
  const strip = (file) => fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.equal((strip(BACKUP_FILE).match(literal) || []).length, 1, 'backup.js defines BACKUP_LIMIT_BYTES once');
  const files = [];
  const walkCode = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkCode(full);
      else if (/\.(js|html|css)$/.test(entry.name)) files.push(full);
    }
  };
  for (const dir of ['build', 'demo', 'dev', 'src']) walkCode(path.join(ROOT, dir));
  assert.ok(files.includes(RENDER_FILE), 'the render script is checked');
  for (const file of files.filter((f) => f !== BACKUP_FILE)) {
    assert.deepEqual(strip(file).match(literal), null, `${path.relative(ROOT, file)} has no copy of the limit`);
  }
});

test('backupPath: backup/<size>.png, a relative POSIX path, for a <width>x<height> size only', () => {
  const { backupPath } = backupMod();
  assert.equal(backupPath('300x250'), 'backup/300x250.png');
  assert.equal(backupPath('728x90'), 'backup/728x90.png');
  assert.equal(backupPath('300x600'), 'backup/300x600.png');
  for (const bad of ['', 'a', 'zips', 'backup', '300X250', '300x', 'x250', '0x250', '300x0', '300x250/..', '../300x250', '300x250.png', ' 300x250', '300x250\n', undefined, null, 300250, {}]) {
    assert.throws(() => backupPath(bad), (err) => err instanceof Error && err.message.includes(String(bad)), String(JSON.stringify(bad)));
  }
});

test('sizeDimensions: { width, height } of a <width>x<height> size, else null', () => {
  const { sizeDimensions } = backupMod();
  assert.deepEqual(sizeDimensions('300x250'), { width: 300, height: 250 });
  assert.deepEqual(sizeDimensions('728x90'), { width: 728, height: 90 });
  assert.deepEqual(sizeDimensions('300x600'), { width: 300, height: 600 });
  for (const bad of ['', 'a', '0x250', '300x0', '300X250', '0300x250', '300x250 ', '-300x250', '3.5x2', undefined, null, 1, {}]) {
    assert.equal(sizeDimensions(bad), null, String(JSON.stringify(bad)));
  }
});

test('pngDimensions: width and height from the IHDR chunk of a real PNG', () => {
  const { pngDimensions } = backupMod();
  for (const [w, h] of [[300, 250], [728, 90], [300, 600], [1, 1]]) {
    assert.deepEqual(pngDimensions(png(w, h)), { width: w, height: h }, `${w}x${h}`);
  }
  assert.deepEqual(pngDimensions(new Uint8Array(png(300, 250))), { width: 300, height: 250 }, 'a Uint8Array works too');
  // Only the header is read: the first 24 bytes are enough.
  assert.deepEqual(pngDimensions(png(728, 90).subarray(0, 24)), { width: 728, height: 90 });
});

test('pngDimensions: anything that is not a PNG header gives null, never throws', () => {
  const { pngDimensions } = backupMod();
  const good = png(300, 250);
  const withByte = (offset, value) => {
    const copy = Buffer.from(good);
    copy[offset] = value;
    return copy;
  };
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, ...Array(20).fill(0)]);
  const gif = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([0x2c, 0x01, 0xfa, 0x00]), Buffer.alloc(20)]);
  const zeroWidth = Buffer.from(good);
  zeroWidth.writeUInt32BE(0, 16);
  const notIhdr = Buffer.from(good);
  notIhdr.write('IDAT', 12, 'latin1');
  for (const [name, value] of [
    ['empty', Buffer.alloc(0)], ['signature only', SIGNATURE], ['truncated header', good.subarray(0, 23)],
    ['jpeg', jpeg], ['gif', gif], ['bad signature', withByte(0, 0x88)], ['first chunk not IHDR', notIhdr],
    ['zero width', zeroWidth], ['text', Buffer.from('not a png at all, just some text here')],
  ]) {
    assert.equal(pngDimensions(value), null, name);
  }
  for (const value of [undefined, null, 'abc', 42, {}, []]) {
    assert.equal(pngDimensions(value), null, String(JSON.stringify(value)));
  }
});

test('backupProblems: [] for a PNG of the size\'s exact dimensions within the limit; exactly 40000 bytes passes', () => {
  const { backupProblems, BACKUP_LIMIT_BYTES } = backupMod();
  for (const size of SIZES) {
    const [w, h] = size.split('x').map(Number);
    assert.deepEqual(backupProblems(size, png(w, h)), [], size);
  }
  assert.deepEqual(backupProblems('300x250', png(300, 250, { bytes: BACKUP_LIMIT_BYTES })), []);
  assert.deepEqual(backupProblems('300x250', png(300, 250, { bytes: 2000 }), 2000), [], 'a custom limit');
  assert.equal(backupProblems('300x250', png(300, 250, { bytes: 2001 }), 2000).length, 1, 'one over a custom limit');
});

test('backupProblems: one byte over, wrong dimensions or not a PNG each give one line naming the file', () => {
  const { backupProblems } = backupMod();
  assert.deepEqual(backupProblems('300x250', png(300, 250, { bytes: 40001 })), [
    'backup/300x250.png is 40001 bytes, 1 byte over the 40000-byte limit',
  ]);
  assert.deepEqual(backupProblems('300x250', png(300, 250, { bytes: 41234 })), [
    'backup/300x250.png is 41234 bytes, 1234 bytes over the 40000-byte limit',
  ]);
  assert.deepEqual(backupProblems('300x250', png(600, 500)), ['backup/300x250.png is 600x500, not 300x250']);
  assert.deepEqual(backupProblems('728x90', png(90, 728)), ['backup/728x90.png is 90x728, not 728x90']);
  assert.deepEqual(backupProblems('300x600', Buffer.from('<svg/>')), ['backup/300x600.png is not a PNG file']);
  // Two problems at once, dimensions first.
  assert.deepEqual(backupProblems('300x250', png(600, 500, { bytes: 40500 })), [
    'backup/300x250.png is 600x500, not 300x250',
    'backup/300x250.png is 40500 bytes, 500 bytes over the 40000-byte limit',
  ]);
  const big = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(50000)]);
  assert.deepEqual(backupProblems('300x250', big), [
    'backup/300x250.png is not a PNG file',
    'backup/300x250.png is 50006 bytes, 10006 bytes over the 40000-byte limit',
  ]);
});

test('backupProblems: a bad size, data that is not bytes or a bad limit is a TypeError or Error, never a pass', () => {
  const { backupProblems } = backupMod();
  assert.throws(() => backupProblems('big', png(300, 250)), /big/);
  for (const data of [undefined, null, 'png', 123, {}, [137, 80]]) {
    assert.throws(() => backupProblems('300x250', data), TypeError, String(JSON.stringify(data)));
  }
  for (const limit of [0, -1, 1.5, NaN, Infinity, '40000', null]) {
    assert.throws(() => backupProblems('300x250', png(300, 250), limit), TypeError, String(limit));
  }
});

// --- the committed images (the README's done-when) ---

for (const SIZE of SIZES) {
  test(`backup/${SIZE}.png is committed-ready: a PNG of exactly ${SIZE} px, at most 40 KB`, () => {
    const file = path.join(ROOT, 'backup', SIZE + '.png');
    const stat = fs.lstatSync(file);
    assert.ok(stat.isFile(), `${file} is a regular file, not a symlink`);
    const data = fs.readFileSync(file);
    const [w, h] = SIZE.split('x').map(Number);
    assert.deepEqual(backupMod().pngDimensions(data), { width: w, height: h }, 'dimensions from the PNG header');
    assert.ok(data.length <= backupMod().BACKUP_LIMIT_BYTES, `${data.length} bytes is within 40 000`);
    assert.deepEqual(backupMod().backupProblems(SIZE, data), []);
    const ignored = spawnSync('git', ['check-ignore', '-q', `backup/${SIZE}.png`], { cwd: ROOT });
    assert.equal(ignored.status, 1, `backup/${SIZE}.png is not git-ignored`);
  });
}

test('backup/ holds exactly one PNG per size and nothing else', () => {
  const names = fs.readdirSync(path.join(ROOT, 'backup')).filter((n) => !n.startsWith('.')).sort();
  assert.deepEqual(names, SIZES.map((s) => s + '.png').sort());
});

// --- the build: copies the images, all-or-nothing ---

// A repo-shaped root with sizes 300x250 and 728x90, a demo/ folder and, unless images: false, a backup/ folder.
function backupRoot(options = {}) {
  const root = tmpDir('dco-backup-');
  write(root, 'src/shared/feed.js', 'feed '.repeat(20));
  write(root, 'src/shared/images/scene.svg', '<svg/>');
  write(root, 'src/sizes/300x250/index.html', '300x250 index');
  write(root, 'src/sizes/728x90/index.html', '728x90 index');
  write(root, 'demo/index.html', '<!DOCTYPE html><title>demo</title>');
  if (options.images !== false) {
    write(root, 'backup/300x250.png', png(300, 250));
    write(root, 'backup/728x90.png', png(728, 90));
  }
  return root;
}

function runManifest(source) {
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: 'manifest.js' });
  return JSON.parse(JSON.stringify(context.DemoManifest));
}

// Every path under dir (folders end in /) -> base64 of its bytes, so a whole tree can be compared.
function snapshot(dir) {
  const out = {};
  if (!fs.existsSync(dir)) return out;
  (function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        out[rel + '/'] = null;
        walk(full);
      } else {
        out[rel] = fs.readFileSync(full).toString('base64');
      }
    }
  })(dir);
  return Object.fromEntries(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

function leftovers(outDir) {
  return fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((n) => n.startsWith('.build-')) : [];
}

function captureThrow(fn) {
  try {
    fn();
  } catch (err) {
    return err;
  }
  assert.fail('expected a throw');
}

test('build: with a backup/ folder, each size\'s image is copied byte for byte to <outDir>/backup/<size>.png', () => {
  const root = backupRoot();
  write(root, 'backup/160x600.png', png(160, 600)); // no such size: ignored
  write(root, 'backup/notes.txt', 'ignored');
  const outDir = tmpDir('dco-backup-out-');
  const results = buildMod().build({ root, outDir });
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'backup')).sort(), ['300x250.png', '728x90.png'], 'only the built sizes\' images');
  for (const size of ['300x250', '728x90']) {
    assert.deepEqual(fs.readFileSync(path.join(outDir, 'backup', size + '.png')), fs.readFileSync(path.join(root, 'backup', size + '.png')), size);
    const result = results.find((r) => r.size === size);
    assert.equal(result.backup, path.join(path.resolve(outDir), 'backup', size + '.png'), 'the result names the published image');
  }
  assert.deepEqual(leftovers(outDir), []);
});

test('build: manifest.js lists each size\'s image path after its zip; the zips and weights are untouched', () => {
  const withImages = backupRoot();
  const without = backupRoot({ images: false });
  const outA = tmpDir('dco-backup-out-');
  const outB = tmpDir('dco-backup-out-');
  const a = buildMod().build({ root: withImages, outDir: outA });
  const b = buildMod().build({ root: without, outDir: outB });
  const manifest = runManifest(fs.readFileSync(path.join(outA, 'manifest.js'), 'utf8'));
  assert.deepEqual(manifest.sizes.map((e) => Object.keys(e)), [['size', 'bytes', 'zip', 'backup'], ['size', 'bytes', 'zip', 'backup']]);
  assert.deepEqual(manifest.sizes.map((e) => e.backup), ['backup/300x250.png', 'backup/728x90.png']);
  assert.equal(manifest.budget, buildMod().BUDGET_BYTES);
  for (const size of ['300x250', '728x90']) {
    assert.deepEqual(fs.readFileSync(path.join(outA, 'zips', size + '.zip')), fs.readFileSync(path.join(outB, 'zips', size + '.zip')), `${size}.zip is byte-identical with or without backup images`);
    const names = readZip(fs.readFileSync(path.join(outA, 'zips', size + '.zip'))).entries.map((e) => e.name);
    assert.ok(!names.some((n) => /\.png$/i.test(n) || n.startsWith('backup')), `${size}.zip holds no backup image: ${names}`);
  }
  assert.deepEqual(a.map((r) => [r.size, r.bytes]), b.map((r) => [r.size, r.bytes]), 'the weights are the same');
});

test('build: without a backup/ folder nothing is required, no <outDir>/backup/ is written and the manifest has no backup key', () => {
  const root = backupRoot({ images: false });
  const outDir = tmpDir('dco-backup-out-');
  const results = buildMod().build({ root, outDir });
  assert.ok(!fs.existsSync(path.join(outDir, 'backup')));
  const manifest = runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
  assert.ok(manifest.sizes.every((e) => !('backup' in e)), JSON.stringify(manifest));
  assert.ok(results.every((r) => !('backup' in r)));
});

test('build: <outDir>/backup/ is the build\'s own folder, replaced whole, so no stale image survives', () => {
  const root = backupRoot();
  const outDir = tmpDir('dco-backup-out-');
  write(outDir, 'backup/300x600.png', 'stale');
  buildMod().build({ root, outDir });
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'backup')).sort(), ['300x250.png', '728x90.png']);
  fs.rmSync(path.join(root, 'backup'), { recursive: true });
  buildMod().build({ root, outDir });
  assert.ok(!fs.existsSync(path.join(outDir, 'backup')), 'removed when the source folder is gone');
});

test('build: a missing image fails the whole build, names the file and the command, and leaves outDir as it was', () => {
  const root = backupRoot();
  fs.rmSync(path.join(root, 'backup', '728x90.png'));
  const outDir = tmpDir('dco-backup-out-');
  write(outDir, 'keep.txt', 'an earlier build');
  write(outDir, '300x250/index.html', 'old build');
  const before = snapshot(outDir);
  const err = captureThrow(() => buildMod().build({ root, outDir }));
  assert.deepEqual(err.problems, ['Size "728x90": no backup image backup/728x90.png (render it with npm run backup)']);
  assert.equal(err.message, err.problems.join('\n'));
  assert.deepEqual(snapshot(outDir), before, 'nothing in outDir changed');
  assert.deepEqual(leftovers(outDir), []);
});

test('build: every bad image is reported together with every bad size, and nothing is written', () => {
  const root = backupRoot();
  write(root, 'src/sizes/300x600/size.css', 'no index.html'); // a bad size
  write(root, 'backup/300x250.png', png(600, 500, { bytes: 40500 })); // wrong dimensions and too big
  write(root, 'backup/728x90.png', '<svg/>'); // not a PNG
  const outDir = path.join(tmpDir('dco-backup-parent-'), 'dist');
  const err = captureThrow(() => buildMod().build({ root, outDir }));
  for (const line of [
    'Size "300x250": backup/300x250.png is 600x500, not 300x250',
    'Size "300x250": backup/300x250.png is 40500 bytes, 500 bytes over the 40000-byte limit',
    'Size "728x90": backup/728x90.png is not a PNG file',
    'Size "300x600": no backup image backup/300x600.png (render it with npm run backup)',
  ]) {
    assert.ok(err.problems.includes(line), `reports: ${line}\n got: ${err.problems.join('\n')}`);
  }
  assert.ok(err.problems.some((p) => p.includes('"300x600"') && p.includes('index.html')), 'the bad size is still reported');
  assert.ok(!fs.existsSync(outDir), 'an outDir the build created is removed again');
});

test('build: a backup image that is a symlink or a folder is refused, not followed', (t) => {
  const root = backupRoot();
  const real = path.join(root, 'elsewhere.png');
  fs.writeFileSync(real, png(728, 90));
  fs.rmSync(path.join(root, 'backup', '728x90.png'));
  try {
    fs.symlinkSync(real, path.join(root, 'backup', '728x90.png'));
  } catch (err) {
    t.skip('symlinks not available here: ' + err.code);
    return;
  }
  fs.rmSync(path.join(root, 'backup', '300x250.png'));
  fs.mkdirSync(path.join(root, 'backup', '300x250.png'));
  const outDir = tmpDir('dco-backup-out-');
  const err = captureThrow(() => buildMod().build({ root, outDir }));
  assert.equal(err.problems.length, 2, err.message);
  assert.match(err.problems.find((p) => p.includes('"728x90"')), /backup\/728x90\.png is not a regular file/);
  assert.match(err.problems.find((p) => p.includes('"300x250"')), /backup\/300x250\.png is not a regular file/);
  assert.deepEqual(snapshot(outDir), {});
});

test('build: "backup" is a reserved size name, like "zips"', () => {
  const root = backupRoot();
  write(root, 'src/sizes/backup/index.html', 'clash');
  const outDir = tmpDir('dco-backup-out-');
  assert.throws(() => buildMod().build({ root, outDir }), /backup/);
  assert.throws(() => buildMod().build({ root, outDir, sizes: ['300x250', 'backup'] }), /Size name "backup" is reserved/);
  assert.deepEqual(snapshot(outDir), {});
});

test('manifestSource: an item\'s backup is written after its zip, only when given', () => {
  const { manifestSource } = buildMod();
  const manifest = runManifest(manifestSource([
    { size: '300x250', bytes: 18927, zip: 'zips/300x250.zip', backup: 'backup/300x250.png' },
    { size: '728x90', bytes: 18981, zip: 'zips/728x90.zip' },
    '300x600',
  ], 150000));
  assert.deepEqual(manifest, {
    sizes: [
      { size: '300x250', bytes: 18927, zip: 'zips/300x250.zip', backup: 'backup/300x250.png' },
      { size: '728x90', bytes: 18981, zip: 'zips/728x90.zip' },
      { size: '300x600' },
    ],
    budget: 150000,
  });
  assert.deepEqual(Object.keys(manifest.sizes[0]), ['size', 'bytes', 'zip', 'backup']);
});

test('CLI: a missing image exits 1 with the problem line and prints no weight table', () => {
  const root = backupRoot();
  fs.rmSync(path.join(root, 'backup', '300x250.png'));
  const out = [];
  const err = [];
  const code = buildMod().main({ root, outDir: tmpDir('dco-backup-cli-'), cwd: root, log: (l) => out.push(l), error: (l) => err.push(l) });
  assert.equal(code, 1);
  assert.deepEqual(err, ['Size "300x250": no backup image backup/300x250.png (render it with npm run backup)']);
  assert.deepEqual(out, []);
});

// --- the real repo ---

test('real build: dist/backup/ holds exactly the committed images, linked from the manifest; no zip holds one', () => {
  const outDir = tmpDir('dco-backup-real-');
  buildMod().build({ root: ROOT, outDir });
  assert.deepEqual(fs.readdirSync(path.join(outDir, 'backup')).sort(), SIZES.map((s) => s + '.png').sort());
  const manifest = runManifest(fs.readFileSync(path.join(outDir, 'manifest.js'), 'utf8'));
  for (const entry of manifest.sizes) {
    assert.equal(entry.backup, 'backup/' + entry.size + '.png');
    assert.deepEqual(fs.readFileSync(path.join(outDir, ...entry.backup.split('/'))), fs.readFileSync(path.join(ROOT, 'backup', entry.size + '.png')));
    const names = readZip(fs.readFileSync(path.join(outDir, 'zips', entry.size + '.zip'))).entries.map((e) => e.name);
    assert.ok(!names.some((n) => /\.png$/i.test(n)), `${entry.size}.zip holds no PNG`);
    assert.deepEqual(names, [...buildMod().sizeFiles(ROOT, entry.size).keys()], `${entry.size}.zip holds exactly the size's files`);
  }
});

test('dev server: /manifest.js stays sizes only (no backup key), so the dev page shows no image links', async () => {
  const { createServer } = require(path.join(ROOT, 'build', 'serve.js'));
  const server = createServer({ root: ROOT });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: server.address().port, path: '/manifest.js' }, (res) => {
        let text = '';
        res.on('data', (d) => (text += d));
        res.on('end', () => resolve(text));
      }).on('error', reject);
    });
    assert.deepEqual(runManifest(body), { sizes: [...SIZES].sort().map((size) => ({ size })) });
    assert.doesNotMatch(body, /backup/);
  } finally {
    server.close();
  }
});

// --- dev/render-backup.js: the pure parts (the Chrome run is the by-eye acceptance check) ---

test('package.json: npm run backup runs dev/render-backup.js; still no dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.backup, 'node dev/render-backup.js');
  assert.equal(pkg.scripts.build, 'node build/build.js');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('dev/render-backup.js: CommonJS, Node built-ins and the repo\'s own build/ modules only, nothing runs on require', () => {
  const source = fs.readFileSync(RENDER_FILE, 'utf8');
  assert.match(source, /require\.main === module/, 'the run is guarded');
  for (const m of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    assert.ok(/^node:/.test(m[1]) || ['../build/backup.js', '../build/build.js', '../build/serve.js'].includes(m[1]), `require('${m[1]}')`);
  }
  assert.doesNotMatch(source, /\b(8000|8081)\b/, 'never ports 8000 or 8081');
  assert.doesNotMatch(source, /puppeteer|playwright|chrome-remote-interface|\bws\b['"]/, 'no npm packages');
  // Loading it in a child process starts nothing and exits at once.
  const run = spawnSync(process.execPath, ['-e', `const m = require(${JSON.stringify(RENDER_FILE)}); console.log(Object.keys(m).sort().join(','))`], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), ['ROW', 'bannerUrl', 'captureClip', 'findChrome', 'pickSizes'].sort().join(','));
});

function renderMod() {
  return require(RENDER_FILE);
}

test('render: the London (en) row, loaded from the given origin', () => {
  const { ROW, bannerUrl } = renderMod();
  assert.equal(ROW, 'en');
  assert.equal(bannerUrl('http://127.0.0.1:51234', '300x250'), 'http://127.0.0.1:51234/300x250/?row=en');
  assert.equal(bannerUrl('http://127.0.0.1:51234/', '728x90'), 'http://127.0.0.1:51234/728x90/?row=en', 'a trailing slash is not doubled');
  assert.throws(() => bannerUrl('http://127.0.0.1:51234', '../x'), /\.\.\/x/);
});

test('render: the screenshot clip is the banner\'s box at 1x', () => {
  const { captureClip } = renderMod();
  assert.deepEqual(captureClip('300x250'), { x: 0, y: 0, width: 300, height: 250, scale: 1 });
  assert.deepEqual(captureClip('728x90'), { x: 0, y: 0, width: 728, height: 90, scale: 1 });
  assert.deepEqual(captureClip('300x600'), { x: 0, y: 0, width: 300, height: 600, scale: 1 });
  assert.throws(() => captureClip('big'), /big/);
});

test('render: pickSizes renders every size by default, or the named ones in the given order; unknown names fail', () => {
  const { pickSizes } = renderMod();
  const available = ['300x250', '300x600', '728x90'];
  assert.deepEqual(pickSizes([], available), ['300x250', '300x600', '728x90']);
  assert.deepEqual(pickSizes(['300x250'], available), ['300x250']);
  assert.deepEqual(pickSizes(['728x90', '300x250', '728x90'], available), ['728x90', '300x250'], 'each once');
  assert.throws(() => pickSizes(['160x600'], available), /Unknown size "160x600".*300x250, 300x600, 728x90/);
  assert.throws(() => pickSizes(['300x250', 'x'], available), /Unknown size "x"/);
  assert.throws(() => pickSizes([], []), /No sizes/);
});

test('render: findChrome takes CHROME_PATH, else the macOS Chrome, else fails with a message naming CHROME_PATH', () => {
  const { findChrome } = renderMod();
  const MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const yes = () => true;
  const no = () => false;
  assert.equal(findChrome({ CHROME_PATH: '/opt/chrome/chrome' }, yes), '/opt/chrome/chrome');
  assert.equal(findChrome({}, (file) => file === MAC), MAC);
  assert.equal(findChrome({ CHROME_PATH: '' }, (file) => file === MAC), MAC, 'an empty CHROME_PATH is unset');
  assert.throws(() => findChrome({ CHROME_PATH: '/nope/chrome' }, no), /CHROME_PATH.*\/nope\/chrome/);
  assert.throws(() => findChrome({}, no), /CHROME_PATH/);
});
