(function(){
  'use strict';
  let sequence=0;
  const finishObservers=new WeakMap();
  function makeSkeleton(variant,count){
    const n=Math.max(1,Math.min(12,Number(count)||4));
    const item=variant==='rows'
      ? '<div class="hesed-skeleton-row"><span class="hesed-skeleton-avatar"></span><span class="hesed-skeleton-copy"><i class="hesed-skeleton-line wide"></i><i class="hesed-skeleton-line medium"></i></span><i class="hesed-skeleton-row-action"></i></div>'
      : variant==='tiles'
      ? '<div class="hesed-skeleton-tile"><span class="hesed-skeleton-tile-icon"></span><i class="hesed-skeleton-line wide"></i><i class="hesed-skeleton-line short"></i></div>'
      : '<div class="hesed-skeleton-card"><i class="hesed-skeleton-cover"></i><i class="hesed-skeleton-line wide"></i><i class="hesed-skeleton-line medium"></i><i class="hesed-skeleton-line short"></i></div>';
    return '<div class="hesed-skeleton-grid '+(variant==='rows'?'is-rows':variant==='tiles'?'is-tiles':'')+'" aria-hidden="true">'+Array.from({length:n},()=>item).join('')+'</div>';
  }
  function show(target,options){
    if(typeof target==='string')target=document.querySelector(target);
    if(!target)return null;
    const opts=options||{},id=String(++sequence);
    const alreadyLoading=target.dataset.hesedLoading==='true';
    const hadLabel=alreadyLoading?target.dataset.hesedLoadingHadLabel:(target.hasAttribute('aria-label')?'1':'0');
    const previousLabel=alreadyLoading?(target.dataset.hesedLoadingPreviousLabel||''):(target.getAttribute('aria-label')||'');
    const previousObserver=finishObservers.get(target);
    if(previousObserver){previousObserver.disconnect();finishObservers.delete(target);}
    target.dataset.hesedLoadingId=id;
    target.dataset.hesedLoadingStartedAt=String(Date.now());
    target.dataset.hesedLoading='true';
    target.dataset.hesedLoadingHadLabel=hadLabel;
    if(hadLabel==='1')target.dataset.hesedLoadingPreviousLabel=previousLabel;
    target.setAttribute('aria-busy','true');
    target.innerHTML=makeSkeleton(opts.variant||'cards',opts.count||4);
    if(opts.label)target.setAttribute('aria-label',opts.label);
    return id;
  }
  function isCurrent(target,id){
    if(typeof target==='string')target=document.querySelector(target);
    return !!target&&!!id&&target.dataset.hesedLoadingId===String(id);
  }
  function finish(target,id){
    if(typeof target==='string')target=document.querySelector(target);
    if(!target||!isCurrent(target,id))return false;
    const complete=()=>{
      if(!isCurrent(target,id))return false;
      /* L’animation reste tant que le vrai contenu n’a pas remplacé le skeleton. */
      if(target.querySelector('.hesed-skeleton-grid')||target.childNodes.length===0)return false;
      const observer=finishObservers.get(target);
      if(observer){observer.disconnect();finishObservers.delete(target);}
      delete target.dataset.hesedLoading;
      delete target.dataset.hesedLoadingId;
      delete target.dataset.hesedLoadingStartedAt;
      target.removeAttribute('aria-busy');
      if(target.dataset.hesedLoadingHadLabel==='1')target.setAttribute('aria-label',target.dataset.hesedLoadingPreviousLabel||'');
      else target.removeAttribute('aria-label');
      delete target.dataset.hesedLoadingHadLabel;
      delete target.dataset.hesedLoadingPreviousLabel;
      return true;
    };
    if(complete())return true;
    /* Si finish() arrive avant le rendu du contenu, attendre le remplacement réel. */
    if(typeof MutationObserver==='function'&&!finishObservers.has(target)){
      const observer=new MutationObserver(()=>{
        if(!isCurrent(target,id)){observer.disconnect();finishObservers.delete(target);return;}
        complete();
      });
      finishObservers.set(target,observer);
      observer.observe(target,{childList:true,subtree:true});
    }
    return true;
  }
  function fail(target,id,options){
    if(typeof target==='string')target=document.querySelector(target);
    if(!target||!isCurrent(target,id))return false;
    const opts=options||{};
    const box=document.createElement('div');
    box.className='hesed-loading-error';
    const title=document.createElement('strong');
    title.textContent=opts.title||'Chargement impossible';
    const detail=document.createElement('p');
    detail.textContent=opts.message||'Le contenu n’a pas pu être récupéré. Vérifiez votre connexion puis réessayez.';
    box.append(title,detail);
    if(typeof opts.retry==='function'){
      const button=document.createElement('button');
      button.type='button';
      button.className='hesed-loading-retry';
      button.textContent='Réessayer';
      button.addEventListener('click',opts.retry,{once:true});
      box.append(button);
    }
    target.replaceChildren(box);
    finish(target,id);
    return true;
  }
  window.HesedLoading={show,finish,fail,isCurrent};
})();