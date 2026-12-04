import { Router } from 'express';
import { z } from 'zod';
import {
  appendAuditLog,
  getFoundationOverview,
  getSettings,
  listAuditLogs,
  regenerateConnectionToken,
  updateAppBrandingSettings,
  updateAppLogo,
  updateBarangCepatConfig,
  updateBarangFieldsConfig,
  updateBarangKodeConfig,
  updateKodeModalConfig,
} from '../db/repository.ts';
import { validateKodeModalConfig } from '../../shared/kodeModal.ts';
import { validateBarangFieldsConfig } from '../../shared/barangCustomFields.ts';
import { validateBarangKodeConfig } from '../../shared/barangKode.ts';
import { requireAuth, requireSuperadmin, type AuthRequest } from '../middleware/auth.ts';
import { getServerNetworkInfo } from '../services/networkInfo.ts';
import { getOnlineUsers, recordPresence } from '../services/presence.ts';

export const settingsRouter = Router();

settingsRouter.use(requireAuth);

settingsRouter.get('/overview', async (req: AuthRequest, res) => {
  try {
    recordPresence(req.user!.id, req.user!.username, req.user!.nama_lengkap);
    const [overview, settings] = await Promise.all([getFoundationOverview(), getSettings()]);
    const online = getOnlineUsers();

    res.json({
      ...overview,
      online,
      connectionToken: req.user!.is_superadmin ? settings.connection_token : null,
      network: req.user!.is_superadmin ? getServerNetworkInfo() : null,
      branding: {
        nama_perusahaan: settings.nama_perusahaan,
        printer_ukuran_kertas: settings.printer_ukuran_kertas,
        printer_orientasi: settings.printer_orientasi || 'PORTRAIT',
        date_region: settings.date_region || 'auto',
      },
      kode_modal_config: settings.kode_modal_config,
      barang_cepat_config: settings.barang_cepat_config,
      barang_fields_config: settings.barang_fields_config,
      barang_kode_config: settings.barang_kode_config,
    });
  } catch (err) {
    console.error('Overview error:', err);
    res.status(500).json({ error: 'Gagal memuat ringkasan sistem.' });
  }
});

settingsRouter.get('/app', async (req: AuthRequest, res) => {
  try {
    const { integrasi_bot_config: _botCfg, ...safeSettings } = await getSettings();
    res.json({
      ...safeSettings,
      connection_token: req.user!.is_superadmin ? safeSettings.connection_token : '',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memuat pengaturan aplikasi.' });
  }
});

const brandingSchema = z.object({
  nama_perusahaan: z.string().trim().min(1, 'Nama aplikasi/toko wajib diisi').max(150),
  alamat: z.string().trim().max(500).default(''),
  telepon: z.string().trim().max(50).default(''),
  npwp: z.string().trim().max(50).default(''),
  printer_ukuran_kertas: z.enum(['58MM', '80MM', 'A5', 'A4']).default('80MM'),
  printer_orientasi: z.enum(['PORTRAIT', 'LANDSCAPE']).default('PORTRAIT'),
  footer_nota: z.string().trim().max(500).default(''),
  tema_default: z.enum(['light', 'dark', 'system']).default('light'),
  date_region: z.enum(['auto', 'id-ID', 'id-ID-dash', 'id-ID-long', 'en-US', 'iso']).default('auto'),
});

settingsRouter.put('/app', requireSuperadmin, async (req: AuthRequest, res) => {
  const parsed = brandingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data pengaturan tidak valid.' });
    return;
  }

  try {
    const before = await getSettings();
    const updated = await updateAppBrandingSettings(parsed.data);

    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENGATURAN',
      aksi: 'PENGATURAN',
      recordId: '1',
      dataLama: {
        nama_perusahaan: before.nama_perusahaan,
        printer_ukuran_kertas: before.printer_ukuran_kertas,
      },
      dataBaru: {
        nama_perusahaan: updated.nama_perusahaan,
        printer_ukuran_kertas: updated.printer_ukuran_kertas,
      },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    res.json(updated);
  } catch (err) {
    console.error('Update branding error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan branding.' });
  }
});

function validateLogoDataUri(dataUri: string): { ok: boolean; error?: string } {
  if (dataUri === '') return { ok: true }; // allow removing logo
  if (dataUri.length > 2_000_000) {
    return { ok: false, error: 'Ukuran gambar terlalu besar (maksimal 1,5 MB).' };
  }

  const allowedPrefixes = [
    'data:image/png;base64,',
    'data:image/jpeg;base64,',
    'data:image/jpg;base64,',
    'data:image/webp;base64,',
    'data:image/svg+xml;base64,',
  ];

  const matched = allowedPrefixes.find((p) => dataUri.startsWith(p));
  if (!matched) {
    return { ok: false, error: 'Format logo harus PNG, JPG, WEBP, atau SVG.' };
  }

  if (matched === 'data:image/svg+xml;base64,') {
    const rawSvg = Buffer.from(dataUri.slice(matched.length), 'base64').toString('utf-8');
    if (/<script/i.test(rawSvg) || /\son\w+\s*=/i.test(rawSvg) || /javascript:/i.test(rawSvg)) {
      return { ok: false, error: 'File SVG mengandung skrip yang tidak diizinkan.' };
    }
  }

  return { ok: true };
}

settingsRouter.post('/logo', requireSuperadmin, async (req: AuthRequest, res) => {
  const logoData = typeof req.body?.logo_data === 'string' ? req.body.logo_data : '';
  const check = validateLogoDataUri(logoData);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  try {
    const updated = await updateAppLogo(logoData);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BRANDING',
      aksi: 'UBAH',
      recordId: 'LOGO',
      dataBaru: { aksi: logoData ? 'Mengunggah logo baru' : 'Menghapus logo' },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ logo_data: updated.logo_data, logo_url: updated.logo_url });
  } catch {
    res.status(500).json({ error: 'Gagal menyimpan logo aplikasi.' });
  }
});

settingsRouter.post('/connection-link/regenerate', requireSuperadmin, async (req: AuthRequest, res) => {
  try {
    const token = await regenerateConnectionToken();
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'KONEKSI_MULTIPENGGUNA',
      aksi: 'PENGATURAN',
      recordId: 'TOKEN',
      dataBaru: { aksi: 'Regenerasi token link koneksi multi-pengguna' },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ connection_token: token });
  } catch {
    res.status(500).json({ error: 'Gagal memperbarui token koneksi.' });
  }
});

settingsRouter.put('/kode-modal', requireSuperadmin, async (req: AuthRequest, res) => {
  const check = validateKodeModalConfig({
    aktif: req.body?.aktif,
    huruf_angka: req.body?.huruf_angka,
    huruf_nol: req.body?.huruf_nol,
    pembulatan: req.body?.pembulatan,
  });
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  try {
    const before = await getSettings();
    const updated = await updateKodeModalConfig(check.config);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'KODE_MODAL',
      aksi: 'PENGATURAN',
      recordId: '1',
      dataLama: before.kode_modal_config,
      dataBaru: updated.kode_modal_config,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    console.error('Update kode modal error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan Kode Modal.' });
  }
});

const barangCepatSettingsSchema = z.object({
  prefix_kode: z.string().trim().min(1, 'Prefix kode wajib diisi').max(10).transform((s) => s.toUpperCase()),
  margin_default: z.number().min(0, 'Margin minimal 0%').max(500),
  pembulatan: z.number().int().min(0).max(10000),
});

settingsRouter.put('/barang-cepat', requireSuperadmin, async (req: AuthRequest, res) => {
  const parsed = barangCepatSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Pengaturan default tidak valid.' });
    return;
  }

  try {
    const updated = await updateBarangCepatConfig(parsed.data);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'BARANG_CEPAT',
      aksi: 'PENGATURAN',
      recordId: '1',
      dataBaru: updated.barang_cepat_config,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    console.error('Update barang cepat config error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan default Barang Cepat.' });
  }
});

settingsRouter.put('/barang-fields', requireSuperadmin, async (req: AuthRequest, res) => {
  const check = validateBarangFieldsConfig(req.body);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  try {
    const before = await getSettings();
    const updated = await updateBarangFieldsConfig(check.config);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENGATURAN',
      aksi: 'PENGATURAN',
      recordId: 'barang-fields',
      dataLama: before.barang_fields_config,
      dataBaru: updated.barang_fields_config,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    console.error('Update barang fields config error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan kolom barang.' });
  }
});

settingsRouter.put('/barang-kode', requireSuperadmin, async (req: AuthRequest, res) => {
  const check = validateBarangKodeConfig(req.body);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  try {
    const before = await getSettings();
    const updated = await updateBarangKodeConfig(check.config);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'PENOMORAN_KODE',
      aksi: 'PENGATURAN',
      recordId: 'barang-kode',
      dataLama: before.barang_kode_config,
      dataBaru: updated.barang_kode_config,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    console.error('Update barang kode config error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan penomoran kode barang.' });
  }
});

settingsRouter.get('/audit-logs', async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit || 50), 10), 200);
    const logs = await listAuditLogs(limit);
    res.json({ logs });
  } catch {
    res.status(500).json({ error: 'Gagal memuat riwayat audit.' });
  }
});
