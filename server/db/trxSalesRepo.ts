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
  resolveCoaMappingPG,
  resolveCoaMappingPreview,
  roundMoney,
  roundQty,
  runTrxDb,
  saveStoreWithTrx,
  withPgTransaction,
} from './trxCore.ts';
import type {
  JualLineInput,
  JualLineRecord,
  JualRecord,
  ReturJualLineInput,
  ReturJualLineRecord,
  ReturJualRecord,
  TerimaPiutangRecord,
} from './trxTypes.ts';

// ============================================================================
// PENJUALAN (TUNAI / KREDIT)
// ============================================================================

export async function listPenjualan(): Promise<JualRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT j.*, p.nama AS pelanggan_nama, k.nama AS sales_nama, g.nama AS gudang_nama, t.nama AS termin_nama
           FROM trx_jual_h j
           LEFT JOIN mst_pelanggan p ON p.id = j.pelanggan_id
           LEFT JOIN mst_karyawan k ON k.id = j.sales_id
           LEFT JOIN mst_gudang g ON g.id = j.gudang_id
           LEFT JOIN mst_termin t ON t.id = j.termin_id
           ORDER BY j.id DESC LIMIT 200`
        ),
        pool.query(
          `SELECT d.*, b.kode AS barang_kode, b.nama AS barang_nama, s.kode AS satuan_kode
           FROM trx_jual_d d
           JOIN mst_barang b ON b.id = d.barang_id
           JOIN mst_satuan s ON s.id = d.satuan_id
           ORDER BY d.jual_id, d.no_urut`
        ),
      ]);

      const detailsByJual = new Map<number, JualLineRecord[]>();
      for (const r of dRes.rows) {
        const jid = Number(r.jual_id);
        const arr = detailsByJual.get(jid) || [];
        arr.push({
          id: Number(r.id),
          jual_id: jid,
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
          diskon_persen: Number(r.diskon_persen),
          subtotal: Number(r.subtotal),
          hpp: Number(r.hpp),
          is_retur: Boolean(r.is_retur),
          ref_detail_id: r.ref_detail_id ? Number(r.ref_detail_id) : null,
        });
        detailsByJual.set(jid, arr);
      }

      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        pelanggan_id: Number(r.pelanggan_id),
        pelanggan_nama: r.pelanggan_nama || 'UMUM',
        sales_id: r.sales_id ? Number(r.sales_id) : null,
        sales_nama: r.sales_nama || '',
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
        kembalian: Number(r.kembalian),
        sisa_piutang: Number(r.sisa_piutang),
        status: r.status,
        alasan_batal: r.alasan_batal || null,
        keterangan: r.keterangan || '',
        user_id: r.user_id ? Number(r.user_id) : null,
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        details: detailsByJual.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const plgMap = new Map(m.pelanggan.map((p) => [p.id, p.nama]));
      const salesMap = new Map(m.karyawan.map((k) => [k.id, k.nama]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const trmMap = new Map(m.termin.map((t) => [t.id, t.nama]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));

      return [...trx.jualH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          pelanggan_nama: plgMap.get(h.pelanggan_id) || 'UMUM',
          sales_nama: h.sales_id ? salesMap.get(h.sales_id) || '' : '',
          gudang_nama: gdgMap.get(h.gudang_id) || '',
          termin_nama: h.termin_id ? trmMap.get(h.termin_id) || '' : '',
          details: trx.jualD
            .filter((d) => d.jual_id === h.id)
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

export async function listReferensiReturJual(pelangganId?: number, barangId?: number) {
  return runTrxDb(
    async (pool) => {
      const params: unknown[] = [];
      const conds = [`h.status != 'BATAL'`, `d.qty > 0`];
      if (pelangganId) {
        params.push(pelangganId);
        conds.push(`h.pelanggan_id = $${params.length}`);
      }
      if (barangId) {
        params.push(barangId);
        conds.push(`d.barang_id = $${params.length}`);
      }
      const res = await pool.query(
        `SELECT d.id AS detail_id, h.id AS faktur_id, h.no_bukti, h.tanggal,
                d.barang_id, b.kode AS barang_kode, b.nama AS barang_nama,
                d.satuan_id, s.kode AS satuan_kode, d.qty, d.harga_satuan, d.hpp
         FROM trx_jual_d d
         JOIN trx_jual_h h ON h.id = d.jual_id
         JOIN mst_barang b ON b.id = d.barang_id
         JOIN mst_satuan s ON s.id = d.satuan_id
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
        hpp: Number(r.hpp),
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s]));
      const hMap = new Map(trx.jualH.map((h) => [h.id, h]));
      return trx.jualD
        .filter((d) => {
          if (d.qty <= 0) return false;
          const h = hMap.get(d.jual_id);
          if (!h || h.status === 'BATAL') return false;
          if (pelangganId && h.pelanggan_id !== pelangganId) return false;
          if (barangId && d.barang_id !== barangId) return false;
          return true;
        })
        .sort((a, b) => b.jual_id - a.jual_id)
        .slice(0, 50)
        .map((d) => {
          const h = hMap.get(d.jual_id)!;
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
            hpp: d.hpp,
          };
        });
    }
  );
}

export interface CreatePenjualanInput {
  tanggal: string;
  pelanggan_id: number;
  sales_id: number | null;
  gudang_id: number;
  termin_id: number | null;
  cara_bayar: 'TUNAI' | 'KREDIT';
  diskon_persen: number;
  ppn_persen: number;
  dibayar: number;
  keterangan: string;
  items: JualLineInput[];
}

export async function createPenjualan(
  input: CreatePenjualanInput,
  userId: number
): Promise<JualRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);

        // Compute header due date & check credit limit if KREDIT
        const plgRes = await client.query(
          'SELECT id, nama, limit_kredit, termin_id FROM mst_pelanggan WHERE id = $1',
          [input.pelanggan_id]
        );
        if ((plgRes.rowCount ?? 0) === 0) throw new Error('Pelanggan tidak ditemukan.');
        const plg = plgRes.rows[0];

        const effectiveTerminId = input.termin_id || (plg.termin_id ? Number(plg.termin_id) : null);
        let jumlahHari = 0;
        if (effectiveTerminId) {
          const trmRes = await client.query('SELECT jumlah_hari FROM mst_termin WHERE id = $1', [
            effectiveTerminId,
          ]);
          jumlahHari = Number(trmRes.rows[0]?.jumlah_hari || 0);
        }
        const tglJatuhTempo = input.cara_bayar === 'KREDIT' ? addDaysIso(tanggal, jumlahHari) : tanggal;

        // Resolve conversion factors and compute line totals
        const resolvedLines: Array<
          JualLineInput & { faktor_konversi: number; qty_dasar: number; subtotal: number; is_retur: boolean }
        > = [];
        let subtotal = 0;
        let salesSub = 0;
        let returAbsSub = 0;

        for (const line of input.items) {
          if (!Number.isFinite(line.qty) || line.qty === 0) {
            throw new Error('Qty barang tidak boleh 0.');
          }
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id = $1 AND satuan_id = $2',
            [line.barang_id, line.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(line.qty * faktor);
          const lineSub = roundMoney(line.qty * line.harga_satuan * (1 - line.diskon_persen / 100));
          subtotal = roundMoney(subtotal + lineSub);
          if (lineSub >= 0) salesSub = roundMoney(salesSub + lineSub);
          else returAbsSub = roundMoney(returAbsSub + Math.abs(lineSub));
          resolvedLines.push({
            ...line,
            faktor_konversi: faktor,
            qty_dasar: qtyDasar,
            subtotal: lineSub,
            is_retur: line.qty < 0,
          });
        }

        const headerFactor = 1 - input.diskon_persen / 100;
        const salesDpp = roundMoney(salesSub * headerFactor);
        const returDpp = roundMoney(returAbsSub * headerFactor);
        const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
        const dpp = roundMoney(subtotal - diskonNominal);
        const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
        const total = roundMoney(dpp + ppnNominal);

        let dibayar = roundMoney(input.dibayar);
        let kembalian = 0;
        let sisaPiutang = 0;
        let status: 'LUNAS' | 'BELUM_LUNAS' = 'LUNAS';

        if (total >= 0) {
          if (input.cara_bayar === 'TUNAI') {
            if (dibayar < total) {
              throw new Error(`Pembayaran tunai (${dibayar}) kurang dari total faktur (${total}).`);
            }
            kembalian = roundMoney(dibayar - total);
            dibayar = total;
            sisaPiutang = 0;
            status = 'LUNAS';
          } else {
            if (dibayar < 0) {
              throw new Error('Pembayaran uang muka tidak boleh negatif untuk faktur positif.');
            }
            if (dibayar > total) {
              kembalian = roundMoney(dibayar - total);
              dibayar = total;
            }
            sisaPiutang = roundMoney(total - dibayar);
            status = sisaPiutang <= 0 ? 'LUNAS' : 'BELUM_LUNAS';

            const limit = Number(plg.limit_kredit || 0);
            if (limit > 0 && sisaPiutang > 0) {
              const outRes = await client.query(
                `SELECT COALESCE(SUM(sisa_piutang), 0) AS total_piutang
                 FROM trx_jual_h WHERE pelanggan_id = $1 AND status = 'BELUM_LUNAS'`,
                [input.pelanggan_id]
              );
              const currentDebt = Number(outRes.rows[0]?.total_piutang || 0);
              if (currentDebt + sisaPiutang > limit) {
                throw new Error(
                  `Limit kredit pelanggan "${plg.nama}" terlampaui (limit Rp ${limit.toLocaleString('id-ID')}, piutang berjalan + faktur ini Rp ${(currentDebt + sisaPiutang).toLocaleString('id-ID')}).`
                );
              }
            }
          }
        } else {
          // Net total < 0 (retur melebihi penjualan)
          const absTotal = Math.abs(total);
          if (input.cara_bayar === 'TUNAI') {
            dibayar = total;
            kembalian = 0;
            sisaPiutang = 0;
            status = 'LUNAS';
          } else {
            dibayar = 0;
            kembalian = 0;
            status = 'LUNAS';
            let remaining = absTotal;
            const openRes = await client.query(
              `SELECT id, sisa_piutang FROM trx_jual_h
               WHERE pelanggan_id = $1 AND status = 'BELUM_LUNAS' AND sisa_piutang > 0
               ORDER BY tanggal ASC, id ASC FOR UPDATE`,
              [input.pelanggan_id]
            );
            for (const row of openRes.rows) {
              if (remaining <= 0) break;
              const openAmt = Number(row.sisa_piutang);
              const applied = Math.min(openAmt, remaining);
              const nextSisa = roundMoney(openAmt - applied);
              await client.query(
                `UPDATE trx_jual_h SET sisa_piutang = $1, status = $2, updated_at = NOW() WHERE id = $3`,
                [nextSisa, nextSisa <= 0 ? 'LUNAS' : 'BELUM_LUNAS', Number(row.id)]
              );
              remaining = roundMoney(remaining - applied);
            }
            sisaPiutang = remaining > 0 ? -remaining : 0;
          }
        }

        const noBukti = await nextNoBuktiPG(client, 'PJ', tanggal);
        const hRes = await client.query(
          `INSERT INTO trx_jual_h
            (no_bukti, tanggal, pelanggan_id, sales_id, gudang_id, termin_id, tgl_jatuh_tempo, cara_bayar,
             subtotal, diskon_persen, diskon_nominal, ppn_persen, ppn_nominal, total, dibayar, kembalian,
             sisa_piutang, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
           RETURNING id`,
          [
            noBukti,
            tanggal,
            input.pelanggan_id,
            input.sales_id,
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
            kembalian,
            sisaPiutang,
            status,
            input.keterangan,
            userId,
          ]
        );
        const jualId = Number(hRes.rows[0].id);

        let totalHpp = 0;
        for (let i = 0; i < resolvedLines.length; i++) {
          const l = resolvedLines[i];
          let hppOverride: number | undefined;
          if (l.is_retur && l.ref_detail_id) {
            const refRes = await client.query('SELECT hpp FROM trx_jual_d WHERE id = $1', [l.ref_detail_id]);
            if (refRes.rows[0]) {
              hppOverride = Number(refRes.rows[0].hpp);
            }
          }

          const adj = await adjustStockPG(client, {
            tanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_id,
            deltaQtyDasar: -l.qty_dasar,
            jenisTransaksi: l.is_retur ? 'RETUR_JUAL' : 'PENJUALAN',
            refId: jualId,
            noBukti,
            hppOverride,
            enforceStockLimit: !l.is_retur,
            keterangan: l.is_retur ? `Retur Penjualan ${noBukti}` : `Penjualan ${noBukti}`,
            userId,
          });
          const lineHpp = roundMoney(adj.hppSatuan * l.qty_dasar);
          totalHpp = roundMoney(totalHpp + lineHpp);

          await client.query(
            `INSERT INTO trx_jual_d
              (jual_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, diskon_persen, subtotal, hpp, is_retur, ref_detail_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              jualId,
              i + 1,
              l.barang_id,
              l.satuan_id,
              l.faktor_konversi,
              l.qty,
              l.qty_dasar,
              l.harga_satuan,
              l.diskon_persen,
              l.subtotal,
              adj.hppSatuan,
              l.is_retur,
              l.ref_detail_id || null,
            ]
          );
        }

        // Auto double-entry journal
        const coa = await resolveCoaMappingPG(client);
        const journalLines = [];
        if (dibayar > 0) {
          journalLines.push({ coa_id: coa.kasId, debet: dibayar, kredit: 0, keterangan: `Kas Penjualan ${noBukti}` });
        } else if (dibayar < 0) {
          journalLines.push({ coa_id: coa.kasId, debet: 0, kredit: Math.abs(dibayar), keterangan: `Pengembalian Tunai ${noBukti}` });
        }
        if (total >= 0 && sisaPiutang > 0) {
          journalLines.push({ coa_id: coa.piutangId, debet: sisaPiutang, kredit: 0, keterangan: `Piutang ${noBukti}` });
        } else if (total < 0 && input.cara_bayar === 'KREDIT') {
          journalLines.push({ coa_id: coa.piutangId, debet: 0, kredit: Math.abs(total), keterangan: `Pengurangan Piutang Retur ${noBukti}` });
        }
        if (salesDpp > 0) {
          journalLines.push({ coa_id: coa.penjualanId, debet: 0, kredit: salesDpp, keterangan: `Pendapatan ${noBukti}` });
        }
        if (returDpp > 0) {
          journalLines.push({ coa_id: coa.returJualId, debet: returDpp, kredit: 0, keterangan: `Retur Penjualan ${noBukti}` });
        }
        if (ppnNominal > 0) {
          journalLines.push({ coa_id: coa.ppnKeluaranId, debet: 0, kredit: ppnNominal, keterangan: `PPN Keluaran ${noBukti}` });
        } else if (ppnNominal < 0) {
          journalLines.push({ coa_id: coa.ppnKeluaranId, debet: Math.abs(ppnNominal), kredit: 0, keterangan: `Pembalik PPN Retur ${noBukti}` });
        }
        if (totalHpp > 0) {
          journalLines.push({ coa_id: coa.hppId, debet: totalHpp, kredit: 0, keterangan: `HPP ${noBukti}` });
          journalLines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalHpp, keterangan: `Persediaan Keluar ${noBukti}` });
        } else if (totalHpp < 0) {
          journalLines.push({ coa_id: coa.persediaanId, debet: Math.abs(totalHpp), kredit: 0, keterangan: `Persediaan Masuk Retur ${noBukti}` });
          journalLines.push({ coa_id: coa.hppId, debet: 0, kredit: Math.abs(totalHpp), keterangan: `Pembalik HPP Retur ${noBukti}` });
        }
        await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'PENJUALAN',
          ref_id: jualId,
          ref_no_bukti: noBukti,
          keterangan: `Jurnal otomatis penjualan ${noBukti}`,
          user_id: userId,
          lines: journalLines,
        });

        if (total < 0 && input.cara_bayar === 'TUNAI') {
          await client.query(
            `INSERT INTO trx_kas_h (no_bukti, tanggal, jenis, coa_kas_id, coa_lawan_id, nominal, status, keterangan, user_id)
             VALUES ($1,$2,'KELUAR',$3,$4,$5,'POSTED',$6,$7)`,
            [`KK-RJ-${noBukti}`, tanggal, coa.kasId, coa.returJualId, Math.abs(total), `Pengembalian tunai retur penjualan ${noBukti}`, userId]
          );
        }

        return jualId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);

      const plg = m.pelanggan.find((p) => p.id === input.pelanggan_id);
      if (!plg) throw new Error('Pelanggan tidak ditemukan.');

      const effectiveTerminId = input.termin_id || plg.termin_id || null;
      const trm = m.termin.find((t) => t.id === effectiveTerminId);
      const tglJatuhTempo =
        input.cara_bayar === 'KREDIT' ? addDaysIso(tanggal, trm?.jumlah_hari ?? 0) : tanggal;

      const resolvedLines: Array<
        JualLineInput & { faktor_konversi: number; qty_dasar: number; subtotal: number; is_retur: boolean }
      > = [];
      let subtotal = 0;
      let salesSub = 0;
      let returAbsSub = 0;

      for (const line of input.items) {
        if (!Number.isFinite(line.qty) || line.qty === 0) {
          throw new Error('Qty barang tidak boleh 0.');
        }
        const satLink = m.barangSatuan.find(
          (bs) => bs.barang_id === line.barang_id && bs.satuan_id === line.satuan_id
        );
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(line.qty * faktor);
        const lineSub = roundMoney(line.qty * line.harga_satuan * (1 - line.diskon_persen / 100));
        subtotal = roundMoney(subtotal + lineSub);
        if (lineSub >= 0) salesSub = roundMoney(salesSub + lineSub);
        else returAbsSub = roundMoney(returAbsSub + Math.abs(lineSub));
        resolvedLines.push({
          ...line,
          faktor_konversi: faktor,
          qty_dasar: qtyDasar,
          subtotal: lineSub,
          is_retur: line.qty < 0,
        });
      }

      const headerFactor = 1 - input.diskon_persen / 100;
      const salesDpp = roundMoney(salesSub * headerFactor);
      const returDpp = roundMoney(returAbsSub * headerFactor);
      const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
      const dpp = roundMoney(subtotal - diskonNominal);
      const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
      const total = roundMoney(dpp + ppnNominal);

      let dibayar = roundMoney(input.dibayar);
      let kembalian = 0;
      let sisaPiutang = 0;
      let status: 'LUNAS' | 'BELUM_LUNAS' = 'LUNAS';

      if (total >= 0) {
        if (input.cara_bayar === 'TUNAI') {
          if (dibayar < total) {
            throw new Error(`Pembayaran tunai (${dibayar}) kurang dari total faktur (${total}).`);
          }
          kembalian = roundMoney(dibayar - total);
          dibayar = total;
        } else {
          if (dibayar < 0) {
            throw new Error('Pembayaran uang muka tidak boleh negatif untuk faktur positif.');
          }
          if (dibayar > total) {
            kembalian = roundMoney(dibayar - total);
            dibayar = total;
          }
          sisaPiutang = roundMoney(total - dibayar);
          status = sisaPiutang <= 0 ? 'LUNAS' : 'BELUM_LUNAS';

          if (plg.limit_kredit > 0 && sisaPiutang > 0) {
            const currentDebt = trx.jualH
              .filter((j) => j.pelanggan_id === plg.id && j.status === 'BELUM_LUNAS')
              .reduce((acc, j) => acc + Number(j.sisa_piutang), 0);
            if (currentDebt + sisaPiutang > plg.limit_kredit) {
              throw new Error(`Limit kredit pelanggan "${plg.nama}" terlampaui.`);
            }
          }
        }
      } else {
        const absTotal = Math.abs(total);
        if (input.cara_bayar === 'TUNAI') {
          dibayar = total;
          kembalian = 0;
          sisaPiutang = 0;
          status = 'LUNAS';
        } else {
          dibayar = 0;
          kembalian = 0;
          status = 'LUNAS';
          let remaining = absTotal;
          const openList = trx.jualH
            .filter((j) => j.pelanggan_id === plg.id && j.status === 'BELUM_LUNAS' && j.sisa_piutang > 0)
            .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id - b.id);
          for (const row of openList) {
            if (remaining <= 0) break;
            const applied = Math.min(row.sisa_piutang, remaining);
            row.sisa_piutang = roundMoney(row.sisa_piutang - applied);
            if (row.sisa_piutang <= 0) row.status = 'LUNAS';
            remaining = roundMoney(remaining - applied);
          }
          sisaPiutang = remaining > 0 ? -remaining : 0;
        }
      }

      const noBukti = nextNoBuktiPreview(trx, 'PJ', tanggal);
      const jualId = nextId(trx.jualH);

      trx.jualH.push({
        id: jualId,
        no_bukti: noBukti,
        tanggal,
        pelanggan_id: input.pelanggan_id,
        sales_id: input.sales_id,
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
        kembalian,
        sisa_piutang: sisaPiutang,
        status,
        alasan_batal: null,
        keterangan: input.keterangan,
        user_id: userId,
        created_at: new Date().toISOString(),
      });

      let totalHpp = 0;
      for (let i = 0; i < resolvedLines.length; i++) {
        const l = resolvedLines[i];
        let hppOverride: number | undefined;
        if (l.is_retur && l.ref_detail_id) {
          const refRow = trx.jualD.find((d) => d.id === l.ref_detail_id);
          if (refRow) hppOverride = Number(refRow.hpp);
        }
        const adj = adjustStockPreview(store, {
          tanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_id,
          deltaQtyDasar: -l.qty_dasar,
          jenisTransaksi: l.is_retur ? 'RETUR_JUAL' : 'PENJUALAN',
          refId: jualId,
          noBukti,
          hppOverride,
          enforceStockLimit: !l.is_retur,
          keterangan: l.is_retur ? `Retur Penjualan ${noBukti}` : `Penjualan ${noBukti}`,
          userId,
        });
        totalHpp = roundMoney(totalHpp + adj.hppSatuan * l.qty_dasar);
        trx.jualD.push({
          id: nextId(trx.jualD),
          jual_id: jualId,
          no_urut: i + 1,
          barang_id: l.barang_id,
          satuan_id: l.satuan_id,
          faktor_konversi: l.faktor_konversi,
          qty: l.qty,
          qty_dasar: l.qty_dasar,
          harga_satuan: l.harga_satuan,
          diskon_persen: l.diskon_persen,
          subtotal: l.subtotal,
          hpp: adj.hppSatuan,
          is_retur: l.is_retur,
          ref_detail_id: l.ref_detail_id || null,
        });
      }

      const coa = resolveCoaMappingPreview(store);
      const journalLines = [];
      if (dibayar > 0) journalLines.push({ coa_id: coa.kasId, debet: dibayar, kredit: 0 });
      else if (dibayar < 0) journalLines.push({ coa_id: coa.kasId, debet: 0, kredit: Math.abs(dibayar) });
      if (total >= 0 && sisaPiutang > 0) journalLines.push({ coa_id: coa.piutangId, debet: sisaPiutang, kredit: 0 });
      else if (total < 0 && input.cara_bayar === 'KREDIT') journalLines.push({ coa_id: coa.piutangId, debet: 0, kredit: Math.abs(total) });
      if (salesDpp > 0) journalLines.push({ coa_id: coa.penjualanId, debet: 0, kredit: salesDpp });
      if (returDpp > 0) journalLines.push({ coa_id: coa.returJualId, debet: returDpp, kredit: 0 });
      if (ppnNominal > 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: 0, kredit: ppnNominal });
      else if (ppnNominal < 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: Math.abs(ppnNominal), kredit: 0 });
      if (totalHpp > 0) {
        journalLines.push({ coa_id: coa.hppId, debet: totalHpp, kredit: 0 });
        journalLines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalHpp });
      } else if (totalHpp < 0) {
        journalLines.push({ coa_id: coa.persediaanId, debet: Math.abs(totalHpp), kredit: 0 });
        journalLines.push({ coa_id: coa.hppId, debet: 0, kredit: Math.abs(totalHpp) });
      }
      postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'PENJUALAN',
        ref_id: jualId,
        ref_no_bukti: noBukti,
        keterangan: `Jurnal otomatis penjualan ${noBukti}`,
        user_id: userId,
        lines: journalLines,
      });

      if (total < 0 && input.cara_bayar === 'TUNAI') {
        trx.kasH.push({
          id: nextId(trx.kasH),
          no_bukti: `KK-RJ-${noBukti}`,
          tanggal,
          jenis: 'KELUAR',
          coa_kas_id: coa.kasId,
          coa_lawan_id: coa.returJualId,
          nominal: Math.abs(total),
          status: 'POSTED',
          alasan_batal: null,
          keterangan: `Pengembalian tunai retur penjualan ${noBukti}`,
          created_at: new Date().toISOString(),
        });
      }

      saveStoreWithTrx(store);
      return jualId;
    }
  );

  const list = await listPenjualan();
  return list.find((x) => x.id === createdId)!;
}

export async function updatePenjualan(
  id: number,
  input: CreatePenjualanInput,
  userId: number
): Promise<JualRecord> {
  const newTanggal = formatIsoDate(input.tanggal);

  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const oldHRes = await client.query('SELECT * FROM trx_jual_h WHERE id = $1 FOR UPDATE', [id]);
        if ((oldHRes.rowCount ?? 0) === 0) throw new Error('Faktur penjualan tidak ditemukan.');
        const oldH = oldHRes.rows[0];
        if (oldH.status === 'BATAL') {
          throw new Error('Faktur penjualan yang sudah dibatalkan tidak dapat diubah.');
        }

        const oldTanggal = formatIsoDate(oldH.tanggal);
        await assertNotClosedPeriodPG(client, oldTanggal);
        if (newTanggal !== oldTanggal) {
          await assertNotClosedPeriodPG(client, newTanggal);
        }

        if (Number(oldH.total) < 0 && oldH.cara_bayar === 'KREDIT') {
          throw new Error(
            'Faktur kredit bernilai retur bersih negatif tidak dapat diubah langsung; silakan batalkan dan input ulang.'
          );
        }

        const payRes = await client.query(
          `SELECT 1 FROM trx_terima_piutang_d d
           JOIN trx_terima_piutang_h h ON h.id = d.terima_piutang_id
           WHERE d.jual_id = $1 AND h.status != 'BATAL' LIMIT 1`,
          [id]
        );
        if ((payRes.rowCount ?? 0) > 0) {
          throw new Error(
            'Faktur sudah memiliki penerimaan piutang aktif sehingga tidak dapat diubah. Batalkan pelunasan terlebih dahulu jika perlu.'
          );
        }

        const retRes = await client.query(
          `SELECT 1 FROM trx_retur_jual_h WHERE jual_id = $1 AND status != 'BATAL' LIMIT 1`,
          [id]
        );
        if ((retRes.rowCount ?? 0) > 0) {
          throw new Error(
            'Faktur sudah memiliki retur penjualan aktif sehingga tidak dapat diubah langsung.'
          );
        }

        const oldDRes = await client.query(
          'SELECT * FROM trx_jual_d WHERE jual_id = $1 ORDER BY no_urut',
          [id]
        );
        const oldDetailIds = oldDRes.rows.map((r) => Number(r.id));
        if (oldDetailIds.length > 0) {
          const refChildRes = await client.query(
            `SELECT 1 FROM trx_jual_d d
             JOIN trx_jual_h h ON h.id = d.jual_id
             WHERE d.ref_detail_id = ANY($1::bigint[]) AND h.id != $2 AND h.status != 'BATAL' LIMIT 1`,
            [oldDetailIds, id]
          );
          if ((refChildRes.rowCount ?? 0) > 0) {
            throw new Error(
              'Item pada faktur ini sedang dijadikan referensi retur oleh faktur lain sehingga tidak dapat diubah.'
            );
          }
        }

        // Validate new customer & lines before reversing
        const plgRes = await client.query(
          'SELECT id, nama, limit_kredit, termin_id FROM mst_pelanggan WHERE id = $1',
          [input.pelanggan_id]
        );
        if ((plgRes.rowCount ?? 0) === 0) throw new Error('Pelanggan tidak ditemukan.');
        const plg = plgRes.rows[0];

        const effectiveTerminId = input.termin_id || (plg.termin_id ? Number(plg.termin_id) : null);
        let jumlahHari = 0;
        if (effectiveTerminId) {
          const trmRes = await client.query('SELECT jumlah_hari FROM mst_termin WHERE id = $1', [
            effectiveTerminId,
          ]);
          jumlahHari = Number(trmRes.rows[0]?.jumlah_hari || 0);
        }
        const tglJatuhTempo =
          input.cara_bayar === 'KREDIT' ? addDaysIso(newTanggal, jumlahHari) : newTanggal;

        const resolvedLines: Array<
          JualLineInput & {
            faktor_konversi: number;
            qty_dasar: number;
            subtotal: number;
            is_retur: boolean;
          }
        > = [];
        let subtotal = 0;
        let salesSub = 0;
        let returAbsSub = 0;

        for (const line of input.items) {
          if (!Number.isFinite(line.qty) || line.qty === 0) {
            throw new Error('Qty barang tidak boleh 0.');
          }
          const satRes = await client.query(
            'SELECT faktor_konversi FROM mst_barang_satuan WHERE barang_id = $1 AND satuan_id = $2',
            [line.barang_id, line.satuan_id]
          );
          const faktor = satRes.rowCount ? Number(satRes.rows[0].faktor_konversi) : 1;
          const qtyDasar = roundQty(line.qty * faktor);
          const lineSub = roundMoney(line.qty * line.harga_satuan * (1 - line.diskon_persen / 100));
          subtotal = roundMoney(subtotal + lineSub);
          if (lineSub >= 0) salesSub = roundMoney(salesSub + lineSub);
          else returAbsSub = roundMoney(returAbsSub + Math.abs(lineSub));
          resolvedLines.push({
            ...line,
            faktor_konversi: faktor,
            qty_dasar: qtyDasar,
            subtotal: lineSub,
            is_retur: line.qty < 0,
          });
        }

        const headerFactor = 1 - input.diskon_persen / 100;
        const salesDpp = roundMoney(salesSub * headerFactor);
        const returDpp = roundMoney(returAbsSub * headerFactor);
        const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
        const dpp = roundMoney(subtotal - diskonNominal);
        const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
        const total = roundMoney(dpp + ppnNominal);

        let dibayar = roundMoney(input.dibayar);
        let kembalian = 0;
        let sisaPiutang = 0;
        let status: 'LUNAS' | 'BELUM_LUNAS' = 'LUNAS';

        if (total >= 0) {
          if (input.cara_bayar === 'TUNAI') {
            if (dibayar < total) {
              throw new Error(`Pembayaran tunai (${dibayar}) kurang dari total faktur (${total}).`);
            }
            kembalian = roundMoney(dibayar - total);
            dibayar = total;
            sisaPiutang = 0;
            status = 'LUNAS';
          } else {
            if (dibayar < 0) {
              throw new Error('Pembayaran uang muka tidak boleh negatif untuk faktur positif.');
            }
            if (dibayar > total) {
              kembalian = roundMoney(dibayar - total);
              dibayar = total;
            }
            sisaPiutang = roundMoney(total - dibayar);
            status = sisaPiutang <= 0 ? 'LUNAS' : 'BELUM_LUNAS';

            const limit = Number(plg.limit_kredit || 0);
            if (limit > 0 && sisaPiutang > 0) {
              const outRes = await client.query(
                `SELECT COALESCE(SUM(sisa_piutang), 0) AS total_piutang
                 FROM trx_jual_h WHERE pelanggan_id = $1 AND id != $2 AND status = 'BELUM_LUNAS'`,
                [input.pelanggan_id, id]
              );
              const currentDebt = Number(outRes.rows[0]?.total_piutang || 0);
              if (currentDebt + sisaPiutang > limit) {
                throw new Error(
                  `Limit kredit pelanggan "${plg.nama}" terlampaui (limit Rp ${limit.toLocaleString('id-ID')}, piutang berjalan + faktur ini Rp ${(currentDebt + sisaPiutang).toLocaleString('id-ID')}).`
                );
              }
            }
          }
        } else {
          const absTotal = Math.abs(total);
          if (input.cara_bayar === 'TUNAI') {
            dibayar = total;
            kembalian = 0;
            sisaPiutang = 0;
            status = 'LUNAS';
          } else {
            dibayar = 0;
            kembalian = 0;
            status = 'LUNAS';
            let remaining = absTotal;
            const openRes = await client.query(
              `SELECT id, sisa_piutang FROM trx_jual_h
               WHERE pelanggan_id = $1 AND id != $2 AND status = 'BELUM_LUNAS' AND sisa_piutang > 0
               ORDER BY tanggal ASC, id ASC FOR UPDATE`,
              [input.pelanggan_id, id]
            );
            for (const row of openRes.rows) {
              if (remaining <= 0) break;
              const openAmt = Number(row.sisa_piutang);
              const applied = Math.min(openAmt, remaining);
              const nextSisa = roundMoney(openAmt - applied);
              await client.query(
                `UPDATE trx_jual_h SET sisa_piutang = $1, status = $2, updated_at = NOW() WHERE id = $3`,
                [nextSisa, nextSisa <= 0 ? 'LUNAS' : 'BELUM_LUNAS', Number(row.id)]
              );
              remaining = roundMoney(remaining - applied);
            }
            sisaPiutang = remaining > 0 ? -remaining : 0;
          }
        }

        const noBukti = String(oldH.no_bukti);
        const editDate = new Date().toISOString().slice(0, 10);

        // 1) Reverse old stock movements
        for (const d of oldDRes.rows) {
          const oldQtyDasar = Number(d.qty_dasar);
          const oldHpp = Number(d.hpp);
          await adjustStockPG(client, {
            tanggal: editDate,
            barangId: Number(d.barang_id),
            gudangId: Number(oldH.gudang_id),
            deltaQtyDasar: oldQtyDasar,
            jenisTransaksi: 'KOREKSI_JUAL',
            refId: id,
            noBukti,
            hppOverride: oldHpp,
            enforceStockLimit: false,
            keterangan: `Koreksi ubah penjualan ${noBukti}`,
            userId,
          });
        }

        // 2) Cancel old linked cash refund if any
        await client.query(
          `UPDATE trx_kas_h SET status = 'BATAL', alasan_batal = $1, batal_by = $2, batal_at = NOW()
           WHERE no_bukti = $3 AND status = 'POSTED'`,
          [`Diubah oleh administrator (${noBukti})`, userId, `KK-RJ-${noBukti}`]
        );

        // 3) Reverse active net journal entries for this invoice
        const revLines = await getNetJournalLinesBySourcePG(client, id, [
          'PENJUALAN',
          'KOREKSI_JUAL',
        ]);
        if (revLines.length > 0) {
          await postJournalPG(client, {
            tanggal: editDate,
            jenis_sumber: 'KOREKSI_JUAL',
            ref_id: id,
            ref_no_bukti: noBukti,
            keterangan: `Jurnal pembalik ubah penjualan ${noBukti}`,
            user_id: userId,
            lines: revLines,
            prefix: 'JK',
          });
        }

        // 4) Update header and replace detail lines
        await client.query(
          `UPDATE trx_jual_h
           SET tanggal = $1, pelanggan_id = $2, sales_id = $3, gudang_id = $4, termin_id = $5,
               tgl_jatuh_tempo = $6, cara_bayar = $7, subtotal = $8, diskon_persen = $9,
               diskon_nominal = $10, ppn_persen = $11, ppn_nominal = $12, total = $13,
               dibayar = $14, kembalian = $15, sisa_piutang = $16, status = $17,
               keterangan = $18, updated_by = $19, updated_at = NOW()
           WHERE id = $20`,
          [
            newTanggal,
            input.pelanggan_id,
            input.sales_id,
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
            kembalian,
            sisaPiutang,
            status,
            input.keterangan,
            userId,
            id,
          ]
        );

        await client.query('DELETE FROM trx_jual_d WHERE jual_id = $1', [id]);

        // 5) Apply new stock deductions & insert new details
        let totalHpp = 0;
        for (let i = 0; i < resolvedLines.length; i++) {
          const l = resolvedLines[i];
          let hppOverride: number | undefined;
          if (l.is_retur && l.ref_detail_id) {
            const refRes = await client.query('SELECT hpp FROM trx_jual_d WHERE id = $1', [
              l.ref_detail_id,
            ]);
            if (refRes.rows[0]) {
              hppOverride = Number(refRes.rows[0].hpp);
            }
          }

          const adj = await adjustStockPG(client, {
            tanggal: newTanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_id,
            deltaQtyDasar: -l.qty_dasar,
            jenisTransaksi: l.is_retur ? 'RETUR_JUAL' : 'PENJUALAN',
            refId: id,
            noBukti,
            hppOverride,
            enforceStockLimit: !l.is_retur,
            keterangan: l.is_retur
              ? `Retur Penjualan (ubah) ${noBukti}`
              : `Penjualan (ubah) ${noBukti}`,
            userId,
          });
          totalHpp = roundMoney(totalHpp + adj.hppSatuan * l.qty_dasar);

          await client.query(
            `INSERT INTO trx_jual_d
              (jual_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, diskon_persen, subtotal, hpp, is_retur, ref_detail_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              id,
              i + 1,
              l.barang_id,
              l.satuan_id,
              l.faktor_konversi,
              l.qty,
              l.qty_dasar,
              l.harga_satuan,
              l.diskon_persen,
              l.subtotal,
              adj.hppSatuan,
              l.is_retur,
              l.ref_detail_id || null,
            ]
          );
        }

        // 6) Post new double-entry journal
        const coa = await resolveCoaMappingPG(client);
        const journalLines = [];
        if (dibayar > 0) journalLines.push({ coa_id: coa.kasId, debet: dibayar, kredit: 0 });
        else if (dibayar < 0) journalLines.push({ coa_id: coa.kasId, debet: 0, kredit: Math.abs(dibayar) });
        if (total >= 0 && sisaPiutang > 0) journalLines.push({ coa_id: coa.piutangId, debet: sisaPiutang, kredit: 0 });
        else if (total < 0 && input.cara_bayar === 'KREDIT') journalLines.push({ coa_id: coa.piutangId, debet: 0, kredit: Math.abs(total) });
        if (salesDpp > 0) journalLines.push({ coa_id: coa.penjualanId, debet: 0, kredit: salesDpp });
        if (returDpp > 0) journalLines.push({ coa_id: coa.returJualId, debet: returDpp, kredit: 0 });
        if (ppnNominal > 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: 0, kredit: ppnNominal });
        else if (ppnNominal < 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: Math.abs(ppnNominal), kredit: 0 });
        if (totalHpp > 0) {
          journalLines.push({ coa_id: coa.hppId, debet: totalHpp, kredit: 0 });
          journalLines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalHpp });
        } else if (totalHpp < 0) {
          journalLines.push({ coa_id: coa.persediaanId, debet: Math.abs(totalHpp), kredit: 0 });
          journalLines.push({ coa_id: coa.hppId, debet: 0, kredit: Math.abs(totalHpp) });
        }

        await postJournalPG(client, {
          tanggal: newTanggal,
          jenis_sumber: 'PENJUALAN',
          ref_id: id,
          ref_no_bukti: noBukti,
          keterangan: `Jurnal otomatis penjualan (ubah) ${noBukti}`,
          user_id: userId,
          lines: journalLines,
        });

        if (total < 0 && input.cara_bayar === 'TUNAI') {
          await client.query(
            `INSERT INTO trx_kas_h (no_bukti, tanggal, jenis, coa_kas_id, coa_lawan_id, nominal, status, keterangan, user_id)
             VALUES ($1,$2,'KELUAR',$3,$4,$5,'POSTED',$6,$7)
             ON CONFLICT (no_bukti) DO UPDATE
             SET tanggal = EXCLUDED.tanggal, nominal = EXCLUDED.nominal, status = 'POSTED', alasan_batal = NULL, keterangan = EXCLUDED.keterangan`,
            [
              `KK-RJ-${noBukti}`,
              newTanggal,
              coa.kasId,
              coa.returJualId,
              Math.abs(total),
              `Pengembalian tunai retur penjualan (ubah) ${noBukti}`,
              userId,
            ]
          );
        }
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const oldH = trx.jualH.find((x) => x.id === id);
      if (!oldH) throw new Error('Faktur penjualan tidak ditemukan.');
      if (oldH.status === 'BATAL') {
        throw new Error('Faktur penjualan yang sudah dibatalkan tidak dapat diubah.');
      }

      assertNotClosedPeriodPreview(store, oldH.tanggal);
      if (newTanggal !== oldH.tanggal) {
        assertNotClosedPeriodPreview(store, newTanggal);
      }

      if (oldH.total < 0 && oldH.cara_bayar === 'KREDIT') {
        throw new Error(
          'Faktur kredit bernilai retur bersih negatif tidak dapat diubah langsung; silakan batalkan dan input ulang.'
        );
      }

      const hasPayment = trx.terimaPiutangD.some((d) => {
        if (d.jual_id !== id) return false;
        const ph = trx.terimaPiutangH.find((h) => h.id === d.terima_piutang_id);
        return ph && ph.status !== 'BATAL';
      });
      if (hasPayment) {
        throw new Error(
          'Faktur sudah memiliki penerimaan piutang aktif sehingga tidak dapat diubah. Batalkan pelunasan terlebih dahulu jika perlu.'
        );
      }

      const hasRetur = trx.returJualH.some((r) => r.jual_id === id && r.status !== 'BATAL');
      if (hasRetur) {
        throw new Error(
          'Faktur sudah memiliki retur penjualan aktif sehingga tidak dapat diubah langsung.'
        );
      }

      const oldDetails = trx.jualD.filter((d) => d.jual_id === id);
      const oldDetailIds = new Set(oldDetails.map((d) => d.id));
      const hasChildRef = trx.jualD.some((d) => {
        if (d.jual_id === id || !d.ref_detail_id || !oldDetailIds.has(d.ref_detail_id)) return false;
        const ph = trx.jualH.find((h) => h.id === d.jual_id);
        return ph && ph.status !== 'BATAL';
      });
      if (hasChildRef) {
        throw new Error(
          'Item pada faktur ini sedang dijadikan referensi retur oleh faktur lain sehingga tidak dapat diubah.'
        );
      }

      const plg = m.pelanggan.find((p) => p.id === input.pelanggan_id);
      if (!plg) throw new Error('Pelanggan tidak ditemukan.');

      const effectiveTerminId = input.termin_id || plg.termin_id || null;
      const trm = m.termin.find((t) => t.id === effectiveTerminId);
      const tglJatuhTempo =
        input.cara_bayar === 'KREDIT' ? addDaysIso(newTanggal, trm?.jumlah_hari ?? 0) : newTanggal;

      const resolvedLines: Array<
        JualLineInput & { faktor_konversi: number; qty_dasar: number; subtotal: number; is_retur: boolean }
      > = [];
      let subtotal = 0;
      let salesSub = 0;
      let returAbsSub = 0;

      for (const line of input.items) {
        if (!Number.isFinite(line.qty) || line.qty === 0) {
          throw new Error('Qty barang tidak boleh 0.');
        }
        const satLink = m.barangSatuan.find(
          (bs) => bs.barang_id === line.barang_id && bs.satuan_id === line.satuan_id
        );
        const faktor = satLink ? Number(satLink.faktor_konversi) : 1;
        const qtyDasar = roundQty(line.qty * faktor);
        const lineSub = roundMoney(line.qty * line.harga_satuan * (1 - line.diskon_persen / 100));
        subtotal = roundMoney(subtotal + lineSub);
        if (lineSub >= 0) salesSub = roundMoney(salesSub + lineSub);
        else returAbsSub = roundMoney(returAbsSub + Math.abs(lineSub));
        resolvedLines.push({
          ...line,
          faktor_konversi: faktor,
          qty_dasar: qtyDasar,
          subtotal: lineSub,
          is_retur: line.qty < 0,
        });
      }

      const headerFactor = 1 - input.diskon_persen / 100;
      const salesDpp = roundMoney(salesSub * headerFactor);
      const returDpp = roundMoney(returAbsSub * headerFactor);
      const diskonNominal = roundMoney((subtotal * input.diskon_persen) / 100);
      const dpp = roundMoney(subtotal - diskonNominal);
      const ppnNominal = roundMoney((dpp * input.ppn_persen) / 100);
      const total = roundMoney(dpp + ppnNominal);

      let dibayar = roundMoney(input.dibayar);
      let kembalian = 0;
      let sisaPiutang = 0;
      let status: 'LUNAS' | 'BELUM_LUNAS' = 'LUNAS';

      if (total >= 0) {
        if (input.cara_bayar === 'TUNAI') {
          if (dibayar < total) {
            throw new Error(`Pembayaran tunai (${dibayar}) kurang dari total faktur (${total}).`);
          }
          kembalian = roundMoney(dibayar - total);
          dibayar = total;
        } else {
          if (dibayar < 0) {
            throw new Error('Pembayaran uang muka tidak boleh negatif untuk faktur positif.');
          }
          if (dibayar > total) {
            kembalian = roundMoney(dibayar - total);
            dibayar = total;
          }
          sisaPiutang = roundMoney(total - dibayar);
          status = sisaPiutang <= 0 ? 'LUNAS' : 'BELUM_LUNAS';

          if (plg.limit_kredit > 0 && sisaPiutang > 0) {
            const currentDebt = trx.jualH
              .filter((j) => j.pelanggan_id === plg.id && j.id !== id && j.status === 'BELUM_LUNAS')
              .reduce((acc, j) => acc + Number(j.sisa_piutang), 0);
            if (currentDebt + sisaPiutang > plg.limit_kredit) {
              throw new Error(`Limit kredit pelanggan "${plg.nama}" terlampaui.`);
            }
          }
        }
      } else {
        const absTotal = Math.abs(total);
        if (input.cara_bayar === 'TUNAI') {
          dibayar = total;
          kembalian = 0;
          sisaPiutang = 0;
          status = 'LUNAS';
        } else {
          dibayar = 0;
          kembalian = 0;
          status = 'LUNAS';
          let remaining = absTotal;
          const openList = trx.jualH
            .filter((j) => j.pelanggan_id === plg.id && j.id !== id && j.status === 'BELUM_LUNAS' && j.sisa_piutang > 0)
            .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id - b.id);
          for (const row of openList) {
            if (remaining <= 0) break;
            const applied = Math.min(row.sisa_piutang, remaining);
            row.sisa_piutang = roundMoney(row.sisa_piutang - applied);
            if (row.sisa_piutang <= 0) row.status = 'LUNAS';
            remaining = roundMoney(remaining - applied);
          }
          sisaPiutang = remaining > 0 ? -remaining : 0;
        }
      }

      const editDate = new Date().toISOString().slice(0, 10);
      for (const d of oldDetails) {
        adjustStockPreview(store, {
          tanggal: editDate,
          barangId: d.barang_id,
          gudangId: oldH.gudang_id,
          deltaQtyDasar: d.qty_dasar,
          jenisTransaksi: 'KOREKSI_JUAL',
          refId: id,
          noBukti: oldH.no_bukti,
          hppOverride: d.hpp,
          enforceStockLimit: false,
          keterangan: `Koreksi ubah penjualan ${oldH.no_bukti}`,
          userId,
        });
      }

      const oldKas = trx.kasH.find((k) => k.no_bukti === `KK-RJ-${oldH.no_bukti}` && k.status === 'POSTED');
      if (oldKas) {
        oldKas.status = 'BATAL';
        oldKas.alasan_batal = `Diubah oleh administrator (${oldH.no_bukti})`;
      }

      const revLines = getNetJournalLinesBySourcePreview(trx, id, ['PENJUALAN', 'KOREKSI_JUAL']);
      if (revLines.length > 0) {
        postJournalPreview(store, trx, {
          tanggal: editDate,
          jenis_sumber: 'KOREKSI_JUAL',
          ref_id: id,
          ref_no_bukti: oldH.no_bukti,
          keterangan: `Jurnal pembalik ubah penjualan ${oldH.no_bukti}`,
          user_id: userId,
          lines: revLines,
          prefix: 'JK',
        });
      }

      oldH.tanggal = newTanggal;
      oldH.pelanggan_id = input.pelanggan_id;
      oldH.sales_id = input.sales_id;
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
      oldH.kembalian = kembalian;
      oldH.sisa_piutang = sisaPiutang;
      oldH.status = status;
      oldH.keterangan = input.keterangan;

      trx.jualD = trx.jualD.filter((d) => d.jual_id !== id);

      let totalHpp = 0;
      for (let i = 0; i < resolvedLines.length; i++) {
        const l = resolvedLines[i];
        let hppOverride: number | undefined;
        if (l.is_retur && l.ref_detail_id) {
          const refRow = trx.jualD.find((d) => d.id === l.ref_detail_id);
          if (refRow) hppOverride = Number(refRow.hpp);
        }
        const adj = adjustStockPreview(store, {
          tanggal: newTanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_id,
          deltaQtyDasar: -l.qty_dasar,
          jenisTransaksi: l.is_retur ? 'RETUR_JUAL' : 'PENJUALAN',
          refId: id,
          noBukti: oldH.no_bukti,
          hppOverride,
          enforceStockLimit: !l.is_retur,
          keterangan: l.is_retur
            ? `Retur Penjualan (ubah) ${oldH.no_bukti}`
            : `Penjualan (ubah) ${oldH.no_bukti}`,
          userId,
        });
        totalHpp = roundMoney(totalHpp + adj.hppSatuan * l.qty_dasar);
        trx.jualD.push({
          id: nextId(trx.jualD),
          jual_id: id,
          no_urut: i + 1,
          barang_id: l.barang_id,
          satuan_id: l.satuan_id,
          faktor_konversi: l.faktor_konversi,
          qty: l.qty,
          qty_dasar: l.qty_dasar,
          harga_satuan: l.harga_satuan,
          diskon_persen: l.diskon_persen,
          subtotal: l.subtotal,
          hpp: adj.hppSatuan,
          is_retur: l.is_retur,
          ref_detail_id: l.ref_detail_id || null,
        });
      }

      const coa = resolveCoaMappingPreview(store);
      const journalLines = [];
      if (dibayar > 0) journalLines.push({ coa_id: coa.kasId, debet: dibayar, kredit: 0 });
      else if (dibayar < 0) journalLines.push({ coa_id: coa.kasId, debet: 0, kredit: Math.abs(dibayar) });
      if (total >= 0 && sisaPiutang > 0) journalLines.push({ coa_id: coa.piutangId, debet: sisaPiutang, kredit: 0 });
      else if (total < 0 && input.cara_bayar === 'KREDIT') journalLines.push({ coa_id: coa.piutangId, debet: 0, kredit: Math.abs(total) });
      if (salesDpp > 0) journalLines.push({ coa_id: coa.penjualanId, debet: 0, kredit: salesDpp });
      if (returDpp > 0) journalLines.push({ coa_id: coa.returJualId, debet: returDpp, kredit: 0 });
      if (ppnNominal > 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: 0, kredit: ppnNominal });
      else if (ppnNominal < 0) journalLines.push({ coa_id: coa.ppnKeluaranId, debet: Math.abs(ppnNominal), kredit: 0 });
      if (totalHpp > 0) {
        journalLines.push({ coa_id: coa.hppId, debet: totalHpp, kredit: 0 });
        journalLines.push({ coa_id: coa.persediaanId, debet: 0, kredit: totalHpp });
      } else if (totalHpp < 0) {
        journalLines.push({ coa_id: coa.persediaanId, debet: Math.abs(totalHpp), kredit: 0 });
        journalLines.push({ coa_id: coa.hppId, debet: 0, kredit: Math.abs(totalHpp) });
      }
      postJournalPreview(store, trx, {
        tanggal: newTanggal,
        jenis_sumber: 'PENJUALAN',
        ref_id: id,
        ref_no_bukti: oldH.no_bukti,
        keterangan: `Jurnal otomatis penjualan (ubah) ${oldH.no_bukti}`,
        user_id: userId,
        lines: journalLines,
      });

      if (total < 0 && input.cara_bayar === 'TUNAI') {
        trx.kasH.push({
          id: nextId(trx.kasH),
          no_bukti: `KK-RJ-${oldH.no_bukti}`,
          tanggal: newTanggal,
          jenis: 'KELUAR',
          coa_kas_id: coa.kasId,
          coa_lawan_id: coa.returJualId,
          nominal: Math.abs(total),
          status: 'POSTED',
          alasan_batal: null,
          keterangan: `Pengembalian tunai retur penjualan (ubah) ${oldH.no_bukti}`,
          created_at: new Date().toISOString(),
        });
      }

      saveStoreWithTrx(store);
    }
  );

  const list = await listPenjualan();
  return list.find((x) => x.id === id)!;
}

export async function cancelPenjualan(id: number, alasan: string, userId: number): Promise<void> {
  await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        const hRes = await client.query('SELECT * FROM trx_jual_h WHERE id = $1 FOR UPDATE', [id]);
        if ((hRes.rowCount ?? 0) === 0) throw new Error('Faktur penjualan tidak ditemukan.');
        const h = hRes.rows[0];
        if (h.status === 'BATAL') throw new Error('Faktur penjualan sudah dibatalkan.');

        const tanggal = formatIsoDate(h.tanggal);
        await assertNotClosedPeriodPG(client, tanggal);

        const dRes = await client.query('SELECT * FROM trx_jual_d WHERE jual_id = $1', [id]);
        let totalHpp = 0;
        for (const d of dRes.rows) {
          const qtyDasar = Number(d.qty_dasar);
          const hppSatuan = Number(d.hpp);
          totalHpp = roundMoney(totalHpp + qtyDasar * hppSatuan);
          await adjustStockPG(client, {
            tanggal: new Date().toISOString().slice(0, 10),
            barangId: Number(d.barang_id),
            gudangId: Number(h.gudang_id),
            deltaQtyDasar: qtyDasar,
            jenisTransaksi: 'BATAL_JUAL',
            refId: id,
            noBukti: h.no_bukti,
            hppOverride: hppSatuan,
            enforceStockLimit: false,
            keterangan: `Pembatalan ${h.no_bukti}: ${alasan}`,
            userId,
          });
        }

        await client.query(
          `UPDATE trx_jual_h SET status = 'BATAL', sisa_piutang = 0, alasan_batal = $1, batal_by = $2, batal_at = NOW(), updated_at = NOW()
           WHERE id = $3`,
          [alasan, userId, id]
        );
        await client.query(
          `UPDATE trx_kas_h SET status = 'BATAL', alasan_batal = $1, batal_by = $2, batal_at = NOW()
           WHERE no_bukti = $3`,
          [alasan, userId, `KK-RJ-${h.no_bukti}`]
        );

        let lines = await getNetJournalLinesBySourcePG(client, id, [
          'PENJUALAN',
          'KOREKSI_JUAL',
        ]);

        if (lines.length === 0) {
          const coa = await resolveCoaMappingPG(client);
          const total = Number(h.total);
          const dpp = roundMoney(Number(h.subtotal) - Number(h.diskon_nominal));
          const ppnNominal = Number(h.ppn_nominal);
          const dibayar = Number(h.dibayar);
          const sisaPiutang = Number(h.sisa_piutang);
          if (dpp > 0) lines.push({ coa_id: coa.penjualanId, debet: dpp, kredit: 0 });
          if (ppnNominal > 0) lines.push({ coa_id: coa.ppnKeluaranId, debet: ppnNominal, kredit: 0 });
          if (dibayar > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: dibayar });
          if (sisaPiutang > 0) lines.push({ coa_id: coa.piutangId, debet: 0, kredit: sisaPiutang });
          if (lines.length === 0 && total > 0) {
            lines.push({ coa_id: coa.penjualanId, debet: total, kredit: 0 });
            lines.push({ coa_id: coa.kasId, debet: 0, kredit: total });
          }
          if (totalHpp > 0) {
            lines.push({ coa_id: coa.persediaanId, debet: totalHpp, kredit: 0 });
            lines.push({ coa_id: coa.hppId, debet: 0, kredit: totalHpp });
          }
        }
        await postJournalPG(client, {
          tanggal: new Date().toISOString().slice(0, 10),
          jenis_sumber: 'BATAL_JUAL',
          ref_id: id,
          ref_no_bukti: h.no_bukti,
          keterangan: `Jurnal pembalik batal penjualan ${h.no_bukti}: ${alasan}`,
          user_id: userId,
          lines,
          prefix: 'JR',
        });
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const h = trx.jualH.find((x) => x.id === id);
      if (!h) throw new Error('Faktur penjualan tidak ditemukan.');
      if (h.status === 'BATAL') throw new Error('Faktur penjualan sudah dibatalkan.');
      assertNotClosedPeriodPreview(store, h.tanggal);

      const details = trx.jualD.filter((d) => d.jual_id === id);
      let totalHpp = 0;
      const today = new Date().toISOString().slice(0, 10);
      for (const d of details) {
        totalHpp = roundMoney(totalHpp + d.qty_dasar * d.hpp);
        adjustStockPreview(store, {
          tanggal: today,
          barangId: d.barang_id,
          gudangId: h.gudang_id,
          deltaQtyDasar: d.qty_dasar,
          jenisTransaksi: 'BATAL_JUAL',
          refId: id,
          noBukti: h.no_bukti,
          hppOverride: d.hpp,
          enforceStockLimit: false,
          keterangan: `Pembatalan ${h.no_bukti}: ${alasan}`,
          userId,
        });
      }

      const oldDibayar = h.dibayar;
      const oldPiutang = h.sisa_piutang;
      h.status = 'BATAL';
      h.sisa_piutang = 0;
      h.alasan_batal = alasan;

      const linkedKas = trx.kasH.find((k) => k.no_bukti === `KK-RJ-${h.no_bukti}`);
      if (linkedKas) {
        linkedKas.status = 'BATAL';
        linkedKas.alasan_batal = alasan;
      }

      let lines = getNetJournalLinesBySourcePreview(trx, id, ['PENJUALAN', 'KOREKSI_JUAL']);
      if (lines.length === 0) {
        const coa = resolveCoaMappingPreview(store);
        const dpp = roundMoney(h.subtotal - h.diskon_nominal);
        lines = [];
        if (dpp > 0) lines.push({ coa_id: coa.penjualanId, debet: dpp, kredit: 0 });
        if (h.ppn_nominal > 0) lines.push({ coa_id: coa.ppnKeluaranId, debet: h.ppn_nominal, kredit: 0 });
        if (oldDibayar > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: oldDibayar });
        if (oldPiutang > 0) lines.push({ coa_id: coa.piutangId, debet: 0, kredit: oldPiutang });
        if (totalHpp > 0) {
          lines.push({ coa_id: coa.persediaanId, debet: totalHpp, kredit: 0 });
          lines.push({ coa_id: coa.hppId, debet: 0, kredit: totalHpp });
        }
      }
      postJournalPreview(store, trx, {
        tanggal: today,
        jenis_sumber: 'BATAL_JUAL',
        ref_id: id,
        ref_no_bukti: h.no_bukti,
        keterangan: `Jurnal pembalik batal penjualan ${h.no_bukti}: ${alasan}`,
        user_id: userId,
        lines,
        prefix: 'JR',
      });
      saveStoreWithTrx(store);
    }
  );
}

// ============================================================================
// RETUR PENJUALAN
// ============================================================================

export async function listReturJual(): Promise<ReturJualRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT r.*, p.nama AS pelanggan_nama, g.nama AS gudang_nama, j.no_bukti AS ref_no_bukti
           FROM trx_retur_jual_h r
           LEFT JOIN mst_pelanggan p ON p.id = r.pelanggan_id
           LEFT JOIN mst_gudang g ON g.id = r.gudang_id
           LEFT JOIN trx_jual_h j ON j.id = r.jual_id
           ORDER BY r.id DESC LIMIT 150`
        ),
        pool.query(
          `SELECT d.*, b.kode AS barang_kode, b.nama AS barang_nama, s.kode AS satuan_kode
           FROM trx_retur_jual_d d
           JOIN mst_barang b ON b.id = d.barang_id
           JOIN mst_satuan s ON s.id = d.satuan_id
           ORDER BY d.retur_jual_id, d.no_urut`
        ),
      ]);
      const dMap = new Map<number, ReturJualLineRecord[]>();
      for (const r of dRes.rows) {
        const rid = Number(r.retur_jual_id);
        const arr = dMap.get(rid) || [];
        arr.push({
          id: Number(r.id),
          retur_jual_id: rid,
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
          hpp: Number(r.hpp),
          subtotal: Number(r.subtotal),
        });
        dMap.set(rid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        jual_id: r.jual_id ? Number(r.jual_id) : null,
        ref_no_bukti: r.ref_no_bukti || '',
        pelanggan_id: Number(r.pelanggan_id),
        pelanggan_nama: r.pelanggan_nama || 'UMUM',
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
      const plgMap = new Map(m.pelanggan.map((p) => [p.id, p.nama]));
      const gdgMap = new Map(m.gudang.map((g) => [g.id, g.nama]));
      const jualMap = new Map(trx.jualH.map((j) => [j.id, j.no_bukti]));
      const brgMap = new Map(m.barang.map((b) => [b.id, b]));
      const satMap = new Map(m.satuan.map((s) => [s.id, s.kode]));

      return [...trx.returJualH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          pelanggan_nama: plgMap.get(h.pelanggan_id) || 'UMUM',
          gudang_nama: gdgMap.get(h.gudang_id) || '',
          ref_no_bukti: h.jual_id ? jualMap.get(h.jual_id) || '' : '',
          details: trx.returJualD
            .filter((d) => d.retur_jual_id === h.id)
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

export async function createReturJual(
  input: {
    tanggal: string;
    jual_id: number | null;
    pelanggan_id: number;
    gudang_id: number;
    keterangan: string;
    items: ReturJualLineInput[];
  },
  userId: number
): Promise<ReturJualRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const noBukti = await nextNoBuktiPG(client, 'RJ', tanggal);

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
          `INSERT INTO trx_retur_jual_h (no_bukti, tanggal, jual_id, pelanggan_id, gudang_id, total, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,$6,'POSTED',$7,$8) RETURNING id`,
          [noBukti, tanggal, input.jual_id, input.pelanggan_id, input.gudang_id, total, input.keterangan, userId]
        );
        const returId = Number(hRes.rows[0].id);

        let totalHpp = 0;
        for (let i = 0; i < resolved.length; i++) {
          const l = resolved[i];
          const adj = await adjustStockPG(client, {
            tanggal,
            barangId: l.barang_id,
            gudangId: input.gudang_id,
            deltaQtyDasar: l.qty_dasar,
            jenisTransaksi: 'RETUR_JUAL',
            refId: returId,
            noBukti,
            keterangan: `Retur Penjualan ${noBukti}`,
            userId,
          });
          totalHpp = roundMoney(totalHpp + adj.hppSatuan * l.qty_dasar);
          await client.query(
            `INSERT INTO trx_retur_jual_d
              (retur_jual_id, no_urut, barang_id, satuan_id, faktor_konversi, qty, qty_dasar, harga_satuan, hpp, subtotal)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [returId, i + 1, l.barang_id, l.satuan_id, l.faktor_konversi, l.qty, l.qty_dasar, l.harga_satuan, adj.hppSatuan, l.subtotal]
          );
        }

        // Reduce receivable if linked to unpaid credit invoice
        let creditReduced = 0;
        if (input.jual_id) {
          const jRes = await client.query('SELECT sisa_piutang FROM trx_jual_h WHERE id = $1 FOR UPDATE', [
            input.jual_id,
          ]);
          if (jRes.rowCount) {
            const sisa = Number(jRes.rows[0].sisa_piutang);
            creditReduced = Math.min(sisa, total);
            const nextSisa = roundMoney(sisa - creditReduced);
            await client.query(
              `UPDATE trx_jual_h SET sisa_piutang = $1, status = CASE WHEN $1 <= 0 THEN 'LUNAS' ELSE 'BELUM_LUNAS' END
               WHERE id = $2`,
              [nextSisa, input.jual_id]
            );
          }
        }
        const cashRefund = roundMoney(total - creditReduced);

        const coa = await resolveCoaMappingPG(client);
        const lines = [];
        if (total > 0) lines.push({ coa_id: coa.returJualId, debet: total, kredit: 0 });
        if (creditReduced > 0) lines.push({ coa_id: coa.piutangId, debet: 0, kredit: creditReduced });
        if (cashRefund > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: cashRefund });
        if (totalHpp > 0) {
          lines.push({ coa_id: coa.persediaanId, debet: totalHpp, kredit: 0 });
          lines.push({ coa_id: coa.hppId, debet: 0, kredit: totalHpp });
        }
        await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'RETUR_JUAL',
          ref_id: returId,
          ref_no_bukti: noBukti,
          keterangan: `Jurnal retur penjualan ${noBukti}`,
          user_id: userId,
          lines,
        });

        return returId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      assertNotClosedPeriodPreview(store, tanggal);

      const noBukti = nextNoBuktiPreview(trx, 'RJ', tanggal);
      const returId = nextId(trx.returJualH);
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

      trx.returJualH.push({
        id: returId,
        no_bukti: noBukti,
        tanggal,
        jual_id: input.jual_id,
        pelanggan_id: input.pelanggan_id,
        gudang_id: input.gudang_id,
        total,
        status: 'POSTED',
        alasan_batal: null,
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      let totalHpp = 0;
      for (let i = 0; i < resolved.length; i++) {
        const l = resolved[i];
        const adj = adjustStockPreview(store, {
          tanggal,
          barangId: l.barang_id,
          gudangId: input.gudang_id,
          deltaQtyDasar: l.qty_dasar,
          jenisTransaksi: 'RETUR_JUAL',
          refId: returId,
          noBukti,
          keterangan: `Retur Penjualan ${noBukti}`,
          userId,
        });
        totalHpp = roundMoney(totalHpp + adj.hppSatuan * l.qty_dasar);
        trx.returJualD.push({
          id: nextId(trx.returJualD),
          retur_jual_id: returId,
          no_urut: i + 1,
          barang_id: l.barang_id,
          satuan_id: l.satuan_id,
          faktor_konversi: l.faktor_konversi,
          qty: l.qty,
          qty_dasar: l.qty_dasar,
          harga_satuan: l.harga_satuan,
          hpp: adj.hppSatuan,
          subtotal: l.subtotal,
        });
      }

      let creditReduced = 0;
      if (input.jual_id) {
        const j = trx.jualH.find((x) => x.id === input.jual_id);
        if (j && j.sisa_piutang > 0) {
          creditReduced = Math.min(j.sisa_piutang, total);
          j.sisa_piutang = roundMoney(j.sisa_piutang - creditReduced);
          if (j.sisa_piutang <= 0) j.status = 'LUNAS';
        }
      }
      const cashRefund = roundMoney(total - creditReduced);

      const coa = resolveCoaMappingPreview(store);
      const lines = [];
      if (total > 0) lines.push({ coa_id: coa.returJualId, debet: total, kredit: 0 });
      if (creditReduced > 0) lines.push({ coa_id: coa.piutangId, debet: 0, kredit: creditReduced });
      if (cashRefund > 0) lines.push({ coa_id: coa.kasId, debet: 0, kredit: cashRefund });
      if (totalHpp > 0) {
        lines.push({ coa_id: coa.persediaanId, debet: totalHpp, kredit: 0 });
        lines.push({ coa_id: coa.hppId, debet: 0, kredit: totalHpp });
      }
      postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'RETUR_JUAL',
        ref_id: returId,
        ref_no_bukti: noBukti,
        keterangan: `Jurnal retur penjualan ${noBukti}`,
        user_id: userId,
        lines,
      });
      saveStoreWithTrx(store);
      return returId;
    }
  );

  const list = await listReturJual();
  return list.find((x) => x.id === createdId)!;
}

// ============================================================================
// PENERIMAAN PIUTANG
// ============================================================================

export async function listPiutangTerbuka(pelangganId?: number) {
  return runTrxDb(
    async (pool) => {
      const res = await pool.query(
        `SELECT j.id, j.no_bukti, j.tanggal, j.tgl_jatuh_tempo, j.pelanggan_id, p.nama AS pelanggan_nama,
                j.total, j.dibayar, j.sisa_piutang
         FROM trx_jual_h j
         JOIN mst_pelanggan p ON p.id = j.pelanggan_id
         WHERE j.status = 'BELUM_LUNAS' AND j.sisa_piutang > 0
           AND ($1::bigint IS NULL OR j.pelanggan_id = $1)
         ORDER BY j.tgl_jatuh_tempo ASC, j.id ASC`,
        [pelangganId ?? null]
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        tgl_jatuh_tempo: r.tgl_jatuh_tempo ? formatIsoDate(r.tgl_jatuh_tempo) : null,
        pelanggan_id: Number(r.pelanggan_id),
        pelanggan_nama: r.pelanggan_nama,
        total: Number(r.total),
        dibayar: Number(r.dibayar),
        sisa_piutang: Number(r.sisa_piutang),
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const plgMap = new Map(store.master!.pelanggan.map((p) => [p.id, p.nama]));
      return trx.jualH
        .filter(
          (j) =>
            j.status === 'BELUM_LUNAS' &&
            j.sisa_piutang > 0 &&
            (!pelangganId || j.pelanggan_id === pelangganId)
        )
        .map((j) => ({
          id: j.id,
          no_bukti: j.no_bukti,
          tanggal: j.tanggal,
          tgl_jatuh_tempo: j.tgl_jatuh_tempo,
          pelanggan_id: j.pelanggan_id,
          pelanggan_nama: plgMap.get(j.pelanggan_id) || 'UMUM',
          total: j.total,
          dibayar: j.dibayar,
          sisa_piutang: j.sisa_piutang,
        }));
    }
  );
}

export async function listTerimaPiutang(): Promise<TerimaPiutangRecord[]> {
  return runTrxDb(
    async (pool) => {
      const [hRes, dRes] = await Promise.all([
        pool.query(
          `SELECT t.*, p.nama AS pelanggan_nama, c.nama AS coa_kas_nama
           FROM trx_terima_piutang_h t
           LEFT JOIN mst_pelanggan p ON p.id = t.pelanggan_id
           LEFT JOIN mst_coa c ON c.id = t.coa_kas_bank_id
           ORDER BY t.id DESC LIMIT 150`
        ),
        pool.query(
          `SELECT d.*, j.no_bukti AS no_faktur
           FROM trx_terima_piutang_d d
           JOIN trx_jual_h j ON j.id = d.jual_id`
        ),
      ]);
      const dMap = new Map<number, TerimaPiutangRecord['alokasi']>();
      for (const r of dRes.rows) {
        const tid = Number(r.terima_piutang_id);
        const arr = dMap.get(tid) || [];
        arr.push({
          id: Number(r.id),
          terima_piutang_id: tid,
          jual_id: Number(r.jual_id),
          no_faktur: r.no_faktur,
          jumlah_bayar: Number(r.jumlah_bayar),
        });
        dMap.set(tid, arr);
      }
      return hRes.rows.map((r) => ({
        id: Number(r.id),
        no_bukti: r.no_bukti,
        tanggal: formatIsoDate(r.tanggal),
        pelanggan_id: Number(r.pelanggan_id),
        pelanggan_nama: r.pelanggan_nama || '',
        coa_kas_bank_id: r.coa_kas_bank_id ? Number(r.coa_kas_bank_id) : null,
        coa_kas_nama: r.coa_kas_nama || '',
        total_terima: Number(r.total_terima),
        status: r.status,
        keterangan: r.keterangan || '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
        alokasi: dMap.get(Number(r.id)) || [],
      }));
    },
    () => {
      const { store, trx } = loadStoreWithTrx();
      const m = store.master!;
      const plgMap = new Map(m.pelanggan.map((p) => [p.id, p.nama]));
      const coaMap = new Map(m.coa.map((c) => [c.id, c.nama]));
      const jMap = new Map(trx.jualH.map((j) => [j.id, j.no_bukti]));
      return [...trx.terimaPiutangH]
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          pelanggan_nama: plgMap.get(h.pelanggan_id) || '',
          coa_kas_nama: h.coa_kas_bank_id ? coaMap.get(h.coa_kas_bank_id) || '' : '',
          alokasi: trx.terimaPiutangD
            .filter((d) => d.terima_piutang_id === h.id)
            .map((d) => ({ ...d, no_faktur: jMap.get(d.jual_id) })),
        }));
    }
  );
}

export async function createTerimaPiutang(
  input: {
    tanggal: string;
    pelanggan_id: number;
    coa_kas_bank_id: number | null;
    keterangan: string;
    alokasi: Array<{ jual_id: number; jumlah_bayar: number }>;
  },
  userId: number
): Promise<TerimaPiutangRecord> {
  const tanggal = formatIsoDate(input.tanggal);

  const createdId = await runTrxDb(
    async (pool) =>
      withPgTransaction(pool, async (client) => {
        await assertNotClosedPeriodPG(client, tanggal);
        const coa = await resolveCoaMappingPG(client);
        const kasCoaId = input.coa_kas_bank_id || coa.kasId;
        const noBukti = await nextNoBuktiPG(client, 'PP', tanggal);
        const totalTerima = roundMoney(input.alokasi.reduce((s, a) => s + a.jumlah_bayar, 0));
        if (totalTerima <= 0) throw new Error('Total penerimaan piutang harus > 0.');

        const hRes = await client.query(
          `INSERT INTO trx_terima_piutang_h (no_bukti, tanggal, pelanggan_id, coa_kas_bank_id, total_terima, status, keterangan, user_id)
           VALUES ($1,$2,$3,$4,$5,'POSTED',$6,$7) RETURNING id`,
          [noBukti, tanggal, input.pelanggan_id, kasCoaId, totalTerima, input.keterangan, userId]
        );
        const tpId = Number(hRes.rows[0].id);

        for (const al of input.alokasi) {
          const jRes = await client.query(
            'SELECT no_bukti, sisa_piutang, dibayar FROM trx_jual_h WHERE id = $1 FOR UPDATE',
            [al.jual_id]
          );
          if ((jRes.rowCount ?? 0) === 0) throw new Error('Faktur tidak ditemukan.');
          const j = jRes.rows[0];
          const sisa = Number(j.sisa_piutang);
          if (al.jumlah_bayar > sisa + 0.01) {
            throw new Error(`Pembayaran untuk ${j.no_bukti} melebihi sisa piutang (${sisa}).`);
          }
          const nextSisa = Math.max(0, roundMoney(sisa - al.jumlah_bayar));
          const nextDibayar = roundMoney(Number(j.dibayar) + al.jumlah_bayar);
          await client.query(
            `UPDATE trx_jual_h SET dibayar = $1, sisa_piutang = $2, status = CASE WHEN $2 <= 0 THEN 'LUNAS' ELSE 'BELUM_LUNAS' END, updated_at = NOW()
             WHERE id = $3`,
            [nextDibayar, nextSisa, al.jual_id]
          );
          await client.query(
            'INSERT INTO trx_terima_piutang_d (terima_piutang_id, jual_id, jumlah_bayar) VALUES ($1,$2,$3)',
            [tpId, al.jual_id, roundMoney(al.jumlah_bayar)]
          );
        }

        await postJournalPG(client, {
          tanggal,
          jenis_sumber: 'TERIMA_PIUTANG',
          ref_id: tpId,
          ref_no_bukti: noBukti,
          keterangan: `Penerimaan piutang ${noBukti}`,
          user_id: userId,
          lines: [
            { coa_id: kasCoaId, debet: totalTerima, kredit: 0 },
            { coa_id: coa.piutangId, debet: 0, kredit: totalTerima },
          ],
        });

        return tpId;
      }),
    () => {
      const { store, trx } = loadStoreWithTrx();
      assertNotClosedPeriodPreview(store, tanggal);
      const coa = resolveCoaMappingPreview(store);
      const kasCoaId = input.coa_kas_bank_id || coa.kasId;
      const totalTerima = roundMoney(input.alokasi.reduce((s, a) => s + a.jumlah_bayar, 0));
      if (totalTerima <= 0) throw new Error('Total penerimaan piutang harus > 0.');

      const noBukti = nextNoBuktiPreview(trx, 'PP', tanggal);
      const tpId = nextId(trx.terimaPiutangH);

      trx.terimaPiutangH.push({
        id: tpId,
        no_bukti: noBukti,
        tanggal,
        pelanggan_id: input.pelanggan_id,
        coa_kas_bank_id: kasCoaId,
        total_terima: totalTerima,
        status: 'POSTED',
        keterangan: input.keterangan,
        created_at: new Date().toISOString(),
      });

      for (const al of input.alokasi) {
        const j = trx.jualH.find((x) => x.id === al.jual_id);
        if (!j) throw new Error('Faktur tidak ditemukan.');
        if (al.jumlah_bayar > j.sisa_piutang + 0.01) {
          throw new Error(`Pembayaran untuk ${j.no_bukti} melebihi sisa piutang.`);
        }
        j.dibayar = roundMoney(j.dibayar + al.jumlah_bayar);
        j.sisa_piutang = Math.max(0, roundMoney(j.sisa_piutang - al.jumlah_bayar));
        if (j.sisa_piutang <= 0) j.status = 'LUNAS';
        trx.terimaPiutangD.push({
          id: nextId(trx.terimaPiutangD),
          terima_piutang_id: tpId,
          jual_id: al.jual_id,
          jumlah_bayar: roundMoney(al.jumlah_bayar),
        });
      }

      postJournalPreview(store, trx, {
        tanggal,
        jenis_sumber: 'TERIMA_PIUTANG',
        ref_id: tpId,
        ref_no_bukti: noBukti,
        keterangan: `Penerimaan piutang ${noBukti}`,
        user_id: userId,
        lines: [
          { coa_id: kasCoaId, debet: totalTerima, kredit: 0 },
          { coa_id: coa.piutangId, debet: 0, kredit: totalTerima },
        ],
      });
      saveStoreWithTrx(store);
      return tpId;
    }
  );

  const list = await listTerimaPiutang();
  return list.find((x) => x.id === createdId)!;
}
