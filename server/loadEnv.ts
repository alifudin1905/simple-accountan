import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

export function resolveEnvFilePath(cwd = process.cwd()): string | null {
  const explicit = (process.env.DOTENV_CONFIG_PATH || '').trim();
  if (explicit) {
    const resolved = path.resolve(cwd, explicit);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      return resolved;
    }
  }

  const pointerFile = path.resolve(cwd, '.env.location');
  if (fs.existsSync(pointerFile)) {
    try {
      const raw = fs.readFileSync(pointerFile, 'utf-8');
      const firstLine = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.startsWith('#'));
      if (firstLine) {
        const cleaned = firstLine.replace(/^"(.*)"$/, '$1').trim();
        if (cleaned) {
          const resolved = path.isAbsolute(cleaned) ? cleaned : path.resolve(cwd, cleaned);
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            return resolved;
          }
        }
      }
    } catch {
      // ignore pointer read errors and fall back to default .env
    }
  }

  const defaultEnv = path.resolve(cwd, '.env');
  if (fs.existsSync(defaultEnv) && fs.statSync(defaultEnv).isFile()) {
    return defaultEnv;
  }
  return null;
}

const resolvedPath = resolveEnvFilePath();
if (resolvedPath) {
  dotenv.config({ path: resolvedPath });
} else {
  dotenv.config();
}
