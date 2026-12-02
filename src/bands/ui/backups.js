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
    const feedback = select('feedback');
    const dialog = document.querySelector('[data-box-sync-dialog]');
    const inside = name => dialog.querySelector(`[data-box-sync-${name}]`);
    const picked = inside('picked'), pickedList = inside('picked-list'), checklist = inside('checklist');
    const picker = inside('picker'), breadcrumb = inside('breadcrumb'), back = inside('back');
    const form = inside('form'), save = inside('save'), cancel = inside('cancel');
    const browseFeedback = inside('browse-feedback'), saveFeedback = inside('save-feedback');
    const selectionPath = '/api/backups/box-sync/folders';
    const rootName = 'Personal folders on this box';
    const empty = 'No folders chosen yet.';
    const readFailed = 'Personal folders could not be read right now. Refresh and try again.';
    const saveFailed = 'Your folder choices could not be confirmed. Refresh and try again.';
    const copyUnconfirmed = 'The copy could not be confirmed. Check HomeServer before trying again.';
    const renew = messages['caduceus-administrative-pin-required'];
    const folderInvalid = 'That folder cannot be selected. Choose a regular non-hidden folder inside your personal home directory.';
    const copyFailures = new Map([
      ['box-sync-home-unproven', messages['mirror-home-unproven']],
      ['box-sync-credential-unavailable', 'This box could not connect securely to HomeServer. Check that this box is linked to your HomeServer.'],
      ['box-sync-rsync-failed', 'The copy did not finish. Try again.'],
    ]);
    let saved = null, draft = null, selectionTurn = 0, adminTurn = 0;
    let saving = false, copying = false;

    function line(slot, text, kind = 'line') {
      const rule = window.CrownExplainLint?.(kind, text);
      slot.textContent = rule ? '' : text;
      if (rule) console.warn(`explain: withheld backup ${kind} (${rule})`);
    }
    function controls() {
      choose.disabled = saved === null || copying || saving;
      copy.disabled = !saved?.length || copying || saving;
      save.disabled = !draft || saving || (saved !== null && saved.length === draft.folders.size && saved.every(path => draft.folders.has(path)));
      cancel.disabled = saving;
      picker.inert = saving;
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
      const folders = result.value?.folders;
      return result.ok && Array.isArray(folders) && folders.every(item => typeof item === 'string' && item.length)
        ? [...new Set(folders)] : null;
    }
    function projectSaved(folders) {
      saved = folders;
      selection.replaceChildren();
      if (saved?.length) {
        const list = selection.appendChild(document.createElement('ul'));
        saved.forEach(path => add(list, 'li', path));
      } else if (saved) line(selection, empty, 'empty');
      controls();
    }
    async function refresh() {
      if (draft || saving) return;
      const turn = ++selectionTurn;
      projectSaved(null);
      selection.textContent = 'Loading…';
      try {
        const result = await post(selectionPath, {action: 'get'});
        if (!active() || selectionTurn !== turn) return;
        projectSaved(selected(result));
        if (saved === null) line(selection, result.forbidden ? renew : readFailed, 'refusal');
      } catch (_) {
        if (active() && selectionTurn === turn) line(selection, readFailed, 'refusal');
      }
    }
    function setChecked(path, checked) {
      if (!draft || saving) return;
      if (checked) draft.folders.add(path);
      else draft.folders.delete(path);
      drawPicked();
      controls();
    }
    function drawPicked() {
      pickedList.replaceChildren();
      picked.hidden = !draft.folders.size;
      for (const path of draft.folders) {
        const row = pickedList.appendChild(document.createElement('li'));
        row.className = 'ux-row';
        add(row, 'span', path);
        const remove = add(row, 'button', 'Remove');
        remove.className = 'ui-button secondary'; remove.type = 'button';
        remove.setAttribute('aria-label', `Remove ${path}`);
        remove.addEventListener('click', () => {
          setChecked(path, false);
          const input = [...checklist.querySelectorAll('input')].find(input => input.value === path);
          if (input) input.checked = false;
          (input || breadcrumb).focus();
        });
      }
    }
    async function browse(path, focus = false) {
      const editing = draft;
      const turn = ++editing.browseTurn;
      editing.path = path;
      breadcrumb.textContent = path ? `${rootName} › ${path.split('/').join(' › ')}` : rootName;
      if (focus) breadcrumb.focus();
      back.disabled = !path;
      checklist.replaceChildren();
      browseFeedback.textContent = 'Loading…';
      try {
        const result = await post('/api/backups/local-folders', {path});
        if (draft !== editing || turn !== draft.browseTurn) return;
        const {value} = result;
        if (!result.ok || value.path !== path || !Array.isArray(value.folders)) {
          line(browseFeedback, result.forbidden ? renew : readFailed, 'refusal');
          return;
        }
        for (const folder of value.folders) {
          if (typeof folder?.name !== 'string' || typeof folder.path !== 'string') continue;
          const row = checklist.appendChild(document.createElement('div'));
          row.className = 'ux-row';
          const label = row.appendChild(document.createElement('label'));
          label.className = 'ui-checkbox';
          const check = label.appendChild(document.createElement('input'));
          check.type = 'checkbox'; check.value = folder.path; check.checked = draft.folders.has(folder.path);
          add(label, 'span', folder.name);
          check.addEventListener('change', () => setChecked(folder.path, check.checked));
          if (folder.hasChildren === true) {
            const open = add(row, 'button', 'Open');
            open.className = 'ui-button secondary'; open.type = 'button';
            open.setAttribute('aria-label', `Open ${folder.name}`);
            open.addEventListener('click', () => { if (!saving && draft === editing) void browse(folder.path, true); });
          }
        }
        browseFeedback.textContent = '';
        if (value.truncated === true) line(browseFeedback, 'This list shows only some of the folders here.');
        else if (!checklist.childElementCount) line(browseFeedback, 'No personal folders were found here.', 'empty');
      } catch (_) {
        if (draft === editing && turn === draft.browseTurn) line(browseFeedback, readFailed, 'refusal');
      }
    }
    function closePicker() {
      draft = null;
      if (dialog.open) dialog.close();
      pickedList.replaceChildren(); checklist.replaceChildren();
      breadcrumb.textContent = rootName;
      browseFeedback.textContent = ''; saveFeedback.textContent = '';
      controls();
    }
    choose.addEventListener('click', () => {
      if (!active() || choose.disabled || draft) return;
      draft = {folders: new Set(saved), path: '', browseTurn: 0};
      drawPicked(); controls(); dialog.showModal();
      void browse('', true);
    });
    back.addEventListener('click', () => {
      if (draft?.path && !saving) void browse(draft.path.split('/').slice(0, -1).join('/'), true);
    });
    cancel.addEventListener('click', () => { if (!saving) closePicker(); });
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!saving) closePicker(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!active() || save.disabled) return;
      const editing = draft;
      let finished = false;
      saving = true; controls();
      saveFeedback.textContent = 'Saving…';
      try {
        const result = await post(selectionPath, {action: 'set', folders: [...editing.folders]});
        if (draft !== editing || !active()) return;
        const folders = selected(result);
        if (folders !== null) { projectSaved(folders); closePicker(); finished = true; }
        else if (result.signal === 'box-sync-folders-path-invalid') line(saveFeedback, folderInvalid, 'refusal');
        else {
          projectSaved(null); line(selection, saveFailed, 'refusal');
          line(saveFeedback, result.forbidden ? renew : saveFailed, 'refusal');
        }
      } catch (_) {
        if (draft === editing && active()) {
          projectSaved(null); line(selection, saveFailed, 'refusal'); line(saveFeedback, saveFailed, 'refusal');
        }
      } finally {
        saving = false; controls();
        if (finished && active()) choose.focus();
        if (!draft && saved === null && active()) void refresh();
      }
    });
    copy.addEventListener('click', async () => {
      if (!active() || copy.disabled || draft) return;
      const turn = adminTurn;
      copying = true; controls();
      line(feedback, 'Copying to HomeServer…');
      try {
        const result = await post('/api/backups/box-sync/push', {});
        if (turn !== adminTurn) return;
        if (result.ok && result.value.outcome === 'ok') line(feedback, 'Copied to HomeServer.');
        else if (result.signal === 'box-sync-no-folders') line(feedback, empty, 'empty');
        else line(feedback, result.forbidden ? renew : copyFailures.get(result.signal) || copyUnconfirmed, 'refusal');
      } catch (_) { if (turn === adminTurn) line(feedback, copyUnconfirmed, 'refusal'); }
      finally { copying = false; controls(); }
    });
    function leave() {
      selectionTurn++;
      projectSaved(null);
      closePicker();
    }
    return {refresh, leave, reset() { adminTurn++; feedback.textContent = ''; leave(); }};
  }

  const boxSync = wireBoxSync();
  document.querySelectorAll('[data-backups-cancel]').forEach(button => button.addEventListener('click', clearDialogs));
  pinDialog.addEventListener('cancel', clearDialogs);
  choice.addEventListener('cancel', clearDialogs);
  pane.querySelector('[data-backups-refresh]').addEventListener('click', refresh);
  document.addEventListener('noesis:admin-exit', () => { clearDialogs(); boxSync.reset(); drive.replaceChildren(); asks.replaceChildren(); feedback.textContent = ''; });
  new MutationObserver(() => { if (active()) refresh(); else { clearDialogs(); boxSync.leave(); } }).observe(pane, {attributes: true, attributeFilter: ['class']});
})();
