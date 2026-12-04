import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Skeleton,
  Switch,
  Tab,
  Tabs,
  TextField,
} from '@mui/material';
import {
  AlertTriangle,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Keyboard,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import Papa from 'papaparse';
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../lib/api.ts';
import { formatAngka, formatWaktu } from '../lib/format.ts';
import {
  DEFAULT_SHORTCUTS,
  eventToShortcutString,
  resolveEffectiveShortcuts,
  SHORTCUT_ACTIONS,
} from '../lib/shortcuts.ts';
import { useAppStore } from '../stores/useAppStore.ts';

type UtilTab = 'import-export' | 'backup' | 'shortcuts';
type ImportEntity = 'barang' | 'pelanggan' | 'supplier';
type ExportEntity = 'barang' | 'pelanggan' | 'supplier' | 'penjualan' | 'pembelian';

interface PreviewRow {
  rowIndex: number;
  kode: string;
  nama: string;
  action: 'BARU' | 'UPDATE' | 'ERROR';
  error: string | null;
}

interface PreviewSummary {
  entity: ImportEntity;
  total: number;
  baru: number;
  update: number;
  error: number;
  rows: PreviewRow[];
}

interface BackupConfig {
  lokasi: string;
  autoOnExit: boolean;
  intervalMinutes: number;
  retensi: number;
}

interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  format: 'sql' | 'json';
}

const TEMPLATE_HEADERS: Record<ImportEntity, string[]> = {
  barang: [
    'kode',
    'barcode',
    'nama',
    'merek',
    'kategori_kode',
    'satuan_kode',
    'harga_beli',
    'harga_jual',
    'harga_grosir',
    'stok_awal',
    'stok_minimum',
    'boleh_minus',
    'deskripsi',
    'catatan',
    'kustom_1',
    'aktif',
  ],
  pelanggan: [
    'kode',
    'nama',
    'kontak',
    'telepon',
    'email',
    'alamat',
    'level_harga',
    'limit_kredit',
    'saldo_awal_piutang',
    'aktif',
  ],
  supplier: [
    'kode',
    'nama',
    'kontak',
    'telepon',
    'email',
    'alamat',
    'npwp',
    'saldo_awal_hutang',
    'aktif',
  ],
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UtilitasPage() {
  const user = useAppStore((s) => s.user);
  const updateUser = useAppStore((s) => s.updateUser);
  const accessToken = useAppStore((s) => s.accessToken);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const autoOfferQuickBarang = useAppStore((s) => s.autoOfferQuickBarang);
  const setAutoOfferQuickBarang = useAppStore((s) => s.setAutoOfferQuickBarang);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [activeTab, setActiveTab] = useState<UtilTab>('import-export');

  // Import/Export states
  const [importEntity, setImportEntity] = useState<ImportEntity>('barang');
  const [exportEntity, setExportEntity] = useState<ExportEntity>('barang');
  const [rawImportRows, setRawImportRows] = useState<Array<Record<string, unknown>>>([]);
  const [importFilename, setImportFilename] = useState('');
  const [preview, setPreview] = useState<PreviewSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Backup states
  const [backupConfig, setBackupConfig] = useState<BackupConfig>({
    lokasi: './backups',
    autoOnExit: false,
    intervalMinutes: 0,
    retensi: 10,
  });
  const [pgDumpAvailable, setPgDumpAvailable] = useState(false);
  const [backupFiles, setBackupFiles] = useState<BackupFileInfo[]>([]);
  const [backupLoading, setBackupLoading] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [savingBackupCfg, setSavingBackupCfg] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<{ filename?: string; snapshot?: unknown; label: string } | null>(
    null
  );
  const [restoring, setRestoring] = useState(false);

  // Clear database states
  const [clearMode, setClearMode] = useState<'transaksi' | 'toko_baru' | 'total'>('transaksi');
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [clearCreateBackup, setClearCreateBackup] = useState(true);
  const [clearingDb, setClearingDb] = useState(false);

  // Shortcut states
  const [shortcuts, setShortcuts] = useState<Record<string, string>>(() =>
    resolveEffectiveShortcuts(user?.shortcut_json)
  );
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [savingShortcuts, setSavingShortcuts] = useState(false);

  useEffect(() => {
    setShortcuts(resolveEffectiveShortcuts(user?.shortcut_json));
  }, [user?.shortcut_json]);

  const loadBackupState = useCallback(async () => {
    setBackupLoading(true);
    try {
      const res = await apiFetch<{
        config: BackupConfig;
        pgDumpAvailable: boolean;
        files: BackupFileInfo[];
      }>('/api/utilitas/backup/config');
      setBackupConfig(res.config);
      setPgDumpAvailable(res.pgDumpAvailable);
      setBackupFiles(res.files || []);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memuat konfigurasi backup.', 'error');
    } finally {
      setBackupLoading(false);
    }
  }, [showSnackbar]);

  useEffect(() => {
    if (activeTab === 'backup') {
      loadBackupState();
    }
  }, [activeTab, loadBackupState]);

  // Capture key press when recording a shortcut
  useEffect(() => {
    if (!recordingKey) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingKey(null);
        return;
      }
      const combo = eventToShortcutString(e);
      if (!combo) return;
      setShortcuts((prev) => ({ ...prev, [recordingKey]: combo }));
      setRecordingKey(null);
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [recordingKey]);

  // ============================================================================
  // IMPORT & EXPORT HANDLERS
  // ============================================================================

  const handleDownloadTemplate = (format: 'xlsx' | 'csv') => {
    const headers = TEMPLATE_HEADERS[importEntity];
    const sampleRow: Record<string, string | number> =
      importEntity === 'barang'
        ? {
            kode: 'BRG-NEW01',
            barcode: '899100999001',
            nama: 'Contoh Barang Baru',
            kategori_kode: 'KAT-01',
            satuan_kode: 'PCS',
            harga_beli: 10000,
            harga_jual: 12500,
            harga_grosir: 11800,
            stok_awal: 20,
            stok_minimum: 5,
            boleh_minus: 'TIDAK',
            aktif: 'YA',
          }
        : importEntity === 'pelanggan'
          ? {
              kode: 'PLG-NEW01',
              nama: 'Toko Harapan Baru',
              kontak: 'Agus',
              telepon: '081299988877',
              email: 'agus@example.com',
              alamat: 'Jl. Sudirman No. 15',
              level_harga: 'UMUM',
              limit_kredit: 5000000,
              saldo_awal_piutang: 0,
              aktif: 'YA',
            }
          : {
              kode: 'SUP-NEW01',
              nama: 'PT Distributor Nusantara',
              kontak: 'Rina',
              telepon: '0217778889',
              email: 'sales@nusantara.example.com',
              alamat: 'Kawasan Industri Blok C4',
              npwp: '01.234.567.8-000.000',
              saldo_awal_hutang: 0,
              aktif: 'YA',
            };

    if (format === 'csv') {
      const csv = '\uFEFF' + Papa.unparse({ fields: headers, data: [sampleRow] });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, `template-${importEntity}.csv`);
    } else {
      const ws = XLSX.utils.json_to_sheet([sampleRow], { header: headers });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Template');
      XLSX.writeFile(wb, `template-${importEntity}.xlsx`);
    }
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportFilename(file.name);
    setPreview(null);

    try {
      let rows: Array<Record<string, unknown>> = [];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const text = await file.text();
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        rows = parsed.data;
      } else {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) throw new Error('File Excel kosong.');
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
      }

      if (!rows.length) {
        showSnackbar('File tidak memiliki baris data.', 'warning');
        return;
      }

      setRawImportRows(rows);
      const res = await apiFetch<PreviewSummary>('/api/utilitas/import/preview', {
        method: 'POST',
        body: JSON.stringify({ entity: importEntity, rows }),
      });
      setPreview(res);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membaca file import.', 'error');
    }
  };

  const handleCommitImport = async () => {
    if (!rawImportRows.length) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ created: number; updated: number; skipped: number }>(
        '/api/utilitas/import/commit',
        {
          method: 'POST',
          body: JSON.stringify({ entity: importEntity, rows: rawImportRows }),
        }
      );
      showSnackbar(
        `Import selesai: ${res.created} baru, ${res.updated} diperbarui, ${res.skipped} dilewati.`,
        'success'
      );
      setPreview(null);
      setRawImportRows([]);
      setImportFilename('');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memproses import data.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExportMassal = async (format: 'xlsx' | 'csv') => {
    setExporting(true);
    try {
      const res = await apiFetch<{ entity: string; rows: Array<Record<string, unknown>> }>(
        `/api/utilitas/export/${exportEntity}`
      );
      if (!res.rows.length) {
        showSnackbar('Tidak ada data untuk diekspor.', 'info');
        return;
      }
      const dateSlug = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        const csv = '\uFEFF' + Papa.unparse(res.rows);
        downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `export-${exportEntity}-${dateSlug}.csv`);
      } else {
        const ws = XLSX.utils.json_to_sheet(res.rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, exportEntity.toUpperCase());
        XLSX.writeFile(wb, `export-${exportEntity}-${dateSlug}.xlsx`);
      }
      showSnackbar(`Data ${exportEntity} berhasil diekspor ke ${format.toUpperCase()}.`, 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengekspor data.', 'error');
    } finally {
      setExporting(false);
    }
  };

  // ============================================================================
  // BACKUP & RESTORE HANDLERS
  // ============================================================================

  const handleSaveBackupConfig = async () => {
    setSavingBackupCfg(true);
    try {
      const res = await apiFetch<{ config: BackupConfig }>('/api/utilitas/backup/config', {
        method: 'PUT',
        body: JSON.stringify(backupConfig),
      });
      setBackupConfig(res.config);
      showSnackbar('Pengaturan backup otomatis disimpan.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan backup.', 'error');
    } finally {
      setSavingBackupCfg(false);
    }
  };

  const handleRunBackupNow = async () => {
    setRunningBackup(true);
    try {
      const res = await apiFetch<{ filename: string; engine: string }>('/api/utilitas/backup/run', {
        method: 'POST',
      });
      showSnackbar(
        `Backup berhasil dibuat: ${res.filename} (${res.engine === 'pg_dump' ? 'pg_dump SQL' : 'Snapshot JSON'}).`,
        'success'
      );
      await loadBackupState();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membuat backup.', 'error');
    } finally {
      setRunningBackup(false);
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    try {
      const base = serverUrl || '';
      const resp = await fetch(`${base}/api/utilitas/backup/download/${encodeURIComponent(filename)}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!resp.ok) throw new Error('Gagal mengunduh file backup.');
      const blob = await resp.blob();
      downloadBlob(blob, filename);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengunduh backup.', 'error');
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    try {
      await apiFetch(`/api/utilitas/backup/${encodeURIComponent(filename)}`, { method: 'DELETE' });
      showSnackbar(`File ${filename} dihapus.`, 'info');
      await loadBackupState();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menghapus file backup.', 'error');
    }
  };

  const handleUploadRestoreJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      setRestoreTarget({ snapshot: json, label: file.name });
    } catch {
      showSnackbar('File JSON backup tidak valid atau rusak.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      await apiFetch('/api/utilitas/backup/restore', {
        method: 'POST',
        body: JSON.stringify(
          restoreTarget.filename ? { filename: restoreTarget.filename } : { snapshot: restoreTarget.snapshot }
        ),
      });
      setRestoreTarget(null);
      showSnackbar('Database berhasil di-restore. Muat ulang halaman jika perlu menyegarkan sesi.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal melakukan restore.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmClearDb = async () => {
    if (clearConfirmText.trim().toUpperCase() !== 'HAPUS') {
      showSnackbar('Ketik HAPUS terlebih dahulu untuk mengonfirmasi.', 'warning');
      return;
    }
    setClearingDb(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        mode: string;
        backupFilename: string | null;
        backupWarning: string | null;
      }>('/api/utilitas/database/clear', {
        method: 'POST',
        body: JSON.stringify({
          mode: clearMode,
          confirmText: clearConfirmText.trim().toUpperCase(),
          createBackup: clearCreateBackup,
        }),
      });
      setClearDialogOpen(false);
      setClearConfirmText('');
      const backupMsg = res.backupFilename
        ? ` Backup pengaman disimpan: ${res.backupFilename}.`
        : res.backupWarning
          ? ` (${res.backupWarning})`
          : '';
      showSnackbar(`Database berhasil dibersihkan.${backupMsg}`, 'success');
      await loadBackupState();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membersihkan database.', 'error');
    } finally {
      setClearingDb(false);
    }
  };

  // ============================================================================
  // SHORTCUT HANDLERS
  // ============================================================================

  const handleSaveShortcuts = async () => {
    setSavingShortcuts(true);
    try {
      const res = await apiFetch<{ shortcut_json: Record<string, string> }>('/api/auth/shortcuts', {
        method: 'PATCH',
        body: JSON.stringify({ shortcuts }),
      });
      if (user) {
        updateUser({ ...user, shortcut_json: res.shortcut_json });
      }
      showSnackbar('Pintasan keyboard Anda disimpan dan langsung aktif.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pintasan keyboard.', 'error');
    } finally {
      setSavingShortcuts(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
          Import/Export, Backup Database &amp; Pintasan Keyboard
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Kelola migrasi data massal (Excel &amp; CSV), cadangan basis data berkala, dan konfigurasi shortcut per pengguna.
        </p>
      </div>

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-3 pt-1">
        <Tabs value={activeTab} onChange={(_e, val) => setActiveTab(val)} variant="scrollable" scrollButtons="auto">
          <Tab
            value="import-export"
            icon={<FileSpreadsheet className="w-4 h-4" />}
            iconPosition="start"
            label="Import & Export (XLSX/CSV)"
            sx={{ whiteSpace: 'nowrap' }}
          />
          <Tab
            value="backup"
            icon={<DatabaseBackup className="w-4 h-4" />}
            iconPosition="start"
            label="Backup & Restore Database"
            sx={{ whiteSpace: 'nowrap' }}
          />
          <Tab
            value="shortcuts"
            icon={<Keyboard className="w-4 h-4" />}
            iconPosition="start"
            label="Shortcut Keyboard"
            sx={{ whiteSpace: 'nowrap' }}
          />
        </Tabs>
      </div>

      {/* TAB 1: IMPORT & EXPORT MASSAL */}
      {activeTab === 'import-export' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Import Section */}
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Import Data Master (Pratinjau &amp; Validasi)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Jika kode sudah terdaftar, data akan diperbarui (UPDATE). Jika belum ada, akan ditambahkan sebagai data BARU.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <TextField
                select
                label="Jenis Data"
                size="small"
                value={importEntity}
                onChange={(e) => {
                  setImportEntity(e.target.value as ImportEntity);
                  setPreview(null);
                  setRawImportRows([]);
                  setImportFilename('');
                }}
                sx={{ minWidth: 190 }}
              >
                <MenuItem value="barang">Master Barang</MenuItem>
                <MenuItem value="pelanggan">Master Pelanggan</MenuItem>
                <MenuItem value="supplier">Master Supplier</MenuItem>
              </TextField>

              <Button
                variant="outlined"
                size="small"
                startIcon={<Download className="w-4 h-4" />}
                onClick={() => handleDownloadTemplate('xlsx')}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                Template .xlsx
              </Button>
              <Button
                variant="outlined"
                size="small"
                startIcon={<Download className="w-4 h-4" />}
                onClick={() => handleDownloadTemplate('csv')}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                Template .csv
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                component="label"
                variant="contained"
                startIcon={<Upload className="w-4 h-4" />}
                sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
              >
                Pilih File Excel / CSV
                <input
                  type="file"
                  hidden
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportFileChange}
                />
              </Button>
              {importFilename && (
                <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">{importFilename}</span>
              )}
            </div>

            {preview && (
              <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-tabular">
                  <span>
                    Total <strong>{preview.total}</strong> baris ·{' '}
                    <span className="text-emerald-600 font-semibold">{preview.baru} baru</span> ·{' '}
                    <span className="text-[#1565C0] font-semibold">{preview.update} update</span> ·{' '}
                    <span className="text-red-600 font-semibold">{preview.error} error</span>
                  </span>
                  <Button
                    variant="contained"
                    size="small"
                    disabled={importing || preview.baru + preview.update === 0}
                    onClick={handleCommitImport}
                    sx={{ minHeight: 38, whiteSpace: 'nowrap' }}
                  >
                    {importing ? 'Memproses...' : `Terapkan ${preview.baru + preview.update} Baris Valid`}
                  </Button>
                </div>

                <div className="max-h-72 overflow-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0">
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 px-3 text-left">#</th>
                        <th className="py-2 px-3 text-left">Kode</th>
                        <th className="py-2 px-3 text-left">Nama</th>
                        <th className="py-2 px-3 text-left">Status</th>
                        <th className="py-2 px-3 text-left">Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {preview.rows.slice(0, 100).map((r) => (
                        <tr key={r.rowIndex}>
                          <td className="py-1.5 px-3 font-tabular">{r.rowIndex}</td>
                          <td className="py-1.5 px-3 font-tabular font-medium">{r.kode}</td>
                          <td className="py-1.5 px-3">{r.nama}</td>
                          <td
                            className={`py-1.5 px-3 font-semibold ${
                              r.action === 'BARU'
                                ? 'text-emerald-600'
                                : r.action === 'UPDATE'
                                  ? 'text-[#1565C0]'
                                  : 'text-red-600'
                            }`}
                          >
                            {r.action}
                          </td>
                          <td className="py-1.5 px-3 text-slate-500">{r.error || 'Siap diimpor'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* Export Massal Section */}
          <section className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Export Data Massal
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ekspor seluruh daftar master barang, mitra, maupun riwayat transaksi ke Excel atau CSV.
              </p>
            </div>

            <TextField
              select
              fullWidth
              label="Entitas yang Diekspor"
              size="small"
              value={exportEntity}
              onChange={(e) => setExportEntity(e.target.value as ExportEntity)}
            >
              <MenuItem value="barang">Master Barang</MenuItem>
              <MenuItem value="pelanggan">Master Pelanggan</MenuItem>
              <MenuItem value="supplier">Master Supplier</MenuItem>
              <MenuItem value="penjualan">Daftar Transaksi Penjualan</MenuItem>
              <MenuItem value="pembelian">Daftar Transaksi Pembelian</MenuItem>
            </TextField>

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="contained"
                startIcon={<FileSpreadsheet className="w-4 h-4" />}
                disabled={exporting}
                onClick={() => handleExportMassal('xlsx')}
                sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
              >
                Export Excel (.xlsx)
              </Button>
              <Button
                variant="outlined"
                startIcon={<Download className="w-4 h-4" />}
                disabled={exporting}
                onClick={() => handleExportMassal('csv')}
                sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
              >
                Export CSV (.csv)
              </Button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: BACKUP & RESTORE DATABASE */}
      {activeTab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Pengaturan Backup Otomatis
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Mesin:{' '}
                  <strong>
                    {pgDumpAvailable ? 'pg_dump PostgreSQL tersedia' : 'Snapshot JSON Lengkap'}
                  </strong>
                </p>
              </div>
              <Button
                variant="contained"
                size="small"
                startIcon={<Play className="w-4 h-4" />}
                disabled={runningBackup}
                onClick={handleRunBackupNow}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                {runningBackup ? 'Membackup...' : 'Backup Sekarang'}
              </Button>
            </div>

            <div className="space-y-3 pt-1">
              <TextField
                fullWidth
                label="Lokasi Folder Backup"
                size="small"
                value={backupConfig.lokasi}
                onChange={(e) => setBackupConfig((prev) => ({ ...prev, lokasi: e.target.value }))}
                helperText="Relatif terhadap direktori server (bawaan: ./backups)"
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="Interval Otomatis (Menit)"
                  type="number"
                  size="small"
                  value={backupConfig.intervalMinutes}
                  onChange={(e) =>
                    setBackupConfig((prev) => ({ ...prev, intervalMinutes: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  helperText="0 = nonaktif"
                />
                <TextField
                  label="Retensi (Maks. File)"
                  type="number"
                  size="small"
                  value={backupConfig.retensi}
                  onChange={(e) =>
                    setBackupConfig((prev) => ({ ...prev, retensi: Math.max(1, Number(e.target.value) || 1) }))
                  }
                />
              </div>

              <FormControlLabel
                control={
                  <Checkbox
                    checked={backupConfig.autoOnExit}
                    onChange={(e) => setBackupConfig((prev) => ({ ...prev, autoOnExit: e.target.checked }))}
                  />
                }
                label={<span className="text-sm">Backup otomatis saat pengguna keluar (logout)</span>}
              />

              <div className="flex justify-end pt-1">
                <Button
                  variant="outlined"
                  startIcon={<Save className="w-4 h-4" />}
                  disabled={savingBackupCfg || !user?.is_superadmin}
                  onClick={handleSaveBackupConfig}
                  sx={{ minHeight: 40 }}
                >
                  {savingBackupCfg ? 'Menyimpan...' : 'Simpan Pengaturan Backup'}
                </Button>
              </div>
              {!user?.is_superadmin && (
                <Alert severity="info">Hanya Superadmin yang dapat mengubah konfigurasi dan memulihkan backup.</Alert>
              )}
            </div>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                  Arsip File Backup &amp; Restore
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Unduh salinan cadangan atau pulihkan kondisi database ke titik waktu tertentu.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  component="label"
                  variant="outlined"
                  size="small"
                  startIcon={<Upload className="w-4 h-4" />}
                  disabled={!user?.is_superadmin}
                  sx={{ minHeight: 38, whiteSpace: 'nowrap' }}
                >
                  Restore dari File JSON
                  <input type="file" hidden accept=".json" onChange={handleUploadRestoreJson} />
                </Button>
                <Button
                  variant="text"
                  size="small"
                  startIcon={<RefreshCw className={`w-4 h-4 ${backupLoading ? 'animate-spin' : ''}`} />}
                  onClick={loadBackupState}
                  sx={{ minHeight: 38 }}
                >
                  Segarkan
                </Button>
              </div>
            </div>

            {backupLoading ? (
              <Skeleton height={160} />
            ) : backupFiles.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada file backup tersimpan. Klik <strong>Backup Sekarang</strong> untuk membuat cadangan pertama.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                      <th className="py-2 text-left">Nama File</th>
                      <th className="py-2 text-left">Waktu</th>
                      <th className="py-2 text-right">Ukuran</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {backupFiles.map((f) => (
                      <tr key={f.filename} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 font-tabular text-xs font-medium">{f.filename}</td>
                        <td className="py-2.5 font-tabular text-xs text-slate-500">{formatWaktu(f.createdAt)}</td>
                        <td className="py-2.5 text-right font-tabular text-xs">{formatBytes(f.sizeBytes)}</td>
                        <td className="py-2.5 text-right space-x-1 whitespace-nowrap">
                          <Button
                            size="small"
                            variant="text"
                            startIcon={<Download className="w-3.5 h-3.5" />}
                            onClick={() => handleDownloadBackup(f.filename)}
                          >
                            Unduh
                          </Button>
                          {user?.is_superadmin && (
                            <>
                              <Button
                                size="small"
                                variant="text"
                                color="warning"
                                startIcon={<RotateCcw className="w-3.5 h-3.5" />}
                                onClick={() => setRestoreTarget({ filename: f.filename, label: f.filename })}
                              >
                                Restore
                              </Button>
                              <Button
                                size="small"
                                variant="text"
                                color="error"
                                startIcon={<Trash2 className="w-3.5 h-3.5" />}
                                onClick={() => handleDeleteBackup(f.filename)}
                              >
                                Hapus
                              </Button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Zona Reset / Bersihkan Database (Khusus Superadmin) */}
          <section className="lg:col-span-12 bg-white dark:bg-[#111827] rounded-2xl border border-red-200/80 dark:border-red-900/60 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-red-100 dark:border-red-950/60">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                    Bersihkan / Reset Database
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Gunakan fitur ini untuk menghapus data uji coba atau memulai pembukuan toko dari kondisi bersih.
                  </p>
                </div>
              </div>
              {!user?.is_superadmin && (
                <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  Khusus Superadmin
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  id: 'transaksi' as const,
                  title: 'Hapus Transaksi & Reset Stok ke 0',
                  hapus: 'Penjualan, Pembelian, Retur, Mutasi, Stok Opname, Kas, Jurnal, Kartu Stok & Tutup Buku.',
                  simpan: 'Master Barang, Harga, Pelanggan, Supplier, Gudang, COA, Pengaturan & Semua Pengguna.',
                },
                {
                  id: 'toko_baru' as const,
                  title: 'Mulai Toko Baru (Hapus Barang & Mitra)',
                  hapus: 'Semua Transaksi + Master Barang, Kategori, Supplier, Pelanggan (kecuali UMUM) & Karyawan.',
                  simpan: 'COA Akuntansi, Satuan, Gudang, Termin, Pengaturan Toko & Semua Akun Pengguna.',
                },
                {
                  id: 'total' as const,
                  title: 'Kosongkan Seluruh Data Total',
                  hapus: 'Semua Transaksi, Semua Master Data (Barang, Mitra, COA, Gudang) & Pengguna lain.',
                  simpan: 'Hanya akun Superadmin Anda saat ini & Pengaturan Toko dasar.',
                },
              ].map((opt) => {
                const selected = clearMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!user?.is_superadmin}
                    onClick={() => setClearMode(opt.id)}
                    className={`text-left p-4 rounded-xl border transition-all space-y-2 ${
                      selected
                        ? 'border-red-500 bg-red-50/60 dark:bg-red-950/30 ring-1 ring-red-500/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    } ${!user?.is_superadmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                  >
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {opt.title}
                    </div>
                    <div className="text-[11px] text-red-700 dark:text-red-300 leading-relaxed">
                      <strong>Dihapus:</strong> {opt.hapus}
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
                      <strong>Dipertahankan:</strong> {opt.simpan}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <FormControlLabel
                control={
                  <Checkbox
                    checked={clearCreateBackup}
                    disabled={!user?.is_superadmin}
                    onChange={(e) => setClearCreateBackup(e.target.checked)}
                  />
                }
                label={
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Buat backup pengaman otomatis sebelum membersihkan database (disarankan)
                  </span>
                }
              />
              <Button
                variant="contained"
                color="error"
                startIcon={<Trash2 className="w-4 h-4" />}
                disabled={!user?.is_superadmin}
                onClick={() => {
                  setClearConfirmText('');
                  setClearDialogOpen(true);
                }}
                sx={{ minHeight: 42, whiteSpace: 'nowrap' }}
              >
                Bersihkan Database Sekarang
              </Button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SHORTCUT KEYBOARD */}
      {activeTab === 'shortcuts' && (
        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                Konfigurasi Shortcut Keyboard ({user?.username})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Klik <strong>Rekam Tombol</strong> lalu tekan tombol fungsi (mis. F5, F6) atau kombinasi tombol (mis. Ctrl+Shift+J).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outlined"
                size="small"
                startIcon={<RotateCcw className="w-4 h-4" />}
                onClick={() => setShortcuts({ ...DEFAULT_SHORTCUTS })}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                Reset Bawaan
              </Button>
              <Button
                variant="contained"
                size="small"
                startIcon={<Save className="w-4 h-4" />}
                disabled={savingShortcuts}
                onClick={handleSaveShortcuts}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                {savingShortcuts ? 'Menyimpan...' : 'Simpan Shortcut'}
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-blue-200/80 dark:border-blue-800/70 bg-blue-50/50 dark:bg-blue-950/25 px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tawarkan Tambah Barang Cepat Otomatis
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Jika diaktifkan, saat mengetik atau memindai barang yang belum ada di Penjualan/Pembelian lalu tekan Enter, sistem otomatis menawarkan form Tambah Barang Cepat.
              </div>
            </div>
            <Switch
              checked={autoOfferQuickBarang}
              onChange={(e) => setAutoOfferQuickBarang(e.target.checked)}
            />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {SHORTCUT_ACTIONS.map((action) => {
              const isRecording = recordingKey === action.key;
              const currentCombo = (shortcuts[action.key] || action.defaultCombo).toUpperCase();
              const isDuplicate = SHORTCUT_ACTIONS.some(
                (other) =>
                  other.key !== action.key &&
                  (shortcuts[other.key] || other.defaultCombo).toUpperCase() === currentCombo
              );
              return (
                <div
                  key={action.key}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{action.label}</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          action.scope === 'transaksi'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {action.scope === 'transaksi' ? 'Penjualan & Pembelian' : 'Navigasi Global'}
                      </span>
                      {isDuplicate && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Tombol bentrok dengan aksi lain
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{action.description}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-tabular text-sm font-bold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 min-w-[96px] text-center">
                      {isRecording ? 'Tekan tombol...' : shortcuts[action.key] || action.defaultCombo}
                    </span>
                    <Button
                      variant={isRecording ? 'contained' : 'outlined'}
                      color={isRecording ? 'warning' : 'primary'}
                      size="small"
                      onClick={() => setRecordingKey(isRecording ? null : action.key)}
                      sx={{ minHeight: 38, whiteSpace: 'nowrap' }}
                    >
                      {isRecording ? 'Batal (Esc)' : 'Rekam Tombol'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Modal Konfirmasi Restore */}
      <Dialog open={Boolean(restoreTarget)} onClose={() => !restoring && setRestoreTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold">Konfirmasi Restore Database</DialogTitle>
        <DialogContent className="space-y-4">
          <Alert severity="warning">
            Data transaksi dan master saat ini akan ditimpa dengan isi dari file{' '}
            <strong>{restoreTarget?.label}</strong>. Pastikan Anda telah membuat backup terbaru sebelum melanjutkan.
          </Alert>
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setRestoreTarget(null)} disabled={restoring}>
              Batal
            </Button>
            <Button variant="contained" color="warning" onClick={handleConfirmRestore} disabled={restoring}>
              {restoring ? 'Memulihkan...' : 'Ya, Restore Sekarang'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Bersihkan Database */}
      <Dialog open={clearDialogOpen} onClose={() => !clearingDb && setClearDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold text-red-600 dark:text-red-400">
          Konfirmasi Bersihkan Database
        </DialogTitle>
        <DialogContent className="space-y-4">
          <Alert severity="error">
            Tindakan ini akan menghapus data secara permanen sesuai mode:{' '}
            <strong>
              {clearMode === 'transaksi'
                ? 'Hapus Transaksi & Reset Stok ke 0'
                : clearMode === 'toko_baru'
                  ? 'Mulai Toko Baru (Hapus Barang, Mitra & Transaksi)'
                  : 'Kosongkan Seluruh Data Total'}
            </strong>
            .
          </Alert>
          <TextField
            label="Ketik HAPUS untuk melanjutkan"
            placeholder="HAPUS"
            size="small"
            fullWidth
            autoFocus
            value={clearConfirmText}
            onChange={(e) => setClearConfirmText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setClearDialogOpen(false)} disabled={clearingDb}>
              Batal
            </Button>
            <Button
              variant="contained"
              color="error"
              disabled={clearingDb || clearConfirmText.trim().toUpperCase() !== 'HAPUS'}
              onClick={handleConfirmClearDb}
            >
              {clearingDb ? 'Membersihkan...' : 'Ya, Bersihkan Database'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
