(() => {
  'use strict';
  const CATEGORIES_FALLBACK = [
    {slug:'primaire',name:'Enseignement primaire',description:'Écoles, inscriptions, examens, programmes, calendriers scolaires et activités.',symbol:'▤'},
    {slug:'secondaire',name:'Enseignement secondaire',description:'Collèges, lycées, enseignement technique, BEPC, BAC et actualités scolaires.',symbol:'⌂'},
    {slug:'superieur',name:'Enseignement supérieur',description:'Universités, grandes écoles, filières, admissions, licences, masters et doctorats.',symbol:'⌘'},
    {slug:'professionnelle',name:'Formation professionnelle',description:'Centres de formation, apprentissage, certifications, formations techniques et métiers.',symbol:'⚙'},
    {slug:'orientation',name:'Orientation & opportunités',description:'Bourses, inscriptions, conseils, stages, échanges et opportunités d’études.',symbol:'✦'},
    {slug:'actualites',name:'Actualités & vie éducative',description:'Annonces officielles, réformes, décisions ministérielles, événements et résultats.',symbol:'◎'}
  ];
  const state = { categories:[], category:null, subject:null };
  const $ = id => document.getElementById(id);
  function apiHeaders(token) {
    const key = window.HES_SUPABASE_ANON_KEY || '';
    return { apikey:key, Authorization:'Bearer ' + (token || key), 'Content-Type':'application/json' };
  }
  async function accessToken() {
    try {
      const client = window.AURORE_SUPABASE_AUTH;
      if (client?.auth?.getSession) {
        const result = await client.auth.getSession();
        return result?.data?.session?.access_token || null;
      }
    } catch (_) {}
    return null;
  }
  async function api(path, options={}) {
    if (!window.HES_SUPABASE_URL || !window.HES_SUPABASE_ANON_KEY) throw new Error('Configuration Supabase indisponible. Rechargez la page.');
    const token = await accessToken();
    const response = await fetch(window.HES_SUPABASE_URL + '/rest/v1/' + path, {
      ...options, headers:{...apiHeaders(token), ...(options.headers||{})}, cache:'no-store'
    });
    if (!response.ok) {
      const detail = await response.text().catch(()=> '');
      const err = new Error('Erreur API ' + response.status + (detail ? ' — ' + detail.slice(0,180) : ''));
      err.status = response.status;
      throw err;
    }
    return response.status === 204 ? null : response.json();
  }
  function showError(target, error) {
    const box = document.createElement('div');
    box.className = 'doc-empty friendly-empty';
    box.textContent = error?.message || 'Une erreur est survenue.';
    target.replaceChildren(box);
  }
  function categoryCard(cat) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'home-five-level';
    button.innerHTML = '<span class="home-door-copy"><span class="home-door-kicker">Informations éducatives</span><strong></strong><span></span></span><span class="home-door-cover-stack" aria-hidden="true"><span class="home-door-cover home-door-cover-front"><span class="icon-wrap"></span></span></span>';
    button.querySelector('strong').textContent = cat.name;
    button.querySelector('.home-door-copy > span:last-child').textContent = cat.description || '';
    button.querySelector('.icon-wrap').textContent = cat.symbol || '✦';
    button.addEventListener('click', () => openCategory(cat));
    return button;
  }
  async function loadCategories() {
    const home = $('homeInformationCards');
    if (!home) return;
    home.replaceChildren();
    try {
      const rows = await api('hesed_information_categories?select=id,slug,name,description,symbol,sort_order&active=eq.true&order=sort_order.asc');
      state.categories = Array.isArray(rows) && rows.length ? rows : CATEGORIES_FALLBACK;
    } catch (error) {
      console.warn('[Hesed Informations] Catégories :', error);
      state.categories = CATEGORIES_FALLBACK;
    }
    state.categories.forEach(cat => home.appendChild(categoryCard(cat)));
  }
  async function openCategory(cat) {
    state.category = cat;
    state.subject = null;
    $('hesedInformationCategoryTitle').textContent = cat.name;
    $('hesedInformationCategoryDescription').textContent = cat.description || 'Consultez les sujets ou les documents publiés.';
    if (typeof afficherEcran === 'function') afficherEcran('screen-information-category');
  }
  async function openSubjects() {
    const list = $('hesedInformationSubjects');
    list.replaceChildren();
    if (typeof afficherEcran === 'function') afficherEcran('screen-information-subjects');
    try {
      const subjects = await api('hesed_information_subjects?select=id,name,description&category_id=eq.' + encodeURIComponent(state.category.id) + '&active=eq.true&order=sort_order.asc,name.asc');
      if (!subjects.length) {
        const empty = document.createElement('div'); empty.className='doc-empty friendly-empty';
        empty.textContent='Aucun sujet publié dans cette catégorie pour le moment.'; list.appendChild(empty);
      } else subjects.forEach(subject => {
        const b=document.createElement('button'); b.type='button'; b.className='sublevel-card';
        const title=document.createElement('strong'); title.textContent=subject.name;
        const desc=document.createElement('span'); desc.textContent=subject.description || 'Consulter les documents d’information';
        b.append(title,desc); b.addEventListener('click',()=>openSubject(subject)); list.appendChild(b);
      });
    } catch(error) { showError(list,error); }
  }
  async function openCategoryDocuments() {
    const list=$('hesedInformationDocumentsList');
    $('hesedInformationDocumentsTitle').textContent='Documents d’information — '+state.category.name;
    list.replaceChildren();
    if (typeof afficherEcran === 'function') afficherEcran('screen-information-documents');
    try {
      const rows=await api('rpc/hesed_list_information_category_documents',{method:'POST',body:JSON.stringify({p_category_id:state.category.id})});
      renderDocuments(rows,list);
    } catch(error) { showError(list,error); }
  }
  function renderDocuments(rows,list) {
    if (!rows.length) {
      const empty=document.createElement('div'); empty.className='doc-empty friendly-empty';
      empty.textContent='Aucun document d’information publié pour le moment.'; list.appendChild(empty); return;
    }
    const docs=document.createElement('div'); docs.className='doc-list';
    rows.forEach(row=>{
      const card=document.createElement('article'); card.className='doc-row';
      const info=document.createElement('div'); info.className='info';
      const title=document.createElement('strong'); title.className='titre'; title.textContent=row.title;
      const meta=document.createElement('p'); meta.className='meta'; meta.textContent=row.subject_name ? 'Sujet : '+row.subject_name : 'Document publié';
      info.append(title,meta); card.appendChild(info);
      if(row.file_url){const a=document.createElement('a');a.className='doc-open-btn';a.href=row.file_url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Ouvrir le document';card.appendChild(a);}
      docs.appendChild(card);
    });
    list.appendChild(docs);
  }
  async function openSubject(subject) {
    state.subject = subject;
    $('hesedInformationDocumentsTitle').textContent = subject.name;
    $('hesedInformationDocumentsList').replaceChildren();
    if (typeof afficherEcran === 'function') afficherEcran('screen-information-documents');
    const list=$('hesedInformationDocumentsList');
    try {
      const rows=await api('rpc/hesed_list_information_documents',{method:'POST',body:JSON.stringify({p_subject_id:subject.id})});
      renderDocuments(rows,list);
    } catch(error){showError(list,error);}
  }
  async function propose(type) {
    if (!state.category && type === 'subject') return;
    const label = type === 'category' ? 'la catégorie' : 'le sujet';
    const name = window.prompt('Nom de ' + label + ' à proposer :');
    if (!name || !name.trim()) return;
    const description = window.prompt('Description (facultative) :') || '';
    try {
      const token=await accessToken();
      if (!token) throw new Error('Connectez-vous avec votre compte Hesed pour proposer un élément.');
      await api('hesed_information_proposals',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({
        proposal_type:type, category_id:type==='subject'?state.category.id:null, name:name.trim(), description:description.trim()
      })});
      window.alert('Proposition envoyée. Elle sera visible après validation par l’administration.');
    } catch(error){window.alert(error.message || 'Impossible d’envoyer la proposition.');}
  }
  function init() {
    if (!$('homeInformationCards')) return;
    loadCategories();
    $('hesedInformationProposeCategory')?.addEventListener('click',()=>propose('category'));
    $('hesedInformationProposeSubject')?.addEventListener('click',()=>propose('subject'));
    $('hesedInformationOpenSubjects')?.addEventListener('click',openSubjects);
    $('hesedInformationOpenDocuments')?.addEventListener('click',openCategoryDocuments);
    $('hesedInformationCategoryBack')?.addEventListener('click',()=>afficherEcran('screen-home'));
    $('hesedInformationSubjectsBack')?.addEventListener('click',()=>state.category && openCategory(state.category));
    $('hesedInformationDocumentsBack')?.addEventListener('click',()=>state.category && openCategory(state.category));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();