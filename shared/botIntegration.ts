export type WhatsAppProvider = 'FONNTE' | 'WABLAS' | 'META_CLOUD';

export interface BotIntegrationConfig {
  telegram_enabled: boolean;
  telegram_bot_token: string;
  telegram_allowed_chat_ids: string[];
  whatsapp_enabled: boolean;
  whatsapp_provider: WhatsAppProvider;
  whatsapp_api_token: string;
  whatsapp_sender_id: string;
  whatsapp_wablas_domain: string;
  whatsapp_allowed_numbers: string[];
  whatsapp_webhook_secret: string;
  notify_on_sale: boolean;
  notify_low_stock: boolean;
  notify_daily_summary: boolean;
  notify_daily_time: string;
}

export interface BotIntegrationPublicView {
  telegram_enabled: boolean;
  has_telegram_token: boolean;
  telegram_token_masked: string;
  telegram_token_source: 'db' | 'env' | 'none';
  telegram_allowed_chat_ids: string[];
  whatsapp_enabled: boolean;
  whatsapp_provider: WhatsAppProvider;
  has_whatsapp_token: boolean;
  whatsapp_token_masked: string;
  whatsapp_token_source: 'db' | 'env' | 'none';
  whatsapp_sender_id: string;
  whatsapp_wablas_domain: string;
  whatsapp_allowed_numbers: string[];
  has_whatsapp_webhook_secret: boolean;
  whatsapp_webhook_secret_masked: string;
  notify_on_sale: boolean;
  notify_low_stock: boolean;
  notify_daily_summary: boolean;
  notify_daily_time: string;
}

export const DEFAULT_BOT_INTEGRATION_CONFIG: BotIntegrationConfig = {
  telegram_enabled: false,
  telegram_bot_token: '',
  telegram_allowed_chat_ids: [],
  whatsapp_enabled: false,
  whatsapp_provider: 'FONNTE',
  whatsapp_api_token: '',
  whatsapp_sender_id: '',
  whatsapp_wablas_domain: 'kudus.wablas.com',
  whatsapp_allowed_numbers: [],
  whatsapp_webhook_secret: '',
  notify_on_sale: false,
  notify_low_stock: true,
  notify_daily_summary: false,
  notify_daily_time: '21:00',
};

export function maskSecret(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function normalizeChatId(raw: string): string | null {
  const cleaned = raw.trim();
  if (!/^-?\d{4,20}$/.test(cleaned)) return null;
  return cleaned;
}

export function normalizeChatIdList(input: unknown): string[] {
  const parts = Array.isArray(input)
    ? input.map((v) => String(v))
    : typeof input === 'string'
      ? input.split(/[\s,;]+/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const id = normalizeChatId(part);
    if (id && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

export function normalizePhoneNumber(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 8 || digits.length > 16) return null;
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function normalizePhoneList(input: unknown): string[] {
  const parts = Array.isArray(input)
    ? input.map((v) => String(v))
    : typeof input === 'string'
      ? input.split(/[\s,;]+/)
      : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const phone = normalizePhoneNumber(part);
    if (phone && !seen.has(phone)) {
      seen.add(phone);
      result.push(phone);
    }
  }
  return result;
}

/**
 * Validates Wablas subdomain strictly to prevent SSRF or arbitrary external URL calls.
 * Only permits official HTTPS subdomains ending with `.wablas.com`.
 */
export function normalizeWablasDomain(raw: unknown): string {
  const str = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0];
  if (!str) return 'kudus.wablas.com';
  if (/^[a-z0-9-]{1,40}\.wablas\.com$/.test(str)) {
    return str;
  }
  return 'kudus.wablas.com';
}

export function isValidWablasDomain(raw: string): boolean {
  const str = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0];
  return /^[a-z0-9-]{1,40}\.wablas\.com$/.test(str);
}

export function normalizeDailyTime(raw: unknown): string {
  const str = String(raw || '').trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(str)) {
    return str;
  }
  return '21:00';
}

export function normalizeBotIntegrationConfig(raw: unknown): BotIntegrationConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const providerRaw = String(obj.whatsapp_provider || 'FONNTE').toUpperCase();
  const provider: WhatsAppProvider =
    providerRaw === 'WABLAS' || providerRaw === 'META_CLOUD' ? providerRaw : 'FONNTE';

  return {
    telegram_enabled: Boolean(obj.telegram_enabled),
    telegram_bot_token: typeof obj.telegram_bot_token === 'string' ? obj.telegram_bot_token.trim() : '',
    telegram_allowed_chat_ids: normalizeChatIdList(obj.telegram_allowed_chat_ids),
    whatsapp_enabled: Boolean(obj.whatsapp_enabled),
    whatsapp_provider: provider,
    whatsapp_api_token: typeof obj.whatsapp_api_token === 'string' ? obj.whatsapp_api_token.trim() : '',
    whatsapp_sender_id: typeof obj.whatsapp_sender_id === 'string' ? obj.whatsapp_sender_id.trim().slice(0, 80) : '',
    whatsapp_wablas_domain: normalizeWablasDomain(obj.whatsapp_wablas_domain),
    whatsapp_allowed_numbers: normalizePhoneList(obj.whatsapp_allowed_numbers),
    whatsapp_webhook_secret:
      typeof obj.whatsapp_webhook_secret === 'string' ? obj.whatsapp_webhook_secret.trim().slice(0, 128) : '',
    notify_on_sale: Boolean(obj.notify_on_sale),
    notify_low_stock: obj.notify_low_stock !== undefined ? Boolean(obj.notify_low_stock) : true,
    notify_daily_summary: Boolean(obj.notify_daily_summary),
    notify_daily_time: normalizeDailyTime(obj.notify_daily_time),
  };
}

export function resolveWhatsAppEndpoint(
  provider: WhatsAppProvider,
  wablasDomain: string,
  senderId: string
): { ok: true; url: string } | { ok: false; error: string } {
  if (provider === 'FONNTE') {
    return { ok: true, url: 'https://api.fonnte.com/send' };
  }
  if (provider === 'WABLAS') {
    if (!isValidWablasDomain(wablasDomain)) {
      return { ok: false, error: 'Domain Wablas harus berakhiran .wablas.com (contoh: kudus.wablas.com).' };
    }
    const safeDomain = normalizeWablasDomain(wablasDomain);
    return { ok: true, url: `https://${safeDomain}/api/send-message` };
  }
  const safeSenderId = senderId.trim();
  if (!/^\d{6,30}$/.test(safeSenderId)) {
    return {
      ok: false,
      error: 'Meta Phone Number ID wajib berupa angka (6–30 digit) dari Meta Developer Console.',
    };
  }
  return { ok: true, url: `https://graph.facebook.com/v20.0/${safeSenderId}/messages` };
}
