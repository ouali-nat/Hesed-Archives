/* Hesed — espace Cartes : galerie masonry publique et publication administrateur. */
(function () {
  'use strict';

  const TABLE = 'hesed_library_cards';
  const MAX_IMAGE = 8 * 1024 * 1024;
  const MAX_IMAGES_PER_BATCH = 10;
  const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const local = () => window.HES_LOCAL_PREVIEW === true;
  let cards = [];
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
  function groupCardSlides(rows) {
    const groups = new Map();
    (Array.isArray(rows) ? rows : []).forEach(slide => {
      const createdAt = String(slide.created_at || '').trim();
      const titleMatch = String(slide.title || '').match(/\s+\((\d+)\/(\d+)\)$/);
      const baseTitle = titleMatch ? String(slide.title).slice(0, titleMatch.index).trim() : String(slide.title || '').trim();
      // Une sélection multiple est enregistrée avec le même created_at pour
      // toutes ses diapositives. L'ancien suffixe (1/n) reste reconnu en secours.
      const key = createdAt
        ? 'batch:' + createdAt
        : titleMatch
          ? 'legacy:' + baseTitle + '|' + titleMatch[2] + '|' + String(slide.description || '')
          : 'solo:' + String(slide.id || Math.random());
      if (!groups.has(key)) groups.set(key, { id: key, slides: [], created_at: createdAt });
      groups.get(key).slides.push(slide);
    });
    return Array.from(groups.values()).map(group => {
      group.slides.sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
      const first = group.slides[0] || {};
      const suffix = String(first.title || '').match(/\s+\((\d+)\/(\d+)\)$/);
      group.title = suffix ? String(first.title).slice(0, suffix.index).trim() : String(first.title || '').trim();
      group.description = String(first.description || '').trim();
      return group;
    });
  }

  function renderCarousel() {
    const host = $('hesedCardsCarousel');
    const counter = $('hesedCardsCounter');
    if (!host) return;
    host.replaceChildren();
    const collections = groupCardSlides(cards);
    if (counter) counter.textContent = collections.length ? `${collections.length} carte${collections.length > 1 ? 's' : ''}` : '';
    if (!collections.length) {
      const empty = document.createElement('div');
      empty.className = 'hesed-cards-empty';
      empty.innerHTML = '<span class="hesed-cards-empty-icon" aria-hidden="true">▤</span><strong>Aucune carte disponible pour le moment</strong><p>Les nouvelles cartes publiées apparaîtront ici.</p>';
      host.appendChild(empty);
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'hesed-cards-masonry';
    grid.setAttribute('aria-label', 'Galerie des cartes disponibles');
    collections.forEach((collection, absoluteIndex) => {
      const article = document.createElement('article');
      article.className = 'hesed-library-card ad-slot-card';
      article.style.setProperty('--hesed-card-index', String(absoluteIndex));
      article.setAttribute('aria-roledescription', collection.slides.length > 1 ? 'carrousel d’images' : 'image de la galerie');
      const media = document.createElement('div');
      media.className = 'hesed-library-card-media ad-media hesed-card-carousel-stage is-loading';
      media.setAttribute('aria-busy', 'true');
      const loading = document.createElement('div');
      loading.className = 'hesed-card-loading';
      loading.setAttribute('aria-hidden', 'true');
      loading.innerHTML = '<span class="hesed-card-loading-shimmer"></span><span class="hesed-card-loading-label">Chargement de la carte…</span>';
      const image = document.createElement('img');
      image.hidden = true;
      image.className = 'hesed-library-card-cover ad-slot-image';
      image.alt = collection.title || 'Image de la bibliothèque Hesed';
      image.loading = absoluteIndex < 4 ? 'eager' : 'lazy';
      image.decoding = 'async';
      image.draggable = false;
      let activeSlide = 0;
      let navigationToken = 0;
      let swipeStart = null;
      const menuWrap = document.createElement('div');
      menuWrap.className = 'hesed-library-card-menu-wrap';
      const menuButton = document.createElement('button');
      menuButton.type = 'button';
      menuButton.className = 'hesed-library-card-menu-button';
      menuButton.setAttribute('aria-label', 'Options de ' + (collection.title || 'cette carte'));
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';
      const menu = document.createElement('div');
      menu.className = 'hesed-library-card-menu';
      menu.hidden = true;
      const download = document.createElement('button');
      download.type = 'button';
      download.innerHTML = '<span aria-hidden="true">↓</span> Télécharger';
      download.addEventListener('click', () => {
        menu.hidden = true;
        menuButton.setAttribute('aria-expanded', 'false');
        downloadCard(collection.slides[activeSlide], download);
      });
      menu.appendChild(download);
      menuButton.addEventListener('click', event => {
        event.stopPropagation();
        const opening = menu.hidden;
        document.querySelectorAll('.hesed-library-card-menu').forEach(other => { other.hidden = true; });
        menu.hidden = !opening;
        menuButton.setAttribute('aria-expanded', String(opening));
      });
      menuWrap.append(menuButton, menu);
      media.append(loading, image, menuWrap);

      const dots = document.createElement('div');
      dots.className = 'hesed-card-carousel-dots';
      dots.setAttribute('role', 'group');
      dots.setAttribute('aria-label', 'Progression des images');
      const dotButtons = collection.slides.length > 1 ? collection.slides.map((_, index) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = index === 0 ? 'is-active' : '';
        dot.setAttribute('aria-label', 'Afficher l’image ' + (index + 1) + ' sur ' + collection.slides.length);
        dot.setAttribute('aria-current', index === 0 ? 'true' : 'false');
        dot.addEventListener('click', () => void showSlide(index));
        dots.appendChild(dot);
        return dot;
      }) : [];
      if (!dotButtons.length) dots.hidden = true;

      function showFallback() {
        image.hidden = true;
        media.classList.remove('is-loading');
        media.setAttribute('aria-busy', 'false');
        loading.remove();
        media.classList.add('is-image-unavailable');
        let fallback = media.querySelector('.hesed-card-image-fallback');
        if (!fallback) {
          fallback = document.createElement('div');
          fallback.className = 'hesed-card-image-fallback';
          fallback.setAttribute('role', 'status');
          fallback.innerHTML = '<span aria-hidden="true">▧</span><strong>Image indisponible</strong><small>Le fichier source n’a pas pu être chargé.</small>';
          media.appendChild(fallback);
        }
      }
      image.addEventListener('error', showFallback);
      image.addEventListener('load', () => {
        image.hidden = false;
        media.classList.remove('is-loading', 'is-image-unavailable');
        media.setAttribute('aria-busy', 'false');
        loading.remove();
        media.querySelector('.hesed-card-image-fallback')?.remove();
      });

      async function showSlide(index) {
        if (collection.slides.length < 2) return;
        const nextIndex = (index + collection.slides.length) % collection.slides.length;
        if (nextIndex === activeSlide) return;
        const token = ++navigationToken;
        const nextSlide = collection.slides[nextIndex];
        const nextUrl = safeHttpUrl(nextSlide.cover_url);
        if (!nextUrl) return;
        const preload = new Image();
        preload.decoding = 'async';
        preload.src = nextUrl;
        try {
          if (typeof preload.decode === 'function') await preload.decode();
          else await new Promise((resolve, reject) => {
            if (preload.complete && preload.naturalWidth > 0) { resolve(); return; }
            preload.onload = resolve;
            preload.onerror = () => reject(new Error('Image indisponible'));
          });
        } catch (error) {
          if (token === navigationToken) console.warn('[Hesed Cartes] diapositive indisponible; image actuelle conservée.', error);
          return;
        }
        if (token !== navigationToken) return;
        activeSlide = nextIndex;
        image.src = nextUrl;
        image.alt = nextSlide.title || collection.title || 'Image de la bibliothèque Hesed';
        menuButton.setAttribute('aria-label', 'Options de ' + (nextSlide.title || collection.title || 'cette carte'));
        dotButtons.forEach((dot, dotIndex) => {
          const active = dotIndex === activeSlide;
          dot.classList.toggle('is-active', active);
          dot.setAttribute('aria-current', String(active));
        });
        article.setAttribute('aria-label', (collection.title || 'Carte Hesed') + ' — image ' + (activeSlide + 1) + ' sur ' + collection.slides.length);
      }

      media.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (event.target.closest('button,a,[data-no-carousel-swipe]')) return;
        swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
      }, { passive: true });
      media.addEventListener('pointerup', event => {
        if (!swipeStart || swipeStart.id !== event.pointerId) return;
        const dx = event.clientX - swipeStart.x;
        const dy = event.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) < 38 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
        void showSlide(activeSlide + (dx < 0 ? 1 : -1));
      }, { passive: true });
      media.addEventListener('pointercancel', () => { swipeStart = null; }, { passive: true });

      const firstSlide = collection.slides[0];
      image.src = safeHttpUrl(firstSlide.cover_url);
      image.alt = firstSlide.title || collection.title || 'Image de la bibliothèque Hesed';
      const body = document.createElement('div');
      body.className = 'hesed-library-card-body ad-content';
      if (collection.title || collection.description) {
        if (collection.title) {
          const title = document.createElement('h3');
          title.className = 'hesed-library-card-title ad-title';
          title.textContent = collection.title;
          body.appendChild(title);
        }
        if (collection.description) {
          const description = document.createElement('p');
          description.className = 'hesed-library-card-description ad-description';
          description.textContent = collection.description;
          body.appendChild(description);
        }
      }
      article.append(media);
      if (!dots.hidden) article.appendChild(dots);
      if (body.childElementCount) article.appendChild(body);
      grid.appendChild(article);
    });
    host.appendChild(grid);
  }
  async function loadPublicCards(force) {
    if (loadingPublic && !force) return loadingPublic;
    if (loadedPublic && !force) return cards;
    loadingPublic = (async () => {
      try {
        const response = await fetch(local() ? '/api/library-cards' : apiUrl(TABLE + '?select=id,title,description,cover_url,file_url,file_name,file_type,file_size,sort_order,published_at,created_at&status=eq.published&order=sort_order.asc,published_at.desc'), {
          headers: local() ? {} : { ...apiHeaders(), Accept: 'application/json' }, cache: 'no-store'
        });
        const rows = await parseResponse(response);
        cards = Array.isArray(rows) ? rows.filter(row => safeHttpUrl(row.cover_url) && safeHttpUrl(row.file_url)) : [];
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

  function updateCardDownloadToast(state, card, detail) {
    const box = $('downloadProgressToast');
    if (!box) return;
    const title = $('downloadProgressTitle');
    const name = $('downloadProgressName');
    const percent = $('downloadProgressPercent');
    const bar = $('downloadProgressBar');
    const info = $('downloadProgressDetail');
    if (title) title.textContent = state === 'success' ? 'Téléchargement terminé' : state === 'error' ? 'Téléchargement impossible' : 'Téléchargement en cours…';
    if (name) name.textContent = card.title || card.file_name || 'Carte Hesed';
    if (percent) percent.textContent = state === 'success' ? '100%' : state === 'error' ? '—' : '…';
    if (bar) bar.style.width = state === 'success' ? '100%' : state === 'error' ? '0%' : '42%';
    if (info) info.textContent = detail || (state === 'success' ? 'Votre image est prête dans les téléchargements.' : state === 'error' ? 'Vérifiez votre connexion puis réessayez.' : 'Préparation du fichier…');
    box.classList.remove('is-success', 'is-error', 'is-indeterminate', 'is-annule');
    if (state === 'success') box.classList.add('is-success');
    else if (state === 'error') box.classList.add('is-error');
    else box.classList.add('is-indeterminate');
    box.style.display = 'block';
    if (box._hesedCardsTimer) clearTimeout(box._hesedCardsTimer);
    if (state !== 'loading') box._hesedCardsTimer = setTimeout(() => { box.style.display = 'none'; }, state === 'success' ? 4200 : 5000);
  }

  async function downloadCard(card, button) {
    const url = safeHttpUrl(card.file_url);
    if (!url) { notify('Le lien de téléchargement de cette carte est invalide.', 'error'); return; }
    if (button) { button.disabled = true; button.innerHTML = '<span class="hesed-card-download-spinner" aria-hidden="true"></span> Préparation…'; }
    updateCardDownloadToast('loading', card);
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
      updateCardDownloadToast('success', card, 'Image enregistrée dans les téléchargements de votre appareil.');
      notify('Téléchargement lancé : ' + (card.file_name || card.title), 'success');
    } catch (error) {
      console.warn('[Hesed Cartes] téléchargement direct impossible', error);
      updateCardDownloadToast('error', card, 'Le téléchargement direct a échoué. Vous pouvez ouvrir le fichier.');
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
    const libraryScreen = $('screen-livres');
    const viewport = $('hesedLibraryPages');
    if (!libraryScreen || !viewport) return;
    // Dans l’écran Bibliothèque, un geste horizontal commute entre rayons et cartes.
    // Aucun geste de la page d’accueil ne détourne le contenu vers la bibliothèque.
    document.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target.closest('button,a,input,textarea,select,[contenteditable="true"],.ad-slot,.hesed-card-carousel-stage,.hesed-cards-masonry,#hesedCardsCarousel,[data-no-library-swipe]')) return;
      const activeScreen = document.querySelector('.screen.active');
      const libraryExperience = $('hesedLibraryExperience');
      // Le balayage entre les onglets ne fonctionne que depuis la page Rayons.
      // Les cartes gardent ainsi la priorité absolue sur leur propre carrousel tactile.
      if (activeScreen?.id !== 'screen-livres' || libraryExperience?.dataset.page !== 'library' || !viewport?.contains(event.target)) return;
      pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, screen: activeScreen.id };
    }, { passive: true });
    document.addEventListener('pointerup', event => {
      if (!pointerStart || pointerStart.id !== event.pointerId) return;
      const start = pointerStart;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      pointerStart = null;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const activeScreen = document.querySelector('.screen.active');
      // Le geste horizontal commute les deux espaces dans l’écran Bibliothèque.
      if (activeScreen?.id !== 'screen-livres' || !viewport?.contains(event.target)) return;
      const current = $('hesedLibraryExperience')?.dataset.page || 'library';
      if (current !== 'library') return;
      if (dx < 0) switchLibraryPage('cards');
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
  function clearImagePreview() {
    const host = $('hesedCardImagesPreview');
    if (!host) return;
    host.querySelectorAll('img[data-object-url]').forEach(image => URL.revokeObjectURL(image.dataset.objectUrl));
    host.replaceChildren();
  }
  function resetForm() {
    editingId = '';
    ['hesedCardTitleInput','hesedCardDescriptionInput','hesedCardSortInput'].forEach(id => { const node = $(id); if (node) node.value = id.endsWith('SortInput') ? '0' : ''; });
    const images = $('hesedCardImagesInput'); if (images) images.value = '';
    const label = $('hesedCardImagesLabel'); if (label) label.textContent = 'Sélectionnez jusqu’à 10 images (JPG, PNG, WEBP ou GIF · 8 Mo maximum par image). Chaque image devient une diapositive téléchargeable.';
    clearImagePreview();
    const active = $('hesedCardPublishedInput'); if (active) active.checked = false;
    const save = $('hesedCardSave'); if (save) save.textContent = 'Publier les images';
    const cancel = $('hesedCardCancel'); if (cancel) cancel.hidden = true;
    adminMessage('', '');
  }
  function editCard(card) {
    editingId = String(card.id);
    $('hesedCardTitleInput').value = card.title || '';
    $('hesedCardDescriptionInput').value = card.description || '';
    $('hesedCardSortInput').value = String(card.sort_order || 0);
    $('hesedCardPublishedInput').checked = card.status === 'published';
    const label = $('hesedCardImagesLabel');
    if (label) label.textContent = 'Image actuelle conservée. Sélectionnez une seule image si vous souhaitez la remplacer.';
    const preview = $('hesedCardImagesPreview');
    if (preview) {
      clearImagePreview();
      const image = document.createElement('img');
      image.src = safeHttpUrl(card.cover_url);
      image.alt = 'Image actuelle';
      preview.appendChild(image);
    }
    $('hesedCardSave').textContent = 'Enregistrer les modifications';
    $('hesedCardCancel').hidden = false;
    adminMessage('Modification de « ' + card.title + ' ». L’image actuelle est conservée si vous ne choisissez pas de remplacement.', '');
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
        const cleanup = await Promise.allSettled([...new Set([card.cover_url, card.file_url])].map(deleteR2Asset));
        if (cleanup.some(result => result.status === 'rejected')) storageWarning = ' Les fichiers de stockage seront à nettoyer séparément.';
      }
      await fetchAdminCards();
      await loadPublicCards(true);
      adminMessage('La carte a été supprimée.' + storageWarning, storageWarning ? 'err' : 'ok');
      if (editingId === String(card.id)) resetForm();
    } catch (error) { adminMessage('Suppression impossible : ' + error.message, 'err'); }
  }
  function titleFromImage(file, sharedTitle, index, total) {
    const stem = String(file.name || 'Image').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const base = sharedTitle || stem || ('Carte ' + (index + 1));
    const title = total > 1 && sharedTitle ? base + ' (' + (index + 1) + '/' + total + ')' : base;
    return title.slice(0, 140).length >= 3 ? title.slice(0, 140) : ('Carte ' + title).slice(0, 140);
  }
  async function saveCard() {
    const sharedTitle = $('hesedCardTitleInput')?.value.trim() || '';
    const description = $('hesedCardDescriptionInput')?.value.trim() || '';
    const sortOrder = Number($('hesedCardSortInput')?.value || 0);
    const files = Array.from($('hesedCardImagesInput')?.files || []);
    const publish = !!$('hesedCardPublishedInput')?.checked;
    const wasEditing = !!editingId;
    if (sharedTitle.length > 140) { adminMessage('Le titre ne peut pas dépasser 140 caractères.', 'err'); return; }
    if (description.length > 1200) { adminMessage('La description ne peut pas dépasser 1 200 caractères.', 'err'); return; }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000000) { adminMessage('L’ordre doit être un entier positif.', 'err'); return; }
    if (!wasEditing && !files.length) { adminMessage('Sélectionnez au moins une image pour créer le carrousel.', 'err'); return; }
    if (files.length > MAX_IMAGES_PER_BATCH) { adminMessage('Vous pouvez sélectionner 10 images maximum par envoi, comme pour les publicités.', 'err'); return; }
    if (wasEditing && files.length > 1) { adminMessage('Pour modifier une diapositive existante, choisissez une seule image. Pour ajouter plusieurs diapositives, créez un nouvel envoi.', 'err'); return; }
    for (const file of files) {
      if (!IMAGE_TYPES.has(file.type) || file.size < 1 || file.size > MAX_IMAGE) {
        adminMessage('Format invalide pour « ' + file.name + ' ». Utilisez JPG, PNG, WEBP ou GIF, 8 Mo maximum par image.', 'err');
        return;
      }
    }
    if (files.length && sortOrder + files.length - 1 > 1000000) { adminMessage('La sélection dépasse la limite de l’ordre de présentation.', 'err'); return; }

    const save = $('hesedCardSave');
    if (save) { save.disabled = true; save.textContent = files.length > 1 ? 'Envoi des ' + files.length + ' images…' : 'Enregistrement…'; }
    try {
      const current = adminCards.find(card => String(card.id) === editingId);
      let payloads = [];
      if (wasEditing) {
        let asset = current ? { url: current.file_url, key: current.file_key, size: current.file_size } : null;
        if (files[0]) asset = await uploadAsset(files[0], 'cover');
        if (!asset) throw new Error('Image actuelle introuvable. Sélectionnez une image de remplacement.');
        const file = files[0];
        const imageTitle = file ? titleFromImage(file, sharedTitle, 0, 1) : (sharedTitle || current.title);
        payloads = [{
          title: imageTitle, description: description || null,
          cover_url: asset.url, cover_key: asset.key || '',
          file_url: asset.url, file_key: asset.key || '',
          file_name: file ? file.name : current.file_name,
          file_type: file ? file.type : current.file_type,
          file_size: file ? asset.size : current.file_size,
          sort_order: sortOrder, status: publish ? 'published' : 'draft',
          published_at: publish ? (current?.published_at || new Date().toISOString()) : null,
          updated_at: new Date().toISOString()
        }];
      } else {
        // Chaque image sélectionnée est une diapositive ET le fichier téléchargé.
        // La même ressource alimente l’image du carrousel et son action Télécharger.
        const assets = await Promise.all(files.map(file => uploadAsset(file, 'cover')));
        const now = new Date().toISOString();
        payloads = files.map((file, index) => {
          const asset = assets[index];
          const title = titleFromImage(file, sharedTitle, index, files.length);
          return {
            title, description: description || null,
            cover_url: asset.url, cover_key: asset.key || '',
            file_url: asset.url, file_key: asset.key || '',
            file_name: file.name, file_type: file.type, file_size: asset.size,
            sort_order: sortOrder + index,
            status: publish ? 'published' : 'draft',
            published_at: publish ? now : null,
            created_by: session?.id,
            created_at: now, updated_at: now
          };
        });
      }

      const response = await fetch(local()
        ? (wasEditing ? '/api/admin/library-cards/' + encodeURIComponent(editingId) : '/api/admin/library-cards')
        : apiUrl(TABLE + (wasEditing ? '?id=eq.' + encodeURIComponent(editingId) : '')), {
        method: wasEditing ? 'PATCH' : 'POST',
        headers: local()
          ? { 'Content-Type': 'application/json', 'X-Hesed-Local-Admin': 'true' }
          : apiHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(wasEditing ? payloads[0] : payloads),
        cache: 'no-store'
      });
      await parseResponse(response);
      const savedCount = wasEditing ? 1 : payloads.length;
      resetForm();
      await fetchAdminCards();
      await loadPublicCards(true);
      adminMessage(savedCount + ' image' + (savedCount > 1 ? 's' : '') + ' enregistrée' + (savedCount > 1 ? 's' : '') + (publish ? ' et publiée' + (savedCount > 1 ? 's' : '') + ' dans le carrousel.' : ' en brouillon.'), 'ok');
    } catch (error) {
      adminMessage('Enregistrement impossible : ' + error.message, 'err');
    } finally {
      if (save) { save.disabled = false; save.textContent = editingId ? 'Enregistrer les modifications' : 'Publier les images'; }
    }
  }
  function initializeAdmin() {
    if ($('hesedCardSave')?.dataset.bound) return;
    $('hesedCardSave')?.addEventListener('click', saveCard);
    $('hesedCardCancel')?.addEventListener('click', resetForm);
    $('hesedCardImagesInput')?.addEventListener('change', event => {
      const files = Array.from(event.target.files || []);
      const label = $('hesedCardImagesLabel');
      clearImagePreview();
      if (label) label.textContent = files.length
        ? files.length + ' image' + (files.length > 1 ? 's' : '') + ' sélectionnée' + (files.length > 1 ? 's' : '') + ' · ' + formatSize(files.reduce((sum, file) => sum + file.size, 0))
        : 'Sélectionnez jusqu’à 10 images (JPG, PNG, WEBP ou GIF · 8 Mo maximum par image). Chaque image devient une diapositive téléchargeable.';
      const preview = $('hesedCardImagesPreview');
      if (!preview) return;
      files.slice(0, MAX_IMAGES_PER_BATCH).forEach(file => {
        const item = document.createElement('div');
        item.className = 'hesed-card-selected-image';
        const image = document.createElement('img');
        const url = URL.createObjectURL(file);
        image.src = url; image.alt = file.name; image.dataset.objectUrl = url;
        const name = document.createElement('span'); name.textContent = file.name;
        item.append(image, name); preview.appendChild(item);
      });
      if (files.length > MAX_IMAGES_PER_BATCH) adminMessage('10 images maximum par envoi.', 'err');
      else if (files.some(file => !IMAGE_TYPES.has(file.type) || file.size > MAX_IMAGE)) adminMessage('Une image ne respecte pas les formats ou la limite de 8 Mo.', 'err');
      else adminMessage('', '');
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
    document.querySelectorAll('[data-hesed-home-tab="home"], [data-hesed-library-home]').forEach(button => {
      button.addEventListener('click', () => {
        if (typeof window.afficherEcran === 'function') window.afficherEcran('screen-home');
        else document.getElementById('screen-home')?.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    document.querySelectorAll('[data-hesed-home-library-tab]').forEach(tab => {
      tab.addEventListener('click', () => {
        const page = tab.dataset.hesedHomeLibraryTab === 'cards' ? 'cards' : 'library';
        document.getElementById('btnLivres')?.click();
        switchLibraryPage(page);
        document.querySelectorAll('[data-hesed-home-library-tab]').forEach(button => {
          const selected = button.dataset.hesedHomeLibraryTab === page;
          button.classList.toggle('is-active', selected);
          button.setAttribute('aria-selected', String(selected));
        });
      });
    });
    initSwipe();
    if (rememberedPage === 'cards') switchLibraryPage('cards');
    document.addEventListener('click', event => {
      if (event.target.closest('.hesed-library-card-menu-wrap')) return;
      document.querySelectorAll('.hesed-library-card-menu').forEach(menu => { menu.hidden = true; });
      document.querySelectorAll('.hesed-library-card-menu-button').forEach(button => button.setAttribute('aria-expanded', 'false'));
    });
    renderCarousel();
    // Les rayons sont chargés uniquement lorsque l’utilisateur ouvre Bibliothèque.
    document.querySelector('.admin-tab[data-tab="library-cards"]')?.addEventListener('click', openAdmin);
    window.addEventListener('aurore:user-connected', () => { if ($('adminDetail')?.style.display === 'block' && document.querySelector('.admin-tab[data-tab="library-cards"]')?.classList.contains('active')) openAdmin(); });
  }

  window.HesedLibraryCards = { refresh: () => loadPublicCards(true), show: switchLibraryPage };
  window.HesedLibraryCardsAdminOpen = openAdmin;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
