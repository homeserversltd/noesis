(() => {
  'use strict';
  const list = document.querySelector('[data-admin-drives-list]');
  const status = document.querySelector('[data-admin-drives-status]');
  const refreshButton = document.querySelector('[data-admin-drives-refresh]');
  if (!list || !status) return;
  const template = name => document.querySelector(`[data-${name}]`);
  const clone = name => template(name).content.firstElementChild.cloneNode(true);
  const text = (root, selector, value) => { const node = root.querySelector(selector); if (node) node.textContent = value == null || value === '' ? '—' : String(value); };
  const attendance = () => typeof window.noesisAttendanceHeaders === 'function' ? window.noesisAttendanceHeaders() : null;
  const {attendedReceipt, formatBytes, setLoading} = window.noesisClient;
  let censusRead = null, pageAway = false;
  let census = null, selected = null, sheet = null, child = null, timer = null, active = false, busy = false, busyAction = null, epoch = 0, request = 0;
  const path = row => `/dev/${row.name}`;
  const identity = row => `${row.name}\n${row.partition || ''}`;
  const validName = name => typeof name === 'string' && /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/.test(name);
  const space = row => {
    const s = row.space;
    return s && Number.isFinite(s.sizeBytes) && s.sizeBytes > 0 && Number.isFinite(s.usedBytes) && s.usedBytes >= 0 && Number.isFinite(s.availableBytes) && s.availableBytes >= 0 ? s : null;
  };
  const stateLabel = row => row.mountpoint ? 'Mounted' : row.encryption?.state === 'locked' ? 'Locked' : row.blank ? 'Blank' : row.foreign ? 'Has files' : 'Connected';
  const title = row => row.label || 'Unlabelled disk';
  const subtitle = row => `${row.name} · ${String(row.transport || '').toLowerCase() === 'usb' ? 'USB' : 'internal'}`;
  const current = () => census?.devices?.find(row => identity(row) === selected);
  function graph(row) {
    if (!census || census.stale !== false || !validName(row.name) || !Array.isArray(census.blockDevices) || !Array.isArray(census.relationships) || !Array.isArray(census.mounts)) return null;
    const blocks = census.blockDevices, roots = blocks.filter(b => b.type === 'disk' && (b.name === row.name || b.kname === row.name));
    if (roots.length !== 1) return null;
    const key = (a, b) => Number.isInteger(a) && a >= 0 && Number.isInteger(b) && b >= 0 ? `${a}:${b}` : null;
    const byKey = new Map();
    for (const block of blocks) { const k = key(block.major, block.minor); if (!k || byKey.has(k)) return null; byKey.set(k, block); }
    const found = new Set([key(roots[0].major, roots[0].minor)]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const edge of census.relationships) {
        const parent = key(edge.parentMajor, edge.parentMinor), next = key(edge.childMajor, edge.childMinor);
        if (!parent || !next || !byKey.has(parent) || !byKey.has(next)) return null;
        if (found.has(parent) && !found.has(next)) { found.add(next); changed = true; }
      }
    }
    return { found, byKey, key };
  }
  function safeToErase(row) {
    const g = graph(row);
    if (!g) return false;
    const siblings = census.devices.filter(item => item.name === row.name);
    if (!siblings.length || siblings.some(item => item.diskMounted !== false || item.mountpoint || item.encryption?.mapper)) return false;
    if (census.mounts.some(m => { const k = g.key(m.major, m.minor); return !k || g.found.has(k); })) return false;
    for (const k of g.found) {
      const b = g.byKey.get(k);
      if (!b || b.swap !== false || b.type === 'crypt' || b.type === 'dm' || String(b.kname || '').startsWith('dm-')) return false;
    }
    return true;
  }
  function backupRole(row) {
    const g = graph(row);
    if (!g) return false;
    return [...g.found].some(k => g.byKey.get(k)?.partlabel === 'homeserver-backup-nas');
  }
  function scrub(dialog) { if (dialog) dialog.querySelectorAll('input').forEach(input => { input.value = ''; }); }
  function closeDialog(dialog) {
    if (!dialog) return;
    scrub(dialog);
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
    dialog.remove();
  }
  function clearAll() { epoch++; clearTimeout(timer); timer = null; closeDialog(child); child = null; closeDialog(sheet); sheet = null; selected = null; }
  function openDialog(name) {
    const dialog = clone(name);
    document.body.append(dialog);
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-modal-dismiss]')) {
        if (dialog === sheet) clearAll(); else { closeDialog(dialog); if (child === dialog) child = null; }
      }
    });
    dialog.addEventListener('close', () => {
      scrub(dialog);
      window.CrownModalDismiss?.reset(dialog);
      if (dialog === sheet) { sheet = null; selected = null; epoch++; }
      if (dialog === child) child = null;
      dialog.remove();
    });
    dialog.showModal();
    return dialog;
  }
  function result(message) { if (!sheet) return; const node = sheet.querySelector('[data-drive-result]'); node.hidden = false; node.textContent = message; }
  function renderHealth(health) {
    if (!sheet) return;
    const mark = sheet.querySelector('[data-drive-health] .ui-status-mark');
    const rawHealth = health;
    const healthStatus = typeof rawHealth === 'string' ? rawHealth : rawHealth?.status;
    const [tone, word] = health == null ? ['idle', 'Not tested yet']
      : healthStatus === 'passed' ? ['good', 'Passed']
      : healthStatus === 'failed' ? ['stopped', 'Failed'] : ['idle', 'Unavailable'];
    mark.dataset.tone = tone;
    mark.querySelector('.ui-status-mark__word').textContent = word;
    const node = sheet.querySelector('[data-drive-result]');
    if (health == null || typeof rawHealth === 'string') { node.hidden = true; node.textContent = ''; return; }
    const number = (value, suffix = '') => Number.isFinite(value) ? `${value}${suffix}` : 'unknown';
    const checked = typeof health.checkedAt === 'string' ? new Date(health.checkedAt) : null;
    const when = checked && Number.isFinite(checked.getTime()) ? ` · Checked ${checked.toLocaleString()}` : '';
    result(`SMART: ${['passed', 'failed', 'unavailable'].includes(healthStatus) ? healthStatus : 'unavailable'} · Temperature: ${number(health.temperatureC, ' °C')} · Power-on hours: ${number(health.powerOnHours)} · Reallocated sectors: ${number(health.reallocatedSectors)} · I/O errors: ${number(health.ioErrorCount)}${when}`);
  }
  function addAction(container, name) { container.append(clone(`drive-button-${name}`)); }
  function addExplainedAction(container, name, title, description) {
    const row = clone('drive-action-row-template');
    text(row, '[data-drive-action-title]', title);
    text(row, '[data-drive-action-description]', description);
    addAction(row.querySelector('[data-drive-action-control]'), name);
    container.append(row);
  }
  function drawSheet() {
    if (!sheet) return;
    const row = current();
    const options = sheet.querySelector('[data-drive-options]'), danger = sheet.querySelector('[data-drive-danger-options]');
    const foot = options.closest('.ui-explained-actions');
    const note = sheet.querySelector('[data-drive-danger-note]');
    if (!row) {
      options.replaceChildren(); danger.replaceChildren(); foot.hidden = true;
      note.hidden = true;
      result('This drive is no longer present in the latest census.');
      return;
    }
    note.hidden = safeToErase(row);
    text(sheet, '[data-drive-sheet-name]', title(row)); text(sheet, '[data-drive-sheet-subtitle]', subtitle(row));
    text(sheet, '[data-drive-sheet-role] .ui-status-mark__word', stateLabel(row));
    text(sheet, '[data-drive-location]', `Plugged into this HomeSI · ${String(row.transport || '').toLowerCase() === 'usb' ? 'USB' : 'internal'}`);
    for (const [key, value] of Object.entries({device: path(row), partition: row.partition, serial: row.serial, filesystem: row.fstype || row.foreign, encryption: row.encryption?.state, mount: row.mountpoint})) text(sheet, `[data-drive-fact="${key}"]`, value);
    const s = space(row), meter = sheet.querySelector('[data-drive-meter]');
    meter.hidden = !s;
    if (s) { meter.max = s.sizeBytes; meter.value = Math.min(s.usedBytes, s.sizeBytes); }
    const size = Number.isFinite(row.sizeBytes) && row.sizeBytes > 0 ? row.sizeBytes : s?.sizeBytes;
    text(sheet, '[data-drive-meta]', [row.model, size ? formatBytes(size) : null].filter(Boolean).join(' · '));
    text(sheet, '[data-drive-space]', s ? `${formatBytes(s.usedBytes)} used · ${formatBytes(s.availableBytes)} free of ${formatBytes(s.sizeBytes)}` : 'Space unavailable');
    if (busy) {
      sheet.querySelectorAll('[data-drive-action]').forEach(button => {
        const loading = button.dataset.driveAction === busyAction;
        button.disabled = true;
        button.classList.toggle('ui-button--loading', loading);
        if (loading) button.setAttribute('aria-busy', 'true');
        else button.removeAttribute('aria-busy');
      });
      return;
    }
    options.replaceChildren(); danger.replaceChildren();
    foot.hidden = true;
    if (!active || !census || census.stale !== false || !validName(row.name)) return;
    addAction(danger, 'health');
    if (backupRole(row)) {
      if (!row.mountpoint) addExplainedAction(options, 'unlock', 'Unlock this backup drive', 'Unlocks and reconnects this drive so your HomeServer can save copies to it.');
      else {
        addExplainedAction(options, 'eject', 'Unplug without losing files', 'Finishes saving and disconnects this drive cleanly so you can pull the cable without corrupting files.');
        addExplainedAction(options, 'sync', 'Send a fresh copy now', 'Copies new and changed files to this drive right now instead of waiting for the next schedule.');
      }
    } else if (graph(row)) {
      if (!row.mountpoint && !row.blank && row.fstype && row.encryption?.state !== 'locked') addExplainedAction(options, 'open', 'Browse files on this drive', 'Makes the files on this drive available to open and copy.');
      if (typeof row.mountpoint === 'string' && row.mountpoint.startsWith('/mnt/') && row.mountpoint !== '/mnt/nas' && row.mountpoint !== '/mnt/nas_backup') addExplainedAction(options, 'drive-eject', 'Unplug without losing files', 'Finishes saving and disconnects this drive cleanly so you can pull the cable without corrupting files.');
    }
    if (safeToErase(row)) { addAction(danger, 'format'); addAction(danger, 'wipe'); }
    foot.hidden = options.childElementCount === 0;
  }
  function drawList() {
    list.replaceChildren();
    if (!census?.devices?.length) { list.append(clone('drive-empty-template')); drawSheet(); return; }
    for (const row of census.devices) {
      if (!validName(row.name)) continue;
      const card = clone('drive-card-template');
      text(card, '[data-drive-card-label]', title(row)); text(card, '[data-drive-card-device]', subtitle(row)); text(card, '[data-drive-card-status]', stateLabel(row));
      const s = space(row), holder = card.querySelector('[data-drive-card-space]');
      if (s) { holder.hidden = false; holder.querySelector('meter').value = Math.min(100, s.usedBytes / s.sizeBytes * 100); text(holder, '[data-drive-card-space-text]', `${formatBytes(s.availableBytes)} free of ${formatBytes(s.sizeBytes)}`); }
      card.addEventListener('click', () => { if (!active || busy) return; clearAll(); selected = identity(row); sheet = openDialog('drive-sheet'); drawSheet(); renderHealth(row.lastHealth || null); if (!document.hidden && census?.stale === true) timer = setTimeout(readCensus, 2500); });
      list.append(card);
    }
    drawSheet();
  }
  function pauseCensus() {
    clearTimeout(timer); timer = null;
    censusRead?.abort(); censusRead = null;
    request++;
    setLoading(refreshButton, false);
  }
  async function readCensus() {
    pauseCensus();
    if (!active || document.hidden) return false;
    const controller = censusRead = new AbortController();
    const thisRequest = ++request;
    setLoading(refreshButton, true);
    try {
      let headers = attendance();
      if (!headers && typeof window.noesisRequestAttendance === 'function') {
        if (!await window.noesisRequestAttendance()) return false;
        headers = attendance();
      }
      if (!headers || thisRequest !== request || !active) return false;
      const response = await fetch('/api/v1/storage/disk/census', {headers, cache: 'no-store', signal: controller.signal});
      const data = await response.json();
      if (thisRequest !== request || !active || !attendance()) return false;
      if (!response.ok || data.ok !== true || !Array.isArray(data.devices)) throw new Error('unavailable');
      census = data;
      status.textContent = data.stale === true ? 'Updating drive information…' : data.stale === false ? '' : 'Drive freshness is unknown.';
      if (sheet) renderHealth(current()?.lastHealth || null);
      drawList();
      if (data.stale === true) timer = setTimeout(readCensus, 2500);
      return data.stale === false;
    } catch (_) {
      if (thisRequest !== request || !active) return false;
      census = null; list.replaceChildren(); status.textContent = 'Could not read connected drives. Try again.'; if (sheet) renderHealth(null); drawSheet(); return false;
    } finally {
      if (censusRead === controller) { censusRead = null; setLoading(refreshButton, false); }
    }
  }
  async function post(url, body) {
    if (!active) throw new Error('not active');
    const {response, receipt, lapsed} = await attendedReceipt(url, body);
    const data = receipt ?? {};
    return {ok: response.ok && data.ok === true && data.converged !== false, data, lapsed};
  }
  const actionCopy = {
    health: ['Checking drive health…', 'Drive health check finished.'],
    unlock: ['Unlocking the drive…', 'Drive unlocked.'],
    eject: ['Ejecting the drive…', 'Drive ejected.'],
    'drive-eject': ['Ejecting the drive…', 'Drive ejected.'],
    open: ['Opening the drive…', 'Drive opened.'],
    sync: ['Starting backup drive sync…', 'Backup drive sync request accepted.'],
    format: ['Formatting the backup drive…', 'Backup drive formatted.'],
    wipe: ['Wiping the drive…', 'Drive wiped.'],
  };
  async function action(name, body, unlockDialog = null) {
    const row = current(); if (!row || busy || !active) return;
    const token = epoch, startingCensus = census;
    busy = true; busyAction = name; drawSheet(); result('Working…');
    window.showNoesisToast(actionCopy[name][0], 'info');
    const unlockSubmit = unlockDialog?.querySelector('[data-drive-unlock-submit]');
    if (unlockDialog) setLoading(unlockSubmit, true);
    let reply;
    try {
      const route = name === 'health' ? 'disk/health' : name === 'open' ? 'drive/add' : name === 'drive-eject' ? 'drive/remove' : `backup/drive/${name}`;
      reply = await post(`/api/v1/storage/${route}`, body);
      if (token !== epoch) return;
      if (unlockDialog) {
        if (child !== unlockDialog || !unlockDialog.open) return;
        const input = unlockDialog.querySelector('[data-drive-unlock-phrase]');
        const feedback = unlockDialog.querySelector('[data-drive-unlock-feedback]');
        const signal = reply.data.first_missing_signal;
        if (reply.ok) {
          closeDialog(unlockDialog); child = null;
          result('Request completed. Refreshing drive state.');
          window.showNoesisToast(actionCopy[name][1], 'success');
        } else {
          feedback.textContent = reply.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
            : signal === 'backup-drive-passphrase-wrong' ? 'That password did not unlock this drive.'
              : signal === 'backup-drive-passphrase-required' ? 'Enter the drive passphrase.'
                : 'The drive could not be unlocked. Try again.';
          window.showNoesisToast(feedback.textContent, 'error');
          input.focus();
        }
        return;
      }
      if (name === 'health' && reply.ok) {
        const status = reply.data.status;
        window.showNoesisToast(status === 'passed' ? actionCopy.health[1] :
          status === 'failed' ? 'The drive failed its SMART health check.' : 'The SMART result was unavailable.',
          status === 'passed' ? 'success' : 'error');
        row.lastHealth = reply.data;
        if (census === startingCensus && census?.devices?.includes(row)) {
          // Do not let a census requested before this receipt overwrite it.
          pauseCensus();
          if (token === epoch) renderHealth(row.lastHealth);
          else if (active) await readCensus();
        } else {
          // A device name may have been reused: reread rather than copy across censuses.
          await readCensus();
          if (token === epoch && current()) renderHealth(current().lastHealth || null);
        }
        return;
      }
      if (name === 'unlock' && reply.data.first_missing_signal === 'backup-drive-passphrase-required') {
        result('A drive passphrase is required.'); openUnlock();
        window.showNoesisToast('Enter the drive passphrase to unlock it.', 'info');
      } else {
        const failure = reply.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
          : 'The request did not complete. Check the drive and try again.';
        result(reply.ok ? 'Request completed. Refreshing drive state.' : failure);
        window.showNoesisToast(reply.ok ? actionCopy[name][1] : failure, reply.ok ? 'success' : 'error');
      }
    } catch (_) {
      if (token === epoch) {
        const message = 'The drive request could not be completed.';
        result(message);
        window.showNoesisToast(message, 'error');
      }
    }
    finally {
      busy = false; busyAction = null;
      if (unlockDialog?.open) setLoading(unlockSubmit, false);
      if (name !== 'health') await readCensus();
      if (token === epoch) drawSheet();
    }
  }
  function openUnlock() {
    if (child) closeDialog(child);
    child = openDialog('drive-unlock-dialog');
    const dialog = child;
    const input = dialog.querySelector('[data-drive-unlock-phrase]');
    const submit = dialog.querySelector('[data-drive-unlock-submit]');
    async function unlock() {
      if (busy) return;
      let phrase = input.value;
      input.value = '';
      if (!phrase) {
        text(dialog, '[data-drive-unlock-feedback]', 'Enter the drive passphrase.');
        window.showNoesisToast('Enter the drive passphrase.', 'error');
        input.focus();
        phrase = '';
        return;
      }
      const row = current();
      if (!row) { phrase = ''; closeDialog(dialog); return; }
      text(dialog, '[data-drive-unlock-feedback]', 'Unlocking…');
      try { await action('unlock', {device: path(row), passphrase: phrase}, dialog); }
      finally { phrase = ''; input.value = ''; }
    }
    submit.addEventListener('click', unlock);
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.target === input) {
        event.preventDefault(); void unlock();
      }
    });
    input.focus();
  }
  function confirmDanger(name) {
    const row = current(); if (!row || !safeToErase(row)) return;
    if (child) closeDialog(child);
    child = openDialog('drive-confirm-dialog');
    const dialog = child, selectedName = row.name, token = epoch;
    text(dialog, '[data-drive-confirm-target]', `Target: /dev/${selectedName} — ${name === 'wipe' ? 'ALL data will be wiped and cannot be recovered.' : 'ALL data will be erased to prepare this drive as backup.'}`);
    text(dialog, '[data-drive-confirm-prompt]', `Type ${selectedName} and enter the Appliance Skeleton Key to ${name === 'wipe' ? 'wipe this drive' : 'arm it as NAS backup'}. This erases data.`);
    const submit = dialog.querySelector('[data-drive-confirm-submit]');
    async function confirm() {
      if (busy) return;
      const typed = dialog.querySelector('[data-drive-confirm-name]').value;
      const input = dialog.querySelector('[data-drive-confirm-phrase]');
      let phrase = input.value; input.value = '';
      if (typed !== selectedName || !phrase) {
        phrase = '';
        text(dialog, '[data-drive-confirm-feedback]', 'Enter the exact device name and Appliance Skeleton Key.');
        window.showNoesisToast('Enter the exact device name and Appliance Skeleton Key.', 'error');
        if (typed !== selectedName) dialog.querySelector('[data-drive-confirm-name]').focus(); else input.focus();
        return;
      }
      busy = true; busyAction = name; drawSheet(); setLoading(submit, true); dialog.setAttribute('aria-busy', 'true');
      text(dialog, '[data-drive-confirm-feedback]', 'Checking…');
      window.showNoesisToast('Checking the drive and key…', 'info');
      try {
        const verified = await post('/api/v1/storage/vault/skeleton/verify', {passphrase: phrase});
        if (token !== epoch || child !== dialog || !active) return;
        if (!verified.ok || verified.data.matched !== true) {
          text(dialog, '[data-drive-confirm-feedback]', verified.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
            : 'The Appliance Skeleton Key did not match or could not be verified.');
            window.showNoesisToast('Could not verify the Appliance Skeleton Key.', 'error');
          input.focus();
          return;
        }
        if (!await readCensus() || token !== epoch || child !== dialog || !current() || current().name !== selectedName || !safeToErase(current())) {
          text(dialog, '[data-drive-confirm-feedback]', 'Drive state changed or is unavailable; action cancelled.');
          if (token === epoch && child === dialog && dialog.open) window.showNoesisToast('Drive state changed or is unavailable. No erase request was sent.', 'error');
          return;
        }
        const payload = name === 'format' ? {device: `/dev/${selectedName}`, confirmErase: true, skeletonPassphrase: phrase}
          : {device: `/dev/${selectedName}`};
        window.showNoesisToast(actionCopy[name][0], 'info');
        const reply = await post(`/api/v1/storage/${name === 'wipe' ? 'disk/wipe' : 'backup/drive/format'}`, payload);
        if (token === epoch && child === dialog && dialog.open) {
          if (reply.ok) {
            closeDialog(dialog); child = null; result('Request completed. Refreshing drive state.');
            window.showNoesisToast(actionCopy[name][1], 'success');
          } else {
            const message = reply.lapsed ? 'Your Admin Mode session could not be renewed. Try again.'
              : 'The request did not complete. Check the drive and try again.';
            text(dialog, '[data-drive-confirm-feedback]', message);
            window.showNoesisToast(message, 'error');
          }
        }
      } catch (_) {
        if (token === epoch && child === dialog && dialog.open) {
          const message = 'The drive request could not be completed.';
          text(dialog, '[data-drive-confirm-feedback]', message);
          window.showNoesisToast(message, 'error');
        }
      }
      finally {
        phrase = ''; input.value = '';
        busy = false; busyAction = null;
        setLoading(submit, false);
        if (dialog.open) dialog.removeAttribute('aria-busy');
        await readCensus();
        if (token === epoch) drawSheet();
      }
    }
    submit.addEventListener('click', confirm);
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.repeat && !event.isComposing &&
          (event.target.matches('[data-drive-confirm-name]') || event.target.matches('[data-drive-confirm-phrase]'))) {
        event.preventDefault(); void confirm();
      }
    });
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-drive-action]');
    if (!button || !sheet || !sheet.contains(button) || busy) return;
    const row = current(), name = button.dataset.driveAction;
    if (!row || !active) return;
    if (name === 'format' || name === 'wipe') confirmDanger(name);
    else if (name === 'health') action(name, {device: path(row)});
    else if (name === 'sync') action(name, {});
    else if (name === 'unlock' || name === 'eject' || name === 'open' || name === 'drive-eject') action(name, {device: path(row)});
  });
  refreshButton?.addEventListener('click', () => { if (active) void readCensus(); });
  function syncPane() {
    const shown = !pageAway && document.querySelector('.app')?.dataset.adminMode === 'true' &&
      !!list.closest('[data-pane-panel="admin"].active') && !!list.closest('[data-tab-panel="drives"].active');
    if (shown === active) return;
    active = shown;
    if (active) void readCensus();
    else { pauseCensus(); clearAll(); }
  }
  document.addEventListener('noesis:subtab', event => { if (event.detail?.scope === 'admin') syncPane(); });
  document.addEventListener('noesis:pane', syncPane);
  document.addEventListener('noesis:admin-exit', () => { syncPane(); census = null; list.replaceChildren(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseCensus();
    else if (active) void readCensus();
  });
  window.addEventListener('pagehide', () => { pageAway = true; syncPane(); });
  window.addEventListener('pageshow', () => { pageAway = false; syncPane(); });
})();
