import type { ReactNode } from 'react';
import type { TokenArtwork } from '../../shared/types';
import { downloadFile, type CapturedFrame } from '../lib/print';
import { ArtworkPlayer } from './ArtworkPlayer';

export function PrintCapture({
  artwork,
  frames,
  frame,
  pending,
  onCapture,
  onSelectFrame,
  onEscape,
  details,
}: {
  artwork: TokenArtwork;
  frames: CapturedFrame[];
  frame: CapturedFrame | null;
  pending: boolean;
  onCapture: (frame: CapturedFrame) => void;
  onSelectFrame: (id: string) => void;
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
          details={details}
          onEscape={onEscape}
          onCapture={onCapture}
        />
      </div>
      <div className="captured-frames" aria-label="Captured frames" hidden={!frames.length}>
        <span className="sr-only" role="status">
          {frames.length ? `${frames.length} captured frames. Select a frame to make a print.` : ''}
        </span>
        {frame ? (
          <button
            className="frame-download"
            aria-label="Download artwork"
            title="Download selected frame"
            onClick={() =>
              downloadFile(frame.blob, `terraform-${artwork.id}-${Math.round(frame.elapsed)}ms.png`)
            }
          >
            ↓
          </button>
        ) : null}
        <div className="frame-strip">
          {frames.map((item, index) => (
            <button
              key={item.id}
              className={frame?.id === item.id ? 'selected' : ''}
              disabled={pending && frame?.id !== item.id}
              aria-label={`Select captured frame ${index + 1}`}
              title={`Make a print · ${(item.elapsed / 1000).toFixed(1)}s`}
              aria-haspopup="dialog"
              aria-pressed={frame?.id === item.id}
              onClick={() => onSelectFrame(item.id)}
            >
              <img src={item.url} alt={`Captured at ${(item.elapsed / 1000).toFixed(1)} seconds`} />
              <span>{(item.elapsed / 1000).toFixed(1)}s</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
