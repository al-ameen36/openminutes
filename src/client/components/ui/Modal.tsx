import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Dark scrim + card wrapper for overlays (sign-in, add-recording, …). */
export function Modal({
  isOpen,
  onClose,
  label,
  children,
  maxWidth = 'max-w-[520px]',
  preventClose = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  maxWidth?: string;
  preventClose?: boolean;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !preventClose) onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, preventClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-desk-950/80 backdrop-blur-sm"
        onClick={() => !preventClose && onClose()}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`fade-up relative max-h-[90dvh] w-full overflow-y-auto rounded-3xl border border-desk-line bg-desk-900 p-6 text-white shadow-raise ${maxWidth}`}
      >
        <button
          type="button"
          onClick={() => !preventClose && onClose()}
          disabled={preventClose}
          aria-label="Close"
          className="absolute right-4 top-4 z-10 grid size-8 place-items-center rounded-full text-desk-400 transition-colors hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <X className="size-4" aria-hidden />
        </button>
        {children}
      </div>
    </div>
  );
}
