import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProductPrice, PriceNotice } from '../../src/components/ProductPrice';

test('an existing checkout never displays a new catalog estimate as its original price', () => {
  const html = renderToStaticMarkup(
    createElement(PriceNotice, {
      status: 'ready',
      estimate: {
        color: 'Black',
        size: 'M',
        currency: 'USD',
        base: 15.45,
        margin: 3.5,
        total: 18.95,
      },
    }),
  );
  expect(html).toBe(
    '<p class="small-note">This saved design keeps its original price. Confirm the price at checkout.</p>',
  );
});

test('product price omits current estimates for already-created designs', () => {
  expect(
    renderToStaticMarkup(
      createElement(ProductPrice, {
        status: 'ready',
        estimate: {
          color: 'Black',
          size: 'M',
          currency: 'USD',
          base: 15.45,
          margin: 3.5,
          total: 18.95,
        },
      }),
    ),
  ).toBe('');
});

for (const scenario of [
  {
    name: 'both sides include the known print surcharge',
    additionalPrint: true,
    additionalPrintCost: 5.95,
    display: '~$26',
    accessible: '$26 USD',
  },
  {
    name: 'one side excludes the print surcharge',
    additionalPrint: false,
    additionalPrintCost: 5.95,
    display: '~$20',
    accessible: '$20 USD',
  },
  {
    name: 'unknown print surcharges keep the plus indicator',
    additionalPrint: true,
    additionalPrintCost: undefined,
    display: '~$20+',
    accessible: '$20 USD, plus an additional print',
  },
]) {
  test(scenario.name, () => {
    const html = renderToStaticMarkup(
      createElement(ProductPrice, {
        estimate: {
          color: 'Black',
          size: 'S',
          currency: 'USD',
          base: 15.45,
          margin: 5,
          total: 20.45,
          additionalPrintCost: scenario.additionalPrintCost,
        },
        additionalPrint: scenario.additionalPrint,
      }),
    );
    expect(html).toBe(
      `<span class="product-price" aria-label="Estimated price: ${scenario.accessible}">${scenario.display}</span>`,
    );
  });
}
