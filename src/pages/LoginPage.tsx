import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import { Eye, EyeOff, Lock, Moon, Server, Sun, User } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { BrandMark } from '../components/BrandMark.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAppStore, type UserProfile } from '../stores/useAppStore.ts';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi'),
  password: z.string().min(1, 'Password wajib diisi'),
});

type LoginForm = z.infer<typeof loginSchema>;

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: UserProfile;
}

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAppStore((s) => s.setSession);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const branding = useAppStore((s) => s.branding);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isDark =
    themePreference === 'dark' ||
    (themePreference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginForm) => {
    setErrorMsg(null);
    try {
      const data = await apiFetch<LoginResponse>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });
      setSession(data.accessToken, data.refreshToken, data.user);
      showSnackbar(`Selamat datang, ${data.user.nama_lengkap}.`, 'success');
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login gagal. Periksa koneksi server.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[#F4F7FB] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-md bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <BrandMark size="lg" />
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
          <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Masuk ke {branding.nama_perusahaan || 'TOKO'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Sistem Akuntansi &amp; Inventori Multi-Pengguna
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errorMsg && <Alert severity="error">{errorMsg}</Alert>}

          <TextField
            label="Username"
            fullWidth
            autoFocus
            autoComplete="username"
            {...register('username')}
            error={Boolean(errors.username)}
            helperText={errors.username?.message}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <User className="w-4 h-4 text-slate-400" />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            label="Password"
            type={showPassword ? 'text' : 'password'}
            fullWidth
            autoComplete="current-password"
            {...register('password')}
            error={Boolean(errors.password)}
            helperText={errors.password?.message}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Lock className="w-4 h-4 text-slate-400" />
                  </InputAdornment>
                ),
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() => setShowPassword((v) => !v)}
                      edge="end"
                      aria-label="Tampilkan atau sembunyikan password"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />

          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={isSubmitting}
            sx={{ minHeight: 46, fontSize: '0.95rem' }}
          >
            {isSubmitting ? 'Memverifikasi...' : 'Masuk'}
          </Button>
        </form>

        <div className="mt-5 p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 text-xs text-slate-700 dark:text-slate-300">
          <div className="font-semibold text-[#1565C0] dark:text-blue-300">Akses Awal Sistem</div>
          <div className="mt-0.5">
            Gunakan username <span className="font-tabular font-semibold">admin</span> dan password{' '}
            <span className="font-tabular font-semibold">admin</span>. Sistem akan meminta ganti password saat login pertama.
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate max-w-[190px]">
            Server: {serverUrl || 'Host saat ini'}
          </span>
          <Link
            to="/setup-koneksi"
            className="flex items-center gap-1.5 text-[#1565C0] dark:text-blue-400 hover:underline font-medium shrink-0"
          >
            <Server className="w-3.5 h-3.5" />
            <span>Ubah Koneksi</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
