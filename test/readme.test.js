'use strict';

// Milestone 4, feature 9: the root README.md.
// See docs/milestones/04-package-and-publish/09-readme.md.
// These tests pin the README's structure and the facts it must state, and check that every
// command and relative link in it works as written. They can't check that prose is true; they
// check the parts that can drift from the repo (scripts, links, the validator status).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const README = path.join(ROOT, 'README.md');

const SECTIONS = [
  '## What it shows',
  '## How to run',
  '## What was tested',
  '## What was not tested',
  '## Cross-browser check list',
  '## Layout of the repo'
];

const BROWSERS = [
  'Chrome (desktop)',
  'Firefox',
  'Safari (macOS)',
  'Edge',
  'Safari (iPhone)',
  'Chrome (Android)'
];

const BROWSER_HEADER = '| Browser | What to look at | Tested |';
const LIVE_PLACEHOLDER = 'Live demo: not deployed yet.';
const VALIDATOR_STATUS = 'Status: not run yet';

function read() {
  assert.ok(fs.existsSync(README), 'README.md exists at the repo root');
  return fs.readFileSync(README, 'utf8');
}

function lines(text) {
  return text.split('\n');
}

// The text of one "## " section: from its heading to the next "## " heading (or the end).
function section(text, heading) {
  const all = lines(text);
  const start = all.findIndex((l) => l.trim() === heading);
  assert.ok(start >= 0, 'a section headed "' + heading + '"');
  let end = all.length;
  for (let i = start + 1; i < all.length; i++) {
    if (/^## /.test(all[i])) {
      end = i;
      break;
    }
  }
  return all.slice(start + 1, end).join('\n');
}

// Table rows (not header or separator) of the first table in some text: arrays of trimmed cells.
function tableRows(text) {
  const rows = [];
  let inTable = false;
  let seenSep = false;
  for (const raw of lines(text)) {
    const l = raw.trim();
    if (l.startsWith('|')) {
      inTable = true;
      if (/^\|(\s*:?-+:?\s*\|)+$/.test(l)) {
        seenSep = true;
        continue;
      }
      if (!seenSep) {
        continue; // the header row
      }
      rows.push(l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
    } else if (inTable) {
      break;
    }
  }
  return rows;
}

// Inline markdown link targets: [text](target) and ![alt](target). Optional "title" dropped.
function linkTargets(text) {
  const out = [];
  const re = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    out.push(m[1]);
  }
  return out;
}

function isRelative(target) {
  return !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('#') && !target.startsWith('//');
}

// The requirement names from plan.md's "What the demo has to show" table, in order.
function planRequirements() {
  const plan = fs.readFileSync(path.join(ROOT, 'docs', 'plan.md'), 'utf8');
  return tableRows(section(plan, '## What the demo has to show')).map((cells) => cells[0]);
}

test('README.md exists and has every required section, in order', () => {
  const text = read();
  const all = lines(text).map((l) => l.trim());
  assert.match(all[0], /^# \S/, 'the first line is a "# " title');
  let last = -1;
  for (const heading of SECTIONS) {
    const at = all.indexOf(heading);
    assert.ok(at >= 0, 'a section headed "' + heading + '"');
    assert.ok(at > last, '"' + heading + '" comes after the previous required section');
    assert.equal(all.filter((l) => l === heading).length, 1, '"' + heading + '" appears once');
    last = at;
  }
});

test('README is short, plain text: at most 200 lines, no emojis, no hiring words', () => {
  const text = read();
  assert.ok(lines(text).length <= 200, 'at most 200 lines, got ' + lines(text).length);
  assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, 'no emojis');
  assert.doesNotMatch(text, /\b(freelance|job|hiring|recruit\w*|applicant|application for|applying)\b/i,
    'a general portfolio piece: no company, role or application wording');
  assert.doesNotMatch(text, /\b(TODO|TBD|FIXME|XXX|lorem)\b/, 'no leftover placeholders');
});

test('"What it shows" maps every requirement from plan.md to files that prove it', () => {
  const text = read();
  const wanted = planRequirements();
  assert.equal(wanted.length, 7, 'plan.md has seven requirement rows');
  const rows = tableRows(section(text, '## What it shows'));
  assert.deepEqual(rows.map((r) => r[0]), wanted, 'one row per plan requirement, same names, same order');
  for (const r of rows) {
    assert.ok(r.length >= 3, r[0] + ': at least three columns (requirement, how it shows, where)');
    assert.ok(r.slice(1).every((c) => c !== ''), r[0] + ': no empty cell');
    const rel = linkTargets(r.join(' | ')).filter(isRelative);
    assert.ok(rel.length >= 1, r[0] + ': at least one relative link to a file that proves it');
  }
});

test('README states the facts the feature list asks for', () => {
  const text = read();
  const facts = [
    [/local mode/i, "the banner was tested in Enabler's local mode only"],
    [/not uploaded to (a )?(Google )?Studio/i, 'no Studio upload'],
    [/https:\/\/s0\.2mdn\.net\/ads\/studio\/Enabler\.js/, 'the real Enabler URL'],
    [/https:\/\/s0\.2mdn\.net\/ads\/studio\/cached_libs\/gsap_3\.14\.2_min\.js/, 'the real GSAP URL'],
    [/150 KB/, 'the 150 KB budget'],
    [/150 000 bytes/, 'the budget in bytes'],
    [/1000 bytes/, 'a KB is 1000 bytes'],
    [/about 0\.6 KB/i, "the failing-image option's cost"],
    [/absolute,? hosted (image )?URLs/i, 'real Studio feeds hold absolute hosted image URLs'],
    [/count(s)? toward the (150 KB )?budget/i, 'here the scenes ship in the zip and count toward the budget'],
    [/node --test/, 'tests run with node --test'],
    [/no dependencies/i, 'zero dependencies'],
    [/headless Chrome/i, 'what checked layout and animation'],
    [/by eye/i, 'layout and animation were checked by eye'],
    [/Node(\.js)? (>= ?|)20/, 'Node 20 or later'],
    [/Node(\.js)? (>= ?|)22/, 'npm run backup needs Node 22+']
  ];
  for (const [re, what] of facts) {
    assert.match(text, re, what);
  }
});

test('"How to run" documents every script, the dev port and the query parameters', () => {
  const text = read();
  const run = section(text, '## How to run');
  for (const cmd of ['npm test', 'npm run dev', 'npm run build', 'npm run preflight', 'npm run backup',
    'npm run deploy', 'npm run deploy -- --dry-run']) {
    assert.ok(run.includes(cmd), '"How to run" mentions `' + cmd + '`');
  }
  assert.match(run, /localhost:8080/, 'the dev server address');
  assert.match(run, /\/dev\/check\.html/, 'the dev-only combination check');
  for (const p of ['?row=en', 'row=de', 'row=hu', 'row=broken', '?image=fail', 'loc=', 'broken=1', 'size=']) {
    assert.ok(run.includes(p), '"How to run" mentions `' + p + '`');
  }
  assert.match(run, /demo[- ]only/i, 'the banner parameters are marked demo-only');
});

test('every `npm run <name>` in the README is a script in package.json', () => {
  const text = read();
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const names = [...text.matchAll(/npm run ([A-Za-z0-9:_-]+)/g)].map((m) => m[1]);
  assert.ok(names.length > 0, 'the README mentions npm run scripts');
  for (const name of names) {
    assert.ok(Object.prototype.hasOwnProperty.call(pkg.scripts, name), '`npm run ' + name + '` exists in package.json');
  }
});

test('README never asks for npm install and never uses ports 8000 or 8081', () => {
  const text = read();
  for (const l of lines(text)) {
    if (/npm (install|i|ci)\b/.test(l)) {
      assert.match(l, /not needed/i, 'npm install is only mentioned as not needed: ' + l);
    }
  }
  assert.doesNotMatch(text, /\b(8000|8081)\b/, 'ports 8000 and 8081 are never used');
});

test('every relative link in the README points at a committed path in the repo', () => {
  const text = read();
  const rel = linkTargets(text).filter(isRelative);
  assert.ok(rel.length >= 7, 'the README links to the files that prove each requirement');
  for (const target of rel) {
    const clean = decodeURIComponent(target.split('#')[0].split('?')[0]);
    assert.notEqual(clean, '', 'a relative link with a path: ' + target);
    assert.ok(!clean.startsWith('/'), 'links are relative, not root-absolute: ' + target);
    const full = path.resolve(ROOT, clean);
    assert.ok(full.startsWith(ROOT + path.sep), 'stays inside the repo: ' + target);
    assert.ok(fs.existsSync(full), 'the link target exists: ' + target);
    const top = path.relative(ROOT, full).split(path.sep)[0];
    assert.ok(!['dist', 'node_modules', '.wrangler', '.git'].includes(top), 'not a build or ignored folder: ' + target);
  }
  assert.ok(rel.some((t) => t.split('#')[0] === 'docs/plan.md'), 'links to docs/plan.md');
  assert.ok(rel.some((t) => t.split('#')[0] === 'docs/validator.md'), 'links to docs/validator.md');
  assert.doesNotMatch(text, /^\s*\[[^\]]+\]:\s/m, 'no reference-style links (inline links only, so they are checked)');
});

test('the validator line agrees with docs/validator.md', () => {
  const text = read();
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'validator.md'), 'utf8');
  const notRun = lines(doc).some((l) => l.trim() === VALIDATOR_STATUS);
  const notRunLine = (l) => /validator/i.test(l) && /not (yet )?been run|has not run|not run yet/i.test(l);
  const all = lines(text);
  assert.match(text, /npm run preflight/, 'the offline preflight is named');
  if (notRun) {
    assert.ok(all.some(notRunLine), 'docs/validator.md says not run: the README says the Google validator has not been run');
    for (const l of all) {
      if (/validator/i.test(l) && !/preflight/i.test(l)) {
        assert.doesNotMatch(l, /\bpass(es|ed)?\b|\bclean\b|\bno (errors|warnings)\b/i, 'no validator pass claimed: ' + l);
      }
    }
  } else {
    assert.ok(!all.some(notRunLine), 'docs/validator.md is filled: update the README validator line by hand');
  }
});

test('the live link is exactly one line: the not-deployed placeholder or one https URL', () => {
  const text = read();
  const all = lines(text);
  const live = all.map((l, i) => [l.trim(), i]).filter(([l]) => l.startsWith('Live demo:'));
  assert.equal(live.length, 1, 'exactly one "Live demo:" line');
  const [l, i] = live[0];
  assert.ok(i < 15, 'the "Live demo:" line is near the top (within the first 15 lines)');
  const ok = l === LIVE_PLACEHOLDER || /^Live demo: <https:\/\/[^\s<>]+>$/.test(l) || /^Live demo: \[[^\]]+\]\(https:\/\/[^\s)]+\)$/.test(l);
  assert.ok(ok, 'either "' + LIVE_PLACEHOLDER + '" or one https link, got: ' + l);
  assert.doesNotMatch(text, /example\.(com|org)/, 'no example URLs');
});

test('the cross-browser check list is honest: only Chrome is marked tested', () => {
  const text = read();
  const sec = section(text, '## Cross-browser check list');
  assert.ok(lines(sec).some((l) => l.trim() === BROWSER_HEADER), 'the table header: ' + BROWSER_HEADER);
  const rows = tableRows(sec);
  assert.deepEqual(rows.map((r) => r[0]), BROWSERS, 'one row per browser, in this order');
  for (const r of rows) {
    assert.equal(r.length, 3, r[0] + ': three cells');
    assert.notEqual(r[1], '', r[0] + ': what to look at');
  }
  const chrome = rows[0][2];
  assert.match(chrome, /^Yes\b/, 'Chrome (desktop) is marked tested');
  assert.match(chrome, /headless/i, 'Chrome was tested headless');
  for (const r of rows.slice(1)) {
    const byHand = /^Yes, by hand, \d{4}-\d{2}-\d{2}\b/.test(r[2]);
    assert.ok(r[2] === 'Not tested' || byHand, r[0] + ': "Not tested" (or the user\'s own "Yes, by hand, YYYY-MM-DD"), got: ' + r[2]);
  }
  for (const [re, what] of [[/reveal|animat/i, 'the banner reveals and animates'], [/exit|click/i, 'the exit click'],
    [/clip/i, 'text not clipped'], [/phone/i, 'the phone layout']]) {
    assert.match(sec, re, 'the check list covers ' + what);
  }
});

test('"What was tested" does not hard-code the number of tests', () => {
  const text = read();
  const sec = section(text, '## What was tested');
  assert.match(sec, /node --test/, 'names the runner');
  assert.doesNotMatch(text, /\b\d{2,}\s+(unit |automated )?tests\b/i, 'no test count (it changes)');
  assert.doesNotMatch(text, /\btests?\s*[:=]\s*\d+/i, 'no test count (it changes)');
  for (const [re, what] of [[/fake/i, 'the page controller is tested with fakes'], [/build/i, 'the build is tested']]) {
    assert.match(sec, re, what);
  }
  const not = section(text, '## What was not tested');
  assert.match(not, /Studio|Campaign Manager/, 'says the Studio side was not tested');
  assert.match(not, /Firefox|Safari|Edge|other browsers/i, 'says other browsers were not tested by the build');
});
