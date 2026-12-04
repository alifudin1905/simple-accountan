import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  isValidWablasDomain,
  normalizeChatIdList,
  normalizeDailyTime,
  normalizePhoneList,
  normalizeWablasDomain,
  type BotIntegrationConfig,
} from '../../shared/botIntegration.ts';
import {
  appendAuditLog,
  getSettings,
  resolveEffectiveBotSecrets,
  toPublicBotIntegrationView,
  updateBotIntegrationConfig,
} from '../db/repository.ts';
import { requireAuth, requireSuperadmin, type AuthRequest } from '../middleware/auth.ts';
import { buildDailyRecapMessage, executeBotCommand } from '../services/botCommandService.ts';
import {
  getTelegramRuntimeStatus,
  startOrReloadTelegramBot,
  testTelegramBot,
} from '../services/telegramBotService.ts';
import {
  broadcastAllChannels,
  extractIncomingWhatsAppPayload,
  refreshDailySummaryScheduler,
  sendWhatsAppMessage,
  testWhatsAppConnection,
} from '../services/whatsappService.ts';

export const integrationsRouter = Router();

function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// WEBHOOK WHATSAPP PUBLIK (Dilindungi Webhook Secret dengan timingSafeEqual)
// ============================================================================

integrationsRouter.get('/whatsapp/webhook', async (req, res) => {
  try {
    const mode = String(req.query['hub.mode'] || '');
    const verifyToken = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');

    const settings = await getSettings();
    const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);

    if (
      mode === 'subscribe' &&
      config.whatsapp_webhook_secret &&
      safeTimingEqual(verifyToken, config.whatsapp_webhook_secret)
    ) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.status(403).json({ error: 'Verifikasi webhook ditolak.' });
  } catch {
    res.status(500).json({ error: 'Gagal memverifikasi webhook.' });
  }
});

integrationsRouter.post('/whatsapp/webhook', async (req, res) => {
  try {
    const settings = await getSettings();
    const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);

    if (!config.whatsapp_enabled) {
      res.status(200).json({ ok: true, ignored: 'whatsapp_disabled' });
      return;
    }

    if (!config.whatsapp_webhook_secret) {
      res.status(401).json({ error: 'Webhook secret belum dikonfigurasi.' });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerSecret = String(req.headers['x-webhook-secret'] || '');
    const querySecret = String(req.query.secret || '');
    const providedSecret = headerSecret || bearerSecret || querySecret;

    if (!safeTimingEqual(providedSecret, config.whatsapp_webhook_secret)) {
      res.status(401).json({ error: 'Webhook secret tidak valid.' });
      return;
    }

    const incoming = extractIncomingWhatsAppPayload(req.body);
    if (!incoming) {
      res.status(200).json({ ok: true, ignored: 'empty_or_status_event' });
      return;
    }

    if (!config.whatsapp_allowed_numbers.includes(incoming.sender)) {
      res.status(200).json({ ok: true, ignored: 'sender_not_allowed' });
      return;
    }

    const reply = await executeBotCommand(incoming.text);
    if (config.whatsapp_api_token) {
      await sendWhatsAppMessage(config, incoming.sender, reply);
    }

    res.status(200).json({ ok: true, replied: true });
  } catch (err) {
    console.error('WhatsApp webhook error:', err);
    res.status(500).json({ error: 'Gagal memproses pesan masuk WhatsApp.' });
  }
});

// ============================================================================
// ENDPOINT PENGATURAN BOT (KHUSUS SUPERADMIN)
// ============================================================================

integrationsRouter.use(requireAuth, requireSuperadmin);

integrationsRouter.get('/config', async (_req: AuthRequest, res) => {
  try {
    const [settings, telegramStatus] = await Promise.all([
      getSettings(),
      getTelegramRuntimeStatus(),
    ]);
    res.json({
      config: toPublicBotIntegrationView(settings.integrasi_bot_config),
      telegramStatus,
    });
  } catch (err) {
    console.error('Get bot integration config error:', err);
    res.status(500).json({ error: 'Gagal memuat pengaturan integrasi bot.' });
  }
});

const updateBotConfigSchema = z.object({
  telegram_enabled: z.boolean(),
  telegram_bot_token: z.string().trim().max(250).optional(),
  clear_telegram_token: z.boolean().optional(),
  telegram_allowed_chat_ids: z.union([z.array(z.string()), z.string()]),
  whatsapp_enabled: z.boolean(),
  whatsapp_provider: z.enum(['FONNTE', 'WABLAS', 'META_CLOUD']),
  whatsapp_api_token: z.string().trim().max(500).optional(),
  clear_whatsapp_token: z.boolean().optional(),
  whatsapp_sender_id: z.string().trim().max(80).default(''),
  whatsapp_wablas_domain: z.string().trim().max(100).default('kudus.wablas.com'),
  whatsapp_allowed_numbers: z.union([z.array(z.string()), z.string()]),
  whatsapp_webhook_secret: z.string().trim().max(128).optional(),
  regenerate_whatsapp_webhook_secret: z.boolean().optional(),
  notify_on_sale: z.boolean(),
  notify_low_stock: z.boolean(),
  notify_daily_summary: z.boolean(),
  notify_daily_time: z.string().trim().max(10).default('21:00'),
});

integrationsRouter.put('/config', async (req: AuthRequest, res) => {
  const parsed = updateBotConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data konfigurasi bot tidak valid.' });
    return;
  }

  const data = parsed.data;
  if (data.whatsapp_provider === 'WABLAS' && !isValidWablasDomain(data.whatsapp_wablas_domain)) {
    res.status(400).json({
      error: 'Domain server Wablas harus berakhiran .wablas.com (contoh: kudus.wablas.com).',
    });
    return;
  }

  try {
    const before = await getSettings();
    const prevCfg = before.integrasi_bot_config;

    const nextTelegramToken = data.clear_telegram_token
      ? ''
      : data.telegram_bot_token && data.telegram_bot_token.trim()
        ? data.telegram_bot_token.trim()
        : prevCfg.telegram_bot_token;

    const nextWhatsappToken = data.clear_whatsapp_token
      ? ''
      : data.whatsapp_api_token && data.whatsapp_api_token.trim()
        ? data.whatsapp_api_token.trim()
        : prevCfg.whatsapp_api_token;

    let nextWebhookSecret =
      data.whatsapp_webhook_secret && data.whatsapp_webhook_secret.trim()
        ? data.whatsapp_webhook_secret.trim()
        : prevCfg.whatsapp_webhook_secret;

    if (data.regenerate_whatsapp_webhook_secret || (!nextWebhookSecret && data.whatsapp_enabled)) {
      nextWebhookSecret = crypto.randomBytes(18).toString('hex');
    }

    const nextConfig: BotIntegrationConfig = {
      telegram_enabled: data.telegram_enabled,
      telegram_bot_token: nextTelegramToken,
      telegram_allowed_chat_ids: normalizeChatIdList(data.telegram_allowed_chat_ids),
      whatsapp_enabled: data.whatsapp_enabled,
      whatsapp_provider: data.whatsapp_provider,
      whatsapp_api_token: nextWhatsappToken,
      whatsapp_sender_id: data.whatsapp_sender_id,
      whatsapp_wablas_domain: normalizeWablasDomain(data.whatsapp_wablas_domain),
      whatsapp_allowed_numbers: normalizePhoneList(data.whatsapp_allowed_numbers),
      whatsapp_webhook_secret: nextWebhookSecret,
      notify_on_sale: data.notify_on_sale,
      notify_low_stock: data.notify_low_stock,
      notify_daily_summary: data.notify_daily_summary,
      notify_daily_time: normalizeDailyTime(data.notify_daily_time),
    };

    const saved = await updateBotIntegrationConfig(nextConfig);
    await startOrReloadTelegramBot();
    refreshDailySummaryScheduler();

    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'INTEGRASI_BOT',
      aksi: 'PENGATURAN',
      recordId: 'BOT_CONFIG',
      dataBaru: {
        telegram_enabled: saved.telegram_enabled,
        telegram_chat_count: saved.telegram_allowed_chat_ids.length,
        whatsapp_enabled: saved.whatsapp_enabled,
        whatsapp_provider: saved.whatsapp_provider,
        whatsapp_number_count: saved.whatsapp_allowed_numbers.length,
        notify_on_sale: saved.notify_on_sale,
        notify_low_stock: saved.notify_low_stock,
        notify_daily_summary: saved.notify_daily_summary,
        notify_daily_time: saved.notify_daily_time,
      },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    const telegramStatus = await getTelegramRuntimeStatus();
    res.json({
      config: toPublicBotIntegrationView(saved),
      telegramStatus,
      generatedWebhookSecret:
        data.regenerate_whatsapp_webhook_secret || (!prevCfg.whatsapp_webhook_secret && nextWebhookSecret)
          ? nextWebhookSecret
          : undefined,
    });
  } catch (err) {
    console.error('Save bot integration config error:', err);
    res.status(500).json({ error: 'Gagal menyimpan konfigurasi bot.' });
  }
});

integrationsRouter.post('/telegram/test', async (req: AuthRequest, res) => {
  try {
    const targetChatId = typeof req.body?.chat_id === 'string' ? req.body.chat_id : undefined;
    const result = await testTelegramBot(targetChatId);
    res.json({
      ok: true,
      message: `Pesan tes berhasil dikirim lewat ${result.botUsername} ke ${result.sentTo.join(', ')}.`,
      ...result,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim tes Telegram.',
    });
  }
});

integrationsRouter.post('/whatsapp/test', async (req: AuthRequest, res) => {
  try {
    const targetNumber = typeof req.body?.number === 'string' ? req.body.number : undefined;
    const result = await testWhatsAppConnection(targetNumber);
    res.json({
      ok: true,
      message: `Pesan tes WhatsApp (${result.provider}) berhasil dikirim ke ${result.sentTo.join(', ')}.`,
      ...result,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim tes WhatsApp.',
    });
  }
});

integrationsRouter.post('/broadcast-recap', async (_req: AuthRequest, res) => {
  try {
    const recap = await buildDailyRecapMessage();
    const result = await broadcastAllChannels(recap);
    const totalSent = result.telegram.sent + result.whatsapp.sent;
    const errors = [...result.telegram.errors, ...result.whatsapp.errors];
    if (totalSent === 0 && errors.length > 0) {
      res.status(400).json({ error: errors[0], result });
      return;
    }
    res.json({ ok: true, totalSent, result, preview: recap });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mengirim ringkasan omzet.',
    });
  }
});

integrationsRouter.post('/simulate', async (req: AuthRequest, res) => {
  const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '/menu';
  if (command.length > 200) {
    res.status(400).json({ error: 'Perintah maksimal 200 karakter.' });
    return;
  }
  try {
    const reply = await executeBotCommand(command);
    res.json({ command, reply });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal menjalankan simulasi perintah bot.',
    });
  }
});
