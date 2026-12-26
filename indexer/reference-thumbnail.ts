import puppeteer from '@cloudflare/puppeteer';

// Frozen pre-optimization renderer: an independent reference for live equivalence checks.

export async function renderReferenceThumbnails(binding: Fetcher, svg: string) {
  const browser = await puppeteer.launch(binding);
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      void (request.url().startsWith('data:') ? request.continue() : request.abort());
    });
    await page.setViewport({ width: 388, height: 560, deviceScaleFactor: 2 });
    await page.setContent(
      `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'"><style>html,body{margin:0;width:388px;height:560px;overflow:hidden}svg{display:block;width:388px;height:560px}</style></head><body>${svg}</body></html>`,
      { waitUntil: 'load', timeout: 30_000 },
    );
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = 0;
      }
    });
    const normal = await page.screenshot({ type: 'png' });
    await page.setViewport({ width: 388, height: 560, deviceScaleFactor: 3 });
    const large = await page.screenshot({ type: 'png' });
    return { normal, large, browserVersion: await browser.version() };
  } finally {
    await browser.close();
  }
}
