(() => {
  'use strict';
  const opener = document.querySelector('[data-flip-breaker-open]');
  if (!opener) return;
  const dialog = document.getElementById(opener.dataset.crownDialogOpen);
  const form = dialog.querySelector('form');
  const password = form.elements.namedItem('owner_password');
  const confirm = form.elements.namedItem('confirm_evict_factory_skeleton_key');
  const submit = dialog.querySelector('[data-flip-breaker-submit]');
  const feedback = dialog.querySelector('[data-flip-breaker-feedback]');
  const dismiss = dialog.querySelectorAll('[data-modal-dismiss]');
  const attendance = () => window.noesisAttendanceHeaders();
  const refuses = new Map([
    ['keyman-breaker-owner-password-matches-skeleton', 'Set a personal Owner Password different from the Appliance Skeleton Key before flipping the breaker.'],
    ['keyman-breaker-slot2-not-verified', 'Your Owner Password did not unlock the vault’s personal password slot. Update your Owner Password to set the personal vault unlock password before trying again.'],
    ['keyman-owner-password-invalid', 'That Owner Password was not accepted. Enter your current Owner Password.'],
    ['keyman-breaker-vault-required', 'The encrypted vault must be unlocked and available before you can flip the breaker.'],
    ['noesis-admin-attendance-required', 'Admin attendance is required to flip the breaker.'],
  ]);
  const unconfirmed = 'Could not confirm whether the breaker flipped. Check your vault recovery options before trying again.';
  let saving = false;
  const ready = () => Boolean(password.value.trim()) && confirm.checked;
  const refresh = () => { submit.disabled = saving || !ready(); };
  function clearFields() {
    password.value = '';
    confirm.checked = false;
    refresh();
  }
  function setSaving(value) {
    saving = value;
    [opener, password, confirm, ...dismiss].forEach(control => { control.disabled = value; });
    refresh();
  }
  function close() {
    clearFields();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  opener.addEventListener('click', () => {
    if (saving || dialog.open || attendance() === null) return;
    clearFields();
    feedback.textContent = '';
    dialog.showModal();
    password.focus();
  });
  dismiss.forEach(button => button.addEventListener('click', close));
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearFields();
    feedback.textContent = '';
    window.CrownModalDismiss?.reset(dialog);
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
  form.addEventListener('input', () => {
    if (!saving) feedback.textContent = '';
    refresh();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const stillOpen = () => dialog.open && attendance() !== null;
    if (!stillOpen() || saving || !ready()) return;
    let requestBody = '';
    try {
      setSaving(true);
      requestBody = JSON.stringify({owner_password: password.value, confirm_evict_factory_skeleton_key: true});
      clearFields();
      feedback.textContent = 'Flipping the breaker…';
      const response = await window.noesisFetchAttended('/flip-breaker', () => {
        const headers = attendance();
        if (!dialog.open || headers === null) throw new Error('breaker dialog closed');
        return {method: 'POST', cache: 'no-store', redirect: 'error',
          headers: {'content-type': 'application/json', 'x-noesis-action': '1', ...headers}, body: requestBody};
      });
      const result = await response.json();
      if (stillOpen()) {
        feedback.textContent = response.ok && result?.ok === true
          ? 'The breaker is flipped. Your Appliance Skeleton Key sticker no longer unlocks the vault.'
          : refuses.get(result?.signal) ?? unconfirmed;
      }
    } catch (_) {
      if (stillOpen()) feedback.textContent = unconfirmed;
    } finally {
      requestBody = '';
      clearFields();
      setSaving(false);
    }
  });
})();
