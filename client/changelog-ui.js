/**
 * OLChangelogUI – "Changelog" dialog and the version button in the app header.
 * The releases come from changelog.js (window.OL_CHANGELOG). Exposes:
 *   OLChangelogUI.open()
 *   OLChangelogUI.close()
 *   OLChangelogUI.version      current app version
 */
(function () {
  'use strict';

  const SEEN_KEY = 'olChangelogSeenVersion';
  const releases = Array.isArray(window.OL_CHANGELOG) ? window.OL_CHANGELOG : [];
  const version = window.OL_APP_VERSION || (releases[0] && releases[0].version) || '';
  const state = { modal: null, opener: null };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  function seenVersion() {
    try { return localStorage.getItem(SEEN_KEY) || ''; } catch { return ''; }
  }

  function markSeen() {
    try { localStorage.setItem(SEEN_KEY, version); } catch { /* private mode */ }
    updateButton();
  }

  // 'YYYY-MM-DD' -> '6 December 2026' (built from the parts, so no timezone shift).
  function formatDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function listHtml(kind, icon, title, items) {
    if (!Array.isArray(items) || !items.length) return '';
    return '<h5 class="changelog-kind changelog-kind--' + kind + '"><i class="fas ' + icon + '"></i> ' + title + '</h5>' +
      '<ul class="changelog-list changelog-list--' + kind + '">' +
        items.map((item) => '<li>' + esc(item) + '</li>').join('') +
      '</ul>';
  }

  function releaseHtml(release, index) {
    return '<section class="changelog-release">' +
      '<div class="subheading">' +
        '<h4>Version ' + esc(release.version) + '</h4>' +
        (index === 0 ? '<span class="tag tag--accent">Current</span>' : '') +
        '<span class="changelog-date">' + esc(formatDate(release.date)) + '</span>' +
      '</div>' +
      (release.summary ? '<p class="field-help">' + esc(release.summary) + '</p>' : '') +
      listHtml('features', 'fa-star', 'New &amp; improved', release.features) +
      listHtml('fixes', 'fa-wrench', 'Bug fixes', release.fixes) +
    '</section>';
  }

  function open() {
    close();
    state.opener = document.activeElement;
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'changelogModal';
    modal.style.display = 'block';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'changelogTitle');
    modal.innerHTML =
      '<div class="modal-content modal-large">' +
        '<button type="button" class="close" data-cl-close aria-label="Close">&times;</button>' +
        '<h2 id="changelogTitle"><i class="fas fa-scroll"></i> Changelog</h2>' +
        (releases.length
          ? '<div class="changelog">' + releases.map(releaseHtml).join('') + '</div>'
          : '<p class="empty-note">No changes recorded yet.</p>') +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-primary" data-cl-close>Close</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    state.modal = modal;

    modal.querySelectorAll('[data-cl-close]').forEach((el) => el.addEventListener('click', close));
    modal.addEventListener('click', (ev) => { if (ev.target === modal) close(); });
    document.addEventListener('keydown', onKey);
    const closeBtn = modal.querySelector('.modal-actions [data-cl-close]');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
    markSeen();
  }

  function close() {
    document.removeEventListener('keydown', onKey);
    if (!state.modal) return;
    state.modal.remove();
    state.modal = null;
    if (state.opener && document.contains(state.opener)) state.opener.focus();
    state.opener = null;
  }

  function onKey(ev) {
    if (ev.key === 'Escape') close();
  }

  // Header button: shows the version, and a dot while the newest release is unread.
  function updateButton() {
    const btn = document.getElementById('changelogButton');
    if (!btn) return;
    const label = btn.querySelector('.header-btn-label');
    if (label) label.textContent = version ? 'v' + version : 'Changelog';
    const unread = !!version && seenVersion() !== version;
    btn.classList.toggle('has-news', unread);
    btn.title = unread ? 'Changelog – new in version ' + version : 'Changelog';
  }

  function mount() {
    const btn = document.getElementById('changelogButton');
    if (btn) btn.addEventListener('click', open);
    updateButton();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  window.OLChangelogUI = { open, close, version };
})();
