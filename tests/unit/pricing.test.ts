import { expect, test } from 'bun:test';
import { priceEstimates, storeProfit } from '../../worker/pricing';
import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';
import { parsePoster } from '../../worker/fourthwall';
import poster from '../fixtures/poster-template.json';

test('prices only supported available poster sizes with the configured margin', () => {
  expect(priceEstimates({ template: poster, product: parsePoster(poster), margin: 3.5 })).toEqual([
    { color: 'Printed', size: '5" x 7"', currency: 'USD', base: 5.5, margin: 3.5, total: 9 },
    { color: 'Printed', size: '12" x 18"', currency: 'USD', base: 11.5, margin: 3.5, total: 15 },
    { color: 'Printed', size: '18" x 24"', currency: 'USD', base: 13, margin: 3.5, total: 16.5 },
  ]);
});

for (const price of [
  undefined,
  null,
  { amount: -5, currency: 'USD' },
  { amount: 5, currency: 'EUR' },
  { amount: '5', currency: 'USD' },
]) {
  test(`does not invent a price for missing or unsupported catalog money ${JSON.stringify(price)}`, () => {
    const template = {
      colorVariants: [
        {
          color: { name: 'Printed' },
          sizeVariants: [{ size: '5" x 7"', price }],
        },
      ],
    };
    expect(priceEstimates({ template, product: parsePoster(poster), margin: 3.5 })).toEqual([]);
  });
}

test('matches the selected color and excludes unavailable sizes', () => {
  const product = {
    ...parsePoster(poster),
    colors: [{ name: 'Black', hex: '#000000', sizes: ['M'] }],
  };
  const template = {
    colorVariants: ['Black', 'White'].map((name) => ({
      color: { name },
      sizeVariants: ['M', 'L'].map((size) => ({
        size,
        price: { amount: 15.45, currency: 'USD' },
      })),
    })),
  };
  expect(priceEstimates({ template, product, margin: 3.5 })).toEqual([
    { color: 'Black', size: 'M', currency: 'USD', base: 15.45, margin: 3.5, total: 18.95 },
  ]);
});

test('uses the same configured margin as product creation', () => {
  expect(storeProfit({ FOURTHWALL_PROFIT_USD: '3.50' })).toBe(3.5);
});

for (const value of ['no-price', '-1', '1001', 'Infinity']) {
  test(`rejects invalid store pricing ${value}`, () => {
    expect(() => storeProfit({ FOURTHWALL_PROFIT_USD: value })).toThrow('Invalid store pricing');
  });
}

for (const scenario of [
  {
    name: 'Comfort Colors front and back',
    id: COMFORT_COLORS_TEMPLATE_ID,
    back: true,
    surcharge: 5.95,
  },
  { name: 'unknown shirt template', id: 'another-template', back: true, surcharge: undefined },
  {
    name: 'shirt without a back region',
    id: COMFORT_COLORS_TEMPLATE_ID,
    back: false,
    surcharge: undefined,
  },
]) {
  test(`additional print estimate for ${scenario.name}`, () => {
    const product = {
      ...parsePoster(poster),
      kind: 'shirt' as const,
      id: scenario.id,
      regions: [
        { id: 'front_large', side: 'front' as const, width: 2250, height: 2700 },
        ...(scenario.back
          ? [{ id: 'back_large', side: 'back' as const, width: 2250, height: 2700 }]
          : []),
      ],
      colors: [{ name: 'Black', hex: '#000000', sizes: ['S', '3XL'] }],
    };
    const template = {
      colorVariants: [
        {
          color: { name: 'Black' },
          sizeVariants: [
            { size: 'S', price: { amount: 15.45, currency: 'USD' } },
            { size: '3XL', price: { amount: 19.45, currency: 'USD' } },
          ],
        },
      ],
    };
    expect(
      priceEstimates({ template, product, margin: 5 }).map((price) => ({
        total: price.total,
        surcharge: price.additionalPrintCost,
      })),
    ).toEqual([
      { total: 20.45, surcharge: scenario.surcharge },
      { total: 24.45, surcharge: scenario.surcharge },
    ]);
  });
}
