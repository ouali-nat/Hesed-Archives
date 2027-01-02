(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = { loading:false, uploading:false, deleting:false, items:[], selectedFiles:[] };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const readableSize = (value) => {
    const n = Number(value) || 0;
    if (n < 1024) return n + ' o';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' Ko';
    return (n / (1024 * 1024)).toFixed(1) + ' Mo';
  };
  const dateLabel = (value) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' }) : 'Date inconnue';
  };
  const statusLabel = (value) => ({queued:'En attente',reviewing:'Pris en charge',failed:'À reprendre',published:'Traité'}[String(value || '')] || 'Statut inconnu');
  const newestFirst = (a,b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();

  function adminHeaders(extra = {}) {
    if (typeof headersAdmin !== 'function') throw new Error('Session Hesed indisponible.');
    return { ...headersAdmin(), ...extra };
  }
  async function attendreAuthReady() {
    if (window.__hesedAuthReady === true) return;
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener('aurore:auth-ready', onReady);
        if (error) reject(error); else resolve();
      };
      const onReady = () => finish();
      const timer = setTimeout(() => finish(new Error('La restauration de la session Hesed prend trop de temps. Actualise la page puis réessaie.')), 15000);
      window.addEventListener('aurore:auth-ready', onReady, { once:true });
      if (window.__hesedAuthReady === true) finish();
    });
  }

  async function assertReady() {
    if (typeof SUPABASE_URL === 'undefined' || !SUPABASE_URL || typeof R2_WORKER_URL === 'undefined' || !R2_WORKER_URL) throw new Error('La configuration du dépôt Hesed n’est pas disponible.');
    await attendreAuthReady();
    if (!session || !session.access_token || !session.id) throw new Error('Aucune session Hesed active n’a été restaurée. Reconnecte-toi puis réessaie.');
    if (typeof creerUploadR2AvecProgress !== 'function') throw new Error('Le moteur de transfert R2 Hesed est indisponible.');

    // Le rôle stocké dans localStorage n'est jamais une preuve d'autorisation.
    // Si le jeton arrive à expiration, demander d'abord le renouvellement partagé
    // de la session, puis relire le profil canonique dans Supabase.
    const expiresAt = Number(session.expires_at || 0);
    if (expiresAt && expiresAt <= Date.now() + 60000 && typeof rafraichirSession === 'function') {
      const renewed = await rafraichirSession();
      if (!renewed?.ok && (renewed?.invalid || Date.now() >= expiresAt)) {
        throw new Error('La session Hesed a expiré et son renouvellement a échoué. Reconnecte-toi puis réessaie.');
      }
    }

    const profileUrl = SUPABASE_URL + '/rest/v1/Profils?select=id,role,banni&id=eq.' + encodeURIComponent(session.id) + '&limit=1';
    let response = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        response = await fetch(profileUrl, { headers:adminHeaders(), cache:'no-store', signal:controller.signal });
      } catch (error) {
        if (error?.name === 'AbortError') throw new Error('La vérification de ton rôle administrateur prend trop de temps. Vérifie la connexion puis réessaie.');
        if (attempt === 1) throw new Error('Impossible de vérifier ton rôle administrateur auprès de Hesed.');
        continue;
      } finally {
        clearTimeout(timeout);
      }
      if (response?.status === 401 && attempt === 0 && typeof rafraichirSession === 'function') {
        const renewed = await rafraichirSession();
        if (renewed?.ok) continue;
      }
      if (response?.ok) break;
      if (response && response.status >= 500 && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 350));
        continue;
      }
      break;
    }

    if (!response?.ok) {
      const detail = response ? (await response.text().catch(() => '')).slice(0, 140) : '';
      throw new Error('La vérification du profil administrateur a échoué' + (response ? ' (HTTP ' + response.status + '). ' : '. ') + detail);
    }
    const profiles = await response.json().catch(() => []);
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (!profile) throw new Error('Le profil Hesed associé à cette session est introuvable. Déconnecte-toi puis reconnecte-toi.');

    const role = String(profile.role || '').trim().toLowerCase();
    if (profile.banni === true) throw new Error('Ce compte est suspendu et ne peut pas accéder à l’association documentaire.');
    if (!['admin','administrateur'].includes(role)) {
      throw new Error('Le profil connecté ne possède pas le rôle administrateur complet requis pour traiter les documents.');
    }

    session.role = role;
    session.banni = false;
    try { localStorage.setItem('lsnb_session', JSON.stringify(session)); } catch (_) {}
  }
  function statusMarkup(status) {
    const tone = status === 'failed' ? 'error' : status === 'reviewing' ? 'working' : status === 'published' ? 'done' : 'waiting';
    return '<span class="hesed-association-status is-' + tone + '">' + escapeHtml(statusLabel(status)) + '</span>';
  }

  function createItemDocument(item) {
    return {
      id:item.id,
      Titre:item.filename || 'Document PDF',
      Fichier_url:item.file_url,
      Auteur:'Réservoir Association',
      Niveau:'Association',
      'Catégorie':'Documents',
      Publie:item.status === 'published',
      Telechargement_autorise:true,
      // Déclenche l'ajout du jeton Supabase dans les en-têtes du lecteur PDF.
      privateDocumentId:item.id
    };
  }

  function renderItem(item) {
    const row = document.createElement('article');
    row.className = 'doc-row hesed-association-item';
    row.dataset.associationId = String(item.id || '');
    const filename = String(item.filename || 'Document PDF');
    const meta = readableSize(item.file_size) + ' · Déposé le ' + dateLabel(item.created_at);
    const error = item.last_error ? '<p class="hesed-association-error">' + escapeHtml(item.last_error) + '</p>' : '';
    row.innerHTML =
      '<div class="info">' +
        '<div class="icon-wrap hesed-association-file-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.8h7l4.2 4.3v12.1H7z"/><path d="M14 3.8v4.5h4.2M9.5 13h6M9.5 16.3h6"/></svg></div>' +
        '<div class="doc-main-info">' +
          '<div class="titre" title="' + escapeHtml(filename) + '">' + escapeHtml(filename) + '</div>' +
          '<div class="meta">' + escapeHtml(meta) + '</div>' +
          '<div class="doc-context">Document privé · Association</div>' +
          error +
        '</div>' +
      '</div>' +
      '<div class="hesed-association-item-side">' +
        statusMarkup(item.status) +
        '<div class="hesed-association-item-actions">' +
          '<button type="button" class="admin-btn ghost hesed-association-read" data-action="read">Lire</button>' +
          '<button type="button" class="admin-btn ghost hesed-association-delete" data-action="delete">Supprimer</button>' +
        '</div>' +
      '</div>';

    row.querySelector('[data-action="read"]')?.addEventListener('click', () => readItem(item));
    row.querySelector('[data-action="delete"]')?.addEventListener('click', () => deleteItem(item));
    row.addEventListener('click', (event) => {
      if (event.target.closest('button,a,input,select,textarea')) return;
      readItem(item);
    });
    return row;
  }

  function renderSection(list, title, subtitle, items, sectionClass) {
    const section = document.createElement('section');
    section.className = 'hesed-association-section ' + (sectionClass || '');
    const header = document.createElement('div');
    header.className = 'hesed-association-section-head';
    const copy = document.createElement('div');
    copy.className = 'hesed-association-section-copy';
    const heading = document.createElement('h4');
    heading.textContent = title;
    const note = document.createElement('p');
    note.textContent = subtitle;
    const count = document.createElement('span');
    count.className = 'hesed-association-section-count';
    count.textContent = String(items.length);
    copy.append(heading,note);
    header.append(copy,count);
    section.appendChild(header);
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'hesed-association-section-empty';
      empty.textContent = sectionClass === 'is-treated' ? 'Aucun document traité pour le moment.' : 'Aucun document en attente de traitement.';
      section.appendChild(empty);
    } else {
      const rows = document.createElement('div');
      rows.className = 'hesed-association-section-items';
      items.forEach(item => rows.appendChild(renderItem(item)));
      section.appendChild(rows);
    }
    list.appendChild(section);
  }

  function render() {
    const list = $('associationQueueList');
    if (!list) return;
    const pending = state.items.filter(item => item.status !== 'published').sort(newestFirst);
    const treated = state.items.filter(item => item.status === 'published').sort(newestFirst);
    list.replaceChildren();
    renderSection(list,'En attente','Documents qui attendent une association ou une reprise.',pending,'is-pending');
    renderSection(list,'Traités','Documents déjà publiés et conservés dans l’historique.',treated,'is-treated');
  }

  function renderStats(items) {
    const count = { queued:0, reviewing:0, failed:0, published:0 };
    items.forEach(item => { if (Object.prototype.hasOwnProperty.call(count, item.status)) count[item.status]++; });
    if ($('associationCountQueued')) $('associationCountQueued').textContent = count.queued;
    if ($('associationCountReviewing')) $('associationCountReviewing').textContent = count.reviewing;
    if ($('associationCountFailed')) $('associationCountFailed').textContent = count.failed;
    if ($('associationCountPublished')) $('associationCountPublished').textContent = count.published;
    const badge = $('tabCountAssociation');
    if (badge) badge.textContent = String(count.queued + count.reviewing + count.failed);
    const title = $('associationQueueSummary');
    if (title) title.textContent = items.length ? items.length + ' document(s) dans le réservoir' : 'Aucun document dans le réservoir';
  }

  async function refresh() {
    if (state.loading) return;
    state.loading = true;
    const button = $('associationRefresh');
    if (button) button.disabled = true;
    try {
      await assertReady();
      const url = SUPABASE_URL + '/rest/v1/hesed_association_queue?select=id,filename,file_url,file_size,status,last_error,created_at,published_document_id&order=created_at.desc&limit=500';
      const response = await fetch(url, { headers:adminHeaders(), cache:'no-store' });
      const raw = await response.text();
      if (!response.ok) throw new Error('Lecture du réservoir refusée (HTTP ' + response.status + '). ' + raw.slice(0,180));
      state.items = raw ? JSON.parse(raw) : [];
      renderStats(state.items);
      render();
    } catch (error) {
      const list = $('associationQueueList');
      if (list) list.innerHTML = '<div class="hesed-association-empty is-error">' + escapeHtml(error.message || 'Impossible de lire le réservoir.') + '</div>';
      console.error('[Hesed Association] refresh failed', error);
    } finally {
      state.loading = false;
      if (button) button.disabled = false;
    }
  }

  function readItem(item) {
    if (!item?.file_url) {
      alert('Le fichier de ce document n’est plus référencé.');
      return;
    }
    if (typeof window.ouvrirLecteurPDF !== 'function') {
      alert('Le lecteur PDF Hesed est momentanément indisponible.');
      return;
    }
    window.ouvrirLecteurPDF(createItemDocument(item));
  }

  async function deleteItem(item) {
    if (state.deleting || !item?.id || !item?.file_url) return;
    const published = item.status === 'published';
    const message = published
      ? 'Supprimer définitivement la copie privée du réservoir Association ?\n\nLe document déjà publié restera disponible dans le catalogue Hesed.'
      : 'Supprimer définitivement ce PDF et son entrée du réservoir Association ? Cette action est irréversible.';
    if (!window.confirm(message)) return;
    state.deleting = true;
    const list = $('associationQueueList');
    list?.classList.add('is-busy');
    try {
      await assertReady();
      const workerBase = String(R2_WORKER_URL || '').replace(/\/$/,'');
      if (!workerBase || !String(item.file_url).startsWith(workerBase + '/')) {
        throw new Error('Adresse du fichier Association invalide : suppression annulée.');
      }
      const response = await fetch(item.file_url, { method:'DELETE', headers:adminHeaders(), cache:'no-store' });
      const raw = await response.text();
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = null; }
      if (!response.ok || data?.ok === false || data?.queue_item_deleted !== true) {
        throw new Error(data?.error || raw || ('Suppression non confirmée (HTTP ' + response.status + '). Actualise la file puis réessaie.'));
      }
      state.items = state.items.filter(row => String(row.id) !== String(item.id));
      renderStats(state.items);
      render();
    } catch (error) {
      alert(error.message || 'La suppression définitive a échoué.');
      await refresh();
    } finally {
      state.deleting = false;
      list?.classList.remove('is-busy');
    }
  }

  function safeFilename(name) {
    const base = String(name || 'document.pdf').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9._-]+/g,'_').replace(/^[_ .-]+|[_ .-]+$/g,'').slice(0,150);
    return /\.pdf$/i.test(base) ? base : (base || 'document') + '.pdf';
  }

  async function uploadFile(file, index, total) {
    if (!(file instanceof File) || !/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new Error(file?.name + ' : seuls les fichiers PDF sont acceptés.');
    if (file.size < 1 || file.size > 200 * 1024 * 1024) throw new Error(file.name + ' : le fichier doit peser entre 1 octet et 200 Mio.');
    const key = 'perso_' + session.id + '_association_' + crypto.randomUUID() + '-' + safeFilename(file.name);
    const progress = $('associationUploadProgress');
    const bar = $('associationUploadProgressBar');
    const label = $('associationUploadLabel');
    if (label) label.textContent = 'Envoi ' + index + '/' + total + ' : ' + file.name;
    if (progress) progress.hidden = false;
    if (bar) bar.style.width = '0%';
    const workerBase = R2_WORKER_URL.replace(/\/$/,'');
    const fileUrl = workerBase + '/' + key;
    const upload = await creerUploadR2AvecProgress(fileUrl, file, (percent) => {
      if (bar) bar.style.width = Math.max(0, Math.min(100, Number(percent) || 0)) + '%';
    }, null, null, null);
    if (!upload?.ok) throw new Error(file.name + ' : transfert R2 refusé (HTTP ' + (upload?.status || 'inconnu') + ').');

    const record = { filename:file.name.slice(0,255), file_url:fileUrl, content_type:'application/pdf', file_size:file.size, status:'queued', created_by:session.id, metadata:{ original_name:file.name } };
    const response = await fetch(SUPABASE_URL + '/rest/v1/hesed_association_queue', {
      method:'POST',
      headers:adminHeaders({ 'Content-Type':'application/json', 'Prefer':'return=minimal' }),
      body:JSON.stringify(record)
    });
    const body = await response.text();
    if (!response.ok) {
      // Évite de laisser un objet privé orphelin si le réservoir refuse son enregistrement.
      try { await fetch(fileUrl, { method:'DELETE', headers:adminHeaders(), cache:'no-store' }); } catch (_) {}
      throw new Error(file.name + ' : fichier transféré, mais ajout au réservoir refusé (HTTP ' + response.status + '). ' + body.slice(0,160));
    }
    if (bar) bar.style.width = '100%';
  }

  function ensureSelectedFilesSummary() {
    const input = $('associationFilesInput');
    if (!input) return null;
    let host = $('associationSelectedFiles');
    if (!host) {
      host = document.createElement('div');
      host.id = 'associationSelectedFiles';
      host.className = 'hesed-association-selected-files';
      input.closest('.hesed-association-uploader-row')?.insertAdjacentElement('afterend',host);
    }
    return host;
  }

  function updateSelectedFiles() {
    const input = $('associationFilesInput');
    const host = ensureSelectedFilesSummary();
    const button = $('associationUploadButton');
    state.selectedFiles = Array.from(input?.files || []);
    const count = state.selectedFiles.length;
    if (host) {
      if (!count) {
        host.textContent = 'Aucun fichier sélectionné.';
        host.classList.remove('has-files');
      } else {
        const names = state.selectedFiles.slice(0,3).map(file => file.name);
        const suffix = count > names.length ? ' et ' + (count - names.length) + ' autre(s)' : '';
        host.textContent = count + ' PDF sélectionné(s) : ' + names.join(' · ') + suffix;
        host.classList.add('has-files');
      }
    }
    if (button) {
      button.textContent = count ? 'Déposer ' + count + ' fichier(s)' : 'Déposer les fichiers';
      button.disabled = !count || state.uploading;
    }
  }

  async function uploadSelectedFiles() {
    const input = $('associationFilesInput');
    const button = $('associationUploadButton');
    const files = Array.from(input?.files || []);
    if (!files.length || state.uploading) return;
    try {
      await assertReady();
      state.uploading = true;
      if (button) button.disabled = true;
      let success = 0;
      const errors = [];
      for (let i = 0; i < files.length; i++) {
        try { await uploadFile(files[i], i + 1, files.length); success++; }
        catch (error) { errors.push(error.message || String(error)); }
      }
      if (input) input.value = '';
      updateSelectedFiles();
      alert(errors.length ? success + ' fichier(s) ajouté(s) au réservoir.\n\n' + errors.join('\n') : success + ' fichier(s) ajouté(s) au réservoir. Ils attendent maintenant leur traitement ici.');
      await refresh();
    } catch (error) {
      alert(error.message || 'Le dépôt des documents a échoué.');
    } finally {
      state.uploading = false;
      if (button) button.disabled = !($('associationFilesInput')?.files?.length);
      if ($('associationUploadProgress')) $('associationUploadProgress').hidden = true;
      if ($('associationUploadLabel')) $('associationUploadLabel').textContent = '';
      updateSelectedFiles();
    }
  }

  function injectStyles() {
    if ($('hesedAssociationStyles')) return;
    const style = document.createElement('style');
    style.id = 'hesedAssociationStyles';
    style.textContent =
      '.hesed-association-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0;min-width:0}' +
      '.hesed-association-stat{box-sizing:border-box;min-width:0;padding:14px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:15px;background:var(--surface,rgba(128,128,128,.05))}' +
      '.hesed-association-stat strong{display:block;font-size:1.3rem;font-variant-numeric:tabular-nums}' +
      '.hesed-association-stat span{font-size:.8rem;color:var(--gris,#858b98)}' +
      '.hesed-association-uploader{box-sizing:border-box;min-width:0;width:100%;max-width:100%;padding:16px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:17px;background:var(--surface,rgba(128,128,128,.04));overflow:hidden}' +
      '.hesed-association-uploader-row{display:flex;align-items:center;gap:12px;min-width:0;width:100%;flex-wrap:wrap}' +
      '.hesed-association-uploader input[type=file]{display:block;flex:1 1 230px;min-width:0;width:100%;max-width:100%;box-sizing:border-box;color:var(--text,inherit);font:inherit;font-size:.84rem}' +
      '.hesed-association-uploader input[type=file]::file-selector-button{max-width:100%;margin-right:8px;padding:9px 12px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:10px;background:var(--surface,rgba(128,128,128,.08));color:var(--text,inherit);font:inherit;font-size:.78rem;font-weight:700}' +
      '.hesed-association-uploader-row .admin-btn{flex:0 0 auto;max-width:100%;white-space:normal}' +
      '.hesed-association-uploader-row .admin-btn:disabled{opacity:.48;cursor:not-allowed}' +
      '.hesed-association-uploader small{display:block;margin-top:10px;color:var(--gris,#858b98);line-height:1.5;overflow-wrap:anywhere}' +
      '.hesed-association-selected-files{margin-top:9px;color:var(--gris,#858b98);font-size:.78rem;line-height:1.45;overflow-wrap:anywhere}' +
      '.hesed-association-selected-files.has-files{color:var(--theme-primary,var(--accent,#6d28d9));font-weight:650}' +
      '.hesed-association-progress{height:6px;margin-top:14px;background:rgba(128,128,128,.18);border-radius:99px;overflow:hidden}' +
      '.hesed-association-progress[hidden]{display:none}' +
      '.hesed-association-progress i{display:block;width:0;height:100%;background:var(--accent,var(--theme-primary,#6d28d9));transition:width .15s ease}' +
      '.hesed-association-upload-label{margin-top:8px;font-size:.82rem;color:var(--gris,#858b98);overflow-wrap:anywhere}' +
      '.hesed-association-list-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:24px 0 10px;min-width:0}' +
      '.hesed-association-list-head h4{margin:0;font-size:1rem}' +
      '.hesed-association-list-head span{color:var(--gris,#858b98);font-size:.85rem;overflow-wrap:anywhere}' +
      '#associationQueueList{display:grid;gap:15px;min-width:0;width:100%;max-width:100%;box-sizing:border-box}' +
      '#associationQueueList.is-busy{opacity:.68;pointer-events:none}' +
      '.hesed-association-section{min-width:0;width:100%;max-width:100%;box-sizing:border-box}' +
      '.hesed-association-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0 9px;padding:0 2px;min-width:0}' +
      '.hesed-association-section-copy{min-width:0}' +
      '.hesed-association-section-head h4{margin:0;font-size:.97rem;color:var(--text,inherit)}' +
      '.hesed-association-section-head p{margin:3px 0 0;color:var(--gris,#858b98);font-size:.75rem;line-height:1.4;overflow-wrap:anywhere}' +
      '.hesed-association-section-count{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;min-width:27px;height:27px;padding:0 8px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:999px;color:var(--gris,#858b98);font-size:.75rem;font-weight:800}' +
      '.hesed-association-section-items{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:10px;min-width:0}' +
      '.hesed-association-item.doc-row{display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;gap:11px;box-sizing:border-box;min-width:0;width:100%;max-width:100%;height:100%;margin:0;padding:12px;border:1px solid var(--border,var(--bordure,rgba(128,128,128,.18)));border-radius:15px;background:var(--card-bg,var(--papier,var(--surface,#fff)));box-shadow:0 2px 9px rgba(0,0,0,.045);overflow:hidden}' +
      '.hesed-association-item .info{display:flex;align-items:flex-start;gap:9px;flex:1 1 auto;min-width:0;width:100%}' +
      '.hesed-association-item .icon-wrap{display:grid;place-items:center;flex:0 0 45px;width:45px;height:45px;margin:0;border-radius:12px;background:var(--surface-2,rgba(128,128,128,.1));color:var(--theme-primary,var(--accent,#6d28d9))}' +
      '.hesed-association-item .doc-main-info{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 auto}' +
      '.hesed-association-item .titre{display:block;min-width:0;max-width:100%;font-size:.9rem;line-height:1.35;font-weight:750;overflow-wrap:anywhere;word-break:break-word}' +
      '.hesed-association-item .meta,.hesed-association-item .doc-context{color:var(--gris,#858b98);font-size:.72rem;line-height:1.35;overflow-wrap:anywhere}' +
      '.hesed-association-item-side{display:flex;align-items:center;justify-content:space-between;flex:0 0 auto;flex-direction:column;gap:9px;min-width:0;width:100%}' +
      '.hesed-association-status{display:inline-flex;align-items:center;max-width:100%;padding:5px 9px;border-radius:999px;font-size:.7rem;line-height:1.2;font-weight:750;background:rgba(128,128,128,.12);white-space:nowrap}' +
      '.hesed-association-status.is-working{color:#a36a12;background:rgba(184,135,50,.13)}' +
      '.hesed-association-status.is-error{color:#c24b42;background:rgba(217,119,87,.13)}' +
      '.hesed-association-status.is-done{color:#278153;background:rgba(39,129,83,.12)}' +
      '.hesed-association-status.is-waiting{color:var(--gris,#858b98)}' +
      '.hesed-association-item-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;justify-content:stretch;gap:6px;width:100%;min-width:0}' +
      '.hesed-association-item-actions .admin-btn{min-width:0;min-height:34px;width:100%;padding:7px 6px;border-radius:10px;font-size:.7rem;white-space:normal;overflow-wrap:anywhere}' +
      '.hesed-association-item-actions .hesed-association-delete{color:#b42332;border-color:rgba(180,35,50,.24)}' +
      '.hesed-association-item-actions .hesed-association-read{color:var(--theme-primary,var(--accent,#6d28d9))}' +
      '.hesed-association-error{margin:4px 0 0;color:#c24b42;font-size:.74rem;line-height:1.45;overflow-wrap:anywhere}' +
      '.hesed-association-section-empty,.hesed-association-empty{box-sizing:border-box;min-width:0;width:100%;padding:17px;border:1px dashed var(--border,rgba(128,128,128,.2));border-radius:14px;color:var(--gris,#858b98);font-size:.82rem;line-height:1.5;overflow-wrap:anywhere}' +
      '.hesed-association-empty strong{color:var(--text,inherit)}' +
      '.hesed-association-empty.is-error{color:#c24b42}' +
      '.hesed-association-section.is-treated .hesed-association-item{background:var(--surface,rgba(128,128,128,.035))}' +
      '@media(max-width:760px){.hesed-association-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
      '@media(max-width:560px){.hesed-association-uploader-row{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}.hesed-association-uploader input[type=file]{width:100%;min-width:0}.hesed-association-uploader-row .admin-btn{width:100%;min-height:42px}.hesed-association-item.doc-row{padding:10px;gap:9px}.hesed-association-item .icon-wrap{flex-basis:32px;width:32px;height:32px}.hesed-association-item .icon-wrap svg{width:20px;height:20px}.hesed-association-item .titre{font-size:.8rem}.hesed-association-item .meta,.hesed-association-item .doc-context{font-size:.67rem}.hesed-association-item-side{align-items:stretch;flex-direction:column;width:100%}.hesed-association-item-actions{grid-template-columns:minmax(0,1fr);gap:5px}.hesed-association-item-actions .admin-btn{min-height:31px;font-size:.68rem}.hesed-association-section-head{align-items:flex-start}}' +
      '@media(max-width:360px){.hesed-association-stats{gap:7px}.hesed-association-stat{padding:11px}.hesed-association-item.doc-row{padding:8px}.hesed-association-item-actions{grid-template-columns:minmax(0,1fr)}}';
    document.head.appendChild(style);
  }

  function bind() {
    const panel = $('associationQueueList');
    if (!panel || panel.dataset.bound === '1') return;
    panel.dataset.bound = '1';
    injectStyles();
    const input = $('associationFilesInput');
    if (input) {
      input.multiple = true;
      input.accept = 'application/pdf,.pdf';
    }
    const uploadButton = $('associationUploadButton');
    if (uploadButton) uploadButton.disabled = true;
    ensureSelectedFilesSummary();
    updateSelectedFiles();
    $('associationRefresh')?.addEventListener('click', refresh);
    uploadButton?.addEventListener('click', uploadSelectedFiles);
    input?.addEventListener('change', updateSelectedFiles);

    // Une connexion peut être effectuée après le premier chargement de la page.
    // Revalider l'identité à chaque ouverture de l'onglet Association évite de
    // conserver l'état d'une session anonyme ou ancienne.
    document.addEventListener('click', (event) => {
      if (!event.target?.closest?.('.admin-tab[data-tab="association"]')) return;
      setTimeout(() => refresh(), 0);
    });
    window.addEventListener('focus', () => {
      const associationPanel = document.querySelector('.admin-tab-panel[data-panel="association"]');
      if (associationPanel?.classList.contains('active') && !associationPanel.hidden) refresh();
    });

    if (window.__hesedAuthReady === true) {
      refresh();
    } else {
      if (panel) panel.innerHTML = '<div class="hesed-association-empty">Vérification de la session Hesed…</div>';
      window.addEventListener('aurore:auth-ready', refresh, { once:true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once:true });
  else bind();
})();
