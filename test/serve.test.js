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
      ['/300x250/row.js', 'src/shared/row.js', /^text\/javascript; charset=utf-8$/],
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

test('server: a ?row= query on the size page still serves its index.html', async () => {
  await withServer(ROOT, async (port) => {
    const index = fs.readFileSync(path.join(ROOT, 'src', 'sizes', '300x250', 'index.html'));
    for (const url of ['/300x250/?row=de', '/300x250/?row=hu', '/300x250/?row=xx&foo=1', '/300x250/index.html?row=de']) {
      const res = await request(port, 'GET', url);
      assert.equal(res.status, 200, `${url} -> 200`);
      assert.deepEqual(res.body, index, `${url} serves index.html`);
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

// Times one request in ms.
async function timed(port, method, rawPath) {
  const start = process.hrtime.bigint();
  const res = await request(port, method, rawPath);
  return { res, ms: Number(process.hrtime.bigint() - start) / 1e6 };
}

async function withDelayServer(root, imageDelayMs, fn) {
  const server = load().createServer({ root, imageDelayMs });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await fn(server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('createServer: imageDelayMs must be a whole number of ms if given', () => {
  const root = fixtureRoot();
  for (const bad of [-1, 1.5, NaN, Infinity, '300', null, {}]) {
    assert.throws(
      () => load().createServer({ root, imageDelayMs: bad }),
      (err) => err instanceof TypeError && /imageDelayMs/.test(err.message),
      `imageDelayMs ${String(bad)} is rejected`,
    );
  }
  for (const ok of [undefined, 0, 300]) {
    const server = load().createServer({ root, imageDelayMs: ok });
    assert.equal(typeof server.listen, 'function');
  }
});

test('server: images are not delayed by default', async () => {
  const root = fixtureRoot();
  await withServer(root, async (port) => {
    const { res, ms } = await timed(port, 'GET', '/a/images/scene.svg');
    assert.equal(res.status, 200);
    assert.ok(ms < 150, `took ${ms} ms`);
  });
});

test('server: imageDelayMs delays successful image responses only, bytes unchanged', async () => {
  const root = fixtureRoot();
  await withDelayServer(root, 300, async (port) => {
    const get = await timed(port, 'GET', '/a/images/scene.svg');
    assert.equal(get.res.status, 200);
    assert.match(get.res.headers['content-type'], /^image\/svg\+xml$/);
    assert.equal(get.res.headers['cache-control'], 'no-store');
    assert.equal(get.res.body.toString(), '<svg/>');
    assert.ok(get.ms >= 280, `image GET took ${get.ms} ms`);

    const head = await timed(port, 'HEAD', '/a/images/scene.svg');
    assert.equal(head.res.status, 200);
    assert.equal(head.res.body.length, 0);
    assert.ok(head.ms >= 280, `image HEAD took ${head.ms} ms`);

    for (const [url, status] of [
      ['/a/', 200],
      ['/a/feed.js', 200],
      ['/a/size.css', 200],
      ['/a/images/missing.svg', 404],
      ['/a', 301],
      ['/', 200],
    ]) {
      const { res, ms } = await timed(port, 'GET', url);
      assert.equal(res.status, status, `${url} -> ${status}`);
      assert.ok(ms < 150, `${url} took ${ms} ms`);
    }
  });
});

test('CLI: a bad IMAGE_DELAY_MS exits 1 with a message', () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [SERVE_FILE], {
    env: { ...process.env, IMAGE_DELAY_MS: 'abc', PORT: '0' },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /IMAGE_DELAY_MS must be a whole number of milliseconds/);
});

// --- the 728x90 and 300x600 sizes (features 6 and 7): served like 300x250, with no server change ---

for (const size of ['728x90', '300x600']) {
  test(`server: / lists every size, ${size} included`, async () => {
    await withServer(ROOT, async (port) => {
      const body = (await request(port, 'GET', '/')).body.toString();
      assert.match(body, /href="\/300x250\/"/);
      assert.match(body, new RegExp(`href="/${size}/"`));
    });
  });

  test(`server: /${size} redirects to /${size}/`, async () => {
    await withServer(ROOT, async (port) => {
      const res = await request(port, 'GET', '/' + size);
      assert.equal(res.status, 301);
      assert.equal(res.headers.location, `/${size}/`);
    });
  });

  test(`server: serves the ${size} source with the same shared files beside it`, async () => {
    await withServer(ROOT, async (port) => {
      const cases = [
        [`/${size}/`, `src/sizes/${size}/index.html`, /^text\/html; charset=utf-8$/],
        [`/${size}/?row=de`, `src/sizes/${size}/index.html`, /^text\/html; charset=utf-8$/],
        [`/${size}/size.css`, `src/sizes/${size}/size.css`, /^text\/css; charset=utf-8$/],
        [`/${size}/banner.css`, 'src/shared/banner.css', /^text\/css; charset=utf-8$/],
        [`/${size}/fit.js`, 'src/shared/fit.js', /^text\/javascript; charset=utf-8$/],
        [`/${size}/main.js`, 'src/shared/main.js', /^text\/javascript; charset=utf-8$/],
        [`/${size}/images/lisbon.svg`, 'src/shared/images/lisbon.svg', /^image\/svg\+xml$/],
      ];
      for (const [url, file, type] of cases) {
        const res = await request(port, 'GET', url);
        assert.equal(res.status, 200, `${url} -> 200`);
        assert.match(res.headers['content-type'], type, `${url} content type`);
        assert.deepEqual(res.body, fs.readFileSync(path.join(ROOT, file)), `${url} serves ${file}`);
      }
      for (const url of [`/${size}/../300x250/size.css`, `/${size}/missing.js`]) {
        assert.equal((await request(port, 'GET', url)).status, 404, `${url} -> 404`);
      }
    });
  });
}

// --- the dev-only check files (feature 8): /dev/<name> serves <root>/dev/<name>, flat, dev server only ---

function devFixtureRoot() {
  const root = fixtureRoot();
  const write = (rel, body) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  write('dev/check.html', 'check page');
  write('dev/overflow-check.js', 'check script');
  write('dev/.hidden.js', 'hidden');
  write('dev/sub/x.js', 'nested');
  fs.mkdirSync(path.join(root, 'dev', 'empty.js'), { recursive: true });
  return root;
}

test('serve.js exports resolveDevFile', () => {
  assert.equal(typeof load().resolveDevFile, 'function');
});

test('resolveDevFile: /dev/<name> is the file directly in <root>/dev/', () => {
  const root = devFixtureRoot();
  const { resolveDevFile } = load();
  assert.equal(rel(root, resolveDevFile(root, '/dev/check.html')), 'dev/check.html');
  assert.equal(rel(root, resolveDevFile(root, '/dev/overflow-check.js')), 'dev/overflow-check.js');
  assert.ok(path.isAbsolute(resolveDevFile(root, '/dev/check.html')));
});

test('resolveDevFile: anything else, nested, hidden, missing or escaping, gives null', () => {
  const root = devFixtureRoot();
  const { resolveDevFile } = load();
  for (const p of [
    '/', '/dev', '/dev/', '/devx/check.html', '/a/check.html', '/check.html',
    '/dev/missing.js', '/dev/sub/x.js', '/dev/sub/', '/dev/sub', '/dev/empty.js', '/dev/.hidden.js',
    '/dev/..', '/dev/.', '/dev/../package.json', '/dev/../secret.txt', '/dev/..%2Fpackage.json',
    '/dev/%2e%2e/package.json', '/dev/%2e%2e%2fsecret.txt', '/dev/sub%2Fx.js', '/dev/..%5Csecret.txt',
    '/dev/check.html%00', '/dev/check.html%00.js', '/dev/%E0%A4%A', '/dev/check.html/',
  ]) {
    assert.equal(resolveDevFile(root, p), null, `${p} -> null`);
  }
});

test('resolveDevFile: a root with no dev/ folder gives null', () => {
  const root = fixtureRoot();
  assert.equal(load().resolveDevFile(root, '/dev/check.html'), null);
});

test('resolveFile: the banner routes never reach dev/', () => {
  const root = devFixtureRoot();
  const { resolveFile } = load();
  for (const p of ['/dev/check.html', '/a/check.html', '/a/../dev/check.html', '/a/..%2Fdev%2Fcheck.html', '/a/overflow-check.js']) {
    assert.equal(resolveFile(root, p), null, `${p} -> null`);
  }
});

test('server: serves the dev check page and script from dev/', async () => {
  await withServer(ROOT, async (port) => {
    for (const [url, file, type] of [
      ['/dev/check.html', 'dev/check.html', /^text\/html; charset=utf-8$/],
      ['/dev/check.html?x=1', 'dev/check.html', /^text\/html; charset=utf-8$/],
      ['/dev/overflow-check.js', 'dev/overflow-check.js', /^text\/javascript; charset=utf-8$/],
    ]) {
      const res = await request(port, 'GET', url);
      assert.equal(res.status, 200, `${url} -> 200`);
      assert.match(res.headers['content-type'], type, `${url} content type`);
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.deepEqual(res.body, fs.readFileSync(path.join(ROOT, file)), `${url} serves ${file}`);
    }
    const head = await request(port, 'HEAD', '/dev/overflow-check.js');
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.equal((await request(port, 'POST', '/dev/check.html')).status, 405);
  });
});

test('server: 404 for /dev, /dev/, missing dev files, traversal out of dev/ and dev files under a size', async () => {
  await withServer(ROOT, async (port) => {
    for (const url of [
      '/dev',
      '/dev/',
      '/dev/missing.js',
      '/dev/../package.json',
      '/dev/..%2Fpackage.json',
      '/dev/%2e%2e/build/serve.js',
      '/dev/../src/shared/feed.js',
      '/dev/..%2Fsrc%2Fshared%2Ffeed.js',
      '/300x250/overflow-check.js',
      '/300x250/check.html',
      '/300x250/../dev/check.html',
      '/300x250/dev/check.html',
    ]) {
      assert.equal((await request(port, 'GET', url)).status, 404, `${url} -> 404`);
    }
  });
});

test('server: /dev/ is the dev route even if a size folder is called dev', async () => {
  const root = devFixtureRoot();
  fs.mkdirSync(path.join(root, 'src', 'sizes', 'dev'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'sizes', 'dev', 'index.html'), 'dev size');
  await withServer(root, async (port) => {
    const page = await request(port, 'GET', '/dev/check.html');
    assert.equal(page.status, 200);
    assert.equal(page.body.toString(), 'check page');
    for (const url of ['/dev', '/dev/', '/dev/index.html']) {
      assert.equal((await request(port, 'GET', url)).status, 404, `${url} -> 404, no size redirect`);
    }
  });
});

test('server: / links to the combination check page', async () => {
  await withServer(ROOT, async (port) => {
    const body = (await request(port, 'GET', '/')).body.toString();
    assert.match(body, /<a href="\/dev\/check\.html">Combination check<\/a>/);
  });
});
