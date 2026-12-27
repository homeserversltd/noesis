(() => {
  'use strict';
  const trigger = document.querySelector('[data-admin-password-open]');
  if (!trigger) return;
  const opener = trigger.querySelector('button');
  const dialog = document.getElementById(opener.dataset.crownDialogOpen);
  const form = dialog.querySelector('form');
  const old = form.elements.namedItem('old_password');
  const next = form.elements.namedItem('new_password');
  const confirm = form.elements.namedItem('confirm_password');
  const matching = dialog.querySelector('[data-admin-password-match]');
  const feedback = dialog.querySelector('[data-admin-password-feedback]');
  const update = dialog.querySelector('[data-admin-password-update]');
  const dismiss = dialog.querySelectorAll('[data-modal-dismiss]');
  const inputs = [old, next, confirm];
  const attendance = () => window.noesisAttendanceHeaders();
  let saving = false;

  // The pinned kit renders its existing-password field with autocomplete off.
  old.autocomplete = 'current-password';
  opener.setAttribute('aria-haspopup', 'dialog');
  opener.setAttribute('aria-controls', dialog.id);

  const hasConfirmation = () => !!(next.value.trim() && confirm.value.trim());
  const passwordsMatch = () => hasConfirmation() && next.value === confirm.value;
  const ready = () => !!old.value.trim() && passwordsMatch();
  function refresh() {
    matching.textContent = hasConfirmation() ? (passwordsMatch() ? 'New passwords match.' : 'New passwords do not match.') : '';
    update.disabled = saving || !ready();
  }
  function clearPasswords() {
    inputs.forEach(input => { input.value = ''; });
    refresh();
  }
  function setSaving(value) {
    saving = value;
    opener.disabled = value;
    inputs.forEach(input => { input.disabled = value; });
    dismiss.forEach(button => { button.disabled = value; });
    refresh();
  }
  function close() {
    clearPasswords();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  trigger.addEventListener('click', () => {
    if (saving || dialog.open || attendance() === null) return;
    clearPasswords();
    feedback.textContent = '';
    dialog.showModal();
    old.focus();
  });
  dismiss.forEach(button => button.addEventListener('click', close));
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearPasswords();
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
    const headers = attendance();
    if (headers === null || !dialog.open || saving || !ready()) return;

    const stillOpen = () => dialog.open && attendance() !== null;
    const unconfirmed = 'Could not confirm the update. Check which password works before retrying.';
    let requestBody = '';
    try {
      setSaving(true);
      feedback.textContent = 'Updating admin password…';
      requestBody = JSON.stringify({old_password:old.value, new_password:next.value});
      const response = await window.noesisFetchAttended('/admin-password', () => {
        const freshAttendance = attendance();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store', redirect:'error',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
      });
      const value = await response.json();
      if (!stillOpen()) return;
      if (response.ok && value?.ok === true && value.converged !== false) {
        feedback.textContent = value.changed === false ? 'Admin password was not changed.' : 'Admin password updated.';
        window.showNoesisToast(feedback.textContent, value.changed === false ? 'info' : 'success');
      } else {
        feedback.textContent = unconfirmed;
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } catch (_) {
      if (stillOpen()) {
        feedback.textContent = unconfirmed;
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } finally {
      requestBody = '';
      clearPasswords();
      setSaving(false);
    }
  });
})();