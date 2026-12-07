'use strict';

// Static backup images: the naming, the PNG header reader and the size check, shared by the build
// (build/build.js checks and copies <root>/backup/<size>.png) and the render script
// (dev/render-backup.js checks each image before writing it). Pure: nothing here touches the disk.
// A KB is 1000 bytes, as everywhere in milestone 4.

const BACKUP_LIMIT_BYTES = 40000; // the one place the limit is written
const BACKUP_DIR = 'backup'; // <root>/backup/ (source) and <outDir>/backup/ (published)

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// { width, height } for a size name like 728x90, else null. Never throws.
function sizeDimensions(size) {
  if (typeof size !== 'string' || !/^[1-9]\d*x[1-9]\d*$/.test(size)) {
    return null;
  }
  const parts = size.split('x');
  return { width: Number(parts[0]), height: Number(parts[1]) };
}

// 'backup/<size>.png': a relative POSIX path. Throws an Error naming the size when it is not <width>x<height>.
function backupPath(size) {
  if (sizeDimensions(size) === null) {
    throw new Error('Not a <width>x<height> size name: ' + String(size));
  }
  return BACKUP_DIR + '/' + size + '.png';
}

// { width, height } from the IHDR chunk of PNG bytes, else null. Only the first 24 bytes are read.
function pngDimensions(data) {
  if (!(data instanceof Uint8Array) || data.length < 24) {
    return null;
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (data[i] !== PNG_SIGNATURE[i]) {
      return null;
    }
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const type = String.fromCharCode(data[12], data[13], data[14], data[15]);
  if (view.getUint32(8) !== 13 || type !== 'IHDR') {
    return null;
  }
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

// The problems of the image bytes for a size, one line each; [] means the image is fine. In order: not a PNG,
// or wrong dimensions, then over the limit. A bad size throws (backupPath); data that is not bytes or a limit
// that is not a whole number from 1 up is a TypeError.
function backupProblems(size, data, limit = BACKUP_LIMIT_BYTES) {
  const file = backupPath(size);
  if (!(data instanceof Uint8Array)) {
    throw new TypeError('The image data must be bytes, got ' + typeof data);
  }
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('The image limit must be a whole number of bytes above 0, got ' + String(limit));
  }
  const problems = [];
  const found = pngDimensions(data);
  const wanted = sizeDimensions(size);
  if (found === null) {
    problems.push(file + ' is not a PNG file');
  } else if (found.width !== wanted.width || found.height !== wanted.height) {
    problems.push(file + ' is ' + found.width + 'x' + found.height + ', not ' + size);
  }
  if (data.length > limit) {
    const over = data.length - limit;
    problems.push(file + ' is ' + data.length + ' bytes, ' + over + (over === 1 ? ' byte' : ' bytes') +
      ' over the ' + limit + '-byte limit');
  }
  return problems;
}

module.exports = { BACKUP_LIMIT_BYTES, BACKUP_DIR, sizeDimensions, backupPath, pngDimensions, backupProblems };
