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
import { Banknote, Pencil, Plus, Printer, RotateCcw, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CancelReasonDialog } from '../components/CancelReasonDialog.tsx';
import { PrintNotaDialog } from '../components/PrintNotaDialog.tsx';
import { RegionalDateField } from '../components/RegionalDateField.tsx';
import { TransaksiForm } from '../components/TransaksiForm.tsx';
import { apiFetch } from '../lib/api.ts';
import { formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type {
  BarangItem,
  KaryawanItem,
  MasterBootstrap,
  PelangganItem,
} from '../types/master.ts';
import type {
  JualRecord,
  OpenPiutangItem,
  ReturJualRecord,
  TerimaPiutangRecord,
} from '../types/transaksi.ts';

const todayIso = todayLocalIso;

export function PenjualanPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const isAdmin = Boolean(user?.is_superadmin);
  const [tab, setTab] = useState(0);

  // Master Lookups
  const [barangList, setBarangList] = useState<BarangItem[]>([]);
  const [pelangganList, setPelangganList] = useState<PelangganItem[]>([]);
  const [karyawanList, setKaryawanList] = useState<KaryawanItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });

  // Transaction History
  const [jualList, setJualList] = useState<JualRecord[]>([]);
  const [returList, setReturList] = useState<ReturJualRecord[]>([]);
  const [terimaList, setTerimaList] = useState<TerimaPiutangRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dialogs & Edit state
  const [printTarget, setPrintTarget] = useState<JualRecord | null>(null);
  const [editingJual, setEditingJual] = useState<JualRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<JualRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // Retur Penjualan Form State
  const [returTanggal, setReturTanggal] = useState(todayIso);
  const [returPelangganId, setReturPelangganId] = useState<number>(1);
  const [returJualId, setReturJualId] = useState<string>('');
  const [returGudangId, setReturGudangId] = useState<number>(1);
  const [returBarangId, setReturBarangId] = useState<number>(0);
  const [returQty, setReturQty] = useState<number>(1);
  const [returHarga, setReturHarga] = useState<number>(0);
  const [returKet, setReturKet] = useState('');
  const [savingRetur, setSavingRetur] = useState(false);

  // Penerimaan Piutang Form State
  const [piutangTanggal, setPiutangTanggal] = useState(todayIso);
  const [piutangPelangganId, setPiutangPelangganId] = useState<number>(0);
  const [piutangCoaId, setPiutangCoaId] = useState<number>(0);
  const [openPiutang, setOpenPiutang] = useState<OpenPiutangItem[]>([]);
  const [allocMap, setAllocMap] = useState<Record<number, number>>({});
  const [piutangKet, setPiutangKet] = useState('');
  const [savingPiutang, setSavingPiutang] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [brg, plg, kry, boot, jual, ret, trm] = await Promise.all([
        apiFetch<{ items: BarangItem[] }>('/api/master/barang'),
        apiFetch<{ items: PelangganItem[] }>('/api/master/pelanggan'),
        apiFetch<{ items: KaryawanItem[] }>('/api/master/karyawan'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
        apiFetch<{ items: JualRecord[] }>('/api/transaksi/penjualan'),
        apiFetch<{ items: ReturJualRecord[] }>('/api/transaksi/retur-jual'),
        apiFetch<{ items: TerimaPiutangRecord[] }>('/api/transaksi/terima-piutang'),
      ]);
      setBarangList(brg.items);
      setPelangganList(plg.items);
      setKaryawanList(kry.items);
      setBootstrap(boot);
      setJualList(jual.items);
      setReturList(ret.items);
      setTerimaList(trm.items);

      if (plg.items.length > 0 && !plg.items.some((p) => Number(p.id) === returPelangganId)) {
        setReturPelangganId(Number(plg.items[0].id));
      }
      if (boot.gudang.length > 0 && !boot.gudang.some((g) => Number(g.id) === returGudangId)) {
        setReturGudangId(Number(boot.gudang[0].id));
      }
      if (brg.items.length > 0 && returBarangId === 0) {
        setReturBarangId(Number(brg.items[0].id));
        setReturHarga(Number(brg.items[0].harga_jual) || 0);
      }
      const kasCoas = boot.coa.filter((c) => c.tipe === 'ASET' && c.kode.startsWith('1-10'));
      if (kasCoas.length > 0 && piutangCoaId === 0) {
        setPiutangCoaId(Number(kasCoas[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data transaksi penjualan.');
    } finally {
      setLoading(false);
    }
  }, [piutangCoaId, returBarangId, returGudangId, returPelangganId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCancelPenjualan = async (alasan: string) => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/transaksi/penjualan/${cancelTarget.id}/batal`, {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar(`Faktur ${cancelTarget.no_bukti} dibatalkan dan stok dipulihkan.`, 'info');
      if (editingJual?.id === cancelTarget.id) {
        setEditingJual(null);
      }
      setCancelTarget(null);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membatalkan faktur.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  // Retur Penjualan Submit
  const handleSubmitRetur = async () => {
    const brg = barangList.find((b) => b.id === returBarangId);
    if (!brg) return;
    setSavingRetur(true);
    try {
      const res = await apiFetch<ReturJualRecord>('/api/transaksi/retur-jual', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: returTanggal,
          jual_id: returJualId ? Number(returJualId) : null,
          pelanggan_id: Number(returPelangganId),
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
      showSnackbar(`Retur ${res.no_bukti} berhasil diposting.`, 'success');
      setReturKet('');
      setReturQty(1);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting retur penjualan.', 'error');
    } finally {
      setSavingRetur(false);
    }
  };

  // Load Open Receivables when selecting customer in tab 3
  const loadOpenPiutang = useCallback(async (plgId: number) => {
    try {
      const res = await apiFetch<{ items: OpenPiutangItem[] }>(
        `/api/transaksi/piutang-terbuka${plgId ? `?pelangganId=${plgId}` : ''}`
      );
      setOpenPiutang(res.items);
      const initAlloc: Record<number, number> = {};
      for (const item of res.items) initAlloc[item.id] = 0;
      setAllocMap(initAlloc);
    } catch {
      setOpenPiutang([]);
    }
  }, []);

  useEffect(() => {
    if (tab === 2) {
      loadOpenPiutang(piutangPelangganId);
    }
  }, [tab, piutangPelangganId, loadOpenPiutang]);

  const totalAlokasiPiutang = useMemo(
    () => Object.values(allocMap).reduce((s, v) => s + (Number(v) || 0), 0),
    [allocMap]
  );

  const handleSubmitPiutang = async () => {
    const alokasi = Object.entries(allocMap)
      .filter(([, amt]) => Number(amt) > 0)
      .map(([jualId, amt]) => ({ jual_id: Number(jualId), jumlah_bayar: Number(amt) }));

    if (alokasi.length === 0) {
      showSnackbar('Isi nominal pelunasan minimal pada 1 faktur.', 'warning');
      return;
    }
    const targetPlgId =
      piutangPelangganId ||
      openPiutang.find((o) => o.id === alokasi[0].jual_id)?.pelanggan_id ||
      (pelangganList[0]?.id ?? 1);

    setSavingPiutang(true);
    try {
      const created = await apiFetch<TerimaPiutangRecord>('/api/transaksi/terima-piutang', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: piutangTanggal,
          pelanggan_id: Number(targetPlgId),
          coa_kas_bank_id: piutangCoaId ? Number(piutangCoaId) : null,
          keterangan: piutangKet,
          alokasi,
        }),
      });
      showSnackbar(`Penerimaan piutang ${created.no_bukti} berhasil disimpan.`, 'success');
      setPiutangKet('');
      await Promise.all([loadAll(), loadOpenPiutang(piutangPelangganId)]);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan penerimaan piutang.', 'error');
    } finally {
      setSavingPiutang(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Penjualan, Retur &amp; Penerimaan Piutang
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Penomoran bukti atomik, penguncian stok konkuren (SELECT FOR UPDATE), dan jurnal otomatis double-entry.
          </p>
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-2">
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label="Kasir & Faktur Penjualan" />
          <Tab label={`Retur Penjualan (${returList.length})`} />
          <Tab label={`Penerimaan Piutang (${terimaList.length})`} />
        </Tabs>
      </div>

      {/* TAB 0: PENJUALAN */}
      {tab === 0 && (
        <div className="space-y-6">
          <TransaksiForm
            mode="penjualan"
            barangList={barangList}
            pelangganList={pelangganList}
            karyawanList={karyawanList}
            bootstrap={bootstrap}
            editingRecord={editingJual}
            onCancelEdit={() => setEditingJual(null)}
            onReloadBarang={loadAll}
            onSaved={() => {
              setEditingJual(null);
              loadAll();
            }}
            onPrint={(created) => setPrintTarget(created)}
          />

          {/* Invoice History */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <h3 className="text-sm font-bold font-display">Daftar Faktur Penjualan</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-3">No. Faktur</th>
                    <th className="py-2.5 px-2">Tanggal</th>
                    <th className="py-2.5 px-2">Pelanggan</th>
                    <th className="py-2.5 px-2">Bayar</th>
                    <th className="py-2.5 px-2 text-right">Total</th>
                    <th className="py-2.5 px-2 text-right">Sisa Piutang</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 pl-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {!loading && jualList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        Belum ada transaksi penjualan.
                      </td>
                    </tr>
                  ) : (
                    jualList.map((j) => {
                      const hasRetur =
                        j.total < 0 || j.details.some((d) => d.qty < 0 || d.is_retur);
                      return (
                        <tr
                          key={j.id}
                          className={
                            hasRetur
                              ? 'bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-50/80 dark:hover:bg-rose-950/35'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }
                        >
                          <td className="py-2.5 pr-3 font-tabular font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{j.no_bukti}</span>
                              {hasRetur && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                  RETUR
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 font-tabular">{formatTanggal(j.tanggal)}</td>
                          <td className="py-2.5 px-2">{j.pelanggan_nama}</td>
                          <td className="py-2.5 px-2">{j.cara_bayar}</td>
                          <td
                            className={`py-2.5 px-2 text-right font-tabular font-semibold ${
                              j.total < 0 ? 'text-rose-600 dark:text-rose-400' : ''
                            }`}
                          >
                            {formatRupiah(j.total)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-tabular">
                            {j.sisa_piutang > 0 ? formatRupiah(j.sisa_piutang) : '—'}
                          </td>
                          <td className="py-2.5 px-2 font-semibold">
                            <span
                              className={
                                j.status === 'LUNAS'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : j.status === 'BELUM_LUNAS'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {j.status === 'BELUM_LUNAS'
                                ? 'Belum Lunas'
                                : j.status === 'LUNAS'
                                  ? 'Lunas'
                                  : 'Batal'}
                            </span>
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            <Tooltip title="Cetak Nota">
                              <IconButton size="small" onClick={() => setPrintTarget(j)}>
                                <Printer className="w-3.5 h-3.5" />
                              </IconButton>
                            </Tooltip>
                            {isAdmin && j.status !== 'BATAL' && (
                              <Tooltip title="Ubah Transaksi (Administrator)">
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => {
                                    setEditingJual(j);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {j.status !== 'BATAL' && (
                              <Tooltip title="Batalkan Faktur">
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => setCancelTarget(j)}
                                >
                                  <XCircle className="w-3.5 h-3.5" />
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

      {/* TAB 1: RETUR PENJUALAN */}
      {tab === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3.5">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#1565C0]" />
              Input Retur Penjualan
            </div>

            <div className="grid grid-cols-2 gap-3">
              <RegionalDateField
                label="Tanggal"
                value={returTanggal}
                onChange={(val) => setReturTanggal(val)}
              />
              <FormControl size="small">
                <InputLabel>Gudang Kembali</InputLabel>
                <Select
                  label="Gudang Kembali"
                  value={returGudangId}
                  onChange={(e) => setReturGudangId(Number(e.target.value))}
                >
                  {bootstrap.gudang.map((g) => (
                    <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <FormControl size="small" fullWidth>
              <InputLabel>Pelanggan</InputLabel>
              <Select
                label="Pelanggan"
                value={returPelangganId}
                onChange={(e) => setReturPelangganId(Number(e.target.value))}
              >
                {pelangganList.map((p) => (
                  <MenuItem key={p.id} value={p.id}>{p.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" fullWidth>
              <InputLabel>Faktur Asal (Opsional)</InputLabel>
              <Select
                label="Faktur Asal (Opsional)"
                value={returJualId}
                onChange={(e) => setReturJualId(e.target.value)}
              >
                <MenuItem value="">Retur Tanpa Referensi</MenuItem>
                {jualList
                  .filter((j) => j.status !== 'BATAL' && j.pelanggan_id === returPelangganId)
                  .map((j) => (
                    <MenuItem key={j.id} value={String(j.id)}>
                      {j.no_bukti} ({formatRupiah(j.total)})
                    </MenuItem>
                  ))}
              </Select>
            </FormControl>

            <FormControl size="small" fullWidth>
              <InputLabel>Barang Diretur</InputLabel>
              <Select
                label="Barang Diretur"
                value={returBarangId}
                onChange={(e) => {
                  const bid = Number(e.target.value);
                  setReturBarangId(bid);
                  const brg = barangList.find((b) => b.id === bid);
                  if (brg) setReturHarga(Number(brg.harga_jual) || 0);
                }}
              >
                {barangList.map((b) => (
                  <MenuItem key={b.id} value={b.id}>
                    {b.kode} — {b.nama}
                  </MenuItem>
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

            <TextField
              label="Keterangan"
              size="small"
              fullWidth
              value={returKet}
              onChange={(e) => setReturKet(e.target.value)}
            />

            <Button
              variant="contained"
              fullWidth
              startIcon={<Plus className="w-4 h-4" />}
              onClick={handleSubmitRetur}
              disabled={savingRetur || returBarangId === 0}
            >
              {savingRetur ? 'Memproses...' : `Posting Retur (${formatRupiah(returQty * returHarga)})`}
            </Button>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Retur Penjualan</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Retur</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2">Pelanggan</th>
                    <th className="py-2 px-2">Ref Faktur</th>
                    <th className="py-2 px-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {returList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Belum ada transaksi retur penjualan.
                      </td>
                    </tr>
                  ) : (
                    returList.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-tabular font-semibold">{r.no_bukti}</td>
                        <td className="py-2.5 px-2 font-tabular">{formatTanggal(r.tanggal)}</td>
                        <td className="py-2.5 px-2">{r.pelanggan_nama}</td>
                        <td className="py-2.5 px-2 font-tabular">{r.ref_no_bukti || '—'}</td>
                        <td className="py-2.5 px-2 text-right font-tabular font-semibold">
                          {formatRupiah(r.total)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PENERIMAAN PIUTANG */}
      {tab === 2 && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <Banknote className="w-4 h-4 text-[#1565C0]" />
              Pelunasan Piutang Pelanggan
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <RegionalDateField
                label="Tanggal Bayar"
                value={piutangTanggal}
                onChange={(val) => setPiutangTanggal(val)}
              />
              <FormControl size="small">
                <InputLabel>Filter Pelanggan</InputLabel>
                <Select
                  label="Filter Pelanggan"
                  value={piutangPelangganId}
                  onChange={(e) => setPiutangPelangganId(Number(e.target.value))}
                >
                  <MenuItem value={0}>Semua Pelanggan</MenuItem>
                  {pelangganList.map((p) => (
                    <MenuItem key={p.id} value={p.id}>{p.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small">
                <InputLabel>Masuk ke Akun</InputLabel>
                <Select
                  label="Masuk ke Akun"
                  value={piutangCoaId}
                  onChange={(e) => setPiutangCoaId(Number(e.target.value))}
                >
                  {bootstrap.coa
                    .filter((c) => c.tipe === 'ASET' && !c.is_header)
                    .map((c) => (
                      <MenuItem key={c.id} value={c.id}>
                        {c.kode} — {c.nama}
                      </MenuItem>
                    ))}
                </Select>
              </FormControl>
              <TextField
                label="Keterangan"
                size="small"
                value={piutangKet}
                onChange={(e) => setPiutangKet(e.target.value)}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Faktur</th>
                    <th className="py-2 px-2">Pelanggan</th>
                    <th className="py-2 px-2">Jatuh Tempo</th>
                    <th className="py-2 px-2 text-right">Total Faktur</th>
                    <th className="py-2 px-2 text-right">Sisa Piutang</th>
                    <th className="py-2 px-2 text-right w-40">Jumlah Bayar (Rp)</th>
                    <th className="py-2 pl-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {openPiutang.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Tidak ada faktur piutang yang belum lunas.
                      </td>
                    </tr>
                  ) : (
                    openPiutang.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2 pr-3 font-tabular font-semibold">{o.no_bukti}</td>
                        <td className="py-2 px-2">{o.pelanggan_nama}</td>
                        <td className="py-2 px-2 font-tabular">{formatTanggal(o.tgl_jatuh_tempo)}</td>
                        <td className="py-2 px-2 text-right font-tabular">{formatRupiah(o.total)}</td>
                        <td className="py-2 px-2 text-right font-tabular font-semibold text-amber-600">
                          {formatRupiah(o.sisa_piutang)}
                        </td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            min="0"
                            max={o.sisa_piutang}
                            value={allocMap[o.id] ?? 0}
                            onChange={(e) =>
                              setAllocMap((prev) => ({
                                ...prev,
                                [o.id]: Math.min(o.sisa_piutang, Math.max(0, parseFloat(e.target.value) || 0)),
                              }))
                            }
                            className="w-32 h-8 px-2 text-right font-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </td>
                        <td className="py-2 pl-2">
                          <Button
                            size="small"
                            onClick={() => setAllocMap((prev) => ({ ...prev, [o.id]: o.sisa_piutang }))}
                          >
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
                Total Diterima: <strong className="text-[#1565C0]">{formatRupiah(totalAlokasiPiutang)}</strong>
              </div>
              <Button
                variant="contained"
                disabled={savingPiutang || totalAlokasiPiutang <= 0}
                onClick={handleSubmitPiutang}
              >
                {savingPiutang ? 'Menyimpan...' : 'Simpan Penerimaan Piutang'}
              </Button>
            </div>
          </div>

          {/* History Terima Piutang */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Penerimaan Piutang</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Bukti</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2">Pelanggan</th>
                    <th className="py-2 px-2">Akun Kas/Bank</th>
                    <th className="py-2 px-2 text-right">Total Diterima</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {terimaList.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 pr-3 font-tabular font-semibold">{t.no_bukti}</td>
                      <td className="py-2.5 px-2 font-tabular">{formatTanggal(t.tanggal)}</td>
                      <td className="py-2.5 px-2">{t.pelanggan_nama}</td>
                      <td className="py-2.5 px-2">{t.coa_kas_nama}</td>
                      <td className="py-2.5 px-2 text-right font-tabular font-semibold text-emerald-600">
                        {formatRupiah(t.total_terima)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <PrintNotaDialog
        open={Boolean(printTarget)}
        faktur={printTarget}
        onClose={() => setPrintTarget(null)}
      />

      <CancelReasonDialog
        open={Boolean(cancelTarget)}
        title={`Batalkan Faktur ${cancelTarget?.no_bukti || ''}?`}
        description="Pembatalan akan mengembalikan stok ke gudang dan membuat jurnal pembalik otomatis."
        submitting={cancelling}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelPenjualan}
      />
    </div>
  );
}
