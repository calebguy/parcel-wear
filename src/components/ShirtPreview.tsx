import type { CapturedFrame } from '../lib/print';
import type { Placement } from '../../shared/types';
import { fitArtwork } from '../lib/print';
import { getShirtPhoto } from '../lib/shirt-photos';

const PHOTO_SIZE = 2048;
const PHOTO_PRINT_WIDTH = 600;
const PHOTO_PRINT_TOP = { front: 570, back: 480 };

export function ShirtPreview({
  frame,
  color,
  photoColor,
  ratio,
  placement: settings,
  side,
}: {
  frame: CapturedFrame | null;
  color: string;
  photoColor?: string;
  ratio: number;
  placement: Placement;
  side: 'front' | 'back';
}) {
  const photo = getShirtPhoto(photoColor, side);
  const region = photo
    ? {
        x: (PHOTO_SIZE - PHOTO_PRINT_WIDTH) / 2,
        y: PHOTO_PRINT_TOP[side],
        width: PHOTO_PRINT_WIDTH,
        height: PHOTO_PRINT_WIDTH / ratio,
      }
    : { x: 183, y: 213, width: 234, height: 234 / ratio };
  const placement = frame
    ? fitArtwork({
        width: region.width,
        height: region.height,
        imageWidth: frame.width,
        imageHeight: frame.height,
        placement: settings,
      })
    : null;
  return (
    <svg
      className={`shirt${photo ? ' shirt-photo' : ''}`}
      viewBox={photo ? '200 240 1648 1540' : '0 0 600 700'}
      role="img"
      aria-label={
        frame ? 'Shirt placement preview using your captured frame' : 'Blank shirt preview'
      }
    >
      <g>
        {photo ? (
          <image href={photo} width={PHOTO_SIZE} height={PHOTO_SIZE} />
        ) : (
          <>
            <path
              d="M222 105 Q300 139 378 105 L455 143 554 242 480 321 428 278 436 603 Q300 626 164 603 L172 278 120 321 46 242 145 143Z"
              fill={color}
              stroke="#000"
              strokeOpacity=".12"
            />
            {side === 'front' ? (
              <path d="M226 109 Q300 190 374 109 Q300 141 226 109Z" fill="#000" opacity=".18" />
            ) : null}
            <path
              d={
                side === 'front'
                  ? 'M226 109 Q300 190 374 109 M174 278 181 176 M428 278 419 176 M166 591 Q300 612 434 591'
                  : 'M226 109 Q300 153 374 109 M174 278 181 176 M428 278 419 176 M166 591 Q300 612 434 591'
              }
              fill="none"
              stroke="#888"
              strokeOpacity=".35"
              strokeWidth="2"
            />
          </>
        )}
        <rect
          className="shirt-print-boundary"
          x={region.x}
          y={region.y}
          width={region.width}
          height={region.height}
          fill="none"
          stroke="#78836a"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
        {frame && placement ? (
          <image
            className="shirt-print-artwork"
            href={frame.url}
            x={region.x + placement.x}
            y={region.y + placement.y}
            width={placement.width}
            height={placement.height}
            opacity={photo ? 0.97 : 1}
          />
        ) : null}
      </g>
    </svg>
  );
}
