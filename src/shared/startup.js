// Runs the banner's start code once Studio's Enabler is initialised, the host
// page has loaded (polite loading) and the banner is visible, in that order.
// Also owns the lifecycle timing log: Banner.timings, filled by Banner.mark(step).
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

  // { step, ms } in the order recorded, for the demo page.
  Banner.timings = [];

  // Records step at performance.now(), or with ms null when there is no usable clock. Never throws.
  Banner.mark = function (step) {
    var ms = null;
    try {
      if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
        ms = performance.now(); // a method call: a detached now() throws "Illegal invocation"
      }
    } catch (e) {
      ms = null;
    }
    Banner.timings.push({ step: step, ms: ms });
  };

  // Calls next() once: now if isReady() is true, otherwise when the event fires. Records step first.
  function waitFor(isReady, eventType, step, next) {
    var done = false;
    function proceed() {
      if (done) {
        return;
      }
      done = true;
      Banner.mark(step);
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

    waitFor(function () { return Enabler.isInitialized(); }, events.INIT, 'init', function () {
      waitFor(function () { return Enabler.isPageLoaded(); }, events.PAGE_LOADED, 'pageLoaded', function () {
        waitFor(function () { return Enabler.isVisible(); }, events.VISIBLE, 'visible', function () {
          callback();
        });
      });
    });
  };

  Banner.mark('start');
})();
