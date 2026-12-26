import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const fonts = readFileSync(new URL('../fixtures/mathcastles-fonts.css', import.meta.url), 'utf8');
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="388" height="560"><foreignObject width="388" height="560"><div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts}
.r{box-sizing:border-box;width:388px;height:560px;padding:24px;display:grid;grid-template-columns:repeat(32,3%);grid-template-rows:repeat(32,16px);justify-content:space-between;background:#eee8de}
p{font-family:MathcastlesRemix-Regular,MathcastlesRemix-Extra,monospace;margin:0;display:flex;justify-content:center;align-items:center;font-size:12px;color:#ada221}p:nth-child(even){font-size:18px;color:#bc5934}
</style><div class="r">${'<p>◩</p><p>▌</p>'.repeat(512)}</div></div></foreignObject></svg>`;

test('mixed embedded fonts export exactly as the browser lays them out', async ({
  page,
  context,
}) => {
  await page.route('**/render-regression', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  );
  await page.goto('/render-regression');
  await page.evaluate(async (html) => {
    const { artworkDocument } = await import('/src/render/document.ts');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'display:block;border:0;width:388px;height:560px';
    frame.sandbox.add('allow-scripts');
    addEventListener('message', (event) => {
      if (event.source !== frame.contentWindow || event.data.channel !== 'test') return;
      if (event.data.type === 'ready')
        frame.contentWindow?.postMessage({ channel: 'test', type: 'capture' }, '*');
      if (event.data.type === 'capture') {
        const reader = new FileReader();
        reader.onload = () => (document.body.dataset.capture = String(reader.result));
        reader.readAsDataURL(new Blob([event.data.bytes], { type: 'image/png' }));
      }
    });
    frame.srcdoc = artworkDocument(html, 'test');
    document.body.append(frame);
  }, source);
  await page.waitForFunction(() => document.body.dataset.capture);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 800,
    height: 640,
    deviceScaleFactor: 10,
    mobile: false,
  });
  const screenshot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 388, height: 560, scale: 1 },
  });
  const difference = await page.evaluate(async (reference) => {
    async function pixels(source: string) {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }
    const actual = await pixels(document.body.dataset.capture!);
    const expected = await pixels(`data:image/png;base64,${reference}`);
    if (actual.length !== expected.length) return -1;
    let difference = 0;
    for (let index = 0; index < actual.length; index++)
      if (actual[index] !== expected[index]) difference++;
    return difference;
  }, screenshot.data);
  expect(difference).toBe(0);
});

test('native viewing retains browser clocks, randomness and pointer interaction', async ({
  page,
}) => {
  await page.route('**/render-regression', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  );
  await page.goto('/render-regression');
  await page.evaluate(
    async (html) => {
      const { nativeArtworkDocument } = await import('/src/render/document.ts');
      const frame = document.createElement('iframe');
      frame.sandbox.add('allow-scripts');
      frame.srcdoc = nativeArtworkDocument(html);
      document.body.append(frame);
    },
    source.replace(
      '</svg>',
      `<script>document.addEventListener('click',()=>document.body.dataset.clicked='yes')</script></svg>`,
    ),
  );
  const frame = page.frameLocator('iframe');
  await frame.locator('.r p').first().click();
  const state = await frame.locator('body').evaluate((body) => ({
    clicked: body.dataset.clicked,
    pointers: getComputedStyle(body).pointerEvents,
    clockOverridden: Object.hasOwn(performance, 'now'),
    nativeRandom: Math.random.toString().includes('[native code]'),
  }));
  expect(state).toEqual({
    clicked: 'yes',
    pointers: 'auto',
    clockOverridden: false,
    nativeRandom: true,
  });
});
