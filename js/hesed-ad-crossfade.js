/* Hesed Archives — affichage public des campagnes publicitaires.
   Source unique : table Supabase Publicites, lecture publique (RLS).
   Aucun accès en écriture et aucune modification des campagnes. */
(function(){
  'use strict';
  const TABLE='Publicites';
  const INTERVAL=5200;
  const slots=()=>Array.from(document.querySelectorAll('.ad-slot[id^="ad-"]'));
  let timer=null;
  let generation=0;

  function safeUrl(value){
    try{const u=new URL(String(value||''),location.href);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch(_){return '';}
  }
  function groupRows(rows){
    const map=new Map();
    (Array.isArray(rows)?rows:[]).forEach(row=>{
      if(row.active!==true||!row.image_url)return;
      const key=String(row.carousel_id||('single-'+row.id));
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(row);
    });
    return Array.from(map.values()).map(items=>items.sort((a,b)=>(Number(a.slide_order)||0)-(Number(b.slide_order)||0)||Number(a.id)-Number(b.id)));
  }
  function makeSlide(row){
    const card=document.createElement('article');
    card.className='ad-card';
    const href=safeUrl(row.link_url);
    const media=href?document.createElement('a'):document.createElement('div');
    if(href){media.href=href;media.target='_blank';media.rel='noopener noreferrer';media.setAttribute('aria-label',row.alt_text||'Ouvrir la publicité');}
    media.className='ad-media';
    const img=document.createElement('img');
    img.src=safeUrl(row.image_url);
    img.alt=String(row.alt_text||'Publicité Hesed');
    img.loading='lazy';img.decoding='async';
    media.appendChild(img);card.appendChild(media);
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
  function renderSlot(slot,slides,index){
    if(!slides.length){slot.replaceChildren();slot.hidden=true;return;}
    slot.hidden=false;
    const current=slides[index%slides.length];
    const next=makeSlide(current);
    next.classList.add('ad-public-slide','is-active');
    slot.replaceChildren(next);
    slot.dataset.pubIndex=String(index%slides.length);
  }
  function startRotation(assignments){
    if(timer)clearInterval(timer);
    if(!assignments.some(x=>x.slides.length>1))return;
    timer=setInterval(()=>{
      assignments.forEach(item=>{
        if(item.slides.length<2)return;
        item.index=(item.index+1)%item.slides.length;
        renderSlot(item.slot,item.slides,item.index);
      });
    },INTERVAL);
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
        startRotation(assignments);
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
  function boot(){chargerAnnoncesActives();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!timer)chargerAnnoncesActives();});
})();