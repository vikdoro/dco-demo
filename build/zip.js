'use strict';

// A minimal ZIP writer on Node built-ins only (node:fs, node:path, node:zlib).
// Deterministic: the same files always give byte-identical zips. Entries are sorted by name,
// every entry has the fixed DOS timestamp 1980-01-01 00:00:00, flags 0x0800 (UTF-8 names) and
// Unix mode 0644, and files are deflated (level 9) only when that makes them smaller.
// Limits: no zip64 (at most 65535 entries, nothing over 4 GiB), no directory entries, no extra
// fields, no archive or file comments, no data descriptors, no encryption.
// Names that differ only by case ("A.txt", "a.txt") are refused: they collide on case-insensitive
// file systems (macOS, Windows). The fold is toLowerCase(); only full entry names are compared.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MAX_ENTRIES = 0xffff;
const MAX_SIZE = 0xffffffff;
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01, the earliest DOS date
const FLAGS = 0x0800;
const VERSION_NEEDED = 20;
const VERSION_MADE_BY = 0x0314; // Unix, 2.0
const EXTERNAL_ATTRS = (0o100644 << 16) >>> 0; // regular file, rw-r--r--

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

// CRC-32 (IEEE 802.3) of a buffer, as an unsigned integer.
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function describe(name) {
  return typeof name === 'string' ? JSON.stringify(name) : String(name);
}

function checkName(name) {
  const bad = (why) => new Error('Unsafe zip entry name ' + describe(name) + ': ' + why);
  if (typeof name !== 'string' || name === '') {
    throw bad('a non-empty string is required');
  }
  if (name.startsWith('/')) {
    throw bad('must not start with "/"');
  }
  if (name.includes('\\') || name.includes(':') || name.includes('\0')) {
    throw bad('must not contain "\\", ":" or NUL');
  }
  for (const segment of name.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') {
      throw bad('empty, "." and ".." path segments are not allowed');
    }
  }
  if (Buffer.byteLength(name, 'utf8') > 0xffff) {
    throw bad('longer than 65535 bytes');
  }
}

function checkSize(value) {
  if (value > MAX_SIZE) {
    throw new Error('Archive is too large for a zip without zip64 (over 4 GiB)');
  }
}

// A complete zip archive of [{ name, data }] as a Buffer. Input is never changed.
function zipEntries(entries) {
  if (!Array.isArray(entries)) {
    throw new TypeError('zipEntries expects an array of { name, data }');
  }
  if (entries.length > MAX_ENTRIES) {
    throw new Error('Too many zip entries (' + entries.length + '): zip64 is not supported, the limit is 65535');
  }

  const seen = new Set();
  const folded = new Map(); // lower-case name -> the name first seen
  for (const entry of entries) {
    const name = entry && entry.name;
    checkName(name);
    if (!Buffer.isBuffer(entry.data)) {
      throw new Error('Zip entry ' + describe(name) + ': data must be a Buffer');
    }
    if (seen.has(name)) {
      throw new Error('Duplicate zip entry ' + describe(name));
    }
    const lower = name.toLowerCase();
    if (folded.has(lower)) {
      throw new Error('Zip entry ' + describe(folded.get(lower)) + ' and ' + describe(name) + ' differ only by case');
    }
    seen.add(name);
    folded.set(lower, name);
  }

  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of sorted) {
    const nameBuf = Buffer.from(name, 'utf8');
    let method = 0;
    let body = data;
    if (data.length > 0) {
      const deflated = zlib.deflateRawSync(data, { level: 9 });
      if (deflated.length < data.length) {
        method = 8;
        body = deflated;
      }
    }
    const crc = crc32(data);
    checkSize(data.length);
    checkSize(body.length);
    checkSize(offset);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(FLAGS, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(VERSION_MADE_BY, 4);
    header.writeUInt16LE(VERSION_NEEDED, 6);
    header.writeUInt16LE(FLAGS, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(DOS_TIME, 12);
    header.writeUInt16LE(DOS_DATE, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(nameBuf.length, 28);
    header.writeUInt16LE(0, 30); // extra field length
    header.writeUInt16LE(0, 32); // file comment length
    header.writeUInt16LE(0, 34); // disk number
    header.writeUInt16LE(0, 36); // internal attributes
    header.writeUInt32LE(EXTERNAL_ATTRS, 38);
    header.writeUInt32LE(offset, 42);

    chunks.push(local, nameBuf, body);
    central.push(header, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }

  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  checkSize(offset);
  checkSize(offset + centralSize);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...chunks, ...central, end]);
}

// Adds every regular file under dir to entries, named by its POSIX path relative to the zip root.
function collect(dir, prefix, entries) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(full, prefix + entry.name + '/', entries);
    } else if (entry.isFile()) {
      entries.push({ name: prefix + entry.name, data: fs.readFileSync(full) });
    } else {
      throw new Error('Cannot zip ' + full + ': not a regular file or directory');
    }
  }
}

// zipEntries of every regular file under dir (dotfiles included, empty folders ignored).
function zipDir(dir) {
  const entries = [];
  collect(dir, '', entries);
  return zipEntries(entries);
}

module.exports = { crc32, zipEntries, zipDir };
