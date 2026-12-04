import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  Menu,
  MenuItem,
  Popper,
  Select,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  useMediaQuery,
} from '@mui/material';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Keyboard,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Undo2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { CancelReasonDialog } from '../components/CancelReasonDialog.tsx';
import {
  CetakLembarHitungDialog,
  DetailOpnameDialog,
  ImportStokFisikDialog,
  StokBerubahDialog,
  type ImportedStokItem,
} from '../components/OpnameDialogs.tsx';
import { apiFetch, resolveApiUrl } from '../lib/api.ts';
import { exportReportCsv, exportReportPdf, exportReportXlsx, type ExportColumn } from '../lib/exportReport.ts';
import { formatAngka, formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { RegionalDateField } from '../components/RegionalDateField.tsx';
import {
  applyRowDelete,
  applyRowInsert,
  resolveOpnameGridKeyCommand,
  type CellPos,
  type FormSection,
} from '../lib/gridNavigation.ts';
import { hasModuleAccess, useAppStore, type UserProfile } from '../stores/useAppStore.ts';
import type { BarangItem, HakAksesItem, KategoriItem, MasterBootstrap } from '../types/master.ts';
import type {
  OpnameChangedItem,
  OpnameKategoriItem,
  OpnameRecord,
} from '../types/transaksi.ts';

interface OpnameGridRow {
  key: string;
  barangId: number | null;
  barang: BarangItem | null;
  kodeInput: string;
  namaInput: string;
  barcode: string;
  kategoriId: number | null;
  kategoriNama: string;
  satuanKode: string;
  stokSistem: number;
  stokFisikStr: string;
  stokFisik: number | null;
  sudahDihitung: boolean;
  hppSatuan: number;
  keterangan: string;
  manualAdded?: boolean;
  unknownQuery?: string;
}

interface UndoSnapshot {
  rows: OpnameGridRow[];
  activeVisibleRow: number;
  activeCol: number;
}

interface LocalOpnameDraft {
  savedAt: string;
  editingId: number | null;
  editingNoBukti: string;
  tanggal: string;
  gudangId: number;
  kategoriId: number | null;
  hitungButa: boolean;
  keterangan: string;
  rows: OpnameGridRow[];
}

type FilterMode = 'ALL' | 'UNCOUNTED' | 'COUNTED' | 'DIFF';
type SortField = 'default' | 'kode' | 'nama' | 'stok_sistem' | 'stok_fisik' | 'selisih' | 'nilai_selisih';
type SortDir = 'asc' | 'desc';
type CategoryOrder = 'nama_asc' | 'kode_asc' | 'nama_desc';

const DRAFT_STORAGE_KEY = 'toko_trx_draft_opname';
const todayIso = todayLocalIso;

function makeRowKey(): string {
  return `opn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyOpnameRow(): OpnameGridRow {
  return {
    key: makeRowKey(),
    barangId: null,
    barang: null,
    kodeInput: '',
    namaInput: '',
    barcode: '',
    kategoriId: null,
    kategoriNama: '',
    satuanKode: '',
    stokSistem: 0,
    stokFisikStr: '',
    stokFisik: null,
    sudahDihitung: false,
    hppSatuan: 0,
    keterangan: '',
    manualAdded: true,
  };
}

function parseStokFisikInput(raw: string): {
  valid: boolean;
  negative: boolean;
  empty: boolean;
  value: number | null;
} {
  const trimmed = raw.replace(',', '.').trim();
  if (!trimmed) {
    return { valid: true, negative: false, empty: true, value: null };
  }
  if (trimmed.startsWith('-')) {
    return { valid: false, negative: true, empty: false, value: null };
  }
  if (trimmed === '.') {
    return { valid: true, negative: false, empty: true, value: null };
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n)) {
    return { valid: false, negative: false, empty: false, value: null };
  }
  if (n < 0) {
    return { valid: false, negative: true, empty: false, value: null };
  }
  const rounded = Math.round((n + Number.EPSILON) * 10000) / 10000;
  return { valid: true, negative: false, empty: false, value: rounded };
}

function calcSelisih(row: OpnameGridRow): number {
  if (!row.barangId || !row.sudahDihitung || row.stokFisik === null) return 0;
  return Math.round((row.stokFisik - row.stokSistem + Number.EPSILON) * 10000) / 10000;
}

function calcNilaiSelisih(row: OpnameGridRow): number {
  if (!row.barangId || !row.sudahDihitung || row.stokFisik === null) return 0;
  return Math.round(calcSelisih(row) * row.hppSatuan * 100) / 100;
}

function highlightMatch(text: string, query: string) {
  if (!query.trim()) return text;
  const q = query.trim();
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-amber-200 dark:bg-amber-700/70 text-inherit rounded px-0.5">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

function hasOpnameAccess(
  user: UserProfile | null | undefined,
  action: keyof Omit<HakAksesItem, 'modul'>
): boolean {
  if (!user) return false;
  if (user.is_superadmin) return true;
  const specific = user.hak_akses?.find((a) => a.modul === 'STOK_OPNAME');
  if (specific) return Boolean(specific[action]);
  const fallback = user.hak_akses?.find((a) => a.modul === 'PERSEDIAAN');
  return Boolean(fallback && fallback[action]);
}

async function opnameSaveFetch(
  path: string,
  method: 'POST' | 'PUT',
  body: Record<string, unknown>
): Promise<
  | { ok: true; record: OpnameRecord }
  | { ok: false; conflict: true; message: string; changedItems: OpnameChangedItem[] }
> {
  const token = useAppStore.getState().accessToken;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(resolveApiUrl(path), {
    method,
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409 && data?.code === 'STOK_SISTEM_BERUBAH') {
    return {
      ok: false,
      conflict: true,
      message: data.error || 'Stok sistem berubah sejak data dimuat.',
      changedItems: Array.isArray(data.changedItems) ? data.changedItems : [],
    };
  }
  if (!res.ok) {
    throw new Error(data?.error || `Permintaan gagal (kode ${res.status}).`);
  }
  return { ok: true, record: data as OpnameRecord };
}

export function StokOpnamePage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const branding = useAppStore((s) => s.branding);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const canViewModalCost = hasModuleAccess(user, 'LIHAT_HARGA_MODAL');
  const canCreate = hasOpnameAccess(user, 'bisa_tambah');
  const canEdit = hasOpnameAccess(user, 'bisa_ubah');
  const canCancel = hasOpnameAccess(user, 'bisa_hapus');
  const canPrint = hasOpnameAccess(user, 'bisa_cetak');
  const canExport = hasOpnameAccess(user, 'bisa_export');
  const isMobile = useMediaQuery('(max-width: 767px)');

  const [tab, setTab] = useState(0);
  const [barangList, setBarangList] = useState<BarangItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });
  const [opnameList, setOpnameList] = useState<OpnameRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form Section & Focus State
  const [activeSection, setActiveSection] = useState<FormSection>('HEADER');
  const [activeCell, setActiveCell] = useState<CellPos>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<CellPos | null>(null);

  // Header State
  const [editingDraftId, setEditingDraftId] = useState<number | null>(null);
  const [editingNoBukti, setEditingNoBukti] = useState<string>('');
  const [tanggal, setTanggal] = useState(todayIso);
  const [gudangId, setGudangId] = useState<number>(0);
  const [kategoriId, setKategoriId] = useState<number | null>(null);
  const [keterangan, setKeterangan] = useState('');
  const [hitungButa, setHitungButa] = useState(false);
  const [categoryOrder, setCategoryOrder] = useState<CategoryOrder>('nama_asc');
  const [emptyCategoryMsg, setEmptyCategoryMsg] = useState<string | null>(null);
  const [loadingCategory, setLoadingCategory] = useState(false);

  // Grid State
  const [rows, setRows] = useState<OpnameGridRow[]>(() => [createEmptyOpnameRow()]);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);

  // Filter / Search / Sort
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [quickSearch, setQuickSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('default');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Autocomplete State
  const [acQuery, setAcQuery] = useState('');
  const [acIndex, setAcIndex] = useState(0);
  const [acOpen, setAcOpen] = useState(false);
  const [acAnchorEl, setAcAnchorEl] = useState<HTMLElement | null>(null);
  const acPopperRef = useRef<HTMLDivElement | null>(null);
  const acItemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Mobile quick scan/search
  const [mobileSearch, setMobileSearch] = useState('');
  const mobileFisikRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  // Category / Warehouse Confirmations
  const [pendingCategoryChange, setPendingCategoryChange] = useState<{
    nextKategoriId: number | null;
    nextKategoriNama: string;
  } | null>(null);
  const [pendingGudangChange, setPendingGudangChange] = useState<{
    nextGudangId: number;
    nextGudangNama: string;
  } | null>(null);

  // Local Draft Recovery
  const [pendingLocalDraft, setPendingLocalDraft] = useState<LocalOpnameDraft | null>(null);
  const draftCheckDoneRef = useRef(false);

  // Saving, Posting Confirm, Live-Stock Conflict, Dialogs
  const [saving, setSaving] = useState(false);
  const [postConfirmOpen, setPostConfirmOpen] = useState(false);
  const [postTargetDraftId, setPostTargetDraftId] = useState<number | null>(null);
  const [changedItemsDialog, setChangedItemsDialog] = useState<{
    open: boolean;
    items: OpnameChangedItem[];
    targetDraftId: number | null;
  }>({ open: false, items: [], targetDraftId: null });

  const [printDialogOpen, setPrintDialogOpen] = useState(false);
  const [printRecordOverride, setPrintRecordOverride] = useState<OpnameRecord | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const [detailTarget, setDetailTarget] = useState<OpnameRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OpnameRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // History Filters
  const [histTglMulai, setHistTglMulai] = useState('');
  const [histTglSelesai, setHistTglSelesai] = useState('');
  const [histGudangId, setHistGudangId] = useState<number>(0);
  const [histKategoriId, setHistKategoriId] = useState<number>(0);
  const [histStatus, setHistStatus] = useState<string>('');

  // Focus Refs
  const firstHeaderRef = useRef<HTMLInputElement | null>(null);
  const lastHeaderRef = useRef<HTMLInputElement | null>(null);
  const firstFooterRef = useRef<HTMLButtonElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const cellDisplayRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cellInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const editSnapshotRef = useRef<string | null>(null);

  // Load Master & History
  const loadMasterAndHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (histTglMulai) qs.set('tglMulai', histTglMulai);
      if (histTglSelesai) qs.set('tglSelesai', histTglSelesai);
      if (histGudangId > 0) qs.set('gudangId', String(histGudangId));
      if (histKategoriId > 0) qs.set('kategoriId', String(histKategoriId));
      if (histStatus) qs.set('status', histStatus);
      const qStr = qs.toString();

      const [brg, boot, op] = await Promise.all([
        apiFetch<{ items: BarangItem[] }>('/api/master/barang'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
        apiFetch<{ items: OpnameRecord[] }>(`/api/transaksi/opname${qStr ? `?${qStr}` : ''}`),
      ]);
      setBarangList(brg.items);
      setBootstrap(boot);
      setOpnameList(op.items);

      if (boot.gudang.length > 0 && gudangId === 0) {
        setGudangId(Number(boot.gudang[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data stok opname.');
    } finally {
      setLoading(false);
    }
  }, [gudangId, histGudangId, histKategoriId, histStatus, histTglMulai, histTglSelesai]);

  useEffect(() => {
    loadMasterAndHistory();
  }, [loadMasterAndHistory]);

  // Check localStorage draft once
  useEffect(() => {
    if (draftCheckDoneRef.current) return;
    draftCheckDoneRef.current = true;
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as LocalOpnameDraft;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.some((r) => r.barangId)) {
        setPendingLocalDraft(parsed);
      }
    } catch {
      // ignore corrupted local draft
    }
  }, []);

  const activeKategoriOptions = useMemo(() => {
    const emptyOpt: KategoriItem = {
      id: 0,
      kode: '',
      nama: '— Kosong (input satu per satu) —',
      deskripsi: '',
      aktif: true,
    };
    return [emptyOpt, ...bootstrap.kategori.filter((k) => k.aktif)];
  }, [bootstrap.kategori]);

  const selectedKategoriOption = useMemo(() => {
    if (!kategoriId) return activeKategoriOptions[0];
    return activeKategoriOptions.find((k) => k.id === kategoriId) || activeKategoriOptions[0];
  }, [activeKategoriOptions, kategoriId]);

  const getStockInGudang = useCallback(
    (item: BarangItem, targetGudangId = gudangId): number => {
      const gId = Number(targetGudangId);
      const perGdg = item.stok_per_gudang?.find((s) => Number(s.gudang_id) === gId);
      if (perGdg) return Number(perGdg.qty);
      return 0;
    },
    [gudangId]
  );

  // Derived visibility list (preserving real index in `rows`)
  const visibleIndices = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    const indices: number[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (filterMode === 'UNCOUNTED' && r.sudahDihitung) continue;
      if (filterMode === 'COUNTED' && (!r.barangId || !r.sudahDihitung)) continue;
      if (filterMode === 'DIFF' && (!r.barangId || !r.sudahDihitung || calcSelisih(r) === 0)) continue;

      if (q) {
        const match =
          (r.kodeInput || '').toLowerCase().includes(q) ||
          (r.namaInput || '').toLowerCase().includes(q) ||
          (r.barcode || '').toLowerCase().includes(q);
        if (!match) continue;
      }
      indices.push(i);
    }

    if (sortField !== 'default') {
      const factor = sortDir === 'asc' ? 1 : -1;
      indices.sort((ia, ib) => {
        const a = rows[ia];
        const b = rows[ib];
        // Keep empty trailing rows at bottom
        if (!a.barangId && b.barangId) return 1;
        if (a.barangId && !b.barangId) return -1;
        switch (sortField) {
          case 'kode':
            return a.kodeInput.localeCompare(b.kodeInput, 'id') * factor;
          case 'nama':
            return a.namaInput.localeCompare(b.namaInput, 'id') * factor;
          case 'stok_sistem':
            return (a.stokSistem - b.stokSistem) * factor;
          case 'stok_fisik':
            return ((a.stokFisik ?? -1) - (b.stokFisik ?? -1)) * factor;
          case 'selisih':
            return (calcSelisih(a) - calcSelisih(b)) * factor;
          case 'nilai_selisih':
            return (calcNilaiSelisih(a) - calcNilaiSelisih(b)) * factor;
          default:
            return 0;
        }
      });
    }

    return indices;
  }, [rows, filterMode, quickSearch, sortField, sortDir]);

  // Footer Summary Totals
  const summary = useMemo(() => {
    const itemRows = rows.filter((r) => r.barangId !== null);
    const countedRows = itemRows.filter((r) => r.sudahDihitung && r.stokFisik !== null);
    const uncountedRows = itemRows.filter((r) => !r.sudahDihitung || r.stokFisik === null);
    let plusQty = 0;
    let minusQty = 0;
    let plusNilai = 0;
    let minusNilai = 0;
    let diffItemCount = 0;

    for (const r of countedRows) {
      const sel = calcSelisih(r);
      const val = calcNilaiSelisih(r);
      if (sel !== 0) diffItemCount += 1;
      if (sel > 0) {
        plusQty += sel;
        plusNilai += val;
      } else if (sel < 0) {
        minusQty += Math.abs(sel);
        minusNilai += Math.abs(val);
      }
    }

    return {
      totalBarang: itemRows.length,
      sudahDihitung: countedRows.length,
      belumDihitung: uncountedRows.length,
      diffItemCount,
      plusQty: Math.round(plusQty * 10000) / 10000,
      minusQty: Math.round(minusQty * 10000) / 10000,
      plusNilai: Math.round(plusNilai * 100) / 100,
      minusNilai: Math.round(minusNilai * 100) / 100,
      netNilai: Math.round((plusNilai - minusNilai) * 100) / 100,
    };
  }, [rows]);

  const isDirty = useMemo(
    () =>
      rows.some((r) => r.barangId !== null || r.kodeInput.trim() !== '' || r.namaInput.trim() !== '') ||
      keterangan.trim() !== '' ||
      editingDraftId !== null,
    [rows, keterangan, editingDraftId]
  );

  // Auto-save local draft & warn on unload
  useEffect(() => {
    if (!isDirty) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: LocalOpnameDraft = {
          savedAt: new Date().toISOString(),
          editingId: editingDraftId,
          editingNoBukti,
          tanggal,
          gudangId,
          kategoriId,
          hitungButa,
          keterangan,
          rows,
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isDirty, editingDraftId, editingNoBukti, tanggal, gudangId, kategoriId, hitungButa, keterangan, rows]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  // Autocomplete results (max 10)
  const acMatches = useMemo(() => {
    const q = acQuery.trim().toLowerCase();
    const activeItems = barangList.filter((b) => b.aktif);
    if (!q) return activeItems.slice(0, 10);
    return activeItems
      .filter(
        (b) =>
          b.kode.toLowerCase().includes(q) ||
          b.nama.toLowerCase().includes(q) ||
          (b.barcode || '').toLowerCase().includes(q) ||
          b.satuan_list.some((s) => s.barcode_satuan.toLowerCase().includes(q))
      )
      .slice(0, 10);
  }, [barangList, acQuery]);

  // Keep floating Popper anchored to active cell input outside scroll container
  useEffect(() => {
    if (!acOpen || !editingCell || (editingCell.col !== 0 && editingCell.col !== 1)) {
      setAcAnchorEl(null);
      return;
    }
    const key = `${editingCell.row}-${editingCell.col}`;
    const anchor = cellInputRefs.current.get(key) || null;
    if (anchor) {
      setAcAnchorEl(anchor);
    } else {
      const raf = requestAnimationFrame(() => {
        setAcAnchorEl(cellInputRefs.current.get(key) || null);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [acOpen, editingCell]);

  useEffect(() => {
    if (!acOpen) return;
    acItemRefs.current.get(acIndex)?.scrollIntoView({ block: 'nearest' });
  }, [acIndex, acOpen]);

  useEffect(() => {
    if (!acOpen) return;
    const handleOutsideMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (acAnchorEl && acAnchorEl.contains(target)) return;
      if (acPopperRef.current && acPopperRef.current.contains(target)) return;
      setAcOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, [acOpen, acAnchorEl]);

  // Focus helpers (operating on VISIBLE row index)
  const focusCellDisplay = useCallback((visRow: number, col: number) => {
    setActiveSection('GRID');
    setActiveCell({ row: visRow, col });
    setEditingCell(null);
    setAcOpen(false);
    requestAnimationFrame(() => {
      cellDisplayRefs.current.get(`${visRow}-${col}`)?.focus();
    });
  }, []);

  const enterCellEdit = useCallback(
    (visRow: number, col: number, initialTyped?: string, overrideRows?: OpnameGridRow[], overrideVisIndices?: number[]) => {
      const curRows = overrideRows ?? rows;
      const curVis = overrideVisIndices ?? visibleIndices;
      const realIdx = curVis[visRow];
      const targetRow = realIdx !== undefined ? curRows[realIdx] : undefined;

      setActiveSection('GRID');
      setActiveCell({ row: visRow, col });
      setEditingCell({ row: visRow, col });

      if (targetRow) {
        if (col === 0) {
          editSnapshotRef.current = targetRow.kodeInput;
          setAcQuery(initialTyped !== undefined ? initialTyped : targetRow.kodeInput);
          setAcIndex(0);
          setAcOpen(true);
        } else if (col === 1) {
          editSnapshotRef.current = targetRow.namaInput;
          setAcQuery(initialTyped !== undefined ? initialTyped : targetRow.namaInput);
          setAcIndex(0);
          setAcOpen(true);
        } else if (col === 2) {
          editSnapshotRef.current = targetRow.stokFisikStr;
          setAcOpen(false);
        } else {
          editSnapshotRef.current = targetRow.keterangan;
          setAcOpen(false);
        }
      }

      requestAnimationFrame(() => {
        const input = cellInputRefs.current.get(`${visRow}-${col}`);
        if (input) {
          input.focus();
          if (initialTyped === undefined) {
            input.select();
          }
        }
      });
    },
    [rows, visibleIndices]
  );

  // Virtualizer for visible grid rows
  const rowVirtualizer = useVirtualizer({
    count: visibleIndices.length,
    getScrollElement: () => gridContainerRef.current,
    estimateSize: () => 46,
    overscan: 10,
  });

  useEffect(() => {
    if (!isMobile && activeSection === 'GRID' && visibleIndices.length > 0) {
      const clampedRow = Math.min(Math.max(0, activeCell.row), visibleIndices.length - 1);
      rowVirtualizer.scrollToIndex(clampedRow, { align: 'auto' });
    }
  }, [activeCell.row, activeSection, isMobile, rowVirtualizer, visibleIndices.length]);

  // Apply category ordering to newly fetched category rows
  const mapKategoriItemsToRows = useCallback(
    (items: OpnameKategoriItem[], order: CategoryOrder): OpnameGridRow[] => {
      const sorted = [...items].sort((a, b) => {
        if (order === 'kode_asc') return a.kode.localeCompare(b.kode, 'id');
        if (order === 'nama_desc') return b.nama.localeCompare(a.nama, 'id') || b.kode.localeCompare(a.kode, 'id');
        return a.nama.localeCompare(b.nama, 'id') || a.kode.localeCompare(b.kode, 'id');
      });
      const brgMap = new Map(barangList.map((b) => [b.id, b]));
      return sorted.map((it) => ({
        key: makeRowKey(),
        barangId: it.barang_id,
        barang: brgMap.get(it.barang_id) || null,
        kodeInput: it.kode,
        namaInput: it.nama,
        barcode: it.barcode,
        kategoriId: it.kategori_id,
        kategoriNama: it.kategori_nama,
        satuanKode: it.satuan_kode,
        stokSistem: it.stok_sistem,
        stokFisikStr: '',
        stokFisik: null,
        sudahDihitung: false,
        hppSatuan: it.hpp_satuan,
        keterangan: '',
        manualAdded: false,
      }));
    },
    [barangList]
  );

  const executeCategoryLoad = useCallback(
    async (nextKatId: number | null, mode: 'replace' | 'append') => {
      setEmptyCategoryMsg(null);
      setFilterMode('ALL');
      setQuickSearch('');
      setSortField('default');

      if (!nextKatId) {
        setKategoriId(null);
        if (mode === 'replace') {
          const nextRows = [createEmptyOpnameRow()];
          setRows(nextRows);
          setUndoStack([]);
          requestAnimationFrame(() => focusCellDisplay(0, 0));
        } else {
          // Keep existing rows when switching category to Kosong in append mode
          setRows((prev) => (prev.length > 0 ? prev : [createEmptyOpnameRow()]));
        }
        return;
      }

      const targetGudang = gudangId || bootstrap.gudang[0]?.id || 1;
      setKategoriId(nextKatId);
      setLoadingCategory(true);
      try {
        const res = await apiFetch<{ items: OpnameKategoriItem[] }>(
          `/api/transaksi/opname/items-by-kategori?gudangId=${targetGudang}&kategoriId=${nextKatId}`
        );
        if (res.items.length === 0) {
          setEmptyCategoryMsg('Tidak ada barang aktif di kategori ini.');
          if (mode === 'replace') {
            setRows([createEmptyOpnameRow()]);
          }
          return;
        }

        const mapped = mapKategoriItemsToRows(res.items, categoryOrder);
        if (mode === 'replace') {
          setRows(mapped);
          setUndoStack([]);
          const newVis = mapped.map((_, i) => i);
          requestAnimationFrame(() => {
            enterCellEdit(0, 2, undefined, mapped, newVis);
          });
        } else {
          setRows((prev) => {
            const cleanPrev = prev.filter((r) => r.barangId !== null);
            const existingIds = new Set(cleanPrev.map((r) => r.barangId!));
            const additions = mapped.filter((m) => !existingIds.has(m.barangId!));
            if (additions.length === 0) {
              showSnackbar('Semua barang dari kategori ini sudah ada di grid.', 'info');
              return cleanPrev.length > 0 ? cleanPrev : [createEmptyOpnameRow()];
            }
            const combined = [...cleanPrev, ...additions];
            const firstNewIdx = cleanPrev.length;
            const newVis = combined.map((_, i) => i);
            showSnackbar(`${additions.length} barang baru ditambahkan dari kategori.`, 'success');
            requestAnimationFrame(() => {
              enterCellEdit(firstNewIdx, 2, undefined, combined, newVis);
            });
            return combined;
          });
        }
      } catch (err) {
        showSnackbar(err instanceof Error ? err.message : 'Gagal memuat barang per kategori.', 'error');
      } finally {
        setLoadingCategory(false);
      }
    },
    [bootstrap.gudang, categoryOrder, enterCellEdit, focusCellDisplay, gudangId, mapKategoriItemsToRows, showSnackbar]
  );

  const handleSelectKategori = (nextOpt: KategoriItem | null) => {
    const nextKatId = nextOpt && nextOpt.id > 0 ? nextOpt.id : null;
    if (nextKatId === kategoriId) return;

    const hasCountedRows = rows.some((r) => r.barangId !== null && r.sudahDihitung);
    if (hasCountedRows) {
      setPendingCategoryChange({
        nextKategoriId: nextKatId,
        nextKategoriNama: nextOpt?.nama || '— Kosong (input satu per satu) —',
      });
      return;
    }

    // If grid has uncounted non-empty manual rows and user switches category, replace cleanly
    executeCategoryLoad(nextKatId, 'replace');
  };

  // Warehouse change recalculates Stok Sistem for all rows
  const applyGudangChange = async (nextGdgId: number) => {
    setGudangId(nextGdgId);
    try {
      const latestBrg = await apiFetch<{ items: BarangItem[] }>('/api/master/barang');
      setBarangList(latestBrg.items);
      const brgMap = new Map(latestBrg.items.map((b) => [b.id, b]));
      setRows((prev) =>
        prev.map((r) => {
          if (!r.barangId) return r;
          const fresh = brgMap.get(r.barangId);
          if (!fresh) return r;
          const perGdg = fresh.stok_per_gudang?.find((s) => s.gudang_id === nextGdgId)?.qty ?? 0;
          return {
            ...r,
            barang: fresh,
            stokSistem: perGdg,
            hppSatuan: Number(fresh.hpp_terakhir ?? fresh.harga_beli ?? r.hppSatuan),
          };
        })
      );
      showSnackbar('Stok Sistem diperbarui sesuai gudang yang dipilih.', 'info');
    } catch {
      // Fallback using cached barangList
      const brgMap = new Map(barangList.map((b) => [b.id, b]));
      setRows((prev) =>
        prev.map((r) => {
          if (!r.barangId) return r;
          const b = brgMap.get(r.barangId);
          if (!b) return r;
          const perGdg = b.stok_per_gudang?.find((s) => s.gudang_id === nextGdgId)?.qty ?? 0;
          return { ...r, stokSistem: perGdg };
        })
      );
    }
  };

  // Pick barang in grid row (enforces uniqueness!)
  const applyBarangToRow = useCallback(
    (visRowIdx: number, item: BarangItem) => {
      const realIdx = visibleIndices[visRowIdx];
      if (realIdx === undefined) return;

      const dupRealIdx = rows.findIndex((r, idx) => idx !== realIdx && r.barangId === item.id);
      if (dupRealIdx >= 0) {
        const dupVisIdx = visibleIndices.indexOf(dupRealIdx);
        setAcOpen(false);
        setEditingCell(null);
        // Clear any leftover typed text in the empty row if it didn't have a barang
        setRows((prev) =>
          prev.map((r, idx) =>
            idx === realIdx && !r.barangId ? { ...r, kodeInput: '', namaInput: '', unknownQuery: undefined } : r
          )
        );
        showSnackbar(`"${item.nama}" sudah ada dalam dokumen ini (baris ${dupRealIdx + 1}).`, 'warning');
        if (dupVisIdx >= 0) {
          requestAnimationFrame(() => enterCellEdit(dupVisIdx, 2));
        } else {
          // If hidden by active filter, reset filter to ALL so user sees it
          setFilterMode('ALL');
          setQuickSearch('');
          requestAnimationFrame(() => enterCellEdit(dupRealIdx, 2, undefined, rows, rows.map((_, i) => i)));
        }
        return;
      }

      const stokSistem = getStockInGudang(item, gudangId);
      const hppSatuan = Number(item.hpp_terakhir ?? item.harga_beli ?? 0);
      const katNama = item.kategori_nama || bootstrap.kategori.find((k) => k.id === item.kategori_id)?.nama || '';

      const updatedRows = rows.map((r, idx) =>
        idx === realIdx
          ? {
              ...r,
              barangId: item.id,
              barang: item,
              kodeInput: item.kode,
              namaInput: item.nama,
              barcode: item.barcode || '',
              kategoriId: item.kategori_id,
              kategoriNama: katNama,
              satuanKode: item.satuan_kode || '',
              stokSistem,
              hppSatuan,
              unknownQuery: undefined,
            }
          : r
      );
      setRows(updatedRows);
      setAcOpen(false);
      // Enter moves focus straight to Stok Fisik (col 2) in edit mode
      requestAnimationFrame(() => enterCellEdit(visRowIdx, 2, undefined, updatedRows, visibleIndices));
    },
    [bootstrap.kategori, enterCellEdit, getStockInGudang, gudangId, rows, showSnackbar, visibleIndices]
  );

  // Update Stok Fisik for real row index
  const handleChangeStokFisik = useCallback(
    (realIdx: number, raw: string) => {
      const parsed = parseStokFisikInput(raw);
      if (parsed.negative) {
        showSnackbar('Stok Fisik tidak boleh negatif.', 'warning');
        return;
      }
      setRows((prev) =>
        prev.map((r, i) => {
          if (i !== realIdx) return r;
          if (parsed.empty) {
            return {
              ...r,
              stokFisikStr: '',
              stokFisik: null,
              sudahDihitung: false,
            };
          }
          if (!parsed.valid) {
            return {
              ...r,
              stokFisikStr: raw,
            };
          }
          return {
            ...r,
            stokFisikStr: raw,
            stokFisik: parsed.value,
            sudahDihitung: parsed.value !== null,
          };
        })
      );
    },
    [showSnackbar]
  );

  // Delete row from this opname document (not master barang!)
  const handleDeleteRow = useCallback(
    (visRowIdx: number) => {
      const realIdx = visibleIndices[visRowIdx];
      if (realIdx === undefined) return;
      setUndoStack((prev) => [
        ...prev.slice(-19),
        { rows, activeVisibleRow: visRowIdx, activeCol: activeCell.col },
      ]);
      const res = applyRowDelete(rows, realIdx, createEmptyOpnameRow);
      setRows(res.rows);
      const nextVisRow = Math.max(0, Math.min(visRowIdx > 0 ? visRowIdx - 1 : 0, visibleIndices.length - 2));
      showSnackbar('Baris dihapus dari dokumen opname — tekan Ctrl+Z untuk Urungkan.', 'info');
      requestAnimationFrame(() => focusCellDisplay(nextVisRow, activeCell.col));
    },
    [activeCell.col, focusCellDisplay, rows, showSnackbar, visibleIndices]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRows(last.rows);
    showSnackbar('Penghapusan baris dibatalkan.', 'success');
    requestAnimationFrame(() => focusCellDisplay(last.activeVisibleRow, last.activeCol));
  }, [focusCellDisplay, showSnackbar, undoStack]);

  // Grid keyboard handler (desktop)
  const handleGridKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (typeof e.key !== 'string' || !e.key) return;
    const isEditing = Boolean(editingCell);
    let caretAtStart = true;
    let caretAtEnd = true;

    const target = e.target as HTMLInputElement | null;
    if (isEditing && target instanceof HTMLInputElement && target.type !== 'number') {
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const len = target.value.length;
      caretAtStart = start === 0 && end === 0;
      caretAtEnd = start === len && end === len;
    }

    const cmd = resolveOpnameGridKeyCommand({
      key: e.key,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      editing: isEditing,
      autocompleteOpen: acOpen,
      caretAtStart,
      caretAtEnd,
      rowCount: visibleIndices.length,
      colCount: 4, // 0: Kode, 1: Nama, 2: Stok Fisik, 3: Keterangan
      stokFisikCol: 2,
      pos: activeCell,
    });

    if (cmd.type !== 'NONE') {
      e.preventDefault();
      e.stopPropagation();
    }

    switch (cmd.type) {
      case 'SAVE':
        handleSaveDraft();
        break;
      case 'SAVE_AND_NEW':
        openPostingConfirm(editingDraftId);
        break;
      case 'UNDO':
        handleUndo();
        break;
      case 'FOCUS_SECTION':
        setEditingCell(null);
        setAcOpen(false);
        if (cmd.section === 'HEADER') {
          setActiveSection('HEADER');
          requestAnimationFrame(() => lastHeaderRef.current?.focus());
        } else {
          setActiveSection('PEMBAYARAN');
          requestAnimationFrame(() => firstFooterRef.current?.focus());
        }
        break;
      case 'MOVE_AUTOCOMPLETE':
        if (acMatches.length > 0) {
          setAcIndex((prev) =>
            cmd.direction === 'down'
              ? (prev + 1) % acMatches.length
              : (prev - 1 + acMatches.length) % acMatches.length
          );
        }
        break;
      case 'SELECT_AUTOCOMPLETE_STAY': {
        const q = acQuery.trim().toLowerCase();
        const exactMatch = barangList.find(
          (b) =>
            b.aktif &&
            (b.kode.toLowerCase() === q ||
              (b.barcode || '').toLowerCase() === q ||
              b.satuan_list.some((s) => s.barcode_satuan.toLowerCase() === q))
        );
        const picked = exactMatch || acMatches[acIndex];
        if (picked) {
          applyBarangToRow(activeCell.row, picked);
        } else {
          setAcOpen(false);
          focusCellDisplay(activeCell.row, activeCell.col);
        }
        break;
      }
      case 'MOVE_CELL':
        focusCellDisplay(cmd.pos.row, cmd.pos.col);
        break;
      case 'ENTER_EDIT':
        enterCellEdit(activeCell.row, activeCell.col);
        break;
      case 'COMMIT_AND_NEXT': {
        // Check exact kode/barcode lookup when leaving Kode/Nama
        if ((activeCell.col === 0 || activeCell.col === 1) && acQuery.trim()) {
          const q = acQuery.trim().toLowerCase();
          const exact = barangList.find(
            (b) =>
              b.aktif &&
              (b.kode.toLowerCase() === q ||
                (b.barcode || '').toLowerCase() === q ||
                b.satuan_list.some((s) => s.barcode_satuan.toLowerCase() === q))
          );
          if (exact) {
            applyBarangToRow(activeCell.row, exact);
            return;
          }
        }
        // Special opname flow: Enter on Stok Fisik jumps directly to Stok Fisik on the next row in edit mode
        if (activeCell.col === 2 && cmd.nextPos.col === 2 && cmd.nextPos.row !== activeCell.row) {
          enterCellEdit(cmd.nextPos.row, 2);
        } else if (activeCell.col === 2 && cmd.nextPos.row === activeCell.row) {
          focusCellDisplay(cmd.nextPos.row, 2);
        } else {
          focusCellDisplay(cmd.nextPos.row, cmd.nextPos.col);
        }
        break;
      }
      case 'CANCEL_EDIT':
        if (editSnapshotRef.current !== null && editingCell) {
          const realIdx = visibleIndices[editingCell.row];
          const val = editSnapshotRef.current;
          if (realIdx !== undefined) {
            setRows((prev) =>
              prev.map((r, i) => {
                if (i !== realIdx) return r;
                if (editingCell.col === 0) return { ...r, kodeInput: val };
                if (editingCell.col === 1) return { ...r, namaInput: val };
                if (editingCell.col === 2) {
                  const parsed = parseStokFisikInput(val);
                  return {
                    ...r,
                    stokFisikStr: val,
                    stokFisik: parsed.value,
                    sudahDihitung: !parsed.empty && parsed.valid && parsed.value !== null,
                  };
                }
                return { ...r, keterangan: val };
              })
            );
          }
        }
        focusCellDisplay(activeCell.row, activeCell.col);
        break;
      case 'INSERT_ROW_BELOW': {
        const curRealIdx = visibleIndices[activeCell.row] ?? rows.length - 1;
        const insertAt = Math.min(curRealIdx + 1, rows.length);
        const inserted = applyRowInsert(rows, insertAt, createEmptyOpnameRow());
        setFilterMode('ALL');
        setQuickSearch('');
        setSortField('default');
        setRows(inserted);
        requestAnimationFrame(() => enterCellEdit(insertAt, 0, undefined, inserted, inserted.map((_, i) => i)));
        break;
      }
      case 'DELETE_ROW':
        handleDeleteRow(cmd.deleteAt);
        break;
      case 'NONE': {
        if (!isEditing && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const realIdx = visibleIndices[activeCell.row];
          if (realIdx === undefined) return;
          const typed = e.key;
          if (activeCell.col === 2) {
            if (!/[\d.,]/.test(typed)) {
              if (typed === '-') showSnackbar('Stok Fisik tidak boleh negatif.', 'warning');
              return;
            }
          }
          e.preventDefault();
          const updated = rows.map((r, idx) => {
            if (idx !== realIdx) return r;
            if (activeCell.col === 0) return { ...r, kodeInput: typed };
            if (activeCell.col === 1) return { ...r, namaInput: typed };
            if (activeCell.col === 2) {
              const p = parseStokFisikInput(typed);
              return {
                ...r,
                stokFisikStr: typed,
                stokFisik: p.value,
                sudahDihitung: !p.empty && p.valid && p.value !== null,
              };
            }
            return { ...r, keterangan: typed };
          });
          setRows(updated);
          enterCellEdit(activeCell.row, activeCell.col, typed, updated, visibleIndices);
        }
        break;
      }
    }
  };

  // Reset form to fresh opname
  const handleResetForm = useCallback(() => {
    setEditingDraftId(null);
    setEditingNoBukti('');
    setTanggal(todayIso());
    setKategoriId(null);
    setKeterangan('');
    setHitungButa(false);
    setEmptyCategoryMsg(null);
    setRows([createEmptyOpnameRow()]);
    setUndoStack([]);
    setFilterMode('ALL');
    setQuickSearch('');
    setSortField('default');
    setActiveCell({ row: 0, col: 0 });
    setEditingCell(null);
    setAcOpen(false);
    setActiveSection('HEADER');
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    requestAnimationFrame(() => firstHeaderRef.current?.focus());
  }, []);

  // Build payload items from rows
  const buildOpnameItemsPayload = () => {
    const validRows = rows.filter((r) => r.barangId !== null);
    return validRows.map((r) => ({
      barang_id: Number(r.barangId!),
      stok_fisik: r.sudahDihitung && r.stokFisik !== null ? Number(r.stokFisik) : null,
      sudah_dihitung: r.sudahDihitung && r.stokFisik !== null,
      snapshot_stok_sistem: Number(r.stokSistem) || 0,
      keterangan: r.keterangan.trim(),
    }));
  };

  // Save as DRAFT (creates new draft or updates existing draft)
  const handleSaveDraft = async () => {
    const items = buildOpnameItemsPayload();
    if (items.length === 0) {
      showSnackbar('Pilih minimal 1 barang di grid sebelum menyimpan draf.', 'warning');
      focusCellDisplay(0, 0);
      return;
    }
    if (gudangId === 0) {
      showSnackbar('Pilih gudang terlebih dahulu.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        tanggal,
        gudang_id: Number(gudangId),
        kategori_id: kategoriId ? Number(kategoriId) : null,
        jenis: 'OPNAME' as const,
        status: 'DRAFT' as const,
        hitung_buta: hitungButa,
        keterangan,
        items,
      };
      const result = editingDraftId
        ? await opnameSaveFetch(`/api/transaksi/opname/${editingDraftId}`, 'PUT', payload)
        : await opnameSaveFetch('/api/transaksi/opname', 'POST', payload);

      if (result.ok) {
        setEditingDraftId(result.record.id);
        setEditingNoBukti(result.record.no_bukti);
        showSnackbar(`Draf Stok Opname ${result.record.no_bukti} berhasil disimpan.`, 'success');
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {
          // ignore
        }
        await loadMasterAndHistory();
      }
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan draf stok opname.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openPostingConfirm = (draftIdOverride?: number | null) => {
    const items = buildOpnameItemsPayload();
    if (items.length === 0) {
      showSnackbar('Pilih minimal 1 barang di grid terlebih dahulu.', 'warning');
      focusCellDisplay(0, 0);
      return;
    }
    if (!items.some((i) => i.sudah_dihitung)) {
      showSnackbar('Isi minimal 1 barang dengan Stok Fisik sebelum posting opname.', 'warning');
      focusCellDisplay(0, 2);
      return;
    }
    setPostTargetDraftId(draftIdOverride ?? editingDraftId);
    setPostConfirmOpen(true);
  };

  const executePosting = async (forceStokBerubah = false, explicitDraftId?: number | null) => {
    const draftId = explicitDraftId !== undefined ? explicitDraftId : postTargetDraftId;
    const isFromCurrentForm = draftId === editingDraftId || draftId === null;
    setSaving(true);
    try {
      let result:
        | { ok: true; record: OpnameRecord }
        | { ok: false; conflict: true; message: string; changedItems: OpnameChangedItem[] };

      if (draftId && !isFromCurrentForm) {
        // Posting directly from History table row
        result = await opnameSaveFetch(`/api/transaksi/opname/${draftId}/posting`, 'POST', {
          force_stok_berubah: forceStokBerubah,
        });
      } else {
        const items = buildOpnameItemsPayload();
        const payload = {
          tanggal,
          gudang_id: Number(gudangId),
          kategori_id: kategoriId ? Number(kategoriId) : null,
          jenis: 'OPNAME' as const,
          status: 'POSTED' as const,
          hitung_buta: hitungButa,
          force_stok_berubah: forceStokBerubah,
          keterangan,
          items,
        };
        result = draftId
          ? await opnameSaveFetch(`/api/transaksi/opname/${draftId}/posting`, 'POST', payload)
          : await opnameSaveFetch('/api/transaksi/opname', 'POST', payload);
      }

      if (!result.ok) {
        setPostConfirmOpen(false);
        setChangedItemsDialog({
          open: true,
          items: result.changedItems,
          targetDraftId: draftId ?? null,
        });
        return;
      }

      setPostConfirmOpen(false);
      setChangedItemsDialog({ open: false, items: [], targetDraftId: null });
      showSnackbar(`Stok Opname ${result.record.no_bukti} berhasil diposting & stok diperbarui.`, 'success');
      if (isFromCurrentForm) {
        handleResetForm();
      }
      await loadMasterAndHistory();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memposting stok opname.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Load existing DRAFT into Form tab
  const handleLoadDraftIntoForm = (rec: OpnameRecord) => {
    const brgMap = new Map(barangList.map((b) => [b.id, b]));
    const loadedRows: OpnameGridRow[] = rec.details.map((d) => {
      const brg = brgMap.get(d.barang_id) || null;
      const stokFisikVal = d.sudah_dihitung && d.stok_fisik !== null ? d.stok_fisik : null;
      return {
        key: makeRowKey(),
        barangId: d.barang_id,
        barang: brg,
        kodeInput: d.barang_kode || brg?.kode || '',
        namaInput: d.barang_nama || brg?.nama || '',
        barcode: d.barcode || brg?.barcode || '',
        kategoriId: d.kategori_id ?? brg?.kategori_id ?? null,
        kategoriNama: d.kategori_nama || brg?.kategori_nama || '',
        satuanKode: d.satuan_kode || brg?.satuan_kode || '',
        stokSistem: d.stok_sistem,
        stokFisikStr: stokFisikVal !== null ? String(stokFisikVal) : '',
        stokFisik: stokFisikVal,
        sudahDihitung: d.sudah_dihitung && stokFisikVal !== null,
        hppSatuan: d.hpp_satuan,
        keterangan: d.keterangan || '',
      };
    });

    setEditingDraftId(rec.id);
    setEditingNoBukti(rec.no_bukti);
    setTanggal(rec.tanggal);
    setGudangId(rec.gudang_id);
    setKategoriId(rec.kategori_id);
    setHitungButa(Boolean(rec.hitung_buta));
    setKeterangan(rec.keterangan || '');
    setRows(loadedRows.length > 0 ? loadedRows : [createEmptyOpnameRow()]);
    setUndoStack([]);
    setFilterMode('ALL');
    setQuickSearch('');
    setSortField('default');
    setTab(0);
    showSnackbar(`Draf ${rec.no_bukti} dibuka untuk dilanjutkan.`, 'info');
  };

  // Cancel document
  const handleCancelOpname = async (alasan: string) => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/transaksi/opname/${cancelTarget.id}/batal`, {
        method: 'POST',
        body: JSON.stringify({ alasan }),
      });
      showSnackbar(`Dokumen ${cancelTarget.no_bukti} dibatalkan.`, 'info');
      if (editingDraftId === cancelTarget.id) {
        handleResetForm();
      }
      setCancelTarget(null);
      await loadMasterAndHistory();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal membatalkan opname.', 'error');
    } finally {
      setCancelling(false);
    }
  };

  // Apply Imported CSV/XLSX Counts
  const handleApplyImport = (imported: ImportedStokItem[], overwriteExisting: boolean) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.barangId !== null);
      const indexById = new Map<number, number>();
      next.forEach((r, idx) => {
        if (r.barangId) indexById.set(r.barangId, idx);
      });

      for (const imp of imported) {
        const existingIdx = indexById.get(imp.barang.id);
        if (existingIdx !== undefined) {
          const cur = next[existingIdx];
          if (overwriteExisting || !cur.sudahDihitung) {
            next[existingIdx] = {
              ...cur,
              stokFisikStr: String(imp.stokFisik),
              stokFisik: imp.stokFisik,
              sudahDihitung: true,
              keterangan: imp.keterangan || cur.keterangan,
            };
          }
        } else {
          const newIdx = next.length;
          indexById.set(imp.barang.id, newIdx);
          next.push({
            key: makeRowKey(),
            barangId: imp.barang.id,
            barang: imp.barang,
            kodeInput: imp.barang.kode,
            namaInput: imp.barang.nama,
            barcode: imp.barang.barcode || '',
            kategoriId: imp.barang.kategori_id,
            kategoriNama: imp.barang.kategori_nama || '',
            satuanKode: imp.barang.satuan_kode || '',
            stokSistem: getStockInGudang(imp.barang, gudangId),
            stokFisikStr: String(imp.stokFisik),
            stokFisik: imp.stokFisik,
            sudahDihitung: true,
            hppSatuan: Number(imp.barang.hpp_terakhir ?? imp.barang.harga_beli ?? 0),
            keterangan: imp.keterangan,
            manualAdded: true,
          });
        }
      }
      return next.length > 0 ? next : [createEmptyOpnameRow()];
    });
    showSnackbar(`${imported.length} hasil hitung berhasil diterapkan ke grid.`, 'success');
  };

  // Export CSV / XLSX / PDF
  const handleExport = (format: 'csv' | 'xlsx' | 'pdf', overrideRec?: OpnameRecord | null) => {
    setExportAnchor(null);
    const cols: ExportColumn[] = [
      { header: 'No', key: 'no', align: 'center' },
      { header: 'Kode', key: 'kode' },
      { header: 'Nama Barang', key: 'nama' },
      { header: 'Satuan', key: 'satuan', align: 'center' },
      ...(!hitungButa || overrideRec
        ? [{ header: 'Stok Sistem', key: 'stok_sistem', align: 'right' as const }]
        : []),
      { header: 'Stok Fisik', key: 'stok_fisik', align: 'right' },
      ...(!hitungButa || overrideRec
        ? [{ header: 'Selisih', key: 'selisih', align: 'right' as const }]
        : []),
      ...(canViewModalCost
        ? [{ header: 'HPP', key: 'hpp', align: 'right' as const }]
        : []),
      ...(canViewModalCost && (!hitungButa || overrideRec)
        ? [{ header: 'Nilai Selisih', key: 'nilai_selisih', align: 'right' as const }]
        : []),
      { header: 'Keterangan', key: 'keterangan' },
    ];

    const exportRows = overrideRec
      ? overrideRec.details.map((d, idx) => ({
          no: idx + 1,
          kode: d.barang_kode || '',
          nama: d.barang_nama || '',
          satuan: d.satuan_kode || '',
          stok_sistem: d.stok_sistem,
          stok_fisik: d.sudah_dihitung && d.stok_fisik !== null ? d.stok_fisik : 'Belum dihitung',
          selisih: d.sudah_dihitung ? d.selisih : '',
          hpp: d.hpp_satuan,
          nilai_selisih: d.sudah_dihitung ? d.nilai_selisih : '',
          keterangan: d.keterangan || '',
        }))
      : rows
          .filter((r) => r.barangId !== null)
          .map((r, idx) => ({
            no: idx + 1,
            kode: r.kodeInput,
            nama: r.namaInput,
            satuan: r.satuanKode,
            stok_sistem: r.stokSistem,
            stok_fisik: r.sudahDihitung && r.stokFisik !== null ? r.stokFisik : 'Belum dihitung',
            selisih: r.sudahDihitung ? calcSelisih(r) : '',
            hpp: r.hppSatuan,
            nilai_selisih: r.sudahDihitung ? calcNilaiSelisih(r) : '',
            keterangan: r.keterangan,
          }));

    const gdgNama =
      overrideRec?.gudang_nama || bootstrap.gudang.find((g) => g.id === gudangId)?.nama || '-';
    const katNama =
      overrideRec?.kategori_nama || selectedKategoriOption?.nama || 'Kosong';
    const docLabel = overrideRec?.no_bukti || editingNoBukti || 'draf';
    const meta = {
      title: `Stok Opname (${docLabel})`,
      subtitle: `Tanggal: ${formatTanggal(overrideRec?.tanggal || tanggal)} · Gudang: ${gdgNama} · Kategori: ${katNama}`,
      companyName: branding.nama_perusahaan,
      companyAddress: branding.alamat,
      filenameBase: `stok-opname-${docLabel}-${overrideRec?.tanggal || tanggal}`,
      landscape: true,
    };

    if (format === 'csv') exportReportCsv(cols, exportRows, meta);
    else if (format === 'xlsx') exportReportXlsx(cols, exportRows, meta);
    else exportReportPdf(cols, exportRows, meta);
  };

  // Restore / Dismiss local draft
  const restoreLocalDraft = () => {
    if (!pendingLocalDraft) return;
    const brgMap = new Map(barangList.map((b) => [b.id, b]));
    setEditingDraftId(pendingLocalDraft.editingId ? Number(pendingLocalDraft.editingId) : null);
    setEditingNoBukti(pendingLocalDraft.editingNoBukti || '');
    setTanggal(pendingLocalDraft.tanggal || todayIso());
    setGudangId(Number(pendingLocalDraft.gudangId) || gudangId);
    setKategoriId(pendingLocalDraft.kategoriId ? Number(pendingLocalDraft.kategoriId) : null);
    setHitungButa(Boolean(pendingLocalDraft.hitungButa));
    setKeterangan(pendingLocalDraft.keterangan || '');
    const rehydrated = pendingLocalDraft.rows.map((r) => {
      const bId = r.barangId ? Number(r.barangId) : null;
      return {
        ...r,
        barangId: bId,
        barang: bId ? brgMap.get(bId) || r.barang : null,
        kategoriId: r.kategoriId ? Number(r.kategoriId) : null,
        stokSistem: Number(r.stokSistem) || 0,
        stokFisik: r.stokFisik !== null && r.stokFisik !== undefined ? Number(r.stokFisik) : null,
        hppSatuan: Number(r.hppSatuan) || 0,
      };
    });
    setRows(rehydrated.length > 0 ? rehydrated : [createEmptyOpnameRow()]);
    setPendingLocalDraft(null);
    showSnackbar('Draf lokal stok opname dipulihkan.', 'success');
  };

  const dismissLocalDraft = () => {
    setPendingLocalDraft(null);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Mobile quick scan / search submit
  const handleMobileSearchEnter = () => {
    const q = mobileSearch.trim().toLowerCase();
    if (!q) return;

    // 1. Check if already in grid
    const existingIdx = rows.findIndex(
      (r) =>
        r.barangId !== null &&
        (r.kodeInput.toLowerCase() === q ||
          r.barcode.toLowerCase() === q ||
          r.namaInput.toLowerCase().includes(q))
    );
    if (existingIdx >= 0) {
      const targetRow = rows[existingIdx];
      setMobileSearch('');
      requestAnimationFrame(() => mobileFisikRefs.current.get(targetRow.key)?.focus());
      return;
    }

    // 2. Find in master barang and add to grid
    const match = barangList.find(
      (b) =>
        b.aktif &&
        (b.kode.toLowerCase() === q ||
          (b.barcode || '').toLowerCase() === q ||
          b.satuan_list.some((s) => s.barcode_satuan.toLowerCase() === q) ||
          b.nama.toLowerCase().includes(q))
    );
    if (!match) {
      showSnackbar(`Barang "${mobileSearch}" tidak ditemukan.`, 'warning');
      return;
    }

    const newKey = makeRowKey();
    const newRow: OpnameGridRow = {
      key: newKey,
      barangId: match.id,
      barang: match,
      kodeInput: match.kode,
      namaInput: match.nama,
      barcode: match.barcode || '',
      kategoriId: match.kategori_id,
      kategoriNama: match.kategori_nama || '',
      satuanKode: match.satuan_kode || '',
      stokSistem: getStockInGudang(match, gudangId),
      stokFisikStr: '',
      stokFisik: null,
      sudahDihitung: false,
      hppSatuan: Number(match.hpp_terakhir ?? match.harga_beli ?? 0),
      keterangan: '',
      manualAdded: true,
    };
    setRows((prev) => {
      const clean = prev.filter((r) => r.barangId !== null);
      return [...clean, newRow];
    });
    setMobileSearch('');
    requestAnimationFrame(() => mobileFisikRefs.current.get(newKey)?.focus());
  };

  const toggleColumnSort = (field: SortField) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortField('default');
    }
  };

  const handleFormKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (typeof e.key !== 'string' || !e.key) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveDraft();
    } else if (mod && e.key === 'Enter') {
      e.preventDefault();
      openPostingConfirm(editingDraftId);
    } else if (e.key === 'Escape' && !editingCell && !acOpen && !postConfirmOpen && !changedItemsDialog.open) {
      if (activeSection === 'PEMBAYARAN') {
        e.preventDefault();
        handleResetForm();
      }
    }
  };

  const virtualRows = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom =
    virtualRows.length > 0
      ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
      : 0;

  const activeGudangNama = bootstrap.gudang.find((g) => g.id === gudangId)?.nama || '-';
  const activeKategoriNama = kategoriId ? selectedKategoriOption?.nama || '-' : 'Kosong (input satu per satu)';

  const printableRows = useMemo(() => {
    if (printRecordOverride) {
      return printRecordOverride.details.map((d) => ({
        kode: d.barang_kode || '',
        nama: d.barang_nama || '',
        satuanKode: d.satuan_kode || '',
        stokSistem: d.stok_sistem,
        stokFisik: d.stok_fisik,
        sudahDihitung: d.sudah_dihitung,
        keterangan: d.keterangan || '',
      }));
    }
    return rows
      .filter((r) => r.barangId !== null)
      .map((r) => ({
        kode: r.kodeInput,
        nama: r.namaInput,
        satuanKode: r.satuanKode,
        stokSistem: r.stokSistem,
        stokFisik: r.stokFisik,
        sudahDihitung: r.sudahDihitung,
        keterangan: r.keterangan,
      }));
  }, [printRecordOverride, rows]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#1565C0]" />
            Stok Opname
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Penghitungan stok fisik berbasis kategori atau satuan barang, mode hitung buta, draf tersimpan, dan penyesuaian stok otomatis.
          </p>
        </div>
      </div>

      {error && <Alert severity="error">{error}</Alert>}

      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-2">
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto">
          <Tab label={editingDraftId ? `Form Stok Opname (${editingNoBukti})` : 'Form Stok Opname'} />
          <Tab label={`Riwayat Dokumen (${opnameList.length})`} />
        </Tabs>
      </div>

      {/* ============================================================
          TAB 0: FORM + GRID STOK OPNAME
         ============================================================ */}
      {tab === 0 && (
        <div className="space-y-4" onKeyDown={handleFormKeyDown}>
          {pendingLocalDraft && (
            <Alert
              severity="info"
              action={
                <div className="flex items-center gap-1.5">
                  <Button size="small" color="inherit" onClick={dismissLocalDraft}>
                    Abaikan
                  </Button>
                  <Button size="small" variant="contained" onClick={restoreLocalDraft}>
                    Pulihkan
                  </Button>
                </div>
              }
            >
              Ditemukan draf lokal stok opname yang belum disimpan (
              {pendingLocalDraft.rows.filter((r) => r.barangId).length} barang).
            </Alert>
          )}

          {/* Active Section Indicator */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
                <Keyboard className="w-3.5 h-3.5 text-[#1565C0]" />
                Bagian Aktif:
              </span>
              {(
                [
                  { id: 'HEADER', label: '1. Header' },
                  { id: 'GRID', label: '2. Daftar Barang' },
                  { id: 'PEMBAYARAN', label: '3. Ringkasan & Aksi' },
                ] as const
              ).map((sec, idx) => (
                <span key={sec.id} className="inline-flex items-center gap-1.5">
                  {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-400" />}
                  <button
                    type="button"
                    onClick={() => {
                      if (sec.id === 'HEADER') {
                        setActiveSection('HEADER');
                        firstHeaderRef.current?.focus();
                      } else if (sec.id === 'GRID') {
                        focusCellDisplay(activeCell.row, activeCell.col);
                      } else {
                        setActiveSection('PEMBAYARAN');
                        firstFooterRef.current?.focus();
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      activeSection === sec.id
                        ? 'bg-[#1565C0] text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {sec.label}
                  </button>
                </span>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
              Enter di Stok Fisik → baris berikutnya · Insert = tambah baris · Del = hapus baris · Tab = pindah bagian
            </div>
          </div>

          {/* SECTION 1: HEADER */}
          <div
            onFocus={() => setActiveSection('HEADER')}
            className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-colors ${
              activeSection === 'HEADER'
                ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
                : 'border-slate-200/80 dark:border-slate-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#1565C0]" />
                {editingDraftId ? `Edit Draf Opname · ${editingNoBukti}` : 'Header Dokumen Stok Opname'}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canPrint && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<Printer className="w-3.5 h-3.5" />}
                    disabled={summary.totalBarang === 0}
                    onClick={() => {
                      setPrintRecordOverride(null);
                      setPrintDialogOpen(true);
                    }}
                  >
                    Cetak Lembar Hitung
                  </Button>
                )}
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Upload className="w-3.5 h-3.5" />}
                  onClick={() => setImportDialogOpen(true)}
                >
                  Import CSV/XLSX
                </Button>
                {canExport && (
                  <>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<Download className="w-3.5 h-3.5" />}
                      disabled={summary.totalBarang === 0}
                      onClick={(e) => setExportAnchor(e.currentTarget)}
                    >
                      Export
                    </Button>
                    <Menu
                      anchorEl={exportAnchor}
                      open={Boolean(exportAnchor)}
                      onClose={() => setExportAnchor(null)}
                    >
                      <MenuItem onClick={() => handleExport('csv')}>Export CSV</MenuItem>
                      <MenuItem onClick={() => handleExport('xlsx')}>Export Excel (XLSX)</MenuItem>
                      <MenuItem onClick={() => handleExport('pdf')}>Export PDF</MenuItem>
                    </Menu>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <RegionalDateField
                label="Tanggal"
                value={tanggal}
                inputRef={firstHeaderRef}
                onChange={(val) => setTanggal(val)}
              />

              <FormControl size="small">
                <InputLabel>Gudang</InputLabel>
                <Select
                  label="Gudang"
                  value={gudangId || ''}
                  onChange={(e) => {
                    const nextGdg = Number(e.target.value);
                    if (nextGdg === gudangId) return;
                    if (rows.some((r) => r.barangId !== null)) {
                      const gdgNama = bootstrap.gudang.find((g) => g.id === nextGdg)?.nama || String(nextGdg);
                      setPendingGudangChange({ nextGudangId: nextGdg, nextGudangNama: gdgNama });
                      return;
                    }
                    setGudangId(nextGdg);
                  }}
                >
                  {bootstrap.gudang.map((g) => (
                    <MenuItem key={g.id} value={g.id}>
                      {g.nama}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <Autocomplete
                size="small"
                options={activeKategoriOptions}
                value={selectedKategoriOption}
                disableClearable
                getOptionLabel={(opt) => opt.nama}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_, val) => handleSelectKategori(val)}
                loading={loadingCategory}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Kategori Barang"
                    placeholder="Cari kategori..."
                  />
                )}
              />

              <TextField
                label="No. Bukti"
                size="small"
                value={editingNoBukti || 'Otomatis saat disimpan'}
                slotProps={{
                  input: { readOnly: true },
                  htmlInput: { tabIndex: -1 },
                }}
                sx={{ '& .MuiInputBase-input': { color: 'text.secondary', fontStyle: editingNoBukti ? 'normal' : 'italic' } }}
              />

              <TextField
                label="Keterangan"
                size="small"
                value={keterangan}
                inputRef={lastHeaderRef}
                onChange={(e) => setKeterangan(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && !e.shiftKey) {
                    e.preventDefault();
                    focusCellDisplay(0, visibleIndices.length > 0 && rows[visibleIndices[0]]?.barangId ? 2 : 0);
                  }
                }}
                placeholder="Catatan opname (Tab → Grid)"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-4">
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={hitungButa}
                      onChange={(e) => setHitungButa(e.target.checked)}
                    />
                  }
                  label={
                    <span className="text-xs font-medium inline-flex items-center gap-1.5">
                      {hitungButa ? <EyeOff className="w-3.5 h-3.5 text-amber-600" /> : <Eye className="w-3.5 h-3.5 text-slate-500" />}
                      Hitung Buta {hitungButa ? '(Stok Sistem & Selisih Disembunyikan)' : ''}
                    </span>
                  }
                />

                <FormControl size="small" sx={{ minWidth: 170 }}>
                  <InputLabel>Urutan Kategori</InputLabel>
                  <Select
                    label="Urutan Kategori"
                    value={categoryOrder}
                    onChange={(e) => {
                      const nextOrd = e.target.value as CategoryOrder;
                      setCategoryOrder(nextOrd);
                      if (kategoriId) {
                        setRows((prev) => {
                          const emptyTail = prev.filter((r) => !r.barangId);
                          const itemsOnly = prev.filter((r) => r.barangId !== null);
                          itemsOnly.sort((a, b) => {
                            if (nextOrd === 'kode_asc') return a.kodeInput.localeCompare(b.kodeInput, 'id');
                            if (nextOrd === 'nama_desc') return b.namaInput.localeCompare(a.namaInput, 'id');
                            return a.namaInput.localeCompare(b.namaInput, 'id');
                          });
                          return itemsOnly.length > 0 ? [...itemsOnly, ...emptyTail] : prev;
                        });
                      }
                    }}
                  >
                    <MenuItem value="nama_asc">Nama Barang (A–Z)</MenuItem>
                    <MenuItem value="kode_asc">Kode Barang (A–Z)</MenuItem>
                    <MenuItem value="nama_desc">Nama Barang (Z–A)</MenuItem>
                  </Select>
                </FormControl>
              </div>

              {loadingCategory && (
                <span className="text-xs text-[#1565C0] font-medium">Memuat barang kategori...</span>
              )}
            </div>

            {emptyCategoryMsg && (
              <Alert severity="info" onClose={() => setEmptyCategoryMsg(null)}>
                {emptyCategoryMsg}
              </Alert>
            )}
          </div>

          {/* SECTION 2: EXCEL-LIKE GRID (PC) OR CARD LIST (MOBILE) */}
          <div
            onFocus={() => setActiveSection('GRID')}
            className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 space-y-3 transition-colors ${
              activeSection === 'GRID'
                ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
                : 'border-slate-200/80 dark:border-slate-800'
            }`}
          >
            {/* Toolbar: Filter Chips, Quick Search, Undo, + Baris */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `Semua (${rows.filter((r) => r.barangId !== null).length || rows.length})` },
                    { id: 'UNCOUNTED', label: `Belum dihitung (${summary.belumDihitung})` },
                    { id: 'COUNTED', label: `Sudah dihitung (${summary.sudahDihitung})` },
                    ...(!hitungButa ? [{ id: 'DIFF', label: `Ada selisih (${summary.diffItemCount})` }] : []),
                  ] as Array<{ id: FilterMode; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setFilterMode(f.id);
                      setActiveCell({ row: 0, col: 2 });
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      filterMode === f.id
                        ? 'bg-[#1565C0] text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={quickSearch}
                    onChange={(e) => setQuickSearch(e.target.value)}
                    placeholder="Cari cepat kode / nama / barcode..."
                    className="h-8 pl-8 pr-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:border-[#1565C0] w-56"
                  />
                </div>

                {undoStack.length > 0 && (
                  <Button
                    size="small"
                    variant="outlined"
                    color="secondary"
                    startIcon={<Undo2 className="w-3.5 h-3.5" />}
                    onClick={handleUndo}
                  >
                    Urungkan (Ctrl+Z)
                  </Button>
                )}

                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => {
                    const curRealIdx = visibleIndices[activeCell.row] ?? rows.length - 1;
                    const insertAt = Math.min(curRealIdx + 1, rows.length);
                    const inserted = applyRowInsert(rows, insertAt, createEmptyOpnameRow());
                    setFilterMode('ALL');
                    setQuickSearch('');
                    setSortField('default');
                    setRows(inserted);
                    if (!isMobile) {
                      requestAnimationFrame(() =>
                        enterCellEdit(insertAt, 0, undefined, inserted, inserted.map((_, i) => i))
                      );
                    }
                  }}
                >
                  {isMobile ? 'Tambah Barang' : '+ Baris (Insert)'}
                </Button>
              </div>
            </div>

            {/* MOBILE CARD MODE */}
            {isMobile ? (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <TextField
                    size="small"
                    fullWidth
                    value={mobileSearch}
                    onChange={(e) => setMobileSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleMobileSearchEnter();
                      }
                    }}
                    placeholder="Scan barcode atau ketik kode/nama..."
                  />
                  <Button variant="contained" onClick={handleMobileSearchEnter} sx={{ minWidth: 72 }}>
                    Cari
                  </Button>
                </div>

                {visibleIndices.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Tidak ada baris yang cocok dengan filter.
                  </div>
                ) : (
                  visibleIndices.map((realIdx, visIdx) => {
                    const r = rows[realIdx];
                    const selisih = calcSelisih(r);
                    const nilaiSel = calcNilaiSelisih(r);
                    const nextRowObj =
                      visIdx + 1 < visibleIndices.length ? rows[visibleIndices[visIdx + 1]] : null;

                    return (
                      <div
                        key={r.key}
                        className={`rounded-xl border p-3.5 space-y-2.5 ${
                          !r.sudahDihitung
                            ? 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                            : 'bg-white dark:bg-[#0F172A] border-blue-200 dark:border-blue-900/60'
                        }`}
                      >
                        {!r.barangId ? (
                          <Autocomplete
                            size="small"
                            options={barangList.filter((b) => b.aktif)}
                            getOptionLabel={(b) => `${b.kode} — ${b.nama}`}
                            onChange={(_, val) => {
                              if (val) applyBarangToRow(visIdx, val);
                            }}
                            renderInput={(params) => (
                              <TextField {...params} label={`Pilih Barang #${realIdx + 1}`} />
                            )}
                          />
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-tabular font-bold text-[#1565C0]">
                                  #{realIdx + 1} · {r.kodeInput}
                                </div>
                                <div className="text-sm font-semibold">{r.namaInput}</div>
                                <div className="text-[11px] text-slate-500">
                                  Satuan: {r.satuanKode}
                                  {!hitungButa && (
                                    <> · Sistem: <strong className="font-tabular">{formatAngka(r.stokSistem)}</strong></>
                                  )}
                                </div>
                              </div>
                              <IconButton size="small" color="error" onClick={() => handleDeleteRow(visIdx)}>
                                <Trash2 className="w-4 h-4" />
                              </IconButton>
                            </div>

                            <div className="flex items-center gap-2">
                              <Button
                                variant="outlined"
                                size="small"
                                sx={{ minWidth: 44, minHeight: 48 }}
                                onClick={() => {
                                  const nextVal = Math.max(0, (r.stokFisik ?? 0) - 1);
                                  handleChangeStokFisik(realIdx, String(nextVal));
                                }}
                              >
                                <Minus className="w-4 h-4" />
                              </Button>
                              <input
                                ref={(el) => {
                                  if (el) mobileFisikRefs.current.set(r.key, el);
                                  else mobileFisikRefs.current.delete(r.key);
                                }}
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                placeholder="Belum dihitung"
                                value={r.stokFisikStr}
                                onChange={(e) => handleChangeStokFisik(realIdx, e.target.value)}
                                className="flex-1 h-12 px-3 text-center text-base font-bold font-tabular rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              <Button
                                variant="outlined"
                                size="small"
                                sx={{ minWidth: 44, minHeight: 48 }}
                                onClick={() => {
                                  const nextVal = (r.stokFisik ?? 0) + 1;
                                  handleChangeStokFisik(realIdx, String(nextVal));
                                }}
                              >
                                <Plus className="w-4 h-4" />
                              </Button>
                            </div>

                            {!hitungButa && r.sudahDihitung && (
                              <div className="flex items-center justify-between text-xs font-tabular pt-1">
                                <span>
                                  Selisih:{' '}
                                  <strong
                                    className={
                                      selisih > 0
                                        ? 'text-emerald-600'
                                        : selisih < 0
                                          ? 'text-red-600'
                                          : 'text-slate-500'
                                    }
                                  >
                                    {selisih > 0 ? `+${formatAngka(selisih)}` : formatAngka(selisih)}
                                  </strong>
                                </span>
                                {canViewModalCost && (
                                  <span className={nilaiSel > 0 ? 'text-emerald-600' : nilaiSel < 0 ? 'text-red-600' : ''}>
                                    {formatRupiah(nilaiSel)}
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                placeholder="Keterangan baris (opsional)"
                                value={r.keterangan}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((row, idx) =>
                                      idx === realIdx ? { ...row, keterangan: e.target.value } : row
                                    )
                                  )
                                }
                                className="flex-1 h-10 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              {nextRowObj && (
                                <Button
                                  size="small"
                                  variant="contained"
                                  sx={{ minHeight: 40 }}
                                  onClick={() => mobileFisikRefs.current.get(nextRowObj.key)?.focus()}
                                >
                                  Berikutnya →
                                </Button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              /* DESKTOP EXCEL-LIKE VIRTUALIZED GRID */
              <div
                ref={gridContainerRef}
                onKeyDown={handleGridKeyDown}
                className="relative border border-slate-200 dark:border-slate-800 rounded-xl overflow-auto max-h-[460px]"
              >
                <table className="w-full text-left border-collapse text-xs min-w-[920px]">
                  <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 select-none">
                    <tr>
                      <th className="py-2.5 px-2 text-center w-11">No</th>
                      <th
                        className="py-2.5 px-2 w-28 cursor-pointer hover:text-[#1565C0]"
                        onClick={() => toggleColumnSort('kode')}
                      >
                        <span className="inline-flex items-center gap-1">
                          Kode <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </span>
                      </th>
                      <th
                        className="py-2.5 px-2 min-w-[200px] cursor-pointer hover:text-[#1565C0]"
                        onClick={() => toggleColumnSort('nama')}
                      >
                        <span className="inline-flex items-center gap-1">
                          Nama Barang <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </span>
                      </th>
                      <th className="py-2.5 px-2 text-center w-16">Satuan</th>
                      {!hitungButa && (
                        <th
                          className="py-2.5 px-2 text-right w-24 cursor-pointer hover:text-[#1565C0]"
                          onClick={() => toggleColumnSort('stok_sistem')}
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            Stok Sistem <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </span>
                        </th>
                      )}
                      <th
                        className="py-2.5 px-2 text-right w-32 cursor-pointer hover:text-[#1565C0]"
                        onClick={() => toggleColumnSort('stok_fisik')}
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          Stok Fisik <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </span>
                      </th>
                      {!hitungButa && (
                        <th
                          className="py-2.5 px-2 text-right w-24 cursor-pointer hover:text-[#1565C0]"
                          onClick={() => toggleColumnSort('selisih')}
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            Selisih <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </span>
                        </th>
                      )}
                      <th className="py-2.5 px-2 text-right w-24">HPP</th>
                      {!hitungButa && (
                        <th
                          className="py-2.5 px-2 text-right w-28 cursor-pointer hover:text-[#1565C0]"
                          onClick={() => toggleColumnSort('nilai_selisih')}
                        >
                          <span className="inline-flex items-center justify-end gap-1">
                            Nilai Selisih <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </span>
                        </th>
                      )}
                      <th className="py-2.5 px-2 min-w-[140px]">Keterangan</th>
                      <th className="py-2.5 px-2 text-center w-12">Hapus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleIndices.length === 0 ? (
                      <tr>
                        <td colSpan={hitungButa ? 8 : 11} className="py-10 text-center text-slate-400">
                          Tidak ada barang yang cocok dengan filter saat ini.
                        </td>
                      </tr>
                    ) : (
                      <>
                        {paddingTop > 0 && (
                          <tr>
                            <td colSpan={hitungButa ? 8 : 11} style={{ height: `${paddingTop}px`, padding: 0 }} />
                          </tr>
                        )}
                        {virtualRows.map((vRow) => {
                          const visIdx = vRow.index;
                          const realIdx = visibleIndices[visIdx];
                          const r = rows[realIdx];
                          if (!r) return null;

                          const isRowUncounted = r.barangId !== null && !r.sudahDihitung;
                          const selisih = calcSelisih(r);
                          const nilaiSelisih = calcNilaiSelisih(r);
                          const isEditKode = editingCell?.row === visIdx && editingCell?.col === 0;
                          const isEditNama = editingCell?.row === visIdx && editingCell?.col === 1;
                          const isEditFisik = editingCell?.row === visIdx && editingCell?.col === 2;
                          const isEditKet = editingCell?.row === visIdx && editingCell?.col === 3;
                          const cellFocusClass = (col: number) =>
                            activeSection === 'GRID' && activeCell.row === visIdx && activeCell.col === col
                              ? 'ring-2 ring-inset ring-[#1565C0] bg-blue-50/70 dark:bg-blue-950/40'
                              : '';

                          return (
                            <tr
                              key={r.key}
                              data-index={visIdx}
                              ref={rowVirtualizer.measureElement}
                              className={`border-b border-slate-100 dark:border-slate-800/80 transition-colors ${
                                isRowUncounted
                                  ? 'bg-slate-50/90 dark:bg-slate-800/35 text-slate-500 dark:text-slate-400'
                                  : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/20'
                              }`}
                            >
                              {/* NO */}
                              <td className="py-1.5 px-2 text-center font-tabular text-slate-400">
                                <div className="inline-flex items-center gap-1">
                                  <span>{realIdx + 1}</span>
                                  {isRowUncounted && (
                                    <Tooltip title="Belum dihitung — tidak akan diposting">
                                      <AlertCircle className="w-3 h-3 text-slate-400" />
                                    </Tooltip>
                                  )}
                                </div>
                              </td>

                              {/* COL 0: KODE */}
                              <td className="p-0">
                                {isEditKode ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${visIdx}-0`, el);
                                      else cellInputRefs.current.delete(`${visIdx}-0`);
                                    }}
                                    type="text"
                                    value={r.kodeInput}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setAcQuery(val);
                                      setAcIndex(0);
                                      setAcOpen(true);
                                      setRows((prev) =>
                                        prev.map((row, idx) =>
                                          idx === realIdx ? { ...row, kodeInput: val } : row
                                        )
                                      );
                                    }}
                                    placeholder="Kode / barcode..."
                                    className="w-full h-10 px-2 bg-white dark:bg-slate-950 font-tabular outline-none ring-2 ring-inset ring-[#1565C0]"
                                  />
                                ) : (
                                  <div
                                    ref={(el) => {
                                      if (el) cellDisplayRefs.current.set(`${visIdx}-0`, el);
                                      else cellDisplayRefs.current.delete(`${visIdx}-0`);
                                    }}
                                    tabIndex={0}
                                    onFocus={() => setActiveCell({ row: visIdx, col: 0 })}
                                    onClick={() => focusCellDisplay(visIdx, 0)}
                                    onDoubleClick={() => enterCellEdit(visIdx, 0)}
                                    className={`h-10 px-2 flex items-center font-tabular font-semibold cursor-pointer outline-none ${cellFocusClass(0)}`}
                                  >
                                    {r.kodeInput || <span className="text-slate-400 font-normal italic">Ketik kode...</span>}
                                  </div>
                                )}
                              </td>

                              {/* COL 1: NAMA BARANG */}
                              <td className="p-0">
                                {isEditNama ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${visIdx}-1`, el);
                                      else cellInputRefs.current.delete(`${visIdx}-1`);
                                    }}
                                    type="text"
                                    value={r.namaInput}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setAcQuery(val);
                                      setAcIndex(0);
                                      setAcOpen(true);
                                      setRows((prev) =>
                                        prev.map((row, idx) =>
                                          idx === realIdx ? { ...row, namaInput: val } : row
                                        )
                                      );
                                    }}
                                    placeholder="Cari nama barang..."
                                    className="w-full h-10 px-2 bg-white dark:bg-slate-950 outline-none ring-2 ring-inset ring-[#1565C0]"
                                  />
                                ) : (
                                  <div
                                    ref={(el) => {
                                      if (el) cellDisplayRefs.current.set(`${visIdx}-1`, el);
                                      else cellDisplayRefs.current.delete(`${visIdx}-1`);
                                    }}
                                    tabIndex={0}
                                    onFocus={() => setActiveCell({ row: visIdx, col: 1 })}
                                    onClick={() => focusCellDisplay(visIdx, 1)}
                                    onDoubleClick={() => enterCellEdit(visIdx, 1)}
                                    className={`h-10 px-2 flex items-center justify-between gap-2 cursor-pointer outline-none ${cellFocusClass(1)}`}
                                  >
                                    <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                      {r.namaInput || (
                                        <span className="text-slate-400 font-normal italic">Pilih barang...</span>
                                      )}
                                    </span>
                                    {isRowUncounted && (
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                        Belum dihitung
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>

                              {/* SATUAN */}
                              <td className="py-1.5 px-2 text-center text-slate-600 dark:text-slate-300">
                                {r.satuanKode || '—'}
                              </td>

                              {/* STOK SISTEM (Read-only, hidden in blind count) */}
                              {!hitungButa && (
                                <td className="py-1.5 px-2 text-right font-tabular text-slate-700 dark:text-slate-200">
                                  {r.barangId ? formatAngka(r.stokSistem) : '—'}
                                </td>
                              )}

                              {/* COL 2: STOK FISIK (Editable) */}
                              <td className="p-0">
                                {isEditFisik ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${visIdx}-2`, el);
                                      else cellInputRefs.current.delete(`${visIdx}-2`);
                                    }}
                                    type="text"
                                    inputMode="decimal"
                                    value={r.stokFisikStr}
                                    onChange={(e) => handleChangeStokFisik(realIdx, e.target.value)}
                                    placeholder="Kosong = belum"
                                    className="w-full h-10 px-2 text-right font-tabular font-semibold bg-white dark:bg-slate-950 outline-none ring-2 ring-inset ring-[#1565C0]"
                                  />
                                ) : (
                                  <div
                                    ref={(el) => {
                                      if (el) cellDisplayRefs.current.set(`${visIdx}-2`, el);
                                      else cellDisplayRefs.current.delete(`${visIdx}-2`);
                                    }}
                                    tabIndex={0}
                                    onFocus={() => setActiveCell({ row: visIdx, col: 2 })}
                                    onClick={() => enterCellEdit(visIdx, 2)}
                                    className={`h-10 px-2 flex items-center justify-end font-tabular font-semibold cursor-pointer outline-none ${cellFocusClass(2)}`}
                                  >
                                    {r.sudahDihitung && r.stokFisik !== null ? (
                                      <span className="text-slate-900 dark:text-slate-100">
                                        {formatAngka(r.stokFisik)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 font-normal italic text-[11px]">
                                        —
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>

                              {/* SELISIH (Hidden in blind count) */}
                              {!hitungButa && (
                                <td
                                  className={`py-1.5 px-2 text-right font-tabular font-bold ${
                                    !r.barangId || !r.sudahDihitung
                                      ? 'text-slate-400'
                                      : selisih > 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : selisih < 0
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-slate-500'
                                  }`}
                                >
                                  {!r.barangId || !r.sudahDihitung
                                    ? '—'
                                    : selisih > 0
                                      ? `+${formatAngka(selisih)}`
                                      : formatAngka(selisih)}
                                </td>
                              )}

                              {/* HPP */}
                              <td className="py-1.5 px-2 text-right font-tabular text-slate-600 dark:text-slate-300">
                                {!r.barangId
                                  ? '—'
                                  : canViewModalCost
                                    ? formatRupiah(r.hppSatuan)
                                    : kodeModalConfig.aktif
                                      ? encodeKodeModal(r.hppSatuan, kodeModalConfig)
                                      : '•••'}
                              </td>

                              {/* NILAI SELISIH (Hidden in blind count) */}
                              {!hitungButa && (
                                <td
                                  className={`py-1.5 px-2 text-right font-tabular font-semibold ${
                                    !r.barangId || !r.sudahDihitung
                                      ? 'text-slate-400'
                                      : nilaiSelisih > 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : nilaiSelisih < 0
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-slate-500'
                                  }`}
                                >
                                  {!r.barangId || !r.sudahDihitung
                                    ? '—'
                                    : canViewModalCost
                                      ? formatRupiah(nilaiSelisih)
                                      : '•••'}
                                </td>
                              )}

                              {/* COL 3: KETERANGAN BARIS */}
                              <td className="p-0">
                                {isEditKet ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${visIdx}-3`, el);
                                      else cellInputRefs.current.delete(`${visIdx}-3`);
                                    }}
                                    type="text"
                                    value={r.keterangan}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setRows((prev) =>
                                        prev.map((row, idx) =>
                                          idx === realIdx ? { ...row, keterangan: val } : row
                                        )
                                      );
                                    }}
                                    placeholder="Catatan selisih..."
                                    className="w-full h-10 px-2 bg-white dark:bg-slate-950 outline-none ring-2 ring-inset ring-[#1565C0]"
                                  />
                                ) : (
                                  <div
                                    ref={(el) => {
                                      if (el) cellDisplayRefs.current.set(`${visIdx}-3`, el);
                                      else cellDisplayRefs.current.delete(`${visIdx}-3`);
                                    }}
                                    tabIndex={0}
                                    onFocus={() => setActiveCell({ row: visIdx, col: 3 })}
                                    onClick={() => focusCellDisplay(visIdx, 3)}
                                    onDoubleClick={() => enterCellEdit(visIdx, 3)}
                                    className={`h-10 px-2 flex items-center truncate cursor-pointer outline-none ${cellFocusClass(3)}`}
                                  >
                                    {r.keterangan || <span className="text-slate-400 italic">—</span>}
                                  </div>
                                )}
                              </td>

                              {/* HAPUS */}
                              <td className="py-1 px-2 text-center">
                                <Tooltip title="Hapus baris dari dokumen ini (Del)">
                                  <IconButton
                                    size="small"
                                    color="error"
                                    tabIndex={-1}
                                    onClick={() => handleDeleteRow(visIdx)}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </IconButton>
                                </Tooltip>
                              </td>
                            </tr>
                          );
                        })}
                        {paddingBottom > 0 && (
                          <tr>
                            <td colSpan={hitungButa ? 8 : 11} style={{ height: `${paddingBottom}px`, padding: 0 }} />
                          </tr>
                        )}
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Floating Autocomplete Dropdown (Popper rendered outside grid overflow container) */}
            <Popper
              open={Boolean(
                !isMobile &&
                  acOpen &&
                  editingCell &&
                  (editingCell.col === 0 || editingCell.col === 1) &&
                  acAnchorEl
              )}
              anchorEl={acAnchorEl}
              placement="bottom-start"
              modifiers={[
                { name: 'offset', options: { offset: [0, 4] } },
                { name: 'preventOverflow', options: { padding: 8 } },
                { name: 'flip', enabled: true },
              ]}
              sx={{ zIndex: 1400 }}
            >
              <div
                ref={acPopperRef}
                style={{
                  width: editingCell?.col === 0 ? 340 : 400,
                  maxWidth: 'calc(100vw - 24px)',
                }}
                className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl shadow-2xl overflow-hidden"
              >
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>↑↓ pilih · Enter pakai &amp; ke Stok Fisik</span>
                  <button
                    type="button"
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      setAcOpen(false);
                    }}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-medium"
                  >
                    Tutup (Esc)
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {acMatches.length === 0 ? (
                    <div className="px-3 py-3 text-xs text-slate-400">
                      Barang "{acQuery}" tidak ditemukan di master.
                    </div>
                  ) : (
                    acMatches.map((m, idx) => (
                      <button
                        key={m.id}
                        ref={(el) => {
                          if (el) acItemRefs.current.set(idx, el);
                          else acItemRefs.current.delete(idx);
                        }}
                        type="button"
                        onMouseDown={(ev) => {
                          ev.preventDefault();
                          if (editingCell) applyBarangToRow(editingCell.row, m);
                        }}
                        className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                          idx === acIndex
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-300'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {editingCell?.col === 0 ? (
                              <span className="font-tabular">{highlightMatch(m.kode, acQuery)}</span>
                            ) : (
                              highlightMatch(m.nama, acQuery)
                            )}
                          </div>
                          <div className="text-[11px] font-tabular text-slate-500 dark:text-slate-400 truncate">
                            {editingCell?.col === 0 ? (
                              highlightMatch(m.nama, acQuery)
                            ) : (
                              <>
                                {highlightMatch(m.kode, acQuery)}
                                {m.barcode ? ` · ${m.barcode}` : ''}
                              </>
                            )}
                          </div>
                        </div>
                        {!hitungButa && (
                          <span className="font-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                            Stok: {formatAngka(getStockInGudang(m, gudangId))} {m.satuan_kode}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </Popper>
          </div>

          {/* SECTION 3: FOOTER (RINGKASAN + AKSI) */}
          <div
            onFocus={() => setActiveSection('PEMBAYARAN')}
            className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 transition-colors ${
              activeSection === 'PEMBAYARAN'
                ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
                : 'border-slate-200/80 dark:border-slate-800'
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 flex-1 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Jumlah Barang</div>
                  <div className="text-base font-bold font-tabular">{summary.totalBarang}</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Sudah Dihitung</div>
                  <div className="text-base font-bold font-tabular text-[#1565C0]">
                    {summary.sudahDihitung}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Belum Dihitung</div>
                  <div className="text-base font-bold font-tabular text-slate-600 dark:text-slate-300">
                    {summary.belumDihitung}
                  </div>
                </div>

                {hitungButa ? (
                  <div className="col-span-2 sm:col-span-3 flex items-center text-amber-700 dark:text-amber-400 font-medium">
                    Mode Hitung Buta aktif — selisih qty &amp; nilai disembunyikan sementara.
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Selisih (+ / -)</div>
                      <div className="text-sm font-bold font-tabular">
                        <span className="text-emerald-600">+{formatAngka(summary.plusQty)}</span>
                        {' / '}
                        <span className="text-red-600">-{formatAngka(summary.minusQty)}</span>
                      </div>
                    </div>
                    {canViewModalCost && (
                      <>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Nilai Plus / Minus</div>
                          <div className="text-xs font-bold font-tabular">
                            <span className="text-emerald-600">+{formatRupiah(summary.plusNilai)}</span>
                            <br />
                            <span className="text-red-600">-{formatRupiah(summary.minusNilai)}</span>
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Total Selisih Bersih</div>
                          <div
                            className={`text-base font-bold font-tabular ${
                              summary.netNilai > 0
                                ? 'text-emerald-600'
                                : summary.netNilai < 0
                                  ? 'text-red-600'
                                  : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatRupiah(summary.netNilai)}
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
                <Button
                  ref={firstFooterRef}
                  variant="outlined"
                  color="inherit"
                  startIcon={<RotateCcw className="w-4 h-4" />}
                  disabled={saving}
                  onClick={handleResetForm}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' && e.shiftKey) {
                      e.preventDefault();
                      focusCellDisplay(activeCell.row, activeCell.col);
                    }
                  }}
                >
                  {editingDraftId ? 'Opname Baru' : 'Batal / Reset'}
                </Button>

                {(canCreate || canEdit) && (
                  <Button
                    variant="outlined"
                    startIcon={<Save className="w-4 h-4" />}
                    disabled={saving || summary.totalBarang === 0}
                    onClick={handleSaveDraft}
                  >
                    Simpan Draf (Ctrl+S)
                  </Button>
                )}

                {(canCreate || canEdit) && (
                  <Button
                    variant="contained"
                    startIcon={<Send className="w-4 h-4" />}
                    disabled={saving || summary.sudahDihitung === 0}
                    onClick={() => openPostingConfirm(editingDraftId)}
                  >
                    {saving ? 'Memproses...' : 'Posting Opname (Ctrl+Enter)'}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 1: RIWAYAT DOKUMEN STOK OPNAME
         ============================================================ */}
      {tab === 1 && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <RegionalDateField
              label="Dari Tanggal"
              value={histTglMulai}
              allowClear
              onChange={(val) => setHistTglMulai(val)}
            />
            <RegionalDateField
              label="Sampai Tanggal"
              value={histTglSelesai}
              allowClear
              onChange={(val) => setHistTglSelesai(val)}
            />
            <FormControl size="small">
              <InputLabel>Gudang</InputLabel>
              <Select
                label="Gudang"
                value={histGudangId}
                onChange={(e) => setHistGudangId(Number(e.target.value))}
              >
                <MenuItem value={0}>Semua Gudang</MenuItem>
                {bootstrap.gudang.map((g) => (
                  <MenuItem key={g.id} value={g.id}>{g.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Kategori</InputLabel>
              <Select
                label="Kategori"
                value={histKategoriId}
                onChange={(e) => setHistKategoriId(Number(e.target.value))}
              >
                <MenuItem value={0}>Semua Kategori</MenuItem>
                {bootstrap.kategori.map((k) => (
                  <MenuItem key={k.id} value={k.id}>{k.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Status</InputLabel>
              <Select
                label="Status"
                value={histStatus}
                onChange={(e) => setHistStatus(e.target.value)}
              >
                <MenuItem value="">Semua Status</MenuItem>
                <MenuItem value="DRAFT">DRAFT</MenuItem>
                <MenuItem value="POSTED">POSTED</MenuItem>
                <MenuItem value="BATAL">BATAL</MenuItem>
              </Select>
            </FormControl>
          </div>

          <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 pr-3">No. Bukti</th>
                    <th className="py-2.5 px-2">Tanggal</th>
                    <th className="py-2.5 px-2">Gudang</th>
                    <th className="py-2.5 px-2">Kategori</th>
                    <th className="py-2.5 px-2 text-right">Dihitung / Total</th>
                    {canViewModalCost && <th className="py-2.5 px-2 text-right">Nilai Selisih</th>}
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 pl-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {!loading && opnameList.length === 0 ? (
                    <tr>
                      <td colSpan={canViewModalCost ? 8 : 7} className="py-10 text-center text-slate-400">
                        Belum ada dokumen stok opname.
                      </td>
                    </tr>
                  ) : (
                    opnameList.map((o) => {
                      const countedCount = o.details.filter((d) => d.sudah_dihitung).length;
                      const netVal = o.details
                        .filter((d) => d.sudah_dihitung)
                        .reduce((s, d) => s + d.nilai_selisih, 0);
                      return (
                        <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 pr-3 font-tabular font-semibold">{o.no_bukti}</td>
                          <td className="py-2.5 px-2 font-tabular">{formatTanggal(o.tanggal)}</td>
                          <td className="py-2.5 px-2">{o.gudang_nama}</td>
                          <td className="py-2.5 px-2">{o.kategori_nama || 'Campuran / Manual'}</td>
                          <td className="py-2.5 px-2 text-right font-tabular">
                            {countedCount} / {o.details.length}
                          </td>
                          {canViewModalCost && (
                            <td
                              className={`py-2.5 px-2 text-right font-tabular font-semibold ${
                                netVal > 0
                                  ? 'text-emerald-600'
                                  : netVal < 0
                                    ? 'text-red-600'
                                    : 'text-slate-500'
                              }`}
                            >
                              {formatRupiah(netVal)}
                            </td>
                          )}
                          <td className="py-2.5 px-2 font-semibold">
                            <span
                              className={
                                o.status === 'POSTED'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : o.status === 'DRAFT'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {o.status}
                            </span>
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            {o.status === 'DRAFT' && canEdit && (
                              <Tooltip title="Buka & Edit Draf">
                                <IconButton size="small" color="primary" onClick={() => handleLoadDraftIntoForm(o)}>
                                  <Edit className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {o.status === 'DRAFT' && (canCreate || canEdit) && (
                              <Tooltip title="Posting Draf">
                                <IconButton
                                  size="small"
                                  color="success"
                                  onClick={() => executePosting(false, o.id)}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                            <Tooltip title="Lihat Detail">
                              <IconButton size="small" onClick={() => setDetailTarget(o)}>
                                <Eye className="w-3.5 h-3.5" />
                              </IconButton>
                            </Tooltip>
                            {canPrint && (
                              <Tooltip title="Cetak Lembar Hitung">
                                <IconButton
                                  size="small"
                                  onClick={() => {
                                    setPrintRecordOverride(o);
                                    setPrintDialogOpen(true);
                                  }}
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {canExport && (
                              <Tooltip title="Unduh Excel (XLSX)">
                                <IconButton size="small" onClick={() => handleExport('xlsx', o)}>
                                  <FileSpreadsheet className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                            {o.status !== 'BATAL' && canCancel && (
                              <Tooltip title="Batalkan Dokumen">
                                <IconButton size="small" color="error" onClick={() => setCancelTarget(o)}>
                                  <XCircle className="w-3.5 h-3.5" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          DIALOGS
         ============================================================ */}
      {/* 3-Choice Category Change Confirmation */}
      <Dialog
        open={Boolean(pendingCategoryChange)}
        onClose={() => setPendingCategoryChange(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle className="font-display font-bold">
          Grid Sudah Berisi Hasil Hitung
        </DialogTitle>
        <DialogContent>
          <DialogContentText className="text-sm">
            Anda mengganti kategori ke <strong>{pendingCategoryChange?.nextKategoriNama}</strong>,
            padahal beberapa baris di grid sudah diisi Stok Fisik. Pilih tindakan yang diinginkan:
          </DialogContentText>
        </DialogContent>
        <DialogActions className="px-6 pb-4 flex-wrap gap-2">
          <Button onClick={() => setPendingCategoryChange(null)}>Batal</Button>
          <Button
            variant="outlined"
            onClick={() => {
              const target = pendingCategoryChange;
              setPendingCategoryChange(null);
              if (target) executeCategoryLoad(target.nextKategoriId, 'append');
            }}
          >
            Tambahkan barang kategori baru
          </Button>
          <Button
            variant="contained"
            color="warning"
            onClick={() => {
              const target = pendingCategoryChange;
              setPendingCategoryChange(null);
              if (target) executeCategoryLoad(target.nextKategoriId, 'replace');
            }}
          >
            Ganti semua
          </Button>
        </DialogActions>
      </Dialog>

      {/* Warehouse Change Confirmation */}
      <Dialog
        open={Boolean(pendingGudangChange)}
        onClose={() => setPendingGudangChange(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle className="font-display font-bold">Ganti Gudang Opname?</DialogTitle>
        <DialogContent>
          <DialogContentText className="text-sm">
            Mengganti gudang ke <strong>{pendingGudangChange?.nextGudangNama}</strong> akan menghitung
            ulang kolom Stok Sistem untuk semua baris di grid. Hasil input Stok Fisik Anda tetap dipertahankan.
          </DialogContentText>
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setPendingGudangChange(null)}>Batal</Button>
          <Button
            variant="contained"
            onClick={() => {
              const nextId = pendingGudangChange?.nextGudangId;
              setPendingGudangChange(null);
              if (nextId) applyGudangChange(nextId);
            }}
          >
            Hitung Ulang Stok Sistem
          </Button>
        </DialogActions>
      </Dialog>

      {/* Posting Confirmation Summary Dialog */}
      <Dialog
        open={postConfirmOpen}
        onClose={() => !saving && setPostConfirmOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle className="font-display font-bold">Konfirmasi Posting Stok Opname</DialogTitle>
        <DialogContent className="space-y-3">
          <DialogContentText className="text-sm">
            Dokumen akan diposting ke stok gudang, kartu stok, dan jurnal penyesuaian persediaan.
          </DialogContentText>
          <div className="bg-slate-50 dark:bg-slate-900 rounded-xl p-3 text-xs space-y-1.5 border border-slate-200 dark:border-slate-800 font-tabular">
            <div className="flex justify-between">
              <span className="text-slate-500">Barang Dihitung (Diposting):</span>
              <strong>{summary.sudahDihitung} barang</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Belum Dihitung (Tidak Diubah):</span>
              <strong>{summary.belumDihitung} barang</strong>
            </div>
            {!hitungButa && canViewModalCost && (
              <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">Nilai Selisih Bersih:</span>
                <strong className={summary.netNilai > 0 ? 'text-emerald-600' : summary.netNilai < 0 ? 'text-red-600' : ''}>
                  {formatRupiah(summary.netNilai)}
                </strong>
              </div>
            )}
          </div>
        </DialogContent>
        <DialogActions className="px-6 pb-4">
          <Button onClick={() => setPostConfirmOpen(false)} disabled={saving}>
            Batal
          </Button>
          <Button variant="contained" onClick={() => executePosting(false)} disabled={saving}>
            {saving ? 'Memposting...' : 'Ya, Posting Sekarang'}
          </Button>
        </DialogActions>
      </Dialog>

      <StokBerubahDialog
        open={changedItemsDialog.open}
        items={changedItemsDialog.items}
        submitting={saving}
        onClose={() => setChangedItemsDialog({ open: false, items: [], targetDraftId: null })}
        onForcePost={() => executePosting(true, changedItemsDialog.targetDraftId)}
      />

      <CetakLembarHitungDialog
        open={printDialogOpen}
        onClose={() => {
          setPrintDialogOpen(false);
          setPrintRecordOverride(null);
        }}
        noBukti={printRecordOverride?.no_bukti || editingNoBukti}
        tanggal={printRecordOverride?.tanggal || tanggal}
        gudangNama={printRecordOverride?.gudang_nama || activeGudangNama}
        kategoriNama={printRecordOverride?.kategori_nama || activeKategoriNama}
        keterangan={printRecordOverride?.keterangan || keterangan}
        rows={printableRows}
      />

      <ImportStokFisikDialog
        open={importDialogOpen}
        onClose={() => setImportDialogOpen(false)}
        barangList={barangList}
        onApply={handleApplyImport}
      />

      <DetailOpnameDialog
        record={detailTarget}
        canViewCost={canViewModalCost}
        onClose={() => setDetailTarget(null)}
        onPrintLembar={(rec) => {
          setDetailTarget(null);
          setPrintRecordOverride(rec);
          setPrintDialogOpen(true);
        }}
      />

      <CancelReasonDialog
        open={Boolean(cancelTarget)}
        title={`Batalkan Dokumen ${cancelTarget?.no_bukti || ''}?`}
        description="Jika dokumen sudah berstatus POSTED, pembatalan akan membalik perubahan stok gudang dan jurnal penyesuaian persediaan."
        submitting={cancelling}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelOpname}
      />
    </div>
  );
}
