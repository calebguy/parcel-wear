import type { CapturedFrame } from '../lib/print';
import type { Placement } from '../../shared/types';
import { fitArtwork } from '../lib/print';

export function ShirtPreview({
  frame,
  color,
  ratio,
  placement: settings,
  side,
}: {
  frame: CapturedFrame | null;
  color: string;
  ratio: number;
  placement: Placement;
  side: 'front' | 'back';
}) {
  const region = { x: 183, y: 213, width: 234, height: 234 / ratio };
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
      className="shirt"
      viewBox="0 0 600 700"
      role="img"
      aria-label={
        frame ? 'Shirt placement preview using your captured frame' : 'Blank shirt preview'
      }
    >
      <defs>
        <linearGradient id="fabric" x1="0" x2="1">
          <stop stopColor="#000" stopOpacity=".1" />
          <stop offset=".25" stopColor="#fff" stopOpacity=".06" />
          <stop offset=".65" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".17" />
        </linearGradient>
        <filter id="shadow">
          <feDropShadow dx="0" dy="20" stdDeviation="18" floodOpacity=".12" />
        </filter>
      </defs>
      <g filter="url(#shadow)">
        <path
          d="M222 105 Q300 139 378 105 L455 143 554 242 480 321 428 278 436 603 Q300 626 164 603 L172 278 120 321 46 242 145 143Z"
          fill={color}
          stroke="#000"
          strokeOpacity=".12"
        />
        <path
          d="M222 105 Q300 139 378 105 L455 143 554 242 480 321 428 278 436 603 Q300 626 164 603 L172 278 120 321 46 242 145 143Z"
          fill="url(#fabric)"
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
        <rect
          x={region.x}
          y={region.y}
          width={region.width}
          height={region.height}
          fill="none"
          stroke="#78836a"
          strokeDasharray="3 5"
          opacity=".4"
        />
        {frame && placement ? (
          <image
            href={frame.url}
            x={region.x + placement.x}
            y={region.y + placement.y}
            width={placement.width}
            height={placement.height}
          />
        ) : (
          <rect
            x="235"
            y="248"
            width="130"
            height="187"
            fill="none"
            stroke="#888"
            strokeDasharray="3 6"
            opacity=".5"
          />
        )}
      </g>
    </svg>
  );
}
