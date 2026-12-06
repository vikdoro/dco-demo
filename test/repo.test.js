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
  for (const dir of ['src/shared', 'src/sizes/300x250', 'src/sizes/728x90', 'src/sizes/300x600', 'build', 'test']) {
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
