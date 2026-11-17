(() => {
  'use strict';
  const modal = document.querySelector('[data-indicator-modal-backdrop]');
  if (!modal) return;
  const title = modal.querySelector('[data-indicator-title]');
  const content = modal.querySelector('[data-indicator-content]');
  const closeButton = modal.querySelector('[data-indicator-close]');
  const titles = { internet: 'Internet Status', services: 'Services Status', 'power-meter': 'Power Consumption', tailscale: 'Tailscale', openvpn: 'VPN' };
  let selected = null, opener = null, generation = 0, busy = false, again = false;
  let speedRunning = false, speedResult = null;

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
        data.services.rows.forEach(row => list.append(element('li', '', `${row.name}: ${row.status}`)));
        body.append(list);
      }
    } else if (selected === 'power-meter') {
      body = element('div', 'power-meter-modal');
      const display = element('div', 'power-usage-display');
      const value = element('div', 'power-value');
      const reading = number => typeof number === 'number' && Number.isFinite(number) ? number.toFixed(1) : '—';
      value.append(element('span', 'power-value-number', reading(data.power.watts)), element('span', 'power-value-unit', ' W'));
      display.append(value); body.append(display);
      const history = element('div', 'power-history-section');
      const averages = element('div', 'power-averages');
      [[5, 'average5'], [30, 'average30'], [60, 'average60']].forEach(([seconds, key]) => {
        const row = element('div', 'power-average-row');
        row.append(element('div', 'power-average-label', `${seconds} second average`), element('div', 'power-average-value', `${reading(data.power[key])} W`));
        averages.append(row);
      });
      history.append(averages); body.append(history);
    } else {
      body = element('div', 'status-section');
      body.append(element('p', 'status-text', data[selected]?.status || 'Unavailable'));
    }
    content.replaceChildren(body);
    if (selected === 'internet') drawSpeed();
  }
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
      if (selected && requestGeneration === generation && !(selected === 'internet' && content.querySelector('.speed-test-section'))) content.textContent = 'Unavailable. Please try again.';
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
