(() => {
  'use strict';
  const modal = document.querySelector('[data-indicator-modal-backdrop]');
  if (!modal) return;
  const title = modal.querySelector('[data-indicator-title]');
  const content = modal.querySelector('[data-indicator-content]');

  const save = modal.querySelector('[data-power-save]');
  const titles = { internet: 'Internet Status', services: 'Services Status', 'power-meter': 'Power Consumption', tailscale: 'Tailscale', openvpn: 'VPN' };
  let selected = null, opener = null, generation = 0, busy = false, again = false;
  let speedRunning = false, speedResult = null;
  let powerWritePending = false, powerWriteVersion = 0;
  const reading = number => Number.isFinite(number) ? number.toFixed(1) : '—';

  function calibrationControls(panel, target) {
    const gpu = target === 'gpu';
    const seat = name => panel.querySelector(`[data-${gpu ? 'gpu-' : ''}power-${name}]`);
    return {
      input: seat('factor'), save: gpu ? seat('save') : save, reset: seat('reset'), status: seat('status'),
      hardware: seat(gpu ? 'rev' : 'processor'), defaultLine: seat('default'), overrideLine: seat('override'),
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
      const disabled = powerWritePending || (target === 'gpu' && panel.querySelector('[data-gpu-power-calibration]').hidden);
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
    if (!panel.querySelector('[data-power-factor][data-dirty], [data-gpu-power-factor][data-dirty]')) {
      window.CrownModalDismiss?.reset(modal);
    }
  }

  function setPowerDetails(panel, target, power) {
    const gpu = target === 'gpu';
    const {input, reset, hardware, defaultLine, overrideLine} = calibrationControls(panel, target);
    const hasDefault = Number.isFinite(power.default);
    const defaultLabel = hasDefault ? `×${power.default.toFixed(2)}` : '—';
    hardware.textContent = gpu ? `GPU Rev: ${power.rev || 'Unavailable'}` : `Processor: ${power.processor || 'Unavailable'}`;
    defaultLine.textContent = `${gpu ? 'Known GPU default' : 'Known default'}: ${defaultLabel}${hasDefault && power.known === false ? ' (no table entry)' : ''}`;
    const source = power.overridden === true ? 'Owner override' : power.overridden === false ? (gpu ? 'Rev default' : 'Processor default') : 'Unavailable';
    overrideLine.textContent = `${gpu ? 'GPU calibration source' : 'Calibration source'}: ${source}`;
    const resetLabel = gpu ? 'Reset GPU to default' : 'Reset to default';
    reset.textContent = hasDefault ? `${resetLabel} (${defaultLabel})` : resetLabel;
    reset.toggleAttribute('data-power-default-available', hasDefault);
    setPowerRange(input, power);
    return !input.hasAttribute('data-dirty') && document.activeElement !== input && setPowerFactor(input, power.factor);
  }

  function renderPower(power) {
    let panel = content.querySelector('.power-meter-modal');
    if (!panel) {
      content.replaceChildren(modal.querySelector('template[data-power-modal-template]').content.cloneNode(true));
      panel = content.querySelector('.power-meter-modal');
      for (const target of ['cpu', 'gpu']) {
        const {input, reset, save} = calibrationControls(panel, target);
        input.addEventListener('input', () => {
          const dirty = input.validity.badInput || input.value !== input.defaultValue;
          input.toggleAttribute('data-dirty', dirty);
          if (!dirty) resetCleanPowerDraft(panel);
        });
        reset.addEventListener('click', () => writeCalibration(target, true));
        if (target === 'gpu') save.addEventListener('click', () => writeCalibration(target, false));
      }
    }

    const gpu = power.gpuCalibration;
    const gpuActive = gpu?.active === true;
    const gpuSection = panel.querySelector('[data-gpu-power-calibration]');
    panel.querySelector('[data-power-breakdown]').hidden = gpuSection.hidden = !gpuActive;
    const suffix = !gpuActive && Number.isFinite(power.factor) && power.factor !== 1 ? ` ×${power.factor.toFixed(2)}` : '';
    panel.querySelector('.power-value-number').textContent = reading(power.watts);
    panel.querySelector('.power-value-unit').textContent = ` W${suffix}`;
    panel.querySelectorAll('[data-power-average]').forEach(node => { node.textContent = `${reading(power[node.dataset.powerAverage])} W`; });

    const cpuHydrated = setPowerDetails(panel, 'cpu', power);
    const gpuRows = panel.querySelector('[data-power-gpu-rows]');
    let gpuHydrated = false;
    if (gpuActive) {
      panel.querySelector('[data-power-cpu-watts]').textContent = `${reading(power.cpuWatts)} W`;
      const template = modal.querySelector('template[data-power-gpu-row-template]');
      gpuRows.replaceChildren(...(power.gpuDevices ?? []).map(device => {
        const row = template.content.cloneNode(true);
        row.querySelector('[data-power-gpu-label]').textContent = `GPU (${device.id})`;
        row.querySelector('[data-power-gpu-watts]').textContent = `${reading(device.calibratedWatts)} W`;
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
    const failure = failed ? speedResult : '';
    message.hidden = !failed;
    if (message.textContent !== failure) message.textContent = failure;
    const result = failed ? null : speedResult;
    section.querySelectorAll('[data-speed-reading]').forEach(row => {
      row.hidden = result === null;
      if (result === null) return;
      const value = row.querySelector('[data-speed-value]');
      const text = String(result[row.dataset.speedReading]);
      if (value.textContent !== text) value.textContent = text;
    });
  }
  async function runSpeedTest() {
    if (selected !== 'internet' || speedRunning) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) return;
    const turn = generation;
    speedRunning = true; drawSpeed();
    let result;
    try {
      const response = await fetch('/indicator-panels/speed-test', {method:'POST', cache:'no-store',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:'{}'});
      const value = await response.json();
      if (!response.ok || !['download', 'upload', 'latency'].every(key => typeof value[key] === 'number' && Number.isFinite(value[key]))) throw new Error('unavailable');
      result = value;
    } catch (_) { result = 'Speed test could not run. Please try again.'; }
    speedRunning = false;
    if (selected === 'internet' && generation === turn) speedResult = result;
    drawSpeed();
  }
  const boxServices = new Map([
    ['face', ['Web interface', 'Noesis']],
    ['manual', ['Documentation', 'Manual']],
    ['hermes', ['Agent dashboard', 'Hermes']],
  ]);
  function formatServiceRow(row) {
    const text = value => typeof value === 'string' ? value : '';
    const port = Number.isInteger(row.port) && row.port > 0 ? `:${row.port}` : '';
    if (text(row.model)) {
      return {
        left: [row.model, port, text(row.role), row.lan === true ? 'LAN' : ''].filter(Boolean).join(' · '),
        right: text(row.slot) || row.name,
      };
    }
    const path = text(row.path);
    const endpoint = port + (port && path !== '/' ? path : '');
    const box = boxServices.get(row.name);
    const right = box ? box[1] : row.name;
    let label = box ? box[0] : text(row.description);
    if (!box && label && right) {
      const name = right.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const repeatedName = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${name}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
      const distinct = label.replace(repeatedName, '');
      if (distinct !== label) label = distinct.trim().replace(/\s{2,}/g, ' ');
    }
    return { left: [label, endpoint].filter(Boolean).join(' · '), right };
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
      const { left, right } = formatServiceRow(row);
      item.classList.add(state);
      item.setAttribute('aria-label', `${right}${left ? `, ${left}` : ''}: ${state}`);
      const description = item.querySelector('[data-service-description]');
      description.hidden = !left;
      description.textContent = left;
      item.querySelector('[data-service-name]').textContent = right;
      list.append(item);
    }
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
    const status = body.querySelector('[data-indicator-status]');
    const word = data[selected]?.status || 'Unavailable';
    if (status.textContent !== word) status.textContent = word;
    if (selected === 'internet') {
      for (const name of ['connected', 'disconnected', 'partial']) status.classList.toggle(name, word === name);
      const signal = body.querySelector('[data-internet-signal]');
      const diagnostic = data.internet.signal || '';
      signal.hidden = !diagnostic;
      if (signal.textContent !== diagnostic) signal.textContent = diagnostic;
      drawSpeed();
    }
  }
  async function writeCalibration(target, resetRequested) {
    if (selected !== 'power-meter' || document.querySelector('.app')?.dataset.adminMode !== 'true') return;
    const panel = content.querySelector('.power-meter-modal');
    if (!panel || powerWritePending) return;
    const {input, save, reset, status} = calibrationControls(panel, target);
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null || (resetRequested ? reset.disabled : save.disabled)) return;
    const factor = input.valueAsNumber;
    if (!resetRequested && (!Number.isFinite(factor) || factor < Number(input.min) || factor > Number(input.max) || !input.validity.valid)) {
      status.textContent = `Enter a factor from ${input.min} to ${input.max}.`; return;
    }
    const gpu = target === 'gpu';
    const payload = gpu ? {target: 'gpu'} : {};
    if (!resetRequested) payload.factor = factor;
    const turn = generation;
    const failure = resetRequested ? 'Calibration could not be reset. Please try again.' : 'Calibration could not be saved. Please try again.';
    powerWritePending = true;
    syncPowerControls(panel);
    status.textContent = resetRequested ? 'Resetting…' : 'Saving…';
    try {
      const response = await fetch(resetRequested ? '/power/calibration/reset' : '/power/calibration', {method:'POST', cache:'no-store',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify(payload)});
      const result = await response.json();
      if (!response.ok || !Number.isFinite(result?.factor) || (gpu && result.target !== 'gpu')) throw new Error('unavailable');
      powerWriteVersion++;
      if (generation === turn) {
        setPowerFactor(input, result.factor);
        resetCleanPowerDraft(panel);
        status.textContent = resetRequested
          ? `Reset to ${gpu ? 'GPU' : 'processor'} default ×${result.factor.toFixed(2)}.` : `Saved: ${result.factor.toFixed(2)}`;
      }
      if (selected === 'power-meter') refresh();
    } catch (_) { if (generation === turn) status.textContent = failure; }
    finally {
      powerWritePending = false;
      const activePanel = content.querySelector('.power-meter-modal');
      if (activePanel) syncPowerControls(activePanel);
      else save.disabled = false;
    }
  }
  save.addEventListener('click', () => writeCalibration('cpu', false));
  async function refresh() {
    if (!selected || document.hidden) return;
    if (busy) { again = true; return; }
    busy = true;
    const requestGeneration = generation;
    const requestWriteVersion = powerWriteVersion;
    try {
      const response = await fetch(selected === 'internet' ? '/indicator-panels?kind=internet' : '/indicator-panels', { cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      // A pre-write Power read must not overwrite a confirmed factor.
      if (selected && requestGeneration === generation &&
          (selected !== 'power-meter' || requestWriteVersion === powerWriteVersion)) render(data);
    } catch (_) {
      if (selected && requestGeneration === generation &&
          !(selected === 'internet' && content.querySelector('.speed-test-section')) &&
          !(selected === 'power-meter' && content.querySelector('.power-meter-modal'))) content.textContent = 'Unavailable. Please try again.';
    } finally {
      busy = false;
      if (again) { again = false; if (selected) refresh(); }
    }
  }
  function close() {
    if (!selected) return;
    const id = selected;
    if (id === 'internet') speedResult = null;
    selected = null; generation++; again = false;
    modal.removeAttribute('data-power-ready'); save.disabled = powerWritePending;
    content.replaceChildren();
    if (modal.open) modal.close();
    window.CrownModalDismiss?.reset(modal);
    const current = [...document.querySelectorAll('button[data-indicator]')].find(button => button.dataset.indicator === id);
    const trigger = current || opener;
    if (trigger?.getClientRects().length) trigger.focus();
    opener = null;
  }
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-modal-dismiss]')) close();
  });
  document.addEventListener('click', event => {
    if (event.target.closest('[data-speed-test]')) { runSpeedTest(); return; }
    const internetRefresh = event.target.closest('[data-internet-refresh]');
    if (internetRefresh && selected === 'internet' && !busy) {
      internetRefresh.disabled = true;
      refresh().finally(() => { internetRefresh.disabled = false; });
      return;
    }
    const chip = event.target.closest('button[data-indicator]');
    if (!chip || !titles[chip.dataset.indicator]) return;
    selected = chip.dataset.indicator; opener = chip; generation++;
    modal.removeAttribute('data-power-ready'); save.disabled = powerWritePending;
    title.textContent = titles[selected]; content.textContent = 'Loading…';
    if (!modal.open) modal.showModal();
    refresh();
  });
  document.addEventListener('noesis:projected', () => {
    if (selected === 'internet') {
      const status = content.querySelector('[data-indicator-status]');
      if (status) for (const name of ['connected', 'disconnected', 'partial']) status.classList.toggle(name, status.textContent === name);
    } else if (selected) refresh();
  });
  document.addEventListener('noesis:admin-exit', () => { if (selected === 'power-meter') close(); });
  document.addEventListener('visibilitychange', () => { if (selected && selected !== 'internet' && !document.hidden) refresh(); });
  window.addEventListener('pagehide', close);
})();
