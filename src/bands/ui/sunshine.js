(() => {
  const dialog = document.getElementById('noesis-sunshine-dialog');
  const opener = document.querySelector('[data-sunshine-open]');
  if (!dialog || !opener) return;
  const q = selector => dialog.querySelector(selector);
  const status = q('[data-sunshine-state] p'), waiting = q('[data-sunshine-waiting] p');
  const feedback = q('[role="status"] p');
  const unlock = q('[data-sunshine-unlock]'), password = q('[data-sunshine-password]');
  const pin = q('[data-sunshine-pin]'), name = q('[data-sunshine-name]');
  const choices = q('[data-sunshine-choices]'), select = q('[data-sunshine-select]');
  const devices = q('[data-sunshine-devices]'), template = q('[data-sunshine-client]');
  const empty = q('[data-sunshine-empty]'), pairButton = q('[data-sunshine-pair]');
  const rows = new Map();
  const noPending = 'Open Moonlight on your TV or device and select this HomeSI first so a pairing request is waiting.';
  const messages = {
    'sunshine-no-pending-pairing': noPending,
    'sunshine-multiple-pending-pairings': 'Choose the Moonlight request you want to pair.',
    'sunshine-pin-invalid': 'Enter the four digits shown in Moonlight.',
    'sunshine-auth-required': 'Enter your current Appliance Password to see Moonlight requests and paired devices.',
    'sunshine-pair-rejected': 'Moonlight did not accept the pairing. Check the code and try again.',
    'sunshine-unpair-rejected': 'Sunshine could not unpair that device. Check the device list before trying again.',
    'sunshine-service-inactive': 'Sunshine is stopped. Start it on your HomeSI to use Remote Desktop.',
    'noesis-admin-attendance-required': 'Admin Mode has expired. Leave Admin Mode, then enter it again to continue.',
  };
  const unavailable = 'Could not reach Sunshine. Try again in a moment.';
  let timer = null, statusRead = null, generation = 0, busy = false;
  let override = '', pending = [], ready = false, lapsed = false;
  const active = () => dialog.open && !dialog.hidden && !document.hidden;
  const current = turn => active() && turn === generation;
  const message = signal => Object.hasOwn(messages, signal) ? messages[signal] : unavailable;
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  function syncControls() {
    pairButton.disabled = !ready || busy;
    for (const row of rows.values()) row.button.disabled = !ready || busy;
  }

  function renderPending(ids) {
    if (ids.length !== pending.length || ids.some((id, i) => id !== pending[i])) {
      const previous = select.value;
      select.replaceChildren(new Option('Choose a request', ''), ...ids.map((id, index) => new Option(`Request ${index + 1}`, id)));
      select.value = ids.length === 1 ? ids[0] : ids.includes(previous) ? previous : '';
      pending = ids;
    }
    choices.hidden = ids.length < 2;
  }

  function renderDevices(clients) {
    const incoming = new Set(clients.map(client => client.uuid));
    for (const [id, row] of rows) {
      if (!incoming.has(id)) { row.element.remove(); rows.delete(id); }
    }
    for (const client of clients) {
      let row = rows.get(client.uuid);
      if (!row) {
        const element = template.content.firstElementChild.cloneNode(true);
        const button = element.querySelector('[data-sunshine-unpair]');
        button.addEventListener('click', () => void act('unpair', {uuid: client.uuid}));
        row = {element, button, name: element.querySelector('[data-sunshine-client-name]')};
        rows.set(client.uuid, row);
        devices.append(element);
      }
      text(row.name, client.name);
      row.button.setAttribute('aria-label', `Unpair ${client.name}`);
    }
  }

  function clearReadout() {
    ready = false;
    renderPending([]);
    renderDevices([]);
    empty.hidden = true;
    syncControls();
  }

  function pause() {
    generation++;
    clearInterval(timer);
    timer = null;
    statusRead?.abort();
    statusRead = null;
    override = '';
    password.value = '';
    pin.value = '';
    unlock.hidden = true;
    clearReadout();
  }

  function close() {
    pause();
    if (dialog.open) dialog.close();
    window.CrownModalDismiss?.reset(dialog);
  }

  function attendanceLost() {
    lapsed = true;
    pause();
    text(status, 'Status unavailable');
    text(waiting, 'Waiting requests unavailable');
    text(feedback, message('noesis-admin-attendance-required'));
  }

  async function send(action, body, signal) {
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return {lapsed: true};
    const response = await fetch(`/sunshine/${action}`, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal,
      headers: {'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendance}, body,
    });
    const receipt = await response.json().catch(() => null);
    return {ok: response.ok && receipt?.ok === true, receipt,
      signal: receipt?.first_missing_signal ?? receipt?.signal,
      lapsed: window.noesisIsAttendanceLapsed(response.status, receipt)};
  }

  function requirePassword() {
    override = '';
    clearReadout();
    unlock.hidden = false;
  }

  async function refresh() {
    if (!active() || lapsed || statusRead || busy) return;
    const turn = generation, request = new AbortController();
    statusRead = request;
    try {
      const result = await send('status', JSON.stringify(override ? {password: override} : {}), request.signal);
      if (!current(turn) || request.signal.aborted) return;
      if (result.lapsed) return attendanceLost();
      text(status, typeof result.receipt?.running === 'boolean' ? (result.receipt.running ? 'Running' : 'Stopped') : 'Status unavailable');
      if (!result.ok) {
        clearReadout();
        text(waiting, 'Waiting requests unavailable');
        if (result.signal === 'sunshine-auth-required') requirePassword();
        text(feedback, message(result.signal));
        return;
      }
      if (!unlock.hidden) {
        password.value = '';
        text(feedback, '');
      }
      unlock.hidden = true;
      const requests = result.receipt.pending_pairings;
      const clients = result.receipt.paired_clients;
      const count = requests.length;
      renderPending(requests.map(row => row.id));
      renderDevices(clients);
      text(waiting, `${count} Moonlight pairing ${count === 1 ? 'request' : 'requests'} waiting`);
      empty.hidden = clients.length !== 0;
      ready = result.receipt.running;
      syncControls();
    } catch (_) {
      if (current(turn) && !request.signal.aborted) {
        clearReadout();
        text(status, 'Status unavailable');
        text(waiting, 'Waiting requests unavailable');
        text(feedback, unavailable);
      }
    } finally {
      if (statusRead === request) statusRead = null;
    }
  }

  async function act(action, payload) {
    if (!active() || busy || !ready || lapsed) return;
    const turn = generation;
    let body = JSON.stringify(override ? {...payload, password: override} : payload);
    // Override lives only in this visible dialog's memory. Never clone the credential fields into markup.
    payload = null;
    pin.value = '';
    password.value = '';
    statusRead?.abort();
    statusRead = null;
    busy = true;
    syncControls();
    text(feedback, action === 'pair' ? 'Pairing…' : 'Unpairing…');
    try {
      const result = await send(action, body);
      if (!current(turn)) return;
      if (result.lapsed) return attendanceLost();
      if (result.signal === 'sunshine-auth-required') requirePassword();
      text(feedback, result.ok && result.receipt[action === 'pair' ? 'paired' : 'unpaired']
        ? (action === 'pair' ? 'Device paired.' : 'Device unpaired.') : message(result.signal));
    } catch (_) {
      if (current(turn)) text(feedback, 'The change could not be confirmed. Check the device list before trying again.');
    } finally {
      body = '';
      busy = false;
      syncControls();
      if (active() && unlock.hidden) void refresh();
    }
  }

  q('[data-sunshine-password-form]').addEventListener('submit', event => {
    event.preventDefault();
    if (!active() || unlock.hidden || lapsed || busy || !password.value) return;
    override = password.value;
    password.value = '';
    pin.value = '';
    statusRead?.abort();
    statusRead = null;
    text(feedback, 'Checking Appliance Password…');
    void refresh();
  });
  q('[data-sunshine-pair-form]').addEventListener('submit', event => {
    event.preventDefault();
    if (!active() || busy || !ready || lapsed) return;
    if (!pending.length) { pin.value = ''; text(feedback, noPending); return; }
    if (!/^[0-9]{4}$/.test(pin.value)) { pin.value = ''; text(feedback, message('sunshine-pin-invalid')); return; }
    const id = pending.length === 1 ? pending[0] : select.value;
    if (!id) { pin.value = ''; text(feedback, message('sunshine-multiple-pending-pairings')); return; }
    void act('pair', {pin: pin.value, name: name.value.trim() || 'HomeTV', pairing_id: id});
  });

  function resume() {
    if (!active() || lapsed || timer !== null) return;
    text(status, 'Checking Sunshine…');
    text(waiting, 'Checking for Moonlight requests…');
    void refresh();
    timer = setInterval(refresh, 3000);
  }
  opener.addEventListener('click', () => {
    if (dialog.open || window.noesisAttendanceHeaders() === null) return;
    lapsed = false;
    name.value = 'HomeTV';
    text(feedback, '');
    dialog.showModal();
    resume();
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  dialog.addEventListener('close', () => { if (!dialog.open) pause(); });
  new MutationObserver(() => { if (active()) resume(); else pause(); })
    .observe(dialog, {attributes: true, attributeFilter: ['open', 'hidden']});
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else resume(); });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
})();
