import { normalizeChatId } from '../../shared/botIntegration.ts';
import { getSettings, resolveEffectiveBotSecrets } from '../db/repository.ts';
import { executeBotCommand } from './botCommandService.ts';

export interface TelegramRuntimeStatus {
  enabled: boolean;
  polling: boolean;
  botUsername: string | null;
  lastPollAt: string | null;
  lastError: string | null;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number | string; type?: string };
    from?: { id: number | string; username?: string; first_name?: string };
  };
}

let pollingActive = false;
let stopRequested = false;
let pollAbortController: AbortController | null = null;
let lastOffset = 0;
let botUsername: string | null = null;
let lastPollAt: string | null = null;
let lastError: string | null = null;
let loopPromise: Promise<void> | null = null;

function sanitizeTelegramMarkdown(text: string): string {
  // Telegram supports safe MarkdownV1 for simple *bold* / `code`, fallback to plain text on parse error
  return text.slice(0, 4000);
}

export async function callTelegramApi<T = unknown>(
  token: string,
  method: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/${method}`;
  const res = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: T;
    description?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram API error (${res.status})`);
  }
  return data.result as T;
}

export async function sendTelegramMessage(
  token: string,
  chatId: string,
  text: string
): Promise<void> {
  const safeText = sanitizeTelegramMarkdown(text);
  try {
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text: safeText,
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('parse entities')) {
      await callTelegramApi(token, 'sendMessage', {
        chat_id: chatId,
        text: safeText.replace(/[*`]/g, ''),
        disable_web_page_preview: true,
      });
      return;
    }
    throw err;
  }
}

export async function sendTelegramBroadcast(text: string): Promise<{
  sent: number;
  failed: number;
  errors: string[];
}> {
  const settings = await getSettings();
  const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
  if (!config.telegram_enabled || !config.telegram_bot_token) {
    return { sent: 0, failed: 0, errors: [] };
  }
  if (config.telegram_allowed_chat_ids.length === 0) {
    return { sent: 0, failed: 0, errors: ['Belum ada Chat ID Telegram penerima notifikasi.'] };
  }

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const chatId of config.telegram_allowed_chat_ids) {
    try {
      await sendTelegramMessage(config.telegram_bot_token, chatId, text);
      sent += 1;
    } catch (err) {
      failed += 1;
      errors.push(`Chat ${chatId}: ${err instanceof Error ? err.message : 'Gagal kirim'}`);
    }
  }
  return { sent, failed, errors };
}

export async function testTelegramBot(overrideChatId?: string): Promise<{
  botUsername: string;
  sentTo: string[];
}> {
  const settings = await getSettings();
  const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
  if (!config.telegram_bot_token) {
    throw new Error('Token Bot Telegram belum diisi. Dapatkan token dari @BotFather terlebih dahulu.');
  }

  const me = await callTelegramApi<{ username?: string; first_name?: string }>(
    config.telegram_bot_token,
    'getMe'
  );
  botUsername = me.username ? `@${me.username}` : me.first_name || 'TelegramBot';

  const targetIds: string[] = [];
  if (overrideChatId && overrideChatId.trim()) {
    const normalized = normalizeChatId(overrideChatId);
    if (!normalized) throw new Error('Format Chat ID tidak valid (harus berupa angka).');
    targetIds.push(normalized);
  } else {
    targetIds.push(...config.telegram_allowed_chat_ids);
  }

  if (targetIds.length === 0) {
    throw new Error(
      `Bot ${botUsername} terhubung! Namun daftar Chat ID diizinkan masih kosong. Kirim /id ke bot atau masukkan Chat ID dari @userinfobot lalu simpan.`
    );
  }

  const storeName = settings.nama_perusahaan || 'TOKO';
  const msg = [
    `✅ *Tes Koneksi Bot Telegram Berhasil!*`,
    `Toko: *${storeName}*`,
    `Bot: ${botUsername}`,
    `Waktu: ${new Date().toLocaleString('id-ID')}`,
    '',
    'Ketik */menu* untuk mulai memakai bot.',
  ].join('\n');

  for (const id of targetIds) {
    await sendTelegramMessage(config.telegram_bot_token, id, msg);
  }

  return { botUsername, sentTo: targetIds };
}

async function handleIncomingTelegramMessage(
  token: string,
  allowedChatIds: string[],
  update: TelegramUpdate
): Promise<void> {
  const message = update.message;
  if (!message || !message.text) return;

  const chatId = String(message.chat.id);
  const text = message.text.trim();
  const firstWord = text.split(/\s+/)[0]?.toLowerCase().replace(/@.+$/, '') || '';

  // Safe helper: allow anyone to inspect ONLY their own numeric Chat ID with /id
  if (firstWord === '/id' || firstWord === '/myid') {
    await sendTelegramMessage(
      token,
      chatId,
      [
        `🆔 *Chat ID Anda:* \`${chatId}\``,
        allowedChatIds.includes(chatId)
          ? 'Status: ✅ Terdaftar di daftar izin toko.'
          : 'Status: ⚠️ Belum terdaftar. Salin angka Chat ID di atas ke menu *Pengaturan → Bot Telegram & WhatsApp*.',
      ].join('\n')
    );
    return;
  }

  if (!allowedChatIds.includes(chatId)) {
    await sendTelegramMessage(
      token,
      chatId,
      `🔒 Akses ditolak. Chat ID Anda (\`${chatId}\`) belum terdaftar di aplikasi. Hubungi pemilik toko untuk menambahkan Chat ID ini.`
    );
    return;
  }

  const reply = await executeBotCommand(text);
  await sendTelegramMessage(token, chatId, reply);
}

async function pollLoop(): Promise<void> {
  pollingActive = true;

  while (!stopRequested) {
    try {
      const settings = await getSettings();
      const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
      if (!config.telegram_enabled || !config.telegram_bot_token) {
        break;
      }

      if (!botUsername) {
        const me = await callTelegramApi<{ username?: string; first_name?: string }>(
          config.telegram_bot_token,
          'getMe'
        ).catch(() => null);
        if (me) {
          botUsername = me.username ? `@${me.username}` : me.first_name || 'TelegramBot';
        }
      }

      pollAbortController = new AbortController();
      const timeoutTimer = setTimeout(() => pollAbortController?.abort(), 28000);

      let updates: TelegramUpdate[] = [];
      try {
        updates = await callTelegramApi<TelegramUpdate[]>(
          config.telegram_bot_token,
          'getUpdates',
          {
            offset: lastOffset,
            timeout: 20,
            allowed_updates: ['message'],
          },
          pollAbortController.signal
        );
      } finally {
        clearTimeout(timeoutTimer);
        pollAbortController = null;
      }

      lastPollAt = new Date().toISOString();
      lastError = null;

      for (const upd of updates) {
        if (upd.update_id >= lastOffset) {
          lastOffset = upd.update_id + 1;
        }
        try {
          await handleIncomingTelegramMessage(
            config.telegram_bot_token,
            config.telegram_allowed_chat_ids,
            upd
          );
        } catch (handleErr) {
          lastError = handleErr instanceof Error ? handleErr.message : 'Gagal memproses pesan Telegram.';
        }
      }
    } catch (err) {
      if (stopRequested) break;
      const msg = err instanceof Error ? err.message : 'Koneksi Telegram terganggu';
      if (!msg.toLowerCase().includes('aborted')) {
        lastError = msg;
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
  }

  pollingActive = false;
  pollAbortController = null;
}

export async function stopTelegramBot(): Promise<void> {
  stopRequested = true;
  if (pollAbortController) {
    pollAbortController.abort();
  }
  if (loopPromise) {
    await loopPromise.catch(() => undefined);
    loopPromise = null;
  }
  pollingActive = false;
}

export async function startOrReloadTelegramBot(): Promise<void> {
  await stopTelegramBot();
  botUsername = null;
  lastError = null;

  try {
    const settings = await getSettings();
    const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
    if (!config.telegram_enabled || !config.telegram_bot_token) {
      return;
    }
    stopRequested = false;
    loopPromise = pollLoop().finally(() => {
      pollingActive = false;
    });
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Gagal memulai bot Telegram';
  }
}

export async function getTelegramRuntimeStatus(): Promise<TelegramRuntimeStatus> {
  try {
    const settings = await getSettings();
    const { config } = resolveEffectiveBotSecrets(settings.integrasi_bot_config);
    return {
      enabled: config.telegram_enabled,
      polling: pollingActive,
      botUsername,
      lastPollAt,
      lastError,
    };
  } catch {
    return {
      enabled: false,
      polling: false,
      botUsername: null,
      lastPollAt,
      lastError,
    };
  }
}
