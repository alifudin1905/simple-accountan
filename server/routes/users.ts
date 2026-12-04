import { Router } from 'express';
import { z } from 'zod';
import {
  ALL_MODULES,
  deleteUserWithAccess,
  listUsersWithAccess,
  upsertUserWithAccess,
} from '../db/masterRepo.ts';
import { appendAuditLog } from '../db/repository.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';

export const usersRouter = Router();
usersRouter.use(requireAuth);

const hakAksesSchema = z.object({
  modul: z.string().min(1),
  bisa_lihat: z.boolean(),
  bisa_tambah: z.boolean(),
  bisa_ubah: z.boolean(),
  bisa_hapus: z.boolean(),
  bisa_buka_ulang: z.boolean(),
  bisa_cetak: z.boolean(),
  bisa_export: z.boolean(),
});

const userSchema = z.object({
  username: z.string().trim().min(2, 'Username minimal 2 karakter').max(60),
  nama_lengkap: z.string().trim().min(1, 'Nama lengkap wajib diisi').max(120),
  email: z.string().trim().max(150).nullable().default(null),
  password: z.string().min(6, 'Password minimal 6 karakter').max(120).optional().or(z.literal('')),
  role: z.string().trim().min(1).max(40).default('KASIR'),
  is_superadmin: z.boolean().default(false),
  aktif: z.boolean().default(true),
  hak_akses: z.array(hakAksesSchema).default([]),
});

usersRouter.get('/', requirePermission('USER_AKSES', 'lihat'), async (_req, res) => {
  try {
    const users = await listUsersWithAccess();
    res.json({ users, modules: ALL_MODULES });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.' });
  }
});

usersRouter.post('/', requirePermission('USER_AKSES', 'tambah'), async (req: AuthRequest, res) => {
  try {
    const parsed = userSchema.parse(req.body);
    if (!parsed.password) {
      res.status(400).json({ error: 'Password wajib diisi untuk pengguna baru.' });
      return;
    }
    const created = await upsertUserWithAccess(null, {
      ...parsed,
      password: parsed.password,
    });
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'USER_AKSES',
      aksi: 'TAMBAH',
      recordId: String(created.id),
      dataBaru: { username: created.username, role: created.role, is_superadmin: created.is_superadmin },
      ipAddress: req.ip,
    });
    res.status(201).json(created);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues[0]?.message || 'Input pengguna tidak valid.' });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah pengguna.' });
  }
});

usersRouter.put('/:id', requirePermission('USER_AKSES', 'ubah'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }
    const parsed = userSchema.parse(req.body);
    if (id === req.user!.id && !parsed.aktif) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }
    const updated = await upsertUserWithAccess(id, {
      ...parsed,
      password: parsed.password || undefined,
    });
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'USER_AKSES',
      aksi: 'UBAH',
      recordId: String(id),
      dataBaru: { username: updated.username, role: updated.role, aktif: updated.aktif },
      ipAddress: req.ip,
    });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues[0]?.message || 'Input pengguna tidak valid.' });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pengguna.' });
  }
});

usersRouter.delete('/:id', requirePermission('USER_AKSES', 'hapus'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }
    const deleted = await deleteUserWithAccess(id, req.user!.id);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'USER_AKSES',
      aksi: 'HAPUS',
      recordId: String(id),
      dataLama: { username: deleted.username },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ ok: true, ...deleted });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus pengguna.' });
  }
});
