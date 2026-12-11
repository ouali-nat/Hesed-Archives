/* Hesed — proposition contextuelle de matière */
(function(){
  'use strict';
  if(window.__hesedSubjectProposalLoaded)return;
  window.__hesedSubjectProposalLoaded=true;
  const esc=value=>{const el=document.createElement('span');el.textContent=String(value??'');return el.innerHTML;};
  function getSession(){try{return typeof session!=='undefined'?session:null;}catch(_){return null;}}
  async function token(){
    let s=getSession();
    if(!s?.access_token&&typeof assurerClientAuthGoogle==='function'){
      try{const client=await assurerClientAuthGoogle();const result=await client?.auth?.getSession();s=result?.data?.session||s;}catch(_){}
    }
    return s?.access_token||null;
  }
  function supabaseUrl(){try{return SUPABASE_URL;}catch(_){return 'https://qseownsycfvocxenvkwp.supabase.co';}}
  function anon(){try{return SUPABASE_ANON_KEY;}catch(_){return '';}}
  function message(el,text,kind){el.textContent=text;el.className='hesed-subject-modal-message '+(kind||'');}
  function closeModal(){document.querySelector('.hesed-subject-modal-backdrop')?.remove();}
  function openModal(context){
    closeModal();
    const backdrop=document.createElement('div');backdrop.className='hesed-subject-modal-backdrop';
    const modal=document.createElement('section');modal.className='hesed-subject-modal';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','hesedSubjectModalTitle');
    modal.innerHTML='<div class="hesed-subject-modal-kicker">Contribution communautaire</div><h3 id="hesedSubjectModalTitle">Ajouter une matière</h3><p>Cette matière sera ajoutée immédiatement à <strong>'+esc(context.nodeName||'ce parcours')+'</strong>. L’équipe Hesed pourra ensuite la conserver ou la retirer si nécessaire.</p><label><span>Nom de la matière</span><input id="hesedSubjectName" maxlength="120" autocomplete="off" placeholder="Ex. : Éducation artistique"></label><label><span>Précision (facultative)</span><textarea id="hesedSubjectDescription" maxlength="500" placeholder="Précisez brièvement le contenu ou le niveau concerné."></textarea></label><div class="hesed-subject-modal-message" id="hesedSubjectMessage" aria-live="polite"></div><div class="hesed-subject-modal-actions"><button type="button" id="hesedSubjectCancel">Annuler</button><button type="button" class="primary" id="hesedSubjectSubmit">Ajouter la matière</button></div>';
    backdrop.appendChild(modal);document.body.appendChild(backdrop);
    backdrop.addEventListener('click',e=>{if(e.target===backdrop)closeModal();});
    modal.querySelector('#hesedSubjectCancel').onclick=closeModal;
    const input=modal.querySelector('#hesedSubjectName');input.focus();
    modal.querySelector('#hesedSubjectSubmit').onclick=async()=>{
      const name=input.value.trim(),description=modal.querySelector('#hesedSubjectDescription').value.trim(),button=modal.querySelector('#hesedSubjectSubmit'),msg=modal.querySelector('#hesedSubjectMessage');
      if(name.length<2){message(msg,'Indiquez un nom de matière suffisamment précis.','error');input.focus();return;}
      button.disabled=true;button.textContent='Ajout en cours…';message(msg,'Vérification du parcours et création de la matière…');
      try{
        const access=await token();
        if(!access)throw new Error('Connectez-vous à Hesed pour proposer une matière.');
        const response=await fetch(supabaseUrl()+'/rest/v1/rpc/hesed_propose_pedagogical_subject',{
          method:'POST',headers:{apikey:anon(),Authorization:'Bearer '+access,'Content-Type':'application/json',Prefer:'return=representation'},
          body:JSON.stringify({p_node_key:context.nodeKey,p_name:name,p_description:description})
        });
        const raw=await response.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch(_){data=raw;}
        if(!response.ok)throw new Error(data?.message||data?.details||data?.hint||raw||'Impossible de créer cette matière.');
        const result=Array.isArray(data)?data[0]:data;
        if(context.target){
          if(!Array.isArray(context.target.matieres))context.target.matieres=[];
          if(!context.target.matieres.some(m=>String(m?.nom||'').trim().toLocaleLowerCase('fr-FR')===name.toLocaleLowerCase('fr-FR'))){
            context.target.matieres.push({nom:result?.subject_name||name,mono:name.split(/\s+/).map(x=>x[0]).join('').slice(0,3).toUpperCase()});
          }
        }
        message(msg,'Matière ajoutée au parcours. Elle est maintenant disponible dans la liste.','success');
        button.textContent='Matière ajoutée';button.disabled=true;
        if(typeof window.HesedRefreshCurrentSubjects==='function')await window.HesedRefreshCurrentSubjects();
        setTimeout(closeModal,900);
      }catch(error){
        message(msg,error?.message||'Une erreur est survenue.','error');
        button.disabled=false;button.textContent='Ajouter la matière';
      }
    };
    modal.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
  }
  function ensureBanner(){
    const grid=document.getElementById('matiereGrid');if(!grid||!grid.parentNode)return;
    const context=typeof window.HesedGetCurrentSubjectContext==='function'?window.HesedGetCurrentSubjectContext():null;
    if(!context?.nodeKey)return;
    let banner=document.getElementById('hesedSubjectProposalBanner');
    if(!banner){
      banner=document.createElement('section');banner.id='hesedSubjectProposalBanner';banner.className='hesed-subject-proposal-banner';
      banner.innerHTML='<div class="hesed-subject-proposal-copy"><strong>Une matière manque dans cette liste ?</strong><span>Proposez-la ici : elle sera ajoutée à ce parcours et pourra être examinée ensuite par l’équipe Hesed.</span></div><button type="button" class="hesed-subject-proposal-btn">＋ Ajouter une matière</button>';
      banner.querySelector('button').addEventListener('click',()=>openModal(context));
      grid.parentNode.insertBefore(banner,grid);
    }else{
      banner.querySelector('button').onclick=()=>openModal(context);
      if(banner.nextElementSibling!==grid)grid.parentNode.insertBefore(banner,grid);
    }
  }
  function init(){
    const grid=document.getElementById('matiereGrid');
    if(grid){new MutationObserver(()=>ensureBanner()).observe(grid,{childList:true,subtree:true});ensureBanner();}
    document.addEventListener('click',e=>{if(e.target.closest('#matieresBack'))setTimeout(ensureBanner,0);});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
