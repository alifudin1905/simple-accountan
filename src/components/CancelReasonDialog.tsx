import { Button, Dialog, DialogContent, DialogTitle, TextField } from '@mui/material';
import { useEffect, useState } from 'react';

interface CancelReasonDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (alasan: string) => Promise<void> | void;
}

export function CancelReasonDialog({
  open,
  title,
  description,
  confirmLabel = 'Batalkan Transaksi',
  submitting = false,
  onClose,
  onConfirm,
}: CancelReasonDialogProps) {
  const [alasan, setAlasan] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAlasan('');
      setErr(null);
    }
  }, [open]);

  const handleSubmit = async () => {
    if (alasan.trim().length < 3) {
      setErr('Alasan pembatalan minimal 3 karakter.');
      return;
    }
    setErr(null);
    await onConfirm(alasan.trim());
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle className="font-display font-bold">{title}</DialogTitle>
      <DialogContent className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">{description}</p>
        <TextField
          label="Alasan (Wajib)"
          fullWidth
          multiline
          minRows={2}
          value={alasan}
          onChange={(e) => setAlasan(e.target.value)}
          error={Boolean(err)}
          helperText={err || 'Alasan dicatat permanen pada histori & log audit.'}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outlined" onClick={onClose} disabled={submitting}>
            Tutup
          </Button>
          <Button variant="contained" color="error" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Memproses...' : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
