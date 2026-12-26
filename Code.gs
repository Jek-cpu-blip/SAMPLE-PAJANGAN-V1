/**
 * Monitoring Sales Person - Mitra10 Yogyakarta
 * Penyimpanan di Google Sheet: jadwal/roster, budget, data penjualan (SDR) hasil import, dan log perubahan.
 *
 * Cara pasang (ringkas):
 *  1. Buat Google Sheet baru -> Extensions -> Apps Script.
 *  2. Ganti isi Code.gs dengan file ini, lalu tambahkan file HTML bernama "Index" (isi dari Index.html).
 *  3. Deploy -> New deployment -> Web app. Execute as: Me. Who has access: sesuai kebutuhan tim.
 *  4. Buka URL web app. Semua perubahan tersimpan otomatis di spreadsheet ini.
 */
const SHEET_STORE = '_store';   // data mentah (JSON terpotong per 45.000 karakter)
const SHEET_LOG = 'Log';        // riwayat perubahan
const SHEET_JADWAL = 'Jadwal';  // salinan jadwal yang mudah dibaca
const CHUNK = 45000;
const KEYS = ['ros', 'sdr'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Monitoring Sales Person - Mitra10 Yogyakarta')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function ss_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SS_ID');
  if (id) return SpreadsheetApp.openById(id);
  ss = SpreadsheetApp.create('Monitoring Sales Person - Data');
  props.setProperty('SS_ID', ss.getId());
  return ss;
}

function sheet_(name, header) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (header) { sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold'); sh.setFrozenRows(1); }
  }
  return sh;
}

/** Dipanggil halaman saat dibuka: mengembalikan {ros: '<json>', sdr: '<json>'} */
function loadStore() {
  var sh = sheet_(SHEET_STORE, ['key', 'part', 'chunk', 'updated']);
  var last = sh.getLastRow();
  var out = {};
  if (last < 2) return out;
  var rows = sh.getRange(2, 1, last - 1, 3).getValues();
  var parts = {};
  rows.forEach(function (r) {
    if (!parts[r[0]]) parts[r[0]] = [];
    parts[r[0]][Number(r[1])] = String(r[2]);
  });
  Object.keys(parts).forEach(function (k) { out[k] = parts[k].join(''); });
  return out;
}

/** Dipanggil halaman setiap ada perubahan (sudah di-debounce): key = 'ros' | 'sdr' */
function saveStore(key, json, note) {
  if (KEYS.indexOf(key) < 0) throw new Error('Key tidak dikenal: ' + key);
  JSON.parse(json); // validasi
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(SHEET_STORE, ['key', 'part', 'chunk', 'updated']);
    var last = sh.getLastRow();
    var keep = [];
    if (last > 1) {
      keep = sh.getRange(2, 1, last - 1, 4).getValues().filter(function (r) { return r[0] !== key; });
    }
    var now = new Date();
    var add = [];
    for (var i = 0, p = 0; i < json.length; i += CHUNK, p++) add.push([key, p, json.substr(i, CHUNK), now]);
    if (last > 1) sh.getRange(2, 1, last - 1, 4).clearContent();
    var all = keep.concat(add);
    if (all.length) sh.getRange(2, 1, all.length, 4).setValues(all);
    if (key === 'ros') writeJadwal_(JSON.parse(json));
    log_(key, note);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, saved: new Date().toISOString() };
}

function log_(key, note) {
  var sh = sheet_(SHEET_LOG, ['Waktu', 'Pengguna', 'Data', 'Perubahan']);
  var user = '';
  try { user = Session.getActiveUser().getEmail(); } catch (e) {}
  sh.appendRow([new Date(), user || '-', key === 'ros' ? 'Jadwal/Budget' : 'Data penjualan (SDR)', note || '']);
}

/** Salinan jadwal agar mudah dibaca/dipakai di Sheet */
function writeJadwal_(o) {
  var sh = sheet_(SHEET_JADWAL);
  var sm = o.SM || { y: 2026, m: 11 };
  var nd = new Date(sm.y, sm.m, 0).getDate();
  var head = ['Nama', 'Kode', 'Zona', 'Brand/Jabatan', 'Hari kerja', 'Budget harian', 'Budget bulanan'];
  for (var d = 1; d <= nd; d++) head.push('Tgl ' + d);
  var lab = { p: 'P', j: 'JP', s: 'S', o: 'OFF' };
  var rows = (o.ROS || []).map(function (p) {
    var days = String(p.o).slice(0, nd).split('');
    var hk = days.filter(function (c) { return c !== 'o'; }).length;
    var bh = (o.ZD && o.ZD[p.z]) || 0;
    var bm = hk ? Math.max(bh * hk, (o.MM && o.MM[p.z]) || 0) : 0;
    return [p.n, p.c ? 'S80000-0000000' + p.c : '', p.z, p.b, hk, bh, bm].concat(days.map(function (c) { return lab[c] || 'OFF'; }));
  });
  sh.clear();
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  if (rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  sh.getRange(2, 6, Math.max(rows.length, 1), 2).setNumberFormat('#,##0');
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  sh.getRange(rows.length + 3, 1).setValue('Jadwal ' + sm.m + '/' + sm.y + ' - diperbarui ' + new Date().toLocaleString('id-ID'));
}

/** Opsional: jalankan sekali dari editor untuk memberi izin akses & membuat sheet awal */
function setup() {
  sheet_(SHEET_STORE, ['key', 'part', 'chunk', 'updated']);
  sheet_(SHEET_LOG, ['Waktu', 'Pengguna', 'Data', 'Perubahan']);
  return ss_().getUrl();
}
