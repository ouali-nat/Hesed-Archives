(function () {
  "use strict";
  var MIN_LOADING_MS = 1000, FADE_MS = 360;
  var states = new WeakMap();
  function makeLoader(container) {
    var loader = document.createElement("div");
    loader.className = "hesed-ad-loading-indicator";
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-label", "Chargement de la publicité");
    loader.innerHTML = '<span class="hesed-ad-loading-orbit" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
    container.appendChild(loader);
    return loader;
  }
  function waitForImage(img) {
    if (!img || img.tagName !== "IMG" || img.complete) return Promise.resolve();
    return new Promise(function (resolve) {
      var done = function () { resolve(); };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      window.setTimeout(done, 12000);
    });
  }
  function waitForImages(nodes) {
    var images = [];
    Array.prototype.forEach.call(nodes || [], function (node) {
      if (!node || node.nodeType !== 1) return;
      if (node.matches && node.matches("img")) images.push(node);
      if (node.querySelectorAll) images = images.concat(Array.prototype.slice.call(node.querySelectorAll("img")));
    });
    return Promise.all(images.map(waitForImage));
  }
  function prepareSlot(slot) {
    if (states.has(slot)) return;
    var state = { oldLayer: null, loader: null, timer: null, minHeight: null };
    states.set(slot, state);
    function clearTransition() {
      if (state.timer) window.clearTimeout(state.timer);
      state.timer = null;
      [state.oldLayer, state.loader].forEach(function (node) {
        if (node && node.parentNode) node.parentNode.removeChild(node);
      });
      state.oldLayer = null; state.loader = null;
      slot.classList.remove("hesed-ad-transition-active");
      if (state.minHeight !== null) { slot.style.minHeight = state.minHeight; state.minHeight = null; }
    }
    function preserveOldContent(node) {
      if (!node || node.nodeType !== 1 || node.classList.contains("hesed-ad-transition-layer")) return;
      clearTransition();
      var rect = slot.getBoundingClientRect();
      state.minHeight = slot.style.minHeight;
      if (rect.height > 0) slot.style.minHeight = Math.ceil(rect.height) + "px";
      state.oldLayer = node.cloneNode(true);
      state.oldLayer.classList.add("hesed-ad-transition-layer");
      state.oldLayer.setAttribute("aria-hidden", "true");
      state.oldLayer.setAttribute("inert", "");
      state.oldLayer.removeAttribute("id");
      state.oldLayer.querySelectorAll("[id]").forEach(function (el) { el.removeAttribute("id"); });
      slot.classList.add("hesed-ad-transition-active");
      slot.appendChild(state.oldLayer);
      state.loader = makeLoader(slot);
    }
    function revealNewContent(nodes) {
      var fresh = Array.prototype.filter.call(nodes || [], function (node) {
        return node && node.nodeType === 1 && !node.classList.contains("hesed-ad-transition-layer") &&
          !node.classList.contains("hesed-ad-loading-indicator");
      });
      if (!fresh.length || !state.oldLayer) return;
      fresh.forEach(function (node) { node.classList.add("hesed-ad-content-pending"); node.setAttribute("aria-busy", "true"); });
      Promise.all([waitForImages(fresh), new Promise(function (resolve) { window.setTimeout(resolve, MIN_LOADING_MS); })]).then(function () {
        fresh.forEach(function (node) {
          node.classList.remove("hesed-ad-content-pending");
          node.classList.add("hesed-ad-crossfade-in");
          node.removeAttribute("aria-busy");
        });
        if (state.oldLayer) state.oldLayer.classList.add("is-leaving");
        if (state.loader) state.loader.classList.add("is-leaving");
        state.timer = window.setTimeout(clearTransition, FADE_MS + 80);
      });
    }
    function crossfadeImage(img, previousSrc) {
      if (!img || !previousSrc || !img.parentElement) return;
      var parent = img.parentElement;
      parent.classList.add("hesed-ad-image-stage");
      var oldImage = img.cloneNode(false);
      oldImage.removeAttribute("srcset");
      oldImage.setAttribute("src", previousSrc);
      oldImage.className = "hesed-ad-image-old";
      parent.appendChild(oldImage);
      var loader = makeLoader(parent);
      img.classList.add("hesed-ad-image-pending");
      Promise.all([waitForImage(img), new Promise(function (resolve) { window.setTimeout(resolve, MIN_LOADING_MS); })]).then(function () {
        img.classList.remove("hesed-ad-image-pending");
        img.classList.add("hesed-ad-image-current");
        oldImage.classList.add("is-leaving");
        loader.classList.add("is-leaving");
        window.setTimeout(function () {
          if (oldImage.parentNode) oldImage.parentNode.removeChild(oldImage);
          if (loader.parentNode) loader.parentNode.removeChild(loader);
          img.classList.remove("hesed-ad-image-current");
          parent.classList.remove("hesed-ad-image-stage");
        }, FADE_MS + 80);
      });
    }
    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === "attributes" && record.attributeName === "src") {
          var img = record.target, previous = record.oldValue;
          if (img && img.tagName === "IMG" && previous && previous !== img.getAttribute("src")) crossfadeImage(img, previous);
          return;
        }
        if (record.type !== "childList" || record.target !== slot) return;
        Array.prototype.forEach.call(record.removedNodes, preserveOldContent);
        revealNewContent(record.addedNodes);
      });
    });
    observer.observe(slot, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["src"] });
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches(".ad-slot[id^='ad-']")) prepareSlot(root);
    root.querySelectorAll(".ad-slot[id^='ad-']").forEach(prepareSlot);
  }
  function start() {
    scan(document);
    var rootObserver = new MutationObserver(function (records) {
      records.forEach(function (record) { record.addedNodes.forEach(function (node) { if (node.nodeType === 1) scan(node); }); });
    });
    rootObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();