/* Hesed — sauvegardes PDF choisies par l'utilisateur. */
(function(){
  'use strict';
  if(window.HesedOffline)return;
  var CACHE_NAME='hesed-documents-offline-v1',DB_NAME='hesed-offline-documents-v1',STORE='documents',dbPromise=null;
  function ouvrirDb(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise(function(resolve,reject){
      if(!('indexedDB' in window)){reject(new Error('Le stockage local n’est pas disponible.'));return;}
      var req=indexedDB.open(DB_NAME,1);
      req.onupgradeneeded=function(){var db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'url'});};
      req.onsuccess=function(){resolve(req.result);};
      req.onerror=function(){reject(req.error||new Error('Impossible d’ouvrir le stockage local.'));};
    });return dbPromise;
  }
  function tx(mode,action){return ouvrirDb().then(function(db){return new Promise(function(resolve,reject){
    var t=db.transaction(STORE,mode),s=t.objectStore(STORE),value;
    try{value=action(s);}catch(e){reject(e);return;}
    t.oncomplete=function(){resolve(value);};t.onerror=function(){reject(t.error||new Error('Échec du stockage local.'));};t.onabort=function(){reject(t.error||new Error('Opération locale annulée.'));};
  });});}
  function tous(){return ouvrirDb().then(function(db){return new Promise(function(resolve,reject){
    var r=db.transaction(STORE,'readonly').objectStore(STORE).getAll();
    r.onsuccess=function(){resolve((r.result||[]).sort(function(a,b){return (b.savedAt||0)-(a.savedAt||0);}));};r.onerror=function(){reject(r.error);};
  });});}
  function lire(url){return ouvrirDb().then(function(db){return new Promise(function(resolve,reject){
    var r=db.transaction(STORE,'readonly').objectStore(STORE).get(url);r.onsuccess=function(){resolve(r.result||null);};r.onerror=function(){reject(r.error);};
  });});}
  function urlDoc(doc){try{return new URL(String(doc&&doc.Fichier_url||'').trim(),location.href).href;}catch(e){return '';}}
  function taille(n){n=Number(n)||0;if(n<1024)return n+' o';if(n<1048576)return (n/1024).toFixed(0)+' Ko';return (n/1048576).toFixed(1).replace('.',',')+' Mo';}
  function toast(m){if(typeof window.showToast==='function')window.showToast(m);else if(typeof window.afficherNotification==='function')window.afficherNotification(m);else console.info('[Hesed hors ligne]',m);}
  function boutonEtat(btn,state){if(!btn)return;btn.disabled=state==='loading';btn.dataset.offlineState=state;var l=btn.querySelector('[data-offline-label]');if(l)l.textContent=state==='loading'?'Enregistrement…':state==='saved'?'Disponible hors ligne':'Sauvegarder hors ligne';}
  async function sauvegarder(doc,btn){
    var url=urlDoc(doc);if(!url)throw new Error('Le fichier de ce document est introuvable.');
    if(!('caches' in window))throw new Error('Le stockage hors ligne n’est pas pris en charge.');
    if(!navigator.onLine)throw new Error('Reconnectez-vous pour enregistrer ce document.');
    boutonEtat(btn,'loading');
    try{
      var ancien=await lire(url),cache=await caches.open(CACHE_NAME);
      if(ancien&&await cache.match(url)){boutonEtat(btn,'saved');return ancien;}
      var response=await fetch(url,{method:'GET',cache:'no-store'});
      if(!response.ok)throw new Error('Le serveur a refusé le fichier (HTTP '+response.status+').');
      var type=response.headers.get('content-type')||'';
      if(/text\/html|application\/json/i.test(type))throw new Error('Le lien ne renvoie pas un fichier PDF.');
      var blob=await response.blob();if(!blob.size)throw new Error('Le fichier reçu est vide.');
      if(navigator.storage&&navigator.storage.estimate){
        var estimate=await navigator.storage.estimate(),free=(estimate.quota||0)-(estimate.usage||0);
        if(estimate.quota&&free<blob.size*1.1+5*1024*1024)throw new Error('Espace insuffisant sur cet appareil. Libérez du stockage puis réessayez.');
      }
      if(navigator.storage&&navigator.storage.persist){try{await navigator.storage.persist();}catch(e){}}
      await cache.put(url,new Response(blob,{status:200,headers:{'Content-Type':type||'application/pdf','Content-Length':String(blob.size),'Cache-Control':'no-store','X-Hesed-Offline':'1'}}));
      var record={url:url,id:String(doc.id||''),title:String(doc.Titre||doc.title||'Document sans titre').slice(0,240),author:String(doc.Auteur||''),category:String(doc['Catégorie']||doc.Genre||''),size:blob.size,savedAt:Date.now()};
      try{await tx('readwrite',function(s){s.put(record);});}catch(e){await cache.delete(url);throw e;}
      boutonEtat(btn,'saved');return record;
    }catch(e){boutonEtat(btn,'ready');throw e;}
  }
  async function supprimer(url){var c=await caches.open(CACHE_NAME);await c.delete(url);await tx('readwrite',function(s){s.delete(url);});}
  async function actualiser(){
    var list=document.getElementById('hesedOfflineList'),count=document.getElementById('hesedOfflineCount'),panelCount=document.getElementById('hesedOfflineCountPanel'),total=document.getElementById('hesedOfflineSize');
    if(!list)return;list.innerHTML='<div class="personal-empty">Chargement des documents hors ligne…</div>';
    try{
      var docs=await tous(),cache=await caches.open(CACHE_NAME),valides=[];
      for(var i=0;i<docs.length;i++){if(await cache.match(docs[i].url))valides.push(docs[i]);else await tx('readwrite',function(s){s.delete(docs[i].url);});}
      if(count)count.textContent=String(valides.length);if(panelCount)panelCount.textContent=String(valides.length);
      if(total)total.textContent=taille(valides.reduce(function(n,d){return n+(Number(d.size)||0);},0));
      list.innerHTML='';
      if(!valides.length){list.innerHTML='<div class="personal-empty">Aucun document sauvegardé. Ouvrez le menu d’un PDF et choisissez « Sauvegarder hors ligne » pour le retrouver ici.</div>';return;}
      valides.forEach(function(meta){
        var row=document.createElement('article');row.className='doc-row hesed-offline-row';
        var info=document.createElement('div');info.className='info';
        var cover=document.createElement('div');cover.className='personal-doc-cover icon-wrap';cover.textContent='PDF';
        var main=document.createElement('div');main.className='doc-main-info';
        var title=document.createElement('div');title.className='titre';title.textContent=meta.title;
        var sub=document.createElement('div');sub.className='meta';sub.textContent='Disponible sur cet appareil · '+taille(meta.size);
        main.append(title,sub);info.append(cover,main);
        var actions=document.createElement('div');actions.className='hesed-offline-actions';
        var open=document.createElement('button');open.type='button';open.textContent='Ouvrir';
        open.addEventListener('click',function(){var doc={id:meta.id,Titre:meta.title,Auteur:meta.author,'Catégorie':meta.category,Fichier_url:meta.url};if(typeof window.ouvrirLecteurPDF==='function')window.ouvrirLecteurPDF(doc);else window.open(meta.url,'_blank','noopener');});
        var remove=document.createElement('button');remove.type='button';remove.className='hesed-offline-remove';remove.textContent='Supprimer';
        remove.addEventListener('click',async function(){remove.disabled=true;remove.textContent='Suppression…';try{await supprimer(meta.url);await actualiser();}catch(e){remove.disabled=false;remove.textContent='Supprimer';toast(e.message);}});
        actions.append(open,remove);row.append(info,actions);list.appendChild(row);
      });
    }catch(e){list.innerHTML='<div class="personal-empty">Le stockage hors ligne est momentanément indisponible. Réessayez après avoir actualisé l’application.</div>';console.warn('[Hesed hors ligne]',e);}
  }
  async function estSauvegarde(url){try{var absolute=new URL(String(url||''),location.href).href,c=await caches.open(CACHE_NAME);return !!(await c.match(absolute));}catch(e){return false;}}
  document.addEventListener('click',async function(event){
    var btn=event.target.closest&&event.target.closest('[data-save-offline]');if(!btn)return;
    event.preventDefault();
    var row=btn.closest('.doc-row,.aurore-personal-document-row'),doc=row&&(row._auroreDocument||row.__auroreDocumentCouverture);
    if(!doc){toast('Impossible d’identifier ce document.');return;}
    try{await sauvegarder(doc,btn);toast('Document disponible hors ligne sur cet appareil.');actualiser();}catch(e){boutonEtat(btn,'ready');toast(e.message||'La sauvegarde a échoué.');}
  },true);
  window.HesedOffline={save:sauvegarder,remove:supprimer,list:tous,isSaved:estSauvegarde,refresh:actualiser,formatSize:taille};
  document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-personal-tab="offline"]'))actualiser();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',actualiser);else actualiser();
})();