(() => {
  'use strict';
  const app = document.querySelector('.app'), controls = document.querySelector('[data-bluetooth-controls]');
  const rows = controls.querySelector('[data-bluetooth-rows]'), feedback = controls.querySelector('[data-bluetooth-feedback]');
  const template = controls.querySelector('template[data-bluetooth-row]');
  const admin = () => app.dataset.adminMode === 'true';
  let epoch = 0, busy = false;
  async function refresh() {
    const turn = ++epoch, headers = window.noesisAttendanceHeaders();
    if (headers === null) return;
    try {
      const response = await fetch('/bluetooth/radio', {cache:'no-store', headers}), value = await response.json();
      if (!response.ok || value?.present !== true || typeof value.enabled !== 'boolean') throw new Error('absent');
      if (turn !== epoch || !admin()) return;
      const radios = Array.isArray(value.radios) ? value.radios : [{device:null, enabled:value.enabled}];
      controls.hidden = !radios.length; rows.replaceChildren();
      for (const radio of radios) {
        if (typeof radio?.enabled !== 'boolean') continue;
        const row = template.content.cloneNode(true), toggle = row.querySelector('[data-bluetooth-switch]');
        const label = row.querySelector('.ui-switch__label');
        label.textContent = radios.length > 1 && radio.device ? `Bluetooth (${radio.device})` : 'Bluetooth';
        const device = radio.device || (radios.length === 1 ? value.device : null);
        if (device) toggle.closest('.ui-switch').title = device;
        toggle.checked = radio.enabled; toggle.disabled = busy; toggle.closest('.ui-switch').classList.toggle('ui-switch--disabled', busy);
        toggle.addEventListener('change', async () => {
          const enabled = toggle.checked; toggle.checked = radio.enabled;
          const attendance = window.noesisAttendanceHeaders();
          if (busy || attendance === null) return;
          busy = true; toggle.disabled = true; const generation = epoch;
          const body = {enabled}; if (typeof radio.device === 'string' && radio.device) body.device = radio.device;
          let failed = false;
          try {
            const requestBody = JSON.stringify(body);
            const response = await window.noesisFetchAttended('/bluetooth/radio', () => {
              const freshAttendance = window.noesisAttendanceHeaders();
              if (freshAttendance === null) throw new Error('admin ended');
              return {method:'POST', cache:'no-store', headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
            });
            const value = await response.json(); if (!response.ok || value.ok === false || value.converged === false) failed = true;
          } catch (_) { failed = true; }
          busy = false;
          if (admin() && generation === epoch) { await refresh(); feedback.textContent = failed ? 'Bluetooth could not be changed.' : ''; }
        });
        rows.append(row);
      }
    } catch (_) { if (turn === epoch) { controls.hidden = true; rows.replaceChildren(); } }
  }
  document.addEventListener('noesis:subtab', event => { if (event.detail.scope === 'admin' && event.detail.id === 'system' && admin()) void refresh(); });
  new MutationObserver(() => { if (admin()) void refresh(); else { ++epoch; controls.hidden = true; rows.replaceChildren(); feedback.textContent = ''; } }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', () => { ++epoch; controls.hidden = true; });
})();
