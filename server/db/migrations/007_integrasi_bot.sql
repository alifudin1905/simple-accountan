-- ============================================================================
-- MIGRATION 007: Integrasi Bot Telegram & WhatsApp
-- ============================================================================

ALTER TABLE sys_pengaturan
  ADD COLUMN IF NOT EXISTS integrasi_bot_config JSONB NOT NULL DEFAULT '{"telegram_enabled":false,"telegram_bot_token":"","telegram_allowed_chat_ids":[],"whatsapp_enabled":false,"whatsapp_provider":"FONNTE","whatsapp_api_token":"","whatsapp_sender_id":"","whatsapp_wablas_domain":"kudus.wablas.com","whatsapp_allowed_numbers":[],"whatsapp_webhook_secret":"","notify_on_sale":false,"notify_low_stock":true,"notify_daily_summary":false,"notify_daily_time":"21:00"}'::jsonb;
