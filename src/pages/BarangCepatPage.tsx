import {
  Alert,
  Autocomplete,
  Button,
  Collapse,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Snackbar,
  Switch,
  TextField,
} from '@mui/material';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  encodeKodeModal,
  isValidSupplierKode,
  normalizeSupplierKode,
} from '../../shared/kodeModal.ts';
import { apiFetch } from '../lib/api.ts';
import { formatAngka, formatRupiah } from '../lib/format.ts';
import { resolveGridKeyCommand, type CellPos } from '../lib/gridNavigation.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, MasterBootstrap, SupplierItem } from '../types/master.ts';

interface BarangCepatRowDraft {
  uid: string;
  nama: string;
  harga_modal_raw: string;
  stok_raw: string;
  kode_supplier: string;
  supplier_nama_baru: string;
  barcode?: string;
}

interface SessionCreatedEntry {
  item: BarangItem;
  stok_awal_input: number | null;
  harga_modal_input: number;
}

interface BatchResponse {
  items: BarangItem[];
  createdSuppliers: SupplierItem[];
}

interface SingleResponse {
  item: BarangItem;
  createdSuppliers: SupplierItem[];
}

function makeEmptyGridRow(): BarangCepatRowDraft {
  return {
    uid: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    nama: '',
    harga_modal_raw: '',
    stok_raw: '',
    kode_supplier: '',
    supplier_nama_baru: '',
    barcode: '',
  };
}

function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/[^\d]/g, '');
  return cleaned ? Number(cleaned) : 0;
}

function parseOptionalStock(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function calcPreviewHargaJual(hargaModal: number, marginPercent: number, pembulatan: number): number {
  const raw = hargaModal * (1 + marginPercent / 100);
  if (raw <= 0) return 0;
  if (pembulatan > 0) return Math.round(raw / pembulatan) * pembulatan;
  return Math.round(raw);
}

// ============================================================================
// QUICK MODAL (digunakan dari "+ Tambah barang baru" / Penawaran Otomatis di Grid Transaksi)
// ============================================================================
export function BarangCepatQuickModal({
  open,
  initialNama = '',
  initialBarcode = '',
  autoOfferQuery = '',
  onClose,
  onCreated,
}: {
  open: boolean;
  initialNama?: string;
  initialBarcode?: string;
  autoOfferQuery?: string;
  onClose: () => void;
  onCreated: (item: BarangItem) => void;
}) {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangCepatConfig = useAppStore((s) => s.barangCepatConfig);
  const barangKodeConfig = useAppStore((s) => s.barangKodeConfig);

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [nama, setNama] = useState(initialNama);
  const [modalRaw, setModalRaw] = useState('');
  const [stokRaw, setStokRaw] = useState('');
  const [kodeSupplier, setKodeSupplier] = useState('');
  const [supplierNamaBaru, setSupplierNamaBaru] = useState('');
  const [barcode, setBarcode] = useState(initialBarcode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const namaInputRef = useRef<HTMLInputElement | null>(null);
  const modalInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNama(initialNama);
    setBarcode(initialBarcode);
    setModalRaw('');
    setStokRaw('');
    setKodeSupplier('');
    setSupplierNamaBaru('');
    setError(null);
    apiFetch<{ items: SupplierItem[] }>('/api/master/supplier')
      .then((res) => setSuppliers(res.items.filter((s) => s.aktif)))
      .catch(() => setSuppliers([]));
    const timer = window.setTimeout(() => {
      if (initialNama.trim() && !initialBarcode.trim()) {
        modalInputRef.current?.focus();
      } else {
        namaInputRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, initialNama, initialBarcode]);

  const hargaModalNum = parseNumericInput(modalRaw);
  const normalizedSup = normalizeSupplierKode(kodeSupplier);
  const matchedSup = suppliers.find((s) => s.kode.toUpperCase() === normalizedSup);
  const needNewSupplier =
    Boolean(normalizedSup) && isValidSupplierKode(normalizedSup) && !matchedSup;

  const handleSave = async () => {
    setError(null);
    if (!nama.trim()) {
      setError('Nama barang wajib diisi.');
      namaInputRef.current?.focus();
      return;
    }
    if (normalizedSup && !isValidSupplierKode(normalizedSup)) {
      setError('Kode supplier harus 3–4 huruf besar (A–Z) atau kosongkan.');
      return;
    }
    if (needNewSupplier && !supplierNamaBaru.trim()) {
      setError(`Isi nama supplier baru untuk kode ${normalizedSup}.`);
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<SingleResponse>('/api/master/barang-cepat', {
        method: 'POST',
        body: JSON.stringify({
          item: {
            nama: nama.trim(),
            harga_modal: hargaModalNum,
            stok: parseOptionalStock(stokRaw),
            kode_supplier: normalizedSup || null,
            supplier_nama_baru: needNewSupplier ? supplierNamaBaru.trim() : null,
            barcode: barcode.trim() || undefined,
          },
          defaults: {
            pakai_awalan: barangKodeConfig.pakai_awalan,
            prefix_kode: barangKodeConfig.pakai_awalan ? barangKodeConfig.awalan_kode : '',
            margin_default: barangCepatConfig.margin_default,
            pembulatan: barangCepatConfig.pembulatan,
          },
        }),
      });
      showSnackbar(`Barang "${res.item.nama}" ditambahkan ke transaksi.`, 'success');
      onCreated(res.item);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan barang.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
        <span className="font-display font-bold flex items-center gap-2 text-base">
          <Zap className="w-4 h-4 text-[#1565C0]" />
          Tambah Barang Cepat
        </span>
        <IconButton size="small" onClick={onClose} aria-label="Tutup">
          <X className="w-4 h-4" />
        </IconButton>
      </DialogTitle>
      <DialogContent className="pt-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          className="space-y-4"
        >
          {autoOfferQuery && (
            <Alert severity="info" className="text-xs">
              Barang <strong>"{autoOfferQuery}"</strong> belum ada di master. Lengkapi data di bawah untuk langsung memasukkannya ke transaksi.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="1. Nama Barang *"
            fullWidth
            inputRef={namaInputRef}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            sx={{ '& .MuiInputBase-root': { minHeight: 52 } }}
          />

          <div>
            <TextField
              label="2. Harga Modal (Rp) *"
              fullWidth
              inputRef={modalInputRef}
              value={modalRaw ? formatAngka(hargaModalNum) : ''}
              onChange={(e) => setModalRaw(e.target.value.replace(/[^\d]/g, ''))}
              slotProps={{
                htmlInput: { inputMode: 'numeric' },
                input: {
                  startAdornment: <InputAdornment position="start">Rp</InputAdornment>,
                },
              }}
              sx={{ '& .MuiInputBase-root': { minHeight: 52 } }}
            />
            {kodeModalConfig.aktif && (
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Kode Modal: <strong className="font-mono text-[#1565C0] dark:text-blue-300">{encodeKodeModal(hargaModalNum, kodeModalConfig)}</strong></span>
                <span className="font-tabular">
                  Est. Jual: {formatRupiah(calcPreviewHargaJual(hargaModalNum, barangCepatConfig.margin_default, barangCepatConfig.pembulatan))}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <TextField
              label="3. Stok Awal (opsional)"
              fullWidth
              value={stokRaw}
              onChange={(e) => setStokRaw(e.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              sx={{ '& .MuiInputBase-root': { minHeight: 52 } }}
            />
            <TextField
              label="Barcode (opsional)"
              fullWidth
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              sx={{ '& .MuiInputBase-root': { minHeight: 52 } }}
            />
          </div>

          <Autocomplete
            freeSolo
            options={suppliers}
            getOptionLabel={(opt) => (typeof opt === 'string' ? opt : `${opt.kode} — ${opt.nama}`)}
            inputValue={kodeSupplier}
            onInputChange={(_, val) => setKodeSupplier(normalizeSupplierKode(val.split('—')[0]))}
            onChange={(_, val) => {
              if (val && typeof val !== 'string') {
                setKodeSupplier(normalizeSupplierKode(val.kode));
              }
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label="4. Kode Supplier (3–4 huruf, opsional)"
                placeholder="Mis. ABC atau MAJU"
                slotProps={{
                  ...params.slotProps,
                  htmlInput: { ...params.slotProps.htmlInput, maxLength: 4 },
                }}
              />
            )}
          />

          {matchedSup && (
            <div className="text-xs text-emerald-700 dark:text-emerald-400">
              Supplier ditemukan: <strong>{matchedSup.kode}</strong> — {matchedSup.nama}
            </div>
          )}

          {needNewSupplier && (
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2">
              <div className="text-xs font-semibold text-[#1565C0] dark:text-blue-300">
                Buat supplier baru dengan kode {normalizedSup}
              </div>
              <TextField
                label="Nama Supplier Baru *"
                size="small"
                fullWidth
                value={supplierNamaBaru}
                onChange={(e) => setSupplierNamaBaru(e.target.value)}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outlined" onClick={onClose} disabled={saving}>
              Batal (Esc)
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan & Gunakan (Enter)'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// HALAMAN UTAMA BARANG CEPAT
// ============================================================================
export function BarangCepatPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangCepatConfig = useAppStore((s) => s.barangCepatConfig);
  const barangKodeConfig = useAppStore((s) => s.barangKodeConfig);

  const [existingBarang, setExistingBarang] = useState<BarangItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap | null>(null);

  // Quick search & default panel
  const [quickSearch, setQuickSearch] = useState('');
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  const [pakaiAwalan, setPakaiAwalan] = useState(barangKodeConfig.pakai_awalan);
  const [prefixKode, setPrefixKode] = useState(barangKodeConfig.awalan_kode || '');
  const [nextKodePreview, setNextKodePreview] = useState('');
  const [marginDefault, setMarginDefault] = useState(barangCepatConfig.margin_default ?? 20);
  const [pembulatan, setPembulatan] = useState(barangCepatConfig.pembulatan ?? 100);
  const [kategoriId, setKategoriId] = useState<number | null>(null);
  const [satuanId, setSatuanId] = useState<number | null>(null);
  const [gudangId, setGudangId] = useState<number | null>(null);

  // Mobile card form state
  const [nama, setNama] = useState('');
  const [hargaModalRaw, setHargaModalRaw] = useState('');
  const [stokRaw, setStokRaw] = useState('');
  const [kodeSupplier, setKodeSupplier] = useState('');
  const [supplierNamaBaru, setSupplierNamaBaru] = useState('');
  const [barcode, setBarcode] = useState('');
  const [savingMobile, setSavingMobile] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Desktop 4-col Excel grid state
  const [gridRows, setGridRows] = useState<BarangCepatRowDraft[]>([makeEmptyGridRow()]);
  const [activeCell, setActiveCell] = useState<CellPos>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<CellPos | null>(null);
  const [undoStack, setUndoStack] = useState<BarangCepatRowDraft[][]>([]);
  const [savingBatch, setSavingBatch] = useState(false);

  // Session newly-added list + undo snackbar + swipe/quick-edit
  const [sessionList, setSessionList] = useState<SessionCreatedEntry[]>([]);
  const [undoTarget, setUndoTarget] = useState<BarangItem | null>(null);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<number, number>>({});
  const touchStartXRef = useRef<Record<number, number>>({});
  const [editingEntry, setEditingEntry] = useState<SessionCreatedEntry | null>(null);
  const [editNama, setEditNama] = useState('');
  const [editModalRaw, setEditModalRaw] = useState('');
  const [editStokRaw, setEditStokRaw] = useState('');
  const [editSupKode, setEditSupKode] = useState('');
  const [editSupNamaBaru, setEditSupNamaBaru] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const mobileNamaRef = useRef<HTMLInputElement | null>(null);
  const gridInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    setMarginDefault(barangCepatConfig.margin_default ?? 20);
    setPembulatan(barangCepatConfig.pembulatan ?? 100);
  }, [barangCepatConfig]);

  useEffect(() => {
    setPakaiAwalan(barangKodeConfig.pakai_awalan);
    setPrefixKode(barangKodeConfig.awalan_kode || '');
  }, [barangKodeConfig]);

  const loadRefs = useCallback(async () => {
    try {
      const [brgRes, supRes, bootRes] = await Promise.all([
        apiFetch<{ items: BarangItem[] }>('/api/master/barang'),
        apiFetch<{ items: SupplierItem[] }>('/api/master/supplier'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
      ]);
      setExistingBarang(brgRes.items);
      setSuppliers(supRes.items.filter((s) => s.aktif));
      setBootstrap(bootRes);
      const umumKat =
        bootRes.kategori.find((k) => k.nama.toLowerCase() === 'umum') || bootRes.kategori[0];
      const pcsSat =
        bootRes.satuan.find((s) => s.kode.toUpperCase() === 'PCS') || bootRes.satuan[0];
      const defGud = bootRes.gudang[0];
      setKategoriId((prev) => prev ?? umumKat?.id ?? null);
      setSatuanId((prev) => prev ?? pcsSat?.id ?? null);
      setGudangId((prev) => prev ?? defGud?.id ?? null);
    } catch {
      // ignore initial load error, surfaced on action if needed
    }
  }, []);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const mobileHargaModalNum = parseNumericInput(hargaModalRaw);
  const mobileEstHargaJual = calcPreviewHargaJual(mobileHargaModalNum, marginDefault, pembulatan);
  const normalizedMobileSup = normalizeSupplierKode(kodeSupplier);
  const matchedMobileSup = suppliers.find((s) => s.kode.toUpperCase() === normalizedMobileSup);
  const needNewMobileSup =
    Boolean(normalizedMobileSup) &&
    isValidSupplierKode(normalizedMobileSup) &&
    !matchedMobileSup;

  // Duplicate name warnings & top quick search
  const duplicateMatches = useMemo(() => {
    const q = nama.trim().toLowerCase();
    if (q.length < 2) return [];
    return existingBarang
      .filter((b) => b.nama.toLowerCase().includes(q))
      .slice(0, 3);
  }, [nama, existingBarang]);

  const searchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    return existingBarang
      .filter(
        (b) =>
          b.nama.toLowerCase().includes(q) ||
          b.kode.toLowerCase().includes(q) ||
          (b.barcode || '').toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [quickSearch, existingBarang]);

  const sessionSummary = useMemo(() => {
    const count = sessionList.length;
    const totalNilaiStok = sessionList.reduce(
      (acc, entry) => acc + Number(entry.stok_awal_input || 0) * entry.harga_modal_input,
      0
    );
    return { count, totalNilaiStok };
  }, [sessionList]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set('pakai_awalan', pakaiAwalan ? 'true' : 'false');
    if (pakaiAwalan) params.set('prefix_kode', prefixKode);
    apiFetch<{ nextKode: string }>(`/api/master/barang/next-kode?${params.toString()}`)
      .then((res) => {
        if (active) setNextKodePreview(res.nextKode || '');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [existingBarang.length, pakaiAwalan, prefixKode]);

  const defaultsPayload = useMemo(
    () => ({
      pakai_awalan: pakaiAwalan,
      prefix_kode: pakaiAwalan ? prefixKode : '',
      margin_default: marginDefault,
      pembulatan,
      gudang_id: gudangId,
      kategori_id: kategoriId,
      satuan_id: satuanId,
    }),
    [pakaiAwalan, prefixKode, marginDefault, pembulatan, gudangId, kategoriId, satuanId]
  );

  const resetMobileForm = () => {
    setNama('');
    setHargaModalRaw('');
    setStokRaw('');
    setKodeSupplier('');
    setSupplierNamaBaru('');
    setBarcode('');
  };

  const handleSaveMobile = async (keepAdding: boolean) => {
    if (!nama.trim()) {
      showSnackbar('Nama barang wajib diisi.', 'warning');
      mobileNamaRef.current?.focus();
      return;
    }
    if (normalizedMobileSup && !isValidSupplierKode(normalizedMobileSup)) {
      showSnackbar('Kode supplier harus tepat 3–4 huruf besar (A–Z) atau kosongkan.', 'error');
      return;
    }
    if (needNewMobileSup && !supplierNamaBaru.trim()) {
      showSnackbar(`Isi nama supplier baru untuk kode ${normalizedMobileSup}.`, 'warning');
      return;
    }

    setSavingMobile(true);
    try {
      const stokVal = parseOptionalStock(stokRaw);
      const res = await apiFetch<SingleResponse>('/api/master/barang-cepat', {
        method: 'POST',
        body: JSON.stringify({
          item: {
            nama: nama.trim(),
            harga_modal: mobileHargaModalNum,
            stok: stokVal,
            kode_supplier: normalizedMobileSup || null,
            supplier_nama_baru: needNewMobileSup ? supplierNamaBaru.trim() : null,
            barcode: barcode.trim() || undefined,
          },
          defaults: defaultsPayload,
        }),
      });
      if (res.createdSuppliers.length > 0) {
        setSuppliers((prev) => [...prev, ...res.createdSuppliers]);
      }
      setExistingBarang((prev) => [res.item, ...prev]);
      setSessionList((prev) => [
        { item: res.item, stok_awal_input: stokVal, harga_modal_input: mobileHargaModalNum },
        ...prev,
      ]);
      setUndoTarget(res.item);
      resetMobileForm();
      if (keepAdding) {
        window.setTimeout(() => mobileNamaRef.current?.focus(), 60);
      } else {
        showSnackbar(`"${res.item.nama}" tersimpan.`, 'success');
      }
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan barang.', 'error');
    } finally {
      setSavingMobile(false);
    }
  };

  const handleUndoCreated = async (target: BarangItem) => {
    try {
      await apiFetch(`/api/master/barang-cepat/${target.id}`, { method: 'DELETE' });
      setSessionList((prev) => prev.filter((s) => s.item.id !== target.id));
      setExistingBarang((prev) => prev.filter((b) => b.id !== target.id));
      if (undoTarget?.id === target.id) setUndoTarget(null);
      showSnackbar(`"${target.nama}" berhasil diurungkan & dihapus.`, 'info');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengurungkan input.', 'error');
    }
  };

  const openSessionEdit = (entry: SessionCreatedEntry) => {
    setEditingEntry(entry);
    setEditNama(entry.item.nama);
    setEditModalRaw(String(entry.harga_modal_input || entry.item.harga_beli || 0));
    setEditStokRaw(entry.stok_awal_input === null ? '' : String(entry.stok_awal_input));
    setEditSupKode(entry.item.supplier_kode || '');
    setEditSupNamaBaru('');
    setSwipeOffsets((prev) => ({ ...prev, [entry.item.id]: 0 }));
  };

  const handleSaveSessionEdit = async () => {
    if (!editingEntry) return;
    const supKode = normalizeSupplierKode(editSupKode);
    if (supKode && !isValidSupplierKode(supKode)) {
      showSnackbar('Kode supplier harus 3–4 huruf besar (A–Z) atau kosong.', 'error');
      return;
    }
    const supExists = suppliers.some((s) => s.kode.toUpperCase() === supKode);
    if (supKode && !supExists && !editSupNamaBaru.trim()) {
      showSnackbar(`Isi nama supplier baru untuk kode ${supKode}.`, 'warning');
      return;
    }
    setSavingEdit(true);
    try {
      const parsedStok = parseOptionalStock(editStokRaw);
      const parsedModal = parseNumericInput(editModalRaw);
      const res = await apiFetch<SingleResponse>(`/api/master/barang-cepat/${editingEntry.item.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          item: {
            nama: editNama.trim(),
            harga_modal: parsedModal,
            stok: parsedStok,
            kode_supplier: supKode || null,
            supplier_nama_baru: !supExists && supKode ? editSupNamaBaru.trim() : null,
          },
          defaults: {
            prefix_kode: prefixKode,
            margin_default: marginDefault,
            pembulatan,
            gudang_id: gudangId,
            kategori_id: kategoriId,
            satuan_id: satuanId,
          },
        }),
      });
      if (res.createdSuppliers.length > 0) {
        setSuppliers((prev) => [...prev, ...res.createdSuppliers]);
      }
      setExistingBarang((prev) => prev.map((b) => (b.id === res.item.id ? res.item : b)));
      setSessionList((prev) =>
        prev.map((s) =>
          s.item.id === res.item.id
            ? { item: res.item, stok_awal_input: parsedStok, harga_modal_input: parsedModal }
            : s
        )
      );
      setEditingEntry(null);
      showSnackbar(`"${res.item.nama}" diperbarui.`, 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memperbarui barang.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  // Optional barcode scanner using BarcodeDetector when available
  const handleStartBarcodeScan = async () => {
    const win = window as unknown as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (source: unknown) => Promise<Array<{ rawValue: string }>> } };
    if (!win.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
      showSnackbar('Pemindai kamera tidak didukung di browser ini. Ketik atau scan barcode ke kolom Barcode.', 'info');
      setScannerOpen(true);
      return;
    }
    setScannerOpen(true);
  };

  // Desktop 4-column Excel grid helpers
  const focusGridCell = (pos: CellPos, enterEdit = false) => {
    setActiveCell(pos);
    setEditingCell(enterEdit ? pos : null);
    const key = `${pos.row}:${pos.col}`;
    window.setTimeout(() => {
      const el = gridInputRefs.current[key];
      if (el) {
        el.focus();
        if (enterEdit) el.select();
      }
    }, 10);
  };

  const handleDesktopKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const isEditing = editingCell?.row === row && editingCell?.col === col;
    const input = e.currentTarget;
    const caretAtStart = (input.selectionStart ?? 0) === 0;
    const caretAtEnd = (input.selectionEnd ?? input.value.length) === input.value.length;

    const cmd = resolveGridKeyCommand({
      key: e.key,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      editing: isEditing,
      autocompleteOpen: false,
      caretAtStart,
      caretAtEnd,
      rowCount: gridRows.length,
      colCount: 4,
      pos: { row, col },
    });

    if (cmd.type === 'NONE') return;
    if (cmd.type === 'FOCUS_SECTION') return; // allow normal form Tab outside transaction grid

    e.preventDefault();
    if (cmd.type === 'INSERT_ROW_BELOW') {
      setUndoStack((prev) => [...prev.slice(-15), gridRows]);
      const next = [...gridRows];
      next.splice(cmd.insertAt, 0, makeEmptyGridRow());
      setGridRows(next);
      focusGridCell({ row: cmd.insertAt, col: 0 }, true);
    } else if (cmd.type === 'DELETE_ROW') {
      setUndoStack((prev) => [...prev.slice(-15), gridRows]);
      const remaining = gridRows.filter((_, i) => i !== cmd.deleteAt);
      const safe = remaining.length > 0 ? remaining : [makeEmptyGridRow()];
      setGridRows(safe);
      focusGridCell({ row: Math.min(cmd.nextFocusRow, safe.length - 1), col }, false);
      showSnackbar('Baris dihapus — tekan Ctrl+Z untuk Urungkan.', 'info');
    } else if (cmd.type === 'UNDO') {
      if (undoStack.length > 0) {
        const last = undoStack[undoStack.length - 1];
        setUndoStack((prev) => prev.slice(0, -1));
        setGridRows(last);
      }
    } else if (cmd.type === 'ENTER_EDIT') {
      focusGridCell({ row, col }, true);
    } else if (cmd.type === 'CANCEL_EDIT') {
      setEditingCell(null);
    } else if (cmd.type === 'MOVE_CELL') {
      focusGridCell(cmd.pos, false);
    } else if (cmd.type === 'COMMIT_AND_NEXT') {
      focusGridCell(cmd.nextPos, true);
    } else if (cmd.type === 'SAVE') {
      handleSaveDesktopBatch();
    }
  };

  const handleDesktopPaste = (e: ReactClipboardEvent<HTMLDivElement>, startRow: number) => {
    const text = e.clipboardData.getData('text');
    if (!text.includes('\t') && !text.includes('\n')) return;
    e.preventDefault();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return;

    setUndoStack((prev) => [...prev.slice(-15), gridRows]);
    const parsedRows: BarangCepatRowDraft[] = lines.map((line) => {
      const cols = line.split('\t').map((c) => c.trim());
      return {
        uid: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        nama: cols[0] || '',
        harga_modal_raw: cols[1] ? cols[1].replace(/[^\d]/g, '') : '',
        stok_raw: cols[2] || '',
        kode_supplier: normalizeSupplierKode(cols[3] || ''),
        supplier_nama_baru: '',
      };
    });

    setGridRows((prev) => {
      const head = prev.slice(0, startRow);
      const tail = prev.slice(startRow + 1);
      return [...head, ...parsedRows, ...tail];
    });
    showSnackbar(`${parsedRows.length} baris ditempel dari clipboard.`, 'info');
  };

  const handleSaveDesktopBatch = async () => {
    const nonEmpty = gridRows.filter((r) => r.nama.trim().length > 0);
    if (nonEmpty.length === 0) {
      showSnackbar('Isi minimal 1 baris Nama Barang untuk disimpan.', 'warning');
      return;
    }
    for (const r of nonEmpty) {
      const supKode = normalizeSupplierKode(r.kode_supplier);
      if (supKode && !isValidSupplierKode(supKode)) {
        showSnackbar(`Baris "${r.nama}": Kode supplier "${supKode}" harus 3–4 huruf besar.`, 'error');
        return;
      }
      if (supKode && !suppliers.find((s) => s.kode === supKode) && !r.supplier_nama_baru.trim()) {
        showSnackbar(
          `Baris "${r.nama}": Kode supplier ${supKode} belum ada. Isi nama supplier baru atau kosongkan.`,
          'warning'
        );
        return;
      }
    }

    setSavingBatch(true);
    try {
      const res = await apiFetch<BatchResponse>('/api/master/barang-cepat/batch', {
        method: 'POST',
        body: JSON.stringify({
          items: nonEmpty.map((r) => ({
            nama: r.nama.trim(),
            harga_modal: parseNumericInput(r.harga_modal_raw),
            stok: parseOptionalStock(r.stok_raw),
            kode_supplier: normalizeSupplierKode(r.kode_supplier) || null,
            supplier_nama_baru: r.supplier_nama_baru.trim() || null,
          })),
          defaults: defaultsPayload,
        }),
      });
      if (res.createdSuppliers.length > 0) {
        setSuppliers((prev) => [...prev, ...res.createdSuppliers]);
      }
      setExistingBarang((prev) => [...res.items, ...prev]);
      const newEntries: SessionCreatedEntry[] = res.items.map((item, idx) => ({
        item,
        stok_awal_input: parseOptionalStock(nonEmpty[idx]?.stok_raw || ''),
        harga_modal_input: parseNumericInput(nonEmpty[idx]?.harga_modal_raw || ''),
      }));
      setSessionList((prev) => [...newEntries.reverse(), ...prev]);
      setGridRows([makeEmptyGridRow()]);
      setActiveCell({ row: 0, col: 0 });
      showSnackbar(`${res.items.length} barang berhasil disimpan!`, 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan batch barang.', 'error');
    } finally {
      setSavingBatch(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Pencarian Cepat */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#1565C0]" />
            Barang Cepat
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Input cepat 4 kolom (Nama, Modal, Stok, Kode Supplier). Harga jual &amp; kode barang dibuat otomatis.
          </p>
        </div>

        <div className="w-full md:w-80 relative">
          <TextField
            size="small"
            fullWidth
            placeholder="Cek barang yang sudah ada..."
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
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
          {searchMatches.length > 0 && (
            <div className="mt-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-2 text-xs space-y-1">
              {searchMatches.map((m) => (
                <div key={m.id} className="flex justify-between gap-2 py-1 px-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span className="truncate font-medium">
                    {m.kode} · {m.nama}
                  </span>
                  <span className="font-tabular text-slate-500 shrink-0">
                    Stok {formatAngka(m.stok_total)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Nilai Default */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setDefaultsOpen((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
        >
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
            <Settings2 className="w-4 h-4 text-[#1565C0]" />
            Nilai Default Otomatis
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              · Kode berikutnya:{' '}
              <strong className="font-mono text-[#1565C0] dark:text-blue-300">
                {nextKodePreview || '000001'}
              </strong>{' '}
              · Margin +{marginDefault}% · Bulatkan Rp {formatAngka(pembulatan)}
            </span>
          </span>
          {defaultsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        <Collapse in={defaultsOpen}>
          <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 items-center">
            <div className="flex items-center">
              <Switch
                size="small"
                checked={pakaiAwalan}
                onChange={(e) => setPakaiAwalan(e.target.checked)}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Awalan Toko
              </span>
            </div>
            <TextField
              label="Awalan Kode"
              size="small"
              disabled={!pakaiAwalan}
              placeholder="Mis. SJ-"
              value={prefixKode}
              onChange={(e) =>
                setPrefixKode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15))
              }
            />
            <TextField
              label="Margin (%)"
              type="number"
              size="small"
              value={marginDefault}
              onChange={(e) => setMarginDefault(Number(e.target.value) || 0)}
            />
            <FormControl size="small">
              <InputLabel>Pembulatan</InputLabel>
              <Select
                label="Pembulatan"
                value={pembulatan}
                onChange={(e) => setPembulatan(Number(e.target.value))}
              >
                <MenuItem value={0}>Tanpa pembulatan</MenuItem>
                <MenuItem value={100}>Rp 100</MenuItem>
                <MenuItem value={500}>Rp 500</MenuItem>
                <MenuItem value={1000}>Rp 1.000</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Kategori</InputLabel>
              <Select
                label="Kategori"
                value={kategoriId ?? ''}
                onChange={(e) => setKategoriId(e.target.value ? Number(e.target.value) : null)}
              >
                {bootstrap?.kategori.map((k) => (
                  <MenuItem key={k.id} value={k.id}>{k.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Satuan</InputLabel>
              <Select
                label="Satuan"
                value={satuanId ?? ''}
                onChange={(e) => setSatuanId(e.target.value ? Number(e.target.value) : null)}
              >
                {bootstrap?.satuan.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.kode} — {s.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Gudang Stok</InputLabel>
              <Select
                label="Gudang Stok"
                value={gudangId ?? ''}
                onChange={(e) => setGudangId(e.target.value ? Number(e.target.value) : null)}
              >
                {bootstrap?.gudang.map((g) => (
                  <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>
        </Collapse>
      </div>

      {/* =================================================================== */}
      {/* TAMPILAN SMARTPHONE (< 768px): Kartu Besar Satu Tangan */}
      {/* =================================================================== */}
      <div className="md:hidden bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-4">
        {duplicateMatches.length > 0 && (
          <Alert severity="warning" className="text-xs">
            Nama mirip sudah ada: {duplicateMatches.map((d) => `${d.nama} (${d.kode})`).join(', ')}. Anda tetap bisa menyimpan bila memang barang berbeda.
          </Alert>
        )}

        <TextField
          inputRef={mobileNamaRef}
          label="1. Nama Barang *"
          fullWidth
          autoFocus
          value={nama}
          onChange={(e) => setNama(e.target.value)}
          sx={{ '& .MuiInputBase-root': { minHeight: 56, fontSize: '1rem' } }}
        />

        <div>
          <TextField
            label="2. Harga Modal (Rp) *"
            fullWidth
            value={hargaModalRaw ? formatAngka(mobileHargaModalNum) : ''}
            onChange={(e) => setHargaModalRaw(e.target.value.replace(/[^\d]/g, ''))}
            slotProps={{
              htmlInput: { inputMode: 'numeric' },
              input: {
                startAdornment: <InputAdornment position="start">Rp</InputAdornment>,
              },
            }}
            sx={{ '& .MuiInputBase-root': { minHeight: 56, fontSize: '1.05rem' } }}
          />
          <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            {kodeModalConfig.aktif ? (
              <span>
                Kode Modal:{' '}
                <strong className="font-mono text-[#1565C0] dark:text-blue-300">
                  {encodeKodeModal(mobileHargaModalNum, kodeModalConfig)}
                </strong>
              </span>
            ) : (
              <span>Otomatis hitung harga jual (+{marginDefault}%)</span>
            )}
            <span className="font-tabular font-semibold">
              Est. Jual {formatRupiah(mobileEstHargaJual)}
            </span>
          </div>
        </div>

        <TextField
          label="3. Stok Awal (boleh kosong)"
          fullWidth
          value={stokRaw}
          onChange={(e) => setStokRaw(e.target.value)}
          helperText="Kosongkan jika stok belum dihitung (tanpa jurnal & kartu stok)."
          slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          sx={{ '& .MuiInputBase-root': { minHeight: 56, fontSize: '1rem' } }}
        />

        <div>
          <Autocomplete
            freeSolo
            options={suppliers}
            getOptionLabel={(opt) => (typeof opt === 'string' ? opt : `${opt.kode} — ${opt.nama}`)}
            inputValue={kodeSupplier}
            onInputChange={(_, val) => setKodeSupplier(normalizeSupplierKode(val.split('—')[0]))}
            onChange={(_, val) => {
              if (val && typeof val !== 'string') {
                setKodeSupplier(normalizeSupplierKode(val.kode));
              }
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label="4. Kode Supplier (3–4 huruf, opsional)"
                placeholder="Mis. ABC / MAJU"
                slotProps={{
                  ...params.slotProps,
                  htmlInput: { ...params.slotProps.htmlInput, maxLength: 4 },
                }}
                sx={{ '& .MuiInputBase-root': { minHeight: 56 } }}
              />
            )}
          />
          {matchedMobileSup && (
            <div className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
              Supplier: <strong>{matchedMobileSup.kode}</strong> — {matchedMobileSup.nama}
            </div>
          )}
          {needNewMobileSup && (
            <div className="mt-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2">
              <div className="text-xs font-semibold text-[#1565C0] dark:text-blue-300">
                Kode {normalizedMobileSup} belum ada — buat supplier baru:
              </div>
              <TextField
                label="Nama Supplier Baru *"
                size="small"
                fullWidth
                value={supplierNamaBaru}
                onChange={(e) => setSupplierNamaBaru(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* Barcode Opsional + Kamera */}
        <div className="flex items-center gap-2">
          <TextField
            label="Barcode (opsional)"
            size="small"
            fullWidth
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
          />
          <IconButton
            onClick={handleStartBarcodeScan}
            aria-label="Pindai barcode"
            sx={{ minWidth: 44, minHeight: 44, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
          >
            <Camera className="w-5 h-5" />
          </IconButton>
        </div>

        {/* Tombol Besar Satu Tangan */}
        <div className="pt-2 space-y-2.5">
          <Button
            variant="contained"
            fullWidth
            size="large"
            onClick={() => handleSaveMobile(true)}
            disabled={savingMobile}
            sx={{ minHeight: 54, fontSize: '0.95rem', fontWeight: 700 }}
          >
            {savingMobile ? 'Menyimpan...' : 'Simpan & Tambah Lagi'}
          </Button>
          <Button
            variant="outlined"
            fullWidth
            size="large"
            onClick={() => handleSaveMobile(false)}
            disabled={savingMobile}
            sx={{ minHeight: 48 }}
          >
            Simpan
          </Button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAMPILAN DESKTOP (>= 768px): Grid Cepat 4 Kolom Ala Excel */}
      {/* =================================================================== */}
      <div
        className="hidden md:block bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden"
        onPaste={(e) => handleDesktopPaste(e, activeCell.row)}
      >
        <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <ClipboardPaste className="w-4 h-4 text-[#1565C0]" />
            <span>Tempel langsung dari Excel (4 kolom: Nama · Harga Modal · Stok · Kode Supplier)</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="small"
              variant="outlined"
              startIcon={<Plus className="w-4 h-4" />}
              onClick={() => {
                setGridRows((prev) => [...prev, makeEmptyGridRow()]);
                focusGridCell({ row: gridRows.length, col: 0 }, true);
              }}
            >
              + Baris
            </Button>
            <Button
              size="small"
              variant="contained"
              onClick={handleSaveDesktopBatch}
              disabled={savingBatch}
              sx={{ minHeight: 38 }}
            >
              {savingBatch ? 'Menyimpan...' : `Simpan Semua (${gridRows.filter((r) => r.nama.trim()).length})`}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-2.5 px-3 w-10 text-center">#</th>
                <th className="py-2.5 px-3 min-w-[240px]">Nama Barang *</th>
                <th className="py-2.5 px-3 w-44 text-right">Harga Modal (Rp) *</th>
                <th className="py-2.5 px-3 w-32 text-right">Stok (opsional)</th>
                <th className="py-2.5 px-3 w-48">Kode Supplier (3–4 huruf)</th>
                <th className="py-2.5 px-3 w-44 text-right">Est. Harga Jual</th>
                <th className="py-2.5 px-3 w-14 text-center">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {gridRows.map((row, rowIdx) => {
                const modalNum = parseNumericInput(row.harga_modal_raw);
                const estJual = calcPreviewHargaJual(modalNum, marginDefault, pembulatan);
                const supKode = normalizeSupplierKode(row.kode_supplier);
                const supInvalid = Boolean(supKode) && !isValidSupplierKode(supKode);
                const supMatched = suppliers.find((s) => s.kode === supKode);
                const supNeedNew = Boolean(supKode) && !supInvalid && !supMatched;
                const isRowActive = activeCell.row === rowIdx;

                const cellHighlight = (colIdx: number) =>
                  activeCell.row === rowIdx && activeCell.col === colIdx
                    ? 'ring-2 ring-[#1565C0] bg-blue-50/40 dark:bg-blue-950/30'
                    : '';

                return (
                  <tr
                    key={row.uid}
                    className={
                      isRowActive
                        ? 'bg-blue-50/35 dark:bg-blue-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="py-2 px-3 text-center text-xs font-tabular text-slate-400">
                      {rowIdx + 1}
                    </td>

                    <td className={`p-1.5 rounded ${cellHighlight(0)}`}>
                      <input
                        ref={(el) => {
                          gridInputRefs.current[`${rowIdx}:0`] = el;
                        }}
                        value={row.nama}
                        onFocus={() => setActiveCell({ row: rowIdx, col: 0 })}
                        onClick={() => {
                          setActiveCell({ row: rowIdx, col: 0 });
                          setEditingCell({ row: rowIdx, col: 0 });
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setGridRows((prev) => prev.map((r, i) => (i === rowIdx ? { ...r, nama: v } : r)));
                        }}
                        onKeyDown={(e) => handleDesktopKeyDown(e, rowIdx, 0)}
                        placeholder="Contoh: Indomie Goreng"
                        className="w-full px-2.5 py-2 text-sm bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
                      />
                    </td>

                    <td className={`p-1.5 rounded ${cellHighlight(1)}`}>
                      <input
                        ref={(el) => {
                          gridInputRefs.current[`${rowIdx}:1`] = el;
                        }}
                        value={row.harga_modal_raw ? formatAngka(modalNum) : ''}
                        onFocus={() => setActiveCell({ row: rowIdx, col: 1 })}
                        onClick={() => {
                          setActiveCell({ row: rowIdx, col: 1 });
                          setEditingCell({ row: rowIdx, col: 1 });
                        }}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^\d]/g, '');
                          setGridRows((prev) =>
                            prev.map((r, i) => (i === rowIdx ? { ...r, harga_modal_raw: v } : r))
                          );
                        }}
                        onKeyDown={(e) => handleDesktopKeyDown(e, rowIdx, 1)}
                        placeholder="0"
                        className="w-full px-2.5 py-2 text-sm text-right font-tabular bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
                      />
                      {kodeModalConfig.aktif && modalNum > 0 && (
                        <div className="px-2.5 text-[11px] text-right font-mono text-[#1565C0] dark:text-blue-300">
                          {encodeKodeModal(modalNum, kodeModalConfig)}
                        </div>
                      )}
                    </td>

                    <td className={`p-1.5 rounded ${cellHighlight(2)}`}>
                      <input
                        ref={(el) => {
                          gridInputRefs.current[`${rowIdx}:2`] = el;
                        }}
                        value={row.stok_raw}
                        onFocus={() => setActiveCell({ row: rowIdx, col: 2 })}
                        onClick={() => {
                          setActiveCell({ row: rowIdx, col: 2 });
                          setEditingCell({ row: rowIdx, col: 2 });
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setGridRows((prev) => prev.map((r, i) => (i === rowIdx ? { ...r, stok_raw: v } : r)));
                        }}
                        onKeyDown={(e) => handleDesktopKeyDown(e, rowIdx, 2)}
                        placeholder="Kosong"
                        className="w-full px-2.5 py-2 text-sm text-right font-tabular bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
                      />
                    </td>

                    <td className={`p-1.5 rounded ${cellHighlight(3)}`}>
                      <input
                        ref={(el) => {
                          gridInputRefs.current[`${rowIdx}:3`] = el;
                        }}
                        value={row.kode_supplier}
                        maxLength={4}
                        onFocus={() => setActiveCell({ row: rowIdx, col: 3 })}
                        onClick={() => {
                          setActiveCell({ row: rowIdx, col: 3 });
                          setEditingCell({ row: rowIdx, col: 3 });
                        }}
                        onChange={(e) => {
                          const v = normalizeSupplierKode(e.target.value);
                          setGridRows((prev) =>
                            prev.map((r, i) => (i === rowIdx ? { ...r, kode_supplier: v } : r))
                          );
                        }}
                        onKeyDown={(e) => handleDesktopKeyDown(e, rowIdx, 3)}
                        list="supplier-codes-datalist"
                        placeholder="ABC"
                        className={`w-full px-2.5 py-2 text-sm uppercase font-mono bg-transparent focus:outline-none ${
                          supInvalid ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      />
                      {supInvalid && (
                        <div className="px-2.5 text-[11px] text-red-600 dark:text-red-400">Harus 3–4 huruf</div>
                      )}
                      {supMatched && (
                        <div className="px-2.5 text-[11px] text-emerald-600 dark:text-emerald-400 truncate">
                          {supMatched.nama}
                        </div>
                      )}
                      {supNeedNew && (
                        <input
                          value={row.supplier_nama_baru}
                          onChange={(e) => {
                            const v = e.target.value;
                            setGridRows((prev) =>
                              prev.map((r, i) => (i === rowIdx ? { ...r, supplier_nama_baru: v } : r))
                            );
                          }}
                          placeholder={`Nama supplier ${supKode}...`}
                          className="mt-1 w-full px-2 py-1 text-xs rounded border border-blue-300 dark:border-blue-700 bg-blue-50/70 dark:bg-blue-950/40"
                        />
                      )}
                    </td>

                    <td className="py-2 px-3 text-right font-tabular text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {formatRupiah(estJual)}
                    </td>

                    <td className="py-2 px-3 text-center">
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => {
                          setUndoStack((prev) => [...prev.slice(-15), gridRows]);
                          const rem = gridRows.filter((_, i) => i !== rowIdx);
                          setGridRows(rem.length > 0 ? rem : [makeEmptyGridRow()]);
                        }}
                        aria-label="Hapus baris"
                      >
                        <Trash2 className="w-4 h-4" />
                      </IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <datalist id="supplier-codes-datalist">
            {suppliers.map((s) => (
              <option key={s.id} value={s.kode}>
                {s.nama}
              </option>
            ))}
          </datalist>
        </div>

        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/60 border-t border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-3">
          <span>Insert = tambah baris</span>
          <span>·</span>
          <span>Del = hapus baris (saat tidak edit)</span>
          <span>·</span>
          <span>Ctrl+Z = urungkan</span>
          <span>·</span>
          <span>← ↑ ↓ → = pindah sel</span>
          <span>·</span>
          <span>Ctrl+S = simpan semua</span>
        </div>
      </div>

      {/* Ringkasan & Daftar "Baru ditambahkan" (Sesi Ini) */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
            Baru Ditambahkan (Sesi Ini)
          </h3>
          <div className="text-xs font-tabular text-slate-600 dark:text-slate-300">
            <span className="font-semibold">{sessionSummary.count} barang</span>
            <span className="mx-1.5">·</span>
            <span>Total nilai stok {formatRupiah(sessionSummary.totalNilaiStok)}</span>
          </div>
        </div>

        {sessionList.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            Belum ada barang ditambahkan pada sesi ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {sessionList.map((entry) => {
              const offset = swipeOffsets[entry.item.id] || 0;
              return (
                <div
                  key={entry.item.id}
                  className="relative overflow-hidden rounded-lg"
                  onTouchStart={(e) => {
                    touchStartXRef.current[entry.item.id] = e.touches[0].clientX;
                  }}
                  onTouchMove={(e) => {
                    const startX = touchStartXRef.current[entry.item.id];
                    if (startX === undefined) return;
                    const delta = Math.max(-90, Math.min(90, e.touches[0].clientX - startX));
                    setSwipeOffsets((prev) => ({ ...prev, [entry.item.id]: delta }));
                  }}
                  onTouchEnd={() => {
                    const cur = swipeOffsets[entry.item.id] || 0;
                    if (cur >= 64) {
                      openSessionEdit(entry);
                    } else if (cur <= -64) {
                      handleUndoCreated(entry.item);
                    }
                    setSwipeOffsets((prev) => ({ ...prev, [entry.item.id]: 0 }));
                    delete touchStartXRef.current[entry.item.id];
                  }}
                >
                  <div className="absolute inset-0 flex items-center justify-between px-4 text-xs font-semibold pointer-events-none">
                    <span className="text-[#1565C0] dark:text-blue-400">Geser kanan: Edit</span>
                    <span className="text-red-600 dark:text-red-400">Geser kiri: Hapus</span>
                  </div>
                  <div
                    style={{ transform: `translateX(${offset}px)` }}
                    className="relative bg-white dark:bg-[#111827] py-2.5 px-1 flex items-center justify-between gap-2 transition-transform duration-150"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {entry.item.nama}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-tabular">
                        {entry.item.kode}
                        {entry.item.supplier_kode ? ` · Supp: ${entry.item.supplier_kode}` : ''}
                        {' · '}
                        Stok: {entry.stok_awal_input === null ? 'Kosong (0)' : formatAngka(entry.stok_awal_input)}
                        {' · '}
                        Jual: {formatRupiah(entry.item.harga_jual)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<Pencil className="w-3.5 h-3.5" />}
                        onClick={() => openSessionEdit(entry)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        startIcon={<Undo2 className="w-3.5 h-3.5" />}
                        onClick={() => handleUndoCreated(entry.item)}
                      >
                        Urungkan
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Snackbar Tersimpan ✓ — Urungkan */}
      <Snackbar
        open={Boolean(undoTarget)}
        autoHideDuration={7000}
        onClose={() => setUndoTarget(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity="success"
          icon={<CheckCircle2 className="w-4 h-4" />}
          action={
            undoTarget ? (
              <Button
                color="inherit"
                size="small"
                onClick={() => handleUndoCreated(undoTarget)}
              >
                Urungkan
              </Button>
            ) : undefined
          }
        >
          Tersimpan ✓ ({undoTarget?.nama})
        </Alert>
      </Snackbar>

      {/* Dialog Edit Cepat Kartu Sesi */}
      <Dialog open={Boolean(editingEntry)} onClose={() => setEditingEntry(null)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold text-base">
          Edit Cepat · {editingEntry?.item.kode}
        </DialogTitle>
        <DialogContent className="space-y-3 pt-3">
          <TextField
            label="Nama Barang *"
            size="small"
            fullWidth
            autoFocus
            value={editNama}
            onChange={(e) => setEditNama(e.target.value)}
          />
          <TextField
            label="Harga Modal (Rp) *"
            size="small"
            fullWidth
            value={editModalRaw ? formatAngka(parseNumericInput(editModalRaw)) : ''}
            onChange={(e) => setEditModalRaw(e.target.value.replace(/[^\d]/g, ''))}
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          />
          <TextField
            label="Stok Awal (kosong = 0)"
            size="small"
            fullWidth
            value={editStokRaw}
            onChange={(e) => setEditStokRaw(e.target.value)}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            label="Kode Supplier (3–4 huruf, opsional)"
            size="small"
            fullWidth
            value={editSupKode}
            onChange={(e) => setEditSupKode(normalizeSupplierKode(e.target.value))}
            slotProps={{ htmlInput: { maxLength: 4 } }}
          />
          {(() => {
            const norm = normalizeSupplierKode(editSupKode);
            const needNew = Boolean(norm) && isValidSupplierKode(norm) && !suppliers.some((s) => s.kode.toUpperCase() === norm);
            if (!needNew) return null;
            return (
              <TextField
                label={`Nama Supplier Baru (${norm}) *`}
                size="small"
                fullWidth
                value={editSupNamaBaru}
                onChange={(e) => setEditSupNamaBaru(e.target.value)}
              />
            );
          })()}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outlined" onClick={() => setEditingEntry(null)} disabled={savingEdit}>
              Batal
            </Button>
            <Button variant="contained" onClick={handleSaveSessionEdit} disabled={savingEdit}>
              {savingEdit ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Barcode Manual / Scanner Info */}
      <Dialog open={scannerOpen} onClose={() => setScannerOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold text-base">Input Barcode</DialogTitle>
        <DialogContent className="space-y-3 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Arahkan pemindai barcode USB/Bluetooth atau ketik nomor barcode secara manual.
          </p>
          <TextField
            label="Kode Barcode"
            fullWidth
            autoFocus
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setScannerOpen(false);
            }}
          />
          <div className="flex justify-end">
            <Button variant="contained" onClick={() => setScannerOpen(false)}>
              Selesai
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
