/* Hesed Archives — affichage public des campagnes publicitaires.
   Source unique : table Supabase Publicites, lecture publique (RLS).
   Aucun accès en écriture et aucune modification des campagnes. */
(function(){
  'use strict';
  const TABLE='Publicites';
  const slots=()=>Array.from(document.querySelectorAll('.ad-slot[id^="ad-"]'));
  function installActionStyles(){}
  let generation=0;
  const preloadedCampaignImages=new Map();

  // Précharge chaque visuel d'une campagne dès la réception des données.
  // Le premier glissement ne doit pas déclencher le téléchargement de l'autre image.
  function prechargerImagesAlternance(groups){
    (Array.isArray(groups)?groups:[]).forEach(slides=>{
      (Array.isArray(slides)?slides:[]).forEach(row=>{
        const url=safeUrl(row&&row.image_url);
        if(!url||preloadedCampaignImages.has(url))return;
        const image=new Image();
        image.decoding='async';
        image.loading='eager';
        preloadedCampaignImages.set(url,image);
        image.src=url;
      });
    });
  }

  function safeUrl(value){
    try{const u=new URL(String(value||''),location.href);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch(_){return '';}
  }
  function campaignKey(items){
    const first=items[0]||{};
    return String(first.carousel_id||('single-'+first.id));
  }
  function campaignVersion(items){
    return items.map(row=>String(row.updated_at||row.id||'')).sort().join('|');
  }
  function isCampaignHidden(items){
    try{return localStorage.getItem('hesed:publicite:masquee:'+campaignKey(items))===campaignVersion(items);}
    catch(_){return false;}
  }
  function hideCampaign(items){
    try{localStorage.setItem('hesed:publicite:masquee:'+campaignKey(items),campaignVersion(items));}
    catch(_){}
  }
  function groupRows(rows){
    const map=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(row.active!==true||!row.image_url)return;
      const key=String(row.carousel_id||('single-'+row.id));
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(row);
    });
    return Array.from(map.values())
      .map(items=>items.sort((a,b)=>(Number(a.slide_order)||0)-(Number(b.slide_order)||0)||Number(a.id)-Number(b.id)))
      .filter(items=>!isCampaignHidden(items));
  }
  function setCampaignText(card,row){
    const title=String(row.alt_text||'').trim();
    const description=String(row.description||'').trim();
    let info=card.querySelector('.ad-content');
    if(!title&&!description){if(info)info.remove();return;}
    if(!info){info=document.createElement('div');info.className='ad-content';card.appendChild(info);}
    info.replaceChildren();
    if(title){const h=document.createElement('h3');h.className='ad-title';h.textContent=title;info.appendChild(h);}
    if(description){const p=document.createElement('p');p.className='ad-description';p.textContent=description;info.appendChild(p);}
  }

  // Calcule une vraie hauteur en pixels à partir du ratio de l'image chargée.
  // Les anciennes hauteurs fixes et object-fit:cover ne peuvent donc plus rogner le visuel.
  function appliquerDimensionsNaturelles(stage,naturalWidth,naturalHeight){
    const nw=Number(naturalWidth)||0, nh=Number(naturalHeight)||0;
    if(!stage||!nw||!nh)return;
    stage.dataset.naturalWidth=String(nw);
    stage.dataset.naturalHeight=String(nh);
    const appliquer=()=>{
      const w=Number(stage.dataset.naturalWidth)||0;
      const h=Number(stage.dataset.naturalHeight)||0;
      if(!w||!h)return;
      const parent=stage.parentElement;
      const width=(parent&&parent.getBoundingClientRect().width)||stage.getBoundingClientRect().width;
      if(width>0)stage.style.setProperty('height',String(Math.round(width*h/w))+'px','important');
      stage.style.setProperty('min-height','0','important');
      stage.style.setProperty('max-height','none','important');
      stage.style.setProperty('aspect-ratio',w+' / '+h,'important');
      stage.style.setProperty('overflow','visible','important');
      stage.style.setProperty('clip-path','none','important');
      if(parent)parent.style.setProperty('overflow','visible','important');
      const card=parent&&parent.parentElement;
      if(card)card.style.setProperty('overflow','visible','important');
      stage.querySelectorAll('img.ad-slot-image').forEach(image=>{
        image.style.setProperty('object-fit','contain','important');
        image.style.setProperty('object-position','center','important');
        image.style.setProperty('max-height','none','important');
        image.style.setProperty('max-width','100%','important');
      });
    };
    appliquer();
    if(!stage.__hesedNaturalRatioObserver&&typeof ResizeObserver==='function'){
      const observer=new ResizeObserver(appliquer);
      observer.observe(stage.parentElement||stage);
      stage.__hesedNaturalRatioObserver=observer;
    }
  }

  function createAdLoader(){
    const loader=document.createElement('div');
    loader.className='hesed-ad-loader';
    loader.setAttribute('role','status');
    loader.setAttribute('aria-label','Chargement de l’image publicitaire');
    loader.innerHTML='<svg class="hesed-ad-loader-svg" viewBox="0 0 64 64" role="presentation" aria-hidden="true"><circle class="hesed-loader-track" cx="32" cy="32" r="24"></circle><circle class="hesed-loader-arc" cx="32" cy="32" r="24"></circle><path class="hesed-loader-spark" d="M32 17v30M17 32h30"></path><circle class="hesed-loader-dot" cx="32" cy="8" r="3"></circle></svg><span class="hesed-ad-loader-caption">Chargement de la publicité</span>';
    return loader;
  }

  function makeSlide(row,slot){
    const card=document.createElement('article');
    card.className='ad-slot-card';

    const media=document.createElement('div');
    media.className='ad-media';
    media.setAttribute('aria-label','Image publicitaire');
    media.setAttribute('role','group');
    media.setAttribute('aria-roledescription','carrousel');
    media.style.touchAction='pan-y';

    let startX=0,startY=0,tracking=false;
    media.addEventListener('pointerdown',e=>{
      if(e.target.closest('button'))return;
      startX=e.clientX;startY=e.clientY;tracking=true;
    },{passive:true});
    media.addEventListener('pointerup',e=>{
      if(!tracking)return;
      tracking=false;
      const dx=e.clientX-startX,dy=e.clientY-startY;
      if(Math.abs(dx)<42||Math.abs(dx)<Math.abs(dy)*1.25)return;
      stepSlot(slot,dx<0?1:-1);
    },{passive:true});
    media.addEventListener('pointercancel',()=>{tracking=false;},{passive:true});

    const stage=document.createElement('div');
    stage.className='hesed-ad-image-stage is-loading';
    stage.appendChild(createAdLoader());

    const img=document.createElement('img');
    img.className='ad-slot-image hesed-ad-image-current';
    img.alt=String(row.alt_text||'Publicité Hesed');
    img.loading='eager';
    img.decoding='async';
    img.draggable=false;
    img.addEventListener('load',()=>{
      appliquerDimensionsNaturelles(stage,img.naturalWidth,img.naturalHeight);
      if(img.naturalWidth>0&&img.naturalHeight>0){
        stage.style.setProperty('--hesed-ad-image-ratio',`${img.naturalWidth} / ${img.naturalHeight}`);
      }
      img.dataset.naturalWidth=String(img.naturalWidth||0);
      img.dataset.naturalHeight=String(img.naturalHeight||0);
      img.dataset.imageReady='true';
      img.classList.add('is-loaded');
      stage.classList.remove('is-loading','is-transitioning');
      stage.querySelector('.hesed-ad-loader')?.remove();
    },{once:true});
    img.addEventListener('error',()=>{
      stage.classList.remove('is-loading');
      stage.classList.add('has-error');
      const loader=stage.querySelector('.hesed-ad-loader');
      if(loader)loader.innerHTML='<span class="hesed-ad-loader-error">Image momentanément indisponible</span>';
    },{once:true});
    img.src=safeUrl(row.image_url);

    stage.appendChild(img);
    media.appendChild(stage);
    card.appendChild(media);
    setCampaignText(card,row);
    return card;
  }

  function animateTo(slot,row){
    const card=slot.querySelector('.ad-slot-card');
    const media=card&&card.querySelector('.ad-media');
    const stage=media&&media.querySelector('.hesed-ad-image-stage');
    const current=stage&&stage.querySelector('img.ad-slot-image');
    if(!card||!media||!stage||!current){
      slot.replaceChildren(makeSlide(row,slot));
      return;
    }

    const imageUrl=safeUrl(row.image_url);
    if(!imageUrl)return;
    const preloader=new Image();
    preloader.decoding='async';
    stage.classList.add('is-loading','is-transitioning');
    let loader=stage.querySelector('.hesed-ad-loader');
    if(!loader){loader=createAdLoader();stage.appendChild(loader);}
    preloader.onload=async()=>{
      appliquerDimensionsNaturelles(stage,preloader.naturalWidth,preloader.naturalHeight);
      try{if(typeof preloader.decode==='function')await preloader.decode();}catch(_){}
      if(!stage.isConnected)return;
      stage.classList.remove('has-error');
      const next=document.createElement('img');
      next.className='ad-slot-image hesed-ad-image-next';
      next.alt=String(row.alt_text||'Publicité Hesed');
      next.draggable=false;
      next.decoding='async';
      stage.appendChild(next);
      next.addEventListener('load',()=>{
        appliquerDimensionsNaturelles(stage,next.naturalWidth,next.naturalHeight);
        if(next.naturalWidth>0&&next.naturalHeight>0){
          stage.style.setProperty('--hesed-ad-image-ratio',`${next.naturalWidth} / ${next.naturalHeight}`);
        }
        stage.classList.remove('is-loading','is-transitioning');
        stage.querySelector('.hesed-ad-loader')?.remove();
        requestAnimationFrame(()=>{
          next.classList.add('is-visible');
          current.classList.add('is-fading');
        });
        window.setTimeout(()=>{
          if(!stage.isConnected)return;
          current.remove();
          next.classList.remove('hesed-ad-image-next','is-visible');
          next.classList.add('hesed-ad-image-current','is-loaded');
          next.dataset.imageReady='true';
        },620);
      },{once:true});
      next.src=imageUrl;
    };
    preloader.onerror=()=>{
      if(!stage.isConnected)return;
      stage.classList.remove('is-loading');
      stage.classList.add('has-error');
      const status=stage.querySelector('.hesed-ad-loader');
      if(status)status.innerHTML='<span class="hesed-ad-loader-error">Impossible de charger cette image</span>';
    };
    preloader.src=imageUrl;
    setCampaignText(card,row);
  }
  function renderActions(slot,slides,index){
    let actions=slot.querySelector('.ad-slot-user-actions');
    if(!actions){
      actions=document.createElement('div');
      actions.className='ad-slot-user-actions';
      const interested=document.createElement('button');
      interested.type='button';interested.className='ad-action-interested';interested.textContent='Intéressé';
      const ignore=document.createElement('button');
      ignore.type='button';ignore.className='ad-action-ignore';ignore.textContent='Ignorer';
      const hide=document.createElement('button');
      hide.type='button';hide.className='ad-action-hide';hide.textContent='Masquer';
      interested.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const item=(window.__hesedPublicitesAssignments||[]).find(x=>x.slot===slot);if(item){const href=safeUrl(item.slides[item.index].link_url);if(href)window.open(href,'_blank','noopener,noreferrer');}});
      ignore.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stepSlot(slot,1);});
      hide.addEventListener('click',e=>{
        e.preventDefault();e.stopPropagation();
        const item=(window.__hesedPublicitesAssignments||[]).find(x=>x.slot===slot);
        if(!item)return;
        hideCampaign(item.slides);
        item.slot.replaceChildren();item.slot.hidden=true;item.hidden=true;
      });
      actions.append(interested,ignore,hide);
    }
    const card=slot.querySelector('.ad-slot-card');
    if(card&&actions.parentElement!==card)card.appendChild(actions);
    const row=slides[index];
    actions.querySelector('.ad-action-interested').disabled=!safeUrl(row&&row.link_url);
    actions.querySelector('.ad-action-ignore').hidden=slides.length<2;
  }
  function renderSlot(slot,slides,index){
    if(!slides.length){slot.replaceChildren();slot.hidden=true;return;}
    slot.hidden=false;
    const normalized=((index%slides.length)+slides.length)%slides.length;
    const existing=slot.querySelector('.ad-slot-card');
    if(existing&&Number(slot.dataset.pubIndex)!==normalized)animateTo(slot,slides[normalized]);
    else if(!existing)slot.replaceChildren(makeSlide(slides[normalized],slot));
    slot.dataset.pubIndex=String(normalized);
    let controls=slot.querySelector('.hesed-ad-nav');
    let dots=slot.querySelector('.ad-slot-dots');
    if(slides.length>1){
      if(!controls){
        controls=document.createElement('div');
        controls.className='hesed-ad-nav';
        controls.setAttribute('role','group');
        controls.setAttribute('aria-label','Navigation des publicités');
        const prev=document.createElement('button');
        prev.type='button';prev.className='hesed-ad-nav-prev';
        prev.setAttribute('aria-label','Publicité précédente');prev.textContent='‹';
        const next=document.createElement('button');
        next.type='button';next.className='hesed-ad-nav-next';
        next.setAttribute('aria-label','Publicité suivante');next.textContent='›';
        prev.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stepSlot(slot,-1);});
        next.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stepSlot(slot,1);});
        controls.append(prev,next);
        const media=slot.querySelector('.ad-slot-card .ad-media');
        if(media)media.appendChild(controls);
      }
      if(!dots){dots=document.createElement('div');dots.className='ad-slot-dots';}
      const card=slot.querySelector('.ad-slot-card');
      const media=card&&card.querySelector('.ad-media');
      if(media&&media.nextSibling!==dots)media.after(dots);
      dots.replaceChildren();
      slides.forEach((_,i)=>{
        const dot=document.createElement('button');dot.type='button';
        if(i===normalized)dot.classList.add('is-active');
        dot.setAttribute('aria-label','Afficher la publicité '+(i+1));
        dot.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();goToSlot(slot,i);});
        dots.appendChild(dot);
      });
    }else{if(controls)controls.remove();if(dots)dots.remove();}
    renderActions(slot,slides,normalized);
  }
  function stepSlot(slot,delta){
    const item=(window.__hesedPublicitesAssignments||[]).find(x=>x.slot===slot);
    if(!item||item.slides.length<2)return;
    item.index=(item.index+delta+item.slides.length)%item.slides.length;
    renderSlot(slot,item.slides,item.index);
  }
  function goToSlot(slot,index){
    const item=(window.__hesedPublicitesAssignments||[]).find(x=>x.slot===slot);
    if(!item||index<0||index>=item.slides.length)return;
    item.index=index;renderSlot(slot,item.slides,index);
  }
  async function chargerAnnoncesActives(options){
    const force=!!(options&&options.force);
    if(window.__hesedPublicitesLoading&&!force)return window.__hesedPublicitesLoading;
    const run=++generation;
    const task=(async()=>{
      const all=slots();
      if(!all.length)return [];
      if(typeof SUPABASE_URL==='undefined'||!SUPABASE_URL||typeof SUPABASE_ANON_KEY==='undefined'||!SUPABASE_ANON_KEY){
        all.forEach(s=>{s.hidden=true;});
        return [];
      }
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),9000);
      try{
        const headers=(typeof HEADERS!=='undefined'&&HEADERS)?HEADERS:{'apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+SUPABASE_ANON_KEY};
        const url=SUPABASE_URL+'/rest/v1/'+TABLE+'?select=id,carousel_id,slide_order,image_url,alt_text,link_url,description,active,updated_at&active=eq.true&order=updated_at.desc,slide_order.asc';
        const paidUrl=SUPABASE_URL+'/rest/v1/hesed_ad_campaigns?select=id,position,title,image_url,target_url,description,starts_at,ends_at,status&status=eq.approved&starts_at=lte.'+encodeURIComponent(new Date().toISOString())+'&ends_at=gt.'+encodeURIComponent(new Date().toISOString())+'&order=starts_at.asc';
        const [response,paidResponse]=await Promise.all([
          fetch(url,{headers,cache:'no-store',signal:controller.signal}),
          fetch(paidUrl,{headers,cache:'no-store',signal:controller.signal}).catch(()=>null)
        ]);
        if(!response.ok)throw new Error('Publicites HTTP '+response.status);
        const rows=await response.json();
        const paidRows=paidResponse&&paidResponse.ok?await paidResponse.json():[];
        if(run!==generation)return rows;
        const paidSlides=(Array.isArray(paidRows)?paidRows:[]).map(item=>({
          id:'paid-'+item.id,carousel_id:'paid-'+item.id,slide_order:0,image_url:item.image_url,
          alt_text:item.title||'Campagne sponsorisée',link_url:item.target_url,description:item.description,
          active:true,updated_at:item.starts_at||item.ends_at,hesed_paid_position:item.position
        }));
        const paidGroups=groupRows(paidSlides);
        const regularGroups=groupRows(rows);
        // Toutes les variantes sont prêtes avant la première interaction tactile.
        prechargerImagesAlternance([...paidGroups,...regularGroups]);
        const paidByPosition={
          top:paidGroups.filter(group=>group[0]?.hesed_paid_position==='top'),
          bottom:paidGroups.filter(group=>group[0]?.hesed_paid_position==='bottom')
        };
        const cursors={top:0,bottom:0};
        const assignments=all.map((slot,i)=>{
          const position=/-2$/.test(slot.id)?'bottom':'top';
          const selected=paidByPosition[position];
          const slides=selected.length
            ? selected[cursors[position]++%selected.length]
            : (regularGroups.length?regularGroups[i%regularGroups.length]:[]);
          return {slot,slides,index:0};
        });
        assignments.forEach(item=>renderSlot(item.slot,item.slides,0));
        window.__hesedPublicitesAssignments=assignments;
        return {public:rows,paid:paidRows};
      }catch(error){
        console.warn('[Hesed publicités] Chargement public indisponible :',error);
        if(run===generation)all.forEach(s=>{s.replaceChildren();s.hidden=true;});
        return [];
      }finally{clearTimeout(timeout);}
    })();
    window.__hesedPublicitesLoading=task;
    try{return await task;}finally{if(window.__hesedPublicitesLoading===task)window.__hesedPublicitesLoading=null;}
  }
  window.chargerAnnoncesActives=chargerAnnoncesActives;
  window.remplirEmplacementPub=function(slot,slides,index){if(slot)renderSlot(slot,slides||[],index||0);};
  window.peuplerEmplacementsPublicitaires=function(){return chargerAnnoncesActives({force:true});};
  function preparerChargementPublicites(){
    slots().forEach(slot=>{
      if(slot.querySelector('.ad-slot-card'))return;
      slot.hidden=false;
      const card=document.createElement('article');card.className='ad-slot-card ad-slot-card-loading';
      const media=document.createElement('div');media.className='ad-media';
      const stage=document.createElement('div');stage.className='hesed-ad-image-stage is-loading hesed-ad-initial-loader';
      stage.appendChild(createAdLoader());media.appendChild(stage);card.appendChild(media);slot.replaceChildren(card);
    });
  }
  function boot(){installActionStyles();preparerChargementPublicites();chargerAnnoncesActives();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();