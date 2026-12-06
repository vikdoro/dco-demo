// Turns Studio's dynamicContent into a flat offer object for the banner code.
// This is the only file that knows the feed's field names. It never throws and
// does no validation: a missing feed or row 0 gives the empty offer (every key
// ''), and odd values pass through as read for Banner.validateOffer to judge.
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

  function emptyOffer() {
    return {
      originCity: '',
      destinationCity: '',
      headline: '',
      priceText: '',
      travelPeriod: '',
      cta: '',
      imageUrl: '',
      backgroundColor: '',
      exitUrl: ''
    };
  }

  Banner.readOffer = function (dynamicContent) {
    var rows = isObject(dynamicContent) ? dynamicContent[Banner.FEED_NAME] : null;
    var row = Array.isArray(rows) ? rows[0] : null;
    if (!isObject(row)) {
      return emptyOffer();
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
