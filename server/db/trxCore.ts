import type { Pool, PoolClient } from 'pg';
import { runPgWithAutoMigrate } from './pgRunner.ts';
import {
  loadStoreWithMaster,
  nextId,
  saveStoreWithMaster,
  type PreviewStoreFile,
} from './masterRepo.ts';
import type { JurnalDetailRecord, PreviewTrxData } from './trxTypes.ts';

export function roundMoney(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function roundQty(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;
}

export function formatIsoDate(input: string | Date): string {
  if (typeof input === 'string') {
    return input.slice(0, 10);
  }
  return input.toISOString().slice(0, 10);
}

export function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(`${dateIso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(0, days));
  return d.toISOString().slice(0, 10);
}

export function formatDdMmYyyy(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export async function runTrxDb<T>(
  pgTask: (pool: Pool) => Promise<T>,
  previewTask: () => T | Promise<T>
): Promise<T> {
  return runPgWithAutoMigrate(pgTask, previewTask);
}

export async function withPgTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface PreviewStoreWithTrx extends PreviewStoreFile {
  trx?: PreviewTrxData;
}

export function emptyPreviewTrx(): PreviewTrxData {
  return {
    sequences: {},
    jualH: [],
    jualD: [],
    returJualH: [],
    returJualD: [],
    terimaPiutangH: [],
    terimaPiutangD: [],
    beliH: [],
    beliD: [],
    returBeliH: [],
    returBeliD: [],
    bayarHutangH: [],
    bayarHutangD: [],
    mutasiH: [],
    mutasiD: [],
    opnameH: [],
    opnameD: [],
    kasH: [],
    jurnalH: [],
    jurnalD: [],
    tutupBuku: [],
  };
}

export function loadStoreWithTrx(): { store: PreviewStoreWithTrx; trx: PreviewTrxData } {
  const store = loadStoreWithMaster() as PreviewStoreWithTrx;
  if (!store.trx) {
    store.trx = emptyPreviewTrx();
    saveStoreWithMaster(store);
  }
  return { store, trx: store.trx };
}

export function saveStoreWithTrx(store: PreviewStoreWithTrx): void {
  saveStoreWithMaster(store);
}

// ============================================================================
// CLOSED PERIOD VALIDATION
// ============================================================================

export async function assertNotClosedPeriodPG(client: PoolClient, tanggal: string): Promise<void> {
  const res = await client.query('SELECT tgl_tutup_buku_terakhir FROM sys_pengaturan WHERE id = 1');
  const closed = res.rows[0]?.tgl_tutup_buku_terakhir;
  if (closed) {
    const closedIso = formatIsoDate(closed);
    if (tanggal.slice(0, 10) <= closedIso) {
      throw new Error(
        `Periode s.d. ${formatDdMmYyyy(closedIso)} sudah ditutup buku. Buka ulang periode terlebih dahulu jika perlu koreksi.`
      );
    }
  }
}

export function assertNotClosedPeriodPreview(store: PreviewStoreWithTrx, tanggal: string): void {
  const closed = store.pengaturan.tgl_tutup_buku_terakhir;
  if (closed) {
    const closedIso = formatIsoDate(closed);
    if (tanggal.slice(0, 10) <= closedIso) {
      throw new Error(
        `Periode s.d. ${formatDdMmYyyy(closedIso)} sudah ditutup buku. Buka ulang periode terlebih dahulu jika perlu koreksi.`
      );
    }
  }
}

// ============================================================================
// ATOMIC DOCUMENT NUMBERING (PREFIX-YYYYMM-00001)
// ============================================================================

export async function nextNoBuktiPG(
  client: PoolClient,
  jenis: string,
  tanggalIso: string
): Promise<string> {
  const periode = tanggalIso.slice(0, 7).replace('-', '');
  const res = await client.query(
    `INSERT INTO sys_sequence (jenis, periode, last_number)
     VALUES ($1, $2, 1)
     ON CONFLICT (jenis, periode)
     DO UPDATE SET last_number = sys_sequence.last_number + 1
     RETURNING last_number`,
    [jenis, periode]
  );
  const seq = Number(res.rows[0].last_number);
  return `${jenis}-${periode}-${String(seq).padStart(5, '0')}`;
}

export function nextNoBuktiPreview(
  trx: PreviewTrxData,
  jenis: string,
  tanggalIso: string
): string {
  const periode = tanggalIso.slice(0, 7).replace('-', '');
  const key = `${jenis}:${periode}`;
  const next = (trx.sequences[key] ?? 0) + 1;
  trx.sequences[key] = next;
  return `${jenis}-${periode}-${String(next).padStart(5, '0')}`;
}

// ============================================================================
// COA MAPPING RESOLUTION
// ============================================================================

export interface CoaMapping {
  kasId: number;
  bankId: number;
  piutangId: number;
  hutangId: number;
  persediaanId: number;
  penjualanId: number;
  returJualId: number;
  hppId: number;
  penyesuaianStokId: number;
  modalSaldoAwalId: number;
  ppnMasukanId: number;
  ppnKeluaranId: number;
}

export async function resolveCoaMappingPG(client: PoolClient): Promise<CoaMapping> {
  const [setRes, coaRes] = await Promise.all([
    client.query('SELECT * FROM sys_pengaturan WHERE id = 1'),
    client.query('SELECT id, kode FROM mst_coa ORDER BY id'),
  ]);
  const s = setRes.rows[0] || {};
  const byKode = new Map<string, number>();
  for (const r of coaRes.rows) {
    byKode.set(String(r.kode), Number(r.id));
  }
  const fallbackFirst = Number(coaRes.rows[0]?.id || 1);
  const pick = (explicit: unknown, kode: string) =>
    explicit ? Number(explicit) : (byKode.get(kode) ?? fallbackFirst);

  return {
    kasId: pick(s.coa_kas_id, '1-1001'),
    bankId: pick(s.coa_bank_id, '1-1002'),
    piutangId: pick(s.coa_piutang_id, '1-1201'),
    hutangId: pick(s.coa_hutang_id, '2-1001'),
    persediaanId: pick(s.coa_persediaan_id, '1-1301'),
    penjualanId: pick(s.coa_penjualan_id, '4-1001'),
    returJualId: pick(s.coa_retur_jual_id, '4-1002'),
    hppId: pick(s.coa_hpp_id, '5-1001'),
    penyesuaianStokId: pick(s.coa_penyesuaian_stok_id, '6-1001'),
    modalSaldoAwalId: pick(s.coa_modal_saldo_awal_id, '3-1002'),
    ppnMasukanId: pick(s.coa_ppn_masukan_id, '1-1401'),
    ppnKeluaranId: pick(s.coa_ppn_keluaran_id, '2-1101'),
  };
}

export function resolveCoaMappingPreview(store: PreviewStoreWithTrx): CoaMapping {
  const coa = store.master!.coa;
  const byKode = new Map<string, number>();
  for (const c of coa) {
    byKode.set(c.kode, c.id);
  }
  const fallbackFirst = coa[0]?.id ?? 1;
  const pick = (kode: string) => byKode.get(kode) ?? fallbackFirst;
  return {
    kasId: pick('1-1001'),
    bankId: pick('1-1002'),
    piutangId: pick('1-1201'),
    hutangId: pick('2-1001'),
    persediaanId: pick('1-1301'),
    penjualanId: pick('4-1001'),
    returJualId: pick('4-1002'),
    hppId: pick('5-1001'),
    penyesuaianStokId: pick('6-1001'),
    modalSaldoAwalId: pick('3-1002'),
    ppnMasukanId: pick('1-1401'),
    ppnKeluaranId: pick('2-1101'),
  };
}

// ============================================================================
// DOUBLE-ENTRY JOURNAL POSTING
// ============================================================================

export interface JournalLineInput {
  coa_id: number;
  debet: number;
  kredit: number;
  keterangan?: string;
}

function normalizeBalancedLines(rawLines: JournalLineInput[]): JournalLineInput[] {
  const lines = rawLines
    .map((l) => ({
      coa_id: l.coa_id,
      debet: roundMoney(l.debet),
      kredit: roundMoney(l.kredit),
      keterangan: l.keterangan || '',
    }))
    .filter((l) => l.debet > 0 || l.kredit > 0);

  if (lines.length === 0) return [];
  const totalDebet = roundMoney(lines.reduce((s, l) => s + l.debet, 0));
  const totalKredit = roundMoney(lines.reduce((s, l) => s + l.kredit, 0));
  const diff = roundMoney(totalDebet - totalKredit);
  if (Math.abs(diff) > 1) {
    throw new Error(`Jurnal tidak seimbang: Debet ${totalDebet} != Kredit ${totalKredit}`);
  }
  if (diff !== 0) {
    const creditTarget = lines.find((l) => l.kredit > 0);
    if (creditTarget) {
      creditTarget.kredit = roundMoney(creditTarget.kredit + diff);
    }
  }
  return lines;
}

export async function postJournalPG(
  client: PoolClient,
  params: {
    tanggal: string;
    jenis_sumber: string;
    ref_id: number | null;
    ref_no_bukti: string | null;
    keterangan: string;
    user_id: number;
    lines: JournalLineInput[];
    prefix?: string;
  }
): Promise<number | null> {
  const lines = normalizeBalancedLines(params.lines);
  if (lines.length === 0) return null;

  const totalDebet = roundMoney(lines.reduce((s, l) => s + l.debet, 0));
  const totalKredit = roundMoney(lines.reduce((s, l) => s + l.kredit, 0));
  const noBukti = await nextNoBuktiPG(client, params.prefix || 'JU', params.tanggal);

  const headRes = await client.query(
    `INSERT INTO acc_jurnal_h
      (no_bukti, tanggal, jenis_sumber, ref_id, ref_no_bukti, keterangan, total_debet, total_kredit, status, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'POSTED',$9)
     RETURNING id`,
    [
      noBukti,
      params.tanggal,
      params.jenis_sumber,
      params.ref_id,
      params.ref_no_bukti,
      params.keterangan,
      totalDebet,
      totalKredit,
      params.user_id,
    ]
  );
  const jurnalId = Number(headRes.rows[0].id);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    await client.query(
      `INSERT INTO acc_jurnal_d (jurnal_id, no_urut, coa_id, debet, kredit, keterangan)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [jurnalId, i + 1, line.coa_id, line.debet, line.kredit, line.keterangan || params.keterangan]
    );
  }
  return jurnalId;
}

export function postJournalPreview(
  store: PreviewStoreWithTrx,
  trx: PreviewTrxData,
  params: {
    tanggal: string;
    jenis_sumber: string;
    ref_id: number | null;
    ref_no_bukti: string | null;
    keterangan: string;
    user_id: number;
    lines: JournalLineInput[];
    prefix?: string;
  }
): number | null {
  const lines = normalizeBalancedLines(params.lines);
  if (lines.length === 0) return null;

  const totalDebet = roundMoney(lines.reduce((s, l) => s + l.debet, 0));
  const totalKredit = roundMoney(lines.reduce((s, l) => s + l.kredit, 0));
  const noBukti = nextNoBuktiPreview(trx, params.prefix || 'JU', params.tanggal);
  const jurnalId = nextId(trx.jurnalH);

  trx.jurnalH.push({
    id: jurnalId,
    no_bukti: noBukti,
    tanggal: params.tanggal,
    jenis_sumber: params.jenis_sumber,
    ref_id: params.ref_id,
    ref_no_bukti: params.ref_no_bukti,
    keterangan: params.keterangan,
    total_debet: totalDebet,
    total_kredit: totalKredit,
    status: 'POSTED',
    created_at: new Date().toISOString(),
  });

  const coaMap = new Map(store.master!.coa.map((c) => [c.id, c]));
  lines.forEach((line, idx) => {
    const coa = coaMap.get(line.coa_id);
    const detail: JurnalDetailRecord = {
      id: nextId(trx.jurnalD),
      jurnal_id: jurnalId,
      no_urut: idx + 1,
      coa_id: line.coa_id,
      coa_kode: coa?.kode,
      coa_nama: coa?.nama,
      debet: line.debet,
      kredit: line.kredit,
      keterangan: line.keterangan || params.keterangan,
    };
    trx.jurnalD.push(detail);
  });

  return jurnalId;
}

// ============================================================================
// CONCURRENCY-SAFE STOCK & MOVING AVERAGE HPP ENGINE
// ============================================================================

export async function adjustStockPG(
  client: PoolClient,
  params: {
    tanggal: string;
    barangId: number;
    gudangId: number;
    deltaQtyDasar: number; // +inbound, -outbound
    jenisTransaksi: string;
    refId: number | null;
    noBukti: string;
    hppOverride?: number;
    keterangan: string;
    userId: number;
    enforceStockLimit?: boolean; // default true for outbound
  }
): Promise<{ hppSatuan: number; saldoAkhir: number; namaBarang: string }> {
  // Lock barang row first
  const brgRes = await client.query(
    'SELECT id, nama, hpp_terakhir, harga_beli, boleh_minus FROM mst_barang WHERE id = $1 FOR UPDATE',
    [params.barangId]
  );
  if ((brgRes.rowCount ?? 0) === 0) {
    throw new Error(`Barang ID ${params.barangId} tidak ditemukan.`);
  }
  const brg = brgRes.rows[0];
  const currentHpp = Number(brg.hpp_terakhir || brg.harga_beli || 0);
  const bolehMinus = Boolean(brg.boleh_minus);

  // Ensure inv_stok_gudang row exists then lock it
  await client.query(
    `INSERT INTO inv_stok_gudang (barang_id, gudang_id, qty)
     VALUES ($1, $2, 0)
     ON CONFLICT (barang_id, gudang_id) DO NOTHING`,
    [params.barangId, params.gudangId]
  );
  const stokRes = await client.query(
    'SELECT id, qty FROM inv_stok_gudang WHERE barang_id = $1 AND gudang_id = $2 FOR UPDATE',
    [params.barangId, params.gudangId]
  );
  const currentQty = Number(stokRes.rows[0].qty);
  const nextQty = roundQty(currentQty + params.deltaQtyDasar);

  const shouldCheckLimit = params.enforceStockLimit !== false;
  if (params.deltaQtyDasar < 0 && shouldCheckLimit && !bolehMinus && nextQty < 0) {
    throw new Error(
      `Stok "${brg.nama}" tidak mencukupi (tersedia ${currentQty}, dibutuhkan ${Math.abs(params.deltaQtyDasar)}).`
    );
  }

  await client.query(
    'UPDATE inv_stok_gudang SET qty = $1, updated_at = NOW() WHERE id = $2',
    [nextQty, Number(stokRes.rows[0].id)]
  );

  const qtyMasuk = params.deltaQtyDasar > 0 ? roundQty(params.deltaQtyDasar) : 0;
  const qtyKeluar = params.deltaQtyDasar < 0 ? roundQty(Math.abs(params.deltaQtyDasar)) : 0;
  const hppSatuan = roundMoney(params.hppOverride !== undefined ? params.hppOverride : currentHpp);

  await client.query(
    `INSERT INTO inv_kartu_stok
      (tanggal, barang_id, gudang_id, jenis_transaksi, ref_id, no_bukti, qty_masuk, qty_keluar, saldo_akhir, hpp_satuan, keterangan, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      params.tanggal,
      params.barangId,
      params.gudangId,
      params.jenisTransaksi,
      params.refId,
      params.noBukti,
      qtyMasuk,
      qtyKeluar,
      nextQty,
      hppSatuan,
      params.keterangan,
      params.userId,
    ]
  );

  return { hppSatuan, saldoAkhir: nextQty, namaBarang: String(brg.nama) };
}

export function adjustStockPreview(
  store: PreviewStoreWithTrx,
  params: {
    tanggal: string;
    barangId: number;
    gudangId: number;
    deltaQtyDasar: number;
    jenisTransaksi: string;
    refId: number | null;
    noBukti: string;
    hppOverride?: number;
    keterangan: string;
    userId: number;
    enforceStockLimit?: boolean;
  }
): { hppSatuan: number; saldoAkhir: number; namaBarang: string } {
  const m = store.master!;
  const brg = m.barang.find((b) => b.id === params.barangId);
  if (!brg) throw new Error(`Barang ID ${params.barangId} tidak ditemukan.`);

  const currentHpp = Number(brg.hpp_terakhir || brg.harga_beli || 0);
  let sg = m.stokGudang.find(
    (s) => s.barang_id === params.barangId && s.gudang_id === params.gudangId
  );
  if (!sg) {
    sg = { id: nextId(m.stokGudang), barang_id: params.barangId, gudang_id: params.gudangId, qty: 0 };
    m.stokGudang.push(sg);
  }

  const currentQty = Number(sg.qty);
  const nextQty = roundQty(currentQty + params.deltaQtyDasar);
  const shouldCheckLimit = params.enforceStockLimit !== false;
  if (params.deltaQtyDasar < 0 && shouldCheckLimit && !brg.boleh_minus && nextQty < 0) {
    throw new Error(
      `Stok "${brg.nama}" tidak mencukupi (tersedia ${currentQty}, dibutuhkan ${Math.abs(params.deltaQtyDasar)}).`
    );
  }

  sg.qty = nextQty;
  const qtyMasuk = params.deltaQtyDasar > 0 ? roundQty(params.deltaQtyDasar) : 0;
  const qtyKeluar = params.deltaQtyDasar < 0 ? roundQty(Math.abs(params.deltaQtyDasar)) : 0;
  const hppSatuan = roundMoney(params.hppOverride !== undefined ? params.hppOverride : currentHpp);

  m.kartuStok.push({
    id: nextId(m.kartuStok),
    tanggal: params.tanggal,
    barang_id: params.barangId,
    gudang_id: params.gudangId,
    jenis_transaksi: params.jenisTransaksi,
    ref_id: params.refId,
    no_bukti: params.noBukti,
    qty_masuk: qtyMasuk,
    qty_keluar: qtyKeluar,
    saldo_akhir: nextQty,
    hpp_satuan: hppSatuan,
    keterangan: params.keterangan,
    user_id: params.userId,
  });

  return { hppSatuan, saldoAkhir: nextQty, namaBarang: brg.nama };
}

export async function updateMovingAvgHppPG(
  client: PoolClient,
  barangId: number,
  addedQtyDasar: number,
  unitCostDasar: number
): Promise<number> {
  const [brgRes, stokRes] = await Promise.all([
    client.query('SELECT hpp_terakhir, harga_beli FROM mst_barang WHERE id = $1 FOR UPDATE', [barangId]),
    client.query('SELECT COALESCE(SUM(qty), 0) AS total FROM inv_stok_gudang WHERE barang_id = $1', [barangId]),
  ]);
  const oldHpp = Number(brgRes.rows[0]?.hpp_terakhir || brgRes.rows[0]?.harga_beli || 0);
  const currentTotalStok = Math.max(0, Number(stokRes.rows[0]?.total || 0));
  const denom = currentTotalStok + addedQtyDasar;
  const newHpp =
    denom > 0
      ? roundMoney((currentTotalStok * oldHpp + addedQtyDasar * unitCostDasar) / denom)
      : roundMoney(unitCostDasar);

  await client.query(
    'UPDATE mst_barang SET hpp_terakhir = $1, harga_beli = $2, updated_at = NOW() WHERE id = $3',
    [newHpp, roundMoney(unitCostDasar), barangId]
  );
  return newHpp;
}

export function updateMovingAvgHppPreview(
  store: PreviewStoreWithTrx,
  barangId: number,
  addedQtyDasar: number,
  unitCostDasar: number
): number {
  const m = store.master!;
  const brg = m.barang.find((b) => b.id === barangId);
  if (!brg) return roundMoney(unitCostDasar);

  const oldHpp = Number(brg.hpp_terakhir || brg.harga_beli || 0);
  const currentTotalStok = Math.max(
    0,
    m.stokGudang.filter((s) => s.barang_id === barangId).reduce((acc, s) => acc + Number(s.qty), 0)
  );
  const denom = currentTotalStok + addedQtyDasar;
  const newHpp =
    denom > 0
      ? roundMoney((currentTotalStok * oldHpp + addedQtyDasar * unitCostDasar) / denom)
      : roundMoney(unitCostDasar);

  brg.hpp_terakhir = newHpp;
  brg.harga_beli = roundMoney(unitCostDasar);
  return newHpp;
}

export async function getNetJournalLinesBySourcePG(
  client: PoolClient,
  refId: number,
  jenisSumberList: string[]
): Promise<JournalLineInput[]> {
  if (jenisSumberList.length === 0) return [];
  const res = await client.query(
    `SELECT jd.coa_id, SUM(jd.debet) AS sum_debet, SUM(jd.kredit) AS sum_kredit
     FROM acc_jurnal_h jh
     JOIN acc_jurnal_d jd ON jd.jurnal_id = jh.id
     WHERE jh.ref_id = $1
       AND jh.jenis_sumber = ANY($2::text[])
       AND jh.status = 'POSTED'
     GROUP BY jd.coa_id
     ORDER BY MIN(jd.no_urut), jd.coa_id`,
    [refId, jenisSumberList]
  );

  const lines: JournalLineInput[] = [];
  for (const r of res.rows) {
    const net = roundMoney(Number(r.sum_debet || 0) - Number(r.sum_kredit || 0));
    if (net > 0) {
      lines.push({ coa_id: Number(r.coa_id), debet: 0, kredit: net });
    } else if (net < 0) {
      lines.push({ coa_id: Number(r.coa_id), debet: Math.abs(net), kredit: 0 });
    }
  }
  return lines;
}

export function getNetJournalLinesBySourcePreview(
  trx: PreviewTrxData,
  refId: number,
  jenisSumberList: string[]
): JournalLineInput[] {
  const allowed = new Set(jenisSumberList);
  const matchingIds = new Set(
    trx.jurnalH
      .filter((jh) => jh.ref_id === refId && allowed.has(jh.jenis_sumber) && jh.status === 'POSTED')
      .map((jh) => jh.id)
  );
  if (matchingIds.size === 0) return [];

  const byCoa = new Map<number, number>();
  for (const jd of trx.jurnalD) {
    if (!matchingIds.has(jd.jurnal_id)) continue;
    const prev = byCoa.get(jd.coa_id) ?? 0;
    byCoa.set(jd.coa_id, roundMoney(prev + Number(jd.debet || 0) - Number(jd.kredit || 0)));
  }

  const lines: JournalLineInput[] = [];
  for (const [coa_id, net] of byCoa.entries()) {
    if (net > 0) {
      lines.push({ coa_id, debet: 0, kredit: roundMoney(net) });
    } else if (net < 0) {
      lines.push({ coa_id, debet: roundMoney(Math.abs(net)), kredit: 0 });
    }
  }
  return lines;
}

export async function rollbackMovingAvgHppPG(
  client: PoolClient,
  barangId: number,
  removedQtyDasar: number,
  removedNetCostTotal: number
): Promise<number> {
  const [brgRes, stokRes] = await Promise.all([
    client.query('SELECT hpp_terakhir, harga_beli FROM mst_barang WHERE id = $1 FOR UPDATE', [barangId]),
    client.query('SELECT COALESCE(SUM(qty), 0) AS total FROM inv_stok_gudang WHERE barang_id = $1', [barangId]),
  ]);
  const oldHpp = Number(brgRes.rows[0]?.hpp_terakhir || brgRes.rows[0]?.harga_beli || 0);
  const currentTotalStok = Math.max(0, Number(stokRes.rows[0]?.total || 0));
  const prevStock = roundQty(currentTotalStok - removedQtyDasar);

  let prevHpp = 0;
  if (prevStock > 0) {
    const prevValue = Math.max(0, roundMoney(currentTotalStok * oldHpp - removedNetCostTotal));
    prevHpp = roundMoney(prevValue / prevStock);
  }

  await client.query(
    'UPDATE mst_barang SET hpp_terakhir = $1, updated_at = NOW() WHERE id = $2',
    [prevHpp, barangId]
  );
  return prevHpp;
}

export function rollbackMovingAvgHppPreview(
  store: PreviewStoreWithTrx,
  barangId: number,
  removedQtyDasar: number,
  removedNetCostTotal: number
): number {
  const m = store.master!;
  const brg = m.barang.find((b) => b.id === barangId);
  if (!brg) return 0;

  const oldHpp = Number(brg.hpp_terakhir || brg.harga_beli || 0);
  const currentTotalStok = Math.max(
    0,
    m.stokGudang.filter((s) => s.barang_id === barangId).reduce((acc, s) => acc + Number(s.qty), 0)
  );
  const prevStock = roundQty(currentTotalStok - removedQtyDasar);

  let prevHpp = 0;
  if (prevStock > 0) {
    const prevValue = Math.max(0, roundMoney(currentTotalStok * oldHpp - removedNetCostTotal));
    prevHpp = roundMoney(prevValue / prevStock);
  }

  brg.hpp_terakhir = prevHpp;
  return prevHpp;
}
