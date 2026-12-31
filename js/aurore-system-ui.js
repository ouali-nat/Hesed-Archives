/* Hesed — synchronisation des barres système Android/iOS avec le thème réel. */
(function(){
  'use strict';
  function meta(name){return document.querySelector('meta[name="'+name+'"]');}
  function hexColor(value,fallback){
    var v=String(value||'').trim();
    var short=v.match(/^#([0-9a-f]{3})$/i);
    if(short)return '#'+short[1].split('').map(x=>x+x).join('').toUpperCase();
    var full=v.match(/^#([0-9a-f]{6})$/i);
    if(full)return full[0].toUpperCase();
    var rgb=v.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
    if(rgb)return '#'+rgb.slice(1,4).map(x=>Math.max(0,Math.min(255,Number(x))).toString(16).padStart(2,'0')).join('').toUpperCase();
    return fallback;
  }
  function couleurTheme(){
    var root=document.documentElement,css=getComputedStyle(root);
    var sombre=root.getAttribute('data-theme')==='dark';
    var fallback=sombre?'#000000':'#FFFFFF';
    var fond=hexColor(css.getPropertyValue('--fond'),fallback);
    // La barre système doit prolonger le fond du site, pas reprendre sa couleur d'accentuation.
    if(sombre&&/^#(?:FFFFFF|F[0-9A-F]{5})$/i.test(fond))fond='#000000';
    return {sombre:sombre,fond:fond};
  }
  function barreEtatNative(c){
    try{
      var cap=window.Capacitor;
      if(!cap||!cap.isNativePlatform||!cap.isNativePlatform())return;
      var sb=(cap.Plugins&&cap.Plugins.StatusBar)||(window.CapacitorPlugins&&window.CapacitorPlugins.StatusBar)||null;
      if(!sb)return;
      // overlaysWebView=false garde une vraie zone système dédiée au-dessus de la WebView.
      if(sb.setOverlaysWebView)sb.setOverlaysWebView({overlay:false});
      if(sb.setBackgroundColor)sb.setBackgroundColor({color:c.fond});
      // Capacitor v6 : DARK = caractères clairs ; LIGHT = caractères sombres.
      if(sb.setStyle)sb.setStyle({style:c.sombre?'DARK':'LIGHT'});
    }catch(e){console.warn('[Hesed] Synchronisation de la barre système indisponible.',e);}
  }
  function synchroniser(){
    try{
      var c=couleurTheme(),theme=meta('theme-color');
      if(theme)theme.setAttribute('content',c.fond);
      var scheme=meta('color-scheme');
      if(scheme)scheme.setAttribute('content',c.sombre?'dark':'light');
      var apple=meta('apple-mobile-web-app-status-bar-style');
      if(apple)apple.setAttribute('content',c.sombre?'black-translucent':'default');
      document.documentElement.style.setProperty('color-scheme',c.sombre?'dark':'light');
      barreEtatNative(c);
    }catch(e){console.warn('[Hesed] Mise à jour du thème système impossible.',e);}
  }
  var pending=false;
  function schedule(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(function(){pending=false;synchroniser();});
  }
  var observer=new MutationObserver(function(mutations){
    if(mutations.some(function(m){return m.type==='attributes'&&(m.attributeName==='data-theme'||m.attributeName==='data-color-theme');}))schedule();
  });
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-color-theme']});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',synchroniser,{once:true});
  else synchroniser();
  window.addEventListener('pageshow',synchroniser,{passive:true});
  document.addEventListener('visibilitychange',function(){if(!document.hidden)synchroniser();});
})();