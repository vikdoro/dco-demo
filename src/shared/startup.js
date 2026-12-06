// Runs the banner's start code once Studio's Enabler is initialised, the host
// page has loaded (polite loading) and the banner is visible, in that order.
var Banner = Banner || {};

(function () {
  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  // The real Enabler.js defines StudioEvent as a function (an event class with
  // static INIT, PAGE_LOADED and VISIBLE constants), so a function is accepted too.
  function isObjectOrFunction(value) {
    return isObject(value) || typeof value === 'function';
  }

  // Calls next() once: now if isReady() is true, otherwise when the event fires.
  function waitFor(isReady, eventType, next) {
    var done = false;
    function proceed() {
      if (done) {
        return;
      }
      done = true;
      next();
    }
    if (isReady()) {
      proceed();
    } else {
      Enabler.addEventListener(eventType, proceed);
    }
  }

  Banner.whenReady = function (callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('whenReady: callback must be a function');
    }
    if (typeof Enabler === 'undefined' || !isObject(Enabler)) {
      throw new TypeError('whenReady: Enabler is not defined');
    }
    if (
      typeof studio === 'undefined' ||
      !isObject(studio) ||
      !isObject(studio.events) ||
      !isObjectOrFunction(studio.events.StudioEvent)
    ) {
      throw new TypeError('whenReady: studio.events.StudioEvent is not available');
    }
    var events = studio.events.StudioEvent;

    waitFor(function () { return Enabler.isInitialized(); }, events.INIT, function () {
      waitFor(function () { return Enabler.isPageLoaded(); }, events.PAGE_LOADED, function () {
        waitFor(function () { return Enabler.isVisible(); }, events.VISIBLE, function () {
          callback();
        });
      });
    });
  };
})();
