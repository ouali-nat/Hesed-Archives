// ---------- DOCUMENTS (connecté à Supabase) ----------
  let documentsCourants = [];
  const CLE_CACHE_DOCUMENTS_PUBLICS='hesed_public_documents_offline_v1:';
  const CLE_VUE_BIBLIOTHEQUE_RECHARGEMENT='hesed-library-view-reload-v1';
  function memoriserVueBibliothequeRechargement(view){
    try{sessionStorage.setItem(CLE_VUE_BIBLIOTHEQUE_RECHARGEMENT,JSON.stringify(view));}catch(_){}
  }
  function oublierVueBibliothequeRechargement(){
    try{sessionStorage.removeItem(CLE_VUE_BIBLIOTHEQUE_RECHARGEMENT);}catch(_){}
  }
  window.HesedLireVueBibliothequeRechargement=function(){
    try{const value=JSON.parse(sessionStorage.getItem(CLE_VUE_BIBLIOTHEQUE_RECHARGEMENT)||'null');return value&&typeof value==='object'?value:null;}catch(_){return null;}
  };
  function cleCacheDocumentsPublics(matiere,genre){
    const parts=[etat?.categorie?.nom,etat?.classe?.nom,etat?.feuilleArbre?.nom,etat?.sousNiveau?.nom,etat?.filiere,etat?.division,matiere?.nom,genre?.nom].map(v=>String(v||'').trim());
    return CLE_CACHE_DOCUMENTS_PUBLICS+encodeURIComponent(parts.join('|'));
  }
  function memoriserDocumentsPublicsHorsLigne(cle,lignes){
    try{if(cle&&Array.isArray(lignes)&&lignes.length)localStorage.setItem(cle,JSON.stringify(lignes.slice(0,120)));}catch(e){console.warn('[Hesed hors ligne] Cache des documents non enregistré.',e);}
  }
  function lireDocumentsPublicsHorsLigne(cle){
    try{const v=JSON.parse(localStorage.getItem(cle)||'null');return Array.isArray(v)?v:null;}catch(_){return null;}
  }
  function signalerActualisationDocumentsHorsLigne(content){
    content?.querySelectorAll('.doc-row').forEach(row=>{
      if(row.querySelector('.hesed-offline-doc-status'))return;
      const note=document.createElement('div');note.className='hesed-offline-doc-status';
      note.innerHTML='<span class="hesed-offline-doc-spinner" aria-hidden="true"></span><span>Actualisation en attente : le réseau est momentanément indisponible. Merci de votre patience.</span>';
      row.appendChild(note);
    });
  }

  const SITE_PUBLIC_PAGE_SIZE = 10;
  function normaliserRechercheSite(v){
    return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  }
  function valeurTexteDocument(doc){
    return normaliserRechercheSite([doc.Titre,doc.Auteur,doc.Niveau,doc.Filiere,doc.Classe,doc['Catégorie'],doc['Matière'],doc.Genre,doc.Source].filter(Boolean).join(' '));
  }
  function actualiserTriPublicDocuments(data){
    const select=document.getElementById('docSort'); if(!select) return;
    const current=select.value||'recent';
    const base=[['recent','Plus récent'],['oldest','Plus ancien'],['az','Titre A à Z'],['za','Titre Z à A']];
    if((data||[]).some(d=>String(d.Niveau||'').trim())) base.push(['niveau','Niveau A à Z']);
    if((data||[]).some(d=>String(d.Classe||'').trim())) base.push(['classe','Classe A à Z']);
    if((data||[]).some(d=>String(d['Matière']||'').trim())) base.push(['matiere','Matière A à Z']);
    select.innerHTML=base.map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
    select.value=base.some(([v])=>v===current)?current:'recent';
  }
  function trierDocumentsClient(data) {
    const mode = document.getElementById('docSort')?.value || 'recent';
    const cle=(doc)=> mode==='niveau'?doc.Niveau : mode==='classe'?doc.Classe : mode==='matiere'?doc['Matière'] : doc.Titre;
    return [...(data || [])].sort((a,b) => {
      if (['az','za','niveau','classe','matiere'].includes(mode)) {
        const c=String(cle(a)||'').localeCompare(String(cle(b)||''),'fr',{sensitivity:'base'});
        return mode==='za' ? -c : c;
      }
      const idA = Number(a.id) || 0, idB = Number(b.id) || 0;
      return mode === 'oldest' ? idA-idB : idB-idA;
    });
  }

  function afficherPaginationSite(containerId,total,page,onChange){
    const el=document.getElementById(containerId); if(!el) return;
    const pages=Math.ceil(total/SITE_PUBLIC_PAGE_SIZE);
    el.innerHTML='';
    if(pages<=1) return;
    const add=(label,target,disabled=false,active=false)=>{
      const b=document.createElement('button'); b.type='button'; b.textContent=label; b.disabled=disabled; if(active)b.classList.add('active');
      b.addEventListener('click',()=>onChange(target)); el.appendChild(b);
    };
    add('Préc.',page-1,page<=1);
    const nums=[]; for(let i=1;i<=pages;i++){ if(i===1||i===pages||Math.abs(i-page)<=1) nums.push(i); }
    let prev=0; nums.forEach(n=>{ if(prev && n-prev>1){ const s=document.createElement('span'); s.textContent='…'; s.setAttribute('aria-hidden','true'); el.appendChild(s); } add(String(n),n,false,n===page); prev=n; });
    add('Suiv.',page+1,page>=pages);
  }

  // ---------- TAILLE DES DOCUMENTS ----------
  const TAILLES_DOCUMENTS_CACHE = new Map();
  const TAILLES_DOCUMENTS_PROMESSES = new Map();
  function vuesBadgeMarkup(documentId, isPublished){
    const id=Number(documentId);
    return isPublished===true&&Number.isSafeInteger(id)&&id>0?`<span class="document-views-badge" data-document-views data-document-id="${id}" data-view-state="loading" title="Nombre de vues"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg><span data-view-label>Chargement des vues…</span></span>`:'';
  }
  // Le bouton Travaux est rendu directement dans chaque carte concernée.
  // Il ne dépend plus du chargement asynchrone du compteur de vues ni d'un observer.
  function travauxBadgeMarkup(documentId, isPublished, privateDocumentId){
    const privateId=Number(privateDocumentId||0);
    const id=Number(documentId);
    if(privateId>0){
      return `<button type="button" class="document-works-badge" data-open-private-document-works="1" data-private-document-id="${privateId}" title="Ouvrir les travaux associés">Travaux</button>`;
    }
    if(isPublished!==true||!Number.isSafeInteger(id)||id<=0)return '';
    return `<button type="button" class="document-works-badge" data-open-document-works data-document-id="${id}" title="Ouvrir les travaux associés">Travaux</button>`;
  }
  function tailleBadgeMarkup(url, documentId, isPublished, privateDocumentId){
    const sizeMarkup=url?`<span class="document-size-badge" data-document-size data-size-url="${encodeURIComponent(String(url))}" data-size-state="loading" title="Taille du fichier"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/></svg><span data-size-label>Calcul de la taille…</span></span>`:'';
    const viewsMarkup=vuesBadgeMarkup(documentId,isPublished);
    const worksMarkup=travauxBadgeMarkup(documentId,isPublished,privateDocumentId);
    return sizeMarkup||viewsMarkup||worksMarkup?`<div class="document-meta-badges">${sizeMarkup}${viewsMarkup}${worksMarkup}</div>`:'';
  }
  async function obtenirTailleDocument(url){
    const key=String(url||'');
    if(!key)return 0;
    if(TAILLES_DOCUMENTS_CACHE.has(key))return TAILLES_DOCUMENTS_CACHE.get(key);
    if(TAILLES_DOCUMENTS_PROMESSES.has(key))return TAILLES_DOCUMENTS_PROMESSES.get(key);
    const promise=(async()=>{
      const urls=[];
      try{const cle=key.indexOf(R2_PUBLIC_URL + '/')===0?key.slice(R2_PUBLIC_URL.length+1):null;if(cle&&typeof R2_WORKER_URL!=='undefined'&&R2_WORKER_URL)urls.push(`${R2_WORKER_URL}/${cle}`);}catch(e){}
      urls.push(key);
      for(const cible of [...new Set(urls)]){
        try{
          const head=await fetch(cible,{method:'HEAD',cache:'no-store'});
          if(head.ok){
            const n=Number(head.headers.get('Content-Length')||0);
            if(Number.isFinite(n)&&n>0){TAILLES_DOCUMENTS_CACHE.set(key,n);return n;}
          }
        }catch(e){}
      }
      TAILLES_DOCUMENTS_CACHE.set(key,0);
      return 0;
    })();
    TAILLES_DOCUMENTS_PROMESSES.set(key,promise);
    try{return await promise}finally{TAILLES_DOCUMENTS_PROMESSES.delete(key)}
  }
  async function actualiserTaillesDocumentsDans(container=document){actualiserVuesDocumentsDans(container);const nodes=container.querySelectorAll?container.querySelectorAll('[data-document-size]:not([data-size-done])'):[];for(const el of nodes){el.dataset.sizeDone='1';const label=el.querySelector('[data-size-label]');const encoded=el.getAttribute('data-size-url')||'';let url='';try{url=decodeURIComponent(encoded)}catch(e){url=encoded}if(!url){if(label)label.textContent='Taille indisponible';el.dataset.sizeState='error';continue}const taille=await obtenirTailleDocument(url);if(taille>0){if(label)label.textContent=formaterTailleTelechargement(taille);el.dataset.sizeState='ready';el.title='Taille du fichier : '+formaterTailleTelechargement(taille)}else{if(label)label.textContent='Taille indisponible';el.dataset.sizeState='error'}}}
  const VUES_DOCUMENTS_EN_ATTENTE=new Map();
  let VUES_DOCUMENTS_BATCH_PROGRAMME=false;
  function programmerChargementVuesDocuments(){
    if(VUES_DOCUMENTS_BATCH_PROGRAMME)return;
    VUES_DOCUMENTS_BATCH_PROGRAMME=true;
    queueMicrotask(traiterVuesDocumentsEnAttente);
  }
  function actualiserVuesDocumentsDans(container=document){
    const nodes=[];
    if(container.matches?.('[data-document-views]:not([data-view-done])'))nodes.push(container);
    if(container.querySelectorAll)nodes.push(...container.querySelectorAll('[data-document-views]:not([data-view-done])'));
    nodes.forEach(el=>{
      el.dataset.viewDone='1';
      const id=Number(el.dataset.documentId);
      if(!Number.isSafeInteger(id)||id<=0){el.dataset.viewState='error';const label=el.querySelector('[data-view-label]');if(label)label.textContent='Vues indisponibles';return;}
      if(!VUES_DOCUMENTS_EN_ATTENTE.has(id))VUES_DOCUMENTS_EN_ATTENTE.set(id,[]);
      VUES_DOCUMENTS_EN_ATTENTE.get(id).push(el);
    });
    if(nodes.length)programmerChargementVuesDocuments();
  }
  async function traiterVuesDocumentsEnAttente(){
    VUES_DOCUMENTS_BATCH_PROGRAMME=false;
    const entrees=Array.from(VUES_DOCUMENTS_EN_ATTENTE.entries());
    VUES_DOCUMENTS_EN_ATTENTE.clear();
    for(let i=0;i<entrees.length;i+=100){
      const lot=entrees.slice(i,i+100);
      try{
        const response=await fetch(`${SUPABASE_URL}/rest/v1/rpc/compter_vues_documents`,{
          method:'POST',headers:{...HEADERS,'Content-Type':'application/json'},body:JSON.stringify({p_document_ids:lot.map(([id])=>id)})
        });
        if(!response.ok)throw new Error('HTTP '+response.status);
        const rows=await response.json();
        const compteurs=new Map((Array.isArray(rows)?rows:[]).map(row=>[Number(row.document_id),Math.max(0,Number(row.vues)||0)]));
        lot.forEach(([id,elements])=>{
          const vues=compteurs.get(id)||0;
          elements.forEach(el=>{
            const label=el.querySelector('[data-view-label]');
            if(label)label.textContent=vues.toLocaleString('fr-FR')+' '+(vues===1?'vue':'vues');
            el.dataset.viewState='ready';
            el.title=vues+' '+(vues===1?'vue enregistrée':'vues enregistrées');
          });
        });
      }catch(error){
        lot.forEach(([,elements])=>elements.forEach(el=>{const label=el.querySelector('[data-view-label]');if(label)label.textContent='Vues indisponibles';el.dataset.viewState='error';}));
        console.warn('[Vues documents] chargement impossible',error);
      }
    }
    if(VUES_DOCUMENTS_EN_ATTENTE.size)programmerChargementVuesDocuments();
  }
  const OBSERVATEUR_TAILLES_DOCUMENTS=new MutationObserver(mutations=>{for(const m of mutations)m.addedNodes.forEach(node=>{if(node.nodeType===1){if(node.matches?.('[data-document-size]')||node.querySelector?.('[data-document-size]'))actualiserTaillesDocumentsDans(node);if(node.matches?.('[data-document-views]')||node.querySelector?.('[data-document-views]'))actualiserVuesDocumentsDans(node);}})});
  if(document.body)OBSERVATEUR_TAILLES_DOCUMENTS.observe(document.body,{childList:true,subtree:true});
  window.auroreActualiserTaillesDocumentsDans=actualiserTaillesDocumentsDans;
  window.auroreActualiserVuesDocumentsDans=actualiserVuesDocumentsDans;

  // ---------- COUVERTURES DE LIVRES : PREMIÈRE PAGE DU PDF ----------
  // La couverture d'un livre est TOUJOURS la première page de son PDF, SAUF
  // si le document possède déjà une vraie image de couverture (voir plus bas
  // "Couverture_url" / "Cover_url" / "Miniature_url") : dans ce cas on
  // affiche directement cette image, sans jamais toucher au PDF — c'est la
  // méthode la plus rapide et la moins gourmande en données, exactement
  // comme sur les autres sites où les couvertures s'affichent instantanément.
  //
  // Pour les documents sans image dédiée, la première page du PDF est
  // rendue une seule fois puis conservée dans IndexedDB (pas localStorage :
  // localStorage plafonne à 5-10 Mo et, une fois ce quota atteint, chaque
  // nouvelle sauvegarde échouait SILENCIEUSEMENT — résultat, dès que la
  // bibliothèque grossissait un peu, le cache ne servait plus à rien et
  // TOUTES les couvertures étaient re-téléchargées et re-générées à chaque
  // visite. IndexedDB n'a pas cette limite basse et ne casse pas le reste
  // du site quand il est plein (favoris, "plus tard", thème, etc. utilisent
  // aussi localStorage et pouvaient être impactés par le même quota).
  const CACHE_COUVERTURES_PREMIERE_PAGE = new Map();
  const IDB_COUVERTURES_NOM = 'aurore-couvertures-db';
  const IDB_COUVERTURES_MAGASIN = 'couvertures';
  const ANCIENNE_CLEF_LOCALSTORAGE_COUVERTURES = 'aurore-couvertures-premiere-page-v1';

  let _idbCouverturesPromesse = null;
  function ouvrirIDBCouvertures() {
    if (_idbCouverturesPromesse) return _idbCouverturesPromesse;
    _idbCouverturesPromesse = new Promise((resolve) => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      try {
        const req = indexedDB.open(IDB_COUVERTURES_NOM, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_COUVERTURES_MAGASIN)) {
            db.createObjectStore(IDB_COUVERTURES_MAGASIN);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return _idbCouverturesPromesse;
  }

  // Charge tout le cache existant en mémoire une seule fois au démarrage
  // (rapide : ce sont de petites vignettes), puis migre et supprime
  // l'ancien cache localStorage s'il existe encore, pour libérer sa place.
  async function initialiserCacheCouvertures() {
    const db = await ouvrirIDBCouvertures();
    if (db) {
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_COUVERTURES_MAGASIN, 'readonly');
          const store = tx.objectStore(IDB_COUVERTURES_MAGASIN);
          const req = store.openCursor();
          req.onsuccess = (e) => {
            const curseur = e.target.result;
            if (curseur) {
              CACHE_COUVERTURES_PREMIERE_PAGE.set(curseur.key, curseur.value);
              curseur.continue();
            } else resolve();
          };
          req.onerror = () => resolve();
        } catch (e) { resolve(); }
      });
    }

    // Migration ponctuelle depuis l'ancien cache localStorage, puis nettoyage.
    try {
      const ancien = localStorage.getItem(ANCIENNE_CLEF_LOCALSTORAGE_COUVERTURES);
      if (ancien) {
        const donnees = JSON.parse(ancien) || {};
        if (db) {
          const tx = db.transaction(IDB_COUVERTURES_MAGASIN, 'readwrite');
          const store = tx.objectStore(IDB_COUVERTURES_MAGASIN);
          Object.keys(donnees).forEach(clef => {
            if (!CACHE_COUVERTURES_PREMIERE_PAGE.has(clef)) {
              CACHE_COUVERTURES_PREMIERE_PAGE.set(clef, donnees[clef]);
            }
            try { store.put(donnees[clef], clef); } catch (e) {}
          });
        }
        localStorage.removeItem(ANCIENNE_CLEF_LOCALSTORAGE_COUVERTURES);
      }
    } catch (e) {}
  }
  const CACHE_COUVERTURES_PRET = initialiserCacheCouvertures();

  function clefCouverturePremierePage(doc) {
    // Version du rendu incluse dans la clé : les anciennes vignettes basse
    // résolution ne doivent jamais être reprises après une amélioration.
    const id = String(doc?.id ?? '').trim();
    const url = String(doc?.Fichier_url ?? '').trim();
    return 'v2|' + (id || url);
  }

  function sauvegarderCouverturePremierePage(clef, dataUrl) {
    if (!clef || !dataUrl) return;
    // Écriture IndexedDB asynchrone, sans bloquer l'affichage ; chaque
    // vignette est écrite individuellement (pas de réécriture de tout le
    // cache à chaque nouvelle couverture, contrairement à l'ancien système).
    ouvrirIDBCouvertures().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_COUVERTURES_MAGASIN, 'readwrite');
        tx.objectStore(IDB_COUVERTURES_MAGASIN).put(dataUrl, clef);
      } catch (e) {}
    });
  }

  function couverturePremierePagePersistanteImmediate(doc) {
    const clef = clefCouverturePremierePage(doc);
    if (!clef) return null;
    return CACHE_COUVERTURES_PREMIERE_PAGE.get(clef) || null;
  }

  /*
   * ---------- COUVERTURES : PREMIÈRE PAGE UNIQUEMENT ----------
   *
   * Ancien problème : récupérerOctetsPDF() téléchargeait le PDF entier avant
   * de fabriquer une vignette. Pour un PDF de 50–200 Mo, cela consommait
   * inutilement le forfait mobile.
   *
   * Nouveau comportement :
   *   1. PDF.js reçoit directement l'URL du Worker v2.
   *   2. Le Worker prend en charge HTTP Range.
   *   3. PDF.js ne demande que les portions nécessaires pour obtenir la page 1.
   *   4. Une fois la page 1 rendue, elle est convertie en petite vignette JPEG.
   *   5. La vignette est conservée localement pour les visites suivantes.
   *
   * On ne précharge plus toutes les couvertures d'une liste : elles sont
   * demandées uniquement quand la ligne devient visible.
   */
  async function genererCouverturePremierePagePDF(doc) {
    const clef = clefCouverturePremierePage(doc);
    if (!clef || !doc?.Fichier_url) return null;

    const dejaEnCache = couverturePremierePagePersistanteImmediate(doc);
    if (dejaEnCache) {
      CACHE_COUVERTURES_PREMIERE_PAGE.set(clef, dejaEnCache);
      return dejaEnCache;
    }

    try {
      await chargerPdfJs();

      let source = String(doc.Fichier_url);
      const sources = [];
      try {
        const u = new URL(source, window.location.href);
        if (
          typeof R2_PUBLIC_URL !== 'undefined' &&
          u.href.indexOf(R2_PUBLIC_URL + '/') === 0 &&
          typeof R2_WORKER_URL !== 'undefined' &&
          R2_WORKER_URL
        ) {
          const cle = u.href.slice(R2_PUBLIC_URL.length + 1);
          sources.push(R2_WORKER_URL + '/' + cle);
        }
      } catch(e) {}
      sources.push(source);

      /*
       * PDF.js essaie d'abord le Worker v2 (Range), puis l'URL publique R2
       * si le flux du Worker échoue sur certains navigateurs/réseaux.
       * Le rendu reste limité à la première page : pas de téléchargement
       * volontaire du PDF complet pour fabriquer la vignette.
       */
      let pdf = null;
      let derniereErreur = null;
      for (const candidate of [...new Set(sources)]) {
        try {
          const headersPrives = doc?.privateDocumentId ? { Authorization: 'Bearer ' + String(session?.access_token || ''), apikey: SUPABASE_ANON_KEY } : undefined;
          const task = pdfjsLib.getDocument({
            url: candidate,
            httpHeaders: headersPrives,
            rangeChunkSize: 256 * 1024,
            disableAutoFetch: true,
            disableRange: false,
            disableStream: false,
            stopAtErrors: false
          });
          pdf = await task.promise;
          if (pdf?.numPages) break;
        } catch (e) {
          derniereErreur = e;
          pdf = null;
        }
      }
      if (!pdf || !pdf.numPages) {
        throw derniereErreur || new Error('PDF sans première page exploitable');
      }

      const page = await pdf.getPage(1);

      /*
       * Les cartes bibliothèque sont plus grandes que les anciennes
       * vignettes 56x56. 140 px + JPEG 0.55 créait du flou sur mobile.
       * La première page est maintenant rendue à ~360 px avec jusqu'à
       * 2x la densité écran, puis compressée en WebP.
       */
      const base = page.getViewport({scale:1});
      const largeurCible = 360;
      const scale = Math.min(
        0.8,
        largeurCible / Math.max(1, base.width)
      );
      const viewport = page.getViewport({scale});

      const canvas = document.createElement('canvas');
      const dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
      canvas.width = Math.max(1, Math.round(viewport.width * dpr));
      canvas.height = Math.max(1, Math.round(viewport.height * dpr));

      const ctx = canvas.getContext('2d', {alpha:false});
      if (!ctx) throw new Error('Contexte canvas indisponible');

      await page.render({
        canvasContext:ctx,
        viewport: viewport.clone({scale: viewport.scale * dpr})
      }).promise;

      let dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/webp', 0.82);
      } catch (e) {}
      if (!dataUrl || dataUrl === 'data:,') {
        dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      }
      CACHE_COUVERTURES_PREMIERE_PAGE.set(clef, dataUrl);
      sauvegarderCouverturePremierePage(clef, dataUrl);

      try { page.cleanup?.(); } catch(e) {}
      try { pdf.cleanup?.(); } catch(e) {}
      try { pdf.destroy?.(); } catch(e) {}

      return dataUrl;
    } catch(e) {
      console.warn(
        '[Couverture livre] première page impossible pour',
        doc?.Titre,
        e
      );
      CACHE_COUVERTURES_PREMIERE_PAGE.delete(clef);
      return null;
    }
  }


  function appliquerImageCouverture(row, doc, url, estImageReelle = false) {
    if (!url || !row?.isConnected) return;
    const wrap = row.querySelector('.icon-wrap, .admin-card-icon, .personal-doc-cover');
    if (!wrap || !wrap.isConnected) return;

    wrap.classList.add('a-couverture');
    const titre = obtenirTitreDocument(doc);
    const alt = estImageReelle
      ? titre
      : `Première page — ${titre}`;

    // Une vraie image de couverture est chargée en lazy ; une vignette
    // déjà générée depuis le PDF est injectée immédiatement.
    const chargement = 'eager';
    const img = document.createElement('img');
    img.className = 'doc-cover-img';
    img.alt = alt;
    img.loading = chargement;
    img.decoding = 'async';
    img.fetchPriority = 'high';

    // Une erreur réseau ne doit jamais laisser la vignette invisible
    // (l'ancien CSS mettait l'image à opacity:0 pendant son apparition).
    img.addEventListener('load', () => {
      img.style.opacity = '1';
      wrap.classList.remove('is-cover-loading');
    }, {once:true});
    img.addEventListener('error', () => {
      wrap.classList.remove('a-couverture','is-cover-loading');
      wrap.innerHTML = ICONS.file;
    }, {once:true});

    wrap.replaceChildren(img);
    img.src = String(url);
    if (img.complete) {
      if (img.naturalWidth > 0) wrap.classList.remove('is-cover-loading');
      else {
        wrap.classList.remove('a-couverture','is-cover-loading');
        wrap.innerHTML = ICONS.file;
      }
    }
  }

  // Affichage prioritaire de la première page : aucune recherche Google,
  // aucune attente d'une API de couverture. Le cache local est injecté
  // immédiatement ; sinon le rendu PDF démarre sans délai.
  /*
   * File d'attente légère des couvertures.
   * Maximum 2 rendus simultanés : cela évite de lancer 10/20 téléchargements
   * Range en même temps lorsque la rubrique contient beaucoup de documents.
   */
  const COUVERTURES_FILE = [];
  const COUVERTURES_EN_COURS = new Set();
  const COUVERTURES_OBSERVER = ('IntersectionObserver' in window)
    ? new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;

          const row = entry.target;
          COUVERTURES_OBSERVER.unobserve(row);

          const doc = row.__auroreDocumentCouverture;
          if (!doc) return;

          COUVERTURES_FILE.push({row, doc});
          traiterFileCouvertures();
        });
      }, {
        root:null,
        rootMargin:'250px 0px',
        threshold:0.01
      })
    : null;

  let COUVERTURES_ACTIVES = 0;
  const COUVERTURES_CONCURRENCE = 2;

  function traiterFileCouvertures() {
    while (
      COUVERTURES_ACTIVES < COUVERTURES_CONCURRENCE &&
      COUVERTURES_FILE.length
    ) {
      const item = COUVERTURES_FILE.shift();
      if (!item?.row?.isConnected || !item.doc) continue;

      const clef = clefCouverturePremierePage(item.doc);
      if (!clef || COUVERTURES_EN_COURS.has(clef)) continue;

      const dejaConnue = couverturePremierePagePersistanteImmediate(item.doc);
      if (dejaConnue) {
        appliquerImageCouverture(item.row, item.doc, dejaConnue);
        continue;
      }

      COUVERTURES_EN_COURS.add(clef);
      COUVERTURES_ACTIVES++;

      genererCouverturePremierePagePDF(item.doc)
        .then(url => {
          if (url) appliquerImageCouverture(item.row, item.doc, url);
          else item.row.querySelector('.icon-wrap, .admin-card-icon, .personal-doc-cover')?.classList.remove('is-cover-loading');
        })
        .catch(() => {
          item.row.querySelector('.icon-wrap, .admin-card-icon, .personal-doc-cover')?.classList.remove('is-cover-loading');
        })
        .finally(() => {
          COUVERTURES_EN_COURS.delete(clef);
          COUVERTURES_ACTIVES--;
          traiterFileCouvertures();
        });
    }
  }

  function appliquerCouvertureSiLivre(row, doc) {
    if (!row || !doc?.Fichier_url) return;

    // Cette fonction est désormais le point d'entrée commun à toutes les
    // bibliothèques publiques : Livres, matières et ramifications pédagogiques.
    if (typeof chargerPdfJs === 'function') chargerPdfJs().catch(() => {});

    // Pour la bibliothèque publique, la couverture est toujours un aperçu
    // fidèle de la PREMIÈRE PAGE du PDF. On ne remplace donc plus cette page
    // par une éventuelle image de couverture externe : le rendu reste
    // identique au document réellement consulté.
    row.__auroreDocumentCouverture = doc;
    const wrap = row.querySelector('.icon-wrap, .admin-card-icon, .personal-doc-cover');
    if (wrap) wrap.classList.add('is-cover-loading');

    // Le cache est consulté immédiatement. Sans cache, chaque carte attend
    // son entrée dans la zone proche de l'écran avant de lancer PDF.js.
    const dejaConnue = couverturePremierePagePersistanteImmediate(doc);
    if (dejaConnue) {
      appliquerImageCouverture(row, doc, dejaConnue);
      return;
    }

    if (COUVERTURES_OBSERVER) {
      COUVERTURES_OBSERVER.observe(row);
    } else if (!COUVERTURES_FILE.some(x => x.row === row)) {
      COUVERTURES_FILE.push({row, doc});
      traiterFileCouvertures();
    }
  }

  // Les couvertures de première page sont activées pour toutes les listes de
  // documents du site. La couverture correspond toujours à la première page du PDF.
  // Toutes les cartes représentant un document PDF utilisent la même source :\n  // la première page réelle du PDF. Le drapeau historique reste conservé pour\n  // compatibilité avec les anciens parcours, mais ne doit plus empêcher une\n  // couverture lorsqu'un Fichier_url existe.\n  let COUVERTURES_PREMIERE_PAGE_ACTIVES = true;

  // Même aperçu pour les deux espaces d'administration : la première page du
  // PDF devient la vignette du document, sans modifier les actions métier.
  function appliquerCouvertureAdmin(card, doc) {
    if (!card || !doc?.Fichier_url) return;
    card.__auroreDocumentCouverture = doc;
    const dejaConnue = couverturePremierePagePersistanteImmediate(doc);
    if (dejaConnue) {
      appliquerImageCouverture(card, doc, dejaConnue);
      return;
    }
    if (!COUVERTURES_FILE.some(x => x.row === card)) COUVERTURES_FILE.push({row:card, doc});
    traiterFileCouvertures();
  }

  window.auroreAppliquerCouverturePremierePage = appliquerCouvertureAdmin;

  function obtenirTitreDocument(doc) {
    const valeurs = [
      doc?.Titre,
      doc?.titre,
      doc?.Title,
      doc?.title,
      doc?.Nom,
      doc?.nom,
      doc?.name
    ];
    const titre = valeurs.find(v => v != null && String(v).trim() !== '');
    return String(titre || 'Document sans titre').trim();
  }

  /* ---------- PARTAGE DES DOCUMENTS ---------- */
  // Le partage public ne doit jamais exposer directement l'URL du PDF/R2.
  // Le lien partagé reste sur le domaine Aurore afin que le récepteur arrive
  // sur le site et que les métadonnées Open Graph du site soient utilisées
  // par WhatsApp, notamment le logo déclaré dans og:image.
  function obtenirUrlDocumentPartage(doc) {
    const id = doc?.id ?? doc?.ID ?? doc?.document_id;
    if (id == null || String(id).trim() === '') return '';
    try {
      const url = new URL(location.origin + location.pathname);
      url.search = '';
      url.hash = '';
      url.searchParams.set('document', String(id));
      // Depuis l'espace personnel, le lien transporte aussi une intention
      // d'accès à l'espace partagé. Cela ne donne jamais accès à l'espace
      // privé : le visiteur doit accepter explicitement l'invitation.
      const boutonPersonnel = auroreBoutonMenuDocumentActif?.closest?.('#personalSpace .aurore-personal-document-row');
      if (boutonPersonnel && session?.id) {
        url.searchParams.set('sharedSpace', '1');
        url.searchParams.set('owner', String(session.id));
      }
      return url.href;
    } catch (_) {
      return `${location.origin}/?document=${encodeURIComponent(String(id))}`;
    }
  }

  function obtenirTextePartageDocument(doc) {
    const titre = obtenirTitreDocument(doc);
    return `${titre}\nConsultez ce document sur Hesed — Archives.`;
  }

  async function partagerDocument(doc) {
    const url = obtenirUrlDocumentPartage(doc);
    if (!url) { alert('Le lien de ce document n’est pas disponible pour le partage.'); return; }
    const title = obtenirTitreDocument(doc);
    const text = obtenirTextePartageDocument(doc);
    try {
      if (navigator.share) {
        await navigator.share({title, text, url});
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        alert('Lien du document copié. Vous pouvez maintenant le coller dans WhatsApp.');
      } else {
        window.prompt('Copiez le lien du document :', url);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        try {
          await navigator.clipboard.writeText(url);
          alert('Lien du document copié. Vous pouvez maintenant le partager.');
        } catch (_) {
          window.prompt('Copiez le lien du document :', url);
        }
      }
    }
  }

  function partagerDocumentWhatsApp(doc) {
    const url = obtenirUrlDocumentPartage(doc);
    if (!url) { alert('Le lien de ce document n’est pas disponible pour WhatsApp.'); return; }
    const texte = `${obtenirTextePartageDocument(doc)}\n${url}`;
    const wa = `https://wa.me/?text=${encodeURIComponent(texte)}`;
    window.open(wa, '_blank', 'noopener,noreferrer');
  }

  async function copierLienDocument(doc) {
    const url = obtenirUrlDocumentPartage(doc);
    if (!url) { alert('Le lien de ce document n’est pas disponible.'); return; }
    try {
      await navigator.clipboard.writeText(url);
      alert('Lien du document copié.');
    } catch (_) {
      window.prompt('Copiez le lien du document :', url);
    }
  }

  /* ---------- MENU DOCUMENT : PORTAIL GLOBAL ----------
   * Le menu n'est volontairement plus enfant de la carte.
   * Il est créé directement dans <body>, ce qui élimine les conflits avec
   * overflow, transform, z-index et les re-rendus de la liste.
   * (Utilisé par les cartes admin et l'espace personnel — inchangé.)
   */
  let auroreMenuDocumentActif = null;
  let auroreBoutonMenuDocumentActif = null;

  function obtenirMenuDocumentGlobal() {
    let menu = document.getElementById('auroreDocumentShareMenu');
    if (menu) return menu;

    menu = document.createElement('div');
    menu.id = 'auroreDocumentShareMenu';
    menu.className = 'doc-share-menu aurore-document-share-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-hidden', 'true');
    menu.innerHTML = `
      <button type="button" data-share-document="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Partager</span></button>
      <button type="button" data-share-whatsapp="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Partager sur WhatsApp</span></button>
      <button type="button" data-copy-document-link="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Copier le lien</span></button>`;
    document.body.appendChild(menu);
    return menu;
  }

  function fermerMenusPartageDocuments() {
    const menu = document.getElementById('auroreDocumentShareMenu');
    if (menu) {
      menu.classList.remove('open');
      menu.setAttribute('aria-hidden', 'true');
    }
    document.querySelectorAll('.doc-share-menu.open').forEach(m => {
      if (m !== menu) m.classList.remove('open');
    });
    if (auroreBoutonMenuDocumentActif) {
      auroreBoutonMenuDocumentActif.setAttribute('aria-expanded', 'false');
    }
    auroreMenuDocumentActif = null;
    auroreBoutonMenuDocumentActif = null;
  }

  function ouvrirMenuPartageDocument(more) {
    if (!more) return false;
    const row = more.closest('.doc-row, .admin-card, .aurore-personal-document-row');
    const index = row ? Number(row.dataset.documentIndex) : -1;
    const doc = row?._auroreDocument || row?.__auroreDocumentCouverture || (Number.isInteger(index) ? documentsCourants?.[index] : null);
    if (!doc) {
      console.warn('[Aurore] Menu impossible : document introuvable.');
      return false;
    }

    const menu = obtenirMenuDocumentGlobal();
    const dejaOuvert = menu.classList.contains('open') && auroreBoutonMenuDocumentActif === more;
    fermerMenusPartageDocuments();
    if (dejaOuvert) return false;

    auroreMenuDocumentActif = doc;
    auroreBoutonMenuDocumentActif = more;

    // Affichage temporaire pour mesurer correctement le menu.
    menu.style.visibility = 'hidden';
    menu.style.left = '12px';
    menu.style.top = '12px';
    menu.classList.add('open');
    menu.setAttribute('aria-hidden', 'false');

    const rect = more.getBoundingClientRect();
    const marge = 12;
    const largeur = Math.min(230, Math.max(180, window.innerWidth - marge * 2));
    menu.style.width = largeur + 'px';
    const hauteur = menu.getBoundingClientRect().height || 150;

    let left = rect.right - largeur;
    left = Math.max(marge, Math.min(left, window.innerWidth - largeur - marge));
    let top = rect.bottom + 8;
    if (top + hauteur > window.innerHeight - marge) top = rect.top - hauteur - 8;
    top = Math.max(marge, Math.min(top, window.innerHeight - hauteur - marge));

    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.visibility = '';
    more.setAttribute('aria-expanded', 'true');
    return true;
  }

  window.auroreOuvrirMenuDocument = ouvrirMenuPartageDocument;

  /* ---------- MENU DOCUMENT : CARTE PDF (bibliothèque / livres / récents) ----------
   * Nouveau comportement demandé : dans la vignette de couverture PDF, seul le
   * bouton à trois points reste visible en permanence, à l'angle de la
   * couverture. Un clic dessus ouvre — juste en dessous de ce bouton, à
   * l'intérieur de la carte — un seul menu qui regroupe TOUTES les actions
   * (Lire, Télécharger, Favori, Plus tard, Case, Partager, Partager WhatsApp,
   * Copier le lien, Signaler). Chaque bouton du menu garde exactement le même
   * gestionnaire de clic qu'auparavant : rien n'est supprimé, seulement
   * regroupé et masqué tant que le menu n'est pas ouvert.
   * Ce mécanisme ne concerne que les cartes de la grille PDF publique
   * (.doc-row) ; les cartes admin et l'espace personnel continuent d'utiliser
   * le portail global ci-dessus, inchangé.
   */
  let auroreCarteActionsPortailActif = null;
  let auroreCarteActionsPortailRow = null;

  function fermerToutesCartesActionsDocument(exceptRow) {
    document.querySelectorAll('.doc-row.aurore-carte-menu-ouverte').forEach(r => {
      if (r === exceptRow) return;
      fermerCarteActionsDocument(r);
    });
  }

  function fermerCarteActionsDocument(row) {
    if (!row) return;
    const actions = row.querySelector(':scope > .doc-actions') || (auroreCarteActionsPortailRow === row ? auroreCarteActionsPortailActif : null);
    if (actions?.classList.contains('aurore-actions-portaled')) {
      actions.classList.remove('aurore-actions-portaled');
      actions.style.cssText = '';
      row.appendChild(actions);
      if (auroreCarteActionsPortailRow === row) { auroreCarteActionsPortailActif = null; auroreCarteActionsPortailRow = null; }
    }
    row.classList.remove('aurore-carte-menu-ouverte');
    row.querySelector(':scope > .doc-more-btn')?.setAttribute('aria-expanded', 'false');
  }

  function basculerCarteActionsDocument(row, moreBtn) {
    if (!row) return;
    const dejaOuverte = row.classList.contains('aurore-carte-menu-ouverte');
    fermerToutesCartesActionsDocument(row);
    fermerMenusPartageDocuments();
    if (dejaOuverte) {
      fermerCarteActionsDocument(row);
      return;
    }
    const actions = row.querySelector(':scope > .doc-actions');
    if (!actions) return;
    row.classList.add('aurore-carte-menu-ouverte');
    moreBtn?.setAttribute('aria-expanded', 'true');
    // Le panneau est rendu dans body : aucun overflow, transform ou conteneur
    // de grille ne peut rogner les libellés sur petit écran.
    const rect = moreBtn.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(260, window.innerWidth - margin * 2);
    // Le menu est déplacé dans document.body : conserver explicitement
    // le document source sur le panneau pour les actions déléguées (hors ligne).
    actions._auroreDocument = row._auroreDocument || null;
    actions.classList.add('aurore-actions-portaled');
    auroreCarteActionsPortailActif = actions;
    auroreCarteActionsPortailRow = row;
    document.body.appendChild(actions);
    actions.style.width = width + 'px';
    actions.style.maxWidth = 'calc(100vw - ' + (margin * 2) + 'px)';
    actions.style.maxHeight = 'calc(100dvh - ' + (margin * 2) + 'px)';
    actions.style.overflowY = 'auto';
    actions.style.overflowX = 'hidden';
    const height = actions.getBoundingClientRect().height;
    let left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin));
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - margin) top = rect.top - height - 8;
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
    actions.style.left = left + 'px';
    actions.style.top = top + 'px';
  }

  function fermerTouteInterfaceActionsDocument() {
    fermerMenusPartageDocuments();
    fermerToutesCartesActionsDocument(null);
  }

  // Un seul gestionnaire capture la chaîne complète : ouverture + actions.
  document.addEventListener('click', function(e) {
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    const more = target?.closest?.('[data-document-more]');

    if (more) {
      e.preventDefault();
      e.stopPropagation();
      const carteRow = more.closest('.doc-row');
      const estCarteAdmin = more.closest('.admin-card');
      if (carteRow && !estCarteAdmin) {
        basculerCarteActionsDocument(carteRow, more);
      } else {
        ouvrirMenuPartageDocument(more);
      }
      return;
    }

    const action = target?.closest?.('#auroreDocumentShareMenu [data-share-document],#auroreDocumentShareMenu [data-share-whatsapp],#auroreDocumentShareMenu [data-copy-document-link]');
    if (action) {
      e.preventDefault();
      e.stopPropagation();

      // Garder la référence avant de fermer le menu.
      const documentData = auroreMenuDocumentActif;
      if (!documentData) return;
      fermerMenusPartageDocuments();

      if (action.hasAttribute('data-share-document')) {
        Promise.resolve(partagerDocument(documentData)).catch(err => console.warn('[Aurore] Partage:', err));
      } else if (action.hasAttribute('data-share-whatsapp')) {
        partagerDocumentWhatsApp(documentData);
      } else {
        Promise.resolve(copierLienDocument(documentData)).catch(err => console.warn('[Aurore] Copie:', err));
      }
      return;
    }

    if (
      !target?.closest?.('#auroreDocumentShareMenu') &&
      !target?.closest?.('.doc-row.aurore-carte-menu-ouverte .doc-actions, .doc-actions.aurore-actions-portaled')
    ) {
      fermerTouteInterfaceActionsDocument();
    }
  }, true);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') fermerTouteInterfaceActionsDocument();
  });
  window.addEventListener('resize', fermerTouteInterfaceActionsDocument);
  window.addEventListener('scroll', fermerTouteInterfaceActionsDocument, true);

  // Bouton « trois points » posé à l'angle de la couverture, en dehors du
  // panneau d'actions (toujours visible, même quand le menu est fermé).
  function boutonPlusCarteDocumentMarkup() {
    return `<button type="button" class="doc-more-btn" data-document-more="1" aria-label="Options du document" aria-haspopup="true" aria-expanded="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="12" cy="19" r="1.8"></circle></svg></button>`;
  }

  // Panneau unique regroupant toutes les actions d'un document, ouvert par le
  // bouton ci-dessus. Les boutons ci-dessous portent exactement les mêmes
  // attributs data-* qu'auparavant : les gestionnaires de clic attachés par
  // rendreListeDocuments()/rendreRecentsAvecOutils() n'ont pas besoin de changer.
  // L'ouverture se fait depuis la carte/document. Aucun mini-bloc « Ouvrir »
  // séparé ne doit être affiché sous la couverture PDF.
  function boutonOuvrirCarteDocumentMarkup() {
    return '';
  }

  function panneauActionsCarteDocumentMarkup(telechargementOk) {
    return `<div class="doc-actions" role="menu">
      <button type="button" class="dl" data-lire="1" role="menuitem"><span class="share-icon">${ICONS.eye || '▶'}</span><span>Lire</span></button>
      ${telechargementOk?`<button type="button" class="dl" data-telecharger-maintenant="1" role="menuitem"><span class="share-icon">⬇</span><span>Télécharger maintenant</span></button>`:''}
      <button type="button" class="dl" data-save-offline="1" role="menuitem"><span class="share-icon">⇩</span><span data-offline-label>Sauvegarder hors ligne</span></button>
      <button type="button" class="dl" data-favori="1" aria-pressed="false" role="menuitem"><span class="share-icon">♡</span><span>Favori</span></button>
      <button type="button" class="dl" data-plus-tard="1" role="menuitem"><span class="share-icon">＋</span><span>Plus tard</span></button>
      <button type="button" class="dl" data-case="1" role="menuitem"><span class="share-icon">▣</span><span>Ranger dans une case</span></button>
      <button type="button" data-share-document="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Partager</span></button>
      <button type="button" data-share-whatsapp="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Partager sur WhatsApp</span></button>
      <button type="button" data-copy-document-link="1" role="menuitem"><span class="share-icon">${ICONS.share}</span><span>Copier le lien</span></button>
      <button type="button" class="dl" data-signaler="1" role="menuitem"><span class="share-icon">⚑</span><span>Signaler</span></button>
    </div>`;
  }

  // Branche les gestionnaires communs (Lire, Télécharger, Favori, Plus tard,
  // Case, Signaler, Partager, Partager WhatsApp, Copier le lien) sur un panneau
  // d'actions donné, puis referme la carte après toute action choisie.
  function brancherActionsCarteDocument(row, doc) {
    row._auroreDocument = doc;
    if (!doc || !doc.Fichier_url || doc.Telechargement_autorise === false) row.querySelector('[data-save-offline]')?.remove();
    if (doc && doc.Fichier_url && doc.Telechargement_autorise !== false && window.HesedOffline) {
      window.HesedOffline.isSaved(doc.Fichier_url).then(function(saved) {
        if (!row.isConnected) return;
        const button = row.querySelector("[data-save-offline]");
        if (button && saved) { button.dataset.offlineState = "saved"; const label = button.querySelector("[data-offline-label]"); if (label) label.textContent = "Disponible hors ligne"; }
      }).catch(function(){});
    }
    const ouvrirDocumentCarte = () => doc && doc._hesedOffline && window.HesedOffline?.open ? window.HesedOffline.open(doc).catch(err=>console.warn('[Hesed hors ligne]',err)) : ouvrirLecteurPDF(doc);
    row.querySelector('[data-ouvrir-pdf]')?.addEventListener('click',(e)=>{
      e.preventDefault();
      e.stopPropagation();
      fermerCarteActionsDocument(row);
      ouvrirDocumentCarte();
    });
    row.querySelector('[data-lire]')?.addEventListener('click',ouvrirDocumentCarte);
    row.querySelector('[data-telecharger-maintenant]')?.addEventListener('click',()=>telechargerDocumentAvecProgression(doc));
    row.querySelector('[data-signaler]')?.addEventListener('click',()=>ouvrirSignalement(doc));
    row.querySelector('[data-favori]')?.addEventListener('click',()=>basculerFavoriDocument(doc,row.querySelector('[data-favori]')));
    row.querySelector('[data-plus-tard]')?.addEventListener('click',()=>ajouterDocumentPlusTard(doc,row.querySelector('[data-plus-tard]')));
    row.querySelector('[data-case]')?.addEventListener('click',(e)=>{
      e.preventDefault();
      e.stopPropagation();
      if(typeof window.ouvrirChoixCaseDocument==='function') window.ouvrirChoixCaseDocument(doc);
      // stopPropagation() ci-dessus empêche l'événement d'atteindre le
      // gestionnaire de fermeture posé sur .doc-actions : on referme donc
      // explicitement la carte ici.
      fermerCarteActionsDocument(row);
    });
    row.querySelector('[data-share-document]')?.addEventListener('click',()=>{
      Promise.resolve(partagerDocument(doc)).catch(err => console.warn('[Aurore] Partage:', err));
    });
    row.querySelector('[data-share-whatsapp]')?.addEventListener('click',()=>{
      partagerDocumentWhatsApp(doc);
    });
    row.querySelector('[data-copy-document-link]')?.addEventListener('click',()=>{
      Promise.resolve(copierLienDocument(doc)).catch(err => console.warn('[Aurore] Copie:', err));
    });
    // N'importe quelle action choisie referme le panneau de la carte.
    // (L'ouverture/fermeture du panneau via le bouton "trois points" est gérée
    // par le gestionnaire de clic délégué global, plus bas — inutile de la
    // dupliquer ici.)
    row.querySelector('.doc-actions')?.addEventListener('click', (e) => {
      if (e.target.closest('button')) fermerCarteActionsDocument(row);
    });

    // Un clic sur la carte ouvre directement le document dans le lecteur intégré.
    row.addEventListener('click', (e) => {
      if (e.target.closest('button, a, input, select, textarea, .doc-actions')) return;
      ouvrirDocumentCarte();
    });
  }

  // API partagée : construit une carte identique à celles de la Bibliothèque,
  // avec le même aperçu PDF, le même menu à trois points et les mêmes actions.
  window.auroreCreerCarteDocumentBibliotheque = function(doc, options = {}) {
    const row = document.createElement('div');
    row.className = 'doc-row';
    row._auroreDocument = doc;
    const telechargementOk = doc.Telechargement_autorise !== false;
    const contexte = [options.context, doc.Niveau && 'Niveau : ' + doc.Niveau,
      doc.Filiere && 'Filière : ' + doc.Filiere,
      (doc['Catégorie'] || doc.Type) && 'Catégorie : ' + (doc['Catégorie'] || doc.Type),
      doc.Genre && 'Genre : ' + doc.Genre].filter(Boolean).join(' · ');
    const titreDocument = obtenirTitreDocument(doc);
    row.dataset.documentTitle = titreDocument;
    row.innerHTML = '<div class="info"><div class="icon-wrap">' + ICONS.file + '</div><div class="doc-main-info">' +
      '<div class="titre" title="' + echapperHtmlPub(titreDocument) + '">' + echapperHtmlPub(titreDocument) + '</div>' +
      '<div class="meta">Déposé par ' + echapperHtmlPub(doc.Auteur || 'anonyme') + (telechargementOk ? '' : ' · Lecture seule') + '</div>' +
      (contexte ? '<div class="doc-context">' + echapperHtmlPub(contexte) + '</div>' : '') +
      (options.offlineSizeLabel ? '<div class="document-meta-badges"><span class="document-size-badge" data-size-state="ready" title="Taille du fichier"><span>' + echapperHtmlPub(options.offlineSizeLabel) + '</span></span>' + vuesBadgeMarkup(doc.id, doc.Publie === true) + travauxBadgeMarkup(doc.id, doc.Publie === true, doc.privateDocumentId) + '</div>' : tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true, doc.privateDocumentId)) + '</div></div>' +
      boutonOuvrirCarteDocumentMarkup() + boutonPlusCarteDocumentMarkup() + panneauActionsCarteDocumentMarkup(telechargementOk);
    brancherActionsCarteDocument(row, doc);
    actualiserEtatActionsDocument(row, doc);
    actualiserTaillesDocumentsDans(row);
    if (doc.Fichier_url) queueMicrotask(() => { if (row.isConnected) appliquerCouvertureSiLivre(row, options.offlineBlobUrl ? Object.assign({},doc,{Fichier_url:options.offlineBlobUrl}) : doc); });
    return row;
  };

  function ensureOrigineDocumentsStyles() {
    if (document.getElementById('aurore-origin-groups-styles')) return;
    const style = document.createElement('style');
    style.id = 'aurore-origin-groups-styles';
    style.textContent = '.aurore-origin-groups{display:flex;flex-direction:column;gap:16px;margin-top:20px}.aurore-origin-group{margin:0;padding:14px;border:1px solid var(--bordure,rgba(0,0,0,.1));border-radius:18px;background:var(--card-bg,rgba(255,255,255,.55))}.aurore-origin-group-head{margin:0 0 11px;padding:2px 4px 9px;border-bottom:1px solid var(--bordure,rgba(0,0,0,.08));display:flex;align-items:center;justify-content:space-between;gap:12px}.aurore-origin-kicker{display:block;font-size:.62rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;opacity:.62;margin-bottom:3px}.aurore-origin-group h3{margin:0;font-size:1rem;color:var(--encre,#111)}.aurore-origin-group p{margin:3px 0 0;font-size:.72rem;color:var(--gris,#687080)}.aurore-origin-count,.aurore-resource-count{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 8px;border-radius:999px;background:color-mix(in srgb,var(--theme-primary,#6d28d9) 10%,transparent);color:var(--theme-primary,#6d28d9);font-size:.7rem;font-weight:900;flex:0 0 auto}.aurore-origin-group-list{margin:0}.aurore-origin-empty{display:flex;align-items:center;gap:10px;padding:14px;border:1px dashed var(--bordure,rgba(0,0,0,.14));border-radius:12px;color:var(--gris,#687080);font-size:.76rem}.aurore-origin-empty-icon{width:24px;height:24px;display:grid;place-items:center;opacity:.68}.aurore-origin-empty-icon svg{width:18px;height:18px}.aurore-origin-group-list .doc-row:last-child{margin-bottom:0}.aurore-resource-overview{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.aurore-resource-panel{min-width:0;border:1px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 16%,var(--bordure));border-radius:15px;background:color-mix(in srgb,var(--papier,#fff) 95%,var(--theme-primary,#6d28d9) 5%);overflow:hidden}.aurore-resource-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 13px 9px}.aurore-resource-panel-head-main{min-width:0}.aurore-resource-more{border:0;background:transparent;color:var(--theme-primary,#6d28d9);font-size:.68rem;font-weight:900;padding:6px 2px;cursor:pointer;white-space:nowrap}.aurore-resource-more:active{transform:translateY(1px)}.aurore-general-resource-list{display:flex!important;flex-direction:column!important;gap:12px!important}.aurore-general-resource-list .doc-row{border-radius:14px}border-bottom:1px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 10%,var(--bordure))}.aurore-resource-panel-kicker{display:block;font-size:.59rem;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:var(--theme-primary,#6d28d9);opacity:.8;margin-bottom:2px}.aurore-resource-panel h4{margin:0;color:var(--encre,#111);font-size:.86rem;line-height:1.25}.aurore-resource-panel p{margin:3px 0 0;color:var(--gris,#687080);font-size:.66rem;line-height:1.35}.aurore-resource-window{height:255px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:9px;background:color-mix(in srgb,var(--fond,#f7f5fb) 82%,var(--theme-primary,#6d28d9) 2%);scrollbar-width:thin}.aurore-resource-window:focus-visible{outline:2px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 38%,transparent);outline-offset:-2px}.aurore-resource-list{display:flex!important;flex-direction:column!important;gap:9px!important;margin:0!important}.aurore-resource-list .doc-row{padding:10px 11px!important;border-radius:12px!important;box-shadow:none!important;background:var(--papier,#fff)!important}.aurore-resource-list .doc-row .info{gap:9px}.aurore-resource-list .doc-row .icon-wrap{width:44px;height:44px;border-radius:9px}.aurore-resource-list .doc-row .icon-wrap.a-couverture{width:48px;height:48px}.aurore-resource-list .doc-row .titre{font-size:.76rem}.aurore-resource-list .doc-row .meta{font-size:.63rem}.aurore-resource-list .doc-row .doc-context{font-size:.61rem;line-height:1.3}.aurore-resource-list .doc-row .doc-actions{width:100%;margin-left:0}.aurore-community-window{height:290px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:2px 2px 2px 0;scrollbar-width:thin}.aurore-community-window .doc-list{margin:0!important}@media(max-width:820px){.aurore-resource-overview{grid-template-columns:1fr}}@media(max-width:620px){.aurore-origin-group{padding:11px}.aurore-resource-window{height:230px}.aurore-community-window{height:255px}.aurore-resource-panel-head{padding:11px 11px 8px}}';
    document.head.appendChild(style);
  }
  ensureOrigineDocumentsStyles();

  /*
   * Présentation publique des documents = bibliothèque Aurore.
   * On conserve la logique des actions existantes, mais les documents publics
   * sont affichés en cartes PDF : couverture en haut, titre visible dessous,
   * puis métadonnées et actions. Portée strictement à #screen-docs pour ne
   * pas modifier les cartes admin ou l'espace personnel.
   */
  (function appliquerPresentationBibliothequeDocuments(){
    if (document.getElementById('aurore-bibliotheque-docs-style')) return;
    const style = document.createElement('style');
    style.id = 'aurore-bibliotheque-docs-style';
    style.textContent = `
      /* Accès direct au PDF : petit bouton permanent sur chaque carte publique. */
      .doc-open-btn{
        position:relative!important;
        left:auto!important;
        top:auto!important;
        z-index:4!important;
        align-self:stretch!important;
        width:calc(100% - 22px)!important;
        margin:0 11px 10px!important;
        box-sizing:border-box!important;
        display:flex!important;
        align-items:center!important;
        justify-content:center!important;
        gap:6px!important;
        min-height:36px!important;
        padding:7px 10px!important;
        border:1px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 42%,var(--bordure,#ddd))!important;
        border-radius:10px!important;
        background:color-mix(in srgb,var(--theme-primary,#6d28d9) 10%,var(--fond,#f7f5fb))!important;
        color:var(--theme-strong,var(--theme-primary,#6d28d9))!important;
        box-shadow:0 3px 10px rgba(0,0,0,.06)!important;
        font-size:.68rem!important;
        line-height:1.1!important;
        font-weight:900!important;
        cursor:pointer!important;
        transition:transform .15s ease,background .15s ease,border-color .15s ease,box-shadow .15s ease!important;
      }
      .doc-open-btn:hover{
        transform:translateY(-1px)!important;
        background:color-mix(in srgb,var(--theme-primary,#6d28d9) 16%,var(--fond,#f7f5fb))!important;
        border-color:var(--theme-primary,#6d28d9)!important;
        box-shadow:0 6px 14px rgba(0,0,0,.09)!important;
      }
      .doc-open-btn span:first-child{font-size:.82rem!important;line-height:1!important}
      .doc-open-btn:active{transform:translateY(0)!important}
      .doc-open-btn:focus-visible{outline:2px solid var(--theme-primary,#6d28d9)!important;outline-offset:2px!important}

      #screen-docs .doc-list:not(.aurore-resource-list){
        display:grid!important;
        grid-template-columns:repeat(auto-fill,minmax(150px,1fr))!important;
        gap:14px!important;
        align-items:start!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row{
        position:relative!important;
        display:flex!important;
        flex-direction:column!important;
        min-width:0!important;
        overflow:visible!important;
        padding:0!important;
        border-radius:16px!important;
        background:var(--papier,#fff)!important;
        border:1px solid color-mix(in srgb,var(--theme-primary,#6d28d9) 12%,var(--bordure,#ddd))!important;
        box-shadow:0 4px 14px rgba(0,0,0,.06)!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row > .info{
        display:flex!important;
        flex-direction:column!important;
        align-items:stretch!important;
        gap:0!important;
        width:100%!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .icon-wrap{
        position:relative!important;
        width:100%!important;
        height:auto!important;
        aspect-ratio:1/1!important;
        min-height:150px!important;
        max-height:none!important;
        flex:0 0 auto!important;
        border-radius:16px 16px 8px 8px!important;
        overflow:hidden!important;
        display:flex!important;
        align-items:center!important;
        justify-content:center!important;
        background:color-mix(in srgb,var(--theme-primary,#6d28d9) 7%,var(--fond,#f7f5fb))!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .icon-wrap.a-couverture{
        background:#fff!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .doc-cover-img{
        width:100%!important;
        height:100%!important;
        object-fit:cover!important;
        display:block!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .doc-main-info{
        min-width:0!important;
        padding:10px 11px 11px!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .titre{
        display:-webkit-box!important;
        -webkit-line-clamp:2!important;
        -webkit-box-orient:vertical!important;
        overflow:hidden!important;
        font-size:.78rem!important;
        line-height:1.28!important;
        font-weight:800!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .meta{
        margin-top:5px!important;
        font-size:.62rem!important;
        line-height:1.3!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .doc-context{
        font-size:.58rem!important;
        line-height:1.3!important;
        margin-top:3px!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .doc-size-badge{
        margin-top:5px!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row > .doc-more-btn{
        position:absolute!important;
        z-index:5!important;
        top:8px!important;
        right:8px!important;
        width:32px!important;
        height:32px!important;
        border-radius:50%!important;
        backdrop-filter:blur(7px)!important;
        background:rgba(255,255,255,.9)!important;
        box-shadow:0 2px 8px rgba(0,0,0,.14)!important;
      }
      #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row > .doc-actions{
        margin:0!important;
        width:100%!important;
        padding:0 10px 10px!important;
        box-sizing:border-box!important;
      }
      @media(max-width:420px){
        #screen-docs .doc-list:not(.aurore-resource-list){
          grid-template-columns:repeat(2,minmax(0,1fr))!important;
          gap:10px!important;
        }
        #screen-docs .doc-list:not(.aurore-resource-list) > .doc-row .icon-wrap{
          min-height:0!important;
        }
      }
    `;
    document.head.appendChild(style);
  })();

  function estDocumentAurore(doc) {
    const source = normaliserRechercheSite(doc?.Source);
    const auteur = normaliserRechercheSite(doc?.Auteur);
    return source === normaliserRechercheSite('Aurore — Content Factory') ||
      source.startsWith(normaliserRechercheSite('Hesed — Dépôt administrateur')) ||
      source.startsWith(normaliserRechercheSite('Hesed — Association')) ||
      auteur === 'aurore';
  }

  function typeRessourceAurore(doc) {
    const valeurs = [
      doc?.document_type,
      doc?.resource_type,
      doc?.resourceType,
      doc?.['Type de ressource'],
      doc?.['Type de contenu'],
      doc?.Type,
      doc?.Genre,
      doc?.metadata?.classification?.resource_type,
      doc?.metadata?.resource_type,
      doc?.Titre
    ].filter(v => v != null && String(v).trim() !== '').map(v => normaliserRechercheSite(v)).join(' | ');

    if (/(^|[| ])qcm|quiz|questions? a choix|questionnaire/.test(valeurs)) return 'qcm';
    if (/(^|[| ])exerc|exos|travaux diriges|td\b|application/.test(valeurs)) return 'exercices';
    if (/revision|synthese|resume|fiche de revision|notions essentielles|formules essentielles/.test(valeurs)) return 'revision';
    if (/cours|lecon|chapitre|lesson/.test(valeurs)) return 'cours';
    if (/autre|divers/.test(valeurs)) return 'autres';
    return 'cours';
  }

  function ouvrirVueRessourceAuroreCommunaute() {
    oublierVueBibliothequeRechargement();
    const items = (documentsCourants || []).filter(doc => !estDocumentAurore(doc));
    const content = document.getElementById('docsContent');
    if (!content) return;

    const matiereNom = etat.matiere?.nom || '';
    const niveauLabel = (etat.classe?.dbNiveaux?.[0]) || (etat.feuilleArbre?.dbNiveaux?.[0]) || (etat.sousNiveau?.dbNiveaux?.[0]) || '';
    document.getElementById('docsTitle').textContent =
      [etat.categorie?.nom, etat.serieChoisie?.nom || etat.feuilleArbre?.nom || etat.sousNiveau?.nom || niveauLabel, matiereNom, 'Documents de la communauté']
        .filter(Boolean).join(' — ');
    const back = document.querySelector('#screen-docs .back-btn');
    if (back) back.setAttribute('data-back', 'matieres');

    afficherEcran('screen-docs');

    if (!items.length) {
      content.innerHTML = '<div class="doc-empty friendly-empty"><div class="icon-wrap">' + ICONS.folder + '</div><h3>Aucun document de la communauté</h3><p>Cette section sera enrichie progressivement.</p></div>';
      return;
    }

    const list = document.createElement('div');
    list.className = 'doc-list';
    trierDocumentsClient(items).forEach(doc => {
      const row = document.createElement('div');
      row.className = 'doc-row';
      row._auroreDocument = doc;
      const telechargementOk = doc.Telechargement_autorise !== false;
      const contexte = [
        doc.Niveau && 'Niveau : ' + doc.Niveau,
        doc.Filiere && 'Filière : ' + doc.Filiere,
        (doc['Catégorie'] || doc.Type) && 'Catégorie : ' + (doc['Catégorie'] || doc.Type),
        doc.Genre && 'Genre : ' + doc.Genre
      ].filter(Boolean).join(' · ');
      const titreDocument = obtenirTitreDocument(doc);
      row.dataset.documentTitle = titreDocument;
      row.innerHTML =
        '<div class="info"><div class="icon-wrap">' + ICONS.file + '</div><div class="doc-main-info">' +
        '<div class="titre" title="' + echapperHtmlPub(titreDocument) + '">' + echapperHtmlPub(titreDocument) + '</div>' +
        '<div class="meta">Déposé par ' + (doc.Auteur || 'anonyme') + (telechargementOk ? '' : ' · Lecture seule') + '</div>' +
        (contexte ? '<div class="doc-context">' + echapperHtmlPub(contexte) + '</div>' : '') +
        tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true, doc.privateDocumentId) + '</div></div>' +
        boutonOuvrirCarteDocumentMarkup() + boutonPlusCarteDocumentMarkup() + panneauActionsCarteDocumentMarkup(telechargementOk);
      brancherActionsCarteDocument(row, doc);
      actualiserEtatActionsDocument(row, doc);
      actualiserTaillesDocumentsDans(row);
      if (doc?.Fichier_url) {
        // Le rendu doit être lancé après l'insertion de la ligne dans le DOM.
        // Cette liste construit d'abord les lignes, puis les monte dans le DOM.
        // Le microtask permet donc à la même file de couverture de démarrer
        // exactement comme dans « Récemment publié ».
        queueMicrotask(() => {
          if (row.isConnected) appliquerCouvertureSiLivre(row, doc);
        });
      }
      list.appendChild(row);
    });

    content.innerHTML = '';
    content.appendChild(list);
    document.getElementById('docsPager')?.replaceChildren();
    window.scrollTo({top: 0, behavior: 'auto'});
  }

  function ouvrirVueRessourceAurore(type, titre) {
    oublierVueBibliothequeRechargement();
    const items = (documentsCourants || [])
      .filter(estDocumentAurore)
      .filter(doc => typeRessourceAurore(doc) === type);
    const content = document.getElementById('docsContent');
    if (!content) return;

    const matiereNom = etat.matiere?.nom || '';
    const niveauLabel = (etat.classe?.dbNiveaux?.[0]) || (etat.feuilleArbre?.dbNiveaux?.[0]) || (etat.sousNiveau?.dbNiveaux?.[0]) || '';
    const serieLabel = etat.filiere ? ' — Série ' + etat.filiere : '';
    document.getElementById('docsTitle').textContent =
      [etat.categorie?.nom, etat.serieChoisie?.nom || etat.feuilleArbre?.nom || etat.sousNiveau?.nom || niveauLabel, matiereNom, 'Hesed — ' + titre]
        .filter(Boolean).join(' — ');
    const back = document.querySelector('#screen-docs .back-btn');
    if (back) back.setAttribute('data-back', 'matieres');

    afficherEcran('screen-docs');

    if (!items.length) {
      content.innerHTML = '<div class="doc-empty friendly-empty"><div class="icon-wrap">' + ICONS.folder + '</div><h3>Aucune ressource dans cette rubrique</h3><p>Cette section sera enrichie progressivement.</p></div>';
      return;
    }

    const list = document.createElement('div');
    list.className = 'doc-list aurore-general-resource-list';
    trierDocumentsClient(items).forEach(doc => list.appendChild((() => {
      const row = document.createElement('div');
      row.className = 'doc-row';
      row._auroreDocument = doc;
      const telechargementOk = doc.Telechargement_autorise !== false;
      const contexte = [
        doc.Niveau && 'Niveau : ' + doc.Niveau,
        doc.Filiere && 'Filière : ' + doc.Filiere,
        (doc['Catégorie'] || doc.Type) && 'Catégorie : ' + (doc['Catégorie'] || doc.Type),
        doc.Genre && 'Genre : ' + doc.Genre
      ].filter(Boolean).join(' · ');
      const titreDocument = obtenirTitreDocument(doc);
      row.dataset.documentTitle = titreDocument;
      row.innerHTML =
        '<div class="info"><div class="icon-wrap">' + ICONS.file + '</div><div class="doc-main-info">' +
        '<div class="titre" title="' + echapperHtmlPub(titreDocument) + '">' + echapperHtmlPub(titreDocument) + '</div>' +
        '<div class="meta">Déposé par ' + (doc.Auteur || 'Hesed') + (telechargementOk ? '' : ' · Lecture seule') + '</div>' +
        (contexte ? '<div class="doc-context">' + contexte + '</div>' : '') +
        tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true, doc.privateDocumentId) + '</div></div>' +
        boutonOuvrirCarteDocumentMarkup() + boutonPlusCarteDocumentMarkup() + panneauActionsCarteDocumentMarkup(telechargementOk);
      brancherActionsCarteDocument(row, doc);
      actualiserEtatActionsDocument(row, doc);
      actualiserTaillesDocumentsDans(row);
      if (doc?.Fichier_url) {
        // La ligne doit d'abord être montée dans le DOM. Le rendu de couverture
        // est donc déclenché au microtask suivant, exactement comme dans
        // « Récemment publié » où list.appendChild(row) précède cet appel.
        queueMicrotask(() => {
          if (row.isConnected) appliquerCouvertureSiLivre(row, doc);
        });
      }
      return row;
    })()));

    content.innerHTML = '';
    content.appendChild(list);
    document.getElementById('docsPager')?.replaceChildren();
    window.scrollTo({top: 0, behavior: 'auto'});
  }

  function rendreListeDocuments(content, data, afficherCouverturesRomans = false, separerOrigines = false) {
    // Toute liste publique de documents peut afficher la première page réelle
    // du PDF. Le paramètre historique afficherCouverturesRomans est conservé
    // uniquement pour compatibilité avec les anciens appels.
    if (typeof chargerPdfJs === 'function' && Array.isArray(data) && data.some(doc => doc?.Fichier_url)) {
      chargerPdfJs().catch(() => {});
    }
    documentsCourants = Array.isArray(data) ? data : [];
    if (documentsCourants.length === 0) {
      content.innerHTML = '<div class="doc-empty friendly-empty"><div class="icon-wrap">'+ICONS.folder+'</div><h3>Aucun document disponible pour le moment.</h3><p>Cette rubrique sera enrichie progressivement.</p></div>';
      return;
    }

    const root = document.createElement('div');
    root.className = separerOrigines ? 'aurore-origin-groups' : 'doc-list';
    content.innerHTML = '';
    content.appendChild(root);

    const documentsTries = trierDocumentsClient(documentsCourants);

    const creerLigne = doc => {
      const row = document.createElement('div');
      row.className = 'doc-row';
      row._auroreDocument = doc;
      const telechargementOk = doc.Telechargement_autorise !== false;
      const contexte = [
        doc.Niveau && 'Niveau : ' + doc.Niveau,
        doc.Filiere && 'Filière : ' + doc.Filiere,
        (doc['Catégorie'] || doc.Type) && 'Catégorie : ' + (doc['Catégorie'] || doc.Type),
        doc.Genre && 'Genre : ' + doc.Genre
      ].filter(Boolean).join(' · ');
      const titreDocument = obtenirTitreDocument(doc);
      row.dataset.documentTitle = titreDocument;
      row.innerHTML =
        '<div class="info">' +
          '<div class="icon-wrap">' + ICONS.file + '</div>' +
          '<div class="doc-main-info">' +
            '<div class="titre" title="' + echapperHtmlPub(titreDocument) + '">' + echapperHtmlPub(titreDocument) + '</div>' +
            '<div class="meta">Déposé par ' + (doc.Auteur || 'anonyme') + (telechargementOk ? '' : ' · Lecture seule') + '</div>' +
            (contexte ? '<div class="doc-context">' + contexte + '</div>' : '') +
            tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true, doc.privateDocumentId) +
          '</div>' +
        '</div>' +
        boutonOuvrirCarteDocumentMarkup() +
        boutonPlusCarteDocumentMarkup() +
        panneauActionsCarteDocumentMarkup(telechargementOk);
      brancherActionsCarteDocument(row, doc);
      actualiserEtatActionsDocument(row, doc);
      actualiserTaillesDocumentsDans(row);
      if (doc?.Fichier_url) {
        // Le rendu doit être lancé après l'insertion de la ligne dans le DOM.
        // Cette liste construit d'abord les lignes, puis les monte dans le DOM.
        // Le microtask permet donc à la même file de couverture de démarrer
        // exactement comme dans « Récemment publié ».
        queueMicrotask(() => {
          if (row.isConnected) appliquerCouvertureSiLivre(row, doc);
        });
      }
      return row;
    };

    if (!separerOrigines) {
      documentsTries.forEach(doc => root.appendChild(creerLigne(doc)));
      return;
    }

    const auroreDocs = documentsTries.filter(estDocumentAurore);
    const communauteDocs = documentsTries.filter(doc => !estDocumentAurore(doc));

    const auroreSection = document.createElement('section');
    auroreSection.className = 'aurore-origin-group aurore-origin-group-aurore';
    auroreSection.innerHTML = '<div class="aurore-origin-group-head"><div><span class="aurore-origin-kicker">Bibliothèque pédagogique</span><h3>Documents Hesed</h3><p>Ressources produites et publiées par Hesed, regroupées par usage.</p></div><span class="aurore-origin-count">' + auroreDocs.length + '</span></div>';

    const overview = document.createElement('div');
    overview.className = 'aurore-resource-overview';

    const types = [
      {key:'cours',title:'Cours',desc:'Pour apprendre et comprendre les notions.'},
      {key:'revision',title:'Fiches de révision',desc:'Pour mémoriser l’essentiel avant de réviser.'},
      {key:'exercices',title:'Exercices',desc:'Pour pratiquer et vérifier sa maîtrise.'},
      {key:'qcm',title:'QCM',desc:'Pour se tester rapidement sur les notions.'},
      {key:'autres',title:'Autres documents',desc:'Les autres ressources documentaires.'}
    ];

    types.forEach(type => {
      const items = auroreDocs.filter(doc => typeRessourceAurore(doc) === type.key);
      const panel = document.createElement('section');
      panel.className = 'aurore-resource-panel';
      panel.dataset.resourceType = type.key;
      panel.innerHTML = '<div class="aurore-resource-panel-head"><div class="aurore-resource-panel-head-main"><span class="aurore-resource-panel-kicker">Hesed</span><h4>' + type.title + '</h4><p>' + type.desc + '</p></div><div style="display:flex;align-items:center;gap:8px"><span class="aurore-resource-count">' + items.length + '</span><button type="button" class="aurore-resource-more" aria-label="Voir tous les ' + type.title.toLowerCase() + '">Voir plus</button></div></div>';
      panel.querySelector('.aurore-resource-more')?.addEventListener('click', () => ouvrirVueRessourceAurore(type.key, type.title));

      const windowBox = document.createElement('div');
      windowBox.className = 'aurore-resource-window';
      windowBox.tabIndex = 0;

      const list = document.createElement('div');
      list.className = 'doc-list aurore-general-resource-list';

      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'aurore-origin-empty';
        empty.innerHTML = '<div class="aurore-origin-empty-icon">' + ICONS.folder + '</div><span>Aucune ressource dans cette rubrique pour le moment.</span>';
        list.appendChild(empty);
      } else {
        items.forEach(doc => list.appendChild(creerLigne(doc)));
      }

      windowBox.appendChild(list);
      panel.appendChild(windowBox);
      overview.appendChild(panel);
    });

    auroreSection.appendChild(overview);
    root.appendChild(auroreSection);

    const commSection = document.createElement('section');
    commSection.className = 'aurore-origin-group aurore-origin-group-communaute';
    commSection.innerHTML = '<div class="aurore-origin-group-head"><div><span class="aurore-origin-kicker">Contribution</span><h3>Documents de la communauté</h3><p>Ressources déposées puis validées par la communauté.</p></div><div style="display:flex;align-items:center;gap:8px"><span class="aurore-origin-count">' + communauteDocs.length + '</span><button type="button" class="aurore-resource-more" aria-label="Voir tous les documents de la communauté">Voir plus</button></div></div>';
    commSection.querySelector('.aurore-resource-more')?.addEventListener('click', () => ouvrirVueRessourceAuroreCommunaute());

    if (!communauteDocs.length) {
      const empty = document.createElement('div');
      empty.className = 'aurore-origin-empty';
      empty.innerHTML = '<div class="aurore-origin-empty-icon">' + ICONS.folder + '</div><span>Aucun document de la communauté dans cette matière pour le moment.</span>';
      commSection.appendChild(empty);
    } else {
      const commOverview = document.createElement('div');
      commOverview.className = 'aurore-resource-overview';
      const commTypes = [
        {key:'cours',title:'Fiches de cours',desc:'Les cours et fiches pédagogiques déposés par la communauté.'},
        {key:'revision',title:'Fiches de révision',desc:'Les synthèses et fiches de révision.'},
        {key:'qcm',title:'QCM',desc:'Les questionnaires à choix multiples.'},
        {key:'autres',title:'Autres documents',desc:'Les autres ressources documentaires.'}
      ];
      commTypes.forEach(type => {
        const items = communauteDocs.filter(doc => typeRessourceAurore(doc) === type.key);
        const panel = document.createElement('section');
        panel.className = 'aurore-resource-panel';
        panel.dataset.resourceType = 'community-' + type.key;
        panel.innerHTML = '<div class="aurore-resource-panel-head"><div class="aurore-resource-panel-head-main"><span class="aurore-resource-panel-kicker">Communauté</span><h4>' + type.title + '</h4><p>' + type.desc + '</p></div><div style="display:flex;align-items:center;gap:8px"><span class="aurore-resource-count">' + items.length + '</span><button type="button" class="aurore-resource-more" aria-label="Voir tous les ' + type.title.toLowerCase() + ' de la communauté">Voir plus</button></div></div>';
        panel.querySelector('.aurore-resource-more')?.addEventListener('click', () => ouvrirVueRessourceAuroreCommunaute());
        const windowBox = document.createElement('div');
        windowBox.className = 'aurore-resource-window';
        const list = document.createElement('div');
        list.className = 'doc-list aurore-general-resource-list';
        if (!items.length) {
          const empty = document.createElement('div');
          empty.className = 'aurore-origin-empty';
          empty.innerHTML = '<div class="aurore-origin-empty-icon">' + ICONS.folder + '</div><span>Aucun document dans cette rubrique.</span>';
          list.appendChild(empty);
        } else items.forEach(doc => list.appendChild(creerLigne(doc)));
        windowBox.appendChild(list);
        panel.appendChild(windowBox);
        commOverview.appendChild(panel);
      });
      commSection.appendChild(commOverview);
    }
    root.appendChild(commSection);
  }

  async function allerDocuments(matiere) {
    oublierVueBibliothequeRechargement();
    // Les sections scolaires utilisent elles aussi la couverture de première page.
    COUVERTURES_PREMIERE_PAGE_ACTIVES = true;
    etat.matiere = matiere;

    const niveauLabel = (etat.classe?.dbNiveaux?.[0]) || (etat.feuilleArbre?.dbNiveaux?.[0]) || (etat.sousNiveau?.dbNiveaux?.[0]) || '';
    const serieNom = etat.serieChoisie?.nom || '';
    const contexteNom = etat.classe?.nom || etat.feuilleArbre?.nom || serieNom || etat.sousNiveau?.nom || niveauLabel;
    const serieLabel = etat.filiere ? ' — Série ' + etat.filiere : '';
    document.getElementById('docsTitle').textContent =
      `${etat.categorie.nom} — ${contexteNom}${serieLabel} — ${matiere.nom}`;
    majFilAriane();
    document.querySelector('#screen-docs .back-btn').setAttribute('data-back', 'matieres');
    afficherEcran('screen-docs');

    const content = document.getElementById('docsContent');
    const loadingId = window.HesedLoading?.show(content, {variant:'rows', count:5, label:'Chargement des documents'});
    if (!loadingId) content.innerHTML = '<p style="color:var(--gris);font-size:.9rem;">Chargement des documents…</p>';

    // Une série peut momentanément être sélectionnée sans classe (notamment
    // après restauration/navigation). Dans ce cas on ne fabrique jamais
    // "Niveau=eq." vide : la série est filtrée par Filiere et les documents
    // publiés sont récupérés tous niveaux de la série. Avec une classe connue,
    // le filtre Niveau reste précis.
    // Les valeurs affichées dans l'arbre peuvent être plus explicites que
    // celles stockées en base (ex. « Série C » dans l'interface, « C » en DB).
    // On normalise uniquement la valeur de la série avant la requête afin de
    // ne pas perdre les documents de Seconde C.
    const serieDb = etat.filiere
      ? normaliserRechercheSite(etat.filiere)
          .replace(/^serie\s+/,'')
          .trim()
          .toUpperCase()
      : '';
    const divisionDb = etat.division ? String(etat.division).trim() : '';

    const filtresBase = [
      niveauLabel ? `Niveau=eq.${encodeURIComponent(niveauLabel)}` : '',
      `${encodeURIComponent('Catégorie')}=eq.${encodeURIComponent(etat.categorie.nom)}`,
      `${encodeURIComponent('Matière')}=eq.${encodeURIComponent(matiere.nom)}`,
      'Publie=eq.true'
    ].filter(Boolean);
    if (serieDb) filtresBase.push(`Filiere=eq.${encodeURIComponent(serieDb)}`);

    // La navigation peut renvoyer seulement la division « C » alors que
    // Supabase stocke la classe complète (« Seconde C »). On tente d'abord
    // le filtre précis, puis on retire UNIQUEMENT Classe si celui-ci ne
    // retourne rien. Le niveau + la série restent alors actifs.
    const filtresPrecises = [...filtresBase];
    if (divisionDb && divisionDb.length > 1) {
      filtresPrecises.push(`Classe=eq.${encodeURIComponent(divisionDb)}`);
    }
    filtresPrecises.push('order=id.desc');

    async function recupererDocumentsAvecRepli(filtres) {
      const query = filtres.join('&');
      const res = await fetch(`${SUPABASE_URL}/rest/v1/Document?select=*&${query}`, { headers: HEADERS });
      if (!res.ok) throw new Error("Statut HTTP " + res.status);
      return res.json();
    }

    try {
      // Les listes lisent la même source multi-emplacements que les compteurs.
      // Les anciennes colonnes restent une compatibilité pour les parcours sans node_key.
      const placementContext = window.HesedGetCurrentSubjectContext?.();
      if (placementContext?.nodeKey) {
        const placementResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/aurora_list_published_documents_for_placement`, {
          method: 'POST',
          headers: { ...HEADERS, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_node_key: placementContext.nodeKey,
            p_subject_name: matiere.nom,
            p_category: normaliserRechercheSite(etat.categorie?.nom) === 'documents' ? null : etat.categorie.nom
          }),
          cache: 'no-store'
        });
        if (!placementResponse.ok) {
          throw new Error('Lecture des emplacements impossible (HTTP ' + placementResponse.status + ').');
        }
        const placedDocuments = await placementResponse.json();
        if (loadingId && !window.HesedLoading?.isCurrent(content, loadingId)) return;
        documentsCourants = Array.isArray(placedDocuments) ? placedDocuments : [];
        memoriserDocumentsPublicsHorsLigne(cleCacheDocumentsPublics(matiere),documentsCourants);
        actualiserTriPublicDocuments(documentsCourants);
        docsPageCourante = 1;
        if (document.getElementById('docsSearch')) document.getElementById('docsSearch').value = '';
        afficherDocumentsPublicsAvecOutils();
        if (loadingId) window.HesedLoading?.finish(content, loadingId);
        return;
      }

      let brutes = await recupererDocumentsAvecRepli(filtresPrecises);

      // Si la classe/division transmise par l'arbre n'est pas au même format
      // que la colonne Classe, on conserve les documents valides du niveau
      // et de la série au lieu d'afficher une rubrique vide.
      if (!brutes.length && divisionDb) {
        brutes = await recupererDocumentsAvecRepli([...filtresBase, 'order=id.desc']);
      }
      // La requête Supabase applique déjà les filtres de niveau, série,
      // catégorie, matière et publication. Ne repasser aucun filtre
      // secondaire ici : l'ancien helper filtreSerieSiDisponible() n'existe
      // plus dans le dépôt et provoquait un ReferenceError, ce qui envoyait
      // l'interface dans « Impossible de charger les documents » même quand
      // Supabase avait correctement répondu.
      if (loadingId && !window.HesedLoading?.isCurrent(content, loadingId)) return;
      const data = Array.isArray(brutes) ? brutes : [];
      documentsCourants = Array.isArray(data) ? data : [];
      memoriserDocumentsPublicsHorsLigne(cleCacheDocumentsPublics(matiere),documentsCourants);
      actualiserTriPublicDocuments(documentsCourants);
      docsPageCourante = 1;
      if(document.getElementById('docsSearch')) document.getElementById('docsSearch').value = '';
      afficherDocumentsPublicsAvecOutils();
      if (loadingId) window.HesedLoading?.finish(content, loadingId);
    } catch (err) {
      console.warn('[Aurore] Chargement documents public impossible:', err);
      const cacheLocal=lireDocumentsPublicsHorsLigne(cleCacheDocumentsPublics(matiere));
      if(cacheLocal&&cacheLocal.length){
        documentsCourants=cacheLocal;
        actualiserTriPublicDocuments(documentsCourants);
        docsPageCourante=1;
        afficherDocumentsPublicsAvecOutils();
        signalerActualisationDocumentsHorsLigne(content);
        if(loadingId)window.HesedLoading?.finish(content,loadingId);
        return;
      }
      if (loadingId) {
        window.HesedLoading?.fail(content, loadingId, {
          title:'Impossible de charger les documents',
          message:'Le contenu n’a pas pu être récupéré. Vérifiez votre connexion puis réessayez.',
          retry:()=>allerDocuments(matiere)
        });
      } else {
        content.innerHTML = `<div class="doc-empty"><div class="icon-wrap">${ICONS.warning}</div><h3>Impossible de charger les documents</h3><p>Le contenu n’a pas pu être récupéré pour le moment. Veuillez réessayer dans quelques instants.</p></div>`;
      }
    }
  }

  let docsPageCourante = 1;
  function afficherDocumentsPublicsAvecOutils(){
    const content=document.getElementById('docsContent');
    const q=normaliserRechercheSite(document.getElementById('docsSearch')?.value||'');
    const filtered=(documentsCourants||[]).filter(doc=>!q||valeurTexteDocument(doc).includes(q));
    const sorted=trierDocumentsClient(filtered);

    // Vue d'ensemble : toutes les ressources de la matière restent sur une
    // seule page. Les listes Aurore et Communauté possèdent leurs propres
    // fenêtres de défilement pour éviter une page interminable.
    if(!sorted.length){
      content.innerHTML='<div class="site-empty-filter">Aucun document ne correspond à votre recherche.</div>';
      afficherPaginationSite('docsPager',0,1,()=>{});
      return;
    }

    docsPageCourante=1;
    rendreListeDocuments(content, sorted, COUVERTURES_PREMIERE_PAGE_ACTIVES, true);
    afficherPaginationSite('docsPager',0,1,()=>{});
  }
  document.getElementById('docSort').addEventListener('change', () => { docsPageCourante=1; afficherDocumentsPublicsAvecOutils(); });
  document.getElementById('docsSearch')?.addEventListener('input', () => { docsPageCourante=1; afficherDocumentsPublicsAvecOutils(); });

  // ---------- LIVRES ET ROMANS ----------
  async function allerLivres() {
    memoriserVueBibliothequeRechargement({view:'genres'});
    const grid = document.getElementById('genreGrid');
    const loadingId = window.HesedLoading?.show(grid, {variant:'tiles', count:6, label:'Chargement des rayons de la bibliothèque'});
    if (!loadingId) grid.innerHTML = '<p style="color:var(--gris);">Chargement de la bibliothèque…</p>';
    etat = { niveau:null, sousNiveau:null, serieChoisie:null, classe:null, categorie:null, filiere:null, division:null, matiere:null, cheminArbre:[], feuilleArbre:null };
    document.getElementById('breadcrumb').innerHTML = '';
    afficherEcran('screen-livres');
    window.HesedLibraryCards?.show('library');
    try{
      const genresEnCache=JSON.parse(localStorage.getItem('hesed_library_genres_offline_v1')||'null');
      if(Array.isArray(genresEnCache)&&genresEnCache.length)GENRES.splice(0,GENRES.length,...genresEnCache);
    }catch(_){}

    // Charge le référentiel partagé : les nouveaux genres ajoutés par l'administration
    // apparaissent sans modifier le code ni reconnecter le connecteur.
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/aurore_library_genres?select=name,slug,sort_order&active=eq.true&order=sort_order.asc,name.asc`, { headers: HEADERS, cache: 'no-store' });
      if (response.ok) {
        const rows = await response.json();
        if (Array.isArray(rows) && rows.length) {
          GENRES.splice(0, GENRES.length, ...rows.map(row => ({
            nom: String(row.name || '').trim(),
            mono: String(row.name || '').trim().split(/\\s+/).map(part => part[0] || '').join('').slice(0,2).toUpperCase() || 'Li'
          })).filter(row => row.nom));
          try{localStorage.setItem('hesed_library_genres_offline_v1',JSON.stringify(GENRES));}catch(_){}
          const genreSelect = document.getElementById('f_genre');
          if (genreSelect) {
            const selected = genreSelect.value;
            genreSelect.innerHTML = '<option value="">Choisir</option>';
            GENRES.forEach(g => {
              const option = document.createElement('option');
              option.value = g.nom; option.textContent = g.nom;
              genreSelect.appendChild(option);
            });
            genreSelect.value = selected;
          }
        }
      }
    } catch (error) { console.warn('[Hesed Bibliothèque] Référentiel des genres indisponible, liste locale conservée.', error); }
    if (loadingId && !window.HesedLoading?.isCurrent(grid, loadingId)) return;
    // Prépare pdf.js pendant que l’utilisateur choisit le genre.
    if (typeof chargerPdfJs === 'function') chargerPdfJs().catch(() => {});
    grid.innerHTML = '';
    GENRES.forEach(g => {
      const card = document.createElement('button');
      card.className = 'matiere-card';
      card.style.setProperty('--accent', COULEURS.violet);
      card.innerHTML = `<div class="mono">${g.mono}</div><div class="nom">${g.nom}</div><span class="badge"><span class="hesed-inline-skeleton" aria-label="Compteur en chargement"></span></span>`;
      card.onclick = () => allerDocumentsLivre(g);
      grid.appendChild(card);
    });
    if (loadingId) window.HesedLoading?.finish(grid, loadingId);

    // NB : nécessite que la colonne "Genre" existe dans Document (voir migration
    // SQL fournie : ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "Genre" text;).
    fetch(`${SUPABASE_URL}/rest/v1/Document?select=Genre&${encodeURIComponent('Catégorie')}=eq.${encodeURIComponent('Livres')}&Publie=eq.true`, { headers: HEADERS })
      .then(res => res.ok ? res.json() : [])
      .then(rows => {
        const compte = {};
        rows.forEach(r => { compte[r.Genre] = (compte[r.Genre] || 0) + 1; });
        grid.querySelectorAll('.matiere-card').forEach((card, i) => {
          const n = compte[GENRES[i].nom] || 0;
          card.querySelector('.badge').textContent = n + (n > 1 ? ' livres' : ' livre');
        });
      })
      .catch(() => {});
  }

  async function allerDocumentsLivre(genre) {
    memoriserVueBibliothequeRechargement({view:'genre',genre:String(genre?.nom||'').trim()});
    // Les couvertures sont actives uniquement ici, dans l'emplacement Romans.
    COUVERTURES_PREMIERE_PAGE_ACTIVES = true;
    document.getElementById('docsTitle').textContent = `Bibliothèque — ${genre.nom}`;
    document.querySelector('#screen-docs .back-btn').setAttribute('data-back', 'livres');
    afficherEcran('screen-docs');

    const content = document.getElementById('docsContent');
    const loadingId = window.HesedLoading?.show(content, {variant:'rows', count:5, label:'Chargement des livres'});
    if (!loadingId) content.innerHTML = '<p style="color:var(--gris);font-size:.9rem;">Chargement des livres…</p>';

    const query = `${encodeURIComponent('Catégorie')}=eq.${encodeURIComponent('Livres')}&Genre=eq.${encodeURIComponent(genre.nom)}&Publie=eq.true`;
    const cacheDocsKey=cleCacheDocumentsPublics(null,genre);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/Document?select=*&${query}`, { headers: HEADERS });
      if (!res.ok) throw new Error("Statut HTTP " + res.status);
      const data = await res.json();
      if (loadingId && !window.HesedLoading?.isCurrent(content, loadingId)) return;
      // Les résultats utilisent eux aussi la première page comme couverture.
      COUVERTURES_PREMIERE_PAGE_ACTIVES = true;
      memoriserDocumentsPublicsHorsLigne(cacheDocsKey,data);
      rendreListeDocuments(content, data, true);
      if (loadingId) window.HesedLoading?.finish(content, loadingId);
    } catch (err) {
      const cacheLocal=lireDocumentsPublicsHorsLigne(cacheDocsKey);
      if(cacheLocal&&cacheLocal.length){
        rendreListeDocuments(content,cacheLocal,true);
        signalerActualisationDocumentsHorsLigne(content);
        if(loadingId)window.HesedLoading?.finish(content,loadingId);
        return;
      }
      if (loadingId) {
        window.HesedLoading?.fail(content, loadingId, {
          title:'Impossible de charger les documents',
          message:'La liste de la bibliothèque est momentanément indisponible.',
          retry:()=>allerDocumentsLivre(genre)
        });
      } else {
        content.innerHTML = `<div class="doc-empty"><div class="icon-wrap">${ICONS.warning}</div><h3>Impossible de charger les documents</h3><p>Le contenu n’a pas pu être récupéré pour le moment. Veuillez réessayer dans quelques instants.</p></div>`;
      }
    }
  }

  document.getElementById('btnLivres').querySelector('.icon-wrap').innerHTML = ICONS.book;
  document.getElementById('btnLivres').addEventListener('click', allerLivres);

  // ---------- BOUTONS RETOUR GÉNÉRIQUES ----------
  document.querySelectorAll('[data-back]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cible=btn.getAttribute('data-back');
      // Les boutons explicitement marqués « home » vont toujours à l'accueil,
      // même si l'historique contient un écran précédent.
      if(cible==='home'){
        allerAccueil();
        return;
      }
      if (history.state && history.state.aurasterNavigation) {
        history.back();
        return;
      }
      if(cible==='level') afficherEcran('screen-level');
      else if(cible==='livres') allerLivres();
      else if(cible==='matieres') afficherEcran('screen-matieres');
    });
  });

  // ---------- ÉCRAN DÉPÔT ----------
  document.getElementById('btnDeposer').addEventListener('click', () => {
    afficherEcran('screen-deposer');
    document.getElementById('breadcrumb').innerHTML = '';
    const connecte = !!session;
    document.getElementById('depotConnexionRequise').style.display = connecte ? 'none' : 'block';
    document.getElementById('depotFormCard').style.display = connecte ? 'block' : 'none';
  });
  document.getElementById('btnConnexionDepuisDepot').addEventListener('click', demarrerConnexionGoogle);

  // ---------- DOCUMENTS RÉCEMMENT PUBLIÉS (accueil → écran dédié) ----------
  // Lecture publique (comme tout document publié) filtrée sur la colonne
  // "Mis_en_avant" (sélection admin indépendante — voir migration SQL fournie
  // et basculerMiseEnAvantDocument()). Tant que cette colonne n'existe pas
  // encore côté Supabase, la requête échoue proprement et l'écran affiche
  // l'état vide plutôt que de casser la page.
  (function(){
    const card=document.getElementById('homeRecentsCta');
    if(!card) return;
    const open=()=>{
      document.getElementById('breadcrumb').innerHTML='';
      afficherEcran('screen-recents');
      chargerDocumentsRecents();
    };
    card.addEventListener('click',open);
    card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
  })();

  function tagsClassementDocument(doc) {
    return [
      doc.Niveau && doc.Niveau !== 'Livres' ? doc.Niveau : null,
      doc.Filiere ? 'Série ' + doc.Filiere : null,
      doc['Catégorie'] || null,
      doc['Matière'] || doc.Genre || null
    ].filter(Boolean);
  }

  let documentsRecentsCourants = [];
  let recentsPageCourante = 1;
  function rendreRecentsAvecOutils(){
    const content=document.getElementById('recentsContent');
    const q=normaliserRechercheSite(document.getElementById('recentsSearch')?.value||'');
    const select=document.getElementById('recentsSort');
    const current=select?.value||'recent';

    if(select){
      const opts=[['recent','Plus récent'],['oldest','Plus ancien'],['az','Titre A à Z'],['za','Titre Z à A']];
      if((documentsRecentsCourants||[]).some(d=>String(d.Niveau||'').trim())) opts.push(['niveau','Niveau A à Z']);
      if((documentsRecentsCourants||[]).some(d=>String(d.Classe||'').trim())) opts.push(['classe','Classe A à Z']);
      if((documentsRecentsCourants||[]).some(d=>String(d['Matière']||'').trim())) opts.push(['matiere','Matière A à Z']);
      select.innerHTML=opts.map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
      select.value=opts.some(([v])=>v===current)?current:'recent';
    }

    const mode=select?.value||'recent';
    let data=(documentsRecentsCourants||[]).filter(doc=>!q||valeurTexteDocument(doc).includes(q));
    data.sort((a,b)=>{
      const cle=(doc)=> mode==='niveau'?doc.Niveau : mode==='classe'?doc.Classe : mode==='matiere'?doc['Matière'] : doc.Titre;
      if(['az','za','niveau','classe','matiere'].includes(mode)){
        const c=String(cle(a)||'').localeCompare(String(cle(b)||''),'fr',{sensitivity:'base'});
        return mode==='za'?-c:c;
      }
      const aId=Number(a.id)||0,bId=Number(b.id)||0;
      return mode==='oldest'?aId-bId:bId-aId;
    });

    const pages=Math.max(1,Math.ceil(data.length/SITE_PUBLIC_PAGE_SIZE));
    recentsPageCourante=Math.min(recentsPageCourante,pages);

    if(!data.length){
      content.innerHTML='<div class="site-empty-filter">Aucun document ne correspond à votre recherche.</div>';
      afficherPaginationSite('recentsPager',0,1,()=>{});
      return;
    }

    const startIndex=(recentsPageCourante-1)*SITE_PUBLIC_PAGE_SIZE;
    const list=document.createElement('div');
    // IMPORTANT : les documents récemment publiés utilisent exactement
    // le même composant que la bibliothèque publique (.doc-list / .doc-row).
    // Seules les actions propres à cette section sont conservées.
    list.className='doc-list';

    content.innerHTML='';
    content.appendChild(list);

    data.slice(startIndex,startIndex+SITE_PUBLIC_PAGE_SIZE).forEach(doc=>{
      const row=document.createElement('div');
      row.className='doc-row';
      const telechargementOk=doc.Telechargement_autorise!==false;
      const contexte=[
        doc.Niveau && `Niveau : ${doc.Niveau}`,
        doc.Filiere && `Filière : ${doc.Filiere}`,
        (doc['Catégorie']||doc.Type) && `Catégorie : ${doc['Catégorie']||doc.Type}`,
        doc.Genre && `Genre : ${doc.Genre}`
      ].filter(Boolean).join(' · ');
      const titreDocument=obtenirTitreDocument(doc);
      row.dataset.documentTitle=titreDocument;

      row.innerHTML=`
        <div class="info">
          <div class="icon-wrap">${ICONS.file}</div>
          <div class="doc-main-info">
            <div class="titre" title="${echapperHtmlPub(titreDocument)}">${echapperHtmlPub(titreDocument)}</div>
            <div class="meta">Déposé par ${echapperHtmlPub(doc.Auteur||'anonyme')}${telechargementOk?'':' · Lecture seule'}</div>
            ${contexte?`<div class="doc-context">${echapperHtmlPub(contexte)}</div>`:''}
            ${tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true, doc.privateDocumentId)}
          </div>
        </div>
        ${boutonOuvrirCarteDocumentMarkup()}
        ${boutonPlusCarteDocumentMarkup()}
        ${panneauActionsCarteDocumentMarkup(telechargementOk)}`;

      row._auroreDocument=doc;
      brancherActionsCarteDocument(row, doc);

      actualiserEtatActionsDocument(row,doc);
      list.appendChild(row);

      // Même vignette : première page réelle du PDF, comme dans la bibliothèque.
      if(doc.Fichier_url && typeof appliquerCouvertureSiLivre==='function'){
        appliquerCouvertureSiLivre(row,doc);
      }
    });

    afficherPaginationSite('recentsPager',data.length,recentsPageCourante,p=>{
      recentsPageCourante=p;
      rendreRecentsAvecOutils();
    });
  }

  async function chargerDocumentsRecents() {
    const content = document.getElementById('recentsContent');
    content.innerHTML = '<p class="admin-empty">Chargement…</p>';
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/Document?select=*&Publie=eq.true&Mis_en_avant=eq.true&order=id.desc&limit=100`, { headers: HEADERS });
      if (!res.ok) throw new Error("Statut HTTP " + res.status);
      const data = await res.json();
      documentsRecentsCourants=Array.isArray(data)?data:[];
      recentsPageCourante=1;
      if(document.getElementById('recentsSearch')) document.getElementById('recentsSearch').value='';
      if(!documentsRecentsCourants.length){
        content.innerHTML = `<div class="doc-empty friendly-empty"><div class="icon-wrap">${ICONS.folder}</div><h3>Aucun document mis en avant pour le moment.</h3><p>Revenez bientôt : cette sélection est enrichie régulièrement par l'équipe d'${SITE_NOM}.</p></div>`;
        afficherPaginationSite('recentsPager',0,1,()=>{}); return;
      }
      rendreRecentsAvecOutils();
    } catch (err) {
      content.innerHTML = `<p class="admin-empty">Impossible de charger cette sélection pour le moment.</p>`;
    }
  }
  document.getElementById('recentsSearch')?.addEventListener('input',()=>{recentsPageCourante=1;rendreRecentsAvecOutils();});
  document.getElementById('recentsSort')?.addEventListener('change',()=>{recentsPageCourante=1;rendreRecentsAvecOutils();});

  let DOC_EN_APERCU = null;
  function ouvrirApercuDocument(doc) {
    DOC_EN_APERCU = doc;
    document.getElementById('apercuTitre').textContent = doc.Titre || 'Document';
    document.getElementById('apercuTags').innerHTML = tagsClassementDocument(doc).map(t => `<span class="tag">${t}</span>`).join('');
    document.getElementById('apercuMeta').textContent = `Déposé par ${doc.Auteur || 'anonyme'}${doc.Source ? ' · Source : ' + doc.Source : ''}`;
    document.getElementById('apercuOverlay').style.display = 'flex';
  }
  function fermerApercu() {
    document.getElementById('apercuOverlay').style.display = 'none';
    DOC_EN_APERCU = null;
  }
  document.getElementById('apercuFermer').addEventListener('click', fermerApercu);
  document.getElementById('apercuOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'apercuOverlay') fermerApercu();
  });
  document.getElementById('apercuConsulter').addEventListener('click', () => {
    const doc = DOC_EN_APERCU;
    fermerApercu();
    if (doc) ouvrirLecteurPDF(doc);
  });

  const selGenre = document.getElementById('f_genre');
  GENRES.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g.nom; opt.textContent = g.nom;
    selGenre.appendChild(opt);
  });
  selGenre.insertAdjacentHTML('afterbegin', '<option value="">Choisir</option>');
