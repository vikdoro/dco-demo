// Turns any offer from Banner.readOffer into one the banner can present: unusable
// values get a safe default (Banner.OFFER_DEFAULTS) or become '' so the element
// disappears. Pure and never throws; it reads only its argument and OFFER_DEFAULTS
// (at call time), and knows offer keys only, never feed field names.
// Banner.validateOffer(offer) returns { offer: <new offer>, problems: <array> }, one
// problem { field, reason: 'empty' | 'invalid' | 'unpaired', value, used } per changed field.
var Banner = Banner || {};

Banner.OFFER_DEFAULTS = {
  headline: 'Low fares across Europe',
  cta: 'Book now',
  backgroundColor: '#1C2B36',
  exitUrl: 'https://www.example.com/vela-air/'
};

(function () {
  // What a sheet formula or a bad export leaves in a cell.
  var PLACEHOLDERS = ['undefined', 'null', 'nan', '#n/a', '#ref!', '#value!', '#error!', '#name?', '#div/0!', '#num!'];
  var HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
  var MAX_LUMINANCE = 0.183; // white text at least 4.5:1
  var HTTP_URL = /^https?:\/\/[a-z0-9.-]+(:\d+)?([\/?#][^\s"'<>\\]*)?$/i;
  var HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
  var BAD_PATH_CHARS = /[\s"'<>()\\]/;

  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  function trimmed(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function isPlaceholder(text) {
    return PLACEHOLDERS.indexOf(text.toLowerCase()) !== -1;
  }

  function luminance(hex) {
    if (hex.length === 4) {
      hex = '#' + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2) + hex.charAt(3) + hex.charAt(3);
    }
    var sum = 0;
    var weights = [0.2126, 0.7152, 0.0722];
    for (var i = 0; i < 3; i++) {
      var c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
      sum += weights[i] * (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    }
    return sum;
  }

  // Each rule takes a trimmed, non-empty string and says whether it is usable.
  function isCopy(text) {
    return !isPlaceholder(text);
  }

  function isColor(text) {
    return HEX_COLOR.test(text) && luminance(text) <= MAX_LUMINANCE;
  }

  function isExitUrl(text) {
    return HTTP_URL.test(text);
  }

  function isImagePath(text) {
    if (isPlaceholder(text)) {
      return false;
    }
    if (HTTP_URL.test(text)) {
      return true;
    }
    return !HAS_SCHEME.test(text) && text.slice(0, 2) !== '//' && !BAD_PATH_CHARS.test(text);
  }

  // 'ok', 'empty' (not a string, or blank) or 'invalid'.
  function judge(value, rule) {
    var text = trimmed(value);
    if (text === '') {
      return 'empty';
    }
    return rule(text) ? 'ok' : 'invalid';
  }

  Banner.validateOffer = function (offer) {
    var input = isObject(offer) ? offer : {};
    var defaults = Banner.OFFER_DEFAULTS;
    var out = {};
    var problems = [];

    function report(field, reason, used) {
      problems.push({ field: field, reason: reason, value: input[field], used: used });
    }

    // Keeps a valid value (trimmed); otherwise uses fallback and reports why.
    function field(key, rule, fallback) {
      var verdict = judge(input[key], rule);
      if (verdict === 'ok') {
        out[key] = trimmed(input[key]);
      } else {
        out[key] = fallback;
        report(key, verdict, fallback);
      }
    }

    var origin = judge(input.originCity, isCopy);
    var destination = judge(input.destinationCity, isCopy);
    var paired = origin === 'ok' && destination === 'ok';
    var cities = [['originCity', origin], ['destinationCity', destination]];
    for (var i = 0; i < cities.length; i++) {
      var key = cities[i][0];
      if (paired) {
        out[key] = trimmed(input[key]);
      } else {
        out[key] = '';
        report(key, cities[i][1] === 'ok' ? 'unpaired' : cities[i][1], '');
      }
    }

    field('headline', isCopy, defaults.headline);
    field('priceText', isCopy, '');
    field('travelPeriod', isCopy, '');
    field('cta', isCopy, defaults.cta);
    field('imageUrl', isImagePath, '');
    field('backgroundColor', isColor, defaults.backgroundColor);
    field('exitUrl', isExitUrl, defaults.exitUrl);

    // Optional: absent or blank is fine and has no problem; anything else unusable is reported.
    var badge = input.badge;
    if (badge !== undefined && badge !== null) {
      var verdict = judge(badge, isCopy);
      if (verdict === 'ok') {
        out.badge = trimmed(badge);
      } else if (typeof badge !== 'string' || verdict === 'invalid') {
        report('badge', 'invalid', '');
      }
    }

    return { offer: out, problems: problems };
  };
})();
