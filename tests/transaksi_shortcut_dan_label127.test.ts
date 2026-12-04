import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_BARANG_FIELDS_CONFIG } from '../shared/barangCustomFields.ts';
import { CODE128_PATTERNS, encodeCode128B } from '../src/lib/code128.ts';
import {
  applyLabelTextTransform,
  buildLabel127Pages,
  computeStickerRows,
  createLabelTemplatePreset,
  DEFAULT_LABEL127_TEMPLATE,
  formatLabelEntryDate,
  LABEL_127_SPECS,
  normalizeLabel127TemplateConfig,
  resolveInlineSeparatorText,
  resolveLabelBarcodeValue,
  resolveSheetSpec,
} from '../src/lib/label127.ts';
import {
  getShortcutForAction,
  matchesShortcutCombo,
  SHORTCUT_ACTIONS,
} from '../src/lib/shortcuts.ts';
import { findExactBarangMatch, inferQuickBarangInit } from '../src/lib/transaksiHelpers.ts';
import type { BarangItem } from '../src/types/master.ts';

test('SHORTCUT_ACTIONS memiliki shortcut transaksi tambah_barang_cepat yang dapat dikustomisasi', () => {
  const meta = SHORTCUT_ACTIONS.find((a) => a.key === 'tambah_barang_cepat');
  assert.ok(meta, 'Shortcut tambah_barang_cepat harus terdaftar');
  assert.equal(meta.scope, 'transaksi');
  assert.equal(meta.route, undefined);
  assert.equal(getShortcutForAction(null, 'tambah_barang_cepat'), 'F3');
  assert.equal(
    getShortcutForAction({ tambah_barang_cepat: 'Ctrl+B' }, 'tambah_barang_cepat'),
    'Ctrl+B'
  );
  assert.equal(matchesShortcutCombo({ key: 'f3' }, 'F3'), true);
  assert.equal(matchesShortcutCombo({ key: 'b', ctrlKey: true }, 'Ctrl+B'), true);
  assert.equal(matchesShortcutCombo({ key: 'b', ctrlKey: false }, 'Ctrl+B'), false);
  assert.equal(matchesShortcutCombo(undefined, 'F3'), false);
});

test('inferQuickBarangInit membedakan barcode numerik vs nama barang', () => {
  assert.deepEqual(inferQuickBarangInit('8991009991234'), {
    initialNama: '',
    initialBarcode: '8991009991234',
  });
  assert.deepEqual(inferQuickBarangInit('  Filter Oli Avanza  '), {
    initialNama: 'Filter Oli Avanza',
    initialBarcode: '',
  });
  assert.deepEqual(inferQuickBarangInit('1234'), {
    initialNama: '1234',
    initialBarcode: '',
  });
});

test('findExactBarangMatch mencocokkan kode, barcode utama, dan barcode satuan', () => {
  const sampleBarang: BarangItem[] = [
    {
      id: 1,
      kode: 'SJ-000001',
      barcode: '8991009991111',
      nama: 'Busi Racing',
      kategori_id: 1,
      satuan_dasar_id: 1,
      gudang_default_id: 1,
      supplier_id: null,
      harga_beli: 15000,
      hpp_terakhir: 15000,
      harga_jual: 22000,
      harga_grosir: 20000,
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
      stok_total: 10,
      stok_per_gudang: [],
      satuan_list: [
        {
          satuan_id: 2,
          satuan_kode: 'BOX',
          faktor_konversi: 10,
          barcode_satuan: '8991009992222',
          harga_jual_level: 200000,
          is_default_jual: false,
          is_default_beli: true,
        },
      ],
    },
  ];

  assert.equal(findExactBarangMatch(sampleBarang, 'sj-000001')?.item.id, 1);
  assert.equal(findExactBarangMatch(sampleBarang, '8991009991111')?.matchedBarcode, '8991009991111');
  assert.equal(findExactBarangMatch(sampleBarang, '8991009992222')?.matchedBarcode, '8991009992222');
  assert.equal(findExactBarangMatch(sampleBarang, 'BARANG-BARU'), null);
});

test('Tabel CODE128_PATTERNS valid, unik, dan menghasilkan jumlah modul tepat', () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  const unique = new Set(CODE128_PATTERNS);
  assert.equal(unique.size, 107);

  for (let i = 0; i <= 105; i += 1) {
    const p = CODE128_PATTERNS[i];
    assert.equal(p.length, 6, `Pola ${i} harus 6 digit`);
    const sum = [...p].reduce((acc, ch) => acc + Number(ch), 0);
    assert.equal(sum, 11, `Pola ${i} harus berjumlah 11 modul`);
  }
  const stopSum = [...CODE128_PATTERNS[106]].reduce((acc, ch) => acc + Number(ch), 0);
  assert.equal(stopSum, 13);

  const enc = encodeCode128B('SJ-000001');
  assert.ok(enc);
  assert.equal(enc.totalModules, (9 + 3) * 11 + 2);
  assert.equal(encodeCode128B('   '), null);
});

test('applyLabelTextTransform dan normalizeLabel127TemplateConfig menangani huruf kapital dan validasi dimensi', () => {
  assert.equal(applyLabelTextTransform('Busi Iridium ngk', 'uppercase'), 'BUSI IRIDIUM NGK');
  assert.equal(applyLabelTextTransform('BUSI IRIDIUM', 'lowercase'), 'busi iridium');
  assert.equal(applyLabelTextTransform('busi iridium ngk', 'capitalize'), 'Busi Iridium Ngk');
  assert.equal(applyLabelTextTransform('Busi Iridium', 'normal'), 'Busi Iridium');

  const normalized = normalizeLabel127TemplateConfig({
    sheetMode: 'CUSTOM',
    customSheet: {
      sheetWidthMm: 9999,
      sheetHeightMm: 10,
      labelWidthMm: 50,
      labelHeightMm: 25,
      cols: 3,
      rows: 6,
    },
    blocks: [{ id: 'merek', showPrefixLabel: false, textTransform: 'uppercase' }],
  });

  assert.equal(normalized.sheetMode, 'CUSTOM');
  assert.equal(normalized.customSheet.sheetWidthMm, 420); // clamped max
  assert.equal(normalized.customSheet.sheetHeightMm, 20); // clamped min
  assert.equal(normalized.customSheet.cols, 3);
  assert.equal(normalized.blocks.length, DEFAULT_LABEL127_TEMPLATE.blocks.length);
  const merekBlock = normalized.blocks.find((b) => b.id === 'merek');
  assert.equal(merekBlock?.showPrefixLabel, false);
  assert.equal(merekBlock?.textTransform, 'uppercase');

  const spec = resolveSheetSpec(normalized);
  assert.equal(spec.labelWidthMm, 50);
  assert.equal(spec.labelHeightMm, 25);
});

test('computeStickerRows menyusun Merek & Deskripsi menurun, bisa memindahkan urutan, mematikan awalan, dan ubah huruf kapital', () => {
  const sampleItem = {
    key: 'a',
    barangId: 1,
    kode: 'SJ-000001',
    barcode: '8991009991111',
    nama: 'Busi Racing',
    tanggalMasukFormatted: '03/12/2026',
    satuanKode: 'PCS',
    supplierKode: 'ABC',
    hargaJual: 22000,
    kodeModal: 'BJE',
    merek: 'NGK',
    customFields: [
      { key: 'deskripsi' as const, label: 'Deskripsi', value: 'Iridium' },
      { key: 'kustom_1' as const, label: 'Used for Vehicle', value: 'Avanza 2018' },
    ],
  };

  const fieldsWithKustom1 = {
    ...DEFAULT_BARANG_FIELDS_CONFIG,
    fields: DEFAULT_BARANG_FIELDS_CONFIG.fields.map((f) =>
      f.key === 'kustom_1' ? { ...f, aktif: true } : f
    ),
  };

  const ctx = {
    storeName: 'Sumber Jaya',
    kodeModalAktif: true,
    barangFieldsConfig: fieldsWithKustom1,
  };

  // Default: harga_jual & barcode non-aktif, Merek / Deskripsi / Used for Vehicle menurun ke bawah
  const defaultRows = computeStickerRows(sampleItem, DEFAULT_LABEL127_TEMPLATE, ctx);
  assert.equal(defaultRows.some((r) => r.items.some((i) => i.kind === 'harga_jual')), false);
  assert.equal(defaultRows.some((r) => r.isBarcodeRow), false);

  const merekRow = defaultRows.find((r) => r.items.some((i) => i.kind === 'merek'));
  const deskRow = defaultRows.find((r) => r.items.some((i) => i.kind === 'field:deskripsi'));
  const kustomRow = defaultRows.find((r) => r.items.some((i) => i.kind === 'field:kustom_1'));
  assert.equal(merekRow?.items[0]?.text, 'Merek: NGK');
  assert.equal(merekRow?.items.length, 1);
  assert.equal(deskRow?.items[0]?.text, 'Deskripsi: Iridium');
  assert.equal(deskRow?.items.length, 1);
  assert.equal(kustomRow?.items[0]?.text, 'Used for Vehicle: Avanza 2018');
  assert.equal(kustomRow?.items.length, 1);

  // Kustom: nonaktifkan awalan "Merek:", "Deskripsi:", "Sup:", ubah Deskripsi jadi KAPITAL, dan pindahkan Deskripsi tepat di bawah Nama Barang (sebelum Merek)
  const customTemplate = normalizeLabel127TemplateConfig(DEFAULT_LABEL127_TEMPLATE);
  const deskIdx = customTemplate.blocks.findIndex((b) => b.id === 'field:deskripsi');
  const [deskBlock] = customTemplate.blocks.splice(deskIdx, 1);
  deskBlock.showPrefixLabel = false;
  deskBlock.textTransform = 'uppercase';
  const merekIdx = customTemplate.blocks.findIndex((b) => b.id === 'merek');
  customTemplate.blocks.splice(merekIdx, 0, deskBlock);

  customTemplate.blocks = customTemplate.blocks.map((b) => {
    if (b.id === 'merek' || b.id === 'kode_supplier') {
      return { ...b, showPrefixLabel: false };
    }
    return b;
  });

  const customRows = computeStickerRows(sampleItem, customTemplate, ctx);
  const idxDeskRow = customRows.findIndex((r) => r.items.some((i) => i.kind === 'field:deskripsi'));
  const idxMerekRow = customRows.findIndex((r) => r.items.some((i) => i.kind === 'merek'));
  assert.ok(idxDeskRow >= 0 && idxMerekRow > idxDeskRow, 'Deskripsi harus berada sebelum Merek');
  assert.equal(customRows[idxDeskRow].items[0]?.text, 'IRIDIUM');
  assert.equal(customRows[idxMerekRow].items[0]?.text, 'NGK');

  const supItem = customRows
    .flatMap((r) => r.items)
    .find((i) => i.kind === 'kode_supplier');
  assert.equal(supItem?.text, 'ABC'); // tanpa "SUP:"
});

test('buildLabel127Pages menyusun layout Tom & Jerry 127 (70x35 mm, 2x5), startSlot, dan offset kalibrasi', () => {
  const spec = LABEL_127_SPECS.TOM_JERRY_127;
  assert.equal(spec.labelWidthMm, 70);
  assert.equal(spec.labelHeightMm, 35);
  assert.equal(spec.cols * spec.rows, 10);

  const sampleItem = {
    key: 'a',
    barangId: 1,
    kode: 'SJ-000001',
    barcode: '8991009991111',
    nama: 'Busi Racing',
    tanggalMasukFormatted: '03/12/2026',
    satuanKode: 'PCS',
    supplierKode: 'ABC',
    hargaJual: 22000,
    kodeModal: 'ABC',
    merek: 'NGK',
    customFields: [
      { key: 'deskripsi' as const, label: 'Deskripsi', value: 'Iridium' },
      { key: 'kustom_1' as const, label: 'Used for Vehicle', value: 'Avanza 2018' },
    ],
    copies: 12,
  };

  assert.equal(resolveLabelBarcodeValue(sampleItem, 'KODE'), 'SJ-000001');
  assert.equal(resolveLabelBarcodeValue(sampleItem, 'BARCODE'), '8991009991111');

  const pages = buildLabel127Pages([sampleItem], {
    template: DEFAULT_LABEL127_TEMPLATE,
    startSlot: 4,
    offsetXmm: 1.5,
    offsetYmm: -2,
  });

  assert.equal(pages.length, 2);
  assert.equal(pages[0].slots.length, 10);
  assert.equal(pages[1].slots.length, 10);

  // 3 slot pertama kosong
  assert.equal(pages[0].slots[0].item, null);
  assert.equal(pages[0].slots[1].item, null);
  assert.equal(pages[0].slots[2].item, null);
  assert.equal(pages[0].slots[3].item?.kode, 'SJ-000001');
  assert.equal(pages[0].slots[3].item?.tanggalMasukFormatted, '03/12/2026');
  assert.equal(pages[0].slots[3].item?.supplierKode, 'ABC');

  // Halaman 1 terisi 7 label (index 3..9), halaman 2 terisi 5 label (index 0..4)
  assert.equal(pages[0].slots.filter((s) => s.item !== null).length, 7);
  assert.equal(pages[1].slots.filter((s) => s.item !== null).length, 5);

  // Cek offset kalibrasi pada slot kolom 0 baris 0
  assert.equal(pages[0].slots[0].xMm, spec.marginLeftMm + 1.5);
  assert.equal(pages[0].slots[0].yMm, spec.marginTopMm - 2);
});

test('Variasi TJ 123 (30x11 mm) dan TJ 99 (34x5 mm) serta format tanggal ringkas 031226pcs', () => {
  assert.equal(LABEL_127_SPECS.TOM_JERRY_123.labelWidthMm, 30);
  assert.equal(LABEL_127_SPECS.TOM_JERRY_123.labelHeightMm, 11);
  assert.equal(LABEL_127_SPECS.TOM_JERRY_123.cols * LABEL_127_SPECS.TOM_JERRY_123.rows, 72);

  assert.equal(LABEL_127_SPECS.TOM_JERRY_99.labelWidthMm, 34);
  assert.equal(LABEL_127_SPECS.TOM_JERRY_99.labelHeightMm, 5);
  assert.equal(LABEL_127_SPECS.TOM_JERRY_99.cols * LABEL_127_SPECS.TOM_JERRY_99.rows, 116);

  assert.equal(
    formatLabelEntryDate({ tanggalMasukIso: '2026-12-03', tanggalMasukFormatted: '03/12/2026' }, 'DDMMYY'),
    '031226'
  );
  assert.equal(
    formatLabelEntryDate({ tanggalMasukFormatted: '03/12/2026' }, 'DDMMYY'),
    '031226'
  );
  assert.equal(resolveInlineSeparatorText('none'), '');
  assert.equal(resolveInlineSeparatorText('space'), ' ');

  const tj123Preset = createLabelTemplatePreset('TJ123_MODAL_TGL_SATUAN');
  assert.equal(tj123Preset.sheetMode, 'TOM_JERRY_123');
  assert.equal(tj123Preset.dateFormat, 'DDMMYY');
  assert.equal(tj123Preset.kodeModalBrackets, false);
  assert.equal(tj123Preset.inlineSeparator, 'none');

  const sampleSmallItem = {
    key: 'small-1',
    barangId: 9,
    kode: 'SJ-000099',
    barcode: '',
    nama: 'Mur Baut 10mm',
    tanggalMasukIso: '2026-12-03',
    tanggalMasukFormatted: '03/12/2026',
    satuanKode: 'PCS',
    supplierKode: 'ABC',
    hargaJual: 2500,
    kodeModal: 'AMJ ADJC',
    merek: '',
    customFields: [],
    copies: 5,
  };

  const rows123 = computeStickerRows(sampleSmallItem, tj123Preset, {
    storeName: 'TOKO',
    kodeModalAktif: true,
  });
  assert.equal(rows123.length, 2);
  assert.equal(rows123[0].items.map((x) => x.text).join(''), 'amj adjc');
  assert.equal(
    rows123[1].items.map((x) => x.text).join(resolveInlineSeparatorText(tj123Preset.inlineSeparator)),
    '031226pcs'
  );

  const pages123 = buildLabel127Pages([sampleSmallItem], {
    template: tj123Preset,
    startSlot: 1,
    offsetXmm: 0,
    offsetYmm: 0,
  });
  assert.equal(pages123.length, 1);
  assert.equal(pages123[0].slots.length, 72);

  const tj99Preset = createLabelTemplatePreset('TJ99_SUPER_MINI');
  const pages99 = buildLabel127Pages([{ ...sampleSmallItem, copies: 120 }], {
    template: tj99Preset,
    startSlot: 1,
    offsetXmm: 0,
    offsetYmm: 0,
  });
  assert.equal(pages99.length, 2);
  assert.equal(pages99[0].slots.length, 116);
  assert.equal(pages99[1].slots.filter((s) => s.item !== null).length, 4);
});

