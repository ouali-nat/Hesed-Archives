/* Contrôle de zoom global du site (indépendant du zoom interne du lecteur
   PDF, qui garde son propre système sur #pdfViewerPages via PDF_ZOOM). Le
   choix de l'utilisateur est mémorisé dans localStorage et appliqué via la
   propriété CSS "zoom" sur <html> : c'est déjà le mécanisme utilisé ailleurs
   sur ce site (voir appliquerZoom() dans aurore-pdf-reader.js), donc un
   comportement cohérent, sans casser les éléments en position fixed. */
(function(){
  const CLE_STOCKAGE='aurore_site_zoom_v1';
  const MIN=40, MAX=160, PAS=2, DEFAUT=100;

  function lireZoomSauvegarde(){
    try{
      const v=parseInt(localStorage.getItem(CLE_STOCKAGE),10);
      if(Number.isFinite(v) && v>=MIN && v<=MAX) return v;
    }catch(e){}
    return DEFAUT;
  }
  function ecrireZoomSauvegarde(v){
    try{ localStorage.setItem(CLE_STOCKAGE,String(v)); }catch(e){}
  }

  let zoomActuel=lireZoomSauvegarde();
  let sauvegardeZoomTimer=0;
  let zoomFrame=0;
  // Le zoom natif sur <html> recalculait toute la page à chaque pression.
  // On transforme uniquement le contenu principal : le navigateur peut
  // composer le changement visuel sans remaquetter chaque carte du catalogue.
  function appliquerZoomVisuel(v){
    const contenu=document.querySelector('main.wrap');
    if(!contenu) return;
    const facteur=v/100;
    contenu.style.transformOrigin='top center';
    contenu.style.transform='scale('+facteur+')';
    // La largeur reste stable : le zoom est purement visuel et évite une
    // recomposition des colonnes et des cartes à chaque pression.
    // Le transform ne modifie pas la hauteur dans le flux : on compense pour
    // conserver une zone de défilement exacte, sans espace mort en bas.
    const hauteur=contenu.offsetHeight;
    contenu.style.marginBottom=((facteur-1)*hauteur)+'px';
    contenu.dataset.siteZoom=String(v);
  }
  function appliquerZoomSite(v){
    zoomActuel=Math.max(MIN,Math.min(MAX,v));
    if(zoomFrame) cancelAnimationFrame(zoomFrame);
    zoomFrame=requestAnimationFrame(()=>{
      zoomFrame=0;
      appliquerZoomVisuel(zoomActuel);
    });
    const niveau=document.getElementById('aurore-zoom-level');
    const curseur=document.getElementById('aurore-zoom-range');
    if(niveau) niveau.textContent=zoomActuel+'%';
    if(curseur) curseur.value=String(zoomActuel);
    // La sauvegarde n'est jamais sur le chemin critique de l'interaction.
    clearTimeout(sauvegardeZoomTimer);
    sauvegardeZoomTimer=setTimeout(()=>ecrireZoomSauvegarde(zoomActuel),180);
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',()=>appliquerZoomVisuel(zoomActuel),{once:true});
  }else{
    appliquerZoomVisuel(zoomActuel);
  }

  function afficherRappelZoom(){
    const CLE_RAPPEL="aurore_zoom_rappel_v1";
    try{ if(localStorage.getItem(CLE_RAPPEL)==="vu") return; localStorage.setItem(CLE_RAPPEL,"vu"); }catch(e){}
    const rappel=document.createElement("div");
    rappel.id="aurore-zoom-hint";
    rappel.className="aurore-zoom-hint";
    rappel.innerHTML="<strong>Affichage trop grand ?</strong><span>Réduisez le zoom avec − pour mieux adapter Hesed à votre écran.</span>";
    document.body.appendChild(rappel);
    setTimeout(function(){ rappel.classList.add("is-hidden"); setTimeout(function(){ rappel.remove(); },400); },7000);
  }

  function synchroniserPositionAurora(){
    const e=document.getElementById('screen-aurore-ia');
    const dansAurora=!!(e&&(e.classList.contains('active')||e.classList.contains('is-mini')));
    document.documentElement.classList.toggle('aurore-dans-ia',dansAurora);
  }

  function construireControleZoom(){
    if(document.getElementById('aurore-zoom-fab')) return;

    const fab=document.createElement('button');
    fab.type='button';
    fab.id='aurore-zoom-fab';
    fab.className='aurore-zoom-fab';
    fab.setAttribute('aria-label','Régler le zoom du site');
    fab.setAttribute('aria-expanded','false');
    fab.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg>';

    const panel=document.createElement('div');
    panel.id='aurore-zoom-panel';
    panel.className='aurore-zoom-panel';
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-label','Réglage du zoom');
    panel.innerHTML=
      '<p class="azp-title">Zoom du site</p>'+
      '<div class="azp-row">'+
        '<button type="button" class="azp-btn" id="aurore-zoom-out" aria-label="Rétrécir">−</button>'+
        '<span class="azp-level" id="aurore-zoom-level" aria-live="polite">'+zoomActuel+'%</span>'+
        '<button type="button" class="azp-btn" id="aurore-zoom-in" aria-label="Agrandir">+</button>'+
      '</div>'+
      '<input type="range" id="aurore-zoom-range" min="'+MIN+'" max="'+MAX+'" step="'+PAS+'" value="'+zoomActuel+'" aria-label="Niveau de zoom">'+
      '<button type="button" class="azp-reset" id="aurore-zoom-reset">Réinitialiser (100%)</button>';

    document.body.appendChild(fab);
    document.body.appendChild(panel);
    // Aucun panneau ni message de rappel ne doit s'ouvrir automatiquement.

    function ouvrirPanneau(){ panel.classList.add('is-open'); fab.setAttribute('aria-expanded','true'); }
    function fermerPanneau(){ panel.classList.remove('is-open'); fab.setAttribute('aria-expanded','false'); }

    fab.addEventListener('click',function(e){
      e.stopPropagation();
      panel.classList.contains('is-open') ? fermerPanneau() : ouvrirPanneau();
    });
    document.addEventListener('click',function(e){
      if(!panel.classList.contains('is-open')) return;
      if(panel.contains(e.target) || fab.contains(e.target)) return;
      fermerPanneau();
    });
    const zoomOutBtn=document.getElementById('aurore-zoom-out');
    const zoomInBtn=document.getElementById('aurore-zoom-in');

    // Un appui simple change le zoom d'un seul pas. Un appui prolongé
    // répète automatiquement les pas jusqu'au relâchement du bouton.
    function activerZoomProgressif(btn, direction){
      let timerDemarrage=null;
      let timerRepetition=null;
      let repetitionActive=false;
      let pointerActif=false;
      let pasCourtEffectue=false;

      function nettoyer(){
        if(timerDemarrage){ clearTimeout(timerDemarrage); timerDemarrage=null; }
        if(timerRepetition){ clearInterval(timerRepetition); timerRepetition=null; }
        repetitionActive=false;
        pointerActif=false;
        pasCourtEffectue=false;
        btn.classList.remove('is-pressing');
      }

      function commencer(){
        if(timerDemarrage || timerRepetition) return;
        btn.classList.add('is-pressing');

        // Appui maintenu : on attend juste assez longtemps pour distinguer
        // un clic d'un maintien, puis on enchaîne les pas automatiquement.
        timerDemarrage=setTimeout(function(){
          timerDemarrage=null;
          repetitionActive=true;
          appliquerZoomSite(zoomActuel + direction*PAS);
          timerRepetition=setInterval(function(){
            const prochain=zoomActuel + direction*PAS;
            if(prochain<=MIN || prochain>=MAX){
              appliquerZoomSite(prochain);
              nettoyer();
              return;
            }
            appliquerZoomSite(prochain);
          },45);
        },420);
      }

      btn.addEventListener('pointerdown',function(e){
        if(e.pointerType==='mouse' && e.button!==0) return;
        e.preventDefault();
        pointerActif=true;
        pasCourtEffectue=false;
        try{ btn.setPointerCapture(e.pointerId); }catch(_){}
        commencer();
      });

      btn.addEventListener('pointerup',function(e){
        if(!pointerActif) return;
        e.preventDefault();

        // Si le bouton est relâché avant le seuil, c'est un appui court :
        // un seul pas de 1 %. Aucun clic navigateur supplémentaire ne sera
        // nécessaire.
        if(!repetitionActive){
          if(timerDemarrage){ clearTimeout(timerDemarrage); timerDemarrage=null; }
          pasCourtEffectue=true;
          appliquerZoomSite(zoomActuel + direction*PAS);
        }

        nettoyer();
      });

      btn.addEventListener('pointercancel',function(e){
        if(pointerActif) e.preventDefault();
        nettoyer();
      });

      btn.addEventListener('lostpointercapture',function(){
        // Sur certains navigateurs mobiles, la capture peut être perdue
        // après pointerup. Le changement a déjà été effectué à ce stade.
        if(timerDemarrage) clearTimeout(timerDemarrage);
        if(timerRepetition) clearInterval(timerRepetition);
        timerDemarrage=null;
        timerRepetition=null;
        repetitionActive=false;
        pointerActif=false;
        btn.classList.remove('is-pressing');
      });

      btn.addEventListener('pointerleave',function(e){
        if(e.pointerType==='mouse' && pointerActif) nettoyer();
      });

      // Accessibilité clavier : chaque pression reste un seul pas.
      btn.addEventListener('keydown',function(e){
        if(e.key===' ' || e.key==='Enter'){
          e.preventDefault();
          if(e.repeat) return;
          appliquerZoomSite(zoomActuel + direction*PAS);
        }
      });

      // Le clic natif est volontairement ignoré : le zoom est piloté par
      // pointerdown/pointerup afin d'être fiable sur Android et ordinateur.
      btn.addEventListener('click',function(e){
        e.preventDefault();
        e.stopPropagation();
      });
    }
    activerZoomProgressif(zoomOutBtn,-1);
    activerZoomProgressif(zoomInBtn,1);
    document.getElementById('aurore-zoom-reset').addEventListener('click',function(){appliquerZoomSite(DEFAUT);});
    document.getElementById('aurore-zoom-range').addEventListener('input',function(e){appliquerZoomSite(parseInt(e.target.value,10)||DEFAUT);});
    document.addEventListener('keydown',function(e){ if(e.key==='Escape') fermerPanneau(); });
    let dernierEtat=null;
    (function surveillerAurora(){
      const e=document.getElementById('screen-aurore-ia');
      const etat=!!(e&&(e.classList.contains('active')||e.classList.contains('is-mini')));
      if(etat!==dernierEtat){
        dernierEtat=etat;
        synchroniserPositionAurora();
        if(!etat) fermerPanneau();
      }
      requestAnimationFrame(surveillerAurora);
    })();
    synchroniserPositionAurora();
  }

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',construireControleZoom);
  } else {
    construireControleZoom();
  }
})();

/* Chargement du module « Lecteur PDF+ » (js/aurore-pdf-reader-plus.js) : correctifs de zoom,
   d'ajustement automatique et de netteté du lecteur PDF + recherche, miniatures, plan, rotation.
   Chargé après la page pour que le lecteur soit déjà défini ; le module attend lui-même le lecteur. */
(function(){
  function chargerLecteurPlus(){
    if(document.getElementById('aurore-pdf-plus-js')) return;
    var s=document.createElement('script');
    s.id='aurore-pdf-plus-js';
    s.src='/js/aurore-pdf-reader-plus.js?v=20261229-readerplus-touch-v2';
    s.async=true;
    document.head.appendChild(s);
  }
  if(document.readyState==='complete') chargerLecteurPlus();
  else window.addEventListener('load',chargerLecteurPlus,{once:true});
})();
