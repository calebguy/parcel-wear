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

test('untouched reference retains browser clocks, randomness and pointer interaction', async ({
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

test('unified playback preserves pointer and keyboard edits when rewinding and replaying', async ({
  page,
}) => {
  await page.route('**/render-regression', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
  );
  await page.goto('/render-regression');
  const interactive = source.replace(
    '</svg>',
    `<script>
    const root = document.querySelector('.r');
    const style = document.createElement('style');
    style.textContent = '.r p.painted {animation:paint 1s linear infinite}@keyframes paint {from {color:rgb(255,0,0)} to {color:rgb(0,0,255)}}';
    document.head.append(style);
    let brush = 'a';
    let count = 0;
    document.addEventListener('keydown', event => { brush = event.key; });
    for (const cell of document.querySelectorAll('.r p')) {
      cell.onpointerenter = event => {
        if (!event.buttons) return;
        cell.textContent = brush;
        cell.classList.add('painted');
        root.dataset.count = String(++count);
        root.dataset.random = String(Math.random());
      };
    }
    document.body.onpointerdown = event => event.target.releasePointerCapture(event.pointerId);
    setInterval(() => { root.dataset.time = String(Date.now()); }, 100);
  </script></svg>`,
  );
  await page.evaluate(async (html) => {
    const { artworkDocument } = await import('/src/render/document.ts');
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-scripts');
    frame.style.cssText = 'display:block;border:0;width:388px;height:560px';
    const channel = 'interaction-test';
    addEventListener('message', (event) => {
      if (event.source !== frame.contentWindow || event.data?.channel !== channel) return;
      if (event.data.type === 'ready') document.body.dataset.ready = 'yes';
      if (event.data.type === 'capture')
        document.body.dataset.capturedText = event.data.recipe.cells
          .map((cell: { text: string }) => cell.text)
          .join('');
      if (event.data.type === 'state') document.body.dataset.elapsed = String(event.data.elapsed);
      if (event.data.type === 'rewind') {
        document.body.dataset.ready = 'no';
        frame.srcdoc = artworkDocument(html, channel, event.data.playback);
      }
    });
    frame.srcdoc = artworkDocument(html, channel);
    document.body.append(frame);
  }, interactive);
  const command = async (type: string, elapsed: number) => {
    await page.evaluate(
      (type) =>
        document
          .querySelector('iframe')!
          .contentWindow!.postMessage({ channel: 'interaction-test', type }, '*'),
      type,
    );
    await expect(page.locator('body')).toHaveAttribute('data-elapsed', String(elapsed));
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');
  };
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');
  const frame = page.frameLocator('iframe');
  await frame.locator('.r p').first().click();
  await command('step', 100);
  const before = await frame.locator('.r').evaluate((root) => root.textContent);
  await command('step', 200);
  await frame.locator('.r p').first().click();
  await page.keyboard.press('z');
  const start = (await frame.locator('.r p').nth(32).boundingBox())!;
  const end = (await frame.locator('.r p').nth(37).boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(600, 600);
  await command('step', 300);
  const state = () =>
    frame.locator('.r').evaluate((root) => ({
      text: root.textContent,
      colors: [...root.querySelectorAll('.painted')].map((cell) => getComputedStyle(cell).color),
      data: { ...(root as HTMLElement).dataset },
    }));
  const drawn = await state();
  expect(drawn.text).toContain('z');
  expect(Number(drawn.data.count)).toBeGreaterThan(0);
  await expect
    .poll(() =>
      frame
        .locator('.painted')
        .first()
        .evaluate((cell) =>
          cell.getAnimations().every((animation) => animation.playState === 'paused'),
        ),
    )
    .toBe(true);
  await command('back', 200);
  await command('back', 100);
  expect((await state()).text).toBe(before);
  await command('step', 200);
  await command('step', 300);
  expect(await state()).toEqual(drawn);
  await command('capture', 300);
  await expect(page.locator('body')).toHaveAttribute('data-captured-text', drawn.text!);
  await command('back', 200);
  await command('back', 100);
  await frame.locator('.r p').first().click();
  await page.keyboard.press('y');
  await command('step', 200);
  await command('step', 300);
  expect((await state()).text).toBe(before);
});
