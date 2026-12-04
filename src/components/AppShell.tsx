import {
  Drawer,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
} from '@mui/material';
import {
  Activity,
  BarChart3,
  Bot,
  Boxes,
  Building2,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Package,
  Receipt,
  Server,
  Shield,
  ShoppingCart,
  Sliders,
  Sun,
  Tag,
  Users,
  Warehouse,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { BarangCepatConfig, KodeModalConfig } from '../../shared/kodeModal.ts';
import type { BarangFieldsConfig } from '../../shared/barangCustomFields.ts';
import type { BarangKodeConfig } from '../../shared/barangKode.ts';
import { useGlobalShortcuts } from '../hooks/useGlobalShortcuts.ts';
import { apiFetch } from '../lib/api.ts';
import { useAppStore, type ThemeMode } from '../stores/useAppStore.ts';
import { BrandMark } from './BrandMark.tsx';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';

interface NavItem {
  label: string;
  to: string;
  icon: ReactNode;
  stage?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const onlineCount = useAppStore((s) => s.onlineCount);
  const setOnlineCount = useAppStore((s) => s.setOnlineCount);
  const themePreference = useAppStore((s) => s.themePreference);
  const setThemePreference = useAppStore((s) => s.setThemePreference);
  const setKodeModalConfig = useAppStore((s) => s.setKodeModalConfig);
  const setBarangCepatConfig = useAppStore((s) => s.setBarangCepatConfig);
  const setBarangFieldsConfig = useAppStore((s) => s.setBarangFieldsConfig);
  const setBarangKodeConfig = useAppStore((s) => s.setBarangKodeConfig);
  const setBranding = useAppStore((s) => s.setBranding);
  const clearSession = useAppStore((s) => s.clearSession);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  useGlobalShortcuts();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        title: 'Ringkasan',
        items: [{ label: 'Dashboard', to: '/', icon: <LayoutDashboard className="w-4 h-4" /> }],
      },
      {
        title: 'Input Cepat',
        items: [
          { label: 'Barang Cepat', to: '/barang-cepat', icon: <Zap className="w-4 h-4" /> },
        ],
      },
      {
        title: 'Master Data',
        items: [
          { label: 'Daftar Barang', to: '/master/barang', icon: <Package className="w-4 h-4" /> },
          { label: 'Pelanggan & Supplier', to: '/master/mitra', icon: <Users className="w-4 h-4" /> },
          { label: 'Gudang, Kategori & COA', to: '/master/referensi', icon: <Warehouse className="w-4 h-4" /> },
        ],
      },
      {
        title: 'Transaksi',
        items: [
          { label: 'Penjualan', to: '/transaksi/penjualan', icon: <ShoppingCart className="w-4 h-4" /> },
          { label: 'Pembelian', to: '/transaksi/pembelian', icon: <Receipt className="w-4 h-4" /> },
          { label: 'Stok Opname', to: '/transaksi/opname', icon: <ClipboardCheck className="w-4 h-4" /> },
          { label: 'Persediaan & Kas', to: '/transaksi/persediaan', icon: <Boxes className="w-4 h-4" /> },
        ],
      },
      {
        title: 'Laporan & Utilitas',
        items: [
          { label: 'Laporan Lengkap', to: '/laporan', icon: <BarChart3 className="w-4 h-4" /> },
          { label: 'Import, Export & Backup', to: '/utilitas', icon: <FileSpreadsheet className="w-4 h-4" /> },
        ],
      },
      {
        title: 'Pengaturan',
        items: [
          { label: 'Profil & Branding', to: '/pengaturan/umum', icon: <Building2 className="w-4 h-4" /> },
          { label: 'Templat Label Stiker', to: '/pengaturan/templat-label', icon: <Tag className="w-4 h-4" /> },
          { label: 'Bot Telegram & WhatsApp', to: '/pengaturan/integrasi-bot', icon: <Bot className="w-4 h-4" /> },
          { label: 'Pengguna & Hak Akses', to: '/pengaturan/pengguna', icon: <Shield className="w-4 h-4" /> },
          { label: 'Database PostgreSQL', to: '/pengaturan/database', icon: <Database className="w-4 h-4" /> },
          { label: 'Log Audit Aktivitas', to: '/pengaturan/audit', icon: <Activity className="w-4 h-4" /> },
          { label: 'Koneksi Server API', to: '/setup-koneksi', icon: <Server className="w-4 h-4" /> },
        ],
      },
    ],
    []
  );

  const currentPageTitle = useMemo(() => {
    for (const g of navGroups) {
      const found = g.items.find((i) => i.to === location.pathname);
      if (found) return found.label;
    }
    return 'Dashboard';
  }, [location.pathname, navGroups]);

  // Hydrate Kode Modal, Barang Cepat & Barang Custom Fields settings and presence heartbeat
  useEffect(() => {
    if (!user) return;
    let active = true;
    apiFetch<{
      printer_ukuran_kertas?: '58MM' | '80MM' | 'A5' | 'A4';
      printer_orientasi?: 'PORTRAIT' | 'LANDSCAPE';
      kode_modal_config?: KodeModalConfig;
      barang_cepat_config?: BarangCepatConfig;
      barang_fields_config?: BarangFieldsConfig;
      barang_kode_config?: BarangKodeConfig;
    }>('/api/settings/app')
      .then((res) => {
        if (!active) return;
        setBranding({
          printer_ukuran_kertas: res.printer_ukuran_kertas || '80MM',
          printer_orientasi: res.printer_orientasi === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT',
        });
        if (res.kode_modal_config) setKodeModalConfig(res.kode_modal_config);
        if (res.barang_cepat_config) setBarangCepatConfig(res.barang_cepat_config);
        if (res.barang_fields_config) setBarangFieldsConfig(res.barang_fields_config);
        if (res.barang_kode_config) setBarangKodeConfig(res.barang_kode_config);
      })
      .catch(() => undefined);

    const ping = async () => {
      try {
        const res = await apiFetch<{ count: number }>('/api/auth/presence/ping', { method: 'POST' });
        if (active) setOnlineCount(res.count);
      } catch {
        // ignore transient ping error
      }
    };
    ping();
    const timer = window.setInterval(ping, 45000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    user,
    setOnlineCount,
    setBranding,
    setKodeModalConfig,
    setBarangCepatConfig,
    setBarangFieldsConfig,
    setBarangKodeConfig,
  ]);

  const handleToggleTheme = async () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    const nextTheme: ThemeMode = isCurrentlyDark ? 'light' : 'dark';
    setThemePreference(nextTheme);
    try {
      await apiFetch('/api/auth/theme', {
        method: 'PATCH',
        body: JSON.stringify({ tema: nextTheme }),
      });
    } catch {
      // Theme still saved locally
    }
  };

  const handleLogout = async () => {
    setUserMenuAnchor(null);
    await apiFetch('/api/utilitas/backup/auto-exit', { method: 'POST' }).catch(() => undefined);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // proceed with local logout
    }
    clearSession();
    showSnackbar('Anda telah keluar dari aplikasi.', 'info');
    navigate('/login');
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#111827] border-r border-slate-200/80 dark:border-slate-800">
      <div className="h-16 px-5 flex items-center border-b border-slate-200/70 dark:border-slate-800 shrink-0">
        <Link to="/" onClick={() => setMobileOpen(false)} className="w-full">
          <BrandMark size="md" />
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navigasi utama">
        {navGroups.map((group) => (
          <div key={group.title}>
            <div className="px-3 mb-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-blue-50 text-[#1565C0] dark:bg-blue-950/70 dark:text-blue-300 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className={isActive ? 'text-[#1565C0] dark:text-blue-300' : 'text-slate-400 dark:text-slate-500'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.stage && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                        {item.stage}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200/70 dark:border-slate-800 shrink-0">
        <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {user?.nama_lengkap || user?.username}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
            <span>{user?.role}</span>
            <span aria-hidden="true">·</span>
            <span className="font-tabular">{onlineCount} online</span>
          </div>
        </div>
      </div>
    </div>
  );

  const mobileTabs = [
    { label: 'Dashboard', to: '/', icon: <LayoutDashboard className="w-5 h-5" /> },
    { label: 'Brg Cepat', to: '/barang-cepat', icon: <Zap className="w-5 h-5" /> },
    { label: 'Penjualan', to: '/transaksi/penjualan', icon: <ShoppingCart className="w-5 h-5" /> },
    { label: 'Pengaturan', to: '/pengaturan/umum', icon: <Sliders className="w-5 h-5" /> },
  ];

  const isDarkActive =
    themePreference === 'dark' ||
    (themePreference === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        slotProps={{ paper: { sx: { width: 280, border: 'none' } } }}
      >
        {renderSidebarContent()}
      </Drawer>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top App Bar */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 lg:px-8 bg-white/90 dark:bg-[#111827]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <IconButton
              onClick={() => setMobileOpen(true)}
              className="lg:!hidden"
              aria-label="Buka menu navigasi"
              sx={{ minWidth: 44, minHeight: 44 }}
            >
              <MenuIcon className="w-5 h-5" />
            </IconButton>
            <div className="min-w-0">
              <h1 className="text-base lg:text-lg font-bold font-display text-slate-900 dark:text-slate-100 truncate">
                {currentPageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              className="hidden sm:flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 px-2.5 py-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/80 whitespace-nowrap"
              title="Pengguna aktif terhubung ke server"
            >
              <Users className="w-3.5 h-3.5 text-[#1565C0] dark:text-blue-400" />
              <span className="font-tabular font-medium">Sedang online: {onlineCount} pengguna</span>
            </div>

            <Tooltip title={isDarkActive ? 'Ubah ke Mode Terang' : 'Ubah ke Mode Gelap'}>
              <IconButton
                onClick={handleToggleTheme}
                aria-label="Ubah tema terang atau gelap"
                sx={{ minWidth: 44, minHeight: 44 }}
              >
                {isDarkActive ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-slate-600" />}
              </IconButton>
            </Tooltip>

            <button
              type="button"
              onClick={(e) => setUserMenuAnchor(e.currentTarget)}
              className="flex items-center gap-2 px-2.5 py-1.5 min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <div className="w-8 h-8 rounded-lg bg-[#1565C0] text-white text-xs font-bold flex items-center justify-center uppercase">
                {(user?.nama_lengkap || user?.username || 'A').slice(0, 2)}
              </div>
              <span className="hidden md:inline text-sm font-medium text-slate-700 dark:text-slate-200 max-w-[140px] truncate">
                {user?.username}
              </span>
            </button>

            <Menu
              anchorEl={userMenuAnchor}
              open={Boolean(userMenuAnchor)}
              onClose={() => setUserMenuAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <MenuItem
                onClick={() => {
                  setUserMenuAnchor(null);
                  setPasswordModalOpen(true);
                }}
              >
                <ListItemIcon>
                  <KeyRound className="w-4 h-4" />
                </ListItemIcon>
                <ListItemText>Ganti Password</ListItemText>
              </MenuItem>
              <MenuItem onClick={handleLogout}>
                <ListItemIcon>
                  <LogOut className="w-4 h-4 text-red-600" />
                </ListItemIcon>
                <ListItemText sx={{ color: 'error.main' }}>Keluar</ListItemText>
              </MenuItem>
            </Menu>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi bawah seluler"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4"
      >
        {mobileTabs.map((tab) => {
          const active = location.pathname === tab.to;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={`flex flex-col items-center justify-center min-h-[48px] text-[11px] font-medium transition-colors ${
                active
                  ? 'text-[#1565C0] dark:text-blue-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {tab.icon}
              <span className="mt-0.5 truncate max-w-[76px]">{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Mandatory First-Login Password Change Modal */}
      {user?.must_change_password && <ChangePasswordModal open forced />}

      {/* Voluntary Password Change Modal */}
      <ChangePasswordModal
        open={passwordModalOpen}
        forced={false}
        onClose={() => setPasswordModalOpen(false)}
      />
    </div>
  );
}
