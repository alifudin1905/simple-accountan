import type { Pool } from 'pg';
import { nextId } from './masterRepo.ts';
import { formatIsoDate, loadStoreWithTrx, roundMoney, roundQty, runTrxDb, saveStoreWithTrx } from './trxCore.ts';

export type ReportMode = 'HARIAN' | 'DAFTAR_FAKTUR' | 'RINCIAN_FAKTUR' | 'RINCIAN_BARANG';

export interface SalesReportFilter {
  tglMulai: string;
  tglSelesai: string;
  mode: ReportMode;
  gudangId?: number;
  pelangganId?: number;
  salesId?: number;
  caraBayar?: string;
  status?: string;
  hanyaRetur?: boolean;
  q?: string;
}

export interface PurchaseReportFilter {
  tglMulai: string;
  tglSelesai: string;
  mode: ReportMode;
  gudangId?: number;
  supplierId?: number;
  caraBayar?: string;
  status?: string;
  hanyaRetur?: boolean;
  q?: string;
}

export interface InventoryReportFilter {
  mode: 'SAAT_INI' | 'HISTORIS';
  perTanggal?: string;
  gudangId?: number;
  kategoriId?: number;
  hanyaMinimum?: boolean;
  q?: string;
}

export interface FinanceReportFilter {
  jenis: 'BUKU_BESAR' | 'NERACA' | 'LABA_RUGI';
  tglMulai: string;
  tglSelesai: string;
  coaId?: number;
}

function defaultDateRange(daysBack = 30): { tglMulai: string; tglSelesai: string } {
  const now = new Date();
  const end = now.toISOString().slice(0, 10);
  const startD = new Date(now);
  startD.setUTCDate(startD.getUTCDate() - daysBack);
  return { tglMulai: startD.toISOString().slice(0, 10), tglSelesai: end };
}

function diffDays(dueIso: string | null, refIso: string): number {
  if (!dueIso) return 0;
  const due = new Date(`${dueIso.slice(0, 10)}T00:00:00Z`).getTime();
  const ref = new Date(`${refIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.floor((ref - due) / 86400000);
}

function agingBucket(daysLate: number): 'BELUM_JT' | '1_30' | '31_60' | '61_90' | 'LEBIH_90' {
  if (daysLate <= 0) return 'BELUM_JT';
  if (daysLate <= 30) return '1_30';
  if (daysLate <= 60) return '31_60';
  if (daysLate <= 90) return '61_90';
  return 'LEBIH_90';
}

// ============================================================================
// 1. DASHBOARD ANALITIK
// ============================================================================

export async function getDashboardAnalytics(tglMulai?: string, tglSelesai?: string) {
  const def = defaultDateRange(29);
  const start = tglMulai || def.tglMulai;
  const end = tglSelesai || def.tglSelesai;

  return runTrxDb(
    async (pool: Pool) => {
      const salesSum = await pool.query(
        `SELECT COUNT(*)::int AS jumlah_faktur,
                COALESCE(SUM(total), 0)::float8 AS omzet,
                COALESCE((
                  SELECT SUM(d.hpp * d.qty_dasar)
                  FROM trx_jual_d d
                  JOIN trx_jual_h h2 ON h2.id = d.jual_id
                  WHERE h2.status <> 'BATAL' AND h2.tanggal BETWEEN $1 AND $2
                ), 0)::float8 AS total_hpp
         FROM trx_jual_h
         WHERE status <> 'BATAL' AND tanggal BETWEEN $1 AND $2`,
        [start, end]
      );

      const purSum = await pool.query(
        `SELECT COUNT(*)::int AS jumlah_faktur,
                COALESCE(SUM(total), 0)::float8 AS total_beli
         FROM trx_beli_h
         WHERE status = 'POSTED' AND tanggal BETWEEN $1 AND $2`,
        [start, end]
      );

      const piutangSum = await pool.query(
        `SELECT COALESCE(SUM(sisa_piutang), 0)::float8 AS total_piutang,
                COALESCE(SUM(CASE WHEN tgl_jatuh_tempo IS NOT NULL AND tgl_jatuh_tempo < CURRENT_DATE THEN sisa_piutang ELSE 0 END), 0)::float8 AS jatuh_tempo
         FROM trx_jual_h
         WHERE status = 'BELUM_LUNAS' AND sisa_piutang > 0`
      );

      const hutangSum = await pool.query(
        `SELECT COALESCE(SUM(sisa_hutang), 0)::float8 AS total_hutang,
                COALESCE(SUM(CASE WHEN tgl_jatuh_tempo IS NOT NULL AND tgl_jatuh_tempo < CURRENT_DATE THEN sisa_hutang ELSE 0 END), 0)::float8 AS jatuh_tempo
         FROM trx_beli_h
         WHERE status = 'POSTED' AND sisa_hutang > 0`
      );

      const invSum = await pool.query(
        `SELECT COUNT(b.id)::int AS jumlah_barang,
                COALESCE(SUM(COALESCE(s.total_qty, 0) * b.hpp_terakhir), 0)::float8 AS nilai_stok,
                COUNT(*) FILTER (WHERE COALESCE(s.total_qty, 0) <= b.stok_minimum)::int AS stok_minimum_count
         FROM mst_barang b
         LEFT JOIN (
           SELECT barang_id, SUM(qty) AS total_qty FROM inv_stok_gudang GROUP BY barang_id
         ) s ON s.barang_id = b.id
         WHERE b.aktif = TRUE`
      );

      const trendSales = await pool.query(
        `SELECT h.tanggal::text AS tanggal,
                COALESCE(SUM(h.total), 0)::float8 AS penjualan,
                COALESCE(SUM(d_agg.hpp_total), 0)::float8 AS hpp
         FROM trx_jual_h h
         LEFT JOIN (
           SELECT jual_id, SUM(hpp * qty_dasar) AS hpp_total FROM trx_jual_d GROUP BY jual_id
         ) d_agg ON d_agg.jual_id = h.id
         WHERE h.status <> 'BATAL' AND h.tanggal BETWEEN $1 AND $2
         GROUP BY h.tanggal
         ORDER BY h.tanggal ASC`,
        [start, end]
      );

      const trendPurchases = await pool.query(
        `SELECT tanggal::text AS tanggal,
                COALESCE(SUM(total), 0)::float8 AS pembelian
         FROM trx_beli_h
         WHERE status = 'POSTED' AND tanggal BETWEEN $1 AND $2
         GROUP BY tanggal
         ORDER BY tanggal ASC`,
        [start, end]
      );

      const topBarangRes = await pool.query(
        `SELECT b.kode, b.nama,
                COALESCE(SUM(d.qty_dasar), 0)::float8 AS qty,
                COALESCE(SUM(d.subtotal), 0)::float8 AS omzet,
                COALESCE(SUM(d.subtotal - (d.hpp * d.qty_dasar)), 0)::float8 AS laba_kotor
         FROM trx_jual_d d
         JOIN trx_jual_h h ON h.id = d.jual_id
         JOIN mst_barang b ON b.id = d.barang_id
         WHERE h.status <> 'BATAL' AND h.tanggal BETWEEN $1 AND $2
         GROUP BY b.id, b.kode, b.nama
         ORDER BY omzet DESC
         LIMIT 5`,
        [start, end]
      );

      const catRes = await pool.query(
        `SELECT COALESCE(k.nama, 'Tanpa Kategori') AS kategori,
                COALESCE(SUM(d.subtotal), 0)::float8 AS omzet
         FROM trx_jual_d d
         JOIN trx_jual_h h ON h.id = d.jual_id
         JOIN mst_barang b ON b.id = d.barang_id
         LEFT JOIN mst_kategori k ON k.id = b.kategori_id
         WHERE h.status <> 'BATAL' AND h.tanggal BETWEEN $1 AND $2
         GROUP BY COALESCE(k.nama, 'Tanpa Kategori')
         ORDER BY omzet DESC
         LIMIT 6`,
        [start, end]
      );

      const minStockRes = await pool.query(
        `SELECT b.id, b.kode, b.nama,
                COALESCE(s.total_qty, 0)::float8 AS stok,
                b.stok_minimum::float8 AS stok_minimum,
                COALESCE(sat.kode, '') AS satuan_kode
         FROM mst_barang b
         LEFT JOIN mst_satuan sat ON sat.id = b.satuan_dasar_id
         LEFT JOIN (
           SELECT barang_id, SUM(qty) AS total_qty FROM inv_stok_gudang GROUP BY barang_id
         ) s ON s.barang_id = b.id
         WHERE b.aktif = TRUE AND COALESCE(s.total_qty, 0) <= b.stok_minimum
         ORDER BY (b.stok_minimum - COALESCE(s.total_qty, 0)) DESC
         LIMIT 8`
      );

      const dayMap = new Map<string, { tanggal: string; penjualan: number; pembelian: number; labaKotor: number }>();
      for (const row of trendSales.rows) {
        const tgl = formatIsoDate(row.tanggal);
        const penj = roundMoney(row.penjualan);
        const hpp = roundMoney(row.hpp);
        dayMap.set(tgl, {
          tanggal: tgl,
          penjualan: penj,
          pembelian: 0,
          labaKotor: roundMoney(penj - hpp),
        });
      }
      for (const row of trendPurchases.rows) {
        const tgl = formatIsoDate(row.tanggal);
        const cur = dayMap.get(tgl) || { tanggal: tgl, penjualan: 0, pembelian: 0, labaKotor: 0 };
        cur.pembelian = roundMoney(row.pembelian);
        dayMap.set(tgl, cur);
      }
      const trenHarian = Array.from(dayMap.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));

      const omzet = roundMoney(salesSum.rows[0]?.omzet || 0);
      const totalHpp = roundMoney(salesSum.rows[0]?.total_hpp || 0);

      return {
        periode: { tglMulai: start, tglSelesai: end },
        ringkasan: {
          jumlahFakturJual: salesSum.rows[0]?.jumlah_faktur || 0,
          omzetPenjualan: omzet,
          estimasiLabaKotor: roundMoney(omzet - totalHpp),
          jumlahFakturBeli: purSum.rows[0]?.jumlah_faktur || 0,
          totalPembelian: roundMoney(purSum.rows[0]?.total_beli || 0),
          totalPiutang: roundMoney(piutangSum.rows[0]?.total_piutang || 0),
          piutangJatuhTempo: roundMoney(piutangSum.rows[0]?.jatuh_tempo || 0),
          totalHutang: roundMoney(hutangSum.rows[0]?.total_hutang || 0),
          hutangJatuhTempo: roundMoney(hutangSum.rows[0]?.jatuh_tempo || 0),
          nilaiPersediaan: roundMoney(invSum.rows[0]?.nilai_stok || 0),
          jumlahBarang: invSum.rows[0]?.jumlah_barang || 0,
          stokMinimumCount: invSum.rows[0]?.stok_minimum_count || 0,
        },
        trenHarian,
        topBarang: topBarangRes.rows.map((r) => ({
          kode: r.kode,
          nama: r.nama,
          qty: roundQty(r.qty),
          omzet: roundMoney(r.omzet),
          labaKotor: roundMoney(r.laba_kotor),
        })),
        perKategori: catRes.rows.map((r) => ({
          kategori: r.kategori,
          omzet: roundMoney(r.omzet),
        })),
        stokMinimumList: minStockRes.rows.map((r) => ({
          id: Number(r.id),
          kode: r.kode,
          nama: r.nama,
          stok: roundQty(r.stok),
          stokMinimum: roundQty(r.stok_minimum),
          satuan: r.satuan_kode,
        })),
      };
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const master = store.master!;
      const barangMap = new Map(master.barang.map((b) => [b.id, b]));
      const kategoriMap = new Map(master.kategori.map((k) => [k.id, k.nama]));
      const satuanMap = new Map(master.satuan.map((s) => [s.id, s.kode]));

      const activeJual = trx.jualH.filter((j) => j.status !== 'BATAL' && j.tanggal >= start && j.tanggal <= end);
      const activeBeli = trx.beliH.filter((b) => b.status === 'POSTED' && b.tanggal >= start && b.tanggal <= end);

      let omzet = 0;
      let totalHpp = 0;
      const dayMap = new Map<string, { tanggal: string; penjualan: number; pembelian: number; labaKotor: number }>();
      const itemMap = new Map<number, { kode: string; nama: string; qty: number; omzet: number; labaKotor: number }>();
      const catMap = new Map<string, number>();

      for (const h of activeJual) {
        omzet = roundMoney(omzet + h.total);
        const lines = trx.jualD.filter((d) => d.jual_id === h.id);
        const lineHpp = lines.reduce((acc, d) => acc + d.hpp * d.qty_dasar, 0);
        totalHpp = roundMoney(totalHpp + lineHpp);

        const curDay = dayMap.get(h.tanggal) || { tanggal: h.tanggal, penjualan: 0, pembelian: 0, labaKotor: 0 };
        curDay.penjualan = roundMoney(curDay.penjualan + h.total);
        curDay.labaKotor = roundMoney(curDay.labaKotor + (h.total - lineHpp));
        dayMap.set(h.tanggal, curDay);

        for (const d of lines) {
          const b = barangMap.get(d.barang_id);
          const kode = b?.kode || d.barang_kode || '-';
          const nama = b?.nama || d.barang_nama || '-';
          const curItem = itemMap.get(d.barang_id) || { kode, nama, qty: 0, omzet: 0, labaKotor: 0 };
          curItem.qty = roundQty(curItem.qty + d.qty_dasar);
          curItem.omzet = roundMoney(curItem.omzet + d.subtotal);
          curItem.labaKotor = roundMoney(curItem.labaKotor + (d.subtotal - d.hpp * d.qty_dasar));
          itemMap.set(d.barang_id, curItem);

          const kat = (b?.kategori_id ? kategoriMap.get(b.kategori_id) : null) || 'Tanpa Kategori';
          catMap.set(kat, roundMoney((catMap.get(kat) || 0) + d.subtotal));
        }
      }

      let totalPembelian = 0;
      for (const b of activeBeli) {
        totalPembelian = roundMoney(totalPembelian + b.total);
        const curDay = dayMap.get(b.tanggal) || { tanggal: b.tanggal, penjualan: 0, pembelian: 0, labaKotor: 0 };
        curDay.pembelian = roundMoney(curDay.pembelian + b.total);
        dayMap.set(b.tanggal, curDay);
      }

      const today = new Date().toISOString().slice(0, 10);
      const piutangOpen = trx.jualH.filter((j) => j.status === 'BELUM_LUNAS' && j.sisa_piutang > 0);
      const totalPiutang = roundMoney(piutangOpen.reduce((a, b) => a + b.sisa_piutang, 0));
      const piutangJatuhTempo = roundMoney(
        piutangOpen
          .filter((j) => j.tgl_jatuh_tempo && j.tgl_jatuh_tempo < today)
          .reduce((a, b) => a + b.sisa_piutang, 0)
      );

      const hutangOpen = trx.beliH.filter((b) => b.status === 'POSTED' && b.sisa_hutang > 0);
      const totalHutang = roundMoney(hutangOpen.reduce((a, b) => a + b.sisa_hutang, 0));
      const hutangJatuhTempo = roundMoney(
        hutangOpen
          .filter((b) => b.tgl_jatuh_tempo && b.tgl_jatuh_tempo < today)
          .reduce((a, b) => a + b.sisa_hutang, 0)
      );

      const qtyByBarang = new Map<number, number>();
      for (const s of master.stokGudang) {
        qtyByBarang.set(s.barang_id, roundQty((qtyByBarang.get(s.barang_id) || 0) + s.qty));
      }

      const activeBarang = master.barang.filter((b) => b.aktif);
      let nilaiPersediaan = 0;
      const minList: Array<{ id: number; kode: string; nama: string; stok: number; stokMinimum: number; satuan: string }> = [];
      for (const b of activeBarang) {
        const qty = qtyByBarang.get(b.id) ?? 0;
        nilaiPersediaan = roundMoney(nilaiPersediaan + qty * b.hpp_terakhir);
        if (qty <= b.stok_minimum) {
          minList.push({
            id: b.id,
            kode: b.kode,
            nama: b.nama,
            stok: qty,
            stokMinimum: b.stok_minimum,
            satuan: satuanMap.get(b.satuan_dasar_id) || '',
          });
        }
      }

      return {
        periode: { tglMulai: start, tglSelesai: end },
        ringkasan: {
          jumlahFakturJual: activeJual.length,
          omzetPenjualan: omzet,
          estimasiLabaKotor: roundMoney(omzet - totalHpp),
          jumlahFakturBeli: activeBeli.length,
          totalPembelian,
          totalPiutang,
          piutangJatuhTempo,
          totalHutang,
          hutangJatuhTempo,
          nilaiPersediaan,
          jumlahBarang: activeBarang.length,
          stokMinimumCount: minList.length,
        },
        trenHarian: Array.from(dayMap.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
        topBarang: Array.from(itemMap.values())
          .sort((a, b) => b.omzet - a.omzet)
          .slice(0, 5),
        perKategori: Array.from(catMap.entries())
          .map(([kategori, val]) => ({ kategori, omzet: val }))
          .sort((a, b) => b.omzet - a.omzet)
          .slice(0, 6),
        stokMinimumList: minList
          .sort((a, b) => b.stokMinimum - b.stok - (a.stokMinimum - a.stok))
          .slice(0, 8),
      };
    }
  );
}

// ============================================================================
// 2. LAPORAN PENJUALAN (4 MODE)
// ============================================================================

export async function getSalesReport(filter: SalesReportFilter) {
  return runTrxDb(
    async (pool: Pool) => {
      const conds: string[] = ['h.tanggal BETWEEN $1 AND $2'];
      const params: unknown[] = [filter.tglMulai, filter.tglSelesai];

      if (filter.gudangId) {
        params.push(filter.gudangId);
        conds.push(`h.gudang_id = $${params.length}`);
      }
      if (filter.pelangganId) {
        params.push(filter.pelangganId);
        conds.push(`h.pelanggan_id = $${params.length}`);
      }
      if (filter.salesId) {
        params.push(filter.salesId);
        conds.push(`h.sales_id = $${params.length}`);
      }
      if (filter.caraBayar) {
        params.push(filter.caraBayar);
        conds.push(`h.cara_bayar = $${params.length}`);
      }
      if (filter.status) {
        params.push(filter.status);
        conds.push(`h.status = $${params.length}`);
      } else {
        conds.push(`h.status <> 'BATAL'`);
      }
      if (filter.hanyaRetur) {
        conds.push(`EXISTS (SELECT 1 FROM trx_jual_d d WHERE d.jual_id = h.id AND (d.qty < 0 OR d.is_retur = TRUE))`);
      }
      if (filter.q?.trim()) {
        params.push(`%${filter.q.trim()}%`);
        const idx = params.length;
        conds.push(`(h.no_bukti ILIKE $${idx} OR p.nama ILIKE $${idx})`);
      }

      const whereSql = conds.join(' AND ');

      const headersRes = await pool.query(
        `SELECT h.id, h.no_bukti, h.tanggal::text AS tanggal, h.cara_bayar, h.status,
                h.subtotal::float8, h.diskon_persen::float8, h.diskon_nominal::float8,
                h.ppn_persen::float8, h.ppn_nominal::float8, h.total::float8,
                h.dibayar::float8, h.sisa_piutang::float8,
                p.nama AS pelanggan_nama,
                COALESCE(k.nama, '-') AS sales_nama,
                g.nama AS gudang_nama
         FROM trx_jual_h h
         JOIN mst_pelanggan p ON p.id = h.pelanggan_id
         LEFT JOIN mst_karyawan k ON k.id = h.sales_id
         JOIN mst_gudang g ON g.id = h.gudang_id
         WHERE ${whereSql}
         ORDER BY h.tanggal DESC, h.id DESC`,
        params
      );

      const jualIds = headersRes.rows.map((r) => Number(r.id));
      const detailRows =
        jualIds.length > 0
          ? (
              await pool.query(
                `SELECT d.id, d.jual_id, d.barang_id, d.qty::float8, d.qty_dasar::float8,
                        d.harga_satuan::float8, d.diskon_persen::float8, d.subtotal::float8, d.hpp::float8,
                        d.is_retur,
                        b.kode AS barang_kode, b.nama AS barang_nama,
                        COALESCE(kat.nama, 'Tanpa Kategori') AS kategori_nama,
                        s.kode AS satuan_kode
                 FROM trx_jual_d d
                 JOIN mst_barang b ON b.id = d.barang_id
                 LEFT JOIN mst_kategori kat ON kat.id = b.kategori_id
                 JOIN mst_satuan s ON s.id = d.satuan_id
                 WHERE d.jual_id = ANY($1::bigint[])
                 ORDER BY d.jual_id, d.no_urut`,
                [jualIds]
              )
            ).rows
          : [];

      return buildSalesReportOutput(filter.mode, headersRes.rows, detailRows, Boolean(filter.hanyaRetur));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const master = store.master!;
      const pelMap = new Map(master.pelanggan.map((p) => [p.id, p.nama]));
      const salesMap = new Map(master.karyawan.map((k) => [k.id, k.nama]));
      const gdgMap = new Map(master.gudang.map((g) => [g.id, g.nama]));
      const brgMap = new Map(master.barang.map((b) => [b.id, b]));
      const katMap = new Map(master.kategori.map((k) => [k.id, k.nama]));
      const satMap = new Map(master.satuan.map((s) => [s.id, s.kode]));

      const returHeaderIds = new Set(
        trx.jualD.filter((d) => d.qty < 0 || d.is_retur).map((d) => d.jual_id)
      );

      const qLower = (filter.q || '').trim().toLowerCase();
      const headers = trx.jualH
        .filter((h) => {
          if (h.tanggal < filter.tglMulai || h.tanggal > filter.tglSelesai) return false;
          if (filter.gudangId && h.gudang_id !== filter.gudangId) return false;
          if (filter.pelangganId && h.pelanggan_id !== filter.pelangganId) return false;
          if (filter.salesId && h.sales_id !== filter.salesId) return false;
          if (filter.caraBayar && h.cara_bayar !== filter.caraBayar) return false;
          if (filter.status) {
            if (h.status !== filter.status) return false;
          } else if (h.status === 'BATAL') {
            return false;
          }
          if (filter.hanyaRetur && !returHeaderIds.has(h.id)) return false;
          if (qLower) {
            const pName = (pelMap.get(h.pelanggan_id) || '').toLowerCase();
            if (!h.no_bukti.toLowerCase().includes(qLower) && !pName.includes(qLower)) return false;
          }
          return true;
        })
        .sort((a, b) => (a.tanggal !== b.tanggal ? b.tanggal.localeCompare(a.tanggal) : b.id - a.id))
        .map((h) => ({
          ...h,
          pelanggan_nama: pelMap.get(h.pelanggan_id) || 'UMUM',
          sales_nama: (h.sales_id ? salesMap.get(h.sales_id) : null) || '-',
          gudang_nama: gdgMap.get(h.gudang_id) || '-',
        }));

      const headerIdSet = new Set(headers.map((h) => h.id));
      const details = trx.jualD
        .filter((d) => headerIdSet.has(d.jual_id))
        .map((d) => {
          const b = brgMap.get(d.barang_id);
          return {
            ...d,
            barang_kode: b?.kode || d.barang_kode || '-',
            barang_nama: b?.nama || d.barang_nama || '-',
            kategori_nama: (b?.kategori_id ? katMap.get(b.kategori_id) : null) || 'Tanpa Kategori',
            satuan_kode: satMap.get(d.satuan_id) || d.satuan_kode || '',
          };
        });

      return buildSalesReportOutput(filter.mode, headers, details, Boolean(filter.hanyaRetur));
    }
  );
}

function buildSalesReportOutput(
  mode: ReportMode,
  headers: Array<Record<string, any>>,
  details: Array<Record<string, any>>,
  hanyaRetur = false
) {
  const detailsByJual = new Map<number, Array<Record<string, any>>>();
  for (const d of details) {
    const jid = Number(d.jual_id);
    const list = detailsByJual.get(jid) || [];
    list.push(d);
    detailsByJual.set(jid, list);
  }

  let totalOmzet = 0;
  let totalHpp = 0;
  let totalDiskon = 0;
  let totalPpn = 0;
  let totalPiutang = 0;

  const fakturRows = headers.map((h) => {
    const lines = detailsByJual.get(Number(h.id)) || [];
    const hppTotal = roundMoney(lines.reduce((acc, d) => acc + Number(d.hpp) * Number(d.qty_dasar), 0));
    const total = roundMoney(Number(h.total));
    const labaKotor = roundMoney(total - hppTotal);
    const hasRetur = lines.some((d) => Number(d.qty) < 0 || Boolean(d.is_retur));

    if (h.status !== 'BATAL') {
      totalOmzet = roundMoney(totalOmzet + total);
      totalHpp = roundMoney(totalHpp + hppTotal);
      totalDiskon = roundMoney(totalDiskon + Number(h.diskon_nominal));
      totalPpn = roundMoney(totalPpn + Number(h.ppn_nominal));
      totalPiutang = roundMoney(totalPiutang + Number(h.sisa_piutang));
    }

    return {
      id: Number(h.id),
      no_bukti: h.no_bukti,
      tanggal: formatIsoDate(h.tanggal),
      pelanggan_nama: h.pelanggan_nama,
      sales_nama: h.sales_nama,
      gudang_nama: h.gudang_nama,
      cara_bayar: h.cara_bayar,
      status: h.status,
      has_retur: hasRetur,
      subtotal: roundMoney(Number(h.subtotal)),
      diskon_nominal: roundMoney(Number(h.diskon_nominal)),
      ppn_nominal: roundMoney(Number(h.ppn_nominal)),
      total,
      dibayar: roundMoney(Number(h.dibayar)),
      sisa_piutang: roundMoney(Number(h.sisa_piutang)),
      hpp_total: hppTotal,
      laba_kotor: labaKotor,
      details: lines.map((d) => ({
        barang_kode: d.barang_kode,
        barang_nama: d.barang_nama,
        satuan_kode: d.satuan_kode,
        qty: roundQty(Number(d.qty)),
        qty_dasar: roundQty(Number(d.qty_dasar)),
        harga_satuan: roundMoney(Number(d.harga_satuan)),
        diskon_persen: Number(d.diskon_persen || 0),
        subtotal: roundMoney(Number(d.subtotal)),
        hpp_satuan: roundMoney(Number(d.hpp)),
        hpp_total: roundMoney(Number(d.hpp) * Number(d.qty_dasar)),
        laba_kotor: roundMoney(Number(d.subtotal) - Number(d.hpp) * Number(d.qty_dasar)),
        is_retur: Number(d.qty) < 0 || Boolean(d.is_retur),
      })),
    };
  });

  const summary = {
    jumlah_faktur: fakturRows.length,
    total_omzet: totalOmzet,
    total_diskon: totalDiskon,
    total_ppn: totalPpn,
    total_hpp: totalHpp,
    total_laba_kotor: roundMoney(totalOmzet - totalHpp),
    total_piutang: totalPiutang,
  };

  if (mode === 'HARIAN') {
    const dayMap = new Map<string, any>();
    for (const r of fakturRows) {
      const cur = dayMap.get(r.tanggal) || {
        tanggal: r.tanggal,
        jumlah_faktur: 0,
        subtotal: 0,
        diskon: 0,
        ppn: 0,
        total: 0,
        tunai: 0,
        kredit: 0,
        hpp: 0,
        laba_kotor: 0,
      };
      cur.jumlah_faktur += 1;
      cur.subtotal = roundMoney(cur.subtotal + r.subtotal);
      cur.diskon = roundMoney(cur.diskon + r.diskon_nominal);
      cur.ppn = roundMoney(cur.ppn + r.ppn_nominal);
      cur.total = roundMoney(cur.total + r.total);
      if (r.cara_bayar === 'TUNAI') cur.tunai = roundMoney(cur.tunai + r.total);
      else cur.kredit = roundMoney(cur.kredit + r.total);
      cur.hpp = roundMoney(cur.hpp + r.hpp_total);
      cur.laba_kotor = roundMoney(cur.laba_kotor + r.laba_kotor);
      dayMap.set(r.tanggal, cur);
    }
    return {
      mode,
      summary,
      rows: Array.from(dayMap.values()).sort((a, b) => b.tanggal.localeCompare(a.tanggal)),
    };
  }

  if (mode === 'RINCIAN_BARANG') {
    const itemMap = new Map<number, any>();
    const targetDetails = hanyaRetur
      ? details.filter((d) => Number(d.qty) < 0 || Boolean(d.is_retur))
      : details;
    for (const d of targetDetails) {
      const bid = Number(d.barang_id);
      const cur = itemMap.get(bid) || {
        barang_id: bid,
        barang_kode: d.barang_kode,
        barang_nama: d.barang_nama,
        kategori_nama: d.kategori_nama,
        satuan_kode: d.satuan_kode,
        qty_terjual: 0,
        omzet: 0,
        hpp_total: 0,
        laba_kotor: 0,
        margin_persen: 0,
        is_retur: false,
      };
      const sub = roundMoney(Number(d.subtotal));
      const hpp = roundMoney(Number(d.hpp) * Number(d.qty_dasar));
      cur.qty_terjual = roundQty(cur.qty_terjual + Number(d.qty_dasar));
      cur.omzet = roundMoney(cur.omzet + sub);
      cur.hpp_total = roundMoney(cur.hpp_total + hpp);
      cur.laba_kotor = roundMoney(cur.omzet - cur.hpp_total);
      cur.margin_persen = cur.omzet !== 0 ? Math.round((cur.laba_kotor / Math.abs(cur.omzet)) * 10000) / 100 : 0;
      cur.is_retur = cur.is_retur || Number(d.qty) < 0 || Boolean(d.is_retur);
      itemMap.set(bid, cur);
    }
    return {
      mode,
      summary,
      rows: Array.from(itemMap.values()).sort((a, b) => b.omzet - a.omzet),
    };
  }

  if (mode === 'RINCIAN_FAKTUR') {
    const flat: Array<Record<string, any>> = [];
    for (const f of fakturRows) {
      for (const d of f.details) {
        if (hanyaRetur && !d.is_retur) continue;
        flat.push({
          no_bukti: f.no_bukti,
          tanggal: f.tanggal,
          pelanggan_nama: f.pelanggan_nama,
          cara_bayar: f.cara_bayar,
          status: f.status,
          ...d,
        });
      }
    }
    return { mode, summary, rows: flat };
  }

  return { mode: 'DAFTAR_FAKTUR', summary, rows: fakturRows };
}

// ============================================================================
// 3. LAPORAN PEMBELIAN (4 MODE)
// ============================================================================

export async function getPurchaseReport(filter: PurchaseReportFilter) {
  return runTrxDb(
    async (pool: Pool) => {
      const conds: string[] = ['h.tanggal BETWEEN $1 AND $2'];
      const params: unknown[] = [filter.tglMulai, filter.tglSelesai];

      if (filter.gudangId) {
        params.push(filter.gudangId);
        conds.push(`h.gudang_id = $${params.length}`);
      }
      if (filter.supplierId) {
        params.push(filter.supplierId);
        conds.push(`h.supplier_id = $${params.length}`);
      }
      if (filter.caraBayar) {
        params.push(filter.caraBayar);
        conds.push(`h.cara_bayar = $${params.length}`);
      }
      if (filter.status) {
        params.push(filter.status);
        conds.push(`h.status = $${params.length}`);
      } else {
        conds.push(`h.status = 'POSTED'`);
      }
      if (filter.hanyaRetur) {
        conds.push(`EXISTS (SELECT 1 FROM trx_beli_d d WHERE d.beli_id = h.id AND (d.qty < 0 OR d.is_retur = TRUE))`);
      }
      if (filter.q?.trim()) {
        params.push(`%${filter.q.trim()}%`);
        const idx = params.length;
        conds.push(`(h.no_bukti ILIKE $${idx} OR h.no_faktur_supplier ILIKE $${idx} OR s.kode ILIKE $${idx} OR s.nama ILIKE $${idx})`);
      }

      const headersRes = await pool.query(
        `SELECT h.id, h.no_bukti, COALESCE(h.no_faktur_supplier, '') AS no_faktur_supplier,
                h.tanggal::text AS tanggal, h.cara_bayar, h.status,
                h.subtotal::float8, h.diskon_persen::float8, h.diskon_nominal::float8,
                h.ppn_persen::float8, h.ppn_nominal::float8, h.total::float8,
                h.dibayar::float8, h.sisa_hutang::float8,
                s.kode AS supplier_kode, s.nama AS supplier_nama, g.nama AS gudang_nama
         FROM trx_beli_h h
         JOIN mst_supplier s ON s.id = h.supplier_id
         JOIN mst_gudang g ON g.id = h.gudang_id
         WHERE ${conds.join(' AND ')}
         ORDER BY h.tanggal DESC, h.id DESC`,
        params
      );

      const ids = headersRes.rows.map((r) => Number(r.id));
      const detailRows =
        ids.length > 0
          ? (
              await pool.query(
                `SELECT d.id, d.beli_id, d.barang_id, d.qty::float8, d.qty_dasar::float8,
                        d.harga_satuan::float8, d.diskon1_persen::float8, d.diskon2_persen::float8,
                        d.diskon3_persen::float8, d.subtotal::float8, d.is_retur,
                        b.kode AS barang_kode, b.nama AS barang_nama,
                        COALESCE(kat.nama, 'Tanpa Kategori') AS kategori_nama,
                        sat.kode AS satuan_kode
                 FROM trx_beli_d d
                 JOIN mst_barang b ON b.id = d.barang_id
                 LEFT JOIN mst_kategori kat ON kat.id = b.kategori_id
                 JOIN mst_satuan sat ON sat.id = d.satuan_id
                 WHERE d.beli_id = ANY($1::bigint[])
                 ORDER BY d.beli_id, d.no_urut`,
                [ids]
              )
            ).rows
          : [];

      return buildPurchaseReportOutput(filter.mode, headersRes.rows, detailRows, Boolean(filter.hanyaRetur));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const master = store.master!;
      const supMap = new Map(master.supplier.map((s) => [s.id, s]));
      const gdgMap = new Map(master.gudang.map((g) => [g.id, g.nama]));
      const brgMap = new Map(master.barang.map((b) => [b.id, b]));
      const katMap = new Map(master.kategori.map((k) => [k.id, k.nama]));
      const satMap = new Map(master.satuan.map((s) => [s.id, s.kode]));

      const returHeaderIds = new Set(
        trx.beliD.filter((d) => d.qty < 0 || d.is_retur).map((d) => d.beli_id)
      );

      const qLower = (filter.q || '').trim().toLowerCase();
      const headers = trx.beliH
        .filter((h) => {
          if (h.tanggal < filter.tglMulai || h.tanggal > filter.tglSelesai) return false;
          if (filter.gudangId && h.gudang_id !== filter.gudangId) return false;
          if (filter.supplierId && h.supplier_id !== filter.supplierId) return false;
          if (filter.caraBayar && h.cara_bayar !== filter.caraBayar) return false;
          if (filter.status) {
            if (h.status !== filter.status) return false;
          } else if (h.status !== 'POSTED') {
            return false;
          }
          if (filter.hanyaRetur && !returHeaderIds.has(h.id)) return false;
          if (qLower) {
            const sup = supMap.get(h.supplier_id);
            const sName = (sup?.nama || '').toLowerCase();
            const sKode = (sup?.kode || '').toLowerCase();
            if (
              !h.no_bukti.toLowerCase().includes(qLower) &&
              !(h.no_faktur_supplier || '').toLowerCase().includes(qLower) &&
              !sName.includes(qLower) &&
              !sKode.includes(qLower)
            ) {
              return false;
            }
          }
          return true;
        })
        .sort((a, b) => (a.tanggal !== b.tanggal ? b.tanggal.localeCompare(a.tanggal) : b.id - a.id))
        .map((h) => {
          const sup = supMap.get(h.supplier_id);
          return {
            ...h,
            supplier_kode: sup?.kode || '',
            supplier_nama: sup?.nama || '-',
            gudang_nama: gdgMap.get(h.gudang_id) || '-',
          };
        });

      const idSet = new Set(headers.map((h) => h.id));
      const details = trx.beliD
        .filter((d) => idSet.has(d.beli_id))
        .map((d) => {
          const b = brgMap.get(d.barang_id);
          return {
            ...d,
            barang_kode: b?.kode || d.barang_kode || '-',
            barang_nama: b?.nama || d.barang_nama || '-',
            kategori_nama: (b?.kategori_id ? katMap.get(b.kategori_id) : null) || 'Tanpa Kategori',
            satuan_kode: satMap.get(d.satuan_id) || d.satuan_kode || '',
          };
        });

      return buildPurchaseReportOutput(filter.mode, headers, details, Boolean(filter.hanyaRetur));
    }
  );
}

function buildPurchaseReportOutput(
  mode: ReportMode,
  headers: Array<Record<string, any>>,
  details: Array<Record<string, any>>,
  hanyaRetur = false
) {
  const detailsByBeli = new Map<number, Array<Record<string, any>>>();
  for (const d of details) {
    const bid = Number(d.beli_id);
    const list = detailsByBeli.get(bid) || [];
    list.push(d);
    detailsByBeli.set(bid, list);
  }

  let totalBeli = 0;
  let totalDiskon = 0;
  let totalPpn = 0;
  let totalHutang = 0;

  const fakturRows = headers.map((h) => {
    const total = roundMoney(Number(h.total));
    if (h.status === 'POSTED') {
      totalBeli = roundMoney(totalBeli + total);
      totalDiskon = roundMoney(totalDiskon + Number(h.diskon_nominal));
      totalPpn = roundMoney(totalPpn + Number(h.ppn_nominal));
      totalHutang = roundMoney(totalHutang + Number(h.sisa_hutang));
    }
    const lines = detailsByBeli.get(Number(h.id)) || [];
    const hasRetur = lines.some((d) => Number(d.qty) < 0 || Boolean(d.is_retur));
    return {
      id: Number(h.id),
      no_bukti: h.no_bukti,
      no_faktur_supplier: h.no_faktur_supplier || '-',
      tanggal: formatIsoDate(h.tanggal),
      supplier_kode: h.supplier_kode || '',
      supplier_nama: h.supplier_nama,
      gudang_nama: h.gudang_nama,
      cara_bayar: h.cara_bayar,
      status: h.status,
      has_retur: hasRetur,
      subtotal: roundMoney(Number(h.subtotal)),
      diskon_nominal: roundMoney(Number(h.diskon_nominal)),
      ppn_nominal: roundMoney(Number(h.ppn_nominal)),
      total,
      dibayar: roundMoney(Number(h.dibayar)),
      sisa_hutang: roundMoney(Number(h.sisa_hutang)),
      details: lines.map((d) => ({
        barang_kode: d.barang_kode,
        barang_nama: d.barang_nama,
        satuan_kode: d.satuan_kode,
        qty: roundQty(Number(d.qty)),
        qty_dasar: roundQty(Number(d.qty_dasar)),
        harga_satuan: roundMoney(Number(d.harga_satuan)),
        diskon1_persen: Number(d.diskon1_persen || 0),
        diskon2_persen: Number(d.diskon2_persen || 0),
        diskon3_persen: Number(d.diskon3_persen || 0),
        subtotal: roundMoney(Number(d.subtotal)),
        is_retur: Number(d.qty) < 0 || Boolean(d.is_retur),
      })),
    };
  });

  const summary = {
    jumlah_faktur: fakturRows.length,
    total_beli: totalBeli,
    total_diskon: totalDiskon,
    total_ppn: totalPpn,
    total_hutang: totalHutang,
  };

  if (mode === 'HARIAN') {
    const dayMap = new Map<string, any>();
    for (const r of fakturRows) {
      const cur = dayMap.get(r.tanggal) || {
        tanggal: r.tanggal,
        jumlah_faktur: 0,
        subtotal: 0,
        diskon: 0,
        ppn: 0,
        total: 0,
        tunai: 0,
        kredit: 0,
      };
      cur.jumlah_faktur += 1;
      cur.subtotal = roundMoney(cur.subtotal + r.subtotal);
      cur.diskon = roundMoney(cur.diskon + r.diskon_nominal);
      cur.ppn = roundMoney(cur.ppn + r.ppn_nominal);
      cur.total = roundMoney(cur.total + r.total);
      if (r.cara_bayar === 'TUNAI') cur.tunai = roundMoney(cur.tunai + r.total);
      else cur.kredit = roundMoney(cur.kredit + r.total);
      dayMap.set(r.tanggal, cur);
    }
    return { mode, summary, rows: Array.from(dayMap.values()).sort((a, b) => b.tanggal.localeCompare(a.tanggal)) };
  }

  if (mode === 'RINCIAN_BARANG') {
    const itemMap = new Map<number, any>();
    const targetDetails = hanyaRetur
      ? details.filter((d) => Number(d.qty) < 0 || Boolean(d.is_retur))
      : details;
    for (const d of targetDetails) {
      const bid = Number(d.barang_id);
      const cur = itemMap.get(bid) || {
        barang_id: bid,
        barang_kode: d.barang_kode,
        barang_nama: d.barang_nama,
        kategori_nama: d.kategori_nama,
        satuan_kode: d.satuan_kode,
        qty_beli: 0,
        nilai_beli: 0,
        harga_rata: 0,
        is_retur: false,
      };
      cur.qty_beli = roundQty(cur.qty_beli + Number(d.qty_dasar));
      cur.nilai_beli = roundMoney(cur.nilai_beli + Number(d.subtotal));
      cur.harga_rata = cur.qty_beli !== 0 ? roundMoney(cur.nilai_beli / cur.qty_beli) : 0;
      cur.is_retur = cur.is_retur || Number(d.qty) < 0 || Boolean(d.is_retur);
      itemMap.set(bid, cur);
    }
    return { mode, summary, rows: Array.from(itemMap.values()).sort((a, b) => b.nilai_beli - a.nilai_beli) };
  }

  if (mode === 'RINCIAN_FAKTUR') {
    const flat: Array<Record<string, any>> = [];
    for (const f of fakturRows) {
      for (const d of f.details) {
        if (hanyaRetur && !d.is_retur) continue;
        flat.push({
          no_bukti: f.no_bukti,
          tanggal: f.tanggal,
          supplier_kode: f.supplier_kode,
          supplier_nama: f.supplier_nama,
          cara_bayar: f.cara_bayar,
          status: f.status,
          ...d,
        });
      }
    }
    return { mode, summary, rows: flat };
  }

  return { mode: 'DAFTAR_FAKTUR', summary, rows: fakturRows };
}

// ============================================================================
// 4. LAPORAN PERSEDIAAN (SAAT INI & HISTORIS PER TANGGAL)
// ============================================================================

export async function getInventoryReport(filter: InventoryReportFilter) {
  const refDate = filter.perTanggal || new Date().toISOString().slice(0, 10);

  return runTrxDb(
    async (pool: Pool) => {
      if (filter.mode === 'SAAT_INI') {
        const conds: string[] = ['b.aktif = TRUE'];
        const params: unknown[] = [];

        if (filter.kategoriId) {
          params.push(filter.kategoriId);
          conds.push(`b.kategori_id = $${params.length}`);
        }
        if (filter.gudangId) {
          params.push(filter.gudangId);
          conds.push(`sg.gudang_id = $${params.length}`);
        }
        if (filter.q?.trim()) {
          params.push(`%${filter.q.trim()}%`);
          const idx = params.length;
          conds.push(`(b.kode ILIKE $${idx} OR b.nama ILIKE $${idx})`);
        }

        const res = await pool.query(
          `SELECT b.id AS barang_id, b.kode, b.nama,
                  COALESCE(k.nama, 'Tanpa Kategori') AS kategori_nama,
                  sat.kode AS satuan_kode,
                  g.id AS gudang_id, g.nama AS gudang_nama,
                  COALESCE(sg.qty, 0)::float8 AS stok,
                  b.stok_minimum::float8 AS stok_minimum,
                  b.hpp_terakhir::float8 AS hpp_satuan,
                  b.harga_jual::float8 AS harga_jual
           FROM mst_barang b
           JOIN mst_satuan sat ON sat.id = b.satuan_dasar_id
           LEFT JOIN mst_kategori k ON k.id = b.kategori_id
           JOIN inv_stok_gudang sg ON sg.barang_id = b.id
           JOIN mst_gudang g ON g.id = sg.gudang_id
           WHERE ${conds.join(' AND ')}
           ORDER BY b.kode ASC, g.kode ASC`,
          params
        );

        let rows = res.rows.map((r) => {
          const stok = roundQty(r.stok);
          const min = roundQty(r.stok_minimum);
          const nilai = roundMoney(stok * r.hpp_satuan);
          return {
            barang_id: Number(r.barang_id),
            kode: r.kode,
            nama: r.nama,
            kategori_nama: r.kategori_nama,
            satuan_kode: r.satuan_kode,
            gudang_id: Number(r.gudang_id),
            gudang_nama: r.gudang_nama,
            stok,
            stok_minimum: min,
            hpp_satuan: roundMoney(r.hpp_satuan),
            nilai_persediaan: nilai,
            harga_jual: roundMoney(r.harga_jual),
            di_bawah_min: stok <= min,
          };
        });

        if (filter.hanyaMinimum) rows = rows.filter((r) => r.di_bawah_min);

        return {
          mode: 'SAAT_INI',
          perTanggal: refDate,
          summary: {
            totalItem: rows.length,
            totalQty: roundQty(rows.reduce((a, b) => a + b.stok, 0)),
            totalNilai: roundMoney(rows.reduce((a, b) => a + b.nilai_persediaan, 0)),
            diBawahMin: rows.filter((r) => r.di_bawah_min).length,
          },
          rows,
        };
      }

      // HISTORIS: hitung saldo mutasi kartu stok <= perTanggal per barang & gudang
      const conds: string[] = ['ks.tanggal <= $1'];
      const params: unknown[] = [refDate];
      if (filter.gudangId) {
        params.push(filter.gudangId);
        conds.push(`ks.gudang_id = $${params.length}`);
      }
      if (filter.kategoriId) {
        params.push(filter.kategoriId);
        conds.push(`b.kategori_id = $${params.length}`);
      }
      if (filter.q?.trim()) {
        params.push(`%${filter.q.trim()}%`);
        const idx = params.length;
        conds.push(`(b.kode ILIKE $${idx} OR b.nama ILIKE $${idx})`);
      }

      const res = await pool.query(
        `SELECT DISTINCT ON (ks.barang_id, ks.gudang_id)
                ks.barang_id, ks.gudang_id, ks.saldo_akhir::float8 AS stok, ks.hpp_satuan::float8,
                b.kode, b.nama, b.stok_minimum::float8, b.harga_jual::float8,
                COALESCE(kat.nama, 'Tanpa Kategori') AS kategori_nama,
                sat.kode AS satuan_kode, g.nama AS gudang_nama
         FROM inv_kartu_stok ks
         JOIN mst_barang b ON b.id = ks.barang_id
         LEFT JOIN mst_kategori kat ON kat.id = b.kategori_id
         JOIN mst_satuan sat ON sat.id = b.satuan_dasar_id
         JOIN mst_gudang g ON g.id = ks.gudang_id
         WHERE ${conds.join(' AND ')}
         ORDER BY ks.barang_id, ks.gudang_id, ks.tanggal DESC, ks.id DESC`,
        params
      );

      let rows = res.rows.map((r) => {
        const stok = roundQty(r.stok);
        const min = roundQty(r.stok_minimum);
        return {
          barang_id: Number(r.barang_id),
          kode: r.kode,
          nama: r.nama,
          kategori_nama: r.kategori_nama,
          satuan_kode: r.satuan_kode,
          gudang_id: Number(r.gudang_id),
          gudang_nama: r.gudang_nama,
          stok,
          stok_minimum: min,
          hpp_satuan: roundMoney(r.hpp_satuan),
          nilai_persediaan: roundMoney(stok * r.hpp_satuan),
          harga_jual: roundMoney(r.harga_jual),
          di_bawah_min: stok <= min,
        };
      });

      if (filter.hanyaMinimum) rows = rows.filter((r) => r.di_bawah_min);

      return {
        mode: 'HISTORIS',
        perTanggal: refDate,
        summary: {
          totalItem: rows.length,
          totalQty: roundQty(rows.reduce((a, b) => a + b.stok, 0)),
          totalNilai: roundMoney(rows.reduce((a, b) => a + b.nilai_persediaan, 0)),
          diBawahMin: rows.filter((r) => r.di_bawah_min).length,
        },
        rows,
      };
    },
    () => {
      const { store } = loadStoreWithTrx();
      const master = store.master!;
      const katMap = new Map(master.kategori.map((k) => [k.id, k.nama]));
      const satMap = new Map(master.satuan.map((s) => [s.id, s.kode]));
      const gdgMap = new Map(master.gudang.map((g) => [g.id, g.nama]));
      const brgMap = new Map(master.barang.map((b) => [b.id, b]));
      const qLower = (filter.q || '').trim().toLowerCase();

      let rows: Array<{
        barang_id: number;
        kode: string;
        nama: string;
        kategori_nama: string;
        satuan_kode: string;
        gudang_id: number;
        gudang_nama: string;
        stok: number;
        stok_minimum: number;
        hpp_satuan: number;
        nilai_persediaan: number;
        harga_jual: number;
        di_bawah_min: boolean;
      }> = [];

      if (filter.mode === 'SAAT_INI') {
        for (const sg of master.stokGudang) {
          const b = brgMap.get(sg.barang_id);
          if (!b || !b.aktif) continue;
          if (filter.gudangId && sg.gudang_id !== filter.gudangId) continue;
          if (filter.kategoriId && b.kategori_id !== filter.kategoriId) continue;
          if (qLower && !b.kode.toLowerCase().includes(qLower) && !b.nama.toLowerCase().includes(qLower)) continue;

          const stok = roundQty(sg.qty);
          rows.push({
            barang_id: b.id,
            kode: b.kode,
            nama: b.nama,
            kategori_nama: (b.kategori_id ? katMap.get(b.kategori_id) : null) || 'Tanpa Kategori',
            satuan_kode: satMap.get(b.satuan_dasar_id) || '',
            gudang_id: sg.gudang_id,
            gudang_nama: gdgMap.get(sg.gudang_id) || '-',
            stok,
            stok_minimum: roundQty(b.stok_minimum),
            hpp_satuan: roundMoney(b.hpp_terakhir),
            nilai_persediaan: roundMoney(stok * b.hpp_terakhir),
            harga_jual: roundMoney(b.harga_jual),
            di_bawah_min: stok <= b.stok_minimum,
          });
        }
      } else {
        const latestMap = new Map<string, (typeof master.kartuStok)[number]>();
        const sortedKs = [...master.kartuStok]
          .filter((k) => k.tanggal <= refDate)
          .sort((a, b) => (a.tanggal !== b.tanggal ? a.tanggal.localeCompare(b.tanggal) : a.id - b.id));
        for (const ks of sortedKs) {
          latestMap.set(`${ks.barang_id}:${ks.gudang_id}`, ks);
        }

        for (const ks of latestMap.values()) {
          const b = brgMap.get(ks.barang_id);
          if (!b || !b.aktif) continue;
          if (filter.gudangId && ks.gudang_id !== filter.gudangId) continue;
          if (filter.kategoriId && b.kategori_id !== filter.kategoriId) continue;
          if (qLower && !b.kode.toLowerCase().includes(qLower) && !b.nama.toLowerCase().includes(qLower)) continue;

          const stok = roundQty(ks.saldo_akhir);
          rows.push({
            barang_id: b.id,
            kode: b.kode,
            nama: b.nama,
            kategori_nama: (b.kategori_id ? katMap.get(b.kategori_id) : null) || 'Tanpa Kategori',
            satuan_kode: satMap.get(b.satuan_dasar_id) || '',
            gudang_id: ks.gudang_id,
            gudang_nama: gdgMap.get(ks.gudang_id) || '-',
            stok,
            stok_minimum: roundQty(b.stok_minimum),
            hpp_satuan: roundMoney(ks.hpp_satuan || b.hpp_terakhir),
            nilai_persediaan: roundMoney(stok * (ks.hpp_satuan || b.hpp_terakhir)),
            harga_jual: roundMoney(b.harga_jual),
            di_bawah_min: stok <= b.stok_minimum,
          });
        }
      }

      if (filter.hanyaMinimum) rows = rows.filter((r) => r.di_bawah_min);

      return {
        mode: filter.mode,
        perTanggal: refDate,
        summary: {
          totalItem: rows.length,
          totalQty: roundQty(rows.reduce((a, b) => a + b.stok, 0)),
          totalNilai: roundMoney(rows.reduce((a, b) => a + b.nilai_persediaan, 0)),
          diBawahMin: rows.filter((r) => r.di_bawah_min).length,
        },
        rows,
      };
    }
  );
}

// ============================================================================
// 5. LAPORAN RETUR & LABA KOTOR
// ============================================================================

export async function getReturnAndGrossProfitReport(tglMulai: string, tglSelesai: string) {
  return runTrxDb(
    async (pool: Pool) => {
      const rjRes = await pool.query(
        `SELECT r.id, r.no_bukti, r.tanggal::text AS tanggal, r.total::float8, r.status, r.keterangan,
                p.nama AS pelanggan_nama, g.nama AS gudang_nama, COALESCE(j.no_bukti, '-') AS ref_faktur
         FROM trx_retur_jual_h r
         JOIN mst_pelanggan p ON p.id = r.pelanggan_id
         JOIN mst_gudang g ON g.id = r.gudang_id
         LEFT JOIN trx_jual_h j ON j.id = r.jual_id
         WHERE r.status <> 'BATAL' AND r.tanggal BETWEEN $1 AND $2
         ORDER BY r.tanggal DESC, r.id DESC`,
        [tglMulai, tglSelesai]
      );

      const inlineRjRes = await pool.query(
        `SELECT d.id, h.no_bukti, h.tanggal::text AS tanggal, ABS(d.subtotal)::float8 AS total,
                p.nama AS pelanggan_nama, g.nama AS gudang_nama,
                COALESCE(refj.no_bukti, h.no_bukti) AS ref_faktur,
                b.nama AS barang_nama, d.qty::float8 AS qty
         FROM trx_jual_d d
         JOIN trx_jual_h h ON h.id = d.jual_id
         JOIN mst_pelanggan p ON p.id = h.pelanggan_id
         JOIN mst_gudang g ON g.id = h.gudang_id
         JOIN mst_barang b ON b.id = d.barang_id
         LEFT JOIN trx_jual_d refd ON refd.id = d.ref_detail_id
         LEFT JOIN trx_jual_h refj ON refj.id = refd.jual_id
         WHERE h.status <> 'BATAL' AND (d.qty < 0 OR d.is_retur = TRUE) AND h.tanggal BETWEEN $1 AND $2
         ORDER BY h.tanggal DESC, h.id DESC, d.id DESC`,
        [tglMulai, tglSelesai]
      );

      const rbRes = await pool.query(
        `SELECT r.id, r.no_bukti, r.tanggal::text AS tanggal, r.total::float8, r.status, r.keterangan,
                s.nama AS supplier_nama, g.nama AS gudang_nama, COALESCE(b.no_bukti, '-') AS ref_faktur
         FROM trx_retur_beli_h r
         JOIN mst_supplier s ON s.id = r.supplier_id
         JOIN mst_gudang g ON g.id = r.gudang_id
         LEFT JOIN trx_beli_h b ON b.id = r.beli_id
         WHERE r.status <> 'BATAL' AND r.tanggal BETWEEN $1 AND $2
         ORDER BY r.tanggal DESC, r.id DESC`,
        [tglMulai, tglSelesai]
      );

      const inlineRbRes = await pool.query(
        `SELECT d.id, h.no_bukti, h.tanggal::text AS tanggal, ABS(d.subtotal)::float8 AS total,
                s.nama AS supplier_nama, g.nama AS gudang_nama,
                COALESCE(refb.no_bukti, h.no_bukti) AS ref_faktur,
                b.nama AS barang_nama, d.qty::float8 AS qty
         FROM trx_beli_d d
         JOIN trx_beli_h h ON h.id = d.beli_id
         JOIN mst_supplier s ON s.id = h.supplier_id
         JOIN mst_gudang g ON g.id = h.gudang_id
         JOIN mst_barang b ON b.id = d.barang_id
         LEFT JOIN trx_beli_d refd ON refd.id = d.ref_detail_id
         LEFT JOIN trx_beli_h refb ON refb.id = refd.beli_id
         WHERE h.status = 'POSTED' AND (d.qty < 0 OR d.is_retur = TRUE) AND h.tanggal BETWEEN $1 AND $2
         ORDER BY h.tanggal DESC, h.id DESC, d.id DESC`,
        [tglMulai, tglSelesai]
      );

      const salesProfitRes = await pool.query(
        `SELECT h.id, h.no_bukti, h.tanggal::text AS tanggal, p.nama AS pelanggan_nama,
                h.total::float8 AS penjualan,
                COALESCE(SUM(d.hpp * d.qty_dasar), 0)::float8 AS hpp
         FROM trx_jual_h h
         JOIN mst_pelanggan p ON p.id = h.pelanggan_id
         LEFT JOIN trx_jual_d d ON d.jual_id = h.id
         WHERE h.status <> 'BATAL' AND h.tanggal BETWEEN $1 AND $2
         GROUP BY h.id, h.no_bukti, h.tanggal, p.nama, h.total
         ORDER BY h.tanggal DESC, h.id DESC`,
        [tglMulai, tglSelesai]
      );

      const standaloneRj = rjRes.rows.map((r) => ({
        ...r,
        tanggal: formatIsoDate(r.tanggal),
        total: roundMoney(r.total),
        sumber: 'FORM RETUR',
      }));
      const inlineRj = inlineRjRes.rows.map((r) => ({
        ...r,
        tanggal: formatIsoDate(r.tanggal),
        total: roundMoney(r.total),
        sumber: 'FAKTUR (QTY MINUS)',
        is_retur: true,
      }));
      const returJualRows = [...inlineRj, ...standaloneRj].sort((a, b) =>
        b.tanggal.localeCompare(a.tanggal)
      );

      const standaloneRb = rbRes.rows.map((r) => ({
        ...r,
        tanggal: formatIsoDate(r.tanggal),
        total: roundMoney(r.total),
        sumber: 'FORM RETUR',
      }));
      const inlineRb = inlineRbRes.rows.map((r) => ({
        ...r,
        tanggal: formatIsoDate(r.tanggal),
        total: roundMoney(r.total),
        sumber: 'FAKTUR (QTY MINUS)',
        is_retur: true,
      }));
      const returBeliRows = [...inlineRb, ...standaloneRb].sort((a, b) =>
        b.tanggal.localeCompare(a.tanggal)
      );

      const profitRows = salesProfitRes.rows.map((r) => {
        const penj = roundMoney(r.penjualan);
        const hpp = roundMoney(r.hpp);
        const laba = roundMoney(penj - hpp);
        return {
          no_bukti: r.no_bukti,
          tanggal: formatIsoDate(r.tanggal),
          pelanggan_nama: r.pelanggan_nama,
          penjualan: penj,
          hpp,
          laba_kotor: laba,
          margin_persen: penj !== 0 ? Math.round((laba / Math.abs(penj)) * 10000) / 100 : 0,
        };
      });

      const netInvoiceSales = roundMoney(profitRows.reduce((a, b) => a + b.penjualan, 0));
      const inlineRjTotal = roundMoney(inlineRj.reduce((a, b) => a + b.total, 0));
      const standaloneRjTotal = roundMoney(standaloneRj.reduce((a, b) => a + b.total, 0));
      const totalPenjualan = roundMoney(netInvoiceSales + inlineRjTotal);
      const totalReturJual = roundMoney(standaloneRjTotal + inlineRjTotal);
      const penjualanBersih = roundMoney(netInvoiceSales - standaloneRjTotal);
      const totalHpp = roundMoney(profitRows.reduce((a, b) => a + b.hpp, 0));
      const totalReturBeli = roundMoney(returBeliRows.reduce((a, b) => a + b.total, 0));

      return {
        summary: {
          totalPenjualan,
          totalReturJual,
          penjualanBersih,
          totalHpp,
          labaKotor: roundMoney(penjualanBersih - totalHpp),
          totalReturBeli,
        },
        returJual: returJualRows,
        returBeli: returBeliRows,
        labaKotorList: profitRows,
      };
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const master = store.master!;
      const pelMap = new Map(master.pelanggan.map((p) => [p.id, p.nama]));
      const supMap = new Map(master.supplier.map((s) => [s.id, s.nama]));
      const gdgMap = new Map(master.gudang.map((g) => [g.id, g.nama]));
      const brgMap = new Map(master.barang.map((b) => [b.id, b.nama]));
      const jualMap = new Map(trx.jualH.map((j) => [j.id, j]));
      const beliMap = new Map(trx.beliH.map((b) => [b.id, b]));
      const jualDetMap = new Map(trx.jualD.map((d) => [d.id, d]));
      const beliDetMap = new Map(trx.beliD.map((d) => [d.id, d]));

      const standaloneRj = trx.returJualH
        .filter((r) => r.status !== 'BATAL' && r.tanggal >= tglMulai && r.tanggal <= tglSelesai)
        .map((r) => ({
          ...r,
          pelanggan_nama: pelMap.get(r.pelanggan_id) || '-',
          gudang_nama: gdgMap.get(r.gudang_id) || '-',
          ref_faktur: r.jual_id ? jualMap.get(r.jual_id)?.no_bukti || '-' : '-',
          sumber: 'FORM RETUR',
        }));

      const inlineRj = trx.jualD
        .filter((d) => {
          if (d.qty >= 0 && !d.is_retur) return false;
          const h = jualMap.get(d.jual_id);
          return Boolean(h && h.status !== 'BATAL' && h.tanggal >= tglMulai && h.tanggal <= tglSelesai);
        })
        .map((d) => {
          const h = jualMap.get(d.jual_id)!;
          const refDet = d.ref_detail_id ? jualDetMap.get(d.ref_detail_id) : undefined;
          const refHdr = refDet ? jualMap.get(refDet.jual_id) : undefined;
          return {
            id: d.id,
            no_bukti: h.no_bukti,
            tanggal: h.tanggal,
            pelanggan_nama: pelMap.get(h.pelanggan_id) || '-',
            gudang_nama: gdgMap.get(h.gudang_id) || '-',
            ref_faktur: refHdr?.no_bukti || h.no_bukti,
            barang_nama: brgMap.get(d.barang_id) || d.barang_nama || '-',
            qty: d.qty,
            total: roundMoney(Math.abs(d.subtotal)),
            sumber: 'FAKTUR (QTY MINUS)',
            is_retur: true,
          };
        });

      const returJual = [...inlineRj, ...standaloneRj].sort((a, b) =>
        b.tanggal.localeCompare(a.tanggal)
      );

      const standaloneRb = trx.returBeliH
        .filter((r) => r.status !== 'BATAL' && r.tanggal >= tglMulai && r.tanggal <= tglSelesai)
        .map((r) => ({
          ...r,
          supplier_nama: supMap.get(r.supplier_id) || '-',
          gudang_nama: gdgMap.get(r.gudang_id) || '-',
          ref_faktur: r.beli_id ? beliMap.get(r.beli_id)?.no_bukti || '-' : '-',
          sumber: 'FORM RETUR',
        }));

      const inlineRb = trx.beliD
        .filter((d) => {
          if (d.qty >= 0 && !d.is_retur) return false;
          const h = beliMap.get(d.beli_id);
          return Boolean(h && h.status === 'POSTED' && h.tanggal >= tglMulai && h.tanggal <= tglSelesai);
        })
        .map((d) => {
          const h = beliMap.get(d.beli_id)!;
          const refDet = d.ref_detail_id ? beliDetMap.get(d.ref_detail_id) : undefined;
          const refHdr = refDet ? beliMap.get(refDet.beli_id) : undefined;
          return {
            id: d.id,
            no_bukti: h.no_bukti,
            tanggal: h.tanggal,
            supplier_nama: supMap.get(h.supplier_id) || '-',
            gudang_nama: gdgMap.get(h.gudang_id) || '-',
            ref_faktur: refHdr?.no_bukti || h.no_bukti,
            barang_nama: brgMap.get(d.barang_id) || d.barang_nama || '-',
            qty: d.qty,
            total: roundMoney(Math.abs(d.subtotal)),
            sumber: 'FAKTUR (QTY MINUS)',
            is_retur: true,
          };
        });

      const returBeli = [...inlineRb, ...standaloneRb].sort((a, b) =>
        b.tanggal.localeCompare(a.tanggal)
      );

      const profitRows = trx.jualH
        .filter((j) => j.status !== 'BATAL' && j.tanggal >= tglMulai && j.tanggal <= tglSelesai)
        .map((j) => {
          const hpp = roundMoney(
            trx.jualD.filter((d) => d.jual_id === j.id).reduce((acc, d) => acc + d.hpp * d.qty_dasar, 0)
          );
          const laba = roundMoney(j.total - hpp);
          return {
            no_bukti: j.no_bukti,
            tanggal: j.tanggal,
            pelanggan_nama: pelMap.get(j.pelanggan_id) || 'UMUM',
            penjualan: roundMoney(j.total),
            hpp,
            laba_kotor: laba,
            margin_persen: j.total !== 0 ? Math.round((laba / Math.abs(j.total)) * 10000) / 100 : 0,
          };
        });

      const netInvoiceSales = roundMoney(profitRows.reduce((a, b) => a + b.penjualan, 0));
      const inlineRjTotal = roundMoney(inlineRj.reduce((a, b) => a + b.total, 0));
      const standaloneRjTotal = roundMoney(standaloneRj.reduce((a, b) => a + b.total, 0));
      const totalPenjualan = roundMoney(netInvoiceSales + inlineRjTotal);
      const totalReturJual = roundMoney(standaloneRjTotal + inlineRjTotal);
      const penjualanBersih = roundMoney(netInvoiceSales - standaloneRjTotal);
      const totalHpp = roundMoney(profitRows.reduce((a, b) => a + b.hpp, 0));
      const totalReturBeli = roundMoney(returBeli.reduce((a, b) => a + b.total, 0));

      return {
        summary: {
          totalPenjualan,
          totalReturJual,
          penjualanBersih,
          totalHpp,
          labaKotor: roundMoney(penjualanBersih - totalHpp),
          totalReturBeli,
        },
        returJual,
        returBeli,
        labaKotorList: profitRows,
      };
    }
  );
}

// ============================================================================
// 6. AGING PIUTANG & HUTANG
// ============================================================================

export async function getAgingReport(jenis: 'PIUTANG' | 'HUTANG', perTanggal?: string) {
  const refDate = perTanggal || new Date().toISOString().slice(0, 10);

  return runTrxDb(
    async (pool: Pool) => {
      if (jenis === 'PIUTANG') {
        const res = await pool.query(
          `SELECT h.id, h.no_bukti, h.tanggal::text AS tanggal, h.tgl_jatuh_tempo::text AS tgl_jatuh_tempo,
                  h.total::float8, h.sisa_piutang::float8 AS sisa, p.nama AS mitra_nama, p.kode AS mitra_kode
           FROM trx_jual_h h
           JOIN mst_pelanggan p ON p.id = h.pelanggan_id
           WHERE h.status = 'BELUM_LUNAS' AND h.sisa_piutang > 0
           ORDER BY h.tgl_jatuh_tempo ASC NULLS LAST, h.id ASC`
        );
        return formatAgingOutput('PIUTANG', refDate, res.rows);
      }
      const res = await pool.query(
        `SELECT h.id, h.no_bukti, h.tanggal::text AS tanggal, h.tgl_jatuh_tempo::text AS tgl_jatuh_tempo,
                h.total::float8, h.sisa_hutang::float8 AS sisa, s.nama AS mitra_nama, s.kode AS mitra_kode
         FROM trx_beli_h h
         JOIN mst_supplier s ON s.id = h.supplier_id
         WHERE h.status = 'POSTED' AND h.sisa_hutang > 0
         ORDER BY h.tgl_jatuh_tempo ASC NULLS LAST, h.id ASC`
      );
      return formatAgingOutput('HUTANG', refDate, res.rows);
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const master = store.master!;
      if (jenis === 'PIUTANG') {
        const pelMap = new Map(master.pelanggan.map((p) => [p.id, p]));
        const rows = trx.jualH
          .filter((j) => j.status === 'BELUM_LUNAS' && j.sisa_piutang > 0)
          .map((j) => {
            const p = pelMap.get(j.pelanggan_id);
            return {
              id: j.id,
              no_bukti: j.no_bukti,
              tanggal: j.tanggal,
              tgl_jatuh_tempo: j.tgl_jatuh_tempo,
              total: j.total,
              sisa: j.sisa_piutang,
              mitra_nama: p?.nama || '-',
              mitra_kode: p?.kode || '-',
            };
          });
        return formatAgingOutput('PIUTANG', refDate, rows);
      }

      const supMap = new Map(master.supplier.map((s) => [s.id, s]));
      const rows = trx.beliH
        .filter((b) => b.status === 'POSTED' && b.sisa_hutang > 0)
        .map((b) => {
          const s = supMap.get(b.supplier_id);
          return {
            id: b.id,
            no_bukti: b.no_bukti,
            tanggal: b.tanggal,
            tgl_jatuh_tempo: b.tgl_jatuh_tempo,
            total: b.total,
            sisa: b.sisa_hutang,
            mitra_nama: s?.nama || '-',
            mitra_kode: s?.kode || '-',
          };
        });
      return formatAgingOutput('HUTANG', refDate, rows);
    }
  );
}

function formatAgingOutput(jenis: 'PIUTANG' | 'HUTANG', refDate: string, rawRows: Array<Record<string, any>>) {
  const buckets = {
    BELUM_JT: 0,
    '1_30': 0,
    '31_60': 0,
    '61_90': 0,
    LEBIH_90: 0,
  };

  const rows = rawRows.map((r) => {
    const jt = r.tgl_jatuh_tempo ? formatIsoDate(r.tgl_jatuh_tempo) : null;
    const daysLate = Math.max(0, diffDays(jt, refDate));
    const bucket = agingBucket(daysLate);
    const sisa = roundMoney(Number(r.sisa));
    buckets[bucket] = roundMoney(buckets[bucket] + sisa);
    return {
      id: Number(r.id),
      no_bukti: r.no_bukti,
      tanggal: formatIsoDate(r.tanggal),
      tgl_jatuh_tempo: jt || '-',
      mitra_kode: r.mitra_kode,
      mitra_nama: r.mitra_nama,
      total: roundMoney(Number(r.total)),
      sisa,
      hari_telat: daysLate,
      kategori_umur:
        bucket === 'BELUM_JT'
          ? 'Belum Jatuh Tempo'
          : bucket === '1_30'
            ? '1–30 Hari'
            : bucket === '31_60'
              ? '31–60 Hari'
              : bucket === '61_90'
                ? '61–90 Hari'
                : '> 90 Hari',
    };
  });

  const totalSisa = roundMoney(rows.reduce((a, b) => a + b.sisa, 0));

  return {
    jenis,
    perTanggal: refDate,
    totalSisa,
    buckets: [
      { label: 'Belum Jatuh Tempo', nilai: buckets.BELUM_JT },
      { label: '1–30 Hari', nilai: buckets['1_30'] },
      { label: '31–60 Hari', nilai: buckets['31_60'] },
      { label: '61–90 Hari', nilai: buckets['61_90'] },
      { label: '> 90 Hari', nilai: buckets.LEBIH_90 },
    ],
    rows,
  };
}

// ============================================================================
// 7. BUKU BESAR, NERACA & LABA RUGI
// ============================================================================

export async function getFinanceReport(filter: FinanceReportFilter) {
  return runTrxDb(
    async (pool: Pool) => {
      const coaRes = await pool.query(
        'SELECT id, kode, nama, tipe, saldo_normal, is_header FROM mst_coa WHERE aktif = TRUE ORDER BY kode ASC'
      );
      const coas = coaRes.rows;

      if (filter.jenis === 'BUKU_BESAR') {
        const targetCoa = coas.find((c) => Number(c.id) === filter.coaId) || coas[0];
        if (!targetCoa) return { jenis: 'BUKU_BESAR', coa: null, saldoAwal: 0, saldoAkhir: 0, rows: [] };

        const prevRes = await pool.query(
          `SELECT COALESCE(SUM(d.debet), 0)::float8 AS debet, COALESCE(SUM(d.kredit), 0)::float8 AS kredit
           FROM acc_jurnal_d d
           JOIN acc_jurnal_h h ON h.id = d.jurnal_id
           WHERE h.status = 'POSTED' AND d.coa_id = $1 AND h.tanggal < $2`,
          [targetCoa.id, filter.tglMulai]
        );
        const prevD = Number(prevRes.rows[0]?.debet || 0);
        const prevK = Number(prevRes.rows[0]?.kredit || 0);
        const saldoAwal = roundMoney(targetCoa.saldo_normal === 'DEBET' ? prevD - prevK : prevK - prevD);

        const mutRes = await pool.query(
          `SELECT h.tanggal::text AS tanggal, h.no_bukti, h.jenis_sumber,
                  COALESCE(NULLIF(d.keterangan, ''), h.keterangan) AS keterangan,
                  d.debet::float8, d.kredit::float8
           FROM acc_jurnal_d d
           JOIN acc_jurnal_h h ON h.id = d.jurnal_id
           WHERE h.status = 'POSTED' AND d.coa_id = $1 AND h.tanggal BETWEEN $2 AND $3
           ORDER BY h.tanggal ASC, h.id ASC, d.no_urut ASC`,
          [targetCoa.id, filter.tglMulai, filter.tglSelesai]
        );

        let running = saldoAwal;
        const rows = mutRes.rows.map((r) => {
          const deb = roundMoney(r.debet);
          const kre = roundMoney(r.kredit);
          running = roundMoney(targetCoa.saldo_normal === 'DEBET' ? running + deb - kre : running + kre - deb);
          return {
            tanggal: formatIsoDate(r.tanggal),
            no_bukti: r.no_bukti,
            jenis_sumber: r.jenis_sumber,
            keterangan: r.keterangan || '-',
            debet: deb,
            kredit: kre,
            saldo: running,
          };
        });

        return { jenis: 'BUKU_BESAR', coa: targetCoa, saldoAwal, saldoAkhir: running, rows };
      }

      const endCond = filter.jenis === 'NERACA' ? 'h.tanggal <= $1' : 'h.tanggal BETWEEN $1 AND $2';
      const params = filter.jenis === 'NERACA' ? [filter.tglSelesai] : [filter.tglMulai, filter.tglSelesai];
      const aggRes = await pool.query(
        `SELECT d.coa_id, COALESCE(SUM(d.debet), 0)::float8 AS debet, COALESCE(SUM(d.kredit), 0)::float8 AS kredit
         FROM acc_jurnal_d d
         JOIN acc_jurnal_h h ON h.id = d.jurnal_id
         WHERE h.status = 'POSTED' AND ${endCond}
         GROUP BY d.coa_id`,
        params
      );

      const aggMap = new Map<number, { debet: number; kredit: number }>(
        aggRes.rows.map((r) => [Number(r.coa_id), { debet: Number(r.debet), kredit: Number(r.kredit) }])
      );

      return buildFinanceStatements(filter.jenis, coas, aggMap, filter.tglMulai, filter.tglSelesai);
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const coas = [...store.master!.coa].filter((c) => c.aktif).sort((a, b) => a.kode.localeCompare(b.kode));
      const postedJournals = new Map(trx.jurnalH.filter((j) => j.status === 'POSTED').map((j) => [j.id, j]));

      if (filter.jenis === 'BUKU_BESAR') {
        const targetCoa = coas.find((c) => c.id === filter.coaId) || coas[0];
        if (!targetCoa) return { jenis: 'BUKU_BESAR', coa: null, saldoAwal: 0, saldoAkhir: 0, rows: [] };

        let prevD = 0;
        let prevK = 0;
        const mutasi: Array<Record<string, any>> = [];

        for (const d of trx.jurnalD) {
          if (d.coa_id !== targetCoa.id) continue;
          const h = postedJournals.get(d.jurnal_id);
          if (!h) continue;
          if (h.tanggal < filter.tglMulai) {
            prevD += d.debet;
            prevK += d.kredit;
          } else if (h.tanggal <= filter.tglSelesai) {
            mutasi.push({
              hId: h.id,
              no_urut: d.no_urut,
              tanggal: h.tanggal,
              no_bukti: h.no_bukti,
              jenis_sumber: h.jenis_sumber,
              keterangan: d.keterangan || h.keterangan || '-',
              debet: roundMoney(d.debet),
              kredit: roundMoney(d.kredit),
            });
          }
        }

        mutasi.sort((a, b) =>
          a.tanggal !== b.tanggal
            ? a.tanggal.localeCompare(b.tanggal)
            : a.hId !== b.hId
              ? a.hId - b.hId
              : a.no_urut - b.no_urut
        );

        const saldoAwal = roundMoney(targetCoa.saldo_normal === 'DEBET' ? prevD - prevK : prevK - prevD);
        let running = saldoAwal;
        const rows = mutasi.map((m) => {
          running = roundMoney(targetCoa.saldo_normal === 'DEBET' ? running + m.debet - m.kredit : running + m.kredit - m.debet);
          return {
            tanggal: m.tanggal,
            no_bukti: m.no_bukti,
            jenis_sumber: m.jenis_sumber,
            keterangan: m.keterangan,
            debet: m.debet,
            kredit: m.kredit,
            saldo: running,
          };
        });

        return { jenis: 'BUKU_BESAR', coa: targetCoa, saldoAwal, saldoAkhir: running, rows };
      }

      const aggMap = new Map<number, { debet: number; kredit: number }>();
      for (const d of trx.jurnalD) {
        const h = postedJournals.get(d.jurnal_id);
        if (!h) continue;
        if (filter.jenis === 'NERACA') {
          if (h.tanggal > filter.tglSelesai) continue;
        } else {
          if (h.tanggal < filter.tglMulai || h.tanggal > filter.tglSelesai) continue;
        }
        const cur = aggMap.get(d.coa_id) || { debet: 0, kredit: 0 };
        cur.debet += d.debet;
        cur.kredit += d.kredit;
        aggMap.set(d.coa_id, cur);
      }

      return buildFinanceStatements(filter.jenis, coas, aggMap, filter.tglMulai, filter.tglSelesai);
    }
  );
}

function buildFinanceStatements(
  jenis: 'NERACA' | 'LABA_RUGI',
  coas: Array<any>,
  aggMap: Map<number, { debet: number; kredit: number }>,
  tglMulai: string,
  tglSelesai: string
) {
  const withSaldo = coas
    .filter((c) => !c.is_header)
    .map((c) => {
      const agg = aggMap.get(Number(c.id)) || { debet: 0, kredit: 0 };
      const saldo = roundMoney(c.saldo_normal === 'DEBET' ? agg.debet - agg.kredit : agg.kredit - agg.debet);
      return {
        id: Number(c.id),
        kode: c.kode,
        nama: c.nama,
        tipe: c.tipe as string,
        saldo_normal: c.saldo_normal as string,
        saldo,
      };
    });

  // Hitung Laba/Rugi berjalan (PENDAPATAN - HPP - BEBAN)
  const pendapatanRows = withSaldo.filter((c) => c.tipe === 'PENDAPATAN');
  const hppRows = withSaldo.filter((c) => c.tipe === 'HPP');
  const bebanRows = withSaldo.filter((c) => c.tipe === 'BEBAN');

  // Akun pendapatan dengan saldo_normal DEBET (mis. Retur Penjualan 4-1002) mengurangi total pendapatan
  const totalPendapatan = roundMoney(
    pendapatanRows.reduce((acc, c) => acc + (c.saldo_normal === 'KREDIT' ? c.saldo : -c.saldo), 0)
  );
  const totalHpp = roundMoney(hppRows.reduce((acc, c) => acc + c.saldo, 0));
  const labaKotor = roundMoney(totalPendapatan - totalHpp);
  const totalBeban = roundMoney(bebanRows.reduce((acc, c) => acc + c.saldo, 0));
  const labaBersih = roundMoney(labaKotor - totalBeban);

  if (jenis === 'LABA_RUGI') {
    return {
      jenis: 'LABA_RUGI',
      periode: { tglMulai, tglSelesai },
      pendapatan: pendapatanRows,
      hpp: hppRows,
      beban: bebanRows,
      summary: {
        totalPendapatan,
        totalHpp,
        labaKotor,
        totalBeban,
        labaBersih,
      },
    };
  }

  const asetRows = withSaldo.filter((c) => c.tipe === 'ASET');
  const kewajibanRows = withSaldo.filter((c) => c.tipe === 'KEWAJIBAN');
  const modalRows = withSaldo.filter((c) => c.tipe === 'MODAL');

  const totalAset = roundMoney(asetRows.reduce((a, b) => a + b.saldo, 0));
  const totalKewajiban = roundMoney(kewajibanRows.reduce((a, b) => a + b.saldo, 0));
  const totalModalDisetor = roundMoney(modalRows.reduce((a, b) => a + b.saldo, 0));
  const totalEkuitas = roundMoney(totalModalDisetor + labaBersih);
  const totalPasiva = roundMoney(totalKewajiban + totalEkuitas);

  return {
    jenis: 'NERACA',
    perTanggal: tglSelesai,
    aset: asetRows,
    kewajiban: kewajibanRows,
    modal: [
      ...modalRows,
      {
        id: 0,
        kode: '3-9999',
        nama: 'Laba / Rugi Periode Berjalan',
        tipe: 'MODAL',
        saldo_normal: 'KREDIT',
        saldo: labaBersih,
      },
    ],
    summary: {
      totalAset,
      totalKewajiban,
      totalEkuitas,
      totalPasiva,
      seimbang: Math.abs(totalAset - totalPasiva) <= 1,
    },
  };
}

// ============================================================================
// 8. UJI KONSISTENSI & REKONSILIASI STOK
// ============================================================================

export async function checkStockConsistency() {
  return runTrxDb(
    async (pool: Pool) => {
      const res = await pool.query(
        `SELECT b.id AS barang_id, b.kode AS barang_kode, b.nama AS barang_nama,
                g.id AS gudang_id, g.nama AS gudang_nama,
                COALESCE(sg.qty, 0)::float8 AS stok_gudang,
                COALESCE(ks.last_saldo, 0)::float8 AS saldo_kartu_stok,
                COALESCE(ks.sum_mutasi, 0)::float8 AS sum_mutasi_kartu
         FROM mst_barang b
         CROSS JOIN mst_gudang g
         LEFT JOIN inv_stok_gudang sg ON sg.barang_id = b.id AND sg.gudang_id = g.id
         LEFT JOIN (
           SELECT barang_id, gudang_id,
                  (ARRAY_AGG(saldo_akhir ORDER BY tanggal DESC, id DESC))[1] AS last_saldo,
                  SUM(qty_masuk - qty_keluar) AS sum_mutasi
           FROM inv_kartu_stok
           GROUP BY barang_id, gudang_id
         ) ks ON ks.barang_id = b.id AND ks.gudang_id = g.id
         WHERE sg.id IS NOT NULL OR ks.barang_id IS NOT NULL
         ORDER BY b.kode, g.kode`
      );

      const items = res.rows.map((r) => {
        const sg = roundQty(r.stok_gudang);
        const ksSaldo = roundQty(r.saldo_kartu_stok);
        const ksSum = roundQty(r.sum_mutasi_kartu);
        const selisih = roundQty(sg - ksSaldo);
        return {
          barang_id: Number(r.barang_id),
          barang_kode: r.barang_kode,
          barang_nama: r.barang_nama,
          gudang_id: Number(r.gudang_id),
          gudang_nama: r.gudang_nama,
          stok_gudang: sg,
          saldo_kartu_stok: ksSaldo,
          sum_mutasi_kartu: ksSum,
          selisih,
          konsisten: Math.abs(selisih) < 0.0001 && Math.abs(sg - ksSum) < 0.0001,
        };
      });

      return {
        totalDiperiksa: items.length,
        jumlahBermasalah: items.filter((i) => !i.konsisten).length,
        items,
      };
    },
    () => {
      const { store } = loadStoreWithTrx();
      const master = store.master!;
      const brgMap = new Map(master.barang.map((b) => [b.id, b]));
      const gdgMap = new Map(master.gudang.map((g) => [g.id, g]));

      const pairs = new Map<string, { barang_id: number; gudang_id: number }>();
      for (const sg of master.stokGudang) {
        pairs.set(`${sg.barang_id}:${sg.gudang_id}`, { barang_id: sg.barang_id, gudang_id: sg.gudang_id });
      }
      for (const ks of master.kartuStok) {
        pairs.set(`${ks.barang_id}:${ks.gudang_id}`, { barang_id: ks.barang_id, gudang_id: ks.gudang_id });
      }

      const items = Array.from(pairs.values()).map(({ barang_id, gudang_id }) => {
        const b = brgMap.get(barang_id);
        const g = gdgMap.get(gudang_id);
        const sgRow = master.stokGudang.find((s) => s.barang_id === barang_id && s.gudang_id === gudang_id);
        const sg = roundQty(sgRow?.qty || 0);
        const ksRows = master.kartuStok
          .filter((k) => k.barang_id === barang_id && k.gudang_id === gudang_id)
          .sort((a, b) => (a.tanggal !== b.tanggal ? a.tanggal.localeCompare(b.tanggal) : a.id - b.id));
        const lastSaldo = ksRows.length > 0 ? roundQty(ksRows[ksRows.length - 1].saldo_akhir) : 0;
        const sumMutasi = roundQty(ksRows.reduce((acc, k) => acc + k.qty_masuk - k.qty_keluar, 0));
        const selisih = roundQty(sg - lastSaldo);
        return {
          barang_id,
          barang_kode: b?.kode || '-',
          barang_nama: b?.nama || '-',
          gudang_id,
          gudang_nama: g?.nama || '-',
          stok_gudang: sg,
          saldo_kartu_stok: lastSaldo,
          sum_mutasi_kartu: sumMutasi,
          selisih,
          konsisten: Math.abs(selisih) < 0.0001 && Math.abs(sg - sumMutasi) < 0.0001,
        };
      });

      return {
        totalDiperiksa: items.length,
        jumlahBermasalah: items.filter((i) => !i.konsisten).length,
        items,
      };
    }
  );
}

export async function reconcileStockConsistency(): Promise<{ diperbaiki: number }> {
  return runTrxDb(
    async (pool: Pool) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const check = await client.query(
          `SELECT ks.barang_id, ks.gudang_id,
                  SUM(ks.qty_masuk - ks.qty_keluar)::numeric(18,4) AS target_qty
           FROM inv_kartu_stok ks
           GROUP BY ks.barang_id, ks.gudang_id`
        );
        let diperbaiki = 0;
        for (const r of check.rows) {
          const target = roundQty(Number(r.target_qty));
          const cur = await client.query(
            `SELECT qty FROM inv_stok_gudang WHERE barang_id = $1 AND gudang_id = $2 FOR UPDATE`,
            [r.barang_id, r.gudang_id]
          );
          const curQty = cur.rows[0] ? roundQty(Number(cur.rows[0].qty)) : 0;
          if (Math.abs(curQty - target) >= 0.0001) {
            await client.query(
              `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty, updated_at)
               VALUES ($1, $2, $3, NOW())
               ON CONFLICT (barang_id, gudang_id)
               DO UPDATE SET qty = $3, updated_at = NOW()`,
              [r.barang_id, r.gudang_id, target]
            );
            diperbaiki += 1;
          }
        }
        await client.query('COMMIT');
        return { diperbaiki };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    () => {
      const { store } = loadStoreWithTrx();
      const master = store.master!;
      const map = new Map<string, number>();
      for (const k of master.kartuStok) {
        const key = `${k.barang_id}:${k.gudang_id}`;
        map.set(key, roundQty((map.get(key) || 0) + k.qty_masuk - k.qty_keluar));
      }
      let diperbaiki = 0;
      for (const [key, target] of map.entries()) {
        const [bid, gid] = key.split(':').map(Number);
        const existing = master.stokGudang.find((s) => s.barang_id === bid && s.gudang_id === gid);
        if (!existing) {
          master.stokGudang.push({ id: nextId(master.stokGudang), barang_id: bid, gudang_id: gid, qty: target });
          diperbaiki += 1;
        } else if (Math.abs(existing.qty - target) >= 0.0001) {
          existing.qty = target;
          diperbaiki += 1;
        }
      }
      if (diperbaiki > 0) saveStoreWithTrx(store);
      return { diperbaiki };
    }
  );
}
