import { Alert, IconButton, InputAdornment, Skeleton, TextField, Tooltip } from '@mui/material';
import { RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import { formatWaktu } from '../lib/format.ts';

interface AuditRow {
  id: number;
  waktu: string;
  username: string | null;
  modul: string;
  aksi: string;
  record_id: string | null;
  data_baru: unknown;
  perangkat: string | null;
  ip_address: string | null;
}

export function AuditLogPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ logs: AuditRow[] }>('/api/settings/audit-logs?limit=100');
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat log audit.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        (l.username || '').toLowerCase().includes(q) ||
        l.modul.toLowerCase().includes(q) ||
        l.aksi.toLowerCase().includes(q) ||
        (l.record_id || '').toLowerCase().includes(q)
    );
  }, [logs, query]);

  return (
    <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
            Log Aktivitas (Audit Trail)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Catatan setiap aktivitas login, perubahan pengaturan, database, dan mutasi data sistem.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <TextField
            size="small"
            placeholder="Cari user, modul, atau aksi..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Search className="w-4 h-4 text-slate-400" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Tooltip title="Muat ulang">
            <IconButton onClick={loadLogs} aria-label="Muat ulang audit log" sx={{ minWidth: 42, minHeight: 42 }}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} height={44} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Tidak ada catatan aktivitas yang sesuai pencarian.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">Waktu</th>
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Modul</th>
                  <th className="py-3 px-4">Aksi</th>
                  <th className="py-3 px-4">Detail</th>
                  <th className="py-3 pl-4">Perangkat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-tabular text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatWaktu(row.waktu)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {row.username || 'Sistem'}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.modul}</td>
                    <td className="py-3 px-4 font-medium text-[#1565C0] dark:text-blue-400">{row.aksi}</td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {row.data_baru ? JSON.stringify(row.data_baru) : row.record_id || '-'}
                    </td>
                    <td className="py-3 pl-4 text-xs text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                      {row.perangkat || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-200/70 dark:divide-slate-800">
            {filtered.map((row) => (
              <div key={row.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {row.modul} · {row.aksi}
                  </span>
                  <span className="text-xs font-tabular text-slate-500">{formatWaktu(row.waktu)}</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {row.username || 'Sistem'} · {row.perangkat || '-'}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
