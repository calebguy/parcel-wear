import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import posterTemplate from '../fixtures/poster-template.json';
import { Database } from 'bun:sqlite';
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import { beginPreview, beginProduct, getDesign, saveDesign } from '../../worker/designs';
import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';
import { uploadBlankPreview } from '../../worker/rendering';
import { FourthwallScheduler } from '../../worker/fourthwall-scheduler';
import { migrateTestDatabase, testDatabase } from '../helpers/database';
import type { ProductParams } from '../../worker/product-workflow';

mock.module('cloudflare:workers', () => ({
  WorkflowEntrypoint: class {
    env: Env;
    constructor(_ctx: unknown, env: Env) {
      this.env = env;
    }
  },
}));
const { PreviewWorkflow } = await import('../../worker/preview-workflow');
const { ProductWorkflow } = await import('../../worker/product-workflow');
const owner = '0x0000000000000000000000000000000000000001';
const selection = { color: 'Black', size: 'M', region: 'back_large' };
const images = [
  { url: 'https://example.com/back.png', color: 'Black', region: 'back_large', style: 'flat' },
  { url: 'https://example.com/detail.png', color: 'Black', region: 'back_large', style: 'detail' },
];
const template = {
  productId: 'template',
  name: 'Test tee',
  supportsBackendRendering: true,
  productionMethod: 'DTG',
  colorVariants: [
    {
      available: true,
      color: { name: 'Black', hex: '#000000' },
      sizeVariants: [{ size: 'M', available: true }],
    },
  ],
  customizableAreas: ['front_large', 'back_large'].map((regionId) => ({
    regionId,
    available: true,
    supportsBackendRendering: true,
    dimensions: { pixelsWidth: 2250, pixelsHeight: 2700 },
  })),
};
let sqlite: Database;
let now: number;
let clock: ReturnType<typeof spyOn<typeof Date, 'now'>>;
let env: Env;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let calls: { path: string; method: string; body: Record<string, unknown> }[];
let starts: string[];
let failProduct: boolean;
let failPreview: boolean;
let failQueue: boolean;
let limitedPath: string | null;
let remainingRateLimits: number;
let retryAfter: string;
let productDurationMs: number;
let storedObjects: Map<string, string>;
let commerceSelection = selection;
let commerceImages = images;
const workflowOptions: unknown[] = [];
const step = {
  do: async (_name: string, ...args: unknown[]) => {
    if (args.length === 2) workflowOptions.push(args[0]);
    return (args.at(-1) as () => Promise<unknown>)();
  },
  sleepUntil: async (_name: string, timestamp: number) => {
    now = Math.max(now, timestamp);
  },
} as unknown as WorkflowStep;
const event = { payload: { designId: 'design', address: owner } } as WorkflowEvent<ProductParams>;
const request = (body = selection) =>
  new Request('https://example.com', { method: 'POST', body: JSON.stringify(body) });
const input = { id: 'design', address: owner };

beforeEach(async () => {
  sqlite = new Database(':memory:');
  await migrateTestDatabase(sqlite);
  now = Date.now();
  clock = spyOn(Date, 'now').mockImplementation(() => now);
  sqlite
    .query(
      "INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,template_id,region) VALUES('design',?,1674,'artwork',2250,2700,'2026-01-01',1,'template','back_large')",
    )
    .run(owner);
  commerceSelection = selection;
  commerceImages = images;
  calls = [];
  storedObjects = new Map();
  starts = [];
  failProduct = false;
  failPreview = false;
  failQueue = false;
  limitedPath = null;
  remainingRateLimits = 0;
  retryAfter = '45';
  productDurationMs = 0;
  workflowOptions.length = 0;
  env = {
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
    FOURTHWALL_TEMPLATE_ID: 'template',
    FOURTHWALL_POSTER_TEMPLATE_ID: posterTemplate.productId,
    FOURTHWALL_CHECKOUT_DOMAIN: 'example.fourthwall.com',
    FOURTHWALL_PROFIT_USD: '3.50',
    ALCHEMY_API_KEY: 'test',
    DB: testDatabase(sqlite),
    ARTWORK: {
      head: async () => ({ size: 33 }),
      get: async (key: string) => {
        if (!key.startsWith('system/')) return { size: 33, body: new Uint8Array(33) };
        const value = storedObjects.get(key);
        return value ? { json: async () => JSON.parse(value) } : null;
      },
      put: async (key: string, value: unknown) => {
        if (typeof value === 'string') storedObjects.set(key, value);
      },
      delete: async () => undefined,
    },
    PREVIEWS: {
      create: async () => {
        starts.push('preview');
        if (failQueue) throw new Error('ambiguous enqueue');
      },
    },
    PRODUCTS: {
      create: async () => {
        starts.push('product');
        if (failQueue) throw new Error('ambiguous enqueue');
      },
    },
  } as unknown as Env;
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    const path = new URL(String(url)).pathname;
    const body = typeof options?.body === 'string' ? JSON.parse(options.body) : {};
    if (String(url).includes('alchemy.com'))
      return Response.json({
        jsonrpc: '2.0',
        id: body.id,
        result: `0x${owner.slice(2).padStart(64, '0')}`,
      });
    calls.push({ path, method: options?.method ?? 'GET', body });
    if (limitedPath && path.endsWith(limitedPath) && remainingRateLimits-- > 0) {
      return new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } });
    }
    if (path.endsWith('/product-templates/' + posterTemplate.productId))
      return Response.json(posterTemplate);
    if (path.includes('/product-templates/'))
      return Response.json({ ...template, productId: env.FOURTHWALL_TEMPLATE_ID });
    if (path.endsWith('/media/upload-url'))
      return Response.json({
        uploadUrl: 'https://storage.googleapis.com/upload',
        fileUrl: 'https://example.com/print.png',
      });
    if (path === '/upload') return new Response(null, { status: 200 });
    if (path.endsWith('/media/images')) {
      const imageCount = calls.filter(
        (call) => call.path.endsWith('/media/images') && call.body.width !== 100,
      ).length;
      return Response.json({
        id: body.width === 100 ? 'blank-image' : imageCount === 1 ? 'image' : `image-${imageCount}`,
      });
    }
    if (path.endsWith('/customizations')) {
      if (failPreview) throw new Error('ambiguous rendering timeout');
      return Response.json({ customizationId: 'customization', images: commerceImages });
    }
    if (path.endsWith('/products')) {
      now += productDurationMs;
      if (failProduct) throw new Error('ambiguous product timeout');
      return Response.json({ productId: 'product', images: commerceImages });
    }
    if (path.endsWith('/products/product'))
      return Response.json({
        images: commerceImages,
        variants: [
          {
            id: 'variant',
            attributes: {
              color: { name: commerceSelection.color },
              size: { name: commerceSelection.size },
            },
            images: commerceImages,
          },
        ],
      });
    throw new Error(`Unexpected request: ${path}`);
  });
});
afterEach(() => {
  fetchSpy.mockRestore();
  clock.mockRestore();
  sqlite.close();
});
async function renderPreview() {
  await beginPreview(request(), env, input);
  await new PreviewWorkflow({} as ExecutionContext, env).run(event, step);
}

test('preview renders the selected back without creating a product', async () => {
  await renderPreview();
  const design = await getDesign(env, input);
  expect({
    status: design.status,
    images: design.mockups.length,
    products: calls.filter((c) => c.path.endsWith('/products')).length,
    request: calls.find((c) => c.path.endsWith('/customizations'))?.body,
  }).toEqual({
    status: 'preview_ready',
    images: 2,
    products: 0,
    request: {
      productTemplateId: 'template',
      regions: [{ region: 'back_large', imageId: 'image', placementStrategy: 'FULL_REGION' }],
      colors: ['Black'],
      sizes: ['M'],
    },
  });
});
test('reviewed checkout reuses the uploaded artwork and retains every image', async () => {
  await renderPreview();
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  const design = await getDesign(env, input);
  expect({
    status: design.status,
    images: design.mockups.length,
    uploads: calls.filter((c) => c.path.endsWith('/media/upload-url')).length,
    regions: calls.find((c) => c.path.endsWith('/products'))?.body.regions,
    profit: calls.find((c) => c.path.endsWith('/products'))?.body.profitMargin,
  }).toEqual({
    status: 'ready',
    images: 2,
    uploads: 1,
    regions: [{ region: 'back_large', imageId: 'image', placementStrategy: 'FULL_REGION' }],
    profit: 3.5,
  });
});
test('checkout creates a validated product directly from saved artwork without customization', async () => {
  await Promise.all([beginProduct(request(), env, input), beginProduct(request(), env, input)]);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  const design = await getDesign(env, input);
  expect({
    status: design.status,
    selection: { color: design.color, size: design.size, region: design.region },
    image: design.image_id,
    checkout: Boolean(design.checkout_url),
    images: design.mockups.length,
    starts,
    customizations: calls.filter((call) => call.path.endsWith('/customizations')).length,
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
  }).toEqual({
    status: 'ready',
    selection,
    image: 'image',
    checkout: true,
    images: 2,
    starts: ['product'],
    customizations: 0,
    uploads: 1,
    products: 1,
  });
});
test('direct checkout does not release a link without production mockups', async () => {
  commerceImages = [];
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  await beginProduct(request(), env, input);
  const design = await getDesign(env, input);
  expect({ status: design.status, checkout: design.checkout_url, starts }).toEqual({
    status: 'review',
    checkout: null,
    starts: ['product'],
  });
});
test('direct checkout rejects a different side before queuing a product', async () => {
  await expect(
    beginProduct(request({ ...selection, region: 'front_large' }), env, input),
  ).rejects.toThrow('selection changed');
  expect(starts).toEqual([]);
});
test('direct checkout rejects a different saved size', async () => {
  sqlite.query("UPDATE designs SET size='L'").run();
  await expect(beginProduct(request(), env, input)).rejects.toThrow('selection changed');
});
test('direct checkout rejects an unavailable color', async () => {
  await expect(
    beginProduct(request({ ...selection, color: 'Unknown' }), env, input),
  ).rejects.toThrow('no longer available');
});
test('direct checkout reuses registered media after the product queue expires', async () => {
  sqlite.query("UPDATE fourthwall_limits SET next_at=? WHERE bucket='render'").run(now + 600_000);
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  const expired = await getDesign(env, input);
  sqlite.query("UPDATE fourthwall_limits SET next_at=0 WHERE bucket='render'").run();
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  expect({
    expired: expired.status,
    status: (await getDesign(env, input)).status,
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
    starts,
  }).toEqual({
    expired: 'checkout_busy',
    status: 'ready',
    uploads: 1,
    starts: ['product', 'product'],
  });
});
test('an ambiguous direct checkout enqueue is not started twice', async () => {
  failQueue = true;
  await expect(beginProduct(request(), env, input)).rejects.toThrow('status check');
  await beginProduct(request(), env, input);
  expect(starts).toEqual(['product']);
});
test('checkout rejects changes to the reviewed side', async () => {
  await renderPreview();
  await expect(
    beginProduct(request({ ...selection, region: 'front_large' }), env, input),
  ).rejects.toThrow('selection changed');
});
test('repeated preview requests start one workflow', async () => {
  await Promise.all([beginPreview(request(), env, input), beginPreview(request(), env, input)]);
  expect(starts).toEqual(['preview']);
});
test('repeated checkout requests start one product workflow', async () => {
  await renderPreview();
  await Promise.all([beginProduct(request(), env, input), beginProduct(request(), env, input)]);
  expect(starts.filter((s) => s === 'product')).toHaveLength(1);
});
test('ambiguous enqueue is not automatically repeated', async () => {
  failQueue = true;
  await expect(beginPreview(request(), env, input)).rejects.toThrow('status check');
  await beginPreview(request(), env, input);
  expect(starts).toEqual(['preview']);
});
test('render timeout goes to review without checkout or automatic retry', async () => {
  failPreview = true;
  await renderPreview();
  const design = await getDesign(env, input);
  expect({
    status: design.status,
    checkout: design.checkout_url,
    calls: calls.filter((c) => c.path.endsWith('/customizations')).length,
    retriesDisabled: workflowOptions.every(
      (o) => (o as { retries: { limit: number } }).retries.limit === 0,
    ),
  }).toEqual({ status: 'review', checkout: null, calls: 1, retriesDisabled: true });
});
test('ambiguous product creation cannot be retried by another checkout request', async () => {
  await beginProduct(request(), env, input);
  failProduct = true;
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  await beginProduct(request(), env, input);
  expect({
    status: (await getDesign(env, input)).status,
    calls: calls.filter((c) => c.path.endsWith('/products')).length,
    starts: starts.filter((s) => s === 'product').length,
  }).toEqual({ status: 'review', calls: 1, starts: 1 });
});

function selectPoster() {
  sqlite
    .query(
      "UPDATE designs SET template_id=?,region='default',width=1500,height=2100 WHERE id='design'",
    )
    .run(posterTemplate.productId);
  commerceSelection = { color: 'Printed', size: '5" x 7"', region: 'default' };
  commerceImages = [
    { url: 'https://example.com/poster.png', color: 'Printed', region: 'default', style: 'flat' },
  ];
}
test('poster preview and checkout retain the saved poster template and uploaded image', async () => {
  selectPoster();
  await beginPreview(request(commerceSelection), env, input);
  await new PreviewWorkflow({} as ExecutionContext, env).run(event, step);
  await beginProduct(request(commerceSelection), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  const design = await getDesign(env, input);
  const renders = calls.filter(
    (call) => call.path.endsWith('/customizations') || call.path.endsWith('/products'),
  );
  expect({
    status: design.status,
    kind: design.product_kind,
    templates: renders.map((call) => call.body.productTemplateId),
    regions: renders.map((call) => call.body.regions),
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
  }).toEqual({
    status: 'ready',
    kind: 'poster',
    templates: [posterTemplate.productId, posterTemplate.productId],
    regions: Array(2).fill([
      { region: 'default', imageId: 'image', placementStrategy: 'FULL_REGION' },
    ]),
    uploads: 1,
  });
});
test('a poster cannot render a size without verified dimensions', async () => {
  selectPoster();
  await expect(
    beginPreview(request({ ...commerceSelection, size: '24" x 36"' }), env, input),
  ).rejects.toThrow('no longer available');
});
test('a saved poster cannot be routed to the shirt template after configuration changes', async () => {
  selectPoster();
  const changedEnv = {
    ...env,
    FOURTHWALL_POSTER_TEMPLATE_ID: 'different-poster',
  } as unknown as Env;
  await expect(beginPreview(request(commerceSelection), changedEnv, input)).rejects.toThrow(
    'not available in this store',
  );
});

function posterUpload(id: string, width = 1500) {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set(new TextEncoder().encode('IHDR'), 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, 2100);
  return new Request('https://example.com/api/designs', {
    method: 'POST',
    body: bytes,
    headers: {
      'x-token-id': '1674',
      'x-design-id': id,
      'x-captured-at': '2026-12-24T00:00:00Z',
      'x-template-id': posterTemplate.productId,
      'x-region-id': 'default',
      'x-print-size': '5" x 7"',
      'x-placement': JSON.stringify({ scale: 0.9, x: 0.5, y: 0.5 }),
    },
  });
}
test('poster uploads persist their own template and immutable print snapshot', async () => {
  const id = crypto.randomUUID();
  await saveDesign(posterUpload(id), env, owner);
  const original = await getDesign(env, { id, address: owner });
  await saveDesign(posterUpload(id, 2400), env, owner);
  const restored = await getDesign(env, { id, address: owner });
  expect({
    template: restored.template_id,
    kind: restored.product_kind,
    region: restored.region,
    width: restored.width,
    imageUnchanged: original.artwork_key === restored.artwork_key,
  }).toEqual({
    template: posterTemplate.productId,
    kind: 'poster',
    region: 'default',
    width: 1500,
    imageUnchanged: true,
  });
});
test('poster uploads reject dimensions from a different paper size', async () => {
  await expect(saveDesign(posterUpload(crypto.randomUUID(), 2400), env, owner)).rejects.toThrow(
    'dimensions do not match',
  );
});

for (const [size, width, height] of [
  ['12" x 18"', 3600, 5400],
  ['18" x 24"', 5400, 7200],
] as const) {
  test(`large poster ${size} keeps its size and print geometry through checkout`, async () => {
    selectPoster();
    commerceSelection = { ...commerceSelection, size };
    sqlite
      .query("UPDATE designs SET width=?,height=?,size=? WHERE id='design'")
      .run(width, height, size);
    await beginProduct(request(commerceSelection), env, input);
    await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
    expect({
      status: (await getDesign(env, input)).status,
      image: calls.find((call) => call.path.endsWith('/media/images'))?.body,
      sizes: calls
        .filter((call) => call.path.endsWith('/customizations') || call.path.endsWith('/products'))
        .map((call) => call.body.sizes),
    }).toEqual({
      status: 'ready',
      image: { fileUrl: 'https://example.com/print.png', width, height },
      sizes: [[size]],
    });
  });
}
test('cannot reuse a saved poster for a different size', async () => {
  selectPoster();
  sqlite.query("UPDATE designs SET size=? WHERE id='design'").run('5" x 7"');
  await expect(
    beginPreview(request({ ...commerceSelection, size: '18" x 24"' }), env, input),
  ).rejects.toThrow('different size');
});
test('legacy small saved posters cannot be silently enlarged by a preview request', async () => {
  selectPoster();
  await expect(
    beginPreview(request({ ...commerceSelection, size: '12" x 18"' }), env, input),
  ).rejects.toThrow('current product template');
});

for (const side of ['front_large', 'back_large']) {
  test(`Comfort Colors ${side} preview includes a blank opposite side without adding a print`, async () => {
    env.FOURTHWALL_TEMPLATE_ID = COMFORT_COLORS_TEMPLATE_ID;
    sqlite
      .query("UPDATE designs SET template_id=?,region=? WHERE id='design'")
      .run(COMFORT_COLORS_TEMPLATE_ID, side);
    const selected = { ...selection, region: side };
    await beginPreview(request(selected), env, input);
    await new PreviewWorkflow({} as ExecutionContext, env).run(event, step);
    await beginProduct(request(selected), env, input);
    await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
    expect({
      previewRegions: calls.find((call) => call.path.endsWith('/customizations'))?.body.regions,
      productRegions: calls.find((call) => call.path.endsWith('/products'))?.body.regions,
      status: (await getDesign(env, input)).status,
    }).toEqual({
      previewRegions: [
        { region: side, imageId: 'image', placementStrategy: 'FULL_REGION' },
        {
          region: side === 'front_large' ? 'back_large' : 'front_large',
          imageId: 'blank-image',
          placementStrategy: 'FULL_REGION',
        },
      ],
      productRegions: [{ region: side, imageId: 'image', placementStrategy: 'FULL_REGION' }],
      status: 'ready',
    });
  });
}
test('reuses registered blank preview media across designs', async () => {
  sqlite.query("UPDATE designs SET workflow_id='blank-test',status='preview_queued'").run();
  const scheduler = new FourthwallScheduler(env, step, {
    designId: 'design',
    runId: 'blank-test',
    phase: 'preview',
    deadline: now + 300_000,
  });
  await uploadBlankPreview(env, scheduler);
  await uploadBlankPreview(env, scheduler);
  expect(calls.filter((call) => call.path.endsWith('/media/images'))).toHaveLength(1);
});

for (const path of ['/media/upload-url', '/media/images', '/customizations']) {
  test(`preview recovers automatically from an explicit 429 at ${path}`, async () => {
    limitedPath = path;
    remainingRateLimits = 1;
    const start = now;
    await renderPreview();
    expect({
      status: (await getDesign(env, input)).status,
      attempts: calls.filter((call) => call.path.endsWith(path)).length,
      waited: now - start >= 45_000,
      starts,
    }).toEqual({ status: 'preview_ready', attempts: 2, waited: true, starts: ['preview'] });
  });
}
test('an explicit product 429 retries the same design and completes checkout', async () => {
  limitedPath = '/products';
  remainingRateLimits = 1;
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  expect({
    status: (await getDesign(env, input)).status,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
    starts,
  }).toEqual({ status: 'ready', products: 2, starts: ['product'] });
});
test('a queue timeout can retry the same saved preview without another upload', async () => {
  sqlite.query("UPDATE fourthwall_limits SET next_at=? WHERE bucket='render'").run(now + 600_000);
  await renderPreview();
  const expired = await getDesign(env, input);
  sqlite.query("UPDATE fourthwall_limits SET next_at=0 WHERE bucket='render'").run();
  await Promise.all([beginPreview(request(), env, input), beginPreview(request(), env, input)]);
  const retry = await getDesign(env, input);
  await new PreviewWorkflow({} as ExecutionContext, env).run(event, step);
  expect({
    expired: expired.status,
    saved: retry.id === expired.id,
    newRun: retry.workflow_id !== expired.workflow_id,
    status: (await getDesign(env, input)).status,
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
    starts,
  }).toEqual({
    expired: 'preview_busy',
    saved: true,
    newRun: true,
    status: 'preview_ready',
    uploads: 1,
    starts: ['preview', 'preview'],
  });
});
test('repeated product 429s allow an explicit retry without changing the design', async () => {
  limitedPath = '/products';
  remainingRateLimits = 100;
  retryAfter = '600';
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  const expired = await getDesign(env, input);
  remainingRateLimits = 0;
  now += 600_000;
  await Promise.all([beginProduct(request(), env, input), beginProduct(request(), env, input)]);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  expect({
    expired: expired.status,
    productBeforeRetry: expired.product_id,
    status: (await getDesign(env, input)).status,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
    starts,
  }).toEqual({
    expired: 'checkout_busy',
    productBeforeRetry: null,
    status: 'ready',
    products: 2,
    starts: ['product', 'product'],
  });
});
test('an accepted product is never made retryable when fetching its details stays rate limited', async () => {
  limitedPath = '/products/product';
  remainingRateLimits = 100;
  retryAfter = '600';
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  await beginProduct(request(), env, input);
  const design = await getDesign(env, input);
  expect({
    status: design.status,
    product: design.product_id,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
    starts,
  }).toEqual({ status: 'review', product: 'product', products: 1, starts: ['product'] });
});
test('a workflow that never starts becomes retryable after its queue deadline', async () => {
  failQueue = true;
  await expect(beginPreview(request(), env, input)).rejects.toThrow('status check');
  now += 300_000;
  expect((await getDesign(env, input)).status).toBe('preview_busy');
});
test('queue expiry never makes an in-flight request retryable', async () => {
  await beginPreview(request(), env, input);
  const design = await getDesign(env, input);
  sqlite
    .query(
      "INSERT INTO fourthwall_queue(id,design_id,run_id,bucket,priority,queued_at,deadline,state) VALUES('inflight','design',?,'upload',0,?,?,'running')",
    )
    .run(design.workflow_id, now, now + 300_000);
  now += 300_000;
  expect((await getDesign(env, input)).status).toBe('preview_queued');
});

test('a product accepted near the queue deadline can still finish checkout', async () => {
  sqlite.query("UPDATE fourthwall_limits SET next_at=? WHERE bucket='render'").run(now + 270_000);
  productDurationMs = 60_000;
  await beginProduct(request(), env, input);
  await new ProductWorkflow({} as ExecutionContext, env).run(event, step);
  expect((await getDesign(env, input)).status).toBe('ready');
});

test('a guest can render a preview without ownership or product creation', async () => {
  sqlite.query("UPDATE designs SET address='guest:test' WHERE id='design'").run();
  const guestInput = { id: 'design', address: 'guest:test' };
  await beginPreview(request(), env, guestInput);
  await new PreviewWorkflow({} as ExecutionContext, env).run(
    { payload: { designId: 'design', address: 'guest:test' } } as WorkflowEvent<ProductParams>,
    step,
  );
  expect({
    status: (await getDesign(env, guestInput)).status,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
  }).toEqual({ status: 'preview_ready', products: 0 });
});

for (const buyer of ['guest:buyer', '0x0000000000000000000000000000000000000002']) {
  test(`a ${buyer.startsWith('guest:') ? 'guest' : 'non-owner'} can prepare checkout without an ownership RPC`, async () => {
    sqlite.query('UPDATE designs SET address=?').run(buyer);
    const buyerInput = { id: 'design', address: buyer };
    const buyerEvent = {
      payload: { designId: 'design', address: buyer },
    } as WorkflowEvent<ProductParams>;
    await beginProduct(request(), env, buyerInput);
    await new ProductWorkflow({} as ExecutionContext, env).run(buyerEvent, step);
    expect((await getDesign(env, buyerInput)).status).toBe('ready');
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes('alchemy.com'))).toBe(false);
  });
}

const frontPrint = { region: 'front_large', placement: { scale: 0.4, x: 0.2, y: 0.1 } };
const backPrint = { region: 'back_large', placement: { scale: 0.8, x: 0.7, y: 0.6 } };
function twoSidedUpload(input: {
  id: string;
  selections?: { region: string; placement: { scale: number; x: number; y: number } }[];
  backWidth?: number;
  omitBack?: boolean;
}) {
  const form = new FormData();
  form.set('prints', JSON.stringify(input.selections ?? [frontPrint, backPrint]));
  for (let index = 0; index < (input.omitBack ? 1 : 2); index++) {
    const bytes = new Uint8Array(33);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    bytes.set(new TextEncoder().encode('IHDR'), 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, index === 1 ? (input.backWidth ?? 2250) : 2250);
    view.setUint32(20, 2700);
    form.set(`print-${index}`, new Blob([bytes], { type: 'image/png' }), `print-${index}.png`);
  }
  return new Request('https://example.com/api/designs', {
    method: 'POST',
    body: form,
    headers: {
      'x-token-id': '1674',
      'x-design-id': input.id,
      'x-captured-at': '2026-12-28T00:00:00Z',
      'x-template-id': env.FOURTHWALL_TEMPLATE_ID,
      'x-region-id': frontPrint.region,
      'x-print-size': 'M',
      'x-placement': JSON.stringify(frontPrint.placement),
    },
  });
}

test('two-sided uploads save an immutable pair with independent placement and artwork keys', async () => {
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const first = await getDesign(env, { id, address: owner });
  await saveDesign(twoSidedUpload({ id, backWidth: 100 }), env, owner);
  const restored = await getDesign(env, { id, address: owner });
  expect({
    prints: restored.prints.map(({ region, placement, width, height }) => ({
      region,
      placement,
      width,
      height,
    })),
    distinctFiles: new Set(restored.prints.map((print) => print.artwork_key)).size,
    unchanged: restored.prints_json === first.prints_json,
  }).toEqual({
    prints: [frontPrint, backPrint].map((print) => ({ ...print, width: 2250, height: 2700 })),
    distinctFiles: 2,
    unchanged: true,
  });
});

for (const invalid of [
  { selections: [], message: 'Too small' },
  { selections: [frontPrint, frontPrint], message: 'only one print' },
  { selections: [frontPrint, { ...backPrint, region: 'sleeve_left' }], message: 'side' },
  { backWidth: 100, message: 'dimensions do not match' },
  { omitBack: true, message: 'Unexpected print files' },
]) {
  test(`rejects invalid two-sided upload: ${invalid.message}`, async () => {
    await expect(
      saveDesign(twoSidedUpload({ id: crypto.randomUUID(), ...invalid }), env, owner),
    ).rejects.toThrow(invalid.message);
  });
}

test('both sides create exactly one hidden product, retaining the selected size and one margin', async () => {
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const identity = { id, address: owner };
  const selected = { ...selection, region: 'front_large' };
  await Promise.all([
    beginProduct(request(selected), env, identity),
    beginProduct(request(selected), env, identity),
  ]);
  await new ProductWorkflow({} as ExecutionContext, env).run(
    { payload: { designId: id, address: owner } } as WorkflowEvent<ProductParams>,
    step,
  );
  const design = await getDesign(env, identity);
  const products = calls.filter((call) => call.path.endsWith('/products'));
  expect({
    starts,
    status: design.status,
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
    products: products.map((call) => call.body),
    mediaSaved: design.prints.every((print) => print.image_id),
    previews: calls.filter((call) => call.path.endsWith('/customizations')).length,
  }).toEqual({
    starts: ['product'],
    status: 'ready',
    uploads: 2,
    mediaSaved: true,
    previews: 0,
    products: [
      {
        type: 'design',
        productTemplateId: 'template',
        name: `Terraform 1674 · ${id.slice(0, 8)}`,
        regions: [
          { region: 'front_large', imageId: 'image', placementStrategy: 'FULL_REGION' },
          { region: 'back_large', imageId: 'image-2', placementStrategy: 'FULL_REGION' },
        ],
        colors: ['Black'],
        sizes: ['M'],
        profitMargin: 3.5,
        publishOnCreate: false,
      },
    ],
  });
});

test('two-sided checkout validates the second print before queuing', async () => {
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const identity = { id, address: owner };
  const saved = await getDesign(env, identity);
  saved.prints[1].width = 100;
  sqlite.query('UPDATE designs SET prints_json=? WHERE id=?').run(JSON.stringify(saved.prints), id);
  await expect(
    beginProduct(request({ ...selection, region: 'front_large' }), env, identity),
  ).rejects.toThrow('dimensions do not match');
  expect(starts).toEqual([]);
});

test('two-sided ambiguous product creation stays in review without recreating the product', async () => {
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const identity = { id, address: owner };
  const selected = { ...selection, region: 'front_large' };
  failProduct = true;
  await beginProduct(request(selected), env, identity);
  await new ProductWorkflow({} as ExecutionContext, env).run(
    { payload: { designId: id, address: owner } } as WorkflowEvent<ProductParams>,
    step,
  );
  await beginProduct(request(selected), env, identity);
  expect({
    status: (await getDesign(env, identity)).status,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
    starts,
  }).toEqual({ status: 'review', products: 1, starts: ['product'] });
});

test('two-sided previews render both artworks without uploading a blank opposite side', async () => {
  env.FOURTHWALL_TEMPLATE_ID = COMFORT_COLORS_TEMPLATE_ID;
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const identity = { id, address: owner };
  await beginPreview(request({ ...selection, region: 'front_large' }), env, identity);
  await new PreviewWorkflow({} as ExecutionContext, env).run(
    { payload: { designId: id, address: owner } } as WorkflowEvent<ProductParams>,
    step,
  );
  expect(calls.find((call) => call.path.endsWith('/customizations'))?.body.regions).toEqual([
    { region: 'front_large', imageId: 'image', placementStrategy: 'FULL_REGION' },
    { region: 'back_large', imageId: 'image-2', placementStrategy: 'FULL_REGION' },
  ]);
});

test('malformed multipart print uploads return a client error', async () => {
  const valid = twoSidedUpload({ id: crypto.randomUUID() });
  const headers = new Headers(valid.headers);
  headers.set('content-type', 'multipart/form-data');
  await expect(
    saveDesign(new Request(valid.url, { method: 'POST', headers, body: 'broken' }), env, owner),
  ).rejects.toMatchObject({ status: 400 });
});

test('concurrent two-sided saves preserve a single immutable print pair', async () => {
  const id = crypto.randomUUID();
  await Promise.all([
    saveDesign(twoSidedUpload({ id }), env, owner),
    saveDesign(twoSidedUpload({ id }), env, owner),
  ]);
  const saved = await getDesign(env, { id, address: owner });
  expect({
    rows: sqlite.query('SELECT COUNT(*) AS count FROM designs WHERE id=?').get(id),
    prints: saved.prints.length,
    primary: saved.prints[0].artwork_key === saved.artwork_key,
  }).toEqual({ rows: { count: 1 }, prints: 2, primary: true });
});

test('a safe two-sided retry reuses registered media for each side', async () => {
  const id = crypto.randomUUID();
  await saveDesign(twoSidedUpload({ id }), env, owner);
  const identity = { id, address: owner };
  const selected = { ...selection, region: 'front_large' };
  const workflowEvent = {
    payload: { designId: id, address: owner },
  } as WorkflowEvent<ProductParams>;
  limitedPath = '/products';
  remainingRateLimits = 1;
  retryAfter = '400';
  await beginProduct(request(selected), env, identity);
  await new ProductWorkflow({} as ExecutionContext, env).run(workflowEvent, step);
  expect((await getDesign(env, identity)).status).toBe('checkout_busy');
  limitedPath = null;
  await beginProduct(request(selected), env, identity);
  await new ProductWorkflow({} as ExecutionContext, env).run(workflowEvent, step);
  expect({
    status: (await getDesign(env, identity)).status,
    uploads: calls.filter((call) => call.path.endsWith('/media/upload-url')).length,
    products: calls.filter((call) => call.path.endsWith('/products')).length,
  }).toEqual({ status: 'ready', uploads: 2, products: 2 });
});
