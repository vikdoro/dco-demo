// The banner's animation: a GSAP timeline in three frames (destination and route,
// price, travel period and badge, CTA end frame). The frame timings are data, kept apart
// from the GSAP calls, so they can be checked without a browser. Every tween is a
// "from" tween, so the CSS layout is always the end frame and a banner whose GSAP
// failed to load simply shows it.
var Banner = Banner || {};

(function () {
  // start: seconds from the start of the timeline. at: seconds from the frame's start.
  // from: the values the element animates from. It always animates to its CSS layout.
  Banner.FRAMES = [
    {
      name: 'destination',
      start: 0,
      tweens: [
        { target: '.scene', at: 0, duration: 0.8, from: { opacity: 0 }, ease: 'power1.out' },
        { target: '.scene', at: 0, duration: 2.5, from: { scale: 1.08 }, ease: 'power1.out' },
        { target: '.route', at: 0.4, duration: 0.5, from: { opacity: 0, y: -8 }, ease: 'power2.out' },
        { target: '.headline', at: 0.8, duration: 0.6, from: { opacity: 0, y: 12 }, ease: 'power2.out' }
      ]
    },
    {
      name: 'offer',
      start: 2.5,
      tweens: [
        { target: '.price', at: 0, duration: 0.5, from: { opacity: 0, x: -16 }, ease: 'power2.out' },
        { target: '.period', at: 0.2, duration: 0.5, from: { opacity: 0, x: -16 }, ease: 'power2.out' },
        { target: '.badge', at: 0.4, duration: 0.5, from: { opacity: 0, x: 16 }, ease: 'power2.out' }
      ]
    },
    {
      name: 'cta',
      start: 5,
      tweens: [
        { target: '.cta', at: 0, duration: 0.6, from: { opacity: 0, scale: 0.6 }, ease: 'back.out(2)' }
      ]
    }
  ];

  // The timeline that is playing, or null. Kept here, not on Banner.
  var current = null;

  // Returns the total length in seconds: the latest end of any tween, or 0 when there
  // are none. Throws a TypeError if frames is not an array.
  Banner.timelineDuration = function (frames) {
    if (!Array.isArray(frames)) {
      throw new TypeError('timelineDuration: frames must be an array');
    }
    var total = 0;
    for (var i = 0; i < frames.length; i++) {
      var tweens = frames[i].tweens;
      for (var j = 0; j < tweens.length; j++) {
        var end = frames[i].start + tweens[j].at + tweens[j].duration;
        if (end > total) {
          total = end;
        }
      }
    }
    return total;
  };

  // Returns the new timeline. It does not play it: a new GSAP timeline plays on its
  // own from the next tick. gsap and root are parameters so a stand-in can replace
  // them. Every GSAP call is a method call (gsap.timeline(), tl.from(), tl.addLabel()):
  // the Timeline methods use this, and a detached tl.from silently adds the tween to
  // GSAP's global timeline instead. Targets that root does not contain are skipped.
  Banner.buildTimeline = function (gsap, root, frames) {
    if (gsap === null || typeof gsap !== 'object' || typeof gsap.timeline !== 'function') {
      throw new TypeError('buildTimeline: gsap must be an object with a timeline function');
    }
    if (root === null || typeof root !== 'object' || typeof root.querySelector !== 'function') {
      throw new TypeError('buildTimeline: root must be an element');
    }
    if (!Array.isArray(frames)) {
      throw new TypeError('buildTimeline: frames must be an array');
    }

    var tl = gsap.timeline();
    for (var i = 0; i < frames.length; i++) {
      var frame = frames[i];
      tl.addLabel(frame.name, frame.start);
      for (var j = 0; j < frame.tweens.length; j++) {
        var tween = frame.tweens[j];
        var el = root.querySelector(tween.target);
        if (el === null) {
          continue;
        }
        // GSAP writes into the vars it is given, so each tween gets its own copy.
        var vars = {};
        for (var key in tween.from) {
          if (Object.prototype.hasOwnProperty.call(tween.from, key)) {
            vars[key] = tween.from[key];
          }
        }
        vars.duration = tween.duration;
        vars.ease = tween.ease;
        tl.from(el, vars, frame.start + tween.at);
      }
    }
    return tl;
  };

  // Adds step to the timing log. Banner.mark is startup.js's, read at call time.
  function mark(step) {
    if (typeof Banner.mark === 'function') {
      Banner.mark(step);
    }
  }

  // Returns true if the animation was built, false if GSAP is missing (the banner then
  // stays in its static CSS layout, which is the end frame). gsap is read from the
  // global at call time, like Enabler in exit.js. A bad root throws a TypeError.
  Banner.animate = function (root) {
    if (typeof gsap === 'undefined' || gsap === null || typeof gsap !== 'object' ||
        typeof gsap.timeline !== 'function') {
      return false;
    }
    // A from tween takes the element's current values as its end values, so an earlier
    // timeline is finished and killed first, or the new one would end half-way.
    if (current !== null) {
      current.progress(1);
      current.kill();
    }
    current = Banner.buildTimeline(gsap, root, Banner.FRAMES);
    if (typeof current.eventCallback === 'function') {
      current.eventCallback('onComplete', function () {
        mark('complete');
      });
    }
    return true;
  };

  // Plays the animation again from the start. Returns false if there is none. The timing log is
  // first cut back to its last 'revealed' entry, so replays do not make it grow.
  Banner.replay = function () {
    if (current === null) {
      return false;
    }
    if (Array.isArray(Banner.timings)) {
      for (var i = Banner.timings.length - 1; i >= 0; i--) {
        if (Banner.timings[i].step === 'revealed') {
          Banner.timings.length = i + 1;
          break;
        }
      }
    }
    mark('replay');
    current.restart();
    return true;
  };
})();
