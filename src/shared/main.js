// The banner's start code: once startup completes, bind the offer and reveal.
var Banner = Banner || {};

(function () {
  Banner.whenReady(function () {
    var root = document.getElementById('banner');
    Banner.bindOffer(root, Banner.readOffer(dynamicContent));
    root.classList.add('is-ready');
  });
})();
