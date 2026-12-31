/* KanopAI motion: transitions between graphs and pages of the Explorer.
   A plain script, loaded by index.html before the app: it watches history.pushState and replaceState and animates
   the DOM with the Web Animations API, without touching the React code.
   Choosing another element in the same graph: the map keeps its place (circles glide if the layout moves) and the
   right-hand panel fades in with its new content.
   Off for one browser: localStorage.setItem("kanopai-motion", "off"); back on: removeItem("kanopai-motion"). */
(function () {
  "use strict";
  var off = false;
  try { off = localStorage.getItem("kanopai-motion") === "off"; } catch (e) {}
  if (off || !window.history || !Element.prototype.animate) return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");

  // Explorer address keys that change what graph or element is shown. Search, width, links, filters: no motion.
  var KEYS = ["dans", "choix", "application", "component", "fil", "voir", "point", "masque"];
  var EASE = "cubic-bezier(.2,.8,.2,1)";
  // Same map, new layout: grouping (Aucun, Familles, Étages, Boucles, Genre), width, depth, links, certainty,
  // and the graphs shown (Code, Écrans, Processus, Règles et documents).
  // Each circle (data-circle) and its label glide from their old place to the new one.
  var MORPH = ["regrouper", "largeur", "depth", "liens", "certitude", "masque"];
  var MORPH_MS = 520;
  var MOTIONS = {
    "zoom-in":  { kf: [{ opacity: 0, transform: "scale(.94)" }, { opacity: 1, transform: "none" }], ms: 340 },
    "zoom-out": { kf: [{ opacity: 0, transform: "scale(1.05)" }, { opacity: 1, transform: "none" }], ms: 340 },
    "slide-next": { kf: [{ opacity: 0, transform: "translateX(32px)" }, { opacity: 1, transform: "none" }], ms: 300 },
    "slide-prev": { kf: [{ opacity: 0, transform: "translateX(-32px)" }, { opacity: 1, transform: "none" }], ms: 300 },
    "thread-next": { kf: [{ opacity: 0, transform: "translateX(18px) scale(.98)" }, { opacity: 1, transform: "none" }], ms: 360 },
    "thread-prev": { kf: [{ opacity: 0, transform: "translateX(-18px) scale(.98)" }, { opacity: 1, transform: "none" }], ms: 360 },
    "layer-show": { kf: [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], ms: 360 },
    "layer-hide": { kf: [{ opacity: 0, transform: "scale(1.03)" }, { opacity: 1, transform: "none" }], ms: 320 },
    "fade": { kf: [{ opacity: 0 }, { opacity: 1 }], ms: 220 }
  };

  var last = new URL(location.href);
  var running = null;

  function depth(p) { return p.replace(/\/+$/, "").split("/").length; }
  function section(p) { return p.replace(/\/+$/, "").split("/")[2] || ""; }
  function all(u, k) { return u.searchParams.getAll(k).join("\u0000"); }

  function kindOf(a, b) {
    if (a.pathname !== b.pathname) {
      // another section of the app (Explorer, Vues, Hub...): side by side; deeper in one section: zoom.
      if (section(a.pathname) !== section(b.pathname)) return "slide-next";
      var da = depth(a.pathname), db = depth(b.pathname);
      if (db > da) return "zoom-in";
      if (db < da) return "zoom-out";
      return "slide-next";
    }
    var na = a.searchParams.getAll("dans").length, nb = b.searchParams.getAll("dans").length;
    if (nb > na) return "zoom-in";
    if (nb < na) return "zoom-out";
    if (all(a, "dans") !== all(b, "dans")) return "slide-next";
    var fa = a.searchParams.getAll("fil").length, fb = b.searchParams.getAll("fil").length;
    if (all(a, "fil") !== all(b, "fil")) return fb >= fa ? "thread-next" : "thread-prev";
    if (all(a, "application") !== all(b, "application") || all(a, "component") !== all(b, "component") ||
        all(a, "choix") !== all(b, "choix") || all(a, "point") !== all(b, "point")) return "select";
    for (var i = 0; i < MORPH.length; i++) if (all(a, MORPH[i]) !== all(b, MORPH[i])) return "morph";
    if (all(a, "voir") !== all(b, "voir")) return "fade";
    return null;
  }

  // Exit at once (the old content fades and moves away), then enter when the new content has arrived:
  // the Explorer loads a graph after the address changes, so the enter waits for the page to settle
  // (no change in the container for QUIET ms), at most MAXWAIT ms.
  var EXIT = {
    "zoom-in": "scale(1.04)", "zoom-out": "scale(.97)", "slide-next": "translateX(-24px)", "slide-prev": "translateX(24px)",
    "thread-next": "translateX(-12px)", "thread-prev": "translateX(12px)",
    "layer-show": "scale(1.02)", "layer-hide": "scale(.98)", "fade": "none"
  };
  var QUIET = 120, MAXWAIT = 1200;
  var exitAnim = null, observer = null, quietTimer = null, maxTimer = null;

  function target() {
    return document.querySelector("main.kt-main") || document.querySelector("main") || document.querySelector(".kt-board");
  }
  function clearWait() {
    if (observer) { observer.disconnect(); observer = null; }
    clearTimeout(quietTimer); clearTimeout(maxTimer);
  }
  function enter(el, kind) {
    clearWait();
    if (exitAnim) { try { exitAnim.cancel(); } catch (e) {} exitAnim = null; }
    var m = MOTIONS[kind];
    running = el.animate(m.kf, { duration: m.ms, easing: EASE, fill: "backwards" });
    running.onfinish = running.oncancel = function () { running = null; };
  }
  function play(kind) {
    if (!kind || (reduce && reduce.matches) || document.hidden) return;
    var el = target();
    if (!el) return;
    clearWait();
    if (running) { try { running.cancel(); } catch (e) {} running = null; }
    if (exitAnim) { try { exitAnim.cancel(); } catch (e) {} }
    exitAnim = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0.12, transform: EXIT[kind] }],
      { duration: 140, easing: "ease-in", fill: "forwards" });
    var settle = function () { clearTimeout(quietTimer); quietTimer = setTimeout(function () { enter(el, kind); }, QUIET); };
    observer = new MutationObserver(settle);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    settle();
    maxTimer = setTimeout(function () { enter(el, kind); }, MAXWAIT);
  }

  var TR = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)(?:\s*scale\(\s*(-?[\d.]+)\s*\))?/;
  function mapSvg() {
    var best = null, area = 0, list = document.querySelectorAll("main svg");
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect(), a = r.width * r.height;
      if (a > area) { area = a; best = list[i]; }
    }
    return best;
  }
  function keyOf(g) {
    var c = g.getAttribute("data-circle");
    if (c) return "c:" + c;
    if (g.closest("[data-circle]")) return null;
    if (g.parentNode && g.parentNode.tagName && g.parentNode.tagName.toLowerCase() === "svg") return "root";
    var kids = g.children;
    if (!kids.length) return null;
    for (var i = 0; i < kids.length; i++) if (kids[i].tagName.toLowerCase() !== "text") return null;
    return "l:" + g.textContent;
  }
  function snapshot(svg) {
    var out = {}, list = svg.querySelectorAll("g[transform]");
    for (var i = 0; i < list.length; i++) {
      var g = list[i], k = keyOf(g);
      if (!k) continue;
      var m = TR.exec(g.getAttribute("transform") || "");
      if (m) out[k] = [parseFloat(m[1]), parseFloat(m[2]), m[3] === undefined ? 1 : parseFloat(m[3])];
    }
    return out;
  }
  // FLIP without a flash: the MutationObserver callback runs after React's commit and before the browser
  // paints, so each moved circle starts from where it was SHOWN (its old place, or mid-flight) in the same frame.
  function shownAt(g, k, cur) {
    if (g.getAnimations && g.getAnimations().length) {
      var t = getComputedStyle(g).transform, m = /matrix\(([^)]+)\)/.exec(t || "");
      if (m) { var v = m[1].split(",").map(parseFloat); return [v[4], v[5], v[0]]; }
    }
    return cur[k] || null;
  }
  function moveOne(g, cur, fresh) {
    var k = keyOf(g);
    if (!k) return;
    var m = TR.exec(g.getAttribute("transform") || "");
    if (!m) return;
    var to = [parseFloat(m[1]), parseFloat(m[2]), m[3] === undefined ? 1 : parseFloat(m[3])];
    var from = shownAt(g, k, cur);
    cur[k] = to;
    if (!from) {
      if (fresh) g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: MORPH_MS * 0.45, easing: "ease-out", fill: "backwards" });
      return;
    }
    if (Math.abs(from[0] - to[0]) < 0.5 && Math.abs(from[1] - to[1]) < 0.5 && Math.abs(from[2] - to[2]) < 0.01) return;
    g.getAnimations().forEach(function (a) { a.cancel(); });
    g.animate([{ transform: "translate(" + from[0] + "px," + from[1] + "px) scale(" + from[2] + ")" },
               { transform: "translate(" + to[0] + "px," + to[1] + "px) scale(" + to[2] + ")" }],
              { duration: MORPH_MS, easing: EASE });
  }
  // A circle, label or link that leaves fades out from where it was: a short-lived copy, never clickable.
  function ghost(node, parent) {
    if (node.nodeType !== 1) return;
    var tag = node.tagName.toLowerCase();
    var keyed = tag === "g" && node.hasAttribute("transform") && keyOf(node);
    var link = tag === "path" || (tag === "g" && node.querySelector && node.querySelector("path"));
    if (!keyed && !link) return;
    var c = node.cloneNode(true);
    c.removeAttribute("data-circle"); c.removeAttribute("role"); c.removeAttribute("tabindex");
    c.setAttribute("aria-hidden", "true");
    c.setAttribute("data-km-ghost", "");
    c.style.pointerEvents = "none";
    parent.appendChild(c);
    var a = c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-in", fill: "forwards" });
    a.onfinish = a.oncancel = function () { if (c.parentNode) c.parentNode.removeChild(c); };
  }
  function fadeLinks(root, done) {
    var paths = root.querySelectorAll ? root.querySelectorAll("path") : [];
    for (var j = 0; j < paths.length; j++) {
      var p = paths[j].parentNode;
      if (!p || p.closest("[data-circle]") || done.indexOf(p) >= 0) continue;
      done.push(p);
      p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: MORPH_MS * 0.55, easing: "ease-out", fill: "backwards" });
    }
  }
  function playMorph(before) {
    if ((reduce && reduce.matches) || document.hidden) return;
    var svg = mapSvg();
    if (!svg) return;
    clearWait();
    var cur = before, faded = [], first = true;
    var host = svg.parentNode || svg;
    observer = new MutationObserver(function (records) {
      var seen = [];
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.type === "attributes" && r.target.tagName && r.target.tagName.toLowerCase() === "g") {
          if (seen.indexOf(r.target) < 0) seen.push(r.target);
        } else if (r.type === "childList") {
          for (var a = 0; a < r.addedNodes.length; a++) {
            var n = r.addedNodes[a];
            if (n.nodeType !== 1 || n.hasAttribute("data-km-ghost")) continue;
            if (n.matches && n.matches("g[transform]") && seen.indexOf(n) < 0) seen.push(n);
            var inner = n.querySelectorAll ? n.querySelectorAll("g[transform]") : [];
            for (var b = 0; b < inner.length; b++) if (seen.indexOf(inner[b]) < 0) seen.push(inner[b]);
          }
        }
      }
      for (var s2 = 0; s2 < seen.length; s2++) moveOne(seen[s2], cur, true);
      for (var e = 0; e < records.length; e++) {
        var rec = records[e];
        if (rec.type !== "childList" || !rec.removedNodes.length || !rec.target.isConnected) continue;
        for (var f = 0; f < rec.removedNodes.length; f++) {
          var rn = rec.removedNodes[f];
          if (rn.nodeType === 1 && !rn.hasAttribute("data-km-ghost")) ghost(rn, rec.target);
        }
      }
      if (first) { fadeLinks(svg, faded); first = false; }
      for (var c = 0; c < records.length; c++) {
        if (records[c].type !== "childList") continue;
        for (var d = 0; d < records[c].addedNodes.length; d++) {
          var an = records[c].addedNodes[d];
          if (an.nodeType === 1 && !an.hasAttribute("data-km-ghost")) fadeLinks(an.tagName.toLowerCase() === "path" ? an.parentNode : an, faded);
        }
      }
      clearTimeout(quietTimer);
      quietTimer = setTimeout(clearWait, 500);
    });
    observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["transform"] });
    maxTimer = setTimeout(clearWait, MAXWAIT + 600);
  }

  // Another element chosen in the same graph: the map keeps its place (circles glide if the layout moves),
  // and the right-hand panel brings in its new content (fade and a short slide) once React has rendered it.
  var panelObs = null, panelQuiet = null, panelMax = null;
  function rightPanel() {
    var list = document.querySelectorAll("main aside.kt-sheet, aside.kt-sheet"), best = null, x = -1;
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left > x) { x = r.left; best = list[i]; }
    }
    return best;
  }
  function stopPanel() {
    if (panelObs) { panelObs.disconnect(); panelObs = null; }
    clearTimeout(panelQuiet); clearTimeout(panelMax);
  }
  function playPanel() {
    if ((reduce && reduce.matches) || document.hidden) return;
    var host = target();
    if (!host) return;
    stopPanel();
    var mutated = false;
    function go() {
      var seen = mutated;
      stopPanel();
      if (!seen) return;
      var p = rightPanel();
      if (!p) return;
      p.animate([{ opacity: 0, transform: "translateX(18px)" }, { opacity: 1, transform: "none" }],
        { duration: 300, easing: EASE, fill: "backwards" });
    }
    panelObs = new MutationObserver(function () {
      mutated = true;
      clearTimeout(panelQuiet);
      panelQuiet = setTimeout(go, 90);
    });
    panelObs.observe(host, { childList: true, subtree: true, characterData: true });
    panelMax = setTimeout(go, 800);
  }

  function changed(nextHref, before) {
    var next;
    try { next = new URL(nextHref, location.href); } catch (e) { return; }
    var kind = kindOf(last, next);
    last = next;
    if (kind === "morph") { if (before) playMorph(before); return; }
    if (kind === "select") { if (before) playMorph(before); playPanel(); return; }
    play(kind);
  }

  ["pushState", "replaceState"].forEach(function (name) {
    var orig = history[name];
    history[name] = function (state, title, url) {
      var before = null;
      if (url !== undefined && url !== null) {
        try {
          var nx = new URL(String(url), location.href);
          var kk = kindOf(last, nx); if (kk === "morph" || kk === "select") { var svg = mapSvg(); if (svg) before = snapshot(svg); }
        } catch (e) {}
      }
      var r = orig.apply(this, arguments);
      if (url !== undefined && url !== null) changed(String(url), before); else last = new URL(location.href);
      return r;
    };
  });
  window.addEventListener("popstate", function () { changed(location.href, null); });
})();
