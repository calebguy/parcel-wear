import { useEffect, useRef } from 'react';
import type { TokenArtwork } from '../../shared/types';
import { PrintCapture } from './PrintCapture';
import type { CapturedFrame } from '../lib/print';

export function ParcelViewer({
  tokenId,
  artwork,
  error,
  onClose,
  onEscape,
  onRetry,
  onPrint,
  hasDraft = false,
  frames,
  frame,
  pending,
  showingPrint,
  onCapture,
  onSelectFrame,
}: {
  tokenId: number;
  artwork: TokenArtwork | null;
  error: string;
  onClose: () => void;
  onEscape: () => void;
  onRetry: () => void;
  onPrint: () => void;
  hasDraft?: boolean;
  frames: CapturedFrame[];
  frame: CapturedFrame | null;
  pending: boolean;
  showingPrint: boolean;
  onCapture: (frame: CapturedFrame) => void;
  onSelectFrame: (id: string) => void;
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

  const details = (
    <div className="viewer-details">
      <div className="viewer-caption moment-heading">
        <h1 className="parcel-selector">
          <a
            href={`https://terraformexplorer.xyz/tokens/${tokenId}`}
            target="_blank"
            rel="noopener noreferrer"
            title="View on Terraform Explorer (opens in a new tab)"
          >
            Parcel #{tokenId}
          </a>
        </h1>
        {artwork?.location ? (
          <span className="parcel-location">{artwork.location.replace(/^level\b/i, 'lvl')}</span>
        ) : null}
      </div>
      {hasDraft && !showingPrint ? (
        <button className="viewer-print" onClick={onPrint}>
          resume print ↗
        </button>
      ) : null}
    </div>
  );

  return (
    <section className="parcel-viewer print-moment" aria-label={`Viewing parcel ${tokenId}`}>
      <div className="viewer-heading">
        <button ref={close} disabled={pending} onClick={onClose} aria-label="Close parcel viewer">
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
        <PrintCapture
          artwork={artwork}
          frames={frames}
          frame={frame}
          pending={pending}
          onCapture={onCapture}
          onSelectFrame={onSelectFrame}
          onEscape={onEscape}
          details={details}
        />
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
      {!artwork ? details : null}
    </section>
  );
}
