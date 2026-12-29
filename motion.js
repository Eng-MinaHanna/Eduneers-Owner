/* Eduneers motion — professional polish only (2026-12-29).
   Transform/opacity, ease-out, interruptible, on user action only.
   No scroll-coupled animation, no magnetic pointer tracking, no
   KPI count-ups (numbers stay put and readable). Safe if the GSAP
   CDN fails: the site works fully without it. Reduced motion: off. */
(function () {
  "use strict";
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  function ready(fn) { document.readyState !== "loading" ? fn() : document.addEventListener("DOMContentLoaded", fn); }
  ready(function () {
    var G = window.gsap; if (!G) return;
    /* rAF-driven ticker follows the display refresh rate; no fps cap. */
    var EASE = "expo.out";
    /* Tab switch: brief opacity settle on the visible pane. */
    document.addEventListener("click", function (ev) {
      var tab = ev.target.closest && ev.target.closest(".tab,.top-tab,.tab-item,.mode");
      if (!tab) return;
      requestAnimationFrame(function () {
        var pane = document.querySelector(".view-section:not([hidden])") || document.querySelector("main");
        if (pane) G.fromTo(pane, { opacity: .55 }, { opacity: 1, duration: .16, ease: EASE, overwrite: "auto", clearProps: "opacity" });
      });
    }, true);
    /* Popup / drawer: small ease-out settle, no overshoot. */
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          var pop = n.matches && n.matches(".center-card,.login-card,.sheet-setup,.sidebar")
            ? n : (n.querySelector && n.querySelector(".center-card,.login-card,.sheet-setup"));
          if (pop) G.fromTo(pop, { opacity: 0, scale: .985, y: 6 },
            { opacity: 1, scale: 1, y: 0, duration: .22, ease: EASE, overwrite: "auto", clearProps: "transform,opacity" });
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
    /* Details accordion: fade the revealed body in. */
    document.querySelectorAll("details").forEach(function (d) {
      d.addEventListener("toggle", function () {
        if (!d.open) return;
        var c = d.querySelector(":scope>*:not(summary)");
        if (c) G.fromTo(c, { opacity: 0, y: -4 }, { opacity: 1, y: 0, duration: .2, ease: EASE, overwrite: "auto", clearProps: "transform,opacity" });
      });
    });
  });
})();
