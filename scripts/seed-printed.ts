import { legacyPrintedDesign } from '../worker/printed-legacy';
import { parseEnv } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { orderSchema, printedItems, type PrintedDesign } from '../worker/printed';

// Read live orders, but write only their public projection to local D1 for UI review.
const secrets = parseEnv(await Bun.file('.dev.vars').text());
if (!secrets.FOURTHWALL_USERNAME || !secrets.FOURTHWALL_PASSWORD)
  throw new Error('Fourthwall credentials are required in .dev.vars.');
async function wrangler(args: string[]) {
  const child = Bun.spawn(['bunx', 'wrangler', 'd1', ...args], { stdout: 'pipe', stderr: 'pipe' });
  const output = await new Response(child.stdout).text();
  if ((await child.exited) !== 0)
    throw new Error('D1 command failed. Check Wrangler access and local migrations.');
  return output;
}
const orders = [];
for (let page = 0; page < 20; page++) {
  const response = await fetch(
    `https://api.fourthwall.com/open-api/v1.0/order?page=${page}&size=50`,
    {
      headers: {
        Authorization: `Basic ${btoa(`${secrets.FOURTHWALL_USERNAME}:${secrets.FOURTHWALL_PASSWORD}`)}`,
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) throw new Error(`Order read failed (${response.status}).`);
  const result = z
    .object({ results: z.array(orderSchema), totalPages: z.number() })
    .parse(await response.json());
  orders.push(...result.results);
  if (page + 1 >= result.totalPages) break;
  if (page === 19) throw new Error('Too many orders for the local seed command.');
}
const productIds = [...new Set(orders.flatMap((order) => order.offers.map((offer) => offer.id)))];
if (!productIds.length) {
  console.log('No orders to import.');
  process.exit(0);
}
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const query = `SELECT product_id,token_id,template_id,color,region,mockups_json FROM designs WHERE product_id IN (${productIds.map(quote).join(',')})`;
const result = JSON.parse(
  await wrangler(['execute', 'DB', '--remote', '--command', query, '--json']),
) as { results: (PrintedDesign & { product_id: string })[] }[];
const designs = new Map(result.flatMap((page) => page.results).map((row) => [row.product_id, row]));
const parcels = new Map<number, { level: number | null; zone: string | null } | null>();
async function findParcel(id: number) {
  if (!Number.isSafeInteger(id)) throw new Error('Invalid parcel ID.');
  if (!parcels.has(id)) {
    const pages = JSON.parse(
      await wrangler([
        'execute',
        'PARCEL_INDEX',
        '--remote',
        '--command',
        `SELECT level,zone FROM parcels WHERE token_id=${id}`,
        '--json',
      ]),
    ) as { results: { level: number | null; zone: string | null }[] }[];
    parcels.set(id, pages.flatMap((page) => page.results)[0] ?? null);
  }
  return parcels.get(id) ?? null;
}
const statements: string[] = [];
let count = 0;
for (const order of orders) {
  const items = await printedItems(
    async (id) =>
      designs.get(id) ??
      (await legacyPrintedDesign(id, async (productId) => {
        const response = await fetch(
          `https://api.fourthwall.com/open-api/v1.0/products/${productId}`,
          {
            headers: {
              Authorization: `Basic ${btoa(`${secrets.FOURTHWALL_USERNAME}:${secrets.FOURTHWALL_PASSWORD}`)}`,
            },
            signal: AbortSignal.timeout(30_000),
          },
        );
        if (!response.ok) throw new Error('Historical product read failed.');
        return response.json();
      })),
    order,
    findParcel,
  );
  count += items.length;
  statements.push(
    `INSERT INTO printed_orders(order_id,feed_id,created_at,updated_at,items_json) VALUES(${quote(order.id)},${quote(crypto.randomUUID())},${Date.parse(order.createdAt)},${Date.parse(order.updatedAt)},${quote(JSON.stringify(items))}) ON CONFLICT(order_id) DO UPDATE SET items_json=excluded.items_json,updated_at=excluded.updated_at;`,
  );
}
const directory = await mkdtemp(join(tmpdir(), 'parcel-printed-'));
try {
  const path = join(directory, 'seed.sql');
  await Bun.write(path, statements.join('\n'));
  await wrangler(['migrations', 'apply', 'DB', '--local']);
  await wrangler(['execute', 'DB', '--local', '--file', path]);
  console.log(`Seeded ${count} purchased pieces into LOCAL D1. No production data changed.`);
} finally {
  await rm(directory, { recursive: true, force: true });
}
