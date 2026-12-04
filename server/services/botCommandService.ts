import { listBarang } from '../db/masterRepo.ts';
import { getActiveDbMode } from '../db/pool.ts';
import { getAgingReport, getDashboardAnalytics } from '../db/reportRepo.ts';
import { getSettings } from '../db/repository.ts';

function formatRupiah(value: number): string {
  const num = Number.isFinite(value) ? Math.round(value) : 0;
  return `Rp ${num.toLocaleString('id-ID')}`;
}

function formatQty(value: number): string {
  const num = Number.isFinite(value) ? Number(value) : 0;
  return Number.isInteger(num) ? num.toLocaleString('id-ID') : num.toFixed(2);
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthStartIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function buildMenuText(storeName: string): string {
  return [
    `🤖 *Bot Asisten ${storeName}*`,
    '',
    'Perintah yang tersedia:',
    '• */omzet* — Ringkasan omzet hari ini & bulan ini',
    '• */stok <kata>* — Cek stok & harga barang (contoh: `/stok busi`)',
    '• */kritis* — Daftar barang stok menipis/habis',
    '• */piutang* — Ringkasan tagihan piutang pelanggan',
    '• */hutang* — Ringkasan tagihan hutang supplier',
    '• */info* — Status toko & koneksi database',
    '• */id* — Lihat ID pengirim chat ini',
    '• */menu* — Tampilkan daftar perintah',
  ].join('\n');
}

export async function buildDailyRecapMessage(): Promise<string> {
  const today = getTodayIsoLocal();
  const monthStart = getMonthStartIsoLocal();
  const [settings, daily, monthly] = await Promise.all([
    getSettings(),
    getDashboardAnalytics(today, today),
    getDashboardAnalytics(monthStart, today),
  ]);

  const storeName = settings.nama_perusahaan || 'TOKO';
  const rDay = daily.ringkasan;
  const rMonth = monthly.ringkasan;

  return [
    `📊 *Ringkasan Omzet ${storeName}*`,
    `Tanggal: ${today}`,
    '',
    '*Hari Ini:*',
    `• Faktur Jual: ${rDay.jumlahFakturJual}`,
    `• Omzet: ${formatRupiah(rDay.omzetPenjualan)}`,
    `• Est. Laba Kotor: ${formatRupiah(rDay.estimasiLabaKotor)}`,
    `• Pembelian: ${formatRupiah(rDay.totalPembelian)} (${rDay.jumlahFakturBeli} faktur)`,
    '',
    `*Bulan Ini (${monthStart} s.d. ${today}):*`,
    `• Faktur Jual: ${rMonth.jumlahFakturJual}`,
    `• Total Omzet: ${formatRupiah(rMonth.omzetPenjualan)}`,
    `• Est. Laba Kotor: ${formatRupiah(rMonth.estimasiLabaKotor)}`,
    '',
    '*Posisi Saat Ini:*',
    `• Nilai Stok: ${formatRupiah(rMonth.nilaiPersediaan)} (${rMonth.jumlahBarang} barang)`,
    `• Stok Menipis: ${rMonth.stokMinimumCount} barang`,
    `• Piutang Belum Lunas: ${formatRupiah(rMonth.totalPiutang)}`,
    `• Hutang Belum Lunas: ${formatRupiah(rMonth.totalHutang)}`,
  ].join('\n');
}

export async function executeBotCommand(rawInput: string): Promise<string> {
  const text = (rawInput || '').trim();
  const settings = await getSettings();
  const storeName = settings.nama_perusahaan || 'TOKO';

  if (!text) {
    return buildMenuText(storeName);
  }

  // Strip @botusername suffix in Telegram group commands like /omzet@my_toko_bot
  const normalized = text.replace(/^(\/[a-zA-Z0-9_]+)@[a-zA-Z0-9_]+/, '$1').trim();
  const parts = normalized.split(/\s+/);
  const rawCmd = (parts[0] || '').toLowerCase();
  const arg = parts.slice(1).join(' ').trim();

  if (
    rawCmd === '/start' ||
    rawCmd === '/menu' ||
    rawCmd === '/help' ||
    rawCmd === '/bantuan' ||
    rawCmd === 'menu' ||
    rawCmd === 'help' ||
    rawCmd === 'bantuan'
  ) {
    return buildMenuText(storeName);
  }

  if (rawCmd === '/omzet' || rawCmd === 'omzet' || rawCmd === '/rekap' || rawCmd === 'rekap') {
    return buildDailyRecapMessage();
  }

  if (rawCmd === '/stok' || rawCmd === 'stok' || rawCmd === '/cek' || rawCmd === 'cek') {
    if (!arg) {
      return [
        'Ketik nama/kode barang setelah perintah.',
        'Contoh: */stok busi* atau */stok 10W-40*',
      ].join('\n');
    }
    const items = await listBarang(false);
    const q = arg.toLowerCase();
    const matched = items
      .filter(
        (b) =>
          b.kode.toLowerCase().includes(q) ||
          b.nama.toLowerCase().includes(q) ||
          (b.barcode || '').toLowerCase().includes(q) ||
          (b.merek || '').toLowerCase().includes(q)
      )
      .slice(0, 10);

    if (matched.length === 0) {
      return `Barang dengan kata kunci "${arg}" tidak ditemukan.`;
    }

    const lines = [`📦 *Hasil Cek Stok "${arg}"* (${matched.length} teratas):`, ''];
    for (const b of matched) {
      const status = b.stok_total <= b.stok_minimum ? '⚠️ MENIPIS' : '✅ AMAN';
      lines.push(`• *[${b.kode}] ${b.nama}*`);
      lines.push(
        `  Stok: *${formatQty(b.stok_total)} ${b.satuan_kode || ''}* (Min: ${formatQty(b.stok_minimum)}) ${status}`
      );
      lines.push(`  Harga Jual: ${formatRupiah(b.harga_jual)}`);
    }
    return lines.join('\n');
  }

  if (rawCmd === '/kritis' || rawCmd === 'kritis' || rawCmd === '/stokmin' || rawCmd === 'stokmin') {
    const items = await listBarang(false);
    const lowItems = items
      .filter((b) => b.stok_total <= b.stok_minimum)
      .sort((a, b) => (a.stok_total - a.stok_minimum) - (b.stok_total - b.stok_minimum));

    if (lowItems.length === 0) {
      return `✅ Semua stok barang di *${storeName}* saat ini masih aman di atas batas minimum.`;
    }

    const top = lowItems.slice(0, 15);
    const lines = [`⚠️ *Stok Menipis / Habis (${lowItems.length} barang)*:`, ''];
    for (const b of top) {
      lines.push(
        `• [${b.kode}] ${b.nama}: *${formatQty(b.stok_total)} ${b.satuan_kode || ''}* (Min ${formatQty(b.stok_minimum)})`
      );
    }
    if (lowItems.length > top.length) {
      lines.push('', `...dan ${lowItems.length - top.length} barang lainnya.`);
    }
    return lines.join('\n');
  }

  if (rawCmd === '/piutang' || rawCmd === 'piutang') {
    const aging = await getAgingReport('PIUTANG');
    if (aging.rows.length === 0) {
      return `✅ Tidak ada piutang pelanggan yang belum lunas di *${storeName}*.`;
    }
    const top = aging.rows.slice(0, 10);
    const lines = [
      `🧾 *Ringkasan Piutang Pelanggan*`,
      `Total Piutang: *${formatRupiah(aging.totalSisa)}* (${aging.rows.length} faktur)`,
      '',
      'Daftar teratas:',
    ];
    for (const r of top) {
      const telat = r.hari_telat > 0 ? ` — Telat ${r.hari_telat} hr` : '';
      lines.push(`• ${r.mitra_nama} (${r.no_bukti}): *${formatRupiah(r.sisa)}*${telat}`);
    }
    if (aging.rows.length > top.length) {
      lines.push('', `...dan ${aging.rows.length - top.length} faktur lainnya.`);
    }
    return lines.join('\n');
  }

  if (rawCmd === '/hutang' || rawCmd === 'hutang') {
    const aging = await getAgingReport('HUTANG');
    if (aging.rows.length === 0) {
      return `✅ Tidak ada hutang supplier yang belum lunas di *${storeName}*.`;
    }
    const top = aging.rows.slice(0, 10);
    const lines = [
      `💳 *Ringkasan Hutang Supplier*`,
      `Total Hutang: *${formatRupiah(aging.totalSisa)}* (${aging.rows.length} faktur)`,
      '',
      'Daftar teratas:',
    ];
    for (const r of top) {
      const telat = r.hari_telat > 0 ? ` — Telat ${r.hari_telat} hr` : '';
      lines.push(`• ${r.mitra_nama} (${r.no_bukti}): *${formatRupiah(r.sisa)}*${telat}`);
    }
    if (aging.rows.length > top.length) {
      lines.push('', `...dan ${aging.rows.length - top.length} faktur lainnya.`);
    }
    return lines.join('\n');
  }

  if (rawCmd === '/info' || rawCmd === 'info') {
    const dbMode = getActiveDbMode() === 'postgresql' ? 'PostgreSQL' : 'Penyimpanan Lokal (Preview)';
    return [
      `ℹ️ *Info Sistem ${storeName}*`,
      `• Mode Database: ${dbMode}`,
      `• Waktu Server: ${new Date().toLocaleString('id-ID')}`,
      '• Ketik */menu* untuk melihat daftar perintah.',
    ].join('\n');
  }

  return [
    `Perintah "${text}" tidak dikenali.`,
    '',
    buildMenuText(storeName),
  ].join('\n');
}
