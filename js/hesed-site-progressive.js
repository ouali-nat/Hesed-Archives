(function(){
  'use strict';
  if(window.__hesedSiteProgressiveReady)return;
  window.__hesedSiteProgressiveReady=true;

  // Chaque bloc de l'accueil dispose de son propre cycle minimal de cinq secondes.
  // Les autres écrans conservent leurs chargements locaux indépendants.
  var HOME_MINIMUM_MS=5000;
  var QUIET_MS=180;
  var states=new WeakMap();
  var activeHomeHosts=new Set();
  var homeStarted=false;
  var homeRevealStarted=false;
  var layoutReadyDispatched=false;
  var domReady=document.readyState!=='loading';
  var authReady=!!window.__hesedAuthReady;

  function dispatchLayoutReadyWhenComplete(){
    if(!homeRevealStarted||layoutReadyDispatched||activeHomeHosts.size>0)return;
    layoutReadyDispatched=true;
    window.dispatchEvent(new CustomEvent('aurore:layout-skeleton-ready'));
  }

  function signalLayoutReady(){
    if(!domReady||!authReady)return;
    prepareHomeOnce();
    if(homeRevealStarted)return;
    homeRevealStarted=true;
    var now=Date.now();
    activeHomeHosts.forEach(function(el){
      var state=states.get(el);
      if(!state)return;
      state.startedAt=now;
      state.lastChange=now;
      check(el);
    });
    // L’écran noir ne disparaît qu’après la fin réelle de tous les blocs
    // d’accueil surveillés, pas dès que leurs squelettes sont simplement posés.
    dispatchLayoutReadyWhenComplete();
  }

  window.addEventListener('aurore:auth-ready',function(){
    authReady=true;
    signalLayoutReady();
  });

  function isHomeVisible(){
    var home=document.getElementById('screen-home');
    return !!home&&(home.classList.contains('active')||!document.querySelector('.screen.active'));
  }

  function usable(el){
    return !!el&&el.nodeType===1&&el.getClientRects().length>0&&
      !el.matches('[hidden],[aria-hidden="true"],script,style,template')&&
      !el.closest('#colorThemeFlyout,.color-theme-flyout,.theme-switch,.color-theme-picker,#hesedPullRefresh');
  }

  function resourcesReady(el){
    if(el.matches('img')&&!el.complete)return false;
    var images=el.querySelectorAll('img');
    for(var i=0;i<images.length;i++){
      if(images[i].loading!=='lazy'&&!images[i].complete)return false;
    }
    var media=el.querySelectorAll('video,audio');
    for(var j=0;j<media.length;j++){
      var hasSource=!!(media[j].currentSrc||media[j].getAttribute('src')||media[j].querySelector('source[src]'));
      if(hasSource&&media[j].readyState===0&&!media[j].error)return false;
    }
    if(el.getAttribute('aria-busy')==='true')return false;
    if(el.querySelector('[aria-busy="true"],[data-hesed-loading="true"],[data-loading="true"],[data-state="loading"],[data-status="loading"]'))return false;
    return true;
  }

  var revealSequence=0;
  function restoreHost(el,state,animate){
    el.removeAttribute('data-hesed-boot-skeleton');
    el.classList.remove('hesed-skeleton-host');
    if(state.changedPosition){
      if(state.originalInlinePosition)el.style.position=state.originalInlinePosition;
      else el.style.removeProperty('position');
    }
    if(animate){
      var delay=Math.min(revealSequence++*55,385);
      el.style.setProperty('--hesed-reveal-delay',delay+'ms');
      el.classList.add('hesed-reveal-enter');
      var finished=false;
      function finishReveal(event){
        if(finished)return;
        if(event&&(event.target!==el||event.animationName!=='hesed-block-reveal'))return;
        finished=true;
        el.classList.remove('hesed-reveal-enter');
        el.style.removeProperty('--hesed-reveal-delay');
        el.removeEventListener('animationend',finishReveal);
      }
      el.addEventListener('animationend',finishReveal);
      window.setTimeout(finishReveal,900);
    }
    states.delete(el);
    activeHomeHosts.delete(el);
    dispatchLayoutReadyWhenComplete();
  }

  function check(el){
    var state=states.get(el);
    if(!state||state.timer||!homeRevealStarted)return;
    var remaining=Math.max(0,HOME_MINIMUM_MS-(Date.now()-state.startedAt));
    var quiet=Math.max(0,QUIET_MS-(Date.now()-state.lastChange));
    if(remaining>0||quiet>0||!resourcesReady(el)){
      state.timer=setTimeout(function(){state.timer=null;check(el);},Math.max(80,Math.min(200,remaining||quiet||160)));
      return;
    }
    restoreHost(el,state,true);
  }

  function startHomeBlock(el){
    if(!usable(el)||states.has(el))return;
    var computed=window.getComputedStyle(el);
    var changedPosition=computed.position==='static';
    var now=Date.now();
    var state={
      startedAt:homeRevealStarted?now:0,
      lastChange:homeRevealStarted?now:0,
      timer:null,
      changedPosition:changedPosition,
      originalInlinePosition:el.style.position
    };
    // Ne jamais écraser fixed, sticky ou absolute : c'était la source du
    // déplacement du header et de ses éléments lors de l'ancien squelette.
    if(changedPosition)el.style.position='relative';
    states.set(el,state);
    activeHomeHosts.add(el);
    el.classList.add('hesed-skeleton-host');
    el.setAttribute('data-hesed-boot-skeleton','true');
    if(homeRevealStarted)check(el);
  }

  function noteMutation(node){
    var el=node&&node.nodeType===1?node:node&&node.parentElement;
    while(el&&el!==document.body){
      var state=states.get(el);
      if(state){
        state.lastChange=Date.now();
        if(state.timer){clearTimeout(state.timer);state.timer=null;}
        check(el);
      }
      el=el.parentElement;
    }
  }

  function clearHomeSkeletons(){
    activeHomeHosts.forEach(function(el){
      var state=states.get(el);
      if(state&&state.timer)clearTimeout(state.timer);
      if(state)restoreHost(el,state,false);
    });
    activeHomeHosts.clear();
  }

  function lockPalette(){
    var flyout=document.getElementById('colorThemeFlyout');
    var button=document.getElementById('colorThemeBtn');
    if(!flyout||!button)return;
    if(!flyout.classList.contains('open'))flyout.setAttribute('aria-hidden','true');
    button.setAttribute('aria-expanded',flyout.classList.contains('open')?'true':'false');
  }

  function prepareHomeOnce(){
    if(homeStarted||!isHomeVisible())return;
    var selectors=[
      'body>header.hesed-organic-site-header',
      '#breadcrumb',
      '#hesedHomeHero',
      '#screen-home .hesed-hero-controls',
      '#screen-home .home-annonce',
      '#screen-home .home-promise',
      '#screen-home .home-promo-card',
      '#screen-home .home-five-level',
      '#screen-home .home-recents-cta',
      '#screen-home .home-promise-grid',
      '#screen-home .home-promo-section',
      '#screen-home .home-five-levels'
    ];
    var seen=new Set();
    var started=0;
    selectors.forEach(function(selector){
      document.querySelectorAll(selector).forEach(function(el){
        if(!seen.has(el)){
          seen.add(el);
          startHomeBlock(el);
          if(states.has(el))started++;
        }
      });
    });
    // Le portail d'accès masque les écrans avant authentification :
    // ne marquer l'accueil comme préparé qu'après avoir trouvé des blocs visibles.
    homeStarted=started>0;
  }

  lockPalette();
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',function(){
      domReady=true;
      lockPalette();
      prepareHomeOnce();
      signalLayoutReady();
    },{once:true});
  }else{
    domReady=true;
    prepareHomeOnce();
    signalLayoutReady();
  }

  // Observe uniquement la fin de chargement des blocs d'accueil déjà animés.
  // Aucun nouveau squelette n'est injecté lors d'un changement de rubrique.
  var observer=new MutationObserver(function(records){
    records.forEach(function(record){
      if(record.type==='childList'){
        noteMutation(record.target);
        if(!homeStarted){
          prepareHomeOnce();
          if(domReady&&authReady)signalLayoutReady();
        }
      }else if(record.type==='attributes'){
        noteMutation(record.target);
        if(record.target===document.body&&record.attributeName==='class'&&!document.body.classList.contains('site-locked')){
          prepareHomeOnce();
          if(domReady&&authReady)signalLayoutReady();
        }
        if(record.target.id==='screen-home'&&record.attributeName==='class'&&!record.target.classList.contains('active'))clearHomeSkeletons();
      }
    });
  });
  observer.observe(document.documentElement,{
    subtree:true,childList:true,attributes:true,
    attributeFilter:['class','aria-busy','hidden','data-loading','data-state','data-status']
  });

  // Aucun contournement manuel ou temporisé : les blocs restent masqués
  // jusqu’à ce que leurs ressources et leurs états de chargement soient prêts.

  window.addEventListener('pageshow',function(){
    lockPalette();
  });
})();