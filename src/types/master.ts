export interface KategoriItem {
  id: number;
  kode: string;
  nama: string;
  deskripsi: string;
  aktif: boolean;
}

export interface SatuanItem {
  id: number;
  kode: string;
  nama: string;
  aktif: boolean;
}

export interface GudangItem {
  id: number;
  kode: string;
  nama: string;
  alamat: string;
  penanggung_jawab: string;
  aktif: boolean;
}

export interface TerminItem {
  id: number;
  kode: string;
  nama: string;
  jumlah_hari: number;
  aktif: boolean;
}

export interface CoaItem {
  id: number;
  kode: string;
  nama: string;
  tipe: 'ASET' | 'KEWAJIBAN' | 'MODAL' | 'PENDAPATAN' | 'HPP' | 'BEBAN';
  parent_id: number | null;
  saldo_normal: 'DEBET' | 'KREDIT';
  is_header: boolean;
  aktif: boolean;
}

export interface MasterBootstrap {
  kategori: KategoriItem[];
  satuan: SatuanItem[];
  gudang: GudangItem[];
  termin: TerminItem[];
  coa: CoaItem[];
}

export interface SupplierItem {
  id: number;
  kode: string;
  nama: string;
  kontak: string;
  telepon: string;
  email: string;
  alamat: string;
  npwp: string;
  termin_id: number | null;
  termin_nama?: string;
  saldo_awal_hutang: number;
  aktif: boolean;
}

export interface PelangganItem {
  id: number;
  kode: string;
  nama: string;
  kontak: string;
  telepon: string;
  email: string;
  alamat: string;
  level_harga: 'UMUM' | 'GROSIR' | 'MEMBER';
  limit_kredit: number;
  saldo_awal_piutang: number;
  termin_id: number | null;
  termin_nama?: string;
  aktif: boolean;
}

export interface KaryawanItem {
  id: number;
  kode: string;
  nama: string;
  jabatan: string;
  telepon: string;
  email: string;
  alamat: string;
  komisi_persen: number;
  aktif: boolean;
}

export interface BarangSatuanItem {
  satuan_id: number;
  satuan_kode?: string;
  satuan_nama?: string;
  faktor_konversi: number;
  barcode_satuan: string;
  harga_jual_level: number;
  is_default_jual: boolean;
  is_default_beli: boolean;
}

export interface BarangItem {
  id: number;
  kode: string;
  barcode: string;
  nama: string;
  kategori_id: number | null;
  kategori_nama?: string;
  satuan_dasar_id: number;
  satuan_kode?: string;
  satuan_nama?: string;
  gudang_default_id: number | null;
  gudang_nama?: string;
  supplier_id: number | null;
  supplier_kode?: string;
  supplier_nama?: string;
  harga_beli: number | null;
  hpp_terakhir: number | null;
  kode_modal?: string;
  kode_hpp?: string;
  harga_jual: number;
  harga_grosir: number;
  stok_awal: number;
  tgl_saldo_awal: string | null;
  gudang_saldo_awal_id: number | null;
  stok_minimum: number;
  boleh_minus: boolean;
  merek: string;
  deskripsi: string;
  catatan: string;
  info_tambahan: string;
  kustom_json: Record<string, string>;
  aktif: boolean;
  stok_total: number;
  stok_per_gudang: Array<{ gudang_id: number; gudang_nama: string; qty: number }>;
  satuan_list: BarangSatuanItem[];
}

export interface HakAksesItem {
  modul: string;
  bisa_lihat: boolean;
  bisa_tambah: boolean;
  bisa_ubah: boolean;
  bisa_hapus: boolean;
  bisa_buka_ulang: boolean;
  bisa_cetak: boolean;
  bisa_export: boolean;
}

export interface UserWithAccess {
  id: number;
  username: string;
  nama_lengkap: string;
  email: string | null;
  role: string;
  is_superadmin: boolean;
  must_change_password: boolean;
  aktif: boolean;
  last_login_at: string | null;
  hak_akses: HakAksesItem[];
}
