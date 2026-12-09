// Jalankan: node --test scoring.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../scoring.js');

const peserta = (o) => ({ jk: 'L', lariPutaran: null, lariLebih: null, pushUp: null, sitUp: null, shuttle: null, ...o });

test('lari taruna mengikuti tabel L.VII.2 di batas atas, tengah, dan bawah', () => {
  assert.equal(G.nilaiLari('L', 3507), 100);
  assert.equal(G.nilaiLari('L', 4000), 100);
  assert.equal(G.nilaiLari('L', 3506), 99);
  assert.equal(G.nilaiLari('L', 2348), 39);
  assert.equal(G.nilaiLari('L', 1626), 1);
  assert.equal(G.nilaiLari('L', 1625), 0);
});

test('lari taruni memakai baris tabel yang tidak linear apa adanya', () => {
  assert.equal(G.nilaiLari('P', 2630), 100);
  assert.equal(G.nilaiLari('P', 2088), 51);
  assert.equal(G.nilaiLari('P', 2087), 50);
  assert.equal(G.nilaiLari('P', 1936), 39);
  assert.equal(G.nilaiLari('P', 1357), 1);
  assert.equal(G.nilaiLari('P', 1356), 0);
});

test('jarak lari = putaran x 600 m + kelebihan jarak', () => {
  assert.equal(G.jarakLari(5, 32), 3032);
  assert.equal(G.jarakLari(4, null), 2400);
  assert.equal(G.jarakLari(null, 100), null);
});

test('push up memakai nilai tertinggi yang jumlah minimalnya terpenuhi', () => {
  assert.equal(G.nilaiPushUp('L', 60), 100);
  assert.equal(G.nilaiPushUp('L', 42), 95);
  assert.equal(G.nilaiPushUp('L', 33), 52);
  assert.equal(G.nilaiPushUp('L', 32), 49);
  assert.equal(G.nilaiPushUp('L', 16), 1);
  assert.equal(G.nilaiPushUp('L', 15), 0);
  assert.equal(G.nilaiPushUp('P', 28), 100);
  assert.equal(G.nilaiPushUp('P', 18), 51);
  assert.equal(G.nilaiPushUp('P', 8), 3);
  assert.equal(G.nilaiPushUp('P', 7), 0);
});

test('sit up taruna dan taruni', () => {
  assert.equal(G.nilaiSitUp('L', 41), 100);
  assert.equal(G.nilaiSitUp('L', 27), 40);
  assert.equal(G.nilaiSitUp('L', 14), 1);
  assert.equal(G.nilaiSitUp('P', 42), 100);
  assert.equal(G.nilaiSitUp('P', 32), 53);
  assert.equal(G.nilaiSitUp('P', 25), 32);
  assert.equal(G.nilaiSitUp('P', 12), 2);
  assert.equal(G.nilaiSitUp('P', 11), 0);
});

test('shuttle run: makin cepat makin tinggi, presisi seperseratus detik', () => {
  assert.equal(G.nilaiShuttle('L', 15.8), 100);
  assert.equal(G.nilaiShuttle('L', 15.9), 100);
  assert.equal(G.nilaiShuttle('L', 16.0), 99);
  assert.equal(G.nilaiShuttle('L', 16.05), 98);
  assert.equal(G.nilaiShuttle('L', 18.7), 72);
  assert.equal(G.nilaiShuttle('L', 25.8), 1);
  assert.equal(G.nilaiShuttle('L', 25.81), 0);
  assert.equal(G.nilaiShuttle('P', 17.2), 100);
  assert.equal(G.nilaiShuttle('P', 22.2), 50);
  assert.equal(G.nilaiShuttle('P', 27.1), 1);
  assert.equal(G.nilaiShuttle('P', 0), null);
});

test('tabel norma monoton dan berisi 100 baris', () => {
  const rows = G.tabelNorma();
  assert.equal(rows.length, 100);
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].lariL < rows[i - 1].lariL);
    assert.ok(rows[i].lariP < rows[i - 1].lariP, `lari taruni nilai ${rows[i].nilai}`);
    assert.ok(rows[i].shuttleL > rows[i - 1].shuttleL);
  }
  assert.equal(rows[0].shuttleL, 15.9);
  assert.equal(rows[99].shuttleP, 27.1);
});

test('konversi huruf mengikuti Tabel 6 di setiap batas', () => {
  assert.deepEqual(G.konversi(86), { huruf: 'A', angka: 4 });
  assert.deepEqual(G.konversi(85.99), { huruf: 'A-', angka: 3.75 });
  assert.deepEqual(G.konversi(75), { huruf: 'B', angka: 3 });
  assert.deepEqual(G.konversi(67), { huruf: 'B-', angka: 2.75 });
  assert.deepEqual(G.konversi(45), { huruf: 'D', angka: 1 });
  assert.deepEqual(G.konversi(44.99), { huruf: 'E', angka: 0 });
  assert.equal(G.konversi(null), null);
});

test('contoh perhitungan pedoman 6.5.7: A=75, B=75 menghasilkan NKA 75 (B, 3,00) dan lulus', () => {
  // Taruna: lari 3032 m = 75, push 38 = 75, sit 36 = 75, shuttle 18,4 = 75
  const h = G.hitung(peserta({ lariPutaran: 5, lariLebih: 32, pushUp: 38, sitUp: 36, shuttle: 18.4 }));
  assert.equal(h.nA, 75);
  assert.equal(h.rataB, 75);
  assert.equal(h.nka, 75);
  assert.equal(h.huruf, 'B');
  assert.equal(h.status, 'lulus');
});

test('NKA >= batas lulus tetapi satu materi < 42 wajib ujian ulang materi tersebut', () => {
  // lari 3507 m (100), push up 25 (28), sit up 50 (100), shuttle 14,5 (100) -> NKA 88
  const h = G.hitung(peserta({ lariPutaran: 5, lariLebih: 507, pushUp: 25, sitUp: 50, shuttle: 14.5 }));
  assert.ok(h.nka >= G.BATAS_LULUS_NKA);
  assert.equal(h.status, 'ulang-materi');
  assert.deepEqual(h.gagal, ['Push Up']);
});

test('NKA tepat di bawah batas lulus wajib ujian ulang seluruh materi walau semua materi >= 42', () => {
  // nA = 39 (2348 m), B semua 95 -> NKA 67, di bawah batas 71
  const h = G.hitung(peserta({ lariPutaran: 3, lariLebih: 548, pushUp: 42, sitUp: 40, shuttle: 16.4 }));
  assert.equal(h.nka, 67);
  assert.ok(h.nka < G.BATAS_LULUS_NKA);
  assert.equal(h.status, 'ulang-semua');
});

test('NKA rendah wajib ujian ulang seluruh materi', () => {
  const h = G.hitung(peserta({ lariPutaran: 3, lariLebih: 0, pushUp: 38, sitUp: 36, shuttle: 18.4 }));
  assert.ok(h.nka < G.BATAS_LULUS_NKA);
  assert.equal(h.status, 'ulang-semua');
});

test('data belum lengkap dan tidak diizinkan medis', () => {
  const kosong = G.hitung(peserta({ pushUp: 40 }));
  assert.equal(kosong.status, 'belum');
  assert.equal(kosong.nka, null);
  assert.equal(kosong.nPush, 85);
  assert.equal(G.hitung(peserta({ izin: 'tidak' })).status, 'medis');
});

test('hitung tidak mengubah objek peserta', () => {
  const p = Object.freeze(peserta({ lariPutaran: 5, pushUp: 30 }));
  assert.doesNotThrow(() => G.hitung(p));
});

const idsN = (n) => Array.from({ length: n }, (_, i) => 'p' + i);
function cekRompi(a, maxNo) {
  const pairs = new Set(a.map((x) => x.warna + '#' + x.noDada));
  assert.equal(pairs.size, a.length, 'setiap rompi (warna + nomor) hanya dipakai satu peserta');
  assert.ok(a.every((x) => Number(x.noDada) >= 1 && Number(x.noDada) <= maxNo), `nomor dalam 1..${maxNo}`);
  const perGel = new Map();
  a.forEach((x) => perGel.set(x.gelombang, [...(perGel.get(x.gelombang) || []), x]));
  perGel.forEach((list, g) => {
    assert.equal(new Set(list.map((x) => x.noDada)).size, list.length, `nomor dalam gelombang ${g} tidak berulang`);
    assert.ok(list.length <= 50);
  });
}

test('rompi gelombang 1: Merah 1-10, Kuning 11-20, Abu-abu 21-30, Hijau Tua 31-40, Hijau Muda 41-50', () => {
  const a = G.aturDada(idsN(50));
  assert.deepEqual(a[0], { id: 'p0', gelombang: '1', warna: 'Merah', noDada: '1' });
  assert.deepEqual(a[10], { id: 'p10', gelombang: '1', warna: 'Kuning', noDada: '11' });
  assert.deepEqual(a[20], { id: 'p20', gelombang: '1', warna: 'Abu-abu', noDada: '21' });
  assert.deepEqual(a[49], { id: 'p49', gelombang: '1', warna: 'Hijau Muda', noDada: '50' });
});

test('rompi gelombang 2 memakai nomor 1-50 lagi dengan warna ditukar', () => {
  const a = G.aturDada(idsN(100));
  const g2 = a.filter((x) => x.gelombang === '2');
  assert.deepEqual(g2.map((x) => Number(x.noDada)).sort((p, q) => p - q), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.notEqual(g2.find((x) => x.noDada === '1').warna, 'Merah');
  cekRompi(a, 50);
});

test('stok nomor 1-50 cukup untuk 5 gelombang (250 peserta), lebih dari itu ditolak', () => {
  cekRompi(G.aturDada(idsN(250)), 50);
  assert.throws(() => G.aturDada(idsN(251)), /250/);
});

test('stok nomor 1-60 cukup untuk 6 gelombang, 1-90 untuk 9 gelombang', () => {
  cekRompi(G.aturDada(idsN(300), 60), 60);
  cekRompi(G.aturDada(idsN(450), 90), 90);
  assert.equal(G.kapasitasRompi(60), 300);
  assert.equal(G.kapasitasRompi(95), 450);
  assert.throws(() => G.aturDada(idsN(301), 60), /300/);
});

test('stok lebih besar tetap memakai nomor 1-50 dulu selama gelombangnya cukup', () => {
  cekRompi(G.aturDada(idsN(250), 70), 50);
  cekRompi(G.aturDada(idsN(100), 90), 50);
  cekRompi(G.aturDada(idsN(297), 70), 70);
});

test('stok kurang dari 50 nomor per warna tidak cukup untuk satu gelombang', () => {
  assert.equal(G.kapasitasRompi(40), 0);
  assert.throws(() => G.aturDada(idsN(10), 40), /50/);
});

test('duplikat rompi (warna + nomor sama) terdeteksi', () => {
  const dup = G.duplikatDada([
    { id: 'a', warna: 'Merah', noDada: '1' },
    { id: 'b', warna: 'merah', noDada: '01' },
    { id: 'c', warna: 'Kuning', noDada: '1' },
    { id: 'd', warna: '', noDada: '' },
  ]);
  assert.deepEqual([...dup].sort(), ['a', 'b']);
});

test('kode prodi dikenali dari nama program studi', () => {
  assert.equal(G.kodeProdi('D3 TBJP'), 'TBJP');
  assert.equal(G.kodeProdi('d3 tep'), 'TEP');
  assert.equal(G.kodeProdi('D3 MTP'), 'MTP');
  assert.equal(G.kodeProdi('D4 Lain'), '');
});

test('urutan prodi default TBJP, TEP, TMP, MTP, prodi lain di akhir', () => {
  const list = ['D3 MTP', 'D4 Lain', 'D3 TMP', 'D3 TBJP', 'D3 TEP'].sort(G.bandingProdi);
  assert.deepEqual(list, ['D3 TBJP', 'D3 TEP', 'D3 TMP', 'D3 MTP', 'D4 Lain']);
});

test('nomor dada ganda dalam satu gelombang terdeteksi walau warnanya berbeda', () => {
  const ganda = G.nomorGandaGelombang([
    { id: 'a', gelombang: '1', warna: 'Merah', noDada: '71' },
    { id: 'b', gelombang: '1', warna: 'Kuning', noDada: '071' },
    { id: 'c', gelombang: '2', warna: 'Merah', noDada: '71' },
    { id: 'd', gelombang: '1', warna: 'Merah', noDada: '1' },
    { id: 'e', gelombang: '', warna: '', noDada: '' },
  ]);
  assert.deepEqual([...ganda].sort(), ['a', 'b']);
});

test('kelompok boleh 11 orang dengan nomor tidak urut tanpa dianggap ganda', () => {
  const kelompok = [...Array.from({ length: 10 }, (_, i) => ({ id: 'p' + i, gelombang: '1', warna: 'Merah', noDada: String(i + 1) })),
    { id: 'p71', gelombang: '1', warna: 'Merah', noDada: '71' }];
  assert.equal(G.nomorGandaGelombang(kelompok).size, 0);
  assert.equal(G.duplikatDada(kelompok).size, 0);
});

const stokPenuh = (maxNo) => Object.fromEntries(G.WARNA_DADA.map((w) => [w, Array.from({ length: maxNo }, (_, i) => i + 1)]));
function cekStok(a, stok) {
  cekRompi(a, Infinity);
  a.forEach((x) => assert.ok(stok[x.warna].includes(Number(x.noDada)), `rompi ${x.warna} ${x.noDada} ada di stok`));
}

test('inventaris penuh 1-50 menghasilkan pembagian yang sama dengan pola standar', () => {
  const ids = idsN(250);
  assert.deepEqual(G.aturDadaStok(ids, stokPenuh(50)), G.aturDada(ids, 50));
});

test('rompi rusak diganti cadangan: Merah gelombang 1 = 1-6, 8-10, 71', () => {
  const stok = stokPenuh(50);
  stok.Merah = [...stok.Merah.filter((n) => n !== 7), 71];
  const a = G.aturDadaStok(idsN(100), stok);
  const merah1 = a.filter((x) => x.gelombang === '1' && x.warna === 'Merah').map((x) => Number(x.noDada));
  assert.deepEqual(merah1, [1, 2, 3, 4, 5, 6, 8, 9, 10, 71]);
  cekStok(a, stok);
});

test('inventaris tidak rata (ada warna punya nomor lebih banyak) tetap tanpa bentrok', () => {
  const stok = stokPenuh(60);
  stok['Hijau Muda'] = stok['Hijau Muda'].filter((n) => ![3, 15, 44].includes(n));
  stok.Kuning = [...stok.Kuning, 61, 62, 63];
  const a = G.aturDadaStok(idsN(290), stok);
  assert.equal(a.length, 290);
  cekStok(a, stok);
  const ukuran = new Map();
  a.forEach((x) => ukuran.set(x.gelombang + x.warna, (ukuran.get(x.gelombang + x.warna) || 0) + 1));
  assert.ok([...ukuran.values()].every((n) => n >= 8 && n <= 12), 'ukuran kelompok tetap sekitar 10');
  assert.ok([...new Set(a.map((x) => x.gelombang))].every((g) => a.filter((x) => x.gelombang === g).length <= 50), 'satu gelombang tetap paling banyak 50 orang');
});

test('stok kurang disebutkan warna dan jumlahnya', () => {
  const stok = stokPenuh(50);
  stok.Abu = undefined;
  stok['Abu-abu'] = Array.from({ length: 35 }, (_, i) => i + 1);
  assert.throws(() => G.aturDadaStok(idsN(200), stok), /Abu-abu/);
});

test('kode prodi dikenali dari nama lengkap program studi', () => {
  assert.equal(G.kodeProdi('D3 Teknologi Bangunan dan Jalur Perkeretaapian'), 'TBJP');
  assert.equal(G.kodeProdi('Diploma III Teknologi Elektrik Perkeretaapian'), 'TEP');
  assert.equal(G.kodeProdi('D3 Teknologi Mekanika Perkeretaapian'), 'TMP');
  assert.equal(G.kodeProdi('D3 Manajemen Transportasi Perkeretaapian'), 'MTP');
  const urut = ['D3 Manajemen Transportasi Perkeretaapian', 'D3 Teknologi Mekanika Perkeretaapian', 'D3 Teknologi Bangunan dan Jalur Perkeretaapian', 'D3 Teknologi Elektrik Perkeretaapian'].sort(G.bandingProdi);
  assert.deepEqual(urut.map(G.kodeProdi), ['TBJP', 'TEP', 'TMP', 'MTP']);
});

test('blok 10 nomor lengkap didahulukan: Merah 7 rusak, kelompok memakai Merah 71-80', () => {
  const stok = stokPenuh(50);
  stok.Merah = [...stok.Merah.filter((n) => n !== 7), 71, 72, 73, 74, 75, 76, 77, 78, 79, 80];
  const a = G.aturDadaStok(idsN(250), stok);
  cekStok(a, stok);
  const kelompok = new Map();
  a.forEach((x) => kelompok.set(x.gelombang + ' ' + x.warna, [...(kelompok.get(x.gelombang + ' ' + x.warna) || []), Number(x.noDada)]));
  const merah = [...kelompok].filter(([k]) => k.endsWith('Merah')).map(([, ns]) => ns);
  assert.ok(merah.some((ns) => ns.join() === '71,72,73,74,75,76,77,78,79,80'), 'satu kelompok Merah memakai 71-80');
  [...kelompok.values()].forEach((ns) => {
    assert.equal(ns.length, 10);
    assert.equal(ns[9] - ns[0], 9, `kelompok berurutan lengkap: ${ns.join(',')}`);
  });
  assert.ok(!a.some((x) => x.warna === 'Merah' && Number(x.noDada) <= 10), 'blok Merah 1-10 yang tidak lengkap tidak dipakai');
});

test('beberapa rompi rusak di warna berbeda, semua kelompok tetap berurutan bila ada blok lengkap', () => {
  const stok = stokPenuh(80);
  stok.Kuning = stok.Kuning.filter((n) => n !== 15);
  stok['Hijau Tua'] = stok['Hijau Tua'].filter((n) => n !== 33 && n !== 2);
  const a = G.aturDadaStok(idsN(200), stok);
  cekStok(a, stok);
  const kelompok = new Map();
  a.forEach((x) => kelompok.set(x.gelombang + ' ' + x.warna, [...(kelompok.get(x.gelombang + ' ' + x.warna) || []), Number(x.noDada)]));
  [...kelompok.values()].forEach((ns) => assert.equal(ns[ns.length - 1] - ns[0], ns.length - 1, `berurutan: ${ns.join(',')}`));
});

test('urutan prodi bisa diatur per kegiatan; prodi yang tidak disebut menyusul', () => {
  const urut = G.urutanProdi('TEP, mtp');
  assert.deepEqual(urut, ['TEP', 'MTP', 'TBJP', 'TMP']);
  const list = ['D3 TBJP', 'D3 TMP', 'D3 MTP', 'Lainnya', 'D3 TEP'];
  assert.deepEqual([...list].sort((a, b) => G.bandingProdi(a, b, urut)), ['D3 TEP', 'D3 MTP', 'D3 TBJP', 'D3 TMP', 'Lainnya']);
  assert.deepEqual([...list].sort(G.bandingProdi), ['D3 TBJP', 'D3 TEP', 'D3 TMP', 'D3 MTP', 'Lainnya'], 'tanpa urutan = baku');
  assert.deepEqual(G.urutanProdi(''), G.PRODI_URUT);
});
