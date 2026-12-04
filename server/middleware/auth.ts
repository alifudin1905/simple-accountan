import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { findUserById, sanitizeUser, type SafeUser } from '../db/repository.ts';

const RUNTIME_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const RUNTIME_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || RUNTIME_JWT_SECRET;
}

function getRefreshSecret(): string {
  return process.env.JWT_REFRESH_SECRET?.trim() || RUNTIME_REFRESH_SECRET;
}

export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: string;
  isSuperadmin: boolean;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  type: 'refresh';
}

export interface AuthRequest extends Request {
  user?: SafeUser;
}

export function signAccessToken(user: SafeUser): string {
  const payload: AccessTokenPayload = {
    sub: String(user.id),
    username: user.username,
    role: user.role,
    isSuperadmin: user.is_superadmin,
    type: 'access',
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '2h' });
}

export function signRefreshToken(user: SafeUser): string {
  const payload: RefreshTokenPayload = {
    sub: String(user.id),
    type: 'refresh',
  };
  return jwt.sign(payload, getRefreshSecret(), { expiresIn: '7d' });
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, getRefreshSecret()) as RefreshTokenPayload;
  if (decoded.type !== 'refresh') {
    throw new Error('Token refresh tidak valid');
  }
  return decoded;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login kembali.' });
    return;
  }

  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AccessTokenPayload;
    if (decoded.type !== 'access') {
      res.status(401).json({ error: 'Token akses tidak valid.' });
      return;
    }

    const userRecord = await findUserById(Number(decoded.sub));
    if (!userRecord || !userRecord.aktif) {
      res.status(401).json({ error: 'Akun pengguna tidak aktif atau tidak ditemukan.' });
      return;
    }

    req.user = sanitizeUser(userRecord);
    next();
  } catch {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan login ulang.' });
  }
}

export function requireSuperadmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user?.is_superadmin) {
    res.status(403).json({ error: 'Akses ditolak. Hanya Superadmin yang dapat melakukan tindakan ini.' });
    return;
  }
  next();
}

export type PermissionAction = 'lihat' | 'tambah' | 'ubah' | 'hapus' | 'buka_ulang' | 'cetak' | 'export';

export function requirePermission(modul: string, action: PermissionAction) {
  return requireAnyPermission([modul], action);
}

export function requireAnyPermission(moduls: string[], action: PermissionAction) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    if (req.user.is_superadmin) {
      next();
      return;
    }
    try {
      const { getUserPermissionsMap } = await import('../db/masterRepo.ts');
      const map = await getUserPermissionsMap(req.user.id);
      const col = `bisa_${action}` as const;
      const allowed = moduls.some((m) => {
        const perm = map.get(m);
        return Boolean(perm && perm[col]);
      });
      if (!allowed) {
        res.status(403).json({
          error: `Anda tidak memiliki hak akses (${action}) pada modul ${moduls[0]}.`,
        });
        return;
      }
      next();
    } catch {
      res.status(500).json({ error: 'Gagal memverifikasi hak akses.' });
    }
  };
}
