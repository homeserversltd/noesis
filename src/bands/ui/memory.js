(() => {
  'use strict';
  const panel = document.querySelector('#pane-si');
  const content = panel.querySelector('[data-memory-content]');
  const gaugeHost = panel.querySelector('[data-memory-gauge-host]');
  const feedback = panel.querySelector('[data-memory-feedback]');
  const assistantOpen = panel.querySelector('[data-memory-assistant-open]');
  const assistantDialog = panel.querySelector('#memory-assistant-dialog');
  const hermesToggle = assistantDialog.querySelector('[data-memory-hermes-local-brain]');
  const hermesStatus = panel.querySelector('[data-memory-hermes-status]');
  const hermesRestart = assistantDialog.querySelector('[data-memory-hermes-restart]');
  const hermesFeedback = panel.querySelector('[data-memory-hermes-feedback]');
  const hermesDialogStatus = assistantDialog.querySelector('[data-memory-hermes-dialog-status]');
  const cloudSetup = assistantDialog.querySelector('[data-memory-cloud-setup]');
  const cloudSetupCard = panel.querySelector('[data-memory-cloud-setup-card]');
  const openKeys = panel.querySelector('[data-memory-open-keys]');
  openKeys.addEventListener('click', () => document.querySelector('[data-secrets-open] button')?.click());
  const hermesDialogFeedback = assistantDialog.querySelector('[data-memory-hermes-dialog-feedback]');
  const kanban = panel.querySelector('[data-memory-kanban]');
  const kanbanStatus = panel.querySelector('[data-memory-kanban-status]');
  const kanbanFeedback = kanban.querySelector('[data-memory-kanban-feedback]');
  const kanbanChoices = [...kanban.querySelectorAll('input[name="kanban-manager"]')];
  const checkinStatus = panel.querySelector('[data-memory-checkin-status]');
  const checkinControls = assistantDialog.querySelector('[data-memory-checkin-controls]');
  const checkinEnabled = checkinControls.querySelector('[data-memory-checkin-enabled]');
  const checkinPicker = checkinControls.querySelector('[data-memory-checkin-picker]');
  const checkinFrequency = checkinPicker.querySelector('[data-memory-checkin-frequency]');
  const checkinTime = checkinPicker.querySelector('[data-memory-checkin-time]');
  const checkinWeek = checkinPicker.querySelector('[data-memory-checkin-week]');
  const checkinDays = [...checkinWeek.querySelectorAll('input[name="memory-checkin-weekday"]')];
  const checkinMonth = checkinPicker.querySelector('[data-memory-checkin-month]');
  const checkinMonthDay = checkinMonth.querySelector('[data-memory-checkin-month-day]');
  const checkinSave = checkinPicker.querySelector('[data-memory-checkin-save]');
  const checkinFeedback = assistantDialog.querySelector('[data-memory-checkin-feedback]');
  const revision = panel.querySelector('[data-memory-revision]');
  const assistantRevision = panel.querySelector('[data-assistant-revision]');
  const memoryMaxPane = panel.querySelector('[data-memory-longterm]');
  const editionState = panel.querySelector('[data-memory-longterm-state]');
  const driveStatus = panel.querySelector('[data-memory-drive-status]');
  const napSummary = panel.querySelector('[data-memory-nap-summary]');
  const memoryMaxOpen = panel.querySelector('[data-memory-max-open]');
  const memoryMaxDialog = panel.querySelector('#memory-max-dialog');
  const dialogDriveStatus = memoryMaxDialog.querySelector('#memory-max-drive-label');
  const driveNotice = memoryMaxDialog.querySelector('[data-memory-drive-notice]');
  const napSection = memoryMaxDialog.querySelector('[data-memory-nap]');
  const napToggle = napSection.querySelector('input[name="memory-nap-toggle"]');
  const napStatus = napSection.querySelector('[data-memory-nap-status]');
  const napControls = napSection.querySelector('[data-memory-nap-controls]');
  const napRun = napControls.querySelector('button');
  const napNote = napSection.querySelector('[data-memory-nap-note]');
  const napFeedback = napSection.querySelector('[data-memory-nap-feedback]');
  const napOverview = memoryMaxDialog.querySelector('[data-memory-nap-view="overview"]');
  const napGuide = napOverview.querySelector('[data-memory-nap-guide]');
  const napFilterView = memoryMaxDialog.querySelector('[data-memory-nap-view="filter"]');
  const napFilterOpen = napOverview.querySelector('[data-memory-nap-filter-open]');
  const napFilterBack = napFilterView.querySelector('[data-memory-nap-filter-back]');
  const napFilterInput = napFilterView.querySelector('[data-memory-nap-filter-input]');
  const napFilterReset = napFilterView.querySelector('[data-memory-nap-filter-reset]');
  const napFilterSave = napFilterView.querySelector('[data-memory-nap-filter-save]');
  const napFilterDrive = napFilterView.querySelector('[data-memory-nap-filter-drive]');
  const napFilterFeedback = napFilterView.querySelector('[data-memory-nap-filter-feedback]');
  const napPromptPreview = napFilterView.querySelector('[data-memory-nap-prompt-preview]');
  const napCopyPrompt = napFilterView.querySelector('[data-memory-nap-copy-prompt] button');
  const napCopyJson = napFilterView.querySelector('[data-memory-nap-copy-json]');
  const napFilterLoading = napFilterFeedback.textContent;
  const saveDialog = panel.querySelector('#memory-save-dialog');
  const saveSheetBody = saveDialog.querySelector('[data-memory-sheet-body]');
  const app = document.querySelector('.app');
  const roles = { 'text-to-text': 'brain', 'embedding': 'embed', 'speech-to-text': 'ear', 'reranking': 'rerank', 'vision': 'eye', 'text-to-speech': 'mouth' };
  const roleOfSlot = Object.fromEntries(Object.entries(roles).map(([role, slot]) => [slot, role]));
  const slotLabels = {brain: 'Text-to-Text', ear: 'Voice-to-Text', embed: 'Search', rerank: 'Ranking', eye: 'Image-to-Text', mouth: 'Text-to-Voice'};
  const slotLabel = slot => slotLabels[slot] ?? slot;
  const marks = new Map([...panel.querySelectorAll('template[data-memory-role]')]
    .map(template => [template.dataset.memoryRole, template.content.firstElementChild]));
  const optionalRoleParts = {rerank: 'ranking', eye: 'image-to-text', mouth: 'text-to-voice'};
  const slotExplainParts = {brain: 'text-voice', embed: 'search', ...optionalRoleParts};
  const gib = 1073741824;
  const blockBytes = BigInt(gib);
  const digits = new Intl.NumberFormat('en-US');
  // llama.cpp include/llama.h @ 0693dbfb915f33233818373b5f6969396658d02c: llama_ftype, excluding the GUESSED flag.
  const fileTypes = {
    0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1',
    10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M',
    16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S',
    22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M',
    28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16',
    36: 'TQ1_0', 37: 'TQ2_0', 38: 'MXFP4_MOE', 39: 'NVFP4', 40: 'Q1_0', 41: 'Q2_0',
  };

  const template = part => panel.querySelector(`template[data-memory-${part}]`);
  const clone = part => template(part).content.firstElementChild.cloneNode(true);
  const paragraph = text => { const node = document.createElement('p'); node.textContent = text; return node; };
  const blocksOf = value => value != null && Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : null;
  const blockCount = count => `${count} block${count === 1 || count === 1n ? '' : 's'}`;
  const shortage = (need, free, back) => Math.max(0, need - free - (back ?? 0));
  const positiveInt = value => Number.isSafeInteger(value) && value > 0;
  const dims = value => `${value} dims`;
  const name = file => String(file || '').replace(/\.gguf$/i, '');
  function displayModel(file) {
    const base = name(file);
    const quant = base.match(/(?:^|[-_.])(bf16|f16|q[4568](?:_[a-z0-9]+)*)(?=$|[-.])/i);
    const code = quant?.[1].toUpperCase() || '';
    const quality = /^(BF16|F16)$/.test(code) ? 'Full'
      : /^Q4/.test(code) ? 'Compact' : /^Q[56]/.test(code) ? 'Balanced'
      : /^Q8/.test(code) ? 'High quality' : '';
    const title = (quant ? base.slice(0, quant.index) + base.slice(quant.index + quant[0].length) : base).replace(/[-_]+/g, ' ').trim()
      .replace(/\b[a-z]/g, letter => letter.toUpperCase());
    return [title || base, quality].filter(Boolean).join(' · ');
  }
  const active = () => app.dataset.adminMode === 'true' && panel.classList.contains('active');
  let generation = 0, current = null, busy = false, drawnRevision = '', pendingRevision = null;
  let visit = 0;
  let hermesBrain = null, hermesReading = true;
  let kanbanPosition = null, kanbanReading = true, kanbanChanging = false;
  let checkinState = null, checkinDirty = false, checkinChanging = false;
  let checkinRevision = null, checkinReceiptPending = false;
  let assistantInFlight = false, assistantAgain = false, assistantTurn = 0, assistantSeen = assistantRevision.value;
  let previewRow = null, edition = null, onSlotConfirm = null;
  let napRead = 0, napEnabled = false, napChanging = false;
  let napOpening = 0, napFilterRead = 0;
  let napFilterReady = false, napFilterDirty = false;
  const editionSelected = () => edition?.ok === true && edition.value.edition === 'memory';
  const editionOn = () => editionSelected() && edition.value.worker_drive_mounted !== false &&
    edition.value.reason !== 'drive_required' && (edition.value.state === 'on' ||
    (edition.value.state == null && edition.value.worker_drive_mounted === true));
  const showingNap = () => active() && editionOn();
  const currentNapOpening = opening => opening === napOpening && active() && editionSelected() && memoryMaxDialog.open;
  const pointing = new Map();
  function close() {
    visit++;
    generation++; current = null; pendingRevision = null;
    assistantTurn++;
    kanbanFeedback.textContent = '';
    resetCheckin();
    syncKanban();
    resetNapOpening();
    renderEdition(null);
    pointing.clear();
    previewRow?.(); previewRow = null;
    for (const dialog of [assistantDialog, saveDialog]) {
      if (dialog.open) dialog.close();
      window.CrownModalDismiss?.reset(dialog);
    }
    cleanupSaveSheet?.();
    cleanupSaveSheet = null;
  }
  function sentence(value, fallback = 'Memory is unavailable. Please try again.') {
    switch (value?.signal || (value?.first_missing_signal ?? value?.firstMissingSignal) || value?.error) {
      case 'local-ai-no-gpu': return 'No graphics card on this HomeSI.';
      case 'local-ai-speech-projector-ambiguous-or-missing': return 'Voice-to-Text needs one matching projector file on the shelf.';
      case 'local-ai-speech-projector-invalid': return 'The Voice-to-Text projector file could not be read.';
      case 'local-ai-vision-projector-ambiguous-or-missing': return 'Image-to-Text needs one matching projector file on the shelf.';
      case 'local-ai-vision-projector-invalid': return 'The Image-to-Text projector file could not be read.';
      case 'drive_required': return 'The second drive is missing. Reconnect it to use Nap.';
      case 'memory-edition-off': return 'Memory Max is not built into this HomeSI.';
      case 'memory-slot-unavailable': return 'That model slot is not available on this HomeSI.';
      case 'hermes-kanban-position-invalid': return 'Choose one of the available task board modes and try again.';
      case 'hermes-checkin-matrix-not-configured': return 'Connect Hermes to Matrix first in Admin Mode → Matrix.';
      case 'hermes-checkin-invalid-schedule': return 'Check the schedule and try again.';
      case 'noesis-same-origin-action-required': return 'Open this page again before retrying.';
      default: return fallback;
    }
  }
  async function read(kind, headers = {}, signal) {
    const response = await fetch(`/memory/${kind}`, { cache: 'no-store', headers, signal });
    const value = await response.json();
    return { ok: response.ok && value !== null && typeof value === 'object' && value.ok !== false, value };
  }
  function kanbanReceipt(value) {
    const rows = [...(Array.isArray(value?.finally) ? value.finally : []),
      ...(Array.isArray(value?.stages) ? value.stages : [])];
    const stage = id => rows.find(row => row?.stage_id === id)?.receipt;
    const sources = [stage('after'), value, stage('before')].filter(row => row && typeof row === 'object');
    const field = key => sources.map(row => row[key] ?? row.values?.[key] ?? row.observed?.[key] ?? row.readback?.[key])
      .find(item => item !== undefined && item !== null);
    return {position: field('position'), dispatch_in_gateway: field('dispatch_in_gateway'), routine_enabled: field('routine_enabled')};
  }
  function kanbanSignal(value) {
    const rows = [...(Array.isArray(value?.finally) ? value.finally : []), ...(Array.isArray(value?.stages) ? value.stages : [])];
    return [value, ...rows.map(row => row?.receipt)].map(row => (row?.first_missing_signal ?? row?.firstMissingSignal) || row?.signal)
      .find(signal => typeof signal === 'string' && signal !== 'none' && signal.trim());
  }
  function renderKanban(state) {
    const names = {ours: 'HomeSI Orchestrator · one assistant, checked on change', theirs: 'Hermes Built-in · multi-agent team, 60s schedule', none: 'Off · manual only', mixed: 'These settings disagree. Open Settings and pick one mode to fix it.'};
    if (!['ours', 'theirs', 'none', 'mixed'].includes(state.position)) return false;
    kanbanPosition = state.position;
    kanbanChoices.forEach(choice => { choice.checked = choice.value === state.position; });
    setText(kanbanStatus, names[state.position]);
    const details = [];
    if (typeof state.dispatch_in_gateway === 'boolean') details.push(`Hermes dispatcher ${state.dispatch_in_gateway ? 'on' : 'off'}`);
    if (typeof state.routine_enabled === 'boolean') details.push(`HomeSI automation ${state.routine_enabled ? 'on' : 'off'}`);
    kanbanStatus.title = details.join(' · ');
    return true;
  }
  function syncKanban() {
    kanbanChoices.forEach(item => { item.disabled = !active() || busy || kanbanReading || kanbanChanging; });
  }
  const checkinDayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const checkinClock = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  const checkinUnread = "Can't read check-in status right now.";
  function checkinDescription(state) {
    if (state?.enabled === false) return 'Off';
    if (state?.enabled !== true || typeof state.time !== 'string' || !checkinClock.test(state.time)) return null;
    const [hour, minute] = state.time.split(':');
    const clock = `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? 'AM' : 'PM'}`;
    let cadence;
    switch (state.frequency) {
      case 'daily': cadence = 'Daily'; break;
      case 'weekdays': cadence = 'Weekdays'; break;
      case 'weekly':
        if (!Array.isArray(state.days) || !state.days.length ||
            !state.days.every(day => Number.isInteger(day) && day >= 0 && day < 7)) return null;
        cadence = checkinDayNames.filter((_, day) => state.days.includes(day)).join(', ');
        break;
      case 'monthly':
        if (!Number.isInteger(state.day_of_month) || state.day_of_month < 1 || state.day_of_month > 28) return null;
        cadence = `Day ${state.day_of_month} of each month`;
        break;
      default: return null;
    }
    return `${cadence} at ${clock}`;
  }
  function syncCheckin() {
    checkinControls.disabled = !active() || busy || checkinChanging || !checkinState;
    checkinPicker.hidden = !checkinEnabled.checked;
    checkinWeek.hidden = checkinFrequency.value !== 'weekly';
    checkinMonth.hidden = checkinFrequency.value !== 'monthly';
  }
  function fillCheckin() {
    checkinEnabled.checked = checkinState?.enabled === true;
    checkinFrequency.value = checkinEnabled.checked ? checkinState.frequency : 'daily';
    checkinTime.value = checkinEnabled.checked ? checkinState.time : '09:00';
    checkinDays.forEach(input => {
      input.checked = checkinEnabled.checked && checkinState.frequency === 'weekly' && checkinState.days.includes(Number(input.value));
    });
    checkinMonthDay.value = checkinEnabled.checked && checkinState.frequency === 'monthly' ? String(checkinState.day_of_month) : '1';
    syncCheckin();
  }
  function resetCheckin() {
    checkinDirty = false;
    fillCheckin();
    setText(checkinFeedback, checkinState ? '' : checkinUnread);
  }
  function readCheckin(snapshot) {
    if (checkinChanging) return;
    const state = snapshot?.checkin;
    const text = state?.ok === true ? checkinDescription(state) : null;
    // A write receipt is newer than an unchanged cache revision.
    if (checkinReceiptPending && (!snapshot || snapshot.rev === checkinRevision) &&
        text !== checkinDescription(checkinState)) return;
    checkinReceiptPending = false;
    checkinRevision = snapshot?.rev ?? null;
    checkinState = text ? state : null;
    setText(checkinStatus, text ?? checkinUnread);
    if (!checkinDirty) fillCheckin();
    else syncCheckin();
    if (!text && !checkinFeedback.textContent) setText(checkinFeedback, checkinUnread);
    if (text && checkinFeedback.textContent === checkinUnread) setText(checkinFeedback, '');
  }
  async function refreshAssistant() {
    if (!active()) return;
    if (assistantInFlight) { assistantAgain = true; return; }
    assistantInFlight = true;
    const turn = assistantTurn, selected = visit;
    try {
      const result = await read('hermes-assistant', {}, AbortSignal.timeout(5000)).catch(() => null);
      if (!active() || selected !== visit || turn !== assistantTurn) return;
      readCheckin(result?.ok ? result.value : null);
      const model = result?.ok ? result.value.model : null;
      hermesBrain = model?.ok === true && typeof model.use_local_brain === 'boolean' ? model : null;
      hermesReading = false; kanbanReading = false;
      if (!result?.ok || result.value.kanban?.ok !== true || !renderKanban(result.value.kanban)) {
        kanbanPosition = null;
        kanbanChoices.forEach(choice => { choice.checked = false; });
        kanbanStatus.removeAttribute('title');
        setText(kanbanStatus, "Can't read task board status right now.");
        setText(kanbanFeedback, "Can't read task board status right now.");
      } else if (kanbanFeedback.textContent === "Can't read task board status right now.") {
        setText(kanbanFeedback, '');
      }
      syncActions(); syncKanban();
    } finally {
      assistantInFlight = false;
      if (assistantAgain) { assistantAgain = false; refreshAssistant(); }
    }
  }
  const isNapStatus = value => value?.registration === null || typeof value?.registration?.enabled === 'boolean';
  const isFilterObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const hasNapFilter = value => value?.filter === null || isFilterObject(value?.filter);
  function renderNap(value) {
    const registration = value?.registration;
    napToggle.checked = napEnabled = registration?.enabled === true;
    let summary = "Nap: Can't read status right now", status = "Can't read Nap's status right now.";
    if (napEnabled) {
      summary = 'Nap: Tidying up automatically';
      const line = Array.isArray(value.lines) ? value.lines.find(row => row?.line === 'nap-rested') : null;
      status = line?.state === 'Done' ? 'Last automatic Nap finished.'
        : line?.state === 'Held' ? 'Nap is on and waiting for its next run.' : 'Nap runs automatically.';
    } else if (registration?.enabled === false) {
      summary = 'Nap: Paused';
      status = 'Automatic Nap is paused. You can still run it by hand.';
    } else if (registration === null) {
      summary = 'Nap: Paused';
      status = "Automatic Nap isn't set up on this HomeSI.";
    }
    setText(napSummary, summary);
    setText(napStatus, status);
  }
  async function refreshNap(opening) {
    if (!active() || !editionSelected() || napChanging || (opening !== undefined && !currentNapOpening(opening))) return;
    const turn = ++napRead;
    // Only a GET started for this opening may seed the editor. Pane status reads
    // have independent ordering and cannot replace either a baseline or a draft.
    const filterRead = opening === undefined ? null : ++napFilterRead;
    const result = await read('nap').catch(() => null);
    if (opening !== undefined && !currentNapOpening(opening)) return;
    const value = result?.ok && isNapStatus(result.value) ? result.value : null;
    if (showingNap() && turn === napRead) renderNap(value);
    if (filterRead === null || filterRead !== napFilterRead || napChanging) return;
    if (!hasNapFilter(value) || value.converged === false) {
      setText(napFilterFeedback, 'Could not load the saved filter rules. Reopen Memory Max to try again.');
      return;
    }
    if (!napFilterDirty) renderNapFilter(value.filter);
    napFilterReady = true;
    setText(napFilterFeedback, '');
    syncActions();
  }
  const napPrompt = () => `If you are my HomeSI assistant, use your models-and-memory skill (or search the manual via GET /api/v1/docs/search?q=nap+and+dream and read homesi/nap-and-dream.md) first.

Help me edit my Nap filter, a lightweight local cleanup pass for memories. Use the goal I give you about what to keep or drop; if I give no goal, preserve my current rules.

Use only these four optional keys. This is an example of their JSON types:
{
  "keep_patterns": [],
  "drop_sources": [],
  "drop_patterns": [],
  "max_batch": 256
}

"keep_patterns": array of non-empty strings. Protect memories containing this text from both drop rules.
"drop_sources": array of non-empty strings. Mark memories from these sources or channels as noise unless protected.
"drop_patterns": array of non-empty strings. Mark memories containing this text as noise unless protected.
"max_batch": positive whole number. Limit the number of unchecked memories that one pass can review.
Text patterns are case-insensitive literal substrings, not regular expressions. Omit rules I do not need.

Return only one valid JSON object, without Markdown, comments, or any other keys, so I can paste it back into Nap.

My current JSON:
${napFilterInput.value}`;
  function updateNapPrompt() { setText(napPromptPreview, napPrompt()); }
  function renderNapFilter(filter) {
    napFilterInput.defaultValue = napFilterInput.value = JSON.stringify(filter ?? {}, null, 2);
    napFilterDirty = false;
    window.CrownModalDismiss?.reset(memoryMaxDialog);
    updateNapPrompt();
  }
  function showNapFilter(show, focus = false) {
    napOverview.hidden = show;
    napFilterView.hidden = !show;
    if (focus) (show ? napFilterBack : napFilterOpen).focus();
  }
  function resetNapOpening() {
    napOpening++;
    napFilterReady = napFilterDirty = false;
    napFilterInput.defaultValue = napFilterInput.value = '';
    setText(napPromptPreview, '');
    setText(napFilterFeedback, napFilterLoading);
    setText(napFeedback, '');
    napGuide.hidden = true;
    napGuide.removeAttribute('href');
    showNapFilter(false);
    syncActions();
  }
  async function readNapGuide(opening) {
    try {
      const response = await fetch('/explain/nap-guide', {cache: 'no-store', redirect: 'error'});
      if (!response.ok) return;
      const {url} = await response.json();
      if (!currentNapOpening(opening) || typeof url !== 'string' ||
        !/^(?:\/(?![\/\\])|https?:\/\/)/i.test(url) || /[\s\\]/.test(url)) return;
      napGuide.setAttribute('href', url);
      napGuide.hidden = false;
    } catch (_) { /* Leave the guide hidden if this box cannot place it. */ }
  }
  function bindNapCopy(button, text) {
    button.addEventListener('click', async () => {
      const opening = napOpening;
      if (button.disabled || !currentNapOpening(opening)) return;
      let copied = false;
      try { await navigator.clipboard.writeText(text()); copied = true; }
      catch (_) { /* Clipboard access may be denied by the browser. */ }
      const message = copied ? 'Copied to clipboard.' : 'Clipboard unavailable. Select and copy the text instead.';
      if (currentNapOpening(opening)) setText(napFilterFeedback, message);
      window.showNoesisToast(message, copied ? 'success' : 'error');
    });
  }
  const slotModel = (card, config, slot) => card?.slots?.[slot]?.model ?? config?.value?.slots?.[slot]?.model ?? null;
  function filledNonBrain() {
    if (!current?.card?.ok) return [];
    const {card, config} = current;
    return ['embed', 'ear', 'rerank', 'eye', 'mouth'].filter(slot => slotModel(card.value, config.value, slot));
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }
  const {disableSwitch} = window.noesisClient;
  function syncActions() {
    const local = hermesBrain?.use_local_brain === true;
    const noSavedCloud = local && hermesBrain.saved_config_present !== true;
    let hint = '';
    if (hermesBrain && !local && !hermesBrain.brain_slot_model) hint = 'Load a Text-to-Text model first, then switch.';
    if (noSavedCloud) hint = "No cloud model is saved yet, so there's nothing to switch back to.";
    cloudSetup.hidden = !noSavedCloud;
    cloudSetupCard.hidden = !(noSavedCloud || (local && !hermesBrain?.brain_slot_model));
    hermesToggle.checked = local;
    disableSwitch(hermesToggle, !active() || busy || kanbanChanging || hermesReading || !hermesBrain || !!hint);
    disableSwitch(hermesRestart, hermesToggle.disabled);

    let status = hermesReading ? 'Checking where your assistant is thinking…' : "Can't read the assistant's status right now.";
    if (hermesBrain) {
      const {provider, model, brain_slot_model} = hermesBrain;
      const configured = [provider, model].filter(part => typeof part === 'string' && part).join(' · ');
      status = local ? ['This HomeSI (Text-to-Text)', model || name(brain_slot_model)].filter(Boolean).join(' · ')
        : ['Cloud service', configured].filter(Boolean).join(' · ');
    }
    if (!hermesReading || hermesBrain) setText(hermesStatus, status);
    setText(hermesDialogStatus, hint ? `${status} — ${hint}` : status);

    const napDisabled = busy || !showingNap();
    napRun.disabled = napToggle.disabled = napDisabled;
    napToggle.closest('.ui-checkbox').classList.toggle('ui-checkbox--disabled', napDisabled);
    napFilterDrive.hidden = !editionSelected() || editionOn();
    const editorUnavailable = !napFilterReady || !currentNapOpening(napOpening);
    napFilterInput.readOnly = editorUnavailable || napChanging;
    napCopyPrompt.disabled = napCopyJson.disabled = editorUnavailable;
    napFilterReset.disabled = napFilterSave.disabled = napDisabled || editorUnavailable;
    const clear = content.querySelector('[data-memory-clear-non-brain]');
    if (clear) {
      const filled = filledNonBrain();
      clear.hidden = filled.length === 0;
      clear.disabled = !active() || busy || filled.length === 0;
    }
  }

  function renderEdition(result) {
    const wasOn = editionOn();
    edition = result;
    const builtIn = editionSelected();
    memoryMaxPane.removeAttribute('data-initial-hidden');
    memoryMaxPane.hidden = !builtIn;
    const on = editionOn();
    const reason = builtIn && !on ? "Memory Max can't find its second drive, so it isn't saving or recalling memories right now. Reconnect the drive and memory and Nap pick up where they left off." : '';
    driveNotice.hidden = !reason;
    setText(driveNotice, reason);

    napControls.hidden = !on;
    napNote.hidden = !builtIn || on;
    setText(napNote, 'Reconnect the second drive to use Nap.');
    if (!on) {
      napRead++;
      napToggle.checked = napEnabled = false;
      setText(napStatus, 'Checking Nap status…');
      setText(napSummary, builtIn ? 'Nap: Paused until the second drive is back' : 'Nap: Checking…');
      setText(napFeedback, '');
    } else if (!wasOn) {
      setText(napSummary, 'Nap: Checking…');
    }
    if (builtIn) {
      setText(editionState, on ? 'Built in' : 'Drive missing');
      setText(driveStatus, on ? 'Second drive: Ready' : 'Second drive: Not found');
      setText(dialogDriveStatus, `Memory Max · Stored on your second drive · Second drive: ${on ? 'Ready' : 'Not found'}`);
    } else if (memoryMaxDialog.open) {
      memoryMaxDialog.close();
    }
    syncActions();
  }

  function setData(node, key, value) {
    if (node.dataset[key] === value) return;
    if (value === undefined) delete node.dataset[key];
    else node.dataset[key] = value;
  }
  function drawGauge(frame, card, slots, free) {
    const gauge = frame.querySelector('[data-memory-gauge]');
    const reading = gauge.querySelector('[data-memory-reading]');
    const preview = gauge.querySelector('[data-memory-preview]');
    const cellTemplate = gauge.querySelector('[data-memory-cell]');
    const track = cellTemplate.parentElement;
    cellTemplate.remove();

    const total = blocksOf(card.total_blocks) ?? 0;
    const used = Math.max(0, total - free);
    const percent = total ? Math.min(100, Math.round(used / total * 100)) : 0;
    const gpu = `${card.gpu?.name || 'GPU'} · ${(Number(card.gpu?.bytes) / gib).toFixed(1)} GiB`;
    reading.previousElementSibling.textContent = gpu;
    reading.textContent = `${used} of ${total} · ${percent}%`;
    const accessible = `${gpu}: ${used} of ${blockCount(total)} used, ${percent} percent`;
    const overcommitted = blocksOf(card.overcommitted_blocks) ?? 0;
    const physical = [], excess = [];

    function addCell(owner) {
      const node = cellTemplate.cloneNode(true);
      const cell = { node, release: node.querySelector('[data-memory-release]'), owner };
      track.append(node);
      return cell;
    }
    function paint({ node, release }, state, slot, givenBack = false) {
      const tone = marks.get(slot)?.dataset.tone;
      setData(node, 'role', slot);
      setData(node, 'tone', state === 'over' ? 'error' : tone);
      setData(node, 'state', state);
      setData(release, 'tone', givenBack ? tone : undefined);
      setData(release, 'state', givenBack ? 'released' : undefined);
    }
    for (const [slot, held] of slots) {
      for (let i = 0; i < held.blocks && physical.length < total; i++) physical.push(addCell(slot));
    }
    while (physical.length < total) physical.push(addCell());

    // The owner of each physical cell comes from the card, never a previous preview.
    function show(save, ejectSlot) {
      const slot = ejectSlot ?? roles[save?.role], held = slots.get(slot);
      const need = blocksOf(save?.blocks);
      const trying = !!held && need !== null && held.model !== save.file;
      const ejecting = !!ejectSlot && !!held?.model;
      const back = held?.blocks ?? 0;
      const over = trying ? shortage(need, free, back) : overcommitted;
      let ghosts = trying ? Math.min(need, free + back) : 0;
      for (const cell of physical) {
        const own = (trying || ejecting) && cell.owner === slot;
        if (trying && ghosts > 0 && (own || !cell.owner)) {
          paint(cell, 'ghost', slot, own);
          ghosts--;
        } else if (own) paint(cell, 'released', slot);
        else paint(cell, cell.owner ? 'held' : 'free', cell.owner);
      }
      while (excess.length > over) excess.pop().node.remove();
      while (excess.length < over) {
        const cell = addCell(); paint(cell, 'over'); excess.push(cell);
      }
      const word = marks.get(slot)?.textContent;
      const line = ejecting ? `${name(held.model)} · ${word} · eject frees ${blockCount(held.blocks ?? '—')}`
        : trying ? `${name(save.file)} · ${word} · ${over
          ? `needs ${over} more block${over === 1 ? '' : 's'}`
          : `${blockCount(need)}, ${back} given back · fits`}` : '';
      setData(preview, 'preview', line);
      gauge.setAttribute('aria-label', line ? `${accessible}. Preview: ${line}` : accessible);
    }
    show();
    return show;
  }

  function writeRow(row, slot, text, status) {
    const label = row.querySelector('.ui-setting-row__label');
    label.replaceChildren(text);
    const mark = marks.get(slot);
    if (mark) label.prepend(mark.cloneNode(true), ' · ');
    row.querySelector('[data-memory-row-status]').textContent = status;
    return row.querySelector('.ui-setting-row__control button');
  }

  const poolingNames = ['none', 'mean', 'cls', 'last', 'rank'];
  function normalizePooling(value) {
    if (Number.isInteger(value) && value >= 0 && value < poolingNames.length) return poolingNames[value];
    if (typeof value === 'string') {
      const trimmed = value.trim().toLowerCase();
      if (poolingNames.includes(trimmed)) return trimmed;
    }
    return null;
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return null;
    return bytes >= gib ? `${(bytes / gib).toFixed(1)} GiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  }

  function embedVectorWarning(save, card, configured, proposedPooling) {
    const embed = card?.slots?.embed;
    if (save?.role !== 'embedding' || !embed?.model) return '';
    if (embed.model !== save.file) {
      const before = embed.embedding_length, after = save.sheet?.embedding_length;
      const dimPart = positiveInt(before) && positiveInt(after) && before !== after
        ? `Search fingerprint size changes from ${dims(before)} to ${dims(after)}. `
        : '';
      return `${dimPart}Swapping the Search model will not delete existing saved memories, but they will become stale until you choose to re-index them.`;
    }
    const persisted = Object.hasOwn(embed, 'pooling') ? (embed.pooling ?? null) : (configured?.pooling ?? null);
    const proposed = proposedPooling ?? null;
    if (persisted === proposed) return '';
    const declared = normalizePooling(save.sheet?.pooling_type);
    const beforeEff = normalizePooling(persisted) ?? declared;
    const afterEff = normalizePooling(proposed) ?? declared;
    if (beforeEff && afterEff && beforeEff === afterEff) return '';
    if (beforeEff && afterEff && beforeEff !== afterEff) {
      return `Pooling changes from ${beforeEff} to ${afterEff}. Existing saved memories will not be deleted, but they will become stale until you choose to re-index them.`;
    }
    return 'Changing pooling on this Search model may make search fingerprints incompatible. Existing saved memories will not be deleted, but may need owner-confirmed re-indexing.';
  }

  const kvSixteenths = {
    f32: 64n, f16: 32n, bf16: 32n, q8_0: 17n,
    q5_1: 12n, q5_0: 11n, q4_1: 10n, q4_0: 9n, iq4_nl: 9n,
  };
  const quantizedVTypes = new Set(['q8_0', 'q4_0', 'q4_1', 'iq4_nl', 'q5_0', 'q5_1']);
  const baseCtxStops = [
    1, 512, 1024, 2048, 4096, 8192, 16384, 24576, 32768, 49152, 65536, 98304,
    131072, 196608, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216,
  ];
  const advancedKeys = [
    'flash_attn', 'batch', 'ubatch', 'parallel', 'cache_ram',
    'gpu_layers', 'kv_offload', 'mmap', 'threads', 'threads_batch', 'cpu_moe', 'n_cpu_moe', 'swa_full',
    'reasoning_budget', 'reasoning_format', 'jinja', 'chat_template', 'alias',
    'temp', 'top_p', 'top_k', 'min_p', 'repeat_penalty', 'repeat_last_n',
    'presence_penalty', 'frequency_penalty', 'seed', 'n_predict',
    'rope_scaling', 'rope_scale', 'rope_freq_base', 'rope_freq_scale',
    'yarn_orig_ctx', 'yarn_ext_factor', 'yarn_attn_factor', 'yarn_beta_fast', 'yarn_beta_slow',
    'host', 'ui',
  ];
  const yarnKeys = ['yarn_orig_ctx', 'yarn_ext_factor', 'yarn_attn_factor', 'yarn_beta_fast', 'yarn_beta_slow'];
  const ropeNoneConflictKeys = ['rope_scale', 'rope_freq_scale', ...yarnKeys];
  const maxCtxCeiling = 16_777_216;
  const maxSheetExcessCells = 64;
  let cleanupSaveSheet = null;
  let schemaCache = null;
  let schemaInFlight = null;
  let schemaFailed = false;

  async function fetchSchema(force = false) {
    if (schemaCache && !force) return schemaCache;
    if (schemaInFlight) return schemaInFlight;
    schemaInFlight = (async () => {
      try {
        const result = await read('schema', {}, AbortSignal.timeout(5000));
        if (result.ok && result.value.schema === 'appliance.local_ai.v1'
          && result.value.parameters && typeof result.value.parameters === 'object') {
          schemaCache = result.value;
          schemaFailed = false;
          return schemaCache;
        }
      } catch (_) { /* Keep schema notice retryable without blocking dialog use. */ }
      schemaFailed = true;
      return null;
    })();
    try {
      return await schemaInFlight;
    } finally {
      schemaInFlight = null;
    }
  }

  function syncChatTemplateOptions(select, schema) {
    const names = schema?.parameters?.chat_template?.enum;
    if (!select || !Array.isArray(names)) return;
    const existing = new Set([...select.options].map(option => option.value));
    for (const item of names) {
      if (typeof item !== 'string' || !item || existing.has(item)) continue;
      const option = document.createElement('option');
      option.value = item;
      option.textContent = item;
      select.append(option);
      existing.add(item);
    }
  }

  function declaredHelpText(key, save) {
    const header = save?.sheet;
    if (key === 'ctx' && positiveInt(header?.context_length)) {
      return `Model declares: ${digits.format(header.context_length)} tokens`;
    }
    if (key === 'pooling') {
      const pooling = normalizePooling(header?.pooling_type);
      return pooling ? `Model declares: ${pooling}` : '';
    }
    if (key === 'reasoning' && typeof header?.reasoning_capable === 'boolean') {
      return `Model declares: ${header.reasoning_capable ? 'supported' : 'not detected'}`;
    }
    return '';
  }

  function bindFieldHelp(fieldset, schema, slot, save) {
    const notice = fieldset.querySelector('[data-memory-schema-notice]');
    if (notice) notice.hidden = !schemaFailed || !!schema;
    const role = roleOfSlot[slot];
    const overrides = schema?.model_types?.[role]?.parameter_overrides;
    const changeCosts = schema?.change_costs;
    for (const helpNode of fieldset.querySelectorAll('[data-memory-help]')) {
      const key = helpNode.dataset.memoryHelp;
      const base = schema?.parameters?.[key];
      const override = overrides?.[key];
      const merged = (base || override) ? { ...(base || {}), ...(override || {}) } : null;
      const setPart = (part, text) => {
        const node = helpNode.querySelector(`[data-memory-help-part="${part}"]`);
        if (node) setText(node, text);
      };
      setPart('description', merged && typeof merged.description === 'string' ? merged.description : '');
      setPart('declared', declaredHelpText(key, save));
      setPart('primitive', merged && typeof merged.primitive_meaning === 'string' ? merged.primitive_meaning : '');
      const costKey = merged && typeof merged.change_cost === 'string' ? merged.change_cost : '';
      const costText = costKey && typeof changeCosts?.[costKey] === 'string' ? changeCosts[costKey] : '';
      setPart('cost', costText);
      const warningNode = helpNode.closest('.ui-field')?.querySelector('[data-memory-help-part="warning"]');
      if (warningNode) {
        const warningText = merged?.stales_vectors === true && typeof merged.warning === 'string' ? merged.warning : '';
        setText(warningNode, warningText);
      }
    }
  }

  function effectiveValueText(value) {
    if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    if (typeof value === 'string') return value;
    return value == null ? '' : String(value);
  }

  function appendEffectiveRow(dl, label, value) {
    const text = effectiveValueText(value);
    if (!text) return false;
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = text;
    row.append(dt, dd);
    dl.append(row);
    return true;
  }

  function renderEffectiveSection(sheet, observed, retune) {
    const section = sheet.querySelector('[data-memory-sheet-effective]');
    const eff = observed?.effective;
    if (!section || !eff || typeof eff !== 'object' || (!retune && !observed?.model && eff.status === 'empty')) {
      if (section) section.hidden = true;
      return;
    }
    const statusHost = section.querySelector('[data-memory-sheet-effective-status]');
    const mark = statusHost?.querySelector('.ui-status-mark');
    const word = mark?.querySelector('.ui-status-mark__word');
    const badges = {
      running: ['good', 'Running'],
      loading: ['moving', 'Loading'],
      stopped: ['idle', 'Stopped'],
      unreachable: ['stopped', 'Unavailable'],
      empty: ['idle', 'Empty'],
    };
    const [tone, label] = badges[eff.status] ?? ['idle', typeof eff.status === 'string' && eff.status ? eff.status : 'Unknown'];
    if (mark) mark.dataset.tone = tone;
    if (word) word.textContent = label;

    const servedDl = section.querySelector('[data-memory-sheet-effective-served]');
    servedDl.replaceChildren();
    const served = eff.served && typeof eff.served === 'object' ? eff.served : null;
    if (served) {
      if (typeof served.model === 'string' && served.model.trim()) appendEffectiveRow(servedDl, 'Model', served.model);
      if (positiveInt(served.ctx_total)) {
        const ctxText = positiveInt(served.parallel) && served.parallel > 1 && positiveInt(served.ctx_per_slot)
          ? `${digits.format(served.ctx_total)} tokens (${digits.format(served.ctx_per_slot)} × ${served.parallel})`
          : `${digits.format(served.ctx_total)} tokens`;
        appendEffectiveRow(servedDl, 'Context', ctxText);
      } else if (positiveInt(served.ctx_per_slot)) {
        appendEffectiveRow(servedDl, 'Context', `${digits.format(served.ctx_per_slot)} tokens per slot`);
      }
      if (typeof served.alias === 'string' && served.alias.trim()) appendEffectiveRow(servedDl, 'Alias', served.alias);
      if (typeof served.ui === 'boolean') appendEffectiveRow(servedDl, 'Web UI', served.ui);
      if (typeof served.build_info === 'string' && served.build_info.trim()) appendEffectiveRow(servedDl, 'Server build', served.build_info);
    }

    const launchedGroup = section.querySelector('[data-memory-sheet-effective-launched-group]');
    const launchedDl = section.querySelector('[data-memory-sheet-effective-launched]');
    launchedDl.replaceChildren();
    let launchedCount = 0;
    if (eff.launched && typeof eff.launched === 'object') {
      for (const [key, value] of Object.entries(eff.launched)) {
        if (key === 'no_ui') {
          if (typeof value === 'boolean' && appendEffectiveRow(launchedDl, 'Web UI', !value)) launchedCount++;
          continue;
        }
        if (value === null || value === undefined) continue;
        if (appendEffectiveRow(launchedDl, key, value)) launchedCount++;
      }
    }
    launchedDl.hidden = launchedGroup.hidden = launchedCount === 0;

    const divAside = section.querySelector('[data-memory-sheet-effective-divergences]');
    const divList = section.querySelector('[data-memory-sheet-effective-divergence-list]');
    divList.replaceChildren();
    const divs = Array.isArray(eff.divergences) ? eff.divergences : [];
    for (const item of divs) {
      if (!item || typeof item !== 'object') continue;
      const li = document.createElement('li');
      const kindLabel = item.kind === 'override' ? 'Override' : 'Mismatch';
      const fieldName = typeof item.field === 'string' ? item.field : 'setting';
      const expSrc = typeof item.expected_source === 'string' ? item.expected_source : 'expected';
      const obsSrc = typeof item.observed_source === 'string' ? item.observed_source : 'observed';
      const expVal = item.expected == null ? 'default' : effectiveValueText(item.expected);
      const obsVal = item.observed == null ? 'default' : effectiveValueText(item.observed);
      li.textContent = `${kindLabel} · ${fieldName}: ${expSrc} ${expVal}, ${obsSrc} ${obsVal}`;
      divList.append(li);
    }
    divAside.hidden = divList.childElementCount === 0;
    section.hidden = false;
  }

  function kvScale(type) {
    if (type == null || type === '') return 32n;
    return Object.hasOwn(kvSixteenths, type) ? kvSixteenths[type] : null;
  }

  function hasSplitKv(save) {
    return Number.isSafeInteger(save?.kv_k_bytes_per_ctx) && save.kv_k_bytes_per_ctx >= 0
      && Number.isSafeInteger(save?.kv_v_bytes_per_ctx) && save.kv_v_bytes_per_ctx >= 0;
  }

  function candidateEstimate(save, ctx, k, v, kvOffload) {
    if (!positiveInt(save?.file_bytes) || !positiveInt(ctx)) return null;
    const split = hasSplitKv(save);
    const legacy = Number.isSafeInteger(save?.kv_bytes_per_ctx) && save.kv_bytes_per_ctx >= 0;
    if (!split && !legacy) return null;
    const keyScale = kvScale(k), valueScale = kvScale(v);
    if (keyScale === null || valueScale === null) return null;
    // Match Caduceus/sbin rounding order: zero KV when kv_offload is explicitly false, then round up to whole 1 GiB blocks.
    const kvBytes = kvOffload === false ? 0n
      : split
        ? (BigInt(ctx) * (BigInt(save.kv_k_bytes_per_ctx) * keyScale + BigInt(save.kv_v_bytes_per_ctx) * valueScale) + 31n) / 32n
        : (BigInt(ctx) * BigInt(save.kv_bytes_per_ctx) * (keyScale + valueScale) + 63n) / 64n;
    const totalBytes = BigInt(save.file_bytes) + kvBytes;
    const blocks = (totalBytes + blockBytes - 1n) / blockBytes;
    return { kvBytes, totalBytes, blocks };
  }

  function candidateBlocks(save, ctx, k, v, kvOffload) {
    return candidateEstimate(save, ctx, k, v, kvOffload)?.blocks ?? null;
  }

  function computeVramMaxCtx(save, maxCtx, room, k, v, kvOffload) {
    const minBlocks = candidateBlocks(save, 1, k, v, kvOffload);
    if (minBlocks === null) return null;
    if (minBlocks > room) return 0;
    if (kvOffload === false) return maxCtx;
    const split = hasSplitKv(save);
    if ((split && save.kv_k_bytes_per_ctx === 0 && save.kv_v_bytes_per_ctx === 0)
      || (!split && save.kv_bytes_per_ctx === 0)) return maxCtx;
    const maxBlocks = candidateBlocks(save, maxCtx, k, v, kvOffload);
    if (maxBlocks !== null && maxBlocks <= room) return maxCtx;
    let lo = 1, hi = maxCtx;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo + 1) / 2);
      const est = candidateBlocks(save, mid, k, v, kvOffload);
      if (est !== null && est <= room) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function buildCtxStops(maxCtx, modelDefaultCtx, vramMaxCtx) {
    const set = new Set(baseCtxStops.filter(value => value >= 1 && value <= maxCtx));
    set.add(1);
    set.add(maxCtx);
    if (positiveInt(modelDefaultCtx) && modelDefaultCtx <= maxCtx) set.add(modelDefaultCtx);
    if (positiveInt(vramMaxCtx) && vramMaxCtx <= maxCtx) set.add(vramMaxCtx);
    return [...set].sort((a, b) => a - b);
  }

  function nearestStopIndex(stops, value) {
    if (!stops.length) return 0;
    let best = 0, bestDiff = Math.abs(stops[0] - value);
    for (let i = 1; i < stops.length; i++) {
      const diff = Math.abs(stops[i] - value);
      if (diff < bestDiff) { best = i; bestDiff = diff; }
    }
    return best;
  }

  function isValidIpv4(value) {
    if (typeof value !== 'string' || !value.length || value !== value.trim()) return false;
    const parts = value.split('.');
    if (parts.length !== 4) return false;
    return parts.every(part => /^(?:0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
  }

  function isLoopbackIpv4(value) {
    return isValidIpv4(value) && value.startsWith('127.');
  }

  function isValidAlias(value) {
    return typeof value === 'string' && value !== '.' && value !== '..'
      && !value.startsWith('-') && /^[A-Za-z0-9._-]{1,128}$/.test(value);
  }

  function drawSheetGauge(gauge, card, activeSlot, observed, replacing) {
    const reading = gauge.querySelector('[data-memory-sheet-reading]');
    const preview = gauge.querySelector('[data-memory-sheet-preview]');
    const cellTemplate = gauge.querySelector('[data-memory-sheet-cell]');
    const track = cellTemplate.parentElement;
    cellTemplate.remove();

    const total = blocksOf(card?.total_blocks) ?? 0;
    const free = blocksOf(card?.free_blocks) ?? 0;
    const back = blocksOf(observed?.blocks) ?? 0;
    const physical = [], excess = [];

    function addCell(owner) {
      const node = cellTemplate.cloneNode(true);
      const cell = { node, release: node.querySelector('[data-memory-sheet-release]'), owner };
      track.append(node);
      return cell;
    }
    function paint({ node, release }, state, slot, givenBack = false) {
      const tone = marks.get(slot)?.dataset.tone;
      setData(node, 'role', slot);
      setData(node, 'tone', state === 'over' ? 'error' : tone);
      setData(node, 'state', state);
      setData(release, 'tone', givenBack ? tone : undefined);
      setData(release, 'state', givenBack ? 'released' : undefined);
    }
    for (const slot of marks.keys()) {
      if (!Object.hasOwn(card?.slots || {}, slot)) continue;
      const held = blocksOf(card.slots[slot]?.blocks) ?? 0;
      const count = slot === activeSlot ? back : held;
      for (let i = 0; i < count && physical.length < total; i++) physical.push(addCell(slot));
    }
    while (physical.length < total) physical.push(addCell());

    return function update(estimate, over) {
      if (!estimate) {
        for (const cell of physical) {
          const own = cell.owner === activeSlot;
          paint(cell, own ? 'released' : cell.owner ? 'held' : 'free', cell.owner);
        }
        while (excess.length) excess.pop().node.remove();
        setText(reading, 'Unavailable');
        setData(preview, 'preview', '');
        gauge.setAttribute('aria-label', 'Card preview unavailable');
        return;
      }
      const needBig = estimate.blocks;
      const budget = BigInt(free) + BigInt(back);
      const ghostsBig = needBig < budget ? needBig : budget;
      let ghosts = Number(ghostsBig);
      for (const cell of physical) {
        const own = cell.owner === activeSlot;
        if (ghosts > 0 && (own || !cell.owner)) {
          paint(cell, 'ghost', activeSlot, own);
          ghosts--;
        } else if (own) paint(cell, 'released', activeSlot);
        else paint(cell, cell.owner ? 'held' : 'free', cell.owner);
      }
      const targetExcess = over > 0n ? Math.min(Number(over), maxSheetExcessCells) : 0;
      while (excess.length > targetExcess) excess.pop().node.remove();
      while (excess.length < targetExcess) {
        const cell = addCell();
        paint(cell, 'over');
        excess.push(cell);
      }
      const gibText = `${(Number(estimate.totalBytes) / gib).toFixed(1)} GiB`;
      const readingText = `${blockCount(needBig)} · ${gibText}`;
      const otherBlocks = BigInt(total) - budget;
      const usedAfter = (otherBlocks > 0n ? otherBlocks : 0n) + needBig;
      const line = over > 0n
        ? `${over} over · needs ${blockCount(over)} more${replacing > 0 ? ` (replaces ${replacing})` : ''}`
        : `${usedAfter} of ${total} blocks · fits${replacing > 0 ? ` (replaces ${replacing})` : ''}`;
      setText(reading, readingText);
      setData(preview, 'preview', line);
      gauge.setAttribute('aria-label', `Card preview: ${readingText}. ${line}`);
    };
  }

  function editSlotSettings(fieldset, save, slot, slotValue, configured, retune) {
    const field = key => fieldset.querySelector(`[data-memory-setting="${key}"]`);
    const isRoleActive = control => {
      const gate = control?.closest('[data-memory-setting-roles]');
      return !gate || gate.dataset.memorySettingRoles.split(/\s+/).includes(slot);
    };
    fieldset.hidden = false;
    for (const group of fieldset.querySelectorAll('[data-memory-setting-roles]')) {
      group.hidden = !group.dataset.memorySettingRoles.split(/\s+/).includes(slot);
    }
    const recommended = retune ? null : save.sidecar?.recommended;
    const preferred = (key, accepts, allowRecommended = true) => [
      allowRecommended ? recommended?.[key] : undefined,
      slotValue(key),
    ].find(accepts);

    const ctxField = fieldset.querySelector('[data-memory-ctx-field]');
    const ctxSlider = fieldset.querySelector('[data-memory-ctx-slider]');
    const ctxReset = fieldset.querySelector('[data-memory-ctx-reset]');
    const ctxMaxLabel = fieldset.querySelector('[data-memory-ctx-max]');
    const ctxCeilingLabel = fieldset.querySelector('[data-memory-ctx-ceiling]');
    const ctxHint = fieldset.querySelector('[data-memory-ctx-hint]');
    const advanced = fieldset.querySelector('[data-memory-advanced]');
    const advancedLine = advanced.querySelector('.ui-collapsible__line');
    const hostWarning = fieldset.querySelector('[data-memory-host-warning]');
    const hostWarningMessage = fieldset.querySelector('[data-memory-host-warning-message]');

    const ctx = field('ctx'), trained = save.sheet?.context_length;
    const maxCtx = positiveInt(trained) ? Math.min(trained, maxCtxCeiling) : maxCtxCeiling;
    ctx.max = maxCtx;
    setText(ctxMaxLabel, positiveInt(trained) ? `${digits.format(maxCtx)} trained` : `${digits.format(maxCtx)} max`);
    const initialCtx = preferred('ctx', positiveInt) ?? (positiveInt(save.ctx) ? save.ctx : '');
    ctx.value = initialCtx === '' ? '' : String(initialCtx);

    const hasModelDefault = positiveInt(save.ctx);
    ctxReset.hidden = !hasModelDefault;
    if (hasModelDefault) setText(ctxReset, `Model default (${digits.format(save.ctx)})`);

    const edited = new Set();
    const markEdited = event => {
      const key = event.target?.dataset?.memorySetting;
      if (key) edited.add(key);
    };
    fieldset.addEventListener('input', markEdited);
    fieldset.addEventListener('change', markEdited);
    // Omission keeps the slot value. Only an explicit reset while retuning sends null.
    function setFlag(payload, key, value, control = key) {
      const before = slotValue(key) ?? null;
      if (value !== before && (value !== null || (retune && edited.has(control)))) payload[key] = value;
    }
    const hasOption = (control, value) => [...control.options].some(option => option.value === value);
    function prefillSelect(key, control, allowRecommended = true) {
      const before = slotValue(key);
      if (!retune && before != null) control.options[0].textContent += ` (keeps ${before})`;
      control.value = preferred(key, value => typeof value === 'string' && hasOption(control, value), allowRecommended) ?? '';
    }
    function prefillBool(key, control, allowRecommended = false) {
      const before = slotValue(key);
      if (!retune && typeof before === 'boolean') control.options[0].textContent += ` (keeps ${before ? 'enabled' : 'disabled'})`;
      const value = preferred(key, item => typeof item === 'boolean', allowRecommended);
      control.value = value === true ? 'true' : value === false ? 'false' : '';
    }
    function prefillNumber(key, control, accepts, allowRecommended = true) {
      const before = slotValue(key);
      const value = preferred(key, accepts, allowRecommended);
      control.value = value != null ? String(value) : '';
      if (!retune && before != null) control.placeholder = `Default (keeps ${before})`;
    }

    const isIntRange = (min, max) => value => Number.isSafeInteger(value) && value >= min && (max === undefined || value <= max);
    const isFloat = accepts => value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 3.4028234663852886e38 && accepts(value);
    const isYarnExt = isFloat(v => v === -1 || (v >= 0 && v <= 1));
    const isYarnPos = isFloat(v => v === -1 || v > 0);

    const cacheK = field('cache_type_k');
    const cacheV = field('cache_type_v');
    const reasoning = field('reasoning');
    const pooling = field('pooling');
    const flash = field('flash_attn');
    const batch = field('batch');
    const ubatch = field('ubatch');
    const parallel = field('parallel');
    const cacheRam = field('cache_ram');
    const gpuLayers = field('gpu_layers');
    const kvOffload = field('kv_offload');
    const mmap = field('mmap');
    const threads = field('threads');
    const threadsBatch = field('threads_batch');
    const cpuMoe = field('cpu_moe');
    const nCpuMoe = field('n_cpu_moe');
    const swaFull = field('swa_full');
    const budget = field('reasoning_budget');
    const reasoningFormat = field('reasoning_format');
    const jinja = field('jinja');
    const chatTemplate = field('chat_template');
    const alias = field('alias');
    const temp = field('temp');
    const topP = field('top_p');
    const topK = field('top_k');
    const minP = field('min_p');
    const repeatPenalty = field('repeat_penalty');
    const repeatLastN = field('repeat_last_n');
    const presencePenalty = field('presence_penalty');
    const frequencyPenalty = field('frequency_penalty');
    const seed = field('seed');
    const nPredict = field('n_predict');
    const ropeScaling = field('rope_scaling');
    const ropeScale = field('rope_scale');
    const ropeFreqBase = field('rope_freq_base');
    const ropeFreqScale = field('rope_freq_scale');
    const yarnOrigCtx = field('yarn_orig_ctx');
    const yarnExtFactor = field('yarn_ext_factor');
    const yarnAttnFactor = field('yarn_attn_factor');
    const yarnBetaFast = field('yarn_beta_fast');
    const yarnBetaSlow = field('yarn_beta_slow');
    const host = field('host');
    const ui = field('ui');

    prefillSelect('cache_type_k', cacheK, true);
    prefillSelect('cache_type_v', cacheV, true);
    if (isRoleActive(reasoning)) prefillSelect('reasoning', reasoning, true);
    if (isRoleActive(pooling)) prefillSelect('pooling', pooling, true);

    prefillSelect('flash_attn', flash, true);
    prefillNumber('batch', batch, positiveInt);
    prefillNumber('ubatch', ubatch, positiveInt);
    prefillNumber('parallel', parallel, positiveInt);
    prefillNumber('cache_ram', cacheRam, isIntRange(0));

    prefillNumber('gpu_layers', gpuLayers, isIntRange(0, 65535), false);
    prefillBool('kv_offload', kvOffload, false);
    prefillBool('mmap', mmap, false);
    prefillNumber('threads', threads, isIntRange(1, 256), false);
    prefillNumber('threads_batch', threadsBatch, isIntRange(1, 256), false);
    if (isRoleActive(cpuMoe)) prefillBool('cpu_moe', cpuMoe, false);
    if (isRoleActive(nCpuMoe)) prefillNumber('n_cpu_moe', nCpuMoe, isIntRange(0, 65535), false);
    if (isRoleActive(swaFull)) prefillBool('swa_full', swaFull, true);

    if (isRoleActive(budget)) prefillNumber('reasoning_budget', budget, isIntRange(-1));
    if (isRoleActive(reasoningFormat)) prefillSelect('reasoning_format', reasoningFormat, false);
    if (isRoleActive(jinja)) prefillBool('jinja', jinja, false);
    if (isRoleActive(chatTemplate)) prefillSelect('chat_template', chatTemplate, false);

    if (isRoleActive(temp)) prefillNumber('temp', temp, isFloat(v => v >= 0), true);
    if (isRoleActive(topP)) prefillNumber('top_p', topP, isFloat(v => v >= 0 && v <= 1), true);
    if (isRoleActive(minP)) prefillNumber('min_p', minP, isFloat(v => v >= 0 && v <= 1), true);
    if (isRoleActive(repeatPenalty)) prefillNumber('repeat_penalty', repeatPenalty, isFloat(v => v > 0), true);
    if (isRoleActive(presencePenalty)) prefillNumber('presence_penalty', presencePenalty, isFloat(v => v >= -2 && v <= 2), true);
    if (isRoleActive(frequencyPenalty)) prefillNumber('frequency_penalty', frequencyPenalty, isFloat(v => v >= -2 && v <= 2), true);
    if (isRoleActive(topK)) prefillNumber('top_k', topK, isIntRange(0), true);
    if (isRoleActive(repeatLastN)) prefillNumber('repeat_last_n', repeatLastN, isIntRange(-1), true);
    if (isRoleActive(seed)) prefillNumber('seed', seed, isIntRange(-1, 4294967294), false);
    if (isRoleActive(nPredict)) prefillNumber('n_predict', nPredict, isIntRange(-1), false);

    if (isRoleActive(ropeScaling)) prefillSelect('rope_scaling', ropeScaling, true);
    if (isRoleActive(ropeScale)) prefillNumber('rope_scale', ropeScale, isFloat(v => v > 0), true);
    if (isRoleActive(ropeFreqBase)) prefillNumber('rope_freq_base', ropeFreqBase, isFloat(v => v > 0), true);
    if (isRoleActive(ropeFreqScale)) prefillNumber('rope_freq_scale', ropeFreqScale, isFloat(v => v > 0), true);
    if (isRoleActive(yarnOrigCtx)) prefillNumber('yarn_orig_ctx', yarnOrigCtx, isIntRange(0), true);
    if (isRoleActive(yarnExtFactor)) prefillNumber('yarn_ext_factor', yarnExtFactor, isYarnExt, true);
    if (isRoleActive(yarnAttnFactor)) prefillNumber('yarn_attn_factor', yarnAttnFactor, isYarnPos, true);
    if (isRoleActive(yarnBetaFast)) prefillNumber('yarn_beta_fast', yarnBetaFast, isYarnPos, true);
    if (isRoleActive(yarnBetaSlow)) prefillNumber('yarn_beta_slow', yarnBetaSlow, isYarnPos, true);

    const beforeAlias = slotValue('alias');
    alias.value = retune && typeof beforeAlias === 'string' ? beforeAlias : '';
    if (!retune && typeof beforeAlias === 'string' && beforeAlias.length) alias.placeholder = `Default (keeps ${beforeAlias})`;

    const inheritedHost = configured?.lan === true ? '0.0.0.0 via LAN' : '127.0.0.1';
    const beforeHost = slotValue('host');
    host.value = retune && typeof beforeHost === 'string' ? beforeHost : '';
    host.placeholder = !retune && typeof beforeHost === 'string' && beforeHost.length
      ? `Default (keeps ${beforeHost})`
      : `Default (${inheritedHost})`;

    prefillBool('ui', ui, false);

    let stops = buildCtxStops(maxCtx, save.ctx, null);
    let dragging = false;
    let deferredStopUpdate = false;
    let lastAdvancedError = false;

    function syncSliderToCtx(ctxValue) {
      if (positiveInt(ctxValue)) {
        const clamped = Math.min(ctxValue, maxCtx);
        ctxSlider.value = String(nearestStopIndex(stops, clamped));
        ctxSlider.setAttribute('aria-valuetext', `${digits.format(ctxValue)} tokens`);
      } else {
        ctxSlider.value = '0';
        ctxSlider.setAttribute('aria-valuetext', 'No context value entered');
      }
      window.CrownSlider?.sync(ctxSlider);
    }

    let lastStopArgs = null;

    function applyStopsAndCeiling(room, effectiveK, effectiveV, ctxValue, effectiveKvOffload) {
      lastStopArgs = { room, effectiveK, effectiveV, ctxValue, effectiveKvOffload };
      const vramMaxCtx = computeVramMaxCtx(save, maxCtx, room, effectiveK, effectiveV, effectiveKvOffload);
      if (dragging) {
        deferredStopUpdate = true;
      } else {
        deferredStopUpdate = false;
        stops = buildCtxStops(maxCtx, save.ctx, vramMaxCtx);
        ctxSlider.min = '0';
        ctxSlider.max = String(Math.max(0, stops.length - 1));
        ctxSlider.step = '1';
      }
      syncSliderToCtx(ctxValue);

      if (vramMaxCtx !== null && vramMaxCtx < maxCtx) {
        let pct = 0;
        if (vramMaxCtx > 0) {
          const exactIdx = stops.indexOf(vramMaxCtx);
          const idx = exactIdx >= 0 ? exactIdx : nearestStopIndex(stops, vramMaxCtx);
          pct = stops.length > 1 ? (idx / (stops.length - 1)) * 100 : 0;
        }
        ctxField.style.setProperty('--slider-ceiling-pct', `${Number(pct.toFixed(4))}%`);
        setText(ctxCeilingLabel, vramMaxCtx === 0 ? 'Cannot fit' : `Fits up to ${digits.format(vramMaxCtx)}`);
        ctxCeilingLabel.hidden = false;
      } else {
        ctxField.style.removeProperty('--slider-ceiling-pct');
        setText(ctxCeilingLabel, '');
        ctxCeilingLabel.hidden = true;
      }

      const hint = vramMaxCtx === 0
        ? 'Even 1 token does not fit on this card with the current KV cache settings.'
        : vramMaxCtx !== null && positiveInt(ctxValue) && ctxValue > vramMaxCtx
          ? `Above the ${digits.format(vramMaxCtx)}-token fit ceiling for this card.`
          : vramMaxCtx !== null && vramMaxCtx < maxCtx
            ? `Fits up to ${digits.format(vramMaxCtx)} tokens on this card.`
            : '';
      setText(ctxHint, hint);
      return vramMaxCtx;
    }

    function readInt(control, accepts) {
      const raw = control.value;
      if (raw === '') return { value: null, invalid: false };
      const num = control.valueAsNumber;
      const valid = control.validity.valid && accepts(num);
      return { value: valid ? (Object.is(num, -0) ? 0 : num) : null, invalid: !valid };
    }

    function readFloat(control, accepts) {
      const raw = control.value;
      if (raw === '') return { value: null, invalid: false };
      const num = Number(raw);
      const valid = control.validity.valid && isFloat(accepts)(num);
      return { value: valid ? (Object.is(num, -0) ? 0 : num) : null, invalid: !valid };
    }

    function readBool(control) {
      return control.value === 'true' ? true : control.value === 'false' ? false : null;
    }

    function readState() {
      const ctxRaw = ctx.value;
      const context = ctxRaw !== '' && ctx.validity.valid && positiveInt(ctx.valueAsNumber) ? ctx.valueAsNumber : null;
      const payload = { model: save.file, ctx: context };

      setFlag(payload, 'cache_type_k', cacheK.value === '' ? null : cacheK.value);
      setFlag(payload, 'cache_type_v', cacheV.value === '' ? null : cacheV.value);
      if (isRoleActive(reasoning)) setFlag(payload, 'reasoning', reasoning.value === '' ? null : reasoning.value);
      if (isRoleActive(pooling)) setFlag(payload, 'pooling', pooling.value === '' ? null : pooling.value);

      let errorMessage = '';
      let advancedError = false;
      const setAdvError = msg => {
        if (!errorMessage) errorMessage = msg;
        advancedError = true;
      };
      const readActiveInt = (key, control, accepts, msg) => {
        if (!isRoleActive(control)) return;
        const result = readInt(control, accepts);
        if (result.invalid) setAdvError(msg);
        else setFlag(payload, key, result.value);
      };
      const readActiveFloat = (key, control, accepts, msg) => {
        if (!isRoleActive(control)) return;
        const result = readFloat(control, accepts);
        if (result.invalid) setAdvError(msg);
        else setFlag(payload, key, result.value);
      };
      const readActiveBool = (key, control) => {
        if (!isRoleActive(control)) return;
        setFlag(payload, key, readBool(control));
      };
      const readActiveSelect = (key, control) => {
        if (!isRoleActive(control)) return;
        setFlag(payload, key, control.value === '' ? null : control.value);
      };

      setFlag(payload, 'flash_attn', flash.value === '' ? null : flash.value);
      readActiveInt('batch', batch, positiveInt, 'Enter a whole batch size of 1 or more, or leave it blank.');
      readActiveInt('ubatch', ubatch, positiveInt, 'Enter a whole micro-batch size of 1 or more, or leave it blank.');
      readActiveInt('parallel', parallel, positiveInt, 'Enter a whole parallel requests count of 1 or more, or leave it blank.');
      readActiveInt('cache_ram', cacheRam, isIntRange(0), 'Enter a whole RAM cache limit of 0 or more, or leave it blank.');

      readActiveInt('gpu_layers', gpuLayers, isIntRange(0, 65535), 'Enter a whole GPU layers count from 0 to 65535, or leave it blank.');
      readActiveBool('kv_offload', kvOffload);
      readActiveBool('mmap', mmap);
      readActiveInt('threads', threads, isIntRange(1, 256), 'Enter a whole CPU threads count from 1 to 256, or leave it blank.');
      readActiveInt('threads_batch', threadsBatch, isIntRange(1, 256), 'Enter a whole CPU batch threads count from 1 to 256, or leave it blank.');
      readActiveBool('cpu_moe', cpuMoe);
      readActiveInt('n_cpu_moe', nCpuMoe, isIntRange(0, 65535), 'Enter a whole expert layers count from 0 to 65535, or leave it blank.');
      readActiveBool('swa_full', swaFull);

      readActiveInt('reasoning_budget', budget, isIntRange(-1), 'Enter a whole reasoning budget of −1 or more, or leave it blank.');
      readActiveSelect('reasoning_format', reasoningFormat);
      readActiveBool('jinja', jinja);
      readActiveSelect('chat_template', chatTemplate);

      readActiveFloat('temp', temp, v => v >= 0, 'Enter a temperature of 0 or more, or leave it blank.');
      readActiveFloat('top_p', topP, v => v >= 0 && v <= 1, 'Enter a top-p value from 0 to 1, or leave it blank.');
      readActiveFloat('min_p', minP, v => v >= 0 && v <= 1, 'Enter a min-p value from 0 to 1, or leave it blank.');
      readActiveFloat('repeat_penalty', repeatPenalty, v => v > 0, 'Enter a repeat penalty greater than 0, or leave it blank.');
      readActiveFloat('presence_penalty', presencePenalty, v => v >= -2 && v <= 2, 'Enter a presence penalty from −2 to 2, or leave it blank.');
      readActiveFloat('frequency_penalty', frequencyPenalty, v => v >= -2 && v <= 2, 'Enter a frequency penalty from −2 to 2, or leave it blank.');
      readActiveInt('top_k', topK, isIntRange(0), 'Enter a whole top-k value of 0 or more, or leave it blank.');
      readActiveInt('repeat_last_n', repeatLastN, isIntRange(-1), 'Enter a whole repeat penalty window of −1 or more, or leave it blank.');
      readActiveInt('seed', seed, isIntRange(-1, 4294967294), 'Enter a whole seed from −1 to 4294967294, or leave it blank.');
      readActiveInt('n_predict', nPredict, isIntRange(-1), 'Enter a whole reply token limit of −1 or more, or leave it blank.');

      readActiveSelect('rope_scaling', ropeScaling);
      readActiveFloat('rope_scale', ropeScale, v => v > 0, 'Enter a context scale factor greater than 0, or leave it blank.');
      readActiveFloat('rope_freq_base', ropeFreqBase, v => v > 0, 'Enter a position frequency base greater than 0, or leave it blank.');
      readActiveFloat('rope_freq_scale', ropeFreqScale, v => v > 0, 'Enter a position frequency scale greater than 0, or leave it blank.');
      readActiveFloat('yarn_ext_factor', yarnExtFactor, v => v === -1 || (v >= 0 && v <= 1), 'Enter −1 or a YaRN extrapolation factor from 0 to 1, or leave it blank.');
      readActiveFloat('yarn_attn_factor', yarnAttnFactor, v => v === -1 || v > 0, 'Enter −1 or a YaRN attention factor greater than 0, or leave it blank.');
      readActiveFloat('yarn_beta_fast', yarnBetaFast, v => v === -1 || v > 0, 'Enter −1 or a YaRN fast beta greater than 0, or leave it blank.');
      readActiveFloat('yarn_beta_slow', yarnBetaSlow, v => v === -1 || v > 0, 'Enter −1 or a YaRN slow beta greater than 0, or leave it blank.');
      readActiveInt('yarn_orig_ctx', yarnOrigCtx, isIntRange(0), 'Enter a whole YaRN original context of 0 or more, or leave it blank.');

      const rawAlias = alias.value;
      const aliasInvalid = rawAlias !== '' && !isValidAlias(rawAlias);
      if (aliasInvalid) setAdvError('Model alias may use letters, numbers, dots, underscores, and hyphens (1–128 chars, not starting with -).');
      else setFlag(payload, 'alias', rawAlias === '' ? null : rawAlias);

      const rawHost = host.value;
      const hostInvalid = rawHost !== '' && !isValidIpv4(rawHost);
      if (hostInvalid) setAdvError('Enter a valid IPv4 bind address (for example 127.0.0.1 or 0.0.0.0), or leave it blank.');
      else setFlag(payload, 'host', rawHost === '' ? null : rawHost);

      setFlag(payload, 'ui', readBool(ui));

      const effective = key => Object.hasOwn(payload, key) ? payload[key] : slotValue(key);
      const effectiveFlash = effective('flash_attn');
      const effectiveValueCache = effective('cache_type_v');
      if (effectiveFlash === 'off' && quantizedVTypes.has(effectiveValueCache)) {
        setAdvError('Quantized Value KV cache requires Flash attention to be On or Auto.');
      }
      if (isRoleActive(cpuMoe) && effective('cpu_moe') === true
        && Number.isSafeInteger(effective('n_cpu_moe')) && effective('n_cpu_moe') > 0) {
        setAdvError('Choose either Run expert weights on CPU or a positive Expert layers on CPU count, not both.');
      }
      if (isRoleActive(ropeScale) && effective('rope_scale') != null && effective('rope_freq_scale') != null) {
        setAdvError('Set either Context scale factor or Position frequency scale, not both.');
      }
      if (isRoleActive(ropeScaling)) {
        const scaling = effective('rope_scaling');
        if (scaling === 'none' && ropeNoneConflictKeys.some(key => effective(key) != null)) {
          setAdvError('Context scaling method is None; clear scaling and YaRN fields or choose Linear or YaRN.');
        } else if (scaling === 'linear' && yarnKeys.some(key => effective(key) != null)) {
          setAdvError('YaRN fields require Context scaling method to be YaRN or Default.');
        }
      }

      const effectiveHost = hostInvalid ? null : effective('host');
      const nonLoopback = !hostInvalid && (
        typeof effectiveHost === 'string' && effectiveHost !== ''
          ? !isLoopbackIpv4(effectiveHost)
          : configured?.lan === true
      );
      const shownHost = typeof effectiveHost === 'string' && effectiveHost !== '' ? effectiveHost : '0.0.0.0';
      const uiEnabled = effective('ui') !== false;
      hostWarning.hidden = !nonLoopback;
      if (nonLoopback) {
        setText(hostWarningMessage, uiEnabled
          ? `This slot will listen on ${shownHost}, reachable from other devices on your network. The model server's built-in web interface is also enabled unless you turn it off below.`
          : `This slot will listen on ${shownHost}, reachable from other devices on your network. The model server's built-in web interface is disabled.`);
      }

      let customCount = 0;
      for (const key of advancedKeys) {
        const control = field(key);
        if (!isRoleActive(control)) continue;
        const val = effective(key);
        if (val !== null && val !== undefined && val !== '') customCount++;
      }
      setText(advancedLine, customCount === 0 ? 'Using defaults' : `${customCount} custom`);

      if (advancedError && !lastAdvancedError) advanced.open = true;
      lastAdvancedError = advancedError;

      return { payload, errorMessage, advancedError, maxCtx, effective };
    }

    const onSliderInput = () => {
      const value = stops[Number(ctxSlider.value)];
      if (!positiveInt(value)) return;
      ctx.value = String(value);
      edited.add('ctx');
      ctxSlider.setAttribute('aria-valuetext', `${digits.format(value)} tokens`);
      window.CrownSlider?.sync(ctxSlider);
    };
    const onPointerDown = () => { dragging = true; };
    const onPointerEnd = () => {
      if (!dragging) return;
      dragging = false;
      if (deferredStopUpdate && lastStopArgs) {
        deferredStopUpdate = false;
        const { room, effectiveK, effectiveV, ctxValue, effectiveKvOffload } = lastStopArgs;
        applyStopsAndCeiling(room, effectiveK, effectiveV, ctxValue, effectiveKvOffload);
      }
    };
    const onResetClick = () => {
      if (!hasModelDefault) return;
      ctx.value = String(save.ctx);
      edited.add('ctx');
      syncSliderToCtx(save.ctx);
      ctx.dispatchEvent(new Event('change', { bubbles: true }));
    };

    ctxSlider.addEventListener('input', onSliderInput);
    ctxSlider.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    ctxReset.addEventListener('click', onResetClick);

    const dispose = () => {
      ctxSlider.removeEventListener('input', onSliderInput);
      ctxSlider.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      ctxReset.removeEventListener('click', onResetClick);
    };

    return {
      readState,
      applyStopsAndCeiling,
      openAdvanced: () => { advanced.open = true; },
      dispose,
    };
  }

  function openSaveSheet(save, slot, status, data) {
    if (!active() || busy || saveDialog.open || current !== data) return;
    cleanupSaveSheet?.();
    cleanupSaveSheet = null;
    onSlotConfirm = null;
    const sheet = clone('save-sheet'), header = save.sheet;
    const part = key => sheet.querySelector(`[data-memory-sheet-${key}]`);
    const card = data.card.ok ? data.card.value : null;
    const observed = card?.slots?.[slot], config = data.config.value;
    const configured = config?.value?.slots?.[slot];
    const retune = !!observed && slotModel(card, config, slot) === save.file;
    const replacing = !retune && observed?.model ? blocksOf(observed.blocks) : null;
    const canTune = !!observed && save.selectable !== false;
    const slotValue = key => Object.hasOwn(observed, key) ? observed[key] : configured?.[key];
    const modelName = header?.name;
    const title = typeof modelName === 'string' && modelName.trim() ? modelName : save.file;
    part('name').textContent = title;
    const subtitle = part('subtitle');
    if (title === save.file) subtitle.remove();
    else subtitle.textContent = save.file;
    const mark = marks.get(slot), role = part('role');
    if (mark) role.replaceWith(mark.cloneNode(true));
    else if (save.role) role.querySelector('.ui-status-mark__word').textContent = save.role;
    else role.remove();

    const blockText = (need, ctx) => `${blockCount(need)}${positiveInt(ctx) ? ` at ${digits.format(ctx)} context` : ''}`;
    const need = blocksOf(save.blocks);
    const type = header?.file_type, pooling = header?.pooling_type;
    let mmprojFact = null;
    if (slot === 'ear' || slot === 'eye') {
      if (typeof save.mmproj === 'string' && save.mmproj.trim()) {
        const pSize = formatSize(save.mmproj_bytes);
        mmprojFact = pSize ? `${save.mmproj.trim()} · ${pSize}` : save.mmproj.trim();
      } else if (Object.hasOwn(save, 'mmproj') && save.mmproj === null) {
        mmprojFact = 'Missing (required)';
      } else {
        mmprojFact = 'Unavailable';
      }
    }
    const diskBytes = Number.isFinite(save.file_bytes) && save.file_bytes > 0 ? save.file_bytes : save.bytes;
    const facts = {
      vectors: positiveInt(header?.embedding_length) ? dims(header.embedding_length) : null,
      pooling: slot === 'embed' || slot === 'rerank'
        ? (normalizePooling(pooling) ?? (Number.isInteger(pooling) ? `type ${pooling}` : (typeof pooling === 'string' && pooling.trim() ? pooling.trim() : null)))
        : null,
      reasoning: slot === 'brain' && typeof header?.reasoning_capable === 'boolean' ? (header.reasoning_capable ? 'Supported' : 'Not detected') : null,
      mmproj: mmprojFact,
      architecture: save.architecture,
      bytes: formatSize(diskBytes),
      blocks: need === null ? null : blockText(need, save.ctx),
      parameters: header?.size_label,
      context: positiveInt(header?.context_length) ? `${digits.format(header.context_length)} tokens` : null,
      quantisation: Number.isInteger(type) ? fileTypes[type] ?? `type ${type}` : null,
      licence: header?.licence,
    };
    const group = part('facts');
    const blockFact = group.querySelector('[data-memory-sheet-fact="blocks"]');
    for (const fact of group.querySelectorAll('[data-memory-sheet-fact]')) {
      if (canTune && fact === blockFact) continue;
      const value = facts[fact.dataset.memorySheetFact];
      if (value == null || (typeof value === 'string' && !value.trim())) fact.parentElement.remove();
      else fact.textContent = value;
    }
    if (!group.querySelector('dd')) group.remove();

    const sidecar = part('sidecar');
    for (const key of ['summary', 'notes']) {
      const node = part(key), text = save.sidecar?.[key];
      if (typeof text !== 'string' || !text.trim()) continue;
      node.textContent = text;
      node.hidden = sidecar.hidden = false;
    }
    renderEffectiveSection(sheet, observed, retune);

    const statusMark = part('status').querySelector('.ui-status-mark');
    const statusWord = statusMark.querySelector('.ui-status-mark__word');
    statusWord.textContent = status;
    const confirm = saveDialog.querySelector('[data-memory-sheet-slot]');
    const dimWarning = part('dim-warning');
    const dimMessage = part('dim-message');
    const applyWarning = text => {
      dimWarning.hidden = !text;
      if (dimMessage.textContent !== text) dimMessage.textContent = text;
      if (text) confirm.setAttribute('aria-describedby', dimMessage.id);
      else confirm.removeAttribute('aria-describedby');
    };
    confirm.disabled = true;
    confirm.textContent = 'Load';
    applyWarning(embedVectorWarning(save, card, configured, observed ? (slotValue('pooling') ?? null) : null));
    if (retune) confirm.textContent = 'Apply settings';
    else if (observed?.model) confirm.textContent = 'Swap in';
    if (canTune) {
      const settings = part('settings');
      const controller = editSlotSettings(settings, save, slot, slotValue, configured, retune);
      let sheetAlive = true;
      const chatTemplateSelect = settings.querySelector('[data-memory-setting="chat_template"]');
      const applySchema = schema => {
        if (!sheetAlive) return;
        syncChatTemplateOptions(chatTemplateSelect, schema);
        bindFieldHelp(settings, schema, slot, save);
      };
      applySchema(schemaCache);
      if (!schemaCache) {
        void fetchSchema(false).then(applySchema);
      }
      const schemaRetry = settings.querySelector('[data-memory-schema-retry]');
      const onSchemaRetry = () => {
        if (!schemaRetry || schemaRetry.disabled) return;
        schemaRetry.disabled = true;
        void fetchSchema(true).then(next => {
          schemaRetry.disabled = false;
          applySchema(next);
        });
      };
      schemaRetry?.addEventListener('click', onSchemaRetry);
      cleanupSaveSheet = () => {
        sheetAlive = false;
        schemaRetry?.removeEventListener('click', onSchemaRetry);
        controller.dispose();
      };
      const updateGauge = drawSheetGauge(part('gauge'), card, slot, observed, replacing);
      const room = BigInt(Math.min(blocksOf(card.total_blocks) ?? Infinity,
        (blocksOf(card.free_blocks) ?? 0) + (blocksOf(observed.blocks) ?? 0)));
      statusMark.setAttribute('aria-live', 'polite');
      function preview() {
        const { payload, errorMessage, advancedError, maxCtx, effective } = controller.readState();
        applyWarning(embedVectorWarning(save, card, configured, effective('pooling')));
        const kvOff = effective('kv_offload');
        const estimate = payload.ctx === null ? null : candidateEstimate(save, payload.ctx, effective('cache_type_k'), effective('cache_type_v'), kvOff);
        const blocks = estimate?.blocks ?? null;
        const over = blocks !== null && blocks > room ? blocks - room : 0n;
        controller.applyStopsAndCeiling(room, effective('cache_type_k'), effective('cache_type_v'), payload.ctx, kvOff);
        updateGauge(estimate, over);
        blockFact.textContent = blocks === null ? 'Unavailable' : blockText(blocks, payload.ctx);
        const line = payload.ctx === null ? `Enter a whole context size from 1 to ${digits.format(maxCtx)} tokens.`
          : errorMessage ? errorMessage
          : blocks === null ? 'Block count unavailable for these settings'
          : `${over ? `${over} over` : 'fits'} · ${blockCount(blocks)}${replacing > 0 ? ` (replaces ${replacing})` : ''}`;
        if (statusWord.textContent !== line) statusWord.textContent = line;
        statusMark.dataset.tone = blocks === null || errorMessage ? 'idle' : over ? 'stopped' : 'good';
        confirm.disabled = busy || current !== data || blocks === null || over > 0n || !!errorMessage;
        return { payload, advancedError };
      }
      settings.addEventListener('input', preview);
      settings.addEventListener('change', preview);
      onSlotConfirm = async () => {
        const { payload, advancedError } = preview();
        if (advancedError) controller.openAdvanced();
        if (confirm.disabled) return;
        const operation = retune ? 'settings' : observed?.model ? 'swap' : 'load';
        const pending = change(`/memory/slot/${slot}`, payload, part('feedback'), operation);
        preview();
        await pending;
        preview();
      };
      preview();
    }
    saveSheetBody.replaceChildren(sheet);
    saveDialog.showModal();
  }

  function replaceRows(rendered, frame) {
    previewRow = null;
    if (saveDialog.open) saveDialog.close();
    if (frame) gaugeHost.replaceChildren(frame);
    else gaugeHost.replaceChildren();
    content.replaceChildren(rendered);
    pointing.clear();
  }

  function draw(data) {
    const { card: cr, library: lr, config: conf } = data;
    const card = cr.ok ? cr.value : null, library = lr.ok && Array.isArray(lr.value.saves) ? lr.value.saves : [];
    const noGpu = !cr.ok && (cr.value?.first_missing_signal ?? cr.value?.firstMissingSignal) === 'local-ai-no-gpu';
    const free = blocksOf(card?.free_blocks) ?? 0;
    const configuredSlots = conf.ok ? conf.value?.value?.slots : null;
    const savedRoles = new Set(library.map(save => save.role));
    for (const [slot, part] of Object.entries(optionalRoleParts)) {
      const visible = Object.hasOwn(card?.slots ?? {}, slot) || Object.hasOwn(configuredSlots ?? {}, slot)
        || savedRoles.has(roleOfSlot[slot]);
      const explanation = panel.querySelector(`[data-explain-card="${part}"]`);
      if (explanation) explanation.hidden = !visible;
    }
    // Declarations from the card alone supply On Card rows and authorize Shelf loads.
    // A Shelf role is already projected by the presence of its matching save.
    const slots = new Map([...marks.keys()].filter(slot => Object.hasOwn(card?.slots || {}, slot)).map(slot => {
      const record = card.slots[slot];
      const model = slotModel(card, conf.value, slot);
      return [slot, { model, blocks: model ? blocksOf(record?.blocks) : 0, size: Number(record?.held_gib ?? NaN) }];
    }));
    const panes = clone('panes');
    const onCard = panes.querySelector('[data-memory-slots]');
    const shelf = panes.querySelector('[data-memory-shelf]');
    const slotList = onCard.querySelector('ul');
    let frame, preview = null;
    if (card) {
      frame = clone('card');
      const show = drawGauge(frame, card, slots, free);
      preview = row => {
        const slot = row?.dataset.memorySlotRow;
        if (slot) show(undefined, slot);
        else show(row ? library[Number(row.dataset.memoryPreviewRow)] : undefined);
      };
      for (const [slot, held] of slots) {
        const row = clone('slot').firstElementChild;
        const explainPart = slotExplainParts[slot];
        if (explainPart) row.dataset.explainPart = explainPart;
        let label = `Empty · room for ${blockCount(free)}`;
        const status = held.model ? `${Number.isFinite(held.size) ? held.size.toFixed(1) : '—'} GiB · ${blockCount(held.blocks ?? '—')}` : '';
        if (held.model) {
          row.dataset.memorySlotRow = slot;
          row.tabIndex = 0;
          const record = card.slots[slot];
          const save = library.find(item => item.file === held.model && roles[item.role] === slot) ?? {
            file: held.model, role: record?.role, blocks: held.blocks, ctx: record?.ctx,
            mmproj: record?.mmproj,
            sheet: {embedding_length: record?.embedding_length}, selectable: false,
          };
          const opener = clone('save-opener');
          opener.textContent = name(held.model);
          opener.setAttribute('aria-label', `Open settings for ${opener.textContent}`);
          opener.addEventListener('click', () => openSaveSheet(save, slot,
            save.selectable === false ? 'Settings unavailable for this model' : status, data));
          label = opener;
        }
        const eject = writeRow(row, slot, label, status);
        if (held.model) {
          eject.dataset.memoryEject = slot;
          eject.disabled = false;
        } else eject.remove();
        slotList.append(row);
      }
    } else {
      onCard.querySelector('[data-memory-clear-non-brain]').hidden = true;
      slotList.replaceWith(noGpu ? clone('empty') : paragraph(sentence(cr.value)));
    }

    const shelfBody = shelf.querySelector('.ui-pane-frame__body') || shelf;
    const list = shelf.querySelector('ul') || shelfBody;
    const hasList = list !== shelfBody;
    const total = blocksOf(card?.total_blocks);
    const oversized = clone('oversized');
    const oversizedList = oversized.querySelector('ul');
    const loaded = new Set([...slots.values()].map(slot => slot.model).filter(Boolean));
    library.forEach((save, index) => {
      if (loaded.has(save.file)) return;
      const slot = roles[save.role];
      const held = slots.get(slot);
      const replacing = held?.model ? blocksOf(held.blocks) : null;
      const need = blocksOf(save.blocks);
      const tooLarge = total !== null && need !== null && need > total;
      const allowed = !tooLarge && !!held && save.fits === true && save.selectable !== false;
      const word = marks.get(slot)?.textContent;
      const over = need !== null && held ? shortage(need, free, held.blocks) : 0;
      let status;
      if (need === null) status = 'Block count unavailable';
      else if (!tooLarge && held && save.fits === true) status = `fits · ${blockCount(need)}`;
      else status = over ? `${over} over · ${blockCount(need)}` : blockCount(need);
      if (need !== null && replacing > 0) status += ` (replaces ${replacing})`;
      if (save.role === 'embedding' && positiveInt(save.sheet?.embedding_length)) status = `${dims(save.sheet.embedding_length)} · ${status}`;
      const row = clone('shelf-row').firstElementChild;
      row.dataset.memoryPreviewRow = index;
      row.tabIndex = 0;
      const opener = clone('save-opener');
      opener.textContent = word || !save.role ? displayModel(save.file) : `${save.role} · ${displayModel(save.file)}`;
      opener.title = save.file;
      opener.setAttribute('aria-label', `Open model details for ${opener.textContent}`);
      const button = writeRow(row, slot, opener, status);
      if (held?.model) button.textContent = 'Swap in';
      button.dataset.memorySave = index; button.disabled = !allowed;
      if (embedVectorWarning(save, card, conf?.value?.slots?.[slot], null)) {
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', saveDialog.id);
      }
      opener.addEventListener('click', () => openSaveSheet(save, slot, status, data));
      (tooLarge ? oversizedList : list).append(row);
    });
    const oversizedCount = oversizedList.childElementCount;
    if (!list.childElementCount) {
      if (hasList) list.hidden = true;
      const message = !lr.ok ? sentence(lr.value)
        : oversizedCount ? 'No unloaded shelf models fit this HomeSI.'
        : library.length ? 'All shelf models are loaded on the card.'
        : lr.value.refreshing === true ? 'Reading the shelf…' : 'No models on the shelf.';
      shelfBody.append(paragraph(message));
    }
    if (oversizedCount) {
      oversized.classList.add('memory-shelf-oversized');
      oversized.querySelector('summary').firstElementChild.textContent = `Too large for this HomeSI's ${total} blocks (${oversizedCount})`;
      oversized.open = content.querySelector('[data-memory-shelf-oversized]')?.open === true;
      shelfBody.append(oversized);
    }
    replaceRows(panes, frame);
    previewRow = preview;
  }

  function aim(source, row) {
    if (!row && !pointing.has(source)) return;
    pointing.delete(source);
    if (row) pointing.set(source, row);
    previewRow?.([...pointing.values()].at(-1));
  }
  function memoryRow(target) {
    const row = target?.closest?.('[data-memory-preview-row], [data-memory-slot-row]');
    return row && content.contains(row) ? row : null;
  }
  function boundary(event, source, entering) {
    const row = memoryRow(event.target), other = memoryRow(event.relatedTarget);
    if (row && row !== other) aim(source, entering ? row : other);
  }
  content.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') boundary(event, 'pointer', true); });
  content.addEventListener('pointerout', event => { if (event.pointerType !== 'touch') boundary(event, 'pointer', false); });
  content.addEventListener('focusin', event => boundary(event, 'focus', true));
  content.addEventListener('focusout', event => boundary(event, 'focus', false));
  document.addEventListener('pointerdown', event => aim('touch', event.pointerType === 'touch' ? memoryRow(event.target) : null));
  content.addEventListener('pointercancel', event => { if (event.pointerType === 'touch') aim('touch', null); });

  async function refresh() {
    if (!active()) return;
    current = null;
    const turn = ++generation;
    const readingRevision = revision.value;
    pendingRevision = readingRevision;
    syncActions();
    // The edition and Nap reads do not wait on a graphics-card or shelf read.
    const memory = read('memory').catch(() => ({ok: false})).then(result => {
      if (!active() || turn !== generation) return;
      renderEdition(result);
      return refreshNap();
    });
    try {
      const [card, library, config] = await Promise.all(['card', 'library', 'config'].map(kind =>
        read(kind, {}, AbortSignal.timeout(5000)).catch(() => ({ok: false, value: null}))));
      if (!active() || turn !== generation) return;
      if (!card.ok && !library.ok && !config.ok) {
        current = null;
        replaceRows('The graphics card and model shelf are unavailable. Please try again.');
        syncActions();
        return;
      }
      current = {card, library, config}; draw(current);
      syncActions();
      drawnRevision = readingRevision;
    } finally {
      await memory;
      if (turn === generation) pendingRevision = null;
    }
  }
  function setBusy(value) {
    busy = value;
    syncActions(); syncKanban(); syncCheckin();
  }
  async function memoryAction(path, method, payload, attendance, unavailable, accepts = value => value?.ok === true) {
    if (attendance === null) return {error: unavailable};
    try {
      const requestBody = JSON.stringify(payload);
      const response = await window.noesisFetchAttended(path, () => {
        const freshAttendance = window.noesisAttendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method, cache:'no-store', redirect:'error',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
      });
      const value = await response.json();
      if (response.ok && value?.ok !== false && value?.converged !== false && accepts(value)) return {value};
      const error = sentence(value, unavailable);
      return {value, error, status: response.status};
    } catch (_) { return {error: unavailable}; }
  }
  async function saveCheckin(enabled) {
    if (!active() || !assistantDialog.open || checkinControls.disabled) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const payload = {enabled};
    if (enabled) {
      payload.frequency = checkinFrequency.value;
      payload.time = checkinTime.value;
      if (!checkinClock.test(payload.time)) {
        setText(checkinFeedback, 'Choose a time of day.');
        checkinTime.focus();
        return;
      }
      if (payload.frequency === 'weekly') {
        payload.days = checkinDays.filter(input => input.checked).map(input => Number(input.value));
        if (!payload.days.length) {
          setText(checkinFeedback, 'Choose at least one day of the week.');
          checkinDays[0].focus();
          return;
        }
      } else if (payload.frequency === 'monthly') {
        payload.day_of_month = Number(checkinMonthDay.value);
      }
    }
    const selected = visit;
    checkinChanging = true; ++assistantTurn; syncCheckin();
    setText(checkinFeedback, 'Saving check-in schedule…');
    try {
      const {value, error} = await memoryAction('/memory/hermes-checkin', 'POST', payload, attendance,
        'Could not confirm the check-in schedule.', value => value?.ok === true && checkinDescription(value) !== null);
      if (!active() || selected !== visit) return;
      if (error) {
        if (!enabled) { checkinDirty = false; fillCheckin(); }
        setText(checkinFeedback, error);
        return;
      }
      const description = checkinDescription(value);
      checkinReceiptPending ||= description !== checkinDescription(checkinState);
      checkinState = value;
      checkinDirty = false;
      fillCheckin();
      setText(checkinStatus, description);
      setText(checkinFeedback, description === checkinDescription(payload)
        ? (enabled ? 'Check-in schedule saved.' : 'Proactive check-ins are off.')
        : 'The saved schedule differs from your selection. Please check it and try again.');
    } finally {
      ++assistantTurn; checkinChanging = false; syncCheckin();
      if (active()) refreshAssistant();
    }
  }
  async function setKanbanManager(event) {
    if (!kanbanChoices.includes(event.target)) return;
    const requested = event.target.value;
    const previous = kanbanPosition;
    // Keep the radio group on the last observed value until the write is confirmed.
    kanbanChoices.forEach(choice => { choice.checked = choice.value === previous; });
    if (!active() || !assistantDialog.open || busy ||
      kanbanReading || kanbanChanging || !previous || requested === previous) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const selected = visit, position = requested;
    kanbanChanging = true; ++assistantTurn; syncKanban(); syncActions();
    setText(kanbanFeedback, 'Saving task board automation…');
    window.showNoesisToast('Saving task board automation…', 'info');
    try {
      const {value, error} = await memoryAction('/memory/hermes-kanban-manager', 'POST', {position}, attendance,
        'Could not confirm the task board change.', value => value?.ok === true && ['ours', 'theirs', 'none', 'mixed'].includes(kanbanReceipt(value).position));
      if (!active() || selected !== visit) return;
      if (error) {
        setText(kanbanFeedback, sentence({signal: kanbanSignal(value)}, error));
        window.showNoesisToast('Could not confirm the task board change.', 'error');
      } else {
        const state = kanbanReceipt(value);
        renderKanban(state);
        setText(kanbanFeedback, state.position === position ? 'Task board automation saved.'
          : 'The reported mode differs from your selection. Please check the status.');
        const confirmed = state.position === position;
        window.showNoesisToast(kanbanFeedback.textContent, confirmed ? 'success' : 'error');
      }
    } finally {
      ++assistantTurn; kanbanChanging = false; syncKanban(); syncActions();
      if (active()) refreshAssistant();
    }
  }
  async function setHermesBrain() {
    const requested = hermesToggle.checked;
    const previous = hermesBrain?.use_local_brain === true;
    // The switch reflects the last read, not an optimistic write.
    hermesToggle.checked = previous;
    if (!active() || !assistantDialog.open || hermesToggle.disabled || requested === previous) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const restart = hermesRestart.checked;
    const selected = visit;
    ++assistantTurn;
    setBusy(true);
    hermesFeedback.textContent = hermesDialogFeedback.textContent = 'Changing the assistant model…';
    window.showNoesisToast('Changing the assistant model…', 'info');
    try {
      const {value, error} = await memoryAction('/memory/hermes-local-brain', 'POST',
        {use_local_brain: requested, restart_gateway: restart}, attendance, 'Could not confirm the assistant model change.');
      const message = error
        ? ((value?.mutation_performed ?? value?.mutationPerformed) === true
            && (value?.first_missing_signal ?? value?.firstMissingSignal) === 'hermes-local-brain-gateway-restart-failed'
          ? 'The model changed, but the assistant could not restart.' : error)
        : (value.gateway_restarted === true ? 'Model changed and the assistant restarted.' : 'Model changed. The assistant was not restarted.');
      if (active() && visit === selected) {
        hermesFeedback.textContent = hermesDialogFeedback.textContent = message;
        window.showNoesisToast(error ? 'Could not complete the assistant model change. Check the status.' : message, error ? 'error' : 'success');
      }
      await refresh();
    } finally { ++assistantTurn; setBusy(false); refreshAssistant(); }
  }
  async function clearNonBrain() {
    if (!active() || busy) return;
    const slots = filledNonBrain();
    const attendance = window.noesisAttendanceHeaders();
    if (!slots.length || attendance === null) return;
    const selected = visit;
    setBusy(true);
    feedback.textContent = 'Unloading everything except Text-to-Text…';
    window.showNoesisToast('Unloading everything except Text-to-Text…', 'info');
    const cleared = [], messages = [];
    try {
      for (const slot of slots) {
        const currentAttendance = window.noesisAttendanceHeaders();
        if (!active() || visit !== selected || currentAttendance === null || currentAttendance['x-caduceus-attendance'] !== attendance['x-caduceus-attendance']) {
          messages.push('Stopped clearing slots after leaving SI.');
          break;
        }
        const {error} = await memoryAction(`/memory/slot/${slot}`, 'PUT', {model:null}, attendance, 'Could not confirm ejection.');
        if (error) messages.push(`Couldn't unload ${slotLabel(slot)}: ${error}`);
        else cleared.push(slot);
      }
      if (cleared.length) messages.unshift(`Unloaded ${cleared.map(slotLabel).join(', ')}.`);
      await refresh();
      if (active() && visit === selected) {
        feedback.textContent = messages.join(' ');
        const complete = cleared.length === slots.length;
        window.showNoesisToast(complete ? 'Other memory slots cleared.' : 'Could not clear every memory slot. Check the results.',
          complete ? 'success' : 'error');
      }
    } finally { setBusy(false); }
  }
  const slotActionCopy = {
    load: ['Loading the model…', 'Model loaded.'],
    swap: ['Swapping the model…', 'Model swapped.'],
    eject: ['Ejecting the model…', 'Model ejected.'],
    settings: ['Applying slot settings…', 'Slot settings applied.'],
  };
  async function change(path, payload, report = feedback, operation = payload.model === null ? 'eject' : 'load') {
    // No action, including eject, may reach Caduceus without a successful GPU card read.
    if (!active() || busy || !current?.card?.ok) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const selected = visit;
    const fromSheet = saveSheetBody.contains(report);
    const [action, success] = slotActionCopy[operation];
    if (fromSheet) report.hidden = false;
    const showFeedback = message => {
      report.textContent = message;
      if (fromSheet) feedback.textContent = message;
    };
    setBusy(true); showFeedback('Working…');
    window.showNoesisToast(action, 'info');
    const unavailable = 'Memory could not be changed. Please try again.';
    let message = '', invalidSettings = false;
    try {
      const requestBody = JSON.stringify(payload);
      const response = await window.noesisFetchAttended(path, () => {
        const freshAttendance = window.noesisAttendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'PUT', cache:'no-store', headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
      });
      const text = (await response.text()).trim();
      invalidSettings = fromSheet && response.status === 422;
      try {
        const value = JSON.parse(text);
        if (!response.ok || !value || typeof value !== 'object' || value.ok === false || value.converged === false) message = sentence(value, unavailable);
      } catch (_) {
        const plain = response.headers.get('content-type')?.startsWith('text/plain');
        message = !response.ok && plain && text ? text : unavailable;
      }
    } catch (_) { message = unavailable; }
    try {
      // C1 rejects 422 settings before entering the write transaction; leave them editable.
      if (!invalidSettings) await refresh();
      if (active() && visit === selected) {
        showFeedback(message);
        window.showNoesisToast(message ? (invalidSettings ? 'Check the slot settings and try again.' : unavailable) : success,
          message ? 'error' : 'success');
      }
    } finally { setBusy(false); }
  }
  async function setNapAutomatic() {
    const opening = napOpening;
    const enabled = napToggle.checked;
    napToggle.checked = napEnabled;
    if (!currentNapOpening(opening) || !showingNap() || busy || enabled === napEnabled) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    // A read started before the write must not repaint the returned status.
    napChanging = true;
    const turn = ++napRead;
    setBusy(true);
    setText(napFeedback, 'Saving your Nap setting…');
    window.showNoesisToast('Saving automatic Nap…', 'info');
    try {
      const unavailable = "Couldn't confirm the change to automatic Nap. Try again.";
      const {value, error} = await memoryAction('/memory/nap', 'PUT', {enabled}, attendance, unavailable, isNapStatus);
      if (!currentNapOpening(opening) || !showingNap() || turn !== napRead) return;
      if (error) {
        setText(napFeedback, error);
        window.showNoesisToast('Could not confirm the change to automatic Nap.', 'error');
      } else {
        renderNap(value);
        setText(napFeedback, value.registration === null ? "Automatic Nap isn't set up on this HomeSI."
          : napEnabled ? 'Nap runs automatically.' : 'Automatic Nap is paused. You can still run it by hand.');
        const confirmed = value.registration !== null && napEnabled === enabled;
        window.showNoesisToast(confirmed ? napFeedback.textContent : 'Could not confirm the change to automatic Nap.',
          confirmed ? 'success' : 'error');
      }
    } finally {
      finishNapChange(!currentNapOpening(opening) || turn !== napRead);
    }
  }
  function finishNapChange(refreshStatus) {
    napChanging = false;
    setBusy(false);
    if (currentNapOpening(napOpening) && !napFilterReady) refreshNap(napOpening);
    else if (refreshStatus) refreshNap();
  }
  async function saveNapFilter() {
    const opening = napOpening;
    if (!currentNapOpening(opening) || napFilterView.hidden || napFilterSave.disabled) return;
    let filter;
    try { filter = JSON.parse(napFilterInput.value); }
    catch (_) {
      setText(napFilterFeedback, 'This is not valid JSON. Fix the text and try again.');
      window.showNoesisToast(napFilterFeedback.textContent, 'error');
      return;
    }
    if (!isFilterObject(filter)) {
      setText(napFilterFeedback, 'Enter a JSON object, such as {} for no filter rules.');
      window.showNoesisToast(napFilterFeedback.textContent, 'error');
      return;
    }
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const turn = ++napRead;
    napChanging = true;
    setBusy(true);
    setText(napFilterFeedback, 'Saving filter rules…');
    window.showNoesisToast('Saving Nap filter rules…', 'info');
    try {
      const unavailable = 'Could not confirm the filter was saved. Please try again.';
      const {value, error, status} = await memoryAction('/memory/nap', 'PUT',
        {filter: Object.keys(filter).length ? filter : null}, attendance, unavailable,
        value => value?.ok === true && isNapStatus(value) && hasNapFilter(value));
      if (!currentNapOpening(opening)) return;
      if (!showingNap() || turn !== napRead) {
        setText(napFilterFeedback, 'Could not confirm the save. Your draft has been kept.');
        window.showNoesisToast(napFilterFeedback.textContent, 'error');
        return;
      }
      if (error) {
        setText(napFilterFeedback, status === 422
          ? 'Use lists of non-empty strings for text and source rules, and a whole number above zero for max_batch.'
          : error);
        window.showNoesisToast(status === 422 ? 'Check the Nap filter rules and try again.' : unavailable, 'error');
      } else {
        renderNap(value);
        renderNapFilter(value.filter);
        setText(napFilterFeedback, value.filter === null ? 'Filter cleared.' : 'Filter rules saved.');
        window.showNoesisToast(napFilterFeedback.textContent, 'success');
      }
    } finally {
      finishNapChange(!currentNapOpening(opening) || turn !== napRead);
    }
  }
  async function runNap() {
    const opening = napOpening;
    if (!currentNapOpening(opening) || !showingNap() || busy) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    setBusy(true);
    napFeedback.textContent = 'Running Nap…';
    window.showNoesisToast('Running Nap…', 'info');
    try {
      const {value, error} = await memoryAction('/memory/nap', 'POST', {payload:{}}, attendance, 'Could not confirm the Nap result.');
      if (currentNapOpening(opening) && showingNap()) {
        const {judged, folded, stale} = value || {};
        napFeedback.textContent = error || ([judged, folded, stale].every(Number.isInteger)
          ? `Nap finished: checked ${judged} memories and set aside ${folded} repeats and ${stale} out-of-date ones. Nothing was deleted.` : 'Nap finished.');
        window.showNoesisToast(error ? 'Could not confirm the Nap result.' : 'Nap finished.', error ? 'error' : 'success');
      }
    } finally { setBusy(false); }
    refreshNap();
  }
  document.addEventListener('click', event => {
    const clear = event.target.closest('[data-memory-clear-non-brain]');
    const eject = event.target.closest('[data-memory-eject]');
    const save = event.target.closest('[data-memory-save]');
    if (clear && !clear.disabled) clearNonBrain();
    if (eject && !eject.disabled) change(`/memory/slot/${eject.dataset.memoryEject}`, {model:null});
    if (save && !save.disabled) {
      const item = current?.library?.value?.saves?.[Number(save.dataset.memorySave)], slot = roles[item?.role];
      if (item && slot) {
        if (embedVectorWarning(item, current?.card?.value, current?.config?.value?.slots?.[slot], null)) save.closest('[data-memory-preview-row]').querySelector('[data-memory-save-opener]').click();
        else change(`/memory/slot/${slot}`, {model:item.file});
      }
    }
  });
  assistantOpen.addEventListener('click', () => {
    if (!active() || assistantDialog.open) return;
    hermesRestart.checked = hermesRestart.defaultChecked;
    assistantDialog.showModal();
    refreshAssistant();
  });
  memoryMaxOpen.addEventListener('click', () => {
    if (!active() || !editionSelected() || memoryMaxDialog.open) return;
    resetNapOpening();
    memoryMaxDialog.showModal();
    const opening = napOpening;
    refreshNap(opening);
    readNapGuide(opening);
  });
  for (const [dialog, opener] of [[assistantDialog, assistantOpen], [saveDialog], [memoryMaxDialog, memoryMaxOpen]]) {
    dialog.addEventListener('click', event => { if (event.target.closest('[data-modal-dismiss]')) dialog.close(); });
    dialog.addEventListener('close', () => {
      window.CrownModalDismiss?.reset(dialog);
      if (opener && active() && !dialog.open && !opener.closest('[hidden]')) opener.focus();
    });
  }
  saveDialog.addEventListener('close', () => {
    if (!saveDialog.open) {
      cleanupSaveSheet?.();
      cleanupSaveSheet = null;
    }
  });
  saveDialog.addEventListener('click', event => {
    if (event.target?.closest?.('[data-memory-sheet-slot]')) onSlotConfirm?.();
  });
  hermesToggle.addEventListener('change', setHermesBrain);
  assistantDialog.addEventListener('close', () => {
    if (assistantDialog.open) return;
    if (kanbanPosition) kanbanChoices.forEach(choice => { choice.checked = choice.value === kanbanPosition; });
    syncKanban();
    resetCheckin();
  });
  kanban.addEventListener('change', setKanbanManager);
  checkinEnabled.addEventListener('change', () => {
    checkinDirty = true;
    syncCheckin();
    if (checkinEnabled.checked) setText(checkinFeedback, '');
    else void saveCheckin(false);
  });
  checkinPicker.addEventListener('change', () => {
    checkinDirty = true;
    setText(checkinFeedback, '');
    syncCheckin();
  });
  checkinSave.addEventListener('click', () => { if (checkinEnabled.checked) void saveCheckin(true); });
  napToggle.addEventListener('change', setNapAutomatic);
  napRun.addEventListener('click', runNap);
  memoryMaxDialog.addEventListener('close', () => { if (!memoryMaxDialog.open) resetNapOpening(); });
  napFilterOpen.addEventListener('click', () => showNapFilter(true, true));
  napFilterBack.addEventListener('click', () => showNapFilter(false, true));
  napFilterInput.addEventListener('input', () => {
    napFilterDirty = napFilterInput.value !== napFilterInput.defaultValue;
    setText(napFilterFeedback, '');
    updateNapPrompt();
  });
  napFilterReset.addEventListener('click', () => {
    napFilterInput.value = '{}';
    napFilterDirty = napFilterInput.value !== napFilterInput.defaultValue;
    updateNapPrompt();
    void saveNapFilter();
  });
  napFilterSave.addEventListener('click', saveNapFilter);
  bindNapCopy(napCopyPrompt, napPrompt);
  bindNapCopy(napCopyJson, () => napFilterInput.value);
  napToggle.setAttribute('aria-describedby', 'memory-nap-copy');
  dialogDriveStatus.setAttribute('role', 'status');
  syncActions();
  function openPane() {
    for (const line of [feedback, hermesFeedback, hermesDialogFeedback, napFeedback]) line.textContent = '';
    replaceRows('Loading…');
    refreshAssistant();
    refresh();
  }
  document.addEventListener('noesis:pane', event => {
    if (event.detail.id === 'si' && active()) openPane();
    else close();
  });
  document.addEventListener('noesis:projected', () => {
    const next = revision.value;
    if (active() && next && next !== drawnRevision && next !== pendingRevision) refresh();
    const nextAssistant = assistantRevision.value;
    if (active() && nextAssistant && nextAssistant !== assistantSeen) {
      assistantSeen = nextAssistant;
      refreshAssistant();
    }
  });
  document.addEventListener('noesis:admin-exit', close);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', event => { if (event.persisted && active()) openPane(); });
})();
