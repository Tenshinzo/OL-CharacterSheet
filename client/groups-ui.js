/**
 * OLGroupsUI – Groups pages (list + detail) for the Open Legend Character
 * Sheet cloud backend.
 *
 * Plain browser script. Depends on window.OLCloud (api.js) and the app hooks
 * documented in the integrator contract (window.app.showPage, navigate,
 * showNotification, currentUser, characters, openCharacter, refreshFromServer).
 *
 * Exposes window.OLGroupsUI:
 *   mount()                 create #groupsPage inside #cloudPages (idempotent)
 *   show(route, params)     route 'groups' (list) or 'group' with params.id
 *   refresh()               reload the currently shown view
 *   loadGroups()            Promise<Group[]> – fetches and caches the list
 *   getCachedGroups()       Group[] – last loaded list (may be empty)
 *
 * Routes: #/groups and #/group?id=<groupId>
 */
(function () {
  'use strict';

  const PAGE_ID = 'groupsPage';

  // ---- state ----------------------------------------------------------------
  let page = null;              // the page root element
  let mounted = false;
  let wsSubscribed = false;
  let cachedGroups = [];
  let view = null;              // 'list' | 'detail'
  let currentGroupId = null;
  let currentGroup = null;      // detail data
  let renaming = false;
  let busy = false;             // a mutating request is in flight
  let listLoading = false;
  let listError = null;
  let detailError = null;
  let loadSeq = 0;              // guards against stale async renders
  let detailTab = 'characters'; // group page: 'members' | 'characters' | 'equipment' | 'settings'
  let equipmentQuery = '';      // GM equipment overview: search text
  let equipmentEquippedOnly = false;
  const equipmentCollapsed = new Set(); // character ids whose equipment is folded away

  // ---- helpers --------------------------------------------------------------
  function esc(value) {
    if (window.OLCloud && typeof window.OLCloud.escapeHtml === 'function') return window.OLCloud.escapeHtml(value);
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function app() { return window.app || null; }
  function cloud() { return window.OLCloud || null; }
  function groupsApi() { return cloud()?.groups || null; }

  function currentUser() { return app()?.currentUser || null; }

  function notify(message, type) {
    const a = app();
    if (a && typeof a.showNotification === 'function') {
      try { a.showNotification(message, type || 'info'); return; } catch (err) { console.error('[OLGroupsUI] notify failed', err); }
    }
    console[type === 'error' ? 'error' : 'log']('[OLGroupsUI]', message);
  }

  function navigate(hash) {
    const a = app();
    if (a && typeof a.navigate === 'function') {
      try { a.navigate(hash); return; } catch (err) { console.error('[OLGroupsUI] navigate failed', err); }
    }
    location.hash = hash;
  }

  function errorMessage(err) {
    if (!err) return 'Unknown error';
    if (typeof err === 'string') return err;
    return err.message || 'Request failed';
  }

  function isPageVisible() {
    return !!page && page.style.display !== 'none' && !page.hidden;
  }

  function formatDate(value) {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(); } catch { return d.toISOString().slice(0, 10); }
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch {
      return false;
    }
  }

  function joinUrl() {
    try { return location.origin + location.pathname + '#/groups'; } catch { return '#/groups'; }
  }

  function joinHint(group) {
    return `Join my Open Legend group "${group.name}": open ${joinUrl()} and enter the invite code ${group.inviteCode}`;
  }

  /** Own characters that can be added to the group: primaries not yet assigned. */
  function assignableCharacters(group) {
    const a = app();
    const own = Array.isArray(a?.characters) ? a.characters : [];
    const me = currentUser();
    const assigned = new Set((group?.characters || []).map((c) => String(c.id)));
    return own.filter((c) => c && c.id != null && !c.isAlternateForm && !c.isCompanion && !assigned.has(String(c.id))
      && (!me || !c.ownerId || c.ownerId === me.id));
  }

  // ---- data -----------------------------------------------------------------
  async function loadGroups() {
    const g = groupsApi();
    if (!g) throw new Error('OLCloud is not available');
    const res = await g.list();
    cachedGroups = Array.isArray(res?.groups) ? res.groups : [];
    return cachedGroups;
  }

  function getCachedGroups() { return cachedGroups; }

  function cacheGroup(group) {
    if (!group || group.id == null) return;
    const idx = cachedGroups.findIndex((g) => g.id === group.id);
    if (idx >= 0) cachedGroups[idx] = group; else cachedGroups.push(group);
  }

  function uncacheGroup(id) {
    cachedGroups = cachedGroups.filter((g) => g.id !== id);
  }

  async function loadGroup(id) {
    const g = groupsApi();
    if (!g) throw new Error('OLCloud is not available');
    const res = await g.get(id);
    const group = res?.group || null;
    if (group) cacheGroup(group);
    return group;
  }

  function refreshApp() {
    const a = app();
    if (a && typeof a.refreshFromServer === 'function') {
      try { const p = a.refreshFromServer(); if (p && typeof p.catch === 'function') p.catch((e) => console.warn('[OLGroupsUI] refreshFromServer failed', e)); }
      catch (err) { console.warn('[OLGroupsUI] refreshFromServer failed', err); }
    }
  }

  // ---- rendering: shared ----------------------------------------------------
  function renderHeader(title, backHash, backLabel, subtitle, extraHtml) {
    return `
      <div class="page-header">
        <button type="button" class="btn btn-secondary" data-action="back" data-hash="${esc(backHash)}">
          <i class="fas fa-arrow-left"></i> ${esc(backLabel)}
        </button>
        ${extraHtml || `<h2>${esc(title)}</h2>`}
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>`;
  }

  function renderLoading(text) {
    return `<div class="empty-note"><i class="fas fa-spinner fa-spin"></i> ${esc(text || 'Loading...')}</div>`;
  }

  function renderError(message, retryAction) {
    return `
      <div class="alert alert--error" role="alert">
        <i class="fas fa-exclamation-triangle"></i>
        <span>${esc(message)}</span>
        ${retryAction ? `<button type="button" class="btn btn-secondary btn-small" data-action="${esc(retryAction)}"><i class="fas fa-rotate-right"></i> Retry</button>` : ''}
      </div>`;
  }

  // ---- rendering: list view -------------------------------------------------
  function renderList() {
    const groups = cachedGroups;
    let listHtml;
    if (listLoading && !groups.length) {
      listHtml = renderLoading('Loading your groups...');
    } else if (listError && !groups.length) {
      listHtml = renderError(listError, 'reload-list');
    } else if (!groups.length) {
      listHtml = `
        <div class="empty-state">
          <h3 class="mb-sm"><i class="fas fa-people-group"></i> No Groups Yet</h3>
          <p>Create a group to run a campaign as GM, or join one with an invite code from your GM.</p>
        </div>`;
    } else {
      listHtml = `<div class="entry-list">${groups.map(renderGroupCard).join('')}</div>`;
    }

    return `
      ${renderHeader('Groups', '#/', 'Back to Overview', 'Share your characters with your GM, or run a campaign for your players')}
      <div class="cloud-stack">
      <div class="cloud-grid">
        <form class="panel" data-form="create" novalidate>
          <div class="section-header"><h3><i class="fas fa-crown"></i> Create a group</h3></div>
          <p class="field-help">You become the GM and can open every character your players assign.</p>
          <div class="form-group">
            <label for="groupsCreateName">Group name</label>
            <input type="text" id="groupsCreateName" name="name" maxlength="100" minlength="2" autocomplete="off" placeholder="e.g. Thursday Night Heroes" required ${busy ? 'disabled' : ''}>
          </div>
          <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}><i class="fas fa-plus"></i> Create group</button>
        </form>
        <form class="panel" data-form="join" novalidate>
          <div class="section-header"><h3><i class="fas fa-right-to-bracket"></i> Join a group</h3></div>
          <p class="field-help">Enter the 8-character invite code your GM shared with you.</p>
          <div class="form-group">
            <label for="groupsJoinCode">Invite code</label>
            <input type="text" id="groupsJoinCode" name="code" class="groups-code-input" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD1234" required ${busy ? 'disabled' : ''}>
          </div>
          <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}><i class="fas fa-user-plus"></i> Join group</button>
        </form>
      </div>
      <section>
        <div class="section-header"><h3><i class="fas fa-layer-group"></i> Your groups</h3>${listLoading && groups.length ? '<i class="fas fa-spinner fa-spin"></i>' : ''}</div>
        ${listError && groups.length ? renderError(listError, 'reload-list') : ''}
        ${listHtml}
      </section>
      </div>`;
  }

  function renderGroupCard(g) {
    const isGm = g.role === 'gm';
    const members = Array.isArray(g.members) ? g.members.length : 0;
    const chars = Array.isArray(g.characters) ? g.characters.length : 0;
    return `
      <a class="entry groups-card" href="#/group?id=${encodeURIComponent(g.id)}" data-action="open-group" data-id="${esc(g.id)}">
        <div class="entry-head">
          <span class="entry-title">${esc(g.name)}</span>
          <span class="tag${isGm ? ' tag--good' : ''}">${isGm ? 'GM' : 'Player'}</span>
        </div>
        <div class="entry-sub cloud-meta">
          <span title="Game Master"><i class="fas fa-crown"></i> ${esc(g.gmName || 'Unknown GM')}</span>
          <span title="Members"><i class="fas fa-users"></i> ${members} ${members === 1 ? 'member' : 'members'}</span>
          <span title="Characters"><i class="fas fa-scroll"></i> ${chars} ${chars === 1 ? 'character' : 'characters'}</span>
        </div>
      </a>`;
  }

  // ---- rendering: detail view -----------------------------------------------
  function renderDetail() {
    const g = currentGroup;
    if (!g) {
      if (detailError) {
        return renderHeader('Group', '#/groups', 'Back to Groups') + renderError(detailError, 'reload-detail');
      }
      return renderHeader('Group', '#/groups', 'Back to Groups') + renderLoading('Loading group...');
    }
    const me = currentUser();
    const isGm = g.role === 'gm';

    const titleHtml = renaming && isGm
      ? `<form class="form-inline groups-rename" data-form="rename" novalidate>
           <input type="text" name="name" value="${esc(g.name)}" maxlength="100" minlength="2" required aria-label="Group name" ${busy ? 'disabled' : ''}>
           <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}><i class="fas fa-check"></i> Save</button>
           <button type="button" class="btn btn-secondary" data-action="rename-cancel" ${busy ? 'disabled' : ''}>Cancel</button>
         </form>`
      : `<h2>${esc(g.name)}</h2>
         <span class="tag${isGm ? ' tag--good' : ''}">${isGm ? 'GM' : 'Player'}</span>
         ${isGm ? `<button type="button" class="btn btn-secondary btn-small" data-action="rename-start" title="Rename group" aria-label="Rename group"><i class="fas fa-pen"></i></button>` : ''}`;

    const subtitle = `GM: ${g.gmName || 'Unknown'}${g.createdAt ? ' · created ' + formatDate(g.createdAt) : ''}`;

    return `
      ${renderHeader(g.name, '#/groups', 'Back to Groups', subtitle, titleHtml)}
      ${detailError ? renderError(detailError, 'reload-detail') : ''}
      ${renderDetailTabs(g, isGm)}
      <div class="cloud-stack groups-tab-body" role="tabpanel">
      ${renderDetailTabBody(g, me, isGm)}
      </div>`;
  }

  // The sections of the group page, one per tab. Players see two of them.
  function detailTabs(g, isGm) {
    const members = Array.isArray(g.members) ? g.members.length : 0;
    const characters = Array.isArray(g.characters) ? g.characters.length : 0;
    const tabs = [
      { key: 'members', icon: 'fa-users', label: 'Members', count: members },
      { key: 'characters', icon: 'fa-scroll', label: 'Characters', count: characters },
    ];
    if (isGm) {
      tabs.push({ key: 'equipment', icon: 'fa-shield-alt', label: 'Equipment' });
      tabs.push({ key: 'settings', icon: 'fa-cog', label: 'Settings' });
    }
    return tabs;
  }

  function activeDetailTab(g, isGm) {
    const tabs = detailTabs(g, isGm);
    return tabs.some((t) => t.key === detailTab) ? detailTab : 'characters';
  }

  function renderDetailTabs(g, isGm) {
    const active = activeDetailTab(g, isGm);
    return `
      <div class="nav-tabs groups-tabs" role="tablist" aria-label="Group sections">
        ${detailTabs(g, isGm).map((t) => `
          <button type="button" class="nav-tab${t.key === active ? ' active' : ''}" role="tab" aria-selected="${t.key === active}" data-action="detail-tab" data-tab="${t.key}">
            <i class="fas ${t.icon}"></i> ${t.label}${t.count !== undefined ? ` <span class="groups-tab-count">${t.count}</span>` : ''}
          </button>`).join('')}
      </div>`;
  }

  function renderDetailTabBody(g, me, isGm) {
    switch (activeDetailTab(g, isGm)) {
      case 'members':
        return (isGm ? renderInviteSection(g) : '') + renderMembersSection(g, me, isGm);
      case 'equipment':
        return renderEquipmentSection(g);
      case 'settings':
        return `
        <section class="panel">
          <div class="section-header"><h3><i class="fas fa-triangle-exclamation"></i> Danger zone</h3></div>
          <p class="field-help">Deleting the group removes all members and character assignments. Characters themselves are not deleted.</p>
          <button type="button" class="btn btn-danger" data-action="delete-group" ${busy ? 'disabled' : ''}><i class="fas fa-trash"></i> Delete group</button>
        </section>`;
      default:
        return renderCharactersSection(g, me, isGm);
    }
  }

  function renderInviteSection(g) {
    const code = g.inviteCode || '';
    return `
      <section class="panel">
        <div class="section-header"><h3><i class="fas fa-ticket"></i> Invite code</h3></div>
        <p class="field-help">Players enter this code under "Join a group" to become members.</p>
        <div class="form-inline mb-lg">
          <code class="cloud-code cloud-code--large" aria-label="Invite code">${esc(code || '--------')}</code>
          <button type="button" class="btn btn-primary" data-action="copy-code" ${code ? '' : 'disabled'}><i class="fas fa-copy"></i> Copy</button>
          <button type="button" class="btn btn-secondary" data-action="regenerate-code" ${busy ? 'disabled' : ''}><i class="fas fa-rotate"></i> New code</button>
        </div>
        <div class="form-group">
          <textarea readonly rows="2" aria-label="Join hint">${esc(joinHint(g))}</textarea>
        </div>
        <div class="button-row">
          <button type="button" class="btn btn-secondary" data-action="copy-hint"><i class="fas fa-copy"></i> Copy hint</button>
        </div>
      </section>`;
  }

  function renderMembersSection(g, me, isGm) {
    const members = Array.isArray(g.members) ? g.members : [];
    const rows = [];
    rows.push(`
      <div class="entry" role="listitem">
        <div class="entry-head">
          <span class="entry-title"><i class="fas fa-crown"></i> ${esc(g.gmName || 'Unknown')}${me && me.id === g.gmId ? ' <span class="text-secondary">(you)</span>' : ''}</span>
          <span class="tag tag--good">GM</span>
        </div>
      </div>`);
    for (const m of members) {
      const isMe = me && me.id === m.id;
      let actions = '';
      if (isGm) {
        actions = `<button type="button" class="btn btn-danger btn-small" data-action="remove-member" data-user-id="${esc(m.id)}" data-user-name="${esc(m.displayName || '')}" ${busy ? 'disabled' : ''}><i class="fas fa-user-minus"></i> Remove</button>`;
      } else if (isMe) {
        actions = `<button type="button" class="btn btn-danger btn-small" data-action="leave-group" ${busy ? 'disabled' : ''}><i class="fas fa-right-from-bracket"></i> Leave group</button>`;
      }
      rows.push(`
        <div class="entry" role="listitem">
          <div class="entry-head">
            <div>
              <div class="entry-title"><i class="fas fa-user"></i> ${esc(m.displayName || 'Unnamed player')}${isMe ? ' <span class="text-secondary">(you)</span>' : ''}</div>
              ${m.joinedAt ? `<div class="entry-sub">joined ${esc(formatDate(m.joinedAt))}</div>` : ''}
            </div>
            <div class="button-row">${actions}</div>
          </div>
        </div>`);
    }
    return `
      <section>
        <div class="section-header"><h3><i class="fas fa-users"></i> Members</h3><span class="tag">${members.length + 1}</span></div>
        ${members.length ? '' : '<p class="field-help">No players have joined yet.' + (isGm ? ' Share the invite code above.' : '') + '</p>'}
        <div class="entry-list" role="list">${rows.join('')}</div>
      </section>`;
  }

  function renderCharactersSection(g, me, isGm) {
    const chars = Array.isArray(g.characters) ? g.characters : [];
    // Group by owner, preserving first-seen order.
    const byOwner = new Map();
    for (const c of chars) {
      const key = String(c.ownerId);
      if (!byOwner.has(key)) byOwner.set(key, { ownerId: c.ownerId, ownerName: c.ownerName, items: [] });
      byOwner.get(key).items.push(c);
    }

    let listHtml;
    if (!chars.length) {
      listHtml = `<p class="empty-note mb-lg">No characters have been added yet.</p>`;
    } else {
      listHtml = [...byOwner.values()].map((owner) => {
        const isMine = me && me.id === owner.ownerId;
        const ownerIsGm = owner.ownerId === g.gmId;
        return `
          <h4 class="subheading">
            <i class="fas ${ownerIsGm ? 'fa-crown' : 'fa-user'}"></i> ${esc(owner.ownerName || 'Unknown')}${isMine ? ' <span class="text-secondary">(you)</span>' : ''}
          </h4>
          <div class="entry-list mb-lg" role="list">
            ${owner.items.map((c) => renderCharacterRow(c, isMine, isGm)).join('')}
          </div>`;
      }).join('');
    }

    const options = assignableCharacters(g);
    const addHtml = `
      <form data-form="assign" novalidate>
        <label for="groupsAssignSelect"><i class="fas fa-plus"></i> Add one of your characters</label>
        <div class="form-inline mb-sm">
          <select id="groupsAssignSelect" name="characterId" ${options.length && !busy ? '' : 'disabled'}>
            ${options.length
              ? options.map((c) => `<option value="${esc(c.id)}">${esc(c.name || 'Unnamed character')}</option>`).join('')
              : '<option value="">No characters available</option>'}
          </select>
          <button type="submit" class="btn btn-primary" ${options.length && !busy ? '' : 'disabled'}><i class="fas fa-plus"></i> Add</button>
        </div>
        <p class="field-help">Only primary characters can be added; their alternate forms and companions follow automatically.</p>
      </form>`;

    return `
      <section>
        <div class="section-header"><h3><i class="fas fa-scroll"></i> Characters</h3><span class="tag">${chars.length}</span></div>
        ${listHtml}
        ${addHtml}
      </section>`;
  }

  function renderCharacterRow(c, isMine, isGm) {
    const buttons = [];
    if (isGm) {
      buttons.push(`<button type="button" class="btn btn-secondary btn-small" data-action="open-char" data-id="${esc(c.id)}" data-mode="view"><i class="fas fa-eye"></i> Open</button>`);
      buttons.push(`<button type="button" class="btn btn-primary btn-small" data-action="open-char" data-id="${esc(c.id)}" data-mode="edit"><i class="fas fa-pen-to-square"></i> Edit</button>`);
    } else if (isMine) {
      buttons.push(`<button type="button" class="btn btn-secondary btn-small" data-action="open-char" data-id="${esc(c.id)}" data-mode="view"><i class="fas fa-eye"></i> Open</button>`);
    }
    if (isGm || isMine) {
      buttons.push(`<button type="button" class="btn btn-danger btn-small" data-action="unassign-char" data-id="${esc(c.id)}" data-name="${esc(c.name || '')}" ${busy ? 'disabled' : ''}><i class="fas fa-xmark"></i> Remove from group</button>`);
    }
    const kind = c.kind && c.kind !== 'primary' ? `<span class="tag">${esc(c.kind)}</span>` : '';
    return `
      <div class="entry" role="listitem">
        <div class="entry-head">
          <div>
            <div class="entry-title"><i class="fas fa-user-shield"></i> ${esc(c.name || 'Unnamed character')} ${kind}</div>
            <div class="entry-sub">${esc(c.ownerName || '')}</div>
          </div>
          <div class="button-row">${buttons.join('')}</div>
        </div>
      </div>`;
  }

  // ---- party equipment (GM) -------------------------------------------------
  // What every character of the group carries. The data is what the app has
  // already loaded for the GM (app.characters); nothing extra is fetched.

  function renderEquipmentSection(g) {
    return `
      <section>
        <div class="section-header"><h3><i class="fas fa-shield-alt"></i> Party equipment</h3></div>
        <div class="form-inline party-equipment-filter mb-lg">
          <input type="search" id="groupsEquipmentSearch" data-input="equipment-search" value="${esc(equipmentQuery)}" placeholder="Search equipment…" aria-label="Search the party's equipment">
          <label><input type="checkbox" data-input="equipment-equipped" ${equipmentEquippedOnly ? 'checked' : ''}> Equipped only</label>
          <span class="button-row party-equipment-fold">
            <button type="button" class="btn btn-secondary btn-small" data-action="equipment-collapse-all"><i class="fas fa-compress-alt"></i> Collapse all</button>
            <button type="button" class="btn btn-secondary btn-small" data-action="equipment-expand-all"><i class="fas fa-expand-alt"></i> Expand all</button>
          </span>
        </div>
        <div id="groupsEquipmentBody">${renderEquipmentBody(g)}</div>
      </section>`;
  }

  function renderEquipmentBody(g) {
    const E = window.OLEquipment;
    const a = app();
    const members = (Array.isArray(g.characters) ? g.characters : []).map((c) => ({ id: c.id, ownerName: c.ownerName }));
    if (!E || !a) return '<p class="empty-note">Equipment is not available right now.</p>';
    if (!members.length) return '<p class="empty-note">No characters have been added to this group yet.</p>';
    const rows = E.partyEquipment(a.characters || [], members);
    const missing = members.length - rows.filter((r) => !r.companionOf).length;
    const filtering = !!equipmentQuery.trim() || equipmentEquippedOnly;

    const html = rows.map((row) => {
      const items = row.items.filter((item) => (!equipmentEquippedOnly || item.equipped) && E.matches(item, equipmentQuery));
      if (filtering && !items.length) return '';
      const total = row.items.length;
      const list = items.length
        ? `<div class="entry-list party-equipment-list" role="list">${items.map(renderEquipmentItem).join('')}</div>`
        : '<p class="empty-note">Carries nothing.</p>';
      // A search shows its matches even in a folded block.
      const collapsed = !filtering && equipmentCollapsed.has(row.characterId);
      return `
        <div class="party-equipment-character mb-lg">
          <div class="subheading collapsible-header" data-action="equipment-toggle" data-id="${esc(row.characterId)}" role="button" tabindex="0" aria-expanded="${!collapsed}" title="${collapsed ? 'Show' : 'Hide'} this character's equipment">
            <h4><i class="fas fa-chevron-down collapse-icon${collapsed ? ' collapsed' : ''}"></i> <i class="fas ${row.companionOf ? 'fa-paw' : 'fa-user-shield'}"></i> ${esc(row.name)}
              <span class="text-secondary">${esc(row.companionOf ? 'companion of ' + row.companionOf : row.ownerName)}</span></h4>
            <span class="tag">${filtering ? items.length + ' of ' + total : total} ${total === 1 ? 'item' : 'items'}</span>
            <span class="tag${row.equippedCount ? ' tag--good' : ''}">${row.equippedCount} equipped</span>
            <span class="tag">Wealth ${esc(row.wealthScore)}</span>
            <button type="button" class="btn btn-secondary btn-small" data-action="open-char" data-id="${esc(row.characterId)}" data-mode="view"><i class="fas fa-eye"></i> Open</button>
          </div>
          <div class="collapsible-content${collapsed ? ' collapsed' : ''}">${list}</div>
        </div>`;
    }).join('');

    const note = missing > 0
      ? `<p class="field-help">${missing} character${missing === 1 ? ' is' : 's are'} not loaded yet; reload the page to see ${missing === 1 ? 'it' : 'them'}.</p>`
      : '';
    return (html || '<p class="empty-note">Nothing matches the search.</p>') + note;
  }

  function renderEquipmentItem(item) {
    const E = window.OLEquipment;
    const quantity = E.quantityOf(item);
    const facts = E.summary(item);
    const description = String(item.effects || '').trim();
    return `
      <div class="entry party-equipment-item equipment-item--${esc(E.colorOf(item))}${item.equipped ? ' equipped' : ''}" role="listitem">
        <div class="entry-head">
          <div>
            <div class="entry-title"><i class="fas ${esc(E.iconOf(item).icon)}"></i> ${esc(item.name || 'Unnamed')}${(quantity !== 1 || E.isExpendable(item)) ? ` <span class="text-secondary">×${quantity}</span>` : ''}
              ${item.equipped ? '<span class="tag tag--good">Equipped</span>' : ''}</div>
            <div class="entry-sub">${esc(item.type || 'item')}${description ? ' · ' + esc(description.length > 160 ? description.slice(0, 157) + '…' : description) : ''}</div>
          </div>
          ${facts.length ? `<div class="party-equipment-facts">${facts.map((f) => `<span class="tag">${esc(f)}</span>`).join('')}</div>` : ''}
        </div>
      </div>`;
  }

  // Redraw only the list, so the search field keeps its focus.
  function refreshEquipmentBody() {
    const body = document.getElementById('groupsEquipmentBody');
    if (!body || view !== 'detail' || !currentGroup) return;
    body.innerHTML = renderEquipmentBody(currentGroup);
  }

  // ---- render dispatcher ----------------------------------------------------
  function render() {
    if (!page) return;
    try {
      page.innerHTML = view === 'detail' ? renderDetail() : renderList();
    } catch (err) {
      console.error('[OLGroupsUI] render failed', err);
      page.innerHTML = renderHeader('Groups', '#/', 'Back to Overview') + renderError('Could not render this page: ' + errorMessage(err));
    }
  }

  function setBusy(value) {
    busy = !!value;
    if (!page) return;
    page.querySelectorAll('button, select').forEach((el) => {
      if (el.dataset.action === 'back' || el.dataset.action === 'open-group' || el.dataset.action === 'open-char' || el.dataset.action === 'copy-code' || el.dataset.action === 'copy-hint') return;
      if (busy) { if (!el.disabled) { el.disabled = true; el.dataset.busyDisabled = '1'; } }
      else if (el.dataset.busyDisabled) { el.disabled = false; delete el.dataset.busyDisabled; }
    });
  }

  // ---- loaders --------------------------------------------------------------
  async function showList() {
    view = 'list';
    currentGroupId = null;
    currentGroup = null;
    renaming = false;
    const seq = ++loadSeq;
    listLoading = true;
    listError = null;
    render();
    try {
      await loadGroups();
      if (seq !== loadSeq) return;
      listError = null;
    } catch (err) {
      if (seq !== loadSeq) return;
      listError = errorMessage(err);
      if (err?.status === 401) notify('Please log in to see your groups', 'warning');
    } finally {
      if (seq === loadSeq) { listLoading = false; render(); }
    }
  }

  async function showDetail(id) {
    view = 'detail';
    const changed = currentGroupId !== id;
    currentGroupId = id;
    if (changed) { renaming = false; currentGroup = cachedGroups.find((g) => g.id === id) || null; }
    detailError = null;
    const seq = ++loadSeq;
    render();
    try {
      const group = await loadGroup(id);
      if (seq !== loadSeq) return;
      currentGroup = group;
      if (!group) detailError = 'Group not found';
    } catch (err) {
      if (seq !== loadSeq) return;
      if (err?.status === 404) {
        uncacheGroup(id);
        notify('This group no longer exists or you are not a member', 'warning');
        navigate('#/groups');
        return;
      }
      detailError = errorMessage(err);
    }
    if (seq === loadSeq) render();
  }

  async function refresh() {
    if (!mounted) return;
    if (view === 'detail' && currentGroupId) return showDetail(currentGroupId);
    return showList();
  }

  // ---- actions --------------------------------------------------------------
  async function runMutation(fn, successMessage, opts) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fn();
      if (successMessage) notify(successMessage, 'success');
      return result;
    } catch (err) {
      console.error('[OLGroupsUI] request failed', err);
      notify(errorMessage(err), 'error');
      if (opts?.onError) opts.onError(err);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(form) {
    const input = form.querySelector('input[name="name"]');
    const name = (input?.value || '').trim();
    if (name.length < 2 || name.length > 100) {
      notify('Group name must be 2-100 characters', 'warning');
      input?.focus();
      return;
    }
    const res = await runMutation(() => groupsApi().create(name), `Group "${name}" created`);
    if (!res) return;
    const group = res.group;
    if (group) cacheGroup(group);
    refreshApp();
    if (group?.id != null) navigate('#/group?id=' + encodeURIComponent(group.id));
    else await showList();
  }

  async function handleJoin(form) {
    const input = form.querySelector('input[name="code"]');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) { notify('Please enter an invite code', 'warning'); input?.focus(); return; }
    if (code.length !== 8) { notify('Invite codes are 8 characters long', 'warning'); input?.focus(); return; }
    const res = await runMutation(() => groupsApi().join(code), null, {
      onError: () => { input?.classList.add('error'); input?.focus(); },
    });
    if (!res) return;
    const group = res.group;
    if (group) cacheGroup(group);
    notify(`Joined "${group?.name || 'group'}"`, 'success');
    refreshApp();
    if (group?.id != null) navigate('#/group?id=' + encodeURIComponent(group.id));
    else await showList();
  }

  async function handleRename(form) {
    const g = currentGroup;
    if (!g) return;
    const input = form.querySelector('input[name="name"]');
    const name = (input?.value || '').trim();
    if (name.length < 2 || name.length > 100) { notify('Group name must be 2-100 characters', 'warning'); input?.focus(); return; }
    if (name === g.name) { renaming = false; render(); return; }
    const res = await runMutation(() => groupsApi().rename(g.id, name), 'Group renamed');
    if (!res) return;
    renaming = false;
    if (res.group) { currentGroup = res.group; cacheGroup(res.group); }
    else { currentGroup = { ...g, name }; cacheGroup(currentGroup); }
    render();
  }

  async function handleRegenerateCode() {
    const g = currentGroup;
    if (!g) return;
    if (!(await window.OLDialogs.confirm({ title: 'Generate a new invite code?', message: 'The old code stops working immediately.', confirmLabel: 'Generate', danger: false }))) return;
    const res = await runMutation(() => groupsApi().regenerateCode(g.id), 'New invite code generated');
    if (!res) return;
    currentGroup = { ...g, inviteCode: res.inviteCode || g.inviteCode };
    cacheGroup(currentGroup);
    render();
  }

  async function handleDeleteGroup() {
    const g = currentGroup;
    if (!g) return;
    if (!(await window.OLDialogs.confirm({ title: 'Delete group?', message: `"${g.name}" will be deleted. Members lose access and all character assignments are removed.\n\nThis cannot be undone.`, confirmLabel: 'Delete group' }))) return;
    const res = await runMutation(() => groupsApi().remove(g.id), `Group "${g.name}" deleted`);
    if (!res) return;
    uncacheGroup(g.id);
    currentGroup = null;
    refreshApp();
    navigate('#/groups');
  }

  async function handleRemoveMember(userId, userName) {
    const g = currentGroup;
    if (!g || !userId) return;
    if (!(await window.OLDialogs.confirm({ title: 'Remove player?', message: `${userName || 'This player'} will be removed from "${g.name}". Their characters are removed from the group as well.`, confirmLabel: 'Remove' }))) return;
    const res = await runMutation(() => groupsApi().removeMember(g.id, userId), `${userName || 'Player'} removed`);
    if (!res) return;
    refreshApp();
    await showDetail(g.id);
  }

  async function handleLeaveGroup() {
    const g = currentGroup;
    const me = currentUser();
    if (!g || !me) { notify('You must be logged in', 'warning'); return; }
    if (!(await window.OLDialogs.confirm({ title: 'Leave group?', message: `You will leave "${g.name}". Your characters are removed from the group.`, confirmLabel: 'Leave' }))) return;
    const res = await runMutation(() => groupsApi().removeMember(g.id, me.id), `You left "${g.name}"`);
    if (!res) return;
    uncacheGroup(g.id);
    currentGroup = null;
    refreshApp();
    navigate('#/groups');
  }

  async function handleAssign(form) {
    const g = currentGroup;
    if (!g) return;
    const select = form.querySelector('select[name="characterId"]');
    const characterId = select?.value;
    if (!characterId) { notify('Choose a character to add', 'warning'); return; }
    const res = await runMutation(() => groupsApi().assignCharacter(g.id, characterId), 'Character added to the group');
    if (!res) return;
    if (res.group) { currentGroup = res.group; cacheGroup(res.group); render(); }
    else await showDetail(g.id);
    refreshApp();
  }

  async function handleUnassign(characterId, name) {
    const g = currentGroup;
    if (!g || !characterId) return;
    if (!(await window.OLDialogs.confirm({ title: 'Remove character from group?', message: `"${name || 'This character'}" will be removed from "${g.name}". The character itself is not deleted.`, confirmLabel: 'Remove' }))) return;
    const res = await runMutation(() => groupsApi().unassignCharacter(g.id, characterId), 'Character removed from the group');
    if (!res) return;
    if (res.group) { currentGroup = res.group; cacheGroup(res.group); render(); }
    else await showDetail(g.id);
    refreshApp();
  }

  function handleOpenChar(id, mode) {
    const a = app();
    if (a && typeof a.openCharacter === 'function') {
      try { a.openCharacter(id, mode === 'edit' ? 'edit' : 'view'); } catch (err) { console.error('[OLGroupsUI] openCharacter failed', err); notify('Could not open the character', 'error'); }
    } else {
      notify('Opening characters is not available', 'warning');
    }
  }

  async function handleCopy(text, what) {
    if (!text) return;
    const ok = await copyText(text);
    notify(ok ? `${what} copied to clipboard` : `Could not copy; please select the ${what.toLowerCase()} and copy it manually`, ok ? 'success' : 'warning');
  }

  // ---- event wiring ---------------------------------------------------------
  function onClick(ev) {
    const target = ev.target instanceof Element ? ev.target.closest('[data-action]') : null;
    if (!target || !page || !page.contains(target)) return;
    const action = target.dataset.action;
    switch (action) {
      case 'back':
        ev.preventDefault();
        navigate(target.dataset.hash || '#/');
        break;
      case 'open-group':
        ev.preventDefault();
        navigate('#/group?id=' + encodeURIComponent(target.dataset.id || ''));
        break;
      case 'reload-list':
        showList();
        break;
      case 'reload-detail':
        if (currentGroupId) showDetail(currentGroupId);
        break;
      case 'equipment-toggle': {
        const id = target.dataset.id || '';
        if (equipmentCollapsed.has(id)) equipmentCollapsed.delete(id); else equipmentCollapsed.add(id);
        refreshEquipmentBody();
        // Keep the keyboard focus on the heading that was toggled.
        [...document.querySelectorAll('#groupsEquipmentBody [data-action="equipment-toggle"]')].find((el) => el.dataset.id === id)?.focus({ preventScroll: true });
        break;
      }
      case 'equipment-collapse-all':
        for (const el of document.querySelectorAll('#groupsEquipmentBody [data-action="equipment-toggle"]')) equipmentCollapsed.add(el.dataset.id || '');
        refreshEquipmentBody();
        break;
      case 'equipment-expand-all':
        equipmentCollapsed.clear();
        refreshEquipmentBody();
        break;
      case 'detail-tab':
        detailTab = target.dataset.tab || 'characters';
        render();
        page.querySelector('.groups-tabs .nav-tab.active')?.focus({ preventScroll: true });
        break;
      case 'rename-start':
        renaming = true;
        render();
        page.querySelector('.groups-rename input')?.select();
        break;
      case 'rename-cancel':
        renaming = false;
        render();
        break;
      case 'copy-code':
        handleCopy(currentGroup?.inviteCode || '', 'Invite code');
        break;
      case 'copy-hint':
        if (currentGroup) handleCopy(joinHint(currentGroup), 'Join hint');
        break;
      case 'regenerate-code':
        handleRegenerateCode();
        break;
      case 'delete-group':
        handleDeleteGroup();
        break;
      case 'remove-member':
        handleRemoveMember(target.dataset.userId, target.dataset.userName);
        break;
      case 'leave-group':
        handleLeaveGroup();
        break;
      case 'open-char':
        handleOpenChar(target.dataset.id, target.dataset.mode);
        break;
      case 'unassign-char':
        handleUnassign(target.dataset.id, target.dataset.name);
        break;
      default:
        break;
    }
  }

  function onSubmit(ev) {
    const form = ev.target instanceof Element ? ev.target.closest('form[data-form]') : null;
    if (!form || !page || !page.contains(form)) return;
    ev.preventDefault();
    switch (form.dataset.form) {
      case 'create': handleCreate(form); break;
      case 'join': handleJoin(form); break;
      case 'rename': handleRename(form); break;
      case 'assign': handleAssign(form); break;
      default: break;
    }
  }

  function onInput(ev) {
    const el = ev.target;
    if (!(el instanceof HTMLInputElement) || !page || !page.contains(el)) return;
    if (el.dataset.input === 'equipment-search') {
      equipmentQuery = el.value;
      refreshEquipmentBody();
      return;
    }
    if (el.dataset.input === 'equipment-equipped') {
      equipmentEquippedOnly = el.checked;
      refreshEquipmentBody();
      return;
    }
    if (el.classList.contains('groups-code-input')) {
      const pos = el.selectionStart;
      const cleaned = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (cleaned !== el.value) {
        el.value = cleaned;
        try { if (pos != null) el.setSelectionRange(Math.min(pos, cleaned.length), Math.min(pos, cleaned.length)); } catch { /* ignore */ }
      }
      el.classList.remove('error');
    }
  }

  function onKeydown(ev) {
    // Enter or Space on a folding heading acts like a click.
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target instanceof Element && ev.target.matches('[data-action="equipment-toggle"]')) {
      ev.preventDefault();
      ev.target.click();
      return;
    }
    if (ev.key === 'Escape' && renaming && page && page.contains(ev.target)) {
      renaming = false;
      render();
    }
  }

  function subscribeWs() {
    if (wsSubscribed) return;
    const ws = cloud()?.ws;
    if (!ws || typeof ws.on !== 'function') return;
    wsSubscribed = true;
    ws.on('group.updated', (msg) => {
      const id = msg?.groupId;
      if (!mounted) return;
      if (view === 'detail' && currentGroupId && id === currentGroupId) {
        if (isPageVisible()) { if (!busy) showDetail(id); }
        else loadGroup(id).catch(() => {});
        return;
      }
      // List view or another group: keep the cache fresh; rerender only when visible.
      loadGroups().then(() => { if (isPageVisible() && view === 'list') render(); }).catch(() => {});
    });
    // A player changed a character: the app applies the update first, then
    // the equipment overview is redrawn from it.
    for (const type of ['character.created', 'character.updated', 'character.deleted', 'characters.refresh']) {
      ws.on(type, () => {
        if (mounted && view === 'detail' && isPageVisible()) setTimeout(refreshEquipmentBody, 150);
      });
    }
    ws.on('group.deleted', (msg) => {
      const id = msg?.groupId;
      if (!mounted || id == null) return;
      uncacheGroup(id);
      if (view === 'detail' && currentGroupId === id) {
        const name = currentGroup?.name;
        currentGroup = null;
        notify(name ? `The group "${name}" was deleted by its GM` : 'This group was deleted by its GM', 'warning');
        if (isPageVisible()) navigate('#/groups');
        else view = 'list';
        return;
      }
      if (isPageVisible() && view === 'list') render();
    });
  }

  // ---- public API -----------------------------------------------------------
  function mount() {
    if (mounted && page && document.body.contains(page)) return page;
    const container = document.getElementById('cloudPages') || document.body;
    page = document.getElementById(PAGE_ID);
    if (!page) {
      page = document.createElement('div');
      page.id = PAGE_ID;
      page.className = 'cloud-page page-sheet groups-page';
      page.style.display = 'none';
      container.appendChild(page);
    }
    if (!page.dataset.wired) {
      page.addEventListener('click', onClick);
      page.addEventListener('submit', onSubmit);
      page.addEventListener('input', onInput);
      page.addEventListener('keydown', onKeydown);
      page.dataset.wired = '1';
    }
    mounted = true;
    subscribeWs();
    return page;
  }

  function show(route, params) {
    mount();
    subscribeWs(); // in case OLCloud loaded after mount()
    params = params || {};
    const a = app();
    if (a && typeof a.showPage === 'function') {
      try { a.showPage(PAGE_ID); } catch (err) { console.error('[OLGroupsUI] showPage failed', err); }
    } else if (page) {
      page.style.display = '';
    }
    if (route === 'group' && params.id) {
      showDetail(String(params.id));
    } else {
      if (route === 'group') notify('No group selected', 'warning');
      showList();
    }
  }

  window.OLGroupsUI = { mount, show, refresh, loadGroups, getCachedGroups, PAGE_ID };
})();
