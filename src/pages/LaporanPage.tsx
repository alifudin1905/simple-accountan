import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Skeleton,
  Tab,
  Tabs,
  TextField,
} from '@mui/material';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RegionalDateField } from '../components/RegionalDateField.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  exportReportCsv,
  exportReportPdf,
  exportReportXlsx,
  type ExportColumn,
} from '../lib/exportReport.ts';
import { formatAngka, formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { triggerSmartPrint, type PrinterOrientation } from '../lib/printHelper.ts';
import { hasModuleAccess, useAppStore } from '../stores/useAppStore.ts';

type ReportTab = 'penjualan' | 'pembelian' | 'persediaan' | 'retur-laba' | 'aging' | 'keuangan';
type ReportMode = 'HARIAN' | 'DAFTAR_FAKTUR' | 'RINCIAN_FAKTUR' | 'RINCIAN_BARANG';

interface RefOption {
  id: number;
  kode: string;
  nama: string;
  tipe?: string;
}

interface MasterRefs {
  kategori: RefOption[];
  gudang: RefOption[];
  coa: RefOption[];
  pelanggan: RefOption[];
  supplier: RefOption[];
  karyawan: RefOption[];
}

function monthStartIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

const todayIso = todayLocalIso;

const VALID_TABS: ReportTab[] = ['penjualan', 'pembelian', 'persediaan', 'retur-laba', 'aging', 'keuangan'];

export function LaporanPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as ReportTab | null;
  const activeTab: ReportTab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'penjualan';

  const branding = useAppStore((s) => s.branding);
  const user = useAppStore((s) => s.user);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [canViewModalCost, setCanViewModalCost] = useState<boolean>(() =>
    hasModuleAccess(user, 'LIHAT_HARGA_MODAL', 'bisa_lihat')
  );
  const [modalAsCode, setModalAsCode] = useState<boolean>(() =>
    !hasModuleAccess(user, 'LIHAT_HARGA_MODAL', 'bisa_lihat')
  );

  const [refs, setRefs] = useState<MasterRefs>({
    kategori: [],
    gudang: [],
    coa: [],
    pelanggan: [],
    supplier: [],
    karyawan: [],
  });

  // Shared & per-tab filters
  const [tglMulai, setTglMulai] = useState(monthStartIso);
  const [tglSelesai, setTglSelesai] = useState(todayIso);
  const [gudangId, setGudangId] = useState<string>('');
  const [q, setQ] = useState('');

  // Sales & Purchase mode + specific filters
  const [salesMode, setSalesMode] = useState<ReportMode>('DAFTAR_FAKTUR');
  const [pelangganId, setPelangganId] = useState<string>('');
  const [salesId, setSalesId] = useState<string>('');
  const [caraBayar, setCaraBayar] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [hanyaRetur, setHanyaRetur] = useState(false);

  const [purchaseMode, setPurchaseMode] = useState<ReportMode>('DAFTAR_FAKTUR');
  const [supplierId, setSupplierId] = useState<string>('');

  // Inventory & consistency
  const [invMode, setInvMode] = useState<'SAAT_INI' | 'HISTORIS'>('SAAT_INI');
  const [perTanggal, setPerTanggal] = useState(todayIso);
  const [kategoriId, setKategoriId] = useState<string>('');
  const [hanyaMinimum, setHanyaMinimum] = useState(false);

  // Aging toggle
  const [agingJenis, setAgingJenis] = useState<'PIUTANG' | 'HUTANG'>('PIUTANG');

  // Finance sub-mode
  const [finJenis, setFinJenis] = useState<'LABA_RUGI' | 'NERACA' | 'BUKU_BESAR'>('LABA_RUGI');
  const [coaId, setCoaId] = useState<string>('');

  // Loaded data states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [salesData, setSalesData] = useState<any>(null);
  const [purchaseData, setPurchaseData] = useState<any>(null);
  const [invData, setInvData] = useState<any>(null);
  const [consistencyData, setConsistencyData] = useState<any>(null);
  const [reconciling, setReconciling] = useState(false);
  const [returLabaData, setReturLabaData] = useState<any>(null);
  const [agingData, setAgingData] = useState<any>(null);
  const [financeData, setFinanceData] = useState<any>(null);

  const effectiveModalAsCode = kodeModalConfig.aktif && (!canViewModalCost || modalAsCode);

  useEffect(() => {
    let active = true;
    async function loadRefs() {
      try {
        const [boot, pel, sup, kar] = await Promise.all([
          apiFetch<{ kategori: RefOption[]; gudang: RefOption[]; coa: RefOption[] }>('/api/master/bootstrap'),
          apiFetch<{ items: RefOption[] }>('/api/master/pelanggan').catch(() => ({ items: [] })),
          apiFetch<{ items: RefOption[] }>('/api/master/supplier').catch(() => ({ items: [] })),
          apiFetch<{ items: RefOption[] }>('/api/master/karyawan').catch(() => ({ items: [] })),
        ]);
        if (!active) return;
        setRefs({
          kategori: boot.kategori || [],
          gudang: boot.gudang || [],
          coa: boot.coa || [],
          pelanggan: pel.items || [],
          supplier: sup.items || [],
          karyawan: kar.items || [],
        });
        if (!coaId && boot.coa?.length) {
          setCoaId(String(boot.coa[0].id));
        }
      } catch {
        // ignore ref load errors cleanly
      }
    }
    loadRefs();
    return () => {
      active = false;
    };
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'penjualan') {
        const qs = new URLSearchParams({
          tglMulai,
          tglSelesai,
          mode: salesMode,
          ...(gudangId ? { gudangId } : {}),
          ...(pelangganId ? { pelangganId } : {}),
          ...(salesId ? { salesId } : {}),
          ...(caraBayar ? { caraBayar } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(hanyaRetur ? { hanyaRetur: 'true' } : {}),
          ...(q ? { q } : {}),
        });
        const res = await apiFetch<any>(`/api/laporan/penjualan?${qs.toString()}`);
        setSalesData(res);
        if (typeof res?.canViewModalCost === 'boolean') setCanViewModalCost(res.canViewModalCost);
      } else if (activeTab === 'pembelian') {
        const qs = new URLSearchParams({
          tglMulai,
          tglSelesai,
          mode: purchaseMode,
          ...(gudangId ? { gudangId } : {}),
          ...(supplierId ? { supplierId } : {}),
          ...(caraBayar ? { caraBayar } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(hanyaRetur ? { hanyaRetur: 'true' } : {}),
          ...(q ? { q } : {}),
        });
        const res = await apiFetch<any>(`/api/laporan/pembelian?${qs.toString()}`);
        setPurchaseData(res);
        if (typeof res?.canViewModalCost === 'boolean') setCanViewModalCost(res.canViewModalCost);
      } else if (activeTab === 'persediaan') {
        const qs = new URLSearchParams({
          mode: invMode,
          perTanggal,
          hanyaMinimum: String(hanyaMinimum),
          ...(gudangId ? { gudangId } : {}),
          ...(kategoriId ? { kategoriId } : {}),
          ...(q ? { q } : {}),
        });
        const [invRes, consRes] = await Promise.all([
          apiFetch<any>(`/api/laporan/persediaan?${qs.toString()}`),
          apiFetch('/api/laporan/konsistensi-stok'),
        ]);
        setInvData(invRes);
        if (typeof invRes?.canViewModalCost === 'boolean') setCanViewModalCost(invRes.canViewModalCost);
        setConsistencyData(consRes);
      } else if (activeTab === 'retur-laba') {
        const qs = new URLSearchParams({ tglMulai, tglSelesai });
        const res = await apiFetch<any>(`/api/laporan/retur-laba?${qs.toString()}`);
        setReturLabaData(res);
        if (typeof res?.canViewModalCost === 'boolean') setCanViewModalCost(res.canViewModalCost);
      } else if (activeTab === 'aging') {
        const endpoint = agingJenis === 'PIUTANG' ? '/api/laporan/piutang-aging' : '/api/laporan/hutang-aging';
        setAgingData(await apiFetch(`${endpoint}?perTanggal=${encodeURIComponent(perTanggal)}`));
      } else if (activeTab === 'keuangan') {
        const qs = new URLSearchParams({
          jenis: finJenis,
          tglMulai,
          tglSelesai,
          ...(coaId ? { coaId } : {}),
        });
        setFinanceData(await apiFetch(`/api/laporan/keuangan?${qs.toString()}`));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data laporan.');
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    tglMulai,
    tglSelesai,
    salesMode,
    purchaseMode,
    gudangId,
    pelangganId,
    supplierId,
    salesId,
    caraBayar,
    statusFilter,
    hanyaRetur,
    q,
    invMode,
    perTanggal,
    kategoriId,
    hanyaMinimum,
    agingJenis,
    finJenis,
    coaId,
  ]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleTabChange = (tab: ReportTab) => {
    setSearchParams({ tab });
  };

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      const res = await apiFetch<{ diperbaiki: number }>('/api/laporan/konsistensi-stok/rekonsiliasi', {
        method: 'POST',
      });
      showSnackbar(
        res.diperbaiki > 0
          ? `Rekonsiliasi selesai: ${res.diperbaiki} saldo gudang diselaraskan dengan Kartu Stok.`
          : 'Semua stok sudah konsisten, tidak ada selisih yang perlu diperbaiki.',
        'success'
      );
      await loadReport();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal melakukan rekonsiliasi stok.', 'error');
    } finally {
      setReconciling(false);
    }
  };

  // Current export specification based on active tab & mode
  const exportSpec = useMemo((): {
    columns: ExportColumn[];
    rows: Array<Record<string, unknown>>;
    title: string;
    subtitle: string;
    filenameBase: string;
  } => {
    const periodLabel = `Periode ${formatTanggal(tglMulai)} s.d. ${formatTanggal(tglSelesai)}`;
    const fmtCostOrCode = (v: unknown, code: unknown): string => {
      if (effectiveModalAsCode) return String(code || '-');
      if (v === null || v === undefined) return String(code || 'Tersembunyi');
      return formatRupiah(Number(v));
    };
    const fmtMaskedRupiah = (v: unknown): string =>
      v === null || v === undefined ? 'Tersembunyi' : formatRupiah(Number(v));
    const fmtSupplierLabel = (row: Record<string, unknown>): string => {
      const k = String(row.supplier_kode || '').trim();
      const n = String(row.supplier_nama || '-');
      return k ? `${k} — ${n}` : n;
    };

    if (activeTab === 'penjualan') {
      const rows = (salesData?.rows || []) as Array<Record<string, unknown>>;
      if (salesMode === 'HARIAN') {
        return {
          title: 'Laporan Penjualan Harian',
          subtitle: periodLabel,
          filenameBase: `laporan-penjualan-harian-${tglSelesai}`,
          rows,
          columns: [
            { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
            { header: 'Jml Faktur', key: 'jumlah_faktur', align: 'right' },
            { header: 'Tunai', key: 'tunai', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'Kredit', key: 'kredit', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'Total Penjualan', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
            {
              header: effectiveModalAsCode ? 'Kode HPP' : 'HPP',
              key: effectiveModalAsCode ? 'kode_hpp' : 'hpp',
              align: 'right',
              format: (v, r) => fmtCostOrCode(v, r.kode_hpp),
            },
            { header: 'Laba Kotor', key: 'laba_kotor', align: 'right', format: (v) => fmtMaskedRupiah(v) },
          ],
        };
      }
      if (salesMode === 'RINCIAN_BARANG') {
        return {
          title: 'Laporan Penjualan Rincian Barang',
          subtitle: periodLabel,
          filenameBase: `laporan-penjualan-barang-${tglSelesai}`,
          rows,
          columns: [
            { header: 'Kode', key: 'barang_kode' },
            { header: 'Nama Barang', key: 'barang_nama' },
            { header: 'Kategori', key: 'kategori_nama' },
            { header: 'Qty', key: 'qty_terjual', align: 'right', format: (v) => formatAngka(Number(v)) },
            { header: 'Omzet', key: 'omzet', align: 'right', format: (v) => formatRupiah(Number(v)) },
            {
              header: effectiveModalAsCode ? 'Kode HPP' : 'HPP',
              key: effectiveModalAsCode ? 'kode_hpp' : 'hpp_total',
              align: 'right',
              format: (v, r) => fmtCostOrCode(v, r.kode_hpp),
            },
            { header: 'Laba Kotor', key: 'laba_kotor', align: 'right', format: (v) => fmtMaskedRupiah(v) },
            {
              header: 'Margin (%)',
              key: 'margin_persen',
              align: 'right',
              format: (v) => (v === null || v === undefined ? '—' : String(v)),
            },
          ],
        };
      }
      if (salesMode === 'RINCIAN_FAKTUR') {
        return {
          title: 'Laporan Rincian Item per Faktur Penjualan',
          subtitle: periodLabel,
          filenameBase: `laporan-penjualan-rincian-${tglSelesai}`,
          rows,
          columns: [
            { header: 'No Faktur', key: 'no_bukti' },
            { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
            { header: 'Pelanggan', key: 'pelanggan_nama' },
            { header: 'Barang', key: 'barang_nama' },
            { header: 'Qty', key: 'qty', align: 'right', format: (v) => formatAngka(Number(v)) },
            { header: 'Satuan', key: 'satuan_kode' },
            { header: 'Harga', key: 'harga_satuan', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'Subtotal', key: 'subtotal', align: 'right', format: (v) => formatRupiah(Number(v)) },
            {
              header: effectiveModalAsCode ? 'Kode HPP' : 'Laba Kotor',
              key: effectiveModalAsCode ? 'kode_hpp' : 'laba_kotor',
              align: 'right',
              format: (v, r) => (effectiveModalAsCode ? String(r.kode_hpp || '-') : fmtMaskedRupiah(v)),
            },
          ],
        };
      }
      return {
        title: 'Laporan Daftar Faktur Penjualan',
        subtitle: periodLabel,
        filenameBase: `laporan-penjualan-faktur-${tglSelesai}`,
        rows,
        columns: [
          { header: 'No Bukti', key: 'no_bukti' },
          { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
          { header: 'Pelanggan', key: 'pelanggan_nama' },
          { header: 'Gudang', key: 'gudang_nama' },
          { header: 'Bayar', key: 'cara_bayar' },
          { header: 'Status', key: 'status' },
          { header: 'Total', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Sisa Piutang', key: 'sisa_piutang', align: 'right', format: (v) => formatRupiah(Number(v)) },
          {
            header: effectiveModalAsCode ? 'Kode HPP' : 'Laba Kotor',
            key: effectiveModalAsCode ? 'kode_hpp' : 'laba_kotor',
            align: 'right',
            format: (v, r) => (effectiveModalAsCode ? String(r.kode_hpp || '-') : fmtMaskedRupiah(v)),
          },
        ],
      };
    }

    if (activeTab === 'pembelian') {
      const rows = (purchaseData?.rows || []) as Array<Record<string, unknown>>;
      if (purchaseMode === 'HARIAN') {
        return {
          title: 'Laporan Pembelian Harian',
          subtitle: periodLabel,
          filenameBase: `laporan-pembelian-harian-${tglSelesai}`,
          rows,
          columns: [
            { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
            { header: 'Jml Faktur', key: 'jumlah_faktur', align: 'right' },
            { header: 'Tunai', key: 'tunai', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'Kredit', key: 'kredit', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'PPN', key: 'ppn', align: 'right', format: (v) => formatRupiah(Number(v)) },
            { header: 'Total Pembelian', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
          ],
        };
      }
      if (purchaseMode === 'RINCIAN_BARANG') {
        return {
          title: 'Laporan Pembelian per Barang',
          subtitle: periodLabel,
          filenameBase: `laporan-pembelian-barang-${tglSelesai}`,
          rows,
          columns: [
            { header: 'Kode', key: 'barang_kode' },
            { header: 'Nama Barang', key: 'barang_nama' },
            { header: 'Kategori', key: 'kategori_nama' },
            { header: 'Qty Beli', key: 'qty_beli', align: 'right', format: (v) => formatAngka(Number(v)) },
            {
              header: effectiveModalAsCode ? 'Kode Modal Rata' : 'Harga Rata',
              key: effectiveModalAsCode ? 'kode_harga_rata' : 'harga_rata',
              align: 'right',
              format: (v, r) => fmtCostOrCode(v, r.kode_harga_rata),
            },
            { header: 'Total Nilai', key: 'nilai_beli', align: 'right', format: (v) => formatRupiah(Number(v)) },
          ],
        };
      }
      if (purchaseMode === 'RINCIAN_FAKTUR') {
        return {
          title: 'Laporan Rincian Item Pembelian',
          subtitle: periodLabel,
          filenameBase: `laporan-pembelian-rincian-${tglSelesai}`,
          rows,
          columns: [
            { header: 'No Bukti', key: 'no_bukti' },
            { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
            { header: 'Supplier', key: 'supplier_nama', format: (_v, r) => fmtSupplierLabel(r) },
            { header: 'Barang', key: 'barang_nama' },
            { header: 'Qty', key: 'qty', align: 'right', format: (v) => formatAngka(Number(v)) },
            {
              header: effectiveModalAsCode ? 'Kode Modal' : 'Harga',
              key: effectiveModalAsCode ? 'kode_harga_satuan' : 'harga_satuan',
              align: 'right',
              format: (v, r) => fmtCostOrCode(v, r.kode_harga_satuan),
            },
            { header: 'D1%', key: 'diskon1_persen', align: 'right' },
            { header: 'D2%', key: 'diskon2_persen', align: 'right' },
            { header: 'Subtotal', key: 'subtotal', align: 'right', format: (v) => formatRupiah(Number(v)) },
          ],
        };
      }
      return {
        title: 'Laporan Daftar Faktur Pembelian',
        subtitle: periodLabel,
        filenameBase: `laporan-pembelian-faktur-${tglSelesai}`,
        rows,
        columns: [
          { header: 'No Bukti', key: 'no_bukti' },
          { header: 'No Faktur Sup.', key: 'no_faktur_supplier' },
          { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
          { header: 'Supplier', key: 'supplier_nama', format: (_v, r) => fmtSupplierLabel(r) },
          { header: 'Status', key: 'status' },
          { header: 'Total', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Sisa Hutang', key: 'sisa_hutang', align: 'right', format: (v) => formatRupiah(Number(v)) },
        ],
      };
    }

    if (activeTab === 'persediaan') {
      const rows = (invData?.rows || []) as Array<Record<string, unknown>>;
      return {
        title: invMode === 'SAAT_INI' ? 'Laporan Persediaan Saat Ini' : `Laporan Persediaan Historis per ${formatTanggal(perTanggal)}`,
        subtitle: `Per Tanggal ${formatTanggal(perTanggal)}`,
        filenameBase: `laporan-persediaan-${perTanggal}`,
        rows,
        columns: [
          { header: 'Kode', key: 'kode' },
          { header: 'Nama Barang', key: 'nama' },
          { header: 'Kategori', key: 'kategori_nama' },
          { header: 'Gudang', key: 'gudang_nama' },
          { header: 'Stok', key: 'stok', align: 'right', format: (v) => formatAngka(Number(v)) },
          { header: 'Min', key: 'stok_minimum', align: 'right', format: (v) => formatAngka(Number(v)) },
          {
            header: effectiveModalAsCode ? 'Kode Modal (HPP)' : 'HPP',
            key: effectiveModalAsCode ? 'kode_hpp_satuan' : 'hpp_satuan',
            align: 'right',
            format: (v, r) => fmtCostOrCode(v, r.kode_hpp_satuan),
          },
          {
            header: effectiveModalAsCode ? 'Kode Nilai Stok' : 'Nilai Stok',
            key: effectiveModalAsCode ? 'kode_nilai_persediaan' : 'nilai_persediaan',
            align: 'right',
            format: (v, r) => fmtCostOrCode(v, r.kode_nilai_persediaan),
          },
        ],
      };
    }

    if (activeTab === 'retur-laba') {
      const rows = (returLabaData?.labaKotorList || []) as Array<Record<string, unknown>>;
      return {
        title: 'Laporan Laba Kotor per Faktur',
        subtitle: periodLabel,
        filenameBase: `laporan-laba-kotor-${tglSelesai}`,
        rows,
        columns: [
          { header: 'No Bukti', key: 'no_bukti' },
          { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
          { header: 'Pelanggan', key: 'pelanggan_nama' },
          { header: 'Penjualan', key: 'penjualan', align: 'right', format: (v) => formatRupiah(Number(v)) },
          {
            header: effectiveModalAsCode ? 'Kode HPP' : 'HPP',
            key: effectiveModalAsCode ? 'kode_hpp' : 'hpp',
            align: 'right',
            format: (v, r) => fmtCostOrCode(v, r.kode_hpp),
          },
          { header: 'Laba Kotor', key: 'laba_kotor', align: 'right', format: (v) => fmtMaskedRupiah(v) },
          {
            header: 'Margin (%)',
            key: 'margin_persen',
            align: 'right',
            format: (v) => (v === null || v === undefined ? '—' : String(v)),
          },
        ],
      };
    }

    if (activeTab === 'aging') {
      const rows = (agingData?.rows || []) as Array<Record<string, unknown>>;
      return {
        title: `Laporan Aging ${agingJenis === 'PIUTANG' ? 'Piutang Pelanggan' : 'Hutang Supplier'}`,
        subtitle: `Per Tanggal ${formatTanggal(perTanggal)}`,
        filenameBase: `laporan-aging-${agingJenis.toLowerCase()}-${perTanggal}`,
        rows,
        columns: [
          { header: 'No Faktur', key: 'no_bukti' },
          { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
          { header: 'Jatuh Tempo', key: 'tgl_jatuh_tempo', format: (v) => (v === '-' ? '-' : formatTanggal(String(v))) },
          { header: agingJenis === 'PIUTANG' ? 'Pelanggan' : 'Supplier', key: 'mitra_nama' },
          { header: 'Total Faktur', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Sisa Saldo', key: 'sisa', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Telat (Hari)', key: 'hari_telat', align: 'right' },
          { header: 'Kelompok Umur', key: 'kategori_umur' },
        ],
      };
    }

    // Keuangan
    if (finJenis === 'BUKU_BESAR') {
      const rows = (financeData?.rows || []) as Array<Record<string, unknown>>;
      return {
        title: `Buku Besar — ${financeData?.coa ? `${financeData.coa.kode} ${financeData.coa.nama}` : ''}`,
        subtitle: periodLabel,
        filenameBase: `buku-besar-${tglSelesai}`,
        rows,
        columns: [
          { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
          { header: 'No Bukti', key: 'no_bukti' },
          { header: 'Sumber', key: 'jenis_sumber' },
          { header: 'Keterangan', key: 'keterangan' },
          { header: 'Debet', key: 'debet', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Kredit', key: 'kredit', align: 'right', format: (v) => formatRupiah(Number(v)) },
          { header: 'Saldo', key: 'saldo', align: 'right', format: (v) => formatRupiah(Number(v)) },
        ],
      };
    }

    if (finJenis === 'NERACA') {
      const rows = [
        ...((financeData?.aset || []) as Array<Record<string, unknown>>),
        ...((financeData?.kewajiban || []) as Array<Record<string, unknown>>),
        ...((financeData?.modal || []) as Array<Record<string, unknown>>),
      ];
      return {
        title: 'Laporan Neraca (Posisi Keuangan)',
        subtitle: `Per Tanggal ${formatTanggal(tglSelesai)}`,
        filenameBase: `neraca-${tglSelesai}`,
        rows,
        columns: [
          { header: 'Kelompok', key: 'tipe' },
          { header: 'Kode Akun', key: 'kode' },
          { header: 'Nama Akun', key: 'nama' },
          { header: 'Saldo', key: 'saldo', align: 'right', format: (v) => formatRupiah(Number(v)) },
        ],
      };
    }

    const rows = [
      ...((financeData?.pendapatan || []) as Array<Record<string, unknown>>),
      ...((financeData?.hpp || []) as Array<Record<string, unknown>>),
      ...((financeData?.beban || []) as Array<Record<string, unknown>>),
    ];
    return {
      title: 'Laporan Laba Rugi',
      subtitle: periodLabel,
      filenameBase: `laba-rugi-${tglSelesai}`,
      rows,
      columns: [
        { header: 'Kelompok', key: 'tipe' },
        { header: 'Kode Akun', key: 'kode' },
        { header: 'Nama Akun', key: 'nama' },
        { header: 'Nilai', key: 'saldo', align: 'right', format: (v) => formatRupiah(Number(v)) },
      ],
    };
  }, [
    activeTab,
    salesData,
    salesMode,
    purchaseData,
    purchaseMode,
    invData,
    invMode,
    perTanggal,
    returLabaData,
    agingData,
    agingJenis,
    financeData,
    finJenis,
    tglMulai,
    tglSelesai,
    effectiveModalAsCode,
  ]);

  const handleExport = (kind: 'csv' | 'xlsx' | 'pdf') => {
    const meta = {
      title: exportSpec.title,
      subtitle: exportSpec.subtitle,
      companyName: branding.nama_perusahaan || 'TOKO',
      companyAddress: branding.alamat || undefined,
      filenameBase: exportSpec.filenameBase,
      landscape:
        branding.printer_orientasi === 'LANDSCAPE'
          ? true
          : exportSpec.columns.length > 6
            ? true
            : false,
    };
    if (kind === 'csv') exportReportCsv(exportSpec.columns, exportSpec.rows, meta);
    else if (kind === 'xlsx') exportReportXlsx(exportSpec.columns, exportSpec.rows, meta);
    else exportReportPdf(exportSpec.columns, exportSpec.rows, meta);
    showSnackbar(`Laporan berhasil diekspor ke ${kind.toUpperCase()}.`, 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header + Export Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Laporan &amp; Analisis Bisnis
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Pelaporan penjualan, pembelian, persediaan historis, umur piutang/hutang, dan laporan keuangan lengkap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outlined"
            size="small"
            startIcon={<Download className="w-4 h-4" />}
            onClick={() => handleExport('csv')}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            CSV
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<FileSpreadsheet className="w-4 h-4" />}
            onClick={() => handleExport('xlsx')}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            Excel (.xlsx)
          </Button>
          <Button
            variant="contained"
            size="small"
            startIcon={<FileText className="w-4 h-4" />}
            onClick={() => handleExport('pdf')}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            PDF
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<Printer className="w-4 h-4" />}
            onClick={() => {
              const orient: PrinterOrientation =
                branding.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
              void triggerSmartPrint({
                paper:
                  branding.printer_ukuran_kertas === 'A5'
                    ? 'A5'
                    : 'A4',
                orientation: orient,
                deviceName: useAppStore.getState().devicePrinterName,
                silent: false,
              });
            }}
            sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
          >
            Cetak ({branding.printer_orientasi === 'LANDSCAPE' ? 'Horizontal' : 'Vertikal'})
          </Button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-3 pt-1 print:hidden">
        <Tabs
          value={activeTab}
          onChange={(_e, val) => handleTabChange(val)}
          variant="scrollable"
          scrollButtons="auto"
        >
          <Tab value="penjualan" label="Penjualan (4 Mode)" sx={{ whiteSpace: 'nowrap' }} />
          <Tab value="pembelian" label="Pembelian (4 Mode)" sx={{ whiteSpace: 'nowrap' }} />
          <Tab value="persediaan" label="Persediaan & Konsistensi" sx={{ whiteSpace: 'nowrap' }} />
          <Tab value="retur-laba" label="Retur & Laba Kotor" sx={{ whiteSpace: 'nowrap' }} />
          <Tab value="aging" label="Piutang & Hutang Aging" sx={{ whiteSpace: 'nowrap' }} />
          <Tab value="keuangan" label="Buku Besar, Neraca & Laba Rugi" sx={{ whiteSpace: 'nowrap' }} />
        </Tabs>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
          {(activeTab === 'penjualan' ||
            activeTab === 'pembelian' ||
            activeTab === 'retur-laba' ||
            (activeTab === 'keuangan' && finJenis !== 'NERACA')) && (
            <>
              <RegionalDateField
                label="Tanggal Mulai"
                value={tglMulai}
                onChange={(val) => setTglMulai(val)}
              />
              <RegionalDateField
                label="Tanggal Selesai"
                value={tglSelesai}
                onChange={(val) => setTglSelesai(val)}
              />
            </>
          )}

          {activeTab === 'keuangan' && finJenis === 'NERACA' && (
            <RegionalDateField
              label="Per Tanggal"
              value={tglSelesai}
              onChange={(val) => setTglSelesai(val)}
            />
          )}

          {(activeTab === 'persediaan' || activeTab === 'aging') && (
            <RegionalDateField
              label="Per Tanggal"
              value={perTanggal}
              onChange={(val) => setPerTanggal(val)}
            />
          )}

          {activeTab === 'penjualan' && (
            <>
              <TextField
                select
                label="Mode Tampilan"
                size="small"
                value={salesMode}
                onChange={(e) => setSalesMode(e.target.value as ReportMode)}
              >
                <MenuItem value="DAFTAR_FAKTUR">Daftar Faktur</MenuItem>
                <MenuItem value="HARIAN">Rekap Harian</MenuItem>
                <MenuItem value="RINCIAN_FAKTUR">Rincian per Faktur</MenuItem>
                <MenuItem value="RINCIAN_BARANG">Rincian per Barang</MenuItem>
              </TextField>
              <TextField
                select
                label="Gudang"
                size="small"
                value={gudangId}
                onChange={(e) => setGudangId(e.target.value)}
              >
                <MenuItem value="">Semua Gudang</MenuItem>
                {refs.gudang.map((g) => (
                  <MenuItem key={g.id} value={String(g.id)}>
                    {g.nama}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Pelanggan"
                size="small"
                value={pelangganId}
                onChange={(e) => setPelangganId(e.target.value)}
              >
                <MenuItem value="">Semua Pelanggan</MenuItem>
                {refs.pelanggan.map((p) => (
                  <MenuItem key={p.id} value={String(p.id)}>
                    {p.nama}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Status / Bayar"
                size="small"
                value={caraBayar}
                onChange={(e) => setCaraBayar(e.target.value)}
              >
                <MenuItem value="">Semua Cara Bayar</MenuItem>
                <MenuItem value="TUNAI">Tunai</MenuItem>
                <MenuItem value="KREDIT">Kredit</MenuItem>
              </TextField>
            </>
          )}

          {activeTab === 'pembelian' && (
            <>
              <TextField
                select
                label="Mode Tampilan"
                size="small"
                value={purchaseMode}
                onChange={(e) => setPurchaseMode(e.target.value as ReportMode)}
              >
                <MenuItem value="DAFTAR_FAKTUR">Daftar Faktur</MenuItem>
                <MenuItem value="HARIAN">Rekap Harian</MenuItem>
                <MenuItem value="RINCIAN_FAKTUR">Rincian per Faktur</MenuItem>
                <MenuItem value="RINCIAN_BARANG">Rincian per Barang</MenuItem>
              </TextField>
              <TextField
                select
                label="Gudang"
                size="small"
                value={gudangId}
                onChange={(e) => setGudangId(e.target.value)}
              >
                <MenuItem value="">Semua Gudang</MenuItem>
                {refs.gudang.map((g) => (
                  <MenuItem key={g.id} value={String(g.id)}>
                    {g.nama}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Supplier"
                size="small"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
              >
                <MenuItem value="">Semua Supplier</MenuItem>
                {refs.supplier.map((s) => (
                  <MenuItem key={s.id} value={String(s.id)}>
                    {s.kode} — {s.nama}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Status"
                size="small"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <MenuItem value="">Posted (Aktif)</MenuItem>
                <MenuItem value="DRAFT">Draft</MenuItem>
                <MenuItem value="BATAL">Batal</MenuItem>
              </TextField>
            </>
          )}

          {activeTab === 'persediaan' && (
            <>
              <TextField
                select
                label="Mode Persediaan"
                size="small"
                value={invMode}
                onChange={(e) => setInvMode(e.target.value as 'SAAT_INI' | 'HISTORIS')}
              >
                <MenuItem value="SAAT_INI">Stok Saat Ini</MenuItem>
                <MenuItem value="HISTORIS">Historis per Tanggal</MenuItem>
              </TextField>
              <TextField
                select
                label="Gudang"
                size="small"
                value={gudangId}
                onChange={(e) => setGudangId(e.target.value)}
              >
                <MenuItem value="">Semua Gudang</MenuItem>
                {refs.gudang.map((g) => (
                  <MenuItem key={g.id} value={String(g.id)}>
                    {g.nama}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Kategori"
                size="small"
                value={kategoriId}
                onChange={(e) => setKategoriId(e.target.value)}
              >
                <MenuItem value="">Semua Kategori</MenuItem>
                {refs.kategori.map((k) => (
                  <MenuItem key={k.id} value={String(k.id)}>
                    {k.nama}
                  </MenuItem>
                ))}
              </TextField>
              <FormControlLabel
                control={<Checkbox checked={hanyaMinimum} onChange={(e) => setHanyaMinimum(e.target.checked)} size="small" />}
                label={<span className="text-xs font-medium">Hanya Stok Minimum</span>}
              />
            </>
          )}

          {activeTab === 'aging' && (
            <TextField
              select
              label="Jenis Aging"
              size="small"
              value={agingJenis}
              onChange={(e) => setAgingJenis(e.target.value as 'PIUTANG' | 'HUTANG')}
            >
              <MenuItem value="PIUTANG">Piutang Pelanggan</MenuItem>
              <MenuItem value="HUTANG">Hutang Supplier</MenuItem>
            </TextField>
          )}

          {activeTab === 'keuangan' && (
            <>
              <TextField
                select
                label="Jenis Laporan Keuangan"
                size="small"
                value={finJenis}
                onChange={(e) => setFinJenis(e.target.value as 'LABA_RUGI' | 'NERACA' | 'BUKU_BESAR')}
              >
                <MenuItem value="LABA_RUGI">Laba Rugi</MenuItem>
                <MenuItem value="NERACA">Neraca (Posisi Keuangan)</MenuItem>
                <MenuItem value="BUKU_BESAR">Buku Besar per Akun</MenuItem>
              </TextField>
              {finJenis === 'BUKU_BESAR' && (
                <TextField
                  select
                  label="Akun COA"
                  size="small"
                  value={coaId}
                  onChange={(e) => setCoaId(e.target.value)}
                  className="lg:col-span-2"
                >
                  {refs.coa.map((c) => (
                    <MenuItem key={c.id} value={String(c.id)}>
                      {c.kode} — {c.nama}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </>
          )}

          {(activeTab === 'penjualan' || activeTab === 'pembelian' || activeTab === 'persediaan') && (
            <TextField
              label="Cari Nomor / Nama"
              size="small"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ketik kata kunci..."
            />
          )}

          {(activeTab === 'penjualan' || activeTab === 'pembelian') && (
            <FormControlLabel
              control={
                <Checkbox
                  checked={hanyaRetur}
                  onChange={(e) => setHanyaRetur(e.target.checked)}
                  size="small"
                />
              }
              label={<span className="text-xs font-medium">Hanya retur</span>}
            />
          )}

          {kodeModalConfig.aktif &&
            (activeTab === 'penjualan' ||
              activeTab === 'pembelian' ||
              activeTab === 'persediaan' ||
              activeTab === 'retur-laba') && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={effectiveModalAsCode}
                    disabled={!canViewModalCost}
                    onChange={(e) => setModalAsCode(e.target.checked)}
                    size="small"
                  />
                }
                label={<span className="text-xs font-medium">Modal sebagai kode</span>}
              />
            )}

          <div className="flex justify-end">
            <Button
              variant="outlined"
              startIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
              onClick={loadReport}
              sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
            >
              Terapkan
            </Button>
          </div>
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      {loading ? (
        <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-3">
          <Skeleton height={32} width="40%" />
          <Skeleton height={220} />
        </div>
      ) : (
        <>
          {/* TAB 1: PENJUALAN */}
          {activeTab === 'penjualan' && salesData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <SummaryTile label="Jumlah Faktur" value={formatAngka(salesData.summary.jumlah_faktur)} />
                <SummaryTile label="Total Omzet" value={formatRupiah(salesData.summary.total_omzet)} />
                <SummaryTile
                  label={effectiveModalAsCode ? 'Kode Total HPP' : 'Total HPP'}
                  value={
                    effectiveModalAsCode
                      ? String(salesData.summary.kode_total_hpp || '-')
                      : salesData.summary.total_hpp === null
                        ? 'Tersembunyi'
                        : formatRupiah(salesData.summary.total_hpp)
                  }
                />
                <SummaryTile
                  label="Laba Kotor"
                  value={
                    salesData.summary.total_laba_kotor === null
                      ? 'Tersembunyi'
                      : formatRupiah(salesData.summary.total_laba_kotor)
                  }
                  accent="success"
                />
                <SummaryTile label="Sisa Piutang" value={formatRupiah(salesData.summary.total_piutang)} accent="warning" />
              </div>

              <ReportTableCard title={exportSpec.title} subtitle={exportSpec.subtitle}>
                {salesData.rows.length === 0 ? (
                  <EmptyReportNotice />
                ) : (
                  <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                )}
              </ReportTableCard>
            </div>
          )}

          {/* TAB 2: PEMBELIAN */}
          {activeTab === 'pembelian' && purchaseData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <SummaryTile label="Jumlah Faktur" value={formatAngka(purchaseData.summary.jumlah_faktur)} />
                <SummaryTile label="Total Pembelian" value={formatRupiah(purchaseData.summary.total_beli)} />
                <SummaryTile label="Total PPN" value={formatRupiah(purchaseData.summary.total_ppn)} />
                <SummaryTile label="Sisa Hutang" value={formatRupiah(purchaseData.summary.total_hutang)} accent="warning" />
              </div>

              <ReportTableCard title={exportSpec.title} subtitle={exportSpec.subtitle}>
                {purchaseData.rows.length === 0 ? (
                  <EmptyReportNotice />
                ) : (
                  <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                )}
              </ReportTableCard>
            </div>
          )}

          {/* TAB 3: PERSEDIAAN & KONSISTENSI STOK */}
          {activeTab === 'persediaan' && invData && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <SummaryTile label="Baris Gudang/SKU" value={formatAngka(invData.summary.totalItem)} />
                <SummaryTile label="Total Qty Stok" value={formatAngka(invData.summary.totalQty)} />
                <SummaryTile
                  label={effectiveModalAsCode ? 'Kode Nilai Persediaan' : 'Nilai Persediaan'}
                  value={
                    effectiveModalAsCode
                      ? String(invData.summary.kode_total_nilai || '-')
                      : invData.summary.totalNilai === null
                        ? 'Tersembunyi'
                        : formatRupiah(invData.summary.totalNilai)
                  }
                />
                <SummaryTile
                  label="Di Bawah Stok Min."
                  value={formatAngka(invData.summary.diBawahMin)}
                  accent={invData.summary.diBawahMin > 0 ? 'warning' : 'default'}
                />
              </div>

              <ReportTableCard title={exportSpec.title} subtitle={exportSpec.subtitle}>
                {invData.rows.length === 0 ? (
                  <EmptyReportNotice />
                ) : (
                  <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                )}
              </ReportTableCard>

              {consistencyData && (
                <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#1565C0]" />
                        <span>Uji Konsistensi Saldo Stok vs Kartu Stok</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Membandingkan saldo `inv_stok_gudang` terhadap akumulasi mutasi masuk/keluar pada `inv_kartu_stok`.
                      </p>
                    </div>
                    <Button
                      variant={consistencyData.jumlahBermasalah > 0 ? 'contained' : 'outlined'}
                      color={consistencyData.jumlahBermasalah > 0 ? 'warning' : 'primary'}
                      size="small"
                      startIcon={<Wrench className="w-4 h-4" />}
                      onClick={handleReconcile}
                      disabled={reconciling}
                      sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
                    >
                      {reconciling ? 'Menyelaraskan...' : 'Rekonsiliasi Stok'}
                    </Button>
                  </div>

                  <div className="text-sm flex items-center gap-2">
                    <CheckCircle2
                      className={`w-4 h-4 ${
                        consistencyData.jumlahBermasalah === 0 ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    />
                    <span className="font-tabular">
                      {consistencyData.totalDiperiksa} pasangan barang/gudang diperiksa ·{' '}
                      <strong>{consistencyData.jumlahBermasalah}</strong> selisih ditemukan
                    </span>
                  </div>

                  {consistencyData.jumlahBermasalah > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <th className="py-2 text-left">Barang</th>
                            <th className="py-2 text-left">Gudang</th>
                            <th className="py-2 text-right">Stok Gudang</th>
                            <th className="py-2 text-right">Kartu Stok</th>
                            <th className="py-2 text-right">Selisih</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {consistencyData.items
                            .filter((i: any) => !i.konsisten)
                            .map((i: any) => (
                              <tr key={`${i.barang_id}-${i.gudang_id}`}>
                                <td className="py-2 font-medium">{i.barang_kode} — {i.barang_nama}</td>
                                <td className="py-2">{i.gudang_nama}</td>
                                <td className="py-2 text-right font-tabular">{formatAngka(i.stok_gudang)}</td>
                                <td className="py-2 text-right font-tabular">{formatAngka(i.sum_mutasi_kartu)}</td>
                                <td className="py-2 text-right font-tabular text-red-600 font-semibold">
                                  {formatAngka(i.selisih)}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* TAB 4: RETUR & LABA KOTOR */}
          {activeTab === 'retur-laba' && returLabaData && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <SummaryTile label="Penjualan Bruto" value={formatRupiah(returLabaData.summary.totalPenjualan)} />
                <SummaryTile label="Retur Penjualan" value={formatRupiah(returLabaData.summary.totalReturJual)} accent="warning" />
                <SummaryTile label="Penjualan Bersih" value={formatRupiah(returLabaData.summary.penjualanBersih)} />
                <SummaryTile
                  label={effectiveModalAsCode ? 'Kode Total HPP' : 'Total HPP'}
                  value={
                    effectiveModalAsCode
                      ? String(returLabaData.summary.kode_total_hpp || '-')
                      : returLabaData.summary.totalHpp === null
                        ? 'Tersembunyi'
                        : formatRupiah(returLabaData.summary.totalHpp)
                  }
                />
                <SummaryTile
                  label="Laba Kotor Bersih"
                  value={
                    returLabaData.summary.labaKotor === null
                      ? 'Tersembunyi'
                      : formatRupiah(returLabaData.summary.labaKotor)
                  }
                  accent="success"
                />
              </div>

              <ReportTableCard title="Rincian Laba Kotor per Faktur" subtitle={exportSpec.subtitle}>
                {returLabaData.labaKotorList.length === 0 ? (
                  <EmptyReportNotice />
                ) : (
                  <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                )}
              </ReportTableCard>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <ReportTableCard title="Daftar Retur Penjualan" subtitle={`${returLabaData.returJual.length} transaksi`}>
                  {returLabaData.returJual.length === 0 ? (
                    <EmptyReportNotice />
                  ) : (
                    <GenericReportTable
                      rows={returLabaData.returJual}
                      columns={[
                        { header: 'No Bukti', key: 'no_bukti' },
                        { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
                        { header: 'Pelanggan', key: 'pelanggan_nama' },
                        { header: 'Sumber', key: 'sumber' },
                        { header: 'Ref Faktur', key: 'ref_faktur' },
                        { header: 'Total', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
                      ]}
                    />
                  )}
                </ReportTableCard>

                <ReportTableCard title="Daftar Retur Pembelian" subtitle={`${returLabaData.returBeli.length} transaksi`}>
                  {returLabaData.returBeli.length === 0 ? (
                    <EmptyReportNotice />
                  ) : (
                    <GenericReportTable
                      rows={returLabaData.returBeli}
                      columns={[
                        { header: 'No Bukti', key: 'no_bukti' },
                        { header: 'Tanggal', key: 'tanggal', format: (v) => formatTanggal(String(v)) },
                        { header: 'Supplier', key: 'supplier_nama' },
                        { header: 'Sumber', key: 'sumber' },
                        { header: 'Ref Faktur', key: 'ref_faktur' },
                        { header: 'Total', key: 'total', align: 'right', format: (v) => formatRupiah(Number(v)) },
                      ]}
                    />
                  )}
                </ReportTableCard>
              </div>
            </div>
          )}

          {/* TAB 5: PIUTANG & HUTANG AGING */}
          {activeTab === 'aging' && agingData && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                <SummaryTile label={`Total ${agingJenis === 'PIUTANG' ? 'Piutang' : 'Hutang'}`} value={formatRupiah(agingData.totalSisa)} />
                {agingData.buckets.map((b: any) => (
                  <SummaryTile
                    key={b.label}
                    label={b.label}
                    value={formatRupiah(b.nilai)}
                    accent={b.label === '> 90 Hari' && b.nilai > 0 ? 'warning' : 'default'}
                  />
                ))}
              </div>

              <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
                <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100 mb-3">
                  Distribusi Umur {agingJenis === 'PIUTANG' ? 'Piutang' : 'Hutang'}
                </h3>
                <div className="w-full h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={agingData.buckets}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickFormatter={(v) => (Number(v) >= 1_000_000 ? `${(Number(v) / 1_000_000).toFixed(1)}jt` : `${Math.round(Number(v) / 1000)}rb`)}
                      />
                      <RechartsTooltip formatter={(value: unknown) => formatRupiah(Number(value))} />
                      <Bar dataKey="nilai" name="Saldo" fill="#1565C0" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <ReportTableCard title={exportSpec.title} subtitle={exportSpec.subtitle}>
                {agingData.rows.length === 0 ? (
                  <EmptyReportNotice />
                ) : (
                  <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                )}
              </ReportTableCard>
            </div>
          )}

          {/* TAB 6: KEUANGAN (BUKU BESAR, NERACA, LABA RUGI) */}
          {activeTab === 'keuangan' && financeData && (
            <div className="space-y-5">
              {finJenis === 'BUKU_BESAR' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <SummaryTile
                      label="Akun Terpilih"
                      value={financeData.coa ? `${financeData.coa.kode} · ${financeData.coa.nama}` : '-'}
                    />
                    <SummaryTile label="Saldo Awal Periode" value={formatRupiah(financeData.saldoAwal)} />
                    <SummaryTile label="Saldo Akhir Periode" value={formatRupiah(financeData.saldoAkhir)} accent="success" />
                  </div>
                  <ReportTableCard title={exportSpec.title} subtitle={exportSpec.subtitle}>
                    {financeData.rows.length === 0 ? (
                      <EmptyReportNotice />
                    ) : (
                      <GenericReportTable columns={exportSpec.columns} rows={exportSpec.rows} />
                    )}
                  </ReportTableCard>
                </>
              )}

              {finJenis === 'LABA_RUGI' && financeData.summary && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <SummaryTile label="Total Pendapatan" value={formatRupiah(financeData.summary.totalPendapatan)} />
                    <SummaryTile label="Harga Pokok (HPP)" value={formatRupiah(financeData.summary.totalHpp)} />
                    <SummaryTile label="Laba Kotor" value={formatRupiah(financeData.summary.labaKotor)} />
                    <SummaryTile label="Beban Operasional" value={formatRupiah(financeData.summary.totalBeban)} />
                    <SummaryTile
                      label="Laba / Rugi Bersih"
                      value={formatRupiah(financeData.summary.labaBersih)}
                      accent={financeData.summary.labaBersih >= 0 ? 'success' : 'warning'}
                    />
                  </div>
                  <ReportTableCard title="Rincian Laporan Laba Rugi" subtitle={exportSpec.subtitle}>
                    <div className="space-y-6">
                      <StatementSection title="Pendapatan" rows={financeData.pendapatan} totalLabel="Total Pendapatan" total={financeData.summary.totalPendapatan} />
                      <StatementSection title="Harga Pokok Penjualan (HPP)" rows={financeData.hpp} totalLabel="Total HPP" total={financeData.summary.totalHpp} />
                      <StatementSection title="Beban Operasional" rows={financeData.beban} totalLabel="Total Beban" total={financeData.summary.totalBeban} />
                      <div className="pt-3 border-t-2 border-slate-200 dark:border-slate-700 flex justify-between items-center text-base font-bold">
                        <span>Laba / Rugi Bersih Periode Ini</span>
                        <span className={`font-tabular ${financeData.summary.labaBersih >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                          {formatRupiah(financeData.summary.labaBersih)}
                        </span>
                      </div>
                    </div>
                  </ReportTableCard>
                </>
              )}

              {finJenis === 'NERACA' && financeData.summary && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <SummaryTile label="Total Aset" value={formatRupiah(financeData.summary.totalAset)} />
                    <SummaryTile label="Total Kewajiban" value={formatRupiah(financeData.summary.totalKewajiban)} />
                    <SummaryTile label="Total Ekuitas" value={formatRupiah(financeData.summary.totalEkuitas)} />
                    <SummaryTile
                      label="Status Keseimbangan"
                      value={financeData.summary.seimbang ? 'Seimbang (Balance)' : 'Selisih'}
                      accent={financeData.summary.seimbang ? 'success' : 'warning'}
                    />
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <ReportTableCard title="Aktiva (Aset)" subtitle={exportSpec.subtitle}>
                      <StatementSection title="Daftar Akun Aset" rows={financeData.aset} totalLabel="Total Aset" total={financeData.summary.totalAset} />
                    </ReportTableCard>
                    <ReportTableCard title="Pasiva (Kewajiban & Ekuitas)" subtitle={exportSpec.subtitle}>
                      <div className="space-y-6">
                        <StatementSection title="Kewajiban" rows={financeData.kewajiban} totalLabel="Total Kewajiban" total={financeData.summary.totalKewajiban} />
                        <StatementSection title="Modal & Ekuitas" rows={financeData.modal} totalLabel="Total Ekuitas" total={financeData.summary.totalEkuitas} />
                        <div className="pt-3 border-t-2 border-slate-200 dark:border-slate-700 flex justify-between items-center text-base font-bold">
                          <span>Total Kewajiban &amp; Ekuitas</span>
                          <span className="font-tabular">{formatRupiah(financeData.summary.totalPasiva)}</span>
                        </div>
                      </div>
                    </ReportTableCard>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  accent = 'default',
}: {
  label: string;
  value: string;
  accent?: 'default' | 'success' | 'warning';
}) {
  const colorClass =
    accent === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : accent === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4">
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{label}</div>
      <div className={`mt-1.5 text-lg font-bold font-tabular truncate ${colorClass}`}>{value}</div>
    </div>
  );
}

function ReportTableCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-200/70 dark:border-slate-800">
        <div>
          <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function GenericReportTable({
  columns,
  rows,
}: {
  columns: ExportColumn[];
  rows: Array<Record<string, unknown>>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            {columns.map((c) => (
              <th
                key={c.key}
                className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                  c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left'
                }`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {rows.map((row, idx) => {
            const isReturRow = Boolean(row.is_retur) || Boolean(row.has_retur);
            return (
              <tr
                key={idx}
                className={
                  isReturRow
                    ? 'bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-50/80 dark:hover:bg-rose-950/30'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                }
              >
                {columns.map((c, colIdx) => {
                  const raw = row[c.key];
                  const formatted = c.format ? c.format(raw, row) : raw ?? '-';
                  const isNeg = typeof raw === 'number' && raw < 0;
                  return (
                    <td
                      key={c.key}
                      className={`py-2.5 px-3 whitespace-nowrap ${
                        c.align === 'right'
                          ? 'text-right font-tabular'
                          : c.align === 'center'
                            ? 'text-center font-tabular'
                            : 'text-left'
                      } ${isNeg ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span>{String(formatted)}</span>
                        {colIdx === 0 && isReturRow && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200">
                            RETUR
                          </span>
                        )}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StatementSection({
  title,
  rows,
  totalLabel,
  total,
}: {
  title: string;
  rows: Array<{ kode: string; nama: string; saldo: number }>;
  totalLabel: string;
  total: number;
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">{title}</h4>
      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
        {rows.map((r) => (
          <div key={`${r.kode}-${r.nama}`} className="py-2 flex items-center justify-between text-sm">
            <span className="text-slate-700 dark:text-slate-200">
              <span className="font-tabular text-xs text-slate-400 mr-2">{r.kode}</span>
              {r.nama}
            </span>
            <span className="font-tabular font-medium">{formatRupiah(r.saldo)}</span>
          </div>
        ))}
      </div>
      <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-700 flex justify-between text-sm font-semibold">
        <span>{totalLabel}</span>
        <span className="font-tabular">{formatRupiah(total)}</span>
      </div>
    </div>
  );
}

function EmptyReportNotice() {
  return (
    <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
      Tidak ada data yang cocok dengan filter dan rentang tanggal yang dipilih.
    </div>
  );
}
