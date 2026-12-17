/* Hesed — validation et publication des propositions de structures */
(() => {
  'use strict';
  if(window.__hesedStructuresAdminLoaded)return;
  window.__hesedStructuresAdminLoaded=true;
  const TABLE='hesed_structure_proposals';
  const $=id=>document.getElementById(id);
  const state={rows:[],loading:false,filter:'pending',query:''};
  const base=()=>window.HES_SUPABASE_URL||'https://qseownsycfvocxenvkwp.supabase.co';
  const key=()=>window.HES_SUPABASE_ANON_KEY||'';
  function sessionNow(){try{return typeof session!=='undefined'?session:null;}catch(_){return null;}}
  async function token(){
    const c=window.AURORE_SUPABASE_AUTH;
    if(c?.auth?.getSession){const r=await c.auth.getSession();if(r.data?.session?.access_token)return r.data.session.access_token;}
    return sessionNow()?.access_token||null;
  }
  async function api(path,options={}){
    const access=await token();if(!access)throw new Error('Session administrateur absente ou expirée.');
    const headers={apikey:key(),Authorization:'Bearer '+access,...(options.headers||{})};
    if(options.body)headers['Content-Type']='application/json';
    const response=await fetch(base()+'/rest/v1/'+path,{...options,headers,cache:'no-store'});
    const raw=await response.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch(_){data=raw;}
    if(!response.ok)throw new Error(data?.message||data?.details||data?.hint||raw||('HTTP '+response.status));
    return data;
  }
  function allowed(){
    const role=String(sessionNow()?.role||'').toLowerCase();
    if(role==='admin'||role==='administrateur')return true;
    return role==='admin_limite'&&(window.auroreAdminPermissions||[]).includes('structures');
  }
  function message(text,kind=''){
    const el=$('hesedStructuresMessage');if(!el)return;
    el.textContent=text||'';el.className='hesed-structures-message'+(kind?' '+kind:'');
  }
  const typeLabel=value=>({universite:'Université',ecole:'École',institut:'Institut',centre:'Centre de formation'}[value]||'Structure');
  function updateStats(){
    const count=status=>state.rows.filter(row=>row.status===status).length;
    $('hesedStructuresPendingCount').textContent=String(count('pending'));
    $('hesedStructuresApprovedCount').textContent=String(count('approved'));
    $('hesedStructuresRejectedCount').textContent=String(count('rejected'));
    const tab=$('tabCountStructures');if(tab)tab.textContent=String(count('pending'));
  }
  function make(tag,cls,text){
    const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=String(text);return el;
  }
  function render(){
    const host=$('hesedStructuresList');if(!host)return;
    updateStats();
    const rows=state.rows.filter(row=>{
      const statusOk=state.filter==='all'||row.status===state.filter;
      const hay=[row.name,row.city,row.country,row.submitter_name,row.submitter_email,row.description].join(' ').toLocaleLowerCase('fr');
      return statusOk&&hay.includes(state.query);
    });
    host.replaceChildren();
    if(!rows.length){host.append(make('p','hesed-structures-empty',state.filter==='pending'?'Aucune proposition en attente.':'Aucune structure ne correspond à ce filtre.'));return;}
    rows.forEach(row=>{
      const card=make('article','hesed-structure-request');
      const head=make('div','hesed-structure-request-head');
      const titleWrap=make('div','hesed-structure-request-title');
      titleWrap.append(make('span','hesed-structures-kicker',typeLabel(row.structure_type)),make('h4','',row.name));
      const badge=make('span','hesed-structure-status status-'+row.status,{pending:'À examiner',approved:'Publiée',rejected:'Refusée'}[row.status]||row.status);
      head.append(titleWrap,badge);card.append(head);
      const place=make('p','hesed-structure-location',[row.city,row.country].filter(Boolean).join(', '));card.append(place);
      const details=make('dl','hesed-structure-details');
      const addDetail=(label,value)=>{if(!value)return;details.append(make('dt','',label),make('dd','',value));};
      addDetail('Adresse',row.address);addDetail('Téléphone',row.phone);addDetail('E-mail',row.contact_email);addDetail('Site web',row.website);addDetail('Proposée par',[row.submitter_name,row.submitter_email].filter(Boolean).join(' · '));addDetail('Reçue le',row.created_at?new Date(row.created_at).toLocaleString('fr-FR'):'—');
      if(details.childElementCount)card.append(details);
      if(row.description)card.append(make('p','hesed-structure-description',row.description));
      if(row.review_note)card.append(make('p','hesed-structure-review-note','Note : '+row.review_note));
      if(row.status==='pending'){
        const actions=make('div','hesed-structure-actions');
        const reject=make('button','hesed-structure-reject','Refuser');reject.type='button';reject.addEventListener('click',()=>review(row,'reject'));
        const approve=make('button','hesed-structure-approve','Accepter et publier');approve.type='button';approve.addEventListener('click',()=>review(row,'approve'));
        actions.append(reject,approve);card.append(actions);
      }
      host.append(card);
    });
  }
  async function load(){
    if(state.loading)return;
    if(!allowed()){message('Cette rubrique est réservée aux administrateurs disposant de la permission « structures ».','error');return;}
    state.loading=true;message('Chargement des propositions…');
    try{
      state.rows=await api(TABLE+'?select=*&order=created_at.desc',{method:'GET'});
      state.rows=Array.isArray(state.rows)?state.rows:[];
      render();message(state.rows.length+' structure(s) enregistrée(s).','success');
    }catch(error){message('Impossible de charger les structures : '+(error?.message||error),'error');}
    finally{state.loading=false;}
  }
  async function review(row,action){
    if(state.loading||row.status!=='pending')return;
    const approve=action==='approve';
    const promptText=approve?'Confirmer la publication de « '+row.name+' » ?':'Confirmer le refus de « '+row.name+' » ? L’auteur recevra une notification.';
    if(!window.confirm(promptText))return;
    state.loading=true;message(approve?'Publication en cours…':'Refus en cours…');
    try{
      const result=await api('rpc/hesed_review_structure_proposal',{method:'POST',body:JSON.stringify({p_proposal_id:row.id,p_action:action,p_note:''})});
      state.loading=false;
      await load();
      message(approve?'Structure acceptée et publiée. Une notification a été créée pour son auteur.':'Proposition refusée. Une notification a été créée pour son auteur.','success');
      return result;
    }catch(error){message('La décision n’a pas pu être enregistrée : '+(error?.message||error),'error');}
    finally{state.loading=false;}
  }
  $('hesedStructuresRefresh')?.addEventListener('click',load);
  $('hesedStructuresFilter')?.addEventListener('change',event=>{state.filter=event.target.value;render();});
  $('hesedStructuresSearch')?.addEventListener('input',event=>{state.query=event.target.value.trim().toLocaleLowerCase('fr');render();});
  document.querySelector('.admin-tab[data-tab="structures"]')?.addEventListener('click',()=>setTimeout(load,0));
  window.addEventListener('aurore:user-connected',()=>{if(allowed())load();});
  window.addEventListener('aurore:user-disconnected',()=>{state.rows=[];render();message('');});
})();