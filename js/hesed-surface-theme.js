(function(){
  'use strict';
  const KEY='hesed-surface-theme';
  const VALID=['standard','noir-pur','blanc-pur','gris-pur'];
  const META={standard:'#090812','noir-pur':'#000000','blanc-pur':'#FFFFFF','gris-pur':'#E5E5E5'};
  function apply(value){
    const choice=VALID.includes(value)?value:'standard';
    const root=document.documentElement;
    root.setAttribute('data-surface-theme',choice);
    try{localStorage.setItem(KEY,choice);}catch(_){}
    document.querySelectorAll('[data-surface-choice]').forEach(btn=>{
      btn.setAttribute('aria-pressed',btn.dataset.surfaceChoice===choice?'true':'false');
    });
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content',META[choice]);
  }
  function init(){
    let choice='standard';try{choice=localStorage.getItem(KEY)||'standard';}catch(_){}
    apply(choice);
    document.querySelectorAll('[data-surface-choice]').forEach(btn=>{
      btn.addEventListener('click',()=>apply(btn.dataset.surfaceChoice));
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();