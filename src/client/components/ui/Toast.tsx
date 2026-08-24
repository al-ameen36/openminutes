import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type HTMLAttributes,
} from 'react';
import { X, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { cn } from '~/client/lib/format';
import { useReducedMotion } from '~/client/hooks/usePlatform';
import { Portal } from './Portal';

type ToastVariant = 'default' | 'success' | 'warning' | 'error' | 'info';

interface ToastData {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  action?: ReactNode;
  duration?: number;
}

interface ToastProps extends HTMLAttributes<HTMLDivElement> {
  variant?: ToastVariant;
  title: string;
  description?: string;
  action?: ReactNode;
  onClose: () => void;
  duration?: number;
}

export const Toast = ({
  className: _className,
  variant = 'default',
  title,
  description,
  action,
  onClose,
  duration = 5000,
}: ToastProps) => {
  const [visible, setVisible] = useState(true);
  const [mounted, setMounted] = useState(true);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (duration <= 0) return;
    const timer = setTimeout(() => setVisible(false), duration);
    return () => clearTimeout(timer);
  }, [duration]);

  useEffect(() => {
    if (!visible) {
      const timer = setTimeout(() => onClose(), reducedMotion ? 50 : 250);
      return () => clearTimeout(timer);
    }
  }, [visible, onClose, reducedMotion]);

  useEffect(() => {
    if (!visible) {
      const timer = setTimeout(() => setMounted(false), reducedMotion ? 50 : 250);
      return () => clearTimeout(timer);
    } else {
      setMounted(true);
    }
  }, [visible, reducedMotion]);

  if (!mounted) return null;

  const variantStyles = {
    default: 'bg-surface-container-high border border-outline',
    success: 'bg-tertiary-container border border-tertiary/30 text-on-tertiary-container',
    warning: 'bg-warning-container border border-warning/30 text-on-warning-container',
    error: 'bg-error-container border border-error/30 text-on-error-container',
    info: 'bg-primary-container border border-primary/30 text-on-primary-container',
  };

  const variantIcons = {
    default: <Info className="size-4 shrink-0" aria-hidden />,
    success: <CheckCircle2 className="size-4 shrink-0" aria-hidden />,
    warning: <AlertTriangle className="size-4 shrink-0" aria-hidden />,
    error: <AlertTriangle className="size-4 shrink-0" aria-hidden />,
    info: <Info className="size-4 shrink-0" aria-hidden />,
  };

  return (
    <Portal>
      <div
        role="alert"
        aria-live="polite"
        className={cn(
          'fixed bottom-4 right-4 z-50 flex items-start gap-3 w-full max-w-sm animate-slide-up',
          'glass-strong p-4 shadow-elevation-3',
          variantStyles[variant],
          _className,
        )}
      >
        <div className="flex-shrink-0 mt-0.5 text-on-surface-variant">{variantIcons[variant]}</div>
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-body-medium">{title}</h4>
          {description && (
            <p className="mt-1 text-body-small text-on-surface-variant">{description}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {action && <span className="flex-shrink-0">{action}</span>}
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="touch-target grid place-items-center rounded-full text-on-surface-variant transition-colors hover:text-on-surface hover:bg-surface-container-high"
            aria-label="Dismiss"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </Portal>
  );
};

interface ToastContextValue {
  showToast: (data: Omit<ToastData, 'id'>) => string;
}

const ToastContext = createContext<ToastContextValue | null>(null);

interface ToastProviderProps {
  children: ReactNode;
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastData[]>([]);

  const showToast = (toast: Omit<ToastData, 'id'>) => {
    const id = Math.random().toString(36).slice(2);
    const newToast = { ...toast, id };
    setToasts((prev) => [...prev, newToast]);
    return id;
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <Portal>
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <Toast
              key={toast.id}
              variant={toast.variant}
              title={toast.title}
              description={toast.description}
              action={toast.action}
              onClose={() => dismissToast(toast.id)}
              duration={toast.duration}
              className="pointer-events-auto"
            />
          ))}
        </div>
      </Portal>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}
