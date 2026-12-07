(() => {
  'use strict';
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="memory"]');
  const content = panel.querySelector('[data-memory-content]');
  const feedback = panel.querySelector('[data-memory-feedback]');
  const hermesSection = panel.querySelector('[data-memory-hermes]');
  const hermesToggle = panel.querySelector('[data-memory-hermes-local-brain]');
  const hermesStatus = panel.querySelector('[data-memory-hermes-status]');
  const hermesRestart = panel.querySelector('[data-memory-hermes-restart]');
  const hermesFeedback = panel.querySelector('[data-memory-hermes-feedback]');
  const revision = panel.querySelector('[data-memory-revision]');
  const editionDialog = panel.querySelector('#memory-max-dialog');
  const editionSwitch = editionDialog.querySelector('[data-memory-edition]');
  const editionReason = editionDialog.querySelector('[data-memory-edition-reason]');
  const editionFeedback = editionDialog.querySelector('[data-memory-edition-feedback]');
  const napSection = editionDialog.querySelector('[data-memory-nap]');
  const napStatus = editionDialog.querySelector('[data-memory-nap-status]');
  const napRun = editionDialog.querySelector('[data-memory-nap-run]');
  const saveDialog = panel.querySelector('#memory-save-dialog');
  const saveSheetBody = saveDialog.querySelector('[data-memory-sheet-body]');
  const app = document.querySelector('.app');
  const roles = { 'text-to-text': 'brain', 'embedding': 'embed', 'speech-to-text': 'ear', 'reranking': 'rerank' };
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
  const active = () => app.dataset.adminMode === 'true' && panel.classList.contains('active');
  let generation = 0, current = null, busy = false, drawnRevision = '', pendingRevision = null;
  let hermesBrain = null, hermesReading = true;
  let previewRow = null, editionOn = false, napRead = 0;
  const pointing = new Map();
  function close() {
    generation++; current = null; pendingRevision = null;
    hermesBrain = null; hermesReading = true;
    syncActions();
    pointing.clear();
    previewRow?.(); previewRow = null;
    if (editionDialog.open) editionDialog.close();
    if (saveDialog.open) saveDialog.close();
  }
  function sentence(value, fallback = 'Memory is unavailable. Please try again.') {
    const s = value?.error || value?.signal || value?.firstMissingSignal;
    if (!s || s === 'none') return fallback;
    if (s === 'local-ai-no-gpu') return 'No GPU on this box.';
    const words = String(s).replace(/[-_]+/g, ' ').trim();
    return words ? words[0].toUpperCase() + words.slice(1).replace(/[.!?]*$/, '.') : fallback;
  }
  async function read(kind) {
    const response = await fetch(`/memory/${kind}`, { cache: 'no-store' });
    const value = await response.json();
    return { ok: response.ok && value.ok !== false, value };
  }
  const showingNap = () => active() && editionDialog.open && !napSection.hidden;
  function napStatusText(value) {
    if (value.registration === null) return 'Nap: not registered';
    if (value.registration?.enabled === false) return 'Nap: paused';
    const line = Array.isArray(value.lines) ? value.lines.find(row => row?.line === 'nap-rested') : null;
    if (value.registration?.enabled === true) {
      if (line?.state === 'Done') return 'Nap: rested';
      if (line?.state === 'Held') return line.reason ? `Nap: held (${line.reason})` : 'Nap: held';
    }
    return 'Nap: status unavailable';
  }
  async function refreshNap() {
    const turn = ++napRead;
    if (!showingNap()) return;
    napStatus.textContent = 'Nap: checking…';
    const result = await read('nap').catch(() => null);
    if (showingNap() && turn === napRead) {
      napStatus.textContent = result?.ok ? napStatusText(result.value) : 'Nap: status unavailable';
    }
  }
  const slotModel = (card, config, slot) => card?.slots?.[slot]?.model ?? config?.value?.slots?.[slot]?.model ?? null;
  function filledNonBrain() {
    if (!current?.card?.ok) return [];
    const {card, config} = current;
    return ['ear', 'embed', 'rerank'].filter(slot => slotModel(card.value, config.value, slot));
  }

  function syncActions() {
    const local = hermesBrain?.use_local_brain === true;
    let hint = '';
    if (hermesBrain && !local && !hermesBrain.brain_slot_model) hint = 'Slot a brain model first';
    if (local && hermesBrain.saved_config_present !== true) hint = 'No saved prior config to restore';
    hermesToggle.checked = local;
    hermesToggle.disabled = !active() || busy || hermesReading || !hermesBrain || !!hint;
    hermesToggle.closest('.ui-switch').classList.toggle('ui-switch--disabled', hermesToggle.disabled);
    hermesRestart.disabled = hermesToggle.disabled;

    let status = hermesReading ? 'Checking Hermes model…' : 'Hermes model status unavailable.';
    if (hermesBrain) {
      const {provider, model, brain_slot_model} = hermesBrain;
      const configured = [provider, model].filter(part => typeof part === 'string' && part).join(' / ');
      status = local ? ['Local brain (:8100)', model || brain_slot_model].filter(Boolean).join(' · ')
        : `Configured: ${configured || 'provider/model unavailable'}`;
    }
    if (hint) status += ` · ${hint}`;
    if (hermesStatus.textContent !== status) hermesStatus.textContent = status;
    const clear = content.querySelector('[data-memory-clear-non-brain]');
    if (clear) clear.disabled = !active() || busy || !filledNonBrain().length;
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
      ? `Vector count changes from ${dims(before)} to ${dims(after)}. Existing Memory Max vectors may need re-indexing.` : '';
  }

  function candidateBlocks(save, ctx, k, v) {
    if (!positiveInt(save.file_bytes) || !Number.isSafeInteger(save.kv_bytes_per_ctx) || save.kv_bytes_per_ctx < 0) return null;
    const sixteenths = type => type === 'q8_0' ? 17n : type === 'q4_0' ? 9n : type == null || type === 'f16' ? 32n : null;
    const keyScale = sixteenths(k), valueScale = sixteenths(v);
    if (keyScale === null || valueScale === null) return null;
    // Match Caduceus: scale the unquantized f16 K+V bytes, rounding up at both boundaries.
    const f16Bytes = BigInt(ctx) * BigInt(save.kv_bytes_per_ctx);
    const kvBytes = (f16Bytes * (keyScale + valueScale) + 63n) / 64n;
    return (BigInt(save.file_bytes) + kvBytes + blockBytes - 1n) / blockBytes;
  }

  function editSlotSettings(fieldset, save, slot, slotValue, retune) {
    const field = key => fieldset.querySelector(`[data-memory-setting="${key}"]`);
    fieldset.hidden = false;
    for (const group of fieldset.querySelectorAll('[data-memory-setting-role]')) {
      group.hidden = group.dataset.memorySettingRole !== slot;
    }
    const recommended = retune ? null : save.sidecar?.recommended;
    const preferred = (key, accepts) => [recommended?.[key], slotValue(key)].find(accepts);
    const ctx = field('ctx'), trained = save.sheet?.context_length;
    const maxCtx = positiveInt(trained) ? Math.min(trained, 16_777_216) : 16_777_216; // C1 request ceiling.
    ctx.max = maxCtx;
    ctx.value = preferred('ctx', positiveInt) ?? (positiveInt(save.ctx) ? save.ctx : '');

    const edited = new Set();
    const markEdited = event => edited.add(event.target.dataset.memorySetting);
    fieldset.addEventListener('input', markEdited);
    fieldset.addEventListener('change', markEdited);
    // Omission keeps the slot value. Only an explicit reset while retuning sends null.
    function setFlag(payload, key, value, control = key) {
      const before = slotValue(key) ?? null;
      if (value !== before && (value !== null || (retune && edited.has(control)))) payload[key] = value;
    }
    const hasOption = (control, value) => [...control.options].some(option => option.value === value);
    function prefillSelect(key, control) {
      const before = slotValue(key);
      if (!retune && before != null) control.options[0].textContent += ` (keeps ${before})`;
      control.value = preferred(key, value => hasOption(control, value)) ?? '';
    }

    const budget = field('reasoning_budget'), cache = field('cache');
    const reasoning = field('reasoning'), flash = field('flash_attn'), pooling = field('pooling');
    let keyCache = '', valueCache = '';
    if (slot === 'brain') {
      prefillSelect('reasoning', reasoning);
      prefillSelect('flash_attn', flash);
      budget.value = preferred('reasoning_budget', value => Number.isSafeInteger(value) && value >= -1) ?? '';
      if (!retune && slotValue('reasoning_budget') != null) budget.placeholder = `Default (keeps ${slotValue('reasoning_budget')})`;
      const cacheValue = key => preferred(key, value => hasOption(cache, value)) ?? '';
      keyCache = cacheValue('cache_type_k');
      valueCache = cacheValue('cache_type_v');
      if (!retune && (slotValue('cache_type_k') || slotValue('cache_type_v'))) cache.options[0].textContent = 'Default (keep slot cache)';
      if (keyCache !== valueCache) cache.add(new Option(`Key: ${keyCache || 'default'} · Value: ${valueCache || 'default'}`, 'split'));
      cache.value = keyCache === valueCache ? keyCache : 'split';
    } else if (slot === 'embed') {
      prefillSelect('pooling', pooling);
      const before = slotValue('pooling');
      if (retune && typeof before === 'string' && !hasOption(pooling, before)) {
        // Show an existing setting outside this sheet's choices without resubmitting it.
        const kept = new Option(`Current setting (${before})`, 'keep');
        kept.disabled = true;
        pooling.add(kept);
        pooling.value = kept.value;
      }
    }

    return () => {
      const context = ctx.validity.valid && positiveInt(ctx.valueAsNumber) ? ctx.valueAsNumber : null;
      const payload = {model: save.file, ctx: context};
      let budgetInvalid = false;
      if (slot === 'brain') {
        budgetInvalid = !budget.validity.valid || (budget.value !== '' && !Number.isSafeInteger(budget.valueAsNumber));
        setFlag(payload, 'reasoning', reasoning.value || null);
        if (!budgetInvalid) setFlag(payload, 'reasoning_budget', budget.value === '' ? null : budget.valueAsNumber);
        setFlag(payload, 'cache_type_k', (cache.value === 'split' ? keyCache : cache.value) || null, 'cache');
        setFlag(payload, 'cache_type_v', (cache.value === 'split' ? valueCache : cache.value) || null, 'cache');
        setFlag(payload, 'flash_attn', flash.value || null);
      } else if (slot === 'embed' && pooling.value !== 'keep') setFlag(payload, 'pooling', pooling.value || null);
      return {payload, budgetInvalid, maxCtx};
    };
  }

  function openSaveSheet(save, slot, status, data) {
    if (!active() || busy || saveDialog.open || current !== data) return;
    const sheet = clone('save-sheet'), header = save.sheet;
    const part = key => sheet.querySelector(`[data-memory-sheet-${key}]`);
    const card = data.card.ok ? data.card.value : null;
    const observed = card?.slots?.[slot], config = data.config.value;
    const configured = config?.value?.slots?.[slot];
    const retune = !!observed && slotModel(card, config, slot) === save.file;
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
    const confirm = part('slot');
    if (warning) confirm.setAttribute('aria-describedby', part('dim-message').id);
    if (retune) confirm.textContent = 'Apply settings';
    if (canTune) {
      const settings = part('settings'), readSettings = editSlotSettings(settings, save, slot, slotValue, retune);
      const room = BigInt(Math.min(blocksOf(card.total_blocks) ?? Infinity,
        (blocksOf(card.free_blocks) ?? 0) + (blocksOf(observed.blocks) ?? 0)));
      statusMark.setAttribute('aria-live', 'polite');
      function preview() {
        const {payload, budgetInvalid, maxCtx} = readSettings();
        const effective = key => Object.hasOwn(payload, key) ? payload[key] : slotValue(key);
        const blocks = payload.ctx === null ? null : candidateBlocks(save, payload.ctx, effective('cache_type_k'), effective('cache_type_v'));
        const over = blocks !== null && blocks > room ? blocks - room : 0n;
        blockFact.textContent = blocks === null ? 'Unavailable' : blockText(blocks, payload.ctx);
        const line = payload.ctx === null ? `Enter a whole context size from 1 to ${digits.format(maxCtx)} tokens.`
          : budgetInvalid ? 'Enter a whole reasoning budget of −1 or more, or leave it blank.'
          : blocks === null ? 'Block count unavailable for these settings'
          : `${over ? `${over} over` : 'fits'} · ${blockCount(blocks)}`;
        if (statusWord.textContent !== line) statusWord.textContent = line;
        statusMark.dataset.tone = blocks === null || budgetInvalid ? 'idle' : over ? 'stopped' : 'good';
        confirm.disabled = busy || current !== data || blocks === null || over > 0n || budgetInvalid;
        return payload;
      }
      settings.addEventListener('input', preview);
      settings.addEventListener('change', preview);
      confirm.addEventListener('click', async () => {
        const payload = preview();
        if (confirm.disabled) return;
        const pending = change(`/memory/slot/${slot}`, payload, part('feedback'));
        preview();
        await pending;
        preview();
      });
      preview();
    }
    saveSheetBody.replaceChildren(sheet);
    saveDialog.showModal();
  }

  function replaceRows(rendered) {
    previewRow = null;
    if (saveDialog.open) saveDialog.close();
    // Move the live controls out of the retiring rows before replacing them.
    if (content.contains(hermesSection)) feedback.after(hermesSection);
    content.replaceChildren(rendered);
    pointing.clear();
  }

  function draw(data) {
    const { card: cr, library: lr, memory: mr, config: conf } = data;
    const card = cr.ok ? cr.value : null, library = lr.ok && Array.isArray(lr.value.saves) ? lr.value.saves : [];
    const noGpu = !cr.ok && cr.value?.firstMissingSignal === 'local-ai-no-gpu';
    const free = blocksOf(card?.free_blocks) ?? 0;
    const slots = new Map([...marks.keys()].filter(slot => Object.hasOwn(card?.slots || {}, slot)).map(slot => {
      const record = card.slots[slot];
      const model = slotModel(card, conf.value, slot);
      return [slot, { model, blocks: model ? blocksOf(record?.blocks) : 0, size: Number(record?.held_gib ?? NaN), port: conf.value?.value?.slots?.[slot]?.port }];
    }));
    const fragment = document.createDocumentFragment();
    const panes = clone('panes');
    const onCard = panes.querySelector('[data-memory-slots]');
    const shelf = panes.querySelector('[data-memory-shelf]');
    const showBadge = mr.ok && card && Number(card.gpu?.bytes) > 0;
    editionOn = mr.ok && mr.value.edition === 'memory';
    napSection.hidden = !editionOn;
    editionSwitch.checked = editionOn;
    editionSwitch.disabled = !showBadge;
    editionReason.hidden = !showBadge || mr.value.reason !== 'drive_required';
    editionReason.textContent = editionReason.hidden ? '' : sentence({signal: mr.value.reason});
    if (!showBadge && editionDialog.open) editionDialog.close();
    let preview = null;
    if (card) {
      const frame = clone('card');
      const show = drawGauge(frame, card, slots, free);
      preview = row => {
        const slot = row?.dataset.memorySlotRow;
        if (slot) show(undefined, slot);
        else show(row ? library[Number(row.dataset.memoryPreviewRow)] : undefined);
      };
      if (showBadge) {
        const badge = clone(editionOn ? 'badge-on' : 'badge-off');
        badge.dataset.memoryBadge = '';
        badge.dataset.lit = String(editionOn);
        badge.setAttribute('aria-haspopup', 'dialog');
        badge.setAttribute('aria-controls', editionDialog.id);
        frame.append(badge);
      }
      const rows = onCard.querySelector('ul');
      for (const [slot, held] of slots) {
        const row = clone('slot').firstElementChild;
        let label = `Empty · room for ${blockCount(free)}`;
        const status = held.model ? `${Number.isFinite(held.size) ? held.size.toFixed(1) : '—'} GiB · ${blockCount(held.blocks ?? '—')}${held.port ? ` · :${held.port}` : ''}` : '';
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
        eject.dataset.memoryEject = slot; eject.disabled = !held.model;
        rows.append(row);
      }
      fragment.append(frame, panes);
    } else if (noGpu) fragment.append(template('empty').content.cloneNode(true));
    else fragment.append(paragraph(sentence(cr.value)));
    if (!mr.ok) fragment.append(paragraph(sentence(mr.value)));
    if (!card) fragment.append(shelf);

    const list = shelf.querySelector('ul');
    library.forEach((save, index) => {
      const slot = roles[save.role];
      const held = slots.get(slot);
      if (held?.model && held.model === save.file) return;
      const need = blocksOf(save.blocks);
      const allowed = !!held && save.fits === true && save.selectable !== false;
      const word = marks.get(slot)?.textContent;
      const over = need !== null && held ? shortage(need, free, held.blocks) : 0;
      let status;
      if (need === null) status = 'Block count unavailable';
      else if (held && save.fits === true) status = `fits · ${blockCount(need)}`;
      else status = over ? `${over} over · ${blockCount(need)}` : blockCount(need);
      if (save.role === 'embedding' && positiveInt(save.sheet?.embedding_length)) status = `${dims(save.sheet.embedding_length)} · ${status}`;
      const row = clone('shelf-row').firstElementChild;
      row.dataset.memoryPreviewRow = index;
      row.tabIndex = 0;
      const opener = clone('save-opener');
      opener.textContent = word || !save.role ? save.file : `${save.role} · ${save.file}`;
      opener.setAttribute('aria-label', `Open model details for ${opener.textContent}`);
      const button = writeRow(row, slot, opener, status);
      button.dataset.memorySave = index; button.disabled = !allowed;
      if (dimensionWarning(save, card)) {
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-controls', saveDialog.id);
      }
      opener.addEventListener('click', () => openSaveSheet(save, slot, status, data));
      list.append(row);
    });
    if (!list.childElementCount) {
      list.hidden = true;
      const message = !lr.ok ? sentence(lr.value)
        : library.length ? 'All shelf models are loaded on the card.'
        : lr.value.refreshing === true ? 'Reading the shelf…' : 'No models on the shelf.';
      shelf.append(paragraph(message));
    }
    replaceRows(fragment);
    if (card) onCard.append(hermesSection);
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

  async function refresh(afterEdition = false) {
    if (!active()) return;
    current = null;
    const turn = ++generation;
    const readingRevision = revision.value;
    pendingRevision = readingRevision;
    hermesReading = true;
    syncActions();
    // This optional read must neither delay nor replace the GPU card render.
    const hermes = read('hermes-local-brain').catch(() => null).then(result => {
      if (!active() || turn !== generation) return;
      hermesBrain = result?.ok && result.value?.ok === true && typeof result.value.use_local_brain === 'boolean'
        ? result.value : null;
      hermesReading = false;
      syncActions();
    });
    try {
      const [card, library, memory, config] = await Promise.all(['card', 'library', 'memory', 'config'].map(read));
      if (!active() || turn !== generation) return;
      const napWasHidden = napSection.hidden;
      current = {card, library, memory, config}; draw(current);
      syncActions();
      drawnRevision = readingRevision;
      if (afterEdition || (napWasHidden && !napSection.hidden)) refreshNap();
    } catch (_) { if (active() && turn === generation) { current = null; napSection.hidden = true; replaceRows('Memory is unavailable. Please try again.'); } }
    finally {
      await hermes;
      if (turn === generation) pendingRevision = null;
    }
  }
  function setBusy(value) {
    busy = napRun.disabled = value;
    syncActions();
  }
  async function memoryAction(path, method, payload, attendance, unavailable) {
    try {
      const response = await fetch(path, {method, cache:'no-store', redirect:'error',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify(payload)});
      const value = await response.json();
      if (response.ok && value?.ok === true && value.converged !== false) return {value};
      const error = response.status === 401 || response.status === 403
        ? 'Admin Mode did not authorize this change.' : sentence(value, unavailable);
      return {value, error};
    } catch (_) { return {error: unavailable}; }
  }
  async function setHermesBrain() {
    const requested = hermesToggle.checked;
    const previous = hermesBrain?.use_local_brain === true;
    // The switch reflects the last read, not an optimistic write.
    hermesToggle.checked = previous;
    if (!active() || hermesToggle.disabled || requested === previous) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const restart = hermesRestart.checked;
    setBusy(true);
    hermesFeedback.textContent = 'Updating Hermes…';
    try {
      const {value, error} = await memoryAction('/memory/hermes-local-brain', 'POST',
        {use_local_brain: requested, restart_gateway: restart}, attendance, 'Could not confirm the Hermes model change.');
      const message = error
        ? (value?.mutationPerformed === true && value.firstMissingSignal === 'hermes-local-brain-gateway-restart-failed'
          ? 'Hermes model changed, but its gateway could not restart.' : error)
        : (value.gateway_restarted === true ? 'Hermes model updated and gateway restarted.' : 'Hermes model updated; gateway was not restarted.');
      await refresh();
      if (active()) hermesFeedback.textContent = message;
    } finally { setBusy(false); }
  }
  async function clearNonBrain() {
    if (!active() || busy) return;
    const slots = filledNonBrain();
    const attendance = window.noesisAttendanceHeaders();
    if (!slots.length || attendance === null) return;
    setBusy(true);
    feedback.textContent = 'Clearing non-brain slots…';
    const cleared = [], messages = [];
    try {
      for (const slot of slots) {
        const currentAttendance = window.noesisAttendanceHeaders();
        if (!active() || currentAttendance === null || currentAttendance['x-caduceus-attendance'] !== attendance['x-caduceus-attendance']) {
          messages.push('Stopped clearing slots after leaving Admin > Memory.');
          break;
        }
        const {error} = await memoryAction(`/memory/slot/${slot}`, 'PUT', {model:null}, attendance, 'Could not confirm ejection.');
        if (error) messages.push(`Could not clear ${slot}: ${error}`);
        else cleared.push(slot);
      }
      if (cleared.length) messages.unshift(`Cleared ${cleared.join(', ')}.`);
      await refresh();
      if (active()) feedback.textContent = messages.join(' ');
    } finally { setBusy(false); }
  }
  async function change(path, payload, report = feedback) {
    // No action, including eject, may reach Caduceus without a successful GPU card read.
    if (!active() || busy || !current?.card?.ok) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const fromSheet = saveSheetBody.contains(report);
    if (fromSheet) report.hidden = false;
    setBusy(true); feedback.textContent = report.textContent = 'Working…';
    const unavailable = 'Memory could not be changed. Please try again.';
    let message = '', invalidSettings = false;
    try {
      const response = await fetch(path, { method:'PUT', cache:'no-store', headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify(payload) });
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
      if (!invalidSettings) await refresh(path === '/memory/edition');
      if (active()) feedback.textContent = report.textContent = message;
    } finally { setBusy(false); }
  }
  async function runNap() {
    if (!showingNap() || busy || !current?.card?.ok) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    setBusy(true);
    editionFeedback.textContent = 'Running Nap…';
    const unavailable = 'Could not confirm the Nap result.';
    let message = unavailable;
    try {
      const response = await fetch('/memory/nap', { method:'POST', cache:'no-store', headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify({payload:{}}) });
      const value = await response.json();
      if (response.ok && value?.ok === true && value.converged !== false) {
        const { judged, folded, stale } = value;
        message = [judged, folded, stale].every(Number.isInteger)
          ? `Nap finished: ${judged} judged, ${folded} folded, ${stale} stale.` : 'Nap finished.';
      } else message = sentence(value, unavailable);
    } catch (_) { /* The result could not be confirmed. */ }
    if (active() && editionDialog.open) editionFeedback.textContent = message;
    setBusy(false);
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
  content.addEventListener('click', event => {
    if (active() && event.target.closest('[data-memory-badge]') && !editionDialog.open) {
      if (!busy) editionFeedback.textContent = '';
      editionDialog.showModal();
      refreshNap();
    }
  });
  editionDialog.addEventListener('click', event => { if (event.target.closest('[data-modal-dismiss]')) editionDialog.close(); });
  saveDialog.addEventListener('click', event => { if (event.target.closest('[data-modal-dismiss]')) saveDialog.close(); });
  editionDialog.addEventListener('close', () => { if (active()) content.querySelector('[data-memory-badge]')?.focus(); });
  hermesToggle.addEventListener('change', setHermesBrain);
  napRun.addEventListener('click', runNap);
  editionSwitch.addEventListener('change', () => {
    const requested = editionSwitch.checked;
    editionSwitch.checked = editionOn;
    if (requested !== editionOn) change('/memory/edition', {edition:requested ? 'memory' : null}, editionFeedback);
  });
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope !== 'admin') return;
    if (event.detail.id === 'memory' && active()) { feedback.textContent = hermesFeedback.textContent = ''; replaceRows('Loading…'); refresh(); }
    else close();
  });
  document.addEventListener('noesis:projected', () => {
    const next = revision.value;
    if (active() && next && next !== drawnRevision && next !== pendingRevision) refresh();
  });
  new MutationObserver(() => { if (app.dataset.adminMode !== 'true') close(); }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', close);
})();
