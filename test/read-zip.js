'use strict';

// Test helper, not a test file (node --test loads it too; it defines no tests).
// An independent ZIP reader used to check build/zip.js output: it shares no code with the writer.
// It parses the end-of-central-directory record, the central directory and every local header,
// inflates each entry and checks its CRC-32 and sizes, and checks that the archive has no gaps,
// overlaps or trailing bytes. Any structural problem throws an AssertionError.

const assert = require('node:assert/strict');
const zlib = require('node:zlib');

// Plain bitwise CRC-32 (no table), deliberately unlike the writer's.
function slowCrc32(buf) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

// Returns { entries: [{ name, data, method, compressedSize, crc, flags, time, date,
// madeBy, externalAttrs }], comment } in central-directory order.
function readZip(buf) {
  assert.ok(Buffer.isBuffer(buf), 'a Buffer');
  assert.ok(buf.length >= 22, 'at least an end-of-central-directory record');
  const eocd = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocd), 0x06054b50, 'end-of-central-directory signature in the last 22 bytes (no archive comment)');
  assert.equal(buf.readUInt16LE(eocd + 4), 0, 'disk number 0');
  assert.equal(buf.readUInt16LE(eocd + 6), 0, 'central directory on disk 0');
  const count = buf.readUInt16LE(eocd + 8);
  assert.equal(buf.readUInt16LE(eocd + 10), count, 'entries on this disk = total entries');
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  assert.equal(buf.readUInt16LE(eocd + 20), 0, 'no archive comment');
  assert.equal(cdOffset + cdSize, eocd, 'the central directory ends where the end record starts');

  const entries = [];
  let p = cdOffset;
  let nextLocal = 0;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, `central header ${i} signature`);
    const c = {
      madeBy: buf.readUInt16LE(p + 4),
      needed: buf.readUInt16LE(p + 6),
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      time: buf.readUInt16LE(p + 12),
      date: buf.readUInt16LE(p + 14),
      crc: buf.readUInt32LE(p + 16),
      compressedSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      nameLength: buf.readUInt16LE(p + 28),
      extraLength: buf.readUInt16LE(p + 30),
      commentLength: buf.readUInt16LE(p + 32),
      disk: buf.readUInt16LE(p + 34),
      internalAttrs: buf.readUInt16LE(p + 36),
      externalAttrs: buf.readUInt32LE(p + 38),
      offset: buf.readUInt32LE(p + 42),
    };
    const name = buf.subarray(p + 46, p + 46 + c.nameLength).toString('utf8');
    assert.equal(c.disk, 0, `${name}: disk 0`);
    assert.equal(c.commentLength, 0, `${name}: no file comment`);
    assert.equal(c.flags & 0x0001, 0, `${name}: not encrypted`);
    assert.equal(c.flags & 0x0008, 0, `${name}: no data descriptor`);
    assert.ok(c.method === 0 || c.method === 8, `${name}: stored or deflated`);
    assert.ok(c.needed <= 20, `${name}: needs at most version 2.0`);
    p += 46 + c.nameLength + c.extraLength + c.commentLength;

    // Local header: same fields, data right after it, entries laid out back to back.
    const l = c.offset;
    assert.equal(l, nextLocal, `${name}: local header follows the previous entry with no gap`);
    assert.equal(buf.readUInt32LE(l), 0x04034b50, `${name}: local header signature`);
    assert.equal(buf.readUInt16LE(l + 6), c.flags, `${name}: local flags = central flags`);
    assert.equal(buf.readUInt16LE(l + 8), c.method, `${name}: local method = central method`);
    assert.equal(buf.readUInt16LE(l + 10), c.time, `${name}: local time = central time`);
    assert.equal(buf.readUInt16LE(l + 12), c.date, `${name}: local date = central date`);
    assert.equal(buf.readUInt32LE(l + 14), c.crc, `${name}: local crc = central crc`);
    assert.equal(buf.readUInt32LE(l + 18), c.compressedSize, `${name}: local compressed size = central`);
    assert.equal(buf.readUInt32LE(l + 22), c.size, `${name}: local size = central`);
    const localNameLength = buf.readUInt16LE(l + 26);
    const localExtraLength = buf.readUInt16LE(l + 28);
    assert.equal(buf.subarray(l + 30, l + 30 + localNameLength).toString('utf8'), name, `${name}: local name = central name`);
    const start = l + 30 + localNameLength + localExtraLength;
    const raw = buf.subarray(start, start + c.compressedSize);
    nextLocal = start + c.compressedSize;
    assert.ok(nextLocal <= cdOffset, `${name}: data ends before the central directory`);

    const data = c.method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    if (c.method === 0) assert.equal(c.compressedSize, c.size, `${name}: stored size = size`);
    assert.equal(data.length, c.size, `${name}: uncompressed size matches`);
    assert.equal(slowCrc32(data), c.crc, `${name}: CRC-32 matches`);

    entries.push({ name, data, method: c.method, compressedSize: c.compressedSize, crc: c.crc, flags: c.flags, time: c.time, date: c.date, madeBy: c.madeBy, externalAttrs: c.externalAttrs, extraLength: c.extraLength + localExtraLength });
  }
  assert.equal(p, eocd, 'the central directory holds exactly the counted entries');
  assert.equal(nextLocal, cdOffset, 'the central directory starts right after the last entry');
  return { entries };
}

module.exports = { readZip, slowCrc32 };
