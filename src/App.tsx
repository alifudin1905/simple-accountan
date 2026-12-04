import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.tsx';
import { GlobalSnackbar } from './components/GlobalSnackbar.tsx';
import { apiFetch } from './lib/api.ts';
import { AuditLogPage } from './pages/AuditLogPage.tsx';
import { BarangCepatPage } from './pages/BarangCepatPage.tsx';
import { BarangListPage } from './pages/BarangListPage.tsx';
import { BotIntegrationPage } from './pages/BotIntegrationPage.tsx';
import { ConnectTokenPage } from './pages/ConnectTokenPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { DatabaseSettingsPage } from './pages/DatabaseSettingsPage.tsx';
import { GeneralSettingsPage } from './pages/GeneralSettingsPage.tsx';
import { LabelTemplateSettingsPage } from './pages/LabelTemplateSettingsPage.tsx';
import { LaporanPage } from './pages/LaporanPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { MitraPage } from './pages/MitraPage.tsx';
import { PembelianPage } from './pages/PembelianPage.tsx';
import { PenjualanPage } from './pages/PenjualanPage.tsx';
import { PersediaanKasPage } from './pages/PersediaanKasPage.tsx';
import { ReferensiPage } from './pages/ReferensiPage.tsx';
import { SetupConnectionPage } from './pages/SetupConnectionPage.tsx';
import { StokOpnamePage } from './pages/StokOpnamePage.tsx';
import { UsersAccessPage } from './pages/UsersAccessPage.tsx';
import { UtilitasPage } from './pages/UtilitasPage.tsx';
import { useAppStore, type ThemeMode } from './stores/useAppStore.ts';
import { AppThemeProvider } from './theme/AppThemeProvider.tsx';

import type { DateRegionPreset } from '../shared/dateLocale.ts';

interface PublicBrandingResponse {
  nama_perusahaan: string;
  alamat: string;
  telepon: string;
  logo_data: string;
  tema_default: ThemeMode;
  date_region?: DateRegionPreset;
  dbMode: 'postgresql' | 'preview';
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const accessToken = useAppStore((s) => s.accessToken);
  const user = useAppStore((s) => s.user);
  if (!accessToken || !user) {
    return <Navigate to="/login" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function BrandingSync() {
  const serverUrl = useAppStore((s) => s.serverUrl);
  const branding = useAppStore((s) => s.branding);
  const setBranding = useAppStore((s) => s.setBranding);

  useEffect(() => {
    let active = true;
    async function fetchBranding() {
      try {
        const res = await apiFetch<PublicBrandingResponse>('/api/public/branding', { skipAuth: true });
        if (active) setBranding(res);
      } catch {
        // Ignore if server URL is temporarily unreachable
      }
    }
    fetchBranding();
    return () => {
      active = false;
    };
  }, [serverUrl, setBranding]);

  useEffect(() => {
    const appName = branding.nama_perusahaan || 'TOKO';
    document.title = `${appName} — Sistem Akuntansi & Inventori`;
  }, [branding.nama_perusahaan]);

  return null;
}

function isDesktopOrNativeClient(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    tokoDesktop?: { isElectron?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return (
    window.location.protocol === 'file:' ||
    window.location.protocol === 'capacitor:' ||
    Boolean(win.tokoDesktop?.isElectron) ||
    Boolean(win.Capacitor?.isNativePlatform?.())
  );
}

export default function App() {
  const RouterWrapper = isDesktopOrNativeClient() ? HashRouter : BrowserRouter;

  return (
    <AppThemeProvider>
      <RouterWrapper>
        <BrandingSync />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup-koneksi" element={<SetupConnectionPage />} />
          <Route path="/connect" element={<ConnectTokenPage />} />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/umum"
            element={
              <ProtectedRoute>
                <GeneralSettingsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/templat-label"
            element={
              <ProtectedRoute>
                <LabelTemplateSettingsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/integrasi-bot"
            element={
              <ProtectedRoute>
                <BotIntegrationPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/database"
            element={
              <ProtectedRoute>
                <DatabaseSettingsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/audit"
            element={
              <ProtectedRoute>
                <AuditLogPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/pengaturan/pengguna"
            element={
              <ProtectedRoute>
                <UsersAccessPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/barang-cepat"
            element={
              <ProtectedRoute>
                <BarangCepatPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/master/barang"
            element={
              <ProtectedRoute>
                <BarangListPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/master/mitra"
            element={
              <ProtectedRoute>
                <MitraPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/master/referensi"
            element={
              <ProtectedRoute>
                <ReferensiPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/transaksi/penjualan"
            element={
              <ProtectedRoute>
                <PenjualanPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/transaksi/pembelian"
            element={
              <ProtectedRoute>
                <PembelianPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/transaksi/opname"
            element={
              <ProtectedRoute>
                <StokOpnamePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/transaksi/persediaan"
            element={
              <ProtectedRoute>
                <PersediaanKasPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/laporan"
            element={
              <ProtectedRoute>
                <LaporanPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/utilitas"
            element={
              <ProtectedRoute>
                <UtilitasPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <GlobalSnackbar />
      </RouterWrapper>
    </AppThemeProvider>
  );
}
