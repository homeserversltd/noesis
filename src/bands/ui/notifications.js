(() => {
  'use strict';
  const app = document.querySelector('.app');
  const modal = document.querySelector('[data-notifications-modal-backdrop]');
  const opener = document.querySelector('[data-notifications-open]');
  if (!app || !modal || !opener) return;
  const list = modal.querySelector('[data-notifications-list]');
  const pin = modal.querySelector('input[name="pin"]');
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
    modal.classList.toggle('open', enabled);
    modal.setAttribute('aria-hidden', String(!enabled));
    if (enabled) {
      sync();
      modal.querySelector('[data-notifications-modal-close]').focus();
      refresh();
    } else {
      pin.value = '';
      if (!pending) { delete list.dataset.bindPaused; refresh(); }
      opener.focus();
    }
  }
  const messages = {
    'link-up-name-invalid': 'Use a name such as my-device.home.arpa.',
    'link-up-name-taken': 'That name is already used on your network',
    'link-up-admin-required': 'The owner can accept this in Admin Mode',
    'link-up-accept-on-homeserver': 'Open Notifications on your HomeServer to accept or dismiss this request.',
    'caduceus-administrative-pin-required': 'Enter your household PIN, then try again.',
    'caduceus-administrative-pin-invalid': 'Your household PIN was not accepted. Please try again.',
  };
  async function act(row, action) {
    if (!admin() || pending !== null) return;
    const form = row.querySelector('[data-notification-accept]');
    if (action === 'accept' && !form.reportValidity()) return;
    const body = action === 'accept'
      ? { names: [...form.querySelectorAll('input[name="names"]')].map(input => input.value.trim()) } : {};
    // Reuse the existing Caduceus administrative PIN carriage, only if supplied.
    // The ordinary accept payload remains exactly {names:[...]}.
    if (pin.value) body.flags = { exousia: { pin: pin.value } };
    pin.value = '';
    pending = row.dataset.id;
    list.dataset.bindPaused = 'true';
    sync();
    const feedback = row.querySelector('[data-notification-feedback]');
    feedback.textContent = action === 'accept' ? 'Accepting…' : 'Dismissing…';
    try {
      const sending = fetch(`/notifications/${encodeURIComponent(pending)}/${action}`, {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1' },
        body: JSON.stringify(body),
      });
      if (body.flags) body.flags.exousia.pin = '';
      const response = await sending;
      const receipt = await response.json();
      if (!response.ok || receipt.ok !== true || receipt.converged === false) {
        const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
          .map(key => receipt[key]).find(value => typeof value === 'string' && value && value !== 'none');
        feedback.textContent = messages[signal] || 'This request could not be changed. Please try again.';
      } else {
        feedback.textContent = action === 'accept' ? 'Accepted. Updating notifications…' : 'Dismissed. Updating notifications…';
        // A successful receipt is not a private state transition. The next
        // Caduceus observation supplies Accepted, Dismissed or the empty list.
        delete list.dataset.bindPaused;
        refresh();
      }
    } catch (_) {
      feedback.textContent = 'This request could not be changed. Please try again.';
    } finally {
      if (body.flags) body.flags.exousia.pin = '';
      pending = null;
      if (modal.getAttribute('aria-hidden') === 'true' || !admin()) { delete list.dataset.bindPaused; refresh(); }
      sync();
    }
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-notifications-open]')) { open(true); return; }
    if (event.target.closest('[data-notifications-modal-close]') || event.target === modal) { open(false); return; }
    const dismiss = event.target.closest('[data-notification-dismiss]');
    if (dismiss) act(dismiss.closest('[data-notification]'), 'dismiss');
  });
  document.addEventListener('submit', event => {
    const form = event.target.closest('[data-notification-accept]');
    if (!form) return;
    event.preventDefault();
    act(form.closest('[data-notification]'), 'accept');
  });
  modal.addEventListener('input', event => {
    if (event.target.matches('input[name="names"]')) list.dataset.bindPaused = 'true';
  });
  document.addEventListener('keydown', event => {
    if (modal.getAttribute('aria-hidden') !== 'false') return;
    if (event.key === 'Escape') { event.preventDefault(); open(false); return; }
    if (event.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button, input, summary')].filter(node => !node.disabled && !node.closest('[hidden]') && (admin() || !node.closest('[data-admin-only]')));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  new MutationObserver(() => {
    if (!admin()) { pin.value = ''; if (!pending) { delete list.dataset.bindPaused; refresh(); } }
    sync();
  }).observe(app, { attributes: true, attributeFilter: ['data-admin-mode'] });
  document.addEventListener('noesis:projected', sync);
  sync();
})();
