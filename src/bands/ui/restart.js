(() => {
  'use strict';
  const modal = document.querySelector('[data-restart-modal-backdrop]');
  if (!modal) return;
  const opener = document.querySelector('[data-restart-open] button');
  const closeButton = modal.querySelector('[data-noesis-dialog-close]');
  const template = modal.querySelector('[data-restart-row]');
  const rows = modal.querySelector('[data-restart-rows]');
  const feedback = modal.querySelector('[data-restart-feedback]');
  const attendanceHeaders = () => window.noesisAttendanceHeaders();

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let generation = 0, busy = false;

  function clear() {
    rows.replaceChildren();
    rows.hidden = true;
    feedback.textContent = '';
  }

  function close() {
    if (!modal.open) return;
    generation++;
    if (!busy) clear();
    modal.close();
    window.CrownModalDismiss?.reset(modal);
  }

  function draw(entries) {
    if (!entries.length) {
      feedback.textContent = 'Nothing to restart.';
      return;
    }
    const list = document.createDocumentFragment();
    for (const {name, label, kind} of entries) {
      const row = template.content.cloneNode(true);
      const face = kind === 'face';
      row.querySelector('[data-restart-label]').textContent = label;
      row.querySelector('[data-restart-here]').hidden = !face;
      row.querySelector('button').addEventListener('click', () => restart(name, label, face));
      list.append(row);
    }
    rows.replaceChildren(list);
    rows.hidden = false;
    feedback.textContent = '';
  }

  async function open() {
    const attendance = attendanceHeaders();
    if (attendance === null || modal.open) return;
    modal.showModal();
    // An accepted restart still owns its wait if the dialog is dismissed.
    if (busy) return;
    const turn = ++generation;
    clear();
    feedback.textContent = 'Loading…';
    try {
      const response = await fetch('/restart', {cache:'no-store', headers:attendance});
      const value = await response.json();
      if (turn !== generation || attendanceHeaders() === null) return;
      if (!response.ok || value.ok !== true) {
        feedback.textContent = value.firstMissingSignal || 'Restart list is unavailable.';
        return;
      }
      if (!Array.isArray(value.restartable) || value.restartable.some(row =>
        typeof row?.name !== 'string' || !row.name || row.name === '.' || row.name === '..' ||
        typeof row.label !== 'string' || (row.kind !== 'face' && row.kind !== 'guest'))) {
        throw new Error('invalid restart list');
      }
      draw(value.restartable);
    } catch (_) {
      if (turn === generation && attendanceHeaders() !== null) feedback.textContent = 'Restart list is unavailable.';
    }
  }

  async function reconnect() {
    const deadline = performance.now() + 90000;
    await sleep(5000);
    while (true) {
      const started = performance.now();
      const interval = Math.min(1000, deadline - started);
      if (interval <= 0) break;
      try {
        const response = await fetch('/health', {cache:'no-store', redirect:'error',
          signal:AbortSignal.timeout(Math.ceil(interval))});
        if (response.status === 200 && performance.now() < deadline) {
          location.reload();
          return;
        }
      } catch (_) { /* Noesis may be between processes. */ }
      await sleep(Math.max(0, started + interval - performance.now()));
    }
    feedback.textContent = 'Noesis did not come back within 90 seconds.';
  }

  function disableRows(disabled) {
    rows.querySelectorAll('button').forEach(button => { button.disabled = disabled; });
  }

  async function restart(name, label, face) {
    if (!modal.open || attendanceHeaders() === null || busy) return;
    const turn = generation;
    if (!await window.noesisConfirm(face ? 'Restart Noesis now? This page will reconnect.' : `Restart ${label} now?`, 'Restart')) return;
    const attendance = attendanceHeaders();
    if (turn !== generation) return;
    if (!modal.open || attendance === null || busy) return;
    busy = true;
    closeButton.focus();
    disableRows(true);
    feedback.textContent = 'Requesting restart…';
    try {
      const response = await window.noesisFetchAttended(`/restart/${encodeURIComponent(name)}`, () => {
        const freshAttendance = attendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store', redirect:'error',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:'{}'};
      });
      const value = await response.json();
      if (!response.ok || value.ok !== true) {
        feedback.textContent = value.firstMissingSignal || 'Restart was not accepted.';
        return;
      }
      if (face) {
        feedback.textContent = 'Noesis restarting…';
        await reconnect();
      } else {
        feedback.textContent = 'Restarting…';
        await sleep(5000);
        feedback.textContent = `${label} restart was scheduled`;
      }
    } catch (_) {
      feedback.textContent = 'Restart result could not be read.';
    } finally {
      busy = false;
      disableRows(false);
      if (!modal.open) clear();
    }
  }

  opener.addEventListener('click', open);
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
})();
