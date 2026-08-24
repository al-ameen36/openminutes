import {
  useEffect,
  useState,
  useCallback,
  type ReactNode,
  forwardRef,
  type HTMLAttributes,
} from 'react';
import { X } from 'lucide-react';
import { cn } from '~/client/lib/format';
import { usePlatformCapabilities, useReducedMotion } from '~/client/hooks/usePlatform';
import { Portal } from './Portal';

type SheetSize = 'compact' | 'medium' | 'large' | 'full';
type SheetMode = 'bottom' | 'side' | 'center';

interface SheetProps extends HTMLAttributes<HTMLDivElement> {
  isOpen: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  size?: SheetSize;
  mode?: SheetMode;
  preventClose?: boolean;
  showDragHandle?: boolean;
}

export const Sheet = forwardRef<HTMLDivElement, SheetProps>(
  (
    {
      isOpen,
      onClose,
      label,
      children,
      size = 'large',
      mode,
      preventClose = false,
      showDragHandle = true,
      className,
      ...props
    },
    ref,
  ) => {
    const { prefersBottomSheet, prefersSidebar } = usePlatformCapabilities();
    const reducedMotion = useReducedMotion();

    const resolvedMode =
      mode ?? (prefersBottomSheet ? 'bottom' : prefersSidebar ? 'side' : 'center');
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
      if (isOpen) setMounted(true);
    }, [isOpen]);

    const handleKeyDown = useCallback(
      (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !preventClose) onClose();
      },
      [onClose, preventClose],
    );

    useEffect(() => {
      if (!isOpen) return;
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = '';
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [isOpen, handleKeyDown]);

    if (!mounted) return null;
    if (!isOpen) return null;

    const sizeClasses = {
      compact:
        resolvedMode === 'bottom' ? 'max-h-[40vh]' : resolvedMode === 'side' ? 'w-72' : 'max-w-md',
      medium:
        resolvedMode === 'bottom' ? 'max-h-[60vh]' : resolvedMode === 'side' ? 'w-96' : 'max-w-lg',
      large:
        resolvedMode === 'bottom'
          ? 'max-h-[85vh]'
          : resolvedMode === 'side'
            ? 'w-[320px]'
            : 'max-w-[520px]',
      full:
        resolvedMode === 'bottom'
          ? 'max-h-[95vh]'
          : resolvedMode === 'side'
            ? 'w-full'
            : 'max-w-[90vw]',
    };

    const modeClasses = {
      bottom: 'fixed inset-x-0 bottom-0 animate-slide-up',
      side: 'fixed inset-y-0 right-0 animate-slide-right',
      center: 'fixed inset-0 animate-fade-up',
    };

    const backdropClass = cn(
      'fixed inset-0',
      resolvedMode === 'center' ? 'bg-desk-950/80 backdrop-blur-sm' : 'bg-desk-950/60',
    );

    return (
      <Portal>
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4">
          {!preventClose && <div className={backdropClass} onClick={onClose} aria-hidden />}
          <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={cn(
              'relative flex flex-col w-full overflow-hidden rounded-t-2xl border-t border-outline bg-surface glass-strong shadow-raise',
              modeClasses[resolvedMode],
              sizeClasses[size],
              !reducedMotion && 'transition-transform duration-slow',
              className,
            )}
            {...props}
          >
            <div className="flex items-center justify-between border-b border-outline p-4">
              {showDragHandle && resolvedMode === 'bottom' && (
                <div className="mx-auto size-10 flex items-center justify-center">
                  <div className="w-8 h-1 rounded-full bg-outline" />
                </div>
              )}
              <h2 className="font-display text-title-large font-medium text-on-surface flex-1 text-center">
                {label}
              </h2>
              <button
                type="button"
                onClick={onClose}
                disabled={preventClose}
                className="touch-target grid place-items-center rounded-full text-label-tertiary transition-colors hover:text-on-surface hover:bg-surface-container-high disabled:opacity-40"
                aria-label="Close"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">{children}</div>
          </div>
        </div>
      </Portal>
    );
  },
);
Sheet.displayName = 'Sheet';

export const SheetHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('mb-4', className)} {...props}>
      {children}
    </div>
  ),
);
SheetHeader.displayName = 'SheetHeader';

export const SheetTitle = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement>>(
  ({ className, children, ...props }, ref) => (
    <h2
      ref={ref}
      className={cn('font-display text-headline-medium font-medium text-on-surface', className)}
      {...props}
    >
      {children}
    </h2>
  ),
);
SheetTitle.displayName = 'SheetTitle';

export const SheetDescription = forwardRef<
  HTMLParagraphElement,
  HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => (
  <p ref={ref} className={cn('mt-1 text-body-medium text-label-tertiary', className)} {...props}>
    {children}
  </p>
));
SheetDescription.displayName = 'SheetDescription';

export const SheetContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('', className)} {...props}>
      {children}
    </div>
  ),
);
SheetContent.displayName = 'SheetContent';

export const SheetActions = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { align?: 'start' | 'center' | 'end' | 'stretch' }
>(({ className, children, align = 'end', ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'mt-6 flex items-center gap-2 border-t border-outline pt-4',
      align === 'end' && 'justify-end',
      align === 'start' && 'justify-start',
      align === 'center' && 'justify-center',
      align === 'stretch' && 'justify-stretch',
      className,
    )}
    {...props}
  >
    {children}
  </div>
));
SheetActions.displayName = 'SheetActions';
