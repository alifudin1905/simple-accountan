import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  TextField,
} from '@mui/material';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiFetch } from '../lib/api.ts';
import { useAppStore, type UserProfile } from '../stores/useAppStore.ts';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Password saat ini wajib diisi'),
    newPassword: z
      .string()
      .min(6, 'Password baru minimal 6 karakter')
      .refine((v) => v !== 'admin', 'Password baru tidak boleh "admin"'),
    confirmPassword: z.string().min(1, 'Konfirmasi password wajib diisi'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Konfirmasi password tidak cocok',
    path: ['confirmPassword'],
  });

type FormValues = z.infer<typeof schema>;

export function ChangePasswordModal({
  open,
  forced = false,
  onClose,
}: {
  open: boolean;
  forced?: boolean;
  onClose?: () => void;
}) {
  const updateUser = useAppStore((s) => s.updateUser);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const [showPass, setShowPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      currentPassword: forced ? 'admin' : '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (values: FormValues) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ message: string; user: UserProfile }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        }),
      });
      updateUser(res.user);
      showSnackbar('Password berhasil diperbarui.', 'success');
      reset();
      onClose?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah password.');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={
        forced
          ? (_e, reason) => {
              if (reason === 'backdropClick' || reason === 'escapeKeyDown') return;
              onClose?.();
            }
          : onClose
      }
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle className="flex items-center gap-2.5 pb-1">
        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <div className="text-base font-bold font-display">
            {forced ? 'Ganti Password Pertama Kali' : 'Ubah Password'}
          </div>
          <div className="text-xs font-normal text-slate-500 dark:text-slate-400">
            {forced
              ? 'Demi keamanan akun administrator, ganti password bawaan sebelum melanjutkan.'
              : 'Masukkan password saat ini dan password baru Anda.'}
          </div>
        </div>
      </DialogTitle>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-3">
          {errorMsg && <Alert severity="error">{errorMsg}</Alert>}

          <TextField
            label="Password Saat Ini"
            type={showPass ? 'text' : 'password'}
            fullWidth
            size="small"
            {...register('currentPassword')}
            error={Boolean(errors.currentPassword)}
            helperText={errors.currentPassword?.message}
          />

          <TextField
            label="Password Baru (minimal 6 karakter)"
            type={showPass ? 'text' : 'password'}
            fullWidth
            size="small"
            {...register('newPassword')}
            error={Boolean(errors.newPassword)}
            helperText={errors.newPassword?.message}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton onClick={() => setShowPass((v) => !v)} edge="end" size="small" aria-label="Tampilkan password">
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            label="Konfirmasi Password Baru"
            type={showPass ? 'text' : 'password'}
            fullWidth
            size="small"
            {...register('confirmPassword')}
            error={Boolean(errors.confirmPassword)}
            helperText={errors.confirmPassword?.message}
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            {!forced && onClose && (
              <Button variant="outlined" onClick={onClose} disabled={isSubmitting}>
                Batal
              </Button>
            )}
            <Button type="submit" variant="contained" disabled={isSubmitting} fullWidth={forced}>
              {isSubmitting ? 'Menyimpan...' : 'Simpan Password Baru'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
