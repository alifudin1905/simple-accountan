import {
  Alert,
  Button,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Skeleton,
  Switch,
  TextField,
} from '@mui/material';
import {
  BellRing,
  Bot,
  CheckCircle2,
  Copy,
  KeyRound,
  MessageSquare,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BotIntegrationPublicView, WhatsAppProvider } from '../../shared/botIntegration.ts';
import { apiFetch } from '../lib/api.ts';
import { useAppStore } from '../stores/useAppStore.ts';

interface TelegramRuntimeStatus {
  enabled: boolean;
  polling: boolean;
  botUsername: string | null;
  lastPollAt: string | null;
  lastError: string | null;
}

interface BotConfigApiResponse {
  config: BotIntegrationPublicView;
  telegramStatus: TelegramRuntimeStatus;
  generatedWebhookSecret?: string;
}

const QUICK_COMMANDS = ['/menu', '/omzet', '/kritis', '/piutang', '/hutang', '/info'];

export function BotIntegrationPage() {
  const user = useAppStore((s) => s.user);
  const serverUrl = useAppStore((s) => s.serverUrl);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const [publicView, setPublicView] = useState<BotIntegrationPublicView | null>(null);
  const [telegramStatus, setTelegramStatus] = useState<TelegramRuntimeStatus | null>(null);

  // Editable form state
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [telegramTokenInput, setTelegramTokenInput] = useState('');
  const [clearTelegramToken, setClearTelegramToken] = useState(false);
  const [telegramChatIdsText, setTelegramChatIdsText] = useState('');
  const [testChatId, setTestChatId] = useState('');

  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [whatsappProvider, setWhatsappProvider] = useState<WhatsAppProvider>('FONNTE');
  const [whatsappTokenInput, setWhatsappTokenInput] = useState('');
  const [clearWhatsappToken, setClearWhatsappToken] = useState(false);
  const [whatsappSenderId, setWhatsappSenderId] = useState('');
  const [whatsappWablasDomain, setWhatsappWablasDomain] = useState('kudus.wablas.com');
  const [whatsappNumbersText, setWhatsappNumbersText] = useState('');
  const [whatsappWebhookSecretInput, setWhatsappWebhookSecretInput] = useState('');
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState('');
  const [testWaNumber, setTestWaNumber] = useState('');

  const [notifyOnSale, setNotifyOnSale] = useState(false);
  const [notifyLowStock, setNotifyLowStock] = useState(true);
  const [notifyDailySummary, setNotifyDailySummary] = useState(false);
  const [notifyDailyTime, setNotifyDailyTime] = useState('21:00');

  // Simulator state
  const [simCommand, setSimCommand] = useState('/omzet');
  const [simReply, setSimReply] = useState('');

  const applyServerState = useCallback((res: BotConfigApiResponse) => {
    const cfg = res.config;
    setPublicView(cfg);
    setTelegramStatus(res.telegramStatus);
    setTelegramEnabled(cfg.telegram_enabled);
    setTelegramChatIdsText(cfg.telegram_allowed_chat_ids.join(', '));
    setTelegramTokenInput('');
    setClearTelegramToken(false);

    setWhatsappEnabled(cfg.whatsapp_enabled);
    setWhatsappProvider(cfg.whatsapp_provider);
    setWhatsappSenderId(cfg.whatsapp_sender_id);
    setWhatsappWablasDomain(cfg.whatsapp_wablas_domain || 'kudus.wablas.com');
    setWhatsappNumbersText(cfg.whatsapp_allowed_numbers.join(', '));
    setWhatsappTokenInput('');
    setClearWhatsappToken(false);
    setWhatsappWebhookSecretInput('');
    if (res.generatedWebhookSecret) {
      setRevealedWebhookSecret(res.generatedWebhookSecret);
    }

    setNotifyOnSale(cfg.notify_on_sale);
    setNotifyLowStock(cfg.notify_low_stock);
    setNotifyDailySummary(cfg.notify_daily_summary);
    setNotifyDailyTime(cfg.notify_daily_time || '21:00');
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<BotConfigApiResponse>('/api/integrations/config');
      applyServerState(res);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal memuat pengaturan bot.', 'error');
    } finally {
      setLoading(false);
    }
  }, [applyServerState, showSnackbar]);

  useEffect(() => {
    if (user?.is_superadmin) {
      loadConfig();
    } else {
      setLoading(false);
    }
  }, [loadConfig, user?.is_superadmin]);

  const webhookUrl = useMemo(() => {
    const base =
      (serverUrl && serverUrl.trim()) ||
      (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
    return `${base.replace(/\/+$/, '')}/api/integrations/whatsapp/webhook`;
  }, [serverUrl]);

  const handleSave = async (regenerateSecret = false) => {
    setSaving(true);
    try {
      const res = await apiFetch<BotConfigApiResponse>('/api/integrations/config', {
        method: 'PUT',
        body: JSON.stringify({
          telegram_enabled: telegramEnabled,
          telegram_bot_token: telegramTokenInput.trim() || undefined,
          clear_telegram_token: clearTelegramToken,
          telegram_allowed_chat_ids: telegramChatIdsText,
          whatsapp_enabled: whatsappEnabled,
          whatsapp_provider: whatsappProvider,
          whatsapp_api_token: whatsappTokenInput.trim() || undefined,
          clear_whatsapp_token: clearWhatsappToken,
          whatsapp_sender_id: whatsappSenderId.trim(),
          whatsapp_wablas_domain: whatsappWablasDomain.trim() || 'kudus.wablas.com',
          whatsapp_allowed_numbers: whatsappNumbersText,
          whatsapp_webhook_secret: whatsappWebhookSecretInput.trim() || undefined,
          regenerate_whatsapp_webhook_secret: regenerateSecret,
          notify_on_sale: notifyOnSale,
          notify_low_stock: notifyLowStock,
          notify_daily_summary: notifyDailySummary,
          notify_daily_time: notifyDailyTime,
        }),
      });
      applyServerState(res);
      showSnackbar('Pengaturan Bot Telegram & WhatsApp berhasil disimpan.', 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan bot.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/integrations/telegram/test', {
        method: 'POST',
        body: JSON.stringify({ chat_id: testChatId.trim() || undefined }),
      });
      showSnackbar(res.message, 'success');
      await loadConfig();
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengetes Bot Telegram.', 'error');
    } finally {
      setTestingTg(false);
    }
  };

  const handleTestWhatsApp = async () => {
    setTestingWa(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/integrations/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({ number: testWaNumber.trim() || undefined }),
      });
      showSnackbar(res.message, 'success');
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengetes integrasi WhatsApp.', 'error');
    } finally {
      setTestingWa(false);
    }
  };

  const handleBroadcastRecap = async () => {
    setBroadcasting(true);
    try {
      const res = await apiFetch<{ totalSent: number }>('/api/integrations/broadcast-recap', {
        method: 'POST',
      });
      if (res.totalSent === 0) {
        showSnackbar('Tidak ada kanal aktif atau nomor/chat penerima belum diisi.', 'warning');
      } else {
        showSnackbar(`Rekap omzet berhasil dikirim ke ${res.totalSent} penerima.`, 'success');
      }
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal mengirim rekap omzet.', 'error');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleSimulate = async (cmdOverride?: string) => {
    const cmd = (cmdOverride ?? simCommand).trim() || '/menu';
    setSimCommand(cmd);
    setSimulating(true);
    try {
      const res = await apiFetch<{ command: string; reply: string }>('/api/integrations/simulate', {
        method: 'POST',
        body: JSON.stringify({ command: cmd }),
      });
      setSimReply(res.reply);
    } catch (err) {
      showSnackbar(err instanceof Error ? err.message : 'Gagal menjalankan simulasi perintah.', 'error');
    } finally {
      setSimulating(false);
    }
  };

  const handleCopyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showSnackbar(`${label} disalin ke clipboard.`, 'success');
    } catch {
      showSnackbar('Gagal menyalin ke clipboard.', 'error');
    }
  };

  if (!user?.is_superadmin) {
    return (
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Akses Terbatas Superadmin
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Hanya akun Superadmin yang dapat mengatur token Bot Telegram dan integrasi WhatsApp toko.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton variant="rounded" height={180} />
        <Skeleton variant="rounded" height={260} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1565C0] dark:text-blue-400 flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                Bot Telegram & Integrasi WhatsApp
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Pantau omzet, cek stok barang, piutang, dan terima notifikasi otomatis langsung dari HP — siap dijalankan di komputer toko mana saja.
              </p>
            </div>
          </div>
        </div>
        <Button
          variant="contained"
          startIcon={<Save className="w-4 h-4" />}
          onClick={() => handleSave(false)}
          disabled={saving}
          sx={{ minHeight: 42, px: 2.5, whiteSpace: 'nowrap', flexShrink: 0 }}
        >
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </Button>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Card 1: Telegram Bot (Local-friendly Long Polling) */}
        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Bot Telegram (Long Polling)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Jalan langsung dari PC lokal/WiFi toko tanpa perlu domain atau port forwarding.
                </p>
              </div>
            </div>
            <FormControlLabel
              control={
                <Switch
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                />
              }
              label={telegramEnabled ? 'Aktif' : 'Nonaktif'}
              sx={{ mr: 0 }}
            />
          </div>

          {telegramStatus && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Status Koneksi Bot:
                </span>
                {telegramStatus.polling ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Aktif {telegramStatus.botUsername ? `(${telegramStatus.botUsername})` : ''}
                  </span>
                ) : telegramStatus.enabled ? (
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    Menunggu token / koneksi internet
                  </span>
                ) : (
                  <span className="text-slate-500">Berhenti (Nonaktif)</span>
                )}
              </div>
              {telegramStatus.lastError && (
                <p className="text-red-600 dark:text-red-400 break-words">
                  Catatan terakhir: {telegramStatus.lastError}
                </p>
              )}
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Token Bot Telegram (@BotFather)
              </span>
              {publicView?.has_telegram_token && !clearTelegramToken && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    Tersimpan ({publicView.telegram_token_masked})
                    {publicView.telegram_token_source === 'env' ? ' · dari .env' : ''}
                  </span>
                  {publicView.telegram_token_source === 'db' && (
                    <Button
                      size="small"
                      color="error"
                      onClick={() => setClearTelegramToken(true)}
                      startIcon={<Trash2 className="w-3.5 h-3.5" />}
                    >
                      Hapus
                    </Button>
                  )}
                </div>
              )}
            </div>

            {clearTelegramToken ? (
              <Alert
                severity="warning"
                action={
                  <Button size="small" onClick={() => setClearTelegramToken(false)}>
                    Batal
                  </Button>
                }
              >
                Token Telegram akan dihapus saat Anda klik <strong>Simpan Pengaturan</strong>.
              </Alert>
            ) : (
              <TextField
                fullWidth
                size="small"
                type="password"
                label={publicView?.has_telegram_token ? 'Ganti Token Bot (opsional)' : 'Masukkan Token Bot Telegram'}
                placeholder={
                  publicView?.has_telegram_token
                    ? 'Sudah tersimpan di server — kosongkan jika tidak diubah'
                    : 'Contoh: 7123456789:AAHxxxxxxxxxxxxxxxxxxxx'
                }
                value={telegramTokenInput}
                onChange={(e) => setTelegramTokenInput(e.target.value)}
                autoComplete="new-password"
              />
            )}

            <TextField
              fullWidth
              size="small"
              label="Daftar Chat ID Diizinkan (pisahkan dengan koma)"
              placeholder="Contoh: 123456789, 987654321"
              value={telegramChatIdsText}
              onChange={(e) => setTelegramChatIdsText(e.target.value)}
              helperText="Hanya Chat ID ini yang boleh bertanya omzet/stok ke bot. Kirim perintah /id ke bot Anda di Telegram untuk melihat Chat ID Anda."
            />
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <TextField
                size="small"
                label="Tes ke Chat ID (opsional)"
                placeholder="Kosongkan = kirim ke semua Chat ID terdaftar"
                value={testChatId}
                onChange={(e) => setTestChatId(e.target.value)}
                sx={{ flex: 1 }}
              />
              <Button
                variant="outlined"
                onClick={handleTestTelegram}
                disabled={testingTg}
                startIcon={<Send className="w-4 h-4" />}
                sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
              >
                {testingTg ? 'Mengirim...' : 'Tes Kirim Telegram'}
              </Button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cara cepat: Buka Telegram → cari <strong>@BotFather</strong> → ketik <code>/newbot</code> → salin Token → tempel di atas → simpan, lalu kirim <code>/id</code> ke bot Anda.
            </p>
          </div>
        </section>

        {/* Card 2: WhatsApp Integration */}
        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Integrasi Bot WhatsApp
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ringan & portabel di semua PC Windows/Linux (tanpa perlu install browser Chrome berat).
                </p>
              </div>
            </div>
            <FormControlLabel
              control={
                <Switch
                  checked={whatsappEnabled}
                  onChange={(e) => setWhatsappEnabled(e.target.checked)}
                />
              }
              label={whatsappEnabled ? 'Aktif' : 'Nonaktif'}
              sx={{ mr: 0 }}
            />
          </div>

          <div className="space-y-3">
            <FormControl fullWidth size="small">
              <InputLabel>Provider WhatsApp Gateway</InputLabel>
              <Select
                label="Provider WhatsApp Gateway"
                value={whatsappProvider}
                onChange={(e) => setWhatsappProvider(e.target.value as WhatsAppProvider)}
              >
                <MenuItem value="FONNTE">Fonnte (Paling Mudah untuk UMKM Indonesia)</MenuItem>
                <MenuItem value="WABLAS">Wablas</MenuItem>
                <MenuItem value="META_CLOUD">Meta WhatsApp Cloud API Resmi</MenuItem>
              </Select>
            </FormControl>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                API Token WhatsApp
              </span>
              {publicView?.has_whatsapp_token && !clearWhatsappToken && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    Tersimpan ({publicView.whatsapp_token_masked})
                    {publicView.whatsapp_token_source === 'env' ? ' · dari .env' : ''}
                  </span>
                  {publicView.whatsapp_token_source === 'db' && (
                    <Button
                      size="small"
                      color="error"
                      onClick={() => setClearWhatsappToken(true)}
                      startIcon={<Trash2 className="w-3.5 h-3.5" />}
                    >
                      Hapus
                    </Button>
                  )}
                </div>
              )}
            </div>

            {clearWhatsappToken ? (
              <Alert
                severity="warning"
                action={
                  <Button size="small" onClick={() => setClearWhatsappToken(false)}>
                    Batal
                  </Button>
                }
              >
                API Token WhatsApp akan dihapus saat Anda klik <strong>Simpan Pengaturan</strong>.
              </Alert>
            ) : (
              <TextField
                fullWidth
                size="small"
                type="password"
                label={publicView?.has_whatsapp_token ? 'Ganti API Token (opsional)' : 'Masukkan API Token Provider'}
                placeholder={
                  publicView?.has_whatsapp_token
                    ? 'Sudah tersimpan di server — kosongkan jika tidak diubah'
                    : 'Tempel Token dari dashboard Fonnte / Wablas / Meta'
                }
                value={whatsappTokenInput}
                onChange={(e) => setWhatsappTokenInput(e.target.value)}
                autoComplete="new-password"
              />
            )}

            {whatsappProvider === 'WABLAS' && (
              <TextField
                fullWidth
                size="small"
                label="Domain Server Wablas"
                placeholder="kudus.wablas.com"
                value={whatsappWablasDomain}
                onChange={(e) => setWhatsappWablasDomain(e.target.value)}
                helperText="Harus domain resmi berakhiran .wablas.com (contoh: kudus.wablas.com / pati.wablas.com)."
              />
            )}

            {whatsappProvider === 'META_CLOUD' && (
              <TextField
                fullWidth
                size="small"
                label="Meta Phone Number ID"
                placeholder="Contoh: 109876543210987"
                value={whatsappSenderId}
                onChange={(e) => setWhatsappSenderId(e.target.value)}
                helperText="Ambil Phone Number ID (berupa angka) dari Meta for Developers → WhatsApp → API Setup."
              />
            )}

            <TextField
              fullWidth
              size="small"
              label="Nomor WhatsApp Admin/Owner Diizinkan (pisahkan koma)"
              placeholder="Contoh: 081234567890, 628198765432"
              value={whatsappNumbersText}
              onChange={(e) => setWhatsappNumbersText(e.target.value)}
              helperText="Nomor penerima notifikasi dan nomor yang diizinkan mengirim perintah via webhook."
            />
          </div>

          {/* Webhook config box */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Webhook Balas Otomatis (Opsional — untuk server ber-URL publik/tunnel)
              </span>
              <Button
                size="small"
                variant="text"
                onClick={() => handleSave(true)}
                disabled={saving}
                startIcon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Buat Secret Baru
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <TextField
                fullWidth
                size="small"
                label="Alamat Webhook"
                value={webhookUrl}
                slotProps={{ input: { readOnly: true } }}
              />
              <Button
                variant="outlined"
                size="small"
                onClick={() => handleCopyText(webhookUrl, 'Alamat Webhook')}
                sx={{ minHeight: 40, minWidth: 44 }}
                aria-label="Salin URL Webhook"
              >
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            {revealedWebhookSecret ? (
              <Alert
                severity="info"
                action={
                  <Button
                    size="small"
                    onClick={() => handleCopyText(revealedWebhookSecret, 'Webhook Secret')}
                  >
                    Salin
                  </Button>
                }
              >
                Secret baru: <code className="font-bold">{revealedWebhookSecret}</code> — gunakan di header{' '}
                <code>X-Webhook-Secret</code> atau parameter <code>?secret=...</code>
              </Alert>
            ) : (
              <TextField
                fullWidth
                size="small"
                type="password"
                label="Ubah Webhook Secret (opsional)"
                placeholder={
                  publicView?.has_whatsapp_webhook_secret
                    ? `Sudah aktif (${publicView.whatsapp_webhook_secret_masked})`
                    : 'Otomatis dibuat saat WhatsApp diaktifkan'
                }
                value={whatsappWebhookSecretInput}
                onChange={(e) => setWhatsappWebhookSecretInput(e.target.value)}
              />
            )}
          </div>

          <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
            <TextField
              size="small"
              label="Tes ke Nomor WA (opsional)"
              placeholder="Contoh: 081234567890"
              value={testWaNumber}
              onChange={(e) => setTestWaNumber(e.target.value)}
              sx={{ flex: 1 }}
            />
            <Button
              variant="outlined"
              color="success"
              onClick={handleTestWhatsApp}
              disabled={testingWa}
              startIcon={<MessageSquare className="w-4 h-4" />}
              sx={{ minHeight: 40, whiteSpace: 'nowrap' }}
            >
              {testingWa ? 'Mengirim...' : 'Tes Kirim WhatsApp'}
            </Button>
          </div>
        </section>
      </div>

      {/* Bottom 2-column grid: Automated Notifications & Command Simulator */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Card 3: Automated Alerts */}
        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Notifikasi & Laporan Otomatis
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dikirim otomatis ke semua kanal aktif (Telegram dan/atau WhatsApp).
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Notifikasi Setiap Penjualan Baru
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Kirim info nomor faktur & total setiap kali kasir menyimpan penjualan.
                </div>
              </div>
              <Switch checked={notifyOnSale} onChange={(e) => setNotifyOnSale(e.target.checked)} />
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Peringatan Stok Menipis / Habis
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Beri tahu otomatis bila penjualan membuat stok barang menyentuh batas minimum.
                </div>
              </div>
              <Switch checked={notifyLowStock} onChange={(e) => setNotifyLowStock(e.target.checked)} />
            </div>

            <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Rekap Omzet Harian Otomatis
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Kirim ringkasan omzet, laba kotor, stok, dan piutang setiap hari pada jam tertentu.
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <TextField
                  type="time"
                  size="small"
                  label="Jam Kirim"
                  value={notifyDailyTime}
                  onChange={(e) => setNotifyDailyTime(e.target.value)}
                  disabled={!notifyDailySummary}
                  sx={{ width: 130 }}
                />
                <Switch
                  checked={notifyDailySummary}
                  onChange={(e) => setNotifyDailySummary(e.target.checked)}
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 dark:border-slate-800">
            <Button
              variant="outlined"
              onClick={handleBroadcastRecap}
              disabled={broadcasting}
              startIcon={<Send className="w-4 h-4" />}
            >
              {broadcasting ? 'Mengirim...' : 'Kirim Rekap Omzet Sekarang'}
            </Button>
            <Button
              variant="contained"
              onClick={() => handleSave(false)}
              disabled={saving}
              startIcon={<Save className="w-4 h-4" />}
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </Button>
          </div>
        </section>

        {/* Card 4: Offline Command Simulator */}
        <section className="bg-white dark:bg-[#111827] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Uji Perintah Bot (Simulator Langsung)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Coba respon bot menggunakan data toko Anda saat ini tanpa perlu menunggu token.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_COMMANDS.map((cmd) => (
              <Button
                key={cmd}
                size="small"
                variant={simCommand === cmd ? 'contained' : 'outlined'}
                onClick={() => handleSimulate(cmd)}
                disabled={simulating}
                sx={{ textTransform: 'none', minHeight: 34 }}
              >
                {cmd}
              </Button>
            ))}
          </div>

          <div className="flex gap-2">
            <TextField
              fullWidth
              size="small"
              label="Ketik perintah (misal: /stok busi)"
              value={simCommand}
              onChange={(e) => setSimCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSimulate();
                }
              }}
            />
            <Button
              variant="contained"
              onClick={() => handleSimulate()}
              disabled={simulating}
              startIcon={<Play className="w-4 h-4" />}
              sx={{ whiteSpace: 'nowrap' }}
            >
              {simulating ? 'Memuat...' : 'Jalankan'}
            </Button>
          </div>

          <pre className="rounded-xl bg-slate-950 text-slate-100 p-4 text-xs sm:text-sm font-mono whitespace-pre-wrap min-h-[170px] max-h-[300px] overflow-y-auto border border-slate-800">
            {simReply || 'Klik salah satu perintah di atas atau ketik /stok <nama barang> lalu tekan Jalankan untuk melihat pratinjau balasan bot.'}
          </pre>
        </section>
      </div>
    </div>
  );
}
