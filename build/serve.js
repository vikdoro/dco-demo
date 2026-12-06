'use strict';

// Dev server: serves the demo page from <root>/demo/ at / (flat: /index.html, /demo.js, /demo.css),
// a generated /manifest.js (the sizes, the same text the build writes), and src/sizes/<size>/
// overlaid on src/shared/, the same overlay rule the build uses when copying (size file wins
// over shared).
// It also serves the dev-only check files from <root>/dev/ at /dev/<name>; the build
// never copies that folder.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { listSizes, manifestSource } = require('./build.js');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (err) {
    return false;
  }
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (err) {
    return false;
  }
}

function isInside(base, file) {
  const relative = path.relative(base, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

// Absolute path of the file to serve for /<size>/<path>, or null.
function resolveFile(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch (err) {
    return null;
  }
  if (decoded.includes('\0') || !decoded.startsWith('/')) {
    return null;
  }

  const rest = decoded.slice(1);
  const slash = rest.indexOf('/');
  if (slash === -1) {
    return null;
  }
  const size = rest.slice(0, slash);
  if (size === '' || size === '.' || size === '..' || size.includes('\\')) {
    return null;
  }
  const sizeDir = path.join(root, 'src', 'sizes', size);
  if (!isDirectory(sizeDir)) {
    return null;
  }

  let sub = rest.slice(slash + 1);
  if (sub === '') {
    sub = 'index.html';
  }
  for (const dir of [sizeDir, path.join(root, 'src', 'shared')]) {
    const file = path.normalize(path.join(dir, sub));
    if (isInside(dir, file) && isFile(file)) {
      return file;
    }
  }
  return null;
}

// Absolute path of the file to serve for /dev/<name>, or null. Flat: no subfolders,
// no dotfiles, no way out of <root>/dev/.
function resolveDevFile(root, pathname) {
  if (!pathname.startsWith('/dev/')) {
    return null;
  }
  let name;
  try {
    name = decodeURIComponent(pathname.slice('/dev/'.length));
  } catch (err) {
    return null;
  }
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) {
    return null;
  }
  const file = path.join(root, 'dev', name);
  return isFile(file) ? file : null;
}

// Absolute path of the file to serve for /<name> from <root>/demo/, or null. / is /index.html.
// Flat: no subfolders, no dotfiles, no way out of <root>/demo/.
function resolveDemoFile(root, pathname) {
  if (!pathname.startsWith('/')) {
    return null;
  }
  let name;
  try {
    name = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  } catch (err) {
    return null;
  }
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) {
    return null;
  }
  const file = path.join(root, 'demo', name);
  return isFile(file) ? file : null;
}

function send(req, res, status, headers, body) {
  res.writeHead(status, Object.assign({ 'Cache-Control': 'no-store' }, headers));
  res.end(req.method === 'HEAD' ? undefined : body);
}

const DELAYED_TYPES = ['.svg', '.png', '.jpg', '.jpeg', '.gif'];

function createServer(options) {
  const root = options.root;
  const imageDelayMs = options.imageDelayMs === undefined ? 0 : options.imageDelayMs;
  if (!Number.isInteger(imageDelayMs) || imageDelayMs < 0) {
    throw new TypeError('createServer: imageDelayMs must be an integer of 0 or more');
  }
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(req, res, 405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method Not Allowed');
      return;
    }

    const pathname = (req.url || '/').split(/[?#]/)[0];
    if (pathname === '/manifest.js') {
      send(req, res, 200, { 'Content-Type': TYPES['.js'] }, manifestSource(listSizes(root)));
      return;
    }

    // /dev/ is the dev-file route and never a size; /dev is not redirected to it.
    const isDev = pathname === '/dev' || pathname.startsWith('/dev/');
    const sizeOnly = isDev ? null : /^\/([^/]+)$/.exec(pathname);
    if (sizeOnly) {
      let size = null;
      try {
        size = decodeURIComponent(sizeOnly[1]);
      } catch (err) {
        size = null;
      }
      if (size !== null && resolveFile(root, '/' + size + '/') !== null) {
        send(req, res, 301, { Location: '/' + sizeOnly[1] + '/' }, '');
        return;
      }
    }

    const file = isDev ? resolveDevFile(root, pathname) : resolveFile(root, pathname) || resolveDemoFile(root, pathname);
    if (file === null) {
      send(req, res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
      return;
    }
    fs.readFile(file, (err, body) => {
      if (err) {
        send(req, res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      const type = TYPES[ext] || 'application/octet-stream';
      const respond = () => send(req, res, 200, { 'Content-Type': type, 'Content-Length': body.length }, body);
      if (imageDelayMs > 0 && DELAYED_TYPES.includes(ext)) {
        setTimeout(respond, imageDelayMs);
      } else {
        respond();
      }
    });
  });
}

module.exports = { createServer, resolveFile, resolveDevFile, resolveDemoFile };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  const rawDelay = process.env.IMAGE_DELAY_MS;
  const imageDelayMs = rawDelay === undefined || rawDelay === '' ? 0 : Number(rawDelay);
  if (!Number.isInteger(imageDelayMs) || imageDelayMs < 0) {
    console.error('IMAGE_DELAY_MS must be a whole number of milliseconds');
    process.exit(1);
  }
  const server = createServer({ root: path.join(__dirname, '..'), imageDelayMs });
  server.listen(port, '127.0.0.1', () => {
    console.log('http://localhost:' + port + '/');
    if (imageDelayMs > 0) {
      console.log('delaying images by ' + imageDelayMs + ' ms');
    }
  });
}
