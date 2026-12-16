(function () {
  "use strict";
  var hero = document.getElementById("hesedHomeHero") || document.getElementById("hesedMemoryHero");
  if (!hero || hero.dataset.hesedResizeReady === "1") return;
  hero.dataset.hesedResizeReady = "1";

  var isMemory = hero.id === "hesedMemoryHero";
  var hiddenKey = isMemory ? "eneles:memory-hero-hidden" : "eneles:home-hero-hidden";
  var sizeKey = isMemory ? "eneles:memory-hero-size-v1" : "eneles:archives-hero-size-v1";
  var controlRow = hero.previousElementSibling;
  if (!controlRow || !controlRow.classList.contains("hesed-hero-controls")) {
    controlRow = document.createElement("div");
    controlRow.className = "hesed-hero-controls";
    hero.parentNode.insertBefore(controlRow, hero);
  }

  controlRow.classList.add(isMemory ? "hesed-memory-hero-controls" : "hesed-archives-hero-controls");
  var trigger = controlRow.querySelector("#hesedHeroMenuTrigger") || controlRow.querySelector(".hesed-hero-menu-trigger");
  if (!trigger) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "hesed-hero-toggle hesed-hero-menu-trigger";
    controlRow.appendChild(trigger);
  }
  trigger.id = "hesedHeroMenuTrigger";
  trigger.classList.add("hesed-hero-menu-trigger");
  trigger.textContent = "⋯";
  trigger.setAttribute("aria-label", "Réglages de l’accueil");
  trigger.setAttribute("title", "Réglages de l’accueil");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");

  var shell = document.createElement("div");
  shell.className = "hesed-hero-resize-shell " + (isMemory ? "hesed-memory-hero-shell" : "hesed-archives-hero-shell");
  hero.parentNode.insertBefore(shell, hero);
  shell.appendChild(hero);

  // Fond modal et feuille de réglages : deux éléments séparés pour gérer le clic extérieur.
  var backdrop = document.createElement("div");
  backdrop.className = "hesed-hero-sheet-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("aria-hidden", "true");
  document.body.appendChild(backdrop);

  var menu = document.createElement("section");
  menu.className = "hesed-hero-options-menu";
  menu.id = "hesedHeroOptionsMenu";
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-modal", "true");
  menu.setAttribute("aria-labelledby", "hesedHeroSheetTitle");
  menu.hidden = true;
  menu.innerHTML =
    '<div class="hesed-hero-sheet-handle" aria-hidden="true"></div>' +
    '<div class="hesed-hero-menu-head"><strong id="hesedHeroSheetTitle">Réglages de l’accueil</strong></div>' +
    '<button type="button" class="hesed-hero-option" data-hero-action="visibility">' +
      '<span class="hesed-hero-option-copy"><strong class="hesed-hero-option-title">Masquer l’accueil</strong></span>' +
      '<span class="hesed-hero-option-arrow" aria-hidden="true">›</span>' +
    '</button>' +
    '<button type="button" class="hesed-hero-option" data-hero-action="resize">' +
      '<span class="hesed-hero-option-copy"><strong>Redimensionner l’accueil</strong></span>' +
      '<span class="hesed-hero-option-arrow" aria-hidden="true">›</span>' +
    '</button>';
  document.body.appendChild(menu);
  trigger.setAttribute("aria-controls", menu.id);

  // En iframe, les couches restent positionnées dans le document intégré.
  var isEmbedded = window.top !== window.self;
  var sheetPointerStartY = null;
  var sheetCloseTimer = null;

  var toolbar = document.createElement("div");
  toolbar.className = "hesed-hero-resize-toolbar";
  toolbar.hidden = true;
  toolbar.innerHTML = '<span class="hesed-resize-status"><i aria-hidden="true"></i><span><strong>Redimensionnement actif</strong><small>Faites glisser une poignée sur les bords ou les angles</small></span></span><button type="button" data-hero-resize-done>Terminer</button>';
  document.body.appendChild(toolbar);

  var directions = [
    ["n", "Haut"], ["s", "Bas"], ["e", "Droite"], ["w", "Gauche"],
    ["ne", "Angle supérieur droit"], ["nw", "Angle supérieur gauche"],
    ["se", "Angle inférieur droit"], ["sw", "Angle inférieur gauche"]
  ];
  var handles = document.createElement("div");
  handles.className = "hesed-hero-resize-handles";
  handles.hidden = true;
  directions.forEach(function (item) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "hesed-hero-resize-handle handle-" + item[0];
    button.dataset.edge = item[0];
    button.setAttribute("aria-label", "Redimensionner depuis : " + item[1]);
    button.setAttribute("title", item[1]);
    button.setAttribute("aria-hidden", "true");
    handles.appendChild(button);
  });
  document.body.appendChild(handles);

  // Cadre unique : il suit le contour réel du héros, sans outline décalé du shell.
  var frame = document.createElement("div");
  frame.className = "hesed-hero-resize-frame";
  frame.hidden = true;
  frame.setAttribute("aria-hidden", "true");
  frame.innerHTML = '<svg class="hesed-hero-contour-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><polygon class="hesed-hero-contour-line" points="0,0 1000,0 1000,1000 0,1000"></polygon></svg>';
  document.body.appendChild(frame);

  var hidden = false, resizing = false, customSize = false;
  var xOffset = 0, yOffset = 0, activePointer = null, drag = null, saved = null;
  try {
    hidden = localStorage.getItem(hiddenKey) === "1";
    saved = JSON.parse(localStorage.getItem(sizeKey) || "null");
  } catch (_) {}

  function parentWidth() {
    return Math.max(280, shell.parentElement ? shell.parentElement.clientWidth : window.innerWidth);
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function applyOffset() { shell.style.transform = "translate(" + xOffset + "px," + yOffset + "px)"; }

  function applySavedSize() {
    if (!saved || !Number.isFinite(Number(saved.widthRatio)) || !Number.isFinite(Number(saved.height))) return;
    var pw = parentWidth();
    var minWidth = Math.min(280, Math.max(180, window.innerWidth - 24));
    var maxWidth = Math.max(minWidth, Math.min(window.innerWidth - 24, pw + 120));
    var width = clamp(Number(saved.widthRatio) * pw, minWidth, maxWidth);
    var minimumHeight = Math.max(300, contentMinHeight());
    var height = clamp(Number(saved.height), minimumHeight, Math.max(minimumHeight, window.innerHeight * 1.5));
    xOffset = Number(saved.xRatio || 0) * pw;
    yOffset = Number(saved.y || 0);
    if (Number.isFinite(Number(saved.flowMarginBottom))) shell.style.marginBottom = Number(saved.flowMarginBottom) + "px";
    var parentLeft = shell.parentElement.getBoundingClientRect().left;
    var centeredLeft = parentLeft + (pw - width) / 2;
    xOffset = clamp(xOffset, 12 - centeredLeft, window.innerWidth - 12 - centeredLeft - width);
    shell.style.width = width + "px";
    shell.style.height = height + "px";
    shell.classList.add("has-custom-size");
    customSize = true;
    applyOffset();
  }

  function positionHandles() {
    if (!resizing || handles.hidden) return;
    var rect = hero.getBoundingClientRect();
    handles.style.setProperty("left", rect.left + "px", "important");
    handles.style.setProperty("top", rect.top + "px", "important");
    handles.style.setProperty("width", rect.width + "px", "important");
    handles.style.setProperty("height", rect.height + "px", "important");
    var computed = window.getComputedStyle(hero);
    frame.style.setProperty("left", rect.left + "px", "important");
    frame.style.setProperty("top", rect.top + "px", "important");
    frame.style.setProperty("width", rect.width + "px", "important");
    frame.style.setProperty("height", rect.height + "px", "important");
    // Le tracé suit la forme CSS réelle du héros (y compris son morphing).
    var clip = computed.clipPath || computed.webkitClipPath || "";
    var polygon = clip.match(/^polygon\((.*)\)$/i);
    var points = [], coordinates = [];
    if (polygon) {
      polygon[1].split(",").forEach(function (pair) {
        var m = pair.trim().match(/^(-?[\d.]+)(%|px)?\s+(-?[\d.]+)(%|px)?$/i);
        if (!m) return;
        var x = m[2] === "%" || !m[2] ? Number(m[1]) * 10 : Number(m[1]) / Math.max(1, rect.width) * 1000;
        var y = m[4] === "%" || !m[4] ? Number(m[3]) * 10 : Number(m[3]) / Math.max(1, rect.height) * 1000;
        coordinates.push({x:x,y:y});
        points.push(x.toFixed(2) + "," + y.toFixed(2));
      });
    }
    var contour = frame.querySelector(".hesed-hero-contour-line");
    if (contour) contour.setAttribute("points", points.length >= 3 ? points.join(" ") : "0,0 1000,0 1000,1000 0,1000");
    // Les huit poignées suivent les points extrêmes du contour au lieu de
    // rester alignées sur un rectangle indépendant de la forme du héros.
    var anchors = {n:[500,0],s:[500,1000],e:[1000,500],w:[0,500],ne:[1000,0],nw:[0,0],se:[1000,1000],sw:[0,1000]};
    Object.keys(anchors).forEach(function(edge){
      var target=anchors[edge], best=null, distance=Infinity;
      coordinates.forEach(function(point){
        var dx=point.x-target[0],dy=point.y-target[1],d=dx*dx+dy*dy;
        if(d<distance){distance=d;best=point;}
      });
      var button=handles.querySelector('.handle-'+edge);
      if(!button)return;
      var x=best?best.x/10:target[0]/10, y=best?best.y/10:target[1]/10;
      button.style.setProperty("left",x+"%","important");
      button.style.setProperty("top",y+"%","important");
      button.style.setProperty("right","auto","important");
      button.style.setProperty("bottom","auto","important");
      button.style.setProperty("transform","translate(-50%,-50%)","important");
    });
  }

  function saveSize() {
    var rect = shell.getBoundingClientRect(), pw = parentWidth();
    saved = { widthRatio: rect.width / pw, height: rect.height, xRatio: xOffset / pw, y: yOffset,
      flowMarginBottom: parseFloat(shell.style.marginBottom || window.getComputedStyle(shell).marginBottom) || 0 };
    try { localStorage.setItem(sizeKey, JSON.stringify(saved)); } catch (_) {}
    customSize = true;
  }

  function contentMinHeight() {
    var inner = hero.querySelector(".hero-inner"), computed = window.getComputedStyle(hero);
    var padding = (parseFloat(computed.paddingTop) || 0) + (parseFloat(computed.paddingBottom) || 0);
    return Math.max(260, (inner ? inner.scrollHeight : 220) + padding + 12);
  }

  window.hesedSetHeroVisible = function (visible) {
    hidden = !visible;
    if (hidden) stopResize();
    setVisibility();
    try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
    return !hidden;
  };
  window.hesedIsHeroVisible = function () { return !hidden; };

  function closeMenu(returnFocus) {
    if (menu.hidden) return;
    if (sheetCloseTimer) window.clearTimeout(sheetCloseTimer);
    menu.classList.remove("is-visible");
    backdrop.classList.remove("is-visible");
    document.body.classList.remove("hesed-hero-sheet-open");
    trigger.setAttribute("aria-expanded", "false");
    trigger.classList.remove("is-open");
    if (returnFocus !== false) trigger.focus({ preventScroll: true });
    // Laisser la transition de 250 ms se terminer avant de retirer les couches.
    var delay = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 250;
    sheetCloseTimer = window.setTimeout(function () {
      menu.hidden = true;
      backdrop.hidden = true;
      sheetCloseTimer = null;
    }, delay);
  }
  function openMenu() {
    if (sheetCloseTimer) { window.clearTimeout(sheetCloseTimer); sheetCloseTimer = null; }
    backdrop.hidden = false;
    menu.hidden = false;
    document.body.classList.add("hesed-hero-sheet-open");
    // Le positionnement fixed suit la fenêtre ; absolute est réservé aux iframes.
    menu.style.position = isEmbedded ? "absolute" : "fixed";
    backdrop.style.position = isEmbedded ? "absolute" : "fixed";
    if (isEmbedded) positionEmbeddedSheet();
    requestAnimationFrame(function () {
      menu.classList.add("is-visible");
      backdrop.classList.add("is-visible");
    });
    trigger.setAttribute("aria-expanded", "true");
    trigger.classList.add("is-open");
    var first = menu.querySelector('button:not(:disabled)');
    if (first) first.focus({ preventScroll: true });
  }
  function positionEmbeddedSheet() {
    if (!isEmbedded || menu.hidden) return;
    // Dans une iframe, les couches absolues sont alignées sur la fenêtre visible.
    backdrop.style.top = window.scrollY + "px";
    backdrop.style.left = "0px";
    backdrop.style.width = "100%";
    backdrop.style.height = window.innerHeight + "px";
    menu.style.setProperty("top", (window.scrollY + window.innerHeight - menu.offsetHeight) + "px", "important");
    menu.style.bottom = "auto";
    menu.style.left = "0px";
    menu.style.width = "100%";
  }
  function trapSheetFocus(event) {
    if (event.key !== "Tab" || menu.hidden) return;
    var focusable = Array.prototype.slice.call(menu.querySelectorAll('button:not(:disabled),[href],input:not(:disabled),[tabindex]:not([tabindex="-1"])'));
    if (!focusable.length) { event.preventDefault(); menu.focus(); return; }
    var first = focusable[0], last = focusable[focusable.length - 1];
    if (!menu.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  function beginSheetSwipe(event) {
    if (event.pointerType === "mouse") return;
    sheetPointerStartY = event.clientY;
  }
  function endSheetSwipe(event) {
    if (sheetPointerStartY === null) return;
    var distance = event.clientY - sheetPointerStartY;
    sheetPointerStartY = null;
    if (distance > 65) closeMenu();
  }
  function setVisibility() {
    hero.hidden = hidden;
    hero.setAttribute("aria-hidden", String(hidden));
    shell.classList.toggle("is-hidden", hidden);
    var visibility = menu.querySelector('[data-hero-action="visibility"] .hesed-hero-option-title');
    if (visibility) visibility.textContent = hidden ? "Afficher l’accueil" : "Masquer l’accueil";
    var resizeOption = menu.querySelector('[data-hero-action="resize"]');
    if (resizeOption) {
      resizeOption.disabled = hidden;
      resizeOption.setAttribute("aria-disabled", String(hidden));
    }
    if (hidden) stopResize();
  }
  function stopResize() {
    resizing = false;
    shell.classList.remove("is-resizing");
    handles.hidden = true;
    frame.hidden = true;
    toolbar.hidden = true;
    handles.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-hidden", "true");
      button.tabIndex = -1;
    });
    if (customSize) saveSize();
  }
  function startResize() {
    if (hidden) return;
    closeMenu();
    resizing = true;
    shell.classList.add("is-resizing");
    handles.hidden = false;
    frame.hidden = false;
    toolbar.hidden = false;
    handles.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-hidden", "false");
      button.tabIndex = 0;
    });
    if (!customSize) {
      var rect = shell.getBoundingClientRect();
      shell.style.width = rect.width + "px";
      shell.style.height = rect.height + "px";
      shell.classList.add("has-custom-size");
      customSize = true;
      xOffset = 0;
      yOffset = 0;
    }
    positionHandles();
  }
  function beginDrag(event) {
    if (!resizing || event.button > 0) return;
    var rect = shell.getBoundingClientRect(), handle = event.currentTarget;
    event.preventDefault();
    activePointer = event.pointerId;
    drag = {
      pointerId: event.pointerId, edge: handle.dataset.edge || "",
      startX: event.clientX, startY: event.clientY,
      width: rect.width, height: rect.height, xOffset: xOffset, yOffset: yOffset,
      marginBottom: parseFloat(window.getComputedStyle(shell).marginBottom) || 0
    };
    try { handle.setPointerCapture(event.pointerId); } catch (_) {}
  }
  function moveDrag(event) {
    if (!drag || event.pointerId !== activePointer) return;
    var dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
    var edge = drag.edge;
    var east = edge.indexOf("e") !== -1, west = edge.indexOf("w") !== -1;
    var north = edge.indexOf("n") !== -1, south = edge.indexOf("s") !== -1;
    var minWidth = Math.min(280, Math.max(180, window.innerWidth - 24));
    var maxWidth = Math.max(minWidth, Math.min(window.innerWidth - 24, parentWidth() + 120));
    var width = drag.width + (east ? dx : (west ? -dx : 0));
    var height = drag.height + (south ? dy : (north ? -dy : 0));
    var heroMinimum = contentMinHeight();
    width = clamp(width, minWidth, maxWidth);
    height = clamp(height, heroMinimum, Math.max(heroMinimum, window.innerHeight * 1.5));
    var actualWidthChange = width - drag.width;
    var actualHeightChange = height - drag.height;
    xOffset = drag.xOffset + (east ? actualWidthChange / 2 : (west ? -actualWidthChange / 2 : 0));
    yOffset = drag.yOffset + (north ? -actualHeightChange : 0);
    if (north) shell.style.marginBottom = (drag.marginBottom - actualHeightChange) + "px";
    var parentRect = shell.parentElement.getBoundingClientRect();
    var centeredLeft = parentRect.left + (parentWidth() - width) / 2;
    xOffset = clamp(xOffset, 12 - centeredLeft, window.innerWidth - 12 - centeredLeft - width);
    shell.style.width = width + "px";
    shell.style.height = height + "px";
    applyOffset();
    positionHandles();
  }
  function endDrag(event) {
    if (!drag || (event && event.pointerId !== activePointer)) return;
    drag = null;
    activePointer = null;
    saveSize();
  }

  trigger.addEventListener("click", function (event) {
    event.stopPropagation();
    if (menu.hidden || sheetCloseTimer) openMenu(); else closeMenu();
  });
  menu.addEventListener("click", function (event) {
    var action = event.target.closest("[data-hero-action]");
    if (!action || action.disabled) return;
    if (action.dataset.heroAction === "visibility") {
      hidden = !hidden;
      stopResize();
      setVisibility();
      try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
      closeMenu();
    } else if (action.dataset.heroAction === "resize") {
      startResize();
    }
  });
  toolbar.querySelector("[data-hero-resize-done]").addEventListener("click", stopResize);
  handles.querySelectorAll("button").forEach(function (button) {
    button.tabIndex = -1;
    button.addEventListener("pointerdown", beginDrag);
  });
  window.addEventListener("pointermove", moveDrag, { passive: false });
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  window.addEventListener("scroll", positionHandles, true);
  window.addEventListener("scroll", positionEmbeddedSheet, { passive: true });
  backdrop.addEventListener("click", function () { closeMenu(); });
  menu.addEventListener("pointerdown", beginSheetSwipe);
  menu.addEventListener("pointerup", endSheetSwipe);
  menu.addEventListener("pointercancel", function () { sheetPointerStartY = null; });
  document.addEventListener("keydown", function (event) {
    if (!menu.hidden) {
      if (event.key === "Escape") { event.preventDefault(); closeMenu(); return; }
      trapSheetFocus(event);
    } else if (event.key === "Escape" && resizing) stopResize();
  });
  window.addEventListener("resize", function () {
    positionEmbeddedSheet();
    if (resizing) { positionHandles(); return; }
    if (!customSize || !saved) return;
    // Recalcule la taille depuis ses proportions mémorisées, sans écraser
    // les dimensions choisies lorsque le téléphone change d'orientation.
    applySavedSize();
  });

  var style = document.createElement("style");
  style.id = "hesed-hero-controls-styles";
  style.textContent = [
    ".hesed-hero-resize-shell{position:relative;display:block;width:100%;max-width:none;min-width:0;margin-inline:auto;box-sizing:border-box;transform:translate(0,0);touch-action:pan-y}",
    ".hesed-hero-resize-shell > #hesedHomeHero,.hesed-hero-resize-shell > #hesedMemoryHero{width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;box-sizing:border-box!important}",
    ".hesed-hero-resize-handles,.hesed-hero-resize-handle{touch-action:none!important;user-select:none!important;-webkit-user-select:none!important;-webkit-touch-callout:none!important}",
    // Quand l’accueil est masqué, son conteneur libère aussi sa hauteur et ses marges.
    ".hesed-hero-resize-shell.is-hidden{display:none!important;width:0!important;height:0!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important}",
    ".hesed-archives-hero-shell,.hesed-memory-hero-shell{width:100%!important;max-width:100%!important;margin-inline:0!important}",
    ".hesed-memory-hero-shell{width:calc(100% - 4mm)}",
    ".hesed-hero-controls{position:relative!important;display:flex!important;justify-content:flex-end!important;align-items:center!important;gap:8px!important;width:100%!important;min-width:0!important;margin:0 0 8px!important;padding:0!important;z-index:30!important}",
    ".hesed-hero-menu-trigger{display:inline-flex!important;align-items:center!important;justify-content:center!important;width:42px!important;min-width:42px!important;height:38px!important;min-height:38px!important;margin:0!important;padding:0!important;border:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 35%,var(--bordure,rgba(120,110,140,.25)))!important;border-radius:12px!important;background:var(--surface,rgba(255,255,255,.82))!important;color:var(--text,#282333)!important;box-shadow:0 5px 16px rgba(35,20,60,.12)!important;font-size:17px!important;font-weight:800!important;letter-spacing:2px!important;line-height:1!important;cursor:pointer!important;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}",
    ".hesed-hero-menu-trigger:hover,.hesed-hero-menu-trigger.is-open{transform:translateY(-1px);box-shadow:0 8px 20px rgba(35,20,60,.16)!important}",
    "html body #screen-home .hesed-hero-menu-trigger{display:inline-flex!important;position:relative!important;right:auto!important;top:auto!important;float:none!important;margin:0!important;width:42px!important;min-width:42px!important;height:38px!important;min-height:38px!important;padding:0!important;background:var(--papier,#fff)!important;color:var(--encre,#282333)!important;border:1px solid var(--bordure,rgba(130,110,160,.25))!important;border-radius:12px!important}",
    ".hesed-archives-hero-controls .hesed-hero-menu-trigger{background:var(--papier,#fff)!important;color:var(--encre,#282333)!important;border-color:var(--bordure,rgba(130,110,160,.25))!important}",
    ".hesed-archives-hero-controls .hesed-hero-options-menu{background:var(--papier,#fff)!important;color:var(--encre,#282333)!important;border-color:var(--bordure,rgba(130,110,160,.25))!important}",
    ".hesed-archives-hero-controls .hesed-hero-resize-toolbar{background:var(--papier,#fff)!important;color:var(--encre,#282333)!important;border-color:var(--bordure,rgba(130,110,160,.25))!important}",
    ".hesed-hero-options-menu{position:absolute!important;top:calc(100% + 7px)!important;right:0!important;z-index:1000!important;display:grid!important;gap:5px!important;width:min(290px,calc(100vw - 32px))!important;padding:8px!important;border:1px solid var(--border,var(--bordure,rgba(130,110,160,.25)))!important;border-radius:15px!important;background:var(--surface,#fff)!important;color:var(--text,#292333)!important;box-shadow:0 16px 38px rgba(25,15,45,.2)!important;backdrop-filter:blur(18px)!important;-webkit-backdrop-filter:blur(18px)!important}",
    ".hesed-hero-options-menu[hidden],.hesed-hero-resize-toolbar[hidden],.hesed-hero-resize-handles[hidden]{display:none!important}",
    ".hesed-hero-option{display:flex!important;flex-direction:column!important;align-items:flex-start!important;gap:3px!important;width:100%!important;min-height:46px!important;padding:10px 12px!important;border:0!important;border-radius:10px!important;background:transparent!important;color:inherit!important;text-align:left!important;font:inherit!important;cursor:pointer!important}",
    ".hesed-hero-option:hover,.hesed-hero-option:focus-visible{background:color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 10%,transparent)!important;outline:none}",
    ".hesed-hero-option small{font-size:11px!important;opacity:.65!important}",
    ".hesed-hero-option:disabled{opacity:.4!important;cursor:not-allowed!important}",
    ".hesed-hero-resize-toolbar{position:fixed!important;top:12px!important;right:12px!important;z-index:99999!important;display:flex!important;align-items:center!important;justify-content:space-between!important;gap:10px!important;width:min(390px,calc(100vw - 24px))!important;margin:0!important;padding:8px 10px!important;border:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 30%,transparent)!important;border-radius:12px!important;background:var(--surface,#fff)!important;color:var(--text,#282333)!important;box-shadow:0 12px 32px rgba(0,0,0,.2)!important;font-size:12px!important}",
    ".hesed-hero-resize-toolbar button{flex:0 0 auto!important;border:0!important;border-radius:9px!important;padding:7px 11px!important;background:var(--theme-primary,var(--accent,#7c3aed))!important;color:#fff!important;font:inherit!important;font-weight:700!important;cursor:pointer!important}",
    "html body #screen-home .hesed-hero-resize-shell>#hesedHomeHero.hero,html body[data-page=home] .hesed-hero-resize-shell>#hesedMemoryHero.hesed-memory-hero.hero.aurore-hero-morph{width:100%!important;max-width:100%!important;min-width:0!important;position:relative!important;left:auto!important;right:auto!important;transform:none!important;margin:0!important;box-sizing:border-box!important}",
    "html body #screen-home .hesed-hero-resize-shell.has-custom-size>#hesedHomeHero.hero,html body[data-page=home] .hesed-hero-resize-shell.has-custom-size>#hesedMemoryHero.hesed-memory-hero.hero.aurore-hero-morph{width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;box-sizing:border-box!important}",
    ".hesed-hero-resize-shell.is-resizing{outline:none!important;outline-offset:0!important}",
    ".hesed-hero-resize-frame{position:fixed!important;z-index:2147483000!important;box-sizing:border-box!important;border:0!important;border-radius:0!important;clip-path:none!important;pointer-events:none!important;background:transparent!important;transform:none!important;box-shadow:none!important}",
    ".hesed-hero-contour-svg{display:block!important;width:100%!important;height:100%!important;overflow:visible!important}",
    ".hesed-hero-contour-line{fill:none!important;stroke:var(--theme-primary,var(--accent,#7c3aed))!important;stroke-width:3.5!important;stroke-dasharray:9 6!important;stroke-linejoin:round!important;vector-effect:non-scaling-stroke!important;filter:drop-shadow(0 1px 2px rgba(255,255,255,.9))!important}",
    ".hesed-hero-resize-handles .hesed-hero-resize-handle{left:auto!important;right:auto!important;top:auto!important;bottom:auto!important;transform:none!important;z-index:2!important}",
    ".hesed-hero-resize-handles .handle-n{left:50%!important;top:-13px!important;transform:translateX(-50%)!important}",
    ".hesed-hero-resize-handles .handle-s{left:50%!important;bottom:-13px!important;transform:translateX(-50%)!important}",
    ".hesed-hero-resize-handles .handle-e{right:-13px!important;top:50%!important;transform:translateY(-50%)!important}",
    ".hesed-hero-resize-handles .handle-w{left:-13px!important;top:50%!important;transform:translateY(-50%)!important}",
    ".hesed-hero-resize-handles .handle-ne{right:-11px!important;top:-11px!important}",
    ".hesed-hero-resize-handles .handle-nw{left:-11px!important;top:-11px!important}",
    ".hesed-hero-resize-handles .handle-se{right:-11px!important;bottom:-11px!important}",
    ".hesed-hero-resize-handles .handle-sw{left:-11px!important;bottom:-11px!important}",
    ".hesed-hero-resize-frame[hidden]{display:none!important}",
    ".hesed-hero-resize-handles{position:absolute!important;inset:0!important;z-index:80!important;pointer-events:none!important}",
    ".hesed-hero-resize-handle{position:absolute!important;display:block!important;width:22px!important;height:22px!important;min-width:22px!important;min-height:22px!important;margin:0!important;padding:0!important;border:2px solid #fff!important;border-radius:50%!important;background:var(--theme-primary,var(--accent,#7c3aed))!important;box-shadow:0 1px 8px rgba(0,0,0,.32)!important;pointer-events:auto!important;touch-action:none!important;cursor:move!important}",
    ".hesed-hero-resize-handle.handle-n{top:-11px!important;left:calc(50% - 11px)!important;cursor:ns-resize!important;width:34px!important;height:12px!important;min-height:12px!important;border-radius:9px!important}",
    ".hesed-hero-resize-handle.handle-s{bottom:-11px!important;left:calc(50% - 11px)!important;cursor:ns-resize!important;width:34px!important;height:12px!important;min-height:12px!important;border-radius:9px!important}",
    ".hesed-hero-resize-handle.handle-e{right:-11px!important;top:calc(50% - 11px)!important;cursor:ew-resize!important;width:12px!important;height:34px!important;min-width:12px!important;border-radius:9px!important}",
    ".hesed-hero-resize-handle.handle-w{left:-11px!important;top:calc(50% - 11px)!important;cursor:ew-resize!important;width:12px!important;height:34px!important;min-width:12px!important;border-radius:9px!important}",
    ".hesed-hero-resize-handle.handle-ne{top:-11px!important;right:-11px!important;cursor:nesw-resize!important}",
    ".hesed-hero-resize-handle.handle-nw{top:-11px!important;left:-11px!important;cursor:nwse-resize!important}",
    ".hesed-hero-resize-handle.handle-se{bottom:-11px!important;right:-11px!important;cursor:nwse-resize!important}",
    ".hesed-hero-resize-handle.handle-sw{bottom:-11px!important;left:-11px!important;cursor:nesw-resize!important}",
    ".hesed-hero-resize-handle:focus-visible{outline:3px solid var(--theme-secondary,#c4b5fd)!important;outline-offset:3px!important}",
    "@media(max-width:640px){.hesed-archives-hero-shell{width:100%}.hesed-hero-menu-trigger{width:40px!important;min-width:40px!important;height:36px!important;min-height:36px!important}.hesed-hero-resize-handle{width:26px!important;height:26px!important;min-width:26px!important;min-height:26px!important}.hesed-hero-resize-handle.handle-n,.hesed-hero-resize-handle.handle-s{width:42px!important;height:18px!important;min-height:18px!important}.hesed-hero-resize-handle.handle-e,.hesed-hero-resize-handle.handle-w{width:18px!important;height:42px!important;min-width:18px!important}}",
    ".hesed-hero-menu-head{display:flex!important;align-items:center!important;gap:10px!important;padding:8px 8px 12px!important;border-bottom:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 18%,transparent)!important;margin-bottom:3px!important}",
    ".hesed-hero-menu-mark{display:grid!important;place-items:center!important;flex:0 0 36px!important;width:36px!important;height:36px!important;border-radius:12px!important;background:linear-gradient(145deg,var(--theme-primary,var(--accent,#7c3aed)),var(--theme-secondary,var(--accent-light,#b58cff)))!important;color:#fff!important;font-size:17px!important;font-weight:900!important;box-shadow:0 5px 14px color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 25%,transparent)!important}",
    ".hesed-hero-menu-heading{display:grid!important;gap:3px!important;min-width:0!important;flex:1!important}.hesed-hero-menu-heading strong{font-size:13px!important;font-weight:850!important;letter-spacing:-.01em!important}.hesed-hero-menu-heading small{font-size:10px!important;opacity:.62!important}",
    ".hesed-hero-menu-close{display:grid!important;place-items:center!important;flex:0 0 30px!important;width:30px!important;height:30px!important;border:0!important;border-radius:9px!important;background:color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 9%,transparent)!important;color:inherit!important;font-size:20px!important;line-height:1!important}",
    ".hesed-hero-options-menu{width:min(330px,calc(100vw - 28px))!important;padding:12px!important;border-radius:18px!important;background:var(--surface,var(--papier,#fff))!important;color:var(--text,var(--encre,#292333))!important;border:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 22%,var(--border,rgba(130,110,160,.2)))!important;box-shadow:0 20px 48px rgba(30,18,52,.22),0 3px 10px rgba(30,18,52,.08)!important}",
    ".hesed-hero-option{display:flex!important;flex-direction:row!important;align-items:center!important;gap:11px!important;min-height:64px!important;padding:10px!important;border-radius:13px!important}",
    ".hesed-hero-option-icon{display:grid!important;place-items:center!important;flex:0 0 38px!important;width:38px!important;height:38px!important;border-radius:12px!important;background:color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 12%,transparent)!important;color:var(--theme-primary,var(--accent,#7c3aed))!important;font-size:19px!important;font-weight:800!important}",
    ".hesed-hero-option-icon.resize-icon{background:color-mix(in srgb,var(--theme-secondary,var(--accent-light,#b58cff)) 20%,transparent)!important;color:var(--theme-primary,var(--accent,#7c3aed))!important}",
    ".hesed-hero-option-copy{display:grid!important;gap:4px!important;min-width:0!important;text-align:left!important}.hesed-hero-option-copy strong{font-size:12px!important;font-weight:800!important}.hesed-hero-option-copy small{font-size:10px!important;line-height:1.35!important;opacity:.64!important}",
    ".hesed-hero-resize-toolbar{top:auto!important;right:12px!important;bottom:calc(14px + env(safe-area-inset-bottom,0px))!important;left:12px!important;width:auto!important;max-width:520px!important;margin-inline:auto!important;padding:11px 13px!important;border-radius:16px!important;background:var(--surface,var(--papier,#fff))!important;color:var(--text,var(--encre,#292333))!important;border:1px solid color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 24%,transparent)!important;box-shadow:0 16px 38px rgba(25,15,45,.22)!important}",
    ".hesed-resize-status{display:flex!important;align-items:center!important;gap:9px!important;min-width:0!important}.hesed-resize-status>i{display:block!important;flex:0 0 9px!important;width:9px!important;height:9px!important;border-radius:50%!important;background:var(--theme-primary,var(--accent,#7c3aed))!important;box-shadow:0 0 0 4px color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 14%,transparent)!important}.hesed-resize-status>span{display:grid!important;gap:3px!important}.hesed-resize-status strong{font-size:11px!important;font-weight:850!important}.hesed-resize-status small{font-size:10px!important;opacity:.65!important;line-height:1.3!important}",
    ".hesed-hero-resize-handle{width:30px!important;height:30px!important;min-width:30px!important;min-height:30px!important;border:3px solid #fff!important;box-shadow:0 2px 12px rgba(0,0,0,.38)!important;z-index:82!important}",
    ".hesed-hero-resize-handle.handle-n,.hesed-hero-resize-handle.handle-s{width:48px!important;height:18px!important;min-width:48px!important;min-height:18px!important;border-radius:12px!important}",
    ".hesed-hero-resize-handle.handle-e,.hesed-hero-resize-handle.handle-w{width:18px!important;height:48px!important;min-width:18px!important;min-height:48px!important;border-radius:12px!important}",
    ".hesed-hero-resize-shell.is-resizing{outline:none!important;outline-offset:0!important}",
    ".hesed-hero-resize-handles{z-index:2147483001!important;overflow:visible!important}",
    "@media(max-width:640px){.hesed-hero-options-menu{right:0!important;width:min(330px,calc(100vw - 28px))!important}.hesed-hero-resize-toolbar{left:10px!important;right:10px!important;bottom:calc(10px + env(safe-area-inset-bottom,0px))!important;padding:10px!important}.hesed-hero-resize-handle.handle-n,.hesed-hero-resize-handle.handle-s{width:48px!important;height:20px!important;min-height:20px!important}.hesed-hero-resize-handle.handle-e,.hesed-hero-resize-handle.handle-w{width:20px!important;height:48px!important;min-width:20px!important}}",
    "@media(prefers-reduced-motion:reduce){.hesed-hero-menu-trigger{transition:none!important}}"
  ].join("\n");
  style.textContent += [
    ".hesed-hero-options-menu{position:fixed!important;top:0;left:0;right:auto;z-index:2147483000!important;max-height:min(75vh,520px)!important;overflow:auto!important;overscroll-behavior:contain!important}",
    ".hesed-hero-resize-toolbar{z-index:2147483002!important;}",
    ".hesed-hero-resize-handles{position:fixed!important;inset:auto!important;right:auto!important;bottom:auto!important;width:0;height:0;z-index:2147483001!important;overflow:visible!important;pointer-events:none!important;transform:none!important}",
    ".hesed-hero-resize-handle{position:absolute!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;touch-action:none!important;appearance:none!important;-webkit-appearance:none!important;z-index:2147483002!important}",
    ".hesed-hero-resize-handle.handle-n{top:-16px!important;left:calc(50% - 27px)!important;width:54px!important;height:32px!important;min-width:54px!important;min-height:32px!important;border-radius:14px!important;cursor:ns-resize!important}",
    ".hesed-hero-resize-handle.handle-s{bottom:-16px!important;left:calc(50% - 27px)!important;width:54px!important;height:32px!important;min-width:54px!important;min-height:32px!important;border-radius:14px!important;cursor:ns-resize!important}",
    ".hesed-hero-resize-handle.handle-e{right:-16px!important;top:calc(50% - 27px)!important;width:32px!important;height:54px!important;min-width:32px!important;min-height:54px!important;border-radius:14px!important;cursor:ew-resize!important}",
    ".hesed-hero-resize-handle.handle-w{left:-16px!important;top:calc(50% - 27px)!important;width:32px!important;height:54px!important;min-width:32px!important;min-height:54px!important;border-radius:14px!important;cursor:ew-resize!important}",
    ".hesed-hero-resize-handle.handle-ne{top:-16px!important;right:-16px!important;width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;cursor:nesw-resize!important}",
    ".hesed-hero-resize-handle.handle-nw{top:-16px!important;left:-16px!important;width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;cursor:nwse-resize!important}",
    ".hesed-hero-resize-handle.handle-se{bottom:-16px!important;right:-16px!important;width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;cursor:nwse-resize!important}",
    ".hesed-hero-resize-handle.handle-sw{bottom:-16px!important;left:-16px!important;width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;cursor:nesw-resize!important}",
    "@media(max-width:640px){.hesed-hero-resize-handle{border-width:3px!important;box-shadow:0 3px 14px rgba(0,0,0,.42)!important}.hesed-hero-options-menu{width:min(330px,calc(100vw - 24px))!important}}"
  ].join("\n");
  style.textContent += [
    ".hesed-hero-menu-trigger{width:36px!important;min-width:36px!important;height:36px!important;min-height:36px!important;padding:0!important;border:1px solid var(--bordure,rgba(255,255,255,.22))!important;border-radius:50%!important;background:transparent!important;color:var(--encre,var(--text,#eee))!important;box-shadow:none!important;font-size:23px!important;font-weight:400!important;letter-spacing:0!important;line-height:1!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}",
    "html body #screen-home .hesed-hero-menu-trigger{width:36px!important;min-width:36px!important;height:36px!important;min-height:36px!important;border-radius:50%!important;background:transparent!important;color:var(--encre,var(--text,#eee))!important;border:1px solid var(--bordure,rgba(255,255,255,.22))!important;box-shadow:none!important}",
    ".hesed-hero-menu-trigger:hover,.hesed-hero-menu-trigger.is-open{transform:none!important;box-shadow:none!important}",
    ".hesed-hero-sheet-backdrop{position:fixed;inset:0;z-index:2147482998;background:rgba(0,0,0,.58);opacity:0;transition:opacity 250ms ease}",
    ".hesed-hero-sheet-backdrop.is-visible{opacity:1}",
    ".hesed-hero-options-menu{position:fixed!important;top:auto!important;right:0!important;bottom:0!important;left:0!important;z-index:2147482999!important;display:block!important;width:100%!important;max-width:none!important;max-height:min(70vh,520px)!important;overflow:auto!important;overscroll-behavior:contain!important;padding:10px 16px calc(16px + env(safe-area-inset-bottom,0px))!important;margin:0!important;border:0!important;border-top:1px solid var(--bordure,rgba(255,255,255,.2))!important;border-radius:16px 16px 0 0!important;background:var(--surface,var(--papier,#17171d))!important;color:var(--text,var(--encre,#f4f2f8))!important;box-shadow:0 -12px 36px rgba(0,0,0,.24)!important;transform:translateY(100%)!important;opacity:1!important;transition:transform 250ms ease!important;backdrop-filter:blur(18px)!important;-webkit-backdrop-filter:blur(18px)!important}",
    ".hesed-hero-options-menu.is-visible{transform:translateY(0)!important}",
    ".hesed-hero-options-menu[hidden],.hesed-hero-sheet-backdrop[hidden]{display:none!important}",
    ".hesed-hero-sheet-handle{width:36px;height:4px;margin:0 auto 12px;border-radius:99px;background:var(--text-muted,rgba(150,150,160,.65))}",
    ".hesed-hero-menu-head{display:block!important;margin:0!important;padding:0 4px 8px!important;border:0!important}",
    ".hesed-hero-menu-head strong{font-size:15px!important;font-weight:500!important;letter-spacing:0!important}",
    ".hesed-hero-option{display:flex!important;flex-direction:row!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;width:100%!important;min-height:48px!important;padding:0 4px!important;margin:0!important;border:0!important;border-bottom:1px solid var(--bordure,rgba(255,255,255,.12))!important;border-radius:0!important;background:transparent!important;color:inherit!important;text-align:left!important;font:inherit!important;cursor:pointer!important}",
    ".hesed-hero-option:last-child{border-bottom:0!important}",
    ".hesed-hero-option-copy{display:block!important;flex:1!important;min-width:0!important;text-align:left!important}",
    ".hesed-hero-option-copy strong{font-size:14px!important;font-weight:500!important}",
    ".hesed-hero-option-arrow{flex:0 0 auto!important;font-size:25px!important;line-height:1!important;opacity:.65!important}",
    ".hesed-hero-option:hover,.hesed-hero-option:focus-visible{background:color-mix(in srgb,var(--theme-primary,var(--accent,#7c3aed)) 9%,transparent)!important;outline-offset:-2px!important}",
    ".hesed-hero-options-menu[hidden]{display:none!important}",
    ".hesed-hero-sheet-open{overscroll-behavior:none}",
    "@media(prefers-reduced-motion:reduce){.hesed-hero-options-menu,.hesed-hero-sheet-backdrop{transition:none!important}}",
    "@media(max-width:380px){.hesed-hero-options-menu{padding-left:14px!important;padding-right:14px!important}}",
  ].join("\n");
  if (isEmbedded) {
    style.textContent += "\n.hesed-hero-sheet-backdrop{position:absolute;inset:0}.hesed-hero-options-menu{position:absolute!important;bottom:auto!important}";
  }
  document.head.appendChild(style);
  // Les styles de l'en-tête sont parfois chargés tardivement par un autre
  // script. Replacer ce correctif après leur chargement pour garder la main.
  function raiseHeroControlsStyles() {
    if (style.parentNode) style.parentNode.removeChild(style);
    document.head.appendChild(style);
  }
  if (document.readyState === "complete") raiseHeroControlsStyles();
  else window.addEventListener("load", raiseHeroControlsStyles, { once: true });

  if (saved) applySavedSize();
  setVisibility();
})();
