import { IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import { Calendar } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import {
  formatDateInputByRegion,
  parseRegionalDateInput,
  resolveDateFormat,
} from '../../shared/dateLocale.ts';
import { useAppStore } from '../stores/useAppStore.ts';

interface RegionalDateFieldProps {
  label: string;
  value: string;
  onChange: (isoDate: string) => void;
  size?: 'small' | 'medium';
  fullWidth?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  helperText?: string;
  className?: string;
}

export function RegionalDateField({
  label,
  value,
  onChange,
  size = 'small',
  fullWidth,
  disabled = false,
  allowClear = false,
  inputRef,
  onKeyDown,
  helperText,
  className,
}: RegionalDateFieldProps) {
  const systemRegion = useAppStore((s) => s.branding.date_region);
  const deviceRegion = useAppStore((s) => s.deviceDateRegion);
  const effectiveRegion = deviceRegion !== 'system' ? deviceRegion : systemRegion || 'auto';

  const resolved = useMemo(() => resolveDateFormat(effectiveRegion), [effectiveRegion]);
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => formatDateInputByRegion(value, effectiveRegion));
  const nativePickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!focused) {
      setText(formatDateInputByRegion(value, effectiveRegion));
    }
  }, [value, effectiveRegion, focused]);

  const commitText = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (allowClear) {
        onChange('');
        setText('');
      } else {
        setText(formatDateInputByRegion(value, effectiveRegion));
      }
      return;
    }
    const parsed = parseRegionalDateInput(trimmed, effectiveRegion);
    if (parsed) {
      onChange(parsed);
      setText(formatDateInputByRegion(parsed, effectiveRegion));
    } else {
      setText(formatDateInputByRegion(value, effectiveRegion));
    }
  };

  const openNativePicker = () => {
    if (disabled) return;
    const el = nativePickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
        return;
      }
    } catch {
      // fallback below
    }
    el.click();
  };

  return (
    <div className={`relative ${fullWidth ? 'w-full' : ''} ${className || ''}`}>
      <TextField
        label={label}
        size={size}
        fullWidth={fullWidth}
        disabled={disabled}
        value={text}
        placeholder={resolved.inputPatternLabel.toLowerCase()}
        inputRef={inputRef}
        helperText={helperText}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onBlur={() => {
          setFocused(false);
          commitText(text);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (!next.trim() && allowClear) {
            onChange('');
            return;
          }
          if (/\d{4}/.test(next)) {
            const parsed = parseRegionalDateInput(next, effectiveRegion);
            if (parsed) onChange(parsed);
          }
        }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') {
            commitText(text);
          }
          onKeyDown?.(e);
        }}
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: {
            className: 'font-tabular',
            inputMode: 'numeric',
          },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <Tooltip title={`Pilih tanggal (${resolved.inputPatternLabel})`}>
                  <span>
                    <IconButton
                      size="small"
                      edge="end"
                      tabIndex={-1}
                      disabled={disabled}
                      aria-label={`Pilih ${label}`}
                      onClick={openNativePicker}
                    >
                      <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    </IconButton>
                  </span>
                </Tooltip>
              </InputAdornment>
            ),
          },
        }}
      />
      <input
        ref={nativePickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ''}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value);
            setText(formatDateInputByRegion(e.target.value, effectiveRegion));
          }
        }}
        className="sr-only pointer-events-none"
      />
    </div>
  );
}
