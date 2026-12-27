(() => {
  'use strict';
  const app = document.querySelector('.app');
  const modal = document.querySelector('[data-notifications-modal-backdrop]');
  const opener = document.querySelector('[data-notifications-open]');
  if (!app || !modal || !opener) return;
  const list = modal.querySelector('[data-notifications-list]');
  const hiddenList = modal.querySelector('[data-notifications-hidden-list]');
  const hiddenOpen = modal.querySelector('[data-notifications-hidden-open]');
  const mainView = modal.querySelector('[data-notifications-view="main"]');
  const hiddenView = modal.querySelector('[data-notifications-view="hidden"]');
  const updateView = modal.querySelector('[data-notifications-view="update"]');
  const resultLine = modal.querySelector('[data-notification-result]');
  const pinForm = updateView?.querySelector('form[data-notification-pin]');
  const pinInput = pinForm?.querySelector('input[name="pin"]');
  const pairDanger = updateView?.querySelector('[data-notification-pair-danger]');
  const pairAckWrap = updateView?.querySelector('[data-notification-pair-ack-wrap]');
  const pairAck = updateView?.querySelector('[data-notification-pair-ack] input[type="checkbox"]');
  const pairDrive = updateView?.querySelector('[data-notification-pair-drive]');
  const pairState = updateView?.querySelector('[data-notification-pair-state]');
  let updateId = null;
  let updateFrom = 'main';
  let updateMode = 'update';
  let updateGeneration = 0;
  let pairDevice = null;
  let pairDeviceId = null;

  const {attendedReceipt, setLoading} = window.noesisClient;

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
    pairDevice = null;
    pairDeviceId = null;
    if (pairDanger) pairDanger.hidden = true;
    if (pairAckWrap) pairAckWrap.hidden = true;
    if (pairAck) pairAck.checked = false;
    if (pairDrive) pairDrive.textContent = '';
    if (pairState) pairState.textContent = '';
    if (pinInput) pinInput.value = '';
    if (resultLine) {
      resultLine.hidden = true;
      resultLine.textContent = '';
      delete resultLine.dataset.ok;
    }
  }

  const admin = () => app.dataset.adminMode === 'true';
  let pending = null;
  let pendingButton = null;
  function setPending(id, button = null) {
    pending = id;
    pendingButton = id === null ? null : button;
  }
  const refresh = () => document.dispatchEvent(new Event('noesis:refresh'));
  function syncPairConfirm() {
    const confirm = updateView?.querySelector('[data-notification-pin-confirm]');
    if (confirm && updateMode === 'pair') confirm.disabled = !admin() || pending !== null || !pairAck?.checked;
  }
  pairAck?.addEventListener('change', syncPairConfirm);
  function sync() {
    modal.querySelectorAll('[data-notification-act], [data-notification-hide]').forEach(button => {
      const loading = pending !== null && button === pendingButton;
      setLoading(button, loading, !admin() || pending !== null);
    });
    modal.querySelectorAll('[data-notification-accept]').forEach(form => {
      // CSS controls presentation; disabled controls and the handler also reject guest intent.
      form.querySelectorAll('input, button').forEach(control => { control.disabled = !admin() || pending !== null; });
    });
    if (pinInput) pinInput.disabled = !admin() || pending !== null;
    const confirm = updateView?.querySelector('[data-notification-pin-confirm]');
    if (confirm) {
      confirm.disabled = !admin() || pending !== null || updateMode === 'pair-sent';
      const loading = pending !== null && confirm === pendingButton;
      confirm.classList.toggle('ui-button--loading', loading);
      if (loading) confirm.setAttribute('aria-busy', 'true');
      else confirm.removeAttribute('aria-busy');
    }
    syncPairConfirm();
  }
  function open() {
    if (modal.open) return;
    showHidden(false);
    sync();
    modal.showModal();
    refresh();
  }
  function close() {
    if (!modal.open) return;
    clearUpdate();
    showHidden(false);
    modal.close();
    window.CrownModalDismiss?.reset(modal);
    if (!pending) { pauseLists(false); refresh(); }
  }
  const messages = {
    'link-up-name-invalid': 'Use a name such as my-device.home.arpa.',
    'link-up-name-taken': 'That name is already used on your network',
    'link-up-admin-required': 'The owner can accept this in Admin Mode',
    'link-up-accept-on-homeserver': 'Open Notifications on your HomeServer to accept or dismiss this request.',
    'caduceus-administrative-pin-required': 'Your Admin Mode session could not be renewed. Try again.',
    'caduceus-administrative-pin-invalid': 'Your Admin Mode session could not be renewed. Try again.',
    'notification-act-on-homeserver': 'The HomeServer keeps this list, and this body cannot change it yet.',
    'notification-gateway-unreachable': 'Your HomeServer did not answer. Please try again.',
    'notification-absent': 'That notification is already gone.',
    'notification-unavailable': 'This could not be reached. Please try again.',
    'backup-pair-drive-absent': 'Plug the backup drive into this device, then press Yes.',
    'backup-pair-drive-choice-required': 'Choose one of the available USB drives and try again.',
    'backup-pair-drive-needs-format': 'This drive has to be formatted to use it.',
    'backup-pair-ask-not-standing': 'Your HomeServer is not asking this device any more.',
    'backup-pair-already-accepted': 'This device is already paired with your HomeServer.',
    'nas-backup-too-small': 'This drive is too small for your NAS.',
    'nas-drive-not-blank': 'This drive holds files. Erase it to use it.',
    'nas-prefire-unavailable': 'The drive check is not available right now.',
    'mirror-home-unproven': 'This device cannot confirm your HomeServer.',
    'backup-drive-ask-failed': 'Pairing did not go through. Try again.',
    'exousia-pin-required': 'Your Admin Mode session could not be renewed. Try again.',
    'exousia-pin-wrong': 'Your Admin Mode session could not be renewed. Try again.',
  };
  function openPairPin(row, signal, device = pairDevice) {
    const tile = updateView?.querySelector('[data-notification-update-tile]');
    const label = pinForm?.querySelector('[data-notification-pin-label]');
    if (!tile || !label || !pinInput || !resultLine) return;
    clearUpdate();
    pairDevice = typeof device === 'string' ? device : null;
    pairDeviceId = row.dataset.id;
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
    if (pairDanger) pairDanger.hidden = false;
    if (pairAckWrap) pairAckWrap.hidden = false;
    if (pairAck) pairAck.checked = false;
    if (pairDrive) pairDrive.textContent = `Drive: ${device || 'Selected USB drive'}`;
    if (pairState) pairState.textContent = signal === 'nas-drive-not-blank'
      ? 'State: Has existing files — ALL files will be erased' : 'State: Will be erased and formatted for backup';
    if (confirm) { confirm.textContent = 'Erase, Format & Pair'; confirm.setAttribute('aria-label', 'Erase, Format & Pair'); }
    syncPairConfirm();
    showView('update');
    pinInput.focus();
  }
  async function pairYes(row, flash, device, activeButton = null) {
    if (!row || !admin() || pending !== null) return;
    const id = row.dataset.id;
    if (pairDeviceId !== id) { pairDevice = null; pairDeviceId = id; }
    if (typeof device === 'string' && device) pairDevice = device;
    const generation = updateGeneration;
    const feedback = flash ? resultLine : row.querySelector('[data-notification-feedback]');
    const body = {};
    if (pairDevice) body.device = pairDevice;
    if (flash) body.flash = true;
    setPending(id, activeButton || (flash ? null : row.querySelector('[data-notification-act][data-verb="pair-yes"]')));
    window.showNoesisToast(flash ? 'Preparing and pairing the backup drive…' : 'Pairing the backup drive…', 'info');
    pauseLists(true);
    sync();
    try {
      const result = await attendedReceipt(`/notifications/${encodeURIComponent(id)}/pair-yes`, body);
      const {response, receipt} = result;
      if (generation !== updateGeneration || !modal.open || !admin()) return;
      const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
        .map(key => receipt?.[key]).find(value => typeof value === 'string' && value && value !== 'none');
      if (response.ok && receipt?.ok === true && receipt.converged !== false) {
        if (flash && updateView && !updateView.hidden) {
          const from = updateFrom;
          clearUpdate();
          showView(from);
          resultLine.textContent = 'Your backup drive is paired.';
          resultLine.hidden = false;
        } else if (feedback) {
          feedback.textContent = 'Said yes. Updating notifications…';
          feedback.hidden = false;
        }
        window.showNoesisToast('Your backup drive is paired.', 'success');
        pauseLists(false);
        refresh();
      } else if (!flash && signal === 'backup-pair-drive-choice-required' && Array.isArray(receipt?.candidates)) {
        const picked = typeof window.noesisPickBackupDrive === 'function'
          ? await window.noesisPickBackupDrive(receipt.candidates) : null;
        if (generation !== updateGeneration || !modal.open || !admin()) return;
        if (typeof picked === 'string' && picked) {
          pairDevice = picked;
          setPending(null);
          sync();
          await pairYes(row, false, picked, activeButton);
        } else if (feedback) {
          feedback.textContent = 'Choose one of the available USB drives and try again.';
          feedback.hidden = false;
        }
      } else if (!flash && (signal === 'nas-drive-not-blank' || signal === 'backup-pair-drive-needs-format')) {
        openPairPin(row, signal, pairDevice);
      } else {
        if (flash) updateMode = 'pair';
        const message = result.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : messages[signal] || 'Pairing did not go through. Try again.';
        if (feedback) {
          feedback.textContent = message;
          feedback.hidden = false;
        }
        window.showNoesisToast(message, 'error');
      }
    } catch (_) {
      if (generation === updateGeneration && feedback) {
        if (flash) updateMode = 'pair';
        feedback.textContent = 'This could not be reached. Please try again.';
        feedback.hidden = false;
      }
      if (generation === updateGeneration && modal.open) window.showNoesisToast('Could not reach the backup pairing service.', 'error');
    } finally {
      setPending(null);
      if (!modal.open || !admin()) { pauseLists(false); refresh(); }
      sync();
    }
  }
  async function confirmPair(activeButton = null) {
    if (!updateId || updateMode !== 'pair' || !admin() || pending !== null || !pinInput || !resultLine || updateView.hidden) {
      if (pinInput) pinInput.value = '';
      return;
    }
    if (!pairAck?.checked) {
      pinInput.value = '';
      resultLine.textContent = 'Check the box to confirm you understand all data will be permanently erased.';
      resultLine.hidden = false;
      window.showNoesisToast(resultLine.textContent, 'error');
      return;
    }
    const id = updateId, generation = updateGeneration;
    let pin = pinInput.value;
    pinInput.value = '';
    setPending(id, activeButton);
    sync();
    try {
      const result = await attendedReceipt('/exousia/verify', {pin});
      const {response, receipt: answer} = result;
      if (generation !== updateGeneration || !modal.open || !admin()) return;
      resultLine.hidden = false;
      if (!response.ok || answer?.verified !== true) {
        resultLine.textContent = result.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : !response.ok ? 'PIN verification is unavailable. Try again.' : 'That is not your PIN.';
        window.showNoesisToast(resultLine.textContent, 'error');
        return;
      }
      const row = [...modal.querySelectorAll('[data-notification]')].find(item => item.dataset.id === id);
      updateMode = 'pair-sent';
      setPending(null);
      await pairYes(row, true, pairDevice, activeButton);
    } catch (_) {
      if (generation === updateGeneration) {
        resultLine.hidden = false; resultLine.textContent = 'This could not be reached. Please try again.';
        window.showNoesisToast(resultLine.textContent, 'error');
      }
    } finally {
      pin = '';
      pinInput.value = '';
      setPending(null);
      sync();
      if (generation === updateGeneration && updateMode === 'pair' && !updateView.hidden && admin()) pinInput.focus();
    }
  }
  async function act(row, action, activeButton = null) {
    if (!admin() || pending !== null) return;
    const form = row.querySelector('[data-notification-accept]');
    if (action === 'accept' && !form.reportValidity()) {
      window.showNoesisToast('Check the names before accepting this request.', 'error');
      return;
    }
    const body = action === 'accept'
      ? { names: [...form.querySelectorAll('input[name="names"]')].map(input => input.value.trim()) } : {};

    const actionButton = activeButton || [...row.querySelectorAll('[data-notification-act]')]
      .find(button => button.dataset.verb === action);
    setPending(row.dataset.id, actionButton);
    pauseLists(true);
    sync();
    const feedback = row.querySelector('[data-notification-feedback]');
    feedback.textContent = action === 'accept' ? 'Accepting…' : 'Working…';
    try {
      const result = await attendedReceipt(`/notifications/${encodeURIComponent(pending)}/${action}`, body);
      const {response, receipt} = result;
      if (!response.ok || receipt?.ok !== true || receipt.converged === false) {
        const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
          .map(key => receipt?.[key]).find(value => typeof value === 'string' && value && value !== 'none');
        feedback.textContent = result.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : messages[signal] || 'This request could not be changed. Please try again.';
          if (admin()) window.showNoesisToast(feedback.textContent, 'error');
      } else {
        feedback.textContent = action === 'accept' ? 'Accepted. Updating notifications…' : 'Done. Updating notifications…';
        if (admin()) window.showNoesisToast(action === 'accept' ? 'Request accepted.' : 'Notification updated.', 'success');
        // A successful receipt is not a private state transition. The next
        // Caduceus observation supplies Accepted, Dismissed or the empty list.
        pauseLists(false);
        refresh();
      }
    } catch (_) {
      feedback.textContent = 'This request could not be changed. Please try again.';
      if (admin()) window.showNoesisToast(feedback.textContent, 'error');
    } finally {
      setPending(null);
      if (!modal.open || !admin()) { pauseLists(false); refresh(); }
      sync();
    }
  }
  async function press(row, activeButton = null) {
    if (!admin() || pending !== null) return;
    const verb = row.closest('[data-notifications-hidden-list]') ? 'unhide' : 'hide';
    const wasAdmin = app.dataset.adminMode === 'true';
    setPending(row.dataset.id, activeButton || row.querySelector('[data-notification-hide]'));
    let feedback = null;
    try {
      pauseLists(true);
      sync();
      feedback = row.querySelector('[data-notification-feedback]');
      feedback.textContent = verb === 'hide' ? 'Hiding…' : 'Unhiding…';
      const {response, receipt, lapsed} = await attendedReceipt(`/notifications/${encodeURIComponent(pending)}/${verb}`, {});
      if (!response.ok || receipt?.ok !== true || receipt.converged === false) {
        const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error']
          .map(key => receipt?.[key]).find(value => typeof value === 'string' && value && value !== 'none');
        const message = lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : messages[signal] || 'This could not be changed. Please try again.';
        if (feedback) feedback.textContent = message;
        if (admin()) window.showNoesisToast(message, 'error');
      } else {
        feedback.textContent = 'Updating notifications…';
        if (admin()) window.showNoesisToast(verb === 'hide' ? 'Notification hidden.' : 'Notification unhidden.', 'success');
        pauseLists(false);
        refresh();
      }
    } catch (_) {
      if (feedback) feedback.textContent = 'This could not be changed. Please try again.';
      if (admin()) window.showNoesisToast('Could not change the notification. Please try again.', 'error');
    } finally {
      setPending(null);
      if (!modal.open || (wasAdmin && app.dataset.adminMode !== 'true')) { pauseLists(false); refresh(); }
      sync();
    }
  }
  // Every update-now asks the road door with attendance.
  // Only a row with data-pin true first opens the target's PIN view.
  function updateNow(row, activeButton = null) {
    if (!row || !updateView || !resultLine || !pinInput || !admin() || pending !== null) return;
    if (row.dataset.pin === 'false') { sendUpdateNow(row.dataset.id, false, activeButton); return; }
    if (row.dataset.pin !== 'true') return;
    const tile = updateView.querySelector('[data-notification-update-tile]');
    const label = pinForm.querySelector('[data-notification-pin-label]');
    if (!tile || !label) return;
    clearUpdate();
    const confirm = tile.querySelector('[data-notification-pin-confirm]');
    if (confirm) confirm.textContent = 'Update now';
    sync();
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
  async function sendUpdateNow(id, withPin, activeButton = null) {
    if (!id || !admin() || pending !== null || !resultLine) return;
    if (withPin && (!updateView || updateView.hidden || !pinInput || id !== updateId)) return;
    const generation = updateGeneration;
    let pin = withPin && pinInput ? pinInput.value : undefined;
    if (pinInput) pinInput.value = '';
    setPending(id, activeButton);
    sync();
    resultLine.hidden = false;
    resultLine.textContent = 'Updating…';
    window.showNoesisToast('Requesting an update…', 'info');
    delete resultLine.dataset.ok;
    let pinRefused = false;
    try {
      const result = await attendedReceipt(`/notifications/${encodeURIComponent(id)}/update-now`, withPin ? {pin} : {});
      const {response, receipt: answer} = result;
      if (generation === updateGeneration && modal.open) {
        const readable = answer && typeof answer.line === 'string' && answer.line.trim();
        resultLine.textContent = result.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : readable ? answer.line : 'Update now was refused';
        const accepted = !result.lapsed && response.ok && !!readable && answer.ok === true && answer.converged !== false;
        resultLine.dataset.ok = String(accepted);
        window.showNoesisToast(accepted ? 'Update request accepted.' : 'Could not complete the update request. See the notification for details.',
          accepted ? 'success' : 'error');
        resultLine.hidden = false;
        pinRefused = typeof answer?.signal === 'string' && answer.signal.startsWith('exousia-pin-');
      }
    } catch (_) {
      if (generation === updateGeneration && modal.open) {
        resultLine.textContent = 'This could not be reached. Please try again.';
        resultLine.dataset.ok = 'false';
        window.showNoesisToast(resultLine.textContent, 'error');
        resultLine.hidden = false;
      }
    } finally {
      pin = '';
      setPending(null);
      sync();
      if (withPin && generation === updateGeneration && modal.open && updateView && !updateView.hidden) {
        if (pinRefused && pinInput) pinInput.focus();
        else updateView.querySelector('[data-notifications-back-update] button')?.focus();
      }
      refresh();
    }
  }
  opener.addEventListener('click', open);
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) { close(); return; }
    if (event.target.closest('[data-notifications-hidden-open] button')) { showHidden(true); modal.querySelector('[data-notifications-back] button').focus(); return; }
    if (event.target.closest('[data-notifications-back] button')) { showHidden(false); modal.querySelector('[data-notifications-hidden-open] button').focus(); return; }
    if (event.target.closest('[data-notifications-back-update] button')) { backFromUpdate(); return; }
    const pinConfirm = event.target.closest('[data-notification-pin-confirm]');
    if (pinConfirm) {
      if (updateId) {
        if (updateMode === 'pair') confirmPair(pinConfirm);
        else if (updateMode === 'update') sendUpdateNow(updateId, true, pinConfirm);
      }
      return;
    }
    const button = event.target.closest('[data-notification-act]');
    if (button && button.dataset.verb === 'update-now') { updateNow(button.closest('[data-notification]'), button); return; }
    if (button && button.dataset.verb === 'pair-yes') { pairYes(button.closest('[data-notification]'), false, null, button); return; }
    if (button && button.dataset.verb === 'accept') { act(button.closest('[data-notification]'), button.dataset.verb, button); return; }
    const hide = event.target.closest('[data-notification-hide]');
    if (hide) press(hide.closest('[data-notification]'), hide);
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
  modal.addEventListener('keydown', event => {
    if (!modal.open) return;
    if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.keyCode !== 229 &&
        event.target instanceof Element && event.target.matches('input[name="pin"]') &&
        event.target.closest('form[data-notification-pin]') === pinForm && updateView && !updateView.hidden) {
      event.preventDefault();
      const confirm = updateView.querySelector('[data-notification-pin-confirm]');
      if (updateId) {
        if (updateMode === 'pair') confirmPair(confirm);
        else if (updateMode === 'update') sendUpdateNow(updateId, true, confirm);
      }
    }
    if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.keyCode !== 229 &&
        event.target instanceof Element && event.target.matches('input[name="names"]')) {
      const row = event.target.closest('[data-notification]');
      if (row) { event.preventDefault(); act(row, 'accept'); }
    }

  });
  document.addEventListener('noesis:admin-enter', sync);
  document.addEventListener('noesis:admin-exit', () => {
    if (updateView && !updateView.hidden) clearUpdate();
    showHidden(false);
    if (!pending) { pauseLists(false); refresh(); }
    sync();
  });
  document.addEventListener('noesis:projected', () => {
    sync();
    if (hiddenOpen?.hidden && !hiddenView.hidden) showHidden(false);
    const label = modal.querySelector('[data-notifications-hidden-label]');
    const button = modal.querySelector('[data-notifications-hidden-open] button');
    if (label && button && label.textContent) button.textContent = label.textContent;
  });
  sync();
})();
