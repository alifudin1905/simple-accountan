import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  TextField,
  Tooltip,
} from '@mui/material';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Database,
  ExternalLink,
  Package,
  QrCode,
  Receipt,
  RefreshCw,
  Share2,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getTodayLocalIso, resolveDateFormat } from '../../shared/dateLocale.ts';
import { apiFetch } from '../lib/api.ts';
import {
  buildMultiUserConnectionUrl,
  isLoopbackOrPackagedUrl,
  normalizeServerBaseUrl,
  pickDefaultLinkBase,
  type ServerNetworkInfoClient,
} from '../lib/connectionLink.ts';
import { formatAngka, formatRupiah, formatTanggal, formatWaktu } from '../lib/format.ts';
import { getEffectiveDateRegion, useAppStore } from '../stores/useAppStore.ts';

interface OverviewResponse {
  dbMode: 'postgresql' | 'preview';
  counts: {
    barang: number;
    pelanggan: number;
    supplier: number;
    gudang: number;
    kategori: number;
    satuan: number;
    termin: number;
    coa: number;
    totalNilaiStok: number;
    stokMinimumCount: number;
  };
  recentAudit: Array<{
    id: number;
    waktu: string;
    username: string | null;
    modul: string;
    aksi: string;
    record_id: string | null;
    perangkat: string | null;
  }>;
  online: {
    count: number;
    users: Array<{ userId: number; username: string; namaLengkap: string }>;
  };
  connectionToken: string | null;
  network?: ServerNetworkInfoClient | null;
  branding: {
    nama_perusahaan: string;
    printer_ukuran_kertas: '58MM' | '80MM' | 'A5' | 'A4';
    printer_orientasi?: 'PORTRAIT' | 'LANDSCAPE';
  };
}

interface DashboardAnalytics {
  periode: { tglMulai: string; tglSelesai: string };
  ringkasan: {
    jumlahFakturJual: number;
    omzetPenjualan: number;
    estimasiLabaKotor: number;
    jumlahFakturBeli: number;
    totalPembelian: number;
    totalPiutang: number;
    piutangJatuhTempo: number;
    totalHutang: number;
    hutangJatuhTempo: number;
    nilaiPersediaan: number;
    jumlahBarang: number;
    stokMinimumCount: number;
  };
  trenHarian: Array<{
    tanggal: string;
    penjualan: number;
    pembelian: number;
    labaKotor: number;
  }>;
  topBarang: Array<{
    kode: string;
    nama: string;
    qty: number;
    omzet: number;
    labaKotor: number;
  }>;
  perKategori: Array<{
    kategori: string;
    omzet: number;
  }>;
  stokMinimumList: Array<{
    id: number;
    kode: string;
    nama: string;
    stok: number;
    stokMinimum: number;
    satuan: string;
  }>;
}

type RangePreset = 'TODAY' | '7D' | '30D' | 'MONTH';

function computeRange(preset: RangePreset): { tglMulai: string; tglSelesai: string } {
  const now = new Date();
  const end = getTodayLocalIso(now);
  if (preset === 'TODAY') return { tglMulai: end, tglSelesai: end };
  if (preset === 'MONTH') {
    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    return { tglMulai: start, tglSelesai: end };
  }
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (preset === '7D' ? 6 : 29));
  return { tglMulai: getTodayLocalIso(d), tglSelesai: end };
}

function shortDayLabel(iso: string): string {
  const [, m, d] = iso.split('-');
  if (!m || !d) return iso;
  const fmt = resolveDateFormat(getEffectiveDateRegion());
  return fmt.order === 'MDY' ? `${m}/${d}` : `${d}/${m}`;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const setOnlineCount = useAppStore((s) => s.setOnlineCount);
  const setBranding = useAppStore((s) => s.setBranding);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [preset, setPreset] = useState<RangePreset>('30D');
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const [selectedLinkHost, setSelectedLinkHost] = useState<string>('');
  const [customLinkHost, setCustomLinkHost] = useState<string>('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const range = computeRange(preset);
      const [overviewRes, analyticsRes] = await Promise.all([
        apiFetch<OverviewResponse>('/api/settings/overview'),
        apiFetch<DashboardAnalytics>(
          `/api/laporan/dashboard?tglMulai=${encodeURIComponent(range.tglMulai)}&tglSelesai=${encodeURIComponent(range.tglSelesai)}`
        ),
      ]);
      setData(overviewRes);
      setAnalytics(analyticsRes);
      setOnlineCount(overviewRes.online.count);
      setBranding({
        dbMode: overviewRes.dbMode,
        nama_perusahaan: overviewRes.branding.nama_perusahaan,
        printer_ukuran_kertas: overviewRes.branding.printer_ukuran_kertas || '80MM',
        printer_orientasi:
          overviewRes.branding.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  }, [preset, setOnlineCount, setBranding]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const hostOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();
    const pushOpt = (value: string, label: string) => {
      const clean = value.trim().replace(/\/+$/, '');
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      opts.push({ value: clean, label });
    };

    for (const iface of data?.network?.interfaces || []) {
      const tag = iface.preferred
        ? `${iface.name} — Disarankan (LAN)`
        : iface.isVirtual
          ? `${iface.name} — Adapter Virtual`
          : iface.name;
      pushOpt(iface.url, `${iface.url} (${tag})`);
    }

    const cleanServerUrl = serverUrl.trim().replace(/\/+$/, '');
    if (cleanServerUrl && (cleanServerUrl.startsWith('http://') || cleanServerUrl.startsWith('https://'))) {
      pushOpt(
        cleanServerUrl,
        `${cleanServerUrl} (${isLoopbackOrPackagedUrl(cleanServerUrl) ? 'Lokal PC ini saja' : 'Server Terkonfigurasi'})`
      );
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    if (origin.startsWith('http://') || origin.startsWith('https://')) {
      pushOpt(
        origin,
        `${origin} (${isLoopbackOrPackagedUrl(origin) ? 'Browser Lokal PC ini saja' : 'Alamat Saat Ini'})`
      );
    }

    if (opts.length === 0) {
      pushOpt('http://localhost:3000', 'http://localhost:3000 (Lokal PC ini saja)');
    }

    return opts;
  }, [data?.network?.interfaces, serverUrl]);

  const defaultLinkBase = useMemo(
    () =>
      pickDefaultLinkBase({
        serverUrl,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        recommendedUrl: data?.network?.recommendedUrl,
      }),
    [serverUrl, data?.network?.recommendedUrl]
  );

  const effectiveLinkBase = useMemo(() => {
    if (selectedLinkHost === '__custom__') {
      return normalizeServerBaseUrl(customLinkHost) || defaultLinkBase;
    }
    return selectedLinkHost || defaultLinkBase;
  }, [selectedLinkHost, customLinkHost, defaultLinkBase]);

  const isLocalhostLink = useMemo(
    () => isLoopbackOrPackagedUrl(effectiveLinkBase),
    [effectiveLinkBase]
  );

  const connectionUrl = useMemo(() => {
    if (!data?.connectionToken) return '';
    return buildMultiUserConnectionUrl(effectiveLinkBase, data.connectionToken);
  }, [data?.connectionToken, effectiveLinkBase]);

  const handleCopyLink = async () => {
    if (!connectionUrl) return;
    try {
      await navigator.clipboard.writeText(connectionUrl);
      setCopied(true);
      showSnackbar('Link koneksi multi-pengguna disalin ke clipboard.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showSnackbar('Gagal menyalin link. Salin secara manual dari kotak tautan.', 'warning');
    }
  };

  const handleShareLink = async () => {
    if (!connectionUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Koneksi ${data?.branding.nama_perusahaan || 'TOKO'}`,
          text: 'Buka tautan ini untuk terhubung ke server aplikasi TOKO.',
          url: connectionUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyLink();
  };

  const handleRegenerateToken = async () => {
    setRegenerating(true);
    try {
      const res = await apiFetch<{ connection_token: string }>('/api/settings/connection-link/regenerate', {
        method: 'POST',
      });
      setData((prev) => (prev ? { ...prev, connectionToken: res.connection_token } : prev));
      setConfirmRegenOpen(false);
      showSnackbar('Token koneksi baru dibuat. Tautan lama tidak lagi berlaku.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memperbarui token koneksi.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const trendChartData = useMemo(
    () =>
      (analytics?.trenHarian || []).map((row) => ({
        ...row,
        label: shortDayLabel(row.tanggal),
      })),
    [analytics?.trenHarian]
  );

  const ringkasan = analytics?.ringkasan;

  return (
    <div className="space-y-6">
      {/* Header & Aksi Cepat */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Ringkasan Analitik &amp; Operasional
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Selamat datang, {user?.nama_lengkap} · Periode{' '}
            <span className="font-tabular">
              {analytics ? `${formatTanggal(analytics.periode.tglMulai)} – ${formatTanggal(analytics.periode.tglSelesai)}` : '...'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700">
            {(
              [
                ['TODAY', 'Hari Ini'],
                ['7D', '7 Hari'],
                ['30D', '30 Hari'],
                ['MONTH', 'Bulan Ini'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  preset === key
                    ? 'bg-white dark:bg-slate-900 text-[#1565C0] dark:text-blue-400 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            variant="contained"
            startIcon={<ShoppingCart className="w-4 h-4" />}
            onClick={() => navigate('/transaksi/penjualan')}
            sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
          >
            + Penjualan (F5)
          </Button>
          <Button
            variant="outlined"
            startIcon={<Receipt className="w-4 h-4" />}
            onClick={() => navigate('/transaksi/pembelian')}
            sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
          >
            + Pembelian (F6)
          </Button>
          <Tooltip title="Muat ulang data">
            <IconButton onClick={loadAll} aria-label="Muat ulang dashboard" sx={{ minWidth: 42, minHeight: 42 }}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      {/* 4 KPI Utama dengan Drill-down ke Laporan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {loading && !analytics ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5"
            >
              <Skeleton width="45%" height={20} />
              <Skeleton width="75%" height={36} className="mt-2" />
              <Skeleton width="60%" height={18} className="mt-2" />
            </div>
          ))
        ) : (
          <>
            <button
              type="button"
              onClick={() => navigate('/laporan?tab=penjualan')}
              className="text-left bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors group"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Omzet Penjualan</span>
                <ArrowUpRight className="w-4 h-4 text-[#1565C0] dark:text-blue-400 opacity-75 group-hover:opacity-100" />
              </div>
              <div className="mt-2 text-2xl font-bold font-tabular text-slate-900 dark:text-slate-100">
                {formatRupiah(ringkasan?.omzetPenjualan)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-tabular">
                {formatAngka(ringkasan?.jumlahFakturJual)} faktur jual · Beli {formatRupiah(ringkasan?.totalPembelian)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate('/laporan?tab=retur-laba')}
              className="text-left bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors group"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Estimasi Laba Kotor</span>
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-bold font-tabular text-emerald-700 dark:text-emerald-400">
                {formatRupiah(ringkasan?.estimasiLabaKotor)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-tabular">
                Margin{' '}
                {ringkasan && ringkasan.omzetPenjualan > 0
                  ? `${((ringkasan.estimasiLabaKotor / ringkasan.omzetPenjualan) * 100).toFixed(1)}%`
                  : '0%'}{' '}
                dari omzet periode
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate('/laporan?tab=aging')}
              className="text-left bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors group"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Piutang &amp; Hutang Beredar</span>
                <Wallet className="w-4 h-4 text-[#1565C0] dark:text-blue-400" />
              </div>
              <div className="mt-2 text-2xl font-bold font-tabular text-slate-900 dark:text-slate-100">
                {formatRupiah(ringkasan?.totalPiutang)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-tabular">
                JT Piutang {formatRupiah(ringkasan?.piutangJatuhTempo)} · Hutang {formatRupiah(ringkasan?.totalHutang)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigate('/laporan?tab=persediaan')}
              className="text-left bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 hover:border-blue-300 dark:hover:border-blue-700 transition-colors group"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Nilai Persediaan Aktif</span>
                <Package className="w-4 h-4 text-[#1565C0] dark:text-blue-400" />
              </div>
              <div className="mt-2 text-2xl font-bold font-tabular text-slate-900 dark:text-slate-100">
                {formatRupiah(ringkasan?.nilaiPersediaan ?? data?.counts.totalNilaiStok)}
              </div>
              <div className="mt-1.5 text-xs font-tabular">
                <span className={(ringkasan?.stokMinimumCount ?? 0) > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                  {formatAngka(ringkasan?.stokMinimumCount ?? data?.counts.stokMinimumCount)} item stok minimum
                </span>
                <span className="text-slate-400"> · </span>
                <span className="text-slate-500 dark:text-slate-400">{formatAngka(ringkasan?.jumlahBarang ?? data?.counts.barang)} SKU</span>
              </div>
            </button>
          </>
        )}
      </div>

      {/* Grafik Tren Penjualan vs Pembelian & Top Barang / Kategori */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Tren Penjualan, Pembelian &amp; Laba Kotor
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pergerakan transaksi harian dalam periode terpilih
              </p>
            </div>
            <Link
              to="/laporan?tab=penjualan"
              className="text-xs font-medium text-[#1565C0] dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Buka Laporan Lengkap</span>
            </Link>
          </div>

          {trendChartData.length > 0 ? (
            <div className="w-full h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendChartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1565C0" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#1565C0" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradProfit" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16A34A" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#16A34A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => (Number(v) >= 1_000_000 ? `${(Number(v) / 1_000_000).toFixed(1)}jt` : `${Math.round(Number(v) / 1000)}rb`)}
                  />
                  <RechartsTooltip
                    formatter={(value: unknown, name: unknown) => [formatRupiah(Number(value)), String(name)]}
                    labelFormatter={(label) => `Tanggal ${label}`}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="penjualan"
                    name="Penjualan"
                    stroke="#1565C0"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#gradSales)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pembelian"
                    name="Pembelian"
                    stroke="#D97706"
                    strokeWidth={1.8}
                    fillOpacity={0}
                  />
                  <Area
                    type="monotone"
                    dataKey="labaKotor"
                    name="Laba Kotor"
                    stroke="#16A34A"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#gradProfit)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Belum ada transaksi penjualan atau pembelian pada rentang tanggal ini.
              </p>
              <Button
                size="small"
                variant="outlined"
                className="mt-3"
                onClick={() => navigate('/transaksi/penjualan')}
              >
                Catat Penjualan Pertama
              </Button>
            </div>
          )}
        </section>

        {/* Omzet per Kategori & Peringatan Stok Minimum */}
        <section className="lg:col-span-4 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
              Omzet per Kategori
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Kontribusi penjualan berdasarkan kategori barang
            </p>

            {analytics?.perKategori && analytics.perKategori.length > 0 ? (
              <div className="w-full h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.perKategori} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v) => (Number(v) >= 1_000_000 ? `${(Number(v) / 1_000_000).toFixed(1)}jt` : `${Math.round(Number(v) / 1000)}rb`)}
                    />
                    <YAxis type="category" dataKey="kategori" width={92} tick={{ fontSize: 11 }} />
                    <RechartsTooltip formatter={(value: unknown) => formatRupiah(Number(value))} />
                    <Bar dataKey="omzet" name="Omzet" fill="#1565C0" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                Belum ada penjualan per kategori.
              </p>
            )}
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Stok Minimum</span>
              </span>
              <Link to="/laporan?tab=persediaan" className="text-xs text-[#1565C0] dark:text-blue-400 hover:underline">
                Lihat Rincian
              </Link>
            </div>
            {analytics?.stokMinimumList && analytics.stokMinimumList.length > 0 ? (
              <div className="space-y-1.5">
                {analytics.stokMinimumList.slice(0, 3).map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 truncate pr-2">{item.nama}</span>
                    <span className="font-tabular font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                      {formatAngka(item.stok)} / {formatAngka(item.stokMinimum)} {item.satuan}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">Semua stok di atas batas minimum.</p>
            )}
          </div>
        </section>
      </div>

      {/* Top 5 Barang Terlaris + Mesin Database */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-8 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base sm:text-lg font-bold font-display text-slate-900 dark:text-slate-100">
              5 Barang Terlaris
            </h3>
            <Link to="/laporan?tab=penjualan" className="text-xs font-medium text-[#1565C0] dark:text-blue-400 hover:underline">
              Laporan Rincian Barang
            </Link>
          </div>
          {analytics?.topBarang && analytics.topBarang.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2 text-left font-medium">Kode</th>
                    <th className="py-2 text-left font-medium">Nama Barang</th>
                    <th className="py-2 text-right font-medium">Qty Terjual</th>
                    <th className="py-2 text-right font-medium">Omzet</th>
                    <th className="py-2 text-right font-medium">Laba Kotor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {analytics.topBarang.map((b) => (
                    <tr key={b.kode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 font-tabular text-xs text-slate-500 dark:text-slate-400">{b.kode}</td>
                      <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">{b.nama}</td>
                      <td className="py-2.5 text-right font-tabular">{formatAngka(b.qty)}</td>
                      <td className="py-2.5 text-right font-tabular font-medium">{formatRupiah(b.omzet)}</td>
                      <td className="py-2.5 text-right font-tabular text-emerald-700 dark:text-emerald-400">
                        {formatRupiah(b.labaKotor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              Belum ada data penjualan barang pada periode ini.
            </p>
          )}
        </section>

        <section className="lg:col-span-4 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>Mesin Database Aktif</span>
              <Database className="w-4 h-4 text-[#1565C0] dark:text-blue-400" />
            </div>
            <div className="mt-2 text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              {data?.dbMode === 'postgresql' ? 'PostgreSQL' : 'Mode Preview Lokal'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {formatAngka(data?.counts.gudang)} gudang · {formatAngka(data?.counts.pelanggan)} pelanggan · {formatAngka(data?.counts.supplier)} supplier · {formatAngka(data?.counts.coa)} akun COA
            </p>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 space-y-2 text-xs">
            <Link
              to="/pengaturan/database"
              className="text-[#1565C0] dark:text-blue-400 hover:underline font-medium flex items-center justify-between"
            >
              <span>Kelola Pengaturan PostgreSQL</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <Link
              to="/laporan?tab=persediaan"
              className="text-[#1565C0] dark:text-blue-400 hover:underline font-medium flex items-center justify-between"
            >
              <span>Uji Konsistensi &amp; Rekonsiliasi Stok</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </div>

      {/* Kartu Link Koneksi Multi-Pengguna + Aktivitas Audit Terbaru */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Link Koneksi Multi-Pengguna
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Bagikan tautan atau QR Code ini agar perangkat PC, kasir, atau HP Android lain otomatis terhubung ke server dan database yang sama.
                </p>
              </div>
              <div className="text-xs font-tabular font-medium text-[#1565C0] dark:text-blue-300 shrink-0">
                {data?.online.count ?? 1} pengguna aktif
              </div>
            </div>

            {user?.is_superadmin && data?.connectionToken ? (
              <div className="mt-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <FormControl size="small" fullWidth>
                    <InputLabel id="link-host-select-label">Alamat Server untuk Perangkat Lain</InputLabel>
                    <Select
                      labelId="link-host-select-label"
                      label="Alamat Server untuk Perangkat Lain"
                      value={selectedLinkHost || defaultLinkBase}
                      onChange={(e) => setSelectedLinkHost(String(e.target.value))}
                    >
                      {hostOptions.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                      <MenuItem value="__custom__">Masukkan Alamat Custom (IP / Domain / Tunnel)...</MenuItem>
                    </Select>
                  </FormControl>

                  {selectedLinkHost === '__custom__' && (
                    <TextField
                      size="small"
                      fullWidth
                      label="URL Server Custom"
                      placeholder="Contoh: http://192.168.1.50:3000"
                      value={customLinkHost}
                      onChange={(e) => setCustomLinkHost(e.target.value)}
                    />
                  )}
                </div>

                {isLocalhostLink ? (
                  <Alert severity="warning">
                    Alamat <strong>localhost / 127.0.0.1</strong> hanya dapat dibuka di komputer ini sendiri. Untuk menghubungkan PC atau HP Android lain pada Wi-Fi/LAN yang sama, pilih IP jaringan (misalnya <code>http://192.168.x.x:{data?.network?.port || 3000}</code>) pada daftar di atas.
                  </Alert>
                ) : (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    Pastikan perangkat lain berada di jaringan Wi-Fi/LAN yang sama dan Firewall PC ini mengizinkan port{' '}
                    <span className="font-tabular font-semibold">{data?.network?.port || 3000}</span>.
                  </p>
                )}

                <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="p-3 bg-white rounded-xl border border-slate-200 shrink-0 hover:border-blue-400 transition-colors"
                    title="Klik untuk memperbesar QR Code"
                  >
                    <QRCodeSVG value={connectionUrl} size={124} level="M" />
                  </button>

                  <div className="flex-1 min-w-0 w-full space-y-3">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 font-tabular text-xs text-slate-700 dark:text-slate-300 break-all select-all">
                      {connectionUrl}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="contained"
                        size="small"
                        startIcon={copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        onClick={handleCopyLink}
                        sx={{ minHeight: 40 }}
                      >
                        {copied ? 'Tersalin' : 'Salin'}
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<Share2 className="w-4 h-4" />}
                        onClick={handleShareLink}
                        sx={{ minHeight: 40 }}
                      >
                        Bagikan
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        startIcon={<QrCode className="w-4 h-4" />}
                        onClick={() => setQrOpen(true)}
                        sx={{ minHeight: 40 }}
                      >
                        QR Code
                      </Button>
                      <Button
                        variant="text"
                        color="warning"
                        size="small"
                        onClick={() => setConfirmRegenOpen(true)}
                        sx={{ minHeight: 40 }}
                      >
                        Regenerasi Token
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <Alert severity="info" className="mt-4">
                Hanya Superadmin yang dapat melihat dan mengelola token tautan koneksi multi-pengguna.
              </Alert>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Pengguna yang membuka tautan tetap wajib masuk dengan akun masing-masing.</span>
            <Link to="/pengaturan/umum" className="text-[#1565C0] dark:text-blue-400 hover:underline font-medium">
              Ubah Logo &amp; Nama Toko
            </Link>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Aktivitas Sistem Terbaru
              </h3>
              <Link
                to="/pengaturan/audit"
                className="text-xs font-medium text-[#1565C0] dark:text-blue-400 hover:underline"
              >
                Lihat Semua
              </Link>
            </div>

            {data?.recentAudit && data.recentAudit.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.recentAudit.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {log.modul} · {log.aksi}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {log.username || 'Sistem'} · {log.perangkat || 'Server'}
                      </div>
                    </div>
                    <div className="text-xs font-tabular text-slate-400 dark:text-slate-500 shrink-0">
                      {formatWaktu(log.waktu)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                Belum ada catatan aktivitas.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Modal Perbesar QR Code */}
      <Dialog open={qrOpen} onClose={() => setQrOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold text-center">
          Pindai QR Code Koneksi
        </DialogTitle>
        <DialogContent className="flex flex-col items-center gap-4 pb-6">
          <div className="p-4 bg-white rounded-2xl border border-slate-200">
            <QRCodeSVG value={connectionUrl} size={220} level="M" />
          </div>
          <div className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 font-tabular text-[11px] text-slate-600 dark:text-slate-300 break-all text-center">
            {effectiveLinkBase}
          </div>
          {isLocalhostLink && (
            <Alert severity="warning" className="w-full text-xs">
              QR ini masih memakai alamat localhost. Pilih IP LAN (192.168.x.x) agar bisa dipindai dari HP/PC lain.
            </Alert>
          )}
          <p className="text-xs text-center text-slate-500 dark:text-slate-400">
            Buka kamera atau aplikasi {data?.branding.nama_perusahaan || 'TOKO'} pada HP Android / PC lain untuk terhubung ke server ini.
          </p>
          <Button variant="contained" fullWidth onClick={() => setQrOpen(false)}>
            Tutup
          </Button>
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Regenerasi Token */}
      <Dialog open={confirmRegenOpen} onClose={() => setConfirmRegenOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold">Regenerasi Token Koneksi?</DialogTitle>
        <DialogContent className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Token tautan saat ini akan dicabut dan tidak bisa dipakai lagi oleh perangkat baru. Perangkat yang sudah terhubung tetap dapat login seperti biasa.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setConfirmRegenOpen(false)} disabled={regenerating}>
              Batal
            </Button>
            <Button
              variant="contained"
              color="warning"
              onClick={handleRegenerateToken}
              disabled={regenerating}
            >
              {regenerating ? 'Memproses...' : 'Ya, Regenerasi'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
