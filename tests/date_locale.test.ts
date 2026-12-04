import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import {
  getPreviewStore,
  getSettings,
  savePreviewStore,
  updateAppBrandingSettings,
  type PreviewStore,
} from '../server/db/repository.ts';
import {
  detectOrderFromLocale,
  formatDateByRegion,
  formatDateInputByRegion,
  formatDateTimeByRegion,
  getTodayLocalIso,
  parseRegionalDateInput,
  resolveDateFormat,
} from '../shared/dateLocale.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

before(async () => {
  await fallbackToPreviewMode('Date locale test suite runs against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  getPreviewStore();
});

after(() => {
  if (originalRawPreview !== null) {
    const parsed = JSON.parse(originalRawPreview) as PreviewStore;
    savePreviewStore(parsed);
    fs.writeFileSync(PREVIEW_PATH, originalRawPreview, 'utf-8');
  } else if (fs.existsSync(PREVIEW_PATH)) {
    fs.unlinkSync(PREVIEW_PATH);
  }
});

describe('Pengaturan Region & Format Tanggal', () => {
  it('1. Auto-detect mengikuti region perangkat (id-ID/en-GB -> DMY, en-US -> MDY, ja-JP/sv-SE -> YMD)', () => {
    assert.equal(detectOrderFromLocale('id-ID').order, 'DMY');
    assert.equal(detectOrderFromLocale('en-GB').order, 'DMY');
    assert.equal(detectOrderFromLocale('en-US').order, 'MDY');
    assert.equal(detectOrderFromLocale('ja-JP').order, 'YMD');
    assert.equal(detectOrderFromLocale('sv-SE').order, 'YMD');

    const autoId = resolveDateFormat('auto', 'id-ID');
    assert.equal(autoId.order, 'DMY');
    assert.equal(autoId.patternLabel, 'DD/MM/YYYY');

    const autoUs = resolveDateFormat('auto', 'en-US');
    assert.equal(autoUs.order, 'MDY');
    assert.equal(autoUs.patternLabel, 'MM/DD/YYYY');
  });

  it('2. Format tanggal YYYY-MM-DD tidak bergeser hari akibat UTC offset dan mengikuti preset', () => {
    assert.equal(formatDateByRegion('2026-11-30', 'id-ID'), '30/11/2026');
    assert.equal(formatDateByRegion('2026-11-30', 'id-ID-dash'), '30-11-2026');
    assert.equal(formatDateByRegion('2026-11-30', 'id-ID-long'), '30 Nov 2026');
    assert.equal(formatDateByRegion('2026-11-30', 'en-US'), '11/30/2026');
    assert.equal(formatDateByRegion('2026-11-30', 'iso'), '2026-11-30');
    assert.equal(formatDateByRegion('2026-11-30', 'auto', 'id-ID'), '30/11/2026');
    assert.equal(formatDateByRegion('2026-11-30', 'auto', 'en-US'), '11/30/2026');
    assert.equal(formatDateByRegion(null, 'id-ID'), '-');

    // Input format selalu numerik rapi untuk RegionalDateField
    assert.equal(formatDateInputByRegion('2026-11-30', 'id-ID-long'), '30/11/2026');
    assert.equal(formatDateInputByRegion('2026-11-30', 'id-ID-dash'), '30-11-2026');
    assert.equal(formatDateInputByRegion('2026-11-30', 'en-US'), '11/30/2026');

    const dt = new Date(2026, 10, 30, 14, 5);
    assert.equal(formatDateTimeByRegion(dt, 'id-ID'), '30/11/2026 14:05');
    assert.equal(formatTodayCheck(dt), '2026-11-30');
  });

  it('3. Parser input tanggal mendukung format regional, 8 digit ringkas, ISO, dan menolak tanggal tidak valid', () => {
    // Indonesia DMY
    assert.equal(parseRegionalDateInput('30/11/2026', 'id-ID'), '2026-11-30');
    assert.equal(parseRegionalDateInput('30-11-2026', 'id-ID-dash'), '2026-11-30');
    assert.equal(parseRegionalDateInput('30112026', 'id-ID'), '2026-11-30');
    assert.equal(parseRegionalDateInput('5/2/26', 'id-ID'), '2026-02-05');

    // US MDY
    assert.equal(parseRegionalDateInput('11/30/2026', 'en-US'), '2026-11-30');
    assert.equal(parseRegionalDateInput('11302026', 'en-US'), '2026-11-30');
    assert.equal(parseRegionalDateInput('30/11/2026', 'en-US'), null);

    // Unambiguous ISO & validation
    assert.equal(parseRegionalDateInput('2026-11-30', 'id-ID'), '2026-11-30');
    assert.equal(parseRegionalDateInput('31/02/2026', 'id-ID'), null);
    assert.equal(parseRegionalDateInput('abc', 'id-ID'), null);
  });

  it('4. Pengaturan sistem date_region tersimpan dan terbaca kembali lewat repository', async () => {
    const initial = await getSettings();
    assert.ok(initial.date_region);

    const updated = await updateAppBrandingSettings({
      nama_perusahaan: initial.nama_perusahaan,
      alamat: initial.alamat,
      telepon: initial.telepon,
      npwp: initial.npwp,
      printer_ukuran_kertas: initial.printer_ukuran_kertas,
      footer_nota: initial.footer_nota,
      tema_default: initial.tema_default,
      date_region: 'id-ID',
    });
    assert.equal(updated.date_region, 'id-ID');

    const reloaded = await getSettings();
    assert.equal(reloaded.date_region, 'id-ID');

    const restoredAuto = await updateAppBrandingSettings({
      nama_perusahaan: initial.nama_perusahaan,
      alamat: initial.alamat,
      telepon: initial.telepon,
      npwp: initial.npwp,
      printer_ukuran_kertas: initial.printer_ukuran_kertas,
      footer_nota: initial.footer_nota,
      tema_default: initial.tema_default,
      date_region: 'auto',
    });
    assert.equal(restoredAuto.date_region, 'auto');
  });
});

function formatTodayCheck(d: Date): string {
  return getTodayLocalIso(d);
}
