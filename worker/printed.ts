import { legacyPrintedDesign } from './printed-legacy';
import { z } from 'zod';
import type { ParcelFacetCount } from '../shared/types';
import { MAX_TOKEN_ID } from '../shared/types';
import type { PrintedItem, PrintedPage } from '../shared/printed';
import { POSTER_TEMPLATE_ID } from '../shared/posters';
import { COMFORT_COLORS_TEMPLATE_ID, shirtPreviewMockups } from '../shared/shirt-mockups';
import { fourthwall, mockupSchema } from './fourthwall';
import { HttpError, httpsUrl, readBytes } from './http';

const PAGE_SIZE = 24;
const SYNC_PAGE_SIZE = 50;
const MAX_SYNC_PAGES = 20;
const SYNC_LEASE_MS = 10 * 60_000;
const PAID_STATUSES = new Set([
  'CONFIRMED',
  'PARTIALLY_IN_PRODUCTION',
  'IN_PRODUCTION',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'COMPLETED',
]);
const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
export const orderSchema = z.object({
  id: z.uuid(),
  status: z.string(),
  createdAt: timestamp,
  updatedAt: timestamp,
  source: z.object({ type: z.string() }),
  offers: z
    .array(
      z.object({
        id: z.uuid(),
        variant: z.object({
          id: z.uuid(),
          quantity: z.number().int().nonnegative(),
          attributes: z.object({ color: z.object({ name: z.string() }).nullish() }),
        }),
      }),
    )
    .max(100),
});
type Order = z.infer<typeof orderSchema>;
export type PrintedDesign = {
  token_id: number;
  template_id: string;
  color: string;
  region: string;
  mockups_json: string;
};
export function isPaidOrder(order: Order) {
  return order.source.type === 'ORDER' && PAID_STATUSES.has(order.status);
}

export async function printedItems(
  findDesign: (productId: string) => Promise<PrintedDesign | null>,
  order: Order,
  findParcel: (id: number) => Promise<Pick<PrintedItem, 'level' | 'zone'> | null>,
): Promise<PrintedItem[]> {
  if (!isPaidOrder(order)) return [];
  const items: PrintedItem[] = [];
  for (const offer of order.offers) {
    if (!offer.variant.quantity) continue;
    const design = await findDesign(offer.id);
    if (!design || ![COMFORT_COLORS_TEMPLATE_ID, POSTER_TEMPLATE_ID].includes(design.template_id))
      continue;
    const color = offer.variant.attributes.color?.name;
    if (!color) continue;
    const parsed = z.array(mockupSchema).safeParse(JSON.parse(design.mockups_json));
    if (!parsed.success) continue;
    const sameColor = color.toLowerCase() === design.color?.toLowerCase();
    const images = parsed.data.filter(
      (image) =>
        httpsUrl(image.url) &&
        (image.color ? image.color.toLowerCase() === color.toLowerCase() : sameColor),
    );
    const kind = design.template_id === POSTER_TEMPLATE_ID ? 'poster' : 'shirt';
    const selected =
      kind === 'shirt'
        ? shirtPreviewMockups(
            images,
            design.template_id,
            design.region?.startsWith('back') ? 'back' : 'front',
          )
        : images.slice(0, 4);
    if (!selected.length) continue;
    // Stable opaque item IDs, without publishing Fourthwall order or checkout identifiers.
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${order.id}:${offer.variant.id}`),
    );
    const id = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const parcel = await findParcel(design.token_id);
    items.push({
      id,
      parcelId: design.token_id,
      level: parcel?.level ?? null,
      zone: parcel?.zone ?? null,
      kind,
      color,
      images: selected,
    });
  }
  return items;
}

export async function syncPrintedOrder(env: Env, input: unknown) {
  const order = orderSchema.parse(input);
  const items = await printedItems(
    async (productId) => {
      const design = await env.DB.prepare(
        'SELECT token_id,template_id,color,region,mockups_json FROM designs WHERE product_id=? LIMIT 1',
      )
        .bind(productId)
        .first<PrintedDesign>();
      return (
        design ??
        (await legacyPrintedDesign(productId, (id) => fourthwall(env, { path: `/products/${id}` })))
      );
    },
    order,
    (id) =>
      env.PARCEL_INDEX.prepare('SELECT level,zone FROM parcels WHERE token_id=?')
        .bind(id)
        .first<Pick<PrintedItem, 'level' | 'zone'>>(),
  );
  await env.DB.prepare(
    `INSERT INTO printed_orders(order_id,feed_id,created_at,updated_at,items_json)
    VALUES(?,?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET
    updated_at=excluded.updated_at,items_json=excluded.items_json
    WHERE excluded.updated_at>=printed_orders.updated_at`,
  )
    .bind(
      order.id,
      crypto.randomUUID(),
      Date.parse(order.createdAt),
      Date.parse(order.updatedAt),
      JSON.stringify(items),
    )
    .run();
}

export async function syncPrintedOrders(env: Env) {
  if (env.APP_MODE !== 'production' || !env.FOURTHWALL_USERNAME || !env.FOURTHWALL_PASSWORD) return;
  const now = Date.now();
  const lease = now + SYNC_LEASE_MS;
  const state = await env.DB.prepare(
    'UPDATE printed_sync SET lease_until=? WHERE id=1 AND lease_until<? RETURNING watermark',
  )
    .bind(lease, now)
    .first<{ watermark: string }>();
  if (!state) return;
  try {
    const pending = await env.DB.prepare(
      'SELECT id,order_id FROM printed_events WHERE processed=0 ORDER BY created_at LIMIT 20',
    ).all<{ id: string; order_id: string }>();
    for (const event of pending.results) {
      await syncPrintedOrder(env, await fourthwall(env, { path: `/order/${event.order_id}` }));
      await env.DB.prepare('UPDATE printed_events SET processed=1 WHERE id=?').bind(event.id).run();
    }
    const until = new Date(now).toISOString();
    // Overlap the previous window so equal timestamps and delayed writes are rechecked.
    const since = new Date(Math.max(0, Date.parse(state.watermark) - 60_000)).toISOString();
    for (let page = 0; page < MAX_SYNC_PAGES; page++) {
      const query = new URLSearchParams({
        page: String(page),
        size: String(SYNC_PAGE_SIZE),
        'updatedAt[gt]': since,
        'updatedAt[lt]': until,
      });
      const result = z
        .object({ results: z.array(orderSchema), totalPages: z.number().int().nonnegative() })
        .parse(await fourthwall(env, { path: `/order?${query}` }));
      for (const order of result.results) await syncPrintedOrder(env, order);
      if (page + 1 >= result.totalPages) {
        await env.DB.prepare('UPDATE printed_sync SET watermark=? WHERE id=1 AND lease_until=?')
          .bind(until, lease)
          .run();
        return;
      }
    }
    throw new Error('Order sync exceeded its page budget; watermark retained.');
  } finally {
    await env.DB.prepare('UPDATE printed_sync SET lease_until=0 WHERE id=1 AND lease_until=?')
      .bind(lease)
      .run();
  }
}

const printedFiltersSchema = z.object({
  level: z.coerce.number().int().min(0).max(100).optional(),
  zone: z.string().max(100).optional(),
  parcel: z.coerce.number().int().min(1).max(MAX_TOKEN_ID).optional(),
});

export async function listPrinted(db: D1Database, params: URLSearchParams): Promise<PrintedPage> {
  const filters = printedFiltersSchema.parse(Object.fromEntries(params));
  const cursor = params.get('cursor');
  let position = { createdAt: Number.MAX_SAFE_INTEGER, id: '' };
  if (cursor) {
    try {
      if (cursor.length > 256) throw new Error();
      position = z
        .object({
          createdAt: z.number().int().nonnegative(),
          id: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .parse(JSON.parse(atob(cursor)));
    } catch {
      throw new HttpError(400, 'Invalid printed gallery page.');
    }
  }
  // Flatten purchased items before filtering/paging; one order can contain different parcels.
  const source = `FROM printed_orders, json_each(printed_orders.items_json) AS item
    WHERE hidden=0`;
  const matches = `AND (? IS NULL OR json_extract(item.value,'$.level')=?)
    AND (? IS NULL OR json_extract(item.value,'$.zone')=?)
    AND (? IS NULL OR json_extract(item.value,'$.parcelId')=?)`;
  const values = [
    filters.level ?? null,
    filters.level ?? null,
    filters.zone ?? null,
    filters.zone ?? null,
    filters.parcel ?? null,
    filters.parcel ?? null,
  ];
  const { results } = await db
    .prepare(
      `SELECT created_at,item.value AS item_json,json_extract(item.value,'$.id') AS item_id ${source}
    ${matches} AND (created_at<? OR (created_at=? AND json_extract(item.value,'$.id')<?))
    ORDER BY created_at DESC,item_id DESC LIMIT ?`,
    )
    .bind(...values, position.createdAt, position.createdAt, position.id, PAGE_SIZE + 1)
    .all<{ created_at: number; item_json: string; item_id: string }>();
  const count = await db
    .prepare(`SELECT COUNT(*) AS total ${source} ${matches}`)
    .bind(...values)
    .first<{ total: number }>();
  const { results: combinations } = await db
    .prepare(
      `SELECT json_extract(item.value,'$.level') AS level,json_extract(item.value,'$.zone') AS zone,
    COUNT(*) AS count ${source} GROUP BY level,zone ORDER BY level,zone`,
    )
    .all<ParcelFacetCount>();
  const rows = results.slice(0, PAGE_SIZE);
  const last = rows.at(-1);
  return {
    items: rows.map((row) => JSON.parse(row.item_json) as PrintedItem),
    total: count?.total ?? 0,
    filters: {
      levels: [...new Set(combinations.flatMap((row) => (row.level === null ? [] : [row.level])))],
      zones: [
        ...new Set(combinations.flatMap((row) => (row.zone === null ? [] : [row.zone]))),
      ].sort(),
      combinations,
    },
    cursor:
      results.length > PAGE_SIZE && last
        ? btoa(JSON.stringify({ createdAt: last.created_at, id: last.item_id }))
        : null,
  };
}

export async function receiveOrderEvent(request: Request, env: Env) {
  if (!env.FOURTHWALL_WEBHOOK_SECRET)
    throw new HttpError(503, 'Order notifications are not configured.');
  const body = await readBytes(request, 256 * 1024);
  let signature: Uint8Array;
  try {
    signature = Uint8Array.from(
      atob(request.headers.get('X-Fourthwall-Hmac-SHA256') ?? ''),
      (char) => char.charCodeAt(0),
    );
  } catch {
    throw new HttpError(401, 'Invalid notification signature.');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.FOURTHWALL_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  if (!(await crypto.subtle.verify('HMAC', key, signature, body)))
    throw new HttpError(401, 'Invalid notification signature.');
  const event = z
    .object({
      id: z.uuid(),
      type: z.string(),
      testMode: z.boolean(),
      createdAt: timestamp,
      data: z.object({ id: z.uuid() }),
    })
    .parse(JSON.parse(new TextDecoder().decode(body)));
  if (!event.testMode && ['ORDER_PLACED', 'ORDER_UPDATED'].includes(event.type)) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO printed_events(id,order_id,created_at) VALUES(?,?,?)',
    )
      .bind(event.id, event.data.id, Date.parse(event.createdAt))
      .run();
  }
  return Response.json({ received: true });
}
