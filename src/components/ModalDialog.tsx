import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose?: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  dismissible?: boolean;
}

/**
 * Accessible modal built on native <dialog> + showModal() (per modern-web-guidance: dialog).
 * No manual focus trap, no role="dialog", no aria-modal, no body overflow locking.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  children,
  wide = false,
  dismissible = true,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleCancel = (e: Event) => {
      if (!dismissible) {
        e.preventDefault();
        return;
      }
      onClose?.();
    };

    const handleClose = () => {
      dialog.returnValue = '';
      if (open) onClose?.();
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
    };
  }, [dismissible, onClose, open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={wide ? 'dialog-wide w-full' : 'w-full'}
      {...({ closedby: dismissible ? 'closerequest' : 'none' } as Record<string, string>)}
    >
      <div className="flex max-h-[min(90dvh,860px)] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--surface-border)] px-5 py-4 sm:px-6">
          <h1 id={titleId} className="text-lg font-bold leading-tight text-[var(--text-primary)]">
            {title}
          </h1>
          {dismissible && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--surface-border)] text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      </div>
    </dialog>
  );
}
