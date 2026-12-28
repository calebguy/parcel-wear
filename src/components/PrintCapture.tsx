import type { ReactNode } from 'react';
import type { TokenArtwork } from '../../shared/types';
import { downloadFile, type CapturedFrame } from '../lib/print';
import { ArtworkPlayer } from './ArtworkPlayer';

export function PrintCapture({
  artwork,
  frame,
  pending,
  preparingCapture,
  onCapture,
  onEscape,
  details,
}: {
  artwork: TokenArtwork;
  frame: CapturedFrame | null;
  pending: boolean;
  preparingCapture: boolean;
  onCapture: (frame: CapturedFrame) => void;
  onEscape: () => void;
  details: ReactNode;
}) {
  return (
    <>
      <div className="viewer-artwork capture-player">
        <ArtworkPlayer
          artwork={artwork}
          fit="contain"
          disabled={pending}
          preparingCapture={preparingCapture}
          details={details}
          onEscape={onEscape}
          onCapture={onCapture}
          onDownload={
            frame
              ? () =>
                  downloadFile(
                    frame.blob,
                    `terraform-${artwork.id}-${Math.round(frame.elapsed)}ms.png`,
                  )
              : undefined
          }
        />
      </div>
      <span className="sr-only capture-status" role="status">
        {frame ? `Captured at ${(frame.elapsed / 1000).toFixed(1)} seconds for your print.` : ''}
      </span>
    </>
  );
}
