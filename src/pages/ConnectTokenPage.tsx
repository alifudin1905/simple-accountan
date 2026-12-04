import { Alert, Button, CircularProgress } from '@mui/material';
import { CheckCircle2, Link2, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { DateRegionPreset } from '../../shared/dateLocale.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';
import { isLoopbackOrPackagedUrl, normalizeServerBaseUrl } from '../lib/connectionLink.ts';
import { useAppStore } from '../stores/useAppStore.ts';

interface ValidateResponse {
  valid: boolean;
  appName?: string;
  date_region?: DateRegionPreset;
  dbMode?: 'postgresql' | 'preview';
  error?: string;
}

export function ConnectTokenPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const setServerUrl = useAppStore((s) => s.setServerUrl);
  const setBranding = useAppStore((s) => s.setBranding);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const token = searchParams.get('token') || '';
  const serverParam = searchParams.get('server') || '';

  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('Memverifikasi tautan koneksi multi-pengguna...');
  const [appName, setAppName] = useState('TOKO');

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!token) {
        if (active) {
          setStatus('error');
          setMessage('Tautan koneksi tidak memuat token yang valid.');
        }
        return;
      }

      const normalizedParam = serverParam ? normalizeServerBaseUrl(serverParam) : '';
      const currentOrigin =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:')
          ? window.location.origin.replace(/\/+$/, '')
          : '';

      const targetBase =
        normalizedParam && normalizedParam !== currentOrigin ? normalizedParam : '';

      try {
        const res = await apiFetch<ValidateResponse>(
          `/api/connect/validate?token=${encodeURIComponent(token)}`,
          { baseUrl: targetBase, skipAuth: true }
        );
        if (!active) return;

        if (res.valid) {
          setServerUrl(targetBase);
          setAppName(res.appName || 'TOKO');
          setBranding({
            nama_perusahaan: res.appName || 'TOKO',
            date_region: res.date_region || 'auto',
            dbMode: res.dbMode || 'preview',
          });
          setStatus('success');
          setMessage(`Perangkat berhasil terhubung ke server ${res.appName || 'TOKO'}.`);
          showSnackbar('Koneksi multi-pengguna berhasil dikonfigurasi.', 'success');
        } else {
          setStatus('error');
          setMessage(res.error || 'Token koneksi tidak valid atau sudah dicabut.');
        }
      } catch (err) {
        if (!active) return;
        setStatus('error');
        const checkedUrl = targetBase || currentOrigin;
        if (isLoopbackOrPackagedUrl(checkedUrl)) {
          setMessage(
            'Tautan memakai alamat localhost/127.0.0.1 sehingga tidak dapat menjangkau server dari perangkat lain. Minta Superadmin memilih IP LAN server (contoh: http://192.168.1.x:3000) di Dashboard atau klik "Atur Manual".'
          );
        } else {
          setMessage(
            err instanceof Error
              ? `${err.message} (Pastikan perangkat terhubung ke Wi-Fi/LAN yang sama dan port server diizinkan Firewall).`
              : 'Gagal memverifikasi tautan koneksi.'
          );
        }
      }
    }

    verify();
    return () => {
      active = false;
    };
  }, [token, serverParam, setServerUrl, setBranding, showSnackbar]);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#F4F7FB] dark:bg-[#0B1120]">
      <div className="w-full max-w-md bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm text-center">
        <div className="flex justify-center mb-6">
          <BrandMark size="lg" />
        </div>

        {status === 'loading' && (
          <div className="py-6 space-y-3">
            <CircularProgress size={36} />
            <p className="text-sm text-slate-600 dark:text-slate-400">{message}</p>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                Terhubung ke {appName}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{message}</p>
            </div>
            <Button
              variant="contained"
              fullWidth
              sx={{ minHeight: 44 }}
              onClick={() => navigate('/login', { replace: true })}
            >
              Lanjut ke Halaman Login
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4 text-left">
            <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <Alert severity="error">{message}</Alert>
            <div className="flex gap-2">
              <Button
                variant="outlined"
                fullWidth
                startIcon={<Link2 className="w-4 h-4" />}
                onClick={() => navigate('/setup-koneksi')}
              >
                Atur Manual
              </Button>
              <Button variant="contained" fullWidth onClick={() => navigate('/login')}>
                Ke Login
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
