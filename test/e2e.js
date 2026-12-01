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
  return adminPin;
}

async function wire(ctx, g, errs, slowWriteMs = 0) {
  await ctx.route('**/config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.KESAMAPTAAN_CONFIG={API_URL:'${API}',POLL_MS:1500};` }));
  await ctx.route(API + '**', async (r) => {
    const req = r.request();
    const body = req.method() === 'POST' ? JSON.parse(req.postData()) : null;
    // Simulasi Apps Script yang lambat menyimpan: data baru masuk sheet setelah jeda.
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
  const b = await chromium.launch();
  const admin = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await wire(admin, g, errs);
  const pg = await admin.newPage();
  await pg.goto(BASE);
  await pg.fill('#login-pin', adminPin);
  await pg.click('#login-go');
  await pg.waitForSelector('#nav:not([hidden])');
  console.log('admin login ok, empty:', (await pg.textContent('#v-rekap')).trim().slice(0, 25));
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
  await pg.click('#d-go'); await pg.click('#d-go');
  await pg.waitForFunction(() => /Selesai/.test(document.querySelector('#d-msg').textContent));
  console.log('dada:', await pg.textContent('#d-msg'), '| dup rows:', await pg.locator('#p-list tr.dup').count());
  console.log('urutan daftar peserta:', [...new Set(await pg.$$eval('#p-list tbody tr td:nth-child(7)', (td) => td.map((x) => x.textContent)))].join(' > '));
  const pinTestor = (await pg.textContent('#k-pin')).trim();
  const layarLink = (await pg.textContent('#k-layar')).trim();
  console.log('pin testor:', /^\d{6}$/.test(pinTestor), '| layar link:', layarLink.replace(/layar=.*/, 'layar=…'));

  const t = await b.newContext({ viewport: { width: 390, height: 844 } });
  await wire(t, g, errs, 2500);
  const tp = await t.newPage();
  await tp.goto(BASE);
  await tp.fill('#login-pin', pinTestor); await tp.click('#login-go');
  await tp.waitForSelector('#nav:not([hidden])');
  console.log('testor tabs visible:', await tp.$$eval('#tabs a', (as) => as.filter((a) => a.offsetParent).map((a) => a.dataset.tab).join(',')));
  await tp.evaluate(() => { location.hash = 'garjas-a'; });
  await tp.waitForSelector('#cards-a .card');
  await tp.selectOption('#f-gel', '1'); await tp.selectOption('#f-warna', 'Merah');
  const muat = async (sel) => tp.$$eval(sel, (cs) => ({ n: cs.length, bawah: Math.round(cs[cs.length - 1].getBoundingClientRect().bottom) }));
  console.log('HP garjas A gel 1 merah:', JSON.stringify(await muat('#cards-a .card')), 'tinggi layar 844');
  const duaKata = async (sel) => tp.$$eval(sel, (els) => {
    const ctx = document.createElement('canvas').getContext('2d');
    return els.filter((el) => {
      const cs = getComputedStyle(el);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const lebar = el.getBoundingClientRect().width;
      return el.textContent.trim().split(/\s+/).slice(0, 2).some((w) => ctx.measureText(w).width > lebar);
    }).map((el) => el.textContent);
  });
  console.log('nama yang 2 kata pertamanya terpotong (A):', JSON.stringify(await duaKata('#cards-a .nm b')));
  await tp.screenshot({ path: process.argv[2] + '/e2e-hp-a.png' });
  const c0 = tp.locator('#cards-a .card').first();
  for (let i = 0; i < 5; i++) await c0.locator('[data-step="1"]').click();
  await c0.locator('[data-f=lariLebih]').fill('32');
  await tp.evaluate(() => { location.hash = 'garjas-b'; });
  await tp.waitForSelector('#cards-b .card');
  console.log('HP garjas B push up:', JSON.stringify(await muat('#cards-b .card')));
  await tp.screenshot({ path: process.argv[2] + '/e2e-hp-b.png' });
  await tp.click('#seg-b [data-m=all]');
  console.log('HP garjas B semua:', JSON.stringify(await muat('#cards-b .card')));
  console.log('nama yang 2 kata pertamanya terpotong (B semua):', JSON.stringify(await duaKata('#cards-b .nm b')));
  const b1 = tp.locator('#cards-b .card').nth(1);
  await b1.locator('[data-f=pushUp]').fill('27');
  await b1.locator('[data-f=sitUp]').click();
  await tp.waitForTimeout(1800);
  console.log('selama simpan lambat: nilai tetap', await b1.locator('[data-f=pushUp]').inputValue(), '| status', await b1.locator('[data-sv]').textContent());
  await tp.waitForFunction(() => document.querySelectorAll('#cards-b .card')[1].querySelector('[data-sv]').textContent === '✓', null, { timeout: 10000 });
  await tp.waitForTimeout(2000);
  console.log('setelah tersimpan: nilai', await b1.locator('[data-f=pushUp]').inputValue(), '| status', await b1.locator('[data-sv]').textContent(), '| kolom nilai ada?', await tp.locator('#cards-b .v').count());
  const b0 = tp.locator('#cards-b .card').first();
  await b0.locator('[data-f=pushUp]').fill('38'); await b0.locator('[data-f=sitUp]').fill('36'); await b0.locator('[data-f=shuttle]').fill('18,4');
  await tp.waitForFunction(() => document.querySelector('#sync').textContent === 'Tersimpan', null, { timeout: 8000 });
  console.log('testor mobile scrollWidth:', await tp.evaluate(() => document.documentElement.scrollWidth));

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
  await pg.screenshot({ path: process.argv[2] + '/e2e-admin.png' });
  const bad = await tvp.evaluate(async () => (await fetch('https://api.test/exec?action=layar&k=salah')).json());
  console.log('wrong layar code:', bad.code);
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.error('E2E GAGAL:', e.message); process.exit(1); });
