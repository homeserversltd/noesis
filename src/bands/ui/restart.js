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
  let generation = 0, busy = false, activeButton = null;

  const validRestartable = rows => Array.isArray(rows) && !rows.some(row =>
    typeof row?.name !== 'string' || !row.name || row.name === '.' || row.name === '..' ||
    typeof row.label !== 'string' || (row.kind !== 'face' && row.kind !== 'guest' && row.kind !== 'assistant'));

  async function readRestartable(timeoutMs) {
    const attendance = attendanceHeaders();
    if (attendance === null) throw new Error('admin ended');
    const response = await fetch('/restart', {cache:'no-store', headers:attendance,
      signal:AbortSignal.timeout(Math.max(1, Math.ceil(timeoutMs)))});
    const value = await response.json();
    if (!response.ok || value.ok !== true) {
      const error = new Error(value.firstMissingSignal || 'Restart list is unavailable.');
      if (response.status === 401 || response.status === 403) error.fatal = true;
      throw error;
    }
    if (!validRestartable(value.restartable)) throw new Error('invalid restart list');
    return value.restartable;
  }

  async function pollRestartable(turn) {
    const deadline = performance.now() + 30000;
    let lastError;
    while (turn === generation && modal.open) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw lastError || new Error('Restart list is unavailable.');
      try { return await readRestartable(Math.min(5000, remaining)); }
      catch (error) {
        if (error.fatal || attendanceHeaders() === null) throw error;
        lastError = error;
      }
      const wait = Math.min(1000, deadline - performance.now());
      if (wait <= 0) throw lastError;
      await sleep(wait);
    }
    return null;
  }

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
    rows.removeAttribute('data-initial-hidden');
    rows.replaceChildren();
    if (!entries.length) {
      rows.hidden = true;
      feedback.textContent = 'Nothing to restart.';
      return;
    }
    const list = document.createDocumentFragment();
    for (const {name, label, kind} of entries) {
      const row = template.content.cloneNode(true);
      const face = kind === 'face';
      const assistant = kind === 'assistant';
      row.querySelector('[data-restart-label]').textContent = label;
      const here = row.querySelector('[data-restart-here]');
      here.textContent = assistant ? 'your assistant · pauses active chats briefly' : 'this page';
      here.hidden = !face && !assistant;
      row.querySelector('button').addEventListener('click', event => restart(name, label, kind, event.currentTarget));
      list.append(row);
    }
    rows.replaceChildren(list);
    rows.hidden = false;
    feedback.textContent = '';
    disableRows(busy, activeButton);
  }

  async function open() {
    const attendance = attendanceHeaders();
    if (attendance === null || modal.open) return;
    modal.showModal();
    if (busy) return;
    await load();
  }

  async function load() {
    const attendance = attendanceHeaders();
    if (attendance === null || !modal.open) return;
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
      if (!validRestartable(value.restartable)) throw new Error('invalid restart list');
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

  function disableRows(disabled, loadingButton = null) {
    rows.querySelectorAll('button').forEach(button => {
      const loading = disabled && button === loadingButton;
      button.disabled = disabled;
      button.classList.toggle('ui-button--loading', loading);
      if (loading) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
    });
  }

  async function restart(name, label, kind, button) {
    if (!modal.open || attendanceHeaders() === null || busy) return;
    const turn = generation;
    const face = kind === 'face';
    const message = face ? 'Restart Noesis now? This page will reconnect.'
      : kind === 'assistant' ? `Restart ${label} now? Active chats or task-board jobs will pause briefly.`
      : `Restart ${label} now?`;
    if (!await window.noesisConfirm(message, 'Restart')) return;
    const attendance = attendanceHeaders();
    if (turn !== generation) return;
    if (!modal.open || attendance === null || busy) return;
    busy = true;
    activeButton = button;
    closeButton.focus();
    disableRows(true, button);
    feedback.textContent = 'Requesting restart…';
    let acceptedRestart = false;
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
      acceptedRestart = true;
      if (face) {
        feedback.textContent = 'Noesis restarting…';
        await reconnect();
      } else {
        feedback.textContent = 'Checking service list…';
        const restartable = await pollRestartable(turn);
        if (restartable && turn === generation && modal.open) {
          draw(restartable);
          feedback.textContent = `${label} restart was scheduled`;
        }
      }
    } catch (_) {
      if (turn === generation && modal.open) feedback.textContent = acceptedRestart
        ? `${label} restart was accepted, but the service list could not be refreshed.`
        : 'Restart result could not be read.';
    } finally {
      busy = false;
      activeButton = null;
      disableRows(false);
      if (!modal.open) clear();
      else if (turn !== generation) void load();
    }
  }

  opener.addEventListener('click', open);
  modal.addEventListener('cancel', () => { generation++; });
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
})();
