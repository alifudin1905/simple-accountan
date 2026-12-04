export interface BarangKodeConfig {
  pakai_awalan: boolean;
  awalan_kode: string;
  panjang_nomor: number;
  mulai_dari: number;
}

export const DEFAULT_BARANG_KODE_CONFIG: BarangKodeConfig = {
  pakai_awalan: false,
  awalan_kode: '',
  panjang_nomor: 6,
  mulai_dari: 1,
};

export function suggestStorePrefix(namaToko: string): string {
  const words = (namaToko || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return 'TK-';

  const genericWords = new Set(['TOKO', 'PT', 'CV', 'UD', 'TB', 'FA', 'PD', 'WARUNG', 'KIOS']);
  const meaningful = words.filter((w) => !genericWords.has(w));
  const source = meaningful.length > 0 ? meaningful : words;

  let initials = '';
  if (source.length >= 2) {
    initials = source
      .slice(0, 4)
      .map((w) => w[0])
      .join('');
  } else {
    initials = source[0].slice(0, 3);
  }

  initials = initials.replace(/[^A-Z0-9]/g, '');
  if (!initials) initials = 'TK';
  return `${initials}-`;
}

export function normalizeBarangKodeConfig(raw: unknown): BarangKodeConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BARANG_KODE_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const panjangRaw = Number(obj.panjang_nomor);
  const mulaiRaw = Number(obj.mulai_dari);

  return {
    pakai_awalan: typeof obj.pakai_awalan === 'boolean' ? obj.pakai_awalan : false,
    awalan_kode:
      typeof obj.awalan_kode === 'string'
        ? obj.awalan_kode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15)
        : '',
    panjang_nomor:
      Number.isFinite(panjangRaw) && panjangRaw >= 3 && panjangRaw <= 10
        ? Math.round(panjangRaw)
        : DEFAULT_BARANG_KODE_CONFIG.panjang_nomor,
    mulai_dari:
      Number.isFinite(mulaiRaw) && mulaiRaw >= 1 && mulaiRaw <= 999999
        ? Math.round(mulaiRaw)
        : DEFAULT_BARANG_KODE_CONFIG.mulai_dari,
  };
}

export function validateBarangKodeConfig(
  raw: unknown
): { ok: true; config: BarangKodeConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Format pengaturan penomoran kode barang tidak valid.' };
  }
  const normalized = normalizeBarangKodeConfig(raw);
  if (normalized.pakai_awalan && !normalized.awalan_kode) {
    return {
      ok: false,
      error: 'Awalan kode toko wajib diisi jika fitur awalan kode diaktifkan (misal: SJ-).',
    };
  }
  return { ok: true, config: normalized };
}

export function formatBarangKode(prefix: string, seqNumber: number, padLength: number): string {
  const safeNum = Math.max(1, Math.round(seqNumber));
  const safePad = Math.min(10, Math.max(3, Math.round(padLength || 6)));
  return `${prefix}${String(safeNum).padStart(safePad, '0')}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Menghitung nomor kode barang berikutnya secara berurutan dengan mengisi celah (gap-filling).
 * Contoh: bila sudah ada 000001, 000002, dan 000100, maka nomor berikutnya yang direkomendasikan adalah 000003.
 */
export function computeNextSequentialBarangKode(
  existingCodes: Iterable<string>,
  config: BarangKodeConfig,
  override?: { pakai_awalan?: boolean; prefix_kode?: string | null }
): {
  nextKode: string;
  nextNumber: number;
  effectivePrefix: string;
  panjangNomor: number;
} {
  const normalized = normalizeBarangKodeConfig(config);
  const usePrefix =
    override?.pakai_awalan !== undefined ? override.pakai_awalan : normalized.pakai_awalan;
  const rawPrefix =
    override?.prefix_kode !== undefined && override.prefix_kode !== null
      ? override.prefix_kode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15)
      : normalized.awalan_kode;
  const effectivePrefix = usePrefix ? rawPrefix : '';

  const rx = effectivePrefix
    ? new RegExp(`^${escapeRegExp(effectivePrefix)}(\\d+)$`, 'i')
    : /^(\d+)$/;

  const usedNumbers = new Set<number>();
  const usedCodesUpper = new Set<string>();

  for (const rawCode of existingCodes) {
    const code = (rawCode || '').trim();
    if (!code) continue;
    usedCodesUpper.add(code.toUpperCase());
    const match = rx.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isSafeInteger(n) && n >= normalized.mulai_dari) {
        usedNumbers.add(n);
      }
    }
  }

  let candidateNum = normalized.mulai_dari;
  let candidateCode = formatBarangKode(effectivePrefix, candidateNum, normalized.panjang_nomor);
  while (
    usedNumbers.has(candidateNum) ||
    usedCodesUpper.has(candidateCode.toUpperCase())
  ) {
    candidateNum += 1;
    candidateCode = formatBarangKode(effectivePrefix, candidateNum, normalized.panjang_nomor);
  }

  return {
    nextKode: candidateCode,
    nextNumber: candidateNum,
    effectivePrefix,
    panjangNomor: normalized.panjang_nomor,
  };
}
