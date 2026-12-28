import { describe, expect, test } from 'bun:test';
import {
  checkoutDomain,
  checkoutForVariant,
  designProductBody,
  parseGarment,
  parsePoster,
  getPrintProduct,
  validMockup,
  mockupGallery,
  selectedRegion,
  productMockups,
} from '../../worker/fourthwall';
import posterTemplate from '../fixtures/poster-template.json';
import { beginProduct } from '../../worker/designs';
const template = {
  productionMethod: 'DTG',
  productId: 'template-1',
  name: 'Test Tee',
  supportsBackendRendering: true,
  colorVariants: [
    {
      color: { name: 'Black', hex: '#000000' },
      available: true,
      sizeVariants: [
        { size: 'M', available: true },
        { size: 'L', available: false },
      ],
    },
  ],
  customizableAreas: [
    {
      regionId: 'front',
      available: true,
      supportsBackendRendering: true,
      dimensions: { pixelsWidth: 4500, pixelsHeight: 5400 },
    },
  ],
};
describe('Fourthwall production constraints', () => {
  test('offers only available sizes', () =>
    expect(parseGarment(template).colors[0].sizes).toEqual(['M']));
  test('rejects bulk-only garments', () =>
    expect(() => parseGarment({ ...template, minimumOrdersNumber: 10 })).toThrow('single-order'));
  test('rejects unsupported rendering', () =>
    expect(() => parseGarment({ ...template, supportsBackendRendering: false })).toThrow(
      'single-order',
    ));
  test('rejects missing front print area', () =>
    expect(() => parseGarment({ ...template, customizableAreas: [] })).toThrow('single-order'));
  test('requires full-region placement and hidden creation', () =>
    expect(
      designProductBody({
        garment: parseGarment(template),
        printRegions: [{ region: 'front', imageId: 'image-1' }],
        tokenId: 1674,
        designId: 'abc12345',
        color: 'Black',
        size: 'M',
        profit: 3.5,
      }),
    ).toEqual({
      type: 'design',
      productTemplateId: 'template-1',
      name: 'Terraform 1674 · abc12345',
      regions: [{ region: 'front', imageId: 'image-1', placementStrategy: 'FULL_REGION' }],
      colors: ['Black'],
      sizes: ['M'],
      profitMargin: 3.5,
      publishOnCreate: false,
    }));
});
const variantId = '11111111-1111-4111-8111-111111111111';
const product = {
  variants: [{ id: variantId, attributes: { color: { name: 'Black' }, size: { name: 'M' } } }],
};
test('checkout uses the chosen variant UUID', () =>
  expect(
    new URL(
      checkoutForVariant(product, { color: 'Black', size: 'M', domain: 'example.fourthwall.com' }),
    ).searchParams.get('products'),
  ).toBe(`${variantId}:1`));
test('does not silently use another size', () =>
  expect(() =>
    checkoutForVariant(product, { color: 'Black', size: 'L', domain: 'example.fourthwall.com' }),
  ).toThrow('variant'));
for (const domain of [
  'https://example.com',
  'user@example.com',
  'example.com/cart',
  'example.com?x=y',
]) {
  test(`rejects malformed checkout domain ${domain}`, () =>
    expect(() => checkoutDomain(domain)).toThrow());
}
test('discards non-HTTPS mockups', () =>
  expect(
    validMockup([{ url: 'javascript:alert(1)' }, { url: 'https://example.com/mockup.png' }]),
  ).toBe('https://example.com/mockup.png'));
for (const status of ['queued', 'creating', 'ready', 'review']) {
  test(`does not enqueue another product when design is ${status}`, async () => {
    let calls = 0;
    const design = { id: 'test-design', status };
    const env = {
      FOURTHWALL_USERNAME: 'test',
      FOURTHWALL_PASSWORD: 'test',
      FOURTHWALL_TEMPLATE_ID: 'test',
      FOURTHWALL_CHECKOUT_DOMAIN: 'example.com',
      DB: { prepare: () => ({ bind: () => ({ first: async () => design }) }) },
      PRODUCTS: {
        create: () => {
          calls++;
        },
      },
    } as unknown as Env;
    const request = new Request('https://example.com', {
      method: 'POST',
      body: JSON.stringify({ color: 'Black', size: 'M' }),
    });
    await beginProduct(request, env, { id: 'test-design', address: 'owner' });
    expect(calls).toBe(0);
  });
}

test('uses the available large-front region ID', () =>
  expect(
    parseGarment({
      ...template,
      customizableAreas: [{ ...template.customizableAreas[0], regionId: 'front_large' }],
    }).region,
  ).toBe('front_large'));
test('rejects embroidery-only front regions', () =>
  expect(() => parseGarment({ ...template, productionMethod: 'EMBROIDERY' })).toThrow(
    'front prints',
  ));
test('rejects garments without available colors', () =>
  expect(() => parseGarment({ ...template, colorVariants: [] })).toThrow('available colors'));

test('prefers the available large back region and excludes unavailable legacy regions', () => {
  const garment = parseGarment({
    ...template,
    customizableAreas: [
      ...template.customizableAreas,
      { ...template.customizableAreas[0], regionId: 'back', available: false },
      { ...template.customizableAreas[0], regionId: 'back_large' },
    ],
  });
  expect(selectedRegion(garment, 'back_large')).toEqual({
    id: 'back_large',
    side: 'back',
    width: 4500,
    height: 5400,
  });
});
test('rejects an unavailable side instead of printing on the front', () => {
  expect(() => selectedRegion(parseGarment(template), 'back_large')).toThrow('side');
});
test('gallery keeps all safe selected-color views and removes duplicates', () => {
  expect(
    mockupGallery(
      [
        { url: 'https://example.com/front.png', color: 'Black' },
        { url: 'https://example.com/front.png', color: 'Black' },
        { url: 'https://example.com/back.png', color: 'Black' },
        { url: 'https://example.com/white.png', color: 'White' },
        { url: 'javascript:alert(1)', color: 'Black' },
      ],
      'Black',
    ).map((image) => image.url),
  ).toEqual(['https://example.com/front.png', 'https://example.com/back.png']);
});
test('product gallery uses images of the selected variant', () => {
  expect(
    productMockups(
      {
        images: [{ url: 'https://example.com/wrong.png' }],
        variants: [
          {
            attributes: { color: { name: 'Black' }, size: { name: 'M' } },
            images: [{ url: 'https://example.com/right.png' }],
          },
        ],
      },
      { color: 'Black', size: 'M' },
    ),
  ).toEqual([{ url: 'https://example.com/right.png' }]);
});

test('back mockups appear before other garment views', () => {
  expect(
    mockupGallery(
      [
        { url: 'https://example.com/front.png', region: 'front_large' },
        { url: 'https://example.com/back.png', region: 'back_large' },
      ],
      'Black',
      'back_large',
    ).map((image) => image.region),
  ).toEqual(['back_large', 'front_large']);
});

describe('poster production constraints', () => {
  test('uses the real default print area and the calibrated portrait sizes', () => {
    const poster = parsePoster(posterTemplate);
    expect({ kind: poster.kind, region: poster.regions[0], sizes: poster.colors[0].sizes }).toEqual(
      {
        kind: 'poster',
        region: { id: 'default', side: 'print', width: 1500, height: 2100 },
        sizes: ['5" x 7"', '12" x 18"', '18" x 24"'],
      },
    );
  });
  test('rejects a product marked unsupported even when its area supports rendering', () => {
    expect(() => parsePoster({ ...posterTemplate, supportsBackendRendering: false })).toThrow(
      'supported print area',
    );
  });
  test('rejects a poster without physical print dimensions', () => {
    expect(() =>
      parsePoster({
        ...posterTemplate,
        customizableAreas: [
          {
            ...posterTemplate.customizableAreas[0],
            dimensions: { pixelsWidth: 1500, pixelsHeight: 2100 },
          },
        ],
      }),
    ).toThrow('supported print area');
  });
  test('does not offer uncalibrated sizes from the catalog', () => {
    expect(() =>
      parsePoster({
        ...posterTemplate,
        colorVariants: [
          {
            ...posterTemplate.colorVariants[0],
            sizeVariants: [{ size: '8" x 10"', available: true }],
          },
        ],
      }),
    ).toThrow('currently unavailable');
  });
  test('rejects a client-selected template outside the store configuration', async () => {
    const env = {
      FOURTHWALL_USERNAME: 'test',
      FOURTHWALL_PASSWORD: 'test',
      FOURTHWALL_TEMPLATE_ID: 'shirt',
      FOURTHWALL_POSTER_TEMPLATE_ID: posterTemplate.productId,
      FOURTHWALL_CHECKOUT_DOMAIN: 'example.com',
    } as unknown as Env;
    await expect(getPrintProduct(env, 'unapproved-template')).rejects.toThrow(
      'not available in this store',
    );
  });
});

for (const [size, width, height] of [
  ['12" x 18"', 3600, 5400],
  ['18" x 24"', 5400, 7200],
] as const) {
  test(`uses size-specific print dimensions for ${size}`, () => {
    expect(selectedRegion(parsePoster(posterTemplate), 'default', size)).toEqual({
      id: 'default',
      side: 'print',
      width,
      height,
    });
  });
}
test('a sold-out large poster is omitted from both its sizes and print geometry', () => {
  const product = parsePoster({
    ...posterTemplate,
    colorVariants: [
      {
        ...posterTemplate.colorVariants[0],
        sizeVariants: [
          { size: '5" x 7"', available: true },
          { size: '18" x 24"', available: false },
        ],
      },
    ],
  });
  expect({ sizes: product.colors[0].sizes, large: product.sizeRegions?.['18" x 24"'] }).toEqual({
    sizes: ['5" x 7"'],
    large: undefined,
  });
});
