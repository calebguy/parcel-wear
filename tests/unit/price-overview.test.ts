import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PriceOverview } from '../../src/components/PriceOverview';

test('an existing checkout never displays a new catalog estimate as its original price', () => {
  const html = renderToStaticMarkup(
    createElement(PriceOverview, {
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
