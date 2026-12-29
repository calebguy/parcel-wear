import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';
import { POSTER_TEMPLATE_ID } from '../../shared/posters';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener('message', (event) => {
      const visible = document.querySelector<HTMLIFrameElement>('iframe[aria-hidden="false"]');
      if (event.source !== visible?.contentWindow || event.data?.type !== 'state') return;
      document.body.dataset.playbackElapsed = String(event.data.elapsed);
    });
  });
});
async function playbackElapsed(page: Page) {
  return page.locator('body').evaluate((body) => Number(body.dataset.playbackElapsed));
}
async function expectPlaybackElapsed(page: Page, milliseconds: number) {
  await expect.poll(() => playbackElapsed(page)).toBeCloseTo(milliseconds, 4);
}
const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 560"><foreignObject width="388" height="560"><div xmlns="http://www.w3.org/1999/xhtml"><style>.r{box-sizing:border-box;width:388px;height:560px;padding:24px;display:grid;grid-template-columns:repeat(32,1fr);grid-template-rows:repeat(32,16px);background:#35453c}.r p{margin:0;display:flex;align-items:center;justify-content:center;font:14px monospace;color:#b7daea;animation:color 2s linear infinite}@keyframes color{50%{color:#fcaed4}}</style><div class="r">${'<p>+</p>'.repeat(1024)}</div><script>let i=0;setInterval(()=>{document.querySelector('.r p').textContent=String(++i%10)},100)</script></div></foreignObject></svg>`;
async function openEntry(page: Page) {
  await page.route('**/api/explore*', (route) =>
    route.fulfill({
      json: {
        parcels: [4795, 7913, 1679].map((id) => ({ id, name: `level 10 at {24, 3}`, traits: [] })),
        cursor: null,
        filters: { levels: [7, 10, 13], zones: ['Nightrose', 'Everglades'] },
      },
    }),
  );
  await page.route('**/api/preview-session', (route) => route.fulfill({ json: { ready: true } }));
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
  await expect(page.getByRole('region', { name: 'Explore terraforms' })).toBeVisible();
}
async function openSearch(page: Page) {
  const search = page.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
  await search.click();
  return search;
}
async function enterParcel(page: Page, id: number) {
  const backToArtwork = page.getByRole('button', { name: 'Close print panel' });
  if (await backToArtwork.isVisible()) await backToArtwork.click();
  const search = await openSearch(page);
  await search.fill(String(id));
  await search.press('Enter');
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
}
async function openStudio(page: Page) {
  await openEntry(page);
  await enterParcel(page, 1674);
}
test('print hint pulses twice and stays finished after playback interaction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openStudio(page);
  const ring = page.locator('.capture-ring');
  await expect(ring).toHaveCSS('animation-name', 'capture-ring-pulse');
  await expect(ring).toHaveCSS('animation-iteration-count', '2');
  await expect(ring).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'Forward 0.1 seconds' }).click();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await expect(ring).toHaveCSS('animation-name', 'none');
});

for (const interaction of ['hover', 'focus'] as const) {
  test(`print hint stops on ${interaction}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openStudio(page);
    const ring = page.locator('.capture-ring');
    await expect(ring).toHaveCSS('animation-name', 'capture-ring-pulse');
    await page.getByRole('button', { name: 'print', exact: true })[interaction]();
    await expect(ring).toHaveCSS('animation-name', 'none');
  });
}

test('print hint respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page);
  await expect(page.locator('.capture-ring')).toHaveCSS('animation-name', 'none');
});

test('starts with header search and opens a parcel without connecting a wallet', async ({
  page,
}) => {
  const artworkRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/tokens/')) artworkRequests.push(path);
  });
  await openEntry(page);
  const header = page.getByRole('banner');
  const search = header.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
  await expect(search).toBeVisible();
  await openSearch(page);
  await expect(search).toBeFocused();
  await expect(header.getByRole('button', { name: /connect wallet/i })).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'choose a parcel' })).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  await expect(page.locator('.explore-home > .moment')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'print', exact: true })).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
  await search.fill('#0');
  await search.press('Enter');
  await expect(page.getByText('no matches — try a token id, lvl, or zone')).toBeVisible();
  expect(artworkRequests).toEqual([]);
  await enterParcel(page, 4795);
  await expect(page.locator('.moment-heading .parcel-selector:visible')).toHaveText('Parcel #4795');
  expect(artworkRequests).toEqual(['/api/tokens/4795']);
});

test('viewer follows header padding changes without leaving a gap', async ({ page }) => {
  await openEntry(page);
  await enterParcel(page, 4795);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--masthead-height'),
      ),
    )
    .toBe('40px');
  for (const padding of ['10px', '0px']) {
    await page.getByRole('banner').evaluate((header, padding) => {
      header.style.minHeight = `calc(40px + ${padding} + ${padding})`;
      header.style.paddingBlock = padding;
    }, padding);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const header = document.querySelector('.masthead')!.getBoundingClientRect();
          const viewer = document
            .querySelector('.gallery-workspace.is-viewing')!
            .getBoundingClientRect();
          return viewer.top - header.bottom;
        }),
      )
      .toBe(0);
  }
});

test('search is always visible and preserves active filters when focus leaves', async ({
  page,
}) => {
  await openEntry(page);
  const trigger = page.getByRole('button', { name: 'Search parcels', exact: true });
  const search = page.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
  await expect(search).toBeVisible();
  await expect(search).not.toBeFocused();
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await trigger.focus();
  await trigger.press('Enter');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await page.getByRole('slider', { name: 'Parcel size' }).focus();
  await expect(search).toBeVisible();
  await trigger.click();
  await search.fill('level 13');
  await search.press('Enter');
  await page.getByRole('slider', { name: 'Parcel size' }).focus();
  await expect(search).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove level 13 filter' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Remove level 13 filter' }).click();
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(search).toBeVisible();
});

for (const address of [null, '0x0000000000000000000000000000000000000002']) {
  test(`header search shrinks to keep zoom controls inline ${address ? 'with a wallet' : 'for guests'}`, async ({
    page,
  }) => {
    await openEntry(page);
    await page.route('**/api/session', (route) => route.fulfill({ json: { address } }));
    await page.route('**/api/explore*', (route) =>
      route.fulfill({
        json: {
          parcels: [{ id: 4795, name: 'level 10 at {24, 3}', traits: [] }],
          cursor: null,
          total: 9911,
          filters: { levels: [7, 10, 13], zones: ['Nightrose'] },
        },
      }),
    );
    await page.reload();
    const search = page.getByRole('combobox');
    for (const width of [1440, 1100, 901, 900, 830, 750, 701]) {
      await page.setViewportSize({ width, height: 1000 });
      await search.focus();
      await expect(page.locator('.header-gallery-controls')).toBeVisible();
      await expect
        .poll(() =>
          page.getByRole('banner').evaluate((header) => {
            const brand = header.querySelector('.wordmark')!.getBoundingClientRect();
            const controls = header
              .querySelector('.header-gallery-controls')!
              .getBoundingClientRect();
            const input = header.querySelector('input[role="combobox"]')!.getBoundingClientRect();
            return {
              sameRow: Math.abs(brand.y + brand.height / 2 - controls.y - controls.height / 2) < 1,
              fits: input.width > 0 && input.right <= controls.left && controls.right <= innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
            };
          }),
        )
        .toEqual({ sameRow: true, fits: true, scrollWidth: width });
      if (!address) {
        await expect
          .poll(() =>
            page.getByRole('banner').evaluate((header) => {
              const controls = header.querySelector('.header-gallery-controls')!;
              const inset = parseFloat(getComputedStyle(header).paddingRight);
              return (
                header.getBoundingClientRect().right -
                inset -
                controls.getBoundingClientRect().right
              );
            }),
          )
          .toBeCloseTo(0, 1);
      }
      await search.press('Escape');
    }
    await page.screenshot({ path: `/tmp/parcel-header-${address ? 'wallet' : 'guest'}-701.png` });
  });
}

test('mobile header keeps search inline and only adds a row for active filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEntry(page);
  await page.route('**/api/explore*', (route) =>
    route.fulfill({
      json: {
        parcels: [{ id: 4795, name: 'level 13 at {24, 3}', traits: [] }],
        cursor: null,
        total: new URL(route.request().url()).searchParams.has('level') ? 82 : 9911,
        filters: { levels: [7, 10, 13], zones: ['Nightrose'] },
      },
    }),
  );
  await page.reload();
  const header = page.getByRole('banner');
  const search = page.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
  for (const width of [320, 390, 500]) {
    await page.setViewportSize({ width, height: 844 });
    const before = (await header.boundingBox())!;
    expect(before.height).toBeLessThanOrEqual(58);
    await expect(search).toBeVisible();
    await expect(page.locator('.header-gallery-controls')).toBeHidden();
    const input = (await search.boundingBox())!;
    expect(input.y + input.height).toBeLessThanOrEqual(before.y + before.height);
    await search.click();
    await expect(page.locator('.mobile-search-controls')).toContainText('9,911 parcels');
    await expect(page.getByRole('slider', { name: 'Parcel size' })).toBeVisible();
    expect(await header.boundingBox()).toEqual(before);
    const menu = (await page.locator('.parcel-search-menu').boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(width);
    await search.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await search.fill('level 13');
  await search.press('Enter');
  const pill = page.getByRole('button', { name: 'Remove level 13 filter' });
  await expect(pill).toBeVisible();
  expect((await pill.boundingBox())!.y).toBeGreaterThanOrEqual(
    (await search.boundingBox())!.y + (await search.boundingBox())!.height,
  );
  await search.click();
  await expect(page.locator('.mobile-search-controls')).toContainText('82 parcels');
  await search.press('Escape');
  await page.screenshot({ path: '/tmp/parcel-mobile-header-filter.png' });
  await pill.click();
  await expect(pill).toHaveCount(0);
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(58);
  await search.press('Escape');
  await page.screenshot({ path: '/tmp/parcel-mobile-header.png' });
});

test.describe('touch search', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  for (const mode of ['gallery', 'viewer', 'print']) {
    test(`tapping suggestions selects filters and parcels from ${mode}`, async ({ page }) => {
      await openEntry(page);
      if (mode !== 'gallery') {
        await page.locator('.explore-card').first().tap();
        await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
      }
      if (mode === 'print') {
        await page.getByRole('button', { name: 'print', exact: true }).tap();
        await expect(page.getByRole('button', { name: 'Close print panel' })).toBeFocused();
      }
      const search = page.getByRole('combobox');
      await search.tap();
      await expect(search).toHaveCSS('font-size', '16px');
      await search.evaluate((element) => (element as HTMLInputElement).blur());
      await page.getByRole('option', { name: 'lvl 7', exact: true }).tap();
      await expect(page.getByRole('button', { name: 'Remove level 7 filter' })).toBeVisible();
      await search.tap();
      await search.fill('Nightrose');
      await page.getByRole('option', { name: 'zone Nightrose', exact: true }).tap();
      await expect(
        page.getByRole('button', { name: 'Remove zone Nightrose filter' }),
      ).toBeVisible();
      await search.tap();
      const zoom = page.locator('.mobile-search-controls');
      const slider = zoom.getByRole('slider', { name: 'Parcel size' });
      const initialSize = Number(await slider.inputValue());
      await search.evaluate((element) => (element as HTMLInputElement).blur());
      await zoom.getByRole('button', { name: 'Smaller parcels' }).tap();
      await expect(slider).toHaveValue(String(initialSize - 1));
      await zoom.getByRole('button', { name: 'Larger parcels' }).tap();
      await expect(slider).toHaveValue(String(initialSize));
      await page.locator('.wordmark').tap();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await search.tap();
      await search.fill('4795');
      await page.getByRole('option', { name: /4795/ }).first().tap();
      await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
    });
  }
});

test('focusing search keeps the header and artwork positions stable', async ({ page }) => {
  await openEntry(page);
  const trigger = page.getByRole('button', { name: 'Search parcels', exact: true });
  const search = page.getByRole('combobox', { name: 'Search parcels, levels, and zones' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(
      page.locator('.header-gallery-controls input[aria-label="Parcel size"]'),
    ).toHaveAttribute('max', String(width === 390 ? 5 : 16));
    for (const mode of ['gallery', 'viewer']) {
      if (mode === 'viewer') await page.locator('.explore-card').first().click();
      const header = page.getByRole('banner');
      const grid = page.locator('.parcel-grid');
      const headerBefore = await header.boundingBox();
      const gridBefore = await grid.boundingBox();
      await trigger.click();
      await expect(search).toBeFocused();
      expect(await header.boundingBox()).toEqual(headerBefore);
      expect(await grid.boundingBox()).toEqual(gridBefore);
      await search.press('Escape');
      await expect(search).toBeVisible();
      expect(await header.boundingBox()).toEqual(headerBefore);
      if (mode === 'viewer')
        await page.getByRole('button', { name: 'Close parcel viewer' }).click();
    }
  }
});

test('gallery density responds to screen size, keyboard, and dragging without fetching again', async ({
  page,
}) => {
  let galleryRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/explore') galleryRequests++;
  });
  await openEntry(page);
  await expect(page.locator('.explore-card')).toHaveCount(3);
  const initialRequests = galleryRequests;
  const slider = page.getByRole('slider', { name: 'Parcel size' });
  const ticks = page.locator('.gallery-density-ticks > span:visible');
  await expect(slider).toHaveValue('13');
  await expect(ticks).toHaveCount(14);
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(slider).toHaveValue('8');
  await expect(ticks).toHaveCount(9);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('combobox', { name: 'Search parcels, levels, and zones' }).focus();
  await expect(slider).toHaveValue('4');
  await expect(ticks).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(slider).toHaveValue('13');
  const card = page.locator('.explore-card').first();
  const initialWidth = (await card.boundingBox())!.width;
  await slider.focus();
  await slider.press('End');
  await expect(slider).toHaveValue('16');
  expect((await card.boundingBox())!.width).toBeGreaterThan(initialWidth);
  await slider.press('Home');
  await expect(slider).toHaveValue('3');
  expect((await card.boundingBox())!.width).toBeLessThan(initialWidth / 2);
  await expect(slider).toHaveAttribute('aria-valuetext', '16 parcels per row');
  const bounds = (await slider.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(1000);
  await page.mouse.move(bounds.x + 4, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width - 4, bounds.y + bounds.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(slider).toHaveValue('16');
  expect(galleryRequests).toBe(initialRequests);
});

test('gallery zoom persists across reloads and split views without losing the desktop choice on mobile', async ({
  page,
}) => {
  await openEntry(page);
  const slider = page.getByRole('slider', { name: 'Parcel size' });
  await slider.fill('3');
  await page.reload();
  await expect(slider).toHaveAttribute('aria-valuetext', '16 parcels per row');
  await page.locator('.explore-card').first().click();
  await expect(slider).toHaveAttribute('aria-valuetext', '8 parcels per row');
  await slider.fill('3');
  await page.reload();
  await expect(slider).toHaveAttribute('aria-valuetext', '7 parcels per row');
  await page.getByRole('button', { name: 'Close parcel viewer' }).click();
  await expect(slider).toHaveAttribute('aria-valuetext', '14 parcels per row');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('combobox', { name: 'Search parcels, levels, and zones' }).focus();
  await expect(slider).toHaveAttribute('aria-valuetext', '5 parcels per row');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(slider).toHaveAttribute('aria-valuetext', '14 parcels per row');
});

for (const stored of ['broken', '-4', '2.5', 'Infinity']) {
  test(`gallery zoom ignores invalid saved columns: ${stored}`, async ({ page }) => {
    await page.addInitScript(
      (value) => localStorage.setItem('parcel-wear:gallery-columns', value),
      stored,
    );
    await openEntry(page);
    await expect(page.getByRole('slider', { name: 'Parcel size' })).toHaveAttribute(
      'aria-valuetext',
      '6 parcels per row',
    );
  });
}

test('gallery zoom remains usable when local storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    });
  });
  await openEntry(page);
  const slider = page.getByRole('slider', { name: 'Parcel size' });
  await expect(slider).toHaveAttribute('aria-valuetext', '6 parcels per row');
  await slider.fill('3');
  await expect(slider).toHaveAttribute('aria-valuetext', '16 parcels per row');
  await page.reload();
  await expect(slider).toHaveAttribute('aria-valuetext', '6 parcels per row');
});

for (const width of [390, 900, 1440]) {
  const modes = width === 390 ? ['gallery'] : ['gallery', 'viewer'];
  for (const mode of modes) {
    test(`density ticks align with every allowed thumb position in ${mode} at ${width}px`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 1000 });
      await openEntry(page);
      const slider = page.getByRole('slider', { name: 'Parcel size' });
      const ticks = page.locator('.gallery-density-ticks > span:visible');
      if (width === 390)
        await page.getByRole('combobox', { name: 'Search parcels, levels, and zones' }).focus();
      if (mode === 'viewer') {
        await page.locator('.explore-card').first().click();
        await expect(
          page.getByRole('button', { name: 'Play animation', exact: true }),
        ).toBeEnabled();
      }
      const fullMax = width === 390 ? 5 : width === 900 ? 10 : 16;
      await expect(slider).toHaveAttribute(
        'max',
        String(mode === 'viewer' ? Math.ceil(fullMax / 2) : fullMax),
      );
      const min = Number(await slider.getAttribute('min'));
      const max = Number(await slider.getAttribute('max'));
      await expect(ticks).toHaveCount(max - min + 1);
      for (let value = min; value <= max; value++) {
        await slider.fill(String(value));
        const tick = (await ticks.nth(value - min).boundingBox())!;
        const track = (await slider.boundingBox())!;
        const thumbWidth = await slider.evaluate((input) =>
          parseFloat(getComputedStyle(input).getPropertyValue('--density-thumb-width')),
        );
        const thumbCenter =
          track.x + thumbWidth / 2 + ((value - min) / (max - min)) * (track.width - thumbWidth);
        expect(tick.x + tick.width / 2).toBeCloseTo(thumbCenter, 1);
        await page.mouse.click(tick.x + tick.width / 2, track.y + track.height / 2);
        await expect(slider).toHaveValue(String(value));
      }
    });
  }
}

test('size buttons enlarge and shrink parcels and stop at the limits', async ({ page }) => {
  await openEntry(page);
  const slider = page.getByRole('slider', { name: 'Parcel size' });
  const smaller = page.getByRole('button', { name: 'Smaller parcels' });
  const larger = page.getByRole('button', { name: 'Larger parcels' });
  for (const mode of ['gallery', 'viewer', 'mobile']) {
    if (mode === 'viewer') await page.locator('.explore-card').first().click();
    if (mode === 'mobile') {
      await page.getByRole('button', { name: 'Close parcel viewer' }).click();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('combobox', { name: 'Search parcels, levels, and zones' }).focus();
      await expect(slider).toHaveAttribute('max', '5');
    }
    const min = Number(await slider.getAttribute('min'));
    const max = Number(await slider.getAttribute('max'));
    await slider.fill(String(min));
    await expect(smaller).toBeDisabled();
    const card = page.locator('.explore-card').first();
    const smallestWidth = (await card.boundingBox())!.width;
    await larger.click();
    await expect(slider).toHaveValue(String(min + 1));
    expect((await card.boundingBox())!.width).toBeGreaterThan(smallestWidth);
    await smaller.focus();
    await smaller.press('Enter');
    await expect(slider).toHaveValue(String(min));
    expect((await card.boundingBox())!.width).toBeCloseTo(smallestWidth, 1);
    await slider.fill(String(max - 1));
    await larger.click();
    await expect(slider).toHaveValue(String(max));
    await expect(larger).toBeDisabled();
    await smaller.click();
    await expect(slider).toHaveValue(String(max - 1));
  }
});

for (const viewport of [
  { width: 390, height: 844, columns: 5 },
  { width: 1440, height: 1000, columns: 6 },
  { width: 1920, height: 1600, columns: 16 },
]) {
  test(`gallery shimmers fill the viewport without visible copy at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((columns) => {
      localStorage.setItem('parcel-wear:gallery-columns', String(columns));
    }, viewport.columns);
    await openEntry(page);
    let releaseResults!: () => void;
    let releaseImage!: () => void;
    const resultsReady = new Promise<void>((resolve) => {
      releaseResults = resolve;
    });
    const imageReady = new Promise<void>((resolve) => {
      releaseImage = resolve;
    });
    await page.route('**/api/explore*', async (route) => {
      await resultsReady;
      await route.fulfill({
        json: {
          parcels: [
            { id: 1, name: 'level 1 at {0, 0}', traits: [], image: '/test-parcel.svg' },
            { id: 2, name: 'level 2 at {0, 0}', traits: [], image: '/missing-parcel.svg' },
          ],
          cursor: null,
          total: 2,
        },
      });
    });
    await page.route('**/test-parcel.svg', async (route) => {
      await imageReady;
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="388" height="560"><rect width="388" height="560" fill="red"/></svg>',
      });
    });
    await page.route('**/missing-parcel.svg', (route) => route.fulfill({ status: 404 }));
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect
        .poll(async () => {
          const last = await page.locator('.parcel-grid > .parcel-skeleton').last().boundingBox();
          return last ? last.y + last.height : 0;
        })
        .toBeGreaterThanOrEqual(viewport.height);
      await expect(page.getByRole('status')).toHaveClass('sr-only');
      await page.setViewportSize({ width: viewport.width, height: viewport.height + 200 });
      await expect
        .poll(async () => {
          const last = await page.locator('.parcel-grid > .parcel-skeleton').last().boundingBox();
          return last ? last.y + last.height : 0;
        })
        .toBeGreaterThanOrEqual(viewport.height + 200);
      const skeleton = page.locator('.parcel-skeleton').first();
      await expect
        .poll(() =>
          skeleton.evaluate((element) => getComputedStyle(element, '::after').animationName),
        )
        .toBe('parcel-shimmer');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect
        .poll(() =>
          skeleton.evaluate((element) => getComputedStyle(element, '::after').animationName),
        )
        .toBe('none');
      releaseResults();
      await expect(page.locator('.explore-card')).toHaveCount(2);
      await expect(page.locator('.parcel-grid > .parcel-skeleton')).toHaveCount(0);
      await expect(page.locator('.parcel-image').first().locator('.parcel-skeleton')).toBeVisible();
      await expect(page.getByText('preview unavailable')).toBeVisible();
      releaseImage();
      await expect(page.locator('.parcel-image').first().locator('img')).toHaveClass('is-ready');
      await expect(page.locator('.parcel-skeleton')).toHaveCount(0);
    } finally {
      releaseResults();
      releaseImage();
    }
  });
}

test('trackpad pinch changes columns within bounds and leaves ordinary scrolling alone', async ({
  page,
}) => {
  await openEntry(page);
  const grid = page.locator('.parcel-grid');
  const slider = page.getByRole('slider', { name: 'Parcel size' });
  await expect(slider).toHaveValue('13');
  const ordinaryScrollAllowed = await grid.evaluate((element) =>
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true })),
  );
  expect(ordinaryScrollAllowed).toBe(true);
  await expect(slider).toHaveValue('13');
  const pinchAllowed = await grid.evaluate((element) =>
    element.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: 80,
        ctrlKey: true,
        clientX: 200,
        clientY: 180,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(pinchAllowed).toBe(false);
  await expect(slider).toHaveValue('10');
  await grid.dispatchEvent('wheel', {
    deltaY: -2000,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(slider).toHaveValue('16');
  await grid.dispatchEvent('wheel', {
    deltaY: 2000,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(slider).toHaveValue('3');
  expect(
    await page
      .getByRole('banner')
      .evaluate((element) =>
        element.dispatchEvent(
          new WheelEvent('wheel', { ctrlKey: true, deltaY: -80, bubbles: true, cancelable: true }),
        ),
      ),
  ).toBe(true);
  await expect(slider).toHaveValue('3');
});

test('touch pinch and Safari gesture events use the same density control', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEntry(page);
  const grid = page.locator('.parcel-grid');
  const slider = page.locator('.header-gallery-controls input[aria-label="Parcel size"]');
  await expect(slider).toHaveValue('4');
  await grid.evaluate((element) => {
    const touches = [120, 200].map(
      (clientX, identifier) => new Touch({ identifier, target: element, clientX, clientY: 220 }),
    );
    element.dispatchEvent(
      new TouchEvent('touchstart', { touches, bubbles: true, cancelable: true }),
    );
    const spread = [80, 240].map(
      (clientX, identifier) => new Touch({ identifier, target: element, clientX, clientY: 220 }),
    );
    element.dispatchEvent(
      new TouchEvent('touchmove', { touches: spread, bubbles: true, cancelable: true }),
    );
  });
  await expect(slider).toHaveValue('5');
  await grid.evaluate((element) => {
    const touches = [150, 170].map(
      (clientX, identifier) => new Touch({ identifier, target: element, clientX, clientY: 220 }),
    );
    element.dispatchEvent(
      new TouchEvent('touchmove', { touches, bubbles: true, cancelable: true }),
    );
    element.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true }));
  });
  await expect(slider).toHaveValue('1');
  expect(
    await page
      .locator('.explore-card')
      .first()
      .evaluate((element) =>
        element.dispatchEvent(
          new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }),
        ),
      ),
  ).toBe(false);
  await expect(page.locator('.explore-home')).toBeVisible();
  await grid.evaluate((element) => {
    element.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true }));
    const gesture = new Event('gesturechange', { bubbles: true, cancelable: true });
    Object.defineProperty(gesture, 'scale', { value: 2 });
    element.dispatchEvent(gesture);
    element.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
  });
  await expect(slider).toHaveValue('3');
});

test('combined search applies and removes level and zone filters', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/explore') queries.push(url.searchParams);
  });
  await openEntry(page);
  const search = await openSearch(page);
  await search.fill('level 13');
  await search.press('Enter');
  await expect.poll(() => queries.at(-1)?.get('level')).toBe('13');
  await search.fill('night');
  await page.getByRole('option', { name: 'zone Nightrose' }).click();
  await expect.poll(() => queries.at(-1)?.get('zone')).toBe('Nightrose');
  expect(queries.at(-1)?.get('level')).toBe('13');
  await search.fill('level 13');
  await search.press('Enter');
  await expect(page.getByText('loading parcels…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove level 13 filter' }).click();
  await expect.poll(() => queries.at(-1)?.get('level')).toBe(null);
  expect(queries.at(-1)?.get('zone')).toBe('Nightrose');
  await page.getByRole('button', { name: 'Remove zone Nightrose filter' }).click();
  await expect.poll(() => queries.at(-1)?.get('zone')).toBe(null);
});

test('search supports keyboard suggestions, no matches, and direct parcel navigation', async ({
  page,
}) => {
  await openEntry(page);
  const search = await openSearch(page);
  await search.fill('level');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove level 10 filter' })).toBeVisible();
  await search.fill('not a real zone');
  await expect(page.getByText('no matches — try a token id, lvl, or zone')).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await search.fill('#1674');
  await search.press('Enter');
  await expect(page.getByRole('region', { name: 'Viewing parcel 1674' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Parcel size' })).toBeVisible();
});

test('infinite scrolling appends results, recovers failed loads, and resets filtered results', async ({
  page,
}) => {
  await openEntry(page);
  let failNextBatch = true;
  const cursors: (string | null)[] = [];
  await page.route('**/api/explore*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const cursor = params.get('cursor');
    cursors.push(cursor);
    const total = params.get('zone') === 'Empty' ? 0 : params.has('level') ? 5 : 250;
    const after = Number(cursor?.split(':')[1] || 0);
    if (after === 120 && failNextBatch) {
      failNextBatch = false;
      return route.fulfill({ status: 503, json: { error: 'Gallery temporarily unavailable' } });
    }
    const end = Math.min(after + 120, total);
    return route.fulfill({
      json: {
        parcels: Array.from({ length: Math.max(0, end - after) }, (_, index) => ({
          id: after + index + 1,
          name: 'level 13 at {1, 1}',
          traits: [],
        })),
        total,
        cursor: end < total ? `index:${end}` : null,
        filters: { levels: [13], zones: ['Empty'] },
      },
    });
  });
  await page.reload();
  await expect(page.locator('.explore-card')).toHaveCount(120);
  await expect(page.getByText('250 parcels', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Gallery pagination' })).toHaveCount(0);
  await page.locator('.gallery-sentinel').evaluate((sentinel) => {
    window.scrollTo(0, window.scrollY + sentinel.getBoundingClientRect().top - innerHeight - 800);
  });
  expect((await page.locator('.gallery-sentinel').boundingBox())!.y).toBeGreaterThan(1000);
  await expect(page.getByRole('alert')).toHaveText('Gallery temporarily unavailable');
  await expect(page.locator('.explore-card')).toHaveCount(120);
  await page.getByRole('button', { name: 'retry gallery' }).click();
  await expect(page.locator('.explore-card')).toHaveCount(240);
  await expect(page.locator('.explore-card').first()).toContainText('#1');
  await page.locator('.gallery-sentinel').scrollIntoViewIfNeeded();
  await expect(page.locator('.explore-card')).toHaveCount(250);
  const completedRequestCount = cursors.length;
  await page.locator('.gallery-sentinel').scrollIntoViewIfNeeded();
  await expect(page.getByText('loading parcels…')).toHaveCount(0);
  expect(cursors.length).toBe(completedRequestCount);
  const search = await openSearch(page);
  await search.fill('level 13');
  await search.press('Enter');
  await expect(page.locator('.explore-card')).toHaveCount(5);
  await expect(page.getByText('5 parcels', { exact: true })).toBeVisible();
  expect(cursors.at(-1)).toBe(null);
  await page.getByRole('button', { name: 'Remove level 13 filter' }).click();
  await search.press('Escape');
  await expect(page.locator('.explore-card')).toHaveCount(120);
  await openSearch(page);
  await search.fill('Empty');
  await search.press('Enter');
  await expect(page.getByText('0 parcels', { exact: true })).toBeVisible();
  await expect(page.locator('.explore-card')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('No parcels in Empty.');
  await page.getByRole('button', { name: 'remove zone Empty', exact: true }).click();
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('250 parcels');
  await expect(page.getByRole('button', { name: 'Remove zone Empty filter' })).toHaveCount(0);
});

test('connecting a wallet keeps the gallery open without a parcel picker', async ({ page }) => {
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
  await expect(page.getByTitle('Disconnect wallet')).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Choose a Parcel' })).toHaveCount(0);
  await enterParcel(page, 4795);
  await expect(page.locator('.moment-heading .parcel-selector:visible')).toHaveText('Parcel #4795');
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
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
  await expect(await openSearch(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await enterParcel(page, 1674);
  await expect(page.locator('.moment-heading .parcel-selector:visible')).toHaveText('Parcel #1674');
});

test('captures a printable frame and downloads it', async ({ page }) => {
  await openStudio(page);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download artwork' }).click();
  expect((await download).suggestedFilename()).toMatch(/^terraform-1674-\d+ms.png$/);
});
test('pause freezes JavaScript and CSS; stepping advances exactly 100ms', async ({ page }) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Pause animation' }).click();
  await expect(page.getByRole('button', { name: 'Play animation', exact: true })).toBeVisible();
  const art = page.frames().find((frame) => frame.parentFrame())!;
  const before = await art
    .locator('.r p')
    .first()
    .evaluate((el) => ({ text: el.textContent, color: getComputedStyle(el).color }));
  const time = await playbackElapsed(page);
  await expect(page.locator('.transport output')).toHaveCount(0);
  await page.waitForTimeout(350);
  expect(
    await art
      .locator('.r p')
      .first()
      .evaluate((el) => ({ text: el.textContent, color: getComputedStyle(el).color })),
  ).toEqual(before);
  await page.getByRole('button', { name: 'Forward 0.1 seconds' }).click();
  await expect.poll(async () => (await playbackElapsed(page)) - time).toBeCloseTo(100);
});
test('fits the mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
for (const width of [1440, 390]) {
  test(`capture reveals only the completed shirt preview at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openEntry(page);
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { ordering: true, gallery: true } }),
    );
    let releaseCatalog!: () => void;
    const catalogGate = new Promise<void>((resolve) => {
      releaseCatalog = resolve;
    });
    await page.route('**/api/garment', async (route) => {
      await catalogGate;
      await route.fulfill({ json: catalogShirt });
    });
    let releasePhoto!: () => void;
    const photoGate = new Promise<void>((resolve) => {
      releasePhoto = resolve;
    });
    await page.route(/\/black-front\.png(?:\?.*)?$/, async (route) => {
      if (route.request().resourceType() !== 'image') return route.continue();
      await photoGate;
      await route.continue();
    });
    await page.reload();
    const catalogRequest = page.waitForRequest('**/api/garment');
    await enterParcel(page, 1674);
    await catalogRequest;
    const capture = page.getByRole('button', { name: 'print', exact: true });
    await capture.click();
    await expect(capture).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('dialog', { name: 'your print' })).toHaveCount(0);
    const photoRequest = page.waitForRequest(/\/black-front\.png(?:\?.*)?$/);
    releaseCatalog();
    await photoRequest;
    await expect(capture).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.shirt')).toHaveCount(0);
    releasePhoto();
    await expect(page.getByRole('dialog', { name: 'your print' })).toBeVisible();
    await expect(page.locator('.shirt-photo')).toBeVisible();
    await expect(page.locator('.shirt-print-artwork')).toHaveAttribute('href', /^blob:/);
    await expect(page.getByText('Loading product options…')).toHaveCount(0);
    await expect(capture).toHaveAttribute('aria-busy', 'false');
  });
}

test('capture preview can recover from a failed shirt photo', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  const photoPattern = /\/black-front\.png(?:\?.*)?$/;
  await page.route(photoPattern, (route) =>
    route.request().resourceType() === 'image' ? route.abort() : route.continue(),
  );
  await page.reload();
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByText('Could not load the print preview.')).toBeVisible();
  await expect(page.locator('.shirt-print-artwork')).toHaveCount(0);
  await page.unroute(photoPattern);
  await page.getByRole('button', { name: 'Retry preview' }).click();
  await expect(page.locator('.shirt-photo')).toBeVisible();
  await expect(page.locator('.shirt-print-artwork')).toHaveAttribute('href', /^blob:/);
});

test('closing a parcel cancels opening its capture preview', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  let releaseCatalog!: () => void;
  const catalogGate = new Promise<void>((resolve) => {
    releaseCatalog = resolve;
  });
  await page.route('**/api/garment', async (route) => {
    await catalogGate;
    await route.fulfill({ json: catalogShirt });
  });
  await page.reload();
  await enterParcel(page, 1674);
  const capture = page.getByRole('button', { name: 'print', exact: true });
  await capture.click();
  await expect(capture).toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Close parcel viewer' }).click();
  const catalogResponse = page.waitForResponse('**/api/garment');
  releaseCatalog();
  await catalogResponse;
  await expect(page.getByRole('dialog', { name: 'your print' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close parcel viewer' })).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`shirt color menu fits without scrolling the panel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openEntry(page);
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { ordering: true, gallery: true } }),
    );
    await page.route('**/api/garment', (route) =>
      route.fulfill({
        json: {
          ...catalogShirt,
          colors: [
            catalogShirt.colors[0],
            ...Array.from({ length: 48 }, (_, index) => ({
              name: `Color ${index}`,
              hex: '#555555',
              sizes: ['M'],
            })),
            { name: 'White', hex: '#ffffff', sizes: ['M'] },
          ],
        },
      }),
    );
    await page.reload();
    await enterParcel(page, 1674);
    await page.getByRole('button', { name: 'print', exact: true }).click();
    const trigger = page.locator('.color-picker summary');
    await trigger.scrollIntoViewIfNeeded();
    const panel = page.locator('.print-panel-content');
    const initialScroll = await panel.evaluate((element) => element.scrollTop);
    await trigger.click();
    const menu = page.locator('.color-row');
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    const triggerBounds = await trigger.boundingBox();
    const panelBounds = await panel.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(panelBounds!.y + 12);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(triggerBounds!.y - 7);
    expect(await panel.evaluate((element) => element.scrollTop)).toBe(initialScroll);
    await expect(page.getByRole('button', { name: 'White', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: 'White', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', 'Shirt color: White');
    await expect(menu).toBeHidden();
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'your print' })).toBeVisible();
  });
}

test('recapture replaces the print and download while preserving product settings', async ({
  page,
}) => {
  await openStudio(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) =>
    route.fulfill({
      json: {
        ...catalogShirt,
        regions: [
          ...catalogShirt.regions,
          { id: 'back_large', side: 'back', width: 2250, height: 2700 },
        ],
        colors: [
          { name: 'Black', hex: '#131313', sizes: ['M', 'L'] },
          { name: 'White', hex: '#ffffff', sizes: ['M', 'L'] },
        ],
      },
    }),
  );
  await page.reload();
  const capture = page.getByRole('button', { name: 'print', exact: true });
  await capture.click();
  const image = page.locator('.shirt image').last();
  await expect(image).toHaveAttribute('href', /^blob:/);
  const firstUrl = (await image.getAttribute('href'))!;
  await page.locator('.color-picker summary').click();
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await page.getByRole('button', { name: 'Forward 0.1 seconds' }).click();
  await capture.click();
  await expect(page.getByRole('dialog', { name: 'your print' })).toBeVisible();
  await expect(image).not.toHaveAttribute('href', firstUrl);
  await expect(page.locator('.color-picker summary')).toHaveAttribute(
    'aria-label',
    'Shirt color: White',
  );
  await expect(page.getByRole('button', { name: 'L', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Show back of shirt' })).toBeVisible();
  expect(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => false,
          () => true,
        ),
      firstUrl,
    ),
  ).toBe(true);
  await expect(page.locator('.captured-frames')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download artwork' }).click();
  const saved = await download;
  const { readFile } = await import('node:fs/promises');
  const currentImage = await page.evaluate(
    async (url) => Array.from(new Uint8Array(await (await fetch(url!)).arrayBuffer())),
    await image.getAttribute('href'),
  );
  expect(await readFile((await saved.path())!)).toEqual(Buffer.from(currentImage));
});

test('automatically fits the back print and reaches checkout with one click', async ({ page }) => {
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
        owner: '0x0000000000000000000000000000000000000001',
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
  let savedSize = 'M';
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
  let previewRequests = 0;
  await page.route('**/api/designs/*/preview', (route) => {
    previewRequests++;
    return route.fulfill({ status: 500 });
  });
  await page.route('**/api/designs/*/product', (route) => {
    productRequests++;
    savedSize = route.request().postDataJSON().size;
    expect(route.request().postDataJSON()).toEqual({
      color: 'Black',
      size: 'L',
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
        size: savedSize,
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
  await expect(page.getByRole('button', { name: 'print', exact: true })).toHaveCount(0);
  await enterParcel(page, 1674);
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show back of shirt' })).toBeVisible();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  await page.getByRole('button', { name: 'Remove front artwork' }).click();
  await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
  await page.getByRole('button', { name: 'Add back print' }).click();
  await page.getByRole('button', { name: 'Done adjusting artwork' }).click();
  await expect(page.getByRole('button', { name: 'Show front of shirt' })).toBeVisible();
  await expect(page.getByText('Adjust', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await page.route('https://example.fourthwall.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Mock checkout</h1>' }),
  );
  expect(productRequests).toBe(0);
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(page).toHaveURL(/example\.fourthwall\.com\/cart\/checkout\?products=/);
  expect(savedPlacement).toEqual({ scale: 1, x: 0.5, y: 0.5 });
  expect(submittedIds).toHaveLength(1);
  expect(uploadedSize).toEqual({ width: 1200, height: 1500 });
  expect(productRequests).toBe(1);
  expect(previewRequests).toBe(0);
});

for (const bothSides of [false, true]) {
  test(`restores product photos for a ${bothSides ? 'two-sided' : 'back-only'} shirt on mobile`, async ({
    page,
  }) => {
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
          prints: bothSides
            ? ['back_large', 'front_large'].map((region) => ({
                region,
                placement: { scale: 1, x: 0.5, y: 0.5 },
                width: 2250,
                height: 2700,
              }))
            : undefined,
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
    await page.getByRole('button', { name: 'saved designs', exact: true }).click();
    await page.locator('.design-card').click();
    await expect(page.locator('.moment-heading .parcel-selector:visible')).toHaveText(
      'Parcel #1674',
    );
    await expect(page.getByRole('button', { name: /View mockup / })).toHaveCount(2);
    await expect(page.locator('.mockup-main img')).toHaveAttribute('alt', /back · printed/);
    await expect(page.getByRole('img', { name: 'Fourthwall mockup 1' })).toHaveAttribute(
      'src',
      'https://example.com/view-18.png',
    );
    await expect(page.locator('.shirt-side-controls')).toHaveCount(0);
    await expect(page.getByRole('slider', { name: /^Size\b/ })).not.toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole('button', { name: 'View mockup 2', exact: true }).click();
    await expect(page.locator('.mockup-main img')).toHaveAttribute(
      'alt',
      bothSides ? /front · printed/ : /front · blank/,
    );
    await expect(page.getByRole('img', { name: 'Fourthwall mockup 2' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Fourthwall mockup 2' })).toHaveAttribute(
      'src',
      'https://example.com/view-0.png',
    );
    await page.getByRole('button', { name: 'Enlarge mockup' }).click();
    await expect(page.getByRole('dialog', { name: 'Shirt preview' })).toBeVisible();
    await expect(page.locator('.enlarged-mockup-label')).toHaveText(
      bothSides ? 'front · printed' : 'front · blank',
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Checkout', exact: true })).toBeVisible();
  });
}

test('optional print controls stay hidden and parcel selection returns to the gallery', async ({
  page,
}) => {
  await openStudio(page);
  await expect(page.getByRole('textbox', { name: 'Token ID' })).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Horizontal' })).not.toBeVisible();
  await expect(page.getByRole('slider', { name: /^Size\b/ })).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Resume last design' })).toHaveCount(0);
  await expect(page.getByText('More options', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save frame details' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'White', exact: true })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Choose parcel/ })).toHaveCount(0);
  await enterParcel(page, 4795);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await page.locator('.color-picker summary').click();
  await page.getByRole('button', { name: 'White', exact: true }).click();
  await expect(page.locator('.color-picker summary')).toHaveAttribute(
    'aria-label',
    'Shirt color: White',
  );
  await expect(page.getByRole('button', { name: 'White', exact: true })).not.toBeVisible();
});

test('poster checkout preserves captured colors and invalidates prepared designs when options change', async ({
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
  await page.route(/\/api\/designs\/[^/]+$/, (route) => route.fulfill({ json: currentDesign }));
  await page.route('**/api/designs/*/product', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      color: 'Printed',
      size: '18" x 24"',
      region: 'default',
    });
    productRequests++;
    if (productRequests <= 2) {
      currentDesign = {
        ...currentDesign,
        status: 'checkout_busy',
        error: 'The shop is busy. Your design is saved.',
      };
      return route.fulfill({ json: currentDesign });
    }
    return route.fulfill({
      json: {
        ...currentDesign,
        status: 'ready',
        mockups: [{ url: 'https://example.com/poster.png', region: 'default' }],
        checkout_url: 'https://example.fourthwall.com/cart/checkout?products=poster-variant:1',
      },
    });
  });
  await page.route('https://example.fourthwall.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Mock poster checkout</h1>' }),
  );
  await page.reload();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  const nativeFrame = page.frames().find((frame) => frame.parentFrame())!;
  await nativeFrame.locator('.r').evaluate((root) => {
    (root as HTMLElement).style.backgroundColor = '#ffffff';
  });
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(
    page.getByRole('group', { name: 'Poster placement preview using your captured frame' }),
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

  await expect(page.getByText('Adjust', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 5400 7200');
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'retry checkout', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  expect(productRequests).toBe(1);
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
  await expect(page.getByRole('button', { name: 'retry checkout', exact: true })).toHaveCount(0);
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 3600 5400');
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await expect(page.getByRole('button', { name: 'retry checkout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Mockup views' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(page.locator('.poster')).toHaveAttribute('viewBox', '0 0 5400 7200');
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'retry checkout', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  expect(new Set(ids).size).toBe(2);
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await page.getByRole('button', { name: 'saved designs', exact: true }).click();
  await page.locator('.design-card').click();
  await expect(page.getByRole('button', { name: 'Poster', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'retry checkout', exact: true }).click();
  await expect(page).toHaveURL(/products=poster-variant:1/);
  expect(productRequests).toBe(3);
});

test('parcel input accepts token IDs and rejects unrelated links and non-integer values', async ({
  page,
}) => {
  await openEntry(page);
  const input = await openSearch(page);
  for (const value of [
    'https://example.com/item/ethereum/0x4e1f41613c9084fdb9e34e11fae9412427480e56/4795',
    '',
    '0',
    '11105',
    '1.5',
    '1e3',
    'abc4795',
  ]) {
    await input.fill(value);
    await input.press('Enter');
    await expect(page.locator('iframe')).toHaveCount(0);
  }
  await input.fill(' 11104 ');
  await input.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Parcel #11104', exact: true })).toBeVisible();
});

test('shows parcel coordinates and keeps the shirt flip keyboard accessible', async ({ page }) => {
  await openStudio(page);
  await expect(page.locator('.parcel-location:visible')).toHaveText('lvl 10 at {24, 3}');
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByText('Adjust', { exact: true })).toHaveCount(0);
  const back = page.getByRole('button', { name: 'Show back of shirt', exact: true });
  await back.focus();
  await back.press('Enter');
  await expect(page.getByRole('button', { name: 'Show front of shirt' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add back print' })).toBeVisible();
  const front = page.getByRole('button', { name: 'Show front of shirt', exact: true });
  await front.focus();
  await front.press('Enter');
  await expect(page.getByRole('button', { name: 'Show back of shirt' })).toBeVisible();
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
  test(`allows ${address ? 'a non-owner' : 'a guest'} to checkout in one click without connecting a wallet`, async ({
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
    await page.route('**/api/designs', (route) => {
      expect(JSON.parse(route.request().headers()['x-placement'])).toEqual({
        scale: 0.9,
        x: 0.5,
        y: 0.5,
      });
      return route.fulfill({
        json: { id: route.request().headers()['x-design-id'], status: 'saved' },
      });
    });
    const previewRequests: string[] = [];
    await page.route('**/api/designs/*/preview', (route) => {
      previewRequests.push(route.request().url());
      return route.fulfill({ status: 500 });
    });
    const products: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/product')) products.push(request.url());
    });
    await page.route('**/api/designs/*/product', (route) =>
      route.fulfill({ json: { id: route.request().url().split('/').at(-2), status: 'queued' } }),
    );
    let polls = 0;
    await page.route(/\/api\/designs\/[a-f0-9-]{36}$/, (route) => {
      polls++;
      return route.fulfill({
        json: {
          id: route.request().url().split('/').at(-1),
          token_id: 1674,
          status: polls === 1 ? 'creating' : 'ready',
          checkout_url: polls === 1 ? null : 'https://example.fourthwall.com/guest-checkout',
          template_id: COMFORT_COLORS_TEMPLATE_ID,
          region: 'front_large',
          mockups: Array.from({ length: 22 }, (_, index) => ({
            url: `https://example.com/${index}.png`,
          })),
        },
      });
    });
    await page.route('https://example.fourthwall.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Mock checkout</h1>' }),
    );
    await page.reload();
    await enterParcel(page, 1674);
    await page.getByRole('button', { name: 'print', exact: true }).click();
    expect(products).toEqual([]);
    await page.getByRole('button', { name: 'Checkout', exact: true }).click();
    const preparing = page.getByRole('button', { name: 'preparing checkout…', exact: true });
    await expect(preparing).toHaveAttribute('aria-busy', 'true');
    await expect(preparing).toBeDisabled();
    await expect(preparing.locator('.checkout-spinner')).toBeVisible();
    await expect(
      page.getByText(/Waiting for a print slot|This is taking a little longer/),
    ).toHaveCount(0);
    await expect(page).toHaveURL('https://example.fourthwall.com/guest-checkout');
    expect(polls).toBe(2);
    expect(products).toHaveLength(1);
    expect(previewRequests).toEqual([]);
  });
}

for (const outcome of ['product failure', 'missing mockups', 'leaving the parcel'] as const) {
  test(`checkout handles ${outcome} without an automatic product retry`, async ({ page }) => {
    await openEntry(page);
    await page.route('**/api/config', (route) =>
      route.fulfill({ json: { ordering: true, gallery: true } }),
    );
    await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
    const uploadedIds: string[] = [];
    let productRequests = 0;
    let releaseProduct = () => {};
    const productGate = new Promise<void>((resolve) => {
      releaseProduct = resolve;
    });
    await page.route('**/api/designs', (route) => {
      const id = route.request().headers()['x-design-id'];
      uploadedIds.push(id);
      return route.fulfill({ json: { id, status: 'saved' } });
    });
    await page.route('**/api/designs/*/product', async (route) => {
      productRequests++;
      await productGate;
      if (outcome === 'product failure')
        return route.fulfill({
          status: 503,
          json: { error: 'Product preparation needs a status check.' },
        });
      return route.fulfill({
        json: {
          id: uploadedIds.at(-1),
          status: 'ready',
          template_id: COMFORT_COLORS_TEMPLATE_ID,
          region: 'front_large',
          mockups:
            outcome === 'missing mockups'
              ? []
              : Array.from({ length: 22 }, (_, index) => ({
                  url: `https://example.com/${index}.png`,
                })),
          checkout_url: 'https://example.fourthwall.com/checkout',
        },
      });
    });
    await page.reload();
    await enterParcel(page, 1674);
    await page.getByRole('button', { name: 'print', exact: true }).click();
    await page.getByRole('button', { name: 'Checkout', exact: true }).click();
    await expect.poll(() => productRequests).toBe(1);
    await expect(
      page.getByRole('button', { name: 'preparing checkout…', exact: true }),
    ).toBeDisabled();
    await expect(page.locator('.shirt-stage svg')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Mockup views' })).toHaveCount(0);
    if (outcome === 'leaving the parcel') await page.goBack();
    const response = page.waitForResponse((response) => response.url().endsWith('/product'));
    releaseProduct();
    await response;
    if (outcome === 'leaving the parcel') {
      await expect(page.getByRole('dialog', { name: 'your print' })).toHaveCount(0);
      await expect(page).not.toHaveURL(/parcel=/);
    } else if (outcome === 'missing mockups') {
      await expect(
        page.getByText('Product-only previews are unavailable for this design.'),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Checkout', exact: true })).toHaveCount(0);
    } else {
      await expect(page.getByText('Product preparation needs a status check.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
    }
    await page.waitForTimeout(1800);
    expect(productRequests).toBe(1);
    expect(uploadedIds).toHaveLength(1);
    if (outcome === 'product failure') {
      await page.getByRole('button', { name: 'Checkout', exact: true }).click();
      await expect.poll(() => productRequests).toBe(2);
      expect(uploadedIds).toHaveLength(1);
    }
  });
}

test('shows variant pricing before preview and updates poster materials and estimates', async ({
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
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  const checkout = page.locator('.shirt-action button.primary');
  const printSummary = page.getByRole('group', { name: 'Print summary' });
  const shirtPrice = printSummary.locator('.product-price');
  await expect(printSummary).toContainText('front only');
  await expect(shirtPrice).toHaveText('~$19');
  await expect(checkout).toHaveText('Checkout');
  await expect(shirtPrice.getByText('price breakdown')).toHaveCount(0);
  await expect(shirtPrice.getByText('Shipping and taxes calculated at checkout.')).toHaveCount(0);
  await page.locator('.color-picker summary').click();
  await page.getByRole('button', { name: 'Neon Pink', exact: true }).click();
  await expect(shirtPrice).toHaveText('~$20');
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await expect(shirtPrice).toHaveText('~$21');
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(printSummary).toHaveCount(0);
  const posterPrice = page.locator('.product-summary .product-price');
  await expect(posterPrice).toHaveText('~$9');
  await expect(page.locator('.product-materials')).toContainText('189 g/m² matte paper');
  await page.getByRole('button', { name: '12" x 18"', exact: true }).click();
  await expect(posterPrice).toHaveText('~$15');
  await page.getByRole('button', { name: '18" x 24"', exact: true }).click();
  await expect(posterPrice).toHaveText('~$17');
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/parcelwear-price-overview-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 500, height: 1000 });
  const preview = page.locator('.shirt-stage');
  const initialHeight = (await preview.boundingBox())!.height;
  await page.setViewportSize({ width: 500, height: 1200 });
  await expect
    .poll(async () => (await preview.boundingBox())!.height - initialHeight)
    .toBeGreaterThan(150);
  expect(
    (await checkout.boundingBox())!.y + (await checkout.boundingBox())!.height,
  ).toBeLessThanOrEqual(1200);
  await page.screenshot({ path: '/tmp/parcel-expanded-poster-mobile.png' });
});

test('missing catalog pricing does not show a guessed estimate', async ({ page }) => {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true } }),
  );
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.reload();
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(
    page.getByText('Price estimate unavailable. Final price at checkout.'),
  ).toBeVisible();
  await expect(page.locator('.product-price')).toHaveCount(0);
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
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Shirt size', exact: true })).toBeVisible();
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
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByText('Could not load product options.')).toBeVisible();
  await expect(page.locator('.color-picker')).toHaveCount(0);
  await page.route('**/api/garment', (route) => route.fulfill({ json: catalogShirt }));
  await page.getByRole('button', { name: 'Retry product options' }).click();
  await expect(page.getByRole('group', { name: 'Shirt size', exact: true })).toBeVisible();
});
test('saved designs handles errors and refreshes its empty state when reopened', async ({
  page,
}) => {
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
  await expect(dialog.getByText(/Capture a frame and choose Checkout/)).toBeVisible();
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
  await expect(dialog.getByText(/Capture a frame and choose Checkout/)).toHaveCount(0);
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
  await page.locator('dialog[open]').locator('.design-card').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('.moment-heading .parcel-selector:visible')).toHaveText('Parcel #4795');
  await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
  await expect(page.locator('.mockup-main img')).toHaveAttribute('alt', /front · printed/);
  await page.getByRole('button', { name: 'View mockup 2', exact: true }).click();
  await expect(page.locator('.mockup-main img')).toHaveAttribute('alt', /back · blank/);
  expect(writes).toEqual([]);
});

test('fine scrubbing mixes 50ms and 100ms steps without skipping cached frames', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page);
  const fineBack = page.getByRole('button', { name: 'Back 0.05 seconds', exact: true });
  const fineForward = page.getByRole('button', { name: 'Forward 0.05 seconds', exact: true });
  const back = page.getByRole('button', { name: 'Back 0.1 seconds', exact: true });
  const forward = page.getByRole('button', { name: 'Forward 0.1 seconds', exact: true });
  const appearance = () =>
    page
      .frameLocator('iframe')
      .locator('.r:visible p')
      .first()
      .evaluate((cell) => ({
        text: cell.textContent,
        color: getComputedStyle(cell).color,
      }));
  await expect(fineBack).toBeDisabled();
  await fineForward.click();
  await expectPlaybackElapsed(page, 50);
  const first = await appearance();
  await forward.click();
  await expectPlaybackElapsed(page, 150);
  await fineForward.click();
  await expectPlaybackElapsed(page, 200);
  await back.click();
  await expectPlaybackElapsed(page, 100);
  await fineBack.click();
  await expectPlaybackElapsed(page, 50);
  expect(await appearance()).toEqual(first);
  await back.click();
  await expectPlaybackElapsed(page, 0);
  await expect(fineBack).toBeDisabled();
  await fineForward.click();
  await expectPlaybackElapsed(page, 50);
  await fineForward.click();
  await expectPlaybackElapsed(page, 100);
  await fineBack.click();
  await expectPlaybackElapsed(page, 50);
  expect(await appearance()).toEqual(first);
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
  const forward = page.getByRole('button', { name: 'Forward 0.1 seconds' });
  const root = page.frameLocator('iframe').locator('.r:visible');
  const state = () =>
    root.evaluate((element) => ({
      text: element.querySelector('p')!.textContent,
      color: getComputedStyle(element.querySelector('p')!).color,
      data: { ...(element as HTMLElement).dataset },
    }));
  await expect(back).toBeDisabled();
  await forward.click();
  await expectPlaybackElapsed(page, 100);
  const first = await state();
  await forward.click();
  await forward.click();
  await expectPlaybackElapsed(page, 300);
  const third = await state();
  await back.click();
  await expectPlaybackElapsed(page, 200);
  await back.click();
  await expectPlaybackElapsed(page, 100);
  await expect(forward).toBeEnabled();
  expect(await state()).toEqual(first);
  await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.locator('.capture-status')).toContainText('Captured at 0.1 seconds');
  await forward.click();
  await forward.click();
  await expectPlaybackElapsed(page, 300);
  expect(await state()).toEqual(third);
  for (const time of [200, 100, 0]) {
    await back.click();
    await expectPlaybackElapsed(page, time);
    await expect(forward).toBeEnabled();
  }
  await expect(back).toBeDisabled();
});

async function holdRewindReady(page: Page) {
  await page.evaluate(() => {
    const original = document.querySelector('iframe')!.contentWindow;
    const hold = (event: MessageEvent) => {
      if (event.data?.type !== 'ready' || event.source === original) return;
      event.stopImmediatePropagation();
      document
        .querySelector('iframe[aria-hidden="true"]')
        ?.setAttribute('data-replay-ready', 'true');
      window.addEventListener(
        'release-rewind',
        () => {
          window.removeEventListener('message', hold, true);
          window.dispatchEvent(
            new MessageEvent('message', { data: event.data, source: event.source }),
          );
        },
        { once: true },
      );
    };
    window.addEventListener('message', hold, true);
  });
}

test('resuming keeps the cached artwork visible until its replacement is ready', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page);
  const forward = page.getByRole('button', { name: 'Forward 0.1 seconds' });
  await forward.click();
  await forward.click();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await page.locator('iframe').evaluate((element) => (element.dataset.original = 'true'));
  const original = page.locator('iframe[data-original]');
  const root = original.contentFrame().locator('.r:visible');
  const previousBounds = await original.boundingBox();
  await holdRewindReady(page);
  await page.getByRole('button', { name: 'Back 0.1 seconds' }).click();
  await expectPlaybackElapsed(page, 100);
  const previousText = await root.textContent();
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.locator('iframe')).toHaveCount(2);
  await expect(page.locator('iframe[aria-hidden="true"]')).toHaveAttribute(
    'data-replay-ready',
    'true',
  );
  await expect(page.getByRole('status').filter({ hasText: 'Rewinding artwork' })).toBeVisible();
  await expect(original).toBeVisible();
  expect(await original.boundingBox()).toEqual(previousBounds);
  expect(await root.textContent()).toBe(previousText);
  await expect(page.locator('iframe[aria-hidden="true"]')).toBeHidden();
  await expectPlaybackElapsed(page, 100);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  await expect(forward).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('release-rewind')));
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(original).toHaveCount(0);
  await expect(page.locator('iframe')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause animation' })).toBeEnabled();
  await page.getByRole('button', { name: 'Pause animation' }).click();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
});

test('a timed out rewind preserves the playable frame and ignores late readiness', async ({
  page,
}) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStudio(page);
  const forward = page.getByRole('button', { name: 'Forward 0.1 seconds' });
  await forward.click();
  await forward.click();
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await holdRewindReady(page);
  await page.getByRole('button', { name: 'Back 0.1 seconds' }).click();
  await expectPlaybackElapsed(page, 100);
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.locator('iframe')).toHaveCount(2);
  await expect(page.locator('iframe[aria-hidden="true"]')).toHaveAttribute(
    'data-replay-ready',
    'true',
  );
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('alert')).toContainText('Your current frame is still available');
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(page.locator('iframe')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('release-rewind')));
  await expectPlaybackElapsed(page, 100);
  await forward.click();
  await expectPlaybackElapsed(page, 200);
  await page.getByRole('button', { name: 'Back 0.1 seconds' }).click();
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.getByRole('button', { name: 'Pause animation' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a script failure during replay keeps the original artwork usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openEntry(page);
  await page.route('**/api/tokens/*', (route) =>
    route.fulfill({
      json: {
        id: 1674,
        html: artwork.replace(
          '</script>',
          `
      addEventListener('keydown', event => {
        if (!event.isTrusted) throw new Error('Replay failed');
      });
    </script>`,
        ),
        name: 'Terraform #1674',
        block: '123',
        owner: '0x0000000000000000000000000000000000000001',
      },
    }),
  );
  await enterParcel(page, 1674);
  const forward = page.getByRole('button', { name: 'Forward 0.1 seconds' });
  await forward.click();
  await page.frameLocator('iframe').locator('.r p').first().click();
  await page.keyboard.press('x');
  await forward.click();
  await page.getByRole('button', { name: 'Back 0.1 seconds' }).click();
  await expectPlaybackElapsed(page, 100);
  await page.getByRole('button', { name: 'Play animation' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not rewind');
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(page.locator('iframe')).toBeVisible();
  await expectPlaybackElapsed(page, 100);
  await forward.click();
  await expectPlaybackElapsed(page, 200);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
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
    const retryPath = `/api/designs/${id}/product`;
    await page.route(`**${retryPath}`, (route) => {
      status = queued;
      return route.fulfill({ json: saved() });
    });
    await page.clock.install();
    await page.reload();
    await page.getByRole('button', { name: 'saved designs', exact: true }).click();
    await page.locator('.design-card').click();
    await expect(
      page.getByRole('button', { name: 'preparing checkout…', exact: true }),
    ).toBeDisabled();
    await expect(page.getByText(/The print service is busy/)).toBeVisible();
    expect(writes).toEqual([]);
    status = phase === 'preview' ? 'rendering' : 'creating';
    reason = null;
    await expect(page.getByText(/The print service is busy/)).toHaveCount(0);
    await expect(page.getByText(/This is taking a little longer/)).toHaveCount(0);
    await page.clock.fastForward(13_000);
    await expect(page.getByText(/This is taking a little longer/)).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: 'preparing checkout…',
        exact: true,
      }),
    ).toBeDisabled();
    status = phase === 'preview' ? 'preview_busy' : 'checkout_busy';
    await page.getByRole('button', { name: 'retry checkout', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'preparing checkout…', exact: true }),
    ).toBeDisabled();
    expect(writes).toEqual([retryPath]);
  });
}

test('exploration has shareable URLs and immediate playback and capture controls', async ({
  page,
}) => {
  await openEntry(page);
  await expect(page.locator('.explore-card')).toHaveCount(3);
  await page.locator('.explore-card').first().click();
  await expect(page).toHaveURL(/parcel=4795/);
  await expect(page.locator('iframe')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Product', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Parcel #4795', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Explore terraforms' })).toBeVisible();
});

test('split viewer preserves loaded neighbors, scroll position, and browser history', async ({
  page,
}) => {
  await openEntry(page);
  let galleryRequests = 0;
  await page.route('**/api/explore*', (route) => {
    galleryRequests++;
    return route.fulfill({
      json: {
        parcels: Array.from({ length: 60 }, (_, index) => ({
          id: index + 1,
          name: 'level 10 at {24, 3}',
          image: `data:image/svg+xml,${encodeURIComponent(artwork)}`,
          traits: [],
        })),
        cursor: null,
        total: 60,
        filters: { levels: [10], zones: ['Nightrose'] },
      },
    });
  });
  await page.reload();
  await expect(page.locator('.explore-card')).toHaveCount(60);
  const initialRequests = galleryRequests;
  const selected = page.locator('[data-parcel-id="40"]');
  await selected.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => scrollY);
  expect(scrollBefore).toBeGreaterThan(300);
  await selected.click();
  const viewer = page.getByRole('region', { name: 'Viewing parcel 40' });
  await expect(viewer).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(1);
  expect((await viewer.boundingBox())!.width).toBeLessThan(720);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const artwork = document
          .querySelector('.viewer-artwork .artwork-mount')!
          .getBoundingClientRect();
        const grid = document.querySelector('.is-viewing .parcel-grid')!.getBoundingClientRect();
        return grid.left - artwork.right;
      }),
    )
    .toBeCloseTo(12, 0);
  await expect(selected).toHaveAttribute('aria-current', 'true');
  await expect
    .poll(() =>
      selected.evaluate((card) => {
        const rect = card.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
      }),
    )
    .toBe(true);
  const explorer = page.locator('.is-viewing .explorer');
  for (const [id, edge] of [
    [41, 'top'],
    [42, 'bottom'],
  ] as const) {
    const card = page.locator(`[data-parcel-id="${id}"]`);
    await card.evaluate((element, edge) => {
      const pane = element.closest('.explorer')!;
      const bounds = element.getBoundingClientRect();
      const paneBounds = pane.getBoundingClientRect();
      const offset = edge === 'top' ? 16 : pane.clientHeight - bounds.height - 16;
      pane.scrollTop += bounds.top - paneBounds.top - offset;
    }, edge);
    const scrollBeforeSelection = await explorer.evaluate((element) => element.scrollTop);
    const positionBeforeSelection = (await card.boundingBox())!.y;
    await card.click();
    await expect(page.getByRole('region', { name: `Viewing parcel ${id}` })).toBeVisible();
    expect(await explorer.evaluate((element) => element.scrollTop)).toBe(scrollBeforeSelection);
    expect((await card.boundingBox())!.y).toBe(positionBeforeSelection);
  }
  await expect(page.locator('iframe')).toHaveCount(1);
  const scrollBeforeBack = await explorer.evaluate((element) => element.scrollTop);
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Viewing parcel 41' })).toBeVisible();
  expect(await explorer.evaluate((element) => element.scrollTop)).toBe(scrollBeforeBack);
  await page.goBack();
  await expect(viewer).toBeVisible();
  await page.getByRole('button', { name: 'Close parcel viewer' }).click();
  await expect(page.locator('.parcel-viewer')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scrollBefore, 0);
  await expect(page.locator('.explore-card')).toHaveCount(60);
  expect(galleryRequests).toBe(initialRequests);
});

test('split viewer retains search filters and escapes back to the gallery', async ({ page }) => {
  await openEntry(page);
  const search = await openSearch(page);
  await search.fill('Nightrose');
  await page.getByRole('option', { name: 'zone Nightrose' }).click();
  await page.locator('.explore-card').first().click();
  await expect(page.getByRole('button', { name: 'Remove zone Nightrose filter' })).toBeVisible();
  await expect(page.locator('iframe')).toBeVisible();
  await page.frameLocator('iframe').locator('body').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.parcel-viewer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove zone Nightrose filter' })).toBeVisible();
  await expect(page.locator('.explore-card').first()).toBeFocused();
});

test('mobile split viewer fits artwork above a scrollable parcel strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEntry(page);
  await page.locator('.explore-card').first().click();
  const viewer = page.locator('.parcel-viewer');
  await expect(viewer).toBeVisible();
  const frame = page.locator('iframe');
  await expect(frame).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = (await frame.boundingBox())!;
      const strip = (await page.locator('.parcel-grid').boundingBox())!;
      return bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= strip.y;
    })
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  const strip = page.locator('.parcel-grid');
  const scrollBeforeSelection = await strip.evaluate((element) => element.scrollLeft);
  await page.locator('.explore-card').nth(1).click();
  await expect(page.getByRole('heading', { name: 'Parcel #7913' })).toBeVisible();
  expect(await strip.evaluate((element) => element.scrollLeft)).toBe(scrollBeforeSelection);
  await page.getByRole('button', { name: 'Close parcel viewer' }).click();
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('viewer uses the grid shimmer and gallery controls live in the header', async ({ page }) => {
  await openEntry(page);
  let finishLoading!: () => void;
  const loading = new Promise<void>((resolve) => {
    finishLoading = resolve;
  });
  await page.route('**/api/tokens/*', async (route) => {
    await loading;
    await route.fulfill({
      json: { id: 4795, html: artwork, location: 'level 10 at {24, 3}', owner: '', block: '123' },
    });
  });
  try {
    await page.locator('.explore-card').first().click();
    const shimmer = page.locator('.viewer-loading .parcel-skeleton');
    await expect(shimmer).toBeVisible();
    await expect(page.getByRole('status', { name: 'Loading artwork' })).toHaveText('');
    expect(
      await shimmer.evaluate((element) => getComputedStyle(element, '::after').animationName),
    ).toBe('parcel-shimmer');
    await expect(
      page.getByRole('banner').getByRole('slider', { name: 'Parcel size' }),
    ).toBeVisible();
    await expect(page.locator('.gallery-density-bar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Choose parcel/ })).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(
      await shimmer.evaluate((element) => getComputedStyle(element, '::after').animationName),
    ).toBe('none');
  } finally {
    finishLoading();
  }
  await expect(page.locator('.viewer-loading')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
  await expect(page.locator('iframe')).toBeVisible();
});

test('mobile artwork loading keeps a portrait shimmer above the parcel strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEntry(page);
  let finishLoading!: () => void;
  const loading = new Promise<void>((resolve) => {
    finishLoading = resolve;
  });
  await page.route('**/api/tokens/*', async (route) => {
    await loading;
    await route.fulfill({
      json: { id: 4795, html: artwork, location: 'level 10 at {24, 3}', owner: '', block: '123' },
    });
  });
  try {
    await page.locator('.explore-card').first().click();
    const shimmer = page.locator('.viewer-loading .parcel-skeleton');
    await expect(shimmer).toBeVisible();
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 500, height: 980 },
    ]) {
      await page.setViewportSize(viewport);
      const skeleton = (await shimmer.boundingBox())!;
      const strip = (await page.locator('.parcel-grid').boundingBox())!;
      const details = (await page.locator('.viewer-details:visible').boundingBox())!;
      expect(skeleton.height).toBeGreaterThan(300);
      expect(skeleton.width / skeleton.height).toBeCloseTo(388 / 560, 2);
      expect(skeleton.y + skeleton.height).toBeLessThan(details.y);
      expect(strip.y + strip.height).toBeLessThanOrEqual(details.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
  } finally {
    finishLoading();
  }
  await expect(page.locator('.viewer-loading')).toHaveCount(0);
  await expect(page.locator('iframe')).toBeVisible();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
});

test('contextual search counts combinations and makes filter recovery explicit', async ({
  page,
}) => {
  await openEntry(page);
  const combinations = [
    { level: 1, zone: 'Kairo', count: 13 },
    { level: 17, zone: 'Alto', count: 2 },
    { level: 18, zone: 'Alto', count: 3 },
    { level: 17, zone: 'Nightrose', count: 4 },
  ];
  await page.route('**/api/explore*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const total = combinations
      .filter(
        (row) =>
          (!params.has('level') || params.get('level') === String(row.level)) &&
          (!params.has('zone') || params.get('zone') === row.zone),
      )
      .reduce((sum, row) => sum + row.count, 0);
    return route.fulfill({
      json: {
        parcels: [{ id: 589, name: 'level 17 at {1, 1}', traits: [] }],
        cursor: null,
        total,
        filters: { levels: [1, 17, 18], zones: ['Alto', 'Kairo', 'Nightrose'], combinations },
      },
    });
  });
  await page.reload();
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('22 parcels');
  const search = await openSearch(page);
  await search.fill('level 1');
  await search.press('Enter');
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('13 parcels');
  await search.fill('zone');
  await expect(
    page.getByRole('group', { name: 'Zones', exact: true }).getByRole('option'),
  ).toHaveCount(1);
  await expect(page.getByRole('option', { name: 'zone Kairo', exact: true })).toContainText(
    '13 parcels',
  );
  await search.fill('alto');
  const recovery = page.getByRole('option', { name: 'View Alto across all lvls' });
  await expect(recovery).toContainText('Alto isn’t on lvl 1.');
  await expect(recovery).toContainText('5 parcels');
  await expect(page.getByRole('button', { name: 'Remove level 1 filter' })).toBeVisible();
  await recovery.click();
  await expect(page.getByRole('button', { name: 'Remove level 1 filter' })).toHaveCount(0);
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('5 parcels');
  await search.fill('level');
  await expect(
    page.getByRole('group', { name: 'Levels', exact: true }).getByRole('option'),
  ).toHaveCount(2);
  await search.fill('lvl 17 alto');
  await search.press('Enter');
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('2 parcels');
  await expect(page.getByRole('button', { name: 'Remove level 17 filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove zone Alto filter' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'clear all', exact: true }).click();
  await expect(page.locator('.gallery-result-count:visible')).toHaveText('22 parcels');
  await search.fill('level 1 alto');
  await expect(page.getByRole('option')).toHaveCount(2);
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove level 1 filter' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove zone Alto filter' })).toHaveCount(0);
});

test('a Terraforms OpenSea link opens the parcel player', async ({ page }) => {
  await openEntry(page);
  const search = await openSearch(page);
  await search.fill(
    'https://opensea.io/item/ethereum/0x4e1f41613c9084fdb9e34e11fae9412427480e56/589',
  );
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Parcel #589', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/parcel=589/);
});

test('printing stays in the gallery workspace and preserves the current print when exploring', async ({
  page,
}) => {
  await openEntry(page);
  let galleryRequests = 0;
  await page.route('**/api/explore*', (route) => {
    galleryRequests++;
    return route.fulfill({
      json: {
        parcels: Array.from({ length: 60 }, (_, index) => ({
          id: index + 1,
          name: 'level 10 at {24, 3}',
          image: `data:image/svg+xml,${encodeURIComponent(artwork)}`,
          traits: [],
        })),
        cursor: null,
        total: 60,
        filters: { levels: [10], zones: ['Nightrose'] },
      },
    });
  });
  await page.reload();
  await page.locator('[data-parcel-id="40"]').click();
  const gallery = page.locator('.explorer');
  const requestsBefore = galleryRequests;
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  const playerDocument = page.frameLocator('iframe').locator('body');
  await playerDocument.evaluate((body) => {
    body.dataset.sessionMarker = 'persistent-player';
  });
  await expect(page).toHaveURL(/\?parcel=40$/);
  await expect(gallery).toBeVisible();
  await expect(page.locator('.gallery-workspace .print-moment')).toBeVisible();
  await expect(page.getByRole('combobox')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Product', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  const fullArtwork = await page.locator('.artwork-mount').boundingBox();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  const capture = page.getByRole('button', { name: 'print', exact: true });
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'your print' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await expect
    .poll(async () => (await page.locator('.artwork-mount').boundingBox())!.height)
    .toBeCloseTo(fullArtwork!.height, 0);
  const playerBounds = await page.locator('.artwork-mount').boundingBox();
  const galleryBounds = await gallery.boundingBox();
  const scrollBefore = await gallery.evaluate((element) => element.scrollTop);
  await expect(gallery).toBeVisible();
  const printImage = page.locator('.shirt image').last();
  const frameUrl = await printImage.getAttribute('href');
  const panel = page.getByRole('dialog', { name: 'your print' });
  await expect(panel).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close print panel' })).toBeFocused();
  await expect(gallery).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(playerDocument).toHaveAttribute('data-session-marker', 'persistent-player');
  const pausedTime = await playbackElapsed(page);
  await expect(page.locator('.explore-card')).toHaveCount(60);
  const panelBounds = (await panel.boundingBox())!;
  expect(panelBounds.width).toBe(440);
  expect(panelBounds.x).toBeGreaterThan(galleryBounds!.x);
  expect(await gallery.boundingBox()).toEqual(galleryBounds);
  expect(await page.locator('.artwork-mount').boundingBox()).toEqual(playerBounds);
  await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
  await expect(page.getByText('Adjust', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: '/tmp/parcel-print-panel-desktop.png' });
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await expect(capture).toBeFocused();
  await expect(panel).toHaveCount(0);
  expect(await page.locator('.artwork-mount').boundingBox()).toEqual(playerBounds);
  await expect
    .poll(() => gallery.evaluate((element) => element.scrollTop))
    .toBeCloseTo(scrollBefore, 0);
  await expect(playerDocument).toHaveAttribute('data-session-marker', 'persistent-player');
  await expectPlaybackElapsed(page, pausedTime);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(printImage).not.toHaveAttribute('href', frameUrl!);
  await expect(page.getByRole('button', { name: 'Show back of shirt' })).toBeVisible();
  await expect(page.getByText('Adjust', { exact: true })).toHaveCount(0);
  expect(galleryRequests).toBe(requestsBefore);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(capture).toBeFocused();
  await expect(page.getByRole('region', { name: 'Viewing parcel 40' })).toBeVisible();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(printImage).not.toHaveAttribute('href', frameUrl!);
  await expect(playerDocument).toHaveAttribute('data-session-marker', 'persistent-player');
  await enterParcel(page, 41);
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(0);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download artwork' })).toHaveCount(1);
});

test('mobile printing overlays a bottom sheet without moving the explorer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: false, posters: true, gallery: true } }),
  );
  await page.route('**/api/explore*', (route) =>
    route.fulfill({
      json: {
        parcels: Array.from({ length: 20 }, (_, index) => ({
          id: index + 1,
          name: 'level 10 at {24, 3}',
          traits: [],
        })),
        cursor: null,
        filters: { levels: [10], zones: ['Nightrose'] },
      },
    }),
  );
  await page.reload();
  await enterParcel(page, 1674);
  const grid = page.locator('.parcel-grid');
  await grid.evaluate((element) => {
    element.scrollLeft = 200;
  });
  await expect.poll(() => grid.evaluate((element) => element.scrollLeft)).toBe(200);
  const viewer = page.getByRole('region', { name: 'Viewing parcel 1674' });
  const bounds = await viewer.boundingBox();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  const capture = page.getByRole('button', { name: 'print', exact: true });
  await expect(page.getByRole('button', { name: 'Download artwork' })).toBeVisible();
  expect(await viewer.boundingBox()).toEqual(bounds);
  const panel = page.getByRole('dialog', { name: 'your print' });
  await expect(panel).toBeVisible();
  const sheet = (await panel.boundingBox())!;
  expect(sheet.height).toBeCloseTo(844 * 0.95, 0);
  expect(sheet.y + sheet.height).toBeCloseTo(844, 0);
  expect(sheet.width).toBe(390);
  const handle = page.getByRole('slider', { name: 'Print panel height' });
  await expect(handle).toBeVisible();
  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, 10, { steps: 8 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '95');
  const raised = (await panel.boundingBox())!;
  expect(raised.y).toBeCloseTo(sheet.y, 0);
  expect(raised.y + raised.height).toBeCloseTo(844, 0);

  const touch = await page.context().newCDPSession(page);
  const raisedGrip = (await handle.boundingBox())!;
  const point = { x: 195, y: raisedGrip.y + raisedGrip.height / 2 };
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ ...point, y: point.y + 200 }],
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect((await panel.boundingBox())!.y).toBeGreaterThan(raised.y + 190);
  await touch.detach();

  await handle.focus();
  await page.keyboard.press('Home');
  await expect(handle).toHaveAttribute('aria-valuenow', '30');
  await page.keyboard.press('ArrowUp');
  await expect(handle).toHaveAttribute('aria-valuenow', '35');
  const lowered = await panel.boundingBox();
  const content = page.locator('.print-panel-content');
  await content.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => content.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await panel.boundingBox()).toEqual(lowered);
  await handle.focus();
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '95');
  expect(await viewer.boundingBox()).toEqual(bounds);
  expect(await grid.evaluate((element) => element.scrollLeft)).toBe(200);
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Preview your poster' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Explore terraforms' })).toBeVisible();
  await expect(page).toHaveURL(/parcel=1674/);
  await expect(page.locator('iframe')).toHaveCount(1);
  await page.screenshot({ path: '/tmp/parcel-print-panel-mobile.png' });
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await expect(capture).toBeFocused();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Poster', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Preview your shirt' })).toBeVisible();
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await expect(viewer).toBeVisible();
  await expect.poll(() => grid.evaluate((element) => element.scrollLeft)).toBe(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('viewer keeps controls beneath the artwork across tall, short, and narrow viewports', async ({
  page,
}) => {
  await openEntry(page);
  await page.route('**/api/explore*', (route) =>
    route.fulfill({
      json: {
        parcels: Array.from({ length: 60 }, (_, index) => ({
          id: index + 1,
          name: 'level 10 at {24, 3}',
          image: `data:image/svg+xml,${encodeURIComponent(artwork)}`,
          traits: [],
        })),
        cursor: null,
        total: 60,
        filters: { levels: [10], zones: ['Nightrose'] },
      },
    }),
  );
  await page.reload();
  await page.locator('.explore-card').first().click();
  await expect(page.getByRole('button', { name: 'print', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await page.getByRole('button', { name: 'Close print panel' }).click();
  await expect(page.getByRole('button', { name: /resume print/ })).toHaveCount(0);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 780, height: 1000 },
    { width: 710, height: 1600 },
    { width: 1024, height: 600 },
    { width: 1440, height: 480 },
    { width: 701, height: 480 },
    { width: 700, height: 1000 },
    { width: 390, height: 844 },
    { width: 390, height: 1200 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const viewer = document.querySelector('.parcel-viewer')!.getBoundingClientRect();
          const artwork = document.querySelector('.artwork-mount')!.getBoundingClientRect();
          const controls = document.querySelector('.transport')!.getBoundingClientRect();
          const toolbar = document.querySelector('.player-toolbar')!.getBoundingClientRect();
          const compact =
            document.querySelector('.capture-player')!.getBoundingClientRect().width <= 420;
          const details = document
            .querySelector(
              innerWidth <= 700
                ? '.carousel-details .viewer-details'
                : '.parcel-viewer .viewer-details',
            )!
            .getBoundingClientRect();
          const gallery = document.querySelector('.explorer')!.getBoundingClientRect();
          return {
            artworkFits:
              artwork.left >= viewer.left - 1 &&
              artwork.right <= viewer.right + 1 &&
              artwork.height > 0,
            controlsFit: controls.left >= viewer.left - 1 && controls.right <= viewer.right + 1,
            controlsFollowArtwork:
              toolbar.top - artwork.bottom >= -1 && toolbar.top - artwork.bottom <= 8,
            detailsFitLayout:
              innerWidth <= 700
                ? details.top >= gallery.bottom && details.left >= viewer.left - 1
                : compact
                  ? details.bottom <= controls.top && details.left >= viewer.left - 1
                  : Math.abs(
                      details.top + details.height / 2 - controls.top - controls.height / 2,
                    ) < 2 && details.right <= controls.left,
            detailsFit:
              innerWidth <= 700
                ? details.bottom <= innerHeight
                : details.bottom <= viewer.bottom + 1,
            galleryFits:
              innerWidth > 700 ? artwork.right < gallery.left : gallery.top >= viewer.bottom - 1,
            consistentGutters:
              innerWidth <= 700 ||
              (Math.abs(viewer.left - (gallery.left - viewer.right)) < 1 &&
                (innerWidth !== 1440 ||
                  Math.abs(
                    viewer.bottom - Math.max(controls.bottom, details.bottom) - viewer.left,
                  ) < 1)),
            noOverflow:
              document.documentElement.scrollWidth <= innerWidth && details.bottom <= innerHeight,
          };
        }),
      )
      .toEqual({
        artworkFits: true,
        controlsFit: true,
        controlsFollowArtwork: true,
        detailsFitLayout: true,
        detailsFit: true,
        galleryFits: true,
        consistentGutters: true,
        noOverflow: true,
      });
    await expect(page.getByRole('button', { name: 'print', exact: true })).toHaveText('print');
    if (
      (viewport.width === 390 && viewport.height === 844) ||
      (viewport.width === 1440 && viewport.height === 1000)
    ) {
      await page.screenshot({ path: `/tmp/parcel-capture-label-${viewport.width}.png` });
    }
    if (viewport.width === 780) {
      const before = await page.locator('.player').boundingBox();
      await page.locator('.explorer').evaluate((element) => {
        element.scrollTop = 300;
      });
      await expect
        .poll(() => page.locator('.explorer').evaluate((element) => element.scrollTop))
        .toBe(300);
      expect(await page.locator('.player').boundingBox()).toEqual(before);
      await page.screenshot({ path: '/tmp/parcel-compact-tall.png' });
    }
    if (viewport.width === 390 && viewport.height === 1200)
      await page.screenshot({ path: '/tmp/parcel-compact-mobile.png' });
  }
});

async function openPlacementEditor(page: Page) {
  await openEntry(page);
  await page.route('**/api/config', (route) =>
    route.fulfill({ json: { ordering: true, gallery: true, posters: true } }),
  );
  await page.route('**/api/garment*', (route) =>
    route.fulfill({
      json: route.request().url().includes('product=poster')
        ? {
            kind: 'poster',
            id: POSTER_TEMPLATE_ID,
            region: 'default',
            width: 1500,
            height: 2100,
            regions: [{ id: 'default', side: 'print', width: 1500, height: 2100 }],
            colors: [{ name: 'Printed', hex: '#ffffff', sizes: ['5" x 7"'] }],
          }
        : {
            ...catalogShirt,
            prices: [
              {
                color: 'Black',
                size: 'M',
                currency: 'USD',
                base: 15.45,
                margin: 5,
                total: 20.45,
                additionalPrintCost: 5.95,
              },
            ],
            regions: [
              ...catalogShirt.regions,
              { id: 'back_large', side: 'back', width: 2250, height: 2700 },
            ],
          },
    }),
  );
  await page.reload();
  await enterParcel(page, 1674);
  await page.getByRole('button', { name: 'print', exact: true }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
}

async function setArtworkScale(page: Page, value: string) {
  await page.getByRole('slider', { name: 'Artwork scale' }).fill(value);
}

async function artworkBounds(page: Page) {
  return page.locator('.placement-hitbox').evaluate((element) => {
    const box = (element as SVGGraphicsElement).getBBox();
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  });
}

for (const side of ['front', 'back']) {
  test(`${side} artwork can be dragged within the print area, resized, and reset`, async ({
    page,
  }) => {
    await openPlacementEditor(page);
    if (side === 'back') {
      await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
      await page.getByRole('button', { name: 'Add back print' }).click();
    }
    const original = await artworkBounds(page);
    await setArtworkScale(page, '0.5');
    await expect(page.getByLabel('Artwork scale percentage', { exact: true })).toHaveText('50%');
    const target = page.getByRole('button', { name: 'Move artwork' });
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 600, box.y + 600, { steps: 8 });
    await page.mouse.up();
    const moved = await artworkBounds(page);
    const region = await page.locator('.placement-boundary').evaluate((element) => {
      const box = (element as SVGGraphicsElement).getBBox();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    });
    expect(moved.x + moved.width).toBeCloseTo(region.x + region.width, 2);
    expect(moved.y + moved.height).toBeCloseTo(region.y + region.height, 2);
    await page.getByRole('button', { name: 'Center artwork', exact: true }).click();
    const centered = await artworkBounds(page);
    expect(centered.x + centered.width / 2).toBeCloseTo(region.x + region.width / 2, 2);
    expect(centered.y + centered.height / 2).toBeCloseTo(region.y + region.height / 2, 2);
    await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveValue('0.5');
    const handle = (await page.locator('.placement-handle').first().boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x - 25, handle.y - 25, { steps: 5 });
    await page.mouse.up();
    expect(
      Number(await page.getByRole('slider', { name: 'Artwork scale' }).inputValue()),
    ).toBeGreaterThan(0.5);
    await page.getByRole('button', { name: 'Reset artwork', exact: true }).click();
    expect(await artworkBounds(page)).toEqual(original);
    await page.getByRole('button', { name: 'Done adjusting artwork', exact: true }).click();
    await expect(page.locator('.placement-boundary')).toHaveCount(0);
    await target.focus();
    await target.press('ArrowRight');
    expect((await artworkBounds(page)).x).toBeGreaterThan(original.x);
    await target.press('Escape');
    await expect(page.getByRole('dialog', { name: 'your print' })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveCount(0);
  });
}

test('artwork placements stay separate for shirt front, back, and poster', async ({ page }) => {
  await openPlacementEditor(page);
  await setArtworkScale(page, '0.45');
  await page.getByRole('button', { name: 'Move artwork' }).press('ArrowDown');
  const front = await artworkBounds(page);
  await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
  await page.getByRole('button', { name: 'Add back print' }).click();
  await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveValue('1');
  await setArtworkScale(page, '0.6');
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveValue('1');
  await setArtworkScale(page, '0.75');
  await page.getByRole('button', { name: 'Shirt', exact: true }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  expect(await artworkBounds(page)).toEqual(front);
  await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveValue('0.6');
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Artwork scale' })).toHaveValue('0.75');
});

for (const side of [
  { name: 'front', x: 657, y: 557, width: 728, placementY: 0.6 },
  { name: 'back', x: 670, y: 447, width: 702, placementY: 0.6 },
]) {
  test(`checkout exports the adjusted ${side.name} artwork at the calibrated preview placement`, async ({
    page,
  }) => {
    await openPlacementEditor(page);
    if (side.name === 'back') {
      await page.getByRole('button', { name: 'Remove front artwork' }).click();
      await page.getByRole('button', { name: 'Show back of shirt', exact: true }).click();
      await page.getByRole('button', { name: 'Add back print' }).click();
    }
    await setArtworkScale(page, '0.5');
    const target = page.getByRole('button', { name: 'Move artwork' });
    await target.press('Shift+ArrowRight');
    await target.press('Shift+ArrowDown');
    const preview = await artworkBounds(page);
    // WebKit does not expose Blob request bodies through Playwright's network events.
    await page.evaluate(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        if (String(input).endsWith('/api/designs') && init?.body instanceof Blob) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(init.body as Blob);
          });
          (window as Window & { uploadedPrint?: string }).uploadedPrint = dataUrl;
        }
        return fetch(input, init);
      };
    });
    const upload = page.waitForRequest(
      (request) => request.url().endsWith('/api/designs') && request.method() === 'POST',
    );
    await page.route('**/api/designs', (route) =>
      route.fulfill({ status: 503, json: { error: 'Test upload stopped' } }),
    );
    await page.getByRole('button', { name: 'Checkout', exact: true }).click();
    const request = await upload;
    expect(JSON.parse(request.headers()['x-placement'])).toEqual({
      scale: 0.5,
      x: 0.6,
      y: side.placementY,
    });
    expect(request.headers()['x-region-id']).toBe(`${side.name}_large`);
    const rendered = await page.evaluate(async () => {
      const image = new Image();
      image.src = (window as Window & { uploadedPrint: string }).uploadedPrint;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      let left = image.width,
        top = image.height,
        right = -1,
        bottom = -1;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          if (data[(y * image.width + x) * 4 + 3] < 128) continue;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
        }
      }
      return {
        width: image.width,
        height: image.height,
        x: left,
        y: top,
        artworkWidth: right - left + 1,
        artworkHeight: bottom - top + 1,
      };
    });
    expect([rendered.width, rendered.height]).toEqual([2250, 2700]);
    const ratio = 2250 / side.width;
    expect(Math.abs(rendered.x - (preview.x - side.x) * ratio)).toBeLessThan(1);
    expect(Math.abs(rendered.y - (preview.y - side.y) * ratio)).toBeLessThan(1);
    expect(Math.abs(rendered.artworkWidth - preview.width * ratio)).toBeLessThan(1);
    expect(Math.abs(rendered.artworkHeight - preview.height * ratio)).toBeLessThan(1);
  });
}

test.describe('touch artwork editing', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('pinch scales the artwork without moving the drawer or zooming the page', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CDP touch injection requires Chromium');
    await openPlacementEditor(page);
    await setArtworkScale(page, '0.6');
    const box = (await page.getByRole('button', { name: 'Move artwork' }).boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const panel = page.getByRole('dialog', { name: 'your print' });
    const before = await panel.boundingBox();
    const session = await page.context().newCDPSession(page);
    const touches = (distance: number) => [
      { id: 1, x: center.x - distance, y: center.y, radiusX: 1, radiusY: 1 },
      { id: 2, x: center.x + distance, y: center.y, radiusX: 1, radiusY: 1 },
    ];
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: touches(10),
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touches(14) });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect
      .poll(async () =>
        Number(await page.getByRole('slider', { name: 'Artwork scale' }).inputValue()),
      )
      .toBeCloseTo(0.84, 2);
    expect(await panel.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
    await session.detach();
  });
});

for (const width of [1440, 390]) {
  test(`shirt sides can be added, positioned, and removed independently at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await openPlacementEditor(page);
    const summary = page.getByRole('group', { name: 'Print summary' });
    await expect(summary).toContainText('front only');
    await expect(page.locator('.shirt-side-label')).toHaveText('front');
    await expect(page.getByRole('group', { name: 'Print side' })).toHaveCount(0);
    await setArtworkScale(page, '0.4');
    await page.getByRole('button', { name: 'Move artwork' }).press('ArrowDown');
    const front = await artworkBounds(page);
    await page.getByRole('button', { name: 'Show back of shirt' }).click();
    await expect(page.locator('.shirt-print-artwork')).toHaveCount(0);
    await expect(page.locator('.shirt-side-label')).toHaveText('back');
    await expect(summary).toContainText('front only');
    await expect(page.getByRole('button', { name: 'Add back print' })).toHaveText('+$6');
    await page.screenshot({ path: `/tmp/parcel-side-copy-empty-${width}.png` });
    await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Add back print' }).click();
    await setArtworkScale(page, '0.7');
    await expect(page.locator('.product-price')).toHaveText('~$26');
    await expect(summary).toContainText('front + back');
    const back = await artworkBounds(page);
    await page.screenshot({ path: `/tmp/parcel-two-sided-${width}.png` });
    await page.getByRole('button', { name: 'Show front of shirt' }).click();
    expect(await artworkBounds(page)).toEqual(front);
    await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
    await page.getByRole('button', { name: 'Remove front artwork' }).click();
    await expect(page.locator('.product-price')).toHaveText('~$20');
    await expect(summary).toContainText('back only');
    await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Show back of shirt' }).click();
    expect(await artworkBounds(page)).toEqual(back);
    await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
    await page.getByRole('button', { name: 'Remove back artwork' }).click();
    await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeDisabled();
    await expect(summary).toHaveText('no print added');
    await expect(page.getByRole('button', { name: 'Add back print' })).toHaveText('');
    await page.getByRole('button', { name: 'Add back print' }).click();
    expect(await artworkBounds(page)).toEqual(back);
    await expect(page.getByRole('button', { name: 'Checkout', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('two-sided checkout sends both print PNGs and freezes the selected sides while preparing', async ({
  page,
}) => {
  await openPlacementEditor(page);
  await setArtworkScale(page, '0.4');
  await page.getByRole('button', { name: 'Show back of shirt' }).click();
  await page.getByRole('button', { name: 'Add back print' }).click();
  await setArtworkScale(page, '0.7');
  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (String(input).endsWith('/api/designs') && init?.body instanceof FormData) {
        const form = init.body;
        const files = await Promise.all(
          [0, 1].map(async (index) => {
            const file = form.get(`print-${index}`) as File;
            const bitmap = await createImageBitmap(file);
            const result = { width: bitmap.width, height: bitmap.height, bytes: file.size };
            bitmap.close();
            return result;
          }),
        );
        (window as Window & { savedPrints?: unknown }).savedPrints = {
          prints: JSON.parse(String(form.get('prints'))),
          files,
        };
      }
      return originalFetch(input, init);
    };
  });
  let savedId = '';
  let requests = 0;
  const prepared = () => ({
    id: savedId,
    token_id: 1674,
    status: 'queued',
    region: 'front_large',
    color: 'Black',
    size: 'M',
  });
  await page.route('**/api/designs', async (route) => {
    savedId = route.request().headers()['x-design-id'];
    expect(route.request().headers()['content-type']).toContain('multipart/form-data; boundary=');
    await route.fulfill({ json: { ...prepared(), status: 'saved' } });
  });
  await page.route('**/api/designs/*/product', async (route) => {
    requests++;
    expect(route.request().postDataJSON()).toEqual({
      color: 'Black',
      size: 'M',
      region: 'front_large',
    });
    await route.fulfill({ json: prepared() });
  });
  await page.route(/\/api\/designs\/[^/]+$/, (route) => route.fulfill({ json: prepared() }));
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect.poll(() => requests).toBe(1);
  const captured = await page.evaluate(
    () =>
      (
        window as Window & {
          savedPrints?: {
            prints: unknown;
            files: { width: number; height: number; bytes: number }[];
          };
        }
      ).savedPrints,
  );
  expect(captured?.prints).toEqual([
    { region: 'front_large', placement: { scale: 0.4, x: 0.5, y: 0.5 } },
    { region: 'back_large', placement: { scale: 0.7, x: 0.5, y: 0.5 } },
  ]);
  expect(captured?.files.map(({ width, height }) => ({ width, height }))).toEqual([
    { width: 2250, height: 2700 },
    { width: 2250, height: 2700 },
  ]);
  expect(captured?.files.every((file) => file.bytes > 1000)).toBe(true);
  await expect(page.getByRole('button', { name: 'Show front of shirt' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'adjust artwork', exact: true })).toBeDisabled();
});

test('removing a printed side changes the immutable checkout upload while flipping alone does not', async ({
  page,
}) => {
  await openPlacementEditor(page);
  await page.getByRole('button', { name: 'Show back of shirt' }).click();
  await page.getByRole('button', { name: 'Add back print' }).click();
  const uploads: { id: string; contentType: string; region: string }[] = [];
  await page.route('**/api/designs', async (route) => {
    const headers = route.request().headers();
    uploads.push({
      id: headers['x-design-id'],
      contentType: headers['content-type'],
      region: headers['x-region-id'],
    });
    await route.fulfill({ status: 503, json: { error: 'Test upload unavailable.' } });
  });
  const checkout = page.getByRole('button', { name: 'Checkout', exact: true });
  await checkout.click();
  await expect(page.getByText('Test upload unavailable.')).toBeVisible();
  await page.getByRole('button', { name: 'Show front of shirt' }).click();
  await checkout.click();
  await expect.poll(() => uploads.length).toBe(2);
  await expect(checkout).toBeEnabled();
  expect(uploads[1].id).toBe(uploads[0].id);
  await page.getByRole('button', { name: 'Show back of shirt' }).click();
  await page.getByRole('button', { name: 'adjust artwork', exact: true }).click();
  await page.getByRole('button', { name: 'Remove back artwork' }).click();
  await checkout.click();
  await expect.poll(() => uploads.length).toBe(3);
  expect(uploads[2].id).not.toBe(uploads[0].id);
  expect(uploads[2]).toMatchObject({ contentType: 'image/png', region: 'front_large' });
});
