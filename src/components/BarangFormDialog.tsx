import { zodResolver } from '@hookform/resolvers/zod';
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
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Switch,
  TextField,
  Tooltip,
} from '@mui/material';
import { Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { BARANG_KUSTOM_JSON_KEYS } from '../../shared/barangCustomFields.ts';
import { apiFetch } from '../lib/api.ts';
import { hasModuleAccess, useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, MasterBootstrap, SupplierItem } from '../types/master.ts';

const unitSchema = z.object({
  satuan_id: z.number().int().positive('Pilih satuan'),
  faktor_konversi: z.number().positive('Konversi > 0'),
  barcode_satuan: z.string(),
  harga_jual_level: z.number().min(0),
  is_default_jual: z.boolean(),
  is_default_beli: z.boolean(),
});

const schema = z.object({
  kode: z.string().trim().min(1, 'Kode barang wajib diisi').max(50),
  barcode: z.string().max(80),
  nama: z.string().trim().min(1, 'Nama barang wajib diisi').max(200),
  kategori_id: z.number().int().nullable(),
  satuan_dasar_id: z.number().int().positive('Satuan dasar wajib dipilih'),
  gudang_default_id: z.number().int().nullable(),
  supplier_id: z.number().int().nullable(),
  harga_beli: z.number().min(0, 'Harga beli >= 0').nullable(),
  hpp_terakhir: z.number().min(0, 'HPP >= 0').nullable(),
  harga_jual: z.number().min(0, 'Harga jual >= 0'),
  harga_grosir: z.number().min(0, 'Harga grosir >= 0'),
  stok_awal: z.number(),
  gudang_saldo_awal_id: z.number().int().nullable(),
  stok_minimum: z.number().min(0),
  boleh_minus: z.boolean(),
  merek: z.string().max(120),
  deskripsi: z.string(),
  catatan: z.string(),
  info_tambahan: z.string(),
  kustom_json: z.record(z.string(), z.string().max(1000)),
  aktif: z.boolean(),
  satuan_list: z.array(unitSchema),
});

type FormValues = z.infer<typeof schema>;

interface BarangFormDialogProps {
  open: boolean;
  editing: BarangItem | null;
  bootstrap: MasterBootstrap;
  onClose: () => void;
  onSaved: (item: BarangItem) => void;
}

export function BarangFormDialog({
  open,
  editing,
  bootstrap,
  onClose,
  onSaved,
}: BarangFormDialogProps) {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangFieldsConfig = useAppStore((s) => s.barangFieldsConfig);
  const canViewModalCost = hasModuleAccess(user, 'LIHAT_HARGA_MODAL', 'bisa_lihat');
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recommendedKode, setRecommendedKode] = useState<string>('');

  const defaultSatuanId = bootstrap.satuan[0]?.id ?? 1;
  const defaultGudangId = bootstrap.gudang[0]?.id ?? null;

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      kode: '',
      barcode: '',
      nama: '',
      kategori_id: bootstrap.kategori[0]?.id ?? null,
      satuan_dasar_id: defaultSatuanId,
      gudang_default_id: defaultGudangId,
      supplier_id: null,
      harga_beli: 0,
      hpp_terakhir: 0,
      harga_jual: 0,
      harga_grosir: 0,
      stok_awal: 0,
      gudang_saldo_awal_id: defaultGudangId,
      stok_minimum: 5,
      boleh_minus: false,
      merek: '',
      deskripsi: '',
      catatan: '',
      info_tambahan: '',
      kustom_json: {},
      aktif: true,
      satuan_list: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'satuan_list',
  });

  const baseUnitId = watch('satuan_dasar_id');
  const hargaJualWatch = watch('harga_jual');
  const hargaBeliWatch = watch('harga_beli');

  useEffect(() => {
    if (!open) return;
    apiFetch<{ items: SupplierItem[] }>('/api/master/supplier')
      .then((res) => setSuppliers(res.items.filter((s) => s.aktif)))
      .catch(() => setSuppliers([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (editing) {
      reset({
        kode: editing.kode,
        barcode: editing.barcode || '',
        nama: editing.nama,
        kategori_id: editing.kategori_id,
        satuan_dasar_id: editing.satuan_dasar_id,
        gudang_default_id: editing.gudang_default_id,
        supplier_id: editing.supplier_id ?? null,
        harga_beli: editing.harga_beli ?? 0,
        hpp_terakhir: editing.hpp_terakhir ?? 0,
        harga_jual: editing.harga_jual,
        harga_grosir: editing.harga_grosir,
        stok_awal: editing.stok_awal,
        gudang_saldo_awal_id: editing.gudang_saldo_awal_id,
        stok_minimum: editing.stok_minimum,
        boleh_minus: editing.boleh_minus,
        merek: editing.merek || '',
        deskripsi: editing.deskripsi || '',
        catatan: editing.catatan || '',
        info_tambahan: editing.info_tambahan || '',
        kustom_json: {
          kustom_1: editing.kustom_json?.kustom_1 || '',
          kustom_2: editing.kustom_json?.kustom_2 || '',
          kustom_3: editing.kustom_json?.kustom_3 || '',
          kustom_4: editing.kustom_json?.kustom_4 || '',
        },
        aktif: editing.aktif,
        satuan_list: editing.satuan_list.map((s) => ({
          satuan_id: s.satuan_id,
          faktor_konversi: s.faktor_konversi,
          barcode_satuan: s.barcode_satuan || '',
          harga_jual_level: s.harga_jual_level,
          is_default_jual: s.is_default_jual,
          is_default_beli: s.is_default_beli,
        })),
      });
      setRecommendedKode('');
    } else {
      reset({
        kode: '',
        barcode: '',
        nama: '',
        kategori_id: bootstrap.kategori[0]?.id ?? null,
        satuan_dasar_id: defaultSatuanId,
        gudang_default_id: defaultGudangId,
        supplier_id: null,
        harga_beli: 0,
        hpp_terakhir: 0,
        harga_jual: 0,
        harga_grosir: 0,
        stok_awal: 0,
        gudang_saldo_awal_id: defaultGudangId,
        stok_minimum: 5,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {
          kustom_1: '',
          kustom_2: '',
          kustom_3: '',
          kustom_4: '',
        },
        aktif: true,
        satuan_list: [
          {
            satuan_id: defaultSatuanId,
            faktor_konversi: 1,
            barcode_satuan: '',
            harga_jual_level: 0,
            is_default_jual: true,
            is_default_beli: true,
          },
        ],
      });
      apiFetch<{ nextKode: string }>('/api/master/barang/next-kode')
        .then((res) => {
          if (res.nextKode) {
            setRecommendedKode(res.nextKode);
            setValue('kode', res.nextKode, { shouldDirty: false });
          }
        })
        .catch(() => undefined);
    }
  }, [open, editing, bootstrap, defaultSatuanId, defaultGudangId, reset, setValue]);

  const onSubmit = async (values: FormValues) => {
    setErrorMsg(null);
    try {
      const cleanedKustom: Record<string, string> = {};
      for (const k of BARANG_KUSTOM_JSON_KEYS) {
        const val = (values.kustom_json?.[k] || '').trim();
        if (val) cleanedKustom[k] = val;
      }
      const payload = {
        ...values,
        merek: (values.merek || '').trim(),
        kustom_json: cleanedKustom,
        harga_beli: canViewModalCost ? (values.harga_beli ?? 0) : null,
        hpp_terakhir: canViewModalCost
          ? Number(values.hpp_terakhir || 0) > 0
            ? Number(values.hpp_terakhir)
            : (values.harga_beli ?? 0)
          : null,
      };
      const saved = editing
        ? await apiFetch<BarangItem>(`/api/master/barang/${editing.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiFetch<BarangItem>('/api/master/barang', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      showSnackbar(
        editing ? `Barang "${saved.nama}" diperbarui.` : `Barang "${saved.nama}" ditambahkan.`,
        'success'
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data barang.');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-3">
        <span className="font-display font-bold text-lg">
          {editing ? `Edit Barang · ${editing.kode}` : 'Tambah Barang Baru'}
        </span>
        <IconButton onClick={onClose} size="small" aria-label="Tutup dialog">
          <X className="w-4 h-4" />
        </IconButton>
      </DialogTitle>

      <DialogContent className="pt-4">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 pt-2">
          {errorMsg && <Alert severity="error">{errorMsg}</Alert>}

          {/* Identitas Barang */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <TextField
              label="Kode Barang *"
              size="small"
              fullWidth
              {...register('kode')}
              error={Boolean(errors.kode)}
              helperText={
                errors.kode?.message ||
                (editing
                  ? 'Tetap dapat diubah meskipun barang sudah pernah terjual.'
                  : recommendedKode
                    ? `Urutan otomatis berikutnya: ${recommendedKode} (boleh dilompati, mis. 000100)`
                    : 'Kode unik barang')
              }
              slotProps={{
                input: !editing
                  ? {
                      endAdornment: (
                        <InputAdornment position="end">
                          <Tooltip title="Isi ulang nomor urut otomatis berikutnya">
                            <IconButton
                              size="small"
                              aria-label="Isi nomor urut otomatis"
                              onClick={async () => {
                                try {
                                  const res = await apiFetch<{ nextKode: string }>('/api/master/barang/next-kode');
                                  if (res.nextKode) {
                                    setRecommendedKode(res.nextKode);
                                    setValue('kode', res.nextKode, { shouldDirty: true });
                                  }
                                } catch {
                                  if (recommendedKode) setValue('kode', recommendedKode);
                                }
                              }}
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </IconButton>
                          </Tooltip>
                        </InputAdornment>
                      ),
                    }
                  : undefined,
              }}
            />
            <TextField
              label="Barcode"
              size="small"
              fullWidth
              {...register('barcode')}
            />
            <Controller
              name="kategori_id"
              control={control}
              render={({ field }) => (
                <FormControl size="small" fullWidth>
                  <InputLabel>Kategori</InputLabel>
                  <Select
                    label="Kategori"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : null)}
                  >
                    <MenuItem value="">- Tanpa Kategori -</MenuItem>
                    {bootstrap.kategori.filter((k) => k.aktif).map((k) => (
                      <MenuItem key={k.id} value={k.id}>{k.nama}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className={barangFieldsConfig.tampilkan_merek ? 'sm:col-span-6' : 'sm:col-span-8'}>
              <TextField
                label="Nama Barang *"
                size="small"
                fullWidth
                {...register('nama')}
                error={Boolean(errors.nama)}
                helperText={errors.nama?.message}
              />
            </div>
            {barangFieldsConfig.tampilkan_merek && (
              <div className="sm:col-span-3">
                <TextField
                  label={`${barangFieldsConfig.label_merek} (Opsional)`}
                  placeholder="Kosongkan jika belum jelas"
                  size="small"
                  fullWidth
                  {...register('merek')}
                />
              </div>
            )}
            <div className={barangFieldsConfig.tampilkan_merek ? 'sm:col-span-3' : 'sm:col-span-4'}>
              <Controller
                name="satuan_dasar_id"
                control={control}
                render={({ field }) => (
                  <FormControl size="small" fullWidth>
                    <InputLabel>Satuan Dasar *</InputLabel>
                    <Select
                      label="Satuan Dasar *"
                      value={field.value}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                    >
                      {bootstrap.satuan.filter((s) => s.aktif).map((s) => (
                        <MenuItem key={s.id} value={s.id}>{s.kode} — {s.nama}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}
              />
            </div>
          </div>

          {/* Harga & Stok */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {canViewModalCost || !kodeModalConfig.aktif ? (
              <>
                <TextField
                  label="Harga Beli (Rp)"
                  type="number"
                  size="small"
                  fullWidth
                  {...register('harga_beli', { valueAsNumber: true })}
                  error={Boolean(errors.harga_beli)}
                  helperText={
                    kodeModalConfig.aktif
                      ? `Kode Modal: ${encodeKodeModal(Number(hargaBeliWatch || 0), kodeModalConfig)}`
                      : errors.harga_beli?.message
                  }
                />
                <TextField
                  label="HPP Terakhir (Rp)"
                  type="number"
                  size="small"
                  fullWidth
                  {...register('hpp_terakhir', { valueAsNumber: true })}
                />
              </>
            ) : (
              <>
                <TextField
                  label="Kode Modal"
                  size="small"
                  fullWidth
                  disabled
                  value={editing?.kode_modal || 'TERLINDUNGI'}
                  helperText="Angka asli memerlukan hak Lihat Harga Modal"
                />
                <TextField
                  label="Kode HPP"
                  size="small"
                  fullWidth
                  disabled
                  value={editing?.kode_hpp || 'TERLINDUNGI'}
                />
              </>
            )}
            <TextField
              label="Harga Jual Sah (Rp)"
              type="number"
              size="small"
              fullWidth
              {...register('harga_jual', { valueAsNumber: true })}
              error={Boolean(errors.harga_jual)}
              helperText={errors.harga_jual?.message}
            />
            <TextField
              label="Harga Grosir (Rp)"
              type="number"
              size="small"
              fullWidth
              {...register('harga_grosir', { valueAsNumber: true })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Controller
              name="supplier_id"
              control={control}
              render={({ field }) => (
                <FormControl size="small" fullWidth>
                  <InputLabel>Supplier Utama</InputLabel>
                  <Select
                    label="Supplier Utama"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : null)}
                  >
                    <MenuItem value="">- Tanpa Supplier -</MenuItem>
                    {suppliers.map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.kode} — {s.nama}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            />
            <div />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Controller
              name="gudang_default_id"
              control={control}
              render={({ field }) => (
                <FormControl size="small" fullWidth>
                  <InputLabel>Gudang Default</InputLabel>
                  <Select
                    label="Gudang Default"
                    value={field.value ?? ''}
                    onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : null)}
                  >
                    {bootstrap.gudang.filter((g) => g.aktif).map((g) => (
                      <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            />
            <TextField
              label="Stok Minimum"
              type="number"
              size="small"
              fullWidth
              {...register('stok_minimum', { valueAsNumber: true })}
            />
            {!editing ? (
              <TextField
                label="Stok Awal"
                type="number"
                size="small"
                fullWidth
                {...register('stok_awal', { valueAsNumber: true })}
                helperText="Otomatis masuk ke Kartu Stok"
              />
            ) : (
              <div className="flex items-center px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Stok saat ini:&nbsp;</span>
                <span className="font-tabular font-bold text-slate-900 dark:text-slate-100">
                  {editing.stok_total} {editing.satuan_kode}
                </span>
              </div>
            )}
          </div>

          {/* Multi-Satuan Section */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                  Multi-Satuan &amp; Faktor Konversi
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  1 satuan konversi = faktor × satuan dasar. Stok selalu disimpan dalam satuan dasar.
                </div>
              </div>
              <Button
                size="small"
                variant="outlined"
                startIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  append({
                    satuan_id: bootstrap.satuan[0]?.id ?? baseUnitId,
                    faktor_konversi: 12,
                    barcode_satuan: '',
                    harga_jual_level: hargaJualWatch * 12,
                    is_default_jual: false,
                    is_default_beli: false,
                  })
                }
              >
                Tambah Satuan
              </Button>
            </div>

            {fields.length > 0 && (
              <div className="space-y-2">
                {fields.map((f, index) => (
                  <div
                    key={f.id}
                    className="grid grid-cols-12 gap-2 items-center bg-white dark:bg-[#111827] p-2.5 rounded-lg border border-slate-200/70 dark:border-slate-800"
                  >
                    <div className="col-span-4 sm:col-span-3">
                      <Controller
                        name={`satuan_list.${index}.satuan_id`}
                        control={control}
                        render={({ field }) => (
                          <FormControl size="small" fullWidth>
                            <InputLabel>Satuan</InputLabel>
                            <Select
                              label="Satuan"
                              value={field.value}
                              onChange={(e) => field.onChange(Number(e.target.value))}
                            >
                              {bootstrap.satuan.filter((s) => s.aktif).map((s) => (
                                <MenuItem key={s.id} value={s.id}>{s.kode}</MenuItem>
                              ))}
                            </Select>
                          </FormControl>
                        )}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <TextField
                        label="Konversi"
                        type="number"
                        size="small"
                        fullWidth
                        {...register(`satuan_list.${index}.faktor_konversi`, { valueAsNumber: true })}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-3">
                      <TextField
                        label="Harga Jual"
                        type="number"
                        size="small"
                        fullWidth
                        {...register(`satuan_list.${index}.harga_jual_level`, { valueAsNumber: true })}
                      />
                    </div>
                    <div className="col-span-9 sm:col-span-3 flex items-center gap-1 text-xs">
                      <Controller
                        name={`satuan_list.${index}.is_default_jual`}
                        control={control}
                        render={({ field }) => (
                          <FormControlLabel
                            control={<Checkbox size="small" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                            label="Jual"
                            sx={{ mr: 0.5 }}
                          />
                        )}
                      />
                      <Controller
                        name={`satuan_list.${index}.is_default_beli`}
                        control={control}
                        render={({ field }) => (
                          <FormControlLabel
                            control={<Checkbox size="small" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                            label="Beli"
                            sx={{ mr: 0 }}
                          />
                        )}
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-1 flex justify-end">
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => remove(index)}
                        disabled={fields.length <= 1}
                        aria-label="Hapus satuan"
                      >
                        <Trash2 className="w-4 h-4" />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {barangFieldsConfig.fields.some((f) => f.aktif) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {barangFieldsConfig.fields
                .filter((f) => f.aktif)
                .map((f) => {
                  if (f.key === 'deskripsi' || f.key === 'catatan' || f.key === 'info_tambahan') {
                    return (
                      <TextField
                        key={f.key}
                        label={f.label}
                        placeholder={f.placeholder || undefined}
                        size="small"
                        fullWidth
                        {...register(f.key)}
                      />
                    );
                  }
                  const kustomKey = f.key as 'kustom_1' | 'kustom_2' | 'kustom_3' | 'kustom_4';
                  return (
                    <Controller
                      key={f.key}
                      name={`kustom_json.${kustomKey}`}
                      control={control}
                      render={({ field }) => (
                        <TextField
                          label={f.label}
                          placeholder={f.placeholder || undefined}
                          size="small"
                          fullWidth
                          value={field.value ?? ''}
                          onChange={(e) => field.onChange(e.target.value)}
                        />
                      )}
                    />
                  );
                })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <div className="flex items-center gap-4">
              <Controller
                name="boleh_minus"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label="Boleh Stok Minus"
                  />
                )}
              />
              <Controller
                name="aktif"
                control={control}
                render={({ field }) => (
                  <FormControlLabel
                    control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />}
                    label="Aktif"
                  />
                )}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outlined" onClick={onClose} disabled={isSubmitting}>
                Batal
              </Button>
              <Button type="submit" variant="contained" disabled={isSubmitting}>
                {isSubmitting ? 'Menyimpan...' : 'Simpan Barang'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
