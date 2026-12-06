// Shrinks long copy to fit its box instead of clipping it or running into neighbours.
// Each fitted element declares its limits in its markup: data-fit-max and data-fit-min
// (font size in px) and an optional data-fit-step (default 1); the box is its own CSS
// layout box, so this file knows no sizes and no element classes.
// Banner.fitSize(limits, fitsAt) is pure: it steps a font size from limits.max down to
// limits.min until fitsAt(size) says the text fits, and returns { size, fits, tries }.
// Banner.fitAll(root) applies it to every [data-fit-max] element under root that has a
// box (hidden elements are skipped) and returns the problems, one
// { field, reason: 'overflow' | 'limits', size } per element that could not be fitted.
var Banner = Banner || {};

(function () {
  function isPositive(value) {
    return typeof value === 'number' && isFinite(value) && value > 0;
  }

  // The name of the first bad part of limits, or '' when they are usable.
  function badLimit(limits) {
    if (limits === null || typeof limits !== 'object') {
      return 'limits';
    }
    if (!isPositive(limits.min)) {
      return 'min';
    }
    if (!isPositive(limits.max)) {
      return 'max';
    }
    if (limits.min > limits.max) {
      return 'min';
    }
    if (limits.step !== undefined && !isPositive(limits.step)) {
      return 'step';
    }
    return '';
  }

  Banner.fitSize = function (limits, fitsAt) {
    var bad = badLimit(limits);
    if (bad !== '') {
      throw new TypeError('fitSize: bad ' + bad + ' in limits (min and max must be numbers > 0 with min <= max, step a number > 0)');
    }
    if (typeof fitsAt !== 'function') {
      throw new TypeError('fitSize: fitsAt must be a function');
    }
    var min = limits.min;
    var max = limits.max;
    var step = limits.step === undefined ? 1 : limits.step;
    var tries = 0;
    for (var i = 0; ; i++) {
      var size = Math.round((max - i * step) * 100) / 100;
      var last = !(size > min);
      if (last) {
        size = min;
      }
      tries++;
      if (fitsAt(size)) {
        return { size: size, fits: true, tries: tries };
      }
      if (last) {
        return { size: min, fits: false, tries: tries };
      }
    }
  };

  function numberAttr(el, name) {
    var raw = el.getAttribute(name);
    return raw === null || raw === undefined ? undefined : parseFloat(raw);
  }

  Banner.fitAll = function (root) {
    if (root === null || typeof root !== 'object' || typeof root.querySelectorAll !== 'function') {
      throw new TypeError('fitAll: root must be an object with querySelectorAll');
    }
    var found = root.querySelectorAll('[data-fit-max]');
    var problems = [];
    for (var i = 0; i < found.length; i++) {
      var el = found[i];
      if (el.hidden === true || el.offsetWidth === 0) {
        continue;
      }
      var field = el.getAttribute('data-text') || el.getAttribute('class') || '';
      var step = numberAttr(el, 'data-fit-step');
      var limits = {
        min: numberAttr(el, 'data-fit-min'),
        max: numberAttr(el, 'data-fit-max'),
        step: step === undefined ? 1 : step
      };
      if (badLimit(limits) !== '') {
        problems.push({ field: field, reason: 'limits', size: null });
        continue;
      }
      var result = Banner.fitSize(limits, function (size) {
        el.style.fontSize = size + 'px';
        return el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
      });
      el.style.fontSize = result.size + 'px';
      if (!result.fits) {
        problems.push({ field: field, reason: 'overflow', size: result.size });
      }
    }
    return problems;
  };
})();
