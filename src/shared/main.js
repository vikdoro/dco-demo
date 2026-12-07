// The banner's start code: once startup completes, read and validate the offer,
// bind it, fit the text to its boxes, attach the exit and reveal once the image has
// loaded, failed or timed out. Banner.offerProblems holds what the validator changed
// and Banner.fitProblems the text that does not fit even at its smallest size, for
// the demo page.
var Banner = Banner || {};

(function () {
  Banner.whenReady(function () {
    var root = document.getElementById('banner');
    var content = typeof dynamicContent === 'undefined' ? null : dynamicContent;
    var result = Banner.validateOffer(Banner.readOffer(content));
    var offer = result.offer;
    Banner.offerProblems = result.problems;
    if (result.problems.length > 0 && typeof console !== 'undefined' && console && typeof console.warn === 'function') {
      console.warn('Vela Air banner: feed problems', result.problems);
    }
    Banner.bindOffer(root, offer);
    Banner.fitProblems = Banner.fitAll(root);
    if (Banner.fitProblems.length > 0 && typeof console !== 'undefined' && console && typeof console.warn === 'function') {
      console.warn('Vela Air banner: text does not fit', Banner.fitProblems);
    }
    Banner.attachExit(root, offer.exitUrl);
    Banner.preloadImage(offer.imageUrl, Banner.IMAGE_TIMEOUT_MS, function (ok, reason) {
      Banner.mark('image-' + reason);
      if (!ok) {
        root.classList.add('no-image');
      }
      root.classList.add('is-ready');
      Banner.mark('revealed');
      Banner.animate(root);
    });
  });
})();
