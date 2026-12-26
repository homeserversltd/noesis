(() => {
  'use strict';
  const modal = document.querySelector('#secrets-modal');
  const slot = document.querySelector('#secrets-modal-slot');
  const feedback = modal.querySelector('[data-secrets-feedback]');
  const opener = document.querySelector('[data-secrets-open] button');
  let generation = 0;
  let busy = false;
  function setLoading(button, loading) {
    if (!button) return;
    if (loading) {
      button.dataset.loadingWasDisabled = String(button.disabled);
      button.disabled = true;
    } else {
      button.disabled = button.dataset.loadingWasDisabled === 'true';
      delete button.dataset.loadingWasDisabled;
    }
    button.classList.toggle('ui-button--loading', loading);
    if (loading) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }
  function scrubPayload(value) {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (value[key] && typeof value[key] === 'object') scrubPayload(value[key]);
      else value[key] = '';
    }
  }
  function clearPasswords(root) {
    root?.querySelectorAll('input[type="password"], [data-keys-secret-primary], [data-keys-secret-confirm]')
      .forEach(input => { if ('value' in input) input.value = ''; });
  }
  function submitButton(form) {
    return form.querySelector('button[type="submit"], input[type="submit"], .ui-button[type="submit"], .ui-button:not([type])');
  }
  function attendanceLapsed(response, receipt) {
    return window.noesisIsAttendanceLapsed?.(response.status, receipt) === true;
  }
  function showToast(message, kind) {
    try { window.showNoesisToast?.(message, kind); } catch (_) { /* Toasts are optional feedback. */ }
  }
  async function attendedPost(action, payload) {
    let body = JSON.stringify(payload);
    try {
      const response = await window.noesisFetchAttended(action, () => ({
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1',
          ...window.noesisAttendanceHeaders() },
        body,
      }));
      return response;
    } finally {
      body = '';
      scrubPayload(payload);
    }
  }

  function reset() {
    const root = slot.querySelector('[data-keys-modal-root]');
    if (root) window.CrownKeysModal?.reset(root);
    slot.querySelectorAll('input:not([type="hidden"])').forEach(input => { input.value = ''; });
  }
  function close() {
    generation++;
    reset();
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
  }
  function upgradeNamedAboutInputs() {
    const template = modal.querySelector('template[data-named-key-about-input]');
    if (!template) return;
    slot.querySelectorAll('form[data-keys-kind="named"] input[name="about"][type="hidden"]').forEach(hidden => {
      const field = template.content.firstElementChild.cloneNode(true);
      const input = field.matches('input[name="about"]') ? field : field.querySelector('input[name="about"]');
      if (!input) return;
      input.value = hidden.value;
      hidden.replaceWith(field);
    });
  }
  async function refresh(turn, resetAfterResponse = false) {
    const response = await fetch('/secrets/body', { cache: 'no-store' });
    if (!response.ok) throw new Error('unavailable');
    const body = await response.text();
    if (turn !== generation || !window.noesisAttendanceHeaders()) return false;
    if (resetAfterResponse) reset();
    slot.innerHTML = body;
    upgradeNamedAboutInputs();
    return true;
  }
  opener.addEventListener('click', async () => {
    if (modal.open || busy) return;
    const turn = ++generation;
    busy = true;
    setLoading(opener, true);
    feedback.textContent = '';
    try {
      if (!window.noesisAttendanceHeaders() && typeof window.noesisRequestAttendance === 'function' &&
          !await window.noesisRequestAttendance()) throw new Error('attendance unavailable');
      if (await refresh(turn)) modal.showModal();
      else if (turn === generation) {
        feedback.textContent = 'Your Admin Mode session could not be renewed. Try again.';
        modal.showModal();
      }
    } catch (_) {
      if (turn === generation) {
        slot.replaceChildren();
        feedback.textContent = 'Keys are unavailable. Please try again.';
        modal.showModal();
      }
    } finally {
      busy = false;
      setLoading(opener, false);
    }
  });
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  modal.addEventListener('cancel', reset);
  modal.addEventListener('close', () => { if (!modal.open) { generation++; reset(); } });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);

  modal.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.matches('form[data-vault-auto-unlock]')) {
      event.preventDefault();
      const disable = form.dataset.vaultAutoUnlock === 'disable';
      const input = disable ? form.elements.namedItem('passphrase') : null;
      let passphrase = input instanceof HTMLInputElement ? input.value : '';
      if (input instanceof HTMLInputElement) input.value = '';
      if (!modal.open || busy) { passphrase = ''; return; }
      const turn = generation;
      const body = disable ? { enabled: false, passphrase } : { enabled: true };
      passphrase = '';
      busy = true;
      const submit = submitButton(form);
      setLoading(submit, true);
      feedback.textContent = 'Saving…';
      try {
        const response = await attendedPost(form.getAttribute('action'), body);
        const html = await response.text();
        let receipt = null;
        if (!(response.headers.get('content-type') || '').includes('text/html')) {
          try { receipt = JSON.parse(html); } catch (_) { receipt = null; }
        }
        if (turn !== generation || !modal.open) return;
        if (!response.ok || attendanceLapsed(response, receipt)) {
          feedback.textContent = attendanceLapsed(response, receipt)
            ? 'Your Admin Mode session could not be renewed. Try again.'
            : 'The auto-unlock change could not be confirmed. Please try again.';
        } else if ((response.headers.get('content-type') || '').includes('text/html')) {
          slot.innerHTML = html;
          upgradeNamedAboutInputs();
          feedback.textContent = '';
        } else {
          feedback.textContent = 'The auto-unlock change could not be confirmed. Please try again.';
        }
      } catch (_) {
        if (turn === generation && modal.open) feedback.textContent = 'The box could not confirm the auto-unlock change.';
      } finally {
        passphrase = '';
        if (input instanceof HTMLInputElement) input.value = '';
        busy = false;
        setLoading(submit, false);
        document.dispatchEvent(new Event('noesis:refresh'));
      }
      return;
    }
    const isKey = form.matches('form[data-keys-modal-form]');
    const isDelete = form.matches('.ui-keys-danger-zone form[data-confirm]');
    if (!isKey && !isDelete) return;
    // The kit's capture listener has already confirmed Delete exactly once.
    const declined = event.defaultPrevented;
    event.preventDefault();
    if (declined || !modal.open || busy) return;
    const turn = generation;
    let body, secretValue = '';
    if (isDelete) {
      body = { name: form.dataset.keysDeleteName };
      if (!body.name) return;
    } else {
      if (!window.CrownKeysModal?.syncForm(form)) {
        clearPasswords(form);
        feedback.textContent = 'Check the key values and try again.';
        return;
      }
      secretValue = form.querySelector('[data-keys-secret-primary]').value;
      const kind = form.dataset.keysKind;
      if (kind === 'builtin') body = { value: secretValue };
      else if (kind === 'guided') {
        const {keysName: name, keysUsernameName, keysAbout} = form.dataset;
        const usernameInput = form.elements.namedItem(keysUsernameName);
        const username = (usernameInput?.value || '').trim();
        if (!name || !username || usernameInput.value.includes(secretValue) || username.includes(secretValue)) {
          if (usernameInput) usernameInput.value = '';
          clearPasswords(form);
          secretValue = '';
          window.CrownKeysModal.syncForm(form);
          feedback.textContent = 'Enter your login name and keep your password out of that field.';
          return;
        }
        // Preserve the existing note that recipe intake reads to find the login email.
        const about = name.toLowerCase() === 'recipya_password'
          ? `Recipya login password for ${username} at https://recipes.home.arpa`
          : `${keysAbout} · Login: ${username}`;
        body = { name, about, value: secretValue };
        usernameInput.value = '';
        secretValue = '';
      } else if (kind === 'named' || kind === 'add') {
        const name = form.elements.namedItem('name')?.value || '';
        const about = form.elements.namedItem('about')?.value || null;
        if (secretValue && (name.includes(secretValue) || (about && about.includes(secretValue)))) {
          clearPasswords(form);
          secretValue = '';
          feedback.textContent = 'Keep the key value out of its name and description.';
          return;
        }
        body = { name, about, value: secretValue };
      } else {
        clearPasswords(form);
        secretValue = '';
        feedback.textContent = 'Choose a key type and try again.';
        return;
      }
    }
    const action = form.getAttribute('action');
    clearPasswords(form);
    const submit = submitButton(form);
    busy = true;
    setLoading(submit, true);
    feedback.textContent = isDelete ? 'Deleting…' : 'Saving…';
    try {
      const response = await attendedPost(action, body);
      secretValue = '';
      const receipt = await response.json().catch(() => null);
      if (turn !== generation || !modal.open) return;
      if (!response.ok || receipt?.ok !== true) {
        feedback.textContent = attendanceLapsed(response, receipt)
          ? 'Your Admin Mode session could not be renewed. Try again.' : 'The change could not be confirmed. Please try again.';
        return;
      }
      showToast(isDelete ? 'Key deleted.' : 'Key saved.', 'success');
      const refreshed = await refresh(turn, true);
      if (modal.open) feedback.textContent = refreshed ? (isDelete ? 'Key deleted.' : 'Key saved.')
        : 'The change was saved, but the keys could not be refreshed. Try again.';
    } catch (_) {
      if (turn === generation && modal.open) feedback.textContent = 'The box could not confirm the change or refresh the keys.';
    } finally {
      secretValue = '';
      scrubPayload(body);
      clearPasswords(form);
      busy = false;
      setLoading(submit, false);
      document.dispatchEvent(new Event('noesis:refresh'));
    }
  });
})();
