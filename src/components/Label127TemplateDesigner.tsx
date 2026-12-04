import {
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Switch,
  TextField,
  Tooltip,
} from '@mui/material';
import {
  ArrowDown,
  ArrowUp,
  CaseUpper,
  EyeOff,
  LayoutGrid,
  RotateCcw,
  Ruler,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  createLabelTemplatePreset,
  isBlockActiveBySettings,
  LABEL_127_SPECS,
  LABEL_TEMPLATE_PRESETS,
  resolveBlockDisplayLabel,
  resolveSheetSpec,
  type Label127BarcodeSource,
  type Label127BlockConfig,
  type Label127ItemInput,
  type Label127RenderContext,
  type Label127SheetDimensions,
  type Label127SheetMode,
  type Label127TemplateConfig,
  type LabelBlockAlign,
  type LabelDateFormat,
  type LabelInlineSeparator,
  type LabelTextTransform,
} from '../lib/label127.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import { Label127StickerView } from './Label127StickerView.tsx';

interface Label127TemplateDesignerProps {
  compact?: boolean;
  sampleItem?: Omit<Label127ItemInput, 'copies'> | null;
}

export function Label127TemplateDesigner({
  compact = false,
  sampleItem = null,
}: Label127TemplateDesignerProps) {
  const branding = useAppStore((s) => s.branding);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangFieldsConfig = useAppStore((s) => s.barangFieldsConfig);
  const template = useAppStore((s) => s.labelTemplateConfig);
  const setLabelTemplateConfig = useAppStore((s) => s.setLabelTemplateConfig);
  const resetLabelTemplateConfig = useAppStore((s) => s.resetLabelTemplateConfig);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [showInactiveBlocks, setShowInactiveBlocks] = useState(false);

  const renderContext: Label127RenderContext = useMemo(
    () => ({
      storeName: branding.nama_perusahaan || 'TOKO SUMBER JAYA',
      kodeModalAktif: kodeModalConfig.aktif,
      barangFieldsConfig,
    }),
    [branding.nama_perusahaan, kodeModalConfig.aktif, barangFieldsConfig]
  );

  const spec = useMemo(() => resolveSheetSpec(template), [template]);

  const previewSampleItem: Omit<Label127ItemInput, 'copies'> = useMemo(() => {
    if (sampleItem) return sampleItem;
    const customSamples: Record<string, string> = {
      deskripsi: 'Iridium Spark Plug Mesin Bensin',
      catatan: 'Rak A2 Baris 3',
      info_tambahan: 'Original Japan',
      kustom_1: 'Avanza / Xenia 2012-2021',
      kustom_2: '90919-01253',
      kustom_3: 'Kardus Merah',
      kustom_4: 'Garansi 6 Bulan',
    };
    return {
      key: 'preview-sample',
      barangId: 1,
      kode: 'SJ-000001',
      barcode: '8991009991111',
      nama: 'Busi Racing Iridium IX',
      tanggalMasukIso: '2026-12-03',
      tanggalMasukFormatted: '03/12/2026',
      satuanKode: 'PCS',
      supplierKode: 'ABC',
      hargaJual: 45000,
      kodeModal: 'AMJ ADJC',
      merek: 'NGK',
      customFields: barangFieldsConfig.fields.map((f) => ({
        key: f.key,
        label: f.label,
        value: customSamples[f.key] || `Contoh ${f.label}`,
      })),
    };
  }, [sampleItem, barangFieldsConfig.fields]);

  const updateTemplate = (patch: Partial<Label127TemplateConfig>) => {
    setLabelTemplateConfig({
      ...template,
      ...patch,
    });
  };

  const updateCustomSheet = (patch: Partial<Label127SheetDimensions>) => {
    setLabelTemplateConfig({
      ...template,
      sheetMode: 'CUSTOM',
      customSheet: {
        ...template.customSheet,
        ...patch,
      },
    });
  };

  const handleSheetModeChange = (mode: Label127SheetMode) => {
    if (mode === 'CUSTOM' && template.sheetMode !== 'CUSTOM') {
      const currentSpec = resolveSheetSpec(template);
      setLabelTemplateConfig({
        ...template,
        sheetMode: 'CUSTOM',
        customSheet: {
          sheetWidthMm: currentSpec.sheetWidthMm,
          sheetHeightMm: currentSpec.sheetHeightMm,
          labelWidthMm: currentSpec.labelWidthMm,
          labelHeightMm: currentSpec.labelHeightMm,
          cols: currentSpec.cols,
          rows: currentSpec.rows,
          marginLeftMm: currentSpec.marginLeftMm,
          marginTopMm: currentSpec.marginTopMm,
          colGapMm: currentSpec.colGapMm,
          rowGapMm: currentSpec.rowGapMm,
        },
      });
      return;
    }
    updateTemplate({ sheetMode: mode });
  };

  const updateBlock = (blockId: string, patch: Partial<Label127BlockConfig>) => {
    setLabelTemplateConfig({
      ...template,
      blocks: template.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    });
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= template.blocks.length) return;
    const next = [...template.blocks];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    if (next[0]?.sameRowWithPrev) {
      next[0] = { ...next[0], sameRowWithPrev: false };
    }
    setLabelTemplateConfig({
      ...template,
      blocks: next,
    });
  };

  const applyAllPrefixes = (showPrefixLabel: boolean) => {
    setLabelTemplateConfig({
      ...template,
      blocks: template.blocks.map((b) => {
        if (b.kind === 'barcode' || b.kind === 'store_name' || b.kind === 'nama_barang') {
          return b;
        }
        if (!showPrefixLabel) {
          return { ...b, showPrefixLabel: false };
        }
        const shouldEnable =
          b.kind === 'kode_supplier' || b.kind === 'merek' || b.kind.startsWith('field:');
        return { ...b, showPrefixLabel: shouldEnable };
      }),
    });
    showSnackbar(
      showPrefixLabel
        ? 'Tulisan awalan (Merek:, Sup:, Deskripsi:, dll) diaktifkan.'
        : 'Semua tulisan awalan (Merek:, Sup:, Deskripsi:, dll) dinonaktifkan.',
      'success'
    );
  };

  const applyAllCase = (textTransform: LabelTextTransform) => {
    setLabelTemplateConfig({
      ...template,
      blocks: template.blocks.map((b) => (b.kind === 'barcode' ? b : { ...b, textTransform })),
    });
    showSnackbar(
      textTransform === 'uppercase'
        ? 'Semua teks stiker diubah menjadi HURUF KAPITAL.'
        : 'Semua teks stiker diubah menjadi huruf normal.',
      'success'
    );
  };

  const applyVerticalStacking = () => {
    setLabelTemplateConfig({
      ...template,
      blocks: template.blocks.map((b) =>
        b.kind === 'merek' || b.kind.startsWith('field:') ? { ...b, sameRowWithPrev: false } : b
      ),
    });
    showSnackbar('Merek, Deskripsi, dan kolom tambahan disusun menurun ke bawah.', 'success');
  };

  const barcodeBlock = template.blocks.find((b) => b.kind === 'barcode');
  const visibleBlocks = useMemo(() => {
    return template.blocks
      .map((block, index) => ({
        block,
        index,
        activeBySettings: isBlockActiveBySettings(block, renderContext),
        displayLabel: resolveBlockDisplayLabel(block, barangFieldsConfig),
      }))
      .filter((entry) => showInactiveBlocks || entry.activeBySettings);
  }, [template.blocks, renderContext, barangFieldsConfig, showInactiveBlocks]);

  // Calculate preview zoom scale so tiny labels (30x11, 34x5) and 70x35 both inspect comfortably
  const stickerScale = useMemo(() => {
    const targetWidthMm = compact ? 92 : 104;
    const raw = targetWidthMm / Math.max(15, spec.labelWidthMm);
    return Math.min(3.1, Math.max(0.85, Number(raw.toFixed(2))));
  }, [spec.labelWidthMm, compact]);

  // Miniature sheet preview scale
  const miniSheetScale = useMemo(() => {
    const maxW = 190;
    const maxH = 190;
    const mmToPx = 3.7795;
    const wPx = spec.sheetWidthMm * mmToPx;
    const hPx = spec.sheetHeightMm * mmToPx;
    return Math.min(maxW / Math.max(50, wPx), maxH / Math.max(50, hPx), 0.45);
  }, [spec.sheetWidthMm, spec.sheetHeightMm]);

  const totalSlotsPerSheet = spec.cols * spec.rows;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* LEFT / MAIN CONTROLS */}
      <div className="xl:col-span-7 space-y-4">
        {/* 0. VARIASI PRESET LABEL (STANDAR & ITEM KECIL) */}
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Variasi Templat Label Siap Pakai (Standar &amp; Item Kecil)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pilih variasi ukuran kecil seperti TJ No. 123 atau TJ No. 99 dalam 1 klik, lalu
                sesuaikan lagi di bawah jika diperlukan.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {LABEL_TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setLabelTemplateConfig(createLabelTemplatePreset(preset.id));
                  showSnackbar(`Variasi "${preset.title}" diterapkan.`, 'success');
                }}
                className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                  template.sheetMode === preset.sheetMode
                    ? 'border-[#1565C0]/60 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 hover:border-[#1565C0]/50'
                }`}
              >
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {preset.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {preset.subtitle}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 1. SHEET & CUSTOM DIMENSIONS */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ruler className="w-4 h-4 text-[#1565C0]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Ukuran Kertas &amp; Stiker Label
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Pilih Tom &amp; Jerry No. 127, No. 123, No. 99, A4, atau desain sendiri ukuran
                  dalam milimeter (mm).
                </p>
              </div>
            </div>
            <Button
              size="small"
              color="inherit"
              startIcon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => {
                resetLabelTemplateConfig();
                showSnackbar('Templat Label 127 dikembalikan ke pengaturan bawaan.', 'info');
              }}
            >
              Reset Bawaan
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <FormControl size="small" className="flex-1 min-w-[240px]">
              <InputLabel>Mode Templat Kertas</InputLabel>
              <Select
                label="Mode Templat Kertas"
                value={template.sheetMode}
                onChange={(e) => handleSheetModeChange(e.target.value as Label127SheetMode)}
              >
                <MenuItem value="TOM_JERRY_127">{LABEL_127_SPECS.TOM_JERRY_127.label}</MenuItem>
                <MenuItem value="TOM_JERRY_123">{LABEL_127_SPECS.TOM_JERRY_123.label}</MenuItem>
                <MenuItem value="TOM_JERRY_99">{LABEL_127_SPECS.TOM_JERRY_99.label}</MenuItem>
                <MenuItem value="A4_127_GRID">{LABEL_127_SPECS.A4_127_GRID.label}</MenuItem>
                <MenuItem value="CUSTOM">
                  Desain Templat Sendiri ({template.customSheet.labelWidthMm}×
                  {template.customSheet.labelHeightMm} mm · {template.customSheet.cols}×
                  {template.customSheet.rows})
                </MenuItem>
              </Select>
            </FormControl>

            {template.sheetMode !== 'CUSTOM' && (
              <Button
                size="small"
                variant="outlined"
                onClick={() => handleSheetModeChange('CUSTOM')}
              >
                Ubah Ukuran Manual (mm)
              </Button>
            )}
          </div>

          {template.sheetMode === 'CUSTOM' && (
            <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2.5">
              <div className="text-xs font-bold text-[#1565C0] dark:text-blue-300">
                Desain Dimensi Kertas &amp; Stiker Sendiri (mm)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <TextField
                  label="Lebar Kertas (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.sheetWidthMm}
                  onChange={(e) =>
                    updateCustomSheet({ sheetWidthMm: Number(e.target.value) || 165 })
                  }
                  slotProps={{ htmlInput: { min: 40, max: 420, step: 0.5 } }}
                />
                <TextField
                  label="Tinggi Kertas (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.sheetHeightMm}
                  onChange={(e) =>
                    updateCustomSheet({ sheetHeightMm: Number(e.target.value) || 210 })
                  }
                  slotProps={{ htmlInput: { min: 20, max: 600, step: 0.5 } }}
                />
                <TextField
                  label="Lebar Stiker (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.labelWidthMm}
                  onChange={(e) =>
                    updateCustomSheet({ labelWidthMm: Number(e.target.value) || 30 })
                  }
                  slotProps={{ htmlInput: { min: 10, max: 250, step: 0.5 } }}
                />
                <TextField
                  label="Tinggi Stiker (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.labelHeightMm}
                  onChange={(e) =>
                    updateCustomSheet({ labelHeightMm: Number(e.target.value) || 11 })
                  }
                  slotProps={{ htmlInput: { min: 4, max: 250, step: 0.5 } }}
                />
                <TextField
                  label="Kolom (Ke Samping)"
                  type="number"
                  size="small"
                  value={template.customSheet.cols}
                  onChange={(e) =>
                    updateCustomSheet({
                      cols: Math.max(1, Math.min(15, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  slotProps={{ htmlInput: { min: 1, max: 15 } }}
                />
                <TextField
                  label="Baris (Ke Bawah)"
                  type="number"
                  size="small"
                  value={template.customSheet.rows}
                  onChange={(e) =>
                    updateCustomSheet({
                      rows: Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  slotProps={{ htmlInput: { min: 1, max: 60 } }}
                />
                <TextField
                  label="Margin Kiri (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.marginLeftMm}
                  onChange={(e) =>
                    updateCustomSheet({ marginLeftMm: Number(e.target.value) || 0 })
                  }
                  slotProps={{ htmlInput: { min: 0, max: 100, step: 0.25 } }}
                />
                <TextField
                  label="Margin Atas (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.marginTopMm}
                  onChange={(e) =>
                    updateCustomSheet({ marginTopMm: Number(e.target.value) || 0 })
                  }
                  slotProps={{ htmlInput: { min: 0, max: 100, step: 0.25 } }}
                />
                <TextField
                  label="Jarak Kolom (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.colGapMm}
                  onChange={(e) => updateCustomSheet({ colGapMm: Number(e.target.value) || 0 })}
                  slotProps={{ htmlInput: { min: 0, max: 60, step: 0.25 } }}
                />
                <TextField
                  label="Jarak Baris (mm)"
                  type="number"
                  size="small"
                  value={template.customSheet.rowGapMm}
                  onChange={(e) => updateCustomSheet({ rowGapMm: Number(e.target.value) || 0 })}
                  slotProps={{ htmlInput: { min: 0, max: 60, step: 0.25 } }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <TextField
              label="Padding Kiri/Kanan (mm)"
              type="number"
              size="small"
              value={template.paddingXmm}
              onChange={(e) => updateTemplate({ paddingXmm: Number(e.target.value) || 1 })}
              slotProps={{ htmlInput: { min: 0.2, max: 12, step: 0.2 } }}
            />
            <TextField
              label="Padding Atas/Bawah (mm)"
              type="number"
              size="small"
              value={template.paddingYmm}
              onChange={(e) => updateTemplate({ paddingYmm: Number(e.target.value) || 0.5 })}
              slotProps={{ htmlInput: { min: 0.1, max: 12, step: 0.1 } }}
            />
            <FormControl size="small">
              <InputLabel>Format Tanggal Masuk</InputLabel>
              <Select
                label="Format Tanggal Masuk"
                value={template.dateFormat}
                onChange={(e) => updateTemplate({ dateFormat: e.target.value as LabelDateFormat })}
              >
                <MenuItem value="DEFAULT">Standar Toko (03/12/2026)</MenuItem>
                <MenuItem value="DDMMYY">Ringkas 6 Digit (031226)</MenuItem>
                <MenuItem value="DDMMYYYY">8 Digit Tanpa Garis (03122026)</MenuItem>
                <MenuItem value="DD/MM/YY">Pendek (03/12/26)</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small">
              <InputLabel>Pemisah Elemen Sejajar</InputLabel>
              <Select
                label="Pemisah Elemen Sejajar"
                value={template.inlineSeparator}
                onChange={(e) =>
                  updateTemplate({ inlineSeparator: e.target.value as LabelInlineSeparator })
                }
              >
                <MenuItem value="dot">Titik Tengah ( · )</MenuItem>
                <MenuItem value="space">Spasi Biasa ( )</MenuItem>
                <MenuItem value="none">Rapat Tanpa Spasi (031226pcs)</MenuItem>
              </Select>
            </FormControl>
          </div>

          <div className="flex flex-wrap items-center gap-4 px-1">
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={template.kodeModalBrackets}
                  onChange={(e) => updateTemplate({ kodeModalBrackets: e.target.checked })}
                />
              }
              label={<span className="text-xs">Kurung Siku Kode Modal ([BJE])</span>}
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={template.showBorder}
                  onChange={(e) => updateTemplate({ showBorder: e.target.checked })}
                />
              }
              label={<span className="text-xs">Cetak Garis Batas Stiker (Test)</span>}
            />
          </div>
        </div>

        {/* 2. QUICK PRESETS & BARCODE */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Aksi Cepat Tata Letak &amp; Barcode Kecil
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="small"
              variant="outlined"
              startIcon={<EyeOff className="w-3.5 h-3.5" />}
              onClick={() => applyAllPrefixes(false)}
            >
              Nonaktifkan Tulisan Awalan (Merek/Deskripsi/Sup)
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() => applyAllPrefixes(true)}
            >
              Aktifkan Tulisan Awalan
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<CaseUpper className="w-3.5 h-3.5" />}
              onClick={() => applyAllCase('uppercase')}
            >
              Semua Huruf Kapital
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() => applyAllCase('normal')}
            >
              Semua Huruf Normal
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={applyVerticalStacking}
            >
              Merek &amp; Kolom Tambahan Menurun
            </Button>
          </div>

          {/* Barcode section */}
          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={Boolean(barcodeBlock?.enabled)}
                  onChange={(e) => {
                    if (barcodeBlock) {
                      updateBlock(barcodeBlock.id, { enabled: e.target.checked });
                    }
                  }}
                />
              }
              label={<span className="text-xs font-semibold">Barcode Kecil</span>}
            />
            {barcodeBlock?.enabled && (
              <>
                <FormControl size="small" sx={{ minWidth: 185 }}>
                  <InputLabel>Sumber Barcode</InputLabel>
                  <Select
                    label="Sumber Barcode"
                    value={template.barcodeSource}
                    onChange={(e) =>
                      updateTemplate({ barcodeSource: e.target.value as Label127BarcodeSource })
                    }
                  >
                    <MenuItem value="KODE">Kode Barang (Default)</MenuItem>
                    <MenuItem value="BARCODE">Barcode Master Barang</MenuItem>
                  </Select>
                </FormControl>
                <TextField
                  label="Tinggi Barcode (mm)"
                  type="number"
                  size="small"
                  sx={{ width: 140 }}
                  value={template.barcodeHeightMm}
                  onChange={(e) =>
                    updateTemplate({ barcodeHeightMm: Number(e.target.value) || 4.2 })
                  }
                  slotProps={{ htmlInput: { min: 2.5, max: 14, step: 0.3 } }}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={template.showBarcodeText}
                      onChange={(e) => updateTemplate({ showBarcodeText: e.target.checked })}
                    />
                  }
                  label={<span className="text-xs">Teks di Bawah Barcode</span>}
                />
              </>
            )}
          </div>
        </div>

        {/* 3. DRAG-FREE REORDERABLE BLOCK DESIGNER */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-[#1565C0]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Urutan, Kapitalisasi &amp; Tulisan Awalan Tiap Elemen Stiker
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Gunakan panah Naik/Turun untuk memindahkan posisi (misalnya Deskripsi ke bawah
                  Merek), atur huruf kapital, atau matikan awalan seperti &ldquo;Merek:&rdquo;,
                  &ldquo;Deskripsi:&rdquo;, &ldquo;Sup:&rdquo;.
                </p>
              </div>
            </div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={showInactiveBlocks}
                  onChange={(e) => setShowInactiveBlocks(e.target.checked)}
                />
              }
              label={<span className="text-xs">Tampilkan Kolom Barang Nonaktif</span>}
            />
          </div>

          <div className="space-y-2">
            {visibleBlocks.map(({ block, index, activeBySettings, displayLabel }) => {
              const isBarcode = block.kind === 'barcode';
              const placeholderPrefix =
                block.kind === 'merek' || block.kind.startsWith('field:')
                  ? `${displayLabel}:`
                  : block.prefixLabel || `${displayLabel}:`;

              return (
                <div
                  key={block.id}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    block.enabled && activeBySettings
                      ? 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
                      : 'border-slate-200/70 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/40 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Checkbox
                        size="small"
                        checked={block.enabled}
                        onChange={(e) => updateBlock(block.id, { enabled: e.target.checked })}
                      />
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {displayLabel}
                      </span>
                      {!activeBySettings && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                          {block.kind === 'kode_modal'
                            ? 'Kode Modal Nonaktif'
                            : 'Nonaktif di Pengaturan Barang'}
                        </span>
                      )}
                      {block.enabled && activeBySettings && !isBarcode && (
                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                          ({block.sameRowWithPrev ? 'Sejajar baris atas' : 'Baris baru menurun'})
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5">
                      <Tooltip title="Naikkan urutan ke atas">
                        <span>
                          <IconButton
                            size="small"
                            disabled={index === 0}
                            onClick={() => moveBlock(index, -1)}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title="Turunkan urutan ke bawah">
                        <span>
                          <IconButton
                            size="small"
                            disabled={index === template.blocks.length - 1}
                            onClick={() => moveBlock(index, 1)}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </div>
                  </div>

                  {block.enabled && (
                    <div className="mt-2 pl-7 flex flex-wrap items-center gap-2">
                      {!isBarcode && (
                        <>
                          <FormControlLabel
                            control={
                              <Checkbox
                                size="small"
                                checked={block.showPrefixLabel}
                                onChange={(e) =>
                                  updateBlock(block.id, { showPrefixLabel: e.target.checked })
                                }
                              />
                            }
                            label={<span className="text-[11px]">Tulisan Awalan</span>}
                          />

                          {block.showPrefixLabel && (
                            <TextField
                              label="Teks Awalan"
                              size="small"
                              sx={{ width: 130 }}
                              value={block.prefixLabel}
                              placeholder={placeholderPrefix}
                              onChange={(e) =>
                                updateBlock(block.id, { prefixLabel: e.target.value.slice(0, 30) })
                              }
                            />
                          )}

                          <FormControl size="small" sx={{ minWidth: 122 }}>
                            <InputLabel>Huruf</InputLabel>
                            <Select
                              label="Huruf"
                              value={block.textTransform}
                              onChange={(e) =>
                                updateBlock(block.id, {
                                  textTransform: e.target.value as LabelTextTransform,
                                })
                              }
                            >
                              <MenuItem value="normal">Normal</MenuItem>
                              <MenuItem value="uppercase">KAPITAL</MenuItem>
                              <MenuItem value="lowercase">huruf kecil</MenuItem>
                              <MenuItem value="capitalize">Judul Kapital</MenuItem>
                            </Select>
                          </FormControl>

                          <FormControl size="small" sx={{ minWidth: 145 }} disabled={index === 0}>
                            <InputLabel>Susunan Baris</InputLabel>
                            <Select
                              label="Susunan Baris"
                              value={block.sameRowWithPrev && index > 0 ? 'SAME_ROW' : 'NEW_LINE'}
                              onChange={(e) =>
                                updateBlock(block.id, {
                                  sameRowWithPrev: e.target.value === 'SAME_ROW',
                                })
                              }
                            >
                              <MenuItem value="NEW_LINE">Menurun (Baris Baru)</MenuItem>
                              <MenuItem value="SAME_ROW">Sejajar Baris Atas</MenuItem>
                            </Select>
                          </FormControl>
                        </>
                      )}

                      <FormControl size="small" sx={{ minWidth: 102 }}>
                        <InputLabel>Rata</InputLabel>
                        <Select
                          label="Rata"
                          value={block.align}
                          onChange={(e) =>
                            updateBlock(block.id, { align: e.target.value as LabelBlockAlign })
                          }
                        >
                          <MenuItem value="left">Kiri</MenuItem>
                          <MenuItem value="center">Tengah</MenuItem>
                          <MenuItem value="right">Kanan</MenuItem>
                        </Select>
                      </FormControl>

                      <TextField
                        label="Font (pt)"
                        type="number"
                        size="small"
                        sx={{ width: 82 }}
                        value={block.fontSizePt}
                        onChange={(e) =>
                          updateBlock(block.id, { fontSizePt: Number(e.target.value) || 5 })
                        }
                        slotProps={{ htmlInput: { min: 3.5, max: 16, step: 0.2 } }}
                      />

                      <FormControlLabel
                        control={
                          <Checkbox
                            size="small"
                            checked={block.bold}
                            onChange={(e) => updateBlock(block.id, { bold: e.target.checked })}
                          />
                        }
                        label={<span className="text-[11px]">Tebal</span>}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT: LIVE STICKER & SHEET PREVIEW */}
      <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Pratinjau Stiker 1:1 (Diperbesar)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ukuran stiker: {spec.labelWidthMm} × {spec.labelHeightMm} mm · Skala {stickerScale}×
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-5 flex items-center justify-center overflow-auto">
            <div
              className={`bg-white shadow-md rounded-sm overflow-hidden shrink-0 ${
                template.showBorder
                  ? 'border border-slate-500'
                  : 'border border-dashed border-slate-300'
              }`}
              style={{
                width: `${spec.labelWidthMm * stickerScale}mm`,
                height: `${spec.labelHeightMm * stickerScale}mm`,
              }}
            >
              <Label127StickerView
                item={previewSampleItem}
                template={template}
                context={renderContext}
                scale={stickerScale}
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-4">
            <div
              className="relative bg-white border border-slate-300 shadow-sm shrink-0"
              style={{
                width: `${spec.sheetWidthMm * miniSheetScale}mm`,
                height: `${spec.sheetHeightMm * miniSheetScale}mm`,
              }}
            >
              {Array.from({ length: totalSlotsPerSheet }).map((_, slotIdx) => {
                const col = slotIdx % spec.cols;
                const row = Math.floor(slotIdx / spec.cols);
                const x = spec.marginLeftMm + col * (spec.labelWidthMm + spec.colGapMm);
                const y = spec.marginTopMm + row * (spec.labelHeightMm + spec.rowGapMm);
                return (
                  <div
                    key={slotIdx}
                    className="absolute border border-blue-400/70 bg-blue-50/70"
                    style={{
                      left: `${x * miniSheetScale}mm`,
                      top: `${y * miniSheetScale}mm`,
                      width: `${spec.labelWidthMm * miniSheetScale}mm`,
                      height: `${spec.labelHeightMm * miniSheetScale}mm`,
                    }}
                  />
                );
              })}
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-bold text-slate-900 dark:text-slate-100">
                Ringkasan Lembar Aktif
              </div>
              <div>
                Kertas: <strong>{spec.sheetWidthMm} × {spec.sheetHeightMm} mm</strong>
              </div>
              <div>
                Stiker: <strong>{spec.labelWidthMm} × {spec.labelHeightMm} mm</strong>
              </div>
              <div>
                Susunan: <strong>{spec.cols} kolom × {spec.rows} baris = {totalSlotsPerSheet} stiker/lembar</strong>
              </div>
              <div className="text-[11px] text-slate-500">
                Semua perubahan langsung tersimpan otomatis dan langsung diterapkan saat mencetak
                label pembelian.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
