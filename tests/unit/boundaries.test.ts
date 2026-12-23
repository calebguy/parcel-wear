import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readBytes, requireSameOrigin, takeRateSlot } from '../../worker/http';
import { pngDimensions } from '../../worker/designs';
import { tokenIdSchema } from '../../worker/ethereum';
import { fitArtwork } from '../../src/lib/print';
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
