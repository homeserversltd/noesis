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
  const choiceButtonTemplate = choice.querySelector('template[data-backups-choice-button]');
  const pinDialog = document.querySelector('[data-backups-pin]');
  const pinForm = pinDialog.querySelector('[data-backups-pin-form]');
  const pinInput = pinForm.querySelector('input[name="pin"]');
  const pinFeedback = pinForm.querySelector('[data-backups-pin-feedback]');
  const unlockButtonTemplate = pane.querySelector('template[data-backups-unlock-button]');
  const unlockDialog = document.querySelector('[data-backups-unlock-dialog]');
  const unlockForm = unlockDialog.querySelector('[data-backups-unlock-form]');
  const unlockInput = unlockForm.querySelector('input[name="passphrase"]');
  const unlockFeedback = unlockForm.querySelector('[data-backups-unlock-feedback]');
  let unlockDevice = null;
  let activeId = null, selectedDevice = null, busy = false, generation = 0;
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
  let cardRead = false, drivePresent = null, seenCount = 0, askCount = 0;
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
    drivePresence.textContent = drivePresent === true ? 'in this box' : (drivePresent === false ? 'no drive yet' : '');
    if (drivePresent === null) delete driveNode.dataset.nodeState;
    else driveNode.dataset.nodeState = drivePresent ? 'present' : 'absent';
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
    cardRead = card !== null;
    drivePresent = typeof card?.present === 'boolean' ? card.present : null;
    boxName.textContent = typeof card?.box?.hostname === 'string' ? card.box.hostname : '';
    drawDriveNode();
    drive.replaceChildren();
    seen.replaceChildren();
    seenCount = 0;
    if (!cardRead) {
      line(drive, 'The backup drive is unavailable. Try again.', 'refusal');
      drawMark(driveState);
    } else if (drivePresent === true) {
      const transport = typeof card.transport === 'string' ? card.transport.toUpperCase() : '';
      add(drive, 'p', [card.model || 'USB drive', sizeText(card.sizeBytes), transport].filter(Boolean).join(' · '));
      drawDriveSpace(card);
      drawDriveCopy(card.lastCopy);
      const [tone, word] = card.health === 'passed' ? ['good', 'Healthy']
        : card.health === 'failed' ? ['stopped', 'Failing'] : ['idle', 'Unknown'];
      drawMark(driveState, driveMark, tone, word);
    } else {
      drawMark(driveState, driveMark, 'idle', 'None yet');
      for (const item of Array.isArray(card.candidates) ? card.candidates : []) {
        const label = [item.model || 'USB drive', sizeText(item.sizeBytes)].filter(Boolean).join(' · ');
        const entry = add(seen, 'li', `${label} · `);
        line(add(entry, 'span', ''), item.hasRoleLabel === true ? 'Existing backup drive.'
          : item.blank === true ? 'Blank, ready to format.' : 'Has files, so it will be erased when paired.');
        if (drivePresent === false && item.hasRoleLabel === true && typeof item.device === 'string' && item.device) {
          const button = unlockButtonTemplate.content.firstElementChild.cloneNode(true);
          button.addEventListener('click', () => {
            if (!viewActive() || busy) return;
            clearDialogs(); unlockDevice = item.device; feedback.textContent = '';
            void unlockDrive(JSON.stringify({device: unlockDevice}), false);
          });
          entry.appendChild(button);
        }
        seenCount++;
      }
    }
    drawGuide();
  }
  function headers() {
    const attendance = window.noesisAttendanceHeaders();
    return attendance && { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendance };
  }
  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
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
    unlockInput.value = '';
    unlockFeedback.textContent = '';
    closeDialog(unlockDialog);
    closeDialog(pinDialog);
    closeDialog(choice);
    activeId = null; selectedDevice = null; unlockDevice = null;
  }
  function displayAsks(state) {
    asks.replaceChildren();
    askCount = 0;
    if (state === null) {
      line(add(asks, 'p', ''), 'Requests are unavailable. Try again.', 'refusal');
      drawGuide();
      return;
    }
    const notifications = state.notifications;
    const rows = [...(notifications?.rows || []), ...(notifications?.hidden_rows || [])];
    rows.filter(row => row.act_verb === 'pair-yes' && row.has_act === true).forEach(({id, title, body}) => {
      const item = document.createElement('div');
      const heading = add(item, 'p', title || '');
      if (!title) line(heading, 'Your HomeServer asks to use a backup drive on this box.');
      if (body) add(item, 'p', body);
      const button = add(item, 'button', 'Yes'); button.type = 'button';
      button.addEventListener('click', () => { if (!busy && active()) { clearDialogs(); activeId = id; pairYes(false); } });
      asks.appendChild(item);
      askCount++;
    });
    drawGuide();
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
    const state = await read('/state');
    if (viewActive() && turn === asksTurn && pairing === generation) displayAsks(state);
  }
  async function refreshDrive() {
    const turn = ++driveTurn, pairing = generation;
    const card = await read('/api/backups/drive-card');
    if (viewActive() && turn === driveTurn && pairing === generation) displayDrive(card?.ok === true ? card : null);
  }
  async function refresh() {
    if (!viewActive()) return;
    drawDriveNode();
    void boxSync.refresh();
    document.dispatchEvent(new Event('noesis:refresh'));
    await Promise.all([refreshDrive(), refreshAsks()]);
  }
  function leaveDrive() {
    driveTurn++; asksTurn++;
    cardRead = false; drivePresent = null; seenCount = askCount = 0;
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
    'backup-drive-choice-required': 'Choose a backup drive and try again.',
    'noesis-admin-attendance-required': 'Exit Admin Mode and enter it again, then try again.',
    'backup-pair-drive-absent': 'Plug a USB drive into this box, then try again.',
    'backup-pair-ask-not-standing': 'Your HomeServer is no longer asking this box.',
    'backup-pair-already-accepted': 'This box is already paired with your HomeServer.',
    'nas-backup-too-small': 'This drive is too small for your backup.',
    'nas-prefire-unavailable': 'The drive check is unavailable. Try again.',
    'mirror-home-unproven': 'This box cannot confirm your HomeServer.',
    'notification-absent': 'That request is no longer available.',
    'caduceus-administrative-pin-required': 'Exit Admin Mode and enter it again, then try again.',
    'caduceus-administrative-pin-invalid': 'Exit Admin Mode and enter it again, then try again.',
  };
  async function unlockDrive(body, withPassphrase) {
    const h = headers();
    if (!unlockDevice || !viewActive() || busy || !h) {
      feedback.textContent = 'Enter Admin Mode and try again.'; return;
    }
    const turn = generation;
    busy = true;
    try {
      const response = await fetch('/backups/drive/unlock', {method: 'POST', cache: 'no-store', headers: h, body});
      const receipt = await response.json();
      if (turn !== generation || !viewActive() || (withPassphrase && !unlockDialog.open)) return;
      if (response.ok && receipt.ok === true && receipt.converged !== false) {
        clearDialogs(); feedback.textContent = 'Backup drive unlocked and ready.'; await refresh();
      } else if (!withPassphrase && receipt.firstMissingSignal === 'backup-drive-passphrase-required') {
        unlockInput.value = ''; unlockFeedback.textContent = ''; unlockDialog.showModal(); unlockInput.focus();
      } else {
        const message = messages[receipt.firstMissingSignal] || 'The backup drive could not be unlocked. Try again.';
        (withPassphrase ? unlockFeedback : feedback).textContent = message;
        if (withPassphrase) unlockInput.focus();
      }
    } catch (_) {
      if (turn === generation && viewActive() && (!withPassphrase || unlockDialog.open)) {
        (withPassphrase ? unlockFeedback : feedback).textContent = 'The backup drive could not be reached. Try again.';
      }
    } finally {
      busy = false;
      // Closing a dialog cannot cancel an unlock already accepted by Caduceus.
      // Re-read the drive if its result was discarded after the view changed.
      if ((turn !== generation || (withPassphrase && !unlockDialog.open)) && viewActive()) void refreshDrive();
    }
  }
  unlockForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!unlockDialog.open || !viewActive() || !unlockDevice || busy || !headers()) { unlockInput.value = ''; return; }
    const body = JSON.stringify({device: unlockDevice, passphrase: unlockInput.value});
    unlockInput.value = '';
    unlockFeedback.textContent = '';
    void unlockDrive(body, true);
  });
  async function pairYes(flash) {
    const h = headers();
    if (!activeId || !viewActive() || busy || !h) { feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    const turn = generation, id = activeId;
    const body = {}; if (selectedDevice) body.device = selectedDevice; if (flash) body.flash = true;
    busy = true;
    try {
      const response = await fetch(`/notifications/${encodeURIComponent(id)}/pair-yes`, {method: 'POST', cache: 'no-store', headers: h, body: JSON.stringify(body)});
      const receipt = await response.json();
      if (turn !== generation || !viewActive()) return;
      const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error'].map(key => receipt[key]).find(v => typeof v === 'string' && v && v !== 'none');
      if (response.ok && receipt.ok === true && receipt.converged !== false) {
        clearDialogs(); feedback.textContent = 'Your backup drive is paired.'; await refresh();
      } else if (!flash && signal === 'backup-pair-drive-choice-required' && Array.isArray(receipt.candidates) && receipt.candidates.length) {
        choices.replaceChildren();
        receipt.candidates.forEach(item => {
          if (typeof item.device !== 'string') return;
          const button = choiceButtonTemplate.content.firstElementChild.cloneNode(true);
          button.textContent = `${item.model || 'USB drive'} · ${item.device} · ${bytes(item.sizeBytes)} · ${item.blank === true ? 'Blank — ready to format' : 'Has files — will erase when paired'}`;
          button.addEventListener('click', () => { selectedDevice = item.device; choice.close(); pairYes(false); });
          choices.appendChild(button);
        });
        choice.showModal();
      } else if (!flash && (signal === 'nas-drive-not-blank' || signal === 'backup-pair-drive-needs-format')) {
        pinInput.value = ''; pinFeedback.textContent = ''; pinDialog.showModal(); pinInput.focus();
      } else feedback.textContent = messages[signal] || 'Pairing did not go through. Try again.';
    } catch (_) { if (turn === generation && viewActive()) feedback.textContent = 'Pairing could not be reached. Try again.'; }
    finally { busy = false; }
  }
  pinForm.addEventListener('submit', async event => {
    event.preventDefault();
    const h = headers();
    if (!pinDialog.open || !viewActive() || !activeId || busy || !h) { pinInput.value = ''; return; }
    const turn = generation, pin = pinInput.value;
    pinInput.value = ''; busy = true;
    try {
      const response = await fetch('/exousia/verify', {method: 'POST', cache: 'no-store', headers: h, body: JSON.stringify({pin})});
      const answer = await response.json();
      if (turn !== generation || !viewActive() || !pinDialog.open) return;
      if (!response.ok) { pinFeedback.textContent = 'PIN verification is unavailable. Try again.'; return; }
      if (answer.verified !== true) { pinFeedback.textContent = 'That is not your PIN.'; return; }
      closeDialog(pinDialog); busy = false;
      await pairYes(true);
    } catch (_) { if (turn === generation) pinFeedback.textContent = 'PIN verification is unavailable. Try again.'; }
    finally { pinInput.value = ''; busy = false; }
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
      homeserverDest.textContent = result.ok && fullPath(dest) ? dest : '';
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
      const h = headers();
      if (!h) return {ok: false, forbidden: true};
      const response = await fetch(path, {method: 'POST', cache: 'no-store', headers: h, body: JSON.stringify(payload)});
      const value = await response.json().catch(() => null);
      const signal = value?.firstMissingSignal ?? value?.signal;
      return {value, signal, forbidden: response.status === 401 || response.status === 403,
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
      if (!copying && linked === true) { drawMark(state, mark, 'good', 'Ready'); return; }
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
          check.value = path;
          check.checked = editing.folders.has(path);
          chip(row.querySelector('label'), full);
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
        if (!value.folders.length) line(houseFeedback, 'None of the usual folders were found on this box. Type a full path below.', 'empty');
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
        const result = await post(selectionPath, {action: 'set', folders: [...editing.folders.keys()]});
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
  wireDismiss(pinDialog, clearDialogs);
  wireDismiss(choice, clearDialogs);
  wireDismiss(unlockDialog, clearDialogs);
  unlockDialog.addEventListener('close', () => {
    if (!unlockDialog.open) { unlockInput.value = ''; unlockFeedback.textContent = ''; }
  });
  pane.querySelector('[data-backups-refresh]').addEventListener('click', refresh);
  document.addEventListener('noesis:admin-exit', () => { clearDialogs(); boxSync.leave(); leaveDrive(); });
  new MutationObserver(() => { if (active()) refresh(); else { clearDialogs(); boxSync.leave(); leaveDrive(); } }).observe(pane, {attributes: true, attributeFilter: ['class']});
  window.addEventListener('pagehide', () => { pageAway = true; clearDialogs(); boxSync.leave(); leaveDrive(); });
  window.addEventListener('pageshow', event => { pageAway = false; if (event.persisted && active()) refresh(); });
})();
