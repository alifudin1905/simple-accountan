import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import {
  appendAuditLog,
  findUserById,
  findUserByUsername,
  sanitizeUser,
  updateUserLastLogin,
  updateUserPassword,
  updateUserShortcuts,
  updateUserTheme,
} from '../db/repository.ts';
import {
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getOnlineUsers, recordPresence, removePresence } from '../services/presence.ts';
import { getUserPermissionsMap } from '../db/masterRepo.ts';

async function buildUserWithPermissions(safeUser: ReturnType<typeof sanitizeUser>) {
  const permMap = await getUserPermissionsMap(safeUser.id);
  const hak_akses = Array.from(permMap.values());
  const canViewModalCost =
    safeUser.is_superadmin || Boolean(permMap.get('LIHAT_HARGA_MODAL')?.bisa_lihat);
  return {
    ...safeUser,
    hak_akses,
    canViewModalCost,
  };
}

export const authRouter = Router();

// Simple sliding-window rate limiter for login attempts
const loginAttempts = new Map<string, number[]>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 15;

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const list = (loginAttempts.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_ATTEMPTS) {
    loginAttempts.set(ip, list);
    return false;
  }
  list.push(now);
  loginAttempts.set(ip, list);
  return true;
}

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi').max(60),
  password: z.string().min(1, 'Password wajib diisi').max(120),
});

authRouter.post('/login', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkLoginRateLimit(ip)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan login. Silakan tunggu 15 menit lalu coba lagi.',
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input login tidak valid.' });
    return;
  }

  try {
    const { username, password } = parsed.data;
    const user = await findUserByUsername(username);
    if (!user || !user.aktif) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }

    await updateUserLastLogin(Number(user.id));
    const safeUser = sanitizeUser({ ...user, last_login_at: new Date().toISOString() });
    const accessToken = signAccessToken(safeUser);
    const refreshToken = signRefreshToken(safeUser);

    recordPresence(safeUser.id, safeUser.username, safeUser.nama_lengkap);

    await appendAuditLog({
      userId: safeUser.id,
      username: safeUser.username,
      modul: 'AUTENTIKASI',
      aksi: 'LOGIN',
      recordId: String(safeUser.id),
      dataBaru: { username: safeUser.username },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: ip,
    });

    res.json({
      accessToken,
      refreshToken,
      user: await buildUserWithPermissions(safeUser),
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Terjadi kesalahan saat memproses login.' });
  }
});

authRouter.post('/refresh', async (req, res) => {
  const token = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  if (!token) {
    res.status(400).json({ error: 'Refresh token wajib dikirim.' });
    return;
  }

  try {
    const decoded = verifyRefreshToken(token);
    const user = await findUserById(Number(decoded.sub));
    if (!user || !user.aktif) {
      res.status(401).json({ error: 'Pengguna tidak ditemukan atau nonaktif.' });
      return;
    }
    const safeUser = sanitizeUser(user);
    const accessToken = signAccessToken(safeUser);
    res.json({ accessToken, user: await buildUserWithPermissions(safeUser) });
  } catch {
    res.status(401).json({ error: 'Refresh token tidak valid atau kedaluwarsa.' });
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Password saat ini wajib diisi'),
  newPassword: z
    .string()
    .min(6, 'Password baru minimal 6 karakter')
    .max(120, 'Password baru maksimal 120 karakter'),
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input password tidak valid.' });
    return;
  }

  try {
    const user = await findUserById(req.user!.id);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const match = await bcrypt.compare(parsed.data.currentPassword, user.password_hash);
    if (!match) {
      res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
      return;
    }

    if (parsed.data.newPassword === 'admin' || parsed.data.newPassword === parsed.data.currentPassword) {
      res.status(400).json({
        error: 'Password baru tidak boleh sama dengan password lama atau password bawaan "admin".',
      });
      return;
    }

    const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
    await updateUserPassword(user.id, newHash);

    await appendAuditLog({
      userId: user.id,
      username: user.username,
      modul: 'AUTENTIKASI',
      aksi: 'UBAH',
      recordId: String(user.id),
      dataBaru: { aksi: 'Pengguna mengganti password' },
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });

    const updated = await findUserById(user.id);
    res.json({
      message: 'Password berhasil diperbarui.',
      user: sanitizeUser(updated!),
    });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Gagal memperbarui password.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const online = getOnlineUsers();
  res.json({
    user: await buildUserWithPermissions(req.user!),
    onlineCount: online.count,
  });
});

authRouter.patch('/theme', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    tema: z.enum(['light', 'dark', 'system']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Pilihan tema tidak valid.' });
    return;
  }

  try {
    await updateUserTheme(req.user!.id, parsed.data.tema);
    res.json({ tema_preferensi: parsed.data.tema });
  } catch {
    res.status(500).json({ error: 'Gagal menyimpan preferensi tema.' });
  }
});

authRouter.patch('/shortcuts', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    shortcuts: z.record(z.string().min(1).max(40), z.string().trim().min(1).max(30)),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Format konfigurasi shortcut tidak valid.' });
    return;
  }

  try {
    const saved = await updateUserShortcuts(req.user!.id, parsed.data.shortcuts);
    await appendAuditLog({
      userId: req.user!.id,
      username: req.user!.username,
      modul: 'SHORTCUT_KEYBOARD',
      aksi: 'UBAH',
      recordId: String(req.user!.id),
      dataBaru: saved,
      perangkat: req.headers['user-agent']?.slice(0, 100) || 'Web',
      ipAddress: req.ip,
    });
    res.json({ shortcut_json: saved });
  } catch {
    res.status(500).json({ error: 'Gagal menyimpan konfigurasi shortcut keyboard.' });
  }
});

authRouter.post('/presence/ping', requireAuth, (req: AuthRequest, res) => {
  const count = recordPresence(req.user!.id, req.user!.username, req.user!.nama_lengkap);
  const online = getOnlineUsers();
  res.json({ count, users: online.users });
});

authRouter.post('/logout', requireAuth, (req: AuthRequest, res) => {
  removePresence(req.user!.id);
  res.json({ ok: true });
});
