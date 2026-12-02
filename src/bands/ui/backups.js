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
  document.querySelectorAll('[data-backups-cancel]').forEach(button => button.addEventListener('click', clearDialogs));
  pinDialog.addEventListener('cancel', clearDialogs);
  choice.addEventListener('cancel', clearDialogs);
  pane.querySelector('[data-backups-refresh]').addEventListener('click', refresh);
  document.addEventListener('noesis:admin-exit', () => { clearDialogs(); drive.replaceChildren(); asks.replaceChildren(); feedback.textContent = ''; });
  new MutationObserver(() => { if (active()) refresh(); else clearDialogs(); }).observe(pane, {attributes: true, attributeFilter: ['class']});
})();
