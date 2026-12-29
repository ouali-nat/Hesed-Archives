(function(){
  const COLOR_THEME_KEY='auraster-color-theme';

  // Palette finale : 13 couleurs d'origine conservées (différence nette entre elles)
  // + 5 nuances nouvelles, toutes à plus de ~28 de distance perceptuelle (ΔE Lab) des autres.
  const VALID_COLOR_THEMES=["violet","rouge","vert","bleu","orange","rose","lime","bordeaux","azur","jaune","olive","chocolat","sauge","magenta","noir-pur","blanc-pur","gris-pur","petrole-cuivre","prune-rouge","rose-sable","sarcelle-creme"];

  // Couleurs retirées car trop proches d'une autre (ΔE < 18) → équivalent conservé.
  // Un ancien choix enregistré est converti automatiquement.
  const RETIREES={"indigo":"violet","emeraude":"vert","corail":"rouge","terre-orange":"orange","nuit-peche":"petrole-cuivre"};

  // Nuances d’accent uniquement. Noir, blanc et gris sont des neutres
  // structurels des modes clair/sombre, pas des choix de couleur autonomes.
  const NOUVELLES={
    jaune:['#D9A406','#FCD34D','#8A6100'],
    olive:['#6B7A2A','#A7B85F','#4A5520'],
    chocolat:['#8A4A1C','#D49A6A','#5C300F'],
    sauge:['#6E9A7E','#B5D3BF','#4A7A5C'],
    magenta:['#D946EF','#F0ABFC','#A21CAF']
  };

  // Noms courts : une seule couleur dominante par choix (celle de la pastille).
  const NOMS={"violet":"Violet","rouge":"Rouge","vert":"Vert","bleu":"Bleu","orange":"Orange","rose":"Rose","lime":"Citron vert","bordeaux":"Bordeaux","azur":"Azur","jaune":"Jaune","olive":"Olive","chocolat":"Chocolat","sauge":"Sauge","magenta":"Magenta","noir-pur":"Noir","blanc-pur":"Blanc","gris-pur":"Gris","petrole-cuivre":"Pétrole","prune-rouge":"Prune","rose-sable":"Rose poudré","sarcelle-creme":"Sarcelle"};

  const META={"violet":"#6D28D9","rouge":"#B91C1C","vert":"#15803D","bleu":"#1D4ED8","orange":"#C85C0D","rose":"#BE185D","lime":"#65A30D","bordeaux":"#8B1E3F","azur":"#0369A1","jaune":"#A87B05","olive":"#4A5520","chocolat":"#5C300F","sauge":"#4A7A5C","magenta":"#A21CAF","noir-pur":"#000000","blanc-pur":"#FFFFFF","gris-pur":"#808080","petrole-cuivre":"#104C64","prune-rouge":"#341A2C","rose-sable":"#EFC1B5","sarcelle-creme":"#0D6B70"};

  function fermerFlyoutCouleur(){
    const flyout=document.getElementById('colorThemeFlyout');
    const bouton=document.getElementById('colorThemeBtn');
    if(flyout){ flyout.classList.remove('open'); flyout.setAttribute('aria-hidden','true'); }
    if(bouton) bouton.setAttribute('aria-expanded','false');
  }

  function appliquerCouleurSite(choix){
    if(RETIREES[choix]) choix=RETIREES[choix];
    if(!VALID_COLOR_THEMES.includes(choix)) choix='violet';
    const root=document.documentElement;
    // Panneau fermé d'abord, puis transitions coupées le temps du changement :
    // sinon des centaines d'éléments animent fond/ombre/clip-path en même temps
    // et l'application de la couleur paraît lente.
    fermerFlyoutCouleur();
    root.classList.add('color-switching');
    root.setAttribute('data-color-theme',choix);

    // Synchronisation unique couleur/mode : Noir force sombre, Blanc force clair.
    // Les autres couleurs libèrent les trois commandes (clair, sombre, système).
    const modeDemande = choix === 'blanc-pur' ? 'clair'
      : choix === 'noir-pur' ? 'sombre'
      : (root.getAttribute('data-theme-choix') || (localStorage.getItem('auraster-theme') || 'systeme'));
    if (typeof window.__hesedApplyThemeChoice === 'function') {
      window.__hesedApplyThemeChoice(modeDemande);
    } else {
      const modeVerrouille = choix === 'blanc-pur' ? 'clair' : choix === 'noir-pur' ? 'sombre' : null;
      const mode = modeVerrouille || modeDemande;
      root.setAttribute('data-theme',mode === 'clair' ? 'light' : 'dark');
      root.setAttribute('data-theme-choix',mode);
      try{localStorage.setItem('auraster-theme',mode);}catch(e){}
      document.querySelectorAll('.theme-switch-btn').forEach(btn=>{
        const bloque=!!modeVerrouille && btn.dataset.themeChoice!==modeVerrouille;
        btn.disabled=bloque;
        btn.setAttribute('aria-disabled',bloque?'true':'false');
        btn.setAttribute('aria-pressed',btn.dataset.themeChoice===mode?'true':'false');
      });
    }
    const fin=()=>root.classList.remove('color-switching');
    requestAnimationFrame(()=>requestAnimationFrame(fin));
    setTimeout(fin,800);
    try{localStorage.setItem(COLOR_THEME_KEY,choix);}catch(e){}
    document.querySelectorAll('.profile-theme-option, .theme-color-swatch').forEach(btn=>{
      btn.setAttribute('aria-pressed',btn.dataset.colorChoice===choix?'true':'false');
    });
    const label=document.getElementById('profileThemeCurrent');
    if(label) label.textContent=NOMS[choix]||'Violet';
    const flyoutLabel=document.getElementById('colorThemeFlyoutCurrent');
    if(flyoutLabel) flyoutLabel.textContent=NOMS[choix]||'Violet';
    const modeAffiche=root.getAttribute('data-theme')==='light'?'light':'dark';
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta) meta.setAttribute('content',modeAffiche==='light'?'#FFFFFF':'#000000');
    const scheme=modeAffiche;
    root.style.colorScheme=scheme;
    const appleStatus=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if(appleStatus) appleStatus.setAttribute('content',modeAffiche==='light'?'default':'black');
    const metaScheme=document.querySelector('meta[name="color-scheme"]');
    if(metaScheme) metaScheme.setAttribute('content',scheme);
  }

  // ---- Panneau glissant "Couleur du site", ancré près du sélecteur de thème ----
  function ouvrirFlyoutCouleur(){
    const flyout=document.getElementById('colorThemeFlyout');
    const bouton=document.getElementById('colorThemeBtn');
    if(flyout){ flyout.classList.add('open'); flyout.setAttribute('aria-hidden','false'); }
    if(bouton) bouton.setAttribute('aria-expanded','true');
  }
  function initFlyoutCouleur(){
    const bouton=document.getElementById('colorThemeBtn');
    const flyout=document.getElementById('colorThemeFlyout');
    if(!bouton || !flyout) return;
    bouton.addEventListener('click',(e)=>{
      e.stopPropagation();
      if(flyout.classList.contains('open')) fermerFlyoutCouleur();
      else ouvrirFlyoutCouleur();
    });
    // Un choix de couleur referme immédiatement le panneau.
    flyout.querySelectorAll('.theme-color-swatch').forEach(btn=>{
      btn.addEventListener('click',()=>{ fermerFlyoutCouleur(); });
    });
    document.addEventListener('click',(e)=>{
      if(!flyout.classList.contains('open')) return;
      if(flyout.contains(e.target) || bouton.contains(e.target)) return;
      fermerFlyoutCouleur();
    });
    document.addEventListener('keydown',(e)=>{
      if(e.key==='Escape') fermerFlyoutCouleur();
    });
  }

  // Met la liste des pastilles en accord avec la palette finale :
  // retire les couleurs trop proches, ajoute les nouvelles nuances.
  function synchroniserPastilles(){
    Object.keys(RETIREES).forEach(k=>{
      document.querySelectorAll('[data-color-choice="'+k+'"]').forEach(b=>b.remove());
    });
    const zone=document.getElementById('colorThemeFlyoutScroll');
    if(!zone) return;
    const avant=zone.querySelector('[data-color-choice="petrole-cuivre"]');
    Object.keys(NOUVELLES).forEach(k=>{
      if(zone.querySelector('[data-color-choice="'+k+'"]')) return;
      const b=document.createElement('button');
      b.type='button';
      b.className='theme-color-swatch';
      b.setAttribute('aria-pressed','false');
      b.setAttribute('data-color-choice',k);
      b.setAttribute('title',NOMS[k]);
      zone.insertBefore(b,avant||null);
    });
    // Les trois neutres sont des choix de thème à part entière.
    // Ils doivent être créés ici aussi : le HTML historique ne les contient pas
    // toujours, ce qui les faisait disparaître malgré leur présence dans VALID_COLOR_THEMES.
    ['noir-pur','blanc-pur','gris-pur'].forEach(k=>{
      if(zone.querySelector('[data-color-choice="'+k+'"]')) return;
      const b=document.createElement('button');
      b.type='button';
      b.className='theme-color-swatch';
      b.setAttribute('aria-pressed','false');
      b.setAttribute('data-color-choice',k);
      b.setAttribute('title',NOMS[k]);
      b.setAttribute('aria-label','Couleur du site : '+NOMS[k]);
      zone.insertBefore(b,avant||null);
    });

    // Nettoyage des cases orphelines ou sans couleur : une pastille vide
    // ne doit jamais apparaître dans la palette.
    zone.querySelectorAll('.theme-color-swatch').forEach(btn=>{
      const key=btn.dataset.colorChoice;
      if(!key || !VALID_COLOR_THEMES.includes(key)){
        btn.remove();
        return;
      }
      const n=NOMS[key];
      if(n) btn.setAttribute('title',n);
      // Chaque case reçoit une couleur explicite : aucune pastille transparente.
      if(META[key]) btn.style.setProperty('background',META[key],'important');
    });
    document.querySelectorAll('.profile-theme-option').forEach(btn=>{
      const key=btn.dataset.colorChoice;
      if(!key || !VALID_COLOR_THEMES.includes(key)){
        btn.remove();
        return;
      }
      const swatch=btn.querySelector('.profile-theme-swatch');
      if(swatch && META[key]) swatch.style.setProperty('background',META[key],'important');
    });
  }

  // Présentation uniquement visuelle : les couleurs deviennent de petits
  // carrés nets et compacts, sans modifier les boutons ni la logique de choix.
  function injectColorPickerDesign(){
    if(document.getElementById('aurore-color-picker-design')) return;
    const style=document.createElement('style');
    style.id='aurore-color-picker-design';
    style.textContent=`
      /* Carte Couleurs du profil — compacte, sombre et flottante, inspirée de Gemini. */
      .hesed-profile-colors-card{
        display:flex!important;flex-direction:column!important;gap:9px!important;
        width:100%!important;box-sizing:border-box!important;
        margin:12px 0 16px!important;padding:12px 13px!important;
        border:1px solid rgba(255,255,255,.10)!important;border-radius:19px!important;
        background:linear-gradient(145deg,rgba(20,20,24,.97),rgba(8,8,11,.94))!important;
        color:#f7f7f8!important;
        box-shadow:0 8px 24px rgba(0,0,0,.17),inset 0 1px 0 rgba(255,255,255,.045)!important;
      }
      .hesed-profile-colors-main{
        display:flex!important;align-items:center!important;justify-content:space-between!important;
        gap:12px!important;min-width:0!important;
      }
      .hesed-profile-colors-heading{display:flex!important;flex-direction:column!important;gap:2px!important;min-width:0!important}
      .hesed-profile-colors-heading .profile-theme-kicker{
        margin:0!important;color:rgba(255,255,255,.56)!important;
        font-size:10px!important;font-weight:600!important;letter-spacing:.025em!important;
      }
      .hesed-profile-colors-heading strong{
        color:#fff!important;font-size:16px!important;font-weight:650!important;line-height:1.2!important;
      }
      .hesed-profile-colors-card .profile-theme-current{
        flex:0 0 auto!important;padding:5px 9px!important;border-radius:999px!important;
        border:1px solid rgba(255,255,255,.13)!important;
        background:rgba(255,255,255,.075)!important;color:#f5f5f5!important;
        font-size:11px!important;font-weight:600!important;
      }
      .hesed-profile-colors-action{
        appearance:none!important;display:flex!important;align-items:center!important;gap:10px!important;
        width:100%!important;min-height:39px!important;padding:8px 10px!important;
        border:1px solid rgba(255,255,255,.09)!important;border-radius:12px!important;
        background:rgba(255,255,255,.065)!important;color:#f7f7f8!important;
        font:500 13px/1.2 system-ui,-apple-system,sans-serif!important;text-align:left!important;
        cursor:pointer!important;box-shadow:none!important;
      }
      .hesed-profile-colors-action:active{background:rgba(255,255,255,.12)!important}
      .hesed-profile-colors-icon{font-size:17px!important;color:#d7c5ff!important;line-height:1!important}
      .hesed-profile-colors-chevron{margin-left:auto!important;color:rgba(255,255,255,.58)!important;font-size:22px!important;line-height:14px!important}
      .color-theme-flyout{
        min-width:248px!important;
        padding:12px!important;
        border-radius:18px!important;
        border:1px solid var(--theme-border,var(--bordure))!important;
        background:color-mix(in srgb,var(--papier) 96%,var(--theme-primary,#8B5CF6) 4%)!important;
        box-shadow:0 18px 46px rgba(0,0,0,.28),0 0 0 1px color-mix(in srgb,var(--theme-primary,#8B5CF6) 7%,transparent)!important;
      }
      .color-theme-flyout-head{
        display:flex!important;
        align-items:center!important;
        justify-content:space-between!important;
        gap:12px!important;
        padding:2px 2px 10px!important;
        margin-bottom:2px!important;
        border-bottom:1px solid color-mix(in srgb,var(--bordure) 75%,transparent)!important;
      }
      .color-theme-flyout-head span{font-size:.68rem!important;font-weight:800!important;letter-spacing:.08em!important;text-transform:uppercase!important;color:var(--gris)!important;}
      .color-theme-flyout-head strong{font-size:.68rem!important;font-weight:800!important;color:var(--theme-primary,#8B5CF6)!important;}
      .color-theme-flyout-scroll{
        display:grid!important;
        grid-template-columns:repeat(6,minmax(0,1fr))!important;
        gap:8px!important;
        max-height:250px!important;
        overflow-y:auto!important;
        padding:8px 2px 3px!important;
      }
      .theme-color-swatch{
        appearance:none!important;
        width:28px!important;
        height:28px!important;
        min-width:28px!important;
        min-height:28px!important;
        justify-self:center!important;
        border-radius:7px!important;
        border:2px solid color-mix(in srgb,#fff 18%,transparent)!important;
        box-shadow:0 3px 8px rgba(0,0,0,.18),inset 0 0 0 1px rgba(255,255,255,.10)!important;
        transform:none!important;
        cursor:pointer!important;
        position:relative!important;
        transition:transform .14s ease,border-color .14s ease,box-shadow .14s ease!important;
      }
      .theme-color-swatch:hover{transform:translateY(-2px) scale(1.04)!important;border-color:rgba(255,255,255,.78)!important;box-shadow:0 6px 13px rgba(0,0,0,.24),inset 0 0 0 1px rgba(255,255,255,.16)!important;}
      .theme-color-swatch:focus-visible{outline:2px solid var(--theme-primary,#8B5CF6)!important;outline-offset:3px!important;}
      .theme-color-swatch[aria-pressed="true"]{border-color:#fff!important;box-shadow:0 0 0 2px var(--theme-primary,#8B5CF6),0 5px 13px rgba(0,0,0,.24)!important;}
      .theme-color-swatch[aria-pressed="true"]::after{content:'✓';position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-size:.72rem;font-weight:900;text-shadow:0 1px 3px rgba(0,0,0,.5);}
      @media(max-width:430px){
        .color-theme-flyout{min-width:220px!important;padding:10px!important;}
        .color-theme-flyout-scroll{grid-template-columns:repeat(5,minmax(0,1fr))!important;gap:4px!important;}
        .theme-color-swatch{width:27px!important;height:27px!important;min-width:27px!important;min-height:27px!important;}
      }
    `;
    document.head.appendChild(style);
  }

  // Correctifs de cohérence (palette lisible, mots du hero, rapidité, nouvelles nuances).
  function injectThemeFixes(){
    if(document.getElementById('aurore-color-theme-fixes')) return;
    const style=document.createElement('style');
    style.id='aurore-color-theme-fixes';
    let css='';

    // 1) Nouvelles nuances : variables de thème + pastille dégradée comme les autres couleurs simples.
    Object.keys(NOUVELLES).forEach(k=>{
      const c=NOUVELLES[k];
      css+='html[data-color-theme="'+k+'"]{--theme-primary:'+c[0]+';--theme-secondary:'+c[1]+';--theme-strong:'+c[2]+';}\n';
      css+='.theme-color-swatch[data-color-choice="'+k+'"]{background:linear-gradient(135deg,'+c[2]+','+c[1]+')!important;}\n';
    });

    // 2) Thèmes neutres : les pastilles restent noir, blanc et gris,
    // tandis que les accents sont volontairement contrastés pour préserver la lecture.
    css+='html[data-color-theme="noir-pur"]{--theme-primary:#B99AEF;--theme-secondary:#D9C8FF;--theme-strong:#A985E8;}\n';
    css+='html[data-color-theme="blanc-pur"],html[data-color-theme="gris-pur"]{--theme-primary:#5B21B6;--theme-secondary:#7C3AED;--theme-strong:#4C1D95;}\n';
    css+='html[data-color-theme="noir-pur"][data-theme="dark"]{--fond:#000;--papier:#080808;--encre:#FFF;--gris:#C7C7C7;--bordure:#303030;}\n';
    css+='html[data-color-theme="blanc-pur"][data-theme="dark"]{--fond:#FFF;--papier:#FFF;--encre:#111;--gris:#4A4A4A;--bordure:#D8D8D8;}\n';
    css+='html[data-color-theme="gris-pur"][data-theme="dark"]{--fond:#E5E5E5;--papier:#F5F5F5;--encre:#111;--gris:#444;--bordure:#BDBDBD;}\n';
    css+='html[data-color-theme="noir-pur"][data-theme="light"]{--fond:#000;--papier:#080808;--encre:#FFF;--gris:#C7C7C7;--bordure:#303030;}\n';
    css+='html[data-color-theme="blanc-pur"][data-theme="light"]{--fond:#FFF;--papier:#FFF;--encre:#111;--gris:#4A4A4A;--bordure:#D8D8D8;}\n';
    css+='html[data-color-theme="gris-pur"][data-theme="light"]{--fond:#E5E5E5;--papier:#F5F5F5;--encre:#111;--gris:#444;--bordure:#BDBDBD;}\n';

    // Les thèmes neutres doivent neutraliser TOUTES les couches du design,
    // pas seulement les cinq variables historiques fond/papier/texte.
    // Sinon les panneaux Auraster, les halos du hero et les surfaces décoratives
    // conservent leur teinte violette malgré le choix Noir ou Blanc.
    ['dark','light'].forEach(mode=>{
      css+='html[data-color-theme="noir-pur"][data-theme="'+mode+'"]{--fond:#000000;--papier:#080808;--encre:#FFFFFF;--gris:#C7C7C7;--bordure:#303030;--auraster-bg:#000000;--auraster-panel:#080808;--auraster-panel-2:#101010;--auraster-white:#FFFFFF;}\n';
      css+='html[data-color-theme="blanc-pur"][data-theme="'+mode+'"]{--fond:#FFFFFF;--papier:#FFFFFF;--encre:#111111;--gris:#4A4A4A;--bordure:#D8D8D8;--auraster-bg:#FFFFFF;--auraster-panel:#FFFFFF;--auraster-panel-2:#F5F5F5;--auraster-white:#111111;}\n';
      css+='html[data-color-theme="gris-pur"][data-theme="'+mode+'"]{--fond:#E5E5E5;--papier:#F5F5F5;--encre:#111111;--gris:#444444;--bordure:#BDBDBD;--auraster-bg:#E5E5E5;--auraster-panel:#F5F5F5;--auraster-panel-2:#EEEEEE;--auraster-white:#111111;}\n';
    });
    css+='html[data-color-theme="noir-pur"] body,html[data-color-theme="noir-pur"] #screen-home{background-color:#000!important;color:#fff;}\n';
    css+='html[data-color-theme="blanc-pur"] body,html[data-color-theme="blanc-pur"] #screen-home{background-color:#fff!important;color:#111;}\n';
    css+='html[data-color-theme="gris-pur"] body,html[data-color-theme="gris-pur"] #screen-home{background-color:#e5e5e5!important;color:#111;}\n';
    css+='html[data-color-theme="noir-pur"] .hero-glow,html[data-color-theme="blanc-pur"] .hero-glow,html[data-color-theme="gris-pur"] .hero-glow{display:none!important;}\n';

    // 2) Palettes mixtes restantes : pastille à UNE couleur (la dominante réellement appliquée).
    //    L'anneau gris garde visibles les teintes très sombres ou très claires.
    const MIXTES={'noir-pur':'#000000','blanc-pur':'#FFFFFF','gris-pur':'#808080','petrole-cuivre':'#104C64','prune-rouge':'#341A2C','rose-sable':'#EFC1B5','sarcelle-creme':'#0D6B70'};
    Object.keys(MIXTES).forEach(k=>{
      css+='.theme-color-swatch[data-color-choice="'+k+'"],.profile-theme-option[data-color-choice="'+k+'"] .profile-theme-swatch{background:'+MIXTES[k]+'!important;}\n';
      css+='.theme-color-swatch[data-color-choice="'+k+'"]:not([aria-pressed="true"]){box-shadow:0 0 0 1px rgba(150,150,160,.6),0 3px 8px rgba(0,0,0,.18)!important;}\n';
    });

    // 3) Lisibilité en mode sombre : Pétrole et Prune étaient presque invisibles sur fond
    //    sombre (liens, bordures, accents). Teintes éclaircies en mode sombre uniquement.
    css+='html[data-color-theme="petrole-cuivre"][data-theme="dark"]{--theme-primary:#3A9BC1;--theme-strong:#1B6E92;}\n';
    css+='html[data-color-theme="prune-rouge"][data-theme="dark"]{--theme-primary:#B5456F;--theme-secondary:#E4586A;--theme-strong:#8E2F57;}\n';

    // 4) Mots du hero : le mot d'accent et l'étiquette suivent la couleur choisie
    //    (avant : violet fixe en mode clair, crème pour les palettes à fond clair).
    css+='html[data-color-theme]{--hero-word-light:var(--theme-strong);--hero-word-dark:color-mix(in srgb,var(--theme-secondary) 86%,#fff);}\n';
    const MOTS={ // [mode clair, mode sombre]
      'petrole-cuivre':['#104C64','#D59D80'],
      'prune-rouge':['#7A2F63','#E4586A'],
      'rose-sable':['#B5705C','#EFC1B5'],
      'sarcelle-creme':['#0D6B70','#3FB8BE']
    };
    Object.keys(MOTS).forEach(k=>{
      css+='html[data-color-theme="'+k+'"]{--hero-word-light:'+MOTS[k][0]+';--hero-word-dark:'+MOTS[k][1]+';}\n';
    });
    const H='#screen-home .hero.aurore-hero-morph';
    css+='html[data-color-theme][data-theme="light"] '+H+' h1 .accentword,html[data-color-theme][data-theme="light"] .hero .accentword{color:var(--hero-word-light)!important;-webkit-text-fill-color:var(--hero-word-light)!important;background:none!important;}\n';
    css+='html[data-color-theme][data-theme="dark"] '+H+' h1 .accentword,html[data-color-theme][data-theme="dark"] .hero .accentword{color:var(--hero-word-dark)!important;-webkit-text-fill-color:var(--hero-word-dark)!important;background:none!important;}\n';
    css+='html[data-color-theme][data-theme="light"] '+H+' .eyebrow{color:var(--hero-word-light)!important;}\n';
    css+='html[data-color-theme][data-theme="dark"] '+H+' .eyebrow{color:var(--hero-word-dark)!important;}\n';


    // 6) Audit final accessibilité / présentation des thèmes monochromes.
    // Le logo Hesed (image de marque) et les cartes "Explorer par niveau"
    // ne sont pas recolorés par ces règles.
    css+=`
      html[data-color-theme="blanc-pur"]{
        --fond:#FFFFFF!important;--papier:#FFFFFF!important;--encre:#171717!important;
        --gris:#555555!important;--bordure:#D8D8D8!important;
        --theme-primary:#222222!important;--theme-secondary:#555555!important;--theme-strong:#111111!important;
        --theme-soft:rgba(0,0,0,.055)!important;--theme-softer:rgba(0,0,0,.03)!important;
        --theme-border:#D8D8D8!important;--theme-shadow:rgba(0,0,0,.08)!important;--theme-on-accent:#FFFFFF!important;
        --text-color:#171717!important;--muted-text-color:#555555!important;
        --surface:#FFFFFF!important;--surface-color:#FFFFFF!important;--surface-alt:#F3F3F3!important;
      }
      html[data-color-theme="noir-pur"]{
        --fond:#000000!important;--papier:#151515!important;--encre:#F5F5F5!important;
        --gris:#BDBDBD!important;--bordure:#3A3A3A!important;
        --theme-primary:#E8E8E8!important;--theme-secondary:#C5C5C5!important;--theme-strong:#FFFFFF!important;
        --theme-soft:rgba(255,255,255,.075)!important;--theme-softer:rgba(255,255,255,.04)!important;
        --theme-border:#3A3A3A!important;--theme-shadow:rgba(0,0,0,.32)!important;--theme-on-accent:#111111!important;
        --text-color:#F5F5F5!important;--muted-text-color:#BDBDBD!important;
        --surface:#151515!important;--surface-color:#151515!important;--surface-alt:#202020!important;
      }

      /* Le fichier logo reste inchangé : seule sa surface de support retrouve
         son dégradé violet/bleu d'origine, indépendamment des thèmes neutres. */
      html[data-color-theme="blanc-pur"] body>header #brandLogo,
      html[data-color-theme="noir-pur"] body>header #brandLogo,
      html[data-color-theme="blanc-pur"] .brand-logo,
      html[data-color-theme="noir-pur"] .brand-logo{
        background:linear-gradient(135deg,#8B5CF6 0%,#C084FC 48%,#8B5CF6 76%,#6D28D9 100%)!important;
      }

      /* Contraste global des textes éditoriaux et des métadonnées. */
      html[data-color-theme="blanc-pur"] body{background:#FFFFFF!important;color:#171717!important;}
      html[data-color-theme="noir-pur"] body{background:#000000!important;color:#F5F5F5!important;}
      html[data-color-theme="blanc-pur"] :is(.section-title,.home-hierarchy-note,.home-video-desc,.ad-title,.ad-description,.ad-slot-title,.ad-slot-desc){color:#171717!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] :is(.section-title,.home-hierarchy-note,.home-video-desc,.ad-title,.ad-description,.ad-slot-title,.ad-slot-desc){color:#F0F0F0!important;opacity:1!important;}
      html[data-color-theme="blanc-pur"] :is(.muted,.subtitle,.description,.meta,.helper-text,.home-recents-kicker,.aurora-personal-end-kicker){color:#555555!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] :is(.muted,.subtitle,.description,.meta,.helper-text,.home-recents-kicker,.aurora-personal-end-kicker){color:#BDBDBD!important;opacity:1!important;}
      html[data-color-theme="blanc-pur"] .breadcrumb :is(button,.current){color:#242424!important;}
      html[data-color-theme="noir-pur"] .breadcrumb :is(button,.current){color:#E8E8E8!important;}

      /* Hero d'accueil : un vrai panneau éditorial, plus de grande forme qui
         traverse l'écran. Le contenu et la recherche gardent une hiérarchie claire. */
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph{
        display:flex!important;align-items:center!important;justify-content:center!important;
        box-sizing:border-box!important;width:100%!important;height:auto!important;
        min-height:270px!important;padding:34px clamp(18px,4vw,42px)!important;
        margin:14px 0 20px!important;border-radius:28px!important;overflow:hidden!important;
        isolation:isolate!important;clip-path:none!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph{
        background:#F7F7F7!important;background-image:none!important;
        border:1px solid #E1E1E1!important;box-shadow:0 12px 32px rgba(0,0,0,.055)!important;
      }
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph{
        background:#101010!important;background-image:none!important;
        border:1px solid #303030!important;box-shadow:0 14px 34px rgba(0,0,0,.24)!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph::before{
        content:""!important;position:absolute!important;inset:0!important;z-index:0!important;
        clip-path:none!important;border-radius:inherit!important;opacity:1!important;
        background:radial-gradient(circle at 92% 8%,rgba(0,0,0,.035),transparent 34%),linear-gradient(135deg,#FFFFFF,#F2F2F2)!important;
        transition:none!important;will-change:auto!important;
      }
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph::before{
        content:""!important;position:absolute!important;inset:0!important;z-index:0!important;
        clip-path:none!important;border-radius:inherit!important;opacity:1!important;
        background:radial-gradient(circle at 92% 8%,rgba(255,255,255,.045),transparent 34%),linear-gradient(135deg,#171717,#101010)!important;
        transition:none!important;will-change:auto!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph::after,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph::after,
      html[data-color-theme="blanc-pur"] #screen-home .hero .hero-motif,
      html[data-color-theme="noir-pur"] #screen-home .hero .hero-motif,
      html[data-color-theme="blanc-pur"] #screen-home .hero .hero-glow,
      html[data-color-theme="noir-pur"] #screen-home .hero .hero-glow,
      html[data-color-theme="blanc-pur"] #screen-home .hero .hero-split-blob,
      html[data-color-theme="noir-pur"] #screen-home .hero .hero-split-blob{
        display:none!important;opacity:0!important;filter:none!important;box-shadow:none!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .hero-inner,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .hero-inner{
        position:relative!important;z-index:2!important;display:flex!important;flex-direction:column!important;
        align-items:stretch!important;justify-content:center!important;width:100%!important;
        max-width:820px!important;margin:0 auto!important;padding:0!important;text-align:left!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .eyebrow{
        display:inline-flex!important;align-self:flex-start!important;width:max-content!important;
        margin:0 0 15px!important;padding:7px 11px!important;border:1px solid #D8D8D8!important;
        border-radius:999px!important;background:#FFFFFF!important;color:#333333!important;
        font-size:.68rem!important;font-weight:800!important;letter-spacing:.12em!important;
      }
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .eyebrow{
        display:inline-flex!important;align-self:flex-start!important;width:max-content!important;
        margin:0 0 15px!important;padding:7px 11px!important;border:1px solid #444444!important;
        border-radius:999px!important;background:#1D1D1D!important;color:#E8E8E8!important;
        font-size:.68rem!important;font-weight:800!important;letter-spacing:.12em!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .hero-inner *,
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph h1,
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph p{
        color:#171717!important;-webkit-text-fill-color:#171717!important;
      }
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .hero-inner *,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph h1,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph p{
        color:#F5F5F5!important;-webkit-text-fill-color:#F5F5F5!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search,
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input{
        background:#FFFFFF!important;color:#171717!important;-webkit-text-fill-color:#171717!important;
        border-color:#D1D1D1!important;
      }
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search,
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input{
        background:#171717!important;color:#F5F5F5!important;-webkit-text-fill-color:#F5F5F5!important;
        border-color:#454545!important;
      }
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input::placeholder{color:#666666!important;-webkit-text-fill-color:#666666!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input::placeholder{color:#BDBDBD!important;-webkit-text-fill-color:#BDBDBD!important;opacity:1!important;}
      html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .home-search-icon{color:#333333!important;}
      html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .home-search-icon{color:#E5E5E5!important;}

      /* Actions primaires : texte, icônes et fond ont toujours des contrastes opposés.
         Ne pas appliquer le fond aux descendants : cela masquait les pictogrammes. */
      html[data-color-theme="blanc-pur"] :is(#btnDeposer,.deposer-btn,#homeSearchSubmit,.home-search-submit,.btn-primary,.btn-deposer,.admin-btn.primary,.form-submit,.access-btn,.go,.aurora-personal-end-btn,.ad-action-interested,.ad-slot-cta){
        background:#171717!important;background-image:none!important;border-color:#171717!important;
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;opacity:1!important;text-shadow:none!important;
      }
      html[data-color-theme="noir-pur"] :is(#btnDeposer,.deposer-btn,#homeSearchSubmit,.home-search-submit,.btn-primary,.btn-deposer,.admin-btn.primary,.form-submit,.access-btn,.go,.aurora-personal-end-btn,.ad-action-interested,.ad-slot-cta){
        background:#F2F2F2!important;background-image:none!important;border-color:#F2F2F2!important;
        color:#111111!important;-webkit-text-fill-color:#111111!important;opacity:1!important;text-shadow:none!important;
      }
      html[data-color-theme="blanc-pur"] :is(#btnDeposer,.deposer-btn,#homeSearchSubmit,.home-search-submit,.btn-primary,.btn-deposer,.admin-btn.primary,.form-submit,.access-btn,.go,.aurora-personal-end-btn,.ad-action-interested,.ad-slot-cta) :is(span,strong,b,i,svg){
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;opacity:1!important;
      }
      html[data-color-theme="noir-pur"] :is(#btnDeposer,.deposer-btn,#homeSearchSubmit,.home-search-submit,.btn-primary,.btn-deposer,.admin-btn.primary,.form-submit,.access-btn,.go,.aurora-personal-end-btn,.ad-action-interested,.ad-slot-cta) :is(span,strong,b,i,svg){
        color:#111111!important;-webkit-text-fill-color:#111111!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] #btnDeposer #uploadIconHost,
      html[data-color-theme="noir-pur"] #btnDeposer #uploadIconHost{
        display:inline-flex!important;align-items:center!important;justify-content:center!important;
        background:transparent!important;border:0!important;color:inherit!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] #btnDeposer #uploadIconHost svg,
      html[data-color-theme="blanc-pur"] #btnDeposer #uploadIconHost svg *,
      html[data-color-theme="noir-pur"] #btnDeposer #uploadIconHost svg,
      html[data-color-theme="noir-pur"] #btnDeposer #uploadIconHost svg *{
        color:inherit!important;stroke:currentColor!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] :is(.ad-action-ignore,.ad-action-mask,.ad-action-hide,.aurora-personal-end-btn-secondary){
        background:#F3F3F3!important;border-color:#D8D8D8!important;color:#222222!important;-webkit-text-fill-color:#222222!important;
      }
      html[data-color-theme="noir-pur"] :is(.ad-action-ignore,.ad-action-mask,.ad-action-hide,.aurora-personal-end-btn-secondary){
        background:#171717!important;border-color:#444444!important;color:#F0F0F0!important;-webkit-text-fill-color:#F0F0F0!important;
      }
      html[data-color-theme="blanc-pur"] .ad-slot-user-actions>button:not(.ad-action-interested),
      html[data-color-theme="blanc-pur"] .ad-slot-user-actions>button:not(.ad-action-interested) *{color:#222222!important;-webkit-text-fill-color:#222222!important;}
      html[data-color-theme="noir-pur"] .ad-slot-user-actions>button:not(.ad-action-interested),
      html[data-color-theme="noir-pur"] .ad-slot-user-actions>button:not(.ad-action-interested) *{color:#EAEAEA!important;-webkit-text-fill-color:#EAEAEA!important;}

      /* Bouton de l'espace personnel en fin d'accueil : le libellé ne disparaît plus
         quand le fond est inversé par le thème. */
      html[data-color-theme="blanc-pur"] .aurora-personal-end-inner{
        background:#FFFFFF!important;background-image:none!important;color:#171717!important;border-color:#D8D8D8!important;
        box-shadow:0 12px 28px rgba(0,0,0,.06)!important;
      }
      html[data-color-theme="blanc-pur"] .aurora-personal-end-inner :is(h2,p,.aurora-personal-end-kicker){color:#171717!important;-webkit-text-fill-color:#171717!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] .aurora-personal-end-inner{
        background:#151515!important;background-image:none!important;color:#F5F5F5!important;border-color:#3A3A3A!important;
        box-shadow:0 12px 28px rgba(0,0,0,.25)!important;
      }
      html[data-color-theme="noir-pur"] .aurora-personal-end-inner :is(h2,p,.aurora-personal-end-kicker){color:#F0F0F0!important;-webkit-text-fill-color:#F0F0F0!important;opacity:1!important;}


      html[data-color-theme="blanc-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"]{
        background:#171717!important;color:#FFFFFF!important;border-color:#171717!important;
      }
      html[data-color-theme="noir-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"]{
        background:#F2F2F2!important;color:#111111!important;border-color:#F2F2F2!important;
      }
      html[data-color-theme="blanc-pur"] #themeSwitch .theme-switch-btn svg{color:#222222!important;stroke:currentColor!important;}
      html[data-color-theme="noir-pur"] #themeSwitch .theme-switch-btn svg{color:#EAEAEA!important;stroke:currentColor!important;}
      html[data-color-theme="blanc-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"] svg{color:#FFFFFF!important;}
      html[data-color-theme="noir-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"] svg{color:#111111!important;}

      /* Le sélecteur indique clairement son verrouillage. */
      html[data-color-theme="blanc-pur"] #themeSwitch .theme-switch-btn:disabled,
      html[data-color-theme="noir-pur"] #themeSwitch .theme-switch-btn:disabled{
        opacity:.28!important;filter:grayscale(1)!important;cursor:not-allowed!important;
        box-shadow:none!important;
      }
      html[data-color-theme="blanc-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"],
      html[data-color-theme="noir-pur"] #themeSwitch .theme-switch-btn[aria-pressed="true"]{
        opacity:1!important;filter:none!important;
      }

      /* Champs, icônes et bordures des contrôles dans les deux modes. */
      html[data-color-theme="blanc-pur"] :is(input,select,textarea,.search-box,.user-chip){
        background:#FFFFFF!important;color:#171717!important;border-color:#D0D0D0!important;
      }
      html[data-color-theme="noir-pur"] :is(input,select,textarea,.search-box,.user-chip){
        background:#171717!important;color:#F5F5F5!important;border-color:#444444!important;
      }
      html[data-color-theme="blanc-pur"] :is(input,textarea)::placeholder{color:#666666!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] :is(input,textarea)::placeholder{color:#BDBDBD!important;opacity:1!important;}
      html[data-color-theme="blanc-pur"] .user-chip :is(span,button){color:#222222!important;-webkit-text-fill-color:#222222!important;}
      html[data-color-theme="noir-pur"] .user-chip :is(span,button){color:#EEEEEE!important;-webkit-text-fill-color:#EEEEEE!important;}


      /* En-tête et pied de page : aucune teinte mauve résiduelle dans les thèmes neutres. */
      html[data-color-theme="blanc-pur"] body>header{
        background:#FFFFFF!important;background-image:none!important;color:#171717!important;border-color:#E0E0E0!important;
      }
      html[data-color-theme="blanc-pur"] body>header :is(.site-name,.site-tag,.user-chip,.user-chip-info,.user-chip-logout){
        color:#222222!important;-webkit-text-fill-color:#222222!important;
      }
      html[data-color-theme="noir-pur"] body>header{
        background:#080808!important;background-image:none!important;color:#F5F5F5!important;border-color:#303030!important;
      }
      html[data-color-theme="noir-pur"] body>header :is(.site-name,.site-tag,.user-chip,.user-chip-info,.user-chip-logout){
        color:#EEEEEE!important;-webkit-text-fill-color:#EEEEEE!important;
      }
      html[data-color-theme="blanc-pur"] footer{
        background:#FFFFFF!important;background-image:none!important;color:#444444!important;border-top:1px solid #DEDEDE!important;
      }
      html[data-color-theme="blanc-pur"] footer :is(p,span,small,a,strong){color:#444444!important;-webkit-text-fill-color:#444444!important;}
      html[data-color-theme="noir-pur"] footer{
        background:#101010!important;background-image:none!important;color:#D8D8D8!important;border-top:1px solid #333333!important;
      }
      html[data-color-theme="noir-pur"] footer :is(p,span,small,a,strong){color:#D8D8D8!important;-webkit-text-fill-color:#D8D8D8!important;}

      /* Le contenu de la publicité garde le contraste même si l'image est claire. */
      html[data-color-theme="blanc-pur"] .ad-slot-card .ad-content :is(.ad-title,.ad-description),
      html[data-color-theme="blanc-pur"] .ad-slot-card .ad-slot-user-actions{color:#202020!important;}
      html[data-color-theme="noir-pur"] .ad-slot-card .ad-content :is(.ad-title,.ad-description),
      html[data-color-theme="noir-pur"] .ad-slot-card .ad-slot-user-actions{color:#EEEEEE!important;}
      html[data-color-theme="blanc-pur"] .ad-slot-card .ad-slot-user-actions .ad-action-interested{
        background:#171717!important;color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;
      }
      html[data-color-theme="noir-pur"] .ad-slot-card .ad-slot-user-actions .ad-action-interested{
        background:#F2F2F2!important;color:#111111!important;-webkit-text-fill-color:#111111!important;
      }


      /* Contraste des formulaires et boutons de contribution sur toutes les pages.
         Les états désactivés restent lisibles : désactivé ne signifie pas invisible. */
      html[data-color-theme="blanc-pur"] :is(button,input[type="submit"],input[type="button"],[role="button"]):disabled,
      html[data-color-theme="blanc-pur"] :is(button,input[type="submit"],input[type="button"],[role="button"])[aria-disabled="true"]{
        background:#E8E8E8!important;background-image:none!important;border-color:#C8C8C8!important;
        color:#4A4A4A!important;-webkit-text-fill-color:#4A4A4A!important;opacity:1!important;
        text-shadow:none!important;filter:none!important;box-shadow:none!important;
      }
      html[data-color-theme="noir-pur"] :is(button,input[type="submit"],input[type="button"],[role="button"]):disabled,
      html[data-color-theme="noir-pur"] :is(button,input[type="submit"],input[type="button"],[role="button"])[aria-disabled="true"]{
        background:#292929!important;background-image:none!important;border-color:#555555!important;
        color:#E5E5E5!important;-webkit-text-fill-color:#E5E5E5!important;opacity:1!important;
        text-shadow:none!important;filter:none!important;box-shadow:none!important;
      }
      html[data-color-theme="blanc-pur"] :is(form button[type="submit"],form input[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]):not(:disabled):not([aria-disabled="true"]){
        background:#171717!important;background-image:none!important;border-color:#171717!important;
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;opacity:1!important;text-shadow:none!important;
      }
      html[data-color-theme="noir-pur"] :is(form button[type="submit"],form input[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]):not(:disabled):not([aria-disabled="true"]){
        background:#F2F2F2!important;background-image:none!important;border-color:#F2F2F2!important;
        color:#111111!important;-webkit-text-fill-color:#111111!important;opacity:1!important;text-shadow:none!important;
      }
      html[data-color-theme="blanc-pur"] :is(form button[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]) :is(span,strong,b,svg,i),
      html[data-color-theme="blanc-pur"] :is(form button[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]) svg *{
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;stroke:currentColor!important;opacity:1!important;
      }
      html[data-color-theme="noir-pur"] :is(form button[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]) :is(span,strong,b,svg,i),
      html[data-color-theme="noir-pur"] :is(form button[type="submit"],button[class*="submit"],button[class*="primary"],button[class*="depot"],button[class*="upload"]) svg *{
        color:#111111!important;-webkit-text-fill-color:#111111!important;stroke:currentColor!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] :is(label,.form-label,.field-label,.helper-text,.form-hint,.form-description){color:#444444!important;-webkit-text-fill-color:#444444!important;opacity:1!important;}
      html[data-color-theme="noir-pur"] :is(label,.form-label,.field-label,.helper-text,.form-hint,.form-description){color:#D0D0D0!important;-webkit-text-fill-color:#D0D0D0!important;opacity:1!important;}


      /* AUDIT NEUTRE COMPLET : Noir = #000 partout, Blanc = #fff partout.
         Les séparations viennent des bordures, jamais de surfaces grisâtres. */
      html[data-color-theme="noir-pur"]{
        --fond:#000000!important;--papier:#000000!important;--encre:#FFFFFF!important;
        --gris:#C8C8C8!important;--bordure:#3A3A3A!important;
        --auraster-bg:#000000!important;--auraster-panel:#000000!important;--auraster-panel-2:#000000!important;
        --auraster-white:#FFFFFF!important;--surface:#000000!important;--surface-color:#000000!important;
        --surface-alt:#000000!important;--text-color:#FFFFFF!important;--muted-text-color:#C8C8C8!important;
      }
      html[data-color-theme="blanc-pur"]{
        --fond:#FFFFFF!important;--papier:#FFFFFF!important;--encre:#111111!important;
        --gris:#555555!important;--bordure:#D8D8D8!important;
        --auraster-bg:#FFFFFF!important;--auraster-panel:#FFFFFF!important;--auraster-panel-2:#FFFFFF!important;
        --auraster-white:#111111!important;--surface:#FFFFFF!important;--surface-color:#FFFFFF!important;
        --surface-alt:#FFFFFF!important;--text-color:#111111!important;--muted-text-color:#555555!important;
      }
      html[data-color-theme="noir-pur"] body,
      html[data-color-theme="noir-pur"] #screen-home,
      html[data-color-theme="noir-pur"] main,
      html[data-color-theme="noir-pur"] .page,
      html[data-color-theme="noir-pur"] .page-content,
      html[data-color-theme="noir-pur"] .section,
      html[data-color-theme="noir-pur"] .card,
      html[data-color-theme="noir-pur"] .panel,
      html[data-color-theme="noir-pur"] .modal,
      html[data-color-theme="noir-pur"] .dialog,
      html[data-color-theme="noir-pur"] .form-card,
      html[data-color-theme="noir-pur"] .content-card,
      html[data-color-theme="noir-pur"] .profile-card,
      html[data-color-theme="noir-pur"] .hc-dialog,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-hero,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-content,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-payment-card,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-support-card,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-benefit{
        background:#000000!important;background-image:none!important;color:#FFFFFF!important;
      }
      html[data-color-theme="blanc-pur"] body,
      html[data-color-theme="blanc-pur"] #screen-home,
      html[data-color-theme="blanc-pur"] main,
      html[data-color-theme="blanc-pur"] .page,
      html[data-color-theme="blanc-pur"] .page-content,
      html[data-color-theme="blanc-pur"] .section,
      html[data-color-theme="blanc-pur"] .card,
      html[data-color-theme="blanc-pur"] .panel,
      html[data-color-theme="blanc-pur"] .modal,
      html[data-color-theme="blanc-pur"] .dialog,
      html[data-color-theme="blanc-pur"] .form-card,
      html[data-color-theme="blanc-pur"] .content-card,
      html[data-color-theme="blanc-pur"] .profile-card,
      html[data-color-theme="blanc-pur"] .hc-dialog,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-hero,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-content,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-payment-card,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-support-card,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-benefit{
        background:#FFFFFF!important;background-image:none!important;color:#111111!important;
      }
      html[data-color-theme="noir-pur"] :is(h1,h2,h3,h4,h5,h6,p,span,strong,b,label,small,li,dt,dd,legend,summary,th,td,.hc-modal-lead,.hc-modal-detail,.hc-modal-price small,.hc-payment-foot,.hc-message,.hc-description,.hc-muted){
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;
      }
      html[data-color-theme="noir-pur"] :is(.muted,.subtitle,.description,.meta,.helper-text,.form-hint,.form-description,.hc-muted,.hc-modal-lead,.hc-modal-detail,.hc-payment-card p,.hc-payment-foot,.hc-modal-benefit strong,.hc-support-card p,.hc-description){
        color:#C8C8C8!important;-webkit-text-fill-color:#C8C8C8!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] :is(h1,h2,h3,h4,h5,h6,p,span,strong,b,label,small,li,dt,dd,legend,summary,th,td,.hc-modal-lead,.hc-modal-detail,.hc-modal-price small,.hc-payment-foot,.hc-message,.hc-description,.hc-muted){
        color:#111111!important;-webkit-text-fill-color:#111111!important;
      }
      html[data-color-theme="blanc-pur"] :is(.muted,.subtitle,.description,.meta,.helper-text,.form-hint,.form-description,.hc-muted,.hc-modal-lead,.hc-modal-detail,.hc-payment-card p,.hc-payment-foot,.hc-modal-benefit strong,.hc-support-card p,.hc-description){
        color:#555555!important;-webkit-text-fill-color:#555555!important;opacity:1!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard :is(.hc-payment-cta,.hc-order-button,.hc-button.primary):disabled{
        background:#242424!important;background-image:none!important;border-color:#666666!important;
        color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;opacity:1!important;cursor:not-allowed!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard :is(.hc-payment-cta,.hc-order-button,.hc-button.primary):disabled{
        background:#E8E8E8!important;background-image:none!important;border-color:#BDBDBD!important;
        color:#333333!important;-webkit-text-fill-color:#333333!important;opacity:1!important;cursor:not-allowed!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard :is(.hc-button,.hc-payment-cta,.hc-order-button,.hc-dialog-close){
        border-color:#666666!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard :is(.hc-button,.hc-payment-cta,.hc-order-button,.hc-dialog-close){
        border-color:#BDBDBD!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-dialog-price,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-kicker,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-payment-state{color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;}
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-dialog-price,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-kicker,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-payment-state{color:#111111!important;-webkit-text-fill-color:#111111!important;}
      html[data-color-theme="noir-pur"] :is(input,textarea,select),
      html[data-color-theme="noir-pur"] input::placeholder,
      html[data-color-theme="noir-pur"] textarea::placeholder{
        background:#000000!important;color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;border-color:#555555!important;
      }
      html[data-color-theme="blanc-pur"] :is(input,textarea,select){
        background:#FFFFFF!important;color:#111111!important;-webkit-text-fill-color:#111111!important;border-color:#BDBDBD!important;
      }
      html[data-color-theme="blanc-pur"] :is(input,textarea)::placeholder{
        color:#666666!important;-webkit-text-fill-color:#666666!important;opacity:1!important;
      }
      html[data-color-theme="noir-pur"] :is(button,a,[role="button"]):not(:disabled):not([aria-disabled="true"]){text-shadow:none!important;}
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-button.primary,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-order-button:not(:disabled){
        background:#FFFFFF!important;color:#000000!important;-webkit-text-fill-color:#000000!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-button.primary,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-order-button:not(:disabled){
        background:#000000!important;color:#FFFFFF!important;-webkit-text-fill-color:#FFFFFF!important;
      }
      /* Mobile : hero plus court, sans grand volume vide sous la recherche. */
      @media(max-width:760px){
        html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph,
        html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph{
          min-height:235px!important;padding:25px 17px!important;margin:10px 0 16px!important;border-radius:22px!important;
        }
        html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search,
        html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search{
          margin-top:8px!important;min-height:54px!important;padding:5px!important;border-radius:16px!important;
        }
        html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input,
        html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .auraster-home-search input{
          padding-left:10px!important;font-size:.86rem!important;min-width:0!important;
        }
        html[data-color-theme="blanc-pur"] #screen-home .hero.aurore-hero-morph .home-search-icon,
        html[data-color-theme="noir-pur"] #screen-home .hero.aurore-hero-morph .home-search-icon{
          width:42px!important;flex:0 0 42px!important;
        }
      }
    `;
    // 5) Rapidité : aucune transition pendant le changement de couleur.
    css+='html.color-switching *,html.color-switching *::before,html.color-switching *::after{transition:none!important;}\n';
    style.textContent=css;
    document.head.appendChild(style);
  }

  function init(){
    injectColorPickerDesign();
    injectThemeFixes();
    synchroniserPastilles();
    const boutons=document.querySelectorAll('.profile-theme-option, .theme-color-swatch');
    boutons.forEach(btn=>btn.addEventListener('click',()=>appliquerCouleurSite(btn.dataset.colorChoice)));
    initFlyoutCouleur();
    // Depuis la page Profil, un raccourci fait remonter la page et ouvre
    // directement le panneau glissant du sélecteur de couleurs.
    document.getElementById('profileOuvrirCouleurs')?.addEventListener('click',()=>{
      window.scrollTo({top:0,behavior:'smooth'});
      setTimeout(ouvrirFlyoutCouleur, 320);
    });
    let choix='blanc-pur';
    try{
      const migrationKey='hesed:white-base-default-v1';
      if(localStorage.getItem(migrationKey)!=='1'){
        localStorage.setItem(COLOR_THEME_KEY,'blanc-pur');
        localStorage.setItem(migrationKey,'1');
      }
      choix=localStorage.getItem(COLOR_THEME_KEY)||'blanc-pur';
    }catch(e){}
    appliquerCouleurSite(choix);
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init);
  else init();
})();
