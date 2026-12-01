// Jalankan: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeGas } = require('./gas-mock.js');

function siap() {
  const g = makeGas();
  const adminPin = g.ctx.setup();
  const taruna = g.ss.getSheetByName('Taruna');
  taruna.getRange(1, 1, 4, 8).setValues([
    ['Angkatan', 'NIT', 'Nama', 'Jenis Kelamin', 'Tingkat', 'Program Studi', 'Jenis', 'Status'],
    ['12 (2025)', 2510011, 'Achmad  Bintang', 'Laki - laki', 2, 'D3 TBJP', 'Mandiri', 'Aktif'],
    ['12 (2025)', 2510022, 'Nabila Putri', 'Perempuan', 2, 'D3 MTP', 'Mandiri', 'Aktif'],
    ['11 (2024)', 2410033, 'Cuti Orang', 'Laki - laki', 3, 'D3 TEP', 'Mandiri', 'Cuti'],
  ]);
  const admin = (action, extra = {}) => g.post({ action, pin: adminPin, ...extra });
  const keg = admin('kegiatan.save', { kegiatan: { periode: 'Uji Coba', tanggal: '2026-12-08' } }).data;
  return { g, adminPin, admin, keg };
}

test('setup membuat sheet dan PIN admin 8 digit', () => {
  const { g, adminPin } = siap();
  assert.match(adminPin, /^\d{8}$/);
  assert.ok(g.ss.getSheetByName('Kegiatan') && g.ss.getSheetByName('Peserta'));
});

test('PIN salah ditolak, PIN admin dan PIN testor dikenali', () => {
  const { g, keg } = siap();
  assert.equal(g.post({ action: 'login', pin: '000' }).code, 'auth');
  const t = g.post({ action: 'login', pin: keg.pinTestor });
  assert.equal(t.data.role, 'testor');
  assert.equal(t.data.kegiatanId, keg.id);
  assert.equal(t.data.kegiatan[0].pinTestor, undefined, 'testor tidak melihat PIN');
});

test('taruna.list hanya taruna aktif, nama dirapikan, JK dikonversi', () => {
  const { admin } = siap();
  const list = admin('taruna.list').data;
  assert.deepEqual(list.map((t) => t.nit), ['2510011', '2510022']);
  assert.equal(list[0].nama, 'ACHMAD BINTANG');
  assert.equal(list[1].jk, 'P');
});

test('alur lengkap: tambah peserta, testor mencatat nilai, layar membaca tanpa PIN', () => {
  const { g, admin, keg } = siap();
  const add = admin('peserta.add', { kegiatanId: keg.id, rows: [{ nit: '2510011', nama: 'ACHMAD', jk: 'L', prodi: 'D3 TBJP' }, { nit: '2510022', nama: 'NABILA', jk: 'P', prodi: 'D3 MTP' }] }).data;
  assert.equal(add.added.length, 2);
  const dupe = admin('peserta.add', { kegiatanId: keg.id, rows: [{ nit: '2510011', nama: 'ACHMAD', jk: 'L' }] }).data;
  assert.equal(dupe.added.length, 0, 'NIT yang sama tidak ditambahkan dua kali');

  const id = add.added[0].id;
  const up = g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id, patch: { lariPutaran: 5, lariLebih: '32', shuttle: '18,4' } });
  assert.equal(up.ok, true, up.error);
  assert.equal(up.data.peserta.lariLebih, 32);
  assert.equal(up.data.peserta.shuttle, 18.4);

  const list = admin('peserta.list', { kegiatanId: keg.id }).data;
  assert.equal(list.peserta.length, 2);
  assert.equal(list.peserta.find((p) => p.id === id).lariPutaran, 5);
  assert.equal(admin('peserta.list', { kegiatanId: keg.id, v: list.v }).data.unchanged, true);

  const layar = g.get({ action: 'layar', k: keg.kodeLayar });
  assert.equal(layar.ok, true);
  assert.equal(layar.data.peserta.length, 2);
  assert.equal(layar.data.peserta[0].nit, undefined, 'layar tidak membuka NIT');
  assert.equal(g.get({ action: 'layar', k: 'salah' }).code, 'auth');
});

test('testor tidak boleh mengubah identitas atau kegiatan lain', () => {
  const { g, admin, keg } = siap();
  const id = admin('peserta.add', { kegiatanId: keg.id, rows: [{ nama: 'A', jk: 'L' }] }).data.added[0].id;
  assert.equal(g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id, patch: { nama: 'B' } }).code, 'forbidden');
  const lain = admin('kegiatan.save', { kegiatan: { periode: 'Lain' } }).data;
  assert.equal(g.post({ action: 'peserta.list', pin: keg.pinTestor, kegiatanId: lain.id }).code, 'forbidden');
  assert.equal(g.post({ action: 'peserta.add', pin: keg.pinTestor, kegiatanId: keg.id, rows: [{ nama: 'X' }] }).code, 'forbidden');
});

test('nilai di luar rentang ditolak', () => {
  const { g, admin, keg } = siap();
  const id = admin('peserta.add', { kegiatanId: keg.id, rows: [{ nama: 'A', jk: 'L' }] }).data.added[0].id;
  assert.equal(g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id, patch: { pushUp: 999 } }).code, 'invalid');
  assert.equal(g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id, patch: { lariPutaran: 2.5 } }).code, 'invalid');
});

test('ganti PIN testor membuat PIN lama tidak berlaku', () => {
  const { g, admin, keg } = siap();
  const baru = admin('kegiatan.resetPin', { kegiatanId: keg.id }).data;
  assert.notEqual(baru.pinTestor, keg.pinTestor);
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).code, 'auth');
  assert.equal(g.post({ action: 'login', pin: baru.pinTestor }).data.role, 'testor');
});

test('updateMany untuk nomor dada dan hapus kegiatan beserta pesertanya', () => {
  const { g, admin, keg } = siap();
  const added = admin('peserta.add', { kegiatanId: keg.id, rows: [{ nama: 'A' }, { nama: 'B' }] }).data.added;
  const res = admin('peserta.updateMany', { kegiatanId: keg.id, updates: added.map((p, i) => ({ id: p.id, patch: { gelombang: '1', warna: 'Merah', noDada: String(i + 1) } })) });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(admin('peserta.list', { kegiatanId: keg.id }).data.peserta.map((p) => p.noDada).sort(), ['1', '2']);
  const lain = admin('kegiatan.save', { kegiatan: { periode: 'Lain' } }).data;
  admin('peserta.add', { kegiatanId: lain.id, rows: [{ nama: 'C' }] });
  assert.equal(admin('kegiatan.delete', { kegiatanId: keg.id }).data.deletedPeserta, 2);
  assert.equal(admin('peserta.list', { kegiatanId: lain.id }).data.peserta.length, 1, 'kegiatan lain tidak ikut terhapus');
  assert.equal(admin('kegiatan.list').data.length, 1);
});

test('terlalu banyak PIN salah dikunci sementara', () => {
  const { g, adminPin } = siap();
  for (let i = 0; i < 30; i++) g.post({ action: 'login', pin: 'x' + i });
  assert.equal(g.post({ action: 'login', pin: adminPin }).code, 'locked');
});
