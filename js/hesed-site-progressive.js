(function(){
  'use strict';
  if(window.__hesedSiteProgressiveReady)return;
  window.__hesedSiteProgressiveReady=true;

  var MINIMUM_MS=4000;
  var QUIET_MS=650;
  var states=new WeakMap();
  var timers=new WeakMap();
  var selector=[
    'body>header.hesed-organic-site-header','#breadcrumb','#hesedHomeHero',
    '#screen-home .hesed-hero-controls','.hero','.home-annonce','.home-promise',
    '.home-promo-card','.home-five-level','.home-recents-cta','.home-promise-grid',
    '.home-promo-section','.home-five-levels','.admin-category-card','.admin-card',
    '.admin-panel','.doc-row','.level-card','.matiere-card','.cat-card',
    '.personal-space-compact-card','.contest-category-card','.contest-resource-card',
    '.service-client-link','[class*="dashboard-card"]','[class*="admin-block"]',
    '[class*="content-panel"]','[class*="section-card"]',
    'main>*,section>*,article>*,aside>*,nav>*,footer>*',
    '[role="menu"],[role="dialog"],[role="tabpanel"],.profile-card,.profile-panel,.user-profile,.hesed-profile',
    '.hesed-organic-site-header img','.hesed-organic-site-header [class*="logo"]',
    '.hesed-logo','.hesed-brand','.site-logo','.brand-logo','.logo-container'
  ].join(',');

  function libererEcranGlobal(){
    var root=document.documentElement;
    root.classList.remove('aurore-boot-pending','aurore-boot-overlay-ready');
    var overlay=document.getElementById('auroreBootOverlay');
    if(overlay){overlay.hidden=true;overlay.setAttribute('aria-hidden','true');overlay.style.display='none';}
    window.dispatchEvent(new CustomEvent('aurore:boot-ready',{detail:{reason:'local-component-skeletons'}}));
  }

  function usable(el){
    if(!el||el.nodeType!==1)return false;
    if(el.matches('script,style,template,button,input,select,textarea,option,[hidden],[aria-hidden="true"],[data-hesed-loading="true"]'))return false;
    if(el.closest('#colorThemeFlyout,.color-theme-flyout,.theme-switch,.color-theme-picker,#hesedPullRefresh'))return false;
    if(el.dataset.hesedBootSkeleton==='true')return false;
    if(el.getClientRects().length===0)return false;
    return true;
  }

  function ressourcesPretes(el){
    if(el.matches('img')&&!el.complete)return false;
    var images=el.querySelectorAll('img');
    for(var i=0;i<images.length;i++){if(images[i].loading!=='lazy'&&!images[i].complete)return false;}
    var media=el.querySelectorAll('video,audio');
    for(var j=0;j<media.length;j++){var hasSource=!!(media[j].currentSrc||media[j].getAttribute('src')||media[j].querySelector('source[src]'));if(hasSource&&media[j].readyState===0&&!media[j].error)return false;}
    if(el.getAttribute('aria-busy')==='true')return false;
    if(el.querySelector('[aria-busy="true"],[data-hesed-loading="true"],[data-loading="true"],[data-state="loading"],[data-status="loading"]'))return false;
    return true;
  }

  function schedule(el){
    var state=states.get(el);
    if(!state||state.timer)return;
    var now=Date.now();
    var remaining=Math.max(0,MINIMUM_MS-(now-state.startedAt));
    var quietRemaining=Math.max(0,QUIET_MS-(now-state.lastChange));
    if(remaining>0||quietRemaining>0||!ressourcesPretes(el)){
      state.timer=setTimeout(function(){state.timer=null;schedule(el);},Math.max(100,Math.min(250,remaining||quietRemaining||200)));
      return;
    }
    delete el.dataset.hesedBootSkeleton;
    states.delete(el);
    timers.delete(el);
  }

  function start(el){
    if(!usable(el))return;
    el.dataset.hesedBootSkeleton='true';
    var now=Date.now();
    states.set(el,{startedAt:now,lastChange:now,timer:null});
    schedule(el);
  }

  function markMutation(node){
    var el=node&&node.nodeType===1?node:node&&node.parentElement;
    while(el&&el!==document.body){
      var state=states.get(el);
      if(state){
        state.lastChange=Date.now();
        if(state.timer){clearTimeout(state.timer);state.timer=null;}
        schedule(el);
      }
      el=el.parentElement;
    }
  }

  function collect(root){
    if(!root)return;
    if(root.nodeType===1&&root.matches&&root.matches(selector))start(root);
    if(root.querySelectorAll){
      try{root.querySelectorAll(selector).forEach(start);}catch(_){}
    }
  }

  function prepare(){
    var header=document.querySelector('body>header.hesed-organic-site-header');
    var crumb=document.getElementById('breadcrumb');
    var hero=document.getElementById('hesedHomeHero');
    var controls=document.querySelector('#screen-home .hesed-hero-controls');
    [header,crumb,hero,controls].forEach(start);
    document.querySelectorAll('.screen.active').forEach(function(screen){
      Array.prototype.forEach.call(screen.children,function(el){start(el);});
      collect(screen);
    });
  }

  function verrouillerPalette(){
    var flyout=document.getElementById('colorThemeFlyout');
    var button=document.getElementById('colorThemeBtn');
    if(!flyout||!button)return;
    if(!flyout.classList.contains('open'))flyout.setAttribute('aria-hidden','true');
    button.setAttribute('aria-expanded',flyout.classList.contains('open')?'true':'false');
  }

  // Les composants utilisant HesedLoading gardent leur état "busy" réel
  // jusqu'à la fin de leur chargement et au terme des 4 secondes minimales.
  function prolongerHesedLoading(){
    var api=window.HesedLoading;
    if(!api||api.__minimumDurationBound||typeof api.finish!=='function')return;
    var original=api.finish;
    var pending=new WeakMap();
    api.finish=function(target,id){
      if(typeof target==='string')target=document.querySelector(target);
      if(!target||!api.isCurrent(target,id))return false;
      var started=Number(target.dataset.hesedLoadingStartedAt)||Date.now();
      var wait=MINIMUM_MS-(Date.now()-started);
      if(wait>0){
        if(pending.has(target))return true;
        var timer=setTimeout(function(){pending.delete(target);original(target,id);},wait);
        pending.set(target,timer);
        return true;
      }
      return original(target,id);
    };
    api.__minimumDurationBound=true;
  }

  libererEcranGlobal();
  verrouillerPalette();
  prepare();
  prolongerHesedLoading();

  document.addEventListener('DOMContentLoaded',function(){
    libererEcranGlobal();prepare();prolongerHesedLoading();
  },{once:true});

  var observer=new MutationObserver(function(records){
    records.forEach(function(record){
      if(record.type==='childList'){
        markMutation(record.target);
        record.addedNodes.forEach(function(node){if(node.nodeType===1)collect(node);});
      }else if(record.type==='attributes'){
        markMutation(record.target);
        if(record.attributeName==='class'&&record.target.classList&&record.target.classList.contains('screen')&&record.target.classList.contains('active')){
          collect(record.target);
          Array.prototype.forEach.call(record.target.children,start);
        }
      }
    });
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','aria-busy','hidden','data-loading','data-state','data-status']});

  window.addEventListener('pageshow',function(){libererEcranGlobal();prepare();prolongerHesedLoading();});
  window.addEventListener('load',function(){document.querySelectorAll('[data-hesed-boot-skeleton="true"]').forEach(function(el){markMutation(el);});},{once:true});
})();