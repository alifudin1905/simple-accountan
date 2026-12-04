export type DateRegionPreset =
  | 'auto'
  | 'id-ID'
  | 'id-ID-dash'
  | 'id-ID-long'
  | 'en-US'
  | 'iso';

export type DeviceDateRegionPreference = 'system' | DateRegionPreset;

export type DateOrder = 'DMY' | 'MDY' | 'YMD';

export interface ResolvedDateFormat {
  preset: DateRegionPreset;
  effectiveLocale: string;
  order: DateOrder;
  separator: '/' | '-' | ' ';
  longMonth: boolean;
  patternLabel: string;
  inputPatternLabel: string;
  example: string;
}

export interface DateRegionOption {
  value: DateRegionPreset;
  label: string;
  description: string;
  example: string;
}

export const DATE_REGION_OPTIONS: DateRegionOption[] = [
  {
    value: 'auto',
    label: 'Ikuti Region Perangkat (Otomatis)',
    description: 'Menyesuaikan bahasa & format tanggal perangkat pengguna secara otomatis.',
    example: 'Otomatis',
  },
  {
    value: 'id-ID',
    label: 'Indonesia — DD/MM/YYYY',
    description: 'Standar Indonesia dengan garis miring (contoh: 30/11/2026).',
    example: '30/11/2026',
  },
  {
    value: 'id-ID-dash',
    label: 'Indonesia — DD-MM-YYYY',
    description: 'Standar Indonesia dengan tanda hubung (contoh: 30-11-2026).',
    example: '30-11-2026',
  },
  {
    value: 'id-ID-long',
    label: 'Indonesia Panjang — DD MMM YYYY',
    description: 'Nama bulan singkat bahasa Indonesia (contoh: 30 Nov 2026).',
    example: '30 Nov 2026',
  },
  {
    value: 'en-US',
    label: 'Amerika Serikat (US) — MM/DD/YYYY',
    description: 'Bulan di depan tanggal (contoh: 11/30/2026).',
    example: '11/30/2026',
  },
  {
    value: 'iso',
    label: 'Internasional ISO — YYYY-MM-DD',
    description: 'Tahun-bulan-tanggal standar ISO (contoh: 2026-11-30).',
    example: '2026-11-30',
  },
];

const ID_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function isValidDateRegionPreset(value: unknown): value is DateRegionPreset {
  return (
    value === 'auto' ||
    value === 'id-ID' ||
    value === 'id-ID-dash' ||
    value === 'id-ID-long' ||
    value === 'en-US' ||
    value === 'iso'
  );
}

export function detectDeviceLocale(): string {
  try {
    if (typeof navigator !== 'undefined' && navigator.language) {
      return navigator.language;
    }
    const resolved = Intl.DateTimeFormat().resolvedOptions().locale;
    if (resolved) return resolved;
  } catch {
    // ignore locale inspection errors
  }
  return 'id-ID';
}

export function detectOrderFromLocale(locale: string): { order: DateOrder; separator: '/' | '-' } {
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(new Date(2026, 10, 30));

    const orderTokens: Array<'D' | 'M' | 'Y'> = [];
    let detectedSep: '/' | '-' = '/';

    for (const part of parts) {
      if (part.type === 'day') orderTokens.push('D');
      else if (part.type === 'month') orderTokens.push('M');
      else if (part.type === 'year') orderTokens.push('Y');
      else if (part.type === 'literal' && part.value.includes('-')) {
        detectedSep = '-';
      }
    }

    const seq = orderTokens.join('');
    if (seq === 'MDY') return { order: 'MDY', separator: detectedSep };
    if (seq === 'YMD') return { order: 'YMD', separator: '-' };
    return { order: 'DMY', separator: detectedSep };
  } catch {
    return { order: 'DMY', separator: '/' };
  }
}

export function resolveDateFormat(
  setting: DateRegionPreset = 'auto',
  deviceLocaleOverride?: string
): ResolvedDateFormat {
  const safeSetting: DateRegionPreset = isValidDateRegionPreset(setting) ? setting : 'auto';
  const deviceLocale = deviceLocaleOverride || detectDeviceLocale();

  if (safeSetting === 'id-ID') {
    return {
      preset: 'id-ID',
      effectiveLocale: 'id-ID',
      order: 'DMY',
      separator: '/',
      longMonth: false,
      patternLabel: 'DD/MM/YYYY',
      inputPatternLabel: 'DD/MM/YYYY',
      example: '30/11/2026',
    };
  }
  if (safeSetting === 'id-ID-dash') {
    return {
      preset: 'id-ID-dash',
      effectiveLocale: 'id-ID',
      order: 'DMY',
      separator: '-',
      longMonth: false,
      patternLabel: 'DD-MM-YYYY',
      inputPatternLabel: 'DD-MM-YYYY',
      example: '30-11-2026',
    };
  }
  if (safeSetting === 'id-ID-long') {
    return {
      preset: 'id-ID-long',
      effectiveLocale: 'id-ID',
      order: 'DMY',
      separator: ' ',
      longMonth: true,
      patternLabel: 'DD MMM YYYY',
      inputPatternLabel: 'DD/MM/YYYY',
      example: '30 Nov 2026',
    };
  }
  if (safeSetting === 'en-US') {
    return {
      preset: 'en-US',
      effectiveLocale: 'en-US',
      order: 'MDY',
      separator: '/',
      longMonth: false,
      patternLabel: 'MM/DD/YYYY',
      inputPatternLabel: 'MM/DD/YYYY',
      example: '11/30/2026',
    };
  }
  if (safeSetting === 'iso') {
    return {
      preset: 'iso',
      effectiveLocale: 'sv-SE',
      order: 'YMD',
      separator: '-',
      longMonth: false,
      patternLabel: 'YYYY-MM-DD',
      inputPatternLabel: 'YYYY-MM-DD',
      example: '2026-11-30',
    };
  }

  // 'auto': follow device region
  const { order, separator } = detectOrderFromLocale(deviceLocale);
  if (order === 'MDY') {
    return {
      preset: 'auto',
      effectiveLocale: deviceLocale,
      order: 'MDY',
      separator,
      longMonth: false,
      patternLabel: `MM${separator}DD${separator}YYYY`,
      inputPatternLabel: `MM${separator}DD${separator}YYYY`,
      example: `11${separator}30${separator}2026`,
    };
  }
  if (order === 'YMD') {
    return {
      preset: 'auto',
      effectiveLocale: deviceLocale,
      order: 'YMD',
      separator: '-',
      longMonth: false,
      patternLabel: 'YYYY-MM-DD',
      inputPatternLabel: 'YYYY-MM-DD',
      example: '2026-11-30',
    };
  }
  return {
    preset: 'auto',
    effectiveLocale: deviceLocale,
    order: 'DMY',
    separator,
    longMonth: false,
    patternLabel: `DD${separator}MM${separator}YYYY`,
    inputPatternLabel: `DD${separator}MM${separator}YYYY`,
    example: `30${separator}11${separator}2026`,
  };
}

export function getTodayLocalIso(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export interface ParsedCalendarParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hours: number;
  minutes: number;
}

export function parseCalendarDate(
  input: string | Date | null | undefined
): ParsedCalendarParts | null {
  if (!input) return null;

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    // Exact ISO date YYYY-MM-DD -> parse directly to avoid UTC timezone day shift
    const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (isoDateOnly) {
      const year = Number(isoDateOnly[1]);
      const month = Number(isoDateOnly[2]);
      const day = Number(isoDateOnly[3]);
      const check = new Date(year, month - 1, day);
      if (
        check.getFullYear() !== year ||
        check.getMonth() !== month - 1 ||
        check.getDate() !== day
      ) {
        return null;
      }
      return { year, month, day, hours: 0, minutes: 0 };
    }
  }

  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hours: d.getHours(),
    minutes: d.getMinutes(),
  };
}

export function formatDateByRegion(
  input: string | Date | null | undefined,
  setting: DateRegionPreset = 'auto',
  deviceLocaleOverride?: string
): string {
  const parts = parseCalendarDate(input);
  if (!parts) return '-';
  const fmt = resolveDateFormat(setting, deviceLocaleOverride);
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  const yyyy = String(parts.year);

  if (fmt.longMonth) {
    const monName = ID_SHORT_MONTHS[parts.month - 1] || mm;
    return `${dd} ${monName} ${yyyy}`;
  }
  if (fmt.order === 'MDY') return `${mm}${fmt.separator}${dd}${fmt.separator}${yyyy}`;
  if (fmt.order === 'YMD') return `${yyyy}${fmt.separator}${mm}${fmt.separator}${dd}`;
  return `${dd}${fmt.separator}${mm}${fmt.separator}${yyyy}`;
}

export function formatDateInputByRegion(
  isoDate: string | null | undefined,
  setting: DateRegionPreset = 'auto',
  deviceLocaleOverride?: string
): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return '';
  const fmt = resolveDateFormat(setting, deviceLocaleOverride);
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  const yyyy = String(parts.year);
  const sep = fmt.separator === ' ' ? '/' : fmt.separator;

  if (fmt.order === 'MDY') return `${mm}${sep}${dd}${sep}${yyyy}`;
  if (fmt.order === 'YMD') return `${yyyy}${sep}${mm}${sep}${dd}`;
  return `${dd}${sep}${mm}${sep}${yyyy}`;
}

export function formatDateTimeByRegion(
  input: string | Date | null | undefined,
  setting: DateRegionPreset = 'auto',
  deviceLocaleOverride?: string
): string {
  const parts = parseCalendarDate(input);
  if (!parts) return '-';
  const datePart = formatDateByRegion(input, setting, deviceLocaleOverride);
  const hh = String(parts.hours).padStart(2, '0');
  const min = String(parts.minutes).padStart(2, '0');
  return `${datePart} ${hh}:${min}`;
}

function toValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseRegionalDateInput(
  rawText: string,
  setting: DateRegionPreset = 'auto',
  deviceLocaleOverride?: string
): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Always accept unambiguous ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return toValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const fmt = resolveDateFormat(setting, deviceLocaleOverride);

  // Compact 8-digit string (e.g. 30112026, 11302026, 20261130)
  const digitsOnly = /^(\d{8})$/.exec(trimmed);
  if (digitsOnly) {
    const s = digitsOnly[1];
    if (fmt.order === 'YMD') {
      return toValidIsoDate(Number(s.slice(0, 4)), Number(s.slice(4, 6)), Number(s.slice(6, 8)));
    }
    if (fmt.order === 'MDY') {
      return toValidIsoDate(Number(s.slice(4, 8)), Number(s.slice(0, 2)), Number(s.slice(2, 4)));
    }
    return toValidIsoDate(Number(s.slice(4, 8)), Number(s.slice(2, 4)), Number(s.slice(0, 2)));
  }

  // Separated components (/, -, .)
  const sepMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(trimmed);
  if (sepMatch) {
    const a = Number(sepMatch[1]);
    const b = Number(sepMatch[2]);
    let year = Number(sepMatch[3]);
    if (sepMatch[3].length === 2) {
      year += year >= 70 ? 1900 : 2000;
    }
    if (fmt.order === 'MDY') {
      return toValidIsoDate(year, a, b);
    }
    return toValidIsoDate(year, b, a);
  }

  return null;
}
