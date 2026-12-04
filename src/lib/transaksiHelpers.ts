import type { BarangItem } from '../types/master.ts';

export interface QuickBarangInit {
  initialNama: string;
  initialBarcode: string;
}

/**
 * Menentukan apakah teks pencarian yang belum ditemukan di master lebih cocok
 * diisikan ke kolom Barcode (mis. hasil scan barcode numerik 6-18 digit)
 * atau langsung sebagai Nama Barang pada form Tambah Barang Cepat.
 */
export function inferQuickBarangInit(rawQuery: string): QuickBarangInit {
  const q = rawQuery.trim();
  if (!q) {
    return { initialNama: '', initialBarcode: '' };
  }
  if (/^\d{6,18}$/.test(q)) {
    return { initialNama: '', initialBarcode: q };
  }
  return { initialNama: q, initialBarcode: '' };
}

/**
 * Mencari kecocokan persis kode barang atau barcode utama/satuan (case-insensitive).
 */
export function findExactBarangMatch(
  barangList: BarangItem[],
  rawQuery: string
): { item: BarangItem; matchedBarcode?: string } | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;

  for (const b of barangList) {
    if ((b.barcode || '').toLowerCase() === q) {
      return { item: b, matchedBarcode: rawQuery.trim() };
    }
    const satMatch = b.satuan_list?.find((s) => (s.barcode_satuan || '').toLowerCase() === q);
    if (satMatch) {
      return { item: b, matchedBarcode: rawQuery.trim() };
    }
    if ((b.kode || '').toLowerCase() === q) {
      return { item: b };
    }
  }

  return null;
}
