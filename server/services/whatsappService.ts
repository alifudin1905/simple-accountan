import {
  normalizePhoneNumber,
  resolveWhatsAppEndpoint,
  type BotIntegrationConfig,
  type WhatsAppProvider,
} from '../../shared/botIntegration.ts';
import { getSettings, resolveEffectiveBotSecrets } from '../db/repository.ts';
import { buildDailyRecapMessage } from './botCommandService.ts';
import { sendTelegramBroadcast } from './telegramBotService.ts';

let dailyTimer: ReturnType<typeof setInterval> | null = null;
let lastDailySentDate = '';

function formatWhatsAppText(text: string): string {
  // WhatsApp uses single *bold* and ```code```; clean double asterisks if any
  return text.replace(/\*\*([^*]+)\*\*/g, '*$1*').slice(0, 4000);
}

export async function sendWhatsAppMessage(
  config: BotIntegrationConfig,
  targetNumber: string,
  text: string
): Promise<void> {
  if (!config.whatsapp_api_token) {
    throw new Error('API Token WhatsApp belum dikonfigurasi.');
  }
  const normalizedTarget = normalizePhoneNumber(targetNumber);
  if (!normalizedTarget) {
    throw new Error('Nomor WhatsApp tujuan tidak valid.');
  }

  const endpoint = resolveWhatsAppEndpoint(
    config.whatsapp_provider,
    config.whatsapp_wablas_domain,
    config.whatsapp_sender_id
  );
  if (!endpoint.ok) {
    throw new Error(endpoint.error);
  }

  const message = formatWhatsAppText(text);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    if (config.whatsapp_provider === 'FONNTE') {
      const form = new URLSearchParams({
        target: normalizedTarget,
        message,
        countryCode: '62',
      });
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          Authorization: config.whatsapp_api_token,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { status?: boolean; reason?: string; detail?: string };
      if (!res.ok || data.status === false) {
        throw new Error(data.reason || data.detail || `Fonnte API error (${res.status})`);
      }
      return;
    }

    if (config.whatsapp_provider === 'WABLAS') {
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          Authorization: config.whatsapp_api_token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phone: normalizedTarget,
          message,
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string };
      if (!res.ok || data.status === false) {
        throw new Error(data.message || `Wablas API error (${res.status})`);
      }
      return;
    }

    // META_CLOUD (Official WhatsApp Cloud API)
    const res = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.whatsapp_api_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedTarget,
        type: 'text',
        text: { body: message },
      }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || `Meta WhatsApp Cloud API error (${res.status})`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWhatsAppBroadcast(text: string): Promise<{
  sent: number;
  failed: number;
  errors: string[];
}> {
  const settings = await getSettings();
  const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
  if (!config.whatsapp_enabled || !config.whatsapp_api_token) {
    return { sent: 0, failed: 0, errors: [] };
  }
  if (config.whatsapp_allowed_numbers.length === 0) {
    return { sent: 0, failed: 0, errors: ['Belum ada nomor WhatsApp penerima yang didaftarkan.'] };
  }

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const num of config.whatsapp_allowed_numbers) {
    try {
      await sendWhatsAppMessage(config, num, text);
      sent += 1;
    } catch (err) {
      failed += 1;
      errors.push(`${num}: ${err instanceof Error ? err.message : 'Gagal kirim'}`);
    }
  }
  return { sent, failed, errors };
}

export async function testWhatsAppConnection(overrideNumber?: string): Promise<{
  provider: WhatsAppProvider;
  sentTo: string[];
}> {
  const settings = await getSettings();
  const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
  if (!config.whatsapp_api_token) {
    throw new Error('API Token WhatsApp belum diisi.');
  }

  const targets: string[] = [];
  if (overrideNumber && overrideNumber.trim()) {
    const normalized = normalizePhoneNumber(overrideNumber);
    if (!normalized) throw new Error('Format nomor WhatsApp tidak valid (contoh: 081234567890).');
    targets.push(normalized);
  } else {
    targets.push(...config.whatsapp_allowed_numbers);
  }

  if (targets.length === 0) {
    throw new Error('Belum ada nomor WhatsApp tujuan. Masukkan minimal 1 nomor admin/owner terlebih dahulu.');
  }

  const storeName = settings.nama_perusahaan || 'TOKO';
  const msg = [
    `✅ *Tes Integrasi WhatsApp Berhasil!*`,
    `Toko: *${storeName}*`,
    `Provider: ${config.whatsapp_provider}`,
    `Waktu: ${new Date().toLocaleString('id-ID')}`,
    '',
    'Balas dengan */menu* (jika webhook aktif) untuk mengecek omzet & stok.',
  ].join('\n');

  for (const target of targets) {
    await sendWhatsAppMessage(config, target, msg);
  }

  return { provider: config.whatsapp_provider, sentTo: targets };
}

export interface IncomingWhatsAppMessage {
  sender: string;
  text: string;
}

export function extractIncomingWhatsAppPayload(body: unknown): IncomingWhatsAppMessage | null {
  if (!body || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;

  // 1. Meta WhatsApp Cloud API webhook structure
  if (Array.isArray(obj.entry)) {
    const entry0 = obj.entry[0] as Record<string, unknown> | undefined;
    const changes = entry0 && Array.isArray(entry0.changes) ? entry0.changes[0] : undefined;
    const value = changes && typeof changes === 'object' ? (changes as Record<string, unknown>).value : undefined;
    const messages =
      value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).messages)
        ? ((value as Record<string, unknown>).messages as Array<Record<string, unknown>>)
        : undefined;
    const msg0 = messages?.[0];
    if (msg0) {
      const fromRaw = String(msg0.from || '');
      const textObj = msg0.text && typeof msg0.text === 'object' ? (msg0.text as Record<string, unknown>) : null;
      const msgText = textObj ? String(textObj.body || '') : '';
      const sender = normalizePhoneNumber(fromRaw);
      if (sender && msgText.trim()) {
        return { sender, text: msgText.trim() };
      }
    }
    return null;
  }

  // 2. Fonnte & Wablas flat webhook payloads
  const rawSender = String(obj.sender || obj.phone || obj.from || '');
  const rawText = String(obj.message || obj.pesan || obj.text || '');
  const sender = normalizePhoneNumber(rawSender);
  if (!sender || !rawText.trim()) return null;

  return { sender, text: rawText.trim() };
}

export async function broadcastAllChannels(text: string): Promise<{
  telegram: { sent: number; failed: number; errors: string[] };
  whatsapp: { sent: number; failed: number; errors: string[] };
}> {
  const [telegram, whatsapp] = await Promise.all([
    sendTelegramBroadcast(text),
    sendWhatsAppBroadcast(text),
  ]);
  return { telegram, whatsapp };
}

export function triggerSaleNotificationAsync(sale: {
  no_bukti: string;
  tanggal: string;
  pelanggan_nama?: string;
  cara_bayar: string;
  total: number;
  status: string;
}): void {
  void (async () => {
    try {
      const settings = await getSettings();
      const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
      if (!config.notify_on_sale) return;
      if (!config.telegram_enabled && !config.whatsapp_enabled) return;

      const storeName = settings.nama_perusahaan || 'TOKO';
      const msg = [
        `🧾 *Transaksi Penjualan Baru (${storeName})*`,
        `• No Bukti: *${sale.no_bukti}*`,
        `• Tanggal: ${sale.tanggal}`,
        sale.pelanggan_nama ? `• Pelanggan: ${sale.pelanggan_nama}` : null,
        `• Bayar: ${sale.cara_bayar} (${sale.status})`,
        `• Total: *Rp ${Math.round(sale.total).toLocaleString('id-ID')}*`,
      ]
        .filter(Boolean)
        .join('\n');

      await broadcastAllChannels(msg);
    } catch {
      // Never block or crash transaction flow on notification failure
    }
  })();
}

export function triggerLowStockCheckAsync(barangIds: number[]): void {
  if (barangIds.length === 0) return;
  void (async () => {
    try {
      const settings = await getSettings();
      const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
      if (!config.notify_low_stock) return;
      if (!config.telegram_enabled && !config.whatsapp_enabled) return;

      const { listBarang } = await import('../db/masterRepo.ts');
      const all = await listBarang(false);
      const idSet = new Set(barangIds);
      const lowItems = all.filter((b) => idSet.has(b.id) && b.stok_total <= b.stok_minimum);
      if (lowItems.length === 0) return;

      const lines = [
        `⚠️ *Peringatan Stok Menipis (${settings.nama_perusahaan || 'TOKO'})*`,
        '',
        ...lowItems.map(
          (b) =>
            `• [${b.kode}] ${b.nama}: sisa *${b.stok_total} ${b.satuan_kode || ''}* (min ${b.stok_minimum})`
        ),
      ];
      await broadcastAllChannels(lines.join('\n'));
    } catch {
      // Non-fatal
    }
  })();
}

export function refreshDailySummaryScheduler(): void {
  if (dailyTimer) {
    clearInterval(dailyTimer);
    dailyTimer = null;
  }

  dailyTimer = setInterval(() => {
    void (async () => {
      try {
        const settings = await getSettings();
        const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
        if (!config.notify_daily_summary) return;
        if (!config.telegram_enabled && !config.whatsapp_enabled) return;

        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        if (hhmm === config.notify_daily_time && lastDailySentDate !== today) {
          lastDailySentDate = today;
          const recap = await buildDailyRecapMessage();
          await broadcastAllChannels(recap);
        }
      } catch {
        // Ignore transient scheduler errors
      }
    })();
  }, 30_000);
}
