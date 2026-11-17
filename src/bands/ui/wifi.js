(() => {
  'use strict';
  const app = document.querySelector('.app');
  const button = document.querySelector('[data-tab-scope="admin"] [data-tab-id="wifi"]');
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="wifi"]');
  const template = panel.querySelector('[data-wifi-row]');
  const rows = panel.querySelector('[data-wifi-rows]');
  const feedback = panel.querySelector('[data-wifi-feedback]');
  const admin = () => app.dataset.adminMode === 'true';
  const active = () => admin() && panel.classList.contains('active');
  let epoch = 0, busy = false;

  function disabled(value) {
    rows.querySelectorAll('[data-wifi-switch]').forEach(toggle => {
      toggle.disabled = value;
      toggle.closest('.ui-switch').classList.toggle('ui-switch--disabled', value);
    });
  }
  function draw(radios) {
    rows.replaceChildren();
    radios.forEach(radio => {
      const row = template.content.cloneNode(true);
      const toggle = row.querySelector('[data-wifi-switch]');
      row.querySelector('.ui-switch__label').textContent = radio.device === null
        ? 'Wi-Fi radio' : radio.product ? `${radio.product} (${radio.device})` : radio.device;
      toggle.checked = radio.enabled;
      // The device belongs to this row, not to an index in the latest reply.
      toggle.addEventListener('change', () => change(toggle, radio));
      rows.append(row);
    });
  }
  async function refresh() {
    const turn = ++epoch;
    disabled(true);
    try {
      const response = await fetch('/wifi/radio', {cache:'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const value = await response.json();
      if (typeof value.present !== 'boolean' || typeof value.enabled !== 'boolean') throw new Error('invalid');
      const hasRadios = Array.isArray(value.radios);
      const radios = hasRadios ? value.radios : [{device:null, product:null, enabled:value.enabled}];
      if (radios.some(radio => !radio || typeof radio.enabled !== 'boolean' ||
          (hasRadios && (typeof radio.device !== 'string' || !radio.device)))) throw new Error('invalid');
      if (turn !== epoch || !admin()) return 'stale';
      const present = value.present && radios.length > 0;
      button.hidden = !present;
      draw(present ? radios : []);
      disabled(busy);
      if (!present && active()) document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]').click();
      return present ? 'present' : 'absent';
    } catch (_) {
      if (turn !== epoch || !admin()) return 'stale';
      button.hidden = true;
      disabled(true);
      feedback.textContent = 'Wi-Fi is unavailable. Please try again.';
      if (active()) document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]').click();
      return 'failed';
    }
  }
  async function change(toggle, radio) {
    if (!active() || busy) { toggle.checked = radio.enabled; return; }
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) { toggle.checked = radio.enabled; return; }
    const body = {enabled:toggle.checked};
    if (radio.device !== null) body.device = radio.device;
    ++epoch;
    busy = true; disabled(true); feedback.textContent = 'Working…';
    let message = '';
    try {
      const response = await fetch('/wifi/radio', {method:'POST', cache:'no-store',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance},
        body:JSON.stringify(body)});
      const value = await response.json();
      if (!response.ok || value.ok === false || value.converged === false) message = 'Wi-Fi could not be changed. Please try again.';
    } catch (_) { message = 'Wi-Fi could not be changed. Please try again.'; }
    toggle.checked = radio.enabled;
    if (admin()) {
      const result = await refresh();
      busy = false;
      if (admin() && result === 'present') disabled(false);
      if (admin() && message) {
        feedback.textContent = result === 'failed' ? `${message} ${feedback.textContent}` : message;
      } else if (admin() && result === 'present') {
        feedback.textContent = '';
      }
    } else {
      busy = false;
    }
  }
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope === 'admin' && event.detail.id === 'wifi' && active()) { feedback.textContent = ''; refresh(); }
  });
  new MutationObserver(() => {
    if (admin()) { button.hidden = true; refresh(); }
    else { epoch++; button.hidden = true; disabled(true); }
  }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', () => { epoch++; });
})();
