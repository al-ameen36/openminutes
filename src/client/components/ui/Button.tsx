import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '~/client/lib/format';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'tertiary' | 'destructive';
  size?: 'compact' | 'default' | 'large';
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant = 'primary', size = 'default', loading, disabled, children, ...props },
    ref,
  ) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-all',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'touch-target',
        size === 'compact' && 'h-8 px-3 text-label-small',
        size === 'default' && 'h-10 px-4 text-label-large',
        size === 'large' && 'h-12 px-6 text-body-medium',
        variant === 'primary' &&
          'bg-primary text-on-primary hover:bg-primary/90 active:scale-[0.98] elev-2',
        variant === 'secondary' &&
          'bg-surface-container-high text-on-surface border border-outline hover:bg-surface-container-highest active:scale-[0.98]',
        variant === 'tertiary' &&
          'text-on-surface hover:bg-surface-container-high active:scale-[0.98]',
        variant === 'destructive' &&
          'bg-error text-on-error hover:bg-error/90 active:scale-[0.98] elev-2',
        'rounded-btn',
        className,
      )}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';
