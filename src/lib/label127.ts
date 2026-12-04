import { jsPDF } from 'jspdf';
import type { BarangCustomFieldKey, BarangFieldsConfig } from '../../shared/barangCustomFields.ts';
import { encodeCode128B } from './code128.ts';

export type Label127SheetMode =
  | 'TOM_JERRY_127'
  | 'TOM_JERRY_123'
  | 'TOM_JERRY_99'
  | 'A4_127_GRID'
  | 'CUSTOM';
export type Label127BarcodeSource = 'KODE' | 'BARCODE';
export type LabelTextTransform = 'normal' | 'uppercase' | 'lowercase' | 'capitalize';
export type LabelBlockAlign = 'left' | 'center' | 'right';
export type LabelDateFormat = 'DEFAULT' | 'DDMMYY' | 'DDMMYYYY' | 'DD/MM/YY';
export type LabelInlineSeparator = 'dot' | 'space' | 'none';
export type LabelTemplatePresetId =
  | 'TJ127_STANDAR'
  | 'TJ123_MODAL_TGL_SATUAN'
  | 'TJ123_RINGKAS_BARANG'
  | 'TJ99_SUPER_MINI'
  | 'TJ99_KODE_HARGA';

export type Label127BlockKind =
  | 'store_name'
  | 'tanggal_masuk'
  | 'nama_barang'
  | 'kode_barang'
  | 'satuan'
  | 'kode_supplier'
  | 'kode_modal'
  | 'merek'
  | 'barcode'
  | 'harga_jual'
  | `field:${BarangCustomFieldKey}`;

export interface Label127BlockConfig {
  id: string;
  kind: Label127BlockKind;
  label: string;
  enabled: boolean;
  showPrefixLabel: boolean;
  prefixLabel: string;
  textTransform: LabelTextTransform;
  fontSizePt: number;
  bold: boolean;
  align: LabelBlockAlign;
  sameRowWithPrev: boolean;
}

export interface Label127SheetDimensions {
  sheetWidthMm: number;
  sheetHeightMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  cols: number;
  rows: number;
  marginLeftMm: number;
  marginTopMm: number;
  colGapMm: number;
  rowGapMm: number;
}

export interface Label127SheetSpec extends Label127SheetDimensions {
  id: Label127SheetMode;
  label: string;
}

export interface Label127TemplateConfig {
  sheetMode: Label127SheetMode;
  customSheet: Label127SheetDimensions;
  paddingXmm: number;
  paddingYmm: number;
  dateFormat: LabelDateFormat;
  kodeModalBrackets: boolean;
  inlineSeparator: LabelInlineSeparator;
  barcodeSource: Label127BarcodeSource;
  barcodeHeightMm: number;
  showBarcodeText: boolean;
  showBorder: boolean;
  blocks: Label127BlockConfig[];
}

export type Label127BuiltInSheetMode =
  | 'TOM_JERRY_127'
  | 'TOM_JERRY_123'
  | 'TOM_JERRY_99'
  | 'A4_127_GRID';

export const LABEL_127_SPECS: Record<Label127BuiltInSheetMode, Label127SheetSpec> = {
  TOM_JERRY_127: {
    id: 'TOM_JERRY_127',
    label: 'Tom & Jerry No. 127 (70×35 mm · 2×5 = 10/lembar · 165×210 mm)',
    sheetWidthMm: 165,
    sheetHeightMm: 210,
    labelWidthMm: 70,
    labelHeightMm: 35,
    cols: 2,
    rows: 5,
    marginLeftMm: 8,
    marginTopMm: 11,
    colGapMm: 9,
    rowGapMm: 3.25,
  },
  TOM_JERRY_123: {
    id: 'TOM_JERRY_123',
    label: 'Tom & Jerry No. 123 (30×11 mm · 4×18 = 72/lembar · 165×210 mm)',
    sheetWidthMm: 165,
    sheetHeightMm: 210,
    labelWidthMm: 30,
    labelHeightMm: 11,
    cols: 4,
    rows: 18,
    marginLeftMm: 15,
    marginTopMm: 4,
    colGapMm: 5,
    rowGapMm: 0.25,
  },
  TOM_JERRY_99: {
    id: 'TOM_JERRY_99',
    label: 'Tom & Jerry No. 99 (34×5 mm · 4×29 = 116/lembar · 165×210 mm)',
    sheetWidthMm: 165,
    sheetHeightMm: 210,
    labelWidthMm: 34,
    labelHeightMm: 5,
    cols: 4,
    rows: 29,
    marginLeftMm: 10,
    marginTopMm: 11,
    colGapMm: 3,
    rowGapMm: 1.5,
  },
  A4_127_GRID: {
    id: 'A4_127_GRID',
    label: 'Kertas A4 Grid 127 (70×35 mm · 2×7 = 14/lembar · 210×297 mm)',
    sheetWidthMm: 210,
    sheetHeightMm: 297,
    labelWidthMm: 70,
    labelHeightMm: 35,
    cols: 2,
    rows: 7,
    marginLeftMm: 28,
    marginTopMm: 13.5,
    colGapMm: 14,
    rowGapMm: 4,
  },
};

export function createDefaultLabel127Blocks(): Label127BlockConfig[] {
  return [
    {
      id: 'store_name',
      kind: 'store_name',
      label: 'Nama Toko',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: '',
      textTransform: 'uppercase',
      fontSizePt: 6,
      bold: true,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'tanggal_masuk',
      kind: 'tanggal_masuk',
      label: 'Tanggal Barang Masuk',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: 'Tgl:',
      textTransform: 'normal',
      fontSizePt: 6,
      bold: true,
      align: 'right',
      sameRowWithPrev: true,
    },
    {
      id: 'nama_barang',
      kind: 'nama_barang',
      label: 'Nama Barang',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 8,
      bold: true,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'kode_barang',
      kind: 'kode_barang',
      label: 'Kode Barang',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: 'Kode:',
      textTransform: 'uppercase',
      fontSizePt: 7,
      bold: true,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'satuan',
      kind: 'satuan',
      label: 'Satuan',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: 'Sat:',
      textTransform: 'uppercase',
      fontSizePt: 7,
      bold: true,
      align: 'left',
      sameRowWithPrev: true,
    },
    {
      id: 'kode_supplier',
      kind: 'kode_supplier',
      label: 'Kode Supplier',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: 'Sup:',
      textTransform: 'uppercase',
      fontSizePt: 7,
      bold: true,
      align: 'left',
      sameRowWithPrev: true,
    },
    {
      id: 'kode_modal',
      kind: 'kode_modal',
      label: 'Kode Modal',
      enabled: true,
      showPrefixLabel: false,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 7,
      bold: true,
      align: 'right',
      sameRowWithPrev: true,
    },
    {
      id: 'merek',
      kind: 'merek',
      label: 'Merek',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: 'Merek:',
      textTransform: 'normal',
      fontSizePt: 6.3,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:deskripsi',
      kind: 'field:deskripsi',
      label: 'Deskripsi',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: 'Deskripsi:',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:catatan',
      kind: 'field:catatan',
      label: 'Catatan Internal',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: 'Catatan:',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:info_tambahan',
      kind: 'field:info_tambahan',
      label: 'Info Tambahan',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: 'Info:',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:kustom_1',
      kind: 'field:kustom_1',
      label: 'Kolom Kustom 1',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:kustom_2',
      kind: 'field:kustom_2',
      label: 'Kolom Kustom 2',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:kustom_3',
      kind: 'field:kustom_3',
      label: 'Kolom Kustom 3',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'field:kustom_4',
      kind: 'field:kustom_4',
      label: 'Kolom Kustom 4',
      enabled: true,
      showPrefixLabel: true,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 6.2,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'barcode',
      kind: 'barcode',
      label: 'Barcode Kecil',
      enabled: false, // non-aktif secara bawaan
      showPrefixLabel: false,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 5.5,
      bold: false,
      align: 'left',
      sameRowWithPrev: false,
    },
    {
      id: 'harga_jual',
      kind: 'harga_jual',
      label: 'Harga Jual',
      enabled: false, // non-aktif secara bawaan
      showPrefixLabel: false,
      prefixLabel: '',
      textTransform: 'normal',
      fontSizePt: 9,
      bold: true,
      align: 'right',
      sameRowWithPrev: false,
    },
  ];
}

export const DEFAULT_LABEL127_TEMPLATE: Label127TemplateConfig = {
  sheetMode: 'TOM_JERRY_127',
  customSheet: {
    sheetWidthMm: LABEL_127_SPECS.TOM_JERRY_127.sheetWidthMm,
    sheetHeightMm: LABEL_127_SPECS.TOM_JERRY_127.sheetHeightMm,
    labelWidthMm: LABEL_127_SPECS.TOM_JERRY_127.labelWidthMm,
    labelHeightMm: LABEL_127_SPECS.TOM_JERRY_127.labelHeightMm,
    cols: LABEL_127_SPECS.TOM_JERRY_127.cols,
    rows: LABEL_127_SPECS.TOM_JERRY_127.rows,
    marginLeftMm: LABEL_127_SPECS.TOM_JERRY_127.marginLeftMm,
    marginTopMm: LABEL_127_SPECS.TOM_JERRY_127.marginTopMm,
    colGapMm: LABEL_127_SPECS.TOM_JERRY_127.colGapMm,
    rowGapMm: LABEL_127_SPECS.TOM_JERRY_127.rowGapMm,
  },
  paddingXmm: 2.5,
  paddingYmm: 2.0,
  dateFormat: 'DEFAULT',
  kodeModalBrackets: true,
  inlineSeparator: 'dot',
  barcodeSource: 'KODE',
  barcodeHeightMm: 4.2,
  showBarcodeText: true,
  showBorder: false,
  blocks: createDefaultLabel127Blocks(),
};

export interface LabelTemplatePresetMeta {
  id: LabelTemplatePresetId;
  title: string;
  subtitle: string;
  sheetMode: Label127BuiltInSheetMode;
}

export const LABEL_TEMPLATE_PRESETS: LabelTemplatePresetMeta[] = [
  {
    id: 'TJ127_STANDAR',
    title: 'TJ 127 — Standar Gudang',
    subtitle: '70×35 mm · Lengkap (Nama, Kode, Tgl, Satuan, Sup, Modal, Merek, Deskripsi)',
    sheetMode: 'TOM_JERRY_127',
  },
  {
    id: 'TJ123_MODAL_TGL_SATUAN',
    title: 'TJ 123 — Mini: Modal + Tgl Ringkas + Satuan',
    subtitle: '30×11 mm · Baris 1: Kode Modal · Baris 2: 031226pcs/set/krg',
    sheetMode: 'TOM_JERRY_123',
  },
  {
    id: 'TJ123_RINGKAS_BARANG',
    title: 'TJ 123 — Mini: Nama + Kode + Modal',
    subtitle: '30×11 mm · Baris 1: Nama Barang · Baris 2: Kode · Modal · Satuan',
    sheetMode: 'TOM_JERRY_123',
  },
  {
    id: 'TJ99_SUPER_MINI',
    title: 'TJ 99 — Super Mini: Modal + Tgl + Satuan',
    subtitle: '34×5 mm · 1 baris padat (116 stiker/lembar) untuk baut/komponen kecil',
    sheetMode: 'TOM_JERRY_99',
  },
  {
    id: 'TJ99_KODE_HARGA',
    title: 'TJ 99 — Super Mini: Kode + Modal + Harga',
    subtitle: '34×5 mm · 1 baris padat (Kode, Kode Modal, Harga Jual)',
    sheetMode: 'TOM_JERRY_99',
  },
];

function reorderBlocksByPriority(
  blocks: Label127BlockConfig[],
  priorityIds: string[],
  overrides: Record<string, Partial<Label127BlockConfig>>
): Label127BlockConfig[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const result: Label127BlockConfig[] = [];
  const used = new Set<string>();

  for (const id of priorityIds) {
    const base = byId.get(id);
    if (!base) continue;
    used.add(id);
    result.push({
      ...base,
      enabled: true,
      ...(overrides[id] || {}),
    });
  }

  for (const b of blocks) {
    if (used.has(b.id)) continue;
    result.push({
      ...b,
      enabled: false,
      sameRowWithPrev: false,
    });
  }
  return result;
}

export function createLabelTemplatePreset(presetId: LabelTemplatePresetId): Label127TemplateConfig {
  const baseBlocks = createDefaultLabel127Blocks();
  if (presetId === 'TJ127_STANDAR') {
    return normalizeLabel127TemplateConfig(DEFAULT_LABEL127_TEMPLATE);
  }

  if (presetId === 'TJ123_MODAL_TGL_SATUAN') {
    const spec = LABEL_127_SPECS.TOM_JERRY_123;
    return normalizeLabel127TemplateConfig({
      sheetMode: 'TOM_JERRY_123',
      customSheet: { ...spec },
      paddingXmm: 1.2,
      paddingYmm: 0.7,
      dateFormat: 'DDMMYY',
      kodeModalBrackets: false,
      inlineSeparator: 'none',
      barcodeSource: 'KODE',
      barcodeHeightMm: 3.5,
      showBarcodeText: false,
      showBorder: false,
      blocks: reorderBlocksByPriority(baseBlocks, ['kode_modal', 'tanggal_masuk', 'satuan'], {
        kode_modal: {
          showPrefixLabel: false,
          textTransform: 'lowercase',
          fontSizePt: 5.5,
          bold: true,
          align: 'left',
          sameRowWithPrev: false,
        },
        tanggal_masuk: {
          showPrefixLabel: false,
          textTransform: 'normal',
          fontSizePt: 5.0,
          bold: false,
          align: 'left',
          sameRowWithPrev: false,
        },
        satuan: {
          showPrefixLabel: false,
          textTransform: 'lowercase',
          fontSizePt: 5.0,
          bold: true,
          align: 'left',
          sameRowWithPrev: true,
        },
      }),
    });
  }

  if (presetId === 'TJ123_RINGKAS_BARANG') {
    const spec = LABEL_127_SPECS.TOM_JERRY_123;
    return normalizeLabel127TemplateConfig({
      sheetMode: 'TOM_JERRY_123',
      customSheet: { ...spec },
      paddingXmm: 1.2,
      paddingYmm: 0.7,
      dateFormat: 'DDMMYY',
      kodeModalBrackets: false,
      inlineSeparator: 'space',
      barcodeSource: 'KODE',
      barcodeHeightMm: 3.5,
      showBarcodeText: false,
      showBorder: false,
      blocks: reorderBlocksByPriority(
        baseBlocks,
        ['nama_barang', 'kode_barang', 'kode_modal', 'satuan'],
        {
          nama_barang: {
            showPrefixLabel: false,
            textTransform: 'normal',
            fontSizePt: 5.0,
            bold: true,
            align: 'left',
            sameRowWithPrev: false,
          },
          kode_barang: {
            showPrefixLabel: false,
            textTransform: 'uppercase',
            fontSizePt: 4.4,
            bold: false,
            align: 'left',
            sameRowWithPrev: false,
          },
          kode_modal: {
            showPrefixLabel: false,
            textTransform: 'lowercase',
            fontSizePt: 4.5,
            bold: true,
            align: 'left',
            sameRowWithPrev: true,
          },
          satuan: {
            showPrefixLabel: false,
            textTransform: 'lowercase',
            fontSizePt: 4.4,
            bold: false,
            align: 'right',
            sameRowWithPrev: true,
          },
        }
      ),
    });
  }

  if (presetId === 'TJ99_SUPER_MINI') {
    const spec = LABEL_127_SPECS.TOM_JERRY_99;
    return normalizeLabel127TemplateConfig({
      sheetMode: 'TOM_JERRY_99',
      customSheet: { ...spec },
      paddingXmm: 1.0,
      paddingYmm: 0.35,
      dateFormat: 'DDMMYY',
      kodeModalBrackets: false,
      inlineSeparator: 'space',
      barcodeSource: 'KODE',
      barcodeHeightMm: 3.0,
      showBarcodeText: false,
      showBorder: false,
      blocks: reorderBlocksByPriority(baseBlocks, ['kode_modal', 'tanggal_masuk', 'satuan'], {
        kode_modal: {
          showPrefixLabel: false,
          textTransform: 'lowercase',
          fontSizePt: 4.2,
          bold: true,
          align: 'left',
          sameRowWithPrev: false,
        },
        tanggal_masuk: {
          showPrefixLabel: false,
          textTransform: 'normal',
          fontSizePt: 4.0,
          bold: false,
          align: 'left',
          sameRowWithPrev: true,
        },
        satuan: {
          showPrefixLabel: false,
          textTransform: 'lowercase',
          fontSizePt: 4.0,
          bold: true,
          align: 'right',
          sameRowWithPrev: true,
        },
      }),
    });
  }

  // TJ99_KODE_HARGA
  const spec = LABEL_127_SPECS.TOM_JERRY_99;
  return normalizeLabel127TemplateConfig({
    sheetMode: 'TOM_JERRY_99',
    customSheet: { ...spec },
    paddingXmm: 1.0,
    paddingYmm: 0.35,
    dateFormat: 'DDMMYY',
    kodeModalBrackets: false,
    inlineSeparator: 'space',
    barcodeSource: 'KODE',
    barcodeHeightMm: 3.0,
    showBarcodeText: false,
    showBorder: false,
    blocks: reorderBlocksByPriority(baseBlocks, ['kode_barang', 'kode_modal', 'harga_jual'], {
      kode_barang: {
        showPrefixLabel: false,
        textTransform: 'uppercase',
        fontSizePt: 4.0,
        bold: true,
        align: 'left',
        sameRowWithPrev: false,
      },
      kode_modal: {
        showPrefixLabel: false,
        textTransform: 'lowercase',
        fontSizePt: 4.0,
        bold: false,
        align: 'left',
        sameRowWithPrev: true,
      },
      harga_jual: {
        showPrefixLabel: false,
        textTransform: 'normal',
        fontSizePt: 4.2,
        bold: true,
        align: 'right',
        sameRowWithPrev: true,
      },
    }),
  });
}

export function normalizeLabel127TemplateConfig(raw: unknown): Label127TemplateConfig {
  const defaults = DEFAULT_LABEL127_TEMPLATE;
  const defaultBlocks = createDefaultLabel127Blocks();
  if (!raw || typeof raw !== 'object') {
    return {
      ...defaults,
      customSheet: { ...defaults.customSheet },
      blocks: defaultBlocks,
    };
  }
  const obj = raw as Record<string, unknown>;
  const sheetMode: Label127SheetMode =
    obj.sheetMode === 'A4_127_GRID' ||
    obj.sheetMode === 'CUSTOM' ||
    obj.sheetMode === 'TOM_JERRY_127' ||
    obj.sheetMode === 'TOM_JERRY_123' ||
    obj.sheetMode === 'TOM_JERRY_99'
      ? obj.sheetMode
      : defaults.sheetMode;

  const rawSheet = (obj.customSheet && typeof obj.customSheet === 'object' ? obj.customSheet : {}) as Record<
    string,
    unknown
  >;
  const clampNum = (v: unknown, min: number, max: number, fb: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
  };

  const customSheet: Label127SheetDimensions = {
    sheetWidthMm: clampNum(rawSheet.sheetWidthMm, 40, 420, defaults.customSheet.sheetWidthMm),
    sheetHeightMm: clampNum(rawSheet.sheetHeightMm, 20, 600, defaults.customSheet.sheetHeightMm),
    labelWidthMm: clampNum(rawSheet.labelWidthMm, 10, 250, defaults.customSheet.labelWidthMm),
    labelHeightMm: clampNum(rawSheet.labelHeightMm, 4, 250, defaults.customSheet.labelHeightMm),
    cols: Math.round(clampNum(rawSheet.cols, 1, 15, defaults.customSheet.cols)),
    rows: Math.round(clampNum(rawSheet.rows, 1, 60, defaults.customSheet.rows)),
    marginLeftMm: clampNum(rawSheet.marginLeftMm, 0, 100, defaults.customSheet.marginLeftMm),
    marginTopMm: clampNum(rawSheet.marginTopMm, 0, 100, defaults.customSheet.marginTopMm),
    colGapMm: clampNum(rawSheet.colGapMm, 0, 60, defaults.customSheet.colGapMm),
    rowGapMm: clampNum(rawSheet.rowGapMm, 0, 60, defaults.customSheet.rowGapMm),
  };

  const defaultMap = new Map(defaultBlocks.map((b) => [b.id, b]));
  const seenIds = new Set<string>();
  const normalizedBlocks: Label127BlockConfig[] = [];

  if (Array.isArray(obj.blocks)) {
    for (const rawBlock of obj.blocks) {
      if (!rawBlock || typeof rawBlock !== 'object') continue;
      const b = rawBlock as Record<string, unknown>;
      const id = typeof b.id === 'string' ? b.id : '';
      const def = defaultMap.get(id);
      if (!def || seenIds.has(id)) continue;
      seenIds.add(id);
      const transform: LabelTextTransform =
        b.textTransform === 'uppercase' ||
        b.textTransform === 'lowercase' ||
        b.textTransform === 'capitalize' ||
        b.textTransform === 'normal'
          ? b.textTransform
          : def.textTransform;
      const align: LabelBlockAlign =
        b.align === 'left' || b.align === 'center' || b.align === 'right' ? b.align : def.align;
      normalizedBlocks.push({
        id: def.id,
        kind: def.kind,
        label: def.label,
        enabled: typeof b.enabled === 'boolean' ? b.enabled : def.enabled,
        showPrefixLabel:
          typeof b.showPrefixLabel === 'boolean' ? b.showPrefixLabel : def.showPrefixLabel,
        prefixLabel:
          typeof b.prefixLabel === 'string' ? b.prefixLabel.slice(0, 30) : def.prefixLabel,
        textTransform: transform,
        fontSizePt: clampNum(b.fontSizePt, 3.5, 16, def.fontSizePt),
        bold: typeof b.bold === 'boolean' ? b.bold : def.bold,
        align,
        sameRowWithPrev:
          typeof b.sameRowWithPrev === 'boolean' ? b.sameRowWithPrev : def.sameRowWithPrev,
      });
    }
  }

  for (const def of defaultBlocks) {
    if (!seenIds.has(def.id)) {
      normalizedBlocks.push({ ...def });
    }
  }

  const dateFormat: LabelDateFormat =
    obj.dateFormat === 'DDMMYY' ||
    obj.dateFormat === 'DDMMYYYY' ||
    obj.dateFormat === 'DD/MM/YY' ||
    obj.dateFormat === 'DEFAULT'
      ? obj.dateFormat
      : defaults.dateFormat;

  const inlineSeparator: LabelInlineSeparator =
    obj.inlineSeparator === 'space' ||
    obj.inlineSeparator === 'none' ||
    obj.inlineSeparator === 'dot'
      ? obj.inlineSeparator
      : defaults.inlineSeparator;

  return {
    sheetMode,
    customSheet,
    paddingXmm: clampNum(obj.paddingXmm, 0.2, 12, defaults.paddingXmm),
    paddingYmm: clampNum(obj.paddingYmm, 0.1, 12, defaults.paddingYmm),
    dateFormat,
    kodeModalBrackets:
      typeof obj.kodeModalBrackets === 'boolean'
        ? obj.kodeModalBrackets
        : defaults.kodeModalBrackets,
    inlineSeparator,
    barcodeSource: obj.barcodeSource === 'BARCODE' ? 'BARCODE' : 'KODE',
    barcodeHeightMm: clampNum(obj.barcodeHeightMm, 2.0, 14, defaults.barcodeHeightMm),
    showBarcodeText:
      typeof obj.showBarcodeText === 'boolean' ? obj.showBarcodeText : defaults.showBarcodeText,
    showBorder: typeof obj.showBorder === 'boolean' ? obj.showBorder : defaults.showBorder,
    blocks: normalizedBlocks,
  };
}

export function resolveInlineSeparatorText(mode: LabelInlineSeparator): string {
  if (mode === 'none') return '';
  if (mode === 'space') return ' ';
  return ' · ';
}

export function formatLabelEntryDate(
  item: { tanggalMasukIso?: string; tanggalMasukFormatted: string },
  mode: LabelDateFormat
): string {
  if (mode === 'DEFAULT') return item.tanggalMasukFormatted;
  const isoMatch = (item.tanggalMasukIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  let dd = '';
  let mm = '';
  let yyyy = '';
  if (isoMatch) {
    yyyy = isoMatch[1];
    mm = isoMatch[2];
    dd = isoMatch[3];
  } else {
    const dmyMatch = (item.tanggalMasukFormatted || '').trim().match(/^(\d{2})[/-](\d{2})[/-](\d{2,4})/);
    if (dmyMatch) {
      dd = dmyMatch[1];
      mm = dmyMatch[2];
      yyyy = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    }
  }
  if (!dd || !mm || !yyyy) return item.tanggalMasukFormatted;
  const yy = yyyy.slice(-2);
  if (mode === 'DDMMYY') return `${dd}${mm}${yy}`;
  if (mode === 'DDMMYYYY') return `${dd}${mm}${yyyy}`;
  if (mode === 'DD/MM/YY') return `${dd}/${mm}/${yy}`;
  return item.tanggalMasukFormatted;
}

export function resolveSheetSpec(template: Label127TemplateConfig): Label127SheetSpec {
  if (template.sheetMode === 'CUSTOM') {
    return {
      id: 'CUSTOM',
      label: `Desain Sendiri (${template.customSheet.labelWidthMm}×${template.customSheet.labelHeightMm} mm · ${template.customSheet.cols}×${template.customSheet.rows})`,
      ...template.customSheet,
    };
  }
  return LABEL_127_SPECS[template.sheetMode] || LABEL_127_SPECS.TOM_JERRY_127;
}

export function applyLabelTextTransform(text: string, mode: LabelTextTransform): string {
  if (!text) return '';
  if (mode === 'uppercase') return text.toUpperCase();
  if (mode === 'lowercase') return text.toLowerCase();
  if (mode === 'capitalize') {
    return text.replace(/\b([a-zA-Z\u00C0-\u024F])/g, (ch) => ch.toUpperCase());
  }
  return text;
}

export interface Label127CustomFieldValue {
  key: BarangCustomFieldKey;
  label: string;
  value: string;
}

export interface Label127ItemInput {
  key: string;
  barangId: number;
  kode: string;
  barcode: string;
  nama: string;
  tanggalMasukIso?: string;
  tanggalMasukFormatted: string;
  satuanKode: string;
  supplierKode: string;
  hargaJual: number;
  kodeModal: string;
  merek: string;
  customFields: Label127CustomFieldValue[];
  copies: number;
}

export interface Label127Slot {
  slotIndex: number;
  col: number;
  row: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  item: Omit<Label127ItemInput, 'copies'> | null;
}

export interface Label127Page {
  pageNumber: number;
  spec: Label127SheetSpec;
  slots: Label127Slot[];
}

export interface Label127LayoutOptions {
  template: Label127TemplateConfig;
  startSlot: number; // 1-based slot on page 1
  offsetXmm: number;
  offsetYmm: number;
}

export interface Label127RenderContext {
  storeName: string;
  kodeModalAktif: boolean;
  barangFieldsConfig?: BarangFieldsConfig;
}

export interface StickerRenderedElement {
  blockId: string;
  kind: Label127BlockKind;
  text: string;
  barcodeValue?: string;
  fontSizePt: number;
  bold: boolean;
  align: LabelBlockAlign;
}

export interface StickerVisualRow {
  rowKey: string;
  isBarcodeRow: boolean;
  items: StickerRenderedElement[];
}

export function resolveLabelBarcodeValue(
  item: Pick<Label127ItemInput, 'kode' | 'barcode'>,
  source: Label127BarcodeSource
): string {
  if (source === 'BARCODE') {
    return (item.barcode || item.kode || '').trim();
  }
  return (item.kode || item.barcode || '').trim();
}

function formatRupiahLabel(val: number): string {
  const num = Math.round(Number(val) || 0);
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export function resolveBlockDisplayLabel(
  block: Label127BlockConfig,
  barangFieldsConfig?: BarangFieldsConfig
): string {
  if (block.kind === 'merek') {
    return barangFieldsConfig?.label_merek || 'Merek';
  }
  if (block.kind.startsWith('field:')) {
    const key = block.kind.slice(6) as BarangCustomFieldKey;
    const fieldDef = barangFieldsConfig?.fields.find((f) => f.key === key);
    return fieldDef?.label || block.label;
  }
  return block.label;
}

export function isBlockActiveBySettings(
  block: Label127BlockConfig,
  context: Label127RenderContext
): boolean {
  if (block.kind === 'kode_modal' && !context.kodeModalAktif) return false;
  if (block.kind === 'merek' && context.barangFieldsConfig && !context.barangFieldsConfig.tampilkan_merek) {
    return false;
  }
  if (block.kind.startsWith('field:') && context.barangFieldsConfig) {
    const key = block.kind.slice(6) as BarangCustomFieldKey;
    const def = context.barangFieldsConfig.fields.find((f) => f.key === key);
    if (def && !def.aktif) return false;
  }
  return true;
}

/**
 * Menghasilkan daftar baris visual (menurun ke bawah atau sejajar per baris)
 * dari urutan blok pada Label127TemplateConfig. Dipakai bersama oleh Preview, Print, dan PDF.
 */
export function computeStickerRows(
  item: Omit<Label127ItemInput, 'copies'>,
  template: Label127TemplateConfig,
  context: Label127RenderContext
): StickerVisualRow[] {
  const rows: StickerVisualRow[] = [];

  for (const block of template.blocks) {
    if (!block.enabled) continue;
    if (!isBlockActiveBySettings(block, context)) continue;

    if (block.kind === 'barcode') {
      const barcodeValue = resolveLabelBarcodeValue(item, template.barcodeSource);
      if (!barcodeValue) continue;
      rows.push({
        rowKey: block.id,
        isBarcodeRow: true,
        items: [
          {
            blockId: block.id,
            kind: block.kind,
            text: applyLabelTextTransform(barcodeValue, block.textTransform),
            barcodeValue,
            fontSizePt: block.fontSizePt,
            bold: block.bold,
            align: block.align,
          },
        ],
      });
      continue;
    }

    let rawValue = '';
    let defaultPrefix = block.prefixLabel;

    switch (block.kind) {
      case 'store_name':
        rawValue = context.storeName.trim();
        break;
      case 'tanggal_masuk':
        rawValue = formatLabelEntryDate(item, template.dateFormat);
        break;
      case 'nama_barang':
        rawValue = item.nama || item.kode;
        break;
      case 'kode_barang':
        rawValue = item.kode;
        break;
      case 'satuan':
        rawValue = item.satuanKode;
        break;
      case 'kode_supplier':
        rawValue = item.supplierKode;
        break;
      case 'kode_modal':
        rawValue = item.kodeModal
          ? template.kodeModalBrackets
            ? `[${item.kodeModal}]`
            : item.kodeModal
          : '';
        break;
      case 'merek':
        rawValue = item.merek.trim();
        defaultPrefix =
          block.prefixLabel.trim() || `${context.barangFieldsConfig?.label_merek || 'Merek'}:`;
        break;
      case 'harga_jual':
        rawValue = formatRupiahLabel(item.hargaJual);
        break;
      default:
        if (block.kind.startsWith('field:')) {
          const fieldKey = block.kind.slice(6) as BarangCustomFieldKey;
          const found = item.customFields.find((cf) => cf.key === fieldKey);
          rawValue = found?.value.trim() || '';
          const activeDef = context.barangFieldsConfig?.fields.find((f) => f.key === fieldKey);
          const dynamicLabel = activeDef?.label || found?.label || block.label;
          defaultPrefix = block.prefixLabel.trim() || `${dynamicLabel}:`;
        }
        break;
    }

    if (!rawValue) continue;

    const prefix = block.showPrefixLabel && defaultPrefix.trim() ? `${defaultPrefix.trim()} ` : '';
    const fullText = applyLabelTextTransform(`${prefix}${rawValue}`, block.textTransform);

    const rendered: StickerRenderedElement = {
      blockId: block.id,
      kind: block.kind,
      text: fullText,
      fontSizePt: block.fontSizePt,
      bold: block.bold,
      align: block.align,
    };

    const canAppendToPrev =
      block.sameRowWithPrev && rows.length > 0 && !rows[rows.length - 1].isBarcodeRow;
    if (canAppendToPrev) {
      rows[rows.length - 1].items.push(rendered);
    } else {
      rows.push({
        rowKey: block.id,
        isBarcodeRow: false,
        items: [rendered],
      });
    }
  }

  return rows;
}

export function buildLabel127Pages(
  items: Label127ItemInput[],
  options: Label127LayoutOptions
): Label127Page[] {
  const spec = resolveSheetSpec(options.template);
  const perPage = Math.max(1, spec.cols * spec.rows);
  const clampedStart = Math.min(Math.max(1, Math.round(options.startSlot || 1)), perPage);
  const leadingBlanks = clampedStart - 1;

  const expanded: Array<Omit<Label127ItemInput, 'copies'> | null> = [];
  for (let i = 0; i < leadingBlanks; i += 1) {
    expanded.push(null);
  }
  for (const entry of items) {
    const count = Math.max(0, Math.min(999, Math.round(entry.copies || 0)));
    if (count <= 0) continue;
    const { copies: _ignored, ...itemPayload } = entry;
    for (let c = 0; c < count; c += 1) {
      expanded.push(itemPayload);
    }
  }

  if (expanded.length === leadingBlanks) {
    return [];
  }

  const pageCount = Math.ceil(expanded.length / perPage);
  const pages: Label127Page[] = [];

  for (let p = 0; p < pageCount; p += 1) {
    const slots: Label127Slot[] = [];
    for (let s = 0; s < perPage; s += 1) {
      const col = s % spec.cols;
      const row = Math.floor(s / spec.cols);
      const xMm =
        spec.marginLeftMm + col * (spec.labelWidthMm + spec.colGapMm) + (options.offsetXmm || 0);
      const yMm =
        spec.marginTopMm + row * (spec.labelHeightMm + spec.rowGapMm) + (options.offsetYmm || 0);
      const globalIdx = p * perPage + s;
      slots.push({
        slotIndex: s,
        col,
        row,
        xMm,
        yMm,
        widthMm: spec.labelWidthMm,
        heightMm: spec.labelHeightMm,
        item: globalIdx < expanded.length ? expanded[globalIdx] : null,
      });
    }
    pages.push({
      pageNumber: p + 1,
      spec,
      slots,
    });
  }

  return pages;
}

export function exportLabel127Pdf(
  pages: Label127Page[],
  template: Label127TemplateConfig,
  context: Label127RenderContext,
  fileNameBase: string
): void {
  if (pages.length === 0) return;
  const spec = pages[0].spec;
  const doc = new jsPDF({
    orientation: spec.sheetWidthMm > spec.sheetHeightMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [spec.sheetWidthMm, spec.sheetHeightMm],
  });

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage(
        [spec.sheetWidthMm, spec.sheetHeightMm],
        spec.sheetWidthMm > spec.sheetHeightMm ? 'landscape' : 'portrait'
      );
    }

    for (const slot of page.slots) {
      if (template.showBorder) {
        doc.setDrawColor(180, 180, 180);
        doc.setLineWidth(0.2);
        doc.rect(slot.xMm, slot.yMm, slot.widthMm, slot.heightMm);
      }

      if (!slot.item) continue;
      const padX = template.paddingXmm;
      const padY = template.paddingYmm;
      const innerW = Math.max(8, slot.widthMm - padX * 2);
      const maxBottomY = slot.yMm + slot.heightMm - padY;
      const visualRows = computeStickerRows(slot.item, template, context);
      const firstRowMaxPt = visualRows[0]?.items.length
        ? Math.max(...visualRows[0].items.map((x) => x.fontSizePt))
        : 6;
      let curY = slot.yMm + padY + Math.max(1.2, firstRowMaxPt * 0.34);
      const joinSep = resolveInlineSeparatorText(template.inlineSeparator);
      const rowGap = slot.heightMm <= 14 ? 0.25 : 0.5;

      for (const vRow of visualRows) {
        if (curY > maxBottomY + 0.3) break;

        if (vRow.isBarcodeRow && vRow.items[0]?.barcodeValue) {
          const bItem = vRow.items[0];
          const encoded = encodeCode128B(bItem.barcodeValue!);
          if (encoded) {
            const barH = Math.min(template.barcodeHeightMm, Math.max(2.0, maxBottomY - curY));
            const maxBarW = innerW * 0.72;
            const moduleW = Math.min(0.32, maxBarW / encoded.totalModules);
            const totalDrawW = moduleW * encoded.totalModules;
            const startBarX =
              bItem.align === 'center'
                ? slot.xMm + (slot.widthMm - totalDrawW) / 2
                : bItem.align === 'right'
                  ? slot.xMm + slot.widthMm - padX - totalDrawW
                  : slot.xMm + padX;
            doc.setFillColor(15, 23, 42);
            for (const bar of encoded.bars) {
              doc.rect(startBarX + bar.x * moduleW, curY - 1.5, bar.w * moduleW, barH, 'F');
            }
            curY += barH - 1.2;
            if (template.showBarcodeText) {
              doc.setFont('courier', bItem.bold ? 'bold' : 'normal');
              doc.setFontSize(bItem.fontSizePt);
              doc.setTextColor(71, 85, 105);
              doc.text(bItem.text.slice(0, 28), startBarX, curY + 1.6);
              curY += 2.6;
            } else {
              curY += 0.8;
            }
          }
          continue;
        }

        const leftGroup = vRow.items.filter((x) => x.align === 'left');
        const centerGroup = vRow.items.filter((x) => x.align === 'center');
        const rightGroup = vRow.items.filter((x) => x.align === 'right');

        const maxPt = Math.max(...vRow.items.map((x) => x.fontSizePt), 3.5);
        const lineHeightMm = Math.max(1.5, maxPt * 0.4);

        if (vRow.items.length === 1 && leftGroup.length === 1) {
          const single = leftGroup[0];
          const isMono =
            single.kind === 'kode_barang' ||
            single.kind === 'kode_modal' ||
            single.kind === 'tanggal_masuk';
          doc.setFont(isMono ? 'courier' : 'helvetica', single.bold ? 'bold' : 'normal');
          doc.setFontSize(single.fontSizePt);
          doc.setTextColor(15, 23, 42);
          const wrapped = (doc.splitTextToSize(single.text, innerW) as string[]).slice(
            0,
            slot.heightMm <= 14 ? 1 : 2
          );
          doc.text(wrapped, slot.xMm + padX, curY);
          curY += wrapped.length * lineHeightMm + rowGap;
          continue;
        }

        if (leftGroup.length > 0) {
          const lead = leftGroup[0];
          const isMono =
            lead.kind === 'kode_barang' ||
            lead.kind === 'kode_modal' ||
            lead.kind === 'tanggal_masuk';
          doc.setFont(isMono ? 'courier' : 'helvetica', lead.bold ? 'bold' : 'normal');
          doc.setFontSize(lead.fontSizePt);
          doc.setTextColor(15, 23, 42);
          const joined = leftGroup.map((x) => x.text).join(joinSep);
          const maxLeftW = rightGroup.length > 0 ? innerW * 0.72 : innerW;
          const clipped = (doc.splitTextToSize(joined, maxLeftW) as string[])[0] || joined;
          doc.text(clipped, slot.xMm + padX, curY);
        }

        if (centerGroup.length > 0) {
          const lead = centerGroup[0];
          doc.setFont('helvetica', lead.bold ? 'bold' : 'normal');
          doc.setFontSize(lead.fontSizePt);
          doc.setTextColor(15, 23, 42);
          doc.text(
            centerGroup.map((x) => x.text).join(joinSep),
            slot.xMm + slot.widthMm / 2,
            curY,
            { align: 'center' }
          );
        }

        if (rightGroup.length > 0) {
          const lead = rightGroup[0];
          const isMono =
            lead.kind === 'kode_barang' ||
            lead.kind === 'kode_modal' ||
            lead.kind === 'tanggal_masuk';
          doc.setFont(isMono ? 'courier' : 'helvetica', lead.bold ? 'bold' : 'normal');
          doc.setFontSize(lead.fontSizePt);
          doc.setTextColor(15, 23, 42);
          doc.text(
            rightGroup.map((x) => x.text).join(joinSep),
            slot.xMm + slot.widthMm - padX,
            curY,
            { align: 'right' }
          );
        }

        curY += lineHeightMm + rowGap;
      }
    }
  });

  const safeName = (fileNameBase || 'pembelian').replace(/[^A-Za-z0-9_-]+/g, '-');
  const tagNum =
    spec.id === 'TOM_JERRY_123'
      ? '123'
      : spec.id === 'TOM_JERRY_99'
        ? '99'
        : spec.id === 'A4_127_GRID'
          ? 'A4-127'
          : spec.id === 'CUSTOM'
            ? 'Custom'
            : '127';
  doc.save(`Label-${tagNum}-${safeName}.pdf`);
}
