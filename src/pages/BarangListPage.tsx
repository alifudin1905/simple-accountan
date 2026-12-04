import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputAdornment,
  InputLabel,
  Menu,
  MenuItem,
  Select,
  Skeleton,
  TextField,
  Tooltip,
} from '@mui/material';
import {
  columnSizingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
  type ColumnVisibilityState,
  type SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownUp,
  Calculator,
  Check,
  Columns3,
  Download,
  Edit,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { getBarangFieldValue } from '../../shared/barangCustomFields.ts';
import { BarangFormDialog } from '../components/BarangFormDialog.tsx';
import { apiFetch } from '../lib/api.ts';
import { formatAngka, formatRupiah } from '../lib/format.ts';
import { hasModuleAccess, useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, MasterBootstrap, SupplierItem } from '../types/master.ts';

type BaseCostMode = 'harga_beli' | 'hpp_terakhir';
type RoundingStep = 0 | 100 | 500 | 1000;

interface DraftSimulation {
  marginPercent: number;
  rounding: RoundingStep;
  simulatedPrice: number;
}

interface UndoEntry {
  appliedAt: number;
  items: Array<{ id: number; kode: string; nama: string; harga_jual_lama: number; harga_jual_baru: number }>;
}

const DRAFT_STORAGE_KEY = 'toko_simulasi_harga_draft';

const barangTableFeatures = tableFeatures({
  rowSortingFeature,
  columnVisibilityFeature,
  columnSizingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

const columnHelper = createColumnHelper<typeof barangTableFeatures, BarangItem>();

function roundPrice(raw: number, step: RoundingStep): number {
  if (raw <= 0) return 0;
  if (step === 0) return Math.round(raw);
  return Math.round(raw / step) * step;
}

function calcMarginPercent(price: number, baseCost: number): number {
  if (baseCost <= 0) return 0;
  return Number((((price - baseCost) / baseCost) * 100).toFixed(2));
}

function readDraftStorage(): Record<number, DraftSimulation> {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<number, DraftSimulation>;
  } catch {
    return {};
  }
}

export function BarangListPage() {
  const showSnackbar = useAppStore((s) => s.showSnackbar);
  const user = useAppStore((s) => s.user);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangFieldsConfig = useAppStore((s) => s.barangFieldsConfig);

  const [items, setItems] = useState<BarangItem[]>([]);
  const [canViewModalCost, setCanViewModalCost] = useState<boolean>(() =>
    hasModuleAccess(user, 'LIHAT_HARGA_MODAL', 'bisa_lihat')
  );
  const [revealRawCost, setRevealRawCost] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [bootstrap, setBootstrap] = useState<MasterBootstrap>({
    kategori: [],
    satuan: [],
    gudang: [],
    termin: [],
    coa: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Table state
  const [search, setSearch] = useState('');
  const [kategoriFilter, setKategoriFilter] = useState<string>('ALL');
  const [gudangFilter, setGudangFilter] = useState<string>('ALL');
  const [supplierFilter, setSupplierFilter] = useState<string>('ALL');
  const [stokFilter, setStokFilter] = useState<'ALL' | 'LOW' | 'EMPTY' | 'OK'>('ALL');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>(() => {
    const init: ColumnVisibilityState = {
      merek: barangFieldsConfig.tampil_merek_di_tabel,
    };
    for (const f of barangFieldsConfig.fields) {
      init[f.key] = f.tampil_di_tabel;
    }
    return init;
  });
  const [colMenuAnchor, setColMenuAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setColumnVisibility((prev) => {
      const next: ColumnVisibilityState = {
        ...prev,
        merek: barangFieldsConfig.tampil_merek_di_tabel,
      };
      for (const f of barangFieldsConfig.fields) {
        next[f.key] = f.tampil_di_tabel;
      }
      return next;
    });
  }, [barangFieldsConfig]);

  // Simulation state (strictly memory + sessionStorage)
  const [baseCostMode, setBaseCostMode] = useState<BaseCostMode>('hpp_terakhir');
  const [drafts, setDrafts] = useState<Record<number, DraftSimulation>>(() => readDraftStorage());
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Dialogs
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BarangItem | null>(null);
  const [massSimOpen, setMassSimOpen] = useState(false);
  const [massMargin, setMassMargin] = useState<number>(25);
  const [massRounding, setMassRounding] = useState<RoundingStep>(500);
  const [confirmApplyItems, setConfirmApplyItems] = useState<
    Array<{ item: BarangItem; newPrice: number }> | null
  >(null);
  const [applying, setApplying] = useState(false);
  const [lastUndo, setLastUndo] = useState<UndoEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BarangItem | null>(null);

  const tableParentRef = useRef<HTMLDivElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [brgRes, bootRes, supRes] = await Promise.all([
        apiFetch<{ items: BarangItem[]; canViewModalCost?: boolean }>('/api/master/barang'),
        apiFetch<MasterBootstrap>('/api/master/bootstrap'),
        apiFetch<{ items: SupplierItem[] }>('/api/master/supplier').catch(() => ({ items: [] })),
      ]);
      setItems(brgRes.items);
      if (typeof brgRes.canViewModalCost === 'boolean') {
        setCanViewModalCost(brgRes.canViewModalCost);
      }
      setBootstrap(bootRes);
      setSuppliers(supRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar barang.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Persist simulation drafts in sessionStorage only
  useEffect(() => {
    try {
      if (Object.keys(drafts).length > 0) {
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
      } else {
        sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [drafts]);

  // Warn user on tab close/reload if unapplied drafts exist
  const draftCount = Object.keys(drafts).length;
  useEffect(() => {
    if (draftCount === 0) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [draftCount]);

  // Filtered rows
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeCustomFields = barangFieldsConfig.fields.filter((f) => f.aktif);
    return items.filter((b) => {
      if (q) {
        const hitBase =
          b.kode.toLowerCase().includes(q) ||
          b.nama.toLowerCase().includes(q) ||
          (barangFieldsConfig.tampilkan_merek && (b.merek || '').toLowerCase().includes(q)) ||
          (b.supplier_kode || '').toLowerCase().includes(q) ||
          (b.barcode || '').toLowerCase().includes(q);
        const hitCustom = activeCustomFields.some((f) =>
          getBarangFieldValue(b, f.key).toLowerCase().includes(q)
        );
        if (!hitBase && !hitCustom) return false;
      }
      if (kategoriFilter !== 'ALL' && String(b.kategori_id || '') !== kategoriFilter) {
        return false;
      }
      if (gudangFilter !== 'ALL') {
        const hasInGudang = b.stok_per_gudang.some((sg) => String(sg.gudang_id) === gudangFilter);
        if (!hasInGudang && String(b.gudang_default_id || '') !== gudangFilter) return false;
      }
      if (supplierFilter !== 'ALL' && String(b.supplier_id || '') !== supplierFilter) {
        return false;
      }
      if (stokFilter === 'LOW' && b.stok_total > b.stok_minimum) return false;
      if (stokFilter === 'EMPTY' && b.stok_total > 0) return false;
      if (stokFilter === 'OK' && b.stok_total <= b.stok_minimum) return false;
      return true;
    });
  }, [items, search, kategoriFilter, gudangFilter, supplierFilter, stokFilter, barangFieldsConfig]);

  const showRawModalNumbers = !kodeModalConfig.aktif || (canViewModalCost && revealRawCost);

  const getBaseCost = useCallback(
    (item: BarangItem) => {
      const val = baseCostMode === 'hpp_terakhir' ? item.hpp_terakhir ?? item.harga_beli : item.harga_beli;
      return Number(val || 0);
    },
    [baseCostMode]
  );

  const getDisplayKodeModal = useCallback(
    (item: BarangItem) => {
      if (baseCostMode === 'hpp_terakhir') {
        return item.kode_hpp || encodeKodeModal(Number(item.hpp_terakhir || item.harga_beli || 0), kodeModalConfig);
      }
      return item.kode_modal || encodeKodeModal(Number(item.harga_beli || 0), kodeModalConfig);
    },
    [baseCostMode, kodeModalConfig]
  );

  // Recalculate existing drafts if baseCostMode changes
  const handleChangeBaseMode = (nextMode: BaseCostMode) => {
    setBaseCostMode(nextMode);
    setDrafts((prev) => {
      const updated: Record<number, DraftSimulation> = {};
      for (const [idStr, d] of Object.entries(prev)) {
        const item = items.find((i) => i.id === Number(idStr));
        if (!item) continue;
        const base = nextMode === 'hpp_terakhir' ? Number(item.hpp_terakhir ?? item.harga_beli ?? 0) : Number(item.harga_beli ?? 0);
        updated[Number(idStr)] = {
          ...d,
          simulatedPrice: roundPrice(base * (1 + d.marginPercent / 100), d.rounding),
        };
      }
      return updated;
    });
  };

  const setItemDraftMargin = useCallback(
    (item: BarangItem, nextMargin: number, rounding: RoundingStep = 0) => {
      const base = getBaseCost(item);
      const safeMargin = Number.isFinite(nextMargin) ? nextMargin : 0;
      const simulatedPrice = roundPrice(base * (1 + safeMargin / 100), rounding);
      setDrafts((prev) => ({
        ...prev,
        [item.id]: {
          marginPercent: Number(safeMargin.toFixed(2)),
          rounding,
          simulatedPrice,
        },
      }));
    },
    [getBaseCost]
  );

  const removeItemDraft = useCallback((id: number) => {
    setDrafts((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, []);

  const handleResetAllDrafts = () => {
    setDrafts({});
    setSelectedIds(new Set());
    showSnackbar('Semua simulasi harga direset.', 'info');
  };

  // Selection helpers
  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.id)));
    }
  };

  // Mass simulation impact preview
  const massTargetItems = useMemo(() => {
    if (selectedIds.size > 0) {
      return filteredItems.filter((i) => selectedIds.has(i.id));
    }
    return filteredItems;
  }, [filteredItems, selectedIds]);

  const massImpact = useMemo(() => {
    let totalBefore = 0;
    let totalAfter = 0;
    let marginSumBefore = 0;
    let marginSumAfter = 0;

    for (const item of massTargetItems) {
      const base = getBaseCost(item);
      const after = roundPrice(base * (1 + massMargin / 100), massRounding);
      totalBefore += item.harga_jual;
      totalAfter += after;
      marginSumBefore += calcMarginPercent(item.harga_jual, base);
      marginSumAfter += calcMarginPercent(after, base);
    }

    const count = massTargetItems.length || 1;
    return {
      count: massTargetItems.length,
      totalBefore,
      totalAfter,
      diffTotal: totalAfter - totalBefore,
      avgMarginBefore: Number((marginSumBefore / count).toFixed(2)),
      avgMarginAfter: Number((marginSumAfter / count).toFixed(2)),
    };
  }, [massTargetItems, massMargin, massRounding, getBaseCost]);

  const handleApplyMassToDraft = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of massTargetItems) {
        const base = getBaseCost(item);
        const simulatedPrice = roundPrice(base * (1 + massMargin / 100), massRounding);
        next[item.id] = {
          marginPercent: Number(massMargin.toFixed(2)),
          rounding: massRounding,
          simulatedPrice,
        };
      }
      return next;
    });
    setMassSimOpen(false);
    showSnackbar(
      `Simulasi diterapkan ke draf untuk ${massTargetItems.length} barang (belum disimpan ke database).`,
      'info'
    );
  };

  // Prepare apply to database
  const handleOpenApplySelected = () => {
    const targetIds =
      selectedIds.size > 0
        ? Array.from(selectedIds).filter((id) => drafts[id] !== undefined)
        : Object.keys(drafts).map(Number);

    const payload = targetIds
      .map((id) => {
        const item = items.find((i) => i.id === id);
        const draft = drafts[id];
        if (!item || !draft) return null;
        return { item, newPrice: draft.simulatedPrice };
      })
      .filter((x): x is { item: BarangItem; newPrice: number } => x !== null);

    if (payload.length === 0) {
      showSnackbar('Tidak ada baris dengan simulasi aktif untuk diterapkan.', 'warning');
      return;
    }
    setConfirmApplyItems(payload);
  };

  const handleConfirmApply = async () => {
    if (!confirmApplyItems || confirmApplyItems.length === 0) return;
    setApplying(true);
    try {
      const res = await apiFetch<{
        updatedCount: number;
        previousPrices: UndoEntry['items'];
      }>('/api/master/barang/apply-prices', {
        method: 'POST',
        body: JSON.stringify({
          items: confirmApplyItems.map((c) => ({ id: c.item.id, harga_jual_baru: c.newPrice })),
        }),
      });

      // Clear applied drafts & update local items
      setDrafts((prev) => {
        const next = { ...prev };
        for (const c of confirmApplyItems) delete next[c.item.id];
        return next;
      });
      await loadData();

      if (res.previousPrices.length > 0) {
        setLastUndo({ appliedAt: Date.now(), items: res.previousPrices });
      }
      showSnackbar(
        `${res.updatedCount} harga jual resmi berhasil diperbarui.`,
        'success'
      );
      setConfirmApplyItems(null);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menerapkan harga baru.', 'error');
    } finally {
      setApplying(false);
    }
  };

  const handleUndoLastApply = async () => {
    if (!lastUndo) return;
    setApplying(true);
    try {
      await apiFetch('/api/master/barang/apply-prices', {
        method: 'POST',
        body: JSON.stringify({
          isUndo: true,
          items: lastUndo.items.map((p) => ({
            id: p.id,
            harga_jual_baru: p.harga_jual_lama,
          })),
        }),
      });
      setLastUndo(null);
      await loadData();
      showSnackbar('Perubahan harga jual berhasil diurungkan ke harga sebelumnya.', 'info');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengurungkan harga.', 'error');
    } finally {
      setApplying(false);
    }
  };

  const handleDeleteBarang = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/master/barang/${deleteTarget.id}`, { method: 'DELETE' });
      showSnackbar(`Barang "${deleteTarget.nama}" dinonaktifkan.`, 'info');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menghapus barang.', 'error');
    }
  };

  const handleExportSimulation = (format: 'xlsx' | 'csv') => {
    const rows = filteredItems.map((item) => {
      const base = getBaseCost(item);
      const draft = drafts[item.id];
      const currentMargin = showRawModalNumbers ? calcMarginPercent(item.harga_jual, base) : '-';
      const simPrice = draft ? draft.simulatedPrice : item.harga_jual;
      const simMargin = draft ? draft.marginPercent : currentMargin;
      const diffRp = simPrice - item.harga_jual;
      const labaPerUnit = showRawModalNumbers ? simPrice - base : '-';

      const rowObj: Record<string, unknown> = {
        Kode: item.kode,
        Nama: item.nama,
        ...(barangFieldsConfig.tampilkan_merek
          ? { [barangFieldsConfig.label_merek]: item.merek || '' }
          : {}),
        Supplier: item.supplier_kode || '-',
        Kategori: item.kategori_nama || '-',
        Satuan: item.satuan_kode || '',
        Stok: item.stok_total,
      };
      for (const f of barangFieldsConfig.fields) {
        if (f.aktif) {
          rowObj[f.label] = getBarangFieldValue(item, f.key);
        }
      }
      if (kodeModalConfig.aktif) {
        rowObj['Kode Modal'] = getDisplayKodeModal(item);
      }
      if (showRawModalNumbers) {
        rowObj[baseCostMode === 'hpp_terakhir' ? 'HPP' : 'Harga Beli'] = base;
      }
      rowObj['Margin Sah (%)'] = currentMargin;
      rowObj['Harga Jual Sah'] = item.harga_jual;
      rowObj['Status Simulasi'] = draft ? 'Simulasi' : 'Sah';
      rowObj['Margin Simulasi (%)'] = simMargin;
      rowObj['Harga Jual Simulasi'] = simPrice;
      rowObj['Selisih (Rp)'] = diffRp;
      rowObj['Estimasi Laba/Unit'] = labaPerUnit;
      return rowObj;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Simulasi Harga');
    const filename = `daftar_barang_simulasi_${new Date().toISOString().slice(0, 10)}.${format}`;
    XLSX.writeFile(wb, filename, { bookType: format });
    showSnackbar(`File ${filename} berhasil diekspor.`, 'success');
  };

  // TanStack Table v9 Columns
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.display({
        id: 'select',
        header: () => (
          <Checkbox
            size="small"
            checked={allFilteredSelected}
            indeterminate={selectedIds.size > 0 && !allFilteredSelected}
            onChange={toggleSelectAllFiltered}
            slotProps={{ input: { 'aria-label': 'Pilih semua barang' } }}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            size="small"
            checked={selectedIds.has(row.original.id)}
            onChange={() => toggleSelect(row.original.id)}
            slotProps={{ input: { 'aria-label': `Pilih ${row.original.nama}` } }}
          />
        ),
        size: 46,
      }),
      columnHelper.accessor('kode', {
        header: 'Kode',
        cell: (info) => (
          <div className="font-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
            {info.getValue()}
          </div>
        ),
        size: 100,
      }),
      columnHelper.accessor('nama', {
        header: 'Nama Barang',
        cell: ({ row }) => {
          const b = row.original;
          const isSim = Boolean(drafts[b.id]);
          return (
            <div className="min-w-[180px]">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span className="truncate">{b.nama}</span>
                {isSim && (
                  <span className="text-[11px] font-semibold text-[#1565C0] dark:text-blue-300 shrink-0">
                    · Simulasi
                  </span>
                )}
              </div>
              {b.satuan_list.length > 1 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Multi-satuan: {b.satuan_list.map((u) => `${u.satuan_kode}(×${u.faktor_konversi})`).join(', ')}
                </div>
              )}
            </div>
          );
        },
        size: 240,
      }),
      ...(barangFieldsConfig.tampilkan_merek
        ? [
            columnHelper.accessor((row) => row.merek || '', {
              id: 'merek',
              header: barangFieldsConfig.label_merek,
              cell: (info) => {
                const val = info.getValue();
                return val ? (
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">{val}</span>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                );
              },
              size: 120,
            }),
          ]
        : []),
      ...barangFieldsConfig.fields
        .filter((f) => f.aktif)
        .map((f) =>
          columnHelper.accessor((row) => getBarangFieldValue(row, f.key), {
            id: f.key,
            header: f.label,
            cell: (info) => {
              const val = info.getValue();
              return val ? (
                <span className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2" title={val}>
                  {val}
                </span>
              ) : (
                <span className="text-xs text-slate-400">—</span>
              );
            },
            size: 165,
          })
        ),
      columnHelper.accessor('kategori_nama', {
        header: 'Kategori',
        cell: (info) => <span className="text-xs text-slate-600 dark:text-slate-300">{info.getValue()}</span>,
        size: 120,
      }),
      columnHelper.accessor('supplier_kode', {
        header: 'Supplier',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
            {row.original.supplier_kode || '—'}
          </span>
        ),
        size: 85,
      }),
      columnHelper.accessor('satuan_kode', {
        header: 'Satuan',
        cell: (info) => <span className="text-xs font-medium">{info.getValue()}</span>,
        size: 75,
      }),
      columnHelper.accessor('stok_total', {
        header: 'Stok',
        cell: ({ row }) => {
          const b = row.original;
          const isLow = b.stok_total <= b.stok_minimum;
          return (
            <div
              className={`font-tabular text-xs font-semibold ${
                b.stok_total <= 0
                  ? 'text-red-600 dark:text-red-400'
                  : isLow
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-200'
              }`}
            >
              {formatAngka(b.stok_total)}
              {isLow && <span className="ml-1 font-normal">(Min {formatAngka(b.stok_minimum)})</span>}
            </div>
          );
        },
        size: 105,
      }),
      columnHelper.display({
        id: 'base_cost',
        header: () =>
          showRawModalNumbers
            ? baseCostMode === 'hpp_terakhir'
              ? 'HPP'
              : 'Harga Beli'
            : 'Kode Modal',
        cell: ({ row }) => (
          <div className="text-right">
            {showRawModalNumbers ? (
              <span className="font-tabular text-xs text-slate-700 dark:text-slate-300">
                {formatRupiah(getBaseCost(row.original))}
              </span>
            ) : (
              <span className="font-mono text-xs font-bold text-[#1565C0] dark:text-blue-300">
                {getDisplayKodeModal(row.original)}
              </span>
            )}
          </div>
        ),
        size: 115,
      }),
      columnHelper.display({
        id: 'margin_inline',
        header: '% Margin (Simulasi)',
        cell: ({ row }) => {
          const b = row.original;
          const costMasked = kodeModalConfig.aktif && !canViewModalCost;
          const base = getBaseCost(b);
          const draft = drafts[b.id];
          const currentMargin = costMasked ? 0 : draft ? draft.marginPercent : calcMarginPercent(b.harga_jual, base);
          return (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={costMasked}
                onClick={() => setItemDraftMargin(b, Number((currentMargin - 1).toFixed(2)), draft?.rounding ?? 0)}
                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                title={costMasked ? 'Memerlukan hak Lihat Harga Modal Asli' : 'Kurangi 1%'}
                aria-label="Kurangi margin 1%"
              >
                <Minus className="w-3 h-3" />
              </button>
              <input
                type="number"
                step="0.5"
                disabled={costMasked}
                value={costMasked ? '' : currentMargin}
                placeholder={costMasked ? '—' : undefined}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setItemDraftMargin(b, Number.isNaN(val) ? 0 : val, draft?.rounding ?? 0);
                }}
                className={`w-16 h-7 px-1.5 text-center text-xs font-tabular rounded-lg border focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${
                  draft
                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-400 text-[#1565C0] dark:text-blue-200 font-semibold'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                }`}
                aria-label={`Persen margin ${b.nama}`}
              />
              <button
                type="button"
                disabled={costMasked}
                onClick={() => setItemDraftMargin(b, Number((currentMargin + 1).toFixed(2)), draft?.rounding ?? 0)}
                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                title={costMasked ? 'Memerlukan hak Lihat Harga Modal Asli' : 'Tambah 1%'}
                aria-label="Tambah margin 1%"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          );
        },
        size: 148,
      }),
      columnHelper.accessor('harga_jual', {
        header: 'Harga Jual (Sah)',
        cell: (info) => (
          <div className="font-tabular text-xs font-semibold text-slate-900 dark:text-slate-100 text-right">
            {formatRupiah(info.getValue())}
          </div>
        ),
        size: 120,
      }),
      columnHelper.display({
        id: 'harga_simulasi',
        header: 'Harga Simulasi',
        cell: ({ row }) => {
          const b = row.original;
          const draft = drafts[b.id];
          if (!draft) {
            return <div className="font-tabular text-xs text-slate-400 text-right">—</div>;
          }
          const labaUnit = draft.simulatedPrice - getBaseCost(b);
          return (
            <div className="text-right">
              <div className="font-tabular text-xs font-bold text-[#1565C0] dark:text-blue-300">
                {formatRupiah(draft.simulatedPrice)}
              </div>
              <div className="font-tabular text-[11px] text-slate-500 dark:text-slate-400">
                Laba {formatRupiah(labaUnit)}
              </div>
            </div>
          );
        },
        size: 135,
      }),
      columnHelper.display({
        id: 'selisih',
        header: 'Selisih',
        cell: ({ row }) => {
          const b = row.original;
          const draft = drafts[b.id];
          if (!draft) return <div className="font-tabular text-xs text-slate-400 text-right">—</div>;
          const diff = draft.simulatedPrice - b.harga_jual;
          const pct = b.harga_jual > 0 ? ((diff / b.harga_jual) * 100).toFixed(1) : '0';
          return (
            <div
              className={`font-tabular text-xs font-semibold text-right ${
                diff > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : diff < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-500'
              }`}
            >
              <div>{diff >= 0 ? `+${formatRupiah(diff)}` : formatRupiah(diff)}</div>
              <div className="text-[11px] font-normal">({diff >= 0 ? `+${pct}%` : `${pct}%`})</div>
            </div>
          );
        },
        size: 125,
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Aksi',
        cell: ({ row }) => {
          const b = row.original;
          const draft = drafts[b.id];
          return (
            <div className="flex items-center justify-end gap-1">
              {draft && (
                <>
                  <Tooltip title="Terapkan harga simulasi baris ini ke harga jual sah">
                    <Button
                      size="small"
                      variant="contained"
                      onClick={() => setConfirmApplyItems([{ item: b, newPrice: draft.simulatedPrice }])}
                      sx={{ minHeight: 28, px: 1.2, fontSize: '0.72rem' }}
                    >
                      Terapkan
                    </Button>
                  </Tooltip>
                  <Tooltip title="Reset simulasi baris ini">
                    <IconButton size="small" onClick={() => removeItemDraft(b.id)} aria-label="Reset simulasi">
                      <RotateCcw className="w-3.5 h-3.5" />
                    </IconButton>
                  </Tooltip>
                </>
              )}
              <Tooltip title="Edit barang">
                <IconButton
                  size="small"
                  onClick={() => {
                    setEditingItem(b);
                    setFormOpen(true);
                  }}
                  aria-label={`Edit ${b.nama}`}
                >
                  <Edit className="w-3.5 h-3.5" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Nonaktifkan barang">
                <IconButton
                  size="small"
                  color="error"
                  onClick={() => setDeleteTarget(b)}
                  aria-label={`Hapus ${b.nama}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </IconButton>
              </Tooltip>
            </div>
          );
        },
        size: 185,
      }),
      ]),
    [
      allFilteredSelected,
      selectedIds,
      drafts,
      baseCostMode,
      showRawModalNumbers,
      barangFieldsConfig,
      getBaseCost,
      getDisplayKodeModal,
      setItemDraftMargin,
      removeItemDraft,
    ]
  );

  const table = useTable({
    features: barangTableFeatures,
    data: filteredItems,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
  });

  const { rows } = table.getRowModel();
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableParentRef.current,
    estimateSize: () => 56,
    overscan: 10,
  });

  return (
    <div className="space-y-4">
      {/* Header & Main Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
            Daftar Barang &amp; Simulasi Harga Jual
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {formatAngka(filteredItems.length)} barang ditampilkan · Ubah % margin untuk simulasi langsung tanpa mengubah harga sah sebelum diterapkan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="contained"
            startIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setEditingItem(null);
              setFormOpen(true);
            }}
            sx={{ minHeight: 40 }}
          >
            Tambah Barang
          </Button>
          <Button
            variant="outlined"
            startIcon={<Calculator className="w-4 h-4" />}
            disabled={kodeModalConfig.aktif && !canViewModalCost}
            onClick={() => setMassSimOpen(true)}
            sx={{ minHeight: 40 }}
          >
            Simulasi Massal {selectedIds.size > 0 ? `(${selectedIds.size})` : ''}
          </Button>
          <Button
            variant="outlined"
            startIcon={<Download className="w-4 h-4" />}
            onClick={() => handleExportSimulation('xlsx')}
            sx={{ minHeight: 40 }}
          >
            Export XLSX
          </Button>
          <Button
            variant="outlined"
            onClick={() => handleExportSimulation('csv')}
            sx={{ minHeight: 40 }}
          >
            CSV
          </Button>
        </div>
      </div>

      {/* Warning Banner when Unsaved Simulations Exist */}
      {draftCount > 0 && (
        <Alert
          severity="info"
          action={
            <div className="flex items-center gap-2">
              <Button size="small" color="inherit" onClick={handleResetAllDrafts}>
                Reset Simulasi
              </Button>
              <Button
                size="small"
                variant="contained"
                startIcon={<Check className="w-3.5 h-3.5" />}
                onClick={handleOpenApplySelected}
              >
                Terapkan ({selectedIds.size > 0 ? selectedIds.size : draftCount})
              </Button>
            </div>
          }
        >
          Terdapat <span className="font-tabular font-bold">{draftCount}</span> barang dalam draf simulasi harga (belum disimpan ke database).
        </Alert>
      )}

      {/* Undo Banner after Apply */}
      {lastUndo && (
        <Alert
          severity="success"
          action={
            <Button
              size="small"
              color="inherit"
              variant="outlined"
              startIcon={<Undo2 className="w-3.5 h-3.5" />}
              onClick={handleUndoLastApply}
              disabled={applying}
            >
              Urungkan ({lastUndo.items.length})
            </Button>
          }
          onClose={() => setLastUndo(null)}
        >
          Harga jual resmi untuk {lastUndo.items.length} barang telah diperbarui dan dicatat ke audit trail.
        </Alert>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {/* Toolbar: Search, Filters, Dasar Harga, Column Toggle */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-4">
            <TextField
              size="small"
              fullWidth
              placeholder="Cari kode, barcode, nama, merek, atau info kustom..."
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

          <div className="lg:col-span-2">
            <FormControl size="small" fullWidth>
              <InputLabel>Kategori</InputLabel>
              <Select
                label="Kategori"
                value={kategoriFilter}
                onChange={(e) => setKategoriFilter(e.target.value)}
              >
                <MenuItem value="ALL">Semua Kategori</MenuItem>
                {bootstrap.kategori.map((k) => (
                  <MenuItem key={k.id} value={String(k.id)}>{k.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          <div className="lg:col-span-2">
            <FormControl size="small" fullWidth>
              <InputLabel>Gudang</InputLabel>
              <Select
                label="Gudang"
                value={gudangFilter}
                onChange={(e) => setGudangFilter(e.target.value)}
              >
                <MenuItem value="ALL">Semua Gudang</MenuItem>
                {bootstrap.gudang.map((g) => (
                  <MenuItem key={g.id} value={String(g.id)}>{g.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          <div className="lg:col-span-2">
            <FormControl size="small" fullWidth>
              <InputLabel>Supplier</InputLabel>
              <Select
                label="Supplier"
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
              >
                <MenuItem value="ALL">Semua Supplier</MenuItem>
                {suppliers.map((s) => (
                  <MenuItem key={s.id} value={String(s.id)}>{s.kode} — {s.nama}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>

          <div className="lg:col-span-2">
            <FormControl size="small" fullWidth>
              <InputLabel>Status Stok</InputLabel>
              <Select
                label="Status Stok"
                value={stokFilter}
                onChange={(e) => setStokFilter(e.target.value as typeof stokFilter)}
              >
                <MenuItem value="ALL">Semua Stok</MenuItem>
                <MenuItem value="LOW">Stok Menipis (≤ Min)</MenuItem>
                <MenuItem value="EMPTY">Stok Habis (≤ 0)</MenuItem>
                <MenuItem value="OK">Stok Aman</MenuItem>
              </Select>
            </FormControl>
          </div>

          <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
            {kodeModalConfig.aktif && canViewModalCost && (
              <Tooltip title={revealRawCost ? 'Sembunyikan angka modal (tampilkan kode)' : 'Lihat harga modal asli'}>
                <IconButton
                  onClick={() => setRevealRawCost((v) => !v)}
                  color={revealRawCost ? 'primary' : 'default'}
                  aria-label="Toggle harga modal asli"
                  sx={{ minWidth: 40, minHeight: 40 }}
                >
                  {revealRawCost ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </IconButton>
              </Tooltip>
            )}

            <FormControl size="small" fullWidth>
              <InputLabel>Dasar Simulasi</InputLabel>
              <Select
                label="Dasar Simulasi"
                value={baseCostMode}
                onChange={(e) => handleChangeBaseMode(e.target.value as BaseCostMode)}
              >
                <MenuItem value="hpp_terakhir">HPP Terakhir</MenuItem>
                <MenuItem value="harga_beli">Harga Beli</MenuItem>
              </Select>
            </FormControl>

            <Tooltip title="Atur kolom tabel">
              <IconButton
                onClick={(e) => setColMenuAnchor(e.currentTarget)}
                aria-label="Atur tampilan kolom"
                sx={{ minWidth: 40, minHeight: 40 }}
              >
                <Columns3 className="w-4 h-4" />
              </IconButton>
            </Tooltip>
          </div>
        </div>
      </div>

      {/* Desktop Virtualized Table */}
      <div className="hidden md:block bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-2.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} height={46} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Tidak ada barang yang sesuai filter pencarian.
            </p>
            <Button variant="outlined" size="small" onClick={() => { setSearch(''); setKategoriFilter('ALL'); setGudangFilter('ALL'); setSupplierFilter('ALL'); setStokFilter('ALL'); }}>
              Reset Filter
            </Button>
          </div>
        ) : (
          <div ref={tableParentRef} className="max-h-[580px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th
                          key={header.id}
                          style={{ width: header.getSize() }}
                          onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                          className={`py-3 px-3 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap ${
                            canSort ? 'cursor-pointer select-none hover:text-[#1565C0]' : ''
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {canSort && header.column.getIsSorted() && (
                              <ArrowDownUp className="w-3 h-3 text-[#1565C0]" />
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>

              <tbody>
                {rowVirtualizer.getVirtualItems().length > 0 && rowVirtualizer.getVirtualItems()[0].start > 0 && (
                  <tr style={{ height: rowVirtualizer.getVirtualItems()[0].start }}>
                    <td colSpan={columns.length} />
                  </tr>
                )}
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  const isSim = Boolean(drafts[row.original.id]);
                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-slate-100 dark:border-slate-800/80 transition-colors ${
                        isSim
                          ? 'bg-blue-50/55 dark:bg-blue-950/30 hover:bg-blue-50 dark:hover:bg-blue-950/45'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                      }`}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="py-2.5 px-3 align-middle">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {(() => {
                  const vItems = rowVirtualizer.getVirtualItems();
                  const lastEnd = vItems.length > 0 ? vItems[vItems.length - 1].end : 0;
                  const bottomPad = Math.max(0, rowVirtualizer.getTotalSize() - lastEnd);
                  return bottomPad > 0 ? (
                    <tr style={{ height: bottomPad }}>
                      <td colSpan={columns.length} />
                    </tr>
                  ) : null;
                })()}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards View */}
      <div className="md:hidden space-y-3">
        {filteredItems.map((b) => {
          const base = getBaseCost(b);
          const draft = drafts[b.id];
          const currentMargin = draft ? draft.marginPercent : calcMarginPercent(b.harga_jual, base);
          return (
            <div
              key={b.id}
              className={`rounded-2xl border p-4 space-y-3 ${
                draft
                  ? 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800'
                  : 'bg-white dark:bg-[#111827] border-slate-200/80 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-tabular text-slate-500 dark:text-slate-400">
                    {b.kode} · {b.kategori_nama}
                    {barangFieldsConfig.tampilkan_merek && b.merek ? ` · ${b.merek}` : ''}
                    {draft ? ' · Simulasi' : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">{b.nama}</div>
                  {barangFieldsConfig.fields.some((f) => f.aktif && getBarangFieldValue(b, f.key)) && (
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {barangFieldsConfig.fields
                        .filter((f) => f.aktif)
                        .map((f) => {
                          const v = getBarangFieldValue(b, f.key);
                          if (!v) return null;
                          return (
                            <span key={f.key}>
                              <span className="font-medium">{f.label}:</span> {v}
                            </span>
                          );
                        })}
                    </div>
                  )}
                </div>
                <Checkbox size="small" checked={selectedIds.has(b.id)} onChange={() => toggleSelect(b.id)} />
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-slate-500">Stok</div>
                  <div className="font-tabular font-semibold">{formatAngka(b.stok_total)} {b.satuan_kode}</div>
                </div>
                <div>
                  <div className="text-slate-500">{showRawModalNumbers ? (baseCostMode === 'hpp_terakhir' ? 'HPP' : 'Beli') : 'Kode Modal'}</div>
                  <div className={showRawModalNumbers ? 'font-tabular font-semibold' : 'font-mono font-bold text-[#1565C0] dark:text-blue-300'}>
                    {showRawModalNumbers ? formatRupiah(base) : getDisplayKodeModal(b)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Harga Sah</div>
                  <div className="font-tabular font-semibold">{formatRupiah(b.harga_jual)}</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500">Margin %:</span>
                  <button
                    type="button"
                    onClick={() => setItemDraftMargin(b, Number((currentMargin - 1).toFixed(2)))}
                    className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    value={currentMargin}
                    onChange={(e) => setItemDraftMargin(b, parseFloat(e.target.value) || 0)}
                    className="w-16 h-8 text-center text-xs font-tabular rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setItemDraftMargin(b, Number((currentMargin + 1).toFixed(2)))}
                    className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {draft && (
                  <div className="text-right">
                    <div className="text-xs font-bold font-tabular text-[#1565C0] dark:text-blue-300">
                      {formatRupiah(draft.simulatedPrice)}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                {draft && (
                  <>
                    <Button size="small" onClick={() => removeItemDraft(b.id)}>Reset</Button>
                    <Button
                      size="small"
                      variant="contained"
                      onClick={() => setConfirmApplyItems([{ item: b, newPrice: draft.simulatedPrice }])}
                    >
                      Terapkan
                    </Button>
                  </>
                )}
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    setEditingItem(b);
                    setFormOpen(true);
                  }}
                >
                  Edit
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Column Visibility Menu */}
      <Menu
        anchorEl={colMenuAnchor}
        open={Boolean(colMenuAnchor)}
        onClose={() => setColMenuAnchor(null)}
      >
        {table
          .getAllLeafColumns()
          .filter((c) => c.id !== 'select' && c.id !== 'actions')
          .map((column) => (
            <MenuItem key={column.id} onClick={column.getToggleVisibilityHandler()}>
              <Checkbox size="small" checked={column.getIsVisible()} />
              <span className="text-sm">{typeof column.columnDef.header === 'string' ? column.columnDef.header : column.id}</span>
            </MenuItem>
          ))}
      </Menu>

      {/* Dialog Form Tambah/Edit Barang */}
      <BarangFormDialog
        open={formOpen}
        editing={editingItem}
        bootstrap={bootstrap}
        onClose={() => setFormOpen(false)}
        onSaved={loadData}
      />

      {/* Dialog Simulasi Massal */}
      <Dialog open={massSimOpen} onClose={() => setMassSimOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle className="font-display font-bold">
          Simulasi Margin Massal ({massImpact.count} Barang)
        </DialogTitle>
        <DialogContent className="space-y-4 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {selectedIds.size > 0
              ? `Menerapkan simulasi ke ${selectedIds.size} barang yang dipilih.`
              : `Belum ada barang yang dicentang — simulasi akan diterapkan ke seluruh ${filteredItems.length} barang hasil filter.`}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <TextField
              label="Target % Margin"
              type="number"
              fullWidth
              size="small"
              value={massMargin}
              onChange={(e) => setMassMargin(parseFloat(e.target.value) || 0)}
            />
            <FormControl size="small" fullWidth>
              <InputLabel>Pembulatan Harga Jual</InputLabel>
              <Select
                label="Pembulatan Harga Jual"
                value={massRounding}
                onChange={(e) => setMassRounding(Number(e.target.value) as RoundingStep)}
              >
                <MenuItem value={0}>Tanpa Pembulatan</MenuItem>
                <MenuItem value={100}>Ke Rp 100 Terdekat</MenuItem>
                <MenuItem value={500}>Ke Rp 500 Terdekat</MenuItem>
                <MenuItem value={1000}>Ke Rp 1.000 Terdekat</MenuItem>
              </Select>
            </FormControl>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Estimasi Dampak Total (Akumulasi 1 Unit per Barang)
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Harga Jual Sebelum:</span>
              <span className="font-tabular font-semibold">{formatRupiah(massImpact.totalBefore)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Harga Jual Sesudah:</span>
              <span className="font-tabular font-bold text-[#1565C0] dark:text-blue-300">
                {formatRupiah(massImpact.totalAfter)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Selisih Total:</span>
              <span className="font-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                {massImpact.diffTotal >= 0 ? `+${formatRupiah(massImpact.diffTotal)}` : formatRupiah(massImpact.diffTotal)}
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
              <span className="text-slate-500">Rata-rata Margin:</span>
              <span className="font-tabular font-semibold">
                {massImpact.avgMarginBefore}% → {massImpact.avgMarginAfter}%
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outlined" onClick={() => setMassSimOpen(false)}>Batal</Button>
            <Button variant="contained" onClick={handleApplyMassToDraft}>
              Masukkan ke Draf Simulasi
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Terapkan Harga ke Database */}
      <Dialog open={Boolean(confirmApplyItems)} onClose={() => setConfirmApplyItems(null)} maxWidth="sm" fullWidth>
        <DialogTitle className="font-display font-bold">
          Terapkan Perubahan Harga Jual Resmi?
        </DialogTitle>
        <DialogContent className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Sebanyak <span className="font-tabular font-bold">{confirmApplyItems?.length}</span> barang akan diperbarui harga jual resminya di database dan dicatat ke audit trail.
          </p>
          {confirmApplyItems && (
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl p-2 text-xs">
              {confirmApplyItems.map(({ item, newPrice }) => (
                <div key={item.id} className="py-2 px-2 flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{item.kode} · {item.nama}</span>
                  <span className="font-tabular shrink-0">
                    {formatRupiah(item.harga_jual)} → <strong className="text-[#1565C0] dark:text-blue-300">{formatRupiah(newPrice)}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setConfirmApplyItems(null)} disabled={applying}>Batal</Button>
            <Button variant="contained" onClick={handleConfirmApply} disabled={applying}>
              {applying ? 'Menerapkan...' : 'Ya, Terapkan Harga Sah'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Nonaktifkan Barang */}
      <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle className="font-display font-bold">Nonaktifkan Barang?</DialogTitle>
        <DialogContent className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Barang <strong>{deleteTarget?.nama}</strong> akan dinonaktifkan dari daftar aktif tanpa menghapus histori kartu stok.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outlined" onClick={() => setDeleteTarget(null)}>Batal</Button>
            <Button variant="contained" color="error" onClick={handleDeleteBarang}>
              Nonaktifkan
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
