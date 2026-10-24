(() => {
  'use strict';
  const resolve = (state, path) => path.split('.').reduce((value, key) => value?.[key], state);
  const text = value => value == null ? '—' : String(value);
  const safeURL = value => {
    const url = String(value || '#');
    return !/[\s\x00-\x1f\\]/.test(url) && (/^https?:\/\//.test(url) || /^\/(?!\/)/.test(url) || url.startsWith('#')) ? url : '#';
  };
  // The only renderer after Maud's frame zero. It knows paths and molds, not panes.
  function project(root, state) {
    const visit = node => {
      if (node.tagName === 'TEMPLATE') return;
      if (node.hasAttribute?.('data-bind-each')) {
        const mold = node.querySelector(':scope > template');
        if (!mold) return;
        [...node.children].filter(child => child !== mold).forEach(child => child.remove());
        const rows = resolve(state, node.dataset.bindEach);
        if (Array.isArray(rows)) rows.forEach(row => {
          const fragment = mold.content.cloneNode(true);
          project(fragment, row);
          node.append(fragment);
        });
        return;
      }
      if (node.hasAttribute?.('data-bind')) node.textContent = text(resolve(state, node.dataset.bind));
      if (node.hasAttribute?.('data-bind-url')) node.setAttribute('href', safeURL(resolve(state, node.dataset.bindUrl)));
      if (node.hasAttribute?.('data-bind-show')) node.hidden = !resolve(state, node.dataset.bindShow);
      if (node.hasAttribute?.('data-bind-class')) node.setAttribute('data-state', text(resolve(state, node.dataset.bindClass)));
      if (node.hasAttribute?.('data-bind-attr')) node.dataset.bindAttr.split(',').forEach(binding => {
        const [name, path] = binding.split(':');
        const value = resolve(state, path);
        if (value == null) node.removeAttribute(name); else node.setAttribute(name, String(value));
      });
      [...(node.children || [])].forEach(visit);
    };
    [...root.children].forEach(visit);
  }

  let source = null;
  let retry = null;
  let pulling = false;
  let again = false;
  let controller = null;
  let watchdog = null;
  const connection = document.getElementById('connection-status');
  function close() {
    source?.close(); source = null;
    clearTimeout(retry); retry = null;
    clearTimeout(watchdog); watchdog = null;
    controller?.abort();
  }
  function renewWatchdog() {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      close();
      connection.textContent = 'Unavailable — stream stale';
      if (!document.hidden) retry = setTimeout(open, 2000);
    }, 10000);
  }
  async function pull() {
    if (pulling) { again = true; return; }
    pulling = true;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch('/state', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('state unavailable');
      project(document, await response.json());
      connection.textContent = 'Live';
    } catch (error) {
      if (!document.hidden) connection.textContent = 'Unavailable — state read failed';
    } finally {
      clearTimeout(timeout); pulling = false;
      if (again && !document.hidden) { again = false; pull(); }
    }
  }
  function open() {
    close();
    if (document.hidden) { connection.textContent = 'Paused'; return; }
    connection.textContent = 'Connecting…';
    source = new EventSource('/events');
    source.addEventListener('lease', renewWatchdog);
    source.addEventListener('heartbeat', renewWatchdog);
    source.addEventListener('state.changed', () => { renewWatchdog(); pull(); });
    source.addEventListener('expired', () => { close(); if (!document.hidden) open(); });
    source.onerror = () => {
      close(); connection.textContent = 'Unavailable — reconnecting';
      if (!document.hidden) retry = setTimeout(open, 2000);
    };
    renewWatchdog();
  }
  document.addEventListener('visibilitychange', open);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', open);

  const feedback = document.getElementById('action-status');
  let changing = false;
  async function change(slug, method, body) {
    if (changing) return;
    changing = true;
    const pin = document.querySelector('input[name="pin"]');
    if (pin?.value) { body.flags = { exousia: { pin: pin.value } }; pin.value = ''; }
    if (feedback) feedback.textContent = 'Sending to Caduceus…';
    try {
      const response = await fetch(`/portals/${encodeURIComponent(slug)}`, {
        method, headers: { 'content-type': 'application/json', 'x-noesis-action': '1' }, body: JSON.stringify(body),
      });
      const receipt = await response.json();
      const signal = receipt.firstMissingSignal || receipt.first_missing_signal || receipt.signal || receipt.error;
      if (!response.ok || receipt.ok === false || receipt.converged === false) throw new Error(signal || 'Caduceus unavailable');
      if (feedback) feedback.textContent = method === 'DELETE' ? 'Portal removed.' : 'Portal saved.';
      // The next collector read owns the tile; never optimistically add/remove DOM here.
    } catch (error) {
      if (feedback) feedback.textContent = `Unavailable — ${error.message}`;
    } finally { changing = false; }
  }
  document.addEventListener('submit', event => {
    const form = event.target.closest('[data-portal-add]');
    if (!form) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    change(String(data.get('slug')), 'PUT', {
      slug: data.get('slug'), title: data.get('title'), kind: data.get('kind'), url: data.get('url'),
      port: data.get('port') ? Number(data.get('port')) : null, health: data.get('health') || null,
    });
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-portal-remove]');
    if (button && confirm('Remove this portal?')) change(button.dataset.slug, 'DELETE', {});
  });
  open();
})();
