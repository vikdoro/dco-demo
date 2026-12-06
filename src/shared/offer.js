// Turns Studio's dynamicContent into a flat offer object for the banner code.
// This is the only file that knows the feed's field names.
var Banner = Banner || {};

Banner.FEED_NAME = 'Vela_Air_Offers';

(function () {
  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function url(field) {
    return isObject(field) ? text(field.Url) : '';
  }

  Banner.readOffer = function (dynamicContent) {
    if (!isObject(dynamicContent)) {
      throw new TypeError('readOffer: dynamicContent must be an object');
    }
    var rows = dynamicContent[Banner.FEED_NAME];
    if (!Array.isArray(rows)) {
      throw new TypeError('readOffer: dynamicContent.' + Banner.FEED_NAME + ' must be an array');
    }
    var row = rows[0];
    if (!isObject(row)) {
      throw new TypeError('readOffer: ' + Banner.FEED_NAME + ' has no row 0 object');
    }

    var offer = {
      originCity: text(row.Origin_City),
      destinationCity: text(row.Destination_City),
      headline: text(row.Headline),
      priceText: text(row.Price_Text),
      travelPeriod: text(row.Travel_Period),
      cta: text(row.CTA),
      imageUrl: url(row.Destination_Image),
      backgroundColor: text(row.Background_Color),
      exitUrl: url(row.Exit_URL)
    };
    var badge = text(row.Badge);
    if (badge !== '') {
      offer.badge = badge;
    }
    return offer;
  };
})();
