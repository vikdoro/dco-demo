// Writes an offer into the DOM under a root element, driven by data attributes
// (data-text, data-src, data-bg) whose values are offer keys. An element with
// data-text that also has data-optional is hidden while its text is empty. An
// element with data-requires (space-separated offer keys) is hidden while any
// of those values is not a non-empty string.
var Banner = Banner || {};

(function () {
  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  Banner.bindOffer = function (root, offer) {
    if (!isObject(root) || typeof root.querySelectorAll !== 'function' || typeof root.getAttribute !== 'function') {
      throw new TypeError('bindOffer: root must be an element');
    }
    if (!isObject(offer)) {
      throw new TypeError('bindOffer: offer must be an object');
    }

    function valueOf(el, attribute) {
      var key = el.getAttribute(attribute);
      if (key === null) {
        return null;
      }
      var value = offer[key];
      return typeof value === 'string' ? value : '';
    }

    function missingRequired(el) {
      var keys = el.getAttribute('data-requires');
      if (keys === null) {
        return null;
      }
      var list = keys.split(/\s+/);
      for (var i = 0; i < list.length; i++) {
        if (list[i] !== '' && (typeof offer[list[i]] !== 'string' || offer[list[i]] === '')) {
          return true;
        }
      }
      return false;
    }

    function bind(el) {
      var hide = missingRequired(el);
      var text = valueOf(el, 'data-text');
      if (text !== null) {
        el.textContent = text;
        if (el.getAttribute('data-optional') !== null && text === '') {
          hide = true;
        }
      }
      if (hide !== null || (text !== null && el.getAttribute('data-optional') !== null)) {
        el.hidden = hide === true;
      }
      var src = valueOf(el, 'data-src');
      if (src !== null && src !== '') {
        el.setAttribute('src', src);
      }
      var bg = valueOf(el, 'data-bg');
      if (bg !== null && bg !== '') {
        el.style.backgroundColor = bg;
      }
    }

    bind(root);
    var elements = root.querySelectorAll('[data-text], [data-src], [data-bg], [data-requires]');
    for (var i = 0; i < elements.length; i++) {
      bind(elements[i]);
    }
  };
})();
