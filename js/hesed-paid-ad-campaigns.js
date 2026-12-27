(function(){
  'use strict';
  const SUPABASE_URL=String(window.HES_SUPABASE_URL||'').replace(/\/+$/,'');
  const ANON_KEY=window.HES_SUPABASE_ANON_KEY||'';
  const R2_WORKER_URL='https://hesed-archives-r2.oualikevin9.workers.dev';
  const R2_PUBLIC_URL='https://pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev';
  let entitlements=[];
  let panel=null;
  let busy=false;
  const $=(root,selector)=>root.querySelector(selector);
  function user(){try{return typeof session!=='undefined'?session:null;}catch(_){return null;}}
  function headers(extra={}){
    const active=user();
    return {apikey:ANON_KEY,Authorization:'Bearer '+String(active?.access_token||''),...extra};
  }
  function escape(value){
    return String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }
  async function api(path,options={}){
    const response=await fetch(SUPABASE_URL+'/rest/v1/'+path,{
      ...options,headers:{...headers({'Content-Type':'application/json'}),...(options.headers||{})},cache:'no-store'
    });
    const text=await response.text();
    let data=null;try{data=text?JSON.parse(text):null;}catch(_){data={message:text};}
    if(!response.ok)throw new Error(data?.message||data?.error||'HTTP_'+response.status);
    return data;
  }
  function ensurePanel(){
    if(panel?.isConnected)return panel;
    const screen=document.getElementById('screen-profil');
    if(!screen)return null;
    panel=document.createElement('section');
    panel.id='hesedPaidAdCampaignCard';
    panel.className='profile-meta-item';
    panel.style.cssText='margin:16px 0;padding:16px;border:1px solid var(--bordure,rgba(128,128,128,.25));border-radius:18px;background:var(--papier,rgba(128,128,128,.06));';
    panel.innerHTML=`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px">
        <strong>Mes campagnes publicitaires</strong><span id="hesedAdEntitlementCount" style="font-size:.75rem;color:var(--gris)">Vérification…</span>
      </div>
      <p style="font-size:.78rem;color:var(--gris);line-height:1.5;margin:0 0 12px">Soumettez une campagne après l’achat d’un emplacement. Chaque publicité est vérifiée avant sa diffusion et s’arrête à l’expiration du forfait.</p>
      <div id="hesedAdNoEntitlement" style="font-size:.8rem;color:var(--gris)">Aucun emplacement publicitaire actif sur votre compte.</div>
      <div id="hesedAdForm" hidden style="display:grid;gap:10px">
        <label style="display:grid;gap:5px;font-size:.78rem">Emplacement
          <select id="hesedAdPosition" style="width:100%;min-height:42px"></select>
        </label>
        <label style="display:grid;gap:5px;font-size:.78rem">Titre de la campagne
          <input id="hesedAdTitle" maxlength="100" placeholder="Nom de votre activité" style="width:100%;min-height:42px">
        </label>
        <label style="display:grid;gap:5px;font-size:.78rem">Image (JPEG, PNG ou WebP · 8 Mo maximum)
          <input id="hesedAdImage" type="file" accept="image/jpeg,image/png,image/webp">
        </label>
        <label style="display:grid;gap:5px;font-size:.78rem">Lien de destination (HTTPS)
          <input id="hesedAdTarget" type="url" placeholder="https://…" style="width:100%;min-height:42px">
        </label>
        <label style="display:grid;gap:5px;font-size:.78rem">Description (facultative)
          <textarea id="hesedAdDescription" maxlength="500" rows="2" style="width:100%"></textarea>
        </label>
        <button id="hesedAdSubmit" type="button" class="personal-action">Soumettre la campagne</button>
      </div>
      <div id="hesedAdMessage" role="status" aria-live="polite" style="font-size:.78rem;margin-top:8px"></div>
      <div style="margin-top:12px"><strong style="font-size:.8rem">Vos soumissions</strong><div id="hesedAdOwnList" style="display:grid;gap:8px;margin-top:8px"></div></div>
    `;
    const anchor=document.getElementById('hesedCloudBillingCard')||screen.querySelector('.profile-card')||screen.firstElementChild;
    if(anchor)anchor.insertAdjacentElement('afterend',panel);else screen.appendChild(panel);
    $('#hesedAdSubmit',panel).addEventListener('click',submitCampaign);
    return panel;
  }
  function setMessage(message,error=false){
    const el=$('#hesedAdMessage',panel);if(!el)return;
    el.textContent=message||'';el.style.color=error?'#b42318':'';
  }
  async function loadEntitlements(){
    const active=user();if(!active?.id||!active?.access_token)return [];
    const rows=await api('hesed_user_entitlements?select=id,quantity,valid_from,valid_until,metadata,status&user_id=eq.'+
      encodeURIComponent(active.id)+'&entitlement_type=eq.ad_slot&status=eq.active&order=valid_until.asc.nullslast');
    const now=Date.now();
    return (Array.isArray(rows)?rows:[]).filter(e=>
      (!e.valid_from||Date.parse(e.valid_from)<=now)&&(!e.valid_until||Date.parse(e.valid_until)>now)
    );
  }
  async function loadOwnCampaigns(){
    const active=user();if(!active?.id)return [];
    return await api('hesed_ad_campaigns?select=id,position,title,image_url,target_url,status,starts_at,ends_at,created_at,review_note&owner_id=eq.'+
      encodeURIComponent(active.id)+'&order=created_at.desc&limit=30');
  }
  function renderOwnCampaigns(rows){
    const list=$('#hesedAdOwnList',panel);if(!list)return;
    list.replaceChildren();
    if(!rows.length){list.textContent='Aucune campagne soumise pour le moment.';return;}
    rows.forEach(row=>{
      const item=document.createElement('div');
      item.style.cssText='display:flex;align-items:center;gap:10px;padding:9px;border-radius:12px;background:var(--surface-alt,rgba(128,128,128,.08))';
      const image=document.createElement('img');image.src=row.image_url;image.alt='';image.style.cssText='width:54px;height:42px;object-fit:cover;border-radius:8px';
      const text=document.createElement('div');text.style.cssText='min-width:0;display:grid;gap:3px;flex:1';
      const title=document.createElement('strong');title.textContent=row.title;title.style.fontSize='.78rem';
      const meta=document.createElement('small');meta.textContent=(row.position==='top'?'Haut':'Bas')+' · '+statusLabel(row.status)+(row.ends_at?' · Fin '+new Date(row.ends_at).toLocaleDateString('fr-FR'):'');
      meta.style.cssText='color:var(--gris);font-size:.68rem';
      text.append(title,meta);item.append(image,text);list.append(item);
      if(row.review_note){const note=document.createElement('small');note.textContent=row.review_note;note.style.color='var(--gris)';item.append(note);}
    });
  }
  function statusLabel(status){
    return ({submitted:'En attente de validation',approved:'En diffusion',rejected:'Refusée',expired:'Expirée'})[status]||status;
  }
  function renderEntitlements(items){
    const count=$('#hesedAdEntitlementCount',panel),none=$('#hesedAdNoEntitlement',panel),form=$('#hesedAdForm',panel),select=$('#hesedAdPosition',panel);
    if(count)count.textContent=items.length+' emplacement(s) actif(s)';
    if(none)none.hidden=items.length>0;
    if(form)form.hidden=items.length===0;
    if(!select)return;
    select.replaceChildren();
    items.forEach(item=>{
      const pos=item.metadata?.ad_position;
      if(!['top','bottom'].includes(pos))return;
      const option=document.createElement('option');
      option.value=item.id;
      option.textContent=(pos==='top'?'Emplacement haut':'Emplacement bas')+(item.valid_until?' · jusqu’au '+new Date(item.valid_until).toLocaleDateString('fr-FR'):'');
      option.dataset.position=pos;
      select.add(option);
    });
    if(!select.options.length&&form){form.hidden=true;if(none){none.hidden=false;none.textContent='Aucun droit publicitaire valide ne comporte une position disponible.';}}
  }
  async function uploadAdImage(file,ownerId){
    const allowed=['image/jpeg','image/png','image/webp'];
    if(!file||!allowed.includes(file.type))throw new Error('Choisissez une image JPEG, PNG ou WebP.');
    if(file.size<=0||file.size>8*1024*1024)throw new Error('L’image doit peser 8 Mo ou moins.');
    const name='hesed_ad_'+ownerId+'_'+crypto.randomUUID()+'_'+String(file.name||'image').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,70);
    const response=await fetch(R2_WORKER_URL+'/'+name,{
      method:'PUT',headers:headers({'Content-Type':file.type,'Accept':'application/json'}),body:file,cache:'no-store'
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||result?.ok===false)throw new Error(result?.error||'IMAGE_UPLOAD_FAILED');
    if(Number(result.size)!==Number(file.size))throw new Error('La taille de l’image reçue ne correspond pas au fichier choisi.');
    return R2_PUBLIC_URL+'/'+name;
  }
  async function submitCampaign(){
    if(busy||!panel)return;
    const active=user(),button=$('#hesedAdSubmit',panel);
    if(!active?.id||!active?.access_token){setMessage('Connectez-vous pour soumettre une campagne.',true);return;}
    const select=$('#hesedAdPosition',panel),entitlementId=select.value,position=select.selectedOptions[0]?.dataset.position||'';
    const title=$('#hesedAdTitle',panel).value.trim(),file=$('#hesedAdImage',panel).files?.[0];
    const target=$('#hesedAdTarget',panel).value.trim(),description=$('#hesedAdDescription',panel).value.trim();
    if(!entitlementId||!position){setMessage('Aucun emplacement actif disponible.',true);return;}
    if(title.length<3){setMessage('Le titre doit contenir au moins 3 caractères.',true);return;}
    if(!target){setMessage('Ajoutez un lien HTTPS de destination.',true);return;}
    busy=true;if(button){button.disabled=true;button.textContent='Envoi…';}
    try{
      setMessage('Téléversement de l’image…');
      const imageUrl=await uploadAdImage(file,active.id);
      setMessage('Envoi de la campagne pour validation…');
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-ad-campaign-submit',{
        method:'POST',headers:headers({'Content-Type':'application/json'}),
        body:JSON.stringify({entitlement_id:entitlementId,position,title,image_url:imageUrl,target_url:target,description}),cache:'no-store'
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'AD_CAMPAIGN_SUBMIT_FAILED');
      setMessage('Campagne soumise. Elle sera diffusée après validation.');
      $('#hesedAdTitle',panel).value='';$('#hesedAdImage',panel).value='';$('#hesedAdTarget',panel).value='';$('#hesedAdDescription',panel).value='';
      await loadAndRender();
    }catch(error){console.warn('[Hesed Ads] submit failed',error);setMessage(error.message||'Impossible de soumettre cette campagne.',true);}
    finally{busy=false;if(button){button.disabled=false;button.textContent='Soumettre la campagne';}}
  }
  async function ensureAdminQueue(){
    const active=user();if(active?.role!=='admin')return;
    let box=document.getElementById('hesedPaidAdAdminQueue');
    if(!box){
      box=document.createElement('section');box.id='hesedPaidAdAdminQueue';box.className='profile-meta-item';
      box.style.cssText='margin:16px 0;padding:16px;border:1px solid var(--bordure,rgba(128,128,128,.25));border-radius:18px;background:var(--papier,rgba(128,128,128,.06))';
      box.innerHTML='<strong>Campagnes payantes à valider</strong><div id="hesedPaidAdAdminList" style="display:grid;gap:10px;margin-top:10px"></div>';
      const target=document.getElementById('screen-admin')||document.getElementById('screen-profil');
      target?.appendChild(box);
    }
    try{
      const rows=await api('hesed_ad_campaigns?select=id,owner_id,position,title,image_url,target_url,description,created_at&status=eq.submitted&order=created_at.asc&limit=50');
      const list=$('#hesedPaidAdAdminList',box);list.replaceChildren();
      if(!rows.length){list.textContent='Aucune campagne en attente.';return;}
      rows.forEach(row=>{
        const item=document.createElement('article');item.style.cssText='display:grid;grid-template-columns:72px 1fr;gap:10px;padding:10px;border-radius:12px;background:var(--surface-alt,rgba(128,128,128,.08))';
        const image=document.createElement('img');image.src=row.image_url;image.alt='';image.style.cssText='width:72px;height:68px;object-fit:cover;border-radius:8px';
        const body=document.createElement('div');body.style.cssText='display:grid;gap:5px';
        const title=document.createElement('strong');title.textContent=row.title+' · '+(row.position==='top'?'Haut':'Bas');
        const desc=document.createElement('small');desc.textContent=row.description||row.target_url;desc.style.cssText='color:var(--gris);overflow-wrap:anywhere';
        const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
        for(const decision of ['approved','rejected']){
          const button=document.createElement('button');button.type='button';button.className='personal-action';button.textContent=decision==='approved'?'Valider':'Refuser';
          button.addEventListener('click',()=>reviewCampaign(row.id,decision,button));actions.append(button);
        }
        body.append(title,desc,actions);item.append(image,body);list.append(item);
      });
    }catch(error){console.warn('[Hesed Ads] admin queue load failed',error);}
  }
  async function reviewCampaign(id,decision,button){
    button.disabled=true;
    try{
      const response=await fetch(SUPABASE_URL+'/rest/v1/rpc/hesed_review_ad_campaign',{
        method:'POST',headers:headers({'Content-Type':'application/json'}),
        body:JSON.stringify({p_campaign_id:id,p_decision:decision,p_note:null}),cache:'no-store'
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result?.message||'AD_REVIEW_FAILED');
      await ensureAdminQueue();
      window.chargerAnnoncesActives?.({force:true});
    }catch(error){console.warn('[Hesed Ads] review failed',error);alert('La décision n’a pas pu être enregistrée. Vérifiez vos permissions administrateur.');button.disabled=false;}
  }
  async function loadAndRender(){
    const active=user();if(!panel||!active?.id||!active?.access_token)return;
    try{
      entitlements=await loadEntitlements();renderEntitlements(entitlements);
      renderOwnCampaigns(await loadOwnCampaigns());
    }catch(error){console.warn('[Hesed Ads] load failed',error);setMessage('Impossible de charger les droits publicitaires.',true);}
  }
  function init(){
    const active=user();if(!active?.access_token)return;
    ensurePanel();
    if(panel)loadAndRender();
    ensureAdminQueue();
  }
  document.addEventListener('DOMContentLoaded',()=>{
    let attempts=0;
    const wait=()=>{if(user()?.access_token){init();return;}if(++attempts<80)setTimeout(wait,250);};
    wait();
  },{once:true});
  window.addEventListener('focus',()=>{if(user()?.access_token)loadAndRender();});
  window.hesedPaidAdRefresh=loadAndRender;
})();