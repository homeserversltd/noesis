(() => {
  'use strict';
  const opener = document.querySelector('[data-hermes-matrix-open] button');
  if (!opener) return;
  const dialog = document.getElementById(opener.dataset.crownDialogOpen);
  const form = dialog.querySelector('[data-hermes-matrix-form]');
  const homeserver = form.elements.namedItem('homeserver');
  const botUsername = form.elements.namedItem('bot_username');
  const botPassword = form.elements.namedItem('bot_password');
  const accessToken = form.elements.namedItem('access_token');
  const allowedUsers = form.elements.namedItem('allowed_users');
  const allowAll = form.elements.namedItem('allow_all_users');
  const save = form.querySelector('[data-hermes-matrix-save]');
  const status = form.querySelector('[data-hermes-matrix-status]');
  const feedback = form.querySelector('[data-hermes-matrix-feedback]');
  const explainSlot = form.querySelector('[data-hermes-matrix-explain]');
  const guideSlot = form.querySelector('[data-hermes-matrix-guide]');
  const plainDot = explainSlot?.firstElementChild?.cloneNode(true);
  const controls = [homeserver, botUsername, botPassword, accessToken, allowedUsers, allowAll, save];
  let generation = 0, connecting = false;

  opener.setAttribute('aria-haspopup', 'dialog');
  opener.setAttribute('aria-controls', dialog.id);
  const current = turn => dialog.open && turn === generation;
  function setEditable(enabled) {
    controls.forEach(control => { control.disabled = !enabled; });
  }
  function showStatus(connection, account, signIn) {
    const labels = [`Chat connection: ${connection}`, `Assistant account: ${account}`, `Saved sign-in: ${signIn}`];
    status.replaceChildren(...labels.map(label => {
      const chip = document.createElement('span');
      chip.textContent = label;
      return chip;
    }));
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
      showStatus(state.connected === true ? 'Connected' : state.connected === false ? 'Not connected' : 'Checking…',
        state.user_id ? 'Found' : 'Not found yet', state.vault_token_present === true ? 'Saved' : 'None');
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

  function clearSecrets() {
    botPassword.value = '';
    accessToken.value = '';
  }

  function reset() {
    generation++;
    form.reset();
    clearSecrets();
    showStatus('Checking…', 'Checking…', 'Checking…');
    feedback.textContent = '';
    setEditable(false);
    if (plainDot) explainSlot.replaceChildren(plainDot.cloneNode(true));
    if (guideSlot) guideSlot.replaceChildren();
  }

  function close() {
    reset();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  opener.addEventListener('click', async () => {
    if (dialog.open || connecting || window.noesisAttendanceHeaders() === null) return;
    reset();
    const turn = generation;
    showStatus('Checking…', 'Checking…', 'Checking…');
    dialog.showModal();
    void readExplanation(turn);
    const loaded = await readStatus(turn, true);
    if (current(turn)) setEditable(loaded);
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) close();
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);

  function sendConnection(requestBody) {
    return window.noesisFetchAttended(form.action, () => {
      const headers = window.noesisAttendanceHeaders();
      if (headers === null) throw new Error('admin ended');
      return {
        method: 'POST', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...headers },
        body: requestBody,
      };
    });
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const headers = window.noesisAttendanceHeaders();
    if (!dialog.open || connecting || save.disabled || headers === null) return;
    const turn = generation;
    const unconfirmed = 'Could not confirm the Matrix connection. Reopen the dialog to check status before retrying.';
    let payload = null, requestBody = '';
    connecting = true;
    opener.setAttribute('aria-disabled', 'true');
    setEditable(false);
    feedback.textContent = 'Connecting to Matrix…';
    try {
      const username = botUsername.value.trim();
      payload = {
        homeserver: homeserver.value.trim(),
        allowed_users: allowedUsers.value.trim(),
        allow_all_users: allowAll.checked,
      };
      if (username !== '') payload.bot_username = username;
      if (botPassword.value !== '') payload.bot_password = botPassword.value;
      if (accessToken.value !== '') payload.access_token = accessToken.value;
      requestBody = JSON.stringify(payload);
      payload = null;
      clearSecrets();
      const response = await sendConnection(requestBody);
      const receipt = await response.json().catch(() => null);
      if (!current(turn)) return;
      const signal = receipt?.firstMissingSignal || receipt?.first_missing_signal || receipt?.signal || '';
      if (response.ok && receipt?.ok === true && receipt.converged !== false) {
        feedback.textContent = 'Matrix settings saved.';
        window.showNoesisToast('Matrix settings saved.', 'success');
        await readStatus(turn, false);
      } else if (response.status === 423) {
        feedback.textContent = 'Unlock the vault before connecting.';
        window.showNoesisToast(feedback.textContent, 'error');
      } else if (signal === 'hermes-matrix-login-failed') {
        feedback.textContent = 'Could not sign in as that bot account. Check the bot username and password and try again.';
        window.showNoesisToast(feedback.textContent, 'error');
      } else {
        feedback.textContent = unconfirmed;
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } catch (_) {
      if (current(turn)) {
        feedback.textContent = unconfirmed;
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } finally {
      payload = null;
      requestBody = '';
      clearSecrets();
      connecting = false;
      opener.removeAttribute('aria-disabled');
      if (current(turn)) setEditable(true);
    }
  });
})();
