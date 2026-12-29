(() => {
'use strict';
const state={categories:[],category:null,contest:null,resourceType:'Document'};
const $=id=>document.getElementById(id);
const base=()=>window.HES_SUPABASE_URL||window.SUPABASE_URL||'';
const key=()=>window.HES_SUPABASE_ANON_KEY||window.SUPABASE_ANON_KEY||'';
function appSession(){try{return typeof session!=='undefined'?session:null;}catch(_){return null;}}
async function token(){try{let client=window.AURORE_SUPABASE_AUTH;if(!client&&typeof window.assurerClientAuthGoogle==='function'){client=await window.assurerClientAuthGoogle();window.AURORE_SUPABASE_AUTH=client;}const r=await client?.auth?.getSession?.();return r?.data?.session?.access_token||appSession()?.access_token||null;}catch(_){return appSession()?.access_token||null;}}
async function api(path,options={}){
 if(!base()||!key())throw new Error('Configuration Supabase indisponible.');
 const t=await token(),headers={apikey:key(),Authorization:'Bearer '+(t||key()),'Content-Type':'application/json',...(options.headers||{})};
 let r=await fetch(base()+'/rest/v1/'+path,{...options,headers,cache:'no-store'});
 if(r.status===401&&t)r=await fetch(base()+'/rest/v1/'+path,{...options,headers:{...headers,Authorization:'Bearer '+key()},cache:'no-store'});
 const raw=await r.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch(_){data=raw;}
 if(!r.ok)throw new Error(data?.message||data?.details||raw||('HTTP '+r.status));return data;
}
function isAdmin(){const role=String(appSession()?.role||'').toLowerCase();return role==='admin'||role==='administrateur';}
function refreshAdminAccess(){const enabled=isAdmin();const b=$('parcoursContestProposals');if(b)b.hidden=!enabled;if(!enabled){const panel=$('hesedContestAdminInline');if(panel)panel.hidden=true;}}
function errorBox(el,e){const x=document.createElement('div');x.className='doc-empty friendly-empty';x.textContent=e?.message||'Une erreur est survenue.';el.replaceChildren(x);}
function card(titleText,description,cls='sublevel-card'){const b=document.createElement('button');b.type='button';b.className=cls;const t=document.createElement('strong');t.textContent=titleText;const d=document.createElement('span');d.textContent=description||'';b.append(t,d);return b;}
function categoryCard(c){const b=document.createElement('button');b.type='button';b.className='home-five-level hesed-contest-door';b.setAttribute('aria-label',c.name);const copy=document.createElement('span');copy.className='home-door-copy';const kicker=document.createElement('span');kicker.className='home-door-kicker';kicker.textContent='CATALOGUE DE PRÉPARATION';const t=document.createElement('strong');t.textContent=c.name;const d=document.createElement('span');d.className='home-door-subtitle';d.textContent='Explorer les ressources';copy.append(kicker,t,d);const stack=document.createElement('span');stack.className='home-door-cover-stack hesed-contest-cover-stack';stack.hidden=true;stack.setAttribute('aria-hidden','true');for(let i=1;i>=0;i--){const tile=document.createElement('span');tile.className='home-door-cover '+(i?'home-door-cover-back':'home-door-cover-front');tile.dataset.coverSlot=String(i);tile.hidden=true;const inner=document.createElement('span');inner.className='icon-wrap';tile.append(inner);stack.append(tile);}b.append(copy,stack);b.onclick=()=>openCategory(c);return b;}
async function chargerCouverturesCategorieConcours(c,card){try{const contests=await api('hesed_contests?select=id&category_id=eq.'+encodeURIComponent(c.id)+'&active=eq.true&order=sort_order.asc,name.asc&limit=1');const contest=contests?.[0];if(!contest)return;const rows=await api('rpc/hesed_list_contest_resources',{method:'POST',body:JSON.stringify({p_contest_id:contest.id,p_resource_type:'Document'})});const docs=(Array.isArray(rows)?rows:[]).filter(r=>r.file_url||r.Fichier_url).slice(0,2);if(!docs.length||typeof window.auroreAppliquerCouverturePremierePage!=='function'||!card.isConnected)return;const stack=card.querySelector('.hesed-contest-cover-stack');if(!stack)return;docs.forEach((r,index)=>{const tile=stack.querySelector('[data-cover-slot="'+index+'"]');if(!tile)return;tile.hidden=false;const doc={...r,id:r.document_id??r.id??r.resource_id,Titre:r.title||r.Titre||'Document de préparation',Auteur:r.author||r.Auteur||'Hesed',Fichier_url:r.file_url||r.Fichier_url||'',Publie:true};window.auroreAppliquerCouverturePremierePage(tile,doc);});stack.hidden=false;}catch(error){console.warn('[Hesed] Aperçu de la catégorie de concours indisponible :',c?.name,error);}}
async function loadCategories(){
 const grid=$('homeContestCards');if(!grid)return;
 const loadId=window.HesedLoading?.show(grid,{variant:'cards',count:6,label:'Chargement des catégories de concours'});
 if(!loadId)grid.textContent='Chargement des catégories…';
 try{
  const rows=await api('hesed_contest_categories?select=id,slug,name,description,symbol,sort_order&active=eq.true&order=sort_order.asc,name.asc');
  if(loadId&&!window.HesedLoading?.isCurrent(grid,loadId))return;
  state.categories=Array.isArray(rows)?rows:[];
  grid.replaceChildren();
  if(!state.categories.length){const e=document.createElement('div');e.className='doc-empty friendly-empty';e.textContent='Aucune catégorie publiée pour le moment.';grid.append(e);}
  else state.categories.forEach(c=>{const item=categoryCard(c);grid.append(item);chargerCouverturesCategorieConcours(c,item);});
  if(loadId)window.HesedLoading?.finish(grid,loadId);
 }catch(e){
  if(loadId)window.HesedLoading?.fail(grid,loadId,{title:'Catégories indisponibles',message:'Les catégories de concours ne peuvent pas être chargées pour le moment.',retry:loadCategories});
  else errorBox(grid,e);
 }
}
async function openCategory(c){
 state.category=c;state.contest=null;
 $('hesedContestsTitle').textContent=c.name;
 $('hesedContestsDescription').textContent=c.description||'Choisissez un concours ou proposez-en un.';
 const grid=$('hesedContestsGrid');afficherEcran('screen-contests');
 const loadId=window.HesedLoading?.show(grid,{variant:'cards',count:4,label:'Chargement des concours'});
 if(!loadId)grid.textContent='Chargement des concours…';
 try{
  const rows=await api('hesed_contests?select=id,name,description,organizer,country,sort_order&category_id=eq.'+encodeURIComponent(c.id)+'&active=eq.true&order=sort_order.asc,name.asc');
  if(loadId&&!window.HesedLoading?.isCurrent(grid,loadId))return;
  grid.replaceChildren();
  if(!rows.length){const e=document.createElement('div');e.className='doc-empty friendly-empty';e.textContent='Aucun concours détaillé. Proposez-en un ou utilisez les ressources générales.';grid.append(e);}
  rows.forEach(r=>{const b=card(r.name,r.description||'Documents de préparation et sujets de concours.');b.onclick=()=>openContest(r);grid.append(b);});
  if(loadId)window.HesedLoading?.finish(grid,loadId);
 }catch(e){
  if(loadId)window.HesedLoading?.fail(grid,loadId,{title:'Concours indisponibles',message:'Cette liste n’a pas pu être récupérée.',retry:()=>openCategory(c)});
  else errorBox(grid,e);
 }
}
function openContest(c){state.contest=c;$('hesedContestTitle').textContent=c.name;$('hesedContestDescription').textContent=c.description||'Consultez les documents de préparation ou les sujets de concours.';afficherEcran('screen-contest');}
async function openResources(type){
 state.resourceType=type;
 const depositTitle=$('hesedContestDepositTitle');
 const depositButton=$('hesedContestDepositBtn');
 const depositLabel=type==='Sujet'?'Déposer un sujet':'Déposer un document';
 if(depositTitle)depositTitle.textContent=depositLabel;
 if(depositButton)depositButton.textContent=type==='Sujet'?'Déposer le sujet':'Déposer le document';
 const list=$('hesedContestResourcesList');
 const loadId=window.HesedLoading?.show(list,{variant:'rows',count:4,label:'Chargement des ressources'});
 if(!loadId)list.textContent='Chargement des ressources…';
 $('hesedContestResourcesTitle').textContent=(type==='Sujet'?'Sujets de concours — ':'Documents de préparation — ')+state.contest.name;
 $('hesedContestDepositBtn').textContent=type==='Sujet'?'Déposer le sujet':'Déposer le document';
 afficherEcran('screen-contest-resources');
 try{
  const rows=await api('rpc/hesed_list_contest_resources',{method:'POST',body:JSON.stringify({p_contest_id:state.contest.id,p_resource_type:type})});
  if(loadId&&!window.HesedLoading?.isCurrent(list,loadId))return;
  if(!rows?.length){const e=document.createElement('div');e.className='doc-empty friendly-empty';e.textContent=type==='Sujet'?'Aucun sujet publié. Les membres peuvent proposer des sujets.':'Aucun document de préparation publié.';list.replaceChildren(e);if(loadId)window.HesedLoading?.finish(list,loadId);return;}
  const wrap=document.createElement('div');wrap.className='doc-list hesed-contest-library-grid';
  rows.forEach(r=>{
   const doc={...r,id:r.document_id??r.id??r.resource_id,Titre:r.title||r.Titre||'Document sans titre',Auteur:r.author||r.Auteur||'Hesed',Fichier_url:r.file_url||r.Fichier_url||'',Telechargement_autorise:r.download_allowed!==false&&r.Telechargement_autorise!==false,Publie:true};
   if(typeof window.auroreCreerCarteDocumentBibliotheque==='function'){
    wrap.append(window.auroreCreerCarteDocumentBibliotheque(doc,{context:type==='Sujet'?'Sujet de concours':'Document de préparation'}));
   }else{
    const e=document.createElement('div');e.className='doc-empty friendly-empty';e.textContent='Le composant de la Bibliothèque est en cours de chargement. Actualisez la page.';wrap.append(e);
   }
  });
  list.replaceChildren(wrap);
  if(loadId)window.HesedLoading?.finish(list,loadId);
  if(!document.getElementById('hesed-contest-library-cards-style')){
   const style=document.createElement('style');style.id='hesed-contest-library-cards-style';
   style.textContent=`
    #screen-contest-resources .hesed-contest-library-grid{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))!important;gap:14px!important;align-items:start!important;margin:0!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row{position:relative!important;display:flex!important;flex-direction:column!important;min-width:0!important;overflow:visible!important;padding:0!important;border-radius:16px!important;background:var(--papier,#fff)!important;border:1px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 12%,var(--bordure,#ddd))!important;box-shadow:0 4px 14px rgba(0,0,0,.06)!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row>.info{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:0!important;width:100%!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .icon-wrap{position:relative!important;width:100%!important;height:auto!important;aspect-ratio:1/1!important;min-height:150px!important;max-height:none!important;flex:0 0 auto!important;border-radius:16px 16px 8px 8px!important;overflow:hidden!important;display:flex!important;align-items:center!important;justify-content:center!important;background:color-mix(in srgb,var(--theme-primary,#6d28d9) 7%,var(--fond,#f7f5fb))!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .icon-wrap.a-couverture{background:#fff!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .doc-cover-img{width:100%!important;height:100%!important;object-fit:cover!important;display:block!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .doc-main-info{min-width:0!important;padding:10px 11px 11px!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .titre{display:-webkit-box!important;-webkit-line-clamp:2!important;-webkit-box-orient:vertical!important;overflow:hidden!important;font-size:.78rem!important;line-height:1.28!important;font-weight:800!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .meta{margin-top:5px!important;font-size:.62rem!important;line-height:1.3!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .doc-context{font-size:.58rem!important;line-height:1.3!important;margin-top:3px!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row .doc-size-badge{margin-top:5px!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row>.doc-more-btn{position:absolute!important;z-index:5!important;top:8px!important;right:8px!important;width:32px!important;height:32px!important;border-radius:50%!important;backdrop-filter:blur(7px)!important;background:rgba(255,255,255,.9)!important;box-shadow:0 2px 8px rgba(0,0,0,.14)!important}
    #screen-contest-resources .hesed-contest-library-grid>.doc-row>.doc-actions{margin:0!important;width:100%!important;padding:0 10px 10px!important;box-sizing:border-box!important}
    @media(max-width:420px){#screen-contest-resources .hesed-contest-library-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}#screen-contest-resources .hesed-contest-library-grid>.doc-row .icon-wrap{min-height:0!important}}
   `;
   document.head.append(style);
  }
 }catch(e){
  if(loadId)window.HesedLoading?.fail(list,loadId,{title:'Ressources indisponibles',message:'Les documents de cette rubrique n’ont pas pu être chargés.',retry:()=>openResources(type)});
  else errorBox(list,e);
 }
}
async function submitContestProposal(event){event.preventDefault();if(!state.category)return;const name=$('hesedContestProposalName'),description=$('hesedContestProposalDescription'),feedback=$('hesedContestProposalFeedback'),button=$('hesedContestProposeContest');const value=name.value.trim();if(value.length<2){feedback.textContent='Renseignez le nom du concours ou de la sélection (au moins 2 caractères).';name.focus();return;}button.disabled=true;feedback.textContent='Création du concours…';try{if(!await token())throw new Error('Connectez-vous pour envoyer une proposition.');await api('rpc/hesed_submit_contest_proposal',{method:'POST',body:JSON.stringify({p_proposal_type:'contest',p_category_id:state.category.id,p_name:value,p_description:description.value.trim()})});name.value='';description.value='';autoResizeProposalDescription();await openCategory(state.category);feedback.textContent='Proposition transmise. Vérification ultérieure par Hesed.';}catch(e){feedback.textContent=e.message||'Impossible de créer ce concours.';}finally{button.disabled=false;}}
async function loadAdmin(inline=false){const list=$(inline?'hesedContestAdminProposalsInline':'hesedContestAdminProposals');if(!list)return;const inlineHost=inline?$('hesedContestAdminInline'):null;if(inlineHost)inlineHost.hidden=false;list.replaceChildren();if(!inline)afficherEcran('screen-contest-admin');try{const rows=await api('hesed_contest_proposals?select=id,proposal_type,name,description,category_id&status=eq.pending&order=created_at.asc');if(!rows.length){const e=document.createElement('div');e.className='doc-empty friendly-empty';e.textContent='Aucune proposition en attente.';list.append(e);}for(const r of rows){const c=document.createElement('article');c.className='hesed-contest-proposal-review-card';const heading=document.createElement('div');heading.className='hesed-contest-proposal-review-heading';const title=document.createElement('strong');title.textContent=(r.proposal_type==='category'?'Nouvelle catégorie':'Concours proposé')+' · '+r.name;const status=document.createElement('span');status.className='hesed-contest-proposal-review-status';status.textContent='Déjà visible dans le catalogue';heading.append(title,status);const desc=document.createElement('p');desc.textContent=r.description||'Aucune présentation fournie.';const actions=document.createElement('div');actions.className='hesed-contest-proposal-review-actions';for(const action of ['approve','reject']){const b=document.createElement('button');b.type='button';b.className='hesed-community-action '+(action==='approve'?'keep':'remove');b.textContent=action==='approve'?'Conserver dans le catalogue':'Retirer du catalogue';b.onclick=async()=>{b.disabled=true;try{await api('rpc/hesed_review_contest_proposal',{method:'POST',body:JSON.stringify({p_proposal_id:r.id,p_action:action})});await loadAdmin(inline);await loadCategories();}catch(e){b.disabled=false;alert(e.message);}};actions.append(b);}c.append(heading,desc,actions);list.append(c);}}catch(e){errorBox(list,e);}}
function autoResizeProposalDescription(){const area=$('hesedContestProposalDescription');if(!area)return;area.style.height='auto';area.style.height=Math.max(area.scrollHeight,48)+'px';}
function init(){if(!$('homeContestCards'))return;loadCategories();const proposalDescription=$('hesedContestProposalDescription');if(proposalDescription){proposalDescription.addEventListener('input',autoResizeProposalDescription);autoResizeProposalDescription();}$('parcoursContestProposals')?.addEventListener('click',()=>loadAdmin(true));$('hesedContestAdminCloseInline')?.addEventListener('click',()=>{const panel=$('hesedContestAdminInline');if(panel)panel.hidden=true;});$('hesedContestProposalForm')?.addEventListener('submit',submitContestProposal);$('hesedContestsBack')?.addEventListener('click',()=>afficherEcran('screen-home'));$('hesedContestBack')?.addEventListener('click',()=>state.category&&openCategory(state.category));$('hesedContestResourcesBack')?.addEventListener('click',()=>state.contest&&openContest(state.contest));$('hesedContestAdminBack')?.addEventListener('click',()=>afficherEcran('screen-home'));document.querySelectorAll('[data-contest-resource]').forEach(b=>b.addEventListener('click',()=>openResources(b.dataset.contestResource)));$('hesedContestDepositBtn')?.addEventListener('click',()=>{if(!state.contest)return;if(typeof window.HesedOpenContestDeposit!=='function'){alert('Le formulaire de dépôt contextuel est indisponible.');return;}window.HesedOpenContestDeposit({categoryId:state.category.id,categoryName:state.category.name,contestId:state.contest.id,contestName:state.contest.name,resourceType:state.resourceType,locationLabel:state.category.name+' · '+state.contest.name+' · '+(state.resourceType==='Sujet'?'Sujet de concours':'Document de préparation')});afficherEcran('screen-deposer');});refreshAdminAccess();window.addEventListener('aurore:user-connected',refreshAdminAccess);window.addEventListener('aurore:user-disconnected',refreshAdminAccess);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();