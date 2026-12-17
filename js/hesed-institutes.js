/* Hesed — catalogue public des structures et dépôt communautaire */
(() => {
  'use strict';
  const root=document.querySelector('.hi');
  if(!root||window.__hesedInstitutesReady)return;
  window.__hesedInstitutesReady=true;
  const TABLE='hesed_structure_proposals';
  const $=id=>document.getElementById(id);
  const state={items:[],type:new URLSearchParams(location.search).get('type')==='centre'?'centre':'universite',query:'',session:null};
  const escType=value=>({universite:'Université',ecole:'École',institut:'Institut',centre:'Centre de formation'}[value]||'Établissement');
  const client=()=>window.AURORE_SUPABASE_AUTH||null;
  const key=()=>window.HES_SUPABASE_ANON_KEY||'';
  async function getSession(){
    const c=client();if(!c?.auth?.getSession)return null;
    const result=await c.auth.getSession();state.session=result?.data?.session||null;return state.session;
  }
  async function request(path,options={}){
    const s=await getSession();
    if(!s?.access_token&&String(options.method||'GET').toUpperCase()!=='GET')throw new Error('Connectez-vous à Hesed pour envoyer une proposition.');
    const headers={apikey:key(),Authorization:'Bearer '+(s?.access_token||key()),...(options.headers||{})};
    if(options.body)headers['Content-Type']='application/json';
    const response=await fetch((window.HES_SUPABASE_URL||'https://qseownsycfvocxenvkwp.supabase.co')+'/rest/v1/'+path,{...options,headers,cache:'no-store'});
    const raw=await response.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch(_){data=raw;}
    if(!response.ok)throw new Error(data?.message||data?.details||data?.hint||raw||('HTTP '+response.status));
    return data;
  }
  function feedback(message,kind=''){
    const el=$('hi-proposal-feedback');if(!el)return;
    el.textContent=message;el.className='hi-form-feedback'+(kind?' '+kind:'');
  }
  function showLogin(show){
    const form=$('hi-proposal-form'),login=$('hi-login-required');
    if(form)form.hidden=!!show;
    if(login)login.hidden=!show;
  }
  function card(item,index){
    const article=document.createElement('article');article.className='hi-card';article.style.setProperty('--i',String(index));
    const tile=document.createElement('div');tile.className='hi-tile';tile.textContent=(item.name||'').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase();
    const type=document.createElement('span');type.className='hi-card-type';type.textContent=escType(item.structure_type);
    const name=document.createElement('div');name.className='hi-name';name.textContent=item.name;
    const city=document.createElement('div');city.className='hi-city';city.textContent=[item.city,item.country].filter(Boolean).join(', ');
    article.append(tile,type,name,city);
    if(item.description){const d=document.createElement('p');d.className='hi-card-description';d.textContent=item.description;article.append(d);}
    if(item.website){const link=document.createElement('a');link.href=item.website;link.target='_blank';link.rel='noopener noreferrer';link.className='hi-card-link';link.textContent='Site officiel ↗';article.append(link);}
    return article;
  }
  function selectedTypes(){
    return state.type==='ecole'?['ecole','institut']:[state.type];
  }
  function render(){
    const grid=$('hi-grid'),empty=$('hi-empty');if(!grid||!empty)return;
    const q=state.query.toLocaleLowerCase('fr');
    const rows=state.items.filter(item=>selectedTypes().includes(item.structure_type)&&[item.name,item.city,item.country,item.description,item.address].join(' ').toLocaleLowerCase('fr').includes(q));
    grid.replaceChildren(...rows.map(card));
    empty.hidden=rows.length>0;
    empty.textContent=state.items.length?'Aucun établissement ne correspond à votre recherche.':'Aucune structure validée dans cette rubrique pour le moment.';
  }
  async function load(){
    const grid=$('hi-grid');if(grid)grid.innerHTML='<p class="hi-empty">Chargement des établissements…</p>';
    try{
      const rows=await request(TABLE+'?select=id,structure_type,name,city,country,address,website,description&status=eq.approved&order=name.asc',{method:'GET'});
      state.items=Array.isArray(rows)?rows:[];
      render();
    }catch(error){
      state.items=[];render();
      if(grid){const note=document.createElement('p');note.className='hi-load-error';note.textContent='Le catalogue est momentanément indisponible. Réessayez dans quelques instants.';grid.append(note);}
      console.warn('[Hesed structures] lecture du catalogue:',error);
    }
  }
  function selectType(next){
    state.type=next;
    const tabs=[...root.querySelectorAll('.hi-seg button')];
    tabs.forEach((tab,i)=>tab.setAttribute('aria-selected',String(tab.dataset.type===next)));
    const index=tabs.findIndex(tab=>tab.dataset.type===next);
    root.querySelector('.hi-seg')?.style.setProperty('--i',String(Math.max(0,index)));
    const active=tabs.find(tab=>tab.dataset.type===next);
    if($('hi-title')&&active)$('hi-title').textContent=active.dataset.title;
    const navType=next==='centre'?'centres':'instituts';
    root.querySelectorAll('.hi-nav a').forEach(a=>a.classList.toggle('is-on',a.dataset.nav===navType));
    render();
  }
  root.querySelectorAll('.hi-seg button').forEach(tab=>tab.addEventListener('click',()=>selectType(tab.dataset.type)));
  $('hi-q')?.addEventListener('input',event=>{state.query=event.target.value.trim();render();});
  async function submit(event){
    event.preventDefault();
    const form=$('hi-proposal-form'),button=$('hi-proposal-submit');
    if(!form||button.disabled)return;
    const session=await getSession();
    if(!session?.user?.id&&!session?.access_token){showLogin(true);feedback('Connectez-vous à Hesed avant de proposer une structure.','error');return;}
    const values=Object.fromEntries(new FormData(form).entries());
    const name=String(values.name||'').trim(),city=String(values.city||'').trim(),country=String(values.country||'').trim();
    if(name.length<3||!city||!country||!values.structure_type){feedback('Renseignez le type, le nom, la ville et le pays de la structure.','error');return;}
    if(values.website){try{const u=new URL(values.website);if(!['http:','https:'].includes(u.protocol))throw new Error();}catch(_){feedback('L’adresse du site web doit être une URL valide commençant par https:// ou http://.','error');return;}}
    button.disabled=true;button.textContent='Envoi en cours…';feedback('Transmission sécurisée de votre proposition…');
    try{
      const c=client();const userResult=await c.auth.getUser();
      if(userResult.error||!userResult.data?.user)throw new Error('Votre session a expiré. Reconnectez-vous.');
      const user=userResult.data.user;
      const meta=user.user_metadata||{};
      const payload={
        submitted_by:user.id,submitter_name:String(meta.full_name||meta.name||meta.display_name||'').slice(0,140),
        submitter_email:String(user.email||'').slice(0,180),structure_type:String(values.structure_type),
        name,city,country,address:String(values.address||'').trim(),website:String(values.website||'').trim(),
        phone:String(values.phone||'').trim(),contact_email:String(values.contact_email||'').trim(),
        description:String(values.description||'').trim(),status:'pending'
      };
      await request(TABLE,{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(payload)});
      form.reset();form.elements.country.value='Burkina Faso';
      feedback('Votre proposition a bien été reçue. Elle sera vérifiée par l’administration. Vous recevrez une notification après sa décision.','success');
    }catch(error){
      feedback(error?.message||'Impossible d’envoyer la proposition. Réessayez.','error');
    }finally{button.disabled=false;button.textContent='Envoyer la proposition';}
  }
  $('hi-proposal-form')?.addEventListener('submit',submit);
  async function syncAuth(){try{const s=await getSession();showLogin(!s?.access_token);}catch(_){showLogin(true);}}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncAuth();});
  window.addEventListener('aurore-auth-google-ready',()=>{syncAuth();load();});
  selectType(state.type);syncAuth();load();
})();