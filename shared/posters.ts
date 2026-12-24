import type { PrintRegion } from './types';

export const POSTER_TEMPLATE_ID = 'pro_15bc29bc8a324d449d';
const POSTER_DPI = 300;
// Full-region calibration mockups verified for this template and these portrait sizes.
export const POSTER_SIZES = [
  { name: '5" x 7"', width: 5, height: 7 },
  { name: '12" x 18"', width: 12, height: 18 },
  { name: '18" x 24"', width: 18, height: 24 },
] as const;

export function posterRegion(size: string): PrintRegion | undefined {
  const paper = POSTER_SIZES.find((paper) => paper.name === size);
  if (!paper) return undefined;
  return {
    id: 'default',
    side: 'print',
    width: paper.width * POSTER_DPI,
    height: paper.height * POSTER_DPI,
  };
}
