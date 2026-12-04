import { Alert, Snackbar } from '@mui/material';
import { useAppStore } from '../stores/useAppStore.ts';

export function GlobalSnackbar() {
  const snackbar = useAppStore((s) => s.snackbar);
  const clearSnackbar = useAppStore((s) => s.clearSnackbar);

  return (
    <Snackbar
      open={Boolean(snackbar)}
      autoHideDuration={4500}
      onClose={clearSnackbar}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
    >
      {snackbar ? (
        <Alert
          onClose={clearSnackbar}
          severity={snackbar.severity}
          variant="filled"
          sx={{ width: '100%', borderRadius: 2.5 }}
        >
          {snackbar.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  );
}
