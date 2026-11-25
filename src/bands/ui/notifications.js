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

  function pauseLists(paused) {
    [list, hiddenList].forEach(node => {
      if (paused) node.dataset.bindPaused = 'true';
      else delete node.dataset.bindPaused;
    });
  }
  function showHidden(hidden) {
    mainView.hidden = hidden;
    hiddenView.hidden = !hidden;
  }

  const admin = () => app.dataset.adminMode === 'true';
  let pending = null;
  const refresh = () => document.dispatchEvent(new Event('noesis:refresh'));
  function sync() {
    modal.querySelectorAll('[data-notification-guest]').forEach(node => { node.hidden = admin(); });
    modal.querySelectorAll('[data-notification-accept]').forEach(form => {
      const busy = form.closest('[data-notification]').dataset.id === pending;
      // CSS controls presentation; disabled controls and the handler also reject guest intent.
      form.querySelectorAll('input, button').forEach(control => { control.disabled = !admin() || busy; });
    });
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
  };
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
    if (pending !== null) return;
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
  document.addEventListener('click', event => {
    if (event.target.closest('[data-notifications-open]')) { open(true); return; }
    if (event.target.closest('[data-notifications-modal-close]')) { open(false); return; }
    if (event.target.closest('[data-notifications-hidden-open] button')) { showHidden(true); modal.querySelector('[data-notifications-back] button').focus(); return; }
    if (event.target.closest('[data-notifications-back] button')) { showHidden(false); modal.querySelector('[data-notifications-hidden-open] button').focus(); return; }
    const button = event.target.closest('[data-notification-act]');
    if (button && button.dataset.verb === 'accept') { act(button.closest('[data-notification]'), button.dataset.verb); return; }
    const hide = event.target.closest('[data-notification-hide]');
    if (hide) press(hide.closest('[data-notification]'));
  });
  document.addEventListener('submit', event => {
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
        event.target instanceof Element && event.target.matches('input[name="names"]')) {
      const row = event.target.closest('[data-notification]');
      if (row) { event.preventDefault(); act(row, 'accept'); }
    }
    if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button, input, summary')].filter(node => !node.disabled && !node.closest('[hidden]') && (admin() || !node.closest('[data-admin-only]')));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  new MutationObserver(() => {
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
