import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Switch,
  TextField,
} from '@mui/material';
import { Building2, Calendar, Hash, ImagePlus, KeyRound, Printer, RefreshCw, RotateCcw, Save, SlidersHorizontal, Sparkles, Tag, Trash2, Wrench, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  DATE_REGION_OPTIONS,
  detectDeviceLocale,
  resolveDateFormat,
  type DateRegionPreset,
  type DeviceDateRegionPreference,
} from '../../shared/dateLocale.ts';
import {
  DEFAULT_BARANG_FIELDS_CONFIG,
  SPARE_PART_BARANG_FIELDS_PRESET,
  normalizeBarangFieldsConfig,
  validateBarangFieldsConfig,
  type BarangCustomFieldKey,
  type BarangFieldsConfig,
} from '../../shared/barangCustomFields.ts';
import {
  ALLOWED_KODE_MODAL_PEMBULATAN,
  DEFAULT_APP_KODE_MODAL_CONFIG,
  DEFAULT_BARANG_CEPAT_CONFIG,
  decodeKodeModal,
  encodeKodeModal,
  normalizeAppKodeModalConfig,
  validateKodeModalConfig,
  type BarangCepatConfig,
  type KodeModalConfig,
} from '../../shared/kodeModal.ts';
import {
  DEFAULT_BARANG_KODE_CONFIG,
  formatBarangKode,
  normalizeBarangKodeConfig,
  suggestStorePrefix,
  validateBarangKodeConfig,
  type BarangKodeConfig,
} from '../../shared/barangKode.ts';
import { apiFetch } from '../lib/api.ts';
import { formatRupiah, formatTanggal } from '../lib/format.ts';
import {
  isDesktopPrinterSupported,
  listDetectedPrinters,
  type DetectedPrinterInfo,
} from '../lib/printHelper.ts';
import { useAppStore } from '../stores/useAppStore.ts';

const schema = z.object({
  nama_perusahaan: z.string().trim().min(1, 'Nama aplikasi / toko wajib diisi').max(150),
  alamat: z.string().max(500),
  telepon: z.string().max(50),
  npwp: z.string().max(50),
  printer_ukuran_kertas: z.enum(['58MM', '80MM', 'A5', 'A4']),
  printer_orientasi: z.enum(['PORTRAIT', 'LANDSCAPE']),
  footer_nota: z.string().max(500),
  tema_default: z.enum(['light', 'dark', 'system']),
  date_region: z.enum(['auto', 'id-ID', 'id-ID-dash', 'id-ID-long', 'en-US', 'iso']),
});

type FormValues = z.infer<typeof schema>;

interface SettingsResponse extends FormValues {
  logo_data: string;
  kode_modal_config?: KodeModalConfig;
  barang_cepat_config?: BarangCepatConfig;
  barang_fields_config?: BarangFieldsConfig;
  barang_kode_config?: BarangKodeConfig;
}

export function GeneralSettingsPage() {
  const user = useAppStore((s) => s.user);
  const branding = useAppStore((s) => s.branding);
  const setBranding = useAppStore((s) => s.setBranding);
  const deviceDateRegion = useAppStore((s) => s.deviceDateRegion);
  const setDeviceDateRegion = useAppStore((s) => s.setDeviceDateRegion);
  const devicePrinterName = useAppStore((s) => s.devicePrinterName);
  const setDevicePrinterName = useAppStore((s) => s.setDevicePrinterName);
  const setKodeModalStore = useAppStore((s) => s.setKodeModalConfig);
  const setBarangCepatStore = useAppStore((s) => s.setBarangCepatConfig);
  const setBarangFieldsStore = useAppStore((s) => s.setBarangFieldsConfig);
  const setBarangKodeStore = useAppStore((s) => s.setBarangKodeConfig);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingLogo, setSavingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Deteksi printer (Desktop Electron)
  const desktopPrinterAvailable = isDesktopPrinterSupported();
  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPrinterInfo[]>([]);
  const [detectingPrinters, setDetectingPrinters] = useState(false);

  // Kode Modal, Barang Cepat, Kolom Kustom & Penomoran Kode Barang state
  const [kmDraft, setKmDraft] = useState<KodeModalConfig>(DEFAULT_APP_KODE_MODAL_CONFIG);
  const [bcDraft, setBcDraft] = useState<BarangCepatConfig>(DEFAULT_BARANG_CEPAT_CONFIG);
  const [bfDraft, setBfDraft] = useState<BarangFieldsConfig>(() =>
    normalizeBarangFieldsConfig(DEFAULT_BARANG_FIELDS_CONFIG)
  );
  const [bkDraft, setBkDraft] = useState<BarangKodeConfig>(() =>
    normalizeBarangKodeConfig(DEFAULT_BARANG_KODE_CONFIG)
  );
  const [savingKm, setSavingKm] = useState(false);
  const [savingBc, setSavingBc] = useState(false);
  const [savingBf, setSavingBf] = useState(false);
  const [savingBk, setSavingBk] = useState(false);
  const [testNumber, setTestNumber] = useState('20500');
  const [testCode, setTestCode] = useState('bjejb');

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      nama_perusahaan: 'TOKO',
      alamat: '',
      telepon: '',
      npwp: '',
      printer_ukuran_kertas: '80MM',
      printer_orientasi: 'PORTRAIT',
      footer_nota: '',
      tema_default: 'light',
      date_region: 'auto',
    },
  });

  const watchedName = watch('nama_perusahaan');
  const watchedAddress = watch('alamat');
  const watchedPhone = watch('telepon');
  const watchedPaper = watch('printer_ukuran_kertas');
  const watchedOrientation = watch('printer_orientasi');
  const watchedFooter = watch('footer_nota');
  const watchedDateRegion = watch('date_region');

  const handleRefreshPrinters = useCallback(async () => {
    if (!desktopPrinterAvailable) return;
    setDetectingPrinters(true);
    try {
      const list = await listDetectedPrinters();
      setDetectedPrinters(list);
    } finally {
      setDetectingPrinters(false);
    }
  }, [desktopPrinterAvailable]);

  useEffect(() => {
    handleRefreshPrinters();
  }, [handleRefreshPrinters]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await apiFetch<SettingsResponse>('/api/settings/app');
        if (!active) return;
        reset({
          nama_perusahaan: res.nama_perusahaan || 'TOKO',
          alamat: res.alamat || '',
          telepon: res.telepon || '',
          npwp: res.npwp || '',
          printer_ukuran_kertas: res.printer_ukuran_kertas || '80MM',
          printer_orientasi: res.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
          footer_nota: res.footer_nota || '',
          tema_default: res.tema_default || 'light',
          date_region: res.date_region || 'auto',
        });
        setBranding({
          nama_perusahaan: res.nama_perusahaan || 'TOKO',
          alamat: res.alamat || '',
          telepon: res.telepon || '',
          logo_data: res.logo_data || '',
          printer_ukuran_kertas: res.printer_ukuran_kertas || '80MM',
          printer_orientasi: res.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
          tema_default: res.tema_default || 'light',
          date_region: res.date_region || 'auto',
        });
        if (res.kode_modal_config) {
          const normalizedKm = normalizeAppKodeModalConfig(res.kode_modal_config);
          setKmDraft(normalizedKm);
          setKodeModalStore(normalizedKm);
        }
        if (res.barang_cepat_config) {
          setBcDraft(res.barang_cepat_config);
          setBarangCepatStore(res.barang_cepat_config);
        }
        if (res.barang_fields_config) {
          const normalizedBf = normalizeBarangFieldsConfig(res.barang_fields_config);
          setBfDraft(normalizedBf);
          setBarangFieldsStore(normalizedBf);
        }
        if (res.barang_kode_config) {
          const normalizedBk = normalizeBarangKodeConfig(res.barang_kode_config);
          setBkDraft(normalizedBk);
          setBarangKodeStore(normalizedBk);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Gagal memuat pengaturan.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reset, setBranding, setKodeModalStore, setBarangCepatStore, setBarangFieldsStore, setBarangKodeStore]);

  const onSubmit = async (values: FormValues) => {
    setError(null);
    try {
      const updated = await apiFetch<SettingsResponse>('/api/settings/app', {
        method: 'PUT',
        body: JSON.stringify(values),
      });
      setBranding({
        nama_perusahaan: updated.nama_perusahaan,
        alamat: updated.alamat,
        telepon: updated.telepon,
        printer_ukuran_kertas: updated.printer_ukuran_kertas || '80MM',
        printer_orientasi: updated.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
        tema_default: updated.tema_default,
        date_region: updated.date_region || 'auto',
      });
      showSnackbar('Profil toko, printer default, dan format tanggal berhasil diperbarui.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_400_000) {
      showSnackbar('Ukuran file logo maksimal 1,4 MB.', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      setSavingLogo(true);
      try {
        const res = await apiFetch<{ logo_data: string }>('/api/settings/logo', {
          method: 'POST',
          body: JSON.stringify({ logo_data: result }),
        });
        setBranding({ logo_data: res.logo_data });
        showSnackbar('Logo aplikasi berhasil diperbarui.', 'success');
      } catch (err) {
        showSnackbar(err instanceof Error ? err.message : 'Gagal mengunggah logo.', 'error');
      } finally {
        setSavingLogo(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = async () => {
    setSavingLogo(true);
    try {
      await apiFetch('/api/settings/logo', {
        method: 'POST',
        body: JSON.stringify({ logo_data: '' }),
      });
      setBranding({ logo_data: '' });
      showSnackbar('Logo dikembalikan ke ikon bawaan.', 'info');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menghapus logo.', 'error');
    } finally {
      setSavingLogo(false);
    }
  };

  const kmValidation = validateKodeModalConfig(kmDraft);
  const encodedTestPreview = kmValidation.ok
    ? encodeKodeModal(Number(testNumber || 0), kmValidation.config)
    : 'Konfigurasi tidak valid';
  const decodedTestPreview = kmValidation.ok
    ? decodeKodeModal(testCode, kmValidation.config)
    : null;

  const handleSaveKodeModal = async () => {
    const check = validateKodeModalConfig(kmDraft);
    if (!check.ok) {
      showSnackbar(check.error, 'error');
      return;
    }
    setSavingKm(true);
    try {
      const updated = await apiFetch<SettingsResponse>('/api/settings/kode-modal', {
        method: 'PUT',
        body: JSON.stringify(check.config),
      });
      if (updated.kode_modal_config) {
        setKmDraft(updated.kode_modal_config);
        setKodeModalStore(updated.kode_modal_config);
      }
      showSnackbar('Pengaturan Kode Modal Khusus berhasil disimpan.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan Kode Modal.', 'error');
    } finally {
      setSavingKm(false);
    }
  };

  const handleSaveBarangCepat = async () => {
    setSavingBc(true);
    try {
      const updated = await apiFetch<SettingsResponse>('/api/settings/barang-cepat', {
        method: 'PUT',
        body: JSON.stringify(bcDraft),
      });
      if (updated.barang_cepat_config) {
        setBcDraft(updated.barang_cepat_config);
        setBarangCepatStore(updated.barang_cepat_config);
      }
      showSnackbar('Pengaturan default Barang Cepat disimpan.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Barang Cepat.', 'error');
    } finally {
      setSavingBc(false);
    }
  };

  const bfValidation = validateBarangFieldsConfig(bfDraft);

  const handleUpdateFieldDraft = (
    key: BarangCustomFieldKey,
    patch: Partial<{ label: string; aktif: boolean; tampil_di_tabel: boolean; placeholder: string }>
  ) => {
    setBfDraft((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => (f.key === key ? { ...f, ...patch } : f)),
    }));
  };

  const handleSaveBarangFields = async () => {
    const check = validateBarangFieldsConfig(bfDraft);
    if (!check.ok) {
      showSnackbar(check.error, 'error');
      return;
    }
    setSavingBf(true);
    try {
      const updated = await apiFetch<SettingsResponse>('/api/settings/barang-fields', {
        method: 'PUT',
        body: JSON.stringify(check.config),
      });
      if (updated.barang_fields_config) {
        const normalizedBf = normalizeBarangFieldsConfig(updated.barang_fields_config);
        setBfDraft(normalizedBf);
        setBarangFieldsStore(normalizedBf);
      }
      showSnackbar('Pengaturan kolom merek dan kolom kustom barang berhasil disimpan.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan kolom barang.', 'error');
    } finally {
      setSavingBf(false);
    }
  };

  const bkValidation = validateBarangKodeConfig(bkDraft);

  const handleSaveBarangKode = async () => {
    const check = validateBarangKodeConfig(bkDraft);
    if (!check.ok) {
      showSnackbar(check.error, 'error');
      return;
    }
    setSavingBk(true);
    try {
      const updated = await apiFetch<SettingsResponse>('/api/settings/barang-kode', {
        method: 'PUT',
        body: JSON.stringify(check.config),
      });
      if (updated.barang_kode_config) {
        const normalizedBk = normalizeBarangKodeConfig(updated.barang_kode_config);
        setBkDraft(normalizedBk);
        setBarangKodeStore(normalizedBk);
      }
      showSnackbar('Pengaturan penomoran kode barang & awalan toko disimpan.', 'success');
    } catch (err) {
      showSnackbar(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan penomoran kode barang.',
        'error'
      );
    } finally {
      setSavingBk(false);
    }
  };

  return (
    <div className="space-y-6">
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Form Branding & Profil */}
      <div className="xl:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <div className="flex items-center gap-3 pb-5 border-b border-slate-200/70 dark:border-slate-800">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
              Profil Toko &amp; Branding Aplikasi
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nama dan logo tampil di sidebar, halaman login, judul tab browser, serta header nota &amp; laporan PDF.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4 pt-5">
            <Skeleton height={48} />
            <Skeleton height={48} />
            <Skeleton height={48} />
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="pt-5 space-y-4">
            {error && <Alert severity="error">{error}</Alert>}
            {!user?.is_superadmin && (
              <Alert severity="info">
                Anda dapat melihat profil toko, namun hanya Superadmin yang dapat menyimpan perubahan branding.
              </Alert>
            )}

            {/* Logo Uploader */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                {branding.logo_data ? (
                  <img
                    src={branding.logo_data}
                    alt="Pratinjau logo"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ImagePlus className="w-6 h-6 text-slate-400" />
                )}
              </div>

              <div className="flex-1 text-center sm:text-left">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Logo Aplikasi &amp; Nota
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Format PNG, JPG, WEBP, atau SVG. Berlaku untuk semua pengguna.
                </div>
                <div className="flex flex-wrap justify-center sm:justify-start gap-2 mt-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<ImagePlus className="w-4 h-4" />}
                    disabled={!user?.is_superadmin || savingLogo}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {savingLogo ? 'Mengunggah...' : 'Unggah Logo'}
                  </Button>
                  {branding.logo_data && (
                    <Button
                      variant="text"
                      color="error"
                      size="small"
                      startIcon={<Trash2 className="w-4 h-4" />}
                      disabled={!user?.is_superadmin || savingLogo}
                      onClick={handleRemoveLogo}
                    >
                      Hapus
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <TextField
              label="Nama Aplikasi / Toko"
              fullWidth
              disabled={!user?.is_superadmin}
              {...register('nama_perusahaan')}
              error={Boolean(errors.nama_perusahaan)}
              helperText={errors.nama_perusahaan?.message}
            />

            <TextField
              label="Alamat Lengkap"
              fullWidth
              multiline
              rows={2}
              disabled={!user?.is_superadmin}
              {...register('alamat')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                label="Telepon / WhatsApp"
                fullWidth
                disabled={!user?.is_superadmin}
                {...register('telepon')}
              />
              <TextField
                label="NPWP (opsional)"
                fullWidth
                disabled={!user?.is_superadmin}
                {...register('npwp')}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Controller
                name="printer_ukuran_kertas"
                control={control}
                render={({ field }) => (
                  <FormControl fullWidth disabled={!user?.is_superadmin}>
                    <InputLabel>Ukuran Kertas Default</InputLabel>
                    <Select {...field} label="Ukuran Kertas Default">
                      <MenuItem value="58MM">Thermal 58 mm</MenuItem>
                      <MenuItem value="80MM">Thermal 80 mm</MenuItem>
                      <MenuItem value="A5">Faktur Setengah (A5)</MenuItem>
                      <MenuItem value="A4">Faktur / Laporan (A4)</MenuItem>
                    </Select>
                  </FormControl>
                )}
              />

              <Controller
                name="printer_orientasi"
                control={control}
                render={({ field }) => (
                  <FormControl
                    fullWidth
                    disabled={!user?.is_superadmin || (watchedPaper !== 'A4' && watchedPaper !== 'A5')}
                  >
                    <InputLabel>Orientasi A4 / A5</InputLabel>
                    <Select {...field} label="Orientasi A4 / A5">
                      <MenuItem value="PORTRAIT">Vertikal (Portrait)</MenuItem>
                      <MenuItem value="LANDSCAPE">Horizontal (Landscape)</MenuItem>
                    </Select>
                  </FormControl>
                )}
              />

              <Controller
                name="tema_default"
                control={control}
                render={({ field }) => (
                  <FormControl fullWidth disabled={!user?.is_superadmin}>
                    <InputLabel>Tema Bawaan Sistem</InputLabel>
                    <Select {...field} label="Tema Bawaan Sistem">
                      <MenuItem value="light">Mode Terang</MenuItem>
                      <MenuItem value="dark">Mode Gelap</MenuItem>
                      <MenuItem value="system">Ikuti Perangkat</MenuItem>
                    </Select>
                  </FormControl>
                )}
              />
            </div>

            <Controller
              name="date_region"
              control={control}
              render={({ field }) => (
                <FormControl fullWidth disabled={!user?.is_superadmin}>
                  <InputLabel>Region &amp; Format Tanggal Sistem</InputLabel>
                  <Select {...field} label="Region & Format Tanggal Sistem">
                    {DATE_REGION_OPTIONS.map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            />

            <TextField
              label="Catatan Kaki (Footer Nota)"
              fullWidth
              multiline
              rows={2}
              disabled={!user?.is_superadmin}
              {...register('footer_nota')}
            />

            {user?.is_superadmin && (
              <div className="pt-2">
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<Save className="w-4 h-4" />}
                  disabled={isSubmitting}
                  sx={{ minHeight: 44 }}
                >
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Pengaturan Branding'}
                </Button>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Live Preview Header Nota + Preferensi Tanggal Perangkat */}
      <div className="xl:col-span-5 space-y-6">
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100 mb-3">
          Pratinjau Header Cetak &amp; Nota
        </h3>
        <div className="p-5 rounded-xl bg-white text-slate-900 border border-slate-200 font-tabular text-xs space-y-3">
          <div className="flex flex-col items-center text-center gap-1.5 pb-3 border-b border-dashed border-slate-300">
            {branding.logo_data && (
              <img
                src={branding.logo_data}
                alt="Logo nota"
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain"
              />
            )}
            <div className="text-sm font-bold">{watchedName || 'TOKO'}</div>
            {watchedAddress && <div className="text-[11px] text-slate-600">{watchedAddress}</div>}
            {watchedPhone && <div className="text-[11px] text-slate-600">Telp: {watchedPhone}</div>}
          </div>

          <div className="space-y-1 text-[11px] text-slate-600">
            <div className="flex justify-between">
              <span>No. Faktur</span>
              <span>PJ-202611-00001</span>
            </div>
            <div className="flex justify-between">
              <span>Tanggal</span>
              <span>{formatTanggal('2026-11-30')}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-dashed border-slate-300 text-center text-[11px] text-slate-600">
            {watchedFooter || 'Terima kasih telah berbelanja.'}
          </div>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2 text-[10px] text-slate-500">
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
              Kertas: {watchedPaper || '80MM'}
            </span>
            {(watchedPaper === 'A4' || watchedPaper === 'A5') && (
              <span className="px-2 py-0.5 rounded bg-blue-50 text-[#1565C0] border border-blue-200">
                Orientasi: {watchedOrientation === 'LANDSCAPE' ? 'Horizontal (Landscape)' : 'Vertikal (Portrait)'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Pengaturan Region Tanggal Khusus Perangkat Ini */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
              Format Tanggal di Perangkat Ini
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Atur lokal untuk perangkat ini (berguna bila OS Windows/HP memakai bahasa Inggris tetapi ingin format DD/MM/YYYY).
            </p>
          </div>
        </div>

        <FormControl fullWidth size="small">
          <InputLabel>Override Format Tanggal Perangkat</InputLabel>
          <Select
            label="Override Format Tanggal Perangkat"
            value={deviceDateRegion}
            onChange={(e) => {
              const next = e.target.value as DeviceDateRegionPreference;
              setDeviceDateRegion(next);
              showSnackbar('Format tanggal perangkat diperbarui.', 'success');
            }}
          >
            <MenuItem value="system">
              Ikuti Pengaturan Sistem ({DATE_REGION_OPTIONS.find((o) => o.value === (watchedDateRegion || branding.date_region || 'auto'))?.label || 'Otomatis'})
            </MenuItem>
            {DATE_REGION_OPTIONS.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {(() => {
          const detectedLocale = detectDeviceLocale();
          const activePreset: DateRegionPreset =
            deviceDateRegion !== 'system'
              ? deviceDateRegion
              : watchedDateRegion || branding.date_region || 'auto';
          const resolved = resolveDateFormat(activePreset, detectedLocale);
          const deviceResolved = resolveDateFormat('auto', detectedLocale);
          return (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Region perangkat terdeteksi:</span>
                <span className="font-semibold font-tabular">
                  {detectedLocale} ({deviceResolved.patternLabel})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Format aktif saat ini:</span>
                <span className="font-semibold text-[#1565C0] dark:text-blue-300 font-tabular">
                  {resolved.patternLabel} · Contoh: {resolved.example}
                </span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Deteksi Printer & Pilihan Printer Perangkat Ini */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                Deteksi &amp; Printer Perangkat Ini
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {desktopPrinterAvailable
                  ? 'Mode Desktop (Electron) aktif — daftar printer terinstal di Windows terdeteksi otomatis.'
                  : 'Mode Browser Web — printer terdeteksi oleh dialog cetak browser/OS saat menekan Cetak.'}
              </p>
            </div>
          </div>
          {desktopPrinterAvailable && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleRefreshPrinters}
              disabled={detectingPrinters}
            >
              {detectingPrinters ? 'Memindai...' : 'Pindai'}
            </Button>
          )}
        </div>

        {desktopPrinterAvailable ? (
          <div className="space-y-2.5">
            <FormControl fullWidth size="small">
              <InputLabel>Printer Pilihan Perangkat Ini</InputLabel>
              <Select
                label="Printer Pilihan Perangkat Ini"
                value={devicePrinterName}
                onChange={(e) => {
                  setDevicePrinterName(String(e.target.value));
                  showSnackbar('Printer pilihan perangkat ini disimpan.', 'success');
                }}
              >
                <MenuItem value="">Ikuti Printer Default Windows</MenuItem>
                {detectedPrinters.map((p) => (
                  <MenuItem key={p.name} value={p.name}>
                    {p.displayName || p.name}
                    {p.isDefault ? ' (Default OS)' : ''}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {detectedPrinters.length > 0
                ? `${detectedPrinters.length} printer terdeteksi pada komputer ini.`
                : 'Tidak ada printer terinstal yang dilaporkan oleh sistem.'}
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div>
              • Pada <strong>Browser Web (Chrome/Edge/HP)</strong>, demi keamanan browser tidak mengizinkan situs membaca daftar printer Windows secara diam-diam. Saat klik <strong>Cetak</strong>, dialog cetak OS akan menampilkan semua printer Anda (Thermal, Inkjet, Laser, maupun Simpan PDF) beserta pilihan ukuran kertas &amp; orientasi yang sudah disiapkan.
            </div>
            <div>
              • Pada <strong>Aplikasi Desktop Windows (.exe)</strong>, semua printer yang terpasang di Windows akan terdeteksi otomatis di sini.
            </div>
          </div>
        )}
      </div>
      </div>
    </div>

      {/* Pengaturan Kode Modal Khusus & Default Barang Cepat */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Kode Modal Khusus
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sembunyikan angka harga beli asli menjadi kode huruf rahasia di daftar barang, nota, dan laporan.
                </p>
              </div>
            </div>

            <FormControlLabel
              control={
                <Switch
                  checked={kmDraft.aktif}
                  disabled={!user?.is_superadmin}
                  onChange={(e) => setKmDraft((prev) => ({ ...prev, aktif: e.target.checked }))}
                />
              }
              label={kmDraft.aktif ? 'Aktif' : 'Nonaktif'}
            />
          </div>

          {!kmValidation.ok && (
            <Alert severity="error">{kmValidation.error}</Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextField
              label="Huruf angka (10 huruf: 1..9, 0) *"
              size="small"
              fullWidth
              disabled={!user?.is_superadmin}
              value={kmDraft.huruf_angka}
              onChange={(e) =>
                setKmDraft((prev) => ({
                  ...prev,
                  huruf_angka: e.target.value.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10),
                }))
              }
              helperText="Urutan digit: 1, 2, 3, 4, 5, 6, 7, 8, 9, 0"
              slotProps={{ htmlInput: { className: 'font-mono tracking-wider' } }}
            />
            <TextField
              label="Huruf jumlah nol (2–26 huruf: 0..25 nol) *"
              size="small"
              fullWidth
              disabled={!user?.is_superadmin}
              value={kmDraft.huruf_nol}
              onChange={(e) =>
                setKmDraft((prev) => ({
                  ...prev,
                  huruf_nol: e.target.value.toLowerCase().replace(/[^a-z]/g, '').slice(0, 26),
                }))
              }
              helperText="Huruf pertama = 0 nol tambahan, dst."
              slotProps={{ htmlInput: { className: 'font-mono tracking-wider' } }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <FormControl size="small" fullWidth disabled={!user?.is_superadmin}>
              <InputLabel>Pembulatan Harga Modal (Kode)</InputLabel>
              <Select
                label="Pembulatan Harga Modal (Kode)"
                value={kmDraft.pembulatan ?? 1000}
                onChange={(e) =>
                  setKmDraft((prev) => ({
                    ...prev,
                    pembulatan: Number(e.target.value),
                  }))
                }
              >
                {ALLOWED_KODE_MODAL_PEMBULATAN.map((step) => (
                  <MenuItem key={step} value={step}>
                    {step === 0
                      ? 'Tidak dibulatkan (Persis)'
                      : `Kelipatan Rp ${step.toLocaleString('id-ID')}`}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Contoh: Rp 318.570 dengan pembulatan Rp 1.000 menjadi Rp 319.000 (kode lebih ringkas).
            </div>
          </div>

          {/* Kotak Uji Live Encode / Decode */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Kotak Uji Enkripsi &amp; Dekripsi
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <TextField
                  label="Uji Angka → Kode"
                  size="small"
                  fullWidth
                  value={testNumber}
                  onChange={(e) => setTestNumber(e.target.value.replace(/[^\d]/g, ''))}
                />
                <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                  Hasil kode: <strong className="font-mono text-[#1565C0] dark:text-blue-300">{encodedTestPreview}</strong>
                </div>
              </div>
              <div>
                <TextField
                  label="Uji Kode → Angka"
                  size="small"
                  fullWidth
                  value={testCode}
                  onChange={(e) => setTestCode(e.target.value.toLowerCase())}
                />
                <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                  Hasil angka:{' '}
                  <strong className="font-tabular text-slate-900 dark:text-slate-100">
                    {!decodedTestPreview || !decodedTestPreview.valid
                      ? 'Kode tidak valid'
                      : formatRupiah(decodedTestPreview.nilai)}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {user?.is_superadmin && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="contained"
                startIcon={<Save className="w-4 h-4" />}
                onClick={handleSaveKodeModal}
                disabled={savingKm || !kmValidation.ok}
              >
                {savingKm ? 'Menyimpan...' : 'Simpan Pengaturan Kode Modal'}
              </Button>
              <Button
                variant="outlined"
                startIcon={<RotateCcw className="w-4 h-4" />}
                onClick={() => setKmDraft(DEFAULT_APP_KODE_MODAL_CONFIG)}
                disabled={savingKm}
              >
                Reset ke Default
              </Button>
            </div>
          )}
        </div>

        {/* Pengaturan Default Barang Cepat */}
        <div className="xl:col-span-5 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Default Barang Cepat
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Awalan kode barang &amp; margin harga jual otomatis untuk fitur Barang Cepat.
              </p>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/60 text-xs text-slate-600 dark:text-slate-300">
            Nomor urut kode barang di Barang Cepat &amp; Master Barang sekarang mengikuti pengaturan{' '}
            <strong>Penomoran Kode Barang Otomatis</strong> di bawah ini (mengisi celah nomor yang terlewati).
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField
              label="Margin Default (%)"
              type="number"
              size="small"
              fullWidth
              disabled={!user?.is_superadmin}
              value={bcDraft.margin_default}
              onChange={(e) =>
                setBcDraft((prev) => ({ ...prev, margin_default: Number(e.target.value) || 0 }))
              }
            />
            <FormControl size="small" fullWidth disabled={!user?.is_superadmin}>
              <InputLabel>Pembulatan Harga Jual</InputLabel>
              <Select
                label="Pembulatan Harga Jual"
                value={bcDraft.pembulatan}
                onChange={(e) =>
                  setBcDraft((prev) => ({ ...prev, pembulatan: Number(e.target.value) }))
                }
              >
                <MenuItem value={0}>Tanpa Pembulatan</MenuItem>
                <MenuItem value={100}>Ke Rp 100 Terdekat</MenuItem>
                <MenuItem value={500}>Ke Rp 500 Terdekat</MenuItem>
                <MenuItem value={1000}>Ke Rp 1.000 Terdekat</MenuItem>
              </Select>
            </FormControl>
          </div>

          {user?.is_superadmin && (
            <Button
              variant="contained"
              startIcon={<Save className="w-4 h-4" />}
              onClick={handleSaveBarangCepat}
              disabled={savingBc}
            >
              {savingBc ? 'Menyimpan...' : 'Simpan Default Barang Cepat'}
            </Button>
          )}
        </div>

        {/* Pengaturan Penomoran Kode Barang Otomatis & Awalan Identitas Toko */}
        <div className="xl:col-span-12 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
                <Hash className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Penomoran Kode Barang Otomatis &amp; Awalan Toko
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Urutan nomor otomatis berurutan (000001, 000002, dst.) dengan pengisian celah nomor kosong untuk Master Barang &amp; Barang Cepat.
                </p>
              </div>
            </div>

            <FormControlLabel
              control={
                <Switch
                  checked={bkDraft.pakai_awalan}
                  disabled={!user?.is_superadmin}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setBkDraft((prev) => ({
                      ...prev,
                      pakai_awalan: checked,
                      awalan_kode:
                        checked && !prev.awalan_kode
                          ? suggestStorePrefix(watchedName || branding.nama_perusahaan)
                          : prev.awalan_kode,
                    }));
                  }}
                />
              }
              label={
                <span className="text-xs font-semibold">
                  {bkDraft.pakai_awalan ? 'Awalan Toko Aktif' : 'Tanpa Awalan (Angka Saja)'}
                </span>
              }
            />
          </div>

          {!bkValidation.ok && <Alert severity="error">{bkValidation.error}</Alert>}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start">
            <div className="sm:col-span-5 flex items-start gap-2">
              <TextField
                label="Awalan Identitas Toko (misal: SJ-)"
                size="small"
                fullWidth
                disabled={!user?.is_superadmin || !bkDraft.pakai_awalan}
                value={bkDraft.awalan_kode}
                onChange={(e) =>
                  setBkDraft((prev) => ({
                    ...prev,
                    awalan_kode: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15),
                  }))
                }
                helperText="Aktifkan saklar di atas bila ingin kode seperti SJ-000001."
                slotProps={{ htmlInput: { className: 'font-mono font-semibold' } }}
              />
              {user?.is_superadmin && (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={!bkDraft.pakai_awalan}
                  startIcon={<Sparkles className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setBkDraft((prev) => ({
                      ...prev,
                      awalan_kode: suggestStorePrefix(watchedName || branding.nama_perusahaan),
                    }))
                  }
                  sx={{ minHeight: 40, whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  Ambil Inisial Toko
                </Button>
              )}
            </div>

            <div className="sm:col-span-3">
              <TextField
                label="Panjang Digit Nomor"
                type="number"
                size="small"
                fullWidth
                disabled={!user?.is_superadmin}
                value={bkDraft.panjang_nomor}
                onChange={(e) => {
                  const val = Math.min(10, Math.max(3, Number(e.target.value) || 6));
                  setBkDraft((prev) => ({ ...prev, panjang_nomor: val }));
                }}
                helperText="Default 6 digit (000001)"
                slotProps={{ htmlInput: { min: 3, max: 10 } }}
              />
            </div>

            <div className="sm:col-span-4">
              <TextField
                label="Mulai Dari Nomor"
                type="number"
                size="small"
                fullWidth
                disabled={!user?.is_superadmin}
                value={bkDraft.mulai_dari}
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value) || 1);
                  setBkDraft((prev) => ({ ...prev, mulai_dari: val }));
                }}
                helperText="Standar: mulai dari nomor 1"
                slotProps={{ htmlInput: { min: 1, max: 999999 } }}
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="text-slate-500 dark:text-slate-400">
                Contoh urutan kode otomatis:{' '}
                <strong className="font-mono text-[#1565C0] dark:text-blue-300">
                  {formatBarangKode(bkDraft.pakai_awalan ? bkDraft.awalan_kode : '', bkDraft.mulai_dari, bkDraft.panjang_nomor)}
                  {', '}
                  {formatBarangKode(bkDraft.pakai_awalan ? bkDraft.awalan_kode : '', bkDraft.mulai_dari + 1, bkDraft.panjang_nomor)}
                  {', '}
                  {formatBarangKode(bkDraft.pakai_awalan ? bkDraft.awalan_kode : '', bkDraft.mulai_dari + 2, bkDraft.panjang_nomor)}
                </strong>
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                Jika Anda melompat manual ke nomor 100 (misal{' '}
                <span className="font-mono">
                  {formatBarangKode(bkDraft.pakai_awalan ? bkDraft.awalan_kode : '', 100, bkDraft.panjang_nomor)}
                </span>
                ), sistem akan tetap merekomendasikan nomor kosong terdekat (
                <span className="font-mono">
                  {formatBarangKode(bkDraft.pakai_awalan ? bkDraft.awalan_kode : '', bkDraft.mulai_dari + 2, bkDraft.panjang_nomor)}
                </span>
                ) pada input berikutnya.
              </div>
            </div>

            {user?.is_superadmin && (
              <Button
                variant="contained"
                startIcon={<Save className="w-4 h-4" />}
                onClick={handleSaveBarangKode}
                disabled={savingBk || !bkValidation.ok}
                sx={{ whiteSpace: 'nowrap', shrink: 0 }}
              >
                {savingBk ? 'Menyimpan...' : 'Simpan Penomoran Kode'}
              </Button>
            )}
          </div>
        </div>

        {/* Pengaturan Kolom Merek & Kolom Kustom Barang */}
        <div className="xl:col-span-12 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                  Kolom Merek &amp; Kolom Kustom Barang
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Aktifkan atau nonaktifkan kolom tambahan di Master Barang serta ubah namanya sesuai jenis usaha Anda (misal: Used for Vehicle, No. Part / OEM, Lokasi Rak).
                </p>
              </div>
            </div>

            {user?.is_superadmin && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Wrench className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setBfDraft(normalizeBarangFieldsConfig(SPARE_PART_BARANG_FIELDS_PRESET));
                    showSnackbar('Preset Toko Spare Part dimuat. Klik Simpan untuk menerapkan.', 'info');
                  }}
                >
                  Preset Toko Spare Part
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => setBfDraft(normalizeBarangFieldsConfig(DEFAULT_BARANG_FIELDS_CONFIG))}
                >
                  Reset Default
                </Button>
              </div>
            )}
          </div>

          {!bfValidation.ok && <Alert severity="error">{bfValidation.error}</Alert>}

          {/* Pengaturan Kolom Merek */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Tag className="w-4 h-4 text-[#1565C0] dark:text-blue-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kolom Merek Barang (Opsional / Boleh Kosong)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Merek dapat dikosongkan pada barang yang mereknya belum atau tidak jelas tanpa menghalangi penyimpanan data.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <FormControlLabel
                  control={
                    <Switch
                      checked={bfDraft.tampilkan_merek}
                      disabled={!user?.is_superadmin}
                      onChange={(e) =>
                        setBfDraft((prev) => ({ ...prev, tampilkan_merek: e.target.checked }))
                      }
                    />
                  }
                  label={<span className="text-xs font-medium">Aktif di Form</span>}
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={bfDraft.tampil_merek_di_tabel}
                      disabled={!user?.is_superadmin || !bfDraft.tampilkan_merek}
                      onChange={(e) =>
                        setBfDraft((prev) => ({ ...prev, tampil_merek_di_tabel: e.target.checked }))
                      }
                    />
                  }
                  label={<span className="text-xs font-medium">Tampil di Tabel</span>}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <TextField
                label="Nama / Label Kolom Merek"
                size="small"
                fullWidth
                disabled={!user?.is_superadmin || !bfDraft.tampilkan_merek}
                value={bfDraft.label_merek}
                onChange={(e) =>
                  setBfDraft((prev) => ({ ...prev, label_merek: e.target.value.slice(0, 40) }))
                }
              />
            </div>
          </div>

          {/* Pengaturan Kolom Kustom Fleksibel */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Kolom Tambahan &amp; Kolom Kustom (Aktif / Nonaktif &amp; Ubah Label)
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
              {bfDraft.fields.map((field) => {
                const slotTitle =
                  field.key === 'deskripsi'
                    ? 'Slot Deskripsi'
                    : field.key === 'catatan'
                      ? 'Slot Catatan'
                      : field.key === 'info_tambahan'
                        ? 'Slot Info Tambahan'
                        : field.key.replace('kustom_', 'Slot Kustom ');
                return (
                  <div
                    key={field.key}
                    className={`p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center ${
                      field.aktif
                        ? 'bg-white dark:bg-[#111827]'
                        : 'bg-slate-50/70 dark:bg-slate-900/40 opacity-85'
                    }`}
                  >
                    <div className="lg:col-span-3 flex items-center justify-between lg:justify-start gap-3">
                      <div>
                        <div className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
                          {slotTitle}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {field.label || slotTitle}
                        </div>
                      </div>
                      <FormControlLabel
                        control={
                          <Switch
                            size="small"
                            checked={field.aktif}
                            disabled={!user?.is_superadmin}
                            onChange={(e) =>
                              handleUpdateFieldDraft(field.key, { aktif: e.target.checked })
                            }
                          />
                        }
                        label={<span className="text-xs">{field.aktif ? 'Aktif' : 'Nonaktif'}</span>}
                        sx={{ mr: 0 }}
                      />
                    </div>

                    <div className="lg:col-span-3">
                      <TextField
                        label="Nama Kolom (Label)"
                        size="small"
                        fullWidth
                        disabled={!user?.is_superadmin || !field.aktif}
                        value={field.label}
                        onChange={(e) =>
                          handleUpdateFieldDraft(field.key, { label: e.target.value.slice(0, 60) })
                        }
                      />
                    </div>

                    <div className="lg:col-span-4">
                      <TextField
                        label="Contoh Isian / Petunjuk"
                        size="small"
                        fullWidth
                        disabled={!user?.is_superadmin || !field.aktif}
                        value={field.placeholder}
                        onChange={(e) =>
                          handleUpdateFieldDraft(field.key, {
                            placeholder: e.target.value.slice(0, 140),
                          })
                        }
                      />
                    </div>

                    <div className="lg:col-span-2 flex lg:justify-end">
                      <FormControlLabel
                        control={
                          <Switch
                            size="small"
                            checked={field.tampil_di_tabel}
                            disabled={!user?.is_superadmin || !field.aktif}
                            onChange={(e) =>
                              handleUpdateFieldDraft(field.key, { tampil_di_tabel: e.target.checked })
                            }
                          />
                        }
                        label={<span className="text-xs">Tampil di Tabel</span>}
                        sx={{ mr: 0 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {user?.is_superadmin && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Perubahan langsung berlaku di form Tambah/Edit Barang, tabel Daftar Barang, pencarian transaksi/opname, dan Export Excel.
              </p>
              <Button
                variant="contained"
                startIcon={<Save className="w-4 h-4" />}
                onClick={handleSaveBarangFields}
                disabled={savingBf || !bfValidation.ok}
              >
                {savingBf ? 'Menyimpan...' : 'Simpan Pengaturan Kolom Barang'}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
