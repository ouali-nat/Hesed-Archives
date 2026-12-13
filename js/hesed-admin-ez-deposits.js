/* Hesed — espace de dépôt EZ réservé aux administrateurs. */
(function () {
'use strict';
if(typeof window==='undefined')return;
const TAB='depots-ez', SOURCE='Hesed — Dépôt administrateur · EZ';
const $=(s,r=document)=>r.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const isAdmin=()=>typeof session!=='undefined'&&!!session&&session.role==='admin';
const headers=()=>({...headersAdmin(),'Content-Type':'application/json'});
const state={mode:'mine',rows:[],deposits:[],locations:[],busy:false,loading:false};

function fileKey(d){const raw=String(d?.Fichier_url||'').trim();if(!raw)return 'document:'+String(d?.id||'');try{const u=new URL(raw);return u.origin.toLowerCase()+u.pathname;}catch(_){return raw.split(/[?#]/)[0];}}
function locationKey(d){const cat=norm(d?.['Catégorie']);return [d?.['Catégorie'],d?.Niveau,d?.Classe,d?.['Matière'],d?.Filiere,cat==='livres'?d?.Genre:''].map(norm).join('|');}
function locationLabel(d){if(norm(d?.['Catégorie'])==='livres')return 'Livres · '+(d?.Genre||'Genre non précisé');return [d?.['Catégorie'],d?.Niveau,d?.Filiere?'Série '+d.Filiere:'',d?.Classe,d?.['Matière']].filter(Boolean).join(' · ')||'Emplacement non renseigné';}
function isEZ(d){return norm(d?.Source).startsWith(norm(SOURCE));}

function injectStyles(){
 if($('#hesedEzAdminStyles'))return;
 const st=document.createElement('style');st.id='hesedEzAdminStyles';
 st.textContent=String.raw`
 #hesedEzAdminPage{display:none;padding:0 0 28px;color:var(--admin-text,var(--text-color,inherit))}
 #hesedEzAdminPage.is-open{display:block}.hez-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin:8px 0 18px}
 .hez-head h2{margin:0 0 5px;font-size:1.2rem}.hez-head p,.hez-help{margin:0;color:var(--muted-color,#777);font-size:.85rem}
 .hez-btn{border:1px solid var(--border-color,#ccc);border-radius:9px;padding:9px 12px;background:transparent;color:inherit;cursor:pointer;font-weight:600}
 .hez-btn.primary{background:var(--primary-color,#315c9b);border-color:var(--primary-color,#315c9b);color:white}.hez-btn:disabled{opacity:.55}
 .hez-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:14px 0}
 .hez-stat,.hez-section,.hez-doc{border:1px solid var(--border-color,#ddd);border-radius:12px;padding:12px;background:var(--card-bg,transparent)}
 .hez-stat strong{display:block;font-size:1.2rem}.hez-stat span,.hez-meta,.hez-target small{font-size:.8rem;color:var(--muted-color,#777)}
 .hez-section{margin:14px 0}.hez-section h3{margin:0 0 6px;font-size:1rem}.hez-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;margin-top:13px}
 .hez-field{display:grid;gap:6px;min-width:0}.hez-field.full{grid-column:1/-1}.hez-field label{font-size:.83rem;font-weight:600}
 .hez-field input,.hez-field select{width:100%;min-height:41px;padding:9px 10px;border:1px solid var(--border-color,#ccc);border-radius:9px;background:var(--input-bg,transparent);color:inherit}
 .hez-cascade{display:grid;gap:8px}.hez-targets,.hez-docs{display:grid;gap:9px;margin-top:12px}
 .hez-target{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid var(--border-color,#ddd);border-radius:9px}
 .hez-target small{display:block;margin-top:3px}.hez-remove{border:0;background:transparent;font-size:1.2rem;padding:4px 8px;color:inherit}
 .hez-actions,.hez-doc-actions,.hez-mode{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
 .hez-empty{padding:17px;border:1px dashed var(--border-color,#ccc);border-radius:10px;text-align:center;color:var(--muted-color,#777);font-size:.86rem}
 .hez-progress{height:7px;border-radius:99px;background:var(--border-color,#ddd);overflow:hidden;margin-top:10px}.hez-progress span{display:block;height:100%;width:0;background:var(--primary-color,#315c9b)}
 .hez-message{font-size:.86rem;margin-top:9px;white-space:pre-wrap}.hez-message.error{color:#b42318}.hez-message.success{color:#16804a}
 .hez-list-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.hez-mode button{border:1px solid var(--border-color,#ddd);border-radius:8px;background:transparent;padding:8px 10px;color:inherit}.hez-mode button[aria-pressed=true]{font-weight:700;background:var(--surface-secondary,rgba(127,127,127,.12))}
 .hez-doc h4{margin:0 0 6px;font-size:.95rem}.hez-meta{line-height:1.5}.hez-back{border:1px solid var(--border-color,#ddd);border-radius:9px;background:transparent;padding:8px 11px;color:inherit}
 @media(max-width:600px){.hez-form{grid-template-columns:1fr}.hez-field.full{grid-column:auto}.hez-stats{gap:6px}.hez-stat{padding:9px}.hez-stat strong{font-size:1.05rem}}
 `;
 document.head.appendChild(st);
}
function childrenOf(n){if(!n)return null;if(Array.isArray(n.sousNiveaux))return n.sousNiveaux;if(Array.isArray(n.troncCommuns))return [...n.troncCommuns,...(Array.isArray(n.series)?n.series:[])];if(Array.isArray(n.series))return n.series;if(Array.isArray(n.classes))return n.classes;if(Array.isArray(n.enfants))return n.enfants;return null;}
function buildPage(){
 const detail=$('#adminDetail');if(!detail||$('#hesedEzAdminPage'))return;
 const page=document.createElement('section');page.id='hesedEzAdminPage';
 page.innerHTML=String.raw`
 <div class="hez-head"><div><h2>Dépôts EZ</h2><p>Dépose les ressources Hesed et publie-les directement dans les emplacements choisis.</p></div><button type="button" class="hez-back" data-back>← Retour</button></div>
 <div class="hez-stats"><div class="hez-stat"><strong id="hezFiles">0</strong><span>Fichiers</span></div><div class="hez-stat"><strong id="hezPlaces">0</strong><span>Emplacements</span></div><div class="hez-stat"><strong id="hezPublished">0</strong><span>Publiés</span></div></div>
 <section class="hez-section"><h3>Déposer un document EZ</h3><p class="hez-help">Le fichier est stocké dans R2. Les destinations choisies sont publiées immédiatement, sans validation communautaire.</p>
 <form id="hezForm"><div class="hez-form">
 <div class="hez-field full"><label for="hezTitle">Titre du document</label><input id="hezTitle" maxlength="240" required></div>
 <div class="hez-field"><label for="hezCategory">Catégorie</label><select id="hezCategory" required><option value="">Choisir</option><option>Devoirs</option><option>Documents</option><option>Livres</option></select></div>
 <div class="hez-field" id="hezGenreWrap" hidden><label for="hezGenre" id="hezGenreLabel">Type de document</label><select id="hezGenre"><option value="">Choisir</option></select></div>
 <div class="hez-field full" id="hezLevelWrap"><label>Parcours scolaire et universitaire</label><div class="hez-cascade" id="hezCascade"></div></div>
 <div class="hez-field full" id="hezMatterWrap"><label for="hezMatter">Matière</label><select id="hezMatter"><option value="">Choisir un niveau d’abord</option></select></div>
 <div class="hez-field full"><label for="hezFile">Fichier PDF</label><input id="hezFile" type="file" accept="application/pdf" required></div>
 <div class="hez-field full"><label for="hezSource">Source ou auteur d’origine (facultatif)</label><input id="hezSource" maxlength="300"></div>
 <div class="hez-field full"><label style="display:flex;gap:9px;align-items:flex-start;font-weight:500"><input id="hezRights" type="checkbox" style="width:auto;min-height:auto;margin-top:3px">Je confirme que Hesed dispose des droits nécessaires pour publier ce document.</label></div>
 </div>
 <div class="hez-actions"><button class="hez-btn" type="button" id="hezAdd">Ajouter cet emplacement</button></div>
 <div class="hez-targets" id="hezTargets"></div>
 <div class="hez-actions"><button class="hez-btn primary" id="hezSubmit" type="submit" disabled>Déposer et publier</button></div>
 <div class="hez-progress" id="hezProgress" hidden><span id="hezBar"></span></div><div class="hez-message" id="hezMessage" role="status" aria-live="polite"></div></form></section>
 <section class="hez-section"><div class="hez-list-head"><div><h3>Mes documents EZ</h3><p class="hez-help">Un seul bloc par fichier, avec tous ses emplacements.</p></div><div class="hez-mode" id="hezMode"><button type="button" data-mode="mine" aria-pressed="true">Mes dépôts</button><button type="button" data-mode="all" aria-pressed="false">Tous les dépôts EZ</button></div><button type="button" class="hez-btn" id="hezRefresh">Actualiser</button></div><div class="hez-docs" id="hezDocs"><div class="hez-empty">Chargement…</div></div></section>`;
 detail.appendChild(page);
 $('[data-back]',page).addEventListener('click',closePage);
 $('#hezRefresh',page).addEventListener('click',loadDocuments);
 $('#hezMode',page).addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(!b)return;state.mode=b.dataset.mode==='all'&&isAdmin()?'all':'mine';$('#hezMode',page).querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.mode===state.mode)));renderDocuments();});
 $('#hezCategory',page).addEventListener('change',()=>{const cat=$('#hezCategory',page).value;$('#hezGenreWrap',page).hidden=!['Documents','Livres'].includes(cat);$('#hezLevelWrap',page).hidden=cat==='Livres';$('#hezMatterWrap',page).hidden=cat==='Livres';fillGenres(page);renderCascade(page,[]);});
 $('#hezAdd',page).addEventListener('click',()=>addTarget(page));
 $('#hezTargets',page).addEventListener('click',e=>{const b=e.target.closest('[data-remove]');if(!b)return;state.locations.splice(Number(b.dataset.remove),1);renderTargets(page);});
 $('#hezForm',page).addEventListener('submit',submitDeposit);
 renderCascade(page,[]);fillGenres(page);renderTargets(page);
}
function fillGenres(page){
 const cat=$('#hezCategory',page).value,sel=$('#hezGenre',page);
 const options=cat==='Livres'?(Array.isArray(GENRES)&&GENRES.length?GENRES.map(x=>x.nom).filter(Boolean):['Romans','Biographies','Culture générale','Ouvrages scientifiques','Développement personnel','Autres']):cat==='Documents'?['Fiches de cours','Fiches de révision','QCM','Autres documents']:[];
 $('#hezGenreLabel',page).textContent=cat==='Livres'?'Genre du livre':'Type de document';
 sel.innerHTML='<option value="">Choisir</option>'+options.map(x=>'<option value="'+esc(x)+'">'+esc(x)+'</option>').join('');
}
function renderCascade(page,path){
 const zone=$('#hezCascade',page);zone.replaceChildren();if($('#hezCategory',page).value==='Livres')return;
 const tree=Array.isArray(NIVEAUX)?NIVEAUX:[],root=document.createElement('select');
 const rootName=n=>n.id==='secondaire-1'?'Collège — 1er cycle':n.id==='secondaire-2'?'Lycée — 2nd cycle':n.id==='superieur'?'Université et enseignement supérieur':n.nom;
 root.innerHTML='<option value="">Choisir un espace</option>'+tree.map(n=>'<option value="'+esc(n.id)+'">'+esc(rootName(n))+'</option>').join('');
 root.value=path[0]?.id||'';root.addEventListener('change',()=>{const n=tree.find(x=>x.id===root.value);renderCascade(page,n?[n]:[]);});zone.appendChild(root);
 let current=path[0]||null,depth=1;
 while(current&&childrenOf(current)){
  const kids=childrenOf(current),selected=path[depth]||null,sel=document.createElement('select');
  sel.innerHTML='<option value="">Choisir</option>'+kids.map(n=>'<option value="'+esc(n.id)+'">'+esc(n.nom)+'</option>').join('');
  sel.value=selected?.id||'';sel.addEventListener('change',()=>{const n=kids.find(x=>x.id===sel.value),next=path.slice(0,depth);if(n)next.push(n);renderCascade(page,next);});
  zone.appendChild(sel);if(!selected)break;current=selected;depth++;
 }
 const last=path[path.length-1]||null,leaf=last&&childrenOf(last)===null?last:null,serie=path.find(n=>n.type==='serie');
 $('#hezMatter',page).innerHTML='<option value="">Choisir une matière</option>';
 if(leaf){const base=Array.isArray(leaf.matieres)?leaf.matieres:(Array.isArray(MATIERES)?MATIERES:[]),list=typeof matieresAvecAutres==='function'?matieresAvecAutres(base):base;$('#hezMatter',page).innerHTML='<option value="">Choisir une matière</option>'+list.map(m=>'<option value="'+esc(m.nom)+'">'+esc(m.nom)+'</option>').join('');}
 zone.dataset.niveau=leaf?(leaf.dbNiveaux?.[0]||(path[0]?.id==='prescolaire'?'Préscolaire':leaf.nom)):'';
 zone.dataset.filiere=serie?.serie||'';
}
function readTarget(page){
 const cat=$('#hezCategory',page).value,book=cat==='Livres';
 const f={'Catégorie':cat,Niveau:book?'Livres':$('#hezCascade',page).dataset.niveau||'',Filiere:book?'':$('#hezCascade',page).dataset.filiere||'',Classe:null,'Matière':book?'':$('#hezMatter',page).value,Genre:['Livres','Documents'].includes(cat)?$('#hezGenre',page).value:null};
 if(!['Devoirs','Documents','Livres'].includes(cat))throw new Error('Choisis une catégorie.');
 if(book&&!f.Genre)throw new Error('Choisis le genre du livre.');
 if(!book&&!f.Niveau)throw new Error('Choisis le parcours jusqu’au dernier niveau.');
 if(!book&&!f['Matière'])throw new Error('Choisis une matière.');
 return f;
}
function renderTargets(page){
 const list=$('#hezTargets',page),submit=$('#hezSubmit',page);
 list.innerHTML=state.locations.length?state.locations.map((x,i)=>'<div class="hez-target"><div><strong>'+esc(i+1)+'. '+esc(locationLabel(x))+'</strong><small>'+esc(x['Catégorie'])+(x.Genre?' · '+esc(x.Genre):'')+'</small></div><button type="button" class="hez-remove" data-remove="'+i+'" aria-label="Retirer">×</button></div>').join(''):'<div class="hez-empty">Aucun emplacement sélectionné.</div>';
 submit.disabled=!state.locations.length||state.busy;
}
function message(page,text,type){const el=$('#hezMessage',page);el.textContent=text||'';el.className='hez-message'+(type?' '+type:'');}
function addTarget(page){try{const f=readTarget(page),key=locationKey(f);if(state.locations.some(x=>locationKey(x)===key))throw new Error('Cet emplacement est déjà sélectionné.');state.locations.push(f);renderTargets(page);message(page,'');}catch(e){message(page,e.message,'error');}}

async function createLocation(payload){
 let id=0;
 if(norm(payload?.['Catégorie'])==='livres'){
  // Les six genres de la Bibliothèque sont des emplacements publics de livres,
  // pas des nœuds du catalogue pédagogique générique.
  const res=await fetch(SUPABASE_URL+'/rest/v1/Document',{method:'POST',headers:{...headers(),'Prefer':'return=representation'},body:JSON.stringify(payload),cache:'no-store'});
  const raw=await res.text();if(!res.ok)throw new Error(raw||('HTTP '+res.status));
  const rows=raw?JSON.parse(raw):[],created=Array.isArray(rows)?rows[0]:null;
  if(!created?.id||norm(created.Genre)!==norm(payload.Genre))throw new Error('La base n’a pas confirmé le genre du livre.');
  id=Number(created.id);
 }else{
  const res=await fetch(SUPABASE_URL+'/rest/v1/rpc/admin_ajouter_emplacement_document',{method:'POST',headers:headers(),body:JSON.stringify({p_payload:payload}),cache:'no-store'});
  const raw=await res.text();if(!res.ok)throw new Error(raw||('HTTP '+res.status));
  id=Number(raw.trim().replace(/^"|"$/g,''));if(!Number.isFinite(id)||id<=0)throw new Error('Identifiant de destination invalide.');
 }
 const assoc=await fetch(SUPABASE_URL+'/rest/v1/Depots_deposants',{method:'POST',headers:{...headers(),'Prefer':'return=minimal'},body:JSON.stringify({document_id:id,user_id:session.id,nom:session.nom||null,email:session.email||null}),cache:'no-store'});
 if(!assoc.ok)throw new Error('Destination '+id+' créée, mais association du compte impossible : '+(await assoc.text().catch(()=>'')));
 return id;
}
async function submitDeposit(event){
 event.preventDefault();const page=$('#hesedEzAdminPage'),form=event.currentTarget;
 if(!isAdmin()){message(page,'Action réservée aux administrateurs.','error');return;}if(state.busy)return;
 const title=$('#hezTitle',page).value.trim(),file=$('#hezFile',page).files?.[0],source=$('#hezSource',page).value.trim();
 if(!title)return message(page,'Renseigne le titre.','error');
 if(!file)return message(page,'Sélectionne un PDF.','error');
 if(file.type!=='application/pdf')return message(page,'Le fichier doit être un PDF.','error');
 if(file.size>200*1024*1024)return message(page,'Le fichier dépasse 200 Mo.','error');
 if(!$('#hezRights',page).checked)return message(page,'Confirme les droits de publication.','error');
 if(!state.locations.length)return message(page,'Ajoute au moins un emplacement.','error');
 if(typeof creerUploadR2AvecProgress!=='function'||typeof R2_WORKER_URL==='undefined'||typeof R2_PUBLIC_URL==='undefined')return message(page,'Le service R2 est indisponible.','error');
 state.busy=true;renderTargets(page);const submit=$('#hezSubmit',page),progress=$('#hezProgress',page),bar=$('#hezBar',page);
 submit.textContent='Envoi en cours…';progress.hidden=false;bar.style.width='0%';message(page,'Envoi du fichier vers R2…');
 const filename=Date.now()+'_'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
 try{
  const upload=await creerUploadR2AvecProgress(R2_WORKER_URL+'/'+filename,file,pct=>{bar.style.width=Math.max(0,Math.min(100,Number(pct)||0))+'%';},()=>{},null,()=>{});
  if(!upload?.ok)throw new Error('R2 a refusé le fichier (HTTP '+upload?.status+'). '+String(upload?.text||''));
  const url=R2_PUBLIC_URL+'/'+filename,created=[];
  for(const target of state.locations){
   const payload={Titre:title,Niveau:target.Niveau,Classe:null,Filiere:target.Filiere||null,'Matière':target['Matière']||null,'Catégorie':target['Catégorie'],Auteur:'Hesed',Fichier_url:url,Publie:true,Source:SOURCE+(source?' · Source originale : '+source:''),Droits_confirmes:true,Telechargement_autorise:true,Mis_en_avant:false};
   if(['Livres','Documents'].includes(target['Catégorie']))payload.Genre=target.Genre;
   try{created.push(await createLocation(payload));}
   catch(e){message(page,(created.length?created.length+' emplacement(s) publié(s) sur '+state.locations.length+'. ':'Le fichier a été envoyé dans R2 ; vérifie la destination et son association administrateur. ')+'Arrêt : '+e.message,'error');break;}
  }
  if(created.length===state.locations.length){message(page,'Publication terminée : '+created.length+' emplacement(s) publié(s) immédiatement dans EZ.','success');form.reset();state.locations=[];renderCascade(page,[]);fillGenres(page);renderTargets(page);}
  await loadDocuments();progress.hidden=true;
 }catch(e){message(page,'Échec du dépôt : '+String(e?.message||e),'error');progress.hidden=true;}
 finally{state.busy=false;submit.textContent='Déposer et publier';renderTargets(page);}
}
async function loadDocuments(){
 if(!isAdmin()||state.loading)return;state.loading=true;const list=$('#hezDocs');if(list)list.innerHTML='<div class="hez-empty">Chargement des dépôts EZ…</div>';
 try{
  const [dr,ar]=await Promise.all([fetch(SUPABASE_URL+'/rest/v1/Document?select=*&order=id.desc',{headers:headersAdmin(),cache:'no-store'}),fetch(SUPABASE_URL+'/rest/v1/Depots_deposants?select=document_id,user_id,nom,email',{headers:headersAdmin(),cache:'no-store'})]);
  if(!dr.ok)throw new Error('Lecture des documents impossible (HTTP '+dr.status+').');if(!ar.ok)throw new Error('Lecture des déposants impossible (HTTP '+ar.status+').');
  const [docs,assocs]=await Promise.all([dr.json(),ar.json()]);state.rows=(Array.isArray(docs)?docs:[]).filter(isEZ);state.deposits=Array.isArray(assocs)?assocs:[];renderDocuments();
 }catch(e){if(list)list.innerHTML='<div class="hez-empty">Chargement impossible : '+esc(e.message||e)+'</div>';}
 finally{state.loading=false;}
}
function renderDocuments(){
 const page=$('#hesedEzAdminPage'),list=$('#hezDocs',page);if(!list)return;
 const mine=new Set(state.deposits.filter(x=>String(x.user_id)===String(session?.id)).map(x=>String(x.document_id)));
 const rows=state.rows.filter(d=>state.mode==='all'||mine.has(String(d.id))),groups=new Map();
 rows.forEach(d=>{const key=fileKey(d);if(!groups.has(key))groups.set(key,{docs:[],places:new Map()});const g=groups.get(key);g.docs.push(d);g.places.set(locationKey(d),d);});
 const values=[...groups.values()].sort((a,b)=>Number(b.docs[0]?.id||0)-Number(a.docs[0]?.id||0));
 $('#hezFiles',page).textContent=String(values.length);$('#hezPlaces',page).textContent=String(values.reduce((n,g)=>n+g.places.size,0));$('#hezPublished',page).textContent=String(rows.filter(d=>d.Publie===true).length);
 if(!values.length){list.innerHTML='<div class="hez-empty">'+(state.mode==='mine'?'Aucun dépôt EZ personnel pour le moment.':'Aucun document EZ.')+'</div>';return;}
 list.innerHTML=values.map(g=>{
  const doc=g.docs[0],places=[...g.places.values()],owners=g.docs.map(d=>state.deposits.find(x=>String(x.document_id)===String(d.id))).filter(Boolean),names=[...new Set(owners.map(x=>x.nom||x.email).filter(Boolean))];
  return '<article class="hez-doc"><h4>'+esc(doc.Titre||'Document sans titre')+'</h4><div class="hez-meta">'+places.length+' emplacement(s) · '+g.docs.length+' entrée(s) catalogue · '+(doc.Publie===true?'Publié':'Non publié')+(names.length?' · Déposé par '+esc(names.join(', ')):'')+'</div><div class="hez-meta" style="margin-top:6px">'+places.map(x=>esc(locationLabel(x))).join('<br>')+'</div><div class="hez-doc-actions"><button type="button" class="hez-btn" data-pdf="'+esc(doc.Fichier_url||'')+'">Consulter le PDF</button><button type="button" class="hez-btn" data-manage="'+esc(doc.id)+'">Gérer les emplacements</button></div></article>';
 }).join('');
 list.querySelectorAll('[data-pdf]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.pdf)window.open(b.dataset.pdf,'_blank','noopener,noreferrer');}));
 list.querySelectorAll('[data-manage]').forEach(b=>b.addEventListener('click',()=>{if(typeof window.hesedGererEmplacementsDocument==='function')window.hesedGererEmplacementsDocument(b.dataset.manage);else alert('Gestionnaire des emplacements indisponible.');}));
}
function openPage(){
 if(!isAdmin())return;const grid=$('#adminCategoryGrid'),detail=$('#adminDetail'),page=$('#hesedEzAdminPage');if(!grid||!detail||!page)return;
 grid.style.display='none';detail.style.display='block';detail.querySelectorAll('.admin-tab-panel').forEach(p=>{p.classList.remove('active');p.hidden=true;});
 const back=$('#adminDetailBack');if(back)back.hidden=true;page.classList.add('is-open');loadDocuments();
}
function closePage(){
 const grid=$('#adminCategoryGrid'),detail=$('#adminDetail'),page=$('#hesedEzAdminPage');if(!grid||!detail||!page)return;
 page.classList.remove('is-open');grid.style.display='';detail.style.display='none';
 detail.querySelectorAll('.admin-tab-panel').forEach(p=>{p.classList.remove('active');p.hidden=false;});
 grid.querySelectorAll('.admin-tab').forEach(t=>t.classList.remove('active'));
 const back=$('#adminDetailBack');if(back)back.hidden=false;
}
// Exposé au routeur principal pour fermer proprement cette page lors d'un changement de rubrique.
window.hesedFermerEspaceEZ=closePage;
async function updateCounter(){
 if(!isAdmin())return;try{const r=await fetch(SUPABASE_URL+'/rest/v1/Depots_deposants?select=document_id&user_id=eq.'+encodeURIComponent(session.id),{headers:headersAdmin(),cache:'no-store'});if(!r.ok)return;const rows=await r.json();const el=$('#hezAdminTabCount');if(el)el.textContent=String(new Set((rows||[]).map(x=>String(x.document_id))).size);}catch(_){}
}
function init(){
 injectStyles();const grid=$('#adminCategoryGrid'),model=grid?.querySelector('.admin-tab[data-tab="depots-externes"]');if(!grid||!model)return;
 let card=grid.querySelector('.admin-tab[data-tab="'+TAB+'"]');
 if(!card){card=document.createElement('button');card.type='button';card.className='admin-tab admin-category-card';card.dataset.tab=TAB;card.dataset.accent='vert';card.setAttribute('role','tab');card.innerHTML='<span aria-hidden="true" class="admin-category-icon">EZ</span><span class="admin-category-title">Dépôts EZ</span><span class="admin-category-desc">Déposer et publier les ressources Hesed</span><span class="tab-count" id="hezAdminTabCount">0</span>';const anchor=model.closest('.admin-category-item')||model;anchor.insertAdjacentElement('afterend',card);}
 card.addEventListener('click',openPage);
 // Le panneau EZ partage #adminDetail avec les autres espaces. Le fermer
 // avant toute navigation vers une autre catégorie évite que son formulaire
 // reste visible au-dessus du panneau demandé.
 document.addEventListener('click',e=>{
  const tab=e.target?.closest?.('.admin-tab[data-tab]');
  const adminButton=e.target?.closest?.('#btnAdmin');
  if(!tab&&!adminButton)return;
  if(tab?.dataset.tab===TAB)return;
  if($('#hesedEzAdminPage')?.classList.contains('is-open'))closePage();
 },true);
 buildPage();updateCounter();window.addEventListener('focus',()=>{if($('#hesedEzAdminPage')?.classList.contains('is-open'))loadDocuments();});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();