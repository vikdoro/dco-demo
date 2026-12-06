// Demo only: picks which mock-feed row the banner shows, from the page's query
// string (?row=de). In Studio the ad server makes this choice for each viewer.
// Pure functions: they read only their arguments and the two settings below.
var Banner = Banner || {};

Banner.ROW_KEYS = { en: 0, de: 1, hu: 2, broken: 3 }; // ?row= value -> sheet index. Add a market or test row here.
Banner.DEFAULT_ROW_KEY = 'en';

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

  // The value of the first row parameter in the query string, lowercased.
  // null when there is none, or when its value cannot be decoded.
  function rowValue(search) {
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
      var name = decode(eq === -1 ? pieces[i] : pieces[i].slice(0, eq));
      if (name !== 'row') {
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
    var index = indexFor(rowValue(search), rows);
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
})();
