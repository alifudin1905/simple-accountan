import { Router } from 'express';
import { getActiveDbMode } from '../db/pool.ts';
import { getSettings, validateConnectionToken } from '../db/repository.ts';
import { getServerNetworkInfo } from '../services/networkInfo.ts';

export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      ok: true,
      appName: settings.nama_perusahaan || 'TOKO',
      dbMode: getActiveDbMode(),
      serverTime: new Date().toISOString(),
      version: '1.0.0',
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Server bermasalah',
    });
  }
});

publicRouter.get('/public/branding', async (_req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      nama_perusahaan: settings.nama_perusahaan || 'TOKO',
      alamat: settings.alamat || '',
      telepon: settings.telepon || '',
      logo_data: settings.logo_data || '',
      tema_default: settings.tema_default || 'light',
      date_region: settings.date_region || 'auto',
      dbMode: getActiveDbMode(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat branding' });
  }
});

publicRouter.get('/public/network-info', (_req, res) => {
  res.json(getServerNetworkInfo());
});

publicRouter.get('/connect/validate', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token) {
    res.status(400).json({ valid: false, error: 'Token koneksi tidak disertakan.' });
    return;
  }

  try {
    const valid = await validateConnectionToken(token);
    if (!valid) {
      res.status(401).json({ valid: false, error: 'Token koneksi tidak valid atau telah dicabut.' });
      return;
    }
    const settings = await getSettings();
    res.json({
      valid: true,
      appName: settings.nama_perusahaan || 'TOKO',
      date_region: settings.date_region || 'auto',
      dbMode: getActiveDbMode(),
    });
  } catch (err) {
    res.status(500).json({ valid: false, error: err instanceof Error ? err.message : 'Gagal memvalidasi token' });
  }
});
