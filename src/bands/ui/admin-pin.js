(() => {
  'use strict';
  const trigger = document.querySelector('[data-admin-pin-change-open]');
  if (!trigger) return;
  const opener = trigger.querySelector('button');
  const dialog = document.getElementById(opener.dataset.crownDialogOpen);
  if (!dialog) return;
  const form = dialog.querySelector('form');
  const current = form.elements.namedItem('current_pin');
  const next = form.elements.namedItem('new_pin');
  const confirm = form.elements.namedItem('confirm_pin');
  const matching = dialog.querySelector('[data-admin-pin-match]');
  const feedback = dialog.querySelector('[data-admin-pin-feedback]');
  const submit = dialog.querySelector('[data-admin-pin-submit]');
  const dismiss = dialog.querySelectorAll('[data-modal-dismiss]');
  const inputs = [current, next, confirm];
  const encoder = new TextEncoder();
  const attendance = () => window.noesisAttendanceHeaders();
  const utf8Len = value => encoder.encode(value).length;
  let saving = false;

  const hasConfirmation = () => !!(next.value.length && confirm.value.length);
  const pinsMatch = () => hasConfirmation() && next.value === confirm.value;
  const tooLong = value => utf8Len(value) > 512;
  const ready = () => !!current.value.length && !tooLong(current.value) && pinsMatch() && !tooLong(next.value);

  function refresh() {
    if (hasConfirmation()) {
      matching.textContent = tooLong(next.value)
        ? 'New PIN must be 512 bytes or fewer.'
        : (pinsMatch() ? 'New PINs match.' : 'New PINs do not match.');
    } else if (tooLong(current.value)) {
      matching.textContent = 'Current PIN must be 512 bytes or fewer.';
    } else {
      matching.textContent = '';
    }
    submit.disabled = saving || !ready();
  }

  function clearPins() {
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
    clearPins();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  function messageFor(signal) {
    switch (signal) {
      case 'exousia-pin-wrong':
        return 'Current PIN is incorrect.';
      case 'exousia-pin-required':
        return 'Please enter your current PIN.';
      case 'exousia-pin-new-required':
        return 'Please enter a new Appliance PIN.';
      case 'caduceus-attendance-not-current':
      case 'caduceus-attendance-document-incarnation-mismatch':
      case 'noesis-admin-attendance-required':
        return 'Your Admin Mode session expired. Please enter your current PIN again.';
      case 'exousia-pin-not-yet-provisioned':
        return 'No Appliance PIN is set on this HomeSI yet.';
      case 'exousia-config-unreadable':
      case 'caduceus-attendance-unavailable':
      case 'caduceus-attendance-change-failed':
      case 'caduceus-blocking-task-join-failed':
      case 'admin-pin-unavailable':
        return 'Could not save the new Appliance PIN. Please try again.';
      default:
        return 'Could not confirm the PIN change. Check which PIN works before retrying.';
    }
  }

  trigger.addEventListener('click', async () => {
    if (saving || dialog.open) return;
    let headers = attendance();
    if (headers === null) return;
    if (!headers['x-caduceus-attendance']) {
      if (typeof window.noesisRequestAttendance !== 'function') return;
      const opened = await window.noesisRequestAttendance();
      headers = attendance();
      if (!opened || headers === null || !headers['x-caduceus-attendance']) return;
    }
    clearPins();
    feedback.textContent = '';
    dialog.showModal();
    current.focus();
  });

  dismiss.forEach(button => button.addEventListener('click', close));
  dialog.addEventListener('cancel', clearPins);
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearPins();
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
    const unconfirmed = messageFor('');
    let requestBody = '';
    try {
      setSaving(true);
      feedback.textContent = 'Updating Appliance PIN…';
      requestBody = JSON.stringify({currentPin: current.value, newPin: next.value});
      // Clear DOM fields immediately after serializing while keeping requestBody for a single lapse retry.
      clearPins();
      const response = await window.noesisFetchAttended('/admin-pin', () => {
        const freshAttendance = attendance();
        if (freshAttendance === null) throw new Error('admin ended');
        return {
          method: 'POST',
          cache: 'no-store',
          redirect: 'error',
          headers: {
            'content-type': 'application/json',
            'x-noesis-action': '1',
            'x-noesis-admin-mode': '1',
            ...freshAttendance,
          },
          body: requestBody,
        };
      });
      const value = await response.json().catch(() => null);
      if (!stillOpen()) return;
      if (response.ok && value?.ok === true) {
        feedback.textContent = 'Appliance PIN updated.';
        window.showNoesisToast(feedback.textContent, 'success');
      } else {
        const signal = value?.first_missing_signal || value?.signal || '';
        feedback.textContent = messageFor(signal);
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } catch (_) {
      if (stillOpen()) {
        feedback.textContent = unconfirmed;
        window.showNoesisToast(feedback.textContent, 'error');
      }
    } finally {
      requestBody = '';
      clearPins();
      setSaving(false);
    }
  });
})();
