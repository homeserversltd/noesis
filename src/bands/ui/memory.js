(() => {
  'use strict';
  const modal = document.querySelector('[data-memory-modal]');
  const content = modal.querySelector('[data-memory-content]');
  const feedback = modal.querySelector('[data-memory-feedback]');
  const app = document.querySelector('.app');
  const roles = { 'text-to-text': 'brain', 'embedding': 'embed', 'speech-to-text': 'ear' };
  const slots = ['brain', 'embed', 'ear'];
  const gib = 1073741824;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const name = file => String(file || '').replace(/\.gguf$/i, '');
  const active = () => app.dataset.adminMode === 'true' && modal.classList.contains('open');
  let generation = 0, current = null, busy = false;
  function close() { generation++; current = null; modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); }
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
    let out = card ? `<p>${esc(card.gpu?.name || 'GPU')} · ${esc((Number(card.gpu?.bytes) / gib).toFixed(1))} GiB</p>` : `<p>${esc(noGpu ? 'No GPU on this box' : sentence(cr.value))}</p>`;
    if (card) {
      const count = Math.max(0, Math.floor(Number(card.total_blocks) || 0));
      const halves = [];
      slots.forEach(slot => {
        const record = card.slots?.[slot];
        if (!record?.model) return;
        const save = library.find(x => x.file === record.model);
        const blocks = Math.max(0, Math.floor(Number(record.blocks) || 0));
        const held = save ? (Number(save.file_bytes) + Number(record.ctx ?? save.ctx ?? 0) * Number(record.kv_bytes_per_ctx ?? save.kv_bytes_per_ctx ?? 0)) / gib : NaN;
        const halfCount = Number.isFinite(held) && held > 0 ? Math.min(blocks * 2, Math.ceil(held * 2)) : blocks * 2;
        for (let i = 0; i < halfCount; i++) halves.push(slot);
      });
      while (halves.length < count * 2) halves.push('free');
      const part = slot => `<span class="memory-${esc(slot)}">${esc(slot.toUpperCase())}</span>`;
      out += `<div class="memory-grid" aria-label="GPU memory blocks">${Array.from({length: count}, (_, i) => `<div class="memory-block">${halves[i * 2] === halves[i * 2 + 1] ? part(halves[i * 2]) : part(halves[i * 2]) + part(halves[i * 2 + 1])}</div>`).join('')}</div>`;
      const used = Math.max(0, count - Number(card.free_blocks || 0));
      const percent = count ? Math.min(100, used / count * 100) : 0;
      out += `<div class="memory-current"><div class="memory-label">USED</div><div class="memory-bar ui-progress-bar__container"><div class="memory-bar-fill ui-progress-bar__fill ui-progress-bar__fill--memory" data-memory-used="${percent}"><span class="memory-text ui-progress-bar__text">${esc(used)} / ${esc(count)} GiB · ${esc(Math.round(percent))}%</span></div></div></div>`;
    }
    out += '<div aria-label="Slots">' + slots.map(slot => {
      const model = slotModel(card, conf.value, slot), record = card?.slots?.[slot];
      const port = conf.value?.value?.slots?.[slot]?.port;
      const description = model ? `${name(model)} · ${record?.blocks ?? '—'} blocks${port ? ` · :${port}` : ''}` : 'Empty';
      return `<div class="memory-legend"><span class="memory-${slot}">${slot.toUpperCase()}</span><span>${esc(description)}</span><button type="button" data-memory-eject="${slot}" ${!card || !model ? 'disabled' : ''}>Eject</button></div>`;
    }).join('') + '</div>';
    if (mr.ok) {
      const reason = mr.value.reason;
      if (reason && reason !== 'none') out += `<p>${esc(sentence({signal:reason}))}</p>`;
      if (card && Number(card.gpu?.bytes) >= 12 * gib) {
        const checked = mr.value.edition === 'memory';
        out += `<label><input type="checkbox" data-memory-edition ${checked ? 'checked' : ''}> Memory Max</label>`;
      }
    } else out += `<p>${esc(sentence(mr.value))}</p>`;
    out += '<h3>Model shelf</h3>';
    if (!lr.ok) out += `<p>${esc(sentence(lr.value))}</p>`;
    else if (!library.length) out += '<p>No models on the shelf.</p>';
    else out += library.map((save, index) => {
      const slot = roles[save.role], old = card?.slots?.[slot];
      const free = Number(card?.free_blocks), needed = Number(save.blocks), reclaim = Number(old?.blocks || 0);
      const fits = card && slot && Number.isFinite(free) && Number.isFinite(needed) && needed <= free + reclaim;
      const allowed = fits && save.selectable !== false && old?.model !== save.file;
      return `<div class="memory-save"><span>${esc(save.file)} · ${esc(save.role)} · ${esc(save.blocks)} blocks</span><button type="button" data-memory-save="${index}" ${allowed ? '' : 'disabled'}>Slot in</button></div>`;
    }).join('');
    content.innerHTML = out;
    const used = content.querySelector('[data-memory-used]');
    if (used) used.style.width = `${used.dataset.memoryUsed}%`;
  }
  async function refresh() {
    current = null;
    const turn = ++generation;
    try {
      const [card, library, memory, config] = await Promise.all(['card', 'library', 'memory', 'config'].map(read));
      if (!active() || turn !== generation) return;
      current = {card, library, memory, config}; draw(current);
    } catch (_) { if (active() && turn === generation) { current = null; content.textContent = 'Memory is unavailable. Please try again.'; } }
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
    if (event.target.closest('[data-memory-open]')) {
      if (app.dataset.adminMode !== 'true') return;
      modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false'); feedback.textContent = ''; content.textContent = 'Loading…'; refresh();
    } else if (event.target.closest('[data-memory-close]') || event.target === modal) close();
    else {
      const eject = event.target.closest('[data-memory-eject]');
      const save = event.target.closest('[data-memory-save]');
      if (eject && !eject.disabled) change(`/memory/slot/${eject.dataset.memoryEject}`, {model:null});
      if (save && !save.disabled) {
        const item = current?.library?.value?.saves?.[Number(save.dataset.memorySave)], slot = roles[item?.role];
        if (item && slot) change(`/memory/slot/${slot}`, {model:item.file});
      }
    }
  });
  modal.addEventListener('change', event => {
    if (event.target.matches('[data-memory-edition]')) change('/memory/edition', {edition:event.target.checked ? 'memory' : null});
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  new MutationObserver(() => { if (app.dataset.adminMode !== 'true') close(); }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', close);
})();
