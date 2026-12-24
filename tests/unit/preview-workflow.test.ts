import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import posterTemplate from '../fixtures/poster-template.json';
import { Database } from 'bun:sqlite';
import type { WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import { beginPreview, beginProduct, getDesign, saveDesign } from '../../worker/designs';
import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';
import { uploadBlankPreview } from '../../worker/rendering';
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
let env: Env;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let calls: { path: string; method: string; body: Record<string, unknown> }[];
let starts: string[];
let failProduct: boolean;
let failPreview: boolean;
let failQueue: boolean;
let storedObjects: Map<string, string>;
let commerceSelection = selection;
let commerceImages = images;
const workflowOptions: unknown[] = [];
const step = {
  do: async (_name: string, ...args: unknown[]) => {
    if (args.length === 2) workflowOptions.push(args[0]);
    return (args.at(-1) as () => Promise<unknown>)();
  },
  sleep: async () => undefined,
} as unknown as WorkflowStep;
const event = { payload: { designId: 'design', address: owner } } as WorkflowEvent<ProductParams>;
const request = (body = selection) =>
  new Request('https://example.com', { method: 'POST', body: JSON.stringify(body) });
const input = { id: 'design', address: owner };

beforeEach(async () => {
  sqlite = new Database(':memory:');
  sqlite.exec(await Bun.file(new URL('../../migrations/0001_initial.sql', import.meta.url)).text());
  sqlite.exec(
    await Bun.file(new URL('../../migrations/0002_previews.sql', import.meta.url)).text(),
  );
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
  workflowOptions.length = 0;
  env = {
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
    FOURTHWALL_TEMPLATE_ID: 'template',
    FOURTHWALL_POSTER_TEMPLATE_ID: posterTemplate.productId,
    FOURTHWALL_CHECKOUT_DOMAIN: 'example.fourthwall.com',
    FOURTHWALL_PROFIT_USD: '10',
    ALCHEMY_API_KEY: 'test',
    DB: {
      prepare: (sql: string) => ({
        bind: (...args: (string | number | null)[]) => ({
          first: async () => sqlite.query(sql).get(...args) ?? null,
          run: async () => {
            sqlite.query(sql).run(...args);
            return { success: true };
          },
        }),
      }),
    },
    ARTWORK: {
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
    if (path.endsWith('/media/images'))
      return Response.json({ id: body.width === 100 ? 'blank-image' : 'image' });
    if (path.endsWith('/customizations')) {
      if (failPreview) throw new Error('ambiguous rendering timeout');
      return Response.json({ customizationId: 'customization', images: commerceImages });
    }
    if (path.endsWith('/products')) {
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
  }).toEqual({
    status: 'ready',
    images: 2,
    uploads: 1,
    regions: [{ region: 'back_large', imageId: 'image', placementStrategy: 'FULL_REGION' }],
  });
});
test('checkout cannot skip preview review', async () => {
  await expect(beginProduct(request(), env, input)).rejects.toThrow('review');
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
    retries: workflowOptions.map((o) => (o as { retries: { limit: number } }).retries.limit),
  }).toEqual({ status: 'review', checkout: null, calls: 1, retries: [0, 0] });
});
test('ambiguous product creation cannot be retried by another checkout request', async () => {
  await renderPreview();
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
    await beginPreview(request(commerceSelection), env, input);
    await new PreviewWorkflow({} as ExecutionContext, env).run(event, step);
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
      sizes: [[size], [size]],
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
  await uploadBlankPreview(env);
  await uploadBlankPreview(env);
  expect(calls.filter((call) => call.path.endsWith('/media/images'))).toHaveLength(1);
});
