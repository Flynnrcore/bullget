import { useCallback, useRef, useState } from 'react';
import './ConfirmDialog.css';

type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

export const useConfirmDialog = () => {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const confirm = useCallback(
    (nextOptions: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setOptions(nextOptions);
      }),
    [],
  );

  const close = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setOptions(null);
  }, []);

  const dialog = options ? (
    <div
      className="confirm-dialog__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close(false);
      }}
    >
      <section
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        onKeyDown={(event) => {
          if (event.key === 'Escape') close(false);
        }}
      >
        <div className="confirm-dialog__mark" aria-hidden="true">
          !
        </div>
        <h2 id="confirm-dialog-title">{options.title}</h2>
        <p id="confirm-dialog-message">{options.message}</p>
        <div className="confirm-dialog__actions">
          <button type="button" className="confirm-dialog__cancel" onClick={() => close(false)}>
            {options.cancelLabel ?? 'Отмена'}
          </button>
          <button
            type="button"
            autoFocus
            className={
              options.danger === false
                ? 'confirm-dialog__submit'
                : 'confirm-dialog__submit is-danger'
            }
            onClick={() => close(true)}
          >
            {options.confirmLabel ?? 'Подтвердить'}
          </button>
        </div>
      </section>
    </div>
  ) : null;

  return { confirm, confirmDialog: dialog };
};
