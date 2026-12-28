import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import preview, { publicResource } from '../../preview/worker';
import { prepareDeployment } from '../../scripts/pr-preview-ci';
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
        {} as PreviewEnv,
      );
      expect(response.status).toBe(403);
    }
    const config = await preview.fetch(
      new Request('https://pr.example/api/config'),
      {} as PreviewEnv,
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
      PUBLIC_CACHE: {
        get: async () => cached ?? null,
        put: async (
          _key: string,
          body: Uint8Array,
          options: Omit<NonNullable<typeof cached>, 'body'>,
        ) => {
          cached = { body, ...options };
        },
      },
    } as unknown as PreviewEnv;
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

test('deployment ignores artifact configuration and uses only preview resources', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'preview-artifact-'));
  try {
    await mkdir(join(directory, 'parcel_wear_pr_previews'));
    await mkdir(join(directory, 'client'));
    await writeFile(join(directory, 'parcel_wear_pr_previews/index.js'), 'export default {}');
    await writeFile(
      join(directory, 'wrangler.json'),
      JSON.stringify({ name: 'terraform-shirts', build: { command: 'echo unsafe' } }),
    );
    const path = await prepareDeployment(directory);
    const config = JSON.parse(await Bun.file(path).text());
    expect(config.name).toBe('parcel-wear-pr-previews');
    expect(config.build).toBeUndefined();
    expect(config.previews.d1_databases[0].database_id).toBe(
      'd6518794-146e-4bf3-b076-632c5e0fb800',
    );
    expect(config.previews.r2_buckets[0].bucket_name).toBe('parcel-wear-pr-previews');
    await symlink('/tmp', join(directory, 'escape'));
    await expect(prepareDeployment(directory)).rejects.toThrow('symlinks');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
