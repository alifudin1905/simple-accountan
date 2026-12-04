import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Skeleton,
  Switch,
  TextField,
} from '@mui/material';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Play,
  Save,
  Wand2,
  Wifi,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiFetch } from '../lib/api.ts';
import { useAppStore } from '../stores/useAppStore.ts';

const schema = z.object({
  host: z.string().trim().min(1, 'Host wajib diisi'),
  port: z.number().int().min(1).max(65535),
  database: z
    .string()
    .trim()
    .min(1, 'Nama database wajib diisi')
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Hanya huruf, angka, dan underscore'),
  user: z.string().trim().min(1, 'User database wajib diisi'),
  password: z.string(),
  ssl: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

interface DbGetResponse {
  dbMode: 'postgresql' | 'preview';
  lastError: string | null;
  config: {
    host: string;
    port: number;
    database: string;
    user: string;
    hasPassword: boolean;
    ssl: boolean;
  };
}

export function DatabaseSettingsPage() {
  const user = useAppStore((s) => s.user);
  const setBranding = useAppStore((s) => s.setBranding);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [loading, setLoading] = useState(true);
  const [dbMode, setDbMode] = useState<'postgresql' | 'preview'>('preview');
  const [hasSavedPassword, setHasSavedPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<'test' | 'migrate' | 'save' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      host: 'localhost',
      port: 5432,
      database: 'toko_db',
      user: 'toko_user',
      password: '',
      ssl: false,
    },
  });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await apiFetch<DbGetResponse>('/api/settings/database');
        if (!active) return;
        setDbMode(res.dbMode);
        setHasSavedPassword(res.config.hasPassword);
        if (res.dbMode === 'preview' && res.lastError) {
          setFeedback({
            type: 'info',
            text: `Saat ini masih berjalan di Mode Preview Lokal karena: ${res.lastError}. Klik "Buat Database & Jalankan Migrasi" atau "Simpan" untuk mengaktifkan PostgreSQL.`,
          });
        }
        reset({
          host: res.config.host,
          port: res.config.port,
          database: res.config.database,
          user: res.config.user,
          password: '',
          ssl: res.config.ssl,
        });
      } catch (err) {
        if (active) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Gagal memuat konfigurasi database.',
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reset]);

  const handleTest = async (values: FormValues) => {
    setBusyAction('test');
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        version: string;
        schemaReady?: boolean;
        hasData?: boolean;
      }>('/api/settings/database/test', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      if (res.schemaReady === false) {
        setFeedback({
          type: 'info',
          text: `Koneksi PostgreSQL berhasil (${res.version}), namun tabel aplikasi belum dibuat di database "${values.database}". Klik "Buat Database & Jalankan Migrasi" atau "Simpan" untuk membuat tabel otomatis.`,
        });
        showSnackbar('Koneksi PostgreSQL berhasil, tabel belum dimigrasi.', 'info');
      } else {
        setFeedback({
          type: 'success',
          text: `Koneksi PostgreSQL berhasil & skema tabel siap: ${res.version}`,
        });
        showSnackbar('Koneksi PostgreSQL & skema tabel siap.', 'success');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Koneksi ke PostgreSQL gagal.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleMigrate = async () => {
    const values = getValues();
    setBusyAction('migrate');
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        createdDatabase: boolean;
        migratedFiles: string[];
        seeded: boolean;
        dbMode: 'postgresql' | 'preview';
      }>('/api/settings/database/migrate', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setDbMode(res.dbMode);
      setBranding({ dbMode: res.dbMode });
      const detail = [
        res.createdDatabase ? 'Database baru dibuat' : 'Database sudah ada',
        res.migratedFiles.length > 0 ? `Migrasi dijalankan: ${res.migratedFiles.join(', ')}` : 'Skema sudah mutakhir',
        res.seeded ? 'Data seed awal dimasukkan' : 'Data awal sudah tersedia',
      ].join(' · ');
      setFeedback({ type: 'success', text: detail });
      showSnackbar('Database & migrasi PostgreSQL selesai dijalankan.', 'success');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat database atau menjalankan migrasi.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSave = async (values: FormValues) => {
    setBusyAction('save');
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        dbMode: 'postgresql' | 'preview';
        version: string;
        migratedFiles?: string[];
        seeded?: boolean;
      }>('/api/settings/database/save', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setDbMode(res.dbMode);
      setBranding({ dbMode: res.dbMode });
      setHasSavedPassword(Boolean(values.password) || hasSavedPassword);
      const migInfo =
        res.migratedFiles && res.migratedFiles.length > 0
          ? ` · Migrasi otomatis: ${res.migratedFiles.join(', ')}`
          : '';
      setFeedback({
        type: 'success',
        text: `Konfigurasi PostgreSQL disimpan dan diaktifkan (${res.version}${migInfo}).`,
      });
      showSnackbar('Konfigurasi database berhasil disimpan & diaktifkan.', 'success');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi database.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (!user?.is_superadmin) {
    return (
      <Alert severity="warning">
        Hanya Superadmin yang memiliki akses ke Pengaturan Database PostgreSQL.
      </Alert>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Pengaturan Database PostgreSQL
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mode saat ini: {dbMode === 'postgresql' ? 'Terhubung ke PostgreSQL' : 'Mode Preview Lokal (belum terhubung ke PostgreSQL eksternal)'}
              </p>
            </div>
          </div>
          <Button
            size="small"
            variant="text"
            startIcon={<Wand2 className="w-3.5 h-3.5" />}
            onClick={() => {
              const cur = getValues();
              reset({
                host: 'localhost',
                port: 5432,
                database: cur.database || 'toko_db',
                user: 'postgres',
                password: cur.password,
                ssl: false,
              });
              setFeedback({
                type: 'info',
                text: 'Nilai standar PostgreSQL lokal diisi (host localhost, port 5432, user postgres). Masukkan password PostgreSQL Anda lalu klik Tes Koneksi.',
              });
            }}
            sx={{ whiteSpace: 'nowrap' }}
          >
            Isi Bawaan Lokal
          </Button>
        </div>

        {loading ? (
          <div className="space-y-4 pt-5">
            <Skeleton height={48} />
            <Skeleton height={48} />
            <Skeleton height={48} />
          </div>
        ) : (
          <form onSubmit={handleSubmit(handleSave)} className="pt-5 space-y-4">
            {feedback && (
              <Alert
                severity={feedback.type}
                icon={feedback.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : undefined}
              >
                {feedback.text}
              </Alert>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <TextField
                  label="Host PostgreSQL"
                  fullWidth
                  {...register('host')}
                  error={Boolean(errors.host)}
                  helperText={errors.host?.message || 'Contoh: localhost, postgres, atau IP server'}
                />
              </div>
              <div>
                <TextField
                  label="Port"
                  type="number"
                  fullWidth
                  {...register('port', { valueAsNumber: true })}
                  error={Boolean(errors.port)}
                  helperText={errors.port?.message}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField
                label="Nama Database"
                fullWidth
                {...register('database')}
                error={Boolean(errors.database)}
                helperText={errors.database?.message}
              />
              <TextField
                label="User Database"
                fullWidth
                {...register('user')}
                error={Boolean(errors.user)}
                helperText={errors.user?.message}
              />
            </div>

            <TextField
              label="Password Database"
              type={showPassword ? 'text' : 'password'}
              fullWidth
              placeholder={hasSavedPassword ? 'Biarkan kosong untuk tetap menggunakan password tersimpan' : 'Masukkan password database'}
              {...register('password')}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton onClick={() => setShowPassword((v) => !v)} edge="end" aria-label="Tampilkan password">
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />

            <Controller
              name="ssl"
              control={control}
              render={({ field }) => (
                <FormControlLabel
                  control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                  label="Aktifkan Koneksi SSL (disarankan untuk database cloud/remote)"
                />
              )}
            />

            <div className="flex flex-wrap gap-3 pt-4 border-t border-slate-200/70 dark:border-slate-800">
              <Button
                variant="outlined"
                startIcon={<Wifi className="w-4 h-4" />}
                onClick={handleSubmit(handleTest)}
                disabled={busyAction !== null}
                sx={{ minHeight: 44 }}
              >
                {busyAction === 'test' ? 'Menguji...' : 'Tes Koneksi'}
              </Button>
              <Button
                variant="outlined"
                color="secondary"
                startIcon={<Play className="w-4 h-4" />}
                onClick={handleMigrate}
                disabled={busyAction !== null}
                sx={{ minHeight: 44 }}
              >
                {busyAction === 'migrate' ? 'Memigrasi...' : 'Buat Database & Jalankan Migrasi'}
              </Button>
              <Button
                type="submit"
                variant="contained"
                startIcon={<Save className="w-4 h-4" />}
                disabled={busyAction !== null}
                sx={{ minHeight: 44 }}
              >
                {busyAction === 'save' ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </form>
        )}
      </div>

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
              Belum Punya PostgreSQL? Unduh &amp; Pasang Gratis
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Untuk penyimpanan permanen di komputer server/kasir utama maupun jaringan multi-perangkat.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button
            component="a"
            href="https://www.enterprisedb.com/downloads/postgres-postgresql-downloads"
            target="_blank"
            rel="noopener noreferrer"
            variant="contained"
            size="small"
            startIcon={<Download className="w-4 h-4" />}
            endIcon={<ExternalLink className="w-3.5 h-3.5" />}
            sx={{ minHeight: 40, textTransform: 'none' }}
          >
            Unduh Installer PostgreSQL (Windows / macOS)
          </Button>
          <Button
            component="a"
            href="https://www.postgresql.org/download/"
            target="_blank"
            rel="noopener noreferrer"
            variant="outlined"
            size="small"
            endIcon={<ExternalLink className="w-3.5 h-3.5" />}
            sx={{ minHeight: 40, textTransform: 'none' }}
          >
            Situs Resmi PostgreSQL (Semua OS)
          </Button>
        </div>

        <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside leading-relaxed pt-1">
          <li>Unduh dan jalankan installer PostgreSQL 16 (atau versi terbaru) pada PC server utama.</li>
          <li>
            Saat proses instalasi, buat dan catat password untuk user <code className="font-tabular px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">postgres</code>, serta biarkan port bawaan <code className="font-tabular px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">5432</code>.
          </li>
          <li>
            Klik <strong>Isi Bawaan Lokal</strong> di atas, ketik password tersebut, lalu tekan <strong>Tes Koneksi</strong>.
          </li>
          <li>
            Tekan <strong>Buat Database &amp; Jalankan Migrasi</strong> agar database dan seluruh tabel dibuat otomatis.
          </li>
        </ol>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          Opsi Docker: jalankan <code className="font-tabular px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">docker compose up -d</code> di folder proyek untuk menyalakan PostgreSQL 16 otomatis.
        </p>
      </div>
    </div>
  );
}
