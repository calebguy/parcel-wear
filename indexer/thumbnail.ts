import puppeteer, { type Browser } from '@cloudflare/puppeteer';
import { renderReferenceThumbnails } from './reference-thumbnail';
import type { IndexTiming } from './timing';

export const THUMBNAIL_POLICY = 'canonical-svg-css-frame-zero-v1';

export function validateThumbnail(bytes: Uint8Array, dimensions: [number, number]) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || !signature.every((byte, index) => bytes[index] === byte))
    throw new Error('Invalid thumbnail PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(16) !== dimensions[0] || view.getUint32(20) !== dimensions[1])
    throw new Error('Unexpected thumbnail dimensions');
}

export function assertIdenticalThumbnail(actual: Uint8Array, reference: Uint8Array) {
  if (
    actual.length !== reference.length ||
    !actual.every((byte, index) => byte === reference[index])
  )
    throw new Error('Thumbnail differs from fresh-browser reference');
}

/** One browser per delivered batch; each parcel has a new isolated context. */
export class ThumbnailRenderer {
  private browser: Browser | undefined;

  constructor(private readonly binding: Fetcher) {}

  async render(svg: string, timing: IndexTiming) {
    if (!this.browser?.connected)
      this.browser = await timing.measure('browserLaunch', () => puppeteer.launch(this.binding));
    const browser = this.browser;
    try {
      const context = await timing.measure('browserContext', () => browser.createBrowserContext());
      try {
        const page = await context.newPage();
        await page.setRequestInterception(true);
        page.on('request', (request) => {
          void (request.url().startsWith('data:') ? request.continue() : request.abort());
        });
        await page.setViewport({ width: 388, height: 560, deviceScaleFactor: 2 });
        await timing.measure('svgLoad', () =>
          page.setContent(
            `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'"><style>html,body{margin:0;width:388px;height:560px;overflow:hidden}svg{display:block;width:388px;height:560px}</style></head><body>${svg}</body></html>`,
            { waitUntil: 'load', timeout: 30_000 },
          ),
        );
        await timing.measure('fontsAndFreeze', () =>
          page.evaluate(async () => {
            await document.fonts.ready;
            if ([...document.fonts].some((font) => font.status === 'error'))
              throw new Error('Artwork font failed to load');
            for (const animation of document.getAnimations()) {
              animation.pause();
              animation.currentTime = 0;
            }
          }),
        );
        const normal = await timing.measure('screenshotNormal', () =>
          page.screenshot({ type: 'png' }),
        );
        await page.setViewport({ width: 388, height: 560, deviceScaleFactor: 3 });
        const large = await timing.measure('screenshotLarge', () =>
          page.screenshot({ type: 'png' }),
        );
        validateThumbnail(normal, [776, 1120]);
        validateThumbnail(large, [1164, 1680]);
        return { normal, large, browserVersion: await browser.version() };
      } finally {
        await timing.measure('contextClose', () => context.close());
      }
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async verify(svg: string, thumbnails: Awaited<ReturnType<ThumbnailRenderer['render']>>) {
    const reference = await renderReferenceThumbnails(this.binding, svg);
    if (reference.browserVersion !== thumbnails.browserVersion)
      throw new Error('Browser version changed during verification');
    assertIdenticalThumbnail(thumbnails.normal, reference.normal);
    assertIdenticalThumbnail(thumbnails.large, reference.large);
  }

  async close() {
    const browser = this.browser;
    this.browser = undefined;
    if (!browser) return;
    try {
      await browser.close();
    } catch {
      console.error(JSON.stringify({ event: 'index_browser_cleanup_failed' }));
    }
  }
}
