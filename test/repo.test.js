'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function readPackage() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
}

function isEmpty(deps) {
  return deps === undefined || Object.keys(deps).length === 0;
}

test('package.json is private and runs node --test', () => {
  const pkg = readPackage();
  assert.equal(pkg.name, 'dco-demo');
  assert.equal(pkg.private, true);
  assert.equal(pkg.scripts && pkg.scripts.test, 'node --test');
  assert.equal(pkg.type, undefined, 'no "type" field: tests are CommonJS');
  assert.equal(pkg.engines && pkg.engines.node, '>=20');
});

test('package.json has no npm dependencies', () => {
  const pkg = readPackage();
  assert.ok(isEmpty(pkg.dependencies), 'no dependencies');
  assert.ok(isEmpty(pkg.devDependencies), 'no devDependencies');
});

test('repo layout folders exist', () => {
  for (const dir of ['src/shared', 'src/sizes/300x250', 'src/sizes/728x90', 'src/sizes/300x600', 'build', 'test', 'dev', 'demo']) {
    const full = path.join(ROOT, dir);
    assert.ok(fs.existsSync(full) && fs.statSync(full).isDirectory(), `${dir}/ exists`);
  }
});

test('dist/ and node_modules/ are git-ignored', () => {
  for (const file of ['dist/300x250/index.html', 'node_modules/x']) {
    const result = spawnSync('git', ['check-ignore', '-q', file], { cwd: ROOT });
    assert.equal(result.status, 0, `${file} is ignored by git`);
  }
});

test('dev/ holds only the dev check files, the backup render script and the live check', () => {
  const names = fs.readdirSync(path.join(ROOT, 'dev')).filter((n) => !n.startsWith('.')).sort();
  assert.deepEqual(names, ['check.html', 'live-check.js', 'overflow-check.js', 'render-backup.js']); // + the backup render script: M4 feature 6; + the live check: M4 feature 10
});

test('nothing under src/ references the dev check', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  walk(path.join(ROOT, 'src'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const body = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(body, /DevCheck|overflow-check|check\.html|\/dev\//, `${path.relative(ROOT, file)} does not reference dev/`);
  }
});

test('demo/ holds only the demo page, its script and its stylesheet', () => {
  const names = fs.readdirSync(path.join(ROOT, 'demo')).filter((n) => !n.startsWith('.')).sort();
  assert.deepEqual(names, ['demo.css', 'demo.js', 'index.html']);
});
