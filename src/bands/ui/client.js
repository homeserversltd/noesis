(() => {
  'use strict';

  function scrubPayload(value) {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (value[key] && typeof value[key] === 'object') scrubPayload(value[key]);
      else value[key] = '';
    }
  }

  async function attendedPost(path, payload, {redirect} = {}) {
    let body;
    try {
      body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      // Rebuild the headers on a lapse retry; the serialized payload stays fixed.
      return await window.noesisFetchAttended(path, () => {
        const attendance = window.noesisAttendanceHeaders();
        if (attendance === null) throw new Error('admin ended');
        return {method: 'POST', cache: 'no-store', redirect, body,
          headers: {'content-type': 'application/json', 'x-noesis-action': '1', 'x-noesis-admin-mode': '1', ...attendance}};
      });
    } finally {
      body = undefined;
      scrubPayload(payload);
    }
  }

  async function attendedReceipt(path, payload) {
    const response = await attendedPost(path, payload);
    const receipt = await response.json().catch(() => null);
    return {response, receipt, lapsed: window.noesisIsAttendanceLapsed(response.status, receipt)};
  }

  const beforeLoading = new WeakMap();
  function setLoading(button, loading, disabled) {
    if (!button) return;
    if (disabled === undefined) {
      if (loading && !beforeLoading.has(button)) beforeLoading.set(button, button.disabled);
      if (loading) button.disabled = true;
      else if (beforeLoading.has(button)) {
        button.disabled = beforeLoading.get(button);
        beforeLoading.delete(button);
      }
    } else button.disabled = disabled;
    button.classList.toggle('ui-button--loading', loading);
    if (loading) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  function disableSwitch(control, disabled) {
    control.disabled = disabled;
    control.closest('.ui-switch').classList.toggle('ui-switch--disabled', disabled);
  }

  function sleep(ms, signal) {
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, {once: true});
      function done() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      }
    });
  }

  async function health(signal) {
    const response = await fetch('/health', {cache: 'no-store', redirect: 'error', signal});
    return response.status === 200 ? true : null;
  }

  async function reconnect({signal, current = () => true, visible = () => true, probe = health} = {}) {
    const deadline = performance.now() + 90000;
    // A restart can acknowledge while the old listener is still answering.
    await sleep(5000, signal);
    while (!signal?.aborted && current()) {
      const started = performance.now();
      const interval = Math.min(1000, deadline - started);
      if (interval <= 0) break;
      if (visible()) {
        try {
          const timeout = AbortSignal.timeout(Math.ceil(interval));
          const answer = await probe(signal ? AbortSignal.any([signal, timeout]) : timeout);
          if (answer !== null && !signal?.aborted && current() && visible() && performance.now() < deadline) return answer;
        } catch (_) { /* The listener may still be coming back. */ }
      }
      if (!current()) break;
      await sleep(Math.max(0, started + interval - performance.now()), signal);
    }
    return null;
  }

  function formatBytes(value, unavailable = '—') {
    if (!Number.isFinite(value) || value < 0) return unavailable;
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${unit ? value.toFixed(1) : value} ${units[unit]}`;
  }

  window.noesisClient = Object.freeze({scrubPayload, attendedPost, attendedReceipt, setLoading, disableSwitch, sleep, reconnect, formatBytes});
})();
