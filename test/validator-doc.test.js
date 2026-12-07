'use strict';

// Milestone 4, feature 8: docs/validator.md, the template for Google's HTML5 validator results.
// See docs/milestones/04-package-and-publish/08-html5-validator-run.md.
// The user uploads the zips and fills the table by hand. A test can't check that a result is true,
// only that the rows are structured: each row is either empty or fully filled with a date, and
// "Status: not run yet" stays while any row is empty.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DOC = path.join(__dirname, '..', 'docs', 'validator.md');
const SIZES = ['300x250', '300x600', '728x90'];
const HEADER = '| Size | Zip bytes | Date | Verdict | Warnings | Run by |';
const STATUS = 'Status: not run yet';

function read() {
  return fs.readFileSync(DOC, 'utf8');
}

// The result rows under "## Results": [{ size, bytes, date, verdict, warnings, runBy }].
function parseResults(text) {
  const lines = text.split('\n');
  const start = lines.indexOf('## Results');
  assert.ok(start >= 0, 'a "## Results" heading');
  const headerAt = lines.findIndex((l, i) => i > start && l.trim() === HEADER);
  assert.ok(headerAt > start, 'the results table header: ' + HEADER);
  assert.match(lines[headerAt + 1].trim(), /^\|(\s*-+\s*\|){6}$/, 'the separator row');
  const rows = [];
  for (let i = headerAt + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    assert.equal(cells.length, 6, 'six cells: ' + lines[i]);
    const [size, bytes, date, verdict, warnings, runBy] = cells;
    rows.push({ size, bytes, date, verdict, warnings, runBy });
  }
  return rows;
}

// Throws unless the rows and the status line agree with the template's rules.
function checkResults(text) {
  const rows = parseResults(text);
  assert.deepEqual(rows.map((r) => r.size), SIZES, 'exactly the three sizes, in order');
  let anyEmpty = false;
  for (const r of rows) {
    const rest = [r.bytes, r.date, r.verdict, r.warnings, r.runBy];
    if (rest.every((c) => c === '')) {
      anyEmpty = true;
      continue;
    }
    assert.match(r.bytes, /^\d+$/, r.size + ': zip bytes is a whole number');
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/, r.size + ': date is YYYY-MM-DD');
    assert.ok(!Number.isNaN(Date.parse(r.date + 'T00:00:00Z')), r.size + ': a real date');
    assert.notEqual(r.verdict, '', r.size + ': a verdict');
    assert.notEqual(r.runBy, '', r.size + ': who ran it');
  }
  const hasStatus = text.split('\n').some((l) => l.trim() === STATUS);
  assert.equal(hasStatus, anyEmpty, anyEmpty
    ? `"${STATUS}" must stay while any row is empty`
    : `every row is filled: remove "${STATUS}"`);
  return rows;
}

function template(rowLines, withStatus) {
  return ['# Google HTML5 validator', '', ...(withStatus ? [STATUS, ''] : []), '## Results', '', HEADER,
    '|---|---|---|---|---|---|', ...rowLines, ''].join('\n');
}

const EMPTY = SIZES.map((s) => `| ${s} |  |  |  |  |  |`);
const FILLED = SIZES.map((s) => `| ${s} | 19118 | 2026-12-08 | No issues found | none | the user |`);

// --- the rule checker itself, on in-memory strings ---

test('row rules: an all-empty table needs the status line', () => {
  checkResults(template(EMPTY, true));
  assert.throws(() => checkResults(template(EMPTY, false)));
});

test('row rules: a fully filled table must drop the status line', () => {
  checkResults(template(FILLED, false));
  assert.throws(() => checkResults(template(FILLED, true)));
});

test('row rules: a partly filled table keeps the status line', () => {
  checkResults(template([FILLED[0], EMPTY[1], EMPTY[2]], true));
  assert.throws(() => checkResults(template([FILLED[0], EMPTY[1], EMPTY[2]], false)));
});

test('row rules: a verdict without a date, or a bad date, fails', () => {
  assert.throws(() => checkResults(template(['| 300x250 |  |  | Pass |  |  |', EMPTY[1], EMPTY[2]], true)));
  assert.throws(() => checkResults(template(['| 300x250 | 19118 | 8 Dec | Pass | none | me |', EMPTY[1], EMPTY[2]], true)));
  assert.throws(() => checkResults(template(['| 300x250 | 19 KB | 2026-12-08 | Pass | none | me |', EMPTY[1], EMPTY[2]], true)));
  assert.throws(() => checkResults(template(['| 300x250 | 19118 | 2026-12-08 | Pass | none |  |', EMPTY[1], EMPTY[2]], true)));
});

test('row rules: missing or extra sizes fail', () => {
  assert.throws(() => checkResults(template(EMPTY.slice(0, 2), true)));
  assert.throws(() => checkResults(template([...EMPTY, '| 160x600 |  |  |  |  |  |'], true)));
});

// --- the real file ---

test('docs/validator.md exists with the title and the status line under it', () => {
  const lines = read().split('\n');
  assert.equal(lines[0], '# Google HTML5 validator');
  const next = lines.slice(1).find((l) => l.trim() !== '');
  assert.equal(next, STATUS, 'status line right under the title while not run');
});

test('docs/validator.md: the standalone validator, not a Studio upload; URL; preflight', () => {
  const text = read();
  assert.ok(text.includes("This is Google's standalone HTML5 validator, not an upload to a Studio account."));
  assert.ok(text.includes('https://h5validator.appspot.com/dcm/asset'));
  assert.ok(text.includes('npm run preflight'));
  assert.ok(text.includes("The preflight is our own approximation, not Google's validator."));
  assert.ok(text.includes('dist/zips/300x250.zip'));
});

test('docs/validator.md: results rows are structured, and empty rows keep "not run yet"', () => {
  checkResults(read());
});

test('docs/validator.md: known flags are written up', () => {
  const text = read();
  assert.ok(text.includes('## Known flags'));
  for (const needle of ['s0.2mdn.net', 'images/paris.svg', 'images/simulated-failure.svg', 'devDynamicContent']) {
    assert.ok(text.includes(needle), 'mentions ' + needle);
  }
});
