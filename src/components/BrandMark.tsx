import { useAppStore } from '../stores/useAppStore.ts';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export function BrandMark({ size = 'md', showText = true }: BrandMarkProps) {
  const branding = useAppStore((s) => s.branding);
  const name = branding.nama_perusahaan || 'TOKO';

  const dim =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-xl' : 'w-9 h-9 rounded-xl';
  const textClass =
    size === 'sm'
      ? 'text-base font-bold'
      : size === 'lg'
        ? 'text-2xl font-extrabold'
        : 'text-lg font-bold';

  return (
    <div className="flex items-center gap-3 min-w-0">
      {branding.logo_data ? (
        <div className={`${dim} shrink-0 overflow-hidden bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center p-0.5`}>
          <img
            src={branding.logo_data}
            alt={`Logo ${name}`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>
      ) : (
        <div
          className={`${dim} shrink-0 bg-gradient-to-br from-[#1565C0] to-[#42A5F5] text-white flex items-center justify-center shadow-sm shadow-blue-900/15`}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.1">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 9l1.5-4.5h15L21 9M3 9h18M5 9v10a1 1 0 001 1h12a1 1 0 001-1V9M9 20v-6h6v6" />
          </svg>
        </div>
      )}
      {showText && (
        <span className={`font-display tracking-tight text-slate-900 dark:text-slate-100 truncate ${textClass}`}>
          {name}
        </span>
      )}
    </div>
  );
}
