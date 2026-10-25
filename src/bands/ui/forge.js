(() => {
  'use strict';
  // Intent only. Posture belongs to the living document and its one projector.
  const form = document.querySelector('[data-forge-token]');
  if (!form) return;
  const input = form.querySelector('input[name="token"]');
  const button = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector('[data-forge-feedback]');
  let changing = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const body = { token: input.value };
    input.value = '';
    if (changing) return;
    changing = true;
    button.disabled = true;
    const pin = document.querySelector('input[name="pin"]');
    if (pin?.value) { body.flags = { exousia: { pin: pin.value } }; pin.value = ''; }
    feedback.textContent = 'Sending to Caduceus…';
    try {
      const sending = fetch('/thyrsus/forge-token', {
        method: 'POST', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-noesis-action': '1' },
        body: JSON.stringify(body),
      });
      body.token = '';
      if (body.flags) delete body.flags;
      const response = await sending;
      const receipt = await response.json();
      feedback.textContent = response.ok && receipt.ok === true
        ? 'Token saved.' : `Unavailable — ${receipt.firstMissingSignal || 'Caduceus unavailable'}`;
    } catch (_) {
      feedback.textContent = 'Unavailable — Caduceus request failed';
    } finally {
      body.token = '';
      input.value = '';
      changing = false;
      button.disabled = false;
    }
  });
})();
