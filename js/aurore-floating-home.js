/* Chargeur de la barre latérale (js/aurore-sidebar.js) : évite de réécrire index.html. */
(function(){try{
  if(!document.getElementById('auroreSidebarJs')){
    var s=document.createElement('script');
    s.id='auroreSidebarJs';
    s.src='js/aurore-sidebar.js?v=20261110-admin-sidebar-dropdown1';
    document.head.appendChild(s);
  }
}catch(e){}})();

(function(){
  const KEY='aurore_floating_home_position_v1';
  const el=document.getElementById('auroreFloatingHome');
  if(!el)return;
  let dragging=false,startX=0,startY=0,startLeft=0,startTop=0,dragWidth=0,dragHeight=0,dragScale=1,moved=false,suppressNextClick=false;
  function zoomScale(rect){
    // currentCSSZoom donne le facteur CSS effectif du bouton et de ses parents.
    // Repli sur le zoom global du site pour les WebView plus anciennes.
    const nativeZoom=Number(el.currentCSSZoom);
    if(Number.isFinite(nativeZoom)&&nativeZoom>0)return nativeZoom;
    const root=document.documentElement;
    const computed=parseFloat(getComputedStyle(root).zoom);
    if(Number.isFinite(computed)&&computed>0)return computed;
    const inline=parseFloat(root.style.zoom);
    if(Number.isFinite(inline)&&inline>0)return inline;
    const r=rect||el.getBoundingClientRect();
    const layoutWidth=el.offsetWidth||r.width;
    const scale=layoutWidth>0?r.width/layoutWidth:1;
    return Number.isFinite(scale)&&scale>0?scale:1;
  }
  function clamp(){
    const r=el.getBoundingClientRect(),scale=zoomScale(r);
    const width=el.offsetWidth||r.width/scale,height=el.offsetHeight||r.height/scale;
    const maxX=Math.max(4,innerWidth/scale-width-4),maxY=Math.max(4,innerHeight/scale-height-4);
    const x=Math.min(maxX,Math.max(4,r.left/scale));
    const y=Math.min(maxY,Math.max(4,r.top/scale));
    el.style.left=x+'px';el.style.top=y+'px';el.style.right='auto';el.style.bottom='auto';
  }
  function save(){
    const r=el.getBoundingClientRect();
    try{localStorage.setItem(KEY,JSON.stringify({x:r.left/Math.max(1,innerWidth),y:r.top/Math.max(1,innerHeight)}));}catch(e){}
  }
  function centerAndSave(){
    el.classList.add('is-positioned');
    // Pour un centrage réel, on neutralise temporairement le transform de
    // centrage CSS : left/top doivent représenter le coin supérieur gauche
    // réel du bouton, notamment après une connexion.
    el.style.transform='none';
    const r=el.getBoundingClientRect(),scale=zoomScale(r);
    const width=el.offsetWidth||r.width/scale,height=el.offsetHeight||r.height/scale;
    el.style.left=Math.round((innerWidth/scale-width)/2)+'px';
    el.style.top=Math.round((innerHeight/scale-height)/2)+'px';
    el.style.right='auto';el.style.bottom='auto';
    clamp();save();
  }
  function restore(){
    try{
      const p=JSON.parse(localStorage.getItem(KEY)||'null');
      if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){
        requestAnimationFrame(()=>{
          el.classList.add('is-positioned');
          el.style.transform='none';
          const r=el.getBoundingClientRect(),scale=zoomScale(r);
          el.style.left=Math.round(p.x*innerWidth/scale)+'px';
          el.style.top=Math.round(p.y*innerHeight/scale)+'px';
          el.style.right='auto';el.style.bottom='auto';clamp();
        });
      } else { requestAnimationFrame(centerAndSave); }
    }catch(e){ requestAnimationFrame(centerAndSave); }
  }
  function goHome(){
    try{
      const ecranAurora=document.getElementById('screen-aurore-ia');
      // Une fenêtre Aurora réduite est un élément persistant : revenir à
      // l'accueil ne doit surtout pas la fermer. On change uniquement
      // l'écran situé derrière elle. Le plein écran Aurora, lui, conserve
      // son comportement normal de fermeture vers l'accueil.
      if(ecranAurora?.classList.contains('is-mini')){
        if(typeof afficherEcran==='function')afficherEcran('screen-home');
        else document.getElementById('screen-home')?.classList.add('active');
        requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'smooth'}));
        return;
      }
      if(ecranAurora?.classList.contains('active')&&typeof window.auroreIAFermerVersAccueil==='function'){
        window.auroreIAFermerVersAccueil();
        return;
      }
      if(typeof afficherEcran==='function'){afficherEcran('screen-home');return;}
      document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
      document.getElementById('screen-home')?.classList.add('active');
      window.scrollTo({top:0,behavior:'smooth'});
    }catch(e){
      const home=document.getElementById('screen-home');
      if(home){document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));home.classList.add('active');}
    }
  }
  el.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    // Le site applique un zoom CSS global : convertir la mesure visuelle
    // (getBoundingClientRect/clientX) en coordonnées CSS de left/top.
    el.classList.add('is-positioned');
    el.style.transform='none';
    const r=el.getBoundingClientRect();dragScale=zoomScale(r);
    dragWidth=el.offsetWidth||r.width/dragScale;dragHeight=el.offsetHeight||r.height/dragScale;
    startX=e.clientX;startY=e.clientY;startLeft=r.left/dragScale;startTop=r.top/dragScale;
    el.style.left=Math.round(startLeft)+'px';el.style.top=Math.round(startTop)+'px';
    el.style.right='auto';el.style.bottom='auto';
    dragging=true;moved=false;el.classList.add('dragging');
    try{el.setPointerCapture?.(e.pointerId);}catch(_){}
    e.preventDefault();
  });
  el.addEventListener('pointermove',e=>{
    if(!dragging)return;
    const dx=(e.clientX-startX)/dragScale,dy=(e.clientY-startY)/dragScale;
    if(Math.abs(dx)>6||Math.abs(dy)>6)moved=true;
    const maxX=Math.max(4,innerWidth/dragScale-dragWidth-4);
    const maxY=Math.max(4,innerHeight/dragScale-dragHeight-4);
    const x=Math.min(maxX,Math.max(4,startLeft+dx));
    const y=Math.min(maxY,Math.max(4,startTop+dy));
    el.style.left=Math.round(x)+'px';el.style.top=Math.round(y)+'px';
    e.preventDefault();
  });
  const end=e=>{
    if(!dragging)return;
    dragging=false;el.classList.remove('dragging');
    try{if(el.hasPointerCapture?.(e.pointerId))el.releasePointerCapture(e.pointerId);}catch(_){}
    if(moved){save();suppressNextClick=true;setTimeout(()=>{suppressNextClick=false;},450);}
  };
  el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
  el.addEventListener('lostpointercapture',e=>{if(dragging)end(e);});
  el.addEventListener('click',e=>{
    if(suppressNextClick){suppressNextClick=false;e.preventDefault();e.stopPropagation();return;}
    goHome();
  });
  el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();goHome();}});
  let lastCenteredSessionId='';
  function sessionId(){
    try{
      return (typeof session!=='undefined' && session) ? String(session.id||session.email||'') : '';
    }catch(e){return '';}
  }
  function showDragHint(){
    el.classList.add('show-drag-hint');
    clearTimeout(el._dragHintTimer);
    el._dragHintTimer=setTimeout(()=>el.classList.remove('show-drag-hint'),4200);
  }
  function centerOnConnection(id){
    id=String(id||'');
    if(!id || id===lastCenteredSessionId)return;
    lastCenteredSessionId=id;
    requestAnimationFrame(()=>{ centerAndSave(); showDragHint(); });
  }
  window.addEventListener('aurore:user-connected',e=>centerOnConnection(e.detail?.id||''));
  window.addEventListener('aurore:user-disconnected',()=>{ lastCenteredSessionId=''; });
  addEventListener('resize',()=>{clamp();save();},{passive:true});

  /* Si la session existe déjà au chargement, on considère cela comme une
     connexion : l'Accueil flottant démarre donc au centre, sans reprendre
     une ancienne position enregistrée. */
  const initialSessionId=sessionId();
  if(initialSessionId){
    requestAnimationFrame(()=>centerOnConnection(initialSessionId));
  }else{
    restore();
  }

  /* L'authentification peut être résolue après le chargement de ce script.
     On surveille uniquement l'apparition d'une nouvelle session pour garantir
     le centrage à chaque connexion, sans modifier le comportement du drag. */
  let sessionChecks=0;
  const detectConnection=()=>{
    const id=sessionId();
    if(id)centerOnConnection(id);
    if(sessionChecks++<40)setTimeout(detectConnection,250);
  };
  detectConnection();
})();
