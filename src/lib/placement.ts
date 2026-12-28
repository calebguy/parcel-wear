import type { Placement } from '../../shared/types';

export const MIN_ARTWORK_SCALE = 0.2;
export const MAX_ARTWORK_SCALE = 1;
export type ArtworkBounds = { x: number; y: number; width: number; height: number };
export const clampPosition = (value: number) => Math.max(0, Math.min(1, value));
export const clampScale = (value: number) =>
  Math.max(MIN_ARTWORK_SCALE, Math.min(MAX_ARTWORK_SCALE, value));

export function placementAt(input: {
  bounds: ArtworkBounds;
  region: ArtworkBounds;
  scale: number;
  fallback: Placement;
}) {
  const { bounds, region, fallback } = input;
  const horizontalSpace = region.width - bounds.width;
  const verticalSpace = region.height - bounds.height;
  const snap = (value: number) => (Math.abs(value - 0.5) < 0.025 ? 0.5 : clampPosition(value));
  return {
    scale: clampScale(input.scale),
    x: horizontalSpace > 0.001 ? snap((bounds.x - region.x) / horizontalSpace) : fallback.x,
    y: verticalSpace > 0.001 ? snap((bounds.y - region.y) / verticalSpace) : fallback.y,
  };
}
