import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  deleteUserWithAccess,
  getMasterBootstrap,
  listBarang,
  listPelanggan,
  listSupplier,
  listUsersWithAccess,
  upsertUserWithAccess,
} from '../server/db/masterRepo.ts';
import { fallbackToPreviewMode } from '../server/db/pool.ts';
import { getPreviewStore, savePreviewStore, type PreviewStore } from '../server/db/repository.ts';
import { createOpname, listOpname } from '../server/db/trxInventoryAccRepo.ts';
import { clearDatabaseData } from '../server/services/backupService.ts';

const PREVIEW_PATH = path.resolve(process.cwd(), 'data', 'preview-store.json');
let originalRawPreview: string | null = null;

function restorePreviewSnapshot() {
  if (originalRawPreview !== null) {
    const parsed = JSON.parse(originalRawPreview) as PreviewStore;
    savePreviewStore(parsed);
    fs.writeFileSync(PREVIEW_PATH, originalRawPreview, 'utf-8');
  } else if (fs.existsSync(PREVIEW_PATH)) {
    fs.unlinkSync(PREVIEW_PATH);
  }
}

before(async () => {
  await fallbackToPreviewMode('Users & Clear DB test suite runs against isolated Preview store');
  originalRawPreview = fs.existsSync(PREVIEW_PATH) ? fs.readFileSync(PREVIEW_PATH, 'utf-8') : null;
  getPreviewStore();
});

after(() => {
  restorePreviewSnapshot();
});

describe('Hapus Pengguna (deleteUserWithAccess)', () => {
  it('menolak penghapusan akun yang sedang digunakan dan satu-satunya superadmin aktif', async () => {
    restorePreviewSnapshot();
    const store = getPreviewStore();
    const firstSuperadmin = store.users.find((u) => u.is_superadmin && u.aktif) || store.users[0];
    assert.ok(firstSuperadmin, 'Harus ada minimal 1 user');
    // Ensure deterministic precondition: exactly 1 active superadmin
    store.users = [{ ...firstSuperadmin, is_superadmin: true, aktif: true }];
    savePreviewStore(store);

    await assert.rejects(
      () => deleteUserWithAccess(firstSuperadmin.id, firstSuperadmin.id),
      /sedang Anda gunakan/i
    );

    await assert.rejects(
      () => deleteUserWithAccess(firstSuperadmin.id, firstSuperadmin.id + 999),
      /satu-satunya Superadmin/i
    );
  });

  it('berhasil menghapus pengguna baru beserta hak aksesnya tanpa error', async () => {
    restorePreviewSnapshot();
    const usersBefore = await listUsersWithAccess();
    const actor = usersBefore[0];

    const created = await upsertUserWithAccess(null, {
      username: 'kasir_uji',
      nama_lengkap: 'Kasir Uji Coba',
      email: 'kasir_uji@toko.local',
      password: 'password123',
      role: 'KASIR',
      is_superadmin: false,
      aktif: true,
      hak_akses: [
        {
          modul: 'PENJUALAN',
          bisa_lihat: true,
          bisa_tambah: true,
          bisa_ubah: false,
          bisa_hapus: false,
          bisa_buka_ulang: false,
          bisa_cetak: true,
          bisa_export: false,
        },
      ],
    });

    const deleted = await deleteUserWithAccess(created.id, actor.id);
    assert.equal(deleted.username, 'kasir_uji');

    const usersAfter = await listUsersWithAccess();
    assert.equal(
      usersAfter.some((u) => u.id === created.id),
      false,
      'Pengguna yang dihapus tidak boleh muncul lagi di daftar'
    );
  });
});

describe('Bersihkan Database (clearDatabaseData)', () => {
  it('mode transaksi menghapus transaksi & mereset stok ke 0 namun mempertahankan master & pengguna', async () => {
    restorePreviewSnapshot();
    const users = await listUsersWithAccess();
    const admin = users[0];
    const boot = await getMasterBootstrap();
    const barang = await listBarang();
    assert.ok(barang.length > 0 && boot.gudang.length > 0);

    await createOpname(
      {
        tanggal: new Date().toISOString().slice(0, 10),
        gudang_id: boot.gudang[0].id,
        status: 'POSTED',
        keterangan: 'Uji sebelum reset transaksi',
        items: [
          {
            barang_id: barang[0].id,
            stok_fisik: 99,
            sudah_dihitung: true,
            snapshot_stok_sistem: barang[0].stok_total,
            keterangan: '',
          },
        ],
      },
      admin.id
    );

    assert.ok((await listOpname()).length >= 1);

    const res = await clearDatabaseData({
      mode: 'transaksi',
      actorUserId: admin.id,
      createBackup: false,
    });
    assert.equal(res.mode, 'transaksi');

    assert.equal((await listOpname()).length, 0);
    const barangAfter = await listBarang();
    assert.equal(barangAfter.length, barang.length, 'Master barang tetap dipertahankan');
    assert.ok(
      barangAfter.every((b) => b.stok_total === 0),
      'Stok semua barang harus direset ke 0'
    );
    assert.ok((await listUsersWithAccess()).length >= 1);
  });

  it('mode toko_baru menghapus barang & mitra sambil mempertahankan COA, gudang, satuan, dan PLG-UMUM', async () => {
    restorePreviewSnapshot();
    const users = await listUsersWithAccess();
    const admin = users[0];

    await clearDatabaseData({
      mode: 'toko_baru',
      actorUserId: admin.id,
      createBackup: false,
    });

    assert.equal((await listBarang()).length, 0);
    assert.equal((await listSupplier()).length, 0);
    const pelangganAfter = await listPelanggan();
    assert.ok(
      pelangganAfter.every((p) => p.kode.toUpperCase() === 'PLG-UMUM'),
      'Hanya pelanggan UMUM yang dipertahankan'
    );

    const bootAfter = await getMasterBootstrap();
    assert.ok(bootAfter.coa.length > 0, 'COA akuntansi harus tetap ada');
    assert.ok(bootAfter.gudang.length > 0, 'Gudang harus tetap ada');
    assert.ok(bootAfter.satuan.length > 0, 'Satuan harus tetap ada');
  });

  it('mode total mengosongkan seluruh master & menyisakan hanya akun superadmin yang sedang login', async () => {
    restorePreviewSnapshot();
    const users = await listUsersWithAccess();
    const admin = users[0];

    await upsertUserWithAccess(null, {
      username: 'staff_extra',
      nama_lengkap: 'Staff Extra',
      email: null,
      password: 'password123',
      role: 'KASIR',
      is_superadmin: false,
      aktif: true,
      hak_akses: [],
    });

    await clearDatabaseData({
      mode: 'total',
      actorUserId: admin.id,
      createBackup: false,
    });

    assert.equal((await listBarang()).length, 0);
    assert.equal((await listPelanggan()).length, 0);
    const bootAfter = await getMasterBootstrap();
    assert.equal(bootAfter.coa.length, 0);
    assert.equal(bootAfter.gudang.length, 0);
    assert.equal(bootAfter.satuan.length, 0);

    const remainingUsers = await listUsersWithAccess();
    assert.equal(remainingUsers.length, 1);
    assert.equal(remainingUsers[0].id, admin.id);
  });
});
