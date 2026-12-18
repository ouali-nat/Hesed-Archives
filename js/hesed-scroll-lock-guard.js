/* Hesed — garde de cohérence des verrous de défilement des modales.
   Le document reste verrouillé uniquement tant qu'une modale concernée est réellement visible. */
(function () {
  'use strict';

  function initialiserGardeDefilement() {
    var body = document.body;
    if (!body) return;

    var modalProfil = document.getElementById('profileInfoModal');
    var modalesCompte = [
      document.getElementById('logoutConfirmModal'),
      document.getElementById('logoutFinalChoiceModal')
    ].filter(Boolean);

    function profilVisible() {
      return !!(modalProfil &&
        modalProfil.classList.contains('show') &&
        modalProfil.getAttribute('aria-hidden') !== 'true');
    }

    function compteVisible(modal) {
      return !!(modal &&
        modal.getAttribute('aria-hidden') !== 'true' &&
        window.getComputedStyle(modal).display !== 'none');
    }

    function synchroniserVerrous() {
      var profilOuvert = profilVisible();
      var compteOuvert = modalesCompte.some(compteVisible);

      if (body.classList.contains('profile-modal-open') !== profilOuvert) {
        body.classList.toggle('profile-modal-open', profilOuvert);
      }
      if (body.classList.contains('logout-modal-open') !== compteOuvert) {
        body.classList.toggle('logout-modal-open', compteOuvert);
      }
    }

    // Corrige immédiatement tout verrou résiduel après un chargement/rechargement.
    synchroniserVerrous();

    // Suit uniquement les attributs qui déterminent réellement la visibilité des modales.
    if (typeof MutationObserver === 'function') {
      var observer = new MutationObserver(synchroniserVerrous);
      observer.observe(body, { attributes: true, attributeFilter: ['class'] });
      if (modalProfil) {
        observer.observe(modalProfil, {
          attributes: true,
          attributeFilter: ['class', 'aria-hidden']
        });
      }
      modalesCompte.forEach(function (modal) {
        observer.observe(modal, {
          attributes: true,
          attributeFilter: ['style', 'aria-hidden']
        });
      });
    }

    window.addEventListener('pageshow', synchroniserVerrous, { passive: true });
    window.addEventListener('pagehide', synchroniserVerrous, { passive: true });
    window.addEventListener('popstate', synchroniserVerrous, { passive: true });
    document.addEventListener('visibilitychange', synchroniserVerrous, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialiserGardeDefilement, { once: true });
  } else {
    initialiserGardeDefilement();
  }
})();
