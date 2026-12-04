import { nextId } from './masterRepo.ts';
import {
  adjustStockPG,
  adjustStockPreview,
  assertNotClosedPeriodPG,
  assertNotClosedPeriodPreview,
  formatIsoDate,
  loadStoreWithTrx,
  nextNoBuktiPG,
  nextNoBuktiPreview,
  postJournalPG,
  postJournalPreview,
  resolveCoaMappingPG,
  resolveCoaMappingPreview,
  roundMoney,
  roundQty,
  runTrxDb,
  saveStoreWithTrx,
  withPgTransaction,
} from './trxCore.ts';
import type {
  JurnalDetailRecord,
  JurnalRecord,
  KasRecord,
  MutasiLineInput,
  MutasiLineRecord,
  MutasiRecord,
  OpnameChangedItem,
  OpnameKategoriItem,
  OpnameLineInput,
  OpnameLineRecord,
  OpnameRecord,
  TutupBukuRecord,
} from './trxTypes.ts';

// ============================================================================
// MUTASI ANTAR GUDANG
// ============================================================================

export async function listMutasi(): Promise<MutasiRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT m.*, ga.nama AS gudang_asal_nama, gt.nama AS gudang_tujuan_nama
           FROM trx_mutasi_h m
           JOIN mst_gudang ga ON ga.id = m.gudang_asal_id
           JOIN mst_gudang gt ON gt.id = m.gudang_tujuan_id
           ORDER BY m.id DESC LIMIT 150`
        ),
        pool.query(
          `SELECT d.*, b.kode AS barang_kode, b.nama AS barang_nama, s.kode AS satuan_kode
           FROM trx_mutasi_d d
           JOIN mst_barang b ON b.id = d.barang_id
           JOIN mst_satuan s ON s.id = d.satuan_id
           ORDER BY d.mutasi_id, d.no_urut`
        ),
      ]);
      const dMap = new Map<number, MutasiLineRecord[]>();
      for (const r of dRes.rows) {
        const mid = Number(r.mutasi_id);
        const arr = dMap.get(mid) || [];
        arr.push({
          id: Number(r.id),
          mutasi_id: mid,
          no_urut: Number(r.no_urut),
          barang_id: Number(r.barang_id),
          barang_kode: r.barang_kode,
          barang_nama: r.barang_nama,
          satuan_id: Number(r.satuan_id),
          satuan_kode: r.satuan_kode,
          faktor_konversi: Number(r.faktor_konversi),
          qty: Number(r.qty),
          qty_dasar: Number(r.qty_dasar),
        });
        dMap.set(mid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        gudang_asal_id: Number(r.gudang_asal_id),
        gudang_asal_nama: r.gudang_asal_nama,
        gudang_tujuan_id: Number(r.gudang_tujuan_id),
        gudang_tujuan_nama: r.gudang_tujuan_nama,
        status: r.status,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        details: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      return [...trx.mutasiH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          gudang_asal_nama: gdgMap.get(h.gudang_asal_id) || '',
          gudang_tujuan_nama: gdgMap.get(h.gudang_tujuan_id) || '',
          details: trx.mutasiD
            .filter((d) => d.mutasi_id === h.id)
            .map((d) => ({
              ...d,
              barang_kode: brgMap.get(d.barang_id)?.kode,
              barang_nama: brgMap.get(d.barang_id)?.nama,
              satuan_kode: satMap.get(d.satuan_id),
            })),
        }));
    }
  );
}

export async function createMutasi(
  input: {
    tanggal: string;
    gudang_asal_id: number;
    gudang_tujuan_id: number;
    keterangan: string;
    items: MutasiLineInput[];
  },
  userId: number
): Promise<MutasiRecord> {
  if (input.gudang_asal_id === input.gudang_tujuan_id) {
    throw new Error('Gudang asal dan gudang tujuan tidak boleh sama.');
  }
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const noBukti = await nextNoBuktiPG(client, 'MT', tanggal);

        const hRes = await client.query(
          `INSERT INTO trx_mutasi_h (no_bukti, tanggal, gudang_asal_id, gudang_tujuan_id, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,'POSTED',$5,$6) RETURNING id`,
          [noBukti, tanggal, input.gudang_asal_id, input.gudang_tujuan_id, input.keterangan, userId]
        );
        const mutasiId = Number(hRes.rows[0].id);

        for (let i = 0; i < input.items.length; i++) {
          const l = input.items[i];
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id=$1 AND satuan_id=$2',
            [l.barang_id, l.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(l.qty * faktor);

          const out = await adjustStockPG(client, {
            tanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_asal_id,
            deltaQtyDasar: -qtyDasar,
            jenisTransaksi: 'MUTASI_KELUAR',
            refId: mutasiId,
            noBukti,
            keterangan: `Mutasi keluar ${noBukti}`,
            userId,
          });
          await adjustStockPG(client, {
            tanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_tujuan_id,
            deltaQtyDasar: qtyDasar,
            jenisTransaksi: 'MUTASI_MASUK',
            refId: mutasiId,
            noBukti,
            hppOverride: out.hppSatuan,
            keterangan: `Mutasi masuk ${noBukti}`,
            userId,
          });

          await client.query(
            `INSERT INTO trx_mutasi_d (mutasi_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [mutasiId, i + 1, l.barang_id, l.satuan_id, faktor, l.qty, qtyDasar]
          );
        }
        return mutasiId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);
      const noBukti = nextNoBuktiPreview(trx, 'MT', tanggal);
      const mutasiId = nextId(trx.mutasiH);

      trx.mutasiH.push({
        id: mutasiId,
        no_bukti: noBukti,
        tanggal,
        gudang_asal_id: input.gudang_asal_id,
        gudang_tujuan_id: input.gudang_tujuan_id,
        status: 'POSTED',
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      for (let i = 0; i < input.items.length; i++) {
        const l = input.items[i];
        const satLink = m.barangSatuan.find((bs) => bs.barang_id === l.barang_id && bs.satuan_id === l.satuan_id);
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(l.qty * faktor);

        const out = adjustStockPreview(store, {
          tanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_asal_id,
          deltaQtyDasar: -qtyDasar,
          jenisTransaksi: 'MUTASI_KELUAR',
          refId: mutasiId,
          noBukti,
          keterangan: `Mutasi keluar ${noBukti}`,
          userId,
        });
        adjustStockPreview(store, {
          tanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_tujuan_id,
          deltaQtyDasar: qtyDasar,
          jenisTransaksi: 'MUTASI_MASUK',
          refId: mutasiId,
          noBukti,
          hppOverride: out.hppSatuan,
          keterangan: `Mutasi masuk ${noBukti}`,
          userId,
        });
        trx.mutasiD.push({
          id: nextId(trx.mutasiD),
          mutasi_id: mutasiId,
          no_urut: i + 1,
          barang_id: l.barang_id,
          satuan_id: l.satuan_id,
          faktor_konversi: faktor,
          qty: l.qty,
          qty_dasar: qtyDasar,
        });
      }

      saveStoreWithTrx(store);
      return mutasiId;
    }
  );

  const list = await listMutasi();
  return list.find((x) => x.id === createdId)!;
}

// ============================================================================
// STOK OPNAME & PENYESUAIAN STOK
// ============================================================================

export class StokSistemBerubahError extends Error {
  code = 'STOK_SISTEM_BERUBAH' as const;
  changedItems: OpnameChangedItem[];

  constructor(changedItems: OpnameChangedItem[]) {
    super('Stok sistem beberapa barang telah berubah sejak data dimuat. Periksa selisih terbaru sebelum posting.');
    this.name = 'StokSistemBerubahError';
    this.changedItems = changedItems;
  }
}

export interface OpnameFilterInput {
  tglMulai?: string;
  tglSelesai?: string;
  gudangId?: number;
  kategoriId?: number;
  status?: string;
}

export interface OpnameSaveInput {
  tanggal: string;
  gudang_id: number;
  kategori_id?: number | null;
  jenis?: 'OPNAME' | 'PENYESUAIAN';
  status?: 'DRAFT' | 'POSTED';
  hitung_buta?: boolean;
  force_stok_berubah?: boolean;
  keterangan: string;
  items: OpnameLineInput[];
}

interface NormalizedOpnameLine {
  barang_id: number;
  sudah_dihitung: boolean;
  stok_fisik: number | null;
  snapshot_stok_sistem: number | null;
  keterangan: string;
}

function normalizeAndValidateOpnameLines(
  items: OpnameLineInput[],
  targetStatus: 'DRAFT' | 'POSTED'
): NormalizedOpnameLine[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Minimal 1 barang dalam dokumen stok opname.');
  }
  const seen = new Set<number>();
  const normalized: NormalizedOpnameLine[] = [];

  for (let i = 0; i < items.length; i++) {
    const l = items[i];
    if (seen.has(l.barang_id)) {
      throw new Error('Barang yang sama tidak boleh muncul dua kali dalam satu dokumen opname.');
    }
    seen.add(l.barang_id);

    const hasNumericFisik =
      l.sudah_dihitung !== false && l.stok_fisik !== null && l.stok_fisik !== undefined;
    if (hasNumericFisik) {
      const val = Number(l.stok_fisik);
      if (!Number.isFinite(val) || val < 0) {
        throw new Error(`Baris ${i + 1}: Stok fisik tidak boleh negatif.`);
      }
      normalized.push({
        barang_id: l.barang_id,
        sudah_dihitung: true,
        stok_fisik: roundQty(val),
        snapshot_stok_sistem:
          l.snapshot_stok_sistem !== null && l.snapshot_stok_sistem !== undefined
            ? roundQty(Number(l.snapshot_stok_sistem))
            : null,
        keterangan: (l.keterangan || '').trim(),
      });
    } else {
      normalized.push({
        barang_id: l.barang_id,
        sudah_dihitung: false,
        stok_fisik: null,
        snapshot_stok_sistem:
          l.snapshot_stok_sistem !== null && l.snapshot_stok_sistem !== undefined
            ? roundQty(Number(l.snapshot_stok_sistem))
            : null,
        keterangan: (l.keterangan || '').trim(),
      });
    }
  }

  if (targetStatus === 'POSTED' && !normalized.some((x) => x.sudah_dihitung)) {
    throw new Error('Minimal 1 barang harus diisi Stok Fisik sebelum posting opname.');
  }

  return normalized;
}

export async function getOpnameItemsByKategori(
  gudangId: number,
  kategoriId: number
): Promise<OpnameKategoriItem[]> {
  return runTrxDb(
    async (pool) => {
      const res = await pool.query(
        `SELECT b.id AS barang_id, b.kode, COALESCE(b.barcode, '') AS barcode, b.nama,
                b.kategori_id, COALESCE(k.nama, '') AS kategori_nama,
                b.satuan_dasar_id AS satuan_id, COALESCE(s.kode, '') AS satuan_kode,
                COALESCE(sg.qty, 0) AS stok_sistem,
                COALESCE(NULLIF(b.hpp_terakhir, 0), b.harga_beli, 0) AS hpp_satuan
         FROM mst_barang b
         LEFT JOIN mst_kategori k ON k.id = b.kategori_id
         JOIN mst_satuan s ON s.id = b.satuan_dasar_id
         LEFT JOIN inv_stok_gudang sg ON sg.barang_id = b.id AND sg.gudang_id = $1
         WHERE b.aktif = TRUE AND b.kategori_id = $2
         ORDER BY LOWER(b.nama) ASC, b.kode ASC`,
        [gudangId, kategoriId]
      );
      return res.rows.map((r) => ({
        barang_id: Number(r.barang_id),
        kode: String(r.kode),
        barcode: String(r.barcode || ''),
        nama: String(r.nama),
        kategori_id: r.kategori_id ? Number(r.kategori_id) : null,
        kategori_nama: String(r.kategori_nama || ''),
        satuan_id: Number(r.satuan_id),
        satuan_kode: String(r.satuan_kode || ''),
        stok_sistem: roundQty(Number(r.stok_sistem || 0)),
        hpp_satuan: roundMoney(Number(r.hpp_satuan || 0)),
      }));
    },
    () => {
      const { store } = loadStoreWithTrx();
      const m = store.master!;
      const katMap = new Map(m.kategori.map((k) => [k.id, k.nama]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      return m.barang
        .filter((b) => b.aktif && b.kategori_id === kategoriId)
        .sort((a, b) => a.nama.localeCompare(b.nama, 'id') || a.kode.localeCompare(b.kode, 'id'))
        .map((b) => {
          const sg = m.stokGudang.find((s) => s.barang_id === b.id && s.gudang_id === gudangId);
          return {
            barang_id: b.id,
            kode: b.kode,
            barcode: b.barcode || '',
            nama: b.nama,
            kategori_id: b.kategori_id,
            kategori_nama: b.kategori_id ? katMap.get(b.kategori_id) || '' : '',
            satuan_id: b.satuan_dasar_id,
            satuan_kode: satMap.get(b.satuan_dasar_id) || '',
            stok_sistem: roundQty(sg ? Number(sg.qty) : 0),
            hpp_satuan: roundMoney(Number(b.hpp_terakhir || b.harga_beli || 0)),
          };
        });
    }
  );
}

export async function listOpname(filter: OpnameFilterInput = {}): Promise<OpnameRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT o.*, g.nama AS gudang_nama, COALESCE(k.nama, '') AS kategori_nama
           FROM trx_opname_h o
           JOIN mst_gudang g ON g.id = o.gudang_id
           LEFT JOIN mst_kategori k ON k.id = o.kategori_id
           WHERE ($1::date IS NULL OR o.tanggal >= $1::date)
             AND ($2::date IS NULL OR o.tanggal <= $2::date)
             AND ($3::bigint IS NULL OR o.gudang_id = $3)
             AND ($4::bigint IS NULL OR o.kategori_id = $4)
             AND ($5::text IS NULL OR o.status = $5)
           ORDER BY o.id DESC LIMIT 200`,
          [
            filter.tglMulai || null,
            filter.tglSelesai || null,
            filter.gudangId ?? null,
            filter.kategoriId ?? null,
            filter.status || null,
          ]
        ),
        pool.query(
          `SELECT d.*, b.kode AS barang_kode, b.nama AS barang_nama, COALESCE(b.barcode, '') AS barcode,
                  b.kategori_id, COALESCE(k.nama, '') AS kategori_nama, s.kode AS satuan_kode
           FROM trx_opname_d d
           JOIN mst_barang b ON b.id = d.barang_id
           LEFT JOIN mst_kategori k ON k.id = b.kategori_id
           JOIN mst_satuan s ON s.id = b.satuan_dasar_id
           ORDER BY d.opname_id, d.no_urut`
        ),
      ]);
      const dMap = new Map<number, OpnameLineRecord[]>();
      for (const r of dRes.rows) {
        const oid = Number(r.opname_id);
        const arr = dMap.get(oid) || [];
        const sudahDihitung =
          r.sudah_dihitung !== undefined && r.sudah_dihitung !== null
            ? Boolean(r.sudah_dihitung)
            : r.stok_fisik !== null && r.stok_fisik !== undefined;
        arr.push({
          id: Number(r.id),
          opname_id: oid,
          no_urut: Number(r.no_urut),
          barang_id: Number(r.barang_id),
          barang_kode: r.barang_kode,
          barang_nama: r.barang_nama,
          barcode: r.barcode || '',
          kategori_id: r.kategori_id ? Number(r.kategori_id) : null,
          kategori_nama: r.kategori_nama || '',
          satuan_kode: r.satuan_kode,
          stok_sistem: Number(r.stok_sistem),
          stok_fisik: sudahDihitung && r.stok_fisik !== null ? Number(r.stok_fisik) : null,
          sudah_dihitung: sudahDihitung,
          selisih: Number(r.selisih),
          hpp_satuan: Number(r.hpp_satuan),
          nilai_selisih: Number(r.nilai_selisih),
          keterangan: r.keterangan || '',
        });
        dMap.set(oid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        gudang_id: Number(r.gudang_id),
        gudang_nama: r.gudang_nama,
        kategori_id: r.kategori_id ? Number(r.kategori_id) : null,
        kategori_nama: r.kategori_nama || '',
        jenis: r.jenis,
        status: r.status,
        hitung_buta: Boolean(r.hitung_buta),
        alasan_batal: r.alasan_batal || null,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : undefined,
        details: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const katMap = new Map(m.kategori.map((k) => [k.id, k.nama]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      return [...trx.opnameH]
        .filter((h) => {
          if (filter.tglMulai && h.tanggal < filter.tglMulai) return false;
          if (filter.tglSelesai && h.tanggal > filter.tglSelesai) return false;
          if (filter.gudangId && h.gudang_id !== filter.gudangId) return false;
          if (filter.kategoriId && (h.kategori_id ?? null) !== filter.kategoriId) return false;
          if (filter.status && h.status !== filter.status) return false;
          return true;
        })
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          kategori_id: h.kategori_id ?? null,
          kategori_nama: h.kategori_id ? katMap.get(h.kategori_id) || '' : '',
          gudang_nama: gdgMap.get(h.gudang_id) || '',
          hitung_buta: Boolean(h.hitung_buta),
          alasan_batal: h.alasan_batal ?? null,
          updated_at: h.updated_at,
          details: trx.opnameD
            .filter((d) => d.opname_id === h.id)
            .sort((a, b) => a.no_urut - b.no_urut)
            .map((d) => {
              const brg = brgMap.get(d.barang_id);
              const sudahDihitung =
                d.sudah_dihitung !== undefined
                  ? Boolean(d.sudah_dihitung)
                  : d.stok_fisik !== null && d.stok_fisik !== undefined;
              return {
                ...d,
                barang_kode: brg?.kode,
                barang_nama: brg?.nama,
                barcode: brg?.barcode || '',
                kategori_id: brg?.kategori_id ?? null,
                kategori_nama: brg?.kategori_id ? katMap.get(brg.kategori_id) || '' : '',
                satuan_kode: brg ? satMap.get(brg.satuan_dasar_id) : '',
                sudah_dihitung: sudahDihitung,
                stok_fisik: sudahDihitung && d.stok_fisik !== null ? Number(d.stok_fisik) : null,
              };
            }),
        }));
    }
  );
}

export async function createOpname(
  input: OpnameSaveInput,
  userId: number
): Promise<OpnameRecord> {
  const tanggal = formatIsoDate(input.tanggal);
  const jenis = input.jenis || 'OPNAME';
  const targetStatus: 'DRAFT' | 'POSTED' = input.status || 'POSTED';
  const kategoriId = input.kategori_id ?? null;
  const hitungButa = Boolean(input.hitung_buta);
  const forceStokBerubah = Boolean(input.force_stok_berubah);
  const prefix = jenis === 'OPNAME' ? 'SO' : 'PS';

  const normalizedLines = normalizeAndValidateOpnameLines(input.items, targetStatus);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);

        // Lock and evaluate all items against current warehouse stock
        const evaluatedLines: Array<{
          line: NormalizedOpnameLine;
          hppSatuan: number;
          stokSistem: number;
          selisih: number;
          nilaiSelisih: number;
          kode: string;
          nama: string;
          satuanKode: string;
        }> = [];
        const changedItems: OpnameChangedItem[] = [];

        for (const l of normalizedLines) {
          const brgRes = await client.query(
            `SELECT b.kode, b.nama, b.hpp_terakhir, b.harga_beli, COALESCE(s.kode, '') AS satuan_kode
             FROM mst_barang b
             LEFT JOIN mst_satuan s ON s.id = b.satuan_dasar_id
             WHERE b.id = $1 FOR UPDATE OF b`,
            [l.barang_id]
          );
          if ((brgRes.rowCount ?? 0) === 0) throw new Error('Barang tidak ditemukan.');
          const brgRow = brgRes.rows[0];
          const hppSatuan = roundMoney(Number(brgRow.hpp_terakhir || brgRow.harga_beli || 0));

          const stokRes = await client.query(
            'SELECT qty FROM inv_stok_gudang WHERE barang_id = $1 AND gudang_id = $2 FOR UPDATE',
            [l.barang_id, input.gudang_id]
          );
          const stokSistem = roundQty(stokRes.rowCount ? Number(stokRes.rows[0].qty) : 0);

          if (
            targetStatus === 'POSTED' &&
            l.sudah_dihitung &&
            l.stok_fisik !== null &&
            l.snapshot_stok_sistem !== null &&
            Math.abs(stokSistem - l.snapshot_stok_sistem) > 0.0001
          ) {
            changedItems.push({
              barang_id: l.barang_id,
              barang_kode: String(brgRow.kode),
              barang_nama: String(brgRow.nama),
              satuan_kode: String(brgRow.satuan_kode || ''),
              snapshot_stok_sistem: l.snapshot_stok_sistem,
              live_stok_sistem: stokSistem,
              stok_fisik: l.stok_fisik,
              selisih_baru: roundQty(l.stok_fisik - stokSistem),
            });
          }

          const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
          const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;

          evaluatedLines.push({
            line: l,
            hppSatuan,
            stokSistem,
            selisih,
            nilaiSelisih,
            kode: String(brgRow.kode),
            nama: String(brgRow.nama),
            satuanKode: String(brgRow.satuan_kode || ''),
          });
        }

        if (targetStatus === 'POSTED' && changedItems.length > 0 && !forceStokBerubah) {
          throw new StokSistemBerubahError(changedItems);
        }

        const noBukti = await nextNoBuktiPG(client, prefix, tanggal);

        const hRes = await client.query(
          `INSERT INTO trx_opname_h (no_bukti, tanggal, gudang_id, kategori_id, jenis, status, hitung_buta, keterangan, user_id, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW()) RETURNING id`,
          [noBukti, tanggal, input.gudang_id, kategoriId, jenis, targetStatus, hitungButa, input.keterangan || '', userId]
        );
        const opnameId = Number(hRes.rows[0].id);

        let totalNilaiSelisih = 0;
        for (let i = 0; i < evaluatedLines.length; i++) {
          const ev = evaluatedLines[i];
          if (ev.line.sudah_dihitung) {
            totalNilaiSelisih = roundMoney(totalNilaiSelisih + ev.nilaiSelisih);
          }

          await client.query(
            `INSERT INTO trx_opname_d (opname_id, no_urut, barang_id, stok_sistem, stok_fisik, sudah_dihitung, selisih, hpp_satuan, nilai_selisih, keterangan)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              opnameId,
              i + 1,
              ev.line.barang_id,
              ev.stokSistem,
              ev.line.sudah_dihitung ? ev.line.stok_fisik : null,
              ev.line.sudah_dihitung,
              ev.selisih,
              ev.hppSatuan,
              ev.nilaiSelisih,
              ev.line.keterangan,
            ]
          );

          if (targetStatus === 'POSTED' && ev.line.sudah_dihitung && ev.selisih !== 0) {
            await adjustStockPG(client, {
              tanggal,
              barangId: ev.line.barang_id,
              gudangId: input.gudang_id,
              deltaQtyDasar: ev.selisih,
              jenisTransaksi: jenis,
              refId: opnameId,
              noBukti,
              hppOverride: ev.hppSatuan,
              keterangan: ev.line.keterangan || `${jenis} ${noBukti}`,
              userId,
              enforceStockLimit: false,
            });
          }
        }

        if (targetStatus === 'POSTED' && totalNilaiSelisih !== 0) {
          const coa = await resolveCoaMappingPG(client);
          const absVal = Math.abs(totalNilaiSelisih);
          const lines =
            totalNilaiSelisih > 0
              ? [
                  { coa_id: coa.persediaanId, debet: absVal, kredit: 0 },
                  { coa_id: coa.penyesuaianStokId, debet: 0, kredit: absVal },
                ]
              : [
                  { coa_id: coa.penyesuaianStokId, debet: absVal, kredit: 0 },
                  { coa_id: coa.persediaanId, debet: 0, kredit: absVal },
                ];
          await postJournalPG(client, {
            tanggal,
            jenis_sumber: jenis,
            ref_id: opnameId,
            ref_no_bukti: noBukti,
            keterangan: `Penyesuaian nilai persediaan (${noBukti})`,
            user_id: userId,
            lines,
          });
        }
        return opnameId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);

      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      const changedItems: OpnameChangedItem[] = [];
      const evaluatedLines: Array<{
        line: NormalizedOpnameLine;
        hppSatuan: number;
        stokSistem: number;
        selisih: number;
        nilaiSelisih: number;
      }> = [];

      for (const l of normalizedLines) {
        const brg = m.barang.find((b) => b.id === l.barang_id);
        if (!brg) throw new Error('Barang tidak ditemukan.');
        const hppSatuan = roundMoney(Number(brg.hpp_terakhir || brg.harga_beli || 0));
        const sg = m.stokGudang.find((s) => s.barang_id === l.barang_id && s.gudang_id === input.gudang_id);
        const stokSistem = roundQty(sg ? Number(sg.qty) : 0);

        if (
          targetStatus === 'POSTED' &&
          l.sudah_dihitung &&
          l.stok_fisik !== null &&
          l.snapshot_stok_sistem !== null &&
          Math.abs(stokSistem - l.snapshot_stok_sistem) > 0.0001
        ) {
          changedItems.push({
            barang_id: l.barang_id,
            barang_kode: brg.kode,
            barang_nama: brg.nama,
            satuan_kode: satMap.get(brg.satuan_dasar_id) || '',
            snapshot_stok_sistem: l.snapshot_stok_sistem,
            live_stok_sistem: stokSistem,
            stok_fisik: l.stok_fisik,
            selisih_baru: roundQty(l.stok_fisik - stokSistem),
          });
        }

        const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
        const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;
        evaluatedLines.push({ line: l, hppSatuan, stokSistem, selisih, nilaiSelisih });
      }

      if (targetStatus === 'POSTED' && changedItems.length > 0 && !forceStokBerubah) {
        throw new StokSistemBerubahError(changedItems);
      }

      const noBukti = nextNoBuktiPreview(trx, prefix, tanggal);
      const opnameId = nextId(trx.opnameH);
      const nowIso = new Date().toISOString();

      trx.opnameH.push({
        id: opnameId,
        no_bukti: noBukti,
        tanggal,
        gudang_id: input.gudang_id,
        kategori_id: kategoriId,
        jenis,
        status: targetStatus,
        hitung_buta: hitungButa,
        alasan_batal: null,
        keterangan: input.keterangan || '',
        created_at: nowIso,
        updated_at: nowIso,
      });

      let totalNilaiSelisih = 0;
      for (let i = 0; i < evaluatedLines.length; i++) {
        const ev = evaluatedLines[i];
        if (ev.line.sudah_dihitung) {
          totalNilaiSelisih = roundMoney(totalNilaiSelisih + ev.nilaiSelisih);
        }

        trx.opnameD.push({
          id: nextId(trx.opnameD),
          opname_id: opnameId,
          no_urut: i + 1,
          barang_id: ev.line.barang_id,
          stok_sistem: ev.stokSistem,
          stok_fisik: ev.line.sudah_dihitung ? ev.line.stok_fisik : null,
          sudah_dihitung: ev.line.sudah_dihitung,
          selisih: ev.selisih,
          hpp_satuan: ev.hppSatuan,
          nilai_selisih: ev.nilaiSelisih,
          keterangan: ev.line.keterangan,
        });

        if (targetStatus === 'POSTED' && ev.line.sudah_dihitung && ev.selisih !== 0) {
          adjustStockPreview(store, {
            tanggal,
            barangId: ev.line.barang_id,
            gudangId: input.gudang_id,
            deltaQtyDasar: ev.selisih,
            jenisTransaksi: jenis,
            refId: opnameId,
            noBukti,
            hppOverride: ev.hppSatuan,
            keterangan: ev.line.keterangan || `${jenis} ${noBukti}`,
            userId,
            enforceStockLimit: false,
          });
        }
      }

      if (targetStatus === 'POSTED' && totalNilaiSelisih !== 0) {
        const coa = resolveCoaMappingPreview(store);
        const absVal = Math.abs(totalNilaiSelisih);
        const lines =
          totalNilaiSelisih > 0
            ? [
                { coa_id: coa.persediaanId, debet: absVal, kredit: 0 },
                { coa_id: coa.penyesuaianStokId, debet: 0, kredit: absVal },
              ]
            : [
                { coa_id: coa.penyesuaianStokId, debet: absVal, kredit: 0 },
                { coa_id: coa.persediaanId, debet: 0, kredit: absVal },
              ];
        postJournalPreview(store, trx, {
          tanggal,
          jenis_sumber: jenis,
          ref_id: opnameId,
          ref_no_bukti: noBukti,
          keterangan: `Penyesuaian nilai persediaan (${noBukti})`,
          user_id: userId,
          lines,
        });
      }

      saveStoreWithTrx(store);
      return opnameId;
    }
  );

  const list = await listOpname();
  return list.find((x) => x.id === createdId)!;
}

export async function updateOpnameDraft(
  id: number,
  input: OpnameSaveInput
): Promise<OpnameRecord> {
  const tanggal = formatIsoDate(input.tanggal);
  const kategoriId = input.kategori_id ?? null;
  const hitungButa = Boolean(input.hitung_buta);
  const normalizedLines = normalizeAndValidateOpnameLines(input.items, 'DRAFT');

  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM trx_opname_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Dokumen stok opname tidak ditemukan.');
        if (hRes.rows[0].status !== 'DRAFT') {
          throw new Error('Hanya dokumen berstatus DRAFT yang dapat diubah.');
        }
        await assertNotClosedPeriodPG(client, tanggal);

        await client.query(
          `UPDATE trx_opname_h
           SET tanggal = $1, gudang_id = $2, kategori_id = $3, hitung_buta = $4, keterangan = $5, updated_at = NOW()
           WHERE id = $6`,
          [tanggal, input.gudang_id, kategoriId, hitungButa, input.keterangan || '', id]
        );
        await client.query('DELETE FROM trx_opname_d WHERE opname_id = $1', [id]);

        for (let i = 0; i < normalizedLines.length; i++) {
          const l = normalizedLines[i];
          const brgRes = await client.query(
            'SELECT hpp_terakhir, harga_beli FROM mst_barang WHERE id = $1',
            [l.barang_id]
          );
          if ((brgRes.rowCount ?? 0) === 0) throw new Error('Barang tidak ditemukan.');
          const hppSatuan = roundMoney(Number(brgRes.rows[0].hpp_terakhir || brgRes.rows[0].harga_beli || 0));

          const stokRes = await client.query(
            'SELECT qty FROM inv_stok_gudang WHERE barang_id = $1 AND gudang_id = $2',
            [l.barang_id, input.gudang_id]
          );
          const stokSistem = roundQty(stokRes.rowCount ? Number(stokRes.rows[0].qty) : 0);
          const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
          const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;

          await client.query(
            `INSERT INTO trx_opname_d (opname_id, no_urut, barang_id, stok_sistem, stok_fisik, sudah_dihitung, selisih, hpp_satuan, nilai_selisih, keterangan)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              id,
              i + 1,
              l.barang_id,
              stokSistem,
              l.sudah_dihitung ? l.stok_fisik : null,
              l.sudah_dihitung,
              selisih,
              hppSatuan,
              nilaiSelisih,
              l.keterangan,
            ]
          );
        }
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const h = trx.opnameH.find((x) => x.id === id);
      if (!h) throw new Error('Dokumen stok opname tidak ditemukan.');
      if (h.status !== 'DRAFT') {
        throw new Error('Hanya dokumen berstatus DRAFT yang dapat diubah.');
      }
      assertNotClosedPeriodPreview(store, tanggal);

      h.tanggal = tanggal;
      h.gudang_id = input.gudang_id;
      h.kategori_id = kategoriId;
      h.hitung_buta = hitungButa;
      h.keterangan = input.keterangan || '';
      h.updated_at = new Date().toISOString();

      trx.opnameD = trx.opnameD.filter((d) => d.opname_id !== id);
      for (let i = 0; i < normalizedLines.length; i++) {
        const l = normalizedLines[i];
        const brg = m.barang.find((b) => b.id === l.barang_id);
        if (!brg) throw new Error('Barang tidak ditemukan.');
        const hppSatuan = roundMoney(Number(brg.hpp_terakhir || brg.harga_beli || 0));
        const sg = m.stokGudang.find((s) => s.barang_id === l.barang_id && s.gudang_id === input.gudang_id);
        const stokSistem = roundQty(sg ? Number(sg.qty) : 0);
        const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
        const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;

        trx.opnameD.push({
          id: nextId(trx.opnameD),
          opname_id: id,
          no_urut: i + 1,
          barang_id: l.barang_id,
          stok_sistem: stokSistem,
          stok_fisik: l.sudah_dihitung ? l.stok_fisik : null,
          sudah_dihitung: l.sudah_dihitung,
          selisih,
          hpp_satuan: hppSatuan,
          nilai_selisih: nilaiSelisih,
          keterangan: l.keterangan,
        });
      }

      saveStoreWithTrx(store);
    }
  );

  const list = await listOpname();
  return list.find((x) => x.id === id)!;
}

export async function postOpnameDraft(
  id: number,
  input: Partial<OpnameSaveInput> | null,
  userId: number
): Promise<OpnameRecord> {
  const forceStokBerubah = Boolean(input?.force_stok_berubah);

  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM trx_opname_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Dokumen stok opname tidak ditemukan.');
        const h = hRes.rows[0];
        if (h.status !== 'DRAFT') {
          throw new Error('Hanya dokumen berstatus DRAFT yang dapat diposting.');
        }

        const tanggal = formatIsoDate(input?.tanggal || h.tanggal);
        const gudangId = input?.gudang_id ?? Number(h.gudang_id);
        const kategoriId = input?.kategori_id !== undefined ? input.kategori_id : (h.kategori_id ? Number(h.kategori_id) : null);
        const hitungButa = input?.hitung_buta !== undefined ? Boolean(input.hitung_buta) : Boolean(h.hitung_buta);
        const keterangan = input?.keterangan !== undefined ? input.keterangan : (h.keterangan || '');
        const jenis = (h.jenis || 'OPNAME') as 'OPNAME' | 'PENYESUAIAN';
        const noBukti = String(h.no_bukti);

        await assertNotClosedPeriodPG(client, tanggal);

        let linesToPost: NormalizedOpnameLine[];
        if (input?.items && input.items.length > 0) {
          linesToPost = normalizeAndValidateOpnameLines(input.items, 'POSTED');
        } else {
          const dRes = await client.query(
            'SELECT * FROM trx_opname_d WHERE opname_id = $1 ORDER BY no_urut',
            [id]
          );
          const mapped: OpnameLineInput[] = dRes.rows.map((r) => {
            const counted =
              r.sudah_dihitung !== undefined && r.sudah_dihitung !== null
                ? Boolean(r.sudah_dihitung)
                : r.stok_fisik !== null && r.stok_fisik !== undefined;
            return {
              barang_id: Number(r.barang_id),
              sudah_dihitung: counted,
              stok_fisik: counted && r.stok_fisik !== null ? Number(r.stok_fisik) : null,
              snapshot_stok_sistem: Number(r.stok_sistem),
              keterangan: r.keterangan || '',
            };
          });
          linesToPost = normalizeAndValidateOpnameLines(mapped, 'POSTED');
        }

        const changedItems: OpnameChangedItem[] = [];
        const evaluatedLines: Array<{
          line: NormalizedOpnameLine;
          hppSatuan: number;
          stokSistem: number;
          selisih: number;
          nilaiSelisih: number;
        }> = [];

        for (const l of linesToPost) {
          const brgRes = await client.query(
            `SELECT b.kode, b.nama, b.hpp_terakhir, b.harga_beli, COALESCE(s.kode, '') AS satuan_kode
             FROM mst_barang b
             LEFT JOIN mst_satuan s ON s.id = b.satuan_dasar_id
             WHERE b.id = $1 FOR UPDATE OF b`,
            [l.barang_id]
          );
          if ((brgRes.rowCount ?? 0) === 0) throw new Error('Barang tidak ditemukan.');
          const brgRow = brgRes.rows[0];
          const hppSatuan = roundMoney(Number(brgRow.hpp_terakhir || brgRow.harga_beli || 0));

          const stokRes = await client.query(
            'SELECT qty FROM inv_stok_gudang WHERE barang_id = $1 AND gudang_id = $2 FOR UPDATE',
            [l.barang_id, gudangId]
          );
          const stokSistem = roundQty(stokRes.rowCount ? Number(stokRes.rows[0].qty) : 0);

          if (
            l.sudah_dihitung &&
            l.stok_fisik !== null &&
            l.snapshot_stok_sistem !== null &&
            Math.abs(stokSistem - l.snapshot_stok_sistem) > 0.0001
          ) {
            changedItems.push({
              barang_id: l.barang_id,
              barang_kode: String(brgRow.kode),
              barang_nama: String(brgRow.nama),
              satuan_kode: String(brgRow.satuan_kode || ''),
              snapshot_stok_sistem: l.snapshot_stok_sistem,
              live_stok_sistem: stokSistem,
              stok_fisik: l.stok_fisik,
              selisih_baru: roundQty(l.stok_fisik - stokSistem),
            });
          }

          const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
          const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;
          evaluatedLines.push({ line: l, hppSatuan, stokSistem, selisih, nilaiSelisih });
        }

        if (changedItems.length > 0 && !forceStokBerubah) {
          throw new StokSistemBerubahError(changedItems);
        }

        await client.query(
          `UPDATE trx_opname_h
           SET tanggal = $1, gudang_id = $2, kategori_id = $3, hitung_buta = $4, keterangan = $5,
               status = 'POSTED', updated_at = NOW()
           WHERE id = $6`,
          [tanggal, gudangId, kategoriId, hitungButa, keterangan, id]
        );
        await client.query('DELETE FROM trx_opname_d WHERE opname_id = $1', [id]);

        let totalNilaiSelisih = 0;
        for (let i = 0; i < evaluatedLines.length; i++) {
          const ev = evaluatedLines[i];
          if (ev.line.sudah_dihitung) {
            totalNilaiSelisih = roundMoney(totalNilaiSelisih + ev.nilaiSelisih);
          }

          await client.query(
            `INSERT INTO trx_opname_d (opname_id, no_urut, barang_id, stok_sistem, stok_fisik, sudah_dihitung, selisih, hpp_satuan, nilai_selisih, keterangan)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              id,
              i + 1,
              ev.line.barang_id,
              ev.stokSistem,
              ev.line.sudah_dihitung ? ev.line.stok_fisik : null,
              ev.line.sudah_dihitung,
              ev.selisih,
              ev.hppSatuan,
              ev.nilaiSelisih,
              ev.line.keterangan,
            ]
          );

          if (ev.line.sudah_dihitung && ev.selisih !== 0) {
            await adjustStockPG(client, {
              tanggal,
              barangId: ev.line.barang_id,
              gudangId,
              deltaQtyDasar: ev.selisih,
              jenisTransaksi: jenis,
              refId: id,
              noBukti,
              hppOverride: ev.hppSatuan,
              keterangan: ev.line.keterangan || `${jenis} ${noBukti}`,
              userId,
              enforceStockLimit: false,
            });
          }
        }

        if (totalNilaiSelisih !== 0) {
          const coa = await resolveCoaMappingPG(client);
          const absVal = Math.abs(totalNilaiSelisih);
          const lines =
            totalNilaiSelisih > 0
              ? [
                  { coa_id: coa.persediaanId, debet: absVal, kredit: 0 },
                  { coa_id: coa.penyesuaianStokId, debet: 0, kredit: absVal },
                ]
              : [
                  { coa_id: coa.penyesuaianStokId, debet: absVal, kredit: 0 },
                  { coa_id: coa.persediaanId, debet: 0, kredit: absVal },
                ];
          await postJournalPG(client, {
            tanggal,
            jenis_sumber: jenis,
            ref_id: id,
            ref_no_bukti: noBukti,
            keterangan: `Penyesuaian nilai persediaan (${noBukti})`,
            user_id: userId,
            lines,
          });
        }
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const h = trx.opnameH.find((x) => x.id === id);
      if (!h) throw new Error('Dokumen stok opname tidak ditemukan.');
      if (h.status !== 'DRAFT') {
        throw new Error('Hanya dokumen berstatus DRAFT yang dapat diposting.');
      }

      const tanggal = formatIsoDate(input?.tanggal || h.tanggal);
      const gudangId = input?.gudang_id ?? h.gudang_id;
      const kategoriId = input?.kategori_id !== undefined ? input.kategori_id : (h.kategori_id ?? null);
      const hitungButa = input?.hitung_buta !== undefined ? Boolean(input.hitung_buta) : Boolean(h.hitung_buta);
      const keterangan = input?.keterangan !== undefined ? input.keterangan : h.keterangan;
      const jenis = h.jenis || 'OPNAME';
      const noBukti = h.no_bukti;

      assertNotClosedPeriodPreview(store, tanggal);

      let linesToPost: NormalizedOpnameLine[];
      if (input?.items && input.items.length > 0) {
        linesToPost = normalizeAndValidateOpnameLines(input.items, 'POSTED');
      } else {
        const existingDetails = trx.opnameD.filter((d) => d.opname_id === id).sort((a, b) => a.no_urut - b.no_urut);
        const mapped: OpnameLineInput[] = existingDetails.map((d) => {
          const counted = d.sudah_dihitung !== undefined ? Boolean(d.sudah_dihitung) : d.stok_fisik !== null;
          return {
            barang_id: d.barang_id,
            sudah_dihitung: counted,
            stok_fisik: counted && d.stok_fisik !== null ? Number(d.stok_fisik) : null,
            snapshot_stok_sistem: Number(d.stok_sistem),
            keterangan: d.keterangan || '',
          };
        });
        linesToPost = normalizeAndValidateOpnameLines(mapped, 'POSTED');
      }

      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      const changedItems: OpnameChangedItem[] = [];
      const evaluatedLines: Array<{
        line: NormalizedOpnameLine;
        hppSatuan: number;
        stokSistem: number;
        selisih: number;
        nilaiSelisih: number;
      }> = [];

      for (const l of linesToPost) {
        const brg = m.barang.find((b) => b.id === l.barang_id);
        if (!brg) throw new Error('Barang tidak ditemukan.');
        const hppSatuan = roundMoney(Number(brg.hpp_terakhir || brg.harga_beli || 0));
        const sg = m.stokGudang.find((s) => s.barang_id === l.barang_id && s.gudang_id === gudangId);
        const stokSistem = roundQty(sg ? Number(sg.qty) : 0);

        if (
          l.sudah_dihitung &&
          l.stok_fisik !== null &&
          l.snapshot_stok_sistem !== null &&
          Math.abs(stokSistem - l.snapshot_stok_sistem) > 0.0001
        ) {
          changedItems.push({
            barang_id: l.barang_id,
            barang_kode: brg.kode,
            barang_nama: brg.nama,
            satuan_kode: satMap.get(brg.satuan_dasar_id) || '',
            snapshot_stok_sistem: l.snapshot_stok_sistem,
            live_stok_sistem: stokSistem,
            stok_fisik: l.stok_fisik,
            selisih_baru: roundQty(l.stok_fisik - stokSistem),
          });
        }

        const selisih = l.sudah_dihitung && l.stok_fisik !== null ? roundQty(l.stok_fisik - stokSistem) : 0;
        const nilaiSelisih = l.sudah_dihitung ? roundMoney(selisih * hppSatuan) : 0;
        evaluatedLines.push({ line: l, hppSatuan, stokSistem, selisih, nilaiSelisih });
      }

      if (changedItems.length > 0 && !forceStokBerubah) {
        throw new StokSistemBerubahError(changedItems);
      }

      h.tanggal = tanggal;
      h.gudang_id = gudangId;
      h.kategori_id = kategoriId;
      h.hitung_buta = hitungButa;
      h.keterangan = keterangan;
      h.status = 'POSTED';
      h.updated_at = new Date().toISOString();

      trx.opnameD = trx.opnameD.filter((d) => d.opname_id !== id);
      let totalNilaiSelisih = 0;

      for (let i = 0; i < evaluatedLines.length; i++) {
        const ev = evaluatedLines[i];
        if (ev.line.sudah_dihitung) {
          totalNilaiSelisih = roundMoney(totalNilaiSelisih + ev.nilaiSelisih);
        }

        trx.opnameD.push({
          id: nextId(trx.opnameD),
          opname_id: id,
          no_urut: i + 1,
          barang_id: ev.line.barang_id,
          stok_sistem: ev.stokSistem,
          stok_fisik: ev.line.sudah_dihitung ? ev.line.stok_fisik : null,
          sudah_dihitung: ev.line.sudah_dihitung,
          selisih: ev.selisih,
          hpp_satuan: ev.hppSatuan,
          nilai_selisih: ev.nilaiSelisih,
          keterangan: ev.line.keterangan,
        });

        if (ev.line.sudah_dihitung && ev.selisih !== 0) {
          adjustStockPreview(store, {
            tanggal,
            barangId: ev.line.barang_id,
            gudangId,
            deltaQtyDasar: ev.selisih,
            jenisTransaksi: jenis,
            refId: id,
            noBukti,
            hppOverride: ev.hppSatuan,
            keterangan: ev.line.keterangan || `${jenis} ${noBukti}`,
            userId,
            enforceStockLimit: false,
          });
        }
      }

      if (totalNilaiSelisih !== 0) {
        const coa = resolveCoaMappingPreview(store);
        const absVal = Math.abs(totalNilaiSelisih);
        const lines =
          totalNilaiSelisih > 0
            ? [
                { coa_id: coa.persediaanId, debet: absVal, kredit: 0 },
                { coa_id: coa.penyesuaianStokId, debet: 0, kredit: absVal },
              ]
            : [
                { coa_id: coa.penyesuaianStokId, debet: absVal, kredit: 0 },
                { coa_id: coa.persediaanId, debet: 0, kredit: absVal },
              ];
        postJournalPreview(store, trx, {
          tanggal,
          jenis_sumber: jenis,
          ref_id: id,
          ref_no_bukti: noBukti,
          keterangan: `Penyesuaian nilai persediaan (${noBukti})`,
          user_id: userId,
          lines,
        });
      }

      saveStoreWithTrx(store);
    }
  );

  const list = await listOpname();
  return list.find((x) => x.id === id)!;
}

export async function cancelOpname(id: number, alasan: string, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM trx_opname_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Dokumen stok opname tidak ditemukan.');
        const h = hRes.rows[0];
        if (h.status === 'BATAL') throw new Error('Dokumen stok opname sudah dibatalkan.');

        await assertNotClosedPeriodPG(client, formatIsoDate(h.tanggal));

        if (h.status === 'POSTED') {
          const dRes = await client.query(
            'SELECT * FROM trx_opname_d WHERE opname_id = $1 ORDER BY no_urut',
            [id]
          );
          for (const d of dRes.rows) {
            const sudahDihitung =
              d.sudah_dihitung !== undefined && d.sudah_dihitung !== null
                ? Boolean(d.sudah_dihitung)
                : d.stok_fisik !== null && d.stok_fisik !== undefined;
            const selisih = Number(d.selisih || 0);
            if (sudahDihitung && selisih !== 0) {
              await adjustStockPG(client, {
                tanggal: new Date().toISOString().slice(0, 10),
                barangId: Number(d.barang_id),
                gudangId: Number(h.gudang_id),
                deltaQtyDasar: roundQty(-selisih),
                jenisTransaksi: 'BATAL_OPNAME',
                refId: id,
                noBukti: String(h.no_bukti),
                hppOverride: Number(d.hpp_satuan || 0),
                keterangan: `Batal opname ${h.no_bukti}: ${alasan}`,
                userId,
                enforceStockLimit: false,
              });
            }
          }

          const jRes = await client.query(
            `SELECT * FROM acc_jurnal_h WHERE ref_id = $1 AND jenis_sumber = $2 AND status = 'POSTED' FOR UPDATE`,
            [id, h.jenis]
          );
          for (const jh of jRes.rows) {
            const jid = Number(jh.id);
            const jdRes = await client.query('SELECT * FROM acc_jurnal_d WHERE jurnal_id = $1 ORDER BY no_urut', [jid]);
            const reversedLines = jdRes.rows.map((jd) => ({
              coa_id: Number(jd.coa_id),
              debet: Number(jd.kredit),
              kredit: Number(jd.debet),
              keterangan: `Pembalik ${jh.no_bukti}`,
            }));
            await client.query(`UPDATE acc_jurnal_h SET status = 'BATAL' WHERE id = $1`, [jid]);
            if (reversedLines.length > 0) {
              await postJournalPG(client, {
                tanggal: new Date().toISOString().slice(0, 10),
                jenis_sumber: 'BATAL_OPNAME',
                ref_id: id,
                ref_no_bukti: String(h.no_bukti),
                keterangan: `Jurnal pembalik batal ${h.no_bukti}: ${alasan}`,
                user_id: userId,
                lines: reversedLines,
                prefix: 'JR',
              });
            }
          }
        }

        await client.query(
          `UPDATE trx_opname_h
           SET status = 'BATAL', alasan_batal = $1, batal_by = $2, batal_at = NOW(), updated_at = NOW()
           WHERE id = $3`,
          [alasan, userId, id]
        );
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const h = trx.opnameH.find((x) => x.id === id);
      if (!h) throw new Error('Dokumen stok opname tidak ditemukan.');
      if (h.status === 'BATAL') throw new Error('Dokumen stok opname sudah dibatalkan.');
      assertNotClosedPeriodPreview(store, h.tanggal);

      if (h.status === 'POSTED') {
        const details = trx.opnameD.filter((d) => d.opname_id === id);
        for (const d of details) {
          const sudahDihitung = d.sudah_dihitung !== undefined ? Boolean(d.sudah_dihitung) : d.stok_fisik !== null;
          if (sudahDihitung && d.selisih !== 0) {
            adjustStockPreview(store, {
              tanggal: new Date().toISOString().slice(0, 10),
              barangId: d.barang_id,
              gudangId: h.gudang_id,
              deltaQtyDasar: roundQty(-d.selisih),
              jenisTransaksi: 'BATAL_OPNAME',
              refId: id,
              noBukti: h.no_bukti,
              hppOverride: d.hpp_satuan,
              keterangan: `Batal opname ${h.no_bukti}: ${alasan}`,
              userId,
              enforceStockLimit: false,
            });
          }
        }

        const relatedJurnals = trx.jurnalH.filter(
          (jh) => jh.ref_id === id && jh.jenis_sumber === h.jenis && jh.status === 'POSTED'
        );
        for (const jh of relatedJurnals) {
          const jDetails = trx.jurnalD.filter((jd) => jd.jurnal_id === jh.id);
          const reversedLines = jDetails.map((jd) => ({
            coa_id: jd.coa_id,
            debet: jd.kredit,
            kredit: jd.debet,
            keterangan: `Pembalik ${jh.no_bukti}`,
          }));
          jh.status = 'BATAL';
          if (reversedLines.length > 0) {
            postJournalPreview(store, trx, {
              tanggal: new Date().toISOString().slice(0, 10),
              jenis_sumber: 'BATAL_OPNAME',
              ref_id: id,
              ref_no_bukti: h.no_bukti,
              keterangan: `Jurnal pembalik batal ${h.no_bukti}: ${alasan}`,
              user_id: userId,
              lines: reversedLines,
              prefix: 'JR',
            });
          }
        }
      }

      h.status = 'BATAL';
      h.alasan_batal = alasan;
      h.updated_at = new Date().toISOString();
      saveStoreWithTrx(store);
    }
  );
}

// ============================================================================
// KARTU STOK MUTASI
// ============================================================================

export async function listKartuStok(filter: {
  barangId?: number;
  gudangId?: number;
  limit?: number;
}) {
  const limit = Math.min(Math.max(filter.limit || 120, 10), 500);
  return runTrxDb(
    async (pool) => {
      const res = await pool.query(
        `SELECT k.*, b.kode AS barang_kode, b.nama AS barang_nama, s.kode AS satuan_kode, g.nama AS gudang_nama
         FROM inv_kartu_stok k
         JOIN mst_barang b ON b.id = k.barang_id
         JOIN mst_satuan s ON s.id = b.satuan_dasar_id
         JOIN mst_gudang g ON g.id = k.gudang_id
         WHERE ($1::bigint IS NULL OR k.barang_id = $1)
           AND ($2::bigint IS NULL OR k.gudang_id = $2)
         ORDER BY k.id DESC LIMIT $3`,
        [filter.barangId ?? null, filter.gudangId ?? null, limit]
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        tanggal: formatIsoDate(r.tanggal),
        barang_id: Number(r.barang_id),
        barang_kode: r.barang_kode,
        barang_nama: r.barang_nama,
        satuan_kode: r.satuan_kode,
        gudang_id: Number(r.gudang_id),
        gudang_nama: r.gudang_nama,
        jenis_transaksi: r.jenis_transaksi,
        no_bukti: r.no_bukti,
        qty_masuk: Number(r.qty_masuk),
        qty_keluar: Number(r.qty_keluar),
        saldo_akhir: Number(r.saldo_akhir),
        hpp_satuan: Number(r.hpp_satuan),
        keterangan: r.keterangan || '',
      }));
    },
    () => {
      const { store } = loadStoreWithTrx();
      const m = store.master!;
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));

      return [...m.kartuStok]
        .filter(
          (k) =>
            (!filter.barangId || k.barang_id === filter.barangId) &&
            (!filter.gudangId || k.gudang_id === filter.gudangId)
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map((k) => {
          const brg = brgMap.get(k.barang_id);
          return {
            ...k,
            barang_kode: brg?.kode || '',
            barang_nama: brg?.nama || '',
            satuan_kode: brg ? satMap.get(brg.satuan_dasar_id) || '' : '',
            gudang_nama: gdgMap.get(k.gudang_id) || '',
          };
        });
    }
  );
}

// ============================================================================
// KAS MASUK & KAS KELUAR
// ============================================================================

export async function listKas(): Promise<KasRecord[]> {
  return runTrxDb(
    async (pool) => {
      const res = await pool.query(
        `SELECT k.*, ck.nama AS coa_kas_nama, cl.nama AS coa_lawan_nama
         FROM trx_kas_h k
         JOIN mst_coa ck ON ck.id = k.coa_kas_id
         JOIN mst_coa cl ON cl.id = k.coa_lawan_id
         ORDER BY k.id DESC LIMIT 200`
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        jenis: r.jenis,
        coa_kas_id: Number(r.coa_kas_id),
        coa_kas_nama: r.coa_kas_nama,
        coa_lawan_id: Number(r.coa_lawan_id),
        coa_lawan_nama: r.coa_lawan_nama,
        nominal: Number(r.nominal),
        status: r.status,
        alasan_batal: r.alasan_batal || null,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const coaMap = new Map(store.master!.coa.map((c) => [c.id, c.nama]));
      return [...trx.kasH]
        .sort((a, b) => b.id - a.id)
        .map((k) => ({
          ...k,
          coa_kas_nama: coaMap.get(k.coa_kas_id) || '',
          coa_lawan_nama: coaMap.get(k.coa_lawan_id) || '',
        }));
    }
  );
}

export async function createKas(
  input: {
    tanggal: string;
    jenis: 'MASUK' | 'KELUAR';
    coa_kas_id: number;
    coa_lawan_id: number;
    nominal: number;
    status: 'DRAFT' | 'POSTED';
    keterangan: string;
  },
  userId: number
): Promise<KasRecord> {
  if (input.coa_kas_id === input.coa_lawan_id) {
    throw new Error('Akun Kas/Bank dan Akun Lawan tidak boleh sama.');
  }
  const tanggal = formatIsoDate(input.tanggal);
  const prefix = input.jenis === 'MASUK' ? 'KM' : 'KK';
  const nominal = roundMoney(input.nominal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const noBukti = await nextNoBuktiPG(client, prefix, tanggal);
        const res = await client.query(
          `INSERT INTO trx_kas_h (no_bukti, tanggal, jenis, coa_kas_id, coa_lawan_id, nominal, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [noBukti, tanggal, input.jenis, input.coa_kas_id, input.coa_lawan_id, nominal, input.status, input.keterangan, userId]
        );
        const kasId = Number(res.rows[0].id);

        if (input.status === 'POSTED') {
          const lines =
            input.jenis === 'MASUK'
              ? [
                  { coa_id: input.coa_kas_id, debet: nominal, kredit: 0 },
                  { coa_id: input.coa_lawan_id, debet: 0, kredit: nominal },
                ]
              : [
                  { coa_id: input.coa_lawan_id, debet: nominal, kredit: 0 },
                  { coa_id: input.coa_kas_id, debet: 0, kredit: nominal },
                ];
          await postJournalPG(client, {
            tanggal,
            jenis_sumber: input.jenis === 'MASUK' ? 'KAS_MASUK' : 'KAS_KELUAR',
            ref_id: kasId,
            ref_no_bukti: noBukti,
            keterangan: input.keterangan || `Kas ${input.jenis} ${noBukti}`,
            user_id: userId,
            lines,
          });
        }
        return kasId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      assertNotClosedPeriodPreview(store, tanggal);
      const noBukti = nextNoBuktiPreview(trx, prefix, tanggal);
      const kasId = nextId(trx.kasH);
      trx.kasH.push({
        id: kasId,
        no_bukti: noBukti,
        tanggal,
        jenis: input.jenis,
        coa_kas_id: input.coa_kas_id,
        coa_lawan_id: input.coa_lawan_id,
        nominal,
        status: input.status,
        alasan_batal: null,
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });
      if (input.status === 'POSTED') {
        const lines =
          input.jenis === 'MASUK'
            ? [
                { coa_id: input.coa_kas_id, debet: nominal, kredit: 0 },
                { coa_id: input.coa_lawan_id, debet: 0, kredit: nominal },
              ]
            : [
                { coa_id: input.coa_lawan_id, debet: nominal, kredit: 0 },
                { coa_id: input.coa_kas_id, debet: 0, kredit: nominal },
              ];
        postJournalPreview(store, trx, {
          tanggal,
          jenis_sumber: input.jenis === 'MASUK' ? 'KAS_MASUK' : 'KAS_KELUAR',
          ref_id: kasId,
          ref_no_bukti: noBukti,
          keterangan: input.keterangan || `Kas ${input.jenis} ${noBukti}`,
          user_id: userId,
          lines,
        });
      }
      saveStoreWithTrx(store);
      return kasId;
    }
  );

  const list = await listKas();
  return list.find((x) => x.id === createdId)!;
}

export async function cancelKas(id: number, alasan: string, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const res = await client.query('SELECT * FROM trx_kas_h WHERE id = $1 FOR UPDATE', [id]);
        if ((res.rowCount ?? 0) === 0) throw new Error('Transaksi kas tidak ditemukan.');
        const k = res.rows[0];
        if (k.status === 'BATAL') throw new Error('Transaksi kas sudah dibatalkan.');
        await assertNotClosedPeriodPG(client, formatIsoDate(k.tanggal));

        if (k.status === 'POSTED') {
          const nominal = Number(k.nominal);
          const lines =
            k.jenis === 'MASUK'
              ? [
                  { coa_id: Number(k.coa_lawan_id), debet: nominal, kredit: 0 },
                  { coa_id: Number(k.coa_kas_id), debet: 0, kredit: nominal },
                ]
              : [
                  { coa_id: Number(k.coa_kas_id), debet: nominal, kredit: 0 },
                  { coa_id: Number(k.coa_lawan_id), debet: 0, kredit: nominal },
                ];
          await postJournalPG(client, {
            tanggal: new Date().toISOString().slice(0, 10),
            jenis_sumber: 'BATAL_KAS',
            ref_id: id,
            ref_no_bukti: k.no_bukti,
            keterangan: `Jurnal pembalik batal ${k.no_bukti}: ${alasan}`,
            user_id: userId,
            lines,
            prefix: 'JR',
          });
        }
        await client.query(
          `UPDATE trx_kas_h SET status='BATAL', alasan_batal=$1, batal_by=$2, batal_at=NOW() WHERE id=$3`,
          [alasan, userId, id]
        );
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const k = trx.kasH.find((x) => x.id === id);
      if (!k) throw new Error('Transaksi kas tidak ditemukan.');
      if (k.status === 'BATAL') throw new Error('Transaksi kas sudah dibatalkan.');
      assertNotClosedPeriodPreview(store, k.tanggal);

      if (k.status === 'POSTED') {
        const lines =
          k.jenis === 'MASUK'
            ? [
                { coa_id: k.coa_lawan_id, debet: k.nominal, kredit: 0 },
                { coa_id: k.coa_kas_id, debet: 0, kredit: k.nominal },
              ]
            : [
                { coa_id: k.coa_kas_id, debet: k.nominal, kredit: 0 },
                { coa_id: k.coa_lawan_id, debet: 0, kredit: k.nominal },
              ];
        postJournalPreview(store, trx, {
          tanggal: new Date().toISOString().slice(0, 10),
          jenis_sumber: 'BATAL_KAS',
          ref_id: id,
          ref_no_bukti: k.no_bukti,
          keterangan: `Jurnal pembalik batal ${k.no_bukti}: ${alasan}`,
          user_id: userId,
          lines,
          prefix: 'JR',
        });
      }
      k.status = 'BATAL';
      k.alasan_batal = alasan;
      saveStoreWithTrx(store);
    }
  );
}

// ============================================================================
// JURNAL UMUM & JURNAL PEMBALIK
// ============================================================================

export async function listJurnal(): Promise<JurnalRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query('SELECT * FROM acc_jurnal_h ORDER BY id DESC LIMIT 200'),
        pool.query(
          `SELECT d.*, c.kode AS coa_kode, c.nama AS coa_nama
           FROM acc_jurnal_d d
           JOIN mst_coa c ON c.id = d.coa_id
           ORDER BY d.jurnal_id, d.no_urut`
        ),
      ]);
      const dMap = new Map<number, JurnalDetailRecord[]>();
      for (const r of dRes.rows) {
        const jid = Number(r.jurnal_id);
        const arr = dMap.get(jid) || [];
        arr.push({
          id: Number(r.id),
          jurnal_id: jid,
          no_urut: Number(r.no_urut),
          coa_id: Number(r.coa_id),
          coa_kode: r.coa_kode,
          coa_nama: r.coa_nama,
          debet: Number(r.debet),
          kredit: Number(r.kredit),
          keterangan: r.keterangan || '',
        });
        dMap.set(jid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        jenis_sumber: r.jenis_sumber,
        ref_id: r.ref_id ? Number(r.ref_id) : null,
        ref_no_bukti: r.ref_no_bukti || null,
        keterangan: r.keterangan || '',
        total_debet: Number(r.total_debet),
        total_kredit: Number(r.total_kredit),
        status: r.status,
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        details: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const coaMap = new Map(store.master!.coa.map((c) => [c.id, c]));
      return [...trx.jurnalH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          details: trx.jurnalD
            .filter((d) => d.jurnal_id === h.id)
            .sort((a, b) => a.no_urut - b.no_urut)
            .map((d) => ({
              ...d,
              coa_kode: coaMap.get(d.coa_id)?.kode,
              coa_nama: coaMap.get(d.coa_id)?.nama,
            })),
        }));
    }
  );
}

export async function createJurnalUmum(
  input: {
    tanggal: string;
    keterangan: string;
    lines: Array<{ coa_id: number; debet: number; kredit: number; keterangan: string }>;
  },
  userId: number
): Promise<JurnalRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const jid = await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'UMUM',
          ref_id: null,
          ref_no_bukti: null,
          keterangan: input.keterangan,
          user_id: userId,
          lines: input.lines,
        });
        if (!jid) throw new Error('Baris jurnal tidak boleh kosong.');
        return jid;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      assertNotClosedPeriodPreview(store, tanggal);
      const jid = postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'UMUM',
        ref_id: null,
        ref_no_bukti: null,
        keterangan: input.keterangan,
        user_id: userId,
        lines: input.lines,
      });
      if (!jid) throw new Error('Baris jurnal tidak boleh kosong.');
      saveStoreWithTrx(store);
      return jid;
    }
  );

  const list = await listJurnal();
  return list.find((x) => x.id === createdId)!;
}

export async function reverseJurnal(id: number, alasan: string, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM acc_jurnal_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Jurnal tidak ditemukan.');
        const h = hRes.rows[0];
        if (h.status === 'BATAL') throw new Error('Jurnal sudah dibalik/dibatalkan.');
        await assertNotClosedPeriodPG(client, formatIsoDate(h.tanggal));

        const dRes = await client.query('SELECT * FROM acc_jurnal_d WHERE jurnal_id = $1 ORDER BY no_urut', [id]);
        const reversedLines = dRes.rows.map((d) => ({
          coa_id: Number(d.coa_id),
          debet: Number(d.kredit),
          kredit: Number(d.debet),
          keterangan: `Pembalik ${h.no_bukti}`,
        }));

        await client.query(`UPDATE acc_jurnal_h SET status = 'BATAL' WHERE id = $1`, [id]);
        await postJournalPG(client, {
          tanggal: new Date().toISOString().slice(0, 10),
          jenis_sumber: 'PEMBALIK',
          ref_id: id,
          ref_no_bukti: h.no_bukti,
          keterangan: `Jurnal pembalik ${h.no_bukti}: ${alasan}`,
          user_id: userId,
          lines: reversedLines,
          prefix: 'JR',
        });
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const h = trx.jurnalH.find((x) => x.id === id);
      if (!h) throw new Error('Jurnal tidak ditemukan.');
      if (h.status === 'BATAL') throw new Error('Jurnal sudah dibalik/dibatalkan.');
      assertNotClosedPeriodPreview(store, h.tanggal);

      const details = trx.jurnalD.filter((d) => d.jurnal_id === id);
      const reversedLines = details.map((d) => ({
        coa_id: d.coa_id,
        debet: d.kredit,
        kredit: d.debet,
        keterangan: `Pembalik ${h.no_bukti}`,
      }));
      h.status = 'BATAL';
      postJournalPreview(store, trx, {
        tanggal: new Date().toISOString().slice(0, 10),
        jenis_sumber: 'PEMBALIK',
        ref_id: id,
        ref_no_bukti: h.no_bukti,
        keterangan: `Jurnal pembalik ${h.no_bukti}: ${alasan}`,
        user_id: userId,
        lines: reversedLines,
        prefix: 'JR',
      });
      saveStoreWithTrx(store);
    }
  );
}

// ============================================================================
// TUTUP BUKU PERIODE & BUKA ULANG PERIODE
// ============================================================================

export async function getTutupBukuStatus(): Promise<{
  tgl_tutup_buku_terakhir: string | null;
  history: TutupBukuRecord[];
}> {
  return runTrxDb(
    async (pool) => {
      const [sRes, hRes] = await Promise.all([
        pool.query('SELECT tgl_tutup_buku_terakhir FROM sys_pengaturan WHERE id = 1'),
        pool.query('SELECT * FROM acc_tutup_buku ORDER BY id DESC LIMIT 50'),
      ]);
      const last = sRes.rows[0]?.tgl_tutup_buku_terakhir;
      return {
        tgl_tutup_buku_terakhir: last ? formatIsoDate(last) : null,
        history: hRes.rows.map((r) => ({
          id: Number(r.id),
          periode_sampai: formatIsoDate(r.periode_sampai),
          status: r.status,
          catatan: r.catatan || '',
          user_id: r.user_id ? Number(r.user_id) : null,
          dibuka_ulang_by: r.dibuka_ulang_by ? Number(r.dibuka_ulang_by) : null,
          dibuka_ulang_at: r.dibuka_ulang_at ? new Date(r.dibuka_ulang_at).toISOString() : null,
          created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        })),
      };
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      return {
        tgl_tutup_buku_terakhir: store.pengaturan.tgl_tutup_buku_terakhir || null,
        history: [...trx.tutupBuku].sort((a, b) => b.id - a.id),
      };
    }
  );
}

export async function tutupBukuPeriode(
  periodeSampai: string,
  catatan: string,
  userId: number
): Promise<{ tgl_tutup_buku_terakhir: string }> {
  const sampai = formatIsoDate(periodeSampai);

  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const sRes = await client.query('SELECT tgl_tutup_buku_terakhir FROM sys_pengaturan WHERE id = 1 FOR UPDATE');
        const prev = sRes.rows[0]?.tgl_tutup_buku_terakhir
          ? formatIsoDate(sRes.rows[0].tgl_tutup_buku_terakhir)
          : null;
        if (prev && sampai <= prev) {
          throw new Error(`Tanggal tutup buku baru harus lebih besar dari ${prev}.`);
        }

        await client.query(
          `INSERT INTO acc_tutup_buku (periode_sampai, status, catatan, user_id) VALUES ($1, 'TERTUTUP', $2, $3)`,
          [sampai, catatan, userId]
        );
        await client.query('UPDATE sys_pengaturan SET tgl_tutup_buku_terakhir = $1, updated_at = NOW() WHERE id = 1', [
          sampai,
        ]);
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const prev = store.pengaturan.tgl_tutup_buku_terakhir;
      if (prev && sampai <= prev) {
        throw new Error(`Tanggal tutup buku baru harus lebih besar dari ${prev}.`);
      }
      trx.tutupBuku.push({
        id: nextId(trx.tutupBuku),
        periode_sampai: sampai,
        status: 'TERTUTUP',
        catatan,
        user_id: userId,
        dibuka_ulang_by: null,
        dibuka_ulang_at: null,
        created_at: new Date().toISOString(),
      });
      store.pengaturan.tgl_tutup_buku_terakhir = sampai;
      saveStoreWithTrx(store);
    }
  );

  return { tgl_tutup_buku_terakhir: sampai };
}

export async function bukaUlangPeriode(alasan: string, userId: number): Promise<{ tgl_tutup_buku_terakhir: string | null }> {
  return runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const curRes = await client.query(
          `SELECT * FROM acc_tutup_buku WHERE status = 'TERTUTUP' ORDER BY id DESC LIMIT 1 FOR UPDATE`
        );
        if ((curRes.rowCount ?? 0) === 0) {
          throw new Error('Tidak ada periode tutup buku yang aktif.');
        }
        const cur = curRes.rows[0];
        await client.query(
          `UPDATE acc_tutup_buku SET status = 'DIBUKA_ULANG', catatan = $1, dibuka_ulang_by = $2, dibuka_ulang_at = NOW() WHERE id = $3`,
          [`${cur.catatan || ''} | Dibuka ulang: ${alasan}`.trim(), userId, Number(cur.id)]
        );
        const prevRes = await client.query(
          `SELECT periode_sampai FROM acc_tutup_buku WHERE status = 'TERTUTUP' ORDER BY periode_sampai DESC LIMIT 1`
        );
        const prevDate = prevRes.rowCount ? formatIsoDate(prevRes.rows[0].periode_sampai) : null;
        await client.query('UPDATE sys_pengaturan SET tgl_tutup_buku_terakhir = $1, updated_at = NOW() WHERE id = 1', [
          prevDate,
        ]);
        return { tgl_tutup_buku_terakhir: prevDate };
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const openTargets = trx.tutupBuku
        .filter((t) => t.status === 'TERTUTUP')
        .sort((a, b) => b.id - a.id);
      if (openTargets.length === 0) {
        throw new Error('Tidak ada periode tutup buku yang aktif.');
      }
      const cur = openTargets[0];
      cur.status = 'DIBUKA_ULANG';
      cur.catatan = `${cur.catatan || ''} | Dibuka ulang: ${alasan}`.trim();
      cur.dibuka_ulang_by = userId;
      cur.dibuka_ulang_at = new Date().toISOString();

      const remaining = trx.tutupBuku
        .filter((t) => t.status === 'TERTUTUP')
        .sort((a, b) => b.periode_sampai.localeCompare(a.periode_sampai));
      const prevDate = remaining[0]?.periode_sampai || null;
      store.pengaturan.tgl_tutup_buku_terakhir = prevDate;
      saveStoreWithTrx(store);
      return { tgl_tutup_buku_terakhir: prevDate };
    }
  );
}
