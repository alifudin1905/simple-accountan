import type { PoolClient } from 'pg';
import { nextId } from './masterRepo.ts';
import {
  addDaysIso,
  adjustStockPG,
  adjustStockPreview,
  assertNotClosedPeriodPG,
  assertNotClosedPeriodPreview,
  formatIsoDate,
  getNetJournalLinesBySourcePG,
  getNetJournalLinesBySourcePreview,
  loadStoreWithTrx,
  nextNoBuktiPG,
  nextNoBuktiPreview,
  postJournalPG,
  postJournalPreview,
  type PreviewStoreWithTrx,
  resolveCoaMappingPG,
  resolveCoaMappingPreview,
  rollbackMovingAvgHppPG,
  rollbackMovingAvgHppPreview,
  roundMoney,
  roundQty,
  runTrxDb,
  saveStoreWithTrx,
  updateMovingAvgHppPG,
  updateMovingAvgHppPreview,
  withPgTransaction,
} from './trxCore.ts';
import type {
  BayarHutangRecord,
  BeliLineInput,
  BeliLineRecord,
  BeliRecord,
  ReturBeliLineInput,
  ReturBeliLineRecord,
  ReturBeliRecord,
} from './trxTypes.ts';

function calcTieredSubtotal(l: BeliLineInput): number {
  const after1 = l.harga_satuan * (1 - l.diskon1_persen / 100);
  const after2 = after1 * (1 - l.diskon2_persen / 100);
  const after3 = after2 * (1 - l.diskon3_persen / 100);
  return roundMoney(l.qty * after3);
}

// ============================================================================
// PEMBELIAN (DRAFT -> POSTED, DISKON BERTINGKAT, PPN, MOVING AVERAGE HPP)
// ============================================================================

export async function listPembelian(): Promise<BeliRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT b.*, s.nama AS supplier_nama, g.nama AS gudang_nama, t.nama AS termin_nama
           FROM trx_beli_h b
           LEFT JOIN mst_supplier s ON s.id = b.supplier_id
           LEFT JOIN mst_gudang g ON g.id = b.gudang_id
           LEFT JOIN mst_termin t ON t.id = b.termin_id
           ORDER BY b.id DESC LIMIT 200`
        ),
        pool.query(
          `SELECT d.*, br.kode AS barang_kode, br.nama AS barang_nama, st.kode AS satuan_kode
           FROM trx_beli_d d
           JOIN mst_barang br ON br.id = d.barang_id
           JOIN mst_satuan st ON st.id = d.satuan_id
           ORDER BY d.beli_id, d.no_urut`
        ),
      ]);

      const dMap = new Map<number, BeliLineRecord[]>();
      for (const r of dRes.rows) {
        const bid = Number(r.beli_id);
        const arr = dMap.get(bid) || [];
        arr.push({
          id: Number(r.id),
          beli_id: bid,
          no_urut: Number(r.no_urut),
          barang_id: Number(r.barang_id),
          barang_kode: r.barang_kode,
          barang_nama: r.barang_nama,
          satuan_id: Number(r.satuan_id),
          satuan_kode: r.satuan_kode,
          faktor_konversi: Number(r.faktor_konversi),
          qty: Number(r.qty),
          qty_dasar: Number(r.qty_dasar),
          harga_satuan: Number(r.harga_satuan),
          diskon1_persen: Number(r.diskon1_persen),
          diskon2_persen: Number(r.diskon2_persen),
          diskon3_persen: Number(r.diskon3_persen),
          subtotal: Number(r.subtotal),
          is_retur: Boolean(r.is_retur),
          ref_detail_id: r.ref_detail_id ? Number(r.ref_detail_id) : null,
        });
        dMap.set(bid, arr);
      }

      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        no_faktur_supplier: r.no_faktur_supplier || '',
        tanggal: formatIsoDate(r.tanggal),
        supplier_id: Number(r.supplier_id),
        supplier_nama: r.supplier_nama || '',
        gudang_id: Number(r.gudang_id),
        gudang_nama: r.gudang_nama || '',
        termin_id: r.termin_id ? Number(r.termin_id) : null,
        termin_nama: r.termin_nama || '',
        tgl_jatuh_tempo: r.tgl_jatuh_tempo ? formatIsoDate(r.tgl_jatuh_tempo) : null,
        cara_bayar: r.cara_bayar,
        subtotal: Number(r.subtotal),
        diskon_persen: Number(r.diskon_persen),
        diskon_nominal: Number(r.diskon_nominal),
        ppn_persen: Number(r.ppn_persen),
        ppn_nominal: Number(r.ppn_nominal),
        total: Number(r.total),
        dibayar: Number(r.dibayar),
        sisa_hutang: Number(r.sisa_hutang),
        status: r.status,
        alasan_batal: r.alasan_batal || null,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        details: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const supMap = new Map(m.supplier.map((s) => [s.id, s.nama]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const trmMap = new Map(m.termin.map((t) => [t.id, t.nama]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));

      return [...trx.beliH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          supplier_nama: supMap.get(h.supplier_id) || '',
          gudang_nama: gdgMap.get(h.gudang_id) || '',
          termin_nama: h.termin_id ? trmMap.get(h.termin_id) || '' : '',
          details: trx.beliD
            .filter((d) => d.beli_id === h.id)
            .sort((a, b) => a.no_urut - b.no_urut)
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

export async function listReferensiReturBeli(supplierId?: number, barangId?: number) {
  return runTrxDb(
    async (pool) => {
      const params: unknown[] = [];
      const conds = [`h.status = 'POSTED'`, `d.qty > 0`];
      if (supplierId) {
        params.push(supplierId);
        conds.push(`h.supplier_id = $${params.length}`);
      }
      if (barangId) {
        params.push(barangId);
        conds.push(`d.barang_id = $${params.length}`);
      }
      const res = await pool.query(
        `SELECT d.id AS detail_id, h.id AS faktur_id, h.no_bukti, h.tanggal,
                d.barang_id, br.kode AS barang_kode, br.nama AS barang_nama,
                d.satuan_id, st.kode AS satuan_kode, d.qty, d.harga_satuan
         FROM trx_beli_d d
         JOIN trx_beli_h h ON h.id = d.beli_id
         JOIN mst_barang br ON br.id = d.barang_id
         JOIN mst_satuan st ON st.id = d.satuan_id
         WHERE ${conds.join(' AND ')}
         ORDER BY h.tanggal DESC, h.id DESC, d.no_urut ASC
         LIMIT 50`,
        params
      );
      return res.rows.map((r) => ({
        detail_id: Number(r.detail_id),
        faktur_id: Number(r.faktur_id),
        no_bukti: String(r.no_bukti),
        tanggal: formatIsoDate(r.tanggal),
        barang_id: Number(r.barang_id),
        barang_kode: String(r.barang_kode),
        barang_nama: String(r.barang_nama),
        satuan_id: Number(r.satuan_id),
        satuan_kode: String(r.satuan_kode),
        qty: Number(r.qty),
        harga_satuan: Number(r.harga_satuan),
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s]));
      const hMap = new Map(trx.beliH.map((h) => [h.id, h]));
      return trx.beliD
        .filter((d) => {
          if (d.qty <= 0) return false;
          const h = hMap.get(d.beli_id);
          if (!h || h.status !== 'POSTED') return false;
          if (supplierId && h.supplier_id !== supplierId) return false;
          if (barangId && d.barang_id !== barangId) return false;
          return true;
        })
        .sort((a, b) => b.beli_id - a.beli_id)
        .slice(0, 50)
        .map((d) => {
          const h = hMap.get(d.beli_id)!;
          const b = brgMap.get(d.barang_id);
          const s = satMap.get(d.satuan_id);
          return {
            detail_id: d.id,
            faktur_id: h.id,
            no_bukti: h.no_bukti,
            tanggal: h.tanggal,
            barang_id: d.barang_id,
            barang_kode: b?.kode || '',
            barang_nama: b?.nama || '',
            satuan_id: d.satuan_id,
            satuan_kode: s?.kode || '',
            qty: d.qty,
            harga_satuan: d.harga_satuan,
          };
        });
    }
  );
}

export interface CreatePembelianInput {
  tanggal: string;
  no_faktur_supplier: string;
  supplier_id: number;
  gudang_id: number;
  termin_id: number | null;
  cara_bayar: 'TUNAI' | 'KREDIT';
  diskon_persen: number;
  ppn_persen: number;
  dibayar: number;
  status: 'DRAFT' | 'POSTED';
  keterangan: string;
  items: BeliLineInput[];
}

async function applyPostingEffectsPembelianPG(
  client: PoolClient,
  beliId: number,
  userId: number
): Promise<void> {
  const hRes = await client.query('SELECT * FROM trx_beli_h WHERE id = $1 FOR UPDATE', [beliId]);
  const h = hRes.rows[0];
  const tanggal = formatIsoDate(h.tanggal);
  await assertNotClosedPeriodPG(client, tanggal);

  const dRes = await client.query('SELECT * FROM trx_beli_d WHERE beli_id = $1 ORDER BY no_urut', [beliId]);
  const headerDiscFactor = 1 - Number(h.diskon_persen) / 100;
  const ppnFactor = 1 + Number(h.ppn_persen || 0) / 100;
  let posSub = 0;
  let negAbsSub = 0;

  for (const d of dRes.rows) {
    const qtyDasar = Number(d.qty_dasar);
    const lineSub = Number(d.subtotal);
    if (lineSub >= 0) posSub = roundMoney(posSub + lineSub);
    else negAbsSub = roundMoney(negAbsSub + Math.abs(lineSub));

    if (qtyDasar > 0) {
      const netCostTotal = roundMoney(lineSub * headerDiscFactor * ppnFactor);
      const unitCostDasar = roundMoney(netCostTotal / qtyDasar);
      const newHpp = await updateMovingAvgHppPG(client, Number(d.barang_id), qtyDasar, unitCostDasar);
      await adjustStockPG(client, {
        tanggal,
        barangId: Number(d.barang_id),
        gudangId: Number(h.gudang_id),
        deltaQtyDasar: qtyDasar,
        jenisTransaksi: 'PEMBELIAN',
        refId: beliId,
        noBukti: h.no_bukti,
        hppOverride: unitCostDasar,
        keterangan: `Pembelian ${h.no_bukti} (HPP baru: Rp ${Math.round(newHpp).toLocaleString('id-ID')})`,
        userId,
      });
    } else {
      // Negative qty return to supplier: reduce stock, NEVER recalculate moving-average HPP
      await adjustStockPG(client, {
        tanggal,
        barangId: Number(d.barang_id),
        gudangId: Number(h.gudang_id),
        deltaQtyDasar: qtyDasar,
        jenisTransaksi: 'RETUR_BELI',
        refId: beliId,
        noBukti: h.no_bukti,
        enforceStockLimit: true,
        keterangan: `Retur Pembelian ${h.no_bukti}`,
        userId,
      });
    }
  }

  const total = Number(h.total);
  if (total < 0 && h.cara_bayar === 'KREDIT') {
    let remaining = Math.abs(total);
    const openRes = await client.query(
      `SELECT id, sisa_hutang FROM trx_beli_h
       WHERE supplier_id = $1 AND id != $2 AND status = 'POSTED' AND sisa_hutang > 0
       ORDER BY tanggal ASC, id ASC FOR UPDATE`,
      [Number(h.supplier_id), beliId]
    );
    for (const row of openRes.rows) {
      if (remaining <= 0) break;
      const openAmt = Number(row.sisa_hutang);
      const applied = Math.min(openAmt, remaining);
      const nextSisa = roundMoney(openAmt - applied);
      await client.query(`UPDATE trx_beli_h SET sisa_hutang = $1, updated_at = NOW() WHERE id = $2`, [
        nextSisa,
        Number(row.id),
      ]);
      remaining = roundMoney(remaining - applied);
    }
    await client.query(`UPDATE trx_beli_h SET sisa_hutang = $1, updated_at = NOW() WHERE id = $2`, [
      remaining > 0 ? -remaining : 0,
      beliId,
    ]);
  }

  const coa = await resolveCoaMappingPG(client);
  const dibayar = Number(h.dibayar);
  const sisaHutang = Number(h.sisa_hutang);

  let persediaanDebet =
    negAbsSub === 0
      ? roundMoney(Math.max(0, total))
      : roundMoney(posSub * headerDiscFactor * ppnFactor);
  let persediaanKredit =
    posSub === 0
      ? Math.abs(roundMoney(Math.min(0, total)))
      : roundMoney(negAbsSub * headerDiscFactor * ppnFactor);

  const netDiff = roundMoney(total - (persediaanDebet - persediaanKredit));
  if (netDiff !== 0) {
    if (persediaanDebet > 0) persediaanDebet = roundMoney(persediaanDebet + netDiff);
    else persediaanKredit = roundMoney(persediaanKredit - netDiff);
  }

  const lines = [];
  if (persediaanDebet > 0) lines.push({ coa_id: coa.persediaanId, debet: persediaanDebet, kredit: 0 });
  if (persediaanKredit > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: persediaanKredit });
  if (dibayar > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: dibayar });
  else if (dibayar < 0) lines.push({ coa_id: coa.kasId, debet: Math.abs(dibayar), kredit: 0 });
  if (total >= 0 && sisaHutang > 0) lines.push({ coa_id: coa.hutangId, debet: 0, kredit: sisaHutang });
  else if (total < 0 && h.cara_bayar === 'KREDIT') lines.push({ coa_id: coa.hutangId, debet: Math.abs(total), kredit: 0 });

  await postJournalPG(client, {
    tanggal,
    jenis_sumber: 'PEMBELIAN',
    ref_id: beliId,
    ref_no_bukti: h.no_bukti,
    keterangan: `Jurnal pembelian ${h.no_bukti}`,
    user_id: userId,
    lines,
  });

  if (total < 0 && h.cara_bayar === 'TUNAI') {
    await client.query(
      `INSERT INTO trx_kas_h (no_bukti, tanggal, jenis, coa_kas_id, coa_lawan_id, nominal, status, keterangan, user_id)
       VALUES ($1,$2,'MASUK',$3,$4,$5,'POSTED',$6,$7)`,
      [`KM-RB-${h.no_bukti}`, tanggal, coa.kasId, coa.persediaanId, Math.abs(total), `Penerimaan tunai retur pembelian ${h.no_bukti}`, userId]
    );
  }
}

function applyPostingEffectsPembelianPreview(
  store: PreviewStoreWithTrx,
  beliId: number,
  userId: number
): void {
  const trx = (store as PreviewStoreWithTrx & { trx: NonNullable<PreviewStoreWithTrx['trx']> }).trx;
  const h = trx.beliH.find((x) => x.id === beliId)!;
  assertNotClosedPeriodPreview(store, h.tanggal);

  const details = trx.beliD.filter((d) => d.beli_id === beliId).sort((a, b) => a.no_urut - b.no_urut);
  const headerDiscFactor = 1 - h.diskon_persen / 100;
  const ppnFactor = 1 + (h.ppn_persen || 0) / 100;
  let posSub = 0;
  let negAbsSub = 0;

  for (const d of details) {
    if (d.subtotal >= 0) posSub = roundMoney(posSub + d.subtotal);
    else negAbsSub = roundMoney(negAbsSub + Math.abs(d.subtotal));

    if (d.qty_dasar > 0) {
      const netCostTotal = roundMoney(d.subtotal * headerDiscFactor * ppnFactor);
      const unitCostDasar = roundMoney(netCostTotal / d.qty_dasar);
      const newHpp = updateMovingAvgHppPreview(store, d.barang_id, d.qty_dasar, unitCostDasar);
      adjustStockPreview(store, {
        tanggal: h.tanggal,
        barangId: d.barang_id,
        gudangId: h.gudang_id,
        deltaQtyDasar: d.qty_dasar,
        jenisTransaksi: 'PEMBELIAN',
        refId: beliId,
        noBukti: h.no_bukti,
        hppOverride: unitCostDasar,
        keterangan: `Pembelian ${h.no_bukti} (HPP baru: Rp ${Math.round(newHpp).toLocaleString('id-ID')})`,
        userId,
      });
    } else {
      adjustStockPreview(store, {
        tanggal: h.tanggal,
        barangId: d.barang_id,
        gudangId: h.gudang_id,
        deltaQtyDasar: d.qty_dasar,
        jenisTransaksi: 'RETUR_BELI',
        refId: beliId,
        noBukti: h.no_bukti,
        enforceStockLimit: true,
        keterangan: `Retur Pembelian ${h.no_bukti}`,
        userId,
      });
    }
  }

  if (h.total < 0 && h.cara_bayar === 'KREDIT') {
    let remaining = Math.abs(h.total);
    const openList = trx.beliH
      .filter((x) => x.supplier_id === h.supplier_id && x.id !== beliId && x.status === 'POSTED' && x.sisa_hutang > 0)
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id - b.id);
    for (const row of openList) {
      if (remaining <= 0) break;
      const applied = Math.min(row.sisa_hutang, remaining);
      row.sisa_hutang = roundMoney(row.sisa_hutang - applied);
      remaining = roundMoney(remaining - applied);
    }
    h.sisa_hutang = remaining > 0 ? -remaining : 0;
  }

  const coa = resolveCoaMappingPreview(store);
  let persediaanDebet =
    negAbsSub === 0
      ? roundMoney(Math.max(0, h.total))
      : roundMoney(posSub * headerDiscFactor * ppnFactor);
  let persediaanKredit =
    posSub === 0
      ? Math.abs(roundMoney(Math.min(0, h.total)))
      : roundMoney(negAbsSub * headerDiscFactor * ppnFactor);

  const netDiff = roundMoney(h.total - (persediaanDebet - persediaanKredit));
  if (netDiff !== 0) {
    if (persediaanDebet > 0) persediaanDebet = roundMoney(persediaanDebet + netDiff);
    else persediaanKredit = roundMoney(persediaanKredit - netDiff);
  }

  const lines = [];
  if (persediaanDebet > 0) lines.push({ coa_id: coa.persediaanId, debet: persediaanDebet, kredit: 0 });
  if (persediaanKredit > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: persediaanKredit });
  if (h.dibayar > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: h.dibayar });
  else if (h.dibayar < 0) lines.push({ coa_id: coa.kasId, debet: Math.abs(h.dibayar), kredit: 0 });
  if (h.total >= 0 && h.sisa_hutang > 0) lines.push({ coa_id: coa.hutangId, debet: 0, kredit: h.sisa_hutang });
  else if (h.total < 0 && h.cara_bayar === 'KREDIT') lines.push({ coa_id: coa.hutangId, debet: Math.abs(h.total), kredit: 0 });

  postJournalPreview(store, trx, {
    tanggal: h.tanggal,
    jenis_sumber: 'PEMBELIAN',
    ref_id: beliId,
    ref_no_bukti: h.no_bukti,
    keterangan: `Jurnal pembelian ${h.no_bukti}`,
    user_id: userId,
    lines,
  });

  if (h.total < 0 && h.cara_bayar === 'TUNAI') {
    trx.kasH.push({
      id: nextId(trx.kasH),
      no_bukti: `KM-RB-${h.no_bukti}`,
      tanggal: h.tanggal,
      jenis: 'MASUK',
      coa_kas_id: coa.kasId,
      coa_lawan_id: coa.persediaanId,
      nominal: Math.abs(h.total),
      status: 'POSTED',
      alasan_batal: null,
      keterangan: `Penerimaan tunai retur pembelian ${h.no_bukti}`,
      created_at: new Date().toISOString(),
    });
  }
}

export async function createPembelian(
  input: CreatePembelianInput,
  userId: number
): Promise<BeliRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);

        const supRes = await client.query('SELECT termin_id FROM mst_supplier WHERE id = $1', [
          input.supplier_id,
        ]);
        if ((supRes.rowCount ?? 0) === 0) throw new Error('Supplier tidak ditemukan.');
        const effectiveTerminId =
          input.termin_id || (supRes.rows[0].termin_id ? Number(supRes.rows[0].termin_id) : null);
        let jumlahHari = 0;
        if (effectiveTerminId) {
          const trmRes = await client.query('SELECT jumlah_hari FROM mst_termin WHERE id = $1', [
            effectiveTerminId,
          ]);
          jumlahHari = Number(trmRes.rows[0]?.jumlah_hari || 0);
        }
        const tglJatuhTempo = input.cara_bayar === 'KREDIT' ? addDaysIso(tanggal, jumlahHari) : tanggal;

        let subtotal = 0;
        const resolved = [];
        for (const l of input.items) {
          if (!Number.isFinite(l.qty) || l.qty === 0) {
            throw new Error('Qty barang tidak boleh 0.');
          }
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id = $1 AND satuan_id = $2',
            [l.barang_id, l.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(l.qty * faktor);
          const lineSub = calcTieredSubtotal(l);
          subtotal = roundMoney(subtotal + lineSub);
          resolved.push({ ...l, faktor_konversi: faktor, qty_dasar: qtyDasar, subtotal: lineSub, is_retur: l.qty < 0 });
        }

        const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
        const dpp = roundMoney(subtotal - diskonNominal);
        const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
        const total = roundMoney(dpp + ppnNominal);

        const dibayar =
          input.cara_bayar === 'TUNAI'
            ? total
            : total >= 0
              ? Math.min(total, Math.max(0, roundMoney(input.dibayar)))
              : 0;
        const sisaHutang = roundMoney(total - dibayar);

        const noBukti = await nextNoBuktiPG(client, 'PB', tanggal);
        const hRes = await client.query(
          `INSERT INTO trx_beli_h
            (no_bukti, no_faktur_supplier, tanggal, supplier_id, gudang_id, termin_id, tgl_jatuh_tempo, cara_bayar,
             subtotal, diskon_persen, diskon_nominal, ppn_persen, ppn_nominal, total, dibayar, sisa_hutang,
             status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
           RETURNING id`,
          [
            noBukti,
            input.no_faktur_supplier,
            tanggal,
            input.supplier_id,
            input.gudang_id,
            effectiveTerminId,
            tglJatuhTempo,
            input.cara_bayar,
            subtotal,
            input.diskon_persen,
            diskonNominal,
            input.ppn_persen,
            ppnNominal,
            total,
            dibayar,
            sisaHutang,
            input.status,
            input.keterangan,
            userId,
          ]
        );
        const beliId = Number(hRes.rows[0].id);

        for (let i = 0; i < resolved.length; i++) {
          const l = resolved[i];
          await client.query(
            `INSERT INTO trx_beli_d
              (beli_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, diskon1_persen, diskon2_persen, diskon3_persen, subtotal, is_retur, ref_detail_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              beliId,
              i + 1,
              l.barang_id,
              l.satuan_id,
              l.faktor_konversi,
              l.qty,
              l.qty_dasar,
              l.harga_satuan,
              l.diskon1_persen,
              l.diskon2_persen,
              l.diskon3_persen,
              l.subtotal,
              l.is_retur,
              l.ref_detail_id || null,
            ]
          );
        }

        if (input.status === 'POSTED') {
          await applyPostingEffectsPembelianPG(client, beliId, userId);
        }

        return beliId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);

      const sup = m.supplier.find((s) => s.id === input.supplier_id);
      if (!sup) throw new Error('Supplier tidak ditemukan.');
      const effectiveTerminId = input.termin_id || sup.termin_id || null;
      const trm = m.termin.find((t) => t.id === effectiveTerminId);
      const tglJatuhTempo =
        input.cara_bayar === 'KREDIT' ? addDaysIso(tanggal, trm?.jumlah_hari ?? 0) : tanggal;

      let subtotal = 0;
      const resolved = [];
      for (const l of input.items) {
        if (!Number.isFinite(l.qty) || l.qty === 0) {
          throw new Error('Qty barang tidak boleh 0.');
        }
        const satLink = m.barangSatuan.find((bs) => bs.barang_id === l.barang_id && bs.satuan_id === l.satuan_id);
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(l.qty * faktor);
        const lineSub = calcTieredSubtotal(l);
        subtotal = roundMoney(subtotal + lineSub);
        resolved.push({ ...l, faktor_konversi: faktor, qty_dasar: qtyDasar, subtotal: lineSub, is_retur: l.qty < 0 });
      }

      const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
      const dpp = roundMoney(subtotal - diskonNominal);
      const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
      const total = roundMoney(dpp + ppnNominal);
      const dibayar =
        input.cara_bayar === 'TUNAI'
          ? total
          : total >= 0
            ? Math.min(total, Math.max(0, roundMoney(input.dibayar)))
            : 0;
      const sisaHutang = roundMoney(total - dibayar);

      const noBukti = nextNoBuktiPreview(trx, 'PB', tanggal);
      const beliId = nextId(trx.beliH);

      trx.beliH.push({
        id: beliId,
        no_bukti: noBukti,
        no_faktur_supplier: input.no_faktur_supplier,
        tanggal,
        supplier_id: input.supplier_id,
        gudang_id: input.gudang_id,
        termin_id: effectiveTerminId,
        tgl_jatuh_tempo: tglJatuhTempo,
        cara_bayar: input.cara_bayar,
        subtotal,
        diskon_persen: input.diskon_persen,
        diskon_nominal: diskonNominal,
        ppn_persen: input.ppn_persen,
        ppn_nominal: ppnNominal,
        total,
        dibayar,
        sisa_hutang: sisaHutang,
        status: input.status,
        alasan_batal: null,
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      for (let i = 0; i < resolved.length; i++) {
        const l = resolved[i];
        trx.beliD.push({
          id: nextId(trx.beliD),
          beli_id: beliId,
          no_urut: i + 1,
          ...l,
          ref_detail_id: l.ref_detail_id || null,
        });
      }

      if (input.status === 'POSTED') {
        applyPostingEffectsPembelianPreview(store, beliId, userId);
      }

      saveStoreWithTrx(store);
      return beliId;
    }
  );

  const list = await listPembelian();
  return list.find((x) => x.id === createdId)!;
}

export async function postPembelianDraft(id: number, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT status FROM trx_beli_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Transaksi pembelian tidak ditemukan.');
        if (hRes.rows[0].status !== 'DRAFT') throw new Error('Hanya pembelian DRAFT yang dapat diposting.');
        await client.query(`UPDATE trx_beli_h SET status = 'POSTED', updated_at = NOW() WHERE id = $1`, [id]);
        await applyPostingEffectsPembelianPG(client, id, userId);
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const h = trx.beliH.find((x) => x.id === id);
      if (!h) throw new Error('Transaksi pembelian tidak ditemukan.');
      if (h.status !== 'DRAFT') throw new Error('Hanya pembelian DRAFT yang dapat diposting.');
      h.status = 'POSTED';
      applyPostingEffectsPembelianPreview(store, id, userId);
      saveStoreWithTrx(store);
    }
  );
}

export async function updatePembelian(
  id: number,
  input: CreatePembelianInput,
  userId: number
): Promise<BeliRecord> {
  const newTanggal = formatIsoDate(input.tanggal);

  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const oldHRes = await client.query('SELECT * FROM trx_beli_h WHERE id = $1 FOR UPDATE', [id]);
        if ((oldHRes.rowCount ?? 0) === 0) throw new Error('Transaksi pembelian tidak ditemukan.');
        const oldH = oldHRes.rows[0];
        if (oldH.status === 'BATAL') {
          throw new Error('Transaksi pembelian yang sudah dibatalkan tidak dapat diubah.');
        }

        const oldTanggal = formatIsoDate(oldH.tanggal);
        await assertNotClosedPeriodPG(client, oldTanggal);
        if (newTanggal !== oldTanggal) {
          await assertNotClosedPeriodPG(client, newTanggal);
        }

        if (oldH.status === 'POSTED' && Number(oldH.total) < 0 && oldH.cara_bayar === 'KREDIT') {
          throw new Error(
            'Pembelian kredit bernilai retur bersih negatif tidak dapat diubah langsung; silakan batalkan dan input ulang.'
          );
        }

        const payRes = await client.query(
          `SELECT 1 FROM trx_bayar_hutang_d d
           JOIN trx_bayar_hutang_h h ON h.id = d.bayar_hutang_id
           WHERE d.beli_id = $1 AND h.status != 'BATAL' LIMIT 1`,
          [id]
        );
        if ((payRes.rowCount ?? 0) > 0) {
          throw new Error(
            'Pembelian sudah memiliki pembayaran hutang aktif sehingga tidak dapat diubah. Batalkan pelunasan terlebih dahulu jika perlu.'
          );
        }

        const retRes = await client.query(
          `SELECT 1 FROM trx_retur_beli_h WHERE beli_id = $1 AND status != 'BATAL' LIMIT 1`,
          [id]
        );
        if ((retRes.rowCount ?? 0) > 0) {
          throw new Error(
            'Pembelian sudah memiliki retur pembelian aktif sehingga tidak dapat diubah langsung.'
          );
        }

        const oldDRes = await client.query(
          'SELECT * FROM trx_beli_d WHERE beli_id = $1 ORDER BY no_urut',
          [id]
        );
        const oldDetailIds = oldDRes.rows.map((r) => Number(r.id));
        if (oldDetailIds.length > 0) {
          const refChildRes = await client.query(
            `SELECT 1 FROM trx_beli_d d
             JOIN trx_beli_h h ON h.id = d.beli_id
             WHERE d.ref_detail_id = ANY($1::bigint[]) AND h.id != $2 AND h.status != 'BATAL' LIMIT 1`,
            [oldDetailIds, id]
          );
          if ((refChildRes.rowCount ?? 0) > 0) {
            throw new Error(
              'Item pada pembelian ini sedang dijadikan referensi retur oleh transaksi lain sehingga tidak dapat diubah.'
            );
          }
        }

        const supRes = await client.query('SELECT termin_id FROM mst_supplier WHERE id = $1', [
          input.supplier_id,
        ]);
        if ((supRes.rowCount ?? 0) === 0) throw new Error('Supplier tidak ditemukan.');
        const effectiveTerminId =
          input.termin_id || (supRes.rows[0].termin_id ? Number(supRes.rows[0].termin_id) : null);
        let jumlahHari = 0;
        if (effectiveTerminId) {
          const trmRes = await client.query('SELECT jumlah_hari FROM mst_termin WHERE id = $1', [
            effectiveTerminId,
          ]);
          jumlahHari = Number(trmRes.rows[0]?.jumlah_hari || 0);
        }
        const tglJatuhTempo =
          input.cara_bayar === 'KREDIT' ? addDaysIso(newTanggal, jumlahHari) : newTanggal;

        let subtotal = 0;
        const resolved = [];
        for (const l of input.items) {
          if (!Number.isFinite(l.qty) || l.qty === 0) {
            throw new Error('Qty barang tidak boleh 0.');
          }
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id = $1 AND satuan_id = $2',
            [l.barang_id, l.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(l.qty * faktor);
          const lineSub = calcTieredSubtotal(l);
          subtotal = roundMoney(subtotal + lineSub);
          resolved.push({
            ...l,
            faktor_konversi: faktor,
            qty_dasar: qtyDasar,
            subtotal: lineSub,
            is_retur: l.qty < 0,
          });
        }

        const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
        const dpp = roundMoney(subtotal - diskonNominal);
        const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
        const total = roundMoney(dpp + ppnNominal);

        const dibayar =
          input.cara_bayar === 'TUNAI'
            ? total
            : total >= 0
              ? Math.min(total, Math.max(0, roundMoney(input.dibayar)))
              : 0;
        const sisaHutang = roundMoney(total - dibayar);

        const noBukti = String(oldH.no_bukti);
        const editDate = new Date().toISOString().slice(0, 10);
        const touchedOldItems = new Set<number>();

        if (oldH.status === 'POSTED') {
          const oldHeaderDiscFactor = 1 - Number(oldH.diskon_persen || 0) / 100;
          const oldPpnFactor = 1 + Number(oldH.ppn_persen || 0) / 100;

          for (const d of oldDRes.rows) {
            const barangId = Number(d.barang_id);
            const oldQtyDasar = Number(d.qty_dasar);
            touchedOldItems.add(barangId);

            if (oldQtyDasar > 0) {
              const oldNetCostTotal = roundMoney(
                Number(d.subtotal) * oldHeaderDiscFactor * oldPpnFactor
              );
              await rollbackMovingAvgHppPG(client, barangId, oldQtyDasar, oldNetCostTotal);
            }

            await adjustStockPG(client, {
              tanggal: editDate,
              barangId,
              gudangId: Number(oldH.gudang_id),
              deltaQtyDasar: -oldQtyDasar,
              jenisTransaksi: 'KOREKSI_BELI',
              refId: id,
              noBukti,
              enforceStockLimit: false,
              keterangan: `Koreksi ubah pembelian ${noBukti}`,
              userId,
            });
          }

          await client.query(
            `UPDATE trx_kas_h SET status = 'BATAL', alasan_batal = $1, batal_by = $2, batal_at = NOW()
             WHERE no_bukti = $3 AND status = 'POSTED'`,
            [`Diubah oleh administrator (${noBukti})`, userId, `KM-RB-${noBukti}`]
          );

          const revLines = await getNetJournalLinesBySourcePG(client, id, [
            'PEMBELIAN',
            'KOREKSI_BELI',
          ]);
          if (revLines.length > 0) {
            await postJournalPG(client, {
              tanggal: editDate,
              jenis_sumber: 'KOREKSI_BELI',
              ref_id: id,
              ref_no_bukti: noBukti,
              keterangan: `Jurnal pembalik ubah pembelian ${noBukti}`,
              user_id: userId,
              lines: revLines,
              prefix: 'JK',
            });
          }
        }

        await client.query(
          `UPDATE trx_beli_h
           SET no_faktur_supplier = $1, tanggal = $2, supplier_id = $3, gudang_id = $4, termin_id = $5,
               tgl_jatuh_tempo = $6, cara_bayar = $7, subtotal = $8, diskon_persen = $9,
               diskon_nominal = $10, ppn_persen = $11, ppn_nominal = $12, total = $13,
               dibayar = $14, sisa_hutang = $15, status = $16, keterangan = $17,
               updated_by = $18, updated_at = NOW()
           WHERE id = $19`,
          [
            input.no_faktur_supplier,
            newTanggal,
            input.supplier_id,
            input.gudang_id,
            effectiveTerminId,
            tglJatuhTempo,
            input.cara_bayar,
            subtotal,
            input.diskon_persen,
            diskonNominal,
            input.ppn_persen,
            ppnNominal,
            total,
            dibayar,
            sisaHutang,
            input.status,
            input.keterangan,
            userId,
            id,
          ]
        );

        await client.query('DELETE FROM trx_beli_d WHERE beli_id = $1', [id]);

        for (let i = 0; i < resolved.length; i++) {
          const l = resolved[i];
          await client.query(
            `INSERT INTO trx_beli_d
              (beli_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, diskon1_persen, diskon2_persen, diskon3_persen, subtotal, is_retur, ref_detail_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              id,
              i + 1,
              l.barang_id,
              l.satuan_id,
              l.faktor_konversi,
              l.qty,
              l.qty_dasar,
              l.harga_satuan,
              l.diskon1_persen,
              l.diskon2_persen,
              l.diskon3_persen,
              l.subtotal,
              l.is_retur,
              l.ref_detail_id || null,
            ]
          );
        }

        if (input.status === 'POSTED') {
          await applyPostingEffectsPembelianPG(client, id, userId);
        }

        if (oldH.status === 'POSTED') {
          for (const barangId of touchedOldItems) {
            const chk = await client.query(
              `SELECT b.nama, b.boleh_minus, COALESCE(sg.qty, 0) AS qty
               FROM mst_barang b
               LEFT JOIN inv_stok_gudang sg ON sg.barang_id = b.id AND sg.gudang_id = $2
               WHERE b.id = $1`,
              [barangId, Number(oldH.gudang_id)]
            );
            const row = chk.rows[0];
            if (row && !row.boleh_minus && Number(row.qty) < 0) {
              throw new Error(
                `Stok "${row.nama}" tidak mencukupi setelah perubahan pembelian (sisa ${Number(row.qty)}).`
              );
            }
          }
        }
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const oldH = trx.beliH.find((x) => x.id === id);
      if (!oldH) throw new Error('Transaksi pembelian tidak ditemukan.');
      if (oldH.status === 'BATAL') {
        throw new Error('Transaksi pembelian yang sudah dibatalkan tidak dapat diubah.');
      }

      assertNotClosedPeriodPreview(store, oldH.tanggal);
      if (newTanggal !== oldH.tanggal) {
        assertNotClosedPeriodPreview(store, newTanggal);
      }

      if (oldH.status === 'POSTED' && oldH.total < 0 && oldH.cara_bayar === 'KREDIT') {
        throw new Error(
          'Pembelian kredit bernilai retur bersih negatif tidak dapat diubah langsung; silakan batalkan dan input ulang.'
        );
      }

      const hasPayment = trx.bayarHutangD.some((d) => {
        if (d.beli_id !== id) return false;
        const ph = trx.bayarHutangH.find((h) => h.id === d.bayar_hutang_id);
        return ph && ph.status !== 'BATAL';
      });
      if (hasPayment) {
        throw new Error(
          'Pembelian sudah memiliki pembayaran hutang aktif sehingga tidak dapat diubah. Batalkan pelunasan terlebih dahulu jika perlu.'
        );
      }

      const hasRetur = trx.returBeliH.some((r) => r.beli_id === id && r.status !== 'BATAL');
      if (hasRetur) {
        throw new Error(
          'Pembelian sudah memiliki retur pembelian aktif sehingga tidak dapat diubah langsung.'
        );
      }

      const oldDetails = trx.beliD.filter((d) => d.beli_id === id);
      const oldDetailIds = new Set(oldDetails.map((d) => d.id));
      const hasChildRef = trx.beliD.some((d) => {
        if (d.beli_id === id || !d.ref_detail_id || !oldDetailIds.has(d.ref_detail_id)) return false;
        const ph = trx.beliH.find((h) => h.id === d.beli_id);
        return ph && ph.status !== 'BATAL';
      });
      if (hasChildRef) {
        throw new Error(
          'Item pada pembelian ini sedang dijadikan referensi retur oleh transaksi lain sehingga tidak dapat diubah.'
        );
      }

      const sup = m.supplier.find((s) => s.id === input.supplier_id);
      if (!sup) throw new Error('Supplier tidak ditemukan.');
      const effectiveTerminId = input.termin_id || sup.termin_id || null;
      const trm = m.termin.find((t) => t.id === effectiveTerminId);
      const tglJatuhTempo =
        input.cara_bayar === 'KREDIT' ? addDaysIso(newTanggal, trm?.jumlah_hari ?? 0) : newTanggal;

      let subtotal = 0;
      const resolved = [];
      for (const l of input.items) {
        if (!Number.isFinite(l.qty) || l.qty === 0) {
          throw new Error('Qty barang tidak boleh 0.');
        }
        const satLink = m.barangSatuan.find(
          (bs) => bs.barang_id === l.barang_id && bs.satuan_id === l.satuan_id
        );
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(l.qty * faktor);
        const lineSub = calcTieredSubtotal(l);
        subtotal = roundMoney(subtotal + lineSub);
        resolved.push({
          ...l,
          faktor_konversi: faktor,
          qty_dasar: qtyDasar,
          subtotal: lineSub,
          is_retur: l.qty < 0,
        });
      }

      const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
      const dpp = roundMoney(subtotal - diskonNominal);
      const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
      const total = roundMoney(dpp + ppnNominal);
      const dibayar =
        input.cara_bayar === 'TUNAI'
          ? total
          : total >= 0
            ? Math.min(total, Math.max(0, roundMoney(input.dibayar)))
            : 0;
      const sisaHutang = roundMoney(total - dibayar);

      const wasPosted = oldH.status === 'POSTED';
      const oldGudangId = oldH.gudang_id;
      const touchedOldItems = new Set<number>();
      const editDate = new Date().toISOString().slice(0, 10);

      if (wasPosted) {
        const oldHeaderDiscFactor = 1 - Number(oldH.diskon_persen || 0) / 100;
        const oldPpnFactor = 1 + Number(oldH.ppn_persen || 0) / 100;

        for (const d of oldDetails) {
          touchedOldItems.add(d.barang_id);
          if (d.qty_dasar > 0) {
            const oldNetCostTotal = roundMoney(
              d.subtotal * oldHeaderDiscFactor * oldPpnFactor
            );
            rollbackMovingAvgHppPreview(store, d.barang_id, d.qty_dasar, oldNetCostTotal);
          }
          adjustStockPreview(store, {
            tanggal: editDate,
            barangId: d.barang_id,
            gudangId: oldGudangId,
            deltaQtyDasar: -d.qty_dasar,
            jenisTransaksi: 'KOREKSI_BELI',
            refId: id,
            noBukti: oldH.no_bukti,
            enforceStockLimit: false,
            keterangan: `Koreksi ubah pembelian ${oldH.no_bukti}`,
            userId,
          });
        }

        const oldKas = trx.kasH.find((k) => k.no_bukti === `KM-RB-${oldH.no_bukti}` && k.status === 'POSTED');
        if (oldKas) {
          oldKas.status = 'BATAL';
          oldKas.alasan_batal = `Diubah oleh administrator (${oldH.no_bukti})`;
        }

        const revLines = getNetJournalLinesBySourcePreview(trx, id, ['PEMBELIAN', 'KOREKSI_BELI']);
        if (revLines.length > 0) {
          postJournalPreview(store, trx, {
            tanggal: editDate,
            jenis_sumber: 'KOREKSI_BELI',
            ref_id: id,
            ref_no_bukti: oldH.no_bukti,
            keterangan: `Jurnal pembalik ubah pembelian ${oldH.no_bukti}`,
            user_id: userId,
            lines: revLines,
            prefix: 'JK',
          });
        }
      }

      oldH.no_faktur_supplier = input.no_faktur_supplier;
      oldH.tanggal = newTanggal;
      oldH.supplier_id = input.supplier_id;
      oldH.gudang_id = input.gudang_id;
      oldH.termin_id = effectiveTerminId;
      oldH.tgl_jatuh_tempo = tglJatuhTempo;
      oldH.cara_bayar = input.cara_bayar;
      oldH.subtotal = subtotal;
      oldH.diskon_persen = input.diskon_persen;
      oldH.diskon_nominal = diskonNominal;
      oldH.ppn_persen = input.ppn_persen;
      oldH.ppn_nominal = ppnNominal;
      oldH.total = total;
      oldH.dibayar = dibayar;
      oldH.sisa_hutang = sisaHutang;
      oldH.status = input.status;
      oldH.keterangan = input.keterangan;

      trx.beliD = trx.beliD.filter((d) => d.beli_id !== id);
      for (let i = 0; i < resolved.length; i++) {
        const l = resolved[i];
        trx.beliD.push({
          id: nextId(trx.beliD),
          beli_id: id,
          no_urut: i + 1,
          ...l,
          ref_detail_id: l.ref_detail_id || null,
        });
      }

      if (input.status === 'POSTED') {
        applyPostingEffectsPembelianPreview(store, id, userId);
      }

      if (wasPosted) {
        for (const barangId of touchedOldItems) {
          const brg = m.barang.find((b) => b.id === barangId);
          const sg = m.stokGudang.find(
            (s) => s.barang_id === barangId && s.gudang_id === oldGudangId
          );
          const qtyNow = Number(sg?.qty || 0);
          if (brg && !brg.boleh_minus && qtyNow < 0) {
            throw new Error(
              `Stok "${brg.nama}" tidak mencukupi setelah perubahan pembelian (sisa ${qtyNow}).`
            );
          }
        }
      }

      saveStoreWithTrx(store);
    }
  );

  const list = await listPembelian();
  return list.find((x) => x.id === id)!;
}

export async function cancelPembelian(id: number, alasan: string, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM trx_beli_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Pembelian tidak ditemukan.');
        const h = hRes.rows[0];
        if (h.status === 'BATAL') throw new Error('Pembelian sudah dibatalkan.');
        await assertNotClosedPeriodPG(client, formatIsoDate(h.tanggal));

        if (h.status === 'POSTED') {
          const dRes = await client.query('SELECT * FROM trx_beli_d WHERE beli_id = $1', [id]);
          for (const d of dRes.rows) {
            await adjustStockPG(client, {
              tanggal: new Date().toISOString().slice(0, 10),
              barangId: Number(d.barang_id),
              gudangId: Number(h.gudang_id),
              deltaQtyDasar: -Number(d.qty_dasar),
              jenisTransaksi: 'BATAL_BELI',
              refId: id,
              noBukti: h.no_bukti,
              enforceStockLimit: false,
              keterangan: `Pembatalan ${h.no_bukti}: ${alasan}`,
              userId,
            });
          }
          await client.query(
            `UPDATE trx_kas_h SET status = 'BATAL', alasan_batal = $1, batal_by = $2, batal_at = NOW()
             WHERE no_bukti = $3`,
            [alasan, userId, `KM-RB-${h.no_bukti}`]
          );

          let lines = await getNetJournalLinesBySourcePG(client, id, [
            'PEMBELIAN',
            'KOREKSI_BELI',
          ]);
          if (lines.length === 0) {
            const coa = await resolveCoaMappingPG(client);
            const totalPersediaan = roundMoney(Number(h.total));
            const dibayar = Number(h.dibayar);
            const sisaHutang = Number(h.sisa_hutang);
            lines = [];
            if (dibayar > 0) lines.push({ coa_id: coa.kasId, debet: dibayar, kredit: 0 });
            if (sisaHutang > 0) lines.push({ coa_id: coa.hutangId, debet: sisaHutang, kredit: 0 });
            if (totalPersediaan > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalPersediaan });
          }
          await postJournalPG(client, {
            tanggal: new Date().toISOString().slice(0, 10),
            jenis_sumber: 'BATAL_BELI',
            ref_id: id,
            ref_no_bukti: h.no_bukti,
            keterangan: `Jurnal pembalik batal pembelian ${h.no_bukti}: ${alasan}`,
            user_id: userId,
            lines,
            prefix: 'JR',
          });
        }

        await client.query(
          `UPDATE trx_beli_h SET status='BATAL', sisa_hutang=0, alasan_batal=$1, batal_by=$2, batal_at=NOW(), updated_at=NOW()
           WHERE id=$3`,
          [alasan, userId, id]
        );
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const h = trx.beliH.find((x) => x.id === id);
      if (!h) throw new Error('Pembelian tidak ditemukan.');
      if (h.status === 'BATAL') throw new Error('Pembelian sudah dibatalkan.');
      assertNotClosedPeriodPreview(store, h.tanggal);

      if (h.status === 'POSTED') {
        const today = new Date().toISOString().slice(0, 10);
        for (const d of trx.beliD.filter((x) => x.beli_id === id)) {
          adjustStockPreview(store, {
            tanggal: today,
            barangId: d.barang_id,
            gudangId: h.gudang_id,
            deltaQtyDasar: -d.qty_dasar,
            jenisTransaksi: 'BATAL_BELI',
            refId: id,
            noBukti: h.no_bukti,
            enforceStockLimit: false,
            keterangan: `Pembatalan ${h.no_bukti}: ${alasan}`,
            userId,
          });
        }
        const linkedKas = trx.kasH.find((k) => k.no_bukti === `KM-RB-${h.no_bukti}`);
        if (linkedKas) {
          linkedKas.status = 'BATAL';
          linkedKas.alasan_batal = alasan;
        }
        let lines = getNetJournalLinesBySourcePreview(trx, id, ['PEMBELIAN', 'KOREKSI_BELI']);
        if (lines.length === 0) {
          const coa = resolveCoaMappingPreview(store);
          const totalPersediaan = roundMoney(h.total);
          lines = [];
          if (h.dibayar > 0) lines.push({ coa_id: coa.kasId, debet: h.dibayar, kredit: 0 });
          if (h.sisa_hutang > 0) lines.push({ coa_id: coa.hutangId, debet: h.sisa_hutang, kredit: 0 });
          if (totalPersediaan > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalPersediaan });
        }
        postJournalPreview(store, trx, {
          tanggal: today,
          jenis_sumber: 'BATAL_BELI',
          ref_id: id,
          ref_no_bukti: h.no_bukti,
          keterangan: `Jurnal pembalik batal pembelian ${h.no_bukti}: ${alasan}`,
          user_id: userId,
          lines,
          prefix: 'JR',
        });
      }
      h.status = 'BATAL';
      h.sisa_hutang = 0;
      h.alasan_batal = alasan;
      saveStoreWithTrx(store);
    }
  );
}

// ============================================================================
// RETUR PEMBELIAN
// ============================================================================

export async function listReturBeli(): Promise<ReturBeliRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT r.*, s.nama AS supplier_nama, g.nama AS gudang_nama, b.no_bukti AS ref_no_bukti
           FROM trx_retur_beli_h r
           LEFT JOIN mst_supplier s ON s.id = r.supplier_id
           LEFT JOIN mst_gudang g ON g.id = r.gudang_id
           LEFT JOIN trx_beli_h b ON b.id = r.beli_id
           ORDER BY r.id DESC LIMIT 150`
        ),
        pool.query(
          `SELECT d.*, br.kode AS barang_kode, br.nama AS barang_nama, st.kode AS satuan_kode
           FROM trx_retur_beli_d d
           JOIN mst_barang br ON br.id = d.barang_id
           JOIN mst_satuan st ON st.id = d.satuan_id
           ORDER BY d.retur_beli_id, d.no_urut`
        ),
      ]);
      const dMap = new Map<number, ReturBeliLineRecord[]>();
      for (const r of dRes.rows) {
        const rid = Number(r.retur_beli_id);
        const arr = dMap.get(rid) || [];
        arr.push({
          id: Number(r.id),
          retur_beli_id: rid,
          no_urut: Number(r.no_urut),
          barang_id: Number(r.barang_id),
          barang_kode: r.barang_kode,
          barang_nama: r.barang_nama,
          satuan_id: Number(r.satuan_id),
          satuan_kode: r.satuan_kode,
          faktor_konversi: Number(r.faktor_konversi),
          qty: Number(r.qty),
          qty_dasar: Number(r.qty_dasar),
          harga_satuan: Number(r.harga_satuan),
          subtotal: Number(r.subtotal),
        });
        dMap.set(rid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        beli_id: r.beli_id ? Number(r.beli_id) : null,
        ref_no_bukti: r.ref_no_bukti || '',
        supplier_id: Number(r.supplier_id),
        supplier_nama: r.supplier_nama || '',
        gudang_id: Number(r.gudang_id),
        gudang_nama: r.gudang_nama || '',
        total: Number(r.total),
        status: r.status,
        alasan_batal: r.alasan_batal || null,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        details: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const supMap = new Map(m.supplier.map((s) => [s.id, s.nama]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const bMap = new Map(trx.beliH.map((b) => [b.id, b.no_bukti]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));

      return [...trx.returBeliH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          supplier_nama: supMap.get(h.supplier_id) || '',
          gudang_nama: gdgMap.get(h.gudang_id) || '',
          ref_no_bukti: h.beli_id ? bMap.get(h.beli_id) || '' : '',
          details: trx.returBeliD
            .filter((d) => d.retur_beli_id === h.id)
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

export async function createReturBeli(
  input: {
    tanggal: string;
    beli_id: number | null;
    supplier_id: number;
    gudang_id: number;
    keterangan: string;
    items: ReturBeliLineInput[];
  },
  userId: number
): Promise<ReturBeliRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const noBukti = await nextNoBuktiPG(client, 'RB', tanggal);

        let total = 0;
        const resolved = [];
        for (const l of input.items) {
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id = $1 AND satuan_id = $2',
            [l.barang_id, l.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(l.qty * faktor);
          const sub = roundMoney(l.qty * l.harga_satuan);
          total = roundMoney(total + sub);
          resolved.push({ ...l, faktor_konversi: faktor, qty_dasar: qtyDasar, subtotal: sub });
        }

        const hRes = await client.query(
          `INSERT INTO trx_retur_beli_h (no_bukti, tanggal, beli_id, supplier_id, gudang_id, total, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,$6,'POSTED',$7,$8) RETURNING id`,
          [noBukti, tanggal, input.beli_id, input.supplier_id, input.gudang_id, total, input.keterangan, userId]
        );
        const returId = Number(hRes.rows[0].id);

        for (let i = 0; i < resolved.length; i++) {
          const l = resolved[i];
          await adjustStockPG(client, {
            tanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_id,
            deltaQtyDasar: -l.qty_dasar,
            jenisTransaksi: 'RETUR_BELI',
            refId: returId,
            noBukti,
            keterangan: `Retur Pembelian ${noBukti}`,
            userId,
          });
          await client.query(
            `INSERT INTO trx_retur_beli_d
              (retur_beli_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, subtotal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [returId, i + 1, l.barang_id, l.satuan_id, l.faktor_konversi, l.qty, l.qty_dasar, l.harga_satuan, l.subtotal]
          );
        }

        let debtReduced = 0;
        if (input.beli_id) {
          const bRes = await client.query('SELECT sisa_hutang FROM trx_beli_h WHERE id = $1 FOR UPDATE', [
            input.beli_id,
          ]);
          if (bRes.rowCount) {
            const sisa = Number(bRes.rows[0].sisa_hutang);
            debtReduced = Math.min(sisa, total);
            await client.query('UPDATE trx_beli_h SET sisa_hutang = $1 WHERE id = $2', [
              roundMoney(sisa - debtReduced),
              input.beli_id,
            ]);
          }
        }
        const cashReceived = roundMoney(total - debtReduced);

        const coa = await resolveCoaMappingPG(client);
        const lines = [];
        if (debtReduced > 0) lines.push({ coa_id: coa.hutangId, debet: debtReduced, kredit: 0 });
        if (cashReceived > 0) lines.push({ coa_id: coa.kasId, debet: cashReceived, kredit: 0 });
        if (total > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: total });
        await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'RETUR_BELI',
          ref_id: returId,
          ref_no_bukti: noBukti,
          keterangan: `Jurnal retur pembelian ${noBukti}`,
          user_id: userId,
          lines,
        });

        return returId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);

      const noBukti = nextNoBuktiPreview(trx, 'RB', tanggal);
      const returId = nextId(trx.returBeliH);
      let total = 0;
      const resolved = [];
      for (const l of input.items) {
        const satLink = m.barangSatuan.find((bs) => bs.barang_id === l.barang_id && bs.satuan_id === l.satuan_id);
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(l.qty * faktor);
        const sub = roundMoney(l.qty * l.harga_satuan);
        total = roundMoney(total + sub);
        resolved.push({ ...l, faktor_konversi: faktor, qty_dasar: qtyDasar, subtotal: sub });
      }

      trx.returBeliH.push({
        id: returId,
        no_bukti: noBukti,
        tanggal,
        beli_id: input.beli_id,
        supplier_id: input.supplier_id,
        gudang_id: input.gudang_id,
        total,
        status: 'POSTED',
        alasan_batal: null,
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      for (let i = 0; i < resolved.length; i++) {
        const l = resolved[i];
        adjustStockPreview(store, {
          tanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_id,
          deltaQtyDasar: -l.qty_dasar,
          jenisTransaksi: 'RETUR_BELI',
          refId: returId,
          noBukti,
          keterangan: `Retur Pembelian ${noBukti}`,
          userId,
        });
        trx.returBeliD.push({
          id: nextId(trx.returBeliD),
          retur_beli_id: returId,
          no_urut: i + 1,
          ...l,
        });
      }

      let debtReduced = 0;
      if (input.beli_id) {
        const b = trx.beliH.find((x) => x.id === input.beli_id);
        if (b && b.sisa_hutang > 0) {
          debtReduced = Math.min(b.sisa_hutang, total);
          b.sisa_hutang = roundMoney(b.sisa_hutang - debtReduced);
        }
      }
      const cashReceived = roundMoney(total - debtReduced);

      const coa = resolveCoaMappingPreview(store);
      const lines = [];
      if (debtReduced > 0) lines.push({ coa_id: coa.hutangId, debet: debtReduced, kredit: 0 });
      if (cashReceived > 0) lines.push({ coa_id: coa.kasId, debet: cashReceived, kredit: 0 });
      if (total > 0) lines.push({ coa_id: coa.persediaanId, debet: 0, kredit: total });
      postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'RETUR_BELI',
        ref_id: returId,
        ref_no_bukti: noBukti,
        keterangan: `Jurnal retur pembelian ${noBukti}`,
        user_id: userId,
        lines,
      });
      saveStoreWithTrx(store);
      return returId;
    }
  );

  const list = await listReturBeli();
  return list.find((x) => x.id === createdId)!;
}

// ============================================================================
// PEMBAYARAN HUTANG
// ============================================================================

export async function listHutangTerbuka(supplierId?: number) {
  return runTrxDb(
    async (pool) => {
      const res = await pool.query(
        `SELECT b.id, b.no_bukti, b.no_faktur_supplier, b.tanggal, b.tgl_jatuh_tempo, b.supplier_id, s.nama AS supplier_nama,
                b.total, b.dibayar, b.sisa_hutang
         FROM trx_beli_h b
         JOIN mst_supplier s ON s.id = b.supplier_id
         WHERE b.status = 'POSTED' AND b.sisa_hutang > 0
           AND ($1::bigint IS NULL OR b.supplier_id = $1)
         ORDER BY b.tgl_jatuh_tempo ASC, b.id ASC`,
        [supplierId ?? null]
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        no_faktur_supplier: r.no_faktur_supplier || '',
        tanggal: formatIsoDate(r.tanggal),
        tgl_jatuh_tempo: r.tgl_jatuh_tempo ? formatIsoDate(r.tgl_jatuh_tempo) : null,
        supplier_id: Number(r.supplier_id),
        supplier_nama: r.supplier_nama,
        total: Number(r.total),
        dibayar: Number(r.dibayar),
        sisa_hutang: Number(r.sisa_hutang),
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const supMap = new Map(store.master!.supplier.map((s) => [s.id, s.nama]));
      return trx.beliH
        .filter(
          (b) =>
            b.status === 'POSTED' &&
            b.sisa_hutang > 0 &&
            (!supplierId || b.supplier_id === supplierId)
        )
        .map((b) => ({
          id: b.id,
          no_bukti: b.no_bukti,
          no_faktur_supplier: b.no_faktur_supplier,
          tanggal: b.tanggal,
          tgl_jatuh_tempo: b.tgl_jatuh_tempo,
          supplier_id: b.supplier_id,
          supplier_nama: supMap.get(b.supplier_id) || '',
          total: b.total,
          dibayar: b.dibayar,
          sisa_hutang: b.sisa_hutang,
        }));
    }
  );
}

export async function listBayarHutang(): Promise<BayarHutangRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT p.*, s.nama AS supplier_nama, c.nama AS coa_kas_nama
           FROM trx_bayar_hutang_h p
           LEFT JOIN mst_supplier s ON s.id = p.supplier_id
           LEFT JOIN mst_coa c ON c.id = p.coa_kas_bank_id
           ORDER BY p.id DESC LIMIT 150`
        ),
        pool.query(
          `SELECT d.*, b.no_bukti AS no_faktur
           FROM trx_bayar_hutang_d d
           JOIN trx_beli_h b ON b.id = d.beli_id`
        ),
      ]);
      const dMap = new Map<number, BayarHutangRecord['alokasi']>();
      for (const r of dRes.rows) {
        const pid = Number(r.bayar_hutang_id);
        const arr = dMap.get(pid) || [];
        arr.push({
          id: Number(r.id),
          bayar_hutang_id: pid,
          beli_id: Number(r.beli_id),
          no_faktur: r.no_faktur,
          jumlah_bayar: Number(r.jumlah_bayar),
        });
        dMap.set(pid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        supplier_id: Number(r.supplier_id),
        supplier_nama: r.supplier_nama || '',
        coa_kas_bank_id: r.coa_kas_bank_id ? Number(r.coa_kas_bank_id) : null,
        coa_kas_nama: r.coa_kas_nama || '',
        total_bayar: Number(r.total_bayar),
        status: r.status,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        alokasi: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const supMap = new Map(m.supplier.map((s) => [s.id, s.nama]));
      const coaMap = new Map(m.coa.map((c) => [c.id, c.nama]));
      const bMap = new Map(trx.beliH.map((b) => [b.id, b.no_bukti]));
      return [...trx.bayarHutangH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          supplier_nama: supMap.get(h.supplier_id) || '',
          coa_kas_nama: h.coa_kas_bank_id ? coaMap.get(h.coa_kas_bank_id) || '' : '',
          alokasi: trx.bayarHutangD
            .filter((d) => d.bayar_hutang_id === h.id)
            .map((d) => ({ ...d, no_faktur: bMap.get(d.beli_id) })),
        }));
    }
  );
}

export async function createBayarHutang(
  input: {
    tanggal: string;
    supplier_id: number;
    coa_kas_bank_id: number | null;
    keterangan: string;
    alokasi: Array<{ beli_id: number; jumlah_bayar: number }>;
  },
  userId: number
): Promise<BayarHutangRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const coa = await resolveCoaMappingPG(client);
        const kasCoaId = input.coa_kas_bank_id || coa.kasId;
        const noBukti = await nextNoBuktiPG(client, 'PH', tanggal);
        const totalBayar = roundMoney(input.alokasi.reduce((s, a) => s + a.jumlah_bayar, 0));
        if (totalBayar <= 0) throw new Error('Total pembayaran hutang harus > 0.');

        const hRes = await client.query(
          `INSERT INTO trx_bayar_hutang_h (no_bukti, tanggal, supplier_id, coa_kas_bank_id, total_bayar, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,'POSTED',$6,$7) RETURNING id`,
          [noBukti, tanggal, input.supplier_id, kasCoaId, totalBayar, input.keterangan, userId]
        );
        const bhId = Number(hRes.rows[0].id);

        for (const al of input.alokasi) {
          const bRes = await client.query(
            'SELECT no_bukti, sisa_hutang, dibayar FROM trx_beli_h WHERE id = $1 FOR UPDATE',
            [al.beli_id]
          );
          if ((bRes.rowCount ?? 0) === 0) throw new Error('Faktur pembelian tidak ditemukan.');
          const b = bRes.rows[0];
          const sisa = Number(b.sisa_hutang);
          if (al.jumlah_bayar > sisa + 0.01) {
            throw new Error(`Pembayaran untuk ${b.no_bukti} melebihi sisa hutang (${sisa}).`);
          }
          const nextSisa = Math.max(0, roundMoney(sisa - al.jumlah_bayar));
          const nextDibayar = roundMoney(Number(b.dibayar) + al.jumlah_bayar);
          await client.query(
            'UPDATE trx_beli_h SET dibayar = $1, sisa_hutang = $2, updated_at = NOW() WHERE id = $3',
            [nextDibayar, nextSisa, al.beli_id]
          );
          await client.query(
            'INSERT INTO trx_bayar_hutang_d (bayar_hutang_id, beli_id, jumlah_bayar) VALUES ($1,$2,$3)',
            [bhId, al.beli_id, roundMoney(al.jumlah_bayar)]
          );
        }

        await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'BAYAR_HUTANG',
          ref_id: bhId,
          ref_no_bukti: noBukti,
          keterangan: `Pembayaran hutang ${noBukti}`,
          user_id: userId,
          lines: [
            { coa_id: coa.hutangId, debet: totalBayar, kredit: 0 },
            { coa_id: kasCoaId, debet: 0, kredit: totalBayar },
          ],
        });

        return bhId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      assertNotClosedPeriodPreview(store, tanggal);
      const coa = resolveCoaMappingPreview(store);
      const kasCoaId = input.coa_kas_bank_id || coa.kasId;
      const totalBayar = roundMoney(input.alokasi.reduce((s, a) => s + a.jumlah_bayar, 0));
      if (totalBayar <= 0) throw new Error('Total pembayaran hutang harus > 0.');

      const noBukti = nextNoBuktiPreview(trx, 'PH', tanggal);
      const bhId = nextId(trx.bayarHutangH);

      trx.bayarHutangH.push({
        id: bhId,
        no_bukti: noBukti,
        tanggal,
        supplier_id: input.supplier_id,
        coa_kas_bank_id: kasCoaId,
        total_bayar: totalBayar,
        status: 'POSTED',
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      for (const al of input.alokasi) {
        const b = trx.beliH.find((x) => x.id === al.beli_id);
        if (!b) throw new Error('Faktur pembelian tidak ditemukan.');
        if (al.jumlah_bayar > b.sisa_hutang + 0.01) {
          throw new Error(`Pembayaran untuk ${b.no_bukti} melebihi sisa hutang.`);
        }
        b.dibayar = roundMoney(b.dibayar + al.jumlah_bayar);
        b.sisa_hutang = Math.max(0, roundMoney(b.sisa_hutang - al.jumlah_bayar));
        trx.bayarHutangD.push({
          id: nextId(trx.bayarHutangD),
          bayar_hutang_id: bhId,
          beli_id: al.beli_id,
          jumlah_bayar: roundMoney(al.jumlah_bayar),
        });
      }

      postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'BAYAR_HUTANG',
        ref_id: bhId,
        ref_no_bukti: noBukti,
        keterangan: `Pembayaran hutang ${noBukti}`,
        user_id: userId,
        lines: [
          { coa_id: coa.hutangId, debet: totalBayar, kredit: 0 },
          { coa_id: kasCoaId, debet: 0, kredit: totalBayar },
        ],
      });
      saveStoreWithTrx(store);
      return bhId;
    }
  );

  const list = await listBayarHutang();
  return list.find((x) => x.id === createdId)!;
}
