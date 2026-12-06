'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');
const SERVE_FILE = path.join(ROOT, 'build', 'serve.js');

function load() {
  return require(SERVE_FILE);
}

// A throwaway repo-shaped root: src/sizes/{a,b}, src/shared, and files outside src/.
function fixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-serve-'));
  const write = (rel, body) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('package.json', '{}');
  write('secret.txt', 'secret');
  write('src/sizes/a/index.html', 'a index');
  write('src/sizes/a/size.css', 'a size');
  write('src/sizes/a/same.js', 'size wins');
  write('src/sizes/b/index.html', 'b index');
  write('src/shared/same.js', 'shared loses');
  write('src/shared/feed.js', 'feed');
  write('src/shared/images/scene.svg', '<svg/>');
  fs.mkdirSync(path.join(root, 'src', 'shared', 'empty'), { recursive: true });
  return root;
}

function rel(root, file) {
  return file === null ? null : path.relative(root, file).split(path.sep).join('/');
}

// Raw HTTP request, so paths like /a/../x are sent as-is (fetch would normalise them).
function request(port, method, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: rawPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withServer(root, fn) {
  const server = load().createServer({ root });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('package.json has a dev script that runs the dev server', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.dev, 'node build/serve.js');
  assert.equal(pkg.scripts.test, 'node --test');
});

test('serve.js exports createServer and resolveFile and does not listen when required', () => {
  const mod = load();
  assert.equal(typeof mod.createServer, 'function');
  assert.equal(typeof mod.resolveFile, 'function');
  const server = mod.createServer({ root: ROOT });
  assert.ok(server instanceof http.Server);
  assert.equal(server.listening, false);
});

test('resolveFile: size files win over shared, shared fills the rest', () => {
  const root = fixtureRoot();
  const { resolveFile } = load();
  assert.equal(rel(root, resolveFile(root, '/a/')), 'src/sizes/a/index.html');
  assert.equal(rel(root, resolveFile(root, '/a/index.html')), 'src/sizes/a/index.html');
  assert.equal(rel(root, resolveFile(root, '/a/size.css')), 'src/sizes/a/size.css');
  assert.equal(rel(root, resolveFile(root, '/a/same.js')), 'src/sizes/a/same.js');
  assert.equal(rel(root, resolveFile(root, '/a/feed.js')), 'src/shared/feed.js');
  assert.equal(rel(root, resolveFile(root, '/a/images/scene.svg')), 'src/shared/images/scene.svg');
  assert.equal(rel(root, resolveFile(root, '/b/same.js')), 'src/shared/same.js');
  assert.equal(rel(root, resolveFile(root, '/b/')), 'src/sizes/b/index.html');
});

test('resolveFile returns absolute paths', () => {
  const root = fixtureRoot();
  const file = load().resolveFile(root, '/a/feed.js');
  assert.ok(path.isAbsolute(file));
  assert.equal(fs.readFileSync(file, 'utf8'), 'feed');
});

test('resolveFile: unknown sizes, missing files and directories give null', () => {
  const root = fixtureRoot();
  const { resolveFile } = load();
  for (const p of ['/', '/c/', '/c/feed.js', '/a/missing.js', '/a/images/', '/a/images', '/a/empty', '/a/empty/', '/feed.js', '/shared/feed.js']) {
    assert.equal(resolveFile(root, p), null, `${p} -> null`);
  }
});

test('resolveFile: paths escaping the size and shared folders give null', () => {
  const root = fixtureRoot();
  const { resolveFile } = load();
  const escapes = [
    '/a/../../package.json',
    '/a/../../../package.json',
    '/../package.json',
    '/a/..%2F..%2Fpackage.json',
    '/a/%2e%2e/%2e%2e/package.json',
    '/a/%2E%2E%2F%2E%2E%2Fsecret.txt',
    '/../../secret.txt',
    '/..%2F..%2Fsecret.txt/',
    '/a/../b/index.html',
    '/a/images/../../../secret.txt',
    '/a/feed.js%00.svg',
    '/a/%E0%A4%A',
  ];
  for (const p of escapes) {
    assert.equal(resolveFile(root, p), null, `${p} -> null`);
  }
});

test('server: / lists the sizes', async () => {
  await withServer(ROOT, async (port) => {
    const res = await request(port, 'GET', '/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/html/);
    assert.match(res.body.toString(), /href="\/300x250\/"/);
  });
});

test('server: a size without a trailing slash redirects to the folder', async () => {
  await withServer(ROOT, async (port) => {
    const res = await request(port, 'GET', '/300x250');
    assert.equal(res.status, 301);
    assert.equal(res.headers.location, '/300x250/');
  });
});

test('server: serves the 300x250 source with shared files beside it', async () => {
  await withServer(ROOT, async (port) => {
    const cases = [
      ['/300x250/', 'src/sizes/300x250/index.html', /^text\/html; charset=utf-8$/],
      ['/300x250/index.html', 'src/sizes/300x250/index.html', /^text\/html; charset=utf-8$/],
      ['/300x250/size.css', 'src/sizes/300x250/size.css', /^text\/css; charset=utf-8$/],
      ['/300x250/banner.css', 'src/shared/banner.css', /^text\/css; charset=utf-8$/],
      ['/300x250/feed.js', 'src/shared/feed.js', /^text\/javascript; charset=utf-8$/],
      ['/300x250/main.js', 'src/shared/main.js', /^text\/javascript; charset=utf-8$/],
      ['/300x250/images/rome.svg', 'src/shared/images/rome.svg', /^image\/svg\+xml$/],
    ];
    for (const [url, file, type] of cases) {
      const res = await request(port, 'GET', url);
      assert.equal(res.status, 200, `${url} -> 200`);
      assert.match(res.headers['content-type'], type, `${url} content type`);
      assert.equal(res.headers['cache-control'], 'no-store', `${url} no-store`);
      assert.deepEqual(res.body, fs.readFileSync(path.join(ROOT, file)), `${url} serves ${file}`);
    }
  });
});

test('server: 404 for unknown paths, other repo files and traversal', async () => {
  await withServer(ROOT, async (port) => {
    for (const url of [
      '/nope/',
      '/300x250/missing.js',
      '/300x250/images/',
      '/package.json',
      '/300x250/../../package.json',
      '/300x250/..%2F..%2Fpackage.json',
      '/300x250/%2e%2e/%2e%2e/test/repo.test.js',
      '/src/shared/feed.js',
    ]) {
      const res = await request(port, 'GET', url);
      assert.equal(res.status, 404, `${url} -> 404`);
    }
  });
});

test('server: HEAD has headers and no body; other methods get 405', async () => {
  await withServer(ROOT, async (port) => {
    const head = await request(port, 'HEAD', '/300x250/feed.js');
    assert.equal(head.status, 200);
    assert.match(head.headers['content-type'], /^text\/javascript/);
    assert.equal(head.body.length, 0);
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await request(port, method, '/300x250/feed.js');
      assert.equal(res.status, 405, `${method} -> 405`);
    }
  });
});
