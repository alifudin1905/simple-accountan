const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

let mainWindow = null;

function createMenu() {
  const navigateToHash = (hashRoute) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents
      .executeJavaScript(`window.location.hash = ${JSON.stringify(hashRoute)};`)
      .catch(() => undefined);
  };

  const template = [
    {
      label: 'Aplikasi',
      submenu: [
        {
          label: 'Setup Koneksi Server',
          accelerator: 'CmdOrCtrl+Shift+K',
          click: () => navigateToHash('#/setup-koneksi'),
        },
        {
          label: 'Kembali ke Dashboard',
          click: () => navigateToHash('#/'),
        },
        { type: 'separator' },
        {
          label: 'Muat Ulang',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow && mainWindow.reload(),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Keluar' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo', label: 'Urungkan' },
        { role: 'redo', label: 'Ulangi' },
        { type: 'separator' },
        { role: 'cut', label: 'Potong' },
        { role: 'copy', label: 'Salin' },
        { role: 'paste', label: 'Tempel' },
        { role: 'selectAll', label: 'Pilih Semua' },
      ],
    },
    {
      label: 'Tampilan',
      submenu: [
        { role: 'resetZoom', label: 'Zoom Normal' },
        { role: 'zoomIn', label: 'Perbesar' },
        { role: 'zoomOut', label: 'Perkecil' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Layar Penuh' },
        { role: 'toggleDevTools', label: 'Developer Tools' },
      ],
    },
    {
      label: 'Bantuan',
      submenu: [
        {
          label: 'Tentang TOKO Akuntansi',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Tentang TOKO Akuntansi',
              message: 'TOKO — Sistem Akuntansi & Inventori',
              detail: `Versi Aplikasi: ${app.getVersion()}\nElectron: ${process.versions.electron}\nGunakan menu Aplikasi -> Setup Koneksi Server untuk mengatur alamat server PostgreSQL pusat.`,
            });
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'TOKO — Sistem Akuntansi & Inventori',
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
    if (process.env.ELECTRON_OPEN_DEVTOOLS === 'true') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    const distHtml = path.join(__dirname, '..', 'dist', 'index.html');
    if (fs.existsSync(distHtml)) {
      mainWindow.loadFile(distHtml);
    } else {
      mainWindow.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            '<body style="font-family:sans-serif;padding:40px;background:#0f172a;color:#f8fafc;">' +
              '<h2>Build frontend belum ditemukan</h2>' +
              '<p>Jalankan <code>npm run build:electron</code> terlebih dahulu sebelum menjalankan Electron.</p>' +
              '</body>'
          )
      );
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ipcMain.handle('toko:get-printers', async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return [];
      try {
        const printers = await mainWindow.webContents.getPrintersAsync();
        return printers.map((p) => ({
          name: String(p.name || ''),
          displayName: String(p.displayName || p.name || ''),
          description: String(p.description || ''),
          status: Number(p.status || 0),
          isDefault: Boolean(p.isDefault),
        }));
      } catch {
        return [];
      }
    });

    ipcMain.handle('toko:print', async (_event, rawOptions) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { ok: false, error: 'Jendela aplikasi tidak tersedia.' };
      }
      const opts = rawOptions && typeof rawOptions === 'object' ? rawOptions : {};
      const deviceName = typeof opts.deviceName === 'string' ? opts.deviceName.trim().slice(0, 200) : '';
      const landscape = Boolean(opts.landscape);
      const silent = Boolean(opts.silent && deviceName);

      return new Promise((resolve) => {
        const printOptions = {
          silent,
          printBackground: true,
          landscape,
        };
        if (deviceName) {
          printOptions.deviceName = deviceName;
        }
        mainWindow.webContents.print(printOptions, (success, failureReason) => {
          resolve({
            ok: Boolean(success),
            error: success ? undefined : String(failureReason || 'Cetak dibatalkan.'),
          });
        });
      });
    });

    createMenu();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
