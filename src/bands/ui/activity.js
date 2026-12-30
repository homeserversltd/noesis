(() => {
  const pane = document.querySelector('[data-activity-pane]');
  if (!pane) return;
  const find = (name, root = pane) => root.querySelector(`[data-activity-${name}]`);
  const levelDialog = document.getElementById('noesis-activity-level');
  const clearDialog = document.getElementById('noesis-activity-clear');
  const rowsNode = find('rows');
  const rowPattern = find('row-template').content.querySelector('tbody tr');
  const names = ['', 'Basic', 'Standard', 'Detailed', 'Verbose', 'Everything'];
  const kinds = { fault: 'Problem', change: 'Change', access: 'Access', run: 'Task', state: 'Status', step: 'Step' };
  const limit = 50;
  const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
  let active = false, pageAway = false, generation = 0, ticket = 0, countTicket = 0;
  let offset = 0, kind = '', total = 0, baseline = null, level = null, support = [], reading;
  let mutating = false, clearReady = false;

  const field = (row, key) => typeof row[key] === 'string' ? row[key] : '';
  function actor(row) {
    const who = field(row, 'who');
    if (['owner', 'admin', 'user', 'you'].includes(who.toLowerCase())) return 'You';
    if (row.organ === 'harmonia' || who === 'harmonia') return 'Automatic updates';
    if (who === 'hermes' || row.organ === 'hermes') return 'Assistant';
    return 'Appliance';
  }
  function story(row, failed) {
    const verb = field(row, 'verb').toLowerCase(), target = field(row, 'target').toLowerCase();
    const deed = [field(row, 'organ'), verb, target].join(' ').toLowerCase();
    if (target === 'hyalos/all' || /hyalos-clear|log\/clear/.test(deed)) return 'The activity log was cleared.';
    if (/hyalos-level|hyalos\/level|appliance-log-level/.test(deed)) return 'The activity recording detail was changed.';
    if (/harmonia|update/.test(deed) && row.kind === 'run') return failed ? 'An update run hit a problem.' : 'The appliance checked for updates.';
    if (/sunshine|remote-desktop/.test(deed)) return /unpair|remove/.test(verb) ? 'The appliance removed a Remote Desktop pairing.' : 'The appliance handled a Remote Desktop connection.';
    if (/backup|box-sync|snapshot/.test(deed)) return 'The appliance handled a backup task.';
    if (/local-ai|nap|sleep|wake/.test(deed)) {
      if (/wake|resume/.test(verb)) return 'The appliance tried to wake local AI.';
      if (/nap|sleep/.test(verb)) return 'The appliance handled a local AI sleep request.';
      return 'The appliance handled a local AI task.';
    }
    if (/wifi|wi-fi|wlan/.test(deed)) return 'The appliance handled a Wi-Fi action.';
    if (/bluetooth/.test(deed)) return 'The appliance handled a Bluetooth action.';
    if (/matrix/.test(deed)) return 'The appliance handled an assistant chat connection.';
    if (/(^|[/. -])pin([/. -]|$)/.test(deed)) return 'The appliance handled a household PIN action.';
    if (/keyman|vault|newkey|key-/.test(deed)) return 'The appliance handled a saved key or vault action.';
    if (row.kind === 'access') return 'The appliance handled an access request.';
    if (row.kind === 'change') return 'The appliance handled a settings change.';
    if (row.kind === 'state') return 'The appliance recorded a status change.';
    if (failed || row.kind === 'fault') return 'The appliance recorded a problem.';
    return 'The appliance recorded an activity.';
  }
  function duration(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
    if (ms < 1000) return 'under a second';
    const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60);
    return minutes ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
  }
  function renderRow(row, fragment) {
    const tr = rowPattern.cloneNode(true);
    const cell = name => find(name, tr);
    const stamp = typeof row.at === 'string' && /^\d{10,13}$/.test(row.at) ? Number(row.at) : row.at;
    const date = new Date(typeof stamp === 'number' && stamp < 1e12 ? stamp * 1000 : stamp ?? NaN);
    const iso = Number.isFinite(date.getTime()) ? date.toISOString() : '';
    const outcome = field(row, 'outcome').toLowerCase();
    const failed = /^(failed|failure|error|refused|denied|rejected|timeout|unavailable|blocked)$/.test(outcome) || row.ok === false;
    const troubled = row.trouble === true || row.kind === 'fault' || /^(held|warn|warning|degraded|partial)$/.test(outcome);
    const detail = Object.fromEntries(['id', 'at', 'kind', 'level', 'organ', 'who', 'verb', 'target', 'duration_ms', 'outcome', 'signal', 'trouble']
      .filter(key => ['boolean', 'string', 'number'].includes(typeof row[key])).map(key => [key, row[key]]));
    if (iso) { detail.at_utc = iso; cell('time').dateTime = iso; cell('time').title = iso; }
    cell('time').textContent = iso ? dateFormat.format(date) : 'Time unavailable';
    cell('actor').textContent = actor(row);
    cell('kind').textContent = Object.hasOwn(kinds, row.kind) ? kinds[row.kind] : 'Activity';
    const sentence = story(row, failed || troubled);
    const result = failed ? '✕ Failed' : troubled ? '⚠ Needs attention' : '✓ Done';
    cell('story').textContent = sentence;
    cell('result').textContent = result;
    const took = duration(row.duration_ms);
    cell('duration').textContent = took ? `Took ${took}` : '';
    cell('technical').textContent = JSON.stringify(detail, null, 2);
    fragment.append(tr);
    return {by: actor(row), activity: sentence, result, ...detail};
  }
  function updateControls() {
    find('level-label').textContent = level ? `Recording detail: ${names[level]} (${level} of 5)` : 'Recording detail: unavailable';
    find('newer').disabled = offset === 0;
    find('older').disabled = offset + limit >= total;
    find('support').disabled = support.length === 0;
    find('clear-open').disabled = total === 0 && !kind;
    const drift = offset > 0 && baseline !== null ? Math.max(0, total - baseline) : 0;
    find('drift-seat').hidden = drift === 0;
    if (drift) find('drift').textContent = `${drift} new ${drift === 1 ? 'entry' : 'entries'} · Show`;
  }
  async function request(path, options = {}) {
    const epoch = generation;
    const response = await window.noesisFetchAttended(path, () => {
      const attendance = window.noesisAttendanceHeaders();
      if (!active || generation !== epoch || attendance === null || options.signal?.aborted) {
        throw new DOMException('Activity is no longer open', 'AbortError');
      }
      return {...options, cache: 'no-store', headers: {...attendance, ...(options.body === undefined ? {} : {
        'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1',
      })}};
    });
    const value = await response.json();
    if (!response.ok || value.ok !== true) throw new Error('Activity unavailable');
    return value;
  }
  async function load(next = offset) {
    if (!active) return;
    reading?.abort();
    const controller = new AbortController();
    reading = controller;
    const turn = ++ticket;
    const current = () => active && turn === ticket;
    const params = new URLSearchParams({offset: next, limit});
    if (kind) params.set('kind', kind);
    find('summary').textContent = 'Loading activity…';
    try {
      const page = await request(`/admin/activity?${params}`, {signal: controller.signal});
      if (!current()) return;
      total = page.total_lines;
      if (next > 0 && next >= total) { void load(total ? Math.floor((total - 1) / limit) * limit : 0); return; }
      offset = next;
      if (offset === 0 || baseline === null || total < baseline) baseline = total;
      level = Number.isInteger(page.level) && names[page.level] ? page.level : null;
      const fragment = document.createDocumentFragment();
      support = page.rows.filter(row => row && typeof row === 'object').map(row => renderRow(row, fragment));
      rowsNode.replaceChildren(fragment);
      find('table').hidden = support.length === 0;
      find('empty').hidden = support.length !== 0;
      find('summary').textContent = support.length ? `Showing ${offset + 1}–${offset + support.length} of ${total} entries` : 'No matching entries';
      find('empty-note').textContent = level === 1
        ? 'Basic keeps important events. Choose Detailed (3) for a full history of routine update checks and more successful tasks.'
        : level ? `No matching entries at ${names[level]} (${level} of 5). Try All or change the recording detail.`
        : 'Try All to see other activity.';
      updateControls();
    } catch (error) {
      if (!current() || error.name === 'AbortError') return;
      find('summary').textContent = 'Activity could not be loaded. Refresh to try again.';
      rowsNode.replaceChildren(); support = []; total = 0; level = null;
      find('empty').hidden = true; find('table').hidden = true;
      updateControls();
    }
  }
  function toast(name) {
    const request = find(name).content.querySelector('[data-coronatio-toast-request]');
    window.showCrownToast?.(request.textContent, request.dataset.toastKind);
  }
  async function copy(text) {
    const epoch = generation;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const field = document.createElement('textarea');
        field.value = text; field.readOnly = true; field.className = 'noesis-activity-copy-buffer';
        const focus = document.activeElement;
        pane.append(field);
        try { field.select(); if (!document.execCommand('copy')) throw new Error('copy unavailable'); }
        finally { field.remove(); focus?.focus(); }
      }
      if (active && epoch === generation) toast('copied');
    } catch { if (active && epoch === generation) find('summary').textContent = 'Could not copy. You can select the text in Technical details.'; }
  }
  const levelSelection = () => Number(levelDialog.querySelector('input[name="activity-level"]:checked')?.value);
  function updateLevelChoice() {
    const choice = levelSelection();
    find('level-warning', levelDialog).hidden = !(choice > 1);
    find('save', levelDialog).disabled = !names[choice] || choice === level || mutating;
  }
  function openLevel(opener) {
    if (levelDialog.open || mutating) return;
    levelDialog.querySelectorAll('input[name="activity-level"]').forEach(radio => { radio.checked = Number(radio.value) === level; });
    find('dialog-feedback', levelDialog).textContent = '';
    updateLevelChoice();
    opener.focus(); levelDialog.showModal();
  }
  async function openClear(opener) {
    if (clearDialog.open || mutating) return;
    const turn = ++countTicket, epoch = generation;
    const count = find('clear-count', clearDialog);
    const button = find('confirm-clear', clearDialog);
    clearReady = false; button.disabled = true;
    find('dialog-feedback', clearDialog).textContent = '';
    count.textContent = 'Checking the number of entries…';
    opener.focus(); clearDialog.showModal();
    find('cancel-clear', clearDialog).focus();
    const current = () => active && epoch === generation && turn === countTicket && clearDialog.open;
    try {
      const page = await request('/admin/activity?offset=0&limit=1');
      if (!current()) return;
      const n = page.total_lines;
      count.textContent = n ? `Clear all ${n} ${n === 1 ? 'entry' : 'entries'}?` : 'There are no entries to clear.';
      clearReady = n > 0; button.disabled = !clearReady;
    } catch { if (current()) count.textContent = 'Could not confirm the entry count. Close and try again.'; }
  }
  async function mutate(dialog, button, action, body) {
    if (!active || !dialog.open || mutating || button.disabled) return;
    const epoch = generation;
    const feedback = find('dialog-feedback', dialog);
    mutating = true; button.disabled = true;
    feedback.textContent = action === 'level' ? 'Saving…' : 'Clearing…';
    try {
      await request(`/admin/activity/${action}`, {method: 'POST', body: JSON.stringify(body)});
      if (!active || epoch !== generation) return;
      dialog.close();
      toast(action === 'level' ? 'saved' : 'cleared');
      if (action === 'clear') { offset = 0; baseline = null; }
      void load();
    } catch {
      if (active && epoch === generation) feedback.textContent = 'The change was not confirmed. Refresh Activity before trying again.';
    } finally {
      mutating = false;
      if (active && epoch === generation) {
        updateLevelChoice();
        find('confirm-clear', clearDialog).disabled = !clearReady;
      }
    }
  }
  pane.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!active || !button || button.disabled) return;
    if (button.hasAttribute('data-activity-filter')) {
      kind = button.dataset.activityFilter; offset = 0; baseline = null;
      rowsNode.replaceChildren(); support = []; total = 0;
      find('table').hidden = true; find('empty').hidden = true;
      updateControls();
      pane.querySelectorAll('[data-activity-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      load(0);
    } else if (button === find('newer')) load(Math.max(0, offset - limit));
    else if (button === find('older')) load(offset + limit);
    else if (button === find('drift')) load(0);
    else if (button === find('refresh')) load();
    else if (button.hasAttribute('data-activity-change')) openLevel(button);
    else if (button === find('clear-open')) void openClear(button);
    else if (button.hasAttribute('data-activity-copy')) void copy(find('technical', button.closest('tr')).textContent);
    else if (button === find('support')) void copy(JSON.stringify(support, null, 2));
  });
  levelDialog.addEventListener('change', updateLevelChoice);
  find('save', levelDialog).addEventListener('click', event => { void mutate(levelDialog, event.currentTarget, 'level', {level: levelSelection()}); });
  find('confirm-clear', clearDialog).addEventListener('click', event => { void mutate(clearDialog, event.currentTarget, 'clear', {}); });
  for (const dialog of [levelDialog, clearDialog]) {
    dialog.addEventListener('click', event => { if (event.target.closest('[data-modal-dismiss]') && !mutating) dialog.close(); });
    dialog.addEventListener('cancel', event => { if (mutating) event.preventDefault(); });
  }
  function syncPane() {
    const shown = !pageAway && document.querySelector('.app')?.dataset.adminMode === 'true' &&
      !!pane.closest('[data-pane-panel="admin"].active') && !!pane.closest('[data-tab-panel="activity"].active');
    if (shown === active) return;
    active = shown;
    if (shown) { updateControls(); void load(); return; }
    ++generation; ++ticket; ++countTicket;
    reading?.abort();
    levelDialog.close(); clearDialog.close();
    rowsNode.replaceChildren(); support = []; total = 0; baseline = null; offset = 0; level = null; kind = ''; clearReady = false;
    find('table').hidden = true; find('empty').hidden = true;
    find('summary').textContent = '';
    find('dialog-feedback', levelDialog).textContent = '';
    find('dialog-feedback', clearDialog).textContent = '';
    find('clear-count', clearDialog).textContent = '';
    pane.querySelectorAll('[data-activity-filter]').forEach(button => button.setAttribute('aria-pressed', String(!button.dataset.activityFilter)));
    updateControls();
  }
  document.addEventListener('noesis:subtab', event => { if (event.detail?.scope === 'admin') syncPane(); });
  for (const event of ['noesis:pane', 'noesis:admin-enter', 'noesis:admin-exit']) document.addEventListener(event, syncPane);
  window.addEventListener('pagehide', () => { pageAway = true; syncPane(); });
  window.addEventListener('pageshow', () => { pageAway = false; syncPane(); });
  syncPane();
})();
