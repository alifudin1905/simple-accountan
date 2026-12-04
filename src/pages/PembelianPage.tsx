import {
  Alert,
  Button,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Tab,
  Tabs,
  TextField,
  Tooltip,
} from '@mui/material';
import { Banknote, CheckCircle2, Pencil, RotateCcw, Tag, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CancelReasonDialog } from '../components/CancelReasonDialog.tsx';
import { PrintLabel127Dialog } from '../components/PrintLabel127Dialog.tsx';
import { RegionalDateField } from '../components/RegionalDateField.tsx';
import { TransaksiForm } from '../components/TransaksiForm.tsx';
import { apiFetch } from '../lib/api.ts';
import { formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, MasterBootstrap, SupplierItem } from '../types/master.ts';
import type {
  BayarHutangRecord,
  BeliRecord,
  OpenHutangItem,
  ReturBeliRecord,
} from '../types/transaksi.ts';

const todayIso = todayLocalIso;

export function PembelianPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const isAdmin = Boolean(user?.is_superadmin);
  const [tab, setTab] = useState(0);

  const [barangList, setBarangList] = useState<BarangItem[]>([]);
  const [supplierList, setSupplierList] = useState<SupplierItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });

  const [beliList, setBeliList] = useState<BeliRecord[]>([]);
  const [returList, setReturList] = useState<ReturBeliRecord[]>([]);
  const [bayarList, setBayarList] = useState<BayarHutangRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<BeliRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [editingBeli, setEditingBeli] = useState<BeliRecord | null>(null);
  const [labelTarget, setLabelTarget] = useState<BeliRecord | null>(null);
  const [lastSavedBeli, setLastSavedBeli] = useState<BeliRecord | null>(null);

  // Retur Beli Form
  const [returTanggal, setReturTanggal] = useState(todayIso);
  const [returSupplierId, setReturSupplierId] = useState<number>(1);
  const [returBeliId, setReturBeliId] = useState<string>('');
  const [returGudangId, setReturGudangId] = useState<number>(1);
  const [returBarangId, setReturBarangId] = useState<number>(0);
  const [returQty, setReturQty] = useState<number>(1);
  const [returHarga, setReturHarga] = useState<number>(0);
  const [returKet, setReturKet] = useState('');
  const [savingRetur, setSavingRetur] = useState(false);

  // Bayar Hutang Form
  const [hutangTanggal, setHutangTanggal] = useState(todayIso);
  const [hutangSupplierId, setHutangSupplierId] = useState<number>(0);
  const [hutangCoaId, setHutangCoaId] = useState<number>(0);
  const [openHutang, setOpenHutang] = useState<OpenHutangItem[]>([]);
  const [allocMap, setAllocMap] = useState<Record<number, number>>({});
  const [hutangKet, setHutangKet] = useState('');
  const [savingHutang, setSavingHutang] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [brg, sup, boot, beli, ret, byr] = await Promise.all([
        apiFetch<{ items: BarangItem[] }>('/api/master/barang'),
        apiFetch<{ items: SupplierItem[] }>('/api/master/supplier'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
        apiFetch<{ items: BeliRecord[] }>('/api/transaksi/pembelian'),
        apiFetch<{ items: ReturBeliRecord[] }>('/api/transaksi/retur-beli'),
        apiFetch<{ items: BayarHutangRecord[] }>('/api/transaksi/bayar-hutang'),
      ]);
      setBarangList(brg.items);
      setSupplierList(sup.items);
      setBootstrap(boot);
      setBeliList(beli.items);
      setReturList(ret.items);
      setBayarList(byr.items);

      if (sup.items.length > 0 && !sup.items.some((s) => Number(s.id) === returSupplierId)) {
        setReturSupplierId(Number(sup.items[0].id));
      }
      if (boot.gudang.length > 0 && !boot.gudang.some((g) => Number(g.id) === returGudangId)) {
        setReturGudangId(Number(boot.gudang[0].id));
      }
      if (brg.items.length > 0 && returBarangId === 0) {
        setReturBarangId(Number(brg.items[0].id));
        setReturHarga(Number(brg.items[0].harga_beli ?? 0));
      }
      const kasCoas = boot.coa.filter((c) => c.tipe === 'ASET' && c.kode.startsWith('1-10'));
      if (kasCoas.length > 0 && hutangCoaId === 0) {
        setHutangCoaId(Number(kasCoas[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data transaksi pembelian.');
    }
  }, [hutangCoaId, returBarangId, returGudangId, returSupplierId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handlePostDraft = async (b: BeliRecord) => {
    try {
      await apiFetch(`/api/transaksi/pembelian/${b.id}/post`, { method: 'POST' });
      showSnackbar(`Draft ${b.no_bukti} berhasil diposting ke stok & HPP.`, 'success');
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting draft.', 'error');
    }
  };

  const handleCancelPembelian = async (alasan: string) => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/transaksi/pembelian/${cancelTarget.id}/batal`, {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar(`Pembelian ${cancelTarget.no_bukti} dibatalkan.`, 'info');
      if (editingBeli?.id === cancelTarget.id) {
        setEditingBeli(null);
      }
      setCancelTarget(null);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membatalkan pembelian.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleSubmitReturBeli = async () => {
    const brg = barangList.find((b) => b.id === returBarangId);
    if (!brg) return;
    setSavingRetur(true);
    try {
      const created = await apiFetch<ReturBeliRecord>('/api/transaksi/retur-beli', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: returTanggal,
          beli_id: returBeliId ? Number(returBeliId) : null,
          supplier_id: Number(returSupplierId),
          gudang_id: Number(returGudangId),
          keterangan: returKet,
          items: [
            {
              barang_id: Number(brg.id),
              satuan_id: Number(brg.satuan_dasar_id),
              qty: Number(returQty),
              harga_satuan: Number(returHarga) || 0,
            },
          ],
        }),
      });
      showSnackbar(`Retur pembelian ${created.no_bukti} berhasil diposting.`, 'success');
      setReturKet('');
      setReturQty(1);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting retur pembelian.', 'error');
    } finally {
      setSavingRetur(false);
    }
  };

  const loadOpenHutang = useCallback(async (supId: number) => {
    try {
      const res = await apiFetch<{ items: OpenHutangItem[] }>(
        `/api/transaksi/hutang-terbuka${supId ? `?supplierId=${supId}` : ''}`
      );
      setOpenHutang(res.items);
      const init: Record<number, number> = {};
      for (const item of res.items) init[item.id] = 0;
      setAllocMap(init);
    } catch {
      setOpenHutang([]);
    }
  }, []);

  useEffect(() => {
    if (tab === 2) {
      loadOpenHutang(hutangSupplierId);
    }
  }, [tab, hutangSupplierId, loadOpenHutang]);

  const totalAlokasiHutang = useMemo(
    () => Object.values(allocMap).reduce((s, v) => s + (Number(v) || 0), 0),
    [allocMap]
  );

  const handleSubmitBayarHutang = async () => {
    const alokasi = Object.entries(allocMap)
      .filter(([, amt]) => Number(amt) > 0)
      .map(([beliId, amt]) => ({ beli_id: Number(beliId), jumlah_bayar: Number(amt) }));
    if (alokasi.length === 0) {
      showSnackbar('Isi nominal pembayaran minimal pada 1 faktur.', 'warning');
      return;
    }
    const targetSupId =
      hutangSupplierId ||
      openHutang.find((o) => o.id === alokasi[0].beli_id)?.supplier_id ||
      (supplierList[0]?.id ?? 1);

    setSavingHutang(true);
    try {
      const created = await apiFetch<BayarHutangRecord>('/api/transaksi/bayar-hutang', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: hutangTanggal,
          supplier_id: Number(targetSupId),
          coa_kas_bank_id: hutangCoaId ? Number(hutangCoaId) : null,
          keterangan: hutangKet,
          alokasi,
        }),
      });
      showSnackbar(`Pembayaran hutang ${created.no_bukti} berhasil disimpan.`, 'success');
      setHutangKet('');
      await Promise.all([loadAll(), loadOpenHutang(hutangSupplierId)]);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran hutang.', 'error');
    } finally {
      setSavingHutang(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
          Pembelian, Retur &amp; Pembayaran Hutang
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Mendukung alur Draft → Posting, diskon bertingkat 3 tingkat, PPN masukan, dan pembaruan HPP rata-rata bergerak otomatis.
        </p>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-2">
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label="Faktur Pembelian" />
          <Tab label={`Retur Pembelian (${returList.length})`} />
          <Tab label={`Pembayaran Hutang (${bayarList.length})`} />
        </Tabs>
      </div>

      {/* TAB 0: PEMBELIAN */}
      {tab === 0 && (
        <div className="space-y-6">
          <TransaksiForm
            mode="pembelian"
            barangList={barangList}
            supplierList={supplierList}
            bootstrap={bootstrap}
            editingRecord={editingBeli}
            onCancelEdit={() => setEditingBeli(null)}
            onReloadBarang={loadAll}
            onSaved={(record) => {
              setEditingBeli(null);
              loadAll();
              const beli = record as BeliRecord;
              if (beli?.status !== 'BATAL' && beli?.details?.some((d) => d.qty > 0)) {
                setLastSavedBeli(beli);
              }
            }}
          />

          {lastSavedBeli && (
            <Alert
              severity="success"
              onClose={() => setLastSavedBeli(null)}
              action={
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<Tag className="w-3.5 h-3.5" />}
                  onClick={() => setLabelTarget(lastSavedBeli)}
                >
                  Cetak Label 127
                </Button>
              }
            >
              Pembelian <strong>{lastSavedBeli.no_bukti}</strong> tersimpan — cetak label harga/barcode (Templat Label 127)?
            </Alert>
          )}

          {/* Purchase List */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-bold font-display">Daftar Transaksi Pembelian</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Bukti</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2">Supplier</th>
                    <th className="py-2 px-2">Faktur Sup.</th>
                    <th className="py-2 px-2 text-right">Total</th>
                    <th className="py-2 px-2 text-right">Sisa Hutang</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 pl-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {beliList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        Belum ada transaksi pembelian.
                      </td>
                    </tr>
                  ) : (
                    beliList.map((b) => {
                      const hasRetur =
                        b.total < 0 || b.details.some((d) => d.qty < 0 || d.is_retur);
                      const supKode = supplierList.find((s) => s.id === b.supplier_id)?.kode;
                      return (
                        <tr
                          key={b.id}
                          className={
                            hasRetur
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                          }
                        >
                          <td className="py-2.5 pr-3 font-tabular font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{b.no_bukti}</span>
                              {hasRetur && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                  RETUR
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 font-tabular">{formatTanggal(b.tanggal)}</td>
                          <td className="py-2.5 px-2">
                            {supKode ? (
                              <span className="font-mono text-[11px] font-semibold text-[#1565C0] dark:text-blue-300 mr-1.5">
                                {supKode}
                              </span>
                            ) : null}
                            {b.supplier_nama}
                          </td>
                          <td className="py-2.5 px-2 font-tabular">{b.no_faktur_supplier || '—'}</td>
                          <td
                            className={`py-2.5 px-2 text-right font-tabular font-semibold ${
                              b.total < 0 ? 'text-rose-600 dark:text-rose-400' : ''
                            }`}
                          >
                            {formatRupiah(b.total)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular">
                            {b.sisa_hutang > 0 ? formatRupiah(b.sisa_hutang) : '—'}
                          </td>
                          <td className="py-2.5 px-2 font-semibold">
                            <span
                              className={
                                b.status === 'POSTED'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : b.status === 'DRAFT'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {b.status}
                            </span>
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            {b.status !== 'BATAL' && b.details.some((d) => d.qty > 0) && (
                              <Tooltip title="Cetak Label Harga (Label 127)">
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => setLabelTarget(b)}
                                >
                                  <Tag className="w-4 h-4" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {isAdmin && b.status !== 'BATAL' && (
                              <Tooltip title="Ubah Pembelian (Administrator)">
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => {
                                    setEditingBeli(b);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                >
                                  <Pencil className="w-4 h-4" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {b.status === 'DRAFT' && (
                              <Tooltip title="Posting Draft ke Stok & HPP">
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => handlePostDraft(b)}
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {b.status !== 'BATAL' && (
                              <Tooltip title="Batalkan Pembelian">
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => setCancelTarget(b)}
                                >
                                  <XCircle className="w-4 h-4" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: RETUR PEMBELIAN */}
      {tab === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3.5">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#1565C0]" />
              Input Retur Pembelian
            </div>

            <div className="grid grid-cols-2 gap-3">
              <RegionalDateField
                label="Tanggal"
                value={returTanggal}
                onChange={(val) => setReturTanggal(val)}
              />
              <FormControl size="small">
                <InputLabel>Gudang Asal</InputLabel>
                <Select label="Gudang Asal" value={returGudangId} onChange={(e) => setReturGudangId(Number(e.target.value))}>
                  {bootstrap.gudang.map((g) => (
                    <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <FormControl size="small" fullWidth>
              <InputLabel>Supplier</InputLabel>
              <Select label="Supplier" value={returSupplierId} onChange={(e) => setReturSupplierId(Number(e.target.value))}>
                {supplierList.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.kode ? `${s.kode} — ${s.nama}` : s.nama}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" fullWidth>
              <InputLabel>Ref Pembelian (Opsional)</InputLabel>
              <Select label="Ref Pembelian (Opsional)" value={returBeliId} onChange={(e) => setReturBeliId(e.target.value)}>
                <MenuItem value="">Tanpa Referensi</MenuItem>
                {beliList
                  .filter((b) => b.status === 'POSTED' && b.supplier_id === returSupplierId)
                  .map((b) => (
                    <MenuItem key={b.id} value={String(b.id)}>
                      {b.no_bukti} ({formatRupiah(b.total)})
                    </MenuItem>
                  ))}
              </Select>
            </FormControl>

            <FormControl size="small" fullWidth>
              <InputLabel>Barang</InputLabel>
              <Select
                label="Barang"
                value={returBarangId}
                onChange={(e) => {
                  const bid = Number(e.target.value);
                  setReturBarangId(bid);
                  const brg = barangList.find((b) => b.id === bid);
                  if (brg) setReturHarga(Number(brg.harga_beli ?? 0));
                }}
              >
                {barangList.map((b) => (
                  <MenuItem key={b.id} value={b.id}>{b.kode} — {b.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Qty Retur"
                type="number"
                size="small"
                value={returQty}
                onChange={(e) => setReturQty(Math.max(0.01, parseFloat(e.target.value) || 0))}
              />
              <TextField
                label="Harga Retur (Rp)"
                type="number"
                size="small"
                value={returHarga}
                onChange={(e) => setReturHarga(Math.max(0, parseFloat(e.target.value) || 0))}
              />
            </div>

            <TextField label="Keterangan" size="small" fullWidth value={returKet} onChange={(e) => setReturKet(e.target.value)} />

            <Button variant="contained" fullWidth onClick={handleSubmitReturBeli} disabled={savingRetur || returBarangId === 0}>
              {savingRetur ? 'Memproses...' : `Posting Retur (${formatRupiah(returQty * returHarga)})`}
            </Button>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Retur Pembelian</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">No. Retur</th>
                  <th className="py-2 px-2">Tanggal</th>
                  <th className="py-2 px-2">Supplier</th>
                  <th className="py-2 px-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {returList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">Belum ada retur pembelian.</td>
                  </tr>
                ) : (
                  returList.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-tabular font-semibold">{r.no_bukti}</td>
                      <td className="py-2.5 px-2 font-tabular">{formatTanggal(r.tanggal)}</td>
                      <td className="py-2.5 px-2">{r.supplier_nama}</td>
                      <td className="py-2.5 px-2 text-right font-tabular font-semibold">{formatRupiah(r.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PEMBAYARAN HUTANG */}
      {tab === 2 && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <Banknote className="w-4 h-4 text-[#1565C0]" />
              Pembayaran Hutang Supplier
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <RegionalDateField
                label="Tanggal Bayar"
                value={hutangTanggal}
                onChange={(val) => setHutangTanggal(val)}
              />
              <FormControl size="small">
                <InputLabel>Filter Supplier</InputLabel>
                <Select label="Filter Supplier" value={hutangSupplierId} onChange={(e) => setHutangSupplierId(Number(e.target.value))}>
                  <MenuItem value={0}>Semua Supplier</MenuItem>
                  {supplierList.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.kode ? `${s.kode} — ${s.nama}` : s.nama}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small">
                <InputLabel>Sumber Dana</InputLabel>
                <Select label="Sumber Dana" value={hutangCoaId} onChange={(e) => setHutangCoaId(Number(e.target.value))}>
                  {bootstrap.coa
                    .filter((c) => c.tipe === 'ASET' && !c.is_header)
                    .map((c) => (
                      <MenuItem key={c.id} value={c.id}>{c.kode} — {c.nama}</MenuItem>
                    ))}
                </Select>
              </FormControl>
              <TextField label="Keterangan" size="small" value={hutangKet} onChange={(e) => setHutangKet(e.target.value)} />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Bukti</th>
                    <th className="py-2 px-2">Supplier</th>
                    <th className="py-2 px-2">Jatuh Tempo</th>
                    <th className="py-2 px-2 text-right">Total</th>
                    <th className="py-2 px-2 text-right">Sisa Hutang</th>
                    <th className="py-2 px-2 text-right w-40">Jumlah Bayar (Rp)</th>
                    <th className="py-2 pl-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {openHutang.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">Tidak ada faktur hutang terbuka.</td>
                    </tr>
                  ) : (
                    openHutang.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2 pr-3 font-tabular font-semibold">{o.no_bukti}</td>
                        <td className="py-2 px-2">{o.supplier_nama}</td>
                        <td className="py-2 px-2 font-tabular">{formatTanggal(o.tgl_jatuh_tempo)}</td>
                        <td className="py-2 px-2 text-right font-tabular">{formatRupiah(o.total)}</td>
                        <td className="py-2 px-2 text-right font-tabular font-semibold text-amber-600">{formatRupiah(o.sisa_hutang)}</td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            max={o.sisa_hutang}
                            value={allocMap[o.id] ?? 0}
                            onChange={(e) =>
                              setAllocMap((prev) => ({
                                ...prev,
                                [o.id]: Math.min(o.sisa_hutang, Math.max(0, parseFloat(e.target.value) || 0)),
                              }))
                            }
                            className="w-32 h-8 px-2 text-right font-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </td>
                        <td className="py-2 pl-2">
                          <Button size="small" onClick={() => setAllocMap((prev) => ({ ...prev, [o.id]: o.sisa_hutang }))}>
                            Lunas
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <div className="text-sm font-tabular">
                Total Pembayaran: <strong className="text-[#1565C0]">{formatRupiah(totalAlokasiHutang)}</strong>
              </div>
              <Button variant="contained" disabled={savingHutang || totalAlokasiHutang <= 0} onClick={handleSubmitBayarHutang}>
                {savingHutang ? 'Menyimpan...' : 'Simpan Pembayaran Hutang'}
              </Button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Pembayaran Hutang</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">No. Bukti</th>
                  <th className="py-2 px-2">Tanggal</th>
                  <th className="py-2 px-2">Supplier</th>
                  <th className="py-2 px-2">Sumber Kas</th>
                  <th className="py-2 px-2 text-right">Total Bayar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bayarList.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pr-3 font-tabular font-semibold">{b.no_bukti}</td>
                    <td className="py-2.5 px-2 font-tabular">{formatTanggal(b.tanggal)}</td>
                    <td className="py-2.5 px-2">{b.supplier_nama}</td>
                    <td className="py-2.5 px-2">{b.coa_kas_nama}</td>
                    <td className="py-2.5 px-2 text-right font-tabular font-semibold">{formatRupiah(b.total_bayar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CancelReasonDialog
        open={Boolean(cancelTarget)}
        title={`Batalkan Pembelian ${cancelTarget?.no_bukti || ''}?`}
        description="Jika pembelian sudah diposting, pembatalan akan membalik stok gudang dan jurnal persediaan."
        submitting={cancelling}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelPembelian}
      />

      <PrintLabel127Dialog
        open={Boolean(labelTarget)}
        beli={labelTarget}
        barangList={barangList}
        supplierList={supplierList}
        onClose={() => setLabelTarget(null)}
      />
    </div>
  );
}
