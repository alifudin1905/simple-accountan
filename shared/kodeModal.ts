export interface KodeModalConfig {
  aktif: boolean;
  huruf_angka: string;
  huruf_nol: string;
  pembulatan?: number;
}

export interface BarangCepatConfig {
  prefix_kode: string;
  margin_default: number;
  pembulatan: number;
}

export const DEFAULT_APP_KODE_MODAL_PEMBULATAN = 1000;

export const ALLOWED_KODE_MODAL_PEMBULATAN = [0, 100, 500, 1000] as const;

export const DEFAULT_KODE_MODAL_CONFIG: KodeModalConfig = {
  aktif: true,
  huruf_angka: 'abcdefghij',
  huruf_nol: 'abcdefghijklmnopqrstuvwxyz',
  pembulatan: 0,
};

export const DEFAULT_APP_KODE_MODAL_CONFIG: KodeModalConfig = {
  ...DEFAULT_KODE_MODAL_CONFIG,
  pembulatan: DEFAULT_APP_KODE_MODAL_PEMBULATAN,
};

export const DEFAULT_BARANG_CEPAT_CONFIG: BarangCepatConfig = {
  prefix_kode: 'BRG',
  margin_default: 20,
  pembulatan: 100,
};

// Digit order represented by huruf_angka[0..9]: 1, 2, 3, 4, 5, 6, 7, 8, 9, 0
const DIGIT_MAP_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;

export function normalizePembulatanKodeModal(raw: unknown, fallback = 0): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  if (num === 0 || num === 100 || num === 500 || num === 1000) {
    return num;
  }
  return fallback;
}

export function normalizeAppKodeModalConfig(raw: unknown): KodeModalConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<KodeModalConfig>) : {};
  const validated = validateKodeModalConfig({
    ...obj,
    pembulatan: normalizePembulatanKodeModal(obj.pembulatan, DEFAULT_APP_KODE_MODAL_PEMBULATAN),
  });
  if (validated.ok) return validated.config;
  return {
    ...DEFAULT_KODE_MODAL_CONFIG,
    pembulatan: DEFAULT_APP_KODE_MODAL_PEMBULATAN,
  };
}

export function roundKodeModalAmount(amount: number, pembulatan = 0): number {
  const num = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const step = normalizePembulatanKodeModal(pembulatan, 0);
  if (step > 0 && num > 0) {
    if (num >= step) {
      return Math.round(num / step) * step;
    }
    if (num >= 100) {
      return Math.round(num / 100) * 100;
    }
  }
  return Math.round(num);
}

export function validateKodeModalConfig(
  input: Partial<KodeModalConfig>
): { ok: true; config: KodeModalConfig } | { ok: false; error: string } {
  const aktif = input.aktif !== undefined ? Boolean(input.aktif) : true;
  const hurufAngka = (input.huruf_angka ?? DEFAULT_KODE_MODAL_CONFIG.huruf_angka)
    .trim()
    .toLowerCase();
  const hurufNol = (input.huruf_nol ?? DEFAULT_KODE_MODAL_CONFIG.huruf_nol)
    .trim()
    .toLowerCase();
  const pembulatan = normalizePembulatanKodeModal(input.pembulatan, 0);

  if (!/^[a-z]{10}$/.test(hurufAngka)) {
    return {
      ok: false,
      error: 'Huruf angka harus tepat 10 huruf kecil (a-z) yang mewakili digit 1-9 dan 0.',
    };
  }
  if (new Set(hurufAngka.split('')).size !== 10) {
    return {
      ok: false,
      error: 'Huruf angka tidak boleh memiliki huruf yang duplikat.',
    };
  }

  if (!/^[a-z]{2,26}$/.test(hurufNol)) {
    return {
      ok: false,
      error: 'Huruf jumlah nol harus berisi 2 hingga 26 huruf kecil (a-z).',
    };
  }
  if (new Set(hurufNol.split('')).size !== hurufNol.length) {
    return {
      ok: false,
      error: 'Huruf jumlah nol tidak boleh memiliki huruf yang duplikat.',
    };
  }

  return {
    ok: true,
    config: {
      aktif,
      huruf_angka: hurufAngka,
      huruf_nol: hurufNol,
      pembulatan,
    },
  };
}

export function encodeKodeModal(
  amount: number,
  cfg: KodeModalConfig = DEFAULT_KODE_MODAL_CONFIG
): string {
  const validated = validateKodeModalConfig(cfg);
  const config = validated.ok ? validated.config : DEFAULT_KODE_MODAL_CONFIG;

  const num = roundKodeModalAmount(amount, config.pembulatan ?? 0);
  const digitsStr = String(num);

  let trailingZeros = 0;
  for (let i = digitsStr.length - 1; i >= 0; i--) {
    if (digitsStr[i] === '0') trailingZeros += 1;
    else break;
  }

  // Pertahankan minimal 1 digit nol jika jumlah nol <= trailingZeros, atau nol tunggal pada angka 0
  const maxExtraZeros = Math.max(0, config.huruf_nol.length - 1);
  const strippedZeros = Math.min(maxExtraZeros, Math.max(0, trailingZeros - 1));
  const baseDigits = digitsStr.slice(0, digitsStr.length - strippedZeros);

  const digitToChar = new Map<string, string>();
  for (let idx = 0; idx < DIGIT_MAP_ORDER.length; idx++) {
    digitToChar.set(DIGIT_MAP_ORDER[idx], config.huruf_angka[idx]);
  }

  let encodedBody = '';
  for (const ch of baseDigits) {
    encodedBody += digitToChar.get(ch) ?? config.huruf_angka[9];
  }

  const zeroCodeChar = config.huruf_nol[strippedZeros];
  return `${encodedBody}${zeroCodeChar}`;
}

export function decodeKodeModal(
  rawCode: string,
  cfg: KodeModalConfig = DEFAULT_KODE_MODAL_CONFIG
): { valid: true; nilai: number } | { valid: false; error: string } {
  const validated = validateKodeModalConfig(cfg);
  const config = validated.ok ? validated.config : DEFAULT_KODE_MODAL_CONFIG;

  const code = (rawCode || '').trim().toLowerCase();
  if (!code) {
    return { valid: false, error: 'Kode modal tidak boleh kosong.' };
  }
  if (code.length < 2) {
    return { valid: false, error: 'Kode modal minimal terdiri dari 2 huruf.' };
  }

  const zeroChar = code[code.length - 1];
  const zeroCount = config.huruf_nol.indexOf(zeroChar);
  if (zeroCount < 0) {
    return {
      valid: false,
      error: `Huruf penanda jumlah nol "${zeroChar}" tidak dikenali dalam konfigurasi.`,
    };
  }

  const body = code.slice(0, -1);
  const charToDigit = new Map<string, string>();
  for (let idx = 0; idx < DIGIT_MAP_ORDER.length; idx++) {
    charToDigit.set(config.huruf_angka[idx], DIGIT_MAP_ORDER[idx]);
  }

  let digitStr = '';
  for (const ch of body) {
    const d = charToDigit.get(ch);
    if (!d) {
      return {
        valid: false,
        error: `Huruf angka "${ch}" tidak dikenali dalam konfigurasi.`,
      };
    }
    digitStr += d;
  }

  const fullDigits = `${digitStr}${'0'.repeat(zeroCount)}`;
  const nilai = Number(fullDigits);
  if (!Number.isSafeInteger(nilai)) {
    return { valid: false, error: 'Nilai kode modal melebihi batas integer aman.' };
  }
  return { valid: true, nilai };
}

export function normalizeSupplierKode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function isValidSupplierKode(kode: string): boolean {
  return /^[A-Z]{3,4}$/.test((kode || '').trim());
}

export function suggestSupplierKode(nama: string, existingCodes: Iterable<string> = []): string {
  const used = new Set(Array.from(existingCodes, (c) => (c || '').trim().toUpperCase()));
  const words = (nama || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['PT', 'CV', 'UD', 'TB', 'TOKO', 'FA', 'PD'].includes(w));

  const alphaOnlyWords = words.map((w) => w.replace(/[^A-Z]/g, '')).filter(Boolean);

  let base = '';
  if (alphaOnlyWords.length >= 3) {
    base = alphaOnlyWords.slice(0, 4).map((w) => w[0]).join('').slice(0, 3);
    if (alphaOnlyWords.length >= 4 && used.has(base)) {
      base = alphaOnlyWords.slice(0, 4).map((w) => w[0]).join('');
    }
  } else if (alphaOnlyWords.length === 2) {
    base = `${alphaOnlyWords[0].slice(0, 2)}${alphaOnlyWords[1][0]}`;
  } else if (alphaOnlyWords.length === 1) {
    base = alphaOnlyWords[0].slice(0, 3);
  }

  base = base.replace(/[^A-Z]/g, '').padEnd(3, 'X').slice(0, 4);
  if (!used.has(base)) return base;

  // Try 4-letter variants before alphabetical suffix
  const joined = alphaOnlyWords.join('').replace(/[^A-Z]/g, '');
  if (joined.length >= 4) {
    const four = joined.slice(0, 4);
    if (!used.has(four)) return four;
  }

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const prefix3 = base.slice(0, 3);
  for (const ch of letters) {
    const cand = `${prefix3}${ch}`;
    if (!used.has(cand)) return cand;
  }
  for (const c1 of letters) {
    for (const c2 of letters) {
      const cand = `${prefix3.slice(0, 2)}${c1}${c2}`;
      if (!used.has(cand)) return cand;
    }
  }
  return base;
}
