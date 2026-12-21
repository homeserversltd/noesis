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
      const next = await fetch('/stage', { cache: 'no-store' });
      if (!next.ok) throw new Error('stage-unavailable');
      const doc = new DOMParser().parseFromString(await next.text(), 'text/html');
      if (doc.querySelector('[data-face-stage="vault"]')) {
        result.textContent = 'Vault remains locked.';
        return;
      }
      for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
        if (!document.querySelector(`link[href="${link.getAttribute('href')}"]`)) document.head.append(link);
      }
      document.body.replaceWith(doc.body);
      if (reply.warning) {
        const warning = document.createElement('p');
        warning.setAttribute('role', 'status');
        warning.textContent = reply.warning;
        document.querySelector('main')?.prepend(warning);
      }
      const script = document.createElement('script');
      script.src = '/static/app.js';
      document.body.append(script);
    } catch (_) {
      result.textContent = 'Vault unlock could not be completed.';
    } finally {
      field.value = '';
      button.disabled = false;
    }
  });
})();
