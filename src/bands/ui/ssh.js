(() => {
  'use strict';
  const app = document.querySelector('.app');
  const panel = document.querySelector('[data-tab-scope="admin"] [data-tab-panel="system"]');
  const {attendedPost, disableSwitch} = window.noesisClient;
  const settings = [['service', 'SSH Service'], ['password', 'SSH Password Auth']].map(([key, label]) => ({
    key, label, toggle: panel.querySelector(`[data-ssh-${key}-switch]`),
    feedback: panel.querySelector(`[data-ssh-${key}-feedback]`), known: null,
  }));
  const active = () => !hidden && app.dataset.adminMode === 'true';
  const disableAll = () => settings.forEach(({toggle}) => disableSwitch(toggle, true));
  let epoch = 0, saving = false, hidden = false;

  async function status(response) {
    if (!response.ok) throw new Error('unavailable');
    const state = await response.json();
    if (state.ok !== true || !settings.every(({key}) => state[key] === null || typeof state[key] === 'boolean')) {
      throw new Error('invalid');
    }
    return state;
  }

  function project(state) {
    for (const setting of settings) {
      const {key, toggle, feedback, label} = setting;
      setting.known = state?.[key] ?? null;
      if (setting.known !== null) toggle.checked = setting.known;
      disableSwitch(toggle, setting.known === null);
      feedback.textContent = setting.known === null ? `${label} status is unavailable. Please try again.` : '';
    }
  }

  async function read() {
    return fetch('/ssh/status', {cache: 'no-store'}).then(status).catch(() => null);
  }

  async function refresh() {
    if (!active() || saving) return;
    const turn = ++epoch;
    disableAll();
    const state = await read();
    if (turn === epoch && active()) project(state);
  }

  async function change(setting) {
    const {key, label, toggle, feedback, known} = setting;
    const requested = toggle.checked;
    toggle.checked = known === true;
    if (!active() || saving || toggle.disabled || known === null || requested === known) return;
    const turn = ++epoch;
    // Service operations can also change the password setting. Serialize both controls.
    saving = true;
    disableAll();
    feedback.textContent = 'Saving…';
    let state = null;
    try {
      state = await status(await attendedPost(`/ssh/${key}`, {enabled: requested}));
    } catch (_) { /* Read both controls again even if the change was not confirmed. */ }
    const confirmed = state?.[key] === requested;
    if (!state && turn === epoch && active()) state = await read();
    saving = false;
    if (!active()) return;
    if (turn !== epoch) { void refresh(); return; }
    project(state);
    const message = confirmed ? `${label} is now ${requested ? 'on' : 'off'}.` : `Could not confirm the ${label} change.`;
    if (!confirmed) feedback.textContent = [message, feedback.textContent].filter(Boolean).join(' ');
    window.showNoesisToast(message, confirmed ? 'success' : 'error');
  }

  function reset() {
    ++epoch;
    disableAll();
    for (const setting of settings) {
      setting.known = null;
      setting.toggle.checked = false;
      setting.feedback.textContent = '';
    }
  }

  for (const setting of settings) setting.toggle.addEventListener('change', () => { void change(setting); });
  document.addEventListener('noesis:subtab', event => {
    if (event.detail.scope === 'admin' && event.detail.id === 'system') void refresh();
  });
  document.addEventListener('noesis:admin-enter', () => { void refresh(); });
  document.addEventListener('noesis:admin-exit', reset);
  window.addEventListener('pagehide', () => { hidden = true; reset(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { hidden = false; void refresh(); }
  });
})();
