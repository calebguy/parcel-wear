import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 560"><foreignObject width="388" height="560"><div xmlns="http://www.w3.org/1999/xhtml"><style>.r{box-sizing:border-box;width:388px;height:560px;padding:24px;display:grid;grid-template-columns:repeat(32,1fr);grid-template-rows:repeat(32,16px);background:#35453c}.r p{margin:0;display:flex;align-items:center;justify-content:center;font:14px monospace;color:#b7daea;animation:color 2s linear infinite}@keyframes color{50%{color:#fcaed4}}</style><div class="r">${'<p>+</p>'.repeat(1024)}</div><script>let i=0;setInterval(()=>{document.querySelector('.r p').textContent=String(++i%10)},100)</script></div></foreignObject></svg>`;
async function openStudio(page: Page) {
  await page.route('**/api/tokens/*', (route) =>
    route.fulfill({
      json: {
        id: 1674,
        html: artwork,
        name: 'Terraform #1674',
        block: '123',
        owner: '0x0000000000000000000000000000000000000001',
      },
    }),
  );
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: false, gallery: true } }),
  );
  await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Capture this frame' })).toBeEnabled();
}
test('captures a printable frame and downloads it', async ({ page }) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Capture this frame' }).click();
  await expect(page.getByRole('button', { name: 'Select captured frame 1' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download artwork' }).click();
  expect((await download).suggestedFilename()).toMatch(/^terraform-1674-\d+ms.png$/);
});
test('pause freezes JavaScript and CSS; stepping advances exactly 100ms', async ({ page }) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Pause animation' }).click();
  const art = page.frames().find((frame) => frame.parentFrame())!;
  const before = await art
    .locator('.r p')
    .first()
    .evaluate((el) => ({ text: el.textContent, color: getComputedStyle(el).color }));
  const time = await page.locator('output').textContent();
  await page.waitForTimeout(350);
  expect(
    await art
      .locator('.r p')
      .first()
      .evaluate((el) => ({ text: el.textContent, color: getComputedStyle(el).color })),
  ).toEqual(before);
  await page.getByRole('button', { name: '+ 0.1 s' }).click();
  await expect
    .poll(
      async () =>
        Number.parseFloat((await page.locator('output').textContent())!) - Number.parseFloat(time!),
    )
    .toBeCloseTo(0.1);
});
test('fits the mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('explains wallet availability without a provider', async ({ page }) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Connect wallet', exact: false }).first().click();
  await expect(page.getByRole('dialog')).toContainText('wallet');
});
test('limits saved frames to five', async ({ page }) => {
  await openStudio(page);
  for (let count = 0; count < 6; count++) {
    await page.getByRole('button', { name: 'Capture this frame' }).click();
    await expect(page.getByRole('button', { name: 'Capture this frame' })).toBeEnabled();
  }
  await expect(page.getByRole('button', { name: /Select captured frame/ })).toHaveCount(5);
});

test('connects an injected wallet, browses owned parcels, and prepares checkout', async ({
  page,
}) => {
  const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
  const { hexToString } = await import('viem');
  const account = privateKeyToAccount(generatePrivateKey());
  await page.exposeFunction(
    'testWalletRequest',
    async ({ method, params }: { method: string; params: string[] }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account.address];
      if (method === 'personal_sign')
        return account.signMessage({ message: hexToString(params[0] as `0x${string}`) });
      if (method === 'eth_chainId') return '0x1';
      throw new Error(`Unexpected wallet method ${method}`);
    },
  );
  await page.addInitScript(() => {
    Object.assign(window, {
      ethereum: {
        request: (input: unknown) =>
          (
            window as unknown as { testWalletRequest: (input: unknown) => Promise<unknown> }
          ).testWalletRequest(input),
      },
    });
  });
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) =>
    route.fulfill({
      json: {
        id: 'test-shirt',
        name: 'Test tee',
        region: 'front_large',
        width: 1000,
        height: 1200,
        colors: [{ name: 'Black', hex: '#131313', sizes: ['M', 'L'] }],
      },
    }),
  );
  await page.route('**/api/tokens/*', (route) =>
    route.fulfill({
      json: {
        id: 1674,
        html: artwork,
        name: 'Terraform #1674',
        block: '123',
        owner: account.address,
      },
    }),
  );
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({
      json: { parcels: [{ id: 1674, name: 'Terraform #1674', traits: [] }], cursor: null },
    }),
  );
  let uploadedSize: { width: number; height: number } | undefined;
  let designId = '';
  await page.route('**/api/designs', (route) => {
    const body = route.request().postDataBuffer()!;
    uploadedSize = { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
    designId = route.request().headers()['x-design-id'];
    return route.fulfill({
      json: {
        id: designId,
        token_id: 1674,
        status: 'saved',
        checkout_url: null,
        mockup_url: null,
        error: null,
      },
    });
  });
  await page.route('**/api/designs/*/product', (route) =>
    route.fulfill({
      json: {
        id: designId,
        token_id: 1674,
        status: 'queued',
        checkout_url: null,
        mockup_url: null,
        error: null,
      },
    }),
  );
  await page.route(/\/api\/designs\/[^/]+$/, (route) =>
    route.fulfill({
      json: {
        id: designId,
        token_id: 1674,
        status: 'ready',
        checkout_url:
          'https://example.fourthwall.com/cart/checkout?products=11111111-1111-4111-8111-111111111111:1',
        mockup_url: 'https://example.com/mockup.png',
        error: null,
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet', exact: false }).first().click();
  await page.getByRole('button', { name: 'Browser wallet' }).click();
  await expect(page.getByText('Your parcel', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Capture this frame' })).toBeEnabled();
  await page.getByRole('button', { name: 'Capture this frame' }).click();
  await page.getByRole('button', { name: 'Prepare shirt for checkout' }).click();
  await expect(page.getByRole('link', { name: 'Continue to Fourthwall' })).toHaveAttribute(
    'href',
    /example\.fourthwall\.com\/cart\/checkout\?products=/,
  );
  expect(uploadedSize).toEqual({ width: 1000, height: 1200 });
});
