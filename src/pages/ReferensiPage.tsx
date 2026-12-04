import {
  Alert,
  Button,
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
  Tab,
  Tabs,
  TextField,
} from '@mui/material';
import { Edit, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { CoaItem, GudangItem, KategoriItem, MasterBootstrap, SatuanItem, TerminItem } from '../types/master.ts';

type RefTab = 'kategori' | 'satuan' | 'gudang' | 'termin' | 'coa';

export function ReferensiPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const [tab, setTab] = useState<RefTab>('kategori');
  const [data, setData] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formState, setFormState] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MasterBootstrap>('/api/master/bootstrap');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data referensi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditingId(null);
    if (tab === 'kategori') setFormState({ kode: '', nama: '', deskripsi: '', aktif: true });
    else if (tab === 'satuan') setFormState({ kode: '', nama: '', aktif: true });
    else if (tab === 'gudang') setFormState({ kode: '', nama: '', alamat: '', penanggung_jawab: '', aktif: true });
    else if (tab === 'termin') setFormState({ kode: '', nama: '', jumlah_hari: 0, aktif: true });
    else setFormState({ kode: '', nama: '', tipe: 'ASET', parent_id: null, saldo_normal: 'DEBET', is_header: false, aktif: true });
    setDialogOpen(true);
  };

  const openEdit = (item: KategoriItem | SatuanItem | GudangItem | TerminItem | CoaItem) => {
    setEditingId(item.id);
    setFormState({ ...item });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const base = `/api/master/${tab}`;
      if (editingId) {
        await apiFetch(`${base}/${editingId}`, { method: 'PUT', body: JSON.stringify(formState) });
        showSnackbar('Data berhasil diperbarui.', 'success');
      } else {
        await apiFetch(base, { method: 'POST', body: JSON.stringify(formState) });
        showSnackbar('Data baru berhasil ditambahkan.', 'success');
      }
      setDialogOpen(false);
      await loadData();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan data.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/master/${tab}/${id}`, { method: 'DELETE' });
      showSnackbar('Data dinonaktifkan.', 'info');
      await loadData();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menonaktifkan.', 'error');
    }
  };

  const rows =
    tab === 'kategori'
      ? data.kategori
      : tab === 'satuan'
        ? data.satuan
        : tab === 'gudang'
          ? data.gudang
          : tab === 'termin'
            ? data.termin
            : data.coa;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Kategori, Satuan, Gudang, Termin &amp; Akun COA
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Referensi operasional inventori dan bagan akun akuntansi (Chart of Accounts).
          </p>
        </div>
        <Button variant="contained" startIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
          Tambah {tab.toUpperCase()}
        </Button>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-4 pt-2 border-b border-slate-200/70 dark:border-slate-800 overflow-x-auto">
          <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
            <Tab label={`Kategori (${data.kategori.length})`} value="kategori" />
            <Tab label={`Satuan (${data.satuan.length})`} value="satuan" />
            <Tab label={`Gudang (${data.gudang.length})`} value="gudang" />
            <Tab label={`Termin (${data.termin.length})`} value="termin" />
            <Tab label={`Chart of Accounts (${data.coa.length})`} value="coa" />
          </Tabs>
        </div>

        <div className="p-4">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} height={42} />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3">Kode</th>
                    <th className="py-2.5 px-3">Nama</th>
                    {tab === 'kategori' && <th className="py-2.5 px-3">Deskripsi</th>}
                    {tab === 'gudang' && <th className="py-2.5 px-3">Penanggung Jawab</th>}
                    {tab === 'termin' && <th className="py-2.5 px-3 text-right">Jatuh Tempo (Hari)</th>}
                    {tab === 'coa' && <th className="py-2.5 px-3">Tipe</th>}
                    {tab === 'coa' && <th className="py-2.5 px-3">Saldo Normal</th>}
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-tabular text-xs font-semibold">{r.kode}</td>
                      <td className="py-2.5 px-3 font-medium">{r.nama}</td>
                      {tab === 'kategori' && <td className="py-2.5 px-3 text-xs text-slate-500">{(r as KategoriItem).deskripsi || '-'}</td>}
                      {tab === 'gudang' && <td className="py-2.5 px-3 text-xs text-slate-500">{(r as GudangItem).penanggung_jawab || '-'}</td>}
                      {tab === 'termin' && <td className="py-2.5 px-3 text-xs font-tabular text-right">{(r as TerminItem).jumlah_hari} hari</td>}
                      {tab === 'coa' && <td className="py-2.5 px-3 text-xs">{(r as CoaItem).tipe}</td>}
                      {tab === 'coa' && <td className="py-2.5 px-3 text-xs">{(r as CoaItem).saldo_normal}</td>}
                      <td className="py-2.5 px-3 text-xs">
                        <span className={r.aktif ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                          {r.aktif ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <IconButton size="small" onClick={() => openEdit(r)} aria-label="Edit">
                          <Edit className="w-4 h-4" />
                        </IconButton>
                        <IconButton size="small" color="error" onClick={() => handleDelete(r.id)} aria-label="Nonaktifkan">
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
          {editingId ? 'Edit' : 'Tambah'} {tab.toUpperCase()}
        </DialogTitle>
        <DialogContent className="space-y-3.5 pt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <TextField
              label="Kode *"
              size="small"
              fullWidth
              value={String(formState.kode || '')}
              onChange={(e) => setFormState({ ...formState, kode: e.target.value })}
            />
            <TextField
              label="Nama *"
              size="small"
              fullWidth
              value={String(formState.nama || '')}
              onChange={(e) => setFormState({ ...formState, nama: e.target.value })}
            />
          </div>

          {tab === 'kategori' && (
            <TextField
              label="Deskripsi"
              size="small"
              fullWidth
              value={String(formState.deskripsi || '')}
              onChange={(e) => setFormState({ ...formState, deskripsi: e.target.value })}
            />
          )}

          {tab === 'gudang' && (
            <>
              <TextField
                label="Penanggung Jawab"
                size="small"
                fullWidth
                value={String(formState.penanggung_jawab || '')}
                onChange={(e) => setFormState({ ...formState, penanggung_jawab: e.target.value })}
              />
              <TextField
                label="Alamat Gudang"
                size="small"
                fullWidth
                value={String(formState.alamat || '')}
                onChange={(e) => setFormState({ ...formState, alamat: e.target.value })}
              />
            </>
          )}

          {tab === 'termin' && (
            <TextField
              label="Jumlah Hari Jatuh Tempo"
              type="number"
              size="small"
              fullWidth
              value={Number(formState.jumlah_hari || 0)}
              onChange={(e) => setFormState({ ...formState, jumlah_hari: Number(e.target.value) })}
            />
          )}

          {tab === 'coa' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormControl size="small" fullWidth>
                <InputLabel>Tipe Akun</InputLabel>
                <Select
                  label="Tipe Akun"
                  value={String(formState.tipe || 'ASET')}
                  onChange={(e) => setFormState({ ...formState, tipe: e.target.value })}
                >
                  <MenuItem value="ASET">ASET</MenuItem>
                  <MenuItem value="KEWAJIBAN">KEWAJIBAN</MenuItem>
                  <MenuItem value="MODAL">MODAL</MenuItem>
                  <MenuItem value="PENDAPATAN">PENDAPATAN</MenuItem>
                  <MenuItem value="HPP">HPP</MenuItem>
                  <MenuItem value="BEBAN">BEBAN</MenuItem>
                </Select>
              </FormControl>
              <FormControl size="small" fullWidth>
                <InputLabel>Saldo Normal</InputLabel>
                <Select
                  label="Saldo Normal"
                  value={String(formState.saldo_normal || 'DEBET')}
                  onChange={(e) => setFormState({ ...formState, saldo_normal: e.target.value })}
                >
                  <MenuItem value="DEBET">DEBET</MenuItem>
                  <MenuItem value="KREDIT">KREDIT</MenuItem>
                </Select>
              </FormControl>
            </div>
          )}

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
