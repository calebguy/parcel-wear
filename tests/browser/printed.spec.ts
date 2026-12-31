import { expect, test } from '@playwright/test';

const image =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#222"/></svg>',
  );
const item = {
  id: 'piece',
  parcelId: 1674,
  kind: 'shirt',
  color: 'Black',
  images: [
    { url: image, viewSide: 'front' },
    { url: image + ' ', viewSide: 'back' },
  ],
};
test('printed gallery opens both views and links to a fresh parcel capture', async ({ page }) => {
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { gallery: true, ordering: false } }),
  );
  await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
  await page.route('**/api/explore*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.route('**/api/printed*', (route) =>
    route.fulfill({ json: { items: [item], cursor: null } }),
  );
  await page.goto('/?view=printed');
  await expect(page.getByRole('button', { name: 'printed', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'View printed parcel #1674 shirt' }).click();
  await page.getByRole('button', { name: 'back', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Black shirt · back', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'make' }).click();
  await expect(page).toHaveURL(/parcel=1674/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('mobile printed gallery retries errors and fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { gallery: true, ordering: false } }),
  );
  await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
  await page.route('**/api/explore*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  let failed = true;
  await page.route('**/api/printed*', (route) =>
    route.fulfill(
      failed
        ? { status: 503, json: { error: 'Please retry.' } }
        : { json: { items: [item], cursor: null } },
    ),
  );
  await page.goto('/?view=printed');
  await expect(page.getByRole('alert')).toContainText('Please retry.');
  failed = false;
  await page.getByRole('button', { name: 'retry gallery' }).click();
  await expect(page.getByRole('button', { name: 'View printed parcel #1674 shirt' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'explore', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Printed purchases' })).toHaveCount(0);
});

for (const width of [390, 1440]) {
  test(`printed reuses search, density, and purchase pagination at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { gallery: true, ordering: false } }),
    );
    await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
    await page.route('**/api/explore*', (route) =>
      route.fulfill({ json: { parcels: [], cursor: null } }),
    );
    const filters = {
      levels: [8, 13],
      zones: ['arc', 'aetherking'],
      combinations: [
        { level: 8, zone: 'arc', count: 2 },
        { level: 13, zone: 'aetherking', count: 1 },
      ],
    };
    let requests = 0;
    await page.route('**/api/printed*', (route) => {
      requests++;
      const params = new URL(route.request().url()).searchParams;
      const arc = { ...item, level: 8, zone: 'arc' };
      const other = { ...item, id: 'other', parcelId: 2549, level: 13, zone: 'aetherking' };
      const items = params.has('parcel')
        ? [other]
        : params.get('zone') === 'arc'
          ? [arc, { ...arc, id: 'repeat' }]
          : params.has('cursor')
            ? [other]
            : [arc, { ...arc, id: 'repeat' }];
      return route.fulfill({
        json: {
          items,
          filters,
          total: params.has('parcel') ? 1 : params.has('zone') ? 2 : 3,
          cursor: params.size === 0 ? 'next' : null,
        },
      });
    });
    await page.goto('/?view=printed');
    const gallery = page.getByRole('region', { name: 'Printed purchases' });
    await expect(
      gallery.getByRole('button', { name: 'View printed parcel #1674 shirt' }),
    ).toHaveCount(2);
    await expect(
      gallery.getByRole('button', { name: 'View printed parcel #2549 shirt' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Search parcels', exact: true }).click();
    const search = page.getByRole('combobox');
    await search.fill('zone arc');
    await page.getByRole('option', { name: 'zone arc', exact: true }).click();
    await expect(
      gallery.getByRole('button', { name: 'View printed parcel #2549 shirt' }),
    ).toHaveCount(0);
    await expect(
      gallery.getByRole('button', { name: 'View printed parcel #1674 shirt' }),
    ).toHaveCount(2);
    if (width < 700)
      await page.getByRole('button', { name: 'Search parcels', exact: true }).click();
    const size = page.getByRole('slider', { name: 'Parcel size' }).filter({ visible: true });
    const initial = await size.getAttribute('aria-valuetext');
    const countBefore = requests;
    await size.focus();
    await size.press('ArrowLeft');
    await expect(size).not.toHaveAttribute('aria-valuetext', initial!);
    const updated = await size.getAttribute('aria-valuetext');
    expect(requests).toBe(countBefore);
    await search.fill('2549');
    await page.getByRole('option', { name: 'View prints of parcel #2549' }).click();
    await expect(
      gallery.getByRole('button', { name: 'View printed parcel #2549 shirt' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/view=printed/);
    await page.getByRole('button', { name: 'explore', exact: true }).click();
    if (width < 700)
      await page.getByRole('button', { name: 'Search parcels', exact: true }).click();
    await expect(
      page.getByRole('slider', { name: 'Parcel size' }).filter({ visible: true }),
    ).toHaveAttribute('aria-valuetext', updated!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

for (const width of [390, 1440]) {
  test(`printed selection shares the explorer layout and preserves purchase identity at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { gallery: true, ordering: false } }),
    );
    await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
    await page.route('**/api/explore*', (route) =>
      route.fulfill({ json: { parcels: [], cursor: null } }),
    );
    let requests = 0;
    await page.route('**/api/printed*', (route) => {
      requests++;
      return route.fulfill({
        json: {
          items: Array.from({ length: 36 }, (_, index) => ({
            ...item,
            id: `piece-${index}`,
            level: 10,
            zone: 'Moon',
            ...(index === 21 ? { kind: 'poster', images: [{ url: image }] } : {}),
          })),
          cursor: null,
          total: 36,
        },
      });
    });
    await page.goto('/?view=printed');
    const chosen = page.locator('[data-gallery-id="piece-20"]');
    await chosen.scrollIntoViewIfNeeded();
    const initialScroll = await page.evaluate(() => scrollY);
    const initialRequests = requests;
    expect(initialScroll).toBeGreaterThan(100);
    await chosen.click();
    const viewer = page.getByRole('region', { name: 'Viewing printed parcel 1674' });
    await expect(viewer).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close printed viewer' })).toBeFocused();
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
    await expect(chosen).toHaveAttribute('aria-current', 'true');
    const gallery = page.getByRole('region', { name: 'Printed purchases' });
    const bounds = await viewer.boundingBox();
    const gridBounds = await gallery.boundingBox();
    if (width < 700) {
      expect(gridBounds!.y).toBeGreaterThanOrEqual(bounds!.y + bounds!.height - 1);
      await expect(page.locator('.carousel-details')).toContainText('shirt · lvl 10 · Moon');
    } else {
      expect(gridBounds!.x).toBeGreaterThanOrEqual(bounds!.x + bounds!.width);
    }
    await page.getByRole('button', { name: 'back', exact: true }).click();
    await expect(viewer.getByRole('img')).toHaveAttribute('alt', 'Black shirt · back');
    const other = page.locator('[data-gallery-id="piece-21"]');
    await other.click();
    await expect(other).toHaveAttribute('aria-current', 'true');
    await expect(chosen).not.toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('group', { name: 'Product views' })).toHaveCount(0);
    await expect(viewer.getByRole('img')).toHaveAttribute('alt', 'Black poster');
    await page.goBack();
    await expect(chosen).toHaveAttribute('aria-current', 'true');
    await expect(viewer.getByRole('img')).toHaveAttribute('alt', 'Black shirt · front');
    await page.goBack();
    await expect(viewer).toHaveCount(0);
    await expect(chosen).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(initialScroll, 0);
    await chosen.click();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(chosen).toBeFocused();
    expect(requests).toBe(initialRequests);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
