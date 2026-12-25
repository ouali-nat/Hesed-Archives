/* Hesed Archives — affichage public des campagnes publicitaires.
   Source unique : table Supabase Publicites, lecture publique (RLS).
   Aucun accès en écriture et aucune modification des campagnes. */
(function(){
  'use strict';
  const TABLE='Publicites';
  const slots=()=>Array.from(document.querySelectorAll('.ad-slot[id^="ad-"]'));
  function installActionStyles(){
    if(document.getElementById('hesed-ad-user-actions-style'))return;
    const style=document.createElement('style');
    style.id='hesed-ad-user-actions-style';
    style.textContent='.ad-slot{position:relative;min-width:0}.ad-slot-card{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:0!important;outline:0!important;box-shadow:none!important;border-radius:18px;background:var(--surface-color,var(--papier,#15121e))}.ad-slot-card .ad-media{position:relative;display:block;width:100%;overflow:hidden;border:0!important;outline:0!important;border-radius:18px 18px 0 0;background:transparent}.ad-slot-card .hesed-ad-image-stage{position:relative;width:100%;height:clamp(220px,78vw,560px);max-height:560px;aspect-ratio:1/1;display:block;overflow:hidden;background:transparent;border:0!important;outline:0!important}.ad-slot-card .hesed-ad-image-stage img{position:absolute;inset:0;display:block;width:100%;height:100%;max-height:none;object-fit:contain;object-position:center;border:0!important;outline:0!important}.ad-slot-card .hesed-ad-image-current{opacity:1}.ad-slot-card .hesed-ad-image-current-in{z-index:2;animation:hesedAdFadeIn .42s ease both}.ad-slot-card .hesed-ad-image-fade-out{z-index:1;animation:hesedAdFadeOut .42s ease both}.ad-slot-card .ad-content{padding:10px 12px 12px;min-width:0}.ad-slot-card .ad-title{margin:0 0 5px}.ad-slot-card .ad-description{margin:0;line-height:1.45}.ad-slot-carousel-controls{position:absolute;z-index:5;inset:0 0 auto;height:clamp(220px,78vw,560px);max-height:560px;pointer-events:none}.ad-slot-carousel-controls button{position:absolute;top:50%;transform:translateY(-50%);width:42px;height:42px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.22);border-radius:50%;background:rgba(24,20,34,.72);color:#fff;font:500 28px/1 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.2);backdrop-filter:blur(8px);pointer-events:auto;cursor:pointer}.ad-slot-carousel-controls button:first-child{left:12px}.ad-slot-carousel-controls button:nth-child(2){right:12px}.ad-slot-carousel-controls span{position:absolute;right:12px;bottom:10px;padding:4px 8px;border-radius:20px;background:rgba(20,17,29,.72);color:#fff;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none}.ad-slot-dots{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;padding:12px 8px 8px;box-sizing:border-box}.ad-slot-dots button{width:7px;height:7px;min-width:7px;padding:0;border:0;border-radius:50%;background:rgba(150,145,170,.45);transition:width .22s ease,background .22s ease,transform .22s ease;cursor:pointer}.ad-slot-dots button.is-active{width:22px;background:var(--theme-primary,#8bd20d);border-radius:8px}.ad-slot-user-actions{display:flex;align-items:center;justify-content:space-between;gap:7px;width:100%;margin:8px 0 2px}.ad-slot-user-actions button{flex:1;min-width:0;min-height:36px;padding:7px 9px;border:1px solid var(--border-color,rgba(127,127,127,.28));border-radius:10px;background:var(--surface-color,var(--papier,transparent));color:var(--text-color,var(--texte,inherit));font:600 12px/1.2 system-ui,sans-serif;cursor:pointer}.ad-slot-user-actions .ad-action-interested{background:var(--theme-primary,#7048d8);border-color:var(--theme-primary,#7048d8);color:#fff}.ad-slot-user-actions button:disabled{opacity:.45;cursor:not-allowed}.ad-slot-user-actions button[hidden]{display:none!important}@keyframes hesedAdFadeIn{from{opacity:0;transform:scale(1.012)}to{opacity:1;transform:scale(1)}}@keyframes hesedAdFadeOut{from{opacity:1}to{opacity:0}}@media(prefers-reduced-motion:reduce){.ad-slot-card .hesed-ad-image-current-in,.ad-slot-card .hesed-ad-image-fade-out{animation-duration:.01ms}}@media(max-width:380px){.ad-slot-user-actions{gap:5px}.ad-slot-user-actions button{padding:7px 5px;font-size:11px}.ad-slot-carousel-controls button{width:36px;height:36px}}';
    document.head.appendChild(style);
  }
  let generation=0;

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
  function makeSlide(row){
    const card=document.createElement('article');
    card.className='ad-slot-card';
    // L'image est strictement passive : aucun lien, aucune navigation au toucher.
    const media=document.createElement('div');
    media.className='ad-media';
    media.setAttribute('aria-label','Image publicitaire');
    media.setAttribute('role','group');
    media.setAttribute('aria-roledescription','carrousel');
    media.style.touchAction='pan-y';
    if(!media.dataset.swipeBound){
      let startX=0,startY=0,tracking=false;
      media.addEventListener('pointerdown',e=>{
        if(e.target.closest('button'))return;
        startX=e.clientX;startY=e.clientY;tracking=true;
      },{passive:true});
      media.addEventListener('pointerup',e=>{
        if(!tracking)return;tracking=false;
        const dx=e.clientX-startX,dy=e.clientY-startY;
        if(Math.abs(dx)<42||Math.abs(dx)<Math.abs(dy)*1.25)return;
        stepSlot(slot,dx<0?1:-1);
      },{passive:true});
      media.addEventListener('pointercancel',()=>{tracking=false;},{passive:true});
      media.dataset.swipeBound='1';
    }
    const stage=document.createElement('div');
    stage.className='hesed-ad-image-stage';
    const img=document.createElement('img');
    img.className='hesed-ad-image-current';
    img.src=safeUrl(row.image_url);
    img.alt=String(row.alt_text||'Publicité Hesed');
    img.loading='eager';img.decoding='async';
    stage.appendChild(img);
    media.appendChild(stage);card.appendChild(media);
    const title=String(row.alt_text||'').trim();
    const description=String(row.description||'').trim();
    if(title||description){
      const info=document.createElement('div');info.className='ad-content';
      if(title){const h=document.createElement('h3');h.className='ad-title';h.textContent=title;info.appendChild(h);}
      if(description){const p=document.createElement('p');p.className='ad-description';p.textContent=description;info.appendChild(p);}
      card.appendChild(info);
    }
    return card;
  }
  function animateTo(slot,row){
    const card=slot.querySelector('.ad-slot-card');
    const stage=card&&card.querySelector('.hesed-ad-image-stage');
    const current=stage&&stage.querySelector('.hesed-ad-image-current');
    if(!card||!stage||!current){slot.replaceChildren(makeSlide(row));return;}
    const next=document.createElement('img');
    next.className='hesed-ad-image-current hesed-ad-image-current-in';
    next.alt=String(row.alt_text||'Publicité Hesed');
    next.loading='eager';next.decoding='async';
    const old=current.cloneNode(false);
    old.className='hesed-ad-image-old hesed-ad-image-fade-out';
    old.src=current.currentSrc||current.src;old.alt='';
    const imageUrl=safeUrl(row.image_url);
    const preloader=new Image();
    preloader.decoding='async';
    preloader.onload=()=>{
      next.src=imageUrl;
      stage.replaceChildren(old,next);
      next.addEventListener('animationend',()=>{
        stage.replaceChildren(next);
        next.className='hesed-ad-image-current';
      },{once:true});
    };
    preloader.onerror=()=>{next.src=imageUrl;stage.replaceChildren(old,next);};
    preloader.src=imageUrl;
    // Le changement de diapositive ne transforme jamais l'image en lien cliquable.
    const info=card.querySelector('.ad-content');
    if(info){
      const title=info.querySelector('.ad-title');
      const description=info.querySelector('.ad-description');
      if(title)title.textContent=String(row.alt_text||'');
      if(description)description.textContent=String(row.description||'');
    }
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
    else if(!existing)slot.replaceChildren(makeSlide(slides[normalized]));
    slot.dataset.pubIndex=String(normalized);
    let controls=slot.querySelector('.ad-slot-carousel-controls');
    let dots=slot.querySelector('.ad-slot-dots');
    if(slides.length>1){
      if(!controls){
        controls=document.createElement('div');
        controls.className='ad-slot-carousel-controls';
        const prev=document.createElement('button');prev.type='button';prev.setAttribute('aria-label','Publicité précédente');prev.textContent='‹';
        const next=document.createElement('button');next.type='button';next.setAttribute('aria-label','Publicité suivante');next.textContent='›';
        prev.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stepSlot(slot,-1);});
        next.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();stepSlot(slot,1);});
        controls.append(prev,next);slot.querySelector('.ad-slot-card .ad-media').appendChild(controls);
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
        const response=await fetch(url,{headers,cache:'no-store',signal:controller.signal});
        if(!response.ok)throw new Error('Publicites HTTP '+response.status);
        const rows=await response.json();
        if(run!==generation)return rows;
        const campaigns=groupRows(rows);
        const assignments=all.map((slot,i)=>({slot,slides:campaigns.length?campaigns[i%campaigns.length]:[],index:0}));
        assignments.forEach(item=>renderSlot(item.slot,item.slides,0));
        window.__hesedPublicitesAssignments=assignments;
        return rows;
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
  function boot(){installActionStyles();chargerAnnoncesActives();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();