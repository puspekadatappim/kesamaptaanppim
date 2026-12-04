/* Perhitungan nilai Tes Kesamaptaan PPI Madiun
 * Sumber: Pedoman Pola Pengasuhan Taruna 2025, 6.5 dan Lampiran VII (Tabel L.VII.2).
 * Dipakai oleh index.html (window.Garjas) dan oleh tes Node (module.exports). */
(function (root) {
  'use strict';

  const LARI_PUTARAN_M = 600;
  const BATAS_LULUS_NKA = 67;
  const BATAS_MATERI = 42;

  // Lari 12 menit, Taruna: turun 19 m per poin (3507 untuk nilai 100 sampai 1626 untuk nilai 1).
  const LARI_TARUNA = Array.from({ length: 100 }, (_, i) => 3507 - 19 * i);

  // Lari 12 menit, Taruni: disalin apa adanya dari tabel (tidak linear di beberapa baris). Indeks 0 = nilai 100.
  const LARI_TARUNI = [
    2630, 2619, 2608, 2597, 2586, 2575, 2564, 2553, 2542, 2531,
    2520, 2509, 2498, 2487, 2476, 2465, 2454, 2443, 2432, 2421,
    2410, 2399, 2388, 2377, 2366, 2355, 2344, 2333, 2322, 2311,
    2300, 2289, 2278, 2267, 2256, 2245, 2234, 2223, 2212, 2201,
    2190, 2179, 2168, 2157, 2146, 2135, 2124, 2113, 2102, 2088,
    2074, 2060, 2046, 2033, 2019, 2005, 1992, 1979, 1966, 1953,
    1940, 1936, 1927, 1914, 1901, 1888, 1875, 1862, 1849, 1823,
    1810, 1797, 1783, 1775, 1769, 1741, 1727, 1714, 1701, 1672,
    1667, 1642, 1627, 1612, 1597, 1582, 1567, 1552, 1537, 1522,
    1507, 1492, 1477, 1447, 1432, 1417, 1402, 1387, 1372, 1357,
  ];

  // Push Up dan Sit Up 1 menit: pasangan [nilai, jumlah minimal].
  const PUSH = {
    L: [[100, 43], [95, 42], [90, 41], [85, 40], [80, 39], [75, 38], [70, 37], [65, 36], [60, 35], [55, 34],
      [52, 33], [49, 32], [46, 31], [43, 30], [40, 29], [37, 28], [34, 27], [31, 26], [28, 25], [25, 24],
      [22, 23], [19, 22], [16, 21], [13, 20], [10, 19], [7, 18], [4, 17], [1, 16]],
    P: [[100, 28], [95, 27], [90, 26], [85, 25], [80, 24], [75, 23], [70, 22], [65, 21], [60, 20], [55, 19],
      [51, 18], [47, 17], [42, 16], [37, 15], [32, 14], [28, 13], [23, 12], [18, 11], [13, 10], [8, 9], [3, 8]],
  };
  const SIT = {
    L: [[100, 41], [95, 40], [90, 39], [85, 38], [80, 37], [75, 36], [70, 35], [65, 34], [60, 33], [55, 32],
      [52, 31], [49, 30], [46, 29], [43, 28], [40, 27], [37, 26], [34, 25], [31, 24], [28, 23], [25, 22],
      [22, 21], [19, 20], [16, 19], [13, 18], [10, 17], [7, 16], [4, 15], [1, 14]],
    P: [[100, 42], [95, 41], [90, 40], [85, 39], [80, 38], [75, 37], [70, 36], [65, 35], [60, 34], [55, 33],
      [53, 32], [50, 31], [46, 30], [44, 29], [42, 28], [37, 27], [34, 26], [32, 25], [30, 24], [27, 23],
      [24, 22], [22, 21], [20, 20], [18, 19], [15, 18], [12, 17], [10, 16], [8, 15], [6, 14], [4, 13], [2, 12]],
  };

  // Shuttle Run 3x bolak-balik: batas waktu naik 0,1 detik per poin, disimpan dalam persepuluh detik.
  const SHUTTLE_BASE_DS = { L: 159, P: 172 };

  const HURUF = [
    [86, 'A', 4.0], [81, 'A-', 3.75], [76, 'B+', 3.5], [71, 'B', 3.0], [66, 'B-', 2.75],
    [61, 'C+', 2.5], [51, 'C', 2.0], [45, 'D', 1.0], [-Infinity, 'E', 0.0],
  ];

  const MATERI = [
    ['nA', 'Garjas A (Lari)'],
    ['nPush', 'Push Up'],
    ['nSit', 'Sit Up'],
    ['nShuttle', 'Shuttle Run'],
  ];

  const round2 = (x) => Math.round(x * 100) / 100;
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const jkKey = (jk) => (jk === 'P' ? 'P' : 'L');

  function jarakLari(putaran, lebih) {
    if (!isNum(putaran)) return null;
    return putaran * LARI_PUTARAN_M + (isNum(lebih) ? lebih : 0);
  }

  function nilaiLari(jk, meter) {
    if (!isNum(meter)) return null;
    const table = jkKey(jk) === 'P' ? LARI_TARUNI : LARI_TARUNA;
    const idx = table.findIndex((min) => meter >= min);
    return idx === -1 ? 0 : 100 - idx;
  }

  function nilaiJumlah(table, jk, jumlah) {
    if (!isNum(jumlah)) return null;
    const row = table[jkKey(jk)].find(([, min]) => jumlah >= min);
    return row ? row[0] : 0;
  }

  const nilaiPushUp = (jk, n) => nilaiJumlah(PUSH, jk, n);
  const nilaiSitUp = (jk, n) => nilaiJumlah(SIT, jk, n);

  function batasShuttle(jk, nilai) {
    return (SHUTTLE_BASE_DS[jkKey(jk)] + (100 - nilai)) / 10;
  }

  function nilaiShuttle(jk, detik) {
    if (!isNum(detik) || detik <= 0) return null;
    const tDs = round2(detik) * 10;
    const base = SHUTTLE_BASE_DS[jkKey(jk)];
    for (let nilai = 100; nilai >= 1; nilai -= 1) {
      if (tDs <= base + (100 - nilai) + 1e-9) return nilai;
    }
    return 0;
  }

  function konversi(nka) {
    if (!isNum(nka)) return null;
    const v = round2(nka);
    const [, huruf, angka] = HURUF.find(([min]) => v >= min);
    return { huruf, angka };
  }

  function tentukanStatus(p, n) {
    if (p.izin === 'tidak') return { status: 'medis', keterangan: 'Tidak diizinkan tim medis', gagal: [] };
    if (n.nka === null) return { status: 'belum', keterangan: 'Data belum lengkap', gagal: [] };
    const gagal = MATERI.filter(([k]) => n[k] < BATAS_MATERI).map(([, label]) => label);
    if (n.nka < BATAS_LULUS_NKA) {
      return { status: 'ulang-semua', keterangan: 'Ujian ulang seluruh materi (Garjas A dan B)', gagal };
    }
    if (gagal.length) return { status: 'ulang-materi', keterangan: 'Ujian ulang materi: ' + gagal.join(', '), gagal };
    return { status: 'lulus', keterangan: 'Lulus', gagal };
  }

  /** Hitung seluruh nilai seorang peserta. Tidak mengubah objek masukan. */
  function hitung(p) {
    const jk = jkKey(p.jk);
    const meter = jarakLari(p.lariPutaran, p.lariLebih);
    const nA = nilaiLari(jk, meter);
    const nPush = nilaiPushUp(jk, p.pushUp);
    const nSit = nilaiSitUp(jk, p.sitUp);
    const nShuttle = nilaiShuttle(jk, p.shuttle);
    const lengkapB = [nPush, nSit, nShuttle].every(isNum);
    const rataB = lengkapB ? (nPush + nSit + nShuttle) / 3 : null;
    const nka = isNum(nA) && lengkapB ? round2((nA + rataB) / 2) : null;
    const n = { meter, nA, nPush, nSit, nShuttle, rataB, nka };
    const konv = konversi(nka) || { huruf: null, angka: null };
    return Object.freeze({ ...n, ...konv, ...tentukanStatus(p, n) });
  }

  /** Baris tabel norma 100..1 untuk tampilan referensi. */
  function tabelNorma() {
    const sparse = (t, jk, nilai) => {
      const row = t[jk].find(([v]) => v === nilai);
      return row ? row[1] : null;
    };
    return Array.from({ length: 100 }, (_, i) => {
      const nilai = 100 - i;
      return {
        nilai,
        lariL: LARI_TARUNA[i], lariP: LARI_TARUNI[i],
        pushL: sparse(PUSH, 'L', nilai), pushP: sparse(PUSH, 'P', nilai),
        sitL: sparse(SIT, 'L', nilai), sitP: sparse(SIT, 'P', nilai),
        shuttleL: batasShuttle('L', nilai), shuttleP: batasShuttle('P', nilai),
      };
    });
  }

  // Rompi nomor dada: 5 warna x 10 nomor per gelombang (50 peserta, sesuai kapasitas lintasan lari).
  const WARNA_DADA = ['Merah', 'Kuning', 'Abu-abu', 'Hijau Tua', 'Hijau Muda'];
  const NOMOR_PER_WARNA = 10;
  const PER_GELOMBANG = WARNA_DADA.length * NOMOR_PER_WARNA;
  const MAKS_TAMBAHAN = 2; // kelompok boleh berisi sampai 12 orang bila ada rompi warna lain yang kurang

  // Stok rompi tiap warna bernomor 1..maxNo, dipakai per blok 10 nomor (1-10, 11-20, ...).
  // Satu gelombang = 5 warna, masing-masing satu blok, dengan blok berbeda (nomor tidak berulang dalam gelombang).
  // Setiap pasangan (warna, blok) dipakai sekali sepanjang tes, sehingga gelombang berikutnya memakai nomor
  // yang sama dengan warna ditukar. Banyak gelombang maksimum = banyak blok.
  const jumlahBlok = (maxNo) => Math.floor(maxNo / NOMOR_PER_WARNA);
  function kapasitasRompi(maxNo = 50) {
    const blok = jumlahBlok(maxNo);
    return blok < WARNA_DADA.length ? 0 : blok * PER_GELOMBANG;
  }

  /** Blok dikelompokkan per 5 agar 5 gelombang pertama memakai nomor 1-50 dengan warna ditukar.
   *  Sisa blok hanya digabung ke kelompok terakhir bila gelombang yang diperlukan melebihi kelompok penuh. */
  function kelompokBlok(blok, gelPerlu) {
    const w = WARNA_DADA.length;
    const n = Math.floor(blok / w);
    const gabungSisa = gelPerlu > n * w;
    return Array.from({ length: n }, (_, i) => ({
      base: i * w,
      size: gabungSisa && i === n - 1 ? blok - i * w : w,
    }));
  }

  function blokUntuk(kelompok, gel, warnaIdx) {
    let sisa = gel;
    for (const { base, size } of kelompok) {
      if (sisa < size) return base + (((warnaIdx - sisa) % size) + size) % size;
      sisa -= size;
    }
    return null;
  }

  /** Bagi gelombang, warna, dan nomor dada. Melempar RangeError bila stok rompi tidak cukup. */
  function aturDada(ids, maxNo = 50) {
    const kap = kapasitasRompi(maxNo);
    if (!kap) throw new RangeError(`Stok rompi minimal nomor 1-50 per warna untuk satu gelombang (sekarang 1-${maxNo}).`);
    if (ids.length > kap) throw new RangeError(`Stok rompi nomor 1-${maxNo} hanya cukup untuk ${kap} peserta (${kap / PER_GELOMBANG} gelombang); ada ${ids.length} peserta.`);
    const kelompok = kelompokBlok(jumlahBlok(maxNo), Math.ceil(ids.length / PER_GELOMBANG));
    return ids.map((id, i) => {
      const gel = Math.floor(i / PER_GELOMBANG);
      const pos = i % PER_GELOMBANG;
      const warnaIdx = Math.floor(pos / NOMOR_PER_WARNA);
      const blok = blokUntuk(kelompok, gel, warnaIdx);
      return { id, gelombang: String(gel + 1), warna: WARNA_DADA[warnaIdx], noDada: String(blok * NOMOR_PER_WARNA + (pos % NOMOR_PER_WARNA) + 1) };
    });
  }

  /** Id peserta yang memakai rompi (warna + nomor) yang sama dengan peserta lain. */
  function duplikatDada(list) {
    const byKey = new Map();
    list.forEach((p) => {
      const w = String(p.warna || '').trim().toLowerCase();
      const n = String(p.noDada || '').trim().replace(/^0+(?=\d)/, '');
      if (!w || !n) return;
      const k = w + '#' + n;
      byKey.set(k, [...(byKey.get(k) || []), p.id]);
    });
    return new Set([...byKey.values()].filter((ids) => ids.length > 1).flat());
  }

  /**
   * Bagi gelombang, warna, dan nomor dada dari inventaris rompi yang tersedia.
   * stok: { warna: [nomor tersedia] } (rompi rusak/hilang tidak dimasukkan).
   * Pola dasar sama dengan aturDada (blok 10 nomor, warna bergiliran antar gelombang) di atas blok yang
   * hampir lengkap untuk semua warna. Kekurangan karena rompi rusak diisi rompi cadangan yang nomornya
   * belum dipakai di gelombang itu: warna yang sama dulu, bila tidak ada warna lain (kelompok jadi 11).
   */
  function aturDadaStok(ids, stok) {
    const tersedia = Object.fromEntries(WARNA_DADA.map((w) => [w,
      [...new Set((stok[w] || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)]));
    const total = WARNA_DADA.reduce((s, w) => s + tersedia[w].length, 0);
    if (ids.length > total) {
      throw new RangeError(`Inventaris rompi hanya ${total} (${WARNA_DADA.map((w) => `${w} ${tersedia[w].length}`).join(', ')}); ada ${ids.length} peserta.`);
    }
    const blokDari = (n) => Math.floor((n - 1) / NOMOR_PER_WARNA);
    // Jumlah blok pola dasar mengikuti stok median per warna; nomor di luarnya menjadi cadangan.
    const jumlah = WARNA_DADA.map((w) => tersedia[w].length).sort((a, b) => a - b);
    const blokLengkap = Math.floor(jumlah[Math.floor(jumlah.length / 2)] / NOMOR_PER_WARNA);
    const gelPerlu = Math.ceil(ids.length / PER_GELOMBANG);
    const kelompok = blokLengkap >= WARNA_DADA.length ? kelompokBlok(blokLengkap, gelPerlu) : [];
    const rencana = (g, c) => blokUntuk(kelompok, g, c);
    const dipakai = Object.fromEntries(WARNA_DADA.map((w) => [w, new Set()]));
    const hasil = [];
    for (let g = 0; g < gelPerlu; g += 1) {
      const slot = ids.slice(g * PER_GELOMBANG, (g + 1) * PER_GELOMBANG);
      const target = WARNA_DADA.map((_, c) => Math.max(0, Math.min(NOMOR_PER_WARNA, slot.length - c * NOMOR_PER_WARNA)));
      const nomorGel = new Set();
      const ambil = (w, n, list) => { dipakai[w].add(n); nomorGel.add(n); list.push(n); };
      const nantiDipakai = (c, n) => { for (let h = g + 1; h < gelPerlu; h += 1) if (rencana(h, c) === blokDari(n)) return true; return false; };
      // Blok "lengkap" untuk t orang: nomor b*10+1 .. b*10+t semuanya tersedia dan belum dipakai di gelombang ini.
      const blokGel = new Set();
      const isiBlok = (c, b, t) => {
        const w = WARNA_DADA[c];
        const ns = Array.from({ length: t }, (_, i) => b * NOMOR_PER_WARNA + i + 1);
        return ns.every((n) => tersedia[w].includes(n) && !dipakai[w].has(n) && !nomorGel.has(n)) ? ns : null;
      };
      const pilihan = WARNA_DADA.map(() => []);
      const pakaiBlok = (c, b, ns) => { blokGel.add(b); ns.forEach((n) => ambil(WARNA_DADA[c], n, pilihan[c])); };
      // 1) pola dasar bila bloknya lengkap
      WARNA_DADA.forEach((_, c) => {
        const b = rencana(g, c);
        if (!target[c] || b === null || blokGel.has(b)) return;
        const ns = isiBlok(c, b, target[c]);
        if (ns) pakaiBlok(c, b, ns);
      });
      // 2) blok lengkap lain dari warna yang sama (misal Merah 71-80 bila Merah 7 rusak);
      //    blok yang tidak direncanakan untuk gelombang berikutnya didahulukan.
      WARNA_DADA.forEach((w, c) => {
        if (!target[c] || pilihan[c].length) return;
        const calon = [...new Set(tersedia[w].map(blokDari))].filter((b) => !blokGel.has(b))
          .map((b) => ({ b, ns: isiBlok(c, b, target[c]) })).filter((x) => x.ns)
          .sort((x, y) => Number(nantiDipakai(c, x.ns[0])) - Number(nantiDipakai(c, y.ns[0])) || x.b - y.b);
        if (calon.length) pakaiBlok(c, calon[0].b, calon[0].ns);
      });
      // 3) tidak ada blok lengkap: pakai blok rencana yang tersisa, lalu cadangan (di bawah).
      WARNA_DADA.forEach((w, c) => {
        const b = rencana(g, c);
        if (!target[c] || pilihan[c].length || b === null) return;
        tersedia[w].filter((n) => blokDari(n) === b && !dipakai[w].has(n) && !nomorGel.has(n)).slice(0, target[c]).forEach((n) => ambil(w, n, pilihan[c]));
      });
      const cadangan = (c) => tersedia[WARNA_DADA[c]].filter((n) => !dipakai[WARNA_DADA[c]].has(n) && !nomorGel.has(n))
        .sort((x, y) => Number(nantiDipakai(c, x)) - Number(nantiDipakai(c, y)) || x - y);
      // Kekurangan diisi warna yang sama dulu, lalu warna lain yang masih punya cadangan.
      let kurang = 0;
      WARNA_DADA.forEach((w, c) => {
        while (pilihan[c].length < target[c]) {
          const n = cadangan(c)[0];
          if (n === undefined) { kurang += target[c] - pilihan[c].length; break; }
          ambil(w, n, pilihan[c]);
        }
      });
      while (kurang > 0) {
        // Kelompok yang berisi dan paling sedikit anggotanya menerima peserta tambahan.
        const c = WARNA_DADA.map((_, i) => i).filter((i) => cadangan(i).length && pilihan[i].length < NOMOR_PER_WARNA + MAKS_TAMBAHAN)
          .sort((x, y) => Number(target[y] > 0) - Number(target[x] > 0) || pilihan[x].length - pilihan[y].length)[0];
        if (c === undefined) {
          const pendek = WARNA_DADA.filter((_, i) => pilihan[i].length < target[i]);
          throw new RangeError(`Rompi tidak cukup untuk gelombang ${g + 1}: kurang ${kurang} (${pendek.join(', ')}). Tambahkan rompi cadangan di inventaris.`);
        }
        ambil(WARNA_DADA[c], cadangan(c)[0], pilihan[c]);
        kurang -= 1;
      }
      let k = 0;
      WARNA_DADA.forEach((w, c) => {
        pilihan[c].sort((x, y) => x - y).forEach((n) => {
          hasil.push({ id: slot[k], gelombang: String(g + 1), warna: w, noDada: String(n) });
          k += 1;
        });
      });
    }
    return hasil;
  }

  /** Id peserta yang nomor dadanya dipakai lebih dari sekali dalam gelombang yang sama
   *  (testor memanggil peserta dengan nomor, jadi nomor tidak boleh berulang dalam satu gelombang). */
  function nomorGandaGelombang(list) {
    const byKey = new Map();
    list.forEach((p) => {
      const g = String(p.gelombang || '').trim();
      const n = String(p.noDada || '').trim().replace(/^0+(?=\d)/, '');
      if (!g || !n) return;
      const k = g + '#' + n;
      byKey.set(k, [...(byKey.get(k) || []), p.id]);
    });
    return new Set([...byKey.values()].filter((ids) => ids.length > 1).flat());
  }

  // Urutan baku program studi PPI Madiun untuk daftar peserta dan pembagian nomor dada.
  const PRODI_URUT = ['TBJP', 'TEP', 'TMP', 'MTP'];

  const KATA_ABAIKAN = ['D3', 'D4', 'DIII', 'DIV', 'DIPLOMA', 'III', 'IV', 'PROGRAM', 'STUDI', 'PRODI', 'DAN'];

  /** Kode prodi (TBJP/TEP/TMP/MTP) dari "D3 TBJP" atau nama lengkap seperti
   *  "D3 Teknologi Bangunan dan Jalur Perkeretaapian" (huruf depan tiap kata); kosong bila tidak dikenal. */
  function kodeProdi(prodi) {
    const kata = String(prodi || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const langsung = PRODI_URUT.find((k) => kata.includes(k));
    if (langsung) return langsung;
    const singkatan = kata.filter((k) => !KATA_ABAIKAN.includes(k)).map((k) => k[0]).join('');
    return PRODI_URUT.find((k) => k === singkatan) || '';
  }

  /** Urutan prodi kegiatan dari teks "TEP,TBJP,..."; prodi baku yang tidak disebut menyusul di belakang. */
  function urutanProdi(teks) {
    const pilih = String(teks || '').toUpperCase().split(',').map((x) => x.trim()).filter(Boolean);
    return [...new Set([...pilih, ...PRODI_URUT])];
  }

  /** Pembanding prodi: menurut urutan (bawaan PRODI_URUT), prodi lain sesudahnya menurut abjad. */
  function bandingProdi(a, b, urut) {
    const daftar = Array.isArray(urut) && urut.length ? urut : PRODI_URUT;
    const rank = (p) => { const i = daftar.indexOf(kodeProdi(p)); return i < 0 ? daftar.length : i; };
    return rank(a) - rank(b) || String(a || '').localeCompare(String(b || ''), 'id');
  }

  const api = Object.freeze({
    LARI_PUTARAN_M, BATAS_LULUS_NKA, BATAS_MATERI, HURUF, PUSH, SIT, LARI_TARUNA, LARI_TARUNI, WARNA_DADA, PER_GELOMBANG, PRODI_URUT,
    jarakLari, nilaiLari, nilaiPushUp, nilaiSitUp, nilaiShuttle, batasShuttle, konversi, hitung, tabelNorma, round2,
    aturDada, aturDadaStok, duplikatDada, nomorGandaGelombang, kapasitasRompi, kodeProdi, bandingProdi, urutanProdi,
  });

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Garjas = api;
})(typeof window !== 'undefined' ? window : globalThis);
