import { useState, type ReactNode } from 'react';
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
  showingPrint,
  details,
}: {
  artwork: TokenArtwork;
  frames: CapturedFrame[];
  frame: CapturedFrame | null;
  pending: boolean;
  onCapture: (frame: CapturedFrame) => void;
  onSelectFrame: (id: string) => void;
  onEscape: () => void;
  showingPrint: boolean;
  details: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const showCapture = !showingPrint || editing || !frame;
  return (
    <>
      <div
        className={`viewer-artwork capture-player${showCapture ? '' : ' is-inactive'}`}
        inert={!showCapture}
        aria-hidden={!showCapture}
      >
        <ArtworkPlayer
          artwork={artwork}
          fit="contain"
          disabled={pending}
          active={showCapture}
          details={details}
          onEscape={onEscape}
          onCapture={(next) => {
            onCapture(next);
            setEditing(false);
          }}
        />
      </div>
      {!showCapture && frame ? (
        <div className="captured-moment">
          <img src={frame.url} alt={`Selected frame for parcel ${artwork.id}`} />
          <button className="text-button" disabled={pending} onClick={() => setEditing(true)}>
            choose another moment
          </button>
        </div>
      ) : null}
      {showingPrint && frames.length ? (
        <div className="captured-frames">
          <div className="frames-heading">
            <span>your frames · {frames.length} / 5</span>
            {frame ? (
              <button
                className="frame-download"
                aria-label="Download artwork"
                title="Download selected frame"
                onClick={() =>
                  downloadFile(
                    frame.blob,
                    `terraform-${artwork.id}-${Math.round(frame.elapsed)}ms.png`,
                  )
                }
              >
                ↓
              </button>
            ) : null}
          </div>
          <div className="frame-strip">
            {frames.map((item, index) => (
              <button
                key={item.id}
                className={frame?.id === item.id ? 'selected' : ''}
                disabled={pending}
                aria-label={`Select captured frame ${index + 1}`}
                aria-pressed={frame?.id === item.id}
                onClick={() => {
                  onSelectFrame(item.id);
                  setEditing(false);
                }}
              >
                <img
                  src={item.url}
                  alt={`Captured at ${(item.elapsed / 1000).toFixed(1)} seconds`}
                />
                <span>{(item.elapsed / 1000).toFixed(1)}s</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {!showCapture ? details : null}
    </>
  );
}
