(() => {
  'use strict';
  const form = document.querySelector('[data-dashboard-login]');
  if (!form) return;
  const input = form.querySelector('input[name="password"]');
  const button = form.querySelector('button');
  const feedback = form.querySelector('[data-dashboard-feedback]');
  let changing = false;
  function refusal(signal, status) {
    if (status === 401 || status === 403) return 'Enter Admin Mode and try again.';
    if (typeof signal === 'string' && /password.*(invalid|length|short|long|printable|required)/i.test(signal))
      return 'Use 12 to 256 printable characters for the password.';
    if (signal === 'caduceus-unreachable') return 'The dashboard service is unavailable. Please try again.';
    return 'Your password could not be set. Please try again.';
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const body = { password: input.value };
    input.value = '';
    if (changing) { body.password = ''; return; }
    const attendanceHeaders = window.noesisAttendanceHeaders();
    if (!attendanceHeaders) { body.password = ''; form.dataset.state = 'error'; feedback.textContent = 'Enter Admin Mode and try again.'; return; }
    changing = true;
    const posture = form.dataset.state === 'ok' ? 'ok' : 'unset';
    form.dataset.state = 'saving';
    button.disabled = true;
    feedback.textContent = 'Setting your password…';
    try {
      const sending = fetch('/hermes/dashboard-login', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1', ...attendanceHeaders },
        body: JSON.stringify(body),
      });
      body.password = '';
      const response = await sending;
      const receipt = await response.json();
      form.dataset.state = response.ok && receipt.ok === true && receipt.restarted === true ? posture : 'error';
      feedback.textContent = response.ok && receipt.ok === true && receipt.restarted === true
        ? 'Password set. The dashboard restarted; sign in again.' : refusal(receipt.firstMissingSignal, response.status);
    } catch (_) {
      form.dataset.state = 'error';
      feedback.textContent = 'Your password could not be set. Please try again.';
    } finally {
      body.password = '';
      input.value = '';
      changing = false;
      button.disabled = false;
    }
  });
})();
