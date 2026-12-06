// Dev-only combination check. Never built into dist/; the dev server serves it at /dev/overflow-check.js.
// DevCheck.findOverflow(root, options) walks a banner's element tree and returns the problems it
// finds: { element, reason: 'text-overflow' | 'outside-banner' | 'overlap', detail }. It reads only
// the element interface (children, rects, offset/client/scroll sizes), so it runs over fakes in
// tests. Run it on the end frame: the intro transforms overhang the banner on purpose.
// DevCheck.checkBanner(win) wraps it for a banner window together with Banner.fitProblems and
// Banner.offerProblems. DevCheck.runAll(options) is the runner behind dev/check.html: every size
// of the dev server's /manifest.js x every row of Banner.ROW_KEYS, one at a time in an iframe.
// Console use on a banner page, after the animation: paste this script in, then
// DevCheck.checkBanner(window).
var DevCheck = DevCheck || {};

(function () {
  DevCheck.DEFAULTS = { background: ['scene'], tolerance: 0.5 };

  function classNames(el) {
    var names = typeof el.className === 'string' ? el.className.split(/\s+/) : [];
    var out = [];
    for (var i = 0; i < names.length; i++) {
      if (names[i] !== '') {
        out.push(names[i]);
      }
    }
    return out;
  }

  // A short name for an element, used in problems.
  DevCheck.describe = function (el) {
    var names = classNames(el);
    if (names.length > 0) {
      return '.' + names[0];
    }
    var tag = String(el.tagName || '').toLowerCase();
    var text = typeof el.getAttribute === 'function' ? el.getAttribute('data-text') : null;
    return text !== null && text !== undefined && text !== '' ? tag + '[data-text=' + text + ']' : tag;
  };

  function isShown(el) {
    return el.hidden !== true && !(el.offsetWidth === 0 && el.offsetHeight === 0);
  }

  function isBackground(el, background) {
    var names = classNames(el);
    for (var i = 0; i < names.length; i++) {
      if (background.indexOf(names[i]) !== -1) {
        return true;
      }
    }
    return false;
  }

  DevCheck.findOverflow = function (root, options) {
    if (root === null || typeof root !== 'object' || typeof root.getBoundingClientRect !== 'function' || !root.children) {
      throw new TypeError('findOverflow: root must be an element');
    }
    var opts = options || {};
    var background = opts.background === undefined ? DevCheck.DEFAULTS.background : opts.background;
    var tolerance = opts.tolerance === undefined ? DevCheck.DEFAULTS.tolerance : opts.tolerance;
    var box = root.getBoundingClientRect();
    var problems = [];

    function walk(parent) {
      for (var i = 0; i < parent.children.length; i++) {
        var el = parent.children[i];
        if (!isShown(el)) {
          continue;
        }
        if ((el.clientWidth > 0 || el.clientHeight > 0) && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)) {
          problems.push({
            element: DevCheck.describe(el),
            reason: 'text-overflow',
            detail: { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
          });
        }
        var rect = el.getBoundingClientRect();
        var left = rect.left - box.left;
        var top = rect.top - box.top;
        var right = rect.right - box.left;
        var bottom = rect.bottom - box.top;
        if (left < -tolerance || top < -tolerance || right > box.width + tolerance || bottom > box.height + tolerance) {
          problems.push({
            element: DevCheck.describe(el),
            reason: 'outside-banner',
            detail: { left: left, top: top, right: right, bottom: bottom }
          });
        }
        walk(el);
      }
    }
    walk(root);

    var items = [];
    for (var i = 0; i < root.children.length; i++) {
      if (isShown(root.children[i]) && !isBackground(root.children[i], background)) {
        items.push(root.children[i]);
      }
    }
    for (var a = 0; a < items.length; a++) {
      var ra = items[a].getBoundingClientRect();
      for (var b = a + 1; b < items.length; b++) {
        var rb = items[b].getBoundingClientRect();
        var width = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        var height = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (width > tolerance && height > tolerance) {
          problems.push({
            element: DevCheck.describe(items[a]),
            reason: 'overlap',
            detail: { with: DevCheck.describe(items[b]), width: width, height: height }
          });
        }
      }
    }
    return problems;
  };

  // The check for one banner window (the page itself or an iframe's contentWindow, same origin).
  DevCheck.checkBanner = function (win, options) {
    var root = win.document.getElementById('banner');
    if (!root) {
      return { ready: false, overflow: null, fitProblems: null, offerProblems: null, clean: false };
    }
    var ready = root.classList.contains('is-ready');
    var overflow = DevCheck.findOverflow(root, options);
    var banner = win.Banner;
    var fitProblems = banner && Array.isArray(banner.fitProblems) ? banner.fitProblems : null;
    var offerProblems = banner && Array.isArray(banner.offerProblems) ? banner.offerProblems : null;
    return {
      ready: ready,
      overflow: overflow,
      fitProblems: fitProblems,
      offerProblems: offerProblems,
      clean: ready && overflow.length === 0 && fitProblems !== null && fitProblems.length === 0
    };
  };

  // The size names of the build manifest (window.DemoManifest): { sizes: [{ size: '300x250' }, ...] }.
  // The same rules as Demo.sizeNames in demo/demo.js, copied here so the check stays self-contained:
  // entries whose size is not <digits>x<digits> are skipped, each size once, a malformed manifest gives [].
  DevCheck.manifestSizes = function (manifest) {
    var sizes = [];
    if (manifest === null || typeof manifest !== 'object' || !Array.isArray(manifest.sizes)) {
      return sizes;
    }
    for (var i = 0; i < manifest.sizes.length; i++) {
      var entry = manifest.sizes[i];
      if (entry === null || typeof entry !== 'object') {
        continue;
      }
      var size = entry.size;
      if (typeof size === 'string' && /^\d+x\d+$/.test(size) && sizes.indexOf(size) === -1) {
        sizes.push(size);
      }
    }
    return sizes;
  };

  DevCheck.combinations = function (sizes, rows) {
    var list = [];
    for (var i = 0; i < sizes.length; i++) {
      for (var j = 0; j < rows.length; j++) {
        list.push({ size: sizes[i], row: rows[j], url: '/' + sizes[i] + '/?row=' + encodeURIComponent(rows[j]) });
      }
    }
    return list;
  };

  function cell(row, content) {
    var td = document.createElement('td');
    if (typeof content === 'string') {
      td.textContent = content;
    } else {
      td.appendChild(content);
    }
    row.appendChild(td);
    return td;
  }

  function problemsCell(row, list) {
    if (list === null) {
      cell(row, 'n/a');
    } else if (list.length === 0) {
      cell(row, '[]');
    } else {
      var pre = document.createElement('pre');
      pre.textContent = JSON.stringify(list, null, 1);
      cell(row, pre);
    }
  }

  function addRow(tbody, size, rowKey, result) {
    var row = document.createElement('tr');
    cell(row, size);
    cell(row, rowKey);
    var verdict = cell(row, result.clean ? 'clean' : result.ready ? 'PROBLEMS' : 'NOT READY');
    verdict.style.color = result.clean ? 'green' : 'red';
    problemsCell(row, result.overflow);
    problemsCell(row, result.fitProblems);
    problemsCell(row, result.offerProblems);
    tbody.appendChild(row);
  }

  // Browser only. options = { frame, status, table }: the iframe, a text element and the results table.
  // Keep the tab in front: a background tab freezes the animation and the run.
  DevCheck.runAll = function (options) {
    var frame = options.frame;
    var status = options.status;
    var tbody = options.table.tBodies[0];
    var results = [];
    window.DevCheckResults = results;

    function fail(what) {
      status.textContent = 'Could not load ' + what + '.';
    }

    function run(combos) {
      function next(index) {
        if (index === combos.length) {
          var bad = 0;
          for (var i = 0; i < results.length; i++) {
            if (!results[i].result.clean) {
              bad++;
            }
          }
          status.textContent = 'Done: ' + combos.length + ' combinations, ' + bad + ' with problems.';
          document.body.setAttribute('data-done', 'true');
          return;
        }
        var combo = combos[index];
        var started = new Date().getTime();
        status.textContent = 'Checking ' + combo.size + ' ' + combo.row + ' (' + (index + 1) + ' of ' + combos.length + ')…';
        var dimensions = combo.size.split('x');
        frame.width = dimensions[0];
        frame.height = dimensions[1];

        function finish(ready) {
          var win = frame.contentWindow;
          var inner = win.Banner;
          var wait = 0;
          if (ready && inner && typeof inner.timelineDuration === 'function' && inner.FRAMES) {
            wait = inner.timelineDuration(inner.FRAMES) * 1000 + 500;
          }
          setTimeout(function () {
            var result = DevCheck.checkBanner(win);
            results.push({ size: combo.size, row: combo.row, result: result });
            addRow(tbody, combo.size, combo.row, result);
            next(index + 1);
          }, wait);
        }

        function poll() {
          var root = frame.contentWindow.document.getElementById('banner');
          if (root && root.classList.contains('is-ready')) {
            finish(true);
          } else if (new Date().getTime() - started > 15000) {
            finish(false);
          } else {
            setTimeout(poll, 100);
          }
        }

        frame.onload = function () {
          frame.onload = null;
          poll();
        };
        frame.src = combo.url;
      }
      next(0);
    }

    var manifest = document.createElement('script');
    manifest.src = '/manifest.js';
    manifest.onload = function () {
      var sizes = DevCheck.manifestSizes(window.DemoManifest);
      if (sizes.length === 0) {
        fail('the size list');
        return;
      }
      var script = document.createElement('script');
      script.src = '/' + sizes[0] + '/row.js';
      script.onload = function () {
        run(DevCheck.combinations(sizes, Object.keys(window.Banner.ROW_KEYS)));
      };
      script.onerror = function () {
        fail('the rows');
      };
      document.head.appendChild(script);
    };
    manifest.onerror = function () {
      fail('the size list');
    };
    document.head.appendChild(manifest);
  };
})();
