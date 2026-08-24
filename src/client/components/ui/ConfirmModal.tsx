import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

export function ConfirmModal({
  isOpen,
  title = 'Delete workspace?',
  description = 'This action cannot be undone. All transcript data and generated minutes for this recording will be permanently deleted.',
  confirmLabel = 'Delete',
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
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      label="Confirmation"
      maxWidth="max-w-md"
      preventClose={isLoading}
    >
      <div className="flex items-start gap-4">
        <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-berry-500/30 bg-berry-500/10 text-berry-400">
          <AlertTriangle className="size-5" aria-hidden />
        </div>
        <div className="space-y-1.5">
          <h3 className="font-display text-lg font-medium text-white">{title}</h3>
          <p className="text-sm leading-relaxed text-desk-400">{description}</p>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-3">
        <Button type="button" variant="tertiary" disabled={isLoading} onClick={onClose}>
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
    </Modal>
  );
}
