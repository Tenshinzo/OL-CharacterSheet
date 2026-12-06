/**
 * OLDialogs – questions to the user in the app's own style, instead of the
 * browser's confirm() and prompt(). Both return a promise:
 *
 *   OLDialogs.confirm({ title, message, confirmLabel, cancelLabel, danger })
 *     -> true when confirmed; false on Cancel, Escape or a click beside it.
 *   OLDialogs.prompt({ title, message, label, value, placeholder,
 *                      confirmLabel, cancelLabel, maxLength, required })
 *     -> the entered text (trimmed), or null when cancelled.
 *
 * `message` is plain text; blank lines separate paragraphs. `danger` (default
 * true for confirm) makes the confirm button red. The safe button has the
 * focus when a confirmation opens, so a key that is still held down cannot
 * confirm by accident. Do not use confirm(), prompt() or alert() in new code.
 */
(function () {
  'use strict';

  let counter = 0;

  function build({ title, message, danger, confirmLabel, cancelLabel }) {
    const id = 'olDialog' + (++counter);
    const modal = document.createElement('div');
    modal.className = 'modal confirm-dialog';
    modal.style.display = 'block';
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', id + 'Title');
    const content = document.createElement('div');
    content.className = 'modal-content';
    const heading = document.createElement('h2');
    heading.id = id + 'Title';
    heading.textContent = title || 'Are you sure?';
    content.appendChild(heading);
    const body = document.createElement('div');
    body.className = 'confirm-dialog-body';
    String(message || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).forEach((paragraph) => {
      const p = document.createElement('p');
      p.textContent = paragraph;
      body.appendChild(p);
    });
    content.appendChild(body);
    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = cancelLabel || 'Cancel';
    const confirm = document.createElement('button');
    confirm.type = 'submit';
    confirm.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    confirm.textContent = confirmLabel || 'OK';
    actions.append(cancel, confirm);
    modal.appendChild(content);
    return { modal, content, body, actions, cancel, confirm };
  }

  // Show a dialog and resolve with what `result()` returns on confirm, or
  // with `cancelled` otherwise.
  function run(parts, focusEl, result, cancelled) {
    return new Promise((resolve) => {
      const opener = document.activeElement;
      let done = false;
      const close = (value) => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        parts.modal.remove();
        if (opener && document.contains(opener) && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
        resolve(value);
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); close(cancelled); }
      };
      parts.cancel.addEventListener('click', () => close(cancelled));
      parts.confirm.addEventListener('click', (ev) => {
        ev.preventDefault();
        const value = result();
        if (value !== undefined) close(value);
      });
      parts.modal.addEventListener('click', (ev) => { if (ev.target === parts.modal) close(cancelled); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(parts.modal);
      focusEl.focus({ preventScroll: true });
      if (typeof focusEl.select === 'function') focusEl.select();
    });
  }

  function confirm(options) {
    const o = Object.assign({ danger: true }, options);
    const parts = build(o);
    parts.modal.setAttribute('role', 'alertdialog');
    parts.content.appendChild(parts.actions);
    return run(parts, parts.cancel, () => true, false);
  }

  function prompt(options) {
    const o = Object.assign({ danger: false, required: true }, options);
    const parts = build(o);
    parts.modal.setAttribute('role', 'dialog');
    const group = document.createElement('div');
    group.className = 'form-group';
    const input = document.createElement('input');
    input.type = 'text';
    input.id = 'olDialogInput' + counter;
    input.value = o.value || '';
    input.maxLength = o.maxLength || 200;
    if (o.placeholder) input.placeholder = o.placeholder;
    input.autocomplete = 'off';
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = o.label || 'Value';
    group.append(label, input);
    parts.content.append(group, parts.actions);
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); parts.confirm.click(); }
    });
    input.addEventListener('input', () => input.classList.remove('is-invalid'));
    return run(parts, input, () => {
      const value = input.value.trim();
      if (!value && o.required) {
        input.classList.add('is-invalid');
        input.focus();
        return undefined; // stay open
      }
      return value;
    }, null);
  }

  window.OLDialogs = { confirm, prompt };
})();
