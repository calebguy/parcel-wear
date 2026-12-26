import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Read-only diagnostic: use fixtures fetched at one block and a running local Vite server.
const input = process.argv[2] || '.artwork-audit/fixtures';
const output = resolve(process.argv[3] || '.artwork-audit');
mkdirSync(output, { recursive: true });
const ids = JSON.parse(readFileSync(`${input}/samples.json`));
const browser = await chromium.launch();
const results = [];
function inspect() {
  const root = document.querySelector('.r');
  const cells = [...document.querySelectorAll('.r p')];
  const style = getComputedStyle(root);
  const rect = root.getBoundingClientRect();
  return {
    cells: cells.length,
    text: cells.map((e) => e.textContent).join(''),
    background: style.backgroundColor,
    bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    fonts: [...document.fonts].map((f) => ({ family: f.family, status: f.status })),
    animations: document.getAnimations().length,
    pointerEvents: getComputedStyle(document.body).pointerEvents,
    effects: [
      ...new Set(
        [root, ...cells].map((e) => {
          const s = getComputedStyle(e);
          return JSON.stringify({
            opacity: s.opacity,
            transform: s.transform,
            filter: s.filter,
            textShadow: s.textShadow,
            backgroundImage: s.backgroundImage,
            font: s.font,
          });
        }),
      ),
    ],
  };
}
try {
  for (const id of ids) {
    const context = await browser.newContext({
      viewport: { width: 800, height: 640 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const errors = [];
    const blocked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith('http://127.0.0.1:5174/')) return route.continue();
      blocked.push(url);
      return route.abort();
    });
    await page.route('**/fidelity-audit', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body style="margin:0"></body></html>',
      }),
    );
    await page.goto('http://127.0.0.1:5174/fidelity-audit');
    const html = readFileSync(`${input}/${id}.html`, 'utf8');
    const svg = readFileSync(`${input}/${id}.svg`, 'utf8');
    const metadata = JSON.parse(readFileSync(`${input}/${id}.json`));
    const record = {
      id,
      version: metadata.version,
      traits: metadata.attributes,
      htmlBytes: Buffer.byteLength(html),
      svgBytes: Buffer.byteLength(svg),
      svgScripts: (svg.match(/<script/g) || []).length,
      svgKeyframes: (svg.match(/@keyframes/g) || []).length,
      errors,
      blocked,
    };
    await page.evaluate((source) => {
      const frame = document.createElement('iframe');
      frame.id = 'native';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style = 'display:block;width:388px;height:560px;border:0';
      frame.srcdoc = source;
      document.body.append(frame);
    }, html);
    const native = page.frames().find((f) => f.parentFrame());
    await native.locator('.r p').first().waitFor();
    await native.evaluate(() => document.fonts.ready);
    record.nativeInitial = await native.evaluate(inspect);
    await native.locator('.r').screenshot({ path: `${output}/${id}-native-initial.png` });
    await page.waitForTimeout(3000);
    record.nativeLater = await native.evaluate(inspect);
    await native.locator('.r').screenshot({ path: `${output}/${id}-native-later.png` });
    await page.evaluate(async (source) => {
      document.querySelector('iframe').remove();
      window.auditMessages = [];
      window.auditCapture = null;
      addEventListener('message', (e) => {
        if (e.data?.channel !== 'fidelity-audit') return;
        window.auditMessages.push({
          type: e.data.type,
          elapsed: e.data.elapsed,
          message: e.data.message,
        });
        if (e.data.type === 'capture') {
          const bytes = new Uint8Array(e.data.bytes);
          let binary = '';
          for (const b of bytes) binary += String.fromCharCode(b);
          window.auditCapture = {
            base64: btoa(binary),
            width: e.data.width,
            height: e.data.height,
            recipe: e.data.recipe,
          };
        }
      });
      const { artworkDocument } = await import('/src/render/document.ts');
      const frame = document.createElement('iframe');
      frame.id = 'current';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.style = 'display:block;width:388px;height:560px;border:0';
      frame.srcdoc = artworkDocument(source, 'fidelity-audit');
      document.body.append(frame);
    }, html);
    await page.waitForFunction(() => window.auditMessages.some((m) => m.type === 'ready'), {
      timeout: 30000,
    });
    const current = page.frames().find((f) => f.parentFrame());
    record.currentInitial = await current.evaluate(inspect);
    await current.locator('.r').screenshot({ path: `${output}/${id}-current-initial.png` });
    await page.evaluate(() => {
      for (let i = 0; i < 30; i++)
        document
          .querySelector('iframe')
          .contentWindow.postMessage({ channel: 'fidelity-audit', type: 'step' }, '*');
    });
    await page.waitForFunction(() =>
      window.auditMessages.some((m) => m.type === 'state' && m.elapsed >= 3000),
    );
    record.currentLater = await current.evaluate(inspect);
    await current.locator('.r').screenshot({ path: `${output}/${id}-current-later.png` });
    await page.evaluate(() =>
      document
        .querySelector('iframe')
        .contentWindow.postMessage({ channel: 'fidelity-audit', type: 'capture' }, '*'),
    );
    await page.waitForFunction(
      () => window.auditCapture || window.auditMessages.some((m) => m.type === 'error'),
    );
    const capture = await page.evaluate(() => window.auditCapture);
    record.captureError = await page.evaluate(() =>
      window.auditMessages.filter((m) => m.type === 'error'),
    );
    if (capture) {
      writeFileSync(`${output}/${id}-export.png`, Buffer.from(capture.base64, 'base64'));
      record.capture = {
        width: capture.width,
        height: capture.height,
        cells: capture.recipe.cells.length,
        background: capture.recipe.background,
      };
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 800,
        height: 640,
        deviceScaleFactor: 10,
        mobile: false,
      });
      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 388, height: 560, scale: 1 },
      });
      const actual = Buffer.from(shot.data, 'base64');
      writeFileSync(`${output}/${id}-browser-10x.png`, actual);
      record.exportComparison = await page.evaluate(
        async ({ actual, exported }) => {
          async function pixels(base64) {
            const image = new Image();
            image.src = 'data:image/png;base64,' + base64;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, canvas.width, canvas.height);
          }
          const a = await pixels(actual),
            b = await pixels(exported);
          if (a.width !== b.width || a.height !== b.height)
            return { dimensionMismatch: [a.width, a.height, b.width, b.height] };
          let total = 0,
            changed = 0;
          for (let i = 0; i < a.data.length; i += 4) {
            const delta = Math.max(
              Math.abs(a.data[i] - b.data[i]),
              Math.abs(a.data[i + 1] - b.data[i + 1]),
              Math.abs(a.data[i + 2] - b.data[i + 2]),
            );
            total += delta;
            if (delta > 16) changed++;
          }
          return {
            pixels: a.width * a.height,
            meanMaxChannelDifference: total / (a.width * a.height),
            fractionOver16: changed / (a.width * a.height),
          };
        },
        { actual: actual.toString('base64'), exported: capture.base64 },
      );
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 800,
        height: 640,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }
    await page.evaluate((source) => {
      document.querySelector('iframe').remove();
      const img = document.createElement('img');
      img.id = 'static';
      img.style = 'display:block;width:388px;height:560px';
      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(source)));
      document.body.append(img);
    }, svg);
    await page.locator('img').evaluate((img) => img.decode());
    const svgFirst = await page.locator('img').screenshot({ path: `${output}/${id}-svg-img.png` });
    await page.waitForTimeout(3000);
    const svgLater = await page
      .locator('img')
      .screenshot({ path: `${output}/${id}-svg-img-later.png` });
    record.svgImageChanged = !svgFirst.equals(svgLater);
    results.push(record);
    writeFileSync(
      `${output}/results.json`,
      JSON.stringify(
        {
          block: JSON.parse(readFileSync(`${input}/block.json`)),
          browser: browser.version(),
          results,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        id,
        fonts: record.currentLater.fonts,
        errors,
        capture: record.capture,
        comparison: record.exportComparison,
      }),
    );
    await context.close();
  }
} finally {
  await browser.close();
}
