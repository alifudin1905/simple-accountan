export type BarangCustomFieldKey =
  | 'deskripsi'
  | 'catatan'
  | 'info_tambahan'
  | 'kustom_1'
  | 'kustom_2'
  | 'kustom_3'
  | 'kustom_4';

export interface BarangCustomFieldDef {
  key: BarangCustomFieldKey;
  label: string;
  aktif: boolean;
  tampil_di_tabel: boolean;
  placeholder: string;
}

export interface BarangFieldsConfig {
  tampilkan_merek: boolean;
  label_merek: string;
  tampil_merek_di_tabel: boolean;
  fields: BarangCustomFieldDef[];
}

export const BARANG_CUSTOM_FIELD_KEYS: BarangCustomFieldKey[] = [
  'deskripsi',
  'catatan',
  'info_tambahan',
  'kustom_1',
  'kustom_2',
  'kustom_3',
  'kustom_4',
];

export const BARANG_KUSTOM_JSON_KEYS: BarangCustomFieldKey[] = [
  'kustom_1',
  'kustom_2',
  'kustom_3',
  'kustom_4',
];

export const DEFAULT_BARANG_FIELDS_CONFIG: BarangFieldsConfig = {
  tampilkan_merek: true,
  label_merek: 'Merek',
  tampil_merek_di_tabel: true,
  fields: [
    {
      key: 'deskripsi',
      label: 'Deskripsi',
      aktif: true,
      tampil_di_tabel: false,
      placeholder: 'Deskripsi singkat / spesifikasi barang',
    },
    {
      key: 'catatan',
      label: 'Catatan Internal',
      aktif: true,
      tampil_di_tabel: false,
      placeholder: 'Catatan khusus toko atau gudang',
    },
    {
      key: 'info_tambahan',
      label: 'Info Tambahan',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Informasi pelengkap lainnya',
    },
    {
      key: 'kustom_1',
      label: 'Used for Vehicle',
      aktif: false,
      tampil_di_tabel: true,
      placeholder: 'Mis: Avanza 2012-2020, Beat FI, Vario 125',
    },
    {
      key: 'kustom_2',
      label: 'No. Part / OEM',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Mis: 04465-BZ010',
    },
    {
      key: 'kustom_3',
      label: 'Lokasi Rak / Bin',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Mis: Rak A-03',
    },
    {
      key: 'kustom_4',
      label: 'Kolom Kustom 4',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Informasi tambahan kustom',
    },
  ],
};

export const SPARE_PART_BARANG_FIELDS_PRESET: BarangFieldsConfig = {
  tampilkan_merek: true,
  label_merek: 'Merek',
  tampil_merek_di_tabel: true,
  fields: [
    {
      key: 'deskripsi',
      label: 'Deskripsi',
      aktif: true,
      tampil_di_tabel: false,
      placeholder: 'Deskripsi / spesifikasi part',
    },
    {
      key: 'catatan',
      label: 'Catatan Internal',
      aktif: true,
      tampil_di_tabel: false,
      placeholder: 'Catatan supplier / garansi',
    },
    {
      key: 'info_tambahan',
      label: 'Info Tambahan',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Informasi pelengkap lainnya',
    },
    {
      key: 'kustom_1',
      label: 'Used for Vehicle',
      aktif: true,
      tampil_di_tabel: true,
      placeholder: 'Mis: Avanza 2012-2020, Beat FI, Vario 125',
    },
    {
      key: 'kustom_2',
      label: 'No. Part / OEM',
      aktif: true,
      tampil_di_tabel: true,
      placeholder: 'Mis: 04465-BZ010',
    },
    {
      key: 'kustom_3',
      label: 'Lokasi Rak / Bin',
      aktif: true,
      tampil_di_tabel: false,
      placeholder: 'Mis: Rak A-03',
    },
    {
      key: 'kustom_4',
      label: 'Kolom Kustom 4',
      aktif: false,
      tampil_di_tabel: false,
      placeholder: 'Informasi tambahan kustom',
    },
  ],
};

export function normalizeBarangFieldsConfig(raw: unknown): BarangFieldsConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_BARANG_FIELDS_CONFIG,
      fields: DEFAULT_BARANG_FIELDS_CONFIG.fields.map((f) => ({ ...f })),
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawFields = Array.isArray(obj.fields) ? obj.fields : [];
  const rawMap = new Map<string, Record<string, unknown>>();
  for (const item of rawFields) {
    if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).key === 'string') {
      rawMap.set(String((item as Record<string, unknown>).key), item as Record<string, unknown>);
    }
  }

  const fields: BarangCustomFieldDef[] = DEFAULT_BARANG_FIELDS_CONFIG.fields.map((def) => {
    const found = rawMap.get(def.key);
    if (!found) return { ...def };
    const labelStr = typeof found.label === 'string' && found.label.trim() ? found.label.trim().slice(0, 60) : def.label;
    const placeholderStr = typeof found.placeholder === 'string' ? found.placeholder.trim().slice(0, 140) : def.placeholder;
    return {
      key: def.key,
      label: labelStr,
      aktif: typeof found.aktif === 'boolean' ? found.aktif : def.aktif,
      tampil_di_tabel: typeof found.tampil_di_tabel === 'boolean' ? found.tampil_di_tabel : def.tampil_di_tabel,
      placeholder: placeholderStr,
    };
  });

  const labelMerek =
    typeof obj.label_merek === 'string' && obj.label_merek.trim()
      ? obj.label_merek.trim().slice(0, 40)
      : DEFAULT_BARANG_FIELDS_CONFIG.label_merek;

  return {
    tampilkan_merek:
      typeof obj.tampilkan_merek === 'boolean'
        ? obj.tampilkan_merek
        : DEFAULT_BARANG_FIELDS_CONFIG.tampilkan_merek,
    label_merek: labelMerek,
    tampil_merek_di_tabel:
      typeof obj.tampil_merek_di_tabel === 'boolean'
        ? obj.tampil_merek_di_tabel
        : DEFAULT_BARANG_FIELDS_CONFIG.tampil_merek_di_tabel,
    fields,
  };
}

export function validateBarangFieldsConfig(
  raw: unknown
): { ok: true; config: BarangFieldsConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Format konfigurasi kolom barang tidak valid.' };
  }
  const normalized = normalizeBarangFieldsConfig(raw);
  if (!normalized.label_merek.trim()) {
    return { ok: false, error: 'Label kolom merek tidak boleh kosong.' };
  }
  for (const field of normalized.fields) {
    if (field.aktif && !field.label.trim()) {
      return { ok: false, error: `Nama kolom untuk ${field.key} wajib diisi jika diaktifkan.` };
    }
  }
  return { ok: true, config: normalized };
}

export function getBarangFieldValue(
  item: {
    deskripsi?: string | null;
    catatan?: string | null;
    info_tambahan?: string | null;
    kustom_json?: Record<string, string> | null;
  },
  key: BarangCustomFieldKey
): string {
  if (key === 'deskripsi') return item.deskripsi || '';
  if (key === 'catatan') return item.catatan || '';
  if (key === 'info_tambahan') return item.info_tambahan || '';
  return item.kustom_json?.[key] || '';
}

export function sanitizeKustomJson(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  const obj = raw as Record<string, unknown>;
  for (const key of BARANG_KUSTOM_JSON_KEYS) {
    const val = obj[key];
    if (typeof val === 'string') {
      const trimmed = val.trim().slice(0, 1000);
      if (trimmed) result[key] = trimmed;
    }
  }
  return result;
}
