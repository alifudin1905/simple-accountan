import {
  formatDateByRegion,
  formatDateTimeByRegion,
  getTodayLocalIso,
} from '../../shared/dateLocale.ts';
import { getEffectiveDateRegion } from '../stores/useAppStore.ts';

export function formatRupiah(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return 'Rp 0';
  const rounded = Math.round(num);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function formatAngka(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return '0';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(num);
}

export function formatTanggal(input: string | Date | null | undefined): string {
  return formatDateByRegion(input, getEffectiveDateRegion());
}

export function formatWaktu(input: string | Date | null | undefined): string {
  return formatDateTimeByRegion(input, getEffectiveDateRegion());
}

export function todayLocalIso(): string {
  return getTodayLocalIso();
}
