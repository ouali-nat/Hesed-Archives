(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = { loading: false, uploading: false, items: [] };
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
  const statusLabel = (value) => ({queued:'En attente',reviewing:'Pris en charge',failed:'À reprendre',published:'Publié'}[String(value || '')] || 'Statut inconnu');

  function adminHeaders(extra = {}) {
    if (typeof headersAdmin !== 'function') throw new Error('Session Hesed indisponible.');
    return { ...headersAdmin(), ...extra };
  }
  async function assertReady() {
    if (typeof SUPABASE_URL === 'undefined' || !SUPABASE_URL || typeof R2_WORKER_URL === 'undefined' || !R2_WORKER_URL) throw new Error('La configuration du dépôt Hesed n’est pas disponible.');
    if (!session || !session.access_token || !session.id) throw new Error('La session Hesed n’est pas encore prête. Actualise la page après la connexion.');
    if (typeof creerUploadR2AvecProgress !== 'function') throw new Error('Le moteur de transfert R2 Hesed est indisponible.');

    // Ne pas se fier au rôle conservé dans localStorage : il peut être ancien
    // ou absent si la lecture du profil a dépassé le délai d'attente à la connexion.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(
        SUPABASE_URL + '/rest/v1/Profils?select=id,role,banni&id=eq.' + encodeURIComponent(session.id) + '&limit=1',
        { headers:adminHeaders(), cache:'no-store', signal:controller.signal }
      );
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('La vérification de ton rôle administrateur prend trop de temps. Vérifie la connexion puis réessaie.');
      throw new Error('Impossible de vérifier ton rôle administrateur auprès de Hesed.');
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 140);
      throw new Error('La vérification du profil administrateur a échoué (HTTP ' + response.status + '). ' + detail);
    }
    const profiles = await response.json().catch(() => []);
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (!profile) throw new Error('Le profil Hesed associé à cette session est introuvable. Déconnecte-toi puis reconnecte-toi.');

    const role = String(profile.role || '').trim().toLowerCase();
    if (profile.banni === true) throw new Error('Ce compte est suspendu et ne peut pas accéder à l’association documentaire.');
    if (!['admin','administrateur'].includes(role)) {
      throw new Error('Le profil connecté ne possède pas le rôle administrateur complet requis pour traiter les documents.');
    }

    // Synchroniser la session locale avec le rôle réellement lu dans Supabase.
    session.role = role;
    session.banni = false;
    try { localStorage.setItem('lsnb_session', JSON.stringify(session)); } catch (_) {}
  }
  function statusMarkup(status) {
    const tone = status === 'failed' ? 'error' : status === 'reviewing' ? 'working' : 'waiting';
    return '<span class="hesed-association-status is-' + tone + '">' + escapeHtml(statusLabel(status)) + '</span>';
  }
  function render() {
    const list = $('associationQueueList');
    if (!list) return;
    const visible = state.items.filter(item => item.status !== 'published');
    if (!visible.length) {
      list.innerHTML = '<div class="hesed-association-empty"><strong>Le réservoir est vide.</strong><span>Les prochains PDF que tu déposeras apparaîtront ici, en attente de traitement dans cette conversation.</span></div>';
      return;
    }
    list.innerHTML = visible.map(item => {
      const error = item.last_error ? '<p class="hesed-association-error">' + escapeHtml(item.last_error) + '</p>' : '';
      return '<article class="hesed-association-item"><div class="hesed-association-item-main"><strong>' + escapeHtml(item.filename) + '</strong><span>' + readableSize(item.file_size) + ' · Déposé le ' + escapeHtml(dateLabel(item.created_at)) + '</span>' + error + '</div>' + statusMarkup(item.status) + '</article>';
    }).join('');
  }
  function renderStats(items) {
    const count = { queued:0, reviewing:0, failed:0, published:0 };
    items.forEach(item => { if (Object.prototype.hasOwnProperty.call(count, item.status)) count[item.status]++; });
    $('associationCountQueued').textContent = count.queued;
    $('associationCountReviewing').textContent = count.reviewing;
    $('associationCountFailed').textContent = count.failed;
    $('associationCountPublished').textContent = count.published;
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
      const url = SUPABASE_URL + '/rest/v1/hesed_association_queue?select=id,filename,file_size,status,last_error,created_at,published_document_id&order=created_at.asc&limit=200';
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
  function safeFilename(name) {
    const base = String(name || 'document.pdf').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9._-]+/g,'_').replace(/^[_ .-]+|[_ .-]+$/g,'').slice(0,150);
    return /\.pdf$/i.test(base) ? base : (base || 'document') + '.pdf';
  }
  async function uploadFile(file, index, total) {
    if (!(file instanceof File) || !/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new Error(file?.name + ' : seuls les fichiers PDF sont acceptés.');
    if (file.size < 1 || file.size > 200 * 1024 * 1024) throw new Error(file.name + ' : le fichier doit peser entre 1 octet et 200 Mo.');
    const key = 'perso_' + session.id + '_association_' + crypto.randomUUID() + '-' + safeFilename(file.name);
    const progress = $('associationUploadProgress');
    const bar = $('associationUploadProgressBar');
    const label = $('associationUploadLabel');
    if (label) label.textContent = 'Envoi ' + index + '/' + total + ' : ' + file.name;
    if (progress) progress.hidden = false;
    if (bar) bar.style.width = '0%';
    const upload = await creerUploadR2AvecProgress(R2_WORKER_URL.replace(/\/$/,'') + '/' + key, file, (percent) => {
      if (bar) bar.style.width = Math.max(0, Math.min(100, Number(percent) || 0)) + '%';
    }, null, null, null);
    if (!upload?.ok) throw new Error(file.name + ' : transfert R2 refusé (HTTP ' + (upload?.status || 'inconnu') + ').');
    const fileUrl = R2_WORKER_URL.replace(/\/$/,'') + '/' + key;
    const record = { filename:file.name.slice(0,255), file_url:fileUrl, content_type:'application/pdf', file_size:file.size, status:'queued', created_by:session.id, metadata:{ original_name:file.name } };
    const response = await fetch(SUPABASE_URL + '/rest/v1/hesed_association_queue', {
      method:'POST',
      headers:adminHeaders({ 'Content-Type':'application/json', 'Prefer':'return=minimal' }),
      body:JSON.stringify(record)
    });
    const body = await response.text();
    if (!response.ok) throw new Error(file.name + ' : fichier transféré, mais ajout au réservoir refusé (HTTP ' + response.status + '). ' + body.slice(0,160));
    if (bar) bar.style.width = '100%';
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
      alert(errors.length ? success + ' fichier(s) ajouté(s) au réservoir.\n\n' + errors.join('\n') : success + ' fichier(s) ajouté(s) au réservoir. Ils attendent maintenant leur traitement ici.');
      await refresh();
    } catch (error) {
      alert(error.message || 'Le dépôt des documents a échoué.');
    } finally {
      state.uploading = false;
      if (button) button.disabled = false;
      if ($('associationUploadProgress')) $('associationUploadProgress').hidden = true;
      if ($('associationUploadLabel')) $('associationUploadLabel').textContent = '';
    }
  }
  function injectStyles() {
    if ($('hesedAssociationStyles')) return;
    const style = document.createElement('style');
    style.id = 'hesedAssociationStyles';
    style.textContent =
      '.hesed-association-intro{margin:0 0 18px;color:var(--gris,#858b98);line-height:1.55}' +
      '.hesed-association-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}' +
      '.hesed-association-stat{padding:14px;border:1px solid var(--border,rgba(128,128,128,.2));border-radius:14px;background:var(--surface,rgba(128,128,128,.05))}' +
      '.hesed-association-stat strong{display:block;font-size:1.3rem;font-variant-numeric:tabular-nums}' +
      '.hesed-association-stat span{font-size:.8rem;color:var(--gris,#858b98)}' +
      '.hesed-association-uploader{padding:18px;border:1px dashed var(--border,rgba(128,128,128,.35));border-radius:16px;background:var(--surface,rgba(128,128,128,.04))}' +
      '.hesed-association-uploader-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}' +
      '.hesed-association-uploader input{max-width:100%;color:var(--text,inherit)}' +
      '.hesed-association-uploader small{display:block;margin-top:10px;color:var(--gris,#858b98);line-height:1.5}' +
      '.hesed-association-progress{height:6px;margin-top:14px;background:rgba(128,128,128,.18);border-radius:99px;overflow:hidden}' +
      '.hesed-association-progress[hidden]{display:none}' +
      '.hesed-association-progress i{display:block;width:0;height:100%;background:var(--accent,#4f8cff);transition:width .15s ease}' +
      '.hesed-association-upload-label{margin-top:8px;font-size:.82rem;color:var(--gris,#858b98)}' +
      '.hesed-association-list-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:24px 0 10px}' +
      '.hesed-association-list-head h4{margin:0;font-size:1rem}' +
      '.hesed-association-list-head span{color:var(--gris,#858b98);font-size:.85rem}' +
      '.hesed-association-item{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 0;border-bottom:1px solid var(--border,rgba(128,128,128,.16))}' +
      '.hesed-association-item-main{min-width:0;display:flex;flex-direction:column;gap:5px}' +
      '.hesed-association-item-main strong{overflow-wrap:anywhere}' +
      '.hesed-association-item-main>span,.hesed-association-error{font-size:.82rem;color:var(--gris,#858b98);margin:0}' +
      '.hesed-association-error{color:#d97757}' +
      '.hesed-association-status{flex:none;padding:5px 9px;border-radius:999px;font-size:.75rem;font-weight:650;background:rgba(128,128,128,.12)}' +
      '.hesed-association-status.is-working{color:#b88732;background:rgba(184,135,50,.12)}' +
      '.hesed-association-status.is-error{color:#d97757;background:rgba(217,119,87,.12)}' +
      '.hesed-association-status.is-waiting{color:var(--gris,#858b98)}' +
      '.hesed-association-empty{padding:24px 16px;border:1px solid var(--border,rgba(128,128,128,.16));border-radius:14px;display:flex;flex-direction:column;gap:6px;color:var(--gris,#858b98)}' +
      '.hesed-association-empty strong{color:var(--text,inherit)}' +
      '.hesed-association-empty.is-error{color:#d97757}' +
      '@media(max-width:640px){.hesed-association-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.hesed-association-item{flex-direction:column}.hesed-association-status{align-self:flex-start}}';
    document.head.appendChild(style);
  }
  function bind() {
    const panel = $('associationQueueList');
    if (!panel || panel.dataset.bound === '1') return;
    panel.dataset.bound = '1';
    injectStyles();
    $('associationRefresh')?.addEventListener('click', refresh);
    $('associationUploadButton')?.addEventListener('click', uploadSelectedFiles);
    $('associationFilesInput')?.addEventListener('change', () => {
      const button = $('associationUploadButton');
      if (button) button.textContent = $('associationFilesInput').files.length ? 'Déposer ' + $('associationFilesInput').files.length + ' fichier(s)' : 'Déposer les fichiers';
    });

    // Le script d'association est chargé en différé. À DOMContentLoaded,
    // la restauration OAuth peut encore être en cours : attendre le signal
    // officiel d'authentification avant la première lecture du réservoir.
    if (window.__hesedAuthReady === true) {
      refresh();
    } else {
      const list = $('associationQueueList');
      if (list) list.innerHTML = '<div class="hesed-association-empty">Vérification de la session Hesed…</div>';
      window.addEventListener('aurore:auth-ready', refresh, { once:true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once:true });
  else bind();
})();
