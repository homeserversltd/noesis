(() => {
  'use strict';
  const modal = document.querySelector('[data-indicator-modal-backdrop]');
  if (!modal) return;
  const title = modal.querySelector('[data-indicator-title]');
  const content = modal.querySelector('[data-indicator-content]');

  const titles = { internet: 'Internet Status', services: 'Services Status', 'power-meter': 'Power Consumption', tailscale: 'Tailscale', openvpn: 'VPN' };
  let selected = null, opener = null, generation = 0, busy = false, again = false;
  let speedRunning = false, speedResult = null;
  let powerWritePending = false, powerWriteVersion = 0;
  let powerHistory = [], powerTimer = null, lastPower = null;
  let reads = null;
  const confirmedFactors = {cpu: null, gpu: null};
  const reading = number => Number.isFinite(number) ? number.toFixed(1) : '—';

  function calibrationControls(panel, target) {
    const gpu = target === 'gpu';
    const seat = name => panel.querySelector(`[data-power-${gpu ? 'gpu-' : ''}${name}]`);
    return {
      input: seat('factor'), save: gpu ? seat('save') : panel.querySelector('[data-power-save-cpu]'),
      reset: seat('reset'), status: seat('status'), hardware: seat(gpu ? 'rev' : 'processor'),
      defaultLine: seat('default'), overrideLine: seat('source'),
    };
  }

  function setPowerRange(input, power) {
    if (Number.isFinite(power.minimum) && Number.isFinite(power.maximum) && power.minimum <= power.maximum) {
      input.min = power.minimum; input.max = power.maximum;
    } else {
      input.removeAttribute('min'); input.removeAttribute('max');
    }
  }

  function syncPowerControls(panel) {
    for (const target of ['cpu', 'gpu']) {
      const {input, save, reset} = calibrationControls(panel, target);
      const disabled = powerWritePending || (target === 'gpu' && panel.querySelector('[data-power-gpu-container]').hidden);
      input.disabled = disabled;
      save.disabled = disabled || !input.hasAttribute('min') || !input.hasAttribute('max');
      reset.disabled = disabled || !reset.hasAttribute('data-power-default-available');
    }
  }

  function setPowerFactor(input, factor) {
    const value = Number.isFinite(factor) ? String(factor) : '';
    const changed = input.value !== value;
    if (changed) input.value = value;
    input.defaultValue = value;
    input.removeAttribute('data-dirty');
    return changed;
  }

  function resetCleanPowerDraft(panel) {
    // Programmatic values must not look like user edits to the shared dismiss rule.
    if (!panel.querySelector('[data-power-factor][data-dirty], [data-power-gpu-factor][data-dirty]')) {
      window.CrownModalDismiss?.reset(modal);
    }
  }

  function setPowerDetails(panel, target, power) {
    const gpu = target === 'gpu';
    const {input, reset, hardware, defaultLine, overrideLine} = calibrationControls(panel, target);
    const hasDefault = Number.isFinite(power.default);
    const defaultLabel = hasDefault ? `×${power.default.toFixed(2)}` : '—';
    hardware.textContent = gpu ? `GPU Rev: ${power.rev || 'Unavailable'}` : `${power.processor || 'Unavailable'}`;
    defaultLine.textContent = `Default ${defaultLabel}${hasDefault && power.known === false ? ' (no table entry)' : ''}`;
    const source = power.overridden === true ? 'Owner override' : power.overridden === false ? (gpu ? 'Rev default' : 'Processor default') : 'Unavailable';
    overrideLine.textContent = source;
    reset.textContent = hasDefault ? `${gpu ? 'Reset GPU' : 'Reset'} (${defaultLabel})` : (gpu ? 'Reset GPU' : 'Reset');
    reset.toggleAttribute('data-power-default-available', hasDefault);
    setPowerRange(input, power);
    return !input.hasAttribute('data-dirty') && document.activeElement !== input && setPowerFactor(input, power.factor);
  }

  function clearPowerStatus(panel) {
    panel?.querySelectorAll('[data-power-status], [data-power-gpu-status]').forEach(node => { node.textContent = ''; });
  }

  function resetPowerView(panel) {
    if (!panel) return;
    window.CrownDrilldown?.reset(panel);
    clearPowerStatus(panel);
  }

  function addPowerSamples(samples) {
    const points = new Map(powerHistory.map(point => [String(point.ts), point]));
    for (const point of samples) {
      if (point && point.ts != null) points.set(String(point.ts), point);
    }
    powerHistory = [...points.values()].sort((a, b) => {
      const x = typeof a.ts === 'number' ? a.ts : Date.parse(a.ts);
      const y = typeof b.ts === 'number' ? b.ts : Date.parse(b.ts);
      return Number.isFinite(x) && Number.isFinite(y) ? x - y : String(a.ts).localeCompare(String(b.ts));
    }).slice(-60);
  }

  function calibratedPoint(point, power) {
    const cpu = power?.factor, gpu = power?.gpuCalibration?.factor;
    if (Number.isFinite(point.cpuWatts) || Number.isFinite(point.gpuWatts)) {
      if ((Number.isFinite(point.cpuWatts) && !Number.isFinite(cpu)) ||
          (Number.isFinite(point.gpuWatts) && !Number.isFinite(gpu))) return null;
      return (Number.isFinite(point.cpuWatts) ? point.cpuWatts * cpu : 0) +
        (Number.isFinite(point.gpuWatts) ? point.gpuWatts * gpu : 0);
    }
    return Number.isFinite(point.watts) && Number.isFinite(cpu) ? point.watts * cpu : null;
  }

  function renderPowerChart(panel) {
    const series = powerHistory.map(point => calibratedPoint(point, lastPower)).filter(Number.isFinite);
    window.CrownLineChart?.render(panel.querySelector('[data-power-chart]'), series,
      {xStart:'-60s', xMid:'-30s', xEnd:'now'});
  }

  async function seedPowerHistory(turn, signal) {
    try {
      const response = await fetch('/power/history', {cache:'no-store', signal});
      const value = await response.json();
      if (!signal.aborted && modal.open && response.ok && value.ok && Array.isArray(value.samples) && selected === 'power-meter' && turn === generation) {
        addPowerSamples(value.samples);
        const panel = content.querySelector('[data-power-modal]');
        if (panel) renderPowerChart(panel);
      }
    } catch (_) { /* Keep live points when history is temporarily unavailable. */ }
  }

  function renderPower(power) {
    let panel = content.querySelector('[data-power-modal]');
    if (!panel) {
      content.replaceChildren(modal.querySelector('template[data-power-modal-template]').content.cloneNode(true));
      panel = content.querySelector('[data-power-modal]');
      resetPowerView(panel);
      panel.querySelector('[data-ui-drilldown-back]').addEventListener('click', () => clearPowerStatus(panel));
      for (const target of ['cpu', 'gpu']) {
        const {input, reset, save} = calibrationControls(panel, target);
        input.addEventListener('input', () => {
          const dirty = input.validity.badInput || input.value !== input.defaultValue;
          input.toggleAttribute('data-dirty', dirty);
          if (!dirty) resetCleanPowerDraft(panel);
        });
        reset.addEventListener('click', () => writeCalibration(target, true));
        save.addEventListener('click', () => writeCalibration(target, false));
      }
    }

    power = {...power, gpuCalibration: power.gpuCalibration ? {...power.gpuCalibration} : null};
    let pendingFactor = false;
    for (const target of ['cpu', 'gpu']) {
      const block = target === 'cpu' ? power : power.gpuCalibration;
      if (!block || confirmedFactors[target] === null) continue;
      if (block.factor === confirmedFactors[target]) confirmedFactors[target] = null;
      else { block.factor = confirmedFactors[target]; pendingFactor = true; }
    }
    lastPower = power;
    addPowerSamples([{ts:power.ts, watts:power.rawWatts, cpuWatts:power.rawCpuWatts, gpuWatts:power.rawGpuWatts}]);
    const gpu = power.gpuCalibration;
    const gpuActive = gpu?.active === true;
    panel.querySelector('[data-power-breakdown-container]').hidden = !gpuActive;
    panel.querySelector('[data-power-gpu-container]').hidden = !gpuActive;
    panel.querySelector('[data-power-settings-row]').hidden = document.querySelector('.app')?.dataset.adminMode !== 'true';
    const scaled = pendingFactor ? powerHistory.map(point => calibratedPoint(point, power)).filter(Number.isFinite) : null;
    panel.querySelector('[data-power-current]').textContent = reading(scaled ? scaled.at(-1) : power.watts);
    for (const [key, name] of [['average5','5'], ['average30','30'], ['average60','60']]) {
      const values = scaled?.slice(-Number(name));
      panel.querySelector(`[data-power-avg-${name}]`).textContent = reading(values ? (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null) : power[key]);
    }
    const cpuFactor = Number.isFinite(power.factor) ? power.factor.toFixed(2) : '—';
    const gpuFactor = Number.isFinite(gpu?.factor) ? gpu.factor.toFixed(2) : '—';
    panel.querySelector('[data-power-settings-summary]').textContent = `CPU ×${cpuFactor}${gpuActive ? ` · GPU ×${gpuFactor}` : ''}`;
    renderPowerChart(panel);

    const cpuHydrated = setPowerDetails(panel, 'cpu', power);
    const gpuRows = panel.querySelector('[data-power-gpu-rows]');
    let gpuHydrated = false;
    if (gpuActive) {
      const cpuWatts = Number.isFinite(power.rawCpuWatts) && Number.isFinite(power.factor)
        ? power.rawCpuWatts * power.factor : power.cpuWatts;
      panel.querySelector('[data-power-cpu-watts]').textContent = `${reading(cpuWatts)} W`;
      const template = modal.querySelector('template[data-power-gpu-row-template]');
      gpuRows.replaceChildren(...(power.gpuDevices ?? []).map(device => {
        const row = template.content.cloneNode(true);
        row.querySelector('[data-power-gpu-label]').textContent = `GPU (${device.id})`;
        row.querySelector('[data-power-gpu-watts]').textContent = `${reading(Number.isFinite(device.watts) && Number.isFinite(gpu.factor) ? device.watts * gpu.factor : device.calibratedWatts)} W`;
        return row;
      }));
      gpuHydrated = setPowerDetails(panel, 'gpu', gpu);
    } else {
      gpuRows.replaceChildren();
    }
    if (cpuHydrated || gpuHydrated) resetCleanPowerDraft(panel);
    syncPowerControls(panel);
    modal.setAttribute('data-power-ready', '');
  }

  function drawSpeed() {
    const section = content.querySelector('.speed-test-section');
    if (!section) return;
    const button = section.querySelector('[data-speed-test]');
    const label = speedRunning ? 'Running Speed Test...' : 'Run Speed Test';
    button.disabled = speedRunning;
    if (button.textContent !== label) button.textContent = label;

    const failed = typeof speedResult === 'string';
    const message = section.querySelector('[data-speed-message]');
    // ResultLine initially contains an empty words span; clearing the line also
    // makes the kit's :empty rule collapse it when there is no failure.
    message.textContent = failed ? speedResult : '';
    const result = failed ? null : speedResult;
    section.querySelectorAll('[data-speed-value]').forEach(value => {
      const number = result?.[value.dataset.speedValue];
      const text = Number.isFinite(number) ? String(number) : '—';
      if (value.textContent !== text) value.textContent = text;
    });
  }
  async function runSpeedTest() {
    if (selected !== 'internet' || speedRunning) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const turn = generation;
    speedRunning = true; drawSpeed();
    window.showNoesisToast('Running the internet speed test…', 'info');
    let result;
    try {
      const response = await window.noesisFetchAttended('/indicator-panels/speed-test', () => {
        const freshAttendance = window.noesisAttendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:'{}'};
      });
      const value = await response.json();
      if (!response.ok || value?.ok === false || value?.converged === false ||
          !['download', 'upload', 'latency'].every(key => Number.isFinite(value?.[key]))) throw new Error('unavailable');
      result = value;
    } catch (_) { result = 'Speed test could not run. Please try again.'; }
    speedRunning = false;
    if (selected === 'internet' && generation === turn) speedResult = result;
    const failed = typeof result === 'string';
    window.showNoesisToast(failed ? result : 'Internet speed test finished.', failed ? 'error' : 'success');
    drawSpeed();
  }
  const boxServices = new Map([
    ['face', {title: 'Control panel', subtitle: "The page you're using right now.", right: 'Noesis', path: '/'}],
    ['manual', {title: "Owner's manual", subtitle: 'Step-by-step help for your HomeSI.', right: 'Manual', path: '/manual/'}],
    ['hermes', {title: 'Assistant dashboard', subtitle: "Your assistant's own control room, including the task board.", right: 'Hermes', path: '/dashboard/'}],
  ]);
  function formatServiceRow(row) {
    const text = value => typeof value === 'string' ? value : '';
    const port = Number.isInteger(row.port) && row.port > 0 ? `:${row.port}` : '';
    if (text(row.model)) {
      return {
        primary: row.model,
        subtitle: text(row.slot) || text(row.name) ? `AI model loaded on your graphics card (${text(row.slot) || text(row.name)} slot)` : 'AI model loaded on your graphics card.',
        pills: [
          ...(port ? [{text: port, modifier: 'mono'}] : []),
          ...(text(row.role) ? [{text: row.role}] : []),
          ...(row.lan === true ? [{text: 'LAN', modifier: 'lan'}] : []),
        ],
        right: text(row.slot) || row.name,
      };
    }
    const path = text(row.path);
    const box = boxServices.get(row.name);
    if (box) {
      const safePath = path.startsWith('/') && !path.startsWith('//') && !/[\u0000-\u0020\\]/.test(path) ? path : '';
      return { primary: box.title, subtitle: box.subtitle, pills: [], right: box.right,
        href: row.name === 'face' ? '/' : (safePath && safePath !== '/' ? safePath : box.path) };
    }
    const endpoint = port + (port && path !== '/' ? path : '');
    const right = row.name;
    let label = text(row.description);
    if (label && right) {
      const name = right.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const repeatedName = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${name}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
      const distinct = label.replace(repeatedName, '');
      if (distinct !== label) label = distinct.trim().replace(/\s{2,}/g, ' ');
    }
    return { primary: label, pills: endpoint ? [{text: endpoint, modifier: 'mono'}] : [], right };
  }
  function renderServices(body, rows) {
    const list = body.querySelector('[data-services-list]');
    body.querySelector('[data-services-empty]').hidden = rows.length !== 0;
    list.hidden = rows.length === 0;
    list.replaceChildren();
    const template = modal.querySelector('template[data-service-row-template]');
    for (const row of rows) {
      const item = template.content.firstElementChild.cloneNode(true);
      const state = ['up', 'down', 'partial', 'unknown'].includes(row.status) ? row.status : 'unknown';
      const { primary, subtitle, pills, right, href } = formatServiceRow(row);
      item.classList.add(state);
      const description = item.querySelector('[data-service-description]');
      const mark = description.querySelector('.ui-status-mark');
      mark.querySelector('.ui-status-mark__word').textContent = primary || '';
      mark.dataset.tone = ({up: 'good', down: 'stopped', partial: 'moving', unknown: 'idle'})[state];
      const subtitleNode = item.querySelector('[data-service-subtitle]');
      subtitleNode.hidden = !subtitle;
      subtitleNode.textContent = subtitle || '';
      const pillsContainer = item.querySelector('[data-service-pills]');
      pillsContainer.hidden = pills.length === 0;
      for (const pill of pills) {
        const chip = document.createElement('span');
        chip.classList.add('service-meta-pill');
        if (pill.modifier) chip.classList.add(`service-meta-pill--${pill.modifier}`);
        chip.textContent = pill.text;
        pillsContainer.append(chip);
      }
      item.querySelector('[data-service-name]').textContent = right;
      const adminEnabled = document.querySelector('.app')?.dataset.adminMode === 'true' && typeof row.enabled === 'boolean';
      if (adminEnabled) {
        item.dataset.enabled = String(row.enabled);
        const badge = document.createElement('span');
        badge.className = 'service-ed-badge';
        badge.dataset.enabled = String(row.enabled);
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = row.enabled ? 'E' : 'D';
        item.querySelector('.service-item-info').prepend(badge);
      }
      const safeHref = typeof href === 'string' && !/[\u0000-\u0020\\]/.test(href) &&
        ((href.startsWith('/') && !href.startsWith('//')) || /^https?:\/\//i.test(href));
      let card = item.querySelector('.service-item-content');
      const label = `${[right, primary, subtitle, ...pills.map(pill => pill.text)].filter(Boolean).join(', ')}: ${state}` +
        (adminEnabled ? (row.enabled ? ', starts with the server' : ", doesn't start on its own") : '');
      if (safeHref) {
        const link = document.createElement('a');
        link.className = 'service-item-content';
        link.setAttribute('href', href);
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
        link.append(...card.childNodes);
        card.replaceWith(link);
        card = link;
        const arrow = document.createElement('span');
        arrow.className = 'service-link-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '↗';
        card.querySelector('.service-item-anchor').append(arrow);
      }
      card.title = label;
      card.setAttribute('aria-label', label + (safeHref ? ', opens in a new tab' : ''));
      list.append(item);
    }
  }
  function renderInternetStatus(body, state) {
    const word = String(state || '').toLowerCase();
    const direct = word === 'non-sovereign';
    const connected = direct || ['running', 'up', 'connected', 'online'].includes(word);
    const disconnected = ['stopped', 'down', 'disconnected', 'offline', 'error'].includes(word);
    const mark = body.querySelector('[data-indicator-status] .ui-status-mark');
    mark.dataset.tone = connected ? 'good' : disconnected ? 'stopped' : 'idle';
    mark.querySelector('.ui-status-mark__word').textContent = connected ? 'Connected' : disconnected ? 'Not connected' : 'Checking…';
    const note = body.querySelector('[data-internet-note]');
    note.hidden = !direct;
    note.textContent = direct ? 'Connected through your home router.' : '';
    const signal = body.querySelector('[data-internet-signal]');
    signal.hidden = direct || !signal.textContent;
  }
  function render(data) {
    if (selected === 'power-meter') {
      renderPower(data.power);
      return;
    }
    if (content.firstElementChild?.dataset.indicatorBody !== selected) {
      const template = modal.querySelector(`template[data-indicator-template="${selected}"]`);
      content.replaceChildren(template.content.cloneNode(true));
    }
    const body = content.firstElementChild;
    if (selected === 'services') {
      renderServices(body, data.services.rows);
      return;
    }
    if (selected === 'internet') {
      const signal = body.querySelector('[data-internet-signal]');
      const diagnostic = data.internet?.signal || '';
      if (signal.textContent !== diagnostic) signal.textContent = diagnostic;
      renderInternetStatus(body, data.internet?.status);
      drawSpeed();
    } else {
      const status = body.querySelector('[data-indicator-status]');
      const word = data[selected]?.status || 'Unavailable';
      const statusWord = status.querySelector('.ui-status-mark__word');
      if (statusWord) {
        if (statusWord.textContent !== word) statusWord.textContent = word;
      } else if (status.textContent !== word) status.textContent = word;
    }
  }
  async function writeCalibration(target, resetRequested) {
    if (selected !== 'power-meter' || document.querySelector('.app')?.dataset.adminMode !== 'true') return;
    const panel = content.querySelector('[data-power-modal]');
    if (!panel || powerWritePending) return;
    const {input, save, reset, status} = calibrationControls(panel, target);
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null || (resetRequested ? reset.disabled : save.disabled)) return;
    const factor = input.valueAsNumber;
    if (!resetRequested && (!Number.isFinite(factor) || factor < Number(input.min) || factor > Number(input.max) || !input.validity.valid)) {
      status.textContent = `Enter a factor from ${input.min} to ${input.max}.`;
      window.showNoesisToast(status.textContent, 'error');
      return;
    }
    const gpu = target === 'gpu';
    const payload = {target};
    if (!resetRequested) payload.factor = factor;
    const turn = generation;
    const failure = resetRequested ? 'Calibration could not be reset. Please try again.' : 'Calibration could not be saved. Please try again.';
    powerWritePending = true;
    syncPowerControls(panel);
    status.textContent = resetRequested ? 'Resetting…' : 'Saving…';
    window.showNoesisToast(resetRequested ? 'Resetting power calibration…' : 'Saving power calibration…', 'info');
    try {
      const requestPath = resetRequested ? '/power/calibration/reset' : '/power/calibration';
      const requestBody = JSON.stringify(payload);
      const response = await window.noesisFetchAttended(requestPath, () => {
        const freshAttendance = window.noesisAttendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
      });
      const result = await response.json();
      if (!response.ok || result?.ok === false || result?.converged === false || !Number.isFinite(result?.factor) ||
          (gpu && result.target !== 'gpu')) throw new Error('unavailable');
      window.showNoesisToast(`${gpu ? 'GPU' : 'CPU'} power calibration ${resetRequested ? 'reset' : 'saved'}.`, 'success');
      powerWriteVersion++;
      if (generation === turn) {
        setPowerFactor(input, result.factor);
        confirmedFactors[target] = result.factor;
        const block = gpu ? lastPower?.gpuCalibration : lastPower;
        if (block) {
          block.factor = result.factor;
          for (const key of ['default', 'processor', 'known', 'overridden', 'rev']) {
            if (result[key] != null) block[key] = result[key];
          }
          const values = powerHistory.map(point => calibratedPoint(point, lastPower)).filter(Number.isFinite);
          const latest = values.at(-1);
          panel.querySelector('[data-power-current]').textContent = reading(latest);
          for (const count of [5, 30, 60]) {
            const window = values.slice(-count);
            const avg = window.length ? window.reduce((sum, value) => sum + value, 0) / window.length : null;
            panel.querySelector(`[data-power-avg-${count}]`).textContent = reading(avg);
          }
          const cpuFactor = Number.isFinite(lastPower.factor) ? lastPower.factor.toFixed(2) : '—';
          const gpuFactor = Number.isFinite(lastPower.gpuCalibration?.factor) ? lastPower.gpuCalibration.factor.toFixed(2) : '—';
          panel.querySelector('[data-power-settings-summary]').textContent = `CPU ×${cpuFactor}${lastPower.gpuCalibration?.active ? ` · GPU ×${gpuFactor}` : ''}`;
          if (lastPower.gpuCalibration?.active) {
            const cpuWatts = Number.isFinite(lastPower.rawCpuWatts) && Number.isFinite(lastPower.factor)
              ? lastPower.rawCpuWatts * lastPower.factor : null;
            panel.querySelector('[data-power-cpu-watts]').textContent = `${reading(cpuWatts)} W`;
            const nodes = panel.querySelectorAll('[data-power-gpu-watts]');
            (lastPower.gpuDevices ?? []).forEach((device, index) => {
              if (nodes[index]) nodes[index].textContent = `${reading(Number.isFinite(device.watts) && Number.isFinite(lastPower.gpuCalibration.factor) ? device.watts * lastPower.gpuCalibration.factor : device.calibratedWatts)} W`;
            });
          }
          setPowerDetails(panel, target, block);
          renderPowerChart(panel);
        }
        resetCleanPowerDraft(panel);
        if (!panel.querySelector('[data-ui-drilldown-view="settings"]').hidden && document.querySelector('.app')?.dataset.adminMode === 'true') {
          status.textContent = resetRequested
            ? `Reset to ${gpu ? 'GPU' : 'processor'} default ×${result.factor.toFixed(2)}.` : `Saved: ${result.factor.toFixed(2)}`;
        }
      }
      if (selected === 'power-meter') refresh();
    } catch (_) {
      window.showNoesisToast(failure, 'error');
      if (generation === turn && !panel.querySelector('[data-ui-drilldown-view="settings"]').hidden &&
          document.querySelector('.app')?.dataset.adminMode === 'true') status.textContent = failure;
    }
    finally {
      powerWritePending = false;
      const activePanel = content.querySelector('[data-power-modal]');
      if (activePanel) syncPowerControls(activePanel);
    }
  }
  async function refresh() {
    if (!selected || !modal.open || document.hidden) return;
    const {signal} = reads ??= new AbortController();
    if (busy) { again = true; return; }
    busy = true;
    const requestGeneration = generation;
    const requestWriteVersion = powerWriteVersion;
    try {
      const kind = selected === 'power-meter' ? 'power' : selected === 'internet' ? 'internet' : '';
      const response = await fetch(kind ? `/indicator-panels?kind=${kind}` : '/indicator-panels', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      // A pre-write Power read must not overwrite a confirmed factor.
      if (!signal.aborted && modal.open && selected && requestGeneration === generation &&
          (selected !== 'power-meter' || requestWriteVersion === powerWriteVersion)) render(data);
    } catch (_) {
      if (!signal.aborted && modal.open && selected && requestGeneration === generation &&
          !(selected === 'internet' && content.querySelector('.speed-test-section')) &&
          !(selected === 'power-meter' && content.querySelector('[data-power-modal]'))) content.textContent = 'Unavailable. Please try again.';
    } finally {
      busy = false;
      if (again) { again = false; if (selected) refresh(); }
    }
  }
  function stopReads() {
    clearInterval(powerTimer); powerTimer = null;
    reads?.abort(); reads = null;
    again = false;
  }
  function startReads() {
    if (!selected || !modal.open || document.hidden) return;
    if (selected === 'power-meter' && powerTimer === null) {
      const {signal} = reads ??= new AbortController();
      if (!powerHistory.length) void seedPowerHistory(generation, signal);
      powerTimer = setInterval(refresh, 2000);
    }
    void refresh();
  }
  function close() {
    stopReads();
    if (!selected) return;
    const id = selected;
    if (id === 'internet') speedResult = null;
    resetPowerView(content.querySelector('[data-power-modal]'));
    powerHistory = []; lastPower = null;
    confirmedFactors.cpu = confirmedFactors.gpu = null;
    selected = null; generation++; again = false;
    modal.dataset.size = 'medium';
    modal.removeAttribute('data-power-ready');
    content.replaceChildren();
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
    const current = [...document.querySelectorAll('button[data-indicator]')].find(button => button.dataset.indicator === id);
    const trigger = current || opener;
    if (trigger?.getClientRects().length) trigger.focus();
    opener = null;
  }
  modal.addEventListener('close', () => { if (!modal.open) close(); });
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  document.addEventListener('click', event => {
    if (event.target.closest('[data-speed-test]')) { runSpeedTest(); return; }
    const chip = event.target.closest('button[data-indicator]');
    if (!chip || !titles[chip.dataset.indicator]) return;
    stopReads();
    selected = chip.dataset.indicator; opener = chip; generation++;
    modal.dataset.size = selected === 'services' ? 'large' : 'medium';
    powerHistory = []; lastPower = null;
    confirmedFactors.cpu = confirmedFactors.gpu = null;
    modal.removeAttribute('data-power-ready');
    title.textContent = titles[selected]; content.textContent = 'Loading…';
    if (!modal.open) modal.showModal();
    startReads();
  });
  document.addEventListener('noesis:projected', () => {
    if (!modal.open || document.hidden) return;
    if (selected === 'internet') {
      const body = content.querySelector('[data-indicator-body="internet"]');
      if (body) renderInternetStatus(body, body.dataset.internetState);
    } else if (selected && powerTimer === null) refresh();
  });
  document.addEventListener('noesis:admin-exit', () => {
    if (selected !== 'power-meter') return;
    const panel = content.querySelector('[data-power-modal]');
    resetPowerView(panel);
    if (panel) panel.querySelector('[data-power-settings-row]').hidden = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopReads();
    else startReads();
  });
  window.addEventListener('pagehide', close);
})();
