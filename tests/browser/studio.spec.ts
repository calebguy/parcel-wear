import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';
import { POSTER_TEMPLATE_ID } from '../../shared/posters';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 560"><foreignObject width="388" height="560"><div xmlns="http://www.w3.org/1999/xhtml"><style>.r{box-sizing:border-box;width:388px;height:560px;padding:24px;display:grid;grid-template-columns:repeat(32,1fr);grid-template-rows:repeat(32,16px);background:#35453c}.r p{margin:0;display:flex;align-items:center;justify-content:center;font:14px monospace;color:#b7daea;animation:color 2s linear infinite}@keyframes color{50%{color:#fcaed4}}</style><div class="r">${'<p>+</p>'.repeat(1024)}</div><script>let i=0;setInterval(()=>{document.querySelector('.r p').textContent=String(++i%10)},100)</script></div></foreignObject></svg>`;
async function openEntry(page: Page) {
  await page.route('**/api/tokens/*', (route) =>
    route.fulfill({
      json: {
        id: Number(route.request().url().split('/').at(-1)),
        html: artwork,
        name: `Terraform #${route.request().url().split('/').at(-1)}`,
        location: 'level 10 at {24, 3}',
        block: '123',
        owner: '0x0000000000000000000000000000000000000001',
      },
    }),
  );
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: false, gallery: true } }),
  );
  await page.route('**/api/session', (route) => route.fulfill({ json: { address: null } }));
  await page.route('**/api/designs', (route) =>
    route.fulfill({ json: { designs: [], cursor: null } }),
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Choose a parcel' })).toBeVisible();
}
async function enterParcel(page: Page, id: number) {
  await page.getByRole('textbox', { name: 'Token ID', exact: true }).fill(String(id));
  await page.getByRole('button', { name: 'Open parcel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toBeEnabled();
}
async function openStudio(page: Page) {
  await openEntry(page);
  await enterParcel(page, 1674);
}
test('starts with wallet or token entry and fetches only the parcel requested', async ({
  page,
}) => {
  const artworkRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/tokens/')) artworkRequests.push(path);
  });
  await openEntry(page);
  await expect(page.getByRole('button', { name: 'saved designs', exact: true })).toHaveCount(0);
  await expect(
    page.locator('.entry-panel').getByRole('button', { name: 'Connect wallet' }),
  ).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Product', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'preview', exact: true })).toHaveCount(0);
  await expect(
    page.getByText(
      'Explore any parcel. Connect its owner’s wallet for print previews and checkout.',
    ),
  ).toBeVisible();
  await expect(page.locator('.shirt')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Token ID', exact: true }).fill('0');
  await page.getByRole('button', { name: 'Open parcel', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Enter a token ID from 1 to 11104.');
  expect(artworkRequests).toEqual([]);
  await page.getByRole('textbox', { name: 'Token ID', exact: true }).fill('4795');
  await page.getByRole('textbox', { name: 'Token ID', exact: true }).press('Enter');
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: /Choose parcel, current #4795/ })).toBeVisible();
  expect(artworkRequests).toEqual(['/api/tokens/4795']);
});

test('lists a connected wallet collection without automatically selecting a parcel', async ({
  page,
}) => {
  await openEntry(page);
  const address = '0x0000000000000000000000000000000000000001';
  await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({
      json: {
        parcels: [1674, 4795].map((id) => ({ id, name: `Parcel #${id}`, traits: [] })),
        cursor: null,
      },
    }),
  );
  await page.reload();
  await expect(page.locator('.parcel-card')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Choose a parcel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toHaveCount(0);
  await page.locator('.parcel-card').filter({ hasText: '#4795' }).click();
  await expect(page.getByRole('button', { name: /Choose parcel, current #4795/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toBeEnabled();
});

test('keeps token entry available for a wallet without parcels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openEntry(page);
  const address = '0x0000000000000000000000000000000000000001';
  await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.reload();
  await expect(
    page.getByText('No parcels found in this wallet. Try another account.'),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await enterParcel(page, 1674);
  await expect(page.getByRole('button', { name: /Choose parcel, current #1674/ })).toBeVisible();
});

test('captures a printable frame and downloads it', async ({ page }) => {
  await openStudio(page);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  await page.getByRole('button', { name: 'capture', exact: true }).click();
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
  await openEntry(page);
  await page.getByRole('button', { name: 'Connect wallet', exact: false }).first().click();
  await expect(page.getByRole('dialog')).toContainText('wallet');
});
test('limits saved frames to five', async ({ page }) => {
  await openStudio(page);
  for (let count = 0; count < 6; count++) {
    await page.getByRole('button', { name: 'capture', exact: true }).click();
    await expect(page.getByRole('button', { name: 'capture', exact: true })).toBeEnabled();
  }
  await expect(page.getByRole('button', { name: /Select captured frame/ })).toHaveCount(5);
});

test('edits back placement, reviews mockups, and creates checkout from the reviewed design', async ({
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
        id: COMFORT_COLORS_TEMPLATE_ID,
        name: 'Test tee',
        region: 'front_large',
        width: 1000,
        height: 1200,
        regions: [
          { id: 'front_large', side: 'front', width: 1000, height: 1200 },
          { id: 'back_large', side: 'back', width: 1200, height: 1500 },
        ],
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
  let phase = 'saved';
  let productRequests = 0;
  let savedRegion = '';
  let savedPlacement: unknown;
  const submittedIds: string[] = [];
  const mockups = [
    'back',
    'back',
    'back',
    'back_large',
    'back_large',
    'sleeve_right',
    'label_outside',
    'label_outside',
    'label_outside',
    'label_outside',
  ].map((region, index) => ({ url: `https://example.com/back-${index}.png`, region }));
  await page.route('https://example.com/*.png', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="white"/></svg>',
    }),
  );
  await page.route('**/api/designs', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { designs: [], cursor: null } });
    const body = route.request().postDataBuffer()!;
    uploadedSize = { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
    designId = route.request().headers()['x-design-id'];
    submittedIds.push(designId);
    savedRegion = route.request().headers()['x-region-id'];
    savedPlacement = JSON.parse(route.request().headers()['x-placement']);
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
  await page.route('**/api/designs/*/preview', (route) => {
    phase = 'preview_ready';
    return route.fulfill({
      json: {
        id: designId,
        token_id: 1674,
        status: 'preview_queued',
        checkout_url: null,
        mockup_url: null,
      },
    });
  });
  await page.route('**/api/designs/*/product', (route) => {
    productRequests++;
    expect(route.request().postDataJSON()).toEqual({
      color: 'Black',
      size: 'M',
      region: 'back_large',
    });
    phase = 'ready';
    return route.fulfill({ json: { id: designId, token_id: 1674, status: 'queued', mockups } });
  });
  await page.route(/\/api\/designs\/[^/]+$/, (route) =>
    route.fulfill({
      json: {
        id: designId,
        token_id: 1674,
        status: phase,
        color: 'Black',
        size: 'M',
        region: savedRegion,
        mockups,
        checkout_url:
          phase === 'ready'
            ? 'https://example.fourthwall.com/cart/checkout?products=11111111-1111-4111-8111-111111111111:1'
            : null,
        mockup_url: mockups[0].url,
        error: null,
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet', exact: false }).first().click();
  await page.getByRole('button', { name: 'Browser wallet' }).click();
  await expect(page.getByTitle('Disconnect wallet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toHaveCount(0);
  await page.locator('.parcel-card').filter({ hasText: '#1674' }).click();
  await expect(page.getByRole('button', { name: 'capture', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'capture', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Front only', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Back only', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Back only', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByText('Adjust', { exact: true }).click();
  await page.getByRole('slider', { name: 'Size' }).fill('60');
  await page.getByRole('slider', { name: 'Horizontal' }).fill('25');
  await page.getByRole('slider', { name: 'Vertical' }).fill('75');
  await page.getByRole('button', { name: 'preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View mockup 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: /View mockup / })).toHaveCount(6);
  await expect(
    page.locator('.mockup-gallery img[src="https://example.com/back-0.png"]'),
  ).toHaveCount(0);
  expect(productRequests).toBe(0);
  expect(savedPlacement).toEqual({ scale: 0.6, x: 0.25, y: 0.75 });
  await page.getByRole('button', { name: 'Select captured frame 1' }).click();
  await page.getByRole('button', { name: 'Back only', exact: true }).click();
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View mockup 2' }).click();
  await expect(page.getByRole('img', { name: 'Fourthwall mockup 2' })).toHaveAttribute(
    'src',
    mockups[2].url,
  );
  await page.getByRole('slider', { name: 'Size' }).fill('70');
  await expect(page.getByRole('group', { name: 'Mockup views' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'update preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeVisible();
  expect(new Set(submittedIds).size).toBe(2);
  await page.route('https://example.fourthwall.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Mock checkout</h1>' }),
  );
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(page).toHaveURL(/example\.fourthwall\.com\/cart\/checkout\?products=/);
  expect(uploadedSize).toEqual({ width: 1200, height: 1500 });
  expect(productRequests).toBe(1);
});

test('restores only product photos for a prepared shirt on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  const address = '0x0000000000000000000000000000000000000001';
  await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.route(/\/api\/designs\/[^/]+$/, (route) =>
    route.fulfill({
      json: {
        id: 'restored-design',
        template_id: COMFORT_COLORS_TEMPLATE_ID,
        token_id: 1674,
        status: 'ready',
        color: 'White',
        size: 'M',
        region: 'back_large',
        placement: { scale: 0.65, x: 0.3, y: 0.7 },
        checkout_url: 'https://example.fourthwall.com/cart/checkout?products=variant:1',
        mockups: Array.from({ length: 22 }, (_, index) => ({
          url: `https://example.com/view-${index}.png`,
        })),
      },
    }),
  );
  await page.route('https://example.com/*.png', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>',
    }),
  );
  await page.route('**/api/designs', (route) =>
    route.fulfill({
      json: {
        designs: [
          {
            id: 'restored-design',
            token_id: 1674,
            product_kind: 'shirt',
            color: 'White',
            size: 'M',
            status: 'ready',
            created_at: 1798110000000,
            thumbnail_url: null,
          },
        ],
        cursor: null,
      },
    }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Choose a parcel' })).toBeVisible();
  await page.getByRole('button', { name: 'saved designs', exact: true }).click();
  await page.locator('.design-card').click();
  await expect(page.getByRole('button', { name: /Choose parcel, current #1674/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /View mockup / })).toHaveCount(14);
  await expect(page.locator('.mockup-view-label')).toHaveText('front · blank');
  await expect(page.getByRole('button', { name: 'Back only', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('slider', { name: 'Size' })).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'View mockup 14', exact: true }).click();
  await expect(page.locator('.mockup-view-label')).toHaveText('back · printed');
  await expect(page.getByRole('img', { name: 'Fourthwall mockup 14' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Fourthwall mockup 14' })).toHaveAttribute(
    'src',
    'https://example.com/view-19.png',
  );
  await page.getByRole('button', { name: 'Enlarge mockup' }).click();
  await expect(page.getByRole('dialog', { name: 'Shirt preview' })).toBeVisible();
  await expect(page.locator('.enlarged-mockup-label')).toHaveText('back · printed');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByText('Adjust', { exact: true }).click();
  await page.getByRole('slider', { name: 'Vertical' }).fill('50');
  await expect(page.getByRole('link', { name: 'Checkout', exact: true })).toHaveCount(0);
});

test('parcel picker and optional controls stay hidden until requested', async ({ page }) => {
  await openStudio(page);
  await expect(page.getByRole('textbox', { name: 'Token ID' })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Horizontal' })).not.toBeVisible();
  await expect(page.getByRole('slider', { name: 'Size' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Resume last design' })).toHaveCount(0);
  await expect(page.getByText('More options', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save frame details' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'White', exact: true })).not.toBeVisible();
  const picker = page.getByRole('button', { name: /Choose parcel/ });
  await picker.click();
  await expect(page.getByRole('dialog', { name: 'Choose a Parcel' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await picker.click();
  await page.getByRole('textbox', { name: 'Token ID' }).fill('4795');
  await page.getByRole('button', { name: 'Open parcel', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Choose parcel/ })).toContainText('Parcel #4795');
  await page.locator('.color-picker summary').click();
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await expect(page.locator('.color-picker summary')).toContainText('White');
  await expect(page.getByRole('button', { name: 'White', exact: true })).not.toBeVisible();
});

test('poster selection preserves captured background colors through preview, export, and checkout', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  const address = '0x0000000000000000000000000000000000000001';
  const poster = {
    kind: 'poster',
    id: 'test-poster',
    name: 'Enhanced Matte Paper Poster',
    region: 'default',
    width: 1500,
    height: 2100,
    regions: [{ id: 'default', side: 'print', width: 1500, height: 2100 }],
    colors: [{ name: 'Printed', hex: '#ffffff', sizes: ['5" x 7"', '12" x 18"', '18" x 24"'] }],
    sizeRegions: {
      '5" x 7"': { id: 'default', side: 'print', width: 1500, height: 2100 },
      '12" x 18"': { id: 'default', side: 'print', width: 3600, height: 5400 },
      '18" x 24"': { id: 'default', side: 'print', width: 5400, height: 7200 },
    },
  };
  const shirt = {
    kind: 'shirt',
    id: 'test-shirt',
    name: 'Test tee',
    region: 'front_large',
    width: 2250,
    height: 2700,
    regions: ['front', 'back'].map((side) => ({
      id: side + '_large',
      side,
      width: 2250,
      height: 2700,
    })),
    colors: [{ name: 'White', hex: '#ffffff', sizes: ['M'] }],
  };
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true, posters: true } }),
  );
  await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.route('**/api/garment*', (route) =>
    route.fulfill({ json: route.request().url().includes('product=poster') ? poster : shirt }),
  );
  let upload: Buffer | undefined;
  const ids: string[] = [];
  let productRequests = 0;
  let currentDesign: Record<string, unknown> = {};
  await page.route('https://example.com/poster.png', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="70"/>',
    }),
  );
  await page.route('**/api/designs', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          designs: currentDesign.id
            ? [{ ...currentDesign, created_at: 1798110000000, thumbnail_url: null }]
            : [],
          cursor: null,
        },
      });
    const headers = route.request().headers();
    expect(headers['x-template-id']).toBe('test-poster');
    expect(headers['x-region-id']).toBe('default');
    expect(headers['x-print-size']).toBe('18" x 24"');
    upload = route.request().postDataBuffer()!;
    ids.push(headers['x-design-id']);
    currentDesign = {
      id: headers['x-design-id'],
      token_id: 1674,
      status: 'saved',
      product_kind: 'poster',
      template_id: 'test-poster',
      region: 'default',
      color: 'Printed',
      size: '18" x 24"',
      placement: JSON.parse(headers['x-placement']),
      checkout_url: null,
      error: null,
    };
    return route.fulfill({ json: currentDesign });
  });
  await page.route('**/api/designs/*/preview', (route) => {
    expect(route.request().postDataJSON()).toEqual({ color: 'Printed', size: '18" x 24"' });
    currentDesign = {
      ...currentDesign,
      status: 'preview_ready',
      mockups: [{ url: 'https://example.com/poster.png', region: 'default' }],
    };
    return route.fulfill({ json: currentDesign });
  });
  await page.route(/\/api\/designs\/[^/]+$/, (route) => route.fulfill({ json: currentDesign }));
  await page.route('**/api/designs/*/product', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      color: 'Printed',
      size: '18" x 24"',
      region: 'default',
    });
    productRequests++;
    return route.fulfill({
      json: {
        ...currentDesign,
        status: 'ready',
        checkout_url: 'https://example.fourthwall.com/cart/checkout?products=poster-variant:1',
      },
    });
  });
  await page.route('https://example.fourthwall.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Mock poster checkout</h1>' }),
  );
  await page.reload();
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'capture', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Select captured frame 1' })).toBeVisible();
  const nativeFrame = page.frames().find((frame) => frame.parentFrame())!;
  await nativeFrame.locator('.r').evaluate((root) => {
    (root as HTMLElement).style.backgroundColor = '#ffffff';
  });
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Poster placement preview using your captured frame' }),
  ).toBeVisible();
  await expect(page.locator('.poster > rect').last()).toHaveCSS('fill', 'rgb(53, 69, 60)');
  await expect(page.getByRole('group', { name: 'Print side' })).toHaveCount(0);
  await expect(page.locator('.print-side-control')).toHaveCount(0);
  await expect(page.locator('.color-picker')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Poster size' })).toContainText('5" x 7"');
  await page.setViewportSize({ width: 1600, height: 1100 });
  for (const paperSize of ['5" x 7"', '12" x 18"', '18" x 24"']) {
    await page.getByRole('button', { name: paperSize, exact: true }).click();
    const bounds = await page.locator('.poster').evaluate((svg) => {
      const box = svg.getBoundingClientRect();
      const paper = svg.querySelector('rect')!.getBoundingClientRect();
      return {
        widthGap: Math.abs(box.width - paper.width),
        heightGap: Math.abs(box.height - paper.height),
        height: box.height,
      };
    });
    expect(bounds.widthGap).toBeLessThan(1);
    expect(bounds.heightGap).toBeLessThan(1);
    expect(bounds.height).toBeLessThanOrEqual(441);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByText('Adjust', { exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Size' })).toHaveValue('90');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 5400 7200');
  await page.getByRole('button', { name: 'preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  expect(productRequests).toBe(0);
  const exported = await page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const result = {
        width: bitmap.width,
        height: bitmap.height,
        corner: [...context.getImageData(0, 0, 1, 1).data],
      };
      bitmap.close();
      return result;
    },
    [...upload!],
  );
  expect(exported).toEqual({ width: 5400, height: 7200, corner: [53, 69, 60, 255] });
  await page.getByRole('button', { name: '12" x 18"', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toHaveCount(0);
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 3600 5400');
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Mockup views' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Select captured frame 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 5400 7200');
  await page.getByRole('button', { name: 'update preview', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  expect(new Set(ids).size).toBe(2);
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await page.getByRole('button', { name: 'saved designs', exact: true }).click();
  await page.locator('.design-card').click();
  await expect(page.getByRole('button', { name: 'Poster', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Enlarge mockup' }).click();
  await expect(page.getByRole('dialog', { name: 'Poster preview' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(page).toHaveURL(/products=poster-variant:1/);
  expect(productRequests).toBe(1);
});

test('parcel input accepts token IDs and rejects links and non-integer values', async ({
  page,
}) => {
  await openStudio(page);
  await page.getByRole('button', { name: /Choose parcel/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Choose a Parcel' });
  const input = page.getByRole('textbox', { name: 'Token ID', exact: true });
  await expect(dialog.getByText('Find your Parcels', { exact: true })).toBeVisible();
  for (const value of [
    'https://opensea.io/item/ethereum/0x4e1f41613c9084fdb9e34e11fae9412427480e56/4795',
    '',
    '0',
    '11105',
    '1.5',
    '1e3',
    'abc4795',
  ]) {
    await input.fill(value);
    await page.getByRole('button', { name: 'Open parcel', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('Enter a token ID from 1 to 11104.');
  }
  await input.fill(' 11104 ');
  await page.getByRole('button', { name: 'Open parcel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Choose parcel/ })).toContainText('Parcel #11104');
});

test('shows parcel coordinates and keeps technical sliders keyboard accessible', async ({
  page,
}) => {
  await openStudio(page);
  await expect(page.locator('.parcel-location')).toHaveText('level 10 at {24, 3}');
  await page.getByText('Adjust', { exact: true }).click();
  const size = page.getByRole('slider', { name: 'Size' });
  await size.focus();
  await page.keyboard.press('ArrowRight');
  await expect(size).toHaveValue('85');
  const horizontal = page.getByRole('slider', { name: 'Horizontal' });
  await horizontal.focus();
  await page.keyboard.press('Home');
  await expect(horizontal).toHaveValue('0');
  await page.keyboard.press('End');
  await expect(horizontal).toHaveValue('100');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

const catalogShirt = {
  kind: 'shirt',
  id: COMFORT_COLORS_TEMPLATE_ID,
  name: 'Comfort Colors shirt',
  region: 'front_large',
  width: 2250,
  height: 2700,
  regions: [{ id: 'front_large', side: 'front', width: 2250, height: 2700 }],
  colors: [
    { name: 'Black', hex: '#000000', sizes: ['M'] },
    { name: 'Neon Pink', hex: '#ff00aa', sizes: ['M', 'L'] },
  ],
};

for (const address of [null, '0x0000000000000000000000000000000000000002']) {
  test(`asks ${address ? 'a non-owner' : 'a guest'} to connect the owner wallet before preview`, async ({
    page,
  }) => {
    await openEntry(page);
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { ordering: true, gallery: true } }),
    );
    await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
    await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
    await page.route('**/api/parcels*', (route) =>
      route.fulfill({ json: { parcels: [], cursor: null } }),
    );
    const designWrites: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/designs'))
        designWrites.push(request.url());
    });
    await page.reload();
    await enterParcel(page, 1674);
    await page.getByRole('button', { name: 'capture', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Select captured frame 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page
      .getByRole('button', {
        name: address ? 'connect owner wallet' : 'connect wallet to preview',
        exact: true,
      })
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(
      page.getByText(
        'Sign a message to verify your wallet. No transaction, gas fee, or token approval.',
      ),
    ).toBeVisible();
    expect(designWrites).toEqual([]);
  });
}

test('shows variant pricing before capture and updates poster materials and estimates', async ({
  page,
}) => {
  await openEntry(page);
  const pricedShirt = {
    ...catalogShirt,
    prices: [
      { color: 'Black', size: 'M', currency: 'USD', base: 15.45, margin: 3.5, total: 18.95 },
      { color: 'Neon Pink', size: 'M', currency: 'USD', base: 16.45, margin: 3.5, total: 19.95 },
      { color: 'Neon Pink', size: 'L', currency: 'USD', base: 17.45, margin: 3.5, total: 20.95 },
    ],
  };
  const poster = {
    kind: 'poster',
    id: POSTER_TEMPLATE_ID,
    name: 'Enhanced Matte Paper Poster',
    region: 'default',
    width: 1500,
    height: 2100,
    regions: [{ id: 'default', side: 'print', width: 1500, height: 2100 }],
    colors: [{ name: 'Printed', hex: '#ffffff', sizes: ['5" x 7"', '12" x 18"', '18" x 24"'] }],
    prices: [
      { color: 'Printed', size: '5" x 7"', currency: 'USD', base: 5.5, margin: 3.5, total: 9 },
      { color: 'Printed', size: '12" x 18"', currency: 'USD', base: 11.5, margin: 3.5, total: 15 },
      { color: 'Printed', size: '18" x 24"', currency: 'USD', base: 13, margin: 3.5, total: 16.5 },
    ],
  };
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true, posters: true } }),
  );
  await page.route('**/api/garment*', (route) =>
    route.fulfill({
      json: route.request().url().includes('product=poster') ? poster : pricedShirt,
    }),
  );
  await page.reload();
  const overview = page.getByRole('region', { name: 'Price overview' });
  await expect(overview).toContainText('$18.95 usd');
  await expect(page.getByRole('button', { name: 'preview', exact: true })).toHaveCount(0);
  await expect(overview.getByText('price breakdown')).toHaveCount(0);
  await expect(overview.getByText('Shipping and taxes calculated at checkout.')).toHaveCount(0);
  await page.locator('.color-picker summary').click();
  await page.getByRole('button', { name: 'Neon Pink', exact: true }).click();
  await expect(overview).toContainText('$19.95 usd');
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await expect(overview).toContainText('$20.95 usd');
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(overview).toContainText('$9.00 usd');
  await expect(page.locator('.product-materials')).toContainText('189 g/m² matte paper');
  await page.getByRole('button', { name: '12" x 18"', exact: true }).click();
  await expect(overview).toContainText('$15.00 usd');
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(overview).toContainText('$16.50 usd');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/parcelwear-price-overview-mobile.png', fullPage: true });
});

test('missing catalog pricing does not show a guessed estimate', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.reload();
  await expect(
    page.getByText('Price estimate unavailable. Final price at checkout.'),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Price overview' })).toHaveCount(0);
});
test('loads real catalog colors even when wallet session restoration fails', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/session', (route) =>
    route.fulfill({ status: 502, json: { error: 'unavailable' } }),
  );
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.reload();
  await expect(page.getByRole('heading', { name: catalogShirt.name })).toBeVisible();
  await page.locator('.color-picker summary').click();
  await expect(page.getByRole('button', { name: 'Neon Pink', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ink', exact: true })).toHaveCount(0);
});
test('catalog failure offers a retry instead of substitute colors', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) =>
    route.fulfill({ status: 502, json: { error: 'unavailable' } }),
  );
  await page.reload();
  await expect(page.getByText('Could not load product options.')).toBeVisible();
  await expect(page.locator('.color-picker')).toHaveCount(0);
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.getByRole('button', { name: 'Retry product options' }).click();
  await expect(page.getByRole('heading', { name: catalogShirt.name })).toBeVisible();
});
test('saved designs handles errors and refreshes its empty state when reopened', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { address: '0x0000000000000000000000000000000000000001' } }),
  );
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.reload();
  await page.route('**/api/designs', (route) =>
    route.fulfill({ status: 503, json: { error: 'Try again later.' } }),
  );
  const trigger = page.getByRole('button', { name: 'saved designs', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'saved designs', exact: true });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.route('**/api/designs', (route) =>
    route.fulfill({ json: { designs: [], cursor: null } }),
  );
  await dialog.getByRole('button', { name: 'Retry designs' }).click();
  await expect(dialog.getByText(/Capture a frame and generate a preview/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.route('**/api/designs', (route) =>
    route.fulfill({
      json: {
        designs: [
          {
            id: 'saved',
            token_id: 4795,
            product_kind: 'shirt',
            status: 'preview_ready',
            created_at: 1798110000000,
          },
        ],
        cursor: null,
      },
    }),
  );
  await trigger.click();
  await expect(dialog.locator('.design-card')).toContainText('parcel #4795');
  await expect(dialog.getByText(/Capture a frame and generate a preview/)).toHaveCount(0);
});

test('reopens a previous design from the header without creating another product', async ({
  page,
}) => {
  await openEntry(page);
  const id = '11111111-1111-4111-8111-111111111111';
  const address = '0x0000000000000000000000000000000000000001';
  await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
  await page.route('**/api/parcels*', (route) =>
    route.fulfill({ json: { parcels: [], cursor: null } }),
  );
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.route('**/api/designs', (route) =>
    route.fulfill({
      json: {
        designs: [
          {
            id,
            token_id: 4795,
            product_kind: 'shirt',
            color: 'Black',
            size: 'M',
            status: 'preview_ready',
            created_at: 1798110000000,
            thumbnail_url: null,
          },
        ],
        cursor: null,
      },
    }),
  );
  await page.route(`**/api/designs/${id}`, (route) =>
    route.fulfill({
      json: {
        id,
        token_id: 4795,
        product_kind: 'shirt',
        template_id: COMFORT_COLORS_TEMPLATE_ID,
        color: 'Black',
        size: 'M',
        region: 'front_large',
        status: 'preview_ready',
        placement: { scale: 0.7, x: 0.5, y: 0.2 },
        mockups: Array.from({ length: 22 }, (_, index) => ({
          url: `https://example.com/history-${index}.png`,
        })),
        checkout_url: null,
        mockup_url: null,
        error: null,
      },
    }),
  );
  await page.route('https://example.com/history-*.png', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>',
    }),
  );
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') writes.push(request.url());
  });
  await page.reload();
  await enterParcel(page, 1674);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole('button', { name: 'saved designs', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'saved designs', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'saved designs', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'saved designs', exact: true }).click();
  await page.getByRole('dialog').locator('.design-card').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Choose parcel, current #4795/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
  await expect(page.locator('.mockup-view-label')).toHaveText('front · printed');
  await page.getByRole('button', { name: 'View mockup 9', exact: true }).click();
  await expect(page.locator('.mockup-view-label')).toHaveText('back · blank');
  expect(writes).toEqual([]);
});

test('rewinds JavaScript, random values, and CSS by 100ms and stops at zero', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openEntry(page);
  const replayArtwork = artwork.replace(
    /<script>[\s\S]*?<\/script>/,
    `<script>
    const root = document.querySelector('.r');
    root.dataset.initialRandom = String(Math.random());
    let ticks = 0;
    let frames = 0;
    setInterval(() => {
      root.querySelector('p').textContent = String(++ticks);
      root.dataset.random = String(Math.random());
      root.dataset.time = String(Date.now());
    }, 100);
    function animate() {
      root.dataset.frames = String(++frames);
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  </script>`,
  );
  await page.route('**/api/tokens/*', (route) =>
    route.fulfill({
      json: {
        id: 1674,
        html: replayArtwork,
        name: 'Parcel #1674',
        block: '123',
        owner: '0x0000000000000000000000000000000000000001',
      },
    }),
  );
  await enterParcel(page, 1674);
  const back = page.getByRole('button', { name: 'Back 0.1 seconds' });
  const forward = page.getByRole('button', { name: '+ 0.1 s' });
  const root = page.frameLocator('iframe').locator('.r');
  const state = () =>
    root.evaluate((element) => ({
      text: element.querySelector('p')!.textContent,
      color: getComputedStyle(element.querySelector('p')!).color,
      data: { ...(element as HTMLElement).dataset },
    }));
  await expect(back).toBeDisabled();
  await forward.click();
  await expect(page.locator('output')).toHaveText('0.1 s');
  const first = await state();
  await forward.click();
  await forward.click();
  await expect(page.locator('output')).toHaveText('0.3 s');
  const third = await state();
  await back.click();
  await expect(page.locator('output')).toHaveText('0.2 s');
  await back.click();
  await expect(page.locator('output')).toHaveText('0.1 s');
  await expect(forward).toBeEnabled();
  expect(await state()).toEqual(first);
  await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
  await page.getByRole('button', { name: 'capture', exact: true }).click();
  await expect(page.locator('.frame-strip')).toContainText('0.1s');
  await forward.click();
  await forward.click();
  await expect(page.locator('output')).toHaveText('0.3 s');
  expect(await state()).toEqual(third);
  for (const time of ['0.2 s', '0.1 s', '0.0 s']) {
    await back.click();
    await expect(page.locator('output')).toHaveText(time);
    await expect(forward).toBeEnabled();
  }
  await expect(back).toBeDisabled();
});

for (const phase of ['preview', 'checkout'] as const) {
  test(`${phase} shows queue progress and retries a saved busy design`, async ({ page }) => {
    await openEntry(page);
    const id = '11111111-1111-4111-8111-111111111111';
    const queued = phase === 'preview' ? 'preview_queued' : 'queued';
    let status = queued;
    let reason: string | null = 'rate_limit';
    const saved = () => ({
      id,
      token_id: 4795,
      product_kind: 'shirt',
      template_id: COMFORT_COLORS_TEMPLATE_ID,
      color: 'Black',
      size: 'M',
      region: 'front_large',
      status,
      queue_reason: reason,
      placement: { scale: 0.7, x: 0.5, y: 0.2 },
      mockups: [],
      checkout_url: null,
      mockup_url: null,
      error: status.endsWith('_busy')
        ? 'The shop is busy. Your design is saved. Try again when you are ready.'
        : null,
    });
    await page.route('**/api/session', (route) =>
      route.fulfill({ json: { address: '0x0000000000000000000000000000000000000001' } }),
    );
    await page.route('**/api/parcels*', (route) =>
      route.fulfill({ json: { parcels: [], cursor: null } }),
    );
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { ordering: true, gallery: true } }),
    );
    await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
    await page.route('**/api/designs', (route) =>
      route.fulfill({
        json: {
          designs: [{ ...saved(), created_at: 1798110000000, thumbnail_url: null }],
          cursor: null,
        },
      }),
    );
    await page.route(`**/api/designs/${id}`, (route) => route.fulfill({ json: saved() }));
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') writes.push(new URL(request.url()).pathname);
    });
    const retryPath = `/api/designs/${id}/${phase === 'preview' ? 'preview' : 'product'}`;
    await page.route(`**${retryPath}`, (route) => {
      status = queued;
      return route.fulfill({ json: saved() });
    });
    await page.reload();
    await page.getByRole('button', { name: 'saved designs', exact: true }).click();
    await page.locator('.design-card').click();
    await expect(
      page.getByRole('button', { name: `${phase} queued…`, exact: true }),
    ).toBeDisabled();
    await expect(page.getByText(/The print service is busy/)).toBeVisible();
    status = phase === 'preview' ? 'rendering' : 'creating';
    reason = null;
    await expect(
      page.getByRole('button', {
        name: phase === 'preview' ? 'generating preview…' : 'preparing checkout…',
        exact: true,
      }),
    ).toBeDisabled();
    status = phase === 'preview' ? 'preview_busy' : 'checkout_busy';
    await page.getByRole('button', { name: `retry ${phase}`, exact: true }).click();
    await expect(
      page.getByRole('button', { name: `${phase} queued…`, exact: true }),
    ).toBeDisabled();
    expect(writes).toEqual([retryPath]);
  });
}
