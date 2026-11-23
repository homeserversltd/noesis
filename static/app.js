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
      if (node.hasAttribute?.('data-bind-width')) {
        const width = resolve(state, node.dataset.bindWidth);
        node.style.width = typeof width === 'number' && Number.isFinite(width) ? `${Math.max(0, Math.min(100, width))}%` : '0%';
      }
      if (node.hasAttribute?.('data-bind-src')) node.setAttribute('src', safeURL(resolve(state, node.dataset.bindSrc)));
      if (node.hasAttribute?.('data-bind-url')) node.setAttribute('href', safeURL(resolve(state, node.dataset.bindUrl)));
      if (node.hasAttribute?.('data-bind-show')) { node.hidden = !resolve(state, node.dataset.bindShow); node.removeAttribute('data-initial-hidden'); }
      if (node.hasAttribute?.('data-bind-hide')) node.hidden = !!resolve(state, node.dataset.bindHide);
      if (node.hasAttribute?.('data-bind-class')) node.setAttribute('data-state', text(resolve(state, node.dataset.bindClass)));
      if (node.hasAttribute?.('data-bind-attr')) node.dataset.bindAttr.split(',').forEach(binding => {
        const [name, path] = binding.split(':'); const value = resolve(state, path);
        if (value == null) node.removeAttribute(name); else node.setAttribute(name, String(value));
        if (node.matches('meter') && name === 'value') { node.hidden = value == null; node.removeAttribute('data-initial-hidden'); }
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
      project(document, await response.json());
      document.querySelectorAll('[data-stat-tile]').forEach(tile => {
        const meter = tile.querySelector('meter');
        tile.dataset.state = meter && meter.value >= meter.high ? 'warning' : 'normal';
        if (!tile.classList.contains('ui-stat-tile--raised')) return;
        // meter.value defaults to zero when the reading is absent.
        const value = meter?.getAttribute('value')?.trim();
        const percent = value ? Number(value) : NaN;
        if (Number.isFinite(percent)) {
          tile.dataset.band = percent >= 90 ? 'hot' : percent >= 70 ? 'busy' : 'calm';
        } else {
          delete tile.dataset.band;
        }
      });
      document.dispatchEvent(new Event('noesis:projected')); connection.textContent = 'Live';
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
  const tabBar = document.querySelector('.tab-bar');
  const tabs = [...tabBar.querySelectorAll('[data-pane]')];
  const panes = [...document.querySelectorAll('[data-pane-panel]')];
  const adminModal = document.querySelector('[data-admin-modal-backdrop]');
  const adminForm = adminModal.querySelector('[data-admin-form]');
  const adminInput = adminForm.querySelector('input[name="pin"]');
  const adminFeedback = adminForm.querySelector('[data-admin-feedback]');
  const documentId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  let attendance = null, adminAttempt = 0, adminBusy = false;
  const actionHeaders = () => ({ 'content-type': 'application/json', 'x-noesis-action': '1', ...(attendance ? { 'x-caduceus-document': documentId, 'x-caduceus-attendance': attendance } : {}) });
  Object.defineProperty(window, 'noesisAttendanceHeaders', {
    value: () => !admin() ? null : attendance ? { 'x-caduceus-document': documentId, 'x-caduceus-attendance': attendance } : {},
  });
  const updatesList = document.querySelector('[data-updates-list]');
  const updatesCount = document.querySelector('[data-tab-scope="admin"] [data-tab-id="updates"] .ui-badge');
  const updatesEmpty = document.querySelector('[data-updates-empty]');
  let updatesGeneration = 0;
  const admin = () => app?.dataset.adminMode === 'true';
  const isUpdateFile = row => typeof row?.target_path === 'string' && row.target_path && typeof row.id === 'string' && row.id;
  function formatUpdateTime(value, format, unixSeconds = false) {
    if (typeof value !== 'string') return '';
    if (unixSeconds && /^\d+$/.test(value)) value = Number(value) * 1000;
    else if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : format.format(date);
  }
  function renderUpdates(feed) {
    if (!Array.isArray(feed?.interactables)) throw new Error('updates unavailable');
    const rows = feed.interactables.filter(isUpdateFile);
    if (!rows.length) return null;
    const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const frame = document.querySelector('[data-updates-frame]').content.firstElementChild.cloneNode(true);
    const waiting = frame.querySelector('.ui-update-cards__list');
    const silencedRows = rows.filter(row => row.silenced);
    let silenced;
    if (silencedRows.length) {
      const mold = document.querySelector('[data-updates-silenced-frame]').content.firstElementChild;
      frame.append(mold.querySelector('.ui-update-cards__group').cloneNode(true));
      silenced = mold.querySelector('.ui-update-cards__list--silenced').cloneNode(false);
      frame.append(silenced);
    }
    if (!rows.some(row => !row.silenced)) waiting.before(updatesEmpty.content.cloneNode(true));
    rows.forEach(row => {
      const hasDiff = typeof row.diff === 'string' && !!row.diff;
      const key = row.silenced ? (hasDiff ? 'silenced' : 'silenced-no-diff') : (hasDiff ? 'waiting' : 'no-diff');
      const card = document.querySelector(`[data-update-${key}]`).content.firstElementChild.cloneNode(true);
      card.dataset.updateId = row.id;
      const path = card.querySelector('.ui-update-card__path');
      path.textContent = row.target_path;
      const changed = formatUpdateTime(row.reference_changed_at, timeFormat);
      const seen = formatUpdateTime(row.created_at, timeFormat, true);
      if (changed || seen) {
        const times = document.createElement('small');
        times.className = 'muted';
        times.textContent = [changed && `Changed by HomeServer ${changed}`, seen && `Seen here ${seen}`].filter(Boolean).join(' · ');
        path.after(times);
      }
      const sentence = card.querySelector('.ui-update-card__sentence');
      if (typeof row.slice?.sentence === 'string' && row.slice.sentence) sentence.textContent = row.slice.sentence;
      else sentence.remove();
      if (hasDiff) {
        const pre = card.querySelector('.ui-update-card__diff');
        const lines = row.diff.split('\n');
        if (row.diff.endsWith('\n')) lines.pop();
        lines.forEach((raw, index) => {
          const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
          if (index) pre.append(document.createTextNode('\n'));
          const kind = line.startsWith('+++') || line.startsWith('---') ? 'context' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'context';
          const span = document.createElement('span');
          span.className = `ui-update-card__line ui-update-card__line--${kind}`;
          span.textContent = line; pre.append(span);
        });
      }
      const item = document.createElement('li'); item.className = 'ui-update-cards__item'; item.append(card);
      (row.silenced ? silenced : waiting).append(item);
    });
    return frame;
  }
  async function loadUpdates() {
    const generation = ++updatesGeneration;
    updatesList.textContent = 'Loading…';
    try {
      const response = await fetch('/interactables', { cache: 'no-store' });
      if (!response.ok) throw new Error('updates unavailable');
      const feed = await response.json();
      const markup = renderUpdates(feed);
      if (admin() && generation === updatesGeneration) {
        updatesCount.textContent = String(feed.interactables.filter(row => isUpdateFile(row) && !row.silenced).length);
        if (markup === null) updatesList.replaceChildren(updatesEmpty.content.cloneNode(true));
        else updatesList.replaceChildren(markup);
      }
    } catch (_) { if (admin() && generation === updatesGeneration) { updatesCount.textContent = '—'; updatesList.textContent = 'Updates unavailable'; } }
  }
  let updateBusy = false;
  async function updateAction(button) {
    if (!admin() || updateBusy) return;
    const row = button.closest('[data-update-id]'), action = button.dataset.updateAction;
    if (!row || !['run', 'silence', 'unsilence'].includes(action)) return;
    updateBusy = true; const status = row.querySelector('[data-update-feedback]');
    status.textContent = 'Working…';
    try {
      const response = await fetch(`/interactables/${encodeURIComponent(row.dataset.updateId)}/${action}`, { method: 'POST', headers: actionHeaders(), body: '{}' });
      if (!response.ok) throw new Error('update unavailable');
      const raw = await response.text();
      try { const receipt = JSON.parse(raw); if (receipt.ok === false || receipt.converged === false) throw new Error('update unavailable'); }
      catch (error) { if (!(error instanceof SyntaxError)) throw error; }
      await loadUpdates();
    } catch (_) { status.textContent = 'This update could not be changed. Please try again.'; }
    finally { updateBusy = false; }
  }
  function selectTab(id) {
    if (id === 'admin' && !admin()) return;
    tabs.forEach(tab => { const active = tab.dataset.pane === id; tab.classList.toggle('active', active); tab.setAttribute('aria-selected', String(active)); });
    panes.forEach(pane => { const active = pane.dataset.panePanel === id; pane.classList.toggle('active', active); pane.setAttribute('aria-selected', String(active)); });

  }
  function selectScopedTab(button) {
    const scope = button?.closest('[data-tab-scope]');
    if (!scope || button.hidden) return;
    const id = button.dataset.tabId;
    scope.querySelectorAll('[data-tab-id]').forEach(tab => {
      if (tab.closest('[data-tab-scope]') !== scope) return;
      const active = tab === button;
      tab.classList.toggle('active', active); tab.classList.toggle('ui-tab--active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    scope.querySelectorAll('[data-tab-panel]').forEach(panel => {
      if (panel.closest('[data-tab-scope]') === scope) panel.classList.toggle('active', panel.dataset.tabPanel === id);
    });
    document.dispatchEvent(new CustomEvent('noesis:subtab', {detail: {scope: scope.dataset.tabScope, id}}));
  }
  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    if (admin()) idleTimer = setTimeout(() => setAdmin(false), 15 * 60 * 1000);
  }
  function setAdmin(enabled) {
    if (!enabled) { attendance = null; adminAttempt++; }
    app.dataset.adminMode = String(enabled);
    adminButton.dataset.adminState = enabled ? 'logged-in' : 'logged-out'; adminButton.textContent = enabled ? 'Exit Admin Mode' : 'Enter Admin Mode';
    tabBar.classList.toggle('hidden', !enabled);
    if (enabled) loadUpdates();
    else {
      updatesGeneration++; modal.hidden = true;
      document.querySelectorAll('[data-forge-token] input, [data-dashboard-login] input, [data-woodpecker-token] input').forEach(input => { input.value = ''; });
      updatesCount.textContent = '—'; updatesList.replaceChildren(updatesEmpty.content.cloneNode(true));
      selectScopedTab(document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]')); selectTab('portals');
    }
    resetIdle();
  }
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'].forEach(name => document.addEventListener(name, resetIdle, { passive: true, capture: true }));
  function adminModalOpen(open) {
    if (!open) { adminAttempt++; adminInput.value = ''; }
    adminModal.classList.toggle('open', open); adminModal.setAttribute('aria-hidden', String(!open));
    if (open) { adminFeedback.textContent = ''; adminInput.focus(); }
  }
  // Overlay family members name their own close control with data-modal-close.
  const overlayFamily = '.modal-backdrop, .portal-modal-overlay, .ux-modal-backdrop, .ui-modal-backdrop, .modal-overlay';
  function topOverlay() {
    return [...document.querySelectorAll(overlayFamily)]
      .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      .reduce((top, node) => !top || (parseInt(getComputedStyle(node).zIndex, 10) || 0) >= (parseInt(getComputedStyle(top).zIndex, 10) || 0) ? node : top, null);
  }
  function dismissOverlay(overlay) {
    overlay.querySelector('[data-modal-close]')?.click();
  }
  let backdropPress = null;
  document.addEventListener('pointerdown', event => {
    const overlay = topOverlay();
    backdropPress = event.isPrimary && event.button === 0 && event.target === overlay ? { overlay, pointerId: event.pointerId } : null;
  });
  document.addEventListener('pointerup', event => {
    const press = backdropPress; backdropPress = null;
    if (press && event.isPrimary && event.button === 0 && event.pointerId === press.pointerId &&
        event.target === press.overlay && topOverlay() === press.overlay && !press.overlay.hasAttribute('data-modal-sticky')) dismissOverlay(press.overlay);
  });
  document.addEventListener('pointercancel', () => { backdropPress = null; });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const overlay = topOverlay();
    if (overlay) { event.preventDefault(); dismissOverlay(overlay); }
  });
  window.addEventListener('pagehide', () => { adminModalOpen(false); setAdmin(false); });
  async function enterAdmin() {
    if (adminBusy) return;
    adminBusy = true;
    const attempt = ++adminAttempt;
    try {
      const response = await fetch('/admin/entry', { cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      const entry = await response.json();
      if (attempt !== adminAttempt) return;
      if (entry.pin_required === false) setAdmin(true);
      else adminModalOpen(true);
    } catch (_) { if (attempt === adminAttempt) adminModalOpen(true); }
    finally { adminBusy = false; }
  }
  adminForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (adminBusy) return;
    adminBusy = true;
    const attempt = ++adminAttempt, body = { pin: adminInput.value };
    adminInput.value = '';
    try {
      const sending = fetch('/api/v1/attendance/open', { method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-caduceus-document': documentId }, body: JSON.stringify(body) });
      body.pin = '';
      const response = await sending, receipt = await response.json();
      if (attempt !== adminAttempt) return;
      if (!response.ok) throw new Error(response.status === 401 ? 'refused' : 'unavailable');
      if (typeof receipt.attendance !== 'string' || !receipt.attendance) throw new Error('unavailable');
      attendance = receipt.attendance; adminModalOpen(false); setAdmin(true);
    } catch (error) { if (attempt === adminAttempt) { adminFeedback.textContent = error.message === 'refused' ? 'PIN not accepted' : 'Admin Mode is unavailable. Please try again.'; adminInput.focus(); } }
    finally { body.pin = ''; adminInput.value = ''; adminBusy = false; }
  });
  let changing = false;
  async function change(slug, method, body) {
    if (!admin() || changing) return;
    changing = true;
    feedback.textContent = 'Saving…';
    try {
      const response = await fetch(`/portals/${encodeURIComponent(slug)}`, { method, headers: actionHeaders(), body: JSON.stringify(body) });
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
    if (event.target.closest('[data-admin-button]')) { if (admin()) setAdmin(false); else enterAdmin(); return; }
    if (event.target.closest('[data-admin-close]')) { adminModalOpen(false); return; }
    const subtab = event.target.closest('[data-tab-id]');
    if (subtab && subtab.closest('[data-tab-scope]')) { if (admin()) selectScopedTab(subtab); return; }
    const tab = event.target.closest('.tab-bar [data-pane]'); if (tab) { selectTab(tab.dataset.pane); return; }
    const update = event.target.closest('[data-update-action]'); if (update) { updateAction(update); return; }
    if (event.target.closest('[data-add-portal-close]')) { modal.hidden = true; return; }

    if (event.target.closest('[data-add-portal-open]')) { if (admin()) { modal.hidden = false; modal.querySelector('input[name="name"]').focus(); } return; }
    const remove = event.target.closest('[data-portal-remove]');
    if (remove) { if (admin() && confirm('Remove this portal?')) change(remove.dataset.slug, 'DELETE', {}); return; }
    const card = event.target.closest('[data-portal-card]'); if (card && !event.target.closest('button')) location.assign(safeURL(card.dataset.portalUrl));
  }
  document.addEventListener('click', click);
  document.addEventListener('keydown', event => {
    if (!['Enter', ' '].includes(event.key) || event.target.matches('input, textarea, select, button')) return;
    if (event.target.matches('[data-portal-card], [data-add-portal-open], .tab-bar [data-pane]')) { event.preventDefault(); click(event); }
  });
  open();
})();
