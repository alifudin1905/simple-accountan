export type PrinterPaperSize = '58MM' | '80MM' | 'A5' | 'A4';
export type PrinterOrientation = 'PORTRAIT' | 'LANDSCAPE';

export interface DetectedPrinterInfo {
  name: string;
  displayName: string;
  description: string;
  status: number;
  isDefault: boolean;
}

interface TokoDesktopBridge {
  isElectron?: boolean;
  platform?: string;
  getPrinters?: () => Promise<DetectedPrinterInfo[]>;
  printDocument?: (options: {
    deviceName?: string;
    landscape?: boolean;
    silent?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
}

function getTokoDesktopBridge(): TokoDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { tokoDesktop?: TokoDesktopBridge };
  return win.tokoDesktop || null;
}

export function isDesktopPrinterSupported(): boolean {
  const bridge = getTokoDesktopBridge();
  return Boolean(bridge?.isElectron && typeof bridge.getPrinters === 'function');
}

export async function listDetectedPrinters(): Promise<DetectedPrinterInfo[]> {
  const bridge = getTokoDesktopBridge();
  if (!bridge?.getPrinters) return [];
  try {
    const list = await bridge.getPrinters();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Mengatur aturan CSS @page secara dinamis agar browser/OS Print Preview
 * otomatis memakai ukuran kertas & orientasi Portrait/Landscape yang dipilih.
 */
export function injectPrintPageStyle(
  paper: PrinterPaperSize,
  orientation: PrinterOrientation
): void {
  if (typeof document === 'undefined') return;
  const id = 'toko-dynamic-print-style';
  let styleEl = document.getElementById(id) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = id;
    document.head.appendChild(styleEl);
  }

  const orientCss = orientation === 'LANDSCAPE' ? 'landscape' : 'portrait';
  let pageRule = '@page { size: A4 portrait; margin: 10mm; }';

  if (paper === '58MM') {
    pageRule = '@page { size: 58mm auto; margin: 3mm; }';
  } else if (paper === '80MM') {
    pageRule = '@page { size: 80mm auto; margin: 4mm; }';
  } else if (paper === 'A5') {
    pageRule = `@page { size: A5 ${orientCss}; margin: 8mm; }`;
  } else {
    pageRule = `@page { size: A4 ${orientCss}; margin: 10mm; }`;
  }

  styleEl.textContent = `@media print { ${pageRule} }`;
}

export async function triggerSmartPrint(options: {
  paper: PrinterPaperSize;
  orientation: PrinterOrientation;
  deviceName?: string;
  silent?: boolean;
}): Promise<{ ok: boolean; mode: 'electron' | 'browser'; error?: string }> {
  injectPrintPageStyle(options.paper, options.orientation);

  const bridge = getTokoDesktopBridge();
  const isSheetPaper = options.paper === 'A4' || options.paper === 'A5';
  const landscape = isSheetPaper && options.orientation === 'LANDSCAPE';

  if (bridge?.isElectron && typeof bridge.printDocument === 'function') {
    try {
      const result = await bridge.printDocument({
        deviceName: options.deviceName?.trim() || undefined,
        landscape,
        silent: Boolean(options.silent && options.deviceName?.trim()),
      });
      return { ok: Boolean(result?.ok), mode: 'electron', error: result?.error };
    } catch (err) {
      return {
        ok: false,
        mode: 'electron',
        error: err instanceof Error ? err.message : 'Gagal mencetak lewat aplikasi desktop.',
      };
    }
  }

  window.print();
  return { ok: true, mode: 'browser' };
}

export async function triggerCustomSheetPrint(options: {
  widthMm: number;
  heightMm: number;
  bodyClassName: string;
  deviceName?: string;
  silent?: boolean;
}): Promise<{ ok: boolean; mode: 'electron' | 'browser'; error?: string }> {
  if (typeof document !== 'undefined') {
    const id = 'toko-dynamic-print-style';
    let styleEl = document.getElementById(id) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = id;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: ${options.widthMm}mm ${options.heightMm}mm; margin: 0; } }`;
    document.body.classList.add(options.bodyClassName);

    const cleanup = () => {
      document.body.classList.remove(options.bodyClassName);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(cleanup, 15000);
  }

  const bridge = getTokoDesktopBridge();
  if (bridge?.isElectron && typeof bridge.printDocument === 'function') {
    try {
      const result = await bridge.printDocument({
        deviceName: options.deviceName?.trim() || undefined,
        landscape: false,
        silent: Boolean(options.silent && options.deviceName?.trim()),
      });
      return { ok: Boolean(result?.ok), mode: 'electron', error: result?.error };
    } catch (err) {
      return {
        ok: false,
        mode: 'electron',
        error: err instanceof Error ? err.message : 'Gagal mencetak label lewat aplikasi desktop.',
      };
    }
  }

  window.print();
  return { ok: true, mode: 'browser' };
}
