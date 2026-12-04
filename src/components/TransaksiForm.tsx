import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  useMediaQuery,
} from '@mui/material';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowRight,
  Copy,
  FileText,
  History,
  Keyboard,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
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
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { getTodayLocalIso } from '../../shared/dateLocale.ts';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { apiFetch } from '../lib/api.ts';
import { formatAngka, formatRupiah, formatTanggal, todayLocalIso } from '../lib/format.ts';
import { RegionalDateField } from './RegionalDateField.tsx';
import {
  applyRowDelete,
  applyRowInsert,
  resolveGridKeyCommand,
  type CellPos,
  type FormSection,
} from '../lib/gridNavigation.ts';
import { getShortcutForAction, matchesShortcutCombo } from '../lib/shortcuts.ts';
import { findExactBarangMatch, inferQuickBarangInit } from '../lib/transaksiHelpers.ts';
import { BarangCepatQuickModal } from '../pages/BarangCepatPage.tsx';
import { hasModuleAccess, useAppStore } from '../stores/useAppStore.ts';
import type {
  BarangItem,
  KaryawanItem,
  MasterBootstrap,
  PelangganItem,
  SupplierItem,
} from '../types/master.ts';
import type {
  BeliRecord,
  JualRecord,
  ReferensiReturItem,
} from '../types/transaksi.ts';

export interface TransaksiFormProps {
  mode: 'penjualan' | 'pembelian';
  barangList: BarangItem[];
  pelangganList?: PelangganItem[];
  supplierList?: SupplierItem[];
  karyawanList?: KaryawanItem[];
  bootstrap: MasterBootstrap;
  onReloadBarang?: () => Promise<void> | void;
  onSaved?: (record: JualRecord | BeliRecord, status?: 'DRAFT' | 'POSTED') => void;
  onPrint?: (record: JualRecord) => void;
  editingRecord?: JualRecord | BeliRecord | null;
  onCancelEdit?: () => void;
}

interface GridRow {
  key: string;
  barangId: number | null;
  barang: BarangItem | null;
  kodeInput: string;
  namaInput: string;
  unknownQuery?: string;
  satuanId: number;
  qtyStr: string;
  qty: number;
  hargaSatuan: number;
  diskon1: number;
  diskon2: number;
  diskon3: number;
  refDetailId: number | null;
  refNoBukti: string;
}

interface UndoSnapshot {
  rows: GridRow[];
  activeCell: CellPos;
}

interface DraftPayload {
  savedAt: string;
  tanggal: string;
  mitraId: number;
  gudangId: number;
  salesId: string;
  noFakturSupplier: string;
  caraBayar: 'TUNAI' | 'KREDIT';
  terminId: string;
  keterangan: string;
  diskonPersen: number;
  ppnPersen: number;
  dibayar: number;
  rows: GridRow[];
}

const todayIso = todayLocalIso;

function makeRowKey(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyRow(): GridRow {
  return {
    key: makeRowKey(),
    barangId: null,
    barang: null,
    kodeInput: '',
    namaInput: '',
    satuanId: 0,
    qtyStr: '1',
    qty: 1,
    hargaSatuan: 0,
    diskon1: 0,
    diskon2: 0,
    diskon3: 0,
    refDetailId: null,
    refNoBukti: '',
  };
}

function addDaysIso(baseDate: string, days: number): string {
  if (!baseDate || !Number.isFinite(days)) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDate.trim());
  const d = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)
    : new Date(`${baseDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  if (!m) d.setDate(d.getDate() + days);
  return getTodayLocalIso(d);
}

function calcRowSubtotal(row: GridRow, mode: 'penjualan' | 'pembelian'): number {
  if (!row.barang) return 0;
  if (mode === 'penjualan') {
    return Math.round(row.qty * row.hargaSatuan * (1 - row.diskon1 / 100));
  }
  const netPrice =
    row.hargaSatuan *
    (1 - row.diskon1 / 100) *
    (1 - row.diskon2 / 100) *
    (1 - row.diskon3 / 100);
  return Math.round(row.qty * netPrice);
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

function parseQtyText(raw: string): number {
  const cleaned = raw.replace(',', '.').trim();
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function TransaksiForm({
  mode,
  barangList,
  pelangganList = [],
  supplierList = [],
  karyawanList = [],
  bootstrap,
  onReloadBarang,
  onSaved,
  onPrint,
  editingRecord = null,
  onCancelEdit,
}: TransaksiFormProps) {
  const isEditMode = Boolean(editingRecord);
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const autoOfferQuickBarang = useAppStore((s) => s.autoOfferQuickBarang);
  const setAutoOfferQuickBarang = useAppStore((s) => s.setAutoOfferQuickBarang);
  const canViewModalCost = hasModuleAccess(user, 'LIHAT_HARGA_MODAL');
  const isMobile = useMediaQuery('(max-width: 767px)');
  const quickBarangShortcut = useMemo(
    () => getShortcutForAction(user?.shortcut_json, 'tambah_barang_cepat'),
    [user?.shortcut_json]
  );

  const draftStorageKey = `toko_trx_draft_${mode}`;
  const colCount = mode === 'penjualan' ? 6 : 8; // editable columns: penjualan 0..5, pembelian 0..7

  // Section state
  const [activeSection, setActiveSection] = useState<FormSection>('HEADER');
  const [activeCell, setActiveCell] = useState<CellPos>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<CellPos | null>(null);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set([0]));
  const [anchorRow, setAnchorRow] = useState<number>(0);
  const [searchMode, setSearchMode] = useState<'ALL' | 'NAMA' | 'KODE'>('ALL');

  // Header state
  const [tanggal, setTanggal] = useState(todayIso);
  const [mitraId, setMitraId] = useState<number>(0);
  const [gudangId, setGudangId] = useState<number>(0);
  const [salesId, setSalesId] = useState<string>('');
  const [noFakturSupplier, setNoFakturSupplier] = useState('');
  const [caraBayar, setCaraBayar] = useState<'TUNAI' | 'KREDIT'>(
    mode === 'penjualan' ? 'TUNAI' : 'KREDIT'
  );
  const [terminId, setTerminId] = useState<string>('');
  const [keterangan, setKeterangan] = useState('');

  // Pending mitra/gudang confirm dialog
  const [pendingHeaderChange, setPendingHeaderChange] = useState<{
    field: 'mitra' | 'gudang';
    nextValue: number;
    label: string;
  } | null>(null);

  // Grid state
  const [rows, setRows] = useState<GridRow[]>(() => [createEmptyRow()]);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);

  // Footer state
  const [diskonPersen, setDiskonPersen] = useState<number>(0);
  const [ppnPersen, setPpnPersen] = useState<number>(mode === 'pembelian' ? 11 : 0);
  const [dibayar, setDibayar] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  // Autocomplete state
  const [acQuery, setAcQuery] = useState('');
  const [acIndex, setAcIndex] = useState(0);
  const [acOpen, setAcOpen] = useState(false);

  // Quick Barang Cepat modal & auto-offer prompt
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickModalInitName, setQuickModalInitName] = useState('');
  const [quickModalInitBarcode, setQuickModalInitBarcode] = useState('');
  const [quickModalAutoOfferQuery, setQuickModalAutoOfferQuery] = useState('');
  const [quickModalTargetRow, setQuickModalTargetRow] = useState<number>(0);
  const [pendingQuickOffer, setPendingQuickOffer] = useState<{
    rowIdx: number;
    query: string;
  } | null>(null);
  const [skipOfferConfirm, setSkipOfferConfirm] = useState<boolean>(() => {
    try {
      return localStorage.getItem('toko_skip_offer_confirm_quick_barang') === 'true';
    } catch {
      return false;
    }
  });

  // Return Reference Dialog/Selector
  const [refPickerRowIdx, setRefPickerRowIdx] = useState<number | null>(null);
  const [refOptions, setRefOptions] = useState<ReferensiReturItem[]>([]);
  const [refLoading, setRefLoading] = useState(false);

  // Draft recovery banner
  const [pendingDraft, setPendingDraft] = useState<DraftPayload | null>(null);
  const draftLoadedRef = useRef(false);

  // Mobile swipe tracking
  const touchStartXRef = useRef<Record<string, number>>({});
  const [swipedRowKey, setSwipedRowKey] = useState<string | null>(null);

  // Column widths (desktop)
  const [colWidths, setColWidths] = useState<Record<string, number>>({
    no: 42,
    kode: 112,
    nama: 230,
    satuan: 110,
    qty: 86,
    harga: 120,
    d1: 72,
    d2: 72,
    d3: 72,
    kodeModal: 94,
    subtotal: 130,
    stok: 86,
    ref: 138,
    hapus: 50,
  });

  // Focus refs
  const firstHeaderRef = useRef<HTMLInputElement | null>(null);
  const lastHeaderRef = useRef<HTMLInputElement | null>(null);
  const firstFooterRef = useRef<HTMLInputElement | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const cellDisplayRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cellInputRefs = useRef<Map<string, HTMLInputElement | HTMLSelectElement>>(new Map());
  const editSnapshotRef = useRef<string | null>(null);
  const lastHydratedEditIdRef = useRef<number | null>(null);

  // Initialize default mitra & gudang
  useEffect(() => {
    if (mode === 'penjualan' && pelangganList.length > 0 && mitraId === 0) {
      const first = pelangganList[0];
      setMitraId(Number(first.id));
      setTerminId(first.termin_id ? String(first.termin_id) : '');
    }
    if (mode === 'pembelian' && supplierList.length > 0 && mitraId === 0) {
      const first = supplierList[0];
      setMitraId(Number(first.id));
      setTerminId(first.termin_id ? String(first.termin_id) : '');
    }
  }, [mode, pelangganList, supplierList, mitraId]);

  useEffect(() => {
    if (bootstrap.gudang.length > 0 && gudangId === 0) {
      setGudangId(Number(bootstrap.gudang[0].id));
    }
  }, [bootstrap.gudang, gudangId]);

  // Check saved local draft once on mount (suppressed while editing existing invoice)
  useEffect(() => {
    if (isEditMode) {
      setPendingDraft(null);
      return;
    }
    if (draftLoadedRef.current) return;
    draftLoadedRef.current = true;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DraftPayload;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.some((r) => r.barangId)) {
        setPendingDraft(parsed);
      }
    } catch {
      // ignore corrupted draft
    }
  }, [draftStorageKey, isEditMode]);

  const activePelanggan = useMemo(
    () => (mode === 'penjualan' ? pelangganList.find((p) => p.id === mitraId) : undefined),
    [mode, pelangganList, mitraId]
  );

  const activeSupplier = useMemo(
    () => (mode === 'pembelian' ? supplierList.find((s) => s.id === mitraId) : undefined),
    [mode, supplierList, mitraId]
  );

  const jatuhTempoStr = useMemo(() => {
    if (caraBayar !== 'KREDIT') return '—';
    const selectedTermin = bootstrap.termin.find((t) => String(t.id) === terminId);
    if (!selectedTermin) return 'Hari ini';
    return formatTanggal(addDaysIso(tanggal, selectedTermin.jumlah_hari));
  }, [caraBayar, bootstrap.termin, terminId, tanggal]);

  // Resolve unit price helper
  const resolveUnitPrice = useCallback(
    (item: BarangItem, satId: number, pelangganOverride?: PelangganItem) => {
      const unit = item.satuan_list.find((u) => u.satuan_id === satId);
      const faktor = unit?.faktor_konversi ?? 1;
      if (mode === 'pembelian') {
        return Math.round(Number(item.harga_beli || 0) * faktor);
      }
      const plg = pelangganOverride ?? activePelanggan;
      if (unit && unit.harga_jual_level > 0 && plg?.level_harga !== 'GROSIR') {
        return unit.harga_jual_level;
      }
      if (plg?.level_harga === 'GROSIR' && item.harga_grosir > 0) {
        return Math.round(item.harga_grosir * faktor);
      }
      return Math.round(item.harga_jual * faktor);
    },
    [mode, activePelanggan]
  );

  const getStockInGudang = useCallback(
    (item: BarangItem | null, targetGudangId = gudangId): number => {
      if (!item) return 0;
      const gId = Number(targetGudangId);
      const perGudang = item.stok_per_gudang?.find((s) => Number(s.gudang_id) === gId);
      if (perGudang) return Number(perGudang.qty);
      return Number(item.stok_total ?? 0);
    },
    [gudangId]
  );

  // Recalculate rows on customer/gudang change
  const applyConfirmedHeaderChange = () => {
    if (!pendingHeaderChange) return;
    if (pendingHeaderChange.field === 'mitra') {
      const nextId = pendingHeaderChange.nextValue;
      setMitraId(nextId);
      if (mode === 'penjualan') {
        const nextPlg = pelangganList.find((p) => p.id === nextId);
        setTerminId(nextPlg?.termin_id ? String(nextPlg.termin_id) : '');
        setRows((prev) =>
          prev.map((r) => {
            if (!r.barang || r.refDetailId) return { ...r, refDetailId: null, refNoBukti: '' };
            return {
              ...r,
              refDetailId: null,
              refNoBukti: '',
              hargaSatuan: resolveUnitPrice(r.barang, r.satuanId, nextPlg),
            };
          })
        );
      } else {
        const nextSup = supplierList.find((s) => s.id === nextId);
        setTerminId(nextSup?.termin_id ? String(nextSup.termin_id) : '');
        setRows((prev) =>
          prev.map((r) => ({
            ...r,
            refDetailId: null,
            refNoBukti: '',
          }))
        );
      }
    } else {
      setGudangId(pendingHeaderChange.nextValue);
    }
    setPendingHeaderChange(null);
  };

  // Totals
  const totals = useMemo(() => {
    const validRows = rows.filter((r) => r.barang !== null);
    const subtotal = validRows.reduce((s, r) => s + calcRowSubtotal(r, mode), 0);
    const diskonNominal = Math.round((subtotal * diskonPersen) / 100);
    const dpp = subtotal - diskonNominal;
    const ppnNominal = Math.round((dpp * ppnPersen) / 100);
    const total = dpp + ppnNominal;
    const kembalian = caraBayar === 'TUNAI' ? (total >= 0 ? Math.max(0, dibayar - total) : 0) : 0;
    const sisaTagihan = caraBayar === 'KREDIT' ? total - dibayar : 0;
    return {
      validCount: validRows.length,
      subtotal,
      diskonNominal,
      dpp,
      ppnNominal,
      total,
      kembalian,
      sisaTagihan,
      hasReturRows: validRows.some((r) => r.qty < 0),
    };
  }, [rows, mode, diskonPersen, ppnPersen, caraBayar, dibayar]);

  // Sync dibayar automatically in TUNAI mode
  useEffect(() => {
    if (caraBayar === 'TUNAI') {
      setDibayar(totals.total);
    }
  }, [totals.total, caraBayar]);

  const isDirty = useMemo(
    () =>
      rows.some((r) => r.barang !== null || r.kodeInput.trim() !== '' || r.namaInput.trim() !== '') ||
      keterangan.trim() !== '' ||
      noFakturSupplier.trim() !== '',
    [rows, keterangan, noFakturSupplier]
  );

  // Auto-save draft to localStorage (only when creating a new transaction)
  useEffect(() => {
    if (!isDirty || isEditMode) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: DraftPayload = {
          savedAt: new Date().toISOString(),
          tanggal,
          mitraId,
          gudangId,
          salesId,
          noFakturSupplier,
          caraBayar,
          terminId,
          keterangan,
          diskonPersen,
          ppnPersen,
          dibayar,
          rows,
        };
        localStorage.setItem(draftStorageKey, JSON.stringify(payload));
      } catch {
        // ignore storage quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    isDirty,
    draftStorageKey,
    tanggal,
    mitraId,
    gudangId,
    salesId,
    noFakturSupplier,
    caraBayar,
    terminId,
    keterangan,
    diskonPersen,
    ppnPersen,
    dibayar,
    rows,
  ]);

  // Warn before unload when dirty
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
    if (!q) return barangList.slice(0, 10);
    return barangList
      .filter((b) => {
        if (searchMode === 'KODE') {
          return (
            b.kode.toLowerCase().includes(q) ||
            (b.barcode || '').toLowerCase().includes(q) ||
            b.satuan_list.some((s) => s.barcode_satuan.toLowerCase().includes(q))
          );
        }
        if (searchMode === 'NAMA') {
          return b.nama.toLowerCase().includes(q);
        }
        return (
          b.kode.toLowerCase().includes(q) ||
          b.nama.toLowerCase().includes(q) ||
          (b.barcode || '').toLowerCase().includes(q) ||
          b.satuan_list.some((s) => s.barcode_satuan.toLowerCase().includes(q))
        );
      })
      .slice(0, 10);
  }, [barangList, acQuery, searchMode]);

  // Focus helpers
  const focusCellDisplay = useCallback((row: number, col: number) => {
    setActiveSection('GRID');
    setActiveCell({ row, col });
    setEditingCell(null);
    setAcOpen(false);
    setSelectedRows(new Set([row]));
    setAnchorRow(row);
    requestAnimationFrame(() => {
      const el = cellDisplayRefs.current.get(`${row}-${col}`);
      el?.focus();
    });
  }, []);

  const enterCellEdit = useCallback(
    (row: number, col: number, initialTyped?: string) => {
      setActiveSection('GRID');
      setActiveCell({ row, col });
      setEditingCell({ row, col });
      const targetRow = rows[row];
      if (targetRow) {
        if (col === 0) {
          editSnapshotRef.current = targetRow.kodeInput;
          const nextQ = initialTyped !== undefined ? initialTyped : targetRow.kodeInput;
          setAcQuery(nextQ);
          setAcIndex(0);
          setAcOpen(true);
        } else if (col === 1) {
          editSnapshotRef.current = targetRow.namaInput;
          const nextQ = initialTyped !== undefined ? initialTyped : targetRow.namaInput;
          setAcQuery(nextQ);
          setAcIndex(0);
          setAcOpen(true);
        } else if (col === 3) {
          editSnapshotRef.current = targetRow.qtyStr;
        } else {
          editSnapshotRef.current = null;
          setAcOpen(false);
        }
      }
      requestAnimationFrame(() => {
        const input = cellInputRefs.current.get(`${row}-${col}`);
        if (input) {
          input.focus();
          if (input instanceof HTMLInputElement && initialTyped === undefined) {
            input.select();
          }
        }
      });
    },
    [rows]
  );

  // Virtualizer for desktop grid rows
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => gridContainerRef.current,
    estimateSize: () => 46,
    overscan: 8,
  });

  useEffect(() => {
    if (!isMobile && activeSection === 'GRID') {
      rowVirtualizer.scrollToIndex(activeCell.row, { align: 'auto' });
    }
  }, [activeCell.row, activeSection, isMobile, rowVirtualizer]);

  // Fill row with chosen barang
  const applyBarangToRow = useCallback(
    (rowIdx: number, item: BarangItem, matchedBarcode?: string) => {
      const matchedUnit = matchedBarcode
        ? item.satuan_list.find(
            (s) => s.barcode_satuan.toLowerCase() === matchedBarcode.toLowerCase()
          )
        : undefined;
      const defaultUnit =
        matchedUnit ||
        (mode === 'penjualan'
          ? item.satuan_list.find((u) => u.is_default_jual)
          : item.satuan_list.find((u) => u.is_default_beli)) ||
        item.satuan_list[0];
      const satId = defaultUnit?.satuan_id ?? item.satuan_dasar_id;
      const harga = resolveUnitPrice(item, satId);

      setRows((prev) =>
        prev.map((r, i) =>
          i === rowIdx
            ? {
                ...r,
                barangId: item.id,
                barang: item,
                kodeInput: item.kode,
                namaInput: item.nama,
                unknownQuery: undefined,
                satuanId: satId,
                hargaSatuan: harga,
                refDetailId: null,
                refNoBukti: '',
              }
            : r
        )
      );
      setAcOpen(false);
      setEditingCell(null);
    },
    [mode, resolveUnitPrice]
  );

  const openQuickModalForRow = useCallback(
    (rowIdx: number, rawQuery = '', fromAutoOffer = false) => {
      const cleaned = rawQuery.trim();
      const { initialNama, initialBarcode } = inferQuickBarangInit(cleaned);
      setQuickModalTargetRow(rowIdx);
      setQuickModalInitName(initialNama);
      setQuickModalInitBarcode(initialBarcode);
      setQuickModalAutoOfferQuery(fromAutoOffer ? cleaned : '');
      setPendingQuickOffer(null);
      setAcOpen(false);
      setQuickModalOpen(true);
    },
    []
  );

  const offerQuickCreateForQuery = useCallback(
    (rowIdx: number, rawQuery: string) => {
      const cleaned = rawQuery.trim();
      if (!cleaned) return;
      setAcOpen(false);
      if (skipOfferConfirm) {
        openQuickModalForRow(rowIdx, cleaned, true);
      } else {
        setPendingQuickOffer({ rowIdx, query: cleaned });
      }
    },
    [skipOfferConfirm, openQuickModalForRow]
  );

  // Customizable transaction shortcut for Tambah Barang Cepat
  useEffect(() => {
    if (!quickBarangShortcut) return;
    const handleQuickShortcut = (e: globalThis.KeyboardEvent) => {
      if (quickModalOpen || pendingQuickOffer || pendingHeaderChange || refPickerRowIdx !== null) {
        return;
      }
      if (!matchesShortcutCombo(e, quickBarangShortcut)) return;

      const isFunctionKey = /^F\d{1,2}$/i.test(quickBarangShortcut);
      const hasModifier = e.ctrlKey || e.altKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const isTypingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTypingField && !isFunctionKey && !hasModifier) return;

      e.preventDefault();
      e.stopPropagation();
      const activeRow = rows[activeCell.row];
      const seedQuery =
        acQuery.trim() ||
        (!activeRow?.barang ? activeRow?.namaInput || activeRow?.kodeInput || '' : '');
      openQuickModalForRow(activeCell.row, seedQuery, false);
    };
    window.addEventListener('keydown', handleQuickShortcut, true);
    return () => window.removeEventListener('keydown', handleQuickShortcut, true);
  }, [
    quickBarangShortcut,
    quickModalOpen,
    pendingQuickOffer,
    pendingHeaderChange,
    refPickerRowIdx,
    rows,
    activeCell.row,
    acQuery,
    openQuickModalForRow,
  ]);

  // Row deletion + Undo
  const handleDeleteRow = useCallback(
    (deleteAt: number) => {
      setUndoStack((prev) => [...prev.slice(-19), { rows, activeCell }]);
      const res = applyRowDelete(rows, deleteAt, createEmptyRow);
      setRows(res.rows);
      setSelectedRows(new Set([res.nextFocusRow]));
      setAnchorRow(res.nextFocusRow);
      showSnackbar('Baris dihapus — tekan Ctrl+Z untuk Urungkan', 'info');
      focusCellDisplay(res.nextFocusRow, activeCell.col);
    },
    [rows, activeCell, showSnackbar, focusCellDisplay]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRows(last.rows);
    focusCellDisplay(last.activeCell.row, last.activeCell.col);
    showSnackbar('Penghapusan baris dibatalkan.', 'success');
  }, [undoStack, focusCellDisplay, showSnackbar]);

  // Qty dasar currently held by editingRecord (for Penjualan stock allowance in same gudang)
  const originalEditQtyByBarangId = useMemo(() => {
    const map = new Map<number, number>();
    if (!editingRecord || mode !== 'penjualan') return map;
    if (Number(editingRecord.gudang_id) !== Number(gudangId)) return map;
    const jualRec = editingRecord as JualRecord;
    for (const d of jualRec.details || []) {
      const qDasar = Number(d.qty_dasar || 0);
      if (qDasar > 0) {
        map.set(Number(d.barang_id), (map.get(Number(d.barang_id)) || 0) + qDasar);
      }
    }
    return map;
  }, [editingRecord, mode, gudangId]);

  // Validation per row
  const rowErrors = useMemo(() => {
    return rows.map((r) => {
      const errs: { item?: string; qty?: string } = {};
      if (r.unknownQuery && !r.barang) {
        errs.item = `Barang tidak ditemukan: "${r.unknownQuery}"`;
      }
      if (r.barang) {
        if (r.qty === 0) {
          errs.qty = 'Qty tidak boleh 0';
        } else {
          const unit = r.barang.satuan_list.find((u) => u.satuan_id === r.satuanId);
          const faktor = unit?.faktor_konversi ?? 1;
          const qtyDasar = r.qty * faktor;
          const origHeld =
            mode === 'penjualan'
              ? originalEditQtyByBarangId.get(Number(r.barang.id)) || 0
              : 0;
          const avail = getStockInGudang(r.barang) + origHeld;
          if (mode === 'penjualan' && qtyDasar > 0 && !r.barang.boleh_minus && qtyDasar > avail) {
            errs.qty = `Stok di gudang kurang (tersedia ${formatAngka(avail)} ${r.barang.satuan_kode || ''})`;
          }
          if (
            mode === 'pembelian' &&
            qtyDasar < 0 &&
            !r.barang.boleh_minus &&
            Math.abs(qtyDasar) > avail
          ) {
            errs.qty = `Stok tidak cukup untuk retur beli (tersedia ${formatAngka(avail)})`;
          }
        }
      }
      return errs;
    });
  }, [rows, getStockInGudang, mode, originalEditQtyByBarangId]);

  // Reset form
  const handleReset = useCallback(() => {
    setTanggal(todayIso());
    setNoFakturSupplier('');
    setKeterangan('');
    setDiskonPersen(0);
    setPpnPersen(mode === 'pembelian' ? 11 : 0);
    setDibayar(0);
    setRows([createEmptyRow()]);
    setUndoStack([]);
    setActiveCell({ row: 0, col: 0 });
    setEditingCell(null);
    setAcOpen(false);
    setActiveSection('HEADER');
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
    requestAnimationFrame(() => firstHeaderRef.current?.focus());
  }, [mode, draftStorageKey]);

  // Hydrate form when entering / leaving Administrator edit mode
  useEffect(() => {
    if (!editingRecord) {
      if (lastHydratedEditIdRef.current !== null) {
        lastHydratedEditIdRef.current = null;
        handleReset();
      }
      return;
    }
    if (lastHydratedEditIdRef.current === editingRecord.id) return;
    lastHydratedEditIdRef.current = editingRecord.id;

    setPendingDraft(null);
    setTanggal(String(editingRecord.tanggal || todayIso()).slice(0, 10));
    setGudangId(Number(editingRecord.gudang_id));
    setCaraBayar(editingRecord.cara_bayar);
    setTerminId(editingRecord.termin_id ? String(editingRecord.termin_id) : '');
    setKeterangan(editingRecord.keterangan || '');
    setDiskonPersen(Number(editingRecord.diskon_persen) || 0);
    setPpnPersen(Number(editingRecord.ppn_persen) || 0);
    setDibayar(Number(editingRecord.dibayar) || 0);

    if (mode === 'penjualan') {
      const jualRec = editingRecord as JualRecord;
      setMitraId(Number(jualRec.pelanggan_id));
      setSalesId(jualRec.sales_id ? String(jualRec.sales_id) : '');
    } else {
      const beliRec = editingRecord as BeliRecord;
      setMitraId(Number(beliRec.supplier_id));
      setNoFakturSupplier(beliRec.no_faktur_supplier || '');
    }

    const mappedRows: GridRow[] = (editingRecord.details || []).map((d) => {
      const liveBarang = barangList.find((b) => Number(b.id) === Number(d.barang_id)) || null;
      const fallbackBarang: BarangItem = liveBarang || {
        id: Number(d.barang_id),
        kode: d.barang_kode || `BRG-${d.barang_id}`,
        barcode: '',
        nama: d.barang_nama || 'Barang',
        kategori_id: null,
        satuan_dasar_id: Number(d.satuan_id),
        satuan_kode: d.satuan_kode || 'PCS',
        satuan_nama: d.satuan_kode || 'PCS',
        gudang_default_id: Number(editingRecord.gudang_id) || null,
        supplier_id: null,
        harga_beli: Number(d.harga_satuan) || 0,
        hpp_terakhir: Number(d.harga_satuan) || 0,
        harga_jual: Number(d.harga_satuan) || 0,
        harga_grosir: Number(d.harga_satuan) || 0,
        stok_awal: 0,
        tgl_saldo_awal: null,
        gudang_saldo_awal_id: null,
        stok_minimum: 0,
        boleh_minus: false,
        merek: '',
        deskripsi: '',
        catatan: '',
        info_tambahan: '',
        kustom_json: {},
        aktif: true,
        stok_total: 0,
        stok_per_gudang: [],
        satuan_list: [
          {
            satuan_id: Number(d.satuan_id),
            satuan_kode: d.satuan_kode || 'PCS',
            satuan_nama: d.satuan_kode || 'PCS',
            faktor_konversi: Number(d.faktor_konversi) || 1,
            barcode_satuan: '',
            harga_jual_level: 0,
            is_default_jual: true,
            is_default_beli: true,
          },
        ],
      };
      const isJual = mode === 'penjualan';
      const d1 = isJual
        ? Number((d as JualRecord['details'][number]).diskon_persen || 0)
        : Number((d as BeliRecord['details'][number]).diskon1_persen || 0);
      const d2 = isJual ? 0 : Number((d as BeliRecord['details'][number]).diskon2_persen || 0);
      const d3 = isJual ? 0 : Number((d as BeliRecord['details'][number]).diskon3_persen || 0);

      return {
        key: makeRowKey(),
        barangId: Number(d.barang_id),
        barang: fallbackBarang,
        kodeInput: fallbackBarang.kode,
        namaInput: fallbackBarang.nama,
        satuanId: Number(d.satuan_id),
        qtyStr: String(d.qty),
        qty: Number(d.qty),
        hargaSatuan: Number(d.harga_satuan),
        diskon1: d1,
        diskon2: d2,
        diskon3: d3,
        refDetailId: d.ref_detail_id ? Number(d.ref_detail_id) : null,
        refNoBukti: d.ref_detail_id ? `#${d.ref_detail_id}` : '',
      };
    });

    setRows(mappedRows.length > 0 ? mappedRows : [createEmptyRow()]);
    setUndoStack([]);
    setActiveCell({ row: 0, col: 0 });
    setEditingCell(null);
    setAcOpen(false);
    setActiveSection('HEADER');
    requestAnimationFrame(() => firstHeaderRef.current?.focus());
  }, [editingRecord, barangList, mode, handleReset]);

  // Submit form
  const handleSubmit = useCallback(
    async (opts: { status?: 'DRAFT' | 'POSTED'; resetAfter?: boolean } = {}) => {
      const validRows = rows.filter((r) => r.barang !== null);
      if (validRows.length === 0) {
        showSnackbar('Pilih minimal 1 barang di grid transaksi.', 'warning');
        focusCellDisplay(0, 0);
        return;
      }
      const badUnknown = rows.findIndex((r) => r.unknownQuery && !r.barang);
      if (badUnknown >= 0) {
        showSnackbar(`Baris ${badUnknown + 1}: barang "${rows[badUnknown].unknownQuery}" tidak ditemukan.`, 'error');
        focusCellDisplay(badUnknown, 0);
        return;
      }
      const zeroIdx = rows.findIndex((r) => r.barang && r.qty === 0);
      if (zeroIdx >= 0) {
        showSnackbar(`Baris ${zeroIdx + 1}: Qty tidak boleh 0.`, 'error');
        focusCellDisplay(zeroIdx, 3);
        return;
      }
      const stockErrIdx = rowErrors.findIndex((e) => Boolean(e.qty));
      if (stockErrIdx >= 0) {
        showSnackbar(`Baris ${stockErrIdx + 1}: ${rowErrors[stockErrIdx].qty}`, 'error');
        focusCellDisplay(stockErrIdx, 3);
        return;
      }

      setSaving(true);
      try {
        if (mode === 'penjualan') {
          const url = editingRecord
            ? `/api/transaksi/penjualan/${editingRecord.id}`
            : '/api/transaksi/penjualan';
          const method = editingRecord ? 'PUT' : 'POST';
          const saved = await apiFetch<JualRecord>(url, {
            method,
            body: JSON.stringify({
              tanggal,
              pelanggan_id: Number(mitraId),
              sales_id: salesId ? Number(salesId) : null,
              gudang_id: Number(gudangId),
              termin_id: terminId ? Number(terminId) : null,
              cara_bayar: caraBayar,
              diskon_persen: Number(diskonPersen) || 0,
              ppn_persen: Number(ppnPersen) || 0,
              dibayar: Number(caraBayar === 'TUNAI' ? totals.total : dibayar) || 0,
              keterangan,
              items: validRows.map((r) => ({
                barang_id: Number(r.barang!.id),
                satuan_id: Number(r.satuanId || r.barang!.satuan_dasar_id),
                qty: Number(r.qty),
                harga_satuan: Number(r.hargaSatuan) || 0,
                diskon_persen: Number(r.diskon1) || 0,
                ref_detail_id: r.qty < 0 && r.refDetailId ? Number(r.refDetailId) : null,
              })),
            }),
          });
          showSnackbar(
            editingRecord
              ? `Perubahan faktur ${saved.no_bukti} berhasil disimpan.`
              : `Faktur ${saved.no_bukti} berhasil disimpan.`,
            'success'
          );
          if (editingRecord) {
            lastHydratedEditIdRef.current = null;
          } else {
            try {
              localStorage.removeItem(draftStorageKey);
            } catch {
              // ignore
            }
          }
          handleReset();
          if (!editingRecord && !opts.resetAfter) {
            onPrint?.(saved);
          }
          onSaved?.(saved, 'POSTED');
        } else {
          const targetStatus = opts.status ?? 'POSTED';
          const url = editingRecord
            ? `/api/transaksi/pembelian/${editingRecord.id}`
            : '/api/transaksi/pembelian';
          const method = editingRecord ? 'PUT' : 'POST';
          const saved = await apiFetch<BeliRecord>(url, {
            method,
            body: JSON.stringify({
              tanggal,
              no_faktur_supplier: noFakturSupplier,
              supplier_id: Number(mitraId),
              gudang_id: Number(gudangId),
              termin_id: terminId ? Number(terminId) : null,
              cara_bayar: caraBayar,
              diskon_persen: Number(diskonPersen) || 0,
              ppn_persen: Number(ppnPersen) || 0,
              dibayar: Number(caraBayar === 'TUNAI' ? totals.total : dibayar) || 0,
              status: targetStatus,
              keterangan,
              items: validRows.map((r) => ({
                barang_id: Number(r.barang!.id),
                satuan_id: Number(r.satuanId || r.barang!.satuan_dasar_id),
                qty: Number(r.qty),
                harga_satuan: Number(r.hargaSatuan) || 0,
                diskon1_persen: Number(r.diskon1) || 0,
                diskon2_persen: Number(r.diskon2) || 0,
                diskon3_persen: Number(r.diskon3) || 0,
                ref_detail_id: r.qty < 0 && r.refDetailId ? Number(r.refDetailId) : null,
              })),
            }),
          });
          showSnackbar(
            editingRecord
              ? `Perubahan pembelian ${saved.no_bukti} berhasil disimpan.`
              : targetStatus === 'DRAFT'
                ? `Draft pembelian ${saved.no_bukti} tersimpan.`
                : `Pembelian ${saved.no_bukti} diposting & stok/HPP diperbarui.`,
            'success'
          );
          if (editingRecord) {
            lastHydratedEditIdRef.current = null;
          } else {
            try {
              localStorage.removeItem(draftStorageKey);
            } catch {
              // ignore
            }
          }
          handleReset();
          onSaved?.(saved, targetStatus);
        }
      } catch (err) {
        showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [
      rows,
      rowErrors,
      mode,
      editingRecord,
      tanggal,
      mitraId,
      salesId,
      gudangId,
      terminId,
      caraBayar,
      diskonPersen,
      ppnPersen,
      dibayar,
      totals.total,
      keterangan,
      noFakturSupplier,
      draftStorageKey,
      handleReset,
      focusCellDisplay,
      onPrint,
      onSaved,
      showSnackbar,
    ]
  );

  // Copy & Paste Excel TSV
  const handleGridCopy = (e: ClipboardEvent<HTMLDivElement>) => {
    if (editingCell) return;
    const indices = Array.from(selectedRows).sort((a, b) => a - b);
    const lines = indices
      .map((idx) => rows[idx])
      .filter((r) => r && r.barang)
      .map((r) => `${r.barang!.kode}\t${r.barang!.nama}\t${r.qty}\t${r.hargaSatuan}`);
    if (lines.length === 0) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', lines.join('\n'));
    showSnackbar(`${lines.length} baris disalin ke clipboard.`, 'info');
  };

  const handleGridPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const raw = e.clipboardData.getData('text/plain');
    if (!raw || (!raw.includes('\t') && !raw.includes('\n'))) return;
    e.preventDefault();
    const pastedLines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (pastedLines.length === 0) return;

    const newRows: GridRow[] = pastedLines.map((line) => {
      const cols = line.split('\t').map((c) => c.trim());
      const q0 = (cols[0] || '').toLowerCase();
      const q1 = (cols[1] || '').toLowerCase();
      let found =
        barangList.find(
          (b) =>
            b.kode.toLowerCase() === q0 ||
            (b.barcode || '').toLowerCase() === q0 ||
            b.nama.toLowerCase() === q0
        ) || null;
      let qtyColIdx = 1;
      let priceColIdx = 2;
      if (!found && cols.length >= 3 && q1) {
        found =
          barangList.find(
            (b) =>
              b.kode.toLowerCase() === q1 ||
              (b.barcode || '').toLowerCase() === q1 ||
              b.nama.toLowerCase() === q1
          ) || null;
        if (found) {
          qtyColIdx = 2;
          priceColIdx = 3;
        }
      }
      const parsedQty = parseQtyText(cols[qtyColIdx] ?? '1') || 1;
      const parsedPriceRaw = cols[priceColIdx] ? Number(cols[priceColIdx].replace(/[^\d.-]/g, '')) : NaN;
      if (!found) {
        return {
          ...createEmptyRow(),
          kodeInput: cols[0] || '',
          namaInput: cols[0] || '',
          unknownQuery: cols[0] || 'Kosong',
          qtyStr: String(parsedQty),
          qty: parsedQty,
          hargaSatuan: Number.isFinite(parsedPriceRaw) ? parsedPriceRaw : 0,
        };
      }
      const defUnit =
        (mode === 'penjualan'
          ? found.satuan_list.find((u) => u.is_default_jual)
          : found.satuan_list.find((u) => u.is_default_beli)) || found.satuan_list[0];
      const satId = defUnit?.satuan_id ?? found.satuan_dasar_id;
      const harga = Number.isFinite(parsedPriceRaw)
        ? parsedPriceRaw
        : resolveUnitPrice(found, satId);
      return {
        ...createEmptyRow(),
        barangId: found.id,
        barang: found,
        kodeInput: found.kode,
        namaInput: found.nama,
        satuanId: satId,
        qtyStr: String(parsedQty),
        qty: parsedQty,
        hargaSatuan: harga,
      };
    });

    setUndoStack((prev) => [...prev.slice(-19), { rows, activeCell }]);
    setRows((prev) => {
      const hasOnlyOneEmpty = prev.length === 1 && !prev[0].barang && !prev[0].unknownQuery;
      if (hasOnlyOneEmpty) return newRows;
      const insertAt = Math.min(activeCell.row + 1, prev.length);
      return [...prev.slice(0, insertAt), ...newRows, ...prev.slice(insertAt)];
    });
    setEditingCell(null);
    setAcOpen(false);
    const missingCount = newRows.filter((r) => r.unknownQuery).length;
    showSnackbar(
      missingCount > 0
        ? `${newRows.length} baris ditempel (${missingCount} barang tidak ditemukan ditandai merah).`
        : `${newRows.length} baris ditempel dari clipboard.`,
      missingCount > 0 ? 'warning' : 'success'
    );
  };

  // Grid keyboard handler powered by resolveGridKeyCommand
  const handleGridKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (typeof e.key !== 'string' || !e.key) return;
    const isEditing = Boolean(editingCell);
    let caretAtStart = true;
    let caretAtEnd = true;

    const target = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (isEditing && target instanceof HTMLInputElement && target.type !== 'number') {
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const len = target.value.length;
      caretAtStart = start === 0 && end === 0;
      caretAtEnd = start === len && end === len;
    }

    // Shift+ArrowUp/Down extends multi-row selection when not editing & no autocomplete
    if (!isEditing && !acOpen && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const nextRow =
        e.key === 'ArrowUp'
          ? Math.max(0, activeCell.row - 1)
          : Math.min(rows.length - 1, activeCell.row + 1);
      const minR = Math.min(anchorRow, nextRow);
      const maxR = Math.max(anchorRow, nextRow);
      const nextSet = new Set<number>();
      for (let i = minR; i <= maxR; i += 1) nextSet.add(i);
      setSelectedRows(nextSet);
      setActiveCell({ row: nextRow, col: activeCell.col });
      requestAnimationFrame(() => cellDisplayRefs.current.get(`${nextRow}-${activeCell.col}`)?.focus());
      return;
    }

    if (matchesShortcutCombo(e, quickBarangShortcut)) {
      e.preventDefault();
      e.stopPropagation();
      const activeRow = rows[activeCell.row];
      const seedQuery =
        acQuery.trim() ||
        (!activeRow?.barang ? activeRow?.namaInput || activeRow?.kodeInput || '' : '');
      openQuickModalForRow(activeCell.row, seedQuery, false);
      return;
    }

    const cmd = resolveGridKeyCommand({
      key: e.key,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      editing: isEditing,
      autocompleteOpen: acOpen,
      caretAtStart,
      caretAtEnd,
      rowCount: rows.length,
      colCount,
      pos: activeCell,
    });

    if (cmd.type !== 'NONE') {
      e.preventDefault();
      e.stopPropagation();
    }

    switch (cmd.type) {
      case 'SAVE':
        handleSubmit({ status: 'POSTED' });
        break;
      case 'SAVE_AND_NEW':
        handleSubmit({ status: 'POSTED', resetAfter: true });
        break;
      case 'UNDO':
        handleUndo();
        break;
      case 'TOGGLE_SEARCH_MODE':
        setSearchMode((prev) => (prev === 'NAMA' ? 'KODE' : 'NAMA'));
        showSnackbar(
          `Mode pencarian: ${searchMode === 'NAMA' ? 'Kode Barang' : 'Nama Barang'}`,
          'info'
        );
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
        const exactMatch = findExactBarangMatch(barangList, acQuery);
        const picked = exactMatch?.item || acMatches[acIndex];
        if (picked) {
          applyBarangToRow(activeCell.row, picked, exactMatch?.matchedBarcode);
          focusCellDisplay(activeCell.row, activeCell.col);
        } else if (acMatches.length === 0 && acQuery.trim().length > 0 && autoOfferQuickBarang) {
          offerQuickCreateForQuery(activeCell.row, acQuery.trim());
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
        const activeRow = rows[activeCell.row];
        const cellQuery =
          acQuery.trim() ||
          (activeCell.col === 0
            ? activeRow?.kodeInput || ''
            : activeCell.col === 1
              ? activeRow?.namaInput || ''
              : '');
        if ((activeCell.col === 0 || activeCell.col === 1) && cellQuery.trim()) {
          const exact = findExactBarangMatch(barangList, cellQuery);
          if (exact) {
            applyBarangToRow(activeCell.row, exact.item, exact.matchedBarcode);
            focusCellDisplay(cmd.nextPos.row, cmd.nextPos.col);
            break;
          }
          if (!activeRow?.barang && autoOfferQuickBarang) {
            offerQuickCreateForQuery(activeCell.row, cellQuery.trim());
            break;
          }
        }
        focusCellDisplay(cmd.nextPos.row, cmd.nextPos.col);
        break;
      }
      case 'CANCEL_EDIT':
        if (editSnapshotRef.current !== null && editingCell) {
          const val = editSnapshotRef.current;
          setRows((prev) =>
            prev.map((r, i) => {
              if (i !== editingCell.row) return r;
              if (editingCell.col === 0) return { ...r, kodeInput: val };
              if (editingCell.col === 1) return { ...r, namaInput: val };
              if (editingCell.col === 3) return { ...r, qtyStr: val, qty: parseQtyText(val) };
              return r;
            })
          );
        }
        focusCellDisplay(activeCell.row, activeCell.col);
        break;
      case 'INSERT_ROW_BELOW': {
        const inserted = applyRowInsert(rows, cmd.insertAt, createEmptyRow());
        setRows(inserted);
        focusCellDisplay(cmd.insertAt, 0);
        break;
      }
      case 'DELETE_ROW':
        handleDeleteRow(cmd.deleteAt);
        break;
      case 'NONE': {
        // Direct printable typing on non-editing cell starts editing immediately
        if (
          !isEditing &&
          e.key.length === 1 &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          activeCell.col !== 2
        ) {
          e.preventDefault();
          const typed = e.key;
          const r = activeCell.row;
          const c = activeCell.col;
          setRows((prev) =>
            prev.map((row, idx) => {
              if (idx !== r) return row;
              if (c === 0) return { ...row, kodeInput: typed };
              if (c === 1) return { ...row, namaInput: typed };
              if (c === 3 && /[-\d.,]/.test(typed)) {
                return { ...row, qtyStr: typed, qty: parseQtyText(typed) };
              }
              if (c === 4 && /\d/.test(typed)) {
                return { ...row, hargaSatuan: Number(typed) || 0 };
              }
              if (c === 5 && /\d/.test(typed)) {
                return { ...row, diskon1: Math.min(100, Number(typed) || 0) };
              }
              if (c === 6 && /\d/.test(typed)) {
                return { ...row, diskon2: Math.min(100, Number(typed) || 0) };
              }
              if (c === 7 && /\d/.test(typed)) {
                return { ...row, diskon3: Math.min(100, Number(typed) || 0) };
              }
              return row;
            })
          );
          enterCellEdit(r, c, typed);
        }
        break;
      }
    }
  };

  // Load reference invoices for return lines
  const openRefFakturPicker = async (rowIdx: number) => {
    const row = rows[rowIdx];
    if (!row?.barang) return;
    setRefPickerRowIdx(rowIdx);
    setRefLoading(true);
    setRefOptions([]);
    try {
      const endpoint =
        mode === 'penjualan'
          ? `/api/transaksi/penjualan/referensi-retur?pelangganId=${mitraId}&barangId=${row.barang.id}`
          : `/api/transaksi/pembelian/referensi-retur?supplierId=${mitraId}&barangId=${row.barang.id}`;
      const res = await apiFetch<{ items: ReferensiReturItem[] }>(endpoint);
      setRefOptions(res.items);
    } catch {
      setRefOptions([]);
    } finally {
      setRefLoading(false);
    }
  };

  // Column resize drag handler
  const startColumnResize = (colKey: string, startX: number) => {
    const startWidth = colWidths[colKey] || 100;
    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      setColWidths((prev) => ({
        ...prev,
        [colKey]: Math.max(44, startWidth + delta),
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Global form shortcut fallback for Header/Footer (Ctrl+S, Ctrl+Enter, Esc)
  const handleFormContainerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (typeof e.key !== 'string' || !e.key) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSubmit({ status: 'POSTED' });
    } else if (mod && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit({ status: 'POSTED', resetAfter: true });
    } else if (e.key === 'Escape' && !editingCell && !acOpen && !quickModalOpen && refPickerRowIdx === null) {
      if (activeSection === 'PEMBAYARAN') {
        e.preventDefault();
        handleReset();
      }
    }
  };

  const restoreDraft = () => {
    if (!pendingDraft) return;
    setTanggal(pendingDraft.tanggal || todayIso());
    setMitraId(Number(pendingDraft.mitraId) || mitraId);
    setGudangId(Number(pendingDraft.gudangId) || gudangId);
    setSalesId(pendingDraft.salesId || '');
    setNoFakturSupplier(pendingDraft.noFakturSupplier || '');
    setCaraBayar(pendingDraft.caraBayar || 'TUNAI');
    setTerminId(pendingDraft.terminId || '');
    setKeterangan(pendingDraft.keterangan || '');
    setDiskonPersen(Number(pendingDraft.diskonPersen) || 0);
    setPpnPersen(Number(pendingDraft.ppnPersen) || 0);
    setDibayar(Number(pendingDraft.dibayar) || 0);
    // Re-link Barang objects from live barangList
    const rehydrated = pendingDraft.rows.map((r) => {
      const bId = r.barangId ? Number(r.barangId) : null;
      const freshBarang = bId ? barangList.find((b) => b.id === bId) || r.barang : null;
      return {
        ...r,
        barangId: bId,
        barang: freshBarang,
        satuanId: Number(r.satuanId) || 0,
        qty: Number(r.qty) || 0,
        hargaSatuan: Number(r.hargaSatuan) || 0,
        diskon1: Number(r.diskon1) || 0,
        diskon2: Number(r.diskon2) || 0,
        diskon3: Number(r.diskon3) || 0,
        refDetailId: r.refDetailId ? Number(r.refDetailId) : null,
      };
    });
    setRows(rehydrated.length > 0 ? rehydrated : [createEmptyRow()]);
    setPendingDraft(null);
    showSnackbar('Draf transaksi berhasil dipulihkan.', 'success');
  };

  const dismissDraft = () => {
    setPendingDraft(null);
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
  };

  const virtualRows = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom =
    virtualRows.length > 0
      ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
      : 0;

  return (
    <div
      className="space-y-4"
      onKeyDown={handleFormContainerKeyDown}
    >
      {/* Administrator Edit Mode Banner */}
      {editingRecord && (
        <Alert
          severity="warning"
          icon={<Pencil className="w-4 h-4" />}
          action={
            <Button
              size="small"
              color="inherit"
              variant="outlined"
              startIcon={<X className="w-3.5 h-3.5" />}
              onClick={() => onCancelEdit?.()}
            >
              Batal Edit
            </Button>
          }
        >
          <strong>Mode Ubah Transaksi (Administrator): {editingRecord.no_bukti}</strong> — Nomor
          bukti dipertahankan; stok, HPP, dan jurnal otomatis disesuaikan ulang saat disimpan.
        </Alert>
      )}

      {/* Draft Recovery Banner */}
      {pendingDraft && !isEditMode && (
        <Alert
          severity="info"
          action={
            <div className="flex items-center gap-1.5">
              <Button size="small" color="inherit" onClick={dismissDraft}>
                Abaikan
              </Button>
              <Button size="small" variant="contained" onClick={restoreDraft}>
                Pulihkan
              </Button>
            </div>
          }
        >
          Ditemukan draf {mode === 'penjualan' ? 'penjualan' : 'pembelian'} yang belum disimpan (
          {pendingDraft.rows.filter((r) => r.barangId).length} barang).
        </Alert>
      )}

      {/* Active Section Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
            <Keyboard className="w-3.5 h-3.5 text-[#1565C0]" />
            Bagian Aktif:
          </span>
          {(
            [
              { id: 'HEADER', label: '1. Header' },
              { id: 'GRID', label: '2. Daftar Barang' },
              { id: 'PEMBAYARAN', label: '3. Pembayaran' },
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
          Tab = bagian berikutnya · Shift+Tab = bagian sebelumnya
        </div>
      </div>

      {/* ============================================================
          SECTION 1: HEADER TRANSAKSI
         ============================================================ */}
      <div
        onFocus={() => setActiveSection('HEADER')}
        className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 space-y-3.5 transition-colors ${
          activeSection === 'HEADER'
            ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
            : 'border-slate-200/80 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold font-display text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#1565C0]" />
            {mode === 'penjualan' ? 'Header Faktur Penjualan' : 'Header Faktur Pembelian'}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Isi header terlebih dahulu, lalu tekan Tab di Keterangan untuk masuk ke grid barang
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <RegionalDateField
            label="Tanggal"
            value={tanggal}
            inputRef={firstHeaderRef}
            onChange={(val) => setTanggal(val)}
          />

          <TextField
            label="No. Bukti"
            size="small"
            value={editingRecord ? editingRecord.no_bukti : 'Otomatis saat disimpan'}
            slotProps={{
              input: { readOnly: true },
              htmlInput: { tabIndex: -1 },
            }}
            sx={{
              '& .MuiInputBase-input': editingRecord
                ? { fontWeight: 700, color: 'primary.main' }
                : { color: 'text.secondary', fontStyle: 'italic' },
            }}
          />

          {mode === 'penjualan' ? (
            <FormControl size="small">
              <InputLabel>Pelanggan</InputLabel>
              <Select
                label="Pelanggan"
                value={mitraId || ''}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  if (rows.some((r) => r.barang !== null)) {
                    const plg = pelangganList.find((p) => p.id === nextVal);
                    setPendingHeaderChange({
                      field: 'mitra',
                      nextValue: nextVal,
                      label: `pelanggan ke "${plg?.nama || nextVal}"`,
                    });
                    return;
                  }
                  setMitraId(nextVal);
                  const plg = pelangganList.find((p) => p.id === nextVal);
                  setTerminId(plg?.termin_id ? String(plg.termin_id) : '');
                }}
              >
                {pelangganList.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.nama} ({p.level_harga})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          ) : (
            <FormControl size="small">
              <InputLabel>Supplier</InputLabel>
              <Select
                label="Supplier"
                value={mitraId || ''}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  if (rows.some((r) => r.barang !== null)) {
                    const sup = supplierList.find((s) => s.id === nextVal);
                    setPendingHeaderChange({
                      field: 'mitra',
                      nextValue: nextVal,
                      label: `supplier ke "${sup?.kode ? `${sup.kode} — ` : ''}${sup?.nama || nextVal}"`,
                    });
                    return;
                  }
                  setMitraId(nextVal);
                  const sup = supplierList.find((s) => s.id === nextVal);
                  setTerminId(sup?.termin_id ? String(sup.termin_id) : '');
                }}
              >
                {supplierList.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.kode ? `${s.kode} — ${s.nama}` : s.nama}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          <FormControl size="small">
            <InputLabel>{mode === 'penjualan' ? 'Gudang' : 'Gudang Masuk'}</InputLabel>
            <Select
              label={mode === 'penjualan' ? 'Gudang' : 'Gudang Masuk'}
              value={gudangId || ''}
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                if (rows.some((r) => r.barang !== null)) {
                  const g = bootstrap.gudang.find((x) => x.id === nextVal);
                  setPendingHeaderChange({
                    field: 'gudang',
                    nextValue: nextVal,
                    label: `gudang ke "${g?.nama || nextVal}"`,
                  });
                  return;
                }
                setGudangId(nextVal);
              }}
            >
              {bootstrap.gudang.map((g) => (
                <MenuItem key={g.id} value={g.id}>
                  {g.nama}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {mode === 'penjualan' ? (
            <FormControl size="small">
              <InputLabel>Sales</InputLabel>
              <Select
                label="Sales"
                value={salesId}
                onChange={(e) => setSalesId(e.target.value)}
              >
                <MenuItem value="">Tanpa Sales</MenuItem>
                {karyawanList.map((k) => (
                  <MenuItem key={k.id} value={String(k.id)}>
                    {k.nama}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          ) : (
            <TextField
              label="No. Faktur Supplier"
              size="small"
              value={noFakturSupplier}
              onChange={(e) => setNoFakturSupplier(e.target.value)}
              placeholder="Contoh: INV-SUP-001"
            />
          )}

          <FormControl size="small">
            <InputLabel>Cara Bayar</InputLabel>
            <Select
              label="Cara Bayar"
              value={caraBayar}
              onChange={(e) => {
                const nextMode = e.target.value as 'TUNAI' | 'KREDIT';
                setCaraBayar(nextMode);
                if (nextMode === 'KREDIT') {
                  setDibayar(0);
                } else {
                  setDibayar(totals.total);
                }
              }}
            >
              <MenuItem value="TUNAI">TUNAI</MenuItem>
              <MenuItem value="KREDIT">KREDIT</MenuItem>
            </Select>
          </FormControl>

          <div className="grid grid-cols-2 gap-2">
            <FormControl size="small" disabled={caraBayar !== 'KREDIT'}>
              <InputLabel>Termin</InputLabel>
              <Select
                label="Termin"
                value={terminId}
                onChange={(e) => setTerminId(e.target.value)}
              >
                <MenuItem value="">Hari ini</MenuItem>
                {bootstrap.termin.map((t) => (
                  <MenuItem key={t.id} value={String(t.id)}>
                    {t.nama} ({t.jumlah_hari}h)
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Jatuh Tempo"
              size="small"
              value={jatuhTempoStr}
              slotProps={{
                input: { readOnly: true },
                htmlInput: { tabIndex: -1 },
              }}
            />
          </div>

          <TextField
            label="Keterangan"
            size="small"
            value={keterangan}
            inputRef={lastHeaderRef}
            onChange={(e) => setKeterangan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && !e.shiftKey) {
                e.preventDefault();
                focusCellDisplay(0, 0);
              }
            }}
            placeholder="Catatan faktur (Tab → ke Grid)"
          />
        </div>
      </div>

      {/* ============================================================
          SECTION 2: GRID INPUT BARANG (EXCEL DESKTOP / CARD MOBILE)
         ============================================================ */}
      <div
        onFocus={() => setActiveSection('GRID')}
        onCopy={handleGridCopy}
        onPaste={handleGridPaste}
        className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 space-y-3 transition-colors ${
          activeSection === 'GRID'
            ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
            : 'border-slate-200/80 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
              Daftar Barang ({totals.validCount} item · {rows.length} baris)
            </h3>
            <button
              type="button"
              onClick={() => setSearchMode((p) => (p === 'NAMA' ? 'KODE' : 'NAMA'))}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              title="Tekan F4 di grid untuk mengganti mode cari"
            >
              <Search className="w-3 h-3" />
              F4 Cari: {searchMode === 'KODE' ? 'Kode' : searchMode === 'NAMA' ? 'Nama' : 'Semua'}
            </button>
            <button
              type="button"
              onClick={() => setAutoOfferQuickBarang(!autoOfferQuickBarang)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                autoOfferQuickBarang
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
              title="Tawarkan Tambah Barang Cepat otomatis jika barang tidak ditemukan saat tekan Enter"
            >
              <Sparkles className="w-3 h-3" />
              Tawar Tambah Otomatis: {autoOfferQuickBarang ? 'Aktif' : 'Nonaktif'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              color="info"
              startIcon={<Zap className="w-3.5 h-3.5" />}
              onClick={() => {
                const activeRow = rows[activeCell.row];
                const seed =
                  acQuery.trim() ||
                  (!activeRow?.barang ? activeRow?.namaInput || activeRow?.kodeInput || '' : '');
                openQuickModalForRow(activeCell.row, seed, false);
              }}
            >
              {quickBarangShortcut ? `Barang Cepat (${quickBarangShortcut})` : 'Barang Cepat'}
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                const insertAt = Math.min(activeCell.row + 1, rows.length);
                const next = applyRowInsert(rows, insertAt, createEmptyRow());
                setRows(next);
                focusCellDisplay(insertAt, 0);
              }}
            >
              {isMobile ? '+ Barang' : '+ Baris (Insert)'}
            </Button>
          </div>
        </div>

        {/* MOBILE CARD MODE */}
        {isMobile ? (
          <div className="space-y-3">
            {rows.map((row, rIdx) => {
              const unitList =
                row.barang?.satuan_list && row.barang.satuan_list.length > 0
                  ? row.barang.satuan_list
                  : row.barang
                    ? [
                        {
                          satuan_id: row.barang.satuan_dasar_id,
                          satuan_kode: row.barang.satuan_kode || 'PCS',
                          faktor_konversi: 1,
                        },
                      ]
                    : [];
              const sub = calcRowSubtotal(row, mode);
              const isReturRow = row.qty < 0;
              const errs = rowErrors[rIdx] || {};
              const isSwiped = swipedRowKey === row.key;

              return (
                <div
                  key={row.key}
                  onTouchStart={(ev) => {
                    touchStartXRef.current[row.key] = ev.touches[0].clientX;
                  }}
                  onTouchEnd={(ev) => {
                    const startX = touchStartXRef.current[row.key];
                    if (startX === undefined) return;
                    const diff = startX - ev.changedTouches[0].clientX;
                    if (diff > 55) setSwipedRowKey(row.key);
                    else if (diff < -35) setSwipedRowKey(null);
                  }}
                  className={`rounded-xl border p-3 space-y-2.5 transition-all ${
                    isReturRow
                      ? 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/25'
                      : errs.item || errs.qty
                        ? 'border-red-400 bg-red-50/50 dark:border-red-800 dark:bg-red-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-tabular font-bold text-slate-500">
                        #{rIdx + 1}
                      </span>
                      {isReturRow && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                          RETUR
                        </span>
                      )}
                      {row.barang && (
                        <span className="text-[11px] font-tabular text-slate-500">
                          Stok: {formatAngka(getStockInGudang(row.barang))} {row.barang.satuan_kode}
                        </span>
                      )}
                    </div>
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => {
                        setSwipedRowKey(null);
                        handleDeleteRow(rIdx);
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </IconButton>
                  </div>

                  {isSwiped && (
                    <div className="flex items-center justify-between bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg px-3 py-1.5 text-xs">
                      <span className="text-red-700 dark:text-red-300">Hapus baris ini?</span>
                      <div className="flex gap-1">
                        <Button size="small" onClick={() => setSwipedRowKey(null)}>
                          Batal
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          variant="contained"
                          onClick={() => {
                            setSwipedRowKey(null);
                            handleDeleteRow(rIdx);
                          }}
                        >
                          Hapus
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Search / Pick Item */}
                  <div className="relative">
                    <TextField
                      size="small"
                      fullWidth
                      label="Kode / Nama / Barcode Barang"
                      value={row.namaInput || row.kodeInput}
                      onFocus={() => {
                        setActiveCell({ row: rIdx, col: 1 });
                        setAcQuery(row.namaInput || row.kodeInput);
                        setAcOpen(true);
                      }}
                      onChange={(e) => {
                        const v = e.target.value;
                        setRows((prev) =>
                          prev.map((x, idx) =>
                            idx === rIdx
                              ? { ...x, namaInput: v, kodeInput: v, unknownQuery: undefined }
                              : x
                          )
                        );
                        setActiveCell({ row: rIdx, col: 1 });
                        setAcQuery(v);
                        setAcIndex(0);
                        setAcOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        const currentQ = (row.namaInput || row.kodeInput || '').trim();
                        if (!currentQ) return;
                        e.preventDefault();
                        const exact = findExactBarangMatch(barangList, currentQ);
                        if (exact) {
                          applyBarangToRow(rIdx, exact.item, exact.matchedBarcode);
                          return;
                        }
                        if (acMatches.length === 1) {
                          applyBarangToRow(rIdx, acMatches[0]);
                          return;
                        }
                        if (acMatches.length === 0 && autoOfferQuickBarang) {
                          offerQuickCreateForQuery(rIdx, currentQ);
                        }
                      }}
                    />
                    {acOpen && activeCell.row === rIdx && (
                      <div className="mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-y-auto z-30 relative">
                        {acMatches.length === 0 && acQuery.trim() ? (
                          <div className="px-3 py-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-800/60">
                            Barang <strong>"{acQuery.trim()}"</strong> belum terdaftar. Tekan Enter atau pilih tombol di bawah.
                          </div>
                        ) : null}
                        {acMatches.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => applyBarangToRow(rIdx, b)}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40 border-b border-slate-100 dark:border-slate-800"
                          >
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {b.nama}
                            </div>
                            <div className="text-[11px] font-tabular text-slate-500 flex justify-between">
                              <span>
                                {b.kode} · Stok {formatAngka(getStockInGudang(b))}
                              </span>
                              <span className="font-semibold text-[#1565C0]">
                                {formatRupiah(
                                  mode === 'penjualan'
                                    ? resolveUnitPrice(b, b.satuan_dasar_id)
                                    : Number(b.harga_beli || 0)
                                )}
                              </span>
                            </div>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => openQuickModalForRow(rIdx, acQuery, acMatches.length === 0 && Boolean(acQuery.trim()))}
                          className={`w-full text-left px-3 py-2.5 text-xs font-semibold flex items-center justify-between gap-1.5 ${
                            acMatches.length === 0 && acQuery.trim()
                              ? 'text-white bg-[#1565C0]'
                              : 'text-[#1565C0] dark:text-blue-300 bg-blue-50/60 dark:bg-blue-950/30'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" />
                            {acMatches.length === 0 && acQuery.trim()
                              ? `Tambah Barang Cepat: "${acQuery.trim()}"`
                              : '+ Tambah barang baru'}
                          </span>
                          {quickBarangShortcut && (
                            <span className="text-[10px] font-mono opacity-90">{quickBarangShortcut}</span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <FormControl size="small" disabled={!row.barang}>
                      <InputLabel>Satuan</InputLabel>
                      <Select
                        label="Satuan"
                        value={row.satuanId || ''}
                        onChange={(e) => {
                          const sid = Number(e.target.value);
                          setRows((prev) =>
                            prev.map((x, idx) =>
                              idx === rIdx && x.barang
                                ? {
                                    ...x,
                                    satuanId: sid,
                                    hargaSatuan: resolveUnitPrice(x.barang, sid),
                                  }
                                : x
                            )
                          );
                        }}
                      >
                        {unitList.map((u) => (
                          <MenuItem key={u.satuan_id} value={u.satuan_id}>
                            {u.satuan_kode || 'UNIT'}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>

                    <TextField
                      size="small"
                      label="Qty (minus=retur)"
                      value={row.qtyStr}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setRows((prev) =>
                          prev.map((x, idx) =>
                            idx === rIdx ? { ...x, qtyStr: raw, qty: parseQtyText(raw) } : x
                          )
                        );
                      }}
                      error={Boolean(errs.qty)}
                      helperText={errs.qty}
                    />

                    <TextField
                      size="small"
                      label={mode === 'penjualan' ? 'Harga' : 'Harga Beli'}
                      type="number"
                      value={row.hargaSatuan}
                      onChange={(e) => {
                        const v = Math.max(0, Number(e.target.value) || 0);
                        setRows((prev) =>
                          prev.map((x, idx) => (idx === rIdx ? { ...x, hargaSatuan: v } : x))
                        );
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200/70 dark:border-slate-800">
                    {isReturRow && row.barang ? (
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        onClick={() => openRefFakturPicker(rIdx)}
                      >
                        {row.refNoBukti ? `Ref: ${row.refNoBukti}` : 'Pilih Ref. Faktur'}
                      </Button>
                    ) : (
                      <span className="text-slate-500">Diskon {row.diskon1}%</span>
                    )}
                    <span
                      className={`font-tabular font-bold ${
                        sub < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatRupiah(sub)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ============================================================
             DESKTOP EXCEL-LIKE GRID
             ============================================================ */
          <div className="relative">
            <div
              ref={gridContainerRef}
              onKeyDown={handleGridKeyDown}
              className="max-h-[420px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <table className="w-full text-left border-collapse text-xs table-fixed">
                <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800/95 text-slate-600 dark:text-slate-300 shadow-xs">
                  <tr className="border-b border-slate-200 dark:border-slate-700">
                    <th style={{ width: colWidths.no }} className="py-2 px-2 relative select-none">
                      No
                    </th>
                    {[
                      { key: 'kode', label: 'Kode' },
                      { key: 'nama', label: 'Nama Barang' },
                      { key: 'satuan', label: 'Satuan' },
                      { key: 'qty', label: 'Qty', align: 'right' },
                      {
                        key: 'harga',
                        label: mode === 'penjualan' ? 'Harga' : 'Harga Beli',
                        align: 'right',
                      },
                      ...(mode === 'penjualan'
                        ? [{ key: 'd1', label: 'Diskon %', align: 'right' }]
                        : [
                            { key: 'd1', label: 'D1 %', align: 'right' },
                            { key: 'd2', label: 'D2 %', align: 'right' },
                            { key: 'd3', label: 'D3 %', align: 'right' },
                          ]),
                      ...(kodeModalConfig.aktif
                        ? [{ key: 'kodeModal', label: 'Kode Modal', align: 'center' }]
                        : []),
                      { key: 'subtotal', label: 'Subtotal', align: 'right' },
                      { key: 'stok', label: 'Stok', align: 'right' },
                      ...(totals.hasReturRows
                        ? [{ key: 'ref', label: 'Ref. Faktur' }]
                        : []),
                    ].map((col) => (
                      <th
                        key={col.key}
                        style={{ width: colWidths[col.key] }}
                        className={`py-2 px-2 relative select-none font-semibold ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {col.label}
                        <span
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            startColumnResize(col.key, ev.clientX);
                          }}
                          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#1565C0]/50"
                          title="Geser untuk ubah lebar kolom"
                        />
                      </th>
                    ))}
                    <th style={{ width: colWidths.hapus }} className="py-2 px-2 text-center">
                      Hapus
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {paddingTop > 0 && (
                    <tr>
                      <td colSpan={20} style={{ height: paddingTop }} />
                    </tr>
                  )}

                  {virtualRows.map((vRow) => {
                    const rIdx = vRow.index;
                    const row = rows[rIdx];
                    if (!row) return null;

                    const isActiveRow = activeSection === 'GRID' && activeCell.row === rIdx;
                    const isMultiSelected = selectedRows.has(rIdx) && selectedRows.size > 1;
                    const isReturRow = row.qty < 0;
                    const errs = rowErrors[rIdx] || {};
                    const unitList =
                      row.barang?.satuan_list && row.barang.satuan_list.length > 0
                        ? row.barang.satuan_list
                        : row.barang
                          ? [
                              {
                                satuan_id: row.barang.satuan_dasar_id,
                                satuan_kode: row.barang.satuan_kode || 'PCS',
                                faktor_konversi: 1,
                              },
                            ]
                          : [];
                    const activeUnit = unitList.find((u) => u.satuan_id === row.satuanId);
                    const faktor = activeUnit?.faktor_konversi || 1;
                    const stockBase = getStockInGudang(row.barang);
                    const stockDisplay = faktor > 0 ? stockBase / faktor : stockBase;
                    const subtotal = calcRowSubtotal(row, mode);

                    const headerDiscFactor = 1 - (Number(diskonPersen) || 0) / 100;
                    const ppnFactor = 1 + (Number(ppnPersen) || 0) / 100;
                    const qtyDasarRow = Math.max(
                      0.0001,
                      Math.abs(row.qty) * Math.max(0.0001, faktor)
                    );
                    const projectedModalUnit =
                      mode === 'pembelian' && row.qty > 0 && row.hargaSatuan > 0
                        ? (Math.abs(subtotal) * headerDiscFactor * ppnFactor) / qtyDasarRow
                        : null;
                    const modalValue =
                      projectedModalUnit !== null
                        ? projectedModalUnit
                        : (row.barang?.hpp_terakhir ?? row.barang?.harga_beli ?? null);
                    const rowKodeModal =
                      projectedModalUnit !== null
                        ? encodeKodeModal(projectedModalUnit, kodeModalConfig)
                        : row.barang?.kode_modal ||
                          (modalValue !== null && modalValue > 0
                            ? encodeKodeModal(modalValue, kodeModalConfig)
                            : '—');

                    const cellHighlightClass = (colIdx: number, hasErr?: boolean) => {
                      const isActive = isActiveRow && activeCell.col === colIdx;
                      if (hasErr) {
                        return isActive
                          ? 'ring-2 ring-red-600 ring-inset bg-red-50/80 dark:bg-red-950/40'
                          : 'ring-1 ring-red-500 ring-inset bg-red-50/50 dark:bg-red-950/25';
                      }
                      if (isActive) {
                        return 'ring-2 ring-[#1565C0] ring-inset bg-white dark:bg-slate-900 shadow-xs';
                      }
                      return 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40';
                    };

                    const isEditingCol = (colIdx: number) =>
                      editingCell?.row === rIdx && editingCell?.col === colIdx;

                    return (
                      <tr
                        key={row.key}
                        className={`transition-colors ${
                          isReturRow
                            ? 'bg-rose-50/80 dark:bg-rose-950/30'
                            : isMultiSelected
                              ? 'bg-sky-100/70 dark:bg-sky-900/30'
                              : isActiveRow
                                ? 'bg-blue-50/60 dark:bg-blue-950/25'
                                : 'bg-white dark:bg-[#111827]'
                        }`}
                      >
                        {/* No */}
                        <td
                          onClick={(ev) => {
                            if (ev.shiftKey) {
                              const minR = Math.min(anchorRow, rIdx);
                              const maxR = Math.max(anchorRow, rIdx);
                              const next = new Set<number>();
                              for (let i = minR; i <= maxR; i += 1) next.add(i);
                              setSelectedRows(next);
                            } else {
                              setAnchorRow(rIdx);
                              setSelectedRows(new Set([rIdx]));
                            }
                            focusCellDisplay(rIdx, 0);
                          }}
                          className="py-1.5 px-2 font-tabular text-slate-500 cursor-pointer select-none"
                        >
                          <div className="flex items-center gap-1">
                            <span>{rIdx + 1}</span>
                            {isReturRow && (
                              <span
                                title="Baris Retur"
                                className="px-1 py-0.2 rounded bg-rose-600 text-white text-[9px] font-bold"
                              >
                                R
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Col 0: Kode */}
                        <td className={`p-0 relative ${cellHighlightClass(0, Boolean(errs.item))}`}>
                          <Tooltip title={errs.item || ''} disableHoverListener={!errs.item}>
                            <div
                              ref={(el) => {
                                if (el) cellDisplayRefs.current.set(`${rIdx}-0`, el);
                                else cellDisplayRefs.current.delete(`${rIdx}-0`);
                              }}
                              tabIndex={isActiveRow && activeCell.col === 0 && !editingCell ? 0 : -1}
                              onClick={() => focusCellDisplay(rIdx, 0)}
                              onDoubleClick={() => enterCellEdit(rIdx, 0)}
                              className="w-full h-9 px-2 flex items-center font-tabular outline-none cursor-cell truncate"
                            >
                              {isEditingCol(0) ? (
                                <input
                                  ref={(el) => {
                                    if (el) cellInputRefs.current.set(`${rIdx}-0`, el);
                                    else cellInputRefs.current.delete(`${rIdx}-0`);
                                  }}
                                  value={row.kodeInput}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setRows((prev) =>
                                      prev.map((x, idx) =>
                                        idx === rIdx
                                          ? { ...x, kodeInput: val, unknownQuery: undefined }
                                          : x
                                      )
                                    );
                                    setAcQuery(val);
                                    setAcIndex(0);
                                    setAcOpen(true);
                                  }}
                                  className="w-full h-7 bg-transparent outline-none font-tabular text-xs"
                                  placeholder="Kode / scan..."
                                />
                              ) : (
                                <span
                                  className={`truncate ${
                                    errs.item
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  {row.kodeInput || (
                                    <span className="text-slate-400 italic">kode...</span>
                                  )}
                                </span>
                              )}
                            </div>
                          </Tooltip>
                        </td>

                        {/* Col 1: Nama Barang */}
                        <td className={`p-0 relative ${cellHighlightClass(1, Boolean(errs.item))}`}>
                          <Tooltip title={errs.item || ''} disableHoverListener={!errs.item}>
                            <div
                              ref={(el) => {
                                if (el) cellDisplayRefs.current.set(`${rIdx}-1`, el);
                                else cellDisplayRefs.current.delete(`${rIdx}-1`);
                              }}
                              tabIndex={isActiveRow && activeCell.col === 1 && !editingCell ? 0 : -1}
                              onClick={() => focusCellDisplay(rIdx, 1)}
                              onDoubleClick={() => enterCellEdit(rIdx, 1)}
                              className="w-full h-9 px-2 flex items-center justify-between gap-1 outline-none cursor-cell"
                            >
                              {isEditingCol(1) ? (
                                <input
                                  ref={(el) => {
                                    if (el) cellInputRefs.current.set(`${rIdx}-1`, el);
                                    else cellInputRefs.current.delete(`${rIdx}-1`);
                                  }}
                                  value={row.namaInput}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setRows((prev) =>
                                      prev.map((x, idx) =>
                                        idx === rIdx
                                          ? { ...x, namaInput: val, unknownQuery: undefined }
                                          : x
                                      )
                                    );
                                    setAcQuery(val);
                                    setAcIndex(0);
                                    setAcOpen(true);
                                  }}
                                  className="w-full h-7 bg-transparent outline-none text-xs"
                                  placeholder="Ketik nama barang..."
                                />
                              ) : (
                                <>
                                  <span
                                    className={`truncate font-medium ${
                                      errs.item
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {row.namaInput || (
                                      <span className="text-slate-400 font-normal italic">
                                        Ketik/Enter cari barang...
                                      </span>
                                    )}
                                  </span>
                                  {isReturRow && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
                                      RETUR
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </Tooltip>
                        </td>

                        {/* Col 2: Satuan */}
                        <td className={`p-0 ${cellHighlightClass(2)}`}>
                          <div
                            ref={(el) => {
                              if (el) cellDisplayRefs.current.set(`${rIdx}-2`, el);
                              else cellDisplayRefs.current.delete(`${rIdx}-2`);
                            }}
                            tabIndex={isActiveRow && activeCell.col === 2 && !editingCell ? 0 : -1}
                            onClick={() => focusCellDisplay(rIdx, 2)}
                            onDoubleClick={() => enterCellEdit(rIdx, 2)}
                            className="w-full h-9 px-1.5 flex items-center outline-none cursor-pointer"
                          >
                            {row.barang ? (
                              <select
                                ref={(el) => {
                                  if (el) cellInputRefs.current.set(`${rIdx}-2`, el);
                                  else cellInputRefs.current.delete(`${rIdx}-2`);
                                }}
                                tabIndex={-1}
                                value={row.satuanId}
                                onChange={(e) => {
                                  const sid = Number(e.target.value);
                                  setRows((prev) =>
                                    prev.map((x, idx) =>
                                      idx === rIdx && x.barang
                                        ? {
                                            ...x,
                                            satuanId: sid,
                                            hargaSatuan: resolveUnitPrice(x.barang, sid),
                                          }
                                        : x
                                    )
                                  );
                                  focusCellDisplay(rIdx, 2);
                                }}
                                className="w-full h-7 bg-transparent outline-none text-xs cursor-pointer"
                              >
                                {unitList.map((u) => (
                                  <option
                                    key={u.satuan_id}
                                    value={u.satuan_id}
                                    className="bg-white dark:bg-slate-900"
                                  >
                                    {u.satuan_kode || 'UNIT'} (×{u.faktor_konversi})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-slate-400 px-1">—</span>
                            )}
                          </div>
                        </td>

                        {/* Col 3: Qty */}
                        <td className={`p-0 ${cellHighlightClass(3, Boolean(errs.qty))}`}>
                          <Tooltip title={errs.qty || ''} disableHoverListener={!errs.qty}>
                            <div
                              ref={(el) => {
                                if (el) cellDisplayRefs.current.set(`${rIdx}-3`, el);
                                else cellDisplayRefs.current.delete(`${rIdx}-3`);
                              }}
                              tabIndex={isActiveRow && activeCell.col === 3 && !editingCell ? 0 : -1}
                              onClick={() => focusCellDisplay(rIdx, 3)}
                              onDoubleClick={() => enterCellEdit(rIdx, 3)}
                              className="w-full h-9 px-2 flex items-center justify-end outline-none cursor-cell"
                            >
                              {isEditingCol(3) ? (
                                <input
                                  ref={(el) => {
                                    if (el) cellInputRefs.current.set(`${rIdx}-3`, el);
                                    else cellInputRefs.current.delete(`${rIdx}-3`);
                                  }}
                                  value={row.qtyStr}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setRows((prev) =>
                                      prev.map((x, idx) =>
                                        idx === rIdx
                                          ? { ...x, qtyStr: raw, qty: parseQtyText(raw) }
                                          : x
                                      )
                                    );
                                  }}
                                  className="w-full h-7 bg-transparent outline-none text-right font-tabular text-xs"
                                />
                              ) : (
                                <span
                                  className={`font-tabular font-semibold ${
                                    row.qty < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : errs.qty
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  {formatAngka(row.qty)}
                                </span>
                              )}
                            </div>
                          </Tooltip>
                        </td>

                        {/* Col 4: Harga */}
                        <td className={`p-0 ${cellHighlightClass(4)}`}>
                          <div
                            ref={(el) => {
                              if (el) cellDisplayRefs.current.set(`${rIdx}-4`, el);
                              else cellDisplayRefs.current.delete(`${rIdx}-4`);
                            }}
                            tabIndex={isActiveRow && activeCell.col === 4 && !editingCell ? 0 : -1}
                            onClick={() => focusCellDisplay(rIdx, 4)}
                            onDoubleClick={() => enterCellEdit(rIdx, 4)}
                            className="w-full h-9 px-2 flex items-center justify-end outline-none cursor-cell"
                          >
                            {isEditingCol(4) ? (
                              <input
                                ref={(el) => {
                                  if (el) cellInputRefs.current.set(`${rIdx}-4`, el);
                                  else cellInputRefs.current.delete(`${rIdx}-4`);
                                }}
                                type="number"
                                min={0}
                                value={row.hargaSatuan}
                                onChange={(e) => {
                                  const v = Math.max(0, parseFloat(e.target.value) || 0);
                                  setRows((prev) =>
                                    prev.map((x, idx) =>
                                      idx === rIdx ? { ...x, hargaSatuan: v } : x
                                    )
                                  );
                                }}
                                className="w-full h-7 bg-transparent outline-none text-right font-tabular text-xs"
                              />
                            ) : (
                              <span className="font-tabular">{formatRupiah(row.hargaSatuan)}</span>
                            )}
                          </div>
                        </td>

                        {/* Col 5: Diskon % / D1 % */}
                        <td className={`p-0 ${cellHighlightClass(5)}`}>
                          <div
                            ref={(el) => {
                              if (el) cellDisplayRefs.current.set(`${rIdx}-5`, el);
                              else cellDisplayRefs.current.delete(`${rIdx}-5`);
                            }}
                            tabIndex={isActiveRow && activeCell.col === 5 && !editingCell ? 0 : -1}
                            onClick={() => focusCellDisplay(rIdx, 5)}
                            onDoubleClick={() => enterCellEdit(rIdx, 5)}
                            className="w-full h-9 px-2 flex items-center justify-end outline-none cursor-cell"
                          >
                            {isEditingCol(5) ? (
                              <input
                                ref={(el) => {
                                  if (el) cellInputRefs.current.set(`${rIdx}-5`, el);
                                  else cellInputRefs.current.delete(`${rIdx}-5`);
                                }}
                                type="number"
                                min={0}
                                max={100}
                                value={row.diskon1}
                                onChange={(e) => {
                                  const v = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                                  setRows((prev) =>
                                    prev.map((x, idx) => (idx === rIdx ? { ...x, diskon1: v } : x))
                                  );
                                }}
                                className="w-full h-7 bg-transparent outline-none text-right font-tabular text-xs"
                              />
                            ) : (
                              <span className="font-tabular">{row.diskon1}%</span>
                            )}
                          </div>
                        </td>

                        {/* Col 6 & 7: D2 % and D3 % for pembelian */}
                        {mode === 'pembelian' && (
                          <>
                            <td className={`p-0 ${cellHighlightClass(6)}`}>
                              <div
                                ref={(el) => {
                                  if (el) cellDisplayRefs.current.set(`${rIdx}-6`, el);
                                  else cellDisplayRefs.current.delete(`${rIdx}-6`);
                                }}
                                tabIndex={isActiveRow && activeCell.col === 6 && !editingCell ? 0 : -1}
                                onClick={() => focusCellDisplay(rIdx, 6)}
                                onDoubleClick={() => enterCellEdit(rIdx, 6)}
                                className="w-full h-9 px-2 flex items-center justify-end outline-none cursor-cell"
                              >
                                {isEditingCol(6) ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${rIdx}-6`, el);
                                      else cellInputRefs.current.delete(`${rIdx}-6`);
                                    }}
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={row.diskon2}
                                    onChange={(e) => {
                                      const v = Math.min(
                                        100,
                                        Math.max(0, parseFloat(e.target.value) || 0)
                                      );
                                      setRows((prev) =>
                                        prev.map((x, idx) =>
                                          idx === rIdx ? { ...x, diskon2: v } : x
                                        )
                                      );
                                    }}
                                    className="w-full h-7 bg-transparent outline-none text-right font-tabular text-xs"
                                  />
                                ) : (
                                  <span className="font-tabular">{row.diskon2}%</span>
                                )}
                              </div>
                            </td>

                            <td className={`p-0 ${cellHighlightClass(7)}`}>
                              <div
                                ref={(el) => {
                                  if (el) cellDisplayRefs.current.set(`${rIdx}-7`, el);
                                  else cellDisplayRefs.current.delete(`${rIdx}-7`);
                                }}
                                tabIndex={isActiveRow && activeCell.col === 7 && !editingCell ? 0 : -1}
                                onClick={() => focusCellDisplay(rIdx, 7)}
                                onDoubleClick={() => enterCellEdit(rIdx, 7)}
                                className="w-full h-9 px-2 flex items-center justify-end outline-none cursor-cell"
                              >
                                {isEditingCol(7) ? (
                                  <input
                                    ref={(el) => {
                                      if (el) cellInputRefs.current.set(`${rIdx}-7`, el);
                                      else cellInputRefs.current.delete(`${rIdx}-7`);
                                    }}
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={row.diskon3}
                                    onChange={(e) => {
                                      const v = Math.min(
                                        100,
                                        Math.max(0, parseFloat(e.target.value) || 0)
                                      );
                                      setRows((prev) =>
                                        prev.map((x, idx) =>
                                          idx === rIdx ? { ...x, diskon3: v } : x
                                        )
                                      );
                                    }}
                                    className="w-full h-7 bg-transparent outline-none text-right font-tabular text-xs"
                                  />
                                ) : (
                                  <span className="font-tabular">{row.diskon3}%</span>
                                )}
                              </div>
                            </td>
                          </>
                        )}

                        {/* Kode Modal (read-only) */}
                        {kodeModalConfig.aktif && (
                          <td className="py-1.5 px-2 text-center font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {row.barang ? (
                              <Tooltip
                                title={
                                  canViewModalCost && modalValue !== null
                                    ? projectedModalUnit !== null
                                      ? `Modal jadi (inc. diskon & PPN): ${formatRupiah(Math.round(projectedModalUnit))}`
                                      : `Modal asli: ${formatRupiah(modalValue)}`
                                    : 'Kode Modal'
                                }
                              >
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                  {rowKodeModal}
                                </span>
                              </Tooltip>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}

                        {/* Subtotal */}
                        <td
                          className={`py-1.5 px-2 text-right font-tabular font-semibold ${
                            subtotal < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {row.barang ? formatRupiah(subtotal) : '—'}
                        </td>

                        {/* Stok (read-only) */}
                        <td className="py-1.5 px-2 text-right font-tabular text-slate-500 dark:text-slate-400">
                          {row.barang ? formatAngka(Math.round(stockDisplay * 100) / 100) : '—'}
                        </td>

                        {/* Ref Faktur (shown when any return row exists) */}
                        {totals.hasReturRows && (
                          <td className="py-1 px-1.5">
                            {isReturRow && row.barang ? (
                              <button
                                type="button"
                                onClick={() => openRefFakturPicker(rIdx)}
                                className="w-full text-left px-2 py-1 rounded border border-rose-300 dark:border-rose-700 text-[11px] font-tabular text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 truncate"
                              >
                                {row.refNoBukti || 'Pilih Ref. Faktur...'}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        )}

                        {/* Delete */}
                        <td className="py-1 px-1 text-center">
                          <Tooltip title="Hapus baris">
                            <IconButton
                              size="small"
                              color="error"
                              tabIndex={-1}
                              onClick={() => handleDeleteRow(rIdx)}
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
                      <td colSpan={20} style={{ height: paddingBottom }} />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Autocomplete Dropdown (Desktop) */}
            {acOpen && (
              <div className="mt-1.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 shadow-xl z-30 overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    Saran Barang (Baris {activeCell.row + 1}) — ↑↓ pilih · Enter/Tab pakai &amp; tetap di baris · Esc tutup
                  </span>
                  <span className="font-semibold text-[#1565C0] dark:text-blue-300">
                    Maks. 10 hasil
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {acMatches.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200">
                      Barang <strong>"{acQuery}"</strong> belum ditemukan di master.{' '}
                      {autoOfferQuickBarang
                        ? 'Tekan Enter untuk langsung menawarkan Tambah Barang Cepat.'
                        : 'Klik tombol di bawah untuk menambahkannya.'}
                    </div>
                  ) : (
                    acMatches.map((b, idx) => {
                      const highlighted = idx === acIndex;
                      const previewPrice =
                        mode === 'penjualan'
                          ? resolveUnitPrice(b, b.satuan_dasar_id)
                          : Number(b.harga_beli || 0);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            applyBarangToRow(activeCell.row, b);
                            focusCellDisplay(activeCell.row, activeCell.col);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-3 transition-colors ${
                            highlighted
                              ? 'bg-blue-50 dark:bg-blue-950/50 text-[#1565C0] dark:text-blue-200'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {highlightMatch(b.nama, acQuery)}
                            </div>
                            <div className="text-[11px] font-tabular text-slate-500 dark:text-slate-400">
                              Kode: {highlightMatch(b.kode, acQuery)}
                              {b.barcode ? <> · Barcode: {highlightMatch(b.barcode, acQuery)}</> : null}
                              {' · '}Stok: {formatAngka(getStockInGudang(b))} {b.satuan_kode}
                            </div>
                          </div>
                          <div className="text-right font-tabular font-bold shrink-0">
                            {formatRupiah(previewPrice)}
                          </div>
                        </button>
                      );
                    })
                  )}
                  <button
                    type="button"
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      openQuickModalForRow(
                        activeCell.row,
                        acQuery,
                        acMatches.length === 0 && Boolean(acQuery.trim())
                      );
                    }}
                    className={`w-full text-left px-3 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                      acMatches.length === 0 && acQuery.trim()
                        ? 'bg-[#1565C0] text-white hover:bg-[#1255A3]'
                        : 'text-[#1565C0] dark:text-blue-300 bg-blue-50/60 dark:bg-blue-950/30 hover:bg-blue-100/70 dark:hover:bg-blue-900/40'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      {acMatches.length === 0 && acQuery.trim()
                        ? `Tambah Barang Cepat: "${acQuery.trim()}" (Tekan Enter)`
                        : '+ Tambah barang baru (Barang Cepat)'}
                    </span>
                    {quickBarangShortcut && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                        {quickBarangShortcut}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Helper Bar Below Grid */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
          <span>
            Insert = tambah baris | Del = hapus baris | ← ↑ ↓ → = pindah sel | Enter = edit/lanjut
            {quickBarangShortcut ? ` | ${quickBarangShortcut} = Barang Cepat` : ''} | Tab = ke Pembayaran
          </span>
          <span className="inline-flex items-center gap-1">
            <Copy className="w-3 h-3" />
            Shift+Klik/Panah + Ctrl+C / Ctrl+V untuk salin-tempel Excel
          </span>
        </div>
      </div>

      {/* ============================================================
          SECTION 3: FOOTER TOTAL & PEMBAYARAN
         ============================================================ */}
      <div
        onFocus={() => setActiveSection('PEMBAYARAN')}
        className={`bg-white dark:bg-[#111827] rounded-2xl border p-4 sm:p-5 space-y-4 transition-colors ${
          activeSection === 'PEMBAYARAN'
            ? 'border-[#1565C0] ring-1 ring-[#1565C0]/30'
            : 'border-slate-200/80 dark:border-slate-800'
        }`}
      >
        {totals.total < 0 && caraBayar === 'TUNAI' && (
          <Alert severity="warning" icon={<RotateCcw className="w-4 h-4" />}>
            <strong>Kembalikan uang sebesar {formatRupiah(Math.abs(totals.total))}</strong> (dicatat
            otomatis sebagai transaksi kas {mode === 'penjualan' ? 'keluar' : 'masuk'}).
          </Alert>
        )}

        {totals.total < 0 && caraBayar === 'KREDIT' && (
          <Alert severity="info" icon={<AlertTriangle className="w-4 h-4" />}>
            Nilai retur netto <strong>{formatRupiah(Math.abs(totals.total))}</strong> akan mengurangi
            saldo {mode === 'penjualan' ? 'piutang pelanggan' : 'hutang supplier'}.
          </Alert>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <TextField
              label="Diskon Nota (%)"
              type="number"
              size="small"
              inputRef={firstFooterRef}
              value={diskonPersen}
              onChange={(e) =>
                setDiskonPersen(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))
              }
              onKeyDown={(e) => {
                if (e.key === 'Tab' && e.shiftKey) {
                  e.preventDefault();
                  focusCellDisplay(activeCell.row, activeCell.col);
                }
              }}
            />

            <TextField
              label="PPN (%)"
              type="number"
              size="small"
              value={ppnPersen}
              onChange={(e) =>
                setPpnPersen(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))
              }
            />

            <TextField
              label={
                caraBayar === 'TUNAI'
                  ? totals.total < 0
                    ? 'Pengembalian Tunai'
                    : 'Dibayar (Rp)'
                  : 'Uang Muka / DP'
              }
              type="number"
              size="small"
              value={dibayar}
              onChange={(e) => setDibayar(parseFloat(e.target.value) || 0)}
            />
          </div>

          <div className="lg:col-span-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-1 text-xs font-tabular">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal</span>
              <span className={totals.subtotal < 0 ? 'text-rose-600 font-semibold' : ''}>
                {formatRupiah(totals.subtotal)}
              </span>
            </div>
            {totals.diskonNominal !== 0 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Diskon ({diskonPersen}%)</span>
                <span>-{formatRupiah(totals.diskonNominal)}</span>
              </div>
            )}
            {totals.ppnNominal !== 0 && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>PPN ({ppnPersen}%)</span>
                <span>{formatRupiah(totals.ppnNominal)}</span>
              </div>
            )}
            <div
              className={`flex justify-between text-sm font-bold pt-1 border-t border-slate-200 dark:border-slate-800 ${
                totals.total < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-[#1565C0] dark:text-blue-300'
              }`}
            >
              <span>{totals.total < 0 ? 'Total Retur' : 'Grand Total'}</span>
              <span>{formatRupiah(totals.total)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>
                {caraBayar === 'TUNAI'
                  ? 'Kembalian'
                  : mode === 'penjualan'
                    ? 'Sisa Piutang'
                    : 'Sisa Hutang'}
              </span>
              <span className="font-semibold">
                {formatRupiah(caraBayar === 'TUNAI' ? totals.kembalian : totals.sisaTagihan)}
              </span>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-wrap items-center justify-end gap-2">
            {mode === 'pembelian' && (!editingRecord || editingRecord.status === 'DRAFT') && (
              <Button
                variant="outlined"
                disabled={saving || totals.validCount === 0}
                onClick={() => handleSubmit({ status: 'DRAFT' })}
              >
                {editingRecord ? 'Simpan Perubahan Draft' : 'Simpan Draft'}
              </Button>
            )}

            <Button
              variant="contained"
              startIcon={<Save className="w-4 h-4" />}
              disabled={saving || totals.validCount === 0}
              onClick={() => handleSubmit({ status: 'POSTED' })}
            >
              {saving
                ? 'Menyimpan...'
                : editingRecord
                  ? 'Simpan Perubahan (Ctrl+S)'
                  : 'Simpan (Ctrl+S)'}
            </Button>

            {!isEditMode && (
              <Button
                variant="contained"
                color="secondary"
                disabled={saving || totals.validCount === 0}
                onClick={() => handleSubmit({ status: 'POSTED', resetAfter: true })}
              >
                Simpan &amp; Baru (Ctrl+Enter)
              </Button>
            )}

            <Button
              variant="text"
              color="inherit"
              onClick={() => {
                if (isEditMode) {
                  onCancelEdit?.();
                } else {
                  handleReset();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && !e.shiftKey) {
                  e.preventDefault();
                  setActiveSection('HEADER');
                  requestAnimationFrame(() => firstHeaderRef.current?.focus());
                }
              }}
            >
              {isEditMode ? 'Batal Edit' : 'Batal (Esc)'}
            </Button>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2 flex justify-between">
          <span>Tab = bagian berikutnya | Shift+Tab = bagian sebelumnya</span>
          <span>Ctrl+S = Simpan | Ctrl+Enter = Simpan &amp; Baru</span>
        </div>
      </div>

      {/* Confirm Header Change Dialog */}
      <Dialog open={Boolean(pendingHeaderChange)} onClose={() => setPendingHeaderChange(null)}>
        <DialogTitle className="font-display font-bold">Hitung Ulang Harga &amp; Stok?</DialogTitle>
        <DialogContent>
          <DialogContentText className="text-sm">
            Anda akan mengubah {pendingHeaderChange?.label}. Harga satuan dan tampilan stok barang
            di grid akan diperbarui mengikuti pilihan baru. Lanjutkan?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingHeaderChange(null)}>Batal</Button>
          <Button variant="contained" onClick={applyConfirmedHeaderChange}>
            Ya, Perbarui
          </Button>
        </DialogActions>
      </Dialog>

      {/* Reference Invoice Picker Dialog for Return Lines */}
      <Dialog
        open={refPickerRowIdx !== null}
        onClose={() => setRefPickerRowIdx(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle className="font-display font-bold flex items-center gap-2 text-base">
          <History className="w-4 h-4 text-[#1565C0]" />
          Pilih Referensi Faktur Asal (Opsional)
        </DialogTitle>
        <DialogContent>
          {refLoading ? (
            <div className="py-6 text-center text-xs text-slate-500">Memuat riwayat faktur...</div>
          ) : refOptions.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Tidak ditemukan faktur historis barang ini untuk {mode === 'penjualan' ? 'pelanggan' : 'supplier'} terpilih.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-2">No. Faktur</th>
                    <th className="py-2 px-2">Tanggal</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">Harga Satuan</th>
                    <th className="py-2 pl-2 text-right">Pilih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {refOptions.map((opt) => (
                    <tr key={opt.detail_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 pr-2 font-tabular font-semibold">{opt.no_bukti}</td>
                      <td className="py-2 px-2 font-tabular">{formatTanggal(opt.tanggal)}</td>
                      <td className="py-2 px-2 text-right font-tabular">
                        {formatAngka(opt.qty)} {opt.satuan_kode}
                      </td>
                      <td className="py-2 px-2 text-right font-tabular">
                        {formatRupiah(opt.harga_satuan)}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => {
                            if (refPickerRowIdx !== null) {
                              setRows((prev) =>
                                prev.map((r, idx) =>
                                  idx === refPickerRowIdx
                                    ? {
                                        ...r,
                                        satuanId: opt.satuan_id,
                                        hargaSatuan: opt.harga_satuan,
                                        refDetailId: opt.detail_id,
                                        refNoBukti: opt.no_bukti,
                                      }
                                    : r
                                )
                              );
                            }
                            setRefPickerRowIdx(null);
                          }}
                        >
                          Pakai Harga
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
        <DialogActions>
          {refPickerRowIdx !== null && rows[refPickerRowIdx]?.refDetailId && (
            <Button
              color="error"
              onClick={() => {
                if (refPickerRowIdx !== null) {
                  setRows((prev) =>
                    prev.map((r, idx) =>
                      idx === refPickerRowIdx
                        ? { ...r, refDetailId: null, refNoBukti: '' }
                        : r
                    )
                  );
                }
                setRefPickerRowIdx(null);
              }}
            >
              Hapus Referensi
            </Button>
          )}
          <Button onClick={() => setRefPickerRowIdx(null)}>Tutup</Button>
        </DialogActions>
      </Dialog>

      {/* Auto-Offer Dialog when typed/scanned barang does not exist */}
      <Dialog
        open={Boolean(pendingQuickOffer)}
        onClose={() => {
          const target = pendingQuickOffer;
          setPendingQuickOffer(null);
          if (target) {
            enterCellEdit(target.rowIdx, activeCell.col === 0 ? 0 : 1);
          }
        }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle className="font-display font-bold flex items-center gap-2 text-base">
          <Zap className="w-4 h-4 text-[#1565C0]" />
          Barang Belum Terdaftar
        </DialogTitle>
        <DialogContent className="space-y-3">
          <DialogContentText className="text-sm">
            Barang dengan kata kunci/barcode{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              "{pendingQuickOffer?.query}"
            </strong>{' '}
            belum ada di data master. Tambahkan langsung dengan Tambah Barang Cepat agar otomatis masuk ke faktur?
          </DialogContentText>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={skipOfferConfirm}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSkipOfferConfirm(checked);
                  try {
                    localStorage.setItem(
                      'toko_skip_offer_confirm_quick_barang',
                      checked ? 'true' : 'false'
                    );
                  } catch {
                    // ignore
                  }
                }}
              />
            }
            label={
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Lain kali langsung buka Tambah Barang Cepat tanpa tanya lagi
              </span>
            }
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              const target = pendingQuickOffer;
              setPendingQuickOffer(null);
              if (target) {
                enterCellEdit(target.rowIdx, activeCell.col === 0 ? 0 : 1);
              }
            }}
          >
            Batal / Ubah (Esc)
          </Button>
          <Button
            variant="contained"
            autoFocus
            startIcon={<Zap className="w-4 h-4" />}
            onClick={() => {
              if (!pendingQuickOffer) return;
              openQuickModalForRow(pendingQuickOffer.rowIdx, pendingQuickOffer.query, true);
            }}
          >
            Ya, Tambah Barang Cepat (Enter)
          </Button>
        </DialogActions>
      </Dialog>

      {/* Quick Add Barang Modal */}
      <BarangCepatQuickModal
        open={quickModalOpen}
        initialNama={quickModalInitName}
        initialBarcode={quickModalInitBarcode}
        autoOfferQuery={quickModalAutoOfferQuery}
        onClose={() => setQuickModalOpen(false)}
        onCreated={async (createdItem) => {
          await onReloadBarang?.();
          applyBarangToRow(quickModalTargetRow, createdItem);
          focusCellDisplay(quickModalTargetRow, 3);
        }}
      />
    </div>
  );
}
