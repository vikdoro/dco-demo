// The banner's start code: once startup completes, bind the offer, attach the exit
// and reveal.
var Banner = Banner || {};

(function () {
  Banner.whenReady(function () {
    var root = document.getElementById('banner');
    var offer = Banner.readOffer(dynamicContent);
    Banner.bindOffer(root, offer);
    Banner.attachExit(root, offer.exitUrl);
    root.classList.add('is-ready');
  });
})();
