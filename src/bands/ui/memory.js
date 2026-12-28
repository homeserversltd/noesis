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
  const hermesRestart = assistantDialog.querySelector('[data-memory-hermes-restart] input[type="checkbox"]');
  const hermesFeedback = panel.querySelector('[data-memory-hermes-feedback]');
  const hermesDialogStatus = assistantDialog.querySelector('[data-memory-hermes-dialog-status]');
  const cloudSetup = assistantDialog.querySelector('[data-memory-cloud-setup]');
  const hermesDialogFeedback = assistantDialog.querySelector('[data-memory-hermes-dialog-feedback]');
  const kanban = panel.querySelector('[data-memory-kanban]');
  const kanbanStatus = panel.querySelector('[data-memory-kanban-status]');
  const kanbanFeedback = kanban.querySelector('[data-memory-kanban-feedback]');
  const kanbanChoices = [...kanban.querySelectorAll('input[name="kanban-manager"]')];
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
  const slotLabels = {brain: 'Text-to-Text', ear: 'Voice-to-Text', embed: 'Search', rerank: 'Ranking', eye: 'Image-to-Text', mouth: 'Text-to-Voice'};
  const slotLabel = slot => slotLabels[slot] ?? slot;
  const marks = new Map([...panel.querySelectorAll('template[data-memory-role]')]
    .map(template => [template.dataset.memoryRole, template.content.firstElementChild]));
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
    switch (value?.signal || value?.firstMissingSignal || value?.error) {
      case 'local-ai-no-gpu': return 'No graphics card on this box.';
      case 'drive_required': return 'The second drive is missing. Reconnect it to use Nap.';
      case 'memory-edition-off': return 'Memory Max is not built into this box.';
      case 'memory-slot-unavailable': return 'That model slot is not available on this box.';
      case 'hermes-kanban-position-invalid': return 'Choose one of the available task board modes and try again.';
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
    return [value, ...rows.map(row => row?.receipt)].map(row => row?.firstMissingSignal || row?.signal)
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
  async function refreshAssistant() {
    if (!active()) return;
    if (assistantInFlight) { assistantAgain = true; return; }
    assistantInFlight = true;
    const turn = assistantTurn, selected = visit;
    try {
      const result = await read('hermes-assistant', {}, AbortSignal.timeout(5000)).catch(() => null);
      if (!active() || selected !== visit || turn !== assistantTurn) return;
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
      status = "Automatic Nap isn't set up on this box.";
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
    hermesToggle.checked = local;
    disableSwitch(hermesToggle, !active() || busy || kanbanChanging || hermesReading || !hermesBrain || !!hint);
    hermesRestart.disabled = hermesToggle.disabled;

    let status = hermesReading ? 'Checking where your assistant is thinking…' : "Can't read the assistant's status right now.";
    if (hermesBrain) {
      const {provider, model, brain_slot_model} = hermesBrain;
      const configured = [provider, model].filter(part => typeof part === 'string' && part).join(' · ');
      status = local ? ['This box (Text-to-Text)', model || name(brain_slot_model)].filter(Boolean).join(' · ')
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
    if (clear) clear.disabled = !active() || busy || !filledNonBrain().length;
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

  function dimensionWarning(save, card) {
    const embed = card?.slots?.embed;
    const before = embed?.embedding_length, after = save.sheet?.embedding_length;
    return save.role === 'embedding' && embed?.model && positiveInt(before) && positiveInt(after) && before !== after
      ? `Search fingerprint size changes from ${dims(before)} to ${dims(after)}. Memories already saved may need to be re-indexed.` : '';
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
  const advancedKeys = ['flash_attn', 'batch', 'ubatch', 'parallel', 'cache_ram', 'reasoning_budget', 'alias', 'host', 'ui'];
  const maxCtxCeiling = 16_777_216;
  const maxSheetExcessCells = 64;
  let cleanupSaveSheet = null;

  function kvScale(type) {
    if (type == null || type === '') return 32n;
    return Object.hasOwn(kvSixteenths, type) ? kvSixteenths[type] : null;
  }

  function hasSplitKv(save) {
    return Number.isSafeInteger(save?.kv_k_bytes_per_ctx) && save.kv_k_bytes_per_ctx >= 0
      && Number.isSafeInteger(save?.kv_v_bytes_per_ctx) && save.kv_v_bytes_per_ctx >= 0;
  }

  function candidateEstimate(save, ctx, k, v) {
    if (!positiveInt(save?.file_bytes) || !positiveInt(ctx)) return null;
    const split = hasSplitKv(save);
    const legacy = Number.isSafeInteger(save?.kv_bytes_per_ctx) && save.kv_bytes_per_ctx >= 0;
    if (!split && !legacy) return null;
    const keyScale = kvScale(k), valueScale = kvScale(v);
    if (keyScale === null || valueScale === null) return null;
    // Match Caduceus/sbin rounding order: round up KV bytes, then round up to whole 1 GiB blocks.
    const kvBytes = split
      ? (BigInt(ctx) * (BigInt(save.kv_k_bytes_per_ctx) * keyScale + BigInt(save.kv_v_bytes_per_ctx) * valueScale) + 31n) / 32n
      : (BigInt(ctx) * BigInt(save.kv_bytes_per_ctx) * (keyScale + valueScale) + 63n) / 64n;
    const totalBytes = BigInt(save.file_bytes) + kvBytes;
    const blocks = (totalBytes + blockBytes - 1n) / blockBytes;
    return { kvBytes, totalBytes, blocks };
  }

  function candidateBlocks(save, ctx, k, v) {
    return candidateEstimate(save, ctx, k, v)?.blocks ?? null;
  }

  function computeVramMaxCtx(save, maxCtx, room, k, v) {
    const minBlocks = candidateBlocks(save, 1, k, v);
    if (minBlocks === null) return null;
    if (minBlocks > room) return 0;
    const split = hasSplitKv(save);
    if ((split && save.kv_k_bytes_per_ctx === 0 && save.kv_v_bytes_per_ctx === 0)
      || (!split && save.kv_bytes_per_ctx === 0)) return maxCtx;
    const maxBlocks = candidateBlocks(save, maxCtx, k, v);
    if (maxBlocks !== null && maxBlocks <= room) return maxCtx;
    let lo = 1, hi = maxCtx;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo + 1) / 2);
      const est = candidateBlocks(save, mid, k, v);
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
    function prefillNumber(key, control, accepts) {
      const before = slotValue(key);
      const value = preferred(key, accepts, true);
      control.value = value != null ? String(value) : '';
      if (!retune && before != null) control.placeholder = `Default (keeps ${before})`;
    }

    const cacheK = field('cache_type_k');
    const cacheV = field('cache_type_v');
    const reasoning = field('reasoning');
    const pooling = field('pooling');
    const flash = field('flash_attn');
    const batch = field('batch');
    const ubatch = field('ubatch');
    const parallel = field('parallel');
    const cacheRam = field('cache_ram');
    const budget = field('reasoning_budget');
    const alias = field('alias');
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
    prefillNumber('cache_ram', cacheRam, value => Number.isSafeInteger(value) && value >= 0);
    if (isRoleActive(budget)) prefillNumber('reasoning_budget', budget, value => Number.isSafeInteger(value) && value >= -1);

    const beforeAlias = slotValue('alias');
    alias.value = retune && typeof beforeAlias === 'string' ? beforeAlias : '';
    if (!retune && typeof beforeAlias === 'string' && beforeAlias.length) alias.placeholder = `Default (keeps ${beforeAlias})`;

    const inheritedHost = configured?.lan === true ? '0.0.0.0 via LAN' : '127.0.0.1';
    const beforeHost = slotValue('host');
    host.value = retune && typeof beforeHost === 'string' ? beforeHost : '';
    host.placeholder = !retune && typeof beforeHost === 'string' && beforeHost.length
      ? `Default (keeps ${beforeHost})`
      : `Default (${inheritedHost})`;

    const beforeUi = slotValue('ui');
    if (!retune && typeof beforeUi === 'boolean') ui.options[0].textContent += ` (keeps ${beforeUi ? 'enabled' : 'disabled'})`;
    const prefUi = preferred('ui', value => typeof value === 'boolean', false);
    ui.value = prefUi === true ? 'true' : prefUi === false ? 'false' : '';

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

    function applyStopsAndCeiling(room, effectiveK, effectiveV, ctxValue) {
      lastStopArgs = { room, effectiveK, effectiveV, ctxValue };
      const vramMaxCtx = computeVramMaxCtx(save, maxCtx, room, effectiveK, effectiveV);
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
      const valid = control.validity.valid && accepts(control.valueAsNumber);
      return { value: valid ? control.valueAsNumber : null, invalid: !valid };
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

      setFlag(payload, 'flash_attn', flash.value === '' ? null : flash.value);

      const batchRead = readInt(batch, positiveInt);
      if (batchRead.invalid) setAdvError('Enter a whole batch size of 1 or more, or leave it blank.');
      else setFlag(payload, 'batch', batchRead.value);

      const ubatchRead = readInt(ubatch, positiveInt);
      if (ubatchRead.invalid) setAdvError('Enter a whole micro-batch size of 1 or more, or leave it blank.');
      else setFlag(payload, 'ubatch', ubatchRead.value);

      const parallelRead = readInt(parallel, positiveInt);
      if (parallelRead.invalid) setAdvError('Enter a whole parallel requests count of 1 or more, or leave it blank.');
      else setFlag(payload, 'parallel', parallelRead.value);

      const cacheRamRead = readInt(cacheRam, value => Number.isSafeInteger(value) && value >= 0);
      if (cacheRamRead.invalid) setAdvError('Enter a whole RAM cache limit of 0 or more, or leave it blank.');
      else setFlag(payload, 'cache_ram', cacheRamRead.value);

      if (isRoleActive(budget)) {
        const budgetRead = readInt(budget, value => Number.isSafeInteger(value) && value >= -1);
        if (budgetRead.invalid) setAdvError('Enter a whole reasoning budget of −1 or more, or leave it blank.');
        else setFlag(payload, 'reasoning_budget', budgetRead.value);
      }

      const rawAlias = alias.value;
      const aliasInvalid = rawAlias !== '' && !isValidAlias(rawAlias);
      if (aliasInvalid) setAdvError('Model alias may use letters, numbers, dots, underscores, and hyphens (1–128 chars, not starting with -).');
      else setFlag(payload, 'alias', rawAlias === '' ? null : rawAlias);

      const rawHost = host.value;
      const hostInvalid = rawHost !== '' && !isValidIpv4(rawHost);
      if (hostInvalid) setAdvError('Enter a valid IPv4 bind address (for example 127.0.0.1 or 0.0.0.0), or leave it blank.');
      else setFlag(payload, 'host', rawHost === '' ? null : rawHost);

      const uiRaw = ui.value;
      const uiValue = uiRaw === 'true' ? true : uiRaw === 'false' ? false : null;
      setFlag(payload, 'ui', uiValue);

      const effective = key => Object.hasOwn(payload, key) ? payload[key] : slotValue(key);
      const effectiveFlash = effective('flash_attn');
      const effectiveValueCache = effective('cache_type_v');
      if (effectiveFlash === 'off' && quantizedVTypes.has(effectiveValueCache)) {
        setAdvError('Quantized Value KV cache requires Flash attention to be On or Auto.');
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
        const { room, effectiveK, effectiveV, ctxValue } = lastStopArgs;
        applyStopsAndCeiling(room, effectiveK, effectiveV, ctxValue);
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
    const facts = {
      vectors: positiveInt(header?.embedding_length) ? dims(header.embedding_length) : null,
      pooling: Number.isInteger(pooling) ? ['none', 'mean', 'cls', 'last', 'rank'][pooling] ?? `type ${pooling}`
        : typeof pooling === 'string' ? pooling : null,
      reasoning: typeof header?.reasoning_capable === 'boolean' ? (header.reasoning_capable ? 'Supported' : 'Not detected') : null,
      architecture: save.architecture,
      bytes: Number.isFinite(save.bytes) ? `${(save.bytes / gib).toFixed(1)} GiB` : null,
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
    const warning = dimensionWarning(save, card);
    part('dim-warning').hidden = !warning;
    part('dim-message').textContent = warning;

    const statusMark = part('status').querySelector('.ui-status-mark');
    const statusWord = statusMark.querySelector('.ui-status-mark__word');
    statusWord.textContent = status;
    const confirm = saveDialog.querySelector('[data-memory-sheet-slot]');
    confirm.disabled = true;
    confirm.textContent = 'Load';
    confirm.removeAttribute('aria-describedby');
    if (warning) confirm.setAttribute('aria-describedby', part('dim-message').id);
    if (retune) confirm.textContent = 'Apply settings';
    else if (observed?.model) confirm.textContent = 'Swap in';
    if (canTune) {
      const settings = part('settings');
      const controller = editSlotSettings(settings, save, slot, slotValue, configured, retune);
      cleanupSaveSheet = controller.dispose;
      const updateGauge = drawSheetGauge(part('gauge'), card, slot, observed, replacing);
      const room = BigInt(Math.min(blocksOf(card.total_blocks) ?? Infinity,
        (blocksOf(card.free_blocks) ?? 0) + (blocksOf(observed.blocks) ?? 0)));
      statusMark.setAttribute('aria-live', 'polite');
      function preview() {
        const { payload, errorMessage, advancedError, maxCtx, effective } = controller.readState();
        const estimate = payload.ctx === null ? null : candidateEstimate(save, payload.ctx, effective('cache_type_k'), effective('cache_type_v'));
        const blocks = estimate?.blocks ?? null;
        const over = blocks !== null && blocks > room ? blocks - room : 0n;
        controller.applyStopsAndCeiling(room, effective('cache_type_k'), effective('cache_type_v'), payload.ctx);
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
    const noGpu = !cr.ok && cr.value?.firstMissingSignal === 'local-ai-no-gpu';
    const free = blocksOf(card?.free_blocks) ?? 0;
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
        const explainPart = {brain: 'text-voice', embed: 'search-ranking', eye: 'image-speech'}[slot];
        if (explainPart) row.dataset.explainPart = explainPart;
        let label = `Empty · room for ${blockCount(free)}`;
        const status = held.model ? `${Number.isFinite(held.size) ? held.size.toFixed(1) : '—'} GiB · ${blockCount(held.blocks ?? '—')}` : '';
        if (held.model) {
          row.dataset.memorySlotRow = slot;
          row.tabIndex = 0;
          const record = card.slots[slot];
          const save = library.find(item => item.file === held.model && roles[item.role] === slot) ?? {
            file: held.model, role: record?.role, blocks: held.blocks, ctx: record?.ctx,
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
      if (dimensionWarning(save, card)) {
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
        : oversizedCount ? 'No unloaded shelf models fit this box.'
        : library.length ? 'All shelf models are loaded on the card.'
        : lr.value.refreshing === true ? 'Reading the shelf…' : 'No models on the shelf.';
      shelfBody.append(paragraph(message));
    }
    if (oversizedCount) {
      oversized.classList.add('memory-shelf-oversized');
      oversized.querySelector('summary').firstElementChild.textContent = `Too large for this box's ${total} blocks (${oversizedCount})`;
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
    syncActions(); syncKanban();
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
        ? (value?.mutationPerformed === true && value.firstMissingSignal === 'hermes-local-brain-gateway-restart-failed'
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
        setText(napFeedback, value.registration === null ? "Automatic Nap isn't set up on this box."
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
        if (dimensionWarning(item, current?.card?.value)) save.closest('[data-memory-preview-row]').querySelector('[data-memory-save-opener]').click();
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
  });
  kanban.addEventListener('change', setKanbanManager);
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
