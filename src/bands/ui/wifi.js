(() => {
  'use strict';
  const {attendedPost, disableSwitch, setLoading} = window.noesisClient;
  const app = document.querySelector('.app'), open = document.querySelector('[data-wifi-open]');
  const dialog = document.getElementById('noesis-wifi-dialog'), q = s => dialog.querySelector(s);
  const rows = q('[data-wifi-rows]'), scanList = q('[data-wifi-scan-list]'), savedList = q('[data-wifi-saved-list]');
  const savedStatus = q('[data-wifi-saved-status]');
  const feedback = q('[data-wifi-feedback]'), join = q('[data-wifi-join-form]'), password = q('[data-wifi-password]');
  const rescanButton = q('[data-wifi-rescan]'), joinSubmit = q('[data-wifi-join-submit]');
  const admin = () => app.dataset.adminMode === 'true';
  let epoch = 0, busy = false, activeButton = null, ethernetConnected = false, active = null, statusKnown = false, selected = null;
  const current = turn => admin() && dialog.open && turn === epoch;
  const entries = value => Array.isArray(value?.result?.entries) ? value.result.entries : [];
  function syncActionControls() {
    const buttons = [rescanButton, joinSubmit, ...dialog.querySelectorAll('[data-wifi-net-action]')];
    for (const button of buttons) {
      setLoading(button, busy && button === activeButton, busy);
    }
  }
  function clearJoin() { password.value = ''; selected = null; join.hidden = true; q('[data-wifi-join-name]').textContent = ''; }
  async function request(path, payload) {
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) throw new Error('admin ended');
    const response = payload === undefined
      ? await fetch(path, {cache: 'no-store', redirect: 'error', headers: attendance})
      : await attendedPost(path, payload, {redirect: 'error'});
    const value = await response.json();
    if (!response.ok || value?.ok === false || value?.converged === false) throw new Error('request failed');
    return value;
  }
  async function readRadio() {
    const value = await request('/wifi/radio');
    if (typeof value?.present !== 'boolean' || typeof value.enabled !== 'boolean') throw new Error('invalid posture');
    return value;
  }
  async function refreshVisibility() {
    const turn = epoch;
    try { const value = await readRadio(); if (turn === epoch && admin()) { ethernetConnected = value.ethernet_connected === true; open.hidden = !value.present; } }
    catch (_) { if (turn === epoch) { ethernetConnected = false; open.hidden = true; } }
  }
  function drawRadios(value) {
    rows.replaceChildren();
    const radios = Array.isArray(value.radios) ? value.radios : [{device:null, enabled:value.enabled}];
    for (const radio of radios) {
      if (!radio || typeof radio.enabled !== 'boolean') continue;
      const row = q('template[data-wifi-row]').content.cloneNode(true), toggle = row.querySelector('[data-wifi-switch]');
      const device = radio.device || (radios.length === 1 ? value.device : null);
      const hardware = radio.product && device ? `${radio.product} (${device})` : radio.product || device;
      row.querySelector('.ui-switch__label').textContent = radios.length > 1 && hardware ? hardware : 'Wi-Fi';
      if (hardware) toggle.closest('.ui-switch').title = hardware;
      toggle.checked = radio.enabled; disableSwitch(toggle, false);
      toggle.addEventListener('change', () => {
        const enabled = toggle.checked; toggle.checked = radio.enabled;
        const body = {enabled}; if (typeof radio.device === 'string' && radio.device) body.device = radio.device;
        void perform('/wifi/radio', body, !enabled);
      });
      rows.append(row);
    }
  }
  function drawStatus(value) {
    statusKnown = Array.isArray(value?.result?.entries);
    const wifi = entries(value).find(row => Array.isArray(row) && typeof row[2] === 'string' && /^(wifi|wi-fi|802-11-wireless)$/i.test(row[2]));
    active = wifi ? {name:wifi[0], uuid:wifi[1], device:wifi[3]} : null;
    q('[data-wifi-active-summary]').textContent = !statusKnown ? 'Connection status unavailable.' : active ? `Connected: ${active.name}` : 'Not connected to Wi-Fi.';
  }
  function makeRow(template, name, detail, action, label) {
    const row = q(template).content.firstElementChild.cloneNode(true);
    row.classList.add('noesis-wifi-net-row'); row.querySelector('[data-wifi-net-name]').textContent = name;
    row.querySelector('[data-wifi-net-detail]').textContent = detail;
    const button = row.querySelector('[data-wifi-net-action]'); button.textContent = label; button.addEventListener('click', () => action(button));
    return row;
  }
  function signalPercent(raw) {
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return -1;
    const signal = Number(raw);
    return Number.isFinite(signal) && signal >= 0 && signal <= 100 ? signal : -1;
  }
  function signalLabel(signal) {
    if (signal < 0) return 'Unknown';
    const strength = signal >= 75 ? 'Strong' : signal >= 50 ? 'Good' : signal >= 25 ? 'Fair' : 'Weak';
    return `${strength} (${signal}%)`;
  }
  function drawScan(value) {
    const strongest = new Map();
    for (const row of entries(value)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim()) continue;
      const signal = signalPercent(row[2]);
      if (!strongest.has(row[0]) || signal > strongest.get(row[0]).signal) strongest.set(row[0], {row, signal});
    }
    scanList.replaceChildren();
    for (const {row, signal} of strongest.values()) {
      const [ssid, security] = row, connected = active?.name === ssid;
      const secured = typeof security === 'string' && !['', '--', 'none', 'open'].includes(security.trim().toLowerCase());
      const item = makeRow('template[data-wifi-scan-row]', ssid, `${security || 'Open'} · ${signalLabel(signal)}`, button => {
        if (connected) { if (active?.device) void perform('/wifi/disconnect', {interface:active.device}, true, button); }
        else if (!secured) void perform('/wifi/connect', {ssid}, false, button);
        else { clearJoin(); selected = ssid; join.hidden = false; q('[data-wifi-join-name]').textContent = `Join ${ssid}`; password.focus(); }
      }, connected ? 'Disconnect' : 'Connect');
      if (connected) item.querySelector('[data-wifi-net-name]').after(q('template[data-wifi-connected-badge]').content.cloneNode(true));
      scanList.append(item);
    }
    syncActionControls();
  }
  function drawSaved(value) {
    savedList.replaceChildren();
    for (const entry of entries(value)) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string' || !entry[1]) continue;
      const [name, uuid, type] = entry;
      savedList.append(makeRow('template[data-wifi-saved-row]', name, type || '', button => {
        void perform('/wifi/forget', {uuid}, false, button);
      }, 'Forget'));
    }
    const list = value?.result?.entries;
    savedStatus.hidden = savedList.children.length > 0;
    savedStatus.textContent = savedStatus.hidden ? '' : Array.isArray(list) && list.length === 0
      ? 'No saved networks yet.' : 'Saved networks are unavailable.';
    syncActionControls();
  }
  async function load(turn, trigger = null, rescan = false) {
    const ownsBusy = trigger !== null && !busy;
    if (ownsBusy) { busy = true; activeButton = trigger; syncActionControls(); }
    if (rescan) window.showNoesisToast('Scanning for Wi-Fi networks…', 'info');
    try {
      try {
        const value = await readRadio(); if (!current(turn)) return;
        ethernetConnected = value.ethernet_connected === true; open.hidden = !value.present; drawRadios(value);
        const status = request('/wifi/status').catch(() => null), saved = request('/wifi/saved').catch(() => null);
        const visible = value.enabled ? request('/wifi/scan', {}).catch(() => null) : Promise.resolve(null);
        const [s, v, n] = await Promise.all([status, saved, visible]);
        if (!current(turn)) return;
        drawStatus(s); drawSaved(v); drawScan(n);
        if (value.enabled && !Array.isArray(n?.result?.entries)) feedback.textContent = 'Networks could not be scanned.';
        if (rescan) {
          const scanned = value.enabled && Array.isArray(n?.result?.entries);
          window.showNoesisToast(scanned ? 'Wi-Fi scan finished.' : 'Could not scan for Wi-Fi networks.', scanned ? 'success' : 'error');
        }
      } catch (_) {
        if (current(turn)) {
          ethernetConnected = false; feedback.textContent = 'Wi-Fi is unavailable.';
          if (rescan) window.showNoesisToast(feedback.textContent, 'error');
        }
      }
    } finally {
      if (ownsBusy) { busy = false; activeButton = null; syncActionControls(); }
    }
  }
  async function perform(path, body, dangerous, button = null) {
    if (!admin() || !dialog.open || busy) return;
    busy = true; activeButton = button; syncActionControls(); const turn = epoch;
    try {
      if (path === '/wifi/forget') {
        let status;
        try { status = await request('/wifi/status'); } catch (_) { status = null; }
        if (!current(turn)) return;
        const list = status?.result?.entries;
        if (!Array.isArray(list) || list.some(row => !Array.isArray(row) || typeof row[1] !== 'string' || typeof row[2] !== 'string')) {
          feedback.textContent = 'Connection status unavailable. Check the connection before forgetting a network.';
          window.showNoesisToast(feedback.textContent, 'error');
          return;
        }
        dangerous = list.some(row => /^(wifi|wi-fi|802-11-wireless)$/i.test(row[2]) && row[1] === body.uuid);
      }
      if (dangerous) {
        try { const value = await readRadio(); ethernetConnected = value.ethernet_connected === true; } catch (_) { ethernetConnected = false; }
        if (!current(turn)) return;
        if (ethernetConnected !== true && !await window.noesisConfirm('No Ethernet link is detected. Proceeding will disconnect this HomeSI until Ethernet is plugged in.', 'Continue')) return;
      }
      if (!current(turn)) return;
      feedback.textContent = 'Working…';
      const pending = request(path, body); if (path === '/wifi/connect') { body.password = ''; clearJoin(); }
      await pending;
      if (current(turn)) {
        const message = {
          '/wifi/radio': body.enabled ? 'Wi-Fi turned on.' : 'Wi-Fi turned off.',
          '/wifi/connect': 'Wi-Fi connection request accepted.',
          '/wifi/disconnect': 'Wi-Fi disconnected.',
          '/wifi/forget': 'Wi-Fi network forgotten.',
        }[path];
        window.showNoesisToast(message, 'success');
        feedback.textContent = '';
        await load(turn);
      }
    } catch (_) {
      if (current(turn)) {
        feedback.textContent = 'Wi-Fi change could not be confirmed. Check the connection before retrying.';
        window.showNoesisToast(feedback.textContent, 'error');
      }
    }
    finally { busy = false; activeButton = null; syncActionControls(); }
  }
  open.querySelector('button').addEventListener('click', () => {
    if (!admin() || dialog.open || busy) return;
    const turn = ++epoch; feedback.textContent = ''; clearJoin(); dialog.showModal(); void load(turn, rescanButton);
  });
  rescanButton.addEventListener('click', () => { if (!busy && dialog.open) void load(epoch, rescanButton, true); });
  q('[data-wifi-join-cancel]').addEventListener('click', clearJoin);
  joinSubmit.addEventListener('click', () => { if (selected) void perform('/wifi/connect', {ssid:selected, password:password.value}, false, joinSubmit); });
  function close() {
    ++epoch;
    clearJoin();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }
  dialog.addEventListener('click', event => { if (event.target.closest('[data-modal-dismiss]')) close(); });
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      clearJoin();
      ++epoch;
      window.CrownModalDismiss?.reset(dialog);
    }
  });
  document.addEventListener('noesis:admin-exit', () => { close(); open.hidden = true; ethernetConnected = false; });
  document.addEventListener('noesis:subtab', event => { if (event.detail.scope === 'admin' && event.detail.id === 'system' && admin()) void refreshVisibility(); });
  document.addEventListener('noesis:admin-enter', refreshVisibility);
  window.addEventListener('pagehide', close);
})();
