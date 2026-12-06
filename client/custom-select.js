/**
 * Custom dropdown for a native <select> (window.OLCustomSelect).
 *
 * The native popup cannot be styled, so option classes such as `is-unmet`
 * (requirements not met: red) or `is-taken` (greyed out) would be invisible
 * there. enhance(select) hides the select and shows a button plus a listbox in
 * the sheet's style instead. The select stays the source of truth: script.js
 * keeps filling its options, reading `.value` and listening for `change`; the
 * widget mirrors it (a MutationObserver on options, `disabled` and `class`, and
 * sync() after programmatic value changes) and writes choices back with a
 * bubbling `change` event.
 *
 * Every <select> of the app gets this widget automatically: the ones in the
 * page at start, and any that are added later (a MutationObserver on the
 * body). A select marked `data-native`, or one with `multiple` / `size`, is
 * left alone. Because the select stays the source of truth, existing code
 * needs no changes: setting `.value` / `.selectedIndex` (or `option.selected`)
 * from code updates the widget, hiding or showing the select (inline
 * `display`, `hidden`) hides or shows the widget, and `select.focus()` moves
 * the focus to it. The select's own classes are mirrored on the widget as
 * `cs--<class>` so layout rules can address it.
 *
 * Keyboard: Enter/Space/ArrowDown opens; arrows, Home/End, PageUp/PageDown move;
 * Enter picks; Escape/Tab close. Long lists get a filter field at the top.
 */
(function () {
  const FILTER_MIN_OPTIONS = 12;
  let openWidget = null;
  let counter = 0;

  function closeOpen() {
    if (openWidget) openWidget.close();
  }

  document.addEventListener('pointerdown', (event) => {
    if (openWidget && !openWidget.root.contains(event.target)) closeOpen();
  });
  window.addEventListener('resize', closeOpen);

  function enhance(select) {
    if (!select || select.dataset.customSelect === 'on') return select && select._customSelect;
    select.dataset.customSelect = 'on';
    const id = select.id || 'cs' + (++counter);

    const root = document.createElement('div');
    root.className = 'cs';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cs-button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.id = id + '-cs-button';
    const label = document.querySelector(`label[for="${CSS.escape(select.id || '')}"]`);
    if (label) {
      if (!label.id) label.id = id + '-label';
      button.setAttribute('aria-labelledby', label.id + ' ' + button.id);
      label.addEventListener('click', (e) => { e.preventDefault(); button.focus(); });
    }
    const buttonText = document.createElement('span');
    buttonText.className = 'cs-button-text';
    button.appendChild(buttonText);

    const popup = document.createElement('div');
    popup.className = 'cs-popup';
    popup.hidden = true;
    const filter = document.createElement('input');
    filter.type = 'text';
    filter.className = 'cs-filter';
    filter.placeholder = 'Type to filter…';
    filter.setAttribute('aria-label', 'Filter the list');
    const list = document.createElement('ul');
    list.className = 'cs-list';
    list.setAttribute('role', 'listbox');
    list.id = id + '-cs-list';
    button.setAttribute('aria-controls', list.id);
    popup.appendChild(filter);
    popup.appendChild(list);

    root.appendChild(button);
    root.appendChild(popup);
    select.classList.add('cs-native');
    select.setAttribute('tabindex', '-1');
    select.setAttribute('aria-hidden', 'true');
    select.insertAdjacentElement('afterend', root);
    select.classList.forEach((name) => { if (name !== 'cs-native') root.classList.add('cs--' + name); });
    // Code that focuses the select means the visible control.
    select.focus = (options) => button.focus(options);

    let items = [];      // [{ option, li }] of the rendered (visible) options
    let active = -1;     // index into items

    function optionState(option) {
      if (option.classList.contains('is-unmet')) return 'unmet';
      if (option.classList.contains('is-taken')) return 'taken';
      return 'ok';
    }

    function sync() {
      const chosen = select.options[select.selectedIndex];
      buttonText.textContent = chosen ? chosen.textContent : '';
      root.classList.toggle('is-placeholder', !chosen || chosen.value === '');
      root.classList.toggle('is-unmet', !!chosen && optionState(chosen) === 'unmet');
      root.classList.toggle('is-disabled', select.disabled);
      root.classList.toggle('is-invalid', select.classList.contains('is-invalid') || select.classList.contains('error'));
      // Follow code that hides or shows the select itself.
      root.hidden = select.hidden || select.style.display === 'none';
      button.disabled = select.disabled;
      if (select.disabled) close();
      if (!popup.hidden) renderList();
    }

    function renderList() {
      const query = filter.value.trim().toLowerCase();
      list.innerHTML = '';
      items = [];
      let pendingGroup = null; // optgroup header, added before its first visible option
      Array.from(select.options).forEach((option, index) => {
        if (query && !option.textContent.toLowerCase().includes(query)) return;
        if (query && option.value === '') return;
        const group = option.parentElement && option.parentElement.tagName === 'OPTGROUP' ? option.parentElement : null;
        if (group && group !== pendingGroup) {
          pendingGroup = group;
          const head = document.createElement('li');
          head.className = 'cs-group' + (group.className ? ' ' + group.className : '');
          head.setAttribute('role', 'presentation');
          head.textContent = group.label;
          list.appendChild(head);
        }
        const li = document.createElement('li');
        li.className = 'cs-option';
        li.id = `${id}-cs-opt-${index}`;
        li.setAttribute('role', 'option');
        li.textContent = option.textContent;
        const state = optionState(option);
        if (state !== 'ok') li.classList.add('is-' + state);
        if (option.value === '') li.classList.add('is-placeholder');
        if (option.title) li.title = option.title;
        const disabled = option.disabled;
        if (disabled) li.setAttribute('aria-disabled', 'true');
        const selected = index === select.selectedIndex;
        li.setAttribute('aria-selected', String(selected));
        li.addEventListener('pointerenter', () => setActive(items.findIndex((it) => it.li === li), false));
        li.addEventListener('click', () => { if (!disabled) choose(option); });
        list.appendChild(li);
        items.push({ option, li });
      });
      if (!items.length) {
        const empty = document.createElement('li');
        empty.className = 'cs-empty';
        empty.textContent = 'No match';
        list.appendChild(empty);
      }
      const current = items.findIndex((it) => it.option.index === select.selectedIndex);
      setActive(current >= 0 ? current : firstEnabled(0, 1), true);
    }

    function firstEnabled(from, step) {
      for (let i = from; i >= 0 && i < items.length; i += step) {
        if (!items[i].option.disabled) return i;
      }
      return -1;
    }

    function setActive(index, scroll) {
      items.forEach((it, i) => it.li.classList.toggle('is-active', i === index));
      active = index;
      const it = items[index];
      if (it) {
        button.setAttribute('aria-activedescendant', it.li.id);
        if (scroll) it.li.scrollIntoView({ block: 'nearest' });
      } else {
        button.removeAttribute('aria-activedescendant');
      }
    }

    function move(step) {
      if (!items.length) return;
      let i = active < 0 ? (step > 0 ? -1 : items.length) : active;
      for (let n = 0; n < items.length; n++) {
        i = Math.min(items.length - 1, Math.max(0, i + step));
        if (!items[i].option.disabled) break;
      }
      setActive(i, true);
    }

    function choose(option) {
      const changed = select.value !== option.value || select.selectedIndex !== option.index;
      select.selectedIndex = option.index;
      close();
      button.focus();
      sync();
      if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function open() {
      if (select.disabled || !popup.hidden) return;
      closeOpen();
      filter.value = '';
      filter.hidden = select.options.length < FILTER_MIN_OPTIONS;
      popup.hidden = false;
      root.classList.add('is-open');
      button.setAttribute('aria-expanded', 'true');
      // Open upwards when there is no room below
      const rect = button.getBoundingClientRect();
      root.classList.toggle('opens-up', window.innerHeight - rect.bottom < 260 && rect.top > window.innerHeight - rect.bottom);
      openWidget = widget;
      renderList();
      if (!filter.hidden) filter.focus();
    }

    function close() {
      if (popup.hidden) return;
      popup.hidden = true;
      root.classList.remove('is-open');
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-activedescendant');
      if (openWidget === widget) openWidget = null;
    }

    function onKey(event) {
      const isOpen = !popup.hidden;
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          if (!isOpen) open(); else move(1);
          break;
        case 'ArrowUp':
          event.preventDefault();
          if (isOpen) move(-1);
          break;
        case 'PageDown':
          if (isOpen) { event.preventDefault(); move(8); }
          break;
        case 'PageUp':
          if (isOpen) { event.preventDefault(); move(-8); }
          break;
        case 'Home':
          if (isOpen && event.target !== filter) { event.preventDefault(); setActive(firstEnabled(0, 1), true); }
          break;
        case 'End':
          if (isOpen && event.target !== filter) { event.preventDefault(); setActive(firstEnabled(items.length - 1, -1), true); }
          break;
        case 'Enter':
          event.preventDefault();
          if (!isOpen) open();
          else if (items[active] && !items[active].option.disabled) choose(items[active].option);
          break;
        case ' ':
          if (event.target === filter) break;
          event.preventDefault();
          if (!isOpen) open();
          else if (items[active] && !items[active].option.disabled) choose(items[active].option);
          break;
        case 'Escape':
          if (isOpen) { event.preventDefault(); close(); button.focus(); }
          break;
        case 'Tab':
          close();
          break;
        default:
          // Type-ahead on the button: jump to the first option starting with the letter
          if (event.target === button && event.key.length === 1 && /\S/.test(event.key)) {
            if (!isOpen) open();
            if (!filter.hidden) { filter.value = event.key; filter.focus(); event.preventDefault(); renderList(); return; }
            const key = event.key.toLowerCase();
            const i = items.findIndex((it) => !it.option.disabled && it.option.textContent.replace(/^\[\d+\]\s*/, '').toLowerCase().startsWith(key));
            if (i >= 0) setActive(i, true);
          }
      }
    }

    button.addEventListener('click', () => (popup.hidden ? open() : close()));
    button.addEventListener('keydown', onKey);
    filter.addEventListener('keydown', onKey);
    filter.addEventListener('input', renderList);
    select.addEventListener('change', sync);
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'class', 'style', 'hidden'] });

    const widget = { root, button, sync, open, close };
    select._customSelect = widget;
    sync();
    return widget;
  }

  /** Re-read the select after its value was set from code (no change event). */
  function sync(select) {
    if (select && select._customSelect) select._customSelect.sync();
  }

  // ---- every select of the app ----------------------------------------------

  function wanted(select) {
    return select instanceof HTMLSelectElement && select.dataset.customSelect !== 'on' &&
      !select.hasAttribute('data-native') && !select.multiple && !(select.size > 1);
  }

  function enhanceAll(scope) {
    const rootNode = scope || document;
    if (rootNode instanceof HTMLSelectElement) { if (wanted(rootNode)) enhance(rootNode); return; }
    if (!rootNode.querySelectorAll) return;
    rootNode.querySelectorAll('select').forEach((select) => { if (wanted(select)) enhance(select); });
  }

  // Setting the value from code fires no event: tell the widget.
  function patchProperty(proto, name, selectOf) {
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc || !desc.set || !desc.configurable) return;
    Object.defineProperty(proto, name, {
      configurable: true,
      enumerable: desc.enumerable,
      get: desc.get,
      set(value) {
        desc.set.call(this, value);
        const select = selectOf(this);
        if (select && select._customSelect) select._customSelect.sync();
      },
    });
  }
  patchProperty(HTMLSelectElement.prototype, 'value', (el) => el);
  patchProperty(HTMLSelectElement.prototype, 'selectedIndex', (el) => el);
  patchProperty(HTMLOptionElement.prototype, 'selected', (el) => el.closest('select'));

  function start() {
    enhanceAll(document);
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) enhanceAll(node);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
    // A form reset changes values without events.
    document.addEventListener('reset', (event) => {
      setTimeout(() => event.target.querySelectorAll && event.target.querySelectorAll('select').forEach(sync), 0);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.OLCustomSelect = { enhance, enhanceAll, sync };
})();
