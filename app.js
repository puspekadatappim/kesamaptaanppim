/* Tes Kesamaptaan PPI Madiun: tampilan untuk admin, testor, dan layar TV. Data lewat window.Api (Apps Script). */
(function () {
'use strict';
const G = window.Garjas;
const Api = window.Api;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WARNA = { Merah: ['#d7141a', '#fff'], Kuning: ['#ffd200', '#15181c'], 'Abu-abu': ['#8c9198', '#fff'], 'Hijau Tua': ['#0f5c2e', '#fff'], 'Hijau Muda': ['#7fd34e', '#15181c'] };
const STATUS = { lulus: ['Lulus', 'var(--ok)'], 'ulang-materi': ['Ulang materi', 'var(--warn)'], 'ulang-semua': ['Ulang seluruh', 'var(--red)'], belum: ['Belum lengkap', 'var(--grey)'], medis: ['Tidak diizinkan medis', '#555b63'] };
const FIELDS = { lariPutaran: [0, 12, true], lariLebih: [0, 599, true], pushUp: [0, 150, true], sitUp: [0, 150, true], shuttle: [5, 60, false] };
const META_KEYS = ['periode', 'tanggal', 'kota', 'koordinator', 'nip'];
const POS = {
  A: { label: 'Garjas A · Lari', tab: 'garjas-a', materi: null },
  B1: { label: 'Push Up', tab: 'garjas-b', materi: 'push' },
  B2: { label: 'Sit Up', tab: 'garjas-b', materi: 'sit' },
  B3: { label: 'Shuttle Run', tab: 'garjas-b', materi: 'shuttle' },
  TTD: { label: 'TTD Peserta', tab: 'ttdp', materi: null },
};
const SAVE_DELAY_MS = 600;
const BULK_CHUNK = 100;
const SESSION_KEY = 'kesamaptaan-session';
const APP_VERSION = (document.querySelector('meta[name="app-version"]') || {}).content || '';
const UPDATE_CHECK_MS = 60000;
const KID_KEY = 'kesamaptaan-kid';

const S = {
  session: null, kegiatan: new Map(), kid: null, v: null, loaded: false, peserta: new Map(), testors: [], me: null, tugasSaya: [], rompi: null, ttdPeserta: new Map(), padTestor: null, padPeserta: null, tpId: null, loginRes: null, warnaAwal: '', pegawai: null, tugas: [], tugasKid: null,
  pending: new Map(), sending: new Map(), saved: new Map(), localAt: new Map(), inflight: new Set(), timers: new Map(),
  tab: 'rekap', materi: 'push', editId: null, keys: {}, master: null, picked: new Set(), pollTimer: null, layarKode: null, polling: false,
};
const isAdmin = () => S.session && S.session.role === 'admin';
const pin = () => (S.session ? S.session.pin : '');

const fmt = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }) : '');
const fmtIn = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const natural = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'id', { numeric: true, sensitivity: 'base' });
const bibStyle = (w) => { const c = WARNA[w] || ['#8a8f96', '#fff']; return `--c:${c[0]};--cf:${c[1]}`; };
const bib = (p) => `<span class="bib" style="${bibStyle(p.warna)}" title="${esc(p.warna || '')}">${esc(p.noDada || '–')}</span>`;
const jkLabel = (jk) => (jk === 'P' ? 'Taruni' : 'Taruna');
const meta = () => S.kegiatan.get(S.kid) || {};
const tglPanjang = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort(natural);
/** Urutan prodi kegiatan aktif (diatur admin di panel nomor dada); bawaan TBJP, TEP, TMP, MTP. */
const urutProdiKeg = () => G.urutanProdi(meta().urutProdi);
const bandingProdiKeg = (a, b) => G.bandingProdi(a, b, urutProdiKeg());
const byProdiNama = (a, b) => bandingProdiKeg(a.prodi, b.prodi) || natural(a.nama, b.nama);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* preferensi tampilan saja */ } },
};

function parseNum(str, intOnly) {
  const s = String(str ?? '').trim().replace(',', '.');
  if (s === '') return { ok: true, v: null };
  const v = Number(s);
  if (!Number.isFinite(v) || (intOnly && !Number.isInteger(v))) return { ok: false };
  return { ok: true, v };
}

/* ---------- status & pesan ---------- */
function showBanner(msg) { const b = $('#banner'); b.textContent = msg || ''; b.hidden = !msg; }
function setSync(text) {
  const el = $('#sync');
  if (text) { el.textContent = text; return; }
  if (S.pending.size || S.inflight.size) el.textContent = 'Menyimpan…';
  else el.textContent = S.loaded ? 'Tersimpan' : 'Memuat…';
}
function showError(e) {
  const code = e && e.code;
  if (code === 'auth') { showBanner('PIN tidak berlaku lagi. Silakan masuk kembali.'); logout(); return; }
  showBanner((e && e.message) || 'Terjadi kesalahan.');
}

/* ---------- data peserta ---------- */
const effective = (id) => ({ id, ...S.peserta.get(id), ...(S.sending.get(id) || {}), ...(S.pending.get(id) || {}) });
/** Data server menggantikan data lokal, kecuali baris yang baru disimpan dari perangkat ini dan server belum memuatnya. */
function mergeServer(rows) {
  const next = new Map(rows.map((p) => [p.id, p]));
  S.localAt.forEach((t, id) => {
    const srv = next.get(id);
    const mine = S.peserta.get(id);
    if (srv && mine && (srv.updatedAt || 0) < t) next.set(id, mine);
    else S.localAt.delete(id);
  });
  return next;
}
function semua() {
  return [...S.peserta.keys()].map(effective).sort((a, b) => natural(a.gelombang, b.gelombang) || natural(a.noDada, b.noDada) || byProdiNama(a, b));
}
function filtered(withStatus) {
  const f = { gel: $('#f-gel').value, warna: $('#f-warna').value, prodi: $('#f-prodi').value, jk: $('#f-jk').value, q: $('#f-q').value.trim().toLowerCase(), st: $('#f-status').value };
  return semua().filter((p) => (!f.gel || String(p.gelombang ?? '') === f.gel)
    && (!f.warna || p.warna === f.warna) && (!f.prodi || p.prodi === f.prodi) && (!f.jk || p.jk === f.jk)
    && (!f.q || [p.nama, p.nit, p.noDada].some((x) => String(x ?? '').toLowerCase().includes(f.q)))
    && (!withStatus || !f.st || G.hitung(p).status === f.st));
}
const noKegiatan = () => !S.kid || !S.kegiatan.has(S.kid);

async function poll() {
  if (S.polling || !S.session || noKegiatan()) return;
  S.polling = true;
  const kid = S.kid;
  try {
    const since = S.v && S.since ? S.since : 0;
    const res = await Api.call('peserta.list', { pin: pin(), kegiatanId: kid, v: S.v, since });
    if (kid !== S.kid) return;
    if (!res.unchanged) {
      if (res.delta) {
        const next = new Map(S.peserta);
        res.peserta.forEach((p) => { if (!(next.has(p.id) && (S.localAt.get(p.id) || 0) > (p.updatedAt || 0))) next.set(p.id, p); });
        if (next.size !== res.jumlah) { S.v = null; S.since = 0; return; }
        S.peserta = next;
      } else {
        S.peserta = mergeServer(res.peserta);
      }
      S.since = Math.max(0, ...[...S.peserta.values()].map((p) => p.updatedAt || 0));
      onData();
    }
    S.v = res.v;
    if (!S.loaded) { S.loaded = true; onData(); pulihkanAntrian(); }
    if ($('#banner').textContent.startsWith('Koneksi')) showBanner('');
    setSync();
  } catch (e) {
    if (e.code === 'network' || e.code === 'http') showBanner('Koneksi ke server terputus. Mencoba lagi otomatis…');
    else showError(e);
  } finally {
    S.polling = false;
  }
}
function startPolling(fn) {
  clearInterval(S.pollTimer);
  fn();
  S.pollTimer = setInterval(() => { if (document.visibilityState === 'visible') fn(); }, Api.pollMs);
}
function refreshNow() { S.v = null; poll(); }

function refreshCard(id) {
  $$('.card[data-id]').filter((c) => c.dataset.id === id).forEach(patchCard);
}
/* Nilai yang belum dikonfirmasi server disimpan juga di HP (localStorage), sehingga tidak hilang bila
   browser tertutup, HP mati, atau halaman dimuat ulang; dikirim ulang otomatis saat aplikasi dibuka lagi. */
const ANTRIAN_KEY = (kid) => 'kesamaptaan-antrian-' + kid;
const KODE_PERMANEN = ['forbidden', 'not_found', 'auth', 'bad_request', 'locked', 'selesai'];
function simpanAntrian() {
  if (!S.kid) return;
  const all = {};
  S.sending.forEach((p, id) => { all[id] = { ...p }; });
  S.pending.forEach((p, id) => { all[id] = { ...(all[id] || {}), ...p }; });
  store.set(ANTRIAN_KEY(S.kid), Object.keys(all).length ? JSON.stringify(all) : null);
}
function pulihkanAntrian() {
  let all = null;
  try { all = JSON.parse(store.get(ANTRIAN_KEY(S.kid)) || 'null'); } catch { all = null; }
  if (!all) return;
  const ids = Object.keys(all).filter((id) => S.peserta.has(id));
  ids.forEach((id) => { S.pending.set(id, { ...all[id], ...(S.pending.get(id) || {}) }); S.saved.set(id, 'saving'); flush(id); });
  if (ids.length) showBanner(ids.length + ' nilai yang belum terkirim sebelumnya sedang dikirim ulang.');
  simpanAntrian();
}
function queue(id, field, value) {
  S.pending.set(id, { ...(S.pending.get(id) || {}), [field]: value });
  simpanAntrian();
  S.saved.set(id, 'saving');
  clearTimeout(S.timers.get(id));
  S.timers.set(id, setTimeout(() => flush(id), SAVE_DELAY_MS));
  setSync();
}
async function flush(id) {
  if (S.inflight.has(id)) { S.timers.set(id, setTimeout(() => flush(id), 300)); return; }
  const patch = S.pending.get(id);
  if (!patch) return;
  S.sending.set(id, patch);
  S.pending.delete(id);
  S.inflight.add(id);
  setSync();
  try {
    const res = await Api.call('peserta.update', { pin: pin(), kegiatanId: S.kid, id, patch, testorId: S.me ? S.me.id : '' });
    S.peserta.set(id, res.peserta);
    S.localAt.set(id, res.peserta.updatedAt || Date.now());
    if (!S.pending.has(id)) S.saved.set(id, 'saved');
  } catch (e) {
    if (e.code === 'selesai') {
      S.saved.set(id, 'error');
      tandaiSelesai();
      return;
    }
    S.saved.set(id, 'error');
    if (KODE_PERMANEN.includes(e.code)) {
      showError(e);
    } else {
      // koneksi putus, server sibuk/timeout, atau jawaban Google tidak lengkap: kirim ulang sampai berhasil.
      // Aman diulang karena isinya nilai akhir (bukan penambahan), jadi terkirim dua kali hasilnya tetap sama.
      S.pending.set(id, { ...patch, ...(S.pending.get(id) || {}) });
      S.timers.set(id, setTimeout(() => flush(id), 3000));
      showBanner('Belum tersimpan karena koneksi/server sibuk. Dicoba lagi otomatis — jangan tutup aplikasi.');
    }
  } finally {
    S.sending.delete(id);
    simpanAntrian();
    S.inflight.delete(id);
    setSync();
    refreshCard(id);
  }
}
const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/* ---------- filter options ---------- */
function fillSelect(sel, values, allLabel) {
  const cur = sel.value;
  sel.innerHTML = `<option value="">${esc(allLabel)}</option>` + values.map((v) => `<option>${esc(v)}</option>`).join('');
  sel.value = values.includes(cur) ? cur : '';
}
const POS_ISIAN = { A: (p) => p.lariPutaran, B1: (p) => p.pushUp, B2: (p) => p.sitUp, B3: (p) => p.shuttle, TTD: (p) => (p.adaTtdPeserta === 'ya' ? 1 : null) };
/** Gelombang pertama yang masih ada peserta belum diisi untuk pos (dan kelompok) testor ini. */
function gelombangBerikut(all) {
  const posAktif = { 'garjas-a': 'A', ttdp: 'TTD' }[S.tab] || { push: 'B1', sit: 'B2', shuttle: 'B3' }[S.materi] || S.me.pos;
  const tugas = S.tugasSaya.find((t) => t.pos === posAktif) || S.me;
  const warna = (tugas.warna || '').split(',')[0].trim();
  const isi = POS_ISIAN[posAktif] || POS_ISIAN[S.me.pos];
  const milik = all.filter((p) => p.gelombang && (!warna || p.warna === warna));
  const gels = uniq(milik.map((p) => String(p.gelombang)));
  const belum = gels.find((g) => milik.some((p) => String(p.gelombang) === g && (isi(p) === null || isi(p) === undefined || isi(p) === '')));
  return belum || gels[gels.length - 1] || '';
}
function refreshFilters() {
  const all = semua();
  const gels = uniq(all.map((p) => String(p.gelombang ?? '')));
  fillSelect($('#f-gel'), gels, 'Semua gelombang');
  fillSelect($('#l-gel'), gels, 'Semua');
  const warnaAda = uniq(all.map((p) => p.warna));
  fillSelect($('#f-warna'), [...G.WARNA_DADA.filter((w) => warnaAda.includes(w)), ...warnaAda.filter((w) => !G.WARNA_DADA.includes(w))], 'Semua warna');
  if (S.warnaAwal && warnaAda.includes(S.warnaAwal)) { $('#f-warna').value = S.warnaAwal; S.warnaAwal = ''; }
  if (S.gelAwal && S.loaded && all.length) { $('#f-gel').value = gelombangBerikut(all); S.gelAwal = false; }
  fillSelect($('#f-prodi'), uniq(all.map((p) => p.prodi)).sort(bandingProdiKeg), 'Semua');
}

/* ---------- rekap ---------- */
function emptyState() {
  if (noKegiatan()) return isAdmin()
    ? '<div class="empty"><h2>Belum ada kegiatan tes</h2><p>Buat kegiatan dulu, misalnya "Tes Kesamaptaan Semester Ganjil 2026/2027". Setiap kegiatan punya daftar peserta, PIN testor, dan link layar sendiri.</p><button class="primary" type="button" data-open-new>Buat kegiatan</button></div>'
    : '<div class="empty"><h2>Kegiatan tidak ditemukan</h2><p>Kegiatan untuk PIN ini mungkin sudah dihapus. Hubungi admin.</p></div>';
  return `<div class="empty"><h2>Belum ada peserta di kegiatan ini</h2><p>${isAdmin() ? 'Ambil taruna aktif dari database di tab Peserta, lalu bagi nomor dadanya.' : 'Admin belum memasukkan peserta.'}</p>${isAdmin() ? '<a href="#peserta"><button class="primary" type="button">Pilih peserta</button></a>' : ''}</div>`;
}
const loadingOr = (html) => (S.loaded ? html : '<p class="note">Memuat data…</p>');
function renderSummary(rows) {
  const hs = rows.map((p) => G.hitung(p));
  const count = (s) => hs.filter((h) => h.status === s).length;
  const n = rows.length || 1;
  const order = ['lulus', 'ulang-materi', 'ulang-semua', 'belum', 'medis'];
  const bar = order.map((s) => `<span style="width:${(count(s) / n) * 100}%;background:${STATUS[s][1]}" title="${STATUS[s][0]}"></span>`).join('');
  const legend = order.filter((s) => s !== 'medis' || count(s)).map((s) => `<div style="--c:${STATUS[s][1]}"><b>${count(s)}</b><small>${STATUS[s][0]}</small></div>`).join('');
  const done = hs.filter((h) => h.nka !== null);
  const avg = done.length ? done.reduce((a, h) => a + h.nka, 0) / done.length : null;
  const letters = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'E'];
  const maxL = Math.max(1, ...letters.map((l) => done.filter((h) => h.huruf === l).length));
  const hist = letters.map((l) => { const c = done.filter((h) => h.huruf === l).length; return `<div class="r"><span>${l}</span><i style="width:${(c / maxL) * 100}%"></i><em>${c}</em></div>`; }).join('');
  const lulusPct = done.length ? Math.round((count('lulus') / done.length) * 100) : 0;
  return `<div class="sum">
    <div class="panel"><h3>${done.length ? `${lulusPct}% lulus dari ${done.length} peserta yang sudah lengkap` : 'Belum ada hasil lengkap'}</h3>
      <div class="bar" role="img" aria-label="Komposisi status peserta">${bar}</div><div class="legend">${legend}</div></div>
    <div class="panel"><h3>Sebaran nilai huruf</h3><div class="hist">${hist}</div>
      <p class="note" style="margin:10px 0 0">Rata-rata NKA <b class="big" style="font-size:28px;color:var(--ink)">${avg === null ? '–' : fmt(avg, 2)}</b> dari ${rows.length} peserta</p></div>
  </div>`;
}
function nCell(v) { return `<td class="n${typeof v === 'number' && v < G.BATAS_MATERI ? ' low' : ''}">${fmt(v)}</td>`; }
function renderRekap() {
  const el = $('#v-rekap');
  if (noKegiatan() || !S.peserta.size) { el.innerHTML = loadingOr(emptyState()); return; }
  const rows = filtered(true);
  const body = rows.map((p, i) => {
    const h = G.hitung(p);
    return `<tr><td class="n">${i + 1}</td><td>${bib(p)}</td><td class="name">${esc(p.nama)}<br><small class="note">${esc([p.nit, p.prodi].filter(Boolean).join(' · '))}</small>${isAdmin() ? `<br><small class="note siapa">${esc(baristestor(p))}</small>` : ''}</td><td>${esc(p.jk || '')}</td>
      <td class="n">${fmt(h.meter)}</td>${nCell(h.nA)}<td class="n">${fmt(p.pushUp)}</td>${nCell(h.nPush)}<td class="n">${fmt(p.sitUp)}</td>${nCell(h.nSit)}
      <td class="n">${fmt(p.shuttle, 2)}</td>${nCell(h.nShuttle)}<td class="n">${fmt(h.rataB, 2)}</td><td class="n"><b>${fmt(h.nka, 2)}</b></td>
      <td><b>${esc(h.huruf || '')}</b> <small class="note">${h.angka === null ? '' : fmt(h.angka, 2)}</small></td>
      <td style="white-space:normal;min-width:170px"><span class="chip ${h.status}">${esc(STATUS[h.status][0])}</span>${h.status === 'ulang-materi' ? `<br><small>${esc(h.gagal.join(', '))}</small>` : ''}</td></tr>`;
  }).join('');
  el.innerHTML = renderSummary(rows) + `
    <div class="row" style="justify-content:space-between;margin:0 0 10px"><h2>Rekapitulasi nilai</h2><button id="csv" class="admin-only">Unduh CSV</button></div>
    <div class="scroll"><table>
      <thead><tr class="grp"><th colspan="4"></th><th colspan="2">Garjas A · Lari</th><th colspan="2">B1 · Push Up</th><th colspan="2">B2 · Sit Up</th><th colspan="2">B3 · Shuttle</th><th colspan="4">Nilai akhir</th></tr>
      <tr><th class="n">No</th><th>Dada</th><th>Nama</th><th>JK</th><th class="n">Meter</th><th class="n">Nilai</th><th class="n">Jml</th><th class="n">Nilai</th><th class="n">Jml</th><th class="n">Nilai</th><th class="n">Detik</th><th class="n">Nilai</th><th class="n">Rata B</th><th class="n">NKA</th><th>Huruf</th><th>Status</th></tr></thead>
      <tbody>${body || '<tr><td colspan="16" class="note">Tidak ada peserta yang cocok dengan filter.</td></tr>'}</tbody></table></div>
    <p class="note" style="margin-top:10px">Sel merah: nilai materi di bawah 42.</p>`;
  $('#csv').onclick = () => downloadCsv(rows);
}
function saveBlob(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function downloadCsv(rows) {
  const head = ['No', 'No Dada', 'Warna', 'Gelombang', 'Nama', 'NIT', 'Prodi', 'Angkatan', 'JK', 'Lari (m)', 'Nilai A', 'Push Up', 'Nilai Push Up', 'Sit Up', 'Nilai Sit Up', 'Shuttle (dtk)', 'Nilai Shuttle', 'Rata B', 'NKA', 'Huruf', 'Angka', 'Keterangan', 'Testor Lari', 'Testor Push Up', 'Testor Sit Up', 'Testor Shuttle', 'TTD Peserta'];
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = rows.map((p, i) => { const h = G.hitung(p); return [i + 1, p.noDada, p.warna, p.gelombang, p.nama, p.nit, p.prodi, p.angkatan, p.jk, h.meter, h.nA, p.pushUp, h.nPush, p.sitUp, h.nSit, fmt(p.shuttle, 2), h.nShuttle, fmt(h.rataB, 2), fmt(h.nka, 2), h.huruf, fmt(h.angka, 2), h.keterangan, ...POS_KOLOM.map(([pos]) => namaTestor(p['oleh' + pos])), p.adaTtdPeserta === 'ya' ? 'Ya' : ''].map(cell).join(';'); });
  saveBlob(`rekap-kesamaptaan-${meta().tanggal || 'ppi-madiun'}.csv`, new Blob(['﻿' + [head.join(';'), ...lines].join('\r\n')], { type: 'text/csv' }));
}

/* ---------- kartu input ---------- */
function inputHtml(f, p, label) {
  const dec = f === 'shuttle';
  return `<input data-f="${f}" class="in-${f}" inputmode="${dec ? 'decimal' : 'numeric'}" value="${esc(fmtIn(p[f]))}" aria-label="${esc(label + ' ' + p.nama)}">`;
}
function whoHtml(p) {
  const medis = p.izin === 'tidak' ? ' · <b style="color:var(--red)">tidak diizinkan medis</b>' : '';
  return `<div class="who">${bib(p)}<div class="nm"><b>${esc(p.nama)}</b><small>${jkLabel(p.jk)} · ${esc(G.kodeProdi(p.prodi) || p.prodi || '')}${medis}</small></div></div>`;
}
function cardA(p) {
  return `<article class="card" data-id="${esc(p.id)}">${whoHtml(p)}<div class="ctl">
    <div class="step"><button type="button" data-step="-1" aria-label="Kurangi putaran ${esc(p.nama)}">−</button>${inputHtml('lariPutaran', p, 'Putaran')}<button type="button" data-step="1" aria-label="Tambah putaran ${esc(p.nama)}">+</button></div>
    ${inputHtml('lariLebih', p, 'Kelebihan jarak')}</div>
    <span class="sv" data-sv></span></article>`;
}
const headA = () => '<div class="cards-head"><span>Peserta</span><span class="hc"><span class="h-step">Putaran</span><span class="h-in">Lebih (m)</span></span><span class="h-res"></span></div>';
const B_LABEL = { pushUp: 'Push up', sitUp: 'Sit up', shuttle: 'Shuttle (dtk)' };
function bFields() { return { push: ['pushUp'], sit: ['sitUp'], shuttle: ['shuttle'], all: ['pushUp', 'sitUp', 'shuttle'] }[S.materi]; }
function cardB(p) {
  const fs = bFields();
  const one = fs.length === 1;
  const ctl = fs.map((f) => inputHtml(f, p, B_LABEL[f])).join('');
  return `<article class="card${one ? '' : ' multi'}" data-id="${esc(p.id)}">${whoHtml(p)}<div class="ctl">${ctl}</div><span class="sv" data-sv></span></article>`;
}
const headB = () => `<div class="cards-head${bFields().length > 1 ? ' multi' : ''}"><span>Peserta</span><span class="hc">${bFields().map((f) => `<span class="h-in">${B_LABEL[f]}</span>`).join('')}</span><span class="h-res"></span></div>`;
const SAVE_ICON = { saving: ['…', 'Menyimpan'], saved: ['✓', 'Tersimpan'], error: ['!', 'Belum tersimpan, dicoba lagi otomatis'] };
/** Kegiatan dinyatakan selesai oleh admin: tampilkan pesan dan kunci semua isian di perangkat ini. */
function tandaiSelesai() {
  if (!meta().selesai) S.kegiatan.set(S.kid, { ...meta(), selesai: Date.now() });
  S.pending.clear();
  store.set(ANTRIAN_KEY(S.kid), null);
  showBanner('Kegiatan sudah dinyatakan selesai oleh admin. Input dikunci; nilai yang belum tersimpan tidak masuk. Hubungi admin bila perlu koreksi.');
  $$('#cards-a input, #cards-b input, #cards-a button, #cards-ttd button').forEach((el) => { el.disabled = true; });
}
function patchCard(card) {
  if (!S.peserta.has(card.dataset.id)) return;
  const p = effective(card.dataset.id);
  const kunci = !isAdmin() && Boolean(meta().selesai);
  $$('input[data-f], button[data-step]', card).forEach((el) => { el.disabled = kunci; });
  $$('input[data-f]', card).forEach((inp) => { if (inp !== document.activeElement && !inp.classList.contains('bad')) inp.value = fmtIn(p[inp.dataset.f]); });
  const st = S.pending.has(p.id) || S.sending.has(p.id) ? (S.saved.get(p.id) === 'error' ? 'error' : 'saving') : (S.saved.get(p.id) || '');
  const sv = $('[data-sv]', card);
  sv.className = 'sv ' + st;
  sv.textContent = SAVE_ICON[st] ? SAVE_ICON[st][0] : '';
  sv.title = SAVE_ICON[st] ? SAVE_ICON[st][1] : '';
  const fs = S.tab === 'garjas-a' ? ['lariPutaran'] : bFields();
  card.classList.toggle('done', fs.every((f) => p[f] !== null && p[f] !== undefined && p[f] !== ''));
}
function renderCards(boxSel, cardFn, key, headFn) {
  const box = $(boxSel);
  if (noKegiatan() || !S.peserta.size) { box.innerHTML = loadingOr(emptyState()); S.keys[key] = ''; return; }
  const rows = filtered(false);
  const sig = S.kid + '|' + S.materi + '|' + rows.map((p) => [p.id, p.nama, p.noDada, p.warna, p.jk, p.gelombang, p.izin].join('~')).join('|');
  if (S.keys[key] !== sig) {
    box.innerHTML = rows.length ? headFn() + rows.map(cardFn).join('') : '<p class="note">Tidak ada peserta yang cocok dengan filter.</p>';
    S.keys[key] = sig;
  }
  $$('.card', box).forEach(patchCard);
}
function onCardInput(e) {
  const inp = e.target.closest('input[data-f]');
  if (!inp) return;
  const f = inp.dataset.f;
  const [min, max, intOnly] = FIELDS[f];
  const r = parseNum(inp.value, intOnly);
  const valid = r.ok && (r.v === null || (r.v >= min && r.v <= max));
  inp.classList.toggle('bad', !valid);
  if (!valid) return;
  const card = inp.closest('.card');
  queue(card.dataset.id, f, r.v);
  patchCard(card);
}
function onStep(e) {
  const b = e.target.closest('button[data-step]');
  if (!b) return;
  const inp = $('input[data-f=lariPutaran]', b.closest('.step'));
  const cur = parseNum(inp.value, true);
  inp.value = String(Math.min(12, Math.max(0, (cur.ok && cur.v !== null ? cur.v : 0) + Number(b.dataset.step))));
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ---------- lembar per peserta ---------- */
const DOTS = '……………………………';
const POS_KOLOM = [['A', 'Lari'], ['B1', 'Push up'], ['B2', 'Sit up'], ['B3', 'Shuttle']];
const namaTestor = (id) => { const t = S.tugas.find((x) => x.id === id); return t ? t.nama : ''; };
function baristestor(p) {
  const bagian = POS_KOLOM.map(([pos, label]) => `${label}: ${namaTestor(p['oleh' + pos]) || '–'}`);
  return `Testor · ${bagian.join(' · ')} · TTD peserta: ${p.adaTtdPeserta === 'ya' ? '✓' : '–'}`;
}
const assetUrl = (p) => new URL(p, location.href).href;
const okTtd = (v) => /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v || '');
/** TTD koordinator: yang dibuat di Dashboard; bila belum ada tetapi koordinator juga testor kegiatan ini, pakai TTD testornya. */
function ttdKoordinator() {
  const nama = (meta().koordinator || '').trim();
  if (!nama) return '';
  if (S.ttdKoor && S.ttdKoor.oleh === nama && okTtd(S.ttdKoor.ttd)) return S.ttdKoor.ttd;
  const t = S.tugas.find((x) => x.nama === nama && okTtd(x.ttd));
  return t ? t.ttd : '';
}
async function buatLinkKoor() {
  const m = meta();
  if (!m.koordinator) { $('#kr-msg').textContent = 'Pilih koordinator terlebih dahulu.'; return; }
  $('#kr-msg').textContent = 'Membuat link…';
  try {
    const r = await Api.call('koordinator.link', { pin: pin(), kegiatanId: S.kid });
    const url = `${location.origin}${location.pathname}?ttdk=${encodeURIComponent(r.token)}`;
    const pesan = `Yth. ${m.koordinator}, mohon tanda tangan sebagai Koordinator Tes Kesamaptaan${m.periode ? ' ' + m.periode : ''} melalui link berikut:`;
    $('#kr-url').textContent = url;
    $('#kr-wa').href = 'https://wa.me/?text=' + encodeURIComponent(pesan + ' ' + url);
    $('#kr-tg').href = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(pesan);
    $('#kr-share').hidden = false;
    $('#kr-msg').textContent = '';
  } catch (e) { $('#kr-msg').textContent = e.message; }
}
async function hapusTtdKoor() {
  if (!confirm('Hapus tanda tangan koordinator?')) return;
  try {
    await Api.call('koordinator.ttdSimpan', { pin: pin(), kegiatanId: S.kid, nama: meta().koordinator || '', ttd: '' });
    await loadTtdKoor(true);
    S.keys.lb = '';
    $('#kr-msg').textContent = 'TTD dihapus.';
  } catch (e) { $('#kr-msg').textContent = e.message; }
}
/* Halaman khusus koordinator (link ?ttdk=...): tanpa login, hanya tanda tangan. */
async function startTtdKoor(token) {
  S.tab = 'ttdk';
  $('#v-login').hidden = true;
  $('#v-ttdk').hidden = false;
  const pad = buatPad($('#ttdk-canvas'), (ada) => { $('#ttdk-save').disabled = !ada; });
  try {
    const r = await Api.call('koordinator.cek', { token });
    $('#ttdk-info').innerHTML = `<b>${esc(r.koordinator)}</b>${r.nip ? ' · NIP ' + esc(r.nip) : ''}<br>Koordinator Tes Kesamaptaan ${esc(r.periode || '')}${r.tanggal ? ' · ' + esc(tglPanjang(r.tanggal)) : ''}.<br>Tanda tangan ini ditempel pada seluruh lembar peserta.`;
    $('#ttdk-form').hidden = false;
    requestAnimationFrame(pad.reset);
  } catch (e) { $('#ttdk-info').textContent = e.message; return; }
  $('#ttdk-clear').addEventListener('click', pad.reset);
  $('#ttdk-save').addEventListener('click', async () => {
    const ttd = pad.ekspor();
    if (!ttd) { $('#ttdk-msg').textContent = 'Tanda tangan terlalu rumit, ulangi dengan goresan lebih sederhana.'; return; }
    $('#ttdk-save').disabled = true;
    $('#ttdk-msg').textContent = 'Menyimpan…';
    try {
      await Api.call('koordinator.ttdKirim', { token, ttd });
      $('#ttdk-form').hidden = true;
      $('#ttdk-info').innerHTML = '<b>Terima kasih, tanda tangan tersimpan.</b><br>Halaman ini boleh ditutup.';
    } catch (e) { $('#ttdk-msg').textContent = e.message; $('#ttdk-save').disabled = false; }
  });
}
function ttdKoorHtml(o) {
  const t = ttdKoordinator();
  if (!t) return '';
  return o.arsip ? '<div class="ttdkr bgimg ttkr" role="img" aria-label="TTD koordinator"></div>' : `<img class="ttdkr" src="${t}" alt="TTD koordinator">`;
}
async function loadTtdKoor(paksa) {
  if (!isAdmin() || noKegiatan() || (!paksa && S.ttdKoorKid === S.kid)) return;
  const kid = S.kid;
  try {
    const r = await Api.call('koordinator.ttdAmbil', { pin: pin(), kegiatanId: kid });
    if (kid !== S.kid) return;
    S.ttdKoor = r; S.ttdKoorKid = kid; S.ttdKoorAt = Date.now();
    drawKoor();
  } catch (e) { showError(e); }
}
function drawKoor() {
  const sel = $('#m-koor-sel');
  const m = meta();
  const cur = (m.koordinator || '').trim();
  const peg = S.pegawai || [];
  if (document.activeElement !== sel) {
    const idx = peg.findIndex((g) => g.nama === cur);
    sel.innerHTML = `<option value="">${S.pegawai ? '— pilih dari daftar pegawai —' : 'Memuat daftar pegawai…'}</option>` +
      (cur && idx < 0 ? `<option value="x">${esc(cur)} (tidak ada di sheet Pegawai)</option>` : '') +
      peg.map((g, i) => `<option value="${i}">${esc(g.nama)}${g.nip ? ' · ' + esc(g.nip) : ''}</option>`).join('');
    sel.value = idx >= 0 ? String(idx) : (cur ? 'x' : '');
  }
  sel.disabled = noKegiatan();
  $('#kr-box').hidden = noKegiatan();
  const t = ttdKoordinator();
  const dariLink = Boolean(t) && S.ttdKoor && S.ttdKoor.sumber === 'link' && S.ttdKoor.oleh === cur;
  $('#kr-status').textContent = !cur ? '· pilih koordinator dulu'
    : dariLink ? '· sudah ditandatangani koordinator, tampil di lembar peserta'
      : t ? '· memakai TTD pegawai yang sudah tersimpan, tampil di lembar peserta'
        : '· belum ada. Buat link lalu kirim ke koordinator';
  // TTD sudah ada: tidak perlu meminta lagi, tombol link disembunyikan.
  $('#kr-link').hidden = !cur || Boolean(t);
  if (t) $('#kr-share').hidden = true;
  $('#kr-hapus').hidden = !dariLink;
}
function onKoorSel() {
  const v = $('#m-koor-sel').value;
  if (v === 'x') return;
  const g = v === '' ? null : (S.pegawai || [])[Number(v)];
  $('#m-koordinator').value = g ? g.nama : '';
  $('#m-nip').value = g ? g.nip : '';
  $('#m-koor-sel').blur();
  saveMeta().then(() => loadTtdKoor(true));
}
/** o.arsip: kop, footer, dan TTD testor dirujuk lewat kelas CSS agar tiap gambar disematkan sekali dalam file arsip. */
function sheetHtml(p, o = {}) {
  const h = G.hitung(p);
  const m = meta();
  const val = (v, d = 0) => (typeof v === 'number' ? fmt(v, d) : '');
  const nv = (v) => `<td class="${typeof v === 'number' && v < G.BATAS_MATERI ? 'lowv' : ''}">${val(v)}</td>`;
  const ket = (v) => (typeof v === 'number' && v < G.BATAS_MATERI ? 'Ulang' : '');
  const jarak = h.meter === null ? '' : `${fmt(h.meter)} <small>(${fmt(p.lariPutaran)} × 600 + ${fmt(p.lariLebih || 0)})</small>`;
  const jk = p.jk === 'P' ? '<s>LAKI – LAKI</s> / PEREMPUAN' : 'LAKI – LAKI / <s>PEREMPUAN</s>';
  const idRow = (k, v) => `<tr><td>${k}</td><td>: ${v || DOTS}</td></tr>`;
  const sel = (pos) => {
    const t = S.tugas.find((x) => x.id === p['oleh' + pos]);
    if (!t) return '<td></td>';
    const img = !okTtd(t.ttd) ? '' : (o.arsip ? `<div class="ttdimg bgimg tt-${esc(t.id)}" role="img" aria-label="TTD ${esc(t.nama)}"></div>` : `<img class="ttdimg" src="${t.ttd}" alt="TTD ${esc(t.nama)}">`);
    return `<td>${img}<div class="ttdnm">${esc(t.nama)}</div></td>`;
  };
  const ttdPes = S.ttdPeserta.get(p.id);
  const tdPes = okTtd(ttdPes) ? `<td><img class="ttdimg" src="${ttdPes}" alt="TTD peserta"></td>` : '<td></td>';
  const bRow = (no, label, v, satuan, n, pos, d = 0) => `<tr><td>${no}</td><td class="l"><i>${label}</i></td><td class="r">${val(v, d)} ${satuan}</td>${nv(n)}${tdPes}${sel(pos)}<td>${ket(n)}</td></tr>`;
  const head = (c) => `<tr><th style="width:5%">NO</th><th style="width:21%">KEGIATAN</th><th style="width:19%">${c}</th><th style="width:9%">NILAI</th><th style="width:15%">TTD PESERTA</th><th style="width:19%">TTD/NAMA SELEKSIOR</th><th>KET</th></tr>`;
  return `<div class="sheet">
    ${o.arsip ? '<div class="kopimg bgimg" role="img" aria-label="Kop Politeknik Perkeretaapian Indonesia Madiun"></div>' : `<img class="kopimg" src="${assetUrl('assets/kop.png')}" alt="Kop Politeknik Perkeretaapian Indonesia Madiun">`}
    <div class="judul">LEMBAR PENGUKURAN TES KESAMAPTAAN${m.periode ? `<br><span style="font-weight:400">${esc(m.periode)}</span>` : ''}</div>
    <table class="idt">${idRow('WARNA NO. DADA', esc((p.warna || '').toUpperCase()))}${idRow('NOMOR DADA', esc(p.noDada))}${idRow('NO. FORMULIR', esc(p.noFormulir))}${idRow('NAMA', esc(p.nama))}${idRow('NIT / PRODI', esc([p.nit, p.prodi].filter(Boolean).join(' / ')))}${idRow('JENIS KELAMIN', jk + ' <b><i>(Coret Yang Tidak Perlu)</i></b>')}${idRow('TANGGAL UJIAN', esc(tglPanjang(m.tanggal)))}</table>
    <h4>PENGUKURAN TES KESAMAPTAAN "A"</h4>
    <table class="hs">${head('JARAK CAPAI<br><small>(PUTARAN + KELEBIHAN JARAK)</small>')}
      <tr><td>1</td><td class="l">LARI ( 12 MENIT )</td><td class="r">${jarak} Meter</td>${nv(h.nA)}${tdPes}${sel('A')}<td>${ket(h.nA)}</td></tr></table>
    <h4>PENGUKURAN TES KESAMAPTAAN "B"</h4>
    <table class="hs">${head('JUMLAH')}
      ${bRow(1, 'SIT-UP 1 MENIT', p.sitUp, 'Kali', h.nSit, 'B2')}${bRow(2, 'PUSH-UP 1 MENIT', p.pushUp, 'Kali', h.nPush, 'B1')}${bRow(3, 'SHUTTLE-RUN<br><b>* 3 KALI PUTARAN</b>', p.shuttle, 'Detik', h.nShuttle, 'B3', 2)}</table>
    <div class="sumr">Nilai B (rata-rata): <b>${val(h.rataB, 2) || '–'}</b> · NKA: <b>${val(h.nka, 2) || '–'}</b> · Huruf: <b>${esc(h.huruf || '–')}</b>${h.angka === null ? '' : ` (${fmt(h.angka, 2)})`} · Keterangan: <b>${esc(h.keterangan)}</b></div>
    <div class="ttd">${esc((m.kota || 'Madiun').toUpperCase())}, ${esc(tglPanjang(m.tanggal).toUpperCase() || DOTS)}<br>KOORDINATOR TES KESAMAPTAAN<div class="sp">${ttdKoorHtml(o)}</div>${esc(m.koordinator || DOTS)}<br>NIP. ${esc(m.nip || DOTS)}</div>
    ${o.arsip ? '<div class="footimg bgimg" role="img" aria-label="PPI Madiun bebas dari gratifikasi"></div>' : `<img class="footimg" src="${assetUrl('assets/footer.png')}" alt="PPI Madiun bebas dari gratifikasi">`}
  </div>`;
}
const waktuPanjang = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function renderGerbang() {
  const m = meta();
  const semuaP = semua();
  const lengkap = semuaP.filter((p) => G.hitung(p).nka !== null).length;
  const ttd = semuaP.filter((p) => p.adaTtdPeserta === 'ya').length;
  const progres = `<p class="note" style="margin:0 0 10px">${semuaP.length} peserta · ${lengkap} nilai lengkap · ${ttd} sudah TTD peserta</p>`;
  $('#lb-gerbang').innerHTML = m.selesai
    ? `<h3>Kegiatan selesai</h3><p class="note" style="margin:0 0 6px">Dinyatakan selesai ${esc(waktuPanjang(m.selesai))}. Input testor dikunci; lembar di bawah dibuat dari data akhir.</p>${progres}<button type="button" data-selesai="0">Buka kembali kegiatan</button>`
    : `<h3>Lembar dibuat setelah kegiatan selesai</h3><p class="note" style="margin:0 0 6px">Selama tes berlangsung lembar belum dibuat agar aplikasi tetap ringan. Setelah semua pos selesai, nyatakan kegiatan selesai: input testor dikunci, lalu lembar seluruh peserta bisa dicetak dan diekspor.</p>${progres}<button type="button" class="primary" data-selesai="1">Nyatakan kegiatan selesai</button>`;
}
function renderLembar() {
  const box = $('#lembar-list');
  const selesai = Boolean(meta().selesai);
  $('#lb-aksi').hidden = !selesai;
  $('#lb-ket').hidden = !selesai;
  if (noKegiatan() || !S.peserta.size) { $('#lb-gerbang').hidden = true; box.innerHTML = loadingOr(emptyState()); S.keys.lb = ''; return; }
  $('#lb-gerbang').hidden = false;
  renderGerbang();
  if (!selesai) { box.innerHTML = ''; S.keys.lb = ''; return; }
  const rows = filtered(false);
  const sig = [S.kid, meta().selesai, S.tugas.length, S.ttdPeserta.size, ttdKoordinator().length, meta().koordinator, rows.map((p) => p.id + ':' + p.updatedAt).join(',')].join('|');
  if (S.keys.lb === sig) return;
  S.keys.lb = sig;
  box.innerHTML = rows.map((p) => `<div>${sheetHtml(p)}<div class="row" style="margin-top:8px"><button type="button" data-sheet="${esc(p.id)}">Cetak lembar ini</button></div></div>`).join('') || '<p class="note">Tidak ada peserta yang cocok dengan filter.</p>';
}
async function onSelesaiKlik(e) {
  const b = e.target.closest('button[data-selesai]');
  if (!b) return;
  const selesai = b.dataset.selesai === '1';
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1';
    b.textContent = selesai ? 'Yakin? Input testor akan dikunci' : 'Yakin? Testor bisa mengisi lagi';
    setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; renderGerbang(); } }, 5000);
    return;
  }
  b.disabled = true;
  try {
    const k = await Api.call('kegiatan.selesai', { pin: pin(), kegiatanId: S.kid, selesai });
    S.kegiatan.set(k.id, k);
    S.keys.lb = '';
    renderMeta();
    if (selesai) await Promise.all([loadTugas(true), loadTtdPeserta()]);
    renderLembar();
  } catch (err) { showError(err); b.disabled = false; }
}
async function loadTtdPeserta() {
  if (!isAdmin() || noKegiatan()) return false;
  try {
    const list = await Api.call('peserta.ttdAmbil', { pin: pin(), kegiatanId: S.kid });
    S.ttdPeserta = new Map(list.map((x) => [x.pesertaId, x.ttd]));
    return true;
  } catch (e) { showError(e); return false; }
}
async function dataUri(path) {
  const blob = await (await fetch(path)).blob();
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
function lembarDokumen(rows, judul, tambahanCss, o) {
  const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; } }).filter((t) => t.startsWith('.sheet')).join('\n');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(judul)}</title><style>
    @page{size:A4;margin:12mm 14mm}body{margin:0;background:#fff}table{border-collapse:collapse}
    ${css}
    .sheet{border:0;border-radius:0;padding:0;height:272mm;break-after:page;page-break-after:always;overflow:hidden}
    .sheet:last-child{break-after:auto;page-break-after:auto}
    .kopimg,.footimg,.ttdimg,.bgimg{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .bgimg{background-repeat:no-repeat;background-position:center;background-size:contain}
    .sheet div.ttdimg{height:30px;width:100%}
    ${tambahanCss || ''}
    @media screen{body{background:#e9e9e9}.sheet{width:182mm;margin:16px auto;padding:12mm 14mm;height:auto;min-height:297mm;box-sizing:content-box;background:#fff}}
  </style></head><body>${rows.map((p) => sheetHtml(p, o)).join('')}`;
}
async function printSheets(rows) {
  if (!rows.length) return;
  await Promise.all([loadTugas(true), loadTtdPeserta(), loadTtdKoor(true)]);
  const doc = lembarDokumen(rows, 'Lembar Tes Kesamaptaan', '', {}) + '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>';
  const w = window.open('', '_blank');
  if (!w) { showBanner('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.'); return; }
  w.document.open();
  w.document.write(doc);
  w.document.close();
}
/** Arsip unit: satu file HTML berisi lembar seluruh peserta kegiatan, semua gambar disematkan. */
async function exportArsip() {
  const btn = $('#lb-arsip');
  const teks = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Menyiapkan arsip…';
  try {
    await Promise.all([loadTugas(true), loadTtdPeserta(), loadTtdKoor(true)]);
    const rows = semua();
    if (!rows.length) { $('#lb-msg').textContent = 'Belum ada peserta.'; return; }
    const [kop, foot] = await Promise.all([dataUri('assets/kop.png'), dataUri('assets/footer.png')]);
    const ttCss = S.tugas.filter((t) => okTtd(t.ttd)).map((t) => `.tt-${t.id}{background-image:url(${t.ttd})}`).join('\n');
    const kr = ttdKoordinator();
    const css = `.kopimg.bgimg{aspect-ratio:1260/295;width:100%;background-image:url(${kop})}\n.footimg.bgimg{aspect-ratio:1205/148;width:100%;margin-top:auto;background-image:url(${foot})}\n${ttCss}${kr ? `\n.ttkr{background-image:url(${kr})}` : ''}`;
    const m = meta();
    const doc = lembarDokumen(rows, `Arsip Lembar Tes Kesamaptaan · ${m.periode || ''}`, css, { arsip: true }) + '</body></html>';
    const slug = String(m.periode || 'kegiatan').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    saveBlob(`arsip-lembar-${slug}${m.tanggal ? '-' + m.tanggal : ''}.html`, new Blob([doc], { type: 'text/html' }));
    const ttd = rows.filter((p) => okTtd(S.ttdPeserta.get(p.id))).length;
    $('#lb-msg').textContent = `${rows.length} lembar diekspor (${ttd} dengan TTD peserta). Buka file di browser untuk mencetak atau menyimpan sebagai PDF.`;
  } catch (e) { showError(e); }
  finally { btn.disabled = false; btn.textContent = teks; }
}

/* ---------- database taruna ---------- */
async function loadMaster() {
  if (S.master || !isAdmin()) return;
  try {
    S.master = await Api.call('taruna.list', { pin: pin() });
  } catch (e) {
    $('#m-info').textContent = 'Database taruna tidak dapat dimuat: ' + e.message;
    return;
  }
  if (!S.master.length) { $('#m-info').textContent = 'Sheet "Taruna" masih kosong. Tempel data dari Excel database taruna ke sheet tersebut (baris pertama = judul kolom).'; return; }
  fillSelect($('#t-tingkat'), uniq(S.master.map(tingkatLabel)), 'Semua tingkat');
  fillSelect($('#t-prodi'), uniq(S.master.map((t) => t.prodi)).sort(bandingProdiKeg), 'Semua prodi');
  renderMaster();
}
const tingkatLabel = (t) => (t.tingkat === null || t.tingkat === undefined || t.tingkat === '' ? '' : 'Tingkat ' + t.tingkat);
function masterFiltered() {
  const tk = $('#t-tingkat').value; const pr = $('#t-prodi').value; const jk = $('#t-jk').value; const q = $('#t-q').value.trim().toLowerCase();
  return (S.master || []).filter((t) => (!tk || tingkatLabel(t) === tk) && (!pr || t.prodi === pr) && (!jk || t.jk === jk) && (!q || t.nama.toLowerCase().includes(q) || t.nit.includes(q))).sort(byProdiNama);
}
function renderMaster() {
  if (!S.master || !S.master.length) return;
  const inKeg = new Set(semua().map((p) => String(p.nit || '')));
  const rows = masterFiltered();
  const free = rows.filter((t) => !inKeg.has(t.nit));
  [...S.picked].forEach((nit) => { if (inKeg.has(nit)) S.picked.delete(nit); });
  const allOn = free.length > 0 && free.every((t) => S.picked.has(t.nit));
  $('#m-info').textContent = `${S.master.length} taruna aktif (status Aktif saja). ${S.peserta.size ? `${S.peserta.size} sudah menjadi peserta kegiatan ini.` : ''}`;
  $('#t-list').innerHTML = `<table><thead><tr><th><input type="checkbox" id="t-all" aria-label="Pilih semua yang tampil" ${allOn ? 'checked' : ''} ${free.length ? '' : 'disabled'}></th><th>Nama</th><th>NIT</th><th>JK</th><th>Prodi</th><th>Tingkat</th><th>Angkatan</th></tr></thead><tbody>` +
    (rows.map((t) => {
      const taken = inKeg.has(t.nit);
      return `<tr class="${taken ? 'taken' : ''}"><td><input type="checkbox" data-nit="${esc(t.nit)}" ${taken || S.picked.has(t.nit) ? 'checked' : ''} ${taken ? 'disabled' : ''} aria-label="Pilih ${esc(t.nama)}"></td><td class="name">${esc(t.nama)}${taken ? ' <small>(sudah peserta)</small>' : ''}</td><td>${esc(t.nit)}</td><td>${esc(t.jk)}</td><td>${esc(t.prodi)}</td><td>${esc(t.tingkat ?? '')}</td><td>${esc(t.angkatan)}</td></tr>`;
    }).join('') || '<tr><td colspan="7" class="note">Tidak ada taruna yang cocok.</td></tr>') + '</tbody></table>';
  const n = S.picked.size;
  $('#t-add').disabled = !n || noKegiatan();
  $('#t-add').textContent = n ? `Tambahkan ${n} taruna ke kegiatan` : 'Tambahkan ke kegiatan';
}
function onMasterClick(e) {
  const box = e.target.closest('input[type=checkbox]');
  if (!box) return;
  if (box.id === 't-all') {
    const inKeg = new Set(semua().map((p) => String(p.nit || '')));
    masterFiltered().filter((t) => !inKeg.has(t.nit)).forEach((t) => (box.checked ? S.picked.add(t.nit) : S.picked.delete(t.nit)));
  } else if (box.checked) S.picked.add(box.dataset.nit);
  else S.picked.delete(box.dataset.nit);
  renderMaster();
}
async function onAddMaster() {
  if (noKegiatan()) return;
  const byNit = new Map(S.master.map((t) => [t.nit, t]));
  const items = [...S.picked].map((nit) => byNit.get(nit)).filter(Boolean)
    .map((t) => ({ nama: t.nama, nit: t.nit, jk: t.jk, prodi: t.prodi, angkatan: t.angkatan, tingkat: t.tingkat }));
  const btn = $('#t-add');
  btn.disabled = true;
  let done = 0;
  try {
    for (const part of chunks(items, BULK_CHUNK)) {
      const res = await Api.call('peserta.add', { pin: pin(), kegiatanId: S.kid, rows: part });
      res.added.forEach((p) => S.peserta.set(p.id, p));
      done += part.length;
      $('#t-msg').textContent = `Menambahkan ${done}/${items.length}…`;
    }
    S.picked.clear();
    $('#t-msg').textContent = `${items.length} taruna ditambahkan. Lanjut bagi nomor dada di sebelah kanan.`;
  } catch (e) { $('#t-msg').textContent = `Terhenti setelah ${done} taruna.`; showError(e); }
  refreshNow();
  onData();
}

/* ---------- nomor dada ---------- */
const URUT = {
  prodi: byProdiNama,
  tingkat: (a, b) => natural(a.tingkat, b.tingkat) || byProdiNama(a, b),
  jk: (a, b) => natural(a.jk, b.jk) || byProdiNama(a, b),
  nama: (a, b) => natural(a.nama, b.nama),
};
const maxNo = () => { const v = parseNum($('#d-max').value, true); return v.ok && v.v ? v.v : 50; };
const STATUS_ROMPI = ['Tersedia', 'Rusak', 'Hilang'];
const adaInventaris = () => Boolean(S.rompi && S.rompi.length);
/** Nomor rompi berstatus Tersedia per warna, untuk pembagian otomatis. */
function stokTersedia() {
  return Object.fromEntries(G.WARNA_DADA.map((w) => [w, (S.rompi || []).filter((r) => r.warna === w && r.status === 'Tersedia').map((r) => r.nomor)]));
}
function rencanaDada(ids) {
  return adaInventaris() ? G.aturDadaStok(ids, stokTersedia()) : G.aturDada(ids, maxNo());
}
async function loadRompi(paksa) {
  if (!isAdmin() || (!paksa && S.rompi)) return false;
  try { S.rompi = await Api.call('rompi.list', { pin: pin() }); return true; }
  catch (e) { $('#rompi-info').textContent = 'Inventaris tidak dapat dimuat: ' + e.message; return false; }
}
function renderRompi() {
  const ada = adaInventaris();
  $('#d-max-wrap').hidden = ada;
  if (!S.rompi) { $('#rompi-info').textContent = 'Memuat…'; return; }
  const dipakai = new Map(semua().filter((p) => p.warna && p.noDada).map((p) => [p.warna + '#' + Number(p.noDada), p]));
  const per = (w, st) => S.rompi.filter((r) => r.warna === w && (!st || r.status === st));
  $('#rompi-info').textContent = ada ? `${S.rompi.filter((r) => r.status === 'Tersedia').length} rompi tersedia` : '';
  $('#rompi-ringkas').innerHTML = ada ? `<table><thead><tr><th>Warna</th><th class="n">Tersedia</th><th class="n">Rusak/hilang</th><th class="n">Dipakai kegiatan ini</th><th>Nomor</th></tr></thead><tbody>` +
    G.WARNA_DADA.map((w) => {
      const nos = per(w, 'Tersedia').map((r) => r.nomor);
      const rentang = nos.length ? `${Math.min(...nos)}–${Math.max(...nos)}` : '–';
      const pakai = [...dipakai.keys()].filter((k) => k.startsWith(w + '#')).length;
      return `<tr><td><span class="bib" style="${bibStyle(w)}">${esc(w.split(' ').map((x) => x[0]).join(''))}</span> ${esc(w)}</td><td class="n">${nos.length}</td><td class="n">${per(w).length - nos.length}</td><td class="n">${pakai}</td><td>${rentang}</td></tr>`;
    }).join('') + '</tbody></table>'
    : '<p class="note" style="margin:0">Belum ada inventaris. Isi inventaris standar di bawah (bisa diubah per nomor), atau ketik langsung di sheet <b>Rompi</b>: kolom Warna, Nomor, Status (Tersedia/Rusak/Hilang), Catatan.</p>';
  const w = $('#rompi-warna').value || G.WARNA_DADA[0];
  $('#rompi-grid').innerHTML = per(w).map((r) => {
    const p = dipakai.get(w + '#' + r.nomor);
    const judul = `${w} ${r.nomor}: ${r.status}${r.catatan ? ' (' + r.catatan + ')' : ''}${p ? ' · dipakai ' + p.nama + ' (gel. ' + (p.gelombang || '–') + ')' : ''}`;
    return `<button type="button" class="rp ${r.status.toLowerCase()}${p ? ' pakai' : ''}" data-no="${r.nomor}" title="${esc(judul)}" aria-label="${esc(judul)}">${r.nomor}</button>`;
  }).join('') || '<p class="note" style="margin:0">Belum ada rompi warna ini.</p>';
}
async function simpanRompi(rows, pesan) {
  try {
    S.rompi = await Api.call('rompi.simpan', { pin: pin(), rows });
    $('#rompi-msg').textContent = pesan;
  } catch (e) { $('#rompi-msg').textContent = e.message; }
  renderRompi();
  renderVests();
}
async function onRompiIsi() {
  const v = parseNum($('#rompi-max').value, true);
  if (!v.ok || !v.v) { $('#rompi-msg').textContent = 'Isi nomor terbesar, misalnya 60.'; return; }
  const btn = $('#rompi-isi');
  btn.disabled = true;
  try {
    S.rompi = await Api.call('rompi.isi', { pin: pin(), maxNo: v.v });
    $('#rompi-msg').textContent = `Inventaris dilengkapi sampai nomor ${v.v} untuk 5 warna. Rompi yang sudah tercatat tidak diubah.`;
  } catch (e) { $('#rompi-msg').textContent = e.message; }
  btn.disabled = false;
  renderRompi();
  renderVests();
}
function onRompiKlik(e) {
  const b = e.target.closest('button[data-no]');
  if (!b) return;
  const w = $('#rompi-warna').value;
  const r = S.rompi.find((x) => x.warna === w && x.nomor === Number(b.dataset.no));
  const next = STATUS_ROMPI[(STATUS_ROMPI.indexOf(r.status) + 1) % STATUS_ROMPI.length];
  b.disabled = true;
  simpanRompi([{ ...r, status: next }], `${w} ${r.nomor} sekarang ${next}.`);
}
function onRompiTambah(e) {
  e.preventDefault();
  const w = $('#rompi-warna').value;
  const v = parseNum($('#rompi-no').value, true);
  if (!v.ok || !v.v) { $('#rompi-msg').textContent = 'Isi nomor rompi.'; return; }
  if (S.rompi.some((x) => x.warna === w && x.nomor === v.v)) { $('#rompi-msg').textContent = `${w} ${v.v} sudah ada di inventaris.`; return; }
  $('#rompi-no').value = '';
  simpanRompi([{ warna: w, nomor: v.v, status: 'Tersedia', catatan: '' }], `${w} ${v.v} ditambahkan sebagai rompi cadangan.`);
}
function renderVests() {
  renderUrutProdi();
  const n = S.peserta.size;
  const max = maxNo();
  const kap = adaInventaris() ? S.rompi.filter((r) => r.status === 'Tersedia').length : G.kapasitasRompi(max);
  let contoh = [];
  let gagal = '';
  try { contoh = kap ? rencanaDada(Array.from({ length: n && n <= kap ? n : Math.min(kap, 100) }, (_, i) => i)) : []; }
  catch (e) { gagal = e.message; }
  const baris = (g) => {
    const list = contoh.filter((x) => x.gelombang === g);
    if (!list.length) return '';
    return `<div class="vests"><span class="note" style="margin:0;align-self:center;width:6.5em">Gelombang ${g}</span>` + G.WARNA_DADA.map((w) => {
      const nos = list.filter((x) => x.warna === w).map((x) => Number(x.noDada)).sort((a, b) => a - b);
      if (!nos.length) return '';
      const urut = nos[nos.length - 1] - nos[0] + 1 === nos.length;
      const teks = urut ? `${nos[0]}–${nos[nos.length - 1]}` : nos.join(',');
      return `<span class="bib vest" style="${bibStyle(w)}" title="${esc(w)}: ${nos.length} orang">${teks}</span>`;
    }).join('') + '</div>';
  };
  const sumber = adaInventaris() ? 'Inventaris rompi' : 'Stok ini';
  const info = gagal ? `<b style="color:var(--red)">${esc(gagal)}</b>`
    : !kap ? '<b style="color:var(--red)">Minimal nomor 1–50 per warna untuk satu gelombang.</b>'
      : `${sumber} cukup untuk ${adaInventaris() ? kap : kap + ' peserta (' + kap / G.PER_GELOMBANG + ' gelombang)'}${adaInventaris() ? ' peserta' : ''}.${n ? ` Kegiatan ini: ${n} peserta = ${Math.ceil(n / G.PER_GELOMBANG)} gelombang.` : ''}${n > kap ? ' <b style="color:var(--red)">Rompi tidak cukup.</b>' : ''}`;
  $('#vests').innerHTML = `<div style="display:grid;gap:2px;width:100%">${baris('1')}${baris('2')}<p class="note" style="margin:6px 0 0">${info}</p></div>`;
}
async function onAturDada() {
  if (!S.peserta.size) return;
  const btn = $('#d-go');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = `Yakin? Nomor dada ${S.peserta.size} peserta akan diganti`;
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Bagi nomor dada'; }, 5000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Bagi nomor dada';
  const list = semua().sort(URUT[$('#d-urut').value]);
  let rencana;
  try { rencana = rencanaDada(list.map((p) => p.id)); } catch (err) { $('#d-msg').textContent = err.message; return; }
  btn.disabled = true;
  const plan = rencana.filter((a) => { const p = effective(a.id); return p.gelombang !== a.gelombang || p.warna !== a.warna || String(p.noDada) !== a.noDada; });
  let done = 0;
  try {
    if (!adaInventaris() && Number(meta().maxNo) !== maxNo()) await saveKegiatanPatch({ maxNo: maxNo() });
    for (const part of chunks(plan, BULK_CHUNK)) {
      const res = await Api.call('peserta.updateMany', { pin: pin(), kegiatanId: S.kid, updates: part.map((a) => ({ id: a.id, patch: { gelombang: a.gelombang, warna: a.warna, noDada: a.noDada } })) });
      res.forEach((r) => S.peserta.set(r.peserta.id, r.peserta));
      done += part.length;
      $('#d-msg').textContent = `Menyimpan ${done}/${plan.length}…`;
    }
    $('#d-msg').textContent = `Selesai: ${list.length} peserta dalam ${Math.ceil(list.length / G.PER_GELOMBANG)} gelombang.`;
  } catch (e) { $('#d-msg').textContent = 'Terhenti sebagian.'; showError(e); }
  btn.disabled = false;
  onData();
}

/* ---------- urutan prodi untuk pembagian gelombang ---------- */
function perkiraanGelombang() {
  const list = semua().sort(URUT[$('#d-urut').value] || URUT.prodi);
  if (!list.length) return '';
  const baris = [];
  for (let i = 0; i < list.length; i += G.PER_GELOMBANG) {
    const hit = new Map();
    list.slice(i, i + G.PER_GELOMBANG).forEach((p) => { const k = G.kodeProdi(p.prodi) || p.prodi || '–'; hit.set(k, (hit.get(k) || 0) + 1); });
    baris.push(`<li>Gelombang ${i / G.PER_GELOMBANG + 1}: ${[...hit].map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</li>`);
  }
  return `<p class="note" style="margin:8px 0 2px">Perkiraan isi gelombang dengan urutan ini:</p><ul class="perkiraan">${baris.join('')}</ul>`;
}
function renderUrutProdi() {
  const el = $('#d-prodi');
  if (!el) return;
  if (noKegiatan()) { el.innerHTML = ''; return; }
  const urut = urutProdiKeg();
  const lain = semua().some((p) => !G.kodeProdi(p.prodi));
  el.innerHTML = `<p class="lbl">Urutan prodi untuk pembagian gelombang</p><div class="prodi-urut">` +
    urut.map((k, i) => `<span class="prodi-item"><b>${i + 1}</b> ${esc(k)}<button type="button" data-geser="${esc(k)}" data-arah="-1" ${i === 0 ? 'disabled' : ''} aria-label="Naikkan ${esc(k)}">↑</button><button type="button" data-geser="${esc(k)}" data-arah="1" ${i === urut.length - 1 ? 'disabled' : ''} aria-label="Turunkan ${esc(k)}">↓</button></span>`).join('') +
    `</div>${lain ? '<p class="note" style="margin:4px 0 0">Prodi lain menyusul setelah urutan ini.</p>' : ''}` +
    `<div class="row" style="margin-top:6px"><button type="button" id="d-prodi-baku" ${meta().urutProdi ? '' : 'disabled'}>Kembalikan urutan baku</button><span class="note" id="d-prodi-msg" style="margin:0"></span></div>` +
    perkiraanGelombang();
}
async function simpanUrutProdi(teks) {
  $('#d-prodi-msg').textContent = 'Menyimpan…';
  try {
    await saveKegiatanPatch({ urutProdi: teks });
    onData();
    renderUrutProdi();
    $('#d-prodi-msg').textContent = 'Urutan tersimpan. Tekan "Bagi nomor dada" untuk menerapkannya.';
  } catch (e) { $('#d-prodi-msg').textContent = ''; showError(e); }
}
function geserProdi(kode, arah) {
  const urut = urutProdiKeg();
  const i = urut.indexOf(kode);
  const j = i + arah;
  if (i < 0 || j < 0 || j >= urut.length) return;
  const baru = [...urut];
  [baru[i], baru[j]] = [baru[j], baru[i]];
  simpanUrutProdi(baru.join(','));
}

/* ---------- susun kelompok (gelombang + warna) ---------- */
const labelPeserta = (p) => `${p.nama} · ${p.nit || p.id.slice(0, 6)}`;
const nomorSama = (a, b) => String(a || '').replace(/^0+(?=\d)/, '') === String(b || '').replace(/^0+(?=\d)/, '');
function renderKelompok() {
  const gel = $('#klp-gel').value.trim();
  const warna = $('#klp-warna').value;
  const semuaP = semua();
  const anggota = semuaP.filter((p) => String(p.gelombang || '') === gel && p.warna === warna)
    .sort((a, b) => natural(a.noDada, b.noDada) || natural(a.nama, b.nama));
  const ganda = new Set([...G.duplikatDada(semuaP), ...G.nomorGandaGelombang(semuaP)]);
  $('#klp-list').innerHTML = `<p class="note" style="margin:0 0 6px">Gelombang ${esc(gel || '–')} · ${esc(warna)}: <b>${anggota.length} orang</b></p>` +
    (anggota.length ? `<table><thead><tr><th>Dada</th><th>Nama</th><th>Prodi</th><th></th></tr></thead><tbody>` +
      anggota.map((p) => `<tr data-id="${esc(p.id)}" class="${ganda.has(p.id) ? 'dup' : ''}"><td>${bib(p)}</td><td class="name">${esc(p.nama)}</td><td>${esc(p.prodi || '')}</td>
        <td><button type="button" class="danger" data-keluar>Keluarkan</button></td></tr>`).join('') + '</tbody></table>' : '');
  $('#klp-opsi').innerHTML = semuaP.filter((p) => !(String(p.gelombang || '') === gel && p.warna === warna))
    .map((p) => `<option value="${esc(labelPeserta(p))}">${esc(p.gelombang ? `Gel. ${p.gelombang} ${p.warna} ${p.noDada}` : 'belum berkelompok')}</option>`).join('');
}
async function simpanKelompok(id, patch) {
  const res = await Api.call('peserta.updateMany', { pin: pin(), kegiatanId: S.kid, updates: [{ id, patch }] });
  S.peserta.set(id, res[0].peserta);
  S.localAt.set(id, res[0].peserta.updatedAt || Date.now());
  onData();
}
async function onKelompokTambah(e) {
  e.preventDefault();
  const gel = $('#klp-gel').value.trim();
  const warna = $('#klp-warna').value;
  const no = $('#klp-no').value.trim();
  const msg = $('#klp-msg');
  const p = semua().find((x) => labelPeserta(x) === $('#klp-nama').value.trim());
  if (!gel || !warna) { msg.textContent = 'Isi gelombang dan warna kelompok dulu.'; return; }
  if (!p) { msg.textContent = 'Pilih peserta dari daftar saran (ketik nama atau NIT).'; return; }
  if (!/^\d+$/.test(no)) { msg.textContent = 'Isi nomor dada (angka).'; return; }
  const lain = semua().filter((x) => x.id !== p.id);
  const bentrokGel = lain.find((x) => String(x.gelombang || '') === gel && nomorSama(x.noDada, no));
  if (bentrokGel) { msg.textContent = `Nomor ${no} sudah dipakai ${bentrokGel.nama} (${bentrokGel.warna}) di gelombang ${gel}.`; return; }
  if (adaInventaris()) {
    const r = S.rompi.find((x) => x.warna === warna && nomorSama(x.nomor, no));
    if (!r) { msg.textContent = `Rompi ${warna} ${no} belum ada di inventaris. Tambahkan dulu sebagai rompi cadangan.`; return; }
    if (r.status !== 'Tersedia') { msg.textContent = `Rompi ${warna} ${no} berstatus ${r.status}.`; return; }
  }
  const bentrokRompi = lain.find((x) => x.warna === warna && nomorSama(x.noDada, no));
  if (bentrokRompi) { msg.textContent = `Rompi ${warna} ${no} sudah dipakai ${bentrokRompi.nama} (gelombang ${bentrokRompi.gelombang}).`; return; }
  const asal = p.gelombang ? ` (dipindah dari gelombang ${p.gelombang} ${p.warna} ${p.noDada})` : '';
  $('#klp-go').disabled = true;
  try {
    await simpanKelompok(p.id, { gelombang: gel, warna, noDada: no });
    msg.textContent = `${p.nama} masuk kelompok ${warna} gelombang ${gel} dengan nomor ${no}${asal}.`;
    $('#klp-nama').value = '';
    $('#klp-no').value = '';
  } catch (err) { showError(err); }
  finally { $('#klp-go').disabled = false; }
}
async function onKelompokKlik(e) {
  const b = e.target.closest('button[data-keluar]');
  if (!b) return;
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1'; b.textContent = 'Yakin?';
    setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Keluarkan'; }, 4000);
    return;
  }
  b.disabled = true;
  try { await simpanKelompok(b.closest('tr').dataset.id, { gelombang: '', warna: '', noDada: '' }); }
  catch (err) { showError(err); b.disabled = false; }
}

/* ---------- peserta manual + daftar ---------- */
const P_FIELDS = ['nama', 'nit', 'jk', 'prodi', 'angkatan', 'usia', 'gelombang', 'warna', 'noDada', 'noFormulir', 'tensi', 'izin'];
function renderPesertaList() {
  const rows = semua();
  const rompi = G.duplikatDada(rows);
  const nomor = G.nomorGandaGelombang(rows);
  const dup = new Set([...rompi, ...nomor]);
  $('#p-count').textContent = `(${rows.length})`;
  $('#p-dup').hidden = !dup.size;
  $('#p-dup').innerHTML = dup.size ? `<b style="color:var(--red)">${[rompi.size ? `${rompi.size} peserta memakai rompi (warna + nomor) yang sama` : '', nomor.size ? `${nomor.size} peserta memakai nomor dada yang sama dalam satu gelombang` : ''].filter(Boolean).join('; ')}.</b> Baris merah di bawah perlu diperbaiki.` : '';
  renderVests();
  renderKelompok();
  if (!rows.length) { $('#p-list').innerHTML = `<p class="note">${noKegiatan() ? 'Buat atau pilih kegiatan dulu.' : 'Belum ada peserta.'}</p>`; S.keys.p = ''; return; }
  const byName = [...rows].sort(byProdiNama);
  const izin = { ya: 'Diizinkan', tidak: 'Tidak diizinkan', '': '–' };
  const sig = S.kid + '|' + byName.map((p) => [p.id, p.nama, p.nit, p.jk, p.prodi, p.tensi, p.izin].join('~')).join('|');
  if (S.keys.p !== sig) {
    const warnaOpt = ['', ...G.WARNA_DADA].map((w) => `<option value="${esc(w)}">${esc(w || '–')}</option>`).join('');
    $('#p-list').innerHTML = `<table><thead><tr><th>Gel.</th><th>Warna</th><th>No. dada</th><th>Nama</th><th>NIT</th><th>JK</th><th>Prodi</th><th>Tensi</th><th>Medis</th><th></th></tr></thead><tbody>` +
      byName.map((p) => `<tr data-id="${esc(p.id)}"><td><input data-q="gelombang" style="width:58px" inputmode="numeric" aria-label="Gelombang ${esc(p.nama)}"></td>
        <td><select data-q="warna" aria-label="Warna dada ${esc(p.nama)}">${warnaOpt}</select></td><td><input data-q="noDada" style="width:70px" inputmode="numeric" aria-label="Nomor dada ${esc(p.nama)}"></td>
        <td class="name">${esc(p.nama)}</td><td>${esc(p.nit || '')}</td><td>${esc(p.jk || '')}</td><td>${esc(p.prodi || '')}</td><td>${esc(p.tensi || '')}</td><td>${esc(izin[p.izin || ''])}</td>
        <td><button type="button" data-act="edit">Ubah</button> <button type="button" class="danger" data-act="del">Hapus</button></td></tr>`).join('') + '</tbody></table>';
    S.keys.p = sig;
  }
  $$('#p-list tr[data-id]').forEach((tr) => {
    const p = effective(tr.dataset.id);
    tr.classList.toggle('dup', dup.has(p.id));
    $$('[data-q]', tr).forEach((el) => { if (el !== document.activeElement) el.value = p[el.dataset.q] ?? ''; });
    const sel = $('select[data-q=warna]', tr);
    const c = WARNA[p.warna];
    sel.style.background = c ? c[0] : '';
    sel.style.color = c ? c[1] : '';
  });
}
function onQuickEdit(e) {
  const el = e.target.closest('[data-q]');
  if (!el) return;
  queue(el.closest('tr').dataset.id, el.dataset.q, el.value.trim());
  renderPesertaList();
}
function readForm() {
  const o = Object.fromEntries(P_FIELDS.map((k) => [k, $('#p-' + k).value.trim()]));
  return { ...o, nama: o.nama.toUpperCase(), usia: parseNum(o.usia, true).v ?? null };
}
function fillForm(p) {
  P_FIELDS.forEach((k) => { $('#p-' + k).value = p ? (p[k] ?? '') : ({ jk: 'L', warna: G.WARNA_DADA[0] }[k] || ''); });
  S.editId = p ? p.id : null;
  $('#form-title').textContent = p ? 'Ubah peserta' : 'Tambah peserta';
  $('#p-cancel').hidden = !p;
}
async function onSubmitPeserta(e) {
  e.preventDefault();
  if (noKegiatan()) return;
  const data = readForm();
  if (!data.nama) return;
  $('#p-save').disabled = true;
  try {
    if (S.editId) {
      const res = await Api.call('peserta.updateMany', { pin: pin(), kegiatanId: S.kid, updates: [{ id: S.editId, patch: data }] });
      S.peserta.set(S.editId, res[0].peserta);
    } else {
      const res = await Api.call('peserta.add', { pin: pin(), kegiatanId: S.kid, rows: [data] });
      if (!res.added.length) { $('#p-msg').textContent = 'NIT ini sudah terdaftar di kegiatan ini.'; return; }
      res.added.forEach((p) => S.peserta.set(p.id, p));
    }
    $('#p-msg').textContent = `${data.nama} tersimpan.`;
    fillForm(null);
    onData();
  } catch (err) { showError(err); }
  finally { $('#p-save').disabled = false; }
}
async function onPesertaListClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.closest('tr').dataset.id;
  if (b.dataset.act === 'edit') { fillForm(effective(id)); $('#v-peserta details').open = true; $('#form-p').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1'; b.textContent = 'Yakin hapus?';
    setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Hapus'; }, 4000);
    return;
  }
  b.disabled = true;
  try {
    await Api.call('peserta.delete', { pin: pin(), kegiatanId: S.kid, ids: [id] });
    S.peserta.delete(id);
    onData();
  } catch (err) { showError(err); b.disabled = false; }
}

/* ---------- kegiatan ---------- */
function renderKegiatanSel() {
  const list = [...S.kegiatan.entries()].sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  $('#k-sel').innerHTML = list.length ? list.map(([id, k]) => `<option value="${esc(id)}">${esc(k.periode || 'Tanpa nama')}${k.tanggal ? ' · ' + esc(tglPanjang(k.tanggal)) : ''}</option>`).join('') : '<option value="">Belum ada kegiatan</option>';
  $('#k-sel').value = S.kid || '';
  $('#k-sel').disabled = !isAdmin();
}
function pickDefaultKegiatan() {
  if (S.kid && S.kegiatan.has(S.kid)) return;
  const saved = store.get(KID_KEY);
  const newest = [...S.kegiatan.entries()].sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0))[0];
  selectKegiatan(saved && S.kegiatan.has(saved) ? saved : (newest ? newest[0] : null));
}
function selectKegiatan(kid) {
  if (kid === S.kid && kid) return;
  S.kid = kid;
  if (kid) store.set(KID_KEY, kid);
  S.peserta = new Map();
  S.pending = new Map();
  S.v = null;
  S.keys = {};
  S.picked.clear();
  S.tugasKid = null;
  S.loaded = !kid;
  renderKegiatanSel();
  renderMeta();
  onData();
  if (kid) startPolling(poll);
  else clearInterval(S.pollTimer);
}
async function onCreateKegiatan(e) {
  e.preventDefault();
  const periode = $('#k-nama').value.trim();
  if (!periode) return;
  const prev = meta();
  try {
    const k = await Api.call('kegiatan.save', { pin: pin(), kegiatan: { periode, tanggal: $('#k-tanggal').value, koordinator: prev.koordinator || '', nip: prev.nip || '' } });
    S.kegiatan.set(k.id, k);
    $('#k-new').hidden = true;
    $('#k-nama').value = '';
    selectKegiatan(k.id);
  } catch (err) { showError(err); }
}
async function saveKegiatanPatch(patch) {
  const k = await Api.call('kegiatan.save', { pin: pin(), kegiatan: { id: S.kid, ...patch } });
  S.kegiatan.set(k.id, k);
  renderMeta();
  renderKegiatanSel();
  return k;
}
async function onDeleteKegiatan() {
  if (noKegiatan()) return;
  const btn = $('#k-del');
  const nama = meta().periode || 'kegiatan ini';
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    btn.textContent = `Yakin? "${nama}" dan ${S.peserta.size} peserta beserta nilainya dihapus permanen`;
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Hapus kegiatan ini'; }, 6000);
    return;
  }
  btn.dataset.armed = '';
  btn.textContent = 'Hapus kegiatan ini';
  btn.disabled = true;
  try {
    await Api.call('kegiatan.delete', { pin: pin(), kegiatanId: S.kid });
    S.kegiatan.delete(S.kid);
    $('#k-del-msg').textContent = `"${nama}" sudah dihapus.`;
    pickDefaultKegiatan();
    if (!S.kegiatan.size) selectKegiatan(null);
  } catch (err) { showError(err); }
  btn.disabled = false;
}
async function onResetPin() {
  const btn = $('#k-pin-reset');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1'; btn.textContent = 'Yakin? PIN lama langsung tidak berlaku';
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Ganti PIN'; }, 5000);
    return;
  }
  btn.dataset.armed = ''; btn.textContent = 'Ganti PIN';
  try {
    const k = await Api.call('kegiatan.resetPin', { pin: pin(), kegiatanId: S.kid });
    S.kegiatan.set(k.id, k);
    renderMeta();
  } catch (err) { showError(err); }
}
const layarUrl = (kode) => `${location.origin}${location.pathname}?layar=${encodeURIComponent(kode)}`;
function openNewKegiatan() { $('#k-new').hidden = false; $('#k-nama').focus(); }

/* ---------- meta kegiatan ---------- */
function renderMeta() {
  const m = meta();
  $('#meta-line').textContent = [m.periode, tglPanjang(m.tanggal)].filter(Boolean).join(' · ') || 'Garjas A (lari 12 menit) dan Garjas B (push up, sit up, shuttle run)';
  META_KEYS.forEach((k) => { const el = $('#m-' + k); if (document.activeElement !== el) el.value = m[k] || ''; el.disabled = noKegiatan(); });
  if (document.activeElement !== $('#d-max')) $('#d-max').value = m.maxNo || 50;
  $('#k-pin').textContent = m.pinTestor || '–';
  const url = m.kodeLayar ? layarUrl(m.kodeLayar) : '';
  $('#k-layar').textContent = url || '–';
  $('#k-layar-open').href = url || '#';
}
async function saveMeta() {
  if (noKegiatan()) return;
  const patch = Object.fromEntries(META_KEYS.map((k) => [k, $('#m-' + k).value.trim()]));
  try { await saveKegiatanPatch(patch); } catch (e) { showError(e); }
}

/* ---------- norma ---------- */
function renderNorma() {
  $('#tbl-huruf').innerHTML = '<table><thead><tr><th class="n">Puluhan</th><th>Huruf</th><th class="n">Angka</th></tr></thead><tbody>' +
    G.HURUF.map(([min, h, a], i, arr) => `<tr><td class="n">${i === arr.length - 1 ? '≤ 44,99' : `${min} – ${i === 0 ? 100 : fmt(arr[i - 1][0] - 0.01, 2)}`}</td><td><b>${h}</b></td><td class="n">${fmt(a, 2)}</td></tr>`).join('') + '</tbody></table>';
  $('#tbl-norma').innerHTML = `<table><thead><tr class="grp"><th></th><th colspan="2">Lari 12 menit (m)</th><th colspan="2">Push up (jml)</th><th colspan="2">Sit up (jml)</th><th colspan="2">Shuttle run (dtk)</th></tr>
    <tr><th class="n">Nilai</th><th class="n">Taruna</th><th class="n">Taruni</th><th class="n">Taruna</th><th class="n">Taruni</th><th class="n">Taruna</th><th class="n">Taruni</th><th class="n">Taruna</th><th class="n">Taruni</th></tr></thead><tbody>` +
    G.tabelNorma().map((r) => `<tr><td class="n"><b>${r.nilai}</b></td><td class="n">${r.lariL}</td><td class="n">${r.lariP}</td><td class="n">${r.pushL ?? ''}</td><td class="n">${r.pushP ?? ''}</td><td class="n">${r.sitL ?? ''}</td><td class="n">${r.sitP ?? ''}</td><td class="n">${fmt(r.shuttleL, 1)}</td><td class="n">${fmt(r.shuttleP, 1)}</td></tr>`).join('') + '</tbody></table>';
  renderCalc();
}
function renderCalc() {
  const v = (k) => $(`[data-c=${k}]`).value;
  const num = (k) => parseNum(v(k), false).v;
  const lari = num('lari');
  const h = G.hitung({ jk: v('jk'), lariPutaran: lari === null ? null : 0, lariLebih: lari, pushUp: num('push'), sitUp: num('sit'), shuttle: num('shuttle') });
  const item = (label, val, d = 0) => `<div><small class="note">${label}</small><div class="big" style="font-size:32px${typeof val === 'number' && val < 42 && d === 0 ? ';color:var(--red)' : ''}">${val === null ? '–' : fmt(val, d)}</div></div>`;
  $('#calc-out').innerHTML = item('Garjas A', h.nA) + item('Push up', h.nPush) + item('Sit up', h.nSit) + item('Shuttle', h.nShuttle) + item('Rata B', h.rataB, 2) + item('NKA', h.nka, 2) +
    `<div><small class="note">Hasil</small><div class="big" style="font-size:32px">${esc(h.huruf || '–')}</div><span class="chip ${h.status}">${esc(STATUS[h.status][0])}</span></div>`;
}

/* ---------- layar TV (tanpa login) ---------- */
// Kuadran layar TV: urutan kiri atas, kanan atas, kiri bawah, kanan bawah.
const LAYAR_PRODI = [
  { kode: 'TBJP', bg: '#d7141a', fg: '#ffffff' },
  { kode: 'TMP', bg: '#1d5fd1', fg: '#ffffff' },
  { kode: 'TEP', bg: '#ffd200', fg: '#15181c' },
  { kode: 'MTP', bg: '#1d7f46', fg: '#ffffff' },
];
const LAYAR_LAIN = { bg: '#5d6168', fg: '#ffffff' };
const SCROLL_PX_PER_S = 30;
const SCROLL_PAUSE_MS = 4000;
const lastSeen = new Map();
function layarCell(nilai, raw, unit, d = 0) {
  if (nilai === null || nilai === undefined) return '<td class="em">·</td>';
  return `<td class="${nilai < G.BATAS_MATERI ? 'lo' : ''}"><b>${fmt(nilai)}</b><small>${fmt(raw, d)}${unit}</small></td>`;
}
function layarRow(p, firstRender) {
  const h = G.hitung(p);
  const prev = lastSeen.get(p.id);
  const changed = !firstRender && prev !== undefined && prev !== p.updatedAt;
  lastSeen.set(p.id, p.updatedAt);
  const nka = h.nka === null ? '<td class="em">·</td>' : `<td class="nka st-${h.status}"><b>${fmt(h.nka, 1)}</b><small>${esc(h.huruf)} · ${esc(STATUS[h.status][0])}</small></td>`;
  return `<tr class="${changed ? 'flash' : ''}"><td>${bib(p)}</td><td class="nm">${esc(p.nama)}</td>${layarCell(h.nA, h.meter, ' m')}${layarCell(h.nPush, p.pushUp, 'x')}${layarCell(h.nSit, p.sitUp, 'x')}${layarCell(h.nShuttle, p.shuttle, '"', 2)}${nka}</tr>`;
}
function renderLayar() {
  const box = $('#quads');
  const gel = $('#l-gel').value;
  const rows = semua().filter((p) => !gel || String(p.gelombang ?? '') === gel);
  if (!rows.length) {
    box.innerHTML = `<div class="lempty">${S.loaded ? 'Belum ada peserta untuk ditampilkan.' : 'Memuat data…'}</div>`;
    S.keys.l = '';
    return;
  }
  const kodeDikenal = new Set(LAYAR_PRODI.map((q) => q.kode));
  const namaProdi = (kode) => (rows.find((p) => G.kodeProdi(p.prodi) === kode) || { prodi: 'D3 ' + kode }).prodi;
  const lain = [...new Set(rows.filter((p) => !kodeDikenal.has(G.kodeProdi(p.prodi))).map((p) => p.prodi || 'Tanpa prodi'))].sort(natural);
  const quads = [
    ...LAYAR_PRODI.map((q) => ({ ...q, judul: namaProdi(q.kode), ambil: (p) => G.kodeProdi(p.prodi) === q.kode })),
    ...lain.map((pr) => ({ ...LAYAR_LAIN, judul: pr, ambil: (p) => (p.prodi || 'Tanpa prodi') === pr && !kodeDikenal.has(G.kodeProdi(p.prodi)) })),
  ];
  const sig = gel + '|' + quads.map((q) => q.judul).join('|');
  const firstRender = S.keys.l !== sig;
  if (firstRender) {
    const cols = quads.length <= 4 ? 2 : 3;
    box.style.setProperty('--qc', cols);
    box.style.setProperty('--qr', Math.ceil(quads.length / cols));
    box.innerHTML = quads.map((q) => `<div class="quad" style="--q:${q.bg};--qf:${q.fg}"><div class="qh"><b>${esc(q.judul)}</b><span data-qn></span></div>
      <div class="qs"><table><colgroup><col style="width:9%"><col><col style="width:11%"><col style="width:10%"><col style="width:10%"><col style="width:11%"><col style="width:15%"></colgroup>
      <thead><tr><th>Dada</th><th style="text-align:left">Nama</th><th>Lari</th><th>Push up</th><th>Sit up</th><th>Shuttle</th><th>NKA</th></tr></thead><tbody></tbody></table></div></div>`).join('');
    S.keys.l = sig;
  }
  $$('.quad', box).forEach((q, i) => {
    const list = rows.filter(quads[i].ambil);
    const done = list.filter((p) => G.hitung(p).nka !== null).length;
    $('[data-qn]', q).textContent = list.length ? `${list.length} peserta · ${done} lengkap` : 'Tidak ada peserta';
    $('tbody', q).innerHTML = list.map((p) => layarRow(p, firstRender)).join('');
  });
}
function autoScroll(ts) {
  if (S.tab === 'layar') {
    $$('#quads .qs').forEach((el) => {
      const st = el.autoState || (el.autoState = { pos: 0, hold: ts + SCROLL_PAUSE_MS, last: ts, atEnd: false });
      const dt = Math.min(100, ts - st.last);
      st.last = ts;
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 2) { el.scrollTop = 0; st.pos = 0; return; }
      if (ts < st.hold) return;
      if (st.atEnd) { st.atEnd = false; st.pos = 0; el.scrollTop = 0; st.hold = ts + SCROLL_PAUSE_MS; return; }
      st.pos = Math.min(max, st.pos + (SCROLL_PX_PER_S * dt) / 1000);
      el.scrollTop = st.pos;
      if (st.pos >= max) { st.atEnd = true; st.hold = ts + SCROLL_PAUSE_MS; }
    });
  }
  requestAnimationFrame(autoScroll);
}
function tickClock() {
  if (S.tab === 'layar') $('#l-clock').textContent = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
async function pollLayar() {
  if (S.polling) return;
  S.polling = true;
  try {
    const res = await Api.layar(S.layarKode, S.v);
    S.v = res.v;
    $('#layar-keg').textContent = [res.kegiatan.periode, tglPanjang(res.kegiatan.tanggal)].filter(Boolean).join(' · ');
    if (!res.unchanged) { S.peserta = new Map(res.peserta.map((p) => [p.id, p])); refreshFilters(); }
    S.loaded = true;
    showBanner('');
    renderLayar();
  } catch (e) {
    showBanner(e.code === 'auth' ? 'Link layar tidak valid atau kegiatan sudah dihapus. Minta link baru ke admin.' : 'Koneksi ke server terputus. Mencoba lagi otomatis…');
  } finally {
    S.polling = false;
  }
}
function startLayar(kode) {
  S.layarKode = kode;
  S.tab = 'layar';
  document.body.classList.add('kiosk');
  $('#v-layar').hidden = false;
  tickClock();
  renderLayar();
  startPolling(pollLayar);
}

/* ---------- penugasan testor (admin) ---------- */
async function loadPegawai() {
  if (S.pegawai || !isAdmin()) return;
  try { S.pegawai = await Api.call('pegawai.list', { pin: pin() }); }
  catch (e) { $('#pg-info').textContent = 'Daftar pegawai tidak dapat dimuat: ' + e.message; }
}
async function loadTugas(paksa) {
  if (!isAdmin() || noKegiatan() || (!paksa && S.tugasKid === S.kid)) return false;
  const kid = S.kid;
  try { S.tugas = await Api.call('testor.list', { pin: pin(), kegiatanId: kid }); S.tugasKid = kid; return true; }
  catch (e) { showError(e); return false; }
}
function renderTestorTab() {
  drawTestor();
  Promise.all([loadPegawai(), loadTugas(true)]).then(drawTestor);
}
const posChip = (pos) => `<span class="chip pos-chip">${esc(POS[pos] ? POS[pos].label : pos)}</span>`;
function drawTestor() {
  if (noKegiatan()) { $('#ts-list').innerHTML = emptyState(); $('#pg-list').innerHTML = ''; return; }
  const peg = S.pegawai;
  if (!peg) $('#pg-info').textContent = $('#pg-info').textContent || 'Memuat daftar pegawai…';
  else if (!peg.length) $('#pg-info').textContent = 'Sheet "Pegawai" masih kosong. Tempel daftar pegawai ke sheet tersebut (baris pertama judul kolom: NIP, Nama, Jabatan).';
  else $('#pg-info').textContent = `${peg.length} pegawai. Pilih pos, lalu tekan + pada nama pegawai.`;
  const q = $('#pg-q').value.trim().toLowerCase();
  const posDipilih = $('#pg-pos').value;
  const tugasPer = (nama) => S.tugas.filter((t) => t.nama === nama);
  $('#pg-list').innerHTML = peg && peg.length ? `<table><thead><tr><th>Nama</th><th>NIP</th><th>Bertugas di</th><th></th></tr></thead><tbody>` +
    peg.map((g, i) => ({ g, i })).filter(({ g }) => !q || [g.nama, g.nip, g.jabatan].some((x) => String(x || '').toLowerCase().includes(q)))
      .map(({ g, i }) => {
        const sudah = tugasPer(g.nama);
        const sama = sudah.some((t) => t.pos === posDipilih && (t.warna || '') === $('#pg-warna').value);
        return `<tr><td class="name">${esc(g.nama)}${g.jabatan ? `<br><small class="note">${esc(g.jabatan)}</small>` : ''}</td><td>${esc(g.nip)}</td><td>${sudah.map((t) => posChip(t.pos)).join(' ')}</td>
          <td><button type="button" data-pg="${i}" ${sama ? 'disabled' : ''} aria-label="Tugaskan ${esc(g.nama)} ke ${esc(POS[posDipilih].label)}">+</button></td></tr>`;
      }).join('') + '</tbody></table>' : '';
  const warnaOpt = (w) => ['', ...G.WARNA_DADA, ...(w && !G.WARNA_DADA.includes(w) ? [w] : [])].map((x) => `<option value="${esc(x)}" ${x === (w || '') ? 'selected' : ''}>${esc(x || 'Semua warna')}</option>`).join('');
  $('#ts-count').textContent = `(${S.tugas.length} orang)`;
  $('#ts-list').innerHTML = Object.entries(POS).map(([kode, info]) => {
    const list = S.tugas.filter((t) => t.pos === kode).sort((a, b) => natural(a.warna, b.warna) || natural(a.nama, b.nama));
    return `<div class="ts-pos"><h4>${esc(info.label)} <span class="note">${list.length} testor</span></h4>` +
      (list.length ? list.map((t) => `<div class="ts-row" data-tid="${esc(t.id)}"><span class="name">${esc(t.nama)}</span>
        ${t.ttd ? `<img class="ttd-mini" src="${/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(t.ttd) ? t.ttd : ''}" alt="TTD ${esc(t.nama)}"><button type="button" data-reset-ttd>Reset TTD</button>` : '<span class="note" style="margin:0">belum TTD</span>'}
        <select data-warna aria-label="Warna kelompok ${esc(t.nama)}">${warnaOpt(t.warna)}</select>
        <button type="button" class="danger" data-del>Hapus</button></div>`).join('') : '<p class="note" style="margin:0">Belum ada testor.</p>') + '</div>';
  }).join('');
}
async function onPegawaiClick(e) {
  const b = e.target.closest('button[data-pg]');
  if (!b || noKegiatan()) return;
  const g = S.pegawai[Number(b.dataset.pg)];
  b.disabled = true;
  try {
    const res = await Api.call('testor.add', { pin: pin(), kegiatanId: S.kid, rows: [{ nip: g.nip, nama: g.nama, pos: $('#pg-pos').value, warna: $('#pg-warna').value }] });
    S.tugas = [...S.tugas, ...res.added];
  } catch (err) { showError(err); }
  drawTestor();
}
async function onTugasChange(e) {
  const sel = e.target.closest('select[data-warna]');
  if (!sel) return;
  const id = sel.closest('[data-tid]').dataset.tid;
  try {
    const t = await Api.call('testor.update', { pin: pin(), kegiatanId: S.kid, id, patch: { warna: sel.value } });
    S.tugas = S.tugas.map((x) => (x.id === id ? t : x));
  } catch (err) { showError(err); }
  drawTestor();
}
async function onTugasClick(e) {
  const r = e.target.closest('button[data-reset-ttd]');
  if (r) {
    const id = r.closest('[data-tid]').dataset.tid;
    r.disabled = true;
    try {
      const t = await Api.call('testor.update', { pin: pin(), kegiatanId: S.kid, id, patch: { ttd: '' } });
      S.tugas = S.tugas.map((x) => (x.id === id ? t : x));
    } catch (err) { showError(err); }
    drawTestor();
    return;
  }
  const b = e.target.closest('button[data-del]');
  if (!b) return;
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1'; b.textContent = 'Yakin?';
    setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Hapus'; }, 4000);
    return;
  }
  const id = b.closest('[data-tid]').dataset.tid;
  b.disabled = true;
  try {
    await Api.call('testor.delete', { pin: pin(), kegiatanId: S.kid, ids: [id] });
    S.tugas = S.tugas.filter((x) => x.id !== id);
  } catch (err) { showError(err); }
  drawTestor();
}

/* ---------- bagi kelompok testor otomatis ---------- */
const POS_BERKELOMPOK = ['A', 'B1', 'B2'];
function acak(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** Warna kelompok dibagi rata ke testor tiap pos secara acak; testor yang lebih sedikit dari warna memegang lebih dari satu warna. */
function rencanaKelompokTestor(tugas, warnaAda) {
  const hasil = [];
  POS_BERKELOMPOK.forEach((pos) => {
    const list = acak(tugas.filter((t) => t.pos === pos));
    if (!list.length) return;
    const bagian = list.map(() => []);
    warnaAda.forEach((w, i) => bagian[i % list.length].push(w));
    list.forEach((t, i) => hasil.push({ id: t.id, warna: bagian[i].join(', ') }));
  });
  return hasil;
}
async function onAcakKelompok() {
  const b = $('#ts-acak');
  const warnaAda = G.WARNA_DADA.filter((w) => semua().some((p) => p.warna === w));
  if (!warnaAda.length) { $('#ts-msg').textContent = 'Bagi nomor dada / susun kelompok peserta dulu, baru kelompok testor bisa dibagi.'; return; }
  const rencana = rencanaKelompokTestor(S.tugas, warnaAda);
  if (!rencana.length) { $('#ts-msg').textContent = 'Belum ada testor di pos Garjas A, Push Up, atau Sit Up.'; return; }
  if (b.dataset.armed !== '1') {
    b.dataset.armed = '1'; b.textContent = 'Yakin? Kelompok testor diacak ulang';
    setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Bagi kelompok testor otomatis'; }, 5000);
    return;
  }
  b.dataset.armed = '';
  b.textContent = 'Bagi kelompok testor otomatis';
  b.disabled = true;
  try {
    for (const r of rencana) {
      const t = await Api.call('testor.update', { pin: pin(), kegiatanId: S.kid, id: r.id, patch: { warna: r.warna } });
      S.tugas = S.tugas.map((x) => (x.id === t.id ? t : x));
    }
    $('#ts-msg').textContent = `${rencana.length} testor mendapat kelompok (${warnaAda.join(', ')}). Testor tetap bisa membuka kelompok lain bila ada yang berhalangan.`;
  } catch (err) { showError(err); }
  b.disabled = false;
  drawTestor();
}

/* ---------- cetak daftar kelompok & testor (crosscheck manual) ---------- */
function testorKelompok(pos, warna) {
  return S.tugas.filter((t) => t.pos === pos && (t.warna || '').split(',').map((x) => x.trim()).includes(warna)).map((t) => t.nama);
}
/* ---------- formulir manual (backup kertas) per gelombang per warna ----------
   Ukuran dan posisi (mm) diambil dari file Word resmi MENTAHAN_FORMULIR_KESAMAPTAAN_A/B.docx:
   kop 198,8 x 42,4 mm, footer 196,5 x 25 mm, huruf Calibri (judul 14 pt, gelombang 12 pt, kepala tabel 10/11 pt),
   nomor dada Cambria 10 pt, tabel A 200,6 mm dengan baris 13,3 mm, tabel B 196,6 mm dengan baris 13,9 mm. */
const ROMAWI = (n) => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((acc, [v, r]) => { while (n >= v) { acc.s += r; n -= v; } return acc; }, { s: '' }).s;
const MIN_BARIS_FORMULIR = 10;
const FORMULIR = {
  A: { kop: [5.7, 4.6], judulY: 50.0, kepalaY: 63.8, warnaX: 132.1, tabel: { x: 4.7, y: 76.2, kepala: 13.2, akhir: 222.7 },
    kolom: [13, 62.5, 19.9, 5.1, 5, 5, 5, 5, 5, 22.5, 35, 17.8], foot: [8.1, 273.1, 20.1] },
  B: { kop: [5.7, 5.2], judulY: 50.8, kepalaY: 65.5, warnaX: 127.1, tabel: { x: 6.8, y: 70.5, kepala: 16.9, akhir: 227.3 },
    kolom: [15.8, 62.5, 20, 20, 20, 36.9, 21.4], foot: [8.2, 272.0, 25] },
};
/** Testor kelompok untuk pos; bila pos tidak dibagi per warna dan hanya satu orang, orang itu yang dipakai. */
function testorFormulir(pos, warna) {
  const per = testorKelompok(pos, warna);
  if (per.length) return per;
  const umum = S.tugas.filter((t) => t.pos === pos && !t.warna);
  return umum.length === 1 ? [umum[0].nama] : [];
}
function cetakDokumen(judul, isi, css) {
  const doc = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(judul)}</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Carlito:wght@400;700&family=Caladea&family=Arimo:wght@400;700&family=Tinos&display=block">
    <style>${css}</style></head><body>${isi}<script>window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})}<\/script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) { showBanner('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.'); return; }
  w.document.open(); w.document.write(doc); w.document.close();
}
const colgroup = (kolom) => '<colgroup>' + kolom.map((w) => `<col style="width:${w}mm">`).join('') + '</colgroup>';
const tinggiBaris = (f, n) => ((f.tabel.akhir - f.tabel.y - f.tabel.kepala) / n).toFixed(2) + 'mm';
function tabelFormulirA(f, baris) {
  const t = tinggiBaris(f, baris.length);
  return `<table class="f fa" style="left:${f.tabel.x}mm;top:${f.tabel.y}mm">${colgroup(f.kolom)}<thead><tr style="height:${f.tabel.kepala}mm"><th>NO<br>DADA</th><th>NAMA TARUNA</th><th>JENIS<br>KELAMIN</th><th colspan="6">PUTARAN<br>(1 X PUTARAN<br>600 METER)</th><th>KELEBIHAN<br>JARAK</th><th>KETERANGAN</th><th>TTD</th></tr></thead><tbody>` +
    baris.map((p) => `<tr style="height:${t}"><td class="no">${p ? esc(p.noDada) : ''}</td><td class="nm">${p ? esc(p.nama) : ''}</td><td class="jk">${p ? esc(p.jk || '') : ''}</td>${'<td></td>'.repeat(6)}<td></td><td></td><td></td></tr>`).join('') + '</tbody></table>';
}
function tabelFormulirB(f, baris) {
  const t = tinggiBaris(f, baris.length);
  return `<table class="f fb" style="left:${f.tabel.x}mm;top:${f.tabel.y}mm">${colgroup(f.kolom)}<thead><tr style="height:6.9mm"><th rowspan="2">NO<br>DADA</th><th rowspan="2">NAMA TARUNA</th><th colspan="3">MATERI KESAMAPTAAN “B”</th><th rowspan="2">KETERANGAN</th><th rowspan="2">TTD</th></tr><tr style="height:10mm"><th>PUSH UP</th><th>SIT UP</th><th>SHUTTLE<br>RUN</th></tr></thead><tbody>` +
    baris.map((p) => `<tr style="height:${t}"><td class="no">${p ? esc(p.noDada) : ''}</td><td class="nm">${p ? esc(p.nama) : ''}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join('') + '</tbody></table>';
}
const CSS_FORMULIR = `@page{size:210mm 297mm;margin:0}
  html,body{margin:0;padding:0;background:#fff;color:#000}
  body{font-family:Calibri,Carlito,'Segoe UI',Arial,sans-serif}
  .hal{position:relative;width:210mm;height:297mm;overflow:hidden;break-after:page;page-break-after:always}.hal:last-child{break-after:auto;page-break-after:auto}
  .hal>*{position:absolute;margin:0}
  .kop{width:198.8mm;height:42.4mm}.foot{width:196.5mm;overflow:hidden}.foot img{display:block;width:196.5mm;height:25mm}
  .kop,.foot img{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .judul{left:0;width:210mm;text-align:center;font-weight:700;font-size:14pt;line-height:1.15}.judul u{text-underline-offset:1.5pt}
  .kp{font-weight:700;font-size:12pt;line-height:1}
  .f{border-collapse:collapse;table-layout:fixed}
  .f th,.f td{border:1px solid #000;padding:0 1.2mm;text-align:center;vertical-align:middle;overflow:hidden}
  .f th{font-weight:700;line-height:1.15}.fa th{font-size:10pt}.fb th{font-size:11pt}
  .f td.no{font-family:Cambria,Caladea,'Times New Roman',serif;font-size:10pt}
  .f td.nm{text-align:left;font-size:11pt;line-height:1.1}.f td.jk{font-size:11pt}
  .tgl{font-size:11pt;line-height:1}
  .catatan{left:4.6mm;top:227.4mm;width:98.4mm;border:1px solid #000;padding:1.2mm 2mm 1.5mm;font-size:10pt;line-height:1.38;box-sizing:border-box}
  .catatan ol{margin:.6mm 0 0;padding-left:5mm}
  .lbl{font-size:11pt;line-height:1.2;text-align:center;width:40mm}
  .nmTtd{font-size:11pt;line-height:1;text-align:center;width:44mm;font-weight:700}
  .t3{left:18.2mm;top:235.8mm;border-collapse:collapse;table-layout:fixed}
  .t3 th,.t3 td{border:1px solid #000;width:58mm;padding:0;text-align:center;font-size:11pt;line-height:1.1}
  .t3 th{height:6.9mm;font-weight:700}.t3 td{height:18.5mm;vertical-align:bottom;padding-bottom:3mm;font-weight:700}`;
async function cetakFormulir(jenis) {
  if (noKegiatan()) return;
  await loadTugas(true);
  const m = meta();
  const ps = semua().filter((p) => p.gelombang && p.warna);
  if (!ps.length) { showBanner('Belum ada peserta yang punya gelombang dan warna. Bagi nomor dada terlebih dahulu.'); return; }
  const f = FORMULIR[jenis];
  const gels = uniq(ps.map((p) => String(p.gelombang))).sort(natural);
  // gambar kop dan footer diambil langsung dari file Word formulir; footer A dipotong bawahnya seperti di Word
  const kop = `<img class="kop" style="left:${f.kop[0]}mm;top:${f.kop[1]}mm" src="${assetUrl('assets/formulir-kop.jpg')}" alt="Kop">`;
  const foot = `<div class="foot" style="left:${f.foot[0]}mm;top:${f.foot[1]}mm;height:${f.foot[2]}mm"><img src="${assetUrl('assets/formulir-footer.png')}" alt="PPI Madiun bebas dari gratifikasi"></div>`;
  const tempat = `${esc(m.kota || 'Madiun')}, ${esc(tglPanjang(m.tanggal) || '……………………')}`;
  const titik = '…………………………………….';
  const namaAtauTitik = (list) => (list.length ? esc(list.join(' / ')) : titik);
  const judul = jenis === 'A' ? '<u>FORMULIR UJIAN KESAMAPTAAN “A”</u><br>(LARI 12 MENIT)' : '<u>FORMULIR UJIAN KESAMAPTAAN “B”</u>';
  const halaman = [];
  gels.forEach((g) => G.WARNA_DADA.forEach((w) => {
    const list = ps.filter((p) => String(p.gelombang) === g && p.warna === w).sort((a, b) => natural(a.noDada, b.noDada));
    if (!list.length) return;
    const baris = [...list, ...Array(Math.max(0, MIN_BARIS_FORMULIR - list.length)).fill(null)];
    const kepala = `<div class="kp" style="left:8.5mm;top:${f.kepalaY}mm">GELOMBANG: ${esc(ROMAWI(Number(g)) || g)}</div><div class="kp" style="left:${f.warnaX}mm;top:${f.kepalaY}mm">WARNA NO. DADA: ${esc(w.toUpperCase())}</div>`;
    const bawah = jenis === 'A'
      ? `<div class="catatan">Catatan :<ol><li>Jika Taruna Sudah mendapat 1 (satu) Putaran pada kolom Putaran diberikan tanda silang (X)</li><li>Setelah Waktu habis kolom putaran yang kosong diberikan tanda&nbsp; setrip (-) untuk menunjukan bahwa sudah selesai.</li></ol></div>
        <div class="tgl" style="left:135.1mm;top:226.7mm">${tempat}</div>
        <div class="lbl" style="left:112.2mm;top:235.2mm">TESTOR</div><div class="lbl" style="left:161.4mm;top:235.2mm">PENCATAT<br>KELEBIHAN JARAK</div>
        <div class="nmTtd" style="left:110.2mm;top:258.5mm">${namaAtauTitik(testorFormulir('A', w))}</div><div class="nmTtd" style="left:158mm;top:258.5mm">${titik}</div>`
      : `<div class="tgl" style="left:137.6mm;top:231.4mm">${tempat}</div><table class="t3"><tr><th>TESTOR PUSH UP</th><th>TESTOR SIT UP</th><th>TESTOR SHUTTLE RUN</th></tr>
        <tr><td>${namaAtauTitik(testorFormulir('B1', w))}</td><td>${namaAtauTitik(testorFormulir('B2', w))}</td><td>${namaAtauTitik(testorFormulir('B3', w))}</td></tr></table>`;
    const tabel = jenis === 'A' ? tabelFormulirA(f, baris) : tabelFormulirB(f, baris);
    halaman.push(`<section class="hal">${kop}<div class="judul" style="top:${f.judulY}mm">${judul}</div>${kepala}${tabel}${bawah}${foot}</section>`);
  }));
  cetakDokumen(`Formulir Kesamaptaan ${jenis} · ${m.periode || ''}`, halaman.join(''), CSS_FORMULIR);
}

/* ---------- formulir pernyataan peserta (tensi) per peserta ----------
   Posisi (mm) dan huruf diambil dari MENTAHAN_FORMULIR_TENSI_KESAMAPTAAN_TARUNA_.docx:
   isi Arial 12 pt (jarak baris 7,3 mm), tanggal dan tanda tangan Times New Roman 12 pt,
   kop 198,8 x 42,5 mm di (6,8; 5,5), footer 196,5 x 25 mm di (10,3; 274,2). */
const CSS_TENSI = `@page{size:210mm 297mm;margin:0}
  html,body{margin:0;padding:0;background:#fff;color:#000}
  body{font-family:Arial,Arimo,'Liberation Sans',Helvetica,sans-serif;font-size:12pt}
  .hal{position:relative;width:210mm;height:297mm;overflow:hidden;break-after:page;page-break-after:always}.hal:last-child{break-after:auto;page-break-after:auto}
  .hal>*{position:absolute;margin:0;line-height:1;white-space:nowrap}
  .kop{width:198.8mm;height:42.5mm}.foot{width:196.5mm;height:25mm}
  .kop,.foot{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .jd{left:25mm;width:170mm;text-align:center;font-weight:700;font-size:14pt}
  .b{font-weight:700}
  .par{left:25mm;width:170mm;white-space:normal;text-align:justify;line-height:7.3mm}
  .tr{font-family:'Times New Roman',Tinos,'Liberation Serif',serif;left:105mm;width:90mm;text-align:center}
  .coret{text-decoration:line-through}
  .nmPes{white-space:normal;line-height:1.15}
  sup{font-size:7pt;line-height:0}`;
function halamanTensi(p, m, kop, foot) {
  const v = (x, y, isi, kelas = '') => `<div class="${kelas}" style="${x === null ? '' : `left:${x}mm;`}top:${y}mm">${isi}</div>`;
  const baris = (y, label, isi) => v(25, y, label) + v(57.6, y, ':') + v(59.9, y, isi);
  const jk = String(p.jk || '').toUpperCase();
  const pl = jk === 'L' ? '<span class="coret">P</span> / L' : jk === 'P' ? 'P / <span class="coret">L</span>' : 'P / L';
  const tempat = `${esc(m.kota || 'Madiun')}, ${esc(tglPanjang(m.tanggal) || '……………………')}`;
  return `<section class="hal">${kop}
    <div class="jd" style="top:55.4mm"><u>FORMULIR PERNYATAAN PESERTA</u></div>
    <div class="jd" style="top:61.9mm">UJIAN KESAMAPTAAN</div>
    ${v(25, 70.3, 'Gelombang')}${v(57.6, 70.3, ':')}${v(59.9, 70.3, esc(p.gelombang || ''))}${v(75.1, 70.3, 'Warna')}${v(94.6, 70.3, 'Nomor Dada : ' + esc(String(p.warna || '').toUpperCase()))}${v(147.6, 70.3, 'No. Dada : ' + esc(p.noDada || ''))}
    ${baris(77.6, 'Nama', esc(p.nama || ''))}${baris(84.9, 'NIT', esc(p.nit || ''))}${baris(92.2, 'Usia', '..........&nbsp; Tahun')}${baris(99.5, 'Jenis Kelamin', pl)}${baris(106.8, 'Tensi', '................')}
    ${v(25, 118.4, 'PERNYATAAN PESERTA', 'b')}
    <div class="par" style="top:124.2mm">Dengan ini saya menyatakan bahwa saya <b>SEHAT JASMANI DAN ROHANI</b> untuk melaksanakan ujian kesamaptaan pada hari ini dan tidak ada paksaan dari pihak manapun.</div>
    ${v(null, 147.6, tempat, 'tr')}${v(null, 154.9, 'Tanda Tangan Peserta', 'tr')}${v(null, 179.25, esc(p.nama || '……………………….'), 'tr nmPes')}
    ${v(25, 189.0, 'PERNYATAAN MEDIS', 'b')}
    <div class="par" style="top:194.8mm">Dengan ini saya menyatakan bahwa peserta <b>Diijinkan/Tidak Dijinkan<sup>*)</sup></b> untuk melaksanakan ujian kesemaptaan.</div>
    ${v(null, 210.9, tempat, 'tr')}${v(null, 218.2, 'Tanda Tangan', 'tr')}${v(null, 223.05, 'Tim Medis', 'tr')}${v(null, 242.55, '………………………', 'tr')}
    ${foot}</section>`;
}
function isiPilihanTensi() {
  const sel = $('#tensi-gel');
  if (!sel || document.activeElement === sel) return;
  const cur = sel.value;
  const gels = uniq(semua().map((p) => String(p.gelombang || ''))).sort(natural);
  sel.innerHTML = '<option value="">Semua gelombang</option>' + gels.map((g) => `<option value="${esc(g)}">Gelombang ${esc(g)}</option>`).join('');
  sel.value = gels.includes(cur) ? cur : '';
}
function cetakTensi() {
  if (noKegiatan()) return;
  const m = meta();
  const gel = $('#tensi-gel').value;
  const urutWarna = (w) => { const i = G.WARNA_DADA.indexOf(w); return i < 0 ? 99 : i; };
  const ps = semua().filter((p) => !gel || String(p.gelombang) === gel)
    .sort((a, b) => natural(a.gelombang, b.gelombang) || urutWarna(a.warna) - urutWarna(b.warna) || natural(a.noDada, b.noDada) || natural(a.nama, b.nama));
  if (!ps.length) { showBanner('Belum ada peserta untuk dicetak.'); return; }
  const kop = `<img class="kop" style="left:6.8mm;top:5.5mm" src="${assetUrl('assets/formulir-kop.jpg')}" alt="Kop">`;
  const foot = `<img class="foot" style="left:10.3mm;top:274.2mm" src="${assetUrl('assets/formulir-footer.png')}" alt="PPI Madiun bebas dari gratifikasi">`;
  cetakDokumen(`Formulir Pernyataan Peserta · ${m.periode || ''}${gel ? ' · Gelombang ' + gel : ''}`, ps.map((p) => halamanTensi(p, m, kop, foot)).join(''), CSS_TENSI);
}

/** Ringkas nomor dada: [1,2,3,5,71] -> "1–3, 5, 71"; nomor bukan angka ditulis apa adanya. */
function ringkasNomor(list) {
  const angka = [...new Set(list.map((x) => Number(x)).filter((x) => Number.isInteger(x)))].sort((x, y) => x - y);
  const lain = uniq(list.filter((x) => !Number.isInteger(Number(x))).map(String)).sort(natural);
  const rentang = [];
  angka.forEach((n) => {
    const akhir = rentang[rentang.length - 1];
    if (akhir && n === akhir[1] + 1) akhir[1] = n; else rentang.push([n, n]);
  });
  return [...rentang.map(([x, y]) => (x === y ? String(x) : `${x}–${y}`)), ...lain].join(', ');
}
/* ---------- input nilai dari foto/scan formulir manual (dibaca AI lewat Apps Script) ----------
   Tiap foto atau halaman PDF menjadi satu kartu antrean, dibaca berurutan. AI membaca kop (jenis, gelombang, warna)
   sendiri; admin memeriksa angka lalu menyimpan. Gambar dikecilkan di HP agar ringan dikirim lewat jaringan lapangan. */
const FOTO_MAKS_SISI = 2000;
const FOTO_KUALITAS = 0.85;
const FOTO_TIMEOUT_MS = 330000; // server bisa mencoba AI cadangan bila AI utama gagal/lambat (batas Apps Script 6 menit)
const FOTO_MAKS_HALAMAN = 30;
const PDF_A4_RASIO = [1.3, 1.7]; // tinggi/lebar halaman tegak: A4 1,414, F4 1,535, scan F4/Legal hingga ±1,6
const PDF_POTONG = [0.14, 0.83]; // judul + kop mulai ±18%, tabel berakhir ±78% tinggi halaman
/* pdf.js 3.11.174 (Apache-2.0) disimpan di repo agar tidak bergantung pada CDN; dimuat hanya saat ada PDF. */
const PDFJS_URL = 'assets/pdfjs/pdf.min.js';
const PDFJS_WORKER = 'assets/pdfjs/pdf.worker.min.js';
const FOTO_KOLOM = {
  A: [['lariPutaran', 'Putaran', true], ['lariLebih', 'Lebih (m)', true]],
  B: [['pushUp', 'Push up', true], ['sitUp', 'Sit up', true], ['shuttle', 'Shuttle (dtk)', false]],
};
const FOTO_POS = { A: ['A'], B: ['B1', 'B2', 'B3'] };
const FOTO_STATUS = { antri: 'Menunggu giliran', baca: 'AI sedang membaca…', ok: 'Siap diperiksa', pilih: 'Pilih kelompok', gagal: 'Gagal dibaca', tersimpan: 'Tersimpan' };
const FOTO_BERHENTI = ['setup', 'auth', 'busy', 'forbidden'];
const FOTO = { item: [], jalan: false, n: 0, stream: null, jepret: 0 };
const fotoMsg = (t) => { $('#foto-msg').textContent = t; };
const fotoItem = (id) => FOTO.item.find((x) => x.id === id);
/** Ada kamera terbuka atau hasil foto yang belum disimpan: halaman jangan dimuat ulang otomatis. */
const fotoSibuk = () => Boolean($('#kamera') && $('#kamera').open) || FOTO.item.some((x) => x.status !== 'tersimpan');
const gelFoto = () => uniq(semua().filter((p) => p.gelombang && p.warna).map((p) => String(p.gelombang))).sort(natural);
const warnaFoto = (gel) => G.WARNA_DADA.filter((w) => semua().some((p) => (!gel || String(p.gelombang) === gel) && p.warna === w));
const opsi = (list, cur, label = (x) => x) => list.map((v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label(v))}</option>`).join('');
function isiWarnaFoto() {
  const war = $('#foto-warna');
  if (!war || document.activeElement === war) return;
  const cur = war.value;
  war.innerHTML = '<option value="">Otomatis</option>' + opsi(warnaFoto($('#foto-gel').value), cur);
}
function isiPilihanFoto() {
  const sel = $('#foto-gel');
  if (!sel) return;
  if (document.activeElement !== sel) sel.innerHTML = '<option value="">Otomatis</option>' + opsi(gelFoto(), sel.value, (g) => `Gelombang ${g}`);
  isiWarnaFoto();
}
/** Gambar/kanvas/video menjadi data URL JPEG dengan sisi terpanjang paling banyak FOTO_MAKS_SISI. */
function keJpeg(sumber, w, h) {
  const skala = Math.min(1, FOTO_MAKS_SISI / Math.max(w, h));
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * skala);
  cv.height = Math.round(h * skala);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(sumber, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', FOTO_KUALITAS);
}
/** Perkiraan cepat kejelasan gambar di HP (sebelum dikirim): terlalu gelap atau buram (varians Laplacian). */
const MUTU_SISI = 480;
const MUTU_GELAP = 90; // rata-rata kecerahan 0-255; kertas putih yang cukup terang jauh di atas ini
const MUTU_BURAM = 300; // varians Laplacian pada sisi 480 px; cetakan tajam ±4.000, blur 2 px ±240
function cekMutuGambar(dataUrl) {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => {
      try {
        const skala = Math.min(1, MUTU_SISI / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(3, Math.round(img.naturalWidth * skala));
        const h = Math.max(3, Math.round(img.naturalHeight * skala));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        const abu = new Float32Array(w * h);
        let total = 0;
        for (let i = 0; i < w * h; i++) { abu[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; total += abu[i]; }
        let n = 0; let jumlah = 0; let kuadrat = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            const lap = 4 * abu[i] - abu[i - 1] - abu[i + 1] - abu[i - w] - abu[i + w];
            jumlah += lap; kuadrat += lap * lap; n++;
          }
        }
        const terang = total / (w * h);
        const varians = n ? kuadrat / n - (jumlah / n) ** 2 : 0;
        const masalah = [terang < MUTU_GELAP && 'terlalu gelap', varians < MUTU_BURAM && 'tampak buram'].filter(Boolean);
        ok(masalah.length ? `Gambar ${masalah.join(' dan ')}.` : '');
      } catch { ok(''); }
    };
    img.onerror = () => ok('');
    img.src = dataUrl;
  });
}
function kecilkanFoto(file) {
  return new Promise((ok, gagal) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(keJpeg(img, img.naturalWidth, img.naturalHeight)); };
    img.onerror = () => { URL.revokeObjectURL(url); gagal(new Error('gambar tidak bisa dibuka.')); };
    img.src = url;
  });
}
let pdfjsJanji = null;
function muatPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfjsJanji) {
    pdfjsJanji = new Promise((ok, gagal) => {
      const s = document.createElement('script');
      s.src = PDFJS_URL;
      s.onload = () => {
        if (!window.pdfjsLib) { gagal(new Error('pembaca PDF gagal dimuat.')); return; }
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(PDFJS_WORKER, location.href).href;
        ok(window.pdfjsLib);
      };
      s.onerror = () => { pdfjsJanji = null; s.remove(); gagal(new Error('pembaca PDF gagal dimuat. Periksa internet lalu coba lagi.')); };
      document.head.append(s);
    });
  }
  return pdfjsJanji;
}
/** Tiap halaman PDF hasil scan dirender menjadi JPEG dan masuk antrean sebagai kartu sendiri. */
async function tambahPdf(file) {
  fotoMsg(`Membuka ${file.name}…`);
  const lib = await muatPdfJs();
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const n = Math.min(doc.numPages, FOTO_MAKS_HALAMAN);
  try {
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      // Lembar A4 tegak (cetakan aplikasi): ambil judul, kop gelombang/warna, dan tabel saja agar tulisan tangan lebih besar bagi AI.
      const rasio = v1.height / v1.width;
      const potong = rasio > PDF_A4_RASIO[0] && rasio < PDF_A4_RASIO[1];
      const tinggiAmbil = potong ? PDF_POTONG[1] - PDF_POTONG[0] : 1;
      const vp = page.getViewport({ scale: Math.min(4, FOTO_MAKS_SISI / Math.max(v1.width, v1.height * tinggiAmbil)) });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width);
      cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      let hasil = cv;
      if (potong) {
        hasil = document.createElement('canvas');
        hasil.width = cv.width;
        hasil.height = Math.round(cv.height * tinggiAmbil);
        hasil.getContext('2d').drawImage(cv, 0, Math.round(cv.height * PDF_POTONG[0]), cv.width, hasil.height, 0, 0, hasil.width, hasil.height);
      }
      tambahItem(hasil.toDataURL('image/jpeg', FOTO_KUALITAS), n > 1 ? `${file.name} · hal. ${i}` : file.name);
      page.cleanup();
    }
  } finally { doc.destroy(); }
  if (doc.numPages > n) fotoMsg(`${file.name}: hanya ${n} halaman pertama yang diambil.`);
}
async function onFotoFile(e) {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  if (!files.length || noKegiatan()) return;
  for (const f of files) {
    try {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) await tambahPdf(f);
      else if (/^image\//.test(f.type)) tambahItem(await kecilkanFoto(f), f.name || `Foto ${FOTO.n + 1}`);
      else fotoMsg(`${f.name}: bukan gambar atau PDF.`);
    } catch (err) { fotoMsg(`${f.name}: ${(err && err.message) || 'gagal dibuka.'}`); }
  }
  prosesAntrean();
}
function tambahItem(gambar, label) {
  const it = { id: 'f' + (++FOTO.n), label, gambar, status: 'antri', hasil: null, pesan: '', mutu: '' };
  FOTO.item.push(it);
  cekMutuGambar(gambar).then((m) => { if (m && it.status !== 'tersimpan') { it.mutu = m; renderKartu(it); } });
  const el = document.createElement('div');
  el.dataset.fid = it.id;
  $('#foto-hasil').append(el);
  renderKartu(it);
  renderFotoBar();
}
async function prosesAntrean() {
  if (FOTO.jalan || !FOTO.item.some((x) => x.status === 'antri')) return;
  FOTO.jalan = true;
  await loadTugas(true).catch(() => {});
  let it;
  while ((it = FOTO.item.find((x) => x.status === 'antri'))) {
    it.status = 'baca';
    renderKartu(it);
    const sisa = FOTO.item.filter((x) => x.status === 'antri').length;
    fotoMsg(`AI membaca ${it.label}${sisa ? ` (${sisa} lagi antre)` : ''}… 10–60 detik per lembar (lebih lama bila pindah ke AI cadangan), jangan tutup halaman.`);
    const kunci = { jenis: $('#foto-jenis').value, gelombang: $('#foto-gel').value, warna: $('#foto-warna').value };
    try {
      terimaHasil(it, await Api.call('foto.baca', { pin: pin(), kegiatanId: S.kid, ...kunci, mime: 'image/jpeg', gambar: it.gambar.split(',')[1] }, { timeoutMs: FOTO_TIMEOUT_MS }));
    } catch (err) {
      it.status = 'gagal';
      it.pesan = (err && err.message) || 'Gagal membaca.';
      if (err && err.code === 'auth') showError(err);
      if (err && FOTO_BERHENTI.includes(err.code)) {
        FOTO.item.filter((x) => x.status === 'antri').forEach((x) => { x.status = 'gagal'; x.pesan = it.pesan; renderKartu(x); });
      }
    }
    renderKartu(it);
    renderFotoBar();
  }
  FOTO.jalan = false;
  ringkasFoto();
}
function terimaHasil(it, hasil) {
  it.hasil = hasil;
  it.status = hasil.perluPilih ? 'pilih' : 'ok';
  it.pesan = hasil.perluPilih ? hasil.pesan : '';
}
function ringkasFoto() {
  const n = (st) => FOTO.item.filter((x) => x.status === st).length;
  const teks = [n('ok') && `${n('ok')} siap diperiksa`, n('pilih') && `${n('pilih')} perlu pilih kelompok`, n('gagal') && `${n('gagal')} gagal`].filter(Boolean);
  fotoMsg(teks.length ? `Selesai dibaca: ${teks.join(', ')}. Bandingkan angka dengan gambar (ketuk gambar untuk memperbesar), lalu simpan.` : '');
}
/** Id testor yang memegang pos itu untuk warna kelompok; kosong bila tidak tunggal. */
function testorIdKelompok(pos, warna) {
  const per = S.tugas.filter((t) => t.pos === pos && (t.warna || '').split(',').map((x) => x.trim()).includes(warna));
  if (per.length) return per.length === 1 ? per[0].id : '';
  const umum = S.tugas.filter((t) => t.pos === pos && !t.warna);
  return umum.length === 1 ? umum[0].id : '';
}
function pilihKelompokHtml(d) {
  const gel = d.gelombang || '';
  return `<div class="fk-klp">` +
    `<select data-k="jenis" aria-label="Jenis formulir"><option value="">Formulir?</option>${opsi(['A', 'B'], d.jenis || '', (j) => `Formulir ${j}`)}</select>` +
    `<select data-k="gelombang" aria-label="Gelombang"><option value="">Gelombang?</option>${opsi(gelFoto(), gel, (g) => `Gel. ${g}`)}</select>` +
    `<select data-k="warna" aria-label="Warna"><option value="">Warna?</option>${opsi(warnaFoto(gel), d.warna || '')}</select>` +
    `<button type="button" data-aksi="cocok">Cocokkan</button></div>`;
}
const FOTO_RAGU = { lariPutaran: 'di luar 1–5 (jangan hitung kotak yang hanya dilewati garis)', lariLebih: 'di luar 0–599 m', pushUp: 'di luar kisaran umum 5–60', sitUp: 'di luar kisaran umum 5–60', shuttle: 'di luar kisaran umum 13–32 dtk' };
/** Kolom yang di sistem sudah terisi tetapi dibaca AI dengan angka lain. */
const bentrokFoto = (r, kolom, p) => kolom.map(([f]) => f).filter((f) => r.nilai[f] !== undefined && p[f] !== undefined && p[f] !== null && p[f] !== '' && r.nilai[f] !== p[f]);
function tabelHasilHtml(h, kurangJelas) {
  const kolom = FOTO_KOLOM[h.jenis];
  const baris = h.baris.map((r) => {
    const ragu = r.ragu || [];
    const p = effective(r.pesertaId) || {};
    const isi = kolom.some(([f]) => r.nilai[f] !== undefined);
    const beda = kolom.some(([f]) => r.nilai[f] !== undefined && r.nilai[f] !== p[f]);
    // Nilai yang sudah ada di sistem tidak ditimpa diam-diam: bila AI membaca angka lain, sel ditandai dan baris tidak dicentang otomatis.
    const bentrok = bentrokFoto(r, kolom, p);
    const centang = !kurangJelas && isi && beda && !bentrok.length && r.yakin !== 'rendah' && !r.salah.length;
    const sel = kolom.map(([f, label, bulat]) => `<td class="${r.salah.includes(f) ? 'salah' : ragu.includes(f) || bentrok.includes(f) ? 'ragu' : ''}"${ragu.includes(f) ? ` title="Perlu dicek: ${esc(FOTO_RAGU[f] || '')}"` : bentrok.includes(f) ? ' title="Berbeda dengan nilai yang sudah tersimpan di sistem"' : ''}><input data-f="${f}" inputmode="${bulat ? 'numeric' : 'decimal'}" value="${esc(r.nilai[f] ?? '')}" aria-label="${esc(label)} nomor ${esc(r.noDada)}"><small>sistem: ${esc(p[f] ?? '–')}</small>${f === 'lariLebih' && r.lebihTeks && r.lebihTeks !== String(r.nilai[f] ?? '') ? `<small class="tertulis">tertulis: ${esc(r.lebihTeks)}</small>` : ''}</td>`).join('');
    return `<tr data-id="${esc(r.pesertaId)}"><td><input type="checkbox" data-pilih ${centang ? 'checked' : ''} aria-label="Simpan nomor ${esc(r.noDada)}"></td><td>${bib(p.noDada ? p : { warna: h.warna, noDada: r.noDada })}</td>` +
      `<td class="name">${esc(r.nama)}${r.keterangan ? `<br><small>Ket: ${esc(r.keterangan)}</small>` : ''}${ragu.length ? `<br><small class="ragu-ket">Cek: ${ragu.map((f) => esc(FOTO_RAGU[f] || f)).join('; ')}</small>` : ''}${bentrok.length ? '<br><small class="ragu-ket">Beda dengan nilai di sistem: tidak dicentang otomatis</small>' : ''}</td>${sel}<td><span class="yakin yakin-${esc(r.yakin)}">${esc(r.yakin)}</span></td></tr>`;
  }).join('');
  const testor = FOTO_POS[h.jenis].map((pos) => { const t = S.tugas.find((x) => x.id === testorIdKelompok(pos, h.warna)); return t ? `${POS[pos].label}: ${esc(t.nama)}` : ''; }).filter(Boolean).join(' · ');
  const peringatan = [
    h.hilang.length ? `Tidak terbaca: nomor ${h.hilang.map((x) => esc(x.noDada)).join(', ')}.` : '',
    h.asing.length ? `Bukan anggota kelompok ini (diabaikan): ${h.asing.map(esc).join(', ')}.` : '',
    h.baris.some((r) => r.salah.length) ? 'Kotak merah = angka di luar batas wajar, perbaiki atau kosongkan.' : '',
    h.baris.some((r) => (r.ragu || []).length || bentrokFoto(r, kolom, effective(r.pesertaId) || {}).length) ? 'Kotak kuning = angka tidak biasa atau berbeda dengan nilai yang sudah tersimpan; cocokkan dengan gambar.' : '',
    (h.gagalAi || []).length ? `AI sebelumnya gagal: ${h.gagalAi.map(esc).join(' | ')}` : '',
    h.catatan ? `Catatan AI: ${esc(h.catatan)}` : '',
  ].filter(Boolean).map((t) => `<li>${t}</li>`).join('');
  return (peringatan ? `<ul class="foto-peringatan">${peringatan}</ul>` : '') +
    `<div class="tbl-wrap"><table class="foto-tabel"><thead><tr><th>Simpan</th><th>Dada</th><th>Nama</th>${kolom.map(([, label]) => `<th>${esc(label)}</th>`).join('')}<th>Yakin (AI)</th></tr></thead><tbody>${baris}</tbody></table></div>` +
    `<p class="note">Keyakinan dinilai AI sendiri dan bisa keliru: selalu bandingkan angka dengan gambar. ${kurangJelas ? 'Karena gambar kurang jelas, tidak ada baris yang dicentang otomatis.' : 'Baris berkeyakinan rendah tidak dicentang otomatis.'} Nilai yang disimpan menimpa nilai di sistem${testor ? `; seleksior: ${testor}` : ''}.</p>` +
    `<div class="aksi"><button type="button" class="primary" data-aksi="simpan">Simpan yang dicentang</button><button type="button" data-aksi="ulang">Baca ulang</button><button type="button" data-aksi="hapus">Buang</button></div>`;
}
function renderKartu(it) {
  const el = $(`#foto-hasil [data-fid="${it.id}"]`);
  if (!el) return;
  const h = it.hasil;
  const d = (h && h.deteksi) || {};
  el.className = `foto-kartu st-${it.status}`;
  const kelompok = it.status === 'ok' ? ` · Formulir ${esc(h.jenis)} · Gel. ${esc(h.gelombang)} · ${esc(h.warna)}` : '';
  const olehAi = h && h.ai && it.status !== 'gagal' ? `<span class="fk-ai${h.cadangan ? ' cadangan' : ''}">AI: ${esc(h.ai)}${h.cadangan ? ' · cadangan' : ''}</span>` : '';
  const thumb = it.gambar ? `<img class="fk-thumb" src="${esc(it.gambar)}" alt="Gambar ${esc(it.label)}, ketuk untuk memperbesar" data-zoom>` : '';
  const kepala = `<div class="fk-head">${thumb}<div class="fk-judul"><b>${esc(it.label)}</b><span class="fk-st">${esc(FOTO_STATUS[it.status])}${kelompok}</span>${olehAi}</div>` +
    (it.status === 'baca' ? '' : `<button type="button" class="fk-x" data-aksi="hapus" aria-label="Buang ${esc(it.label)}">×</button>`) + '</div>';
  const kurangJelas = Boolean(h && h.kualitas === 'kurang');
  const mutu = [kurangJelas && `Menurut AI gambar kurang jelas${h.masalah ? `: ${h.masalah}` : ''}.`, it.mutu].filter(Boolean);
  const awas = mutu.length && it.status !== 'tersimpan' && it.status !== 'gagal'
    ? `<p class="fk-awas">${esc(mutu.join(' '))} Angka bisa keliru walau keyakinan tinggi; periksa setiap baris, atau foto/scan ulang lebih dekat, lurus, dan terang.</p>` : '';
  let isi = '';
  if (it.status === 'gagal') isi = `<p class="fk-pesan">${esc(it.pesan)}</p><div class="aksi"><button type="button" data-aksi="ulang">Baca ulang</button></div>`;
  else if (it.status === 'tersimpan') isi = `<p class="fk-pesan ok">${esc(it.pesan)}</p>`;
  else if (it.status === 'pilih') isi = `<p class="fk-pesan">${esc(it.pesan)}</p>${pilihKelompokHtml(d)}`;
  else if (it.status === 'ok') isi = `<details class="fk-ubah"><summary>Kelompok salah? Ubah</summary>${pilihKelompokHtml(d)}</details>${tabelHasilHtml(h, kurangJelas || Boolean(it.mutu))}`;
  el.innerHTML = kepala + awas + isi;
}
function renderFotoBar() {
  const wadah = $('#foto-hasil');
  let bar = wadah.querySelector('.foto-bar');
  const siap = FOTO.item.filter((x) => x.status === 'ok').length;
  const selesai = FOTO.item.filter((x) => x.status === 'tersimpan' || x.status === 'gagal').length;
  const gagal = FOTO.item.filter((x) => x.status === 'gagal').length;
  if (siap < 2 && !selesai) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.className = 'foto-bar aksi'; wadah.prepend(bar); }
  bar.innerHTML = (siap >= 2 ? `<button type="button" class="primary" data-aksi="simpan-semua">Simpan semua yang siap (${siap})</button>` : '') +
    (gagal ? `<button type="button" data-aksi="ulang-gagal">Baca ulang yang gagal (${gagal})</button>` : '') +
    (selesai ? `<button type="button" data-aksi="bersih">Bersihkan yang selesai/gagal</button>` : '');
}
function buangKartu(it) {
  FOTO.item = FOTO.item.filter((x) => x !== it);
  const el = $(`#foto-hasil [data-fid="${it.id}"]`);
  if (el) el.remove();
  renderFotoBar();
}
async function cocokkanUlang(it, el) {
  const k = Object.fromEntries([...el.querySelectorAll('[data-k]')].map((s) => [s.dataset.k, s.value]));
  if (!k.jenis || !k.gelombang || !k.warna) { fotoMsg('Pilih formulir, gelombang, dan warna dulu.'); return; }
  const btn = el.querySelector('[data-aksi="cocok"]');
  btn.disabled = true;
  try {
    const mentah = (it.hasil && it.hasil.mentah) || [];
    const h0 = it.hasil || {};
    terimaHasil(it, { ...(await Api.call('foto.cocokkan', { pin: pin(), kegiatanId: S.kid, ...k, mentah, catatan: h0.catatan || '', kualitas: h0.kualitas || '', masalah: h0.masalah || '' })), ai: h0.ai, cadangan: h0.cadangan, gagalAi: h0.gagalAi });
    renderKartu(it);
    renderFotoBar();
    fotoMsg(it.status === 'ok' ? `${it.label}: dicocokkan ke gelombang ${it.hasil.gelombang} ${it.hasil.warna}.` : it.pesan);
  } catch (err) {
    btn.disabled = false;
    fotoMsg((err && err.message) || 'Gagal mencocokkan.');
    if (err && err.code === 'auth') showError(err);
  }
}
/** Simpan baris yang dicentang pada satu kartu; true bila berhasil. */
async function simpanKartu(it, el) {
  const h = it.hasil;
  const kolom = FOTO_KOLOM[h.jenis];
  const updates = [];
  const salah = [];
  el.querySelectorAll('tr[data-id]').forEach((tr) => {
    if (!tr.querySelector('[data-pilih]').checked) return;
    const patch = {};
    kolom.forEach(([f, label, bulat]) => {
      const r = parseNum(tr.querySelector(`[data-f="${f}"]`).value, bulat);
      if (!r.ok) salah.push(`${label} (${tr.querySelector('.name').firstChild.textContent})`);
      else if (r.v !== null) patch[f] = r.v;
    });
    if (Object.keys(patch).length) updates.push({ id: tr.dataset.id, patch });
  });
  if (salah.length) { fotoMsg(`${it.label}: angka tidak valid: ${salah.join(', ')}.`); return false; }
  if (!updates.length) { fotoMsg(`${it.label}: belum ada baris dicentang yang berisi nilai.`); return false; }
  const oleh = {};
  FOTO_POS[h.jenis].forEach((pos) => { const id = testorIdKelompok(pos, h.warna); if (id) oleh[pos] = id; });
  el.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  fotoMsg(`Menyimpan ${it.label}…`);
  try {
    const res = await Api.call('peserta.updateMany', { pin: pin(), kegiatanId: S.kid, sumber: 'foto', oleh, updates });
    res.forEach((r) => S.peserta.set(r.peserta.id, r.peserta));
    it.status = 'tersimpan';
    it.pesan = `${res.length} peserta tersimpan · Formulir ${h.jenis} · gelombang ${h.gelombang} ${h.warna}.`;
    it.gambar = '';
    it.hasil = null;
    renderKartu(it);
    renderFotoBar();
    fotoMsg(it.pesan);
    onData();
    return true;
  } catch (err) {
    el.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    fotoMsg((err && err.message) || 'Gagal menyimpan.');
    if (err && err.code === 'auth') showError(err);
    return false;
  }
}
async function onFotoHasilKlik(e) {
  const zoom = e.target.closest('[data-zoom]');
  if (zoom) { zoom.classList.toggle('besar'); return; }
  const b = e.target.closest('button[data-aksi]');
  if (!b) return;
  const aksi = b.dataset.aksi;
  if (aksi === 'simpan-semua') {
    for (const it of FOTO.item.filter((x) => x.status === 'ok')) {
      if (!(await simpanKartu(it, $(`#foto-hasil [data-fid="${it.id}"]`)))) break;
    }
    return;
  }
  if (aksi === 'ulang-gagal') {
    FOTO.item.filter((x) => x.status === 'gagal').forEach((x) => { x.status = 'antri'; x.pesan = ''; renderKartu(x); });
    renderFotoBar();
    prosesAntrean();
    return;
  }
  if (aksi === 'bersih') { FOTO.item.filter((x) => x.status === 'tersimpan' || x.status === 'gagal').forEach(buangKartu); return; }
  const el = b.closest('[data-fid]');
  const it = el && fotoItem(el.dataset.fid);
  if (!it) return;
  if (aksi === 'hapus') buangKartu(it);
  else if (aksi === 'ulang') { it.status = 'antri'; it.pesan = ''; renderKartu(it); prosesAntrean(); }
  else if (aksi === 'cocok') cocokkanUlang(it, el);
  else if (aksi === 'simpan') simpanKartu(it, el);
}
function onFotoHasilUbah(e) {
  const gel = e.target.closest('select[data-k="gelombang"]');
  if (!gel) return;
  const war = gel.parentElement.querySelector('select[data-k="warna"]');
  war.innerHTML = '<option value="">Warna?</option>' + opsi(warnaFoto(gel.value), war.value);
}
/* Kamera di dalam halaman: tab tidak ditinggalkan, jadi HP tidak memuat ulang halaman setelah memotret. */
async function bukaKamera() {
  if (noKegiatan()) return;
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia || !window.HTMLDialogElement) { $('#foto-file-kamera').click(); return; }
  try {
    FOTO.stream = await md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
  } catch (err) {
    fotoMsg('Kamera di halaman tidak bisa dibuka (izin kamera ditolak?). Memakai kamera bawaan HP.');
    $('#foto-file-kamera').click();
    return;
  }
  const v = $('#kamera-video');
  v.srcObject = FOTO.stream;
  FOTO.jepret = 0;
  $('#kamera-n').textContent = '0 foto';
  $('#kamera').showModal();
  try { await v.play(); } catch { /* autoplay muted biasanya diizinkan */ }
}
function tutupKamera() {
  if (FOTO.stream) FOTO.stream.getTracks().forEach((t) => t.stop());
  FOTO.stream = null;
  $('#kamera-video').srcObject = null;
  if ($('#kamera').open) $('#kamera').close();
  prosesAntrean();
}
function potret() {
  const v = $('#kamera-video');
  if (!v.videoWidth) return;
  FOTO.jepret += 1;
  tambahItem(keJpeg(v, v.videoWidth, v.videoHeight), `Foto ${FOTO.n + 1}`);
  $('#kamera-n').textContent = `${FOTO.jepret} foto`;
  const dlg = $('#kamera');
  dlg.classList.add('jepret');
  setTimeout(() => dlg.classList.remove('jepret'), 180);
  prosesAntrean();
}

/* Urutan kolom mengikuti lembar crosscheck panitia. */
const URUT_WARNA_CROSSCHECK = ['Merah', 'Kuning', 'Abu-abu', 'Hijau Muda', 'Hijau Tua'];
const CSS_CROSSCHECK = `@page{size:A4;margin:12mm 14mm}
  body{font:12pt/1.3 Arial,Arimo,sans-serif;color:#000;margin:0}
  .kop{width:100%}
  h2{font-size:14pt;text-align:center;margin:10px 0 2px}p{text-align:center;margin:0 0 12px}
  .t{width:100%;border-collapse:collapse;table-layout:fixed}
  .t th,.t td{border:1px solid #000;padding:6px 4px;text-align:center;vertical-align:middle}
  .t th{font-weight:700}.t td{height:15mm}.t td.g{font-weight:700}
  .catatan{text-align:left;margin-top:8px;font-size:10pt}`;
function cetakPlotting() {
  if (noKegiatan()) return;
  const m = meta();
  const ps = semua();
  const gels = uniq(ps.filter((p) => p.gelombang).map((p) => String(p.gelombang))).sort(natural);
  if (!gels.length) { showBanner('Belum ada peserta yang punya gelombang. Bagi nomor dada terlebih dahulu.'); return; }
  const warna = [...URUT_WARNA_CROSSCHECK, ...uniq(ps.map((p) => p.warna).filter((w) => w && !URUT_WARNA_CROSSCHECK.includes(w)))];
  const isiSel = (g, w) => ringkasNomor(ps.filter((p) => String(p.gelombang) === g && p.warna === w).map((p) => p.noDada).filter((n) => n !== '' && n != null));
  const baris = gels.map((g) => `<tr><td class="g">${esc(ROMAWI(Number(g)) || g)}</td>${warna.map((w) => `<td>${esc(isiSel(g, w))}</td>`).join('')}</tr>`).join('');
  const tanpa = ps.filter((p) => !p.gelombang || !p.warna).length;
  const isi = `<img class="kop" src="${assetUrl('assets/kop.png')}" alt="Kop">
    <h2>CROSSCHECK NOMOR DADA PER GELOMBANG DAN WARNA</h2><p>${esc(m.periode || '')}${m.tanggal ? ' · ' + esc(tglPanjang(m.tanggal)) : ''}</p>
    <table class="t"><thead><tr><th style="width:14%">Gelombang</th>${warna.map((w) => `<th>${esc(w)}</th>`).join('')}</tr></thead><tbody>${baris}</tbody></table>
    ${tanpa ? `<div class="catatan">Catatan: ${tanpa} peserta belum punya gelombang/warna.</div>` : ''}`;
  cetakDokumen(`Crosscheck nomor dada · ${m.periode || ''}`, isi, CSS_CROSSCHECK);
}

/* ---------- dashboard admin ---------- */
function renderDashboard() {
  isiPilihanTensi();
  isiPilihanFoto();
  if (noKegiatan()) { $('#dash-stat').innerHTML = emptyState(); return; }
  const m = meta();
  const ps = semua();
  const hs = ps.map((p) => G.hitung(p));
  const stat = [
    ['Peserta', ps.length],
    ['Gelombang', uniq(ps.map((p) => String(p.gelombang || ''))).length],
    ['Nilai lengkap', hs.filter((x) => x.nka !== null).length],
    ['Lulus', hs.filter((x) => x.status === 'lulus').length],
    ['TTD peserta', ps.filter((p) => p.adaTtdPeserta === 'ya').length],
    ['Status', m.selesai ? 'Selesai' : 'Berjalan'],
  ];
  loadPegawai().then(drawKoor);
  loadTtdKoor(!ttdKoordinator() && Date.now() - (S.ttdKoorAt || 0) > 15000);
  drawKoor();
  $('#dash-stat').innerHTML = stat.map(([k, v]) => `<div class="panel"><small class="note">${esc(k)}</small><b>${esc(v)}</b></div>`).join('');
}

/* ---------- bantalan tanda tangan ---------- */
const TTD_W = 360;
const TTD_H = 144;
const TTD_MAX_CHARS = 44000;
function buatPad(canvas, onGores) {
  const st = { ctx: null, drawing: false, kosong: true };
  const titik = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)]; };
  function reset() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    st.ctx = canvas.getContext('2d');
    Object.assign(st.ctx, { lineWidth: 2.6 * dpr, lineCap: 'round', lineJoin: 'round', strokeStyle: '#111' });
    st.kosong = true;
    onGores(false);
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    st.drawing = true;
    const [x, y] = titik(e);
    st.ctx.beginPath(); st.ctx.moveTo(x, y); st.ctx.lineTo(x + 0.1, y + 0.1); st.ctx.stroke();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!st.drawing) return;
    e.preventDefault();
    const [x, y] = titik(e);
    st.ctx.lineTo(x, y); st.ctx.stroke();
    if (st.kosong) { st.kosong = false; onGores(true); }
  });
  const up = () => { st.drawing = false; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  /** PNG kecil berlatar transparan; diperkecil bila melebihi batas satu sel Sheets. */
  function ekspor() {
    for (const skala of [1, 0.75, 0.5]) {
      const out = document.createElement('canvas');
      out.width = Math.round(TTD_W * skala);
      out.height = Math.round(TTD_H * skala);
      out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
      const url = out.toDataURL('image/png');
      if (url.length <= TTD_MAX_CHARS) return url;
    }
    return null;
  }
  return { reset, ekspor };
}

/* ---------- masuk: satu formulir (nama + NIP + PIN), TTD bila belum ada ---------- */
const LG = { ttd: '', form: null, names: null };
function tampilLogin(step) {
  $('#v-login').hidden = step !== 'form';
  $('#v-ttd').hidden = step !== 'ttd';
  if (step === 'ttd') {
    S.padTestor.reset();
    $('#ttd-msg').textContent = '';
    $('#ttd-who').textContent = `${LG.form.nama}. Tanda tangan sekali untuk kegiatan ini; TTD ditempel pada lembar peserta di kolom seleksior.`;
  }
}
async function loadNamaTestor() {
  try {
    LG.names = await Api.call('testor.nama');
  } catch (e) { LG.names = []; /* tanpa daftar nama: kegiatan lama/admin tetap bisa masuk dengan PIN */ }
  drawNamaKotak();
}
function drawNamaKotak() {
  const names = LG.names || [];
  $('#lg-pilih').hidden = !names.length;
  const dipilih = $('#lg-nama').value.trim();
  $('#lg-terpilih').textContent = dipilih ? '· dipilih: ' + dipilih : '· klik nama Anda (admin: lewati)';
  $('#lg-grid').innerHTML = names
    .map((n) => `<button type="button" data-nama="${esc(n)}" class="${n === dipilih ? 'dipilih' : ''}" aria-pressed="${n === dipilih}"><b>${esc(n)}</b></button>`).join('');
}
function onNamaKotak(e) {
  const b = e.target.closest('button[data-nama]');
  if (!b) return;
  $('#lg-nama').value = $('#lg-nama').value === b.dataset.nama ? '' : b.dataset.nama;
  drawNamaKotak();
  $('#lg-nip').focus();
}
async function kirimMasuk() {
  const f = LG.form;
  const btn = $('#login-go');
  btn.disabled = true;
  $('#ttd-save').disabled = true;
  $('#login-msg').textContent = 'Memeriksa…';
  try {
    const res = await Api.call('testor.masuk', { nama: f.nama, nip: f.nip, pin: f.pin, ttd: LG.ttd || '' });
    LG.ttd = '';
    terimaLogin(f.pin, res, res.tugas || (res.me ? [res.me] : []));
  } catch (err) {
    if (err.code === 'ttd_perlu') { tampilLogin('ttd'); return; }
    tampilLogin('form');
    $('#login-msg').textContent = err.message;
  } finally { btn.disabled = false; }
}
function onLoginSubmit(e) {
  e.preventDefault();
  LG.form = { nama: $('#lg-nama').value.trim(), nip: $('#lg-nip').value.trim(), pin: $('#login-pin').value.trim() };
  LG.ttd = '';
  kirimMasuk();
}
function onTtdSave() {
  const t = S.padTestor.ekspor();
  if (!t) { $('#ttd-msg').textContent = 'Tanda tangan terlalu rumit. Tekan Ulangi dan buat lebih sederhana.'; return; }
  LG.ttd = t;
  $('#ttd-msg').textContent = 'Menyimpan…';
  kirimMasuk();
}

/* ---------- pos TTD Peserta ---------- */
function renderTtdPeserta() {
  const box = $('#cards-ttd');
  if (noKegiatan() || !S.peserta.size) { box.innerHTML = loadingOr(emptyState()); S.keys.t = ''; return; }
  const rows = filtered(false);
  const sig = S.kid + '|' + rows.map((p) => [p.id, p.nama, p.noDada, p.warna, p.adaTtdPeserta].join('~')).join('|');
  if (S.keys.t === sig) return;
  S.keys.t = sig;
  const sudah = rows.filter((p) => p.adaTtdPeserta === 'ya').length;
  box.innerHTML = rows.length ? `<p class="note" style="margin:0 0 6px;grid-column:1/-1">${sudah} dari ${rows.length} peserta sudah tanda tangan.</p>` +
    rows.map((p) => {
      const ada = p.adaTtdPeserta === 'ya';
      return `<article class="card tp${ada ? ' done' : ''}" data-id="${esc(p.id)}">${whoHtml(p)}<span class="sv saved">${ada ? '✓' : ''}</span><button type="button" data-ttdp ${!isAdmin() && meta().selesai ? 'disabled' : ''}>${ada ? 'Ulang' : 'TTD'}</button></article>`;
    }).join('') : '<p class="note">Tidak ada peserta yang cocok dengan filter.</p>';
}
function hasilRingkas(p) {
  const h = G.hitung(p);
  const baris = (label, raw, n) => `<tr><td>${label}</td><td class="n">${raw}</td><td class="n${typeof n === 'number' && n < G.BATAS_MATERI ? ' low' : ''}"><b>${fmt(n)}</b></td></tr>`;
  return `<thead><tr><th>Materi</th><th class="n">Hasil</th><th class="n">Nilai</th></tr></thead><tbody>
    ${baris('Lari 12 menit', h.meter === null ? '–' : fmt(h.meter) + ' m', h.nA)}
    ${baris('Push up', p.pushUp ?? '–', h.nPush)}${baris('Sit up', p.sitUp ?? '–', h.nSit)}
    ${baris('Shuttle run', p.shuttle === null || p.shuttle === undefined ? '–' : fmt(p.shuttle, 2) + ' dtk', h.nShuttle)}
    <tr><td><b>NKA</b></td><td class="n">${esc(h.huruf || '')}</td><td class="n"><b>${fmt(h.nka, 2) || '–'}</b></td></tr>
    <tr><td colspan="3"><span class="chip ${h.status}">${esc(h.keterangan)}</span></td></tr></tbody>`;
}
function bukaTtdPeserta(id) {
  const p = effective(id);
  S.tpId = id;
  $('#tp-who').innerHTML = whoHtml(p);
  $('#tp-hasil').innerHTML = hasilRingkas(p);
  $('#tp-msg').textContent = '';
  $('#tp-modal').hidden = false;
  S.padPeserta.reset();
}
function tutupTtdPeserta() { $('#tp-modal').hidden = true; S.tpId = null; }
async function simpanTtdPeserta() {
  const ttd = S.padPeserta.ekspor();
  if (!ttd) { $('#tp-msg').textContent = 'Tanda tangan terlalu rumit. Tekan Ulangi.'; return; }
  const btn = $('#tp-save');
  btn.disabled = true;
  $('#tp-msg').textContent = 'Menyimpan…';
  try {
    const res = await Api.call('peserta.ttdSimpan', { pin: pin(), kegiatanId: S.kid, testorId: S.me ? S.me.id : '', pesertaId: S.tpId, ttd });
    S.peserta.set(res.peserta.id, res.peserta);
    S.localAt.set(res.peserta.id, res.peserta.updatedAt || Date.now());
    if (isAdmin()) S.ttdPeserta.set(res.peserta.id, ttd);
    tutupTtdPeserta();
    renderTab();
  } catch (err) {
    if (err.code === 'selesai') { tutupTtdPeserta(); tandaiSelesai(); return; }
    $('#tp-msg').textContent = err.message; btn.disabled = false;
  }
}

/* ---------- routing & login ---------- */
function onData() { refreshFilters(); renderTab(); }
const TABS = ['dashboard', 'peserta', 'testor', 'garjas-a', 'garjas-b', 'rekap', 'lembar', 'ttdp', 'norma'];
const ADMIN_TABS = ['dashboard', 'lembar', 'peserta', 'testor'];
function allowedTabs() {
  if (isAdmin()) return TABS;
  if (S.tugasSaya.length) return [...new Set(S.tugasSaya.map((t) => POS[t.pos].tab))];
  return TABS.filter((t) => !ADMIN_TABS.includes(t));
}
function renderTab() {
  document.body.dataset.tab = S.tab;
  if (S.tab === 'layar') { renderLayar(); return; }
  if (!S.session) return;
  $$('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== S.tab; });
  $$('#tabs a').forEach((a) => { if (a.dataset.tab === S.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const aktif = $('#tabs a[aria-current]');
  if (aktif && aktif.offsetParent) { const nav = $('#tabs'); nav.scrollLeft = Math.max(0, aktif.offsetLeft - (nav.clientWidth - aktif.offsetWidth) / 2); }
  $('#filters').hidden = !['rekap', 'garjas-a', 'garjas-b', 'ttdp', 'lembar'].includes(S.tab);
  $('#kbar').hidden = S.tab === 'norma' || (!isAdmin() && S.tab !== 'rekap');
  $('#f-status-wrap').hidden = S.tab !== 'rekap';
  if (S.tab === 'rekap') renderRekap();
  if (S.tab === 'garjas-a') renderCards('#cards-a', cardA, 'a', headA);
  if (S.tab === 'garjas-b') renderCards('#cards-b', cardB, 'b', headB);
  if (S.tab === 'ttdp') renderTtdPeserta();
  if (S.tab === 'lembar') {
    renderLembar();
    if (meta().selesai && !S.lembarMuat) {
      S.lembarMuat = true;
      Promise.all([loadTugas(true), loadTtdPeserta(), loadTtdKoor(true)]).then(() => { S.lembarMuat = false; S.keys.lb = ''; if (S.tab === 'lembar') renderLembar(); });
    }
  }
  if (S.tab === 'peserta') { renderPesertaList(); renderRompi(); loadMaster().then(renderMaster); }
  if (S.tab === 'testor') renderTestorTab();
  if (S.tab === 'dashboard') renderDashboard();
}
function route() {
  if (S.tab === 'layar') return;
  const h = location.hash.slice(1);
  const allowed = allowedTabs();
  const prev = S.tab;
  S.tab = allowed.includes(h) ? h : allowed[0];
  renderTab();
  if (S.tab === 'dashboard' && prev !== 'dashboard' && !ttdKoordinator()) loadTtdKoor(true);
  if (S.tab === 'rekap' && isAdmin()) loadTugas(true).then((baru) => { if (baru && S.tab === 'rekap') renderRekap(); });
  if (S.tab === 'peserta' && isAdmin()) loadRompi(true).then((baru) => { if (baru && S.tab === 'peserta') { renderRompi(); renderVests(); } });
}
function showApp() {
  $('#v-login').hidden = true;
  $('#v-ttd').hidden = true;
  $('#nav').hidden = false;
  $('#who-bar').hidden = false;
  document.body.classList.toggle('role-testor', !isAdmin());
  $('#who').textContent = S.me ? `${S.me.nama} · ${S.tugasSaya.map((t) => POS[t.pos].label + (t.warna ? ' ' + t.warna : '')).join(', ')}` : (isAdmin() ? 'Admin' : 'Testor');
  const tabs = allowedTabs();
  $$('#tabs a').forEach((a) => { a.hidden = !tabs.includes(a.dataset.tab); });
  const materiSaya = S.tugasSaya.map((t) => POS[t.pos].materi).filter(Boolean);
  $$('#seg-b button').forEach((x) => { x.hidden = materiSaya.length > 0 && !materiSaya.includes(x.dataset.m); });
  $('#seg-b').hidden = materiSaya.length === 1;
  if (materiSaya.length) {
    S.materi = materiSaya[0];
    $$('#seg-b button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.m === S.materi)));
  }
  const berwarna = S.tugasSaya.find((t) => t.warna);
  S.warnaAwal = berwarna ? berwarna.warna.split(',')[0].trim() : '';
  S.gelAwal = S.tugasSaya.length > 0;
  renderKegiatanSel();
  route();
}
function masuk(res) {
  showBanner('');
  showApp();
  if (res.role === 'testor' && (res.kegiatan[0] || {}).selesai) setTimeout(() => showBanner('Kegiatan ini sudah dinyatakan selesai oleh admin. Input dikunci.'), 0);
  if (res.role === 'testor') selectKegiatan(res.kegiatanId);
  else pickDefaultKegiatan();
}
function terimaLogin(pinValue, res, tugas) {
  S.session = { pin: pinValue, role: res.role };
  S.kegiatan = new Map(res.kegiatan.map((k) => [k.id, k]));
  S.testors = res.testor || [];
  S.loginRes = res;
  S.tugasSaya = tugas || [];
  S.me = S.tugasSaya[0] || null;
  store.set(SESSION_KEY, JSON.stringify({ pin: pinValue, testorIds: S.tugasSaya.map((t) => t.id) }));
  masuk(res);
}
/** Masuk ulang dari sesi tersimpan di perangkat ini. */
async function login(pinValue, savedIds) {
  const res = await Api.call('login', { pin: pinValue });
  const tugas = (res.testor || []).filter((t) => savedIds.includes(t.id));
  if (res.role === 'testor' && (res.testor || []).length && !tugas.length) {
    throw { code: 'perlu_nama', message: 'Penugasan Anda berubah. Masuk kembali dengan nama, NIP, dan PIN.' };
  }
  terimaLogin(pinValue, res, tugas);
}
function showLogin(msg) {
  clearInterval(S.pollTimer);
  $$('[data-view]').forEach((v) => { v.hidden = true; });
  $('#nav').hidden = true; $('#kbar').hidden = true; $('#filters').hidden = true; $('#who-bar').hidden = true;
  $('#login-msg').textContent = msg || '';
  $('#login-pin').value = '';
  tampilLogin('form');
  loadNamaTestor();
}
function logout() {
  if ((S.pending.size || S.inflight.size) && !confirm('Masih ada nilai yang belum tersimpan di server. Tetap keluar? (nilai itu tetap disimpan di HP ini dan dikirim saat masuk lagi)')) return;
  S.session = null;
  S.me = null;
  S.tugasSaya = [];
  S.testors = [];
  store.set(SESSION_KEY, null);
  S.kid = null;
  S.peserta = new Map();
  showLogin('Anda sudah keluar.');
}
/* ---------- boot ---------- */
async function checkUpdate() {
  if (!APP_VERSION) return;
  try {
    const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    const { version } = await res.json();
    if (!version || version === APP_VERSION) return;
    const sibuk = S.pending.size || S.inflight.size || fotoSibuk() || (document.activeElement && document.activeElement.matches('input,select,textarea'));
    if (S.tab === 'layar' || !sibuk) location.reload();
  } catch (e) { /* offline: dicoba lagi pada pemeriksaan berikutnya */ }
}
function bindUi() {
  $('#p-warna').innerHTML = G.WARNA_DADA.map((w) => `<option>${w}</option>`).join('');
  ['#f-gel', '#f-warna', '#f-prodi', '#f-jk', '#f-status'].forEach((s) => $(s).addEventListener('change', renderTab));
  $('#f-q').addEventListener('input', renderTab);
  ['#cards-a', '#cards-b'].forEach((s) => { $(s).addEventListener('input', onCardInput); $(s).addEventListener('click', onStep); });
  $('#seg-b').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    S.materi = b.dataset.m;
    $$('#seg-b button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderTab();
  });
  $('#login-form').addEventListener('submit', onLoginSubmit);
  S.padTestor = buatPad($('#ttd-canvas'), (ada) => { $('#ttd-save').disabled = !ada; });
  S.padPeserta = buatPad($('#tp-canvas'), (ada) => { $('#tp-save').disabled = !ada; });
  $('#m-koor-sel').addEventListener('change', onKoorSel);
  $('#kr-link').addEventListener('click', buatLinkKoor);
  $('#kr-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#kr-url').textContent); $('#kr-copy').textContent = 'Tersalin'; }
    catch { $('#kr-copy').textContent = 'Salin manual'; }
    setTimeout(() => { $('#kr-copy').textContent = 'Salin'; }, 2000);
  });
  $('#kr-hapus').addEventListener('click', hapusTtdKoor);
  $('#ttd-clear').addEventListener('click', () => S.padTestor.reset());
  $('#ttd-save').addEventListener('click', onTtdSave);
  $('#ttd-back').addEventListener('click', () => { LG.ttd = ''; tampilLogin('form'); $('#login-msg').textContent = ''; });
  $('#ts-acak').addEventListener('click', onAcakKelompok);
  $('#lg-grid').addEventListener('click', onNamaKotak);
  $('#klp-cetak').addEventListener('click', cetakPlotting);
  $('#dash-cetak').addEventListener('click', cetakPlotting);
  $$('button[data-formulir]').forEach((b) => b.addEventListener('click', () => cetakFormulir(b.dataset.formulir)));
  $('#tensi-cetak').addEventListener('click', cetakTensi);
  $('#foto-kamera').addEventListener('click', bukaKamera);
  $('#foto-galeri').addEventListener('click', () => $('#foto-file-galeri').click());
  ['#foto-file-kamera', '#foto-file-galeri'].forEach((id) => $(id).addEventListener('change', onFotoFile));
  $('#foto-gel').addEventListener('change', isiWarnaFoto);
  $('#foto-hasil').addEventListener('click', onFotoHasilKlik);
  $('#foto-hasil').addEventListener('change', onFotoHasilUbah);
  $('#kamera-potret').addEventListener('click', potret);
  $('#kamera-tutup').addEventListener('click', tutupKamera);
  $('#kamera').addEventListener('close', tutupKamera);
  $('#d-prodi').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-geser]');
    if (b) geserProdi(b.dataset.geser, Number(b.dataset.arah));
    else if (e.target.closest('#d-prodi-baku')) simpanUrutProdi('');
  });
  $('#d-urut').addEventListener('change', renderUrutProdi);
  $('#cards-ttd').addEventListener('click', (e) => { const b = e.target.closest('button[data-ttdp]'); if (b) bukaTtdPeserta(b.closest('[data-id]').dataset.id); });
  $('#tp-clear').addEventListener('click', () => S.padPeserta.reset());
  $('#tp-save').addEventListener('click', simpanTtdPeserta);
  $('#tp-close').addEventListener('click', tutupTtdPeserta);
  $('#lb-arsip').addEventListener('click', exportArsip);
  $('#rompi-warna').innerHTML = G.WARNA_DADA.map((w) => `<option>${esc(w)}</option>`).join('');
  $('#rompi-warna').addEventListener('change', renderRompi);
  $('#rompi-isi').addEventListener('click', onRompiIsi);
  $('#rompi-grid').addEventListener('click', onRompiKlik);
  $('#rompi-tambah').addEventListener('submit', onRompiTambah);
  $('#lb-gerbang').addEventListener('click', onSelesaiKlik);
  $('#pg-pos').innerHTML = Object.entries(POS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  $('#pg-warna').innerHTML = ['', ...G.WARNA_DADA].map((w) => `<option value="${esc(w)}">${esc(w || 'Semua kelompok')}</option>`).join('');
  $('#pg-warna').addEventListener('change', drawTestor);
  $('#klp-warna').innerHTML = G.WARNA_DADA.map((w) => `<option>${esc(w)}</option>`).join('');
  $('#klp-gel').addEventListener('input', renderKelompok);
  $('#klp-warna').addEventListener('change', renderKelompok);
  $('#klp-add').addEventListener('submit', onKelompokTambah);
  $('#klp-list').addEventListener('click', onKelompokKlik);
  $('#pg-pos').addEventListener('change', drawTestor);
  $('#pg-q').addEventListener('input', drawTestor);
  $('#pg-list').addEventListener('click', onPegawaiClick);
  $('#ts-list').addEventListener('change', onTugasChange);
  $('#ts-list').addEventListener('click', onTugasClick);
  $('#logout').addEventListener('click', logout);
  $('#k-sel').addEventListener('change', (e) => selectKegiatan(e.target.value || null));
  $('#k-new-btn').addEventListener('click', openNewKegiatan);
  $('#k-new-cancel').addEventListener('click', () => { $('#k-new').hidden = true; });
  $('#k-new').addEventListener('submit', onCreateKegiatan);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-new]')) openNewKegiatan(); });
  $('#form-p').addEventListener('submit', onSubmitPeserta);
  $('#p-cancel').addEventListener('click', () => fillForm(null));
  $('#p-list').addEventListener('click', onPesertaListClick);
  $('#p-list').addEventListener('input', onQuickEdit);
  ['#t-tingkat', '#t-prodi', '#t-jk'].forEach((s) => $(s).addEventListener('change', renderMaster));
  $('#t-q').addEventListener('input', renderMaster);
  $('#t-list').addEventListener('change', onMasterClick);
  $('#t-add').addEventListener('click', onAddMaster);
  $('#d-go').addEventListener('click', onAturDada);
  $('#d-max').addEventListener('input', renderVests);
  $('#k-del').addEventListener('click', onDeleteKegiatan);
  $('#k-pin-reset').addEventListener('click', onResetPin);
  $('#k-layar-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#k-layar').textContent); $('#k-layar-copy').textContent = 'Tersalin'; }
    catch { $('#k-layar-copy').textContent = 'Salin manual'; }
    setTimeout(() => { $('#k-layar-copy').textContent = 'Salin'; }, 2000);
  });
  META_KEYS.forEach((k) => $('#m-' + k).addEventListener('change', saveMeta));
  $('#lembar-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-sheet]'); if (b) printSheets([effective(b.dataset.sheet)]); });
  $('#lb-dl').addEventListener('click', () => printSheets(filtered(false)));
  $('#calc').addEventListener('input', renderCalc);
  $('#l-gel').addEventListener('change', () => { S.keys.l = ''; renderLayar(); });
  const fsBtn = $('#l-full');
  fsBtn.hidden = !document.documentElement.requestFullscreen;
  fsBtn.addEventListener('click', () => { document.documentElement.requestFullscreen().catch(() => { fsBtn.hidden = true; }); });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', (e) => {
    if (!S.pending.size && !S.inflight.size) return;
    [...S.pending.keys()].forEach(flush);
    e.preventDefault();
  });
  setInterval(tickClock, 1000);
  setInterval(checkUpdate, UPDATE_CHECK_MS);
  requestAnimationFrame(autoScroll);
}

async function boot() {
  bindUi();
  fillForm(null);
  renderNorma();
  if (!Api.configured()) {
    showBanner('API belum diatur. Isi API_URL di config.js dengan URL Web App Apps Script (lihat README).');
    return;
  }
  const kode = new URLSearchParams(location.search).get('layar');
  if (kode) { startLayar(kode); return; }
  const ttdk = new URLSearchParams(location.search).get('ttdk');
  if (ttdk) { startTtdKoor(ttdk); return; }
  let saved = null;
  try { saved = JSON.parse(store.get(SESSION_KEY) || 'null'); } catch { saved = null; }
  if (!saved || !saved.pin) { showLogin(); return; }
  try { await login(saved.pin, saved.testorIds || (saved.testorId ? [saved.testorId] : [])); }
  catch (e) { showLogin(e.code === 'auth' ? 'PIN sudah tidak berlaku. Masukkan PIN baru.' : e.message); }
}
boot();
})();
