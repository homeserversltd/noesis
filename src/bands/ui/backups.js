(() => {
  'use strict';
  const app = document.querySelector('.app');
  const pane = document.querySelector('#pane-backups');
  if (!app || !pane) return;
  const drive = pane.querySelector('[data-backups-drive]');
  const asks = pane.querySelector('[data-backups-asks]');
  const feedback = pane.querySelector('[data-backups-feedback]');
  const choice = document.querySelector('[data-backups-choice]');
  const choices = choice.querySelector('[data-backups-choices]');
  const choicePrompt = choice.querySelector('[data-backups-choice-prompt]');
  const choiceButtonTemplate = choice.querySelector('template[data-backups-choice-button]');
  const askYesTemplate = pane.querySelector('template[data-backups-ask-yes]');
  const refreshButton = pane.querySelector('[data-backups-refresh]');
  const pinDialog = document.querySelector('[data-backups-pin]');
  const pinForm = pinDialog.querySelector('[data-backups-pin-form]');
  const pinInput = pinForm.querySelector('input[name="pin"]');
  const pinFeedback = pinForm.querySelector('[data-backups-pin-feedback]');
  const pinDrive = pinDialog.querySelector('[data-backups-pin-drive]');
  const pinState = pinDialog.querySelector('[data-backups-pin-state]');
  const pinAck = pinDialog.querySelector('[data-backups-pin-ack] input[type="checkbox"]');
  const pinSubmit = pinDialog.querySelector('[data-backups-pin-submit]');
  const driveModal = document.querySelector('[data-backups-drive-modal]');
  const chipletTemplate = pane.querySelector('template[data-backups-drive-chiplet]');
  const modalStatus = driveModal.querySelector('[data-drive-modal-status]');
  const passphraseBox = driveModal.querySelector('[data-drive-passphrase]');
  const passphraseForm = driveModal.querySelector('[data-drive-passphrase-form]');
  const passphraseInput = passphraseForm.querySelector('input[name="passphrase"]');
  const unlockAction = driveModal.querySelector('[data-drive-unlock]');
  const ejectAction = driveModal.querySelector('[data-drive-eject]');
  const pairAction = driveModal.querySelector('[data-drive-pair]');
  let liveCard = null, liveVerify = null, liveAsks = null, selectedDrive = null, pollTimer = null, pollBusy = false;
  let unlockDevice = null;
  let activeId = null, selectedDevice = null, busy = false, generation = 0;
  let pickerResolve = null, refreshBusy = false;
  function syncPinSubmit() { if (pinSubmit) pinSubmit.disabled = busy || !pinAck?.checked; }
  pinAck?.addEventListener('change', syncPinSubmit);
  const active = () => app.dataset.adminMode === 'true' && pane.classList.contains('active');
  const bytes = value => typeof value === 'number' && Number.isFinite(value) ? `${(value / 1e9).toFixed(2)} GB` : 'Unavailable';
  const boxNode = pane.querySelector('[data-backups-node="box"]');
  const boxName = boxNode.querySelector('[data-node-first]'), boxFolders = boxNode.querySelector('[data-node-second]');
  const homeserverDest = pane.querySelector('[data-backups-node="homeserver"] [data-node-second]');
  const driveNode = pane.querySelector('[data-backups-node="drive"]');
  const drivePresence = driveNode.querySelector('[data-node-second]');
  const driveState = pane.querySelector('[data-backups-drive-state]'), driveMark = pane.querySelector('[data-backups-drive-mark]');
  const usage = pane.querySelector('[data-backups-drive-usage]'), driveCopy = pane.querySelector('[data-backups-drive-copy]');
  const guide = pane.querySelector('[data-backups-guide]'), seen = guide.querySelector('[data-guide-seen]');
  const [seenStep, askedStep] = guide.children;
  let cardRead = false, cardResolved = false, drivePresent = null, seenCount = 0, askCount = 0;
  let driveTurn = 0, asksTurn = 0, pageAway = false;
  const viewActive = () => !pageAway && active();
  function add(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function line(slot, text, kind = 'line') {
    const rule = window.CrownExplainLint?.(kind, text);
    slot.textContent = rule ? '' : text;
    if (rule) console.warn(`explain: withheld backup ${kind} (${rule})`);
  }
  function syncChoiceState() {
    const mode = choices.childElementCount ? 'choose'
      : !cardResolved ? 'checking'
      : !cardRead ? 'unavailable'
      : drivePresent === true ? 'active'
      : drivePresent === false && !(liveCard?.candidates?.length) ? 'no-drive'
      : 'checking';
    const states = {
      'no-drive': 'No USB drive is plugged into this HomeSI. Plug one in and it will show up here.',
      checking: 'Looking for USB drives…',
      unavailable: "We can't check for USB drives right now. Close this and try again in a moment.",
      active: "This HomeSI already has a backup drive set up and working. You don't need to choose another one.",
      choose: "Pick the drive you want to use for backups. You'll confirm on the next screen before anything is erased.",
    };
    line(choicePrompt, states[mode]);
  }
  function recordTime(entry, outcomes) {
    if (entry === null) return null;
    if (typeof entry?.at !== 'string' || !/(?:Z|\+00:00)$/.test(entry.at) || !outcomes.includes(entry.outcome) ||
        typeof entry.signal !== 'string' || !/^[a-z0-9-]{1,40}$/.test(entry.signal) ||
        !Number.isInteger(entry.durationMs) || entry.durationMs < 0) throw Error();
    const date = new Date(entry.at);
    if (!Number.isFinite(date.getTime())) throw Error();
    return date.toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'});
  }
  function sizeText(value) {
    if (!Number.isFinite(value)) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
    let size = value, unit = 0;
    while (size >= 1000 && unit < units.length - 1) { size /= 1000; unit++; }
    return `${size.toLocaleString('en-US', {maximumFractionDigits: 1})} ${units[unit]}`;
  }
  function drawMark(slot, template, tone, word) {
    slot.hidden = true;
    slot.replaceChildren();
    if (!word) return;
    const instance = template.content.firstElementChild.cloneNode(true);
    instance.dataset.tone = tone;
    instance.lastElementChild.textContent = word;
    slot.appendChild(instance);
    slot.hidden = false;
  }
  function drawDriveNode() {
    const locked = liveCard?.candidates?.some(item => item.hasRoleLabel === true);
    drivePresence.textContent = drivePresent === true ? 'in this box' : locked ? 'Locked'
      : drivePresent === false ? (seenCount > 0 ? 'USB drive plugged in · waiting to pair' : 'no drive yet') : '';
    if (drivePresent === null) delete driveNode.dataset.nodeState;
    else driveNode.dataset.nodeState = drivePresent || seenCount > 0 ? 'present' : 'absent';
  }
  function drawStep(step, word) {
    step.querySelector('[data-guide-mark]').textContent = word;
    if (word) step.dataset.stepState = 'done';
    else delete step.dataset.stepState;
  }
  function drawGuide() {
    guide.hidden = !cardRead || drivePresent === true;
    drawStep(seenStep, !guide.hidden && seenCount > 0 ? 'Seen' : '');
    drawStep(askedStep, !guide.hidden && askCount > 0 ? 'Asked' : '');
  }
  function drawDriveSpace({sizeBytes, usedBytes, freeBytes}) {
    if (!Number.isFinite(usedBytes) || !Number.isFinite(sizeBytes) || sizeBytes <= 0 || usedBytes < 0 || usedBytes > sizeBytes) {
      line(add(drive, 'p', ''), 'This drive did not report its space.');
      return;
    }
    const bar = usage.content.cloneNode(true);
    bar.querySelector('[data-drive-used]').textContent = sizeText(usedBytes);
    bar.querySelector('[data-drive-size]').textContent = `of ${sizeText(sizeBytes)}`;
    const free = sizeText(freeBytes);
    bar.querySelector('[data-drive-free]').textContent = free ? `${free} free` : '';
    bar.querySelector('meter').value = Math.round(usedBytes / sizeBytes * 100);
    drive.appendChild(bar);
  }
  function drawDriveCopy(lastCopy) {
    const outcomes = {ok: 'done', failed: 'did not finish', refused: 'refused'};
    let at;
    try { at = recordTime(lastCopy, Object.keys(outcomes)); }
    catch (_) { return; }
    const fact = driveCopy.content.cloneNode(true);
    const value = fact.querySelector('dd');
    if (at === null) line(value, "No copy from your HomeServer on this box's record.", 'empty');
    else value.textContent = `${at} · ${outcomes[lastCopy.outcome]}`;
    drive.appendChild(fact);
  }
  function displayDrive(card) {
    cardResolved = true;
    cardRead = card !== null;
    drivePresent = typeof card?.present === 'boolean' ? card.present : null;
    syncChoiceState();
    boxName.textContent = typeof card?.box?.hostname === 'string' ? card.box.hostname : '';
    drive.replaceChildren(); seen.replaceChildren(); seenCount = 0;
    if (!cardRead) {
      line(drive, 'The backup drive is unavailable. Try again.', 'refusal');
      drawMark(driveState);
    } else {
      const candidates = Array.isArray(card.candidates) ? card.candidates : [];
      const items = drivePresent === true ? [card] : candidates;
      seenCount = candidates.length;
      const ask = Array.isArray(liveAsks) && liveAsks.length > 0;
      for (const item of items) {
        const locked = drivePresent !== true && item.hasRoleLabel === true;
        const healthy = drivePresent === true && liveVerify?.legit === true;
        const word = busy && locked && selectedDrive?.device === item.device ? 'Unlocking…'
          : locked ? 'Locked' : drivePresent !== true ? (item.blank === true ? 'Blank' : 'Has files')
          : !liveVerify ? 'Checking…' : healthy ? (card.lastCopy != null ? (card.health === 'passed' ? 'Active / Healthy' : card.health === 'failed' ? 'Active / Failing' : 'Active / Health unknown')
            : ask ? 'Asking to pair' : liveAsks === null ? 'Checking…' : 'Ready for HomeServer') : 'Not verified';
        const chip = chipletTemplate.content.firstElementChild.cloneNode(true);
        chip.querySelector('[data-drive-title]').textContent = item.model || 'USB drive';
        chip.querySelector('[data-drive-subtitle]').textContent = [sizeText(item.sizeBytes), item.transport?.toUpperCase()].filter(Boolean).join(' · ');
        drawMark(chip.querySelector('[data-drive-status]'), driveMark, healthy ? 'good' : 'idle', word);
        if (card.lastCopy != null && drivePresent === true) {
          try { chip.querySelector('[data-drive-meta]').textContent = `Last copy: ${recordTime(card.lastCopy, ['ok', 'failed', 'refused'])}`; } catch (_) {}
        }
        chip.querySelector('button').addEventListener('click', () => {
          if (!viewActive() || busy) return;
          selectedDrive = item; unlockDevice = item.device || liveVerify?.device || null;
          modalStatus.textContent = ''; passphraseBox.hidden = true; passphraseInput.value = '';
          driveModal.showModal(); drawModal(); startDrivePoll();
        });
        drive.appendChild(chip);
      }
      if (!items.length) line(drive, 'No USB drive detected.', 'empty');
      drawMark(driveState, driveMark, 'idle', items.length ? '' : 'None yet');
    }
    drawDriveNode(); drawGuide(); drawModal();
  }
  function drawModal() {
    if (!driveModal.open) return;
    const known = liveCard !== null && liveVerify !== null;
    const ask = liveAsks === null ? null : liveAsks.length > 0;
    const plugged = known ? (liveCard.present === true || !!liveVerify.device || (liveCard.candidates || []).length > 0) : null;
    const sameDrive = !selectedDrive?.device || selectedDrive.device === liveVerify?.device;
    const unlocked = liveVerify === null ? null : sameDrive && liveVerify.legit === true;
    const asked = liveCard?.lastCopy != null ? true : ask;
    const ready = known ? sameDrive && liveCard.present === true && liveVerify.legit === true : null;
    const synced = sameDrive && liveCard?.present === true && liveVerify?.legit === true && liveCard?.lastCopy?.outcome === 'ok';
    driveModal.querySelector('[data-drive-steps]').hidden = synced;
    const item = sameDrive && liveCard?.present === true ? liveCard : selectedDrive;
    const transport = typeof item?.transport === 'string' && item.transport ? item.transport.toUpperCase() : 'USB';
    const selectedPresent = known && (selectedDrive?.device
      ? (sameDrive && (liveCard.present === true || !!liveVerify.device)) ||
        (liveCard.candidates || []).some(candidate => candidate.device === selectedDrive.device)
      : plugged);
    driveModal.querySelector('[data-drive-location]').textContent = !known ? 'Checking connection…'
      : selectedPresent ? `Plugged into this HomeSI · ${transport}` : 'Drive not connected';
    const lastCopy = sameDrive && liveCard?.present === true ? liveCard.lastCopy : null;
    const outcomes = {ok: 'Completed', failed: 'Did not finish', refused: 'Refused'};
    let lastSync = 'No sync yet';
    if (lastCopy != null) {
      try { lastSync = `${recordTime(lastCopy, Object.keys(outcomes))} · ${outcomes[lastCopy.outcome]}`; }
      catch (_) { lastSync = 'Not reported'; }
    }
    driveModal.querySelector('[data-drive-meta]').textContent = `Last synced: ${lastSync}`;
    const healthCard = liveCard?.present === true && (sameDrive || selectedDrive === liveCard ||
      (selectedDrive?.device && selectedDrive.device === liveCard.device)) ? liveCard : null;
    const rawHealth = healthCard?.health;
    const healthStatus = typeof rawHealth === 'string' ? rawHealth : rawHealth?.status;
    const health = healthStatus === 'passed' ? 'Passed' : healthStatus === 'failed' ? 'Failed' : 'Not tested yet';
    const checked = typeof healthCard?.healthCheckedAt === 'string' ? new Date(healthCard.healthCheckedAt) : null;
    const when = health !== 'Not tested yet' && checked && Number.isFinite(checked.getTime()) ? ` · Checked ${checked.toLocaleString()}` : '';
    drawMark(driveModal.querySelector('[data-drive-health]'), driveMark,
      healthStatus === 'passed' ? 'good' : healthStatus === 'failed' ? 'stopped' : 'idle', `${health}${when}`);
    const meter = driveModal.querySelector('[data-drive-meter]');
    const size = sameDrive && liveCard?.present === true ? liveCard.sizeBytes : null;
    const used = sameDrive && liveCard?.present === true ? liveCard.usedBytes : null;
    const freeBytes = sameDrive && liveCard?.present === true ? liveCard.freeBytes : null;
    const free = Number.isFinite(freeBytes) && freeBytes >= 0 ? sizeText(freeBytes) : '';
    if (Number.isFinite(size) && size > 0 && Number.isFinite(used) && used >= 0 && used <= size) {
      driveModal.querySelector('[data-drive-space]').textContent = `${sizeText(used)} used${free ? ` · ${free} free` : ''} of ${sizeText(size)}`;
      meter.max = size; meter.value = used; meter.hidden = false;
    } else {
      driveModal.querySelector('[data-drive-space]').textContent = 'Not reported'; meter.hidden = true;
    }
    for (const [id, value] of Object.entries({plugged, unlocked, asked, active: ready})) {
      driveModal.querySelector(`[data-step-id="${id}"]`).dataset.stepState = value === true ? 'done' : 'pending';
    }
    driveModal.querySelector('[data-drive-unlock-row]').hidden = !selectedDrive?.hasRoleLabel || ready === true;
    unlockAction.disabled = busy || !known;
    unlockAction.textContent = 'Unlock drive';
    driveModal.querySelector('[data-drive-eject-row]').hidden = ready !== true; ejectAction.disabled = busy;
    driveModal.querySelector('[data-drive-pair-row]').hidden = ask !== true; pairAction.disabled = busy;
  }
  function startDrivePoll() {
    clearInterval(pollTimer);
    const poll = async () => {
      if (pollBusy || busy || !driveModal.open) return;
      pollBusy = true;
      try { await Promise.all([refreshDrive(), refreshAsks()]); } finally { pollBusy = false; }
    };
    void poll(); pollTimer = setInterval(poll, 2500);
  }
  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }
  function finishDriveChoice(device = null) {
    const resolve = pickerResolve;
    pickerResolve = null;
    choices.replaceChildren();
    syncChoiceState();
    closeDialog(choice);
    if (resolve) resolve(device);
  }
  function pickBackupDrive(candidates) {
    if (!Array.isArray(candidates) || !candidates.length || pickerResolve || choice.open) return Promise.resolve(null);
    choices.replaceChildren();
    for (const item of candidates) {
      if (typeof item?.device !== 'string' || !item.device) continue;
      const button = choiceButtonTemplate.content.firstElementChild.cloneNode(true);
      button.textContent = `${item.model || 'USB drive'} · ${item.device} · ${bytes(item.sizeBytes)} · ${item.blank === true ? 'Blank — ready to format' : 'Has files — will erase when paired'}`;
      button.addEventListener('click', () => finishDriveChoice(item.device));
      choices.appendChild(button);
    }
    syncChoiceState();
    if (!choices.childElementCount) return Promise.resolve(null);
    return new Promise(resolve => {
      pickerResolve = resolve;
      choice.showModal();
    });
  }
  window.noesisPickBackupDrive = pickBackupDrive;
  function setLoading(button, loading) {
    if (!button) return;
    button.disabled = loading;
    button.classList.toggle('ui-button--loading', loading);
    if (loading) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }
  function scrubPayload(value) {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (value[key] && typeof value[key] === 'object') scrubPayload(value[key]);
      else value[key] = '';
    }
  }
  function attendanceLapsed(response, receipt) {
    return window.noesisIsAttendanceLapsed?.(response.status, receipt) === true;
  }
  async function attendedPost(path, payload) {
    let body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    try {
      const response = await window.noesisFetchAttended(path, () => ({
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1',
          ...window.noesisAttendanceHeaders() },
        body,
      }));
      const receipt = await response.json().catch(() => null);
      return {response, receipt, lapsed: attendanceLapsed(response, receipt)};
    } finally {
      body = '';
      if (typeof payload !== 'string') scrubPayload(payload);
    }
  }
  function wireDismiss(dialog, close) {
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-modal-dismiss], [data-backups-cancel]')) close();
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  }
  function clearDialogs() {
    generation++;
    pinInput.value = '';
    pinFeedback.textContent = '';
    if (pinAck) pinAck.checked = false;
    syncPinSubmit();
    closeDialog(pinDialog);
    finishDriveChoice(null);
    activeId = null; selectedDevice = null; unlockDevice = null;
  }
  function displayAsks(state) {
    asks.replaceChildren();
    askCount = 0;
    if (state === null) {
      liveAsks = null;
      line(add(asks, 'p', ''), 'Requests are unavailable. Try again.', 'refusal');
      drawGuide();
      if (liveCard) displayDrive(liveCard);
      return;
    }
    const notifications = state.notifications;
    if (!notifications || notifications.pair_observed !== true || !Array.isArray(notifications.rows) || !Array.isArray(notifications.hidden_rows)) {
      liveAsks = null;
      line(add(asks, 'p', ''), 'Requests are unavailable. Try again.', 'refusal');
      drawGuide(); if (liveCard) displayDrive(liveCard); return;
    }
    const rows = [...(notifications?.rows || []), ...(notifications?.hidden_rows || [])];
    liveAsks = rows.filter(row => row.act_verb === 'pair-yes' && row.has_act === true);
    liveAsks.forEach(({id, title, body}) => {
      const item = document.createElement('div');
      const heading = add(item, 'p', title || '');
      if (!title) line(heading, 'Your HomeServer asks to use a backup drive on this box.');
      if (body) add(item, 'p', body);
      const button = askYesTemplate.content.firstElementChild.cloneNode(true);
      button.addEventListener('click', () => { if (!busy && active()) { clearDialogs(); activeId = id; pairYes(false); } });
      item.appendChild(button);
      asks.appendChild(item);
      askCount++;
    });
    drawGuide();
    if (liveCard) displayDrive(liveCard);
  }
  async function read(path) {
    try {
      const response = await fetch(path, {cache: 'no-store'});
      return response.ok ? await response.json() : null;
    } catch (_) { return null; }
  }
  async function refreshAsks() {
    if (!viewActive()) return;
    const turn = ++asksTurn, pairing = generation;
    const state = await read('/state?backups=1');
    if (viewActive() && turn === asksTurn && pairing === generation) displayAsks(state);
  }
  async function refreshDrive() {
    const turn = ++driveTurn, pairing = generation;
    const [card, verify] = await Promise.all([read('/api/backups/drive-card'), read('/api/backups/drive-verify')]);
    const result = {card: card?.ok === true ? card : null, verify: verify?.ok === true ? verify : null};
    if (viewActive() && turn === driveTurn && pairing === generation) {
      liveCard = result.card; liveVerify = result.verify;
      const candidate = result.card?.candidates?.find(item => item.device === (unlockDevice || result.verify?.device));
      if (candidate && selectedDrive) selectedDrive = candidate;
      displayDrive(liveCard);
    }
    return result;
  }
  async function refresh() {
    if (!viewActive() || refreshBusy) return;
    refreshBusy = true;
    setLoading(refreshButton, true);
    try {
      drawDriveNode();
      void boxSync.refresh();
      document.dispatchEvent(new Event('noesis:refresh'));
      await Promise.all([refreshDrive(), refreshAsks()]);
    } finally {
      refreshBusy = false;
      setLoading(refreshButton, false);
    }
  }
  function leaveDrive() {
    driveTurn++; asksTurn++;
    cardRead = false; cardResolved = false; drivePresent = null; seenCount = askCount = 0;
    liveCard = liveVerify = liveAsks = selectedDrive = null;
    syncChoiceState();
    if (driveModal.open) driveModal.close();
    clearInterval(pollTimer); pollTimer = null; passphraseInput.value = '';
    boxName.textContent = boxFolders.textContent = drivePresence.textContent = '';
    homeserverDest.textContent = '';
    delete driveNode.dataset.nodeState;
    drive.replaceChildren();
    drawMark(driveState);
    seen.replaceChildren();
    drawGuide();
    asks.replaceChildren();
    feedback.textContent = '';
  }
  const messages = {
    'backup-drive-passphrase-wrong': 'That password did not unlock this drive.',
    'backup-drive-absent': 'The backup drive is no longer available. Refresh and try again.',
    'backup-drive-choice-required': 'Choose one of the available USB drives and try again.',
    'backup-pair-drive-choice-required': 'Choose one of the available USB drives and try again.',
    'noesis-admin-attendance-required': 'Your Admin Mode session could not be renewed. Try again.',
    'backup-pair-drive-absent': 'Plug a USB drive into this box, then try again.',
    'backup-pair-ask-not-standing': 'Your HomeServer is no longer asking this box.',
    'backup-pair-already-accepted': 'This box is already paired with your HomeServer.',
    'nas-backup-too-small': 'This drive is too small for your backup.',
    'nas-prefire-unavailable': 'The drive check is unavailable. Try again.',
    'mirror-home-unproven': 'This box cannot confirm your HomeServer.',
    'notification-absent': 'That request is no longer available.',
    'caduceus-administrative-pin-required': 'Your Admin Mode session could not be renewed. Try again.',
    'caduceus-administrative-pin-invalid': 'Your Admin Mode session could not be renewed. Try again.',
  };
  async function unlockDrive(body, withPassphrase) {
    if (!unlockDevice || !viewActive() || busy) {
      modalStatus.textContent = 'Select a backup drive and try again.'; return;
    }
    const turn = generation, device = unlockDevice;
    busy = true; if (liveCard) displayDrive(liveCard);
    let receipt = null, succeeded = false, lapsed = false;
    try {
      const result = await attendedPost('/backups/drive/unlock', body);
      receipt = result.receipt;
      lapsed = result.lapsed;
      succeeded = result.response.ok && receipt?.ok === true && receipt.converged !== false;
    } catch (_) { /* read the real state before reporting */ }
    finally { body = ''; }
    const observed = await refreshDrive();
    if (turn === generation && viewActive() && driveModal.open) {
      const stands = observed.card?.present === true && observed.verify?.legit === true &&
        observed.verify.device === device;
      if (stands) { passphraseBox.hidden = true; modalStatus.textContent = 'Backup drive ready.'; }
      else if (!withPassphrase && receipt?.firstMissingSignal === 'backup-drive-passphrase-required') {
        passphraseBox.hidden = false; passphraseInput.value = ''; passphraseInput.focus();
        modalStatus.textContent = 'Enter the backup drive password.';
      } else {
        modalStatus.textContent = lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : succeeded || !observed.card || !observed.verify ? 'The drive state could not be confirmed. Check again.'
            : messages[receipt?.firstMissingSignal] || 'The backup drive could not be unlocked. Try again.';
      }
    }
    busy = false; if (liveCard) displayDrive(liveCard);
  }
  async function ejectDrive() {
    if (!viewActive() || busy) return;
    const turn = generation;
    busy = true; drawModal(); modalStatus.textContent = 'Ejecting…';
    let succeeded = false, lapsed = false;
    try {
      const result = await attendedPost('/backups/drive/eject', {});
      succeeded = result.response.ok && result.receipt?.ok === true && result.receipt.converged !== false;
      lapsed = result.lapsed;
    } catch (_) { /* read the real state before reporting */ }
    const observed = await refreshDrive();
    if (turn === generation && viewActive() && driveModal.open) {
      const stands = observed.card?.present === false && observed.verify?.checks?.unlocked === false &&
        observed.verify?.checks?.mountedRw === false;
      modalStatus.textContent = stands ? 'Drive safely ejected.' : lapsed
        ? 'Your Admin Mode session could not be renewed. Try again.'
        : succeeded || !observed.card || !observed.verify
          ? 'The drive state could not be confirmed. Check again.' : 'The drive could not be ejected. Try again.';
    }
    busy = false; if (liveCard) displayDrive(liveCard);
  }
  function pairFeedback(text) {
    feedback.textContent = text;
    if (driveModal.open) modalStatus.textContent = text;
  }
  async function pairYes(flash) {
    if (!activeId || !viewActive() || busy) { pairFeedback('Choose an available backup-drive request and try again.'); return; }
    const turn = generation, id = activeId;
    const body = {}; if (selectedDevice) body.device = selectedDevice; if (flash) body.flash = true;
    busy = true;
    let lapsed = false;
    try {
      const result = await attendedPost(`/notifications/${encodeURIComponent(id)}/pair-yes`, body);
      const {response, receipt} = result;
      lapsed = result.lapsed;
      if (turn !== generation || !viewActive()) return;
      const signal = receipt && ['firstMissingSignal', 'first_missing_signal', 'signal', 'error'].map(key => receipt[key]).find(v => typeof v === 'string' && v && v !== 'none');
      if (response.ok && receipt?.ok === true && receipt.converged !== false) {
        clearDialogs(); pairFeedback('Your backup drive is paired.'); await refresh();
      } else if (!flash && signal === 'backup-pair-drive-choice-required' && Array.isArray(receipt?.candidates) && receipt.candidates.length) {
        choices.replaceChildren();
        receipt.candidates.forEach(item => {
          if (typeof item?.device !== 'string' || !item.device) return;
          const button = choiceButtonTemplate.content.firstElementChild.cloneNode(true);
          button.textContent = `${item.model || 'USB drive'} · ${item.device} · ${bytes(item.sizeBytes)} · ${item.blank === true ? 'Blank — ready to format' : 'Has files — will erase when paired'}`;
          button.addEventListener('click', () => { selectedDevice = item.device; finishDriveChoice(); pairYes(false); });
          choices.appendChild(button);
        });
        syncChoiceState();
        if (choices.childElementCount) choice.showModal();
        else pairFeedback('The backup drive is unavailable. Try again.');
      } else if (!flash && (signal === 'nas-drive-not-blank' || signal === 'backup-pair-drive-needs-format')) {
        const item = (Array.isArray(liveCard?.candidates) ? liveCard.candidates : []).find(candidate => candidate.device === selectedDevice);
        if (pinDrive) pinDrive.textContent = item ? `Drive: ${item.model || 'USB drive'} · ${item.device} · ${sizeText(item.sizeBytes)}`
          : selectedDevice ? `Drive: ${selectedDevice}` : 'Drive: Selected USB drive';
        if (pinState) pinState.textContent = signal === 'nas-drive-not-blank' || item?.blank === false
          ? 'State: Has existing files — ALL files will be erased'
          : item?.blank === true ? 'State: Blank drive — will be initialized and formatted'
            : 'State: Will be erased and formatted for backup';
        if (pinAck) pinAck.checked = false;
        syncPinSubmit();
        pinInput.value = ''; pinFeedback.textContent = ''; pinDialog.showModal(); pinInput.focus();
      } else {
        const observed = await refreshDrive();
        if (turn === generation && viewActive()) pairFeedback(lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : observed.card?.lastCopy != null && observed.verify?.legit === true
            ? 'This drive has a copy record; pairing could not be confirmed.' : 'Pairing could not be confirmed. Check again.');
      }
    } catch (_) {
      const observed = await refreshDrive();
      if (turn === generation && viewActive()) pairFeedback(observed.card?.lastCopy != null && observed.verify?.legit === true
        ? 'This drive has a copy record; pairing could not be confirmed.' : 'Pairing could not be confirmed. Check again.');
    }
    finally { busy = false; syncPinSubmit(); }
  }
  pinForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!pinDialog.open || !viewActive() || !activeId || busy) { pinInput.value = ''; return; }
    if (!pinAck?.checked) {
      pinInput.value = '';
      pinFeedback.textContent = 'Check the box to confirm you understand all data will be permanently erased.';
      return;
    }
    const turn = generation;
    let pin = pinInput.value;
    pinInput.value = ''; busy = true; syncPinSubmit();
    try {
      const result = await attendedPost('/exousia/verify', {pin});
      const {response, receipt: answer} = result;
      if (turn !== generation || !viewActive() || !pinDialog.open) return;
      if (!response.ok) { pinFeedback.textContent = result.lapsed
        ? 'Your Admin Mode session could not be renewed. Try again.' : 'PIN verification is unavailable. Try again.'; return; }
      if (answer?.verified !== true) { pinFeedback.textContent = 'That is not your PIN.'; return; }
      closeDialog(pinDialog); busy = false;
      await pairYes(true);
    } catch (_) { if (turn === generation) pinFeedback.textContent = 'PIN verification is unavailable. Try again.'; }
    finally { pin = ''; pinInput.value = ''; busy = false; if (pinAck) pinAck.checked = false; syncPinSubmit(); }
  });

  function wireBoxSync() {
    const select = name => pane.querySelector(`[data-box-sync-${name}]`);
    const selection = select('selection'), choose = select('choose'), copy = select('copy');
    const linkAction = select('link-action'), link = linkAction.querySelector('button');
    const state = select('state'), mark = select('mark');
    const feedback = select('feedback'), copyResult = select('result'), readout = select('readout');
    const record = select('record'), facts = select('facts'), recordFeedback = select('record-feedback');
    const lastCopied = select('last-copied'), notCopied = select('not-copied');
    const failedAt = select('failed-at'), failedReason = select('failed-reason');
    const dialog = document.querySelector('[data-box-sync-dialog]');
    const inside = name => dialog.querySelector(`[data-box-sync-${name}]`);
    const editor = inside('editor'), house = inside('house'), typed = inside('typed');
    const houseTemplate = inside('house-template'), typedTemplate = inside('typed-template');
    const addForm = inside('add-form'), pathInput = inside('path'), addPath = addForm.querySelector('button');
    const typedResult = inside('typed-result'), typedGlyph = inside('typed-glyph');
    const typedPath = inside('typed-path'), typedMessage = inside('typed-message');
    const form = inside('form'), save = inside('save');
    const title = dialog.querySelector('#box-sync-dialog-title');
    title.tabIndex = -1;
    const houseFeedback = inside('house-feedback'), saveFeedback = inside('save-feedback');
    const linkDialog = document.querySelector('[data-box-sync-link-dialog]');
    const linkPart = name => linkDialog.querySelector(`[data-box-sync-link-${name}]`);
    const linkForm = linkPart('form'), linkPin = linkPart('pin'), linkFeedback = linkPart('feedback');
    const linkSubmit = linkPart('submit');
    const selectionPath = '/api/backups/box-sync/folders';
    const listPath = '/api/backups/local-folders';
    const empty = 'No folders chosen yet.';
    const readFailed = 'Your folder choices could not be read right now. Refresh and try again.';
    const saveFailed = 'Your folder choices could not be confirmed. Refresh and try again.';
    const copyUnconfirmed = 'The copy could not be confirmed. Check HomeServer before trying again.';
    const renew = messages['caduceus-administrative-pin-required'];
    const houseFailed = 'The folder list could not be read right now. Refresh and try again.';
    const checkFailed = 'That folder could not be checked right now. Try again.';
    const linkFailed = 'This box could not link to your HomeServer. Try again.';
    const pinRequired = 'Enter your HomeServer PIN.';
    const linkFailures = new Map([
      ['box-sync-link-pin-wrong', 'That HomeServer PIN did not match. Try again.'],
      ['box-sync-link-pin-required', pinRequired],
      ['box-sync-home-unproven', messages['mirror-home-unproven']],
    ]);
    const needsLink = new Set(['box-sync-credential-unavailable', 'box-sync-peer-unknown']);
    const linkFirst = 'Use Link to HomeServer to connect this box first.';
    const copyFailures = new Map([
      ['box-sync-home-unproven', messages['mirror-home-unproven']],
      ['box-sync-credential-unavailable', 'This box could not connect securely to your HomeServer.'],
      ['box-sync-peer-unknown', 'Your HomeServer did not recognize this box.'],
      ['box-sync-rsync-failed', 'The copy did not finish. Try again.'],
    ]);
    const pathFailures = new Map([
      ['agathodaimon-backup-local-folders-path-unavailable', 'No folder was found at that path.'],
      ['agathodaimon-backup-local-folders-symlink', 'That folder is a link, so it cannot be copied.'],
      ['agathodaimon-backup-local-folders-cross-device', 'That folder is on another disk, so it cannot be copied.'],
      ['agathodaimon-backup-local-folders-root-absent', 'This box has no owner folder to copy from.'],
    ]);
    const relativePath = value => typeof value === 'string' && value.length > 0 && !value.startsWith('/');
    const fullPath = value => typeof value === 'string' && value.startsWith('/');
    function projectDestination(result) {
      const dest = result.value?.destination;
      homeserverDest.textContent = result.ok && fullPath(dest) ? 'Saved on your HomeServer' : '';
    }
    let saved = null, draft = null, copyRecord = null;
    let linked;
    let selectionTurn = 0, recordTurn = 0, viewTurn = 0, linkTurn = 0, showing = false;
    let saving = false, copying = false, linking = false;
    const inView = () => showing && viewActive();

    function controls() {
      const unlinked = linked === false;
      choose.disabled = saved === null || copying || saving || linking;
      copy.hidden = unlinked;
      copy.disabled = unlinked || !saved?.size || copying || saving || linking;
      linkAction.hidden = !unlinked;
      link.disabled = copying || saving || linking;
      linkPin.readOnly = linkSubmit.disabled = linking;
      save.disabled = !draft || saving || draft.checking ||
        (saved !== null && saved.size === draft.folders.size && [...saved.keys()].every(path => draft.folders.has(path)));
      editor.inert = saving;
      pathInput.disabled = !draft?.prefix;
      pathInput.readOnly = draft?.checking === true;
      addPath.disabled = pathInput.disabled || pathInput.readOnly || saving;
    }
    async function post(path, payload) {
      const result = await attendedPost(path, payload);
      const {response, receipt: value} = result;
      const signal = value?.firstMissingSignal ?? value?.signal;
      return {value, signal, forbidden: result.lapsed,
        ok: response.ok && value?.ok === true && value.converged !== false};
    }
    function selected(result) {
      const {folders, fullPaths} = result.value || {};
      return result.ok && Array.isArray(folders) && Array.isArray(fullPaths) && folders.length === fullPaths.length &&
        folders.every(relativePath) && fullPaths.every(fullPath)
        ? new Map(folders.map((path, i) => [path, fullPaths[i]])) : null;
    }
    function chip(parent, path) {
      add(parent, 'code', path).className = 'noesis-path';
    }
    function drawState() {
      if (!inView()) { drawMark(state); return; }
      if (linked === false) { drawMark(state, mark, 'stopped', 'Not linked to HomeServer'); return; }

      if (!copying && saved !== null && !saved.size) { drawMark(state, mark, 'idle', 'Not copied'); return; }
      if (!copying && (saved === null || copyRecord === null)) { drawMark(state); return; }
      const [tone, word] = copying ? ['moving', 'Copying']
        : !saved.size ? ['idle', 'Not copied']
        : copyRecord.stopped ? ['stopped', 'Not copied']
        : copyRecord.copied ? ['good', 'Ready'] : ['idle', 'Not copied'];
      drawMark(state, mark, tone, word);
    }
    function projectSaved(folders, message, kind) {
      saved = folders;
      selection.replaceChildren();
      if (saved?.size) {
        for (const path of saved.values()) chip(selection, path);
      } else if (saved) line(selection, empty, 'empty');
      else if (message) line(selection, message, kind);
      controls();
      drawState();
      document.dispatchEvent(new CustomEvent('noesis:backups-folders', {detail: {count: saved?.size ?? null}}));
    }
    async function refreshSelection() {
      const turn = ++selectionTurn, linkRead = linkTurn;
      projectSaved(null, 'Loading…');
      try {
        const result = await post(selectionPath, {action: 'get'});
        if (!inView() || selectionTurn !== turn) return;
        projectDestination(result);
        // Older folders replies omit linked. An outstanding read is not newer
        // than a link success or a copy that discovers an unlinked box.
        if (linkTurn === linkRead && result.ok && typeof result.value?.linked === 'boolean') {
          linked = result.value.linked;
        }
        projectSaved(selected(result), result.forbidden ? renew : readFailed, 'refusal');
      } catch (_) {
        if (inView() && selectionTurn === turn) {
          homeserverDest.textContent = '';
          line(selection, readFailed, 'refusal');
        }
      }
    }

    function clearRecord() {
      copyRecord = null;
      record.hidden = facts.hidden = notCopied.hidden = true;
      lastCopied.textContent = failedAt.textContent = failedReason.textContent = recordFeedback.textContent = '';
      drawState();
    }
    async function refreshRecord() {
      const turn = ++recordTurn;
      if (inView()) clearRecord();
      try {
        const response = await fetch('/api/backups/box-sync/last-copy', {cache: 'no-store'});
        if (!response.ok) throw Error();
        const answer = await response.json();
        if (!inView() || recordTurn !== turn) return;
        if (answer?.ok !== true || answer.firstMissingSignal !== 'none') throw Error();
        const copiedAt = recordTime(answer.lastCopy, ['ok']);
        const triedAt = recordTime(answer.lastTry, ['ok', 'failed', 'refused']);
        const stoppedAt = answer.lastTry?.outcome === 'ok' ? null : triedAt;
        // Keep only what the state mark needs between reads, not the record body.
        copyRecord = {copied: copiedAt !== null, stopped: stoppedAt !== null};
        if (copiedAt === null) line(lastCopied, "No copy on this box's record.", 'empty');
        else lastCopied.textContent = copiedAt;
        if (stoppedAt !== null) {
          failedAt.textContent = stoppedAt;
          line(failedReason, copyFailures.get(answer.lastTry.signal) || 'The copy did not go through.', 'refusal');
          notCopied.hidden = false;
        }
        facts.hidden = record.hidden = false;
        drawState();
      } catch (_) {
        if (inView() && recordTurn === turn) {
          line(recordFeedback, "This box's record of copies could not be read right now. Refresh and try again.", 'refusal');
          record.hidden = false;
        }
      }
    }
    function showCopy(message, kind, numbers = '') {
      line(copyResult, message, kind);
      readout.textContent = numbers;
      feedback.hidden = false;
    }
    function clearCopy() {
      copyResult.textContent = readout.textContent = '';
      feedback.hidden = true;
    }
    function refresh() {
      showing = true;
      clearCopy();
      if (copying) showCopy('Copying to HomeServer…');
      void refreshSelection();
      void refreshRecord();
    }

    function drawTyped(editing) {
      typed.replaceChildren();
      for (const [path, full] of editing.folders) {
        if (editing.house.has(path)) continue;
        const row = typedTemplate.content.firstElementChild.cloneNode(true);
        row.querySelector('code').textContent = full;
        const remove = row.querySelector('button');
        remove.setAttribute('aria-label', `Remove ${full}`);
        remove.addEventListener('click', () => {
          if (draft !== editing || !inView() || saving) return;
          editing.folders.delete(path);
          row.remove();
          pathInput.focus();
          controls();
        });
        typed.appendChild(row);
      }
    }
    async function readHouse(editing) {
      line(houseFeedback, 'Loading…');
      try {
        const {ok, value} = await post(listPath, {house: true});
        if (draft !== editing || !inView()) return;
        if (!ok || value.path !== '' || !fullPath(value.root) || value.fullPath !== value.root ||
            !Array.isArray(value.folders) || !value.folders.every(folder => relativePath(folder?.path) && fullPath(folder.fullPath))) throw Error();
        editing.house = new Map();
        for (const {path, fullPath: full} of value.folders) {
          const row = houseTemplate.content.firstElementChild.cloneNode(true);
          const check = row.querySelector('input');
          check.value = full;
          check.title = full;
          check.checked = editing.folders.has(path);
          const label = row.querySelector('label');
          label.title = full;
          const friendly = /^\/home\/[^/]+\/(Documents|Pictures|Music|Videos|Desktop)$/.exec(full)?.[1];
          label.append(friendly || full);
          check.addEventListener('change', () => {
            if (draft !== editing || !inView() || saving) return;
            if (check.checked) editing.folders.set(path, full);
            else editing.folders.delete(path);
            controls();
          });
          editing.house.set(path, check);
          house.appendChild(row);
        }
        houseFeedback.textContent = '';
        if (!value.folders.length) line(houseFeedback, "We didn't find the usual folders, like Documents or Photos, on this HomeSI. Add any folder by typing its full path below.", 'empty');
        editing.prefix = `${value.root}/`;
        pathInput.value = editing.prefix;
        drawTyped(editing);
        controls();
      } catch (_) {
        if (draft === editing && inView()) line(houseFeedback, houseFailed, 'refusal');
      }
    }
    function clearTypedResult() {
      typedResult.hidden = true;
      typedPath.hidden = true;
      delete typedResult.dataset.tone;
      typedGlyph.textContent = typedPath.textContent = typedMessage.textContent = '';
    }
    function showTypedResult(ok, path, message) {
      typedResult.dataset.tone = ok ? 'good' : 'stopped';
      typedGlyph.textContent = ok ? '✓' : '!';
      typedPath.textContent = path;
      typedPath.hidden = path === '';
      line(typedMessage, message, ok ? 'line' : 'refusal');
      typedResult.hidden = false;
    }
    addForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!inView() || !draft || addPath.disabled) return;
      const editing = draft, input = pathInput.value;
      editing.checking = true;
      clearTypedResult();
      controls();
      try {
        const {ok, value, signal, forbidden} = await post(listPath, {path: input});
        if (draft !== editing || !inView()) return;
        const full = fullPath(value?.fullPath) ? value.fullPath : null;
        // Echo the input on refusal, never use it as a confirmed folder's full path.
        if (ok && relativePath(value.path) && full !== null) {
          let message;
          if (editing.folders.has(value.path)) {
            message = 'That folder is already chosen.';
          } else {
            editing.folders.set(value.path, full);
            const check = editing.house.get(value.path);
            if (check) {
              check.checked = true;
              message = 'That folder is on the list above and is now ticked.';
            } else {
              drawTyped(editing);
              message = 'That folder is on this box and is now chosen.';
            }
          }
          pathInput.value = editing.prefix;
          showTypedResult(true, full, message);
        } else {
          let message = checkFailed;
          if (ok && value.path === '') message = 'Type the full path of a folder to add.';
          else if (!forbidden && signal === 'agathodaimon-backup-local-folders-path-invalid' && fullPath(value?.root)) {
            message = `That path cannot be copied. Type a full path inside ${value.root}, with no hidden folders in it.`;
          } else if (!forbidden) message = pathFailures.get(signal) || checkFailed;
          showTypedResult(false, full ?? input, message);
        }
      } catch (_) {
        if (draft === editing && inView()) showTypedResult(false, input, checkFailed);
      } finally {
        if (draft === editing) {
          editing.checking = false;
          controls();
        }
      }
    });
    function closeChooser() {
      draft = null;
      closeDialog(dialog);
      house.replaceChildren(); typed.replaceChildren();
      pathInput.value = houseFeedback.textContent = saveFeedback.textContent = '';
      clearTypedResult();
      controls();
    }
    choose.addEventListener('click', () => {
      if (!inView() || choose.disabled || draft || linkDialog.open) return;
      draft = {folders: new Map(saved), house: null, prefix: null, checking: false};
      controls();
      dialog.showModal();
      title.focus();
      void readHouse(draft);
    });
    wireDismiss(dialog, closeChooser);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!inView() || save.disabled) return;
      const editing = draft;
      let finished = false;
      saving = true;
      selectionTurn++;
      controls();
      line(saveFeedback, 'Saving…');
      try {
        const result = await post(selectionPath, {action: 'set', folders: [...editing.folders.values()]});
        if (draft !== editing || !inView()) return;
        projectDestination(result);
        const folders = selected(result);
        if (folders !== null) {
          selectionTurn++;
          projectSaved(folders); closeChooser(); finished = true;
        } else if (result.signal === 'box-sync-folders-path-invalid') {
          line(saveFeedback, 'One of these folders cannot be copied. Remove it and try again.', 'refusal');
        } else {
          selectionTurn++;
          projectSaved(null, result.ok ? readFailed : saveFailed, 'refusal');
          line(saveFeedback, result.forbidden ? renew : saveFailed, 'refusal');
        }
      } catch (_) {
        if (draft === editing && inView()) {
          homeserverDest.textContent = '';
          selectionTurn++;
          projectSaved(null, saveFailed, 'refusal'); line(saveFeedback, saveFailed, 'refusal');
        }
      } finally {
        saving = false; controls();
        if (inView() && finished) choose.focus();
        else if (inView() && draft !== editing) void refreshSelection();
      }
    });

    function clearLinkForm() {
      linkPin.value = '';
      linkFeedback.textContent = '';
    }
    function closeLink() {
      clearLinkForm();
      closeDialog(linkDialog);
    }
    link.addEventListener('click', () => {
      if (!inView() || linked !== false || link.disabled || draft || linkDialog.open) return;
      clearLinkForm();
      linkDialog.showModal();
      linkPin.focus();
    });
    wireDismiss(linkDialog, closeLink);
    linkDialog.addEventListener('close', () => { if (!linkDialog.open) clearLinkForm(); });
    linkForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!inView() || !linkDialog.open || linking) { linkPin.value = ''; return; }
      if (linkPin.value === '') {
        line(linkFeedback, pinRequired, 'refusal');
        linkPin.focus();
        return;
      }
      const turn = viewTurn;
      let accepted = false;
      linking = true; controls();
      line(linkFeedback, 'Linking…');
      try {
        const pending = post('/api/backups/box-sync/link', {flags: {inlet: {pin: linkPin.value}}});
        linkPin.value = '';
        const result = await pending;
        if (!inView() || turn !== viewTurn || !linkDialog.open) return;
        if (result.ok) {
          linked = true;
          accepted = true;
          linkTurn++;
          clearCopy();
          closeLink();
        } else {
          line(linkFeedback, linkFailures.get(result.signal) || (result.forbidden ? renew : linkFailed), 'refusal');
        }
      } catch (_) {
        if (inView() && turn === viewTurn && linkDialog.open) line(linkFeedback, linkFailed, 'refusal');
      } finally {
        linking = false; controls(); drawState();
        if (inView()) {
          if (turn !== viewTurn || (!accepted && !linkDialog.open)) void refreshSelection();
          else if (accepted) (copy.disabled ? choose : copy).focus();
          else if (linkDialog.open) linkPin.focus();
        }
      }
    });

    function copyNumbers({fileCount, totalBytes}) {
      const parts = [];
      if (Number.isFinite(fileCount)) parts.push(`${fileCount.toLocaleString('en-US')} ${fileCount === 1 ? 'file' : 'files'}`);
      const size = sizeText(totalBytes);
      if (size) parts.push(size);
      return parts.join(' · ');
    }
    copy.addEventListener('click', async () => {
      if (!inView() || copy.disabled || draft || linkDialog.open) return;
      const turn = viewTurn;
      copying = true; controls(); drawState();
      showCopy('Copying to HomeServer…');
      try {
        const result = await post('/api/backups/box-sync/push', {});
        if (turn !== viewTurn || !inView()) return;
        if (result.ok && result.value.outcome === 'ok') showCopy('Copied to HomeServer.', 'line', copyNumbers(result.value));
        else if (needsLink.has(result.signal)) {
          linked = false;
          linkTurn++;
          showCopy(linkFirst, 'refusal');
        } else if (result.signal === 'box-sync-no-folders') showCopy(empty, 'empty');
        else showCopy(result.forbidden ? renew : copyFailures.get(result.signal) || copyUnconfirmed, 'refusal');
      } catch (_) {
        if (turn === viewTurn && inView()) showCopy(copyUnconfirmed, 'refusal');
      } finally {
        copying = false; controls(); drawState();
        if (inView() && turn !== viewTurn) clearCopy();
        void refreshRecord();
      }
    });
    function leave() {
      homeserverDest.textContent = '';
      if (!showing) return;
      showing = false;
      linked = undefined;
      viewTurn++; selectionTurn++; recordTurn++;
      clearCopy(); clearRecord(); closeChooser(); closeLink();
      projectSaved(null);
    }
    return {refresh, leave};
  }

  const boxSync = wireBoxSync();
  document.addEventListener('noesis:backups-folders', event => {
    if (!viewActive()) return;
    const count = event.detail?.count;
    boxFolders.textContent = count === 0 ? 'No folders yet' : count === 1 ? `${count} folder`
      : Number.isInteger(count) && count > 1 ? `${count} folders` : '';
  });
  document.addEventListener('noesis:projected', refreshAsks);
  unlockAction.addEventListener('click', () => {
    if (!driveModal.open || !unlockDevice || busy) return;
    modalStatus.textContent = 'Unlocking…';
    void unlockDrive(JSON.stringify({device: unlockDevice}), false);
  });
  passphraseForm.addEventListener('submit', event => {
    event.preventDefault();
    let secret = passphraseInput.value; passphraseInput.value = '';
    if (!driveModal.open || !unlockDevice || busy || !secret) { secret = ''; return; }
    modalStatus.textContent = 'Unlocking…';
    const body = JSON.stringify({device: unlockDevice, passphrase: secret});
    secret = '';
    void unlockDrive(body, true);
  });
  ejectAction.addEventListener('click', () => { if (driveModal.open) void ejectDrive(); });
  pairAction.addEventListener('click', () => {
    if (!driveModal.open || !liveAsks?.length || busy) return;
    activeId = liveAsks[0].id; selectedDevice = selectedDrive?.device || null;
    void pairYes(false);
  });
  driveModal.addEventListener('close', () => {
    if (driveModal.open) return;
    clearInterval(pollTimer); pollTimer = null; passphraseInput.value = ''; passphraseBox.hidden = true;
    generation++;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && driveModal.open) { void refreshDrive(); void refreshAsks(); }
  });
  wireDismiss(driveModal, () => closeDialog(driveModal));
  wireDismiss(pinDialog, clearDialogs);
  pinDialog.addEventListener('close', () => { if (!pinDialog.open) { if (pinAck) pinAck.checked = false; syncPinSubmit(); } });
  wireDismiss(choice, clearDialogs);
  pane.querySelector('[data-backups-refresh]').addEventListener('click', refresh);
  document.addEventListener('noesis:admin-exit', () => { clearDialogs(); boxSync.leave(); leaveDrive(); });
  new MutationObserver(() => { if (active()) refresh(); else { clearDialogs(); boxSync.leave(); leaveDrive(); } }).observe(pane, {attributes: true, attributeFilter: ['class']});
  window.addEventListener('pagehide', () => { pageAway = true; clearDialogs(); boxSync.leave(); leaveDrive(); });
  window.addEventListener('pageshow', event => { pageAway = false; if (event.persisted && active()) refresh(); });
})();
