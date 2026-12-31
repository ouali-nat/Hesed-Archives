/* Hesed — révélation progressive non bloquante.
   Chaque carte/élément s'anime lorsqu'il entre dans la zone visible.
   Aucun overlay global, aucune attente réseau, aucun verrouillage du scroll. */
(function(){
  'use strict';
  if(window.__hesedSiteProgressiveReady)return;
  window.__hesedSiteProgressiveReady=true;

  var selector=[
    'body>header.hesed-organic-site-header > *',
    'body>header.hesed-organic-site-header button',
    '#screen-home .hero-inner > *',
    '#screen-home .auraster-home-search > *',
    '#screen-home .hesed-library-switch > *',
    '#screen-home .home-annonce',
    '#screen-home .home-video-heading > *',
    '#screen-home .home-video-frame',
    '#screen-home .home-promise',
    '#screen-home .home-promo-card',
    '#screen-home .home-five-level',
    '#screen-home .home-secondary-choice',
    '#screen-home .livres-banner',
    '#screen-home .home-contests-section > *',
    '#screen-home .home-recents-cta',
    '#screen-home .aurora-personal-end-inner > *',
    '#screen-home .ad-slot-card',
    '#screen-home .ad-slot-card > *',
    '#screen-home .hesed-home-opened-list > *',
    '#screen-recents .doc-row',
    '#screen-recents .doc-row > .info > *',
    '#screen-docs .doc-row',
    '#screen-docs .doc-row > .info > *',
    '.hesed-library-card',
    '.hesed-library-card > *',
    '.home-five-level > *',
    '.pdf-reader-topbar > *',
    '.pdf-reader-bottombar > *',
    '.pdf-reader-menu-panel > *',
    '.pdf-reader-page'
  ].join(',');

  var observed=new WeakSet();
  var revealObserver=('IntersectionObserver' in window)?new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if(!entry.isIntersecting)return;
      var el=entry.target;
      revealObserver.unobserve(el);
      el.classList.add('hesed-reveal-ready');
      el.classList.remove('hesed-reveal-pending');
      var done=false;
      function finish(event){
        if(done)return;
        if(event&&(event.target!==el||event.animationName!=='hesed-element-enter'))return;
        done=true;
        el.classList.remove('hesed-reveal-ready');
        el.style.removeProperty('--hesed-item-delay');
        el.removeEventListener('animationend',finish);
      }
      el.addEventListener('animationend',finish);
      window.setTimeout(finish,760);
    });
  },{root:null,rootMargin:'90px 0px',threshold:0.01}):null;

  var sequence=0;
  function register(root){
    if(!root||root.nodeType!==1)return;
    var nodes=[];
    if(root.matches&&root.matches(selector))nodes.push(root);
    if(root.querySelectorAll)nodes.push.apply(nodes,root.querySelectorAll(selector));
    nodes.forEach(function(el){
      if(observed.has(el))return;
      observed.add(el);
      el.classList.add('hesed-reveal-pending');
      el.style.setProperty('--hesed-item-delay',Math.min((sequence++%6)*38,190)+'ms');
      if(revealObserver)revealObserver.observe(el);
      else{
        el.classList.remove('hesed-reveal-pending');
        el.classList.add('hesed-reveal-ready');
        window.setTimeout(function(){el.classList.remove('hesed-reveal-ready');el.style.removeProperty('--hesed-item-delay');},650);
      }
    });
  }

  function init(){
    register(document.body);
    // Les cartes ajoutées après les réponses API sont enregistrées à la volée.
    var observer=new MutationObserver(function(records){
      records.forEach(function(record){
        record.addedNodes.forEach(function(node){
          if(node.nodeType===1)register(node);
        });
      });
    });
    observer.observe(document.body,{childList:true,subtree:true});

    // Le shell de démarrage ne doit plus attendre les images, les publicités
    // ou les données distantes : l'interface devient immédiatement interactive.
    window.dispatchEvent(new CustomEvent('aurore:layout-skeleton-ready'));
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
  window.addEventListener('pageshow',function(){register(document.body);});
})();