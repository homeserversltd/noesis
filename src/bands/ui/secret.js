(() => {
  'use strict';
  const modal = document.querySelector('#secrets-modal');
  const slot = document.querySelector('#secrets-modal-slot');
  const feedback = modal.querySelector('[data-secrets-feedback]');
  const opener = document.querySelector('[data-secrets-open] button');
  let generation = 0;
  let busy = false;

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
  async function refresh(turn) {
    const response = await fetch('/secrets/body', { cache: 'no-store' });
    if (!response.ok) throw new Error('unavailable');
    const body = await response.text();
    if (turn !== generation || !window.noesisAttendanceHeaders()) return false;
    reset();
    slot.innerHTML = body;
    return true;
  }
  opener.addEventListener('click', async () => {
    if (!window.noesisAttendanceHeaders() || modal.open || busy) return;
    const turn = ++generation;
    busy = true;
    feedback.textContent = '';
    try {
      if (await refresh(turn)) modal.showModal();
    } catch (_) {
      if (turn === generation && window.noesisAttendanceHeaders()) {
        slot.replaceChildren();
        feedback.textContent = 'Keys are unavailable. Please try again.';
        modal.showModal();
      }
    } finally { busy = false; }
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
      if (!modal.open || busy) return;
      const headers = window.noesisAttendanceHeaders();
      if (!headers) { reset(); feedback.textContent = 'Enter Admin Mode and try again.'; return; }
      const turn = generation;
      const body = disable ? { enabled: false, passphrase } : { enabled: true };
      passphrase = '';
      busy = true;
      feedback.textContent = 'Saving…';
      try {
        const sending = fetch(form.getAttribute('action'), { method: 'POST', cache: 'no-store',
          headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
          body: JSON.stringify(body) });
        if (disable) body.passphrase = '';
        const response = await sending;
        const html = await response.text();
        if (turn !== generation || !modal.open || !window.noesisAttendanceHeaders()) return;
        if ((response.headers.get('content-type') || '').includes('text/html')) {
          reset(); slot.innerHTML = html; feedback.textContent = '';
        } else {
          feedback.textContent = 'The auto-unlock change could not be confirmed. Please try again.';
        }
      } catch (_) {
        if (turn === generation && modal.open) feedback.textContent = 'The box could not confirm the auto-unlock change.';
      } finally {
        if (disable) body.passphrase = '';
        busy = false;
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
    const headers = window.noesisAttendanceHeaders();
    if (!headers) { reset(); feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    const turn = generation;
    let body;
    if (isDelete) {
      body = { name: form.dataset.keysDeleteName };
      if (!body.name) return;
    } else {
      if (!window.CrownKeysModal?.syncForm(form)) { reset(); return; }
      const value = form.querySelector('[data-keys-secret-primary]').value;
      const kind = form.dataset.keysKind;
      if (kind === 'builtin') body = { value };
      else if (kind === 'named' || kind === 'add') {
        const name = form.elements.namedItem('name')?.value || '';
        const about = form.elements.namedItem('about')?.value || null;
        if (value && (name.includes(value) || (about && about.includes(value)))) {
          reset(); feedback.textContent = 'Keep the key value out of its name and description.'; return;
        }
        body = { name, about, value };
      } else { reset(); return; }
    }
    const action = form.getAttribute('action');
    reset();
    busy = true;
    feedback.textContent = isDelete ? 'Deleting…' : 'Saving…';
    try {
      const sending = fetch(action, { method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
        body: JSON.stringify(body) });
      Object.keys(body).forEach(key => { body[key] = ''; });
      const response = await sending;
      const receipt = await response.json().catch(() => null);
      if (turn !== generation || !modal.open) return;
      if (!response.ok || receipt?.ok !== true) {
        feedback.textContent = response.status === 401 || response.status === 403
          ? 'Enter Admin Mode and try again.' : 'The change could not be confirmed. Please try again.';
        return;
      }
      if (await refresh(turn) && modal.open) feedback.textContent = isDelete ? 'Key deleted.' : 'Key saved.';
    } catch (_) {
      if (turn === generation && modal.open) feedback.textContent = 'The box could not confirm the change or refresh the keys.';
    } finally {
      Object.keys(body).forEach(key => { body[key] = ''; });
      busy = false;
      document.dispatchEvent(new Event('noesis:refresh'));
    }
  });
})();
