(() => {
  'use strict';
  const modal = document.querySelector('[data-indicator-modal-backdrop]');
  if (!modal) return;
  const title = modal.querySelector('[data-indicator-title]');
  const content = modal.querySelector('[data-indicator-content]');
  const closeButton = modal.querySelector('[data-indicator-close]');
  const save = modal.querySelector('[data-power-save]');
  const titles = { internet: 'Internet Status', services: 'Services Status', 'power-meter': 'Power Consumption', tailscale: 'Tailscale', openvpn: 'VPN' };
  let selected = null, opener = null, generation = 0, busy = false, again = false;
  let speedRunning = false, speedResult = null;
  function setPowerRange(input, power) {
    if (typeof power.minimum === 'number' && typeof power.maximum === 'number') {
      input.min = power.minimum; input.max = power.maximum;
    } else {
      input.removeAttribute('min'); input.removeAttribute('max');
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function drawSpeed() {
    const section = content.querySelector('.speed-test-section');
    if (!section) return;
    const button = element('button', '', speedRunning ? 'Running Speed Test...' : 'Run Speed Test');
    button.type = 'button'; button.dataset.speedTest = ''; button.disabled = speedRunning;
    section.replaceChildren(button);
    if (typeof speedResult === 'string') section.append(element('p', '', speedResult));
    else if (speedResult) {
      section.append(element('p', '', `Download: ${speedResult.download} Mbps`),
        element('p', '', `Upload: ${speedResult.upload} Mbps`),
        element('p', '', `Latency: ${speedResult.latency} ms`));
    }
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
  function render(data) {
    let body;
    if (selected === 'internet') {
      body = element('div', 'internet-status-modal');
      const section = element('div', 'status-section');
      const word = data.internet.status || 'Unavailable';
      const css = ['connected', 'disconnected', 'partial'].includes(word) ? ` ${word}` : '';
      section.append(element('p', `status-text${css}`, word));
      if (data.internet.signal) section.append(element('p', '', data.internet.signal));
      body.append(section);
      const speed = element('div', 'speed-test-section');
      speed.setAttribute('data-admin-only', '');
      body.append(speed);
    } else if (selected === 'services') {
      body = element('div', 'services-status-modal');
      if (!data.services.rows.length) body.append(element('p', '', 'No services on this box.'));
      else {
        const list = element('ul', 'service-status-list');
        data.services.rows.forEach(row => {
          const state = ['up', 'down', 'partial', 'unknown'].includes(row.status) ? row.status : 'unknown';
          const description = typeof row.description === 'string' && row.description.length ? row.description : null;
          const item = element('li', `service-status-item ${state}`);
          item.setAttribute('aria-label', `${row.name}${description ? `, ${description}` : ''}: ${state}`);
          const content = element('div', 'service-item-content');
          if (description) content.append(element('span', 'service-description', description));
          content.append(element('span', 'service-name', row.name));
          item.append(content);
          list.append(item);
        });
        body.append(list);
      }
    } else if (selected === 'power-meter') {
      const existing = content.querySelector('.power-meter-modal');
      const reading = number => typeof number === 'number' && Number.isFinite(number) ? number.toFixed(1) : '—';
      const suffix = data.power.factor === 1 ? '' : ` ×${data.power.factor.toFixed(2)}`;
      if (existing) {
        existing.querySelector('.power-value-number').textContent = reading(data.power.watts);
        existing.querySelector('.power-value-unit').textContent = ` W${suffix}`;
        existing.querySelectorAll('[data-power-average]').forEach(node => { node.textContent = `${reading(data.power[node.dataset.powerAverage])} W`; });
        const input = existing.querySelector('[data-power-factor]');
        setPowerRange(input, data.power);
        if (input.dataset.dirty !== 'true' && document.activeElement !== input) input.value = data.power.factor;
        return;
      }
      body = element('div', 'power-meter-modal');
      const display = element('div', 'power-usage-display');
      const value = element('div', 'power-value');
      value.append(element('span', 'power-value-number', reading(data.power.watts)), element('span', 'power-value-unit', ` W${suffix}`));
      display.append(value); body.append(display);
      const history = element('div', 'power-history-section');
      const averages = element('div', 'power-averages');
      [[5, 'average5'], [30, 'average30'], [60, 'average60']].forEach(([seconds, key]) => {
        const row = element('div', 'power-average-row');
        const average = element('div', 'power-average-value', `${reading(data.power[key])} W`);
        average.dataset.powerAverage = key;
        row.append(element('div', 'power-average-label', `${seconds} second average`), average);
        averages.append(row);
      });
      history.append(averages); body.append(history);
      const controls = element('div', 'power-calibration');
      controls.dataset.adminOnly = '';
      const label = element('label', '', 'Calibration factor ');
      const input = element('input');
      input.type = 'number'; input.step = '0.01'; setPowerRange(input, data.power);
      input.value = data.power.factor; input.dataset.powerFactor = '';
      input.addEventListener('input', () => { input.dataset.dirty = 'true'; });
      label.append(input);
      const status = element('p', '', ''); status.setAttribute('role', 'status');
      status.dataset.powerStatus = '';
      controls.append(label, status); body.append(controls);
    } else {
      body = element('div', 'status-section');
      body.append(element('p', 'status-text', data[selected]?.status || 'Unavailable'));
    }
    content.replaceChildren(body);
    if (selected === 'power-meter') modal.setAttribute('data-power-ready', '');
    if (selected === 'internet') drawSpeed();
  }
  save.addEventListener('click', async () => {
    if (selected !== 'power-meter' || document.querySelector('.app')?.dataset.adminMode !== 'true') return;
    const input = content.querySelector('[data-power-factor]');
    const status = content.querySelector('[data-power-status]');
    const attendance = window.noesisAttendanceHeaders();
    if (!input || !status || attendance === null || save.disabled) return;
    const factor = input.valueAsNumber;
    if (input.hasAttribute('min') && input.hasAttribute('max') &&
        (!Number.isFinite(factor) || factor < Number(input.min) || factor > Number(input.max) || !input.validity.valid)) {
      status.textContent = `Enter a factor from ${input.min} to ${input.max}.`; return;
    }
    const turn = generation;
    save.disabled = true; input.disabled = true; status.textContent = 'Saving…';
    try {
      const response = await fetch('/power/calibration', {method:'POST', cache:'no-store',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance}, body:JSON.stringify({factor})});
      const result = await response.json();
      if (!response.ok || typeof result.factor !== 'number') throw new Error('unavailable');
      if (generation !== turn) return;
      input.value = result.factor; input.dataset.dirty = 'false';
      status.textContent = `Saved: ${result.factor.toFixed(2)}`;
      refresh();
    } catch (_) { if (generation === turn) status.textContent = 'Calibration could not be saved. Please try again.'; }
    finally { if (generation === turn) { save.disabled = false; input.disabled = false; } }
  });
  async function refresh() {
    if (!selected || document.hidden) return;
    if (busy) { again = true; return; }
    busy = true;
    const requestGeneration = generation;
    try {
      const response = await fetch('/indicator-panels', { cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      if (selected && requestGeneration === generation) render(data);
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
    modal.removeAttribute('data-power-ready'); save.disabled = false;
    modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true');
    content.replaceChildren();
    const current = [...document.querySelectorAll('button[data-indicator]')].find(button => button.dataset.indicator === id);
    (current || opener)?.focus();
    opener = null;
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-indicator-close]')) { close(); return; }
    if (event.target.closest('[data-speed-test]')) { runSpeedTest(); return; }
    const chip = event.target.closest('button[data-indicator]');
    if (!chip || !titles[chip.dataset.indicator]) return;
    selected = chip.dataset.indicator; opener = chip; generation++;
    modal.removeAttribute('data-power-ready'); save.disabled = false;
    title.textContent = titles[selected]; content.textContent = 'Loading…';
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    closeButton.focus(); refresh();
  });
  // The face's existing overlay family sends Escape and backdrop presses to
  // this modal's data-modal-close button. Projected events follow its poll.
  document.addEventListener('noesis:projected', () => { if (selected) refresh(); });
  document.addEventListener('visibilitychange', () => { if (selected && !document.hidden) refresh(); });
  window.addEventListener('pagehide', close);
})();
