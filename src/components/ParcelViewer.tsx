import { useEffect, useRef } from 'react';
import type { TokenArtwork } from '../../shared/types';
import { NativeArtwork } from './NativeArtwork';

export function ParcelViewer({
  tokenId,
  artwork,
  error,
  onClose,
  onRetry,
  onPrint,
}: {
  tokenId: number;
  artwork: TokenArtwork | null;
  error: string;
  onClose: () => void;
  onRetry: () => void;
  onPrint: () => void;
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
      onClose();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [onClose]);

  return (
    <section className="parcel-viewer" aria-label={`Viewing parcel ${tokenId}`}>
      <div className="viewer-heading">
        <button ref={close} onClick={onClose} aria-label="Close parcel viewer">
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
      {artwork ? (
        <div className="viewer-artwork">
          <NativeArtwork key={artwork.id} artwork={artwork} fit="contain" onEscape={onClose} />
        </div>
      ) : error ? (
        <div className="viewer-loading">
          <p role="alert">{error}</p>
          <button onClick={onRetry}>try again</button>
        </div>
      ) : (
        <div
          className="viewer-loading viewer-loading-skeleton"
          role="status"
          aria-label="Loading artwork"
        >
          <span className="parcel-skeleton" aria-hidden="true" />
        </div>
      )}
      <div className="viewer-details">
        <div className="viewer-caption">
          <h1>parcel #{tokenId}</h1>
          {artwork?.location ? <span>{artwork.location.replace(/^level\b/i, 'lvl')}</span> : null}
        </div>
        <button className="viewer-print" onClick={onPrint} disabled={!artwork}>
          make a print ↗
        </button>
      </div>
    </section>
  );
}
