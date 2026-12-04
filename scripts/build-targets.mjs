import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const ROOT = process.cwd();
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function hasPkg(pkgName) {
  return fs.existsSync(path.join(ROOT, 'node_modules', ...pkgName.split('/')));
}

function runSync(cmd, args, extraEnv = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

function ensureElectronPackages() {
  const missing = ['electron', 'electron-builder'].filter((p) => !hasPkg(p));
  if (missing.length > 0) {
    console.log(`Menginstal paket Electron yang diperlukan: ${missing.join(', ')}...`);
    runSync(npmCmd, ['install', '-D', ...missing]);
  }
}

function ensureCapacitorPackages() {
  const missingCore = !hasPkg('@capacitor/core');
  const missingCli = ['@capacitor/cli', '@capacitor/android'].filter((p) => !hasPkg(p));
  if (missingCore) {
    console.log('Menginstal @capacitor/core...');
    runSync(npmCmd, ['install', '@capacitor/core']);
  }
  if (missingCli.length > 0) {
    console.log(`Menginstal paket Capacitor Android: ${missingCli.join(', ')}...`);
    runSync(npmCmd, ['install', '-D', ...missingCli]);
  }
}

function patchAndroidManifestCleartext() {
  const manifestPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) return;
  let xml = fs.readFileSync(manifestPath, 'utf-8');
  if (!xml.includes('android:usesCleartextTraffic')) {
    xml = xml.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="true"'
    );
    fs.writeFileSync(manifestPath, xml, 'utf-8');
    console.log('Menambahkan android:usesCleartextTraffic="true" ke AndroidManifest.xml untuk koneksi server LAN.');
  }
}

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await checkServerReady(url)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function runElectronDev() {
  ensureElectronPackages();
  const healthUrl = 'http://localhost:3000/api/health';
  let serverProc = null;
  const alreadyUp = await checkServerReady(healthUrl);
  if (!alreadyUp) {
    console.log('Menyalakan server pengembangan di http://localhost:3000...');
    serverProc = spawn(npmCmd, ['run', 'dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: isWin,
    });
    const ok = await waitForServer(healthUrl, 30000);
    if (!ok) {
      console.error('Server tidak merespons di port 3000 dalam 30 detik.');
      if (serverProc) serverProc.kill();
      process.exit(1);
    }
  } else {
    console.log('Menggunakan server dev yang sudah aktif di http://localhost:3000.');
  }

  console.log('Membuka jendela desktop Electron...');
  const electronProc = spawn(npxCmd, ['electron', '.'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      ELECTRON_START_URL: 'http://localhost:3000',
      ELECTRON_OPEN_DEVTOOLS: 'true',
    },
  });

  electronProc.on('exit', (code) => {
    if (serverProc) serverProc.kill();
    process.exit(code ?? 0);
  });
}

function setupAndroid() {
  ensureCapacitorPackages();
  runSync(npxCmd, ['vite', 'build']);
  if (!fs.existsSync(path.join(ROOT, 'android'))) {
    console.log('Membuat folder native Android Studio (Capacitor)...');
    runSync(npxCmd, ['cap', 'add', 'android']);
  }
  patchAndroidManifestCleartext();
  runSync(npxCmd, ['cap', 'sync', 'android']);
}

function buildApk(isRelease) {
  setupAndroid();
  const androidDir = path.join(ROOT, 'android');
  const gradlew = path.join(androidDir, isWin ? 'gradlew.bat' : 'gradlew');
  if (!fs.existsSync(gradlew)) {
    console.error('File gradlew tidak ditemukan di folder android/.');
    process.exit(1);
  }
  if (!isWin) {
    fs.chmodSync(gradlew, 0o755);
  }
  const task = isRelease ? 'assembleRelease' : 'assembleDebug';
  console.log(`\nMenjalankan Gradle ${task}...`);
  const res = spawnSync(gradlew, [task], {
    cwd: androidDir,
    stdio: 'inherit',
    shell: isWin,
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
  const outApk = isRelease
    ? 'android/app/build/outputs/apk/release/app-release-unsigned.apk'
    : 'android/app/build/outputs/apk/debug/app-debug.apk';
  console.log(`\nBuild APK selesai! Lokasi file: ${outApk}`);
}

const cmd = process.argv[2];
const args = process.argv.slice(3);

switch (cmd) {
  case 'setup-electron':
    ensureElectronPackages();
    runSync(npxCmd, ['vite', 'build', '--base=./']);
    console.log('\nSiap untuk Electron! Jalankan "npm run electron:dev" atau "npm run build:exe".');
    break;
  case 'electron-dev':
    await runElectronDev();
    break;
  case 'build-exe':
    ensureElectronPackages();
    runSync(npxCmd, ['vite', 'build', '--base=./']);
    runSync(npxCmd, ['electron-builder', '--win', ...args]);
    console.log('\nBuild Windows (.exe) selesai! Cek folder release/windows/.');
    break;
  case 'setup-android':
    setupAndroid();
    console.log('\nProject Android siap! Buka di Android Studio dengan "npm run cap:open".');
    break;
  case 'open-android':
    setupAndroid();
    runSync(npxCmd, ['cap', 'open', 'android']);
    break;
  case 'build-apk':
    buildApk(args.includes('--release'));
    break;
  default:
    console.log(
      'Penggunaan: node scripts/build-targets.mjs <setup-electron|electron-dev|build-exe|setup-android|open-android|build-apk>'
    );
    process.exit(1);
}
