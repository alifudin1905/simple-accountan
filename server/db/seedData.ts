export interface SeedBarang {
  kode: string;
  barcode: string;
  nama: string;
  kategoriKode: string;
  satuanKode: string;
  hargaBeli: number;
  hargaJual: number;
  hargaGrosir: number;
  stokAwal: number;
  stokMinimum: number;
}

export const SEED_GUDANG = [
  { kode: 'GDG-01', nama: 'Gudang Utama', alamat: 'Jl. Merdeka No. 1, Pusat', penanggungJawab: 'Kepala Gudang' },
];

export const SEED_KATEGORI = [
  { kode: 'KAT-01', nama: 'Sembako', deskripsi: 'Kebutuhan pokok harian' },
  { kode: 'KAT-02', nama: 'Minuman', deskripsi: 'Air mineral, teh, kopi, dan minuman kemasan' },
  { kode: 'KAT-03', nama: 'Makanan Ringan', deskripsi: 'Biskuit, snack, dan camilan' },
  { kode: 'KAT-04', nama: 'Kebutuhan Rumah Tangga', deskripsi: 'Sabun, deterjen, pembersih' },
  { kode: 'KAT-05', nama: 'Alat Tulis & Perlengkapan', deskripsi: 'ATK dan perlengkapan toko' },
];

export const SEED_SATUAN = [
  { kode: 'PCS', nama: 'Pieces' },
  { kode: 'DUS', nama: 'Dus / Karton' },
  { kode: 'PACK', nama: 'Pack' },
  { kode: 'KG', nama: 'Kilogram' },
  { kode: 'LITER', nama: 'Liter' },
  { kode: 'BOTOL', nama: 'Botol' },
];

export const SEED_TERMIN = [
  { kode: 'TUNAI', nama: 'Tunai (COD)', jumlahHari: 0 },
  { kode: 'NET7', nama: 'Tempo 7 Hari', jumlahHari: 7 },
  { kode: 'NET14', nama: 'Tempo 14 Hari', jumlahHari: 14 },
  { kode: 'NET30', nama: 'Tempo 30 Hari', jumlahHari: 30 },
];

export const SEED_COA = [
  { kode: '1-1001', nama: 'Kas Tunai', tipe: 'ASET', saldoNormal: 'DEBET', isHeader: false },
  { kode: '1-1002', nama: 'Kas Bank BCA', tipe: 'ASET', saldoNormal: 'DEBET', isHeader: false },
  { kode: '1-1201', nama: 'Piutang Usaha', tipe: 'ASET', saldoNormal: 'DEBET', isHeader: false },
  { kode: '1-1301', nama: 'Persediaan Barang Dagang', tipe: 'ASET', saldoNormal: 'DEBET', isHeader: false },
  { kode: '1-1401', nama: 'PPN Masukan', tipe: 'ASET', saldoNormal: 'DEBET', isHeader: false },
  { kode: '2-1001', nama: 'Hutang Usaha', tipe: 'KEWAJIBAN', saldoNormal: 'KREDIT', isHeader: false },
  { kode: '2-1101', nama: 'PPN Keluaran', tipe: 'KEWAJIBAN', saldoNormal: 'KREDIT', isHeader: false },
  { kode: '3-1001', nama: 'Modal Pemilik', tipe: 'MODAL', saldoNormal: 'KREDIT', isHeader: false },
  { kode: '3-1002', nama: 'Saldo Awal Persediaan / Ekuitas', tipe: 'MODAL', saldoNormal: 'KREDIT', isHeader: false },
  { kode: '4-1001', nama: 'Pendapatan Penjualan', tipe: 'PENDAPATAN', saldoNormal: 'KREDIT', isHeader: false },
  { kode: '4-1002', nama: 'Retur Penjualan', tipe: 'PENDAPATAN', saldoNormal: 'DEBET', isHeader: false },
  { kode: '5-1001', nama: 'Harga Pokok Penjualan (HPP)', tipe: 'HPP', saldoNormal: 'DEBET', isHeader: false },
  { kode: '6-1001', nama: 'Beban Penyesuaian Stok', tipe: 'BEBAN', saldoNormal: 'DEBET', isHeader: false },
  { kode: '6-1002', nama: 'Beban Operasional Toko', tipe: 'BEBAN', saldoNormal: 'DEBET', isHeader: false },
  { kode: '6-1003', nama: 'Beban Gaji Karyawan', tipe: 'BEBAN', saldoNormal: 'DEBET', isHeader: false },
];

export const SEED_PELANGGAN = [
  { kode: 'PLG-UMUM', nama: 'UMUM', kontak: '-', telepon: '-', email: '', alamat: 'Pelanggan Tunai / Eceran', levelHarga: 'UMUM', limitKredit: 0, terminKode: 'TUNAI' },
  { kode: 'PLG-001', nama: 'Warung Berkah Jaya', kontak: 'Budi Santoso', telepon: '081234567890', email: 'berkah@example.com', alamat: 'Jl. Pasar Baru No. 12', levelHarga: 'GROSIR', limitKredit: 15000000, terminKode: 'NET14' },
  { kode: 'PLG-002', nama: 'Koperasi Karyawan Sejahtera', kontak: 'Siti Aminah', telepon: '081398765432', email: 'koperasi@example.com', alamat: 'Jl. Industri Raya No. 8', levelHarga: 'MEMBER', limitKredit: 25000000, terminKode: 'NET30' },
];

export const SEED_SUPPLIER = [
  { kode: 'SUP-001', nama: 'PT Sumber Makmur Distribusi', kontak: 'Hendra Wijaya', telepon: '0215551234', email: 'sales@sumbermakmur.example.com', alamat: 'Kawasan Pergudangan Blok A2', npwp: '01.234.567.8-011.000', terminKode: 'NET30' },
  { kode: 'SUP-002', nama: 'CV Jaya Abadi Sentosa', kontak: 'Dewi Lestari', telepon: '0215559876', email: 'order@jayaabadi.example.com', alamat: 'Jl. Raya Logistik Km 14', npwp: '02.345.678.9-022.000', terminKode: 'NET14' },
];

export const SEED_BARANG: SeedBarang[] = [
  { kode: 'BRG-001', barcode: '8991001000011', nama: 'Beras Premium Pandan Wangi 5 Kg', kategoriKode: 'KAT-01', satuanKode: 'PACK', hargaBeli: 64000, hargaJual: 75000, hargaGrosir: 72000, stokAwal: 45, stokMinimum: 10 },
  { kode: 'BRG-002', barcode: '8991001000028', nama: 'Minyak Goreng Sawit 2 Liter', kategoriKode: 'KAT-01', satuanKode: 'PACK', hargaBeli: 31500, hargaJual: 37000, hargaGrosir: 35500, stokAwal: 60, stokMinimum: 15 },
  { kode: 'BRG-003', barcode: '8991001000035', nama: 'Gula Pasir Putih 1 Kg', kategoriKode: 'KAT-01', satuanKode: 'KG', hargaBeli: 15000, hargaJual: 18000, hargaGrosir: 17000, stokAwal: 80, stokMinimum: 20 },
  { kode: 'BRG-004', barcode: '8991002000042', nama: 'Air Mineral Botol 600 ml', kategoriKode: 'KAT-02', satuanKode: 'BOTOL', hargaBeli: 2200, hargaJual: 3500, hargaGrosir: 3000, stokAwal: 240, stokMinimum: 48 },
  { kode: 'BRG-005', barcode: '8991002000059', nama: 'Teh Celup Melati Isi 25', kategoriKode: 'KAT-02', satuanKode: 'PACK', hargaBeli: 6800, hargaJual: 9000, hargaGrosir: 8200, stokAwal: 55, stokMinimum: 12 },
  { kode: 'BRG-006', barcode: '8991002000066', nama: 'Kopi Bubuk Robusta 165 gr', kategoriKode: 'KAT-02', satuanKode: 'PACK', hargaBeli: 12500, hargaJual: 16000, hargaGrosir: 15000, stokAwal: 40, stokMinimum: 10 },
  { kode: 'BRG-007', barcode: '8991003000073', nama: 'Biskuit Cokelat Kaleng 300 gr', kategoriKode: 'KAT-03', satuanKode: 'PCS', hargaBeli: 22000, hargaJual: 28000, hargaGrosir: 26500, stokAwal: 30, stokMinimum: 8 },
  { kode: 'BRG-008', barcode: '8991003000080', nama: 'Keripik Kentang Original 68 gr', kategoriKode: 'KAT-03', satuanKode: 'PCS', hargaBeli: 7500, hargaJual: 10500, hargaGrosir: 9500, stokAwal: 72, stokMinimum: 15 },
  { kode: 'BRG-009', barcode: '8991004000097', nama: 'Deterjen Bubuk Konsentrat 800 gr', kategoriKode: 'KAT-04', satuanKode: 'PACK', hargaBeli: 17500, hargaJual: 22500, hargaGrosir: 21000, stokAwal: 38, stokMinimum: 10 },
  { kode: 'BRG-010', barcode: '8991004000103', nama: 'Sabun Cuci Piring Jeruk Nipis 755 ml', kategoriKode: 'KAT-04', satuanKode: 'BOTOL', hargaBeli: 11800, hargaJual: 15500, hargaGrosir: 14500, stokAwal: 50, stokMinimum: 12 },
];
