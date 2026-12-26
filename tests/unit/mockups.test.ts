import { expect, test } from 'bun:test';
import {
  COMFORT_COLORS_TEMPLATE_ID,
  productOnlyShirtMockups,
  shirtPreviewMockups,
} from '../../shared/shirt-mockups';
import type { Mockup } from '../../shared/types';

// Original Fourthwall catalog order; numbers match the reviewed 22-photo sheet.
const catalogRegions = [
  'sleeve_right',
  'front',
  'front',
  'front_large',
  'front',
  'sleeve_right',
  'front_large',
  'front',
  'sleeve_right',
  'front_large',
  'sleeve_left',
  'sleeve_left',
  'sleeve_right',
  'label_outside',
  'back',
  'label_outside',
  'label_outside',
  'back',
  'back',
  'label_outside',
  'back_large',
  'back_large',
];
const catalog: Mockup[] = catalogRegions.map((region, index) => ({
  url: `https://example.com/${index + 1}.png`,
  region,
  style: 'DTG',
  color: 'White',
}));
const allowed = [1, 2, 3, 6, 7, 8, 9, 10, 13, 16, 17, 18, 19, 20];
const urls = (positions: number[]) =>
  positions.map((position) => `https://example.com/${position}.png`);

function visible(images: Mockup[]) {
  return productOnlyShirtMockups(images, COMFORT_COLORS_TEMPLATE_ID).map((image) => image.url);
}

test('keeps exactly the approved catalog photos when metadata is absent', () => {
  expect(visible(catalog.map(({ url }) => ({ url })))).toEqual(urls(allowed));
});
test('keeps exactly the approved photos with region metadata', () => {
  expect(visible(catalog)).toEqual(urls(allowed));
});
test('filters front customization views after side-priority sorting', () => {
  const images = catalog
    .slice(0, 12)
    .sort((a, b) => Number(b.region!.startsWith('front')) - Number(a.region!.startsWith('front')));
  expect(visible(images)).toEqual(urls([2, 3, 7, 8, 10, 1, 6, 9]));
});
test('filters back customization views after side-priority sorting', () => {
  const images = catalog
    .slice(12)
    .sort((a, b) => Number(b.region!.startsWith('back')) - Number(a.region!.startsWith('back')));
  expect(visible(images)).toEqual(urls([18, 19, 13, 16, 17, 20]));
});
test('filters a complete product gallery after back-priority sorting', () => {
  const images = [...catalog].sort(
    (a, b) => Number(b.region!.startsWith('back')) - Number(a.region!.startsWith('back')),
  );
  expect(visible(images)).toEqual(urls([18, 19, 1, 2, 3, 6, 7, 8, 9, 10, 13, 16, 17, 20]));
});
test('does not apply Comfort Colors positions to another template', () => {
  expect(productOnlyShirtMockups(catalog, 'another-shirt')).toEqual([]);
});
test('hides an incomplete gallery rather than applying shifted positions', () => {
  expect(visible(catalog.slice(1))).toEqual([]);
});
test('hides unfamiliar metadata even when the photo count matches', () => {
  expect(visible(catalog.map((image) => ({ ...image, region: 'new-region' })))).toEqual([]);
});
test('does not expose an unclassified single-image fallback', () => {
  expect(visible([{ url: 'https://example.com/model.png' }])).toEqual([]);
});

test('filters the live two-sided preview layout with interleaved front and back views', () => {
  const regions = [
    'sleeve_right',
    'sleeve_right',
    'front',
    'front',
    'front_large',
    'label_outside',
    'front',
    'back',
    'sleeve_right',
    'front_large',
    'label_outside',
    'label_outside',
    'front',
    'back',
    'sleeve_right',
    'back',
    'front_large',
    'label_outside',
    'sleeve_left',
    'back_large',
    'sleeve_left',
    'back_large',
  ];
  const images = regions.map((region, index) => ({
    region,
    url: `https://example.com/${index + 1}.png`,
  }));
  expect(visible(images)).toEqual(urls([1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]));
  expect(
    shirtPreviewMockups(images, COMFORT_COLORS_TEMPLATE_ID, 'front').map((image) => image.url),
  ).toEqual(urls([1, 16]));
});

test('legacy catalog views identify front and back independently of the printed side', () => {
  const images = productOnlyShirtMockups(
    catalog.map(({ url }) => ({ url })),
    COMFORT_COLORS_TEMPLATE_ID,
  );
  expect(images.map((image) => image.viewSide)).toEqual([
    ...Array(8).fill('front'),
    ...Array(6).fill('back'),
  ]);
});
test('side-priority sorting preserves the side of labeled product views', () => {
  const images = [...catalog].sort(
    (a, b) => Number(b.region!.startsWith('back')) - Number(a.region!.startsWith('back')),
  );
  const labeled = productOnlyShirtMockups(images, COMFORT_COLORS_TEMPLATE_ID);
  expect(
    labeled
      .filter((image) => image.region === 'back' || image.region === 'label_outside')
      .every((image) => image.viewSide === 'back'),
  ).toBe(true);
});
test('ambiguous sleeve metadata in a combined gallery is not labeled as either side', () => {
  const images = productOnlyShirtMockups(catalog, COMFORT_COLORS_TEMPLATE_ID);
  expect(
    images.filter((image) => image.region === 'sleeve_right').map((image) => image.viewSide),
  ).toEqual([undefined, undefined, undefined, undefined]);
});

for (const side of ['front', 'back'] as const) {
  test(`shirt preview shows one view per side with ${side} first`, () => {
    const images = shirtPreviewMockups(catalog, COMFORT_COLORS_TEMPLATE_ID, side);
    expect(images.map(({ url, viewSide }) => ({ url, viewSide }))).toEqual(
      (side === 'front' ? [1, 19] : [19, 1]).map((position) => ({
        url: urls([position])[0],
        viewSide: position === 1 ? 'front' : 'back',
      })),
    );
  });
}

test('legacy shirt previews show one approved image per side', () => {
  const images = shirtPreviewMockups(
    catalog.map(({ url }) => ({ url })),
    COMFORT_COLORS_TEMPLATE_ID,
    'back',
  );
  expect(images.map((image) => image.url)).toEqual(urls([19, 1]));
});

test('old single-side previews do not fabricate an opposite view', () => {
  const images = shirtPreviewMockups(catalog.slice(0, 12), COMFORT_COLORS_TEMPLATE_ID, 'front');
  expect(images.map((image) => image.url)).toEqual(urls([1]));
});

test('unknown shirt layouts stay hidden in the compact gallery', () => {
  expect(shirtPreviewMockups(catalog.slice(1), COMFORT_COLORS_TEMPLATE_ID, 'front')).toEqual([]);
});
