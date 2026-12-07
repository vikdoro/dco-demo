'use strict';

// Preflight: an offline static check of the built zips (<root>/dist/zips/<size>.zip) against the rules we
// expect Google's HTML5 validator to care about. It is our own approximation, not Google's rules: a rule
// tagged 'ours' is one we are reasonably sure of, one tagged 'unverified' is a number or name rule we could
// not confirm in Google's documentation. Both kinds fail the run; the tag is only a note for the docs.
// It reads each zip with its own small reader (stored and deflated entries, no zip64: what build/zip.js
// writes), so a bug in the zip writer cannot hide itself. Only node: built-ins and ./build.js are used.
// References are checked where they are static: src/href in index.html and url() in .css files.
// No network, no browser: the upload to the validator is the user's step (docs/validator.md).
// The CLI body is main(): every option is optional (root, zipsDir, log, error) and the result is an exit code.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { listSizes, BUDGET_BYTES } = require('./build.js');

const MAX_FILES = 100;
const ENABLER_URL = 'https://s0.2mdn.net/ads/studio/Enabler.js';
const VALIDATOR_URL = 'https://h5validator.appspot.com/dcm/asset';
const PREFLIGHT_NOTE = "This is our own approximation, not Google's validator. Upload each zip at " +
  VALIDATOR_URL + ' and record the result in docs/validator.md.';

const RULES = Object.freeze([
  { id: 'zip-readable', tag: 'ours', text: 'The file is a readable zip: end record, stored or deflated entries, matching CRCs.' },
  { id: 'one-html', tag: 'ours', text: 'Exactly one HTML file, named index.html, at the zip root.' },
  { id: 'ad-size', tag: 'ours', text: 'index.html has <meta name="ad.size" content="width=W,height=H"> matching the zip name.' },
  { id: 'file-count', tag: 'unverified', text: 'No more than ' + MAX_FILES + ' files in the zip.' },
  { id: 'zip-bytes', tag: 'unverified', text: 'The zip is within the build weight budget (BUDGET_BYTES).' },
  { id: 'file-names', tag: 'unverified', text: 'Every path segment uses only letters, digits, dot, underscore and hyphen; no folder entries.' },
  { id: 'no-junk', tag: 'ours', text: 'No __MACOSX, Thumbs.db or dot-names (.DS_Store and the like).' },
  { id: 'local-refs', tag: 'ours', text: 'Every relative src, href and CSS url() resolves to a file in the zip.' },
  { id: 'no-local-paths', tag: 'ours', text: 'No root-absolute, file: or drive-letter references, and no file:// or /Users/ strings.' },
  { id: 'https-only', tag: 'ours', text: 'No http:// in HTML, CSS or JS (SVG files are not scanned).' },
  { id: 'enabler', tag: 'ours', text: 'The Studio Enabler script is the first script with a src in index.html.' },
  { id: 'exits', tag: 'ours', text: 'No window.open, clickTag or getURL; exits go through Enabler.exit or Enabler.exitOverride.' },
]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// [{ name, data }] of a zip, in central-directory order. Throws an Error on any structural problem.
function readZipEntries(buf) {
  if (!Buffer.isBuffer(buf)) {
    throw new TypeError('readZipEntries expects a Buffer');
  }
  const fail = (why) => new Error(why);

  // The end record: the last 0x06054b50 whose comment length fits the file.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50 && i + 22 + buf.readUInt16LE(i + 20) === buf.length) {
      end = i;
      break;
    }
  }
  if (end < 0) {
    throw fail('not a zip: no end record');
  }
  const disk = buf.readUInt16LE(end + 4);
  const cdDisk = buf.readUInt16LE(end + 6);
  const count = buf.readUInt16LE(end + 10);
  const cdSize = buf.readUInt32LE(end + 12);
  const cdOffset = buf.readUInt32LE(end + 16);
  if (disk !== 0 || cdDisk !== 0 || buf.readUInt16LE(end + 8) !== count) {
    throw fail('multi-disk zips are not supported');
  }
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw fail('zip64 is not supported');
  }
  if (cdOffset + cdSize > end) {
    throw fail('the central directory runs past the end of the file');
  }

  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cdOffset + cdSize || buf.readUInt32LE(p) !== 0x02014b50) {
      throw fail('bad central directory entry ' + (i + 1));
    }
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw fail('central directory entry ' + (i + 1) + ' runs past the central directory');
    }
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) {
      throw fail(JSON.stringify(name) + ': encrypted entries are not supported');
    }
    if (method !== 0 && method !== 8) {
      throw fail(JSON.stringify(name) + ': unsupported compression method ' + method);
    }
    if (local + 30 > cdOffset || buf.readUInt32LE(local) !== 0x04034b50) {
      throw fail(JSON.stringify(name) + ': bad local header');
    }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    if (start + csize > cdOffset) {
      throw fail(JSON.stringify(name) + ': the data runs past the end');
    }
    const body = buf.subarray(start, start + csize);
    let data;
    if (method === 0) {
      data = Buffer.from(body);
    } else {
      try {
        data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(usize, 1) });
      } catch (err) {
        throw fail(JSON.stringify(name) + ': cannot inflate: ' + err.message);
      }
    }
    if (data.length !== usize) {
      throw fail(JSON.stringify(name) + ': size ' + data.length + ' does not match the recorded ' + usize);
    }
    if (crc32(data) !== crc) {
      throw fail(JSON.stringify(name) + ': CRC mismatch');
    }
    entries.push({ name, data });
  }
  return entries;
}

const q = (value) => JSON.stringify(value);
const isHtml = (name) => /\.html?$/i.test(name);
const isCss = (name) => /\.css$/i.test(name);
const isJs = (name) => /\.js$/i.test(name);
const isText = (name) => isHtml(name) || isCss(name) || isJs(name);

// Every src= / href= value of an HTML text, in order.
function htmlRefs(text) {
  const refs = [];
  for (const m of text.matchAll(/(?<![\w-])(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    refs.push((m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).trim());
  }
  return refs;
}

// Every url(...) value of a CSS text, quotes stripped, in order.
function cssRefs(text) {
  const refs = [];
  for (const m of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi)) {
    refs.push((m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).trim());
  }
  return refs;
}

// 'local' (starts with /, file: or a drive letter), 'relative', or null (empty, #fragment, or a scheme).
function classifyRef(value) {
  if (value === '' || value.startsWith('#')) {
    return null;
  }
  if (value.startsWith('/') || /^file:/i.test(value) || /^[A-Za-z]:/.test(value)) {
    return 'local';
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return null;
  }
  return 'relative';
}

// The zip path a relative reference points at, from a file in baseDir ('' for the root), or null when it
// leaves the zip or has nothing left once ?query and #fragment are stripped.
function resolveRef(baseDir, value) {
  const bare = value.split(/[?#]/)[0];
  if (bare === '') {
    return null;
  }
  let decoded = bare;
  try {
    decoded = decodeURI(bare);
  } catch (err) {
    decoded = bare;
  }
  return [bare, decoded].map((v) => path.posix.normalize(path.posix.join(baseDir, v)));
}

// The references of an entry that the reference rules read: index.html's src/href (when index.html is
// the one HTML file) and every .css file's url(). [{ entry, value }] in entry-name order.
function refsOf(entries, htmlOk) {
  const out = [];
  for (const { name, data } of entries) {
    const text = data.toString('utf8');
    if (name === 'index.html' && htmlOk) {
      htmlRefs(text).forEach((value) => out.push({ name, value, baseDir: '' }));
    } else if (isCss(name)) {
      cssRefs(text).forEach((value) => out.push({ name, value, baseDir: path.posix.dirname(name) === '.' ? '' : path.posix.dirname(name) }));
    }
  }
  return out;
}

// Problems of a zip as [{ rule, message }] in RULES order; [] when it is clean. size is '300x250'.
function checkZip(size, buf) {
  if (typeof size !== 'string' || !/^\d+x\d+$/.test(size)) {
    throw new TypeError('size must look like 300x250, got ' + String(size));
  }
  if (!Buffer.isBuffer(buf)) {
    throw new TypeError('checkZip expects the zip as a Buffer');
  }

  let entries;
  try {
    entries = readZipEntries(buf);
  } catch (err) {
    return [{ rule: 'zip-readable', message: err.message.split('\n')[0] }];
  }
  entries = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const names = new Set(entries.map((e) => e.name));
  const byRule = new Map(RULES.map((r) => [r.id, []]));
  const add = (rule, message) => byRule.get(rule).push({ rule, message });

  // one-html
  const htmls = entries.filter((e) => isHtml(e.name));
  let htmlOk = false;
  if (htmls.length === 0) {
    add('one-html', 'no .html entry: the zip needs index.html at its root');
  } else if (htmls.length > 1) {
    add('one-html', htmls.length + ' HTML entries (' + htmls.map((e) => q(e.name)).join(', ') + '): exactly one is allowed');
  } else if (htmls[0].name !== 'index.html') {
    add('one-html', 'the HTML entry is ' + q(htmls[0].name) + ', it must be index.html at the zip root');
  } else {
    htmlOk = true;
  }
  const index = htmlOk ? htmls[0].data.toString('utf8') : null;

  // ad-size
  if (index !== null) {
    const meta = /<meta\s+name\s*=\s*["']ad\.size["']\s+content\s*=\s*["']\s*width\s*=\s*(\d+)\s*,\s*height\s*=\s*(\d+)\s*["']\s*\/?>/i.exec(index);
    if (meta === null) {
      add('ad-size', 'index.html has no <meta name="ad.size" content="width=W,height=H">; expected ' + size);
    } else if (meta[1] + 'x' + meta[2] !== size) {
      add('ad-size', 'index.html says ' + meta[1] + 'x' + meta[2] + ', the zip is ' + size);
    }
  }

  // file-count, zip-bytes
  if (entries.length > MAX_FILES) {
    add('file-count', entries.length + ' files, more than ' + MAX_FILES);
  }
  if (buf.length > BUDGET_BYTES) {
    add('zip-bytes', buf.length + ' bytes, over the ' + BUDGET_BYTES + '-byte budget');
  }

  // file-names, no-junk
  for (const { name } of entries) {
    if (name.endsWith('/')) {
      add('file-names', q(name) + ' is a folder entry');
    } else if (!name.split('/').every((s) => /^[A-Za-z0-9._-]+$/.test(s))) {
      add('file-names', q(name) + ' has a character outside A-Z a-z 0-9 . _ -');
    }
  }
  for (const { name } of entries) {
    if (name.split('/').some((s) => s === '__MACOSX' || s === 'Thumbs.db' || s.startsWith('.'))) {
      add('no-junk', q(name) + ' is a junk file');
    }
  }

  // local-refs, no-local-paths (the attribute and url() part)
  for (const { name, value, baseDir } of refsOf(entries, htmlOk)) {
    const kind = classifyRef(value);
    if (kind === 'local') {
      add('no-local-paths', name + ' refers to ' + q(value) + ', a local path');
    } else if (kind === 'relative') {
      const targets = resolveRef(baseDir, value);
      if (targets !== null && !targets.some((t) => names.has(t))) {
        add('local-refs', name + ' refers to ' + q(value) + ', which is not in the zip');
      }
    }
  }

  // no-local-paths (the content part), https-only
  for (const { name, data } of entries) {
    if (isText(name)) {
      const text = data.toString('utf8');
      if (text.includes('file://') || text.includes('/Users/')) {
        add('no-local-paths', name + ' contains file:// or /Users/');
      }
      if (/http:\/\//i.test(text)) {
        add('https-only', name + ' contains http://');
      }
    }
  }

  // enabler
  if (index !== null) {
    const scripts = [...index.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)]
      .map((m) => (m[1] !== undefined ? m[1] : m[2]).trim());
    if (!scripts.includes(ENABLER_URL)) {
      add('enabler', 'index.html has no <script src="' + ENABLER_URL + '">');
    } else if (scripts[0] !== ENABLER_URL) {
      add('enabler', 'index.html loads ' + q(scripts[0]) + ' before the Enabler script');
    }
  }

  // exits
  for (const { name, data } of entries) {
    if (isHtml(name) || isJs(name)) {
      const text = data.toString('utf8');
      for (const [needle, found] of [
        ['window.open', text.includes('window.open')],
        ['clickTag', /clickTag/i.test(text)],
        ['getURL', text.includes('getURL')],
      ]) {
        if (found) {
          add('exits', name + ' contains ' + needle);
        }
      }
    }
  }
  if (!entries.some((e) => isJs(e.name) && e.data.toString('utf8').includes('Enabler.exit'))) {
    add('exits', 'no .js entry calls Enabler.exit or Enabler.exitOverride');
  }

  return RULES.flatMap((r) => byRule.get(r.id));
}

// The CLI's body: returns the exit code, 0 or 1. Every option is optional: root, zipsDir (default
// <root>/dist/zips), log and error (one line each, no newline).
function main(options = {}) {
  const root = options.root || path.join(__dirname, '..');
  const zipsDir = options.zipsDir || path.join(root, 'dist', 'zips');
  const log = options.log || console.log;
  const error = options.error || console.error;

  const sizes = listSizes(root);
  if (sizes.length === 0) {
    error('No sizes under src/sizes/: nothing to check.');
    return 1;
  }

  let failed = false;
  for (const size of sizes) {
    let buf;
    try {
      buf = fs.readFileSync(path.join(zipsDir, size + '.zip'));
    } catch (err) {
      failed = true;
      error(err.code === 'ENOENT'
        ? size + '.zip: missing in ' + zipsDir + '. Run npm run build first.'
        : size + '.zip: cannot read it: ' + err.message);
      continue;
    }
    const problems = checkZip(size, buf);
    if (problems.length === 0) {
      log(size + '.zip: ok (' + readZipEntries(buf).length + ' files, ' + buf.length + ' bytes)');
    } else {
      failed = true;
      for (const problem of problems) {
        error(size + '.zip: [' + problem.rule + '] ' + problem.message);
      }
    }
  }

  let names = [];
  try {
    names = fs.readdirSync(zipsDir).filter((name) => name.endsWith('.zip')).sort();
  } catch (err) {
    names = [];
  }
  for (const name of names) {
    if (!sizes.includes(name.slice(0, -'.zip'.length))) {
      failed = true;
      error(name + ': not a size under src/sizes/.');
    }
  }

  if (failed) {
    error('Preflight failed.');
  } else {
    log('Preflight passed for ' + sizes.length + ' zips.');
  }
  log(PREFLIGHT_NOTE);
  return failed ? 1 : 0;
}

module.exports = { RULES, MAX_FILES, ENABLER_URL, VALIDATOR_URL, PREFLIGHT_NOTE, readZipEntries, checkZip, main };

if (require.main === module) {
  process.exitCode = main();
}
