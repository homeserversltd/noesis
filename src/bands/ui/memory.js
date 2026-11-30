(() => {
  'use strict';
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="memory"]');
  const content = panel.querySelector('[data-memory-content]');
  const feedback = panel.querySelector('[data-memory-feedback]');
  const empty = panel.querySelector('[data-memory-empty]');
  const revision = panel.querySelector('[data-memory-revision]');
  const app = document.querySelector('.app');
  const roles = { 'text-to-text': 'brain', 'embedding': 'embed', 'speech-to-text': 'ear', 'reranking': 'rerank' };
  const slots = ['brain', 'embed', 'ear', 'rerank'];
  const gib = 1073741824;

  const name = file => String(file || '').replace(/\.gguf$/i, '');
  const active = () => app.dataset.adminMode === 'true' && panel.classList.contains('active');
  let generation = 0, current = null, busy = false, drawnRevision = '', pendingRevision = null;
  function close() { generation++; current = null; pendingRevision = null; }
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
  const slotModel = (card, config, slot) => card?.slots?.[slot]?.model ?? config?.value?.slots?.[slot]?.model ?? null;
  function draw(data) {
    const { card: cr, library: lr, memory: mr, config: conf } = data;
    const card = cr.ok ? cr.value : null, library = lr.ok && Array.isArray(lr.value.saves) ? lr.value.saves : [];
    const noGpu = !cr.ok && cr.value?.firstMissingSignal === 'local-ai-no-gpu';
    const fragment = document.createDocumentFragment();
    const element = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
    const clone = selector => panel.querySelector(selector).content.firstElementChild.cloneNode(true);
    if (card) fragment.append(element('p', `${card.gpu?.name || 'GPU'} · ${(Number(card.gpu?.bytes) / gib).toFixed(1)} GiB`));
    else if (noGpu) fragment.append(empty.content.cloneNode(true));
    else fragment.append(element('p', sentence(cr.value)));
    const count = card ? Math.max(0, Math.floor(Number(card.total_blocks) || 0)) : 0;
    const maximum = Math.max(1, count);
    if (card) {
      const bars = clone('[data-memory-bars]');
      slots.filter(slot => Object.hasOwn(card.slots || {}, slot)).forEach(slot => {
        const record = card?.slots?.[slot];
        const model = slotModel(card, conf.value, slot);
        const blockReading = record?.blocks;
        const blocks = !model ? 0 : blockReading != null && Number.isFinite(Number(blockReading)) ? Math.max(0, Math.floor(Number(blockReading))) : null;
        const save = library.find(x => x.file === model);
        const held = save ? (Number(save.file_bytes) + Number(record?.ctx ?? save.ctx ?? 0) * Number(record?.kv_bytes_per_ctx ?? save.kv_bytes_per_ctx ?? 0)) / gib : NaN;
        const port = conf.value?.value?.slots?.[slot]?.port;
        const bar = clone('[data-memory-slot]');
        bar.dataset.state = model ? 'filled' : 'empty';
        bar.querySelector('.ui-usage-bar__tag').textContent = slot.toUpperCase();
        bar.querySelector('.ui-usage-bar__name').textContent = model ? name(model) : 'Empty';
        bar.querySelector('.ui-usage-bar__reading').textContent = `${blocks ?? '—'} of ${count} blocks`;
        const meter = bar.querySelector('meter'); meter.max = maximum; meter.setAttribute('aria-label', slot.toUpperCase());
        if (blocks == null) { meter.removeAttribute('value'); meter.hidden = true; } else meter.value = blocks;
        const detail = bar.querySelector('.ui-usage-bar__detail');
        if (model) detail.textContent = `${Number.isFinite(held) ? held.toFixed(1) : '—'} GiB · ${blocks ?? '—'} blocks${port ? ` · :${port}` : ''}`;
        else detail.remove();
        const eject = bar.querySelector('button'); eject.dataset.memoryEject = slot; eject.disabled = !card || !model;
        bars.append(bar);
      });
      if (card) {
        const used = Math.max(0, count - Number(card.free_blocks || 0));
        const percent = count ? Math.min(100, used / count * 100) : 0;
        const bar = clone('[data-memory-used]');
        bar.querySelector('.ui-usage-bar__tag').textContent = 'USED';
        bar.querySelector('.ui-usage-bar__reading').textContent = `${used} of ${count} · ${Math.round(percent)}%`;
        const meter = bar.querySelector('meter'); meter.max = maximum; meter.value = used; meter.setAttribute('aria-label', 'USED');
        bars.append(bar);
      }
      fragment.append(bars);
    }
    if (mr.ok) {
      const reason = mr.value.reason;
      if (card && Number(card.gpu?.bytes) >= 12 * gib) {
        const label = document.createElement('label'), input = document.createElement('input');
        input.type = 'checkbox'; input.dataset.memoryEdition = ''; input.checked = mr.value.edition === 'memory';
        label.append(input, document.createTextNode(' Memory Max')); fragment.append(label);
        if (reason && reason !== 'none' && reason !== 'not-chosen') fragment.append(element('p', sentence({signal:reason})));
      }
    } else fragment.append(element('p', sentence(mr.value)));
    const shelf = clone('[data-memory-shelf]');
    const title = element('h3', 'Model shelf'); title.className = 'memory-shelf-title'; fragment.append(title);
    fragment.append(shelf);
    if (!lr.ok) fragment.append(element('p', sentence(lr.value)));
    else if (!library.length) fragment.append(element('p', lr.value.refreshing === true ? 'Reading the shelf…' : 'No models on the shelf.'));
    else library.forEach((save, index) => {
      const slot = roles[save.role], old = card?.slots?.[slot];
      const free = Number(card?.free_blocks), needed = Number(save.blocks), reclaim = Number(old?.blocks || 0);
      const fits = card && slot && Object.hasOwn(card.slots || {}, slot) && Number.isFinite(free) && Number.isFinite(needed) && needed <= free + reclaim;
      const allowed = fits && save.selectable !== false && old?.model !== save.file;
      const row = clone('[data-memory-shelf-row]');
      row.querySelector('.ui-setting-row__label').textContent = save.file;
      row.querySelector('.ui-setting-row__status').textContent = `${save.role} · ${save.blocks} blocks`;
      const button = row.querySelector('button'); button.dataset.memorySave = index; button.disabled = !allowed;
      if (row.matches('li.ui-setting-rows__item')) shelf.append(row);
      else { const item = document.createElement('li'); item.className = 'ui-setting-rows__item'; item.append(row); shelf.append(item); }
    });
    content.replaceChildren(fragment);
  }
  async function refresh() {
    current = null;
    const turn = ++generation;
    const readingRevision = revision.value;
    pendingRevision = readingRevision;
    try {
      const [card, library, memory, config] = await Promise.all(['card', 'library', 'memory', 'config'].map(read));
      if (!active() || turn !== generation) return;
      current = {card, library, memory, config}; draw(current);
      drawnRevision = readingRevision;
    } catch (_) { if (active() && turn === generation) { current = null; content.textContent = 'Memory is unavailable. Please try again.'; } }
    finally { if (turn === generation) pendingRevision = null; }
  }
  async function change(path, payload) {
    // No action, including eject, may reach Caduceus without a successful GPU card read.
    if (!active() || busy || !current?.card?.ok) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    busy = true; feedback.textContent = 'Working…';
    let message = '';
    try {
      const response = await fetch(path, { method:'PUT', cache:'no-store', headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify(payload) });
      const value = await response.json();
      if (!response.ok || value.ok === false || value.converged === false) message = sentence(value);
    } catch (_) { message = 'Memory could not be changed. Please try again.'; }
    await refresh();
    if (active()) feedback.textContent = message;
    busy = false;
  }
  document.addEventListener('click', event => {
    {
      const eject = event.target.closest('[data-memory-eject]');
      const save = event.target.closest('[data-memory-save]');
      if (eject && !eject.disabled) change(`/memory/slot/${eject.dataset.memoryEject}`, {model:null});
      if (save && !save.disabled) {
        const item = current?.library?.value?.saves?.[Number(save.dataset.memorySave)], slot = roles[item?.role];
        if (item && slot) change(`/memory/slot/${slot}`, {model:item.file});
      }
    }
  });
  panel.addEventListener('change', event => {
    if (event.target.matches('[data-memory-edition]')) change('/memory/edition', {edition:event.target.checked ? 'memory' : null});
  });
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope !== 'admin') return;
    if (event.detail.id === 'memory' && active()) { feedback.textContent = ''; content.textContent = 'Loading…'; refresh(); }
    else close();
  });
  document.addEventListener('noesis:projected', () => {
    const next = revision.value;
    if (active() && next && next !== drawnRevision && next !== pendingRevision) refresh();
  });
  new MutationObserver(() => { if (app.dataset.adminMode !== 'true') close(); }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', close);
})();
