(() => {
  'use strict';
  const modal = document.querySelector('[data-git-identity-modal-backdrop]');
  const opener = document.querySelector('[data-git-identity-open] button');
  if (!modal || !opener) return;
  const form = modal.querySelector('[data-git-identity-form]');
  const closeButton = modal.querySelector('[data-modal-close]');
  const feedback = form.querySelector('[data-git-identity-feedback]');
  const name = form.elements.namedItem('name');
  const email = form.elements.namedItem('email');
  const save = form.querySelector('[data-git-identity-save]');
  const attendanceHeaders = () => window.noesisAttendanceHeaders();
  const isOpen = () => modal.classList.contains('open');
  const accepted = (response, value) => response.ok && value?.ok === true && value.converged !== false;
  const readFailure = 'Could not read Git identity.';
  let generation = 0, saving = false;
  const current = turn => turn === generation && isOpen() && attendanceHeaders() !== null;

  function disableEditing(disabled) {
    name.disabled = email.disabled = save.disabled = disabled;
  }

  function close() {
    const wasOpen = isOpen();
    generation++;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    form.reset();
    disableEditing(true);
    feedback.textContent = '';
    if (wasOpen && opener.getClientRects().length) opener.focus();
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
    } catch (_) {
      if (current(turn)) feedback.textContent = readFailure;
    } finally {
      if (current(turn)) disableEditing(false);
    }
  }

  function open() {
    if (attendanceHeaders() === null || isOpen()) return;
    const turn = ++generation;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    closeButton.focus();
    if (saving) feedback.textContent = 'Saving…';
    else read(turn);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const attendance = attendanceHeaders();
    if (attendance === null || !isOpen() || save.disabled || saving) return;
    const turn = generation;
    const body = JSON.stringify({name:name.value, email:email.value});
    saving = true;
    closeButton.focus();
    disableEditing(true);
    feedback.textContent = 'Saving…';
    try {
      const response = await fetch('/git-identity', {method:'POST', cache:'no-store', redirect:'error',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body});
      const value = await response.json();
      if (!current(turn)) return;
      feedback.textContent = accepted(response, value) ? 'Saved'
        : response.status === 401 || response.status === 403 ? 'Admin Mode did not authorize this save.'
        : 'Could not save Git identity.';
    } catch (_) {
      if (current(turn)) feedback.textContent = 'Could not save Git identity.';
    } finally {
      saving = false;
      if (current(turn)) disableEditing(false);
      // A reopened modal must read after the pending write has settled.
      else if (current(generation)) read(generation);
    }
  });

  form.addEventListener('input', () => { feedback.textContent = ''; });
  opener.addEventListener('click', open);
  // Escape and backdrop clicks use this same control through overlayFamily.
  closeButton.addEventListener('click', close);
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
})();
