/**
 * API Tes Kesamaptaan PPI Madiun (Google Apps Script, terikat pada spreadsheet "Database Kesamaptaan Taruna").
 *
 * Sheet:
 *   Kegiatan  satu baris per kegiatan tes (dibuat oleh setup())
 *   Peserta   satu baris per peserta per kegiatan (dibuat oleh setup())
 *   Taruna    database taruna: tempel apa adanya dari ekspor SIAKAD
 *   Pegawai   daftar pegawai: tempel apa adanya (kolom yang dipakai: NIP, Nama, Jabatan/Unit)
 *   Testor    penugasan testor per pos per kegiatan (diisi dari halaman admin)
 *   Log       catatan setiap input nilai: waktu, testor, pos, peserta, perubahan
 *             (kolom yang dipakai: NIT, Nama, Jenis Kelamin, Program Studi, Angkatan, Tingkat, Status)
 *
 * Akses:
 *   PIN admin      disimpan di Script Properties (ADMIN_PIN), dibuat oleh setup()
 *   PIN testor     per kegiatan, dibuat otomatis, bisa diganti admin
 *   Kode layar     per kegiatan, untuk layar TV (hanya baca, tanpa login)
 */

const SHEET = { kegiatan: 'Kegiatan', peserta: 'Peserta', taruna: 'Taruna', pegawai: 'Pegawai', testor: 'Testor', log: 'Log', ttdPeserta: 'TtdPeserta', rompi: 'Rompi' };
// 'selesai': waktu admin menyatakan kegiatan selesai (input testor dikunci, lembar dibuat). Kolom baru selalu di akhir.
const KEG_COLS = ['id', 'periode', 'tanggal', 'kota', 'koordinator', 'nip', 'maxNo', 'pinTestor', 'kodeLayar', 'createdAt', 'updatedAt', 'selesai', 'urutProdi'];
const PES_COLS = ['id', 'kegiatanId', 'nit', 'nama', 'jk', 'prodi', 'angkatan', 'tingkat', 'gelombang', 'warna', 'noDada', 'noFormulir',
  'usia', 'tensi', 'izin', 'lariPutaran', 'lariLebih', 'pushUp', 'sitUp', 'shuttle', 'createdAt', 'updatedAt',
  // Testor yang terakhir mengisi tiap pos (untuk TTD di lembar peserta). Kolom baru selalu ditambahkan di akhir.
  'olehA', 'olehB1', 'olehB2', 'olehB3', 'adaTtdPeserta'];
// TTD peserta disimpan di sheet terpisah agar data yang dibaca tiap polling tetap kecil.
const TTP_COLS = ['pesertaId', 'kegiatanId', 'ttd', 'oleh', 'waktu'];
// Inventaris rompi nomor dada: satu baris per rompi.
const RMP_COLS = ['warna', 'nomor', 'status', 'catatan'];
const WARNA_ROMPI = ['Merah', 'Kuning', 'Abu-abu', 'Hijau Tua', 'Hijau Muda'];
const STATUS_ROMPI = ['Tersedia', 'Rusak', 'Hilang'];
const NAMA_TESTOR_HARI = 90; // nama testor dari kegiatan yang dibuat dalam 90 hari terakhir
const NUM_FIELDS = {
  lariPutaran: [0, 12, true], lariLebih: [0, 599, true], pushUp: [0, 150, true], sitUp: [0, 150, true],
  shuttle: [5, 60, false], usia: [0, 99, true], tingkat: [0, 9, true], maxNo: [10, 990, true],
  createdAt: [0, 1e14, true], updatedAt: [0, 1e14, true], selesai: [0, 1e14, true], nomor: [1, 999, true],
};
const KEG_EDITABLE = ['periode', 'tanggal', 'kota', 'koordinator', 'nip', 'maxNo', 'urutProdi'];
const PES_EDITABLE_ADMIN = ['nit', 'nama', 'jk', 'prodi', 'angkatan', 'tingkat', 'gelombang', 'warna', 'noDada', 'noFormulir',
  'usia', 'tensi', 'izin', 'lariPutaran', 'lariLebih', 'pushUp', 'sitUp', 'shuttle'];
const PES_EDITABLE_TESTOR = ['lariPutaran', 'lariLebih', 'pushUp', 'sitUp', 'shuttle', 'tensi', 'izin', 'usia'];
const TES_COLS = ['id', 'kegiatanId', 'nip', 'nama', 'pos', 'warna', 'createdAt', 'ttd'];
const TTD_PREFIX = 'data:image/png;base64,';
const TTD_MAX = 45000; // batas aman isi satu sel Google Sheets (50.000 karakter)
const LOG_COLS = ['waktu', 'kegiatanId', 'testorId', 'testor', 'pos', 'pesertaId', 'peserta', 'perubahan'];
// Pos tes dan kolom nilai yang boleh diisi testor di pos tersebut.
const POS_FIELDS = { A: ['lariPutaran', 'lariLebih'], B1: ['pushUp'], B2: ['sitUp'], B3: ['shuttle'], TTD: [] };
const LAYAR_FIELDS = ['id', 'nama', 'jk', 'prodi', 'gelombang', 'warna', 'noDada', 'izin', 'lariPutaran', 'lariLebih', 'pushUp', 'sitUp', 'shuttle', 'updatedAt'];
const MAX_TEXT = 200;
const LOCK_WAIT_MS = 20000;
const CACHE_TTL_S = 21600;
const MAX_FAIL_PER_10MIN = 30;

/* ---------------- setup (jalankan sekali dari editor) ---------------- */

function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEET.kegiatan, KEG_COLS);
  ensureSheet_(ss, SHEET.peserta, PES_COLS);
  ensureSheet_(ss, SHEET.testor, TES_COLS);
  ensureSheet_(ss, SHEET.log, LOG_COLS);
  ensureSheet_(ss, SHEET.ttdPeserta, TTP_COLS);
  ensureSheet_(ss, SHEET.rompi, RMP_COLS);
  if (!ss.getSheetByName(SHEET.taruna)) ss.insertSheet(SHEET.taruna);
  if (!ss.getSheetByName(SHEET.pegawai)) ss.insertSheet(SHEET.pegawai);
  const props = PropertiesService.getScriptProperties();
  let pin = props.getProperty('ADMIN_PIN');
  if (!pin) {
    pin = randomDigits_(8);
    props.setProperty('ADMIN_PIN', pin);
  }
  Logger.log('Setup selesai. PIN admin: ' + pin + ' (simpan baik-baik; ganti dengan menjalankan gantiPinAdmin).');
  return pin;
}

function gantiPinAdmin() {
  const pin = randomDigits_(8);
  PropertiesService.getScriptProperties().setProperty('ADMIN_PIN', pin);
  Logger.log('PIN admin baru: ' + pin);
  return pin;
}

function ensureSheet_(ss, name, cols) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  // Tulis judul kolom yang belum ada (sheet baru, atau kolom baru di akhir sheet lama); data tidak disentuh.
  const head = sh.getRange(1, 1, 1, cols.length).getValues()[0];
  if (cols.some((c, i) => String(head[i] || '') !== c)) {
    cols.forEach((c, i) => { if (head[i] !== '' && head[i] !== undefined && String(head[i]) !== c) throw fail_('setup', 'Kolom ke-' + (i + 1) + ' sheet ' + name + ' adalah "' + head[i] + '", seharusnya "' + c + '".'); });
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  }
  sh.setFrozenRows(1);
  // Kolom teks diformat '@' agar tanggal, NIT, dan nomor dada tidak diubah otomatis oleh Sheets.
  cols.forEach((c, i) => {
    if (!NUM_FIELDS[c]) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
  });
  return sh;
}

/* ---------------- HTTP ---------------- */

function doGet(e) {
  return respond_(e && e.parameter ? e.parameter : {});
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, code: 'bad_request', error: 'Body bukan JSON.' });
  }
  return respond_(req);
}

function respond_(req) {
  try {
    return json_({ ok: true, data: route_(req) });
  } catch (err) {
    return json_({ ok: false, code: err.code || 'error', error: err.code ? err.message : 'Terjadi kesalahan di server: ' + err.message });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

const ROUTES = {
  'ping': () => ({ pong: true }),
  'login': (req) => login_(req),
  'layar': (req) => layar_(req),
  'kegiatan.list': (req) => { needAdmin_(req); return listKegiatan_(); },
  'kegiatan.save': (req) => { needAdmin_(req); return withLock_(() => saveKegiatan_(req.kegiatan || {})); },
  'kegiatan.resetPin': (req) => { needAdmin_(req); return withLock_(() => resetPinTestor_(req.kegiatanId)); },
  'kegiatan.delete': (req) => { needAdmin_(req); return withLock_(() => deleteKegiatan_(req.kegiatanId)); },
  'taruna.list': (req) => { needAdmin_(req); return listTaruna_(); },
  'peserta.list': (req) => { needAccess_(req, req.kegiatanId); return listPeserta_(req.kegiatanId, req.v, req.since); },
  'peserta.add': (req) => { needAdmin_(req); return withLock_(() => addPeserta_(req.kegiatanId, req.rows || [])); },
  'peserta.update': (req) => {
    const who = needAccess_(req, req.kegiatanId);
    if (who.role !== 'admin') cekTerbuka_(req.kegiatanId);
    const akses = who.role === 'admin' ? AKSES_ADMIN : aksesTestor_(req);
    return withLock_(() => updatePeserta_(req.kegiatanId, [{ id: req.id, patch: req.patch }], akses))[0];
  },
  'peserta.updateMany': (req) => {
    needAdmin_(req);
    const akses = req.sumber === 'foto' ? aksesFoto_(req.kegiatanId, req.oleh) : AKSES_ADMIN;
    return withLock_(() => updatePeserta_(req.kegiatanId, req.updates || [], akses));
  },
  'foto.baca': (req) => { needAdmin_(req); return bacaFoto_(req); },
  'foto.cocokkan': (req) => {
    needAdmin_(req);
    const det = { jenis: jenisFoto_(req.jenis), gelombang: gelFoto_(req.gelombang), warna: warnaFoto_(req.warna) };
    return hasilKelompok_(req.kegiatanId, det, mentahFoto_({ baris: req.mentah }), String(req.catatan || ''), mutuFoto_(req));
  },
  'pegawai.list': (req) => { needAdmin_(req); return listPegawai_(); },
  'testor.list': (req) => { needAdmin_(req); return listTestor_(req.kegiatanId); },
  'testor.add': (req) => { needAdmin_(req); return withLock_(() => addTestor_(req.kegiatanId, req.rows || [])); },
  'testor.update': (req) => { needAdmin_(req); return withLock_(() => updateTestor_(req.kegiatanId, req.id, req.patch || {})); },
  'testor.delete': (req) => { needAdmin_(req); return withLock_(() => deleteTestor_(req.kegiatanId, req.ids || [])); },
  'testor.ttd': (req) => { const who = needAccess_(req, req.kegiatanId); return withLock_(() => simpanTtd_(req.kegiatanId, req.testorId, req.ttd, who.role)); },
  'testor.nama': () => namaTestor_(),
  'testor.cek': (req) => cekTestor_(req),
  'testor.masuk': (req) => withLock_(() => masukTestor_(req)),
  'peserta.ttdSimpan': (req) => { const who = needAccess_(req, req.kegiatanId); if (who.role !== 'admin') cekTerbuka_(req.kegiatanId); return withLock_(() => simpanTtdPeserta_(req, who)); },
  'kegiatan.selesai': (req) => { needAdmin_(req); return withLock_(() => setSelesai_(req.kegiatanId, Boolean(req.selesai))); },
  'rompi.list': (req) => { needAdmin_(req); return listRompi_(); },
  'rompi.simpan': (req) => { needAdmin_(req); return withLock_(() => simpanRompi_(req.rows || [])); },
  'rompi.isi': (req) => { needAdmin_(req); return withLock_(() => isiRompi_(req.maxNo)); },
  'peserta.ttdAmbil': (req) => { needAdmin_(req); return ambilTtdPeserta_(req.kegiatanId); },
  'koordinator.ttdAmbil': (req) => { needAdmin_(req); return ambilTtdKoordinator_(req.kegiatanId); },
  'koordinator.ttdSimpan': (req) => { needAdmin_(req); return withLock_(() => simpanTtdKoordinator_(req.kegiatanId, req.nama, req.ttd, 'Admin')); },
  'koordinator.link': (req) => { needAdmin_(req); return withLock_(() => buatLinkKoor_(req.kegiatanId)); },
  'koordinator.cek': (req) => cekLinkKoor_(req.token),
  'koordinator.ttdKirim': (req) => withLock_(() => kirimTtdKoor_(req.token, req.ttd)),
  'peserta.delete': (req) => { needAdmin_(req); return withLock_(() => deletePeserta_(req.kegiatanId, req.ids || [])); },
};

function route_(req) {
  const fn = ROUTES[req.action];
  if (!fn) throw fail_('bad_request', 'Aksi tidak dikenal: ' + req.action);
  return fn(req);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) throw fail_('busy', 'Server sedang sibuk, coba lagi.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- akses ---------------- */

function throttle_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('fail') || 0);
  if (n >= MAX_FAIL_PER_10MIN) throw fail_('locked', 'Terlalu banyak PIN salah. Coba lagi 10 menit lagi.');
  return { cache, n };
}

function whoIs_(req) {
  const { cache, n } = throttle_();
  const pin = String(req.pin || '').trim();
  const admin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (pin && admin && pin === admin) return { role: 'admin' };
  if (pin) {
    const k = kegiatanCache_().find((x) => x.pinTestor && String(x.pinTestor) === pin);
    if (k) return { role: 'testor', kegiatanId: k.id };
  }
  cache.put('fail', String(n + 1), 600);
  throw fail_('auth', 'PIN tidak valid.');
}

function needAdmin_(req) {
  const who = whoIs_(req);
  if (who.role !== 'admin') throw fail_('forbidden', 'Hanya admin yang boleh melakukan ini.');
  return who;
}

function needAccess_(req, kegiatanId) {
  if (!kegiatanId) throw fail_('bad_request', 'kegiatanId wajib diisi.');
  const who = whoIs_(req);
  if (who.role === 'testor' && who.kegiatanId !== kegiatanId) throw fail_('forbidden', 'PIN ini bukan untuk kegiatan tersebut.');
  return who;
}

function login_(req) {
  const who = whoIs_(req);
  const all = listKegiatan_();
  if (who.role === 'admin') return { role: 'admin', kegiatan: all };
  return testorPayload_(who.kegiatanId, all);
}

function testorPayload_(kegiatanId, all) {
  return {
    role: 'testor',
    kegiatanId,
    kegiatan: (all || listKegiatan_()).filter((k) => k.id === kegiatanId).map(publicKegiatan_),
    testor: listTestor_(kegiatanId).map(publicTestor_),
  };
}

/* ---------------- baca / tulis sheet ---------------- */

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw fail_('setup', 'Sheet "' + name + '" belum ada. Jalankan fungsi setup() di editor Apps Script.');
  return sh;
}

function cell_(col, v) {
  if (NUM_FIELDS[col]) return v === '' || v === null || v === undefined ? null : Number(v);
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v);
}

function readRows_(name, cols) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols.length).getValues().map((r) => {
    const o = {};
    cols.forEach((c, i) => { o[c] = cell_(c, r[i]); });
    return o;
  });
}

function toRow_(cols, o) {
  return cols.map((c) => (o[c] === null || o[c] === undefined ? '' : o[c]));
}

function rewrite_(name, cols, objs) {
  tandaiUbah_(name);
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, cols.length).clearContent();
  if (objs.length) sh.getRange(2, 1, objs.length, cols.length).setValues(objs.map((o) => toRow_(cols, o)));
}

function clean_(col, v) {
  const spec = NUM_FIELDS[col];
  if (spec) {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(String(v).replace(',', '.'));
    if (!isFinite(n) || n < spec[0] || n > spec[1] || (spec[2] && Math.floor(n) !== n)) throw fail_('invalid', 'Nilai ' + col + ' tidak valid: ' + v);
    return n;
  }
  return String(v === null || v === undefined ? '' : v).trim().slice(0, MAX_TEXT);
}

function randomDigits_(n) {
  let s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/\D/g, '');
  return s.slice(0, n);
}

function randomCode_(n) {
  return Utilities.getUuid().replace(/-/g, '').slice(0, n);
}

function now_() {
  return Date.now();
}

/* ---------------- kegiatan ---------------- */

function publicKegiatan_(k) {
  return { id: k.id, periode: k.periode, tanggal: k.tanggal, kota: k.kota, koordinator: k.koordinator, nip: k.nip, maxNo: k.maxNo, selesai: k.selesai, urutProdi: k.urutProdi };
}

function listKegiatan_() {
  return kegiatanCache_().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function uniquePin_(existing) {
  const admin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  let pin;
  do { pin = randomDigits_(6); } while (existing.some((k) => String(k.pinTestor) === pin) || pin === admin);
  return pin;
}

function saveKegiatan_(input) {
  const all = readRows_(SHEET.kegiatan, KEG_COLS);
  const patch = {};
  KEG_EDITABLE.forEach((c) => { if (c in input) patch[c] = c === 'urutProdi' ? cleanUrutProdi_(input[c]) : clean_(c, input[c]); });
  if (input.id) {
    const i = all.findIndex((k) => k.id === input.id);
    if (i < 0) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
    all[i] = { ...all[i], ...patch, updatedAt: now_() };
    rewrite_(SHEET.kegiatan, KEG_COLS, all);
    return all[i];
  }
  if (!patch.periode) throw fail_('invalid', 'Nama kegiatan wajib diisi.');
  const k = { id: Utilities.getUuid(), kota: 'Madiun', maxNo: 50, ...patch, pinTestor: uniquePin_(all), kodeLayar: randomCode_(12), createdAt: now_(), updatedAt: now_() };
  sheet_(SHEET.kegiatan).appendRow(toRow_(KEG_COLS, k));
  tandaiUbah_(SHEET.kegiatan);
  return k;
}

/** Urutan prodi untuk pembagian gelombang, mis. "TEP,TBJP,MTP,TMP": hanya kode huruf/angka, tanpa duplikat. */
function cleanUrutProdi_(v) {
  const kode = String(v || '').toUpperCase().split(',').map((x) => x.trim()).filter((x) => /^[A-Z0-9]{2,10}$/.test(x));
  return [...new Set(kode)].slice(0, 12).join(',');
}

function resetPinTestor_(kegiatanId) {
  const all = readRows_(SHEET.kegiatan, KEG_COLS);
  const i = all.findIndex((k) => k.id === kegiatanId);
  if (i < 0) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
  all[i] = { ...all[i], pinTestor: uniquePin_(all), updatedAt: now_() };
  rewrite_(SHEET.kegiatan, KEG_COLS, all);
  return all[i];
}

function deleteKegiatan_(kegiatanId) {
  const keg = readRows_(SHEET.kegiatan, KEG_COLS);
  if (!keg.some((k) => k.id === kegiatanId)) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
  const pes = readRows_(SHEET.peserta, PES_COLS);
  const sisa = pes.filter((p) => p.kegiatanId !== kegiatanId);
  rewrite_(SHEET.peserta, PES_COLS, sisa);
  rewrite_(SHEET.kegiatan, KEG_COLS, keg.filter((k) => k.id !== kegiatanId));
  rewrite_(SHEET.testor, TES_COLS, readRows_(SHEET.testor, TES_COLS).filter((t) => t.kegiatanId !== kegiatanId));
  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  rewrite_(SHEET.ttdPeserta, TTP_COLS, readRows_(SHEET.ttdPeserta, TTP_COLS).filter((t) => t.kegiatanId !== kegiatanId));
  bumpVersion_(kegiatanId);
  return { deletedPeserta: pes.length - sisa.length };
}

/* ---------------- taruna ---------------- */

function listTaruna_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.taruna);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = values[0].map((h) => String(h).trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const c = { nit: col('nit'), nama: col('nama'), jk: col('jenis kelamin'), prodi: col('program studi'), angkatan: col('angkatan'), tingkat: col('tingkat'), status: col('status') };
  if (c.nit < 0 || c.nama < 0) throw fail_('setup', 'Sheet Taruna harus punya kolom NIT dan Nama di baris pertama.');
  return values.slice(1)
    .filter((r) => r[c.nama] && (c.status < 0 || String(r[c.status]).trim().toLowerCase() === 'aktif'))
    .map((r) => ({
      nit: String(r[c.nit]).trim(),
      nama: String(r[c.nama]).replace(/\s+/g, ' ').trim().toUpperCase(),
      jk: c.jk >= 0 && /^p/i.test(String(r[c.jk]).trim()) ? 'P' : 'L',
      prodi: c.prodi >= 0 ? String(r[c.prodi]).trim() : '',
      angkatan: c.angkatan >= 0 ? String(r[c.angkatan]).trim() : '',
      tingkat: c.tingkat >= 0 && r[c.tingkat] !== '' ? Number(r[c.tingkat]) : null,
    }));
}

/* ---------------- peserta ---------------- */

function versionKey_(kegiatanId) {
  return 'v_' + kegiatanId;
}

function currentVersion_(kegiatanId) {
  const cache = CacheService.getScriptCache();
  let v = cache.get(versionKey_(kegiatanId));
  if (!v) {
    v = String(now_());
    cache.put(versionKey_(kegiatanId), v, CACHE_TTL_S);
  }
  return v;
}

function bumpVersion_(kegiatanId) {
  const cache = CacheService.getScriptCache();
  const prev = Number(cache.get(versionKey_(kegiatanId)) || 0);
  cache.put(versionKey_(kegiatanId), String(Math.max(now_(), prev + 1)), CACHE_TTL_S);
}

/** since (ms): hanya kirim baris yang berubah setelah waktu itu, plus jumlah total agar klien bisa memeriksa kelengkapan. */
function listPeserta_(kegiatanId, knownVersion, since) {
  const v = currentVersion_(kegiatanId);
  if (knownVersion && String(knownVersion) === v) return { v, unchanged: true };
  const rows = pesertaKegiatan_(kegiatanId, v);
  if (Number(since) > 0) return { v, delta: true, jumlah: rows.length, peserta: rows.filter((p) => (p.updatedAt || 0) >= Number(since)) };
  return { v, peserta: rows };
}

function layar_(req) {
  const kode = String(req.k || '').trim();
  if (!kode) throw fail_('auth', 'Kode layar wajib diisi.');
  const k = kegiatanCache_().find((x) => x.kodeLayar === kode);
  if (!k) throw fail_('auth', 'Kode layar tidak valid.');
  const res = listPeserta_(k.id, req.v);
  const out = { v: res.v, kegiatan: { periode: k.periode, tanggal: k.tanggal } };
  if (res.unchanged) return { ...out, unchanged: true };
  return { ...out, peserta: res.peserta.map((p) => { const o = {}; LAYAR_FIELDS.forEach((f) => { o[f] = p[f]; }); return o; }) };
}

function assertKegiatan_(kegiatanId) {
  if (!readRows_(SHEET.kegiatan, KEG_COLS).some((k) => k.id === kegiatanId)) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
}

function addPeserta_(kegiatanId, rows) {
  assertKegiatan_(kegiatanId);
  if (!Array.isArray(rows) || !rows.length) return { added: [] };
  const existing = new Set(readRows_(SHEET.peserta, PES_COLS).filter((p) => p.kegiatanId === kegiatanId && p.nit).map((p) => p.nit));
  const t = now_();
  const added = [];
  rows.forEach((r) => {
    const o = { id: Utilities.getUuid(), kegiatanId, createdAt: t, updatedAt: t };
    PES_EDITABLE_ADMIN.forEach((c) => { o[c] = clean_(c, r[c]); });
    if (!o.nama) throw fail_('invalid', 'Nama peserta wajib diisi.');
    if (o.nit && existing.has(o.nit)) return;
    if (o.nit) existing.add(o.nit);
    added.push(o);
  });
  if (added.length) {
    const sh = sheet_(SHEET.peserta);
    sh.getRange(sh.getLastRow() + 1, 1, added.length, PES_COLS.length).setValues(added.map((o) => toRow_(PES_COLS, o)));
  }
  bumpVersion_(kegiatanId);
  return { added, v: currentVersion_(kegiatanId) };
}

function updatePeserta_(kegiatanId, updates, akses) {
  const allowed = akses.allowed;
  const sh = sheet_(SHEET.peserta);
  const last = sh.getLastRow();
  if (last < 2) throw fail_('not_found', 'Peserta tidak ditemukan.');
  const ids = sh.getRange(2, 1, last - 1, 2).getValues();
  const t = now_();
  const logs = [];
  const results = updates.map(({ id, patch }) => {
    const idx = ids.findIndex((r) => String(r[0]) === String(id) && String(r[1]) === kegiatanId);
    if (idx < 0) throw fail_('not_found', 'Peserta tidak ditemukan (mungkin sudah dihapus).');
    const range = sh.getRange(idx + 2, 1, 1, PES_COLS.length);
    const cur = {};
    range.getValues()[0].forEach((v, i) => { cur[PES_COLS[i]] = cell_(PES_COLS[i], v); });
    Object.keys(patch || {}).forEach((c) => {
      if (allowed.indexOf(c) < 0) throw fail_('forbidden', akses.pos ? 'Pos ' + akses.pos + ' tidak boleh mengisi ' + c + '.' : 'Kolom ' + c + ' tidak boleh diubah.');
      cur[c] = clean_(c, patch[c]);
    });
    Object.keys(patch || {}).forEach((c) => {
      const pos = FIELD_POS[c];
      if (pos && akses.olehMap && akses.olehMap[pos]) cur['oleh' + pos] = akses.olehMap[pos];
    });
    cur.updatedAt = t;
    range.setValues([toRow_(PES_COLS, cur)]);
    const posLog = [...new Set(Object.keys(patch || {}).map((c) => FIELD_POS[c]).filter(Boolean))].join(',') || akses.pos;
    const idLog = (akses.olehMap && akses.olehMap[posLog]) || akses.testorId;
    logs.push([waktu_(), kegiatanId, idLog, akses.label, posLog, cur.id, cur.nama,
      Object.keys(patch || {}).map((c) => c + '=' + (cur[c] === null ? '' : cur[c])).join('; ')]);
    return cur;
  });
  appendLog_(logs);
  bumpVersion_(kegiatanId);
  const v = currentVersion_(kegiatanId);
  return results.map((p) => ({ peserta: p, v }));
}

function deletePeserta_(kegiatanId, ids) {
  const drop = new Set(ids.map(String));
  const pes = readRows_(SHEET.peserta, PES_COLS);
  const sisa = pes.filter((p) => !(p.kegiatanId === kegiatanId && drop.has(p.id)));
  rewrite_(SHEET.peserta, PES_COLS, sisa);
  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  rewrite_(SHEET.ttdPeserta, TTP_COLS, readRows_(SHEET.ttdPeserta, TTP_COLS).filter((t) => !(t.kegiatanId === kegiatanId && drop.has(t.pesertaId))));
  bumpVersion_(kegiatanId);
  return { deleted: pes.length - sisa.length, v: currentVersion_(kegiatanId) };
}

/* ---------------- testor & log ---------------- */

const AKSES_ADMIN = { allowed: PES_EDITABLE_ADMIN, label: 'Admin', pos: '', testorId: '' };

function sheetOrCreate_(name, cols) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(name) || ensureSheet_(ss, name, cols);
}

function waktu_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function appendLog_(rows) {
  if (!rows.length) return;
  const sh = sheetOrCreate_(SHEET.log, LOG_COLS);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, LOG_COLS.length).setValues(rows);
}

function listPegawai_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.pegawai);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const head = values[0].map((h) => String(h).trim().toLowerCase());
  const col = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0);
  const c = { nip: col('nip', 'nip/nrp', 'nrp/nip', 'nrp', 'nip/nik', 'nik'), nama: col('nama', 'nama pegawai', 'nama lengkap'), jabatan: col('jabatan', 'unit', 'unit kerja', 'bagian') };
  if (c.nama === undefined) throw fail_('setup', 'Sheet Pegawai harus punya kolom Nama di baris pertama.');
  return values.slice(1)
    .filter((r) => String(r[c.nama]).trim())
    .map((r) => ({
      nip: c.nip === undefined ? '' : String(r[c.nip]).trim(),
      nama: String(r[c.nama]).replace(/\s+/g, ' ').trim(),
      jabatan: c.jabatan === undefined ? '' : String(r[c.jabatan]).trim(),
    }));
}

function publicTestor_(t) {
  return { id: t.id, nama: t.nama, pos: t.pos, warna: t.warna, adaTtd: Boolean(t.ttd) };
}

function listTestor_(kegiatanId) {
  sheetOrCreate_(SHEET.testor, TES_COLS);
  return readRows_(SHEET.testor, TES_COLS).filter((t) => t.kegiatanId === kegiatanId);
}

function cleanTestor_(r) {
  const pos = String(r.pos || '').trim().toUpperCase();
  if (!POS_FIELDS[pos]) throw fail_('invalid', 'Pos tidak dikenal: ' + r.pos + ' (pilih A, B1, B2, atau B3).');
  const nama = clean_('nama', r.nama);
  if (!nama) throw fail_('invalid', 'Nama testor wajib diisi.');
  return { nip: clean_('nip', r.nip), nama, pos, warna: clean_('warna', r.warna) };
}

function addTestor_(kegiatanId, rows) {
  assertKegiatan_(kegiatanId);
  const t = now_();
  const added = rows.map((r) => ({ id: Utilities.getUuid(), kegiatanId, ...cleanTestor_(r), createdAt: t }));
  if (added.length) {
    const sh = sheetOrCreate_(SHEET.testor, TES_COLS);
    sh.getRange(sh.getLastRow() + 1, 1, added.length, TES_COLS.length).setValues(added.map((o) => toRow_(TES_COLS, o)));
    tandaiUbah_(SHEET.testor);
  }
  return { added };
}

function updateTestor_(kegiatanId, id, patch) {
  const all = readRows_(SHEET.testor, TES_COLS);
  const i = all.findIndex((x) => x.id === id && x.kegiatanId === kegiatanId);
  if (i < 0) throw fail_('not_found', 'Penugasan testor tidak ditemukan.');
  all[i] = { ...all[i], ...cleanTestor_({ ...all[i], ...patch }) };
  if ('ttd' in patch) all[i].ttd = patch.ttd ? cleanTtd_(patch.ttd) : '';
  rewrite_(SHEET.testor, TES_COLS, all);
  return all[i];
}

function deleteTestor_(kegiatanId, ids) {
  const drop = new Set(ids.map(String));
  const all = readRows_(SHEET.testor, TES_COLS);
  const sisa = all.filter((x) => !(x.kegiatanId === kegiatanId && drop.has(x.id)));
  rewrite_(SHEET.testor, TES_COLS, sisa);
  return { deleted: all.length - sisa.length };
}

const FIELD_POS = { lariPutaran: 'A', lariLebih: 'A', pushUp: 'B1', sitUp: 'B2', shuttle: 'B3' };

/** Dua penugasan milik orang yang sama (NIP sama; bila tanpa NIP, nama sama). */
function orangSama_(a, b) {
  const na = normNip_(a.nip);
  const nb = normNip_(b.nip);
  return na || nb ? na === nb : normNama_(a.nama) === normNama_(b.nama);
}

/** Kolom yang boleh diisi testor: gabungan semua pos orang itu di kegiatan ini; semua kolom nilai bila kegiatan belum punya penugasan. */
function aksesTestor_(req) {
  const daftar = listTestor_(req.kegiatanId);
  if (!daftar.length) return { allowed: PES_EDITABLE_TESTOR, label: 'Testor', pos: '', testorId: '' };
  const t = daftar.find((x) => x.id === String(req.testorId || ''));
  if (!t) throw fail_('forbidden', 'Pilih nama testor Anda dulu. Bila nama Anda tidak ada, penugasan mungkin sudah diubah admin.');
  const milik = daftar.filter((x) => orangSama_(x, t));
  const olehMap = {};
  milik.forEach((x) => { olehMap[x.pos] = olehMap[x.pos] || x.id; });
  const allowed = [...new Set(milik.flatMap((x) => POS_FIELDS[x.pos] || []))];
  return { allowed, label: t.nama, pos: milik.map((x) => x.pos).join(','), testorId: t.id, olehMap };
}

/** Nilai dari foto formulir manual disimpan admin; kolom TTD/NAMA SELEKSIOR memakai testor kelompok yang dipilih. */
function aksesFoto_(kegiatanId, oleh) {
  const daftar = listTestor_(kegiatanId);
  const olehMap = {};
  Object.keys(oleh || {}).forEach((pos) => {
    const t = daftar.find((x) => x.id === String(oleh[pos] || '') && x.pos === pos);
    if (t) olehMap[pos] = t.id;
  });
  return { allowed: PES_EDITABLE_ADMIN, label: 'Admin (foto formulir)', pos: '', testorId: '', olehMap };
}

/* ---------------- baca foto formulir manual dengan AI ----------------
   Penyedia dipilih lewat Properti skrip AI_PENYEDIA ('cloudflare' atau 'gemini'); bila kosong, Cloudflare dipakai
   kalau CF_API_TOKEN terisi, selain itu Gemini. Kunci hanya ada di Properti skrip (tidak pernah dikirim ke browser):
   - Cloudflare Workers AI: CF_ACCOUNT_ID, CF_API_TOKEN (izin Workers AI), opsional CF_MODEL.
   - Gemini: GEMINI_API_KEY, opsional GEMINI_MODEL.
   Foto tidak disimpan di server. */
const GEMINI_MODEL_BAWAAN = 'gemini-flash-latest';
const CF_MODEL_BAWAAN = '@cf/google/gemma-4-26b-a4b-it';
/* Penyedia berformat OpenAI (chat/completions + image_url). Nama model bisa diganti lewat Properti skrip bila penyedia
   memensiunkan model: GROQ_MODEL, GITHUB_MODEL. */
const OPENAI_KOMPATIBEL = {
  groq: { judul: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', kunci: 'GROQ_API_KEY', model: 'GROQ_MODEL',
    // Groq menghitung max_tokens ke limit token per menit; 4.000 cukup untuk ±40 baris. Mode berpikir Qwen dimatikan (hemat token & waktu).
    bawaan: 'meta-llama/llama-4-scout-17b-16e-instruct', maksToken: 4000, ekstra: { reasoning_effort: 'none' } },
  // Gateway Experiential Labs: kirim body minimal (model + messages); parameter sampling bisa membuat rute gagal (502 all_routes_failed).
  explabs: { judul: 'Experiential Labs', url: 'https://api.experientiallabs.ai/v1/chat/completions', kunci: 'EXPLABS_API_KEY', model: 'EXPLABS_MODEL',
    bawaan: 'qwen3.8-27b', minimal: true },
  // NVIDIA (build.nvidia.com): body tanpa response_format (tidak semua model menerimanya); max_tokens wajib karena bawaannya kecil.
  nvidia: { judul: 'NVIDIA', url: 'https://integrate.api.nvidia.com/v1/chat/completions', kunci: 'NVIDIA_API_KEY', model: 'NVIDIA_MODEL',
    // Model Nemotron/MiniMax berpikir panjang dulu (lambat, jawaban bisa kosong): matikan bila model menerima opsinya.
    bawaan: 'minimaxai/minimax-m3.1-flash', badan: { max_tokens: 4000, temperature: 0.1 }, ekstra: { chat_template_kwargs: { enable_thinking: false } } },
  github: { judul: 'GitHub Models', url: 'https://models.github.ai/inference/chat/completions', kunci: 'GITHUB_MODELS_TOKEN', model: 'GITHUB_MODEL',
    bawaan: 'openai/gpt-4.1-mini', maksToken: 4000 }, // tingkat gratis GitHub Models membatasi keluaran ±4.000 token
};
const AI_URUTAN = ['cloudflare', 'explabs', 'nvidia', 'groq', 'github', 'gemini'];
// Gemini tidak ikut cadangan otomatis (kredit prabayar habis); tetap bisa dipakai bila disebut di AI_PENYEDIA/AI_CADANGAN.
const AI_CADANGAN_BAWAAN = ['cloudflare', 'explabs', 'nvidia', 'groq', 'github'];
const CF_MAKS_TOKEN_KELUAR = 12000; // cukup untuk ±40 baris; jawaban terpotong tidak bisa dibaca
const AI_COBA = 2; // gangguan jaringan sesaat (mis. "Address unavailable") dicoba ulang sekali bila tidak ada AI cadangan
const AI_JEDA_MS = 2000;
const AI_LAMA_MS = 60000; // AI yang menjawab lebih lama dari ini dianggap lambat
const AI_ISTIRAHAT_DTK = 600; // AI yang gagal/lambat didahului cadangannya selama 10 menit
const AI_BATAS_MS = 240000; // jangan mulai AI berikutnya lewat dari ini (batas Apps Script 6 menit per permintaan)
const FOTO_MAKS_BASE64 = 7000000; // ±5 MB gambar
const FOTO_MAKS_PER_10MIN = 40;
const FOTO_MAKS_BARIS = 40;
const FOTO_YAKIN = ['tinggi', 'sedang', 'rendah'];
const FOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const FOTO_ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const FOTO_ANGKA = ['putaran', 'lebih', 'pushUp', 'sitUp', 'shuttle'];
const FOTO_KUALITAS = ['jelas', 'kurang'];
// Kisaran umum di lapangan (nilai 100 push up/sit up sekitar 43, shuttle 15,9 dtk); di luar ini AI kemungkinan salah baca.
// 6 putaran (3.600 m dalam 12 menit) hampir mustahil: biasanya AI ikut menghitung kotak yang hanya dilewati garis.
const FOTO_WAJAR = { lariPutaran: [1, 5], lariLebih: [0, 599], pushUp: [5, 60], sitUp: [5, 60], shuttle: [13, 32] };

/** Baca satu foto/halaman scan. Jenis, gelombang dan warna boleh kosong: AI membaca kop formulir (mode otomatis). */
function bacaFoto_(req) {
  const gambar = String(req.gambar || '');
  if (FOTO_MIME.indexOf(req.mime) < 0 || !gambar || gambar.length > FOTO_MAKS_BASE64 || /[^A-Za-z0-9+/=]/.test(gambar)) {
    throw fail_('bad_request', 'Foto tidak valid atau terlalu besar.');
  }
  const daftar = daftarAi_();
  const pilih = { jenis: jenisFoto_(req.jenis), gelombang: gelFoto_(req.gelombang), warna: warnaFoto_(req.warna) };
  const lengkap = Boolean(pilih.jenis && pilih.gelombang && pilih.warna);
  const kelompok = lengkap ? anggotaKelompok_(req.kegiatanId, pilih.gelombang, pilih.warna) : [];
  if (lengkap && !kelompok.length) throw fail_('not_found', 'Tidak ada peserta di gelombang ' + pilih.gelombang + ' warna ' + pilih.warna + '.');
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('foto_n') || 0);
  if (n >= FOTO_MAKS_PER_10MIN) throw fail_('busy', 'Terlalu banyak foto dibaca dalam 10 menit. Coba lagi sebentar.');
  cache.put('foto_n', String(n + 1), 600);
  const jenisSkema = lengkap ? pilih.jenis : '';
  const prompt = lengkap ? promptFoto_(pilih.jenis, pilih.gelombang, pilih.warna, kelompok) : promptOtomatis_();
  const baca = bacaDenganAi_(daftar, prompt, req.mime, gambar, jenisSkema);
  const hasil = baca.hasil;
  const kepala = (hasil && hasil.kepala) || {};
  const det = {
    jenis: pilih.jenis || jenisFoto_(kepala.jenis),
    gelombang: pilih.gelombang || gelFoto_(kepala.gelombang),
    warna: pilih.warna || warnaFoto_(kepala.warna),
  };
  const catatan = (hasil && hasil._terpotong ? 'Jawaban AI terpotong; baris di bagian bawah lembar mungkin belum terbaca. ' : '') + String((hasil && hasil.catatan) || '');
  const out = hasilKelompok_(req.kegiatanId, det, mentahFoto_(hasil), catatan, mutuFoto_(hasil));
  out.ai = baca.label;
  out.cadangan = baca.cadangan;
  out.gagalAi = baca.gagal;
  return out;
}

/** Coba AI satu per satu sesuai urutan: bila gagal terhubung, kena limit/kuota, galat server, atau jawabannya tak terbaca,
    langsung pindah ke cadangan. AI yang gagal atau lambat didahului cadangannya untuk lembar-lembar berikutnya. */
function bacaDenganAi_(daftar, prompt, mime, gambar, jenisSkema) {
  const cache = CacheService.getScriptCache();
  const urut = daftar.filter((ai) => !cache.get(ai.kunci)).concat(daftar.filter((ai) => cache.get(ai.kunci)));
  const mulai = Date.now();
  const galat = [];
  const habis = daftar.length > 1 ? AI_URUTAN.filter((nama) => cache.get('ai_kuota_' + nama)) : [];
  for (let i = 0; i < urut.length; i++) {
    const ai = urut[i];
    if (habis.indexOf(ai.nama) >= 0) continue;
    if (i > 0 && Date.now() - mulai > AI_BATAS_MS) break;
    const t0 = Date.now();
    try {
      const coba = urut.length > 1 ? 1 : AI_COBA;
      const hasil = ai.nama === 'cloudflare' ? panggilCloudflare_(ai, prompt, mime, gambar, skemaFoto_(jenisSkema, 'json'), coba)
        : ai.nama === 'gemini' ? panggilGemini_(ai.key, ai.model, prompt, mime, gambar, skemaFoto_(jenisSkema, 'gemini'), coba)
        : panggilOpenAi_(ai, prompt, mime, gambar, skemaFoto_(jenisSkema, 'json'), coba);
      if (Date.now() - t0 > AI_LAMA_MS && urut.length > 1) cache.put(ai.kunci, 'lambat', AI_ISTIRAHAT_DTK);
      return { hasil: hasil, label: ai.label, cadangan: ai !== daftar[0], gagal: galat.map((g) => g.label + ': ' + g.pesan.slice(0, 110)) };
    } catch (e) {
      const pesan = String((e && e.message) || e);
      console.error('AI ' + ai.label + ' gagal: ' + pesan);
      galat.push({ label: ai.label, code: (e && e.code) || 'ai', pesan: pesan });
      if (urut.length > 1) cache.put(ai.kunci, 'gagal', AI_ISTIRAHAT_DTK);
      if (e && e.kuotaAkun) { // kuota harian per akun: model lain di akun itu ikut ditolak sampai direset pukul 00.00 UTC (07.00 WIB)
        habis.push(ai.nama);
        const sisa = Math.ceil((86400000 - (Date.now() % 86400000)) / 1000);
        cache.put('ai_kuota_' + ai.nama, '1', Math.max(60, Math.min(21600, sisa)));
      }
    }
  }
  daftar.filter((ai) => habis.indexOf(ai.nama) >= 0 && !galat.some((g) => g.label === ai.label))
    .forEach((ai) => galat.push({ label: ai.label, code: 'busy', pesan: 'kuota harian habis (dilewati sampai 07.00 WIB)' }));
  if (galat.length === 1) throw fail_(galat[0].code, galat[0].pesan);
  const semuaLimit = galat.length && galat.every((g) => g.code === 'busy');
  throw fail_(semuaLimit ? 'busy' : 'ai', 'Semua AI gagal. ' + galat.map((g) => g.label + ': ' + g.pesan.slice(0, 110)).join(' | ').slice(0, 900));
}

/** Penilaian AI atas kejelasan gambar: { kualitas: 'jelas'|'kurang', masalah }. */
function mutuFoto_(src) {
  const k = String((src && src.kualitas) || '').trim().toLowerCase();
  return { kualitas: FOTO_KUALITAS.indexOf(k) >= 0 ? k : 'jelas', masalah: String((src && src.masalah) || '').slice(0, 160) };
}

function anggotaKelompok_(kegiatanId, gel, warna) {
  return readRows_(SHEET.peserta, PES_COLS)
    .filter((p) => p.kegiatanId === kegiatanId && String(p.gelombang) === String(gel) && p.warna === warna);
}

function jenisFoto_(v) {
  const s = String(v === null || v === undefined ? '' : v).trim().toUpperCase().replace(/["“”']/g, '');
  return s === 'A' || s === 'B' ? s : '';
}

/** "II", "Gelombang: IV", "3" menjadi "2", "4", "3"; selain itu kosong. */
function gelFoto_(v) {
  const s = String(v === null || v === undefined ? '' : v).trim().toUpperCase().replace(/^GEL(OMBANG)?[.:\s]*/, '').trim();
  if (/^\d{1,2}$/.test(s) && Number(s) > 0) return String(Number(s));
  const i = FOTO_ROMAWI.indexOf(s);
  return i >= 0 ? String(i + 1) : '';
}

/** Nama warna dari kop ("ABU-ABU", "hijau muda") ke nama baku rompi; selain itu kosong. */
function warnaFoto_(v) {
  const kunci = (x) => String(x === null || x === undefined ? '' : x).toLowerCase().replace(/[^a-z]/g, '');
  const k = kunci(v);
  return WARNA_ROMPI.filter((w) => kunci(w) === k)[0] || '';
}

/** Angka pertama dalam teks ("150 m", "17,5", 12) atau null. */
function angkaFoto_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const m = String(v).replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** Kelebihan jarak dari tulisan testor: "150", "150 m", atau pecahan putaran ("1/2", "½ ptrn") = bagian dari 600 m. */
const FOTO_PECAHAN = { '½': [1, 2], '¼': [1, 4], '¾': [3, 4], '⅓': [1, 3], '⅔': [2, 3] };
// Tulisan tangan angka yang sering terbaca sebagai huruf oleh AI (mis. 460 terbaca "Ч60", 565 terbaca "S6S").
const FOTO_MIRIP_ANGKA = { y: '4', Y: '4', 'Ч': '4', 'ч': '4', S: '5', s: '5', o: '0', O: '0', D: '0', l: '1', I: '1', i: '1', '|': '1', z: '2', Z: '2', b: '6', G: '6', B: '8', g: '9', q: '9' };
function lebihFoto_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const t = String(v).trim();
  const simbol = Object.keys(FOTO_PECAHAN).filter((k) => t.indexOf(k) >= 0)[0];
  const pecahan = simbol ? FOTO_PECAHAN[simbol] : (t.match(/(\d+)\s*\/\s*(\d+)/) || []).slice(1).map(Number);
  if (pecahan.length === 2 && pecahan[1] >= 2 && pecahan[1] <= 10 && pecahan[0] < pecahan[1]) {
    return Math.round((600 * pecahan[0]) / pecahan[1]);
  }
  const tanpaSatuan = t.replace(/["'“”]/g, '').replace(/\s*(m|mtr|meter)\.?$/i, '').replace(/^[-–—_\s]+/, '').replace(/\s+/g, '');
  if (/^\d+([.,]\d+)?$/.test(tanpaSatuan)) return angkaFoto_(tanpaSatuan);
  const pola = new RegExp('^[0-9' + Object.keys(FOTO_MIRIP_ANGKA).join('').replace(/[|\\\]^-]/g, '\\$&') + ']+$');
  if ((/\d/.test(tanpaSatuan) || tanpaSatuan.length >= 2) && pola.test(tanpaSatuan)) {
    return Number(tanpaSatuan.split('').map((c) => FOTO_MIRIP_ANGKA[c] || c).join(''));
  }
  return null; // ada tulisan tapi bukan angka: ditandai ragu dan tulisan aslinya ditampilkan
}

/** Baris mentah hasil AI yang sudah dibersihkan, agar bisa dicocokkan ulang tanpa memanggil AI lagi.
    Skema AI memakai nama kolom yang jelas (jumlahX, kelebihanJarak); nama lama (putaran, lebih) tetap diterima. */
const FOTO_ALIAS = { putaran: 'jumlahX', lebih: 'kelebihanJarak' };
function mentahFoto_(hasil) {
  const ambil = (r, k) => (r[k] !== undefined && r[k] !== null && r[k] !== '' ? r[k] : r[FOTO_ALIAS[k]]);
  return (Array.isArray(hasil && hasil.baris) ? hasil.baris : []).slice(0, FOTO_MAKS_BARIS)
    .filter((r) => r && typeof r === 'object')
    .map((r) => {
      const o = { noDada: String(r.noDada === null || r.noDada === undefined ? '' : r.noDada).trim().slice(0, 10) };
      FOTO_ANGKA.forEach((k) => { o[k] = k === 'lebih' ? lebihFoto_(ambil(r, k)) : angkaFoto_(ambil(r, k)); });
      const teks = ambil(r, 'lebih');
      o.lebihTeks = String(r.lebihTeks || (typeof teks === 'string' ? teks : '')).trim().slice(0, 20);
      o.keterangan = String(r.keterangan || '').slice(0, 100);
      o.yakin = FOTO_YAKIN.indexOf(r.yakin) >= 0 ? r.yakin : 'rendah';
      return o;
    });
}

/** Lengkapi deteksi (jenis dari isi kolom, kelompok dari nomor dada yang cocok), lalu cocokkan; bila masih ragu, minta admin memilih. */
function hasilKelompok_(kegiatanId, det, mentah, catatan, mutu) {
  const m = mutu || mutuFoto_({});
  const d = { jenis: det.jenis, gelombang: det.gelombang, warna: det.warna };
  if (!d.jenis) {
    const ada = (ks) => mentah.some((r) => ks.some((k) => r[k] !== null));
    const a = ada(['putaran', 'lebih']);
    const b = ada(['pushUp', 'sitUp', 'shuttle']);
    d.jenis = a && !b ? 'A' : b && !a ? 'B' : '';
  }
  if (!d.gelombang || !d.warna) {
    const tebak = tebakKelompok_(kegiatanId, d, mentah);
    if (tebak) { d.gelombang = tebak.gelombang; d.warna = tebak.warna; }
  }
  const kelompok = d.gelombang && d.warna ? anggotaKelompok_(kegiatanId, d.gelombang, d.warna) : [];
  if (!d.jenis || !kelompok.length) {
    const kurang = [!d.jenis && 'jenis formulir', !d.gelombang && 'gelombang', !d.warna && 'warna'].filter(Boolean);
    return {
      perluPilih: true, deteksi: d, mentah: mentah, catatan: catatan.slice(0, 200), kualitas: m.kualitas, masalah: m.masalah,
      pesan: kurang.length ? 'Kop formulir tidak terbaca jelas (' + kurang.join(', ') + '). Pilih manual lalu cocokkan.'
        : 'Tidak ada peserta di gelombang ' + d.gelombang + ' warna ' + d.warna + '. Periksa pilihan lalu cocokkan.',
    };
  }
  const out = cocokkanFoto_(d.jenis, kelompok, { baris: mentah, catatan: catatan });
  out.deteksi = d;
  out.gelombang = d.gelombang;
  out.warna = d.warna;
  out.mentah = mentah;
  out.kualitas = m.kualitas;
  out.masalah = m.masalah;
  return out;
}

/** Kelompok di kegiatan ini yang memuat paling banyak nomor dada terbaca; null bila seri atau cocok kurang dari separuh. */
function tebakKelompok_(kegiatanId, d, mentah) {
  const norm = (v) => String(v).trim().replace(/^0+(?=\d)/, '');
  const nomor = mentah.map((r) => norm(r.noDada)).filter(Boolean);
  if (!nomor.length) return null;
  const skor = {};
  readRows_(SHEET.peserta, PES_COLS).forEach((p) => {
    if (p.kegiatanId !== kegiatanId || !p.gelombang || !p.warna) return;
    if (d.gelombang && String(p.gelombang) !== d.gelombang) return;
    if (d.warna && p.warna !== d.warna) return;
    if (nomor.indexOf(norm(p.noDada)) < 0) return;
    const k = p.gelombang + '|' + p.warna;
    skor[k] = (skor[k] || 0) + 1;
  });
  const urut = Object.keys(skor).sort((a, b) => skor[b] - skor[a]);
  if (!urut.length || skor[urut[0]] * 2 < nomor.length || (urut[1] && skor[urut[1]] === skor[urut[0]])) return null;
  const bagian = urut[0].split('|');
  return { gelombang: String(bagian[0]), warna: bagian[1] };
}

/** Aturan baca tabel per jenis formulir (urutan kolom sesuai cetakan aplikasi). Kunci tanda X diberikan di awal. */
function aturanFoto_(jenis) {
  const a = 'FORMULIR A (lari 12 menit). Kolom dari kiri: NO DADA | NAMA TARUNA | JENIS KELAMIN (L/P, abaikan) | PUTARAN (6 kotak sempit) | KELEBIHAN JARAK | KETERANGAN | TTD.\n' +
    'Cara testor mengisi: tiap putaran selesai (600 m) diberi satu huruf X di kotak PUTARAN, dari kiri. Setelah X terakhir testor menarik SATU garis horizontal ' +
    'melewati kotak yang tersisa sampai ke kolom KELEBIHAN JARAK, lalu menulis angka meter di ujung garis.\n' +
    'jumlahX = banyaknya huruf X di baris itu (biasanya 2 sampai 5). Itu BUKAN banyaknya kotak: kotak yang hanya dilewati garis atau kosong tidak dihitung. ' +
    'X TERAKHIR yang menjadi pangkal garis (garis menyambung dari X itu) TETAP dihitung. Contoh: "X X X X———325" = jumlahX 4; "X X X———320" = jumlahX 3. ' +
    'Cara menghitung: tunjuk tiap X dari kiri satu per satu (1, 2, 3, …) sampai titik garis horizontal dimulai. ' +
    'X kadang besar, miring, atau bersambung dengan X baris atas/bawah sehingga tampak seperti jaring; hitung X milik baris itu saja.\n' +
    'kelebihanJarak = angka tulisan tangan di kolom KELEBIHAN JARAK (di ujung kanan garis), mis. "325", "485", "320". Kolom ini terisi di hampir setiap baris peserta yang berlari: ' +
    'salin digitnya walau ragu (beri yakin "rendah"); "" hanya bila kolom benar-benar kosong. Angka 4 sering mirip y atau Ч, 5 mirip S, 0 mirip o; tulis sebagai digit. ' +
    'Bila angka ditimpa/dicoret lalu ditulis ulang, pakai angka pengganti dan beri yakin "rendah". Jangan tertukar dengan kolom KETERANGAN.\n' +
    'Baris yang namanya dicoret atau berketerangan SAKIT/IZIN: jumlahX dan kelebihanJarak "", salin keterangannya. Centang di kolom NAMA diabaikan.';
  const b = 'FORMULIR B. Kolom dari kiri: NO DADA | NAMA TARUNA | PUSH UP | SIT UP | SHUTTLE RUN | KETERANGAN | TTD.\n' +
    'pushUp = angka PUSH UP, sitUp = angka SIT UP (bilangan bulat, biasanya 10-60); shuttle = SHUTTLE RUN dalam detik (biasanya 14-30, koma = titik desimal). Tulis sebagai teks digit.';
  if (jenis === 'A') return a;
  if (jenis === 'B') return b;
  return a + '\n' + b + '\nKolom milik formulir lain = "".';
}

function aturanUmumFoto_() {
  return 'Satu item "baris" untuk tiap baris yang punya nomor tercetak di kolom NO DADA. Baca baris demi baris, jangan menggeser angka ke baris lain.\n' +
    'Angka dicoret lalu ditulis ulang: pakai yang terakhir. Sel kosong = "". Tulisan yang sulit dibaca tetap disalin sebaik mungkin dengan yakin "rendah"; jangan mengarang angka untuk sel kosong.\n' +
    'yakin: "tinggi" HANYA bila setiap digit di baris itu terbaca tanpa ragu; "sedang" bila ada digit yang mirip angka lain (1/7, 3/8, 5/6, 0/6); "rendah" bila meragukan.\n' +
    'kualitas = "kurang" bila gambar buram, gelap, silau, miring, terpotong, atau banyak tulisan sulit dibaca, dan sebutkan alasannya singkat di "masalah"; selain itu "jelas".\n' +
    'keterangan = isi kolom KETERANGAN singkat. Abaikan NAMA, TTD, kop surat, dan catatan cetak.';
}

/** Template tetap (ringkas, hemat token) untuk formulir A/B cetakan aplikasi ini; AI tidak punya memori antar-panggilan. */
function promptOtomatis_() {
  return 'Foto/scan formulir ujian kesamaptaan taruna PPI Madiun yang dicetak lalu diisi tangan testor.\n' +
    'KOP: judul FORMULIR UJIAN KESAMAPTAAN "A" (LARI 12 MENIT) atau "B"; baris "GELOMBANG: <angka romawi>" dan "WARNA NO. DADA: <warna>".\n' +
    'kepala.jenis = "A" atau "B"; kepala.gelombang = angka romawi persis tertulis; kepala.warna = warna persis tertulis; tak terbaca = "".\n' +
    aturanFoto_('') + '\n' + aturanUmumFoto_();
}

/** Satu penyedia AI dengan kredensialnya dari Properti skrip; null bila kuncinya belum diisi. */
function aiDari_(props, nama, model) {
  if (nama === 'cloudflare') {
    const akun = String(props.getProperty('CF_ACCOUNT_ID') || '').trim();
    const token = String(props.getProperty('CF_API_TOKEN') || '').trim();
    if (!/^[0-9a-f]{32}$/i.test(akun) || !token) return null;
    const m = String(model || props.getProperty('CF_MODEL') || CF_MODEL_BAWAAN).trim();
    return { nama: nama, akun: akun, token: token, model: m, label: 'Cloudflare ' + m.split('/').pop(), kunci: 'ai_istirahat_cf_' + m.replace(/[^A-Za-z0-9]/g, '_').slice(0, 80) };
  }
  if (nama === 'gemini') {
    const key = String(props.getProperty('GEMINI_API_KEY') || '').trim();
    if (!key) return null;
    const m = String(model || props.getProperty('GEMINI_MODEL') || GEMINI_MODEL_BAWAAN).trim();
    return { nama: nama, key: key, model: m, label: 'Gemini ' + m, kunci: 'ai_istirahat_gm_' + m.replace(/[^A-Za-z0-9]/g, '_').slice(0, 80) };
  }
  const o = OPENAI_KOMPATIBEL[nama];
  if (o) {
    const token = String(props.getProperty(o.kunci) || '').trim();
    if (!token) return null;
    const m = String(model || props.getProperty(o.model) || o.bawaan).trim();
    return { nama: nama, token: token, model: m, url: o.url, maksToken: o.maksToken, label: o.judul + ' ' + m.split('/').pop(),
      kunci: 'ai_istirahat_' + nama + '_' + m.replace(/[^A-Za-z0-9]/g, '_').slice(0, 80) };
  }
  return null;
}

/** Urutan AI: AI_PENYEDIA dulu, lalu cadangan. AI_CADANGAN (mis. "groq,github,gemini") mengatur cadangan; bila kosong, semua
    penyedia lain yang kuncinya terisi dipakai otomatis dengan urutan Cloudflare, Groq, GitHub Models, Gemini. CF_MODEL_CADANGAN / GEMINI_MODEL_CADANGAN menambah model kedua di penyedia sama. */
function daftarAi_() {
  const props = PropertiesService.getScriptProperties();
  const pilih = String(props.getProperty('AI_PENYEDIA') || '').trim().toLowerCase();
  const utama = pilih || (props.getProperty('CF_API_TOKEN') ? 'cloudflare' : 'gemini');
  if (AI_URUTAN.indexOf(utama) < 0) throw fail_('setup', 'AI_PENYEDIA harus salah satu dari: ' + AI_URUTAN.join(', ') + '.');
  const lain = AI_CADANGAN_BAWAAN.filter((x) => x !== utama).join(',');
  const cadangan = String(props.getProperty('AI_CADANGAN') || lain).toLowerCase().split(/[\s,;]+/)
    .filter((x) => AI_URUTAN.indexOf(x) >= 0);
  const daftar = [];
  const tambah = (ai) => { if (ai && !daftar.some((x) => x.kunci === ai.kunci)) daftar.push(ai); };
  // Penyedia format OpenAI boleh berisi beberapa model, mis. EXPLABS_MODEL = "anthropic/claude-…, qwen3.8-27b": dicoba berurutan.
  const tambahSemua = (nama) => {
    const o = OPENAI_KOMPATIBEL[nama];
    const model = o ? String(props.getProperty(o.model) || o.bawaan).split(/[\s,;]+/).filter(Boolean) : [''];
    model.forEach((m) => tambah(aiDari_(props, nama, m)));
  };
  tambahSemua(utama);
  if (!daftar.length) {
    throw fail_('setup', utama === 'cloudflare'
      ? 'Cloudflare belum diatur. Isi CF_ACCOUNT_ID dan CF_API_TOKEN di Apps Script: Setelan proyek > Properti skrip.'
      : OPENAI_KOMPATIBEL[utama] ? 'Isi ' + OPENAI_KOMPATIBEL[utama].kunci + ' di Apps Script: Setelan proyek > Properti skrip.'
      : 'Kunci AI belum diatur. Isi CF_ACCOUNT_ID dan CF_API_TOKEN (Cloudflare, gratis) atau GEMINI_API_KEY di Apps Script: Setelan proyek > Properti skrip.');
  }
  const modelKedua = (nama) => props.getProperty(nama === 'cloudflare' ? 'CF_MODEL_CADANGAN' : 'GEMINI_MODEL_CADANGAN');
  tambah(modelKedua(utama) && aiDari_(props, utama, modelKedua(utama)));
  cadangan.forEach((nama) => {
    tambahSemua(nama);
    tambah(modelKedua(nama) && aiDari_(props, nama, modelKedua(nama)));
  });
  return daftar;
}

/** Penyedia AI utama (nama lama, dipakai cekAI). */
function penyediaAi_() {
  return daftarAi_()[0];
}

function promptFoto_(jenis, gel, warna, kelompok) {
  const nomor = kelompok.map((p) => String(p.noDada)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).join(', ');
  return 'Foto/scan formulir ujian kesamaptaan taruna PPI Madiun yang dicetak lalu diisi tangan testor. ' +
    'Gelombang ' + gel + ', warna nomor dada ' + warna + '. Nomor dada yang tercetak di kolom NO DADA seharusnya: ' + nomor + '.\n' +
    aturanFoto_(jenis) + '\n' + aturanUmumFoto_();
}

function skemaFoto_(jenis, gaya) {
  const json = gaya === 'json';
  const t = (tipe) => (json ? tipe.toLowerCase() : tipe);
  // Semua kolom nilai berupa teks WAJIB ("" bila kosong): kolom opsional/nullable sering dilewati model sehingga kelebihan jarak selalu kosong.
  const teks = { type: t('STRING') };
  const kolomA = { jumlahX: teks, kelebihanJarak: teks };
  const kolomB = { pushUp: teks, sitUp: teks, shuttle: teks };
  const nilai = jenis === 'A' ? kolomA : jenis === 'B' ? kolomB : Object.assign({}, kolomA, kolomB);
  const kepala = jenis ? {} : {
    kepala: {
      type: t('OBJECT'),
      properties: { jenis: { type: t('STRING') }, gelombang: { type: t('STRING') }, warna: { type: t('STRING') } },
    },
  };
  return {
    type: t('OBJECT'),
    properties: Object.assign({}, kepala, {
      kualitas: { type: t('STRING'), enum: FOTO_KUALITAS },
      masalah: { type: t('STRING') },
      baris: {
        type: t('ARRAY'),
        items: {
          type: t('OBJECT'),
          properties: Object.assign({ noDada: { type: t('STRING') } }, nilai, {
            keterangan: { type: t('STRING') },
            yakin: { type: t('STRING'), enum: FOTO_YAKIN },
          }),
          required: ['noDada'].concat(Object.keys(nilai), ['keterangan', 'yakin']),
        },
      },
      catatan: { type: t('STRING') },
    }),
    required: jenis ? ['kualitas', 'baris'] : ['kepala', 'kualitas', 'baris'],
  };
}

/** Teks jawaban model menjadi objek: pagar ```json dan teks di luar {...} dibuang. Jawaban yang terpotong
    (batas token) diselamatkan sampai baris terakhir yang utuh dan ditandai _terpotong. */
function jsonDariTeks_(teks) {
  const t = String(teks || '');
  const awal = t.indexOf('{');
  const isi = awal >= 0 ? t.slice(awal).replace(/\s*```\s*$/, '') : '';
  try {
    return JSON.parse(isi);
  } catch (e) { /* teks tambahan setelah JSON? coba sampai } terakhir */ }
  try {
    return JSON.parse(isi.slice(0, isi.lastIndexOf('}') + 1));
  } catch (e) { /* coba selamatkan di bawah */ }
  const tumpuk = [];
  let dalamTeks = false;
  let lolos = false;
  let titik = -1;
  let penutup = '';
  for (let i = 0; i < isi.length; i++) {
    const c = isi[i];
    if (dalamTeks) {
      if (lolos) lolos = false;
      else if (c === '\\') lolos = true;
      else if (c === '"') dalamTeks = false;
      continue;
    }
    if (c === '"') dalamTeks = true;
    else if (c === '{' || c === '[') tumpuk.push(c);
    else if (c === '}' || c === ']') {
      tumpuk.pop();
      // objek baris selesai: kita berada lagi di dalam larik "baris" (kedalaman { [ )
      if (c === '}' && tumpuk.length === 2 && tumpuk[1] === '[') {
        titik = i;
        penutup = ']}';
      }
    }
  }
  if (titik > 0) {
    try {
      const obj = JSON.parse(isi.slice(0, titik + 1) + penutup);
      obj._terpotong = true;
      return obj;
    } catch (e) { /* tetap gagal */ }
  }
  console.error('Jawaban AI tidak bisa diurai (' + t.length + ' karakter): ' + t.slice(0, 200));
  throw fail_('ai', 'Jawaban AI tidak bisa dibaca (kemungkinan terpotong atau gambar sulit dibaca). Tekan Baca ulang; bila tetap gagal, foto/scan ulang lebih jelas dan lurus.');
}

function urlCloudflare_(ai) {
  if (!/^@[a-z0-9-]+\/[A-Za-z0-9._-]+\/[A-Za-z0-9._:-]+$/.test(ai.model)) throw fail_('setup', 'CF_MODEL tidak valid, contoh: ' + CF_MODEL_BAWAAN);
  return 'https://api.cloudflare.com/client/v4/accounts/' + ai.akun + '/ai/run/' + ai.model;
}

/** UrlFetchApp dengan coba ulang untuk gangguan jaringan dan galat 5xx; URL (berisi Account ID) tidak ikut ke pesan galat. */
function ambilAi_(url, opsi, nama, coba) {
  const kali = coba || AI_COBA;
  let res = null;
  for (let i = 1; i <= kali; i++) {
    try {
      res = UrlFetchApp.fetch(url, opsi);
    } catch (e) {
      console.error(nama + ' tidak terjangkau (percobaan ' + i + '): ' + String(e && e.message).replace(url, '<url>'));
      res = null;
    }
    if (res && res.getResponseCode() < 500) return res;
    if (i < kali) Utilities.sleep(AI_JEDA_MS);
  }
  if (res) return res;
  throw fail_('ai', 'Gagal menghubungi layanan AI ' + nama + ' (gangguan jaringan sesaat). Tekan Baca ulang.');
}

/** Cloudflare Workers AI (kuota gratis 10.000 neuron per hari; data tidak dipakai untuk melatih model). */
function panggilCloudflare_(ai, prompt, mime, data, skema, coba) {
  const res = ambilAi_(urlCloudflare_(ai), {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ai.token },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } },
      ] }],
      response_format: { type: 'json_schema', json_schema: { name: 'formulir_kesamaptaan', schema: skema } },
      temperature: 0,
      max_completion_tokens: CF_MAKS_TOKEN_KELUAR,
    }),
  }, 'Cloudflare', coba);
  const code = res.getResponseCode();
  let body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { body = {}; }
  if (code !== 200 || body.success === false) {
    const galat = (body.errors || [])[0] || {};
    const pesan = String(galat.message || 'HTTP ' + code).slice(0, 160);
    console.error('Cloudflare AI gagal ' + code + ' (' + galat.code + '): ' + pesan);
    if (galat.code === 3036 || /daily free allocation|neurons/i.test(pesan)) {
      const e = fail_('busy', 'Kuota gratis harian Cloudflare (10.000 neuron) sudah habis. Coba lagi besok setelah pukul 07.00 WIB, atau input manual.');
      e.kuotaAkun = true;
      throw e;
    }
    if (galat.code === 5035) throw fail_('ai', 'Model ' + ai.model + ' hanya untuk akun Cloudflare berbayar. Kosongkan CF_MODEL untuk memakai model gratis bawaan.');
    if (code === 429) throw fail_('busy', 'Server AI Cloudflare sedang penuh. Coba lagi sebentar.');
    if (code === 413) throw fail_('bad_request', 'Foto terlalu besar untuk Cloudflare. Foto ulang dengan jarak sedikit lebih jauh.');
    if (code === 401 || code === 403) throw fail_('ai', 'Cloudflare menolak token (periksa CF_API_TOKEN berizin Workers AI dan CF_ACCOUNT_ID): ' + pesan);
    if (code >= 400 && code < 500) throw fail_('ai', 'Cloudflare menolak permintaan (periksa CF_MODEL): ' + pesan);
    throw fail_('ai', 'Layanan AI Cloudflare sedang bermasalah. Coba lagi.');
  }
  const hasil = body.result || {};
  const pilihan = (hasil.choices || [])[0];
  const isi = pilihan ? (pilihan.message || {}).content : hasil.response;
  return isi && typeof isi === 'object' ? isi : jsonDariTeks_(isi);
}

function panggilGemini_(key, model, prompt, mime, data, skema, coba) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const res = ambilAi_(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': key },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: data } }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: skema },
    }),
  }, 'Gemini', coba);
  const code = res.getResponseCode();
  let body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { body = {}; }
  if (code !== 200) {
    const pesan = String((body.error && body.error.message) || 'HTTP ' + code).slice(0, 160);
    console.error('Gemini gagal ' + code + ': ' + pesan);
    if (code === 429) throw fail_('busy', 'Kuota Gemini habis atau terlalu banyak permintaan. Coba lagi sebentar.');
    if (code === 402) throw fail_('ai', 'Saldo/kredit Gemini habis. Isi ulang kredit atau atur billing di AI Studio (ai.studio/projects), lalu coba lagi.');
    if (code >= 400 && code < 500) throw fail_('ai', 'Gemini menolak permintaan (periksa GEMINI_API_KEY dan GEMINI_MODEL): ' + pesan);
    throw fail_('ai', 'Layanan Gemini sedang bermasalah. Coba lagi.');
  }
  const kandidat = (body.candidates || [])[0] || {};
  return jsonDariTeks_(((kandidat.content || {}).parts || []).map((x) => x.text || '').join(''));
}

/** Groq / GitHub Models (format OpenAI). Mode JSON umum (json_object) dipakai karena tidak semua model menerima json_schema;
    bentuk jawaban dijelaskan lewat skema di prompt. */
function panggilOpenAi_(ai, prompt, mime, data, skema, coba) {
  if (!/^[A-Za-z0-9._:\/-]+$/.test(ai.model)) throw fail_('setup', 'Nama model ' + ai.label + ' tidak valid.');
  const prop = OPENAI_KOMPATIBEL[ai.nama];
  const judul = prop.judul;
  const kirim = (ekstra) => ambilAi_(ai.url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ai.token },
    muteHttpExceptions: true,
    payload: JSON.stringify(Object.assign({
      model: ai.model,
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt + '\nJawab HANYA dengan satu objek JSON valid (tanpa teks lain), semua kolom wajib ada, dengan bentuk persis seperti contoh ini:\n' + JSON.stringify(contohSkema_(skema)) },
        { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } },
      ] }],
    }, prop.minimal ? {} : prop.badan || { response_format: { type: 'json_object' }, temperature: 0, max_tokens: ai.maksToken }, ekstra || {})),
  }, judul, coba);
  let ekstra = prop.ekstra;
  let res;
  let code;
  let body;
  const jalankan = () => {
    res = kirim(ekstra);
    code = res.getResponseCode();
    try { body = JSON.parse(res.getContentText()); } catch (e) { body = null; }
  };
  jalankan();
  if (code === 400 && ekstra) { ekstra = null; jalankan(); } // model tak mengenal opsi tambahan (mis. opsi berpikir): kirim tanpa opsi
  const tunggu = code === 429 ? jedaLimit_(body) : 0;
  if (tunggu) { Utilities.sleep(tunggu); jalankan(); } // limit token per menit: tunggu sesuai saran penyedia lalu coba sekali lagi
  if (code === 200 && (!body || !Array.isArray(body.choices))) {
    console.error(judul + ' menjawab bukan JSON chat: ' + res.getContentText().slice(0, 120));
    throw fail_('ai', judul + ' tidak melayani permintaan (jawaban server: "' + res.getContentText().slice(0, 40) + '"). Layanan ini kemungkinan sudah dihentikan; hapus ' + prop.kunci + '.');
  }
  body = body || {};
  if (code !== 200) {
    const g = body.error || {};
    const pesan = String(g.message || (typeof body.error === 'string' ? body.error : '') || 'HTTP ' + code).slice(0, 200);
    console.error(judul + ' gagal ' + code + ': ' + pesan);
    if (code === 429) throw fail_('busy', 'Limit ' + judul + ' tercapai (' + pesan.slice(0, 140) + ').');
    if (code === 402) { // saldo habis / akun belum diverifikasi: berlaku untuk semua model di akun ini
      const e = fail_('busy', judul + ': akun belum diverifikasi atau saldo habis (HTTP 402). ' + pesan.slice(0, 80));
      e.kuotaAkun = true;
      throw e;
    }
    if (code === 401 || code === 403) throw fail_('ai', judul + ' menolak token (periksa ' + prop.kunci + '): ' + pesan);
    if (code === 404 || code === 410) throw fail_('ai', 'Model ' + ai.model + (code === 410 ? ' sudah dipensiunkan' : ' tidak ada') + ' di ' + judul + '. Isi ' + prop.model + ' dengan model yang bisa membaca gambar (lihat daftar di log cekAI).');
    if (code === 413) throw fail_('bad_request', 'Foto terlalu besar untuk ' + judul + ' (' + pesan.slice(0, 120) + ').');
    if (code >= 400 && code < 500) throw fail_('ai', judul + ' menolak permintaan: ' + pesan);
    throw fail_('ai', 'Layanan ' + judul + ' sedang bermasalah (' + pesan.slice(0, 120) + ').');
  }
  const pilihan = (body.choices || [])[0] || {};
  const msg = pilihan.message || {};
  // Model penalaran kadang mengosongkan content dan menaruh semuanya di reasoning_content: JSON terakhir di sana dipakai.
  const isi = msg.content || jsonPenalaran_(msg.reasoning_content);
  if (isi && typeof isi === 'object') return isi;
  // Model penalaran (mis. Qwen) bisa menaruh <think>…</think> sebelum JSON; buang agar kurung kurawal di dalamnya tidak terbaca.
  const teks = String(isi || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '');
  try {
    return jsonDariTeks_(teks);
  } catch (e) {
    const sebab = pilihan.finish_reason || '';
    console.error(judul + ' jawaban tak terbaca (finish_reason=' + sebab + ', ' + teks.length + ' huruf): ' + teks.slice(0, 300) + (msg.refusal ? ' | refusal: ' + msg.refusal : ''));
    if (sebab === 'content_filter' || msg.refusal) throw fail_('ai', judul + ' menolak gambar ini (filter konten).');
    if (sebab === 'length') throw fail_('ai', 'Jawaban ' + judul + ' terpotong (batas token).');
    throw fail_('ai', 'Jawaban ' + judul + ' tidak bisa dibaca' + (teks.trim() ? '' : ' (kosong)') + (sebab ? ' [' + sebab + ']' : '') + '.');
  }
}

/** Objek jawaban terakhir ({"kepala"… atau {"kualitas"…) di dalam teks penalaran; '' bila tidak ada. */
function jsonPenalaran_(teks) {
  const t = String(teks || '');
  let i = -1;
  const pola = /\{\s*"(kepala|kualitas)"/g;
  let m;
  while ((m = pola.exec(t))) i = m.index;
  return i >= 0 ? t.slice(i) : '';
}

/** Jeda (ms) dari pesan limit, mis. "Please try again in 12.5s" atau "in 850ms"; 0 bila tidak ada atau lebih dari 45 detik. */
const AI_JEDA_LIMIT_MAKS_MS = 45000;
function jedaLimit_(body) {
  const m = String((body && body.error && body.error.message) || '').match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)\b/i);
  if (!m) return 0;
  const ms = Number(m[1] || 0) * 60000 + Number(m[2]) * (m[3].toLowerCase() === 'ms' ? 1 : 1000) + 500;
  return ms <= AI_JEDA_LIMIT_MAKS_MS ? Math.ceil(ms) : 0;
}

/** Contoh jawaban dari skema (lebih mudah diikuti model daripada JSON Schema mentah). */
function contohSkema_(sk) {
  if (!sk) return '';
  const tipe = Array.isArray(sk.type) ? sk.type[0] : String(sk.type || '').toLowerCase();
  if (sk.enum) return sk.enum[0];
  if (tipe === 'object') {
    const o = {};
    Object.keys(sk.properties || {}).forEach((k) => { o[k] = contohSkema_(sk.properties[k]); });
    return o;
  }
  if (tipe === 'array') return [contohSkema_(sk.items)];
  if (tipe === 'integer' || tipe === 'number') return 0;
  return '';
}

/** Cocokkan baris hasil AI dengan peserta kelompok lewat nomor dada; nilai di luar batas ditandai, tidak disimpan. */
function cocokkanFoto_(jenis, kelompok, hasil) {
  const norm = (v) => String(v === null || v === undefined ? '' : v).trim().replace(/^0+(?=\d)/, '');
  const byNo = new Map(kelompok.map((p) => [norm(p.noDada), p]));
  const peta = jenis === 'A' ? { lariPutaran: 'putaran', lariLebih: 'lebih' } : { pushUp: 'pushUp', sitUp: 'sitUp', shuttle: 'shuttle' };
  const terlihat = new Set();
  const asing = [];
  const baris = [];
  (Array.isArray(hasil && hasil.baris) ? hasil.baris : []).slice(0, FOTO_MAKS_BARIS).forEach((r) => {
    const no = norm(r && r.noDada).slice(0, 10);
    const p = byNo.get(no);
    if (!p) { if (no && asing.indexOf(no) < 0) asing.push(no); return; }
    if (terlihat.has(p.id)) return;
    terlihat.add(p.id);
    const nilai = {};
    const salah = [];
    const ragu = [];
    Object.keys(peta).forEach((field) => {
      const v = r[peta[field]];
      if (v === null || v === undefined || v === '') return;
      try { nilai[field] = clean_(field, v); } catch (e) { salah.push(field); return; }
      const w = FOTO_WAJAR[field];
      if (w && (nilai[field] < w[0] || nilai[field] > w[1])) ragu.push(field);
    });
    const lebihTeks = jenis === 'A' ? String(r.lebihTeks || '') : '';
    if (lebihTeks && nilai.lariLebih === undefined && salah.indexOf('lariLebih') < 0 && ragu.indexOf('lariLebih') < 0) ragu.push('lariLebih');
    let yakin = FOTO_YAKIN.indexOf(r.yakin) >= 0 ? r.yakin : 'rendah';
    if (ragu.length) yakin = 'rendah';
    baris.push({
      pesertaId: p.id, noDada: p.noDada, nama: p.nama, nilai: nilai, salah: salah, ragu: ragu, lebihTeks: lebihTeks,
      keterangan: String(r.keterangan || '').slice(0, 100),
      yakin: yakin,
    });
  });
  const hilang = kelompok.filter((p) => !terlihat.has(p.id)).map((p) => ({ pesertaId: p.id, noDada: p.noDada, nama: p.nama }));
  return { jenis: jenis, baris: baris, asing: asing, hilang: hilang, catatan: String((hasil && hasil.catatan) || '').slice(0, 200) };
}

/** Jalankan sekali dari editor setelah mengisi kunci AI: memberi izin akses internet dan menguji SEMUA AI (utama dan cadangan). */
function cekAI() {
  const teks = 'Jawab satu kata: siap';
  let kode = 0;
  const dilist = {};
  daftarAi_().forEach((ai, i) => {
    let res;
    try {
      res = OPENAI_KOMPATIBEL[ai.nama]
      ? UrlFetchApp.fetch(ai.url, {
        method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + ai.token }, muteHttpExceptions: true,
        payload: JSON.stringify(Object.assign({ model: ai.model, messages: [{ role: 'user', content: teks }] }, OPENAI_KOMPATIBEL[ai.nama].minimal ? {} : { max_tokens: 256 }, OPENAI_KOMPATIBEL[ai.nama].ekstra || {})),
      })
      : ai.nama === 'cloudflare'
      ? UrlFetchApp.fetch(urlCloudflare_(ai), {
        method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + ai.token }, muteHttpExceptions: true,
        payload: JSON.stringify({ messages: [{ role: 'user', content: teks }], max_completion_tokens: 64 }),
      })
      : UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(ai.model) + ':generateContent', {
        method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': ai.key }, muteHttpExceptions: true,
        payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: teks }] }] }),
      });
    } catch (e) {
      Logger.log((i ? 'CADANGAN ' + i : 'UTAMA') + ' ' + ai.label + ' tidak terjangkau: ' + String(e && e.message).split('https://')[0]);
      return;
    }
    Logger.log((i ? 'CADANGAN ' + i : 'UTAMA') + ' ' + ai.label + ' menjawab HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    if (OPENAI_KOMPATIBEL[ai.nama] && (res.getResponseCode() === 404 || res.getResponseCode() === 410 || (ai.nama === 'explabs' && !dilist[ai.nama]))) {
      dilist[ai.nama] = true;
      logModelOpenAi_(ai);
    }
    if (i === 0) kode = res.getResponseCode();
  });
  return kode;
}

/** Model salah/dipensiunkan: tampilkan daftar model yang tersedia di akun itu agar admin bisa memilih nama untuk GROQ_MODEL/GITHUB_MODEL. */
function logModelOpenAi_(ai) {
  const o = OPENAI_KOMPATIBEL[ai.nama];
  const url = ai.nama === 'github' ? 'https://models.github.ai/catalog/models' : o.url.replace(/chat\/completions$/, 'models');
  try {
    const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ai.token }, muteHttpExceptions: true });
    const body = JSON.parse(res.getContentText());
    const daftar = (Array.isArray(body) ? body : body.data || []).map((m) => {
      const masuk = m.supported_input_modalities || m.input_modalities || (m.architecture && m.architecture.input_modalities) || [];
      // Daftar tanpa info modalitas (mis. NVIDIA): tebak dari nama model.
      const tebak = !masuk.length && /(^|[-/_.])(vl|vlm|vision|multimodal|omni|maverick|scout|pixtral)([-/_.]|$)|gemma-3|phi-4-multimodal|nemotron.*vl|kimi-k2\.5/i.test(String(m.id));
      return String(m.id) + (masuk.indexOf('image') >= 0 ? ' [gambar]' : tebak ? ' [gambar?]' : '');
    });
    Logger.log('   Model tersedia di ' + o.judul + ' (isi ' + o.model + ' dengan satu atau beberapa model yang bisa membaca gambar, pisahkan koma): ' + daftar.join(', '));
  } catch (e) {
    Logger.log('   Daftar model ' + o.judul + ' tidak bisa diambil.');
  }
}

/** Nama lama, tetap ada agar petunjuk sebelumnya masih berlaku. */
function cekGemini() {
  return cekAI();
}

/* ---------------- tanda tangan testor ---------------- */

function cleanTtd_(ttd) {
  const v = String(ttd || '');
  if (v.indexOf(TTD_PREFIX) !== 0 || v.length > TTD_MAX || !/^[A-Za-z0-9+/=]+$/.test(v.slice(TTD_PREFIX.length))) {
    throw fail_('invalid', 'Tanda tangan tidak valid atau terlalu besar. Coba ulangi tanda tangan.');
  }
  return v;
}

/** Testor menyimpan TTD-nya sekali untuk kegiatan ini; hanya admin yang bisa menimpa atau menghapusnya. */
function simpanTtd_(kegiatanId, testorId, ttd, role) {
  const v = cleanTtd_(ttd);
  const all = readRows_(SHEET.testor, TES_COLS);
  const i = all.findIndex((x) => x.id === String(testorId || '') && x.kegiatanId === kegiatanId);
  if (i < 0) throw fail_('not_found', 'Penugasan testor tidak ditemukan.');
  if (all[i].ttd && role !== 'admin') throw fail_('forbidden', 'Tanda tangan sudah tersimpan. Minta admin menghapusnya bila perlu diulang.');
  all[i] = { ...all[i], ttd: v };
  rewrite_(SHEET.testor, TES_COLS, all);
  return publicTestor_(all[i]);
}

/* ---------------- masuk testor: nama -> NIP -> TTD -> PIN kegiatan ---------------- */

function normNip_(v) {
  return String(v || '').replace(/\D/g, '');
}

function normNama_(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function cocok_(t, nama, nip) {
  return normNama_(t.nama) === normNama_(nama) && normNip_(t.nip) !== '' && normNip_(t.nip) === normNip_(nip);
}

/** Penugasan testor pada kegiatan yang dibuat dalam NAMA_TESTOR_HARI hari terakhir. */
function testorAktif_() {
  const batas = now_() - NAMA_TESTOR_HARI * 86400000;
  const keg = new Set(readRows_(SHEET.kegiatan, KEG_COLS).filter((k) => (k.createdAt || 0) >= batas).map((k) => k.id));
  sheetOrCreate_(SHEET.testor, TES_COLS);
  return readRows_(SHEET.testor, TES_COLS).filter((t) => keg.has(t.kegiatanId));
}

function namaTestor_() {
  const cache = CacheService.getScriptCache();
  const raw = cache.get(CACHE_NAMA);
  if (raw) return JSON.parse(raw);
  const names = [...new Set(testorAktif_().map((t) => t.nama))].sort((a, b) => a.localeCompare(b, 'id'));
  cache.put(CACHE_NAMA, JSON.stringify(names), CACHE_PENDEK_S);
  return names;
}

function gagalVerifikasi_() {
  const { cache, n } = throttle_();
  cache.put('fail', String(n + 1), 600);
  return fail_('auth', 'Nama dan NIP tidak cocok. Periksa kembali NIP Anda.');
}

function cekTestor_(req) {
  throttle_();
  const list = testorAktif_().filter((t) => cocok_(t, req.nama, req.nip));
  if (!list.length) throw gagalVerifikasi_();
  return { nama: list[0].nama, perluTtd: list.some((t) => !t.ttd) };
}

/** Satu formulir masuk: PIN admin langsung admin; PIN kegiatan + nama + NIP untuk testor (TTD bila belum ada). */
function masukTestor_(req) {
  const who = whoIs_(req);
  if (who.role === 'admin') return { role: 'admin', kegiatan: listKegiatan_() };
  const all = readRows_(SHEET.testor, TES_COLS);
  const diKegiatan = all.filter((t) => t.kegiatanId === who.kegiatanId);
  if (!diKegiatan.length) return testorPayload_(who.kegiatanId);
  if (!String(req.nama || '').trim() || !normNip_(req.nip)) throw fail_('perlu_nama', 'Kegiatan ini memakai penugasan testor. Pilih nama Anda dan isi NIP.');
  const idx = all.map((t, i) => (t.kegiatanId === who.kegiatanId && cocok_(t, req.nama, req.nip) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) {
    if (!testorAktif_().some((t) => cocok_(t, req.nama, req.nip))) throw gagalVerifikasi_();
    throw fail_('forbidden', 'Anda tidak ditugaskan pada kegiatan dengan PIN ini. Hubungi admin.');
  }
  if (idx.some((i) => !all[i].ttd)) {
    if (!req.ttd) throw fail_('ttd_perlu', 'Tanda tangan diperlukan untuk kegiatan ini.');
    const ttd = cleanTtd_(req.ttd);
    idx.forEach((i) => { if (!all[i].ttd) all[i] = { ...all[i], ttd }; });
    rewrite_(SHEET.testor, TES_COLS, all);
  }
  const tugas = idx.map((i) => publicTestor_(all[i]));
  return { ...testorPayload_(who.kegiatanId), me: tugas[0], tugas };
}

/* ---------------- TTD peserta (pos TTD Peserta) ---------------- */

function simpanTtdPeserta_(req, who) {
  let oleh = 'Admin';
  let testorId = '';
  if (who.role !== 'admin') {
    const daftar = listTestor_(req.kegiatanId);
    const dipakai = daftar.find((x) => x.id === String(req.testorId || ''));
    const t = dipakai && daftar.find((x) => orangSama_(x, dipakai) && x.pos === 'TTD');
    if (daftar.length && !t) throw fail_('forbidden', 'Hanya petugas pos TTD Peserta yang dapat menyimpan tanda tangan peserta.');
    oleh = t ? t.nama : 'Testor';
    testorId = t ? t.id : '';
  }
  const ttd = cleanTtd_(req.ttd);
  const sh = sheet_(SHEET.peserta);
  const last = sh.getLastRow();
  const ids = last < 2 ? [] : sh.getRange(2, 1, last - 1, 2).getValues();
  const idx = ids.findIndex((r) => String(r[0]) === String(req.pesertaId) && String(r[1]) === req.kegiatanId);
  if (idx < 0) throw fail_('not_found', 'Peserta tidak ditemukan.');
  const range = sh.getRange(idx + 2, 1, 1, PES_COLS.length);
  const cur = {};
  range.getValues()[0].forEach((v, i) => { cur[PES_COLS[i]] = cell_(PES_COLS[i], v); });
  cur.adaTtdPeserta = 'ya';
  cur.updatedAt = now_();
  range.setValues([toRow_(PES_COLS, cur)]);

  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  const rows = readRows_(SHEET.ttdPeserta, TTP_COLS).filter((r) => !(r.pesertaId === cur.id && r.kegiatanId === req.kegiatanId));
  rows.push({ pesertaId: cur.id, kegiatanId: req.kegiatanId, ttd, oleh, waktu: waktu_() });
  rewrite_(SHEET.ttdPeserta, TTP_COLS, rows);
  appendLog_([[waktu_(), req.kegiatanId, testorId, oleh, testorId ? 'TTD' : '', cur.id, cur.nama, 'ttdPeserta=disimpan']]);
  bumpVersion_(req.kegiatanId);
  return { peserta: cur, v: currentVersion_(req.kegiatanId) };
}

function ambilTtdPeserta_(kegiatanId) {
  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  return readRows_(SHEET.ttdPeserta, TTP_COLS).filter((r) => r.kegiatanId === kegiatanId && r.pesertaId !== KOOR_TTD_ID).map((r) => ({ pesertaId: r.pesertaId, ttd: r.ttd }));
}

/* ---------------- kegiatan selesai ---------------- */

function cekTerbuka_(kegiatanId) {
  const k = kegiatanCache_().find((x) => x.id === kegiatanId);
  if (k && k.selesai) throw fail_('selesai', 'Kegiatan sudah dinyatakan selesai oleh admin. Input dikunci.');
}

function setSelesai_(kegiatanId, selesai) {
  const all = readRows_(SHEET.kegiatan, KEG_COLS);
  const i = all.findIndex((k) => k.id === kegiatanId);
  if (i < 0) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
  all[i] = { ...all[i], selesai: selesai ? now_() : null, updatedAt: now_() };
  rewrite_(SHEET.kegiatan, KEG_COLS, all);
  bumpVersion_(kegiatanId);
  return all[i];
}

/* ---------------- inventaris rompi ---------------- */

function normWarnaRompi_(v) {
  const t = String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return WARNA_ROMPI.find((w) => w.toLowerCase() === t) || '';
}

function normStatusRompi_(v) {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return 'Tersedia';
  return STATUS_ROMPI.find((x) => x.toLowerCase() === t) || '';
}

/** Baris inventaris yang valid, warna dan status dirapikan; baris yang tidak dikenali dilewati. */
function listRompi_() {
  sheetOrCreate_(SHEET.rompi, RMP_COLS);
  return readRows_(SHEET.rompi, RMP_COLS)
    .map((r) => ({ warna: normWarnaRompi_(r.warna), nomor: Number(r.nomor), status: normStatusRompi_(r.status), catatan: r.catatan || '' }))
    .filter((r) => r.warna && Number.isInteger(r.nomor) && r.nomor > 0 && r.status);
}

function cleanRompi_(r) {
  const warna = normWarnaRompi_(r.warna);
  if (!warna) throw fail_('invalid', 'Warna rompi tidak dikenal: ' + r.warna + ' (pilih ' + WARNA_ROMPI.join(', ') + ').');
  const nomor = clean_('nomor', r.nomor);
  if (!nomor) throw fail_('invalid', 'Nomor rompi wajib diisi.');
  const status = normStatusRompi_(r.status);
  if (!status) throw fail_('invalid', 'Status rompi tidak dikenal: ' + r.status + ' (pilih ' + STATUS_ROMPI.join(', ') + ').');
  return { warna, nomor, status, catatan: clean_('catatan', r.catatan) };
}

/** Tambah atau ubah rompi (kunci: warna + nomor). */
function simpanRompi_(rows) {
  const baru = rows.map(cleanRompi_);
  const all = listRompi_();
  baru.forEach((r) => {
    const i = all.findIndex((x) => x.warna === r.warna && x.nomor === r.nomor);
    if (i >= 0) all[i] = r;
    else all.push(r);
  });
  all.sort((a, b) => WARNA_ROMPI.indexOf(a.warna) - WARNA_ROMPI.indexOf(b.warna) || a.nomor - b.nomor);
  rewrite_(SHEET.rompi, RMP_COLS, all);
  return all;
}

/** Lengkapi inventaris standar: 5 warna x nomor 1..maxNo; rompi yang sudah tercatat tidak diubah. */
function isiRompi_(maxNo) {
  const n = clean_('nomor', maxNo);
  if (!n) throw fail_('invalid', 'Isi nomor rompi terbesar.');
  const ada = new Set(listRompi_().map((r) => r.warna + '#' + r.nomor));
  const tambah = [];
  WARNA_ROMPI.forEach((warna) => {
    for (let nomor = 1; nomor <= n; nomor += 1) if (!ada.has(warna + '#' + nomor)) tambah.push({ warna, nomor, status: 'Tersedia', catatan: '' });
  });
  return simpanRompi_(tambah);
}

/* ---------------- cache: hindari membuka spreadsheet di setiap polling ---------------- */
// Membuka spreadsheet memakan 2-3 detik per panggilan. Data kegiatan (PIN, kode layar, status) dan
// daftar nama testor jarang berubah, jadi disimpan di CacheService dan dihapus setiap kali sheet-nya ditulis.
// Baris peserta per versi juga disimpan, sehingga hanya satu perangkat yang membaca sheet setelah ada perubahan.

const CACHE_KEG = 'kegs';
const CACHE_NAMA = 'namaTestor';
const CACHE_PENDEK_S = 600;
const CACHE_POTONG = 90000; // batas satu nilai CacheService 100 KB
const CACHE_MAKS_POTONG = 20;

function kegiatanCache_() {
  const cache = CacheService.getScriptCache();
  const raw = cache.get(CACHE_KEG);
  if (raw) return JSON.parse(raw);
  const rows = readRows_(SHEET.kegiatan, KEG_COLS);
  const s = JSON.stringify(rows);
  if (s.length < CACHE_POTONG) cache.put(CACHE_KEG, s, CACHE_PENDEK_S);
  return rows;
}

function tandaiUbah_(name) {
  if (name !== SHEET.kegiatan && name !== SHEET.testor) return;
  const cache = CacheService.getScriptCache();
  cache.remove(CACHE_KEG);
  cache.remove(CACHE_NAMA);
}

function pesertaKegiatan_(kegiatanId, v) {
  const cache = CacheService.getScriptCache();
  const key = 'pr_' + kegiatanId + '_' + v;
  const n = Number(cache.get(key + '_n') || 0);
  if (n) {
    let s = '';
    for (let i = 0; i < n; i += 1) {
      const part = cache.get(key + '_' + i);
      if (part === null) { s = null; break; }
      s += part;
    }
    if (s !== null) return JSON.parse(s);
  }
  const rows = readRows_(SHEET.peserta, PES_COLS).filter((p) => p.kegiatanId === kegiatanId);
  const s = JSON.stringify(rows);
  const parts = Math.max(1, Math.ceil(s.length / CACHE_POTONG));
  if (parts <= CACHE_MAKS_POTONG) {
    for (let i = 0; i < parts; i += 1) cache.put(key + '_' + i, s.slice(i * CACHE_POTONG, (i + 1) * CACHE_POTONG), CACHE_PENDEK_S);
    cache.put(key + '_n', String(parts), CACHE_PENDEK_S);
  }
  return rows;
}

/* ---------------- tanda tangan koordinator (disimpan di sheet TtdPeserta dengan id khusus) ---------------- */
const KOOR_TTD_ID = '_koordinator';

/** TTD dari link koordinator; bila belum ada, TTD terakhir pegawai yang sama dari penugasan testor (kegiatan mana pun). */
function ambilTtdKoordinator_(kegiatanId) {
  const k = kegiatanCache_().find((x) => x.id === kegiatanId);
  const nama = k ? String(k.koordinator || '').trim() : '';
  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  const r = readRows_(SHEET.ttdPeserta, TTP_COLS).find((x) => x.kegiatanId === kegiatanId && x.pesertaId === KOOR_TTD_ID);
  if (r && r.oleh === nama) return { ttd: r.ttd, oleh: r.oleh, sumber: 'link' };
  if (!nama) return null;
  const t = readRows_(SHEET.testor, TES_COLS).filter((x) => x.nama === nama && x.ttd).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  return t ? { ttd: t.ttd, oleh: nama, sumber: 'pegawai' } : null;
}

const LINK_KOOR = 'ttdk_';

function buatLinkKoor_(kegiatanId) {
  const k = kegiatanCache_().find((x) => x.id === kegiatanId);
  if (!k) throw fail_('not_found', 'Kegiatan tidak ditemukan.');
  if (!String(k.koordinator || '').trim()) throw fail_('invalid', 'Pilih koordinator terlebih dahulu.');
  const props = PropertiesService.getScriptProperties();
  const lama = props.getProperty(LINK_KOOR + 'kid_' + kegiatanId);
  if (lama) props.deleteProperty(LINK_KOOR + lama);
  const token = randomCode_(24);
  props.setProperty(LINK_KOOR + token, JSON.stringify({ kid: kegiatanId, nama: String(k.koordinator).trim() }));
  props.setProperty(LINK_KOOR + 'kid_' + kegiatanId, token);
  return { token };
}

function linkKoor_(token) {
  const { cache, n } = throttle_();
  const t = String(token || '');
  const raw = /^[A-Za-z0-9]{16,40}$/.test(t) ? PropertiesService.getScriptProperties().getProperty(LINK_KOOR + t) : null;
  if (!raw) {
    cache.put('fail', String(n + 1), 600);
    throw fail_('auth', 'Link tanda tangan tidak berlaku atau sudah dipakai. Minta link baru kepada admin.');
  }
  const d = JSON.parse(raw);
  const k = kegiatanCache_().find((x) => x.id === d.kid);
  if (!k) throw fail_('not_found', 'Kegiatan sudah dihapus.');
  if (String(k.koordinator || '').trim() !== d.nama) throw fail_('auth', 'Koordinator kegiatan ini sudah diganti. Minta link baru kepada admin.');
  return k;
}

function cekLinkKoor_(token) {
  const k = linkKoor_(token);
  return { periode: k.periode, tanggal: k.tanggal, koordinator: k.koordinator, nip: k.nip };
}

function kirimTtdKoor_(token, ttd) {
  const k = linkKoor_(token);
  if (!ttd) throw fail_('invalid', 'Tanda tangan masih kosong.');
  simpanTtdKoordinator_(k.id, k.koordinator, ttd, 'Koordinator (link)');
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty(LINK_KOOR + token);
  props.deleteProperty(LINK_KOOR + 'kid_' + k.id);
  return { ok: true };
}

/** ttd kosong = hapus. oleh = nama koordinator saat TTD dibuat; bila koordinator diganti, TTD lama tidak dipakai. */
function simpanTtdKoordinator_(kegiatanId, nama, ttd, label) {
  const v = ttd ? cleanTtd_(ttd) : '';
  const oleh = String(nama || '').trim();
  if (v && !oleh) throw fail_('invalid', 'Pilih koordinator terlebih dahulu.');
  sheetOrCreate_(SHEET.ttdPeserta, TTP_COLS);
  const rows = readRows_(SHEET.ttdPeserta, TTP_COLS).filter((x) => !(x.kegiatanId === kegiatanId && x.pesertaId === KOOR_TTD_ID));
  if (v) rows.push({ pesertaId: KOOR_TTD_ID, kegiatanId, ttd: v, oleh, waktu: waktu_() });
  rewrite_(SHEET.ttdPeserta, TTP_COLS, rows);
  appendLog_([[waktu_(), kegiatanId, '', label || 'Admin', '', '', oleh, v ? 'ttdKoordinator=disimpan' : 'ttdKoordinator=dihapus']]);
  return v ? { ttd: v, oleh } : null;
}
