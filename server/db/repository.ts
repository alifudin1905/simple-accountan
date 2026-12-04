import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { runPgWithAutoMigrate } from './pgRunner.ts';
import { getActiveDbMode, getPool } from './pool.ts';
import {
  SEED_BARANG,
  SEED_COA,
  SEED_GUDANG,
  SEED_KATEGORI,
  SEED_PELANGGAN,
  SEED_SATUAN,
  SEED_SUPPLIER,
  SEED_TERMIN,
} from './seedData.ts';
import {
  DEFAULT_APP_KODE_MODAL_PEMBULATAN,
  DEFAULT_BARANG_CEPAT_CONFIG,
  DEFAULT_KODE_MODAL_CONFIG,
  normalizeAppKodeModalConfig,
  type BarangCepatConfig,
  type KodeModalConfig,
} from '../../shared/kodeModal.ts';
import { isValidDateRegionPreset, type DateRegionPreset } from '../../shared/dateLocale.ts';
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
  DEFAULT_BOT_INTEGRATION_CONFIG,
  maskSecret,
  normalizeBotIntegrationConfig,
  type BotIntegrationConfig,
  type BotIntegrationPublicView,
} from '../../shared/botIntegration.ts';

export interface UserRecord {
  id: number;
  username: string;
  nama_lengkap: string;
  email: string | null;
  password_hash: string;
  role: string;
  is_superadmin: boolean;
  must_change_password: boolean;
  tema_preferensi: 'light' | 'dark' | 'system';
  shortcut_json: Record<string, string>;
  aktif: boolean;
  last_login_at: string | null;
}

export interface SafeUser {
  id: number;
  username: string;
  nama_lengkap: string;
  email: string | null;
  role: string;
  is_superadmin: boolean;
  must_change_password: boolean;
  tema_preferensi: 'light' | 'dark' | 'system';
  shortcut_json: Record<string, string>;
  aktif: boolean;
  last_login_at: string | null;
}

export interface AppSettings {
  nama_perusahaan: string;
  alamat: string;
  telepon: string;
  npwp: string;
  logo_url: string;
  logo_data: string;
  printer_ukuran_kertas: '58MM' | '80MM' | 'A5' | 'A4';
  printer_orientasi: 'PORTRAIT' | 'LANDSCAPE';
  footer_nota: string;
  tema_default: 'light' | 'dark' | 'system';
  date_region: DateRegionPreset;
  backup_config: {
    lokasi: string;
    autoOnExit: boolean;
    intervalMinutes: number;
    retensi: number;
  };
  shortcut_default: Record<string, string>;
  kode_modal_config: KodeModalConfig;
  barang_cepat_config: BarangCepatConfig;
  barang_fields_config: BarangFieldsConfig;
  barang_kode_config: BarangKodeConfig;
  integrasi_bot_config: BotIntegrationConfig;
  connection_token: string;
  tgl_tutup_buku_terakhir?: string | null;
  updated_at: string;
}

export interface AuditLogRecord {
  id: number;
  waktu: string;
  user_id: number | null;
  username: string | null;
  modul: string;
  aksi: string;
  record_id: string | null;
  data_lama: unknown;
  data_baru: unknown;
  perangkat: string | null;
  ip_address: string | null;
}

export interface PreviewStore {
  users: UserRecord[];
  pengaturan: AppSettings;
  auditLogs: AuditLogRecord[];
  counts: {
    barang: number;
    pelanggan: number;
    supplier: number;
    gudang: number;
    kategori: number;
    satuan: number;
    termin: number;
    coa: number;
    totalNilaiStok: number;
    stokMinimumCount: number;
  };
  master?: unknown;
  trx?: unknown;
}

const PREVIEW_STORE_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let previewCache: PreviewStore | null = null;

async function runWithDb<T>(
  pgTask: (pool: Pool) => Promise<T>,
  previewTask: () => T | Promise<T>
): Promise<T> {
  return runPgWithAutoMigrate(pgTask, previewTask);
}

function createInitialPreviewStore(): PreviewStore {
  const adminHash = bcrypt.hashSync('admin', 10);
  const totalNilaiStok = SEED_BARANG.reduce((acc, b) => acc + b.hargaBeli * b.stokAwal, 0);
  const stokMinimumCount = SEED_BARANG.filter((b) => b.stokAwal <= b.stokMinimum).length;

  return {
    users: [
      {
        id: 1,
        username: 'admin',
        nama_lengkap: 'Administrator Utama',
        email: 'admin@toko.local',
        password_hash: adminHash,
        role: 'SUPERADMIN',
        is_superadmin: true,
        must_change_password: true,
        tema_preferensi: 'system',
        shortcut_json: {},
        aktif: true,
        last_login_at: null,
      },
    ],
    pengaturan: {
      nama_perusahaan: 'TOKO',
      alamat: 'Jl. Raya Perdagangan No. 10, Jakarta',
      telepon: '(021) 555-0199',
      npwp: '01.000.000.0-000.000',
      logo_url: '',
      logo_data: '',
      printer_ukuran_kertas: '80MM',
      printer_orientasi: 'PORTRAIT',
      footer_nota: 'Terima kasih telah berbelanja. Barang yang sudah dibeli dapat ditukar sesuai ketentuan.',
      tema_default: 'light',
      date_region: 'auto',
      backup_config: {
        lokasi: './backups',
        autoOnExit: false,
        intervalMinutes: 0,
        retensi: 10,
      },
      shortcut_default: {
        tambah_penjualan: 'F5',
        tambah_pembelian: 'F6',
        cari: 'Ctrl+K',
        simpan: 'Ctrl+S',
        tutup: 'Escape',
      },
      kode_modal_config: {
        ...DEFAULT_KODE_MODAL_CONFIG,
        pembulatan: DEFAULT_APP_KODE_MODAL_PEMBULATAN,
      },
      barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG },
      barang_fields_config: normalizeBarangFieldsConfig(DEFAULT_BARANG_FIELDS_CONFIG),
      barang_kode_config: normalizeBarangKodeConfig(DEFAULT_BARANG_KODE_CONFIG),
      integrasi_bot_config: { ...DEFAULT_BOT_INTEGRATION_CONFIG },
      connection_token: crypto.randomBytes(24).toString('hex'),
      updated_at: new Date().toISOString(),
    },
    auditLogs: [
      {
        id: 1,
        waktu: new Date().toISOString(),
        user_id: 1,
        username: 'admin',
        modul: 'SISTEM',
        aksi: 'TAMBAH',
        record_id: 'SEED',
        data_lama: null,
        data_baru: { keterangan: 'Inisialisasi data awal TOKO (10 barang, 5 kategori, 15 akun COA)' },
        perangkat: 'Server Preview',
        ip_address: '127.0.0.1',
      },
    ],
    counts: {
      barang: SEED_BARANG.length,
      pelanggan: SEED_PELANGGAN.length,
      supplier: SEED_SUPPLIER.length,
      gudang: SEED_GUDANG.length,
      kategori: SEED_KATEGORI.length,
      satuan: SEED_SATUAN.length,
      termin: SEED_TERMIN.length,
      coa: SEED_COA.length,
      totalNilaiStok,
      stokMinimumCount,
    },
  };
}

export function getPreviewStore(): PreviewStore {
  if (previewCache) return previewCache;
  if (fs.existsSync(PREVIEW_STORE_PATH)) {
    try {
      const raw = fs.readFileSync(PREVIEW_STORE_PATH, 'utf-8');
      previewCache = JSON.parse(raw) as PreviewStore;
      return previewCache;
    } catch {
      // recreate if corrupted
    }
  }
  const initial = createInitialPreviewStore();
  savePreviewStore(initial);
  return initial;
}

export function savePreviewStore(store: PreviewStore): void {
  previewCache = store;
  const dir = path.dirname(PREVIEW_STORE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(PREVIEW_STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
}

export function sanitizeUser(u: UserRecord): SafeUser {
  return {
    id: Number(u.id),
    username: u.username,
    nama_lengkap: u.nama_lengkap,
    email: u.email,
    role: u.role,
    is_superadmin: Boolean(u.is_superadmin),
    must_change_password: Boolean(u.must_change_password),
    tema_preferensi: u.tema_preferensi || 'system',
    shortcut_json: u.shortcut_json || {},
    aktif: Boolean(u.aktif),
    last_login_at: u.last_login_at,
  };
}

export async function findUserByUsername(username: string): Promise<UserRecord | null> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query(
        'SELECT * FROM sys_user WHERE LOWER(username) = LOWER($1) LIMIT 1',
        [username]
      );
      return (res.rows[0] as UserRecord) || null;
    },
    () => {
      const store = getPreviewStore();
      return store.users.find((u) => u.username.toLowerCase() === username.toLowerCase()) || null;
    }
  );
}

export async function findUserById(id: number): Promise<UserRecord | null> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query('SELECT * FROM sys_user WHERE id = $1 LIMIT 1', [id]);
      return (res.rows[0] as UserRecord) || null;
    },
    () => {
      const store = getPreviewStore();
      return store.users.find((u) => Number(u.id) === Number(id)) || null;
    }
  );
}

export async function updateUserLastLogin(id: number): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query('UPDATE sys_user SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
    },
    () => {
      const store = getPreviewStore();
      const user = store.users.find((u) => Number(u.id) === Number(id));
      if (user) {
        user.last_login_at = new Date().toISOString();
        savePreviewStore(store);
      }
    }
  );
}

export async function updateUserPassword(id: number, newHash: string): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_user SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2',
        [newHash, id]
      );
    },
    () => {
      const store = getPreviewStore();
      const user = store.users.find((u) => Number(u.id) === Number(id));
      if (user) {
        user.password_hash = newHash;
        user.must_change_password = false;
        savePreviewStore(store);
      }
    }
  );
}

export async function updateUserTheme(id: number, tema: 'light' | 'dark' | 'system'): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_user SET tema_preferensi = $1, updated_at = NOW() WHERE id = $2',
        [tema, id]
      );
    },
    () => {
      const store = getPreviewStore();
      const user = store.users.find((u) => Number(u.id) === Number(id));
      if (user) {
        user.tema_preferensi = tema;
        savePreviewStore(store);
      }
    }
  );
}

export async function updateUserShortcuts(
  id: number,
  shortcuts: Record<string, string>
): Promise<Record<string, string>> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_user SET shortcut_json = $1::jsonb, updated_at = NOW() WHERE id = $2',
        [JSON.stringify(shortcuts), id]
      );
      return shortcuts;
    },
    () => {
      const store = getPreviewStore();
      const user = store.users.find((u) => Number(u.id) === Number(id));
      if (user) {
        user.shortcut_json = shortcuts;
        savePreviewStore(store);
      }
      return shortcuts;
    }
  );
}

export async function getSettings(): Promise<AppSettings> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query('SELECT * FROM sys_pengaturan WHERE id = 1 LIMIT 1');
      if (res.rows[0]) {
        const r = res.rows[0];
        return {
          nama_perusahaan: r.nama_perusahaan,
          alamat: r.alamat || '',
          telepon: r.telepon || '',
          npwp: r.npwp || '',
          logo_url: r.logo_url || '',
          logo_data: r.logo_data || '',
          printer_ukuran_kertas: r.printer_ukuran_kertas || '80MM',
          printer_orientasi: r.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
          footer_nota: r.footer_nota || '',
          tema_default: r.tema_default || 'light',
          date_region: isValidDateRegionPreset(r.date_region) ? r.date_region : 'auto',
          backup_config: r.backup_config || { lokasi: './backups', autoOnExit: false, intervalMinutes: 0, retensi: 10 },
          shortcut_default: r.shortcut_default || {},
          kode_modal_config: normalizeAppKodeModalConfig(r.kode_modal_config),
          barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(r.barang_cepat_config || {}) },
          barang_fields_config: normalizeBarangFieldsConfig(r.barang_fields_config),
          barang_kode_config: normalizeBarangKodeConfig(r.barang_kode_config),
          integrasi_bot_config: normalizeBotIntegrationConfig(r.integrasi_bot_config),
          connection_token: r.connection_token || '',
          tgl_tutup_buku_terakhir: r.tgl_tutup_buku_terakhir || null,
          updated_at: r.updated_at,
        };
      }
      const p = getPreviewStore().pengaturan;
      return {
        ...p,
        printer_orientasi: p.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
        date_region: isValidDateRegionPreset(p.date_region) ? p.date_region : 'auto',
        kode_modal_config: normalizeAppKodeModalConfig(p.kode_modal_config),
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(p.barang_cepat_config || {}) },
        barang_fields_config: normalizeBarangFieldsConfig(p.barang_fields_config),
        barang_kode_config: normalizeBarangKodeConfig(p.barang_kode_config),
        integrasi_bot_config: normalizeBotIntegrationConfig(p.integrasi_bot_config),
      };
    },
    () => {
      const p = getPreviewStore().pengaturan;
      return {
        ...p,
        printer_orientasi: p.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
        date_region: isValidDateRegionPreset(p.date_region) ? p.date_region : 'auto',
        kode_modal_config: normalizeAppKodeModalConfig(p.kode_modal_config),
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(p.barang_cepat_config || {}) },
        barang_fields_config: normalizeBarangFieldsConfig(p.barang_fields_config),
        barang_kode_config: normalizeBarangKodeConfig(p.barang_kode_config),
        integrasi_bot_config: normalizeBotIntegrationConfig(p.integrasi_bot_config),
      };
    }
  );
}

export async function updateAppBrandingSettings(payload: {
  nama_perusahaan: string;
  alamat: string;
  telepon: string;
  npwp: string;
  printer_ukuran_kertas: '58MM' | '80MM' | 'A5' | 'A4';
  printer_orientasi?: 'PORTRAIT' | 'LANDSCAPE';
  footer_nota: string;
  tema_default: 'light' | 'dark' | 'system';
  date_region?: DateRegionPreset;
}): Promise<AppSettings> {
  const safeOrientation: 'PORTRAIT' | 'LANDSCAPE' =
    payload.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
  return runWithDb(
    async (pool) => {
      const safeRegion = isValidDateRegionPreset(payload.date_region) ? payload.date_region : 'auto';
      await pool.query(
        `UPDATE sys_pengaturan
         SET nama_perusahaan = $1, alamat = $2, telepon = $3, npwp = $4,
             printer_ukuran_kertas = $5, printer_orientasi = $6, footer_nota = $7, tema_default = $8, date_region = $9, updated_at = NOW()
         WHERE id = 1`,
        [
          payload.nama_perusahaan,
          payload.alamat,
          payload.telepon,
          payload.npwp,
          payload.printer_ukuran_kertas,
          safeOrientation,
          payload.footer_nota,
          payload.tema_default,
          safeRegion,
        ]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      const safeRegion = isValidDateRegionPreset(payload.date_region)
        ? payload.date_region
        : store.pengaturan.date_region || 'auto';
      store.pengaturan = {
        ...store.pengaturan,
        ...payload,
        printer_orientasi: safeOrientation,
        date_region: safeRegion,
        updated_at: new Date().toISOString(),
      };
      savePreviewStore(store);
      return store.pengaturan;
    }
  );
}

export async function updateBackupConfig(
  config: AppSettings['backup_config']
): Promise<AppSettings> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET backup_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(config)]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.backup_config = config;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return store.pengaturan;
    }
  );
}

export async function updateKodeModalConfig(
  config: KodeModalConfig
): Promise<AppSettings> {
  const normalized = normalizeAppKodeModalConfig(config);
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET kode_modal_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(normalized)]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.kode_modal_config = normalized;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return {
        ...store.pengaturan,
        kode_modal_config: normalized,
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(store.pengaturan.barang_cepat_config || {}) },
      };
    }
  );
}

export async function updateBarangCepatConfig(
  config: BarangCepatConfig
): Promise<AppSettings> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET barang_cepat_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(config)]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.barang_cepat_config = config;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return {
        ...store.pengaturan,
        kode_modal_config: normalizeAppKodeModalConfig(store.pengaturan.kode_modal_config),
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...config },
        barang_fields_config: normalizeBarangFieldsConfig(store.pengaturan.barang_fields_config),
      };
    }
  );
}

export async function updateBarangFieldsConfig(
  config: BarangFieldsConfig
): Promise<AppSettings> {
  const normalized = normalizeBarangFieldsConfig(config);
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET barang_fields_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(normalized)]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.barang_fields_config = normalized;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return {
        ...store.pengaturan,
        kode_modal_config: normalizeAppKodeModalConfig(store.pengaturan.kode_modal_config),
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(store.pengaturan.barang_cepat_config || {}) },
        barang_fields_config: normalized,
        barang_kode_config: normalizeBarangKodeConfig(store.pengaturan.barang_kode_config),
      };
    }
  );
}

export async function updateBarangKodeConfig(
  config: BarangKodeConfig
): Promise<AppSettings> {
  const normalized = normalizeBarangKodeConfig(config);
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET barang_kode_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(normalized)]
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.barang_kode_config = normalized;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return {
        ...store.pengaturan,
        kode_modal_config: normalizeAppKodeModalConfig(store.pengaturan.kode_modal_config),
        barang_cepat_config: { ...DEFAULT_BARANG_CEPAT_CONFIG, ...(store.pengaturan.barang_cepat_config || {}) },
        barang_fields_config: normalizeBarangFieldsConfig(store.pengaturan.barang_fields_config),
        barang_kode_config: normalized,
        integrasi_bot_config: normalizeBotIntegrationConfig(store.pengaturan.integrasi_bot_config),
      };
    }
  );
}

export async function updateBotIntegrationConfig(
  config: BotIntegrationConfig
): Promise<BotIntegrationConfig> {
  const normalized = normalizeBotIntegrationConfig(config);
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET integrasi_bot_config = $1::jsonb, updated_at = NOW() WHERE id = 1',
        [JSON.stringify(normalized)]
      );
      return normalized;
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.integrasi_bot_config = normalized;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return normalized;
    }
  );
}

export function resolveEffectiveBotSecrets(raw: BotIntegrationConfig): {
  config: BotIntegrationConfig;
  telegramTokenSource: 'db' | 'env' | 'none';
  whatsappTokenSource: 'db' | 'env' | 'none';
} {
  const normalized = normalizeBotIntegrationConfig(raw);
  const envTg = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const envWa = (process.env.WHATSAPP_API_TOKEN || '').trim();
  const envWaSecret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();

  const telegramToken = normalized.telegram_bot_token || envTg;
  const telegramTokenSource: 'db' | 'env' | 'none' = normalized.telegram_bot_token
    ? 'db'
    : envTg
      ? 'env'
      : 'none';

  const whatsappToken = normalized.whatsapp_api_token || envWa;
  const whatsappTokenSource: 'db' | 'env' | 'none' = normalized.whatsapp_api_token
    ? 'db'
    : envWa
      ? 'env'
      : 'none';

  const whatsappSecret = normalized.whatsapp_webhook_secret || envWaSecret;

  return {
    config: {
      ...normalized,
      telegram_bot_token: telegramToken,
      whatsapp_api_token: whatsappToken,
      whatsapp_webhook_secret: whatsappSecret,
    },
    telegramTokenSource,
    whatsappTokenSource,
  };
}

export function toPublicBotIntegrationView(raw: BotIntegrationConfig): BotIntegrationPublicView {
  const { config, telegramTokenSource, whatsappTokenSource } = resolveEffectiveBotSecrets(raw);
  return {
    telegram_enabled: config.telegram_enabled,
    has_telegram_token: Boolean(config.telegram_bot_token),
    telegram_token_masked: maskSecret(config.telegram_bot_token),
    telegram_token_source: telegramTokenSource,
    telegram_allowed_chat_ids: config.telegram_allowed_chat_ids,
    whatsapp_enabled: config.whatsapp_enabled,
    whatsapp_provider: config.whatsapp_provider,
    has_whatsapp_token: Boolean(config.whatsapp_api_token),
    whatsapp_token_masked: maskSecret(config.whatsapp_api_token),
    whatsapp_token_source: whatsappTokenSource,
    whatsapp_sender_id: config.whatsapp_sender_id,
    whatsapp_wablas_domain: config.whatsapp_wablas_domain,
    whatsapp_allowed_numbers: config.whatsapp_allowed_numbers,
    has_whatsapp_webhook_secret: Boolean(config.whatsapp_webhook_secret),
    whatsapp_webhook_secret_masked: maskSecret(config.whatsapp_webhook_secret),
    notify_on_sale: config.notify_on_sale,
    notify_low_stock: config.notify_low_stock,
    notify_daily_summary: config.notify_daily_summary,
    notify_daily_time: config.notify_daily_time,
  };
}

export async function updateAppLogo(logoData: string): Promise<AppSettings> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET logo_data = $1, logo_url = $2, updated_at = NOW() WHERE id = 1',
        [logoData, logoData ? '/api/public/logo' : '']
      );
      return getSettings();
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.logo_data = logoData;
      store.pengaturan.logo_url = logoData ? '/api/public/logo' : '';
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return store.pengaturan;
    }
  );
}

export async function regenerateConnectionToken(): Promise<string> {
  const newToken = crypto.randomBytes(24).toString('hex');
  return runWithDb(
    async (pool) => {
      await pool.query(
        'UPDATE sys_pengaturan SET connection_token = $1, updated_at = NOW() WHERE id = 1',
        [newToken]
      );
      return newToken;
    },
    () => {
      const store = getPreviewStore();
      store.pengaturan.connection_token = newToken;
      store.pengaturan.updated_at = new Date().toISOString();
      savePreviewStore(store);
      return newToken;
    }
  );
}

export async function validateConnectionToken(token: string): Promise<boolean> {
  if (!token || token.length < 16) return false;
  const settings = await getSettings();
  if (!settings.connection_token) return false;
  const a = Buffer.from(token);
  const b = Buffer.from(settings.connection_token);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function appendAuditLog(entry: {
  userId: number | null;
  username: string | null;
  modul: string;
  aksi: 'TAMBAH' | 'UBAH' | 'HAPUS' | 'BUKA_ULANG' | 'TUTUP_BUKU' | 'IMPORT' | 'RESTORE' | 'LOGIN' | 'BACKUP' | 'PENGATURAN';
  recordId?: string;
  dataLama?: unknown;
  dataBaru?: unknown;
  perangkat?: string;
  ipAddress?: string;
}): Promise<void> {
  return runWithDb(
    async (pool) => {
      await pool.query(
        `INSERT INTO sys_audit_log (user_id, username, modul, aksi, record_id, data_lama, data_baru, perangkat, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          entry.userId,
          entry.username,
          entry.modul,
          entry.aksi,
          entry.recordId ?? null,
          entry.dataLama ? JSON.stringify(entry.dataLama) : null,
          entry.dataBaru ? JSON.stringify(entry.dataBaru) : null,
          entry.perangkat ?? 'Web Browser',
          entry.ipAddress ?? null,
        ]
      );
    },
    () => {
      const store = getPreviewStore();
      const nextId = (store.auditLogs[0]?.id ?? 0) + 1;
      store.auditLogs.unshift({
        id: nextId,
        waktu: new Date().toISOString(),
        user_id: entry.userId,
        username: entry.username,
        modul: entry.modul,
        aksi: entry.aksi,
        record_id: entry.recordId ?? null,
        data_lama: entry.dataLama ?? null,
        data_baru: entry.dataBaru ?? null,
        perangkat: entry.perangkat ?? 'Web Browser',
        ip_address: entry.ipAddress ?? null,
      });
      if (store.auditLogs.length > 500) {
        store.auditLogs.length = 500;
      }
      savePreviewStore(store);
    }
  );
}

export async function listAuditLogs(limit = 50): Promise<AuditLogRecord[]> {
  return runWithDb(
    async (pool) => {
      const res = await pool.query(
        'SELECT * FROM sys_audit_log ORDER BY waktu DESC, id DESC LIMIT $1',
        [limit]
      );
      return res.rows as AuditLogRecord[];
    },
    () => getPreviewStore().auditLogs.slice(0, limit)
  );
}

export async function getFoundationOverview(): Promise<{
  dbMode: 'postgresql' | 'preview';
  counts: PreviewStore['counts'];
  recentAudit: AuditLogRecord[];
}> {
  return runWithDb<{
    dbMode: 'postgresql' | 'preview';
    counts: PreviewStore['counts'];
    recentAudit: AuditLogRecord[];
  }>(
    async (pool) => {
      const [
        barangRes,
        pelangganRes,
        supplierRes,
        gudangRes,
        kategoriRes,
        satuanRes,
        terminRes,
        coaRes,
        nilaiRes,
        auditRes,
      ] = await Promise.all([
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_barang WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_pelanggan WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_supplier WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_gudang WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_kategori WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_satuan WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_termin WHERE aktif = TRUE'),
        pool.query('SELECT COUNT(*)::int AS cnt FROM mst_coa WHERE aktif = TRUE'),
        pool.query(`
          SELECT
            COALESCE(SUM(s.qty * b.hpp_terakhir), 0)::numeric(18,2) AS nilai_stok,
            COUNT(*) FILTER (WHERE s.qty <= b.stok_minimum)::int AS stok_min_cnt
          FROM mst_barang b
          LEFT JOIN inv_stok_gudang s ON s.barang_id = b.id
          WHERE b.aktif = TRUE
        `),
        pool.query('SELECT * FROM sys_audit_log ORDER BY waktu DESC, id DESC LIMIT 6'),
      ]);

      return {
        dbMode: 'postgresql' as const,
        counts: {
          barang: barangRes.rows[0].cnt,
          pelanggan: pelangganRes.rows[0].cnt,
          supplier: supplierRes.rows[0].cnt,
          gudang: gudangRes.rows[0].cnt,
          kategori: kategoriRes.rows[0].cnt,
          satuan: satuanRes.rows[0].cnt,
          termin: terminRes.rows[0].cnt,
          coa: coaRes.rows[0].cnt,
          totalNilaiStok: Number(nilaiRes.rows[0]?.nilai_stok ?? 0),
          stokMinimumCount: Number(nilaiRes.rows[0]?.stok_min_cnt ?? 0),
        },
        recentAudit: auditRes.rows as AuditLogRecord[],
      };
    },
    () => {
      const store = getPreviewStore();
      return {
        dbMode: 'preview' as const,
        counts: store.counts,
        recentAudit: store.auditLogs.slice(0, 6),
      };
    }
  );
}
