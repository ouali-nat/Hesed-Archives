/* Hesed — file de modération des matières proposées par la communauté */
(function(){
  'use strict';
  if(window.__hesedCommunitySubjectAdminLoaded)return;
  window.__hesedCommunitySubjectAdminLoaded=true;
  const TABLE='aurore_pedagogical_subject_requests';
  const esc=value=>{const el=document.createElement('span');el.textContent=String(value??'');return el.innerHTML;};
  const state={rows:[],selected:new Set(),loading:false,ready:false};
  function sessionNow(){try{return typeof session!=='undefined'?session:null;}catch(_){return null;}}
  function isAdmin(){return ['admin','administrateur'].includes(String(sessionNow()?.role||'').toLowerCase());}
  async function accessToken(){
    let s=sessionNow();
    if(s?.access_token)return s.access_token;
    if(typeof assurerClientAuthGoogle==='function'){
      const client=await assurerClientAuthGoogle();const result=await client?.auth?.getSession();s=result?.data?.session||s;
    }
    return s?.access_token||null;
  }
  function url(){try{return SUPABASE_URL;}catch(_){return 'https://qseownsycfvocxenvkwp.supabase.co';}}
  function anon(){try{return SUPABASE_ANON_KEY;}catch(_){return '';}}
  async function api(path,options={}){
    const access=await accessToken();if(!access)throw new Error('Session administrateur absente ou expirée.');
    const headers={apikey:anon(),Authorization:'Bearer '+access,...(options.headers||{})};
    if(options.body)headers['Content-Type']='application/json';
    const response=await fetch(url()+path,{...options,headers,cache:'no-store'});
    const raw=await response.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch(_){data=raw;}
    if(!response.ok)throw new Error(data?.message||data?.hint||raw||'Erreur Supabase');
    return data;
  }
  function ensurePanel(){
    const root=document.getElementById('auroreParcoursAdmin'),toolbar=root?.querySelector('.parcours-toolbar');if(!root||!toolbar)return null;
    let panel=document.getElementById('hesedCommunitySubjectQueue');if(panel)return panel;
    panel=document.createElement('section');panel.id='hesedCommunitySubjectQueue';panel.className='hesed-community-queue';
    panel.innerHTML='<header class="hesed-community-queue-head"><div><span class="parcours-kicker">Modération différée</span><h4>Propositions de la communauté</h4><p>Les matières sont déjà visibles dans leur parcours. Conservez celles qui conviennent ou retirez les associations inadaptées.</p></div><span class="hesed-community-queue-count" id="hesedCommunityQueueCount">0</span></header><div class="hesed-community-queue-list" id="hesedCommunityQueueList"><div class="hesed-community-queue-empty">Chargement des propositions…</div></div><div class="hesed-community-queue-actions"><button type="button" class="hesed-community-action keep" id="hesedCommunityKeep" disabled>Conserver la sélection</button><button type="button" class="hesed-community-action remove" id="hesedCommunityRemove" disabled>Supprimer la sélection</button></div><div class="hesed-community-queue-status" id="hesedCommunityQueueStatus" aria-live="polite"></div>';
    toolbar.insertAdjacentElement('afterend',panel);
    panel.querySelector('#hesedCommunityKeep').onclick=()=>review('keep');
    panel.querySelector('#hesedCommunityRemove').onclick=()=>review('remove');
    return panel;
  }
  function status(text,kind){const el=document.getElementById('hesedCommunityQueueStatus');if(el){el.textContent=text||'';el.style.color=kind==='error'?'#B42332':kind==='success'?'#287A50':'';}}
  function render(){
    const list=document.getElementById('hesedCommunityQueueList'),count=document.getElementById('hesedCommunityQueueCount');if(!list)return;
    if(count)count.textContent=String(state.rows.length);
    list.innerHTML='';
    if(!state.rows.length){list.innerHTML='<div class="hesed-community-queue-empty">Aucune proposition à examiner. Les nouvelles matières apparaîtront ici.</div>';}
    state.rows.forEach(row=>{
      const label=document.createElement('label');label.className='hesed-community-request';
      const check=document.createElement('input');check.type='checkbox';check.checked=state.selected.has(row.id);check.addEventListener('change',()=>{if(check.checked)state.selected.add(row.id);else state.selected.delete(row.id);syncActions();});
      const body=document.createElement('span');
      const date=row.created_at?new Date(row.created_at).toLocaleString('fr-FR'):'Date inconnue';
      body.innerHTML='<strong>'+esc(row.subject?.name||'Matière sans nom')+'</strong><small>'+esc(row.node?.name||'Parcours indisponible')+' · '+esc(row.requester_name||row.requester_email||'Membre')+' · '+esc(date)+'</small>'+(row.description?'<p>'+esc(row.description)+'</p>':'');
      label.append(check,body);list.appendChild(label);
    });
    syncActions();
  }
  function syncActions(){
    const n=state.selected.size;
    ['hesedCommunityKeep','hesedCommunityRemove'].forEach(id=>{const el=document.getElementById(id);if(el)el.disabled=!n||state.loading;});
  }
  async function load(){
    if(state.loading||!isAdmin())return;
    state.loading=true;syncActions();status('Actualisation…');
    try{
      state.rows=await api('/rest/v1/'+TABLE+'?select=id,node_id,subject_id,requester_name,requester_email,description,created_at,node:aurore_pedagogical_nodes(name),subject:aurore_pedagogical_subjects(name)&status=eq.pending&order=created_at.desc');
      state.rows=Array.isArray(state.rows)?state.rows:[];
      const valid=new Set(state.rows.map(r=>r.id));state.selected=new Set([...state.selected].filter(id=>valid.has(id)));
      render();status(state.rows.length+' proposition(s) à examiner.','success');
    }catch(error){status('Chargement impossible : '+(error?.message||error),'error');}
    finally{state.loading=false;syncActions();}
  }
  async function review(action){
    const ids=[...state.selected];if(!ids.length||state.loading)return;
    if(action==='remove'&&!window.confirm('Retirer les matières sélectionnées de leurs parcours ? Les documents existants ne seront pas supprimés.'))return;
    state.loading=true;syncActions();status(action==='keep'?'Conservation en cours…':'Suppression des associations en cours…');
    try{
      const result=await api('/rest/v1/rpc/hesed_review_pedagogical_subject_requests',{method:'POST',body:JSON.stringify({p_request_ids:ids,p_action:action,p_note:''})});
      state.selected.clear();
      state.loading=false;
      await load();
      status((result?.processed??ids.length)+' proposition(s) '+(action==='keep'?'conservée(s).':'retirée(s) du parcours.'),'success');
      if(typeof window.HesedRefreshAdminParcours==='function')await window.HesedRefreshAdminParcours();
    }catch(error){status('Opération impossible : '+(error?.message||error),'error');}
    finally{state.loading=false;syncActions();}
  }
  let initObserver=null;
  function init(){
    if(state.ready)return;
    const panel=ensurePanel();
    if(!panel){
      if(!initObserver){
        initObserver=new MutationObserver(()=>{
          if(ensurePanel()){initObserver.disconnect();initObserver=null;init();}
        });
        initObserver.observe(document.body,{childList:true,subtree:true});
      }
      return;
    }
    state.ready=true;
    document.querySelector('.admin-tab[data-tab="parcours"]')?.addEventListener('click',()=>setTimeout(load,50));
    const observer=new MutationObserver(()=>{if(panel.isConnected&&getComputedStyle(panel.closest('.admin-tab-panel')||panel).display!=='none')load();});
    observer.observe(panel.closest('.admin-tab-panel')||panel,{attributes:true,attributeFilter:['class','style']});
    if(isAdmin())load();
    window.addEventListener('aurore:user-connected',()=>{if(isAdmin())load();});
    window.addEventListener('aurore:user-disconnected',()=>{state.rows=[];state.selected.clear();render();status('');});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
