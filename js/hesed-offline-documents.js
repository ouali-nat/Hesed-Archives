/* Hesed — gestion des documents conservés hors ligne. */
(function(){
'use strict';
if(window.HesedOffline)return;
var CACHE='hesed-documents-offline-v1',DB='hesed-offline-documents-v1',STORE='documents',dbPromise=null,urls=new Map(),active=null,refreshSeq=0;
var R2_WORKER='https://hesed-archives-r2.oualikevin9.workers.dev';
function db(){if(dbPromise)return dbPromise;dbPromise=new Promise(function(ok,no){if(!('indexedDB'in window)){no(Error('IndexedDB indisponible dans ce navigateur.'));return;}var r=indexedDB.open(DB,2);r.onupgradeneeded=function(){if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE,{keyPath:'url'});};r.onsuccess=function(){ok(r.result);};r.onerror=function(){no(r.error||Error('Ouverture du stockage local impossible.'));};});return dbPromise;}
function tx(mode,fn){return db().then(function(d){return new Promise(function(ok,no){var t=d.transaction(STORE,mode),v;try{v=fn(t.objectStore(STORE));}catch(e){no(e);return;}t.oncomplete=function(){ok(v);};t.onerror=function(){no(t.error||Error('Écriture locale refusée.'));};t.onabort=function(){no(t.error||Error('Écriture locale annulée.'));};});});}
function all(){return db().then(function(d){return new Promise(function(ok,no){var r=d.transaction(STORE,'readonly').objectStore(STORE).getAll();r.onsuccess=function(){ok((r.result||[]).sort((a,b)=>(b.savedAt||0)-(a.savedAt||0)));};r.onerror=function(){no(r.error);};});});}
function get(url){return db().then(function(d){return new Promise(function(ok,no){var r=d.transaction(STORE,'readonly').objectStore(STORE).get(url);r.onsuccess=function(){ok(r.result||null);};r.onerror=function(){no(r.error||Error('Lecture locale impossible.'));};});});}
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
function getHeaders(){
 var active=null;try{active=window.__AURORE_AUTH_SESSION__||window.__AURORE_SESSION__||null;}catch(_){}
 var token=active?.access_token||null;
 try{if(!token){var raw=localStorage.getItem('sb-qseownsycfvocxenvkwp-auth-token');if(raw){var parsed=JSON.parse(raw);token=parsed?.access_token||parsed?.currentSession?.access_token||null;}}}catch(_){}
 var key=window.HES_SUPABASE_ANON_KEY||'';
 return token&&key?{apikey:key,Authorization:'Bearer '+token}:{};
}
function r2Url(url){
 var parsed=new URL(url,location.href);
 if(parsed.hostname==='pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev')return R2_WORKER+'/'+parsed.pathname.replace(/^\//,'')+parsed.search;
 return parsed.href;
}
async function readStream(response,onProgress){
 var total=Number(response.headers.get('content-length')||0);
 if(!response.body||!response.body.getReader){var b=await response.blob();onProgress(b.size,total);return b;}
 var reader=response.body.getReader(),parts=[],n=0;
 while(true){var p=await reader.read();if(p.done)break;parts.push(p.value);n+=p.value.byteLength;onProgress(n,total);}
 return new Blob(parts,{type:response.headers.get('content-type')||'application/pdf'});
}
async function save(doc,btn){
 var url=urlOf(doc);if(!url)throw Error('URL du document introuvable.');
 if(!('indexedDB'in window))throw Error('IndexedDB est indisponible dans cette application.');
 if(!navigator.onLine)throw Error('Connecte-toi une première fois pour enregistrer ce document.');
 if(active)throw Error('Une autre sauvegarde est déjà en cours. Attends sa fin.');
 buttonState(btn,'loading');active=url;progress(doc.Titre||'Document',0,0,'loading','Vérification du fichier…');
 try{
  var old=await get(url);if(old&&old.blob instanceof Blob&&old.blob.size>0){buttonState(btn,'saved');progress('',1,1,'done','Déjà conservé sur cet appareil.');setTimeout(()=>progress('',0,0,'hide'),1800);return old;}
  if(navigator.storage&&navigator.storage.persist){try{await navigator.storage.persist();}catch(e){}}
  var target=r2Url(url),headers=getHeaders();
  var res=await fetch(target,{method:'GET',headers:headers,cache:'no-store',credentials:'omit'});
  if(!res.ok)throw Error('Téléchargement du document refusé (HTTP '+res.status+').');
  var type=(res.headers.get('content-type')||'').toLowerCase();
  if(/text\/html|application\/json|text\/plain/.test(type))throw Error('Le lien ne renvoie pas un PDF (type reçu : '+type+').');
  var blob=await readStream(res,(n,t)=>progress(doc.Titre||'Document',n,t,'loading',t>0?size(n)+' sur '+size(t):size(n)+' reçus'));
  if(!blob.size)throw Error('Le fichier reçu est vide.');
  var signature=new Uint8Array(await blob.slice(0,5).arrayBuffer());
  if(signature[0]!==37||signature[1]!==80||signature[2]!==68||signature[3]!==70||signature[4]!==45)throw Error('Le fichier téléchargé ne possède pas une signature PDF valide.');
  if(navigator.storage&&navigator.storage.estimate){var q=await navigator.storage.estimate();if(q.quota&&q.quota-q.usage<blob.size+1024*1024)throw Error('Espace insuffisant sur cet appareil pour conserver ce PDF.');}
  progress(doc.Titre||'Document',blob.size,blob.size,'loading','Enregistrement sur cet appareil…');
  var rec={url:url,id:String(doc.id||''),title:String(doc.Titre||doc.title||'Document sans titre'),author:String(doc.Auteur||''),category:String(doc['Catégorie']||doc.Genre||''),size:blob.size,savedAt:Date.now(),document:docData(doc),blob:blob};
  await tx('readwrite',s=>s.put(rec));
  try{if('caches'in window){var c=await caches.open(CACHE);await c.put(url,new Response(blob,{status:200,headers:{'Content-Type':'application/pdf','Content-Length':String(blob.size),'X-Hesed-Offline':'1'}}));}}catch(cacheError){console.warn('[Hesed hors ligne] Cache secondaire non disponible ; IndexedDB conserve la copie.',cacheError);}
  var verification=await get(url);if(!verification||!(verification.blob instanceof Blob)||verification.blob.size!==blob.size)throw Error('La copie a été téléchargée mais sa vérification dans IndexedDB a échoué.');
  buttonState(btn,'saved');progress('',blob.size,blob.size,'done','Disponible hors ligne · '+size(blob.size));setTimeout(()=>{if(active===url){progress('',0,0,'hide');active=null;}},2200);return rec;
 }catch(e){buttonState(btn,'ready');progress('',0,0,'error',e.message||'La sauvegarde a échoué.');setTimeout(()=>{if(active===url){progress('',0,0,'hide');active=null;}},7000);throw e;}
}
async function localUrl(url){url=new URL(String(url||''),location.href).href;if(urls.has(url))return urls.get(url);var rec=await get(url),blob=rec&&rec.blob instanceof Blob?rec.blob:null;if(!blob&&('caches'in window)){try{var c=await caches.open(CACHE),r=await c.match(url);if(r)blob=await r.blob();}catch(e){console.warn('[Hesed hors ligne] Cache API indisponible:',e);}}if(!blob)return null;var u=URL.createObjectURL(blob);urls.set(url,u);return u;}
async function openDoc(doc){var original=doc&&doc._hesedOriginalFichierUrl||urlOf(doc),u=await localUrl(original);if(!u)throw Error('La copie locale de ce document est introuvable sur cet appareil.');if(typeof window.ouvrirLecteurPDF!=='function')throw Error('Lecteur PDF indisponible.');window.ouvrirLecteurPDF(Object.assign({},doc,{Fichier_url:u,_hesedOriginalFichierUrl:original,_hesedOffline:true}));}
async function remove(url){url=new URL(String(url||''),location.href).href;if('caches'in window){try{var c=await caches.open(CACHE);await c.delete(url);}catch(e){}}await tx('readwrite',s=>s.delete(url));if(urls.has(url)){URL.revokeObjectURL(urls.get(url));urls.delete(url);}}
function createOfflineCard(record,blobUrl){var m=record,meta=m.document||{},original=m.url,doc=Object.assign({},meta,{id:m.id,Titre:m.title||meta.Titre||'Document sans titre',Auteur:m.author||meta.Auteur||'','Catégorie':m.category||meta['Catégorie']||meta.Genre||'',Fichier_url:blobUrl||original,_hesedOriginalFichierUrl:original,_hesedOffline:true,_hesedLocalAvailable:!!blobUrl});var card=document.createElement('article');card.className='doc-row hesed-offline-document hesed-offline-clean-card';var cover=document.createElement('div');cover.className='hesed-offline-cover';cover.setAttribute('aria-hidden','true');cover.textContent='PDF';var info=document.createElement('div');info.className='hesed-offline-info';var title=document.createElement('strong');title.className='hesed-offline-title';title.textContent=doc.Titre;var description=document.createElement('span');description.className='hesed-offline-meta';description.textContent=[doc.Auteur,doc['Catégorie'],meta.Niveau,meta['Matière'],size(m.size)].filter(Boolean).join(' · ');var status=document.createElement('span');status.className='hesed-offline-state';status.textContent=blobUrl?'Disponible sur cet appareil':'Copie locale absente';info.append(title,description,status);var actions=document.createElement('div');actions.className='hesed-offline-actions';var open=document.createElement('button');open.type='button';open.className='hesed-offline-open';open.dataset.openOffline='1';open.textContent='Ouvrir';open.disabled=!blobUrl;actions.appendChild(open);var removeBtn=document.createElement('button');removeBtn.type='button';removeBtn.className='hesed-offline-remove';removeBtn.dataset.removeOffline='1';removeBtn.textContent='Retirer';actions.appendChild(removeBtn);card.append(cover,info,actions);card._auroreDocument=doc;return card;}
async function refresh(options){options=options||{};var list=document.getElementById('hesedOfflineList'),count=document.getElementById('hesedOfflineCount'),pc=document.getElementById('hesedOfflineCountPanel'),total=document.getElementById('hesedOfflineSize');if(!list)return;var seq=++refreshSeq,lid=options.preserveView?null:(window.HesedLoading&&window.HesedLoading.show?window.HesedLoading.show(list,{variant:'rows',count:3,label:'Chargement des documents hors ligne'}):null);try{var records=await all(),rows=[],available=0,totalBytes=0;for(var i=0;i<records.length;i++){var m=records[i],blobUrl=null;totalBytes+=Number(m.size)||0;try{if(m.blob instanceof Blob)blobUrl=await localUrl(m.url);}catch(e){}if(blobUrl)available++;rows.push({record:m,blobUrl:blobUrl});}if(seq!==refreshSeq)return;if(count)count.textContent=String(available);if(pc)pc.textContent=String(available);if(total)total.textContent=size(totalBytes);var frag=document.createDocumentFragment();if(!rows.length){var empty=document.createElement('div');empty.className='personal-empty';empty.textContent='Aucun document sauvegardé pour le moment.';frag.appendChild(empty);}else rows.forEach(row=>frag.appendChild(createOfflineCard(row.record,row.blobUrl)));list.replaceChildren(frag);if(lid)window.HesedLoading.finish(list,lid,{immediate:true});}catch(e){if(lid)window.HesedLoading.fail(list,lid,{title:'Documents hors ligne indisponibles',message:e.message||'Lecture locale impossible.',retry:refresh});console.warn('[Hesed hors ligne]',e);if(options.preserveView)throw e;}}
async function isSaved(url){try{var rec=await get(new URL(String(url||''),location.href).href);return !!(rec&&rec.blob instanceof Blob&&rec.blob.size>0);}catch(e){return false;}}
document.addEventListener('click',async function(e){var saveBtn=e.target.closest&&e.target.closest('[data-save-offline]');if(saveBtn){e.preventDefault();e.stopPropagation();var row=saveBtn.closest('.doc-row,.aurore-personal-document-row'),panel=saveBtn.closest('.doc-actions'),doc=(row&&(row._auroreDocument||row.__auroreDocumentCouverture))||(panel&&panel._auroreDocument);if(!doc||!doc.Fichier_url){toast('Document introuvable dans cette carte.');return;}try{await save(doc,saveBtn);toast('Document disponible hors ligne sur cet appareil.');await refresh();}catch(err){toast(err.message||'La sauvegarde a échoué.');}return;}var open=e.target.closest&&e.target.closest('[data-open-offline]');if(open){e.preventDefault();e.stopPropagation();var docOpen=open.closest('.doc-row')?._auroreDocument;try{await openDoc(docOpen);}catch(err){toast(err.message||'Ouverture hors ligne impossible.');}return;}var removeBtn=e.target.closest&&e.target.closest('[data-remove-offline]');if(removeBtn){e.preventDefault();e.stopPropagation();var docRemove=removeBtn.closest('.doc-row')?._auroreDocument;if(!docRemove)return;try{await remove(docRemove._hesedOriginalFichierUrl||urlOf(docRemove));await refresh();toast('Document retiré du stockage hors ligne.');}catch(err){toast(err.message||'Suppression impossible.');}}},true);
window.HesedOffline={save:save,remove:remove,list:all,isSaved:isSaved,refresh:refresh,formatSize:size,open:openDoc,getLocalUrl:localUrl};document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-personal-tab="offline"]'))refresh();});window.addEventListener('online',()=>refresh({preserveView:true}));if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
})();