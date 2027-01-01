(() => {
  'use strict';
  const modal = document.querySelector('#secrets-modal');
  const slot = document.querySelector('#secrets-modal-slot');
  const feedback = modal.querySelector('[data-secrets-feedback]');
  const opener = document.querySelector('[data-secrets-open] button');
  let generation = 0;
  let busy = false;
  const {attendedPost, setLoading} = window.noesisClient;
  const attendanceFailure = 'Your Admin Mode session could not be renewed. Try again.';
  const changeUnconfirmed = 'The change could not be confirmed. Please try again.';
  const keyRefusals = new Map([
    ['keyman-secret-name-invalid', 'Use 1 to 64 letters, numbers, or underscores for the key name.'],
    ['keyman-secret-about-invalid', 'Check the key description and try again.'],
    ['keyman-secret-value-invalid', 'Check the key value and try again.'],
    ['keyman-secret-name-builtin', 'This built-in key cannot be added or deleted here.'],
    ['keyman-secret-not-found', 'This key could not be found.'],
    ['face-stage-vault', 'Unlock the vault before changing your keys.'],
    ['caduceus-unreachable', 'The key service could not be reached. Please try again.'],
    ['noesis-secret-delete-readback-unavailable', 'The key may have been deleted. Refresh your keys to check.'],
  ]);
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
        feedback.textContent = attendanceFailure;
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
      if (!body.name) {
        feedback.textContent = 'Choose a key to delete.';
        window.showNoesisToast(feedback.textContent, 'error');
        return;
      }
    } else {
      if (!window.CrownKeysModal?.syncForm(form)) {
        clearPasswords(form);
        feedback.textContent = 'Check the key values and try again.';
        window.showNoesisToast(feedback.textContent, 'error');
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
          window.showNoesisToast(feedback.textContent, 'error');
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
          window.CrownKeysModal?.syncForm(form);
          secretValue = '';
          feedback.textContent = 'Keep the key value out of its name and description.';
          window.showNoesisToast(feedback.textContent, 'error');
          return;
        }
        body = { name, about, value: secretValue };
      } else {
        clearPasswords(form);
        window.CrownKeysModal?.syncForm(form);
        secretValue = '';
        feedback.textContent = 'Choose a key type and try again.';
        window.showNoesisToast(feedback.textContent, 'error');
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
      if (!response.ok || receipt?.ok !== true || receipt.converged === false) {
        if (attendanceLapsed(response, receipt)) {
          feedback.textContent = attendanceFailure;
        } else if (receipt?.maybeSaved === true) {
          feedback.textContent = 'The key may have been saved, but confirmation timed out. Refreshing keys to check.';
          window.showNoesisToast(feedback.textContent, 'error');
          const refreshed = await refresh(turn, true).catch(() => false);
          if (turn === generation && modal.open) {
            feedback.textContent = refreshed
              ? 'The key may have been saved. Check its status below.'
              : 'The key may have been saved, but the keys could not be refreshed. Try again.';
          }
          return;
        } else {
          const code = receipt?.first_missing_signal || receipt?.signal || '';
          feedback.textContent = keyRefusals.get(code) || changeUnconfirmed;
        }
        window.showNoesisToast(feedback.textContent, 'error');
        return;
      }
      window.showNoesisToast(isDelete ? 'Key deleted.' : 'Key saved.', 'success');
      const refreshed = await refresh(turn, true);
      if (turn === generation && modal.open) {
        feedback.textContent = refreshed ? (isDelete ? 'Key deleted.' : 'Key saved.')
          : 'The change was saved, but the keys could not be refreshed. Try again.';
        if (!refreshed) window.showNoesisToast(feedback.textContent, 'error');
      }
    } catch (_) {
      if (turn === generation && modal.open) {
        feedback.textContent = 'The box could not confirm the change or refresh the keys.';
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } finally {
      secretValue = '';
      clearPasswords(form);
      busy = false;
      setLoading(submit, false);
      document.dispatchEvent(new Event('noesis:refresh'));
    }
  });
})();

(() => {
  'use strict';
  const toggle = document.querySelector('[data-vault-auto-unlock-switch]');
  const status = document.querySelector('[data-vault-status]');
  const feedback = document.querySelector('[data-vault-auto-unlock-feedback]');
  const dialog = document.querySelector('#noesis-vault-auto-unlock');
  const form = dialog.querySelector('form');
  const input = form.elements.namedItem('passphrase');
  const confirm = form.querySelector('[data-vault-auto-unlock-confirm]');
  const panel = toggle.closest('[data-tab-panel]');
  const pane = panel.closest('[data-pane-panel]');
  const app = pane.closest('.app');
  const path = form.getAttribute('action');
  const {attendedPost, disableSwitch} = window.noesisClient;
  let active = false, epoch = 0, saving = false, vault = null;

  function render() {
    const mounted = vault?.mounted;
    const enabled = vault?.auto_decrypt_enabled;
    status.textContent = mounted === true ? 'Vault Unlocked'
      : mounted === false ? 'Vault Locked' : 'Vault Status Unavailable';
    toggle.checked = enabled === true;
    disableSwitch(toggle, !active || saving || mounted !== true || typeof enabled !== 'boolean');
  }

  async function readStatus() {
    try {
      const response = await fetch('/vault/status', {cache: 'no-store'});
      const receipt = await response.json();
      return response.ok && receipt?.ok === true ? receipt.vault : null;
    } catch (_) { return null; }
  }

  async function refresh() {
    if (!active || saving) return;
    const turn = epoch;
    const current = await readStatus();
    if (turn !== epoch || !active || saving) return;
    vault = current;
    render();
    feedback.textContent = vault?.mounted === true && typeof vault.auto_decrypt_enabled !== 'boolean'
      ? 'The auto-unlock setting is unavailable.' : '';
  }

  function clearPassword() {
    input.value = '';
    confirm.disabled = true;
  }

  function dismiss() {
    clearPassword();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  function setActive(visible) {
    if (active === visible) return;
    active = visible;
    ++epoch;
    vault = null;
    feedback.textContent = '';
    if (!active) dismiss();
    render();
    if (active) void refresh();
  }

  function syncPane() {
    setActive(app.dataset.adminMode === 'true' && pane.classList.contains('active') && panel.classList.contains('active'));
  }

  const refusals = new Map([
    ['vault-auto-decrypt-passphrase-required', 'Enter the current vault password to turn off auto-unlock.'],
    ['vault-auto-decrypt-passphrase-invalid', 'The current vault password was not accepted.'],
    ['vault-must-be-mounted', 'Unlock the vault before changing auto-unlock.'],
  ]);
  async function save(payload) {
    const requested = payload.enabled;
    const turn = ++epoch;
    saving = true;
    dismiss();
    render();
    feedback.textContent = 'Saving…';
    const unavailable = 'The auto-unlock change could not be confirmed.';
    let message = unavailable, confirmed = false, current;
    try {
      const response = await attendedPost(path, payload, {redirect: 'error'});
      const receipt = await response.json();
      current = receipt?.vault;
      confirmed = response.ok && receipt?.ok === true && current?.mounted === true && current.auto_decrypt_enabled === requested;
      if (confirmed) message = requested ? 'Vault auto-unlock is on.' : 'Vault auto-unlock is off.';
      else if (window.noesisIsAttendanceLapsed(response.status, receipt)) {
        message = 'Your Admin Mode session could not be renewed. Try again.';
      } else message = refusals.get(receipt?.first_missing_signal) || unavailable;
    } catch (_) { /* A readback can still establish the current setting. */ }
    if (!current && turn === epoch) current = await readStatus();
    saving = false;
    if (!active) return;
    if (turn !== epoch) { void refresh(); return; }
    vault = current;
    render();
    feedback.textContent = message;
    window.showNoesisToast(message, confirmed ? 'success' : 'error');
  }

  toggle.addEventListener('change', () => {
    const requested = toggle.checked;
    render(); // Keep the observed state, including while an OFF confirmation is open.
    if (toggle.disabled || dialog.open || requested === toggle.checked) return;
    if (requested) void save({enabled: true});
    else {
      clearPassword();
      dialog.showModal();
      input.focus();
    }
  });
  input.addEventListener('input', () => { confirm.disabled = !input.value; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    let passphrase = input.value;
    clearPassword();
    if (dialog.open && !toggle.disabled && toggle.checked && passphrase) {
      void save({enabled: false, passphrase});
    }
    passphrase = '';
  });
  dialog.querySelectorAll('[data-modal-dismiss]').forEach(button => button.addEventListener('click', dismiss));
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('close', () => { if (!dialog.open) clearPassword(); });
  for (const name of ['noesis:admin-enter', 'noesis:admin-exit', 'noesis:pane', 'noesis:subtab']) {
    document.addEventListener(name, syncPane);
  }
  window.addEventListener('pagehide', () => setActive(false));
})();
