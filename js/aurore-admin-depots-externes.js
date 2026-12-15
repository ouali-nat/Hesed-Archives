/* Aurore — Dépôts externes : bibliothèque interne + communauté.
 * Regroupe les entrées qui pointent vers le même fichier et expose les
 * emplacements distincts. Retirer un emplacement ne supprime jamais le PDF
 * du stockage : seules les lignes Document de cet emplacement sont retirées. */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  const TAB = 'depots-externes';
  const ID_COMPTEUR = 'tabCountDepotsExternes';
  const state = { groups: new Map(), status: 'all', query: '', loading: false, active: false };
  let carte = null;
  let enCours = false;

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const normalize = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const estAdmin = () => { try { return typeof session !== 'undefined' && !!session && session.role === 'admin'; } catch (_) { return false; } };
  const docId = d => String(d?.id ?? '');
  const isPublished = d => d?.Publie === true;

  function majCompteur(n) {
    const el = document.getElementById(ID_COMPTEUR);
    if (el) el.textContent = String(n);
  }

  function locationKey(d) {
    // Le genre littéraire définit une destination pour les livres.
    // Pour Devoirs/Documents, Genre décrit le type de ressource, pas le lieu.
    const category = normalize(d?.['Catégorie']);
    const bookGenre = category === 'livres' ? normalize(d?.Genre) : '';
    return [d?.['Catégorie'], d?.Niveau, d?.Classe, d?.['Matière'], d?.Filiere, bookGenre]
      .map(v => normalize(v)).join('|');
  }
  function locationLabel(d) {
    const category = String(d?.['Catégorie'] || '').trim();
    if (normalize(category) === 'livres') {
      return ['Livres', d?.Genre || 'Genre non précisé'].filter(Boolean).join(' · ');
    }
    const parts = [category,d?.Niveau,d?.Filiere ? 'Série ' + d.Filiere : '',d?.Classe,d?.['Matière']]
      .filter(v => String(v || '').trim());
    return parts.length ? parts.join(' · ') : 'Emplacement non renseigné';
  }
  function canonicalFileKey(d) {
    const raw = String(d?.Fichier_url || '').trim();
    if (!raw) return 'document:' + docId(d);
    try {
      const u = new URL(raw);
      return u.origin.toLowerCase() + u.pathname;
    } catch (_) { return raw.split(/[?#]/)[0]; }
  }
  function estDepotAdministrateur(d, communityContestIds = new Set()) {
    // Les dépôts rattachés au circuit de concours sont des contributions
    // communautaires, même si un ancien client les a marqués par erreur
    // comme dépôts administrateur en fonction du rôle de leur auteur.
    if (communityContestIds.has(docId(d))) return false;
    return normalize(d?.Source).startsWith(normalize('Hesed — Dépôt administrateur'));
  }
  function estDocumentAurore(d, communityContestIds = new Set()) {
    const auteur = normalize(d?.Auteur);
    const source = normalize(d?.Source);
    let pathname = '';
    try { pathname = new URL(String(d?.Fichier_url || '')).pathname.toLowerCase(); } catch (_) {}
    return estDepotAdministrateur(d, communityContestIds) || auteur === 'aurore' || source === 'aurore' || source.startsWith('aurore ') ||
      pathname.includes('/aurora-assisted-final-pdfs/') || pathname.includes('/aurore/');
  }

  async function lireIdsSuspendus() {
    try {
      if (typeof lireDocumentsSuspendusAdmin !== 'function') return new Set();
      const rows = await lireDocumentsSuspendusAdmin();
      return new Set((Array.isArray(rows) ? rows : []).map(r => String(r.document_id)));
    } catch (_) { return new Set(); }
  }

  async function lireTousLesDocuments() {
    const res = await fetch(SUPABASE_URL + '/rest/v1/Document?select=*&order=id.desc', {
      headers: headersAdmin(), cache: 'no-store'
    });
    if (!res.ok) throw new Error('Lecture des documents impossible (HTTP ' + res.status + ').');
    const rows = await res.json();
    const suspendus = await lireIdsSuspendus();
    return (Array.isArray(rows) ? rows : []).filter(d => !suspendus.has(docId(d)));
  }

  async function lireDepots(colonnes) {
    const res = await fetch(SUPABASE_URL + '/rest/v1/Document?select=' + colonnes + '&Publie=eq.false&order=id.desc', {
      headers: headersAdmin(), cache: 'no-store'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rows = await res.json();
    const suspendus = await lireIdsSuspendus();
    return (Array.isArray(rows) ? rows : []).filter(d => !suspendus.has(docId(d)));
  }

  async function mettreAJourCompteur() {
    if (!estAdmin()) return;
    try {
      const groups = await chargerGroupes();
      const count = groups
        .filter(g => !g.adminDeposit && !g.aurore)
        .flatMap(g => g.docs)
        .filter(d => !isPublished(d)).length;
      majCompteur(count);
    } catch (_) {}
  }

  function outils(donnees) {
    if (typeof actualiserOutilsAdminApresChargement === 'function' && typeof ADMIN_COLLECTION_CONFIG !== 'undefined') {
      actualiserOutilsAdminApresChargement('attente', ADMIN_COLLECTION_CONFIG.attente, donnees);
    }
  }

  function buildGroups(rows, deposants, communityContestIds = new Set()) {
    const byFile = new Map();
    (rows || []).forEach(doc => {
      const key = canonicalFileKey(doc);
      if (!byFile.has(key)) byFile.set(key, { key, docs: [], locations: new Map(), deposants: [] });
      const group = byFile.get(key);
      group.docs.push(doc);
      const lk = locationKey(doc);
      if (!group.locations.has(lk)) group.locations.set(lk, { key: lk, label: locationLabel(doc), rows: [], deposants: [] });
      const location = group.locations.get(lk);
      location.rows.push(doc);
      const deposant = deposants?.get?.(Number(doc.id)) || deposants?.get?.(doc.id) || null;
      if (deposant && !group.deposants.some(x => x.user_id && x.user_id === deposant.user_id)) group.deposants.push(deposant);
      if (deposant && !location.deposants.some(x => x.user_id && x.user_id === deposant.user_id)) location.deposants.push(deposant);
    });
    const result = [...byFile.values()].map((g, i) => {
      g.docs.sort((a,b) => Number(b.id) - Number(a.id));
      g.locations = [...g.locations.values()].map(location => {
        location.rows.sort((a,b) => Number(b.id) - Number(a.id));
        location.pending = location.rows.filter(d => !isPublished(d));
        location.published = location.rows.filter(isPublished);
        location.latest = location.rows[0];
        return location;
      }).sort((a,b) => Number(b.latest?.id || 0) - Number(a.latest?.id || 0));
      g.primary = g.docs[0];
      // Un fichier groupé est communautaire dès qu'au moins une de ses
      // entrées appartient à un circuit communautaire vérifié.
      g.adminDeposit = g.docs.every(d => estDepotAdministrateur(d, communityContestIds));
      g.aurore = g.docs.every(d => estDocumentAurore(d, communityContestIds));
      g.pendingCount = g.docs.filter(d => !isPublished(d)).length;
      g.publishedCount = g.docs.filter(isPublished).length;
      g.duplicateRows = Math.max(0, g.docs.length - g.locations.length);
      g.token = 'external-group-' + i;
      return g;
    });
    return result.sort((a,b) => Number(b.primary?.id || 0) - Number(a.primary?.id || 0));
  }

  function ensureManager(list) {
    let root = document.getElementById('externalDepositManager');
    if (root) { root.hidden = false; return root; }
    root = document.createElement('section');
    root.id = 'externalDepositManager';
    root.className = 'external-deposit-manager';
    root.innerHTML = `
      <div class="dx-manager-head"><div><span class="dx-kicker">Administration · Contrôle des contributions</span><h3>Dépôts des utilisateurs</h3><p>Les documents soumis par la communauté restent ici jusqu’à leur validation. La gestion des emplacements intervient ensuite dans « Publiés ».</p></div><div class="dx-manager-head-actions"><span class="dx-manager-state" id="dxRefreshState">Synchronisé</span></div></div>
      <div class="dx-manager-toolbar"><label class="dx-search"><span aria-hidden="true">⌕</span><input id="dxSearch" type="search" placeholder="Rechercher un titre, déposant, niveau ou matière…" autocomplete="off"></label><select id="dxStatusFilter" aria-label="Filtrer les dépôts"><option value="all">Tous les dépôts</option><option value="multi">Plusieurs emplacements</option></select></div>
      <div class="dx-manager-stats"><div><strong id="dxStatFiles">0</strong><span>Fichiers</span></div><div><strong id="dxStatCommunity">0</strong><span>Dépôts utilisateurs</span></div><div><strong id="dxStatLocations">0</strong><span>Emplacements à valider</span></div><div><strong id="dxStatPending">0</strong><span>Entrées à valider</span></div></div>`;
    list.insertAdjacentElement('beforebegin', root);
    root.querySelector('#dxSearch').addEventListener('input', e => { state.query = normalize(e.target.value); render(); });
    root.querySelector('#dxStatusFilter').addEventListener('change', e => { state.status = e.target.value; render(); });
    return root;
  }

  function injectStyles() {
    if (document.getElementById('externalDepositManagerStyles')) return;
    const style = document.createElement('style');
    style.id = 'externalDepositManagerStyles';
    style.textContent = `
      #externalDepositManager{margin:0 0 16px;color:var(--encre,#24212f)}
      #externalDepositManager .dx-manager-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:4px 0 15px}
      #externalDepositManager .dx-kicker{font-size:.66rem;letter-spacing:.09em;text-transform:uppercase;font-weight:850;color:var(--gris,#707080)}
      #externalDepositManager h3{font-size:1.05rem;margin:4px 0 5px}
      #externalDepositManager .dx-manager-head p{font-size:.78rem;line-height:1.5;color:var(--gris,#707080);margin:0;max-width:650px}
    #externalDepositManager .dx-manager-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
    #externalDepositManager .dx-manager-head-actions .admin-btn{font-size:.7rem;white-space:nowrap}
      #externalDepositManager .dx-manager-state{font-size:.67rem;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:999px;padding:6px 9px;white-space:nowrap;color:var(--gris,#707080)}
      #externalDepositManager .dx-manager-toolbar{display:flex;gap:9px;align-items:center;margin:12px 0;flex-wrap:wrap}
      #externalDepositManager .dx-search{display:flex;align-items:center;gap:8px;flex:1 1 250px;min-width:0;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:12px;background:var(--card-bg,#fff);padding:0 11px;min-height:42px}
      #externalDepositManager .dx-search span{font-size:1.15rem;color:var(--gris,#707080)}
      #externalDepositManager .dx-search input{border:0!important;outline:0!important;background:transparent!important;box-shadow:none!important;width:100%;min-width:0;color:inherit;font:inherit;font-size:.8rem}
      #externalDepositManager #dxStatusFilter{min-height:42px;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:12px;background:var(--card-bg,#fff);color:inherit;padding:0 10px;font-size:.76rem;max-width:100%}
      #externalDepositManager .dx-manager-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin:12px 0 18px}
      #externalDepositManager .dx-manager-stats>div{border:1px solid var(--bordure,rgba(100,100,120,.16));border-radius:13px;background:var(--card-bg,rgba(255,255,255,.55));padding:10px 8px;min-width:0}
      #externalDepositManager .dx-manager-stats strong{display:block;font-size:1.1rem;font-variant-numeric:tabular-nums}
      #externalDepositManager .dx-manager-stats span{display:block;font-size:.62rem;color:var(--gris,#707080);line-height:1.3;margin-top:3px}
      #externalDepositList .dx-section{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:16px;margin:18px 0 22px;min-width:0}
      #externalDepositList .dx-section-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid var(--bordure,rgba(100,100,120,.16));padding:0 2px 9px;margin-bottom:0}
      #externalDepositList .dx-empty-section{grid-column:1/-1}
      #externalDepositList .dx-section-head h4{margin:0;font-size:.9rem}
      #externalDepositList .dx-section-head span{font-size:.68rem;color:var(--gris,#707080)}
      #externalDepositList .dx-group-card{position:relative;overflow:hidden!important;padding:0!important;min-width:0}
      #externalDepositList .dx-group-card>.info{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:10px!important;min-width:0}
      #externalDepositList .dx-group-card>.info>.icon-wrap{width:100%!important;height:auto!important;aspect-ratio:1/1!important;min-height:0!important;margin:0!important;border:1px solid var(--bordure)!important;border-radius:16px!important;overflow:hidden!important;display:flex!important;align-items:center!important;justify-content:center!important;background:linear-gradient(145deg,#F1EDF7,#E6E0EF)!important}
      #externalDepositList .dx-group-card>.info>.icon-wrap img.doc-cover-img{width:100%!important;height:100%!important;object-fit:contain!important;display:block!important}
      #externalDepositList .dx-group-card .doc-main-info{min-width:0!important;margin:0!important;padding:12px 13px 13px!important;border:1px solid var(--bordure)!important;border-radius:15px!important;background:linear-gradient(180deg,var(--papier),color-mix(in srgb,var(--papier) 92%,var(--violet) 8%))!important;box-shadow:0 2px 9px rgba(35,25,55,.09)!important}
      #externalDepositList .dx-group-card .dx-menu-toggle{position:absolute;z-index:8;right:9px;top:9px;width:36px;height:36px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.35);border-radius:50%;background:rgba(17,14,28,.62);color:#fff;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);backdrop-filter:blur(4px)}
      #externalDepositList .dx-group-card .dx-menu-toggle svg{width:18px;height:18px}
      #externalDepositList .dx-group-card .dx-menu-toggle:hover{background:rgba(17,14,28,.82)}
      #externalDepositList .dx-group-card .dx-document-owner{margin-top:5px;font-size:.68rem;line-height:1.4;color:var(--gris,#707080)}
      #externalDepositList .dx-group-card .dx-state-line{display:flex;gap:6px;flex-wrap:wrap;margin:9px 0 0}
      #externalDepositList .dx-group-card .dx-state-pill{border:1px solid var(--bordure,rgba(100,100,120,.18));border-radius:999px;padding:4px 8px;font-size:.62rem;color:var(--gris,#707080);background:var(--fond,rgba(100,100,120,.04))}
      #externalDepositList .dx-group-card .dx-origin{display:inline-flex;align-items:center;border-radius:999px;border:1px solid var(--bordure,rgba(100,100,120,.2));padding:4px 8px;font-size:.59rem;font-weight:850;letter-spacing:.04em;margin:0 0 7px}
      #externalDepositList .dx-group-card .dx-origin.aurore{color:#6d28d9;background:rgba(109,40,217,.07)}
      #externalDepositList .dx-group-card .dx-origin.community{color:#0e7490;background:rgba(14,116,144,.07)}
      .dx-actions-backdrop{position:fixed;inset:0;z-index:10090;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(9,12,22,.62);backdrop-filter:blur(5px)}
      .dx-actions-modal{width:min(440px,100%);max-height:min(82vh,680px);overflow:auto;padding:18px;box-sizing:border-box;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:20px;background:var(--card-bg,#fff);color:var(--encre,#24212f);box-shadow:0 26px 80px rgba(0,0,0,.3)}
      .dx-actions-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-bottom:13px;border-bottom:1px solid var(--bordure,rgba(100,100,120,.16))}
      .dx-actions-head h3{margin:0;font-size:1rem;line-height:1.35}
      .dx-actions-head p{margin:5px 0 0;color:var(--gris,#707080);font-size:.7rem;line-height:1.4}
      .dx-actions-close{flex:0 0 36px;width:36px;height:36px;border:1px solid var(--bordure);border-radius:11px;background:transparent;color:inherit;font-size:1.2rem;cursor:pointer}
      .dx-actions-list{display:grid;gap:7px;margin-top:14px}
      .dx-actions-list button{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:10px 12px;border:1px solid var(--bordure);border-radius:13px;background:var(--papier,#fff);color:var(--encre);text-align:left;font:inherit;cursor:pointer;transition:background .15s,border-color .15s}
      .dx-actions-list button:hover{border-color:var(--violet,#8B5CF6);background:color-mix(in srgb,var(--violet,#8B5CF6) 8%,var(--papier))}
      .dx-actions-list .dx-action-icon{display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;border-radius:10px;background:color-mix(in srgb,var(--violet,#8B5CF6) 12%,transparent);color:var(--violet,#8B5CF6);font-size:1rem}
      .dx-actions-list strong{display:block;font-size:.78rem;font-weight:800}
      .dx-actions-list small{display:block;margin-top:3px;color:var(--gris,#707080);font-size:.65rem;line-height:1.35}
      [data-theme="dark"] .dx-actions-modal{background:#171622;color:#f4f2fb;border-color:#3b384b}
      [data-theme="dark"] .dx-actions-list button{background:#201e2c;border-color:#3b384b;color:#f4f2fb}
      [data-theme="dark"] .dx-actions-list button:hover{background:#292538}
      [data-theme="light"] #externalDepositList .dx-group-card .doc-main-info{background:linear-gradient(180deg,#fff,#FAF7FE)!important}
      @media(max-width:560px){#externalDepositList .dx-section{grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}#externalDepositList .dx-group-card>.info{gap:8px!important}#externalDepositList .dx-group-card .doc-main-info{padding:10px!important}.dx-actions-backdrop{align-items:flex-end;padding:10px}.dx-actions-modal{width:100%;max-height:78vh;padding:14px;border-radius:18px 18px 14px 14px}}
      #externalDepositList .dx-origin{display:inline-flex;align-items:center;border-radius:999px;border:1px solid var(--bordure,rgba(100,100,120,.2));padding:4px 8px;font-size:.62rem;font-weight:800;letter-spacing:.04em;margin:0 0 7px}
      #externalDepositList .dx-origin.aurore{color:#6d28d9;background:rgba(109,40,217,.07)}
      #externalDepositList .dx-origin.community{color:#0e7490;background:rgba(14,116,144,.07)}
      #externalDepositList .dx-state-line{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 10px}
      #externalDepositList .dx-state-pill{border:1px solid var(--bordure,rgba(100,100,120,.18));border-radius:999px;padding:4px 8px;font-size:.64rem;color:var(--gris,#707080)}
      #externalDepositList .dx-main-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:9px}
      #externalDepositList .dx-main-actions .admin-btn{font-size:.73rem}
      #externalDepositList .dx-empty-section{font-size:.77rem;color:var(--gris,#707080);padding:13px;border:1px dashed var(--bordure,rgba(100,100,120,.23));border-radius:12px}
      .dx-modal-backdrop{position:fixed;inset:0;background:rgba(9,12,22,.58);backdrop-filter:blur(3px);z-index:10080;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}
      .dx-modal{width:min(760px,100%);max-height:min(90vh,900px);overflow:auto;background:var(--card-bg,#fff);color:var(--encre,#24212f);border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:22px;box-shadow:0 25px 80px rgba(0,0,0,.28);padding:20px;box-sizing:border-box}
      .dx-modal-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:1px solid var(--bordure,rgba(100,100,120,.18));padding-bottom:11px;margin-bottom:12px}
      .dx-modal-head h3{font-size:1rem;margin:0 0 4px}.dx-modal-head p{font-size:.72rem;color:var(--gris,#707080);margin:0}
      .dx-modal-close{width:34px;height:34px;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:10px;background:transparent;color:inherit;font-size:1.1rem;cursor:pointer}

      #adminListPublies .published-card .dx-published-menu{display:none;position:absolute;z-index:40;right:10px;top:48px;min-width:220px;max-width:min(280px,calc(100vw - 48px));padding:6px;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:13px;background:var(--card-bg,#fff);box-shadow:0 14px 35px rgba(20,20,35,.18);grid-template-columns:1fr;gap:3px}
      #adminListPublies .published-card .dx-published-menu.is-open{display:grid}
      #adminListPublies .published-card .dx-published-menu button{width:100%;text-align:left;justify-content:flex-start;font-size:.72rem;padding:9px 10px}
      #adminListPublies .published-card .admin-document-more{position:absolute;z-index:41;right:10px;top:9px}
      #adminListPublies .published-card .admin-card-body{padding-right:42px}
      .dx-placement-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0}
      .dx-placement-form label{display:grid;gap:5px;font-size:.68rem;color:var(--gris,#707080);min-width:0}
      .dx-placement-form select{width:100%;min-width:0;min-height:38px;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:10px;background:var(--card-bg,#fff);color:inherit;padding:0 9px;box-sizing:border-box}
      .dx-placement-form [data-dx-placement-cascade]{display:grid;gap:6px}
      .dx-placement-form [data-dx-placement-cascade] select{width:100%}
      .dx-placement-form [hidden]{display:none!important}
      .dx-location-edit{grid-template-columns:1fr}
      @media(max-width:560px){.dx-placement-form{grid-template-columns:1fr}}
      .dx-location-row{border:1px solid var(--bordure,rgba(100,100,120,.17));border-radius:13px;padding:11px;margin:9px 0}
      .dx-location-title{font-size:.78rem;font-weight:800;line-height:1.4}.dx-location-meta{font-size:.67rem;color:var(--gris,#707080);margin-top:4px;line-height:1.45}
      .dx-location-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}.dx-location-actions .admin-btn{font-size:.68rem;padding:7px 9px}
      .dx-add-location{margin-top:14px;padding:13px;border:1px dashed var(--bordure,rgba(100,100,120,.3));border-radius:13px}
      .dx-add-location>strong{display:block;font-size:.76rem}.dx-add-location p,.dx-add-location small{display:block;margin:5px 0 9px;color:var(--gris,#707080);font-size:.66rem;line-height:1.45}
      .dx-add-location-controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.dx-add-location-controls select{flex:1;min-width:180px;min-height:38px;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:10px;background:var(--card-bg,#fff);color:inherit;padding:0 9px}
      .dx-status-tag{display:inline-block;font-size:.61rem;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:999px;padding:3px 7px;margin-top:6px;color:var(--gris,#707080)}
      .dx-location-edit{margin-top:10px;padding:10px;border:1px solid var(--bordure,rgba(100,100,120,.18));border-radius:11px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.dx-location-edit[hidden]{display:none}.dx-location-edit label,.dx-create-location label{display:grid;gap:4px;font-size:.66rem;color:var(--gris,#707080)}.dx-location-edit input,.dx-create-location input{width:100%;min-width:0;box-sizing:border-box;min-height:38px;padding:8px 9px;border:1px solid var(--bordure,rgba(100,100,120,.22));border-radius:9px;background:var(--card-bg,#fff);color:inherit;font:inherit;font-size:.75rem}.dx-location-edit .dx-edit-actions{grid-column:1/-1;display:flex;gap:7px;flex-wrap:wrap}.dx-create-location{margin-top:16px;padding:16px;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:17px;background:linear-gradient(180deg,var(--papier,#fff),color-mix(in srgb,var(--papier,#fff) 94%,var(--violet,#7654d6) 6%))}.dx-create-location>strong{display:block;font-size:.9rem;font-weight:850}.dx-create-location>p{margin:5px 0 14px;color:var(--gris,#707080);font-size:.7rem;line-height:1.5}.dx-create-location .dx-placement-form{margin:0;padding:13px;border:1px solid var(--bordure,rgba(100,100,120,.15));border-radius:13px;background:var(--card-bg,#fff)}.dx-create-location .dx-placement-form label{font-size:.72rem;font-weight:750;color:var(--encre,#24212f)}.dx-create-location .dx-placement-form select{min-height:42px;border-radius:11px;padding:0 11px;font-size:.76rem}.dx-create-stage-actions{display:flex;justify-content:flex-end;margin-top:10px}.dx-create-stage-actions button{font-size:.72rem}.dx-staged-targets{display:grid;gap:7px;margin-top:12px}.dx-staged-target{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--bordure,rgba(100,100,120,.17));border-radius:12px;background:var(--card-bg,#fff)}.dx-staged-target>div{min-width:0}.dx-staged-target strong{display:block;font-size:.73rem;line-height:1.4;overflow-wrap:anywhere}.dx-staged-target small{display:block;margin-top:3px;font-size:.64rem;color:var(--gris,#707080)}.dx-staged-target button{flex:0 0 30px;width:30px;height:30px;border:1px solid var(--bordure);border-radius:9px;background:transparent;color:inherit;font-size:1rem;cursor:pointer}.dx-staged-empty{margin:0;padding:12px;border:1px dashed var(--bordure);border-radius:12px;color:var(--gris);font-size:.68rem;text-align:center}.dx-create-location .dx-create-actions{margin-top:13px;padding-top:12px;border-top:1px solid var(--bordure,rgba(100,100,120,.15));display:flex;justify-content:flex-end}.dx-create-location .dx-create-actions button{font-size:.75rem;min-height:40px}.dx-create-location .dx-create-actions button:disabled{opacity:.45;cursor:not-allowed}[data-theme="dark"] .dx-create-location{background:#171622;border-color:#3b384b}[data-theme="dark"] .dx-create-location .dx-placement-form,[data-theme="dark"] .dx-staged-target{background:#201e2c;border-color:#3b384b}[data-theme="dark"] .dx-create-location .dx-placement-form label{color:#f4f2fb}@media(max-width:560px){.dx-create-location-grid,.dx-location-edit{grid-template-columns:1fr}.dx-modal{padding:14px;border-radius:17px}.dx-create-location{padding:12px}.dx-create-stage-actions button,.dx-create-location .dx-create-actions button{width:100%}.dx-create-stage-actions{display:block}}
      [data-theme="dark"] .dx-modal,[data-theme="dark"] #externalDepositManager .dx-manager-stats>div{background:#171622;color:#f4f2fb;border-color:#3b384b}
      [data-theme="dark"] #externalDepositList .dx-group-card .dx-menu{background:#171622;color:#f4f2fb;border-color:#3b384b}
      @media(max-width:560px){#externalDepositManager .dx-manager-stats{grid-template-columns:repeat(3,minmax(0,1fr))}#externalDepositManager .dx-manager-head{align-items:flex-start}#externalDepositManager .dx-manager-state{display:none}.dx-modal{padding:12px;border-radius:16px}}
      .dx-add-location{margin-top:14px;padding:13px;border:1px solid var(--bordure,rgba(100,100,120,.2));border-radius:14px;background:var(--papier,rgba(120,110,150,.035))}
      .dx-add-location-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .dx-add-location-head strong{font-size:.8rem}
      .dx-add-location-head .admin-btn{font-size:.72rem}
      .dx-add-location-panel{padding-top:10px}
      .dx-add-location-panel[hidden]{display:none!important}
      .dx-add-location-panel p{margin:0 0 9px;color:var(--gris,#707080);font-size:.7rem;line-height:1.45}
      .dx-add-location-panel .dx-add-location-controls{display:flex;gap:8px;align-items:center}
      .dx-add-location-panel select{flex:1;min-width:0;min-height:40px;padding:0 10px;border:1px solid var(--bordure);border-radius:10px;background:var(--card-bg,#fff);color:inherit;font:inherit;font-size:.75rem}
      .dx-add-location-panel small{display:block;margin-top:8px;color:var(--gris,#707080);font-size:.67rem}
      @media(max-width:560px){.dx-add-location-panel .dx-add-location-controls{align-items:stretch;flex-direction:column}.dx-add-location-panel .dx-add-location-controls .admin-btn{width:100%}}
    `;
    document.head.appendChild(style);
  }

  function getDeposant(group) {
    if (group.deposants.length) return group.deposants[0];
    return null;
  }
  function searchText(group) {
    const values = [group.primary?.Titre, group.primary?.Auteur, group.primary?.Source];
    group.docs.forEach(d => values.push(d.Titre,d.Niveau,d.Classe,d['Catégorie'],d['Matière'],d.Genre,d.Auteur,d.Source));
    group.deposants.forEach(d => values.push(d.nom,d.email));
    group.locations.forEach(l => values.push(l.label));
    return normalize(values.filter(Boolean).join(' '));
  }
  function groupMatches(group) {
    if (state.status === 'pending' && group.pendingCount < 1) return false;
    if (state.status === 'published' && group.publishedCount < 1) return false;
    if (state.status === 'multi' && group.locations.length < 2) return false;
    return !state.query || searchText(group).includes(state.query);
  }

  function creerCarte(group) {
    const doc = group.primary || {};
    const deposant = getDeposant(group);
    const infoDeposant = group.adminDeposit ? 'Dépôt administrateur · intégré aux Documents Hesed' : group.aurore ? 'Origine : production Hesed' :
      group.deposants.length > 1 ? group.deposants.length + ' comptes déposants associés' :
      (typeof ligneCompteDeposant === 'function' ? ligneCompteDeposant(deposant) : 'Compte du déposant : information non disponible');
    const taille = typeof tailleBadgeMarkup === 'function' ? tailleBadgeMarkup(doc.Fichier_url, doc.id, doc.Publie === true) : '';
    const statut = group.pendingCount + ' dépôt(s) à valider';
    const card = document.createElement('article');
    card.className = 'doc-row dx-group-card dx-document-book-card';
    card.dataset.externalGroup = group.token;
    card.dataset.adminId = docId(doc);
    card.dataset.adminTitle = String(doc.Titre || '');
    card.dataset.adminLevel = String(doc.Niveau || '');
    card.dataset.adminClass = String(doc.Classe || '');
    card.dataset.adminSubject = String(doc['Matière'] || doc.Genre || '');
    card.dataset.adminCategory = String(doc['Catégorie'] || '');
    card.dataset.adminAuthor = String(doc.Auteur || '');
    card.dataset.adminSearch = searchText(group);
    card.dataset.adminSortValue = String(doc.id || '0');
    card._auroreDocument = doc;
    const icon = typeof iconePourCategorie === 'function' ? iconePourCategorie(doc) : '';
    card.innerHTML = `
      <div class="info">
        <div class="icon-wrap">${icon}</div>
        <div class="doc-main-info">
          <span class="dx-origin ${group.aurore ? 'aurore' : 'community'}">${group.adminDeposit ? 'DÉPÔT ADMINISTRATEUR' : group.aurore ? 'DOCUMENT HESED' : 'DOCUMENT DE LA COMMUNAUTÉ'}</span>
          <div class="titre" title="${esc(doc.Titre || 'Document sans titre')}">${esc(doc.Titre || 'Document sans titre')}</div>
          <div class="meta">${esc(doc.Niveau || 'Niveau non précisé')}${doc.Classe ? ' · ' + esc(doc.Classe) : ''} · ${esc(doc['Catégorie'] || 'Non classé')} · ${esc(doc['Matière'] || 'Matière non précisée')}${doc.Genre ? ' · Type : ' + esc(doc.Genre) : ''}</div>
          <div class="dx-document-owner">${group.aurore ? 'Production Hesed' : 'Déposé par ' + esc(doc.Auteur || deposant?.nom || 'Anonyme')} · ${esc(infoDeposant)}</div>
          <div class="dx-state-line"><span class="dx-state-pill">${group.locations.filter(loc=>loc.pending.length>0).length} emplacement(s) à valider</span><span class="dx-state-pill">${group.docs.length} entrée(s) catalogue</span><span class="dx-state-pill">${esc(statut)}</span>${group.duplicateRows ? '<span class="dx-state-pill">'+group.duplicateRows+' répétition(s) de ligne</span>' : ''}</div>
          ${taille}
        </div>
      </div>
      <button type="button" class="dx-menu-toggle" data-dx-menu-toggle aria-label="Ouvrir les actions du document" aria-haspopup="dialog" aria-expanded="false"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"></circle><circle cx="12" cy="12" r="1.8"></circle><circle cx="12" cy="19" r="1.8"></circle></svg></button>`;
    card.querySelector('[data-dx-menu-toggle]')?.addEventListener('click', e => {
      ouvrirActionsDocument(group.token);
      e.currentTarget.setAttribute('aria-expanded','true');
    });
    return card;
  }

  function render() {
    const list = document.getElementById('externalDepositList');
    if (!list) return;
    const root = ensureManager(list);
    const groups = [...state.groups.values()].filter(g=>g.pendingCount>0&&!g.adminDeposit&&!g.aurore);
    const visible = groups.filter(groupMatches);
    const adminDeposits = visible.filter(g => g.adminDeposit);
    const aurore = visible.filter(g => g.aurore && !g.adminDeposit);
    const community = visible.filter(g => !g.aurore);
    const totalPending = groups.reduce((n,g)=>n+g.pendingCount,0);
    const totalLocations = groups.reduce((n,g)=>n+g.locations.filter(loc=>loc.pending.length>0).length,0);
    root.querySelector('#dxStatFiles').textContent = String(groups.length);
    root.querySelector('#dxStatCommunity').textContent = String(groups.length);
    root.querySelector('#dxStatLocations').textContent = String(totalLocations);
    root.querySelector('#dxStatPending').textContent = String(totalPending);
    list.innerHTML = '';
    const section = (title, items, type) => {
      const wrap = document.createElement('section');
      wrap.className = 'dx-section';
      const cards = items.map(creerCarte);
      wrap.innerHTML = `<div class="dx-section-head"><h4>${title}</h4><span>${items.length} fichier(s) · ${items.reduce((n,g)=>n+g.locations.filter(loc=>loc.pending.length>0).length,0)} dépôt(s)</span></div>`;
      if (!cards.length) {
        const empty = document.createElement('div'); empty.className='dx-empty-section';
        empty.textContent = state.query || state.status !== 'all' ? 'Aucun document ne correspond à ces critères.' : 'Aucun document dans ce groupe.';
        wrap.appendChild(empty);
      } else cards.forEach(card => {
        wrap.appendChild(card);
        const doc = card._auroreDocument;
        if (doc?.Fichier_url && typeof window.auroreAppliquerCouverturePremierePage === 'function') {
          queueMicrotask(() => { if (card.isConnected) window.auroreAppliquerCouverturePremierePage(card, doc); });
        }
      });
      list.appendChild(wrap);
    };
    section('Dépôts des utilisateurs à valider', visible, 'community');
    const badge = root.querySelector('#dxRefreshState');
    if (badge) badge.textContent = 'Synchronisé · ' + new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  }

  function obtenirModalActions() {
    let host = document.getElementById('dxDocumentActionsModal');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'dxDocumentActionsModal';
    host.hidden = true;
    host.innerHTML = '<div class="dx-actions-backdrop" data-dx-actions-close><section class="dx-actions-modal" role="dialog" aria-modal="true" aria-labelledby="dxActionsTitle"><header class="dx-actions-head"><div><h3 id="dxActionsTitle">Actions du document</h3><p id="dxActionsSubtitle"></p></div><button type="button" class="dx-actions-close" data-dx-actions-close aria-label="Fermer">×</button></header><div class="dx-actions-list" id="dxActionsList"></div></section></div>';
    document.body.appendChild(host);
    host.addEventListener('click', e => {
      if (e.target.matches('[data-dx-actions-close]')) { fermerActionsModal(); return; }
      const action = e.target.closest('[data-dx-action]');
      if (!action || !host.contains(action)) return;
      const group = state.groups.get(host.dataset.groupToken);
      if (!group) { fermerActionsModal(); return; }
      const kind = action.dataset.dxAction;
      fermerActionsModal();
      if (kind === 'open') ouvrirPdf(group.primary);
      if (kind === 'locations') ouvrirEmplacements(group.token);
      if (kind === 'copy') copierLien(group.primary?.Fichier_url);
      if (kind === 'refresh') charger();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !host.hidden) fermerActionsModal(); });
    return host;
  }

  function ouvrirActionsDocument(token) {
    const group = state.groups.get(token);
    if (!group) return;
    const host = obtenirModalActions();
    host.dataset.groupToken = token;
    host.querySelector('#dxActionsTitle').textContent = group.primary?.Titre || 'Actions du document';
    host.querySelector('#dxActionsSubtitle').textContent = (group.adminDeposit ? 'Dépôt administrateur' : group.aurore ? 'Document Hesed' : 'Document de la communauté') + ' · ' + group.locations.length + ' emplacement(s)';
    host.querySelector('#dxActionsList').innerHTML = `
      <button type="button" data-dx-action="open"><span class="dx-action-icon" aria-hidden="true">↗</span><span><strong>Lire le document</strong><small>Ouvrir le PDF dans le lecteur Hesed.</small></span></button>
      <button type="button" data-dx-action="locations"><span class="dx-action-icon" aria-hidden="true">▤</span><span><strong>Examiner les dépôts et emplacements</strong><small>Consulter, valider ou retirer une destination.</small></span></button>
      <button type="button" data-dx-action="copy"><span class="dx-action-icon" aria-hidden="true">⧉</span><span><strong>Copier le lien du PDF</strong><small>Copier l'adresse du fichier stocké.</small></span></button>
      <button type="button" data-dx-action="refresh"><span class="dx-action-icon" aria-hidden="true">↻</span><span><strong>Actualiser</strong><small>Recharger les informations du catalogue.</small></span></button>`;
    host.hidden = false;
    host.querySelector('.dx-actions-close')?.focus();
  }

  function fermerActionsModal() {
    const host = document.getElementById('dxDocumentActionsModal');
    if (host) host.hidden = true;
    document.querySelectorAll('#externalDepositList .dx-menu-toggle[aria-expanded="true"]').forEach(button => button.setAttribute('aria-expanded','false'));
  }

  function obtenirModal() {
    let host = document.getElementById('dxLocationModal');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'dxLocationModal';
    host.hidden = true;
    host.innerHTML = '<div class="dx-modal-backdrop" data-dx-close><section class="dx-modal" role="dialog" aria-modal="true" aria-labelledby="dxModalTitle"><div class="dx-modal-head"><div><h3 id="dxModalTitle">Emplacements du document</h3><p id="dxModalSubtitle"></p></div><button type="button" class="dx-modal-close" data-dx-close aria-label="Fermer">×</button></div><div id="dxModalLocations"></div></section></div>';
    document.body.appendChild(host);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !host.hidden) fermerModal(); });
    host.addEventListener('click', e => {
      if (e.target.matches('[data-dx-close]')) { fermerModal(); return; }
      const removeStaged=e.target.closest('[data-dx-staged-remove]');
      if(removeStaged&&host.contains(removeStaged)){
        const container=removeStaged.closest('.dx-create-location');
        try{container?._dxTargets?.delete(decodeURIComponent(removeStaged.dataset.dxStagedRemove||''));}catch(_){}
        rendreCiblesEnAttente(container);
        return;
      }
      const action = e.target.closest('[data-dx-location-action]');
      if (!action || !host.contains(action)) return;
      const token = action.dataset.groupToken, location = action.dataset.locationKey;
      const kind = action.dataset.dxLocationAction;
      if (kind === 'remove') {
        e.preventDefault(); e.stopPropagation();
        if (action.dataset.busy === '1') return;
        action.dataset.busy = '1';
        action.disabled = true;
        action.textContent = 'Retrait en cours…';
        Promise.resolve(retirerEmplacement(token, location, action, action.dataset.mode || 'published')).catch(error => {
          console.error('[Dépôts externes] Retrait:', error);
          alert('Impossible de retirer cet emplacement : ' + String(error?.message || error));
          action.disabled = false; action.dataset.busy = '0'; action.textContent = 'Retirer cet emplacement';
        });
        return;
      }
      if (kind === 'publish') publierEmplacement(token, location);
      if (kind === 'toggle-add') {
        const panel=host.querySelector('#dxAddLocationPanel');
        if(panel) panel.hidden=!panel.hidden;
      }
      if (kind === 'add') {
        const form=host.querySelector('[data-dx-add-form] [data-dx-placement-form]');
        ajouterEmplacement(token, form);
      }
      if (kind === 'edit') {
        const form = host.querySelector('[data-dx-edit-form][data-location-key="'+CSS.escape(action.dataset.locationKey||'')+'"]');
        if (form) form.hidden = !form.hidden;
      }
      if (kind === 'save-edit') {
        const form = host.querySelector('[data-dx-edit-form][data-location-key="'+CSS.escape(location||'')+'"]');
        if (form) modifierEmplacement(token, location, form, action.dataset.mode || 'published');
      }
      if (kind === 'cancel-edit') {
        const form = action.closest('[data-dx-edit-form]'); if (form) form.hidden = true;
      }
      if (kind === 'view') voirEmplacement(action.dataset.documentId);
      if (kind === 'download') basculerTelechargement(token, location, action.dataset.mode || 'published');
    });
    return host;
  }


  function enfantsNoeudPlacement(noeud) {
    if (!noeud) return null;
    if (Array.isArray(noeud.sousNiveaux)) return noeud.sousNiveaux;
    if (Array.isArray(noeud.troncCommuns)) return [...noeud.troncCommuns, ...(Array.isArray(noeud.series) ? noeud.series : [])];
    if (Array.isArray(noeud.series)) return noeud.series;
    if (Array.isArray(noeud.classes)) return noeud.classes;
    if (Array.isArray(noeud.enfants)) return noeud.enfants;
    return null;
  }
  function trouverCheminPlacement(nodes, niveau, filiere, prefix=[]) {
    for (const node of (Array.isArray(nodes) ? nodes : [])) {
      const path=[...prefix,node], children=enfantsNoeudPlacement(node);
      if (children) {
        const found=trouverCheminPlacement(children,niveau,filiere,path);
        if(found)return found;
      } else {
        const levels=Array.isArray(node.dbNiveaux)?node.dbNiveaux:[node.nom];
        const levelMatch=levels.some(v=>normalize(v)===normalize(niveau)) || normalize(node.nom)===normalize(niveau);
        const series=path.filter(x=>x.type==='serie');
        const seriesMatch=!filiere || !series.length || series.some(x=>normalize(x.serie)===normalize(filiere));
        if(levelMatch&&seriesMatch)return path;
      }
    }
    return [];
  }
  function placementFormMarkup(doc, locked=false) {
    const category=['Devoirs','Documents','Livres'].find(value=>normalize(value)===normalize(doc?.['Catégorie']))||'Documents';
    return '<div class="dx-placement-form" data-dx-placement-form'+(locked?' data-lock-category="true" data-lock-genre="true"':'')+'>'+
      '<label>Catégorie<select name="categorie"'+(locked?' disabled':'')+'><option value="Devoirs"'+(category==='Devoirs'?' selected':'')+'>Devoirs</option><option value="Documents"'+(category==='Documents'?' selected':'')+'>Documents</option><option value="Livres"'+(category==='Livres'?' selected':'')+'>Livres</option></select></label>'+
      '<div class="dx-placement-level-wrap"><label>Parcours scolaire et universitaire<div data-dx-placement-cascade></div></label></div>'+
      '<div class="dx-placement-matter-wrap"><label>Matière<select name="matiere"><option value="">Choisir une matière</option></select></label></div>'+
      '<div class="dx-placement-genre-wrap"><label data-dx-placement-genre-label>Type de document<select name="genre"></select></label></div>'+
      '<input type="hidden" name="niveau"><input type="hidden" name="filiere"></div>';
  }
  function initialiserPlacementForm(form, doc={}) {
    if(!form)return;
    const category=form.querySelector('[name="categorie"]'), cascade=form.querySelector('[data-dx-placement-cascade]');
    const levelWrap=form.querySelector('.dx-placement-level-wrap'), matterWrap=form.querySelector('.dx-placement-matter-wrap');
    const matter=form.querySelector('[name="matiere"]'), genreWrap=form.querySelector('.dx-placement-genre-wrap');
    const genre=form.querySelector('[name="genre"]'), genreLabel=form.querySelector('[data-dx-placement-genre-label]');
    const level=form.querySelector('[name="niveau"]'), filiere=form.querySelector('[name="filiere"]');
    const tree=typeof NIVEAUX!=='undefined'&&Array.isArray(NIVEAUX)?NIVEAUX:[];
    let path=category?.value==='Livres'?[]:trouverCheminPlacement(tree,doc.Niveau||'',doc.Filiere||'');
    const docTypes=['Fiches de cours','Fiches de révision','QCM','Autres documents'];
    const bookTypes=(typeof GENRES!=='undefined'&&Array.isArray(GENRES)&&GENRES.length)
      ? GENRES.map(item=>item.nom).filter(Boolean)
      : ['Romans','Biographies','Culture générale','Ouvrages scientifiques','Développement personnel','Autres'];
    const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function remplirMatieres(leaf) {
      const base=Array.isArray(leaf?.matieres)?leaf.matieres:(typeof MATIERES!=='undefined'?MATIERES:[]);
      const list=typeof matieresAvecAutres==='function'?matieresAvecAutres(base):base;
      const selected=doc['Matière']||'';
      matter.innerHTML='<option value="">Choisir</option>'+list.map(m=>'<option value="'+safe(m.nom)+'">'+safe(m.nom)+'</option>').join('');
      if(list.some(m=>m.nom===selected))matter.value=selected;
    }
    function resoudre() {
      const last=path[path.length-1]||null, leaf=last&&!enfantsNoeudPlacement(last)?last:null;
      const serie=path.find(n=>n.type==='serie');
      level.value=leaf?(leaf.dbNiveaux?.[0]||(path[0]?.id==='prescolaire'?'Préscolaire':leaf.nom)):'';
      filiere.value=serie?.serie||'';
      if(leaf)remplirMatieres(leaf);else matter.innerHTML='<option value="">Choisir un niveau d’abord</option>';
    }
    function rendreCascade() {
      cascade.replaceChildren();
      const root=document.createElement('select');
      const nomRacine=n=>n.id==='secondaire-1'?'Collège — 1er cycle':n.id==='secondaire-2'?'Lycée — 2nd cycle':n.id==='superieur'?'Université et enseignement supérieur':n.nom;
      root.innerHTML='<option value="">Choisir un espace</option>'+tree.map(n=>'<option value="'+safe(n.id)+'">'+safe(nomRacine(n))+'</option>').join('');
      root.value=path[0]?.id||'';
      root.addEventListener('change',()=>{const chosen=tree.find(n=>n.id===root.value);path=chosen?[chosen]:[];rendreCascade();resoudre();});
      cascade.appendChild(root);
      let current=path[0]||null,depth=1;
      while(current&&enfantsNoeudPlacement(current)) {
        const children=enfantsNoeudPlacement(current), selected=path[depth]||null, select=document.createElement('select');
        select.innerHTML='<option value="">Choisir</option>'+children.map(n=>'<option value="'+safe(n.id)+'">'+safe(n.nom)+'</option>').join('');
        select.value=selected?.id||'';
        select.addEventListener('change',()=>{const chosen=children.find(n=>n.id===select.value);path=path.slice(0,depth);if(chosen)path.push(chosen);rendreCascade();resoudre();});
        cascade.appendChild(select);
        if(!selected)break;
        current=selected;depth++;
      }
      resoudre();
    }
    function remplirGenre() {
      const isBook=category.value==='Livres';
      const isDocument=category.value==='Documents';
      const options=isBook?bookTypes:(isDocument?docTypes:[]);
      genreLabel.firstChild.textContent=isBook?'Genre du livre':'Type de document';
      if(doc.Genre&&!options.includes(doc.Genre))options.unshift(doc.Genre);
      genre.innerHTML='<option value="">'+(options.length?'Choisir':'Non applicable pour les devoirs')+'</option>'+options.map(v=>'<option value="'+safe(v)+'">'+safe(v)+'</option>').join('');
      genre.value=options.includes(doc.Genre)?doc.Genre:'';
      genre.disabled=form.dataset.lockGenre==='true'&&(isBook||Boolean(doc.Genre));
      genreWrap.hidden=!options.length;levelWrap.hidden=isBook;matterWrap.hidden=isBook;
      if(isBook){level.value='Livres';filiere.value='';matter.value='';}
      else rendreCascade();
    }
    category.addEventListener('change',()=>{doc={...doc,'Catégorie':category.value,Genre:''};remplirGenre();});
    remplirGenre();
  }
  function lirePlacementFields(form) {
    const value=name=>String(form.querySelector('[name="'+name+'"]')?.value||'').trim();
    const category=value('categorie'), isBook=category==='Livres', isDocument=category==='Documents';
    const fields={Niveau:isBook?'Livres':value('niveau'),Classe:null,Filiere:isBook?'':value('filiere'),
      'Matière':isBook?'':value('matiere'),'Catégorie':category,Genre:(isBook||isDocument)?value('genre'):null};
    if(!['Devoirs','Documents','Livres'].includes(category))throw new Error('Choisis une catégorie du catalogue.');
    if(isBook&&!fields.Genre)throw new Error('Choisis le genre du livre.');
    if(!isBook&&(!fields.Niveau||!fields['Matière']))throw new Error('Choisis le niveau complet et la matière.');
    return fields;
  }

  function rendreCiblesEnAttente(container) {
    const targets=container?._dxTargets||new Map();
    const list=container?.querySelector('.dx-staged-targets');
    const submit=container?.querySelector('[data-dx-location-action="create"]');
    if(!list||!submit)return;
    const entries=[...targets.entries()];
    list.innerHTML=entries.length?entries.map(([key,fields],index)=>
      '<article class="dx-staged-target"><div><strong>'+esc(index+1+'. '+locationLabel(fields))+'</strong><small>'+esc(fields['Catégorie']+(fields.Genre?' · '+fields.Genre:''))+'</small></div>'+
      '<button type="button" data-dx-staged-remove="'+esc(encodeURIComponent(key))+'" aria-label="Retirer cet emplacement">×</button></article>'
    ).join(''):'<p class="dx-staged-empty">Aucun emplacement ajouté. Construis une destination puis ajoute-la à cette liste.</p>';
    submit.disabled=!entries.length;
    submit.textContent=entries.length?'Créer '+entries.length+' emplacement'+(entries.length>1?'s':''):'Créer les emplacements';
  }

  function ajouterCibleEnAttente(groupToken,container) {
    const group=state.groups.get(groupToken);
    const form=container?.querySelector('[data-dx-placement-form]');
    if(!group||!form)return;
    try{
      const fields=lirePlacementFields(form),key=locationKey(fields);
      if(group.locations.some(loc=>loc.key===key)){alert('Ce document possède déjà cet emplacement.');return;}
      if(!container._dxTargets)container._dxTargets=new Map();
      if(container._dxTargets.has(key)){alert('Cet emplacement figure déjà dans la liste à créer.');return;}
      container._dxTargets.set(key,fields);
      rendreCiblesEnAttente(container);
    }catch(error){alert(error.message);}
  }


  function ouvrirEmplacements(token, mode='review', selectedDocId=null) {
    const group=state.groups.get(token);
    if(!group)return;
    const manage=mode==='manage';
    const source=selectedDocId?(group.docs.find(d=>docId(d)===String(selectedDocId))||group.primary):group.primary;
    if(manage)group.manageSourceId=docId(source);
    const host=obtenirModal();
    const locations=group.locations.filter(loc=>manage?loc.published.length>0:loc.pending.length>0);
    host.querySelector('#dxModalTitle').textContent=source?.Titre||'Document';
    host.querySelector('#dxModalSubtitle').textContent=manage
      ? 'Publication · gérer les destinations du catalogue. Le PDF R2 reste inchangé.'
      : 'Validation · vérifie le dépôt utilisateur avant sa mise en ligne.';
    const target=host.querySelector('#dxModalLocations');
    target.innerHTML=locations.map((loc,index)=>{
      const scopedRows=manage?loc.published:loc.pending;
      const primary=scopedRows[0]||loc.latest||loc.rows[0]||{}, ids=scopedRows.map(docId).join(',');
      const deposantLine=group.aurore?'Production Hesed':loc.deposants.length>1?loc.deposants.length+' comptes déposants associés':
        (typeof ligneCompteDeposant==='function'?ligneCompteDeposant(loc.deposants[0]||null):'Compte déposant non disponible');
      const actions=manage
        ? '<button type="button" class="admin-btn ghost" data-dx-location-action="view" data-document-id="'+esc(docId(primary))+'">Voir dans Hesed</button>'+
          '<button type="button" class="admin-btn ghost" data-dx-location-action="download" data-mode="published" data-group-token="'+esc(token)+'" data-location-key="'+esc(loc.key)+'">'+(loc.rows.every(d=>d.Telechargement_autorise===false)?'Autoriser le téléchargement':'Passer en lecture seule')+'</button>'+
          '<button type="button" class="admin-btn ghost" data-dx-location-action="edit" data-location-key="'+esc(loc.key)+'">Modifier la répartition</button>'+
          '<button type="button" class="admin-btn refuser" data-dx-location-action="remove" data-mode="published" data-group-token="'+esc(token)+'" data-location-key="'+esc(loc.key)+'">Retirer cet emplacement</button>'
        : '<button type="button" class="admin-btn primary" data-dx-location-action="publish" data-group-token="'+esc(token)+'" data-location-key="'+esc(loc.key)+'">Valider et publier</button>'+
          '<button type="button" class="admin-btn refuser" data-dx-location-action="remove" data-mode="pending" data-group-token="'+esc(token)+'" data-location-key="'+esc(loc.key)+'">Refuser le dépôt</button>';
      const editForm=manage?'<form class="dx-location-edit" data-dx-edit-form data-location-key="'+esc(loc.key)+'" hidden>'+
        placementFormMarkup(primary)+
        '<div class="dx-edit-actions"><button type="button" class="admin-btn primary" data-dx-location-action="save-edit" data-mode="published" data-group-token="'+esc(token)+'" data-location-key="'+esc(loc.key)+'">Enregistrer</button><button type="button" class="admin-btn ghost" data-dx-location-action="cancel-edit">Annuler</button></div></form>':'';
      return '<article class="dx-location-row"><div class="dx-location-title">'+(index+1)+'. '+esc(loc.label)+'</div>'+
        '<span class="dx-status-tag">'+(manage?'Publié':'À valider')+'</span>'+
        '<div class="dx-location-meta">'+loc.rows.length+' entrée(s) catalogue · ID '+esc(ids)+'<br>'+esc(deposantLine)+'</div>'+
        '<div class="dx-location-actions">'+actions+'</div>'+editForm+'</article>';
    }).join('');
    if(!locations.length)target.innerHTML='<div class="dx-empty-section">'+(manage?'Aucun emplacement publié à gérer.':'Aucun dépôt en attente de validation.')+'</div>';
    if(manage) {
      const source=group.docs.find(d=>docId(d)===String(group.manageSourceId))||group.primary||{};
      const addPanel='<section class="dx-add-location">'+
        '<div class="dx-add-location-head"><strong>Emplacements du catalogue</strong>'+
        '<button type="button" class="admin-btn primary" data-dx-location-action="toggle-add">＋ Ajouter un emplacement</button></div>'+
        '<div id="dxAddLocationPanel" class="dx-add-location-panel" hidden>'+
        '<p>Choisis une destination dans l’arborescence complète de Hesed. La catégorie du document est conservée et le PDF R2 reste inchangé.</p>'+
        '<form class="dx-add-location-form" data-dx-add-form>'+
        placementFormMarkup(source,false)+
        '<div class="dx-add-location-actions"><button type="button" class="admin-btn primary" data-dx-location-action="add" data-group-token="'+esc(token)+'">Ajouter au document</button></div>'+
        '</form></div></section>';
      target.insertAdjacentHTML('beforeend',addPanel);
      const addForm=target.querySelector('[data-dx-add-form] [data-dx-placement-form]');
      if(addForm)initialiserPlacementForm(addForm,{...source,Niveau:'',Filiere:'','Matière':''});
    }
    host.hidden=false;
  }
  function fermerModal() { const host=document.getElementById('dxLocationModal'); if(host)host.hidden=true; }
  async function rafraichirVuesApresPublication() {
    fermerModal();
    if(typeof window.auroreRechargerDocumentsPublies==='function') {
      try { await window.auroreRechargerDocumentsPublies(); } catch(error) { console.warn('[Dépôts externes] actualisation des publiés:',error); }
    }
    if(state.active) await charger();
  }

  function ouvrirPdf(doc) {
    if (!doc?.Fichier_url) { alert('Le fichier PDF de ce document est introuvable.'); return; }
    const cible = { ...doc, id:doc.id, Titre:doc.Titre || 'Document', Fichier_url:doc.Fichier_url, Telechargement_autorise:doc.Telechargement_autorise !== false };
    if (typeof window.ouvrirLecteurPDF === 'function') window.ouvrirLecteurPDF(cible);
    else window.open(doc.Fichier_url,'_blank','noopener,noreferrer');
  }
  function voirEmplacement(id) {
    const groupDoc = [...state.groups.values()].flatMap(g=>g.docs).find(d=>docId(d)===String(id));
    if (!groupDoc) return;
    if (!isPublished(groupDoc)) { alert('Cet emplacement est encore en attente de validation.'); return; }
    if (typeof window.voirEmplacementPublicDocument === 'function') window.voirEmplacementPublicDocument(groupDoc);
    else if (typeof obtenirUrlDocumentPartage === 'function') window.open(obtenirUrlDocumentPartage({id:groupDoc.id}),'_blank','noopener,noreferrer');
    else window.open('./?document='+encodeURIComponent(id),'_blank','noopener,noreferrer');
  }
  async function copierLien(url) {
    if (!url) { alert('Aucun lien PDF n’est disponible.'); return; }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(url));
      else { const input=document.createElement('textarea');input.value=String(url);input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);input.select();const ok=document.execCommand('copy');input.remove();if(!ok)throw new Error('Copie indisponible'); }
      alert('Lien du PDF copié.');
    } catch (_) { alert('La copie du lien est indisponible sur ce navigateur.'); }
  }

  function getLocation(groupToken, locationKey, mode='all') {
    const group=state.groups.get(groupToken), original=group?.locations.find(x=>x.key===locationKey);
    if(!group||!original)return null;
    if(mode==='published')return {group,location:{...original,rows:original.published,pending:[],published:original.published}};
    if(mode==='pending')return {group,location:{...original,rows:original.pending,pending:original.pending,published:[]}};
    return {group,location:original};
  }
  async function ajouterEmplacement(groupToken, form) {
    const group=state.groups.get(groupToken);
    if(!group||!form){alert('Le formulaire de destination est indisponible.');return;}
    const source=group.docs.find(d=>docId(d)===String(group.manageSourceId))||group.primary||{};
    let destination;
    try{destination=lirePlacementFields(form);}catch(error){alert(error.message);return;}
    if(group.locations.some(loc=>loc.key===locationKey(destination))){alert('Ce document possède déjà cet emplacement.');return;}
    const category=normalize(destination['Catégorie']);
    const payload={
      Titre:source.Titre,Niveau:destination.Niveau,Classe:destination.Classe||null,
      Filiere:destination.Filiere||null,'Matière':destination['Matière']||null,
      'Catégorie':destination['Catégorie'],Auteur:source.Auteur||'Hesed',
      Fichier_url:source.Fichier_url,Publie:true,Source:source.Source||null,
      Droits_confirmes:source.Droits_confirmes===true,
      Telechargement_autorise:source.Telechargement_autorise!==false,
      Mis_en_avant:source.Mis_en_avant===true
    };
    if(['livres','documents'].includes(category))payload.Genre=destination.Genre||source.Genre||null;
    if(!payload.Fichier_url){alert('Le PDF source est introuvable.');return;}
    const button=document.querySelector('#dxAddLocationPanel [data-dx-location-action="add"]');
    if(button){button.disabled=true;button.textContent='Ajout en cours…';}
    try{
      // Les genres de Livres sont des emplacements du catalogue public :
      // chaque genre doit correspondre à une ligne Document, réutilisant le même PDF.
      // Ne pas envoyer ces destinations vers le RPC pédagogique générique.
      let createdId=0;
      if(category==='livres'){
        const res=await fetch(SUPABASE_URL+'/rest/v1/Document',{
          method:'POST',
          headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=representation'},
          body:JSON.stringify(payload),cache:'no-store'
        });
        const raw=await res.text();
        if(!res.ok)throw new Error(raw||('HTTP '+res.status));
        const inserted=raw?JSON.parse(raw):[];
        const created=Array.isArray(inserted)?inserted[0]:null;
        if(!created?.id||normalize(created.Genre)!==normalize(destination.Genre)){
          throw new Error('La base n’a pas confirmé le nouvel emplacement du livre.');
        }
        createdId=Number(created.id);
      }else{
        const res=await fetch(SUPABASE_URL+'/rest/v1/rpc/admin_ajouter_emplacement_document',{
          method:'POST',headers:{...headersAdmin(),'Content-Type':'application/json'},
          body:JSON.stringify({p_payload:payload}),cache:'no-store'
        });
        const raw=await res.text();
        if(!res.ok)throw new Error(raw||('HTTP '+res.status));
        createdId=Number(raw.trim().replace(/^"|"$/g,''));
        if(!Number.isFinite(createdId)||createdId<=0)throw new Error('La base n’a pas confirmé la création de la destination.');
      }
      const deposant=group.deposants.find(d=>d?.user_id);
      if(deposant?.user_id){
        try{
          const assoc=await fetch(SUPABASE_URL+'/rest/v1/Depots_deposants',{
            method:'POST',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=minimal'},
            body:JSON.stringify({document_id:createdId,user_id:deposant.user_id,nom:deposant.nom||null,email:deposant.email||null}),
            cache:'no-store'
          });
          if(!assoc.ok)console.warn('[Dépôts externes] Association du déposant non copiée:',await assoc.text().catch(()=>''));
        }catch(error){console.warn('[Dépôts externes] Association du déposant non copiée:',error);}
      }
      await rafraichirVuesApresPublication();
      alert('Emplacement ajouté. Le même fichier PDF R2 est conservé.');
    }catch(error){
      console.error('[Dépôts externes] Ajout emplacement:',error);
      alert('Impossible d’ajouter cet emplacement. '+String(error?.message||error));
      if(button?.isConnected){button.disabled=false;button.textContent='Ajouter au document';}
    }
  }

  async function creerNouvelEmplacement(groupToken, container) {
    const group=state.groups.get(groupToken);
    if(!group||!container)return;
    const targets=[...(container._dxTargets||new Map()).values()];
    if(!targets.length){alert('Ajoute au moins un emplacement à la liste.');return;}
    const source=group.docs.find(d=>docId(d)===String(group.manageSourceId)) || group.primary || {};
    if(!source.Fichier_url){alert('Le PDF source est introuvable.');return;}
    const button=container.querySelector('[data-dx-location-action="create"]');
    let createdCount=0;
    if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='Création en cours…';}
    try{
      for(const fields of targets){
        const key=locationKey(fields);
        if(group.locations.some(loc=>loc.key===key))continue;
        const payload={
          Titre:source.Titre,Niveau:fields.Niveau,Classe:fields.Classe||null,Filiere:fields.Filiere||null,
          'Matière':fields['Matière']||null,'Catégorie':fields['Catégorie'],
          Auteur:source.Auteur||'Hesed',Fichier_url:source.Fichier_url,Publie:source.Publie===true,
          Source:source.Source||null,Droits_confirmes:source.Droits_confirmes===true,
          Telechargement_autorise:source.Telechargement_autorise!==false,Mis_en_avant:source.Mis_en_avant===true
        };
        if(['livres','documents'].includes(normalize(fields['Catégorie'])))payload.Genre=fields.Genre||null;
        const res=await fetch(SUPABASE_URL+'/rest/v1/Document',{
          method:'POST',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=representation'},
          body:JSON.stringify(payload),cache:'no-store'
        });
        const raw=await res.text();
        if(!res.ok)throw new Error(raw||('HTTP '+res.status));
        const inserted=raw?JSON.parse(raw):[];
        const created=Array.isArray(inserted)?inserted[0]:null;
        if(!created?.id)throw new Error('Le serveur n’a pas confirmé la création de '+locationLabel(fields)+'.');
        createdCount++;
        const deposant=group.deposants.find(d=>d?.user_id);
        if(deposant?.user_id){
          try{
            const assoc=await fetch(SUPABASE_URL+'/rest/v1/Depots_deposants',{
              method:'POST',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=minimal'},
              body:JSON.stringify({document_id:created.id,user_id:deposant.user_id,nom:deposant.nom||null,email:deposant.email||null}),
              cache:'no-store'
            });
            if(!assoc.ok)console.warn('[Dépôts externes] Association du déposant non copiée:',await assoc.text().catch(()=>'')); 
          }catch(error){console.warn('[Dépôts externes] Association du déposant non copiée:',error);}
        }
      }
      if(!createdCount){
        if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');rendreCiblesEnAttente(container);}
        alert('Tous les emplacements sélectionnés existent déjà pour ce document.');
        return;
      }
      await rafraichirVuesApresPublication();
      alert(createdCount+' emplacement'+(createdCount>1?'s':'')+' créé'+(createdCount>1?'s':'')+'. Le même PDF R2 a été conservé ; seules les entrées du catalogue ont été ajoutées.');
    }catch(error){
      console.error('[Dépôts externes] Création des emplacements:',error);
      if(createdCount)await rafraichirVuesApresPublication();
      alert((createdCount?createdCount+' emplacement(s) créé(s), puis une erreur est survenue. ':'Création impossible. ')+String(error?.message||error));
      if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');rendreCiblesEnAttente(container);}
    }
  }

  async function modifierEmplacement(groupToken, oldKey, form, mode='published') {
    const found=getLocation(groupToken,oldKey,mode);if(!found?.location||!form)return;
    let fields;try{fields=lirePlacementFields(form.querySelector('[data-dx-placement-form]')||form);}catch(error){alert(error.message);return;}
    if(found.group.locations.some(loc=>loc.key!==oldKey&&loc.key===locationKey(fields))){alert('Un autre emplacement de ce document possède déjà ces valeurs.');return;}
    const ids=found.location.rows.map(docId).filter(Boolean);
    if(!ids.length){alert('Aucune entrée à modifier.');return;}
    const payload={Niveau:fields.Niveau,Classe:fields.Classe||null,Filiere:fields.Filiere||null,'Matière':fields.Matière||null,'Catégorie':fields['Catégorie']};
    if(['livres','documents'].includes(normalize(fields['Catégorie'])))payload.Genre=fields.Genre||null;
    try{
      const res=await fetch(SUPABASE_URL+'/rest/v1/Document?id=in.('+ids.map(encodeURIComponent).join(',')+')',{method:'PATCH',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=representation'},body:JSON.stringify(payload),cache:'no-store'});
      const raw=await res.text();if(!res.ok)throw new Error(raw||('HTTP '+res.status));
      const updated=raw?JSON.parse(raw):[];if(!Array.isArray(updated)||updated.length!==ids.length)throw new Error('La modification de l’emplacement n’a pas été confirmée pour toutes les entrées.');
      await rafraichirVuesApresPublication();
    }catch(error){console.error('[Dépôts externes] Modification emplacement:',error);alert('Modification impossible. '+String(error?.message||error));}
  }

  async function retirerEmplacement(groupToken, locationKey, button, mode='published') {
    const found=getLocation(groupToken,locationKey,mode); if(!found?.location)return;
    const {group,location}=found;
    const count=location.rows.length;
    const extra=count>1?'\n\n'+count+' entrées identiques seront retirées pour cet emplacement.':'';
    const tail=group.locations.length>1?'Les autres emplacements du même PDF seront conservés.':'C’est le dernier emplacement : le document ne sera plus référencé dans le catalogue, mais le fichier PDF restera dans le stockage.';
    if(!confirm('Retirer uniquement cet emplacement ?\n\n'+location.label+extra+'\n\n'+tail)){if(button){button.disabled=false;button.dataset.busy='0';button.textContent='Retirer cet emplacement';}return;}
    const ids=location.rows.map(docId).filter(Boolean);
    if(!ids.length){alert('Aucun identifiant exploitable pour cet emplacement. Actualise la liste et réessaie.');if(button){button.disabled=false;button.dataset.busy='0';button.textContent='Retirer cet emplacement';}return;}
    const originalLabel=button?.textContent||'Retirer cet emplacement';
    if(button){button.disabled=true;button.dataset.busy='1';button.textContent='Retrait en cours…';button.setAttribute('aria-busy','true');}
    try {
      // Suppression ciblée par identifiant, avec confirmation individuelle du serveur.
      // Cela évite qu'une réponse vide ou une politique RLS fasse croire que tout a réussi.
      for(const id of ids){
        const res=await fetch(SUPABASE_URL+'/rest/v1/Document?id=eq.'+encodeURIComponent(id),{
          method:'DELETE',headers:{...headersAdmin(),'Prefer':'return=representation'},cache:'no-store'
        });
        const raw=await res.text();
        if(!res.ok)throw new Error('HTTP '+res.status+(raw?' · '+raw.slice(0,260):''));
        let deleted=[];try{deleted=raw?JSON.parse(raw):[]}catch(_){}
        if(!Array.isArray(deleted)||!deleted.some(row=>docId(row)===id))throw new Error('Le serveur n’a pas confirmé la suppression de l’entrée '+id+'. Vérifie les droits administrateur/RLS.');
      }
      if(location.pending.length===location.rows.length && group.locations.length===1 && typeof notifierDeposant==='function')for(const deposant of (location.deposants||[])){
        if(deposant?.user_id)await notifierDeposant(deposant,{titreDocument:group.primary?.Titre,statut:'refuse',message:'Votre document « '+(group.primary?.Titre||'sans titre')+' » n’a pas été retenu dans le catalogue Hesed.'});
      }
      await rafraichirVuesApresPublication();
    } catch(error) {
      console.error('[Dépôts externes] Retrait emplacement:',error);
      alert('Retrait de l’emplacement impossible. '+String(error?.message||error));
      if(button){button.disabled=false;button.dataset.busy='0';button.textContent=originalLabel;button.removeAttribute('aria-busy');}
      // Si plusieurs lignes composaient cet emplacement, rafraîchir l’état réel après un échec partiel.
      if(typeof charger==='function')await Promise.resolve(charger()).catch(()=>{});
    }
  }

  async function publierEmplacement(groupToken, locationKey) {
    const found=getLocation(groupToken,locationKey); if(!found?.location)return;
    const {location}=found;
    const pending=location.pending;
    if(!pending.length)return;
    try {
      const ids=pending.map(docId).filter(Boolean);
      const res=await fetch(SUPABASE_URL+'/rest/v1/Document?id=in.('+ids.map(encodeURIComponent).join(',')+')',{
        method:'PATCH',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=representation'},
        body:JSON.stringify({Publie:true}),cache:'no-store'
      });
      const raw=await res.text();if(!res.ok)throw new Error(raw||('HTTP '+res.status));
      let updated=[];try{updated=raw?JSON.parse(raw):[]}catch(_){}
      if(!Array.isArray(updated)||updated.length!==ids.length)throw new Error('La validation de cet emplacement n’a pas été confirmée.');
      const depositors=location.deposants||[];
      if(typeof notifierDeposant==='function')for(const deposant of depositors){
        if(deposant?.user_id)await notifierDeposant(deposant,{titreDocument:found.group.primary?.Titre,statut:'valide',message:'Votre document « '+(found.group.primary?.Titre||'sans titre')+' » a été validé et publié dans cet emplacement Hesed.'});
      }
      await rafraichirVuesApresPublication();
    } catch(error) { alert('Validation de cet emplacement impossible. '+String(error?.message||error)); }
  }

  async function basculerTelechargement(groupToken, locationKey, mode='published') {
    const found=getLocation(groupToken,locationKey,mode);if(!found?.location)return;
    const rows=found.location.rows;
    const allow=rows.every(d=>d.Telechargement_autorise===false);
    try {
      const ids=rows.map(docId).filter(Boolean);
      const res=await fetch(SUPABASE_URL+'/rest/v1/Document?id=in.('+ids.map(encodeURIComponent).join(',')+')',{
        method:'PATCH',headers:{...headersAdmin(),'Content-Type':'application/json','Prefer':'return=representation'},
        body:JSON.stringify({Telechargement_autorise:allow}),cache:'no-store'
      });
      const raw=await res.text();if(!res.ok)throw new Error(raw||('HTTP '+res.status));
      await rafraichirVuesApresPublication();
    } catch(error) { alert('Modification des droits de téléchargement impossible. '+String(error?.message||error)); }
  }


  async function chargerGroupes() {
    // Tous les espaces qui déposent dans Document sont éligibles : concours,
    // parcours scolaires, bibliothèque et futurs espaces communautaires.
    const rows = await lireTousLesDocuments();
    const deposants = new Map();
    try {
      if (typeof recupererDeposants === 'function') {
        const found = await recupererDeposants(rows.map(d => d.id));
        found.forEach((v,k) => deposants.set(k,v));
      }
    } catch (error) {
      console.warn('[DÉPÔTS EXTERNES] informations déposants indisponibles',error);
    }
    const communityContestIds = new Set();
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/hesed_contest_documents?select=document_id,status', {
        headers: headersAdmin(), cache: 'no-store'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const links = await res.json();
      (Array.isArray(links) ? links : [])
        .filter(link => ['pending','published'].includes(normalize(link.status)))
        .forEach(link => communityContestIds.add(String(link.document_id)));
    } catch (error) {
      console.warn('[DÉPÔTS EXTERNES] liaison des concours indisponible',error);
    }
    const groups = buildGroups(rows,deposants,communityContestIds);
    state.groups = new Map(groups.map(g => [g.token,g]));
    return groups;
  }
  async function charger() {
    const list=document.getElementById('externalDepositList'); if(!list||enCours)return;
    enCours=true;state.loading=true;
    list.innerHTML='<p class="admin-empty">Chargement des dépôts à valider…</p>';
    const stateEl=document.getElementById('dxRefreshState');if(stateEl)stateEl.textContent='Synchronisation…';
    try {
      const groups=await chargerGroupes();
      const pending=groups
        .filter(g=>!g.adminDeposit&&!g.aurore)
        .flatMap(g=>g.docs)
        .filter(d=>!isPublished(d));
      majCompteur(pending.length);
      if(typeof actualiserResumeDepotsAttente==='function')actualiserResumeDepotsAttente(pending);
      outils({niveaux:pending.map(d=>d.Niveau),classes:pending.map(d=>d.Classe),matieres:pending.map(d=>d['Matière']||d.Genre),categories:pending.map(d=>d['Catégorie'])});
      ensureManager(list);render();
      if(!pending.length)list.innerHTML='<p class="admin-empty">Aucun dépôt utilisateur en attente de validation.</p>';
    } catch(error) {
      console.error('[DÉPÔTS EXTERNES] chargement',error);
      list.innerHTML='<p class="admin-empty">Impossible de charger les dépôts pour le moment. '+esc(error?.message||error)+'</p>';
      if(stateEl)stateEl.textContent='Erreur de synchronisation';
    } finally { enCours=false;state.loading=false; }
  }
  window.hesedGererEmplacementsDocument=async function(documentId){
    try{
      await chargerGroupes();
      const group=[...state.groups.values()].find(g=>g.docs.some(d=>docId(d)===String(documentId)));
      if(!group){alert('Ce document publié est introuvable dans le catalogue Documents/Livres.');return;}
      group.manageSourceId=String(documentId);
      ouvrirEmplacements(group.token,'manage',documentId);
    }catch(error){console.error('[Dépôts externes] ouverture gestion emplacements',error);alert('Impossible de charger les emplacements. '+String(error?.message||error));}
  };

  function ouvrir() {
    // Ferme l'espace EZ avant d'afficher la gestion des dépôts communautaires.
    if(typeof window.hesedFermerEspaceEZ==='function')window.hesedFermerEspaceEZ();
    const grille=document.getElementById('adminCategoryGrid');
    const detail=document.getElementById('adminDetail');
    const panneau=document.querySelector('.admin-tab-panel[data-panel="depots-externes"]');
    const list=document.getElementById('externalDepositList');
    if(!grille||!detail||!panneau||!list)return;
    state.active=true;
    document.querySelectorAll('.admin-tab').forEach(t=>t.classList.toggle('active',t===carte));
    document.querySelectorAll('.admin-tab-panel').forEach(p=>p.classList.toggle('active',p===panneau));
    grille.style.display='none';detail.style.display='block';
    try { const pushed=typeof navigationParPopState!=='undefined'&&navigationParPopState;if(!pushed&&typeof creerSnapshotNavigation==='function')history.pushState({...creerSnapshotNavigation('screen-admin',window.scrollY),adminDetail:true},'',location.href); } catch(_) {}
    charger();
  }

  function init() {
    injectStyles();
    const grille=document.getElementById('adminCategoryGrid');
    const modele=grille&&grille.querySelector('.admin-tab[data-tab="attente"]');
    const panneau=document.querySelector('.admin-tab-panel[data-panel="depots-externes"]');
    const list=panneau&&panneau.querySelector('#externalDepositList');
    if(!grille||!modele||!panneau||!list)return;
    carte=grille.querySelector('.admin-tab[data-tab="'+TAB+'"]');
    if(!carte){
      carte=document.createElement('button');
      carte.type='button';carte.className='admin-tab admin-category-card';carte.dataset.tab=TAB;carte.dataset.accent='ambre';carte.setAttribute('role','tab');
      carte.innerHTML='<span aria-hidden="true" class="admin-category-icon"><svg fill="none" height="20" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" width="20"><path d="M3 7h18M5 7v13h14V7M9 7V4h6v3M9 11h6M9 15h6"></path></svg></span><span class="admin-category-title">Dépôts externes</span><span class="admin-category-desc">Documents Hesed et contributions de la communauté</span><span class="tab-count" id="'+ID_COMPTEUR+'">0</span>';
      modele.insertAdjacentElement('afterend',carte);
    }
    if(carte.dataset.externalDepositBound!=='1'){carte.dataset.externalDepositBound='1';carte.addEventListener('click',ouvrir);}
    const actualiser=document.getElementById('externalDepositRefresh');
    if(actualiser)actualiser.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();charger();});
    // Quand une autre catégorie reprend le panneau d'attente, rétablir ses outils standards.
    document.addEventListener('click',e=>{
      const tab=e.target?.closest?.('.admin-tab');
      if(!tab||tab===carte)return;
      state.active=false;
      const manager=document.getElementById('externalDepositManager');if(manager)manager.hidden=true;
    },true);
    document.getElementById('btnAdmin')?.addEventListener('click',()=>setTimeout(mettreAJourCompteur,400));
    window.addEventListener('focus',()=>{if(state.active)charger();});
    setInterval(()=>{if(estAdmin()&&document.getElementById('screen-admin')?.classList.contains('active'))mettreAJourCompteur();},20000);
    mettreAJourCompteur();
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
