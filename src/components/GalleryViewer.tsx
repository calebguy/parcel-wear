import { useEffect, useRef, type ReactNode } from 'react';

export function GalleryViewer({
  label,
  closeLabel,
  onClose,
  onEscape = onClose,
  pending = false,
  children,
  className = '',
}: {
  label: string;
  closeLabel: string;
  onClose: () => void;
  onEscape?: () => void;
  pending?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('dialog[open]')
      )
        return;
      event.preventDefault();
      onEscape();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [onEscape]);

  return (
    <section className={`parcel-viewer print-moment ${className}`} aria-label={label}>
      <div className="viewer-heading">
        <button ref={close} disabled={pending} onClick={onClose} aria-label={closeLabel}>
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M2 2 30 30M30 2 2 30"
              stroke="currentColor"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </button>
      </div>
      {children}
    </section>
  );
}
