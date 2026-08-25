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
        size === 'compact' && 'h-8 px-3 text-xs',
        size === 'default' && 'h-10 px-4 text-sm',
        size === 'large' && 'h-12 px-6 text-sm',
        variant === 'primary' &&
          'rounded-2xl bg-amber-400 text-[#090A0F] hover:bg-amber-300 active:scale-[0.98] shadow-[0_0_25px_-5px_rgba(251,191,36,0.25)]',
        variant === 'secondary' &&
          'rounded-2xl border border-white/10 bg-white/[0.05] text-white backdrop-blur-xl hover:border-white/20 hover:bg-white/[0.08] active:scale-[0.98]',
        variant === 'tertiary' &&
          'rounded-2xl text-slate-300 hover:bg-white/[0.05] hover:text-white active:scale-[0.98]',
        variant === 'destructive' &&
          'rounded-2xl bg-rose-500 text-white hover:bg-rose-600 active:scale-[0.98]',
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
