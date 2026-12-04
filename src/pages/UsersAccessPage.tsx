import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Switch,
  TextField,
  Tooltip,
} from '@mui/material';
import { Edit, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import { formatWaktu } from '../lib/format.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { HakAksesItem, UserWithAccess } from '../types/master.ts';

const MODUL_LABELS: Record<string, string> = {
  DASHBOARD: 'Dashboard',
  BARANG: 'Daftar & Master Barang',
  BARANG_CEPAT: 'Barang Cepat (Input 4 Field)',
  LIHAT_HARGA_MODAL: 'Lihat Harga Modal Asli',
  KATEGORI_SATUAN: 'Kategori & Satuan',
  SUPPLIER: 'Supplier',
  PELANGGAN: 'Pelanggan',
  KARYAWAN: 'Karyawan / Sales',
  GUDANG_TERMIN: 'Gudang & Termin',
  COA: 'Chart of Accounts (COA)',
  PENJUALAN: 'Penjualan',
  PEMBELIAN: 'Pembelian',
  PERSEDIAAN: 'Persediaan (Mutasi & Kartu Stok)',
  STOK_OPNAME: 'Stok Opname',
  KAS_JURNAL: 'Kas, Piutang/Hutang & Jurnal',
  LAPORAN: 'Laporan Lengkap',
  IMPORT_EXPORT: 'Import & Export Data',
  BACKUP: 'Backup & Pemulihan Database',
  PENGATURAN: 'Pengaturan Sistem',
  USER_AKSES: 'Pengguna & Hak Akses',
};

const PERM_COLS: Array<{ key: keyof Omit<HakAksesItem, 'modul'>; label: string }> = [
  { key: 'bisa_lihat', label: 'Lihat' },
  { key: 'bisa_tambah', label: 'Tambah' },
  { key: 'bisa_ubah', label: 'Ubah' },
  { key: 'bisa_hapus', label: 'Hapus' },
  { key: 'bisa_buka_ulang', label: 'Buka Ulang' },
  { key: 'bisa_cetak', label: 'Cetak' },
  { key: 'bisa_export', label: 'Export' },
];

export function UsersAccessPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const currentUser = useAppStore((s) => s.user);

  const [users, setUsers] = useState<UserWithAccess[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [username, setUsername] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('KASIR');
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [aktif, setAktif] = useState(true);
  const [matrix, setMatrix] = useState<HakAksesItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserWithAccess | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ users: UserWithAccess[]; modules: string[] }>('/api/users');
      setUsers(res.users);
      setModules(res.modules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const buildDefaultMatrix = (presetRole: string, existing?: HakAksesItem[]): HakAksesItem[] => {
    const map = new Map(existing?.map((a) => [a.modul, a]));
    return modules.map((modul) => {
      if (map.has(modul)) return map.get(modul)!;
      const isKasirDefault = presetRole === 'KASIR' && ['DASHBOARD', 'BARANG', 'PELANGGAN', 'PENJUALAN'].includes(modul);
      const isGudangDefault =
        presetRole === 'GUDANG' &&
        ['DASHBOARD', 'BARANG', 'KATEGORI_SATUAN', 'GUDANG_TERMIN', 'PEMBELIAN', 'PERSEDIAAN', 'STOK_OPNAME'].includes(modul);
      return {
        modul,
        bisa_lihat: isKasirDefault || isGudangDefault || modul === 'DASHBOARD',
        bisa_tambah:
          (presetRole === 'KASIR' && modul === 'PENJUALAN') ||
          (presetRole === 'GUDANG' && (modul === 'PERSEDIAAN' || modul === 'STOK_OPNAME')),
        bisa_ubah: presetRole === 'GUDANG' && modul === 'STOK_OPNAME',
        bisa_hapus: false,
        bisa_buka_ulang: false,
        bisa_cetak: isKasirDefault || isGudangDefault,
        bisa_export: presetRole === 'GUDANG' && modul === 'STOK_OPNAME',
      };
    });
  };

  const openCreate = () => {
    setEditingId(null);
    setUsername('');
    setNamaLengkap('');
    setEmail('');
    setPassword('');
    setRole('KASIR');
    setIsSuperadmin(false);
    setAktif(true);
    setMatrix(buildDefaultMatrix('KASIR'));
    setDialogOpen(true);
  };

  const openEdit = (u: UserWithAccess) => {
    setEditingId(u.id);
    setUsername(u.username);
    setNamaLengkap(u.nama_lengkap);
    setEmail(u.email || '');
    setPassword('');
    setRole(u.role);
    setIsSuperadmin(u.is_superadmin);
    setAktif(u.aktif);
    setMatrix(buildDefaultMatrix(u.role, u.hak_akses));
    setDialogOpen(true);
  };

  const togglePerm = (modul: string, key: keyof Omit<HakAksesItem, 'modul'>) => {
    setMatrix((prev) =>
      prev.map((row) => (row.modul === modul ? { ...row, [key]: !row[key] } : row))
    );
  };

  const toggleRowAll = (modul: string, value: boolean) => {
    setMatrix((prev) =>
      prev.map((row) =>
        row.modul === modul
          ? {
              ...row,
              bisa_lihat: value,
              bisa_tambah: value,
              bisa_ubah: value,
              bisa_hapus: value,
              bisa_buka_ulang: value,
              bisa_cetak: value,
              bisa_export: value,
            }
          : row
      )
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        username,
        nama_lengkap: namaLengkap,
        email: email || null,
        password: password || undefined,
        role,
        is_superadmin: isSuperadmin,
        aktif,
        hak_akses: matrix,
      };
      if (editingId) {
        await apiFetch(`/api/users/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        showSnackbar(`Pengguna "${username}" diperbarui.`, 'success');
      } else {
        await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(payload) });
        showSnackbar(`Pengguna "${username}" ditambahkan.`, 'success');
      }
      setDialogOpen(false);
      await loadData();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pengguna.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
      showSnackbar(`Pengguna "${deleteTarget.username}" berhasil dihapus.`, 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menghapus pengguna.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (!currentUser?.is_superadmin) {
    return (
      <Alert severity="warning">
        Pengelolaan User &amp; Hak Akses hanya tersedia untuk Superadmin.
      </Alert>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Pengguna &amp; Matriks Hak Akses
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atur akun pengguna kasir, gudang, akunting, serta izin detail per modul (lihat, tambah, ubah, hapus, buka ulang, cetak, export).
          </p>
        </div>
        <Button variant="contained" startIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
          Tambah Pengguna
        </Button>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} height={46} />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Username</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Superadmin</th>
                  <th className="py-2.5 px-3">Login Terakhir</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-tabular text-xs font-semibold">{u.username}</td>
                    <td className="py-2.5 px-3 font-medium">{u.nama_lengkap}</td>
                    <td className="py-2.5 px-3 text-xs">{u.role}</td>
                    <td className="py-2.5 px-3 text-xs">
                      {u.is_superadmin ? (
                        <span className="inline-flex items-center gap-1 text-[#1565C0] dark:text-blue-400 font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" /> Ya
                        </span>
                      ) : (
                        'Tidak'
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-tabular text-xs text-slate-500">
                      {formatWaktu(u.last_login_at)}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <span className={u.aktif ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                        {u.aktif ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <Tooltip title="Edit pengguna">
                        <IconButton size="small" onClick={() => openEdit(u)} aria-label="Edit pengguna">
                          <Edit className="w-4 h-4" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip
                        title={
                          u.id === currentUser?.id
                            ? 'Akun yang sedang login tidak dapat dihapus'
                            : 'Hapus pengguna'
                        }
                      >
                        <span>
                          <IconButton
                            size="small"
                            color="error"
                            disabled={u.id === currentUser?.id}
                            onClick={() => setDeleteTarget(u)}
                            aria-label="Hapus pengguna"
                          >
                            <Trash2 className="w-4 h-4" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User & Access Matrix Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle className="font-display font-bold">
          {editingId ? `Edit Pengguna · ${username}` : 'Tambah Pengguna Baru'}
        </DialogTitle>
        <DialogContent className="space-y-4 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <TextField
              label="Username *"
              size="small"
              fullWidth
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <TextField
              label="Nama Lengkap *"
              size="small"
              fullWidth
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
            />
            <TextField
              label={editingId ? 'Password Baru (opsional)' : 'Password *'}
              type="password"
              size="small"
              fullWidth
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <FormControl size="small" fullWidth>
              <InputLabel>Jabatan / Role</InputLabel>
              <Select
                label="Jabatan / Role"
                value={role}
                onChange={(e) => {
                  const r = e.target.value;
                  setRole(r);
                  if (!editingId) setMatrix(buildDefaultMatrix(r));
                }}
              >
                <MenuItem value="SUPERADMIN">SUPERADMIN</MenuItem>
                <MenuItem value="ADMIN">ADMIN</MenuItem>
                <MenuItem value="KASIR">KASIR</MenuItem>
                <MenuItem value="GUDANG">GUDANG</MenuItem>
                <MenuItem value="AKUNTING">AKUNTING</MenuItem>
              </Select>
            </FormControl>

            <FormControlLabel
              control={<Switch checked={isSuperadmin} onChange={(e) => setIsSuperadmin(e.target.checked)} />}
              label="Superadmin (Bypass Semua Akses)"
            />
            <FormControlLabel
              control={<Switch checked={aktif} onChange={(e) => setAktif(e.target.checked)} />}
              label="Akun Aktif"
            />
          </div>

          {!isSuperadmin && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 text-xs font-bold border-b border-slate-200 dark:border-slate-800">
                Hak Akses Per Modul
              </div>
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3">Modul</th>
                      {PERM_COLS.map((c) => (
                        <th key={c.key} className="py-2 px-2 text-center">{c.label}</th>
                      ))}
                      <th className="py-2 px-2 text-center">Semua</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {matrix.map((row) => {
                      const allOn = PERM_COLS.every((c) => row[c.key]);
                      return (
                        <tr key={row.modul}>
                          <td className="py-1.5 px-3 font-medium">
                            {MODUL_LABELS[row.modul] || row.modul}
                          </td>
                          {PERM_COLS.map((c) => (
                            <td key={c.key} className="py-1 px-2 text-center">
                              <Checkbox
                                size="small"
                                checked={row[c.key]}
                                onChange={() => togglePerm(row.modul, c.key)}
                              />
                            </td>
                          ))}
                          <td className="py-1 px-2 text-center">
                            <Checkbox
                              size="small"
                              checked={allOn}
                              onChange={(e) => toggleRowAll(row.modul, e.target.checked)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outlined" onClick={() => setDialogOpen(false)} disabled={saving}>Batal</Button>
            <Button variant="contained" onClick={handleSave} disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Pengguna'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Konfirmasi Hapus Pengguna */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle className="font-display font-bold">Hapus Pengguna</DialogTitle>
        <DialogContent className="space-y-4">
          <Alert severity="warning">
            Pengguna <strong>{deleteTarget?.username}</strong> ({deleteTarget?.nama_lengkap}) beserta seluruh pengaturan hak aksesnya akan dihapus permanen. Riwayat transaksi lama yang pernah dibuat tetap aman.
          </Alert>
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Batal
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting ? 'Menghapus...' : 'Ya, Hapus Pengguna'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
