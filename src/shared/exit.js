// The banner's exit: a click anywhere on a root element calls Studio's
// Enabler.exitOverride with the offer's exit URL.
var Banner = Banner || {};

(function () {
  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  Banner.EXIT_NAME = 'Exit';

  // Returns true if exitOverride was called, false if the url is blank.
  Banner.exit = function (url) {
    if (typeof url !== 'string') {
      throw new TypeError('exit: url must be a string');
    }
    if (typeof Enabler === 'undefined' || !isObject(Enabler) || typeof Enabler.exitOverride !== 'function') {
      throw new TypeError('exit: Enabler.exitOverride is not available');
    }
    if (url.trim() === '') {
      return false;
    }
    // Called as a method on purpose: the real exitOverride needs `this`.
    Enabler.exitOverride(Banner.EXIT_NAME, url);
    return true;
  };

  Banner.attachExit = function (root, url) {
    if (!isObject(root) || typeof root.addEventListener !== 'function') {
      throw new TypeError('attachExit: root must be an element');
    }
    if (typeof url !== 'string') {
      throw new TypeError('attachExit: url must be a string');
    }
    root.addEventListener('click', function () {
      Banner.exit(url);
    });
  };
})();
