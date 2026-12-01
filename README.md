# Tes Kesamaptaan PPI Madiun

Pencatatan digital Tes Kesamaptaan (Garjas A: lari 12 menit; Garjas B: push up, sit up, shuttle run) sesuai
Pedoman Pola Pengasuhan Taruna 2025 butir 6.5 dan Lampiran VII.

- **Tampilan**: halaman statis di GitHub Pages (`index.html`, `app.js`, `styles.css`, `scoring.js`).
- **Database**: Google Sheet "Database Kesamaptaan Taruna".
- **API**: Google Apps Script yang terikat ke sheet tersebut (`apps-script/Code.gs`).

| Peran | Cara masuk | Bisa |
|---|---|---|
| Admin | PIN admin (8 digit) | Membuat kegiatan, memilih peserta dari database taruna, membagi nomor dada, mencetak lembar, mengunduh rekap |
| Testor | PIN testor per kegiatan (6 digit) | Mencatat Garjas A dan B, melihat rekap |
| Layar TV | Link `?layar=KODE`, **tanpa login** | Melihat nilai live, 4 kuadran per prodi, gulir otomatis |

Data pribadi taruna **tidak** disimpan di repo ini; semuanya ada di Google Sheet dan hanya bisa diambil lewat API dengan PIN.

## Pemasangan (sekali)

### 1. Google Sheet + Apps Script
1. Buka spreadsheet **Database Kesamaptaan Taruna** → menu **Ekstensi → Apps Script**.
2. Hapus isi `Code.gs` bawaan, tempel isi [`apps-script/Code.gs`](apps-script/Code.gs), lalu **Simpan**.
3. Di **Setelan proyek** (ikon roda gigi), centang *Tampilkan file manifes "appsscript.json"*, lalu samakan isinya dengan [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. Pilih fungsi **`setup`** di toolbar → **Jalankan** → izinkan akses. Buka **Log eksekusi**: catat **PIN admin** yang muncul.
   Sheet `Kegiatan`, `Peserta`, dan `Taruna` otomatis dibuat.
5. Buka sheet **Taruna**, tempel seluruh isi Excel database taruna (baris pertama judul kolom:
   `Angkatan, NIT, Nama, Jenis Kelamin, Tingkat, Program Studi, Jenis, Status, ...`). Hanya status **Aktif** yang dipakai.
6. **Terapkan → Deployment baru** → jenis **Aplikasi web**:
   - Jalankan sebagai: **Saya**
   - Yang memiliki akses: **Siapa saja**
   Salin **URL aplikasi web** (berakhiran `/exec`).

### 2. GitHub Pages
1. Isi `API_URL` di [`config.js`](config.js) dengan URL `/exec` tadi, lalu commit.
2. Repo **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main` / `(root)` → Save.
3. Situs tayang di `https://puspekadatappim.github.io/kesamaptaanppim/` dalam 1–2 menit.

## Memperbarui
- **Tampilan** (`index.html`, `app.js`, `styles.css`, `scoring.js`, `config.js`): jalankan `npm run bump` lalu push ke `main`; GitHub Pages memperbarui otomatis.
  Layar TV memuat ulang sendiri dalam ±1 menit setelah versi baru tayang; HP testor juga, selama tidak sedang mengetik atau menyimpan.
- **API** (`apps-script/Code.gs`): tempel ulang di editor Apps Script, lalu **Terapkan → Kelola deployment → edit (ikon pensil) → Versi: Versi baru → Terapkan**.
  URL `/exec` tetap sama.
- Ganti PIN admin: jalankan fungsi `gantiPinAdmin` di editor Apps Script, lihat log.

## Alur di hari tes
1. Admin membuat kegiatan, memilih peserta (per angkatan/prodi), membagi nomor dada.
2. Admin membagikan **PIN testor** ke petugas; mengganti PIN di akhir kegiatan menonaktifkan PIN lama.
3. Buka **link layar TV** di browser TV/laptop → tombol *Layar penuh*.
4. Testor mencatat di HP (Garjas A: putaran + kelebihan jarak; Garjas B: pilih pos).
5. Admin mencetak lembar per peserta dan mengunduh rekap CSV.

## Pengembangan
```bash
npm test              # tes penilaian + tes API (mock Apps Script)
```
Uji end-to-end (butuh Playwright dan server statis di port 8766): `node test/e2e.js <folder-screenshot>`.
