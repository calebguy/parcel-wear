import { ParcelDetails } from './ParcelDetails';
import { GalleryViewer } from './GalleryViewer';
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
  frame,
  pending,
  preparingCapture,
  onCapture,
}: {
  tokenId: number;
  artwork: TokenArtwork | null;
  error: string;
  onClose: () => void;
  onEscape: () => void;
  onRetry: () => void;
  frame: CapturedFrame | null;
  pending: boolean;
  preparingCapture: boolean;
  onCapture: (frame: CapturedFrame) => void;
}) {
  const details = <ParcelDetails tokenId={tokenId} location={artwork?.location} />;

  return (
    <GalleryViewer
      label={`Viewing parcel ${tokenId}`}
      closeLabel="Close parcel viewer"
      onClose={onClose}
      onEscape={onEscape}
      pending={pending}
    >
      {artwork ? (
        <PrintCapture
          artwork={artwork}
          frame={frame}
          pending={pending}
          preparingCapture={preparingCapture}
          onCapture={onCapture}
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
    </GalleryViewer>
  );
}
