(function(){
  'use strict';
  if(window.__hesedSiteProgressiveReady)return;
  window.__hesedSiteProgressiveReady=true;
  var firstPass=true;
  var revealTimers=new WeakMap();
  var selector='body>header.hesed-organic-site-header,#breadcrumb,.hesed-hero-controls,.hero,.home-annonce,.home-promise,.home-promo-card,.home-five-level,.home-recents-cta,.home-promise-grid,.home-promo-section,.home-five-levels,.admin-category-card,.admin-card,.admin-panel,.doc-row,.level-card,.matiere-card,.cat-card,.personal-space-compact-card,.contest-category-card,.contest-resource-card,.service-client-link,[class*="dashboard-card"],[class*="admin-block"],[class*="content-panel"],[class*="section-card"]';
  function libererEcranGlobal(){
    var root=document.documentElement;
    root.classList.remove('aurore-boot-pending','aurore-boot-overlay-ready');
    var overlay=document.getElementById('auroreBootOverlay');
    if(overlay){overlay.hidden=true;overlay.setAttribute('aria-hidden','true');overlay.style.display='none';}
    window.dispatchEvent(new CustomEvent('aurore:boot-ready',{detail:{reason:'progressive-components'}}));
  }
  function usable(el){
    if(!el||el.nodeType!==1||el.matches('script,style,template,button,input,select,textarea,[hidden],[aria-hidden="true"]'))return false;
    if(el.closest('#colorThemeFlyout,.color-theme-flyout,.theme-switch,.color-theme-picker'))return false;
    if(el.dataset.hesedLoading==='true')return false;
    return true;
  }
  function add(el){
    if(!usable(el)||el.dataset.hesedBootSkeleton==='true')return false;
    el.dataset.hesedBootSkeleton='true';
    return true;
  }
  function reveal(el,delay){
    if(!el)return;
    var old=revealTimers.get(el);if(old)clearTimeout(old);
    revealTimers.set(el,setTimeout(function(){
      delete el.dataset.hesedBootSkeleton;
      revealTimers.delete(el);
    },Math.max(0,delay||0)));
  }
  function prepareScreen(screen,initial){
    if(!screen||!screen.classList.contains('active'))return;
    var nodes=[];
    Array.prototype.forEach.call(screen.children,function(el){if(add(el))nodes.push(el);});
    try{
      screen.querySelectorAll(selector).forEach(function(el){
        if(nodes.length>=34)return;
        if(add(el))nodes.push(el);
      });
    }catch(_){}
    // Chaque bloc démarre son propre cycle, sans attendre un indicateur global.
    var start=initial?90:65;
    nodes.forEach(function(el,i){reveal(el,start+i*(initial?42:28));});
  }
  function prepareGlobal(){
    var header=document.querySelector('body>header.hesed-organic-site-header');
    var crumb=document.getElementById('breadcrumb');
    var hero=document.getElementById('hesedHomeHero');
    var controls=document.querySelector('#screen-home .hesed-hero-controls');
    [header,crumb,controls,hero].forEach(function(el){if(add(el))reveal(el,firstPass?90:65);});
    document.querySelectorAll('.screen.active').forEach(function(screen){prepareScreen(screen,firstPass);});
  }
  function verrouillerPalette(){
    var flyout=document.getElementById('colorThemeFlyout');
    var button=document.getElementById('colorThemeBtn');
    if(!flyout||!button)return;
    if(!flyout.classList.contains('open'))flyout.setAttribute('aria-hidden','true');
    button.setAttribute('aria-expanded',flyout.classList.contains('open')?'true':'false');
  }
  // Le premier affichage est immédiatement confié aux squelettes locaux.
  libererEcranGlobal();
  verrouillerPalette();
  prepareGlobal();
  document.addEventListener('DOMContentLoaded',function(){
    libererEcranGlobal();
    prepareGlobal();
    firstPass=false;
  },{once:true});
  var observer=new MutationObserver(function(records){
    var changed=false;
    records.forEach(function(record){
      if(record.type==='attributes'&&record.target.classList&&record.target.classList.contains('screen'))changed=true;
    });
    if(!changed)return;
    requestAnimationFrame(function(){
      document.querySelectorAll('.screen.active').forEach(function(screen){prepareScreen(screen,false);});
    });
  });
  observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
  window.addEventListener('pageshow',function(){libererEcranGlobal();prepareGlobal();},{once:true});
})();
