import { useEffect, useRef, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { usePrintPanelDrag } from './usePrintPanelDrag';

export function PrintPanel({
  children,
  header,
  onClose,
}: {
  children: ReactNode;
  header: ReactNode;
  onClose: () => void;
}) {
  const { height, handleProps } = usePrintPanelDrag();
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : document.querySelector<HTMLButtonElement>('.transport .capture');
    const element = panel.current;
    close.current?.focus({ preventScroll: true });
    return () => {
      if (element?.contains(document.activeElement) || document.activeElement === document.body)
        (opener?.isConnected
          ? opener
          : document.querySelector<HTMLButtonElement>('.transport .capture')
        )?.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <aside
      ref={panel}
      className="print-panel"
      style={{ '--print-panel-height': `${height}dvh` } as CSSProperties}
      role="dialog"
      aria-label="your print"
    >
      <div className="print-panel-handle" {...handleProps}>
        <span aria-hidden="true" />
      </div>
      <div className="print-panel-heading">
        {header}
        <button ref={close} type="button" onClick={onClose} aria-label="Close print panel">
          <svg viewBox="0 0 32 32" width="24" height="24" fill="none" aria-hidden="true">
            <path d="M2 2 30 30M30 2 2 30" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
      </div>
      <div className="print-panel-content">{children}</div>
    </aside>,
    document.body,
  );
}
