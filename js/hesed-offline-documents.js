/* Hesed — gestion des documents conservés hors ligne. */
(function(){
'use strict';
if(window.HesedOffline)return;
var CACHE='hesed-documents-offline-v1',DB='hesed-offline-documents-v1',STORE='documents',dbPromise=null,urls=new Map(),active=null;
function db(){if(dbPromise)return dbPromise;dbPromise=new Promise(function(ok,no){if(!('indexedDB'in window)){no(Error('Stockage local indisponible.'));return;}var r=indexedDB.open(DB,1);r.onupgradeneeded=function(){if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE,{keyPath:'url'});};r.onsuccess=function(){ok(r.result);};r.onerror=function(){no(r.error);};});return dbPromise;}
function tx(mode,fn){return db().then(function(d){return new Promise(function(ok,no){var t=d.transaction(STORE,mode),v;try{v=fn(t.objectStore(STORE));}catch(e){no(e);return;}t.oncomplete=function(){ok(v);};t.onerror=function(){no(t.error);};t.onabort=function(){no(t.error||Error('Opération annulée'));};});});}
function all(){return db().then(function(d){return new Promise(function(ok,no){var r=d.transaction(STORE,'readonly').objectStore(STORE).getAll();r.onsuccess=function(){ok((r.result||[]).sort((a,b)=>(b.savedAt||0)-(a.savedAt||0)));};r.onerror=function(){no(r.error);};});});}
function get(url){return db().then(function(d){return new Promise(function(ok,no){var r=d.transaction(STORE,'readonly').objectStore(STORE).get(url);r.onsuccess=function(){ok(r.result||null);};r.onerror=function(){no(r.error);};});});}
function urlOf(doc){try{return new URL(String(doc&&doc.Fichier_url||''),location.href).href;}catch(e){return '';}}
function size(n){n=Number(n)||0;return n<1024?n+' o':n<1048576?(n/1024).toFixed(0)+' Ko':(n/1048576).toFixed(1).replace('.',',')+' Mo';}
function toast(m){if(typeof window.showToast==='function')window.showToast(m);else if(typeof window.afficherNotification==='function')window.afficherNotification(m);else console.info('[Hesed hors ligne]',m);}
function buttonState(b,s){if(!b)return;b.disabled=s==='loading';b.dataset.offlineState=s;var l=b.querySelector('[data-offline-label]');if(l)l.textContent=s==='loading'?'Enregistrement…':s==='saved'?'Disponible hors ligne':'Sauvegarder hors ligne';}
function docData(d){var out={},keys=['id','Titre','Auteur','Catégorie','Genre','Type','Niveau','Classe','Filiere','Matière','Publie','Telechargement_autorise','Description','Date_creation'];keys.forEach(k=>{if(d&&d[k]!=null)out[k]=d[k];});return out;}
function progress(title,received,total,state,message){
 var h=document.getElementById('hesedOfflineTransfer');if(!h)return;if(state==='hide'){h.hidden=true;h.innerHTML='';return;}h.hidden=false;
 var pct=total>0?Math.min(100,Math.round(received/total*100)):0;
 h.innerHTML='<div class="hesed-offline-transfer-head"><span class="hesed-offline-spinner" aria-hidden="true"></span><div><strong></strong><small></small></div><b class="hesed-offline-percent"></b></div><div class="hesed-offline-progress"><i></i></div>';
 h.querySelector('strong').textContent=state==='done'?'Document sauvegardé':state==='error'?'Sauvegarde interrompue':'Mise hors ligne en cours';
 h.querySelector('small').textContent=message||title||'Préparation du document…';h.querySelector('.hesed-offline-percent').textContent=state==='error'?'!':total>0?pct+'%':'';
 var bar=h.querySelector('.hesed-offline-progress');if(total>0){bar.classList.remove('is-indeterminate');bar.querySelector('i').style.width=pct+'%';}else{bar.classList.add('is-indeterminate');bar.querySelector('i').style.width='38%';}
 h.classList.toggle('is-error',state==='error');h.classList.toggle('is-done',state==='done');
}
async function readStream(response,onProgress){var total=Number(response.headers.get('content-length')||0);if(!response.body||!response.body.getReader){var b=await response.blob();onProgress(b.size,total);return b;}var reader=response.body.getReader(),parts=[],n=0;while(true){var p=await reader.read();if(p.done)break;parts.push(p.value);n+=p.value.byteLength;onProgress(n,total);}return new Blob(parts,{type:response.headers.get('content-type')||'application/pdf'});}
async function save(doc,btn){
 var url=urlOf(doc);if(!url)throw Error('Fichier introuvable.');if(!('caches'in window))throw Error('Stockage hors ligne non pris en charge.');if(!navigator.onLine)throw Error('Reconnectez-vous pour sauvegarder ce document.');
 if(active)throw Error('Une autre sauvegarde est déjà en cours. Attendez sa fin.');buttonState(btn,'loading');active=url;progress(doc.Titre||'Document',0,0,'loading','Connexion au fichier…');
 try{
  var old=await get(url),cache=await caches.open(CACHE);if(old&&await cache.match(url)){buttonState(btn,'saved');progress('',1,1,'done','Déjà conservé sur cet appareil.');setTimeout(()=>progress('',0,0,'hide'),1800);return old;}
  if(navigator.storage&&navigator.storage.estimate){var q=await navigator.storage.estimate();if(q.quota&&(q.quota-q.usage)<5*1024*1024)throw Error('Espace insuffisant sur cet appareil. Libérez du stockage.');}
  if(navigator.storage&&navigator.storage.persist){try{await navigator.storage.persist();}catch(e){}}
  var res=await fetch(url,{method:'GET',cache:'no-store'});if(!res.ok)throw Error('Le serveur a refusé le fichier (HTTP '+res.status+').');
  var type=res.headers.get('content-type')||'';if(/text\/html|application\/json/i.test(type))throw Error('Le lien ne renvoie pas un PDF.');
  var blob=await readStream(res,(n,t)=>progress(doc.Titre||'Document',n,t,'loading',t>0?size(n)+' sur '+size(t):size(n)+' reçus'));
  if(!blob.size)throw Error('Le fichier reçu est vide.');
  if(navigator.storage&&navigator.storage.estimate){var q2=await navigator.storage.estimate();if(q2.quota&&(q2.quota-q2.usage)<blob.size+1024*1024)throw Error('Espace insuffisant pour conserver ce PDF.');}
  await cache.put(url,new Response(blob,{status:200,headers:{'Content-Type':type||'application/pdf','Content-Length':String(blob.size),'Cache-Control':'no-store','X-Hesed-Offline':'1'}}));
  var rec={url:url,id:String(doc.id||''),title:String(doc.Titre||doc.title||'Document sans titre'),author:String(doc.Auteur||''),category:String(doc['Catégorie']||doc.Genre||''),size:blob.size,savedAt:Date.now(),document:docData(doc)};
  try{await tx('readwrite',s=>s.put(rec));}catch(e){await cache.delete(url);throw e;}
  buttonState(btn,'saved');progress('',blob.size,blob.size,'done','Disponible hors ligne · '+size(blob.size));setTimeout(()=>{if(active===url){progress('',0,0,'hide');active=null;}},2200);return rec;
 }catch(e){buttonState(btn,'ready');progress('',0,0,'error',e.message||'La sauvegarde a échoué.');setTimeout(()=>{if(active===url){progress('',0,0,'hide');active=null;}},5000);throw e;}
}
async function localUrl(url){url=new URL(String(url||''),location.href).href;if(urls.has(url))return urls.get(url);var c=await caches.open(CACHE),r=await c.match(url);if(!r)return null;var u=URL.createObjectURL(await r.blob());urls.set(url,u);return u;}
async function openDoc(doc){var original=doc&&doc._hesedOriginalFichierUrl||urlOf(doc),u=await localUrl(original);if(!u)throw Error('Copie locale introuvable.');if(typeof window.ouvrirLecteurPDF!=='function')throw Error('Lecteur PDF indisponible.');window.ouvrirLecteurPDF(Object.assign({},doc,{Fichier_url:u,_hesedOriginalFichierUrl:original,_hesedOffline:true}));}
async function remove(url){url=new URL(String(url||''),location.href).href;var c=await caches.open(CACHE);await c.delete(url);await tx('readwrite',s=>s.delete(url));if(urls.has(url)){URL.revokeObjectURL(urls.get(url));urls.delete(url);}}
async function refresh(options){options=options||{};
 var list=document.getElementById('hesedOfflineList'),count=document.getElementById('hesedOfflineCount'),pc=document.getElementById('hesedOfflineCountPanel'),total=document.getElementById('hesedOfflineSize');if(!list)return;
 var lid=options.preserveView?null:(window.HesedLoading&&window.HesedLoading.show?window.HesedLoading.show(list,{variant:'rows',count:3,label:'Chargement des documents hors ligne'}):null);if(!lid&&!options.preserveView)list.innerHTML='<div class="personal-empty">Chargement des documents hors ligne…</div>';
 try{
  var docs=await all(),cache=await caches.open(CACHE),valid=[];
  for(var i=0;i<docs.length;i++){if(await cache.match(docs[i].url))valid.push(docs[i]);else await tx('readwrite',s=>s.delete(docs[i].url));}
  if(count)count.textContent=valid.length;if(pc)pc.textContent=valid.length;if(total)total.textContent=size(valid.reduce((n,d)=>n+(Number(d.size)||0),0));list.replaceChildren();
  if(!valid.length)list.innerHTML='<div class="personal-empty">Aucun document sauvegardé. Ouvrez le menu d’un PDF et choisissez « Sauvegarder hors ligne » pour le retrouver ici.</div>';
  else for(var j=0;j<valid.length;j++){
   var m=valid[j],blobUrl=await localUrl(m.url);
   if(!blobUrl)continue;
   var doc=Object.assign({},m.document||{},{id:m.id,Titre:m.title,Auteur:m.author,'Catégorie':m.category,Fichier_url:blobUrl,_hesedOriginalFichierUrl:m.url,_hesedOffline:true}),card;
   if(window.auroreCreerCarteDocumentBibliotheque){
    try{card=window.auroreCreerCarteDocumentBibliotheque(doc,{context:'Disponible hors ligne',offlineBlobUrl:blobUrl,offlineSizeLabel:size(m.size)});}catch(err){console.warn('[Hesed hors ligne] carte standard indisponible:',err);}
   }
   if(!card){
    card=document.createElement('article');card.className='doc-row hesed-offline-document hesed-offline-fallback';
    var info=document.createElement('div');info.className='hesed-offline-info';
    var title=document.createElement('strong');title.className='hesed-offline-title';title.textContent=m.title||'Document sans titre';
    var meta=document.createElement('span');meta.className='hesed-offline-meta';meta.textContent=[m.author,m.category,size(m.size)].filter(Boolean).join(' · ')||size(m.size);
    var actions=document.createElement('div');actions.className='hesed-offline-actions';
    var open=document.createElement('button');open.type='button';open.className='hesed-offline-open';open.dataset.openOffline='1';open.textContent='Ouvrir';
    var removeBtn=document.createElement('button');removeBtn.type='button';removeBtn.className='hesed-offline-remove';removeBtn.dataset.removeOffline='1';removeBtn.textContent='Retirer';
    info.append(title,meta);actions.append(open,removeBtn);card.append(info,actions);
   }else{
    card.classList.add('hesed-offline-document');
    card.querySelector('[data-save-offline]')?.remove();
    var menu=card.querySelector('.doc-actions');
    if(menu){var b=document.createElement('button');b.type='button';b.className='dl hesed-offline-remove';b.dataset.removeOffline='1';b.setAttribute('role','menuitem');b.innerHTML='<span class="share-icon">×</span><span>Retirer des documents hors ligne</span>';menu.appendChild(b);}
   }
   card.classList.add('hesed-offline-document');
   card._auroreDocument=doc;card.__auroreDocumentCouverture=doc;
   list.appendChild(card);
  }
  if(!list.children.length)list.innerHTML='<div class="personal-empty">Les fichiers enregistrés sont présents, mais leur copie locale est inaccessible. Réessayez de les ouvrir ou de les enregistrer.</div>';
  if(lid)window.HesedLoading.finish(list,lid,{immediate:true});
 }catch(e){if(lid)window.HesedLoading.fail(list,lid,{title:'Documents hors ligne indisponibles',message:'Impossible de lire le stockage local. Réessayez.',retry:refresh});else if(!options.preserveView)list.innerHTML='<div class="personal-empty">Le stockage hors ligne est momentanément indisponible. Réessayez après avoir actualisé l’application.</div>';console.warn('[Hesed hors ligne]',e);if(options.preserveView)throw e;}
}
async function isSaved(url){try{var c=await caches.open(CACHE);return !!(await c.match(new URL(String(url||''),location.href).href));}catch(e){return false;}}
document.addEventListener('click',async function(e){var b=e.target.closest&&e.target.closest('[data-save-offline]');if(!b)return;e.preventDefault();e.stopPropagation();var row=b.closest('.doc-row,.aurore-personal-document-row'),doc=row&&(row._auroreDocument||row.__auroreDocumentCouverture);if(!doc){toast('Impossible d’identifier ce document.');return;}try{await save(doc,b);toast('Document disponible hors ligne sur cet appareil.');refresh();}catch(err){buttonState(b,'ready');toast(err.message||'La sauvegarde a échoué.');}},true);
document.addEventListener('click',async function(e){var open=e.target.closest&&e.target.closest('[data-open-offline]');if(open){e.preventDefault();e.stopPropagation();var card=open.closest('.doc-row'),doc=card&&card._auroreDocument;open.disabled=true;try{await openDoc(doc);}catch(err){toast(err.message||'Impossible d’ouvrir ce document hors ligne.');}finally{open.disabled=false;}return;}var b=e.target.closest&&e.target.closest('[data-remove-offline]');if(!b)return;e.preventDefault();e.stopPropagation();b.disabled=true;var row=b.closest('.doc-row'),doc=row&&row._auroreDocument;try{await remove(doc&&doc._hesedOriginalFichierUrl||doc&&doc.Fichier_url);await refresh();toast('Copie locale supprimée.');}catch(err){b.disabled=false;toast(err.message||'La suppression a échoué.');}},true);
window.HesedOffline={save:save,remove:remove,list:all,isSaved:isSaved,refresh:refresh,formatSize:size,open:openDoc,getLocalUrl:localUrl};
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-personal-tab="offline"]'))refresh();});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
})();