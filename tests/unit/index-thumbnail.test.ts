import { afterEach, expect, spyOn, test } from 'bun:test';
import puppeteer from '@cloudflare/puppeteer';
import {
  ThumbnailRenderer,
  assertIdenticalThumbnail,
  validateThumbnail,
} from '../../indexer/thumbnail';
import { IndexTiming } from '../../indexer/timing';

const spies: ReturnType<typeof spyOn>[] = [];
afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

function png(width: number, height: number) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

test('rejects a reduced-resolution thumbnail', () => {
  expect(() => validateThumbnail(png(388, 560), [776, 1120])).toThrow(
    'Unexpected thumbnail dimensions',
  );
});

test('a single changed byte fails reference verification', () => {
  const reference = png(776, 1120);
  const changed = reference.slice();
  changed[32] = 1;
  expect(() => assertIdenticalThumbnail(changed, reference)).toThrow('differs');
});

test('reuses one browser while isolating and closing every parcel context', async () => {
  let launches = 0;
  let contexts = 0;
  let closedContexts = 0;
  let closedBrowsers = 0;
  const browser = {
    connected: true,
    version: async () => 'test-chromium',
    close: async () => {
      closedBrowsers++;
    },
    createBrowserContext: async () => {
      contexts++;
      let scale = 2;
      return {
        close: async () => {
          closedContexts++;
        },
        newPage: async () => ({
          setRequestInterception: async () => {},
          on: () => {},
          setViewport: async (viewport: { deviceScaleFactor: number }) => {
            scale = viewport.deviceScaleFactor;
          },
          setContent: async () => {},
          evaluate: async () => {},
          screenshot: async () => png(388 * scale, 560 * scale),
        }),
      };
    },
  };
  spies.push(
    spyOn(puppeteer, 'launch').mockImplementation(async () => {
      launches++;
      return browser as unknown as Awaited<ReturnType<typeof puppeteer.launch>>;
    }),
  );
  const renderer = new ThumbnailRenderer({} as Fetcher);
  await renderer.render('<svg/>', new IndexTiming());
  await renderer.render('<svg/>', new IndexTiming());
  await renderer.close();
  expect({ launches, contexts, closedContexts, closedBrowsers }).toEqual({
    launches: 1,
    contexts: 2,
    closedContexts: 2,
    closedBrowsers: 1,
  });
});
