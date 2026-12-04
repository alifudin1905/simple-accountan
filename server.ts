import './server/loadEnv.ts';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initPoolIfConfigured } from './server/db/pool.ts';
import { authRouter } from './server/routes/auth.ts';
import { databaseRouter } from './server/routes/database.ts';
import { laporanRouter } from './server/routes/laporan.ts';
import { masterRouter } from './server/routes/master.ts';
import { publicRouter } from './server/routes/public.ts';
import { settingsRouter } from './server/routes/settings.ts';
import { transaksiRouter } from './server/routes/transaksi.ts';
import { usersRouter } from './server/routes/users.ts';
import { utilitasRouter } from './server/routes/utilitas.ts';
import { integrationsRouter } from './server/routes/integrations.ts';
import { refreshBackupScheduler } from './server/services/backupService.ts';
import { getServerNetworkInfo } from './server/services/networkInfo.ts';
import { startOrReloadTelegramBot } from './server/services/telegramBotService.ts';
import { refreshDailySummaryScheduler } from './server/services/whatsappService.ts';

const PRIVATE_LAN_ORIGIN_RE =
  /^https?:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-zA-Z0-9-]+\.local)(:\d+)?$/i;

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  // Lazy pool init (only sets up pool if PGHOST or db-config.json exists, never probes on startup)
  initPoolIfConfigured();

  // Safe CORS policy (reflects explicit allowed origins, local/LAN clients, and packaged desktop/mobile clients)
  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const ua = String(req.headers['user-agent'] || '');
      const isElectronNullOrigin = origin === 'null' && ua.includes('Electron');
      const isLocalOrigin =
        origin.startsWith('http://localhost') ||
        origin.startsWith('https://localhost') ||
        origin.startsWith('http://127.0.0.1') ||
        origin.startsWith('https://127.0.0.1') ||
        origin.startsWith('capacitor://localhost') ||
        origin === 'file://' ||
        isElectronNullOrigin ||
        PRIVATE_LAN_ORIGIN_RE.test(origin);
      const isAppUrl = process.env.APP_URL && origin === process.env.APP_URL;
      const isHostMatch = req.headers.host && (origin === `https://${req.headers.host}` || origin === `http://${req.headers.host}`);
      const isAllowlisted = extraOrigins.includes(origin);

      if (isLocalOrigin || isAppUrl || isHostMatch || isAllowlisted) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
        if (req.headers['access-control-request-private-network'] === 'true') {
          res.setHeader('Access-Control-Allow-Private-Network', 'true');
        }
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // API Routes
  app.use('/api', publicRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/settings/database', databaseRouter);
  app.use('/api/master', masterRouter);
  app.use('/api/transaksi', transaksiRouter);
  app.use('/api/laporan', laporanRouter);
  app.use('/api/utilitas', utilitasRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/integrations', integrationsRouter);

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build frontend belum tersedia. Jalankan npm run build.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    const netInfo = getServerNetworkInfo(port);
    console.log(`TOKO Server berjalan di http://0.0.0.0:${port}`);
    if (netInfo.recommendedUrl) {
      console.log(`Alamat LAN untuk perangkat lain: ${netInfo.recommendedUrl}`);
    }
    refreshBackupScheduler().catch(() => undefined);
    startOrReloadTelegramBot().catch(() => undefined);
    refreshDailySummaryScheduler();
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
