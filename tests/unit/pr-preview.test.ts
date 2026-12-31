import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import preview, {
  isPreviewMode,
  publicResource,
  type PreviewBindings,
} from '../../worker/pr-preview';
import { testDatabase } from '../helpers/database';

describe('PR preview public API boundary', () => {
  test('allows only public paths and approved query parameters', () => {
    const resource = publicResource(
      new URL('https://pr.example/api/explore?zone=Tide&cursor=index%3A120&token=private'),
    );
    expect(resource.url.href).toBe(
      'https://parcelwear.com/api/explore?cursor=index%3A120&zone=Tide',
    );
    for (const path of [
      '/api/designs',
      '/api/auth/verify',
      '/api/parcels',
      '/api/parcel-media/private.png',
    ])
      expect(() => publicResource(new URL(path, 'https://pr.example'))).toThrow();
  });

  test('disables writes before touching storage or production', async () => {
    for (const path of ['/api/designs', '/api/preview-session', '/api/designs/anything/product']) {
      const response = await preview.fetch(
        new Request(`https://pr.example${path}`, { method: 'POST' }),
        {} as PreviewBindings,
      );
      expect(response.status).toBe(403);
    }
    const config = await preview.fetch(
      new Request('https://pr.example/api/config'),
      {} as PreviewBindings,
    );
    expect(await config.json()).toEqual({
      preview: true,
      ordering: false,
      gallery: true,
      posters: true,
    });
  });

  test('uses isolated rate limits and caches only successful public responses without forwarding credentials', async () => {
    const db = new Database(':memory:');
    db.exec(readFileSync('preview/migrations/0001_preview.sql', 'utf8'));
    const originalFetch = globalThis.fetch;
    let calls = 0;
    let cached:
      | {
          body: Uint8Array;
          customMetadata: { expires: string };
          httpMetadata: { contentType: string };
        }
      | undefined;
    const env = {
      DB: testDatabase(db),
      ARTWORK: {
        get: async () => cached ?? null,
        put: async (
          _key: string,
          body: Uint8Array,
          options: Omit<NonNullable<typeof cached>, 'body'>,
        ) => {
          cached = { body, ...options };
        },
      },
    } as unknown as PreviewBindings;
    globalThis.fetch = (async (url: URL, init: RequestInit) => {
      calls++;
      expect(url.origin).toBe('https://parcelwear.com');
      expect(init.method).toBe('GET');
      expect(new Headers(init.headers).has('cookie')).toBe(false);
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      return Response.json({ parcels: [] }, { headers: { 'set-cookie': 'private=upstream' } });
    }) as typeof fetch;
    try {
      for (let i = 0; i < 2; i++) {
        const response = await preview.fetch(
          new Request('https://pr.example/api/explore', {
            headers: { cookie: 'private=browser', authorization: 'Bearer private' },
          }),
          env,
        );
        expect(await response.json()).toEqual({ parcels: [] });
        expect(response.headers.has('set-cookie')).toBe(false);
      }
      expect(calls).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });
});

test('native previews bind only isolated storage and disable commerce', () => {
  const config = Bun.JSONC.parse(readFileSync('wrangler.jsonc', 'utf8'));
  expect(isPreviewMode(config.vars.APP_MODE)).toBe(false);
  expect(isPreviewMode(config.previews.vars.APP_MODE)).toBe(true);
  expect(config.previews.vars.FOURTHWALL_TEMPLATE_ID).toBe('');
  expect(config.previews.vars.FOURTHWALL_CHECKOUT_DOMAIN).toBe('');
  expect(
    config.previews.d1_databases.map((binding: { binding: string }) => binding.binding),
  ).toEqual(['DB']);
  expect(config.previews.d1_databases[0].database_id).not.toBe(
    config.d1_databases.find((binding: { binding: string }) => binding.binding === 'DB')
      .database_id,
  );
  expect(config.previews.r2_buckets.map((binding: { binding: string }) => binding.binding)).toEqual(
    ['ARTWORK'],
  );
  expect(config.previews.r2_buckets[0].bucket_name).not.toBe(
    config.r2_buckets.find((binding: { binding: string }) => binding.binding === 'ARTWORK')
      .bucket_name,
  );
  expect(config.previews.workflows).toBeUndefined();
  expect(config.previews.services).toBeUndefined();
});

test('printed preview forwards search filters without forwarding private query parameters', () => {
  const resource = publicResource(
    new URL(
      'https://pr.example/api/printed?zone=arc&level=8&parcel=1674&cursor=next&order_id=private',
    ),
  );
  expect(resource.url.href).toBe(
    'https://parcelwear.com/api/printed?cursor=next&level=8&zone=arc&parcel=1674',
  );
});
