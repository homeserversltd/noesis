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
  const pinDialog = document.querySelector('[data-backups-pin]');
  const pinForm = pinDialog.querySelector('[data-backups-pin-form]');
  const pinInput = pinForm.querySelector('input[name="pin"]');
  const pinFeedback = pinForm.querySelector('[data-backups-pin-feedback]');
  let activeId = null, selectedDevice = null, busy = false, generation = 0;
  const active = () => app.dataset.adminMode === 'true' && pane.classList.contains('active');
  const bytes = value => typeof value === 'number' && Number.isFinite(value) ? `${(value / 1e9).toFixed(2)} GB` : 'Unavailable';
  function add(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function displayDrive(card) {
    drive.replaceChildren();
    if (card.present === true) {
      const last = card.lastCopy;
      add(drive, 'p', `Drive: ${card.model || 'USB drive'} · ${bytes(card.sizeBytes)}`);
      add(drive, 'p', `Used: ${bytes(card.usedBytes)} · Free: ${bytes(card.freeBytes)}`);
      add(drive, 'p', `Health: ${typeof card.health === 'string' ? card.health : 'Unavailable'}`);
      const when = last && typeof last === 'object' ? (last.time || last.at || last.timestamp || '') : '';
      const outcome = last && typeof last === 'object' ? (last.outcome || last.status || '') : (typeof last === 'string' ? last : '');
      add(drive, 'p', `Last copy: ${[when, outcome].filter(Boolean).join(' · ') || 'No copy yet'}`);
    } else if (Array.isArray(card.candidates) && card.candidates.length) {
      card.candidates.forEach(item => add(drive, 'p', `${item.model || 'USB drive'} · ${bytes(item.sizeBytes)} · ${item.blank === true ? 'Blank — ready to format' : 'Has files — will erase when paired'}`));
    } else add(drive, 'p', 'No USB backup drive plugged in yet.');
  }
  function headers() {
    const attendance = window.noesisAttendanceHeaders();
    return attendance && { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendance };
  }
  function clearDialogs() {
    generation++;
    pinInput.value = '';
    pinFeedback.textContent = '';
    if (choice.open) choice.close();
    if (pinDialog.open) pinDialog.close();
    activeId = null; selectedDevice = null;
  }
  function displayAsks(stateResult) {
    asks.replaceChildren();
    if (stateResult.status !== 'fulfilled') { add(asks, 'p', 'Requests are unavailable. Try again.'); return; }
    const notifications = stateResult.value.notifications;
    const rows = [...(notifications?.rows || []), ...(notifications?.hidden_rows || [])];
    rows.filter(row => row.act_verb === 'pair-yes' && row.has_act === true).forEach(row => {
      const item = document.createElement('div');
      add(item, 'p', row.title || 'Your HomeServer asks to use a backup drive on this box.');
      if (row.body) add(item, 'p', row.body);
      const button = add(item, 'button', 'Yes'); button.type = 'button';
      button.addEventListener('click', () => { if (!busy && active()) { clearDialogs(); activeId = row.id; pairYes(false); } });
      asks.appendChild(item);
    });
  }
  async function refresh() {
    if (!active()) return;
    const turn = generation;
    void boxSync.refresh();
    document.dispatchEvent(new Event('noesis:refresh'));
    const [cardResult, stateResult] = await Promise.allSettled([
      fetch('/api/backups/drive-card', {cache: 'no-store'}).then(r => { if (!r.ok) throw Error(); return r.json(); }),
      fetch('/state', {cache: 'no-store'}).then(r => { if (!r.ok) throw Error(); return r.json(); }),
    ]);
    if (!active() || turn !== generation) return;
    if (cardResult.status === 'fulfilled' && cardResult.value.ok === true) displayDrive(cardResult.value);
    else drive.textContent = 'The backup drive is unavailable. Try again.';
    displayAsks(stateResult);
  }
  document.addEventListener('noesis:projected', async () => {
    if (!active()) return;
    const turn = generation;
    try {
      const response = await fetch('/state', {cache: 'no-store'});
      if (!response.ok) throw Error();
      const value = await response.json();
      if (active() && turn === generation) displayAsks({status: 'fulfilled', value});
    } catch (_) {
      if (active() && turn === generation) displayAsks({status: 'rejected'});
    }
  });
  const messages = {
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
  async function pairYes(flash) {
    const h = headers();
    if (!activeId || !active() || busy || !h) { feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    const turn = generation, id = activeId;
    const body = {}; if (selectedDevice) body.device = selectedDevice; if (flash) body.flash = true;
    busy = true;
    try {
      const response = await fetch(`/notifications/${encodeURIComponent(id)}/pair-yes`, {method: 'POST', cache: 'no-store', headers: h, body: JSON.stringify(body)});
      const receipt = await response.json();
      if (turn !== generation || !active()) return;
      const signal = ['firstMissingSignal', 'first_missing_signal', 'signal', 'error'].map(key => receipt[key]).find(v => typeof v === 'string' && v && v !== 'none');
      if (response.ok && receipt.ok === true && receipt.converged !== false) {
        clearDialogs(); feedback.textContent = 'Your backup drive is paired.'; await refresh();
      } else if (!flash && signal === 'backup-pair-drive-choice-required' && Array.isArray(receipt.candidates) && receipt.candidates.length) {
        choices.replaceChildren();
        receipt.candidates.forEach(item => {
          if (typeof item.device !== 'string') return;
          const button = add(choices, 'button', `${item.model || 'USB drive'} · ${item.device} · ${bytes(item.sizeBytes)} · ${item.blank === true ? 'Blank — ready to format' : 'Has files — will erase when paired'}`);
          button.classList.add('ui-button');
          button.type = 'button'; button.addEventListener('click', () => { selectedDevice = item.device; choice.close(); pairYes(false); });
        });
        choice.showModal();
      } else if (!flash && (signal === 'nas-drive-not-blank' || signal === 'backup-pair-drive-needs-format')) {
        pinInput.value = ''; pinFeedback.textContent = ''; pinDialog.showModal(); pinInput.focus();
      } else feedback.textContent = messages[signal] || 'Pairing did not go through. Try again.';
    } catch (_) { if (turn === generation && active()) feedback.textContent = 'Pairing could not be reached. Try again.'; }
    finally { busy = false; }
  }
  pinForm.addEventListener('submit', async event => {
    event.preventDefault();
    const h = headers();
    if (!active() || !activeId || busy || !h) { pinInput.value = ''; return; }
    const turn = generation, pin = pinInput.value;
    pinInput.value = ''; busy = true;
    try {
      const response = await fetch('/exousia/verify', {method: 'POST', cache: 'no-store', headers: h, body: JSON.stringify({pin})});
      const answer = await response.json();
      if (turn !== generation || !active() || !pinDialog.open) return;
      if (!response.ok) { pinFeedback.textContent = 'PIN verification is unavailable. Try again.'; return; }
      if (answer.verified !== true) { pinFeedback.textContent = 'That is not your PIN.'; return; }
      pinDialog.close(); busy = false;
      await pairYes(true);
    } catch (_) { if (turn === generation) pinFeedback.textContent = 'PIN verification is unavailable. Try again.'; }
    finally { pinInput.value = ''; busy = false; }
  });

  function wireBoxSync() {
    const select = name => pane.querySelector(`[data-box-sync-${name}]`);
    const selection = select('selection'), choose = select('choose'), copy = select('copy');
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
    const form = inside('form'), save = inside('save'), cancel = inside('cancel');
    const houseFeedback = inside('house-feedback'), saveFeedback = inside('save-feedback');
    const selectionPath = '/api/backups/box-sync/folders';
    const listPath = '/api/backups/local-folders';
    const empty = 'No folders chosen yet.';
    const readFailed = 'Your folder choices could not be read right now. Refresh and try again.';
    const saveFailed = 'Your folder choices could not be confirmed. Refresh and try again.';
    const copyUnconfirmed = 'The copy could not be confirmed. Check HomeServer before trying again.';
    const renew = messages['caduceus-administrative-pin-required'];
    const houseFailed = 'The folder list could not be read right now. Refresh and try again.';
    const checkFailed = 'That folder could not be checked right now. Try again.';
    const copyFailures = new Map([
      ['box-sync-home-unproven', messages['mirror-home-unproven']],
      ['box-sync-credential-unavailable', 'This box could not connect securely to HomeServer. Check that this box is linked to your HomeServer.'],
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
    let saved = null, draft = null, copyRecord = null;
    let selectionTurn = 0, recordTurn = 0, viewTurn = 0, showing = false;
    let saving = false, copying = false;
    const inView = () => showing && active();

    function line(slot, text, kind = 'line') {
      const rule = window.CrownExplainLint?.(kind, text);
      slot.textContent = rule ? '' : text;
      if (rule) console.warn(`explain: withheld backup ${kind} (${rule})`);
    }
    function controls() {
      choose.disabled = saved === null || copying || saving;
      copy.disabled = !saved?.size || copying || saving;
      save.disabled = !draft || saving || draft.checking ||
        (saved !== null && saved.size === draft.folders.size && [...saved.keys()].every(path => draft.folders.has(path)));
      cancel.disabled = saving;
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
      state.hidden = true;
      state.replaceChildren();
      if (!inView() || (!copying && (saved === null || copyRecord === null))) return;
      const [tone, word] = copying ? ['moving', 'Copying']
        : !saved.size ? ['idle', 'Not copied']
        : copyRecord.stopped ? ['stopped', 'Not copied']
        : copyRecord.copied ? ['good', 'Ready'] : ['idle', 'Not copied'];
      const instance = mark.content.firstElementChild.cloneNode(true);
      instance.dataset.tone = tone;
      instance.lastElementChild.textContent = word;
      state.appendChild(instance);
      state.hidden = false;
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
      const turn = ++selectionTurn;
      projectSaved(null, 'Loading…');
      try {
        const result = await post(selectionPath, {action: 'get'});
        if (!inView() || selectionTurn !== turn) return;
        projectSaved(selected(result), result.forbidden ? renew : readFailed, 'refusal');
      } catch (_) {
        if (inView() && selectionTurn === turn) line(selection, readFailed, 'refusal');
      }
    }

    function clearRecord() {
      copyRecord = null;
      record.hidden = facts.hidden = notCopied.hidden = true;
      lastCopied.textContent = failedAt.textContent = failedReason.textContent = recordFeedback.textContent = '';
      drawState();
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
            message = `That path is not inside ${value.root}. Type a full path that starts there.`;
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
      if (dialog.open) dialog.close();
      house.replaceChildren(); typed.replaceChildren();
      pathInput.value = houseFeedback.textContent = saveFeedback.textContent = '';
      clearTypedResult();
      controls();
    }
    choose.addEventListener('click', () => {
      if (!inView() || choose.disabled || draft) return;
      draft = {folders: new Map(saved), house: null, prefix: null, checking: false};
      controls();
      dialog.showModal();
      dialog.querySelector('#box-sync-dialog-title').focus();
      void readHouse(draft);
    });
    cancel.addEventListener('click', () => { if (!saving) closeChooser(); });
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!saving) closeChooser(); });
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
          selectionTurn++;
          projectSaved(null, saveFailed, 'refusal'); line(saveFeedback, saveFailed, 'refusal');
        }
      } finally {
        saving = false; controls();
        if (inView() && finished) choose.focus();
        else if (inView() && draft !== editing) void refreshSelection();
      }
    });

    function copyNumbers({fileCount, totalBytes}) {
      const parts = [];
      if (Number.isFinite(fileCount)) parts.push(`${fileCount.toLocaleString('en-US')} ${fileCount === 1 ? 'file' : 'files'}`);
      if (Number.isFinite(totalBytes)) {
        const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
        let size = totalBytes, unit = 0;
        while (size >= 1000 && unit < units.length - 1) { size /= 1000; unit++; }
        parts.push(`${size.toLocaleString('en-US', {maximumFractionDigits: 1})} ${units[unit]}`);
      }
      return parts.join(' · ');
    }
    copy.addEventListener('click', async () => {
      if (!inView() || copy.disabled || draft) return;
      const turn = viewTurn;
      copying = true; controls(); drawState();
      showCopy('Copying to HomeServer…');
      try {
        const result = await post('/api/backups/box-sync/push', {});
        if (turn !== viewTurn || !inView()) return;
        if (result.ok && result.value.outcome === 'ok') showCopy('Copied to HomeServer.', 'line', copyNumbers(result.value));
        else if (result.signal === 'box-sync-no-folders') showCopy(empty, 'empty');
        else showCopy(result.forbidden ? renew : copyFailures.get(result.signal) || copyUnconfirmed, 'refusal');
      } catch (_) {
        if (turn === viewTurn && inView()) showCopy(copyUnconfirmed, 'refusal');
      } finally {
        copying = false; controls();
        if (inView() && turn !== viewTurn) clearCopy();
        void refreshRecord();
      }
    });
    function leave() {
      if (!showing) return;
      showing = false;
      viewTurn++; selectionTurn++; recordTurn++;
      clearCopy(); clearRecord(); closeChooser();
      projectSaved(null);
    }
    return {refresh, leave};
  }

  const boxSync = wireBoxSync();
  document.querySelectorAll('[data-backups-cancel]').forEach(button => button.addEventListener('click', clearDialogs));
  pinDialog.addEventListener('cancel', clearDialogs);
  choice.addEventListener('cancel', clearDialogs);
  pane.querySelector('[data-backups-refresh]').addEventListener('click', refresh);
  document.addEventListener('noesis:admin-exit', () => { clearDialogs(); boxSync.leave(); drive.replaceChildren(); asks.replaceChildren(); feedback.textContent = ''; });
  new MutationObserver(() => { if (active()) refresh(); else { clearDialogs(); boxSync.leave(); } }).observe(pane, {attributes: true, attributeFilter: ['class']});
  window.addEventListener('pagehide', boxSync.leave);
  window.addEventListener('pageshow', event => { if (event.persisted && active()) boxSync.refresh(); });
})();
