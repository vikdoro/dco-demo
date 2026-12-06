// Demo only: picks which mock-feed row the banner shows, from the page's query
// string (?row=de). In Studio the ad server makes this choice for each viewer.
// Also demo only: ?image=fail points the shown row's image at a file that does not exist, so
// the demo page can show the no-image fallback. It is simulated; a real feed never does this.
// Pure functions: they read only their arguments and the settings below.
var Banner = Banner || {};

Banner.ROW_KEYS = { en: 0, de: 1, hu: 2, broken: 3 }; // ?row= value -> sheet index. Add a market or test row here.
Banner.DEFAULT_ROW_KEY = 'en';
Banner.SIMULATED_IMAGES = { fail: 'images/simulated-failure.svg' }; // ?image= value -> image URL; the file never exists

(function () {
  var hasOwn = Object.prototype.hasOwnProperty;

  // Decodes a query name or value like a form does: + is a space, then %XX.
  // Returns null when the encoding is malformed.
  function decode(part) {
    try {
      return decodeURIComponent(part.replace(/\+/g, ' '));
    } catch (e) {
      return null;
    }
  }

  // The value of the first parameter called name in the query string, lowercased.
  // null when there is none, or when its value cannot be decoded.
  function paramValue(search, name) {
    if (typeof search !== 'string') {
      return null;
    }
    if (search.charAt(0) === '?') {
      search = search.slice(1);
    }
    var pieces = search.split('&');
    for (var i = 0; i < pieces.length; i++) {
      if (pieces[i] === '') {
        continue;
      }
      var eq = pieces[i].indexOf('=');
      var piece = decode(eq === -1 ? pieces[i] : pieces[i].slice(0, eq));
      if (piece !== name) {
        continue;
      }
      var value = decode(eq === -1 ? '' : pieces[i].slice(eq + 1));
      return value === null ? null : value.toLowerCase();
    }
    return null;
  }

  // The table's index for a key, or -1 when the key is not an own entry
  // or its index is not a row of rows.
  function indexFor(key, rows) {
    if (typeof key !== 'string' || !hasOwn.call(Banner.ROW_KEYS, key)) {
      return -1;
    }
    var index = Banner.ROW_KEYS[key];
    if (typeof index !== 'number' || index % 1 !== 0 || index < 0 || index >= rows.length) {
      return -1;
    }
    return index;
  }

  // Index of the chosen row; the default key's index when the choice is
  // unknown or not in rows; -1 when rows has no default row either.
  function selectedIndex(search, rows) {
    if (!Array.isArray(rows)) {
      throw new TypeError('row: rows must be an array');
    }
    var index = indexFor(paramValue(search, 'row'), rows);
    return index === -1 ? indexFor(Banner.DEFAULT_ROW_KEY, rows) : index;
  }

  // The row the demo shows for this query string: rows[i], or undefined.
  Banner.selectRow = function (search, rows) {
    var index = selectedIndex(search, rows);
    return index === -1 ? undefined : rows[index];
  };

  // A new array: the selected row first, the others after in their original
  // order. Same row objects; rows itself is not changed.
  Banner.selectedRowFirst = function (search, rows) {
    var index = selectedIndex(search, rows);
    var result = [];
    if (index !== -1) {
      result.push(rows[index]);
    }
    for (var i = 0; i < rows.length; i++) {
      if (i !== index) {
        result.push(rows[i]);
      }
    }
    return result;
  };

  // A new array like rows, except that with ?image=<mode> (a key of SIMULATED_IMAGES) row 0 is a
  // copy whose Destination_Image.Url is the simulated URL. No other row or object is changed.
  Banner.withSimulatedImage = function (search, rows) {
    if (!Array.isArray(rows)) {
      throw new TypeError('row: rows must be an array');
    }
    var result = [];
    for (var i = 0; i < rows.length; i++) {
      result.push(rows[i]);
    }
    var mode = paramValue(search, 'image');
    var table = Banner.SIMULATED_IMAGES;
    if (mode === null || table === null || typeof table !== 'object' || !hasOwn.call(table, mode) ||
        typeof table[mode] !== 'string' || table[mode] === '') {
      return result;
    }
    var first = result[0];
    if (first === null || typeof first !== 'object' || Array.isArray(first)) {
      return result;
    }
    var old = first.Destination_Image;
    var image = {};
    var key;
    if (old !== null && typeof old === 'object' && !Array.isArray(old)) {
      for (key in old) {
        if (hasOwn.call(old, key)) {
          image[key] = old[key];
        }
      }
    }
    image.Url = table[mode];
    var copy = {};
    for (key in first) {
      if (hasOwn.call(first, key)) {
        copy[key] = first[key];
      }
    }
    copy.Destination_Image = image;
    result[0] = copy;
    return result;
  };
})();
