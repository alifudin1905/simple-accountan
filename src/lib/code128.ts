// Standard ISO/IEC 15417 Code 128 bar/space width patterns (0..106)
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

export interface BarcodeBar {
  x: number;
  w: number;
}

export interface EncodedCode128 {
  text: string;
  bars: BarcodeBar[];
  totalModules: number;
  checksum: number;
}

/**
 * Mengenkode string ASCII printable (0x20..0x7E) menjadi bar Code 128B siap render SVG/PDF.
 */
export function encodeCode128B(rawText: string): EncodedCode128 | null {
  const cleaned = rawText.trim();
  if (!cleaned) return null;

  // Map unsupported characters outside ASCII 32..126 safely or reject empty
  const values: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code < 32 || code > 126) {
      return null;
    }
    values.push(code - 32);
  }

  let sum = START_CODE_B;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i] * (i + 1);
  }
  const checksum = sum % 103;

  const symbolIndices = [START_CODE_B, ...values, checksum, STOP_CODE];
  const bars: BarcodeBar[] = [];
  let cursor = 0;

  for (const symIdx of symbolIndices) {
    const pattern = CODE128_PATTERNS[symIdx];
    for (let pos = 0; pos < pattern.length; pos += 1) {
      const width = Number(pattern[pos]);
      const isBar = pos % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  return {
    text: cleaned,
    bars,
    totalModules: cursor,
    checksum,
  };
}
