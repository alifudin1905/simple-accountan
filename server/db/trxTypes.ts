export interface JualLineInput {
  barang_id: number;
  satuan_id: number;
  qty: number;
  harga_satuan: number;
  diskon_persen: number;
  ref_detail_id?: number | null;
}

export interface JualLineRecord extends JualLineInput {
  id: number;
  jual_id: number;
  no_urut: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_kode?: string;
  faktor_konversi: number;
  qty_dasar: number;
  subtotal: number;
  hpp: number;
  is_retur: boolean;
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
  user_id: number | null;
  created_at: string;
  details: JualLineRecord[];
}

export interface ReturJualLineInput {
  barang_id: number;
  satuan_id: number;
  qty: number;
  harga_satuan: number;
}

export interface ReturJualLineRecord extends ReturJualLineInput {
  id: number;
  retur_jual_id: number;
  no_urut: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_kode?: string;
  faktor_konversi: number;
  qty_dasar: number;
  hpp: number;
  subtotal: number;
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
  alasan_batal: string | null;
  keterangan: string;
  created_at: string;
  details: ReturJualLineRecord[];
}

export interface TerimaPiutangAllocRecord {
  id: number;
  terima_piutang_id: number;
  jual_id: number;
  no_faktur?: string;
  jumlah_bayar: number;
}

export interface TerimaPiutangRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  pelanggan_id: number;
  pelanggan_nama?: string;
  coa_kas_bank_id: number | null;
  coa_kas_nama?: string;
  total_terima: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  created_at: string;
  alokasi: TerimaPiutangAllocRecord[];
}

export interface BeliLineInput {
  barang_id: number;
  satuan_id: number;
  qty: number;
  harga_satuan: number;
  diskon1_persen: number;
  diskon2_persen: number;
  diskon3_persen: number;
  ref_detail_id?: number | null;
}

export interface BeliLineRecord extends BeliLineInput {
  id: number;
  beli_id: number;
  no_urut: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_kode?: string;
  faktor_konversi: number;
  qty_dasar: number;
  subtotal: number;
  is_retur: boolean;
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

export interface ReturBeliLineInput {
  barang_id: number;
  satuan_id: number;
  qty: number;
  harga_satuan: number;
}

export interface ReturBeliLineRecord extends ReturBeliLineInput {
  id: number;
  retur_beli_id: number;
  no_urut: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_kode?: string;
  faktor_konversi: number;
  qty_dasar: number;
  subtotal: number;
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
  alasan_batal: string | null;
  keterangan: string;
  created_at: string;
  details: ReturBeliLineRecord[];
}

export interface BayarHutangAllocRecord {
  id: number;
  bayar_hutang_id: number;
  beli_id: number;
  no_faktur?: string;
  jumlah_bayar: number;
}

export interface BayarHutangRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  supplier_id: number;
  supplier_nama?: string;
  coa_kas_bank_id: number | null;
  coa_kas_nama?: string;
  total_bayar: number;
  status: 'POSTED' | 'BATAL';
  keterangan: string;
  created_at: string;
  alokasi: BayarHutangAllocRecord[];
}

export interface MutasiLineInput {
  barang_id: number;
  satuan_id: number;
  qty: number;
}

export interface MutasiLineRecord extends MutasiLineInput {
  id: number;
  mutasi_id: number;
  no_urut: number;
  barang_kode?: string;
  barang_nama?: string;
  satuan_kode?: string;
  faktor_konversi: number;
  qty_dasar: number;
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
  created_at: string;
  details: MutasiLineRecord[];
}

export interface OpnameLineInput {
  barang_id: number;
  stok_fisik: number | null;
  sudah_dihitung?: boolean;
  snapshot_stok_sistem?: number | null;
  keterangan: string;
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
  created_at: string;
}

export interface JurnalDetailRecord {
  id: number;
  jurnal_id: number;
  no_urut: number;
  coa_id: number;
  coa_kode?: string;
  coa_nama?: string;
  debet: number;
  kredit: number;
  keterangan: string;
}

export interface JurnalRecord {
  id: number;
  no_bukti: string;
  tanggal: string;
  jenis_sumber: string;
  ref_id: number | null;
  ref_no_bukti: string | null;
  keterangan: string;
  total_debet: number;
  total_kredit: number;
  status: 'POSTED' | 'BATAL';
  created_at: string;
  details: JurnalDetailRecord[];
}

export interface TutupBukuRecord {
  id: number;
  periode_sampai: string;
  status: 'TERTUTUP' | 'DIBUKA_ULANG';
  catatan: string;
  user_id: number | null;
  dibuka_ulang_by: number | null;
  dibuka_ulang_at: string | null;
  created_at: string;
}

export interface PreviewTrxData {
  sequences: Record<string, number>;
  jualH: Array<Omit<JualRecord, 'details' | 'pelanggan_nama' | 'sales_nama' | 'gudang_nama' | 'termin_nama'>>;
  jualD: JualLineRecord[];
  returJualH: Array<Omit<ReturJualRecord, 'details' | 'pelanggan_nama' | 'gudang_nama' | 'ref_no_bukti'>>;
  returJualD: ReturJualLineRecord[];
  terimaPiutangH: Array<Omit<TerimaPiutangRecord, 'alokasi' | 'pelanggan_nama' | 'coa_kas_nama'>>;
  terimaPiutangD: TerimaPiutangAllocRecord[];
  beliH: Array<Omit<BeliRecord, 'details' | 'supplier_nama' | 'gudang_nama' | 'termin_nama'>>;
  beliD: BeliLineRecord[];
  returBeliH: Array<Omit<ReturBeliRecord, 'details' | 'supplier_nama' | 'gudang_nama' | 'ref_no_bukti'>>;
  returBeliD: ReturBeliLineRecord[];
  bayarHutangH: Array<Omit<BayarHutangRecord, 'alokasi' | 'supplier_nama' | 'coa_kas_nama'>>;
  bayarHutangD: BayarHutangAllocRecord[];
  mutasiH: Array<Omit<MutasiRecord, 'details' | 'gudang_asal_nama' | 'gudang_tujuan_nama'>>;
  mutasiD: MutasiLineRecord[];
  opnameH: Array<Omit<OpnameRecord, 'details' | 'gudang_nama'>>;
  opnameD: OpnameLineRecord[];
  kasH: Array<Omit<KasRecord, 'coa_kas_nama' | 'coa_lawan_nama'>>;
  jurnalH: Array<Omit<JurnalRecord, 'details'>>;
  jurnalD: JurnalDetailRecord[];
  tutupBuku: TutupBukuRecord[];
}
