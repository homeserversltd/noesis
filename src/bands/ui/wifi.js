(() => {
  'use strict';
  const app = document.querySelector('.app');
  const button = document.querySelector('[data-tab-scope="admin"] [data-tab-id="wifi"]');
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="wifi"]');
  const toggle = panel.querySelector('[data-wifi-switch]');
  const feedback = panel.querySelector('[data-wifi-feedback]');
  const admin = () => app.dataset.adminMode === 'true';
  let epoch = 0, lastEnabled = null, busy = false;
  const disabled = value => { toggle.disabled = value; toggle.closest('.ui-switch').classList.toggle('ui-switch--disabled', value); };

  const active = () => admin() && panel.classList.contains('active');
  async function refresh() {
    const turn = ++epoch;
    disabled(true);
    try {
      const response = await fetch('/wifi/radio', {cache:'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const value = await response.json();
      if (typeof value.present !== 'boolean' || typeof value.enabled !== 'boolean') throw new Error('invalid');
      if (turn !== epoch || !admin()) return;
      button.hidden = !value.present;
      lastEnabled = value.present ? value.enabled : null;
      if (value.present) toggle.checked = value.enabled;
      disabled(!value.present || busy);
      if (!value.present && active()) document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]').click();
    } catch (_) {
      if (turn !== epoch || !admin()) return;
      button.hidden = true;
      disabled(true);
      if (lastEnabled !== null) toggle.checked = lastEnabled;
      feedback.textContent = 'Wi-Fi is unavailable. Please try again.';
      if (active()) document.querySelector('[data-tab-scope="admin"] [data-tab-id="system"]').click();
    }
  }
  async function change() {
    if (!active() || busy || lastEnabled === null) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) { toggle.checked = lastEnabled; return; }
    const requested = toggle.checked, previous = lastEnabled;
    busy = true; disabled(true); feedback.textContent = 'Working…';
    let message = '';
    try {
      const response = await fetch('/wifi/radio', {method:'POST', cache:'no-store',
        headers:{'content-type':'application/json', 'x-noesis-action':'1', ...attendance},
        body:JSON.stringify({enabled:requested})});
      const value = await response.json();
      if (!response.ok || value.ok === false || value.converged === false) message = 'Wi-Fi could not be changed. Please try again.';
    } catch (_) { message = 'Wi-Fi could not be changed. Please try again.'; }
    toggle.checked = previous;
    busy = false;
    if (admin()) {
      await refresh();
      if (admin() && (message || !button.hidden)) feedback.textContent = message;
    }
  }
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope === 'admin' && event.detail.id === 'wifi' && active()) { feedback.textContent = ''; refresh(); }
  });
  toggle.addEventListener('change', change);

  new MutationObserver(() => {
    if (admin()) { button.hidden = true; lastEnabled = null; refresh(); }
    else { epoch++; button.hidden = true; lastEnabled = null; disabled(true); }
  }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', () => { epoch++; });
})();
