(() => {
  'use strict';
  const form = document.querySelector('[data-woodpecker-token]');
  if (!form) return;
  const input = form.querySelector('input[name="token"]');
  const button = form.querySelector('button');
  const feedback = form.querySelector('[data-woodpecker-feedback]');
  let changing = false;
  let posture = form.dataset.state;
  document.addEventListener('noesis:projected', () => {
    posture = form.dataset.tokenPresent === 'true' && form.dataset.unitActive === 'true' ? 'ok' : 'unset';
    if (!changing && form.dataset.state !== 'error') form.dataset.state = posture;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const body = { token: input.value };
    input.value = '';
    if (changing) { body.token = ''; return; }
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!attendanceHeaders) { body.token = ''; form.dataset.state = 'error'; feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    changing = true;
    form.dataset.state = 'saving';
    button.disabled = true;
    feedback.textContent = 'Saving your token…';
    try {
      const sending = fetch('/woodpecker/agent-token', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...attendanceHeaders },
        body: JSON.stringify(body),
      });
      body.token = '';
      const response = await sending;
      const receipt = await response.json();
      form.dataset.state = response.ok && receipt.ok === true && receipt.restarted === true ? posture : 'error';
      feedback.textContent = response.ok && receipt.ok === true && receipt.restarted === true
        ? "Token saved. The agent is joining your HomeServer's Woodpecker."
        : response.status === 401 || response.status === 403
          ? 'Enter Admin Mode and try again.' : 'Your token could not be set. Please try again.';
    } catch (_) {
      form.dataset.state = 'error';
      feedback.textContent = 'Your token could not be set. Please try again.';
    } finally {
      body.token = '';
      input.value = '';
      changing = false;
      button.disabled = false;
    }
  });
})();
