(() => {
  'use strict';
  const resolve = (state, path) => path.split('.').reduce((value, key) => value?.[key], state);
  const text = value => value == null ? '—' : String(value);
  const safeURL = value => {
    const url = String(value || '#');
    return !/[\s\x00-\x1f\\]/.test(url) && (/^https?:\/\//.test(url) || /^\/(?!\/)/.test(url) || url.startsWith('#')) ? url : '#';
  };
  // The only renderer after Maud's frame zero: paths and molds, never panes.
  function project(root, state) {
    const visit = node => {
      if (node.tagName === 'TEMPLATE') return;
      if (node.dataset?.bindPaused === 'true') return;
      if (node.hasAttribute?.('data-bind-each')) {
        const mold = node.querySelector(':scope > template');
        if (!mold) return;
        [...node.children].filter(child => child !== mold && !child.hasAttribute('data-bind-keep')).forEach(child => child.remove());
        [...node.children].filter(child => child.hasAttribute('data-bind-keep')).forEach(visit);
        const tail = node.querySelector(':scope > [data-bind-tail]');
        const rows = resolve(state, node.dataset.bindEach);
        if (Array.isArray(rows)) rows.forEach(row => {
          const fragment = mold.content.cloneNode(true); project(fragment, row); node.insertBefore(fragment, tail);
        });
        return;
      }
      if (node.hasAttribute?.('data-bind')) node.textContent = text(resolve(state, node.dataset.bind));
      if (node.hasAttribute?.('data-bind-src')) node.setAttribute('src', safeURL(resolve(state, node.dataset.bindSrc)));
      if (node.hasAttribute?.('data-bind-url')) node.setAttribute('href', safeURL(resolve(state, node.dataset.bindUrl)));
      if (node.hasAttribute?.('data-bind-show')) node.hidden = !resolve(state, node.dataset.bindShow);
      if (node.hasAttribute?.('data-bind-hide')) node.hidden = !!resolve(state, node.dataset.bindHide);
      if (node.hasAttribute?.('data-bind-class')) node.setAttribute('data-state', text(resolve(state, node.dataset.bindClass)));
      if (node.hasAttribute?.('data-bind-attr')) node.dataset.bindAttr.split(',').forEach(binding => {
        const [name, path] = binding.split(':'); const value = resolve(state, path);
        if (value == null) node.removeAttribute(name); else node.setAttribute(name, String(value));
      });
      [...(node.children || [])].forEach(visit);
    };
    [...root.children].forEach(visit);
  }
  let source = null, retry = null, controller = null, watchdog = null;
  let pulling = false, again = false;
  const connection = document.getElementById('connection-status');
  function close() {
    source?.close(); source = null;
    clearTimeout(retry); retry = null; clearTimeout(watchdog); watchdog = null; controller?.abort();
  }
  function renewWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => { close(); connection.textContent = 'Live updates paused'; if (!document.hidden) retry = setTimeout(open, 2000); }, 10000);
  }
  async function pull() {
    if (pulling) { again = true; return; }
    pulling = true; controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch('/state', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('state unavailable');
      project(document, await response.json()); document.dispatchEvent(new Event('noesis:projected')); connection.textContent = 'Live';
    } catch (_) { if (!document.hidden) connection.textContent = 'Live updates are not available yet'; }
    finally { clearTimeout(timeout); pulling = false; if (again && !document.hidden) { again = false; pull(); } }
  }
  function open() {
    close(); if (document.hidden) { connection.textContent = 'Paused'; return; }
    connection.textContent = 'Connecting…'; source = new EventSource('/events');
    source.addEventListener('lease', renewWatchdog); source.addEventListener('heartbeat', renewWatchdog);
    source.addEventListener('state.changed', () => { renewWatchdog(); pull(); });
    source.addEventListener('expired', () => { close(); if (!document.hidden) open(); });
    source.onerror = () => { close(); connection.textContent = 'Reconnecting…'; if (!document.hidden) retry = setTimeout(open, 2000); };
    renewWatchdog();
  }
  document.addEventListener('visibilitychange', open); window.addEventListener('pagehide', close); window.addEventListener('pageshow', open);
  document.addEventListener('noesis:refresh', pull);
  // Page-local presentation and explicit intent are not appliance authority.
  const app = document.querySelector('.app'), adminButton = document.querySelector('[data-admin-button]');
  const modal = document.querySelector('[data-add-portal-modal]'), feedback = document.getElementById('action-status');
  const forgeModal = document.querySelector('[data-forge-modal-backdrop]');
  const updatesModal = document.querySelector('[data-updates-modal-backdrop]');
  const updatesList = updatesModal.querySelector('[data-updates-list]');
  const admin = () => app?.dataset.adminMode === 'true';
  const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  function renderUpdates(feed) {
    if (!Array.isArray(feed?.interactables)) throw new Error('updates unavailable');
    const rows = feed.interactables.filter(row => typeof row?.target_path === 'string' && row.target_path && typeof row.id === 'string' && row.id);
    if (!rows.length) return 'Nothing waiting';
    const renderRow = row => {
      const sentence = typeof row.slice?.sentence === 'string' && row.slice.sentence ? `<p>${escapeHTML(row.slice.sentence)}</p>` : '';
      const diff = typeof row.diff === 'string' && row.diff ? `<pre class="updates-diff">${row.diff.split('\n').map(line => {
        const kind = line.startsWith('+++') || line.startsWith('---') ? '' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : '';
        return kind ? `<span class="${kind}">${escapeHTML(line)}</span>` : escapeHTML(line);
      }).join('\n')}</pre>` : '<p>Diff unavailable</p>';
      const buttons = (row.silenced ? ['unsilence'] : ['run', 'silence']).map(action => `<button type="button" data-update-action="${action}">${action === 'run' ? 'Yes' : action[0].toUpperCase() + action.slice(1)}</button>`).join('');
      return `<article class="modal-section" data-update-id="${escapeHTML(row.id)}"><p>${escapeHTML(row.target_path)}</p>${sentence}${diff}<div class="modal-actions">${buttons}</div><p data-update-feedback role="status"></p></article>`;
    };
    const pending = rows.filter(row => !row.silenced).map(renderRow).join('');
    const silenced = rows.filter(row => row.silenced).map(renderRow).join('');
    return pending + (silenced ? `<h3>Silenced</h3>${silenced}` : '');
  }
  async function loadUpdates() {
    updatesList.textContent = 'Loading…';
    try {
      const response = await fetch('/interactables', { cache: 'no-store' });
      if (!response.ok) throw new Error('updates unavailable');
      const markup = renderUpdates(await response.json());
      if (admin() && updatesModal.classList.contains('open')) updatesList.innerHTML = markup;
    } catch (_) { if (admin() && updatesModal.classList.contains('open')) updatesList.textContent = 'Updates unavailable'; }
  }
  function updatesOpen(open) {
    updatesModal.classList.toggle('open', open); updatesModal.setAttribute('aria-hidden', String(!open));
    if (open) { updatesModal.querySelector('[data-updates-close]').focus(); loadUpdates(); }
    else updatesList.textContent = 'Nothing waiting';
  }
  let updateBusy = false;
  async function updateAction(button) {
    if (!admin() || updateBusy) return;
    const row = button.closest('[data-update-id]'), action = button.dataset.updateAction;
    if (!row || !['run', 'silence', 'unsilence'].includes(action)) return;
    updateBusy = true; const status = row.querySelector('[data-update-feedback]');
    const body = {}, pin = document.querySelector('input[name="pin"]');
    if (pin?.value) { body.flags = { exousia: { pin: pin.value } }; pin.value = ''; }
    status.textContent = 'Working…';
    try {
      const sending = fetch(`/interactables/${encodeURIComponent(row.dataset.updateId)}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-noesis-action': '1' }, body: JSON.stringify(body) });
      if (body.flags) body.flags.exousia.pin = '';
      const response = await sending;
      if (!response.ok) throw new Error('update unavailable');
      const raw = await response.text();
      try { const receipt = JSON.parse(raw); if (receipt.ok === false || receipt.converged === false) throw new Error('update unavailable'); }
      catch (error) { if (!(error instanceof SyntaxError)) throw error; }
      await loadUpdates();
    } catch (_) { status.textContent = 'This update could not be changed. Please try again.'; }
    finally { if (body.flags) body.flags.exousia.pin = ''; updateBusy = false; }
  }
  function forgeModalOpen(open) {
    forgeModal.classList.toggle('open', open); forgeModal.setAttribute('aria-hidden', String(!open));
    if (open) forgeModal.querySelector('input[name="token"]').focus(); else forgeModal.querySelector('input[name="token"]').value = '';
  }
  function setAdmin(enabled) {
    app.dataset.adminMode = String(enabled);
    adminButton.dataset.adminState = enabled ? 'logged-in' : 'logged-out'; adminButton.textContent = enabled ? 'Exit Admin Mode' : 'Enter Admin Mode';
    if (!enabled) { modal.hidden = true; forgeModalOpen(false); updatesOpen(false); document.querySelectorAll('input[name="pin"]').forEach(input => { input.value = ''; }); }
  }
  let changing = false;
  async function change(slug, method, body) {
    if (!admin() || changing) return;
    changing = true; const pin = document.querySelector('input[name="pin"]');
    if (pin?.value) { body.flags = { exousia: { pin: pin.value } }; pin.value = ''; }
    feedback.textContent = 'Saving…';
    try {
      const response = await fetch(`/portals/${encodeURIComponent(slug)}`, { method, headers: { 'content-type': 'application/json', 'x-noesis-action': '1' }, body: JSON.stringify(body) });
      const receipt = await response.json();
      if (!response.ok || receipt.ok === false || receipt.converged === false) throw new Error('change unavailable');
      feedback.textContent = method === 'DELETE' ? 'Portal removed.' : 'Portal saved.'; modal.hidden = true;
      // The collector and the single projector own the cards, never this intent.
    } catch (_) { feedback.textContent = 'Your portal could not be changed. Please try again.'; }
    finally { changing = false; }
  }
  document.addEventListener('submit', event => {
    const form = event.target.closest('[data-portal-add]'); if (!form) return;
    event.preventDefault(); if (!admin() || !form.reportValidity()) return;
    const data = new FormData(form), name = String(data.get('name') || '');
    const slug = name.toLowerCase().replace(/[^\p{Alphabetic}\p{Number}]+/gu, '-');
    change(slug, 'PUT', { name, description: String(data.get('description') || ''), services: String(data.get('services') || '').split(',').map(value => value.trim()).filter(Boolean),
      type: String(data.get('type') || 'systemd'), port: data.get('port') ? Number(data.get('port')) : null, localURL: String(data.get('localURL') || ''), remoteURL: data.get('remoteURL') || null });
  });
  function click(event) {
    if (event.target.closest('[data-admin-button]')) { setAdmin(!admin()); return; }
    if (event.target.closest('[data-updates-open]')) { if (admin()) updatesOpen(true); return; }
    if (event.target.closest('[data-updates-close]') || event.target === updatesModal) { updatesOpen(false); return; }
    const update = event.target.closest('[data-update-action]'); if (update) { updateAction(update); return; }
    if (event.target.closest('[data-add-portal-close]')) { modal.hidden = true; return; }
    if (event.target.closest('[data-forge-open]')) { if (admin()) forgeModalOpen(true); return; }
    if (event.target.closest('[data-forge-modal-close]') || event.target === forgeModal) { forgeModalOpen(false); return; }
    if (event.target.closest('[data-add-portal-open]')) { if (admin()) { modal.hidden = false; modal.querySelector('input[name="name"]').focus(); } return; }
    const remove = event.target.closest('[data-portal-remove]');
    if (remove) { if (admin() && confirm('Remove this portal?')) change(remove.dataset.slug, 'DELETE', {}); return; }
    const card = event.target.closest('[data-portal-card]'); if (card && !event.target.closest('button')) location.assign(safeURL(card.dataset.portalUrl));
  }
  document.addEventListener('click', click);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { modal.hidden = true; forgeModalOpen(false); updatesOpen(false); return; }
    if (!['Enter', ' '].includes(event.key) || event.target.matches('input, textarea, select, button')) return;
    if (event.target.matches('[data-portal-card], [data-add-portal-open]')) { event.preventDefault(); click(event); }
  });
  open();
})();
