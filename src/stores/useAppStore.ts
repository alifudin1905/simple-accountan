import { create } from 'zustand';
import {
  DEFAULT_APP_KODE_MODAL_CONFIG,
  DEFAULT_BARANG_CEPAT_CONFIG,
  type BarangCepatConfig,
  type KodeModalConfig,
} from '../../shared/kodeModal.ts';
import {
  isValidDateRegionPreset,
  type DateRegionPreset,
  type DeviceDateRegionPreference,
} from '../../shared/dateLocale.ts';
import {
  DEFAULT_BARANG_FIELDS_CONFIG,
  normalizeBarangFieldsConfig,
  type BarangFieldsConfig,
} from '../../shared/barangCustomFields.ts';
import {
  DEFAULT_BARANG_KODE_CONFIG,
  normalizeBarangKodeConfig,
  type BarangKodeConfig,
} from '../../shared/barangKode.ts';
import {
  DEFAULT_LABEL127_TEMPLATE,
  normalizeLabel127TemplateConfig,
  type Label127TemplateConfig,
} from '../lib/label127.ts';
import type { HakAksesItem } from '../types/master.ts';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserProfile {
  id: number;
  username: string;
  nama_lengkap: string;
  email: string | null;
  role: string;
  is_superadmin: boolean;
  must_change_password: boolean;
  tema_preferensi: ThemeMode;
  shortcut_json: Record<string, string>;
  aktif: boolean;
  last_login_at: string | null;
  hak_akses?: HakAksesItem[];
  canViewModalCost?: boolean;
}

export function hasModuleAccess(
  user: UserProfile | null | undefined,
  modul: string,
  action: keyof Omit<HakAksesItem, 'modul'> = 'bisa_lihat'
): boolean {
  if (!user) return false;
  if (user.is_superadmin) return true;
  if (modul === 'LIHAT_HARGA_MODAL' && action === 'bisa_lihat' && typeof user.canViewModalCost === 'boolean') {
    return user.canViewModalCost;
  }
  const perm = user.hak_akses?.find((a) => a.modul === modul);
  return Boolean(perm && perm[action]);
}

export interface BrandingState {
  nama_perusahaan: string;
  alamat: string;
  telepon: string;
  logo_data: string;
  printer_ukuran_kertas: '58MM' | '80MM' | 'A5' | 'A4';
  printer_orientasi: 'PORTRAIT' | 'LANDSCAPE';
  tema_default: ThemeMode;
  date_region: DateRegionPreset;
  dbMode: 'postgresql' | 'preview';
}

export interface SnackbarMessage {
  id: number;
  message: string;
  severity: 'success' | 'error' | 'info' | 'warning';
}

const SERVER_URL_KEY = 'toko_server_url';
const THEME_KEY = 'toko_theme_pref';
const DATE_REGION_KEY = 'toko_date_region_pref';
const DEVICE_PRINTER_KEY = 'toko_device_printer_name';
const AUTO_OFFER_QUICK_KEY = 'toko_auto_offer_barang_cepat';
const LABEL127_TEMPLATE_KEY = 'toko_label127_template_v1';

function readStoredLabelTemplateConfig(): Label127TemplateConfig {
  try {
    const raw = localStorage.getItem(LABEL127_TEMPLATE_KEY);
    if (!raw) return normalizeLabel127TemplateConfig(DEFAULT_LABEL127_TEMPLATE);
    return normalizeLabel127TemplateConfig(JSON.parse(raw));
  } catch {
    return normalizeLabel127TemplateConfig(DEFAULT_LABEL127_TEMPLATE);
  }
}

function readStoredAutoOfferQuick(): boolean {
  try {
    const val = localStorage.getItem(AUTO_OFFER_QUICK_KEY);
    if (val === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function readStoredServerUrl(): string {
  try {
    return localStorage.getItem(SERVER_URL_KEY) || '';
  } catch {
    return '';
  }
}

function readStoredTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
    return 'system';
  } catch {
    return 'system';
  }
}

function readStoredDeviceDateRegion(): DeviceDateRegionPreference {
  try {
    const val = localStorage.getItem(DATE_REGION_KEY);
    if (val === 'system') return 'system';
    if (isValidDateRegionPreset(val)) return val;
    return 'system';
  } catch {
    return 'system';
  }
}

function readStoredDevicePrinter(): string {
  try {
    return localStorage.getItem(DEVICE_PRINTER_KEY) || '';
  } catch {
    return '';
  }
}

interface AppState {
  // Tokens kept strictly in JS memory
  accessToken: string | null;
  refreshToken: string | null;
  user: UserProfile | null;
  onlineCount: number;

  // Client connection & theme preferences
  serverUrl: string;
  themePreference: ThemeMode;
  deviceDateRegion: DeviceDateRegionPreference;
  devicePrinterName: string;
  autoOfferQuickBarang: boolean;
  branding: BrandingState;
  kodeModalConfig: KodeModalConfig;
  barangCepatConfig: BarangCepatConfig;
  barangFieldsConfig: BarangFieldsConfig;
  barangKodeConfig: BarangKodeConfig;
  labelTemplateConfig: Label127TemplateConfig;
  snackbar: SnackbarMessage | null;

  setSession: (accessToken: string, refreshToken: string, user: UserProfile) => void;
  setAccessToken: (accessToken: string) => void;
  updateUser: (user: UserProfile) => void;
  clearSession: () => void;
  setOnlineCount: (count: number) => void;

  setServerUrl: (url: string) => void;
  setThemePreference: (theme: ThemeMode) => void;
  setDeviceDateRegion: (pref: DeviceDateRegionPreference) => void;
  setDevicePrinterName: (printerName: string) => void;
  setAutoOfferQuickBarang: (enabled: boolean) => void;
  setBranding: (branding: Partial<BrandingState>) => void;
  setKodeModalConfig: (config: KodeModalConfig) => void;
  setBarangCepatConfig: (config: BarangCepatConfig) => void;
  setBarangFieldsConfig: (config: BarangFieldsConfig) => void;
  setBarangKodeConfig: (config: BarangKodeConfig) => void;
  setLabelTemplateConfig: (config: Label127TemplateConfig) => void;
  resetLabelTemplateConfig: () => void;
  showSnackbar: (message: string, severity?: SnackbarMessage['severity']) => void;
  clearSnackbar: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  onlineCount: 1,

  serverUrl: readStoredServerUrl(),
  themePreference: readStoredTheme(),
  deviceDateRegion: readStoredDeviceDateRegion(),
  devicePrinterName: readStoredDevicePrinter(),
  autoOfferQuickBarang: readStoredAutoOfferQuick(),
  branding: {
    nama_perusahaan: 'TOKO',
    alamat: '',
    telepon: '',
    logo_data: '',
    printer_ukuran_kertas: '80MM',
    printer_orientasi: 'PORTRAIT',
    tema_default: 'light',
    date_region: 'auto',
    dbMode: 'preview',
  },
  kodeModalConfig: DEFAULT_APP_KODE_MODAL_CONFIG,
  barangCepatConfig: DEFAULT_BARANG_CEPAT_CONFIG,
  barangFieldsConfig: normalizeBarangFieldsConfig(DEFAULT_BARANG_FIELDS_CONFIG),
  barangKodeConfig: normalizeBarangKodeConfig(DEFAULT_BARANG_KODE_CONFIG),
  labelTemplateConfig: readStoredLabelTemplateConfig(),
  snackbar: null,

  setSession: (accessToken, refreshToken, user) =>
    set((state) => {
      const nextTheme = user.tema_preferensi || state.themePreference;
      try {
        localStorage.setItem(THEME_KEY, nextTheme);
      } catch {
        // ignore storage failure
      }
      return {
        accessToken,
        refreshToken,
        user,
        themePreference: nextTheme,
      };
    }),

  setAccessToken: (accessToken) => set({ accessToken }),

  updateUser: (user) => set({ user }),

  clearSession: () =>
    set({
      accessToken: null,
      refreshToken: null,
      user: null,
      onlineCount: 0,
    }),

  setOnlineCount: (onlineCount) => set({ onlineCount }),

  setServerUrl: (rawUrl) => {
    const cleaned = rawUrl.trim().replace(/\/+$/, '');
    try {
      if (cleaned) {
        localStorage.setItem(SERVER_URL_KEY, cleaned);
      } else {
        localStorage.removeItem(SERVER_URL_KEY);
      }
    } catch {
      // ignore storage failure
    }
    set({ serverUrl: cleaned });
  },

  setThemePreference: (themePreference) => {
    try {
      localStorage.setItem(THEME_KEY, themePreference);
    } catch {
      // ignore storage failure
    }
    set({ themePreference });
  },

  setDeviceDateRegion: (deviceDateRegion) => {
    try {
      localStorage.setItem(DATE_REGION_KEY, deviceDateRegion);
    } catch {
      // ignore storage failure
    }
    set({ deviceDateRegion });
  },

  setDevicePrinterName: (printerName) => {
    const cleaned = printerName.trim();
    try {
      if (cleaned) localStorage.setItem(DEVICE_PRINTER_KEY, cleaned);
      else localStorage.removeItem(DEVICE_PRINTER_KEY);
    } catch {
      // ignore storage failure
    }
    set({ devicePrinterName: cleaned });
  },

  setAutoOfferQuickBarang: (enabled) => {
    try {
      localStorage.setItem(AUTO_OFFER_QUICK_KEY, enabled ? 'true' : 'false');
    } catch {
      // ignore storage failure
    }
    set({ autoOfferQuickBarang: enabled });
  },

  setBranding: (partial) =>
    set((state) => ({
      branding: { ...state.branding, ...partial },
    })),

  setKodeModalConfig: (kodeModalConfig) => set({ kodeModalConfig }),

  setBarangCepatConfig: (barangCepatConfig) => set({ barangCepatConfig }),

  setBarangFieldsConfig: (barangFieldsConfig) =>
    set({ barangFieldsConfig: normalizeBarangFieldsConfig(barangFieldsConfig) }),

  setBarangKodeConfig: (barangKodeConfig) =>
    set({ barangKodeConfig: normalizeBarangKodeConfig(barangKodeConfig) }),

  setLabelTemplateConfig: (rawConfig) => {
    const normalized = normalizeLabel127TemplateConfig(rawConfig);
    try {
      localStorage.setItem(LABEL127_TEMPLATE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage failure
    }
    set({ labelTemplateConfig: normalized });
  },

  resetLabelTemplateConfig: () => {
    const fresh = normalizeLabel127TemplateConfig(DEFAULT_LABEL127_TEMPLATE);
    try {
      localStorage.setItem(LABEL127_TEMPLATE_KEY, JSON.stringify(fresh));
    } catch {
      // ignore storage failure
    }
    set({ labelTemplateConfig: fresh });
  },

  showSnackbar: (message, severity = 'info') =>
    set({
      snackbar: {
        id: Date.now(),
        message,
        severity,
      },
    }),

  clearSnackbar: () => set({ snackbar: null }),
}));

export function getEffectiveDateRegion(): DateRegionPreset {
  const state = useAppStore.getState();
  if (state.deviceDateRegion !== 'system') {
    return state.deviceDateRegion;
  }
  return state.branding.date_region || 'auto';
}
