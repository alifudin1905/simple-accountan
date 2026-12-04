export interface JualLineRecord {
  id: number;
  jual_id: number;
  no_urut: number;
  barang_id: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_id: number;
  satuan_kode?: string;
  faktor_konversi: number;
  qty: number;
  qty_dasar: number;
  harga_satuan: number;
  diskon_persen: number;
  subtotal: number;
  hpp: number;
  is_retur: boolean;
  ref_detail_id?: number | null;
}

export interface JualRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  pelanggan_id: number;
  pelanggan_nama?: string;
  sales_id: number | null;
  sales_nama?: string;
  gudang_id: number;
  gudang_nama?: string;
  termin_id: number | null;
  termin_nama?: string;
  tgl_jatuh_tempo: string | null;
  cara_bayar: 'TUNAI' | 'KREDIT';
  subtotal: number;
  diskon_persen: number;
  diskon_nominal: number;
  ppn_persen: number;
  ppn_nominal: number;
  total: number;
  dibayar: number;
  kembalian: number;
  sisa_piutang: number;
  status: 'LUNAS' | 'BELUM_LUNAS' | 'BATAL';
  alasan_batal: string | null;
  keterangan: string;
  created_at: string;
  details: JualLineRecord[];
}

export interface ReturJualRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  jual_id: number | null;
  ref_no_bukti?: string;
  pelanggan_id: number;
  pelanggan_nama?: string;
  gudang_id: number;
  gudang_nama?: string;
  total: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  details: Array<{
    id: number;
    barang_id: number;
    barang_kode?: string;
    barang_nama?: string;
    satuan_kode?: string;
    qty: number;
    harga_satuan: number;
    subtotal: number;
  }>;
}

export interface OpenPiutangItem {
  id: number;
  no_bukti: string;
  tanggal: string;
  tgl_jatuh_tempo: string | null;
  pelanggan_id: number;
  pelanggan_nama: string;
  total: number;
  dibayar: number;
  sisa_piutang: number;
}

export interface TerimaPiutangRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  pelanggan_id: number;
  pelanggan_nama?: string;
  coa_kas_nama?: string;
  total_terima: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  alokasi: Array<{ id: number; jual_id: number; no_faktur?: string; jumlah_bayar: number }>;
}

export interface BeliLineRecord {
  id: number;
  beli_id: number;
  no_urut: number;
  barang_id: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_id: number;
  satuan_kode?: string;
  faktor_konversi: number;
  qty: number;
  qty_dasar: number;
  harga_satuan: number;
  diskon1_persen: number;
  diskon2_persen: number;
  diskon3_persen: number;
  subtotal: number;
  is_retur: boolean;
  ref_detail_id?: number | null;
}

export interface ReferensiReturItem {
  detail_id: number;
  faktur_id: number;
  no_bukti: string;
  tanggal: string;
  barang_id: number;
  barang_kode: string;
  barang_nama: string;
  satuan_id: number;
  satuan_kode: string;
  qty: number;
  harga_satuan: number;
  hpp?: number;
}

export interface BeliRecord {
  id: number;
  no_bukti: string;
  no_faktur_supplier: string;
  tanggal: string;
  supplier_id: number;
  supplier_nama?: string;
  gudang_id: number;
  gudang_nama?: string;
  termin_id: number | null;
  termin_nama?: string;
  tgl_jatuh_tempo: string | null;
  cara_bayar: 'TUNAI' | 'KREDIT';
  subtotal: number;
  diskon_persen: number;
  diskon_nominal: number;
  ppn_persen: number;
  ppn_nominal: number;
  total: number;
  dibayar: number;
  sisa_hutang: number;
  status: 'DRAFT' | 'POSTED' | 'BATAL';
  alasan_batal: string | null;
  keterangan: string;
  created_at: string;
  details: BeliLineRecord[];
}

export interface ReturBeliRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  beli_id: number | null;
  ref_no_bukti?: string;
  supplier_id: number;
  supplier_nama?: string;
  gudang_id: number;
  gudang_nama?: string;
  total: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  details: Array<{
    id: number;
    barang_id: number;
    barang_kode?: string;
    barang_nama?: string;
    satuan_kode?: string;
    qty: number;
    harga_satuan: number;
    subtotal: number;
  }>;
}

export interface OpenHutangItem {
  id: number;
  no_bukti: string;
  no_faktur_supplier: string;
  tanggal: string;
  tgl_jatuh_tempo: string | null;
  supplier_id: number;
  supplier_nama: string;
  total: number;
  dibayar: number;
  sisa_hutang: number;
}

export interface BayarHutangRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  supplier_id: number;
  supplier_nama?: string;
  coa_kas_nama?: string;
  total_bayar: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  alokasi: Array<{ id: number; beli_id: number; no_faktur?: string; jumlah_bayar: number }>;
}

export interface MutasiRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  gudang_asal_id: number;
  gudang_asal_nama?: string;
  gudang_tujuan_id: number;
  gudang_tujuan_nama?: string;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  details: Array<{
    id: number;
    barang_kode?: string;
    barang_nama?: string;
    satuan_kode?: string;
    qty: number;
    qty_dasar: number;
  }>;
}

export interface OpnameLineRecord {
  id: number;
  opname_id: number;
  no_urut: number;
  barang_id: number;
  barang_kode?: string;
  barang_nama?: string;
  barcode?: string;
  kategori_id?: number | null;
  kategori_nama?: string;
  satuan_kode?: string;
  stok_sistem: number;
  stok_fisik: number | null;
  sudah_dihitung: boolean;
  selisih: number;
  hpp_satuan: number;
  nilai_selisih: number;
  keterangan: string;
}

export interface OpnameRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  gudang_id: number;
  gudang_nama?: string;
  kategori_id: number | null;
  kategori_nama?: string;
  jenis: 'OPNAME' | 'PENYESUAIAN';
  status: 'DRAFT' | 'POSTED' | 'BATAL';
  hitung_buta: boolean;
  alasan_batal: string | null;
  keterangan: string;
  created_at: string;
  updated_at?: string;
  details: OpnameLineRecord[];
}

export interface OpnameKategoriItem {
  barang_id: number;
  kode: string;
  barcode: string;
  nama: string;
  kategori_id: number | null;
  kategori_nama: string;
  satuan_id: number;
  satuan_kode: string;
  stok_sistem: number;
  hpp_satuan: number;
}

export interface OpnameChangedItem {
  barang_id: number;
  barang_kode: string;
  barang_nama: string;
  satuan_kode: string;
  snapshot_stok_sistem: number;
  live_stok_sistem: number;
  stok_fisik: number;
  selisih_baru: number;
}

export interface KartuStokEntry {
  id: number;
  tanggal: string;
  barang_id: number;
  barang_kode: string;
  barang_nama: string;
  satuan_kode: string;
  gudang_id: number;
  gudang_nama: string;
  jenis_transaksi: string;
  no_bukti: string;
  qty_masuk: number;
  qty_keluar: number;
  saldo_akhir: number;
  hpp_satuan: number;
  keterangan: string;
}

export interface KasRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  jenis: 'MASUK' | 'KELUAR';
  coa_kas_id: number;
  coa_kas_nama?: string;
  coa_lawan_id: number;
  coa_lawan_nama?: string;
  nominal: number;
  status: 'DRAFT' | 'POSTED' | 'BATAL';
  alasan_batal: string | null;
  keterangan: string;
}

export interface JurnalRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  jenis_sumber: string;
  ref_no_bukti: string | null;
  keterangan: string;
  total_debet: number;
  total_kredit: number;
  status: 'POSTED' | 'BATAL';
  details: Array<{
    id: number;
    no_urut: number;
    coa_id: number;
    coa_kode?: string;
    coa_nama?: string;
    debet: number;
    kredit: number;
    keterangan: string;
  }>;
}

export interface TutupBukuStatus {
  tgl_tutup_buku_terakhir: string | null;
  history: Array<{
    id: number;
    periode_sampai: string;
    status: 'TERTUTUP' | 'DIBUKA_ULANG';
    catatan: string;
    created_at: string;
  }>;
}
