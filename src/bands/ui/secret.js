(() => {
  'use strict';
  const selector = '[data-secret-form]';
  const pending = new WeakSet();
  const words = { ok: 'OK', saved: 'Saved', unset: 'Not set', saving: 'Saving', error: 'Error' };
  let adminGeneration = 0, modalOpening = 0;

  const feedback = form => form.querySelector('[data-secret-feedback]');
  const clear = form => form.querySelectorAll('input').forEach(input => { input.value = ''; });
  const modal = document.querySelector('[data-secret-modal-backdrop]');
  const opener = document.querySelector('[data-secrets-open] button');

  function collapse(form) {
    form.removeAttribute('data-secret-open');
    clear(form);
  }
  function collapseAll() {
    modal.querySelectorAll(selector).forEach(collapse);
  }
  function closeModal() {
    collapseAll();
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
  }
  opener.addEventListener('click', () => {
    if (window.noesisAttendanceHeaders() === null || modal.open) return;
    modalOpening++;
    modal.showModal();
  });
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) closeModal();
  });
  document.addEventListener('noesis:admin-exit', closeModal);
  window.addEventListener('pagehide', closeModal);
  const disable = (form, disabled) => form.querySelectorAll('input, button').forEach(control => { control.disabled = disabled; });
  const posture = form => form.dataset.secretForm === 'named' ? 'saved'
    : form.dataset.secretPresent === 'true' && form.dataset.secretReady === 'true' ? 'ok' : 'unset';
  function state(form, value, word = words[value]) {
    form.dataset.state = value;
    form.querySelector('[data-secret-word]').textContent = word;
  }
  function error(form, message) {
    state(form, 'error');
    feedback(form).textContent = message;
  }

  modal.addEventListener('click', event => {
    const button = event.target.closest('[data-secret-edit], [data-secret-cancel]');
    const form = button?.closest(selector);
    if (!form || button.disabled || pending.has(form) || form.hasAttribute('data-secret-disabled')) return;
    feedback(form).textContent = '';
    state(form, posture(form));
    if (button.hasAttribute('data-secret-cancel')) {
      collapse(form);
      form.querySelector('[data-secret-edit]').focus();
      return;
    }
    form.setAttribute('data-secret-open', '');
    form.querySelector('input:not(:disabled)')?.focus();
  });

  // The kit input defaults to required; the register and door allow null about.
  const aboutInput = document.querySelector('[data-secret-form="any"] input[name="about"]');
  if (aboutInput) aboutInput.required = false;
  document.querySelectorAll('[data-secret-disabled]').forEach(form => disable(form, true));

  // The server owns built-in form shapes. Only a change to their definitions
  // replaces this slot; named tiles and ordinary posture pulls stay in place.
  const builtins = document.querySelector('[data-secret-builtins]');
  let mountedVersion = builtins?.dataset.secretVersion;
  let loadingBuiltins = false;
  async function projectBuiltins() {
    if (!builtins || loadingBuiltins || builtins.dataset.secretVersion === mountedVersion) return;
    const requested = builtins.dataset.secretVersion;
    loadingBuiltins = true;
    try {
      const response = await fetch('/secrets/builtin-tiles', { cache: 'no-store' });
      if (!response.ok) return;
      const fragment = await response.json();
      if ((fragment.version ?? undefined) !== builtins.dataset.secretVersion) return;
      const mold = document.createElement('template');
      mold.innerHTML = fragment.html;
      mold.content.querySelectorAll('[data-secret-disabled]').forEach(form => disable(form, true));
      builtins.replaceChildren(mold.content);
      mountedVersion = builtins.dataset.secretVersion;
    } catch (_) {
      // Keep the mounted forms; another observation can retry the fragment.
    } finally {
      loadingBuiltins = false;
      if (builtins.dataset.secretVersion !== requested) projectBuiltins();
    }
  }
  document.addEventListener('noesis:projected', () => {
    projectBuiltins();
    document.querySelectorAll(selector).forEach(form => {
      if (form.dataset.secretForm === 'named') {
        form.querySelector('.ui-secret-tile__label').textContent = form.dataset.secretLabel || form.dataset.secretName;
        const about = form.querySelector('.ui-secret-tile__about');
        about.textContent = form.dataset.secretAbout ?? '';
        about.hidden = !form.dataset.secretAbout;
      }
      if (!pending.has(form) && form.dataset.state !== 'error') state(form, posture(form));
    });
  });
  document.addEventListener('noesis:admin-exit', () => {
    adminGeneration++;
    document.querySelectorAll(selector).forEach(form => {
      feedback(form).textContent = '';
      if (!pending.has(form)) state(form, posture(form));
    });
  });

  function refusal(signal, status, maybeSaved = false) {
    if (maybeSaved) return 'The box may have saved it; put it again to be sure.';
    if (signal === 'noesis-secret-door-undeclared') return 'This box has no door for it';
    if (status === 401 || status === 403) return 'Enter Admin Mode and try again.';
    if (status === 423) return 'Unlock the vault and try again.';
    switch (signal) {
      case 'keyman-secret-name-builtin': return 'That name belongs to a built-in secret.';
      case 'keyman-secret-name-held': return 'That name is held by the box.';
      case 'keyman-secret-name-invalid': return 'Use letters, digits and underscores, up to 64.';
      case 'keyman-secret-about-invalid': return 'Use up to 200 characters without control characters for what it’s for.';
      case 'keyman-secret-value-invalid': return "The value can't contain quotes or line breaks, and is at most 511 bytes.";
      case 'keyman-secret-request-invalid': return 'Check the name, description and value, then try again.';
      case 'keyman-secret-not-found': return 'That key no longer exists.';
      case 'noesis-secret-delete-readback-unavailable': return 'The key was deleted, but the list hasn’t refreshed yet.';
      case 'noesis-secret-delete-refused':
      case 'noesis-secret-delete-reply-invalid': return 'The box did not confirm deletion. Please try again.';
      case 'noesis-secret-register-unavailable':
      case 'caduceus-unreachable': return 'The box’s settings are unavailable. Please try again.';
      default: return 'This secret could not be confirmed. Please try again.';
    }
  }

  function erase(body) {
    // JS strings are immutable; discard each reference, including before await.
    for (const key of Object.keys(body)) body[key] = '';
  }

  modal.addEventListener('click', async event => {
    const button = event.target.closest('[data-secret-delete]');
    const form = button?.closest('[data-secret-form="named"]');
    if (!modal.open || !form || button.disabled || pending.has(form)) return;
    const name = form.dataset.secretName;
    if (!name) return;
    if (window.noesisAttendanceHeaders() === null) { error(form, refusal(null, 401)); return; }
    const generation = adminGeneration, opening = modalOpening;
    if (!await window.noesisConfirm('Delete the key ' + name + '?', 'Delete key')) return;
    if (generation !== adminGeneration || opening !== modalOpening || !modal.open || !form.isConnected ||
        form.dataset.secretName !== name || button.disabled || pending.has(form)) return;
    const headers = window.noesisAttendanceHeaders();
    if (headers === null) return;

    clear(form);
    pending.add(form);
    disable(form, true);
    state(form, 'saving', 'Deleting');
    feedback(form).textContent = '';
    try {
      const response = await fetch('/keyman/secret/delete', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
        body: JSON.stringify({ name }),
      });
      const receipt = await response.json().catch(() => null);
      if (generation !== adminGeneration || !form.isConnected) return;
      if (response.ok && receipt?.ok === true) form.remove();
      else error(form, refusal(receipt?.signal ?? 'noesis-secret-delete-reply-invalid', response.status));
    } catch (_) {
      if (generation === adminGeneration && form.isConnected) error(form, refusal('caduceus-unreachable'));
    } finally {
      pending.delete(form);
      if (form.isConnected) {
        disable(form, false);
        if (generation !== adminGeneration) state(form, posture(form));
      }
      document.dispatchEvent(new Event('noesis:refresh'));
    }
  });

  document.addEventListener('submit', async event => {
    const form = event.target.closest(selector);
    if (!form) return;
    event.preventDefault();
    if (!form.hasAttribute('data-secret-open')) return;
    if (pending.has(form) || form.hasAttribute('data-secret-disabled')) { clear(form); return; }
    const headers = window.noesisAttendanceHeaders();
    if (!headers) { clear(form); error(form, refusal(null, 401)); return; }
    const generation = adminGeneration;
    const builtin = form.dataset.secretForm === 'builtin';
    const body = {};
    try {
      body.value = form.querySelector('input[type="password"]').value;
      if (!builtin) {
        const any = form.dataset.secretForm === 'any';
        body.name = any ? form.querySelector('input[name="name"]').value : form.dataset.secretName;
        body.about = any ? (form.querySelector('input[name="about"]').value || null) : (form.dataset.secretAbout ?? null);
      }
      clear(form);

      pending.add(form);
      disable(form, true);
      state(form, 'saving');
      feedback(form).textContent = '';
      const sending = fetch(builtin ? `/secret/${encodeURIComponent(form.dataset.secretName)}` : '/keyman/secret', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
        body: JSON.stringify(body),
      });
      erase(body);
      const response = await sending;
      const receipt = await response.json().catch(() => null);
      if (generation !== adminGeneration) return;
      if (response.ok && receipt?.ok === true) {
        collapseAll();
        if (!form.isConnected) return;
        state(form, posture(form));
        feedback(form).textContent = receipt.restarted === true ? 'Saved; restarted' : 'Saved';
      } else if (form.isConnected) {
        error(form, refusal(receipt?.firstMissingSignal, response.status, receipt?.maybeSaved === true));
      }
    } catch (_) {
      if (generation === adminGeneration && form.isConnected) error(form, refusal('caduceus-unreachable'));
    } finally {
      erase(body);
      clear(form);
      if (pending.delete(form)) {
        disable(form, false);
        if (generation !== adminGeneration) state(form, posture(form));
        document.dispatchEvent(new Event('noesis:refresh'));
      }
    }
  });
})();
