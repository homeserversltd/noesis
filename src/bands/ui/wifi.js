(() => {
  'use strict';
  const app = document.querySelector('.app');
  const button = document.querySelector('[data-wifi-open]');
  const modal = document.querySelector('[data-wifi-modal]');
  const toggle = modal.querySelector('[data-wifi-switch]');
  const feedback = modal.querySelector('[data-wifi-feedback]');
  const admin = () => app.dataset.adminMode === 'true';
  let epoch = 0, lastEnabled = null, busy = false;

  function close() { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); }
  async function refresh() {
    const turn = ++epoch;
    toggle.disabled = true;
    try {
      const response = await fetch('/wifi/radio', {cache:'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const value = await response.json();
      if (typeof value.present !== 'boolean' || typeof value.enabled !== 'boolean') throw new Error('invalid');
      if (turn !== epoch || !admin()) return;
      button.hidden = !value.present;
      lastEnabled = value.present ? value.enabled : null;
      if (value.present) toggle.checked = value.enabled;
      toggle.disabled = !value.present || busy;
      if (!value.present) close();
    } catch (_) {
      if (turn !== epoch || !admin()) return;
      button.hidden = true;
      toggle.disabled = true;
      if (lastEnabled !== null) toggle.checked = lastEnabled;
      feedback.textContent = 'Wi-Fi is unavailable. Please try again.';
    }
  }
  async function change() {
    if (!admin() || !modal.classList.contains('open') || busy || lastEnabled === null) return;
    const attendance = window.noesisAttendanceHeaders();
    if (attendance === null) { toggle.checked = lastEnabled; return; }
    const requested = toggle.checked, previous = lastEnabled;
    busy = true; toggle.disabled = true; feedback.textContent = 'Working…';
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
  document.addEventListener('click', event => {
    if (event.target.closest('[data-wifi-open]')) {
      if (!admin() || button.hidden) return;
      modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
      feedback.textContent = ''; refresh();
    } else if (event.target.closest('[data-wifi-close]') || event.target === modal) close();
  });
  toggle.addEventListener('change', change);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  new MutationObserver(() => {
    if (admin()) { button.hidden = true; lastEnabled = null; refresh(); }
    else { epoch++; button.hidden = true; lastEnabled = null; toggle.disabled = true; close(); }
  }).observe(app, {attributes:true, attributeFilter:['data-admin-mode']});
  window.addEventListener('pagehide', () => { epoch++; close(); });
})();
