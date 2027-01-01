(() => {
  'use strict';
  const app = document.querySelector('.app');
  const admin = () => app.dataset.adminMode === 'true';
  const {attendedPost, reconnect} = window.noesisClient;
  const actions = [
    ['shutdown', '/power/shutdown', 'Shutting down this HomeSI…'],
    ['reboot', '/power/reboot', 'Rebooting this HomeSI… waiting to reconnect.'],
  ].map(([name, path, acceptedMessage]) => {
    const opener = document.querySelector(`[data-power-${name}-open] button`);
    const dialog = document.getElementById(opener.dataset.crownDialogOpen);
    return {name, path, acceptedMessage, opener, dialog,
      confirm: dialog.querySelector(`[data-power-${name}-confirm]`),
      feedback: dialog.querySelector(`[data-power-${name}-feedback]`)};
  });
  let busy = false, epoch = 0, connection = null;

  function powerMessage(value) {
    switch (value?.first_missing_signal || value?.signal) {
      case 'caduceus-unreachable': return 'The box could not be reached. Please check its status before trying again.';
      case 'face-stage-vault': return 'Unlock the vault before trying again.';
      case 'face-stage-unavailable': return 'The vault status is unavailable. Please try again in a moment.';
      case 'caduceus-busy': return 'The box is busy. Please try again in a moment.';
      case 'noesis-same-origin-action-required': return 'Open this page again before retrying.';
      default: return 'The power request was not accepted. Please check the box and try again.';
    }
  }

  function setBusy(value) {
    busy = value;
    actions.forEach(({confirm}) => { confirm.disabled = value; });
  }

  function retire() {
    epoch++;
    connection?.abort(); connection = null;
    setBusy(false);
  }

  for (const {name, path, acceptedMessage, opener, dialog, confirm, feedback} of actions) {
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-controls', dialog.id);
    opener.addEventListener('click', () => {
      if (!admin() || dialog.open) return;
      if (!busy) feedback.textContent = '';
      dialog.showModal();
    });
    dialog.querySelectorAll('[data-modal-dismiss]').forEach(button => {
      button.addEventListener('click', () => { if (dialog.open) dialog.close(); });
    });
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      retire();
      feedback.textContent = '';
      window.CrownModalDismiss?.reset(dialog);
    });

    confirm.addEventListener('click', async () => {
      const attendance = window.noesisAttendanceHeaders();
      if (!dialog.open || busy || attendance === null) return;
      const turn = epoch;
      const current = () => turn === epoch && dialog.open && admin();
      const report = (message, kind) => {
        if (!current()) return;
        feedback.textContent = message;
        window.showNoesisToast(message, kind);
      };
      let accepted = false;
      setBusy(true);
      report('Sending power request…', 'info');
      try {
        const response = await attendedPost(path, {}, {redirect: 'error'});
        const value = await response.json();
        accepted = response.ok && value?.ok === true && value.converged !== false;
        if (!accepted) {
          report(powerMessage(value), 'error');
          return;
        }
        report(acceptedMessage, 'success');
        if (name === 'reboot' && current()) {
          const controller = connection = new AbortController();
          const ready = await reconnect({signal: controller.signal, current, visible: () => !document.hidden});
          if (connection === controller) connection = null;
          if (!current() || controller.signal.aborted) return;
          if (ready) location.reload();
          else {
            report('This HomeSI did not reconnect within 90 seconds. Check that it is on before trying again.', 'error');
            setBusy(false);
          }
        }
      } catch (_) {
        report('Could not confirm the power request. Check this HomeSI before retrying.', 'error');
      } finally {
        if (!accepted && turn === epoch) setBusy(false);
      }
    });
  }

  function closeAll() {
    retire();
    for (const {dialog, feedback} of actions) {
      if (dialog.open) dialog.close();
      feedback.textContent = '';
      window.CrownModalDismiss?.reset(dialog);
    }
  }
  document.addEventListener('noesis:admin-exit', closeAll);
  document.addEventListener('noesis:pane', event => { if (event.detail.id !== 'admin') closeAll(); });
  window.addEventListener('pagehide', closeAll);
})();