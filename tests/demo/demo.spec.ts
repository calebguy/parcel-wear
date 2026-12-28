import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test(`demo supports gallery, capture and product options without external requests at ${width}px`, async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).origin !== 'http://127.0.0.1:5175') {
        externalRequests.push(route.request().url());
        return route.abort();
      }
      return route.continue();
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    await expect(
      page.getByText('Local demo · synthetic sample artwork · checkout unavailable'),
    ).toBeVisible();
    await expect(page.locator('.explore-card').first()).toBeVisible();
    const search = page.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
    await search.fill('zone Tide');
    await search.press('Enter');
    await expect(page.getByRole('button', { name: 'Remove zone Tide filter' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove zone Tide filter' }).click();
    await search.fill('3');
    await search.press('Enter');
    const capture = page.getByRole('button', { name: 'capture', exact: true });
    await expect(capture).toBeEnabled();
    await capture.click();
    await expect(page.locator('.shirt-photo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeDisabled();
    await expect(page.getByText(/Demo mode: sample artwork/)).toBeVisible();
    await page.locator('.color-picker summary').click();
    await page.getByRole('button', { name: 'White', exact: true }).click();
    await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
    await expect(page.locator('.shirt-photo image').first()).toHaveAttribute('href', /white-back/);
    await page.getByRole('button', { name: 'Poster', exact: true }).click();
    await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
    await expect(page.locator('.poster')).toBeVisible();
    await page.getByRole('button', { name: 'Close print panel' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download artwork' }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);
    expect(externalRequests).toEqual([]);
  });
}

test('demo API paginates and never accepts commerce or authentication writes', async ({
  request,
}) => {
  const first = await (await request.get('/api/explore')).json();
  expect(first.total).toBe(144);
  expect(first.parcels).toHaveLength(120);
  const second = await (await request.get(`/api/explore?cursor=${first.cursor}`)).json();
  expect(second.parcels).toHaveLength(24);
  expect(second.cursor).toBeNull();
  for (const path of [
    '/api/designs',
    '/api/auth/challenge',
    '/api/preview-session',
    '/api/designs/demo/product',
  ]) {
    expect((await request.post(path, { data: {} })).status()).toBe(403);
  }
  expect((await request.get('/api/tokens/9999')).status()).toBe(404);
});
