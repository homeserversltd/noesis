(() => {
  const form = document.querySelector('[data-vault-form]');
  if (!form) return;
  const field = form.querySelector('#vault-password');
  // The kit's submit button omits type; make its native default explicit for the selector.
  form.querySelector('[data-vault-submit]').type = 'submit';
  const button = form.querySelector('button[type="submit"]');
  const result = document.querySelector('[data-vault-result]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled || !field.value) return;
    const body = JSON.stringify({ password: field.value });
    field.value = '';
    button.disabled = true;
    result.textContent = 'Unlocking vault…';
    try {
      const response = await fetch('/api/v1/storage/vault/unlock', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Noesis-Action': '1' },
        cache: 'no-store', body
      });
      const reply = await response.json();
      if (!response.ok || reply.success !== true) {
        result.textContent = reply.message || reply.firstMissingSignal || reply.signal || 'Vault unlock failed.';
        return;
      }
      window.location.replace('/');
    } catch (_) {
      result.textContent = 'Vault unlock could not be completed.';
    } finally {
      field.value = '';
      button.disabled = false;
    }
  });
})();
