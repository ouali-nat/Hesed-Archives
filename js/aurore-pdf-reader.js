  // ---------- LECTEUR PDF INTÉGRÉ (rendu canvas via PDF.js) ----------
  // Le fichier est chargé en mémoire par PDF.js et rendu page par page sur un
  // <canvas>. Aucune visionneuse native du navigateur n'est utilisée : il n'y a
  // donc pas de barre d'outils native avec bouton d'enregistrement/impression
  // intégré à contourner. En mode lecture seule (Telechargement_autorise ===
  // false), aucune URL du fichier n'apparaît dans le DOM (pas de href, pas
  // d'onglet), et le bouton Imprimer est masqué (l'impression navigateur peut
  // servir à "imprimer vers PDF", ce qui équivaudrait à contourner l'interdiction
  // de téléchargement — même règle appliquée aux deux, faute d'une règle dédiée).
  // Rappel honnête : ceci retire les moyens de téléchargement évidents depuis
  // l'interface, mais ne peut pas garantir une protection absolue contre la
  // copie d'un contenu affiché dans un navigateur.
  // pdf.js (~300 Ko) n'est nécessaire que lorsqu'un document est réellement
  // ouvert : le charger ici plutôt qu'au démarrage de la page évite de
  // bloquer l'affichage initial pour les visiteurs qui ne lisent aucun PDF.
  function creerIdentifiantRequeteTelechargement() {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
      throw new Error('SECURE_UUID_UNAVAILABLE');
    }
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0'));
    return hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' +
      hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10, 16).join('');
  }
  let PDFJS_CHARGEMENT = null;
  function chargerPdfJs() {
    if (typeof pdfjsLib !== 'undefined') return Promise.resolve(pdfjsLib);
    if (PDFJS_CHARGEMENT) return PDFJS_CHARGEMENT;
    PDFJS_CHARGEMENT = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = () => {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        resolve(pdfjsLib);
      };
      s.onerror = () => { PDFJS_CHARGEMENT = null; reject(new Error('pdf.js indisponible (réseau bloqué ou instable).')); };
      document.head.appendChild(s);
    });
    return PDFJS_CHARGEMENT;
  }
  let DOC_EN_LECTURE = null;
    window.HesedPDFReaderDocument=null;
    window.HesedPDFReaderCurrentDocument=null;
  let PDF_EN_COURS = null;      // instance PDFDocumentProxy de PDF.js
  let PDF_OCTETS_COURANTS = null; // ArrayBuffer déjà téléchargé, réutilisé pour l'impression
  let PDF_PAGE_ACTUELLE = 1;
  let PDF_JETON_OUVERTURE = 0;  // évite qu'un chargement obsolète n'écrase un lecteur déjà refermé
  let PDF_ZOOM = 1;             // zoom réel du rendu par rapport à la largeur de référence
  let PDF_ROTATION = 0;         // 0/90/180/270
  const PDF_ZOOM_MIN = 0.5, PDF_ZOOM_MAX = 3, PDF_ZOOM_PAS = 0.01;
  const PDF_ZOOM_CONFORT_BASE = 0.82;

  function lireZoomGlobalPourLecteurPDF() {
    let valeur = NaN;
    try {
      const sauvegarde = parseFloat(localStorage.getItem('aurore_site_zoom_v1'));
      if (Number.isFinite(sauvegarde)) valeur = sauvegarde;
    } catch (e) {}
    if (!Number.isFinite(valeur)) {
      const cssZoom = parseFloat(getComputedStyle(document.documentElement).zoom || document.documentElement.style.zoom || '1');
      if (Number.isFinite(cssZoom) && cssZoom > 0) valeur = cssZoom * 100;
    }
    return Math.max(40, Math.min(160, Number.isFinite(valeur) ? valeur : 100));
  }

  function calculerZoomInitialPDF() {
    // Ajustement initial à la largeur utile du lecteur : l'échelle de base
    // est déjà calculée depuis la largeur disponible dans la fenêtre PDF.
    // Le défilement vertical permet ensuite de lire la page entière sans la rétrécir.
    return 1;
  }
  let PDF_MODE_LECTURE = 'vertical'; // vertical = défilement continu par défaut ; horizontal = pages côte à côte
  // Cache mémoire court : rouvrir un PDF déjà consulté évite un nouveau téléchargement.
  const PDF_CACHE_OCTETS = new Map();
  const PDF_CACHE_MAX = 4;
  let PDF_FETCH_CONTROLLER = null;
  // Le lecteur PDF doit devenir réellement indépendant du zoom global du site.
  // On mémorise le zoom utilisateur à l'ouverture, puis on neutralise
  // temporairement document.documentElement.style.zoom pendant toute la lecture.
  // Le zoom interne du PDF (PDF_ZOOM) reste, lui, inchangé.
  let PDF_ZOOM_SITE_SAUVEGARDE = null;
  let PDF_ZOOM_SITE_NEUTRALISE = false;

  function neutraliserZoomGlobalPourLecteurPDF() {
    const racine = document.documentElement;
    if (!racine) return;
    if (PDF_ZOOM_SITE_NEUTRALISE) return;
    PDF_ZOOM_SITE_SAUVEGARDE = racine.style.zoom || '';
    PDF_ZOOM_SITE_NEUTRALISE = true;
    racine.style.zoom = '1';
    window.dispatchEvent(new Event('resize'));
  }

  function restaurerZoomGlobalApresLecteurPDF() {
    const racine = document.documentElement;
    if (!racine || !PDF_ZOOM_SITE_NEUTRALISE) return;
    racine.style.zoom = PDF_ZOOM_SITE_SAUVEGARDE || '';
    PDF_ZOOM_SITE_SAUVEGARDE = null;
    PDF_ZOOM_SITE_NEUTRALISE = false;
    window.dispatchEvent(new Event('resize'));
  }

  function memoriserPDFCache(cle, octets) {
    if (!cle || !octets) return;
    PDF_CACHE_OCTETS.delete(cle);
    PDF_CACHE_OCTETS.set(cle, octets);
    while (PDF_CACHE_OCTETS.size > PDF_CACHE_MAX) PDF_CACHE_OCTETS.delete(PDF_CACHE_OCTETS.keys().next().value);
  }

  function texteFichierPourAffichage(doc) {
    return (doc && doc.Titre) ? doc.Titre : 'document';
  }

  let PDF_PROGRESS_DEBUT=0;
  let PDF_PROGRESS_CHARGE_PRECEDENTE=0;
  let PDF_PROGRESS_TEMPS_PRECEDENT=0;
  function reinitialiserProgressionLecteurPDF(){
    PDF_PROGRESS_DEBUT=Date.now();
    PDF_PROGRESS_CHARGE_PRECEDENTE=0;
    PDF_PROGRESS_TEMPS_PRECEDENT=PDF_PROGRESS_DEBUT;
    const bar=document.getElementById('pdfViewerProgressBar');
    const percent=document.getElementById('pdfViewerProgressPercent');
    const stage=document.getElementById('pdfViewerProgressStage');
    const speed=document.getElementById('pdfViewerProgressSpeed');
    if(bar) bar.style.width='0%';
    if(percent) percent.textContent='0%';
    if(stage) stage.textContent='Préparation';
    if(speed) speed.textContent='Préparation…';
    // Nouveau document : on repart sur la barre pleine largeur, pas la sphère
    // compacte laissée par une éventuelle lecture précédente.
    masquerSpherePDF();
  }
  function mettreAJourProgressionLecteurPDF(pct, etape, info={}) {
    const percentEl=document.getElementById('pdfViewerProgressPercent');
    const currentPercent=percentEl ? parseFloat(String(percentEl.textContent).replace(',','.')) : 0;
    const p=(pct==null || Number.isNaN(Number(pct)))
      ? Math.max(0,Math.min(100,Number.isFinite(currentPercent)?currentPercent:0))
      : Math.max(0,Math.min(100,Number(pct)||0));
    const bar=document.getElementById('pdfViewerProgressBar');
    const percent=document.getElementById('pdfViewerProgressPercent');
    const stage=document.getElementById('pdfViewerProgressStage');
    const speed=document.getElementById('pdfViewerProgressSpeed');
    if(bar) bar.style.width=p+'%';
    if(percent) percent.textContent=Math.round(p)+'%';
    if(stage && etape) stage.textContent=etape;
    if(speed){
      // Dans le lecteur, ce texte reste volontairement simple et non technique.
      // La précision du pourcentage reste pilotée par les octets réellement reçus.
      if(info.speedText) speed.textContent=info.speedText;
    }
    mettreAJourSpherePDF(p, etape);
  }

  /* ---------- Sphère de progression (mode compact) ---------- */
  const PDF_SPHERE_CIRCONFERENCE = 2 * Math.PI * 17; // r=17, cf. le SVG de la sphère
  let pdfModeCompactActif = false;
  function mettreAJourSpherePDF(p, etape){
    const arc = document.getElementById('pdfViewerProgressSphereArc');
    const percentEl = document.getElementById('pdfViewerProgressSpherePercent');
    const sphere = document.getElementById('pdfViewerProgressSphere');
    if(arc) arc.style.strokeDashoffset = String(PDF_SPHERE_CIRCONFERENCE * (1 - p / 100));
    if(percentEl) percentEl.textContent = Math.round(p) + '%';
    if(sphere && etape) sphere.title = etape;
  }
  // Bascule la barre pleine largeur vers la sphère compacte : appelé dès que
  // la première page est visible et lisible, pour ne plus gêner la lecture.
  function activerModeCompactProgressionPDF(){
    if(pdfModeCompactActif) return;
    pdfModeCompactActif = true;
    const dock = document.getElementById('pdfViewerLoadProgressDock');
    const sphere = document.getElementById('pdfViewerProgressSphere');
    if(dock){ dock.classList.remove('is-visible'); dock.setAttribute('aria-hidden','true'); }
    if(sphere){ sphere.classList.add('is-visible'); sphere.setAttribute('aria-hidden','false'); }
  }
  function masquerSpherePDF(){
    pdfModeCompactActif = false;
    const sphere = document.getElementById('pdfViewerProgressSphere');
    if(sphere){ sphere.classList.remove('is-visible'); sphere.setAttribute('aria-hidden','true'); }
  }
  // Clic/tap sur la sphère : petit rappel de l'étape en cours via le badge
  // (le texte est déjà exposé par l'attribut title / aria-live pour lecteurs
  // d'écran), et navigation clavier basique.
  document.getElementById('pdfViewerProgressSphere')?.addEventListener('click', function(){
    const stage = document.getElementById('pdfViewerProgressStage');
    const percentEl = document.getElementById('pdfViewerProgressSpherePercent');
    if(stage && percentEl) this.title = stage.textContent + ' — ' + percentEl.textContent;
  });

  const PDF_RECENTS_KEY='aurore_pdf_recents_v1';
  const PDF_RECENTS_MAX=8;
  function auroreLirePDFRecents(){try{const a=JSON.parse(localStorage.getItem(PDF_RECENTS_KEY)||'[]');return Array.isArray(a)?a:[];}catch(e){return[];}}
  function auroreEcrirePDFRecents(a){try{localStorage.setItem(PDF_RECENTS_KEY,JSON.stringify(a.slice(0,PDF_RECENTS_MAX)));window.dispatchEvent(new CustomEvent('hesed:pdf-recents-updated'));}catch(e){}}
  // Balayage gauche = document plus ancien dans l'historique ; droite = plus récent.
  async function ouvrirDocumentRecentAdjacent(direction){
    if(!DOC_EN_LECTURE) return false;
    const recents=auroreLirePDFRecents();
    const index=recents.findIndex(item=>String(item.id)===String(DOC_EN_LECTURE.id));
    if(index<0) return false;
    const cible=recents[index+direction];
    if(!cible || !cible.Fichier_url) return false;
    const overlay=document.getElementById('pdfViewerOverlay');
    if(overlay){
      overlay.classList.remove('pdf-switching-in','pdf-switching-forward','pdf-switching-backward');
      overlay.classList.add('pdf-switching-out',direction>0?'pdf-switching-forward':'pdf-switching-backward');
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    ouvrirLecteurPDF(cible);
    if(overlay){
      overlay.classList.remove('pdf-switching-out');
      // La transition d'arrivée attend le rendu réel de la première page.
      overlay.classList.add('pdf-switch-transition-pending');
    }
    return true;
  }
  function auroreEnregistrerPDFRecent(doc){
    if(!doc||doc.id==null||!doc.Fichier_url)return;
    const id=String(doc.id);
    const a=auroreLirePDFRecents().filter(x=>String(x.id)!==id);
    a.unshift({id:doc.id,Titre:doc.Titre||'Document',Auteur:doc.Auteur||'',Fichier_url:doc.Fichier_url,privateDocumentId:doc.privateDocumentId||null,'Catégorie':doc['Catégorie']||'',Niveau:doc.Niveau||'',Classe:doc.Classe||'',Filiere:doc.Filiere||'','Matière':doc['Matière']||'',Genre:doc.Genre||'',Telechargement_autorise:doc.Telechargement_autorise!==false});
    auroreEcrirePDFRecents(a);
    auroreRendrePDFRecents();
  }
  function auroreRendrePDFRecents(){
    const list=document.getElementById('pdfRecentList'); if(!list)return;
    const a=auroreLirePDFRecents();
    list.innerHTML='';
    if(!a.length){list.innerHTML='<div class="pdf-recent-empty">Aucun document récent.</div>';return;}
    a.forEach(doc=>{
      const b=document.createElement('button'); b.type='button'; b.className='pdf-recent-item'; b.title=doc.Titre||'Document';
      const s=document.createElement('span'); s.className='pdf-recent-item-title'; s.textContent=doc.Titre||'Document'; b.appendChild(s);
      const remove=document.createElement('span'); remove.className='pdf-recent-item-remove'; remove.setAttribute('role','button'); remove.setAttribute('tabindex','0'); remove.setAttribute('aria-label','Supprimer ce document des récents'); remove.title='Retirer des récents'; remove.textContent='×'; b.appendChild(remove);
      const retirer=(e)=>{
        e.preventDefault(); e.stopPropagation();
        auroreEcrirePDFRecents(auroreLirePDFRecents().filter(x=>String(x.id)!==String(doc.id)));
        auroreRendrePDFRecents();
      };
      remove.addEventListener('click',retirer);
      remove.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();retirer(e);}});
      b.addEventListener('click',()=>{
        const panel=document.getElementById('pdfRecentPanel'); const toggle=document.getElementById('pdfRecentToggle');
        if(panel){panel.classList.remove('open');panel.setAttribute('aria-hidden','true');} if(toggle)toggle.setAttribute('aria-expanded','false');
        ouvrirLecteurPDF(doc);
      });
      list.appendChild(b);
    });
  }
  document.getElementById('pdfRecentToggle')?.addEventListener('click',(e)=>{
    e.stopPropagation();
    const panel=document.getElementById('pdfRecentPanel'); const btn=document.getElementById('pdfRecentToggle'); if(!panel||!btn)return;
    const open=!panel.classList.contains('open'); panel.classList.toggle('open',open); panel.setAttribute('aria-hidden',String(!open)); btn.setAttribute('aria-expanded',String(open));
    if(open)auroreRendrePDFRecents();
  });
  document.addEventListener('DOMContentLoaded',auroreRendrePDFRecents);

  // Même mécanique de progression que le dépôt : XHR fournit les octets
  // réellement reçus, puis requestAnimationFrame garde l'affichage fluide
  // entre deux événements réseau. Le lecteur utilise ainsi la même logique
  // de précision que la barre d'envoi, sans progression fictive.
  function chargerPDFAvecProgressionDepotStyle(url, signal, onProgress, onEtat) {
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      let termine=false, total=0, loaded=0, frame=0;
      let dernierTemps=Date.now(), dernierCharge=0;
      const finir=(fn,val)=>{
        if(termine)return;
        termine=true;
        if(frame&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(frame);
        fn(val);
      };
      const pousser=(l,t,force=false)=>{
        loaded=Math.max(loaded,Number(l)||0);
        if(Number(t)>0)total=Number(t);
        if(typeof onProgress==='function')onProgress(loaded,total,force);
      };
      const frameProgress=()=>{
        if(termine||!onProgress)return;
        frame=0;
        pousser(loaded,total);
      };
      const demanderFrame=()=>{
        if(frame||termine||typeof requestAnimationFrame!=='function')return;
        frame=requestAnimationFrame(frameProgress);
      };
      if(signal){
        if(signal.aborted){try{xhr.abort();}catch(e){};return reject(new DOMException('Chargement annulé','AbortError'));}
        signal.addEventListener('abort',()=>{try{xhr.abort();}catch(e){}},{once:true});
      }
      xhr.open('GET',url,true);
      xhr.responseType='arraybuffer';
      xhr.setRequestHeader('Accept','application/pdf');
      xhr.timeout=15*60*1000;
      xhr.onprogress=e=>{
        const t=(e.lengthComputable&&Number(e.total)>0)?Number(e.total):total;
        if(t>0)total=t;
        pousser(e.loaded,total,true);
        const now=Date.now(),dt=Math.max(.001,(now-dernierTemps)/1000);
        const delta=Math.max(0,loaded-dernierCharge);
        if(delta>0&&dt>=.05){
          const debit=delta/dt;
          onEtat?.('progress', {loaded,total,speed:debit});
          dernierCharge=loaded;dernierTemps=now;
        }
        demanderFrame();
      };
      xhr.onload=()=>{
        if(xhr.status>=200&&xhr.status<300){
          if(total<=0)total=loaded||Number(xhr.response?.byteLength)||0;
          pousser(total,total,true);
          onEtat?.('termine',{loaded:total,total});
          finir(resolve,xhr.response);
        }else{
          finir(reject,new Error('HTTP '+xhr.status+' lors du chargement du PDF.'));
        }
      };
      xhr.onerror=()=>finir(reject,new Error('Erreur réseau pendant le chargement du PDF.'));
      xhr.onabort=()=>finir(reject,new DOMException('Chargement annulé','AbortError'));
      xhr.ontimeout=()=>finir(reject,new Error('Le chargement du PDF a expiré.'));
      try{xhr.send();}catch(e){finir(reject,e);}
    });
  }

  async function ouvrirLecteurPDF(doc) {
    if (!doc || !doc.Fichier_url) return;
    const lecteurDejaOuvert = document.getElementById('pdfViewerOverlay')?.style.display === 'block';
    auroreEnregistrerPDFRecent(doc._hesedOriginalFichierUrl ? Object.assign({},doc,{Fichier_url:doc._hesedOriginalFichierUrl}) : doc);
    DOC_EN_LECTURE = doc;
    if (PDF_EN_COURS && PDF_EN_COURS.destroy) { try { PDF_EN_COURS.destroy(); } catch(e){} }
    PDF_EN_COURS = null;
    PDF_OCTETS_COURANTS = null;
    PDF_PAGE_ACTUELLE = 1;
    PDF_ZOOM = calculerZoomInitialPDF();
    PDF_ROTATION = 0;
    PDF_MODE_LECTURE = 'vertical';
    document.getElementById('pdfViewerZoomLevel').textContent = Math.round(PDF_ZOOM * 100) + '%';
    mettreAJourModeLecturePDF();
    fermerMenuLecteurPDF();
    const jeton = ++PDF_JETON_OUVERTURE;
    if (PDF_FETCH_CONTROLLER) { try { PDF_FETCH_CONTROLLER.abort(); } catch(e) {} }
    PDF_FETCH_CONTROLLER = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const telechargementOk = doc.Telechargement_autorise !== false;

    document.getElementById('pdfViewerTitre').textContent = doc.Titre || 'Document';
    document.getElementById('pdfViewerLectureSeuleBadge').style.display = telechargementOk ? 'none' : 'inline-block';

    const btnDl = document.getElementById('pdfViewerTelecharger');
    if (telechargementOk) {
      btnDl.style.display = 'inline-flex';
      btnDl.onclick = async () => {
        fermerMenuLecteurPDF();
        const mode = await demanderChoixTelechargementPDF(doc);
        if(mode) await telechargerDocumentAvecProgression(doc,mode.mode,mode.start,mode.end);
      };
    } else {
      btnDl.style.display = 'none';
      btnDl.onclick = null;
    }
    // Réinitialisation de l'affichage : écran de chargement visible, erreur et
    // canvas masqués, pagination remise à "— / —".
    afficherEtatChargement();
    reinitialiserProgressionLecteurPDF();
    const progressDockInitial=document.getElementById('pdfViewerLoadProgressDock');
    if(progressDockInitial){ progressDockInitial.classList.add('is-visible'); progressDockInitial.setAttribute('aria-hidden','false'); }
    mettreAJourProgressionLecteurPDF(0, 'Envoi du document…', {speedText:'Préparation…'});
    document.getElementById('pdfViewerPage').textContent = '— / —';
    document.getElementById('pdfViewerOverlay').classList.remove('pdf-immersive');
    // Le site peut être zoomé à 40–160 %. Le lecteur, lui, doit toujours
    // prendre 100 % de la fenêtre physique : on neutralise donc le zoom global
    // uniquement pendant son ouverture.
    neutraliserZoomGlobalPourLecteurPDF();
    const overlayLecteur = document.getElementById('pdfViewerOverlay');
    overlayLecteur.style.display = 'block';
    // L'overlay vient de passer de display:none à display:block : on attend
    // un cycle de rendu pour que clientWidth/clientHeight représentent bien
    // la fenêtre physique. Cela évite qu'un zoom du site précédent ou une
    // largeur encore à 0 soit utilisée pour calculer les pages.
    await new Promise(resolve => requestAnimationFrame(resolve));
    if (jeton !== PDF_JETON_OUVERTURE) return;
    window.dispatchEvent(new Event('resize'));
    document.getElementById('pdfViewerZone').focus({ preventScroll: true });

    // Historique : on empile un état dédié au lecteur pour que le bouton Retour
    // Android le referme au lieu de sortir de l'écran (Documents/Matière/Série…)
    // sur lequel il a été ouvert. Voir le gestionnaire "popstate" plus bas.
    try {
      if (!navigationParPopState && !lecteurDejaOuvert) {
        const ecranActuel = document.querySelector('.screen.active')?.id || 'screen-docs';
        history.pushState({ ...creerSnapshotNavigation(ecranActuel, window.scrollY), lecteurPDF: true }, '', location.href);
      }
    } catch (e) {}

    // Diagnostic technique temporaire (voir §9 de la mission "lecteur PDF") :
    // n'apparaît jamais pour un utilisateur normal. Journalise l'URL exacte
    // appelée, le statut HTTP, Content-Type/Content-Length, les octets réçus et
    // l'étape en échec, pour localiser précisément la panne de récupération.
    const estAdminPourDiag = !!(session && session.role === 'admin');
    const diagBox = document.getElementById('pdfViewerDiagBox');
    const diagLogEl = document.getElementById('pdfViewerDiagLog');
    diagLogEl.textContent = '';
    diagBox.style.display = estAdminPourDiag ? 'block' : 'none';
    function diagLog(texte) {
      if (!estAdminPourDiag) return;
      diagLogEl.textContent += texte + '\n';
      console.log('[Diag lecteur PDF]', texte);
    }
    diagLog('Document.Fichier_url = ' + doc.Fichier_url);

    try {
      await chargerPdfJs();
    } catch (e) {
      diagLog('→ échec chargement pdf.js : ' + (e?.message || e));
      const messageConnexion = !navigator.onLine
        ? "Votre connexion internet semble indisponible. Vérifiez le réseau puis appuyez sur « Réessayer »."
        : /network|fetch|connexion|timeout|timed out/i.test(String(e?.message || e))
          ? "La connexion à la visionneuse est lente ou interrompue. Vérifiez votre réseau puis réessayez."
          : "La visionneuse n'a pas pu se charger. Réessayez dans quelques instants.";
      afficherErreurLecteur(messageConnexion, telechargementOk, doc.Fichier_url);
      return;
    }
    if (jeton !== PDF_JETON_OUVERTURE) return; // le lecteur a été refermé pendant le chargement de pdf.js

    try {
      const cacheCle=String(doc.Fichier_url);
      let pdf = null;
      let sourceRapide = null;

      // Ouverture progressive : PDF.js reçoit directement l'URL et demande
      // uniquement les octets nécessaires (Range/stream). On ne télécharge
      // donc plus tout le PDF avant d'afficher la première page.
      const urlPublique = (doc.Fichier_url && String(doc.Fichier_url).indexOf(R2_PUBLIC_URL + '/') === 0)
        ? String(doc.Fichier_url) : null;
      const urlWorker = urlPublique
        ? `${R2_WORKER_URL}/${urlPublique.slice(R2_PUBLIC_URL.length + 1)}`
        : String(doc.Fichier_url);

      let derniereErreur = null;
      const sources = [urlWorker, urlPublique].filter((v,i,a)=>v && a.indexOf(v)===i);

      // Chargement réellement progressif : PDF.js reçoit l'URL et exploite
      // HTTP Range/stream quand le serveur le permet. La première page n'attend
      // donc plus que le PDF complet soit copié dans un ArrayBuffer côté JS.
      for (const source of sources) {
        try {
          sourceRapide = source;
          diagLog('→ Ouverture PDF.js directe (Range/stream) : ' + source);
          mettreAJourProgressionLecteurPDF(0,'Ouverture du document…',{speedText:'Connexion au fichier…'});

          let dernierLoaded = 0;
          let dernierTemps = performance.now();
          const headersPrives = doc?.privateDocumentId ? { Authorization: 'Bearer ' + String(session?.access_token || ''), apikey: SUPABASE_ANON_KEY } : undefined;
          const loadingTask = pdfjsLib.getDocument({
            url: source,
            httpHeaders: headersPrives,
            stopAtErrors: false,
            disableStream: false,
            disableAutoFetch: true,
            rangeChunkSize: 64 * 1024,
            withCredentials: false
          });

          loadingTask.onProgress = ({loaded=0,total=0}={}) => {
            if(jeton!==PDF_JETON_OUVERTURE) return;
            const now = performance.now();
            const dt = Math.max(0.05,(now-dernierTemps)/1000);
            const delta = Math.max(0,Number(loaded)-dernierLoaded);
            const debit = delta/dt;
            dernierLoaded = Number(loaded)||0;
            dernierTemps = now;
            const pct = Number(total)>0 ? Math.min(96,Math.max(1,(loaded/total)*100)) : 0;
            const speedText = debit >= 1024*1024
              ? (debit/(1024*1024)).toFixed(1)+' Mo/s'
              : (debit >= 1024 ? Math.max(1,Math.round(debit/1024))+' Ko/s' : 'Chargement…');
            mettreAJourProgressionLecteurPDF(
              pct,
              Number(total)>0 ? 'Chargement des données…' : 'Ouverture du document…',
              {speedText,loaded,total}
            );
          };

          if(PDF_FETCH_CONTROLLER?.signal){
            const signal = PDF_FETCH_CONTROLLER.signal;
            if(signal.aborted){
              try { loadingTask.destroy(); } catch(e) {}
              throw new DOMException('Chargement annulé','AbortError');
            }
            signal.addEventListener('abort',()=>{ try { loadingTask.destroy(); } catch(e) {} },{once:true});
          }

          pdf = await loadingTask.promise;
          if(jeton!==PDF_JETON_OUVERTURE)return;
          if(!pdf || !pdf.numPages) throw new Error('PDF sans page exploitable');
          mettreAJourProgressionLecteurPDF(72,'Document prêt pour la première page',{speedText:'Préparation de la page 1…'});
          diagLog('→ PDF.js prêt : '+pdf.numPages+' page(s), source progressive.');
          break;
        } catch(e) {
          derniereErreur=e; pdf=null; sourceRapide=null;
          diagLog('→ Source PDF.js indisponible : '+(e?.message||e));
        }
      }

      if(!pdf) {
        // Ne jamais quitter le lecteur intégré pour ouvrir l'URL R2 dans
        // la visionneuse native : sur Android, une panne réseau afficherait
        // une page technique WebView (ERR_ADDRESS_UNREACHABLE) hors de Hesed.
        diagLog('→ PDF.js/Range indisponible : maintien dans le lecteur intégré.');
        throw derniereErreur || new Error('Impossible d’ouvrir le flux PDF.');
      }

      if (jeton !== PDF_JETON_OUVERTURE) return;
      diagLog('→ PDF.js a chargé le document : '+pdf.numPages+' page(s).'+(sourceRapide?' Source Range/URL.':' Source mémoire.'));
      PDF_EN_COURS=pdf;
      window.HesedPDFReaderDocument=pdf;
      window.HesedPDFReaderCurrentDocument=doc;
      window.HesedPDFReaderCurrentPage=()=>PDF_PAGE_ACTUELLE;

      // Dès que PDF.js possède assez d'informations pour servir les pages, on
      // retire l'écran de chargement. La première page devient prioritaire ;
      // les suivantes continuent en arrière-plan. La progression est déplacée
      // dans un petit dock discret afin de ne jamais recouvrir la lecture.
      const loading=document.getElementById('pdfViewerLoading');
      const progressDock=document.getElementById('pdfViewerLoadProgressDock');
      if(loading) loading.style.display='none';
      if(progressDock){ progressDock.classList.add('is-visible'); progressDock.setAttribute('aria-hidden','false'); }
      mettreAJourProgressionLecteurPDF(100,'Document chargé',{speedText:'Document prêt.'});
      document.getElementById('pdfViewerStatut').textContent='';

      // Première page : priorité absolue, sans attendre les autres.
      await rendrePagePDF(1,jeton);
      if (jeton !== PDF_JETON_OUVERTURE) return;
      enregistrerVueDocument(doc);
      mettreAJourProgressionLecteurPDF(undefined,'Préparation en cours',{speedText:pdf.numPages>1?'Vous pouvez continuer votre lecture pendant la préparation du document.':'Document prêt à lire'});

      // Deuxième page et pages voisines : démarrage immédiat mais non bloquant.
      if(pdf.numPages>1) rendreUnePagePDF(2);
      installerRenduProgressifPDF();
      diagLog('→ Page 1 rendue avec succès ; chargement des autres pages en arrière-plan.');
    } catch (err) {
      if (jeton !== PDF_JETON_OUVERTURE) return;
      document.getElementById('pdfViewerOverlay')?.classList.remove('pdf-switch-transition-pending','pdf-switching-out','pdf-switching-in','pdf-switching-forward','pdf-switching-backward');
      console.error('[Lecteur PDF] échec de chargement :', err);
      diagLog('→ ÉCHEC FINAL : ' + (err && err.name ? err.name + ' — ' : '') + ((err && err.message) ? err.message : String(err)));
      const messageTechnique = (err && err.message) ? err.message : '';
      let message;
      const erreurReseau = !navigator.onLine || /network|fetch|connexion|timeout|timed out|failed to load/i.test(messageTechnique);
      if (!navigator.onLine) {
        message = "Votre connexion internet semble indisponible. Vérifiez le réseau puis appuyez sur « Réessayer ».";
      } else if (erreurReseau) {
        message = "La connexion au document est lente ou a été interrompue. Vérifiez votre réseau puis réessayez.";
      } else if (/HTTP 4\d\d/.test(messageTechnique)) {
        message = "Ce document est introuvable ou n'est plus disponible à cet emplacement.";
      } else if (/HTTP 5\d\d/.test(messageTechnique)) {
        message = "Le serveur de stockage rencontre un problème temporaire. Merci de réessayer dans un instant.";
      } else if (/invalid|corrupt/i.test(messageTechnique)) {
        message = "Ce fichier semble endommagé ou n'est pas un PDF valide.";
      } else {
        message = "La visionneuse intégrée n'a pas pu afficher ce document. Vous pouvez réessayer.";
      }
      // Toute erreur reste dans l'interface Hesed. Ne pas affecter l'URL
      // R2 à une visionneuse native ou ouvrir un nouvel onglet : Android
      // afficherait alors sa page technique d'erreur réseau.
      afficherErreurLecteur(message, telechargementOk, null);
    }
  }

  window.ouvrirLecteurPDF = ouvrirLecteurPDF;

  function afficherEtatChargement() {
    // Correctif « ancien PDF visible à l'ouverture d'un nouveau » : les pages
    // de l'ancien document restaient dans le DOM jusqu'à ce que le nouveau
    // PDF soit effectivement reçu (rendrePagePDF), ce qui les affichait par-
    // dessus/à côté de l'écran de chargement et prêtait à confusion. On les
    // efface donc ici, dès le tout début de l'ouverture, avant même la
    // moindre requête réseau vers le nouveau document.
    const anciennesPages = document.getElementById('pdfViewerPages');
    if (anciennesPages) {
      anciennesPages.innerHTML = '';
      anciennesPages.style.transform = '';
      anciennesPages.style.transformOrigin = '';
    }
    const zone = document.getElementById('pdfViewerZone');
    if (zone) zone.scrollTop = 0;
    document.getElementById('pdfViewerLoading').style.display = 'flex';
    const progressDock=document.getElementById('pdfViewerLoadProgressDock');
    if(progressDock){ progressDock.classList.remove('is-visible'); progressDock.setAttribute('aria-hidden','true'); }
    masquerSpherePDF();
    document.getElementById('pdfViewerErreurBox').style.display = 'none';
    document.getElementById('pdfViewerCanvas').style.display = 'none';
    const native=document.getElementById('pdfViewerNative');
    if(native){native.style.display='none';native.removeAttribute('src');}
    document.getElementById('pdfViewerStatut').textContent = navigator.onLine
      ? 'Connexion au document…'
      : 'Connexion internet indisponible. Vérification de l’accès au document…';
    mettreAJourProgressionLecteurPDF(0,'Préparation');
  }

  function afficherErreurLecteur(message, telechargementOk, url) {
    const progressDock = document.getElementById('pdfViewerLoadProgressDock');
    if (progressDock) { progressDock.classList.remove('is-visible'); progressDock.setAttribute('aria-hidden', 'true'); }
    document.getElementById('pdfViewerLoading').style.display = 'none';
    document.getElementById('pdfViewerCanvas').style.display = 'none';
    document.getElementById('pdfViewerPages').innerHTML = '';
    const native=document.getElementById('pdfViewerNative');
    if(native){native.style.display='none';native.removeAttribute('src');}
    const box = document.getElementById('pdfViewerErreurBox');
    box.style.display = 'flex';
    box.innerHTML = '';
    const icon=document.createElement('div'); icon.className='pdf-reader-error-icon'; icon.setAttribute('aria-hidden','true'); icon.textContent='!';
    const title=document.createElement('h3'); title.className='pdf-reader-error-title'; title.textContent='Impossible d’afficher ce document';
    const detail=document.createElement('p'); detail.className='pdf-reader-error-detail'; detail.textContent=message || 'La connexion au fichier PDF a échoué. Vous pouvez réessayer ou ouvrir le document avec la visionneuse de votre appareil.';
    const actions=document.createElement('div'); actions.className='pdf-reader-error-actions';
    const retry=document.createElement('button'); retry.type='button'; retry.className='deposer-btn'; retry.textContent='Réessayer'; retry.addEventListener('click',()=>{ if(DOC_EN_LECTURE) ouvrirLecteurPDF(DOC_EN_LECTURE); });
    actions.appendChild(retry);
    // Pas de lien direct vers R2 ici : il ferait sortir du lecteur et
    // réafficherait la page native d'erreur réseau sur Android.
    box.append(icon,title,detail,actions);
  }

  function afficherVisionneuseNativePDF(url){
    if(!url)return false;
    const native=document.getElementById('pdfViewerNative');
    if(!native)return false;
    document.getElementById('pdfViewerLoading').style.display='none';
    document.getElementById('pdfViewerErreurBox').style.display='none';
    document.getElementById('pdfViewerCanvas').style.display='none';
    document.getElementById('pdfViewerPages').innerHTML='';
    native.style.display='block';
    native.src=url;
    const statut=document.getElementById('pdfViewerStatut'); if(statut)statut.textContent='';
    mettreAJourProgressionLecteurPDF(100,'Document prêt',{speedText:'Prêt à lire'});
    return true;
  }

  document.getElementById('pdfViewerReessayer').addEventListener('click', () => {
    if (DOC_EN_LECTURE) ouvrirLecteurPDF(DOC_EN_LECTURE);
  });

  // Récupère les octets du PDF pour PDF.js. Cloudflare R2 ne renvoie aucun en-tête
  // CORS par défaut sur son domaine public (*.r2.dev) : une lecture des octets en
  // JavaScript (fetch/XHR, nécessaire à PDF.js) y échoue donc systématiquement,
  // même si l'affichage direct d'un lien ou d'une image fonctionne (cela ne
  // nécessite pas de CORS). On tente donc d'abord de récupérer le fichier via le
  // Worker Cloudflare déjà utilisé pour le dépôt (mêmes en-têtes que l'upload),
  // puis on retente l'URL publique directe en dernier recours. Aucune de ces
  // deux tentatives ne modifie R2 ni le Worker : ce sont de simples requêtes.
  // onProgress(pct|null) est appelé pendant le téléchargement quand la taille du
  // fichier est connue (Content-Length, exposé par défaut par les CORS), pour un
  // chargement progressif visible sur les documents volumineux.
  // diagLog(texte) est optionnel : n'est fourni (voir ouvrirLecteurPDF) que pour
  // un compte administrateur, et journalise chaque tentative en détail.
  let TELECHARGEMENT_DOCUMENT_EN_COURS = false;
  let TELECHARGEMENT_TOAST_TIMER = null;
  let TELECHARGEMENT_ABORT_CONTROLLER = null;

  function nomFichierTelechargementDepuisDocument(doc) {
    const titre = String(doc && doc.Titre || '').trim();
    let extension = '.pdf';
    try {
      const u = new URL(doc && doc.Fichier_url || '', window.location.href);
      const nom = decodeURIComponent(u.pathname.split('/').pop() || '').trim();
      const match = nom.match(/(\.[a-z0-9]{2,8})$/i);
      if (match) extension = match[1].toLowerCase();
    } catch(e) {}
    const propre = titre.replace(/[\\/:*?"<>|]+/g, ' ').replace(/[\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '');
    return (propre || 'Document') + extension;
  }

  function formaterTailleTelechargement(octets) {
    if (!Number.isFinite(octets) || octets < 0) return '';
    if (octets < 1024) return octets + ' o';
    if (octets < 1024 * 1024) return (octets / 1024).toFixed(1).replace('.0','') + ' Ko';
    if (octets < 1024 * 1024 * 1024) return (octets / (1024 * 1024)).toFixed(1).replace('.0','') + ' Mo';
    return (octets / (1024 * 1024 * 1024)).toFixed(2).replace(/0+$/,'').replace(/\.$/,'') + ' Go';
  }

  function afficherCarteTelechargement(doc, etat='preparation', pct=null, recu=null, total=null, detail=null) {
    const box=document.getElementById('downloadProgressToast');
    const title=document.getElementById('downloadProgressTitle');
    const name=document.getElementById('downloadProgressName');
    const percent=document.getElementById('downloadProgressPercent');
    const bar=document.getElementById('downloadProgressBar');
    const detailEl=document.getElementById('downloadProgressDetail');
    if(!box) return;
    if(TELECHARGEMENT_TOAST_TIMER) { clearTimeout(TELECHARGEMENT_TOAST_TIMER); TELECHARGEMENT_TOAST_TIMER=null; }
    name.textContent=(doc && doc.Titre ? String(doc.Titre).trim() : 'Document');
    box.classList.remove('is-success','is-error','is-indeterminate','is-annule');
    const cancelBtn=document.getElementById('downloadProgressCancel');
    if(cancelBtn) cancelBtn.style.display=(etat==='succes'||etat==='erreur'||etat==='annule')?'none':'inline-flex';
    if(etat==='succes') {
      title.textContent='Merci ! Téléchargement terminé';
      percent.textContent='100%';
      bar.style.width='100%';
      box.classList.add('is-success');
      detailEl.textContent=detail || 'Votre document a été enregistré avec succès dans les téléchargements de votre téléphone. Vous pouvez continuer à utiliser Hesed.';
      TELECHARGEMENT_TOAST_TIMER=setTimeout(()=>{box.style.display='none';},5000);
    } else if(etat==='annule') {
      title.textContent='Téléchargement annulé';
      percent.textContent='—';
      bar.style.width='0%';
      box.classList.add('is-annule');
      detailEl.textContent=detail || 'Le téléchargement a été annulé. Aucun fichier n’a été enregistré dans votre historique.';
      TELECHARGEMENT_TOAST_TIMER=setTimeout(()=>{box.style.display='none';},3500);
    } else if(etat==='erreur') {
      title.textContent='Téléchargement impossible';
      percent.textContent='—';
      bar.style.width='0%';
      box.classList.add('is-error');
      detailEl.textContent=detail || 'Une erreur est survenue.';
    } else if(pct==null) {
      title.textContent='Téléchargement en cours…';
      percent.textContent='…';
      bar.style.width='42%';
      box.classList.add('is-indeterminate');
      detailEl.textContent=detail || (recu ? formaterTailleTelechargement(recu)+' reçu(s)' : 'Connexion au fichier…');
    } else {
      const p=Math.max(0,Math.min(100,Math.round(pct)));
      title.textContent='Téléchargement en cours…';
      percent.textContent=p+'%';
      bar.style.width=p+'%';
      detailEl.textContent=detail || (total ? `${formaterTailleTelechargement(recu||0)} / ${formaterTailleTelechargement(total)}` : 'Transfert du fichier…');
    }
    box.style.display='block';
  }

  function fermerCarteTelechargement() {
    const box=document.getElementById('downloadProgressToast');
    if(box) box.style.display='none';
    if(TELECHARGEMENT_TOAST_TIMER) { clearTimeout(TELECHARGEMENT_TOAST_TIMER); TELECHARGEMENT_TOAST_TIMER=null; }
  }

  // Identifiant anonyme local (pas une donnée personnelle) permettant de
  // distinguer approximativement des visiteurs différents dans les
  // statistiques admin, sans aucun compte ni cookie de suivi tiers.
  function idVisiteurAnonyme() {
    try {
      let id = localStorage.getItem('aurore_visitor_id');
      if (!id) {
        id = 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('aurore_visitor_id', id);
      }
      return id;
    } catch (e) { return ''; }
  }

  // Enregistre une visite/tentative anonyme dans la table "Visites_anonymes"
  // (RLS : insertion publique autorisée, lecture réservée aux admins via RPC —
  // voir compter_visites_anonymes / lister_visites_anonymes_recentes). Best
  // effort : une erreur réseau ici ne doit jamais bloquer la navigation.
  async function enregistrerVisiteAnonyme(contexte, doc) {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/Visites_anonymes`, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          contexte: contexte || 'visite',
          document_titre: (doc && doc.Titre) || null,
          visitor_id: idVisiteurAnonyme(),
          user_agent: (navigator && navigator.userAgent) || null
        })
      });
    } catch (e) { console.warn('[Visites anonymes] enregistrement impossible', e); }
  }

  // Une vue est comptée lorsque le document est réellement ouvert dans le lecteur.
  // La RPC applique une déduplication courte par visiteur et par document.
  async function enregistrerVueDocument(doc) {
    if (!doc || doc.Publie !== true) return;
    const documentId = Number(doc.id);
    if (!Number.isSafeInteger(documentId) || documentId <= 0) return;
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/enregistrer_visite_anonyme`, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_contexte: 'vue_document:' + documentId,
          p_document_titre: (doc && doc.Titre) || null,
          p_visitor_id: idVisiteurAnonyme(),
          p_user_agent: null
        })
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const badges = document.querySelectorAll('[data-document-views][data-document-id="' + documentId + '"]');
      badges.forEach(el => { delete el.dataset.viewDone; el.dataset.viewState = 'loading'; const label = el.querySelector('[data-view-label]'); if (label) label.textContent = 'Actualisation des vues…'; });
      if (typeof window.auroreActualiserVuesDocumentsDans === 'function') window.auroreActualiserVuesDocumentsDans(document);
    } catch (e) {
      console.warn('[Vues documents] enregistrement impossible', e);
    }
  }

  // Bloque le téléchargement pour un visiteur non connecté et ouvre la même
  // fenêtre de connexion/inscription que le reste du site (voir requireLogin()
  // dans l'espace personnel, même principe rejoué ici car scripts séparés).
  function exigerConnexionPourTelechargement(doc) {
    enregistrerVisiteAnonyme('tentative_telechargement', doc);
    const signup = document.getElementById('accessSignupBtn');
    if (signup) signup.click();
    setTimeout(() => document.getElementById('showLoginBtn')?.click(), 30);
    const m = document.getElementById('loginMessage');
    if (m) {
      m.textContent = 'Connectez-vous pour télécharger ce document. La lecture reste libre, seul le téléchargement nécessite un compte.';
      m.className = 'access-message ok';
      m.style.display = 'block';
    }
  }

  // Stockage natif : dans l’application, un lien <a download> vers un Blob
  // n’assure pas l’écriture du fichier sur Android. On passe donc par les
  // plugins Capacitor installés ; le partage permet ensuite de l’exporter vers
  // Téléchargements ou un gestionnaire de fichiers.
  function pluginsCapacitorPourFichiers() {
    const C = window.Capacitor;
    if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return null;
    const P = C.Plugins || {};
    return P.Filesystem && typeof P.Filesystem.writeFile === 'function' ? P : null;
  }

  function blobEnBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = () => reject(reader.error || new Error('Lecture du fichier temporaire impossible.'));
      reader.readAsDataURL(blob);
    });
  }

  async function enregistrerBlobPDFSurAppareil(blob, nomFichier) {
    const P = pluginsCapacitorPourFichiers();
    if (!P) return null;

    const nomSecurise = String(nomFichier || 'Document.pdf')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/[\u0000-\u001F]+/g, '')
      .trim() || 'Document.pdf';
    const donnees = await blobEnBase64(blob);
    if (!donnees) throw new Error('Le PDF à enregistrer est vide.');

    let fichier;
    let emplacement = 'Documents/Hesed';
    try {
      fichier = await P.Filesystem.writeFile({
        path: 'Hesed/' + nomSecurise,
        data: donnees,
        directory: 'DOCUMENTS',
        recursive: true
      });
    } catch (erreurDocuments) {
      console.warn('[Téléchargement PDF] Écriture Documents impossible ; essai dans le cache.', erreurDocuments);
      emplacement = 'cache de l’application';
      fichier = await P.Filesystem.writeFile({
        path: nomSecurise,
        data: donnees,
        directory: 'CACHE',
        recursive: true
      });
    }

    let partagePropose = false;
    if (P.Share && typeof P.Share.share === 'function' && fichier && fichier.uri) {
      try {
        await P.Share.share({
          title: nomSecurise,
          text: 'PDF téléchargé depuis Hesed.',
          dialogTitle: 'Enregistrer ou partager le PDF',
          files: [fichier.uri]
        });
        partagePropose = true;
      } catch (erreurPartage) {
        // L’utilisateur peut fermer le menu sans exporter le fichier ; la
        // copie locale reste néanmoins présente dans l’espace de l’application.
        console.info('[Téléchargement PDF] Menu de partage fermé ou indisponible.', erreurPartage);
      }
    }
    return { emplacement, partagePropose, uri: fichier && fichier.uri || null };
  }

  function telechargerBlobDansNavigateur(blob, nomFichier) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_self';
    a.rel = 'noopener noreferrer';
    a.download = nomFichier;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function lecteurPDFCorrespondAuDocument(doc) {
    if (!doc || !PDF_EN_COURS || !DOC_EN_LECTURE) return false;
    const urlDemandee=String(doc.Fichier_url||'');
    const urlOuverte=String(DOC_EN_LECTURE.Fichier_url||'');
    if(urlDemandee && urlOuverte && urlDemandee===urlOuverte) return true;
    const idDemande=String(doc.id||doc.ID||'');
    const idOuvert=String(DOC_EN_LECTURE.id||DOC_EN_LECTURE.ID||'');
    return !!idDemande && !!idOuvert && idDemande===idOuvert;
  }

  // Téléchargement interne Aurore : ne jamais naviguer vers le PDF/R2.
// La lecture d'un PDF passe par ouvrirLecteurPDF(), la visionneuse intégrée.
async function telechargerDocumentAvecProgression(doc, mode=null, rangeStart=null, rangeEnd=null) {
    if (!doc || !doc.Fichier_url || doc.Telechargement_autorise === false || TELECHARGEMENT_DOCUMENT_EN_COURS) return;
    if (!session) { exigerConnexionPourTelechargement(doc); return; }
    // Tous les boutons de téléchargement utilisent le même sélecteur, y compris
    // ceux des listes, favoris et historiques. Le lecteur transmet un choix déjà fait.
    if (!mode) {
      const choix = await demanderChoixTelechargementPDF(doc);
      if (!choix) return;
      mode = choix.mode; rangeStart = choix.start; rangeEnd = choix.end;
    }

    TELECHARGEMENT_DOCUMENT_EN_COURS = true;
    TELECHARGEMENT_ABORT_CONTROLLER = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const signal = TELECHARGEMENT_ABORT_CONTROLLER?.signal;
    const lecteurCorrespond = lecteurPDFCorrespondAuDocument(doc);
    const totalPagesConnues = Math.max(0, lecteurCorrespond ? Number(PDF_EN_COURS?.numPages) || 0 : 0);
    const pageCourante = Math.max(1, totalPagesConnues ? Math.min(totalPagesConnues, Number(PDF_PAGE_ACTUELLE) || 1) : 1);
    const debutPages = mode === 'range' ? Number(rangeStart) : mode === 'current' ? Number(rangeStart) : pageCourante;
    const finPages = mode === 'range' ? Number(rangeEnd) : mode === 'current' ? debutPages : pageCourante;
    if (mode !== 'full' && (!Number.isInteger(debutPages) || !Number.isInteger(finPages) || debutPages < 1 || finPages < debutPages || (totalPagesConnues > 0 && finPages > totalPagesConnues))) {
      TELECHARGEMENT_DOCUMENT_EN_COURS = false;
      TELECHARGEMENT_ABORT_CONTROLLER = null;
      afficherCarteTelechargement(doc,'erreur',null,null,null,'La plage de pages demandée est invalide.');
      return;
    }
    const nomBase = nomFichierTelechargementDepuisDocument(doc).replace(/\.pdf$/i,'');
    const nomTelechargement = mode === 'full' ? nomBase + '.pdf'
      : mode === 'range' ? `${nomBase}_pages-${debutPages}-a-${finPages}.pdf`
      : `${nomBase}_page-${debutPages}.pdf`;

    afficherCarteTelechargement(doc,'preparation',null,0,null,
      mode==='full'?'Préparation du document complet…':mode==='range'
        ? `Préparation des pages ${debutPages} à ${finPages}…`
        : `Préparation de la page ${debutPages}…`
    );

    try {
      let octets = null;

      // Quand le document est déjà ouvert avec PDF.js, getData() réutilise les
      // données chargées et complète uniquement les octets manquants au besoin.
      const sourceDocument=String(doc.Fichier_url||'');
      const sourceEstR2=sourceDocument.startsWith(R2_PUBLIC_URL+'/')||sourceDocument.startsWith(R2_WORKER_URL+'/');
      if (!sourceEstR2 && lecteurCorrespond && PDF_EN_COURS && typeof PDF_EN_COURS.getData === 'function') {
        afficherCarteTelechargement(doc,'progress',null,0,null,'Récupération des données PDF déjà ouvertes…');
        try {
          octets = await PDF_EN_COURS.getData();
        } catch (error) {
          // PDF.js peut échouer à reconstituer toutes les données (notamment
          // après une lecture HTTP Range interrompue dans certains WebView).
          // On retente alors le fichier source au lieu d’abandonner le téléchargement.
          console.warn('[Téléchargement pages PDF] PDF.js getData a échoué ; nouvelle tentative par URL.', error);
          octets = null;
        }
      }

      if (!octets) {
        const source=sourceDocument;
        const headersAuthentifies={Authorization:'Bearer '+String(session?.access_token||''),apikey:SUPABASE_ANON_KEY};
        const optionsSource=signal?{signal,cache:'no-store',headers:headersAuthentifies}:{cache:'no-store',headers:headersAuthentifies};
        let res=null,cle=null,isPrivateR2=!!doc?.privateDocumentId;
        try{
          const u=new URL(source,window.location.href);
          if(u.origin===new URL(R2_PUBLIC_URL).origin)cle=decodeURIComponent(u.pathname.replace(/^\//,''));
          else if(u.origin===new URL(R2_WORKER_URL).origin)cle=decodeURIComponent(u.pathname.replace(/^\//,''));
        }catch(_){}
        if(cle){
          const params=new URLSearchParams();
          params.set('download','1');
          params.set('filename',nomFichierTelechargementDepuisDocument(doc));
          if(!isPrivateR2){
            const documentId=String(doc.id||'').replace(/[^0-9]/g,'');
            if(!documentId)throw new Error('DOCUMENT_ID_REQUIRED_FOR_DOWNLOAD');
            params.set('document_id',documentId);
            params.set('request_id',creerIdentifiantRequeteTelechargement());
          }
          const workerUrl=`${R2_WORKER_URL}/${cle.split('/').map(encodeURIComponent).join('/')}?${params.toString()}`;
          try{res=await fetch(workerUrl,optionsSource);}catch(error){if(error?.name==='AbortError')throw error;throw new Error('DOWNLOAD_WORKER_UNAVAILABLE');}
          if(res.status===402)throw new Error('DOWNLOAD_CREDITS_EXHAUSTED');
          if(res.status===401)throw new Error('DOWNLOAD_AUTH_REQUIRED');
          if(res.status===403)throw new Error('DOCUMENT_DOWNLOAD_NOT_ALLOWED');
        }else{
          try{res=await fetch(source,optionsSource);}catch(error){if(error?.name==='AbortError')throw error;}
        }
        if(!res||!res.ok)throw new Error('Le fichier PDF n’a pas pu être récupéré (HTTP '+(res?.status||'réseau')+').');
        const total = parseInt(res.headers.get('Content-Length') || '', 10);
        if (res.body) {
          const lecteur = res.body.getReader();
          const morceaux = [];
          let recu = 0;
          while(true){
            const {done,value}=await lecteur.read();
            if(done) break;
            if(!value) continue;
            morceaux.push(value);
            recu += value.byteLength;
            afficherCarteTelechargement(
              doc,'progress',
              Number.isFinite(total)&&total>0 ? Math.min(99,Math.round((recu/total)*100)) : null,
              recu,Number.isFinite(total)&&total>0?total:null,'Récupération du fichier PDF…'
            );
          }
          octets = new Uint8Array(await new Blob(morceaux).arrayBuffer());
        } else {
          octets = new Uint8Array(await res.arrayBuffer());
        }
      }

      if (signal?.aborted) throw new DOMException('Téléchargement annulé','AbortError');
      if (!octets || !octets.byteLength) throw new Error('Le fichier PDF reçu est vide.');

      const entetePdf = Array.from(octets.subarray(0, Math.min(1024, octets.length)))
        .map(octet => String.fromCharCode(octet)).join('');
      if (!entetePdf.includes('%PDF-')) {
        throw new Error('La réponse reçue ne contient pas un fichier PDF valide.');
      }

      // Le document complet reste intact. Pour une sélection partielle,
      // vérifier les limites réelles après lecture du nombre de pages du PDF.
      afficherCarteTelechargement(doc,'progress',92,octets.byteLength,octets.byteLength,'Préparation du fichier PDF…');
      let blob;
      if(mode==='full'){
        // Le document complet est conservé octet pour octet : pas de réécriture.
        blob=new Blob([octets],{type:'application/pdf'});
      }else{
        const PDFLib=await chargerPdfLibPourTelechargement();
        const sourcePdf=await PDFLib.PDFDocument.load(octets);
        const totalPages=sourcePdf.getPageCount();
        if(debutPages<1||finPages<debutPages||finPages>totalPages)throw new Error(`Le document contient ${totalPages} pages ; la sélection demandée dépasse cette limite.`);
        const debut=debutPages;
        const fin=finPages;
        const indices=[];
        for(let page=debut;page<=fin;page++) indices.push(page-1);
        if(!indices.length||totalPages<1) throw new Error('Aucune page exploitable dans le PDF.');
        const sortie=await PDFLib.PDFDocument.create();
        try{if(sourcePdf.getTitle())sortie.setTitle(sourcePdf.getTitle());}catch(e){}
        try{if(sourcePdf.getAuthor())sortie.setAuthor(sourcePdf.getAuthor());}catch(e){}
        try{if(sourcePdf.getSubject())sortie.setSubject(sourcePdf.getSubject());}catch(e){}
        const pagesCopiees=await sortie.copyPages(sourcePdf,indices);
        pagesCopiees.forEach(p=>sortie.addPage(p));
        const resultat=await sortie.save({useObjectStreams:true});
        blob=new Blob([resultat],{type:'application/pdf'});
        if(!blob||blob.size<=0) throw new Error('Le PDF partiel créé est vide.');
      }

      if (!blob || blob.size <= 0) throw new Error('Le fichier créé est vide.');

      afficherCarteTelechargement(doc,'progress',97,blob.size,blob.size,'Enregistrement du PDF sur le téléphone…');
      let stockageNatif = null;
      try {
        stockageNatif = await enregistrerBlobPDFSurAppareil(blob, nomTelechargement);
      } catch (erreurStockage) {
        console.warn('[Téléchargement PDF] Stockage natif indisponible ; essai du téléchargement navigateur.', erreurStockage);
      }
      if (!stockageNatif) {
        telechargerBlobDansNavigateur(blob, nomTelechargement);
      }

      await enregistrerTelechargementPersonnel(doc);

      const detailSucces = mode === 'full'
        ? 'Document complet téléchargé.'
        : mode === 'range'
          ? `Pages ${debutPages} à ${finPages} téléchargées.`
          : `Page ${debutPages} téléchargée.`;
      const detailAppareil = stockageNatif
        ? (stockageNatif.partagePropose
            ? detailSucces + ' Fichier préparé dans ' + stockageNatif.emplacement + ' ; le menu de partage permet de choisir où l’enregistrer.'
            : detailSucces + ' Fichier enregistré dans ' + stockageNatif.emplacement + ' de l’application.')
        : detailSucces + ' Le téléchargement du navigateur a été déclenché.';
      afficherCarteTelechargement(doc,'succes',100,blob.size,blob.size,detailAppareil);
    } catch (e) {
      if (e?.name === 'AbortError') {
        afficherCarteTelechargement(doc,'annule',null,null,null,'Le téléchargement a été annulé.');
      } else {
        console.error('[Téléchargement pages PDF]',e);
        const code=String(e?.message||'');
        const message=code==='DOWNLOAD_CREDITS_EXHAUSTED'
          ? 'Votre quota de téléchargements est épuisé. Choisissez un pack de téléchargements dans la Boutique Hesed.'
          : code==='DOWNLOAD_AUTH_REQUIRED'
            ? 'Votre session a expiré. Reconnectez-vous pour télécharger ce document.'
            : code==='DOCUMENT_DOWNLOAD_NOT_ALLOWED'
              ? 'Le téléchargement de ce document n’est pas autorisé.'
              : 'Le téléchargement des pages demandées n’a pas pu être effectué. Réessayez dans quelques instants.';
        afficherCarteTelechargement(doc,'erreur',null,null,null,message);
      }
    } finally {
      TELECHARGEMENT_DOCUMENT_EN_COURS=false;
      TELECHARGEMENT_ABORT_CONTROLLER=null;
    }
  }

  let PDFLIB_CHARGEMENT = null;
  function chargerPdfLibPourTelechargement() {
    if (window.PDFLib?.PDFDocument) return Promise.resolve(window.PDFLib);
    if (PDFLIB_CHARGEMENT) return PDFLIB_CHARGEMENT;
    PDFLIB_CHARGEMENT = new Promise((resolve,reject)=>{
      const s=document.createElement('script');
      s.src='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
      s.async=true;
      s.onload=()=>{
        if(window.PDFLib?.PDFDocument) resolve(window.PDFLib);
        else { PDFLIB_CHARGEMENT=null; reject(new Error('pdf-lib indisponible.')); }
      };
      s.onerror=()=>{PDFLIB_CHARGEMENT=null;reject(new Error('pdf-lib indisponible (réseau bloqué ou instable).'));};
      document.head.appendChild(s);
    });
    return PDFLIB_CHARGEMENT;
  }

  let PDF_DOWNLOAD_CHOICE_ACTIVE = false;
  let PDF_DOWNLOAD_DOC_EN_COURS = null;
  function fermerChoixTelechargementPDF(result=null) {
    const overlay=document.getElementById('pdfDownloadChoiceOverlay');
    if(!overlay) return;
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden','true');
    PDF_DOWNLOAD_CHOICE_ACTIVE=false;
    const resolver=overlay.__auroreResolve;
    overlay.__auroreResolve=null;
    if(typeof resolver==='function') resolver(result);
    PDF_DOWNLOAD_DOC_EN_COURS=null;
  }

  function demanderChoixTelechargementPDF(doc) {
    const overlay=document.getElementById('pdfDownloadChoiceOverlay');
    if(!overlay || PDF_DOWNLOAD_CHOICE_ACTIVE) return Promise.resolve(null);
    PDF_DOWNLOAD_DOC_EN_COURS=doc;
    const lecteurCorrespond=lecteurPDFCorrespondAuDocument(doc);
    const total=Math.max(0,lecteurCorrespond?Number(PDF_EN_COURS?.numPages)||0:0);
    const current=Math.max(1,total?Math.min(total,Number(PDF_PAGE_ACTUELLE)||1):1);
    const start=overlay.querySelector('[data-download-start]');
    const end=overlay.querySelector('[data-download-end]');
    const single=overlay.querySelector('[data-download-single]');
    if(start){start.value='';if(total)start.max=String(total);else start.removeAttribute('max');}
    if(end){end.value='';if(total)end.max=String(total);else end.removeAttribute('max');}
    if(single){single.value=String(current);if(total)single.max=String(total);else single.removeAttribute('max');}
    const singleError=overlay.querySelector('[data-download-single-error]');
    if(singleError){singleError.hidden=true;singleError.textContent='';}
    const rangeError=overlay.querySelector('[data-download-range-error]');
    if(rangeError){rangeError.hidden=true;rangeError.textContent='';}
    const description=overlay.querySelector('[data-download-description]');
    if(description) description.textContent=total
      ? `Ce document contient ${total} page${total>1?'s':''}. Choisissez le contenu du PDF à enregistrer.`
      : 'Choisissez le document complet ou indiquez les numéros de pages à extraire. Les limites seront vérifiées avant la création du PDF.';
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden','false');
    PDF_DOWNLOAD_CHOICE_ACTIVE=true;
    return new Promise(resolve=>{
      overlay.__auroreResolve=resolve;
      requestAnimationFrame(()=>overlay.querySelector('[data-download-mode="full"]')?.focus());
    });
  }

  function initialiserChoixTelechargementPDF() {
    if(document.getElementById('pdfDownloadChoiceOverlay')) return;
    const overlay=document.createElement('div');
    overlay.id='pdfDownloadChoiceOverlay';
    overlay.className='pdf-download-choice-overlay';
    overlay.setAttribute('aria-hidden','true');
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.innerHTML=`
      <div class="pdf-download-choice-card">
        <div class="pdf-download-choice-head">
          <div>
            <div class="pdf-download-choice-eyebrow">Téléchargement PDF</div>
            <h3 class="pdf-download-choice-title">Que souhaitez-vous télécharger ?</h3>
            <p class="pdf-download-choice-description" data-download-description></p>
          </div>
          <button type="button" class="pdf-download-choice-close" aria-label="Fermer">×</button>
        </div>
        <div class="pdf-download-choice-options">
          <button type="button" class="pdf-download-choice-option" data-download-mode="full">
            <span class="pdf-download-choice-icon" aria-hidden="true">PDF</span>
            <span><strong>Document complet</strong><small>Toutes les pages, sans modification du PDF original.</small></span>
          </button>
          <div class="pdf-download-range">
            <div class="pdf-download-range-heading"><strong>Télécharger une plage de pages</strong><small>Indiquez la première et la dernière page.</small></div>
            <div class="pdf-download-range-fields">
              <label>De <input type="number" min="1" step="1" inputmode="numeric" data-download-start aria-label="Page de début"></label>
              <label>À <input type="number" min="1" step="1" inputmode="numeric" data-download-end aria-label="Page de fin"></label>
              <button type="button" data-download-range-submit>Créer le PDF</button>
            </div>
            <p class="pdf-download-range-error" data-download-range-error role="alert" hidden></p>
          </div>
          <div class="pdf-download-range pdf-download-single">
            <div class="pdf-download-range-heading"><strong>Télécharger une seule page</strong><small>Choisissez le numéro de la page à extraire.</small></div>
            <div class="pdf-download-single-fields">
              <label>Page <input type="number" min="1" step="1" inputmode="numeric" data-download-single aria-label="Numéro de la page à télécharger"></label>
              <button type="button" data-download-single-submit>Télécharger la page</button>
            </div>
            <p class="pdf-download-range-error" data-download-single-error role="alert" hidden></p>
          </div>
        </div>
        <button type="button" class="pdf-download-choice-cancel">Annuler</button>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click',(e)=>{if(e.target===overlay) fermerChoixTelechargementPDF(null);});
    overlay.querySelector('.pdf-download-choice-close')?.addEventListener('click',()=>fermerChoixTelechargementPDF(null));
    overlay.querySelector('.pdf-download-choice-cancel')?.addEventListener('click',()=>fermerChoixTelechargementPDF(null));
    overlay.querySelector('[data-download-mode="full"]')?.addEventListener('click',()=>fermerChoixTelechargementPDF({mode:'full'}));
    overlay.querySelector('[data-download-single-submit]')?.addEventListener('click',()=>{
      const lecteurCorrespond=lecteurPDFCorrespondAuDocument(PDF_DOWNLOAD_DOC_EN_COURS);
      const total=Math.max(0,lecteurCorrespond?Number(PDF_EN_COURS?.numPages)||0:0);
      const page=Number(overlay.querySelector('[data-download-single]')?.value);
      const error=overlay.querySelector('[data-download-single-error]');
      if(!Number.isInteger(page)||page<1||(total>0&&page>total)){
        if(error){error.hidden=false;error.textContent=total?`Choisissez une page entière comprise entre 1 et ${total}.`:'Saisissez un numéro de page entier supérieur ou égal à 1.';}
        return;
      }
      fermerChoixTelechargementPDF({mode:'current',start:page,end:page});
    });
    overlay.querySelector('[data-download-range-submit]')?.addEventListener('click',()=>{
      const lecteurCorrespond=lecteurPDFCorrespondAuDocument(PDF_DOWNLOAD_DOC_EN_COURS);
      const total=Math.max(0,lecteurCorrespond?Number(PDF_EN_COURS?.numPages)||0:0);
      const start=Number(overlay.querySelector('[data-download-start]')?.value);
      const end=Number(overlay.querySelector('[data-download-end]')?.value);
      const error=overlay.querySelector('[data-download-range-error]');
      if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end<start||(total>0&&end>total)){
        if(error){error.hidden=false;error.textContent=total?`Saisissez deux pages valides entre 1 et ${total}, avec une page de début inférieure ou égale à la page de fin.`:'Saisissez deux numéros entiers positifs, avec une page de début inférieure ou égale à la page de fin.';}
        return;
      }
      fermerChoixTelechargementPDF({mode:'range',start,end});
    });
    overlay.addEventListener('keydown',(e)=>{if(e.key==='Escape'){e.preventDefault();fermerChoixTelechargementPDF(null);}});
  }
  document.addEventListener('DOMContentLoaded',initialiserChoixTelechargementPDF);
  const btnFermerCarteTelechargement=document.getElementById('downloadProgressClose');
  if(btnFermerCarteTelechargement) btnFermerCarteTelechargement.addEventListener('click',fermerCarteTelechargement);
  const btnAnnulerTelechargement=document.getElementById('downloadProgressCancel');
  if(btnAnnulerTelechargement) btnAnnulerTelechargement.addEventListener('click',()=>TELECHARGEMENT_ABORT_CONTROLLER?.abort());

  // Aucun repli de téléchargement complet ici : un gros PDF doit rester un
  // flux HTTP/Range afin d'éviter de charger 50–200 Mo dans la mémoire du téléphone.

  // Rendu PDF optimisé : affichage immédiat de la première page, puis rendu
  // progressif des autres pages uniquement lorsqu'elles approchent de la zone
  // visible. Cela évite de bloquer l'ouverture des gros documents.
  let pdfRenduObserver = null;
  let pdfPagesRendues = new Set();
  let pdfRendusEnCours = new Map();

  // Logger partagé par le moteur de rendu et la fonction d'ouverture.
  // diagLog() local à ouvrirLecteurPDF n'est pas visible ici (scope JS).
  function diagLogLecteurPDF(message) {
    const el = document.getElementById('pdfViewerDiagLog');
    const box = document.getElementById('pdfViewerDiagBox');
    if (box && box.style.display !== 'none' && el) el.textContent += String(message) + '\n';
    console.log('[Diag lecteur PDF]', message);
  }
  let pdfLargeurBase = 0;

  async function rendreUnePagePDF(n, force=false) {
    // Chaque rendu conserve sa propre instance PDF. Un changement rapide de
    // document ne doit jamais faire poursuivre un rendu avec le PDF suivant.
    const pdfSession = PDF_EN_COURS;
    const jetonSession = PDF_JETON_OUVERTURE;
    const pagesRoot = document.getElementById('pdfViewerPages');
    const etat = (phase, detail='') => diagLogLecteurPDF('PDF_RENDER page='+n+' phase='+phase+' force='+force+' token='+jetonSession+'/'+PDF_JETON_OUVERTURE+' session='+Boolean(PDF_EN_COURS===pdfSession)+' '+detail);
    etat('entrée', 'root='+Boolean(pagesRoot)+' rendered='+pdfPagesRendues.has(n)+' pending='+pdfRendusEnCours.has(n));
    if (!pdfSession) {
      etat('arrêt', 'cause=session_pdf_absente');
      if (force) throw new Error('Rendu page '+n+' impossible : session PDF absente.');
      return;
    }
    if (!force && pdfPagesRendues.has(n)) { etat('déjà_rendue'); return; }
    if (pdfRendusEnCours.has(n)) {
      const renduExistant = pdfRendusEnCours.get(n);
      etat('attente_rendu_existant');
      if (!force) return renduExistant;
      // Le rendu prioritaire de la page 1 ne doit jamais considérer comme
      // terminé un ancien rendu déjà en file d'attente qui n'a rien dessiné.
      diagLogLecteurPDF('→ Page '+n+' : attente du rendu déjà en cours.');
      await renduExistant;
      if (pdfPagesRendues.has(n)) return;
      if (PDF_EN_COURS !== pdfSession || PDF_JETON_OUVERTURE !== jetonSession) {
        throw new Error('Rendu page '+n+' interrompu : le document a changé pendant l’attente.');
      }
      pdfRendusEnCours.delete(n);
      diagLogLecteurPDF('→ Page '+n+' : le rendu précédent ne l’a pas validée, nouvelle tentative.');
    }
    const wrapper = pagesRoot?.querySelector('.pdf-reader-page[data-page="'+n+'"]');
    if (!wrapper) {
      etat('arrêt', 'cause=wrapper_absent rootChildren='+String(pagesRoot?.children?.length));
      if (force) throw new Error('Rendu page '+n+' impossible : conteneur de page introuvable.');
      return;
    }
    const canvas = wrapper.querySelector('canvas');
    if (!canvas) {
      etat('arrêt', 'cause=canvas_absent');
      if (force) throw new Error('Rendu page '+n+' impossible : canvas introuvable.');
      return;
    }

    const promesse = (async()=>{
      etat('getPage_début');
      const page = await pdfSession.getPage(n);
      etat('getPage_ok', 'viewport_api='+Boolean(page?.getViewport)+' render_api='+Boolean(page?.render));
      const pageToujoursPresente = pagesRoot?.contains(wrapper);
      if (PDF_EN_COURS !== pdfSession || PDF_JETON_OUVERTURE !== jetonSession || !pageToujoursPresente) {
        const raison = PDF_EN_COURS !== pdfSession ? 'session PDF remplacée' : PDF_JETON_OUVERTURE !== jetonSession ? 'jeton d’ouverture modifié' : 'conteneur retiré du lecteur';
        etat('annulé_après_getPage', 'cause='+raison);
        diagLogLecteurPDF('→ Rendu page '+n+' interrompu : '+raison+'.');
        if (force) throw new Error('Rendu page '+n+' interrompu : '+raison+'.');
        return;
      }
      const zoneLecteur = document.getElementById('pdfViewerZone');
      const largeurFenetre = zoneLecteur ? Math.max(1, zoneLecteur.clientWidth - 20) : 1;
      const largeurDispo = pdfLargeurBase > 0 ? Math.min(pdfLargeurBase, largeurFenetre) : Math.min(980, largeurFenetre);
      const vpBase = page.getViewport({scale:1, rotation:PDF_ROTATION});
      const echelleAjustement = largeurDispo / Math.max(1, vpBase.width);
      const echelle = Math.max(0.25, Math.min(8, echelleAjustement * PDF_ZOOM));
      const viewport = page.getViewport({scale:echelle, rotation:PDF_ROTATION});
      // Rendu principal volontairement aligné sur le chemin des miniatures :
      // un canvas 1x, un contexte 2D standard, aucun transform DPR. Le chemin
      // précédent combinait canvas haute densité + transform PDF.js + règles
      // CSS width:auto!important, ce qui est fragile sur certains Android.
      const dpr = 1;
      etat('viewport_prêt', 'zone='+zoneLecteur?.clientWidth+'x'+zoneLecteur?.clientHeight+' css='+viewport.width+'x'+viewport.height+' dpr=1 scale='+echelle);

      wrapper.style.setProperty('width', Math.max(1, Math.round(viewport.width)) + 'px', 'important');
      wrapper.style.setProperty('max-width', 'none', 'important');
      wrapper.style.setProperty('margin-left', 'auto', 'important');
      wrapper.style.setProperty('margin-right', 'auto', 'important');

      // Toujours remplacer le canvas avant rendu : aucun contexte ou état
      // résiduel d'une tentative précédente ne peut contaminer cette page.
      const cible = document.createElement('canvas');
      cible.setAttribute('aria-label','Page '+n+' sur '+pdfSession.numPages);
      cible.width = Math.max(1, Math.ceil(viewport.width));
      cible.height = Math.max(1, Math.ceil(viewport.height));
      cible.style.setProperty('display', 'block', 'important');
      cible.style.setProperty('width', viewport.width + 'px', 'important');
      cible.style.setProperty('height', viewport.height + 'px', 'important');
      cible.style.setProperty('max-width', 'none', 'important');
      cible.style.setProperty('margin-left', 'auto', 'important');
      cible.style.setProperty('margin-right', 'auto', 'important');
      canvas.replaceWith(cible);

      const contexte = cible.getContext('2d');
      etat('canvas_context', 'density=1 canvas='+cible.width+'x'+cible.height+' context='+Boolean(contexte));
      if (!contexte) throw new Error('Contexte Canvas 2D indisponible sur le canvas principal.');
      etat('page_render_début', 'density=1 mode=miniature-compatible');
      try {
        await page.render({canvasContext:contexte, viewport}).promise;
        etat('page_render_ok', 'density=1');
      } catch (error) {
        etat('page_render_erreur', 'name='+String(error?.name)+' message='+String(error?.message||error));
        throw new Error('PDF.js page.render() a échoué : '+String(error?.name||'Error')+' — '+String(error?.message||error));
      }

      if (PDF_EN_COURS !== pdfSession || PDF_JETON_OUVERTURE !== jetonSession || !pagesRoot?.contains(wrapper)) {
        const raison = PDF_EN_COURS !== pdfSession ? 'session PDF remplacée' : PDF_JETON_OUVERTURE !== jetonSession ? 'jeton d’ouverture modifié' : 'conteneur retiré du lecteur';
        diagLogLecteurPDF('→ Page '+n+' dessinée mais non validée : '+raison+'.');
        if (force) throw new Error('Page '+n+' dessinée mais non validée : '+raison+'.');
        return;
      }
      pdfPagesRendues.add(n);
      wrapper.classList.add('pdf-page-rendered');
      etat('validée', 'canvas='+cible.width+'x'+cible.height+' connected='+pagesRoot.contains(wrapper));
    })().finally(()=>{ if (pdfRendusEnCours.get(n) === promesse) pdfRendusEnCours.delete(n); });

    pdfRendusEnCours.set(n,promesse);
    return promesse;
  }

  function installerRenduProgressifPDF(){
    if(pdfRenduObserver) pdfRenduObserver.disconnect();
    const zone=document.getElementById('pdfViewerZone');
    const wrappers=document.querySelectorAll('#pdfViewerPages .pdf-reader-page');
    if(!zone || !wrappers.length) return;

    if('IntersectionObserver' in window){
      // Le lecteur peut être fermé pendant qu'un callback IntersectionObserver
      // est encore en file d'attente. Dans ce cas PDF_EN_COURS devient null et
      // l'ancien code provoquait : "Cannot read properties of null (reading 'numPages')".
      const totalPagesObservees = PDF_EN_COURS ? Number(PDF_EN_COURS.numPages) || 0 : 0;
      const jetonObserve = PDF_JETON_OUVERTURE;
      const racineObservee = document.getElementById('pdfViewerPages');
      pdfRenduObserver=new IntersectionObserver(entries=>{
        if (!PDF_EN_COURS || PDF_JETON_OUVERTURE !== jetonObserve || document.getElementById('pdfViewerPages') !== racineObservee || PDF_EN_COURS.numPages !== totalPagesObservees) return;
        entries.filter(e=>e.isIntersecting && racineObservee.contains(e.target)).forEach(e=>{
          if (!PDF_EN_COURS || PDF_JETON_OUVERTURE !== jetonObserve) return;
          const n=Number(e.target.dataset.page)||1;
          rendreUnePagePDF(n);
          // Prépare aussi les pages voisines pour que le défilement reste fluide.
          if(n>1) rendreUnePagePDF(n-1);
          if(PDF_EN_COURS && n<totalPagesObservees) rendreUnePagePDF(n+1);
        });
      },{root:zone,rootMargin:'900px 0px',threshold:0.01});
      wrappers.forEach(w=>pdfRenduObserver.observe(w));
    } else {
      // Repli léger pour les navigateurs sans IntersectionObserver.
      for(let n=1;n<=Math.min(3,PDF_EN_COURS.numPages);n++) rendreUnePagePDF(n);
    }
  }

  async function rendrePagePDF(numero, jetonOuverture=PDF_JETON_OUVERTURE) {
    const pdfSession = PDF_EN_COURS;
    if (!pdfSession || jetonOuverture !== PDF_JETON_OUVERTURE) return;
    numero = Math.max(1, Math.min(numero, pdfSession.numPages));
    PDF_PAGE_ACTUELLE = numero;
    const zone = document.getElementById('pdfViewerZone');
    const pages = document.getElementById('pdfViewerPages');
    if (!zone || !pages) return;
    try {
      if(pdfRenduObserver) pdfRenduObserver.disconnect();
      pdfPagesRendues.clear();
      pdfRendusEnCours.clear();
      pages.innerHTML = '';
      pages.style.transform = '';
      pages.style.transformOrigin = '';
      // Une nouvelle ouverture doit toujours repartir de 100 % et de la
      // largeur réelle du lecteur. Le zoom CSS de l'ancien document ne doit
      // jamais être conservé, même si PDF_ZOOM vient d'être réinitialisé.
      pages.style.zoom = '1';
      pages.style.width = '100%';
      pages.style.maxWidth = '100%';
      pages.style.margin = '0 auto';
      pages.style.marginBottom = '0';
      document.getElementById('pdfViewerLoading').style.display = 'flex';
      document.getElementById('pdfViewerStatut').textContent = 'Ouverture du document…';

      // Largeur automatique unique pour toute la série de pages.
      // On retire une petite marge interne afin qu'aucune page ne déborde,
      // même sur un écran mobile étroit.
      pdfLargeurBase = Math.max(1, Math.min(980, zone.clientWidth - 20));
      pages.style.width = pdfLargeurBase + 'px';
      pages.style.maxWidth = '100%';
      pages.style.zoom = '1';
      pages.style.transform = 'none';
      pages.style.transformOrigin = 'top center';
      pages.style.marginLeft = 'auto';
      pages.style.marginRight = 'auto';
      const total=pdfSession.numPages;

      // Les emplacements gardent une hauteur estimée : sans cela, les pages
      // non rendues font ~0px et IntersectionObserver les considère déjà hors
      // écran. On peut donc réellement rendre 1, puis 2, puis 3… au défilement.
      let hauteurEstimee = Math.max(260, Math.round(pdfLargeurBase * 1.414));
      try {
        const page1Meta = await pdfSession.getPage(1);
        const vp1 = page1Meta.getViewport({scale:1, rotation:PDF_ROTATION});
        if (vp1.width > 0) hauteurEstimee = Math.max(260, Math.round(pdfLargeurBase * (vp1.height / vp1.width) * PDF_ZOOM));
      } catch(e) {}
      for(let n=1;n<=total;n++){
        const wrapper=document.createElement('div');
        wrapper.className='pdf-reader-page';
        wrapper.dataset.page=String(n);
        wrapper.style.minHeight=Math.round(hauteurEstimee + 32)+'px';
        const canvas=document.createElement('canvas');
        canvas.setAttribute('aria-label','Page '+n+' sur '+total);
        const label=document.createElement('span');
        label.className='pdf-reader-page-label';
        label.textContent=n+' / '+total;
        wrapper.appendChild(canvas);
        wrapper.appendChild(label);
        pages.appendChild(wrapper);
      }

      document.getElementById('pdfViewerPage').textContent='1 / '+total;
      document.getElementById('pdfViewerPrec').disabled=total<=1;
      document.getElementById('pdfViewerSuiv').disabled=total<=1;

      // Priorité absolue à la première page : le document devient lisible dès
      // que cette page est prête, sans attendre le rendu du reste.
      mettreAJourProgressionLecteurPDF(88,'Rendu de la première page',{speedText:'Préparation de l’affichage…'});
      await rendreUnePagePDF(1,true);
      // Un changement de document peut survenir pendant le rendu. L'ancien
      // passage ne doit jamais masquer le chargement du nouveau PDF ni marquer
      // son propre document comme prêt.
      if (jetonOuverture !== PDF_JETON_OUVERTURE || PDF_EN_COURS !== pdfSession) return;
      const premierePageWrapper = document.querySelector('#pdfViewerPages .pdf-reader-page[data-page="1"]');
      // Lecteur PDF+ remplace rendreUnePagePDF() par son propre moteur et marque
      // directement le wrapper .pdf-page-rendered. Il ne partage pas le Set privé.
      // Accepter cette validation évite un faux échec à la deuxième ouverture.
      if (!pdfPagesRendues.has(1) && !premierePageWrapper?.classList.contains('pdf-page-rendered')) {
        throw new Error('La première page n’a pas été rendue (ni le moteur standard ni PDF+ ne l’ont validée).');
      }
      const overlayTransition=document.getElementById('pdfViewerOverlay');
      if(overlayTransition?.classList.contains('pdf-switch-transition-pending')){
        overlayTransition.classList.remove('pdf-switch-transition-pending');
        overlayTransition.classList.add('pdf-switching-in');
        setTimeout(()=>overlayTransition.classList.remove('pdf-switching-in','pdf-switching-forward','pdf-switching-backward'),460);
      }
      document.getElementById('pdfViewerLoading').style.display='none';
      document.getElementById('pdfViewerErreurBox').style.display='none';
      // Les premières pages sont visibles : la barre pleine largeur laisse la
      // place à la sphère compacte pour ne plus gêner la lecture.
      activerModeCompactProgressionPDF();
      installerRenduProgressifPDF();
      installerSuiviPagesPDF();
      const pdfSessionToken = PDF_JETON_OUVERTURE;
      // Précharge une seule page à la fois : page 2 après la page 1, puis la
      // suivante si elle existe. Cela rend le comportement déterministe même
      // si IntersectionObserver est capricieux sur certains Android.
      (async()=>{
        for(let n=2;n<=Math.min(total,4);n++){
          if(PDF_JETON_OUVERTURE !== pdfSessionToken || !PDF_EN_COURS) break;
          try {
            await rendreUnePagePDF(n);
          } catch (error) {
            const message = String(error?.message || error || '');
            if (!/rendering\s+cancelled|RenderingCancelled/i.test(message)) {
              console.warn('[Lecteur PDF] pré-rendu interrompu :', error);
            }
          }
        }
      })().catch(()=>{});
      document.getElementById('pdfViewerStatut').textContent='';
      requestAnimationFrame(majBarreDefilementPDF);
    } catch(err){
      if (jetonOuverture !== PDF_JETON_OUVERTURE || PDF_EN_COURS !== pdfSession) return;
      console.error('[Lecteur PDF] échec de rendu continu',err);
      // Laisse ouvrirLecteurPDF présenter une seule erreur cohérente et son
      // bouton de réessai ; ne pas avaler le rejet comme un succès.
      throw err;
    }
  }

  function pagePDFVisibleCible(direction) {
    const pages=document.querySelectorAll('#pdfViewerPages .pdf-reader-page');
    if (!pages.length) return;
    let idx=Math.max(0, PDF_PAGE_ACTUELLE-1);
    idx=Math.max(0,Math.min(pages.length-1,idx+direction));
    pages[idx].scrollIntoView({behavior:'smooth',block:PDF_MODE_LECTURE==='horizontal'?'center':'start',inline:PDF_MODE_LECTURE==='horizontal'?'center':'nearest'});
    PDF_PAGE_ACTUELLE=idx+1;
    document.getElementById('pdfViewerPage').textContent=(idx+1)+' / '+pages.length;
    majBarreDefilementPDF();
  }

  let pdfPagesObserver=null;
  function installerSuiviPagesPDF(){
    if(pdfPagesObserver) pdfPagesObserver.disconnect();
    const zone=document.getElementById('pdfViewerZone');
    const pages=document.querySelectorAll('#pdfViewerPages .pdf-reader-page');
    if(!zone || !pages.length || !('IntersectionObserver' in window)) return;
    pdfPagesObserver=new IntersectionObserver(entries=>{
      let meilleure=null;
      for(const entry of entries){ if(entry.isIntersecting && (!meilleure || entry.intersectionRatio>meilleure.intersectionRatio)) meilleure=entry; }
      if(meilleure){
        const n=Number(meilleure.target.dataset.page)||1;
        PDF_PAGE_ACTUELLE=n;
        document.getElementById('pdfViewerPage').textContent=n+' / '+pages.length;
        majBarreDefilementPDF();
      }
    },{root:zone,threshold:[0.35,0.6,0.85]});
    pages.forEach(p=>pdfPagesObserver.observe(p));
    requestAnimationFrame(majBarreDefilementPDF);
  }

  function mettreAJourModeLecturePDF() {
    const zone = document.getElementById('pdfViewerZone');
    if (!zone) return;
    const horizontal = PDF_MODE_LECTURE === 'horizontal';
    zone.classList.toggle('pdf-lecture-horizontal', horizontal);
    zone.classList.toggle('pdf-lecture-vertical', !horizontal);
    const verticalBtn = document.getElementById('pdfViewerModeVertical');
    const horizontalBtn = document.getElementById('pdfViewerModeHorizontal');
    if (verticalBtn) verticalBtn.setAttribute('aria-pressed', String(!horizontal));
    if (horizontalBtn) horizontalBtn.setAttribute('aria-pressed', String(horizontal));
  }

  function changerModeLecturePDF(mode) {
    const zone = document.getElementById('pdfViewerZone');
    if (!zone || !['vertical','horizontal'].includes(mode) || PDF_MODE_LECTURE === mode) return;
    const page = document.querySelector('#pdfViewerPages .pdf-reader-page[data-page="'+PDF_PAGE_ACTUELLE+'"]');
    PDF_MODE_LECTURE = mode;
    mettreAJourModeLecturePDF();
    requestAnimationFrame(() => {
      if (page) page.scrollIntoView({behavior:'auto', block:'center', inline:'center'});
      document.getElementById('pdfViewerPages')?.focus?.({preventScroll:true});
      majBarreDefilementPDF();
    });
  }

  document.getElementById('pdfViewerModeVertical')?.addEventListener('click', () => changerModeLecturePDF('vertical'));
  document.getElementById('pdfViewerModeHorizontal')?.addEventListener('click', () => changerModeLecturePDF('horizontal'));

  // ---------- MENU "3 POINTS" (regroupe zoom / ajuster / mode / récents / téléchargement / signalement) ----------
  // Un unique bouton en haut à gauche ouvre un panneau qui rassemble tous les
  // outils autrefois répartis sur une barre d'outils pleine largeur. Les
  // boutons eux-mêmes (id inchangés) gardent exactement leur comportement.
  function ouvrirMenuLecteurPDF() {
    const toggle = document.getElementById('pdfViewerMenuToggle');
    const panel = document.getElementById('pdfViewerMenuPanel');
    if (!toggle || !panel) return;
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    toggle.setAttribute('aria-expanded', 'true');
  }
  function fermerMenuLecteurPDF() {
    const toggle = document.getElementById('pdfViewerMenuToggle');
    const panel = document.getElementById('pdfViewerMenuPanel');
    if (!toggle || !panel) return;
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    // Referme aussi le sous-panneau "Documents récents" s'il était ouvert.
    const recentPanel = document.getElementById('pdfRecentPanel');
    const recentToggle = document.getElementById('pdfRecentToggle');
    if (recentPanel) { recentPanel.classList.remove('open'); recentPanel.setAttribute('aria-hidden','true'); }
    if (recentToggle) recentToggle.setAttribute('aria-expanded','false');
  }
  (function initialiserMenuLecteurPDF() {
    const toggle = document.getElementById('pdfViewerMenuToggle');
    const panel = document.getElementById('pdfViewerMenuPanel');
    if (!toggle || !panel) return;
    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      panel.classList.contains('open') ? fermerMenuLecteurPDF() : ouvrirMenuLecteurPDF();
    });
    document.addEventListener('click', (e) => {
      if (!panel.classList.contains('open')) return;
      if (toggle.contains(e.target) || panel.contains(e.target)) return;
      fermerMenuLecteurPDF();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && panel.classList.contains('open')) fermerMenuLecteurPDF();
    });
  })();

  function allerPagePrecedente() { pagePDFVisibleCible(-1); }
  function allerPageSuivante()   { pagePDFVisibleCible(1); }
  document.getElementById('pdfViewerPrec').addEventListener('click', allerPagePrecedente);
  document.getElementById('pdfViewerSuiv').addEventListener('click', allerPageSuivante);

  // ---------- BARRE DE DÉFILEMENT PERSONNALISÉE ----------
  // #pdfViewerZone garde son défilement natif (overflow:auto) : cette barre
  // n'est qu'un indicateur/raccourci visuel synchronisé dessus, elle ne
  // remplace rien de l'existant et se masque simplement s'il n'y a rien à
  // faire défiler ou en mode lecture horizontale (pagination par page, pas
  // de long défilement vertical dans ce mode).
  function majBarreDefilementPDF() {
    const zone = document.getElementById('pdfViewerZone');
    const track = document.getElementById('pdfViewerScrollbar');
    const thumb = document.getElementById('pdfViewerScrollbarThumb');
    if (!zone || !track || !thumb) return;
    const scrollable = zone.scrollHeight - zone.clientHeight;
    if (PDF_MODE_LECTURE === 'horizontal' || scrollable <= 1) { track.style.display = 'none'; return; }
    track.style.display = '';
    const trackH = track.clientHeight;
    const ratioVisible = Math.min(1, zone.clientHeight / zone.scrollHeight);
    const thumbH = Math.max(28, trackH * ratioVisible);
    const maxThumbTop = Math.max(0, trackH - thumbH);
    const progression = scrollable > 0 ? (zone.scrollTop / scrollable) : 0;
    thumb.style.height = thumbH + 'px';
    const thumbTop = progression * maxThumbTop;
    thumb.style.top = thumbTop + 'px';
    const indicateur = document.getElementById('pdfViewerScrollbarPage');
    if(indicateur){
      const total=PDF_EN_COURS?.numPages || document.querySelectorAll('#pdfViewerPages .pdf-reader-page').length || 1;
      indicateur.textContent=PDF_PAGE_ACTUELLE+' / '+total;
      indicateur.style.top=(thumbTop + thumbH/2)+'px';
    }
  }
  (function initialiserBarreDefilementPDF() {
    const zone = document.getElementById('pdfViewerZone');
    const track = document.getElementById('pdfViewerScrollbar');
    const thumb = document.getElementById('pdfViewerScrollbarThumb');
    if (!zone || !track || !thumb) return;
    zone.addEventListener('scroll', majBarreDefilementPDF, { passive: true });
    window.addEventListener('resize', majBarreDefilementPDF);
    let glissementActif = false, yDepart = 0, scrollDepart = 0;
    thumb.addEventListener('pointerdown', (e) => {
      glissementActif = true; yDepart = e.clientY; scrollDepart = zone.scrollTop;
      try { thumb.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    thumb.addEventListener('pointermove', (e) => {
      if (!glissementActif) return;
      const trackH = track.clientHeight, thumbH = thumb.clientHeight;
      const scrollable = zone.scrollHeight - zone.clientHeight;
      const deplacement = trackH - thumbH;
      if (deplacement <= 0) return;
      const deltaScroll = ((e.clientY - yDepart) / deplacement) * scrollable;
      zone.scrollTop = Math.max(0, Math.min(scrollable, scrollDepart + deltaScroll));
    });
    const arreterGlissement = (e) => { glissementActif = false; try { thumb.releasePointerCapture(e.pointerId); } catch (err) {} };
    thumb.addEventListener('pointerup', arreterGlissement);
    thumb.addEventListener('pointercancel', arreterGlissement);
    track.addEventListener('click', (e) => {
      if (e.target === thumb) return;
      const rect = track.getBoundingClientRect();
      const ratio = (e.clientY - rect.top) / rect.height;
      const scrollable = zone.scrollHeight - zone.clientHeight;
      zone.scrollTop = Math.max(0, Math.min(scrollable, ratio * scrollable));
    });
  })();

  // ---------- RECHERCHE / SAUT DE PAGE ----------
  function allerPageNumero(n) {
    const pages = document.querySelectorAll('#pdfViewerPages .pdf-reader-page');
    if (!PDF_EN_COURS || !pages.length) return;
    const total = Math.min(pages.length, Number(PDF_EN_COURS.numPages) || pages.length);
    const cible = Math.max(1, Math.min(total, Math.round(Number(n)) || 1));
    const pageCible = pages[cible - 1];
    if (!pageCible) return;
    pageCible.scrollIntoView({ behavior: 'smooth', block: PDF_MODE_LECTURE === 'horizontal' ? 'center' : 'start', inline: PDF_MODE_LECTURE === 'horizontal' ? 'center' : 'nearest' });
    PDF_PAGE_ACTUELLE = cible;
    const indicateur = document.getElementById('pdfViewerPage');
    if (indicateur) indicateur.textContent = cible + ' / ' + total;
  }
  (function initialiserRecherchePagePDF() {
    const toggle = document.getElementById('pdfViewerPageJumpToggle');
    const panel = document.getElementById('pdfViewerPageJumpPanel');
    const input = document.getElementById('pdfViewerPageJumpInput');
    const go = document.getElementById('pdfViewerPageJumpGo');
    if (!toggle || !panel || !input || !go) return;
    function fermer() { panel.classList.remove('open'); panel.setAttribute('aria-hidden', 'true'); toggle.setAttribute('aria-expanded', 'false'); }
    function ouvrir() {
      if (!PDF_EN_COURS) return;
      input.max = String(PDF_EN_COURS.numPages);
      input.value = String(PDF_PAGE_ACTUELLE);
      panel.classList.add('open'); panel.setAttribute('aria-hidden', 'false'); toggle.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => input.focus());
    }
    toggle.addEventListener('click', (e) => { e.stopPropagation(); panel.classList.contains('open') ? fermer() : ouvrir(); });
    function valider() {
      if (!PDF_EN_COURS || !input.value) return;
      allerPageNumero(input.value);
      fermer();
    }
    go.addEventListener('click', valider);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); valider(); } });
    document.addEventListener('click', (e) => {
      if (!panel.classList.contains('open')) return;
      if (toggle.contains(e.target) || panel.contains(e.target)) return;
      fermer();
    });
  })();
  // Dissuasion raisonnable : pas de menu contextuel (clic droit) sur la zone de
  // lecture. Cela n'empêche pas une capture d'écran ou l'inspection réseau,
  // mais retire les raccourcis évidents ("Enregistrer l'image sous…").
  document.getElementById('pdfViewerZone').addEventListener('contextmenu', (e) => e.preventDefault());

  // -- Défilement tactile : vertical uniquement. Aucun changement de page horizontal.
  // Le lecteur reste volontairement en pan-y pour un confort proche d'un livre numérique.

  // -- Zoom / ajustement / rotation --
  // Le zoom est appliqué au rendu de CHAQUE page : le document entier reste
  // cohérent, au lieu d'étirer uniquement un texte ou une page isolée.
  let pdfRenduZoomEnCours = false;
  let pdfZoomDemandeEnAttente = null;

  function memoriserAncragePDF() {
    const zone=document.getElementById('pdfViewerZone');
    const page=document.querySelector('#pdfViewerPages .pdf-reader-page[data-page="'+PDF_PAGE_ACTUELLE+'"]');
    if(!zone || !page) return null;
    const zr=zone.getBoundingClientRect();
    const pr=page.getBoundingClientRect();
    return {
      page:PDF_PAGE_ACTUELLE,
      ratio:Math.max(0,Math.min(1,(zr.top+zr.height*0.35-pr.top)/Math.max(1,pr.height)))
    };
  }

  async function appliquerZoom(delta, valeurAbsolue=false, ancrage=null) {
    const cible=valeurAbsolue ? delta : (PDF_ZOOM + delta);
    const prochain=Math.max(PDF_ZOOM_MIN,Math.min(PDF_ZOOM_MAX,+Number(cible).toFixed(2)));
    const pages=document.getElementById('pdfViewerPages');
    const zone=document.getElementById('pdfViewerZone');
    if(prochain===PDF_ZOOM) {
      if(pages) pages.style.zoom='1';
      const niveauActuel=document.getElementById('pdfViewerZoomLevel');
      if(niveauActuel) niveauActuel.textContent=Math.round(PDF_ZOOM*100)+'%';
      return;
    }
    const ancien=PDF_ZOOM;
    PDF_ZOOM=prochain;
    const niveau=document.getElementById('pdfViewerZoomLevel');
    if(niveau) niveau.textContent=Math.round(PDF_ZOOM*100)+'%';
    if(!pages || !zone) return;

    // Le zoom du lecteur est maintenant un zoom de mise en page, pas une
    // transformation CSS flottante. Cela évite le décalage du document sous
    // les doigts sur Android : la zone de défilement connaît réellement la
    // nouvelle taille du document. On conserve en plus la position relative
    // de lecture pour que la page courante reste sous les yeux.
    // Le point d'ancrage reste fixe à l'écran : le zoom se fait directement
    // autour de la zone regardée, sans déplacement parasite.
    const pointX=ancrage && Number.isFinite(ancrage.x) ? Math.max(0,Math.min(zone.clientWidth,ancrage.x)) : zone.clientWidth/2;
    const pointY=ancrage && Number.isFinite(ancrage.y) ? Math.max(0,Math.min(zone.clientHeight,ancrage.y)) : Math.min(zone.clientHeight*0.38,Math.max(40,zone.clientHeight/2));
    const ancienX=zone.scrollLeft+pointX;
    const ancienY=zone.scrollTop+pointY;
    const ratio=prochain/Math.max(0.01,ancien);

    pages.style.transform='none';
    pages.style.transformOrigin='top center';
    pages.style.width='100%';
    // PDF_ZOOM est déjà intégré à l'échelle PDF.js : aucun zoom CSS permanent.
    pages.style.zoom='1';
    pages.style.marginBottom='0';

    requestAnimationFrame(async()=>{
      zone.scrollLeft=Math.max(0,ancienX*ratio-pointX);
      zone.scrollTop=Math.max(0,ancienY*ratio-pointY);

      // Les pages visibles sont rerendues à la résolution correspondant au
      // nouveau zoom, sans attendre tout le document.
      const visibles=[...document.querySelectorAll('#pdfViewerPages .pdf-reader-page')].filter(el=>{
        const r=el.getBoundingClientRect(), z=zone.getBoundingClientRect();
        return r.bottom>z.top-700 && r.top<z.bottom+700;
      });
      for(const el of visibles){
        const n=Number(el.dataset.page)||1;
        pdfPagesRendues.delete(n);
        await rendreUnePagePDF(n,true);
      }
      installerRenduProgressifPDF();
    });
  }

  // Un appui bref = un seul pas de 1 %. Un appui prolongé (≈350 ms)
  // lance ensuite une progression continue, toujours de 1 % en 1 %.
  function installerAppuiProlongeZoom(id, delta) {
    const bouton=document.getElementById(id);
    if(!bouton) return;
    let depart=null;
    let intervalle=null;
    let appuiLong=false;
    let ignorerClic=false;

    const arreter=()=>{
      if(depart){clearTimeout(depart);depart=null;}
      if(intervalle){clearInterval(intervalle);intervalle=null;}
      if(appuiLong) ignorerClic=true;
      appuiLong=false;
    };

    bouton.addEventListener('click',(e)=>{
      if(ignorerClic){
        ignorerClic=false;
        e.preventDefault();
        return;
      }
      appliquerZoom(delta);
    });

    bouton.addEventListener('pointerdown',()=>{
      if(depart) clearTimeout(depart);
      if(intervalle) clearInterval(intervalle);
      appuiLong=false;
      depart=setTimeout(()=>{
        depart=null;
        appuiLong=true;
        intervalle=setInterval(()=>appliquerZoom(delta),90);
      },350);
    });

    ['pointerup','pointercancel','pointerleave'].forEach(type=>{
      bouton.addEventListener(type,arreter);
    });
    bouton.addEventListener('blur',arreter);
  }
  installerAppuiProlongeZoom('pdfViewerZoomIn', PDF_ZOOM_PAS);
  installerAppuiProlongeZoom('pdfViewerZoomOut', -PDF_ZOOM_PAS);

  document.getElementById('pdfViewerAjuster').addEventListener('click', () => appliquerZoom(1,true));

  // Pinçage à deux doigts : zoom progressif par petits pas de 1 %.
  // Pendant le geste, seule la mise à l'échelle de la zone est ajustée : le
  // rendu PDF lourd n'est effectué qu'à la fin du geste, ce qui évite les
  // à-coups visibles tout en gardant une progression naturelle 100, 101, 102…
  let pdfPinchActif=false, pdfPinchDistanceInitiale=0, pdfPinchZoomInitial=1;
  let pdfPinchLastX=0, pdfPinchLastY=0;
  let pdfPinchZoomAffiche=1, pdfPinchRaf=0;
  const pdfZoneGeste=document.getElementById('pdfViewerZone');
  if(pdfZoneGeste){
    let pdfBalayageX=0, pdfBalayageY=0, pdfBalayageDebut=0, pdfBalayageAutorise=false, pdfIgnorerProchainClic=false;
    pdfZoneGeste.addEventListener('touchstart',(e)=>{
      if(e.touches.length===1){
        const cible=e.target;
        pdfBalayageAutorise=!cible.closest('button,a,input,select,textarea') && !document.getElementById('pdfViewerMenuPanel')?.classList.contains('open');
        pdfBalayageX=e.touches[0].clientX;
        pdfBalayageY=e.touches[0].clientY;
        pdfBalayageDebut=Date.now();
      } else { pdfBalayageAutorise=false; }
      if(e.touches.length!==2) return;
      const dx=e.touches[0].clientX-e.touches[1].clientX;
      const dy=e.touches[0].clientY-e.touches[1].clientY;
      const distance=Math.hypot(dx,dy);
      if(distance<10) return;
      pdfPinchLastX=((e.touches[0].clientX+e.touches[1].clientX)/2)-pdfZoneGeste.getBoundingClientRect().left;
      pdfPinchLastY=((e.touches[0].clientY+e.touches[1].clientY)/2)-pdfZoneGeste.getBoundingClientRect().top;
      pdfPinchActif=true;
      pdfPinchDistanceInitiale=distance;
      pdfPinchZoomInitial=PDF_ZOOM;
      pdfPinchZoomAffiche=PDF_ZOOM;
    },{passive:true});

    pdfZoneGeste.addEventListener('touchmove',(e)=>{
      if(!pdfPinchActif || e.touches.length!==2) return;
      e.preventDefault();
      const dx=e.touches[0].clientX-e.touches[1].clientX;
      const dy=e.touches[0].clientY-e.touches[1].clientY;
      const distance=Math.hypot(dx,dy);
      if(distance<10) return;
      const ratio=distance/Math.max(1,pdfPinchDistanceInitiale);
      const cible=Math.max(PDF_ZOOM_MIN,Math.min(PDF_ZOOM_MAX,pdfPinchZoomInitial*ratio));
      // 1 % par étape : 1.00 → 1.01 → 1.02…
      const ciblePas=Math.round(cible*100)/100;
      if(ciblePas===pdfPinchZoomAffiche) return;
      pdfPinchZoomAffiche=ciblePas;
      if(pdfPinchRaf) return;
      pdfPinchRaf=requestAnimationFrame(()=>{
        pdfPinchRaf=0;
        const pages=document.getElementById('pdfViewerPages');
        if(pages) {
          // Aperçu temporaire relatif au zoom réellement rendu.
          pages.style.zoom=String(pdfPinchZoomAffiche / Math.max(0.01,pdfPinchZoomInitial));
        }
        const niveau=document.getElementById('pdfViewerZoomLevel');
        if(niveau) niveau.textContent=Math.round(pdfPinchZoomAffiche*100)+'%';
      });
    },{passive:false});

    const terminerPinch=()=>{
      if(!pdfPinchActif) return;
      pdfPinchActif=false;
      if(pdfPinchRaf){cancelAnimationFrame(pdfPinchRaf);pdfPinchRaf=0;}
      const cible=Math.max(PDF_ZOOM_MIN,Math.min(PDF_ZOOM_MAX,pdfPinchZoomAffiche));
      // Le rendu définitif est fait une seule fois, après le geste, pour éviter
      // les saccades liées au rerendu des pages à chaque mouvement du doigt.
      appliquerZoom(cible,true,{x:pdfPinchLastX,y:pdfPinchLastY});
    };
    pdfZoneGeste.addEventListener('touchend',(e)=>{
      terminerPinch();
      if(!pdfBalayageAutorise || e.changedTouches.length!==1) return;
      const dx=e.changedTouches[0].clientX-pdfBalayageX;
      const dy=e.changedTouches[0].clientY-pdfBalayageY;
      const duree=Date.now()-pdfBalayageDebut;
      pdfBalayageAutorise=false;
      if(duree>750 || Math.abs(dx)<75 || Math.abs(dx)<Math.abs(dy)*1.35) return;
      // En défilement horizontal, le geste latéral sert exclusivement à
      // parcourir les pages du document : il ne change jamais de PDF.
      if(PDF_MODE_LECTURE === 'horizontal') return;
      // En défilement vertical, les deux sens parcourent l'historique des PDF :
      // gauche = document plus ancien/précédent ; droite = document plus récent/suivant.
      pdfIgnorerProchainClic=true;
      setTimeout(()=>{pdfIgnorerProchainClic=false;},400);
      if(dx<0) ouvrirDocumentRecentAdjacent(1);
      else ouvrirDocumentRecentAdjacent(-1);
    },{passive:true});
    pdfZoneGeste.addEventListener('touchcancel',()=>{pdfBalayageAutorise=false;terminerPinch();},{passive:true});

    // Lecture immersive : un appui simple sur le document masque les barres
    // du haut et du bas pour ne laisser que le PDF, plein écran. Un second
    // appui les fait réapparaître. On ignore les clics sur un élément
    // interactif (bouton, lien…) et pendant un pincement à deux doigts.
    pdfZoneGeste.addEventListener('click',(e)=>{
      if(pdfIgnorerProchainClic){pdfIgnorerProchainClic=false;e.preventDefault();return;}
      if(pdfPinchActif)return;
      if(e.target.closest('button,a,input,select,textarea'))return;
      document.getElementById('pdfViewerOverlay')?.classList.toggle('pdf-immersive');
    });
  }
  // -- Navigation clavier (bonnes pratiques ; pas un audit RGAA/WCAG complet) --
  document.getElementById('pdfViewerOverlay').addEventListener('keydown', (e) => {
    if (document.getElementById('pdfViewerOverlay').style.display === 'none') return;
    if (e.key === 'Escape') { e.preventDefault(); demanderFermetureLecteur(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); allerPagePrecedente(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); allerPageSuivante(); }
  });

  // Ferme le lecteur en respectant l'historique : si l'entrée d'historique
  // actuelle est bien celle poussée par ouvrirLecteurPDF (lecteurPDF:true), un
  // simple "retour" la dépile proprement (déclenche le popstate ci-dessous, qui
  // referme réellement l'overlay et restaure le défilement de l'écran précédent).
  // Sinon (overlay fermé par un autre chemin), on masque directement sans toucher
  // à l'historique pour ne pas désynchroniser la pile de navigation.
  function demanderFermetureLecteur() {
    if (history.state && history.state.lecteurPDF) { history.back(); }
    else { fermerLecteurPDF(); }
  }

  function fermerLecteurPDF() {
    PDF_JETON_OUVERTURE++; // invalide tout chargement PDF.js encore en cours
    if (PDF_FETCH_CONTROLLER) { try { PDF_FETCH_CONTROLLER.abort(); } catch(e) {} PDF_FETCH_CONTROLLER=null; }
    // Stopper les observers avant de vider PDF_EN_COURS : un callback déjà
    // programmé ne doit plus tenter de lire .numPages sur null.
    if (pdfRenduObserver) { try { pdfRenduObserver.disconnect(); } catch(e) {} pdfRenduObserver = null; }
    if (pdfPagesObserver) { try { pdfPagesObserver.disconnect(); } catch(e) {} pdfPagesObserver = null; }
    document.getElementById('pdfViewerOverlay').style.display = 'none';
    fermerMenuLecteurPDF();
    // Le zoom choisi par l'utilisateur est restauré exactement comme avant
    // l'ouverture du lecteur.
    restaurerZoomGlobalApresLecteurPDF();
    const progressDock=document.getElementById('pdfViewerLoadProgressDock');
    if(progressDock){ progressDock.classList.remove('is-visible'); progressDock.setAttribute('aria-hidden','true'); }
    masquerSpherePDF();
    const canvas = document.getElementById('pdfViewerCanvas');
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (PDF_EN_COURS && PDF_EN_COURS.destroy) { try { PDF_EN_COURS.destroy(); } catch(e){} }
    PDF_EN_COURS = null;
    PDF_OCTETS_COURANTS = null;
    DOC_EN_LECTURE = null;
  }

  // La barre latérale peut déclencher une vraie navigation pendant la lecture.
  // On ferme alors le lecteur et on dépile son entrée d'historique sans laisser
  // l'overlay PDF masquer l'écran demandé.
  window.fermerLecteurPDFPourNavigation = function(){
    const overlay=document.getElementById('pdfViewerOverlay');
    if(!overlay || overlay.style.display==='none') return false;
    const entreeLecteur=!!(history.state && history.state.lecteurPDF);
    fermerLecteurPDF();
    if(entreeLecteur){
      try{ history.back(); }catch(e){}
    }
    return true;
  };

  // Le bouton Retour Android déclenche popstate après le pushState du lecteur.
  // On ferme uniquement l'overlay, sans naviguer hors de l'écran bibliothèque.
  window.addEventListener('popstate', () => {
    const overlay=document.getElementById('pdfViewerOverlay');
    if(overlay && overlay.style.display !== 'none') fermerLecteurPDF();
  });
  document.getElementById('pdfViewerFermer').addEventListener('click', demanderFermetureLecteur);
  document.getElementById('pdfViewerSignaler').addEventListener('click', () => {
    fermerMenuLecteurPDF();
    if (DOC_EN_LECTURE) ouvrirSignalement(DOC_EN_LECTURE);
  });

  // ---------- SIGNALEMENT / RÉCLAMATIONS (droits d'auteur) ----------
  // Nécessite la table "Signalements" déjà créée précédemment (voir SQL fourni
  // dans une livraison antérieure). Si elle est absente, l'envoi échoue
  // proprement avec un message clair au lieu de casser le reste du site.
  let DOC_A_SIGNALER = null;
  function ouvrirSignalement(doc) {
    DOC_A_SIGNALER = doc;
    document.getElementById('signalerMsg').textContent = '';
    document.getElementById('signalerForm').reset();
    document.getElementById('signalerOverlay').style.display = 'flex';
  }
  function fermerSignalement() {
    document.getElementById('signalerOverlay').style.display = 'none';
    DOC_A_SIGNALER = null;
  }
  document.getElementById('signalerAnnuler').addEventListener('click', fermerSignalement);
  document.getElementById('signalerOverlay').addEventListener('click', (e) => {
    if (e.target.id === 'signalerOverlay') fermerSignalement();
  });
  document.getElementById('signalerForm').addEventListener('submit', async function(e){
    e.preventDefault();
    const msg = document.getElementById('signalerMsg');
    if (!DOC_A_SIGNALER) return;
    const payload = {
      document_id: DOC_A_SIGNALER.id,
      document_titre: DOC_A_SIGNALER.Titre || null,
      nom: document.getElementById('signalerNom').value.trim(),
      email: document.getElementById('signalerEmail').value.trim(),
      motif: document.getElementById('signalerMotif').value,
      details: document.getElementById('signalerDetails').value.trim() || null,
      statut: 'nouveau'
    };
    msg.textContent = 'Envoi en cours…'; msg.className = 'form-msg';
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/Signalements`, {
        method: 'POST',
        headers: { ...HEADERS, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const detail = await res.text().catch(()=> '');
        throw new Error(detail || ('HTTP ' + res.status));
      }
      msg.textContent = 'Signalement envoyé. Merci, un administrateur va l\'examiner rapidement.';
      msg.className = 'form-msg ok';
      setTimeout(fermerSignalement, 1800);
    } catch (err) {
      msg.textContent = "L’envoi du signalement a échoué. Veuillez réessayer dans quelques instants.";
      msg.className = 'form-msg err';
    }
  });

  // ---------- RECHERCHE (titre, matière, niveau, filière, catégorie, auteur) ----------
  async function lancerRecherche(q) {
    const requete = (q || '').trim();
    if (!requete) return;
    document.getElementById('breadcrumb').innerHTML = '';
    document.getElementById('docsTitle').textContent = `Résultats pour « ${requete} »`;
    document.querySelector('#screen-docs .back-btn').setAttribute('data-back', 'home');
    afficherEcran('screen-docs');
    const content = document.getElementById('docsContent');
    content.innerHTML = '<p style="color:var(--gris); font-size:0.9rem;">Recherche en cours…</p>';

    const terme = requete.replace(/[,()]/g, ' ').trim();
    const termeEnc = encodeURIComponent(terme);
    const champs = ['Titre', 'Matière', 'Niveau', 'Filiere', 'Catégorie', 'Auteur'];
    const or = champs.map(c => `${encodeURIComponent(c)}.ilike.*${termeEnc}*`).join(',');
    const url = `${SUPABASE_URL}/rest/v1/Document?select=*&or=(${or})&Publie=eq.true&order=id.desc`;

    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) { const detail = await res.text().catch(()=> ''); throw new Error(`HTTP ${res.status} — ${detail}`); }
      const data = await res.json();
      // Les résultats de recherche utilisent eux aussi la couverture / première
      // page du PDF, comme toutes les autres listes de documents du site.
      rendreListeDocuments(content, data, true);
    } catch (err) {
      content.innerHTML = `<div class="doc-empty"><div class="icon-wrap">${ICONS.warning}</div><h3>Recherche indisponible</h3><p>La recherche n’a pas pu aboutir pour le moment. Veuillez réessayer dans quelques instants.</p></div>`;
    }
  }

  document.getElementById('headerSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') lancerRecherche(e.target.value);
  });
