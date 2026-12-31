(() => {
  'use strict';
  const {attendedPost, disableSwitch, reconnect, sleep} = window.noesisClient;
  const resolve = (state, path) => path.split('.').reduce((value, key) => value?.[key], state);
  const text = value => value == null ? '—' : String(value);
  const safeURL = value => {
    const url = String(value || '#');
    return !/[\s\x00-\x1f\\]/.test(url) && (/^https?:\/\//.test(url) || /^\/(?!\/)/.test(url) || url.startsWith('#')) ? url : '#';
  };
  const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const setHidden = (node, value) => { if (node.hidden !== value) node.hidden = value; };
  function setAttr(node, name, value) {
    if (value == null) {
      if (node.hasAttribute(name)) node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  // Opt-in keyed molds keep a form mounted, including its focus and draft.
  function projectKeyed(node, mold, rows, visit) {
    const children = [...node.children];
    const kept = child => child.hasAttribute('data-bind-keep') || child.hasAttribute('data-bind-tail');
    const existing = new Map();
    const stale = new Set();
    const unkeyed = [];
    for (const child of children) {
      if (child === mold) continue;
      if (kept(child)) { visit(child); continue; }
      stale.add(child);
      const key = child.dataset.bindItem;
      if (key && !existing.has(key)) existing.set(key, child);
      else unkeyed.push(child);
    }
    const ordered = [];
    const seen = new Set();
    let unkeyedIndex = 0;
    if (Array.isArray(rows)) for (const row of rows) {
      const value = resolve(row, node.dataset.bindKey);
      const key = typeof value === 'string' && value && !seen.has(value) ? value : null;
      if (key !== null) seen.add(key);
      // A legacy row without a unique key still projects, by position.
      const prior = key === null ? unkeyed[unkeyedIndex++] : existing.get(key);
      const child = prior ?? mold.content.firstElementChild.cloneNode(true);
      stale.delete(child);
      setAttr(child, 'data-bind-item', key);
      project({children: [child]}, row);
      ordered.push(child);
    }
    // Remove stale rows first so a deletion doesn't move surviving siblings.
    stale.forEach(child => child.remove());
    let cursor = mold.nextElementSibling;
    for (const child of ordered) {
      while (cursor && kept(cursor) && !cursor.hasAttribute('data-bind-tail')) cursor = cursor.nextElementSibling;
      if (cursor === child) cursor = cursor.nextElementSibling;
      else if (child.parentNode === node && node.moveBefore) node.moveBefore(child, cursor);
      else node.insertBefore(child, cursor);
    }
  }
  // The only renderer after Maud's frame zero: paths and molds, never panes.
  function project(root, state) {
    const visit = node => {
      if (node.tagName === 'TEMPLATE') return;
      if (node.dataset?.bindPaused === 'true') return;
      if (node.hasAttribute?.('data-bind-each')) {
        const mold = node.querySelector(':scope > template');
        if (!mold) return;
        if (node.dataset.bindKey) { projectKeyed(node, mold, resolve(state, node.dataset.bindEach), visit); return; }
        [...node.children].filter(child => child !== mold && !child.hasAttribute('data-bind-keep')).forEach(child => child.remove());
        [...node.children].filter(child => child.hasAttribute('data-bind-keep')).forEach(visit);
        const tail = node.querySelector(':scope > [data-bind-tail]');
        const rows = resolve(state, node.dataset.bindEach);
        if (Array.isArray(rows)) rows.forEach(row => {
          const fragment = mold.content.cloneNode(true); project(fragment, row); node.insertBefore(fragment, tail);
        });
        return;
      }
      if (node.hasAttribute?.('data-bind')) setText(node, text(resolve(state, node.dataset.bind)));
      if (node.hasAttribute?.('data-bind-src')) setAttr(node, 'src', safeURL(resolve(state, node.dataset.bindSrc)));
      if (node.hasAttribute?.('data-bind-url')) setAttr(node, 'href', safeURL(resolve(state, node.dataset.bindUrl)));
      if (node.hasAttribute?.('data-bind-show')) { setHidden(node, !resolve(state, node.dataset.bindShow)); setAttr(node, 'data-initial-hidden', null); }
      if (node.hasAttribute?.('data-bind-hide')) setHidden(node, !!resolve(state, node.dataset.bindHide));
      if (node.hasAttribute?.('data-bind-class')) setAttr(node, 'data-state', text(resolve(state, node.dataset.bindClass)));
      if (node.hasAttribute?.('data-bind-attr')) node.dataset.bindAttr.split(',').forEach(binding => {
        const [name, path] = binding.split(':'); const value = resolve(state, path);
        setAttr(node, name, value == null ? null : String(value));
        if (node.matches('meter') && name === 'value') { setHidden(node, value == null); setAttr(node, 'data-initial-hidden', null); }
      });
      if (node.hasAttribute?.('data-assistant-status')) {
        const alive = resolve(state, 'alive.value');
        const warn = alive >= 1 && state.memory?.assistant_needs_local_model === true;
        const reading = warn ? '' : alive == null ? 'Checking assistant…' : alive >= 1 ? '● Assistant ready' : '○ Assistant offline';
        const label = node.querySelector('[data-assistant-reading]');
        setText(label, reading);
        setAttr(node, 'data-state', warn ? 'warn' : alive >= 1 ? 'ready' : 'idle');
        setAttr(node, 'title', `Processes: ${alive ?? 'unknown'} · Observed: ${resolve(state, 'alive.observed_at') ?? 'unknown'}`);
      }
      if (node.hasAttribute?.('data-memory-gpu-sensors')) {
        const sensors = ['gpu_temperature', 'gpu_power', 'gpu_fan'].map(key => state.system?.[key]).filter(Boolean).join(' · ');
        setText(node, sensors);
      }
      [...(node.children || [])].forEach(visit);
    };
    [...root.children].forEach(visit);
  }
  let source = null, retry = null, controller = null, watchdog = null;
  let pulling = false, again = false;
  let inactivityHeadless = false;
  let lastEligibleActivity = Date.now();
  let idleSeconds = null, idleReadInFlight = false, idleInterval = null;
  const connection = document.getElementById('connection-status');
  const connectionFooter = connection.closest('footer');
  function setConnectionStatus(status) {
    setHidden(connectionFooter, status === 'Live');
    setText(connection, status);
  }
  function close() {
    source?.close(); source = null;
    clearTimeout(retry); retry = null; clearTimeout(watchdog); watchdog = null; controller?.abort();
  }
  function renewWatchdog() {
    if (inactivityHeadless) return;
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (inactivityHeadless) return;
      close(); setConnectionStatus('Live updates paused');
      if (!document.hidden) retry = setTimeout(open, 2000);
    }, 35000);
  }
  async function pull() {
    if (inactivityHeadless) return;
    if (pulling) { again = true; return; }
    pulling = true; controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch('/state', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('state unavailable');
      const state = await response.json();
      if (inactivityHeadless) return;
      project(document, state);
      document.querySelectorAll('[data-stat-tile]').forEach(tile => {
        const meter = tile.querySelector('meter');
        setAttr(tile, 'data-state', meter && meter.value >= meter.high ? 'warning' : 'normal');
        if (!tile.classList.contains('ui-stat-tile--raised')) return;
        // meter.value defaults to zero when the reading is absent.
        const value = meter?.getAttribute('value')?.trim();
        const percent = value ? Number(value) : NaN;
        setAttr(tile, 'data-band', Number.isFinite(percent) ? (percent >= 90 ? 'hot' : percent >= 70 ? 'busy' : 'calm') : null);
      });
      document.dispatchEvent(new Event('noesis:projected'));
      // A successful manual refresh does not mean the event stream is connected.
      if (source?.readyState === EventSource.OPEN) setConnectionStatus('Live');
    } catch (_) {
      if (!inactivityHeadless && !document.hidden && source?.readyState === EventSource.OPEN) {
        setConnectionStatus('Live updates are not available yet');
      }
    }
    finally { clearTimeout(timeout); pulling = false; if (!inactivityHeadless && again && !document.hidden) { again = false; pull(); } }
  }
  function open() {
    close();
    if (inactivityHeadless) { setConnectionStatus('Disconnected'); return; }
    if (document.hidden) { setConnectionStatus('Paused'); return; }
    setConnectionStatus('Connecting…'); source = new EventSource('/events');
    source.addEventListener('lease', renewWatchdog); source.addEventListener('heartbeat', renewWatchdog);
    source.addEventListener('state.changed', () => { renewWatchdog(); pull(); });
    source.addEventListener('expired', () => {
      if (inactivityHeadless) return;
      close(); if (!document.hidden) open();
    });
    source.onerror = () => {
      if (inactivityHeadless) return;
      close(); setConnectionStatus('Reconnecting…'); if (!document.hidden) retry = setTimeout(open, 2000);
    };
    renewWatchdog();
  }
  document.addEventListener('visibilitychange', open); window.addEventListener('pagehide', close); window.addEventListener('pageshow', open);
  document.addEventListener('noesis:refresh', pull);
  // Page-local presentation and explicit intent are not appliance authority.
  const app = document.querySelector('.app'), adminButton = document.querySelector('[data-admin-button]');
  const portalDialog = document.querySelector('[data-add-portal-modal]'), feedback = document.getElementById('action-status');
  const tabBar = document.querySelector('.tab-bar');
  const tabs = [...tabBar.querySelectorAll('[data-pane]')];
  const panes = [...document.querySelectorAll('[data-pane-panel]')];
  const adminModal = document.querySelector('[data-admin-modal-backdrop]');
  const adminForm = adminModal.querySelector('[data-admin-form]');
  const adminInput = adminForm.querySelector('input[name="pin"]');
  const adminFeedback = adminForm.querySelector('[data-admin-feedback]');
  const documentId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  let attendance = null, attendanceGeneration = 0, adminAttempt = 0, adminBusy = false, attendanceRequest = null;
  const actionHeaders = () => ({ 'content-type': 'application/json', 'x-noesis-action': '1', ...(attendance ? { 'x-caduceus-document': documentId, 'x-caduceus-attendance': attendance } : {}) });
  Object.defineProperty(window, 'noesisAttendanceHeaders', {
    value: () => !admin() ? null : attendance ? { 'x-caduceus-document': documentId, 'x-caduceus-attendance': attendance } : {},
  });
  const updatesList = document.querySelector('[data-updates-list]');
  const statusSlot = document.querySelector('[data-scaffold-slot="update-status"]');
  const interactablesSlot = document.querySelector('[data-scaffold-slot="update-interactables"]');
  function settleUpdateSlot(slot, state) {
    if (slot.dataset.scaffoldState === 'ready' && state !== 'ready') return;
    slot.dataset.scaffoldState = state;
    slot.setAttribute('aria-busy', 'false');
    if (state === 'fault') slot.dataset.scaffoldError = 'unavailable';
    else { delete slot.dataset.scaffoldError; slot.dataset.scaffoldUpdatedAt = String(Date.now()); }
    slot.querySelector('[data-scaffold-status="pending"]').hidden = true;
    slot.querySelector('[data-updates-slot-body]').hidden = false;
  }
  function resetUpdateSlot(slot) {
    slot.dataset.scaffoldState = 'pending';
    slot.setAttribute('aria-busy', 'true');
    delete slot.dataset.scaffoldError;
    delete slot.dataset.scaffoldUpdatedAt;
    slot.querySelector('[data-scaffold-status="pending"]').hidden = false;
    slot.querySelector('[data-updates-slot-body]').hidden = true;
  }
  const updatesCount = document.querySelector('[data-tab-scope="admin"] [data-tab-id="updates"] .ui-badge');
  updatesCount.textContent = '';
  updatesCount.hidden = true;
  const updatesEmpty = document.querySelector('[data-updates-empty]');
  const updateCard = document.querySelector('[data-update-status-card]');
  const updateNow = updateCard.querySelector('[data-update-now] button');
  const updateCheck = updateCard.querySelector('[data-update-check] button');
  const updateTimer = updateCard.querySelector('[data-update-timer]');
  const scheduleDialog = document.getElementById('update-schedule-modal');
  const scheduleButton = updateCard.querySelector('[data-update-schedule-button]');
  const scheduleFeedback = updateCard.querySelector('[data-update-schedule-feedback]');
  const updateFeedback = updateCard.querySelector('[data-update-status-feedback]');
  const modulesModal = document.querySelector('[data-update-modules-modal]');
  const breakerFrame = modulesModal.querySelector('[data-update-modules-breaker-frame]');
  const modulesBreaker = breakerFrame.querySelector('[data-update-modules-safe-breaker]');
  const breakerSummary = breakerFrame.querySelector('.ui-update-safe-breaker__summary');
  breakerSummary.setAttribute('aria-live', 'polite');
  const modeDeltaDialog = document.querySelector('[data-update-mode-delta-dialog]');
  const modeGuideWrap = modeDeltaDialog.querySelector('[data-update-mode-guide-wrap]');
  const modeGuideLink = modeDeltaDialog.querySelector('[data-update-mode-guide-link]');
  let modeGuideTurn = 0;
  let updatesGeneration = 0;
  let lastHistory = null, lastService = null, lastSoftware = null, lastReviews = null;
  let statusActionBusy = false, updateCanRun = false, timerEnabled = null;
  let scheduleCalendar = null, scheduleSave = null, scheduleGeneration = 0;
  let safeMode = null, safeModeRead = null, safeModeSave = null;
  let updateWatch = null, updateNowLabel = 'Update Now';
  let updateFilterQuery = '';
  const admin = () => app?.dataset.adminMode === 'true';
  const updatesActive = () => admin() && updateCard.closest('[data-pane-panel]').classList.contains('active') &&
    updateCard.closest('[data-tab-panel]').classList.contains('active');
  const isUpdateFile = row => typeof row?.target_path === 'string' && row.target_path && typeof row.id === 'string' && row.id;
  const isHouseholdTrustRenewal = row => row?.id === 'household-trust-renew' && row?.kind === 'household-trust-renew';
  const isActionableUpdate = row => Boolean(isUpdateFile(row)) || isHouseholdTrustRenewal(row);
  const isPendingConfigFile = row => !row.silenced && !isHouseholdTrustRenewal(row) && isUpdateFile(row);
  function softwareUpdate(stored) {
    const answer = stored?.answer;
    const pendingCount = answer?.modules?.pending ?? answer?.pending_software_steps;
    const validCount = value => Number.isSafeInteger(value) && value >= 0;
    const ready = answer?.ok === true && typeof answer.pending === 'boolean' &&
      (!answer.pending || validCount(pendingCount));
    return {ready, count: ready && answer.pending ? pendingCount : 0};
  }
  function renderUpdateBadge(stored) {
    const software = softwareUpdate(stored);
    const show = software.ready && software.count > 0;
    updatesCount.hidden = !show;
    updatesCount.textContent = show ? String(software.count) : '';
  }
  function formatUpdateTime(value, format, unixSeconds = false) {
    if (typeof value !== 'string') return '';
    if (unixSeconds && /^\d+$/.test(value)) value = Number(value) * 1000;
    else if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : format.format(date);
  }
  function renderUpdates(feed) {
    if (!Array.isArray(feed?.interactables)) throw new Error('updates unavailable');
    const rows = feed.interactables.filter(isActionableUpdate);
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
      path.textContent = row.target_path || row.name || row.id;
      if (!row.silenced && isHouseholdTrustRenewal(row)) {
        card.querySelector('[data-update-action="run"]').textContent = 'Renew household trust';
      }
      const changed = formatUpdateTime(row.reference_changed_at, timeFormat);
      const seen = formatUpdateTime(row.created_at, timeFormat, true);
      if (changed || seen) {
        const times = document.createElement('small');
        times.className = 'muted';
        times.textContent = [changed && `Updated ${changed}`, seen && `Seen here ${seen}`].filter(Boolean).join(' · ');
        path.after(times);
      }
      const sentence = card.querySelector('.ui-update-card__sentence');
      const copy = typeof row.slice?.sentence === 'string' && row.slice.sentence.trim() ? row.slice.sentence :
        typeof row.description === 'string' && row.description.trim() ? row.description : '';
      if (copy) sentence.textContent = copy.replace(/^HomeServer updated\b/, 'HomeSI updated');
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
      const item = document.createElement('li'); item.className = 'ui-update-cards__item'; item.dataset.scaffoldKey = row.id; item.append(card);
      if (isPendingConfigFile(row)) item.setAttribute('data-pending-config-file', '');
      (row.silenced ? silenced : waiting).append(item);
    });
    return { frame, waiting };
  }
  function renderUpdateToolbar(list) {
    const waiting = [...list.querySelectorAll('.ui-update-cards__item[data-pending-config-file]')];
    let toolbar = updatesList.querySelector('.ui-update-cards__toolbar');
    if (waiting.length <= 1) { toolbar?.remove(); return; }

    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'ui-update-cards__toolbar';
      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'ui-input ui-update-cards__filter';
      input.placeholder = 'Filter files…';
      input.setAttribute('aria-label', 'Filter pending config files');
      input.value = updateFilterQuery;
      const count = document.createElement('span');
      count.className = 'ui-update-cards__count';
      count.setAttribute('aria-live', 'polite');
      const actions = document.createElement('div');
      actions.className = 'ui-update-cards__toolbar-actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ui-button ui-button--small';
      actions.append(button);
      toolbar.append(input, count, actions);
      updatesList.prepend(toolbar);
    }

    const input = toolbar.querySelector('.ui-update-cards__filter');
    const count = toolbar.querySelector('.ui-update-cards__count');
    const button = toolbar.querySelector('button');
    const visibleDiffs = () => waiting.filter(item => !item.hidden)
      .flatMap(item => [...item.querySelectorAll('details.ui-update-card__diff-disclosure')]);
    const allOpen = diffs => diffs.length > 0 && diffs.every(diff => diff.open);
    const refreshToggle = () => {
      const diffs = visibleDiffs();
      button.disabled = !diffs.length;
      const label = allOpen(diffs) ? 'Collapse all' : 'Expand all';
      if (button.textContent !== label) button.textContent = label;
    };
    const filter = () => {
      const query = updateFilterQuery.trim().toLowerCase();
      let visible = 0;
      for (const item of waiting) {
        item.hidden = !!query && ![...item.querySelectorAll('.ui-update-card__path, .ui-update-card__sentence')]
          .some(node => node.textContent.toLowerCase().includes(query));
        if (!item.hidden) visible++;
      }
      const label = query ? `${visible} of ${waiting.length} files` : `${waiting.length} files`;
      if (count.textContent !== label) count.textContent = label;
      refreshToggle();
    };
    input.oninput = () => { updateFilterQuery = input.value; filter(); };
    button.onclick = () => {
      const diffs = visibleDiffs();
      const open = !allOpen(diffs);
      diffs.forEach(diff => { diff.open = open; });
      refreshToggle();
    };
    list.addEventListener('toggle', refreshToggle, true);
    filter();
  }
  function morphUpdateRow(current, incoming) {
    if (current.nodeType !== incoming.nodeType || current.nodeName !== incoming.nodeName) {
      current.replaceWith(incoming); return;
    }
    if (current.nodeType === Node.TEXT_NODE) {
      if (current.nodeValue !== incoming.nodeValue) current.nodeValue = incoming.nodeValue;
      return;
    }
    if (current.nodeType !== Node.ELEMENT_NODE) return;
    for (const attribute of [...current.attributes]) {
      if (attribute.name !== 'open' && !incoming.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
    }
    for (const attribute of incoming.attributes) {
      if (attribute.name !== 'open' && current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
    }
    const oldChildren = [...current.childNodes], newChildren = [...incoming.childNodes];
    for (let i = 0; i < Math.max(oldChildren.length, newChildren.length); i++) {
      if (!oldChildren[i]) current.append(newChildren[i]);
      else if (!newChildren[i]) oldChildren[i].remove();
      else morphUpdateRow(oldChildren[i], newChildren[i]);
    }
  }
  async function loadUpdates() {
    const generation = ++updatesGeneration;
    const statsRead = readUpdateJSON('/indicator-panels?kind=update');
    lastSoftware = lastReviews = null;
    updateCanRun = false;
    renderUpdateBadge(null);
    try {
      const response = await fetch('/interactables', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('updates unavailable');
      const feed = await response.json();
      if (feed?.ok === false) throw new Error('updates unavailable');
      const markup = renderUpdates(feed);
      if (admin() && generation === updatesGeneration) {
        const waiting = feed.interactables.filter(row => isActionableUpdate(row) && !row.silenced);
        lastReviews = {
          files: waiting.filter(isPendingConfigFile).length,
          trust: waiting.filter(isHouseholdTrustRenewal).length,
        };
        if (markup === null) updatesList.replaceChildren(updatesEmpty.content.cloneNode(true));
        else {
          const { frame, waiting } = markup;
          const oldRows = new Map([...updatesList.querySelectorAll('[data-scaffold-key]')].map(row => [row.dataset.scaffoldKey, row]));
          frame.querySelectorAll('[data-scaffold-key]').forEach(row => {
            const old = oldRows.get(row.dataset.scaffoldKey);
            if (old) { morphUpdateRow(old, row); row.replaceWith(old); }
          });
          const currentFrame = updatesList.querySelector(':scope > .ui-update-cards');
          if (currentFrame) currentFrame.replaceWith(frame);
          else updatesList.replaceChildren(frame);
          renderUpdateToolbar(waiting);
        }
        settleUpdateSlot(interactablesSlot, 'ready');
      }
    } catch (_) {
      if (admin() && generation === updatesGeneration && interactablesSlot.dataset.scaffoldState !== 'ready') {
        updatesList.textContent = 'Updates unavailable';
        settleUpdateSlot(interactablesSlot, 'fault');
      }
    }
    const stats = await statsRead;
    if (admin() && generation === updatesGeneration) {
      lastSoftware = stats?.update ?? null;
      renderUpdateBadge(lastSoftware);
      return lastSoftware;
    }
    return null;
  }
  const updateStatusPath = '/update/status', updateHistoryPath = '/update/history', updateModuleModePath = '/update/module-mode';
  const updateSchedulePath = '/update/schedule';
  const updateStatusDoor = '/appliance/harmonia-update-engine/read-the-harmonia-update-profile-state-and-route-presence';
  const updateHistoryDoor = '/appliance/harmonia-update-engine/list-every-harmonia-update-history-entry';
  function updateReplyMatches(value, path) {
    if (value?.schema !== 'caduceus.staff.receipt.v1') return false;
    // The upstream door path here omits the /api/v1 prefix.
    const target = path.slice(1);
    const slash = target.lastIndexOf('/');
    const noun = slash < 0 ? target : target.slice(0, slash);
    const verb = slash < 0 ? '' : target.slice(slash + 1);
    return value.stop?.noun === noun && value.stop?.verb === verb;
  }
  const updateReplyOK = value => value?.ok === true && value.converged !== false &&
    (value.doorSignal === undefined || value.doorSignal === 'none');
  async function readUpdateJSON(path, init) {
    try {
      const {timeoutMs, ...requestInit} = init || {};
      const buildInit = () => ({
        cache: 'no-store', ...(!requestInit.method ? { signal: AbortSignal.timeout(5000) } : {}), ...requestInit,
        ...(requestInit.method ? {headers:actionHeaders(), ...(timeoutMs ? {signal:AbortSignal.timeout(timeoutMs)} : {})} : {}),
      });
      const response = requestInit.method
        ? await window.noesisFetchAttended(path, buildInit)
        : await fetch(path, buildInit());
      return response.ok ? await response.json() : null;
    } catch (_) { return null; }
  }
  function postUpdateJSON(path, payload, timeoutMs) {
    return readUpdateJSON(path, { method: 'POST', body: JSON.stringify(payload), ...(timeoutMs ? {timeoutMs} : {}) });
  }
  async function readUpdateSafeModules() {
    const receipt = await postUpdateJSON(updateModuleModePath, {}, 5000);
    return updateReplyOK(receipt) && Array.isArray(receipt.safe_modules) &&
      receipt.safe_modules.every(id => typeof id === 'string' && id) ? receipt.safe_modules : null;
  }
  function updateRunTime(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value.trim());
    if (!match) return null;
    const [, day, clock, zone] = match;
    const time = Date.parse(clock ? `${day}T${clock}${zone || 'Z'}` : day);
    return Number.isFinite(time) ? time : null;
  }
  const updateLocalTime = time => time === null ? 'Time unavailable' : new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' });
  function syncSafeModeControl() {
    const disabled = safeMode === null || !!safeModeRead || !!safeModeSave || modulesLoading || moduleSaving || statusActionBusy || !!updateWatch;
    disableSwitch(modulesBreaker, disabled);
  }
  function disableUpdateControls(now, timer = now) {
    updateNow.disabled = now || !updateCanRun || !!updateWatch || !!safeModeSave;
    updateCheck.disabled = statusActionBusy || !!updateWatch || !!safeModeSave;
    disableSwitch(updateTimer, timer || !!safeModeSave);
    syncSafeModeControl();
  }
  function renderSafeMode(safeModules) {
    if (safeModules === null && statusSlot.dataset.scaffoldState === 'ready' && safeMode !== null) { syncSafeModeControl(); return; }
    safeMode = safeModules?.includes('harmonia') ?? null;
    modulesBreaker.checked = safeMode === true;
    breakerFrame.dataset.safeMode = safeMode === null ? 'unknown' : safeMode ? 'on' : 'off';
    breakerSummary.textContent = safeMode === null ? 'Safe mode status unavailable.' : safeMode
      ? 'Holding core appliance updates to verified releases with automatic rollback.'
      : 'Taking newest module releases right away with no automatic rollback.';
    syncSafeModeControl();
  }
  function refreshSafeMode(fresh = false) {
    if (safeModeRead && (!fresh || safeModeSave)) return safeModeRead;
    const attempt = adminAttempt;
    const current = () => updatesActive() && attempt === adminAttempt;
    // Any observation requested during a save must start after its POST.
    const read = (safeModeSave ?? Promise.resolve())
      .then(() => safeModeRead === read && current() ? readUpdateSafeModules() : null)
      .then(observed => {
        if (safeModeRead !== read) return null;
        safeModeRead = null;
        if (!current()) { syncSafeModeControl(); return null; }
        renderSafeMode(observed);
        return observed;
      });
    safeModeRead = read;
    syncSafeModeControl();
    return read;
  }
  const updateHistoryReady = history => updateReplyMatches(history, updateHistoryDoor) && updateReplyOK(history) &&
    Array.isArray(history.runs) && history.runs.every(run => typeof run?.run_id === 'string' &&
      (run.finished_at == null || typeof run.finished_at === 'string') &&
      (run.outcome == null || run.outcome === 'ok' || run.outcome === 'failed') &&
      Array.isArray(run.failures) && run.failures.every(failure => typeof failure?.module === 'string' && typeof failure.signal === 'string'));
  const recentUpdateRuns = history => history.runs.map(run => ({ ...run, time: updateRunTime(run.finished_at) }))
    .sort((a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity)).slice(0, 10);
  function renderUpdateStatus(history, service, stored) {
    const historyReady = updateHistoryReady(history);
    const runs = historyReady ? recentUpdateRuns(history) : [];
    const latest = runs[0];
    const outcome = runs.every(run => run.time !== null) ? latest?.outcome : null;
    const software = softwareUpdate(stored);
    const waiting = software.ready ? software.count : 0;
    const failed = latest?.outcome === 'failed';
    const headlineLine = updateCard.querySelector('[data-update-headline]');
    const state = !software.ready ? 'unavailable' : failed ? 'failed' : waiting > 0 ? 'waiting' : 'current';
    headlineLine.textContent = state === 'unavailable' ? 'Update status unavailable' :
      state === 'failed' ? 'Last update failed' : state === 'waiting'
        ? `${waiting} ${waiting === 1 ? 'update' : 'updates'} waiting`
        : historyReady && !latest ? 'No updates checked yet' : 'Up to date';
    headlineLine.dataset.state = state;
    updateCanRun = software.ready && (failed || waiting > 0);
    renderUpdateBadge(stored);
    const lastUpdate = latest?.time != null
      ? `Last update: ${updateLocalTime(latest.time)}`
      : historyReady && !latest ? '' : 'Update time unavailable';
    const files = lastReviews?.files ?? 0, trust = lastReviews?.trust ?? 0;
    updateCard.querySelector('[data-update-last]').textContent = [lastUpdate,
      files ? `${files} ${files === 1 ? 'file' : 'files'} to review` : '',
      trust ? `${trust} household trust ${trust === 1 ? 'renewal' : 'renewals'}` : '',
    ].filter(Boolean).join(' · ');
    const strip = updateCard.querySelector('[data-update-history]');
    strip.textContent = historyReady ? '' : 'History unavailable';
    for (const run of runs) {
      const tone = run.outcome ?? 'unknown';
      const template = updateCard.querySelector(`template[data-update-outcome-pill="${tone}"]`);
      const mark = template.content.firstElementChild.cloneNode(true);
      const label = mark.textContent.trim();
      mark.title = `${updateLocalTime(run.time)} · ${label}`;
      mark.dataset.updateRunId = run.run_id;
      mark.setAttribute('aria-haspopup', 'dialog');
      mark.setAttribute('aria-controls', historyModal.id);
      mark.setAttribute('aria-label', mark.title);
      mark.addEventListener('click', () => openUpdateHistory(mark, run.run_id));
      strip.append(mark);
    }
    const signals = updateCard.querySelector('[data-update-failures]');
    signals.replaceChildren();
    if (outcome === 'failed') {
      const clip = (value, limit, fallback) => {
        const label = value.trim() || fallback;
        return label.length > limit ? `${label.slice(0, limit - 3).trimEnd()}…` : label;
      };
      if (!latest.failures.length) signals.textContent = 'No failure signal was returned.';
      latest.failures.slice(0, 3).forEach(failure => {
        const line = renderUpdateFailure(latest.finished_at, failure);
        line.querySelector('[data-update-failure-module]').textContent = clip(failure.module, 64, 'Unknown module');
        line.querySelector('[data-update-failure-summary]').textContent = failure.summary
          ? clip(failure.summary, 240, 'No signal returned') : clip(failure.signal, 180, 'No signal returned');
        signals.append(line);
      });
    }
    updateNowLabel = waiting > 0 ? `Update Now (${waiting})` : 'Update Now';
    if (!updateWatch) updateNow.textContent = updateNowLabel;
    const hasWaiting = waiting > 0;
    updateNow.classList.toggle('ui-button--primary', hasWaiting);
    updateNow.classList.toggle('ui-button--secondary', !hasWaiting);
    updateCheck.classList.toggle('ui-button--primary', !hasWaiting);
    updateCheck.classList.toggle('ui-button--secondary', hasWaiting);
    timerEnabled = updateReplyOK(service) ? [service.enabledBool, service.enabled].find(value => typeof value === 'boolean') ?? null : null;
    updateTimer.checked = timerEnabled === true;
    updateCard.querySelector('[data-update-timer-row]').hidden = timerEnabled === null;
    updateCard.querySelector('[data-update-timer-unavailable]').hidden = timerEnabled !== null;
    syncUpdateScheduleVisibility();
    disableUpdateControls(statusActionBusy, timerEnabled === null || statusActionBusy);
  }
  let historyTurn = Promise.resolve();
  function readUpdateHistory(current = () => true) {
    const turn = historyTurn.then(async () => {
      if (!current()) return null;
      const response = await fetch(updateHistoryPath, {cache:'no-store', signal:AbortSignal.timeout(5000)});
      try { return response.ok ? await response.json() : null; }
      catch (_) { return null; }
    });
    historyTurn = turn.then(() => undefined, () => undefined);
    return turn;
  }
  function syncUpdateScheduleVisibility() {
    updateCard.querySelector('[data-update-schedule-row]').hidden = timerEnabled !== true || scheduleCalendar === null;
    updateCard.querySelector('[data-update-schedule-unavailable]').hidden = timerEnabled !== true || scheduleCalendar !== null;
  }
  function renderUpdateSchedule(calendar) {
    if (calendar === null && statusSlot.dataset.scaffoldState === 'ready' && scheduleCalendar !== null) return;
    scheduleCalendar = calendar;
    scheduleDialog.dataset.value = calendar ?? '';
    updateCard.querySelector('[data-update-schedule-label]').textContent = calendar === null ? '' :
      `Runs: ${window.CrownScheduleModal ? window.CrownScheduleModal.format(calendar) : calendar}`;
    syncUpdateScheduleVisibility();
  }
  async function requestUpdateSchedule(payload) {
    try {
      const requestBody = JSON.stringify(payload);
      const response = await window.noesisFetchAttended(updateSchedulePath, () => ({
        method: 'POST', cache: 'no-store', ...(Object.keys(payload).length ? {} : { signal: AbortSignal.timeout(5000) }),
        headers: actionHeaders(), body: requestBody,
      }));
      const receipt = response.ok ? await response.json() : null;
      if (updateReplyOK(receipt) && typeof receipt.calendar === 'string') return receipt.calendar;
    } catch (_) { /* Only the schedule is unavailable. */ }
    return null;
  }
  async function loadUpdateSchedule() {
    const generation = ++scheduleGeneration;
    const current = () => updatesActive() && generation === scheduleGeneration;
    // Read after any save already in flight, never over its confirmed result.
    if (scheduleSave) await scheduleSave;
    if (!current()) return;
    const observed = await requestUpdateSchedule({});
    if (current()) renderUpdateSchedule(observed);
  }
  function loadUpdateStatus() {
    disableUpdateControls(true);
    const waiting = loadUpdates();
    const generation = updatesGeneration;
    const current = () => updatesActive() && generation === updatesGeneration;
    const scheduleTurn = ++scheduleGeneration, scheduleSaving = scheduleSave;
    const safeBefore = safeMode, safeSaving = safeModeSave;
    const postureRead = readUpdateJSON('/update/posture').then(posture =>
      posture?.ok === true && posture.as_of != null ? posture : null);
    const service = postureRead.then(posture => posture?.service?.ok === true
      ? posture.service : current() ? readUpdateJSON('/update/service') : null);
    const cardReads = Promise.all([
      readUpdateJSON(updateStatusPath), readUpdateHistory(current).catch(() => null), service, waiting,
    ]);
    const safe = postureRead.then(posture => {
      if (!current() || updateModalActive(modulesModal)) return;
      if (posture?.module_mode?.ok === true && Array.isArray(posture.module_mode.safe_modules) &&
          posture.module_mode.safe_modules.every(id => typeof id === 'string' && id)) {
        // Do not replace a fresh modal read or an in-flight mutation with an older cache.
        if (!safeSaving && !safeModeRead && !safeModeSave && safeMode === safeBefore) renderSafeMode(posture.module_mode.safe_modules);
      } else return refreshSafeMode();
    });
    const schedule = postureRead.then(posture => {
      if (!current() || scheduleTurn !== scheduleGeneration) return;
      if (posture?.schedule?.ok === true) {
        // A save owns its readback; do not paint an older cached schedule over it.
        if (!scheduleSaving && !scheduleSave) renderUpdateSchedule(typeof posture.schedule.calendar === 'string' ? posture.schedule.calendar : null);
      } else return loadUpdateSchedule();
    });
    const status = Promise.allSettled([cardReads, safe, schedule]).then(([card]) => {
      if (!current()) return;
      const [observedStatus, history, service, stored] = card.status === 'fulfilled' ? card.value : [null, null, null, null];
      const goodStatus = updateReplyMatches(observedStatus, updateStatusDoor) && updateReplyOK(observedStatus) &&
        ['profilePresent', 'statePresent', 'routePresent'].every(key => observedStatus[key] === true);
      if (updateHistoryReady(history)) lastHistory = history;
      lastService = updateReplyOK(service) && [service.enabledBool, service.enabled].some(value => typeof value === 'boolean') ? service : null;
      renderUpdateStatus(lastHistory, lastService, stored);
      settleUpdateSlot(statusSlot, goodStatus || softwareUpdate(stored).ready || statusSlot.dataset.scaffoldState === 'ready' ? 'ready' : 'fault');
      return timerEnabled;
    });
    return { status };
  }
  const modulesCore = breakerFrame.querySelector('.ui-update-modules__grid');
  const modulesOtherSection = modulesModal.querySelector('.ui-update-modules__other');
  const modulesOther = modulesOtherSection.querySelector('.ui-update-modules__grid');
  modulesCore.hidden = true;
  modulesOtherSection.hidden = true;
  const modulesState = modulesModal.querySelector('[data-update-modules-state]');
  const modulesFeedback = modulesModal.querySelector('[data-update-modules-feedback]');
  const modulesButton = updateCard.querySelector('[data-update-modules-open] button');
  const historyModal = document.querySelector('[data-update-history-modal]');
  const historyBody = historyModal.querySelector('[data-update-history-body]');
  const historyButton = updateCard.querySelector('[data-update-history-open] button');
  const historyFilter = historyModal.querySelector('[data-update-history-module]');
  const updateModalTriggers = new Map();
  let modulesTurn = 0, modulesLoading = false, moduleSaving = false, historyView = null;
  const updateModalActive = modal => modal.open && updatesActive();
  function resetModeGuide() {
    modeGuideTurn++;
    modeGuideWrap.hidden = true;
    modeGuideLink.setAttribute('href', '#');
  }
  async function loadModeGuide() {
    resetModeGuide();
    const turn = modeGuideTurn;
    try {
      const response = await fetch('/api/update/mode-guide', { cache: 'no-store', redirect: 'error' });
      if (!response.ok) return;
      const data = await response.json();
      if (turn !== modeGuideTurn || !modeDeltaDialog.open || !updatesActive()) return;
      if (typeof data?.url !== 'string' || !/^(?:\/|https?:\/\/)/.test(data.url)) return;
      modeGuideLink.setAttribute('href', data.url);
      modeGuideWrap.hidden = false;
    } catch (_) {
      // Leave the guide hidden when its address is unavailable.
    }
  }
  function closeUpdateModal(modal, restoreFocus = true) {
    if (modal === modulesModal) closeUpdateModal(modeDeltaDialog, false);
    if (modal === modeDeltaDialog) resetModeGuide();
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
    const trigger = updateModalTriggers.get(modal);
    if (!updateModalTriggers.delete(modal)) return;
    if (modal === modulesModal) {
      modulesTurn++;
      modulesLoading = false;
      syncSafeModeControl();
      placeModuleBubbles([], []);
      modulesState.textContent = '';
      modulesFeedback.textContent = '';
    } else if (modal === historyModal) {
      historyView = null;
      historyBody.replaceChildren();
      historyFilter.length = 1;
      historyFilter.disabled = true;
    }
    if (restoreFocus && !inactivityHeadless && updatesActive()) {
      // Overview may have refreshed and replaced the exact outcome button.
      const replacement = modal === historyModal && !trigger.isConnected
        ? [...updateCard.querySelectorAll('[data-update-run-id]')].find(button => button.dataset.updateRunId === trigger.dataset.updateRunId) ?? historyButton
        : trigger;
      if (replacement.getClientRects().length) replacement.focus();
    }
  }
  function openUpdateModal(modal, trigger) {
    if (inactivityHeadless || !updatesActive() || modal.open) return false;
    if (modal === modeDeltaDialog) {
      if (!modulesModal.open) return false;
    } else {
      closeUpdateModal(modal === modulesModal ? historyModal : modulesModal, false);
    }
    // Reconcile any native close whose close event has not run yet.
    if (updateModalTriggers.has(modal)) closeUpdateModal(modal, false);
    modal.showModal();
    updateModalTriggers.set(modal, trigger);
    return true;
  }
  for (const modal of [modulesModal, modeDeltaDialog, historyModal]) {
    modal.addEventListener('click', event => {
      if (event.target.closest('[data-modal-dismiss]')) closeUpdateModal(modal);
    });
    modal.addEventListener('close', () => {
      if (!modal.open) closeUpdateModal(modal);
    });
  }
  const modulesInfo = breakerFrame.querySelector('[data-update-mode-delta-open]');
  modulesInfo.setAttribute('aria-label', 'Compare Safe mode and Developer mode');
  for (const [opener, modal] of [[modulesButton, modulesModal], [modulesInfo, modeDeltaDialog], [historyButton, historyModal]]) {
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-controls', modal.id);
  }
  modulesInfo.addEventListener('click', () => {
    if (openUpdateModal(modeDeltaDialog, modulesInfo)) loadModeGuide();
  });
  function closeUpdateDialogs() {
    closeUpdateModal(modulesModal, false);
    closeUpdateModal(historyModal, false);
  }
  document.addEventListener('noesis:admin-exit', closeUpdateDialogs);
  function bindUpdateCopy(button, value) {
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
        button.textContent = 'Copied';
        window.showNoesisToast('Failure details copied.', 'success');
      } catch (_) {
        button.textContent = 'Copy unavailable';
        window.showNoesisToast('Could not copy the failure details.', 'error');
      }
    });
  }
  function formatUpdateFailureCopyText(finishedAt, failure) {
    return [
      finishedAt ? `Finished at: ${finishedAt}` : null,
      `Module: ${failure.module ?? ''}`,
      failure.summary ? `Summary: ${failure.summary}` : null,
      failure.detail ? `Detail: ${failure.detail}` : null,
      `Signal: ${failure.signal ?? ''}`,
    ].filter(line => line !== null).join('\n');
  }
  async function readUpdateModules() {
    const receipt = await readUpdateJSON('/update/modules');
    return updateReplyOK(receipt) && Array.isArray(receipt.modules) && receipt.modules.every(row =>
      typeof row?.id === 'string' && row.id && typeof row.enabled === 'boolean') ? receipt.modules : null;
  }
  function placeModuleBubbles(core, other) {
    modulesCore.replaceChildren(...core);
    modulesCore.hidden = !core.length;
    modulesOther.replaceChildren(...other);
    modulesOtherSection.hidden = !other.length;
  }
  function disableModuleBubbles() {
    modulesModal.querySelectorAll('[data-update-module-enabled]').forEach(control => disableSwitch(control, true));
  }
  async function loadModuleControls(change = null, fresh = false) {
    const turn = ++modulesTurn;
    if (updateModalActive(modulesModal)) {
      modulesLoading = true;
      if (!modulesCore.childElementCount && !modulesOther.childElementCount) modulesState.textContent = 'Loading update modules…';
    }
    const [modules, safeModules] = await Promise.all([readUpdateModules(), refreshSafeMode(fresh)]);
    if (turn !== modulesTurn || !updateModalActive(modulesModal)) return safeModules;
    if (change) {
      const observed = modules?.find(row => row.id === change.id)?.enabled;
      const confirmed = change.accepted && observed === change.requested;
      modulesFeedback.textContent = confirmed ? '' : 'Module change could not be confirmed.';
      window.showNoesisToast(confirmed ? (change.requested ? 'Module enabled.' : 'Module disabled.') : modulesFeedback.textContent,
        confirmed ? 'success' : 'error');
    }
    modulesState.textContent = modules === null ? 'Update modules unavailable.' : modules.length ? '' : 'No update modules found.';
    const safeOn = Array.isArray(safeModules) && safeModules.includes('harmonia');
    const core = [], other = [];
    const template = modulesModal.querySelector('template[data-update-module-row]');
    for (const module of modules ?? []) {
      const isCore = typeof module.in_syzygy === 'boolean' ? module.in_syzygy : Boolean(safeModules?.includes(module.id));
      const safeLocked = safeOn && isCore && module.enabled === true;
      const row = template.content.firstElementChild.cloneNode(true);
      const fallback = () => module.id.replace(/-/g, ' ').replace(/\b[a-z]/g, letter => letter.toUpperCase());
      const title = (typeof module.title === 'string' && module.title.trim()) || fallback();
      row.querySelector('.ui-update-module-bubble__title').textContent = title;
      row.setAttribute('aria-label', title);
      const repo = row.querySelector('.ui-update-module-bubble__repo');
      if (repo) repo.textContent = (typeof module.repo === 'string' && module.repo.trim()) || module.id;
      const summary = row.querySelector('.ui-update-module-bubble__summary');
      summary.textContent = typeof module.summary === 'string' ? module.summary.trim() : '';
      summary.hidden = !summary.textContent;
      const control = row.querySelector('[data-update-module-enabled]');
      const available = /^[a-z][a-z0-9-]{0,63}$/.test(module.id);
      control.checked = module.enabled;
      control.setAttribute('aria-label', safeLocked ? `${title}: Enabled (locked by Safe mode)` : `${title}: Enabled`);
      disableSwitch(control, !available || moduleSaving || safeLocked);
      control.addEventListener('change', () => {
        const requested = control.checked;
        control.checked = module.enabled;
        if (!safeLocked && available && requested !== module.enabled) saveModuleEnabled(module.id, requested);
      });
      (isCore ? core : other).push(row);
    }
    placeModuleBubbles(core, other);
    modulesLoading = false;
    syncSafeModeControl();
    return safeModules;
  }
  async function saveModuleEnabled(id, requested) {
    if (!updateModalActive(modulesModal) || moduleSaving || safeModeSave) return;
    const attempt = adminAttempt;
    moduleSaving = true;
    syncSafeModeControl();
    modulesFeedback.textContent = 'Saving module settings…';
    window.showNoesisToast('Saving module settings…', 'info');
    disableModuleBubbles();
    const receipt = await postUpdateJSON(`/update/modules/${encodeURIComponent(id)}`, { enabled: requested });
    moduleSaving = false;
    syncSafeModeControl();
    if (updateModalActive(modulesModal)) {
      const current = attempt === adminAttempt;
      if (!current) modulesFeedback.textContent = '';
      await loadModuleControls(current ? { id, requested, accepted: updateReplyOK(receipt) } : null);
    }
  }
  modulesButton.addEventListener('click', event => {
    if (!openUpdateModal(modulesModal, event.currentTarget)) return;
    if (moduleSaving) modulesFeedback.textContent = 'Saving module settings…';
    else loadModuleControls(null, true);
  });
  const historyViewActive = view => historyView === view && updateModalActive(historyModal);
  const cloneHistoryTemplate = seat => historyModal.querySelector(`template[${seat}]`).content.firstElementChild.cloneNode(true);
  function renderUpdateFailure(finishedAt, failure) {
    const line = cloneHistoryTemplate('data-update-failure-item');
    line.querySelector('[data-update-failure-module]').textContent = failure.module ?? '';
    line.querySelector('[data-update-failure-summary]').textContent = failure.summary || failure.signal || '';
    line.querySelector('[data-update-failure-detail]').textContent = failure.detail || '';
    line.querySelector('[data-update-failure-signal]').textContent = failure.signal || '';
    line.querySelector('[data-update-failure-details]').hidden = !(failure.summary || failure.detail);
    bindUpdateCopy(line.querySelector('[data-update-copy]'), formatUpdateFailureCopyText(finishedAt, failure));
    return line;
  }
  function formatDuration(ms) {
    if (ms == null || !Number.isFinite(Number(ms)) || Number(ms) < 0) return 'unknown time';
    const seconds = Math.floor(Number(ms) / 1000);
    if (!seconds) return 'under a second';
    const minutes = Math.floor(seconds / 60), remainder = seconds % 60;
    return minutes ? `${minutes} min${remainder ? ` ${remainder} s` : ''}` : `${seconds} s`;
  }
  function renderHistoryRuns(view) {
    if (!historyViewActive(view) || !view.runs) return;
    const module = historyFilter.value;
    const runs = view.runs.filter(run => !module || run.updated.includes(module) || run.failures.some(failure => failure.module === module));
    if (!runs.length) {
      historyBody.textContent = module ? 'No update runs for this module.' : 'No update runs recorded.';
      return;
    }
    const list = cloneHistoryTemplate('data-update-run-list');
    let target = null;
    for (const run of runs) {
      const tone = run.outcome ?? 'unknown';
      const row = cloneHistoryTemplate('data-update-run-item');
      row.dataset.tone = tone;
      const badges = row.querySelector('[data-update-run-badges]');
      if (run.run_id === view.selectedRun) {
        target = row;
        row.tabIndex = -1;
        row.setAttribute('aria-current', 'true');
      } else badges.replaceChildren();
      badges.prepend(cloneHistoryTemplate(`data-update-history-outcome="${tone}"`));
      row.querySelector('[data-update-run-time]').textContent = updateLocalTime(run.time);
      const duration = formatDuration(run.duration_ms);
      const changed = run.updated.length ? `: ${run.updated.join(', ')}` : '';
      const more = run.updated_more > 0 ? ` (+${run.updated_more} more)` : '';
      row.querySelector('[data-update-run-meta]').textContent = run.outcome === 'ok' && run.failures.length === 0 && run.updated_count === 0 && !run.updated.length && !run.updated_more
        ? `Took ${duration} · everything was up to date`
        : `Took ${duration} · ${text(run.module_count)} parts checked · ${text(run.updated_count)} updated${changed}${more}`;
      const failures = row.querySelector('[data-update-run-failures]');
      if (!run.failures.length) {
        if (run.outcome === 'failed') failures.textContent = 'No failure signal was returned.';
        else failures.remove();
      }
      for (const failure of run.failures) {
        failures.append(renderUpdateFailure(run.finished_at, failure));
      }
      list.append(row);
    }
    historyBody.replaceChildren(list);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }
  function populateHistoryFilter(view) {
    if (!historyViewActive(view)) return;
    const ids = new Set(view.modules ?? []);
    for (const run of view.runs ?? []) {
      run.updated.forEach(id => ids.add(id));
      run.failures.forEach(failure => { if (failure.module) ids.add(failure.module); });
    }
    const selected = historyFilter.value;
    historyFilter.length = 1;
    for (const id of [...ids].sort()) historyFilter.append(new Option(id, id));
    historyFilter.value = selected;
    historyFilter.disabled = ids.size === 0;
  }
  async function loadHistory(view) {
    const current = () => historyViewActive(view);
    readUpdateModules().then(modules => {
      if (!current()) return;
      view.modules = (modules ?? []).map(row => row.id);
      populateHistoryFilter(view);
    });
    const history = await readUpdateHistory(current).catch(() => null);
    if (!current()) return;
    if (!updateHistoryReady(history)) { historyBody.textContent = 'Update history unavailable.'; return; }
    view.runs = history.runs.map(run => ({
      ...run,
      updated: Array.isArray(run.updated) ? run.updated.filter(id => typeof id === 'string' && id) : [],
      updated_more: Number.isSafeInteger(run.updated_more) && run.updated_more > 0 ? run.updated_more : 0,
      time: updateRunTime(run.finished_at),
    })).sort((a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity));
    populateHistoryFilter(view);
    renderHistoryRuns(view);
  }
  function openUpdateHistory(trigger, runId = null) {
    if (!openUpdateModal(historyModal, trigger)) return;
    const view = historyView = { selectedRun: runId, runs: null };
    historyFilter.length = 1;
    historyFilter.value = '';
    historyFilter.disabled = true;
    historyBody.textContent = 'Loading update history…';
    loadHistory(view);
  }
  historyButton.addEventListener('click', () => openUpdateHistory(historyButton));
  historyFilter.addEventListener('change', () => { if (historyView) renderHistoryRuns(historyView); });
  const watchCurrent = watch => updateWatch === watch && admin() && watch.attempt === adminAttempt;
  function watchMessage(watch, message, clock = false) {
    if (!watchCurrent(watch)) return;
    updateFeedback.textContent = message;
    watch.clock = null;
    if (clock) {
      const span = document.createElement('span');
      span.setAttribute('aria-hidden', 'true');
      updateFeedback.append(span);
      watch.clock = span;
      updateClock(watch);
    }
  }
  function watchToast(watch, message, kind) {
    if (watchCurrent(watch)) window.showNoesisToast(message, kind);
  }
  function updateClock(watch) {
    if (!watchCurrent(watch) || !watch.clock) return;
    const seconds = Math.floor((performance.now() - watch.started) / 1000);
    watch.clock.textContent = ` (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})`;
  }
  async function readHealth(signal = AbortSignal.timeout(1000)) {
    try {
      const response = await fetch('/health', {cache:'no-store', redirect:'error', signal});
      if (response.status !== 200) return null;
      const health = await response.json();
      return typeof health?.source_sha === 'string' && health.source_sha ? health.source_sha : null;
    } catch (_) { return null; }
  }
  async function reconnectUpdate(watch) {
    watchMessage(watch, 'This page is restarting and will come back by itself.');
    const sha = await reconnect({current: () => watchCurrent(watch), probe: readHealth});
    if (!watchCurrent(watch)) return false;
    if (sha === null) {
      watchMessage(watch, 'This page did not come back. Please try again later.');
      watchToast(watch, 'This page did not come back. Please try again later.', 'error');
      return false;
    }
    if (watch.sourceSha !== null && sha !== watch.sourceSha) {
      location.reload();
      return false;
    }
    if (watch.sourceSha === null) watch.sourceSha = sha;
    watchMessage(watch, watch.runningMessage, true);
    return true;
  }
  async function watchUpdate(watch) {
    const deadline = watch.started + 30 * 60 * 1000;
    while (watchCurrent(watch) && performance.now() < deadline) {
      await sleep(3000);
      if (!watchCurrent(watch) || performance.now() >= deadline) break;
      let history;
      try {
        history = await readUpdateHistory(() => watchCurrent(watch));
      } catch (error) {
        if (error?.name === 'TimeoutError') continue;
        if (!watchCurrent(watch) || !await reconnectUpdate(watch)) return;
        continue;
      }
      if (!watchCurrent(watch)) return;
      if (watch.sourceSha === null && !watch.identityRetried) {
        watch.identityRetried = true;
        watch.sourceSha = await readHealth();
        if (!watchCurrent(watch)) return;
      }
      if (!updateHistoryReady(history)) continue;
      const run = history.runs.find(row => !watch.ids.has(row.run_id) && (row.outcome === 'ok' || row.outcome === 'failed'));
      if (!run) continue;
      const count = typeof run.updated_count === 'number' && Number.isFinite(run.updated_count) ? ` ${run.updated_count} updated.` : '';
      const first = run.failures[0];
      watchMessage(watch, run.outcome === 'ok' ? `The update finished.${count}` :
        first ? `Update failed: ${first.module}: ${first.summary || first.signal}` : 'The update failed.');
      watchToast(watch, run.outcome === 'ok' ? `The update finished.${count}` : 'The update failed. See Update History for details.',
        run.outcome === 'ok' ? 'success' : 'error');
      await loadUpdateStatus().status;
      return;
    }
    if (watchCurrent(watch)) watchMessage(watch, 'No result has come yet. The history marks will show it.');
    watchToast(watch, 'The update result could not be confirmed. Check Update History.', 'error');
  }
  async function updateNowAction() {
    if (!admin() || statusActionBusy || updateWatch || updateNow.disabled) return;
    const watch = {attempt:adminAttempt, started:performance.now(), ids:null, sourceSha:null, clock:null, ownsRequest:false};
    updateWatch = watch;
    disableUpdateControls(true, updateTimer.disabled);
    updateNow.setAttribute('aria-busy', 'true');
    const spinner = document.createElement('span');
    spinner.className = 'loading-spinner small';
    spinner.setAttribute('role', 'progressbar');
    spinner.setAttribute('aria-label', 'An update is running');
    updateNow.replaceChildren(spinner);
    watchMessage(watch, 'Requesting an update…');
    watchToast(watch, 'Requesting an update…', 'info');
    watch.ticking = setInterval(() => updateClock(watch), 1000);
    try {
      const health = readHealth();
      try {
        const history = await readUpdateHistory(() => watchCurrent(watch));
        if (updateHistoryReady(history)) watch.ids = new Set(history.runs.map(run => run.run_id));
      } catch (_) { /* Cannot identify a new run without a baseline. */ }
      watch.sourceSha = await health;
      if (!watchCurrent(watch)) return;
      if (!watch.ids) {
        watchMessage(watch, 'Update request could not be confirmed.');
        watchToast(watch, 'Update request could not be confirmed.', 'error');
        return;
      }
      while (watchCurrent(watch) && statusActionBusy) await sleep(100);
      if (!watchCurrent(watch)) return;
      statusActionBusy = true;
      watch.ownsRequest = true;
      disableUpdateControls(true);
      let receipt = null, accepted = false, response;
      try {
        response = await window.noesisFetchAttended('/update/now', () => ({method:'POST', headers:actionHeaders()}));
      } catch (_) {
        watchMessage(watch, 'This page did not answer. The update may not have started.');
        watchToast(watch, 'This page did not answer. The update may not have started.', 'error');
        return;
      }
      try {
        receipt = await response.json();
        accepted = response.ok && updateReplyOK(receipt);
      } catch (_) { /* An unreadable reply is not confirmation. */ }
      if (!watchCurrent(watch)) return;
      if (!(receipt?.state === 'busy' || (accepted && (receipt?.state === 'started' || receipt?.state === 'unknown')))) {
        watchMessage(watch, 'Update request could not be confirmed.');
        watchToast(watch, 'Update request could not be confirmed.', 'error');
        return;
      }
      statusActionBusy = false;
      watch.ownsRequest = false;
      disableUpdateControls(true, timerEnabled === null);
      watch.runningMessage = receipt.state === 'busy'
        ? 'An update was already running. Keep this page open and leave the HomeSI powered on.'
        : 'An update is running. Keep this page open and leave the HomeSI powered on.';
      watchMessage(watch, watch.runningMessage, true);
      watchToast(watch, receipt.state === 'busy' ? 'An update is already running.' : 'The update is running.', 'info');
      await watchUpdate(watch);
    } finally {
      clearInterval(watch.ticking);
      if (updateWatch === watch) {
        updateWatch = null;
        if (watch.ownsRequest) statusActionBusy = false;
        updateNow.removeAttribute('aria-busy');
        updateNow.textContent = updateNowLabel;
        if (admin() && watch.attempt === adminAttempt) await loadUpdateStatus().status;
      }
    }
  }
  async function updateStatusAction(requested) {
    if (!admin() || statusActionBusy || updateTimer.disabled) return;
    const attempt = adminAttempt;
    const message = 'Automatic updates change could not be confirmed.';
    let accepted = false;
    statusActionBusy = true; disableUpdateControls(true);
    if (!updateWatch) updateFeedback.textContent = 'Saving automatic updates…';
    window.showNoesisToast('Saving automatic updates…', 'info');
    try {
      const response = await attendedPost('/update/service/toggle', {state: requested ? 'on' : 'off'});
      const receipt = await response.json();
      accepted = response.ok && updateReplyOK(receipt);
    } catch (_) { /* Read back without reissuing an uncertain action. */ }
    statusActionBusy = false;
    if (!admin()) return;
    const enabled = await loadUpdateStatus().status;
    if (attempt !== adminAttempt || !admin() || statusActionBusy) return;
    const confirmed = accepted && (enabled === requested || enabled === undefined);
    if (!updateWatch) updateFeedback.textContent = confirmed ? '' : message;
    window.showNoesisToast(confirmed ? (requested ? 'Automatic updates turned on.' : 'Automatic updates turned off.') : message, confirmed ? 'success' : 'error');
  }
  updateNow.addEventListener('click', updateNowAction);
  updateCheck.addEventListener('click', async () => {
    if (!admin() || !updatesActive() || updateCheck.disabled) return;
    const attempt = adminAttempt;
    statusActionBusy = true;
    disableUpdateControls(true);
    updateCheck.classList.add('ui-button--loading');
    updateCheck.setAttribute('aria-busy', 'true');
    updateFeedback.textContent = 'Checking for updates…';
    const receipt = await postUpdateJSON('/update/check');
    statusActionBusy = false;
    updateCheck.removeAttribute('aria-busy');
    updateCheck.classList.remove('ui-button--loading');
    if (!admin()) return;
    if (attempt === adminAttempt) {
      updateFeedback.textContent = updateReplyOK(receipt) ? 'Update check complete.' : 'Update check could not be confirmed.';
      window.showNoesisToast(updateFeedback.textContent, updateReplyOK(receipt) ? 'success' : 'error');
    }
    loadUpdateStatus();
  });
  updateTimer.addEventListener('change', () => {
    const requested = updateTimer.checked;
    updateTimer.checked = timerEnabled === true;
    if (timerEnabled !== null && requested !== timerEnabled) updateStatusAction(requested);
  });
  async function updateSafeModeAction(control, feedback) {
    const fromBreaker = control === modulesBreaker;
    const requested = control.checked;
    control.checked = safeMode === true;
    if (control.disabled || safeMode === null || requested === safeMode || !updatesActive() ||
        (fromBreaker && !updateModalActive(modulesModal))) return;
    const attempt = adminAttempt;
    feedback.textContent = 'Saving Safe mode…';
    window.showNoesisToast('Saving Safe Mode…', 'info');
    safeModeSave = postUpdateJSON(updateModuleModePath, { module: 'harmonia', mode: requested ? 'safe' : 'developer' });
    disableUpdateControls(true);
    disableModuleBubbles();
    const receipt = await safeModeSave;
    let observed = null;
    if (updatesActive()) {
      observed = fromBreaker || updateModalActive(modulesModal) ? await loadModuleControls() : await refreshSafeMode();
    }
    safeModeSave = null;
    disableUpdateControls(statusActionBusy, timerEnabled === null || statusActionBusy);
    if (attempt !== adminAttempt || !admin() || (fromBreaker && !updateModalActive(modulesModal))) return;
    const confirmed = updateReplyOK(receipt) && observed?.includes('harmonia') === requested;
    feedback.textContent = confirmed ? '' : 'Safe mode change could not be confirmed.';
    window.showNoesisToast(confirmed ? (requested ? 'Safe Mode turned on.' : 'Safe Mode turned off.') : feedback.textContent, confirmed ? 'success' : 'error');
  }
  modulesBreaker.addEventListener('change', () => updateSafeModeAction(modulesBreaker, modulesFeedback));
  scheduleDialog.addEventListener('schedule:change', async event => {
    // The kit previews the selection in data-value before dispatching the event.
    // Keep the last confirmed value until the save door returns its receipt.
    scheduleDialog.dataset.value = scheduleCalendar ?? '';
    const calendar = event.detail?.calendar;
    if (!updatesActive() || scheduleCalendar === null || scheduleSave || typeof calendar !== 'string' || !calendar) return;
    const attempt = adminAttempt;
    scheduleGeneration++;
    scheduleButton.disabled = true;
    scheduleFeedback.textContent = '';
    scheduleSave = requestUpdateSchedule({ calendar });
    const observed = await scheduleSave;
    scheduleSave = null;
    scheduleButton.disabled = false;
    if (!admin() || attempt !== adminAttempt) return;
    if (observed === null) {
      scheduleFeedback.textContent = 'Update schedule change could not be confirmed.';
      window.showNoesisToast(scheduleFeedback.textContent, 'error');
    } else {
      renderUpdateSchedule(observed);
      scheduleFeedback.textContent = 'Schedule saved.';
      window.showNoesisToast('Schedule saved.', 'success');
    }
  });
  document.addEventListener('noesis:subtab', event => {
    if (admin() && event.detail.scope === 'admin' && event.detail.id === 'updates') loadUpdateStatus();
  });
  let updateBusy = false;
  const updateDiffDisclosure = 'details.ui-update-card__diff-disclosure';
  const visibleWaitingFiles = () => [...updatesList.querySelectorAll(
    '.ui-update-cards__list:not(.ui-update-cards__list--silenced) > .ui-update-cards__item[data-pending-config-file]:not([hidden]) [data-update-id]',
  )];

  function anchorUpdateYes(button, top) {
    const offset = () => button.getBoundingClientRect().top - top;
    const scroll = () => window.scrollBy({ top: offset(), behavior: 'instant' });
    scroll();
    const remainder = offset();
    if (Math.abs(remainder) < 1) return;

    // A shorter list can hit a page edge before the next Yes reaches the pointer.
    // Give just this rendered frame the missing room; the next feed replaces it.
    const frame = button.closest('.ui-update-cards');
    const edge = remainder < 0 ? 'paddingBlockStart' : 'paddingBlockEnd';
    frame.style[edge] = `${parseFloat(getComputedStyle(frame)[edge]) + Math.abs(remainder)}px`;
    scroll();
  }

  function updateFailureReason(status, receipt) {
    const signal = [receipt?.firstMissingSignal, receipt?.first_missing_signal, receipt?.signal, receipt?.error]
      .find(value => typeof value === 'string' && value.trim() && value.trim().toLowerCase() !== 'none');
    const words = (signal || '').toLowerCase().replaceAll('_', '-');
    const timedOut = 'Timed out waiting for this update to finish. Please try again.';
    const busy = 'Another update is already running. Wait a moment and try again.';
    const missing = 'This pending file is no longer waiting.';
    if (/\b(?:timeout|timed[- ]out|updates-unavailable)\b/.test(words)) return timedOut;
    if (/\b(?:preimage|stale|changed)\b/.test(words)) return 'This file changed since the last check. Refresh and review the diff again.';
    if (/\b(?:lock|locked|busy)\b/.test(words)) return busy;
    if (/\bnot[- ]found\b/.test(words)) return missing;
    if (status === 504) return timedOut;
    if (status === 409) return busy;
    if (status === 404) return missing;
    return 'This update could not be changed. Please try again.';
  }
  async function updateAction(button) {
    if (!admin() || updateBusy) return;
    const row = button.closest('[data-update-id]'), action = button.dataset.updateAction;
    if (!row || !['run', 'silence', 'unsilence'].includes(action)) return;
    const acceptedId = row.dataset.updateId;
    const advanceIndex = action === 'run' && row.querySelector(updateDiffDisclosure)?.open
      ? visibleWaitingFiles().indexOf(row) : -1;
    const anchorTop = advanceIndex >= 0 ? button.getBoundingClientRect().top : null;
    const targetPath = row.querySelector('.ui-update-card__path')?.textContent?.trim() || '';
    const rowButtons = [...row.querySelectorAll('[data-update-action]')];
    const status = row.querySelector('[data-update-feedback]');
    const label = button.textContent;
    const [spinnerLabel, pendingMessage, confirmation] = {
      run: ['Applying update', 'Applying…', targetPath ? `Applied ${targetPath}.` : 'Update applied.'],
      silence: ['Silencing update', 'Silencing…', targetPath ? `Silenced ${targetPath}.` : 'Update silenced.'],
      unsilence: ['Unsilencing update', 'Unsilencing…', targetPath ? `Unsilenced ${targetPath}.` : 'Update unsilenced.'],
    }[action];
    const attempt = adminAttempt;
    let response, failure;
    updateBusy = true;
    rowButtons.forEach(control => { control.disabled = true; });
    button.setAttribute('aria-busy', 'true');
    const spinner = document.createElement('span');
    spinner.className = 'loading-spinner small';
    spinner.setAttribute('role', 'progressbar');
    spinner.setAttribute('aria-label', spinnerLabel);
    button.replaceChildren(spinner);
    if (status) status.textContent = pendingMessage;
    try {
      response = await window.noesisFetchAttended(`/interactables/${encodeURIComponent(acceptedId)}/${action}`, () => ({
        method:'POST', headers:actionHeaders(), body:'{}',
      }));
      const raw = await response.text();
      let receipt;
      try { receipt = JSON.parse(raw); } catch (_) { /* Some replies carry no JSON. */ }
      if (!response.ok || receipt?.ok === false || receipt?.converged === false) {
        failure = updateFailureReason(response.status, receipt);
      }
    } catch (error) { failure = updateFailureReason(error?.name === 'TimeoutError' ? 504 : response?.status); }
    finally {
      button.removeAttribute('aria-busy');
      button.textContent = label;
      rowButtons.forEach(control => { control.disabled = false; });
      try {
        if (admin() && attempt === adminAttempt) {
          await loadUpdateStatus().status;
          if (!admin() || attempt !== adminAttempt) return;
          if (failure) {
            const replacement = [...updatesList.querySelectorAll('[data-update-id]')].find(item => item.dataset.updateId === acceptedId);
            (replacement?.querySelector('[data-update-feedback]') ?? updateFeedback).textContent = failure;
            window.showNoesisToast(failure, 'error');
          } else {
            if (!updateWatch) updateFeedback.textContent = confirmation;
            window.showNoesisToast(confirmation, 'success');
            if (advanceIndex >= 0 && updatesActive() &&
                !updatesList.querySelector(`[data-update-id="${CSS.escape(acceptedId)}"]`)) {
              const remaining = visibleWaitingFiles();
              const next = remaining[Math.min(advanceIndex, remaining.length - 1)];
              const diff = next?.querySelector(updateDiffDisclosure);
              if (diff) diff.open = true; // The native toggle refreshes the toolbar.
              const yes = next?.querySelector('button[data-update-action="run"]');
              if (yes) anchorUpdateYes(yes, anchorTop);
            }
          }
        }
      } finally { updateBusy = false; }
    }
  }
  function selectTab(id) {
    if (inactivityHeadless) {
      if (id !== 'headless') return;
    } else if (id === 'headless' || (id !== 'portals' && !admin())) return;
    tabs.forEach(tab => {
      const active = !inactivityHeadless && tab.dataset.pane === id;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    panes.forEach(pane => { const active = pane.dataset.panePanel === id; pane.classList.toggle('active', active); });
    if (id === 'admin' && updateCard.closest('[data-tab-panel]').classList.contains('active')) loadUpdateStatus();
    document.dispatchEvent(new CustomEvent('noesis:pane', { detail: { id } }));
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
  async function readInactivityLimit() {
    if (inactivityHeadless || idleSeconds !== null || idleReadInFlight) return;
    idleReadInFlight = true;
    try {
      const response = await fetch('/attendance/limit', { cache: 'no-store' });
      if (!response.ok) return;
      const answer = await response.json();
      if (answer?.ok === true && Number.isSafeInteger(answer.seconds) && answer.seconds > 0) {
        idleSeconds = answer.seconds;
      }
    } catch (_) { /* Retry on the next tick. */ }
    finally { idleReadInFlight = false; }
  }
  function trackEligibleActivity(event) {
    if (inactivityHeadless || event.isTrusted === false) return;
    lastEligibleActivity = Date.now();
  }
  function enterInactivityHeadless() {
    if (inactivityHeadless) return;
    inactivityHeadless = true;
    window.clearInterval(idleInterval); idleInterval = null;
    // A Guest can have an Admin entry or PIN request pending across this tick.
    adminModalOpen(false);
    // Dismiss before admin teardown can hide modals and before blocking input.
    closeAllNoesisModals();
    if (admin()) {
      setAdmin(false);
      window.showNoesisToast('Exited Admin Mode due to inactivity.', 'info');
    }
    close();
    setConnectionStatus('Disconnected');
    document.documentElement.dataset.connectionState = 'headless';
    tabBar.classList.add('hidden');
    document.querySelector('.top-bar').inert = true;
    selectTab('headless');
    document.querySelector('[data-noesis-headless-reload]').focus();
    document.addEventListener('click', blockHeadlessAction, true);
    document.addEventListener('keydown', blockHeadlessAction, true);
  }
  function blockHeadlessAction(event) {
    if (event.target.closest?.('[data-noesis-headless-reload], [data-coronatio-toast]')) return;
    if (event.type === 'click') event.preventDefault();
    event.stopImmediatePropagation();
  }
  function setAdmin(enabled, pinRequired) {
    const entering = enabled && !admin();
    if (!enabled && (attendanceRequest || adminModal.open)) adminModalOpen(false);
    if (!enabled) { attendance = null; attendanceGeneration++; adminAttempt++; }
    app.dataset.adminMode = String(enabled);
    adminButton.dataset.adminState = enabled ? 'logged-in' : 'logged-out'; adminButton.textContent = enabled ? 'Exit Admin Mode' : 'Enter Admin Mode';
    tabBar.classList.toggle('hidden', !enabled);
    if (enabled) {
      if (entering) {
        document.dispatchEvent(new CustomEvent('noesis:admin-enter', {detail: {pinRequired}}));
        window.showNoesisToast('Entered Admin Mode.', 'success');
      }
      loadUpdates();
    } else {
      updatesGeneration++; closePortalDialog();
      if (updateWatch) {
        clearInterval(updateWatch.ticking);
        if (updateWatch.ownsRequest) statusActionBusy = false;
        updateWatch = null;
        updateNow.removeAttribute('aria-busy');
      }
      document.dispatchEvent(new Event('noesis:admin-exit'));
      resetUpdateSlot(statusSlot); resetUpdateSlot(interactablesSlot);
      lastHistory = lastService = lastSoftware = lastReviews = null;
      updateCanRun = false;
      renderUpdateBadge(null); updatesList.replaceChildren(updatesEmpty.content.cloneNode(true));
      safeModeRead = null;
      renderUpdateStatus(null, null, null); renderSafeMode(null); updateFeedback.textContent = '';
      scheduleGeneration++;
      if (scheduleDialog.open) scheduleDialog.close();
      renderUpdateSchedule(null); scheduleFeedback.textContent = '';
      if (!inactivityHeadless) {
        selectScopedTab(document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]')); selectTab('portals');
      }
    }
  }
  function adminModalOpen(open, bumpAttempt = true) {
    if (open) {
      if (!adminModal.open) { adminFeedback.textContent = ''; adminModal.showModal(); }
      return;
    }
    if (bumpAttempt) adminAttempt++;
    adminInput.value = '';
    adminFeedback.textContent = '';
    if (adminModal.open) adminModal.close();
    window.CrownModalDismiss?.reset(adminModal);
    if (attendanceRequest) {
      const request = attendanceRequest; attendanceRequest = null;
      request.resolve(false);
    }
  }
  adminModal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) adminModalOpen(false);
  });
  Object.defineProperty(window, 'noesisRequestAttendance', { value: (invalidate = false) => {
    if (!admin()) return Promise.resolve(false);
    if (attendanceRequest) return attendanceRequest.promise;
    if (adminBusy) return Promise.resolve(false);
    if (invalidate) { attendance = null; attendanceGeneration++; }
    if (attendance) return Promise.resolve(true);
    if (!invalidate) attendanceGeneration++;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    attendanceRequest = {promise, resolve};
    // The native PIN dialog is a new top-layer entry; the caller's dialog stays open below it.
    adminModalOpen(true);
    return promise;
  } });
  const attendanceLapseSignals = new Set([
    'exousia-pin-required', 'caduceus-attendance-not-current', 'noesis-admin-attendance-required',
    'link-up-admin-required', 'update-now-admin-required', 'caduceus-administrative-pin-required',
    'caduceus-administrative-pin-invalid',
  ]);
  Object.defineProperty(window, 'noesisIsAttendanceLapsed', { value: (status, receipt) => {
    if (status !== 401 && status !== 403) return false;
    const signals = typeof receipt === 'string' ? [receipt]
      : [receipt?.signal, receipt?.firstMissingSignal, receipt?.first_missing_signal];
    return signals.some(signal => typeof signal === 'string' && attendanceLapseSignals.has(signal));
  } });
  Object.defineProperty(window, 'noesisFetchAttended', { value: async (url, buildInit) => {
    const firstInit = buildInit();
    const requestGeneration = attendanceGeneration;
    const requestAttendance = new Headers(firstInit?.headers).get('x-caduceus-attendance');
    const firstResponse = await fetch(url, firstInit);
    const isAuthRefusal = firstResponse.status === 401 || firstResponse.status === 403;
    const receipt = isAuthRefusal ? await firstResponse.clone().json().catch(() => null) : null;
    const signalledLapse = window.noesisIsAttendanceLapsed(firstResponse.status, receipt);
    const path = new URL(url, location.href).pathname;
    const hasSignal = value => value !== undefined && value !== null && value !== '';
    const htmlVaultRefusal = path === '/secrets/vault-auto-unlock' &&
      isAuthRefusal &&
      firstResponse.headers.get('content-type')?.toLowerCase().startsWith('text/html') &&
      !hasSignal(receipt?.signal) && !hasSignal(receipt?.firstMissingSignal) && !hasSignal(receipt?.first_missing_signal);
    if (!signalledLapse && !htmlVaultRefusal) return firstResponse;
    // A late refusal from an older attempt must not invalidate attendance another caller just refreshed.
    const stillCurrent = requestGeneration === attendanceGeneration && requestAttendance === attendance;
    if (!stillCurrent) {
      if (attendance) return fetch(url, buildInit());
      if (!attendanceRequest || !await window.noesisRequestAttendance()) return firstResponse;
      return fetch(url, buildInit());
    }
    if (!await window.noesisRequestAttendance(true)) return firstResponse;
    return fetch(url, buildInit());
  } });
  const dismissControl = '[data-modal-dismiss]';
  // These native dialogs opt into the shared Escape path via their owner-wired corner control.
  const nativeOwnerClose = ':scope > [data-modal-dismiss][data-noesis-dialog-close]';
  function topOverlay() {
    // Hit-test the top layer (including its backdrop), not the dialogs' DOM order.
    const top = document.elementFromPoint(0, 0)?.closest('dialog:modal') ??
      document.activeElement?.closest('dialog:modal');
    if (top) return top;
    const dialogs = document.querySelectorAll('dialog:modal');
    return dialogs.length === 1 ? dialogs[0] : null;
  }
  function onBackdrop(overlay, event) {
    if (!overlay || event.target !== overlay) return false;
    // The native backdrop and the dialog's own padding have the same target.
    const { left, right, top, bottom } = overlay.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }
  let backdropPress = null;
  function closeAllNoesisModals() {
    closeUpdateDialogs();
    for (const dialog of [topOverlay(), ...document.querySelectorAll('dialog[open]')]) {
      if (!dialog?.open) continue;
      dialog.querySelector(dismissControl)?.click();
      if (dialog.open) dialog.close();
    }
    backdropPress = null;
  }
  document.addEventListener('pointerdown', event => {
    const overlay = topOverlay();
    backdropPress = event.isPrimary && event.button === 0 && onBackdrop(overlay, event) ? { overlay, pointerId: event.pointerId } : null;
  });
  document.addEventListener('pointerup', event => {
    const press = backdropPress; backdropPress = null;
    if (press && event.isPrimary && event.button === 0 && event.pointerId === press.pointerId &&
        onBackdrop(press.overlay, event) && topOverlay() === press.overlay && !window.CrownModalDismiss?.hasTypedText(press.overlay)) {
      press.overlay.querySelector(dismissControl)?.click();
    }
  });
  document.addEventListener('pointercancel', () => { backdropPress = null; });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const overlay = topOverlay();
    const dismiss = overlay?.querySelector(nativeOwnerClose);
    if (dismiss) { event.preventDefault(); if (!event.repeat) dismiss.click(); }
  });
  document.addEventListener('cancel', event => {
    if (event.target instanceof HTMLDialogElement && event.target.querySelector(nativeOwnerClose)) event.preventDefault();
  }, true);
  const confirmDialog = document.querySelector('[data-confirm-dialog]');
  const confirmMessage = confirmDialog.querySelector('[data-confirm-message]');
  const confirmButton = confirmDialog.querySelector('[data-confirm-accept]');
  confirmDialog.setAttribute('aria-describedby', confirmMessage.id);
  let resolveConfirmation = null;
  function finishConfirmation(accepted) {
    const resolve = resolveConfirmation;
    if (!resolve) return;
    if (confirmDialog.open) confirmDialog.close();
    window.CrownModalDismiss?.reset(confirmDialog);
    confirmMessage.textContent = '';
    resolveConfirmation = null;
    resolve(accepted);
  }
  window.noesisConfirm = (message, confirmLabel = 'Confirm') => {
    if (!admin() || inactivityHeadless || resolveConfirmation || confirmDialog.open) return Promise.resolve(false);
    confirmMessage.textContent = message;
    confirmButton.textContent = confirmLabel;
    return new Promise(resolve => {
      resolveConfirmation = resolve;
      try { confirmDialog.showModal(); }
      catch (_) { finishConfirmation(false); }
    });
  };
  confirmDialog.addEventListener('click', event => {
    if (!confirmDialog.open) return;
    if (event.target.closest('[data-confirm-accept]')) finishConfirmation(admin() && !inactivityHeadless);
    else if (event.target.closest(dismissControl)) finishConfirmation(false);
  });
  confirmDialog.addEventListener('cancel', event => { event.preventDefault(); finishConfirmation(false); });
  confirmDialog.addEventListener('close', () => { if (!confirmDialog.open) finishConfirmation(false); });
  document.addEventListener('noesis:admin-exit', () => finishConfirmation(false));
  window.addEventListener('pagehide', () => { finishConfirmation(false); adminModalOpen(false); setAdmin(false); });
  async function enterAdmin() {
    if (adminBusy) return;
    adminBusy = true;
    const attempt = ++adminAttempt;
    try {
      const response = await fetch('/admin/entry', { cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      const entry = await response.json();
      if (attempt !== adminAttempt) return;
      if (entry.pin_required === false) setAdmin(true, false);
      else adminModalOpen(true);
    } catch (_) {
      if (attempt === adminAttempt) {
        adminModalOpen(true);
        window.showNoesisToast('Could not check whether a PIN is required.', 'error');
      }
    }
    finally { adminBusy = false; }
  }
  adminForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (inactivityHeadless || adminBusy || !adminModal.open) return;
    adminBusy = true;
    const pendingAttendance = attendanceRequest;
    const attempt = pendingAttendance ? adminAttempt : ++adminAttempt;
    const body = { pin: adminInput.value };
    adminInput.value = '';
    try {
      const sending = fetch('/api/v1/attendance/open', { method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', 'x-caduceus-document': documentId }, body: JSON.stringify(body) });
      body.pin = '';
      const response = await sending, receipt = await response.json();
      if (attempt !== adminAttempt) return;
      if (!response.ok) throw new Error(response.status === 401 ? 'refused' : 'unavailable');
      if (typeof receipt.attendance !== 'string' || !receipt.attendance) throw new Error('unavailable');
      attendance = receipt.attendance;
      attendanceGeneration++;
      const request = attendanceRequest; attendanceRequest = null;
      adminModalOpen(false, false);
      if (request) request.resolve(true); else setAdmin(true);
    } catch (error) {
      if (attempt === adminAttempt) {
        adminFeedback.textContent = error.message === 'refused' ? 'PIN not accepted' : 'Admin Mode is unavailable. Please try again.';
        window.showNoesisToast(adminFeedback.textContent, 'error');
        adminInput.focus();
      }
    }
    finally { body.pin = ''; adminInput.value = ''; adminBusy = false; }
  });
  let changing = false;
  let portalOpening = 0;
  const portalForm = portalDialog.querySelector('[data-portal-add]');
  // Port validity is conditional on Kind; keep the form's own inline validation.
  portalForm.noValidate = true;
  const portalFields = portalForm.querySelector('[data-dialog-form-fields]');
  const portalNameError = portalForm.querySelector('[data-portal-name-error]');
  const portalError = portalForm.querySelector('[data-portal-add-error]');
  const portalMore = portalForm.querySelector('[data-portal-more]');
  function syncPortalKind() {
    const type = portalForm.querySelector('input[name="type"]:checked')?.value || 'link';
    const show = type === 'systemd' || type === 'script';
    portalMore.hidden = !show;
    portalMore.open = show;
  }
  portalForm.addEventListener('change', event => { if (event.target.name === 'type') syncPortalKind(); });
  function clearPortalErrors() {
    for (const slot of [portalNameError, portalError]) { slot.textContent = ''; slot.hidden = true; }
    portalFields.append(portalError);
  }
  function resetPortalForm() {
    portalForm.reset(); clearPortalErrors();
    portalForm.querySelectorAll('details').forEach(details => { details.open = false; });
    syncPortalKind();
  }
  function closePortalDialog() {
    if (!portalDialog.open) return;
    portalDialog.close();
    window.CrownModalDismiss?.reset(portalDialog);
    resetPortalForm();
  }
  portalDialog.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) closePortalDialog();
  });
  function portalFailure(message, field) {
    const slot = field === 'name' ? portalNameError : portalError;
    if (field && field !== 'name') {
      const input = portalForm.elements.namedItem(field);
      const bubble = input.closest('[data-portal-more]');
      if (bubble) bubble.open = true;
      input.after(slot);
    }
    slot.textContent = message; slot.hidden = false;
    window.showNoesisToast(message, 'error');
  }
  async function change(slug, method, body) {
    if (!admin() || changing) return;
    const opening = portalOpening;
    const current = () => portalDialog.open && opening === portalOpening;
    changing = true;
    feedback.textContent = 'Saving…';
    try {
      const path = method === 'DELETE' ? `/portals/${encodeURIComponent(slug)}` : '/portals';
      const requestBody = JSON.stringify(body);
      const response = await window.noesisFetchAttended(path, () => ({method, headers:actionHeaders(), body:requestBody}));
      let receipt;
      try { receipt = await response.json(); } catch (_) { throw { unreadable: true, status: response.status }; }
      if (!response.ok || receipt.ok === false || receipt.converged === false) throw { status: response.status, receipt };
      feedback.textContent = method === 'DELETE' ? 'Portal removed.' : 'Portal saved.';
      if (method === 'POST' && current()) closePortalDialog();
      window.showNoesisToast(feedback.textContent, 'success');
      // The collector and the single projector own the cards, never this intent.
    } catch (failure) {
      if (method === 'DELETE') { feedback.textContent = 'Your portal could not be changed. Please try again.'; window.showNoesisToast(feedback.textContent, 'error'); }
      else {
        feedback.textContent = '';
        if (!current()) {
          window.showNoesisToast('Could not save the portal.', 'error');
          return;
        }
        const receipt = failure.receipt || {};
        const signal = [receipt.firstMissingSignal, receipt.first_missing_signal, receipt.signal, receipt.error].find(value => typeof value === 'string' && value && value !== 'none');
        if (signal === 'caduceus-portals-slug-exists') portalFailure('A portal with that name is already here. Pick another name.', 'name');
        else if (failure.unreadable || !failure.status || failure.status >= 500 || ['caduceus-unreachable', 'caduceus-busy'].includes(signal)) portalFailure("Your box couldn't save it just now. Try again in a moment.");
        else portalFailure("Your box couldn't save this portal. Check the addresses and try again.");
      }
    }
    finally { changing = false; }
  }
  portalForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!admin() || !portalDialog.open || changing) return;
    clearPortalErrors();
    const data = new FormData(portalForm), name = String(data.get('name') || '').trim();
    if (!name) { portalFailure('Give the portal a name.', 'name'); return; }
    if (!/[\p{Alphabetic}\p{Number}]/u.test(name)) { portalFailure("That name can't be used. Use letters or numbers.", 'name'); return; }

    const type = String(data.get('type') || 'link');
    const portInput = portalForm.elements.namedItem('port');
    const port = portInput.value;
    if (type !== 'link' && (portInput.validity.badInput || (port && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)))) {
      portalFailure('Use a number from 1 to 65535.', 'port'); return;
    }
    const localURL = String(data.get('localURL') || '');
    if (localURL && (!/^(https?:\/\/|\/(?!\/))/i.test(localURL) || /[\s\\]/u.test(localURL))) {
      portalFailure('Start with http:// or https://, or / for a page on this HomeSI.', 'localURL'); return;
    }
    change(null, 'POST', { name, description: String(data.get('description') || ''), services: type === 'link' ? [] : String(data.get('services') || '').split(',').map(value => value.trim()).filter(Boolean),
      type, port: type === 'link' || !port ? null : Number(port), localURL, remoteURL: null });
  });
  const kindSlot = portalDialog.querySelector('[data-portal-kind-dot]');
  let kindDotLoaded = null;
  function openKindExplanation(opening) {
    if (!kindSlot) return;
    kindDotLoaded ??= fetch('/explain/portal-kind', { cache: 'no-store' })
      .then(response => { if (!response.ok) throw new Error('unavailable'); return response.text(); })
      .then(markup => {
        const dot = new DOMParser().parseFromString(markup, 'text/html').body.firstElementChild;
        return dot?.matches('button[data-explain-dot], span[data-explain-disclosure]') ? dot : null;
      })
      .catch(() => null);
    kindDotLoaded.then(dot => {
      if (dot && opening === portalOpening && portalDialog.open) kindSlot.replaceChildren(dot.cloneNode(true));
    });
  }
  function openPortalDialog() {
    if (!admin() || portalDialog.open) return;
    resetPortalForm();
    const opening = ++portalOpening;
    portalDialog.showModal();
    openKindExplanation(opening);
  }
  async function removePortal(slug) {
    if (!slug || !admin() || changing || !await window.noesisConfirm('Remove this portal?', 'Remove portal')) return;
    // The projector can replace the original control while the prompt is open.
    const stillPresent = [...document.querySelectorAll('#pane-portals.active [data-portal-remove]')]
      .some(button => button.dataset.slug === slug);
    if (stillPresent && !inactivityHeadless) await change(slug, 'DELETE', {});
  }
  function click(event) {
    if (inactivityHeadless) {
      if (event.target.closest('[data-noesis-headless-reload]')) window.location.reload();
      return;
    }
    if (event.target.closest('[data-admin-button]')) {
      if (admin()) {
        setAdmin(false);
        window.showNoesisToast('Exited Admin Mode.', 'info');
      } else enterAdmin();
      return;
    }
    if (event.target.closest('.assistant-status[data-state="warn"] [data-assistant-si]')) {
      if (admin()) selectTab('si'); else enterAdmin();
      return;
    }

    const subtab = event.target.closest('[data-tab-id]');
    if (subtab && subtab.closest('[data-tab-scope]')) { if (admin()) selectScopedTab(subtab); return; }
    const tab = event.target.closest('.tab-bar [data-pane]'); if (tab) { selectTab(tab.dataset.pane); return; }
    const update = event.target.closest('[data-update-action]'); if (update) { updateAction(update); return; }
    if (event.target.closest('[data-add-portal-open]')) { openPortalDialog(); return; }
    const remove = event.target.closest('[data-portal-remove]');
    if (remove) { void removePortal(remove.dataset.slug); return; }
    const card = event.target.closest('[data-portal-card]'); if (card && !event.target.closest('button')) location.assign(safeURL(card.dataset.portalUrl));
  }
  tabBar.addEventListener('keydown', event => {
    if (inactivityHeadless || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const eligible = tabs.filter(tab => admin() || tab.dataset.pane === 'portals');
    const current = eligible.indexOf(event.target);
    if (current < 0) return;
    event.preventDefault();
    const last = eligible.length - 1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? last
      : (current + (event.key === 'ArrowRight' ? 1 : last)) % eligible.length;
    selectTab(eligible[index].dataset.pane);
    eligible[index].focus();
  });
  document.addEventListener('click', click);
  document.addEventListener('keydown', event => {
    if (inactivityHeadless) return;
    if (!['Enter', ' '].includes(event.key) || event.target.matches('input, textarea, select, button')) return;
    if (event.target.matches('[data-portal-card], [data-add-portal-open], .tab-bar [data-pane]')) { event.preventDefault(); click(event); }
  });
  ['click', 'pointerdown', 'touchstart', 'keydown', 'input', 'scroll'].forEach(name => {
    document.addEventListener(name, trackEligibleActivity, { capture: true, passive: true });
  });
  void readInactivityLimit();
  idleInterval = window.setInterval(() => {
    if (inactivityHeadless) return;
    if (idleSeconds === null) void readInactivityLimit();
    else if (Date.now() - lastEligibleActivity >= idleSeconds * 1000) enterInactivityHeadless();
  }, 60 * 1000);
  open();
})();
