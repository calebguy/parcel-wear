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
