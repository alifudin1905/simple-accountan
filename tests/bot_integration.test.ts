import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BOT_INTEGRATION_CONFIG,
  isValidWablasDomain,
  maskSecret,
  normalizeBotIntegrationConfig,
  normalizeChatIdList,
  normalizePhoneList,
  normalizePhoneNumber,
  resolveWhatsAppEndpoint,
} from '../shared/botIntegration.ts';
import { resolveEffectiveBotSecrets, toPublicBotIntegrationView } from '../server/db/repository.ts';
import { executeBotCommand } from '../server/services/botCommandService.ts';
import { extractIncomingWhatsAppPayload } from '../server/services/whatsappService.ts';

test('normalizePhoneNumber memformat 08xx, 8xx, +62 ke format internasional 62xx', () => {
  assert.equal(normalizePhoneNumber('0812-3456-7890'), '6281234567890');
  assert.equal(normalizePhoneNumber('+62 813 9988 7766'), '6281399887766');
  assert.equal(normalizePhoneNumber('81900001111'), '6281900001111');
  assert.equal(normalizePhoneNumber('123'), null);
});

test('normalizeChatIdList dan normalizePhoneList menyaring nilai tidak valid dan duplikat', () => {
  assert.deepEqual(
    normalizeChatIdList('123456789, -100987654321, abc, 123456789'),
    ['123456789', '-100987654321']
  );
  assert.deepEqual(
    normalizePhoneList('081234567890; +6281234567890, 085711112222'),
    ['6281234567890', '6285711112222']
  );
});

test('resolveWhatsAppEndpoint memblokir domain SSRF untuk Wablas dan Meta Phone ID non-angka', () => {
  assert.equal(isValidWablasDomain('kudus.wablas.com'), true);
  assert.equal(isValidWablasDomain('127.0.0.1'), false);
  assert.equal(isValidWablasDomain('localhost'), false);
  assert.equal(isValidWablasDomain('169.254.169.254'), false);
  assert.equal(isValidWablasDomain('evil.com'), false);

  const fonnte = resolveWhatsAppEndpoint('FONNTE', '', '');
  assert.equal(fonnte.ok, true);
  if (fonnte.ok) assert.equal(fonnte.url, 'https://api.fonnte.com/send');

  const badWablas = resolveWhatsAppEndpoint('WABLAS', 'http://127.0.0.1:8080', '');
  assert.equal(badWablas.ok, false);

  const okWablas = resolveWhatsAppEndpoint('WABLAS', 'https://pati.wablas.com/api', '');
  assert.equal(okWablas.ok, true);
  if (okWablas.ok) assert.equal(okWablas.url, 'https://pati.wablas.com/api/send-message');

  const badMeta = resolveWhatsAppEndpoint('META_CLOUD', '', '../admin');
  assert.equal(badMeta.ok, false);

  const okMeta = resolveWhatsAppEndpoint('META_CLOUD', '', '109876543210987');
  assert.equal(okMeta.ok, true);
  if (okMeta.ok) assert.equal(okMeta.url, 'https://graph.facebook.com/v20.0/109876543210987/messages');
});

test('toPublicBotIntegrationView selalu menyamarkan token dan tidak membocorkan secret mentah', () => {
  const cfg = normalizeBotIntegrationConfig({
    ...DEFAULT_BOT_INTEGRATION_CONFIG,
    telegram_enabled: true,
    telegram_bot_token: '7123456789:AAHSecretTokenVeryLongValue12345',
    telegram_allowed_chat_ids: ['11223344'],
    whatsapp_enabled: true,
    whatsapp_provider: 'FONNTE',
    whatsapp_api_token: 'fonnte-secret-token-xyz-998877',
    whatsapp_webhook_secret: 'webhook-super-secret-value-12345',
  });

  const view = toPublicBotIntegrationView(cfg);
  assert.equal(view.has_telegram_token, true);
  assert.equal(view.telegram_token_masked.includes('SecretToken'), false);
  assert.equal(view.has_whatsapp_token, true);
  assert.equal(view.whatsapp_token_masked.includes('secret-token-xyz'), false);
  assert.equal(view.has_whatsapp_webhook_secret, true);
  assert.equal(view.whatsapp_webhook_secret_masked.includes('super-secret'), false);
  assert.equal(maskSecret('short'), '••••••••');
  assert.equal('telegram_bot_token' in view, false);
  assert.equal('whatsapp_api_token' in view, false);
});

test('resolveEffectiveBotSecrets fallback ke environment variable saat DB token kosong', () => {
  const prevTg = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = '999999:EnvBotTokenTestValue';
  try {
    const resolved = resolveEffectiveBotSecrets(DEFAULT_BOT_INTEGRATION_CONFIG);
    assert.equal(resolved.telegramTokenSource, 'env');
    assert.equal(resolved.config.telegram_bot_token, '999999:EnvBotTokenTestValue');
  } finally {
    if (prevTg === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevTg;
  }
});

test('extractIncomingWhatsAppPayload memparsing payload Fonnte/Wablas dan Meta Cloud API', () => {
  const fonnte = extractIncomingWhatsAppPayload({
    sender: '081234567890',
    message: '/omzet',
  });
  assert.deepEqual(fonnte, { sender: '6281234567890', text: '/omzet' });

  const meta = extractIncomingWhatsAppPayload({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from: '6285712345678',
                  text: { body: '/stok busi' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.deepEqual(meta, { sender: '6285712345678', text: '/stok busi' });
});

test('executeBotCommand menghasilkan jawaban menu, omzet, cek stok, kritis, piutang, dan hutang dari data toko', async () => {
  const menu = await executeBotCommand('/menu');
  assert.match(menu, /\/omzet/);
  assert.match(menu, /\/stok/);

  const omzet = await executeBotCommand('/omzet');
  assert.match(omzet, /Ringkasan Omzet/);
  assert.match(omzet, /Hari Ini/);

  const stokEmpty = await executeBotCommand('/stok');
  assert.match(stokEmpty, /Ketik nama\/kode barang/);

  const stokHit = await executeBotCommand('/stok busi');
  assert.ok(stokHit.length > 10);

  const kritis = await executeBotCommand('/kritis');
  assert.ok(kritis.includes('Stok') || kritis.includes('aman'));

  const piutang = await executeBotCommand('/piutang');
  assert.ok(piutang.includes('Piutang') || piutang.includes('piutang'));

  const hutang = await executeBotCommand('/hutang');
  assert.ok(hutang.includes('Hutang') || hutang.includes('hutang'));
});
