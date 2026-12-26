import type { Mockup } from './types';

export const COMFORT_COLORS_TEMPLATE_ID = 'pro_8be1acca2fe7403f89';

// Fourthwall's DTG style is not a people/no-people label. These layouts were
// checked against this template's rendered front, back, and product galleries.
const FRONT_REGIONS = [
  'front',
  'front',
  'front_large',
  'front',
  'front_large',
  'front',
  'front_large',
  'sleeve_right',
  'sleeve_right',
  'sleeve_right',
  'sleeve_left',
  'sleeve_left',
];
const BACK_REGIONS = [
  'back',
  'back',
  'back',
  'back_large',
  'back_large',
  'sleeve_right',
  'label_outside',
  'label_outside',
  'label_outside',
  'label_outside',
];
const PRODUCT_ONLY_POSITIONS = new Set([1, 2, 3, 6, 7, 8, 9, 10, 13, 16, 17, 18, 19, 20]);
const PRODUCT_IMAGE_COUNT = 22;
// Catalog photo 19 is view 16 in the interleaved two-sided preview.
const STRAIGHT_BACK_CATALOG_INDEX = 18;
const MODEL_OCCURRENCES: Record<string, readonly number[]> = {
  front: [3],
  front_large: [1],
  sleeve_left: [1, 2],
  back: [1],
  back_large: [1, 2],
  label_outside: [1],
};

function regionSignature(images: readonly Mockup[]) {
  return images
    .map((image) => image.region ?? '')
    .sort()
    .join(',');
}
const KNOWN_SIGNATURES = new Set(
  [FRONT_REGIONS, BACK_REGIONS, [...FRONT_REGIONS, ...BACK_REGIONS]].map((regions) =>
    [...regions].sort().join(','),
  ),
);

export function shirtPreviewMockups(
  images: readonly Mockup[],
  templateId: string | null | undefined,
  printedSide: 'front' | 'back',
): Mockup[] {
  const approved = productOnlyShirtMockups(images, templateId);
  const sides = printedSide === 'back' ? ['back', 'front'] : ['front', 'back'];
  return sides.flatMap((side) => {
    if (!approved.some((image) => image.viewSide === side)) return [];
    // The straight-on front photo is the first sleeve_right layout in the reviewed galleries.
    if (side === 'front') {
      const straightOn = approved.find(
        (image) => image.region === 'sleeve_right' && image.viewSide !== 'back',
      );
      if (straightOn) return [{ ...straightOn, viewSide: 'front' as const }];
    }
    if (side === 'back') {
      const straightOn =
        approved.findLast((image) => image.region === 'back') ??
        approved.find(
          (image) => !image.region && image.url === images[STRAIGHT_BACK_CATALOG_INDEX]?.url,
        );
      if (straightOn) return [straightOn];
    }
    const image =
      approved.find((candidate) => candidate.viewSide === side && candidate.region === side) ??
      approved.find((candidate) => candidate.viewSide === side);
    return image ? [image] : [];
  });
}

export function productOnlyShirtMockups(
  images: readonly Mockup[],
  templateId: string | null | undefined,
): Mockup[] {
  if (templateId !== COMFORT_COLORS_TEMPLATE_ID) return [];
  // Older product reads omit region metadata and retain the catalog photo order.
  if (images.length === PRODUCT_IMAGE_COUNT && images.every((image) => !image.region))
    return images.flatMap((image, index) =>
      PRODUCT_ONLY_POSITIONS.has(index + 1)
        ? [
            {
              ...image,
              viewSide: index < FRONT_REGIONS.length ? ('front' as const) : ('back' as const),
            },
          ]
        : [],
    );
  const signature = regionSignature(images);
  if (!KNOWN_SIGNATURES.has(signature)) return [];
  const frontOnly = signature === [...FRONT_REGIONS].sort().join(',');
  const backOnly = signature === [...BACK_REGIONS].sort().join(',');

  // Side-priority sorting changes global positions but preserves order within a region.
  const occurrences = new Map<string, number>();
  return images.flatMap((image) => {
    const region = image.region ?? '';
    const occurrence = (occurrences.get(region) ?? 0) + 1;
    occurrences.set(region, occurrence);
    if (MODEL_OCCURRENCES[region]?.includes(occurrence)) return [];
    const viewSide =
      frontOnly || region.startsWith('front')
        ? 'front'
        : backOnly || region.startsWith('back') || region === 'label_outside'
          ? 'back'
          : undefined;
    return [{ ...image, viewSide }];
  });
}
