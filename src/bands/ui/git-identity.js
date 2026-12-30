(() => {
  'use strict';
  const modal = document.querySelector('[data-git-identity-modal-backdrop]');
  const opener = document.querySelector('[data-git-identity-open] button');
  if (!modal || !opener) return;
  const form = modal.querySelector('[data-git-identity-form]');
  const closeButton = modal.querySelector('[data-noesis-dialog-close]');
  const feedback = form.querySelector('[data-git-identity-feedback]');
  const name = form.elements.namedItem('name');
  const email = form.elements.namedItem('email');
  const save = form.querySelector('[data-git-identity-save]');
  const attendanceHeaders = () => window.noesisAttendanceHeaders();

  const accepted = (response, value) => response.ok && value?.ok === true && value.converged !== false;
  const readFailure = 'Could not read Git identity.';
  const saveFailure = 'Could not save Git identity.';
  const saveRefusals = new Map([
    ['git-identity-name-invalid', 'Enter a valid name for your Git commits.'],
    ['git-identity-email-invalid', 'Enter a valid email address for your Git commits.'],
    ['git-identity-input-invalid', 'Check the name and email address and try again.'],
    ['git-identity-write-failed', 'The box could not save your Git identity. Please try again.'],
    ['git-identity-unavailable', 'Git identity is unavailable right now. Please try again.'],
  ]);
  let generation = 0, saving = false;
  const current = turn => turn === generation && modal.open && attendanceHeaders() !== null;

  function disableEditing(disabled) {
    name.disabled = email.disabled = save.disabled = disabled;
  }

  function close() {
    generation++;
    form.reset();
    disableEditing(true);
    feedback.textContent = '';
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
  }

  async function read(turn) {
    feedback.textContent = 'Loading…';
    try {
      const response = await fetch('/git-identity', {cache:'no-store', redirect:'error'});
      const value = await response.json();
      if (!current(turn)) return;
      if (!accepted(response, value) || typeof value.name !== 'string' || typeof value.email !== 'string') {
        feedback.textContent = readFailure;
        return;
      }
      name.value = value.name;
      email.value = value.email;
      feedback.textContent = '';
      disableEditing(false);
    } catch (_) {
      if (current(turn)) feedback.textContent = readFailure;
    }
  }

  function open() {
    if (attendanceHeaders() === null || modal.open) return;
    const turn = ++generation;
    modal.showModal();
    if (saving) feedback.textContent = 'Saving…';
    else read(turn);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const attendance = attendanceHeaders();
    if (attendance === null || !modal.open || save.disabled || saving) return;
    const turn = generation;
    const body = JSON.stringify({name:name.value, email:email.value});
    saving = true;
    closeButton.focus();
    disableEditing(true);
    feedback.textContent = 'Saving…';
    try {
      const response = await window.noesisFetchAttended('/git-identity', () => {
        const freshAttendance = attendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store', redirect:'error',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body};
      });
      const value = await response.json().catch(() => null);
      const lapsed = window.noesisIsAttendanceLapsed?.(response.status, value);
      const saved = !lapsed && accepted(response, value);
      const message = lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
        : saved ? 'Git identity saved.' : (saveRefusals.get((value?.first_missing_signal ?? value?.firstMissingSignal) || value?.signal || '') || saveFailure);
      window.showNoesisToast(message, saved ? 'success' : 'error');
      if (!current(turn)) return;
      feedback.textContent = saved ? 'Saved' : message;
    } catch (_) {
      if (current(turn)) feedback.textContent = saveFailure;
      window.showNoesisToast(saveFailure, 'error');
    } finally {
      saving = false;
      if (current(turn)) disableEditing(false);
      // A reopened modal must read after the pending write has settled.
      else if (current(generation)) read(generation);
    }
  });

  form.addEventListener('input', () => { feedback.textContent = ''; });
  opener.addEventListener('click', open);
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
})();
