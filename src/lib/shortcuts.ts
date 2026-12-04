export interface ShortcutActionMeta {
  key: string;
  label: string;
  route?: string;
  scope: 'global' | 'transaksi';
  defaultCombo: string;
  description: string;
}

export const SHORTCUT_ACTIONS: ShortcutActionMeta[] = [
  {
    key: 'dashboard',
    label: 'Buka Dashboard',
    route: '/',
    scope: 'global',
    defaultCombo: 'F1',
    description: 'Menuju ringkasan analitik dan link multi-pengguna.',
  },
  {
    key: 'barang',
    label: 'Daftar Barang & Stok',
    route: '/master/barang',
    scope: 'global',
    defaultCombo: 'F2',
    description: 'Membuka katalog barang dan simulasi harga jual.',
  },
  {
    key: 'tambah_barang_cepat',
    label: 'Tambah Barang Cepat (Penjualan & Pembelian)',
    scope: 'transaksi',
    defaultCombo: 'F3',
    description: 'Membuka Tambah Barang Cepat langsung dari layar input transaksi penjualan maupun pembelian.',
  },
  {
    key: 'penjualan',
    label: 'Transaksi Penjualan / Kasir',
    route: '/transaksi/penjualan',
    scope: 'global',
    defaultCombo: 'F5',
    description: 'Membuka input faktur penjualan tunai/kredit & retur.',
  },
  {
    key: 'pembelian',
    label: 'Transaksi Pembelian',
    route: '/transaksi/pembelian',
    scope: 'global',
    defaultCombo: 'F6',
    description: 'Membuka faktur pembelian supplier & pembayaran hutang.',
  },
  {
    key: 'laporan',
    label: 'Laporan Lengkap',
    route: '/laporan',
    scope: 'global',
    defaultCombo: 'F7',
    description: 'Membuka seluruh laporan penjualan, stok, dan keuangan.',
  },
  {
    key: 'persediaan',
    label: 'Persediaan, Kas & Tutup Buku',
    route: '/transaksi/persediaan',
    scope: 'global',
    defaultCombo: 'F8',
    description: 'Membuka mutasi gudang, stok opname, kas, dan jurnal.',
  },
  {
    key: 'utilitas',
    label: 'Import/Export, Backup & Shortcut',
    route: '/utilitas',
    scope: 'global',
    defaultCombo: 'F9',
    description: 'Membuka utilitas import/export, backup database, dan shortcut.',
  },
];

export const DEFAULT_SHORTCUTS: Record<string, string> = Object.fromEntries(
  SHORTCUT_ACTIONS.map((a) => [a.key, a.defaultCombo])
);

export function resolveEffectiveShortcuts(userShortcuts?: Record<string, string> | null): Record<string, string> {
  return {
    ...DEFAULT_SHORTCUTS,
    ...(userShortcuts || {}),
  };
}

export function getShortcutForAction(
  userShortcuts: Record<string, string> | null | undefined,
  actionKey: string
): string {
  const effective = resolveEffectiveShortcuts(userShortcuts);
  return effective[actionKey] || DEFAULT_SHORTCUTS[actionKey] || '';
}

export function eventToShortcutString(e: {
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
} | null | undefined): string | null {
  const key = e?.key;
  if (typeof key !== 'string' || !key) return null;
  if (['Control', 'Shift', 'Alt', 'Meta', 'Unidentified', 'Dead', 'Process'].includes(key)) {
    return null;
  }

  const parts: string[] = [];
  if (e?.ctrlKey || e?.metaKey) parts.push('Ctrl');
  if (e?.altKey) parts.push('Alt');
  if (e?.shiftKey) parts.push('Shift');

  const upperKey = /^F\d{1,2}$/i.test(key) ? key.toUpperCase() : key.length === 1 ? key.toUpperCase() : key;
  parts.push(upperKey);
  return parts.join('+');
}

export function matchesShortcutCombo(
  e: {
    key?: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  } | null | undefined,
  targetCombo: string | null | undefined
): boolean {
  if (!targetCombo || !targetCombo.trim()) return false;
  const combo = eventToShortcutString(e);
  if (!combo) return false;
  return combo.toUpperCase() === targetCombo.trim().toUpperCase();
}
