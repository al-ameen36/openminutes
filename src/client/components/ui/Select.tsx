import { useState, useRef, useEffect, useId, type ReactNode, type HTMLAttributes } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from '~/client/lib/format';
import { Portal } from './Portal';

interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  icon?: ReactNode;
}

type SelectTriggerProps = HTMLAttributes<HTMLButtonElement> & {
  placeholder?: string;
  value?: string;
  options: SelectOption[];
  onChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  label?: string;
  fullWidth?: boolean;
};

export const SelectTrigger = ({
  className,
  placeholder = 'Select…',
  value,
  options,
  onChange,
  disabled,
  required,
  error,
  label,
  fullWidth = true,
}: SelectTriggerProps) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const selectedOption = options.find((o) => o.value === value);

  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (triggerRef.current && !triggerRef.current.contains(e.target as Node)) {
        if (contentRef.current && !contentRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={cn('relative', fullWidth && 'w-full')}>
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-label-large font-medium text-on-surface">
          {label}
          {required && (
            <span className="text-error ml-0.5" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'w-full h-10 rounded-input bg-surface-container-highest',
          'border border-outline',
          'px-3 py-0 text-left text-body-medium',
          'outline-none transition-all duration-fast',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'focus:border-primary focus:ring-2 focus:ring-primary/20',
          'hover:border-label-tertiary',
          error && 'border-error focus:border-error focus:ring-error/20',
          className,
        )}
      >
        <span className={cn('flex-1 truncate', value ? 'text-on-surface' : 'text-label-tertiary')}>
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 ml-2 text-label-tertiary transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>

      {error && (
        <p role="alert" className="mt-1.5 text-label-small text-error">
          {error}
        </p>
      )}

      {open && (
        <Portal>
          <div
            ref={contentRef}
            id={`${id}-listbox`}
            role="listbox"
            aria-label={label ?? 'Select an option'}
            className="fixed z-50 mt-1 w-full max-h-60 overflow-auto rounded-input bg-surface-container-highest border border-outline elev-3 p-1.5"
          >
            {options.map((option) => (
              <button
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled}
                disabled={option.disabled || disabled}
                onClick={() => {
                  if (!option.disabled && !disabled) {
                    onChange?.(option.value);
                    setOpen(false);
                  }
                }}
                className={cn(
                  'w-full flex items-center gap-2 rounded-md px-3 py-2 text-body-medium text-on-surface',
                  'transition-colors duration-instant',
                  'hover:bg-surface-container focus:bg-surface-container',
                  option.value === value && 'bg-primary/10 text-primary',
                  option.disabled && 'opacity-50 cursor-not-allowed',
                )}
              >
                {option.icon && <span className="size-4 shrink-0">{option.icon}</span>}
                <span className="flex-1 truncate">{option.label}</span>
                {option.value === value && (
                  <Check className="size-4 shrink-0 text-primary" aria-hidden />
                )}
              </button>
            ))}
          </div>
        </Portal>
      )}
    </div>
  );
};
SelectTrigger.displayName = 'SelectTrigger';

export const Select = {
  Trigger: SelectTrigger,
  Option: ({ label, disabled, icon }: SelectOption) => (
    <button
      role="option"
      aria-disabled={disabled}
      disabled={disabled}
      className={cn(
        'w-full flex items-center gap-2 rounded-md px-3 py-2 text-body-medium text-on-surface',
        'transition-colors duration-instant',
        'hover:bg-surface-container focus:bg-surface-container',
        disabled && 'opacity-50 cursor-not-allowed',
      )}
    >
      {icon && <span className="size-4 shrink-0">{icon}</span>}
      <span className="flex-1 truncate">{label}</span>
    </button>
  ),
};
