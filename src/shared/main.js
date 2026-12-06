// The banner's start code: once startup completes, bind the offer, attach the exit
// and reveal once the image has loaded, failed or timed out.
var Banner = Banner || {};

(function () {
  Banner.whenReady(function () {
    var root = document.getElementById('banner');
    var offer = Banner.readOffer(dynamicContent);
    Banner.bindOffer(root, offer);
    Banner.attachExit(root, offer.exitUrl);
    Banner.preloadImage(offer.imageUrl, Banner.IMAGE_TIMEOUT_MS, function (ok) {
      if (!ok) {
        root.classList.add('no-image');
      }
      root.classList.add('is-ready');
      Banner.animate(root);
    });
  });
})();
