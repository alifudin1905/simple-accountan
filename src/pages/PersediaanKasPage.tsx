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
import {
  ArrowLeftRight,
  BookOpen,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CancelReasonDialog } from '../components/CancelReasonDialog.tsx';
import { RegionalDateField } from '../components/RegionalDateField.tsx';
import { apiFetch } from '../lib/api.ts';
import { formatAngka, formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, MasterBootstrap } from '../types/master.ts';
import type {
  JurnalRecord,
  KartuStokEntry,
  KasRecord,
  MutasiRecord,
  TutupBukuStatus,
} from '../types/transaksi.ts';

const todayIso = todayLocalIso;

export function PersediaanKasPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const [tab, setTab] = useState(0);

  const [barangList, setBarangList] = useState<BarangItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });
  const [mutasiList, setMutasiList] = useState<MutasiRecord[]>([]);
  const [kartuStok, setKartuStok] = useState<KartuStokEntry[]>([]);
  const [kasList, setKasList] = useState<KasRecord[]>([]);
  const [jurnalList, setJurnalList] = useState<JurnalRecord[]>([]);
  const [tutupBuku, setTutupBuku] = useState<TutupBukuStatus>({ tgl_tutup_buku_terakhir: null, history: [] });
  const [error, setError] = useState<string | null>(null);

  // Mutasi Form
  const [mutTanggal, setMutTanggal] = useState(todayIso);
  const [mutAsalId, setMutAsalId] = useState<number>(1);
  const [mutTujuanId, setMutTujuanId] = useState<number>(1);
  const [mutBarangId, setMutBarangId] = useState<number>(0);
  const [mutQty, setMutQty] = useState<number>(1);
  const [mutKet, setMutKet] = useState('');
  const [savingMutasi, setSavingMutasi] = useState(false);

  // Kartu Stok Filter
  const [ksBarangFilter, setKsBarangFilter] = useState<number>(0);

  // Kas Form
  const [kasTanggal, setKasTanggal] = useState(todayIso);
  const [kasJenis, setKasJenis] = useState<'MASUK' | 'KELUAR'>('KELUAR');
  const [kasCoaId, setKasCoaId] = useState<number>(0);
  const [kasLawanId, setKasLawanId] = useState<number>(0);
  const [kasNominal, setKasNominal] = useState<number>(0);
  const [kasKet, setKasKet] = useState('');
  const [savingKas, setSavingKas] = useState(false);
  const [cancelKasTarget, setCancelKasTarget] = useState<KasRecord | null>(null);

  // Jurnal Umum Form
  const [juTanggal, setJuTanggal] = useState(todayIso);
  const [juKet, setJuKet] = useState('');
  const [juLines, setJuLines] = useState<Array<{ key: string; coa_id: number; debet: number; kredit: number; keterangan: string }>>([]);
  const [savingJu, setSavingJu] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<JurnalRecord | null>(null);

  // Tutup Buku Form
  const [tbSampai, setTbSampai] = useState(todayIso);
  const [tbCatatan, setTbCatatan] = useState('');
  const [savingTb, setSavingTb] = useState(false);
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [brg, boot, mut, ks, kas, jur, tb] = await Promise.all([
        apiFetch<{ items: BarangItem[] }>('/api/master/barang'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
        apiFetch<{ items: MutasiRecord[] }>('/api/transaksi/mutasi'),
        apiFetch<{ items: KartuStokEntry[] }>(`/api/transaksi/kartu-stok${ksBarangFilter ? `?barangId=${ksBarangFilter}` : ''}`),
        apiFetch<{ items: KasRecord[] }>('/api/transaksi/kas'),
        apiFetch<{ items: JurnalRecord[] }>('/api/transaksi/jurnal'),
        apiFetch<TutupBukuStatus>('/api/transaksi/tutup-buku'),
      ]);
      setBarangList(brg.items);
      setBootstrap(boot);
      setMutasiList(mut.items);
      setKartuStok(ks.items);
      setKasList(kas.items);
      setJurnalList(jur.items);
      setTutupBuku(tb);

      if (boot.gudang.length > 0) {
        if (!boot.gudang.some((g) => Number(g.id) === mutAsalId)) setMutAsalId(Number(boot.gudang[0].id));
        if (!boot.gudang.some((g) => Number(g.id) === mutTujuanId)) {
          setMutTujuanId(Number(boot.gudang[1]?.id ?? boot.gudang[0].id));
        }
      }
      if (brg.items.length > 0 && mutBarangId === 0) {
        setMutBarangId(Number(brg.items[0].id));
      }
      if (boot.coa.length > 1) {
        if (kasCoaId === 0) {
          const kasAcc = boot.coa.find((c) => c.kode.startsWith('1-10')) ?? boot.coa[0];
          setKasCoaId(Number(kasAcc.id));
        }
        if (kasLawanId === 0) {
          const bebanAcc = boot.coa.find((c) => c.tipe === 'BEBAN') ?? boot.coa[1];
          setKasLawanId(Number(bebanAcc.id));
        }
        if (juLines.length === 0) {
          setJuLines([
            { key: '1', coa_id: Number(boot.coa[0].id), debet: 0, kredit: 0, keterangan: '' },
            { key: '2', coa_id: Number(boot.coa[boot.coa.length - 1].id), debet: 0, kredit: 0, keterangan: '' },
          ]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data persediaan & akuntansi.');
    }
  }, [juLines.length, kasCoaId, kasLawanId, ksBarangFilter, mutAsalId, mutBarangId, mutTujuanId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const getStokDiGudang = useCallback(
    (b: BarangItem, gdgId: number) => b.stok_per_gudang.find((s) => s.gudang_id === gdgId)?.qty ?? 0,
    []
  );

  const handleSubmitMutasi = async () => {
    const brg = barangList.find((b) => b.id === mutBarangId);
    if (!brg) return;
    setSavingMutasi(true);
    try {
      const created = await apiFetch<MutasiRecord>('/api/transaksi/mutasi', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: mutTanggal,
          gudang_asal_id: Number(mutAsalId),
          gudang_tujuan_id: Number(mutTujuanId),
          keterangan: mutKet,
          items: [{ barang_id: Number(brg.id), satuan_id: Number(brg.satuan_dasar_id), qty: Number(mutQty) }],
        }),
      });
      showSnackbar(`Mutasi gudang ${created.no_bukti} berhasil diposting.`, 'success');
      setMutKet('');
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memproses mutasi gudang.', 'error');
    } finally {
      setSavingMutasi(false);
    }
  };

  const handleSubmitKas = async () => {
    if (kasNominal <= 0) {
      showSnackbar('Nominal kas harus lebih dari 0.', 'warning');
      return;
    }
    setSavingKas(true);
    try {
      const created = await apiFetch<KasRecord>('/api/transaksi/kas', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: kasTanggal,
          jenis: kasJenis,
          coa_kas_id: Number(kasCoaId),
          coa_lawan_id: Number(kasLawanId),
          nominal: Number(kasNominal),
          status: 'POSTED',
          keterangan: kasKet,
        }),
      });
      showSnackbar(`Transaksi kas ${created.no_bukti} diposting.`, 'success');
      setKasNominal(0);
      setKasKet('');
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting transaksi kas.', 'error');
    } finally {
      setSavingKas(false);
    }
  };

  const handleCancelKas = async (alasan: string) => {
    if (!cancelKasTarget) return;
    try {
      await apiFetch(`/api/transaksi/kas/${cancelKasTarget.id}/batal`, {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar(`Transaksi kas ${cancelKasTarget.no_bukti} dibatalkan.`, 'info');
      setCancelKasTarget(null);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membatalkan kas.', 'error');
    }
  };

  const juTotals = useMemo(() => {
    const debet = juLines.reduce((s, l) => s + Number(l.debet || 0), 0);
    const kredit = juLines.reduce((s, l) => s + Number(l.kredit || 0), 0);
    return { debet, kredit, balanced: debet > 0 && Math.abs(debet - kredit) < 0.01 };
  }, [juLines]);

  const handleSubmitJurnalUmum = async () => {
    if (!juTotals.balanced) {
      showSnackbar('Total Debet dan Kredit harus seimbang serta > 0.', 'warning');
      return;
    }
    setSavingJu(true);
    try {
      const created = await apiFetch<JurnalRecord>('/api/transaksi/jurnal', {
        method: 'POST',
        body: JSON.stringify({
          tanggal: juTanggal,
          keterangan: juKet,
          lines: juLines.map((l) => ({
            coa_id: Number(l.coa_id),
            debet: Number(l.debet) || 0,
            kredit: Number(l.kredit) || 0,
            keterangan: l.keterangan,
          })),
        }),
      });
      showSnackbar(`Jurnal umum ${created.no_bukti} berhasil diposting.`, 'success');
      setJuKet('');
      setJuLines((prev) => prev.map((l) => ({ ...l, debet: 0, kredit: 0, keterangan: '' })));
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting jurnal umum.', 'error');
    } finally {
      setSavingJu(false);
    }
  };

  const handleReverseJurnal = async (alasan: string) => {
    if (!reverseTarget) return;
    try {
      await apiFetch(`/api/transaksi/jurnal/${reverseTarget.id}/balik`, {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar(`Jurnal pembalik untuk ${reverseTarget.no_bukti} telah dibuat.`, 'info');
      setReverseTarget(null);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membalik jurnal.', 'error');
    }
  };

  const handleTutupBuku = async () => {
    setSavingTb(true);
    try {
      const res = await apiFetch<{ tgl_tutup_buku_terakhir: string }>('/api/transaksi/tutup-buku', {
        method: 'POST',
        body: JSON.stringify({ periode_sampai: tbSampai, catatan: tbCatatan }),
      });
      showSnackbar(`Periode s.d. ${formatTanggal(res.tgl_tutup_buku_terakhir)} resmi ditutup.`, 'success');
      setTbCatatan('');
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal melakukan tutup buku.', 'error');
    } finally {
      setSavingTb(false);
    }
  };

  const handleReopenBuku = async (alasan: string) => {
    try {
      await apiFetch('/api/transaksi/tutup-buku/buka-ulang', {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar('Periode tutup buku terakhir berhasil dibuka ulang.', 'info');
      setReopenDialogOpen(false);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membuka ulang periode.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
          Persediaan, Kas, Jurnal Umum &amp; Tutup Buku
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Mutasi antar gudang, kartu stok real-time, kas masuk/keluar, jurnal manual/pembalik, dan kunci periode akuntansi.
        </p>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-2">
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label="Mutasi Gudang" />
          <Tab label="Kartu Stok" />
          <Tab label="Kas Masuk & Keluar" />
          <Tab label="Jurnal & Tutup Buku" />
        </Tabs>
      </div>

      {/* TAB 0: MUTASI ANTAR GUDANG */}
      {tab === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3.5">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#1565C0]" />
              Mutasi Antar Gudang
            </div>
            {bootstrap.gudang.length < 2 && (
              <Alert severity="info">
                Tambah minimal 2 gudang di menu <strong>Master → Gudang, Kategori &amp; COA</strong> untuk memindahkan stok antar gudang.
              </Alert>
            )}
            <RegionalDateField
              label="Tanggal"
              fullWidth
              value={mutTanggal}
              onChange={(val) => setMutTanggal(val)}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormControl size="small">
                <InputLabel>Gudang Asal</InputLabel>
                <Select label="Gudang Asal" value={mutAsalId} onChange={(e) => setMutAsalId(Number(e.target.value))}>
                  {bootstrap.gudang.map((g) => (
                    <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small">
                <InputLabel>Gudang Tujuan</InputLabel>
                <Select label="Gudang Tujuan" value={mutTujuanId} onChange={(e) => setMutTujuanId(Number(e.target.value))}>
                  {bootstrap.gudang.map((g) => (
                    <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>
            <FormControl size="small" fullWidth>
              <InputLabel>Barang</InputLabel>
              <Select label="Barang" value={mutBarangId} onChange={(e) => setMutBarangId(Number(e.target.value))}>
                {barangList.map((b) => (
                  <MenuItem key={b.id} value={b.id}>
                    {b.kode} — {b.nama} (Stok asal: {formatAngka(getStokDiGudang(b, mutAsalId))})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Qty Mutasi (Satuan Dasar)"
              type="number"
              size="small"
              fullWidth
              value={mutQty}
              onChange={(e) => setMutQty(Math.max(0.01, parseFloat(e.target.value) || 0))}
            />
            <TextField label="Keterangan" size="small" fullWidth value={mutKet} onChange={(e) => setMutKet(e.target.value)} />
            <Button
              variant="contained"
              fullWidth
              disabled={savingMutasi || mutAsalId === mutTujuanId || mutBarangId === 0}
              onClick={handleSubmitMutasi}
            >
              {savingMutasi ? 'Memproses...' : 'Posting Mutasi Gudang'}
            </Button>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Mutasi Gudang</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">No. Bukti</th>
                  <th className="py-2 px-2">Tanggal</th>
                  <th className="py-2 px-2">Asal → Tujuan</th>
                  <th className="py-2 px-2">Barang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {mutasiList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">Belum ada mutasi antar gudang.</td>
                  </tr>
                ) : (
                  mutasiList.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3 font-tabular font-semibold">{m.no_bukti}</td>
                      <td className="py-2.5 px-2 font-tabular">{formatTanggal(m.tanggal)}</td>
                      <td className="py-2.5 px-2">{m.gudang_asal_nama} → {m.gudang_tujuan_nama}</td>
                      <td className="py-2.5 px-2">
                        {m.details.map((d) => `${d.barang_nama} (${formatAngka(d.qty)} ${d.satuan_kode})`).join(', ')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 1: KARTU STOK */}
      {tab === 1 && (
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-bold font-display">Mutasi Kartu Stok</h3>
            <FormControl size="small" sx={{ minWidth: 260 }}>
              <InputLabel>Filter Barang</InputLabel>
              <Select
                label="Filter Barang"
                value={ksBarangFilter}
                onChange={(e) => setKsBarangFilter(Number(e.target.value))}
              >
                <MenuItem value={0}>Semua Barang</MenuItem>
                {barangList.map((b) => (
                  <MenuItem key={b.id} value={b.id}>{b.kode} — {b.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="py-2 px-2">No. Bukti</th>
                  <th className="py-2 px-2">Jenis</th>
                  <th className="py-2 px-2">Barang</th>
                  <th className="py-2 px-2">Gudang</th>
                  <th className="py-2 px-2 text-right">Masuk</th>
                  <th className="py-2 px-2 text-right">Keluar</th>
                  <th className="py-2 px-2 text-right">Saldo</th>
                  <th className="py-2 pl-2 text-right">HPP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {kartuStok.map((k) => {
                  const isRetur = k.jenis_transaksi === 'RETUR_JUAL' || k.jenis_transaksi === 'RETUR_BELI';
                  return (
                    <tr
                      key={k.id}
                      className={isRetur ? 'bg-rose-50/50 dark:bg-rose-950/20' : ''}
                    >
                      <td className="py-2 pr-3 font-tabular">{formatTanggal(k.tanggal)}</td>
                      <td className="py-2 px-2 font-tabular font-semibold">{k.no_bukti}</td>
                      <td className="py-2 px-2">
                        {isRetur ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200">
                            {k.jenis_transaksi === 'RETUR_JUAL' ? 'RETUR JUAL' : 'RETUR BELI'}
                          </span>
                        ) : (
                          k.jenis_transaksi
                        )}
                      </td>
                      <td className="py-2 px-2">{k.barang_nama}</td>
                      <td className="py-2 px-2">{k.gudang_nama}</td>
                      <td className="py-2 px-2 text-right font-tabular text-emerald-600">
                        {k.qty_masuk > 0 ? `+${formatAngka(k.qty_masuk)}` : '—'}
                      </td>
                      <td className="py-2 px-2 text-right font-tabular text-red-600">
                        {k.qty_keluar > 0 ? `-${formatAngka(k.qty_keluar)}` : '—'}
                      </td>
                      <td className="py-2 px-2 text-right font-tabular font-bold">
                        {formatAngka(k.saldo_akhir)} {k.satuan_kode}
                      </td>
                      <td className="py-2 pl-2 text-right font-tabular">{formatRupiah(k.hpp_satuan)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: KAS MASUK & KELUAR */}
      {tab === 2 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3.5">
            <div className="text-sm font-bold font-display flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#1565C0]" />
              Input Kas Masuk / Keluar
            </div>
            <div className="grid grid-cols-2 gap-3">
              <RegionalDateField
                label="Tanggal"
                value={kasTanggal}
                onChange={(val) => setKasTanggal(val)}
              />
              <FormControl size="small">
                <InputLabel>Jenis</InputLabel>
                <Select label="Jenis" value={kasJenis} onChange={(e) => setKasJenis(e.target.value as 'MASUK' | 'KELUAR')}>
                  <MenuItem value="MASUK">Kas Masuk</MenuItem>
                  <MenuItem value="KELUAR">Kas Keluar</MenuItem>
                </Select>
              </FormControl>
            </div>
            <FormControl size="small" fullWidth>
              <InputLabel>Akun Kas / Bank</InputLabel>
              <Select label="Akun Kas / Bank" value={kasCoaId} onChange={(e) => setKasCoaId(Number(e.target.value))}>
                {bootstrap.coa
                  .filter((c) => c.tipe === 'ASET' && !c.is_header)
                  .map((c) => (
                    <MenuItem key={c.id} value={c.id}>{c.kode} — {c.nama}</MenuItem>
                  ))}
              </Select>
            </FormControl>
            <FormControl size="small" fullWidth>
              <InputLabel>Akun Lawan</InputLabel>
              <Select label="Akun Lawan" value={kasLawanId} onChange={(e) => setKasLawanId(Number(e.target.value))}>
                {bootstrap.coa
                  .filter((c) => !c.is_header)
                  .map((c) => (
                    <MenuItem key={c.id} value={c.id}>{c.kode} — {c.nama}</MenuItem>
                  ))}
              </Select>
            </FormControl>
            <TextField
              label="Nominal (Rp)"
              type="number"
              size="small"
              fullWidth
              value={kasNominal}
              onChange={(e) => setKasNominal(Math.max(0, parseFloat(e.target.value) || 0))}
            />
            <TextField label="Keterangan" size="small" fullWidth value={kasKet} onChange={(e) => setKasKet(e.target.value)} />
            <Button variant="contained" fullWidth disabled={savingKas || kasNominal <= 0} onClick={handleSubmitKas}>
              {savingKas ? 'Menyimpan...' : `Posting Kas ${kasJenis}`}
            </Button>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Riwayat Kas Masuk &amp; Keluar</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">No. Bukti</th>
                  <th className="py-2 px-2">Tanggal</th>
                  <th className="py-2 px-2">Jenis</th>
                  <th className="py-2 px-2">Akun Lawan</th>
                  <th className="py-2 px-2 text-right">Nominal</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 pl-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {kasList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">Belum ada transaksi kas.</td>
                  </tr>
                ) : (
                  kasList.map((k) => (
                    <tr key={k.id}>
                      <td className="py-2.5 pr-3 font-tabular font-semibold">{k.no_bukti}</td>
                      <td className="py-2.5 px-2 font-tabular">{formatTanggal(k.tanggal)}</td>
                      <td className="py-2.5 px-2 font-semibold">
                        <span className={k.jenis === 'MASUK' ? 'text-emerald-600' : 'text-amber-600'}>
                          {k.jenis}
                        </span>
                      </td>
                      <td className="py-2.5 px-2">{k.coa_lawan_nama}</td>
                      <td className="py-2.5 px-2 text-right font-tabular font-semibold">{formatRupiah(k.nominal)}</td>
                      <td className="py-2.5 px-2">{k.status}</td>
                      <td className="py-2.5 pl-2 text-right">
                        {k.status !== 'BATAL' && (
                          <Tooltip title="Batalkan Transaksi Kas">
                            <IconButton size="small" color="error" onClick={() => setCancelKasTarget(k)}>
                              <XCircle className="w-3.5 h-3.5" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: JURNAL UMUM & TUTUP BUKU */}
      {tab === 3 && (
        <div className="space-y-5">
          {/* Tutup Buku Card */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold font-display flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#1565C0]" />
                  Tutup Buku Periode Akuntansi
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Status periode terkunci:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {tutupBuku.tgl_tutup_buku_terakhir
                      ? `s.d. ${formatTanggal(tutupBuku.tgl_tutup_buku_terakhir)}`
                      : 'Belum ada periode ditutup'}
                  </strong>
                </p>
              </div>
              {tutupBuku.tgl_tutup_buku_terakhir && (
                <Button
                  size="small"
                  variant="outlined"
                  color="warning"
                  startIcon={<LockOpen className="w-4 h-4" />}
                  onClick={() => setReopenDialogOpen(true)}
                >
                  Buka Ulang Periode Terakhir
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <RegionalDateField
                label="Tutup Buku Sampai Tanggal"
                value={tbSampai}
                onChange={(val) => setTbSampai(val)}
              />
              <TextField
                label="Catatan Tutup Buku"
                size="small"
                value={tbCatatan}
                onChange={(e) => setTbCatatan(e.target.value)}
              />
              <Button variant="contained" disabled={savingTb} onClick={handleTutupBuku}>
                {savingTb ? 'Memproses...' : 'Tutup Buku Periode'}
              </Button>
            </div>
          </div>

          {/* Jurnal Umum Form */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold font-display flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#1565C0]" />
                Input Jurnal Umum (Double-Entry)
              </div>
              <Button
                size="small"
                variant="outlined"
                startIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setJuLines((prev) => [
                    ...prev,
                    { key: String(Date.now()), coa_id: bootstrap.coa[0]?.id ?? 1, debet: 0, kredit: 0, keterangan: '' },
                  ])
                }
              >
                Tambah Baris
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <RegionalDateField
                label="Tanggal"
                value={juTanggal}
                onChange={(val) => setJuTanggal(val)}
              />
              <div className="sm:col-span-2">
                <TextField
                  label="Keterangan Jurnal"
                  size="small"
                  fullWidth
                  value={juKet}
                  onChange={(e) => setJuKet(e.target.value)}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-2">Akun COA</th>
                    <th className="py-2 px-2 w-36 text-right">Debet (Rp)</th>
                    <th className="py-2 px-2 w-36 text-right">Kredit (Rp)</th>
                    <th className="py-2 px-2">Catatan Baris</th>
                    <th className="py-2 pl-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {juLines.map((l, idx) => (
                    <tr key={l.key}>
                      <td className="py-2 pr-2">
                        <select
                          value={l.coa_id}
                          onChange={(e) => {
                            const cid = Number(e.target.value);
                            setJuLines((prev) => prev.map((r, i) => (i === idx ? { ...r, coa_id: cid } : r)));
                          }}
                          className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {bootstrap.coa
                            .filter((c) => !c.is_header)
                            .map((c) => (
                              <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>
                            ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          value={l.debet}
                          onChange={(e) => {
                            const v = Math.max(0, parseFloat(e.target.value) || 0);
                            setJuLines((prev) => prev.map((r, i) => (i === idx ? { ...r, debet: v } : r)));
                          }}
                          className="w-32 h-8 px-2 text-right font-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          value={l.kredit}
                          onChange={(e) => {
                            const v = Math.max(0, parseFloat(e.target.value) || 0);
                            setJuLines((prev) => prev.map((r, i) => (i === idx ? { ...r, kredit: v } : r)));
                          }}
                          className="w-32 h-8 px-2 text-right font-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={l.keterangan}
                          onChange={(e) =>
                            setJuLines((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, keterangan: e.target.value } : r))
                            )
                          }
                          className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </td>
                      <td className="py-2 pl-2">
                        {juLines.length > 2 && (
                          <IconButton size="small" color="error" onClick={() => setJuLines((prev) => prev.filter((_, i) => i !== idx))}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </IconButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <div className="text-xs font-tabular space-x-4">
                <span>Total Debet: <strong>{formatRupiah(juTotals.debet)}</strong></span>
                <span>Total Kredit: <strong>{formatRupiah(juTotals.kredit)}</strong></span>
                <span className={juTotals.balanced ? 'text-emerald-600 font-semibold' : 'text-red-600 font-semibold'}>
                  {juTotals.balanced ? 'Seimbang' : 'Belum Seimbang'}
                </span>
              </div>
              <Button variant="contained" disabled={savingJu || !juTotals.balanced || !juKet.trim()} onClick={handleSubmitJurnalUmum}>
                {savingJu ? 'Memposting...' : 'Posting Jurnal Umum'}
              </Button>
            </div>
          </div>

          {/* Ledger / Journals History */}
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h3 className="text-sm font-bold font-display mb-3">Buku Jurnal (Otomatis &amp; Manual)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">No. Jurnal</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2">Sumber</th>
                    <th className="py-2 px-2">Keterangan &amp; Akun</th>
                    <th className="py-2 px-2 text-right">Total</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 pl-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {jurnalList.map((j) => (
                    <tr key={j.id}>
                      <td className="py-2.5 pr-3 font-tabular font-semibold align-top">{j.no_bukti}</td>
                      <td className="py-2.5 px-2 font-tabular align-top">{formatTanggal(j.tanggal)}</td>
                      <td className="py-2.5 px-2 align-top">{j.jenis_sumber}</td>
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-medium">{j.keterangan}</div>
                        <div className="text-[11px] text-slate-500 mt-1 space-y-0.5 font-tabular">
                          {j.details.map((d) => (
                            <div key={d.id}>
                              {d.coa_kode} {d.coa_nama} —{' '}
                              {d.debet > 0 ? `D ${formatRupiah(d.debet)}` : `K ${formatRupiah(d.kredit)}`}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-tabular font-semibold align-top">
                        {formatRupiah(j.total_debet)}
                      </td>
                      <td className="py-2.5 px-2 align-top">{j.status}</td>
                      <td className="py-2.5 pl-2 text-right align-top">
                        {j.status === 'POSTED' && (
                          <Tooltip title="Buat Jurnal Pembalik">
                            <IconButton size="small" color="warning" onClick={() => setReverseTarget(j)}>
                              <RotateCcw className="w-3.5 h-3.5" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <CancelReasonDialog
        open={Boolean(cancelKasTarget)}
        title={`Batalkan Kas ${cancelKasTarget?.no_bukti || ''}?`}
        description="Pembatalan transaksi kas yang sudah diposting akan membuat jurnal pembalik otomatis."
        onClose={() => setCancelKasTarget(null)}
        onConfirm={handleCancelKas}
      />

      <CancelReasonDialog
        open={Boolean(reverseTarget)}
        title={`Buat Jurnal Pembalik ${reverseTarget?.no_bukti || ''}?`}
        description="Jurnal pembalik akan menukar seluruh posisi Debet dan Kredit pada tanggal hari ini."
        confirmLabel="Buat Jurnal Pembalik"
        onClose={() => setReverseTarget(null)}
        onConfirm={handleReverseJurnal}
      />

      <CancelReasonDialog
        open={reopenDialogOpen}
        title="Buka Ulang Periode Tutup Buku Terakhir?"
        description="Aksi ini membutuhkan hak akses buka ulang periode dan dicatat dalam audit trail."
        confirmLabel="Buka Ulang Periode"
        onClose={() => setReopenDialogOpen(false)}
        onConfirm={handleReopenBuku}
      />
    </div>
  );
}
