import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from '@mui/material';
import { Download, LayoutGrid, Printer, RotateCcw, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { getBarangFieldValue } from '../../shared/barangCustomFields.ts';
import { encodeKodeModal } from '../../shared/kodeModal.ts';
import { formatAngka, formatTanggal } from '../lib/format.ts';
import {
  buildLabel127Pages,
  createLabelTemplatePreset,
  exportLabel127Pdf,
  isBlockActiveBySettings,
  LABEL_127_SPECS,
  LABEL_TEMPLATE_PRESETS,
  resolveBlockDisplayLabel,
  resolveSheetSpec,
  type Label127BarcodeSource,
  type Label127ItemInput,
  type Label127RenderContext,
  type Label127SheetMode,
} from '../lib/label127.ts';
import { triggerCustomSheetPrint } from '../lib/printHelper.ts';
import { useAppStore } from '../stores/useAppStore.ts';
import type { BarangItem, SupplierItem } from '../types/master.ts';
import type { BeliRecord } from '../types/transaksi.ts';
import { Label127StickerView } from './Label127StickerView.tsx';
import { Label127TemplateDesigner } from './Label127TemplateDesigner.tsx';

interface EditableLabelRow extends Label127ItemInput {
  enabled: boolean;
  qtyBeli: number;
}

interface PrintLabel127DialogProps {
  open: boolean;
  beli: BeliRecord | null;
  barangList: BarangItem[];
  supplierList?: SupplierItem[];
  onClose: () => void;
}

export function PrintLabel127Dialog({
  open,
  beli,
  barangList,
  supplierList = [],
  onClose,
}: PrintLabel127DialogProps) {
  const branding = useAppStore((s) => s.branding);
  const kodeModalConfig = useAppStore((s) => s.kodeModalConfig);
  const barangFieldsConfig = useAppStore((s) => s.barangFieldsConfig);
  const devicePrinterName = useAppStore((s) => s.devicePrinterName);
  const template = useAppStore((s) => s.labelTemplateConfig);
  const setLabelTemplateConfig = useAppStore((s) => s.setLabelTemplateConfig);
  const resetLabelTemplateConfig = useAppStore((s) => s.resetLabelTemplateConfig);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [rows, setRows] = useState<EditableLabelRow[]>([]);
  const [startSlot, setStartSlot] = useState<number>(1);
  const [offsetXmm, setOffsetXmm] = useState<number>(0);
  const [offsetYmm, setOffsetYmm] = useState<number>(0);
  const [designerOpen, setDesignerOpen] = useState<boolean>(false);

  const renderContext: Label127RenderContext = useMemo(
    () => ({
      storeName: branding.nama_perusahaan || 'TOKO',
      kodeModalAktif: kodeModalConfig.aktif,
      barangFieldsConfig,
    }),
    [branding.nama_perusahaan, kodeModalConfig.aktif, barangFieldsConfig]
  );

  useEffect(() => {
    if (!open || !beli) return;
    const beliSupplier = supplierList.find((s) => Number(s.id) === Number(beli.supplier_id));
    const tglMasukFormatted = formatTanggal(beli.tanggal);
    const positiveDetails = (beli.details || []).filter((d) => Number(d.qty) > 0);

    const headerDiscFactor = 1 - Number(beli.diskon_persen || 0) / 100;
    const ppnFactor = 1 + Number(beli.ppn_persen || 0) / 100;

    const initialRows: EditableLabelRow[] = positiveDetails.map((d, idx) => {
      const master = barangList.find((b) => Number(b.id) === Number(d.barang_id));
      const qtyDasar =
        Number(d.qty_dasar) > 0
          ? Number(d.qty_dasar)
          : Math.max(0.0001, Number(d.qty || 1) * Math.max(0.0001, Number(d.faktor_konversi || 1)));
      const hargaBeliNetJadi =
        Number(d.qty) > 0
          ? (Number(d.subtotal || 0) * headerDiscFactor * ppnFactor) / qtyDasar
          : Number(d.harga_satuan || 0) * headerDiscFactor * ppnFactor;
      const modalBase =
        hargaBeliNetJadi > 0
          ? hargaBeliNetJadi
          : Number(master?.hpp_terakhir ?? master?.harga_beli ?? 0);
      const kodeModal =
        kodeModalConfig.aktif && modalBase > 0
          ? encodeKodeModal(modalBase, kodeModalConfig)
          : master?.kode_modal || '';
      const defaultCopies = Math.max(1, Math.min(999, Math.round(Number(d.qty) || 1)));
      const customFields = barangFieldsConfig.fields.map((fieldDef) => ({
        key: fieldDef.key,
        label: fieldDef.label,
        value: master ? getBarangFieldValue(master, fieldDef.key) : '',
      }));

      return {
        key: `${d.id || idx}-${d.barang_id}`,
        barangId: Number(d.barang_id),
        kode: master?.kode || d.barang_kode || `BRG-${d.barang_id}`,
        barcode: master?.barcode || master?.kode || d.barang_kode || '',
        nama: master?.nama || d.barang_nama || d.barang_kode || 'Barang',
        tanggalMasukIso: beli.tanggal,
        tanggalMasukFormatted: tglMasukFormatted,
        satuanKode: d.satuan_kode || master?.satuan_kode || 'PCS',
        supplierKode: beliSupplier?.kode || master?.supplier_kode || '',
        hargaJual: Number(master?.harga_jual ?? d.harga_satuan ?? 0),
        kodeModal,
        merek: master?.merek || '',
        customFields,
        copies: defaultCopies,
        qtyBeli: Number(d.qty) || 1,
        enabled: true,
      };
    });
    setRows(initialRows);
    setStartSlot(1);
  }, [open, beli, barangList, supplierList, kodeModalConfig, barangFieldsConfig]);

  const spec = useMemo(() => resolveSheetSpec(template), [template]);
  const maxSlotsPerPage = Math.max(1, spec.cols * spec.rows);

  useEffect(() => {
    if (startSlot > maxSlotsPerPage) {
      setStartSlot(1);
    }
  }, [maxSlotsPerPage, startSlot]);

  const activeInputs: Label127ItemInput[] = useMemo(
    () =>
      rows
        .filter((r) => r.enabled && r.copies > 0)
        .map(({ enabled: _e, qtyBeli: _q, ...rest }) => rest),
    [rows]
  );

  const totalLabels = useMemo(
    () => activeInputs.reduce((sum, item) => sum + item.copies, 0),
    [activeInputs]
  );

  const pages = useMemo(
    () =>
      buildLabel127Pages(activeInputs, {
        template,
        startSlot,
        offsetXmm,
        offsetYmm,
      }),
    [activeInputs, template, startSlot, offsetXmm, offsetYmm]
  );

  const previewScale = useMemo(() => {
    const raw = Math.min(130 / Math.max(40, spec.sheetWidthMm), 165 / Math.max(40, spec.sheetHeightMm));
    return Math.min(0.85, Math.max(0.45, Number(raw.toFixed(2))));
  }, [spec.sheetWidthMm, spec.sheetHeightMm]);

  if (!beli) return null;

  const isPriceShown = Boolean(template.blocks.find((b) => b.kind === 'harga_jual')?.enabled);
  const isBarcodeShown = Boolean(template.blocks.find((b) => b.kind === 'barcode')?.enabled);

  const toggleBlockEnabled = (blockId: string, enabled: boolean) => {
    setLabelTemplateConfig({
      ...template,
      blocks: template.blocks.map((b) => (b.id === blockId ? { ...b, enabled } : b)),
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
    setLabelTemplateConfig({ ...template, sheetMode: mode });
  };

  const handleResetAll = () => {
    resetLabelTemplateConfig();
    setOffsetXmm(0);
    setOffsetYmm(0);
    setStartSlot(1);
    showSnackbar('Templat label dikembalikan ke pengaturan bawaan.', 'info');
  };

  const handleDownloadPdf = () => {
    if (pages.length === 0) {
      showSnackbar('Pilih minimal 1 barang dengan jumlah label > 0.', 'warning');
      return;
    }
    exportLabel127Pdf(pages, template, renderContext, beli.no_bukti);
    showSnackbar(`PDF Label (${totalLabels} stiker) berhasil diunduh.`, 'success');
  };

  const handlePrintNow = async () => {
    if (pages.length === 0) {
      showSnackbar('Pilih minimal 1 barang dengan jumlah label > 0.', 'warning');
      return;
    }
    const res = await triggerCustomSheetPrint({
      widthMm: spec.sheetWidthMm,
      heightMm: spec.sheetHeightMm,
      bodyClassName: 'printing-label-127',
      deviceName: devicePrinterName,
      silent: false,
    });
    if (!res.ok && res.error) {
      showSnackbar(res.error, 'info');
    }
  };

  const quickToggleBlocks = template.blocks.filter(
    (b) => b.kind !== 'barcode' && isBlockActiveBySettings(b, renderContext)
  );

  return (
    <>
      <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
        <DialogTitle className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <div className="font-display font-bold flex items-center gap-2 text-base">
              <Tag className="w-4 h-4 text-[#1565C0]" />
              Cetak Label Barang Masuk ({beli.no_bukti})
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-normal mt-0.5">
              Ukuran stiker {spec.labelWidthMm} × {spec.labelHeightMm} mm ({spec.cols}×{spec.rows} ={' '}
              {maxSlotsPerPage}/lembar) · Tgl Masuk: <strong>{formatTanggal(beli.tanggal)}</strong>{' '}
              · Total {totalLabels} label ({pages.length} lembar)
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outlined"
              color="secondary"
              startIcon={<LayoutGrid className="w-4 h-4" />}
              onClick={() => setDesignerOpen(true)}
            >
              Desain &amp; Urutan Templat
            </Button>
            <Button
              variant="outlined"
              startIcon={<Download className="w-4 h-4" />}
              disabled={pages.length === 0}
              onClick={handleDownloadPdf}
            >
              Unduh PDF (Akurat mm)
            </Button>
            <Button
              variant="contained"
              startIcon={<Printer className="w-4 h-4" />}
              disabled={pages.length === 0}
              onClick={handlePrintNow}
            >
              Cetak Langsung
            </Button>
            <Button
              variant="text"
              color="inherit"
              startIcon={<X className="w-4 h-4" />}
              onClick={onClose}
            >
              Tutup
            </Button>
          </div>
        </DialogTitle>

        <DialogContent className="pt-4">
          {rows.length === 0 ? (
            <Alert severity="info">
              Faktur pembelian ini tidak memiliki item barang masuk dengan qty positif.
            </Alert>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-1">
              {/* LEFT: TEMPLATE SETTINGS & ITEM SELECTION */}
              <div className="lg:col-span-6 space-y-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/60 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Pengaturan Cetak &amp; Elemen Stiker
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="small"
                        startIcon={<LayoutGrid className="w-3 h-3" />}
                        onClick={() => setDesignerOpen(true)}
                      >
                        Ubah Urutan / Kapital
                      </Button>
                      <Button
                        size="small"
                        color="inherit"
                        startIcon={<RotateCcw className="w-3 h-3" />}
                        onClick={handleResetAll}
                      >
                        Reset
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5 pb-1 border-b border-slate-200/70 dark:border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Variasi Cepat Label (Standar &amp; Item Kecil):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {LABEL_TEMPLATE_PRESETS.map((preset) => (
                        <Button
                          key={preset.id}
                          size="small"
                          variant={template.sheetMode === preset.sheetMode ? 'contained' : 'outlined'}
                          onClick={() => {
                            setLabelTemplateConfig(createLabelTemplatePreset(preset.id));
                            showSnackbar(`Variasi "${preset.title}" dipilih.`, 'info');
                          }}
                          sx={{ fontSize: '0.68rem', py: 0.35, px: 1, textTransform: 'none' }}
                        >
                          {preset.title}
                        </Button>
                      ))}
                    </div>
                    {!kodeModalConfig.aktif &&
                      template.blocks.some((b) => b.kind === 'kode_modal' && b.enabled) && (
                        <Alert severity="warning" sx={{ py: 0.25, px: 1.5, fontSize: '0.72rem' }}>
                          Fitur Kode Modal belum aktif di Pengaturan Umum. Aktifkan Kode Modal agar
                          sandi modal tercetak otomatis di stiker.
                        </Alert>
                      )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <FormControl size="small" fullWidth>
                      <InputLabel>Templat Lembar Label</InputLabel>
                      <Select
                        label="Templat Lembar Label"
                        value={template.sheetMode}
                        onChange={(e) => handleSheetModeChange(e.target.value as Label127SheetMode)}
                      >
                        <MenuItem value="TOM_JERRY_127">{LABEL_127_SPECS.TOM_JERRY_127.label}</MenuItem>
                        <MenuItem value="TOM_JERRY_123">{LABEL_127_SPECS.TOM_JERRY_123.label}</MenuItem>
                        <MenuItem value="TOM_JERRY_99">{LABEL_127_SPECS.TOM_JERRY_99.label}</MenuItem>
                        <MenuItem value="A4_127_GRID">{LABEL_127_SPECS.A4_127_GRID.label}</MenuItem>
                        <MenuItem value="CUSTOM">
                          Desain Sendiri ({template.customSheet.labelWidthMm}×
                          {template.customSheet.labelHeightMm} mm · {template.customSheet.cols}×
                          {template.customSheet.rows})
                        </MenuItem>
                      </Select>
                    </FormControl>

                    <TextField
                      label={`Mulai Stiker Ke- (1–${maxSlotsPerPage})`}
                      type="number"
                      size="small"
                      value={startSlot}
                      onChange={(e) =>
                        setStartSlot(
                          Math.min(maxSlotsPerPage, Math.max(1, Math.round(Number(e.target.value) || 1)))
                        )
                      }
                      slotProps={{ htmlInput: { min: 1, max: maxSlotsPerPage } }}
                      helperText="Lewati stiker yang sudah terpakai"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <TextField
                      label="Geser Kiri/Kanan (mm)"
                      type="number"
                      size="small"
                      value={offsetXmm}
                      onChange={(e) =>
                        setOffsetXmm(Math.max(-20, Math.min(20, Number(e.target.value) || 0)))
                      }
                      slotProps={{ htmlInput: { step: 0.5, min: -20, max: 20 } }}
                    />
                    <TextField
                      label="Geser Atas/Bawah (mm)"
                      type="number"
                      size="small"
                      value={offsetYmm}
                      onChange={(e) =>
                        setOffsetYmm(Math.max(-20, Math.min(20, Number(e.target.value) || 0)))
                      }
                      slotProps={{ htmlInput: { step: 0.5, min: -20, max: 20 } }}
                    />
                  </div>

                  {/* Quick element checkboxes synced with saved template */}
                  <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-1">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Elemen Tampil di Stiker (ikuti urutan templat):
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0">
                      {quickToggleBlocks.map((b) => (
                        <FormControlLabel
                          key={b.id}
                          control={
                            <Checkbox
                              size="small"
                              checked={b.enabled}
                              onChange={(e) => toggleBlockEnabled(b.id, e.target.checked)}
                            />
                          }
                          label={
                            <span className="text-xs">
                              {resolveBlockDisplayLabel(b, barangFieldsConfig)}
                            </span>
                          }
                        />
                      ))}
                    </div>
                  </div>

                  {/* Barcode & border options */}
                  <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-3">
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={isBarcodeShown}
                          onChange={(e) => toggleBlockEnabled('barcode', e.target.checked)}
                        />
                      }
                      label={<span className="text-xs font-medium">Barcode Kecil</span>}
                    />
                    {isBarcodeShown && (
                      <FormControl size="small" sx={{ minWidth: 185 }}>
                        <InputLabel>Isi Barcode</InputLabel>
                        <Select
                          label="Isi Barcode"
                          value={template.barcodeSource}
                          onChange={(e) =>
                            setLabelTemplateConfig({
                              ...template,
                              barcodeSource: e.target.value as Label127BarcodeSource,
                            })
                          }
                        >
                          <MenuItem value="KODE">Kode Barang (Default)</MenuItem>
                          <MenuItem value="BARCODE">Barcode Master Barang</MenuItem>
                        </Select>
                      </FormControl>
                    )}
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={template.showBorder}
                          onChange={(e) =>
                            setLabelTemplateConfig({
                              ...template,
                              showBorder: e.target.checked,
                            })
                          }
                        />
                      }
                      label={<span className="text-xs">Garis Batas (Test)</span>}
                    />
                  </div>
                </div>

                {/* ITEM TABLE */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Daftar Barang Pembelian ({rows.length} item)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="small"
                        onClick={() =>
                          setRows((prev) =>
                            prev.map((r) => ({
                              ...r,
                              enabled: true,
                              copies: Math.max(1, Math.round(r.qtyBeli)),
                            }))
                          )
                        }
                      >
                        Semua = Qty Beli
                      </Button>
                      <Button
                        size="small"
                        onClick={() =>
                          setRows((prev) => prev.map((r) => ({ ...r, enabled: true, copies: 1 })))
                        }
                      >
                        Semua = 1
                      </Button>
                    </div>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {rows.map((r, idx) => (
                      <div key={r.key} className="p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2.5 text-xs">
                        <Checkbox
                          size="small"
                          checked={r.enabled}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                            )
                          }
                        />
                        <div className="flex-1 min-w-[140px]">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {r.nama}
                          </div>
                          <div className="text-[11px] font-tabular text-slate-500">
                            {r.kode} · {r.satuanKode}
                            {r.supplierKode ? ` · Sup:${r.supplierKode}` : ''} · Qty beli:{' '}
                            {formatAngka(r.qtyBeli)}
                          </div>
                        </div>
                        {isPriceShown && (
                          <TextField
                            label="Harga Jual"
                            type="number"
                            size="small"
                            sx={{ width: 112 }}
                            value={r.hargaJual}
                            onChange={(e) => {
                              const v = Math.max(0, Number(e.target.value) || 0);
                              setRows((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, hargaJual: v } : x))
                              );
                            }}
                          />
                        )}
                        <TextField
                          label="Jml Label"
                          type="number"
                          size="small"
                          sx={{ width: 84 }}
                          value={r.copies}
                          onChange={(e) => {
                            const v = Math.max(0, Math.min(999, Math.round(Number(e.target.value) || 0)));
                            setRows((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, copies: v, enabled: v > 0 ? true : x.enabled } : x
                              )
                            );
                          }}
                          slotProps={{ htmlInput: { min: 0, max: 999 } }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* RIGHT: VISUAL PREVIEW */}
              <div className="lg:col-span-6 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold">
                    Pratinjau Lembar Label ({spec.labelWidthMm} × {spec.labelHeightMm} mm)
                  </span>
                  <span>
                    Saat cetak pastikan skala <strong>100% / Actual Size</strong>
                  </span>
                </div>
                <div className="rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-4 max-h-[600px] overflow-auto flex flex-col items-center gap-4">
                  {spec.labelHeightMm <= 14 && activeInputs[0] && (
                    <div className="w-full rounded-lg border border-blue-200/80 dark:border-blue-900/50 bg-white/80 dark:bg-slate-950/60 p-2.5 flex flex-col items-center gap-1.5">
                      <div className="text-[10px] font-semibold text-[#1565C0] dark:text-blue-300">
                        Zoom Stiker Mini (2,6×) — {spec.labelWidthMm} × {spec.labelHeightMm} mm
                      </div>
                      <div
                        className="bg-white border border-dashed border-slate-400 shadow-xs overflow-hidden"
                        style={{
                          width: `${spec.labelWidthMm * 2.6}mm`,
                          height: `${spec.labelHeightMm * 2.6}mm`,
                        }}
                      >
                        <Label127StickerView
                          item={activeInputs[0]}
                          template={template}
                          context={renderContext}
                          scale={2.6}
                        />
                      </div>
                    </div>
                  )}

                  {pages.length === 0 ? (
                    <div className="py-12 text-xs text-slate-500">
                      Tidak ada label dipilih untuk dicetak.
                    </div>
                  ) : (
                    pages.map((page) => (
                      <div key={page.pageNumber} className="space-y-1 flex flex-col items-center">
                        <div className="text-[11px] font-semibold text-slate-500">
                          Lembar {page.pageNumber} / {pages.length} ({page.spec.sheetWidthMm} ×{' '}
                          {page.spec.sheetHeightMm} mm)
                        </div>
                        <div
                          className="relative bg-white shadow-md border border-slate-300 overflow-hidden"
                          style={{
                            width: `${page.spec.sheetWidthMm * previewScale}mm`,
                            height: `${page.spec.sheetHeightMm * previewScale}mm`,
                          }}
                        >
                          {page.slots.map((slot) => (
                            <div
                              key={slot.slotIndex}
                              className={`absolute rounded-sm ${
                                slot.item
                                  ? template.showBorder
                                    ? 'border border-slate-400 bg-white'
                                    : 'border border-dashed border-slate-200 bg-white'
                                  : 'border border-dashed border-slate-200/70 bg-slate-50/60'
                              }`}
                              style={{
                                left: `${slot.xMm * previewScale}mm`,
                                top: `${slot.yMm * previewScale}mm`,
                                width: `${slot.widthMm * previewScale}mm`,
                                height: `${slot.heightMm * previewScale}mm`,
                              }}
                            >
                              {slot.item ? (
                                <Label127StickerView
                                  item={slot.item}
                                  template={template}
                                  context={renderContext}
                                  scale={previewScale}
                                />
                              ) : (
                                <div
                                  className={`w-full h-full flex items-center justify-center text-slate-300 ${
                                    spec.labelHeightMm <= 10 ? 'text-[6px]' : 'text-[9px]'
                                  }`}
                                >
                                  #{slot.slotIndex + 1}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Embedded Template Designer Modal */}
      <Dialog open={designerOpen} onClose={() => setDesignerOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="font-display font-bold flex items-center gap-2 text-base">
            <LayoutGrid className="w-4 h-4 text-[#1565C0]" />
            Desain &amp; Urutan Templat Label 127
          </div>
          <Button variant="contained" size="small" onClick={() => setDesignerOpen(false)}>
            Selesai &amp; Terapkan
          </Button>
        </DialogTitle>
        <DialogContent className="pt-4">
          <div className="pt-1">
            <Label127TemplateDesigner compact sampleItem={activeInputs[0] || null} />
          </div>
        </DialogContent>
      </Dialog>

      {/* Dedicated exact-millimeter print portal */}
      {open && pages.length > 0 && typeof document !== 'undefined'
        ? createPortal(
            <div className="label-127-print-area">
              {pages.map((page) => (
                <div
                  key={page.pageNumber}
                  className="label-127-sheet relative bg-white overflow-hidden"
                  style={{
                    width: `${page.spec.sheetWidthMm}mm`,
                    height: `${page.spec.sheetHeightMm}mm`,
                  }}
                >
                  {page.slots.map((slot) => (
                    <div
                      key={slot.slotIndex}
                      className="absolute"
                      style={{
                        left: `${slot.xMm}mm`,
                        top: `${slot.yMm}mm`,
                        width: `${slot.widthMm}mm`,
                        height: `${slot.heightMm}mm`,
                        border: template.showBorder ? '0.2mm solid #94a3b8' : 'none',
                      }}
                    >
                      <Label127StickerView
                        item={slot.item}
                        template={template}
                        context={renderContext}
                        scale={1}
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
