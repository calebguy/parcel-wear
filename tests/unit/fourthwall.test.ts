import { describe, expect, test } from 'bun:test';
import {
  checkoutDomain,
  checkoutForVariant,
  designProductBody,
  parseGarment,
  validMockup,
} from '../../worker/fourthwall';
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
        imageId: 'image-1',
        tokenId: 1674,
        designId: 'abc12345',
        color: 'Black',
        size: 'M',
        profit: 10,
      }),
    ).toEqual({
      type: 'design',
      productTemplateId: 'template-1',
      name: 'Terraform 1674 · abc12345',
      regions: [{ region: 'front', imageId: 'image-1', placementStrategy: 'FULL_REGION' }],
      colors: ['Black'],
      sizes: ['M'],
      profitMargin: 10,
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
