import { createTheme, CssBaseline, ThemeProvider } from '@mui/material';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAppStore } from '../stores/useAppStore.ts';

function useSystemDark(): boolean {
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setIsDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isDark;
}

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const themePreference = useAppStore((s) => s.themePreference);
  const systemDark = useSystemDark();

  const resolvedMode: 'light' | 'dark' =
    themePreference === 'system' ? (systemDark ? 'dark' : 'light') : themePreference;

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedMode]);

  const muiTheme = useMemo(
    () =>
      createTheme({
        palette: {
          mode: resolvedMode,
          primary: {
            main: resolvedMode === 'dark' ? '#42A5F5' : '#1565C0',
            light: '#90CAF9',
            dark: '#0D47A1',
            contrastText: resolvedMode === 'dark' ? '#0B1120' : '#FFFFFF',
          },
          secondary: {
            main: resolvedMode === 'dark' ? '#90CAF9' : '#1976D2',
            light: '#BBDEFB',
            dark: '#1565C0',
          },
          background: {
            default: resolvedMode === 'dark' ? '#0B1120' : '#F4F7FB',
            paper: resolvedMode === 'dark' ? '#111827' : '#FFFFFF',
          },
          text: {
            primary: resolvedMode === 'dark' ? '#F1F5F9' : '#0F172A',
            secondary: resolvedMode === 'dark' ? '#94A3B8' : '#475569',
          },
          divider: resolvedMode === 'dark' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)',
        },
        shape: {
          borderRadius: 12,
        },
        typography: {
          fontFamily: "'DM Sans', system-ui, sans-serif",
          h1: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700 },
          h2: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700 },
          h3: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 700 },
          h4: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600 },
          h5: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600 },
          h6: { fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", fontWeight: 600 },
          button: { textTransform: 'none', fontWeight: 600 },
        },
        components: {
          MuiButton: {
            styleOverrides: {
              root: {
                borderRadius: 10,
                minHeight: 40,
                boxShadow: 'none',
                '&:hover': {
                  boxShadow: 'none',
                },
              },
            },
          },
          MuiPaper: {
            styleOverrides: {
              root: {
                backgroundImage: 'none',
              },
            },
          },
          MuiOutlinedInput: {
            styleOverrides: {
              root: {
                borderRadius: 10,
              },
            },
          },
        },
      }),
    [resolvedMode]
  );

  return (
    <ThemeProvider theme={muiTheme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}
