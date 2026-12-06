// Image preload: calls back once the destination image has loaded, failed or taken
// longer than a timeout, so the banner can be revealed with or without it.
var Banner = Banner || {};

(function () {
  Banner.IMAGE_TIMEOUT_MS = 3000;

  // Returns undefined. Later calls done(ok, reason) exactly once, where reason is
  // 'load', 'error' or 'timeout'.
  Banner.preloadImage = function (url, timeoutMs, done) {
    if (typeof url !== 'string') {
      throw new TypeError('preloadImage: url must be a string');
    }
    if (typeof timeoutMs !== 'number' || !isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new TypeError('preloadImage: timeoutMs must be a number greater than 0');
    }
    if (typeof done !== 'function') {
      throw new TypeError('preloadImage: done must be a function');
    }

    // setTimeout, clearTimeout and Image are read from the globals at call time, like
    // Enabler in exit.js, and called directly: a browser throws "Illegal invocation"
    // if they are called as methods of another object.
    if (url.trim() === '') {
      setTimeout(function () {
        done(false, 'error');
      }, 0);
      return;
    }

    var img = new Image();
    var timer;
    var finished = false;

    function finish(ok, reason, clearTimer) {
      if (finished) {
        return;
      }
      finished = true;
      if (clearTimer) {
        clearTimeout(timer);
      }
      img.onload = null;
      img.onerror = null;
      done(ok, reason);
    }

    img.onload = function () {
      finish(true, 'load', true);
    };
    img.onerror = function () {
      finish(false, 'error', true);
    };
    timer = setTimeout(function () {
      finish(false, 'timeout', false);
    }, timeoutMs);
    img.src = url;
  };
})();
