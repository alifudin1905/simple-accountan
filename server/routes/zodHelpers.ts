import { z } from 'zod';

/**
 * Coerces numeric strings (such as PostgreSQL BIGINT/NUMERIC values or HTML form strings)
 * into finite JS numbers while rejecting empty strings, NaN, Infinity, booleans, and non-numeric text.
 */
export function coerceFiniteNumber(val: unknown): unknown {
  if (typeof val === 'number') {
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return val;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
    return val;
  }
  return val;
}

export function zNum(inner: z.ZodNumber = z.number()) {
  return z.preprocess(coerceFiniteNumber, inner);
}

export function zPosId(message = 'ID harus berupa bilangan bulat positif') {
  return z.preprocess(coerceFiniteNumber, z.number().int().positive(message));
}

export function zNullablePosId(message = 'ID harus berupa bilangan bulat positif') {
  return z.preprocess(coerceFiniteNumber, z.number().int().positive(message).nullable());
}

export function zInt(min?: number, message?: string) {
  const base = min !== undefined ? z.number().int().min(min, message) : z.number().int(message);
  return z.preprocess(coerceFiniteNumber, base);
}

export function zNullableInt() {
  return z.preprocess(coerceFiniteNumber, z.number().int().nullable());
}

export function zNonNegNum(message = 'Nilai minimal 0') {
  return z.preprocess(coerceFiniteNumber, z.number().min(0, message));
}

export function zPosNum(message = 'Nilai harus lebih dari 0') {
  return z.preprocess(coerceFiniteNumber, z.number().positive(message));
}

export function zPercentNum() {
  return z.preprocess(coerceFiniteNumber, z.number().min(0, 'Persen minimal 0').max(100, 'Persen maksimal 100'));
}

function formatIssuePath(path: PropertyKey[]): string {
  if (!path || path.length === 0) return '';
  let out = '';
  for (const seg of path) {
    if (typeof seg === 'number') {
      out += `[${seg}]`;
    } else {
      const s = String(seg);
      out += out ? `.${s}` : s;
    }
  }
  return out;
}

/**
 * Formats the first Zod validation issue cleanly, always surfacing the failing field path
 * and translating generic type mismatch messages into clear Indonesian.
 */
export function formatZodError(err: z.ZodError, fallback = 'Input tidak valid.'): string {
  const issue = err.issues[0];
  if (!issue) return fallback;

  const fieldPath = formatIssuePath(issue.path);
  let message = issue.message || fallback;

  if (issue.code === 'invalid_type') {
    const anyIssue = issue as { expected?: string; message?: string };
    if (anyIssue.expected === 'number') {
      message = 'harus berupa angka yang valid';
    } else if (anyIssue.expected === 'string') {
      message = 'harus berupa teks';
    } else if (anyIssue.expected === 'boolean') {
      message = 'harus berupa nilai benar/salah';
    }
  }

  return fieldPath ? `Field "${fieldPath}": ${message}` : message;
}
