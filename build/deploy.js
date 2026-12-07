'use strict';

// Deploy: builds the site (with its weight-budget check, build/build.js main) and, only if that passes,
// uploads dist/ to Cloudflare with `npx --yes wrangler@4 deploy` (config: wrangler.jsonc). Wrangler is run
// with npx, not installed: package.json has no dependencies. `--dry-run` is passed through to Wrangler:
// it checks the config and reads dist/, needs no login and uploads nothing. No other option is accepted.
// Before Wrangler starts, dist/.assetsignore is written with the single line `.*`, so no dot-name
// (.DS_Store, .build-*, editor files) at any depth is uploaded. The build itself never writes that file.
// Wrangler's own messages and exit code are passed through (not logged in, upload failed). Unix only:
// npx is spawned directly, without a shell.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { main: buildMain } = require('./build.js');

const WRANGLER = 'wrangler@4';
// The exact content of dist/.assetsignore.
const ASSETS_IGNORE = '.*\n';

// The arguments for npx: a new array on every call.
function wranglerArgs(dryRun) {
  const args = ['--yes', WRANGLER, 'deploy'];
  if (dryRun) {
    args.push('--dry-run');
  }
  return args;
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (err) {
    return false;
  }
}

// The CLI's body: returns the exit code. Every option is optional: argv (the CLI arguments after the
// script name), root, build (default: build.js main, called as build({ root, outDir, log, error }) and
// returning an exit code), run (default: spawnSync) and log and error (one line each, no newline).
function main(options = {}) {
  const argv = options.argv || [];
  const root = options.root || path.join(__dirname, '..');
  const build = options.build || buildMain;
  const run = options.run || spawnSync;
  const log = options.log || console.log;
  const error = options.error || console.error;

  for (const arg of argv) {
    if (arg !== '--dry-run') {
      error('Unknown option "' + arg + '": the only option is --dry-run.');
      return 1;
    }
  }
  const dryRun = argv.length > 0;

  const outDir = path.join(root, 'dist');
  let code;
  try {
    code = build({ root, outDir, log, error });
  } catch (err) {
    for (const line of String(err.message).split('\n')) {
      error(line);
    }
    error('Build failed: nothing deployed.');
    return 1;
  }
  if (code !== 0) {
    error('Build failed: nothing deployed.');
    return Number.isInteger(code) && code >= 1 && code <= 255 ? code : 1;
  }

  if (!isDirectory(outDir)) {
    error('Build wrote no dist/ folder: nothing deployed.');
    return 1;
  }
  fs.writeFileSync(path.join(outDir, '.assetsignore'), ASSETS_IGNORE);

  log(dryRun
    ? 'Dry run: npx ' + WRANGLER + ' deploy --dry-run (nothing is uploaded)'
    : 'Deploying dist/ with npx ' + WRANGLER + ' deploy');
  const result = run('npx', wranglerArgs(dryRun), { cwd: root, stdio: 'inherit' });

  if (result.error) {
    error('Could not run npx: ' + result.error.message);
    return 1;
  }
  if (result.status === 0) {
    return 0;
  }
  if (Number.isInteger(result.status)) {
    error('wrangler deploy failed (exit ' + result.status + ').');
    return result.status;
  }
  error('wrangler deploy was stopped by ' + result.signal + '.');
  return 1;
}

module.exports = { WRANGLER, ASSETS_IGNORE, wranglerArgs, main };

if (require.main === module) {
  process.exitCode = main({ argv: process.argv.slice(2) });
}
