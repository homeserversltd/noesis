(() => {
  'use strict';
  const app = document.querySelector('.app');
  const admin = () => app.dataset.adminMode === 'true';
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const actions = [
    ['shutdown', '/power/shutdown', 'Shutting down this box…'],
    ['reboot', '/power/reboot', 'Rebooting this box… waiting to reconnect.'],
  ].map(([name, path, acceptedMessage]) => {
    const opener = document.querySelector(`[data-power-${name}-open] button`);
    const dialog = document.getElementById(opener.dataset.crownDialogOpen);
    return {name, path, acceptedMessage, opener, dialog,
      confirm: dialog.querySelector(`[data-power-${name}-confirm]`),
      feedback: dialog.querySelector(`[data-power-${name}-feedback]`)};
  });
  let busy = false, epoch = 0;

  function setBusy(value) {
    busy = value;
    actions.forEach(({confirm}) => { confirm.disabled = value; });
  }

  async function reconnect() {
    // The staff acknowledges before acting. Give the old listener time to go down.
    await sleep(5000);
    while (true) {
      try {
        const response = await fetch('/health', {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(1000)});
        if (response.status === 200) { location.reload(); return; }
      } catch (_) { /* The box may still be coming back. */ }
      await sleep(1000);
    }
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
      epoch++;
      setBusy(false);
      feedback.textContent = '';
      window.CrownModalDismiss?.reset(dialog);
    });

    confirm.addEventListener('click', async () => {
      const attendance = window.noesisAttendanceHeaders();
      if (!dialog.open || busy || attendance === null) return;
      const turn = epoch;
      const report = message => { if (turn === epoch && admin()) feedback.textContent = message; };
      let accepted = false;
      setBusy(true);
      report('Sending power request…');
      try {
        const response = await window.noesisFetchAttended(path, () => {
          const freshAttendance = window.noesisAttendanceHeaders();
          if (freshAttendance === null) throw new Error('admin ended');
          return {method:'POST', cache:'no-store', redirect:'error',
            headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:'{}'};
        });
        const value = await response.json();
        accepted = response.ok && value?.ok === true;
        if (!accepted) {
          report(value?.firstMissingSignal || 'The power request was not accepted.');
          return;
        }
        report(acceptedMessage);
        if (name === 'reboot') void reconnect();
      } catch (_) {
        report('Could not confirm the power request. Check this box before retrying.');
      } finally {
        if (!accepted && turn === epoch) setBusy(false);
      }
    });
  }

  new MutationObserver(() => {
    if (admin()) return;
    epoch++;
    setBusy(false);
    for (const {dialog, feedback} of actions) {
      if (dialog.open) dialog.close();
      feedback.textContent = '';
      window.CrownModalDismiss?.reset(dialog);
    }
  }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
})();