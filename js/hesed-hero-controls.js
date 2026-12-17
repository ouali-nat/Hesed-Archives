(function () {
  "use strict";

  var hero = document.getElementById("hesedHomeHero") || document.getElementById("hesedMemoryHero");
  if (!hero || hero.dataset.hesedResizeReady === "2") return;
  hero.dataset.hesedResizeReady = "2";

  var isMemory = hero.id === "hesedMemoryHero";
  var hiddenKey = isMemory ? "eneles:memory-hero-hidden" : "eneles:home-hero-hidden";
  // Nouvelle clé : les anciennes dimensions (calculées avec l'ancien shell)
  // ne sont volontairement jamais réappliquées.
  var sizeKey = isMemory ? "hesed:memory-hero-size-v3" : "hesed:archives-hero-size-v3";
  var controlRow = hero.previousElementSibling;
  if (!controlRow || !controlRow.classList.contains("hesed-hero-controls")) {
    controlRow = document.createElement("div");
    controlRow.className = "hesed-hero-controls";
    hero.parentNode.insertBefore(controlRow, hero);
  }

  var trigger = controlRow.querySelector("#hesedHeroMenuTrigger") || controlRow.querySelector(".hesed-hero-menu-trigger");
  if (!trigger) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "hesed-hero-toggle hesed-hero-menu-trigger";
    controlRow.appendChild(trigger);
  }
  trigger.id = "hesedHeroMenuTrigger";
  trigger.textContent = "⋯";
  trigger.setAttribute("aria-label", "Réglages de l’accueil");
  trigger.setAttribute("aria-haspopup", "true");
  trigger.setAttribute("aria-expanded", "false");

  var options = document.createElement("div");
  options.className = "hesed-hero-options";
  options.hidden = true;
  options.innerHTML =
    '<button type="button" data-action="visibility">Masquer l’accueil</button>' +
    '<button type="button" data-action="resize">Redimensionner l’accueil</button>';
  controlRow.appendChild(options);

  var shell = document.createElement("div");
  shell.className = "hesed-hero-resize-shell " + (isMemory ? "hesed-memory-hero-shell" : "hesed-archives-hero-shell");
  hero.parentNode.insertBefore(shell, hero);
  shell.appendChild(hero);

  var handles = document.createElement("div");
  handles.className = "hesed-hero-resize-handles";
  handles.hidden = true;
  handles.setAttribute("aria-label", "Poignées de redimensionnement");
  var directions = [
    ["n", "Bord supérieur"], ["s", "Bord inférieur"],
    ["e", "Bord droit"], ["w", "Bord gauche"],
    ["ne", "Angle supérieur droit"], ["nw", "Angle supérieur gauche"],
    ["se", "Angle inférieur droit"], ["sw", "Angle inférieur gauche"]
  ];
  directions.forEach(function (item) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "hesed-hero-resize-handle handle-" + item[0];
    button.dataset.edge = item[0];
    button.setAttribute("aria-label", item[1]);
    button.title = item[1];
    handles.appendChild(button);
  });
  shell.appendChild(handles);

  // La barre reste dans le flux normal, sous le héros : elle ne recouvre
  // jamais le carrousel ni les autres sections.
  var toolbar = document.createElement("div");
  toolbar.className = "hesed-hero-resize-toolbar";
  toolbar.hidden = true;
  toolbar.innerHTML =
    '<span>Redimensionnement actif</span>' +
    '<div class="hesed-hero-resize-actions">' +
      '<button type="button" data-resize-cancel>Annuler</button>' +
      '<button type="button" data-resize-reset>Réinitialiser</button>' +
      '<button type="button" data-resize-done>Terminer</button>' +
    '</div>';
  shell.parentNode.insertBefore(toolbar, shell.nextSibling);

  var hidden = false;
  var resizing = false;
  var drag = null;
  var saved = null;
  var sessionStart = null;
  try {
    hidden = localStorage.getItem(hiddenKey) === "1";
    saved = JSON.parse(localStorage.getItem(sizeKey) || "null");
  } catch (_) {}

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }
  function parentWidth() {
    var parent = shell.parentElement;
    return Math.max(1, parent ? parent.clientWidth : window.innerWidth);
  }
  function bounds() {
    var available = Math.max(1, Math.min(parentWidth(), window.innerWidth) - 24);
    return {
      minWidth: Math.min(280, available),
      maxWidth: available,
      minHeight: Math.min(320, Math.max(240, hero.scrollHeight)),
      maxHeight: 760
    };
  }
  function applySize(size) {
    if (!size) return;
    var b = bounds();
    var width = clamp(Number(size.width), b.minWidth, b.maxWidth);
    var height = clamp(Number(size.height), b.minHeight, b.maxHeight);
    shell.style.width = width + "px";
    shell.style.height = height + "px";
    shell.style.maxWidth = "100%";
    if (Number.isFinite(Number(size.marginLeft))) shell.style.marginLeft = Number(size.marginLeft) + "px";
    if (Number.isFinite(Number(size.marginTop))) shell.style.marginTop = Number(size.marginTop) + "px";
    hero.style.height = height + "px";
    hero.style.minHeight = height + "px";
    shell.classList.add("has-custom-size");
  }
  function currentSize() {
    var rect = shell.getBoundingClientRect();
    return {
      width: rect.width,
      height: rect.height,
      marginLeft: parseFloat(getComputedStyle(shell).marginLeft) || 0,
      marginTop: parseFloat(getComputedStyle(shell).marginTop) || 0
    };
  }
  function saveSize() {
    var size = currentSize();
    try { localStorage.setItem(sizeKey, JSON.stringify(size)); } catch (_) {}
    saved = size;
  }
  function setVisibility() {
    hero.hidden = hidden;
    hero.setAttribute("aria-hidden", String(hidden));
    shell.classList.toggle("is-hidden", hidden);
    var visibility = options.querySelector('[data-action="visibility"]');
    if (visibility) visibility.textContent = hidden ? "Afficher l’accueil" : "Masquer l’accueil";
    var resize = options.querySelector('[data-action="resize"]');
    if (resize) resize.disabled = hidden;
    if (hidden) stopResize(false);
  }
  function openOptions() {
    options.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
  }
  function closeOptions() {
    options.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }
  function startResize() {
    if (hidden || resizing) return;
    closeOptions();
    resizing = true;
    sessionStart = { width: shell.style.width, height: shell.style.height, maxWidth: shell.style.maxWidth, marginLeft: shell.style.marginLeft, marginRight: shell.style.marginRight, marginTop: shell.style.marginTop, heroHeight: hero.style.height, minHeight: hero.style.minHeight, custom: shell.classList.contains("has-custom-size") };
    shell.classList.add("is-resizing");
    handles.hidden = false;
    toolbar.hidden = false;
    handles.querySelectorAll("button").forEach(function (button) {
      button.tabIndex = 0;
    });
  }
  function stopResize(shouldSave) {
    if (!resizing) return;
    if (shouldSave !== false) saveSize();
    resizing = false;
    drag = null;
    shell.classList.remove("is-resizing");
    handles.hidden = true;
    toolbar.hidden = true;
    handles.querySelectorAll("button").forEach(function (button) {
      button.tabIndex = -1;
    });
  }
  function restoreSession() {
    if (sessionStart) {
      shell.style.width = sessionStart.width;
      shell.style.height = sessionStart.height;
      shell.style.maxWidth = sessionStart.maxWidth;
      shell.style.marginLeft = sessionStart.marginLeft;
      shell.style.marginRight = sessionStart.marginRight;
      shell.style.marginTop = sessionStart.marginTop;
      hero.style.height = sessionStart.heroHeight;
      hero.style.minHeight = sessionStart.minHeight;
      shell.classList.toggle("has-custom-size", sessionStart.custom);
    }
    stopResize(false);
  }
  function resetSize() {
    try { localStorage.removeItem(sizeKey); } catch (_) {}
    saved = null;
    shell.style.removeProperty("width");
    shell.style.removeProperty("height");
    shell.style.removeProperty("max-width");
    shell.style.removeProperty("margin-left");
    shell.style.removeProperty("margin-right");
    shell.style.removeProperty("margin-top");
    hero.style.removeProperty("height");
    hero.style.removeProperty("min-height");
    shell.classList.remove("has-custom-size");
    stopResize(false);
  }
  function beginDrag(event) {
    if (!resizing || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    var edge = event.currentTarget.dataset.edge;
    var rect = shell.getBoundingClientRect();
    var computed = getComputedStyle(shell);
    drag = {
      pointerId: event.pointerId,
      edge: edge,
      x: event.clientX,
      y: event.clientY,
      width: rect.width,
      height: rect.height,
      marginLeft: parseFloat(computed.marginLeft) || 0,
      marginTop: parseFloat(computed.marginTop) || 0
    };
    // Figer le coin opposé : la largeur ne doit plus se développer autour du centre.
    shell.style.marginLeft = drag.marginLeft + "px";
    shell.style.marginRight = "auto";
    shell.style.marginTop = drag.marginTop + "px";
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) {}
  }
  function moveDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    var dx = event.clientX - drag.x;
    var dy = event.clientY - drag.y;
    var b = bounds();
    var edge = drag.edge;
    var width = drag.width;
    var height = drag.height;
    var marginLeft = drag.marginLeft;
    var marginTop = drag.marginTop;

    if (edge.indexOf("e") !== -1) {
      width = drag.width + dx;
    } else if (edge.indexOf("w") !== -1) {
      width = clamp(drag.width - dx, b.minWidth, b.maxWidth);
      marginLeft = drag.marginLeft + (drag.width - width);
    }
    if (edge.indexOf("s") !== -1) {
      height = drag.height + dy;
    } else if (edge.indexOf("n") !== -1) {
      height = clamp(drag.height - dy, b.minHeight, b.maxHeight);
      marginTop = drag.marginTop + (drag.height - height);
    }

    width = clamp(width, b.minWidth, b.maxWidth);
    height = clamp(height, b.minHeight, b.maxHeight);
    shell.style.width = width + "px";
    shell.style.height = height + "px";
    shell.style.marginLeft = marginLeft + "px";
    shell.style.marginTop = marginTop + "px";
    hero.style.height = height + "px";
    hero.style.minHeight = height + "px";
  }
  function endDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    drag = null;
    saveSize();
  }

  trigger.addEventListener("click", function (event) {
    event.stopPropagation();
    if (options.hidden) openOptions(); else closeOptions();
  });
  document.addEventListener("pointerdown", function (event) {
    if (!controlRow.contains(event.target)) closeOptions();
  });
  options.addEventListener("click", function (event) {
    var action = event.target.closest("[data-action]");
    if (!action) return;
    if (action.dataset.action === "visibility") {
      hidden = !hidden;
      setVisibility();
      try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
      closeOptions();
    } else if (action.dataset.action === "resize") {
      startResize();
    }
  });
  handles.querySelectorAll("button").forEach(function (button) {
    button.tabIndex = -1;
    button.addEventListener("pointerdown", beginDrag);
  });
  window.addEventListener("pointermove", moveDrag, { passive: false });
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  toolbar.querySelector("[data-resize-done]").addEventListener("click", function () { stopResize(true); });
  toolbar.querySelector("[data-resize-cancel]").addEventListener("click", restoreSession);
  toolbar.querySelector("[data-resize-reset]").addEventListener("click", resetSize);
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && resizing) restoreSession();
    if (event.key === "Escape" && !options.hidden) closeOptions();
  });
  window.addEventListener("resize", function () {
    if (!resizing && saved) applySize(saved);
  });

  var style = document.createElement("style");
  style.id = "hesed-hero-controls-styles-v2";
  style.textContent = [
    ".hesed-hero-controls{position:relative;display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:0 auto 8px;max-width:100%;z-index:5}",
    ".hesed-hero-menu-trigger{width:38px!important;height:38px!important;min-width:38px!important;min-height:38px!important;padding:0!important;border-radius:50%!important}",
    ".hesed-hero-options{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
    ".hesed-hero-options[hidden]{display:none!important}",
    ".hesed-hero-options button{min-height:38px;padding:7px 12px;border:1px solid var(--border,rgba(130,110,160,.25));border-radius:10px;background:var(--surface,#fff);color:var(--text,#282333);font:inherit;font-size:12px;cursor:pointer}",
    ".hesed-hero-options button:disabled{opacity:.45;cursor:not-allowed}",
    ".hesed-hero-resize-shell{position:relative;display:block;width:100%;max-width:100%;min-width:0;margin:0 auto;box-sizing:border-box}",
    ".hesed-hero-resize-shell>#hesedHomeHero,.hesed-hero-resize-shell>#hesedMemoryHero{width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;margin:0!important}",
    ".hesed-hero-resize-shell.is-hidden{display:none!important}",
    ".hesed-hero-resize-shell.is-resizing{outline:2px solid var(--theme-primary,var(--accent,#7c3aed));outline-offset:3px;border-radius:inherit}",
    ".hesed-hero-resize-handles{position:absolute;inset:0;z-index:20;pointer-events:none;overflow:visible}",
    ".hesed-hero-resize-handles[hidden]{display:none!important}",
    ".hesed-hero-resize-handle{position:absolute;display:block;width:44px;height:44px;min-width:44px;min-height:44px;margin:0;padding:0;border:2px solid #fff;border-radius:50%;background:var(--theme-primary,var(--accent,#7c3aed));box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:auto;touch-action:none;cursor:move;z-index:21}",
    ".hesed-hero-resize-handle.handle-n{top:-22px;left:50%;transform:translateX(-50%);border-radius:12px}",
    ".hesed-hero-resize-handle.handle-s{bottom:-22px;left:50%;transform:translateX(-50%);border-radius:12px}",
    ".hesed-hero-resize-handle.handle-e{right:-22px;top:50%;transform:translateY(-50%);border-radius:12px}",
    ".hesed-hero-resize-handle.handle-w{left:-22px;top:50%;transform:translateY(-50%);border-radius:12px}",
    ".hesed-hero-resize-handle.handle-ne{top:-22px;right:-22px}",
    ".hesed-hero-resize-handle.handle-nw{top:-22px;left:-22px}",
    ".hesed-hero-resize-handle.handle-se{bottom:-22px;right:-22px}",
    ".hesed-hero-resize-handle.handle-sw{bottom:-22px;left:-22px}",
    ".hesed-hero-resize-toolbar{position:relative;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;width:fit-content;max-width:100%;margin:14px auto 20px;padding:9px 12px;border:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 24%,transparent);border-radius:12px;background:var(--surface,#fff);color:var(--text,#282333);box-shadow:0 4px 16px rgba(0,0,0,.08);font-size:12px}",
    ".hesed-hero-resize-toolbar[hidden]{display:none!important}",
    ".hesed-hero-resize-actions{display:flex;gap:6px;flex-wrap:wrap}",
    ".hesed-hero-resize-actions button{min-height:38px;padding:7px 11px;border:1px solid var(--border,rgba(130,110,160,.25));border-radius:9px;background:transparent;color:inherit;font:inherit;font-weight:650;cursor:pointer}",
    ".hesed-hero-resize-actions [data-resize-done]{background:var(--theme-primary,var(--accent,#7c3aed));border-color:transparent;color:#fff}",
    "@media(max-width:640px){.hesed-hero-controls{margin-bottom:6px}.hesed-hero-resize-toolbar{width:100%;box-sizing:border-box;margin:14px 0 20px}.hesed-hero-resize-handle{width:44px;height:44px;min-width:44px;min-height:44px}}",
    "@media(prefers-reduced-motion:reduce){.hesed-hero-resize-handle,.hesed-hero-resize-toolbar{transition:none!important}}"
  ].join("\n");
  document.head.appendChild(style);

  if (saved && Number.isFinite(Number(saved.width)) && Number.isFinite(Number(saved.height))) {
    applySize(saved);
  }
  setVisibility();

  window.hesedSetHeroVisible = function (visible) {
    hidden = !visible;
    setVisibility();
    try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
    return !hidden;
  };
  window.hesedIsHeroVisible = function () { return !hidden; };
})();
