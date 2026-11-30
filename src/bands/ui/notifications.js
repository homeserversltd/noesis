(() => {
  'use strict';
  const app = document.querySelector('.app');
  const modal = document.querySelector('[data-notifications-modal-backdrop]');
  const opener = document.querySelector('[data-notifications-open]');
  if (!app || !modal || !opener) return;
  const list = modal.querySelector('[data-notifications-list]');
  const hiddenList = modal.querySelector('[data-notifications-hidden-list]');
  const mainView = modal.querySelector('[data-notifications-view="main"]');
  const hiddenView = modal.querySelector('[data-notifications-view="hidden"]');
  const updateView = modal.querySelector('[data-notifications-view="update"]');
  const resultLine = modal.querySelector('[data-notification-result]');
  const pinForm = updateView?.querySelector('form[data-notification-pin]');
  const pinInput = pinForm?.querySelector('input[name="pin"]');
  let updateId = null;
  let updateFrom = 'main';
  let updateMode = 'update';
  let updateGeneration = 0;

  function pauseLists(paused) {
    [list, hiddenList].forEach(node => {
      if (paused) node.dataset.bindPaused = 'true';
      else delete node.dataset.bindPaused;
    });
  }
  function showHidden(hidden) {
    showView(hidden ? 'hidden' : 'main');
  }
  function showView(view) {
    mainView.hidden = view !== 'main';
    hiddenView.hidden = view !== 'hidden';
    if (updateView) updateView.hidden = view !== 'update';
  }
  function clearUpdate() {
    updateGeneration += 1;
    updateId = null;
    updateMode = 'update';
    if (pinInput) pinInput.value = '';
    if (resultLine) {
      resultLine.hidden = true;
      resultLine.textContent = '';
      delete resultLine.dataset.ok;
    }
  }

  const admin = () => app.dataset.adminMode === 'true';
  let pending = null;
  const refresh = () => document.dispatchEvent(new Event('noesis:refresh'));
  function sync() {
    modal.querySelectorAll('[data-notification-accept]').forEach(form => {
      const busy = form.closest('[data-notification]').dataset.id === pending;
      // CSS controls presentation; disabled controls and the handler also reject guest intent.
      form.querySelectorAll('input, button').forEach(control => { control.disabled = !admin() || busy; });
    });
    if (pinInput) pinInput.disabled = !admin() || pending !== null;
    const confirm = updateView?.querySelector('[data-notification-pin-confirm]');
    if (confirm) confirm.disabled = !admin() || pending !== null || updateMode === 'pair-sent';
  }
  function open(enabled) {
    showHidden(false);
    modal.classList.toggle('open', enabled);
    modal.setAttribute('aria-hidden', String(!enabled));
    if (enabled) {
      sync();
      modal.querySelector('[data-notifications-modal-close]').focus();
      refresh();
    } else {
      clearUpdate();
      if (!pending) { pauseLists(false); refresh(); }
      opener.focus();
    }
  }
  const messages = {
    'link-up-name-invalid': 'Use a name such as my-device.home.arpa.',
    'link-up-name-taken': 'That name is already used on your network',
    'link-up-admin-required': 'The owner can accept this in Admin Mode',
    'link-up-accept-on-homeserver': 'Open Notifications on your HomeServer to accept or dismiss this request.',
    'caduceus-administrative-pin-required': 'Exit Admin Mode and enter it again, then try again.',
    'caduceus-administrative-pin-invalid': 'Exit Admin Mode and enter it again, then try again.',
    'notification-act-on-homeserver': 'The HomeServer keeps this list, and this body cannot change it yet.',
    'notification-gateway-unreachable': 'Your HomeServer did not answer. Please try again.',
    'notification-absent': 'That notification is already gone.',
    'notification-unavailable': 'This could not be reached. Please try again.',
    'backup-pair-drive-absent': 'Plug the backup drive into this device, then press Yes.',
    'backup-pair-drive-choice-required': 'More than one drive is plugged in. Unplug the ones you do not want to use, then press Yes.',
    'backup-pair-drive-needs-format': 'This drive has to be formatted to use it.',
    'backup-pair-ask-not-standing': 'Your HomeServer is not asking this device any more.',
    'backup-pair-already-accepted': 'This device is already paired with your HomeServer.',
    'nas-backup-too-small': 'This drive is too small for your NAS.',
    'nas-drive-not-blank': 'This drive holds files. Erase it to use it.',
    'nas-prefire-unavailable': 'The drive check is not available right now.',
    'mirror-home-unproven': 'This device cannot confirm your HomeServer.',
    'backup-drive-ask-failed': 'Pairing did not go through. Try again.',
    'exousia-pin-required': 'Exit Admin Mode and enter it again, then try again.',
    'exousia-pin-wrong': 'Exit Admin Mode and enter it again, then try again.',
  };
  function openPairPin(row, signal) {
    const tile = updateView?.querySelector('[data-notification-update-tile]');
    const label = pinForm?.querySelector('[data-notification-pin-label]');
    if (!tile || !label || !pinInput || !resultLine) return;
    clearUpdate();
    updateMode = 'pair';
    updateId = row.dataset.id;
    updateFrom = row.closest('[data-notifications-hidden-list]') ? 'hidden' : 'main';
    ['tag', 'title'].forEach(name => {
      const target = tile.querySelector(`[data-notification-update-${name}]`);
      if (target) target.textContent = row.querySelector(`[data-bind="${name}"]`)?.textContent || '';
    });
    const body = tile.querySelector('[data-notification-update-body]');
    if (body) body.textContent = signal === 'nas-drive-not-blank'
      ? 'This drive holds files. Type your PIN to erase it and use it as your backup drive.'
      : 'This drive will be formatted for your backup. Type your PIN to go on.';
    label.textContent = 'PIN';
    const confirm = tile.querySelector('[data-notification-pin-confirm]');
    if (confirm) { confirm.textContent = 'Yes'; confirm.setAttribute('aria-label', 'Yes'); }
    showView('update');
    pinInput.focus();
  }
  async function pairYes(row, flash) {
    if (!row || !admin() || pending !== null) return;
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!attendanceHeaders) return;
    const id = row.dataset.id;
    const generation = updateGeneration;
    const feedback = flash ? resultLine : row.querySelector('[data-notification-feedback]');
    pending = id;
    pauseLists(true);
    sync();
    try {
      const response = await fetch(`/notifications/${encodeURIComponent(id)}/pair-yes`, {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendanceHeaders },
        body: JSON.stringify(flash ? { flash: true } : {}),
      });
      const receipt = await response.json();
      if (generation !== updateGeneration || modal.getAttribute('aria-hidden') !== 'false' || !admin()) return;
      const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
        .map(key => receipt[key]).find(value => typeof value === 'string' && value && value !== 'none');
      if (response.ok && receipt.ok === true && receipt.converged !== false) {
        feedback.textContent = 'Said yes. Updating notifications…';
        feedback.hidden = false;
        pauseLists(false);
        refresh();
      } else if (!flash && (signal === 'nas-drive-not-blank' || signal === 'backup-pair-drive-needs-format')) {
        openPairPin(row, signal);
      } else {
        feedback.textContent = messages[signal] || 'Pairing did not go through. Try again.';
        feedback.hidden = false;
      }
    } catch (_) {
      if (generation === updateGeneration && feedback) { feedback.textContent = 'This could not be reached. Please try again.'; feedback.hidden = false; }
    } finally {
      pending = null;
      if (modal.getAttribute('aria-hidden') === 'true' || !admin()) { pauseLists(false); refresh(); }
      sync();
    }
  }
  async function confirmPair() {
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!updateId || updateMode !== 'pair' || !admin() || pending !== null || !attendanceHeaders || !pinInput || !resultLine || updateView.hidden) {
      if (pinInput) pinInput.value = '';
      return;
    }
    const id = updateId, generation = updateGeneration;
    const pin = pinInput.value;
    pinInput.value = '';
    pending = id;
    sync();
    try {
      const response = await fetch('/exousia/verify', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendanceHeaders },
        body: JSON.stringify({ pin }),
      });
      const answer = await response.json();
      if (generation !== updateGeneration || modal.getAttribute('aria-hidden') !== 'false' || !admin()) return;
      resultLine.hidden = false;
      if (!response.ok) { resultLine.textContent = 'This could not be reached. Please try again.'; return; }
      if (answer.verified !== true) { resultLine.textContent = 'That is not your PIN.'; return; }
      const row = [...modal.querySelectorAll('[data-notification]')].find(item => item.dataset.id === id);
      updateMode = 'pair-sent';
      pending = null;
      await pairYes(row, true);
    } catch (_) {
      if (generation === updateGeneration) { resultLine.hidden = false; resultLine.textContent = 'This could not be reached. Please try again.'; }
    } finally {
      pinInput.value = '';
      pending = null;
      sync();
      if (generation === updateGeneration && updateMode === 'pair' && !updateView.hidden && admin()) pinInput.focus();
    }
  }
  async function act(row, action) {
    if (!admin() || pending !== null) return;
    const form = row.querySelector('[data-notification-accept]');
    if (action === 'accept' && !form.reportValidity()) return;
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!attendanceHeaders) return;
    const body = action === 'accept'
      ? { names: [...form.querySelectorAll('input[name="names"]')].map(input => input.value.trim()) } : {};

    pending = row.dataset.id;
    pauseLists(true);
    sync();
    const feedback = row.querySelector('[data-notification-feedback]');
    feedback.textContent = action === 'accept' ? 'Accepting…' : 'Working…';
    try {
      const sending = fetch(`/notifications/${encodeURIComponent(pending)}/${action}`, {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendanceHeaders },
        body: JSON.stringify(body),
      });
      const response = await sending;
      const receipt = await response.json();
      if (!response.ok || receipt.ok !== true || receipt.converged === false) {
        const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
          .map(key => receipt[key]).find(value => typeof value === 'string' && value && value !== 'none');
        feedback.textContent = messages[signal] || 'This request could not be changed. Please try again.';
      } else {
        feedback.textContent = action === 'accept' ? 'Accepted. Updating notifications…' : 'Done. Updating notifications…';
        // A successful receipt is not a private state transition. The next
        // Caduceus observation supplies Accepted, Dismissed or the empty list.
        pauseLists(false);
        refresh();
      }
    } catch (_) {
      feedback.textContent = 'This request could not be changed. Please try again.';
    } finally {
      pending = null;
      if (modal.getAttribute('aria-hidden') === 'true' || !admin()) { pauseLists(false); refresh(); }
      sync();
    }
  }
  async function press(row) {
    if (!admin() || pending !== null) return;
    const verb = row.closest('[data-notifications-hidden-list]') ? 'unhide' : 'hide';
    const wasAdmin = app.dataset.adminMode === 'true';
    pending = row.dataset.id;
    let feedback = null;
    try {
      pauseLists(true);
      sync();
      feedback = row.querySelector('[data-notification-feedback]');
      feedback.textContent = verb === 'hide' ? 'Hiding…' : 'Unhiding…';
      const response = await fetch(`/notifications/${encodeURIComponent(pending)}/${verb}`, {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1' },
        body: '{}',
      });
      const receipt = await response.json();
      if (!response.ok || receipt.ok !== true) {
        const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
          .map(key => receipt[key]).find(value => typeof value === 'string' && value && value !== 'none');
        if (feedback) feedback.textContent = messages[signal] || 'This could not be changed. Please try again.';
      } else {
        feedback.textContent = 'Updating notifications…';
        pauseLists(false);
        refresh();
      }
    } catch (_) {
      if (feedback) feedback.textContent = 'This could not be changed. Please try again.';
    } finally {
      pending = null;
      if (modal.getAttribute('aria-hidden') === 'true' || (wasAdmin && app.dataset.adminMode !== 'true')) { pauseLists(false); refresh(); }
      sync();
    }
  }
  // Every update-now asks the road door with attendance.
  // Only a row with data-pin true first opens the target's PIN view.
  function updateNow(row) {
    if (!row || !updateView || !resultLine || !pinInput || !admin() || pending !== null || !window.noesisAttendanceHeaders()) return;
    if (row.dataset.pin === 'false') { sendUpdateNow(row.dataset.id, false); return; }
    if (row.dataset.pin !== 'true') return;
    const tile = updateView.querySelector('[data-notification-update-tile]');
    const label = pinForm.querySelector('[data-notification-pin-label]');
    if (!tile || !label) return;
    clearUpdate();
    const confirm = tile.querySelector('[data-notification-pin-confirm]');
    if (confirm) confirm.textContent = 'Update now';
    updateId = row.dataset.id;
    updateFrom = row.closest('[data-notifications-hidden-list]') ? 'hidden' : 'main';
    ['tag', 'title', 'body'].forEach(name => {
      const source = row.querySelector(`[data-bind="${name}"]`);
      const target = tile.querySelector(`[data-notification-update-${name}]`);
      if (target) target.textContent = source?.textContent || '';
    });
    label.textContent = `${row.querySelector('[data-bind="tag"]')?.textContent || ''}'s PIN`;
    [['[data-notification-act]', '[data-notification-pin-confirm]'],
      ['[data-notification-hide]', '[data-initial-hidden]']].forEach(([from, to]) => {
      const source = row.querySelector(from);
      const target = tile.querySelector(to);
      if (target) {
        const name = source?.getAttribute('aria-label');
        if (name !== null && name !== undefined) target.setAttribute('aria-label', name);
        else target.removeAttribute('aria-label');
      }
    });
    showView('update');
    pinInput.focus();
  }
  function backFromUpdate() {
    const from = updateFrom;
    clearUpdate();
    showView(from);
    modal.querySelector(from === 'main' ? '[data-notifications-hidden-open] button' : '[data-notifications-back] button')?.focus();
  }
  async function sendUpdateNow(id, withPin) {
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!id || !admin() || pending !== null || !attendanceHeaders || !resultLine) return;
    if (withPin && (!updateView || updateView.hidden || !pinInput || id !== updateId)) return;
    const generation = updateGeneration;
    const pin = withPin && pinInput ? pinInput.value : undefined;
    if (pinInput) pinInput.value = '';
    pending = id;
    sync();
    resultLine.hidden = false;
    resultLine.textContent = 'Updating…';
    delete resultLine.dataset.ok;
    let pinRefused = false;
    try {
      const response = await fetch(`/notifications/${encodeURIComponent(id)}/update-now`, {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendanceHeaders },
        body: JSON.stringify(withPin ? { pin } : {}),
      });
      let answer;
      try { answer = await response.json(); } catch (_) { answer = null; }
      if (generation === updateGeneration && modal.getAttribute('aria-hidden') === 'false') {
        const readable = answer && typeof answer.line === 'string' && answer.line.trim();
        resultLine.textContent = readable ? answer.line : 'Update now was refused';
        resultLine.dataset.ok = String(!!readable && answer.ok === true);
        resultLine.hidden = false;
        pinRefused = typeof answer?.signal === 'string' && answer.signal.startsWith('exousia-pin-');
      }
    } catch (_) {
      if (generation === updateGeneration && modal.getAttribute('aria-hidden') === 'false') {
        resultLine.textContent = 'This could not be reached. Please try again.';
        resultLine.dataset.ok = 'false';
        resultLine.hidden = false;
      }
    } finally {
      pending = null;
      sync();
      if (withPin && generation === updateGeneration && modal.getAttribute('aria-hidden') === 'false' && updateView && !updateView.hidden) {
        if (pinRefused && pinInput) pinInput.focus();
        else updateView.querySelector('[data-notifications-back-update] button')?.focus();
      }
      refresh();
    }
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-notifications-open]')) { open(true); return; }
    if (event.target.closest('[data-notifications-modal-close]')) { open(false); return; }
    if (event.target.closest('[data-notifications-hidden-open] button')) { showHidden(true); modal.querySelector('[data-notifications-back] button').focus(); return; }
    if (event.target.closest('[data-notifications-back] button')) { showHidden(false); modal.querySelector('[data-notifications-hidden-open] button').focus(); return; }
    if (event.target.closest('[data-notifications-back-update] button')) { backFromUpdate(); return; }
    if (event.target.closest('[data-notification-pin-confirm]')) { if (updateId) { if (updateMode === 'pair') confirmPair(); else if (updateMode === 'update') sendUpdateNow(updateId, true); } return; }
    const button = event.target.closest('[data-notification-act]');
    if (button && button.dataset.verb === 'update-now') { updateNow(button.closest('[data-notification]')); return; }
    if (button && button.dataset.verb === 'pair-yes') { pairYes(button.closest('[data-notification]'), false); return; }
    if (button && button.dataset.verb === 'accept') { act(button.closest('[data-notification]'), button.dataset.verb); return; }
    const hide = event.target.closest('[data-notification-hide]');
    if (hide) press(hide.closest('[data-notification]'));
  });
  document.addEventListener('submit', event => {
    if (event.target.closest('form[data-notification-pin]')) { event.preventDefault(); return; }
    const form = event.target.closest('[data-notification-accept]');
    if (!form) return;
    event.preventDefault();
  });
  modal.addEventListener('input', event => {
    if (event.target.matches('input[name="names"]')) pauseLists(true);
  });
  document.addEventListener('keydown', event => {
    if (modal.getAttribute('aria-hidden') !== 'false') return;
    if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.keyCode !== 229 &&
        event.target instanceof Element && event.target.matches('input[name="pin"]') &&
        event.target.closest('form[data-notification-pin]') === pinForm && updateView && !updateView.hidden) {
      event.preventDefault();
      if (updateId) { if (updateMode === 'pair') confirmPair(); else if (updateMode === 'update') sendUpdateNow(updateId, true); }
    }
    if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.keyCode !== 229 &&
        event.target instanceof Element && event.target.matches('input[name="names"]')) {
      const row = event.target.closest('[data-notification]');
      if (row) { event.preventDefault(); act(row, 'accept'); }
    }
    if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button, input, summary')].filter(node => !node.disabled && !node.closest('[hidden], [data-initial-hidden]') && (admin() || !node.closest('[data-admin-only]')));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  new MutationObserver(() => {
    if (!admin()) { if (updateView && !updateView.hidden) clearUpdate(); showHidden(false); }
    if (!admin() && !pending) { pauseLists(false); refresh(); }
    sync();
  }).observe(app, { attributes: true, attributeFilter: ['data-admin-mode'] });
  document.addEventListener('noesis:projected', () => {
    sync();
    const label = modal.querySelector('[data-notifications-hidden-label]');
    const button = modal.querySelector('[data-notifications-hidden-open] button');
    if (label && button && label.textContent) button.textContent = label.textContent;
  });
  sync();
})();
