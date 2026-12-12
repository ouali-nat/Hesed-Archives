(function () {
  "use strict";

  var DURATION = 1500;
  var CLEANUP = DURATION + 120;
  var states = new WeakMap();

  function removeLayer(slot, state) {
    if (state.timer) window.clearTimeout(state.timer);
    state.timer = null;
    if (state.layer && state.layer.parentNode) state.layer.parentNode.removeChild(state.layer);
    state.layer = null;
    slot.classList.remove("hesed-ad-crossfade-active");
    if (state.savedMinHeight !== null) {
      slot.style.minHeight = state.savedMinHeight;
      state.savedMinHeight = null;
    }
  }

  function prepareSlot(slot) {
    if (states.has(slot)) return;
    var state = { layer: null, timer: null, savedMinHeight: null };
    states.set(slot, state);

    function keepOldContent(node) {
      if (!node || node.nodeType !== 1 || node.classList.contains("hesed-ad-transition-layer")) return;
      // Ne conserver que l'ancienne image : jamais le titre, la description
      // ou les commandes, qui doivent rester sous la nouvelle publicité.
      if (!node.classList.contains("ad-slot-card")) return;
      removeLayer(slot, state);
      var rect = slot.getBoundingClientRect();
      state.savedMinHeight = slot.style.minHeight;
      if (rect.height > 0) slot.style.minHeight = Math.ceil(rect.height) + "px";
      var layer = node.cloneNode(true);
      layer.classList.add("hesed-ad-transition-layer");
      layer.setAttribute("aria-hidden", "true");
      layer.setAttribute("inert", "");
      layer.querySelectorAll("[id]").forEach(function (el) { el.removeAttribute("id"); });
      layer.removeAttribute("id");
      slot.classList.add("hesed-ad-crossfade-active");
      slot.appendChild(layer);
      state.layer = layer;
      state.timer = window.setTimeout(function () {
        removeLayer(slot, state);
      }, CLEANUP + 2200);
    }

    function revealNewContent(nodes) {
      var fresh = Array.prototype.filter.call(nodes || [], function (node) {
        return node && node.nodeType === 1 && !node.classList.contains("hesed-ad-transition-layer");
      });
      if (!fresh.length || !state.layer) return;
      Promise.all(fresh.map(function (node) {
        var images = Array.prototype.slice.call(node.matches("img") ? [node] : node.querySelectorAll("img"));
        return Promise.all(images.map(function (img) {
          if (img.complete && img.naturalWidth > 0) return Promise.resolve();
          if (typeof img.decode === "function") return img.decode().catch(function () {});
          return new Promise(function (resolve) {
            img.addEventListener("load", resolve, { once: true });
            img.addEventListener("error", resolve, { once: true });
            window.setTimeout(resolve, 900);
          });
        }));
      })).then(function () {
        fresh.forEach(function (node) { node.classList.add("hesed-ad-crossfade-in"); });
        if (state.layer) state.layer.classList.add("hesed-ad-crossfade-out");
        if (state.timer) window.clearTimeout(state.timer);
        state.timer = window.setTimeout(function () { removeLayer(slot, state); }, CLEANUP);
      });
    }

    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === "attributes" && record.attributeName === "src") {
          var img = record.target;
          if (!img || img.tagName !== "IMG" || !record.oldValue || record.oldValue === img.getAttribute("src")) return;
          var parent = img.parentElement;
          if (!parent) return;
          var oldImage = img.cloneNode(false);
          oldImage.removeAttribute("srcset");
          oldImage.setAttribute("src", record.oldValue);
          oldImage.classList.add("hesed-ad-image-old");
          parent.classList.add("hesed-ad-image-stage");
          parent.appendChild(oldImage);
          img.classList.add("hesed-ad-image-current");
          var clearImage = function () {
            if (oldImage.parentNode) oldImage.parentNode.removeChild(oldImage);
            img.classList.remove("hesed-ad-image-current");
            parent.classList.remove("hesed-ad-image-stage");
          };
          window.setTimeout(clearImage, CLEANUP);
          if (typeof img.decode === "function") img.decode().catch(function () {});
          return;
        }

        if (record.type !== "childList" || record.target !== slot) return;
        Array.prototype.forEach.call(record.removedNodes, keepOldContent);
        revealNewContent(record.addedNodes);
      });
    });

    observer.observe(slot, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ["src"]
    });
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && root.matches(".ad-slot[id^='ad-']")) prepareSlot(root);
    root.querySelectorAll(".ad-slot[id^='ad-']").forEach(prepareSlot);
  }

  function start() {
    scan(document);
    var rootObserver = new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(function (node) {
          if (node.nodeType === 1) scan(node);
        });
      });
    });
    rootObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
