(() => {
  'use strict';
  const app = document.querySelector('.app');
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="system"]');
  const toggle = panel.querySelector('[data-sudo-switch]');
  const feedback = panel.querySelector('[data-sudo-feedback]');
  const {attendedPost, disableSwitch} = window.noesisClient;
  const disabled = value => disableSwitch(toggle, value);
  const active = () => !hidden && app.dataset.adminMode === 'true';
  const unavailable = 'The passwordless sudo setting is unavailable. Please try again.';
  let epoch = 0, known = null, saving = false, hidden = false;

  async function refresh() {
    if (!active() || saving) return;
    const turn = ++epoch;
    disabled(true);
    try {
      const response = await fetch('/sudo/mode', {cache: 'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const value = await response.json();
      if (value.ok !== true || typeof value.passwordless_sudo !== 'boolean') throw new Error('invalid');
      if (turn !== epoch || !active()) return;
      known = toggle.checked = value.passwordless_sudo;
      feedback.textContent = '';
      disabled(false);
      return known;
    } catch (_) {
      if (turn !== epoch || !active()) return;
      known = null;
      feedback.textContent = unavailable;
    }
  }

  async function change() {
    const requested = toggle.checked;
    toggle.checked = known === true;
    if (!active() || saving || toggle.disabled || known === null || requested === known) return;
    const turn = ++epoch;
    saving = true;
    disabled(true);
    feedback.textContent = 'Saving…';
    let accepted = false;
    try {
      const response = await attendedPost('/sudo/mode', {passwordless_sudo: requested});
      const receipt = await response.json();
      accepted = response.ok && receipt.ok === true && receipt.converged === true &&
        receipt.sudoMode?.passwordless_sudo === requested;
    } catch (_) { /* The readback still establishes the current state. */ }
    saving = false;
    if (!active()) return;
    const confirmWrite = turn === epoch;
    const readback = refresh();
    const readTurn = epoch;
    const value = await readback;
    if (!confirmWrite || readTurn !== epoch || !active()) return;
    const confirmed = accepted && value === requested;
    const message = confirmed ? (requested ? 'Passwordless sudo is now on.' : 'Passwordless sudo is now off.') :
      (!accepted ? 'The passwordless sudo change was not accepted.' : 'Could not confirm the passwordless sudo change.');
    if (!confirmed) feedback.textContent = value === undefined ? `${message} ${unavailable}` : message;
    window.showNoesisToast(message, confirmed ? 'success' : 'error');
  }

  function reset() {
    ++epoch;
    known = null;
    toggle.checked = false;
    disabled(true);
    feedback.textContent = '';
  }

  toggle.addEventListener('change', change);
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope === 'admin' && event.detail.id === 'system') void refresh();
  });
  document.addEventListener('noesis:admin-enter', () => { void refresh(); });
  document.addEventListener('noesis:admin-exit', reset);
  window.addEventListener('pagehide', () => { hidden = true; reset(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { hidden = false; void refresh(); }
  });
})();
