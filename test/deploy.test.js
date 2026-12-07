'use strict';

// Milestone 4, feature 7: Wrangler config and one-command deploy.
// See docs/milestones/04-package-and-publish/07-wrangler-config-and-publish.md.
//   wrangler.jsonc     static-assets Worker: dist/, no "main", default 404 handling
//   package.json       "deploy": "node build/deploy.js" (not "publish": npm publish is npm's own command)
//   build/deploy.js    build first (budget check), then dist/.assetsignore, then npx --yes wrangler@4 deploy
//   build/build.js     sweeps stale .build-* staging entries out of outDir
// No test here ever spawns npx or wrangler: deploy.js always gets a fake build and a fake runner, and
// its source is checked for the require.main guard before it is required.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CONFIG_FILE = path.join(ROOT, 'wrangler.jsonc');
const DEPLOY_FILE = path.join(ROOT, 'build', 'deploy.js');
const BUILD_FILE = path.join(ROOT, 'build', 'build.js');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(root, rel, body) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

// ---------------------------------------------------------------------------------------------------
// wrangler.jsonc

// Removes // and /* */ comments that are outside strings, so JSON.parse can read a JSONC file.
function stripJsonComments(text) {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[i + 1] || '';
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
    } else if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function readConfig() {
  assert.ok(fs.existsSync(CONFIG_FILE), 'wrangler.jsonc exists at the repo root');
  return JSON.parse(stripJsonComments(fs.readFileSync(CONFIG_FILE, 'utf8')));
}

test('stripJsonComments (test helper) keeps // inside strings', () => {
  assert.deepEqual(JSON.parse(stripJsonComments('// c\n{ "a": "http://x" /* b */ } // d')), { a: 'http://x' });
});

test('wrangler.jsonc: a static-assets Worker named dco-demo, serving ./dist, with no Worker script', () => {
  const config = readConfig();
  assert.deepEqual(Object.keys(config).sort(), ['assets', 'compatibility_date', 'name'], 'only name, compatibility_date and assets');
  assert.equal(config.name, 'dco-demo');
  assert.equal(config.main, undefined, 'no "main": there is no Worker script');
  assert.deepEqual(config.assets, { directory: './dist' });
});

test('wrangler.jsonc: not_found_handling is left unset, so a missing file is a real 404', () => {
  const config = readConfig();
  assert.equal(config.assets.not_found_handling, undefined);
  assert.notEqual(config.not_found_handling, 'single-page-application');
});

test('wrangler.jsonc: compatibility_date is a real date, not in the future and not before 2025', () => {
  const { compatibility_date: date } = readConfig();
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  const parsed = new Date(date + 'T00:00:00Z');
  assert.ok(!Number.isNaN(parsed.getTime()), date + ' parses');
  assert.equal(parsed.toISOString().slice(0, 10), date, date + ' is a real calendar date');
  assert.ok(date >= '2025-01-01', date + ' is not before 2025');
  assert.ok(date <= new Date().toISOString().slice(0, 10), date + ' is not in the future');
});

// ---------------------------------------------------------------------------------------------------
// package.json and .gitignore

function readPackage() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
}

test('package.json: npm run deploy runs build/deploy.js; the other scripts are unchanged', () => {
  const { scripts } = readPackage();
  assert.deepEqual(scripts, {
    test: 'node --test',
    dev: 'node build/serve.js',
    build: 'node build/build.js',
    backup: 'node dev/render-backup.js',
    deploy: 'node build/deploy.js',
    preflight: 'node build/build.js && node build/preflight.js',
    'live-check': 'node dev/live-check.js',
  });
});

test('package.json: no publish-style or predeploy script, and Wrangler is not a dependency', () => {
  const pkg = readPackage();
  for (const name of ['publish', 'prepublish', 'prepublishOnly', 'postpublish', 'predeploy', 'postdeploy']) {
    assert.equal(pkg.scripts[name], undefined, 'no "' + name + '" script');
  }
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.ok(pkg[key] === undefined || Object.keys(pkg[key]).length === 0, 'no ' + key);
  }
  assert.equal(pkg.private, true, 'still private, so npm publish refuses');
});

test('.gitignore covers Wrangler\'s cache folder and the generated dist/.assetsignore', () => {
  for (const file of ['.wrangler/cache/x', 'dist/.assetsignore']) {
    const result = spawnSync('git', ['check-ignore', '-q', file], { cwd: ROOT });
    assert.equal(result.status, 0, file + ' is ignored by git');
  }
});

// ---------------------------------------------------------------------------------------------------
// build/deploy.js

// Requires deploy.js only after checking it cannot run itself on require (that would be a real deploy).
function loadDeploy() {
  assert.ok(fs.existsSync(DEPLOY_FILE), 'build/deploy.js exists');
  const source = fs.readFileSync(DEPLOY_FILE, 'utf8');
  assert.match(source, /require\.main\s*===\s*module/, 'the CLI body is guarded by require.main === module');
  return require(DEPLOY_FILE);
}

// A fake of build.js main(): same call shape ({ root, outDir, log, error } -> exit code). It writes the
// outDir like a real build would (unless told not to) and records the call.
// `code` defaults to 0 only when it is not given at all: an explicit { code: undefined } returns undefined
// (a destructuring default would turn it into 0).
function fakeBuild(calls, opts = {}) {
  const { writes = true, throws = null } = opts;
  const code = 'code' in opts ? opts.code : 0;
  return (options) => {
    calls.push({ step: 'build', options });
    if (throws) throw throws;
    if (writes) {
      write(options.outDir, 'index.html', '<!doctype html>');
      write(options.outDir, 'zips/300x250.zip', 'zip');
    }
    return code;
  };
}

// A spawnSync-shaped result, as child_process.spawnSync returns with stdio: 'inherit'.
function spawnResult(fields) {
  return { pid: 4242, output: [null, null, null], stdout: null, stderr: null, status: 0, signal: null, ...fields };
}

// A fake runner shaped like child_process.spawnSync. It records the call and whether dist/.assetsignore
// was already there when Wrangler would have started.
function fakeRun(calls, root, fields = {}) {
  return (command, args, options) => {
    const ignoreFile = path.join(root, 'dist', '.assetsignore');
    calls.push({
      step: 'run',
      command,
      args,
      options,
      assetsIgnore: fs.existsSync(ignoreFile) ? fs.readFileSync(ignoreFile, 'utf8') : null,
    });
    return spawnResult(fields);
  };
}

function runDeploy({ argv = [], build, runFields, root = tmpDir('dco-deploy-') } = {}) {
  const calls = [];
  const out = [];
  const err = [];
  const code = loadDeploy().main({
    argv,
    root,
    build: build ? build(calls) : fakeBuild(calls),
    run: fakeRun(calls, root, runFields),
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  });
  return { code, calls, out, err, root };
}

test('deploy.js exports WRANGLER (pinned major), ASSETS_IGNORE and wranglerArgs', () => {
  const mod = loadDeploy();
  assert.equal(mod.WRANGLER, 'wrangler@4');
  assert.equal(mod.ASSETS_IGNORE, '.*\n');
  assert.equal(typeof mod.main, 'function');
  assert.deepEqual(mod.wranglerArgs(false), ['--yes', 'wrangler@4', 'deploy']);
  assert.deepEqual(mod.wranglerArgs(true), ['--yes', 'wrangler@4', 'deploy', '--dry-run']);
  const a = mod.wranglerArgs(false);
  a.push('mutated');
  assert.deepEqual(mod.wranglerArgs(false), ['--yes', 'wrangler@4', 'deploy'], 'a fresh array each call');
});

test('deploy: builds into <root>/dist first, writes dist/.assetsignore, then runs npx --yes wrangler@4 deploy once', () => {
  const run = runDeploy();
  assert.equal(run.code, 0, run.err.join('\n'));
  assert.deepEqual(run.calls.map((c) => c.step), ['build', 'run'], 'build, then Wrangler');

  const build = run.calls[0].options;
  assert.equal(build.root, run.root);
  assert.equal(path.resolve(build.outDir), path.join(run.root, 'dist'));
  assert.equal(typeof build.log, 'function', 'build gets the log function');
  assert.equal(typeof build.error, 'function', 'build gets the error function');

  const wrangler = run.calls[1];
  assert.equal(wrangler.command, 'npx');
  assert.deepEqual(wrangler.args, ['--yes', 'wrangler@4', 'deploy']);
  assert.equal(wrangler.options.cwd, run.root, 'Wrangler runs where wrangler.jsonc is');
  assert.equal(wrangler.options.stdio, 'inherit', 'Wrangler talks to the terminal directly (login prompts, URL)');
  assert.equal(wrangler.assetsIgnore, '.*\n', 'dist/.assetsignore holds ".*" before Wrangler starts');
  assert.equal(fs.readFileSync(path.join(run.root, 'dist', '.assetsignore'), 'utf8'), '.*\n');
  assert.ok(run.out.some((line) => line.includes('wrangler@4 deploy')), run.out.join('\n'));
  assert.deepEqual(run.err, []);
});

test('deploy: an existing dist/.assetsignore is replaced with exactly ".*\\n"', () => {
  const root = tmpDir('dco-deploy-');
  write(root, 'dist/.assetsignore', 'stale\n');
  const run = runDeploy({ root });
  assert.equal(run.code, 0);
  assert.equal(run.calls[1].assetsIgnore, '.*\n');
});

test('deploy --dry-run: passes --dry-run to Wrangler and says nothing is uploaded', () => {
  const run = runDeploy({ argv: ['--dry-run'] });
  assert.equal(run.code, 0, run.err.join('\n'));
  assert.deepEqual(run.calls.map((c) => c.step), ['build', 'run'], 'a dry run still builds first');
  assert.deepEqual(run.calls[1].args, ['--yes', 'wrangler@4', 'deploy', '--dry-run']);
  assert.ok(run.out.some((line) => /dry run/i.test(line) && /nothing is uploaded/i.test(line)), run.out.join('\n'));
});

test('deploy: --dry-run given twice is still one dry run', () => {
  const run = runDeploy({ argv: ['--dry-run', '--dry-run'] });
  assert.equal(run.code, 0);
  assert.deepEqual(run.calls[1].args, ['--yes', 'wrangler@4', 'deploy', '--dry-run']);
});

test('deploy: an unknown option runs nothing and returns 1', () => {
  for (const arg of ['--prod', 'deploy', '--dry-run=false', '']) {
    const run = runDeploy({ argv: ['--dry-run', arg] });
    assert.equal(run.code, 1, JSON.stringify(arg));
    assert.deepEqual(run.calls, [], JSON.stringify(arg) + ': neither build nor Wrangler ran');
    assert.deepEqual(run.err, ['Unknown option "' + arg + '": the only option is --dry-run.']);
    assert.equal(fs.existsSync(path.join(run.root, 'dist')), false);
  }
});

test('deploy: a failing build (over budget) stops before Wrangler, writes no .assetsignore, returns 1', () => {
  const run = runDeploy({ build: (calls) => fakeBuild(calls, { code: 1 }) });
  assert.equal(run.code, 1);
  assert.deepEqual(run.calls.map((c) => c.step), ['build'], 'Wrangler never ran');
  assert.equal(fs.existsSync(path.join(run.root, 'dist', '.assetsignore')), false);
  assert.deepEqual(run.err, ['Build failed: nothing deployed.']);
});

test('deploy: the build\'s own exit code is passed through; a non-integer one becomes 1', () => {
  assert.equal(runDeploy({ build: (calls) => fakeBuild(calls, { code: 3 }) }).code, 3);
  for (const code of [undefined, null, '0', 256, -1, 1.5]) {
    const run = runDeploy({ build: (calls) => fakeBuild(calls, { code }) });
    assert.equal(run.code, 1, String(code));
    assert.deepEqual(run.calls.map((c) => c.step), ['build'], String(code) + ': Wrangler never ran');
  }
});

test('deploy: a build that throws prints its message lines, stops before Wrangler, returns 1', () => {
  const run = runDeploy({ build: (calls) => fakeBuild(calls, { throws: new Error('first line\nsecond line') }) });
  assert.equal(run.code, 1);
  assert.deepEqual(run.calls.map((c) => c.step), ['build']);
  assert.deepEqual(run.err, ['first line', 'second line', 'Build failed: nothing deployed.']);
});

test('deploy: a "successful" build that left no dist/ folder does not run Wrangler', () => {
  const run = runDeploy({ build: (calls) => fakeBuild(calls, { writes: false }) });
  assert.equal(run.code, 1);
  assert.deepEqual(run.calls.map((c) => c.step), ['build']);
  assert.deepEqual(run.err, ['Build wrote no dist/ folder: nothing deployed.']);
});

test('deploy: Wrangler\'s exit code is passed through', () => {
  for (const status of [1, 7]) {
    const run = runDeploy({ runFields: { status } });
    assert.equal(run.code, status);
    assert.deepEqual(run.err, ['wrangler deploy failed (exit ' + status + ').']);
  }
});

test('deploy: npx that cannot start (ENOENT) returns 1 with a clear message', () => {
  const error = Object.assign(new Error('spawnSync npx ENOENT'), { code: 'ENOENT', errno: -2, syscall: 'spawnSync npx', path: 'npx' });
  const run = runDeploy({ runFields: { error, status: null, pid: 0, output: null } });
  assert.equal(run.code, 1);
  assert.deepEqual(run.err, ['Could not run npx: spawnSync npx ENOENT']);
});

test('deploy: Wrangler stopped by a signal returns 1 and names the signal', () => {
  const run = runDeploy({ runFields: { status: null, signal: 'SIGINT' } });
  assert.equal(run.code, 1);
  assert.deepEqual(run.err, ['wrangler deploy was stopped by SIGINT.']);
});

test('deploy: the default build is build.js main and the default runner is spawnSync (source check, nothing run)', () => {
  const source = fs.readFileSync(DEPLOY_FILE, 'utf8');
  assert.match(source, /require\(['"]\.\/build(\.js)?['"]\)/, 'uses build/build.js');
  assert.match(source, /spawnSync/, 'uses child_process.spawnSync');
  assert.match(source, /process\.argv\.slice\(2\)/, 'the CLI passes its arguments');
  assert.doesNotMatch(source, /shell\s*:\s*true/, 'no shell');
  assert.doesNotMatch(source, /require\(['"](?!node:)[^'"./][^'"]*['"]\)/, 'Node built-ins only (node: prefix)');
});

// ---------------------------------------------------------------------------------------------------
// build(): stale .build-* staging entries are swept

function buildMod() {
  return require(BUILD_FILE);
}

// A tiny repo-shaped root: one shared file, sizes a and b, no demo/ and no backup/.
function tinyRoot() {
  const root = tmpDir('dco-deploy-root-');
  write(root, 'src/shared/main.js', 'shared');
  write(root, 'src/sizes/a/index.html', 'a');
  write(root, 'src/sizes/b/index.html', 'b');
  return root;
}

function plantStale(outDir) {
  write(outDir, '.build-OLD123/a/index.html', 'half-written');
  write(outDir, '.build-OLD123/zips/a.zip', 'half-written');
  write(outDir, '.build-file', 'a stray file');
  write(outDir, '.keep', 'not the build\'s');
  write(outDir, 'unrelated.txt', 'not the build\'s');
  const planted = ['.build-OLD123', '.build-file'];
  try {
    fs.symlinkSync(os.tmpdir(), path.join(outDir, '.build-link'));
    planted.push('.build-link');
  } catch (err) {
    // symlinks not available here; the folder and file cases still run
  }
  return planted;
}

test('build: a successful build removes stale .build-* folders, files and symlinks from outDir, and nothing else', () => {
  const root = tinyRoot();
  const outDir = tmpDir('dco-deploy-out-');
  plantStale(outDir);
  buildMod().build({ root, outDir });
  assert.deepEqual(fs.readdirSync(outDir).filter((n) => n.startsWith('.build-')), [], 'no .build-* left');
  assert.equal(fs.readFileSync(path.join(outDir, '.keep'), 'utf8'), 'not the build\'s', 'other dot-names untouched');
  assert.equal(fs.readFileSync(path.join(outDir, 'unrelated.txt'), 'utf8'), 'not the build\'s');
  assert.ok(fs.existsSync(os.tmpdir()), 'a .build-* symlink is removed, its target is not');
  assert.ok(fs.existsSync(path.join(outDir, 'a', 'index.html')) && fs.existsSync(path.join(outDir, 'zips', 'b.zip')), 'the build itself completed');
});

test('build: a failed build also removes stale .build-* entries, and leaves everything else as it was', () => {
  const root = tinyRoot();
  fs.rmSync(path.join(root, 'src', 'sizes', 'b', 'index.html'));
  write(root, 'src/sizes/b/size.css', 'no index');
  const outDir = tmpDir('dco-deploy-out-');
  plantStale(outDir);
  assert.throws(() => buildMod().build({ root, outDir }), /"b"/);
  assert.deepEqual(fs.readdirSync(outDir).sort(), ['.keep', 'unrelated.txt']);
});

// ---------------------------------------------------------------------------------------------------
// 404s: nothing in the built site changes Wrangler's default 404 handling or routing

test('real build: no 404.html, _redirects, _headers, _worker.js or _routes.json anywhere in dist/', () => {
  const outDir = tmpDir('dco-deploy-real-');
  buildMod().build({ root: ROOT, outDir });
  const found = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      if (['404.html', '_redirects', '_headers', '_worker.js', '_routes.json'].includes(entry.name.toLowerCase())) {
        found.push(path.relative(outDir, full));
      }
    }
  })(outDir);
  assert.deepEqual(found, []);
  assert.ok(fs.existsSync(path.join(outDir, 'index.html')), 'the real build wrote the site');
});
