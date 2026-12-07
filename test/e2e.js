// Uji end-to-end: halaman statis + API Apps Script (mock) lewat intercept Playwright.
// Jalankan: node test/e2e.js  (butuh server statis di port 8766, lihat README)
const { chromium } = require('playwright');
const { makeGas } = require('./gas-mock.js');
const API = 'https://api.test/exec';
const BASE = 'http://127.0.0.1:8766/';

function seed(g) {
  const adminPin = g.ctx.setup();
  const prodi = ['D3 MTP', 'D3 TBJP', 'D3 TEP', 'D3 TMP'];
  const rows = [['Angkatan', 'NIT', 'Nama', 'Jenis Kelamin', 'Tingkat', 'Program Studi', 'Jenis', 'Status']];
  for (let i = 0; i < 120; i++) rows.push([i % 3 ? '12 (2025)' : '11 (2024)', 2510000 + i, ['Achmad Bintang Kurniawan', 'Kornelia Sukmaningtyas Dwi Putri', 'Muhammad Raffi Chasya El Fachrezi', 'Agghaffhi Al Shoddikh Kurniawan', 'Elsa Bunga'][i % 5] + ' ' + i, i % 5 ? 'Laki - laki' : 'Perempuan', i % 3 ? 2 : 3, prodi[i % 4], 'Mandiri', i % 17 ? 'Aktif' : 'Cuti']);
  g.ss.getSheetByName('Taruna').getRange(1, 1, rows.length, 8).setValues(rows);
  g.ss.getSheetByName('Pegawai').getRange(1, 1, 4, 3).setValues([
    ['NIP', 'Nama', 'Jabatan'],
    ['198700000000000001', 'Budi Santoso', 'Pengasuh'],
    ['198700000000000002', 'Sri Wahyuni', 'Pengasuh'],
    ['198700000000000003', 'Agus Salim', 'Dosen'],
    ['198700000000000004', 'Dewi Lestari', 'Kepala Pusat'],
  ]);
  return adminPin;
}

async function wire(ctx, g, errs, slowWriteMs = 0) {
  await ctx.route('**/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.KESAMAPTAAN_CONFIG={API_URL:'${API}',POLL_MS:1500};` }));
  await ctx.route(API + '**', async (r) => {
    const req = r.request();
    const body = req.method() === 'POST' ? JSON.parse(req.postData()) : null;
    // Simulasi Apps Script yang lambat menyimpan: data baru masuk sheet setelah jeda.
    if (body && body.action === 'peserta.update' && ctx.offline) { r.abort('internetdisconnected'); return; }
    if (body && body.action === 'peserta.update' && slowWriteMs) await new Promise((ok) => setTimeout(ok, slowWriteMs));
    const out = body ? g.post(body) : g.get(Object.fromEntries(new URL(req.url()).searchParams));
    r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(out) });
  });
  ctx.on('page', (p) => { p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); });
}

(async () => {
  const g = makeGas();
  const adminPin = seed(g);
  const errs = [];
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const admin = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['camera'] });
  await wire(admin, g, errs);
  const pg = await admin.newPage();
  await pg.goto(BASE);
  await pg.waitForSelector('#login-form');
  await pg.fill('#login-pin', adminPin);
  await pg.click('#login-go');
  await pg.waitForSelector('#nav:not([hidden])');
  console.log('admin login ok, tab awal:', await pg.evaluate(() => document.body.dataset.tab), '|', (await pg.textContent('#dash-stat')).trim().slice(0, 25));
  await pg.click('[data-open-new]');
  await pg.fill('#k-nama', 'Uji Coba E2E'); await pg.fill('#k-tanggal', '2026-12-08');
  await pg.click('#k-new button[type=submit]');
  await pg.evaluate(() => { location.hash = 'peserta'; });
  await pg.waitForSelector('#t-all');
  console.log('master:', await pg.textContent('#m-info'));
  console.log('opsi tingkat:', await pg.$$eval('#t-tingkat option', (o) => o.map((x) => x.textContent).join(' | ')));
  await pg.selectOption('#t-tingkat', 'Tingkat 2');
  console.log('baris tingkat 2:', await pg.locator('#t-list tbody tr').count());
  await pg.check('#t-all'); await pg.click('#t-add');
  await pg.waitForFunction(() => /ditambahkan/.test(document.querySelector('#t-msg').textContent));
  console.log('add:', await pg.textContent('#t-msg'));
  // Inventaris rompi: isi standar 1-60, Merah 7 rusak, Merah 71 cadangan.
  await pg.waitForSelector('#rompi-isi');
  console.log('inventaris awal:', (await pg.textContent('#rompi-ringkas')).trim().slice(0, 40));
  await pg.fill('#rompi-max', '60'); await pg.click('#rompi-isi');
  await pg.waitForFunction(() => /dilengkapi/.test(document.querySelector('#rompi-msg').textContent));
  await pg.click('#rompi-detail summary');
  await pg.selectOption('#rompi-warna', 'Merah');
  await pg.click('#rompi-grid button[data-no="7"]');
  await pg.waitForFunction(() => /Rusak/.test(document.querySelector('#rompi-msg').textContent));
  await pg.fill('#rompi-no', '71'); await pg.click('#rompi-tambah button');
  await pg.waitForFunction(() => /cadangan/.test(document.querySelector('#rompi-msg').textContent));
  console.log('inventaris:', await pg.textContent('#rompi-info'), '|', await pg.$$eval('#rompi-ringkas tbody tr', (tr) => tr.map((r) => [...r.cells].map((c) => c.textContent.trim()).join(' ')).join(' / ')));
  await pg.screenshot({ path: process.argv[2] + '/e2e-rompi.png', fullPage: true });
  // Urutan prodi per kegiatan: TEP dinaikkan ke urutan pertama, lalu dikembalikan ke baku.
  await pg.click('#d-prodi button[data-geser="TEP"][data-arah="-1"]');
  await pg.waitForFunction(() => /tersimpan/.test(document.querySelector('#d-prodi-msg').textContent));
  console.log('urutan prodi diubah:', (await pg.$$eval('#d-prodi .prodi-item', (x) => x.map((e) => e.textContent.replace(/[↑↓]/g, '').trim()))).join(' > '), '|', (await pg.textContent('#d-prodi ul.perkiraan li')).trim(), '| tersimpan:', g.ss.getSheetByName('Kegiatan').rows[1][12]);
  if (!/Gelombang 1: TEP/.test(await pg.textContent('#d-prodi ul.perkiraan'))) throw new Error('perkiraan gelombang tidak mengikuti urutan prodi');
  await pg.click('#d-prodi-baku');
  await pg.waitForFunction(() => /tersimpan/.test(document.querySelector('#d-prodi-msg').textContent) && document.querySelector('#d-prodi-baku').disabled);
  console.log('urutan prodi baku lagi:', (await pg.$$eval('#d-prodi .prodi-item', (x) => x.map((e) => e.textContent.replace(/[↑↓]/g, '').trim()))).join(' > '));
  await pg.click('#d-go'); await pg.click('#d-go');
  await pg.waitForFunction(() => /Selesai/.test(document.querySelector('#d-msg').textContent));
  console.log('dada:', await pg.textContent('#d-msg'), '| dup rows:', await pg.locator('#p-list tr.dup').count());
  console.log('urutan daftar peserta:', [...new Set(await pg.$$eval('#p-list tbody tr td:nth-child(7)', (td) => td.map((x) => x.textContent)))].join(' > '));
  // Kelompok Merah gelombang 1: 10 orang, lalu tambah orang ke-11 bernomor 71.
  await pg.fill('#klp-gel', '1'); await pg.selectOption('#klp-warna', 'Merah');
  console.log('kelompok awal:', await pg.textContent('#klp-list p'), '| nomor:', await pg.$$eval('#klp-list tbody tr .bib', (b) => b.map((x) => x.textContent).join(',')));
  const calon = await pg.$$eval('#klp-opsi option', (o) => o.filter((x) => /Gel\. 2/.test(x.textContent)).map((x) => x.value));
  await pg.fill('#klp-nama', calon[0]); await pg.fill('#klp-no', '55'); await pg.click('#klp-go');
  console.log('nomor 55 (bentrok):', await pg.textContent('#klp-msg'));
  await pg.fill('#klp-no', '71'); await pg.click('#klp-go');
  await pg.waitForFunction(() => /masuk kelompok/.test(document.querySelector('#klp-msg').textContent));
  console.log('tambah nomor 71:', await pg.textContent('#klp-msg'));
  console.log('kelompok sekarang:', await pg.textContent('#klp-list p'), '| nomor:', await pg.$$eval('#klp-list tbody tr .bib', (b) => b.map((x) => x.textContent).join(',')), '| baris merah:', await pg.locator('#p-list tr.dup').count());
  const pinTestor = (await pg.textContent('#k-pin')).trim();
  const layarLink = (await pg.textContent('#k-layar')).trim();
  console.log('pin testor:', /^\d{6}$/.test(pinTestor), '| layar link:', layarLink.replace(/layar=.*/, 'layar=…'));

  // Admin menugaskan testor: Budi di Garjas A kelompok Merah, Sri di Push Up.
  await pg.evaluate(() => { location.hash = 'testor'; });
  await pg.waitForSelector('#pg-list button[data-pg]');
  console.log('pegawai:', await pg.textContent('#pg-info'));
  await pg.selectOption('#pg-pos', 'A');
  await pg.selectOption('#pg-warna', 'Merah');
  await pg.click('#pg-list tr:has-text("Budi Santoso") button[data-pg]');
  await pg.waitForSelector('.ts-row:has-text("Budi Santoso")');
  await pg.selectOption('.ts-row:has-text("Budi Santoso") select[data-warna]', 'Merah');
  await pg.selectOption('#pg-warna', '');
  await pg.selectOption('#pg-pos', 'B1');
  await pg.click('#pg-list tr:has-text("Sri Wahyuni") button[data-pg]');
  await pg.waitForSelector('.ts-row:has-text("Sri Wahyuni")');
  await pg.selectOption('#pg-pos', 'TTD');
  await pg.click('#pg-list tr:has-text("Agus Salim") button[data-pg]');
  await pg.waitForSelector('.ts-row:has-text("Agus Salim")');
  // Budi juga bertugas di Push Up (2 pos). Sri juga di Lari untuk uji acak kelompok.
  await pg.selectOption('#pg-warna', '');
  await pg.selectOption('#pg-pos', 'B1');
  await pg.click('#pg-list tr:has-text("Budi Santoso") button[data-pg]');
  await pg.selectOption('#pg-pos', 'A');
  await pg.click('#pg-list tr:has-text("Sri Wahyuni") button[data-pg]');
  await pg.waitForFunction(() => document.querySelectorAll('.ts-row').length >= 5);
  await pg.click('#ts-acak'); await pg.click('#ts-acak');
  await pg.waitForFunction(() => /mendapat kelompok/.test(document.querySelector('#ts-msg').textContent));
  console.log('acak kelompok:', await pg.textContent('#ts-msg'));
  console.log('hasil acak Lari:', await pg.$$eval('.ts-pos:first-child .ts-row', (rs) => rs.map((r) => r.querySelector('.name').textContent + ' = ' + r.querySelector('select').value).join(' | ')));
  await pg.selectOption('.ts-pos:first-child .ts-row:has-text("Budi Santoso") select[data-warna]', 'Merah');
  await pg.waitForTimeout(400);
  await pg.evaluate(() => { location.hash = 'dashboard'; });
  const [cetak] = await Promise.all([pg.waitForEvent('popup'), pg.click('#dash-cetak')]);
  await cetak.waitForLoadState();
  const isiCetak = await cetak.content();
  const sel = await cetak.$$eval('.t tbody tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent).join(' | ')));
  console.log('cetak crosscheck:', (isiCetak.match(/<table/g) || []).length, 'tabel |', sel.length, 'gelombang |', sel.join(' || '));
  if (/class="nm"|NIT/.test(isiCetak)) throw new Error('crosscheck tidak boleh memuat nama/NIT peserta');
  await cetak.screenshot({ path: process.argv[2] + '/e2e-crosscheck.png', fullPage: true });
  await cetak.close();
  {
    // Formulir B gelombang 2 Kuning dibaca "AI" (Cloudflare dimock) dalam mode otomatis: kop dibaca sendiri, tanpa memilih.
    // Antrean: 1 gambar galeri + 1 halaman PDF scan (kop tak terbaca -> admin memilih) + 1 jepretan kamera di halaman.
    g.props.set('CF_ACCOUNT_ID', 'c'.repeat(32));
    g.props.set('CF_API_TOKEN', 'token-uji');
    const jawabCf = (isi) => ({ code: 200, body: { success: true, errors: [], result: { choices: [{ message: { role: 'assistant', content: JSON.stringify(isi) } }] } } });
    const promptFoto = [];
    g.net.handler = (url, opts) => {
      const teks = JSON.parse(opts.payload).messages[0].content[0].text;
      promptFoto.push(teks);
      if (promptFoto.length > 1) return jawabCf({ kepala: { jenis: '', gelombang: '', warna: '' }, baris: [{ noDada: '99', pushUp: 1, yakin: 'tinggi' }] });
      const pes = g.ss.getSheetByName('Peserta').rows;
      const k = pes[0];
      const nomor = pes.slice(1).filter((r) => String(r[k.indexOf('gelombang')]) === '2' && r[k.indexOf('warna')] === 'Kuning').map((r) => String(r[k.indexOf('noDada')])).sort((x, y) => x - y);
      const baris = nomor.map((no, i) => (i === 1 ? { noDada: no, pushUp: 30, sitUp: 40, shuttle: 19.5, yakin: 'rendah' }
        : i === 2 ? { noDada: no, pushUp: 500, sitUp: 41, shuttle: 18, yakin: 'tinggi' }
          : { noDada: no, pushUp: 40 + i, sitUp: 45, shuttle: 17.2, yakin: 'tinggi', keterangan: i === 0 ? 'ok' : '' }));
      return jawabCf({ kepala: { jenis: 'B', gelombang: 'II', warna: 'KUNING' }, kualitas: 'jelas', baris: [...baris, { noDada: '99', pushUp: 1, yakin: 'tinggi' }] });
    };
    const isiPdf = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Contents 4 0 R >>'];
    const garis = '20 20 260 380 re S 40 300 m 260 300 l S';
    let pdf = '%PDF-1.4\n';
    const off = [];
    [...isiPdf, `<< /Length ${garis.length} >>\nstream\n${garis}\nendstream`].forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 5\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    // Lembar tajam digambar di kanvas (tabel + angka); gambar 1x1 dipakai sebagai contoh foto buram.
    const lembarTajam = await pg.evaluate(() => {
      const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 1600;
      const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 1200, 1600); c.strokeStyle = '#000'; c.fillStyle = '#000'; c.lineWidth = 2; c.font = '28px sans-serif';
      for (let y = 300; y <= 1500; y += 60) { c.beginPath(); c.moveTo(60, y); c.lineTo(1140, y); c.stroke(); c.fillText(String((y - 300) / 60 + 1), 80, y - 18); c.fillText('42   38   17,5', 600, y - 18); }
      for (const x of [60, 200, 560, 720, 880, 1140]) { c.beginPath(); c.moveTo(x, 300); c.lineTo(x, 1500); c.stroke(); }
      c.font = 'bold 40px sans-serif'; c.fillText('FORMULIR UJIAN KESAMAPTAAN "B"', 250, 150); c.fillText('GELOMBANG: II      WARNA NO. DADA: KUNING', 120, 240);
      return cv.toDataURL('image/png').split(',')[1];
    });
    await pg.setInputFiles('#foto-file-galeri', [
      { name: 'lembar.png', mimeType: 'image/png', buffer: Buffer.from(lembarTajam, 'base64') },
      { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) },
      { name: 'buram.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') },
    ]);
    await pg.waitForFunction(() => document.querySelectorAll('#foto-hasil .foto-kartu.st-pilih').length === 2);
    const buram = pg.locator('#foto-hasil .foto-kartu', { hasText: 'buram.png' });
    console.log('peringatan foto buram:', (await buram.locator('.fk-awas').textContent()).trim().slice(0, 60), '| lembar tajam diberi peringatan?', await pg.locator('#foto-hasil .foto-kartu.st-ok .fk-awas').count());
    if (await pg.locator('#foto-hasil .foto-kartu.st-ok .fk-awas').count()) throw new Error('lembar tajam tidak boleh diberi peringatan buram');
    await buram.locator('.fk-x').click();
    const kartu = pg.locator('#foto-hasil .foto-kartu.st-ok');
    await kartu.locator('tr[data-id]').first().waitFor();
    const nBaris = await kartu.locator('tr[data-id]').count();
    const nCentang = await kartu.locator('[data-pilih]:checked').count();
    console.log('foto otomatis: dikirim', g.net.calls.length, 'kali |', (await kartu.locator('.fk-st').textContent()).trim(), '|', (await kartu.locator('.fk-ai').textContent()).trim(), '|', nBaris, 'baris |', nCentang, 'dicentang |', (await kartu.locator('.foto-peringatan').textContent()).replace(/\s+/g, ' ').trim());
    if (nCentang !== nBaris - 2) throw new Error('baris ragu/salah tidak boleh dicentang otomatis');
    if (/seharusnya|Nama Uji|Achmad/.test(promptFoto[0])) throw new Error('prompt otomatis tidak boleh memuat daftar nomor/nama');
    const pilih = pg.locator('#foto-hasil .foto-kartu.st-pilih', { hasText: 'scan.pdf' });
    console.log('halaman PDF:', (await pilih.locator('.fk-judul b').textContent()).trim(), '|', (await pilih.locator('.fk-pesan').textContent()).trim());
    await pilih.locator('select[data-k="jenis"]').selectOption('B');
    await pilih.locator('select[data-k="gelombang"]').selectOption('2');
    await pilih.locator('select[data-k="warna"]').selectOption('Kuning');
    const nPanggil = g.net.calls.length;
    await pilih.locator('[data-aksi="cocok"]').click();
    await pg.waitForFunction(() => document.querySelectorAll('#foto-hasil .foto-kartu.st-ok').length === 2);
    if (g.net.calls.length !== nPanggil) throw new Error('cocokkan ulang tidak boleh memanggil AI');
    await pg.locator('#foto-hasil .foto-kartu.st-ok').nth(1).locator('.fk-x').click();
    // Kamera di dalam halaman (perangkat palsu Chromium): memotret tidak meninggalkan/memuat ulang halaman.
    await pg.evaluate(() => { window.__belumReload = true; });
    await pg.click('#foto-kamera');
    await pg.waitForFunction(() => document.querySelector('#kamera').open && document.querySelector('#kamera-video').videoWidth > 0);
    await pg.click('#kamera-potret');
    await pg.click('#kamera-tutup');
    await pg.waitForFunction(() => document.querySelectorAll('#foto-hasil .foto-kartu.st-pilih').length === 1);
    console.log('kamera di halaman:', await pg.evaluate(() => `${window.__belumReload ? 'tanpa reload' : 'RELOAD'} | dialog ${document.querySelector('#kamera').open ? 'terbuka' : 'tertutup'} | stream ${document.querySelector('#kamera-video').srcObject ? 'hidup' : 'berhenti'}`));
    await pg.locator('#foto-hasil .foto-kartu.st-pilih .fk-x').click();
    await pg.fill('#foto-hasil .foto-kartu.st-ok tr[data-id] >> nth=0 >> [data-f="pushUp"]', '33');
    await pg.screenshot({ path: process.argv[2] + '/e2e-foto.png', fullPage: false, clip: await pg.locator('#foto-panel').boundingBox() });
    await pg.click('#foto-hasil .foto-kartu.st-ok [data-aksi="simpan"]');
    await pg.waitForSelector('#foto-hasil .foto-kartu.st-tersimpan');
    const pes = g.ss.getSheetByName('Peserta').rows;
    const kol = pes[0];
    const kuning2 = pes.slice(1).filter((r) => r[kol.indexOf('gelombang')] === '2' && r[kol.indexOf('warna')] === 'Kuning').sort((a, b) => a[kol.indexOf('noDada')] - b[kol.indexOf('noDada')]);
    const nilai = kuning2.map((r) => `${r[kol.indexOf('noDada')]}:${r[kol.indexOf('pushUp')] ?? ''}/${r[kol.indexOf('sitUp')] ?? ''}/${r[kol.indexOf('shuttle')] ?? ''}`).join(' ');
    console.log('foto tersimpan:', await pg.textContent('#foto-msg'), '|', nilai, '| log:', g.ss.getSheetByName('Log').rows.filter((r) => r && r[3] === 'Admin (foto formulir)').length);
    if (kuning2[0][kol.indexOf('pushUp')] !== 33) throw new Error('koreksi admin tidak tersimpan');
    if (kuning2[1][kol.indexOf('pushUp')] !== '' && kuning2[1][kol.indexOf('pushUp')] != null) throw new Error('baris ragu ikut tersimpan');
  }
  {
    const [tw] = await Promise.all([pg.waitForEvent('popup'), pg.click('#tensi-cetak')]);
    await tw.waitForLoadState();
    const htmlT = (await tw.content()).replace(/<script>[^<]*print[^<]*<\/script>/, '');
    const jumlahT = await tw.locator('.hal').count();
    await tw.close();
    const tv2 = await b.newPage({ viewport: { width: 794, height: 1123 } });
    await tv2.setContent(htmlT, { waitUntil: 'load' });
    await tv2.evaluate(() => document.fonts.ready);
    console.log('formulir tensi:', jumlahT, 'halaman |', (await tv2.locator('.hal').first().innerText()).replace(/\s+/g, ' ').slice(0, 150));
    await tv2.pdf({ path: process.argv[2] + '/e2e-tensi.pdf', preferCSSPageSize: true, printBackground: true });
    await tv2.close();
  }
  for (const jenis of ['A', 'B']) {
    const [fm] = await Promise.all([pg.waitForEvent('popup'), pg.click(`#v-dashboard button[data-formulir="${jenis}"]`)]);
    await fm.waitForLoadState();
    await fm.evaluate(() => { window.print = () => {}; });
    const info = await fm.evaluate(() => [...document.querySelectorAll('.hal')].map((h) => [...h.querySelectorAll('.kp')].map((k) => k.innerText).join(' ') + ' (' + [...h.querySelectorAll('.f tbody tr')].filter((r) => r.cells[1].textContent.trim()).length + ' nama)'));
    console.log(`formulir ${jenis}:`, info.length, 'halaman |', info.slice(0, 2).join(' · '), '| testor:', (await fm.locator('.hal').first().locator('.nmTtd, .t3 td').allTextContents()).join(' | '));
    const htmlForm = (await fm.content()).replace(/<script>[^<]*print[^<]*<\/script>/, '');
    await fm.close();
    const fv = await b.newPage({ viewport: { width: 794, height: 1123 } });
    await fv.setContent(htmlForm, { waitUntil: 'load' });
    await fv.emulateMedia({ media: 'print' });
    console.log(`formulir ${jenis} gambar kop/footer termuat:`, await fv.evaluate(() => [...document.images].filter((i) => i.naturalWidth > 0).length + '/' + document.images.length));
    await fv.locator('.hal').first().screenshot({ path: process.argv[2] + `/e2e-formulir-${jenis}.png` });
    await fv.evaluate(() => document.fonts.ready);
    await fv.pdf({ path: process.argv[2] + `/e2e-formulir-${jenis}.pdf`, preferCSSPageSize: true, printBackground: true });
    await fv.close();
  }
  await pg.waitForTimeout(300);
  console.log('penugasan:', await pg.$$eval('.ts-pos', (ps) => ps.map((p) => p.querySelector('h4').firstChild.textContent.trim() + ': ' + [...p.querySelectorAll('.ts-row')].map((r) => r.querySelector('.name').textContent + (r.querySelector('select').value ? ' (' + r.querySelector('select').value + ')' : '')).join(', ')).join(' | ')));
  await pg.screenshot({ path: process.argv[2] + '/e2e-admin-testor.png', fullPage: true });

  const muat = (page, sel) => page.$$eval(sel, (cs) => ({ n: cs.length, bawah: Math.round(cs[cs.length - 1].getBoundingClientRect().bottom) }));
  const tabTampak = (page) => page.$$eval('#tabs a', (as) => as.filter((a) => a.offsetParent).map((a) => a.dataset.tab).join(','));
  const NIP = { 'Budi Santoso': '198700000000000001', 'Sri Wahyuni': '198700000000000002', 'Agus Salim': '198700000000000003' };
  async function masukTestor(nama, slowMs) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await wire(ctx, g, errs, slowMs);
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForSelector('#login-form');
    await page.waitForSelector(`#lg-grid button[data-nama="${nama}"]`);
    await page.click(`#lg-grid button[data-nama="${nama}"]`);
    await page.fill('#lg-nip', '0000'); await page.fill('#login-pin', pinTestor);
    await page.click('#login-go');
    await page.waitForFunction(() => /tidak cocok/.test(document.querySelector('#login-msg').textContent));
    await page.fill('#lg-nip', NIP[nama]); await page.fill('#login-pin', pinTestor);
    await page.click('#login-go');
    await page.waitForSelector('#v-ttd:not([hidden])');
    const box = await page.locator('#ttd-canvas').boundingBox();
    await page.mouse.move(box.x + 40, box.y + 140);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 40 + i * 22, box.y + 140 - Math.sin(i / 2) * 60);
    await page.mouse.up();
    await page.click('#ttd-save');
    await page.waitForSelector('#nav:not([hidden])');
    return page;
  }

  const tp = await masukTestor('Budi Santoso', 0);
  console.log('Budi: tab', await tabTampak(tp), '| header', await tp.textContent('#who'), '| warna awal', await tp.inputValue('#f-warna'));
  await tp.waitForSelector('#cards-a .card');
  await tp.waitForFunction(() => document.querySelector('#f-gel').value !== '');
  console.log('Budi otomatis di gelombang', await tp.inputValue('#f-gel'), 'kelompok', await tp.inputValue('#f-warna'), '| baris:', await tp.locator('#cards-a .card').count(), '| nomor terakhir:', await tp.locator('#cards-a .card .bib').last().textContent());
  console.log('HP garjas A gel 1 merah:', JSON.stringify(await muat(tp, '#cards-a .card')), 'tinggi layar 844');
  const duaKata = async (page, sel) => page.$$eval(sel, (els) => {
    const ctx = document.createElement('canvas').getContext('2d');
    return els.filter((el) => {
      const cs = getComputedStyle(el);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const lebar = el.getBoundingClientRect().width;
      return el.textContent.trim().split(/\s+/).slice(0, 2).some((w) => ctx.measureText(w).width > lebar);
    }).map((el) => el.textContent);
  });
  console.log('nama yang 2 kata pertamanya terpotong (A):', JSON.stringify(await duaKata(tp, '#cards-a .nm b')));
  await tp.screenshot({ path: process.argv[2] + '/e2e-hp-a.png' });
  const c0 = tp.locator('#cards-a .card').first();
  for (let i = 0; i < 5; i++) await c0.locator('[data-step="1"]').click();
  await c0.locator('[data-f=lariLebih]').fill('32');
  await tp.waitForFunction(() => document.querySelector('#sync').textContent === 'Tersimpan', null, { timeout: 8000 });
  await tp.evaluate(() => { location.hash = 'garjas-b'; });
  await tp.waitForTimeout(200);
  console.log('Budi (2 pos) membuka Garjas B, tab aktif:', await tp.evaluate(() => document.body.dataset.tab), '| tombol pilihan pos tampak?', await tp.isVisible('#seg-b'));

  const sp = await masukTestor('Sri Wahyuni', 2500);
  await sp.waitForSelector('#cards-b .card');
  console.log('Sri: tab', await tabTampak(sp), '| tombol pos B tampak?', await sp.isVisible('#seg-b'), '| kolom input', await sp.$$eval('#cards-b .card:first-of-type input', (i) => i.map((x) => x.dataset.f).join(',')));
  await sp.selectOption('#f-gel', '1'); await sp.selectOption('#f-warna', 'Merah');
  console.log('HP push up gel 1 merah:', JSON.stringify(await muat(sp, '#cards-b .card')));
  await sp.screenshot({ path: process.argv[2] + '/e2e-hp-b.png' });
  const s1 = sp.locator('#cards-b .card').nth(1);
  await s1.locator('[data-f=pushUp]').fill('27');
  await sp.locator('#cards-b .card').nth(2).locator('[data-f=pushUp]').click();
  await sp.waitForTimeout(1800);
  console.log('selama simpan lambat: nilai tetap', await s1.locator('[data-f=pushUp]').inputValue(), '| status', await s1.locator('[data-sv]').textContent());
  await sp.waitForFunction(() => document.querySelectorAll('#cards-b .card')[1].querySelector('[data-sv]').textContent === '✓', null, { timeout: 10000 });
  await sp.waitForTimeout(2000);
  console.log('setelah tersimpan: nilai', await s1.locator('[data-f=pushUp]').inputValue(), '| status', await s1.locator('[data-sv]').textContent());
  // Sinyal hilang saat menyimpan, lalu halaman tertutup/dimuat ulang: nilai harus tetap terkirim setelah sinyal kembali.
  const s3 = sp.locator('#cards-b .card').nth(3);
  const idS3 = await s3.getAttribute('data-id');
  sp.context().offline = true;
  await s3.locator('[data-f=pushUp]').fill('33');
  await sp.locator('#cards-b .card').nth(4).locator('[data-f=pushUp]').click();
  await sp.waitForTimeout(1500);
  const antre = await sp.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('kesamaptaan-antrian-')).map((k) => localStorage.getItem(k)).join(''));
  await sp.reload();
  sp.context().offline = false;
  const kidS = await sp.evaluate(() => localStorage.getItem('kesamaptaan-kid'));
  const nilaiServer = () => g.post({ action: 'peserta.list', pin: adminPin, kegiatanId: kidS }).data.peserta.find((p) => p.id === idS3).pushUp;
  for (let i = 0; i < 40 && nilaiServer() !== 33; i++) await sp.waitForTimeout(500);
  const diServer = nilaiServer();
  console.log('offline lalu muat ulang: antrean di HP', /"pushUp":33/.test(antre) ? 'ada' : 'TIDAK ADA', '| nilai di server setelah sinyal kembali:', diServer);
  await sp.waitForSelector('#cards-b .card');
  await sp.selectOption('#f-gel', '1'); await sp.selectOption('#f-warna', 'Merah');
  await sp.locator('#cards-b .card').first().locator('[data-f=pushUp]').fill('38');
  await sp.waitForFunction(() => document.querySelector('#sync').textContent === 'Tersimpan', null, { timeout: 10000 });
  const tolak = await sp.evaluate(async (pinT) => {
    const kid = localStorage.getItem('kesamaptaan-kid');
    const sesi = JSON.parse(localStorage.getItem('kesamaptaan-session'));
    const r = await fetch('https://api.test/exec', { method: 'POST', body: JSON.stringify({ action: 'peserta.list', pin: pinT, kegiatanId: kid }) }).then((x) => x.json());
    const id = r.data.peserta[0].id;
    return (await fetch('https://api.test/exec', { method: 'POST', body: JSON.stringify({ action: 'peserta.update', pin: pinT, kegiatanId: kid, id, testorId: sesi.testorId, patch: { sitUp: 40 } }) }).then((x) => x.json())).code;
  }, pinTestor);
  console.log('Sri mencoba isi sit up lewat API:', tolak);
  const log = g.ss.getSheetByName('Log');
  console.log('log terakhir:', log.getRange(2, 1, log.getLastRow() - 1, 8).getValues().slice(-2).map((r) => `${r[3]} ${r[4]} ${r[7]}`).join(' | '));
  console.log('testor mobile scrollWidth:', await sp.evaluate(() => document.documentElement.scrollWidth));

  // Admin melengkapi sit up dan shuttle peserta pertama lewat mode Semua.
  await pg.evaluate(() => { location.hash = 'garjas-b'; });
  await pg.click('#seg-b [data-m=all]');
  await pg.selectOption('#f-gel', '1'); await pg.selectOption('#f-warna', 'Merah');
  const a0 = pg.locator('#cards-b .card').first();
  await a0.locator('[data-f=sitUp]').fill('36'); await a0.locator('[data-f=shuttle]').fill('18,4');
  await pg.waitForFunction(() => document.querySelector('#sync').textContent === 'Tersimpan', null, { timeout: 8000 });
  const ttdSheet = g.ss.getSheetByName('Testor');
  console.log('TTD tersimpan di sheet Testor:', ttdSheet.getRange(2, 8, ttdSheet.getLastRow() - 1, 1).getValues().map((r) => String(r[0]).slice(0, 22) + '… ' + String(r[0]).length + ' karakter').join(' | '));
  await pg.evaluate(() => { location.hash = 'lembar'; });
  await pg.waitForSelector('#lb-gerbang button[data-selesai]');
  console.log('lembar sebelum selesai:', await pg.locator('.sheet').count(), 'lembar |', (await pg.textContent('#lb-gerbang h3')), '|', await pg.textContent('#lb-gerbang p.note:last-of-type'), '| tombol cetak tampak?', await pg.isVisible('#lb-arsip'));

  // Pos TTD Peserta: Agus meminta TTD peserta pertama setelah shuttle run.
  const ap = await masukTestor('Agus Salim', 0);
  console.log('Agus: tab', await tabTampak(ap), '| header', await ap.textContent('#who'));
  await ap.selectOption('#f-gel', '1'); await ap.selectOption('#f-warna', 'Merah');
  await ap.waitForSelector('#cards-ttd .card');
  await ap.click('#cards-ttd .card:first-of-type button[data-ttdp]');
  await ap.waitForSelector('#tp-modal:not([hidden])');
  console.log('ringkasan hasil di HP peserta:', (await ap.textContent('#tp-hasil')).replace(/\s+/g, ' ').trim());
  const pb = await ap.locator('#tp-canvas').boundingBox();
  await ap.mouse.move(pb.x + 30, pb.y + 120); await ap.mouse.down();
  for (let i = 1; i <= 10; i++) await ap.mouse.move(pb.x + 30 + i * 25, pb.y + 120 - Math.cos(i) * 40);
  await ap.mouse.up();
  await ap.screenshot({ path: process.argv[2] + '/e2e-hp-ttd-peserta.png' });
  await ap.click('#tp-save');
  await ap.waitForSelector('#tp-modal', { state: 'hidden' });
  console.log('setelah TTD peserta:', await ap.textContent('#cards-ttd > p.note'));
  console.log('sheet TtdPeserta:', g.ss.getSheetByName('TtdPeserta').getLastRow() - 1, 'baris');

  // Koordinator dipilih dari daftar pegawai, NIP terisi otomatis.
  await pg.evaluate(() => { location.hash = 'dashboard'; });
  await pg.waitForSelector('#m-koor-sel option:nth-child(4)', { state: 'attached' });
  // Agus sudah punya TTD (dari tugas testor): tidak diminta lagi.
  await pg.selectOption('#m-koor-sel', { label: 'Agus Salim · 198700000000000003' });
  await pg.waitForFunction(() => /TTD pegawai/.test(document.querySelector('#kr-status').textContent), null, { timeout: 8000 });
  console.log('koordinator Agus:', await pg.inputValue('#m-nip'), '|', await pg.textContent('#kr-status'), '| tombol link tampak?', await pg.isVisible('#kr-link'));
  // Dewi belum punya TTD: admin membuat link, Dewi tanda tangan di HP sendiri.
  await pg.selectOption('#m-koor-sel', { label: 'Dewi Lestari · 198700000000000004' });
  await pg.waitForFunction(() => /belum ada/.test(document.querySelector('#kr-status').textContent), null, { timeout: 8000 });
  console.log('koordinator:', await pg.inputValue('#m-koordinator'), '| NIP otomatis:', await pg.inputValue('#m-nip'), '| di sheet:', g.post({ action: 'kegiatan.list', pin: adminPin }).data.map((k) => k.koordinator + '/' + k.nip).join(','));
  await pg.click('#kr-link');
  await pg.waitForSelector('#kr-share:not([hidden])');
  const linkTtd = await pg.textContent('#kr-url');
  console.log('link TTD:', linkTtd.replace(/ttdk=.*/, 'ttdk=…'), '| WA:', (await pg.getAttribute('#kr-wa', 'href')).slice(0, 40) + '…', '| TG:', (await pg.getAttribute('#kr-tg', 'href')).slice(0, 30) + '…');
  await pg.locator('#kr-box').screenshot({ path: process.argv[2] + '/e2e-koordinator.png' });
  const kc = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await wire(kc, g, errs);
  const kp = await kc.newPage();
  await kp.goto(linkTtd.replace(/^https?:\/\/[^/]+/, BASE.replace(/\/$/, '')));
  await kp.waitForSelector('#ttdk-form:not([hidden])');
  console.log('HP koordinator:', (await kp.textContent('#ttdk-info')).replace(/\s+/g, ' ').trim(), '| nav tampak?', await kp.isVisible('#nav'));
  const kb = await kp.locator('#ttdk-canvas').boundingBox();
  await kp.mouse.move(kb.x + 30, kb.y + 90); await kp.mouse.down();
  for (let i = 1; i < 12; i++) await kp.mouse.move(kb.x + 30 + i * 25, kb.y + 90 + (i % 2 ? 40 : -20));
  await kp.mouse.up();
  await kp.screenshot({ path: process.argv[2] + '/e2e-hp-koordinator.png' });
  await kp.click('#ttdk-save');
  await kp.waitForFunction(() => /Terima kasih/.test(document.querySelector('#ttdk-info').textContent));
  await kp.reload();
  await kp.waitForFunction(() => /tidak berlaku/.test(document.querySelector('#ttdk-info').textContent));
  console.log('link dipakai ulang:', await kp.textContent('#ttdk-info'));
  await kc.close();
  await pg.evaluate(() => { location.hash = 'rekap'; });
  await pg.evaluate(() => { location.hash = 'dashboard'; });
  await pg.waitForFunction(() => /ditandatangani/.test(document.querySelector('#kr-status').textContent), null, { timeout: 25000 });
  console.log('TTD koordinator:', await pg.textContent('#kr-status'), '| tombol link tampak?', await pg.isVisible('#kr-link'));
  await pg.evaluate(() => { location.hash = 'rekap'; });
  await pg.evaluate(() => { location.hash = 'lembar'; });
  await pg.click('#lb-gerbang button[data-selesai="1"]');
  await pg.click('#lb-gerbang button[data-selesai="1"]');
  await pg.waitForSelector('.sheet').catch(async (e) => {
    console.log('DIAGNOSA selesai:', (await pg.textContent('#lb-gerbang')).replace(/\s+/g, ' ').slice(0, 300), '| banner:', await pg.textContent('#banner'), '| errs:', JSON.stringify(errs).slice(0, 300));
    throw e;
  });
  console.log('setelah selesai:', await pg.textContent('#lb-gerbang h3'), '|', await pg.locator('.sheet').count(), 'lembar');
  await pg.waitForFunction(() => document.querySelectorAll('.sheet')[0].querySelectorAll('.ttdimg').length >= 4, null, { timeout: 8000 });
  console.log('lembar peserta 1 dengan TTD peserta, jumlah gambar TTD:', await pg.locator('.sheet').first().locator('.ttdimg').count());
  await pg.waitForFunction(() => document.querySelector('.sheet .ttdkr'), null, { timeout: 8000 });
  console.log('TTD koordinator di lembar:', await pg.locator('.sheet .ttdkr').count(), 'dari', await pg.locator('.sheet').count(), 'lembar |', (await pg.locator('.sheet').first().locator('.ttd').textContent()).replace(/\s+/g, ' ').trim());
  await pg.waitForTimeout(800); // lembar dirender ulang setelah TTD koordinator termuat
  await pg.locator('.sheet').first().screenshot({ path: process.argv[2] + '/e2e-lembar-ttd.png' });
  const [unduh] = await Promise.all([pg.waitForEvent('download'), pg.click('#lb-arsip')]);
  const arsip = require('node:fs').readFileSync(await unduh.path(), 'utf8');
  console.log('arsip memuat TTD koordinator:', /\.ttkr\{background-image:url\(data:image\/png/.test(arsip), (arsip.match(/class="ttdkr bgimg ttkr"/g) || []).length, 'kali');
  console.log('arsip:', unduh.suggestedFilename(), '|', (arsip.match(/class="sheet"/g) || []).length, 'lembar |', Math.round(arsip.length / 1024), 'KB |', await pg.textContent('#lb-msg'));
  const arsipPage = await b.newPage();
  await arsipPage.setContent(arsip, { waitUntil: 'load' });
  const pdf = await arsipPage.pdf({ format: 'A4', preferCSSPageSize: true });
  console.log('arsip jadi PDF:', (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 'halaman');
  console.log('footer:', await pg.textContent('.app-foot'));
  await tp.evaluate(() => { location.hash = 'garjas-a'; });
  await tp.waitForSelector('#cards-a .card');
  await tp.locator('#cards-a .card').nth(2).locator('[data-f=lariLebih]').fill('100');
  await tp.waitForFunction(() => /selesai/.test(document.querySelector('#banner').textContent), null, { timeout: 8000 });
  console.log('Budi mengisi setelah selesai:', await tp.textContent('#banner'), '| input terkunci:', await tp.locator('#cards-a input:disabled').count(), 'dari', await tp.locator('#cards-a input').count());

  const tv = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  await wire(tv, g, errs);
  const tvp = await tv.newPage();
  await tvp.goto(BASE + '?layar=' + encodeURIComponent(new URL(layarLink).searchParams.get('layar')));
  await tvp.waitForSelector('.quad');
  await tvp.waitForTimeout(500);
  console.log('tv quads:', await tvp.locator('.quad').count(), '| rows:', await tvp.locator('.quad tbody tr').count(), '| login hidden:', await tvp.isHidden('#v-login'));
  const nka = await tvp.$$eval('.quad td.nka b', (bs) => bs.map((x) => x.textContent));
  console.log('tv nka shown:', nka.join(','));
  console.log('tv kuadran:', await tvp.$$eval('.qh b', (bs) => bs.map((b) => b.textContent + ' ' + getComputedStyle(b.parentElement).backgroundColor).join(' | ')));
  await tvp.screenshot({ path: process.argv[2] + '/e2e-tv.png' });

  await pg.evaluate(() => { location.hash = 'rekap'; });
  await pg.waitForTimeout(2000);
  console.log('admin rekap sees result:', await pg.locator('#v-rekap .chip.lulus').count() > 0);
  await pg.waitForSelector('#v-rekap .siapa');
  console.log('rekap, siapa mengetes:', await pg.locator('#v-rekap tr:has(.chip.lulus) .siapa').first().textContent());
  const [csvDl] = await Promise.all([pg.waitForEvent('download'), pg.click('#csv')]);
  const csv = require('node:fs').readFileSync(await csvDl.path(), 'utf8').split('\r\n');
  const kol = csv[0].split(';');
  const baris = csv.slice(1).map((r) => r.split(';')).find((r) => r[kol.indexOf('Testor Lari')]);
  console.log('CSV:', kol.slice(-5).join(' | '), '=>', baris ? kol.slice(-5).map((k) => baris[kol.indexOf(k)] || '–').join(' | ') : 'tidak ada');
  await pg.screenshot({ path: process.argv[2] + '/e2e-admin.png' });
  const bad = await tvp.evaluate(async () => (await fetch('https://api.test/exec?action=layar&k=salah')).json());
  console.log('wrong layar code:', bad.code);
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.error('E2E GAGAL:', e.message); process.exit(1); });
