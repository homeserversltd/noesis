(() => {
  'use strict';
  const list = document.querySelector('[data-admin-drives-list]');
  const status = document.querySelector('[data-admin-drives-status]');
  if (!list || !status) return;
  const template = name => document.querySelector(`[data-${name}]`);
  const clone = name => template(name).content.firstElementChild.cloneNode(true);
  const text = (root, selector, value) => { const node = root.querySelector(selector); if (node) node.textContent = value == null || value === '' ? '—' : String(value); };
  const attendance = () => typeof window.noesisAttendanceHeaders === 'function' ? window.noesisAttendanceHeaders() : null;
  let census = null, selected = null, sheet = null, child = null, timer = null, active = false, busy = false, epoch = 0, request = 0;
  const path = row => `/dev/${row.name}`;
  const identity = row => `${row.name}\n${row.partition || ''}`;
  const validName = name => typeof name === 'string' && /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,128}$/.test(name);
  const bytes = value => {
    if (!Number.isFinite(value) || value < 0) return '—';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    let n = value, index = 0;
    while (n >= 1024 && index < units.length - 1) { n /= 1024; index++; }
    return `${index ? n.toFixed(1) : n} ${units[index]}`;
  };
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
  function closeDialog(dialog) { if (!dialog) return; scrub(dialog); if (dialog.open) dialog.close(); dialog.remove(); }
  function clearAll() { epoch++; clearTimeout(timer); timer = null; closeDialog(child); child = null; closeDialog(sheet); sheet = null; selected = null; }
  function openDialog(name) {
    const dialog = clone(name);
    document.body.append(dialog);
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-modal-dismiss]')) {
        if (dialog === sheet) clearAll(); else { closeDialog(dialog); if (child === dialog) child = null; }
      }
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (dialog === sheet) clearAll(); else { closeDialog(dialog); if (child === dialog) child = null; } });
    dialog.addEventListener('close', () => { scrub(dialog); if (dialog === sheet) { sheet = null; selected = null; epoch++; } if (dialog === child) child = null; dialog.remove(); });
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
    options.replaceChildren(); danger.replaceChildren();
    foot.hidden = true;
    note.hidden = !row || safeToErase(row);
    if (!row) { result('This drive is no longer present in the latest census.'); return; }
    text(sheet, '[data-drive-sheet-name]', title(row)); text(sheet, '[data-drive-sheet-subtitle]', subtitle(row));
    text(sheet, '[data-drive-sheet-role] .ui-status-mark__word', stateLabel(row));
    text(sheet, '[data-drive-location]', `Plugged into this HomeSI · ${String(row.transport || '').toLowerCase() === 'usb' ? 'USB' : 'internal'}`);
    for (const [key, value] of Object.entries({device: path(row), partition: row.partition, serial: row.serial, filesystem: row.fstype || row.foreign, encryption: row.encryption?.state, mount: row.mountpoint})) text(sheet, `[data-drive-fact="${key}"]`, value);
    const s = space(row), meter = sheet.querySelector('[data-drive-meter]');
    meter.hidden = !s;
    if (s) { meter.max = s.sizeBytes; meter.value = Math.min(s.usedBytes, s.sizeBytes); }
    const size = Number.isFinite(row.sizeBytes) && row.sizeBytes > 0 ? row.sizeBytes : s?.sizeBytes;
    text(sheet, '[data-drive-meta]', [row.model, size ? bytes(size) : null].filter(Boolean).join(' · '));
    text(sheet, '[data-drive-space]', s ? `${bytes(s.usedBytes)} used · ${bytes(s.availableBytes)} free of ${bytes(s.sizeBytes)}` : 'Space unavailable');
    if (busy || !active || !attendance() || !census || census.stale !== false || !validName(row.name)) return;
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
      if (s) { holder.hidden = false; holder.querySelector('meter').value = Math.min(100, s.usedBytes / s.sizeBytes * 100); text(holder, '[data-drive-card-space-text]', `${bytes(s.availableBytes)} free of ${bytes(s.sizeBytes)}`); }
      card.addEventListener('click', () => { if (!active || busy || !attendance()) return; clearAll(); selected = identity(row); sheet = openDialog('drive-sheet'); drawSheet(); renderHealth(row.lastHealth || null); if (census?.stale === true) timer = setTimeout(readCensus, 2500); });
      list.append(card);
    }
    drawSheet();
  }
  async function readCensus() {
    clearTimeout(timer); timer = null;
    const headers = attendance();
    if (!active || !headers) return false;
    const thisRequest = ++request;
    try {
      const response = await fetch('/api/v1/storage/disk/census', {headers, cache: 'no-store'});
      const data = await response.json();
      if (thisRequest !== request || !active || !attendance()) return false;
      if (!response.ok || data.ok !== true || !Array.isArray(data.devices)) throw new Error('unavailable');
      census = data;
      status.textContent = data.stale === true ? 'Updating drive information…' : data.stale === false ? 'Connected drives' : 'Drive freshness is unknown.';
      if (sheet) renderHealth(current()?.lastHealth || null);
      drawList();
      if (data.stale === true) timer = setTimeout(readCensus, 2500);
      return data.stale === false;
    } catch (_) {
      if (thisRequest !== request || !active) return false;
      census = null; list.replaceChildren(); status.textContent = 'Could not read connected drives. Try again.'; if (sheet) renderHealth(null); drawSheet(); return false;
    }
  }
  async function post(url, body) {
    const auth = attendance();
    if (!active || !auth) throw new Error('not attended');
    const response = await fetch(url, {method: 'POST', headers: {'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...auth}, body: JSON.stringify(body)});
    let data; try { data = await response.json(); } catch (_) { data = {}; }
    return {ok: response.ok && data.ok === true && data.converged !== false, data};
  }
  async function action(name, body) {
    const row = current(); if (!row || busy || !active) return;
    const token = epoch, startingCensus = census; busy = true; drawSheet(); result('Working…');
    let reply;
    try {
      const route = name === 'health' ? 'disk/health' : name === 'open' ? 'drive/add' : name === 'drive-eject' ? 'drive/remove' : `backup/drive/${name}`;
      reply = await post(`/api/v1/storage/${route}`, body);
      if (name === 'health' && reply.ok) {
        row.lastHealth = reply.data;
        if (census === startingCensus && census?.devices?.includes(row)) {
          // Do not let a census requested before this receipt overwrite it.
          request++;
          if (token === epoch) renderHealth(row.lastHealth);
          else if (active) await readCensus();
        } else {
          // A device name may have been reused: reread rather than copy across censuses.
          await readCensus();
          if (token === epoch && current()) renderHealth(current().lastHealth || null);
        }
        return;
      }
      if (token !== epoch) return;
      if (name === 'unlock' && reply.data.firstMissingSignal === 'backup-drive-passphrase-required') {
        result('A drive passphrase is required.'); openUnlock();
      } else result(reply.ok ? 'Request completed. Refreshing drive state.' : 'The request did not complete. Check the drive and try again.');
    } catch (_) { if (token === epoch) result('The request could not be completed.'); }
    finally { busy = false; if (name !== 'health') await readCensus(); if (token === epoch) drawSheet(); }
  }
  function openUnlock() {
    if (child) closeDialog(child);
    child = openDialog('drive-unlock-dialog');
    const dialog = child;
    dialog.querySelector('[data-drive-unlock-submit]').addEventListener('click', () => {
      const input = dialog.querySelector('[data-drive-unlock-phrase]');
      const phrase = input.value; input.value = '';
      if (!phrase) { text(dialog, '[data-drive-unlock-feedback]', 'Enter the drive passphrase.'); return; }
      const row = current(); if (!row) { closeDialog(dialog); return; }
      closeDialog(dialog); child = null;
      action('unlock', {device: path(row), passphrase: phrase});
    });
  }
  function confirmDanger(name) {
    const row = current(); if (!row || !safeToErase(row)) return;
    if (child) closeDialog(child);
    child = openDialog('drive-confirm-dialog');
    const dialog = child, selectedName = row.name, token = epoch;
    text(dialog, '[data-drive-confirm-prompt]', `Type ${selectedName} and enter the skeleton key to ${name === 'wipe' ? 'wipe this drive' : 'arm it as NAS backup'}. This erases data.`);
    dialog.querySelector('[data-drive-confirm-submit]').addEventListener('click', async () => {
      if (busy) return;
      const typed = dialog.querySelector('[data-drive-confirm-name]').value;
      const input = dialog.querySelector('[data-drive-confirm-phrase]');
      let phrase = input.value; input.value = '';
      if (typed !== selectedName || !phrase) { phrase = ''; text(dialog, '[data-drive-confirm-feedback]', 'Enter the exact device name and skeleton key.'); return; }
      busy = true; drawSheet(); text(dialog, '[data-drive-confirm-feedback]', 'Checking…');
      try {
        const verified = await post('/api/v1/storage/vault/skeleton/verify', {passphrase: phrase});
        if (token !== epoch || child !== dialog || !active) return;
        if (!verified.ok || verified.data.matched !== true) { text(dialog, '[data-drive-confirm-feedback]', 'Skeleton key did not match or could not be verified.'); return; }
        if (!await readCensus() || token !== epoch || child !== dialog || !current() || current().name !== selectedName || !safeToErase(current())) { text(dialog, '[data-drive-confirm-feedback]', 'Drive state changed or is unavailable; action cancelled.'); return; }
        const payload = name === 'format' ? {device: `/dev/${selectedName}`, confirmErase: true, skeletonPassphrase: phrase} : {device: `/dev/${selectedName}`};
        phrase = '';
        const reply = await post(`/api/v1/storage/${name === 'wipe' ? 'disk/wipe' : 'backup/drive/format'}`, payload);
        if (token === epoch) { closeDialog(dialog); child = null; result(reply.ok ? 'Request completed. Refreshing drive state.' : 'The request did not complete. Check the drive and try again.'); }
      } catch (_) { if (token === epoch) text(dialog, '[data-drive-confirm-feedback]', 'The request could not be completed.'); }
      finally { phrase = ''; busy = false; await readCensus(); if (token === epoch) drawSheet(); }
    });
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-drive-action]');
    if (!button || !sheet || !sheet.contains(button) || busy) return;
    const row = current(), name = button.dataset.driveAction;
    if (!row || !active || !attendance()) return;
    if (name === 'format' || name === 'wipe') confirmDanger(name);
    else if (name === 'health') action(name, {device: path(row)});
    else if (name === 'sync') action(name, {});
    else if (name === 'unlock' || name === 'eject' || name === 'open' || name === 'drive-eject') action(name, {device: path(row)});
  });
  document.addEventListener('noesis:subtab', event => {
    if (event.detail?.scope !== 'admin') return;
    active = event.detail.id === 'drives';
    if (active) readCensus(); else { request++; clearAll(); }
  });
  document.addEventListener('noesis:admin-exit', () => { active = false; request++; census = null; list.replaceChildren(); clearAll(); });
  window.addEventListener('pagehide', clearAll);
})();
