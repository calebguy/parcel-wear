import type { Placement, PrintRegion } from '../../shared/types';
import { capturedBackground, fitArtwork, type CapturedFrame } from '../lib/print';

export function PosterPreview({
  frame,
  region,
  placement,
}: {
  frame: CapturedFrame | null;
  region: PrintRegion;
  placement: Placement;
}) {
  const bounds = frame
    ? fitArtwork({
        ...region,
        placement,
        imageWidth: frame.width,
        imageHeight: frame.height,
      })
    : null;
  return (
    <svg
      className="poster"
      viewBox={`0 0 ${region.width} ${region.height}`}
      role="img"
      aria-label={
        frame ? 'Poster placement preview using your captured frame' : 'Blank poster preview'
      }
    >
      <rect width={region.width} height={region.height} fill="#fff" />
      <rect width={region.width} height={region.height} fill={capturedBackground(frame)} />
      {frame && bounds ? <image href={frame.url} {...bounds} /> : null}
    </svg>
  );
}
