import { Alert, Button, IconButton, TextField, Tooltip } from '@mui/material';
import { ArrowLeft, CheckCircle2, Database, Download, ExternalLink, Moon, Server, Sun, Wifi } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DateRegionPreset } from '../../shared/dateLocale.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';
import { isLoopbackOrPackagedUrl, parsePastedConnectionInput } from '../lib/connectionLink.ts';
import { useAppStore } from '../stores/useAppStore.ts';

interface HealthResponse {
  ok: boolean;
  appName: string;
  dbMode: 'postgresql' | 'preview';
  serverTime: string;
  version: string;
}

interface ValidateTokenResponse {
  valid: boolean;
  appName?: string;
  date_region?: DateRegionPreset;
  dbMode?: 'postgresql' | 'preview';
  error?: string;
}

export function SetupConnectionPage() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const setServerUrl = useAppStore((s) => s.setServerUrl);
  const setBranding = useAppStore((s) => s.setBranding);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const win = window as unknown as {
    tokoDesktop?: { isElectron?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  const isPackagedClient =
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    Boolean(win.tokoDesktop?.isElectron) ||
    Boolean(win.Capacitor?.isNativePlatform?.());

  const defaultClientInput =
    window.location.protocol === 'file:' || win.tokoDesktop?.isElectron
      ? 'http://localhost:3000'
      : isPackagedClient
        ? 'http://192.168.1.10:3000'
        : window.location.origin;

  const [inputUrl, setInputUrl] = useState(serverUrl || defaultClientInput);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    appName: string;
    dbMode: 'postgresql' | 'preview';
    detail: string;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const isDark =
    themePreference === 'dark' ||
    (themePreference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const parsedInput = useMemo(() => parsePastedConnectionInput(inputUrl), [inputUrl]);
  const normalizedBase = parsedInput.baseUrl;
  const effectiveBase =
    !isPackagedClient && normalizedBase === window.location.origin ? '' : normalizedBase;

  const isAndroidOrRemoteLoopback =
    (Boolean(win.Capacitor?.isNativePlatform?.()) || window.location.protocol === 'capacitor:') &&
    isLoopbackOrPackagedUrl(normalizedBase);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      if (parsedInput.token) {
        const res = await apiFetch<ValidateTokenResponse>(
          `/api/connect/validate?token=${encodeURIComponent(parsedInput.token)}`,
          { baseUrl: effectiveBase, skipAuth: true }
        );
        if (!res.valid) {
          throw new Error(res.error || 'Token koneksi tidak valid atau telah dicabut.');
        }
        const appName = res.appName || 'TOKO';
        const dbMode = res.dbMode || 'preview';
        setTestResult({
          appName,
          dbMode,
          detail: 'Token tautan tervalidasi · Siap digunakan',
        });
        setBranding({
          nama_perusahaan: appName,
          dbMode,
          date_region: res.date_region || 'auto',
        });
        showSnackbar(`Terhubung ke server ${appName}.`, 'success');
      } else {
        const res = await apiFetch<HealthResponse>('/api/health', {
          baseUrl: effectiveBase,
          skipAuth: true,
        });
        setTestResult({
          appName: res.appName,
          dbMode: res.dbMode,
          detail: `Versi API ${res.version}`,
        });
        setBranding({ nama_perusahaan: res.appName, dbMode: res.dbMode });
        showSnackbar(`Terhubung ke server ${res.appName}.`, 'success');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Tidak dapat menjangkau server API. Periksa alamat URL dan jaringan.';
      if (isLoopbackOrPackagedUrl(normalizedBase)) {
        setTestError(
          `${msg} — Catatan: localhost hanya menunjuk ke perangkat ini sendiri. Jika server berjalan di PC lain, masukkan IP LAN PC server (contoh: http://192.168.1.10:3000).`
        );
      } else {
        setTestError(msg);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    setServerUrl(effectiveBase);
    showSnackbar('Alamat server API berhasil disimpan.', 'success');
    navigate(user ? '/' : '/login');
  };

  const handleUseCurrentHost = () => {
    const fallbackUrl = isPackagedClient ? 'http://localhost:3000' : window.location.origin;
    setInputUrl(fallbackUrl);
    setServerUrl(isPackagedClient ? fallbackUrl : '');
    setTestError(null);
    setTestResult(null);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[#F4F7FB] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-lg bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <BrandMark size="md" />
          <Tooltip title={isDark ? 'Mode Terang' : 'Mode Gelap'}>
            <IconButton
              onClick={() => setThemePreference(isDark ? 'light' : 'dark')}
              aria-label="Ubah tema"
              sx={{ minWidth: 44, minHeight: 44 }}
            >
              {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-slate-600" />}
            </IconButton>
          </Tooltip>
        </div>

        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs font-medium text-[#1565C0] dark:text-blue-400 mb-1">
            <Server className="w-4 h-4" />
            <span>Pengaturan Klien Multi-Perangkat</span>
          </div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
            Setup Koneksi Server
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Masukkan alamat server API pusat atau tempel langsung Link Koneksi Multi-Pengguna dari Dashboard admin.
          </p>
        </div>

        <div className="space-y-4">
          <TextField
            label="URL Server API atau Link Koneksi"
            placeholder="Contoh: http://192.168.1.10:3000 atau http://192.168.1.10:3000/connect?token=..."
            value={inputUrl}
            onChange={(e) => {
              setInputUrl(e.target.value);
              setTestResult(null);
              setTestError(null);
            }}
            fullWidth
            helperText={
              parsedInput.token
                ? `Link koneksi terdeteksi — Alamat server: ${normalizedBase}`
                : 'Gunakan IP LAN server (contoh http://192.168.1.10:3000) untuk terhubung dari HP/PC lain.'
            }
          />

          {isAndroidOrRemoteLoopback && (
            <Alert severity="warning">
              Di HP Android, <strong>localhost</strong> mengarah ke HP itu sendiri, bukan ke PC server. Masukkan IP LAN PC server (contoh: <code>http://192.168.1.10:3000</code>).
            </Alert>
          )}

          {testError && <Alert severity="error">{testError}</Alert>}

          {testResult && (
            <Alert severity="success" icon={<CheckCircle2 className="w-5 h-5" />}>
              <div className="font-semibold">Koneksi Berhasil — {testResult.appName}</div>
              <div className="text-xs mt-0.5">
                Mode database: {testResult.dbMode === 'postgresql' ? 'PostgreSQL Aktif' : 'Mode Preview Lokal'} · {testResult.detail}
              </div>
            </Alert>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Button
              variant="outlined"
              onClick={handleTest}
              disabled={testing || !normalizedBase}
              startIcon={<Wifi className="w-4 h-4" />}
              fullWidth
              sx={{ minHeight: 44 }}
            >
              {testing ? 'Menguji...' : 'Tes Koneksi'}
            </Button>
            <Button
              variant="contained"
              onClick={handleSave}
              disabled={!normalizedBase}
              fullWidth
              sx={{ minHeight: 44 }}
            >
              Simpan &amp; Lanjutkan
            </Button>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={handleUseCurrentHost}
              className="text-[#1565C0] dark:text-blue-400 hover:underline font-medium min-h-[36px]"
            >
              Gunakan server saat ini
            </button>
            <button
              type="button"
              onClick={() => navigate(user ? '/' : '/login')}
              className="flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium min-h-[36px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{user ? 'Kembali ke Dashboard' : 'Kembali ke Login'}</span>
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Database className="w-3.5 h-3.5 text-[#1565C0] dark:text-blue-400" />
              <span>Butuh Database PostgreSQL untuk PC Server?</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Pasang PostgreSQL di PC server, lalu masuk sebagai Superadmin dan buka menu{' '}
              <strong>Pengaturan → Database PostgreSQL</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="https://www.enterprisedb.com/downloads/postgres-postgresql-downloads"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-[#1565C0] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Download className="w-3 h-3" />
                Unduh PostgreSQL (Windows / macOS)
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://www.postgresql.org/download/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Situs Resmi PostgreSQL
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
