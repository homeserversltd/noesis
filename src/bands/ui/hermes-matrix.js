(() => {
  'use strict';
  const opener = document.querySelector('[data-hermes-matrix-open] button');
  if (!opener) return;
  const dialog = document.getElementById(opener.dataset.crownDialogOpen);
  const form = dialog.querySelector('[data-hermes-matrix-form]');
  const homeserver = form.elements.namedItem('homeserver');
  const accessToken = form.elements.namedItem('access_token');
  const allowedUsers = form.elements.namedItem('allowed_users');
  const allowAll = form.elements.namedItem('allow_all_users');
  const save = form.querySelector('[data-hermes-matrix-save]');
  const status = form.querySelector('[data-hermes-matrix-status]');
  const feedback = form.querySelector('[data-hermes-matrix-feedback]');
  const explainSlot = form.querySelector('[data-hermes-matrix-explain]');
  const guideSlot = form.querySelector('[data-hermes-matrix-guide]');
  const plainDot = explainSlot?.firstElementChild?.cloneNode(true);
  const controls = [homeserver, accessToken, allowedUsers, allowAll, save];
  let generation = 0, connecting = false;

  opener.setAttribute('aria-haspopup', 'dialog');
  opener.setAttribute('aria-controls', dialog.id);
  const current = turn => dialog.open && turn === generation;
  function setEditable(enabled) {
    controls.forEach(control => { control.disabled = !enabled; });
  }

  async function readExplanation(turn) {
    if (!plainDot) return;
    try {
      const response = await fetch('/explain/hermes-matrix', { cache: 'no-store', redirect: 'error' });
      if (!response.ok) return;
      const markup = await response.text();
      if (!current(turn)) return;
      const body = new DOMParser().parseFromString(markup, 'text/html').body;
      const dot = body.querySelector('button[data-explain-dot], span[data-explain-disclosure]');
      const guide = body.querySelector('a[data-hermes-matrix-guide-link]');
      if (dot) explainSlot.replaceChildren(dot);
      if (guideSlot) guideSlot.replaceChildren(...(guide ? [guide] : []));
    } catch (_) { /* Keep the plain dot when the explanation cannot be loaded. */ }
  }

  async function readStatus(turn, prefill) {
    try {
      const response = await fetch(form.action, { cache: 'no-store', redirect: 'error' });
      const state = await response.json();
      if (!response.ok || state?.ok !== true) throw new Error('Matrix status unavailable');
      if (!current(turn)) return false;
      status.textContent = [
        state.connected === true ? 'Connected' : 'Not connected',
        `Gateway: ${state.gateway_state || 'Unknown'}`,
        `Hermes user: ${state.user_id || 'Not resolved'}`,
        `Keyman token: ${state.vault_token_present === true ? 'Present' : 'Not present'}`,
      ].join(' · ');
      if (prefill) {
        homeserver.value = state.homeserver || homeserver.placeholder;
        allowedUsers.value = state.allowed_users || '';
        allowAll.checked = state.allow_all_users === true;
      }
      return true;
    } catch (_) {
      if (current(turn)) status.textContent = 'Matrix status unavailable. Reopen the dialog to check again.';
      return false;
    }
  }

  function reset() {
    generation++;
    form.reset();
    accessToken.value = '';
    status.textContent = '';
    feedback.textContent = '';
    setEditable(false);
    if (plainDot) explainSlot.replaceChildren(plainDot.cloneNode(true));
    if (guideSlot) guideSlot.replaceChildren();
  }

  function close() {
    reset();
    if (dialog.open) dialog.close();
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('crown-dialog-open');
  }

  opener.addEventListener('click', async () => {
    if (dialog.open || connecting || window.noesisAttendanceHeaders() === null) return;
    reset();
    const turn = generation;
    status.textContent = 'Loading Matrix connection…';
    dialog.showModal();
    document.body.classList.add('crown-dialog-open');
    void readExplanation(turn);
    const loaded = await readStatus(turn, true);
    if (current(turn)) setEditable(loaded);
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) close();
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);

  function sendConnection(headers) {
    try {
      const payload = {
        homeserver: homeserver.value.trim(),
        allowed_users: allowedUsers.value.trim(),
        allow_all_users: allowAll.checked,
      };
      if (accessToken.value !== '') payload.access_token = accessToken.value;
      return fetch(form.action, {
        method: 'POST', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
        body: JSON.stringify(payload),
      });
    } finally {
      // Clear as soon as fetch owns the body, even while the gateway work is pending.
      accessToken.value = '';
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const headers = window.noesisAttendanceHeaders();
    if (!dialog.open || connecting || save.disabled || headers === null) return;
    const turn = generation;
    const unconfirmed = 'Could not confirm the Matrix connection. Reopen the dialog to check status before retrying.';
    connecting = true;
    opener.setAttribute('aria-disabled', 'true');
    setEditable(false);
    feedback.textContent = 'Connecting to Matrix…';
    try {
      const response = await sendConnection(headers);
      const receipt = await response.json();
      if (!current(turn)) return;
      if (response.ok && receipt?.ok === true && receipt.converged !== false) {
        feedback.textContent = 'Matrix settings saved.';
        await readStatus(turn, false);
      } else if (response.status === 401 || response.status === 403) {
        feedback.textContent = 'Exit Admin Mode and enter it again before connecting.';
      } else if (response.status === 423) {
        feedback.textContent = 'Unlock the vault before connecting.';
      } else {
        feedback.textContent = unconfirmed;
      }
    } catch (_) {
      if (current(turn)) feedback.textContent = unconfirmed;
    } finally {
      connecting = false;
      opener.removeAttribute('aria-disabled');
      if (current(turn)) setEditable(true);
    }
  });
})();
