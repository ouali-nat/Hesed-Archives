(function () {
  "use strict";

  var hero = document.getElementById("hesedHomeHero") || document.getElementById("hesedMemoryHero");
  if (!hero || hero.dataset.hesedControlsReady === "1") return;
  hero.dataset.hesedControlsReady = "1";

  var isMemory = hero.id === "hesedMemoryHero";
  var hiddenKey = isMemory ? "eneles:memory-hero-hidden" : "eneles:home-hero-hidden";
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
  trigger.setAttribute("aria-label", "Options d’affichage de l’accueil");
  trigger.setAttribute("aria-haspopup", "true");
  trigger.setAttribute("aria-expanded", "false");

  var options = controlRow.querySelector(".hesed-hero-options");
  if (!options) {
    options = document.createElement("div");
    options.className = "hesed-hero-options";
    controlRow.appendChild(options);
  }
  options.innerHTML = '<button type="button" data-action="visibility">Masquer l’accueil</button>';
  options.hidden = true;

  var hidden = false;
  try {
    hidden = localStorage.getItem(hiddenKey) === "1";
    // Supprime les anciennes dimensions personnalisées : le héros retrouve
    // toujours sa taille CSS de base.
    localStorage.removeItem(isMemory ? "hesed:memory-hero-size-v3" : "hesed:archives-hero-size-v3");
    localStorage.removeItem(isMemory ? "eneles:memory-hero-size-v1" : "eneles:archives-hero-size-v1");
  } catch (_) {}

  function setVisibility() {
    hero.hidden = hidden;
    hero.setAttribute("aria-hidden", String(hidden));
    hero.classList.toggle("hesed-hero-hidden", hidden);
    var visibility = options.querySelector('[data-action="visibility"]');
    if (visibility) visibility.textContent = hidden ? "Afficher l’accueil" : "Masquer l’accueil";
  }

  function closeOptions() {
    options.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", function (event) {
    event.stopPropagation();
    options.hidden = !options.hidden;
    trigger.setAttribute("aria-expanded", String(!options.hidden));
  });

  document.addEventListener("pointerdown", function (event) {
    if (!controlRow.contains(event.target)) closeOptions();
  });

  options.addEventListener("click", function (event) {
    var action = event.target.closest('[data-action="visibility"]');
    if (!action) return;
    hidden = !hidden;
    setVisibility();
    try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
    closeOptions();
  });

  var style = document.createElement("style");
  style.id = "hesed-hero-controls-styles-v3";
  style.textContent = [
    ".hesed-hero-controls{position:relative;display:flex;align-items:center;justify-content:flex-end;gap:8px;margin:0 auto 8px;max-width:100%;z-index:5}",
    ".hesed-hero-menu-trigger{width:38px!important;height:38px!important;min-width:38px!important;min-height:38px!important;padding:0!important;border-radius:50%!important}",
    ".hesed-hero-options{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
    ".hesed-hero-options[hidden]{display:none!important}",
    ".hesed-hero-options button{min-height:38px;padding:7px 12px;border:1px solid var(--border,rgba(130,110,160,.25));border-radius:10px;background:var(--surface,#fff);color:var(--text,#282333);font:inherit;font-size:12px;cursor:pointer}",
    ".hesed-hero-hidden,#hesedHomeHero[hidden],#hesedMemoryHero[hidden]{display:none!important}"
  ].join("\n");
  if (!document.getElementById(style.id)) document.head.appendChild(style);

  setVisibility();
  window.hesedSetHeroVisible = function (visible) {
    hidden = !visible;
    setVisibility();
    try { localStorage.setItem(hiddenKey, hidden ? "1" : "0"); } catch (_) {}
    return !hidden;
  };
  window.hesedIsHeroVisible = function () { return !hidden; };
})();
