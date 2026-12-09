# Tes Kesamaptaan PPI Madiun

Pencatatan digital Tes Kesamaptaan (Garjas A: lari 12 menit; Garjas B: push up, sit up, shuttle run) sesuai
Pedoman Pola Pengasuhan Taruna 2025 butir 6.5 dan Lampiran VII.

- **Tampilan**: halaman statis di GitHub Pages (`index.html`, `app.js`, `styles.css`, `scoring.js`).
- **Database**: Google Sheet "Database Kesamaptaan Taruna".
- **API**: Google Apps Script yang terikat ke sheet tersebut (`apps-script/Code.gs`).

| Peran | Cara masuk | Bisa |
|---|---|---|
| Admin | Formulir yang sama, cukup PIN admin (8 digit) | Membuat kegiatan, memilih peserta dari database taruna, membagi nomor dada, mencetak lembar, mengunduh rekap |
| Testor | Satu formulir: nama + NIP + PIN kegiatan; tanda tangan diminta bila belum ada | Hanya pos yang ditugaskan admin: Garjas A, Push Up, Sit Up, Shuttle Run, atau TTD Peserta |
| Layar TV | Link `?layar=KODE`, **tanpa login** | Melihat nilai live, 4 kuadran per prodi, gulir otomatis |

Data pribadi taruna **tidak** disimpan di repo ini; semuanya ada di Google Sheet dan hanya bisa diambil lewat API dengan PIN.

## Pemasangan (sekali)

### 1. Google Sheet + Apps Script
1. Buka spreadsheet **Database Kesamaptaan Taruna** → menu **Ekstensi → Apps Script**.
2. Hapus isi `Code.gs` bawaan, tempel isi [`apps-script/Code.gs`](apps-script/Code.gs), lalu **Simpan**.
3. Di **Setelan proyek** (ikon roda gigi), centang *Tampilkan file manifes "appsscript.json"*, lalu samakan isinya dengan [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. Pilih fungsi **`setup`** di toolbar → **Jalankan** → izinkan akses. Buka **Log eksekusi**: catat **PIN admin** yang muncul.
   Sheet `Kegiatan`, `Peserta`, `Taruna`, `Pegawai`, `Testor`, dan `Log` otomatis dibuat.
   `setup` aman dijalankan ulang setelah memperbarui `Code.gs`: data lama tidak berubah.
5. Buka sheet **Taruna**, tempel seluruh isi Excel database taruna (baris pertama judul kolom:
   `Angkatan, NIT, Nama, Jenis Kelamin, Tingkat, Program Studi, Jenis, Status, ...`). Hanya status **Aktif** yang dipakai.
   Buka sheet **Pegawai**, tempel daftar pegawai (baris pertama judul kolom minimal `Nama`; `NIP` dan `Jabatan`/`Unit` dipakai bila ada).
   Personel TNI/Polri cukup ditambahkan sebagai baris baru di sheet **Pegawai**: isi NRP di kolom `NIP` (judul kolom boleh `NIP/NRP` atau `NRP`).
6. **Terapkan → Deployment baru** → jenis **Aplikasi web**:
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
   Salin **URL aplikasi web** (berakhiran `/exec`).

### 1b. Baca foto formulir manual dengan AI (opsional)
Pilih salah satu penyedia; kunci hanya disimpan di **Setelan proyek → Properti skrip** Apps Script, tidak pernah dikirim ke browser atau repo ini.

**Cloudflare Workers AI (gratis, disarankan)**: kuota 10.000 neuron per hari (cukup untuk ratusan foto), direset pukul 07.00 WIB;
Cloudflare tidak menyimpan foto dan tidak memakainya untuk melatih AI.
PDF hasil scan dirender menjadi gambar di browser memakai pdf.js (Mozilla, Apache-2.0) yang disimpan di `assets/pdfjs/`, jadi tidak bergantung pada CDN.
1. Daftar akun gratis di [dash.cloudflare.com](https://dash.cloudflare.com/sign-up/workers-and-pages) (tidak perlu kartu kredit).
2. Buka **AI → Workers AI → Use REST API**: pilih **Create a Workers AI API Token**, salin tokennya; salin juga **Account ID**.
3. Isi Properti skrip `CF_ACCOUNT_ID` dan `CF_API_TOKEN`. Opsional `CF_MODEL` (bawaan `@cf/google/gemma-4-26b-a4b-it`;
   alternatif gratis `@cf/meta/llama-4-scout-17b-16e-instruct`).

**Gemini (berbayar)**: isi `GEMINI_API_KEY` dari [Google AI Studio](https://aistudio.google.com/apikey), opsional `GEMINI_MODEL`
(bawaan `gemini-flash-latest`). Pada tingkat gratis Gemini, Google dapat memakai isi permintaan untuk meningkatkan layanannya.

Gemini **tidak** ikut cadangan otomatis; pakai hanya bila disebut di `AI_PENYEDIA` atau `AI_CADANGAN`.
**AI cadangan (otomatis)**: bila AI utama gagal terhubung, kena limit/kuota, galat server, atau jawabannya tak terbaca,
server langsung mencoba AI berikutnya tanpa tindakan admin. AI yang gagal atau lambat (lebih dari 60 detik) didahului
cadangannya selama 10 menit, jadi lembar berikutnya tidak menunggu lagi. Kartu hasil menulis AI yang membaca, mis. "dibaca Gemini … (cadangan)".
Urutannya: `AI_PENYEDIA` (atau Cloudflare), model kedua di penyedia yang sama (`CF_MODEL_CADANGAN`, mis.
`@cf/meta/llama-4-scout-17b-16e-instruct`, gratis dari kuota yang sama; atau `GEMINI_MODEL_CADANGAN`), lalu penyedia lain yang kuncinya terisi.
`AI_CADANGAN` (mis. `groq,github,gemini`) membatasi dan mengurutkan penyedia cadangan; isi `tidak` untuk mematikannya.
`cekAI` menguji semua AI dalam urutan. Kuota harian Cloudflare berlaku per akun: bila habis, semua model Cloudflare dilewati
sampai kuota direset pukul 07.00 WIB, jadi lembar berikutnya tidak membuang waktu mencobanya.

**Groq (gratis, cadangan)**: daftar di [console.groq.com](https://console.groq.com) → **API Keys → Create API Key**, isi Properti skrip
`GROQ_API_KEY`. Model bawaan `meta-llama/llama-4-scout-17b-16e-instruct`; bila Groq memensiunkannya, isi `GROQ_MODEL` dengan model
yang bisa membaca gambar (lihat daftar *Vision* di dokumentasi Groq).

**Experiential Labs (gateway, cadangan)**: buat kunci di platform.experientiallabs.ai, isi Properti skrip `EXPLABS_API_KEY`.
Model bawaan `qwen3.8-27b` (gratis saat promosi). `EXPLABS_MODEL` boleh berisi beberapa model dipisah koma (mis. model Claude lalu
Qwen), dicoba berurutan; pakai id persis dari daftar model yang ditampilkan `cekAI`. Permintaan dikirim minimal (model + messages) sesuai ketentuan gateway.

**NVIDIA (gratis dengan kredit, cadangan)**: buat kunci di [build.nvidia.com](https://build.nvidia.com) (*Get API Key*, diawali `nvapi-`),
isi Properti skrip `NVIDIA_API_KEY`. Model bawaan `minimaxai/minimax-m3.1-flash` (mode berpikir dimatikan bila didukung); `NVIDIA_MODEL` boleh berisi beberapa
model yang bisa membaca gambar dipisah koma (id persis dari halaman model NVIDIA, mis. `google/gemma-3-27b-it`).

**GitHub Models (gratis, cadangan)**: di GitHub buka **Settings → Developer settings → Personal access tokens → Fine-grained tokens →
Generate new token**, beri izin **Models: Read-only** saja, lalu isi Properti skrip `GITHUB_MODELS_TOKEN`. Model bawaan
`openai/gpt-4.1-mini`; ganti lewat `GITHUB_MODEL` bila perlu. Batas harian tingkat gratisnya kecil, cukup untuk cadangan.
Setelah mengisi kunci, pilih fungsi **`cekAI`** → **Jalankan** → izinkan akses *terhubung ke layanan eksternal*; log harus menunjukkan `HTTP 200`.
Lalu terapkan versi baru deployment (lihat *Memperbarui*).

### 2. GitHub Pages
1. Isi `API_URL` di [`config.js`](config.js) dengan URL `/exec` tadi, lalu commit.
2. Repo **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main` / `(root)` → Save.
3. Situs tayang di `https://puspekadatappim.github.io/kesamaptaanppim/` dalam 1–2 menit.

## Memperbarui
- **Tampilan** (`index.html`, `app.js`, `styles.css`, `scoring.js`, `config.js`): jalankan `npm run bump` lalu push ke `main`; GitHub Pages memperbarui otomatis.
  Layar TV memuat ulang sendiri dalam ±1 menit setelah versi baru tayang; HP testor juga, selama tidak sedang mengetik atau menyimpan.
- **API** (`apps-script/Code.gs`): otomatis bila *Pemasangan otomatis Code.gs* di bawah sudah diatur (setiap push ke `main` yang
  mengubah `apps-script/` memasang `Code.gs` dan memperbarui deployment). Cara manual: tempel ulang di editor Apps Script, lalu
  **Terapkan → Kelola deployment → edit (ikon pensil) → Versi: Versi baru → Terapkan**. URL `/exec` tetap sama.

### Pemasangan otomatis Code.gs (GitHub Actions + clasp, sekali atur)
1. Buka [script.google.com/home/usersettings](https://script.google.com/home/usersettings) → **Google Apps Script API: Aktif**.
2. Di komputer dengan [Node.js](https://nodejs.org) (LTS), buka terminal/Command Prompt dan jalankan
   `npx @google/clasp@2.4.2 login` → login dengan akun Google pemilik Apps Script → izinkan. Berkas `.clasprc.json` dibuat
   di folder pengguna (Windows: `C:\Users\<nama>\.clasprc.json`, Mac/Linux: `~/.clasprc.json`).
3. Repo GitHub → **Settings → Secrets and variables → Actions**:
   - tab **Secrets** → *New repository secret* `CLASPRC_JSON` = seluruh isi `.clasprc.json`;
   - tab **Variables** → *New repository variable* `GAS_SCRIPT_ID` = **ID Skrip** (editor Apps Script → Setelan proyek → ID).
   ID deployment diambil dari URL `/exec` di `config.js`; isi variabel `GAS_DEPLOYMENT_ID` hanya bila berbeda.
4. Repo → **Actions → apps-script → Run workflow** untuk mencoba. Setelah itu berjalan sendiri setiap `apps-script/` berubah.

Catatan: `clasp push` menimpa SEMUA file di proyek Apps Script dengan isi folder `apps-script/` (file lain di editor terhapus).
`CLASPRC_JSON` memberi akses ke proyek Apps Script akun itu: simpan hanya sebagai secret, jangan dibagikan; cabut lewat
[myaccount.google.com/permissions](https://myaccount.google.com/permissions) (aplikasi "clasp") bila bocor. Kolom baru tetap perlu `setup` sekali.
- Setelah memperbarui `Code.gs` yang menambah kolom (misalnya `urutProdi` di sheet Kegiatan), jalankan `setup` sekali agar judul kolom baru tertulis.
- Ganti PIN admin: jalankan fungsi `gantiPinAdmin` di editor Apps Script, lihat log.

## Alur di hari tes
1. Admin (tab **Dashboard**: ringkasan, PIN testor, link layar TV, info kegiatan/koordinator) membuat kegiatan, memilih peserta (per tingkat/prodi), membagi nomor dada.
   **Inventaris rompi** (sheet `Rompi`: Warna, Nomor, Status Tersedia/Rusak/Hilang, Catatan) bisa diisi standar dari aplikasi,
   lalu rompi rusak/hilang ditandai dan nomor cadangan ditambahkan. *Bagi nomor dada* hanya memakai rompi Tersedia:
   setiap kelompok diusahakan memakai blok 10 nomor yang lengkap (misal Merah 7 rusak → kelompok itu memakai Merah 71–80),
   hanya bila tidak ada blok lengkap kekurangan diisi rompi cadangan (kelompok bisa 11–12 orang),
   dan nomor tidak berulang dalam satu gelombang.
   **Urutan prodi** (panel nomor dada) bisa diatur per kegiatan dengan tombol ↑/↓, misalnya TEP dulu lalu TBJP;
   perkiraan isi tiap gelombang langsung tampil, dan urutan berlaku setelah *Bagi nomor dada* ditekan. *Kembalikan urutan baku* = TBJP, TEP, TMP, MTP.
2. Di tab **Testor**, admin menugaskan pegawai ke tiap pos (satu orang boleh di beberapa pos), lalu **Bagi kelompok testor otomatis**
   membagi warna kelompok secara acak dan rata untuk Garjas A, Push Up, dan Sit Up.
   Testor langsung terbuka di kelompok dan gelombang yang belum selesai, tetapi tetap bisa pindah kelompok bila ada testor berhalangan.
   Panel **Susun kelompok** (tab Peserta) menambah anggota kelompok dengan nomor dada bebas, misalnya Merah 1–10 dan 71.
   Tombol **Cetak crosscheck nomor dada** (tab Peserta dan Dashboard) mencetak satu lembar tabel gelombang × warna berisi rentang nomor dada tiap kelompok, tanpa nama peserta.
3. Admin membagikan **PIN kegiatan** ke petugas. Testor memilih nama, memasukkan NIP, membubuhkan **tanda tangan**
   (sekali per kegiatan), lalu PIN kegiatan; ia hanya bisa mengisi posnya dan server menolak input di luar pos.
   Petugas pos **TTD Peserta** (setelah shuttle run) menunjukkan hasil kepada peserta lalu meminta tanda tangannya;
   TTD dan nama testor yang mengisi tiap pos otomatis tampil di kolom *TTD/NAMA SELEKSIOR* pada lembar peserta
   (admin bisa *Reset TTD* di tab Testor). Setiap input tercatat di sheet **Log** (waktu, testor, pos, peserta, perubahan).
   Mengganti PIN di akhir kegiatan menonaktifkan PIN lama. Kegiatan tanpa penugasan testor tetap bisa diisi dengan PIN saja.
4. Buka **link layar TV** di browser TV/laptop → tombol *Layar penuh*.
5. Testor mencatat di HP (Garjas A: putaran + kelebihan jarak; Garjas B: pilih pos).
6. Setelah semua pos selesai, admin menekan **Nyatakan kegiatan selesai** di tab Lembar Peserta: input testor dikunci server dan
   lembar baru dibuat (selama tes berlangsung lembar tidak dibuat agar aplikasi ringan; admin bisa *Buka kembali* untuk koreksi).
7. Bila ada pos yang memakai formulir kertas (misalnya jaringan putus), admin membuka **Dashboard → Input nilai dari formulir manual**:
   tekan **Kamera** (kamera terbuka di dalam halaman; bisa memotret beberapa lembar berturut-turut) atau **Unggah foto / PDF**
   (beberapa gambar sekaligus, atau PDF hasil scan: tiap halaman, maksimal 30, dibaca sebagai satu lembar). Tidak perlu memilih apa pun:
   AI membaca kop formulir (jenis A/B, *GELOMBANG* angka romawi, *WARNA NO. DADA*) lalu angkanya, berurutan per lembar.
   Bila kop tidak terbaca, kelompok ditebak dari nomor dada; bila masih ragu, kartu lembar itu meminta admin memilih kelompok lalu
   **Cocokkan** (tanpa memanggil AI lagi). Pilihan manual di *Kop tidak terbaca? Tetapkan manual* berlaku untuk lembar berikutnya.
   Hasil tampil berdampingan dengan nilai di sistem; baris yang meragukan atau di luar batas tidak dicentang otomatis. Admin memeriksa
   (ketuk gambar untuk memperbesar) dan mengoreksi, lalu **Simpan yang dicentang** per lembar atau **Simpan semua yang siap**.
   Simpanan tercatat di sheet Log sebagai *Admin (foto formulir)*, dan kolom seleksior memakai testor kelompok itu. Foto/PDF tidak disimpan.
   AI tidak punya memori antar-lembar; yang dipakai adalah template tetap formulir aplikasi ini (prompt ringkas) agar hemat token.
   Formulir A: AI diberi tahu bahwa satu huruf X di kotak PUTARAN = 1 putaran (600 m) dan kotak yang hanya dilewati garis tidak
   dihitung. AI wajib mengisi jumlah X dan kolom KELEBIHAN JARAK di setiap baris (kosong = ""). Aplikasi membaca kelebihan jarak (mis. "150 m" menjadi 150; pecahan putaran
   "1/2" atau "½" menjadi 300 m, "1/4" menjadi 150 m). Tulisan asli tampil di bawah kotaknya ("tertulis: …") untuk dicocokkan.
   Gangguan jaringan sesaat ke layanan AI dicoba ulang otomatis; jawaban AI yang terpotong diselamatkan sampai baris utuh terakhir.
   Lembar yang gagal bisa dibaca ulang sekaligus lewat **Baca ulang yang gagal**.
   Template formulir A mengenali kebiasaan testor: garis panjang setelah X terakhir (bukan putaran), tulisan angka yang mirip huruf
   ("Ч60" = 460, "S6S" = 565), dan baris dicoret/SAKIT. Halaman PDF tegak dipotong ke judul, kop, dan tabel agar tulisan tangan lebih besar bagi AI.
   Keyakinan dinilai AI sendiri dan bisa keliru. Karena itu: gambar yang buram/gelap (dicek di HP) atau dinilai AI kurang jelas
   diberi peringatan kuning dan tidak ada baris yang dicentang otomatis; angka di luar kisaran umum (push up/sit up 5–60,
   shuttle 13–32 dtk, putaran 1–5; 6 putaran hampir mustahil dan biasanya salah hitung) ditandai kuning dan tidak dicentang otomatis.
8. Admin mencetak lembar, atau **Export arsip semua peserta** (satu file HTML berisi seluruh lembar dan TTD, bisa dicetak ke PDF), dan per peserta dan mengunduh rekap CSV.

## Siapa mengetes siapa
Setiap nilai yang disimpan testor mencatat id testor per pos (kolom `olehA`, `olehB1`, `olehB2`, `olehB3` di sheet Peserta) dan satu baris di sheet **Log**.
Admin melihatnya di **Rekap** (baris kecil di bawah nama), di **CSV** (kolom Testor Lari/Push Up/Sit Up/Shuttle), dan di kolom *TTD/NAMA SELEKSIOR* pada lembar.

## Pengembangan
```bash
npm test              # tes penilaian + tes API (mock Apps Script)
```
Uji end-to-end (butuh Playwright dan server statis di port 8766): `node test/e2e.js <folder-screenshot>`.
