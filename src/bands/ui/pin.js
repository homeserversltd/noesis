(() => {
  'use strict';
  const app = document.querySelector('.app');
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="system"]');
  const toggle = panel.querySelector('[data-pin-switch]');
  const feedback = panel.querySelector('[data-pin-feedback]');
  const admin = () => app.dataset.adminMode === 'true';
  let epoch = 0, busy = false, known = null;

  function disabled(value) {
    toggle.disabled = value;
    toggle.closest('.ui-switch').classList.toggle('ui-switch--disabled', value);
  }
  async function refresh() {
    const turn = ++epoch;
    disabled(true);
    try {
      const response = await fetch('/admin/entry', {cache:'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const value = await response.json();
      if (typeof value.pin_required !== 'boolean') throw new Error('invalid');
      if (turn !== epoch || !admin()) return 'stale';
      known = value.pin_required;
      toggle.checked = known;
      disabled(busy);
      return 'ready';
    } catch (_) {
      if (turn !== epoch || !admin()) return 'stale';
      toggle.checked = known === true;
      known = null;
      disabled(true);
      feedback.textContent = 'The PIN setting is unavailable. Please try again.';
      return 'failed';
    }
  }
  async function change() {
    const requested = toggle.checked;
    toggle.checked = known === true;
    if (!admin() || busy || known === null || requested === known) return;
    busy = true; disabled(true); feedback.textContent = '';
    if (requested && !window.noesisAttendanceHeaders()?.['x-caduceus-attendance']) {
      const opened = await window.noesisRequestAttendance();
      if (!opened || !admin()) { busy = false; if (admin() && known !== null) disabled(false); return; }
    }
    const headers = window.noesisAttendanceHeaders();
    if (headers === null) { busy = false; return; }
    ++epoch;
    feedback.textContent = 'Working…';
    let failed = false;
    try {
      const requestBody = JSON.stringify({pin_required:requested});
      const response = await window.noesisFetchAttended('/pin/required', () => {
        const freshAttendance = window.noesisAttendanceHeaders();
        if (freshAttendance === null) throw new Error('admin ended');
        return {method:'POST', cache:'no-store',
          headers:{'content-type':'application/json', 'x-noesis-action':'1', ...freshAttendance}, body:requestBody};
      });
      const value = await response.json();
      failed = !response.ok || value.ok === false || value.converged === false;
    } catch (_) { failed = true; }
    if (admin()) {
      const result = await refresh();
      busy = false;
      if (admin() && result === 'ready') disabled(false);
      if (admin() && failed) feedback.textContent = 'The PIN setting could not be changed. Please try again.' +
        (result === 'failed' ? ' The PIN setting is unavailable. Please try again.' : '');
      else if (admin() && result === 'ready') feedback.textContent = '';
    } else { busy = false; }
  }
  toggle.addEventListener('change', change);
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope === 'admin' && event.detail.id === 'system' && admin()) { feedback.textContent = ''; refresh(); }
  });
  new MutationObserver(() => {
    if (admin()) { feedback.textContent = ''; refresh(); }
    else { epoch++; known = null; toggle.checked = false; disabled(true); feedback.textContent = ''; }
  }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', () => { epoch++; });
})();
