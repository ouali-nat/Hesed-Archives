(function () {
  'use strict';
  if (window.__hesedPdfEnhancementsReady) return;
  window.__hesedPdfEnhancementsReady = true;

  var RECENTS_KEY = 'aurore_pdf_recents_v1';
  var RECENTS_VIEW_KEY = 'hesed_pdf_recents_view_v1';
  var BOOKMARKS_PREFIX = 'hesed_pdf_bookmarks_v1:';
  var LONG_PRESS_MS = 560;
  var MOVE_CANCEL_PX = 14;
  var pressTimer = null;
  var pressedPointerId = null;
  var pressStartX = 0;
  var pressStartY = 0;
  var longPressFired = false;
  var ignorePageClickUntil = 0;
  var activeBookmarkDocumentKey = null;
  var activeBookmarkPage = 1;

  function currentDocument() {
    try { return typeof DOC_EN_LECTURE !== 'undefined' ? DOC_EN_LECTURE : null; }
    catch (e) { return null; }
  }
  function currentPdf() {
    try { return typeof PDF_EN_COURS !== 'undefined' ? PDF_EN_COURS : null; }
    catch (e) { return null; }
  }
  function currentPage() {
    try { return Math.max(1, Number(PDF_PAGE_ACTUELLE) || 1); }
    catch (e) { return 1; }
  }
  function currentUserKey() {
    try {
      if (typeof session !== 'undefined' && session && session.id) return String(session.id);
    } catch (e) {}
    return 'anonymous-device';
  }
  function documentKey(doc) {
    if (!doc) return '';
    var key = doc.privateDocumentId || doc.id;
    if (key == null || key === '') key = (doc.Titre || 'document') + '|' + (doc.Fichier_url || '');
    return String(key);
  }
  function bookmarkStorageKey() { return BOOKMARKS_PREFIX + currentUserKey(); }
  function readBookmarkStore() {
    try {
      var parsed = JSON.parse(localStorage.getItem(bookmarkStorageKey()) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) { return {}; }
  }
  function writeBookmarkStore(store) {
    try { localStorage.setItem(bookmarkStorageKey(), JSON.stringify(store)); return true; }
    catch (e) { return false; }
  }
  function bookmarksFor(key) {
    var store = readBookmarkStore();
    var list = Array.isArray(store[key]) ? store[key] : [];
    return list.filter(function (item) {
      return item && Number.isInteger(Number(item.page)) && Number(item.page) > 0;
    }).sort(function (a, b) { return Number(a.page) - Number(b.page); });
  }
  function totalPages() {
    var pdf = currentPdf();
    return pdf ? Math.max(1, Number(pdf.numPages) || 1) : 0;
  }

  var dialog = null;
  function buildBookmarkDialog() {
    if (dialog) return dialog;
    var root = document.createElement('div');
    root.className = 'hesed-bookmark-overlay';
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML =
      '<section class="hesed-bookmark-dialog" role="dialog" aria-modal="true" aria-labelledby="hesedBookmarkTitle">' +
        '<header class="hesed-bookmark-header">' +
          '<div class="hesed-bookmark-heading"><span>REPÈRES DE LECTURE</span><h2 id="hesedBookmarkTitle">Signets</h2><p class="hesed-bookmark-document"></p></div>' +
          '<button class="hesed-bookmark-close" type="button" aria-label="Fermer">×</button>' +
        '</header>' +
        '<div class="hesed-bookmark-current"><div><span>Position actuelle</span><strong class="hesed-bookmark-current-page">—</strong></div><button class="hesed-bookmark-add-current" type="button" aria-label="Ajouter un signet à la page actuelle">+ Signeter</button></div>' +
        '<div class="hesed-bookmark-list-section"><div class="hesed-bookmark-list-heading"><h3>Mes repères</h3><span class="hesed-bookmark-count">0</span></div><div class="hesed-bookmark-list-tools"><label class="hesed-bookmark-sort-label" for="hesedBookmarkSort">Trier</label><select class="hesed-bookmark-sort" id="hesedBookmarkSort"><option value="page">Pages</option><option value="name">A → Z</option></select></div><div class="hesed-bookmark-list" aria-live="polite"></div></div>' +
        '<form class="hesed-bookmark-form"><div class="hesed-bookmark-form-title">Nouveau repère</div><div class="hesed-bookmark-form-fields"><input aria-label="Nom du signet" class="hesed-bookmark-name-input" id="hesedBookmarkNameInput" type="text" maxlength="80" placeholder="Nom du signet · ex. Définition" required><div class="hesed-bookmark-form-row"><input aria-label="Numéro de page" id="hesedBookmarkPageInput" type="number" inputmode="numeric" min="1" step="1" placeholder="Page" required><button class="hesed-bookmark-submit" type="submit">Ajouter</button></div></div><p class="hesed-bookmark-message" role="status" aria-live="polite"></p></form>' +
      '</section>';
    var readerOverlay = document.getElementById('pdfViewerOverlay');
    (readerOverlay || document.body).appendChild(root);
    root.querySelector('.hesed-bookmark-close').addEventListener('click', closeBookmarkDialog);
    root.addEventListener('click', function (event) {
      if (event.target === root) closeBookmarkDialog();
    });
    root.querySelector('.hesed-bookmark-add-current').addEventListener('click', function () {
      var page = activeBookmarkPage || currentPage();
      var nameField = root.querySelector('#hesedBookmarkNameInput');
      var proposedName = nameField && nameField.value.trim();
      if (!proposedName) proposedName = 'Page ' + page;
      if (nameField) nameField.value = proposedName;
      addBookmark(page, proposedName);
    });
    root.querySelector('.hesed-bookmark-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = root.querySelector('#hesedBookmarkPageInput');
      var nameInput = root.querySelector('#hesedBookmarkNameInput');
      addBookmark(Number(input.value), nameInput.value);
    });
    root.querySelector('#hesedBookmarkSort').addEventListener('change', renderBookmarkList);
    document.addEventListener('keydown', function (event) {
      if (!dialog || dialog.hidden || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeBookmarkDialog();
    }, true);
    dialog = root;
    return dialog;
  }

  function setBookmarkMessage(message, isError) {
    if (!dialog) return;
    var element = dialog.querySelector('.hesed-bookmark-message');
    element.textContent = message || '';
    element.classList.toggle('is-error', !!isError);
  }

  function renderBookmarkList() {
    if (!dialog || !activeBookmarkDocumentKey) return;
    var listElement = dialog.querySelector('.hesed-bookmark-list');
    var countElement = dialog.querySelector('.hesed-bookmark-count');
    var entries = bookmarksFor(activeBookmarkDocumentKey);
    var sortMode = dialog.querySelector('#hesedBookmarkSort').value || 'page';
    if (sortMode === 'name') {
      entries.sort(function (a, b) {
        return String(a.name || ('Page ' + a.page)).localeCompare(String(b.name || ('Page ' + b.page)), 'fr', { sensitivity: 'base', numeric: true });
      });
    } else {
      entries.sort(function (a, b) { return Number(a.page) - Number(b.page); });
    }
    listElement.replaceChildren();
    countElement.textContent = String(entries.length);
    if (!entries.length) {
      var empty = document.createElement('p');
      empty.className = 'hesed-bookmark-empty';
      empty.textContent = 'Aucun signet pour ce document. Ajoutez une page pour la retrouver rapidement.';
      listElement.appendChild(empty);
      return;
    }
    entries.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'hesed-bookmark-row';
      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'hesed-bookmark-go';
      go.innerHTML = '<span class="hesed-bookmark-page-mark"></span><span class="hesed-bookmark-page-copy"><strong></strong><small>Aller à cette page</small></span>';
      go.querySelector('strong').textContent = item.name || ('Page ' + Number(item.page));
      go.querySelector('small').textContent = 'Page ' + Number(item.page) + ' · Aller à cette page';
      go.addEventListener('click', function () { navigateToPage(Number(item.page)); });
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'hesed-bookmark-remove';
      remove.setAttribute('aria-label', 'Supprimer le signet « ' + (item.name || ('Page ' + Number(item.page))) + ' »');
      remove.title = 'Supprimer ce signet';
      remove.textContent = '×';
      remove.addEventListener('click', function () { removeBookmark(Number(item.page)); });
      row.append(go, remove);
      listElement.appendChild(row);
    });
  }

  function openBookmarkDialog(page) {
    var doc = currentDocument();
    var total = totalPages();
    if (!doc || !total) return;
    activeBookmarkDocumentKey = documentKey(doc);
    activeBookmarkPage = page;
    var root = buildBookmarkDialog();
    root.querySelector('.hesed-bookmark-document').textContent = doc.Titre || 'Document PDF';
    root.querySelector('.hesed-bookmark-current-page').textContent = 'Page ' + page + ' / ' + total;
    var input = root.querySelector('#hesedBookmarkPageInput');
    input.max = String(total);
    input.value = String(page);
    root.querySelector('#hesedBookmarkNameInput').value = '';
    root.querySelector('#hesedBookmarkSort').value = 'page';
    setBookmarkMessage('', false);
    renderBookmarkList();
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(function () { root.querySelector('.hesed-bookmark-close').focus(); });
  }

  function closeBookmarkDialog() {
    if (!dialog || dialog.hidden) return;
    dialog.hidden = true;
    dialog.setAttribute('aria-hidden', 'true');
    activeBookmarkDocumentKey = null;
    activeBookmarkPage = 1;
  }

  function addBookmark(page, name) {
    var total = totalPages();
    if (!activeBookmarkDocumentKey || !Number.isInteger(page) || page < 1 || page > total) {
      setBookmarkMessage(total ? 'Choisissez un numéro de page compris entre 1 et ' + total + '.' : 'Le document n’est pas prêt.', true);
      return;
    }
    var cleanName = String(name || '').trim();
    if (!cleanName) {
      setBookmarkMessage('Donnez un nom à ce signet avant de l’enregistrer.', true);
      var nameField = dialog.querySelector('#hesedBookmarkNameInput');
      if (nameField) nameField.focus();
      return;
    }
    var store = readBookmarkStore();
    var entries = Array.isArray(store[activeBookmarkDocumentKey]) ? store[activeBookmarkDocumentKey].slice() : [];
    if (entries.some(function (item) { return Number(item.page) === page; })) {
      setBookmarkMessage('La page ' + page + ' possède déjà un signet.', false);
      return;
    }
    entries.push({ page: page, name: cleanName, createdAt: new Date().toISOString() });
    entries.sort(function (a, b) { return Number(a.page) - Number(b.page); });
    store[activeBookmarkDocumentKey] = entries;
    if (!writeBookmarkStore(store)) {
      setBookmarkMessage('Impossible d’enregistrer ce signet sur cet appareil.', true);
      return;
    }
    var input = dialog.querySelector('#hesedBookmarkPageInput');
    if (input) input.value = String(page);
    var nameField = dialog.querySelector('#hesedBookmarkNameInput');
    if (nameField) nameField.value = '';
    setBookmarkMessage('Signet « ' + cleanName + ' » enregistré à la page ' + page + '.', false);
    renderBookmarkList();
  }

  function removeBookmark(page) {
    if (!activeBookmarkDocumentKey) return;
    var store = readBookmarkStore();
    store[activeBookmarkDocumentKey] = (Array.isArray(store[activeBookmarkDocumentKey]) ? store[activeBookmarkDocumentKey] : [])
      .filter(function (item) { return Number(item.page) !== page; });
    if (!writeBookmarkStore(store)) {
      setBookmarkMessage('Impossible de modifier les signets sur cet appareil.', true);
      return;
    }
    setBookmarkMessage('Signet de la page ' + page + ' supprimé.', false);
    renderBookmarkList();
  }

  function navigateToPage(page) {
    closeBookmarkDialog();
    if (typeof allerPageNumero === 'function') {
      allerPageNumero(page);
      return;
    }
    var target = document.querySelector('#pdfViewerPages .pdf-reader-page[data-page="' + page + '"]');
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelPress() {
    if (pressTimer) window.clearTimeout(pressTimer);
    pressTimer = null;
    pressedPointerId = null;
  }

  function installLongPress() {
    var zone = document.getElementById('pdfViewerZone');
    if (!zone) return;
    zone.addEventListener('pointerdown', function (event) {
      if (!currentPdf() || event.button > 0) return;
      var page = event.target && event.target.closest ? event.target.closest('.pdf-reader-page[data-page]') : null;
      if (!page || event.target.closest('button, a, input, select, textarea')) return;
      var pageNumber = Number(page.dataset.page);
      if (!Number.isInteger(pageNumber) || pageNumber < 1) return;
      cancelPress();
      pressedPointerId = event.pointerId;
      pressStartX = event.clientX;
      pressStartY = event.clientY;
      longPressFired = false;
      pressTimer = window.setTimeout(function () {
        pressTimer = null;
        longPressFired = true;
        ignorePageClickUntil = Date.now() + 900;
        openBookmarkDialog(pageNumber);
      }, LONG_PRESS_MS);
    }, true);

    zone.addEventListener('pointermove', function (event) {
      if (pressedPointerId == null || event.pointerId !== pressedPointerId) return;
      if (Math.hypot(event.clientX - pressStartX, event.clientY - pressStartY) > MOVE_CANCEL_PX) cancelPress();
    }, true);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
      zone.addEventListener(type, function (event) {
        if (pressedPointerId == null || (event.pointerId != null && event.pointerId !== pressedPointerId)) return;
        cancelPress();
      }, true);
    });
    zone.addEventListener('click', function (event) {
      if (Date.now() > ignorePageClickUntil) return;
      if (!event.target.closest || !event.target.closest('.pdf-reader-page')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      ignorePageClickUntil = 0;
    }, true);
  }

  function renderHomeRecentlyOpened() {
    var section = document.getElementById('hesedHomeOpenedPdfs');
    var list = document.getElementById('hesedHomeOpenedList');
    if (!section || !list) return;
    var docs = [];
    try {
      var stored = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
      if (Array.isArray(stored)) docs = stored.filter(function (doc) { return doc && doc.id != null && doc.Fichier_url; }).slice(0, 30);
    } catch (e) { docs = []; }
    list.replaceChildren();
    if (!docs.length || typeof window.auroreCreerCarteDocumentBibliotheque !== 'function') {
      section.hidden = true;
      return;
    }
    docs.forEach(function (doc) {
      var card = window.auroreCreerCarteDocumentBibliotheque(doc);
      if (!card) return;
      card.classList.add('hesed-home-opened-card');
      list.appendChild(card);
    });
    var view = localStorage.getItem(RECENTS_VIEW_KEY) || (localStorage.getItem('hesed_pdf_recents_expanded_v1') === '1' ? 'all' : 'compact');
    if (['compact', 'all', 'hidden'].indexOf(view) < 0) view = 'compact';
    list.classList.toggle('is-expanded', view === 'all');
    list.classList.toggle('is-hidden', view === 'hidden');
    var toggle = section.querySelector('.hesed-home-opened-toggle');
    if (toggle) {
      toggle.textContent = view === 'compact' ? 'Tout afficher' : (view === 'all' ? 'Masquer' : 'Afficher les récents');
      toggle.setAttribute('aria-expanded', view === 'all' ? 'true' : 'false');
      toggle.hidden = view === 'compact' && list.childElementCount <= 3;
    }
    var count = section.querySelector('.hesed-home-opened-total');
    if (count) count.textContent = String(list.childElementCount);
    section.hidden = list.childElementCount === 0;
  }

  installLongPress();
  document.addEventListener('click', function (event) {
    var toggle = event.target.closest && event.target.closest('.hesed-home-opened-toggle');
    if (!toggle) return;
    var list = document.getElementById('hesedHomeOpenedList');
    if (!list) return;
    var view = list.classList.contains('is-hidden') ? 'all' : (list.classList.contains('is-expanded') ? 'hidden' : 'all');
    list.classList.toggle('is-expanded', view === 'all');
    list.classList.toggle('is-hidden', view === 'hidden');
    try { localStorage.setItem(RECENTS_VIEW_KEY, view); } catch (e) {}
    toggle.textContent = view === 'all' ? 'Masquer' : (view === 'hidden' ? 'Afficher les récents' : 'Tout afficher');
    toggle.setAttribute('aria-expanded', view === 'all' ? 'true' : 'false');
  });
  window.addEventListener('hesed:pdf-recents-updated', renderHomeRecentlyOpened);
  window.addEventListener('storage', function (event) {
    if (event.key === RECENTS_KEY) renderHomeRecentlyOpened();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderHomeRecentlyOpened, { once: true });
  } else {
    renderHomeRecentlyOpened();
  }
  window.addEventListener('pageshow', renderHomeRecentlyOpened);
})();