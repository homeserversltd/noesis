(() => {
  'use strict';
  // Intent only. Posture belongs to the living document and its one projector.
  const form = document.querySelector('[data-forge-token]');
  if (!form) return;
  const input = form.querySelector('input[name="token"]');
  const button = form.querySelector('button');
  const feedback = form.querySelector('[data-forge-feedback]');
  let changing = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const body = { token: input.value };
    input.value = '';
    if (changing) return;
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!attendanceHeaders) { body.token = ''; feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    changing = true;
    button.disabled = true;
    feedback.textContent = 'Saving your token…';
    try {
      const sending = fetch('/thyrsus/forge-token', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...attendanceHeaders },
        body: JSON.stringify(body),
      });
      body.token = '';
      const response = await sending;
      const receipt = await response.json();
      feedback.textContent = response.ok && receipt.ok === true
        ? 'Token saved.' : 'Your token could not be saved. Please try again.';
    } catch (_) {
      feedback.textContent = 'Your token could not be saved. Please try again.';
    } finally {
      body.token = '';
      input.value = '';
      changing = false;
      button.disabled = false;
    }
  });
})();
