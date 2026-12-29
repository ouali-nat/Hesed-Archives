/* Hesed — espace Cartes : carrousel public et publication administrateur. */
(function () {
  'use strict';

  const TABLE = 'hesed_library_cards';
  const MAX_COVER = 8 * 1024 * 1024;
  const MAX_FILE = 60 * 1024 * 1024;
  const COVER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const FILE_TYPES = new Set([
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'image/jpeg', 'image/png', 'image/webp'
  ]);
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const local = () => window.HES_LOCAL_PREVIEW === true;
  let cards = [];
  let activeIndex = 0;
  let adminCards = [];
  let editingId = '';
  let pointerStart = null;
  let loadedPublic = false;
  let loadingPublic = null;

  function apiHeaders(extra) {
    const base = typeof headersAdmin === 'function' ? headersAdmin() : {};
    return { ...base, ...(extra || {}) };
  }
  function apiUrl(path) {
    return local() ? path : SUPABASE_URL + '/rest/v1/' + path;
  }
  async function parseResponse(response) {
    const body = await response.text().catch(() => '');
    let value = null;
    try { value = body ? JSON.parse(body) : null; } catch (_) {}
    if (!response.ok) throw new Error(value?.message || value?.error || body || ('HTTP ' + response.status));
    return value;
  }
  function safeHttpUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try { const url = new URL(raw, location.href); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
    catch (_) { return ''; }
  }
  function notify(message, kind) {
    const node = $('hesedCardsNotice');
    if (!node) { if (message) console.info('[Hesed Cartes]', message); return; }
    node.textContent = message || '';
    node.className = 'hesed-cards-notice' + (kind ? ' is-' + kind : '');
    node.hidden = !message;
  }
  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' o';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' Ko';
    return (n / 1024 / 1024).toFixed(1) + ' Mo';
  }
  function setPage(index) {
    if (!cards.length) { activeIndex = 0; renderCarousel(); return; }
    activeIndex = (index + cards.length) % cards.length;
    renderCarousel();
  }
  function renderCarousel() {
    const host = $('hesedCardsCarousel');
    const dots = $('hesedCardsDots');
    const counter = $('hesedCardsCounter');
    if (!host) return;
    host.replaceChildren();
    if (dots) dots.replaceChildren();
    if (counter) counter.textContent = cards.length ? (activeIndex + 1) + ' / ' + cards.length : '';
    if (!cards.length) {
      const empty = document.createElement('div');
      empty.className = 'hesed-cards-empty';
      empty.innerHTML = '<span class="hesed-cards-empty-icon" aria-hidden="true">▤</span><strong>Aucune carte disponible pour le moment</strong><p>Les nouvelles cartes publiées apparaîtront ici.</p>';
      host.appendChild(empty);
      return;
    }
    const card = cards[activeIndex];
    const article = document.createElement('article');
    article.className = 'hesed-library-card ad-slot-card';
    article.setAttribute('aria-roledescription', 'carte de bibliothèque');
    const media = document.createElement('div');
    media.className = 'hesed-library-card-media ad-media';
    media.setAttribute('role', 'group');
    media.setAttribute('aria-label', 'Carte ' + (activeIndex + 1) + ' sur ' + cards.length);
    const image = document.createElement('img');
    image.className = 'hesed-library-card-cover ad-slot-image';
    image.src = safeHttpUrl(card.cover_url);
    image.alt = card.title ? 'Illustration : ' + card.title : 'Illustration de la carte';
    image.loading = 'eager';
    image.decoding = 'async';
    image.draggable = false;
    media.appendChild(image);

    const menuWrap = document.createElement('div');
    menuWrap.className = 'hesed-library-card-menu-wrap';
    const menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.className = 'hesed-library-card-menu-button';
    menuButton.setAttribute('aria-label', 'Options de téléchargement');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';
    const menu = document.createElement('div');
    menu.className = 'hesed-library-card-menu';
    menu.hidden = true;
    const download = document.createElement('button');
    download.type = 'button';
    download.innerHTML = '<span aria-hidden="true">↓</span> Télécharger';
    download.addEventListener('click', () => { menu.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); downloadCard(card, download); });
    menu.appendChild(download);
    menuButton.addEventListener('click', event => {
      event.stopPropagation();
      const opening = menu.hidden;
      document.querySelectorAll('.hesed-library-card-menu').forEach(other => { other.hidden = true; });
      menu.hidden = !opening;
      menuButton.setAttribute('aria-expanded', String(opening));
    });
    menuWrap.append(menuButton, menu);
    media.appendChild(menuWrap);

    const body = document.createElement('div');
    body.className = 'hesed-library-card-body ad-content';
    const title = document.createElement('h3');
    title.className = 'hesed-library-card-title ad-title';
    title.textContent = card.title || 'Carte Hesed';
    body.appendChild(title);
    if (card.description) {
      const description = document.createElement('p');
      description.className = 'hesed-library-card-description ad-description';
      description.textContent = card.description;
      body.appendChild(description);
    }
    const meta = document.createElement('div');
    meta.className = 'hesed-library-card-meta';
    meta.textContent = (String(card.file_name || 'Fichier').split('.').pop() || 'Fichier').toUpperCase() + ' · ' + formatSize(card.file_size);
    body.appendChild(meta);
    article.append(media, body);
    host.appendChild(article);

    if (dots) cards.forEach((item, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = index === activeIndex ? 'is-active' : '';
      dot.setAttribute('aria-label', 'Afficher la carte ' + (index + 1));
      dot.setAttribute('aria-current', index === activeIndex ? 'true' : 'false');
      dot.addEventListener('click', () => setPage(index));
      dots.appendChild(dot);
    });
    const previous = $('hesedCardsPrevious');
    const next = $('hesedCardsNext');
    if (previous) previous.disabled = cards.length < 2;
    if (next) next.disabled = cards.length < 2;
  }
  async function loadPublicCards(force) {
    if (loadingPublic && !force) return loadingPublic;
    if (loadedPublic && !force) return cards;
    loadingPublic = (async () => {
      try {
        const response = await fetch(local() ? '/api/library-cards' : apiUrl(TABLE + '?select=id,title,description,cover_url,file_url,file_name,file_type,file_size,sort_order,published_at&status=eq.published&order=sort_order.asc,published_at.desc'), {
          headers: local() ? {} : { ...apiHeaders(), Accept: 'application/json' }, cache: 'no-store'
        });
        const rows = await parseResponse(response);
        cards = Array.isArray(rows) ? rows.filter(row => safeHttpUrl(row.cover_url) && safeHttpUrl(row.file_url)) : [];
        activeIndex = Math.min(activeIndex, Math.max(0, cards.length - 1));
        loadedPublic = true;
        renderCarousel();
        const count = $('hesedCardsPublicCount');
        if (count) count.textContent = String(cards.length);
        return cards;
      } catch (error) {
        const host = $('hesedCardsCarousel');
        if (host) host.innerHTML = '<div class="hesed-cards-empty"><strong>Les cartes sont momentanément indisponibles.</strong><p>Vérifiez votre connexion puis réessayez.</p><button type="button" class="admin-btn ghost" id="hesedCardsRetry">Réessayer</button></div>';
        $('hesedCardsRetry')?.addEventListener('click', () => loadPublicCards(true));
        console.warn('[Hesed Cartes] lecture publique', error);
        return [];
      } finally { loadingPublic = null; }
    })();
    return loadingPublic;
  }

  async function downloadCard(card, button) {
    const url = safeHttpUrl(card.file_url);
    if (!url) { notify('Le lien de téléchargement de cette carte est invalide.', 'error'); return; }
    if (button) { button.disabled = true; button.textContent = 'Préparation…'; }
    try {
      let requestUrl = url;
      if (local()) {
        const localUrl = new URL(url, location.href);
        localUrl.searchParams.set('download', '1');
        localUrl.searchParams.set('filename', card.file_name || 'carte');
        requestUrl = localUrl.href;
      }
      const response = await fetch(requestUrl, { cache: 'no-store', mode: 'cors' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const blob = await response.blob();
      if (!blob.size) throw new Error('Le fichier reçu est vide.');
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = card.file_name || 'carte';
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      notify('Téléchargement lancé : ' + (card.file_name || card.title), 'success');
    } catch (error) {
      console.warn('[Hesed Cartes] téléchargement direct impossible', error);
      // Repli utile sur Android/WebView lorsque le domaine R2 n’autorise pas CORS.
      const fallback = document.createElement('a');
      fallback.href = url;
      fallback.target = '_blank';
      fallback.rel = 'noopener noreferrer';
      fallback.textContent = 'Ouvrir le fichier';
      fallback.className = 'hesed-cards-download-fallback';
      const host = $('hesedCardsNotice');
      if (host) { host.replaceChildren(document.createTextNode('Le téléchargement direct est bloqué par le navigateur. '), fallback); host.hidden = false; }
      else window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      if (button) { button.disabled = false; button.innerHTML = '<span aria-hidden="true">↓</span> Télécharger'; }
    }
  }

  function switchLibraryPage(page) {
    const root = $('hesedLibraryExperience');
    if (!root) return;
    const next = page === 'cards' ? 'cards' : 'library';
    root.dataset.page = next;
    try { sessionStorage.setItem('hesed:library-inner-page', next); } catch (_) {}
    root.querySelectorAll('[data-hesed-library-tab]').forEach(tab => {
      const selected = tab.dataset.hesedLibraryTab === next;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', String(selected));
    });
    root.querySelectorAll('[data-hesed-library-page]').forEach(panel => {
      const selected = panel.dataset.hesedLibraryPage === next;
      panel.setAttribute('aria-hidden', String(!selected));
      panel.inert = !selected;
    });
    if (next === 'cards') loadPublicCards();
  }
  function initSwipe() {
    const home = $('screen-home');
    const viewport = $('hesedLibraryPages');
    if (!home && !viewport) return;
    // Le premier geste commence depuis l'accueil : il ouvre la Bibliothèque.
    // Une fois dedans, un second geste horizontal révèle l'espace Cartes.
    // Les contrôles et les carrousels publicitaires gardent leurs interactions.
    document.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target.closest('button,a,input,textarea,select,[contenteditable="true"],.ad-slot,.ad-slot-card,[data-no-library-swipe]')) return;
      const activeScreen = document.querySelector('.screen.active');
      if (activeScreen?.id !== 'screen-home' && !viewport?.contains(event.target)) return;
      pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, screen: activeScreen?.id || '' };
    }, { passive: true });
    document.addEventListener('pointerup', event => {
      if (!pointerStart || pointerStart.id !== event.pointerId) return;
      const start = pointerStart;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      pointerStart = null;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const activeScreen = document.querySelector('.screen.active');
      // Accueil → Bibliothèque au glissement vers la gauche.
      if (start.screen === 'screen-home' && activeScreen?.id === 'screen-home' && dx < 0) {
        if (typeof allerLivres === 'function') void allerLivres();
        return;
      }
      if (activeScreen?.id !== 'screen-livres' || !viewport?.contains(event.target)) return;
      const current = $('hesedLibraryExperience')?.dataset.page || 'library';
      if (current === 'cards' && event.target.closest('.hesed-library-card')) {
        if (cards.length > 1) setPage(activeIndex + (dx < 0 ? 1 : -1));
        return;
      }
      if (current === 'library' && dx < 0) switchLibraryPage('cards');
      else if (current === 'cards' && dx > 0) switchLibraryPage('library');
    }, { passive: true });
    document.addEventListener('pointercancel', () => { pointerStart = null; }, { passive: true });
  }

  function uploadName(file, prefix) {
    const safe = String(file.name || 'fichier').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'fichier';
    return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_' + safe;
  }
  async function uploadAsset(file, kind) {
    const key = uploadName(file, kind === 'cover' ? 'hesed_card_cover' : 'hesed_card_file');
    if (local()) {
      const response = await fetch('/api/local-library-card-files/' + encodeURIComponent(key) + '?kind=' + kind, {
        method: 'PUT', headers: { 'Content-Type': file.type, 'X-Hesed-Local-Admin': 'true' }, body: file, cache: 'no-store'
      });
      const result = await parseResponse(response);
      return { url: result.url, key: result.key, size: result.size };
    }
    const token = String(session?.access_token || '').trim();
    if (!token) throw new Error('Reconnectez-vous avec un compte administrateur avant de téléverser.');
    const response = await fetch(R2_WORKER_URL.replace(/\/$/, '') + '/' + key, {
      method: 'PUT',
      headers: { 'Content-Type': file.type, Authorization: 'Bearer ' + token, apikey: SUPABASE_ANON_KEY },
      body: file, cache: 'no-store'
    });
    const body = await response.text().catch(() => '');
    if (!response.ok) throw new Error('Le stockage a refusé le fichier (HTTP ' + response.status + '). ' + body);
    return { url: R2_PUBLIC_URL.replace(/\/$/, '') + '/' + key, key, size: file.size };
  }
  async function deleteR2Asset(url) {
    if (local()) return;
    const publicBase = String(R2_PUBLIC_URL || '').replace(/\/$/, '') + '/';
    const value = String(url || '');
    if (!value.startsWith(publicBase)) return;
    const key = value.slice(publicBase.length).split('?')[0];
    if (!key) return;
    const route = key.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(R2_WORKER_URL.replace(/\/$/, '') + '/' + route, {
      method: 'DELETE', headers: apiHeaders({ Accept: 'application/json' }), cache: 'no-store'
    });
    if (!response.ok) throw new Error('Suppression du fichier R2 impossible (HTTP ' + response.status + ').');
  }
  function adminMessage(message, kind) {
    const node = $('hesedCardsAdminMessage');
    if (!node) return;
    node.textContent = message || '';
    node.className = 'form-msg' + (kind ? ' ' + kind : '');
  }
  function resetForm() {
    editingId = '';
    ['hesedCardTitleInput','hesedCardDescriptionInput','hesedCardSortInput'].forEach(id => { const node = $(id); if (node) node.value = id.endsWith('SortInput') ? '0' : ''; });
    ['hesedCardCoverInput','hesedCardFileInput'].forEach(id => { const node = $(id); if (node) node.value = ''; });
    const active = $('hesedCardPublishedInput'); if (active) active.checked = false;
    const preview = $('hesedCardCoverPreview'); if (preview) preview.innerHTML = '<span>Aperçu de la couverture</span>';
    const fileLabel = $('hesedCardFileLabel'); if (fileLabel) fileLabel.textContent = 'Aucun fichier sélectionné';
    const save = $('hesedCardSave'); if (save) save.textContent = 'Enregistrer la carte';
    const cancel = $('hesedCardCancel'); if (cancel) cancel.hidden = true;
    adminMessage('', '');
  }
  function editCard(card) {
    editingId = String(card.id);
    $('hesedCardTitleInput').value = card.title || '';
    $('hesedCardDescriptionInput').value = card.description || '';
    $('hesedCardSortInput').value = String(card.sort_order || 0);
    $('hesedCardPublishedInput').checked = card.status === 'published';
    const preview = $('hesedCardCoverPreview');
    preview.innerHTML = card.cover_url ? '<img src="' + esc(card.cover_url) + '" alt="Couverture actuelle">' : '<span>Aperçu de la couverture</span>';
    $('hesedCardFileLabel').textContent = card.file_name || 'Aucun fichier associé';
    $('hesedCardSave').textContent = 'Enregistrer les modifications';
    $('hesedCardCancel').hidden = false;
    adminMessage('Modification de « ' + card.title + ' ». Les fichiers actuels sont conservés si aucun nouveau fichier n’est choisi.', '');
    $('hesedCardTitleInput').focus();
  }
  async function fetchAdminCards() {
    const response = await fetch(local() ? '/api/admin/library-cards' : apiUrl(TABLE + '?select=*&order=sort_order.asc,updated_at.desc'), {
      headers: local() ? { 'X-Hesed-Local-Admin': 'true' } : apiHeaders({ Accept: 'application/json' }), cache: 'no-store'
    });
    const rows = await parseResponse(response);
    adminCards = Array.isArray(rows) ? rows : [];
    renderAdminCards();
  }
  function renderAdminCards() {
    const host = $('hesedCardsAdminList');
    const count = $('tabCountLibraryCards');
    if (count) count.textContent = String(adminCards.length);
    if (!host) return;
    host.replaceChildren();
    if (!adminCards.length) { host.innerHTML = '<div class="admin-empty">Aucune carte créée pour le moment.</div>'; return; }
    adminCards.forEach(card => {
      const item = document.createElement('article');
      item.className = 'hesed-card-admin-item';
      const image = document.createElement('img');
      image.src = safeHttpUrl(card.cover_url);
      image.alt = '';
      image.loading = 'lazy';
      const info = document.createElement('div');
      info.className = 'hesed-card-admin-info';
      const title = document.createElement('strong'); title.textContent = card.title;
      const meta = document.createElement('small'); meta.textContent = (card.status === 'published' ? 'Publiée' : card.status === 'archived' ? 'Archivée' : 'Brouillon') + ' · ' + formatSize(card.file_size);
      info.append(title, meta);
      const actions = document.createElement('div'); actions.className = 'hesed-card-admin-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'admin-btn ghost'; edit.textContent = 'Modifier'; edit.addEventListener('click', () => editCard(card));
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'admin-btn ghost'; toggle.textContent = card.status === 'published' ? 'Dépublier' : 'Publier';
      toggle.addEventListener('click', () => mutateCard(card.id, { status: card.status === 'published' ? 'draft' : 'published', published_at: card.status === 'published' ? null : (card.published_at || new Date().toISOString()), updated_at: new Date().toISOString() }));
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'admin-btn danger'; remove.textContent = 'Supprimer'; remove.addEventListener('click', () => deleteCard(card));
      actions.append(edit, toggle, remove);
      item.append(image, info, actions);
      host.appendChild(item);
    });
  }
  async function mutateCard(id, payload) {
    try {
      const response = await fetch(local() ? '/api/admin/library-cards/' + encodeURIComponent(id) : apiUrl(TABLE + '?id=eq.' + encodeURIComponent(id)), {
        method: 'PATCH',
        headers: local() ? { 'Content-Type': 'application/json', 'X-Hesed-Local-Admin': 'true' } : apiHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(payload), cache: 'no-store'
      });
      await parseResponse(response);
      await fetchAdminCards();
      await loadPublicCards(true);
      adminMessage('La carte a été mise à jour.', 'ok');
    } catch (error) { adminMessage('Mise à jour impossible : ' + error.message, 'err'); }
  }
  async function deleteCard(card) {
    if (!confirm('Supprimer définitivement la carte « ' + card.title + ' » ?')) return;
    try {
      const response = await fetch(local() ? '/api/admin/library-cards/' + encodeURIComponent(card.id) : apiUrl(TABLE + '?id=eq.' + encodeURIComponent(card.id)), {
        method: 'DELETE',
        headers: local() ? { 'X-Hesed-Local-Admin': 'true' } : apiHeaders(), cache: 'no-store'
      });
      await parseResponse(response);
      let storageWarning = '';
      if (!local()) {
        const cleanup = await Promise.allSettled([deleteR2Asset(card.cover_url), deleteR2Asset(card.file_url)]);
        if (cleanup.some(result => result.status === 'rejected')) storageWarning = ' Les fichiers de stockage seront à nettoyer séparément.';
      }
      await fetchAdminCards();
      await loadPublicCards(true);
      adminMessage('La carte a été supprimée.' + storageWarning, storageWarning ? 'err' : 'ok');
      if (editingId === String(card.id)) resetForm();
    } catch (error) { adminMessage('Suppression impossible : ' + error.message, 'err'); }
  }
  async function saveCard() {
    const title = $('hesedCardTitleInput')?.value.trim() || '';
    const description = $('hesedCardDescriptionInput')?.value.trim() || '';
    const sortOrder = Number($('hesedCardSortInput')?.value || 0);
    const coverFile = $('hesedCardCoverInput')?.files?.[0] || null;
    const file = $('hesedCardFileInput')?.files?.[0] || null;
    const publish = !!$('hesedCardPublishedInput')?.checked;
    if (title.length < 3 || title.length > 140) { adminMessage('Le titre doit contenir entre 3 et 140 caractères.', 'err'); return; }
    if (description.length > 1200) { adminMessage('La description ne peut pas dépasser 1 200 caractères.', 'err'); return; }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000000) { adminMessage('L’ordre doit être un entier positif.', 'err'); return; }
    if (!editingId && (!coverFile || !file)) { adminMessage('Ajoutez une couverture et le fichier à télécharger.', 'err'); return; }
    if (coverFile && (!COVER_TYPES.has(coverFile.type) || coverFile.size > MAX_COVER)) { adminMessage('Couverture invalide : JPG, PNG ou WEBP, 8 Mo maximum.', 'err'); return; }
    if (file && (!FILE_TYPES.has(file.type) || file.size > MAX_FILE)) { adminMessage('Fichier invalide : PDF, Office, ZIP ou image, 60 Mo maximum.', 'err'); return; }
    const save = $('hesedCardSave'); if (save) { save.disabled = true; save.textContent = 'Enregistrement…'; }
    try {
      const current = adminCards.find(card => String(card.id) === editingId);
      let cover = current ? { url: current.cover_url, key: current.cover_key } : null;
      let asset = current ? { url: current.file_url, key: current.file_key, size: current.file_size } : null;
      if (coverFile) cover = await uploadAsset(coverFile, 'cover');
      if (file) asset = await uploadAsset(file, 'file');
      if (!cover || !asset) throw new Error('La couverture et le fichier sont obligatoires.');
      const payload = {
        title, description: description || null,
        cover_url: cover.url, cover_key: cover.key || '',
        file_url: asset.url, file_key: asset.key || '',
        file_name: file ? file.name : current.file_name,
        file_type: file ? file.type : current.file_type,
        file_size: file ? asset.size : current.file_size,
        sort_order: sortOrder, status: publish ? 'published' : 'draft',
        published_at: publish ? (current?.published_at || new Date().toISOString()) : null,
        updated_at: new Date().toISOString()
      };
      let response;
      if (local()) {
        response = await fetch(editingId ? '/api/admin/library-cards/' + encodeURIComponent(editingId) : '/api/admin/library-cards', {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Hesed-Local-Admin': 'true' },
          body: JSON.stringify(payload), cache: 'no-store'
        });
      } else {
        if (!session?.id || session.role !== 'admin') throw new Error('Cette action est réservée aux administrateurs.');
        const endpoint = apiUrl(TABLE + (editingId ? '?id=eq.' + encodeURIComponent(editingId) : ''));
        response = await fetch(endpoint, {
          method: editingId ? 'PATCH' : 'POST',
          headers: apiHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify(editingId ? payload : { ...payload, created_by: session.id, published_at: publish ? new Date().toISOString() : null }),
          cache: 'no-store'
        });
      }
      await parseResponse(response);
      resetForm();
      await fetchAdminCards();
      await loadPublicCards(true);
      adminMessage(publish ? 'Carte enregistrée et publiée.' : 'Carte enregistrée en brouillon.', 'ok');
    } catch (error) {
      adminMessage('Enregistrement impossible : ' + error.message, 'err');
    } finally {
      if (save) { save.disabled = false; save.textContent = editingId ? 'Enregistrer les modifications' : 'Enregistrer la carte'; }
    }
  }
  function initializeAdmin() {
    if ($('hesedCardSave')?.dataset.bound) return;
    $('hesedCardSave')?.addEventListener('click', saveCard);
    $('hesedCardCancel')?.addEventListener('click', resetForm);
    $('hesedCardCoverInput')?.addEventListener('change', event => {
      const file = event.target.files?.[0]; const preview = $('hesedCardCoverPreview');
      if (!preview) return;
      if (!file) { preview.innerHTML = '<span>Aperçu de la couverture</span>'; return; }
      const url = URL.createObjectURL(file);
      preview.innerHTML = '<img src="' + url + '" alt="Aperçu de la couverture">';
    });
    $('hesedCardFileInput')?.addEventListener('change', event => {
      const file = event.target.files?.[0];
      if ($('hesedCardFileLabel')) $('hesedCardFileLabel').textContent = file ? file.name + ' · ' + formatSize(file.size) : 'Aucun fichier sélectionné';
    });
    if ($('hesedCardSave')) $('hesedCardSave').dataset.bound = '1';
  }
  async function openAdmin() {
    initializeAdmin();
    if (!local() && (!session || session.role !== 'admin')) { adminMessage('Accès réservé aux administrateurs.', 'err'); return; }
    try { await fetchAdminCards(); }
    catch (error) { adminMessage('Impossible de charger les cartes : ' + error.message, 'err'); }
  }
  function initialize() {
    const root = $('hesedLibraryExperience');
    if (!root || root.dataset.initialized) return;
    root.dataset.initialized = '1';
    let rememberedPage = 'library';
    try { rememberedPage = sessionStorage.getItem('hesed:library-inner-page') === 'cards' ? 'cards' : 'library'; } catch (_) {}
    root.querySelectorAll('[data-hesed-library-tab]').forEach(tab => tab.addEventListener('click', () => switchLibraryPage(tab.dataset.hesedLibraryTab)));
    $('hesedCardsPrevious')?.addEventListener('click', () => setPage(activeIndex - 1));
    $('hesedCardsNext')?.addEventListener('click', () => setPage(activeIndex + 1));
    initSwipe();
    if (rememberedPage === 'cards') switchLibraryPage('cards');
    document.addEventListener('click', event => {
      if (event.target.closest('.hesed-library-card-menu-wrap')) return;
      document.querySelectorAll('.hesed-library-card-menu').forEach(menu => { menu.hidden = true; });
      document.querySelectorAll('.hesed-library-card-menu-button').forEach(button => button.setAttribute('aria-expanded', 'false'));
    });
    renderCarousel();
    document.querySelector('.admin-tab[data-tab="library-cards"]')?.addEventListener('click', openAdmin);
    window.addEventListener('aurore:user-connected', () => { if ($('adminDetail')?.style.display === 'block' && document.querySelector('.admin-tab[data-tab="library-cards"]')?.classList.contains('active')) openAdmin(); });
  }

  window.HesedLibraryCards = { refresh: () => loadPublicCards(true), show: switchLibraryPage };
  window.HesedLibraryCardsAdminOpen = openAdmin;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
