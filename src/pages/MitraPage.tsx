import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Switch,
  Tab,
  Tabs,
  TextField,
} from '@mui/material';
import { Edit, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import { formatRupiah } from '../lib/format.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { KaryawanItem, MasterBootstrap, PelangganItem, SupplierItem } from '../types/master.ts';
import { isValidSupplierKode, normalizeSupplierKode, suggestSupplierKode } from '../../shared/kodeModal.ts';

type MitraTab = 'pelanggan' | 'supplier' | 'karyawan';

export function MitraPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const [tab, setTab] = useState<MitraTab>('pelanggan');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pelanggan, setPelanggan] = useState<PelangganItem[]>([]);
  const [supplier, setSupplier] = useState<SupplierItem[]>([]);
  const [karyawan, setKaryawan] = useState<KaryawanItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formState, setFormState] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, sRes, kRes, bRes] = await Promise.all([
        apiFetch<{ items: PelangganItem[] }>('/api/master/pelanggan'),
        apiFetch<{ items: SupplierItem[] }>('/api/master/supplier'),
        apiFetch<{ items: KaryawanItem[] }>('/api/master/karyawan'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
      ]);
      setPelanggan(pRes.items);
      setSupplier(sRes.items);
      setKaryawan(kRes.items);
      setBootstrap(bRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data mitra.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const openCreate = () => {
    setEditingId(null);
    if (tab === 'pelanggan') {
      setFormState({
        kode: '',
        nama: '',
        kontak: '',
        telepon: '',
        email: '',
        alamat: '',
        level_harga: 'UMUM',
        limit_kredit: 0,
        saldo_awal_piutang: 0,
        termin_id: bootstrap?.termin[0]?.id ?? null,
        aktif: true,
      });
    } else if (tab === 'supplier') {
      setFormState({
        kode: '',
        nama: '',
        kontak: '',
        telepon: '',
        email: '',
        alamat: '',
        npwp: '',
        termin_id: bootstrap?.termin[0]?.id ?? null,
        saldo_awal_hutang: 0,
        aktif: true,
      });
    } else {
      setFormState({
        kode: '',
        nama: '',
        jabatan: 'Sales',
        telepon: '',
        email: '',
        alamat: '',
        komisi_persen: 0,
        aktif: true,
      });
    }
    setDialogOpen(true);
  };

  const openEdit = (item: PelangganItem | SupplierItem | KaryawanItem) => {
    setEditingId(item.id);
    setFormState({ ...item });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (tab === 'supplier') {
      const normalized = normalizeSupplierKode(String(formState.kode || ''));
      if (!isValidSupplierKode(normalized)) {
        showSnackbar('Kode supplier wajib tepat 3–4 huruf besar (A–Z), mis. ABC atau MAJU.', 'error');
        return;
      }
      formState.kode = normalized;
    }
    setSaving(true);
    try {
      const endpoint =
        tab === 'pelanggan'
          ? '/api/master/pelanggan'
          : tab === 'supplier'
            ? '/api/master/supplier'
            : '/api/master/karyawan';
      if (editingId) {
        await apiFetch(`${endpoint}/${editingId}`, { method: 'PUT', body: JSON.stringify(formState) });
        showSnackbar('Data berhasil diperbarui.', 'success');
      } else {
        await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(formState) });
        showSnackbar('Data baru berhasil ditambahkan.', 'success');
      }
      setDialogOpen(false);
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan data.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (id: number) => {
    const endpoint =
      tab === 'pelanggan'
        ? `/api/master/pelanggan/${id}`
        : tab === 'supplier'
          ? `/api/master/supplier/${id}`
          : `/api/master/karyawan/${id}`;
    try {
      await apiFetch(endpoint, { method: 'DELETE' });
      showSnackbar('Data dinonaktifkan.', 'info');
      await loadAll();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menonaktifkan data.', 'error');
    }
  };

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tab === 'pelanggan' ? pelanggan : tab === 'supplier' ? supplier : karyawan;
    if (!q) return list;
    return list.filter(
      (x) =>
        x.kode.toLowerCase().includes(q) ||
        x.nama.toLowerCase().includes(q) ||
        (x.telepon || '').toLowerCase().includes(q)
    );
  }, [tab, pelanggan, supplier, karyawan, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Pelanggan, Supplier &amp; Karyawan
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kelola mitra transaksi, level harga pelanggan, limit kredit, termin, dan tim sales.
          </p>
        </div>
        <Button variant="contained" startIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
          Tambah {tab === 'pelanggan' ? 'Pelanggan' : tab === 'supplier' ? 'Supplier' : 'Karyawan'}
        </Button>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-4 pt-2 border-b border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Tabs value={tab} onChange={(_, v) => setTab(v)}>
            <Tab label={`Pelanggan (${pelanggan.length})`} value="pelanggan" />
            <Tab label={`Supplier (${supplier.length})`} value="supplier" />
            <Tab label={`Karyawan (${karyawan.length})`} value="karyawan" />
          </Tabs>

          <div className="pb-2 sm:pb-0">
            <TextField
              size="small"
              placeholder="Cari kode, nama, telepon..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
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
          </div>
        </div>

        <div className="p-4">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} height={44} />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3">Kode</th>
                    <th className="py-2.5 px-3">Nama</th>
                    <th className="py-2.5 px-3">Telepon</th>
                    {tab === 'pelanggan' && <th className="py-2.5 px-3">Level Harga</th>}
                    {tab === 'pelanggan' && <th className="py-2.5 px-3 text-right">Limit Kredit</th>}
                    {tab === 'supplier' && <th className="py-2.5 px-3">Termin</th>}
                    {tab === 'supplier' && <th className="py-2.5 px-3 text-right">Saldo Awal Hutang</th>}
                    {tab === 'karyawan' && <th className="py-2.5 px-3">Jabatan</th>}
                    {tab === 'karyawan' && <th className="py-2.5 px-3 text-right">Komisi %</th>}
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredList.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-tabular text-xs font-semibold">{row.kode}</td>
                      <td className="py-2.5 px-3 font-medium">{row.nama}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">{row.telepon || '-'}</td>
                      {tab === 'pelanggan' && (
                        <>
                          <td className="py-2.5 px-3 text-xs">{(row as PelangganItem).level_harga}</td>
                          <td className="py-2.5 px-3 text-xs font-tabular text-right">
                            {formatRupiah((row as PelangganItem).limit_kredit)}
                          </td>
                        </>
                      )}
                      {tab === 'supplier' && (
                        <>
                          <td className="py-2.5 px-3 text-xs">{(row as SupplierItem).termin_nama || '-'}</td>
                          <td className="py-2.5 px-3 text-xs font-tabular text-right">
                            {formatRupiah((row as SupplierItem).saldo_awal_hutang)}
                          </td>
                        </>
                      )}
                      {tab === 'karyawan' && (
                        <>
                          <td className="py-2.5 px-3 text-xs">{(row as KaryawanItem).jabatan || '-'}</td>
                          <td className="py-2.5 px-3 text-xs font-tabular text-right">
                            {(row as KaryawanItem).komisi_persen}%
                          </td>
                        </>
                      )}
                      <td className="py-2.5 px-3 text-xs">
                        <span className={row.aktif ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                          {row.aktif ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <IconButton size="small" onClick={() => openEdit(row)} aria-label="Edit">
                          <Edit className="w-4 h-4" />
                        </IconButton>
                        <IconButton size="small" color="error" onClick={() => handleDeactivate(row.id)} aria-label="Nonaktifkan">
                          <Trash2 className="w-4 h-4" />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Form Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle className="font-display font-bold">
          {editingId ? 'Edit Data' : 'Tambah Data Baru'} · {tab.toUpperCase()}
        </DialogTitle>
        <DialogContent className="space-y-3.5 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <TextField
              label={tab === 'supplier' ? 'Kode Supplier (3–4 huruf) *' : 'Kode *'}
              size="small"
              fullWidth
              value={String(formState.kode || '')}
              onChange={(e) => {
                const raw = e.target.value;
                setFormState({
                  ...formState,
                  kode: tab === 'supplier' ? normalizeSupplierKode(raw) : raw,
                });
              }}
              error={
                tab === 'supplier' &&
                Boolean(formState.kode) &&
                !isValidSupplierKode(String(formState.kode))
              }
              helperText={
                tab === 'supplier'
                  ? '3–4 huruf besar unik (mis. ABC, MJA)'
                  : undefined
              }
              slotProps={{
                htmlInput: tab === 'supplier' ? { maxLength: 4 } : undefined,
              }}
            />
            <TextField
              label="Nama *"
              size="small"
              fullWidth
              value={String(formState.nama || '')}
              onChange={(e) => {
                const nextNama = e.target.value;
                if (tab === 'supplier' && !editingId && !String(formState.kode || '').trim()) {
                  const suggested = suggestSupplierKode(
                    nextNama,
                    supplier.map((s) => s.kode)
                  );
                  setFormState({ ...formState, nama: nextNama, kode: suggested });
                } else {
                  setFormState({ ...formState, nama: nextNama });
                }
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField
              label="Telepon"
              size="small"
              fullWidth
              value={String(formState.telepon || '')}
              onChange={(e) => setFormState({ ...formState, telepon: e.target.value })}
            />
            <TextField
              label="Email"
              size="small"
              fullWidth
              value={String(formState.email || '')}
              onChange={(e) => setFormState({ ...formState, email: e.target.value })}
            />
          </div>

          {tab === 'pelanggan' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <FormControl size="small" fullWidth>
                  <InputLabel>Level Harga</InputLabel>
                  <Select
                    label="Level Harga"
                    value={String(formState.level_harga || 'UMUM')}
                    onChange={(e) => setFormState({ ...formState, level_harga: e.target.value })}
                  >
                    <MenuItem value="UMUM">UMUM</MenuItem>
                    <MenuItem value="GROSIR">GROSIR</MenuItem>
                    <MenuItem value="MEMBER">MEMBER</MenuItem>
                  </Select>
                </FormControl>
                <TextField
                  label="Limit Kredit (Rp)"
                  type="number"
                  size="small"
                  fullWidth
                  value={Number(formState.limit_kredit || 0)}
                  onChange={(e) => setFormState({ ...formState, limit_kredit: Number(e.target.value) })}
                />
                <TextField
                  label="Saldo Awal Piutang"
                  type="number"
                  size="small"
                  fullWidth
                  value={Number(formState.saldo_awal_piutang || 0)}
                  onChange={(e) => setFormState({ ...formState, saldo_awal_piutang: Number(e.target.value) })}
                />
              </div>
              <FormControl size="small" fullWidth>
                <InputLabel>Termin Default</InputLabel>
                <Select
                  label="Termin Default"
                  value={formState.termin_id ? String(formState.termin_id) : ''}
                  onChange={(e) => setFormState({ ...formState, termin_id: e.target.value ? Number(e.target.value) : null })}
                >
                  <MenuItem value="">- Tanpa Termin -</MenuItem>
                  {bootstrap?.termin.map((t) => (
                    <MenuItem key={t.id} value={String(t.id)}>{t.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </>
          )}

          {tab === 'supplier' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <TextField
                label="NPWP"
                size="small"
                fullWidth
                value={String(formState.npwp || '')}
                onChange={(e) => setFormState({ ...formState, npwp: e.target.value })}
              />
              <FormControl size="small" fullWidth>
                <InputLabel>Termin Default</InputLabel>
                <Select
                  label="Termin Default"
                  value={formState.termin_id ? String(formState.termin_id) : ''}
                  onChange={(e) => setFormState({ ...formState, termin_id: e.target.value ? Number(e.target.value) : null })}
                >
                  <MenuItem value="">- Tanpa Termin -</MenuItem>
                  {bootstrap?.termin.map((t) => (
                    <MenuItem key={t.id} value={String(t.id)}>{t.nama}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <TextField
                label="Saldo Awal Hutang"
                type="number"
                size="small"
                fullWidth
                value={Number(formState.saldo_awal_hutang || 0)}
                onChange={(e) => setFormState({ ...formState, saldo_awal_hutang: Number(e.target.value) })}
              />
            </div>
          )}

          {tab === 'karyawan' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <TextField
                label="Jabatan"
                size="small"
                fullWidth
                value={String(formState.jabatan || '')}
                onChange={(e) => setFormState({ ...formState, jabatan: e.target.value })}
              />
              <TextField
                label="Komisi (%)"
                type="number"
                size="small"
                fullWidth
                value={Number(formState.komisi_persen || 0)}
                onChange={(e) => setFormState({ ...formState, komisi_persen: Number(e.target.value) })}
              />
            </div>
          )}

          <TextField
            label="Alamat"
            size="small"
            multiline
            rows={2}
            fullWidth
            value={String(formState.alamat || '')}
            onChange={(e) => setFormState({ ...formState, alamat: e.target.value })}
          />

          <FormControlLabel
            control={
              <Switch
                checked={Boolean(formState.aktif ?? true)}
                onChange={(e) => setFormState({ ...formState, aktif: e.target.checked })}
              />
            }
            label="Aktif"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outlined" onClick={() => setDialogOpen(false)} disabled={saving}>Batal</Button>
            <Button variant="contained" onClick={handleSave} disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
