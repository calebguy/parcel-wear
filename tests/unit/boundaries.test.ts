import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readBytes, requireSameOrigin, takeRateSlot } from '../../worker/http';
import { pngDimensions, parsePlacement } from '../../worker/designs';
import { tokenIdSchema } from '../../worker/ethereum';
import { fitArtwork, FRONT_PLACEMENT } from '../../src/lib/print';
function pngHeader(width: number, height: number) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set(new TextEncoder().encode('IHDR'), 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}
test('accepts expected print dimensions', () =>
  expect(pngDimensions(pngHeader(4500, 5400))).toEqual({ width: 4500, height: 5400 }));
test('rejects a truncated PNG', () => expect(() => pngDimensions(new Uint8Array(12))).toThrow());
test('rejects excessive pixel area', () =>
  expect(() => pngDimensions(pngHeader(10000, 10000))).toThrow('dimensions'));
test('rejects a tiny thumbnail', () =>
  expect(() => pngDimensions(pngHeader(99, 99))).toThrow('dimensions'));
test('streams cannot bypass the upload size cap', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(5));
      controller.enqueue(new Uint8Array(5));
      controller.close();
    },
  });
  expect(
    readBytes(new Request('https://example.com', { method: 'POST', body }), 9),
  ).rejects.toThrow('too large');
});
test('rejects cross-site writes', () =>
  expect(() =>
    requireSameOrigin(
      new Request('https://example.com/api/designs', { headers: { origin: 'https://other.com' } }),
    ),
  ).toThrow());
test('accepts same-origin writes', () =>
  expect(() =>
    requireSameOrigin(
      new Request('https://example.com/api/designs', {
        headers: { origin: 'https://example.com' },
      }),
    ),
  ).not.toThrow());
for (const value of ['0', '11105', '1.1', 'NaN', ''])
  test(`rejects token ID ${JSON.stringify(value)}`, () =>
    expect(tokenIdSchema.safeParse(value).success).toBe(false));
test('placement preserves artwork proportions within the print region', () => {
  const placement = fitArtwork({ width: 4500, height: 5400, imageWidth: 3880, imageHeight: 5600 });
  expect({
    aspect: Math.round((placement.width / placement.height) * 1000),
    fits: placement.y + placement.height <= 5400,
  }).toEqual({ aspect: 693, fits: true });
});
test('front print is ten percent smaller and centered within the print region', () => {
  const dimensions = { width: 2250, height: 2700, imageWidth: 3880, imageHeight: 5600 };
  const fullSize = fitArtwork(dimensions);
  const front = fitArtwork({ ...dimensions, placement: FRONT_PLACEMENT });
  expect(front.width / fullSize.width).toBeCloseTo(0.9);
  expect(front.height / fullSize.height).toBeCloseTo(0.9);
  expect(front.y + front.height / 2).toBeCloseTo(dimensions.height / 2);
  expect(front.x + front.width / 2).toBeCloseTo(dimensions.width / 2);
});
for (const region of [
  { width: 2250, height: 2700 },
  { width: 1500, height: 2100 },
  { width: 3600, height: 5400 },
  { width: 5400, height: 7200 },
]) {
  for (const artwork of [
    { imageWidth: 3880, imageHeight: 5600 },
    { imageWidth: 5600, imageHeight: 3880 },
  ]) {
    test(`automatic placement maximizes and centers ${artwork.imageWidth}×${artwork.imageHeight} within ${region.width}×${region.height}`, () => {
      const bounds = fitArtwork({ ...region, ...artwork });
      expect(Math.max(bounds.width / region.width, bounds.height / region.height)).toBeCloseTo(1);
      expect(bounds.width).toBeLessThanOrEqual(region.width + 0.001);
      expect(bounds.height).toBeLessThanOrEqual(region.height + 0.001);
      expect(bounds.x).toBeCloseTo((region.width - bounds.width) / 2);
      expect(bounds.y).toBeCloseTo((region.height - bounds.height) / 2);
      expect(bounds.width / bounds.height).toBeCloseTo(artwork.imageWidth / artwork.imageHeight);
    });
  }
}
test('rate limit remains atomic under concurrent requests', async () => {
  const sqlite = new Database(':memory:');
  sqlite.exec('CREATE TABLE rate_limits(key TEXT PRIMARY KEY,hits INTEGER,expires INTEGER)');
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: (string | number)[]) => ({
        first: async () => sqlite.query(sql).get(...args),
      }),
    }),
  } as unknown as D1Database;
  try {
    expect(
      (
        await Promise.all(
          Array.from({ length: 10 }, () =>
            takeRateSlot(db, { key: 'test', limit: 4, seconds: 60 }),
          ),
        )
      ).filter(Boolean).length,
    ).toBe(4);
  } finally {
    sqlite.close();
  }
});

for (const scale of [0.2, 0.6, 1]) {
  for (const x of [0, 0.5, 1]) {
    for (const y of [0, 0.5, 1]) {
      test(`artwork fits the print area at scale ${scale}, position ${x},${y}`, () => {
        const box = fitArtwork({
          width: 2250,
          height: 2700,
          imageWidth: 3880,
          imageHeight: 5600,
          placement: { scale, x, y },
        });
        expect(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= 2250 + 0.001 &&
            box.y + box.height <= 2700 + 0.001,
        ).toBe(true);
      });
    }
  }
}

for (const placement of [
  '{',
  '{}',
  '{"scale":2,"x":0.5,"y":0.5}',
  '{"scale":0.5,"x":-1,"y":0.5}',
  '{"scale":0.5,"x":0.5,"y":2}',
]) {
  test(`rejects malformed or out-of-bounds placement ${placement}`, () =>
    expect(() => parsePlacement(placement)).toThrow());
}
