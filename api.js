// Klien API Apps Script. POST memakai text/plain agar tidak memicu preflight CORS.
(function (root) {
  'use strict';
  const cfg = root.KESAMAPTAAN_CONFIG || {};

  const TIMEOUT_MS = cfg.TIMEOUT_MS || 45000;

  async function request(url, init, timeoutMs) {
    let res;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs || TIMEOUT_MS) : null;
    try {
      res = await fetch(url, { redirect: 'follow', ...init, ...(ctl ? { signal: ctl.signal } : {}) });
    } catch (e) {
      throw { code: 'network', message: 'Tidak dapat terhubung ke server. Periksa koneksi internet.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!res.ok) throw { code: 'http', message: 'Server menjawab ' + res.status + '.' };
    let body;
    try {
      body = await res.json();
    } catch (e) {
      throw { code: 'bad_response', message: 'Jawaban server tidak dikenali. Periksa API_URL di config.js dan akses deployment "Anyone".' };
    }
    if (!body.ok) throw { code: body.code || 'error', message: body.error || 'Permintaan gagal.' };
    return body.data;
  }

  root.Api = Object.freeze({
    configured: () => Boolean(cfg.API_URL),
    pollMs: cfg.POLL_MS || 5000,
    call: (action, payload = {}, opts = {}) => request(cfg.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
    }, opts.timeoutMs),
    layar: (k, v) => request(cfg.API_URL + '?' + new URLSearchParams({ action: 'layar', k, v: v || '' })),
  });
})(window);
