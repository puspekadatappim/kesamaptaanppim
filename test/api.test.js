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

function siapTestor() {
  const s = siap();
  const peg = s.g.ss.getSheetByName('Pegawai');
  peg.getRange(1, 1, 4, 3).setValues([
    ['NIP', 'Nama', 'Jabatan'],
    ['198700000000000001', 'Budi Santoso', 'Pengasuh'],
    ['198700000000000002', 'Sri Wahyuni', 'Pengasuh'],
    ['198700000000000003', 'Agus Salim', 'Dosen'],
  ]);
  const ids = s.admin('peserta.add', { kegiatanId: s.keg.id, rows: [{ nama: 'A', jk: 'L', warna: 'Merah' }, { nama: 'B', jk: 'P', warna: 'Kuning' }] }).data.added.map((p) => p.id);
  return { ...s, ids };
}

test('pegawai.list membaca sheet Pegawai (khusus admin)', () => {
  const { g, admin, keg } = siapTestor();
  const list = admin('pegawai.list').data;
  assert.deepEqual(list.map((p) => p.nama), ['Budi Santoso', 'Sri Wahyuni', 'Agus Salim']);
  assert.equal(list[0].nip, '198700000000000001');
  assert.equal(g.post({ action: 'pegawai.list', pin: keg.pinTestor }).code, 'forbidden');
});

test('admin menugaskan testor per pos; login testor menerima daftar nama dan pos', () => {
  const { g, admin, keg } = siapTestor();
  const res = admin('testor.add', { kegiatanId: keg.id, rows: [{ nip: '198700000000000001', nama: 'Budi Santoso', pos: 'A', warna: 'Merah' }, { nip: '198700000000000002', nama: 'Sri Wahyuni', pos: 'B1' }] });
  assert.equal(res.ok, true, res.error);
  assert.equal(admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'X', pos: 'Z' }] }).code, 'invalid');
  const login = g.post({ action: 'login', pin: keg.pinTestor }).data;
  assert.deepEqual(login.testor.map((t) => [t.nama, t.pos, t.warna]), [['Budi Santoso', 'A', 'Merah'], ['Sri Wahyuni', 'B1', '']]);
  assert.equal(login.testor[0].nip, undefined, 'NIP tidak dikirim ke perangkat testor');
});

test('testor hanya bisa mengisi kolom posnya sendiri', () => {
  const { g, admin, keg, ids } = siapTestor();
  const [budi, sri] = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Budi Santoso', pos: 'A' }, { nama: 'Sri Wahyuni', pos: 'B1' }] }).data.added;
  const upd = (testorId, patch) => g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[0], testorId, patch });
  assert.equal(upd(budi.id, { lariPutaran: 5, lariLebih: 32 }).ok, true);
  assert.equal(upd(budi.id, { pushUp: 30 }).code, 'forbidden');
  assert.equal(upd(sri.id, { pushUp: 30 }).ok, true);
  assert.equal(upd(sri.id, { sitUp: 30 }).code, 'forbidden');
  assert.equal(upd(undefined, { pushUp: 30 }).code, 'forbidden', 'tanpa nama testor ditolak bila kegiatan punya penugasan');
  assert.equal(upd('tidak-ada', { pushUp: 30 }).code, 'forbidden');
});

test('kegiatan tanpa penugasan testor tetap menerima input dengan PIN saja', () => {
  const { g, keg, ids } = siapTestor();
  assert.equal(g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[0], patch: { pushUp: 30 } }).ok, true);
});

test('setiap input tercatat di sheet Log dengan nama testor', () => {
  const { g, admin, keg, ids } = siapTestor();
  const [sri] = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Sri Wahyuni', pos: 'B1' }] }).data.added;
  g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[1], testorId: sri.id, patch: { pushUp: 21 } });
  const log = g.ss.getSheetByName('Log');
  const last = log.getRange(log.getLastRow(), 1, 1, 8).getValues()[0];
  assert.equal(last[3], 'Sri Wahyuni');
  assert.equal(last[4], 'B1');
  assert.equal(last[6], 'B');
  assert.match(String(last[7]), /pushUp=21/);
});

test('ubah warna dan hapus penugasan; hapus kegiatan ikut menghapus penugasan', () => {
  const { g, admin, keg } = siapTestor();
  const [budi] = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Budi Santoso', pos: 'A' }] }).data.added;
  assert.equal(admin('testor.update', { kegiatanId: keg.id, id: budi.id, patch: { warna: 'Kuning' } }).data.warna, 'Kuning');
  assert.equal(admin('testor.list', { kegiatanId: keg.id }).data[0].warna, 'Kuning');
  admin('testor.delete', { kegiatanId: keg.id, ids: [budi.id] });
  assert.equal(admin('testor.list', { kegiatanId: keg.id }).data.length, 0);
  admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Sri Wahyuni', pos: 'B2' }] });
  admin('kegiatan.delete', { kegiatanId: keg.id });
  assert.equal(g.ss.getSheetByName('Testor').getLastRow(), 1);
});

test('setup() bisa dijalankan ulang dan menambah sheet baru tanpa merusak data lama', () => {
  const { g, admin, keg } = siapTestor();
  const before = admin('peserta.list', { kegiatanId: keg.id }).data.peserta.length;
  g.ctx.setup();
  assert.equal(admin('peserta.list', { kegiatanId: keg.id }).data.peserta.length, before);
  assert.ok(g.ss.getSheetByName('Log') && g.ss.getSheetByName('Testor'));
});

const TTD = 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(40);

test('testor menyimpan TTD sekali per kegiatan; perangkat lain hanya tahu ada/tidaknya', () => {
  const { g, admin, keg } = siapTestor();
  const [budi] = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Budi Santoso', pos: 'A' }] }).data.added;
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).data.testor[0].adaTtd, false);
  const simpan = (ttd) => g.post({ action: 'testor.ttd', pin: keg.pinTestor, kegiatanId: keg.id, testorId: budi.id, ttd });
  assert.equal(simpan('bukan gambar').code, 'invalid');
  assert.equal(simpan('data:image/png;base64,' + 'A'.repeat(60000)).code, 'invalid', 'TTD terlalu besar ditolak');
  assert.equal(simpan(TTD).ok, true);
  const t = g.post({ action: 'login', pin: keg.pinTestor }).data.testor[0];
  assert.equal(t.adaTtd, true);
  assert.equal(t.ttd, undefined, 'gambar TTD tidak dikirim ke perangkat testor');
  assert.equal(simpan(TTD).code, 'forbidden', 'TTD yang sudah ada tidak bisa ditimpa testor');
  assert.equal(admin('testor.list', { kegiatanId: keg.id }).data[0].ttd, TTD);
  admin('testor.update', { kegiatanId: keg.id, id: budi.id, patch: { ttd: '' } });
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).data.testor[0].adaTtd, false, 'admin bisa mereset TTD');
});

test('input testor mencatat testor pos tersebut pada peserta (untuk TTD di lembar)', () => {
  const { g, admin, keg, ids } = siapTestor();
  const [budi, sri] = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Budi Santoso', pos: 'A' }, { nama: 'Sri Wahyuni', pos: 'B1' }] }).data.added;
  const upd = (testorId, patch) => g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[0], testorId, patch });
  upd(budi.id, { lariPutaran: 5 });
  const p = upd(sri.id, { pushUp: 30 }).data.peserta;
  assert.equal(p.olehA, budi.id);
  assert.equal(p.olehB1, sri.id);
  assert.equal(p.olehB2, '');
});

test('setup menambah judul kolom baru pada sheet lama tanpa mengubah data', () => {
  const { g, admin, keg } = siapTestor();
  const sh = g.ss.getSheetByName('Peserta');
  sh.getRange(1, 23, 1, 4).setValues([['', '', '', '']]);
  g.ctx.setup();
  assert.deepEqual(sh.getRange(1, 23, 1, 4).getValues()[0], ['olehA', 'olehB1', 'olehB2', 'olehB3']);
  assert.equal(admin('peserta.list', { kegiatanId: keg.id }).data.peserta.length, 2);
});

function siapMasuk() {
  const s = siapTestor();
  const [budi, sri, agus] = s.admin('testor.add', { kegiatanId: s.keg.id, rows: [
    { nip: '198700000000000001', nama: 'Budi Santoso', pos: 'A' },
    { nip: '198700000000000002', nama: 'Sri Wahyuni', pos: 'B1' },
    { nip: '198700000000000003', nama: 'Agus Salim', pos: 'TTD' },
  ] }).data.added;
  return { ...s, budi, sri, agus };
}

test('daftar nama testor bisa dibaca tanpa PIN, tanpa NIP', () => {
  const { g } = siapMasuk();
  const res = g.post({ action: 'testor.nama' });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.data, ['Agus Salim', 'Budi Santoso', 'Sri Wahyuni']);
});

test('verifikasi NIP: cocok memberi status TTD, salah ditolak', () => {
  const { g } = siapMasuk();
  assert.equal(g.post({ action: 'testor.cek', nama: 'Budi Santoso', nip: '0000' }).code, 'auth');
  const ok = g.post({ action: 'testor.cek', nama: 'budi santoso', nip: '1987 0000 0000 0000 01' });
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.data.perluTtd, true);
});

test('masuk testor: nama + NIP + TTD + PIN kegiatan; TTD tersimpan sekali', () => {
  const { g, keg, budi } = siapMasuk();
  const masuk = (extra) => g.post({ action: 'testor.masuk', nama: 'Budi Santoso', nip: '198700000000000001', pin: keg.pinTestor, ...extra });
  assert.equal(masuk({}).code, 'ttd_perlu', 'TTD wajib bila belum ada');
  const res = masuk({ ttd: TTD });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.role, 'testor');
  assert.equal(res.data.me.id, budi.id);
  assert.equal(res.data.me.pos, 'A');
  assert.equal(masuk({}).ok, true, 'masuk berikutnya tidak perlu TTD lagi');
  assert.equal(g.post({ action: 'testor.cek', nama: 'Budi Santoso', nip: '198700000000000001' }).data.perluTtd, false);
  assert.equal(g.post({ action: 'testor.masuk', nama: 'Budi Santoso', nip: '198700000000000002', pin: keg.pinTestor, ttd: TTD }).code, 'auth', 'NIP orang lain ditolak');
  assert.equal(g.post({ action: 'testor.masuk', nama: 'Budi Santoso', nip: '198700000000000001', pin: '999999', ttd: TTD }).code, 'auth', 'PIN salah ditolak');
});

test('pegawai yang tidak ditugaskan di kegiatan dengan PIN tersebut ditolak', () => {
  const { g, admin, keg } = siapMasuk();
  const lain = admin('kegiatan.save', { kegiatan: { periode: 'Lain' } }).data;
  admin('testor.add', { kegiatanId: lain.id, rows: [{ nip: '198700000000000002', nama: 'Sri Wahyuni', pos: 'A' }] });
  const res = g.post({ action: 'testor.masuk', nama: 'Budi Santoso', nip: '198700000000000001', pin: lain.pinTestor, ttd: TTD });
  assert.equal(res.code, 'forbidden');
  const tanpaNama = g.post({ action: 'testor.masuk', nama: '', nip: '', pin: lain.pinTestor });
  assert.equal(tanpaNama.code, 'perlu_nama', 'kegiatan berpenugasan wajib nama + NIP');
  const legacy = admin('kegiatan.save', { kegiatan: { periode: 'Tanpa penugasan' } }).data;
  assert.equal(g.post({ action: 'testor.masuk', nama: '', nip: '', pin: legacy.pinTestor }).data.role, 'testor', 'kegiatan tanpa penugasan: PIN saja');
  assert.ok(keg.id);
});

test('pos TTD Peserta menyimpan TTD peserta; data polling tetap ringan', () => {
  const { g, admin, keg, ids, agus, sri } = siapMasuk();
  const simpan = (testorId, pesertaId, ttd) => g.post({ action: 'peserta.ttdSimpan', pin: keg.pinTestor, kegiatanId: keg.id, testorId, pesertaId, ttd });
  assert.equal(simpan(sri.id, ids[0], TTD).code, 'forbidden', 'hanya pos TTD Peserta');
  assert.equal(simpan(agus.id, ids[0], 'x').code, 'invalid');
  const res = simpan(agus.id, ids[0], TTD);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.peserta.adaTtdPeserta, 'ya');
  assert.equal(simpan(agus.id, ids[0], TTD).ok, true, 'TTD peserta boleh diulang');
  const list = admin('peserta.list', { kegiatanId: keg.id }).data.peserta;
  assert.equal(list.find((p) => p.id === ids[0]).adaTtdPeserta, 'ya');
  assert.ok(!JSON.stringify(list).includes('base64'), 'gambar TTD tidak ikut polling');
  const ambil = admin('peserta.ttdAmbil', { kegiatanId: keg.id }).data;
  assert.deepEqual(ambil.map((x) => x.pesertaId), [ids[0]]);
  assert.equal(ambil[0].ttd, TTD);
  assert.equal(g.post({ action: 'peserta.ttdAmbil', pin: keg.pinTestor, kegiatanId: keg.id }).code, 'forbidden');
  admin('peserta.delete', { kegiatanId: keg.id, ids: [ids[0]] });
  assert.equal(admin('peserta.ttdAmbil', { kegiatanId: keg.id }).data.length, 0, 'TTD ikut terhapus bersama peserta');
});

test('kegiatan dinyatakan selesai: input testor dikunci, admin bisa membuka kembali', () => {
  const { g, admin, keg, ids, budi, agus } = siapMasuk();
  const updBudi = () => g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[0], testorId: budi.id, patch: { lariPutaran: 5 } });
  const ttdAgus = () => g.post({ action: 'peserta.ttdSimpan', pin: keg.pinTestor, kegiatanId: keg.id, testorId: agus.id, pesertaId: ids[0], ttd: TTD });
  assert.equal(updBudi().ok, true);
  assert.equal(g.post({ action: 'kegiatan.selesai', pin: keg.pinTestor, kegiatanId: keg.id, selesai: true }).code, 'forbidden');
  const sel = admin('kegiatan.selesai', { kegiatanId: keg.id, selesai: true });
  assert.equal(sel.ok, true, sel.error);
  assert.ok(sel.data.selesai > 0);
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).data.kegiatan[0].selesai > 0, true, 'testor tahu kegiatan sudah selesai');
  assert.equal(updBudi().code, 'selesai');
  assert.equal(ttdAgus().code, 'selesai');
  assert.equal(admin('peserta.list', { kegiatanId: keg.id }).data.peserta.length, 2, 'data tetap bisa dibaca');
  assert.equal(admin('kegiatan.selesai', { kegiatanId: keg.id, selesai: false }).data.selesai, null);
  assert.equal(updBudi().ok, true, 'setelah dibuka kembali testor bisa mengisi');
});

test('inventaris rompi: isi standar, tandai rusak, tambah cadangan, khusus admin', () => {
  const { g, admin, keg } = siap();
  assert.ok(g.ss.getSheetByName('Rompi'), 'setup membuat sheet Rompi');
  assert.equal(admin('rompi.list').data.length, 0);
  const isi = admin('rompi.isi', { maxNo: 60 });
  assert.equal(isi.ok, true, isi.error);
  assert.equal(isi.data.length, 300);
  assert.ok(isi.data.every((r) => r.status === 'Tersedia'));
  const simpan = admin('rompi.simpan', { rows: [{ warna: 'Merah', nomor: 7, status: 'Rusak', catatan: 'robek' }, { warna: 'Merah', nomor: 71, status: 'Tersedia' }] });
  assert.equal(simpan.ok, true, simpan.error);
  const list = admin('rompi.list').data;
  assert.equal(list.length, 301);
  assert.deepEqual(list.find((r) => r.warna === 'Merah' && r.nomor === 7), { warna: 'Merah', nomor: 7, status: 'Rusak', catatan: 'robek' });
  assert.equal(admin('rompi.isi', { maxNo: 60 }).data.find((r) => r.warna === 'Merah' && r.nomor === 7).status, 'Rusak', 'isi ulang tidak menimpa status');
  assert.equal(admin('rompi.simpan', { rows: [{ warna: 'Ungu', nomor: 1, status: 'Tersedia' }] }).code, 'invalid');
  assert.equal(admin('rompi.simpan', { rows: [{ warna: 'Merah', nomor: 1, status: 'Dipinjam' }] }).code, 'invalid');
  assert.equal(g.post({ action: 'rompi.list', pin: keg.pinTestor }).code, 'forbidden');
});

test('inventaris yang diketik manual di sheet tetap terbaca (status kosong = Tersedia)', () => {
  const { g, admin } = siap();
  const sh = g.ss.getSheetByName('Rompi');
  sh.getRange(2, 1, 2, 4).setValues([['merah', 12, '', ''], ['Hijau tua', '05', 'rusak', '']]);
  assert.deepEqual(admin('rompi.list').data.map((r) => [r.warna, r.nomor, r.status]), [['Merah', 12, 'Tersedia'], ['Hijau Tua', 5, 'Rusak']]);
});

test('testor yang ditugaskan di 2 pos mendapat keduanya; TTD tersimpan untuk semua posnya', () => {
  const { g, admin, keg, ids } = siapTestor();
  const [a, b1] = admin('testor.add', { kegiatanId: keg.id, rows: [
    { nip: '198700000000000001', nama: 'Budi Santoso', pos: 'A' },
    { nip: '198700000000000001', nama: 'Budi Santoso', pos: 'B1' },
  ] }).data.added;
  const res = g.post({ action: 'testor.masuk', nama: 'Budi Santoso', nip: '198700000000000001', pin: keg.pinTestor, ttd: TTD });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.data.tugas.map((t) => t.pos).sort(), ['A', 'B1']);
  assert.ok(res.data.tugas.every((t) => t.adaTtd), 'TTD dipakai untuk kedua pos');
  const upd = (testorId, patch) => g.post({ action: 'peserta.update', pin: keg.pinTestor, kegiatanId: keg.id, id: ids[0], testorId, patch });
  assert.equal(upd(a.id, { pushUp: 30 }).ok, true, 'id pos A boleh mengisi push up karena orang yang sama juga di B1');
  const p = upd(a.id, { lariPutaran: 5 }).data.peserta;
  assert.equal(p.olehA, a.id);
  assert.equal(p.olehB1, b1.id, 'push up tercatat atas penugasan B1');
  assert.equal(upd(a.id, { sitUp: 30 }).code, 'forbidden');
});

test('satu formulir masuk: PIN admin lewat testor.masuk langsung menjadi admin', () => {
  const { g, adminPin } = siapTestor();
  const res = g.post({ action: 'testor.masuk', nama: '', nip: '', pin: adminPin });
  assert.equal(res.ok, true, res.error);
  assert.equal(res.data.role, 'admin');
});

test('polling hanya mengirim baris yang berubah sejak waktu tertentu', () => {
  const { g, admin, keg, ids } = siapTestor();
  const awal = admin('peserta.list', { kegiatanId: keg.id }).data;
  const batas = Math.max(...awal.peserta.map((p) => p.updatedAt)) + 1;
  while (Date.now() <= batas) { /* tunggu jam bergeser agar perubahan berikutnya lebih baru */ }
  admin('peserta.updateMany', { kegiatanId: keg.id, updates: [{ id: ids[1], patch: { pushUp: 20 } }] });
  const res = admin('peserta.list', { kegiatanId: keg.id, v: awal.v, since: batas }).data;
  assert.equal(res.delta, true);
  assert.equal(res.jumlah, 2);
  assert.deepEqual(res.peserta.map((p) => p.id), [ids[1]]);
  assert.equal(admin('peserta.list', { kegiatanId: keg.id, v: res.v, since: batas }).data.unchanged, true);
});

test('PIN kegiatan yang diganti langsung berlaku walau data kegiatan disimpan di cache', () => {
  const { g, admin, keg } = siapTestor();
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).data.role, 'testor');
  const baru = admin('kegiatan.resetPin', { kegiatanId: keg.id }).data;
  assert.equal(g.post({ action: 'login', pin: keg.pinTestor }).code, 'auth');
  assert.equal(g.post({ action: 'login', pin: baru.pinTestor }).data.role, 'testor');
});

test('pegawai TNI dengan kolom NRP terbaca sebagai NIP', () => {
  const { g, admin } = siap();
  g.ss.getSheetByName('Pegawai').getRange(1, 1, 2, 3).setValues([['NIP/NRP', 'Nama', 'Unit'], ['21950123450573', 'Serka Joko', 'TNI']]);
  assert.deepEqual(admin('pegawai.list').data, [{ nip: '21950123450573', nama: 'Serka Joko', jabatan: 'TNI' }]);
});

const TTD_UJI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('TTD koordinator memakai TTD pegawai yang sudah tersimpan tanpa diminta lagi', () => {
  const { admin, keg, budi } = siapMasuk();
  admin('testor.ttd', { kegiatanId: keg.id, testorId: budi.id, ttd: TTD_UJI });
  admin('kegiatan.save', { kegiatan: { id: keg.id, koordinator: 'Budi Santoso', nip: '198700000000000001' } });
  const r = admin('koordinator.ttdAmbil', { kegiatanId: keg.id }).data;
  assert.equal(r.sumber, 'pegawai');
  assert.equal(r.ttd, TTD_UJI);
});

test('link TTD koordinator: tanpa PIN, sekali pakai, batal bila koordinator diganti', () => {
  const { g, admin, keg } = siapMasuk();
  assert.equal(admin('koordinator.link', { kegiatanId: keg.id }).code, 'invalid');
  admin('kegiatan.save', { kegiatan: { id: keg.id, koordinator: 'Dewi Lestari', nip: '4' } });
  assert.equal(admin('koordinator.ttdAmbil', { kegiatanId: keg.id }).data, null);
  const lama = admin('koordinator.link', { kegiatanId: keg.id }).data.token;
  const { token } = admin('koordinator.link', { kegiatanId: keg.id }).data;
  assert.equal(g.post({ action: 'koordinator.cek', token: lama }).code, 'auth', 'link lama batal');
  assert.equal(g.post({ action: 'koordinator.cek', token }).data.koordinator, 'Dewi Lestari');
  assert.equal(g.post({ action: 'koordinator.ttdKirim', token, ttd: 'bukan-gambar' }).code, 'invalid');
  assert.ok(g.post({ action: 'koordinator.ttdKirim', token, ttd: TTD_UJI }).ok);
  assert.equal(g.post({ action: 'koordinator.ttdKirim', token, ttd: TTD_UJI }).code, 'auth', 'sekali pakai');
  assert.deepEqual(admin('koordinator.ttdAmbil', { kegiatanId: keg.id }).data, { ttd: TTD_UJI, oleh: 'Dewi Lestari', sumber: 'link' });
  assert.equal(admin('peserta.ttdAmbil', { kegiatanId: keg.id }).data.length, 0, 'TTD koordinator tidak ikut daftar TTD peserta');
  const t2 = admin('koordinator.link', { kegiatanId: keg.id }).data.token;
  admin('kegiatan.save', { kegiatan: { id: keg.id, koordinator: 'Orang Lain' } });
  assert.equal(g.post({ action: 'koordinator.cek', token: t2 }).code, 'auth', 'koordinator diganti');
  assert.equal(admin('koordinator.ttdAmbil', { kegiatanId: keg.id }).data, null, 'TTD Dewi tidak dipakai untuk koordinator lain');
});

/* ---------- baca foto formulir manual (Gemini) ---------- */
function siapFoto() {
  const s = siap();
  const add = s.admin('peserta.add', { kegiatanId: s.keg.id, rows: [{ nit: '2510011', nama: 'ACHMAD', jk: 'L', prodi: 'D3 TBJP' }, { nit: '2510022', nama: 'NABILA', jk: 'P', prodi: 'D3 MTP' }] }).data.added;
  s.admin('peserta.updateMany', { kegiatanId: s.keg.id, updates: [
    { id: add[0].id, patch: { gelombang: '1', warna: 'Merah', noDada: '1' } },
    { id: add[1].id, patch: { gelombang: '1', warna: 'Merah', noDada: '2' } },
  ] });
  const foto = (extra = {}) => s.admin('foto.baca', { kegiatanId: s.keg.id, jenis: 'A', gelombang: '1', warna: 'Merah', mime: 'image/jpeg', gambar: 'QUJD', ...extra });
  const jawab = (obj) => { s.g.net.handler = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } }); };
  return { ...s, add, foto, jawab };
}

test('foto.baca: tanpa GEMINI_API_KEY ditolak dengan pesan setup, testor tidak boleh', () => {
  const { g, keg, foto } = siapFoto();
  assert.equal(foto().code, 'setup');
  assert.equal(g.post({ action: 'foto.baca', pin: keg.pinTestor, kegiatanId: keg.id, jenis: 'A' }).code, 'forbidden');
});

test('foto.baca: hasil AI dicocokkan dengan nomor dada, nilai di luar batas ditandai, kunci tidak bocor', () => {
  const { g, add, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'kunci-rahasia');
  jawab({ baris: [{ noDada: '01', putaran: 5, lebih: 120, yakin: 'tinggi' }, { noDada: '2', putaran: 99, lebih: null, yakin: 'rendah', keterangan: 'sakit' }, { noDada: '77', putaran: 4, yakin: 'sedang' }] });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.baris[0], { pesertaId: add[0].id, noDada: '1', nama: 'ACHMAD', nilai: { lariPutaran: 5, lariLebih: 120 }, salah: [], ragu: [], lebihTeks: '', keterangan: '', yakin: 'tinggi' });
  assert.deepEqual(r.data.baris[1].nilai, {});
  assert.deepEqual(r.data.baris[1].salah, ['lariPutaran']);
  assert.deepEqual(r.data.asing, ['77']);
  assert.deepEqual(r.data.hilang, []);
  const call = g.net.calls[0];
  assert.match(call.url, /models\/gemini-flash-latest:generateContent$/);
  assert.equal(call.opts.headers['x-goog-api-key'], 'kunci-rahasia');
  assert.equal(JSON.stringify(r).includes('kunci-rahasia'), false);
  const kirim = JSON.parse(call.opts.payload);
  assert.equal(kirim.contents[0].parts[1].inline_data.data, 'QUJD');
  assert.match(kirim.contents[0].parts[0].text, /seharusnya: 1, 2\./);
  assert.equal(kirim.contents[0].parts[0].text.includes('ACHMAD'), false, 'nama peserta tidak dikirim di prompt');
});

test('foto.baca: model bisa diganti, galat Gemini diterjemahkan, input foto divalidasi', () => {
  const { g, foto } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  g.props.set('GEMINI_MODEL', 'gemini-uji');
  g.net.handler = () => ({ code: 429, body: { error: { message: 'quota' } } });
  assert.equal(foto().code, 'busy');
  assert.match(g.net.calls[0].url, /gemini-uji/);
  g.net.handler = () => ({ code: 402, body: { error: { message: 'Your prepayment credits are depleted.' } } });
  assert.match(foto().error, /kredit Gemini habis/);
  g.net.handler = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: 'bukan json' }] } }] } });
  assert.equal(foto().code, 'ai');
  assert.equal(foto({ mime: 'text/html' }).code, 'bad_request');
  assert.equal(foto({ gambar: '<script>' }).code, 'bad_request');
  assert.equal(foto({ warna: 'Kuning' }).code, 'not_found');
});

test('foto.baca otomatis: jenis, gelombang romawi dan warna dibaca dari kop, nama tidak dikirim', () => {
  const { g, add, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  jawab({ kepala: { jenis: '"A"', gelombang: 'I', warna: 'MERAH' }, baris: [{ noDada: '1', putaran: 4, lebih: 50, pushUp: null, yakin: 'tinggi' }] });
  const r = foto({ jenis: '', gelombang: '', warna: '' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.deteksi, { jenis: 'A', gelombang: '1', warna: 'Merah' });
  assert.equal(r.data.baris[0].pesertaId, add[0].id);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 4, lariLebih: 50 });
  assert.equal(r.data.mentah.length, 1);
  const kirim = JSON.parse(g.net.calls[0].opts.payload);
  assert.match(kirim.contents[0].parts[0].text, /GELOMBANG: <angka romawi>/);
  assert.equal(kirim.contents[0].parts[0].text.includes('ACHMAD'), false);
  assert.ok(kirim.generationConfig.responseSchema.properties.kepala, 'skema otomatis memuat kepala');
});

test('foto.baca otomatis: kop tak terbaca ditebak dari nomor dada, bila ragu admin memilih lalu foto.cocokkan', () => {
  const { g, admin, keg, add, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  jawab({ kepala: { jenis: '', gelombang: '', warna: '' }, baris: [{ noDada: '1', pushUp: 30, sitUp: 35, shuttle: '17,5', yakin: 'sedang' }, { noDada: '2', pushUp: 25, yakin: 'tinggi' }] });
  const r = foto({ jenis: '', gelombang: '', warna: '' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.deteksi, { jenis: 'B', gelombang: '1', warna: 'Merah' }, 'jenis dari kolom terisi, kelompok dari nomor dada');
  assert.deepEqual(r.data.baris[0].nilai, { pushUp: 30, sitUp: 35, shuttle: 17.5 });
  jawab({ kepala: { jenis: 'B', gelombang: '', warna: '' }, baris: [{ noDada: '99', pushUp: 30, yakin: 'sedang' }] });
  const ragu = foto({ jenis: '', gelombang: '', warna: '' }).data;
  assert.equal(ragu.perluPilih, true);
  assert.match(ragu.pesan, /gelombang, warna/);
  const ulang = admin('foto.cocokkan', { kegiatanId: keg.id, jenis: 'B', gelombang: 'I', warna: 'merah', mentah: [{ noDada: '2', pushUp: 41, yakin: 'tinggi' }, { noDada: '<b>', pushUp: 'x' }] });
  assert.equal(ulang.ok, true, ulang.error);
  assert.equal(ulang.data.baris[0].pesertaId, add[1].id);
  assert.deepEqual(ulang.data.baris[0].nilai, { pushUp: 41 });
  assert.deepEqual(ulang.data.asing, ['<b>']);
  assert.equal(g.net.calls.length, 2, 'cocokkan ulang tanpa memanggil AI');
  assert.equal(g.post({ action: 'foto.cocokkan', pin: keg.pinTestor, kegiatanId: keg.id }).code, 'forbidden');
});

test('foto.baca A: skema memakai kolom teks wajib jumlahX/kelebihanJarak, 6 putaran jadi ragu', () => {
  const { g, add, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  jawab({ kualitas: 'jelas', baris: [
    { noDada: '1', jumlahX: '4', kelebihanJarak: '150 m', keterangan: '', yakin: 'tinggi' },
    { noDada: '2', jumlahX: '6', kelebihanJarak: '20', keterangan: '', yakin: 'tinggi' },
  ] });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 4, lariLebih: 150 });
  assert.equal(r.data.baris[0].yakin, 'tinggi');
  assert.deepEqual(r.data.baris[1].nilai, { lariPutaran: 6, lariLebih: 20 });
  assert.deepEqual(r.data.baris[1].ragu, ['lariPutaran'], '6 putaran hampir mustahil: kemungkinan kotak bergaris ikut dihitung');
  assert.equal(r.data.baris[1].yakin, 'rendah');
  assert.equal(r.data.baris[1].pesertaId, add[1].id);
  const kirim = JSON.parse(g.net.calls[0].opts.payload);
  const teks = kirim.contents[0].parts[0].text;
  assert.match(teks, /satu huruf X/);
  assert.match(teks, /BUKAN banyaknya kotak/);
  assert.match(teks, /KELEBIHAN JARAK/);
  const item = kirim.generationConfig.responseSchema.properties.baris.items;
  assert.equal(item.properties.kelebihanJarak.type, 'STRING');
  assert.deepEqual(item.required, ['noDada', 'jumlahX', 'kelebihanJarak', 'keterangan', 'yakin'], 'kolom wajib agar tidak dilewati model');
});

test('foto.baca B: angka di luar kisaran wajar jadi ragu, kualitas gambar kurang diteruskan dan dibawa saat cocokkan ulang', () => {
  const { g, admin, keg, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  jawab({ kualitas: 'kurang', masalah: 'gambar buram di bagian bawah', baris: [
    { noDada: '1', pushUp: 98, sitUp: 35, shuttle: 17.5, yakin: 'tinggi' },
    { noDada: '2', pushUp: 30, sitUp: 31, shuttle: 8, yakin: 'tinggi' },
  ] });
  const r = foto({ jenis: 'B' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.kualitas, 'kurang');
  assert.equal(r.data.masalah, 'gambar buram di bagian bawah');
  assert.deepEqual(r.data.baris.map((x) => [x.ragu, x.yakin]), [[['pushUp'], 'rendah'], [['shuttle'], 'rendah']]);
  const ulang = admin('foto.cocokkan', { kegiatanId: keg.id, jenis: 'B', gelombang: '1', warna: 'Merah', mentah: r.data.mentah, kualitas: r.data.kualitas, masalah: r.data.masalah }).data;
  assert.equal(ulang.kualitas, 'kurang');
  assert.deepEqual(ulang.baris[0].ragu, ['pushUp']);
});

test('foto.baca A: kelebihan jarak berupa pecahan putaran diubah ke meter, tulisan tak terbaca jadi ragu', () => {
  const { g, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  jawab({ kualitas: 'jelas', baris: [
    { noDada: '1', jumlahX: '5', lebih: '½ ptrn', yakin: 'tinggi' },
    { noDada: '2', jumlahX: '4', lebih: 'ok', yakin: 'tinggi' },
  ] });
  const r = foto().data;
  assert.deepEqual(r.baris[0].nilai, { lariPutaran: 5, lariLebih: 300 });
  assert.equal(r.baris[0].lebihTeks, '½ ptrn');
  assert.deepEqual(r.baris[1].nilai, { lariPutaran: 4 });
  assert.deepEqual(r.baris[1].ragu, ['lariLebih'], 'ada tulisan di kolom kelebihan jarak tapi tak terbaca angka');
  assert.equal(r.baris[1].yakin, 'rendah');
  jawab({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '3', lebih: '1/4', yakin: 'sedang' }] });
  assert.equal(foto().data.baris[0].nilai.lariLebih, 150);
});

test('foto.baca A: angka tulisan tangan yang terbaca huruf (Ч60, S6S, y45) dikembalikan ke digit', () => {
  const { g, foto, jawab } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  const coba = (lebih) => { jawab({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '3', lebih, yakin: 'tinggi' }] }); const b = foto().data.baris[0]; return [b.nilai.lariLebih, b.ragu.join()]; };
  assert.deepEqual(coba('Ч60'), [460, '']);
  assert.deepEqual(coba('S6S'), [565, '']);
  assert.deepEqual(coba('y45'), [445, '']);
  assert.deepEqual(coba('—325'), [325, '']);
  assert.deepEqual(coba('300 m'), [300, '']);
  assert.deepEqual(coba('lOO'), [100, '']);
  assert.deepEqual(coba('3847'), [undefined, ''], 'di luar 0-599 ditolak (kotak merah), bukan dipotong');
  assert.deepEqual(coba('sakit'), [undefined, 'lariLebih']);
});

test('foto.baca: jawaban AI terpotong diselamatkan sampai baris utuh terakhir', () => {
  const { g, foto } = siapFoto();
  g.props.set('GEMINI_API_KEY', 'k');
  const utuh = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '2', lebih: '10 "m"', yakin: 'tinggi' }, { noDada: '2', jumlahX: '1', yakin: 'tinggi' }] });
  const potong = 'Berikut hasilnya:\n```json\n' + utuh.slice(0, utuh.indexOf('{"noDada":"2"') + 20);
  g.net.handler = () => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: potong }] } }] } });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.baris.length, 1);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 2, lariLebih: 10 });
  assert.match(r.data.catatan, /terpotong/);
  assert.deepEqual(r.data.hilang.map((x) => x.noDada), ['2']);
});

test('foto.baca: gangguan jaringan dicoba ulang sekali, pesan galat tidak memuat URL/Account ID', () => {
  const { g, foto } = siapFoto();
  const akun = 'd'.repeat(32);
  g.props.set('CF_ACCOUNT_ID', akun);
  g.props.set('CF_API_TOKEN', 't');
  let n = 0;
  g.net.handler = () => {
    n += 1;
    if (n === 1) throw new Error('Address unavailable: https://api.cloudflare.com/client/v4/accounts/' + akun + '/ai/run/x');
    return { code: 200, body: { success: true, result: { choices: [{ message: { content: JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '1', yakin: 'tinggi' }] }) } }] } } };
  };
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.equal(n, 2);
  g.net.handler = () => { throw new Error('Address unavailable: https://api.cloudflare.com/client/v4/accounts/' + akun + '/ai/run/x'); };
  const gagal = foto();
  assert.equal(gagal.code, 'ai');
  assert.match(gagal.error, /Baca ulang/);
  assert.equal(gagal.error.includes(akun), false);
  g.net.handler = () => ({ code: 502, body: {} });
  const sebelum = g.net.calls.length;
  assert.equal(foto().code, 'ai');
  assert.equal(g.net.calls.length - sebelum, 2, '5xx dicoba ulang sekali');
});

test('foto.baca: AI utama gagal/limit langsung pindah ke cadangan, lembar berikutnya mendahulukan cadangan', () => {
  const { g, foto } = siapFoto();
  const akun = 'e'.repeat(32);
  g.props.set('CF_ACCOUNT_ID', akun);
  g.props.set('CF_API_TOKEN', 't');
  g.props.set('GEMINI_API_KEY', 'k');
  g.props.set('AI_CADANGAN', 'gemini'); // Gemini tidak lagi cadangan otomatis
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '3', kelebihanJarak: '325', keterangan: '', yakin: 'tinggi' }] });
  let cfMati = true;
  g.net.handler = (url) => {
    if (url.includes('cloudflare')) {
      if (cfMati) throw new Error('Address unavailable: ' + url);
      return { code: 200, body: { success: true, result: { choices: [{ message: { content: isi } }] } } };
    }
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: isi }] } }] } };
  };
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 3, lariLebih: 325 });
  assert.equal(r.data.cadangan, true);
  assert.match(r.data.ai, /^Gemini/);
  assert.deepEqual(g.net.calls.map((c) => (c.url.includes('cloudflare') ? 'cf' : 'gm')), ['cf', 'gm'], 'tanpa coba ulang bila ada cadangan');
  cfMati = false;
  const sebelum = g.net.calls.length;
  const r2 = foto();
  assert.equal(r2.ok, true, r2.error);
  assert.deepEqual(g.net.calls.slice(sebelum).map((c) => (c.url.includes('cloudflare') ? 'cf' : 'gm')), ['gm'], 'AI yang baru gagal diistirahatkan');
  assert.equal(r2.data.cadangan, true);
});

test('foto.baca: semua AI gagal dilaporkan bersama; semua kena limit jadi busy; AI_CADANGAN bisa membatasi', () => {
  const { g, foto } = siapFoto();
  const akun = 'f'.repeat(32);
  g.props.set('CF_ACCOUNT_ID', akun);
  g.props.set('CF_API_TOKEN', 't');
  g.props.set('GEMINI_API_KEY', 'k');
  g.props.set('AI_CADANGAN', 'gemini'); // Gemini tidak lagi cadangan otomatis
  g.net.handler = (url) => (url.includes('cloudflare') ? { code: 429, body: { success: false, errors: [{ code: 1, message: 'limit' }] } } : { code: 429, body: { error: { message: 'quota' } } });
  const r = foto();
  assert.equal(r.code, 'busy');
  assert.match(r.error, /Semua AI gagal/);
  assert.match(r.error, /Cloudflare/);
  assert.match(r.error, /Gemini/);
  assert.equal(r.error.includes(akun), false);
  g.props.set('AI_CADANGAN', 'tidak');
  g.net.handler = () => ({ code: 502, body: {} });
  const sebelum = g.net.calls.length;
  assert.equal(foto().code, 'ai');
  assert.equal(g.net.calls.length - sebelum, 2, 'tanpa cadangan: satu AI, 5xx dicoba ulang sekali');
});

test('foto.baca: kuota harian Cloudflare melompati model Cloudflare kedua, lalu Groq dan GitHub Models (format OpenAI) dipakai', () => {
  const { g, foto } = siapFoto();
  g.props.set('CF_ACCOUNT_ID', 'a'.repeat(32));
  g.props.set('CF_API_TOKEN', 't');
  g.props.set('CF_MODEL_CADANGAN', '@cf/meta/llama-4-scout-17b-16e-instruct');
  g.props.set('GROQ_API_KEY', 'gq');
  g.props.set('GITHUB_MODELS_TOKEN', 'gh');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '2', jumlahX: '4', kelebihanJarak: '485', keterangan: '', yakin: 'sedang' }] });
  let groqLimit = true;
  g.net.handler = (url) => {
    if (url.includes('cloudflare')) return { code: 429, body: { success: false, errors: [{ code: 3036, message: 'AiError: you have used up your daily free allocation of 10,000 neurons' }] } };
    if (url.includes('groq')) return groqLimit ? { code: 429, body: { error: { message: 'rate limit' } } } : { code: 200, body: { choices: [{ message: { content: isi } }] } };
    return { code: 200, body: { choices: [{ message: { content: '```json\n' + isi + '\n```' } }] } };
  };
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.match(r.data.ai, /^GitHub Models/);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 4, lariLebih: 485 });
  const host = g.net.calls.map((c) => (c.url.includes('cloudflare') ? 'cf' : c.url.includes('groq') ? 'groq' : 'github'));
  assert.deepEqual(host, ['cf', 'groq', 'github'], 'model Cloudflare kedua dilewati karena kuota per akun');
  const kirim = JSON.parse(g.net.calls[2].opts.payload);
  assert.equal(kirim.model, 'openai/gpt-4.1-mini');
  assert.deepEqual(kirim.response_format, { type: 'json_object' });
  assert.match(kirim.messages[0].content[0].text, /persis seperti contoh ini:\n\{"kualitas":"jelas","masalah":"","baris":\[\{"noDada":"","jumlahX":""/);
  assert.match(kirim.messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  assert.equal(g.net.calls[2].opts.headers.Authorization, 'Bearer gh');
  g.props.set('AI_PENYEDIA', 'groq');
  g.props.set('GROQ_MODEL', 'qwen/qwen3.6-27b');
  groqLimit = false;
  g.net.calls.length = 0;
  const r2 = foto();
  assert.equal(r2.ok, true, r2.error);
  assert.equal(r2.data.cadangan, false);
  assert.equal(JSON.parse(g.net.calls[0].opts.payload).model, 'qwen/qwen3.6-27b');
  g.net.handler = () => ({ code: 200, body: { choices: [{ message: { content: '<think>kolom {putaran} dulu…</think>\n' + isi } }] } });
  assert.deepEqual(foto().data.baris[0].nilai, { lariPutaran: 4, lariLebih: 485 }, 'blok <think> model penalaran dibuang');
  g.net.handler = () => ({ code: 404, body: { error: { message: 'model not found' } } });
  g.props.set('AI_CADANGAN', 'tidak');
  assert.match(foto().error, /GROQ_MODEL/);
});

test('foto.baca: kuota Cloudflare diingat sampai reset, Groq tanpa mode berpikir bila didukung, sebab jawaban tak terbaca dijelaskan', () => {
  const { g, foto } = siapFoto();
  g.props.set('CF_ACCOUNT_ID', 'b'.repeat(32));
  g.props.set('CF_API_TOKEN', 't');
  g.props.set('GROQ_API_KEY', 'gq');
  g.props.set('GITHUB_MODELS_TOKEN', 'gh');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '4', kelebihanJarak: '325', keterangan: '', yakin: 'tinggi' }] });
  const groqKirim = [];
  g.net.handler = (url, opts) => {
    if (url.includes('cloudflare')) return { code: 429, body: { success: false, errors: [{ code: 3036, message: 'daily free allocation of 10,000 neurons' }] } };
    if (url.includes('groq')) {
      const b = JSON.parse(opts.payload);
      groqKirim.push(b.reasoning_effort);
      if (b.reasoning_effort) return { code: 400, body: { error: { message: '`reasoning_effort` is not supported with this model' } } };
      return { code: 200, body: { choices: [{ message: { content: isi }, finish_reason: 'stop' }] } };
    }
    return { code: 200, body: { choices: [{ message: { content: null }, finish_reason: 'content_filter' }] } };
  };
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(groqKirim, ['none', undefined], 'opsi berpikir dicoba, lalu dikirim ulang tanpa opsi');
  assert.match(r.data.ai, /^Groq/);
  const sebelum = g.net.calls.length;
  foto();
  assert.equal(g.net.calls.slice(sebelum).some((c) => c.url.includes('cloudflare')), false, 'Cloudflare tidak dicoba lagi sebelum kuota direset');
  g.props.set('AI_PENYEDIA', 'github');
  g.props.set('AI_CADANGAN', 'tidak');
  assert.match(foto().error, /filter konten/);
  g.net.handler = () => ({ code: 200, body: { choices: [{ message: { content: isi + '\nSemoga membantu!' }, finish_reason: 'stop' }] } });
  assert.equal(foto().ok, true, 'teks tambahan setelah JSON tidak menggagalkan');
});

test('foto.baca: limit token per menit Groq ditunggu lalu dicoba lagi; server yang menjawab "OK" dilaporkan', () => {
  const { g, foto } = siapFoto();
  g.props.set('GROQ_API_KEY', 'gq');
  g.props.set('AI_PENYEDIA', 'groq');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '4', kelebihanJarak: '325', keterangan: '', yakin: 'tinggi' }] });
  let n = 0;
  g.net.handler = () => {
    n += 1;
    if (n === 1) return { code: 429, body: { error: { message: 'Rate limit reached for model on input tokens per minute (TPM): Limit 6000, Used 5000, Requested 3000. Please try again in 9.5s.' } } };
    return { code: 200, body: { choices: [{ message: { content: isi }, finish_reason: 'stop' }] } };
  };
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.equal(n, 2);
  g.net.handler = () => ({ code: 429, body: { error: { message: 'Rate limit reached for model on tokens per day (TPD). Please try again in 1h2m3s.' } } });
  assert.equal(foto().code, 'busy', 'jeda panjang tidak ditunggu');
  g.props.set('GITHUB_MODELS_TOKEN', 'gh');
  g.props.set('AI_PENYEDIA', 'github');
  g.props.set('AI_CADANGAN', 'tidak');
  g.net.handler = () => ({ code: 200, body: 'OK' });
  assert.match(foto().error, /tidak melayani permintaan.*"OK".*GITHUB_MODELS_TOKEN/);
});

test('foto.baca lewat Experiential Labs: body minimal (model + messages), kunci dari EXPLABS_API_KEY', () => {
  const { g, foto } = siapFoto();
  g.props.set('EXPLABS_API_KEY', 'xk');
  g.props.set('AI_PENYEDIA', 'explabs');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '2', jumlahX: '3', kelebihanJarak: '320', keterangan: '', yakin: 'tinggi' }] });
  g.net.handler = () => ({ code: 200, body: { choices: [{ message: { content: isi }, finish_reason: 'stop' }] } });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.match(r.data.ai, /^Experiential Labs qwen3.8-27b/);
  const c = g.net.calls[0];
  assert.equal(c.url, 'https://api.experientiallabs.ai/v1/chat/completions');
  assert.equal(c.opts.headers.Authorization, 'Bearer xk');
  assert.deepEqual(Object.keys(JSON.parse(c.opts.payload)), ['model', 'messages'], 'tanpa temperature/max_tokens/response_format');
  g.net.handler = () => ({ code: 502, body: { error: { message: 'all_routes_failed' } } });
  assert.match(foto().error, /all_routes_failed/);
  g.props.set('EXPLABS_MODEL', 'anthropic/claude-x, qwen3.8-27b');
  g.net.calls.length = 0;
  g.net.handler = (url, opts) => (JSON.parse(opts.payload).model === 'anthropic/claude-x'
    ? { code: 502, body: { error: { message: 'all_routes_failed' } } }
    : { code: 200, body: { choices: [{ message: { content: isi } }] } });
  const r2 = foto();
  assert.equal(r2.ok, true, r2.error);
  assert.deepEqual(g.net.calls.map((c) => JSON.parse(c.opts.payload).model), ['anthropic/claude-x', 'qwen3.8-27b'], 'beberapa model dicoba berurutan');
});

test('foto.baca: 402 di Experiential Labs melewati model lain di akun itu, alasan gagal ikut dikirim bersama hasil cadangan', () => {
  const { g, foto } = siapFoto();
  g.props.set('EXPLABS_API_KEY', 'xk');
  g.props.set('EXPLABS_MODEL', 'claude-haiku-5.5, gemini-flash-latest');
  g.props.set('GROQ_API_KEY', 'gq');
  g.props.set('AI_PENYEDIA', 'explabs');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '4', kelebihanJarak: '325', keterangan: '', yakin: 'tinggi' }] });
  g.net.handler = (url) => (url.includes('experiential')
    ? { code: 402, body: { error: { message: 'Verify with a payment method to unlock your account (a temporary $1 hold, released, not charged): add one at https://platform.experientiallabs.ai/credits?add-card=1 -- everything else' } } }
    : { code: 200, body: { choices: [{ message: { content: isi } }] } });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.equal(g.net.calls.filter((c) => c.url.includes('experiential')).length, 1, 'model kedua di akun yang sama dilewati');
  assert.match(r.data.ai, /^Groq/);
  assert.equal(r.data.gagalAi.length, 1);
  assert.match(r.data.gagalAi[0], /claude-haiku-5\.5: Experiential Labs: akun belum diverifikasi/);
});

test('foto.baca lewat NVIDIA: kunci NVIDIA_API_KEY, tanpa response_format, max_tokens diisi, model bisa diganti', () => {
  const { g, foto } = siapFoto();
  g.props.set('NVIDIA_API_KEY', 'nvapi-x');
  g.props.set('AI_PENYEDIA', 'nvidia');
  const isi = JSON.stringify({ kualitas: 'jelas', baris: [{ noDada: '1', jumlahX: '4', kelebihanJarak: '325', keterangan: '', yakin: 'tinggi' }] });
  g.net.handler = () => ({ code: 200, body: { choices: [{ message: { content: 'Berikut hasilnya:\n```json\n' + isi + '\n```' }, finish_reason: 'stop' }] } });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 4, lariLebih: 325 });
  assert.match(r.data.ai, /^NVIDIA minimax-m3.1-flash/);
  const c = g.net.calls[0];
  assert.equal(c.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(c.opts.headers.Authorization, 'Bearer nvapi-x');
  const b = JSON.parse(c.opts.payload);
  assert.equal(b.response_format, undefined);
  assert.equal(b.max_tokens, 4000);
  assert.deepEqual(b.chat_template_kwargs, { enable_thinking: false });
  // model menolak opsi berpikir -> dikirim ulang tanpa opsi; jawaban hanya di reasoning_content tetap terbaca
  const kirim = [];
  g.net.handler = (url, opts) => {
    const body = JSON.parse(opts.payload);
    kirim.push(Boolean(body.chat_template_kwargs));
    if (body.chat_template_kwargs) return { code: 400, body: { error: { message: 'unexpected field chat_template_kwargs' } } };
    return { code: 200, body: { choices: [{ message: { content: null, reasoning_content: 'Hitung X baris 1: {"x":1} ... jawaban: ' + isi }, finish_reason: 'stop' }] } };
  };
  g.net.calls.length = 0;
  const r1 = foto();
  assert.equal(r1.ok, true, r1.error);
  assert.deepEqual(kirim, [true, false]);
  assert.deepEqual(r1.data.baris[0].nilai, { lariPutaran: 4, lariLebih: 325 });
  g.props.set('NVIDIA_MODEL', 'google/gemma-3-27b-it, meta/llama-4-maverick-17b-128e-instruct');
  g.net.calls.length = 0;
  foto();
  assert.equal(JSON.parse(g.net.calls[0].opts.payload).model, 'google/gemma-3-27b-it');
});

test('foto.baca: Gemini tidak dipakai sebagai cadangan otomatis walau kuncinya terisi', () => {
  const { g, foto } = siapFoto();
  g.props.set('CF_ACCOUNT_ID', 'c'.repeat(32));
  g.props.set('CF_API_TOKEN', 't');
  g.props.set('GEMINI_API_KEY', 'k');
  g.net.handler = () => ({ code: 502, body: {} });
  foto();
  assert.equal(g.net.calls.some((c) => c.url.includes('generativelanguage')), false);
});

test('simpan dari foto: log ditandai dan oleh diisi testor kelompok yang valid', () => {
  const { g, admin, keg, add } = siapFoto();
  const t = admin('testor.add', { kegiatanId: keg.id, rows: [{ nama: 'Budi', nip: '1', pos: 'A', warna: 'Merah' }, { nama: 'Sri', nip: '2', pos: 'B1', warna: 'Merah' }] }).data;
  const idA = (t.added || t).find((x) => x.pos === 'A').id;
  const idB1 = (t.added || t).find((x) => x.pos === 'B1').id;
  const r = admin('peserta.updateMany', { kegiatanId: keg.id, sumber: 'foto', oleh: { A: idA, B1: idA }, updates: [{ id: add[0].id, patch: { lariPutaran: 5, lariLebih: 10 } }] });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data[0].peserta.olehA, idA);
  assert.notEqual(r.data[0].peserta.olehB1, idA, 'testor pos lain tidak dipakai');
  assert.ok(idB1);
  const log = g.ss.getSheetByName('Log').rows.filter((x) => x && x[3] === 'Admin (foto formulir)');
  assert.equal(log.length, 1);
});

test('urutan prodi per kegiatan disimpan dan dibersihkan', () => {
  const { admin, keg } = siap();
  const k = admin('kegiatan.save', { kegiatan: { id: keg.id, urutProdi: 'tep, TBJP,TEP,<x>,mtp' } }).data;
  assert.equal(k.urutProdi, 'TEP,TBJP,MTP');
});

test('foto.baca lewat Cloudflare Workers AI: dipilih otomatis bila token ada, gambar dikirim sebagai data URI', () => {
  const { g, add, foto } = siapFoto();
  const akun = 'a'.repeat(32);
  g.props.set('CF_ACCOUNT_ID', akun);
  g.props.set('CF_API_TOKEN', 'token-cf-rahasia');
  g.net.handler = () => ({ code: 200, body: { success: true, errors: [], result: { choices: [{ message: { role: 'assistant', content: '```json\n' + JSON.stringify({ baris: [{ noDada: '1', putaran: 6, lebih: 30, yakin: 'sedang' }] }) + '\n```' } }] } } });
  const r = foto();
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.baris[0].nilai, { lariPutaran: 6, lariLebih: 30 });
  assert.equal(r.data.baris[0].pesertaId, add[0].id);
  const call = g.net.calls[0];
  assert.equal(call.url, `https://api.cloudflare.com/client/v4/accounts/${akun}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
  assert.equal(call.opts.headers.Authorization, 'Bearer token-cf-rahasia');
  const kirim = JSON.parse(call.opts.payload);
  assert.equal(kirim.messages[0].content[1].image_url.url, 'data:image/jpeg;base64,QUJD');
  assert.equal(kirim.response_format.type, 'json_schema');
  assert.deepEqual(kirim.response_format.json_schema.schema.properties.baris.items.properties.jumlahX, { type: 'string' });
  assert.equal(JSON.stringify(r).includes('token-cf-rahasia'), false);
});

test('foto.baca Cloudflare: kuota habis, model berbayar, token salah, dan pengaturan belum lengkap', () => {
  const { g, foto } = siapFoto();
  g.props.set('CF_API_TOKEN', 't');
  assert.equal(foto().code, 'setup', 'CF_ACCOUNT_ID wajib');
  g.props.set('CF_ACCOUNT_ID', 'b'.repeat(32));
  g.net.handler = () => ({ code: 429, body: { success: false, errors: [{ code: 3036, message: 'used up your daily free allocation' }] } });
  const kuota = foto();
  assert.equal(kuota.code, 'busy');
  assert.match(kuota.error, /07\.00 WIB/);
  g.props.set('CF_MODEL', '@cf/moonshotai/kimi-k2.6');
  g.net.handler = () => ({ code: 403, body: { success: false, errors: [{ code: 5035, message: 'requires Workers Paid' }] } });
  assert.match(foto().error, /berbayar/);
  assert.match(g.net.calls.at(-1).url, /ai\/run\/@cf\/moonshotai\/kimi-k2\.6$/);
  g.net.handler = () => ({ code: 401, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } });
  assert.match(foto().error, /CF_API_TOKEN/);
  g.props.set('AI_PENYEDIA', 'gemini');
  assert.equal(foto().code, 'setup', 'AI_PENYEDIA=gemini memaksa Gemini walau token Cloudflare ada');
  g.props.set('AI_PENYEDIA', 'lain');
  assert.match(foto().error, /AI_PENYEDIA/);
});
