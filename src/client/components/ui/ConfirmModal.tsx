import { useEffect, useRef } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { Button } from "./Button";

export function ConfirmModal({
  isOpen,
  title = "Delete workspace?",
  description = "This action cannot be undone. All transcript data and generated minutes for this recording will be permanently deleted.",
  confirmLabel = "Delete",
  isLoading = false,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  title?: string;
  description?: string;
  confirmLabel?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading) {
        onClose();
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-desk-950/80 backdrop-blur-sm transition-opacity"
        onClick={() => !isLoading && onClose()}
        aria-hidden
      />

      {/* Modal Container */}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="fade-up relative w-full max-w-md overflow-hidden rounded-3xl border border-desk-line bg-desk-900 p-6 shadow-raise text-white"
      >
        <div className="flex items-start gap-4">
          <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-berry-500/30 bg-berry-500/10 text-berry-400">
            <AlertTriangle className="size-5" aria-hidden />
          </div>
          <div className="space-y-1.5">
            <h3
              id="confirm-modal-title"
              className="font-display text-lg font-medium text-white"
            >
              {title}
            </h3>
            <p className="text-sm leading-relaxed text-desk-400">
              {description}
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            disabled={isLoading}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            loading={isLoading}
            onClick={onConfirm}
            className="border-berry-500/40 bg-berry-500/20 text-berry-200 hover:bg-berry-500/30 hover:border-berry-500/60"
          >
            {!isLoading && <Trash2 className="size-4 mr-1.5" aria-hidden />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
