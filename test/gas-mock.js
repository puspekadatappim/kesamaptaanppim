// Mock minimal layanan Google Apps Script untuk menguji apps-script/Code.gs di Node.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function makeSheet(name) {
  const rows = [];
  const width = () => rows.reduce((m, r) => Math.max(m, (r || []).length), 0);
  const range = (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
      const v = (rows[r - 1 + i] || [])[c - 1 + j];
      return v === undefined ? '' : v;
    })),
    setValues: (vals) => {
      vals.forEach((row, i) => {
        rows[r - 1 + i] = rows[r - 1 + i] || [];
        row.forEach((v, j) => { rows[r - 1 + i][c - 1 + j] = v; });
      });
    },
    clearContent: () => {
      for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (rows[r - 1 + i]) rows[r - 1 + i][c - 1 + j] = '';
    },
    setNumberFormat: () => {},
  });
  const sheet = {
    name,
    rows,
    getLastRow: () => {
      let last = rows.length;
      while (last > 0 && (rows[last - 1] || []).every((v) => v === '' || v === undefined)) last -= 1;
      return last;
    },
    getLastColumn: width,
    getMaxRows: () => 1000,
    getRange: range,
    appendRow: (arr) => { rows[sheet.getLastRow()] = [...arr]; },
    setFrozenRows: () => {},
  };
  return sheet;
}

function makeGas() {
  const sheets = new Map();
  const cache = new Map();
  const props = new Map();
  // Panggilan keluar (Gemini) dijawab oleh net.handler(url, opts) -> { code, body }; tanpa handler dianggap error.
  const net = { handler: null, calls: [] };
  const ss = {
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; },
  };
  const ctx = {
    console,
    SpreadsheetApp: { getActive: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, String(v)), remove: (k) => cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (s) => ({ content: s, setMimeType() { return this; } }) },
    Utilities: { getUuid: () => crypto.randomUUID(), formatDate: (d) => d.toISOString().slice(0, 10), sleep: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    Logger: { log: () => {} },
    UrlFetchApp: {
      fetch: (url, opts) => {
        net.calls.push({ url, opts });
        if (!net.handler) throw new Error('UrlFetchApp tidak dimock');
        const { code, body } = net.handler(url, opts);
        return { getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) };
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).content);
  const get = (params) => JSON.parse(ctx.doGet({ parameter: params }).content);
  return { ctx, ss, sheets, cache, props, post, get, net };
}

module.exports = { makeGas };
