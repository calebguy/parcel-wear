import { testDatabase } from '../helpers/database';
import { beforeEach, afterEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  listPrinted,
  orderSchema,
  receiveOrderEvent,
  syncPrintedOrder,
  syncPrintedOrders,
} from '../../worker/printed';
import { POSTER_TEMPLATE_ID } from '../../shared/posters';

const originalFetch = globalThis.fetch;
let sqlite: Database;
let env: Env;
const productId = '00000000-0000-4000-8000-000000000001';
const orderId = '00000000-0000-4000-8000-000000000002';
const variantId = '00000000-0000-4000-8000-000000000003';
const createdAt = '2026-12-28T00:00:00Z';
const updatedAt = '2026-12-29T00:00:00Z';
function order(status = 'CONFIRMED') {
  return {
    id: orderId,
    status,
    createdAt,
    updatedAt,
    source: { type: 'ORDER' },
    email: 'private@example.com',
    shipping: { address: 'private' },
    checkoutId: 'private',
    offers: [
      {
        id: productId,
        variant: { id: variantId, quantity: 1, attributes: { color: { name: 'Printed' } } },
      },
    ],
  };
}
beforeEach(async () => {
  sqlite = new Database(':memory:');
  for (const file of ['0001_initial.sql', '0002_previews.sql', '0005_printed_orders.sql']) {
    sqlite.exec(await Bun.file(new URL(`../../migrations/${file}`, import.meta.url)).text());
  }
  sqlite.exec(
    "CREATE TABLE parcels(token_id INTEGER PRIMARY KEY, level INTEGER, zone TEXT); INSERT INTO parcels VALUES(1674,8,'arc');",
  );
  env = {
    DB: testDatabase(sqlite),
    PARCEL_INDEX: testDatabase(sqlite),
    FOURTHWALL_WEBHOOK_SECRET: 'test-only',
  } as Env;
  sqlite
    .query(
      `INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,product_id,template_id,color,mockups_json)
    VALUES('private-design','private-owner',1674,'private-artwork',100,100,'now',1,?,?,?,?)`,
    )
    .run(
      productId,
      POSTER_TEMPLATE_ID,
      'Printed',
      JSON.stringify([{ url: 'https://cdn.fourthwall.com/print.webp' }]),
    );
});
afterEach(() => {
  sqlite.close();
  globalThis.fetch = originalFetch;
});

test('only paid purchases produce a minimal public item', async () => {
  await syncPrintedOrder(env, order());
  const page = await listPrinted(env.DB, new URLSearchParams());
  expect(page).toEqual({
    items: [
      {
        id: expect.any(String),
        parcelId: 1674,
        level: 8,
        zone: 'arc',
        kind: 'poster',
        color: 'Printed',
        images: [
          {
            url: 'https://cdn.fourthwall.com/print.webp',
            color: undefined,
            region: undefined,
            style: undefined,
          },
        ],
      },
    ],
    cursor: null,
    total: 1,
    filters: { levels: [8], zones: ['arc'], combinations: [{ level: 8, zone: 'arc', count: 1 }] },
  });
});
for (const status of ['CANCELLED', 'PENDING', 'FAILED', 'REFUNDED', 'UNKNOWN']) {
  test(`${status} orders are excluded`, async () => {
    await syncPrintedOrder(env, order(status));
    expect((await listPrinted(env.DB, new URLSearchParams())).items).toEqual([]);
  });
}
test('cancellation removes a previously published piece, and stale updates cannot restore it', async () => {
  await syncPrintedOrder(env, order());
  await syncPrintedOrder(env, { ...order('CANCELLED'), updatedAt: '2026-12-30T00:00:00Z' });
  await syncPrintedOrder(env, order());
  expect((await listPrinted(env.DB, new URLSearchParams())).items).toEqual([]);
});
test('repeat sync does not duplicate purchases', async () => {
  await syncPrintedOrder(env, order());
  await syncPrintedOrder(env, order());
  expect((await listPrinted(env.DB, new URLSearchParams())).items).toHaveLength(1);
});
test('giveaways do not become purchases', async () => {
  await syncPrintedOrder(env, { ...order(), source: { type: 'GIVEAWAY_LINKS' } });
  expect((await listPrinted(env.DB, new URLSearchParams())).items).toEqual([]);
});
test('does not substitute a mockup in the wrong purchased color', async () => {
  const input = order();
  input.offers[0].variant.attributes.color.name = 'Other';
  await syncPrintedOrder(env, input);
  expect((await listPrinted(env.DB, new URLSearchParams())).items).toEqual([]);
});
test('manual hiding survives sync', async () => {
  await syncPrintedOrder(env, order());
  sqlite.query('UPDATE printed_orders SET hidden=1').run();
  await syncPrintedOrder(env, order());
  expect((await listPrinted(env.DB, new URLSearchParams())).items).toEqual([]);
});
test('timeline pagination preserves all orders sharing a timestamp', async () => {
  for (let index = 0; index < 26; index++)
    await syncPrintedOrder(env, { ...order(), id: crypto.randomUUID() });
  const first = await listPrinted(env.DB, new URLSearchParams());
  const second = await listPrinted(env.DB, new URLSearchParams({ cursor: first.cursor! }));
  expect({
    first: first.items.length,
    second: second.items.length,
    unique: new Set([...first.items, ...second.items].map((i) => i.id)).size,
    cursor: second.cursor,
  }).toEqual({ first: 24, second: 2, unique: 26, cursor: null });
});
test('invalid cursor is rejected', async () => {
  await expect(
    listPrinted(env.DB, new URLSearchParams({ cursor: 'invalid' })),
  ).rejects.toMatchObject({ status: 400 });
});
test('order parsing drops personal information', () => {
  expect(Object.keys(orderSchema.parse(order())).sort()).toEqual([
    'createdAt',
    'id',
    'offers',
    'source',
    'status',
    'updatedAt',
  ]);
});
async function notification(testMode = false) {
  const body = JSON.stringify({
    id: variantId,
    data: { id: orderId },
    createdAt,
    testMode,
    type: 'ORDER_PLACED',
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('test-only'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = btoa(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))),
    ),
  );
  return new Request('https://example.com/api/webhooks/fourthwall', {
    method: 'POST',
    body,
    headers: { 'X-Fourthwall-Hmac-SHA256': signature },
  });
}
test('verified duplicate notifications enqueue once without personal data', async () => {
  await receiveOrderEvent(await notification(), env);
  await receiveOrderEvent(await notification(), env);
  expect(sqlite.query('SELECT order_id,processed FROM printed_events').all()).toEqual([
    { order_id: orderId, processed: 0 },
  ]);
});
test('test notifications are ignored', async () => {
  await receiveOrderEvent(await notification(true), env);
  expect(sqlite.query('SELECT * FROM printed_events').all()).toEqual([]);
});
test('forged notifications are rejected', async () => {
  await expect(
    receiveOrderEvent(new Request('https://example.com', { method: 'POST', body: '{}' }), env),
  ).rejects.toMatchObject({ status: 401 });
});

test('scheduled sync backfills and advances its watermark only after successful reads', async () => {
  Object.assign(env, {
    APP_MODE: 'production',
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
  });
  globalThis.fetch = (async () =>
    Response.json({ results: [order()], totalPages: 1 })) as typeof fetch;
  await syncPrintedOrders(env);
  expect({
    items: (await listPrinted(env.DB, new URLSearchParams())).items.length,
    released: sqlite.query('SELECT lease_until FROM printed_sync').get(),
    advanced: sqlite
      .query("SELECT watermark!='1970-01-01T00:00:00Z' AS advanced FROM printed_sync")
      .get(),
  }).toEqual({ items: 1, released: { lease_until: 0 }, advanced: { advanced: 1 } });
});
test('failed upstream reads retain the watermark and release the sync lease', async () => {
  Object.assign(env, {
    APP_MODE: 'production',
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
  });
  globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
  await syncPrintedOrders(env).catch(() => undefined);
  expect(sqlite.query('SELECT watermark,lease_until FROM printed_sync').get()).toEqual({
    watermark: '1970-01-01T00:00:00Z',
    lease_until: 0,
  });
});
test('test and preview environments never synchronize live purchases', async () => {
  Object.assign(env, {
    APP_MODE: 'preview',
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
  });
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return Response.json({});
  }) as typeof fetch;
  await syncPrintedOrders(env);
  expect(calls).toBe(0);
});

async function addPurchase(parcel: { id: number; level: number; zone: string }) {
  sqlite.query('UPDATE designs SET token_id=?').run(parcel.id);
  sqlite
    .query('INSERT OR REPLACE INTO parcels VALUES(?,?,?)')
    .run(parcel.id, parcel.level, parcel.zone);
  await syncPrintedOrder(env, { ...order(), id: crypto.randomUUID() });
}

test('printed search filters the entire purchase timeline before pagination', async () => {
  for (let index = 0; index < 26; index++) await addPurchase({ id: 1674, level: 8, zone: 'arc' });
  await addPurchase({ id: 2549, level: 13, zone: 'aetherking' });
  const arc = await listPrinted(env.DB, new URLSearchParams('zone=arc'));
  const second = await listPrinted(
    env.DB,
    new URLSearchParams({ zone: 'arc', cursor: arc.cursor! }),
  );
  const other = await listPrinted(env.DB, new URLSearchParams('zone=aetherking&level=13'));
  expect({
    first: arc.items.length,
    second: second.items.length,
    total: arc.total,
    other: other.items.map((item) => item.parcelId),
    facets: arc.filters,
  }).toEqual({
    first: 24,
    second: 2,
    total: 26,
    other: [2549],
    facets: {
      levels: [8, 13],
      zones: ['aetherking', 'arc'],
      combinations: [
        { level: 8, zone: 'arc', count: 26 },
        { level: 13, zone: 'aetherking', count: 1 },
      ],
    },
  });
});

test('parcel ID search returns only its purchases', async () => {
  await addPurchase({ id: 1674, level: 8, zone: 'arc' });
  await addPurchase({ id: 2549, level: 13, zone: 'aetherking' });
  expect(
    (await listPrinted(env.DB, new URLSearchParams('parcel=2549'))).items.map(
      (item) => item.parcelId,
    ),
  ).toEqual([2549]);
});

test('unmatched zone and level combinations return zero purchases', async () => {
  await addPurchase({ id: 1674, level: 8, zone: 'arc' });
  expect((await listPrinted(env.DB, new URLSearchParams('zone=arc&level=13'))).total).toBe(0);
});

test('hidden and canceled purchases do not contribute search facets', async () => {
  await addPurchase({ id: 1674, level: 8, zone: 'arc' });
  sqlite.query('UPDATE printed_orders SET hidden=1').run();
  await syncPrintedOrder(env, order('CANCELLED'));
  expect((await listPrinted(env.DB, new URLSearchParams())).filters).toEqual({
    levels: [],
    zones: [],
    combinations: [],
  });
});

test('items in the same order are filtered individually', async () => {
  const otherProduct = crypto.randomUUID();
  sqlite
    .query(
      `INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,product_id,template_id,color,mockups_json)
    SELECT 'other-design',address,2549,artwork_key,width,height,captured_at,created_at,?,template_id,color,mockups_json FROM designs`,
    )
    .run(otherProduct);
  sqlite.exec("INSERT INTO parcels VALUES(2549,13,'aetherking')");
  const input = order();
  input.offers.push({
    id: otherProduct,
    variant: { ...input.offers[0].variant, id: crypto.randomUUID() },
  });
  await syncPrintedOrder(env, input);
  const page = await listPrinted(env.DB, new URLSearchParams('zone=arc'));
  expect({ total: page.total, parcels: page.items.map((item) => item.parcelId) }).toEqual({
    total: 1,
    parcels: [1674],
  });
});

test('missing parcel metadata is visible unfiltered without inventing a zone', async () => {
  sqlite.exec('DELETE FROM parcels');
  await syncPrintedOrder(env, order());
  const page = await listPrinted(env.DB, new URLSearchParams());
  expect({
    level: page.items[0].level,
    zone: page.items[0].zone,
    zones: page.filters.zones,
  }).toEqual({ level: null, zone: null, zones: [] });
});
