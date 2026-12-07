'use strict';

// Dev-only: renders the static backup image of each size, `npm run backup [size ...]`. Never built into dist/.
// For each size it loads the real banner (London row, ?row=en) from the dev server in headless Chrome, waits for
// the CTA end frame, checks it (destination scene loaded, no fit problems, button shown), takes a 1x PNG of the
// banner's box and writes it to backup/<size>.png. build/build.js checks and copies those committed images.
// Needs Chrome (CHROME_PATH, or the macOS app) and the network (the Enabler and GSAP load from Google); about
// 11 s per size. Talks to Chrome over the DevTools protocol with Node's global WebSocket: no npm packages.
// The dev server listens on port 0 (an OS-chosen port), one tab renders one size at a time.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { sizeDimensions, backupPath, backupProblems } = require('../build/backup.js');
const { listSizes } = require('../build/build.js');
const { createServer } = require('../build/serve.js');

const ROW = 'en'; // the London row
const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const READY_TIMEOUT_MS = 20000;
const POLL_MS = 100;

// The banner page of a size on the dev server at origin, in the London row.
function bannerUrl(origin, size) {
  backupPath(size);
  return origin.replace(/\/+$/, '') + '/' + size + '/?row=' + ROW;
}

// The screenshot clip: the banner's box at 1x.
function captureClip(size) {
  backupPath(size);
  const { width, height } = sizeDimensions(size);
  return { x: 0, y: 0, width, height, scale: 1 };
}

// The sizes to render: every available size, or the named ones in the given order, each once.
function pickSizes(args, available) {
  if (available.length === 0) {
    throw new Error('No sizes to render: no size folders under src/sizes');
  }
  if (args.length === 0) {
    return available.slice();
  }
  const picked = [];
  for (const name of args) {
    if (!available.includes(name)) {
      throw new Error('Unknown size "' + name + '": the sizes are ' + available.join(', '));
    }
    if (!picked.includes(name)) {
      picked.push(name);
    }
  }
  return picked;
}

// The Chrome binary: CHROME_PATH when set, else the macOS app. isFile(path) says whether a file exists.
function findChrome(env, isFile) {
  if (env.CHROME_PATH) {
    if (!isFile(env.CHROME_PATH)) {
      throw new Error('CHROME_PATH is not a file: ' + env.CHROME_PATH);
    }
    return env.CHROME_PATH;
  }
  if (isFile(MAC_CHROME)) {
    return MAC_CHROME;
  }
  throw new Error('No Chrome found: set CHROME_PATH to the Chrome binary');
}

module.exports = { ROW, bannerUrl, captureClip, pickSizes, findChrome };

// --- the run (by hand; not unit-tested) ---

function isRegularFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (err) {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Starts Chrome and resolves { child, wsUrl } once it prints its DevTools address on stderr.
function launchChrome(chrome, profile) {
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const ready = new Promise((resolve, reject) => {
    let text = '';
    child.stderr.on('data', (chunk) => {
      text += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
      if (match) {
        resolve(match[1]);
      }
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Chrome exited before it was ready')));
  });
  return ready.then((wsUrl) => ({ child, wsUrl, exited }));
}

// A minimal DevTools client over one WebSocket: send(method, params, sessionId) resolves with the result.
function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 1;
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      const waiting = pending.get(message.id);
      if (!waiting) {
        return;
      }
      pending.delete(message.id);
      if (message.error) {
        waiting.reject(new Error(waiting.method + ': ' + message.error.message));
      } else {
        waiting.resolve(message.result);
      }
    });
    ws.addEventListener('error', () => reject(new Error('Could not connect to Chrome at ' + wsUrl)));
    ws.addEventListener('open', () => {
      resolve({
        send(method, params, sessionId) {
          const id = nextId++;
          const body = { id, method, params: params || {} };
          if (sessionId) {
            body.sessionId = sessionId;
          }
          return new Promise((res, rej) => {
            pending.set(id, { resolve: res, reject: rej, method });
            ws.send(JSON.stringify(body));
          });
        },
        close() {
          ws.close();
        },
      });
    });
  });
}

// Renders one size in the open tab. Resolves { bytes, problems }: the PNG bytes and what is wrong with the page
// or the image (empty when it is fine).
async function renderSize(cdp, sessionId, origin, size) {
  const { width, height } = sizeDimensions(size);
  const page = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await page('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error('The page threw: ' + result.exceptionDetails.text);
    }
    return result.result.value;
  };

  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page('Page.navigate', { url: bannerUrl(origin, size) });

  const started = Date.now();
  for (;;) {
    let ready = false;
    try {
      ready = await evaluate("!!document.getElementById('banner') && document.getElementById('banner').classList.contains('is-ready')");
    } catch (err) {
      ready = false; // the page is still loading
    }
    if (ready) {
      break;
    }
    if (Date.now() - started > READY_TIMEOUT_MS) {
      return { bytes: null, problems: ['the banner never became ready'] };
    }
    await sleep(POLL_MS);
  }

  // The same wait as DevCheck.runAll: the whole timeline plus half a second.
  const wait = await evaluate('Banner.timelineDuration(Banner.FRAMES) * 1000 + 500');
  await sleep(wait);

  const problems = [];
  const state = await evaluate("JSON.stringify({ noImage: document.getElementById('banner').classList.contains('no-image'), " +
    "fit: Banner.fitProblems, cta: getComputedStyle(document.querySelector('.cta')).opacity })");
  const seen = JSON.parse(state);
  if (seen.noImage) {
    problems.push('the destination scene did not load (the banner has no-image)');
  }
  if (!Array.isArray(seen.fit) || seen.fit.length > 0) {
    problems.push('the banner reports fit problems: ' + JSON.stringify(seen.fit));
  }
  if (seen.cta !== '1') {
    problems.push('the button is not fully shown (opacity ' + seen.cta + ')');
  }

  const shot = await page('Page.captureScreenshot', { format: 'png', clip: captureClip(size) });
  const bytes = Buffer.from(shot.data, 'base64');
  return { bytes, problems: problems.concat(backupProblems(size, bytes)) };
}

async function run() {
  const root = path.join(__dirname, '..');
  const sizes = pickSizes(process.argv.slice(2), listSizes(root));
  const chrome = findChrome(process.env, isRegularFile);

  const server = createServer({ root });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dco-backup-chrome-'));
  let browser = null;
  let cdp = null;
  let failed = false;
  try {
    browser = await launchChrome(chrome, profile);
    cdp = await connect(browser.wsUrl);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);

    for (const size of sizes) {
      let outcome;
      try {
        outcome = await renderSize(cdp, sessionId, origin, size);
      } catch (err) {
        outcome = { bytes: null, problems: [err.message] };
      }
      if (outcome.problems.length === 0) {
        const file = path.join(root, ...backupPath(size).split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, outcome.bytes);
        console.log(size + '  ' + outcome.bytes.length + ' bytes  ' + backupPath(size));
      } else {
        failed = true;
        for (const problem of outcome.problems) {
          console.log(size + '  FAILED: ' + problem);
        }
        if (outcome.bytes !== null) {
          const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dco-backup-')), size + '.png');
          fs.writeFileSync(tmp, outcome.bytes);
          console.log(size + '  not written; the rendered image is ' + tmp);
        }
      }
    }
  } finally {
    if (cdp !== null) {
      cdp.close();
    }
    if (browser !== null) {
      browser.child.kill();
      await browser.exited; // the profile folder is busy until Chrome has exited
    }
    fs.rmSync(profile, { recursive: true, force: true });
    server.close();
  }
  return failed ? 1 : 0;
}

if (require.main === module) {
  run().then((code) => {
    process.exitCode = code;
  }, (err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
