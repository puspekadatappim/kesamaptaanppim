// Klien API Apps Script. POST memakai text/plain agar tidak memicu preflight CORS.
(function (root) {
  'use strict';
  const cfg = root.KESAMAPTAAN_CONFIG || {};

  async function request(url, init) {
    let res;
    try {
      res = await fetch(url, { redirect: 'follow', ...init });
    } catch (e) {
      throw { code: 'network', message: 'Tidak dapat terhubung ke server. Periksa koneksi internet.' };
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
    call: (action, payload = {}) => request(cfg.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
    }),
    layar: (k, v) => request(cfg.API_URL + '?' + new URLSearchParams({ action: 'layar', k, v: v || '' })),
  });
})(window);
