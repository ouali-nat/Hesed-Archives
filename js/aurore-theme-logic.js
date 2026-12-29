// ---------- THÈME (clair / sombre / système) ----------
  // Choix persisté dans localStorage. L'attribut data-theme sur <html> pilote
  // le CSS (voir le bloc de style dédié au thème, plus haut dans le head). Une version très
  // courte de cette logique tourne déjà en tête de <head> pour éviter un flash
  // du mauvais thème au chargement ; ce bloc-ci prend le relais pour la partie
  // interactive (boutons, changement à la volée, suivi du système en direct).
  const THEME_CLE = 'auraster-theme';
  const prefereClairMedia = window.matchMedia('(prefers-color-scheme: light)');

  function resoudreThemeAffiche(choix) {
    if (choix === 'systeme') return prefereClairMedia.matches ? 'clair' : 'sombre';
    return choix;
  }

  function appliquerChoixTheme(choix) {
    const root = document.documentElement;
    const couleur = root.getAttribute('data-color-theme');
    const verrouille = couleur === 'blanc-pur' ? 'clair' : (couleur === 'noir-pur' ? 'sombre' : null);

    // Garde-fou central : même un clic programmatique ne peut pas créer
    // Blanc + sombre, ni Noir + clair. Les autres palettes restent libres.
    if (verrouille) choix = verrouille;

    const affiche = resoudreThemeAffiche(choix);
    root.setAttribute('data-theme', affiche === 'clair' ? 'light' : 'dark');
    root.setAttribute('data-theme-choix', choix);
    const modeAffiche = affiche === 'clair' ? 'light' : 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', modeAffiche === 'light' ? '#FFFFFF' : '#000000');
    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) metaScheme.setAttribute('content', modeAffiche);
    root.style.colorScheme = modeAffiche;
    const appleStatus = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatus) appleStatus.setAttribute('content', modeAffiche === 'light' ? 'default' : 'black');
    try { localStorage.setItem(THEME_CLE, choix); } catch (e) {}

    document.querySelectorAll('.theme-switch-btn').forEach(btn => {
      const incompatible = !!verrouille && btn.dataset.themeChoice !== verrouille;
      btn.disabled = incompatible;
      btn.setAttribute('aria-disabled', incompatible ? 'true' : 'false');
      btn.setAttribute('aria-pressed', btn.dataset.themeChoice === choix ? 'true' : 'false');
      if (incompatible) {
        btn.title = couleur === 'blanc-pur'
          ? 'Le thème Blanc utilise obligatoirement le mode clair.'
          : 'Le thème Noir utilise obligatoirement le mode sombre.';
      } else {
        btn.title = btn.dataset.themeChoice === 'clair' ? 'Thème clair'
          : btn.dataset.themeChoice === 'sombre' ? 'Thème sombre' : 'Thème système';
      }
    });
  }

  window.__hesedApplyThemeChoice = appliquerChoixTheme;

  document.querySelectorAll('.theme-switch-btn').forEach(btn => {
    const host = btn.querySelector('.theme-icon-host');
    host.innerHTML = ICONS[host.dataset.icon];
    btn.addEventListener('click', () => appliquerChoixTheme(btn.dataset.themeChoice));
  });

  appliquerChoixTheme(localStorage.getItem(THEME_CLE) || 'systeme');

  // Si l'utilisateur a choisi "Système" et change la préférence de son appareil
  // pendant qu'il a le site ouvert, le thème suit immédiatement, sans rechargement.
  prefereClairMedia.addEventListener('change', () => {
    if ((localStorage.getItem(THEME_CLE) || 'systeme') === 'systeme') appliquerChoixTheme('systeme');
  });

  // Filet de sécurité : toute erreur JS imprévue s'affiche dans le journal de dépôt si ouvert
  window.addEventListener('error', function(e){
    const debugBox = document.getElementById('depotDebug');
    const debugLog = document.getElementById('depotDebugLog');
    if (debugBox && debugBox.style.display === 'block' && debugLog) {
      const line = document.createElement('div');
      line.style.color = '#ff6b6b';
      line.textContent = '• Erreur JavaScript imprévue : ' + e.message + ' (' + (e.filename || '') + ':' + (e.lineno || '') + ')';
      debugLog.appendChild(line);
    }

  });

  